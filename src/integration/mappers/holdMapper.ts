import type { HoldConflictPayload } from '../guards/schemas';

export interface MappedHoldConflict {
  reason: string;
  overrideAllowed: boolean;
  hospitalId: string;
  caseId: string;
  resource: string;
  nextBest: Array<{
    hospitalId: string;
    shortLabel: string;
    expectedTimeMin?: number;
    availableSlots?: number;
  }>;
}

export function mapHoldConflict409(
  payload: HoldConflictPayload,
  context: { hospitalId: string; caseId: string; resource: string },
): MappedHoldConflict {
  return {
    reason: payload.reason,
    overrideAllowed: payload.override_allowed,
    hospitalId: context.hospitalId,
    caseId: context.caseId,
    resource: context.resource,
    nextBest: payload.next_best.map((nb) => ({
      hospitalId: nb.hospital_id,
      shortLabel: nb.short_label ?? nb.hospital_id,
      expectedTimeMin: nb.expected_time_min,
      availableSlots: nb.available_slots,
    })),
  };
}
