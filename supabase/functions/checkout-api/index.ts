import { handleRecharge } from '../_shared/recharge.js';
import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

const TICKET_PREFIX = 'GIRI-RADHAM-BOARDING:';
const DEMO_QR_PREFIX = 'GIRI-RADHAM-DEMO-PAYMENT:';
const UUID_RE = /^[a-f0-9-]{36}$/i;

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

function getAdminClient() {
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  let secretKey = '';
  try {
    const parsed = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
    secretKey = parsed?.default ?? '';
  } catch {
    secretKey = '';
  }
  secretKey = secretKey || (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
  if (!url || !secretKey) {
    throw new Error('Missing Supabase backend credentials');
  }
  return createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function randomHex(byteCount: number): string {
  const bytes = new Uint8Array(byteCount);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

function randomBase64Url(byteCount: number): string {
  const bytes = new Uint8Array(byteCount);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function hmacSha256Hex(secret: string, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return new Uint8Array(sig);
}

function hexToBytes(hex: string): Uint8Array | null {
  if (!/^[a-f0-9]+$/i.test(hex) || hex.length % 2 !== 0) return null;
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function getRazorpayConfig() {
  const requestedMode = (Deno.env.get('PAYMENT_MODE') ?? '').trim();
  const testKey = (Deno.env.get('RAZORPAY_TEST_KEY_ID') ?? '').trim();
  const testSecret = (Deno.env.get('RAZORPAY_TEST_KEY_SECRET') ?? '').trim();
  const liveKey = (Deno.env.get('RAZORPAY_LIVE_KEY_ID') ?? '').trim();
  const liveSecret = (Deno.env.get('RAZORPAY_LIVE_KEY_SECRET') ?? '').trim();
  const webhookSecret = (Deno.env.get('RAZORPAY_LIVE_WEBHOOK_SECRET') ?? '').trim();
  const boardingToken = (Deno.env.get('BOARDING_API_TOKEN') ?? '').trim();
  const validityMinutes = Number(Deno.env.get('PAYMENT_TICKET_VALIDITY_MINUTES') ?? '720');
  let fareOverrides: Record<string, number> | null = null;
  try {
    const rawFares = Deno.env.get('PAYMENT_ROUTE_FARES');
    if (rawFares) fareOverrides = JSON.parse(rawFares);
  } catch {
    fareOverrides = null;
  }

  const testConfigured = /^rzp_test_[A-Za-z0-9]+$/.test(testKey) && Boolean(testSecret);
  const liveConfigured = /^rzp_live_[A-Za-z0-9]+$/.test(liveKey) && Boolean(liveSecret) && webhookSecret.length >= 32;

  let mode: 'demo' | 'razorpay-test' | 'razorpay-live' = 'demo';
  if (requestedMode === 'razorpay-live' && liveConfigured) {
    mode = 'razorpay-live';
  } else if (requestedMode !== 'demo' && testConfigured) {
    mode = 'razorpay-test';
  }

  return {
    mode,
    key: mode === 'razorpay-live' ? liveKey : mode === 'razorpay-test' ? testKey : '',
    secret: mode === 'razorpay-live' ? liveSecret : mode === 'razorpay-test' ? testSecret : '',
    webhookSecret,
    boardingToken,
    validityMinutes: Number.isSafeInteger(validityMinutes) && validityMinutes >= 1 && validityMinutes <= 10080 ? validityMinutes : 720,
    fareOverrides,
  };
}

async function razorpayRequest(key: string, secret: string, path: string, body?: Record<string, unknown>) {
  const credentials = btoa(`${key}:${secret}`);
  const response = await fetch(`https://api.razorpay.com/v1/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Basic ${credentials}`,
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Razorpay API HTTP ${response.status}`);
  return response.json();
}

async function validRazorpayProof(secret: string, orderId: string, proof: Record<string, unknown> | undefined): Promise<boolean> {
  if (!proof || typeof proof !== 'object') return false;
  const rzpOrderId = proof.razorpay_order_id;
  const rzpPaymentId = proof.razorpay_payment_id;
  const rzpSig = proof.razorpay_signature;
  if (
    rzpOrderId !== orderId ||
    typeof rzpPaymentId !== 'string' ||
    !/^pay_[A-Za-z0-9]+$/.test(rzpPaymentId) ||
    typeof rzpSig !== 'string' ||
    !/^[a-f0-9]{64}$/i.test(rzpSig)
  ) {
    return false;
  }
  const expected = await hmacSha256Hex(secret, `${orderId}|${rzpPaymentId}`);
  const supplied = hexToBytes(rzpSig);
  return supplied ? timingSafeEqual(expected, supplied) : false;
}

async function optionalUserId(req: Request, supabaseAdmin: ReturnType<typeof createClient>): Promise<string | null> {
  const auth = req.headers.get('authorization') ?? '';
  if (!auth.toLowerCase().startsWith('bearer ')) return null;
  const token = auth.slice(7).trim();
  if (!token || token.startsWith('sb_publishable_') || token.startsWith('sb_secret_')) return null;
  try {
    const { data, error } = await supabaseAdmin.auth.getUser(token);
    return error || !data.user ? null : data.user.id;
  } catch {
    return null;
  }
}

function ticketResponse(order: Record<string, unknown>) {
  if (order.refunded_at || order.payment_status === 'refunded') {
    return { status: 'refunded' };
  }
  if (order.boarded_at) {
    return { status: 'used' };
  }
  if (order.payment_status === 'paid' && typeof order.boarding_token === 'string') {
    const expiresMs = order.expires_at ? Date.parse(String(order.expires_at)) : null;
    if (expiresMs !== null && expiresMs <= Date.now()) {
      return { status: 'expired' };
    }
    return {
      status: 'paid',
      ticket: order.boarding_token,
      paidAt: order.paid_at ? Date.parse(String(order.paid_at)) : Date.now(),
      ...(expiresMs !== null ? { expiresAt: expiresMs } : {}),
    };
  }
  if (order.payment_status === 'failed') {
    return { status: 'failed' };
  }
  return null;
}

function actionFromUrl(reqUrl: string): string {
  const { pathname } = new URL(reqUrl);
  const idx = pathname.indexOf('/checkout-api');
  if (idx === -1) return '';
  return pathname.slice(idx + '/checkout-api'.length).replace(/^\/+/, '');
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const supabaseAdmin = getAdminClient();
  const cfg = getRazorpayConfig();
  const action = actionFromUrl(req.url);

  if (action === 'options') {
    if (req.method !== 'GET') return json(405, { error: 'method' });
    const { data: routes, error } = await supabaseAdmin
      .from('routes')
      .select('id, base_fare_paise')
      .order('sort_order', { ascending: true });
    if (error || !routes) return json(502, { error: 'unavailable' });

    const fares: Record<string, number | null> = {};
    for (const r of routes) {
      if (cfg.mode === 'razorpay-live' && cfg.fareOverrides) {
        const override = cfg.fareOverrides[r.id];
        fares[r.id] = Number.isSafeInteger(override) && override > 0 ? override : null;
      } else {
        fares[r.id] = r.base_fare_paise;
      }
    }
    return json(200, { mode: cfg.mode, fares, backend: 'supabase' });
  }

  if (req.method !== 'POST') return json(405, { error: 'method' });
  if (!['recharge-order', 'recharge-status', 'orders', 'status', 'resume', 'redeem', 'razorpay/webhook'].includes(action)) {
    return json(404, { error: 'unknownEndpoint' });
  }

  const rawText = await req.text();
  if (rawText.length > 65536) return json(413, { error: 'payloadTooLarge' });

  if (action === 'razorpay/webhook') {
    if (!cfg.webhookSecret) return json(503, { error: 'unavailable' });
    const sigHex = req.headers.get('x-razorpay-signature') ?? '';
    const supplied = hexToBytes(sigHex);
    const expected = await hmacSha256Hex(cfg.webhookSecret, rawText);
    if (!supplied || !timingSafeEqual(expected, supplied)) {
      return json(401, { error: 'invalidSignature' });
    }
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(rawText);
    } catch {
      return json(400, { error: 'invalidWebhook' });
    }
    const payload = event.payload as Record<string, Record<string, Record<string, unknown>>> | undefined;
    const payment = payload?.payment?.entity;
    const providerOrderId = typeof payment?.order_id === 'string' ? payment.order_id : '';
    if (providerOrderId) {
      const { data: order } = await supabaseAdmin
        .from('fare_orders')
        .select('*')
        .eq('provider_order_id', providerOrderId)
        .maybeSingle();
      if (
        order &&
        payment?.amount === order.amount_paise &&
        payment?.currency === 'INR' &&
        typeof payment?.id === 'string' &&
        /^pay_[A-Za-z0-9]+$/.test(payment.id)
      ) {
        const now = new Date();
        const expiresAt = new Date(now.getTime() + cfg.validityMinutes * 60000);
        if (event.event === 'refund.processed' && payload?.refund?.entity?.payment_id === payment.id) {
          await supabaseAdmin
            .from('fare_orders')
            .update({ payment_status: 'refunded', refunded_at: order.refunded_at ?? now.toISOString() })
            .eq('id', order.id);
        } else if (event.event === 'payment.captured' && payment.status === 'captured' && !payment.amount_refunded) {
          await supabaseAdmin
            .from('fare_orders')
            .update({
              payment_status: 'paid',
              provider_payment_id: payment.id,
              boarding_token: randomBase64Url(24),
              paid_at: now.toISOString(),
              expires_at: expiresAt.toISOString(),
            })
            .eq('id', order.id)
            .is('provider_payment_id', null)
            .is('refunded_at', null);
        } else if (event.event === 'payment.failed' && payment.status === 'failed') {
          await supabaseAdmin
            .from('fare_orders')
            .update({ payment_status: 'failed', failed_at: now.toISOString() })
            .eq('id', order.id)
            .is('paid_at', null)
            .is('refunded_at', null);
        }
      }
    }
    return json(200, { received: true });
  }

  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid JSON');
    body = parsed as Record<string, unknown>;
  } catch {
    return json(400, { error: 'invalidRequest' });
  }

  if (action === 'recharge-order' || action === 'recharge-status') {
    try {
      const [code,result] = await handleRecharge(action, body, cfg, (path: string, payload?: Record<string,unknown>) => razorpayRequest(cfg.key,cfg.secret,path,payload));
      return json(Number(code),result as Record<string,unknown>);
    } catch { return json(502,{error:'Razorpay unavailable.'}); }
  }
  if (action === 'redeem') {
    let authorized = false;
    const authHeader = req.headers.get('authorization') ?? '';
    if (cfg.boardingToken && authHeader.startsWith('Bearer ')) {
      const expectedDigest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`Bearer ${cfg.boardingToken}`)));
      const suppliedDigest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(authHeader)));
      if (timingSafeEqual(expectedDigest, suppliedDigest)) authorized = true;
    }
    if (!authorized) {
      const callerId = await optionalUserId(req, supabaseAdmin);
      if (callerId) {
        const { data: staff } = await supabaseAdmin
          .from('staff_profiles')
          .select('role')
          .eq('user_id', callerId)
          .maybeSingle();
        if (staff && (staff.role === 'admin' || staff.role === 'operations')) {
          authorized = true;
        }
      }
    }
    if (!authorized) return json(401, { error: 'unauthorized' });

    const rawTicket = typeof body.ticket === 'string' ? body.ticket.trim() : '';
    const routeId = typeof body.routeId === 'string' ? body.routeId.trim() : '';
    const token = rawTicket.startsWith(TICKET_PREFIX) ? rawTicket.slice(TICKET_PREFIX.length) : rawTicket;
    if (!token || !/^ASR-[0-9]{2}$/.test(routeId)) {
      return json(400, { error: 'invalidTicket' });
    }
    const nowIso = new Date().toISOString();
    const { data: boarded, error } = await supabaseAdmin
      .from('fare_orders')
      .update({ boarded_at: nowIso })
      .eq('boarding_token', token)
      .eq('route_id', routeId)
      .eq('payment_status', 'paid')
      .is('refunded_at', null)
      .is('boarded_at', null)
      .gt('expires_at', nowIso)
      .select('reference, route_id, passengers, boarding_stop, destination_stop')
      .maybeSingle();
    if (error || !boarded) return json(409, { error: 'ticketUnavailable' });
    return json(200, {
      reference: boarded.reference,
      routeId: boarded.route_id,
      passengers: boarded.passengers,
      from: boarded.boarding_stop,
      to: boarded.destination_stop,
    });
  }

  if (action === 'orders') {
    const routeId = typeof body.routeId === 'string' ? body.routeId.trim() : '';
    const from = typeof body.from === 'string' ? body.from.trim() : '';
    const to = typeof body.to === 'string' ? body.to.trim() : '';
    const passengers = body.passengers;
    const amountPaise = body.amountPaise;
    const requestId = typeof body.requestId === 'string' && UUID_RE.test(body.requestId) ? body.requestId : null;
    const passengerList = Array.isArray(body.passengerDetails) ? body.passengerDetails : [];

    if (
      !routeId ||
      !from ||
      !to ||
      from === to ||
      typeof passengers !== 'number' ||
      !Number.isInteger(passengers) ||
      passengers < 1 ||
      passengers > 20
    ) {
      return json(400, { error: 'invalidTrip' });
    }

    const { data: route } = await supabaseAdmin
      .from('routes')
      .select('id, base_fare_paise')
      .eq('id', routeId)
      .maybeSingle();
    if (!route) return json(400, { error: 'invalidTrip' });

    const { data: stopRows } = await supabaseAdmin
      .from('route_stops')
      .select('stops(name)')
      .eq('route_id', routeId).order('stop_order');
    const stopNames = new Set((stopRows ?? []).map((row: { stops: { name: string } | null }) => row.stops?.name).filter(Boolean));
    if (!stopNames.has(from) || !stopNames.has(to)) {
      return json(400, { error: 'invalidTrip' });
    }

    const unitFare = cfg.mode === 'razorpay-live' && cfg.fareOverrides
      ? cfg.fareOverrides[routeId]
      : route.base_fare_paise;
    if (!Number.isSafeInteger(unitFare) || unitFare <= 0) {
      return json(400, { error: 'fareUnavailable' });
    }
    const total = unitFare * passengers;
    if (total !== amountPaise) {
      return json(409, { error: 'fareChanged' });
    }

    const sanitizedPassengers: Array<{ passenger_index: number; passenger_name: string; age: number }> = [];
    for (let i = 0; i < passengerList.length && i < passengers; i++) {
      const p = passengerList[i] as Record<string, unknown> | null;
      const pName = typeof p?.name === 'string' ? p.name.trim().slice(0, 100) : '';
      const pAge = Number(p?.age);
      if (pName && Number.isInteger(pAge) && pAge >= 0 && pAge <= 125) {
        sanitizedPassengers.push({ passenger_index: i, passenger_name: pName, age: pAge });
      }
    }

    if (requestId) {
      const { data: existing } = await supabaseAdmin
        .from('fare_orders')
        .select('*')
        .eq('request_id', requestId)
        .maybeSingle();
      if (existing) {
        if (
          existing.route_id !== routeId ||
          existing.boarding_stop !== from ||
          existing.destination_stop !== to ||
          existing.passengers !== passengers ||
          existing.amount_paise !== total
        ) {
          return json(409, { error: 'requestConflict' });
        }
        const token = randomBase64Url(32);
        const tokenHash = await sha256Hex(token);
        await supabaseAdmin.from('fare_orders').update({ access_token_hash: tokenHash }).eq('id', existing.id);
        return json(200, {
          token,
          reference: existing.reference,
          routeId: existing.route_id,
          from: existing.boarding_stop,
          to: existing.destination_stop,
          passengers: existing.passengers,
          amountPaise: existing.amount_paise,
          status: existing.payment_status,
          mode: existing.mode,
          ...(existing.provider_order_id
            ? { razorpay: { key: cfg.key, orderId: existing.provider_order_id } }
            : { paymentQr: `${DEMO_QR_PREFIX}${existing.reference}`, upi: null }),
        });
      }
    }

    const reference = `GR${randomHex(12)}`;
    const accessToken = randomBase64Url(32);
    const accessTokenHash = await sha256Hex(accessToken);
    const userId = await optionalUserId(req, supabaseAdmin);

    let providerOrderId: string | null = null;
    if (cfg.mode === 'razorpay-test' || cfg.mode === 'razorpay-live') {
      try {
        const rzpOrder = await razorpayRequest(cfg.key, cfg.secret, 'orders', {
          amount: total,
          currency: 'INR',
          receipt: reference,
          notes: { routeId, passengers: String(passengers) },
        });
        if (!/^order_[A-Za-z0-9]+$/.test(rzpOrder?.id ?? '') || rzpOrder.amount !== total) {
          throw new Error('Unexpected Razorpay order');
        }
        providerOrderId = rzpOrder.id;
      } catch {
        return json(502, { error: 'razorpayOrderUnavailable' });
      }
    }

    const { data: created, error: insertError } = await supabaseAdmin
      .from('fare_orders')
      .insert({
        reference,
        request_id: requestId,
        access_token_hash: accessTokenHash,
        mode: cfg.mode,
        route_id: routeId,
        boarding_stop: from,
        destination_stop: to,
        passengers,
        amount_paise: total,
        payment_status: 'pending',
        provider_order_id: providerOrderId,
        user_id: userId,
      })
      .select('id, reference, route_id, boarding_stop, destination_stop, passengers, amount_paise, mode, provider_order_id')
      .single();

    if (insertError || !created) {
      return json(502, { error: 'checkoutPersistFailed' });
    }

    if (sanitizedPassengers.length > 0) {
      await supabaseAdmin.from('order_passengers').insert(
        sanitizedPassengers.map(item => ({ ...item, order_id: created.id })),
      );
    }

    if (providerOrderId) {
      return json(201, {
        token: accessToken,
        reference: created.reference,
        routeId: created.route_id,
        from: created.boarding_stop,
        to: created.destination_stop,
        passengers: created.passengers,
        amountPaise: created.amount_paise,
        status: 'pending',
        mode: created.mode,
        razorpay: { key: cfg.key, orderId: providerOrderId },
      });
    }

    return json(201, {
      token: accessToken,
      reference: created.reference,
      routeId: created.route_id,
      from: created.boarding_stop,
      to: created.destination_stop,
      passengers: created.passengers,
      amountPaise: created.amount_paise,
      status: 'pending',
      mode: 'demo',
      paymentQr: `${DEMO_QR_PREFIX}${created.reference}`,
      upi: null,
    });
  }

  // resume or status
  const rawToken = typeof body.token === 'string' ? body.token.trim() : '';
  if (!rawToken) return json(400, { error: 'invalidOrder' });
  const tokenHash = await sha256Hex(rawToken);
  const { data: order, error: lookupError } = await supabaseAdmin
    .from('fare_orders')
    .select('*')
    .eq('access_token_hash', tokenHash)
    .maybeSingle();

  if (lookupError || !order) return json(400, { error: 'invalidOrder' });

  if (action === 'resume') {
    return json(200, {
      token: rawToken,
      reference: order.reference,
      routeId: order.route_id,
      from: order.boarding_stop,
      to: order.destination_stop,
      passengers: order.passengers,
      amountPaise: order.amount_paise,
      status: order.payment_status,
      mode: order.mode,
      ...(order.provider_order_id
        ? { razorpay: { key: cfg.key, orderId: order.provider_order_id } }
        : { paymentQr: `${DEMO_QR_PREFIX}${order.reference}`, upi: null }),
    });
  }

  const savedStatus = ticketResponse(order);
  if (savedStatus) return json(200, savedStatus);

  if (order.mode === 'demo') {
    const requested = body.testStatus;
    if (requested === 'paid') {
      const now = new Date();
      const expiresAt = new Date(now.getTime() + cfg.validityMinutes * 60000);
      const boardingToken = randomBase64Url(24);
      const { data: updated } = await supabaseAdmin
        .from('fare_orders')
        .update({
          payment_status: 'paid',
          boarding_token: boardingToken,
          paid_at: now.toISOString(),
          expires_at: expiresAt.toISOString(),
        })
        .eq('id', order.id)
        .eq('payment_status', 'pending')
        .select('*')
        .maybeSingle();
      const resolved = updated ?? order;
      return json(200, ticketResponse(resolved) ?? { status: 'paid', ticket: boardingToken, paidAt: now.getTime(), expiresAt: expiresAt.getTime() });
    }
    if (requested === 'failed') {
      const nowIso = new Date().toISOString();
      await supabaseAdmin
        .from('fare_orders')
        .update({ payment_status: 'failed', failed_at: nowIso })
        .eq('id', order.id)
        .eq('payment_status', 'pending');
      return json(200, { status: 'failed' });
    }
    return json(200, { status: order.payment_status, ticket: null });
  }

  // razorpay-test or razorpay-live status check
  const proof = body.razorpayResponse as Record<string, unknown> | undefined;
  if (proof !== undefined) {
    if (!order.provider_order_id || !(await validRazorpayProof(cfg.secret, order.provider_order_id, proof))) {
      return json(400, { error: 'invalidRazorpaySignature' });
    }
  }
  if (!order.provider_order_id) return json(400, { error: 'invalidOrder' });

  try {
    const paymentsPayload = await razorpayRequest(cfg.key, cfg.secret, `orders/${order.provider_order_id}/payments`);
    const items = Array.isArray(paymentsPayload?.items) ? paymentsPayload.items : [];
    const matching = items.filter(
      (p: Record<string, unknown>) =>
        p.order_id === order.provider_order_id &&
        p.amount === order.amount_paise &&
        p.currency === 'INR' &&
        typeof p.id === 'string' &&
        /^pay_[A-Za-z0-9]+$/.test(p.id),
    );

    const refund = matching.find((p: Record<string, unknown>) => p.status === 'refunded' || Number(p.amount_refunded) > 0);
    if (refund) {
      await supabaseAdmin
        .from('fare_orders')
        .update({ payment_status: 'refunded', refunded_at: new Date().toISOString() })
        .eq('id', order.id);
      return json(200, { status: 'refunded' });
    }

    const capture = matching.find(
      (p: Record<string, unknown>) => p.status === 'captured' && (!proof || p.id === proof.razorpay_payment_id),
    );
    if (capture) {
      const now = new Date();
      const expiresAt = new Date(now.getTime() + cfg.validityMinutes * 60000);
      const boardingToken = randomBase64Url(24);
      const { data: updated } = await supabaseAdmin
        .from('fare_orders')
        .update({
          payment_status: 'paid',
          provider_payment_id: String(capture.id),
          boarding_token: boardingToken,
          paid_at: now.toISOString(),
          expires_at: expiresAt.toISOString(),
        })
        .eq('id', order.id)
        .is('provider_payment_id', null)
        .is('refunded_at', null)
        .select('*')
        .maybeSingle();
      const finalOrder = updated ?? (await supabaseAdmin.from('fare_orders').select('*').eq('id', order.id).maybeSingle()).data;
      return json(200, (finalOrder && ticketResponse(finalOrder)) ?? { status: 'paid', ticket: boardingToken, paidAt: now.getTime(), expiresAt: expiresAt.getTime() });
    }

    const attempt = proof ? matching.find((p: Record<string, unknown>) => p.id === proof.razorpay_payment_id) : null;
    const confirming = matching.some((p: Record<string, unknown>) => ['authorized', 'captured'].includes(String(p.status))) ||
      Boolean(proof && attempt?.status !== 'failed');
    if (confirming) return json(200, { status: 'pending', confirming: true });

    const inProgress = matching.some((p: Record<string, unknown>) => p.status === 'created');
    const failed = !inProgress && matching.find((p: Record<string, unknown>) => p.status === 'failed');
    if (failed) {
      await supabaseAdmin
        .from('fare_orders')
        .update({ payment_status: 'failed', failed_at: new Date().toISOString() })
        .eq('id', order.id)
        .is('paid_at', null);
      return json(200, {
        status: 'failed',
        ...(failed.error_reason === 'international_transaction_not_allowed' ? { hint: 'domesticTestCardOnly' } : {}),
      });
    }

    return json(200, { status: 'pending' });
  } catch {
    return json(502, { error: 'verificationUnavailable' });
  }
});
