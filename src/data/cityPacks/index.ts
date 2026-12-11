export interface CityPackConfig {
  id: 'mumbai' | 'thane' | 'pune' | 'bengaluru';
  name: string;
  status: 'active' | 'config-only';
  center: [number, number];
  defaultZoom: number;
  hospitalsCount: number;
  chronicFloodZonesCount: number;
  rushHourAvgKmh: number;
  notes: string;
}

export const CITY_PACKS: CityPackConfig[] = [
  {
    id: 'mumbai',
    name: 'Greater Mumbai',
    status: 'active',
    center: [72.865, 19.062],
    defaultZoom: 12.2,
    hospitalsCount: 6,
    chronicFloodZonesCount: 8,
    rushHourAvgKmh: 17.6,
    notes: 'Active prototype pack with BMC chronic waterlogging list, illustrative + landmark pins, and TomTom-calibrated hourly multipliers.',
  },
  {
    id: 'thane',
    name: 'Thane / Navi Mumbai',
    status: 'config-only',
    center: [72.9781, 19.2183],
    defaultZoom: 12.0,
    hospitalsCount: 14,
    chronicFloodZonesCount: 11,
    rushHourAvgKmh: 21.4,
    notes: 'Config-only demo pack: matching engine unchanged; requires local ABDM Health Facility Registry capability feed.',
  },
  {
    id: 'pune',
    name: 'Pune Metropolitan',
    status: 'config-only',
    center: [73.8567, 18.5204],
    defaultZoom: 12.0,
    hospitalsCount: 18,
    chronicFloodZonesCount: 9,
    rushHourAvgKmh: 19.2,
    notes: 'Config-only demo pack: swaps coordinates, capability matrix and local monsoon drainage polygons.',
  },
  {
    id: 'bengaluru',
    name: 'Bengaluru Urban',
    status: 'config-only',
    center: [77.5946, 12.9716],
    defaultZoom: 11.8,
    hospitalsCount: 22,
    chronicFloodZonesCount: 16,
    rushHourAvgKmh: 16.8,
    notes: 'Config-only demo pack: Outer Ring Road & Silk Board congestion profile with ABDM HFR schema compatibility.',
  },
];
