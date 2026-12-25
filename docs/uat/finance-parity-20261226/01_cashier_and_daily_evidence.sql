-- Keep the UAT department/staff seating boundary; no production fallback.
create function private.be_uat_cashier_access_v1(p_write boolean,p_field boolean) returns boolean
language plpgsql stable security definer set search_path='' as $guard$
declare pr jsonb:=public.be_login_access_profile(); r text:=coalesce(pr->>'role','');
begin
 if auth.uid() is null or pr->>'authorized' is distinct from 'true' or pr->>'must_change_password' is distinct from 'false' then return false; end if;
 if r='super-admin' then return true; end if;
 if r='finance' and pr->>'branch_code'='YGN' then
  return exists(select 1 from private.uat_department_assignments_v1 d where d.uid=auth.uid() and d.home='YGN' and d.territory=d.home and d.role_code=r and not d.pending and d.department='finance' and (not p_write or (d.responsibility='entry' and d.can_update)));
 end if;
 if not p_write and p_field and r in ('rider','driver','helper') then return true; end if;
 return false;
end $guard$;
revoke all on function private.be_uat_cashier_access_v1(boolean,boolean) from public,anon,authenticated;
grant execute on function private.be_uat_cashier_access_v1(boolean,boolean) to authenticated;
-- Britium daily cashier reconciliation v1.
-- A cashier entry records cash/digital received; it NEVER posts COD settlement or marks a parcel delivered.
CREATE TABLE IF NOT EXISTS public.be_finance_cashier_way_receipts_v1 (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 work_date date NOT NULL,
 delivery_way_id text NOT NULL CHECK(length(btrim(delivery_way_id)) BETWEEN 3 AND 90),
 wayplan_id text,
 worker_role text NOT NULL CHECK(worker_role IN ('RIDER','DRIVER','HELPER','UNASSIGNED')),
 worker_code text NOT NULL CHECK(length(btrim(worker_code)) BETWEEN 2 AND 90),
 cashier_actual_mmk numeric(16,2) NOT NULL CHECK(cashier_actual_mmk>=0 AND cashier_actual_mmk<=100000000000),
 payment_method text NOT NULL CHECK(payment_method IN ('CASH','DIGITAL','MIXED','OTHER')),
 evidence_reference text NOT NULL CHECK(length(btrim(evidence_reference))>=5),
 exception_note text,
 created_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(delivery_way_id),
 CHECK(exception_note IS NULL OR length(btrim(exception_note))>=8)
);
ALTER TABLE public.be_finance_cashier_way_receipts_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.be_finance_cashier_way_receipts_v1 FROM PUBLIC,anon,authenticated;
-- Only finance managers can inspect the records directly; field users read a tightly scoped RPC.
CREATE POLICY be_cashier_receipt_finance_read_v1 ON public.be_finance_cashier_way_receipts_v1
 FOR SELECT TO authenticated USING (
 private.be_uat_cashier_access_v1(false,false));
GRANT SELECT ON public.be_finance_cashier_way_receipts_v1 TO authenticated;

CREATE OR REPLACE FUNCTION public.be_finance_cashier_record_way_v1(
 p_date date,p_way_id text,p_worker_role text,p_worker_code text,
 p_actual numeric,p_method text,p_evidence text,p_exception_note text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE v_user uuid:=auth.uid();v_role text:=lower(replace(coalesce(public.be_current_role(),''),'-','_'));
 v_way text:=btrim(coalesce(p_way_id,''));v_plan text;v_plan_worker text;
 v_workrole text:=upper(btrim(coalesce(p_worker_role,'')));
 v_worker text:=upper(btrim(coalesce(p_worker_code,'')));
 v_id uuid;
BEGIN
 IF NOT private.be_uat_cashier_access_v1(true,false) OR v_user IS NULL OR v_role NOT IN ('finance','accountant','superadmin','super_admin')
 THEN RAISE EXCEPTION 'Cashier role required' USING ERRCODE='42501';END IF;
 IF p_date IS NULL OR p_date>(now() AT TIME ZONE 'Asia/Yangon')::date
    OR p_date<(now() AT TIME ZONE 'Asia/Yangon')::date-interval '90 days'
 THEN RAISE EXCEPTION 'Cashier work date must be within last 90 days';END IF;
 IF length(v_way)<3 OR v_workrole NOT IN ('RIDER','DRIVER','HELPER','UNASSIGNED')
 OR length(v_worker)<2 OR p_actual IS NULL OR p_actual<0
 OR p_method NOT IN ('CASH','DIGITAL','MIXED','OTHER')
 OR length(btrim(coalesce(p_evidence,'')))<5
 THEN RAISE EXCEPTION 'Way, responsible worker, received amount, method and receipt reference are required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.be_data_entry_parcel_details d WHERE d.delivery_way_id=v_way)
 THEN RAISE EXCEPTION 'Unknown original Way ID';END IF;
 -- A source Wayplan is only verified when the stop belongs to the declared work date.
 SELECT w.wayplan_id,upper(NULLIF(CASE v_workrole
   WHEN 'RIDER' THEN w.rider_code WHEN 'DRIVER' THEN w.driver_code
   WHEN 'HELPER' THEN w.helper_code END,'')) INTO v_plan,v_plan_worker
 FROM public.be_wayplan_dispatch_stops s JOIN public.be_wayplan_dispatches w
 ON w.wayplan_id=s.wayplan_id
 WHERE s.delivery_way_id=v_way
 AND (coalesce(w.dispatched_at,w.planned_at,w.created_at) AT TIME ZONE 'Asia/Yangon')::date=p_date
 ORDER BY w.dispatched_at DESC NULLS LAST,w.created_at DESC LIMIT 1;
 IF v_plan IS NULL OR v_workrole='UNASSIGNED' OR v_plan_worker IS DISTINCT FROM v_worker THEN
   IF length(btrim(coalesce(p_exception_note,'')))<8 THEN
    RAISE EXCEPTION 'No verified Wayplan/team match. Explain the unmatched cashier entry (minimum 8 characters).';END IF;
 END IF;
 -- Historical Finance SETTLED records require an explicit backfill reason;
 -- this cashier register never re-posts settlement or changes prior approval.
 IF EXISTS(SELECT 1 FROM public.be_finance_cod_settlements_v48 f
           WHERE f.delivery_way_id=v_way AND f.settlement_status='SETTLED')
    AND length(btrim(coalesce(p_exception_note,'')))<8 THEN
    RAISE EXCEPTION 'Existing Finance SETTLED record. Explain why cashier evidence is being registered (minimum 8 characters).';
 END IF;
 INSERT INTO public.be_finance_cashier_way_receipts_v1
 (work_date,delivery_way_id,wayplan_id,worker_role,worker_code,cashier_actual_mmk,
 payment_method,evidence_reference,exception_note,created_by)
 VALUES(p_date,v_way,v_plan,v_workrole,v_worker,p_actual,p_method,
 btrim(p_evidence),nullif(btrim(p_exception_note),'') ,v_user)
 RETURNING id INTO v_id;
 RETURN jsonb_build_object('ok',true,'receipt_id',v_id,'way_id',v_way,'wayplan_id',v_plan,
 'worker_match',coalesce(v_plan_worker=v_worker,false),'state','CASHIER_RECORDED_NOT_FINAL_SETTLEMENT');
END $fn$;
REVOKE ALL ON FUNCTION public.be_finance_cashier_record_way_v1(date,text,text,text,numeric,text,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.be_finance_cashier_record_way_v1(date,text,text,text,numeric,text,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.be_finance_cashier_daily_report_v1(
 p_from date,p_to date,p_worker_code text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public AS $fn$
DECLARE v_user uuid:=auth.uid();v_role text:=lower(replace(coalesce(public.be_current_role(),''),'-','_'));
 v_field jsonb;v_code text;v_rows jsonb;v_summ jsonb;
BEGIN
 IF NOT private.be_uat_cashier_access_v1(false,true) OR v_user IS NULL OR v_role NOT IN
 ('finance','accountant','superadmin','super_admin','operation_manager','operations_manager','rider','driver','helper')
 THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 IF p_from IS NULL OR p_to IS NULL OR p_from>p_to OR p_to-p_from>31 OR
 p_from<(now() AT TIME ZONE 'Asia/Yangon')::date-interval '180 days'
 THEN RAISE EXCEPTION 'Use a valid Myanmar work-date range of up to 31 days within 180 days';END IF;
 IF v_role IN ('rider','driver','helper') THEN
   v_field:=public.be_current_field_team_identity();
   v_code:=nullif(upper(btrim(v_field->>'worker_code')),'');
   IF v_code IS NULL THEN RAISE EXCEPTION 'Field identity requires a workforce code' USING ERRCODE='42501'; END IF;
 ELSE v_code:=nullif(upper(btrim(coalesce(p_worker_code,''))),''); END IF;
 WITH planned_raw AS (
   SELECT (coalesce(w.dispatched_at,w.planned_at,w.created_at) AT TIME ZONE 'Asia/Yangon')::date work_date,
     s.delivery_way_id,w.wayplan_id,w.rider_code,w.rider_name,w.driver_code,w.driver_name,
     w.helper_code,w.helper_name,w.vehicle_code,
     row_number() over(partition by (coalesce(w.dispatched_at,w.planned_at,w.created_at) AT TIME ZONE 'Asia/Yangon')::date,s.delivery_way_id
     ORDER BY w.dispatched_at DESC NULLS LAST,w.created_at DESC,s.created_at DESC) rn
   FROM public.be_wayplan_dispatch_stops s
   JOIN public.be_wayplan_dispatches w ON w.wayplan_id=s.wayplan_id
   WHERE s.delivery_way_id IS NOT NULL
    AND (coalesce(w.dispatched_at,w.planned_at,w.created_at) AT TIME ZONE 'Asia/Yangon')::date BETWEEN p_from AND p_to
 ), planned AS (SELECT * FROM planned_raw WHERE rn=1),
 all_ways AS (
   SELECT work_date,delivery_way_id FROM planned
   UNION
   SELECT work_date,delivery_way_id FROM public.be_finance_cashier_way_receipts_v1
    WHERE work_date BETWEEN p_from AND p_to
 ), joined AS (
 SELECT a.work_date,a.delivery_way_id,p.wayplan_id,
 p.rider_code,p.rider_name,p.driver_code,p.driver_name,p.helper_code,p.helper_name,p.vehicle_code,
 d.actual_collect data_entry_actual_collect,d.cod_amount data_entry_cod_amount,
 d.item_price,d.delivery_fee,
 c.id receipt_id,c.work_date cashier_receipt_work_date,
 other_receipt.other_receipt_date,c.worker_role cashier_worker_role,c.worker_code cashier_worker_code,
 c.cashier_actual_mmk,c.payment_method,c.evidence_reference,c.created_at cashier_registered_at,
 c.exception_note,c.created_by cashier_user_id,
 f.settlement_status finance_settlement_status,f.settled_amount finance_settled_amount,
 f.settlement_reference finance_settlement_reference,
 f.settled_at finance_settled_at,
 fs.status wayplan_finance_status,
 CASE WHEN p.wayplan_id IS NOT NULL THEN true ELSE false END listed_in_wayplan,
 CASE WHEN p.wayplan_id IS NOT NULL AND
 (nullif(btrim(coalesce(p.rider_code,'')),'') IS NOT NULL OR
 nullif(btrim(coalesce(p.driver_code,'')),'') IS NOT NULL OR
 nullif(btrim(coalesce(p.helper_code,'')),'') IS NOT NULL)
 THEN true ELSE false END wayplan_team_assigned,
 CASE WHEN c.id IS NULL THEN NULL
      ELSE (c.worker_role='RIDER' AND upper(coalesce(p.rider_code,''))=upper(c.worker_code))
        OR (c.worker_role='DRIVER' AND upper(coalesce(p.driver_code,''))=upper(c.worker_code))
        OR (c.worker_role='HELPER' AND upper(coalesce(p.helper_code,''))=upper(c.worker_code))
 END cashier_worker_is_assigned
 FROM all_ways a LEFT JOIN planned p USING(work_date,delivery_way_id)
 LEFT JOIN LATERAL (
 SELECT d1.* FROM public.be_data_entry_parcel_details d1
 WHERE d1.delivery_way_id=a.delivery_way_id
 ORDER BY d1.updated_at DESC NULLS LAST LIMIT 1) d ON true
 LEFT JOIN public.be_finance_cashier_way_receipts_v1 c
 ON c.delivery_way_id=a.delivery_way_id AND c.work_date=a.work_date
 LEFT JOIN LATERAL (
  SELECT r.work_date other_receipt_date
  FROM public.be_finance_cashier_way_receipts_v1 r
  WHERE r.delivery_way_id=a.delivery_way_id AND r.work_date<>a.work_date
  LIMIT 1
 ) other_receipt ON true
 LEFT JOIN public.be_finance_cod_settlements_v48 f ON f.delivery_way_id=a.delivery_way_id
 LEFT JOIN public.be_field_finance_settlements_v1 fs
 ON fs.work_date=a.work_date AND fs.wayplan_id=p.wayplan_id
 ), visible AS (
 SELECT j.*,
 CASE WHEN j.cashier_actual_mmk IS NULL THEN NULL
      WHEN coalesce(nullif(j.data_entry_actual_collect,0),j.data_entry_cod_amount) IS NULL THEN NULL
      ELSE j.cashier_actual_mmk-coalesce(nullif(j.data_entry_actual_collect,0),j.data_entry_cod_amount)
 END difference_mmk,
 CASE WHEN NOT j.listed_in_wayplan THEN 'NOT_LISTED_IN_WAYPLAN'
 WHEN NOT j.wayplan_team_assigned THEN 'NO_WORKER_ASSIGNED'
 WHEN j.receipt_id IS NULL AND j.other_receipt_date IS NOT NULL
 THEN 'CASHIER_RECEIPT_DIFFERENT_DATE'
 WHEN j.receipt_id IS NULL AND (j.finance_settlement_status='SETTLED' OR j.wayplan_finance_status='CLEARED') THEN 'FINANCE_SETTLED_CASHIER_UNRECORDED'
 WHEN j.receipt_id IS NULL THEN 'MISSING_CASHIER_RECEIPT'
 WHEN j.cashier_receipt_work_date<>j.work_date THEN 'CASHIER_RECEIPT_DIFFERENT_DATE'
 WHEN j.receipt_id IS NOT NULL AND NOT coalesce(j.cashier_worker_is_assigned,false)
 THEN 'RECEIPT_WORKER_NOT_ASSIGNED'
 WHEN coalesce(nullif(j.data_entry_actual_collect,0),j.data_entry_cod_amount) IS NULL THEN 'DATA_ENTRY_AMOUNT_MISSING'
 WHEN j.cashier_actual_mmk<>coalesce(nullif(j.data_entry_actual_collect,0),j.data_entry_cod_amount) THEN 'AMOUNT_DIFFERENCE'
 WHEN j.finance_settlement_status='SETTLED' OR j.wayplan_finance_status='CLEARED' THEN 'FINANCE_RECORDED_CHECK_EVIDENCE'
 ELSE 'CASHIER_RECORDED_FINANCE_PENDING' END sync_status
 FROM joined j
 WHERE v_code IS NULL OR
 upper(coalesce(j.rider_code,''))=v_code OR upper(coalesce(j.driver_code,''))=v_code
 OR upper(coalesce(j.helper_code,''))=v_code
 OR (v_role NOT IN ('rider','driver','helper') AND upper(coalesce(j.cashier_worker_code,''))=v_code)
 )
 SELECT coalesce(jsonb_agg(to_jsonb(v) ORDER BY v.work_date,v.wayplan_id,v.delivery_way_id),'[]'::jsonb)
 INTO v_rows FROM visible v;
 WITH expanded AS (SELECT r FROM jsonb_array_elements(v_rows) r),
 by_way AS (
 SELECT r->>'delivery_way_id' way_id,
 bool_or(r->>'listed_in_wayplan'='true') listed_in_wayplan,
 bool_or(r->>'receipt_id' IS NOT NULL) cashier_seen,
 bool_or(r->>'finance_settlement_status'='SETTLED') finance_seen,
 max(coalesce(nullif((r->>'data_entry_actual_collect')::numeric,0),
 (r->>'data_entry_cod_amount')::numeric)) expected_one_way
 FROM expanded GROUP BY 1)
 SELECT jsonb_build_object(
 'ways',(SELECT count(*) FROM by_way),
 'dated_way_rows',(SELECT count(*) FROM expanded),
 'listed_in_wayplan',(SELECT count(*) FROM by_way WHERE listed_in_wayplan),
 'not_listed_in_wayplan',(SELECT count(*) FROM by_way WHERE NOT listed_in_wayplan),
 'missing_cashier',(SELECT count(*) FROM by_way WHERE NOT cashier_seen),
 'finance_settled_cashier_unrecorded',(SELECT count(*) FROM by_way WHERE finance_seen AND NOT cashier_seen),
 'cashier_recorded',(SELECT count(*) FROM by_way WHERE cashier_seen),
 'finance_settled',(SELECT count(*) FROM by_way WHERE finance_seen),
 'cashier_total_mmk',(SELECT coalesce(sum((r->>'cashier_actual_mmk')::numeric),0) FROM expanded),
 'data_entry_total_mmk',(SELECT coalesce(sum(expected_one_way),0) FROM by_way),
 'difference_recorded_mmk',(SELECT coalesce(sum((r->>'difference_mmk')::numeric),0) FROM expanded))
 INTO v_summ;
 RETURN jsonb_build_object('ok',true,'from',p_from,'to',p_to,
 'rows',v_rows,'summary',v_summ,
 'notes','Cashier receipt is independent of finance settlement; missing means not recorded in this register, not proven loss.');
END $fn$;
REVOKE ALL ON FUNCTION public.be_finance_cashier_daily_report_v1(date,date,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.be_finance_cashier_daily_report_v1(date,date,text) TO authenticated;
COMMENT ON TABLE public.be_finance_cashier_way_receipts_v1 IS
'Append-only cashier intake register separate from actual finance COD final settlement. One receipt per Way ID and work date; no automatic settlement posting.';

-- Daily settlement event report: settlement date (not dispatch date), separate from
-- cashier intake and field worker dispatch-day report. No mutations to financial balances.
CREATE OR REPLACE FUNCTION public.be_finance_daily_settled_events_v1(
 p_from date,p_to date
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public AS $fn$
DECLARE v_role text:=lower(replace(coalesce(public.be_current_role(),''),'-','_'));
 v_result jsonb;
BEGIN
 IF NOT private.be_uat_cashier_access_v1(false,false) OR auth.uid() IS NULL OR v_role NOT IN
 ('superadmin','super_admin','finance','accountant','operation_manager','operations_manager')
 THEN RAISE EXCEPTION 'Finance settlement report access denied' USING ERRCODE='42501';END IF;
 IF p_from IS NULL OR p_to IS NULL OR p_from>p_to OR p_to-p_from>31 OR
 p_from<(now() AT TIME ZONE 'Asia/Yangon')::date-interval '180 days'
 THEN RAISE EXCEPTION 'Select an authorized date range of up to 31 days';END IF;
 WITH sources AS (
 SELECT f.delivery_way_id,f.settlement_status,f.settled_amount,
 f.expected_cod,f.settlement_reference,f.settled_at,
 (f.settled_at AT TIME ZONE 'Asia/Yangon')::date settlement_work_date,
 p.wayplan_id,p.rider_code,p.driver_code,p.helper_code,
 p.dispatched_at,p.planned_at,
 c.id cashier_receipt_id,c.work_date cashier_receipt_date,
 c.cashier_actual_mmk,c.worker_role cashier_worker_role,c.worker_code cashier_worker_code,
 d.actual_collect data_entry_actual_collect,d.cod_amount data_entry_cod_amount,
 d.item_price,d.delivery_fee
 FROM public.be_finance_cod_settlements_v48 f
 LEFT JOIN LATERAL (
  SELECT w.wayplan_id,w.rider_code,w.driver_code,w.helper_code,
  w.dispatched_at,w.planned_at
  FROM public.be_wayplan_dispatch_stops s
  JOIN public.be_wayplan_dispatches w ON w.wayplan_id=s.wayplan_id
  WHERE s.delivery_way_id=f.delivery_way_id
  ORDER BY w.dispatched_at DESC NULLS LAST,w.created_at DESC NULLS LAST
  LIMIT 1
 ) p ON true
 LEFT JOIN public.be_finance_cashier_way_receipts_v1 c
 ON c.delivery_way_id=f.delivery_way_id
 LEFT JOIN LATERAL (
   SELECT x.actual_collect,x.cod_amount,x.item_price,x.delivery_fee
   FROM public.be_data_entry_parcel_details x
   WHERE x.delivery_way_id=f.delivery_way_id
   ORDER BY x.updated_at DESC NULLS LAST LIMIT 1
 ) d ON true
 WHERE f.settlement_status='SETTLED' AND f.settled_at IS NOT NULL
 AND (f.settled_at AT TIME ZONE 'Asia/Yangon')::date BETWEEN p_from AND p_to
 ), report AS (
 SELECT s.*,
 (s.wayplan_id IS NOT NULL) listed_in_wayplan,
 (nullif(btrim(coalesce(s.rider_code,'')),'') IS NOT NULL OR
 nullif(btrim(coalesce(s.driver_code,'')),'') IS NOT NULL OR
 nullif(btrim(coalesce(s.helper_code,'')),'') IS NOT NULL) team_assigned,
 coalesce(nullif(s.data_entry_actual_collect,0),s.data_entry_cod_amount) data_entry_registered_mmk,
 CASE WHEN s.cashier_actual_mmk IS NULL OR
 coalesce(nullif(s.data_entry_actual_collect,0),s.data_entry_cod_amount) IS NULL
 THEN NULL ELSE s.cashier_actual_mmk-
 coalesce(nullif(s.data_entry_actual_collect,0),s.data_entry_cod_amount) END cashier_vs_data_entry_mmk,
 CASE WHEN s.wayplan_id IS NULL THEN 'FINANCE_SETTLED_WAYPLAN_MISSING'
 WHEN s.cashier_receipt_id IS NULL THEN 'FINANCE_SETTLED_CASHIER_UNRECORDED'
 WHEN s.cashier_receipt_date IS DISTINCT FROM s.settlement_work_date THEN 'CASHIER_FINANCE_DIFFERENT_DATE'
 WHEN s.cashier_actual_mmk IS DISTINCT FROM s.settled_amount THEN 'CASHIER_FINANCE_AMOUNT_DIFFERENCE'
 ELSE 'RECORDED_NEEDS_EVIDENCE_REVIEW' END reconciliation_status
 FROM sources s
 ), summary AS (
 SELECT count(*) total_settled_waybills,
 count(*) FILTER(WHERE NOT listed_in_wayplan) without_wayplan,
 count(*) FILTER(WHERE cashier_receipt_id IS NULL) without_cashier_receipt,
 count(*) FILTER(WHERE cashier_receipt_id IS NOT NULL) cashier_matched,
 count(*) FILTER(WHERE cashier_receipt_id IS NOT NULL AND cashier_receipt_date<>settlement_work_date) cross_day,
 coalesce(sum(settled_amount),0) finance_settled_total_mmk,
 coalesce(sum(cashier_actual_mmk),0) cashier_recorded_total_mmk,
 count(*) FILTER(WHERE cashier_actual_mmk IS NOT NULL AND cashier_actual_mmk<>settled_amount) amount_mismatch
 FROM report
 )
 SELECT jsonb_build_object('ok',true,'date_basis','Asia/Yangon FINANCE settled_at',
 'from',p_from,'to',p_to,
 'summary',(SELECT to_jsonb(s) FROM summary s),
 'rows',coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.settlement_work_date,r.delivery_way_id) FROM report r),'[]'::jsonb),
 'disclaimer','Finance SETTLED is a system claim, not automatically proof of physical delivery or actual cash custody.')
 INTO v_result;
 RETURN v_result;
END $fn$;
REVOKE ALL ON FUNCTION public.be_finance_daily_settled_events_v1(date,date) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.be_finance_daily_settled_events_v1(date,date) TO authenticated;

CREATE OR REPLACE FUNCTION public.be_finance_daily_sources_v1(p_day date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
declare outp jsonb; from_day date;
begin
 if not private.be_finance_daily_read_allowed_v1() then raise exception 'FINANCE_DAILY_ACCESS_DENIED' using errcode='42501'; end if;
 if p_day is null or p_day>private.be_finance_daily_business_date_v2(now()) then raise exception 'Invalid date'; end if;
 select max(g::date) into from_day from generate_series(p_day-60,p_day-1,interval '1 day') g cross join public.be_finance_daily_control_config_v1 c where c.singleton and extract(isodow from g)::smallint=any(c.work_iso_days) and not exists(select 1 from public.be_finance_daily_holidays_v1 h where h.holiday_date=g::date);
 from_day:=coalesce(from_day,p_day-1);
 select jsonb_build_object(
  'cashier_cod',case when private.be_uat_cashier_access_v1(false,false) then (select jsonb_build_object('records',count(*),'amount_mmk',sum(cashier_actual_mmk)) from public.be_finance_cashier_way_receipts_v1 where work_date between from_day and p_day-1) else jsonb_build_object('unavailable',true) end,
  'provider',jsonb_build_object('unavailable',true),
  'merchant',(select jsonb_build_object('records',count(*),'amount_mmk',sum(amount)) from public.be_finance_settlement_payments_v3 where payment_date between from_day and p_day-1 and status='CONFIRMED'),
  'journal',(select jsonb_build_object('records',count(*)) from public.be_journal_entries where accounting_date between from_day and p_day-1 and status='POSTED'),
  'basis','Read-only opening checklist: date-keyed records retain their recorded accounting dates; provider timestamps use the 00:01 Myanmar business boundary. Not independent bank proof.','source_date',p_day-1,'source_from',from_day,'timestamp_window_start',private.be_finance_daily_window_start_v2(from_day),'timestamp_window_end_exclusive',private.be_finance_daily_window_start_v2(p_day)) into outp;
 return outp;
end; $function$;
