import fs from 'node:fs';
import path from 'node:path';

export const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');

export function loadGoldenFixture() {
  const filePath = path.join(REPO_ROOT, 'backend', 'fixtures', 'golden_ghatkopar.json');
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

/**
 * Exact Decimal-style ROUND_HALF_UP matching Python Decimal(..., ROUND_HALF_UP).
 */
export function roundHalfUp(value, decimals = 2) {
  const factor = Math.pow(10, decimals);
  const shifted = value * factor;
  // Mitigate binary float epsilons on exact .5 boundaries (e.g. 0.365 * 100 = 36.5, 50.75 * 10 = 507.5)
  const epsCorrected = shifted + Math.sign(shifted) * 1e-11;
  return Math.floor(epsCorrected + 0.5) / factor;
}

export function computeSpecMetrics({ r, ageMin, tau = 30, pSource, pPrior, etaMid, detourD, doorW }) {
  const rawC = r * Math.exp(-ageMin / tau);
  const c = roundHalfUp(rawC, 2);
  const pReady = roundHalfUp(c * pSource + (1 - c) * pPrior, 2);
  const readinessScore = roundHalfUp(pReady * 100, 0);
  const expectedT = roundHalfUp(etaMid + (1 - pReady) * detourD + doorW, 1);
  return { c, pReady, readinessScore, expectedT };
}

export function compareThreeWayGolden({ ui, apiRanked, apiExplain, spec = loadGoldenFixture() }) {
  const diffs = [];
  const rankedList = apiRanked ?? apiExplain?.ranked ?? [];
  const apiRanking = rankedList.map((r) => r.hospital_id);
  const expectedOrder = ['hosp-b', 'hosp-a', 'hosp-c'];

  if (JSON.stringify(apiRanking.slice(0, 3)) !== JSON.stringify(expectedOrder)) {
    diffs.push(`API ranking mismatch: got ${apiRanking.join('->')}, expected B->A->C`);
  }
  if (JSON.stringify(ui.rankingOrder.slice(0, 3)) !== JSON.stringify(expectedOrder)) {
    diffs.push(`UI ranking mismatch: got ${ui.rankingOrder.join('->')}, expected B->A->C`);
  }

  for (const [hid, expected] of Object.entries(spec.baseline.hospitals)) {
    const apiItem = rankedList.find((r) => r.hospital_id === hid);
    if (!apiItem) {
      diffs.push(`API missing hospital ${hid}`);
      continue;
    }
    if (apiItem.readiness_score !== expected.readiness_score) {
      diffs.push(`API ${hid} readiness_score=${apiItem.readiness_score} != spec ${expected.readiness_score}`);
    }
    if (Math.abs(apiItem.expected_time_min - expected.expected_t) > 0.1) {
      diffs.push(`API ${hid} E[T]=${apiItem.expected_time_min} != spec ${expected.expected_t}`);
    }
    if (ui.readinessByHospital[hid] !== undefined && ui.readinessByHospital[hid] !== expected.readiness_score) {
      diffs.push(`UI ${hid} readiness=${ui.readinessByHospital[hid]} != spec ${expected.readiness_score}`);
    }
    if (ui.etByHospital[hid] !== undefined && Math.abs(ui.etByHospital[hid] - expected.expected_t) > 0.1) {
      diffs.push(`UI ${hid} E[T]=${ui.etByHospital[hid]} != spec ${expected.expected_t}`);
    }
  }

  return {
    ok: diffs.length === 0,
    diffs,
    apiRanking,
    uiRanking: ui.rankingOrder,
  };
}
