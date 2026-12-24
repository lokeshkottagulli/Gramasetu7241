import React, { useEffect, useRef, useState } from 'react';
import { teluguStops } from './teluguStops.js';
import { onboardTelugu } from './onboardTelugu.js';
import { rechargeCard } from './cardRecharge.js';
import BoardingReceipt from './BoardingReceipt.jsx';
import QRCode from 'qrcode';
import { journal, pilotFare, syncJournal, updateJournal } from './boarding.js';

export default function Onboard({ guide, language, playSpeech, showCardServices = false }) {
  const [routeId, selectRoute] = useState(guide.routes[0].id);
  const route = guide.routes.find(item => item.id === routeId);
  const buses = (guide.fleet ?? []).filter(bus => bus.vehicleNumber && (!bus.routeId || bus.routeId === routeId) && (!bus.status || bus.status === 'active'));
  const [selectedBus, setSelectedBus] = useState('');
  const busId = buses.length === 1 ? String(buses[0].id)
    : buses.some(bus => String(bus.id) === selectedBus) ? selectedBus : '';
  const [from, setFrom] = useState(route.stops[0]);
  const [to, setTo] = useState(route.stops[1]);
  const [display, setDisplay] = useState(route.stops[1]);
  const [card, setCard] = useState('');
  const [count, setCount] = useState(1);
  const [credit, setCredit] = useState(50);
  const [state, setState] = useState(journal);
  const [message, setMessage] = useState('');
  const [ticket, setTicket] = useState(() => state.events.findLast(event => event.type === 'ride') || null);
  const reader = useRef(null);
  const [scanning, setScanning] = useState(false);
  useEffect(() => () => reader.current?.abort(), []);
  async function tapCard() {
    reader.current?.abort();
    const controller = new AbortController();
    reader.current = controller;
    try {
      const scanner = new window.NDEFReader();
      await scanner.scan({signal:controller.signal});
      setScanning(true);
      scanner.onreading = event => {
        const serial = event.serialNumber?.replace(/:/g, '').toUpperCase();
        if (!serial) { setMessage('Card ID unavailable. Scan or enter its printed ID.'); return; }
        setCard(serial); setTicket(null); setMessage('Card selected. Check the fare before issuing the ticket.');
        controller.abort(); setScanning(false);
      };
      scanner.onreadingerror = () => setMessage('Card unreadable. Try another tap or enter its ID.');
    } catch { setScanning(false); setMessage('NFC unavailable. Scan or enter the card ID.'); }
  }
  const [qr, setQr] = useState('');
  const [fault, setFault] = useState('Ticket printer');
  const [busy, setBusy] = useState(false);
  const id = card.trim().toUpperCase();
  const total = pilotFare(route.base, route.stops, from, to) * count;
  const hasPass = state.passes?.[id] > Date.now();
  const payable = hasPass && count > 0 ? total - total / count : total;
  const telugu = language === 'te';
  const label = value => telugu ? onboardTelugu[value] || value : value;
  const stopLabel = stop => telugu ? teluguStops[stop] || stop : stop;
  const choices = route.stops.map(stop => <option key={stop} value={stop}>{stopLabel(stop)}</option>);
  const pending = state.events.filter(event => !event.sent).length;

  useEffect(() => {
    let active = true;
    const link = new URL(location.pathname, location.origin);
    link.searchParams.set('board', routeId);
    if (busId) link.searchParams.set('bus', busId);
    setQr('');
    if (buses.length && !busId) return;
    QRCode.toDataURL(link.href).then(value => active && setQr(value)).catch(() => active && setQr(''));
    return () => { active = false; };
  }, [routeId, busId, buses.length]);
  useEffect(() => {
    const refresh = () => setState(journal());
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, []);
  useEffect(() => {
    if (!pending) return;
    let active = true;
    const sync = async () => {
      try { await syncJournal(); if (active) setState(journal()); } catch { /* Pending records stay on this terminal. */ }
    };
    sync();
    window.addEventListener('online', sync);
    const timer = setInterval(sync, 60000);
    return () => { active = false; clearInterval(timer); window.removeEventListener('online', sync); };
  }, [pending]);

  async function recharge() {
    setBusy(true);
    try {
      const target = journal().pendingRecharge?.card || id;
      setState(await rechargeCard(id, Number(credit), routeId));
      setCard(target);
      setMessage('Card recharged.');
    } catch (error) {
      setState(journal());
      setMessage(error.message);
    } finally { setBusy(false); }
  }

  async function record(type) {
    setBusy(true);
    try {
      const event = { id: crypto.randomUUID(), time: Date.now(), route: routeId, type, amount: 0, from, to, count: Number(count) };
      const next = await updateJournal(data => {
        if (type === 'fault') event.detail = fault;
        else {
          if (!/^[A-Z0-9-]{3,32}$/.test(id)) throw Error('Enter a card ID of 3–32 letters, digits or hyphens.');
          const balance = data.cards[id] || 0;
          if (type === 'pass') {
            data.passes ||= {};
            data.passes[id] = Date.now() + 24 * 60 * 60 * 1000;
          } else {
            if (!Number.isInteger(+count) || count < 1 || count > 20 || !total) throw Error('Choose two different stops and 1–20 passengers.');
            const debit = data.passes?.[id] > Date.now() ? total - total / count : total;
            if (balance < debit) throw Error('Insufficient pilot credit.');
            event.amount = debit;
            data.cards[id] = balance - debit;
          }
        }
        data.events.push(event);
      });
      setState(next);
      if (type === 'ride') setTicket(event);
      setMessage(type === 'fault' ? 'Fault recorded for depot review.' : type === 'ride' ? 'Ride recorded.' : type === 'pass' ? 'Pilot day pass issued for one passenger.' : 'Pilot credit added.');
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }

  function announce() {
    const recording = telugu && teluguStops[display]
      ? 'stops/' + display.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '')
      : null;
    playSpeech((telugu ? 'తదుపరి స్టాప్, ' : 'Next stop, ') + stopLabel(display), recording);
  }
  return <main className="inner section onboard">
    <h1>{label("Onboard terminal")}</h1>
    <p>{label("Pilot cards use test credit stored on this device. Scan the bus QR for passenger checkout.")}</p>
    <label>{label("Bus route")}<select value={routeId} onChange={e => {
      const next = guide.routes.find(r => r.id === e.target.value);
      selectRoute(next.id); setFrom(next.stops[0]); setTo(next.stops[1]); setDisplay(next.stops[1]); setTicket(null);
    }}>{guide.routes.map(r => <option key={r.id} value={r.id}>{label(r.name)}</option>)}</select></label>
    <div className="onboard-grid"><section><h2>{label("Boarding")}</h2>
    {buses.length > 0 && <label>{telugu ? 'బస్సు నంబర్' : 'Bus number'}
      <select value={busId} onChange={e => setSelectedBus(e.target.value)}>
        <option value="">{telugu ? 'QR కోసం బస్సు ఎంచుకోండి' : 'Select a bus to generate QR'}</option>
        {buses.map(bus => <option key={bus.id} value={bus.id}>{bus.vehicleNumber}</option>)}
      </select></label>}
    {qr && <img src={qr} width="180" height="180" alt={telugu ? 'బస్సు వివరాల కోసం స్కాన్ చేయండి' : 'Scan for bus and route details'} />}
    <label>{label("Boarding stop")}<select value={from} onChange={e => setFrom(e.target.value)}>{choices}</select></label>
    <label>{label("Destination")}<select value={to} onChange={e => setTo(e.target.value)}>{choices}</select></label>
    <label>{label("Passengers")}<input type="number" min="1" max="20" value={count} onChange={e => setCount(e.target.value)} /></label>
    <label>{label("Scan or enter pilot card ID")}<input value={card} maxLength={32} onChange={e => setCard(e.target.value)} /></label>
    {'NDEFReader' in window && <button className="outline" disabled={scanning} onClick={tapCard}>{label(scanning ? 'Waiting for card tap…' : 'Tap NFC card')}</button>}
    <p>{label("Available credit")} ₹{state.cards[id] || 0}{hasPass && " · " + label("Day pass active")}</p>
    <button className="primary" disabled={busy || !total} onClick={() => record('ride')}>{label("Issue pilot ticket")} · ₹{payable}</button>
    <details open={showCardServices || undefined}><summary>{label("Card services")}</summary><label>{label("Recharge amount (₹)")}<input type="number" min="1" max="5000" disabled={busy || Boolean(state.pendingRecharge)} value={state.pendingRecharge?.amount ?? credit} onChange={e => setCredit(e.target.value)} /></label>
    {state.pendingRecharge && <p>{label("Pending recharge")} · {state.pendingRecharge.card} · ₹{state.pendingRecharge.amount}</p>}
    <button className="outline" disabled={busy} onClick={recharge}>{label(state.pendingRecharge ? "Resume recharge" : "Recharge your card")}</button><button className="outline" disabled={busy} onClick={() => record("pass")}>{label("Take day pass")}</button></details></section>
    <section><h2>{label("Driver display")}</h2><label>{language === 'te' ? 'తదుపరి స్టాప్' : 'Next stop'}<select value={display} onChange={e => setDisplay(e.target.value)}>{route.stops.map(stop => <option key={stop} value={stop}>{stopLabel(stop)}</option>)}</select></label>
    <h2 aria-live="polite">{stopLabel(display)}</h2><button className="outline" onClick={announce}>{telugu ? "స్టాప్ ప్రకటించండి" : "Announce stop"}</button>
    <h2>{label("Equipment report")}</h2><p role="status">{state.events.some(e => e.type === 'fault' && e.route === routeId) ? label('Latest reported fault: ') + label(state.events.findLast(e => e.type === 'fault' && e.route === routeId).detail) : label('No faults reported on this terminal.')}</p><label>{label("Equipment")}<select value={fault} onChange={e => setFault(e.target.value)}>{['Ticket printer','Card reader','Display','Speaker'].map(s => <option key={s} value={s}>{label(s)}</option>)}</select></label>
    <button className="outline" disabled={busy} onClick={() => record('fault')}>{label("Report fault")}</button>
    <p>{pending} {label("records awaiting depot sync")}</p><button className="outline" onClick={async () => { try { await syncJournal(); setState(journal()); setMessage('Sync check complete.'); } catch(e) { setMessage(e.message); } }}>{label("Sync records")}</button>
    </section></div><p role="status">{label(message)}</p>
    {ticket && <BoardingReceipt language={language} title={label('Pilot ticket')} issuedAt={ticket.time}
      routeId={ticket.route} routeName={label(guide.routes.find(item => item.id === ticket.route)?.name)}
      from={stopLabel(ticket.from)} to={stopLabel(ticket.to)} reference={ticket.id}
      method={telugu ? 'నమూనా ప్రయాణ కార్డు' : 'Pilot travel card'} passengerLine={ticket.count}
      total={new Intl.NumberFormat('en-IN', {style:'currency', currency:'INR'}).format(ticket.amount)}
      qrValue={ticket.id} qrLabel={telugu ? 'నమూనా టికెట్ నంబర్' : 'Pilot ticket reference'} />}
  </main>;
}
