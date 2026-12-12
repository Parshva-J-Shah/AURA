import React from 'react';
import { AlertCircle, CheckCircle2, Clock, ShieldCheck, XCircle } from 'lucide-react';
import type { RankedHospital } from '../../engine/router';
import type { LiveCaseEvaluationSnapshot } from '../../integration/mappers';
import { ConfidenceChip } from './ConfidenceChip';
import { SimChip } from './SimChip';
import { WhatsThisPopover } from './WhatsThisPopover';

interface ExplainPanelProps {
  ranked: RankedHospital[];
  selectedHospitalId: string;
  primaryHospitalId: string | null;
  backupHospitalId: string | null;
  explainMeta?: LiveCaseEvaluationSnapshot['explainMeta'];
}

const RESPONSIVENESS_LABEL: Record<string, { text: string; tone: string }> = {
  accepted: { text: 'Accepted ✅', tone: 'text-go border-go/40 bg-go/10' },
  need_5_min: { text: 'Need 5 min ⏳', tone: 'text-warn border-warn/40 bg-warn/10' },
  declined: { text: 'Declined ❌', tone: 'text-emergency border-emergency/40 bg-emergency/10' },
  unconfirmed: { text: 'Unconfirmed ⚠️', tone: 'text-warn border-warn/50 bg-warn/15' },
  pending: { text: 'Awaiting reply ⏳', tone: 'text-muted border-[var(--border-subtle)] bg-elevated/60' },
};

export const ExplainPanel: React.FC<ExplainPanelProps> = ({
  ranked,
  selectedHospitalId,
  primaryHospitalId,
  backupHospitalId,
  explainMeta,
}) => {
  const target =
    ranked.find((r) => r.hospital.id === selectedHospitalId) ??
    ranked.find((r) => r.hospital.id === primaryHospitalId) ??
    ranked[0];

  if (!target) {
    return (
      <div className="glass-card rounded-2xl p-4 text-xs text-muted">
        No candidate hospitals available for explanation.
      </div>
    );
  }

  const { hospital, evaluation, eta, expectedTimeMin } = target;
  const p = evaluation.readinessProbabilityEquivalent;
  const respInfo = RESPONSIVENESS_LABEL[hospital.responsiveness] ?? RESPONSIVENESS_LABEL.pending;
  const alternatives = ranked.filter((r) => r.hospital.id !== hospital.id);

  return (
    <div className="glass-luminous rounded-2xl p-4 space-y-3.5 text-xs">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] uppercase tracking-wider text-pulse">
              Explainability Panel
            </span>
            {hospital.id === primaryHospitalId && (
              <span className="px-1.5 py-0.5 rounded bg-pulse/15 text-pulse font-mono text-[10px] font-semibold">
                PRIMARY
              </span>
            )}
            {hospital.id === backupHospitalId && (
              <span className="px-1.5 py-0.5 rounded bg-twin/15 text-twin font-mono text-[10px] font-semibold">
                TWIN-LOCK BACKUP
              </span>
            )}
          </div>
          <h3 className="font-display text-base font-bold text-text mt-0.5">{hospital.shortLabel}</h3>
          <p className="text-[11px] text-muted">{hospital.name}</p>
        </div>

        <div className="flex flex-col items-end gap-1">
          <div className="flex items-center gap-1.5">
            <span
              className="font-display text-base font-bold tabular-nums text-text"
              title="Operational ranking score, not a calibrated probability."
            >
              Readiness estimate {evaluation.readinessScore}/100
            </span>
            <SimChip />
          </div>
          <span className="text-[10px] text-muted">
            {explainMeta?.operationalChip ?? 'Operational ranking, not a clinical probability.'}
          </span>
        </div>
      </div>

      {/* Readiness vs Responsiveness side by side */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div className="rounded-xl p-2.5 bg-elevated/70 border border-[var(--border-subtle)] space-y-1">
          <div className="text-[10px] font-mono uppercase text-muted flex items-center">
            <span>Resource Confidence</span>
            <WhatsThisPopover
              term="Confidence"
              emoji="📡"
              explanation="How fresh and trustworthy the latest equipment/bed confirmation is. Decays exponentially as data ages."
              example="Example: Confirmed 4m ago = 79% High; 40m-old report = 13% Low."
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <ConfidenceChip band={evaluation.confidenceBand} confidence={evaluation.confidence} />
            <span className="text-[10px] text-muted flex items-center gap-1">
              <Clock className="w-3 h-3" />
              {evaluation.dataAgeMin}m ago
            </span>
          </div>
          <div className="text-[10px] text-muted truncate">{evaluation.sourceHumanLabel}</div>
        </div>

        <div className="rounded-xl p-2.5 bg-elevated/70 border border-[var(--border-subtle)] space-y-1">
          <div className="text-[10px] font-mono uppercase text-muted">Handshake Responsiveness</div>
          <div className="flex items-center justify-between gap-2">
            <span className={`px-2 py-0.5 rounded-full border text-[11px] font-medium ${respInfo.tone}`}>
              {respInfo.text}
            </span>
          </div>
          <div className="text-[10px] text-muted">
            Accept never raises P_ready; only resource confirmation does.
          </div>
        </div>
      </div>

      {/* Live E[T] Formula Substitution */}
      <div className="rounded-xl p-3 bg-surface/90 border border-pulse/30 space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[11px] font-semibold text-pulse">
            🧮 Expected Time-to-Treatment Formula
          </span>
          <SimChip />
        </div>
        <div className="font-mono text-xs text-text tabular-nums">
          E[T] = ETA_mid + (1 − P_ready) × D + W
        </div>
        <div className="font-mono text-xs text-pulse tabular-nums">
          {hospital.id === primaryHospitalId && explainMeta?.substitutedMath ? (
            <>
              ={' '}
              <strong className="text-sm text-text">{explainMeta.substitutedMath}</strong>
            </>
          ) : (
            <>
              = {eta.midMin} + (1 − {p.toFixed(2)}) × {hospital.detourPenaltyMin} + {hospital.doorToTreatmentMin} ={' '}
              <strong className="text-sm text-text">{expectedTimeMin.toFixed(1)} min</strong>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted tabular-nums">
          <span>ETA range: {eta.rangeMin[0]}–{eta.rangeMin[1]}m (worst-case tie-break: {eta.worstCaseMin}m)</span>
          {eta.floodDelayMin > 0 && (
            <span className="text-flood font-medium">🌊 Flood penalty +{eta.floodDelayMin}m</span>
          )}
        </div>
      </div>

      {/* Required Capability Checklist */}
      <div className="space-y-1.5">
        <div className="text-[11px] font-semibold text-text">Condition Capability Checklist</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          {evaluation.resourceChecklist.map((item) => (
            <div
              key={item.resource}
              className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] ${
                item.capable && item.confirmedAvailable
                  ? 'border-go/35 bg-go/10 text-text'
                  : item.capable
                    ? 'border-warn/35 bg-warn/10 text-text'
                    : 'border-emergency/40 bg-emergency/10 text-emergency'
              }`}
            >
              <span className="flex items-center gap-1.5 font-mono">
                {item.capable && item.confirmedAvailable ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-go shrink-0" />
                ) : item.capable ? (
                  <AlertCircle className="w-3.5 h-3.5 text-warn shrink-0" />
                ) : (
                  <XCircle className="w-3.5 h-3.5 text-emergency shrink-0" />
                )}
                <span>{item.resource}</span>
              </span>
              <span className="text-[10px] text-muted">
                {item.confirmedAvailable ? `Confirmed (${item.ageMin}m)` : item.capable ? `Unconfirmed (${item.ageMin}m)` : 'Missing'}
              </span>
            </div>
          ))}
        </div>
        <p className="text-[10px] text-muted">
          Capability matrix is illustrative and must follow approved local clinical protocols.
        </p>
      </div>

      {/* Why alternatives ranked lower or were rejected */}
      {alternatives.length > 0 && (
        <div className="space-y-1.5 pt-1 border-t border-[var(--border-subtle)]">
          <div className="text-[11px] font-semibold text-text">Why alternatives ranked lower / rejected</div>
          <ul className="space-y-1">
            {alternatives.map((alt) => (
              <li key={alt.hospital.id} className="text-[11px] text-muted flex items-start gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-twin shrink-0 mt-0.5" />
                <span>
                  <strong className="text-text">{alt.hospital.shortLabel}</strong>: E[T] {alt.expectedTimeMin.toFixed(1)}m ·
                  Readiness {alt.evaluation.readinessScore}/100 ({alt.evaluation.dataAgeMin}m ago)
                  {alt.evaluation.rejectionReasons.length > 0
                    ? ` — Rejected: ${alt.evaluation.rejectionReasons.join('; ')}`
                    : alt.expectedTimeMin > expectedTimeMin
                      ? ` (+${(alt.expectedTimeMin - expectedTimeMin).toFixed(1)}m slower expected treatment)`
                      : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
