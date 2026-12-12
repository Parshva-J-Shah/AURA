import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactECharts from 'echarts-for-react';
import { FlaskConical, Play, RotateCcw, Sliders } from 'lucide-react';
import { useSimStore } from '../../engine/store';
import { useUiStore } from '../../design/themes';
import { runSeededBenchmark, type BenchmarkRunResult } from '../../engine/benchmarkEngine';
import { DEFAULT_ASSUMPTIONS } from '../../engine/scenarios';
import { SimChip } from '../../components/ui/SimChip';
import { useConnectionStore } from '../../integration/connection/connectionStore';
import { useLiveReadStore } from '../../integration/store/liveReadStore';

export const BenchmarkLabPage: React.FC = () => {
  const theme = useUiStore((s) => s.theme);
  const assumptions = useSimStore((s) => s.assumptions);
  const updateAssumptions = useSimStore((s) => s.updateAssumptions);
  const isLiveBackend = useConnectionStore((s) => s.isLiveBackend);
  const liveBenchmark = useLiveReadStore((s) => s.liveBenchmark);
  const liveProgress = useLiveReadStore((s) => s.benchmarkProgressPct);
  const runLiveBenchmark = useLiveReadStore((s) => s.runLiveBenchmark);

  const [prealertSavingMin, setPrealertSavingMin] = useState<number>(3.0);
  const [liveProb, setLiveProb] = useState<number>(0.84);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(100);
  const [localResult, setLocalResult] = useState<BenchmarkRunResult>(() =>
    runSeededBenchmark({ totalCases: 1000, assumptions }),
  );
  const result = isLiveBackend && liveBenchmark ? liveBenchmark : localResult;
  const effectiveProgress = isLiveBackend && running && liveProgress !== null ? liveProgress : progress;
  const workerRef = useRef<Worker | null>(null);

  useEffect(() => {
    if (isLiveBackend && !liveBenchmark) {
      setRunning(true);
      void runLiveBenchmark({
        totalCases: 1000,
        prealertDoorSavingMin: prealertSavingMin,
        trueReadyLiveProb: liveProb,
        trueReadyStaleProb: 0.62,
      }).finally(() => {
        setProgress(100);
        setRunning(false);
      });
    }
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    };
    // Run initial live benchmark once when entering live Benchmark Lab
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLiveBackend]);

  const runInWorker = () => {
    workerRef.current?.terminate();
    setRunning(true);
    setProgress(8);

    if (isLiveBackend) {
      void runLiveBenchmark({
        totalCases: 1000,
        prealertDoorSavingMin: prealertSavingMin,
        trueReadyLiveProb: liveProb,
        trueReadyStaleProb: 0.62,
      }).finally(() => {
        setProgress(100);
        setRunning(false);
      });
      return;
    }

    try {
      const worker = new Worker(new URL('../../engine/bench.worker.ts', import.meta.url), {
        type: 'module',
      });
      workerRef.current = worker;

      worker.onmessage = (ev: MessageEvent<{ type: string; pct?: number; result?: BenchmarkRunResult }>) => {
        if (ev.data.type === 'PROGRESS' && typeof ev.data.pct === 'number') {
          setProgress(Math.max(10, ev.data.pct));
        } else if (ev.data.type === 'RESULT' && ev.data.result) {
          setLocalResult(ev.data.result);
          setProgress(100);
          setRunning(false);
          worker.terminate();
        }
      };

      worker.onerror = () => {
        // Fallback synchronously if worker blocked in constrained env
        setLocalResult(runSeededBenchmark({ totalCases: 1000, assumptions }));
        setProgress(100);
        setRunning(false);
      };

      worker.postMessage({ totalCases: 1000, assumptions });
    } catch {
      setLocalResult(runSeededBenchmark({ totalCases: 1000, assumptions }));
      setProgress(100);
      setRunning(false);
    }
  };

  const textCol = theme === 'dark' ? '#E8EEFF' : '#0B1220';
  const mutedCol = theme === 'dark' ? '#8A97B8' : '#55627F';
  const gridCol = theme === 'dark' ? 'rgba(138, 151, 184, 0.14)' : 'rgba(11, 18, 32, 0.1)';

  const policyChart = useMemo(
    () => ({
      color: ['#22D3EE', '#A78BFA'],
      tooltip: { trigger: 'axis' },
      legend: { textStyle: { color: mutedCol, fontSize: 11 }, top: 0 },
      grid: { left: 45, right: 18, top: 44, bottom: 26 },
      xAxis: {
        type: 'category',
        data: result.policies.map((p) => p.label),
        axisLabel: { color: mutedCol, fontSize: 10 },
        axisLine: { lineStyle: { color: gridCol } },
      },
      yAxis: {
        type: 'value',
        name: 'min',
        axisLabel: { color: mutedCol, fontSize: 10 },
        splitLine: { lineStyle: { color: gridCol } },
      },
      series: [
        { name: 'Mean (min)', type: 'bar', data: result.policies.map((p) => p.meanTimeMin), itemStyle: { color: '#22D3EE' } },
        { name: 'P90 Tail (min)', type: 'bar', data: result.policies.map((p) => p.p90TimeMin), itemStyle: { color: '#A78BFA' } },
      ],
    }),
    [result.policies, mutedCol, gridCol],
  );

  const stressChart = useMemo(
    () => ({
      tooltip: { trigger: 'axis' },
      legend: { textStyle: { color: mutedCol, fontSize: 11 }, top: 0 },
      grid: { left: 45, right: 18, top: 44, bottom: 26 },
      xAxis: {
        type: 'category',
        data: result.coverageStress.map((c) => `${c.coveragePct}% Live Feed`),
        axisLabel: { color: mutedCol, fontSize: 10 },
      },
      yAxis: {
        type: 'value',
        name: 'mean min',
        axisLabel: { color: mutedCol, fontSize: 10 },
        splitLine: { lineStyle: { color: gridCol } },
      },
      series: [
        { name: 'Nearest', type: 'line', data: result.coverageStress.map((c) => c.nearestMeanMin), itemStyle: { color: '#FF3D57' } },
        { name: 'Nearest+Check', type: 'line', data: result.coverageStress.map((c) => c.nearestCheckMeanMin), itemStyle: { color: '#FFB020' } },
        { name: 'AURA', type: 'line', data: result.coverageStress.map((c) => c.auraMeanMin), itemStyle: { color: '#2EE59D' }, lineStyle: { width: 3 } },
      ],
    }),
    [result.coverageStress, mutedCol, gridCol],
  );

  const ablationChart = useMemo(
    () => ({
      tooltip: { trigger: 'axis' },
      grid: { left: 150, right: 32, top: 14, bottom: 26 },
      xAxis: {
        type: 'value',
        name: 'mean min',
        axisLabel: { color: mutedCol, fontSize: 10 },
        splitLine: { lineStyle: { color: gridCol } },
      },
      yAxis: {
        type: 'category',
        data: result.ablation.map((a) => a.label).reverse(),
        axisLabel: { color: mutedCol, fontSize: 10 },
      },
      series: [
        {
          type: 'bar',
          data: result.ablation
            .map((a, idx) => ({ value: a.meanTimeMin, itemStyle: { color: idx === 0 ? '#2EE59D' : '#A78BFA' } }))
            .reverse(),
          label: { show: true, position: 'right', color: textCol, fontSize: 10, formatter: '{c}m' },
        },
      ],
    }),
    [result.ablation, mutedCol, gridCol, textCol],
  );

  return (
    <div className="p-3 sm:p-5 max-w-[1600px] w-full mx-auto space-y-4">
      {/* Honest Disclaimer Banner */}
      <div className="glass-luminous rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 border-warn/40">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-twin/15 border border-twin/40 flex items-center justify-center">
            <FlaskConical className="w-5 h-5 text-twin" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-display text-lg font-bold text-text">
                {isLiveBackend ? 'Benchmark Lab (Backend Engine)' : 'Benchmark Lab (Web Worker)'}
              </h1>
              <SimChip label="SIMULATION RESULTS" />
            </div>
            <p className="text-xs text-warn font-medium">
              Simulation results. Not real-world outcomes. Seeded PRNG ({result.seed}) — whatever the engine computes is shown honestly.
              {isLiveBackend && liveBenchmark?.auraWon === false
                ? ` Honest finding: AURA (${liveBenchmark.auraDeltaVsNearestMin}m vs nearest) did not win under this adverse parameter configuration.`
                : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={runInWorker}
            disabled={running}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-pulse text-black font-bold text-xs hover:brightness-110 active:scale-95 transition-all disabled:opacity-60"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>{running ? `Simulating ${effectiveProgress}%...` : '▶ Run 1,000 simulated emergencies'}</span>
          </button>
          <button
            type="button"
            onClick={() => updateAssumptions({ ...DEFAULT_ASSUMPTIONS })}
            className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-elevated border border-[var(--border-subtle)] text-xs text-muted hover:text-text"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset defaults</span>
          </button>
        </div>
      </div>

      {/* Live Policy Race Progress Lanes */}
      <div className="glass-card rounded-2xl p-4 space-y-2.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-text">
            Policy Simulation Cohort ({result.totalCases} synthetic cases across 5 conditions × 3 city states)
          </span>
          <span className="font-mono text-pulse">Seed: {result.seed}</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {result.policies.map((p, idx) => {
            const laneWidth = running ? Math.min(100, effectiveProgress - idx * 4) : 100;
            const col = idx === 2 ? 'bg-pulse' : idx === 1 ? 'bg-warn' : 'bg-emergency';
            return (
              <div key={p.policy} className="rounded-xl p-3 bg-elevated/70 border border-[var(--border-subtle)] space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-text">{p.label}</span>
                  <SimChip />
                </div>
                <div className="h-2 rounded-full bg-surface overflow-hidden">
                  <div className={`h-full transition-all duration-200 ${col}`} style={{ width: `${Math.max(8, laneWidth)}%` }} />
                </div>
                <div className="grid grid-cols-3 gap-1 font-mono text-[11px] pt-1">
                  <div>
                    <div className="text-[10px] text-muted">Mean</div>
                    <div className="font-bold text-text">{p.meanTimeMin}m</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-muted">P90</div>
                    <div className="font-bold text-text">{p.p90TimeMin}m</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-muted">Conflicts</div>
                    <div className="font-bold text-text">{p.bedConflicts}</div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Tunable Assumptions + Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Editable Assumptions Sliders */}
        <aside className="lg:col-span-4 glass-card rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold flex items-center gap-1.5">
              <Sliders className="w-4 h-4 text-pulse" />
              <span>Simulator Assumptions</span>
            </h2>
            <SimChip label="ASSUMPTION" />
          </div>
          <p className="text-[11px] text-muted">
            Adjust model assumptions (labelled &ldquo;assumption, tuned in simulator&rdquo;) and click Re-run to test sensitivity honestly.
          </p>

          {[
            { key: 'rLiveFeed' as const, label: 'Live feed reliability r', min: 0.4, max: 0.99, step: 0.01 },
            { key: 'rHospitalReply' as const, label: 'Hospital confirmation r', min: 0.4, max: 0.99, step: 0.01 },
            { key: 'rCrewReport' as const, label: 'Crew arrival report r', min: 0.3, max: 0.95, step: 0.01 },
            { key: 'tauMinutes' as const, label: 'Decay half-life τ (min)', min: 10, max: 60, step: 2 },
            { key: 'ambulanceSpeedFactor' as const, label: 'Ambulance speed factor', min: 0.6, max: 1.4, step: 0.05 },
          ].map((ctl) => (
            <div key={ctl.key} className="space-y-1 text-xs">
              <div className="flex justify-between">
                <span className="text-muted">{ctl.label}</span>
                <span className="font-mono font-bold text-pulse tabular-nums">
                  {assumptions[ctl.key]}
                </span>
              </div>
              <input
                type="range"
                min={ctl.min}
                max={ctl.max}
                step={ctl.step}
                value={assumptions[ctl.key]}
                onChange={(e) => updateAssumptions({ [ctl.key]: Number(e.target.value) })}
                className="w-full accent-[var(--pulse)] cursor-pointer"
              />
            </div>
          ))}

          {isLiveBackend && (
            <>
              <div className="space-y-1 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted">Pre-alert door saving (min)</span>
                  <span className="font-mono font-bold text-pulse tabular-nums">{prealertSavingMin}</span>
                </div>
                <input
                  type="range"
                  min={-15}
                  max={10}
                  step={1}
                  value={prealertSavingMin}
                  onChange={(e) => setPrealertSavingMin(Number(e.target.value))}
                  aria-label="Pre-alert door saving minutes"
                  className="w-full accent-[var(--pulse)] cursor-pointer"
                />
              </div>
              <div className="space-y-1 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted">True ready prob (live feed)</span>
                  <span className="font-mono font-bold text-pulse tabular-nums">{liveProb}</span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={0.98}
                  step={0.02}
                  value={liveProb}
                  onChange={(e) => setLiveProb(Number(e.target.value))}
                  aria-label="True live-feed readiness rate"
                  className="w-full accent-[var(--pulse)] cursor-pointer"
                />
              </div>
            </>
          )}

          <div className="space-y-1 text-xs">
            <label htmlFor="seed-input" className="text-muted block">
              PRNG Seed (mulberry32)
            </label>
            <div className="flex gap-2">
              <input
                id="seed-input"
                type="number"
                value={assumptions.seed}
                onChange={(e) => updateAssumptions({ seed: Number(e.target.value) || 202604 })}
                className="flex-1 rounded-xl bg-elevated border border-[var(--border-subtle)] px-3 py-1.5 font-mono text-xs text-text"
              />
              <button
                type="button"
                onClick={runInWorker}
                className="px-3 py-1.5 rounded-xl bg-pulse text-black font-bold text-xs"
              >
                Re-run
              </button>
            </div>
          </div>
        </aside>

        {/* Results Charts */}
        <section className="lg:col-span-8 grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <div className="glass-card rounded-2xl p-3.5 space-y-2">
            <div className="flex justify-between items-center">
              <h3 className="text-xs font-bold">Policy Comparison: Mean &amp; P90 (simulation result)</h3>
              <SimChip />
            </div>
            <ReactECharts option={policyChart} style={{ height: 230 }} />
          </div>

          <div className="glass-card rounded-2xl p-3.5 space-y-2">
            <div className="flex justify-between items-center">
              <h3 className="text-xs font-bold">Live-Feed Coverage Stress Test 0/30/70% (simulation result)</h3>
              <SimChip />
            </div>
            <ReactECharts option={stressChart} style={{ height: 230 }} />
          </div>

          <div className="md:col-span-2 glass-card rounded-2xl p-3.5 space-y-2">
            <div className="flex justify-between items-center">
              <h3 className="text-xs font-bold">Flagship Ablation: Switching Off One Feature at a Time (simulation result)</h3>
              <SimChip />
            </div>
            <ReactECharts option={ablationChart} style={{ height: 220 }} />
          </div>
        </section>
      </div>
    </div>
  );
};
