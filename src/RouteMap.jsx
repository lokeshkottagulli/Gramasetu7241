import React, { useMemo } from 'react';
import { STOP_COORDS } from './stopCoords.js';
import TransitMap, { TransitMarker } from './TransitMap.jsx';

export default function RouteMap({ routes, routeId, onSelect, trip, selectedStop, stopCoords, text }) {
  const route = routes.find(candidate => candidate.id === routeId) ?? routes[0];
  const { stops, mappedStops, positions, viewport, lines } = useMemo(() => {
    const coords = stopCoords ? { ...STOP_COORDS, ...stopCoords } : STOP_COORDS;
    const fromIndex = trip ? route.stops.indexOf(trip.from) : 0;
    const toIndex = trip ? route.stops.indexOf(trip.to) : route.stops.length - 1;
    const tripStops = route.stops.slice(Math.min(fromIndex, toIndex), Math.max(fromIndex, toIndex) + 1);
    const stops = selectedStop && !tripStops.includes(selectedStop) ? [...route.stops] : tripStops;
    if (fromIndex > toIndex) stops.reverse();
    const mappedStops = stops.filter(stop => Object.hasOwn(coords, stop));
    const positions = mappedStops.map(stop => coords[stop]);
    const viewport = selectedStop && Object.hasOwn(coords, selectedStop)
      ? { center: coords[selectedStop], zoom: 14 }
      : { bounds: positions };
    return { stops, mappedStops, positions, viewport, lines: [{ positions, outline: '#315c6b' }] };
  }, [route, selectedStop, stopCoords, trip]);

  return (
    <section id="route-map-panel" className="panel route-map-panel" aria-label={text.routeMapTitle}>
      <label htmlFor="route-map-select">{text.routeMapTitle}</label>
      <select id="route-map-select" value={route.id} onChange={event => onSelect(event.target.value)}>
        {routes.map(option => <option key={option.id} value={option.id}>{option.id} · {option.name}</option>)}
      </select>
      {positions.length > 1 ? (
        <>
          <p>{stops[0]} → {stops[stops.length - 1]}</p>
          <p>{text.routeMapApproximate}</p>
          <TransitMap
            className="route-map" label={text.routeMapTitle} viewport={viewport}
            lines={lines} scrollZoom={false} text={text}
          >
            {mappedStops.map((stop, index) => {
              const pin = stop === stops[0] ? 'boarding' : stop === stops[stops.length - 1] ? 'destination' : 'stop';
              return (
                <TransitMarker key={stop} position={positions[index]} label={stop} anchor="bottom"
                  className={`route-map-pin route-map-pin-${pin}`} popup={stop}>
                  <span className="route-pin-shape" aria-hidden="true" />
                  {stop === selectedStop && <span className="transit-marker-label">{stop}</span>}
                </TransitMarker>
              );
            })}
          </TransitMap>
        </>
      ) : <p>{text.routeMapUnavailable}</p>}
    </section>
  );
}

