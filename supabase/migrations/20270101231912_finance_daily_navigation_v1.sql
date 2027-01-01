-- Read-only enforcement gate: does not grant access to checklist content or transactions.
CREATE OR REPLACE FUNCTION public.be_finance_daily_navigation_v1()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path=pg_catalog,public
AS $function$
DECLARE
  c public.be_finance_daily_control_config_v1%rowtype;
  r text;
  d date := private.be_finance_daily_business_date_v2(now());
  blocked boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'FINANCE_NAVIGATION_ACCESS_DENIED' USING errcode='42501';
  END IF;
  SELECT lower(replace(coalesce(u.role,''),'-','_')) INTO r
  FROM public.be_user_account_registry u
  WHERE u.auth_user_id=auth.uid() AND coalesce(u.active,false) AND coalesce(u.is_active,false)
    AND lower(coalesce(u.status,''))='active'
  ORDER BY u.updated_at DESC NULLS LAST LIMIT 1;
  IF coalesce(r,'') NOT IN ('admin','superadmin','super_admin','app_owner','sys','finance','finance_user','accountant','finance_admin','finance_manager','finm','bil','ar','branch_finance','branch_accountant') THEN
    RAISE EXCEPTION 'FINANCE_NAVIGATION_ACCESS_DENIED' USING errcode='42501';
  END IF;
  SELECT * INTO c FROM public.be_finance_daily_control_config_v1 WHERE singleton;
  IF NOT FOUND OR (c.gate_enabled AND c.enforcement_starts_on IS NULL) THEN
    RAISE EXCEPTION 'FINANCE_NAVIGATION_CONFIG_UNAVAILABLE';
  END IF;
  IF c.gate_enabled AND d>=c.enforcement_starts_on AND private.be_finance_daily_staff_v1() THEN
    SELECT EXISTS (SELECT 1 FROM private.be_finance_daily_overdue_v1()) INTO blocked;
  END IF;
  RETURN jsonb_build_object('ok',true,'blocked',blocked,'enforcement_mode',
    CASE WHEN NOT c.gate_enabled THEN 'TRAINING' WHEN d<c.enforcement_starts_on THEN 'SCHEDULED' ELSE 'ACTIVE' END);
END;
$function$;
REVOKE ALL ON FUNCTION public.be_finance_daily_navigation_v1() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.be_finance_daily_navigation_v1() TO authenticated;
