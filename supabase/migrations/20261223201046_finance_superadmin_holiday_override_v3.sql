-- Date-specific optional holiday declaration; does not disable the Finance gate,
-- mark tasks verified, waive other mandatory dates, or write accounting records.
alter table public.be_finance_daily_holidays_v1
  add column holiday_kind text not null default 'GAZETTED'
  constraint be_finance_daily_holiday_kind_check check (holiday_kind in ('GAZETTED','COMPANY_APPROVED'));

create function public.be_finance_daily_register_holiday_v3(p_day date,p_kind text,p_label text,p_source text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  v_uid uuid := auth.uid();
  v_kind text := upper(btrim(coalesce(p_kind,'')));
  v_label text := btrim(coalesce(p_label,''));
  v_source text := btrim(coalesce(p_source,''));
begin
  if v_uid is null or coalesce(public.be_accounting_current_role_v1(),'') not in ('super_admin','superadmin') then
    raise exception 'SUPER_ADMIN_REQUIRED' using errcode='42501';
  end if;
  if p_day is null or p_day < private.be_finance_daily_business_date_v2(now()) then
    raise exception 'Select today or a future Myanmar Finance business date';
  end if;
  if v_kind not in ('GAZETTED','COMPANY_APPROVED') or length(v_label) not between 3 and 150 or length(v_source) not between 8 and 500 then
    raise exception 'Select the holiday type, enter its name and the official reference or company approval reason (8–500 characters)';
  end if;
  insert into public.be_finance_daily_holidays_v1(holiday_date,holiday_kind,label,source_reference,registered_by)
  values(p_day,v_kind,v_label,v_source,v_uid) on conflict(holiday_date) do nothing;
  if not found then
    raise exception 'A holiday is already registered for this date; no existing holiday was changed' using errcode='23505';
  end if;
  return jsonb_build_object('ok',true,'holiday_date',p_day,'holiday_kind',v_kind);
end;
$$;
revoke all on function public.be_finance_daily_register_holiday_v3(date,text,text,text) from public,anon,authenticated;
grant execute on function public.be_finance_daily_register_holiday_v3(date,text,text,text) to authenticated;

-- Keep old clients supported and apply the same strict server-side authorization.
create or replace function public.be_finance_daily_add_holiday_v1(p_day date,p_label text,p_source text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  return public.be_finance_daily_register_holiday_v3(p_day,'GAZETTED',p_label,p_source);
end;
$$;
revoke all on function public.be_finance_daily_add_holiday_v1(date,text,text) from public,anon,authenticated;
grant execute on function public.be_finance_daily_add_holiday_v1(date,text,text) to authenticated;

-- Read-only audit calendar, Super Admin only. The existing table remains inaccessible
-- directly to browser roles. Retain both past and future declarations in the registry.
create function public.be_finance_daily_holiday_calendar_v3(p_from date,p_to date)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare v_rows jsonb;
begin
  if auth.uid() is null or coalesce(public.be_accounting_current_role_v1(),'') not in ('super_admin','superadmin') then
    raise exception 'SUPER_ADMIN_REQUIRED' using errcode='42501';
  end if;
  if p_from is null or p_to is null or p_to<p_from or p_to-p_from>366 then
    raise exception 'Choose a calendar range of up to 367 days';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('holiday_date',h.holiday_date,'holiday_kind',h.holiday_kind,'label',h.label,'source_reference',h.source_reference,'registered_by',h.registered_by,'created_at',h.created_at) order by h.holiday_date),'[]'::jsonb)
  into v_rows from public.be_finance_daily_holidays_v1 h where h.holiday_date between p_from and p_to;
  return jsonb_build_object('ok',true,'holidays',v_rows);
end;
$$;
revoke all on function public.be_finance_daily_holiday_calendar_v3(date,date) from public,anon,authenticated;
grant execute on function public.be_finance_daily_holiday_calendar_v3(date,date) to authenticated;
