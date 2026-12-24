import CitizenPasses from './CitizenPasses.jsx';
import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, LockKeyhole, RefreshCw, ShieldCheck } from 'lucide-react';
import { invokeEdgeJson, supabase, supabaseConfigured } from './supabaseClient.js';

export const adminCopy = {
  en: {
    title: 'Admin dashboard',
    username: 'Username or email',
    password: 'Password',
    showPassword: 'Show password',
    hidePassword: 'Hide password',
    signIn: 'Sign in',
    signOut: 'Sign out',
    refresh: 'Refresh',
    updating: 'Updating…',
    lastUpdated: 'Last updated (IST)',
    denied: 'The username or password is incorrect.',
    unavailable: 'Admin data is temporarily unavailable. Try again shortly.',
    tooManyAttempts: 'Too many sign-in attempts. Wait a minute and try again.',
    unconfigured: 'Admin access has not been configured.',
    notStaff: 'Signed in, but this account does not have a staff role in public.staff_profiles.',
    staffHint: 'User ID (add as admin, finance, or operations in Supabase):',
    admin: 'Admin',
    finance: 'Finance',
    operations: 'Operations',
    recentBoarding: 'Recent boarding activity',
    boardingUnavailable: 'Boarding activity is unavailable in this payment mode.',
    orders: 'Orders',
    paid: 'Paid',
    pending: 'Pending',
    failed: 'Failed',
    refunded: 'Refunded',
    boarded: 'Boarded',
    capturedPaise: 'Gross captured',
    ready: 'Ready',
    expired: 'Expired',
    revoked: 'Revoked',
    recent: 'Recent orders',
    all: 'All payment statuses',
    filter: 'Filter by payment status',
    empty: 'No matching orders.',
    reference: 'Reference',
    route: 'Route',
    passengers: 'Passengers',
    fare: 'Fare',
    payment: 'Payment',
    boarding: 'Boarding',
    activity: 'Last activity (IST)',
    actions: 'Actions',
    markBoarded: 'Mark boarded',
    liveNote: 'Razorpay Live Mode · All-time totals · 50 most recently updated orders',
    testNote: 'Razorpay Test Mode · Recent sandbox orders · Boarding analytics are available in Live Mode.',
    supabaseNote: 'Supabase Postgres · Real-time order ledger · 50 most recently updated orders',
    noLedger: 'This payment mode has no order ledger to monitor.',
    fleet: 'Fleet status (Supabase)',
    simulatedFleet: 'Fleet status (simulated)',
    vehicle: 'Vehicle',
    driver: 'Driver',
    status: 'Status',
    seats: 'Seat capacity',
    active: 'Active',
    maintenance: 'Maintenance',
    inactive: 'Inactive',
    actionFailed: 'Could not save this update. Refresh and try again.',
  },
  te: {
    title: 'నిర్వహణ డ్యాష్‌బోర్డ్',
    username: 'వినియోగదారు పేరు లేదా ఇమెయిల్',
    password: 'పాస్‌వర్డ్',
    showPassword: 'పాస్‌వర్డ్ చూపించు',
    hidePassword: 'పాస్‌వర్డ్ దాచు',
    signIn: 'సైన్ ఇన్',
    signOut: 'సైన్ అవుట్',
    refresh: 'తాజా సమాచారం',
    updating: 'అప్‌డేట్ అవుతోంది…',
    lastUpdated: 'చివరి అప్‌డేట్ (IST)',
    denied: 'వినియోగదారు పేరు లేదా పాస్‌వర్డ్ సరిపోలలేదు.',
    unavailable: 'నిర్వహణ సమాచారం అందుబాటులో లేదు. దయచేసి మళ్లీ ప్రయత్నించండి.',
    tooManyAttempts: 'చాలాసార్లు ప్రయత్నించారు. ఒక నిమిషం తర్వాత మళ్లీ ప్రయత్నించండి.',
    unconfigured: 'నిర్వహణ యాక్సెస్ ఇంకా సెటప్ చేయలేదు.',
    notStaff: 'సైన్ ఇన్ అయ్యారు, కానీ ఈ ఖాతాకు public.staff_profiles లో సిబ్బంది పాత్ర లేదు.',
    staffHint: 'యూజర్ ID (admin, finance, లేదా operations గా జోడించండి):',
    admin: 'నిర్వాహకుడు',
    finance: 'ఆర్థిక విభాగం',
    operations: 'కార్యకలాపాలు',
    recentBoarding: 'ఇటీవలి బోర్డింగ్ వివరాలు',
    boardingUnavailable: 'ఈ చెల్లింపు మోడ్‌లో బోర్డింగ్ కార్యకలాపాలు అందుబాటులో లేవు.',
    orders: 'ఆర్డర్లు',
    paid: 'చెల్లించినవి',
    pending: 'పెండింగ్',
    failed: 'విఫలమైనవి',
    refunded: 'తిరిగి చెల్లించినవి',
    boarded: 'బస్సు ఎక్కినవి',
    capturedPaise: 'మొత్తం వసూళ్లు',
    ready: 'సిద్ధంగా ఉంది',
    expired: 'గడువు ముగిసింది',
    revoked: 'రద్దయింది',
    recent: 'ఇటీవలి ఆర్డర్లు',
    all: 'అన్ని చెల్లింపు స్థితులు',
    filter: 'చెల్లింపు స్థితి ప్రకారం చూడండి',
    empty: 'సరిపోలే ఆర్డర్లు లేవు.',
    reference: 'రిఫరెన్స్',
    route: 'మార్గం',
    passengers: 'ప్రయాణికులు',
    fare: 'ఛార్జీ',
    payment: 'చెల్లింపు',
    boarding: 'బోర్డింగ్',
    activity: 'చివరి నమోదు (IST)',
    actions: 'చర్యలు',
    markBoarded: 'బోర్డ్ చేయండి',
    liveNote: 'Razorpay లైవ్ మోడ్ · మొత్తం గణాంకాలు · చివరిగా అప్‌డేట్ అయిన 50 ఆర్డర్లు',
    testNote: 'Razorpay పరీక్ష మోడ్ · ఇటీవలి పరీక్ష ఆర్డర్లు · బోర్డింగ్ గణాంకాలు లైవ్ మోడ్‌లో అందుబాటులో ఉంటాయి.',
    supabaseNote: 'సూపాబేస్ Postgres · ఆర్డర్ రికార్డులు · చివరిగా అప్‌డేట్ అయిన 50 ఆర్డర్లు',
    noLedger: 'ఈ చెల్లింపు మోడ్‌లో ఆర్డర్ రికార్డులు అందుబాటులో లేవు.',
    fleet: 'బస్సుల స్థితి (సూపాబేస్)',
    simulatedFleet: 'బస్సుల స్థితి (అనుకరణ)',
    vehicle: 'వాహనం',
    driver: 'డ్రైవర్',
    status: 'స్థితి',
    seats: 'సీట్ల సామర్థ్యం',
    active: 'నడుస్తోంది',
    maintenance: 'మరమ్మత్తు',
    inactive: 'నిలిపివేత',
    actionFailed: 'అప్‌డేట్ సేవ్ కాలేదు. మళ్లీ ప్రయత్నించండి.',
  },
};

const paymentStates = ['pending', 'paid', 'failed', 'refunded'];
const metricKeys = ['orders', 'pending', 'paid', 'failed', 'refunded', 'ready', 'boarded', 'capturedPaise'];
const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

async function nodeAdmin(action, { body, signal } = {}) {
  const response = await fetch(`/api/admin/${action}`, {
    method: body === undefined ? 'GET' : 'POST',
    ...(body !== undefined && {
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }),
    signal,
  });
  const data = response.headers.get('content-type')?.includes('application/json')
    ? await response.json() : null;
  if (response.ok && data) return data;
  const error = new Error(data?.error ?? 'Admin API unavailable');
  error.status = response.status;
  error.data = data;
  throw error;
}

async function edgeAdminAvailable(signal) {
  if (!supabaseConfigured) return false;
  try {
    await invokeEdgeJson('admin-api', 'overview', { signal });
    return true;
  } catch (error) {
    // A reachable admin endpoint rejects this unauthenticated probe.
    return error.status === 401 && error.data?.error === 'unauthorized';
  }
}

export default function AdminDashboard({ routes, language }) {
  const text = adminCopy[language];
  const [backend, setBackend] = useState(null);
  const [signedIn, setSignedIn] = useState(null);
  const [sessionToken, setSessionToken] = useState('');
  const [staffCheckInfo, setStaffCheckInfo] = useState(null);
  const [snapshot, setSnapshot] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [filter, setFilter] = useState('');
  const date = new Intl.DateTimeFormat(language === 'te' ? 'te-IN' : 'en-IN', {
    dateStyle: 'short', timeStyle: 'medium', timeZone: 'Asia/Kolkata',
  });

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    async function selectBackend() {
      if (['supabase', 'supabase-node'].includes(import.meta.env.VITE_ADMIN_BACKEND)) {
        if (supabaseConfigured) setBackend('supabase');
        else setError('unconfigured');
        return;
      }
      const session = await nodeAdmin('session', {
        signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]),
      }).catch(() => null);
      if (signal.aborted) return;
      if (typeof session?.signedIn === 'boolean') {
        setBackend('node');
        setSignedIn(session.signedIn);
        return;
      }

      const edgeAvailable = await edgeAdminAvailable(AbortSignal.any([signal, AbortSignal.timeout(4000)]));
      if (signal.aborted) return;
      if (edgeAvailable) {
        setBackend('supabase');
        return;
      }

      setSignedIn(false);
      setError(supabaseConfigured ? 'unavailable' : 'unconfigured');
    }

    selectBackend();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (backend !== 'supabase' || !supabase) return;

    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      const token = data?.session?.access_token ?? '';
      setSessionToken(token);
      setSignedIn(Boolean(token));
    }).catch(() => {
      if (!mounted) return;
      setSignedIn(false);
      setError('unavailable');
    });

    const { data: authSub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      const token = session?.access_token ?? '';
      setSessionToken(token);
      setSignedIn(Boolean(token));
      if (!token) {
        setSnapshot(null);
        setStaffCheckInfo(null);
      }
    });

    return () => {
      mounted = false;
      authSub.subscription.unsubscribe();
    };
  }, [backend]);

  useEffect(() => {
    if (!signedIn || !backend || (backend === 'supabase' && !sessionToken)) return;
    const controller = new AbortController();
    let loading = false;

    async function load() {
      if (loading) return;
      loading = true;
      setBusy(true);
      setError('');
      setStaffCheckInfo(null);
      try {
        const options = { accessToken: sessionToken, signal: controller.signal };
        const data = backend === 'node'
          ? await nodeAdmin('overview', options)
          : await invokeEdgeJson('admin-api', 'overview', options);
        if (!controller.signal.aborted) setSnapshot(data);
      } catch (err) {
        if (controller.signal.aborted) return;
        if (err.status === 401) {
          setSnapshot(null);
          setSignedIn(false);
          setSessionToken('');
        } else if (err.status === 403 && err.data?.error === 'notStaff') {
          setSnapshot(null);
          setStaffCheckInfo(err.data);
          setError('notStaff');
        } else {
          setError('unavailable');
        }
      } finally {
        loading = false;
        if (!controller.signal.aborted) setBusy(false);
      }
    }

    load();
    const timer = setInterval(() => {
      if (!document.hidden) load();
    }, 30000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [backend, signedIn, sessionToken, refresh]);

  async function signIn(event) {
    event.preventDefault();
    if (!backend || busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const username = String(fields.get('username') ?? '').trim();
    const password = String(fields.get('password') ?? '');
    if (!username || !password) return;

    setBusy(true);
    setError('');
    setStaffCheckInfo(null);
    try {
      const body = { username, password };
      if (backend === 'node') {
        const result = await nodeAdmin('login', { body });
        if (result.signedIn !== true) throw new Error('Admin session unavailable');
      } else {
        const { session } = await invokeEdgeJson('admin-api', 'login', { method: 'POST', body });
        if (!session?.access_token || !session?.refresh_token) {
          setError('unavailable');
          return;
        }
        const { error: sessionError } = await supabase.auth.setSession({
          access_token: session.access_token, refresh_token: session.refresh_token,
        });
        if (sessionError) {
          setError('unavailable');
          return;
        }
        setSessionToken(session.access_token);
      }
      if (form.elements.password) form.elements.password.value = '';
      setPasswordVisible(false);
      setSignedIn(true);
    } catch (err) {
      if (err.status === 401 && err.data?.error === 'unauthorized') {
        setError('denied');
      } else if (err.status === 429) {
        setError('tooManyAttempts');
      } else if (err.status === 403 && err.data?.error === 'notStaff') {
        setStaffCheckInfo(err.data);
        setError('notStaff');
      } else {
        setError('unavailable');
      }
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    try {
      if (backend === 'node') {
        await nodeAdmin('logout', { body: {} });
      } else {
        const { error } = await supabase.auth.signOut();
        if (error) throw error;
      }
      setSignedIn(false);
      setSessionToken('');
      setSnapshot(null);
      setStaffCheckInfo(null);
      setError('');
      setFilter('');
    } catch {
      setError('unavailable');
    } finally {
      setBusy(false);
    }
  }

  async function markBoarded(reference) {
    if (!sessionToken) return;
    setBusy(true);
    setError('');
    try {
      await invokeEdgeJson('admin-api', 'redeem', {
        method: 'POST',
        accessToken: sessionToken,
        body: { reference },
      });
      setRefresh(n => n + 1);
    } catch {
      setError('actionFailed');
    } finally {
      setBusy(false);
    }
  }

  async function updateFleetBus(id, patch) {
    if (!sessionToken) return;
    setBusy(true);
    setError('');
    try {
      await invokeEdgeJson('admin-api', 'fleet', {
        method: 'POST',
        accessToken: sessionToken,
        body: { id, ...patch },
      });
      setRefresh(n => n + 1);
    } catch {
      setError('actionFailed');
    } finally {
      setBusy(false);
    }
  }

  const orders = snapshot?.orders?.filter(order => !filter || order.payment === filter) ?? [];
  const permissions = snapshot?.permissions;
  const canManage = backend === 'supabase';
  const columns = [
    'reference', 'route', 'passengers',
    ...(permissions?.payments ? ['fare', 'payment'] : []),
    ...(permissions?.boarding ? ['boarding'] : []),
    ...(permissions?.boarding && canManage ? ['actions'] : []),
    'activity',
  ];

  return (
    <main className="inner section admin-dashboard">
      <div className="section-heading"><h2>{text.title}</h2></div>
      {signedIn === null && <p role="status" className="admin-loading">{text.updating}</p>}
      {signedIn === false && (
        <form className="panel admin-sign-in" method="post" onSubmit={signIn}>
          <label htmlFor="admin-username">{text.username}</label>
          <input
            id="admin-username"
            name="username"
            type="text"
            className="form-input"
            autoComplete="username"
            maxLength="120"
            required
          />
          <label htmlFor="admin-password">{text.password}</label>
          <div className="admin-password-field">
            <input
              id="admin-password"
              name="password"
              type={passwordVisible ? 'text' : 'password'}
              className="form-input"
              autoComplete="current-password"
              maxLength="256"
              required
            />
            <button type="button" aria-controls="admin-password"
              aria-label={passwordVisible ? text.hidePassword : text.showPassword}
              onClick={() => setPasswordVisible(visible => !visible)}>
              {passwordVisible ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
            </button>
          </div>
          <button className="primary" disabled={busy || !backend}>
            <ShieldCheck size={17} aria-hidden="true" />{text.signIn}
          </button>
        </form>
      )}
      {signedIn && (
        <div className="admin-toolbar">
          <p>{snapshot ? <>
            <strong>{snapshot.account.username} · {text[snapshot.account.role]}</strong><br />
            {text.lastUpdated} {date.format(snapshot.updatedAt)}
          </> : (busy ? text.updating : '')}</p>
          <button className="outline" disabled={busy} type="button" onClick={() => setRefresh(n => n + 1)}>
            <RefreshCw size={16} aria-hidden="true" />{busy ? text.updating : text.refresh}
          </button>
          <button className="outline" type="button" disabled={busy} onClick={signOut}>
            <LockKeyhole size={16} aria-hidden="true" />{text.signOut}
          </button>
        </div>
      )}
      {error && (
        <div role="alert" className="admin-error">
          <p>{text[error]}</p>
          {staffCheckInfo?.userId && (
            <p><small>{text.staffHint} <code>{staffCheckInfo.userId}</code></small></p>
          )}
        </div>
      )}
      {snapshot && (
        <>
          {snapshot.account.role === 'admin' && <section className="panel admin-panel">
            <h3>{language === 'te' ? 'ప్రయాణికుల వివరాలు' : 'Passenger details'}</h3>
            {snapshot.passengerBookings?.length ? <div className="table-wrap">
              <table className="admin-table">
                <thead><tr><th scope="col">{language === 'te' ? 'పేరు' : 'Name'}</th><th scope="col">{language === 'te' ? 'వయస్సు' : 'Age'}</th><th scope="col">{text.route}</th><th scope="col">{text.reference}</th></tr></thead>
                <tbody>{snapshot.passengerBookings.flatMap(booking => booking.details.map((person, index) =>
                  <tr key={booking.reference + '-' + index}>
                    <td>{person.name}</td><td>{person.age}</td><td>{booking.from} → {booking.to}</td><td>{booking.reference}</td>
                  </tr>))}</tbody>
              </table>
            </div> : <p>{snapshot.passengerBookings == null ? text.unavailable : language === 'te' ? 'ప్రయాణికుల వివరాలు ఇంకా నమోదు కాలేదు.' : 'No passenger details have been recorded yet.'}</p>}
          </section>}
          {snapshot.localPasses && <p role="status">{language === 'te' ? 'పాసులు ఈ సర్వర్‌లో స్థానికంగా నిల్వ అవుతాయి.' : 'Passes are stored locally on this server.'}</p>}
          {signedIn && snapshot.account.role === 'admin' && <CitizenPasses routes={routes} language={language} passes={snapshot.citizenPasses}
            issue={async (action, body) => {
              const result = backend === 'supabase'
                ? await invokeEdgeJson('admin-api',action,{method:'POST',accessToken:sessionToken,body})
                : await nodeAdmin(action,{body});
              if (result.pass) setRefresh(n => n + 1);
              return result;
            }} />}
          {snapshot.onboard && <section><h2>Onboard pilot records</h2>
            {snapshot.onboard.totals.map(row => <p key={row.route}>{row.route} · Fare debits ₹{row.fares} · Cash recharge credits ₹{row.credits}</p>)}
            {snapshot.onboard.faults.map(row => <p key={row.id}>{date.format(row.time)} · {row.route} · {row.detail} fault</p>)}
            {!snapshot.onboard.totals.length && !snapshot.onboard.faults.length && <p>No synced records to display.</p>}
          </section>}
          <p role={snapshot.paymentDataUnavailable ? 'status' : undefined}>{snapshot.paymentDataUnavailable
            ? (language === 'te' ? 'Razorpay పరీక్ష చెల్లింపుల వివరాలు ప్రస్తుతం అందుబాటులో లేవు. మళ్లీ ప్రయత్నించడానికి రిఫ్రెష్ చేయండి.' : 'Razorpay test payment records are currently unavailable. Select Refresh to try again.')
            : snapshot.mode === 'supabase'
            ? text.supabaseNote
            : snapshot.mode === 'razorpay-live'
              ? text.liveNote
              : snapshot.mode === 'razorpay-test'
                ? permissions.payments ? text.testNote : text.boardingUnavailable
                : text.noLedger}
          </p>
          {snapshot.metrics && (
            <>
              <dl className="admin-metrics">
                {metricKeys.filter(key => snapshot.metrics[key] != null).map(key => (
                  <div key={key} className="panel">
                    <dt>{text[key]}</dt>
                    <dd>{key === 'capturedPaise' ? currency.format(snapshot.metrics[key] / 100) : snapshot.metrics[key]}</dd>
                  </div>
                ))}
              </dl>
              <section className="panel admin-panel">
                <div className="admin-table-heading">
                  <h3>{permissions.payments ? text.recent : text.recentBoarding}</h3>
                  {permissions.payments && (
                    <select aria-label={text.filter} value={filter} onChange={event => setFilter(event.target.value)}>
                      <option value="">{text.all}</option>
                      {paymentStates.map(state => <option key={state} value={state}>{text[state]}</option>)}
                    </select>
                  )}
                </div>
                {orders.length ? (
                  <div className="table-wrap">
                    <table className="admin-table">
                      <thead><tr>{columns.map(key => (
                        <th scope="col" key={key}>{text[key]}</th>
                      ))}</tr></thead>
                      <tbody>{orders.map(order => (
                        <tr key={order.reference}>
                          <td>{order.reference}</td>
                          <td>{routes.find(route => route.id === order.routeId)?.name ?? order.routeId ?? '—'}</td>
                          <td>{order.passengers ?? '—'}</td>
                          {permissions.payments && <>
                            <td>{currency.format(order.amountPaise / 100)}</td>
                            <td><span className={'admin-payment ' + order.payment}>{text[order.payment]}</span></td>
                          </>}
                          {permissions.boarding && <td>{order.boarding ? text[order.boarding] : '—'}</td>}
                          {permissions.boarding && canManage && (
                            <td>
                              {order.boarding === 'ready' ? (
                                <button
                                  type="button"
                                  className="outline admin-inline-btn"
                                  disabled={busy}
                                  onClick={() => markBoarded(order.reference)}
                                >
                                  {text.markBoarded}
                                </button>
                              ) : '—'}
                            </td>
                          )}
                          <td>{order.updatedAt ? date.format(order.updatedAt) : '—'}</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                ) : <p>{text.empty}</p>}
              </section>
            </>
          )}
          {permissions.fleet && (
            <section className="panel admin-panel">
              <h3>{canManage ? text.fleet : text.simulatedFleet}</h3>
              <div className="table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th scope="col">{text.vehicle}</th>
                      <th scope="col">{text.route}</th>
                      {canManage && <th scope="col">{text.driver}</th>}
                      <th scope="col">{text.passengers}</th>
                      <th scope="col">{text.seats}</th>
                      {canManage && <th scope="col">{text.status}</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {snapshot.fleet.map(bus => (
                      <tr key={bus.id}>
                        <td>{bus.vehicleNumber}</td>
                        <td>{routes.find(route => route.id === bus.routeId)?.name ?? bus.routeId ?? '—'}</td>
                        {canManage && <td>{bus.driverName ?? '—'}</td>}
                        <td>
                          {canManage ? <div className="admin-fleet-controls">
                            <button
                              type="button"
                              className="outline admin-inline-btn"
                              disabled={busy || bus.passengers <= 0}
                              aria-label="-1"
                              onClick={() => updateFleetBus(bus.id, { passengers: bus.passengers - 1 })}
                            >−</button>
                            <span>{bus.passengers}</span>
                            <button
                              type="button"
                              className="outline admin-inline-btn"
                              disabled={busy || bus.passengers >= bus.seatCapacity}
                              aria-label="+1"
                              onClick={() => updateFleetBus(bus.id, { passengers: bus.passengers + 1 })}
                            >+</button>
                          </div> : bus.passengers}
                        </td>
                        <td>{bus.seatCapacity}</td>
                        {canManage && <td>
                          <select
                            aria-label={`${bus.vehicleNumber} ${text.status}`}
                            value={bus.status ?? 'active'}
                            disabled={busy}
                            onChange={event => updateFleetBus(bus.id, { status: event.target.value })}
                          >
                            <option value="active">{text.active}</option>
                            <option value="maintenance">{text.maintenance}</option>
                            <option value="inactive">{text.inactive}</option>
                          </select>
                        </td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </main>
  );
}
