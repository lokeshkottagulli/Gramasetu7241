import React, { useCallback, useEffect, useRef, useState } from 'react';
import { nearestStop } from './boarding.js';
import PaymentCode from './PaymentCode.jsx';
import { checkoutCopy } from './checkoutCopy.js';
import { translations } from './translations.js';
import { openRazorpayCheckout, testCheckoutFragment } from './razorpayCheckout.js';
import { invokeEdgeJson, supabase, supabaseConfigured } from './supabaseClient.js';

const sessionKey = 'giri-fare-order';
const checkoutRequestKey = 'giri-fare-request';
const formatFare = paise => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR',
}).format(paise / 100);

async function api(backend, path, body, signal) {
  if (backend === 'supabase') {
    const { data: sessionData } = path === 'orders' && supabase
      ? await supabase.auth.getSession() : { data: null };
    const accessToken = sessionData?.session?.access_token ?? '';
    return invokeEdgeJson('checkout-api', path, {
      method: body ? 'POST' : 'GET',
      body,
      accessToken,
      signal,
    });
  }

  const response = await fetch('/api/checkout/' + path, body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  } : { signal });
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('Checkout API unavailable');
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? 'Checkout API unavailable');
  return data;
}

function checkoutBackend(order) {
  if (order?.backend) return order.backend;
  // Older Node test, demo, and UPI orders use signed tokens with a separator.
  if (order?.token?.includes('.')) return 'node';
  return supabaseConfigured ? 'supabase' : 'node';
}

async function fetchOptions(backend, signal) {
  const requestSignal = backend === 'supabase'
    ? AbortSignal.any([signal, AbortSignal.timeout(4000)]) : signal;
  const data = await api(backend, 'options', null, requestSignal);
  if (!data?.mode || !data.fares || !Object.keys(data.fares).length) {
    throw new Error('unavailable');
  }
  return { ...data, backend };
}

async function loadOptions(activeOrder, signal) {
  const backend = checkoutBackend(activeOrder);
  try {
    return await fetchOptions(backend, signal);
  } catch (error) {
    if (activeOrder || backend !== 'supabase' || signal.aborted) throw error;
    const fallback = await fetchOptions('node', signal);
    // A service outage must not turn a configured checkout into simulated payments.
    if (fallback.mode === 'demo') throw error;
    return fallback;
  }
}

async function verifyOrder(order, details, signal) {
  const payload = { token: order.token, ...details };
  const backend = checkoutBackend(order);
  let confirmation = await api(backend, 'status', payload, signal);
  for (const delay of [1000, 2000, 4000]) {
    if (!confirmation.confirming) break;
    await new Promise(resolve => setTimeout(resolve, delay));
    signal.throwIfAborted();
    confirmation = await api(backend, 'status', payload, signal);
  }
  return { ...confirmation, checkedAt: Date.now() };
}

function savedOrder() {
  try {
    return JSON.parse(sessionStorage.getItem(sessionKey));
  } catch {
    return null;
  }
}

function saveOrder(order) {
  try { sessionStorage.setItem(sessionKey, JSON.stringify(order)); } catch { /* Keep the order in memory. */ }
}

function formatTicketTime(timestamp, language) {
  return new Intl.DateTimeFormat(language === 'te' ? 'te-IN' : 'en-IN', {
    dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Asia/Kolkata',
  }).format(timestamp);
}

function requestIdFor(trip) {
  const requestId = crypto.randomUUID();
  try {
    const previous = JSON.parse(sessionStorage.getItem(checkoutRequestKey));
    if (previous?.trip === trip) return previous.requestId;
    sessionStorage.setItem(checkoutRequestKey, JSON.stringify({ trip, requestId }));
  } catch { /* Storage can be unavailable. */ }
  return requestId;
}

export default function FareCheckout({ routes, stopCoords, initialTrip, language }) {
  const text = checkoutCopy[language];
  const { fromStop, toStop } = translations[language];
  const [routeId, setRouteId] = useState(initialTrip?.routeId ?? routes[0]?.id);
  const [from, setFrom] = useState(initialTrip?.from ?? '');
  const [to, setTo] = useState(initialTrip?.to ?? '');
  const [fromMandal, setFromMandal] = useState('');
  const [toMandal, setToMandal] = useState('');
  const [count, setCount] = useState('1');
  const [options, setOptions] = useState(null);
  const [order, setOrder] = useState(savedOrder);
  const [passengerDetails, setPassengerDetails] = useState([]);
  const [result, setResult] = useState(null);
  const [showCode, setShowCode] = useState(false);
  const [showDemo, setShowDemo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [locationStatus, setLocationStatus] = useState('');
  const locationRequest = useRef(0);
  function resetLocation() {
    locationRequest.current++;
    setLocationStatus('');
  }
  const locateBoardingStop = useCallback(() => {
    const request = ++locationRequest.current;
    if (!navigator.geolocation || !routes.length) { setLocationStatus('locationFailed'); return; }
    setLocationStatus('locating');
    navigator.geolocation.getCurrentPosition(position => {
      if (request !== locationRequest.current) return;
      let nearest;
      let nextRoute;
      for (const candidate of routes) {
        // Outbound destinations can be in another mandal.
        const destinations = new Set((candidate.connectivity || '').split(',').map(name => name.trim()));
        const localStops = candidate.stops.filter(stop => !destinations.has(stop));
        const match = nearestStop(localStops, stopCoords, position);
        if (match && (!nearest || match.km < nearest.km ||
            (match.km === nearest.km && candidate.id === routeId))) {
          nearest = match;
          nextRoute = candidate;
        }
      }
      if (!nearest || nearest.km > 5) { setLocationStatus('noNearbyStop'); return; }
      setFromMandal('');
      setToMandal('');
      setRouteId(nextRoute.id);
      setFrom(nearest.stop);
      if (to === nearest.stop || !nextRoute.stops.includes(to)) setTo('');
      setLocationStatus('mandalDetected');
    }, error => {
      if (request === locationRequest.current) setLocationStatus(error.code === 1 ? 'locationDenied' : 'locationFailed');
    }, {enableHighAccuracy:true, timeout:10000, maximumAge:0});
  }, [routes, stopCoords, routeId, to]);
  const checkoutSignal = useRef(null);
  const [sharedToken] = useState(() => window.location.hash.startsWith(testCheckoutFragment)
    ? window.location.hash.slice(testCheckoutFragment.length) : '');
  const [resuming, setResuming] = useState(Boolean(sharedToken));

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    checkoutSignal.current = signal;

    async function restoreCheckout() {
      const saved = savedOrder();
      const activeOrder = sharedToken ? { token: sharedToken } : saved;
      let data;
      try {
        data = await loadOptions(activeOrder, signal);
      } catch (error) {
        if (!signal.aborted) {
          setError(error.message === 'razorpayTestKeysRequired' ? error.message : 'unavailable');
        }
        return;
      }
      if (signal.aborted) return;
      let restored = !sharedToken && saved?.mode === data.mode ? { ...saved, backend: data.backend } : null;
      setOptions(data);
      setOrder(restored);
      if (sharedToken) {
        try {
          const resumed = await api(data.backend, 'resume', { token: sharedToken }, signal);
          restored = { ...resumed, backend: data.backend };
          saveOrder(restored);
          setOrder(restored);
        } catch {
          if (signal.aborted) return;
          setError('resumeFailed');
        }
        window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
        setResuming(false);
      }

      if (!restored?.razorpay) return;
      setBusy(true);
      try {
        setResult(await verifyOrder(restored, {}, signal));
      } catch (error) {
        if (!signal.aborted) setError(error.message === 'invalidOrder' ? 'invalidOrder' : 'checkFailed');
      } finally {
        if (!signal.aborted) setBusy(false);
      }
    }

    restoreCheckout();
    return () => { locationRequest.current++; controller.abort(); };
  }, [sharedToken]);

  useEffect(() => {
    // Retain QR-linked routes, restored payments, and manual selections.
    if (!order && !resuming && !initialTrip && locationRequest.current === 0) locateBoardingStop();
  }, [order, resuming, initialTrip, locateBoardingStop]);

  const route = routes.find(item => item.id === (order?.routeId ?? routeId));
  function resolveStop(candidate, mandalId, stop) {
    if (!mandalId) return !stop || candidate.stops.includes(stop) ? stop : null;
    const mandal = routes.find(item => item.id === mandalId);
    if (!mandal) return null;
    if (candidate.id === mandalId) return mandal.stops[0] ?? null;
    const name = mandal.name.replace(/ (Mandal|Valley)$/i, '');
    return candidate.stops.find(item => item === name || item === mandal.stops[0]) ?? null;
  }

  function mandalTrip(side, id) {
    const boarding = side === 'from';
    const otherStop = boarding ? to : from;
    const preferred = otherStop ? routeId : id;
    const candidates = [routes.find(item => item.id === preferred), ...routes.filter(item => item.id !== preferred)];
    for (const candidate of candidates) {
      if (!candidate) continue;
      const start = resolveStop(candidate, boarding ? id : fromMandal, from);
      const end = resolveStop(candidate, boarding ? toMandal : id, to);
      if (start !== null && end !== null && start !== end) return {candidate, start, end};
    }
    return null;
  }

  function stopSelector(side) {
    const boarding = side === 'from';
    const selected = boarding ? fromMandal : toMandal;
    const stop = boarding ? from : to;
    const setMandal = boarding ? setFromMandal : setToMandal;
    const trips = routes.map(item => ({item, trip:mandalTrip(side, item.id)}));
    function change(value) {
      resetLocation();
      if (value.startsWith('mandal:')) {
        const id = value.slice(7);
        const trip = trips.find(entry => entry.item.id === id)?.trip;
        if (!trip) return;
        setMandal(id);
        setRouteId(trip.candidate.id);
        setFrom(trip.start);
        setTo(trip.end);
      } else {
        setMandal('');
        (boarding ? setFrom : setTo)(value);
      }
    }
    return <select id={'checkout-' + side} value={selected ? 'mandal:' + selected : stop} onChange={e => change(e.target.value)} required>
      <option value="">{text.selectStop}</option>
      <optgroup label={language === 'te' ? 'మండలాలు' : 'Mandals'}>
        {trips.map(({item, trip}) => <option key={item.id} value={'mandal:' + item.id} disabled={!trip}>{item.name}</option>)}
      </optgroup>
      <optgroup label={language === 'te' ? 'బస్సు స్టాప్‌లు' : 'Bus stops'}>
        {route?.stops.map(item => <option key={item} disabled={item === (boarding ? to : from)}>{item}</option>)}
      </optgroup>
    </select>;
  }

  const validTrip = from !== to && route?.stops.includes(from) && route.stops.includes(to);
  const passengers = order?.passengers ?? Number(count);
  const validCount = Number.isInteger(passengers) && passengers >= 1 && passengers <= 20;
  const price = options?.fares[routeId];
  const amount = order?.amountPaise ?? (price && validCount ? price * passengers : null);
  const status = result?.status ?? 'pending';
  useEffect(() => {
    if (status !== 'paid' || !result?.ticket || !order?.reference) return;
    try {
      const key = 'gramasetu-recent-tickets';
      const previous = JSON.parse(sessionStorage.getItem(key) || '[]');
      const ticket = { id: order.reference, from: order.from, to: order.to, route: order.routeId,
        time: result.paidAt ?? result.checkedAt, amount: amount / 100, mode: order.mode };
      sessionStorage.setItem(key, JSON.stringify([ticket, ...previous.filter(item => item.id !== ticket.id)].slice(0, 50)));
    } catch { /* Checkout also works when browser storage is unavailable. */ }
  }, [status, result, order, amount]);
  const demo = (order?.mode ?? options?.mode) === 'demo';
  const razorpayTest = (order?.mode ?? options?.mode) === 'razorpay-test';
  const razorpayLive = (order?.mode ?? options?.mode) === 'razorpay-live';
  const usesRazorpay = razorpayTest || razorpayLive;
  const invalidOrder = error === 'invalidOrder';
  const canCheckPayment = !invalidOrder && (status === 'pending' || (usesRazorpay && status === 'failed'));
  const demoPaymentQr = razorpayTest && order
    ? window.location.origin + '/' + testCheckoutFragment + order.token : null;

  async function createOrder(event) {
    event.preventDefault();
    if (busy || !amount || !validCount || !validTrip) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const details = Array.from({ length: passengers }, (_, index) => ({
      name: fields.get(`name-${index}`).trim(),
      age: fields.get(`age-${index}`),
      aadhaarLastFour: fields.get(`aadhaar-${index}`)?.slice(-4),
    }));
    if (details.some(passenger => !passenger.name)) {
      setError('invalidName');
      return;
    }
    for (let index = 0; index < passengers; index++) {
      const aadhaar = form.elements.namedItem(`aadhaar-${index}`);
      if (aadhaar) aadhaar.value = '';
    }
    setBusy(true);
    setError('');
    try {
      const request = { routeId, from, to, passengers, amountPaise: amount };
      const requestId = (options.backend === 'supabase' || razorpayLive) ? requestIdFor(JSON.stringify(request)) : undefined;
      const safePassengers = details.map(({ name, age }) => ({ name, age: Number(age) }));
      const response = await api(options.backend, 'orders', { ...request, requestId, passengerDetails: safePassengers });
      const next = { ...response, routeId, passengers, mode: response.mode ?? options.mode, backend: options.backend };
      saveOrder(next);
      if (checkoutSignal.current.aborted) return;
      setPassengerDetails(details);
      setOrder(next);
      if (next.razorpay) await startRazorpayPayment(next);
    } catch {
      setError('createFailed');
    } finally {
      setBusy(false);
    }
  }

  async function checkPayment(paymentOrder, { testStatus, razorpayResponse } = {}) {
    const signal = checkoutSignal.current;
    setBusy(true);
    setError('');
    try {
      setResult(await verifyOrder(paymentOrder, { testStatus, razorpayResponse }, signal));
    } catch (error) {
      if (!signal.aborted) setError(error.message === 'invalidOrder' ? 'invalidOrder' : 'checkFailed');
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  async function startRazorpayPayment(paymentOrder) {
    const signal = checkoutSignal.current;
    setBusy(true);
    setError('');
    try {
      const razorpayResponse = await openRazorpayCheckout(paymentOrder, signal);
      if (!signal.aborted) await checkPayment(paymentOrder, { razorpayResponse });
    } catch {
      if (!signal.aborted) setError('razorpayLoadFailed');
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  function restart() {
    try {
      sessionStorage.removeItem(sessionKey);
      sessionStorage.removeItem(checkoutRequestKey);
    } catch { /* Storage can be unavailable. */ }
    setOrder(null);
    setPassengerDetails([]);
    setResult(null);
    setShowDemo(false);
    setShowCode(false);
    setError('');
  }

  return (
    <main className="inner section checkout">
      <div className="section-heading">
        <h2>{text.title}</h2>
        {demo && <p>{text.demoNotice}</p>}
        {razorpayTest && <p>{text.razorpayNotice}</p>}
      </div>
      <section className="panel">
        <h3>1. {text.review}</h3>
        {resuming ? (
          <p role="status">{error ? text[error] : text.resuming}</p>
        ) : order ? (
          <>
            <dl className="checkout-summary">
              <div><dt>{text.route}</dt><dd>{route?.name ?? order.routeId}</dd></div>
              {order.from && order.to && <>
                <div><dt>{fromStop}</dt><dd>{order.from}</dd></div>
                <div><dt>{toStop}</dt><dd>{order.to}</dd></div>
              </>}
              <div><dt>{text.passengers}</dt><dd>{passengers}</dd></div>
              <div><dt>{text.total}</dt><dd>{formatFare(amount)}</dd></div>
            </dl>
            {passengerDetails.length > 0 && (
              <ol className="checkout-passenger-list">
                {passengerDetails.map(({ name, age, aadhaarLastFour }, index) => (
                  <li key={index}>
                    <strong>{name}</strong> · {text.age} {age}
                    {aadhaarLastFour && <> · {text.aadhaar} •••• •••• {aadhaarLastFour}</>}
                  </li>
                ))}
              </ol>
            )}
          </>
        ) : (
          <form onSubmit={createOrder}>
            <label htmlFor="checkout-route">{text.route}</label>
            <select id="checkout-route" value={routeId} onChange={event => {
              resetLocation();
              setFromMandal('');
              setToMandal('');
              setRouteId(event.target.value);
              setFrom('');
              setTo('');
            }}>
              {routes.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
            </select>
            <div className="checkout-stops">
              <div>
                <label htmlFor="checkout-from">{fromStop}</label>
                {stopSelector('from')}
                <button type="button" className="outline" disabled={busy || locationStatus === 'locating'} onClick={locateBoardingStop}>{text.useLocation}</button>
                {locationStatus && <small role="status">{text[locationStatus]}{locationStatus === 'mandalDetected' && ' · ' + route?.name}</small>}
              </div>
              <div>
                <label htmlFor="checkout-to">{toStop}</label>
                {stopSelector('to')}
              </div>
            </div>
            <label htmlFor="checkout-count">{text.passengers}</label>
            <input id="checkout-count" className="form-input" type="number" min="1" max="20" step="1" required
              value={count} onChange={event => setCount(event.target.value)} />
            {validCount && Array.from({ length: passengers }, (_, index) => (
              <fieldset className="checkout-passenger" key={index} disabled={busy}>
                <legend>{text.passenger} {index + 1}</legend>
                <label>
                  {text.passengerName}
                  <input className="form-input" name={`name-${index}`} maxLength="100" required />
                </label>
                <label>
                  {text.age}
                  <input className="form-input" name={`age-${index}`} type="number"
                    inputMode="numeric" min="0" max="125" step="1" required />
                </label>
                {options && !razorpayLive && <label>
                  {text.aadhaarOptional}
                  <input className="form-input" name={`aadhaar-${index}`} type="password"
                    inputMode="numeric" pattern="[0-9]{12}" maxLength="12" autoComplete="off" />
                </label>}
              </fieldset>
            ))}
            <p className="checkout-total" aria-live="polite">{text.total} <strong>{amount ? formatFare(amount) : '—'}</strong></p>
            {options && !price && <p>{text.fareUnavailable}</p>}
            <button className="primary" disabled={busy || !amount || !options || !validTrip}>{text.continue}</button>
          </form>
        )}
        {!resuming && error && !['checkFailed', 'razorpayLoadFailed'].includes(error) && <p role="alert">{text[error]}</p>}
      </section>

      {order && !resuming && (
        <>
          {canCheckPayment && (
            <section className="panel">
              <h3>2. {razorpayTest ? text.payTest : razorpayLive ? text.payRazorpay : text.pay}</h3>
              <div className="checkout-actions">
                {usesRazorpay ? (
                  <button className="primary" type="button" disabled={busy || !options || result?.confirming || error === 'checkFailed'}
                    onClick={() => startRazorpayPayment(order)}>
                    {status === 'failed' ? text.retryPayment : razorpayTest ? text.payTest : text.payRazorpay} · {formatFare(amount)}
                  </button>
                ) : order.upi ? (
                  <>
                    <a className="primary" href={order.upi}>{text.openUpi} · {formatFare(amount)}</a>
                    {/iPhone|iPad/i.test(navigator.userAgent) && (
                      <a className="outline" href={'gpay://' + order.upi.replace('://', '/')}>{text.openGooglePay} · {formatFare(amount)}</a>
                    )}
                  </>
                ) : (
                  <button className="primary" type="button" onClick={() => setShowDemo(!showDemo)}>
                    {text.previewUpi} · {formatFare(amount)}
                  </button>
                )}
                {!razorpayLive && <button className="outline" type="button" aria-expanded={showCode} onClick={() => setShowCode(!showCode)}>
                  {razorpayTest ? text.demoPaymentQr : text.scanQr} · {formatFare(amount)}
                </button>}
              </div>
              {showCode && (
                <>
                  <p>{razorpayTest ? text.razorpayQrHelp : demo ? text.demoQr : text.scanHelp}</p>
                  <PaymentCode label={razorpayTest ? text.demoPaymentQr : text.paymentQr}
                    value={demoPaymentQr ?? order.paymentQr} error={text.qrError} />
                </>
              )}
              {razorpayTest && (
                <>
                  <p>{text.testCardHelp} <code>4100 2800 0000 1007</code> {text.testCardDetails}</p>
                  <p>{text.razorpayTestIds} <code>success@razorpay</code> · <code>failure@razorpay</code></p>
                </>
              )}
              {error === 'razorpayLoadFailed' && <p role="alert">{text.razorpayLoadFailed}</p>}
              {showDemo && demo && (
                <div className="checkout-actions checkout-demo">
                  <button className="outline" type="button" disabled={busy} onClick={() => checkPayment(order, { testStatus: 'paid' })}>{text.demoPaid}</button>
                  <button className="outline" type="button" disabled={busy} onClick={() => checkPayment(order, { testStatus: 'failed' })}>{text.demoFailed}</button>
                </div>
              )}
            </section>
          )}
          <section className="panel">
            <h3>3. {text.check}</h3>
            {!invalidOrder && <p role="status" className={'checkout-status ' + status}>{text[result?.confirming ? 'confirming' : status]}</p>}
            {result?.hint === 'domesticTestCardOnly' && <p role="alert">{text.domesticTestCardOnly}</p>}
            {error === 'checkFailed' && <p role="alert">{text.checkFailed}</p>}
            <div className="checkout-actions">
              {canCheckPayment && (
                <button className="outline" type="button" disabled={busy || !options} onClick={() => checkPayment(order)}>
                  {busy ? text.checking : text.check}
                </button>
              )}
              {(status !== 'pending' || demo || invalidOrder) && (
                <button className="outline" type="button" disabled={busy} onClick={restart}>{text.newTrip}</button>
              )}
            </div>
          </section>
          {status === 'paid' && result.ticket && (
            <section className="checkout-ticket boarding-receipt" aria-labelledby="boarding-ticket-title">
              <div className="boarding-receipt-heading">
                <strong>{translations[language].brandName}</strong>
                <h3 id="boarding-ticket-title">{demo || razorpayTest ? text.demoTicket : text.ticket}</h3>
                <time dateTime={new Date(result.paidAt ?? result.checkedAt).toISOString()}>
                  {formatTicketTime(result.paidAt ?? result.checkedAt, language)} IST
                </time>
              </div>
              <div className="boarding-receipt-route">
                <small>{order.routeId}</small><strong>{route?.name ?? order.routeId}</strong>
                {order.from && order.to && (
                  <dl className="boarding-receipt-details boarding-receipt-stops">
                    <div><dt>{fromStop}</dt><dd>{order.from}</dd></div>
                    <div><dt>{toStop}</dt><dd>{order.to}</dd></div>
                  </dl>
                )}
              </div>
              <dl className="boarding-receipt-details">
                <div><dt>{text.reference}</dt><dd>{order.reference}</dd></div>
                <div><dt>{text.paymentMethod}</dt><dd>{usesRazorpay ? 'Razorpay' : demo ? text.demoPayment : 'UPI'}</dd></div>
                <div><dt>{text.passengers}</dt><dd>{passengers} × {formatFare(amount / passengers)}</dd></div>
                {result.expiresAt && (
                  <div><dt>{text.validUntil}</dt><dd>{formatTicketTime(result.expiresAt, language)}</dd></div>
                )}
              </dl>
              <p className="boarding-receipt-total"><span>{text.paidTotal}</span> <strong>{formatFare(amount)}</strong></p>
              <figure className="boarding-receipt-code">
                <PaymentCode label={text.boardingQr} value={`GIRI-RADHAM-BOARDING:${result.ticket}`} error={text.qrError} />
                <figcaption>{text.boardingQr}</figcaption>
              </figure>
              <button className="outline checkout-ticket-print" type="button" onClick={() => window.print()}>
                {text.printTicket}
              </button>
            </section>
          )}
        </>
      )}
    </main>
  );
}
