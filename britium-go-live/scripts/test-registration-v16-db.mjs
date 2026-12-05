import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
try {
  await db.exec(`
    create schema private;
    create schema auth;
    create role anon;
    create role authenticated;
    create table merchant_master (merchant_id text, merchant_code text, merchant_name text, business_name text, sender_name text,
      is_active boolean, active boolean, is_deleted boolean, status text, merchant_status text, account_status text);
    insert into merchant_master values
      ('M1','BBB','Bulk',null,null,true,true,false,'active',null,null),
      ('M2','TTT','Thaw Thaw Textile',null,null,true,true,false,'active',null,null),
      ('M3','TTW','Thaw Thaw',null,null,false,false,true,'inactive',null,null);
    create table be_parcel_tariffs_v2 (id int, township text, tariff_zone_code text, customer_tier text, base_tariff bigint,
      included_kg numeric, extra_per_kg bigint, status text, effective_from date, effective_to date);
    insert into be_parcel_tariffs_v2 values
      (1,'Insein','YGN','STANDARD',4000,3,500,'ACTIVE',current_date,null),
      (2,'Insein','YGN','STANDARD',9000,3,500,'ACTIVE',current_date+1,null);
    create function be_business_date() returns date language sql as $$select current_date$$;
    create function be_data_entry_require_access_v57(text,boolean) returns jsonb language sql as $$select '{}'::jsonb$$;
    create function be_normalize_prepaid_input(jsonb) returns jsonb language sql as $$
      select case when $1->>'amount_entry_type'='DELIVERY_CHARGE_ONLY' and nullif($1->>'delivery_charges','') is null
        then $1||jsonb_build_object('amount_entry_type','EXACT_COLLECTION_AMOUNT','merchant_stated_total_amount',0)
        when $1->>'amount_entry_type'='ITEM_PRICE_PLUS_DECLARED_DELIVERY' and nullif($1->>'delivery_charges','') is null
        then $1||jsonb_build_object('delivery_charges',0,'prepaid_delivery',true) else $1 end
    $$;
    create function be_data_entry_financial_v2_calculate_v21_legacy(jsonb) returns jsonb language sql as $$
      with x as (select ceil(($1->>'weight_kg')::numeric) kg,coalesce(($1->>'delivery_charges')::int,0) fee,
        coalesce(($1->>'cbm_surcharge')::int,0) cbm) select jsonb_build_object('ok',true,'data',jsonb_build_object(
        'weight_kg',kg,'chargeable_weight_kg',kg,'service_provider_code','BRITIUM','base_tariff',4000,'cbm',cbm,
        'cod_amount',case when $1->>'amount_entry_type'='EXACT_COLLECTION_AMOUNT' then ($1->>'merchant_stated_total_amount')::int
        else fee+cbm+greatest(0,least(kg,10)-3)*500+greatest(0,least(kg,20)-10)*1000 end,
        'resolved_merchant',$1->>'merchant_id')) from x
    $$;
  `);
  await db.exec(readFileSync(new URL('../supabase/migrations/20261205040000_registration_v16_upload_sync.sql', import.meta.url), 'utf8'));
  await db.exec(readFileSync(new URL('../supabase/migrations/20261205040100_registration_v16_preserve_blank_delivery.sql', import.meta.url), 'utf8'));
  const select = async (sql, parameters = []) => (await db.query(sql, parameters)).rows[0].result;
  const quote = input => select('select be_data_entry_financial_v2_calculate($1::jsonb) result',[JSON.stringify(input)]);
  const input = {merchant_id:'BBB',source_merchant_name:'Thaw Thaw Textile',amount_entry_type:'DELIVERY_CHARGE_ONLY',
    weight_kg:8,cbm_surcharge:5000,collection_pricing_input:{lengthCm:50,widthCm:50,heightCm:40,usePublishedBase:true}};
  const first = (await quote(input)).data;
  assert.equal(first.weight_kg,8);
  assert.equal(first.registration_volumetric_weight_kg,20);
  assert.equal(first.registration_billable_weight_kg,20);
  assert.equal(first.chargeable_weight_kg,20);
  assert.equal(first.registration_published_base_mmk,4000);
  assert.equal(first.cod_amount,17500);
  const itemQuote = (await quote({...input,amount_entry_type:'ITEM_PRICE_PLUS_DECLARED_DELIVERY',item_price:1000})).data;
  assert.equal(itemQuote.registration_published_base_mmk,4000);
  const explicitZero = (await quote({...input,delivery_charges:0})).data;
  assert.equal(explicitZero.registration_published_base_mmk,undefined);
  assert.equal(first.cbm,0);
  assert.equal(first.resolved_merchant,'TTT');
  assert.equal((await quote({...input, amount_entry_type:'EXACT_COLLECTION_AMOUNT',merchant_stated_total_amount:0})).data.cod_amount,0);
  assert.equal((await quote({...input, collection_pricing_input:{usePublishedBase:true},cbm_surcharge:0})).data.cod_amount,6500);
  assert.equal((await quote({...input,source_merchant_name:'TTW'})).ok,false);
  await assert.rejects(quote({...input,collection_pricing_input:{lengthCm:50,widthCm:50}}),/positive length/);
  const published = await select('select be_registration_published_tariffs_v1() result');
  assert.equal(published.length,1);
  assert.equal(published[0].base_fee,4000);
  console.log('PASS v16 database quote preserves actual weight, applies the published tariff to billable weight, and validates active merchants');
} finally {
  await db.close();
}
