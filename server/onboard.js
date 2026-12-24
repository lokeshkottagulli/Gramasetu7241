import { DatabaseSync } from 'node:sqlite';
import { readBody } from './http-body.js';

import { demoFleet } from './guide-data.js';
let database;
function store() {
  if (!database) {
    database = new DatabaseSync(process.env.ONBOARD_DATABASE || 'onboard-pilot.sqlite');
    database.exec('CREATE TABLE IF NOT EXISTS demo_bus_state(id TEXT PRIMARY KEY, passengers INTEGER, status TEXT)');
    database.exec("CREATE TABLE IF NOT EXISTS citizen_passes(id TEXT PRIMARY KEY, holder TEXT NOT NULL, starts TEXT NOT NULL, ends TEXT NOT NULL, issuer TEXT NOT NULL, issued_at TEXT NOT NULL)");
    if (!database.prepare('PRAGMA table_info(citizen_passes)').all().some(column => column.name === 'applicant')) {
      database.exec('ALTER TABLE citizen_passes ADD COLUMN applicant TEXT');
    }
    if (!database.prepare('PRAGMA table_info(citizen_passes)').all().some(column => column.name === 'payment')) {
      database.exec('ALTER TABLE citizen_passes ADD COLUMN payment TEXT');
    }
    database.exec('CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY, route TEXT, type TEXT, amount INTEGER, detail TEXT, time INTEGER)');
    database.exec('CREATE TABLE IF NOT EXISTS passenger_bookings(reference TEXT PRIMARY KEY, route TEXT NOT NULL, origin TEXT NOT NULL, destination TEXT NOT NULL, details TEXT NOT NULL)');
  }
  return database;
}

export async function receiveEvents(request, response, reply) {
  let rows;
  try { rows = JSON.parse(await readBody(request, 32768)); } catch { return reply(response,400,{error:'invalidBatch'}); }
  if (!Array.isArray(rows) || rows.length > 30 || rows.some(r => !r || !/^[a-f0-9-]{36}$/.test(r.id) ||
      typeof r.route !== 'string' || r.route.length > 80 || !['ride','pass','recharge','fault'].includes(r.type) ||
      !Number.isSafeInteger(r.amount) || r.amount < 0 || !Number.isSafeInteger(r.time) ||
      (r.detail != null && (typeof r.detail !== 'string' || r.detail.length > 80)))) return reply(response,400,{error:'invalidBatch'});
  const db = store();
  const insert = db.prepare('INSERT OR IGNORE INTO events VALUES (?,?,?,?,?,?)');
  db.exec('BEGIN');
  try {
    for (const r of rows) insert.run(r.id,r.route,r.type,r.amount,r.detail || '',r.time);
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
  return reply(response,200,{saved:true});
}

export function onboardOverview(permissions) {
  const db = store();
  return {
    totals: permissions.payments ? db.prepare("SELECT route, SUM(CASE WHEN type='ride' THEN amount ELSE 0 END) AS fares, SUM(CASE WHEN type='recharge' THEN amount ELSE 0 END) AS credits FROM events GROUP BY route").all() : [],
    faults: permissions.fleet ? db.prepare("SELECT id,route,detail,time FROM events WHERE type='fault' ORDER BY time DESC LIMIT 20").all() : [],
  };
}

export function localFleet() {
  const states = store().prepare('SELECT * FROM demo_bus_state').all();
  return demoFleet.map(bus => {
    const state = states.find(row => row.id === bus.id);
    return {...bus, passengers:state?.passengers ?? bus.passengers, status:state?.status ?? bus.status};
  });
}

export function updateBus(id, patch) {
  store().prepare(`INSERT INTO demo_bus_state VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET
    passengers=coalesce(excluded.passengers, passengers), status=coalesce(excluded.status,status)`)
    .run(id,patch.passengers ?? null,patch.status ?? null);
  return localFleet().find(bus => bus.id === id);
}

export function findCitizenPass(id) {
  const row = store().prepare('SELECT * FROM citizen_passes WHERE id = ?').get(id);
  return row && {...row, payment:JSON.parse(row.payment || 'null'), applicant:JSON.parse(row.applicant || 'null')};
}

export function savePassengerBooking(reference, trip) {
  const details = trip.passengerDetails;
  if (!Array.isArray(details) || details.length !== trip.passengers || !details.every(p =>
    typeof p?.name === 'string' && p.name.trim() && p.name.length <= 100 &&
    Number.isInteger(p.age) && p.age >= 0 && p.age <= 125)) return;
  store().prepare('INSERT OR IGNORE INTO passenger_bookings VALUES (?,?,?,?,?)')
    .run(reference, trip.routeId, trip.from, trip.to, JSON.stringify(details.map(p => ({name:p.name.trim(), age:p.age}))));
}

export function recentPassengerBookings() {
  return store().prepare('SELECT reference, route AS routeId, origin AS "from", destination AS "to", details FROM passenger_bookings ORDER BY rowid DESC LIMIT 50')
    .all().map(row => ({...row, details:JSON.parse(row.details)}));
}

export function saveCitizenPass(pass) {
  const db = store();
  db.prepare('INSERT INTO citizen_passes(id,holder,starts,ends,issuer,issued_at,applicant,payment) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING')
    .run(pass.id, pass.holder, pass.starts, pass.ends, pass.issuer, new Date().toISOString(), JSON.stringify(pass.applicant), JSON.stringify(pass.payment ?? null));
  return findCitizenPass(pass.id);
}

export function recentCitizenPasses() {
  return store().prepare("SELECT id,holder,starts,ends,issuer,issued_at,payment,json_extract(applicant,'$.photo') AS photo FROM citizen_passes ORDER BY issued_at DESC LIMIT 20").all().map(row => ({...row,payment:JSON.parse(row.payment || 'null')}));
}
