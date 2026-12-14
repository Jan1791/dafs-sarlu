create table if not exists public.construction_estimates (
  id uuid primary key default gen_random_uuid(),
  reference varchar(50) not null unique default (
    'EST-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
  ),
  client_name varchar(150) not null,
  email varchar(255),
  phone varchar(30),
  project_type varchar(120) not null,
  location varchar(250),
  area_m2 numeric(12, 2) check (area_m2 is null or area_m2 > 0),
  finish_level varchar(120),
  estimated_amount numeric(14, 2) check (estimated_amount is null or estimated_amount >= 0),
  currency varchar(3) not null default 'USD' check (currency in ('USD', 'CDF', 'EUR')),
  status varchar(30) not null default 'draft'
    check (status in ('draft', 'in_progress', 'sent', 'accepted', 'rejected', 'archived')),
  notes text not null default '',
  created_by uuid references public.profiles (id) on delete set null,
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists construction_estimates_status_created_at_idx
  on public.construction_estimates (status, created_at desc);

drop trigger if exists construction_estimates_set_updated_at on public.construction_estimates;
create trigger construction_estimates_set_updated_at before update on public.construction_estimates
  for each row execute function public.set_updated_at();

alter table public.construction_estimates enable row level security;
drop policy if exists "construction_estimates_admin_manage" on public.construction_estimates;
create policy "construction_estimates_admin_manage" on public.construction_estimates
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

grant select, insert, update, delete on public.construction_estimates to authenticated;
