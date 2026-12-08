-- Citalio schema. Each customer sees only their own rows (row-level security).
create table if not exists public.businesses (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  trade text,
  city text,
  state text,
  phone text,
  website text,
  hours text,
  areas text[] default '{}',
  services jsonb default '[]',
  faqs jsonb default '[]',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.builds (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  files jsonb not null,
  created_at timestamptz default now()
);

alter table public.businesses enable row level security;
alter table public.builds enable row level security;

drop policy if exists "own businesses" on public.businesses;
create policy "own businesses" on public.businesses
  for all to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());

drop policy if exists "own builds" on public.builds;
create policy "own builds" on public.builds
  for all to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());

create index if not exists builds_business_idx on public.builds(business_id, created_at desc);

alter table public.businesses add column if not exists email text;
alter table public.businesses add column if not exists license text;
alter table public.businesses add column if not exists years text;
alter table public.businesses add column if not exists about text;
