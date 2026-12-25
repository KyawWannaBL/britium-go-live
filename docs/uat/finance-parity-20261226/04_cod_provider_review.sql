-- Isolated UAT review-only source. This is not a settlement confirmation or posting RPC.
create function public.be_uat_finance_review_rows_v1(p_kind text,p_search text default '',p_offset integer default 0,p_limit integer default 100) returns jsonb
language plpgsql stable security definer set search_path='' as $fn$
declare q text:=lower(btrim(coalesce(p_search,''))); offs integer:=greatest(coalesce(p_offset,0),0); lim integer:=least(greatest(coalesce(p_limit,100),1),200); outp jsonb;
begin
 if not private.be_uat_cashier_access_v1(false,false) then raise insufficient_privilege; end if;
 if length(q)>90 or offs>10000 then raise exception 'Invalid search or page'; end if;
 if p_kind='COD' then
  with matched as materialized(
   select f.delivery_way_id,f.wayplan_id,f.settlement_status,f.expected_cod,f.reported_collected,f.rider_remittance,f.settled_amount,
   f.variance_type,f.variance_amount,f.proof_status,f.settlement_reference,f.updated_at
   from public.be_finance_cod_settlements_v48 f where q='' or strpos(lower(concat_ws(' ',f.delivery_way_id,f.wayplan_id,f.settlement_status,f.variance_type)),q)>0
  ), page as(select * from matched order by updated_at desc nulls last,delivery_way_id limit lim offset offs)
  select jsonb_build_object('ok',true,'kind','COD','basis','UAT Finance COD record only; reported, remitted and settled amounts are distinct; no posting authority','total',(select count(*) from matched),'rows',coalesce(jsonb_agg(to_jsonb(page) order by updated_at desc nulls last,delivery_way_id),'[]'::jsonb)) into outp from page;
 elsif p_kind='PROVIDER' then
  with matched as materialized(
   select f.delivery_way_id,f.merchant_code,f.provider_code,f.cs_outcome,f.cs_revision,f.finance_review_status,
    f.expected_cod_mmk,f.verified_cash_received_mmk,f.actual_settlement_posted,f.updated_at
   from public.be_thirdparty_finance_review_v1 f where q='' or strpos(lower(concat_ws(' ',f.delivery_way_id,f.merchant_code,f.provider_code,f.finance_review_status,f.cs_outcome)),q)>0
  ), page as(select * from matched order by updated_at desc nulls last,delivery_way_id limit lim offset offs)
  select jsonb_build_object('ok',true,'kind','PROVIDER','basis','UAT provider Finance review register only; not an independent bank statement or payment authorization','total',(select count(*) from matched),'rows',coalesce(jsonb_agg(to_jsonb(page) order by updated_at desc nulls last,delivery_way_id),'[]'::jsonb)) into outp from page;
 else raise exception 'Unknown UAT review source'; end if;
 return outp;
end $fn$;
revoke all on function public.be_uat_finance_review_rows_v1(text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.be_uat_finance_review_rows_v1(text,text,integer,integer) to authenticated;
