import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Compass,
  Minus,
  Navigation,
  Plus,
  RefreshCw,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useSimStore } from '../../engine/store';
import { useCaseEvaluation } from '../../integration/hooks/useLiveEvaluation';
import { useConnectionStore } from '../../integration/connection/connectionStore';
import { useLiveReadStore } from '../../integration/store/liveReadStore';
import { liveCommands } from '../../integration/commands/liveCommands';
import { fetchAndCacheCrewBundle, readOutbox } from '../../integration/offline/crewOutbox';
import { HoldConflictBanner } from '../../components/ui/HoldConflictBanner';
import { CAPABILITY_MATRIX } from '../../data/capabilityMatrix';
import { CityMap3D } from '../../components/map/CityMap3D';
import { ConfidenceChip } from '../../components/ui/ConfidenceChip';
import { SimChip } from '../../components/ui/SimChip';
import { MedicMascot, type MedicMood } from '../../components/characters/MedicMascot';
import { DecorativeEcg } from '../../components/characters/DecorativeEcg';
import { useWeather } from '../../components/weather/WeatherProvider';

export const CrewAppPage: React.FC = () => {
  const { isRaining } = useWeather();
  const hospitals = useSimStore((s) => s.hospitals);
  const cases = useSimStore((s) => s.cases);
  const ambulances = useSimStore((s) => s.ambulances);
  const selectedCaseId = useSimStore((s) => s.selectedCaseId);
  const overridePrimaryHospital = useSimStore((s) => s.overridePrimaryHospital);
  const activateBackupHospital = useSimStore((s) => s.activateBackupHospital);
  const toggleCrewTunnelMode = useSimStore((s) => s.toggleCrewTunnelMode);
  const syncOfflineQueue = useSimStore((s) => s.syncOfflineQueue);
  const submitCrewArrivalReport = useSimStore((s) => s.submitCrewArrivalReport);
  const isLiveBackend = useConnectionStore((s) => s.isLiveBackend);
  const connState = useConnectionStore((s) => s.state);
  const extrapolatedAmbulances = useLiveReadStore((s) => s.extrapolatedAmbulances);

  const activeCase = useMemo(
    () => cases.find((c) => c.id === selectedCaseId) ?? cases[0],
    [cases, selectedCaseId],
  );
  const activeAmb = useMemo(
    () => ambulances.find((a) => a.caseId === activeCase?.id) ?? ambulances[0],
    [ambulances, activeCase],
  );
  const evaluation = useCaseEvaluation(activeCase?.id);

  const primaryRanked =
    evaluation.ranked.find((r) => r.hospital.id === activeCase?.primaryHospitalId) ??
    evaluation.twinLock.primary;
  const backupRanked =
    evaluation.ranked.find((r) => r.hospital.id === activeCase?.backupHospitalId) ??
    evaluation.twinLock.backup;

  const [goConfirmed, setGoConfirmed] = useState(false);
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [arrivedStatus, setArrivedStatus] = useState<'none' | 'ok' | 'full'>('none');
  const [onsetMin, setOnsetMin] = useState(35);
  const [glucose, setGlucose] = useState(118);
  const [fastPositive, setFastPositive] = useState(true);
  const [ecgIdx, setEcgIdx] = useState(0);
  const [outboxCount, setOutboxCount] = useState(0);
  const [syncChip, setSyncChip] = useState<string | null>(null);
  const [bundleReady, setBundleReady] = useState(false);
  const ecgOptions = ['Anterior STEMI', 'Inferior STEMI', 'LBBB pattern'];

  const offlineMode =
    (activeAmb?.offlineMode ?? false) ||
    connState === 'OFFLINE' ||
    (typeof navigator !== 'undefined' && navigator.onLine === false);
  const isExtrapolated = offlineMode || Boolean(activeAmb && extrapolatedAmbulances[activeAmb.id]);
  const effectiveQueuedCount = Math.max(activeAmb?.queuedSyncCount ?? 0, outboxCount);

  useEffect(() => {
    void readOutbox().then((items) => setOutboxCount(items.length));
    if (isLiveBackend) {
      void fetchAndCacheCrewBundle().then((b) => {
        if (b) setBundleReady(true);
      });
    }
  }, [isLiveBackend, activeAmb?.queuedSyncCount]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onOnline = () => {
      void liveCommands.syncOfflineOutbox(activeAmb?.id ?? 'amb-108-01').then((res) => {
        setOutboxCount(0);
        if (res.syncedCount > 0 || res.ok) {
          setSyncChip('✅ synced');
          window.setTimeout(() => setSyncChip(null), 3500);
        }
      });
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [activeAmb?.id]);
  const protocol = activeCase ? CAPABILITY_MATRIX[activeCase.condition] : CAPABILITY_MATRIX.cardiac;

  // Derive Medic mascot mood directly from real simulation state
  const medicMood: MedicMood = useMemo(() => {
    if (arrivedStatus === 'ok') return 'relieved';
    if (arrivedStatus === 'full' || activeCase?.pnrTriggered || isRaining) return 'worried';
    if (primaryRanked?.hospital.responsiveness === 'accepted') return 'thumbsUp';
    if (goConfirmed) return 'alert';
    return 'driving';
  }, [arrivedStatus, activeCase?.pnrTriggered, isRaining, primaryRanked?.hospital.responsiveness, goConfirmed]);

  const voiceLine = primaryRanked
    ? `Go to ${primaryRanked.hospital.shortLabel}. ${
        primaryRanked.evaluation.bottleneckConfirmed
          ? `${protocol.primaryBottleneck} confirmed.`
          : 'Confirming resource.'
      }${backupRanked ? ` Backup: ${backupRanked.hospital.shortLabel}.` : ''}`
    : 'Selecting nearest capable hospital...';

  return (
    <div className="p-2 sm:p-6 max-w-6xl w-full mx-auto flex flex-col lg:flex-row items-center lg:items-start justify-center gap-6">
      {/* Phone Frame on Desktop, Full-bleed on Mobile */}
      <div className="w-full max-w-[430px] rounded-[2.2rem] sm:border-[6px] sm:border-elevated bg-surface/95 shadow-2xl overflow-hidden flex flex-col">
        {/* Simulated Mobile Status Bar */}
        <div className="px-5 pt-2.5 pb-1.5 flex items-center justify-between text-[11px] font-mono bg-elevated/90 border-b border-[var(--border-subtle)]">
          <span className="font-bold text-text">{activeAmb?.callsign ?? 'MH-01-108-A1'}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => toggleCrewTunnelMode(activeAmb?.id)}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border transition-colors ${
                offlineMode
                  ? 'bg-warn/20 text-warn border-warn/50'
                  : 'bg-go/15 text-go border-go/40'
              }`}
            >
              {offlineMode ? <WifiOff className="w-3 h-3" /> : <Wifi className="w-3 h-3" />}
              <span>{offlineMode ? '📴 Tunnel' : 'Online'}</span>
            </button>
            <SimChip />
          </div>
        </div>

        {/* Offline / Tunnel Non-Blocking Banner */}
        {(offlineMode || syncChip || effectiveQueuedCount > 0) && (
          <div className="px-4 py-2.5 bg-warn/15 border-b border-warn/40 text-xs space-y-2">
            <div className="flex items-center justify-between gap-2 font-semibold text-warn">
              <span>
                {syncChip
                  ? syncChip
                  : offlineMode
                    ? `📴 Offline: ⏳ queued (${effectiveQueuedCount})`
                    : `⏳ queued (${effectiveQueuedCount})`}
              </span>
              <button
                type="button"
                onClick={() => {
                  if (isLiveBackend) {
                    void liveCommands.syncOfflineOutbox(activeAmb?.id ?? 'amb-108-01').then((res) => {
                      setOutboxCount(0);
                      if (res.ok) {
                        setSyncChip('✅ synced');
                        window.setTimeout(() => setSyncChip(null), 3500);
                      }
                    });
                  } else {
                    syncOfflineQueue(activeAmb?.id);
                  }
                }}
                className="px-2 py-1 rounded-lg bg-warn text-black text-[10px] font-bold flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" />
                Sync
              </button>
            </div>
            <div className="flex flex-wrap gap-1 text-[10px] font-mono">
              <span className="px-1.5 py-0.5 rounded bg-surface text-warn">
                {bundleReady ? 'Bundle cached (IDB)' : 'Playbook queued'}
              </span>
              {isExtrapolated && (
                <span className="px-1.5 py-0.5 rounded bg-surface text-warn">signal lost, estimated</span>
              )}
              <span className="px-1.5 py-0.5 rounded bg-surface text-warn">Ranking marked STALE ⚠️</span>
            </div>
          </div>
        )}

        {/* Non-blocking PNR Countdown Banner */}
        <div className="px-3 pt-2 empty:hidden">
          <HoldConflictBanner />
        </div>
        {activeCase?.pnrTriggered && backupRanked && (
          <div className="px-4 py-2.5 bg-emergency/15 border-b border-emergency/45 flex items-center justify-between gap-2 text-xs">
            <div className="font-semibold text-text">
              🚩 Confirm primary in 3:00, or divert at {activeCase.pnrJunctionName}
            </div>
            <button
              type="button"
              onClick={() => activateBackupHospital(activeCase.id)}
              className="px-2.5 py-1.5 rounded-lg bg-twin text-black font-bold text-[11px] shrink-0"
            >
              Divert → {backupRanked.hospital.shortLabel}
            </button>
          </div>
        )}

        {/* Primary One-Screen Recommendation Card */}
        <div className="p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 text-[11px] font-mono text-pulse">
                <span>{protocol.emoji} {protocol.label}</span>
                {offlineMode && (
                  <span className="px-1.5 py-0.5 rounded bg-warn/20 text-warn font-bold">
                    STALE ⚠️ ({primaryRanked?.evaluation.dataAgeMin ?? 4}m)
                  </span>
                )}
              </div>
              <h1 className="font-display text-2xl font-bold text-text mt-0.5">
                {primaryRanked?.hospital.shortLabel ?? 'Hospital B'}
              </h1>
            </div>

            <div className="text-right shrink-0">
              <div className="font-display text-2xl font-bold text-pulse tabular-nums whitespace-nowrap">
                {primaryRanked ? `${primaryRanked.eta.rangeMin[0]}–${primaryRanked.eta.rangeMin[1]}` : '22–30'}
                <span className="text-xs font-mono text-muted ml-1">min</span>
              </div>
              <div className="text-[10px] font-mono text-muted">ETA range (SIM)</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-bold text-text">
                Readiness {primaryRanked?.evaluation.readinessScore ?? 92}/100
              </span>
              <SimChip />
            </div>
            {primaryRanked && (
              <ConfidenceChip
                band={primaryRanked.evaluation.confidenceBand}
                confidence={primaryRanked.evaluation.confidence}
              />
            )}
          </div>

          {/* Voice-style Plain-Language Line */}
          <div className="rounded-xl px-3 py-2 bg-elevated/80 border border-pulse/30 text-xs font-medium text-text flex items-center gap-2">
            <Navigation className="w-4 h-4 text-pulse shrink-0" />
            <span>{voiceLine}</span>
          </div>

          {/* Backup small beneath */}
          {backupRanked && (
            <div className="flex items-center justify-between text-xs px-3 py-1.5 rounded-xl bg-twin/10 border border-twin/30">
              <span className="text-twin font-medium">
                Backup: {backupRanked.hospital.shortLabel} ({backupRanked.eta.rangeMin[0]}–{backupRanked.eta.rangeMin[1]}m)
              </span>
              <span className="font-mono text-[10px] text-muted">
                {backupRanked.evaluation.bottleneckConfirmed ? 'Confirmed ✅' : 'Unconfirmed ⚠️'}
              </span>
            </div>
          )}

          {/* Huge Glove-Friendly Action Buttons (min 56px touch target) */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => {
                setGoConfirmed(true);
                if (activeCase?.id && (isLiveBackend || offlineMode)) {
                  void liveCommands.confirmCrewGo(activeCase.id, activeAmb?.id).then((res) => {
                    if (res.queued) {
                      void readOutbox().then((items) => setOutboxCount(items.length));
                    }
                  });
                }
              }}
              className={`col-span-2 min-h-[56px] rounded-2xl font-display font-bold text-base flex items-center justify-center gap-2 transition-all active:scale-95 ${
                goConfirmed
                  ? 'bg-go text-black shadow-lg'
                  : 'bg-go text-black hover:brightness-110 shadow-lg'
              }`}
            >
              <CheckCircle2 className="w-5 h-5" />
              <span>{goConfirmed ? 'En Route' : 'Go Now'}</span>
            </button>
            <button
              type="button"
              onClick={() => setOverrideOpen((v) => !v)}
              className="min-h-[56px] rounded-2xl bg-elevated hover:bg-surface border border-[var(--border-subtle)] text-xs font-semibold text-text px-2"
            >
              Choose another
            </button>
          </div>

          {overrideOpen && activeCase && (
            <div className="p-2.5 rounded-xl bg-elevated border border-pulse/40 space-y-1.5">
              <div className="text-[11px] font-semibold text-muted">Crew Override (Crew judgement is final):</div>
              <div className="grid grid-cols-2 gap-1.5">
                {hospitals.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => {
                      overridePrimaryHospital(activeCase.id, h.id, 'Crew app direct override', activeAmb?.id);
                      setOverrideOpen(false);
                    }}
                    className="min-h-[44px] px-2 rounded-xl bg-surface hover:bg-pulse/20 border border-[var(--border-subtle)] text-xs font-semibold text-text"
                  >
                    {h.shortLabel}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Live Map Strip (Chase Cam default) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] px-1">
              <span className="font-mono text-pulse flex items-center gap-1">
                <Compass className="w-3.5 h-3.5" />
                Next: Eastern Express Hwy → {activeCase?.pnrJunctionName ?? 'Dadar TT'}
              </span>
            </div>
            <div className="h-48 rounded-2xl overflow-hidden">
              <CityMap3D mode="crew" caseId={activeCase?.id} skipIntroFlyIn />
            </div>
          </div>

          {/* Medic Mascot + Decorative ECG */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center">
            <MedicMascot mood={medicMood} />
            <DecorativeEcg bpm={activeCase?.condition === 'cardiac' ? 104 : 84} />
          </div>

          {/* Playbook Quick Steppers (No Keyboards!) */}
          <div className="rounded-2xl p-3 bg-elevated/70 border border-[var(--border-subtle)] space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-text">Pre-Alert Playbook Steppers</span>
              <span className="text-[10px] font-mono text-muted">Auto-sent to ED</span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted">Onset / LKW (min ago)</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setOnsetMin((m) => Math.max(5, m - 15))}
                  className="w-11 h-11 rounded-xl bg-surface border border-[var(--border-subtle)] flex items-center justify-center"
                  aria-label="Decrease onset minutes"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="w-12 text-center font-mono font-bold tabular-nums">{onsetMin}m</span>
                <button
                  type="button"
                  onClick={() => setOnsetMin((m) => Math.min(240, m + 15))}
                  className="w-11 h-11 rounded-xl bg-surface border border-[var(--border-subtle)] flex items-center justify-center"
                  aria-label="Increase onset minutes"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>

            {activeCase?.condition === 'cardiac' ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted">ECG Finding</span>
                <button
                  type="button"
                  onClick={() => setEcgIdx((i) => (i + 1) % ecgOptions.length)}
                  className="min-h-[44px] px-3 rounded-xl bg-surface border border-pulse/40 text-xs font-semibold text-pulse"
                >
                  {ecgOptions[ecgIdx]} (tap cycle)
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted">Glucose / FAST+</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setGlucose((g) => Math.max(50, g - 10))}
                    className="w-10 h-10 rounded-xl bg-surface border border-[var(--border-subtle)] flex items-center justify-center"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="font-mono text-xs tabular-nums">{glucose}</span>
                  <button
                    type="button"
                    onClick={() => setGlucose((g) => Math.min(350, g + 10))}
                    className="w-10 h-10 rounded-xl bg-surface border border-[var(--border-subtle)] flex items-center justify-center"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setFastPositive((v) => !v)}
                    className={`min-h-[40px] px-2.5 rounded-xl border text-xs font-semibold ${
                      fastPositive ? 'bg-emergency/20 border-emergency text-emergency' : 'bg-surface text-muted'
                    }`}
                  >
                    FAST {fastPositive ? '+' : '−'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* One-Tap Crew Arrival Report */}
          <div className="space-y-1.5 pt-1">
            <div className="text-[11px] font-semibold text-muted">
              One-Tap Arrival Report (updates Twin for next ambulance):
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  if (!primaryRanked || !activeCase) return;
                  submitCrewArrivalReport(primaryRanked.hospital.id, protocol.primaryBottleneck, true, activeCase.id);
                  setArrivedStatus('ok');
                  void readOutbox().then((items) => setOutboxCount(items.length));
                }}
                className="min-h-[56px] rounded-2xl bg-go/15 hover:bg-go/25 border border-go/45 text-go font-semibold text-xs flex items-center justify-center gap-1.5 px-2"
              >
                <Check className="w-4 h-4 shrink-0" />
                <span>Arrived: Ready OK</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!primaryRanked || !activeCase) return;
                  submitCrewArrivalReport(primaryRanked.hospital.id, protocol.primaryBottleneck, false, activeCase.id);
                  setArrivedStatus('full');
                  void readOutbox().then((items) => setOutboxCount(items.length));
                }}
                className="min-h-[56px] rounded-2xl bg-emergency/15 hover:bg-emergency/25 border border-emergency/45 text-emergency font-semibold text-xs flex items-center justify-center gap-1.5 px-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Arrived: Full / Busy</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Desktop Side Explainer Card */}
      <aside className="hidden lg:block max-w-sm space-y-3">
        <div className="glass-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs uppercase text-pulse">Crew App Architecture</span>
            <SimChip />
          </div>
          <h2 className="font-display text-lg font-bold text-text">Offline-First &amp; Non-Blocking</h2>
          <p className="text-xs text-muted leading-relaxed">
            Designed for gloved use inside a moving ambulance in monsoon Mumbai. Minimum 56 px touch targets,
            zero blocking modals, cached route &amp; hospital fallback when crossing underpasses or tunnels, and one-tap
            arrival feedback that automatically adjusts hospital trust scores for oncoming ambulances.
          </p>
          <div className="rounded-xl p-3 bg-elevated/70 border border-[var(--border-subtle)] text-xs space-y-1">
            <div className="font-semibold text-text">Try right now:</div>
            <ul className="list-disc pl-4 text-muted space-y-1">
              <li>Tap <strong>📴 Tunnel</strong> in the phone status bar to test offline queue &amp; STALE marking.</li>
              <li>Tap <strong>Arrived: Full / Busy</strong> and check Command Center rankings update live.</li>
              <li>Tap <strong>Choose another</strong> to verify Crew judgement is always final.</li>
            </ul>
          </div>
        </div>
      </aside>
    </div>
  );
};
