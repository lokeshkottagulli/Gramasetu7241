import React, { useEffect, useMemo, useState } from 'react';
import TransitMap, { TransitMarker } from '../TransitMap.jsx';
import { translations } from '../translations.js';
import './GramSetuMap.css';

const stops = {
  Paderu: [18.0833, 82.6667],
  Hukumpeta: [18.1167, 82.7667],
  Araku: [18.3273, 82.8775],
  Dumbriguda: [18.3167, 82.8000],
  Pedabayalu: [18.1167, 82.5667],
};

const routes = [
  {
    id: 'GS-001',
    name: 'Paderu – Araku',
    color: '#16a34a',
    fare: 10,
    path: [stops.Paderu, stops.Hukumpeta, stops.Araku],
  },
  {
    id: 'GS-002',
    name: 'Araku – Dumbriguda',
    color: '#2563eb',
    fare: 20,
    path: [stops.Araku, stops.Dumbriguda],
  },
  {
    id: 'GS-003',
    name: 'Paderu – Pedabayalu',
    color: '#ea580c',
    fare: 30,
    path: [stops.Paderu, stops.Pedabayalu],
  },
];

export default function GramSetuMap() {
  const [selected, setSelected] = useState('GS-001');
  const [progress, setProgress] = useState(0);
  const route = routes.find(item => item.id === selected);
  const viewport = useMemo(() => ({ bounds: route.path, padding: 45 }), [route]);
  const lines = useMemo(() => routes.map(item => ({
    positions: item.path, color: item.color, width: selected === item.id ? 6 : 3, opacity: selected === item.id ? 1 : 0.4,
  })), [selected]);

  useEffect(() => {
    const timer = setInterval(() => {
      setProgress(current => (current + 0.005) % 1);
    }, 150);

    return () => clearInterval(timer);
  }, [selected]);

  const segment = progress * (route.path.length - 1);
  const index = Math.floor(segment);
  const fraction = segment - index;
  const [start, end] = [route.path[index], route.path[index + 1]];
  const busPosition = [
    start[0] + (end[0] - start[0]) * fraction,
    start[1] + (end[1] - start[1]) * fraction,
  ];

  return (
    <section className="gramasetu-map-section" aria-labelledby="gramasetu-map-title">
      <div className="map-header">
        <div>
          <span className="map-tag">GRAMSETU TRACK</span>
          <h2 id="gramasetu-map-title">Track Your Journey</h2>
          <p>Connecting villages, smarter.</p>
        </div>
        <span className="live-status">● DEMO TRACKING</span>
      </div>

      <div className="route-filters">
        {routes.map(item => (
          <button
            key={item.id}
            type="button"
            className={selected === item.id ? 'active' : ''}
            aria-pressed={selected === item.id}
            style={{ '--route-color': item.color }}
            onClick={() => {
              if (selected === item.id) return;
              setSelected(item.id);
              setProgress(0);
            }}
          >
            🚌 {item.name} · ₹{item.fare}
          </button>
        ))}
      </div>

      <TransitMap className="gramasetu-map" label="Demo journey map" viewport={viewport} lines={lines} text={translations.en}>
        {Object.entries(stops).map(([name, position]) => (
          <TransitMarker key={name} position={position} label={name}
            popup={<><strong>{name}</strong><br />GramSetu Bus Stop</>}>
            <span className="gramasetu-stop-marker" aria-hidden="true" />
          </TransitMarker>
        ))}

        <TransitMarker position={busPosition} label={route.name} className="gramasetu-bus-marker" popup={<>
            <strong>{route.id}</strong><br />
            {route.name}<br />
            Simulated bus location<br />
            Fare: ₹{route.fare}
          </>}>
          <span aria-hidden="true">🚌</span>
        </TransitMarker>
      </TransitMap>

      <div className="map-footer">
        <div className="bus-info">
          <div className="bus-symbol" aria-hidden="true">🚌</div>
          <div>
            <h3>{route.id} — {route.name}</h3>
            <p>● Simulated journey in progress</p>
          </div>
        </div>

        <div className="fare-box">
          <small>Demo ticket fare</small>
          <strong>₹{route.fare}</strong>
        </div>
      </div>

      <p className="map-disclaimer">Demo tracking only. Routes, fares and bus positions are illustrative.</p>
    </section>
  );
}
