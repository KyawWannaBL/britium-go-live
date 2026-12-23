-- Isolated, append-only financial closing document verification.
-- Does not post, update or delete parcels, payments, expenses, GL or close periods.
create table public.be_close_documents_v1 (
  id uuid primary key default gen_random_uuid(),
  month_start date not null check (extract(day from month_start) = 1),
  workstream text not null check (workstream in ('earned_revenue','provider_cod','payroll_ssb','operating_expenses','funding_bank','assets_accruals','tax_other','trial_balance')),
  source_screen text not null check (source_screen in ('closing','income','cod','third-party','cashier','field','reports','controls','branches','accounting','merchant-settlement')),
  reference text not null check (length(btrim(reference)) between 1 and 500),
  original_filename text not null check (length(btrim(original_filename)) between 1 and 255),
  mime_type text not null check (mime_type in ('application/pdf','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.ms-excel','text/csv','image/png','image/jpeg','application/vnd.openxmlformats-officedocument.wordprocessingml.document')),
  byte_size bigint not null check (byte_size between 1 and 10485760),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  uploaded_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  object_path text generated always as (uploaded_by::text || '/' || id::text) stored,
  unique(month_start, workstream, sha256)
);
create index be_close_docs_uploader_v1 on public.be_close_documents_v1(uploaded_by);
alter table public.be_close_documents_v1 enable row level security;
revoke all on public.be_close_documents_v1 from public, anon, authenticated;
grant select on public.be_close_documents_v1 to authenticated;
grant insert (id,month_start,workstream,source_screen,reference,original_filename,mime_type,byte_size,sha256) on public.be_close_documents_v1 to authenticated;
create policy be_close_docs_read_v1 on public.be_close_documents_v1 for select to authenticated using (
  (select auth.uid()) is not null and
  ((select public.be_accounting_can_v1('finance_review')) or (select public.be_accounting_can_v1('ledger_admin')) or
   (uploaded_by = (select auth.uid()) and (select public.be_accounting_can_v1('finance_entry'))))
);
create policy be_close_docs_add_v1 on public.be_close_documents_v1 for insert to authenticated with check (
  uploaded_by = (select auth.uid()) and ((select public.be_accounting_can_v1('finance_entry')) or (select public.be_accounting_can_v1('ledger_admin')))
);
-- New bucket only. Never touch existing storage buckets or objects.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('financial-close-documents-v1','financial-close-documents-v1',false,10485760,
 array['application/pdf','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.ms-excel','text/csv','image/png','image/jpeg','application/vnd.openxmlformats-officedocument.wordprocessingml.document']);
-- Restrictive policies keep even any existing permissive bucket policies from leaking documents.
-- The storage API creates objects; never directly insert storage.objects.
create policy be_close_storage_read_v1 on storage.objects for select to authenticated using (
  bucket_id='financial-close-documents-v1' and exists (select 1 from public.be_close_documents_v1 d where d.object_path=storage.objects.name)
);
create policy be_close_storage_read_guard_v1 on storage.objects as restrictive for select to authenticated using (
  bucket_id <> 'financial-close-documents-v1' or (
    (select auth.uid()) is not null and exists (select 1 from public.be_close_documents_v1 d where d.object_path=storage.objects.name)
  )
);
create policy be_close_storage_insert_v1 on storage.objects for insert to authenticated with check (
  bucket_id='financial-close-documents-v1' and exists (
    select 1 from public.be_close_documents_v1 d where d.object_path=storage.objects.name and d.uploaded_by=(select auth.uid())
  ) and ((select public.be_accounting_can_v1('finance_entry')) or (select public.be_accounting_can_v1('ledger_admin')))
);
create policy be_close_storage_insert_guard_v1 on storage.objects as restrictive for insert to authenticated with check (
  bucket_id <> 'financial-close-documents-v1' or (
    (select auth.uid()) is not null and exists (select 1 from public.be_close_documents_v1 d where d.object_path=storage.objects.name and d.uploaded_by=(select auth.uid()))
    and ((select public.be_accounting_can_v1('finance_entry')) or (select public.be_accounting_can_v1('ledger_admin')))
  )
);
create policy be_close_storage_anon_read_guard_v1 on storage.objects as restrictive for select to anon using (bucket_id <> 'financial-close-documents-v1');
create policy be_close_storage_anon_insert_guard_v1 on storage.objects as restrictive for insert to anon with check (bucket_id <> 'financial-close-documents-v1');
create policy be_close_storage_no_replace_v1 on storage.objects as restrictive for update to public using (bucket_id <> 'financial-close-documents-v1') with check (bucket_id <> 'financial-close-documents-v1');
create policy be_close_storage_no_delete_v1 on storage.objects as restrictive for delete to public using (bucket_id <> 'financial-close-documents-v1');

create table public.be_close_document_reviews_v1 (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.be_close_documents_v1(id),
  decision text not null check (decision in ('IN_REVIEW','BLOCKED','VERIFIED','EXCLUDED','NOT_APPLICABLE')),
  verified_amount_mmk numeric(20,2),
  existing_record_ref text not null default '' check (length(existing_record_ref)<=500),
  remarks text not null check (length(btrim(remarks)) between 1 and 4000),
  reviewed_by uuid not null default auth.uid(),
  reviewed_at timestamptz not null default now(),
  check (decision not in ('VERIFIED','EXCLUDED','NOT_APPLICABLE') or length(btrim(existing_record_ref))>0)
);
create index be_close_doc_reviews_doc_v1 on public.be_close_document_reviews_v1(document_id,reviewed_at desc,id desc);
alter table public.be_close_document_reviews_v1 enable row level security;
revoke all on public.be_close_document_reviews_v1 from public, anon, authenticated;
grant select on public.be_close_document_reviews_v1 to authenticated;
grant insert (document_id,decision,verified_amount_mmk,existing_record_ref,remarks) on public.be_close_document_reviews_v1 to authenticated;
create policy be_close_reviews_read_v1 on public.be_close_document_reviews_v1 for select to authenticated using (
  exists(select 1 from public.be_close_documents_v1 d where d.id=document_id)
);
create policy be_close_reviews_add_v1 on public.be_close_document_reviews_v1 for insert to authenticated with check (
  reviewed_by=(select auth.uid()) and
  ((select public.be_accounting_can_v1('finance_review')) or (select public.be_accounting_can_v1('ledger_admin'))) and
  exists(select 1 from public.be_close_documents_v1 d where d.id=document_id
    and (decision not in ('VERIFIED','EXCLUDED','NOT_APPLICABLE') or d.uploaded_by<>(select auth.uid()))
    and exists(select 1 from storage.objects o where o.bucket_id='financial-close-documents-v1' and o.name=d.object_path))
);
create view public.be_close_document_status_v1 with (security_invoker=true,security_barrier=true) as
select d.*, exists(select 1 from storage.objects o where o.bucket_id='financial-close-documents-v1' and o.name=d.object_path) as uploaded,
  r.decision,r.verified_amount_mmk,r.existing_record_ref,r.remarks,r.reviewed_by,r.reviewed_at
from public.be_close_documents_v1 d
left join lateral (select decision,verified_amount_mmk,existing_record_ref,remarks,reviewed_by,reviewed_at
  from public.be_close_document_reviews_v1 r where r.document_id=d.id order by r.reviewed_at desc,r.id desc limit 1) r on true;
revoke all on public.be_close_document_status_v1 from public, anon, authenticated;
grant select on public.be_close_document_status_v1 to authenticated;
comment on table public.be_close_documents_v1 is 'Private supporting documents for Express period verification only; not a posting instruction.';
comment on table public.be_close_document_reviews_v1 is 'Append-only document review trail. Verified means document verified, not period closed or payment authorized.';
