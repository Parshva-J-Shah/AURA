import type { SyntheticCaseRecord } from './benchmarkEngine';

export interface BiInsight {
  id: string;
  title: string;
  body: string;
  tone: 'info' | 'go' | 'warn';
}

/**
 * Generates plain-language BI insights strictly from the currently filtered records.
 */
export function generateInsights(records: SyntheticCaseRecord[]): BiInsight[] {
  if (records.length === 0) {
    return [
      {
        id: 'empty',
        title: 'No records match current filter',
        body: 'Clear one or more slicers or cross-filters to inspect simulation metrics.',
        tone: 'warn',
      },
    ];
  }

  const avgNearest = records.reduce((s, r) => s + r.nearestTimeMin, 0) / records.length;
  const avgAura = records.reduce((s, r) => s + r.auraTimeMin, 0) / records.length;
  const delta = Number((avgNearest - avgAura).toFixed(1));

  const monsoonRows = records.filter((r) => r.cityState === 'monsoon');
  const monsoonDelta =
    monsoonRows.length > 0
      ? Number(
          (
            monsoonRows.reduce((s, r) => s + (r.nearestTimeMin - r.auraTimeMin), 0) /
            monsoonRows.length
          ).toFixed(1),
        )
      : null;

  const noFeedRows = records.filter((r) => r.liveFeedCoveragePct === 0);
  const fullFeedRows = records.filter((r) => r.liveFeedCoveragePct === 70);
  const covGap =
    noFeedRows.length > 0 && fullFeedRows.length > 0
      ? Number(
          (
            noFeedRows.reduce((s, r) => s + r.auraTimeMin, 0) / noFeedRows.length -
            fullFeedRows.reduce((s, r) => s + r.auraTimeMin, 0) / fullFeedRows.length
          ).toFixed(1),
        )
      : null;

  const conflictsPrevented = records.filter((r) => r.conflictPrevented).length;
  const insights: BiInsight[] = [
    {
      id: 'policy-gap',
      title: delta >= 0 ? `AURA saves ${delta} min mean time-to-treatment (SIM)` : `Nearest leads by ${Math.abs(delta)} min in current slice (SIM)`,
      body: `Across ${records.length} filtered simulated emergencies, AURA averages ${(avgAura).toFixed(1)} min vs ${avgNearest.toFixed(1)} min for nearest-first.`,
      tone: delta >= 0 ? 'go' : 'warn',
    },
  ];

  if (monsoonDelta !== null) {
    insights.push({
      id: 'monsoon-insight',
      title: `Under monsoon waterlogging, nearest-first loses ${monsoonDelta} min vs AURA (SIM)`,
      body: `Evaluated over ${monsoonRows.length} simulated monsoon cases across BMC chronic spots.`,
      tone: monsoonDelta >= 0 ? 'info' : 'warn',
    });
  }

  if (covGap !== null) {
    insights.push({
      id: 'degradation',
      title: `Zero-feed graceful degradation gap: ${Math.abs(covGap)} min (SIM)`,
      body: `When live-feed coverage drops from 70% to 0%, pre-alert replies & crew arrival reports limit mean degradation to ${Math.abs(covGap)} min.`,
      tone: 'info',
    });
  }

  insights.push({
    id: 'conflicts',
    title: `${conflictsPrevented} bed/slot double-bookings prevented in slice (SIM)`,
    body: 'Soft-Hold Mesh detected concurrent bottleneck contention before ambulance arrival.',
    tone: 'go',
  });

  return insights;
}
