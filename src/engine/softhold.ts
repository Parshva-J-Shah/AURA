import type { Hospital, ResourceKey, SoftHold } from './schemas';

export interface SlotAvailability {
  hospitalId: string;
  resource: ResourceKey;
  capacity: number;
  confirmedUse: number;
  activeHoldsCount: number;
  available: number;
  hasConflict: boolean;
}

export function expireStaleHolds(holds: SoftHold[], simTimeMin: number): SoftHold[] {
  return holds.map((h) => {
    if (h.status === 'active' && simTimeMin >= h.expiresAtMin) {
      return { ...h, status: 'expired' };
    }
    return h;
  });
}

export function getAvailableSlots(params: {
  hospital: Hospital;
  resource: ResourceKey;
  holds: SoftHold[];
  simTimeMin: number;
  excludeCaseId?: string;
}): SlotAvailability {
  const { hospital, resource, holds, simTimeMin, excludeCaseId } = params;
  const capacity = hospital.capacity[resource] ?? 1;
  const confirmedUse = hospital.confirmedUse[resource] ?? 0;

  const activeHolds = holds.filter(
    (h) =>
      h.hospitalId === hospital.id &&
      h.resource === resource &&
      h.status === 'active' &&
      h.expiresAtMin > simTimeMin &&
      h.caseId !== excludeCaseId,
  );

  const available = capacity - confirmedUse - activeHolds.length;

  return {
    hospitalId: hospital.id,
    resource,
    capacity,
    confirmedUse,
    activeHoldsCount: activeHolds.length,
    available,
    hasConflict: available <= 0,
  };
}

export function releaseHoldsForCase(holds: SoftHold[], caseId: string): SoftHold[] {
  return holds.map((h) => (h.caseId === caseId && h.status === 'active' ? { ...h, status: 'released' } : h));
}

export function tryAcquireSoftHold(params: {
  holds: SoftHold[];
  hospital: Hospital;
  caseId: string;
  ambulanceId: string;
  resource: ResourceKey;
  simTimeMin: number;
  durationMin?: number;
}): {
  acquired: boolean;
  conflict: boolean;
  nextHolds: SoftHold[];
  hold?: SoftHold;
  slotInfo: SlotAvailability;
} {
  const { holds, hospital, caseId, ambulanceId, resource, simTimeMin, durationMin = 10 } = params;

  const updated = expireStaleHolds(holds, simTimeMin);
  const existingForCase = updated.find(
    (h) => h.caseId === caseId && h.hospitalId === hospital.id && h.resource === resource && h.status === 'active',
  );
  const slotInfo = getAvailableSlots({ hospital, resource, holds: updated, simTimeMin, excludeCaseId: caseId });

  if (existingForCase) {
    return { acquired: true, conflict: false, nextHolds: updated, hold: existingForCase, slotInfo };
  }

  if (slotInfo.available <= 0) {
    const conflictHold: SoftHold = {
      id: `hold-conflict-${caseId}-${hospital.id}-${simTimeMin}`,
      caseId,
      ambulanceId,
      hospitalId: hospital.id,
      resource,
      createdAtMin: simTimeMin,
      expiresAtMin: simTimeMin + durationMin,
      status: 'conflict',
    };
    return {
      acquired: false,
      conflict: true,
      nextHolds: [...updated, conflictHold],
      hold: conflictHold,
      slotInfo,
    };
  }

  const newHold: SoftHold = {
    id: `hold-${caseId}-${hospital.id}-${resource}`,
    caseId,
    ambulanceId,
    hospitalId: hospital.id,
    resource,
    createdAtMin: simTimeMin,
    expiresAtMin: simTimeMin + durationMin,
    status: 'active',
  };

  return {
    acquired: true,
    conflict: false,
    nextHolds: [...updated, newHold],
    hold: newHold,
    slotInfo: {
      ...slotInfo,
      activeHoldsCount: slotInfo.activeHoldsCount + 1,
      available: slotInfo.available - 1,
    },
  };
}
