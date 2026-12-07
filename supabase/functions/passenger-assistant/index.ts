import { createClient } from 'npm:@supabase/supabase-js@2';
import { createGroq } from 'npm:@ai-sdk/groq@4';
import { ToolLoopAgent, createAgentUIStreamResponse, isStepCount, tool } from 'npm:ai@7';
import { z } from 'npm:zod@4';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

const defaultGatewayModel = 'google/gemini-3.8-flash';
const defaultGroqModel = 'openai/gpt-oss-120b';

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function getSupabaseReadClient() {
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  let pubKey = '';
  try {
    const parsed = JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') ?? '{}');
    pubKey = parsed?.default ?? '';
  } catch {
    pubKey = '';
  }
  pubKey = pubKey || (Deno.env.get('SUPABASE_ANON_KEY') ?? '');
  return createClient(url, pubKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function hasGatewayAuth() {
  return Boolean((Deno.env.get('AI_GATEWAY_API_KEY') ?? '').trim());
}

function hasGroqAuth() {
  return Boolean((Deno.env.get('GROQ_API_KEY') ?? '').trim());
}

function hasProviderAuth() {
  return hasGatewayAuth() || hasGroqAuth();
}

function getGroqModel() {
  const model = Deno.env.get('GROQ_MODEL')?.trim();
  return !model || model === 'llama-3.3-70b-versatile' ? defaultGroqModel : model;
}

function resolveModel() {
  if (hasGatewayAuth()) {
    return (Deno.env.get('AI_GATEWAY_MODEL') ?? '').trim() || defaultGatewayModel;
  }
  const groq = createGroq({ apiKey: (Deno.env.get('GROQ_API_KEY') ?? '').trim() });
  return groq(getGroqModel());
}

function normalize(value: unknown): string {
  return String(value ?? '').trim().toLowerCase();
}

async function loadTransitGuide() {
  const supabase = getSupabaseReadClient();
  const [routesRes, routeStopsRes, schedulesRes, fleetRes] = await Promise.all([
    supabase.from('routes').select('id, name, connectivity, base_fare_paise, frequency, sort_order').order('sort_order'),
    supabase.from('route_stops').select('route_id, stop_order, stops(name)').order('stop_order'),
    supabase.from('schedules').select('from_place, to_place, service, departures, return_info, note, sort_order').order('sort_order'),
    supabase.from('fleet_buses').select('id, vehicle_number, driver_name, seat_capacity, passengers, is_simulated, status').order('id'),
  ]);

  const stopsByRoute = new Map<string, string[]>();
  for (const row of (routeStopsRes.data ?? []) as Array<{ route_id: string; stops: { name: string } | null }>) {
    const name = row.stops?.name;
    if (!name) continue;
    const list = stopsByRoute.get(row.route_id) ?? [];
    list.push(name);
    stopsByRoute.set(row.route_id, list);
  }

  const routes = (routesRes.data ?? []).map(r => ({
    id: r.id,
    name: r.name,
    stops: stopsByRoute.get(r.id) ?? [],
    connectivity: r.connectivity,
    basePaise: r.base_fare_paise,
    frequency: r.frequency,
  }));

  const stops = [...new Set(routes.flatMap(r => r.stops))];
  const schedules = (schedulesRes.data ?? []).map(s => ({
    from: s.from_place,
    to: s.to_place,
    service: s.service,
    departures: s.departures ?? [],
    returnInfo: s.return_info ?? null,
    note: s.note ?? null,
  }));

  const fleet = (fleetRes.data ?? []).map(bus => ({
    vehicleNumber: bus.vehicle_number,
    driverName: bus.driver_name,
    seatCapacity: bus.seat_capacity,
    passengers: bus.passengers,
    status: bus.status,
    simulated: bus.is_simulated,
  }));

  return { routes, stops, schedules, fleet };
}

const assistantTools = {
  findRoutes: tool({
    description: 'Search Gramasetu ASR district bus routes stored in Supabase by origin stop, destination stop, route ID (e.g. ASR-01), or keyword.',
    inputSchema: z.object({
      from: z.string().optional().describe('Origin or boarding stop name (partial match allowed)'),
      to: z.string().optional().describe('Destination stop name (partial match allowed)'),
      query: z.string().optional().describe('Route ID, mandal name, stop, or connection keyword'),
    }),
    execute: async ({ from, to, query }) => {
      const guide = await loadTransitGuide();
      const fromQ = normalize(from);
      const toQ = normalize(to);
      const textQ = normalize(query);

      const matches = guide.routes.filter(route => {
        const stops = route.stops.map(normalize);
        const matchesFrom = !fromQ || stops.some(stop => stop.includes(fromQ));
        const matchesTo = !toQ || stops.some(stop => stop.includes(toQ));
        const matchesQuery = !textQ ||
          normalize(route.id).includes(textQ) ||
          normalize(route.name).includes(textQ) ||
          normalize(route.connectivity).includes(textQ) ||
          stops.some(stop => stop.includes(textQ));
        return matchesFrom && matchesTo && matchesQuery;
      });

      return {
        totalRoutesInDistrict: guide.routes.length,
        matches: matches.map(r => ({
          id: r.id,
          name: r.name,
          origin: r.stops[0] ?? null,
          terminus: r.stops[r.stops.length - 1] ?? null,
          stops: r.stops,
          connectivity: r.connectivity,
          frequency: r.frequency,
          fareRupees: r.basePaise / 100,
        })),
      };
    },
  }),

  listStops: tool({
    description: 'List bus stops in the Gramasetu network from Supabase, optionally filtered by a route ID or search term.',
    inputSchema: z.object({
      routeId: z.string().optional().describe('Optional route code like ASR-01'),
      query: z.string().optional().describe('Optional partial stop name filter'),
    }),
    execute: async ({ routeId, query }) => {
      const guide = await loadTransitGuide();
      const routeCode = normalize(routeId);
      const q = normalize(query);
      let stops = guide.stops;
      let routeMatch = null;
      if (routeCode) {
        routeMatch = guide.routes.find(route => normalize(route.id) === routeCode) ?? null;
        stops = routeMatch ? routeMatch.stops : [];
      }
      if (q) stops = stops.filter(stop => normalize(stop).includes(q));
      return { routeId: routeMatch?.id ?? null, routeName: routeMatch?.name ?? null, stops };
    },
  }),

  getBusTimings: tool({
    description: 'Look up example bus departure timings and service notes from Supabase for Gramasetu corridors.',
    inputSchema: z.object({
      query: z.string().optional().describe('Optional place or corridor name'),
    }),
    execute: async ({ query }) => {
      const guide = await loadTransitGuide();
      const q = normalize(query);
      const schedules = q
        ? guide.schedules.filter(item =>
          normalize(item.from).includes(q) ||
          normalize(item.to).includes(q) ||
          normalize(item.service).includes(q) ||
          normalize(item.note).includes(q) ||
          normalize(item.returnInfo).includes(q),
        )
        : guide.schedules;

      return {
        disclaimer: 'Example departure timings only; confirm current service with the operator before traveling.',
        schedules,
      };
    },
  }),

  getFareAndFleet: tool({
    description: 'Calculate total passenger fare for a route and/or check simulated demo bus capacity and occupancy from Supabase.',
    inputSchema: z.object({
      routeId: z.string().optional().describe('Route ID such as ASR-01'),
      passengers: z.number().int().min(1).max(20).optional().describe('Number of passengers (1 to 20)'),
      includeFleet: z.boolean().optional().describe('Include simulated demo fleet occupancy'),
    }),
    execute: async ({ routeId, passengers = 1, includeFleet = true }) => {
      const guide = await loadTransitGuide();
      let fareQuote = null;
      if (routeId) {
        const route = guide.routes.find(item => normalize(item.id) === normalize(routeId));
        if (route) {
          fareQuote = {
            routeId: route.id,
            routeName: route.name,
            passengers,
            perPassengerRupees: route.basePaise / 100,
            totalRupees: (route.basePaise * passengers) / 100,
          };
        }
      }
      return {
        fareQuote,
        fleet: includeFleet
          ? {
            simulated: true,
            buses: guide.fleet.map(bus => ({
              vehicleNumber: bus.vehicleNumber,
              driverName: bus.driverName,
              seatCapacity: bus.seatCapacity,
              passengers: bus.passengers,
              emptySeats: Math.max(0, bus.seatCapacity - bus.passengers),
            })),
          }
          : null,
      };
    },
  }),
};

const baseInstructions = `You are the Gramasetu walk-up bus passenger assistant for Alluri Sitharama Raju (ASR) district, Andhra Pradesh.

Rules:
- Always call the provided tools before stating routes, stops, departure timings, fares, or fleet numbers.
- Search using the guide's English place names, even when responding in Telugu. Match both ends and the direction of travel before quoting departure times.
- Never invent stops, departure times, live GPS positions, or ticket confirmations.
- State clearly when timings are example departures only ("confirm with the operator") and when fleet/bus tracking values are simulated demo data.
- Only include fleet occupancy when the passenger asks about buses, seats, or fleet status (pass includeFleet: false for pure fare questions).
- Guide passengers to the matching page in Gramasetu (Routes, Bus Timings, Pay Fare, Track Bus, Status) when helpful.
- Write clean plain text only (never use Markdown asterisks like ** or *). Use short lines and • bullets when listing items.`;

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const { pathname } = new URL(req.url);
  if (pathname.endsWith('/status')) {
    if (req.method !== 'GET') return json(405, { error: 'method' });
    return json(200, { configured: hasProviderAuth(), backend: 'supabase' });
  }

  if (req.method !== 'POST') return json(405, { error: 'method' });
  if (!hasProviderAuth()) return json(503, { error: 'assistantUnavailable' });

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(await req.text());
  } catch {
    return json(400, { error: 'invalidRequest' });
  }

  const messages = body?.messages;
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 20) {
    return json(400, { error: 'invalidMessages' });
  }
  const language = body?.language === 'te' ? 'te' : 'en';

  const agent = new ToolLoopAgent({
    model: resolveModel(),
    ...(!hasGatewayAuth() && getGroqModel().startsWith('openai/gpt-oss-') && {
      providerOptions: { groq: { parallelToolCalls: false } },
    }),
    instructions: `${baseInstructions}\n\nRespond in ${language === 'te' ? 'Telugu (తెలుగు), keeping official place/route codes like ASR-01 readable' : 'English'}.`,
    tools: assistantTools,
    stopWhen: isStepCount(6),
  });

  const res = await createAgentUIStreamResponse({
    agent,
    uiMessages: messages,
    abortSignal: req.signal,
  });

  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(corsHeaders)) {
    headers.set(k, v);
  }
  return new Response(res.body, { status: res.status, headers });
});
