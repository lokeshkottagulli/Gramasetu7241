import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { translations } from './translations.js';
import { regionalZoom } from './regionalMap.js';
import TransitMap, { TransitMarker, toLngLat, useTransitMap } from './TransitMap.jsx';

/* ───────────────────────────────────────────────────────────────
   GEO-COORDINATES FOR ASR DISTRICT STOPS
   Real approximate lat/lng for each stop in the mandal routes.
   ─────────────────────────────────────────────────────────────── */
import { STOP_COORDS } from './stopCoords.js';

/* ─── Distance helper (Haversine km) ─── */
function calcDistanceKm(a, b) {
  if (!a || !b) return 0;
  const R = 6371;
  const dLat = (b[0] - a[0]) * Math.PI / 180;
  const dLon = (b[1] - a[1]) * Math.PI / 180;
  const s = Math.sin(dLat / 2) ** 2 +
    Math.cos(a[0] * Math.PI / 180) * Math.cos(b[0] * Math.PI / 180) *
    Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

const regionalBounds = [[13, 75], [25.5, 87]];
const locationZoom = 15;

function isCentered(map, [longitude, latitude]) {
  const { lng, lat } = map.getCenter();
  return Math.abs(lng - longitude) < 0.000001 && Math.abs(lat - latitude) < 0.000001;
}

/* ─── Component to re-center when user location changes ─── */
function PanToUser({ position, following, centerInitially, onFollowChange }) {
  const initialFocus = useRef(false);
  const wasFollowing = useRef(false);
  const map = useTransitMap();

  useEffect(() => {
    const stopFollowing = () => {
      initialFocus.current = true;
      if (following) onFollowChange(false);
    };
    map.on('dragstart', stopFollowing);
    return () => map.off('dragstart', stopFollowing);
  }, [following, map, onFollowChange]);

  useEffect(() => {
    if (!following || !position) return;
    const center = toLngLat(position);
    const recenter = () => {
      if (!isCentered(map, center)) map.jumpTo({ center });
    };
    map.on('zoomend', recenter);
    return () => map.off('zoomend', recenter);
  }, [following, map, position]);

  useEffect(() => {
    if (!following) wasFollowing.current = false;
    if (!position) return;

    const center = toLngLat(position);
    if (following) {
      const zoom = wasFollowing.current ? map.getZoom() : Math.max(map.getZoom(), locationZoom);
      wasFollowing.current = true;
      initialFocus.current = true;
      if (map.getZoom() !== zoom || !isCentered(map, center)) {
        map.jumpTo({ center, zoom });
      }
    } else if (centerInitially && !initialFocus.current) {
      initialFocus.current = true;
      map.jumpTo({ center });
    }
  }, [position, following, centerInitially, map]);
  return null;
}

/* ═══════════════════════════════════════════════════════════════
   LIVE TRACKER COMPONENT
   ═══════════════════════════════════════════════════════════════ */
export default function LiveTracker({ routes, fleet, stopCoords, language = 'en' }) {
  const coords = useMemo(
    () => (stopCoords ? { ...STOP_COORDS, ...stopCoords } : STOP_COORDS),
    [stopCoords],
  );
  const text = translations[language];
  const [trackRoute, setTrackRoute] = useState(routes[0].id);
  const [userPos, setUserPos] = useState(null);
  const [gpsError, setGpsError] = useState('');
  const [locationRequest, setLocationRequest] = useState(0);
  const [followUser, setFollowUser] = useState(false);
  const [camera, setCamera] = useState({ view: 'region', initial: true });
  const [mapZoom, setMapZoom] = useState(regionalZoom);
  const [basemapReady, setBasemapReady] = useState(false);
  const [buses, setBuses] = useState([]);
  const [simSpeed, setSimSpeed] = useState(3); // 1 = Real-time 35km/h, 3 = Calm cruise (Default), 8 = Fast preview, 0 = Pause
  const animFrame = useRef(null);
  const simSpeedRef = useRef(simSpeed);

  useEffect(() => {
    simSpeedRef.current = simSpeed;
  }, [simSpeed]);

  const route = useMemo(() => routes.find(r => r.id === trackRoute) || routes[0], [trackRoute, routes]);

  /* Get the coordinate path for the selected route */
  const routeCoords = useMemo(() => {
    return route.stops
      .map(s => coords[s])
      .filter(Boolean);
  }, [coords, route]);

  const stopMarkers = useMemo(() => {
    return route.stops
      .map(name => ({ name, pos: coords[name] }))
      .filter(m => m.pos);
  }, [coords, route]);

  /* Build physical segment road lengths in kilometers */
  const routeSegments = useMemo(() => {
    if (routeCoords.length < 2) return { totalKm: 1, segments: [] };
    let cum = 0;
    const segments = [];
    for (let i = 0; i < routeCoords.length - 1; i++) {
      const len = calcDistanceKm(routeCoords[i], routeCoords[i + 1]);
      segments.push({
        from: routeCoords[i],
        to: routeCoords[i + 1],
        startKm: cum,
        lenKm: len,
        endKm: cum + len,
        fromStop: route.stops[i] || '',
        toStop: route.stops[i + 1] || '',
      });
      cum += len;
    }
    return { totalKm: Math.max(cum, 1), segments };
  }, [routeCoords, route.stops]);

  /* Interpolate position along the physical route at exact kilometer */
  const getPositionAtKm = useCallback((distKm, segments, totalKm) => {
    if (!segments || segments.length === 0) return routeCoords[0] || [18.0, 82.5];
    const clamped = Math.max(0, Math.min(distKm, totalKm));
    for (const seg of segments) {
      if (clamped >= seg.startKm && clamped <= seg.endKm) {
        const t = seg.lenKm > 0 ? (clamped - seg.startKm) / seg.lenKm : 0;
        return [
          seg.from[0] + (seg.to[0] - seg.from[0]) * t,
          seg.from[1] + (seg.to[1] - seg.from[1]) * t,
        ];
      }
    }
    return segments[segments.length - 1].to;
  }, [routeCoords]);

  /* ── Live GPS tracking (Passenger's real location) ── */
  useEffect(() => {
    if (!window.isSecureContext) {
      setGpsError(text.gpsSecureContext);
      return;
    }
    if (!navigator.geolocation) {
      setGpsError(text.gpsUnsupported);
      return;
    }

    let active = true;
    const watchId = navigator.geolocation.watchPosition(
      pos => {
        if (!active) return;
        setUserPos([pos.coords.latitude, pos.coords.longitude]);
        setGpsError('');
      },
      err => {
        if (!active) return;
        switch (err.code) {
          case 1: setGpsError(text.gpsDenied); break;
          case 2: setGpsError(text.gpsPositionUnavailable); break;
          case 3: setGpsError(text.gpsTimeout); break;
          default: setGpsError(text.gpsUnknown);
        }
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 }
    );

    return () => {
      active = false;
      navigator.geolocation.clearWatch(watchId);
    };
  }, [text, locationRequest]);

  /* ── Realistic Bus Movement Simulation ── */
  useEffect(() => {
    if (routeCoords.length < 2 || routeSegments.segments.length === 0) return;

    const totalKm = routeSegments.totalKm;
    const originStop = route.stops[0];
    const termStop = route.stops[route.stops.length - 1];

    /* Spawn 2 buses:
       Bus A: starts at 15% of the route, moving outbound towards destination
       Bus B: starts at 75% of the route, moving inbound towards origin
    */
    const busList = [
      {
        ...fleet[0],
        id: route.id + '-A',
        label: route.id + ' Bus A',
        distKm: totalKm * 0.15,
        dir: 1, // 1 = forward, -1 = return
        baseSpeedKmh: 36, // realistic 36 km/h bus speed
        speedKmh: 36,
        dwellTimer: 0,
        position: getPositionAtKm(totalKm * 0.15, routeSegments.segments, totalKm),
        nearStop: originStop,
        nextStop: route.stops[1] || termStop,
        directionText: `Toward ${termStop}`,
        statusText: 'Moving',
      },
      {
        ...fleet[1],
        id: route.id + '-B',
        label: route.id + ' Bus B',
        distKm: totalKm * 0.75,
        dir: -1,
        baseSpeedKmh: 38,
        speedKmh: 38,
        dwellTimer: 0,
        position: getPositionAtKm(totalKm * 0.75, routeSegments.segments, totalKm),
        nearStop: termStop,
        nextStop: originStop,
        directionText: `Toward ${originStop}`,
        statusText: 'Moving',
      },
    ];

    let lastTime = performance.now();
    let lastRenderTime = 0;

    function animate(now) {
      const dt = Math.min((now - lastTime) / 1000, 0.1); // clamped delta time in seconds
      lastTime = now;

      const currentSimSpeed = simSpeedRef.current;

      busList.forEach(bus => {
        if (currentSimSpeed === 0) {
          // Paused
          bus.speedKmh = 0;
          bus.statusText = 'Paused';
          return;
        }

        // Handle temporary dwell at terminus
        if (bus.dwellTimer > 0) {
          bus.dwellTimer -= dt * currentSimSpeed;
          bus.speedKmh = 0;
          bus.statusText = 'At terminus (turnaround)';
          return;
        }

        // Effective speed in km per second (36 km/h = 0.010 km/s)
        const effectiveSpeedKmh = bus.baseSpeedKmh * currentSimSpeed;
        bus.speedKmh = Math.round(effectiveSpeedKmh);
        bus.statusText = `${bus.speedKmh} km/h`;

        const speedKmPerSec = effectiveSpeedKmh / 3600;
        bus.distKm += speedKmPerSec * dt * bus.dir;

        // Turnaround at terminus with brief pause
        if (bus.distKm >= totalKm) {
          bus.distKm = totalKm;
          bus.dir = -1;
          bus.dwellTimer = 4; // brief turnaround pause
          bus.directionText = `Toward ${originStop}`;
        } else if (bus.distKm <= 0) {
          bus.distKm = 0;
          bus.dir = 1;
          bus.dwellTimer = 4;
          bus.directionText = `Toward ${termStop}`;
        }

        // Update exact coordinates
        bus.position = getPositionAtKm(bus.distKm, routeSegments.segments, totalKm);

        // Find nearest stop and next stop
        let minDist = Infinity;
        let nearest = route.stops[0];
        let nearestIdx = 0;

        stopMarkers.forEach((s, idx) => {
          const d = Math.hypot(s.pos[0] - bus.position[0], s.pos[1] - bus.position[1]);
          if (d < minDist) {
            minDist = d;
            nearest = s.name;
            nearestIdx = idx;
          }
        });
        bus.nearStop = nearest;

        // Next stop calculation
        const nextIdx = bus.dir === 1 ? Math.min(nearestIdx + 1, route.stops.length - 1) : Math.max(nearestIdx - 1, 0);
        bus.nextStop = route.stops[nextIdx] || (bus.dir === 1 ? termStop : originStop);
      });

      // Throttle React state re-renders to ~20-30 fps for smooth rendering without high CPU usage
      if (now - lastRenderTime >= 40) {
        setBuses(busList.map(b => ({ ...b })));
        lastRenderTime = now;
      }

      animFrame.current = requestAnimationFrame(animate);
    }

    animFrame.current = requestAnimationFrame(animate);

    return () => {
      if (animFrame.current) cancelAnimationFrame(animFrame.current);
    };
  }, [trackRoute, routeCoords, routeSegments, stopMarkers, route.id, route.stops, getPositionAtKm, fleet]);

  /* ── ETA helper (calculated at realistic 35 km/h bus speed) ── */
  const etaMin = useCallback((km) => {
    if (km == null) return '—';
    const mins = Math.round((km / 35) * 60);
    if (mins < 1) return '< 1 min';
    if (mins >= 120) return `${Math.floor(mins / 60)}h ${mins % 60}m`;
    return `${mins} min`;
  }, []);

  const viewport = useMemo(() => ({
    bounds: camera.view === 'region' ? regionalBounds : routeCoords, padding: 32, maxZoom: 13,
  }), [camera, routeCoords]);
  const showRegionalStop = camera.view === 'region' && mapZoom <= regionalZoom;
  const mapLines = useMemo(() => showRegionalStop ? [] : [{ positions: routeCoords, outline: '#315c6b' }],
    [routeCoords, showRegionalStop]);
  const firstStop = stopMarkers[0];
  const findingLocation = followUser && !userPos && !gpsError;

  const showMapView = useCallback(view => {
    setFollowUser(false);
    setCamera({ view });
  }, []);
  const focusRoute = useCallback(() => showMapView('route'), [showMapView]);

  function toggleLocationFollow() {
    if (followUser && (userPos || !gpsError)) {
      setFollowUser(false);
      return;
    }
    if (!userPos && gpsError) {
      setGpsError('');
      setLocationRequest(previous => previous + 1);
    }
    setFollowUser(true);
  }

  return (
    <main className="inner section">
      <div className="section-heading">
        <span className="kicker">{text.trackKicker}</span>
        <h2>{text.trackTitle}</h2>
        <p>{text.trackIntro}</p>
      </div>

      {/* Controls */}
      <div className="tracker-controls panel">
        <div className="tracker-row">
          <div className="tracker-field">
            <label>{text.selectTrackRoute}</label>
            <select value={trackRoute} onChange={e => {
              setTrackRoute(e.target.value);
              showMapView('route');
            }}>
              {routes.map(r => (
                <option key={r.id} value={r.id}>
                  {r.id} — {r.name}
                </option>
              ))}
            </select>
          </div>

          <div className="tracker-field" style={{ maxWidth: '300px' }}>
            <label>{text.simulationSpeed}</label>
            <div className="speed-buttons">
              <button
                type="button"
                className={simSpeed === 1 ? 'active' : ''}
                onClick={() => setSimSpeed(1)}
                title={text.normalSpeedHint}
              >
                {text.normalSpeed}
              </button>
              <button
                type="button"
                className={simSpeed === 3 ? 'active' : ''}
                onClick={() => setSimSpeed(3)}
                title={text.calmSpeedHint}
              >
                {text.calmSpeed}
              </button>
              <button
                type="button"
                className={simSpeed === 8 ? 'active' : ''}
                onClick={() => setSimSpeed(8)}
                title={text.fastSpeedHint}
              >
                {text.fastSpeed}
              </button>
              <button
                type="button"
                className={simSpeed === 0 ? 'active' : ''}
                onClick={() => setSimSpeed(0)}
                title={text.pause}
                aria-label={text.pause}
              >
                ⏸
              </button>
            </div>
          </div>

        </div>
      </div>

      {/* Map */}
      <div className="tracker-map-wrap panel">
        <div className="tracker-map-actions">
          <button type="button" className={camera.view === 'region' && !followUser ? 'primary' : 'outline'}
            aria-pressed={camera.view === 'region' && !followUser}
            onClick={() => showMapView('region')}>{text.regionalMapView}</button>
          <button type="button" className={camera.view === 'route' && !followUser ? 'primary' : 'outline'}
            aria-pressed={camera.view === 'route' && !followUser}
            onClick={focusRoute}>{text.routeMapView}</button>
          <button type="button" className={followUser && !gpsError ? 'primary' : 'outline'}
            aria-pressed={followUser && !gpsError} onClick={toggleLocationFollow}>
            📍 {findingLocation ? text.findingLocation : followUser && userPos ? text.followingMe : text.centerOnMe}
          </button>
        </div>
        {gpsError && <p className="gps-error" role="status">⚠️ {gpsError}</p>}
        <TransitMap className="tracker-map" label={text.trackingMap} viewport={viewport} lines={mapLines}
          userPosition={userPos} onZoomChange={setMapZoom} onBasemapReady={setBasemapReady} text={text}>
          <PanToUser position={userPos} following={followUser} centerInitially={camera.initial} onFollowChange={setFollowUser} />

          {showRegionalStop && firstStop && (
            <TransitMarker position={firstStop.pos} label={firstStop.name} onClick={focusRoute}>
              <span className="tracker-pin tracker-pin-region" aria-hidden="true" />
              <span className="transit-marker-label transit-marker-label-side">{firstStop.name}</span>
            </TransitMarker>
          )}

          {!showRegionalStop && stopMarkers.map((s, i) => (
            <TransitMarker key={s.name} position={s.pos} label={s.name} popup={<>
                <strong>{s.name}</strong><br />
                <small>{text.stopCount.replace('{current}', i + 1).replace('{total}', stopMarkers.length)}</small><br />
                <small style={{ color: '#6b7280' }}>{route.id} — {route.name}</small>
              </>}>
              <span className={`tracker-pin ${i === 0 || i === stopMarkers.length - 1 ? 'tracker-pin-terminus' : ''}`}
                aria-hidden="true" />
            </TransitMarker>
          ))}

          {userPos && (
            <TransitMarker position={userPos} label={text.yourLocation} className="tracker-location-marker"
              popup={<strong>📍 {text.yourLocation}</strong>}>
              <span className="tracker-pin tracker-pin-user" aria-hidden="true" />
            </TransitMarker>
          )}

          {!showRegionalStop && buses.map(bus => bus.position && (
            <TransitMarker key={bus.id} position={bus.position} label={bus.label} className="tracker-bus-marker" popup={<>
                <strong>🚌 {bus.label}</strong><br />
                {text.vehicle}: {bus.vehicleNumber}<br />
                {text.driver}: {bus.driverName}<br />
                {text.seats}: {bus.passengers}/{bus.seatCapacity} {text.occupied} ({Math.max(0, bus.seatCapacity - bus.passengers)} {text.empty})<br />
                {text.nearStop}: {bus.nearStop}<br />
                {text.nextStop}: {bus.nextStop}<br />
                {text.speed}: {bus.speedKmh} km/h<br />
                <small style={{ color: '#6b7280' }}>{bus.directionText}</small>
              </>}>
              <span className="tracker-pin tracker-pin-bus" aria-hidden="true">🚌</span>
            </TransitMarker>
          ))}
        </TransitMap>

        {/* Legend */}
        <div className="map-legend">
          <span><span className="legend-dot" style={{ background: '#3b82f6' }}></span> {text.yourLocation}</span>
          {basemapReady && mapZoom < regionalZoom + 1 && <span><span className="legend-dot" style={{ background: '#34c8a4' }}></span> {text.majorHighways}</span>}
          {!showRegionalStop ? <>
            <span><span className="legend-dot" style={{ background: '#06b6d4' }}></span> {text.busSimulated}</span>
            <span><span className="legend-dot" style={{ background: '#10b981' }}></span> {text.originTerminus}</span>
            <span><span className="legend-dot" style={{ background: '#ef4444' }}></span> {text.enRouteStop}</span>
          </> : <span><span className="legend-dot" style={{ background: '#d65d46' }}></span> {text.selectedRouteStart}</span>}
        </div>
      </div>

      {/* Bus info cards */}
      <div className="bus-cards">
        {buses.map(bus => {
          const d = userPos ? calcDistanceKm(userPos, bus.position) : null;
          return (
            <div className="bus-card" key={bus.id}>
              <div className="bus-card-header">
                <span>🚌</span>
                <strong>{bus.label}</strong>
                <span
                  className="bus-status"
                  style={{ color: bus.speedKmh > 0 ? '#10b981' : '#f59e0b' }}
                >
                  ● {bus.speedKmh > 0 ? `${bus.speedKmh} km/h` : text.atStop}
                </span>
              </div>
              <div className="bus-card-body">
                <div>
                  <small>{text.nearStop}</small>
                  <span title={bus.nearStop}>{bus.nearStop}</span>
                </div>
                <div>
                  <small>{text.distanceFromYou}</small>
                  <span>{d != null ? `${d.toFixed(1)} km` : '—'}</span>
                </div>
                <div>
                  <small>{text.etaToStop}</small>
                  <span>{etaMin(d)}</span>
                </div>
                <div>
                  <small>{text.heading}</small>
                  <span title={bus.directionText}>{bus.directionText}</span>
                </div>
                <div>
                  <small>{text.nextStop}</small>
                  <span title={bus.nextStop}>{bus.nextStop}</span>
                </div>
                <div>
                  <small>{text.routeDistance}</small>
                  <span>{routeSegments.totalKm.toFixed(0)} km total</span>
                </div>
                <div>
                  <small>{text.vehicleNumber}</small>
                  <span>{bus.vehicleNumber}</span>
                </div>
                <div>
                  <small>{text.driver}</small>
                  <span>{bus.driverName}</span>
                </div>
                <div>
                  <small>{text.capacity}</small>
                  <span>{bus.seatCapacity} seats</span>
                </div>
                <div>
                  <small>{text.passengersTraveling}</small>
                  <span>{bus.passengers}</span>
                </div>
                <div>
                  <small>{text.emptySeats}</small>
                  <span>{Math.max(0, bus.seatCapacity - bus.passengers)}</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <p className="disclaimer" style={{ maxWidth: 790, margin: '20px auto 0' }}>
        ⓘ {text.trackingDisclaimer}
      </p>
    </main>
  );
}

