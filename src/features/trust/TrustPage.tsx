import React, { useEffect, useState } from 'react';
import { Lock, ShieldAlert, ShieldCheck, Unlock } from 'lucide-react';
import { useSimStore } from '../../engine/store';
import { SimChip } from '../../components/ui/SimChip';
import { useConnectionStore } from '../../integration/connection/connectionStore';
import { useLiveReadStore } from '../../integration/store/liveReadStore';

type TrustTab = 'real-sim' | 'privacy' | 'safety';

const REAL_VS_SIM_ROWS = [
  { layer: 'Road network & hospital coordinates', source: 'OpenStreetMap / OpenFreeMap', status: 'Real open geo data' },
  { layer: 'Routing geometry & distance', source: 'Bundled OSM corridors / optional OSRM', status: 'Real geometry + SIM traffic' },
  { layer: 'Hospital & ward names', source: 'BMC / MCGM open reference', status: 'Real pins · SIM live status' },
  { layer: 'Flood-prone hotspots', source: 'BMC chronic waterlogging list (approximate)', status: 'Real locations · SIM penalty weights' },
  { layer: 'Bed / specialist / equipment availability', source: 'Documented prototype schema', status: 'Simulated (SIM)' },
  { layer: 'Ambulance GPS & motion speed', source: 'Simulation engine rAF', status: 'Simulated (SIM)' },
  { layer: 'Hospital pre-alert replies & benchmarks', source: 'Seeded PRNG & interactive responders', status: 'Simulated (SIM)' },
];

const DELIBERATELY_EXCLUDED = [
  { item: 'Real hospital HIS integrations', reason: 'Published open schema & adapter interface instead; avoids unverified clinical dependencies.' },
  { item: 'Deep-learning bed forecasting', reason: 'No real Mumbai labelled training corpus available; AURA uses a transparent exponential decay rule.' },
  { item: 'Predictive ambulance staging', reason: 'Future dispatch planning scope outside Golden-Hour destination matching.' },
  { item: 'AI clinical diagnosis or triage', reason: 'Safety boundary: paramedics and physicians make all clinical assessments.' },
  { item: 'Overriding or delaying ambulance crews', reason: 'Decision support only. Crew judgement is final.' },
  { item: 'Automatic traffic-signal control', reason: 'AURA logs advisory green-corridor requests only; traffic police retain signal control.' },
  { item: 'Live IoT flood sensors / payments / patient identity', reason: 'Uses BMC chronic list + rainfall assumptions; zero PII/payments stored.' },
];

export const TrustPage: React.FC = () => {
  const [tab, setTab] = useState<TrustTab>('real-sim');
  const auditLog = useSimStore((s) => s.auditLog);
  const selectedCaseId = useSimStore((s) => s.selectedCaseId);
  const isLiveBackend = useConnectionStore((s) => s.isLiveBackend);
  const evalGeneration = useLiveReadStore((s) => s.evalGeneration);
  const liveTrustProvenance = useLiveReadStore((s) => s.liveTrustProvenance);
  const liveAuditVerify = useLiveReadStore((s) => s.liveAuditVerify);
  const fetchTrustBundle = useLiveReadStore((s) => s.fetchTrustBundle);

  useEffect(() => {
    if (isLiveBackend) {
      void fetchTrustBundle(selectedCaseId);
    }
  }, [isLiveBackend, evalGeneration, selectedCaseId, fetchTrustBundle]);

  const displayedRows =
    isLiveBackend && liveTrustProvenance
      ? liveTrustProvenance.rows.map((r) => ({
          layer: r.dataset,
          source: r.source,
          provenance: r.provenance,
          status:
            r.provenance === 'real'
              ? r.penaltyWeightsProvenance
                ? `Real geo · ${r.penaltyWeightsProvenance} weights`
                : 'Real open geo data'
              : `Simulated (${r.provenance.toUpperCase()})`,
        }))
      : REAL_VS_SIM_ROWS.map((r) => ({
          ...r,
          provenance: r.status.includes('Simulated') ? ('simulated' as const) : ('real' as const),
        }));

  const displayedExcluded =
    isLiveBackend && liveTrustProvenance?.deliberatelyExcluded.length
      ? liveTrustProvenance.deliberatelyExcluded.map((item) => ({ item, reason: 'Listed by backend /v1/trust/provenance honesty matrix.' }))
      : DELIBERATELY_EXCLUDED;

  return (
    <div className="p-4 sm:p-6 max-w-6xl w-full mx-auto space-y-5">
      <div className="glass-luminous rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-go" />
            <h1 className="font-display text-xl font-bold text-text">Data Honesty, Privacy &amp; Clinical Safety</h1>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {isLiveBackend && liveAuditVerify && (
              <span
                data-testid="audit-verify-chip"
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border font-mono text-[11px] font-semibold ${
                  liveAuditVerify.ok
                    ? 'border-go/45 bg-go/15 text-go'
                    : 'border-emergency/45 bg-emergency/15 text-emergency'
                }`}
              >
                {liveAuditVerify.ok
                  ? `Audit chain ✅ verified (${liveAuditVerify.checked} events)`
                  : `Audit chain ⚠️ break at #${liveAuditVerify.firstBreakSeq ?? '?'}`}
              </span>
            )}
            <SimChip />
          </div>
        </div>
        <p className="text-xs sm:text-sm text-muted">
          AURA makes every boundary explicit: what is real open Mumbai data, what is simulated, how patient privacy is protected without storing PII, and what was deliberately excluded.
        </p>

        <div className="flex flex-wrap gap-2 pt-1">
          {(
            [
              ['real-sim', 'Real vs Simulated'],
              ['privacy', 'Privacy (DPDP-Aligned)'],
              ['safety', 'Safety, Reliability & Excluded'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                tab === id
                  ? 'bg-pulse text-black border-pulse'
                  : 'bg-elevated border-[var(--border-subtle)] text-muted hover:text-text'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'real-sim' && (
        <div className="glass-card rounded-2xl p-4 overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-muted">
                <th className="py-2.5 px-3">Data Layer</th>
                <th className="py-2.5 px-3">Source</th>
                <th className="py-2.5 px-3">Classification</th>
              </tr>
            </thead>
            <tbody>
              {displayedRows.map((row) => (
                <tr key={row.layer} className="border-b border-[var(--border-subtle)]">
                  <td className="py-2.5 px-3 font-semibold text-text">{row.layer}</td>
                  <td className="py-2.5 px-3 text-muted">{row.source}</td>
                  <td className="py-2.5 px-3">
                    <span className="inline-flex items-center gap-1.5">
                      <SimChip provenance={row.provenance} />
                      <span
                        className={`px-2 py-0.5 rounded font-mono text-[11px] ${
                          row.status.includes('Simulated')
                            ? 'bg-warn/15 text-warn border border-warn/40'
                            : 'bg-go/15 text-go border border-go/40'
                        }`}
                      >
                        {row.status}
                      </span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'privacy' && (
        <div className="space-y-4">
          <div className="glass-card rounded-2xl p-5 space-y-3">
            <h2 className="font-display text-base font-bold text-text">
              Designed to align with India&apos;s DPDP Act, 2023 (Data Minimisation &amp; Purpose Limitation)
            </h2>
            <p className="text-xs text-muted leading-relaxed">
              Tokenised emergency case IDs (no patient name or phone number stored or transmitted), tiered progressive disclosure, session audit trail, auto-expiry countdowns (24h illustrative), and family tracking restricted strictly to destination and ETA.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-go/10 border border-go/35 space-y-1">
                <div className="font-bold flex items-center gap-1.5 text-go"><Unlock className="w-4 h-4" /> ~15 min (Tier 1)</div>
                <p className="text-muted">Condition category + age band + tokenised ID only.</p>
              </div>
              <div className="p-3 rounded-xl bg-pulse/10 border border-pulse/35 space-y-1">
                <div className="font-bold flex items-center gap-1.5 text-pulse"><Unlock className="w-4 h-4" /> ~5 min (Tier 2)</div>
                <p className="text-muted">Playbook checklist &amp; triage vitals unlocked to receiving ED.</p>
              </div>
              <div className="p-3 rounded-xl bg-elevated border border-[var(--border-subtle)] space-y-1">
                <div className="font-bold flex items-center gap-1.5 text-text"><Lock className="w-4 h-4" /> Arrival (Tier 3)</div>
                <p className="text-muted">Handover bay token unlocked at door; auto-deletes after 24h.</p>
              </div>
            </div>
          </div>

          <div className="glass-card rounded-2xl p-4 space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold">Live Consent &amp; Audit Log</h3>
              <div className="flex items-center gap-2 flex-wrap">
            {isLiveBackend && liveAuditVerify && (
              <span
                data-testid="audit-verify-chip"
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border font-mono text-[11px] font-semibold ${
                  liveAuditVerify.ok
                    ? 'border-go/45 bg-go/15 text-go'
                    : 'border-emergency/45 bg-emergency/15 text-emergency'
                }`}
              >
                {liveAuditVerify.ok
                  ? `Audit chain ✅ verified (${liveAuditVerify.checked} events)`
                  : `Audit chain ⚠️ break at #${liveAuditVerify.firstBreakSeq ?? '?'}`}
              </span>
            )}
            <SimChip />
          </div>
            </div>
            <div className="max-h-64 overflow-y-auto space-y-1.5">
              {auditLog.map((a) => (
                <div key={a.id} className="p-2 rounded-lg bg-elevated/70 border border-[var(--border-subtle)] text-xs flex justify-between gap-2">
                  <div>
                    <span className="font-mono text-pulse font-semibold">[{a.actor}] {a.action}</span>
                    <div className="text-muted text-[11px]">{a.details}</div>
                  </div>
                  <span className="font-mono text-[10px] text-muted shrink-0">t+{a.simTimeMin}m</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'safety' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="glass-card rounded-2xl p-4 space-y-2">
              <h2 className="font-display text-sm font-bold text-go flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" />
                <span>Safety &amp; Graceful Degradation</span>
              </h2>
              <ul className="list-disc pl-4 space-y-1.5 text-muted">
                <li><strong>Decision support only:</strong> Crew and dispatchers always retain a 1-tap override; no modal blocks navigation.</li>
                <li><strong>Readiness is not a calibrated probability:</strong> Operational ranking score (0–100) only.</li>
                <li><strong>Silence is never acceptance:</strong> Timeouts flip to Unconfirmed ⚠️ and alert dispatch.</li>
                <li><strong>Offline resilience:</strong> Cached routes, bundled Mumbai PMTiles + 2D SVG fallback, queued sync, SMS 140-char fallback, stale rankings visibly tagged ⚠️.</li>
              </ul>
            </div>

            <div className="glass-card rounded-2xl p-4 space-y-2">
              <h2 className="font-display text-sm font-bold text-warn flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4" />
                <span>Deliberately Excluded Scope</span>
              </h2>
              <ul className="space-y-2">
                {displayedExcluded.map((d) => (
                  <li key={d.item} className="p-2 rounded-lg bg-elevated/60 border border-[var(--border-subtle)]">
                    <div className="font-semibold text-text">{d.item}</div>
                    <div className="text-muted text-[11px]">{d.reason}</div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
