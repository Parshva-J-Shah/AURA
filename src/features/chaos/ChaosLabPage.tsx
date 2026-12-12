import React, { useEffect, useMemo, useState } from 'react';
import { Flame, Play, RefreshCw, RotateCcw, SkipBack, SkipForward } from 'lucide-react';
import { useSimStore } from '../../engine/store';
import { CHAOS_ACTIONS } from '../../engine/chaos';
import { CityMap3D } from '../../components/map/CityMap3D';
import { SimChip } from '../../components/ui/SimChip';
import { useCaseEvaluation } from '../../integration/hooks/useLiveEvaluation';
import { useConnectionStore } from '../../integration/connection/connectionStore';
import { useLiveReadStore } from '../../integration/store/liveReadStore';
import { liveCommands } from '../../integration/commands/liveCommands';

export const ChaosLabPage: React.FC = () => {
  const cases = useSimStore((s) => s.cases);
  const selectedCaseId = useSimStore((s) => s.selectedCaseId);
  const triggerChaos = useSimStore((s) => s.triggerChaos);
  const resetScenario = useSimStore((s) => s.resetScenario);
  const isLiveBackend = useConnectionStore((s) => s.isLiveBackend);
  const backendSeed = useConnectionStore((s) => s.seed);
  const replayStatus = useLiveReadStore((s) => s.replayStatus);
  const liveScenarios = useLiveReadStore((s) => s.liveScenarios);
  const fetchScenarios = useLiveReadStore((s) => s.fetchScenarios);
  const causeGroups = useLiveReadStore((s) => s.causeGroups);

  const activeCase = useMemo(
    () => cases.find((c) => c.id === selectedCaseId) ?? cases[0],
    [cases, selectedCaseId],
  );
  const evaluation = useCaseEvaluation(activeCase?.id);

  const [pendingChaos, setPendingChaos] = useState<string | null>(null);
  const [simSpeed, setSimSpeed] = useState<number>(1);
  const [replaying, setReplaying] = useState(false);

  useEffect(() => {
    if (isLiveBackend) {
      void fetchScenarios();
    }
  }, [isLiveBackend, fetchScenarios]);

  const auraPick = evaluation.twinLock.primary;
  const nearestPick =
    evaluation.ranked.find((r) => r.hospital.id === activeCase?.baselineNearestHospitalId) ??
    evaluation.ranked.find((r) => r.distanceRank === 1);

  const timeline = activeCase?.timeline ?? [];
  const [replayIdx, setReplayIdx] = useState(0);

  const visibleEvents = timeline.slice(0, Math.max(1, timeline.length - replayIdx));

  const runGuidedCascade = () => {
    resetScenario();
    window.setTimeout(() => triggerChaos('hindmata_flooded'), 400);
    window.setTimeout(() => triggerChaos('second_emergency'), 1100);
    window.setTimeout(() => triggerChaos('hospital_b_cath_unavailable'), 1900);
  };

  return (
    <div className="p-3 sm:p-5 max-w-[1600px] w-full mx-auto space-y-4">
      {/* Header & Controls */}
      <div className="glass-luminous rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Flame className="w-5 h-5 text-emergency" />
            <h1 className="font-display text-lg font-bold text-text">Chaos Lab — Side-by-Side Split Playground</h1>
            <SimChip />
          </div>
          <p className="text-xs text-muted mt-0.5">
            Compare AURA Expected-Delay + Twin-Lock (left) vs Nearest-First baseline (right) as monsoon failures hit live.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isLiveBackend && (
            <>
              <div className="inline-flex items-center rounded-xl bg-elevated border border-[var(--border-subtle)] p-0.5 text-[11px] font-mono">
                {[1, 2, 10].map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    onClick={() => {
                      setSimSpeed(sp);
                      void liveCommands.setSimSpeed(sp);
                    }}
                    className={`px-2 py-1 rounded-lg ${simSpeed === sp ? 'bg-pulse text-black font-bold' : 'text-muted hover:text-text'}`}
                  >
                    ×{sp}
                  </button>
                ))}
              </div>
              {liveScenarios.length > 0 && (
                <select
                  aria-label="Load scenario"
                  defaultValue=""
                  onChange={(e) => {
                    if (e.target.value) void liveCommands.loadScenario(e.target.value);
                  }}
                  className="rounded-xl bg-elevated border border-[var(--border-subtle)] px-2.5 py-2 text-xs text-text"
                >
                  <option value="" disabled>
                    Scenario ({liveScenarios.length})
                  </option>
                  {liveScenarios.map((sc) => (
                    <option key={String(sc.id)} value={String(sc.id)}>
                      {String(sc.title ?? sc.id)}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                disabled={replaying}
                onClick={() => {
                  setReplaying(true);
                  void liveCommands.replayDeterministic().finally(() => setReplaying(false));
                }}
                data-testid="replay-hash-btn"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-twin/20 border border-twin/45 text-xs font-semibold text-twin hover:bg-twin/30"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${replaying ? 'animate-spin' : ''}`} />
                <span>{replaying ? 'Replaying...' : `Replay Seed ${backendSeed ?? 202604}`}</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={runGuidedCascade}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emergency text-white font-bold text-xs shadow-glowEmergency hover:brightness-110"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Run Full Chaos Chain</span>
          </button>
          <button
            type="button"
            onClick={() => {
              resetScenario();
              setReplayIdx(0);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-elevated border border-[var(--border-subtle)] text-xs font-semibold text-text hover:text-pulse"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset scenario</span>
          </button>
        </div>
      </div>

      {isLiveBackend && replayStatus && (
        <div
          data-testid="replay-status-banner"
          className={`glass-card rounded-xl px-4 py-2 text-xs font-mono flex flex-wrap items-center justify-between gap-2 border ${
            replayStatus.matched === true
              ? 'border-go/50 text-go'
              : replayStatus.matched === false
                ? 'border-warn/50 text-warn'
                : 'border-pulse/40 text-pulse'
          }`}
        >
          <span>
            {replayStatus.matched === true
              ? 'Replay matched ✅'
              : replayStatus.matched === false
                ? 'Differs ⚠️'
                : 'Baseline Replay Recorded'} · Seed {replayStatus.seed}
          </span>
          <span className="text-muted">Chain tip: {replayStatus.chainTip.slice(0, 16)}…</span>
        </div>
      )}

      {/* Before / After Animated Comparison */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="glass-card rounded-2xl p-4 border-pulse/40">
          <div className="flex items-center justify-between text-xs text-pulse font-mono">
            <span>AURA Policy</span>
            <SimChip />
          </div>
          <div className="font-display text-2xl font-bold text-text mt-1">
            {auraPick?.hospital.shortLabel ?? 'Hospital B'} · {auraPick?.expectedTimeMin.toFixed(1) ?? '42.2'} min
          </div>
          <div className="text-xs text-muted mt-0.5">
            Readiness {auraPick?.evaluation.readinessScore ?? 92}/100 · Backup {evaluation.twinLock.backup?.hospital.shortLabel ?? 'Hospital C'}
          </div>
        </div>

        <div className="glass-card rounded-2xl p-4 border-emergency/40">
          <div className="flex items-center justify-between text-xs text-emergency font-mono">
            <span>Nearest-First Baseline</span>
            <SimChip />
          </div>
          <div className="font-display text-2xl font-bold text-text mt-1">
            {nearestPick?.hospital.shortLabel ?? 'Hospital A'} · {nearestPick?.expectedTimeMin.toFixed(1) ?? '50.8'} min
          </div>
          <div className="text-xs text-muted mt-0.5">
            Readiness {nearestPick?.evaluation.readinessScore ?? 37}/100 · High detour risk (+{nearestPick?.hospital.detourPenaltyMin ?? 25}m)
          </div>
        </div>

        <div className="glass-luminous rounded-2xl p-4 border-go/50">
          <div className="flex items-center justify-between text-xs text-go font-mono">
            <span>Expected Time Saved (SIM)</span>
            <SimChip />
          </div>
          <div className="font-display text-3xl font-bold text-go tabular-nums mt-1">
            {evaluation.timeSavedVsNearestMin >= 0
              ? `+${evaluation.timeSavedVsNearestMin.toFixed(1)} min`
              : `${evaluation.timeSavedVsNearestMin.toFixed(1)} min`}
          </div>
          <div className="text-xs text-muted mt-0.5">
            Reduced expected time to treatment (simulation result)
          </div>
        </div>
      </div>

      {/* Synced Split 3D Maps */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <div className="text-xs font-mono font-bold text-pulse px-1">
            AURA Route ({auraPick?.hospital.shortLabel}) + Twin-Lock Backup
          </div>
          <div className="h-[420px]">
            <CityMap3D mode="chaos" caseId={activeCase?.id} skipIntroFlyIn />
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="text-xs font-mono font-bold text-emergency px-1">
            Nearest-First Baseline ({nearestPick?.hospital.shortLabel})
          </div>
          <div className="h-[420px]">
            <CityMap3D mode="chaos" caseId={activeCase?.id} forceNearestBaseline skipIntroFlyIn />
          </div>
        </div>
      </div>

      {/* Chaos Buttons + Replay Scrubber */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        <div className="lg:col-span-6 glass-card rounded-2xl p-4 space-y-2.5">
          <h2 className="font-display text-sm font-bold">Trigger Individual Failures</h2>
          <div className="flex flex-wrap gap-2">
            {CHAOS_ACTIONS.map((a) => (
              <button
                key={a.id}
                type="button"
                disabled={pendingChaos === a.id}
                onClick={() => {
                  if (isLiveBackend) {
                    setPendingChaos(a.id);
                    void liveCommands.triggerChaos(a.id).finally(() => setPendingChaos(null));
                  } else {
                    triggerChaos(a.id);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-elevated hover:bg-emergency/15 border border-[var(--border-subtle)] hover:border-emergency/45 text-xs font-medium min-h-[40px]"
              >
                <span aria-hidden="true">{a.emoji}</span>
                <span>{pendingChaos === a.id ? 'Sending…' : a.label}</span>
              </button>
            ))}
          </div>
          {isLiveBackend && Object.keys(causeGroups).length > 0 && (
            <div className="pt-2 border-t border-[var(--border-subtle)] space-y-1">
              <div className="text-[10px] font-mono uppercase text-muted">Causal Cascade Groups (cause_id)</div>
              <div className="flex flex-wrap gap-1.5">
                {Object.values(causeGroups)
                  .slice(-4)
                  .map((g) => (
                    <span
                      key={g.causeId}
                      className="px-2 py-1 rounded-lg bg-elevated/80 border border-[var(--border-subtle)] text-[10px] font-mono text-pulse"
                    >
                      {g.title} ({g.events.length} events)
                    </span>
                  ))}
              </div>
            </div>
          )}
        </div>

        <div className="lg:col-span-6 glass-card rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold">Cascade Replay Scrubber</h2>
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => setReplayIdx((i) => Math.min(Math.max(0, timeline.length - 1), i + 1))}
                className="p-1.5 rounded-lg bg-elevated border border-[var(--border-subtle)]"
                aria-label="Step back in timeline"
              >
                <SkipBack className="w-3.5 h-3.5" />
              </button>
              <span className="font-mono text-[11px] text-pulse">
                {visibleEvents.length}/{timeline.length} events
              </span>
              <button
                type="button"
                onClick={() => setReplayIdx((i) => Math.max(0, i - 1))}
                className="p-1.5 rounded-lg bg-elevated border border-[var(--border-subtle)]"
                aria-label="Step forward in timeline"
              >
                <SkipForward className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <input
            type="range"
            min={0}
            max={Math.max(0, timeline.length - 1)}
            value={Math.max(0, timeline.length - 1 - replayIdx)}
            onChange={(e) => setReplayIdx(Math.max(0, timeline.length - 1 - Number(e.target.value)))}
            aria-label="Cascade replay scrubber"
            className="w-full accent-[var(--pulse)]"
          />

          <div className="max-h-36 overflow-y-auto space-y-1.5">
            {visibleEvents.map((ev) => (
              <div key={ev.id} className="p-2 rounded-xl bg-elevated/60 border border-[var(--border-subtle)] text-xs">
                <div className="font-semibold text-text">{ev.title}</div>
                <div className="text-[11px] text-muted">{ev.detail}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
