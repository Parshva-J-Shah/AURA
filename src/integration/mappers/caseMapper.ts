import type { RankedHospital } from '../../engine/router';
import type { EmergencyCase, FloodSpot, Hospital, ResourceKey, SoftHold } from '../../engine/schemas';
import type { CaseEvaluationSnapshot } from '../../engine/store';
import type { TwinLockSelection } from '../../engine/twinlock';
import type { BackendExplainTrace, CaseRecommendResponse } from '../guards/schemas';
import { parseBackendAgeLabel } from './hospitalMapper';

export interface LiveCaseEvaluationSnapshot extends CaseEvaluationSnapshot {
  explainMeta?: {
    formula: string;
    substitutedMath: string;
    operationalChip: string;
    responsivenessRuleNote: string;
    alternatives: BackendExplainTrace['alternatives'];
    rejections: string[];
    provenance: string;
  };
}

export function mapBackendRecommendToSnapshot(params: {
  recommend: CaseRecommendResponse;
  targetCase: EmergencyCase;
  hospitals: Hospital[];
  holds: SoftHold[];
  floodSpots: FloodSpot[];
  simTimeMin: number;
  bottleneckResource: ResourceKey;
  pnrThresholdMin: number;
}): LiveCaseEvaluationSnapshot {
  const { recommend, targetCase, hospitals, holds, floodSpots, simTimeMin, bottleneckResource, pnrThresholdMin } = params;
  const explain = recommend.explain;
  const hospById = new Map(hospitals.map((h) => [h.id, h]));
  const floodedNames = floodSpots.filter((f) => f.flooded).map((f) => f.name);

  const ranked: RankedHospital[] = recommend.ranked.map((item) => {
    const fallbackHosp: Hospital =
      hospById.get(item.hospital_id) ??
      ({
        id: item.hospital_id,
        name: item.short_label,
        shortLabel: item.short_label,
        area: 'Mumbai',
        lat: targetCase.lat,
        lng: targetCase.lng,
        type: 'BMC',
        isIllustrativeScenario: true,
        capabilities: {} as Hospital['capabilities'],
        capacity: { [bottleneckResource]: 1 },
        confirmedUse: { [bottleneckResource]: 0 },
        feedStatus: 'none',
        responsiveness: 'pending',
        claims: [],
        reliabilityStats: { confirmed: 0, contradicted: 0 },
        doorToTreatmentMin: 15,
        detourPenaltyMin: 15,
      } satisfies Hospital);

    const isRecommended = item.hospital_id === explain.recommended_hospital_id;
    const alt = explain.alternatives.find((a) => a.hospital_id === item.hospital_id);
    const checklist = isRecommended
      ? explain.resource_checklist.map((rc) => ({
          resource: rc.resource as RankedHospital['evaluation']['resourceChecklist'][number]['resource'],
          capable: rc.capable,
          confirmedAvailable: rc.confirmed_available,
          confidence: rc.confidence,
          readiness: rc.readiness_score / 100,
          ageMin: Math.round(rc.age_min),
          sourceLabel: rc.source_label,
          claim: null,
        }))
      : [];

    const cap = fallbackHosp.capacity[bottleneckResource] ?? 1;
    const used = fallbackHosp.confirmedUse[bottleneckResource] ?? 0;
    const activeHoldsCount = holds.filter(
      (h) =>
        h.hospitalId === item.hospital_id &&
        h.status === 'active' &&
        h.expiresAtMin > simTimeMin &&
        h.caseId !== targetCase.id,
    ).length;
    const available = cap - used - activeHoldsCount;

    const parsedAge = parseBackendAgeLabel(item.age_label, 40);
    const minAge = checklist.length
      ? Math.min(...checklist.map((c) => c.ageMin))
      : parsedAge.ageMin;

    return {
      rank: item.rank,
      distanceRank: item.distance_rank,
      hospital: fallbackHosp,
      evaluation: {
        hospitalId: item.hospital_id,
        readinessScore: item.readiness_score,
        readinessProbabilityEquivalent: item.p_ready,
        confidence: item.confidence,
        confidenceBand: item.confidence_band,
        dataAgeMin: isRecommended ? minAge : parsedAge.ageMin,
        primarySource: (isRecommended ? explain.primary_source : 'hospitalReply') as RankedHospital['evaluation']['primarySource'],
        sourceHumanLabel: parsedAge.cleanSourceLabel,
        bottleneckConfirmed: checklist.length ? checklist.every((c) => c.confirmedAvailable) : item.readiness_score >= 70,
        bottleneckStale: checklist.length ? checklist.some((c) => !c.confirmedAvailable || c.ageMin >= 20) : item.confidence_band === 'low',
        eligible: item.eligible,
        rejectionReasons: !item.eligible && alt?.why_not_selected ? [alt.why_not_selected] : [],
        resourceChecklist: checklist,
        trustScore: 0.85,
      },
      eta: {
        rangeMin: item.eta_range_min,
        midMin: item.eta_mid_min,
        worstCaseMin: item.eta_range_min[1],
        congestionMultiplier: 1,
        floodDelayMin: floodedNames.length > 0 && item.hospital_id === 'hosp-b' ? 7 : 0,
        affectedFloodSpots: floodedNames,
      },
      slot: {
        hospitalId: item.hospital_id,
        resource: bottleneckResource,
        capacity: cap,
        confirmedUse: used,
        activeHoldsCount,
        available,
        hasConflict: available <= 0,
      },
      expectedTimeMin: item.expected_time_min,
    };
  });

  const primary =
    (targetCase.primaryHospitalId ? ranked.find((r) => r.hospital.id === targetCase.primaryHospitalId) : null) ??
    ranked[0] ??
    null;
  const backup =
    (targetCase.backupHospitalId ? ranked.find((r) => r.hospital.id === targetCase.backupHospitalId) : null) ??
    ranked.find((r) => r.hospital.id !== primary?.hospital.id && r.evaluation.eligible) ??
    null;

  const margin = explain.margin_to_next_best_min;
  const pnrSlackMin = backup && primary ? Number((backup.eta.midMin - primary.eta.midMin).toFixed(1)) : 0;
  const pnrPromptActive = Boolean(backup && margin <= pnrThresholdMin);
  const backupConfirmed = Boolean(backup && backup.evaluation.bottleneckConfirmed);

  const twinLock: TwinLockSelection = {
    primary,
    backup,
    backupConfirmed,
    backupWarning:
      backup && !backupConfirmed
        ? `Unconfirmed backup: ${backup.hospital.shortLabel} lacks fresh resource confirmation — alert dispatcher.`
        : !backup
          ? 'No eligible backup hospital available — dispatcher attention needed.'
          : null,
    marginToNextBestMin: margin,
    pnrSlackMin,
    pnrPromptActive,
    pnrMessage:
      pnrPromptActive && primary && backup
        ? `Confirm ${primary.hospital.shortLabel} within 3 min, or divert to ${backup.hospital.shortLabel} at ${targetCase.pnrJunctionName} (margin ${margin.toFixed(1)} min).`
        : null,
  };

  return {
    ranked,
    twinLock,
    timeSavedVsNearestMin: explain.time_saved_vs_nearest_min,
    explainMeta: {
      formula: explain.formula,
      substitutedMath: explain.substituted_math,
      operationalChip: explain.operational_chip,
      responsivenessRuleNote: explain.responsiveness_rule_note,
      alternatives: explain.alternatives,
      rejections: explain.rejections,
      provenance: explain.provenance,
    },
  };
}
