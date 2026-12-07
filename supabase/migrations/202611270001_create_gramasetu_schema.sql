-- Gramasetu core transit catalog, staff roles, and ticketing tables
-- Strictly applies RLS and least-privilege grants across public schema.

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = pg_catalog.now();
  return new;
end;
$$;

create table if not exists public.routes (
  id text primary key check (id ~ '^ASR-[0-9]{2}$'),
  name text not null,
  connectivity text not null,
  base_fare_paise integer not null check (base_fare_paise > 0 and base_fare_paise <= 1000000),
  frequency text not null,
  sort_order integer not null check (sort_order > 0),
  created_at timestamptz not null default now()
);

create table if not exists public.stops (
  id bigint generated always as identity primary key,
  name text not null unique,
  latitude double precision check (latitude is null or (latitude >= -90 and latitude <= 90)),
  longitude double precision check (longitude is null or (longitude >= -180 and longitude <= 180)),
  created_at timestamptz not null default now()
);

create table if not exists public.route_stops (
  route_id text not null references public.routes(id) on delete cascade,
  stop_id bigint not null references public.stops(id) on delete restrict,
  stop_order integer not null check (stop_order >= 0),
  primary key (route_id, stop_order),
  unique (route_id, stop_id)
);

create index if not exists route_stops_stop_id_idx on public.route_stops (stop_id);

create table if not exists public.schedules (
  id bigint generated always as identity primary key,
  from_place text not null,
  to_place text not null,
  service text not null,
  service_te text,
  departures text[] not null default '{}',
  return_info text,
  return_info_te text,
  note text,
  note_te text,
  sort_order integer not null check (sort_order > 0),
  unique (from_place, to_place, sort_order)
);

create table if not exists public.fleet_buses (
  id text primary key,
  vehicle_number text not null unique,
  driver_name text not null,
  seat_capacity integer not null check (seat_capacity > 0 and seat_capacity <= 120),
  passengers integer not null default 0 check (passengers >= 0 and passengers <= seat_capacity),
  route_id text references public.routes(id) on delete set null,
  is_simulated boolean not null default true,
  status text not null default 'active' check (status in ('active', 'maintenance', 'inactive')),
  updated_at timestamptz not null default now()
);

create index if not exists fleet_buses_route_id_idx on public.fleet_buses (route_id);

create trigger fleet_buses_set_updated_at
  before update on public.fleet_buses
  for each row execute function public.set_updated_at();

create table if not exists public.staff_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-zA-Z0-9._-]{1,50}$'),
  role text not null check (role in ('admin', 'finance', 'operations')),
  created_at timestamptz not null default now()
);

create table if not exists public.fare_orders (
  id bigint generated always as identity primary key,
  reference text not null unique check (reference ~ '^GR[a-f0-9]{24}$'),
  request_id uuid unique,
  access_token_hash text not null unique,
  mode text not null check (mode in ('demo', 'razorpay-test', 'razorpay-live', 'live')),
  route_id text not null references public.routes(id) on delete restrict,
  boarding_stop text not null,
  destination_stop text not null,
  passengers integer not null check (passengers >= 1 and passengers <= 20),
  amount_paise integer not null check (amount_paise > 0),
  payment_status text not null default 'pending' check (payment_status in ('pending', 'paid', 'failed', 'refunded')),
  provider_order_id text unique,
  provider_payment_id text unique,
  creation_lease_until timestamptz,
  boarding_token text unique,
  user_id uuid references auth.users(id) on delete set null,
  paid_at timestamptz,
  expires_at timestamptz,
  failed_at timestamptz,
  refunded_at timestamptz,
  boarded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (boarding_stop <> destination_stop)
);

create index if not exists fare_orders_route_id_idx on public.fare_orders (route_id);
create index if not exists fare_orders_user_id_idx on public.fare_orders (user_id);
create index if not exists fare_orders_updated_at_idx on public.fare_orders (updated_at desc, id desc);
create index if not exists fare_orders_payment_status_idx on public.fare_orders (payment_status, updated_at desc);

create trigger fare_orders_set_updated_at
  before update on public.fare_orders
  for each row execute function public.set_updated_at();

create table if not exists public.order_passengers (
  id bigint generated always as identity primary key,
  order_id bigint not null references public.fare_orders(id) on delete cascade,
  passenger_index integer not null check (passenger_index >= 0 and passenger_index < 20),
  passenger_name text not null check (char_length(trim(passenger_name)) between 1 and 100),
  age integer not null check (age >= 0 and age <= 125),
  created_at timestamptz not null default now(),
  unique (order_id, passenger_index)
);

-- Enable Row Level Security on all public tables
alter table public.routes enable row level security;
alter table public.stops enable row level security;
alter table public.route_stops enable row level security;
alter table public.schedules enable row level security;
alter table public.fleet_buses enable row level security;
alter table public.staff_profiles enable row level security;
alter table public.fare_orders enable row level security;
alter table public.order_passengers enable row level security;

-- Least privilege grants
revoke all on table
  public.routes,
  public.stops,
  public.route_stops,
  public.schedules,
  public.fleet_buses,
  public.staff_profiles,
  public.fare_orders,
  public.order_passengers
from anon, authenticated;

grant select on table
  public.routes,
  public.stops,
  public.route_stops,
  public.schedules,
  public.fleet_buses
to anon, authenticated;

grant select on table
  public.staff_profiles,
  public.fare_orders,
  public.order_passengers
to authenticated;

create policy "Public read access for routes"
  on public.routes for select to anon, authenticated using (true);

create policy "Public read access for stops"
  on public.stops for select to anon, authenticated using (true);

create policy "Public read access for route_stops"
  on public.route_stops for select to anon, authenticated using (true);

create policy "Public read access for schedules"
  on public.schedules for select to anon, authenticated using (true);

create policy "Public read access for fleet_buses"
  on public.fleet_buses for select to anon, authenticated using (true);

create policy "Staff can read own profile"
  on public.staff_profiles for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can read own fare orders"
  on public.fare_orders for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can read own order passengers"
  on public.order_passengers for select to authenticated
  using (
    exists (
      select 1
      from public.fare_orders fo
      where fo.id = order_id
        and fo.user_id = (select auth.uid())
    )
  );
