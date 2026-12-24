import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, BusFront, Check, ChevronRight, Clock, CreditCard, Headphones, House, LocateFixed, MapPin, Maximize2, Minimize2, Navigation, Route, ScanLine, Search, Settings2, Ticket, UserRound, X } from 'lucide-react';
import { STOP_COORDS } from './stopCoords.js';
import { journal } from './boarding.js';
import { translations } from './translations.js';
import { teluguStops } from './teluguStops.js';

const HomeMap = lazy(() => import('./PassengerMap.jsx'));
export const passengerPages = ['home', 'planner', 'tickets', 'scan', 'passes', 'account'];
const tabs = [
  ['home', House, 'Home', 'హోమ్'], ['tickets', Ticket, 'Tickets', 'టికెట్లు'],
  ['scan', ScanLine, 'Bus QR', 'బస్ QR'], ['passes', CreditCard, 'Passes', 'పాసులు'],
  ['account', UserRound, 'Account', 'ఖాతా'],
];

export function PassengerDock({ page, navigate, language }) {
  return <nav className="ride-dock" aria-label={language === 'te' ? 'ప్రయాణికుల మెనూ' : 'Passenger navigation'}>
    {tabs.map(([id, Icon, en, te]) => <button key={id} type="button" className={id === 'scan' ? 'dock-scan' : ''}
      aria-current={page === id ? 'page' : undefined} onClick={() => navigate(id)}>
      <Icon size={21} /><span>{language === 'te' ? te : en}</span></button>)}
  </nav>;
}

function BusScanner({ routes, fleet = [], book, t, back }) {
  const video = useRef(null);
  const [active, setActive] = useState(false);
  const [message, setMessage] = useState('');
  const [routeId, setRouteId] = useState('');
  const [result, setResult] = useState(() => new URLSearchParams(location.search));
  const route = routes.find(r => r.id === result.get('board'));
  const bus = fleet.find(b => String(b.id) === result.get('bus') && (!b.routeId || b.routeId === route?.id));
  const stopName = name => t(name, teluguStops[name] || name);
  useEffect(() => {
    if (result.has('board') && location.search) {
      const url = new URL(location.href);
      url.searchParams.delete('board');
      url.searchParams.delete('bus');
      history.replaceState(history.state, '', url);
    }
  }, [result]);
  useEffect(() => {
    if (!active) return;
    let cancelled = false, stream, timer;
    async function start() {
      try {
        const detector = new BarcodeDetector({ formats: ['qr_code'] });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (cancelled) { stream.getTracks().forEach(track => track.stop()); return; }
        video.current.srcObject = stream;
        await video.current.play();
        async function read() {
          if (cancelled) return;
          try {
            const codes = await detector.detect(video.current);
            for (const code of codes) {
              const url = new URL(code.rawValue);
              const id = url?.searchParams.get('board');
              if (!cancelled && url?.origin === location.origin && routes.some(r => r.id === id)) {
                setActive(false);
                setResult(url.searchParams);
                return;
              }
            }
          } catch { /* Wait for the next camera frame. */ }
          if (!cancelled) timer = setTimeout(read, 300);
        }
        read();
      } catch {
        if (!cancelled) { setMessage('camera'); setActive(false); }
      }
    }
    start();
    return () => { cancelled = true; clearTimeout(timer); stream?.getTracks().forEach(track => track.stop()); };
  }, [active, routes]);
  if (route) return <section className="ride-card scan-sheet bus-result">
    <button className="bus-back" onClick={() => { setResult(new URLSearchParams()); setMessage(''); }}>
      <ArrowLeft size={18}/>{t('Back to scanner','స్కానర్‌కు తిరిగి వెళ్లండి')}</button>
    <h2><span className="scan-symbol"><BusFront/></span>{t('Bus number','బస్సు నంబర్')} · {bus?.vehicleNumber || t('Unavailable','అందుబాటులో లేదు')}</h2>
    <strong>{t('Route','రూట్')} {route.id}</strong>
    {route.stops.length > 0 ? <>
      <h3>{stopName(route.stops[0])} → {stopName(route.stops.at(-1))}</h3>
      <b>{t('Stops in travel order','ప్రయాణ క్రమంలో స్టాప్‌లు')} ({route.stops.length})</b>
      <ol>{route.stops.map((stop,i) => <li key={i}>{stopName(stop)}</li>)}</ol>
      <button className="ride-action" onClick={() => book(route.id)}>{t('Book bus ticket','బస్సు టికెట్ బుక్ చేయండి')} »</button>
    </> : <p>{t('Stops unavailable','స్టాప్‌లు అందుబాటులో లేవు')}</p>}
  </section>;
  return <><div className="ride-camera"><video ref={video} playsInline muted /><div className="scan-frame" aria-hidden="true"/>
    <div className="scan-tools"><button aria-label={t('Back','వెనక్కి')} onClick={back}><ArrowLeft/></button>
    {'BarcodeDetector' in window && !active ? <button onClick={() => setActive(true)}><ScanLine size={17}/>{t('Open camera','కెమెరా తెరవండి')}</button> :
    <button onClick={() => document.getElementById('boarding-code')?.focus()}><ScanLine size={17}/>{t('Enter route','రూట్ నమోదు')}</button>}</div></div>
    <div className="ride-card scan-sheet"><h2><span className="scan-symbol"><ScanLine/></span>{t('Scan for bus number, route and stops','బస్సు నంబర్, రూట్, స్టాప్‌ల కోసం స్కాన్ చేయండి')}</h2>
    {result.has('board') && <p role="alert">{t('Unknown route. Try another code.','రూట్ కనుగొనబడలేదు.')}</p>}
    {message && <p role="status">{t('Camera unavailable. Choose your route below.','కెమెరా అందుబాటులో లేదు. రూట్ ఎంచుకోండి.')}</p>}
    <label>{t('Bus route ID','బస్సు రూట్ ఐడీ')}<input id="boarding-code" list="boarding-routes" autoComplete="off" value={routeId} placeholder={routes[0]?.id} onChange={e => setRouteId(e.target.value.toUpperCase())}/></label>
    <datalist id="boarding-routes">{routes.map(r => <option value={r.id} key={r.id}>{r.name}</option>)}</datalist>
    <button className="ride-action" disabled={!routes.some(r => r.id === routeId)} onClick={() => setResult(new URLSearchParams({board:routeId}))}>{t('View route and stops','రూట్, స్టాప్‌లు చూడండి')} »</button></div></>;
}

function RidePlanner({ stops, routes, from, setFrom, search, openRoute, t }) {
  const [query,setQuery] = useState('');
  const [tab,setTab] = useState('plan');
  const needle = query.trim().toLowerCase();
  const choices = tab === 'bus' ? routes.filter(r => (r.id+' '+r.name).toLowerCase().includes(needle)) :
    stops.filter(s => s !== from && s.toLowerCase().includes(needle));
  return <>
    <div className="planner-fields">
      <label><i><Navigation size={16}/></i><span><select aria-label={t('Starting stop','ప్రారంభ స్టాప్')} value={from} onChange={e => setFrom(e.target.value)}>{stops.map(s => <option key={s}>{s}</option>)}</select><small>{t('Starting stop','ప్రారంభ స్టాప్')}</small></span></label>
      <label><i><Search size={16}/></i><input aria-label={t('Search destination','గమ్యం వెతకండి')} placeholder={tab === 'bus' ? t('Search bus number','బస్సు నంబర్') : t('Where to?','ఎక్కడికి?')} value={query} onChange={e => setQuery(e.target.value)}/>
      {query && <button onClick={() => setQuery('')} aria-label={t('Clear','తొలగించు')}><X size={14}/></button>}</label>
    </div>
    <div className="planner-filters">{[['plan',MapPin,t('Plan','ప్రణాళిక')],['bus',BusFront,t('Bus No.','బస్ నం.')],['stops',Route,t('Bus stops','స్టాపులు')]].map(([id,Icon,label]) => <button key={id} aria-pressed={id===tab} onClick={() => setTab(id)}><Icon size={15}/>{label}</button>)}</div>
    <div className="planner-results">{choices.map(item => {
      const bus = tab === 'bus';
      const serving = bus ? item : routes.find(r => r.stops.includes(item));
      return <button key={bus ? item.id : item} onClick={() => bus ? openRoute(item.id) : tab === 'stops' && serving ? openRoute(serving.id,item) : search(item)}>
        <i><BusFront size={16}/></i><span><strong>{bus ? item.name : item}</strong><small>{serving?.id} · {bus ? item.stops[0] : serving?.name}</small></span><ChevronRight size={17}/></button>;
    })}{!choices.length && <p>{t('No matching stops or routes','సరిపోలే స్టాపులు లేదా రూట్లు లేవు')}</p>}</div>
  </>;
}

export function PassengerScreens({ preferences, page, language, guide, navigate, from, setFrom, search, book, openRoute, help }) {
  const t = (en, te) => language === 'te' ? te : en;
  const { routes, stops } = guide;
  const text = translations[language];
  const coords = useMemo(() => ({ ...STOP_COORDS, ...guide.stopCoords }), [guide.stopCoords]);
  const [expanded,setExpanded] = useState(false);
  const [showStops,setShowStops] = useState(true);
  const [userPosition,setUserPosition] = useState(null);
  const [locationFailed,setLocationFailed] = useState(false);
  const [showBooking,setShowBooking] = useState(true);
  const locate = () => {
    if (!navigator.geolocation) return setLocationFailed(true);
    navigator.geolocation.getCurrentPosition(pos => {
      setUserPosition([pos.coords.latitude,pos.coords.longitude]); setLocationFailed(false);
    }, () => setLocationFailed(true), {timeout:10000});
  };
  const title = { planner: t('Plan your ride','మీ ప్రయాణాన్ని ప్లాన్ చేయండి'), tickets: t('Past tickets','గత టికెట్లు'),
    scan: t('Scan bus QR','బస్ QR స్కాన్ చేయండి'), passes: t('Explore bus passes','బస్ పాసులు'), account: t('Account','ఖాతా') };
  const shortcuts = [['routes',BusFront,text.navRoutes],['track',Navigation,text.navTrack],['schedules',Clock,text.navSchedules],['passes',CreditCard,t('Passes','పాసులు')]];
  const row = (Icon, label, act, note) => <button className="ride-row" key={label} onClick={act}><i><Icon size={20}/></i>
    <span><strong>{label}</strong>{note && <small>{note}</small>}</span><ChevronRight size={17}/></button>;
  let rides = [];
  if (page === 'tickets') {
    try {
      rides = [...journal().events.filter(e => e.type === 'ride'), ...JSON.parse(sessionStorage.getItem('gramasetu-recent-tickets') || '[]')]
        .sort((a,b) => new Date(b.time) - new Date(a.time));
    } catch { /* Empty device history. */ }
  }
  return <main className={'ride-shell ride-' + page + (expanded ? ' map-expanded' : '')}>
    {!['home','scan'].includes(page) && <div className="ride-title">
      {['account','planner'].includes(page) && <button aria-label={text.navHome} onClick={() => navigate('home')}><ArrowLeft size={19}/></button>}
      {page !== 'account' && <h1>{title[page]}</h1>}{page === 'passes' && <button onClick={help} aria-label={t('Help','సహాయం')}><Headphones size={18}/></button>}</div>}
    {page === 'home' && <>
      <section className="ride-map-panel"><Suspense fallback={<div className="ride-map"/>}><HomeMap routes={routes} coords={coords} text={text} openRoute={openRoute} showStops={showStops} userPosition={userPosition}/></Suspense>
        <button className="expand-map" aria-label={expanded ? t('Collapse map','మ్యాప్ కుదించండి') : t('Expand map','మ్యాప్ విస్తరించండి')} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? <Minimize2/> : <Maximize2/>}</button>
        {expanded && <><button className="stops-switch" aria-pressed={showStops} onClick={() => setShowStops(!showStops)}>{t('Stops','స్టాపులు')}<i/></button>
          <button className="locate-map" aria-label={text.yourLocation} onClick={locate}><LocateFixed/></button></>}
      </section>
      <div className="ride-content"><div className="ride-main-col"><section className="search-sheet">
        <p><MapPin size={16}/> <strong>{routes[0]?.stops[0] ?? text.brandName}</strong></p>
        <p><BusFront size={16}/> {routes.length} {t('bus routes in the guide','బస్సు రూట్లు')}</p>
        {locationFailed && <small role="status">{t('Location unavailable','స్థానం అందుబాటులో లేదు')}</small>}
        <button className="ride-search" onClick={() => navigate('planner')}>
        {t('Where are you going?','ఎక్కడికి వెళ్తున్నారు?')}<Search size={22}/></button>
        </section><div className="ride-shortcuts">{shortcuts.map(([id,Icon,label]) => <button key={id} onClick={() => navigate(id)}>{id === 'routes' ? <img src="/passenger/bus.webp" alt=""/> : <i><Icon/></i>}{label}</button>)}</div>
        {showBooking && <div className="booking-strip"><Ticket/><span>{t('Plan and book your ride','మీ ప్రయాణాన్ని బుక్ చేయండి')}</span><button onClick={() => book()}>{t('Book','బుక్')}</button><button aria-label={t('Dismiss','మూసివేయి')} onClick={() => setShowBooking(false)}><X size={17}/></button></div>}
        <button className="ride-ticket-banner" onClick={() => book()}><span><strong>{t('Bus ticket','బస్ టికెట్')}</strong><small>{t('Quick fare checkout','త్వరిత చెల్లింపు')} <ArrowRight size={16}/></small></span>
          <div className="ticket-phone"><img src="/passenger/bus.webp" alt=""/><b>{text.brandName}</b><small>{t('Get ticket','టికెట్ పొందండి')}</small></div></button></div>
        <section className="ride-card route-list"><h2>{text.navRoutes}</h2>{routes.slice(0,3).map(r => row(BusFront,r.name,() => openRoute(r.id),r.id))}</section>
      </div></>}
    {page === 'planner' && <RidePlanner stops={stops} routes={routes} from={from} setFrom={setFrom} search={search} openRoute={openRoute} t={t}/>}
    {page === 'passes' && <div className="ride-card ride-pass"><img className="pass-hero" src="/passenger/pass-header.webp" alt=""/><h2>{t('Bus pass','బస్ పాస్')}</h2>
      <p>{t('Travel with a Gramasetu pilot card.','గ్రామసేతు పైలట్ కార్డుతో ప్రయాణించండి.')}</p>
      <h3>{t('Available pass','అందుబాటులో ఉన్న పాస్')}</h3><div className="pass-choice"><CreditCard/><span><strong>{t('Pilot day pass','పైలట్ రోజు పాస్')}</strong><small>{t('One passenger · 24 hours','ఒక ప్రయాణికుడు · 24 గంటలు')}</small></span><Check size={18}/></div>
      <button className="ride-action" onClick={() => navigate('onboard')}><CreditCard size={16}/>{t('Open card services','కార్డు సేవలు తెరవండి')}</button></div>}
    {page === 'tickets' && <section className="tickets-list">
      {rides.length ? rides.map(r => <article className="ticket-stub" key={r.id}><div><img src="/passenger/bus.webp" alt=""/><span><small><BusFront size={13}/> {t('Bus','బస్సు')}</small><strong>{r.from || r.route}</strong>{r.to && <strong>↘ {r.to}</strong>}</span><b>₹{r.amount}</b></div><aside><time>{new Date(r.time).toLocaleString(language === 'te' ? 'te-IN':'en-IN')}</time><small>{r.mode === 'razorpay-live' ? t('Paid','చెల్లించారు') : t('Pilot / test','పైలట్ / టెస్ట్')}</small></aside></article>) :
      <p>{t('Your tickets appear here after checkout or an onboard ride.','టికెట్ జారీ అయిన తర్వాత ఇక్కడ కనిపిస్తుంది.')}</p>}
      <button className="ride-action" onClick={() => book()}>{t('Book a ticket','టికెట్ బుక్ చేయండి')}</button></section>}
    {page === 'scan' && <BusScanner routes={routes} fleet={guide.fleet} book={book} t={t} back={() => navigate('home')}/>}
    {page === 'account' && <><div className="ride-profile"><i><UserRound/></i><h2>{t('Passenger','ప్రయాణికుడు')}</h2></div><div className="ride-card">
      {row(Ticket,title.tickets,() => navigate('tickets'))}{row(CreditCard,title.passes,() => navigate('passes'))}
      {row(Route,text.navRoutes,() => openRoute(''))}
      {row(Ticket,t('Pay fare','ఛార్జీ చెల్లించండి'),() => book())}
      {row(BusFront,t('Onboard','బస్సులో'),() => navigate('onboard'))}
      {row(Clock,text.navSchedules,() => navigate('schedules'))}
      {row(Navigation,text.navTrack,() => navigate('track'))}
      {row(BusFront,text.navStatus,() => navigate('status'))}
      </div><div className="ride-card"><details className="account-prefs"><summary><Settings2 size={19}/>{t('Preferences','ప్రాధాన్యతలు')}</summary>{preferences}</details>
      {row(Headphones,t('Help and support','సహాయం'),help)}<a className="ride-row" href="/admin"><i><UserRound size={19}/></i><span>{t('Staff sign-in','సిబ్బంది ప్రవేశం')}</span><ChevronRight size={17}/></a></div></>}
  </main>;
}
