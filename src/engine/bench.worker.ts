import { runSeededBenchmark } from './benchmarkEngine';
import type { EngineAssumptions } from './schemas';

export interface BenchWorkerRequest {
  totalCases: number;
  assumptions: EngineAssumptions;
}

self.onmessage = (ev: MessageEvent<BenchWorkerRequest>) => {
  const { totalCases, assumptions } = ev.data;
  const result = runSeededBenchmark({
    totalCases,
    assumptions,
    onProgress: (pct) => {
      self.postMessage({ type: 'PROGRESS', pct });
    },
  });
  self.postMessage({ type: 'RESULT', result });
};
