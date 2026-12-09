import { verifiedContacts } from '../supabase/functions/_shared/verifiedContacts.js';
import { createServerSupabaseClient } from './supabase.js';
import { passPayment } from '../supabase/functions/_shared/passPayment.js';
import { citizenPassInput, sameCitizenPass } from '../supabase/functions/_shared/citizenPass.js';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { checkoutMode, productionOverview } from './checkout.js';
import { receiveEvents, onboardOverview, saveCitizenPass, findCitizenPass, recentCitizenPasses, recentPassengerBookings } from './onboard.js';
import { guide } from './guide-data.js';
import { recentTestOrders, testConfigured, razorpayRequest } from './razorpay.js';
import { readBody } from './http-body.js';
import { createRateLimiter, getClientIp, isTrustedBrowserOrigin } from './security.js';

const derivePassword = promisify(scrypt);
const cookieName = 'giri_admin_session';
const sessionSeconds = 8 * 60 * 60;
const strictMode = checkoutMode === 'razorpay-live' || checkoutMode === 'live' || process.env.NODE_ENV === 'production';
const minPasswordLength = strictMode ? 12 : 4;
const sessions = new Map();
const loginLimiter = createRateLimiter({ windowMs: 60000, max: 15, maxEntries: 1000 });
const unknownSalt = randomBytes(16);

const rolePermissions = {
  admin: { payments: true, boarding: true, fleet: true },
  finance: { payments: true, boarding: false, fleet: false },
  operations: { payments: false, boarding: true, fleet: true },
};

function parseUserRecord(user) {
  if (!user || typeof user !== 'object') return null;
  const { username, role, passwordHash } = user;
  if (typeof username !== 'string' || !/^[\w.-]{1,50}$/.test(username) ||
      typeof role !== 'string' || !Object.hasOwn(rolePermissions, role) ||
      typeof passwordHash !== 'string' || !/^scrypt:[0-9a-f]{32}:[0-9a-f]{128}$/.test(passwordHash)) {
    return null;
  }
  const [, salt, digest] = passwordHash.split(':');
  return [username, { username, role, salt: Buffer.from(salt, 'hex'), digest: Buffer.from(digest, 'hex') }];
}

function loadAccounts() {
  let users = [];
  try { users = JSON.parse(process.env.ADMIN_USERS || '[]'); } catch { users = []; }
  if (!Array.isArray(users)) return new Map();

  const parsed = new Map();
  for (const user of users) {
    const entry = parseUserRecord(user);
    if (entry && !parsed.has(entry[0])) parsed.set(entry[0], entry[1]);
  }
  return parsed;
}

const paymentMetrics = ['orders', 'paid', 'pending', 'failed', 'refunded', 'capturedPaise'];
const boardingMetrics = ['ready', 'boarded'];

function hash(value) {
  return createHash('sha256').update(value).digest();
}

function reply(response, code, data) {
  response.writeHead(code).end(JSON.stringify(data));
}

function sessionKey(request) {
  const value = /(?:^|;\s*)giri_admin_session=([\w-]{43})(?:;|$)/.exec(request.headers.cookie ?? '')?.[1];
  return value && hash(value).toString('hex');
}

function sessionCookie(response, value, maxAge) {
  response.setHeader('Set-Cookie', `${cookieName}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${strictMode ? '; Secure' : ''}`);
}

function sweepExpired(records, now) {
  for (const [key, record] of records) {
    if (record.expiresAt <= now) records.delete(key);
  }
}

async function login(request, response) {
  const currentAccounts = loadAccounts();
  if (!currentAccounts.size) return reply(response, 503, { error: 'adminUnavailable' });
  const address = getClientIp(request);
  const limit = loginLimiter.check(address);
  if (!limit.allowed) {
    response.setHeader('Retry-After', String(limit.retryAfter));
    return reply(response, 429, { error: 'tooManyAttempts' });
  }

  let credentials;
  try { credentials = JSON.parse(await readBody(request, 4096)); }
  catch { return reply(response, 400, { error: 'invalidRequest' }); }
  const { username, password } = credentials ?? {};
  if (typeof username !== 'string' || username.length > 50 ||
      typeof password !== 'string' || password.length > 256 || password.length < minPasswordLength) {
    return reply(response, 401, { error: 'unauthorized' });
  }
  const account = currentAccounts.get(username);
  const candidate = await derivePassword(password, account?.salt ?? unknownSalt, 64);
  if (!account || !timingSafeEqual(candidate, account.digest)) return reply(response, 401, { error: 'unauthorized' });

  // Clear failed attempt history on successful sign-in
  loginLimiter.reset(address);

  const now = Date.now();
  sweepExpired(sessions, now);
  if (sessions.size >= 4096) return reply(response, 503, { error: 'adminBusy' });
  sessions.delete(sessionKey(request));
  const value = randomBytes(32).toString('base64url');
  sessions.set(hash(value).toString('hex'), { account, expiresAt: now + sessionSeconds * 1000 });
  sessionCookie(response, value, sessionSeconds);
  return reply(response, 200, { signedIn: true });
}

export async function handleAdmin(request, response, path) {
  const action = path.slice('/api/admin/'.length);
  if (action === 'login' || action === 'logout') {
    if (request.method !== 'POST') return reply(response, 405, { error: 'method' });
    if (!isTrustedBrowserOrigin(request)) return reply(response, 403, { error: 'forbiddenOrigin' });
    if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) {
      return reply(response, 415, { error: 'contentType' });
    }
    if (action === 'login') return login(request, response);
    sessions.delete(sessionKey(request));
    sessionCookie(response, '', 0);
    return reply(response, 200, { signedIn: false });
  }
  if (!['overview','session','onboard','citizen-pass','pass-payment'].includes(action)) return reply(response, 404, { error: 'unknownEndpoint' });
  if (request.method !== (['onboard','citizen-pass','pass-payment'].includes(action) ? 'POST' : 'GET')) return reply(response, 405, { error: 'method' });
  const currentAccounts = loadAccounts();
  if (!currentAccounts.size) return reply(response, 503, { error: 'adminUnavailable' });
  const key = sessionKey(request);
  let session = key && sessions.get(key);
  if (session && session.expiresAt <= Date.now()) {
    sessions.delete(key);
    session = undefined;
  }
  if (action === 'session') return reply(response, 200, { signedIn: Boolean(session) });
  if (!session) return reply(response, 401, { error: 'unauthorized' });
  const { account } = session;
  const { username, role } = account;
  const permissions = rolePermissions[role];

  if (action === 'citizen-pass' || action === 'pass-payment') {
    if (role !== 'admin' || !isTrustedBrowserOrigin(request)) return reply(response,403,{error:'forbidden'});
    if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) return reply(response,415,{error:'contentType'});
    let body;
    try { body = JSON.parse(await readBody(request,160000)); } catch { return reply(response,400,{error:'invalidPass'}); }
    const pass = citizenPassInput(body, username);
    if (!pass) return reply(response,400,{error:'invalidPass'});
    const previous = findCitizenPass(pass.id);
    if (previous) return sameCitizenPass(previous,pass) ? reply(response,200,{pass:previous}) : reply(response,409,{error:'passConflict'});
    if (!await verifiedContacts(createServerSupabaseClient()?.auth,pass.applicant,body.proofs)) return reply(response,403,{error:'verifyContacts'});
    const outcome = await passPayment(action,pass,body,key => process.env[key],(_key,_secret,path,payload) => razorpayRequest(path,payload));
    if (!outcome.payment) return reply(response,outcome.status,outcome.body);
    const saved = saveCitizenPass({...pass,payment:outcome.payment});
    if (!sameCitizenPass(saved, pass)) return reply(response,409,{error:'passConflict'});
    return reply(response,200,{pass:saved});
  }
  if (action === 'onboard') {
    if (!permissions.boarding || !isTrustedBrowserOrigin(request)) return reply(response,403,{error:'forbidden'});
    return receiveEvents(request,response,reply);
  }
  let overview = { orders: [], metrics: null };
  let paymentDataUnavailable = false;
  if (productionOverview) {
    overview = productionOverview(permissions.payments);
  } else if (permissions.payments && checkoutMode === 'razorpay-test' && testConfigured) {
    try {
      const orders = await recentTestOrders();
      const metrics = { orders: orders.length, paid: 0, pending: 0, failed: 0, refunded: 0, capturedPaise: 0 };
      for (const order of orders) {
        metrics[order.payment]++;
        metrics.capturedPaise += order.capturedPaise;
      }
      overview = { metrics, orders };
    } catch {
      paymentDataUnavailable = true;
    }
  }

  const allowedMetrics = [
    ...(permissions.payments ? paymentMetrics : []),
    ...(permissions.boarding ? boardingMetrics : []),
  ];
  const metrics = overview.metrics && Object.fromEntries(
    allowedMetrics.filter(key => Object.hasOwn(overview.metrics, key)).map(key => [key, overview.metrics[key]]),
  );
  const orders = overview.orders.map(({ reference, routeId, passengers, amountPaise, payment, boarding, updatedAt, boardingUpdatedAt }) => ({
    reference, routeId, passengers,
    updatedAt: permissions.payments ? updatedAt : boardingUpdatedAt,
    ...(permissions.payments && { amountPaise, payment }),
    ...(permissions.boarding && { boarding }),
  }));

  return reply(response, 200, {
    account: { username, role }, permissions, orders, metrics,
    paymentDataUnavailable,
    ...(role === 'admin' && {citizenPasses:recentCitizenPasses(), passengerBookings:recentPassengerBookings()}),
    onboard: onboardOverview(permissions),
    mode: checkoutMode,
    updatedAt: Date.now(),
    fleet: permissions.fleet ? guide.fleet.map(({ id, vehicleNumber, seatCapacity, passengers }) => ({
      id, vehicleNumber, seatCapacity, passengers,
    })) : [],
  });
}
