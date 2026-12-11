import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  FileText,
  KeyRound,
  Lock,
  ShieldCheck,
  Unlock,
  XCircle,
} from 'lucide-react';
import { useSimStore } from '../../engine/store';
import { CAPABILITY_MATRIX } from '../../data/capabilityMatrix';
import { computeHospitalTrustScore, evaluateHospitalTwin } from '../../engine/twin';
import { getAvailableSlots } from '../../engine/softhold';
import { getVisibleFieldsForTier } from '../../engine/privacy';
import type { ResourceKey } from '../../engine/schemas';
import { SimChip } from '../../components/ui/SimChip';
import { ConfidenceChip } from '../../components/ui/ConfidenceChip';
import { DoctorAvatar, type DoctorMood } from '../../components/characters/DoctorAvatar';

const DECLINE_REASONS = [
  'Cath lab currently occupied',
  'Specialist unavailable on shift',
  'ICU / CCU beds at full capacity',
  'CT scanner maintenance',
];

const MANAGED_RESOURCES: { key: ResourceKey; label: string }[] = [
  { key: 'cathLab', label: 'Cath Lab' },
  { key: 'ct', label: 'CT Scanner' },
  { key: 'ICU', label: 'ICU Bed' },
  { key: 'CCU', label: 'CCU Bed' },
  { key: 'OT', label: 'Emergency OT' },
  { key: 'ventilator', label: 'Ventilator' },
];

export const HospitalConsolePage: React.FC = () => {
  const hospitals = useSimStore((s) => s.hospitals);
  const cases = useSimStore((s) => s.cases);
  const holds = useSimStore((s) => s.holds);
  const auditLog = useSimStore((s) => s.auditLog);
  const simTimeMin = useSimStore((s) => s.simTimeMin);
  const assumptions = useSimStore((s) => s.assumptions);

  const acceptPreAlert = useSimStore((s) => s.acceptPreAlert);
  const declinePreAlert = useSimStore((s) => s.declinePreAlert);
  const needFiveMinPreAlert = useSimStore((s) => s.needFiveMinPreAlert);
  const triggerSilenceTimeout = useSimStore((s) => s.triggerSilenceTimeout);
  const confirmHospitalResource = useSimStore((s) => s.confirmHospitalResource);
  const advanceDisclosureTier = useSimStore((s) => s.advanceDisclosureTier);
  const submitCrewArrivalReport = useSimStore((s) => s.submitCrewArrivalReport);

  const [consoleHospitalId, setConsoleHospitalId] = useState<string>('hosp-b');
  const [declineReason, setDeclineReason] = useState<string>(DECLINE_REASONS[0]);
  const [replyCountdownSec, setReplyCountdownSec] = useState<number>(112);
  const [expirySec, setExpirySec] = useState<number>(24 * 3600 - 12);

  useEffect(() => {
    const t = window.setInterval(() => {
      setReplyCountdownSec((s) => (s > 0 ? s - 1 : 0));
      setExpirySec((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(t);
  }, []);

  const activeHospital = useMemo(
    () => hospitals.find((h) => h.id === consoleHospitalId) ?? hospitals[0],
    [hospitals, consoleHospitalId],
  );

  // Incoming pre-alerts: prioritize cases where this hospital is PRIMARY or BACKUP
  const incomingCases = useMemo(() => {
    return [...cases].sort((a, b) => {
      const score = (c: typeof a) =>
        c.primaryHospitalId === activeHospital.id ? 0 : c.backupHospitalId === activeHospital.id ? 1 : 2;
      const diff = score(a) - score(b);
      return diff !== 0 ? diff : a.createdAtMin - b.createdAtMin;
    });
  }, [cases, activeHospital.id]);

  const primaryCase = incomingCases.find((c) => c.primaryHospitalId === activeHospital.id) ?? incomingCases[0];
  const twinEval = useMemo(
    () =>
      evaluateHospitalTwin({
        hospital: activeHospital,
        condition: primaryCase?.condition ?? 'cardiac',
        simTimeMin,
        tauOverrideMin: assumptions.tauMinutes,
      }),
    [activeHospital, primaryCase, simTimeMin, assumptions.tauMinutes],
  );

  const trustScore = computeHospitalTrustScore(activeHospital.reliabilityStats);
  const disclosed = primaryCase ? getVisibleFieldsForTier(primaryCase) : null;

  const doctorMood: DoctorMood = useMemo(() => {
    if (activeHospital.responsiveness === 'declined' || activeHospital.responsiveness === 'unconfirmed') return 'alert';
    if (twinEval.bottleneckConfirmed && activeHospital.responsiveness === 'accepted') return 'standby';
    if (activeHospital.responsiveness === 'accepted') return 'nodding';
    return 'reviewing';
  }, [activeHospital.responsiveness, twinEval.bottleneckConfirmed]);

  const formatCountdown = (sec: number) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div className="p-3 sm:p-5 max-w-[1600px] w-full mx-auto space-y-4">
      {/* Console Header & Acting Hospital Selector */}
      <div className="glass-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-go/15 border border-go/40 flex items-center justify-center">
            <Building2 className="w-5 h-5 text-go" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-display text-lg font-bold text-text">Hospital Emergency Console</h1>
              <SimChip />
            </div>
            <p className="text-xs text-muted">
              Accept is responsiveness only · Confirming resources updates Readiness Estimate across all open tabs
            </p>
          </div>
        </div>

        <DoctorAvatar mood={doctorMood} hospitalName={activeHospital.shortLabel} />
      </div>

      {/* Hospital Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {hospitals.map((h) => {
          const active = h.id === activeHospital.id;
          return (
            <button
              key={h.id}
              type="button"
              onClick={() => setConsoleHospitalId(h.id)}
              className={`px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap border transition-colors min-h-[40px] ${
                active
                  ? 'glass-luminous border-pulse/60 text-pulse'
                  : 'bg-elevated/65 border-[var(--border-subtle)] text-muted hover:text-text'
              }`}
            >
              <span>🏥 {h.shortLabel}</span>
              <span className="ml-1.5 font-mono text-[10px] opacity-80">({h.responsiveness})</span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Incoming Pre-Alerts + Huge Handshake + Separate Resource Confirmation */}
        <section className="lg:col-span-7 space-y-4">
          <div className="glass-luminous rounded-2xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-mono text-[10px] uppercase tracking-wider text-pulse">
                  Incoming Pre-Alerts &amp; Handshake
                </span>
                <h2 className="font-display text-base font-bold text-text">
                  {activeHospital.name}
                </h2>
              </div>

              <div className="flex items-center gap-2">
                <div className="px-2.5 py-1 rounded-xl bg-elevated border border-[var(--border-subtle)] text-xs font-mono">
                  Readiness: <strong className="text-pulse">{twinEval.readinessScore}/100</strong>
                </div>
                <ConfidenceChip band={twinEval.confidenceBand} confidence={twinEval.confidence} />
              </div>
            </div>

            {/* Incoming Case Cards */}
            <div className="space-y-3">
              {incomingCases.map((c) => {
                const proto = CAPABILITY_MATRIX[c.condition];
                const isPrimaryHere = c.primaryHospitalId === activeHospital.id;
                const isBackupHere = c.backupHospitalId === activeHospital.id;

                return (
                  <div
                    key={c.id}
                    className={`rounded-xl p-3.5 border space-y-3 ${
                      isPrimaryHere
                        ? 'bg-pulse/10 border-pulse/45'
                        : isBackupHere
                          ? 'bg-twin/10 border-twin/40'
                          : 'bg-elevated/55 border-[var(--border-subtle)]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-lg" aria-hidden="true">{proto.emoji}</span>
                        <div>
                          <div className="font-semibold text-sm text-text">
                            {proto.label} · {c.ageBand}
                          </div>
                          <div className="text-[11px] font-mono text-muted">
                            Token {c.tokenId} · {c.locationName}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {isPrimaryHere && (
                          <span className="px-2 py-0.5 rounded-full bg-pulse/20 text-pulse font-mono text-[10px] font-bold">
                            PRIMARY DESTINATION
                          </span>
                        )}
                        {isBackupHere && (
                          <span className="px-2 py-0.5 rounded-full bg-twin/20 text-twin font-mono text-[10px] font-bold">
                            TWIN-LOCK BACKUP
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface font-mono text-[11px] text-warn tabular-nums">
                          <Clock className="w-3 h-3" />
                          {Math.floor(replyCountdownSec / 60)}:{String(replyCountdownSec % 60).padStart(2, '0')}
                        </span>
                      </div>
                    </div>

                    <div className="text-xs px-2.5 py-1.5 rounded-lg bg-surface/80 border border-[var(--border-subtle)] text-text">
                      Playbook: <strong>{proto.checklistNote}</strong>
                    </div>

                    {/* Huge Handshake Buttons (separate from Resource Confirmation!) */}
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                        <span className="font-semibold text-muted">
                          Step 1 · ED Handshake (Responsiveness only — never modifies Readiness {twinEval.readinessScore}/100):
                        </span>
                        <span className="font-mono text-text">
                          Status: <strong>{activeHospital.responsiveness.toUpperCase()}</strong>
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <button
                          type="button"
                          onClick={() => acceptPreAlert(activeHospital.id, c.id)}
                          className="min-h-[48px] rounded-xl bg-go text-black font-bold text-sm flex items-center justify-center gap-1.5 hover:brightness-110 active:scale-95 transition-all"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Accept</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => needFiveMinPreAlert(activeHospital.id, c.id)}
                          className="min-h-[48px] rounded-xl bg-warn/20 hover:bg-warn/30 border border-warn/50 text-warn font-bold text-sm flex items-center justify-center gap-1.5"
                        >
                          <Clock className="w-4 h-4" />
                          <span>Need 5 min</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => declinePreAlert(activeHospital.id, declineReason, c.id)}
                          className="min-h-[48px] rounded-xl bg-emergency/20 hover:bg-emergency/30 border border-emergency/50 text-emergency font-bold text-sm flex items-center justify-center gap-1.5"
                        >
                          <XCircle className="w-4 h-4" />
                          <span>Decline</span>
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <select
                          aria-label="Decline reason"
                          value={declineReason}
                          onChange={(e) => setDeclineReason(e.target.value)}
                          className="flex-1 min-w-[200px] rounded-lg bg-surface border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs text-text"
                        >
                          {DECLINE_REASONS.map((r) => (
                            <option key={r} value={r}>
                              Decline reason: {r}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => triggerSilenceTimeout(activeHospital.id, c.id)}
                          className="px-3 py-1.5 rounded-lg bg-elevated hover:bg-warn/15 border border-[var(--border-subtle)] text-[11px] font-medium text-warn"
                        >
                          Simulate Silence Timeout → Unconfirmed ⚠️
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Step 2: Separate Resource Confirmation Toggles */}
            <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-bold text-text">
                    Step 2 · Resource Confirmations (updates Readiness Estimate)
                  </h3>
                  <p className="text-[11px] text-muted">
                    Toggling ready/unavailable writes a fresh timestamped confirmation claim and updates Command Center live.
                  </p>
                </div>
                <SimChip />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {MANAGED_RESOURCES.map(({ key, label }) => {
                  const capable = Boolean(activeHospital.capabilities[key]);
                  const claim = activeHospital.claims.find((cl) => cl.resource === key);
                  const isReady = capable && (claim ? claim.available : (activeHospital.capacity[key] ?? 1) > (activeHospital.confirmedUse[key] ?? 0));

                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={!capable}
                      onClick={() => confirmHospitalResource(activeHospital.id, key, !isReady)}
                      className={`p-2.5 rounded-xl border text-left transition-all min-h-[54px] flex items-center justify-between gap-2 ${
                        !capable
                          ? 'opacity-45 bg-surface border-[var(--border-subtle)] cursor-not-allowed'
                          : isReady
                            ? 'bg-go/15 border-go/50 text-text'
                            : 'bg-emergency/15 border-emergency/50 text-text'
                      }`}
                    >
                      <div>
                        <div className="text-xs font-semibold">{label}</div>
                        <div className="text-[10px] font-mono text-muted">
                          {!capable ? 'Not equipped' : isReady ? 'Confirmed Ready' : 'Unavailable'}
                        </div>
                      </div>
                      <span className="text-sm">{!capable ? '—' : isReady ? '✅' : '❌'}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Soft-Hold Slot Grid */}
          <div className="glass-card rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold">Soft-Hold Bed &amp; Equipment Grid</h2>
              <SimChip />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
              {MANAGED_RESOURCES.map(({ key, label }) => {
                const slot = getAvailableSlots({
                  hospital: activeHospital,
                  resource: key,
                  holds,
                  simTimeMin,
                });
                const activeHolds = holds.filter(
                  (h) => h.hospitalId === activeHospital.id && h.resource === key && (h.status === 'active' || h.status === 'conflict'),
                );
                return (
                  <div
                    key={key}
                    className="rounded-xl p-2.5 bg-elevated/70 border border-[var(--border-subtle)] space-y-2"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-text">{label}</span>
                      <span className="font-mono text-[10px] text-muted tabular-nums">
                        {Math.max(0, slot.available)}/{slot.capacity} free
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {Array.from({ length: Math.max(1, slot.capacity) }, (_, idx) => {
                        if (idx < slot.confirmedUse) {
                          return (
                            <span
                              key={idx}
                              title="Confirmed in use"
                              className="px-2 py-1 rounded bg-surface border border-[var(--border-subtle)] text-[10px] font-mono text-muted"
                            >
                              In Use
                            </span>
                          );
                        }
                        const holdIdx = idx - slot.confirmedUse;
                        const hold = activeHolds[holdIdx];
                        if (hold) {
                          return (
                            <span
                              key={idx}
                              className={`px-2 py-1 rounded text-[10px] font-mono font-semibold ${
                                hold.status === 'conflict'
                                  ? 'bg-emergency/25 border border-emergency text-emergency'
                                  : 'bg-twin/20 border border-dashed border-twin text-twin'
                              }`}
                            >
                              {hold.status === 'conflict' ? 'CONFLICT!' : `Held (${Math.max(1, hold.expiresAtMin - simTimeMin)}m)`}
                            </span>
                          );
                        }
                        return (
                          <span
                            key={idx}
                            className="px-2 py-1 rounded bg-go/15 border border-go/40 text-go text-[10px] font-mono font-semibold"
                          >
                            Free
                          </span>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Right: Tiered Privacy Disclosure, Simulated Responder & Audit Trail */}
        <section className="lg:col-span-5 space-y-4">
          {/* Tiered Privacy Disclosure (DPDP-aligned) */}
          {primaryCase && disclosed && (
            <div className="glass-luminous rounded-2xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-sm font-bold flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-go" />
                  <span>Tiered Privacy Disclosure</span>
                </h2>
                <span className="font-mono text-[11px] text-warn tabular-nums">
                  Auto-deletes in {formatCountdown(expirySec)}
                </span>
              </div>

              <div className="text-[11px] text-muted">
                Tokenised ID <strong className="font-mono text-pulse">{disclosed.tokenId}</strong> · No patient name or phone stored (designed to align with India&apos;s DPDP Act, 2023).
              </div>

              <div className="space-y-2">
                {[
                  {
                    tier: 1 as const,
                    title: 'Tier 1 (~15 min out): Condition + Age band',
                    unlocked: disclosed.tier >= 1,
                    content: disclosed.tier1ConditionAndAge
                      ? `${disclosed.tier1ConditionAndAge.condition} · ${disclosed.tier1ConditionAndAge.ageBand}`
                      : 'Locked',
                  },
                  {
                    tier: 2 as const,
                    title: 'Tier 2 (~5 min out): Vitals & Playbook',
                    unlocked: disclosed.tier >= 2,
                    content: disclosed.tier2VitalsAndPlaybook
                      ? Object.entries(disclosed.tier2VitalsAndPlaybook)
                          .map(([k, v]) => `${k}: ${String(v)}`)
                          .join(' · ')
                      : 'Locked until ~5 min proximity',
                  },
                  {
                    tier: 3 as const,
                    title: 'Tier 3 (At the door): Bay Arrival Token',
                    unlocked: disclosed.tier >= 3,
                    content: disclosed.tier3HandoverSummary ?? 'Locked until arrival at ED bay',
                  },
                ].map((item) => (
                  <motion.div
                    key={item.tier}
                    layout
                    className={`rounded-xl p-2.5 border flex items-start justify-between gap-2 text-xs ${
                      item.unlocked
                        ? 'bg-go/10 border-go/35 text-text'
                        : 'bg-elevated/60 border-[var(--border-subtle)] text-muted'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      {item.unlocked ? (
                        <Unlock className="w-4 h-4 text-go shrink-0 mt-0.5" />
                      ) : (
                        <Lock className="w-4 h-4 text-muted shrink-0 mt-0.5" />
                      )}
                      <div>
                        <div className="font-semibold text-text">{item.title}</div>
                        <div className="text-[11px] mt-0.5">{item.content}</div>
                      </div>
                    </div>
                    {!item.unlocked && (
                      <button
                        type="button"
                        onClick={() => advanceDisclosureTier(primaryCase.id, item.tier)}
                        className="px-2 py-1 rounded-lg bg-pulse text-black text-[10px] font-bold inline-flex items-center gap-1 shrink-0"
                      >
                        <KeyRound className="w-3 h-3" />
                        Unlock
                      </button>
                    )}
                  </motion.div>
                ))}
              </div>
            </div>
          )}

          {/* Simulated Hospital Responder & Transparent Reliability Learning */}
          <div className="glass-card rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold">Reliability Learning (Transparent Rule)</h2>
              <SimChip />
            </div>
            <div className="grid grid-cols-3 gap-2 text-center font-mono text-xs">
              <div className="rounded-xl p-2 bg-elevated/70 border border-[var(--border-subtle)]">
                <div className="text-[10px] text-muted">Confirmed</div>
                <div className="text-base font-bold text-go tabular-nums">
                  {activeHospital.reliabilityStats.confirmed}
                </div>
              </div>
              <div className="rounded-xl p-2 bg-elevated/70 border border-[var(--border-subtle)]">
                <div className="text-[10px] text-muted">Contradicted</div>
                <div className="text-base font-bold text-emergency tabular-nums">
                  {activeHospital.reliabilityStats.contradicted}
                </div>
              </div>
              <div className="rounded-xl p-2 bg-elevated/70 border border-[var(--border-subtle)]">
                <div className="text-[10px] text-muted">Trust r</div>
                <div className="text-base font-bold text-pulse tabular-nums">{trustScore.toFixed(2)}</div>
              </div>
            </div>
            <p className="text-[10px] text-muted">
              Transparent deterministic counter rule, not a black-box ML model.
            </p>
            <div className="grid grid-cols-2 gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  acceptPreAlert(activeHospital.id, primaryCase?.id);
                  confirmHospitalResource(activeHospital.id, 'cathLab', true);
                }}
                className="px-2.5 py-2 rounded-xl bg-go/15 border border-go/40 text-go font-semibold"
              >
                Sim: Responsive ✅
              </button>
              <button
                type="button"
                onClick={() => needFiveMinPreAlert(activeHospital.id, primaryCase?.id)}
                className="px-2.5 py-2 rounded-xl bg-warn/15 border border-warn/40 text-warn font-semibold"
              >
                Sim: Slow ⏳
              </button>
              <button
                type="button"
                onClick={() => triggerSilenceTimeout(activeHospital.id, primaryCase?.id)}
                className="px-2.5 py-2 rounded-xl bg-elevated border border-[var(--border-subtle)] text-muted font-semibold"
              >
                Sim: Silent ⚠️
              </button>
              <button
                type="button"
                onClick={() =>
                  submitCrewArrivalReport(activeHospital.id, 'cathLab', false, primaryCase?.id)
                }
                className="px-2.5 py-2 rounded-xl bg-emergency/15 border border-emergency/40 text-emergency font-semibold inline-flex items-center justify-center gap-1"
              >
                <AlertTriangle className="w-3 h-3" />
                <span>Sim: Wrong/Contradicted</span>
              </button>
            </div>
          </div>

          {/* Audit Trail Log */}
          <div className="glass-card rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-pulse" />
                <span>Immutable Session Audit Log</span>
              </h2>
              <SimChip />
            </div>
            <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
              {auditLog.map((entry) => (
                <div
                  key={entry.id}
                  className="p-2 rounded-xl bg-elevated/60 border border-[var(--border-subtle)] text-[11px] space-y-0.5"
                >
                  <div className="flex items-center justify-between font-mono text-[10px]">
                    <span className="text-pulse font-semibold">
                      [{entry.actor}] {entry.action}
                    </span>
                    <span className="text-muted">t+{entry.simTimeMin}m</span>
                  </div>
                  <div className="text-muted">{entry.details}</div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
