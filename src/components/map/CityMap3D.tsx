import React, { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Protocol } from 'pmtiles';
import {
  Compass,
  Crosshair,
  Layers,
  Maximize2,
  Minimize2,
  Navigation,
  Search,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useUiStore } from '../../design/themes';
import { useSimStore } from '../../engine/store';
import { useCaseEvaluation } from '../../integration/hooks/useLiveEvaluation';
import { useWeather } from '../weather/WeatherProvider';
import { BUNDLED_ROUTES, getRouteForHospital, type LngLat } from '../../data/routes/mumbaiRoutes';
import { getHourlyMultiplier } from '../../data/congestionByHour';
import { addAuraLayers, buildAuraMapStyle, makePolygonCircle, type TileSourceMode } from './mapStyles';
import { AmbulanceMarkerSvg } from './AmbulanceMarker';
import { interpolateAlongRoute, smoothAngle, SynthSiren } from './routeAnimator';
import { MumbaiFallbackSvg } from './MumbaiFallbackSvg';
import { SimChip } from '../ui/SimChip';
import { createRoot, type Root } from 'react-dom/client';

let pmtilesRegistered = false;
function ensurePmtilesProtocol() {
  if (pmtilesRegistered || typeof window === 'undefined') return;
  const protocol = new Protocol();
  maplibregl.addProtocol('pmtiles', protocol.tile);
  pmtilesRegistered = true;
}

function isWebGLSupported(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(window.WebGLRenderingContext && (canvas.getContext('webgl2') || canvas.getContext('webgl')));
  } catch {
    return false;
  }
}

export type MapViewMode = 'command' | 'chaos' | 'crew' | 'family' | 'hero';

export interface CityMap3DProps {
  mode?: MapViewMode;
  caseId?: string;
  forceNearestBaseline?: boolean;
  skipIntroFlyIn?: boolean;
  onSelectHospital?: (hospitalId: string) => void;
  onSelectCase?: (caseId: string) => void;
  className?: string;
}

const SEARCH_AREAS: { label: string; lng: number; lat: number; kind: 'area' }[] = [
  { label: 'Ghatkopar East (Incident Origin)', lng: 72.9082, lat: 19.086, kind: 'area' },
  { label: 'Dadar TT / PNR Flyover', lng: 72.8535, lat: 19.0222, kind: 'area' },
  { label: 'Parel Medical Corridor', lng: 72.8421, lat: 19.0028, kind: 'area' },
  { label: 'Bandra West / Sea Link', lng: 72.8292, lat: 19.0512, kind: 'area' },
  { label: 'Andheri West', lng: 72.8465, lat: 19.1197, kind: 'area' },
  { label: 'Sion / Chembur Link', lng: 72.874, lat: 19.044, kind: 'area' },
  { label: 'Mulund West', lng: 72.9412, lat: 19.1604, kind: 'area' },
];

export const CityMap3D: React.FC<CityMap3DProps> = ({
  mode = 'command',
  caseId,
  forceNearestBaseline = false,
  skipIntroFlyIn = false,
  onSelectHospital,
  onSelectCase,
  className = '',
}) => {
  const theme = useUiStore((s) => s.theme);
  const reduceEffects = useUiStore((s) => s.reduceEffects);
  const { weatherMode, isRaining } = useWeather();

  const hospitals = useSimStore((s) => s.hospitals);
  const floodSpots = useSimStore((s) => s.floodSpots);
  const cases = useSimStore((s) => s.cases);
  const ambulances = useSimStore((s) => s.ambulances);
  const selectedCaseId = useSimStore((s) => s.selectedCaseId);
  const selectedHospitalId = useSimStore((s) => s.selectedHospitalId);
  const hourOfDay = useSimStore((s) => s.hourOfDay);
  const assumptions = useSimStore((s) => s.assumptions);
  const selectCase = useSimStore((s) => s.selectCase);
  const selectHospital = useSimStore((s) => s.selectHospital);

  const activeCaseId = caseId ?? selectedCaseId;
  const activeCase = useMemo(
    () => cases.find((c) => c.id === activeCaseId) ?? cases[0],
    [cases, activeCaseId],
  );
  const evaluation = useCaseEvaluation(activeCase?.id);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const prevStyleKeyRef = useRef<string | null>(null);
  const ambMarkersRef = useRef<Map<string, { marker: maplibregl.Marker; root: Root; bearing: number; progress: number }>>(new Map());
  const hospMarkersRef = useRef<Map<string, { marker: maplibregl.Marker; root: Root }>>(new Map());
  const pnrMarkerRef = useRef<maplibregl.Marker | null>(null);
  const sirenRef = useRef<SynthSiren | null>(null);

  const [webglOk, setWebglOk] = useState<boolean>(() => isWebGLSupported());
  const [tileMode, setTileMode] = useState<TileSourceMode>(() => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return 'offline';
    if (mode === 'family' || mode === 'crew' || mode === 'chaos' || mode === 'hero') return 'offline';
    return 'online';
  });
  const tileModeRef = useRef<TileSourceMode>(tileMode);
  tileModeRef.current = tileMode;
  const [mapReady, setMapReady] = useState(false);
  const [is3D, setIs3D] = useState(mode !== 'family');
  const [bearing, setBearing] = useState(mode === 'command' ? -20 : 0);
  const [chaseCam, setChaseCam] = useState(mode === 'crew');
  const [chasePaused, setChasePaused] = useState(false);
  const [sirenOn, setSirenOn] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [quality, setQuality] = useState<'high' | 'medium' | 'low'>(
    reduceEffects ? 'low' : mode === 'family' ? 'low' : 'high',
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [hoverHospital, setHoverHospital] = useState<{
    id: string;
    name: string;
    readiness: number;
    confidence: string;
    etaText: string;
  } | null>(null);

  const [layersVisible, setLayersVisible] = useState({
    routes: true,
    hospitals: true,
    traffic: mode !== 'family',
    flood: true,
    ambulances: true,
    buildings: mode !== 'family' && !reduceEffects,
  });

  // Compute primary & backup routes
  const { primaryCoords, backupCoords } = useMemo(() => {
    const areaPrefix = activeCase?.locationName.split(' ')[0].toLowerCase() ?? 'ghatkopar';
    const targetPrimaryId = forceNearestBaseline
      ? activeCase?.baselineNearestHospitalId ?? 'hosp-a'
      : activeCase?.primaryHospitalId ?? 'hosp-b';
    const pRoute = getRouteForHospital(areaPrefix, targetPrimaryId);
    const bRoute =
      !forceNearestBaseline && activeCase?.backupHospitalId
        ? getRouteForHospital(areaPrefix, activeCase.backupHospitalId)
        : null;
    return {
      primaryCoords: pRoute.coordinates,
      backupCoords: bRoute ? bRoute.coordinates : [],
    };
  }, [activeCase, forceNearestBaseline]);

  // Listen to browser online/offline transitions
  useEffect(() => {
    const onOffline = () => setTileMode('offline');
    const onOnline = () => setTileMode('online');
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  // Optional siren audio lifecycle
  useEffect(() => {
    if (!sirenOn) {
      sirenRef.current?.stop();
      sirenRef.current = null;
      return;
    }
    const synth = new SynthSiren();
    synth.start();
    sirenRef.current = synth;
    return () => {
      synth.stop();
      sirenRef.current = null;
    };
  }, [sirenOn]);

  // Helper to push current engine GeoJSON features to MapLibre layers
  const syncGeoJsonData = (map: maplibregl.Map, traveled: LngLat[] = []) => {
    if (!map.getSource('aura-primary-route')) return;

    const primSrc = map.getSource('aura-primary-route') as maplibregl.GeoJSONSource | undefined;
    if (primSrc) {
      primSrc.setData({
        type: 'FeatureCollection',
        features:
          layersVisible.routes && primaryCoords.length > 1
            ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: primaryCoords } }]
            : [],
      });
    }

    const travSrc = map.getSource('aura-traveled-route') as maplibregl.GeoJSONSource | undefined;
    if (travSrc) {
      travSrc.setData({
        type: 'FeatureCollection',
        features:
          layersVisible.routes && traveled.length > 1
            ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: traveled } }]
            : [],
      });
    }

    const backSrc = map.getSource('aura-backup-route') as maplibregl.GeoJSONSource | undefined;
    if (backSrc) {
      backSrc.setData({
        type: 'FeatureCollection',
        features:
          layersVisible.routes && backupCoords.length > 1
            ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: backupCoords } }]
            : [],
      });
    }

    // Simulated Mumbai arterial traffic coloring
    const trafficSrc = map.getSource('aura-traffic') as maplibregl.GeoJSONSource | undefined;
    if (trafficSrc) {
      const mult = getHourlyMultiplier(hourOfDay) * (isRaining ? 1.18 : 1.0);
      const features: GeoJSON.Feature[] = layersVisible.traffic
        ? Object.values(BUNDLED_ROUTES).map((r, idx) => {
            const segLoad = mult * (idx % 2 === 0 ? 1.05 : 0.88);
            const color =
              segLoad >= 2.0
                ? '#991B1B'
                : segLoad >= 1.65
                  ? '#FF3D57'
                  : segLoad >= 1.3
                    ? '#FFB020'
                    : '#2EE59D';
            return {
              type: 'Feature',
              properties: { color },
              geometry: { type: 'LineString', coordinates: r.coordinates },
            };
          })
        : [];
      trafficSrc.setData({ type: 'FeatureCollection', features });
    }

    // Flood hotspots 3D volumes (ONLY shown in heavyRain or floodAlert)
    const floodSrc = map.getSource('aura-flood-zones') as maplibregl.GeoJSONSource | undefined;
    if (floodSrc) {
      const features: GeoJSON.Feature[] =
        isRaining && layersVisible.flood
          ? floodSpots.map((spot) => ({
              type: 'Feature',
              properties: {
                id: spot.id,
                flooded: spot.flooded,
                heightMeters: spot.flooded ? 130 * spot.severityWeight : 55 * spot.severityWeight,
              },
              geometry: {
                type: 'Polygon',
                coordinates: [makePolygonCircle(spot.lng, spot.lat, spot.flooded ? spot.radiusMeters * 1.25 : spot.radiusMeters, 18)],
              },
            }))
          : [];
      floodSrc.setData({ type: 'FeatureCollection', features });
    }

    if (map.getLayer('aura-flood-volumes')) {
      const vis = isRaining && layersVisible.flood ? 'visible' : 'none';
      map.setLayoutProperty('aura-flood-volumes', 'visibility', vis);
      map.setLayoutProperty('aura-flood-rings', 'visibility', vis);
    }

    // Hospital 3D beacons
    const hospSrc = map.getSource('aura-hospital-beacons') as maplibregl.GeoJSONSource | undefined;
    if (hospSrc) {
      const evalById = new Map(evaluation.ranked.map((r) => [r.hospital.id, r]));
      const features: GeoJSON.Feature[] = layersVisible.hospitals
        ? hospitals.map((h) => {
            const ranked = evalById.get(h.id);
            const score = ranked?.evaluation.readinessScore ?? (h.feedStatus === 'live' ? 78 : 52);
            const eligible = ranked?.evaluation.eligible ?? true;
            const color =
              h.feedStatus === 'none' && !ranked?.evaluation.bottleneckConfirmed
                ? '#64748B'
                : !eligible || score < 45
                  ? '#FF3D57'
                  : score < 75
                    ? '#FFB020'
                    : '#2EE59D';
            return {
              type: 'Feature',
              properties: {
                id: h.id,
                color,
                heightMeters: 80 + score * 3.4,
              },
              geometry: {
                type: 'Polygon',
                coordinates: [makePolygonCircle(h.lng, h.lat, 85, 6)],
              },
            };
          })
        : [];
      hospSrc.setData({ type: 'FeatureCollection', features });
    }

    if (map.getLayer('buildings-3d')) {
      const showBldgs = layersVisible.buildings && quality !== 'low' && mode !== 'family';
      map.setLayoutProperty('buildings-3d', 'visibility', showBldgs ? 'visible' : 'none');
      map.setLayerZoomRange('buildings-3d', quality === 'medium' ? 13.5 : 11.8, 24);
    }
  };

  // Initialize MapLibre GL map once
  useEffect(() => {
    if (!webglOk || !containerRef.current) return;
    ensurePmtilesProtocol();

    const origin = window.location.origin;
    prevStyleKeyRef.current = `${theme}:${tileMode}`;
    const style = buildAuraMapStyle({ theme, tileMode, origin });
    const startReduced =
      reduceEffects ||
      skipIntroFlyIn ||
      mode === 'family' ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style,
        center: mode === 'crew' ? [72.899, 19.078] : [72.866, 19.04],
        zoom: startReduced ? (mode === 'family' ? 12.0 : 12.35) : 10.6,
        pitch: startReduced ? (mode === 'family' ? 0 : 58) : 0,
        bearing: mode === 'family' ? 0 : -20,
        maxPitch: 70,
        attributionControl: false,
        interactive: mode !== 'hero',
      });
    } catch {
      setWebglOk(false);
      return;
    }

    mapRef.current = map;

    map.on('error', (ev) => {
      const msg = String(ev?.error?.message ?? '');
      // Auto-fall back from OpenFreeMap online tiles to bundled Mumbai PMTiles on any network/tile failure
      if (
        tileModeRef.current === 'online' &&
        (msg.includes('openfreemap') ||
          msg.includes('Failed to fetch') ||
          msg.includes('NetworkError') ||
          msg.includes('AJAXError') ||
          msg.includes('status') ||
          msg.includes('tile'))
      ) {
        console.warn('[AURA Map] Online tile error; switching to bundled Mumbai PMTiles:', msg || ev?.error);
        tileModeRef.current = 'offline';
        setTileMode('offline');
      } else if (
        tileModeRef.current === 'offline' &&
        (msg.includes('pmtiles') ||
          msg.includes('content-length') ||
          msg.includes('Byte Serving') ||
          msg.includes('Invalid PMTiles') ||
          msg.includes('Failed to fetch') ||
          msg.includes('NetworkError') ||
          msg.includes('416') ||
          msg.includes('404'))
      ) {
        console.error('[AURA Map] Bundled Mumbai PMTiles error:', ev?.error ?? msg);
        setWebglOk(false);
      } else if (ev?.error) {
        console.error('[AURA Map] MapLibre error:', ev.error);
      }
    });

    map.on('load', () => {
      addAuraLayers(map, weatherMode);
      syncGeoJsonData(map);
      setMapReady(true);

      // 6-second cinematic fly-in on first load of Command Center (skipped if reduced motion)
      if (!startReduced && (mode === 'command' || mode === 'chaos')) {
        map.easeTo({
          center: [72.866, 19.04],
          zoom: 12.35,
          pitch: 58,
          bearing: -20,
          duration: 5200,
          easing: (t) => 1 - Math.pow(1 - t, 3),
        });
      }
    });

    // Fallback: if online OpenFreeMap hasn't loaded within 4s, switch to local Mumbai PMTiles
    const loadTimeout = window.setTimeout(() => {
      if (!map.loaded() && tileModeRef.current === 'online') {
        console.warn('[AURA Map] Online OpenFreeMap timed out; switching to bundled Mumbai PMTiles.');
        tileModeRef.current = 'offline';
        setTileMode('offline');
      }
    }, 4000);

    map.on('rotate', () => setBearing(map.getBearing()));
    map.on('dragstart', () => {
      if (chaseCam) setChasePaused(true);
    });

    return () => {
      window.clearTimeout(loadTimeout);
      for (const item of ambMarkersRef.current.values()) {
        item.marker.remove();
        item.root.unmount();
      }
      ambMarkersRef.current.clear();
      for (const item of hospMarkersRef.current.values()) {
        item.marker.remove();
        item.root.unmount();
      }
      hospMarkersRef.current.clear();
      pnrMarkerRef.current?.remove();
      pnrMarkerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
    // Intentionally initialize once and react to theme/tileMode via setStyle below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [webglOk]);

  // Swap style smoothly ONLY when theme or tileMode actually changes after mount
  useEffect(() => {
    const map = mapRef.current;
    const key = `${theme}:${tileMode}`;
    if (!map || prevStyleKeyRef.current === key) return;
    prevStyleKeyRef.current = key;
    let cancelled = false;
    const style = buildAuraMapStyle({ theme, tileMode, origin: window.location.origin });
    const restoreLayers = () => {
      if (cancelled) return;
      addAuraLayers(map, weatherMode);
      syncGeoJsonData(map);
      setMapReady(true);
    };
    const onStyleData = () => {
      requestAnimationFrame(restoreLayers);
    };
    // Attach before setStyle so synchronous inline-style styledata events are never missed
    map.once('styledata', onStyleData);
    map.setStyle(style, { diff: false });
    return () => {
      cancelled = true;
      map.off('styledata', onStyleData);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme, tileMode]);

  // Sync GeoJSON data whenever simulation state / weather / layers change
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    syncGeoJsonData(map);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, hospitals, floodSpots, primaryCoords, backupCoords, hourOfDay, weatherMode, layersVisible, quality, evaluation]);

  // Sync Hospital HTML Confidence Rings & PNR Flag Marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const evalById = new Map(evaluation.ranked.map((r) => [r.hospital.id, r]));
    const primaryId = forceNearestBaseline
      ? activeCase?.baselineNearestHospitalId
      : activeCase?.primaryHospitalId;

    for (const h of hospitals) {
      if (!layersVisible.hospitals) {
        hospMarkersRef.current.get(h.id)?.marker.remove();
        hospMarkersRef.current.get(h.id)?.root.unmount();
        hospMarkersRef.current.delete(h.id);
        continue;
      }

      const ranked = evalById.get(h.id);
      const band = ranked?.evaluation.confidenceBand ?? (h.feedStatus === 'live' ? 'high' : 'low');
      const score = ranked?.evaluation.readinessScore ?? (h.feedStatus === 'live' ? 78 : 50);
      const isPrimary = h.id === primaryId;
      const isSelected = h.id === selectedHospitalId;
      const borderStyle = band === 'high' ? 'solid' : band === 'medium' ? 'dashed' : 'dotted';
      const color =
        score >= 75 ? '#2EE59D' : score >= 45 ? '#FFB020' : '#FF3D57';

      let rec = hospMarkersRef.current.get(h.id);
      if (!rec) {
        const el = document.createElement('div');
        const root = createRoot(el);
        const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
          .setLngLat([h.lng, h.lat])
          .addTo(map);
        rec = { marker, root };
        hospMarkersRef.current.set(h.id, rec);
      }

      rec.marker.setLngLat([h.lng, h.lat]);
      rec.root.render(
        <button
          type="button"
          onClick={() => {
            selectHospital(h.id);
            onSelectHospital?.(h.id);
          }}
          onMouseEnter={() =>
            setHoverHospital({
              id: h.id,
              name: h.shortLabel,
              readiness: score,
              confidence: band.toUpperCase(),
              etaText: ranked ? `${ranked.eta.rangeMin[0]}–${ranked.eta.rangeMin[1]}m` : 'SIM',
            })
          }
          onMouseLeave={() => setHoverHospital(null)}
          className="relative flex flex-col items-center cursor-pointer focus:outline-none group"
          aria-label={`${h.shortLabel}, readiness estimate ${score} of 100`}
        >
          {isPrimary && (
            <span className="absolute -inset-2 rounded-full border-2 border-pulse/70 animate-ping pointer-events-none" />
          )}
          <span
            className="w-8 h-8 rounded-full flex items-center justify-center bg-surface/90 shadow-lg transition-transform group-hover:scale-110"
            style={{
              borderWidth: isSelected ? 3 : 2,
              borderStyle,
              borderColor: color,
            }}
          >
            <span className="text-[11px] font-mono font-bold text-text tabular-nums">{score}</span>
          </span>
          <span className="mt-0.5 px-1.5 py-0.5 rounded bg-surface/90 border border-[var(--border-subtle)] text-[10px] font-semibold text-text whitespace-nowrap shadow">
            {h.shortLabel}
          </span>
        </button>,
      );
    }

    // PNR Flag Marker (Dadar TT junction) when active
    if (activeCase?.pnrTriggered && !forceNearestBaseline) {
      if (!pnrMarkerRef.current) {
        const el = document.createElement('div');
        el.className = 'flex flex-col items-center pointer-events-none';
        el.innerHTML = `<div class="px-2 py-0.5 rounded-full bg-warn text-black font-mono text-[10px] font-bold shadow-lg animate-bounce">🚩 PNR · ${activeCase.pnrJunctionName}</div>`;
        pnrMarkerRef.current = new maplibregl.Marker({ element: el, anchor: 'bottom' })
          .setLngLat([72.8535, 19.0222])
          .addTo(map);
      }
    } else {
      pnrMarkerRef.current?.remove();
      pnrMarkerRef.current = null;
    }
  }, [mapReady, hospitals, evaluation, activeCase, forceNearestBaseline, selectedHospitalId, layersVisible.hospitals, selectHospital, onSelectHospital]);

  // Smooth rAF animation loop: drives moving ambulances, FPS quality auto-drop, Hero orbit & Chase Cam
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    let rafId = 0;
    let lastTs = performance.now();
    let lowFpsDuration = 0;

    // Seed initial progress values from store
    for (const amb of ambulances) {
      const existing = ambMarkersRef.current.get(amb.id);
      if (existing) {
        existing.progress = amb.progress;
      }
    }

    const tick = (now: number) => {
      if (document.hidden) {
        lastTs = now;
        rafId = requestAnimationFrame(tick);
        return;
      }

      const dtSec = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;

      // Dynamic quality drop if FPS < 40 for 3 continuous seconds
      if (dtSec > 0.025) {
        lowFpsDuration += dtSec;
        if (lowFpsDuration > 3 && quality === 'high') {
          setQuality('medium');
          lowFpsDuration = 0;
        }
      } else {
        lowFpsDuration = Math.max(0, lowFpsDuration - dtSec * 0.5);
      }

      // Hero gentle camera orbit
      if (mode === 'hero' && !reduceEffects) {
        map.setBearing((map.getBearing() + dtSec * 3.5) % 360);
      }

      const mult = getHourlyMultiplier(hourOfDay);
      const rainFactor = weatherMode === 'floodAlert' ? 0.62 : weatherMode === 'heavyRain' ? 0.78 : 1.0;

      for (const amb of ambulances) {
        if (!layersVisible.ambulances) {
          ambMarkersRef.current.get(amb.id)?.marker.remove();
          ambMarkersRef.current.get(amb.id)?.root.unmount();
          ambMarkersRef.current.delete(amb.id);
          continue;
        }

        const routeObj =
          (amb.routeKey && BUNDLED_ROUTES[amb.routeKey]) ||
          (amb.caseId === activeCase?.id && primaryCoords.length > 1
            ? { coordinates: primaryCoords, distanceKm: 8 }
            : null);

        const coords: LngLat[] = routeObj ? routeObj.coordinates : [[amb.lng, amb.lat]];
        let rec = ambMarkersRef.current.get(amb.id);

        if (!rec) {
          const el = document.createElement('div');
          const root = createRoot(el);
          const marker = new maplibregl.Marker({
            element: el,
            anchor: 'center',
            rotationAlignment: 'map',
            pitchAlignment: 'map',
          })
            .setLngLat([amb.lng, amb.lat])
            .addTo(map);
          rec = { marker, root, bearing: amb.bearing, progress: amb.progress };
          ambMarkersRef.current.set(amb.id, rec);
        }

        let posLng = amb.lng;
        let posLat = amb.lat;
        let inFlood = false;
        let traveled: LngLat[] = [];

        if (amb.status === 'en_route' && coords.length > 1 && !reduceEffects) {
          const interpBefore = interpolateAlongRoute(coords, rec.progress);
          // Check proximity to active flooded BMC spots for realistic segment slowdown!
          for (const f of floodSpots) {
            if (isRaining && f.flooded) {
              const d = Math.hypot(interpBefore.lng - f.lng, interpBefore.lat - f.lat);
              if (d < 0.011) inFlood = true;
            }
          }
          const floodMult = inFlood ? 0.45 : 1.0;
          const speedRatio = (1 / Math.max(0.9, mult)) * rainFactor * floodMult * assumptions.ambulanceSpeedFactor;
          // Loop gracefully along route so stage demo always feels alive
          rec.progress = (rec.progress + dtSec * 0.032 * speedRatio) % 0.98;
          const interp = interpolateAlongRoute(coords, rec.progress);
          posLng = interp.lng;
          posLat = interp.lat;
          traveled = interp.traveledCoords;
          rec.bearing = smoothAngle(rec.bearing, interp.bearing, Math.min(1, dtSec * 6));
        }

        rec.marker.setLngLat([posLng, posLat]);
        rec.marker.setRotation(rec.bearing);

        const isSelectedAmb = amb.caseId === activeCase?.id;
        if (isSelectedAmb && traveled.length > 1) {
          const travSrc = map.getSource('aura-traveled-route') as maplibregl.GeoJSONSource | undefined;
          travSrc?.setData({
            type: 'FeatureCollection',
            features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: traveled } }],
          });
        }

        // Smooth Chase Cam tracking without jitter
        if (isSelectedAmb && chaseCam && !chasePaused && !reduceEffects) {
          map.easeTo({
            center: [posLng, posLat],
            pitch: 65,
            zoom: 15.6,
            bearing: rec.bearing,
            duration: 160,
            animate: true,
          });
        }

        rec.root.render(
          <div
            onClick={() => {
              if (amb.caseId) {
                selectCase(amb.caseId);
                onSelectCase?.(amb.caseId);
              }
              map.flyTo({ center: [posLng, posLat], zoom: 14.5, pitch: is3D ? 58 : 0, duration: 900 });
            }}
          >
            <AmbulanceMarkerSvg
              callsign={amb.callsign}
              operator={amb.operator}
              selected={isSelectedAmb}
              isRaining={isRaining}
              inFloodZone={inFlood}
              offlineMode={amb.offlineMode}
              bearing={rec.bearing}
            />
          </div>,
        );
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [mapReady, ambulances, activeCase, primaryCoords, floodSpots, hourOfDay, weatherMode, isRaining, assumptions.ambulanceSpeedFactor, layersVisible.ambulances, chaseCam, chasePaused, reduceEffects, quality, mode, is3D, selectCase, onSelectCase]);

  const toggle2D3D = () => {
    const next = !is3D;
    setIs3D(next);
    mapRef.current?.easeTo({ pitch: next ? 58 : 0, duration: 650 });
  };

  const resetNorth = () => {
    mapRef.current?.easeTo({ bearing: 0, duration: 500 });
  };

  const recentreAmbulance = () => {
    setChasePaused(false);
    const activeAmb = ambulances.find((a) => a.caseId === activeCase?.id) ?? ambulances[0];
    const rec = activeAmb ? ambMarkersRef.current.get(activeAmb.id) : null;
    const lngLat = rec?.marker.getLngLat() ?? { lng: activeAmb?.lng ?? 72.89, lat: activeAmb?.lat ?? 19.07 };
    mapRef.current?.flyTo({
      center: [lngLat.lng, lngLat.lat],
      zoom: chaseCam ? 15.6 : 13.8,
      pitch: is3D ? 60 : 0,
      duration: 900,
    });
  };

  const toggleFullscreen = async () => {
    if (!wrapperRef.current) return;
    if (!document.fullscreenElement) {
      await wrapperRef.current.requestFullscreen?.();
      setIsFullscreen(true);
    } else {
      await document.exitFullscreen?.();
      setIsFullscreen(false);
    }
  };

  const searchSuggestions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const items = [
      ...hospitals.map((h) => ({ label: h.shortLabel, sub: h.area, lng: h.lng, lat: h.lat, kind: 'hospital' as const })),
      ...floodSpots.map((f) => ({ label: `🌊 ${f.name}`, sub: `Ward ${f.ward}`, lng: f.lng, lat: f.lat, kind: 'flood' as const })),
      ...SEARCH_AREAS.map((a) => ({ label: a.label, sub: 'Mumbai corridor', lng: a.lng, lat: a.lat, kind: 'area' as const })),
    ];
    if (!q) return items.slice(0, 6);
    return items.filter((i) => `${i.label} ${i.sub}`.toLowerCase().includes(q)).slice(0, 6);
  }, [searchQuery, hospitals, floodSpots]);

  // Fallback to static SVG basemap if WebGL unavailable
  if (!webglOk) {
    return (
      <div ref={wrapperRef} className={`relative w-full h-full min-h-[380px] ${className}`}>
        <MumbaiFallbackSvg
          hospitals={hospitals}
          floodSpots={floodSpots}
          ambulances={ambulances}
          primaryRoute={primaryCoords}
          backupRoute={backupCoords}
          selectedHospitalId={selectedHospitalId}
          isRaining={isRaining}
          onSelectHospital={(id) => {
            selectHospital(id);
            onSelectHospital?.(id);
          }}
        />
      </div>
    );
  }

  return (
    <div
      ref={wrapperRef}
      className={`relative w-full h-full min-h-[360px] rounded-2xl overflow-hidden border border-[var(--border-subtle)] bg-bg ${className}`}
    >
      {/* MapLibre WebGL Container */}
      <div ref={containerRef} className="w-full h-full" />

      {/* Atmospheric Horizon Haze (stormy grey-blue in heavyRain/floodAlert, calm in clear) */}
      {mode !== 'family' && (
        <div
          className="absolute inset-x-0 top-0 h-24 pointer-events-none transition-colors duration-700"
          style={{
            background: isRaining
              ? 'linear-gradient(180deg, rgba(30, 58, 138, 0.42) 0%, transparent 100%)'
              : theme === 'dark'
                ? 'linear-gradient(180deg, rgba(7, 11, 20, 0.55) 0%, transparent 100%)'
                : 'linear-gradient(180deg, rgba(226, 232, 240, 0.48) 0%, transparent 100%)',
          }}
        />
      )}

      {/* Top-Left Floating Local Search + Layer Chips (hidden in compact crew/family/hero views) */}
      {mode !== 'hero' && mode !== 'family' && mode !== 'crew' && (
        <div className="absolute top-3 left-3 right-16 z-10 flex flex-col gap-2 pointer-events-none">
          <div className="flex flex-wrap items-center gap-2">
            {/* Local Search Box (no external geocoding) */}
            <div className="relative pointer-events-auto w-60 sm:w-64">
              <div className="glass-card rounded-xl flex items-center gap-2 px-2.5 py-1.5">
                <Search className="w-3.5 h-3.5 text-pulse shrink-0" />
                <input
                  type="text"
                  value={searchQuery}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search Mumbai hospital / flood..."
                  aria-label="Search bundled Mumbai locations"
                  className="w-full bg-transparent text-xs text-text placeholder:text-muted focus:outline-none"
                />
              </div>
              {searchFocused && searchSuggestions.length > 0 && (
                <div className="absolute top-full left-0 right-0 mt-1 glass-luminous rounded-xl p-1 z-20 max-h-52 overflow-y-auto">
                  {searchSuggestions.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      onMouseDown={() => {
                        setSearchQuery(item.label);
                        mapRef.current?.flyTo({
                          center: [item.lng, item.lat],
                          zoom: 14.5,
                          pitch: is3D ? 58 : 0,
                          duration: 900,
                        });
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-pulse/15 text-xs flex items-center justify-between gap-2"
                    >
                      <span className="font-medium text-text truncate">{item.label}</span>
                      <span className="text-[10px] font-mono text-muted shrink-0">{item.sub}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Layer Toggle Chips */}
            <div className="pointer-events-auto hidden md:flex items-center gap-1 flex-wrap">
              {(
                [
                  ['routes', 'Routes'],
                  ['hospitals', 'Hospitals'],
                  ['traffic', 'Traffic (SIM)'],
                  ['flood', 'Flood'],
                  ['ambulances', 'Ambulances'],
                  ['buildings', '3D Buildings'],
                ] as const
              ).map(([key, label]) => {
                const active = layersVisible[key];
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setLayersVisible((prev) => ({ ...prev, [key]: !prev[key] }))}
                    aria-pressed={active}
                    className={`px-2 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                      active
                        ? 'glass-luminous text-pulse border-pulse/40'
                        : 'bg-surface/75 text-muted border-[var(--border-subtle)] hover:text-text'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Tile mode + Traffic SIM Legend */}
          <div className="flex items-center gap-2 pointer-events-auto self-start">
            <button
              type="button"
              onClick={() => setTileMode((m) => (m === 'online' ? 'offline' : 'online'))}
              className="glass-card rounded-lg px-2 py-1 text-[10px] font-mono flex items-center gap-1.5 text-muted hover:text-text"
              title="Toggle between OpenFreeMap online tiles and bundled Mumbai offline PMTiles"
            >
              <Layers className="w-3 h-3 text-pulse" />
              <span>{tileMode === 'offline' ? 'Offline PMTiles (Mumbai)' : 'OpenFreeMap 3D'}</span>
            </button>
            <div className="hidden sm:flex items-center gap-1.5 glass-card rounded-lg px-2 py-1 text-[10px]">
              <span className="w-2 h-2 rounded-full bg-go" />
              <span className="w-2 h-2 rounded-full bg-warn" />
              <span className="w-2 h-2 rounded-full bg-emergency" />
              <span className="text-muted">Traffic</span>
              <SimChip />
            </div>
          </div>
        </div>
      )}

      {/* Hover Hospital Glass Tooltip */}
      {hoverHospital && mode !== 'hero' && (
        <div className="absolute top-20 right-16 z-20 glass-luminous rounded-xl px-3 py-2 text-xs pointer-events-none max-w-[220px]">
          <div className="font-semibold text-text">{hoverHospital.name}</div>
          <div className="font-mono text-[11px] text-pulse mt-0.5 tabular-nums">
            Readiness {hoverHospital.readiness}/100 (SIM) · {hoverHospital.confidence}
          </div>
          <div className="text-[11px] text-muted mt-0.5">ETA: {hoverHospital.etaText}</div>
        </div>
      )}

      {/* Chase Cam Resume Banner if manually dragged */}
      {chaseCam && chasePaused && (
        <button
          type="button"
          onClick={recentreAmbulance}
          className="absolute top-3 left-1/2 -translate-x-1/2 z-20 px-3 py-1.5 rounded-full bg-pulse text-black font-semibold text-xs shadow-lg hover:brightness-110"
        >
          Resume follow ambulance
        </button>
      )}

      {/* Bottom-Right Google-Maps-Style 3D Controls */}
      {mode !== 'hero' && (
        <div className="absolute bottom-8 right-3 z-10 flex flex-col gap-1.5">
          {mode !== 'family' && (
            <>
              <button
                type="button"
                onClick={toggle2D3D}
                className="glass-luminous w-10 h-10 rounded-xl font-mono text-xs font-bold text-text hover:text-pulse flex items-center justify-center"
                title="Toggle 2D / 3D City Tilt"
              >
                {is3D ? '3D' : '2D'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setChaseCam((c) => !c);
                  setChasePaused(false);
                }}
                aria-pressed={chaseCam}
                className={`w-10 h-10 rounded-xl flex items-center justify-center border transition-colors ${
                  chaseCam ? 'bg-pulse text-black border-pulse' : 'glass-card text-text hover:text-pulse'
                }`}
                title="Toggle Chase Cam"
              >
                <Navigation className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setSirenOn((s) => !s)}
                aria-pressed={sirenOn}
                className={`w-10 h-10 rounded-xl flex items-center justify-center border transition-colors ${
                  sirenOn ? 'bg-emergency text-white border-emergency' : 'glass-card text-muted hover:text-text'
                }`}
                title="Toggle synthesised Doppler siren (off by default)"
              >
                {sirenOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={recentreAmbulance}
            className="glass-card w-10 h-10 rounded-xl flex items-center justify-center text-text hover:text-pulse"
            title="Recentre on active ambulance"
          >
            <Crosshair className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={resetNorth}
            className="glass-card w-10 h-10 rounded-xl flex items-center justify-center text-text hover:text-pulse"
            title="Reset North"
          >
            <Compass className="w-4 h-4 transition-transform" style={{ transform: `rotate(${-bearing}deg)` }} />
          </button>
          <div className="glass-card rounded-xl flex flex-col overflow-hidden">
            <button
              type="button"
              onClick={() => mapRef.current?.zoomIn({ duration: 250 })}
              className="w-10 h-8 text-sm font-bold hover:bg-elevated/80 border-b border-[var(--border-subtle)]"
              aria-label="Zoom in"
            >
              +
            </button>
            <button
              type="button"
              onClick={() => mapRef.current?.zoomOut({ duration: 250 })}
              className="w-10 h-8 text-sm font-bold hover:bg-elevated/80"
              aria-label="Zoom out"
            >
              −
            </button>
          </div>
          <button
            type="button"
            onClick={toggleFullscreen}
            className="glass-card w-10 h-10 rounded-xl flex items-center justify-center text-text hover:text-pulse"
            title="Toggle fullscreen"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      )}

      {/* Required OpenFreeMap + OpenMapTiles + OSM Attribution */}
      <div className="absolute bottom-1.5 right-2 z-10 px-2 py-0.5 rounded bg-surface/80 text-[10px] text-muted pointer-events-auto">
        <a href="https://openfreemap.org" target="_blank" rel="noreferrer" className="hover:underline">
          OpenFreeMap
        </a>{' '}
        · ©{' '}
        <a href="https://www.openmaptiles.org/" target="_blank" rel="noreferrer" className="hover:underline">
          OpenMapTiles
        </a>{' '}
        · Data ©{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="hover:underline">
          OpenStreetMap contributors
        </a>
      </div>
    </div>
  );
};
