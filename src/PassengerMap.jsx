import React, { useMemo } from 'react';
import { BusFront } from 'lucide-react';
import TransitMap, { TransitMarker } from './TransitMap.jsx';

export default function PassengerMap({ routes, coords, text, openRoute, showStops, userPosition }) {
  const route = routes[0];
  const markers = useMemo(() => (route?.stops ?? []).filter(name => coords[name]), [route, coords]);
  const viewport = useMemo(() => ({ center: userPosition ?? coords[markers[0]] ?? [17.957,82.65], zoom: 14 }), [userPosition, coords, markers]);
  return <TransitMap className="ride-map" label={text.trackingMap} viewport={viewport} lines={[]} text={text} scrollZoom={false}>
    {showStops && markers.map(name => <TransitMarker key={name} label={name}
      position={coords[name]} onClick={() => openRoute(route.id)}><span className="ride-map-pin"><BusFront size={16}/></span></TransitMarker>)}
    {userPosition && <TransitMarker position={userPosition} label={text.yourLocation}><span className="tracker-pin tracker-pin-user"/></TransitMarker>}
  </TransitMap>;
}
