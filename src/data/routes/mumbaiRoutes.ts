export type LngLat = [number, number];

export interface BundledRoute {
  id: string;
  fromLabel: string;
  hospitalId: string;
  /** [lng, lat] polyline coordinates along Mumbai arterial corridors */
  coordinates: LngLat[];
  distanceKm: number;
  passesThroughFloodIds: string[];
  hasUnderpassTunnelSegment?: boolean;
}

/** Pre-computed Mumbai arterial route geometries so offline/stage demo never fails. */
export const BUNDLED_ROUTES: Record<string, BundledRoute> = {
  'ghatkopar->hosp-a': {
    id: 'ghatkopar->hosp-a',
    fromLabel: 'Ghatkopar East (LBS / Pant Nagar)',
    hospitalId: 'hosp-a',
    distanceKm: 4.1,
    passesThroughFloodIds: ['flood-kurla'],
    coordinates: [
      [72.9082, 19.086],
      [72.9012, 19.0828],
      [72.8945, 19.0794],
      [72.8895, 19.0772],
      [72.8861, 19.0764],
    ],
  },
  'ghatkopar->hosp-b': {
    id: 'ghatkopar->hosp-b',
    fromLabel: 'Ghatkopar East (Eastern Express -> Dadar TT -> Hindmata -> Parel)',
    hospitalId: 'hosp-b',
    distanceKm: 9.2,
    passesThroughFloodIds: ['flood-sion', 'flood-dadar-tt', 'flood-hindmata'],
    hasUnderpassTunnelSegment: true,
    coordinates: [
      [72.9082, 19.086],
      [72.8942, 19.0731],
      [72.8781, 19.0558],
      [72.863, 19.0402], // Sion Gandhi Market
      [72.8535, 19.0222], // Dadar TT (PNR Junction)
      [72.8479, 19.0067], // Hindmata Junction
      [72.8452, 19.0092], // Hospital B
    ],
  },
  'ghatkopar->hosp-c': {
    id: 'ghatkopar->hosp-c',
    fromLabel: 'Ghatkopar East (Sion-Chembur Link)',
    hospitalId: 'hosp-c',
    distanceKm: 11.8,
    passesThroughFloodIds: ['flood-chembur'],
    coordinates: [
      [72.9082, 19.086],
      [72.902, 19.075],
      [72.8965, 19.0672],
      [72.8915, 19.0575],
      [72.8856, 19.0468],
    ],
  },
  'dadar->hosp-kem': {
    id: 'dadar->hosp-kem',
    fromLabel: 'Dadar West',
    hospitalId: 'hosp-kem',
    distanceKm: 3.4,
    passesThroughFloodIds: ['flood-hindmata'],
    coordinates: [
      [72.8398, 19.021],
      [72.8435, 19.013],
      [72.845, 19.007],
      [72.8414, 19.0019],
    ],
  },
  'andheri->hosp-lilavati': {
    id: 'andheri->hosp-lilavati',
    fromLabel: 'Andheri West (WEH / Milan Subway)',
    hospitalId: 'hosp-lilavati',
    distanceKm: 8.6,
    passesThroughFloodIds: ['flood-andheri', 'flood-milan'],
    hasUnderpassTunnelSegment: true,
    coordinates: [
      [72.8465, 19.1197],
      [72.8438, 19.103],
      [72.8404, 19.0853], // Milan Subway
      [72.8355, 19.069],
      [72.8292, 19.0512], // Lilavati Bandra
    ],
  },
  'mulund->hosp-fortis': {
    id: 'mulund->hosp-fortis',
    fromLabel: 'Bhandup / Mulund Link',
    hospitalId: 'hosp-fortis',
    distanceKm: 4.5,
    passesThroughFloodIds: [],
    coordinates: [
      [72.937, 19.142],
      [72.9395, 19.1495],
      [72.9412, 19.1604],
    ],
  },
};

export function getRouteForHospital(originArea: string, hospitalId: string): BundledRoute {
  const key = `${originArea.toLowerCase()}->${hospitalId}`;
  if (BUNDLED_ROUTES[key]) return BUNDLED_ROUTES[key];
  const byHospital = Object.values(BUNDLED_ROUTES).find((r) => r.hospitalId === hospitalId);
  if (byHospital) return byHospital;
  return BUNDLED_ROUTES['ghatkopar->hosp-b'];
}
