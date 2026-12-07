import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LngLatBounds, Map, Marker, NavigationControl, Popup, setWorkerUrl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { loadBasemapStyle } from './regionalMap.js';

setWorkerUrl(workerUrl);

const MapContext = createContext(null);
const blankStyle = {
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#e7f1e9' } }],
};
const emptyFeatures = { type: 'FeatureCollection', features: [] };
const roundedLine = { 'line-cap': 'round', 'line-join': 'round' };

export const toLngLat = ([latitude, longitude]) => [longitude, latitude];
export const useTransitMap = () => useContext(MapContext);

function addOverlays(map) {
  map.addSource('transit-routes', { type: 'geojson', data: emptyFeatures });
  map.addLayer({
    id: 'transit-route-outline', source: 'transit-routes', type: 'line', layout: roundedLine,
    filter: ['has', 'outline'],
    paint: { 'line-color': ['get', 'outline'], 'line-width': ['+', ['get', 'width'], 3.5], 'line-opacity': 0.9 },
  });
  map.addLayer({
    id: 'transit-route-line', source: 'transit-routes', type: 'line', layout: roundedLine,
    paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'width'], 'line-opacity': ['get', 'opacity'] },
  });
  map.addSource('transit-location-area', { type: 'geojson', data: emptyFeatures });
  map.addLayer({
    id: 'transit-location-area', source: 'transit-location-area', type: 'fill',
    paint: { 'fill-color': '#3b82f6', 'fill-opacity': 0.12, 'fill-outline-color': '#3b82f6' },
  });
}

function routeFeatures(lines) {
  return {
    type: 'FeatureCollection',
    features: lines.filter(line => line.positions.length > 1).map(({ positions, color = '#17c89b', width = 4.5, opacity = 1, outline }) => ({
      type: 'Feature',
      properties: { color, width, opacity, ...(outline && { outline }) },
      geometry: { type: 'LineString', coordinates: positions.map(toLngLat) },
    })),
  };
}

function locationArea([latitude, longitude]) {
  const radiusDegrees = 300 / 111320;
  const longitudeRadius = radiusDegrees / Math.max(Math.cos(latitude * Math.PI / 180), 0.01);
  const ring = Array.from({ length: 48 }, (_, index) => {
    const angle = index * Math.PI / 24;
    return [longitude + longitudeRadius * Math.cos(angle), latitude + radiusDegrees * Math.sin(angle)];
  });
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[...ring, ring[0]]] } };
}

function MapViewport({ viewport }) {
  const map = useTransitMap();
  useEffect(() => {
    const { bounds, center, zoom, padding = 24, maxZoom = 14 } = viewport;
    if (center) map.jumpTo({ center: toLngLat(center), zoom });
    else if (bounds?.length === 1) map.jumpTo({ center: toLngLat(bounds[0]), zoom: maxZoom });
    else if (bounds?.length > 1) {
      const extent = new LngLatBounds();
      for (const position of bounds) extent.extend(toLngLat(position));
      map.fitBounds(extent, { padding, maxZoom, animate: false });
    }
  }, [map, viewport]);
  return null;
}

export function TransitMarker({ position, label, className = '', anchor = 'center', popup, onClick, children }) {
  const map = useTransitMap();
  const [icon] = useState(() => {
    const button = document.createElement('button');
    button.type = 'button';
    button.classList.add('transit-marker');
    return button;
  });
  const [info] = useState(() => document.createElement('div'));
  const marker = useMemo(() => new Marker({ element: icon, anchor }), [icon, anchor]);
  const hasPopup = Boolean(popup);

  useEffect(() => {
    const classes = className.split(/\s+/).filter(Boolean);
    icon.classList.add(...classes);
    return () => icon.classList.remove(...classes);
  }, [className, icon]);

  useEffect(() => {
    icon.setAttribute('aria-label', label);
    icon.title = label;
  }, [icon, label]);

  useEffect(() => { marker.setLngLat(toLngLat(position)); }, [marker, position]);

  useEffect(() => {
    marker.addTo(map);
    return () => marker.remove();
  }, [map, marker]);

  useEffect(() => {
    if (!hasPopup) return;
    const tooltip = new Popup({ offset: 16 }).setDOMContent(info);
    marker.setPopup(tooltip);
    return () => marker.setPopup(null);
  }, [hasPopup, info, marker]);

  useEffect(() => {
    if (!onClick) return;
    icon.addEventListener('click', onClick);
    return () => icon.removeEventListener('click', onClick);
  }, [icon, onClick]);

  return <>{createPortal(children, icon)}{hasPopup && createPortal(popup, info)}</>;
}

export default function TransitMap({ className = '', label, viewport, lines, userPosition, scrollZoom = true,
  onZoomChange, onBasemapReady, text, children }) {
  const container = useRef(null);
  const [map, setMap] = useState(null);
  const [styleVersion, setStyleVersion] = useState(0);
  const [basemapStatus, setBasemapStatus] = useState('loading');

  useEffect(() => {
    let instance;
    try {
      instance = new Map({
        container: container.current, style: blankStyle, center: [82.5, 18], zoom: 6,
        minZoom: 1, maxZoom: 19, scrollZoom, dragRotate: false, pitchWithRotate: false,
        touchPitch: false,
      });
    } catch {
      setBasemapStatus('renderer');
      return;
    }

    const controller = new AbortController();
    let tilesLoaded = false;
    const deadline = setTimeout(() => setBasemapStatus('unavailable'), 12000);
    instance.addControl(new NavigationControl({ showCompass: false }), 'top-left');
    instance.touchZoomRotate.disableRotation();
    instance.on('style.load', () => {
      addOverlays(instance);
      setStyleVersion(version => version + 1);
    });
    instance.on('sourcedata', event => {
      if (tilesLoaded || event.sourceId !== 'openmaptiles' || event.tile?.state !== 'loaded') return;
      tilesLoaded = true;
      clearTimeout(deadline);
      setBasemapStatus('ready');
    });
    const resize = new ResizeObserver(() => instance.resize());
    resize.observe(container.current);
    setMap(instance);

    loadBasemapStyle(AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]))
      .then(style => {
        if (!controller.signal.aborted) instance.setStyle(style, { diff: false });
      })
      .catch(() => {
        clearTimeout(deadline);
        if (!controller.signal.aborted) setBasemapStatus('unavailable');
      });

    return () => {
      controller.abort();
      clearTimeout(deadline);
      resize.disconnect();
      instance.remove();
    };
  }, [scrollZoom]);

  useEffect(() => {
    if (!map || !onZoomChange) return;
    const notifyZoom = () => onZoomChange(map.getZoom());
    notifyZoom();
    map.on('zoomend', notifyZoom);
    return () => map.off('zoomend', notifyZoom);
  }, [map, onZoomChange]);

  useEffect(() => {
    onBasemapReady?.(basemapStatus === 'ready');
  }, [basemapStatus, onBasemapReady]);

  useEffect(() => {
    map?.getSource('transit-routes')?.setData(routeFeatures(lines));
  }, [lines, map, styleVersion]);

  useEffect(() => {
    map?.getSource('transit-location-area')?.setData(userPosition ? locationArea(userPosition) : emptyFeatures);
  }, [map, styleVersion, userPosition]);

  return (
    <>
      <div ref={container} className={`transit-map ${className}`} aria-label={label} />
      {basemapStatus === 'renderer' && <p className="transit-map-status" role="status">{text.mapRendererUnavailable}</p>}
      {basemapStatus === 'unavailable' && <p className="transit-map-status" role="status">{text.mapBackgroundUnavailable}</p>}
      {map && <MapContext.Provider value={map}><MapViewport viewport={viewport} />{children}</MapContext.Provider>}
    </>
  );
}
