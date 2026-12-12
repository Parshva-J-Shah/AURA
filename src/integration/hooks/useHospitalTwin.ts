import { useEffect, useMemo } from 'react';
import type { ConditionType, Hospital } from '../../engine/schemas';
import { evaluateHospitalTwin, type HospitalTwinEvaluation } from '../../engine/twin';
import { useConnectionStore } from '../connection/connectionStore';
import { useLiveReadStore } from '../store/liveReadStore';

export function useHospitalTwin(
  hospital: Hospital,
  condition: ConditionType,
  simTimeMin: number,
  tauOverrideMin?: number,
): HospitalTwinEvaluation {
  const isLive = useConnectionStore((s) => s.isLiveBackend);
  const lastSeq = useConnectionStore((s) => s.lastSeq);
  const evalGen = useLiveReadStore((s) => s.evalGeneration);
  const cached = useLiveReadStore((s) => s.hospitalTwins[`${hospital.id}:${condition}`]);
  const fetchHospitalTwin = useLiveReadStore((s) => s.fetchHospitalTwin);

  useEffect(() => {
    if (isLive && hospital?.id) {
      void fetchHospitalTwin(hospital.id, condition);
    }
  }, [isLive, hospital.id, condition, lastSeq, evalGen, fetchHospitalTwin]);

  const localFallback = useMemo(
    () =>
      evaluateHospitalTwin({
        hospital,
        condition,
        simTimeMin,
        tauOverrideMin,
      }),
    [hospital, condition, simTimeMin, tauOverrideMin],
  );

  if (isLive && cached) {
    return cached;
  }
  return localFallback;
}
