-- Grant explicit Data API table and sequence privileges to service_role
-- (Required when project default table privileges do not auto-expose new tables to service_role)

grant select, insert, update, delete on table
  public.routes,
  public.stops,
  public.route_stops,
  public.schedules,
  public.fleet_buses,
  public.staff_profiles,
  public.fare_orders,
  public.order_passengers
to service_role;

grant usage, select on all sequences in schema public to service_role;
