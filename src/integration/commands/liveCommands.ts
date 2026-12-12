import { auraClient, AuraApiError } from '../api/client';
import { useConnectionStore } from '../connection/connectionStore';
import { mapHoldConflict409, translateBackendReason } from '../mappers';
import { syncSnapshotAndEval } from '../store/eventReducer';
import { useLiveReadStore } from '../store/liveReadStore';
import { useSimStore } from '../../engine/store';
import type { ConditionType, EmergencyCase, EngineAssumptions, ResourceKey } from '../../engine/schemas';
import type { ChaosEventId } from '../../engine/chaos';
import { enqueueOutboxEvent, flushCrewOutbox, readOutbox } from '../offline/crewOutbox';

function pushToast(title: string, detail: string, severity: 'info' | 'success' | 'warn' | 'critical'): void {
  const s = useSimStore.getState();
  useSimStore.setState({
    toasts: [
      {
        id: `toast-cmd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title,
        detail,
        severity,
        createdAt: Date.now(),
      },
      ...s.toasts,
    ].slice(0, 4),
  });
}

function handleApiFailure(err: unknown, contextLabel: string, holdContext?: { hospitalId: string; caseId: string; resource: string }): void {
  if (err instanceof AuraApiError && err.status === 409 && err.conflictPayload && holdContext) {
    const mapped = mapHoldConflict409(err.conflictPayload, holdContext);
    useLiveReadStore.getState().setLastConflict409(mapped);
    const localized = translateBackendReason(
      err.conflictPayload.reason_code ?? err.problem?.reason_code ?? 'HOLD_SLOT_CONFLICT',
      err.conflictPayload.reason_params ?? err.problem?.reason_params,
      mapped.reason,
    );
    pushToast('Soft-Hold Slot Conflict (409)', localized, 'critical');
    return;
  }
  if (err instanceof AuraApiError) {
    const localized = translateBackendReason(
      err.problem?.reason_code,
      err.problem?.reason_params,
      err.message,
    );
    pushToast(`${contextLabel} Failed`, localized, 'warn');
    return;
  }
  pushToast(`${contextLabel} Error`, err instanceof Error ? err.message : 'Request failed', 'warn');
}

export const liveCommands = {
  async confirmCrewGo(caseId: string, ambulanceId = 'amb-108-01'): Promise<{ queued?: boolean }> {
    if (!caseId) return {};
    const amb = useSimStore.getState().ambulances.find((a) => a.id === ambulanceId);
    const isOffline =
      (typeof navigator !== 'undefined' && navigator.onLine === false) ||
      useConnectionStore.getState().state === 'OFFLINE' ||
      Boolean(amb?.offlineMode);

    if (isOffline) {
      await enqueueOutboxEvent({
        event_type: 'position',
        case_id: caseId,
        ambulance_id: ambulanceId,
        payload: {
          action: 'confirm_go',
          lat: amb?.lat ?? 19.078,
          lng: amb?.lng ?? 72.899,
          progress: amb?.progress ?? 0.15,
          extrapolated: true,
        },
      });
      const list = await readOutbox();
      useSimStore.setState((s) => ({
        ambulances: s.ambulances.map((a) =>
          a.id === ambulanceId ? { ...a, queuedSyncCount: list.length } : a,
        ),
      }));
      return { queued: true };
    }

    try {
      await auraClient.confirmCaseCrew(caseId);
      await syncSnapshotAndEval(caseId);
      return { queued: false };
    } catch (err) {
      if (!(err instanceof AuraApiError)) {
        await enqueueOutboxEvent({
          event_type: 'position',
          case_id: caseId,
          ambulance_id: ambulanceId,
          payload: { action: 'confirm_go', extrapolated: true },
        });
        const list = await readOutbox();
        useSimStore.setState((s) => ({
          ambulances: s.ambulances.map((a) =>
            a.id === ambulanceId ? { ...a, queuedSyncCount: list.length } : a,
          ),
        }));
        return { queued: true };
      }
      handleApiFailure(err, 'Crew Confirm');
      return {};
    }
  },

  async sendHandshake(
    hospitalId: string,
    state: 'ACCEPTED' | 'DECLINED' | 'NEED_5_MIN',
    caseId?: string,
    reason?: string,
  ): Promise<void> {
    const targetCaseId = caseId ?? useSimStore.getState().selectedCaseId;
    try {
      await auraClient.sendHandshake(targetCaseId, {
        hospital_id: hospitalId,
        state,
        reason: reason ?? null,
      });
      await syncSnapshotAndEval(targetCaseId);
    } catch (err) {
      handleApiFailure(err, 'Handshake');
    }
  },

  async triggerSilenceTimeout(caseId?: string): Promise<void> {
    const targetCaseId = caseId ?? useSimStore.getState().selectedCaseId;
    try {
      await auraClient.triggerSilenceTimeout(targetCaseId);
      await syncSnapshotAndEval(targetCaseId);
    } catch (err) {
      handleApiFailure(err, 'Silence Timeout');
    }
  },

  async toggleHospitalResource(hospitalId: string, resource: ResourceKey, available: boolean): Promise<void> {
    const selectedCaseId = useSimStore.getState().selectedCaseId;
    try {
      if (available) {
        await auraClient.confirmHospitalResource(hospitalId, { resource, available: true, p_prior: 0.6 });
      } else {
        await auraClient.contradictHospitalResource(hospitalId, { resource, available: false, p_prior: 0.6 });
      }
      await syncSnapshotAndEval(selectedCaseId);
      const activeCase = useSimStore.getState().cases.find((c) => c.id === selectedCaseId);
      await useLiveReadStore.getState().fetchHospitalTwin(hospitalId, activeCase?.condition ?? 'cardiac');
    } catch (err) {
      handleApiFailure(err, 'Resource Confirmation');
    }
  },

  async submitCrewArrivalReport(
    hospitalId: string,
    resource: ResourceKey,
    ok: boolean,
    caseId?: string,
  ): Promise<void> {
    const targetCaseId = caseId ?? useSimStore.getState().selectedCaseId;
    const amb = useSimStore.getState().ambulances.find((a) => a.caseId === targetCaseId);
    const isOffline =
      (typeof navigator !== 'undefined' && navigator.onLine === false) ||
      useConnectionStore.getState().state === 'OFFLINE' ||
      Boolean(amb?.offlineMode);

    if (isOffline) {
      await enqueueOutboxEvent({
        event_type: 'arrival_report',
        case_id: targetCaseId,
        ambulance_id: amb?.id ?? 'amb-108-01',
        payload: {
          hospital_id: hospitalId,
          resource,
          was_available_as_expected: ok,
          close_case: ok,
        },
      });
      const list = await readOutbox();
      useSimStore.setState((s) => ({
        ambulances: s.ambulances.map((a) =>
          a.id === (amb?.id ?? 'amb-108-01') ? { ...a, queuedSyncCount: list.length } : a,
        ),
      }));
      return;
    }

    try {
      await auraClient.arriveCase(targetCaseId, {
        resource,
        was_available_as_expected: ok,
        close_case: ok,
      });
      await syncSnapshotAndEval(targetCaseId);
      const activeCase = useSimStore.getState().cases.find((c) => c.id === targetCaseId);
      await useLiveReadStore.getState().fetchHospitalTwin(hospitalId, activeCase?.condition ?? 'cardiac');
    } catch (err) {
      if (!(err instanceof AuraApiError)) {
        await enqueueOutboxEvent({
          event_type: 'arrival_report',
          case_id: targetCaseId,
          ambulance_id: amb?.id ?? 'amb-108-01',
          payload: {
            hospital_id: hospitalId,
            resource,
            was_available_as_expected: ok,
            close_case: ok,
          },
        });
        const list = await readOutbox();
        useSimStore.setState((s) => ({
          ambulances: s.ambulances.map((a) =>
            a.id === (amb?.id ?? 'amb-108-01') ? { ...a, queuedSyncCount: list.length } : a,
          ),
        }));
        return;
      }
      // Only fall back to resource confirmation/contradiction if case is already ARRIVED or CLOSED
      if (err instanceof AuraApiError && err.status === 409) {
        const currentState = String(err.problem?.extra?.current_state ?? '');
        if (currentState === 'ARRIVED' || currentState === 'CLOSED') {
          await this.toggleHospitalResource(hospitalId, resource, ok);
          return;
        }
      }
      handleApiFailure(err, 'Arrival Report');
    }
  },

  async overridePrimaryHospital(caseId: string, hospitalId: string, reason?: string, ambulanceId?: string): Promise<void> {
    const ambs = useSimStore.getState().ambulances;
    const amb =
      (ambulanceId ? ambs.find((a) => a.id === ambulanceId) : undefined) ??
      ambs.find((a) => a.caseId === caseId);
    const isOffline =
      (typeof navigator !== 'undefined' && navigator.onLine === false) ||
      useConnectionStore.getState().state === 'OFFLINE' ||
      Boolean(amb?.offlineMode);

    if (isOffline) {
      await enqueueOutboxEvent({
        event_type: 'handshake_override',
        case_id: caseId,
        ambulance_id: amb?.id ?? 'amb-108-01',
        payload: { hospital_id: hospitalId, reason: reason || 'Crew offline override' },
      });
      const list = await readOutbox();
      useSimStore.setState((s) => ({
        ambulances: s.ambulances.map((a) =>
          a.id === (amb?.id ?? 'amb-108-01') ? { ...a, queuedSyncCount: list.length } : a,
        ),
        cases: s.cases.map((c) =>
          c.id === caseId ? { ...c, primaryHospitalId: hospitalId } : c,
        ),
      }));
      return;
    }

    try {
      await auraClient.overrideCase(caseId, {
        hospital_id: hospitalId,
        reason: reason || 'Crew/dispatcher manual override',
      });
      useLiveReadStore.getState().setLastConflict409(null);
      await syncSnapshotAndEval(caseId);
    } catch (err) {
      if (!(err instanceof AuraApiError)) {
        await enqueueOutboxEvent({
          event_type: 'handshake_override',
          case_id: caseId,
          ambulance_id: amb?.id ?? 'amb-108-01',
          payload: { hospital_id: hospitalId, reason: reason || 'Crew offline override' },
        });
        const list = await readOutbox();
        useSimStore.setState((s) => ({
          ambulances: s.ambulances.map((a) =>
            a.id === (amb?.id ?? 'amb-108-01') ? { ...a, queuedSyncCount: list.length } : a,
          ),
        }));
        return;
      }
      handleApiFailure(err, 'Override');
    }
  },

  async acquireHoldWithConflictCheck(params: {
    caseId: string;
    hospitalId: string;
    ambulanceId?: string;
    resource: ResourceKey;
    override?: boolean;
    overrideReason?: string;
  }): Promise<boolean> {
    try {
      await auraClient.acquireHold({
        case_id: params.caseId,
        hospital_id: params.hospitalId,
        ambulance_id: params.ambulanceId ?? 'amb-108-01',
        resource: params.resource,
        duration_min: useSimStore.getState().assumptions.softHoldDurationMin,
        override: params.override ?? false,
        override_reason: params.overrideReason ?? null,
      });
      useLiveReadStore.getState().setLastConflict409(null);
      await syncSnapshotAndEval(params.caseId);
      return true;
    } catch (err) {
      handleApiFailure(err, 'Soft-Hold Acquire', {
        hospitalId: params.hospitalId,
        caseId: params.caseId,
        resource: params.resource,
      });
      return false;
    }
  },

  async activateBackupHospital(caseId: string): Promise<void> {
    try {
      await auraClient.divertCase(caseId, { reason: 'Twin-Lock failover to backup hospital' });
      useLiveReadStore.getState().setLastConflict409(null);
      await syncSnapshotAndEval(caseId);
    } catch (err) {
      handleApiFailure(err, 'Backup Divert');
    }
  },

  async requestGreenCorridor(caseId: string): Promise<void> {
    try {
      await auraClient.requestGreenCorridor(caseId);
      await syncSnapshotAndEval(caseId);
    } catch (err) {
      handleApiFailure(err, 'Green Corridor');
    }
  },

  async toggleTunnelMode(ambulanceId: string, offline: boolean): Promise<void> {
    try {
      await auraClient.toggleAmbulanceOffline(ambulanceId, offline, 'tunnel');
      await syncSnapshotAndEval();
    } catch (err) {
      handleApiFailure(err, 'Connectivity Toggle');
    }
  },

  async syncOfflineOutbox(ambulanceId = 'amb-108-01'): Promise<{ syncedCount: number; ok: boolean }> {
    const activeCaseId = useSimStore.getState().selectedCaseId;
    try {
      const res = await flushCrewOutbox(ambulanceId);
      const offlineStateRes = await auraClient.toggleAmbulanceOffline(ambulanceId, false, 'tunnel');
      const backendAmb = offlineStateRes.ambulance as { offline_mode?: boolean; queued_sync_count?: number } | undefined;
      const actualOffline = Boolean(backendAmb?.offline_mode ?? false);
      const actualQueued = Number(backendAmb?.queued_sync_count ?? 0);
      useLiveReadStore.getState().setExtrapolated(ambulanceId, actualOffline);
      useSimStore.setState((s) => ({
        ambulances: s.ambulances.map((a) =>
          a.id === ambulanceId ? { ...a, offlineMode: actualOffline, queuedSyncCount: actualQueued } : a,
        ),
      }));
      await syncSnapshotAndEval(activeCaseId);
      if (res.syncedCount > 0) {
        pushToast('✅ Crew Outbox Synced', `Reconciled ${res.syncedCount} queued offline event(s).`, 'success');
      }
      return res;
    } catch (err) {
      handleApiFailure(err, 'Crew Sync');
      return { syncedCount: 0, ok: false };
    }
  },

  async advanceDisclosureTier(caseId: string, tier: 1 | 2 | 3): Promise<void> {
    try {
      const base = (await import('../config')).resolveHttpBase();
      const { getCachedRoleToken, ensureRoleSession } = await import('../auth/session');
      const token = getCachedRoleToken('hospital') ?? (await ensureRoleSession('hospital'));
      await fetch(`${base}/v1/cases/${encodeURIComponent(caseId)}/disclosure`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ tier }),
      });
      await syncSnapshotAndEval(caseId);
    } catch (err) {
      handleApiFailure(err, 'Disclosure Unlock');
    }
  },

  async createEmergencyCall(params: {
    condition: ConditionType;
    locationName: string;
    lat: number;
    lng: number;
    severity: EmergencyCase['severity'];
  }): Promise<void> {
    try {
      const res = await auraClient.createCase({
        condition: params.condition,
        location_name: params.locationName,
        lat: params.lat,
        lng: params.lng,
        severity: params.severity === 'moderate' ? 'urgent' : params.severity,
        age_band: '45-54 yrs',
      });
      const created = res.case as { id?: string } | undefined;
      if (created?.id) {
        useSimStore.setState({ selectedCaseId: created.id });
      }
      await syncSnapshotAndEval(created?.id);
    } catch (err) {
      handleApiFailure(err, 'Create Emergency');
    }
  },

  async triggerChaos(eventId: ChaosEventId): Promise<void> {
    try {
      const res = await auraClient.triggerChaos(eventId);
      void res;
      if (eventId === 'second_emergency') {
        const sim = useSimStore.getState();
        // Also surface backend 409 conflict banner cleanly if slot is contested
        await auraClient
          .acquireHold({
            case_id: 'case-cardiac-second',
            hospital_id: 'hosp-b',
            ambulance_id: 'amb-108-05',
            resource: 'cathLab',
            duration_min: useSimStore.getState().assumptions.softHoldDurationMin,
            override: false,
          })
          .catch((err) => {
            handleApiFailure(err, 'Soft-Hold Conflict', {
              hospitalId: 'hosp-b',
              caseId: 'case-cardiac-second',
              resource: 'cathLab',
            });
          });
        void sim;
      }
      await syncSnapshotAndEval();
    } catch (err) {
      handleApiFailure(err, 'Chaos Event');
    }
  },

  async resetScenario(): Promise<void> {
    const seed = useConnectionStore.getState().seed ?? useSimStore.getState().assumptions.seed;
    try {
      useLiveReadStore.getState().clearReadCaches();
      useLiveReadStore.getState().setReplayStatus(null);
      useSimStore.setState({ selectedCaseId: 'case-demo-01', selectedHospitalId: 'hosp-b' });
      await auraClient.resetSim(seed);
      await syncSnapshotAndEval('case-demo-01', { preserveSelection: false });
      pushToast('Demo Scenario Reset', 'Restored backend baseline cleanly.', 'info');
    } catch (err) {
      handleApiFailure(err, 'Reset Scenario');
    }
  },

  async setHourOfDay(hour: number): Promise<void> {
    try {
      await auraClient.setSimHour(hour);
      await syncSnapshotAndEval();
    } catch (err) {
      handleApiFailure(err, 'City Hour Update');
    }
  },

  async updateAssumptions(patch: Partial<EngineAssumptions>): Promise<void> {
    const next = { ...useSimStore.getState().assumptions, ...patch };
    try {
      await auraClient.updateTrustAssumptions({ ...next, provenance: 'assumption' });
      await syncSnapshotAndEval();
    } catch (err) {
      handleApiFailure(err, 'Assumptions Update');
    }
  },

  async setWeather(weatherMode: string, rainfallMmHr: number): Promise<void> {
    try {
      await auraClient.updateWeather({
        weather_mode: weatherMode,
        rainfall_mm_hr: rainfallMmHr,
      });
      await syncSnapshotAndEval();
    } catch (err) {
      handleApiFailure(err, 'Weather Update');
    }
  },

  async setSimSpeed(speed: number): Promise<void> {
    try {
      await auraClient.setSimSpeed(speed);
      await syncSnapshotAndEval();
    } catch (err) {
      handleApiFailure(err, 'Sim Speed');
    }
  },

  async setSimPaused(paused: boolean): Promise<void> {
    try {
      await auraClient.setSimPause(paused);
    } catch (err) {
      handleApiFailure(err, 'Sim Pause');
    }
  },

  async loadScenario(scenarioId: string): Promise<void> {
    try {
      useLiveReadStore.getState().setLastConflict409(null);
      useLiveReadStore.getState().setReplayStatus(null);
      const res = await auraClient.loadScenario(scenarioId);
      useConnectionStore.getState().setMeta({ seed: res.seed, chainTip: res.chain_tip });
      await syncSnapshotAndEval('case-demo-01');
      pushToast('Scenario Loaded', `${scenarioId} (seed ${res.seed})`, 'info');
    } catch (err) {
      handleApiFailure(err, 'Load Scenario');
    }
  },

  async replayDeterministic(): Promise<{ matched: boolean | null; chainTip: string; seed: number } | null> {
    const seed = useConnectionStore.getState().seed ?? useSimStore.getState().assumptions.seed;
    try {
      useLiveReadStore.getState().setLastConflict409(null);
      useLiveReadStore.getState().setReplayStatus(null);
      const res = await auraClient.replaySim(seed);
      useLiveReadStore.getState().setReplayStatus({
        seed: res.seed,
        chainTip: res.chain_tip,
        previousChainTip: res.previous_chain_tip ?? null,
        matched: res.matched ?? null,
      });
      useConnectionStore.getState().setMeta({ seed: res.seed, chainTip: res.chain_tip });
      await syncSnapshotAndEval('case-demo-01');
      pushToast(
        res.matched === true ? 'Replay matched ✅' : res.matched === false ? 'Replay differs ⚠️' : 'Baseline Hash Recorded',
        `Seed ${res.seed} · Tip ${res.chain_tip.slice(0, 12)}`,
        res.matched === false ? 'warn' : 'success',
      );
      return { matched: res.matched ?? null, chainTip: res.chain_tip, seed: res.seed };
    } catch (err) {
      handleApiFailure(err, 'Replay');
      return null;
    }
  },
};
