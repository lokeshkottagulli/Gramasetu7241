create table public.citizen_passes (
  id uuid primary key,
  holder text not null check (length(trim(holder)) between 1 and 100),
  starts date not null,
  ends date not null check (ends >= starts),
  issuer text not null,
  issued_at timestamptz not null default now()
);
create index citizen_passes_issued_at on public.citizen_passes(issued_at desc);
alter table public.citizen_passes enable row level security;
revoke all on public.citizen_passes from public, anon, authenticated;
grant select, insert on public.citizen_passes to service_role;
