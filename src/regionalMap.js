const mapStyle = 'https://tiles.openfreemap.org/styles/liberty';
export const regionalZoom = 7;
const palette = {
  background: { 'background-color': '#f4f1e7' },
  landuse_residential: { 'fill-color': '#eae7e0' },
  landcover_wood: { 'fill-color': '#aadecb', 'fill-opacity': 0.85 },
  landcover_grass: { 'fill-color': '#c4e8d4' },
  landcover_wetland: { 'fill-color': '#b2dfd5' },
  water: { 'fill-color': '#80cddd' },
  waterway_river: { 'line-color': '#80cddd' },
  waterway_other: { 'line-color': '#9ad5e0' },
  boundary_2: { 'line-color': '#5d6a74' },
  boundary_3: { 'line-color': '#a0abb3' },
};

function styleRegion(style) {
  const layers = style.layers.filter(layer => layer.source !== 'ne2_shaded').map(layer => {
    const road = layer.type === 'line' && /^(road|bridge|tunnel)_/.test(layer.id);
    const paint = road ? { 'line-color': /_casing$/.test(layer.id) ? '#a8bac7' : '#c5d2da' } : palette[layer.id];
    return paint ? { ...layer, paint: { ...layer.paint, ...paint } } : layer;
  });
  const roads = {
    type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', minzoom: 3.5, maxzoom: regionalZoom + 1,
    layout: { 'line-join': 'round', 'line-cap': 'round' },
  };
  // The vector tiles group major highways together at the lowest zoom levels.
  const highways = { ...roads, filter: ['==', ['get', 'class'], 'motorway'] };
  const beforeLabels = layers.findIndex(layer => layer.type === 'symbol');
  layers.splice(beforeLabels < 0 ? layers.length : beforeLabels, 0,
    { ...roads, id: 'regional-main-roads', filter: ['match', ['get', 'class'], ['trunk', 'primary'], true, false], paint: {
      'line-color': '#a1b4c3', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.8, 6, 1.35, 8, 2.3],
    } },
    { ...highways, id: 'regional-highway-outline', paint: {
      'line-color': '#15836d', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 1, 5, 1.45, 6, 4, 8, 6.2],
    } },
    { ...highways, id: 'regional-highway-fill', paint: {
      'line-color': '#34c8a4', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.55, 5, 0.9, 6, 2.5, 8, 4.4],
    } },
  );
  return { ...style, layers };
}

export async function loadBasemapStyle(signal) {
  const response = await fetch(mapStyle, { signal });
  if (!response.ok) throw new Error('OpenFreeMap style is unavailable');
  return styleRegion(await response.json());
}
