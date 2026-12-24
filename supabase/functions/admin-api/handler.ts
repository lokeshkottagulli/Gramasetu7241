import { verifiedContacts } from '../_shared/verifiedContacts.js';
import { passPayment } from '../_shared/passPayment.js';
import { razorpayRequest } from '../_shared/razorpayRequest.ts';
import { citizenPassInput, sameCitizenPass } from '../_shared/citizenPass.js';
import type { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

const rolePermissions: Record<string, { payments: boolean; boarding: boolean; fleet: boolean }> = {
  admin: { payments: true, boarding: true, fleet: true },
  finance: { payments: true, boarding: false, fleet: false },
  operations: { payments: false, boarding: true, fleet: true },
};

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

function actionFromUrl(reqUrl: string): string {
  const { pathname } = new URL(reqUrl);
  const idx = pathname.indexOf('/admin-api');
  if (idx === -1) return '';
  return pathname.slice(idx + '/admin-api'.length).replace(/^\/+/, '');
}

async function resolveStaffRole(
  supabaseAdmin: ReturnType<typeof createClient>,
  user: { id: string; email?: string; app_metadata?: Record<string, unknown> },
) {
  const { data: staffProfile } = await supabaseAdmin
    .from('staff_profiles')
    .select('username, role')
    .eq('user_id', user.id)
    .maybeSingle();

  const appRole = typeof user.app_metadata?.role === 'string' && Object.hasOwn(rolePermissions, user.app_metadata.role)
    ? user.app_metadata.role
    : null;
  const role = staffProfile?.role ?? appRole;
  return {
    role: role && Object.hasOwn(rolePermissions, role) ? role : null,
    username: staffProfile?.username ?? user.email ?? 'staff',
  };
}

async function authenticateStaff(req: Request, supabaseAdmin: ReturnType<typeof createClient>) {
  const authHeader = req.headers.get('authorization') ?? '';
  if (!authHeader.toLowerCase().startsWith('bearer ')) {
    return { errorStatus: 401, errorBody: { error: 'unauthorized' } };
  }
  const token = authHeader.slice(7).trim();
  if (!token || token.startsWith('sb_publishable_') || token.startsWith('sb_secret_')) {
    return { errorStatus: 401, errorBody: { error: 'unauthorized' } };
  }

  const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(token);
  if (userErr || !userData.user) {
    return { errorStatus: 401, errorBody: { error: 'unauthorized' } };
  }

  const user = userData.user;
  const { role, username } = await resolveStaffRole(supabaseAdmin, user);
  if (!role) {
    const { count } = await supabaseAdmin.from('staff_profiles').select('*', { count: 'exact', head: true });
    return {
      errorStatus: 403,
      errorBody: {
        error: 'notStaff',
        userId: user.id,
        hasStaffAccounts: Boolean(count && count > 0),
      },
    };
  }

  return {
    user,
    role,
    username,
    permissions: rolePermissions[role],
  };
}

async function handleLogin(supabaseAdmin: ReturnType<typeof createClient>, body: Record<string, unknown>, supabaseUrl: string, pubKey: string) {
  const rawIdentifier = typeof body.username === 'string' ? body.username.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!rawIdentifier || rawIdentifier.length > 120 || !password || password.length > 256) {
    return json(401, { error: 'unauthorized' });
  }

  let email = '';
  if (rawIdentifier.includes('@')) {
    email = rawIdentifier.toLowerCase();
  } else {
    if (!/^[a-zA-Z0-9._-]{1,50}$/.test(rawIdentifier)) return json(401, { error: 'unauthorized' });
    const { data: profiles, error } = await supabaseAdmin
      .from('staff_profiles')
      .select('user_id, username')
      .ilike('username', rawIdentifier.replaceAll('_', '\\_'));
    if (error) return json(503, { error: 'adminUnavailable' });
    const match = profiles?.find(p => p.username === rawIdentifier) ?? (profiles?.length === 1 ? profiles[0] : null);
    if (match) {
      const { data: authUser, error: userError } = await supabaseAdmin.auth.admin.getUserById(match.user_id);
      if (userError) return json(503, { error: 'adminUnavailable' });
      email = authUser?.user?.email ?? '';
    }
  }

  if (!email) {
    return json(401, { error: 'unauthorized' });
  }

  const tokenRes = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: {
      apikey: pubKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email, password }),
  });

  if (!tokenRes.ok) {
    if (tokenRes.status === 429) return json(429, { error: 'tooManyAttempts' });
    const reason = await tokenRes.json().catch(() => ({}));
    if (reason.error_code === 'invalid_credentials' || reason.error === 'invalid_grant') {
      return json(401, { error: 'unauthorized' });
    }
    return json(503, { error: 'adminUnavailable' });
  }

  const sessionData = await tokenRes.json() as {
    access_token?: string;
    refresh_token?: string;
    user?: { id: string; email?: string; app_metadata?: Record<string, unknown> };
  };
  if (!sessionData?.access_token || !sessionData?.refresh_token || !sessionData?.user) {
    return json(503, { error: 'adminUnavailable' });
  }

  const { role } = await resolveStaffRole(supabaseAdmin, sessionData.user);
  if (!role) {
    const { count } = await supabaseAdmin.from('staff_profiles').select('*', { count: 'exact', head: true });
    return json(403, {
      error: 'notStaff',
      userId: sessionData.user.id,
      hasStaffAccounts: Boolean(count && count > 0),
    });
  }

  return json(200, {
    session: {
      access_token: sessionData.access_token,
      refresh_token: sessionData.refresh_token,
    },
  });
}

function computeBoardingState(row: Record<string, unknown>, nowMs: number): string | null {
  if (row.boarded_at) return 'boarded';
  if (row.refunded_at || row.payment_status === 'refunded') return 'revoked';
  if (row.boarding_token) {
    const exp = row.expires_at ? Date.parse(String(row.expires_at)) : null;
    if (exp !== null && exp <= nowMs) return 'expired';
    return 'ready';
  }
  return null;
}

type LocalStore = {
  recentPassengerBookings(): Array<{reference:string}>;
  recentCitizenPasses(): unknown[];
  findCitizenPass(id:string): Record<string,unknown> | undefined;
  saveCitizenPass(pass:Record<string,unknown>): Record<string,unknown>;
  fleet(): Array<Record<string,unknown> & {id:string,seatCapacity:number}>;
  updateBus(id:string, patch:Record<string,unknown>): unknown;
};

export async function handleStaffRequest(req: Request, getAdminClient: () => ReturnType<typeof createClient>,
  supabaseUrl: string, pubKey: string, getEnv: (key: string) => string | undefined, local?: LocalStore) {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const supabaseAdmin = getAdminClient();
  const action = actionFromUrl(req.url);

  if (action === 'overview') {
    if (req.method !== 'GET') return json(405, { error: 'method' });
    const staff = await authenticateStaff(req, supabaseAdmin);
    if ('errorStatus' in staff) return json(staff.errorStatus, staff.errorBody);
    const { permissions, role, username } = staff;
    const nowMs = Date.now();

    let orderQuery = supabaseAdmin
      .from('fare_orders')
      .select('reference, route_id, boarding_stop, destination_stop, passengers, amount_paise, payment_status, boarding_token, paid_at, expires_at, failed_at, refunded_at, boarded_at, updated_at, created_at')
      .order('updated_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(200);

    if (!permissions.payments) {
      orderQuery = orderQuery.not('boarding_token', 'is', null);
    }

    const { data: rawOrders, error: ordersError } = await orderQuery;
    if (ordersError) return json(502, { error: 'adminDataUnavailable' });

    const allRows = rawOrders ?? [];
    const metrics: Record<string, number> = {};
    if (permissions.payments) {
      metrics.orders = allRows.length;
      metrics.paid = 0;
      metrics.pending = 0;
      metrics.failed = 0;
      metrics.refunded = 0;
      metrics.capturedPaise = 0;
    }
    if (permissions.boarding) {
      metrics.ready = 0;
      metrics.boarded = 0;
    }

    const orders: Array<Record<string, unknown>> = [];

    for (const row of allRows) {
      if (orders.length < 50) orders.push({
        reference: row.reference, routeId: row.route_id, passengers: row.passengers,
        updatedAt: Date.parse(row.updated_at || row.created_at),
        ...(permissions.payments && {amountPaise: row.amount_paise, payment: row.payment_status}),
        ...(permissions.boarding && {boarding: computeBoardingState(row, nowMs)}),
      });
      if (permissions.payments) {
        if (row.payment_status === 'paid') {
          metrics.paid++;
          metrics.capturedPaise += row.amount_paise ?? 0;
        } else if (row.payment_status === 'pending') {
          metrics.pending++;
        } else if (row.payment_status === 'failed') {
          metrics.failed++;
        } else if (row.payment_status === 'refunded') {
          metrics.refunded++;
        }
      }
      if (permissions.boarding) {
        const boarding = computeBoardingState(row, nowMs);
        if (boarding === 'boarded') metrics.boarded++;
        else if (boarding === 'ready') metrics.ready++;
      }
    }

    const registers: Record<string, unknown> = {};
    if (role === 'admin') {
      const [bookings, passes] = await Promise.all([
        supabaseAdmin.from('fare_orders')
          .select('reference,route_id,boarding_stop,destination_stop,order_passengers!inner(passenger_index,passenger_name,age)')
          .order('created_at',{ascending:false}).limit(50),
        supabaseAdmin.from('citizen_passes')
          .select('id,holder,starts,ends,issuer,issued_at,payment,photo:applicant->>photo')
          .order('issued_at',{ascending:false}).limit(20),
      ]);
      if (!bookings.error) {
        const cloud = bookings.data.map(row => ({
          reference: row.reference, routeId: row.route_id, from: row.boarding_stop, to: row.destination_stop,
          details: row.order_passengers.sort((a,b) => a.passenger_index-b.passenger_index)
            .map(person => ({name:person.passenger_name,age:person.age})),
        }));
        const refs = new Set(cloud.map(row => row.reference));
        registers.passengerBookings = [...cloud, ...(local?.recentPassengerBookings() ?? []).filter(row => !refs.has(row.reference))];
      }
      if (!passes.error) registers.citizenPasses = passes.data;
      else if (local && passes.error.code === 'PGRST205') {
        registers.citizenPasses = local.recentCitizenPasses();
        registers.localPasses = true;
      }
    }
    let fleet: Array<Record<string, unknown>> = [];
    if (permissions.fleet) {
      const { data: buses, error: fleetError } = await supabaseAdmin
        .from('fleet_buses')
        .select('id, vehicle_number, driver_name, seat_capacity, passengers, route_id, status')
        .order('id', { ascending: true });
      if (fleetError) return json(502, {error:'adminDataUnavailable'});
      fleet = local && !buses.length ? local.fleet() : buses.map(bus => ({
        id: bus.id,
        vehicleNumber: bus.vehicle_number,
        driverName: bus.driver_name,
        seatCapacity: bus.seat_capacity,
        passengers: bus.passengers,
        routeId: bus.route_id,
        status: bus.status,
      }));
    }

    return json(200, {
      ...registers,
      onboard: null,
      account: { username, role },
      permissions,
      orders,
      metrics,
      mode: 'supabase',
      updatedAt: nowMs,
      fleet,
    });
  }

  if (req.method !== 'POST') return json(405, { error: 'method' });

  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(await req.text());
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid');
    body = parsed as Record<string, unknown>;
  } catch {
    return json(400, { error: 'invalidRequest' });
  }

  if (action === 'login') {
    return handleLogin(supabaseAdmin, body, supabaseUrl, pubKey);
  }

  const staff = await authenticateStaff(req, supabaseAdmin);
  if ('errorStatus' in staff) return json(staff.errorStatus, staff.errorBody);

  if (action === 'citizen-pass' || action === 'pass-payment') {
    if (staff.role !== 'admin') return json(403,{error:'forbidden'});
    const pass = citizenPassInput(body,staff.username);
    if (!pass) return json(400,{error:'invalidPass'});
    const lookup = await supabaseAdmin.from('citizen_passes').select('*,applicant,payment').eq('id',pass.id).maybeSingle();
    const fallback = lookup.error?.code === 'PGRST205' ? local : undefined;
    if (lookup.error && !fallback) return json(503,{error:'passUnavailable'});
    const previous = fallback ? fallback.findCitizenPass(pass.id) : lookup.data;
    if (previous) return sameCitizenPass(previous,pass) ? json(200,{pass:previous}) : json(409,{error:'passConflict'});
    if (!await verifiedContacts(supabaseAdmin.auth,pass.applicant,body.proofs)) return json(403,{error:'verifyContacts'});
    const outcome = await passPayment(action,pass,body,getEnv,razorpayRequest);
    if (!outcome.payment) return json(outcome.status,outcome.body);
    if (fallback) {
      const saved = fallback.saveCitizenPass({...pass,payment:outcome.payment});
      return sameCitizenPass(saved,pass) ? json(200,{pass:saved}) : json(409,{error:'passConflict'});
    }
    const {error} = await supabaseAdmin.from('citizen_passes').upsert({...pass,payment:outcome.payment},{onConflict:'id',ignoreDuplicates:true});
    if (error) return json(503,{error:'passUnavailable'});
    const {data:saved,error:readError} = await supabaseAdmin.from('citizen_passes').select('*').eq('id',pass.id).single();
    if (readError || !saved) return json(503,{error:'passUnavailable'});
    if (!sameCitizenPass(saved,pass)) return json(409,{error:'passConflict'});
    return json(200,{pass:saved});
  }
  if (action === 'onboard') {
    if (!staff.permissions.boarding) return json(403,{error:'forbidden'});
    const rows = body.events;
    if (!Array.isArray(rows) || rows.length > 30 || rows.some(r => !r || !/^[a-f0-9-]{36}$/.test(r.id) ||
      typeof r.route !== 'string' || r.route.length > 80 || !['ride','recharge','pass','fault'].includes(r.type) ||
      !Number.isSafeInteger(r.amount) || r.amount < 0 || !Number.isSafeInteger(r.time) ||
      (r.detail != null && (typeof r.detail !== 'string' || r.detail.length > 80)))) return json(400,{error:'invalidBatch'});
    const events = rows.map(({id, route, type, amount, detail, time}) => ({id, route, type, amount, detail: detail || '', time}));
    const {error} = await supabaseAdmin.from('onboard_pilot_events').upsert(events,{onConflict:'id',ignoreDuplicates:true});
    return error ? json(503,{error:'syncUnavailable'}) : json(200,{saved:true});
  }
  if (action === 'redeem') {
    if (!staff.permissions.boarding) return json(403, { error: 'forbidden' });
    const reference = typeof body.reference === 'string' ? body.reference.trim() : '';
    if (!/^GR[a-f0-9]{24}$/.test(reference)) return json(400, { error: 'invalidReference' });

    const nowIso = new Date().toISOString();
    const { data: updated, error } = await supabaseAdmin
      .from('fare_orders')
      .update({ boarded_at: nowIso })
      .eq('reference', reference)
      .eq('payment_status', 'paid')
      .is('refunded_at', null)
      .is('boarded_at', null)
      .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
      .select('reference')
      .maybeSingle();
    if (error || !updated) return json(409, { error: 'ticketUnavailable' });
    return json(200, { boarded: true, reference: updated.reference });
  }

  if (action === 'fleet') {
    if (!staff.permissions.fleet) return json(403, { error: 'forbidden' });
    const id = typeof body.id === 'string' ? body.id.trim() : '';
    if (!id) return json(400, { error: 'invalidBus' });

    const { data: remote, error: lookupError } = await supabaseAdmin
      .from('fleet_buses')
      .select('id, seat_capacity')
      .eq('id', id)
      .maybeSingle();
    if (lookupError) return json(502,{error:'adminDataUnavailable'});
    let existing = remote;
    if (!remote && local) {
      const {count} = await supabaseAdmin.from('fleet_buses').select('id',{count:'exact',head:true});
      const bus = count === 0 && local.fleet().find(bus => bus.id === id);
      if (bus) existing = {id,seat_capacity:bus.seatCapacity};
    }
    if (!existing) return json(404, { error: 'busNotFound' });

    const patch: Record<string, unknown> = {};
    if (body.passengers !== undefined) {
      const pax = Number(body.passengers);
      if (!Number.isInteger(pax) || pax < 0 || pax > existing.seat_capacity) {
        return json(400, { error: 'invalidPassengers' });
      }
      patch.passengers = pax;
    }
    if (typeof body.status === 'string') {
      if (!['active', 'maintenance', 'inactive'].includes(body.status)) {
        return json(400, { error: 'invalidStatus' });
      }
      patch.status = body.status;
    }
    if (Object.keys(patch).length === 0) return json(400, { error: 'emptyUpdate' });
    if (!remote && local) return json(200,{bus:local.updateBus(id,patch)});

    const { data: updated, error } = await supabaseAdmin
      .from('fleet_buses')
      .update(patch)
      .eq('id', id)
      .select('id, vehicle_number, seat_capacity, passengers, status')
      .single();
    if (error || !updated) return json(502, { error: 'adminDataUnavailable' });
    return json(200, {
      bus: {
        id: updated.id,
        vehicleNumber: updated.vehicle_number,
        seatCapacity: updated.seat_capacity,
        passengers: updated.passengers,
        status: updated.status,
      },
    });
  }

  return json(404, { error: 'unknownEndpoint' });
}
