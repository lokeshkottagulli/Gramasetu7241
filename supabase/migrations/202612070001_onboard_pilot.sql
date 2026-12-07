create table public.onboard_pilot_events (
  id uuid primary key, route text not null, type text not null check(type in ('ride','recharge','pass','fault')),
  amount integer not null check(amount >= 0), detail text, time bigint not null
);
alter table public.onboard_pilot_events enable row level security;
revoke all on public.onboard_pilot_events from public, anon, authenticated;
grant select, insert on public.onboard_pilot_events to service_role;
create view public.onboard_pilot_totals with (security_invoker=true) as
select route, sum(case when type='ride' then amount else 0 end) as fares,
sum(case when type='recharge' then amount else 0 end) as credits
from public.onboard_pilot_events group by route;
revoke all on public.onboard_pilot_totals from public, anon, authenticated;
grant select on public.onboard_pilot_totals to service_role;
