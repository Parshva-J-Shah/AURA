import type { StyleSpecification } from 'maplibre-gl';
import type maplibregl from 'maplibre-gl';
import type { ThemeMode, WeatherMode } from '../../design/themes';

export type TileSourceMode = 'online' | 'offline';

export function buildAuraMapStyle(params: {
  theme: ThemeMode;
  tileMode: TileSourceMode;
  origin: string;
}): StyleSpecification {
  const { theme, tileMode, origin } = params;
  const isDark = theme === 'dark';

  const sourceConfig =
    tileMode === 'offline'
      ? {
          type: 'vector' as const,
          url: `pmtiles://${origin}/map/mumbai.pmtiles`,
        }
      : {
          type: 'vector' as const,
          url: 'https://tiles.openfreemap.org/planet',
        };

  return {
    version: 8,
    name: isDark ? 'AURA Night Ops 3D' : 'AURA Daylight Clinic 3D',
    sprite: `${origin}/map/sprites/ofm`,
    glyphs: `${origin}/map/glyphs/{fontstack}/{range}.pbf`,
    light: isDark
      ? {
          anchor: 'viewport',
          color: '#93C5FD',
          intensity: 0.45,
          position: [1.3, 210, 35],
        }
      : {
          anchor: 'viewport',
          color: '#FFFBEB',
          intensity: 0.55,
          position: [1.15, 195, 58],
        },
    sources: {
      openmaptiles: sourceConfig,
    },
    layers: [
      {
        id: 'background',
        type: 'background',
        paint: {
          'background-color': isDark ? '#070B14' : '#ECEFF4',
        },
      },
      {
        id: 'landcover-park',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'park',
        paint: {
          'fill-color': isDark ? '#0B1D24' : '#DCEFE3',
          'fill-opacity': 0.85,
        },
      },
      {
        id: 'landuse-residential',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'landuse',
        filter: ['in', 'class', 'residential', 'commercial', 'industrial', 'hospital'],
        paint: {
          'fill-color': [
            'match',
            ['get', 'class'],
            'hospital',
            isDark ? '#18243E' : '#FDE8EA',
            isDark ? '#0A1120' : '#E7ECF3',
          ],
          'fill-opacity': 0.7,
        },
      },
      {
        id: 'water',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'water',
        paint: {
          'fill-color': isDark ? '#03060E' : '#C5DCF2',
        },
      },
      {
        id: 'water-shoreline-glow',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'water',
        paint: {
          'line-color': isDark ? '#22D3EE' : '#60A5FA',
          'line-width': 1.2,
          'line-opacity': isDark ? 0.25 : 0.35,
        },
      },
      {
        id: 'waterway',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'waterway',
        paint: {
          'line-color': isDark ? '#082038' : '#93C5FD',
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1, 14, 4],
        },
      },
      {
        id: 'aeroway-runway',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'aeroway',
        paint: {
          'fill-color': isDark ? '#131D33' : '#D9E2EC',
        },
      },
      {
        id: 'roads-minor',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 12,
        filter: ['in', 'class', 'minor', 'service', 'track'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': isDark ? '#16223B' : '#FFFFFF',
          'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.8, 16, 4.5],
        },
      },
      {
        id: 'roads-secondary',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: ['in', 'class', 'secondary', 'tertiary', 'trunk_link', 'primary_link'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': isDark ? '#203254' : '#F8FAFC',
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.2, 16, 8],
        },
      },
      {
        id: 'roads-primary-casing',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: ['in', 'class', 'primary', 'trunk', 'motorway'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': isDark ? '#0F1B33' : '#CBD5E1',
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2.5, 16, 13],
        },
      },
      {
        id: 'roads-primary',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: ['in', 'class', 'primary', 'trunk', 'motorway'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': isDark ? '#2A416B' : '#FFFFFF',
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.6, 16, 10],
        },
      },
      {
        id: 'roads-rail',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 12,
        filter: ['==', 'class', 'rail'],
        paint: {
          'line-color': isDark ? '#334155' : '#94A3B8',
          'line-width': 1.2,
          'line-dasharray': [3, 3],
          'line-opacity': 0.55,
        },
      },
      {
        id: 'buildings-3d',
        type: 'fill-extrusion',
        source: 'openmaptiles',
        'source-layer': 'building',
        minzoom: 11.8,
        paint: {
          'fill-extrusion-color': [
            'interpolate',
            ['linear'],
            ['coalesce', ['get', 'render_height'], 14],
            0,
            isDark ? '#15233D' : '#E2E8F0',
            25,
            isDark ? '#1F3459' : '#CBD5E1',
            75,
            isDark ? '#2E4C80' : '#94A3B8',
          ],
          'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 14],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-vertical-gradient': true,
          'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], 11.8, 0.25, 12.8, 0.88],
        },
      },
      {
        id: 'road-labels',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'transportation_name',
        minzoom: 13,
        layout: {
          'symbol-placement': 'line',
          'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']],
          'text-font': ['Noto Sans Regular'],
          'text-size': 10.5,
        },
        paint: {
          'text-color': isDark ? '#8A97B8' : '#475569',
          'text-halo-color': isDark ? '#070B14' : '#FFFFFF',
          'text-halo-width': 1.4,
        },
      },
      {
        id: 'place-labels',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'place',
        minzoom: 9.5,
        layout: {
          'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']],
          'text-font': ['Noto Sans Bold'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 10, 11, 14, 14],
        },
        paint: {
          'text-color': isDark ? '#DCE6FF' : '#0F172A',
          'text-halo-color': isDark ? '#070B14' : '#FFFFFF',
          'text-halo-width': 1.8,
        },
      },
    ],
  };
}

/** Builds an extruded hexagon GeoJSON polygon around (lng, lat) for 3D beacons & flood zones. */
export function makePolygonCircle(lng: number, lat: number, radiusMeters: number, sides = 8): [number, number][] {
  const latDeg = radiusMeters / 111320;
  const lngDeg = radiusMeters / (111320 * Math.cos((lat * Math.PI) / 180));
  const ring: [number, number][] = [];
  for (let i = 0; i <= sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    ring.push([lng + Math.cos(a) * lngDeg, lat + Math.sin(a) * latDeg]);
  }
  return ring;
}

const EMPTY_FC: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

/**
 * Adds all AURA dynamic operational layers onto a loaded MapLibre instance.
 * Called on initial load and after every theme/style swap.
 */
export function addAuraLayers(map: maplibregl.Map, weatherMode: WeatherMode): void {
  const addSourceIfMissing = (id: string, data: GeoJSON.GeoJSON, lineMetrics = false) => {
    if (!map.getSource(id)) {
      map.addSource(id, { type: 'geojson', data, ...(lineMetrics ? { lineMetrics: true } : {}) });
    }
  };

  addSourceIfMissing('aura-traffic', EMPTY_FC);
  addSourceIfMissing('aura-flood-zones', EMPTY_FC);
  addSourceIfMissing('aura-backup-route', EMPTY_FC);
  addSourceIfMissing('aura-traveled-route', EMPTY_FC);
  addSourceIfMissing('aura-primary-route', EMPTY_FC, true);
  addSourceIfMissing('aura-hospital-beacons', EMPTY_FC);

  // 1. Simulated traffic arterial overlay
  if (!map.getLayer('aura-traffic-layer')) {
    map.addLayer({
      id: 'aura-traffic-layer',
      type: 'line',
      source: 'aura-traffic',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2.2, 15, 5.5],
        'line-opacity': 0.68,
      },
    });
  }

  // 2. Flood hotspot 3D water volumes (strictly hidden unless heavyRain or floodAlert)
  const floodVisible = weatherMode === 'heavyRain' || weatherMode === 'floodAlert' ? 'visible' : 'none';
  if (!map.getLayer('aura-flood-volumes')) {
    map.addLayer({
      id: 'aura-flood-volumes',
      type: 'fill-extrusion',
      source: 'aura-flood-zones',
      layout: { visibility: floodVisible },
      paint: {
        'fill-extrusion-color': ['case', ['get', 'flooded'], '#2563EB', '#60A5FA'],
        'fill-extrusion-height': ['get', 'heightMeters'],
        'fill-extrusion-base': 0,
        'fill-extrusion-opacity': ['case', ['get', 'flooded'], 0.72, 0.46],
      },
    });
  }
  if (!map.getLayer('aura-flood-rings')) {
    map.addLayer({
      id: 'aura-flood-rings',
      type: 'line',
      source: 'aura-flood-zones',
      layout: { visibility: floodVisible },
      paint: {
        'line-color': ['case', ['get', 'flooded'], '#FF3D57', '#3B82F6'],
        'line-width': 2.5,
        'line-dasharray': [2, 2],
      },
    });
  }

  // 3. Backup route (dashed violet)
  if (!map.getLayer('aura-backup-route-layer')) {
    map.addLayer({
      id: 'aura-backup-route-layer',
      type: 'line',
      source: 'aura-backup-route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#A78BFA',
        'line-width': 4,
        'line-dasharray': [2.2, 2],
        'line-opacity': 0.88,
      },
    });
  }

  // 4. Primary route glow + cyan-to-white gradient + moving data pulse + dimmed traveled trail
  if (!map.getLayer('aura-traveled-route-layer')) {
    map.addLayer({
      id: 'aura-traveled-route-layer',
      type: 'line',
      source: 'aura-traveled-route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#64748B',
        'line-width': 4,
        'line-opacity': 0.5,
      },
    });
  }

  if (!map.getLayer('aura-primary-glow')) {
    map.addLayer({
      id: 'aura-primary-glow',
      type: 'line',
      source: 'aura-primary-route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#22D3EE',
        'line-width': 16,
        'line-blur': 6,
        'line-opacity': 0.52,
      },
    });
  }

  if (!map.getLayer('aura-primary-line')) {
    map.addLayer({
      id: 'aura-primary-line',
      type: 'line',
      source: 'aura-primary-route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-width': 6.5,
        'line-gradient': [
          'interpolate',
          ['linear'],
          ['line-progress'],
          0,
          '#22D3EE',
          0.75,
          '#67E8F9',
          1,
          '#FFFFFF',
        ],
      },
    });
  }

  if (!map.getLayer('aura-primary-pulse')) {
    map.addLayer({
      id: 'aura-primary-pulse',
      type: 'line',
      source: 'aura-primary-route',
      layout: { 'line-cap': 'round' },
      paint: {
        'line-color': '#FFFFFF',
        'line-width': 2.5,
        'line-dasharray': [0.5, 2.5],
        'line-opacity': 0.78,
      },
    });
  }

  // 5. 3D Hospital Readiness Beacons
  if (!map.getLayer('aura-hospital-beacons-layer')) {
    map.addLayer({
      id: 'aura-hospital-beacons-layer',
      type: 'fill-extrusion',
      source: 'aura-hospital-beacons',
      paint: {
        'fill-extrusion-color': ['get', 'color'],
        'fill-extrusion-height': ['get', 'heightMeters'],
        'fill-extrusion-base': 0,
        'fill-extrusion-vertical-gradient': true,
        'fill-extrusion-opacity': 0.9,
      },
    });
  }
}
