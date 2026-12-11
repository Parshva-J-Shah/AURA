import type { Claim, Hospital, ResourceKey, ResponsivenessState } from './schemas';

/**
 * Handshake action ONLY changes responsiveness state.
 * Non-negotiable Rule #4: Acceptance NEVER modifies claims or P_ready.
 */
export function applyHospitalHandshake(params: {
  hospital: Hospital;
  response: Exclude<ResponsivenessState, 'pending'>;
  simTimeMin: number;
  declineReason?: string;
}): Hospital {
  const { hospital, response, simTimeMin, declineReason } = params;
  return {
    ...hospital,
    responsiveness: response,
    declineReason: response === 'declined' ? declineReason ?? 'Capacity / staffing constraint' : undefined,
    responsivenessUpdatedMin: simTimeMin,
  };
}

/**
 * Resource confirmation creates/updates a Claim (hospitalReply) and updates capacity/use.
 * This—and NOT handshake Accept—updates P_ready.
 */
export function applyResourceConfirmation(params: {
  hospital: Hospital;
  resource: ResourceKey;
  available: boolean;
  simTimeMin: number;
  reliability?: number;
  tauMinutes?: number;
  pPrior?: number;
}): Hospital {
  const {
    hospital,
    resource,
    available,
    simTimeMin,
    reliability = 0.9,
    tauMinutes = 30,
    pPrior = 0.6,
  } = params;

  const newClaim: Claim = {
    id: `claim-${hospital.id}-${resource}-${simTimeMin}-${Math.random().toString(36).slice(2, 6)}`,
    resource,
    available,
    value: available ? 1.0 : 0.0,
    source: 'hospitalReply',
    timestampMin: simTimeMin,
    reliability,
    tauMinutes,
    pPrior,
  };

  const remainingClaims = hospital.claims.filter((c) => c.resource !== resource);

  const cap = hospital.capacity[resource] ?? 1;
  const nextConfirmedUse = {
    ...hospital.confirmedUse,
    [resource]: available ? Math.min(hospital.confirmedUse[resource] ?? 0, Math.max(0, cap - 1)) : cap,
  };

  return {
    ...hospital,
    claims: [...remainingClaims, newClaim],
    confirmedUse: nextConfirmedUse,
  };
}

export function applyCrewArrivalFeedback(params: {
  hospital: Hospital;
  resource: ResourceKey;
  wasAvailableAsExpected: boolean;
  simTimeMin: number;
}): Hospital {
  const { hospital, resource, wasAvailableAsExpected, simTimeMin } = params;
  const nextStats = {
    confirmed: hospital.reliabilityStats.confirmed + (wasAvailableAsExpected ? 1 : 0),
    contradicted: hospital.reliabilityStats.contradicted + (wasAvailableAsExpected ? 0 : 1),
  };

  // Transparent rule: adjust crew report reliability downward if contradicted
  const adjustedR = wasAvailableAsExpected ? 0.78 : 0.45;
  const crewClaim: Claim = {
    id: `crew-${hospital.id}-${resource}-${simTimeMin}`,
    resource,
    available: wasAvailableAsExpected,
    value: wasAvailableAsExpected ? 0.9 : 0.0,
    source: 'crewReport',
    timestampMin: simTimeMin,
    reliability: adjustedR,
    tauMinutes: 30,
    pPrior: 0.4,
  };

  const remaining = hospital.claims.filter((c) => c.resource !== resource);
  return {
    ...hospital,
    reliabilityStats: nextStats,
    claims: [...remaining, crewClaim],
  };
}
