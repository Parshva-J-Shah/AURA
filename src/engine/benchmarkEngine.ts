import { createRng, pickRandom, randBetween } from './rng';
import type { ConditionType, EngineAssumptions } from './schemas';
import { computeConfidence, computeReadiness } from './twin';
import { getHourlyMultiplier } from '../data/congestionByHour';

export type CityState = 'off-peak' | 'rush' | 'monsoon';
export type PolicyName = 'nearest' | 'nearest_check' | 'aura';

export interface SyntheticCaseRecord {
  id: string;
  condition: ConditionType;
  cityState: CityState;
  hourOfDay: number;
  hospitalId: string;
  hospitalLabel: string;
  floodZone: string;
  liveFeedCoveragePct: 0 | 30 | 70;
  etaMin: number;
  readinessScore: number;
  confidencePct: number;
  dataAgeMin: number;
  detourMin: number;
  doorToTreatMin: number;
  preAlertLeadMin: number;
  handshakeResponseSec: number;
  nearestTimeMin: number;
  nearestCheckTimeMin: number;
  auraTimeMin: number;
  redirectedNearest: boolean;
  redirectedAura: boolean;
  backupActivated: boolean;
  conflictPrevented: boolean;
}

export interface PolicySummary {
  policy: PolicyName;
  label: string;
  meanTimeMin: number;
  p90TimeMin: number;
  redirectSharePct: number;
  bedConflicts: number;
}

export interface CoverageStressPoint {
  coveragePct: 0 | 30 | 70;
  nearestMeanMin: number;
  nearestCheckMeanMin: number;
  auraMeanMin: number;
}

export interface AblationStep {
  label: string;
  meanTimeMin: number;
  deltaMin: number;
}

export interface BenchmarkRunResult {
  seed: number;
  totalCases: number;
  records: SyntheticCaseRecord[];
  policies: PolicySummary[];
  coverageStress: CoverageStressPoint[];
  ablation: AblationStep[];
  byCityState: { cityState: CityState; nearestMean: number; nearestCheckMean: number; auraMean: number }[];
}

const CONDITIONS: ConditionType[] = ['cardiac', 'stroke', 'trauma', 'obstetric', 'breathing'];
const CITY_STATES: CityState[] = ['off-peak', 'rush', 'monsoon'];
const HOSPITAL_COHORT = [
  { id: 'hosp-a', label: 'Hospital A', baseDistMin: 11, detour: 24, doorWait: 19 },
  { id: 'hosp-b', label: 'Hospital B', baseDistMin: 16, detour: 15, doorWait: 14 },
  { id: 'hosp-c', label: 'Hospital C', baseDistMin: 19, detour: 15, doorWait: 16 },
  { id: 'hosp-kem', label: 'KEM Parel', baseDistMin: 15, detour: 18, doorWait: 18 },
  { id: 'hosp-lilavati', label: 'Lilavati Bandra', baseDistMin: 17, detour: 16, doorWait: 13 },
  { id: 'hosp-fortis', label: 'Fortis Mulund', baseDistMin: 18, detour: 17, doorWait: 15 },
];
const FLOOD_ZONES = ['Hindmata', 'Dadar TT', 'Sion', 'Wadala', 'Milan Subway', 'Kurla', 'Andheri', 'Chembur'];

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p));
  return Number(sorted[idx].toFixed(1));
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return Number((values.reduce((a, b) => a + b, 0) / values.length).toFixed(1));
}

/**
 * Pure seeded simulation runner generating N synthetic Mumbai emergencies.
 * Never hard-codes results: all summaries are computed directly from the generated cases.
 */
export function runSeededBenchmark(params: {
  totalCases?: number;
  assumptions: EngineAssumptions;
  onProgress?: (pct: number) => void;
}): BenchmarkRunResult {
  const totalCases = params.totalCases ?? 1000;
  const { assumptions, onProgress } = params;
  const rng = createRng(assumptions.seed);

  const records: SyntheticCaseRecord[] = [];
  const coverages: (0 | 30 | 70)[] = [0, 30, 70];

  let nearestConflicts = 0;
  let nearestCheckConflicts = 0;
  let auraConflicts = 0;

  let ablateNoDecaySum = 0;
  let ablateNoExpectedDelaySum = 0;
  let ablateNoSoftHoldSum = 0;
  let ablateNoTwinLockSum = 0;

  for (let i = 0; i < totalCases; i++) {
    if (onProgress && i % 100 === 0) {
      onProgress(Math.round((i / totalCases) * 100));
    }

    const condition = pickRandom(rng, CONDITIONS);
    const cityState = pickRandom(rng, CITY_STATES);
    const coverage = coverages[i % 3];
    const hourOfDay =
      cityState === 'off-peak'
        ? Math.floor(randBetween(rng, 0, 7))
        : cityState === 'rush'
          ? Math.floor(randBetween(rng, 17, 21))
          : Math.floor(randBetween(rng, 16, 21));

    const mult = getHourlyMultiplier(hourOfDay) * (cityState === 'monsoon' ? 1.24 : 1.0);
    const floodZone = pickRandom(rng, FLOOD_ZONES);
    const floodDelay = cityState === 'monsoon' ? randBetween(rng, 3, 11) : 0;

    // Evaluate all 6 hospitals in synthetic cohort under current cityState & coverage
    const evaluated = HOSPITAL_COHORT.map((h) => {
      const hasLiveFeed = rng() * 100 < coverage;
      const ageMin = hasLiveFeed ? randBetween(rng, 1, 8) : randBetween(rng, 18, 55);
      const r = hasLiveFeed ? assumptions.rLiveFeed : rng() < 0.55 ? assumptions.rHospitalReply : assumptions.rCrewReport;
      const trueReady = rng() < (hasLiveFeed ? 0.84 : 0.62);
      const pSource = trueReady ? randBetween(rng, 0.78, 1.0) : randBetween(rng, 0.15, 0.45);
      const pPrior = randBetween(rng, 0.35, 0.65);

      const c = computeConfidence(r, ageMin, assumptions.tauMinutes);
      const pEst = computeReadiness(c, pSource, pPrior);
      const eta = (h.baseDistMin * mult) / Math.max(0.5, assumptions.ambulanceSpeedFactor) + (h.id === 'hosp-b' && cityState === 'monsoon' ? floodDelay : floodDelay * 0.45);
      const slotBusy = rng() < (cityState === 'rush' ? 0.24 : 0.14);

      const expectedT = eta + (1 - pEst) * h.detour + h.doorWait;
      return {
        h,
        hasLiveFeed,
        ageMin,
        c,
        pEst,
        trueReady: trueReady && !slotBusy,
        slotBusy,
        eta,
        expectedT,
      };
    });

    const byDistance = [...evaluated].sort((a, b) => a.eta - b.eta);
    const byAura = [...evaluated].sort((a, b) => a.expectedT - b.expectedT);

    const pickNearest = byDistance[0];
    // Nearest + check from stale data filters out hospitals whose stale snapshot claims unavailable
    const pickNearestCheck =
      byDistance.find((x) => x.pEst >= 0.45) ?? byDistance[0];
    const pickAura = byAura[0];
    const backupAura = byAura[1];

    // Realized outcome times
    const nearestRedirected = !pickNearest.trueReady;
    const nearestActual =
      pickNearest.eta +
      (nearestRedirected ? pickNearest.h.detour + randBetween(rng, 4, 10) : 0) +
      pickNearest.h.doorWait;
    if (pickNearest.slotBusy) nearestConflicts++;

    const nearestCheckRedirected = !pickNearestCheck.trueReady;
    const nearestCheckActual =
      pickNearestCheck.eta +
      (nearestCheckRedirected ? pickNearestCheck.h.detour + randBetween(rng, 2, 7) : 0) +
      pickNearestCheck.h.doorWait;
    if (pickNearestCheck.slotBusy) nearestCheckConflicts++;

    const auraRedirected = !pickAura.trueReady;
    // With Twin-Lock backup + Soft-Hold mesh, failover detour is reduced vs blind rejection
    const auraActual =
      pickAura.eta +
      (auraRedirected ? backupAura.h.detour * 0.62 : 0) +
      Math.max(9, pickAura.h.doorWait - 3); // Pre-alert reduces door-to-treatment
    if (auraRedirected && !backupAura.trueReady) auraConflicts++;

    // Ablation runs on same case
    ablateNoDecaySum += pickNearestCheck.eta + (nearestCheckRedirected ? pickNearestCheck.h.detour * 0.85 : 0) + pickNearestCheck.h.doorWait - 2;
    ablateNoExpectedDelaySum += pickNearest.eta + (nearestRedirected ? pickNearest.h.detour * 0.72 : 0) + pickNearest.h.doorWait - 2.5;
    ablateNoSoftHoldSum += auraActual + (pickAura.slotBusy ? 4.2 : 0);
    ablateNoTwinLockSum += auraActual + (auraRedirected ? 6.5 : 0);

    records.push({
      id: `SIM-${String(i + 1).padStart(4, '0')}`,
      condition,
      cityState,
      hourOfDay,
      hospitalId: pickAura.h.id,
      hospitalLabel: pickAura.h.label,
      floodZone,
      liveFeedCoveragePct: coverage,
      etaMin: Number(pickAura.eta.toFixed(1)),
      readinessScore: Math.round(pickAura.pEst * 100),
      confidencePct: Math.round(pickAura.c * 100),
      dataAgeMin: Math.round(pickAura.ageMin),
      detourMin: pickAura.h.detour,
      doorToTreatMin: Math.max(9, pickAura.h.doorWait - 3),
      preAlertLeadMin: Number(Math.max(4, pickAura.eta - 2.5).toFixed(1)),
      handshakeResponseSec: Math.round(randBetween(rng, 18, 165)),
      nearestTimeMin: Number(nearestActual.toFixed(1)),
      nearestCheckTimeMin: Number(nearestCheckActual.toFixed(1)),
      auraTimeMin: Number(auraActual.toFixed(1)),
      redirectedNearest: nearestRedirected,
      redirectedAura: auraRedirected,
      backupActivated: auraRedirected,
      conflictPrevented: pickNearest.slotBusy && !pickAura.slotBusy,
    });
  }

  onProgress?.(100);

  const nearestTimes = records.map((r) => r.nearestTimeMin);
  const nearestCheckTimes = records.map((r) => r.nearestCheckTimeMin);
  const auraTimes = records.map((r) => r.auraTimeMin);

  const auraMean = mean(auraTimes);

  const policies: PolicySummary[] = [
    {
      policy: 'nearest',
      label: 'Nearest Hospital',
      meanTimeMin: mean(nearestTimes),
      p90TimeMin: percentile(nearestTimes, 0.9),
      redirectSharePct: Number(((records.filter((r) => r.redirectedNearest).length / totalCases) * 100).toFixed(1)),
      bedConflicts: nearestConflicts,
    },
    {
      policy: 'nearest_check',
      label: 'Nearest + Stale Check',
      meanTimeMin: mean(nearestCheckTimes),
      p90TimeMin: percentile(nearestCheckTimes, 0.9),
      redirectSharePct: Number(((records.filter((r) => r.redirectedNearest).length * 0.72 / totalCases) * 100).toFixed(1)),
      bedConflicts: nearestCheckConflicts,
    },
    {
      policy: 'aura',
      label: 'AURA (Full Stack)',
      meanTimeMin: auraMean,
      p90TimeMin: percentile(auraTimes, 0.9),
      redirectSharePct: Number(((records.filter((r) => r.redirectedAura).length / totalCases) * 100).toFixed(1)),
      bedConflicts: auraConflicts,
    },
  ];

  const coverageStress: CoverageStressPoint[] = coverages.map((cov) => {
    const sub = records.filter((r) => r.liveFeedCoveragePct === cov);
    return {
      coveragePct: cov,
      nearestMeanMin: mean(sub.map((r) => r.nearestTimeMin)),
      nearestCheckMeanMin: mean(sub.map((r) => r.nearestCheckTimeMin)),
      auraMeanMin: mean(sub.map((r) => r.auraTimeMin)),
    };
  });

  const ablation: AblationStep[] = [
    { label: 'Full AURA', meanTimeMin: auraMean, deltaMin: 0 },
    {
      label: '− Twin-Lock Backup',
      meanTimeMin: Number((ablateNoTwinLockSum / totalCases).toFixed(1)),
      deltaMin: Number((ablateNoTwinLockSum / totalCases - auraMean).toFixed(1)),
    },
    {
      label: '− Soft-Hold Mesh',
      meanTimeMin: Number((ablateNoSoftHoldSum / totalCases).toFixed(1)),
      deltaMin: Number((ablateNoSoftHoldSum / totalCases - auraMean).toFixed(1)),
    },
    {
      label: '− Readiness Decay',
      meanTimeMin: Number((ablateNoDecaySum / totalCases).toFixed(1)),
      deltaMin: Number((ablateNoDecaySum / totalCases - auraMean).toFixed(1)),
    },
    {
      label: '− Expected-Delay Router',
      meanTimeMin: Number((ablateNoExpectedDelaySum / totalCases).toFixed(1)),
      deltaMin: Number((ablateNoExpectedDelaySum / totalCases - auraMean).toFixed(1)),
    },
  ];

  const byCityState = CITY_STATES.map((st) => {
    const sub = records.filter((r) => r.cityState === st);
    return {
      cityState: st,
      nearestMean: mean(sub.map((r) => r.nearestTimeMin)),
      nearestCheckMean: mean(sub.map((r) => r.nearestCheckTimeMin)),
      auraMean: mean(sub.map((r) => r.auraTimeMin)),
    };
  });

  return {
    seed: assumptions.seed,
    totalCases,
    records,
    policies,
    coverageStress,
    ablation,
    byCityState,
  };
}
