import type { WeatherMode } from '../design/themes';
import { CAPABILITY_MATRIX } from '../data/capabilityMatrix';
import type { ConditionType, EngineAssumptions, FloodSpot, Hospital, SoftHold } from './schemas';
import { computeEtaForHospital, type EtaCalculation } from './congestion';
import { evaluateHospitalTwin, type HospitalTwinEvaluation } from './twin';
import { getAvailableSlots, type SlotAvailability } from './softhold';

export interface RankedHospital {
  rank: number;
  hospital: Hospital;
  evaluation: HospitalTwinEvaluation;
  eta: EtaCalculation;
  slot: SlotAvailability;
  /** Expected time to treatment: E[T_h] = ETA_h + (1 - P_h) * D_h + W_h */
  expectedTimeMin: number;
  /** Nearest-first baseline E[T] comparison helper */
  distanceRank: number;
}

export function rankHospitalsForCase(params: {
  hospitals: Hospital[];
  condition: ConditionType;
  originArea: string;
  originLat: number;
  originLng: number;
  hourOfDay: number;
  weatherMode: WeatherMode;
  rainfallMmHr: number;
  floodSpots: FloodSpot[];
  holds: SoftHold[];
  simTimeMin: number;
  caseId: string;
  isGoldenScenario: boolean;
  assumptions: EngineAssumptions;
}): RankedHospital[] {
  const {
    hospitals,
    condition,
    originArea,
    originLat,
    originLng,
    hourOfDay,
    weatherMode,
    rainfallMmHr,
    floodSpots,
    holds,
    simTimeMin,
    caseId,
    isGoldenScenario,
    assumptions,
  } = params;

  const protocol = CAPABILITY_MATRIX[condition];

  // For the Golden Test Ghatkopar scenario, focus cleanly on A/B/C illustrative cohort first while keeping city hospitals ranked if non-golden
  const candidateHospitals = isGoldenScenario
    ? hospitals.filter((h) => h.isIllustrativeScenario)
    : hospitals;

  const rawList = candidateHospitals.map((hospital) => {
    const evaluation = evaluateHospitalTwin({
      hospital,
      condition,
      simTimeMin,
      tauOverrideMin: assumptions.tauMinutes,
    });

    const eta = computeEtaForHospital({
      originArea,
      originLat,
      originLng,
      hospital,
      hourOfDay,
      weatherMode,
      rainfallMmHr,
      floodSpots,
      speedFactor: assumptions.ambulanceSpeedFactor,
      isGoldenScenario,
    });

    const slot = getAvailableSlots({
      hospital,
      resource: protocol.primaryBottleneck,
      holds,
      simTimeMin,
      excludeCaseId: caseId,
    });

    // If soft-hold slot is exhausted by another ambulance, penalize or flag conflict
    const effectiveEligible = evaluation.eligible && !slot.hasConflict;
    const adjustedEval: HospitalTwinEvaluation = slot.hasConflict
      ? {
          ...evaluation,
          eligible: false,
          rejectionReasons: [
            ...evaluation.rejectionReasons,
            `Soft-hold slot conflict on ${protocol.primaryBottleneck} (0/${slot.capacity} free)`,
          ],
        }
      : evaluation;

    const p = evaluation.readinessProbabilityEquivalent;
    const d = hospital.detourPenaltyMin;
    const w = hospital.doorToTreatmentMin;

    // Exact formula: E[T_h] = ETA_mid + (1 - P_h) * D_h + W_h
    const expectedTimeRaw = eta.midMin + (1 - p) * d + w;
    const expectedTimeMin = Number(expectedTimeRaw.toFixed(1));

    return {
      hospital,
      evaluation: { ...adjustedEval, eligible: effectiveEligible },
      eta,
      slot,
      expectedTimeMin,
    };
  });

  // Compute nearest-first distance rank for comparison
  const byEtaAsc = [...rawList].sort((a, b) => a.eta.midMin - b.eta.midMin);
  const etaRankMap = new Map(byEtaAsc.map((item, idx) => [item.hospital.id, idx + 1]));

  // Sort: eligible first, then lowest E[T_h], tie-break by worst-case ETA (upper bound)
  rawList.sort((a, b) => {
    if (a.evaluation.eligible !== b.evaluation.eligible) {
      return a.evaluation.eligible ? -1 : 1;
    }
    const diff = a.expectedTimeMin - b.expectedTimeMin;
    if (Math.abs(diff) > 0.05) return diff;
    return a.eta.worstCaseMin - b.eta.worstCaseMin;
  });

  return rawList.map((item, idx) => ({
    rank: idx + 1,
    ...item,
    distanceRank: etaRankMap.get(item.hospital.id) ?? idx + 1,
  }));
}
