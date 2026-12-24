import { teluguPageSpeech } from './teluguPageSpeech.js';
import React, { lazy, Suspense, useState, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import {
  BusFront, Wallet, ArrowRight, Menu, MapPin, Route, Clock,
  MessageSquare, Info, Volume2, VolumeX
} from 'lucide-react';
import './style.css';
import './passenger.css';
import { PassengerDock, PassengerScreens, passengerPages } from './PassengerScreens.jsx';
const Onboard = lazy(() => import('./Onboard.jsx'));
const FareCheckout = lazy(() => import('./FareCheckout.jsx'));
const AdminDashboard = lazy(() => import('./AdminDashboard.jsx'));
const PassengerAssistant = lazy(() => import('./PassengerAssistant.jsx'));
import { testCheckoutFragment } from './razorpayCheckout.js';
import { checkoutCopy } from './checkoutCopy.js';
import { guide as bundledGuide } from '../server/guide-data.js';
import { translations } from './translations.js';

const LiveTracker = lazy(() => import('./LiveTracker.jsx'));
const RouteMap = lazy(() => import('./RouteMap.jsx'));

const staffPortal = ['/admin', '/admin/'].includes(location.pathname);
const initialLanguage = () => localStorage.getItem('smartbus_language') === 'te' ? 'te' : 'en';

/* ─── App ─── */
function App({ initialGuide }) {
  const [guide, setGuide] = useState(initialGuide);
  const [refreshedGuide, setRefreshedGuide] = useState(initialGuide);
  const [assistantLoaded, setAssistantLoaded] = useState(false);
  const [helpRequest, setHelpRequest] = useState(0);
  const { routes, stops: allStops, schedules: scheduleDetails, fleet: demoFleet } = guide;
  const totalStops = allStops.length;
  const totalRoutes = routes.length;
  const [page, setPage] = useState(() => staffPortal ? 'admin' : location.hash.startsWith(testCheckoutFragment) ? 'checkout' : checkoutLink ? 'scan' : 'home');
  useEffect(() => {
    if (initialGuide !== bundledGuide) return;
    const controller = new AbortController();
    import('./transitData.js').then(({loadTransitGuide}) => loadTransitGuide(controller.signal))
      .then(data => { if (!controller.signal.aborted) setRefreshedGuide(data); })
      .catch(() => { /* The bundled guide remains usable while offline. */ });
    return () => controller.abort();
  }, [initialGuide]);

  useEffect(() => {
    if ((!staffPortal && page !== 'home') || guide === refreshedGuide) return;
    setGuide(refreshedGuide);
    const stops = refreshedGuide.stops;
    setHeroFrom(value => stops.includes(value) ? value : stops[0]);
    setHeroTo(value => stops.includes(value) ? value : stops[1]);
  }, [page, guide, refreshedGuide]);

  const [language, setLanguage] = useState(initialLanguage);
  const [speechMessage, setSpeechMessage] = useState('');
  const [speechVoices, setSpeechVoices] = useState([]);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const pageAudio = useRef(null);
  const playbackId = useRef(0);
  const text = translations[language];

  const [heroFrom, setHeroFrom] = useState(allStops[0]);
  const [heroTo, setHeroTo] = useState(allStops[1]);
  const [routeSearch, setRouteSearch] = useState(null);
  const [checkoutTrip, setCheckoutTrip] = useState(() => {
    const routeId = new URLSearchParams(location.search).get("board");
    return routes.some(r => r.id === routeId) ? {routeId} : null;
  });
  const [mapRouteId, setMapRouteId] = useState('');
  const [mapStop, setMapStop] = useState(null);
  const visibleRoutes = routeSearch
    ? routes.filter(route => route.stops.includes(routeSearch.from) && route.stops.includes(routeSearch.to))
    : routes;
  const activeMapRouteId = visibleRoutes.find(route => route.id === mapRouteId)?.id ?? visibleRoutes[0]?.id;

  function selectMapRoute(routeId) {
    setMapRouteId(routeId);
    setMapStop(null);
  }

  function openRouteMap(routeId, stop = null) {
    selectMapRoute(routeId);
    if (stop) setMapStop({ name: stop, trip: routeSearch });
    document.getElementById('route-map-panel')?.scrollIntoView({ block: 'start' });
  }

  useEffect(() => {
    localStorage.setItem('smartbus_language', language);
    document.documentElement.lang = language;
  }, [language]);
  useEffect(() => {
    if (!('speechSynthesis' in window)) return undefined;
    const updateVoices = () => setSpeechVoices(window.speechSynthesis.getVoices());
    updateVoices();
    window.speechSynthesis.addEventListener('voiceschanged', updateVoices);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', updateVoices);
  }, []);

  const stopReading = () => {
    playbackId.current++;
    const audio = pageAudio.current;
    pageAudio.current = null;
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
    }
    if (window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
    setSpeechMessage('');
  };

  const [showCardServices, setShowCardServices] = useState(false);
  const navigate = p => {
    setShowCardServices(p === 'onboard' && page === 'passes');
    stopReading();
    setPage(p);
    window.scrollTo(0, 0);
  };

  const speakWithSynthesis = (speechText) => {
    const id = playbackId.current;
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) {
      setSpeechMessage(text.speechUnavailable);
      setIsSpeaking(false);
      return;
    }

    try {
      window.speechSynthesis.cancel();
      if (window.speechSynthesis.paused) window.speechSynthesis.resume();

      const voices = window.speechSynthesis.getVoices();
      const availableVoices = voices.length ? voices : speechVoices;
      const voice = availableVoices.find(candidate => (
        language === 'te' ? /^te/i : /^en[-_]in/i
      ).test(candidate.lang)) || availableVoices.find(candidate => (
        language === 'te' ? /^te/i : /^en/i
      ).test(candidate.lang));

      if (language === 'te' && !voice) {
        setSpeechMessage(text.teluguVoiceUnavailable);
        setIsSpeaking(false);
        return;
      }

      const utterance = new SpeechSynthesisUtterance(speechText);
      utterance.lang = language === 'te' ? 'te-IN' : 'en-IN';
      if (voice) utterance.voice = voice;
      utterance.rate = 0.95;

      utterance.onstart = () => {
        if (id !== playbackId.current) return;
        setIsSpeaking(true);
        setSpeechMessage(text.readingPage);
      };

      utterance.onend = () => {
        if (id !== playbackId.current) return;
        setIsSpeaking(false);
        setSpeechMessage('');
      };

      utterance.onerror = (err) => {
        if (id !== playbackId.current) return;
        console.warn('Speech error:', err);
        setIsSpeaking(false);
        setSpeechMessage(text.speechFailed);
      };

      window.speechSynthesis.speak(utterance);
    } catch {
      setIsSpeaking(false);
      setSpeechMessage(text.speechFailed);
    }
  };

  const readPageAloud = () => {
    if (isSpeaking) {
      stopReading();
      return;
    }

    const fareText = checkoutCopy[language];
    const summaries = {
      home: text.homePageSpeech,
      schedules: text.schedulePageSpeech,
      routes: text.routesPageSpeech,
      track: text.trackPageSpeech,
      status: text.statusPageSpeech,
      onboard: language === "te" ? "తదుపరి స్టాప్ వినడానికి ప్రకటన బటన్ నొక్కండి." : "Select the next stop and press Announce stop.",
      checkout: [fareText.review, fareText.pay, fareText.check, fareText.ticket].join('. '),
      admin: 'Admin dashboard. Sign in.',
    };
    if (passengerPages.includes(page)) {
      const content = document.querySelector('.ride-shell')?.innerText;
      if (content) speakWithSynthesis(content);
      return;
    }
    const speechText = language === 'te' ? teluguPageSpeech[page] : summaries[page] || text.homePageSpeech;

    const recording = page === 'home' ? 'gramasetu-home' : language === 'te' ? page : null;
    playSpeech(speechText, recording);
  };

  function playSpeech(speechText, recording) {
    stopReading();
    setIsSpeaking(true);
    if (!recording) {
      speakWithSynthesis(speechText);
      return;
    }
    const version = language === 'te' && !recording.startsWith('stops/') ? '?v=2' : '';
    const audio = new Audio(import.meta.env.BASE_URL + 'audio/' + language + '/' + recording + '.mp3' + version);
    pageAudio.current = audio;
    const fallback = () => {
      if (pageAudio.current !== audio) return;
      pageAudio.current = null;
      speakWithSynthesis(speechText);
    };
    audio.onended = () => { if (pageAudio.current === audio) stopReading(); };
    audio.onerror = fallback;
    audio.play().then(() => {
      if (pageAudio.current === audio) setSpeechMessage(text.readingPage);
    }, fallback);

  }

  const accessibilityTools = (id = 'language-select') => (
    <div className="accessibility-tools">
            <label className="sr-only" htmlFor={id}>{text.languageLabel}</label>
            <select
              id={id}
              className="language-select"
              aria-label={text.languageLabel}
              value={language}
              onChange={event => { stopReading(); setLanguage(event.target.value); }}
            >
              <option value="en">{text.languageEn}</option>
              <option value="te">{text.languageTe}</option>
            </select>
            <button
              type="button"
              className={`listen-button ${isSpeaking ? 'active' : ''}`}
              aria-label={isSpeaking ? (language === 'te' ? 'వాయిస్ ఆపండి' : 'Stop voice') : text.readAloud}
              title={isSpeaking ? (language === 'te' ? 'వాయిస్ ఆపండి' : 'Stop voice') : text.readAloud}
              onClick={readPageAloud}
            >
              {isSpeaking ? <VolumeX size={17} /> : <Volume2 size={17} />}
              <span>{isSpeaking ? (language === 'te' ? 'ఆపండి' : 'Stop') : text.listenLabel}</span>
            </button>
          </div>
  );

  const searchTrip = (destination = heroTo) => {
    if (heroFrom === destination || !allStops.includes(destination)) return;
    setHeroTo(destination);
    setRouteSearch({ from: heroFrom, to: destination });
    navigate('routes');
  };

  return (
    <>
      {/* ── HEADER ── */}
      <header className={staffPortal ? '' : 'passenger-header'}>
        <div className="header inner">
          <a className="brand" href="/" aria-label={text.navHome}>
            <img className="brandmark" src={import.meta.env.BASE_URL + "gramasetu-brand.webp"} width="52" height="52" alt="" />
            <span>{text.brandName}</span>
          </a>
          {staffPortal ? accessibilityTools() : <details className="passenger-options" key={page}>
            <summary aria-label={language === 'te' ? 'ఎంపికలు' : 'Options'}><Menu size={20}/></summary>
            <div className="passenger-options-panel">{accessibilityTools()}
              <button type="button" onClick={() => navigate('account')}>{language === 'te' ? 'ఖాతా' : 'Account'}</button>
            </div>
          </details>}

        </div>
      </header>
      {speechMessage && (
        <aside className={`speech-toast ${speechMessage === text.readingPage ? 'active' : 'info'}`} role="status">
          <span>🔊 {speechMessage}</span>
          <button type="button" onClick={stopReading} aria-label="Dismiss audio">✕</button>
        </aside>
      )}

      {/* ── HOME ── */}
      {!staffPortal && passengerPages.includes(page) && (
        <PassengerScreens key={page} preferences={accessibilityTools('account-language')} page={page} language={language} guide={guide} navigate={navigate}
          from={heroFrom} setFrom={setHeroFrom} search={searchTrip}
          book={routeId => { setCheckoutTrip(routeId ? { routeId } : null); navigate('checkout'); }}
          openRoute={(id, stop) => {
            setRouteSearch(null); selectMapRoute(id);
            if (stop) setMapStop({ name: stop, trip: null });
            navigate('routes');
          }}
          help={() => { setAssistantLoaded(true); setHelpRequest(value => value + 1); }} />
      )}

      {page === 'schedules' && (
        <main className="inner section">
          <div className="section-heading">
            <span className="kicker">{text.scheduleKicker}</span>
            <h2>{text.scheduleTitle}</h2>
            <p>{text.scheduleIntro}</p>
          </div>
          <div className="schedule-notice">
            <Info size={18} />
            <span>{text.scheduleNotice}</span>
          </div>
          <div className="schedule-grid">
            {scheduleDetails.map((schedule, index) => (
              <article className="panel schedule-card" key={schedule.from + schedule.to}>
                <div className="schedule-card-top">
                  <span className="route-id">ROUTE {String(index + 1).padStart(2, '0')}</span>
                  <span className="schedule-service">{language === 'te' ? schedule.serviceTe : schedule.service}</span>
                </div>
                <h3>{schedule.from}<ArrowRight size={17} />{schedule.to}</h3>
                {schedule.departures ? (
                  <>
                    <p className="schedule-label"><Clock size={15} /> {text.listedDepartures}</p>
                    <div className="departure-times">
                      {schedule.departures.map(time => <time key={time}>{time}</time>)}
                    </div>
                  </>
                ) : (
                  <p className="schedule-note">{schedule.note}</p>
                )}
                {schedule.return && <p className="schedule-note">{language === 'te' ? schedule.returnTe : schedule.return}</p>}
                {schedule.departures && schedule.note && <p className="schedule-note">{language === 'te' ? schedule.noteTe : schedule.note}</p>}
              </article>
            ))}
          </div>
        </main>
      )}

      {/* ── ROUTES ── */}
      {page === 'routes' && (
        <main className="inner section">
          <div className="section-heading">
            <span className="kicker">{text.routesKicker}</span>
            <h2>{text.routesTitle}</h2>
            <p>{totalRoutes} mandal routes covering {totalStops} stops across the Alluri Sitharama Raju district.</p>
          </div>
          {routeSearch && (
            <div className="schedule-notice">
              <span>{routeSearch.from} &#8594; {routeSearch.to}</span>
              <button type="button" className="outline" onClick={() => setRouteSearch(null)}>{text.showAllRoutes}</button>
            </div>
          )}
          {visibleRoutes.length === 0 && <p role="status">{text.noDirectRoute}</p>}
          {visibleRoutes.length > 0 && (
            <Suspense fallback={<p role="status">{text.mapLoading}</p>}>
              <RouteMap
                routes={visibleRoutes}
                routeId={activeMapRouteId}
                onSelect={selectMapRoute}
                selectedStop={mapStop?.trip === routeSearch ? mapStop.name : null}
                trip={routeSearch}
                stopCoords={guide.stopCoords}
                text={text}
              />
            </Suspense>
          )}
          <div className="route-grid">
            {visibleRoutes.map(r => (
              <div className="panel route-card route-card-selectable" key={r.id}>
                <div className="route-top">
                  <span className="route-id">{r.id}</span>
                  <BusFront color="#06b6d4" />
                </div>
                <h3>
                  <button type="button" className="route-card-map-button" aria-controls="route-map-panel"
                    aria-pressed={r.id === activeMapRouteId} onClick={() => openRouteMap(r.id)}>
                    {r.name}
                  </button>
                </h3>
                <p><MapPin size={17} /> {r.stops[0]} → {r.stops[r.stops.length - 1]}</p>
                <p><Clock size={17} /> {
                  r.frequency === 'Schedule not provided' ? text.scheduleUnavailable :
                    r.frequency === 'Paderu departures listed on Bus Timings page' ? text.paderuTimingNote :
                      r.frequency === 'Frequent services; exact times not provided' ? text.frequentNoExact : r.frequency
                }</p>
                {r.base != null && <p><Wallet size={17} /> {text.faresFrom} ₹{r.base}</p>}
                <p className="connectivity"><Route size={15} /> <em>{text.connectivity}: {r.connectivity}</em></p>
                <details>
                  <summary>{text.viewStops}</summary>
                  <ol>{r.stops.map(stop => (
                    <li key={stop}>
                      <button type="button" className="route-stop-button" aria-controls="route-map-panel"
                        onClick={() => openRouteMap(r.id, stop)}>
                        <MapPin size={15} aria-hidden="true" /> {stop}
                      </button>
                    </li>
                  ))}</ol>
                </details>
                {r.base != null && <button type="button" className="outline route-checkout" onClick={() => {
                  setCheckoutTrip({ routeId: r.id, ...routeSearch });
                  navigate('checkout');
                }}>
                  <Wallet size={16} aria-hidden="true" /> {checkoutCopy[language].title}
                </button>}
              </div>
            ))}
          </div>

          <div className="panel stops" style={{ marginTop: 25 }}>
            <h3>{text.allStops} ({totalStops})</h3>
            <div className="stop-list">
              {allStops.map((s, i) => (
                <span key={s}><span className="dot">{i + 1}</span>{s}</span>
              ))}
            </div>
          </div>
        </main>
      )}


      <Suspense fallback={<p className="inner section" role="status">{text.guideLoading}</p>}>
      {page === 'onboard' && <Onboard showCardServices={showCardServices} playSpeech={playSpeech} guide={guide} language={language} />}
      {page === 'checkout' && <FareCheckout stopCoords={guide.stopCoords} routes={routes} initialTrip={checkoutTrip} language={language} />}
      {page === 'admin' && <AdminDashboard routes={routes} language={language} />}
      </Suspense>

      {/* ── TRACK BUS ── */}
      {page === 'track' && <Suspense fallback={<p className="inner section" role="status">{text.mapLoading}</p>}>
        <LiveTracker routes={routes} fleet={demoFleet} stopCoords={guide.stopCoords} language={language} />
      </Suspense>}

      {/* ── STATUS ── */}
      {page === 'status' && (
        <main className="inner section">
          <div className="section-heading">
            <span className="kicker">{text.statusKicker}</span>
            <h2>{text.statusTitle}</h2>
            <p>{text.statusIntro}</p>
          </div>
          <div className="status-notice">
            <Info size={18} />
            <span>{text.statusNotice}</span>
          </div>
          <section className="status-group">
            <div className="status-group-heading">
              <h3>{text.busServiceStatus}</h3>
              <span className="demo-tag">{text.simulated}</span>
            </div>
            <div className="table-wrap panel status-table-wrap">
              <table className="status-table">
                <thead>
                  <tr><th>{text.vehicleNumber}</th><th>{text.route}</th><th>{text.driver}</th><th>{text.serviceStatus}</th><th>{text.capacity}</th><th>{text.traveling}</th><th>{text.emptySeats}</th></tr>
                </thead>
                <tbody>
                  {demoFleet.map(bus => (
                    <tr key={bus.id}>
                      <td>{bus.vehicleNumber}</td>
                      <td>{routes.find(route => route.id === bus.routeId)?.name ?? '—'}</td>
                      <td>{bus.driverName}</td>
                      <td><span className="status-simulated">{text.simulated}</span></td>
                      <td>{bus.seatCapacity}</td>
                      <td>{bus.passengers}</td>
                      <td>{Math.max(0, bus.seatCapacity - bus.passengers)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </main>
      )}

      {!staffPortal && (assistantLoaded ? <Suspense fallback={null}><PassengerAssistant language={language} initiallyOpen helpRequest={helpRequest} /></Suspense> :
        <div className="assistant-root"><button type="button" className="primary assistant-fab" aria-expanded={false} onClick={() => setAssistantLoaded(true)}>
          <MessageSquare size={18} aria-hidden="true" /><span>{language === 'te' ? 'సహాయకుడు' : 'Ask Gramasetu'}</span>
        </button></div>)}

      {!staffPortal && !['scan','planner'].includes(page) && <PassengerDock page={page} navigate={navigate} language={language} />}
      <footer>
        <div className="inner footer-inner">
          <div>
          <div className="brand footer-brand">
            <img className="brandmark" src={import.meta.env.BASE_URL + "gramasetu-brand.webp"} width="52" height="52" alt="" />
            <span>{text.brandName}</span>
          </div>
          <p>{text.walkUpFooter}</p>
          </div>
          {staffPortal ? <a href="/">{text.navHome}</a> :
            <nav className="footer-nav" aria-label={text.footerNavigation}>
              <button type="button" onClick={() => navigate('routes')}>{text.navRoutes}</button>
              <button type="button" onClick={() => navigate('schedules')}>{text.navSchedules}</button>
              <button type="button" onClick={() => navigate('track')}>{text.navTrack}</button>
            </nav>}
        </div>
        <div className="inner footer-copyright">© {new Date().getFullYear()} {text.brandName}</div>
      </footer>
    </>
  );
}

function CheckoutGuideLoader() {
  const [guide, setGuide] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const language = initialLanguage();
  const text = translations[language];

  useEffect(() => {
    const controller = new AbortController();
    import('./transitData.js').then(({loadTransitGuide}) => loadTransitGuide(controller.signal))
      .then(data => {
        if (!controller.signal.aborted) setGuide(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [attempt]);

  if (guide) return <App initialGuide={guide} />;
  return (
    <main className="inner section" lang={language}>
      <p role="status">{failed ? text.guideLoadFailed : text.guideLoading}</p>
      {failed && (
        <button className="primary" onClick={() => { setFailed(false); setAttempt(value => value + 1); }}>
          {text.guideRetry}
        </button>
      )}
    </main>
  );
}

const checkoutLink = !staffPortal && (new URLSearchParams(location.search).has('board') || location.hash.startsWith(testCheckoutFragment));
if (staffPortal) document.title = 'Gramasetu | Staff dashboard';
createRoot(document.getElementById('root')).render(checkoutLink ? <CheckoutGuideLoader /> : <App initialGuide={bundledGuide} />);
