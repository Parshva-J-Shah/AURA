import type { Claim, Hospital } from '../../engine/schemas';
import type { HospitalTwinEvaluation, ResourceReadinessDetail } from '../../engine/twin';
import { toFrontendResponsiveness } from './enumMappers';

export function parseBackendAgeLabel(
  rawLabel: string | undefined | null,
  fallbackAgeMin = 40,
): { ageMin: number; cleanSourceLabel: string } {
  const trimmed = (rawLabel || '').trim();
  if (!trimmed || /^no observation$/i.test(trimmed)) {
    return { ageMin: 45, cleanSourceLabel: trimmed || 'no observation' };
  }
  const ageMatch = trimmed.match(/(\d+(?:\.\d+)?)\s*(?:min|m)\b/i);
  const ageMin = ageMatch
    ? Math.round(Number(ageMatch[1]))
    : /no confirmed feed/i.test(trimmed)
      ? 45
      : fallbackAgeMin;
  const stripped = trimmed
    .replace(/^last confirmed\s+\d+(?:\.\d+)?\s*(?:min|m)\s*ago(?:\s*·\s*|\s*$)/i, '')
    .replace(/^\d+(?:\.\d+)?\s*(?:min|m)\s*ago(?:\s*·\s*|\s*$)/i, '')
    .trim();
  return {
    ageMin,
    cleanSourceLabel: stripped || 'confirmed report',
  };
}

export interface BackendHospitalTwinPayload {
  hospital_id: string;
  readiness_score: number;
  p_ready: number;
  confidence: number;
  confidence_band: 'high' | 'medium' | 'low';
  age_label: string;
  eligible: boolean;
  rejection_reasons: string[];
  responsiveness_separate: {
    state: string;
    score: number;
    enters_p_ready: false;
  };
  checklist: Array<{
    resource: string;
    capable: boolean;
    confirmed_available: boolean;
    confidence: number;
    confidence_band: 'high' | 'medium' | 'low';
    readiness_score: number;
    age_min: number;
    source_label: string;
  }>;
}

export function mapBackendHospitalTwin(
  payload: BackendHospitalTwinPayload,
  hospital?: Hospital,
): HospitalTwinEvaluation {
  const checklist: ResourceReadinessDetail[] = payload.checklist.map((item) => {
    const resKey = item.resource as ResourceReadinessDetail['resource'];
    const matchingClaim: Claim | null =
      hospital?.claims
        .filter((cl) => cl.resource === resKey)
        .sort((a, b) => b.timestampMin - a.timestampMin)[0] ?? null;
    return {
      resource: resKey,
      capable: item.capable,
      confirmedAvailable: item.confirmed_available,
      confidence: item.confidence,
      readiness: item.readiness_score / 100,
      ageMin: Math.round(item.age_min),
      sourceLabel: item.source_label,
      claim: matchingClaim,
    };
  });

  const ages = checklist.map((c) => c.ageMin);
  const bottleneckConfirmed = checklist.every((c) => c.capable && c.confirmedAvailable);
  const bottleneckStale = checklist.some((c) => !c.confirmedAvailable || c.ageMin >= 20);
  const parsedTwinAge = parseBackendAgeLabel(payload.age_label, 40);
  const ageMin = ages.length ? Math.min(...ages) : parsedTwinAge.ageMin;
  const stats = hospital?.reliabilityStats ?? { confirmed: 0, contradicted: 0 };
  const total = stats.confirmed + stats.contradicted;
  const trustScore =
    total === 0
      ? 0.75
      : Number(((stats.confirmed + 2) / (stats.confirmed + stats.contradicted * 1.5 + 2)).toFixed(2));

  const rawSourceLabel = checklist[0]?.sourceLabel ?? payload.age_label;
  const parsedLabel = parseBackendAgeLabel(rawSourceLabel, ageMin);

  return {
    hospitalId: payload.hospital_id,
    readinessScore: payload.readiness_score,
    readinessProbabilityEquivalent: payload.p_ready,
    confidence: payload.confidence,
    confidenceBand: payload.confidence_band,
    dataAgeMin: ageMin,
    primarySource: hospital?.claims[0]?.source ?? 'timePattern',
    sourceHumanLabel: parsedLabel.cleanSourceLabel,
    bottleneckConfirmed,
    bottleneckStale,
    eligible: payload.eligible,
    rejectionReasons: payload.rejection_reasons,
    resourceChecklist: checklist,
    trustScore,
  };
}

/**
 * Enforces rule #4: handshake updates ONLY hospital responsiveness state & chip,
 * never touching claims or readiness score.
 */
export function applyHandshakeResponsivenessOnly(
  hospital: Hospital,
  state: string,
  simTimeMin: number,
  reason?: string | null,
): Hospital {
  return {
    ...hospital,
    responsiveness: toFrontendResponsiveness(state),
    declineReason: reason ?? undefined,
    responsivenessUpdatedMin: simTimeMin,
  };
}
