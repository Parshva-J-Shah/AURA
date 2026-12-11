import type { Claim, ConditionType, Hospital, ResourceKey } from './schemas';
import { CAPABILITY_MATRIX } from '../data/capabilityMatrix';

export type ConfidenceBand = 'high' | 'medium' | 'low';

export interface ResourceReadinessDetail {
  resource: ResourceKey;
  capable: boolean;
  confirmedAvailable: boolean;
  confidence: number;
  readiness: number;
  ageMin: number;
  sourceLabel: string;
  claim: Claim | null;
}

export interface HospitalTwinEvaluation {
  hospitalId: string;
  readinessScore: number; // 0..100 heuristic score
  readinessProbabilityEquivalent: number; // 0..1 rounded to 2 decimals for E[T]
  confidence: number; // 0..1
  confidenceBand: ConfidenceBand;
  dataAgeMin: number;
  primarySource: Claim['source'] | 'none';
  sourceHumanLabel: string;
  bottleneckConfirmed: boolean;
  bottleneckStale: boolean;
  eligible: boolean;
  rejectionReasons: string[];
  resourceChecklist: ResourceReadinessDetail[];
  /** Transparent rule-based trust score derived from confirmed vs contradicted counts */
  trustScore: number;
}

const SOURCE_LABELS: Record<Claim['source'], string> = {
  liveFeed: 'Live bed/resource feed (SIM)',
  hospitalReply: 'Hospital one-tap confirmation (SIM)',
  crewReport: 'Crew arrival report (SIM)',
  timePattern: 'Time-of-day prior only (SIM)',
};

export function computeConfidence(r: number, ageMin: number, tauMinutes: number): number {
  const safeTau = Math.max(1, tauMinutes);
  const safeAge = Math.max(0, ageMin);
  return Math.max(0, Math.min(1, r * Math.exp(-safeAge / safeTau)));
}

export function computeReadiness(c: number, pSource: number, pPrior: number): number {
  const raw = c * pSource + (1 - c) * pPrior;
  return Math.round(Math.max(0, Math.min(1, raw)) * 100) / 100;
}

export function getConfidenceBand(c: number): ConfidenceBand {
  if (c >= 0.6) return 'high';
  if (c >= 0.25) return 'medium';
  return 'low';
}

/**
 * Transparent reliability counter rule (explicitly NOT a black-box ML model).
 */
export function computeHospitalTrustScore(stats: { confirmed: number; contradicted: number }): number {
  const total = stats.confirmed + stats.contradicted;
  if (total === 0) return 0.75;
  // Laplace-smoothed accuracy ratio weighted gently toward contradictions
  return Number(((stats.confirmed + 2) / (stats.confirmed + stats.contradicted * 1.5 + 2)).toFixed(2));
}

export function evaluateHospitalTwin(params: {
  hospital: Hospital;
  condition: ConditionType;
  simTimeMin: number;
  tauOverrideMin?: number;
  staleThresholdMin?: number;
}): HospitalTwinEvaluation {
  const { hospital, condition, simTimeMin, tauOverrideMin, staleThresholdMin = 20 } = params;
  const protocol = CAPABILITY_MATRIX[condition];

  const checklist: ResourceReadinessDetail[] = [];
  const rejectionReasons: string[] = [];
  let eligible = true;

  for (const req of protocol.required) {
    const capable = Boolean(hospital.capabilities[req]);
    const matchingClaims = hospital.claims
      .filter((cl) => cl.resource === req)
      .sort((a, b) => b.timestampMin - a.timestampMin);
    const latestClaim = matchingClaims[0] ?? null;

    if (!capable) {
      eligible = false;
      rejectionReasons.push(`Lacks required capability: ${req}`);
    }

    if (latestClaim) {
      const ageMin = Math.max(0, simTimeMin - latestClaim.timestampMin);
      const tau = tauOverrideMin ?? latestClaim.tauMinutes;
      const c = computeConfidence(latestClaim.reliability, ageMin, tau);
      const p = computeReadiness(c, latestClaim.value, latestClaim.pPrior);

      if (!latestClaim.available) {
        eligible = false;
        rejectionReasons.push(`${req} reported unavailable (${ageMin}m ago)`);
      }

      checklist.push({
        resource: req,
        capable,
        confirmedAvailable: latestClaim.available && ageMin <= staleThresholdMin && latestClaim.source !== 'timePattern',
        confidence: Number(c.toFixed(2)),
        readiness: p,
        ageMin,
        sourceLabel: SOURCE_LABELS[latestClaim.source],
        claim: latestClaim,
      });
    } else {
      // Fall back to baseline static capability with time-of-day prior (low confidence)
      const capTotal = hospital.capacity[req] ?? 1;
      const inUse = hospital.confirmedUse[req] ?? 0;
      const hasSlot = capTotal > inUse;
      if (capable && !hasSlot) {
        eligible = false;
        rejectionReasons.push(`${req} capacity currently full (${inUse}/${capTotal})`);
      }

      checklist.push({
        resource: req,
        capable,
        confirmedAvailable: false,
        confidence: capable ? 0.2 : 0,
        readiness: capable ? (hasSlot ? 0.58 : 0.08) : 0,
        ageMin: 45,
        sourceLabel: hospital.feedStatus === 'live' ? SOURCE_LABELS.liveFeed : SOURCE_LABELS.timePattern,
        claim: null,
      });
    }
  }

  // Primary bottleneck resource drives main readiness & data age for clinical routing clarity
  const bottleneckDetail =
    checklist.find((item) => item.resource === protocol.primaryBottleneck) ?? checklist[0];

  const readinessProb = bottleneckDetail ? bottleneckDetail.readiness : 0.5;
  const confidence = bottleneckDetail ? bottleneckDetail.confidence : 0.2;
  const dataAgeMin = bottleneckDetail ? bottleneckDetail.ageMin : 45;
  const primarySource = bottleneckDetail?.claim?.source ?? 'none';

  return {
    hospitalId: hospital.id,
    readinessScore: Math.round(readinessProb * 100),
    readinessProbabilityEquivalent: readinessProb,
    confidence,
    confidenceBand: getConfidenceBand(confidence),
    dataAgeMin,
    primarySource,
    sourceHumanLabel: primarySource === 'none' ? 'No live feed · prior only' : SOURCE_LABELS[primarySource],
    bottleneckConfirmed: Boolean(bottleneckDetail?.confirmedAvailable),
    bottleneckStale: dataAgeMin > staleThresholdMin,
    eligible,
    rejectionReasons,
    resourceChecklist: checklist,
    trustScore: computeHospitalTrustScore(hospital.reliabilityStats),
  };
}
