import type { RankedHospital } from './router';

export interface TwinLockSelection {
  primary: RankedHospital | null;
  backup: RankedHospital | null;
  backupConfirmed: boolean;
  backupWarning: string | null;
  marginToNextBestMin: number;
  pnrSlackMin: number;
  pnrPromptActive: boolean;
  pnrMessage: string | null;
}

/**
 * Twin-Lock Failover: selects primary + pre-alerted backup hospital.
 * Backup qualifies as confirmed ONLY if it holds a valid non-stale resource confirmation
 * (never solely from tapping Accept). Also computes Point-of-No-Return S(n).
 */
export function evaluateTwinLock(params: {
  ranked: RankedHospital[];
  pnrThresholdMin: number;
  pnrJunctionName: string;
  overridePrimaryId?: string | null;
}): TwinLockSelection {
  const { ranked, pnrThresholdMin, pnrJunctionName, overridePrimaryId } = params;

  const eligibleOnes = ranked.filter((r) => r.evaluation.eligible);
  const pool = eligibleOnes.length > 0 ? eligibleOnes : ranked;

  const primary =
    (overridePrimaryId ? pool.find((r) => r.hospital.id === overridePrimaryId) : null) ??
    pool[0] ??
    null;

  if (!primary) {
    return {
      primary: null,
      backup: null,
      backupConfirmed: false,
      backupWarning: 'No candidate hospitals available',
      marginToNextBestMin: 0,
      pnrSlackMin: 0,
      pnrPromptActive: false,
      pnrMessage: null,
    };
  }

  // Backup candidates (excluding primary): prefer hospitals with confirmed bottleneck resource!
  const remaining = pool.filter((r) => r.hospital.id !== primary.hospital.id);
  const confirmedBackup = remaining.find((r) => r.evaluation.bottleneckConfirmed);
  const backup = confirmedBackup ?? remaining[0] ?? null;

  const backupConfirmed = Boolean(backup && backup.evaluation.bottleneckConfirmed);
  const backupWarning =
    backup && !backupConfirmed
      ? `Unconfirmed backup: ${backup.hospital.shortLabel} lacks fresh resource confirmation — alert dispatcher.`
      : !backup
        ? 'No eligible backup hospital available — dispatcher attention needed.'
        : null;

  // Margin between primary and next-best non-primary alternative
  const nextBest = remaining[0] ?? null;
  const marginToNextBestMin = nextBest
    ? Number((nextBest.expectedTimeMin - primary.expectedTimeMin).toFixed(1))
    : 99;

  // Point-of-No-Return S(n) = ETA(n -> backup) - ETA(n -> primary)
  const pnrSlackMin = backup ? Number((backup.eta.midMin - primary.eta.midMin).toFixed(1)) : 0;

  // Trigger PNR prompt when primary's lead margin drops below threshold (e.g. <= 3 min)
  const pnrPromptActive = Boolean(
    backup && (marginToNextBestMin <= pnrThresholdMin || pnrSlackMin <= pnrThresholdMin),
  );

  const pnrMessage = pnrPromptActive && backup
    ? `Confirm ${primary.hospital.shortLabel} within 3 min, or divert to ${backup.hospital.shortLabel} at ${pnrJunctionName} (margin ${marginToNextBestMin.toFixed(1)} min).`
    : null;

  return {
    primary,
    backup,
    backupConfirmed,
    backupWarning,
    marginToNextBestMin,
    pnrSlackMin,
    pnrPromptActive,
    pnrMessage,
  };
}
