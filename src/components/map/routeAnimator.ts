import type { LngLat } from '../../data/routes/mumbaiRoutes';

export interface InterpolatedPoint {
  lng: number;
  lat: number;
  bearing: number;
  traveledCoords: LngLat[];
  remainingCoords: LngLat[];
}

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function toDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

export function computeBearing(from: LngLat, to: LngLat): number {
  const [lon1, lat1] = from.map(toRad);
  const [lon2, lat2] = to.map(toRad);
  const dLon = lon2 - lon1;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function smoothAngle(prevDeg: number, targetDeg: number, alpha: number): number {
  const diff = ((targetDeg - prevDeg + 540) % 360) - 180;
  return (prevDeg + diff * alpha + 360) % 360;
}

function segmentMeters(a: LngLat, b: LngLat): number {
  const R = 6371000;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

/** Distance-based interpolation along a GeoJSON coordinate polyline for t in [0, 1]. */
export function interpolateAlongRoute(coords: LngLat[], t: number): InterpolatedPoint {
  if (coords.length === 0) {
    return { lng: 72.865, lat: 19.062, bearing: 0, traveledCoords: [], remainingCoords: [] };
  }
  if (coords.length === 1) {
    return { lng: coords[0][0], lat: coords[0][1], bearing: 0, traveledCoords: [coords[0]], remainingCoords: [coords[0]] };
  }

  const clamped = Math.max(0, Math.min(1, t));
  const segLens: number[] = [];
  let totalLen = 0;
  for (let i = 0; i < coords.length - 1; i++) {
    const len = Math.max(1, segmentMeters(coords[i], coords[i + 1]));
    segLens.push(len);
    totalLen += len;
  }

  const targetDist = clamped * totalLen;
  let accum = 0;

  for (let i = 0; i < segLens.length; i++) {
    const segLen = segLens[i];
    if (accum + segLen >= targetDist || i === segLens.length - 1) {
      const localT = Math.max(0, Math.min(1, (targetDist - accum) / segLen));
      const start = coords[i];
      const end = coords[i + 1];
      const lng = start[0] + (end[0] - start[0]) * localT;
      const lat = start[1] + (end[1] - start[1]) * localT;
      const pos: LngLat = [lng, lat];
      return {
        lng,
        lat,
        bearing: computeBearing(start, end),
        traveledCoords: [...coords.slice(0, i + 1), pos],
        remainingCoords: [pos, ...coords.slice(i + 1)],
      };
    }
    accum += segLen;
  }

  const last = coords[coords.length - 1];
  return {
    lng: last[0],
    lat: last[1],
    bearing: computeBearing(coords[coords.length - 2], last),
    traveledCoords: coords,
    remainingCoords: [last],
  };
}

/** Synthesised Doppler-style siren via WebAudio (OFF by default, zero audio files). */
export class SynthSiren {
  private ctx: AudioContext | null = null;
  private osc: OscillatorNode | null = null;
  private gain: GainNode | null = null;
  private timer: number | null = null;

  start(): void {
    if (typeof window === 'undefined') return;
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    if (!this.ctx) {
      this.ctx = new Ctx();
      this.osc = this.ctx.createOscillator();
      this.gain = this.ctx.createGain();
      this.osc.type = 'triangle';
      this.osc.frequency.value = 640;
      this.gain.gain.value = 0.035;
      this.osc.connect(this.gain);
      this.gain.connect(this.ctx.destination);
      this.osc.start();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    let high = true;
    this.timer = window.setInterval(() => {
      if (!this.osc || !this.ctx) return;
      const target = high ? 840 : 610;
      this.osc.frequency.exponentialRampToValueAtTime(target, this.ctx.currentTime + 0.35);
      high = !high;
    }, 450);
  }

  stop(): void {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    if (this.gain && this.ctx) {
      this.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
      this.osc = null;
      this.gain = null;
    }
  }
}
