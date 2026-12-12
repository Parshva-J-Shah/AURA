import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LayoutGroup, motion } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  ArrowRightLeft,
  Clock,
  Flame,
  Plus,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { useSimStore } from '../../engine/store';
import { useCaseEvaluation } from '../../integration/hooks/useLiveEvaluation';
import { CHAOS_ACTIONS } from '../../engine/chaos';
import { CAPABILITY_MATRIX } from '../../data/capabilityMatrix';
import type { ConditionType, EmergencyCase } from '../../engine/schemas';
import { useUiStore } from '../../design/themes';
import { CityMap3D } from '../../components/map/CityMap3D';
import { KpiCard } from '../../components/ui/KpiCard';
import { ConfidenceChip } from '../../components/ui/ConfidenceChip';
import { ExplainPanel } from '../../components/ui/ExplainPanel';
import { HoldConflictBanner } from '../../components/ui/HoldConflictBanner';
import { SimChip } from '../../components/ui/SimChip';
import { useLiveReadStore } from '../../integration/store/liveReadStore';
import { useWeather } from '../../components/weather/WeatherProvider';

const MUMBAI_ORIGINS: { name: string; lat: number; lng: number }[] = [
  { name: 'Ghatkopar East', lat: 19.086, lng: 72.9082 },
  { name: 'Dadar West', lat: 19.021, lng: 72.8398 },
  { name: 'Andheri West', lat: 19.1197, lng: 72.8465 },
  { name: 'Bandra Kurla Complex', lat: 19.0652, lng: 72.868 },
  { name: 'Sion Circle', lat: 19.0402, lng: 72.863 },
  { name: 'Mulund West', lat: 19.1604, lng: 72.9412 },
];

const RESPONSIVENESS_BADGE: Record<string, string> = {
  accepted: 'Accepted ✅',
  need_5_min: 'Need 5m ⏳',
  declined: 'Declined ❌',
  unconfirmed: 'Unconfirmed ⚠️',
  pending: 'Pending ⏳',
};

export const CommandCenterPage: React.FC = () => {
  const simpleMode = useUiStore((s) => s.simpleMode);
  const { isRaining } = useWeather();

  const hospitals = useSimStore((s) => s.hospitals);
  const cases = useSimStore((s) => s.cases);
  const ambulances = useSimStore((s) => s.ambulances);
  const holds = useSimStore((s) => s.holds);
  const hourOfDay = useSimStore((s) => s.hourOfDay);
  const selectedCaseId = useSimStore((s) => s.selectedCaseId);
  const selectedHospitalId = useSimStore((s) => s.selectedHospitalId);
  const lastUpdatedAt = useSimStore((s) => s.lastUpdatedAt);

  const selectCase = useSimStore((s) => s.selectCase);
  const selectHospital = useSimStore((s) => s.selectHospital);
  const causeGroups = useLiveReadStore((s) => s.causeGroups);
  const setHourOfDay = useSimStore((s) => s.setHourOfDay);
  const overridePrimaryHospital = useSimStore((s) => s.overridePrimaryHospital);
  const activateBackupHospital = useSimStore((s) => s.activateBackupHospital);
  const requestGreenCorridor = useSimStore((s) => s.requestGreenCorridor);
  const confirmHospitalResource = useSimStore((s) => s.confirmHospitalResource);
  const createEmergencyCall = useSimStore((s) => s.createEmergencyCall);
  const triggerChaos = useSimStore((s) => s.triggerChaos);
  const resetScenario = useSimStore((s) => s.resetScenario);

  const activeCase = useMemo(
    () => cases.find((c) => c.id === selectedCaseId) ?? cases[0],
    [cases, selectedCaseId],
  );

  const evaluation = useCaseEvaluation(activeCase?.id);

  // Track previous ranks for +Δ badge on FLIP rank swaps
  const prevRanksRef = useRef<Record<string, number>>({});
  const rankDeltas = useMemo(() => {
    const deltas: Record<string, number> = {};
    for (const item of evaluation.ranked) {
      const prev = prevRanksRef.current[item.hospital.id];
      if (prev !== undefined && prev !== item.rank) {
        deltas[item.hospital.id] = prev - item.rank;
      }
    }
    return deltas;
  }, [evaluation.ranked]);

  useEffect(() => {
    const next: Record<string, number> = {};
    for (const item of evaluation.ranked) {
      next[item.hospital.id] = item.rank;
    }
    prevRanksRef.current = next;
  }, [evaluation.ranked]);

  // Override dropdown + new call modal state
  const [overrideTarget, setOverrideTarget] = useState<string>(activeCase?.primaryHospitalId ?? 'hosp-b');
  const [newCallOpen, setNewCallOpen] = useState(false);
  const [newCondition, setNewCondition] = useState<ConditionType>('stroke');
  const [newOriginIdx, setNewOriginIdx] = useState(0);
  const [newSeverity, setNewSeverity] = useState<EmergencyCase['severity']>('critical');

  useEffect(() => {
    if (activeCase?.primaryHospitalId) {
      setOverrideTarget(activeCase.primaryHospitalId);
    }
  }, [activeCase?.primaryHospitalId]);

  // Live KPI aggregates computed strictly from store
  const kpis = useMemo(() => {
    const enRouteCount = ambulances.filter((a) => a.status === 'en_route').length;
    const liveFeedCount = hospitals.filter((h) => h.feedStatus === 'live').length;
    const meanConf = Math.round(
      (evaluation.ranked.reduce((acc, r) => acc + r.evaluation.confidence, 0) /
        Math.max(1, evaluation.ranked.length)) *
        100,
    );
    const floodRoutesCount = isRaining
      ? evaluation.ranked.filter((r) => r.eta.floodDelayMin > 0 || r.eta.affectedFloodSpots.length > 0).length
      : 0;
    const pendingReplies = hospitals.filter(
      (h) => h.responsiveness === 'pending' || h.responsiveness === 'need_5_min',
    ).length;

    return { enRouteCount, liveFeedCount, meanConf, floodRoutesCount, pendingReplies };
  }, [ambulances, hospitals, evaluation.ranked, isRaining]);

  const bottleneckKey = activeCase ? CAPABILITY_MATRIX[activeCase.condition].primaryBottleneck : 'cathLab';
  const maxEtaBound = Math.max(45, ...evaluation.ranked.map((r) => r.eta.rangeMin[1]));

  const handleCreateCall = (e: React.FormEvent) => {
    e.preventDefault();
    const origin = MUMBAI_ORIGINS[newOriginIdx] ?? MUMBAI_ORIGINS[0];
    createEmergencyCall({
      condition: newCondition,
      locationName: origin.name,
      lat: origin.lat,
      lng: origin.lng,
      severity: newSeverity,
    });
    setNewCallOpen(false);
  };

  return (
    <div className="p-3 sm:p-4 space-y-3 max-w-[1600px] w-full mx-auto">
      {/* Top KPI Strip */}
      <section aria-label="Live operational KPIs" className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5">
        <KpiCard
          title="Active Cases"
          value={cases.length}
          delta={`${holds.filter((h) => h.status === 'active').length} holds`}
          sim={false}
          sparkline={[1, 2, 2, 3, cases.length]}
          definition="Current active emergencies tracked in the simulation store."
          sourceLabel="Engine Store"
          flashKey={lastUpdatedAt}
        />
        <KpiCard
          title="Ambulances En Route"
          value={kpis.enRouteCount}
          unit={`/ ${ambulances.length}`}
          delta="Live rAF GPS"
          sim={true}
          sparkline={[2, 3, 3, 4, kpis.enRouteCount]}
          definition="Simulated GPS positions across MEMS 108, private, and NGO units."
          flashKey={lastUpdatedAt}
        />
        <KpiCard
          title="Hospitals Live Feed"
          value={`${kpis.liveFeedCount}/${hospitals.length}`}
          delta="Others via reply/crew"
          sim={true}
          sparkline={[2, 2, 2, 2, kpis.liveFeedCount]}
          definition="Hospitals with simulated live feed vs one-tap reply or stale crew report."
          flashKey={lastUpdatedAt}
        />
        <KpiCard
          title="Mean Data Confidence"
          value={kpis.meanConf}
          unit="%"
          delta="c = r·exp(-age/τ)"
          formula="c = r · exp(-age / τ)"
          sim={true}
          sparkline={[62, 58, 60, kpis.meanConf, kpis.meanConf]}
          definition="Average freshness-weighted source confidence across ranked candidates."
          flashKey={lastUpdatedAt}
        />
        <KpiCard
          title="Flood-Affected Routes"
          value={kpis.floodRoutesCount}
          delta={isRaining ? 'Monsoon active' : 'Clear roads'}
          deltaGood={kpis.floodRoutesCount === 0}
          sim={true}
          sparkline={[0, 0, isRaining ? 2 : 0, kpis.floodRoutesCount]}
          definition="Candidate corridors intersecting active BMC waterlogging spots."
          flashKey={lastUpdatedAt}
        />
        <KpiCard
          title="Pending Replies"
          value={kpis.pendingReplies}
          delta="Accept != Confirmed"
          deltaGood={kpis.pendingReplies === 0}
          sim={true}
          sparkline={[4, 4, 3, kpis.pendingReplies]}
          definition="Hospitals yet to confirm handshake acceptance or 5-min hold."
          flashKey={lastUpdatedAt}
        />
      </section>

      {/* Main 3-Column Dispatcher Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
        {/* Left Rail: Active Cases + Controls */}
        <aside className="lg:col-span-3 flex flex-col gap-3">
          <div className="glass-card rounded-2xl p-3 space-y-2.5 flex-1">
            <div className="flex items-center justify-between gap-2">
              <h1 className="font-display text-sm font-bold flex items-center gap-1.5">
                <Activity className="w-4 h-4 text-pulse" />
                <span>Active Emergencies</span>
              </h1>
              <button
                type="button"
                onClick={() => setNewCallOpen(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emergency text-white text-xs font-semibold hover:brightness-110 transition-all min-h-[34px]"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Simulate emergency call</span>
              </button>
            </div>

            {/* Time-of-Day Congestion Slider */}
            <div className="rounded-xl p-2.5 bg-elevated/75 border border-[var(--border-subtle)] space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-muted flex items-center gap-1">
                  <Clock className="w-3 h-3 text-pulse" />
                  City Hour (Traffic)
                </span>
                <span className="font-mono font-semibold text-text tabular-nums flex items-center gap-1">
                  {String(hourOfDay).padStart(2, '0')}:00
                  <SimChip />
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={23}
                value={hourOfDay}
                onChange={(e) => setHourOfDay(Number(e.target.value))}
                aria-label="Simulated Mumbai hour of day"
                className="w-full accent-[var(--pulse)] cursor-pointer"
              />
            </div>

            {/* Active Cases List */}
            <div className="space-y-2 max-h-[340px] overflow-y-auto pr-0.5">
              {cases.map((c) => {
                const proto = CAPABILITY_MATRIX[c.condition];
                const isSelected = c.id === activeCase?.id;
                const primName = hospitals.find((h) => h.id === c.primaryHospitalId)?.shortLabel ?? '--';
                const backName = hospitals.find((h) => h.id === c.backupHospitalId)?.shortLabel ?? 'None';
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => selectCase(c.id)}
                    className={`w-full text-left rounded-xl p-2.5 border transition-all ${
                      isSelected
                        ? 'glass-luminous border-pulse/60'
                        : 'bg-elevated/55 border-[var(--border-subtle)] hover:bg-elevated'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-xs text-text flex items-center gap-1.5">
                        <span aria-hidden="true">{proto.emoji}</span>
                        <span>{proto.label}</span>
                      </span>
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-surface text-pulse">
                        {c.tokenId}
                      </span>
                    </div>
                    <div className="text-[11px] text-muted mt-1 truncate">{c.locationName}</div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1.5 text-[10px] font-mono">
                      <span className="px-1.5 py-0.5 rounded bg-go/15 text-go">Primary: {primName}</span>
                      <span className="px-1.5 py-0.5 rounded bg-twin/15 text-twin">Backup: {backName}</span>
                    </div>
                    {c.pnrTriggered && (
                      <div className="mt-1.5 text-[10px] font-semibold text-warn flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        <span>PNR active · {c.pnrJunctionName}</span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Scenario Savings Callout + Action Controls */}
            {activeCase && (
              <div className="rounded-xl p-3 bg-surface/85 border border-[var(--border-luminous)] space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-muted">Expected Time vs Nearest</span>
                  <span className="font-mono font-bold text-go tabular-nums">
                    {evaluation.timeSavedVsNearestMin >= 0
                      ? `${evaluation.timeSavedVsNearestMin.toFixed(1)}m faster (SIM)`
                      : `${Math.abs(evaluation.timeSavedVsNearestMin).toFixed(1)}m slower`}
                  </span>
                </div>

                {/* PNR Banner if active */}
                {evaluation.twinLock.pnrPromptActive && evaluation.twinLock.pnrMessage && (
                  <div className="p-2 rounded-lg bg-warn/15 border border-warn/50 text-[11px] text-warn font-medium">
                    🚩 {evaluation.twinLock.pnrMessage}
                  </div>
                )}

                {/* Backup Unconfirmed Warning */}
                {evaluation.twinLock.backupWarning && (
                  <div className="p-2 rounded-lg bg-emergency/15 border border-emergency/50 text-[11px] text-emergency font-medium">
                    ⚠️ {evaluation.twinLock.backupWarning}
                  </div>
                )}

                {/* Non-blocking Override / Choose Another Hospital (Rule #1) */}
                <div className="space-y-1">
                  <label htmlFor="override-hosp" className="text-[11px] font-medium text-muted block">
                    Override / choose another hospital
                  </label>
                  <div className="flex gap-1.5">
                    <select
                      id="override-hosp"
                      value={overrideTarget}
                      onChange={(e) => setOverrideTarget(e.target.value)}
                      className="flex-1 rounded-lg bg-elevated border border-[var(--border-subtle)] px-2 py-1.5 text-xs text-text"
                    >
                      {hospitals.map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.shortLabel}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => overridePrimaryHospital(activeCase.id, overrideTarget)}
                      className="px-2.5 py-1.5 rounded-lg bg-pulse text-black font-semibold text-xs hover:brightness-110"
                    >
                      Assign
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => activateBackupHospital(activeCase.id)}
                    disabled={!activeCase.backupHospitalId}
                    className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-twin/20 text-twin border border-twin/40 text-[11px] font-semibold hover:bg-twin/30 disabled:opacity-40"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    <span>Use Backup</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => requestGreenCorridor(activeCase.id)}
                    className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors ${
                      activeCase.greenCorridorStatus === 'acknowledged'
                        ? 'bg-go/20 text-go border-go/45'
                        : activeCase.greenCorridorStatus === 'requested'
                          ? 'bg-warn/20 text-warn border-warn/45'
                          : 'bg-elevated text-text border-[var(--border-subtle)] hover:border-pulse/40'
                    }`}
                    title="AURA requests green corridor clearance only; never directly controls traffic signals."
                  >
                    <span className="text-center">
                      🚦{' '}
                      {activeCase.greenCorridorStatus === 'none'
                        ? 'Req Corridor'
                        : activeCase.greenCorridorStatus === 'requested'
                          ? 'Requested'
                          : 'Ack (SIM)'}
                    </span>
                  </button>
                </div>
                <p className="text-[10px] text-muted leading-tight">
                  We request green corridor clearance only; we never control traffic signals directly.
                </p>
              </div>
            )}
          </div>
        </aside>

        {/* Center: Live 3D City Map */}
        <section aria-label="Mumbai 3D Routing Map" className="lg:col-span-5 flex flex-col">
          <div className="flex-1 min-h-[470px] lg:h-[calc(100vh-14.5rem)] lg:sticky lg:top-28">
            <CityMap3D
              mode="command"
              caseId={activeCase?.id}
              skipIntroFlyIn
              onSelectHospital={(id) => selectHospital(id)}
              onSelectCase={(id) => selectCase(id)}
            />
          </div>
        </section>

        {/* Right Drawer: FLIP-Animated Candidate Ranking + Explain Panel */}
        <section aria-label="Candidate Hospital Rankings & Explanation" className="lg:col-span-4 flex flex-col gap-3">
          <HoldConflictBanner />
          <div className="glass-card rounded-2xl p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-sm font-bold">Hospital Ranking</h2>
                <SimChip />
              </div>
              <span className="text-[10px] font-mono text-muted">
                Sorted by lowest E[T] · Filter → Rank
              </span>
            </div>

            <LayoutGroup>
              <div className="space-y-2">
                {evaluation.ranked.map((item) => {
                  const isSelected = item.hospital.id === selectedHospitalId;
                  const isPrimary = item.hospital.id === activeCase?.primaryHospitalId;
                  const isBackup = item.hospital.id === activeCase?.backupHospitalId;
                  const delta = rankDeltas[item.hospital.id];
                  const barLeftPct = Math.min(92, (item.eta.rangeMin[0] / maxEtaBound) * 100);
                  const barWidthPct = Math.max(
                    8,
                    ((item.eta.rangeMin[1] - item.eta.rangeMin[0]) / maxEtaBound) * 100,
                  );
                  const midPct = Math.min(98, (item.eta.midMin / maxEtaBound) * 100);

                  return (
                    <motion.div
                      key={item.hospital.id}
                      layout
                      transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                      onClick={() => selectHospital(item.hospital.id)}
                      className={`rounded-xl p-2.5 border cursor-pointer transition-colors ${
                        isSelected
                          ? 'glass-luminous border-pulse/60'
                          : 'bg-elevated/60 border-[var(--border-subtle)] hover:bg-elevated'
                      } ${!item.evaluation.eligible ? 'opacity-80 status-pattern-cross' : ''}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-6 h-6 rounded-lg bg-surface font-mono text-xs font-bold flex items-center justify-center shrink-0">
                            #{item.rank}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-semibold text-xs text-text truncate">
                                {item.hospital.shortLabel}
                              </span>
                              {isPrimary && (
                                <span className="px-1.5 py-0.2 rounded bg-pulse/20 text-pulse font-mono text-[9px] font-bold">
                                  PRIMARY
                                </span>
                              )}
                              {isBackup && (
                                <span className="px-1.5 py-0.2 rounded bg-twin/20 text-twin font-mono text-[9px] font-bold">
                                  BACKUP
                                </span>
                              )}
                              {delta !== undefined && delta !== 0 && (
                                <span
                                  className={`px-1 py-0.2 rounded font-mono text-[9px] font-bold ${
                                    delta > 0 ? 'bg-go/20 text-go' : 'bg-warn/20 text-warn'
                                  }`}
                                >
                                  {delta > 0 ? `+${delta}` : delta}Δ
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-muted truncate">
                              Last confirmed {item.evaluation.dataAgeMin}m ago · {item.evaluation.sourceHumanLabel}
                            </div>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="font-display text-sm font-bold tabular-nums text-pulse">
                            {item.expectedTimeMin.toFixed(1)}m
                          </div>
                          <div className="text-[9px] font-mono text-muted">E[T]</div>
                        </div>
                      </div>

                      {/* ETA Range Bar + Readiness + Confidence + Separate Acceptance */}
                      <div className="mt-2 grid grid-cols-12 gap-2 items-center text-[10px]">
                        <div className="col-span-5 space-y-1">
                          <div className="flex justify-between font-mono text-muted tabular-nums">
                            <span>ETA {item.eta.rangeMin[0]}–{item.eta.rangeMin[1]}m</span>
                            <span>({item.eta.midMin}m)</span>
                          </div>
                          <div className="relative h-2 rounded-full bg-surface overflow-hidden">
                            <div
                              className="absolute top-0 bottom-0 rounded-full bg-pulse/45 border border-pulse/70"
                              style={{ left: `${barLeftPct}%`, width: `${barWidthPct}%` }}
                            />
                            <div
                              className="absolute top-0 bottom-0 w-0.5 bg-white"
                              style={{ left: `${midPct}%` }}
                            />
                          </div>
                        </div>

                        <div className="col-span-4 flex flex-col gap-1">
                          <span className="font-mono font-semibold text-text tabular-nums">
                            Ready: {item.evaluation.readinessScore}/100
                          </span>
                          <ConfidenceChip band={item.evaluation.confidenceBand} />
                        </div>

                        <div className="col-span-3 flex flex-col items-end gap-1">
                          <span className="font-mono text-[9px] text-text">
                            {RESPONSIVENESS_BADGE[item.hospital.responsiveness] ?? 'Pending'}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              confirmHospitalResource(
                                item.hospital.id,
                                bottleneckKey,
                                !item.evaluation.bottleneckConfirmed,
                              );
                            }}
                            className={`px-1.5 py-0.5 rounded text-[9px] font-mono border ${
                              item.evaluation.bottleneckConfirmed
                                ? 'border-go/40 bg-go/15 text-go'
                                : 'border-warn/40 bg-warn/15 text-warn'
                            }`}
                            title={`Toggle ${bottleneckKey} confirmation`}
                          >
                            {item.evaluation.bottleneckConfirmed ? `✅ ${bottleneckKey}` : `Confirm ${bottleneckKey}`}
                          </button>
                        </div>
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            </LayoutGroup>
          </div>

          {!simpleMode && (
            <ExplainPanel
              ranked={evaluation.ranked}
              selectedHospitalId={selectedHospitalId}
              primaryHospitalId={activeCase?.primaryHospitalId ?? null}
              backupHospitalId={activeCase?.backupHospitalId ?? null}
              explainMeta={evaluation.explainMeta}
            />
          )}
        </section>
      </div>

      {/* Bottom Chaos Control Strip + Live Timeline */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-3">
        <div className="xl:col-span-7 glass-card rounded-2xl p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-xs sm:text-sm font-bold flex items-center gap-1.5">
              <Flame className="w-4 h-4 text-emergency" />
              <span>Chaos Cascade Triggers</span>
              <SimChip />
            </h2>
            <button
              type="button"
              onClick={resetScenario}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-elevated hover:bg-surface border border-[var(--border-subtle)] text-xs font-medium text-muted hover:text-text"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset scenario</span>
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {CHAOS_ACTIONS.map((action) => (
              <button
                key={action.id}
                type="button"
                onClick={() => triggerChaos(action.id)}
                title={action.shortEffect}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-elevated/85 hover:bg-emergency/15 border border-[var(--border-subtle)] hover:border-emergency/45 text-xs font-medium text-text transition-all active:scale-95 min-h-[38px]"
              >
                <span aria-hidden="true">{action.emoji}</span>
                <span>{action.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Live Event Timeline */}
        <div className="xl:col-span-5 glass-card rounded-2xl p-3 space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xs sm:text-sm font-bold flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-pulse" />
              <span>Case Event Timeline</span>
            </h2>
            <div className="flex items-center gap-1.5">
              {Object.values(causeGroups)
                .slice(-2)
                .map((cg) => (
                  <span
                    key={cg.causeId}
                    className="px-1.5 py-0.5 rounded bg-pulse/10 text-pulse font-mono text-[9px]"
                    title={`${cg.events.map((e) => e.type).join(' → ')}`}
                  >
                    {cg.events.length}× {cg.causeId.slice(0, 10)}
                  </span>
                ))}
              <span className="font-mono text-[10px] text-muted">{activeCase?.tokenId}</span>
            </div>
          </div>
          <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
            {(activeCase?.timeline ?? []).map((ev) => (
              <div
                key={ev.id}
                className="flex items-start gap-2 text-[11px] p-1.5 rounded-lg bg-elevated/55 border border-[var(--border-subtle)]"
              >
                <span
                  className={`w-2 h-2 rounded-full mt-1 shrink-0 ${
                    ev.severity === 'critical'
                      ? 'bg-emergency'
                      : ev.severity === 'warn'
                        ? 'bg-warn'
                        : ev.severity === 'success'
                          ? 'bg-go'
                          : 'bg-pulse'
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-text">{ev.title}</div>
                  <div className="text-muted text-[10px] leading-snug">{ev.detail}</div>
                </div>
                <span className="font-mono text-[10px] text-muted shrink-0">t+{ev.simTimeMin}m</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Simulate Emergency Call Modal */}
      {newCallOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Simulate emergency call"
        >
          <form
            onSubmit={handleCreateCall}
            className="glass-luminous w-full max-w-md rounded-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-emergency" />
                <span>Simulate Emergency Call</span>
                <SimChip />
              </h2>
              <button
                type="button"
                onClick={() => setNewCallOpen(false)}
                className="p-1 rounded-lg text-muted hover:text-text"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-muted mb-1">Condition Protocol</label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  {(Object.keys(CAPABILITY_MATRIX) as ConditionType[]).map((cond) => {
                    const p = CAPABILITY_MATRIX[cond];
                    const active = newCondition === cond;
                    return (
                      <button
                        key={cond}
                        type="button"
                        onClick={() => setNewCondition(cond)}
                        className={`px-2.5 py-2 rounded-xl border text-left font-medium transition-colors ${
                          active ? 'bg-pulse/20 border-pulse text-text' : 'bg-elevated/70 border-[var(--border-subtle)] text-muted'
                        }`}
                      >
                        <span className="mr-1">{p.emoji}</span>
                        <span>{cond.toUpperCase()}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label htmlFor="origin-select" className="block font-medium text-muted mb-1">
                  Incident Location (Mumbai)
                </label>
                <select
                  id="origin-select"
                  value={newOriginIdx}
                  onChange={(e) => setNewOriginIdx(Number(e.target.value))}
                  className="w-full rounded-xl bg-elevated border border-[var(--border-subtle)] px-3 py-2 text-text"
                >
                  {MUMBAI_ORIGINS.map((o, idx) => (
                    <option key={o.name} value={idx}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-medium text-muted mb-1">Acuity / Severity</label>
                <div className="flex gap-2">
                  {(['critical', 'urgent', 'moderate'] as const).map((sev) => (
                    <button
                      key={sev}
                      type="button"
                      onClick={() => setNewSeverity(sev)}
                      className={`flex-1 py-2 rounded-xl border font-mono text-xs uppercase ${
                        newSeverity === sev
                          ? 'bg-emergency/20 border-emergency text-emergency font-bold'
                          : 'bg-elevated/70 border-[var(--border-subtle)] text-muted'
                      }`}
                    >
                      {sev}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setNewCallOpen(false)}
                className="px-3 py-2 rounded-xl bg-elevated text-xs text-muted hover:text-text"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-emergency text-white text-xs font-semibold shadow-glowEmergency hover:brightness-110"
              >
                Dispatch &amp; Rank Hospitals
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
