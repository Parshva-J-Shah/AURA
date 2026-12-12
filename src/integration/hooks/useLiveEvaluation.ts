import { useEffect, useMemo } from 'react';
import { useSimStore, type CaseEvaluationSnapshot } from '../../engine/store';
import { useConnectionStore } from '../connection/connectionStore';
import { useLiveReadStore } from '../store/liveReadStore';
import type { LiveCaseEvaluationSnapshot } from '../mappers';
import { useUiStore } from '../../design/themes';

/**
 * Single read-model hook for case ranking & explanation.
 * - In `sim` / fallback mode: evaluates synchronously using the local SimBus engine.
 * - In `live` / `degraded` mode: reads strictly from the backend `POST /v1/cases/{id}/recommend`
 *   snapshot without client recomputation of ETAs, readiness, or E[T].
 */
export function useCaseEvaluation(caseId?: string): LiveCaseEvaluationSnapshot {
  const isLive = useConnectionStore((s) => s.isLiveBackend);
  const hospitals = useSimStore((s) => s.hospitals);
  const floodSpots = useSimStore((s) => s.floodSpots);
  const holds = useSimStore((s) => s.holds);
  const cases = useSimStore((s) => s.cases);
  const selectedCaseId = useSimStore((s) => s.selectedCaseId);
  const hourOfDay = useSimStore((s) => s.hourOfDay);
  const evaluateCase = useSimStore((s) => s.evaluateCase);
  const weatherMode = useUiStore((s) => s.weatherMode);

  const targetId = caseId ?? selectedCaseId ?? cases[0]?.id ?? 'case-demo-01';
  const liveSnap = useLiveReadStore((s) => s.caseEvaluations[targetId]);
  const evalGeneration = useLiveReadStore((s) => s.evalGeneration);
  const fetchCaseEvaluation = useLiveReadStore((s) => s.fetchCaseEvaluation);

  useEffect(() => {
    if (isLive && targetId) {
      void fetchCaseEvaluation(targetId);
    }
  }, [isLive, targetId, evalGeneration, fetchCaseEvaluation]);

  const localFallback = useMemo<CaseEvaluationSnapshot>(
    () => evaluateCase(targetId),
    [evaluateCase, targetId, hospitals, floodSpots, holds, cases, hourOfDay, weatherMode],
  );

  const liveMerged = useMemo<LiveCaseEvaluationSnapshot | null>(() => {
    if (!isLive || !liveSnap) return null;
    const hospMap = new Map(hospitals.map((h) => [h.id, h]));
    const mergedRanked = liveSnap.ranked.map((item) => ({
      ...item,
      hospital: hospMap.get(item.hospital.id) ?? item.hospital,
    }));
    const findMerged = (id?: string | null) =>
      id ? mergedRanked.find((r) => r.hospital.id === id) ?? null : null;
    return {
      ...liveSnap,
      ranked: mergedRanked,
      twinLock: {
        ...liveSnap.twinLock,
        primary: findMerged(liveSnap.twinLock.primary?.hospital.id) ?? liveSnap.twinLock.primary,
        backup: findMerged(liveSnap.twinLock.backup?.hospital.id) ?? liveSnap.twinLock.backup,
      },
    };
  }, [isLive, liveSnap, hospitals]);

  if (liveMerged) {
    return liveMerged;
  }
  return localFallback;
}
