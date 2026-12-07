import { groq } from '@ai-sdk/groq';
import { ToolLoopAgent, isStepCount, pipeAgentUIStreamToResponse, tool } from 'ai';
import { z } from 'zod';
import { checkoutMode, productionFares } from './checkout.js';
import { loadTransitGuide } from './guide-store.js';
import { readBody } from './http-body.js';
import { createRateLimiter, getClientIp, isTrustedBrowserOrigin } from './security.js';

const defaultGatewayModel = 'google/gemini-3.8-flash';
const defaultGroqModel = 'openai/gpt-oss-120b';
const assistantLimiter = createRateLimiter({ windowMs: 60000, max: 20, maxEntries: 2048 });

function hasGatewayAuth() {
  return Boolean(process.env.AI_GATEWAY_API_KEY?.trim() || process.env.VERCEL_OIDC_TOKEN?.trim());
}

function hasGroqAuth() {
  return Boolean(process.env.GROQ_API_KEY?.trim());
}

function hasProviderAuth() {
  return hasGatewayAuth() || hasGroqAuth();
}

function getGroqModel() {
  const model = process.env.GROQ_MODEL?.trim();
  return !model || model === 'llama-3.3-70b-versatile' ? defaultGroqModel : model;
}

function getModelLabel() {
  if (hasGatewayAuth()) {
    return process.env.AI_GATEWAY_MODEL?.trim() || defaultGatewayModel;
  }
  if (hasGroqAuth()) {
    return getGroqModel();
  }
  return process.env.AI_GATEWAY_MODEL?.trim() || defaultGatewayModel;
}

function resolveModel() {
  if (hasGatewayAuth()) {
    return process.env.AI_GATEWAY_MODEL?.trim() || defaultGatewayModel;
  }
  return groq(getGroqModel());
}

function normalize(value) {
  return String(value ?? '').trim().toLowerCase();
}

function routeFarePaise(route) {
  if (productionFares) {
    return Object.hasOwn(productionFares, route.id) ? productionFares[route.id] : null;
  }
  return Number.isSafeInteger(route.base) && route.base > 0 ? route.base * 100 : null;
}

function formatRouteSummary(route) {
  const farePaise = routeFarePaise(route);
  return {
    id: route.id,
    name: route.name,
    origin: route.stops[0],
    terminus: route.stops[route.stops.length - 1],
    stops: route.stops,
    connectivity: route.connectivity,
    frequency: route.frequency,
    fareRupees: farePaise != null ? farePaise / 100 : null,
  };
}

export const assistantTools = {
  findRoutes: tool({
    description: 'Search Gramasetu ASR district bus routes by origin stop, destination stop, route ID (e.g. ASR-01), or village/mandal keyword.',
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
        matches: matches.map(formatRouteSummary),
      };
    },
  }),

  listStops: tool({
    description: 'List bus stops in the Gramasetu network, optionally filtered by a route ID or search term.',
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
      if (q) {
        stops = stops.filter(stop => normalize(stop).includes(q));
      }
      return {
        routeId: routeMatch?.id ?? null,
        routeName: routeMatch?.name ?? null,
        stops,
      };
    },
  }),

  getBusTimings: tool({
    description: 'Look up example bus departure timings and service notes for Gramasetu corridors.',
    inputSchema: z.object({
      query: z.string().optional().describe('Optional place or corridor name such as Paderu, Araku, Chintapalli, or Bhadrachalam'),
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
            normalize(item.return).includes(q),
          )
        : guide.schedules;

      return {
        disclaimer: 'Example departure timings only; confirm current service with the operator before traveling.',
        schedules: schedules.map(item => ({
          from: item.from,
          to: item.to,
          service: item.service,
          departures: item.departures ?? [],
          returnInfo: item.return ?? null,
          note: item.note ?? null,
        })),
      };
    },
  }),

  getFareAndFleet: tool({
    description: 'Calculate total passenger fare for a route and/or check simulated demo bus capacity and occupancy.',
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
          const perPassengerPaise = routeFarePaise(route);
          fareQuote = {
            routeId: route.id,
            routeName: route.name,
            passengers,
            perPassengerRupees: perPassengerPaise != null ? perPassengerPaise / 100 : null,
            totalRupees: perPassengerPaise != null ? (perPassengerPaise * passengers) / 100 : null,
            checkoutMode,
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

export const passengerAgent = new ToolLoopAgent({
  model: getModelLabel(),
  instructions: baseInstructions,
  callOptionsSchema: z.object({
    language: z.enum(['en', 'te']).default('en'),
  }),
  prepareCall: ({ options, ...settings }) => ({
    ...settings,
    model: resolveModel(),
    ...(!hasGatewayAuth() && getGroqModel().startsWith('openai/gpt-oss-') && {
      providerOptions: { groq: { parallelToolCalls: false } },
    }),
    instructions: `${baseInstructions}\n\nRespond in ${options.language === 'te' ? 'Telugu (తెలుగు), keeping official place/route codes like ASR-01 readable' : 'English'}.`,
  }),
  tools: assistantTools,
  stopWhen: isStepCount(6),
});

function safeStreamError(error) {
  const status = error?.statusCode ?? error?.status;
  if (status === 401 || status === 403) {
    return 'Assistant API authentication failed. Check the configured API key or Vercel OIDC.';
  }
  if (status === 402) {
    return 'AI provider credits or budget limit reached.';
  }
  if (status === 429) {
    return 'Assistant is temporarily rate-limited. Please wait a moment and try again.';
  }
  return 'The passenger assistant could not complete this request. Try again.';
}

function sendJson(response, status, body) {
  response.writeHead(status).end(JSON.stringify(body));
}

export async function handleAssistant(request, response, path) {
  if (path === '/api/assistant/status') {
    if (request.method !== 'GET') return sendJson(response, 405, { error: 'method' });
    return sendJson(response, 200, { configured: hasProviderAuth() });
  }

  if (path !== '/api/assistant') {
    return sendJson(response, 404, { error: 'unknownEndpoint' });
  }
  if (request.method !== 'POST') {
    return sendJson(response, 405, { error: 'method' });
  }
  if (!isTrustedBrowserOrigin(request)) {
    return sendJson(response, 403, { error: 'forbiddenOrigin' });
  }
  if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) {
    return sendJson(response, 415, { error: 'contentType' });
  }
  if (!hasProviderAuth()) {
    return sendJson(response, 503, { error: 'assistantUnavailable' });
  }

  const limit = assistantLimiter.check(getClientIp(request));
  if (!limit.allowed) {
    response.setHeader('Retry-After', String(limit.retryAfter));
    return sendJson(response, 429, { error: 'tooManyRequests' });
  }

  let body;
  try {
    body = JSON.parse(await readBody(request, 32768));
  } catch {
    return sendJson(response, 400, { error: 'invalidRequest' });
  }

  const messages = body?.messages;
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 20) {
    return sendJson(response, 400, { error: 'invalidMessages' });
  }
  const language = body?.language === 'te' ? 'te' : 'en';

  const controller = new AbortController();
  const onClose = () => {
    if (!response.writableEnded) controller.abort();
  };
  response.on('close', onClose);

  try {
    await pipeAgentUIStreamToResponse({
      response,
      agent: passengerAgent,
      uiMessages: messages,
      options: { language },
      abortSignal: controller.signal,
      timeout: 45000,
      onError: safeStreamError,
    });
  } catch {
    if (!response.headersSent) {
      sendJson(response, 502, { error: 'assistantStreamFailed' });
    } else if (!response.writableEnded) {
      response.end();
    }
  } finally {
    response.off('close', onClose);
  }
}
