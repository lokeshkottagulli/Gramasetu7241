import { loadTransitGuide } from './guide-store.js';
import { handleCheckout, productionFares } from './checkout.js';
import { handleAdmin } from './admin.js';
import { handleSupabaseAdmin } from './supabase-admin.js';
import { handleAssistant } from './assistant.js';
import { applySecurityHeaders } from './security.js';

function applyFareOverrides(guideData) {
  if (!productionFares) return guideData;
  return {
    ...guideData,
    routes: guideData.routes.map(route => ({
      ...route,
      base: Object.hasOwn(productionFares, route.id) ? productionFares[route.id] / 100 : null,
    })),
  };
}

const guideEndpoints = new Set(['/api/health', '/api/guide', '/api/routes', '/api/stops', '/api/schedules', '/api/fleet']);

export function handleApi(request, response, next) {
  const pathname = request.url.split('?', 1)[0];
  if (pathname !== '/api' && !pathname.startsWith('/api/')) return next();

  applySecurityHeaders(response);
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-cache');
  if (pathname.startsWith('/api/admin-api/') && process.env.VITE_ADMIN_BACKEND === 'supabase-node') {
    response.setHeader('Cache-Control', 'no-store');
    return void handleSupabaseAdmin(request, response, pathname).catch(() => {
      response.writeHead(502).end(JSON.stringify({ error: 'adminDataUnavailable' }));
    });
  }
  if (pathname.startsWith('/api/admin/')) {
    response.setHeader('Cache-Control', 'no-store');
    return void handleAdmin(request, response, pathname).catch(() => {
      response.writeHead(502).end(JSON.stringify({ error: 'adminDataUnavailable' }));
    });
  }
  if (pathname.startsWith('/api/checkout/')) {
    response.setHeader('Cache-Control', 'no-store');
    return void handleCheckout(request, response, pathname).catch(() => {
      if (!response.headersSent) response.writeHead(500).end(JSON.stringify({ error: 'checkoutError' }));
      else response.end();
    });
  }
  if (pathname === '/api/assistant' || pathname.startsWith('/api/assistant/')) {
    response.setHeader('Cache-Control', 'no-store');
    return void handleAssistant(request, response, pathname).catch(() => {
      if (!response.headersSent) response.writeHead(502).end(JSON.stringify({ error: 'assistantError' }));
      else response.end();
    });
  }
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(405, { Allow: 'GET, HEAD' });
    return response.end(JSON.stringify({ error: 'Method not allowed' }));
  }
  if (!guideEndpoints.has(pathname)) {
    const missing = JSON.stringify({ error: 'Endpoint not found' });
    response.writeHead(404, { 'Content-Length': Buffer.byteLength(missing) });
    return response.end(request.method === 'HEAD' ? undefined : missing);
  }
  if (pathname === '/api/health') {
    const ok = JSON.stringify({ status: 'ok' });
    response.writeHead(200, { 'Content-Length': Buffer.byteLength(ok) });
    return response.end(request.method === 'HEAD' ? undefined : ok);
  }

  return void loadTransitGuide()
    .then(rawGuide => {
      const publicGuide = applyFareOverrides(rawGuide);
      const dataMap = {
        '/api/guide': publicGuide,
        '/api/routes': publicGuide.routes,
        '/api/stops': publicGuide.stops,
        '/api/schedules': publicGuide.schedules,
        '/api/fleet': publicGuide.fleet,
      };
      const body = JSON.stringify(dataMap[pathname]);
      response.writeHead(200, { 'Content-Length': Buffer.byteLength(body) });
      response.end(request.method === 'HEAD' ? undefined : body);
    })
    .catch(() => {
      if (!response.headersSent) {
        response.writeHead(502).end(JSON.stringify({ error: 'guideUnavailable' }));
      }
    });
}
