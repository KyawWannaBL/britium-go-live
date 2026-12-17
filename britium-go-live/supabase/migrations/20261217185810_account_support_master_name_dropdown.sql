-- Expose the actual live master name alongside the linked account name.
-- List unnumbered master records without enabling inspection or changing any role.
do $migration$
declare f text; before_text text := $before$return coalesce((select jsonb_agg(jsonb_build_object('target',m.merchant_code,'label',private.be_merchant_display_label(m.merchant_name,n.serial),'code',m.merchant_code) order by m.merchant_name)
        from public.be_master_merchants m join private.be_merchant_account_numbers n using(merchant_code)
        where lower(m.status)='active' and m.merchant_code not in ('BBB','BLK','GEN')),'[]'::jsonb);$before$;
        after_text text := $after$return coalesce((select jsonb_agg(jsonb_build_object(
          'target',m.merchant_code,'code',m.merchant_code,
          'label',m.merchant_name,'master_name',m.merchant_name,
          'account_name',case when n.serial is not null then private.be_merchant_display_label(m.merchant_name,n.serial) end,
          'available',n.serial is not null and m.merchant_code ~ '^[A-Z][A-Z0-9]{1,2}$')
          order by lower(m.merchant_name),m.merchant_code)
        from public.be_master_merchants m left join private.be_merchant_account_numbers n using(merchant_code)
        where lower(m.status)='active' and m.merchant_code not in ('BBB','BLK','GEN')),'[]'::jsonb);$after$;
begin
  select pg_get_functiondef('private.be_account_support_view_impl_v1(text,text,text,text)'::regprocedure) into f;
  if strpos(f,after_text)>0 and strpos(f,before_text)=0 then return; end if;
  if f is null or length(f)-length(replace(f,before_text,''))<>length(before_text) then raise exception 'Account support list definition changed; review before migration'; end if;
  execute replace(f,before_text,after_text);
end
$migration$;
