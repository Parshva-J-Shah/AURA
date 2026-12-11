/**
 * Simulated hourly traffic congestion calibration loosely inspired by TomTom Mumbai 2025
 * (rush-hour average speed ~17.6 km/h, evening ~103% congestion / roughly double free-flow).
 * Labelled SIM everywhere in UI.
 */
export const CONGESTION_BY_HOUR: readonly {
  hour: number;
  label: string;
  multiplier: number;
  congestionPct: number;
}[] = [
  { hour: 0, label: '00:00', multiplier: 1.05, congestionPct: 8 },
  { hour: 1, label: '01:00', multiplier: 1.02, congestionPct: 5 },
  { hour: 2, label: '02:00', multiplier: 1.0, congestionPct: 4 },
  { hour: 3, label: '03:00', multiplier: 1.0, congestionPct: 4 },
  { hour: 4, label: '04:00', multiplier: 1.02, congestionPct: 6 },
  { hour: 5, label: '05:00', multiplier: 1.08, congestionPct: 12 },
  { hour: 6, label: '06:00', multiplier: 1.18, congestionPct: 22 },
  { hour: 7, label: '07:00', multiplier: 1.35, congestionPct: 38 },
  { hour: 8, label: '08:00', multiplier: 1.68, congestionPct: 68 },
  { hour: 9, label: '09:00', multiplier: 1.88, congestionPct: 86 },
  { hour: 10, label: '10:00', multiplier: 1.92, congestionPct: 92 },
  { hour: 11, label: '11:00', multiplier: 1.78, congestionPct: 78 },
  { hour: 12, label: '12:00', multiplier: 1.66, congestionPct: 66 },
  { hour: 13, label: '13:00', multiplier: 1.62, congestionPct: 62 },
  { hour: 14, label: '14:00', multiplier: 1.58, congestionPct: 58 },
  { hour: 15, label: '15:00', multiplier: 1.64, congestionPct: 64 },
  { hour: 16, label: '16:00', multiplier: 1.76, congestionPct: 76 },
  { hour: 17, label: '17:00', multiplier: 1.94, congestionPct: 94 },
  { hour: 18, label: '18:00', multiplier: 2.03, congestionPct: 103 },
  { hour: 19, label: '19:00', multiplier: 2.08, congestionPct: 108 },
  { hour: 20, label: '20:00', multiplier: 1.95, congestionPct: 95 },
  { hour: 21, label: '21:00', multiplier: 1.65, congestionPct: 65 },
  { hour: 22, label: '22:00', multiplier: 1.38, congestionPct: 38 },
  { hour: 23, label: '23:00', multiplier: 1.18, congestionPct: 18 },
];

export function getHourlyMultiplier(hour: number): number {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  return CONGESTION_BY_HOUR[h]?.multiplier ?? 1.5;
}
