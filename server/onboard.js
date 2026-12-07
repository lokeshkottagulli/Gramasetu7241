import { DatabaseSync } from 'node:sqlite';
import { readBody } from './http-body.js';

let database;
function store() {
  if (!database) {
    database = new DatabaseSync(process.env.ONBOARD_DATABASE || 'onboard-pilot.sqlite');
    database.exec('CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY, route TEXT, type TEXT, amount INTEGER, detail TEXT, time INTEGER)');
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
