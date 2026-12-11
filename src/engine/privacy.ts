import type { AuditEntry, EmergencyCase } from './schemas';

export interface DisclosedCaseFields {
  tier: 0 | 1 | 2 | 3;
  tokenId: string;
  tier1ConditionAndAge: { condition: string; ageBand: string } | null;
  tier2VitalsAndPlaybook: Record<string, string | boolean> | null;
  tier3HandoverSummary: string | null;
  lockedNotice: string;
}

/**
 * Progressive privacy disclosure aligned with DPDP Act 2023 principles:
 * No real patient name or phone number is ever stored or transmitted.
 */
export function getVisibleFieldsForTier(c: EmergencyCase): DisclosedCaseFields {
  return {
    tier: c.disclosureTier,
    tokenId: c.tokenId,
    tier1ConditionAndAge:
      c.disclosureTier >= 1 ? { condition: c.condition.toUpperCase(), ageBand: c.ageBand } : null,
    tier2VitalsAndPlaybook: c.disclosureTier >= 2 ? c.playbook : null,
    tier3HandoverSummary:
      c.disclosureTier >= 3
        ? `Token ${c.tokenId} arrival bay readiness · Emergency triage handover`
        : null,
    lockedNotice:
      c.disclosureTier < 3
        ? 'Further tiers unlock automatically as ambulance approaches (~15m / ~5m / arrival). No name or phone stored.'
        : 'All operational handover tiers unlocked. Auto-deletes 24h after case close.',
  };
}

export function createAuditEntry(params: {
  simTimeMin: number;
  actor: AuditEntry['actor'];
  action: string;
  details: string;
  caseId?: string;
  hospitalId?: string;
}): AuditEntry {
  return {
    id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    wallTimeIso: new Date().toISOString(),
    simTimeMin: params.simTimeMin,
    actor: params.actor,
    action: params.action,
    details: params.details,
    caseId: params.caseId,
    hospitalId: params.hospitalId,
    sim: true,
  };
}
