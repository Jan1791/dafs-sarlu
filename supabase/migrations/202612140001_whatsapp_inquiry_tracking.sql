alter table public.inquiries
  drop constraint if exists inquiries_contact_required;

alter table public.inquiries
  add constraint inquiries_contact_required check (
    (source = 'whatsapp_cta' and nullif(trim(full_name), '') is not null)
    or (
      source <> 'whatsapp_cta'
      and (nullif(trim(email), '') is not null or nullif(trim(phone), '') is not null)
    )
  );

drop policy if exists "inquiries_public_insert" on public.inquiries;
create policy "inquiries_public_insert" on public.inquiries
  for insert to anon, authenticated
  with check (
    status = 'new'
    and source in ('public_site', 'whatsapp_cta')
    and length(trim(full_name)) between 1 and 150
    and length(trim(message)) between 1 and 5000
    and length(coalesce(email, '')) <= 255
    and length(coalesce(phone, '')) <= 30
    and length(coalesce(subject, '')) <= 200
    and (
      (source = 'whatsapp_cta' and email is null and phone is null)
      or (source = 'public_site' and (nullif(trim(email), '') is not null or nullif(trim(phone), '') is not null))
    )
  );

revoke insert on public.inquiries from anon, authenticated;
grant insert (inquiry_type, full_name, email, phone, subject, message, source)
  on public.inquiries to anon, authenticated;

create index if not exists inquiries_whatsapp_cta_created_at_idx
  on public.inquiries (created_at desc)
  where source = 'whatsapp_cta';
