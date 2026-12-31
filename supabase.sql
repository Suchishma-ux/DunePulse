create table public.plans (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  settings jsonb not null,
  zones jsonb not null,
  water jsonb not null,
  profit integer not null
);

-- No policies: only the backend's secret key can read or write.
alter table public.plans enable row level security;
grant select, insert on public.plans to service_role;
