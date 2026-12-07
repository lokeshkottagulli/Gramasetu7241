import { supabase, invokeEdgeJson } from './supabaseClient.js';

import { stageFare } from '../supabase/functions/_shared/stageFare.js';
import { STOP_COORDS } from './stopCoords.js';
export function pilotFare(base, stops, from, to) {
  return stageFare(base * 100, stops, from, to) / 100;
}

export function nearestStop(stops, coords, position) {
  coords = {...STOP_COORDS, ...coords};
  const { latitude, longitude } = position.coords;
  const scale = Math.cos(latitude * Math.PI / 180);
  let nearest = null;
  for (const stop of stops) {
    const point = coords[stop];
    if (!Array.isArray(point) || !point.every(Number.isFinite)) continue;
    const [lat, lon] = point;
    const km = 111.195 * Math.hypot(lat - latitude, (lon - longitude) * scale);
    if (!nearest || km < nearest.km) nearest = {stop, km};
  }
  return nearest;
}

const key = 'gramasetu-onboard-pilot-v1';
export function journal() {
  return JSON.parse(localStorage.getItem(key) || '{"cards":{},"events":[]}');
}

export async function updateJournal(change) {
  if (!navigator.locks) throw new Error('Open this terminal over HTTPS to record rides safely.');
  return navigator.locks.request(key, () => {
    const state = journal();
    change(state);
    localStorage.setItem(key, JSON.stringify(state));
    return state;
  });
}

export async function syncJournal() {
  const pending = journal().events.filter(event => !event.sent).slice(0, 30);
  if (!pending.length) return 0;
  const session = supabase && (await supabase.auth.getSession()).data.session;
  if (session) {
    await invokeEdgeJson('admin-api','onboard',{method:'POST',accessToken:session.access_token,body:{events:pending}});
  } else {
  const reply = await fetch('/api/admin/onboard', {
    method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(pending),
  });
  if (!reply.ok || !(await reply.json()).saved) throw new Error('Sign in to the depot dashboard on this device to sync.');
  }
  const ids = new Set(pending.map(event => event.id));
  await updateJournal(state => state.events.forEach(event => { if (ids.has(event.id)) event.sent = true; }));
  return pending.length;
}
