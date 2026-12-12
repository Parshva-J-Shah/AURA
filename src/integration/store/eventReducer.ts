import { useUiStore } from '../../design/themes';
import type { AuditEntry, SoftHold, TimelineEvent } from '../../engine/schemas';
import { useSimStore } from '../../engine/store';
import { auraClient } from '../api/client';
import { useConnectionStore } from '../connection/connectionStore';
import type { EventEnvelope } from '../guards/schemas';
import {
  applyHandshakeResponsivenessOnly,
  toFrontendCaseState,
  toUiWeatherMode,
} from '../mappers';
import { useLiveReadStore } from './liveReadStore';

let refreshTimer: ReturnType<typeof setTimeout> | null = null;
let pendingPreserveSelection = true;

function scheduleSyncAndRecommend(caseId?: string | null, preserveSelection = true): void {
  if (!preserveSelection) {
    pendingPreserveSelection = false;
  }
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    const nextPreserve = pendingPreserveSelection;
    pendingPreserveSelection = true;
    refreshTimer = null;
    void syncSnapshotAndEval(caseId ?? useSimStore.getState().selectedCaseId, {
      preserveSelection: nextPreserve,
    });
  }, 60);
}

export async function syncSnapshotAndEval(
  caseId?: string,
  options?: { preserveSelection?: boolean },
): Promise<void> {
  try {
    const snap = await auraClient.getSimState();
    const syncPayload = snap.syncable_state?.payload as Record<string, unknown> | undefined;
    if (syncPayload) {
      useSimStore.getState().hydrateFromSync(syncPayload, {
        preserveSelection: options?.preserveSelection ?? true,
      });
    }
    if (snap.weather_mode) {
      useUiStore.getState().setWeatherMode(toUiWeatherMode(snap.weather_mode));
    }
    useConnectionStore.getState().setMeta({
      seed: snap.seed,
      chainTip: snap.chain_tip,
      lastSeq: Math.max(useConnectionStore.getState().lastSeq, snap.events_count),
    });
    const activeCaseId = useSimStore.getState().selectedCaseId;
    const validIds = new Set(useSimStore.getState().cases.map((c) => c.id));
    const targetId =
      activeCaseId && validIds.has(activeCaseId)
        ? activeCaseId
        : caseId && validIds.has(caseId)
          ? caseId
          : useSimStore.getState().cases[0]?.id;
    if (targetId) {
      await useLiveReadStore.getState().fetchCaseEvaluation(targetId);
    }
    if (caseId && caseId !== targetId && validIds.has(caseId)) {
      await useLiveReadStore.getState().fetchCaseEvaluation(caseId);
    }
    useLiveReadStore.getState().bumpEvalGeneration();
  } catch {
    // Ignore transient errors cleanly; stream continues
  }
}

function hospLabel(id: unknown): string {
  const s = String(id ?? '');
  const found = useSimStore.getState().hospitals.find((h) => h.id === s);
  return found?.shortLabel ?? (s === 'hosp-a' ? 'Hospital A' : s === 'hosp-b' ? 'Hospital B' : s === 'hosp-c' ? 'Hospital C' : s);
}

function formatEventSummary(type: string, payload: Record<string, unknown>): {
  title: string;
  detail: string;
  toast?: { title: string; detail: string; severity: 'info' | 'success' | 'warn' | 'critical' };
} {
  if (type === 'case.diverted' || type === 'backup.activated') {
    const dest = hospLabel(payload.toHospitalId ?? payload.to_hospital ?? 'hosp-c');
    return {
      title: `Twin-Lock Failover → Diverted to ${dest}`,
      detail: typeof payload.reason === 'string'
        ? payload.reason
        : `Diverted active case to confirmed backup ${dest} with revised pre-alert.`,
      toast: {
        title: `Diverted to ${dest}`,
        detail: `Twin-Lock failover activated ${dest} with revised pre-alert.`,
        severity: 'critical',
      },
    };
  }
  if (type === 'chaos.triggered') {
    const evName = String(payload.event ?? '');
    if (evName === 'hindmata_flooded') {
      return {
        title: '🌊 Hindmata Flooded — Route & Margin Updated',
        detail: 'Monsoon flood penalty applied on Parel corridor; PNR evaluated.',
        toast: {
          title: '🌊 Hindmata Junction Flooded (SIM)',
          detail: 'Hospital B ETA widened; PNR margin updated.',
          severity: 'critical',
        },
      };
    }
    if (evName === 'second_emergency') {
      return {
        title: '🚨 Soft-Hold Conflict → Split to Hospital C',
        detail: 'Hospital B cathLab slot contested; Soft-Hold Mesh prevented double-booking.',
        toast: {
          title: '🚨 Soft-Hold Conflict Blocked Double-Booking',
          detail: 'Second cardiac emergency split cleanly.',
          severity: 'warn',
        },
      };
    }
  }
  if (type === 'handshake.replied') {
    const h = hospLabel(payload.hospital_id);
    const st = String(payload.state ?? 'PENDING');
    return {
      title: `${h} Handshake: ${st}`,
      detail: typeof payload.reason === 'string' && payload.reason
        ? payload.reason
        : 'Handshake updates responsiveness only; P_ready untouched.',
    };
  }
  if (type === 'handshake.unconfirmed') {
    const h = hospLabel(payload.hospital_id);
    return {
      title: `${h} Timed Out → Unconfirmed ⚠️`,
      detail: 'Silence is never acceptance; dispatcher alerted.',
    };
  }
  const detail =
    typeof payload.note === 'string'
      ? payload.note
      : typeof payload.reason === 'string'
        ? payload.reason
        : JSON.stringify(payload).slice(0, 140);
  return { title: type.replace('.', ' · '), detail };
}

export function applyBackendEnvelope(env: EventEnvelope): void {
  const sim = useSimStore.getState();
  const live = useLiveReadStore.getState();
  const type = String(env.type);
  const payload = env.payload ?? {};

  live.recordCauseEvent(env);

  // Append non-noisy timeline + audit events incrementally
  if (type !== 'ambulance.position' && type !== 'benchmark.progress') {
    const sev: TimelineEvent['severity'] =
      type.includes('conflict') || type.includes('contradict') || type.includes('chaos') || type.includes('divert')
        ? 'critical'
        : type.includes('unconfirmed') || type.includes('pnr') || type.includes('flood')
          ? 'warn'
          : type.includes('confirm') || type.includes('accept') || type.includes('arrived') || type.includes('completed')
            ? 'success'
            : 'info';

    const formatted = formatEventSummary(type, payload);
    const tlItem: TimelineEvent = {
      id: `tl-be-${env.seq}`,
      simTimeMin: Number(env.sim_ts.toFixed(1)),
      wallTimeIso: env.wall_ts,
      type: type.startsWith('hold')
        ? 'hold'
        : type.startsWith('chaos')
          ? 'chaos'
          : type.startsWith('handshake')
            ? 'prealert'
            : type.startsWith('disclosure') || type.startsWith('retention')
              ? 'privacy'
              : 'routing',
      title: formatted.title,
      detail: formatted.detail,
      severity: sev,
    };

    const auditEntry: AuditEntry = {
      id: `aud-be-${env.seq}`,
      wallTimeIso: env.wall_ts,
      simTimeMin: Number(env.sim_ts.toFixed(1)),
      actor: (env.actor_role as AuditEntry['actor']) || 'engine',
      action: type.toUpperCase().replace('.', '_'),
      caseId: env.case_id ?? undefined,
      hospitalId: typeof payload.hospital_id === 'string' ? payload.hospital_id : undefined,
      details: tlItem.detail,
      sim: true,
    };

    useSimStore.setState((s) => ({
      simTimeMin: env.sim_ts,
      lastUpdatedAt: Date.now(),
      auditLog: [auditEntry, ...s.auditLog].slice(0, 120),
      toasts: formatted.toast
        ? [
            {
              id: `toast-be-${env.seq}`,
              title: formatted.toast.title,
              detail: formatted.toast.detail,
              severity: formatted.toast.severity,
              createdAt: Date.now(),
            },
            ...s.toasts,
          ].slice(0, 4)
        : s.toasts,
      cases: env.case_id
        ? s.cases.map((c) =>
            c.id === env.case_id ? { ...c, timeline: [tlItem, ...c.timeline].slice(0, 40) } : c,
          )
        : s.cases,
    }));
  }

  // Specific fast-path mutations
  if (type === 'sim.reset') {
    const isReplayReset =
      typeof payload.is_replay === 'boolean'
        ? payload.is_replay
        : String(payload.note ?? '').toLowerCase().includes('replay');
    if (!isReplayReset) {
      live.setReplayStatus(null);
    }
    live.clearReadCaches();
    useSimStore.setState({ selectedCaseId: 'case-demo-01', selectedHospitalId: 'hosp-b' });
    scheduleSyncAndRecommend('case-demo-01', false);
    return;
  }

  if (type === 'ambulance.position') {
    const ambId = String(payload.ambulance_id ?? '');
    if (ambId) {
      const extrapolated = Boolean(payload.extrapolated);
      live.setExtrapolated(ambId, extrapolated);
      useSimStore.setState((s) => ({
        ambulances: s.ambulances.map((a) =>
          a.id === ambId
            ? {
                ...a,
                lat: typeof payload.lat === 'number' ? payload.lat : a.lat,
                lng: typeof payload.lng === 'number' ? payload.lng : a.lng,
                bearing: typeof payload.bearing === 'number' ? payload.bearing : a.bearing,
                progress: typeof payload.progress === 'number' ? payload.progress : a.progress,
                speedKmh: typeof payload.speed_kmh === 'number' ? payload.speed_kmh : a.speedKmh,
                inFloodZone: typeof payload.in_flood_zone === 'boolean' ? payload.in_flood_zone : a.inFloodZone,
              }
            : a,
        ),
      }));
    }
    return;
  }

  if (type === 'ambulance.offline' || type === 'ambulance.reconnected') {
    const ambId = String(payload.ambulance_id ?? '');
    const isOff = type === 'ambulance.offline';
    useSimStore.setState((s) => ({
      ambulances: s.ambulances.map((a) => (a.id === ambId ? { ...a, offlineMode: isOff } : a)),
    }));
    live.setExtrapolated(ambId, isOff);
    return;
  }

  if (type === 'weather.changed') {
    const nextMode =
      typeof payload.weather_mode === 'string'
        ? toUiWeatherMode(payload.weather_mode)
        : useUiStore.getState().weatherMode;
    const nextRain =
      typeof payload.rainfall_mm_hr === 'number'
        ? payload.rainfall_mm_hr
        : useUiStore.getState().rainfallMmHr;
    useUiStore.setState({ weatherMode: nextMode, rainfallMmHr: nextRain });
    scheduleSyncAndRecommend(env.case_id ?? sim.selectedCaseId);
    return;
  }

  if (type === 'flood.zone_activated') {
    const fid = String(payload.flood_spot_id ?? '');
    if (fid) {
      useSimStore.setState((s) => ({
        floodSpots: s.floodSpots.map((f) => (f.id === fid ? { ...f, flooded: true } : f)),
      }));
    }
    scheduleSyncAndRecommend(env.case_id ?? sim.selectedCaseId);
    return;
  }

  if (type === 'handshake.replied' || type === 'handshake.unconfirmed') {
    const hospId = String(payload.hospital_id ?? '');
    const hsState = type === 'handshake.unconfirmed' ? 'UNCONFIRMED' : String(payload.state ?? 'PENDING');
    const reason = typeof payload.reason === 'string' ? payload.reason : null;
    useSimStore.setState((s) => ({
      hospitals: s.hospitals.map((h) =>
        h.id === hospId ? applyHandshakeResponsivenessOnly(h, hsState, env.sim_ts, reason) : h,
      ),
      toasts:
        type === 'handshake.unconfirmed'
          ? [
              {
                id: `toast-unconf-${env.seq}`,
                title: 'Unconfirmed ⚠️ — Hospital Reply Timeout',
                detail: `${hospId} did not answer pre-alert; dispatcher alerted.`,
                severity: 'warn' as const,
                createdAt: Date.now(),
              },
              ...s.toasts,
            ].slice(0, 4)
          : s.toasts,
    }));
    scheduleSyncAndRecommend(env.case_id ?? sim.selectedCaseId);
    return;
  }

  if (type === 'disclosure.unlocked') {
    const tier = Number(payload.tier ?? 1) as 0 | 1 | 2 | 3;
    if (env.case_id) {
      useSimStore.setState((s) => ({
        cases: s.cases.map((c) => (c.id === env.case_id ? { ...c, disclosureTier: tier } : c)),
      }));
    }
    return;
  }

  if (type === 'benchmark.progress') {
    const pct = Number(payload.progress_pct ?? 10);
    live.setBenchmarkProgress(pct);
    return;
  }

  if (type === 'benchmark.completed') {
    live.setBenchmarkProgress(100);
    const benchId = typeof payload.benchmark_id === 'string' ? payload.benchmark_id : null;
    if (benchId) {
      void auraClient
        .getBenchmark(benchId)
        .then((raw) => {
          void raw;
        })
        .catch(() => {});
    }
    return;
  }

  if (type === 'hold.placed') {
    const isOverride = Boolean(payload.override);
    const newHold: SoftHold = {
      id: String(payload.hold_id ?? `hold-be-${env.seq}`),
      caseId: String(env.case_id ?? ''),
      ambulanceId: String(payload.ambulance_id ?? 'amb-108-01'),
      hospitalId: String(payload.hospital_id ?? ''),
      resource: (String(payload.resource ?? 'cathLab') as SoftHold['resource']),
      createdAtMin: env.sim_ts,
      expiresAtMin: Number(payload.expires_at_min ?? env.sim_ts + 10),
      status: 'active',
      ...(isOverride
        ? { override: true, releasedReason: String(payload.reason ?? 'dispatcher_override') }
        : {}),
    };
    useSimStore.setState((s) => ({
      holds: [...s.holds.filter((h) => h.id !== newHold.id), newHold],
    }));
    scheduleSyncAndRecommend(env.case_id);
    return;
  }

  if (type === 'case.state_changed' && env.case_id && typeof payload.state === 'string') {
    useSimStore.setState((s) => ({
      cases: s.cases.map((c) =>
        c.id === env.case_id ? { ...c, state: toFrontendCaseState(String(payload.state)) } : c,
      ),
    }));
  }

  // Trigger fast server evaluation sync for case/resource/chaos/reset/divert/override/ranking events
  scheduleSyncAndRecommend(env.case_id ?? sim.selectedCaseId);
}
