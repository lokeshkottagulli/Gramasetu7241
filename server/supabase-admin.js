import { createClient } from '@supabase/supabase-js';
import { handleStaffRequest } from '../supabase/functions/admin-api/handler.ts';
import { readBody } from './http-body.js';
import { isTrustedBrowserOrigin } from './security.js';
import { recentPassengerBookings, recentCitizenPasses, findCitizenPass, saveCitizenPass, localFleet, updateBus } from './onboard.js';

export async function handleSupabaseAdmin(request, response, pathname) {
  if (request.method === 'POST' && !isTrustedBrowserOrigin(request)) {
    return response.writeHead(403).end(JSON.stringify({ error: 'forbiddenOrigin' }));
  }
  let body;
  if (request.method === 'POST') {
    try { body = await readBody(request, 160000); }
    catch { return response.writeHead(413).end(JSON.stringify({ error: 'requestTooLarge' })); }
  }
  const req = new Request(new URL(pathname, 'http://localhost'), {
    method: request.method,
    headers: { authorization: request.headers.authorization ?? '' },
    body,
  });
  const url = process.env.SUPABASE_URL;
  const result = await handleStaffRequest(req, () => createClient(url, process.env.SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  }), url, process.env.SUPABASE_PUBLISHABLE_KEY, key => process.env[key], {
    recentPassengerBookings, recentCitizenPasses, findCitizenPass, saveCitizenPass, fleet:localFleet, updateBus,
  });
  response.writeHead(result.status).end(await result.text());
}
