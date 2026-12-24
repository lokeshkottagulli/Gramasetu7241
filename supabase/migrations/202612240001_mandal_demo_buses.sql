-- Keep existing vehicle assignments and fill missing mandal routes.
insert into public.fleet_buses (id, vehicle_number, driver_name, seat_capacity, passengers, route_id, is_simulated, status)
select chr(64 + n), 'DEMO-BUS-' || lpad(n::text, 3, '0'), 'Demo Driver ' || chr(64 + n),
       52, case n when 1 then 32 when 2 then 40 else 0 end, r.id, true, 'active'
from generate_series(1, 11) as numbers(n)
join public.routes r on r.id = 'ASR-' || lpad(n::text, 2, '0')
where not exists (select 1 from public.fleet_buses b where b.route_id = r.id)
on conflict do nothing;
