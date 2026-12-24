import { guide as fallbackGuide } from './guide-data.js';
import { createServerSupabaseClient, isSupabaseConfigured } from './supabase.js';

import { localFleet } from './onboard.js';
function localGuide() {
  return {...fallbackGuide, fleet:localFleet()};
}
const CACHE_TTL_MS = 30000;
let cachedGuide = null;
let cachedAt = 0;

function mapSupabaseGuide(routesRows, routeStopsRows, schedulesRows, fleetRows) {
  const stopsByRoute = new Map();
  const stopCoords = {};

  for (const row of routeStopsRows ?? []) {
    const stop = row.stops;
    if (!stop?.name) continue;
    if (Number.isFinite(stop.latitude) && Number.isFinite(stop.longitude)) {
      stopCoords[stop.name] = [stop.latitude, stop.longitude];
    }
    const list = stopsByRoute.get(row.route_id) ?? [];
    list.push(stop.name);
    stopsByRoute.set(row.route_id, list);
  }

  const routes = (routesRows ?? []).map(route => ({
    id: route.id,
    name: route.name,
    stops: stopsByRoute.get(route.id) ?? [],
    connectivity: route.connectivity,
    base: Number.isFinite(route.base_fare_paise) ? route.base_fare_paise / 100 : null,
    basePaise: route.base_fare_paise,
    frequency: route.frequency,
  }));

  const stops = [...new Set(routes.flatMap(route => route.stops))];
  const schedules = (schedulesRows ?? []).map(item => ({
    from: item.from_place,
    to: item.to_place,
    service: item.service,
    serviceTe: item.service_te ?? undefined,
    departures: Array.isArray(item.departures) && item.departures.length ? item.departures : undefined,
    return: item.return_info ?? undefined,
    returnTe: item.return_info_te ?? undefined,
    note: item.note ?? undefined,
    noteTe: item.note_te ?? undefined,
  }));

  const fleet = (fleetRows ?? []).map(bus => ({
    id: bus.id,
    vehicleNumber: bus.vehicle_number,
    driverName: bus.driver_name,
    seatCapacity: bus.seat_capacity,
    passengers: bus.passengers,
    routeId: bus.route_id ?? null,
    status: bus.status ?? 'active',
    isSimulated: bus.is_simulated ?? true,
  }));

  return { routes, stops, stopCoords, schedules, fleet, source: 'supabase' };
}

/** Loads transit guide from Supabase Postgres with brief caching and bundled fallback. */
export async function loadTransitGuide({ force = false } = {}) {
  if (!isSupabaseConfigured()) {
    return localGuide();
  }

  const now = Date.now();
  if (!force && cachedGuide && now - cachedAt < CACHE_TTL_MS) {
    return cachedGuide;
  }

  const supabase = createServerSupabaseClient();
  if (!supabase) return localGuide();

  try {
    const [routesRes, routeStopsRes, schedulesRes, fleetRes] = await Promise.all([
      supabase.from('routes').select('id, name, connectivity, base_fare_paise, frequency, sort_order').order('sort_order', { ascending: true }),
      supabase.from('route_stops').select('route_id, stop_order, stops(name, latitude, longitude)').order('stop_order', { ascending: true }),
      supabase.from('schedules').select('from_place, to_place, service, service_te, departures, return_info, return_info_te, note, note_te, sort_order').order('sort_order', { ascending: true }),
      supabase.from('fleet_buses').select('id, vehicle_number, driver_name, seat_capacity, passengers, route_id, is_simulated, status').order('id', { ascending: true }),
    ]);

    if (routesRes.error || routeStopsRes.error || schedulesRes.error || fleetRes.error || !routesRes.data?.length) {
      return cachedGuide ?? localGuide();
    }

    cachedGuide = mapSupabaseGuide(routesRes.data, routeStopsRes.data, schedulesRes.data, fleetRes.data);
    cachedAt = now;
    return cachedGuide;
  } catch {
    return cachedGuide ?? localGuide();
  }
}
