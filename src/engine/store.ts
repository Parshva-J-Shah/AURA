import { create } from 'zustand';
import { useUiStore, type WeatherMode } from '../design/themes';
import { CAPABILITY_MATRIX } from '../data/capabilityMatrix';
import type {
  Ambulance,
  AuditEntry,
  ConditionType,
  EmergencyCase,
  EngineAssumptions,
  FloodSpot,
  Hospital,
  ResourceKey,
  SoftHold,
  TimelineEvent,
} from './schemas';
import { createInitialSimState } from './scenarios';
import { SimBus, type EventBus } from './eventBus';
import { rankHospitalsForCase, type RankedHospital } from './router';
import { evaluateTwinLock, type TwinLockSelection } from './twinlock';
import {
  releaseHoldsForCase,
  releaseNonOverrideHoldsForHospitalResource,
  tryAcquireSoftHold,
} from './softhold';
import { applyCrewArrivalFeedback, applyHospitalHandshake, applyResourceConfirmation } from './prealert';
import { createAuditEntry } from './privacy';
import type { ChaosEventId } from './chaos';
import { useConnectionStore } from '../integration/connection/connectionStore';
import { liveCommands } from '../integration/commands/liveCommands';
import { useLiveReadStore } from '../integration/store/liveReadStore';

export interface CaseEvaluationSnapshot {
  ranked: RankedHospital[];
  twinLock: TwinLockSelection;
  timeSavedVsNearestMin: number;
}

export interface ToastNotice {
  id: string;
  title: string;
  detail: string;
  severity: 'info' | 'success' | 'warn' | 'critical';
  createdAt: number;
}

interface SimStoreState {
  simTimeMin: number;
  hourOfDay: number;
  hospitals: Hospital[];
  floodSpots: FloodSpot[];
  cases: EmergencyCase[];
  ambulances: Ambulance[];
  holds: SoftHold[];
  auditLog: AuditEntry[];
  assumptions: EngineAssumptions;
  selectedCaseId: string;
  selectedHospitalId: string;
  lastUpdatedAt: number;
  changedKeys: string[];
  toasts: ToastNotice[];
  busMode: 'sim' | 'websocket';

  // Derived evaluator helper
  evaluateCase: (caseId?: string) => CaseEvaluationSnapshot;

  // Actions
  selectCase: (caseId: string) => void;
  selectHospital: (hospitalId: string) => void;
  setHourOfDay: (hour: number) => void;
  updateAssumptions: (patch: Partial<EngineAssumptions>) => void;
  dismissToast: (id: string) => void;

  // Workflow mutations (each updates engine state + writes audit entry + syncs cross-tab)
  acceptPreAlert: (hospitalId: string, caseId?: string) => void;
  declinePreAlert: (hospitalId: string, reason: string, caseId?: string) => void;
  needFiveMinPreAlert: (hospitalId: string, caseId?: string) => void;
  triggerSilenceTimeout: (hospitalId: string, caseId?: string) => void;
  confirmHospitalResource: (hospitalId: string, resource: ResourceKey, available: boolean) => void;
  submitCrewArrivalReport: (hospitalId: string, resource: ResourceKey, ok: boolean, caseId?: string) => void;
  overridePrimaryHospital: (caseId: string, hospitalId: string, reason?: string, ambulanceId?: string) => void;
  activateBackupHospital: (caseId: string) => void;
  requestGreenCorridor: (caseId: string) => void;
  toggleCrewTunnelMode: (ambulanceId?: string) => void;
  syncOfflineQueue: (ambulanceId?: string) => void;
  advanceDisclosureTier: (caseId: string, tier: 1 | 2 | 3) => void;
  createEmergencyCall: (params: {
    condition: ConditionType;
    locationName: string;
    lat: number;
    lng: number;
    severity: EmergencyCase['severity'];
  }) => string;
  stepAmbulances: (deltaSeconds: number) => void;
  triggerChaos: (eventId: ChaosEventId) => void;
  resetScenario: () => void;
  hydrateFromSync: (
    snapshot: Partial<SyncableState>,
    options?: { preserveSelection?: boolean },
  ) => void;
}

type SyncableState = Pick<
  SimStoreState,
  'simTimeMin' | 'hourOfDay' | 'hospitals' | 'floodSpots' | 'cases' | 'ambulances' | 'holds' | 'auditLog' | 'assumptions' | 'selectedCaseId' | 'selectedHospitalId' | 'lastUpdatedAt' | 'changedKeys'
>;

export const simBus: EventBus = new SimBus();

function buildSyncPayload(s: SimStoreState): SyncableState {
  return {
    simTimeMin: s.simTimeMin,
    hourOfDay: s.hourOfDay,
    hospitals: s.hospitals,
    floodSpots: s.floodSpots,
    cases: s.cases,
    ambulances: s.ambulances,
    holds: s.holds,
    auditLog: s.auditLog,
    assumptions: s.assumptions,
    selectedCaseId: s.selectedCaseId,
    selectedHospitalId: s.selectedHospitalId,
    lastUpdatedAt: s.lastUpdatedAt,
    changedKeys: s.changedKeys,
  };
}

function makeTimeline(
  simTimeMin: number,
  type: TimelineEvent['type'],
  title: string,
  detail: string,
  severity: TimelineEvent['severity'],
): TimelineEvent {
  return {
    id: `tl-${simTimeMin}-${Math.random().toString(36).slice(2, 7)}`,
    simTimeMin,
    wallTimeIso: new Date().toISOString(),
    type,
    title,
    detail,
    severity,
  };
}

function computeCaseSnapshot(state: {
  hospitals: Hospital[];
  floodSpots: FloodSpot[];
  cases: EmergencyCase[];
  holds: SoftHold[];
  simTimeMin: number;
  hourOfDay: number;
  assumptions: EngineAssumptions;
  weatherMode: WeatherMode;
  rainfallMmHr: number;
}, targetCase: EmergencyCase): CaseEvaluationSnapshot {
  const ranked = rankHospitalsForCase({
    hospitals: state.hospitals,
    condition: targetCase.condition,
    originArea: targetCase.locationName.split(' ')[0] || 'Ghatkopar',
    originLat: targetCase.lat,
    originLng: targetCase.lng,
    hourOfDay: state.hourOfDay,
    weatherMode: state.weatherMode,
    rainfallMmHr: state.rainfallMmHr,
    floodSpots: state.floodSpots,
    holds: state.holds,
    simTimeMin: state.simTimeMin,
    caseId: targetCase.id,
    isGoldenScenario: targetCase.isGoldenScenario,
    assumptions: state.assumptions,
  });

  const twinLock = evaluateTwinLock({
    ranked,
    pnrThresholdMin: state.assumptions.pnrThresholdMin,
    pnrJunctionName: targetCase.pnrJunctionName,
    overridePrimaryId: targetCase.primaryHospitalId,
  });

  const nearestBaseline =
    ranked.find((r) => r.hospital.id === targetCase.baselineNearestHospitalId) ??
    ranked.find((r) => r.distanceRank === 1) ??
    ranked[0];

  const timeSavedVsNearestMin =
    twinLock.primary && nearestBaseline
      ? Number((nearestBaseline.expectedTimeMin - twinLock.primary.expectedTimeMin).toFixed(1))
      : 0;

  return { ranked, twinLock, timeSavedVsNearestMin };
}

const initial = createInitialSimState();

export const useSimStore = create<SimStoreState>((set, get) => {
  const broadcast = (toast?: Omit<ToastNotice, 'id' | 'createdAt'>) => {
    const state = get();
    if (!useConnectionStore.getState().isLiveBackend) {
      simBus.publish({ type: 'STATE_SYNC', payload: buildSyncPayload(state) });
    }
    if (toast) {
      const nextToast: ToastNotice = {
        ...toast,
        id: `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: Date.now(),
      };
      set((s) => ({ toasts: [nextToast, ...s.toasts].slice(0, 4) }));
    }
  };

  return {
    ...initial,
    selectedCaseId: 'case-demo-01',
    selectedHospitalId: 'hosp-b',
    lastUpdatedAt: Date.now(),
    changedKeys: [],
    toasts: [],
    busMode: simBus.getMode(),

    evaluateCase: (caseId) => {
      const state = get();
      const targetId = caseId ?? state.selectedCaseId;
      const targetCase = state.cases.find((c) => c.id === targetId) ?? state.cases[0];
      const ui = useUiStore.getState();
      return computeCaseSnapshot(
        {
          hospitals: state.hospitals,
          floodSpots: state.floodSpots,
          cases: state.cases,
          holds: state.holds,
          simTimeMin: state.simTimeMin,
          hourOfDay: state.hourOfDay,
          assumptions: state.assumptions,
          weatherMode: ui.weatherMode,
          rainfallMmHr: ui.rainfallMmHr,
        },
        targetCase,
      );
    },

    selectCase: (selectedCaseId) => {
      const c = get().cases.find((item) => item.id === selectedCaseId);
      set({
        selectedCaseId,
        selectedHospitalId: c?.primaryHospitalId ?? get().selectedHospitalId,
      });
      if (useConnectionStore.getState().isLiveBackend) {
        void useLiveReadStore.getState().fetchCaseEvaluation(selectedCaseId);
      }
    },

    selectHospital: (selectedHospitalId) => set({ selectedHospitalId }),
    setHourOfDay: (hourOfDay) => {
      if (useConnectionStore.getState().isLiveBackend) {
        set({ hourOfDay, lastUpdatedAt: Date.now() });
        void liveCommands.setHourOfDay(hourOfDay);
        return;
      }
      set({ hourOfDay, lastUpdatedAt: Date.now(), changedKeys: ['eta', 'ranking', 'hour'] });
    },
    updateAssumptions: (patch) => {
      if (useConnectionStore.getState().isLiveBackend) {
        void liveCommands.updateAssumptions(patch);
        return;
      }
      set((s) => ({
        assumptions: { ...s.assumptions, ...patch },
        lastUpdatedAt: Date.now(),
        changedKeys: ['assumptions', 'ranking'],
      }));
    },

    dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

    acceptPreAlert: (hospitalId, caseId) => {
      if (useConnectionStore.getState().isLiveBackend) {
        void liveCommands.sendHandshake(hospitalId, 'ACCEPTED', caseId);
        return;
      }
      const s = get();
      const targetCaseId = caseId ?? s.selectedCaseId;
      const nextHospitals = s.hospitals.map((h) =>
        h.id === hospitalId ? applyHospitalHandshake({ hospital: h, response: 'accepted', simTimeMin: s.simTimeMin }) : h,
      );
      const hospName = nextHospitals.find((h) => h.id === hospitalId)?.shortLabel ?? hospitalId;
      const tl = makeTimeline(
        s.simTimeMin,
        'hospital',
        `${hospName} tapped Accept`,
        'Responsiveness turned Accepted. Readiness estimate remains governed strictly by confirmed resources.',
        'success',
      );
      const nextCases = s.cases.map((c) =>
        c.id === targetCaseId
          ? { ...c, state: c.state === 'AWAITING_REPLY' ? ('EN_ROUTE' as const) : c.state, timeline: [tl, ...c.timeline] }
          : c,
      );
      const audit = createAuditEntry({
        simTimeMin: s.simTimeMin,
        actor: 'hospital',
        action: 'PREALERT_ACCEPTED',
        caseId: targetCaseId,
        hospitalId,
        details: `${hospName} accepted pre-alert (responsiveness chip updated; P_ready untouched).`,
      });
      set({
        hospitals: nextHospitals,
        cases: nextCases,
        auditLog: [audit, ...s.auditLog],
        lastUpdatedAt: Date.now(),
        changedKeys: ['responsiveness', hospitalId],
      });
      broadcast({
        title: `${hospName}: Pre-Alert Accepted`,
        detail: 'Responsiveness updated. Readiness score unchanged until resource confirmation.',
        severity: 'success',
      });
    },

    declinePreAlert: (hospitalId, reason, caseId) => {
      if (useConnectionStore.getState().isLiveBackend) {
        void liveCommands.sendHandshake(hospitalId, 'DECLINED', caseId, reason);
        return;
      }
      const s = get();
      const targetCaseId = caseId ?? s.selectedCaseId;
      const nextHospitals = s.hospitals.map((h) =>
        h.id === hospitalId
          ? applyHospitalHandshake({ hospital: h, response: 'declined', declineReason: reason, simTimeMin: s.simTimeMin })
          : h,
      );
      const hospName = nextHospitals.find((h) => h.id === hospitalId)?.shortLabel ?? hospitalId;
      const tl = makeTimeline(
        s.simTimeMin,
        'hospital',
        `${hospName} declined pre-alert`,
        `Reason: ${reason}. Checking Twin-Lock backup.`,
        'critical',
      );
      const nextCases = s.cases.map((c) => (c.id === targetCaseId ? { ...c, timeline: [tl, ...c.timeline] } : c));
      const audit = createAuditEntry({
        simTimeMin: s.simTimeMin,
        actor: 'hospital',
        action: 'PREALERT_DECLINED',
        caseId: targetCaseId,
        hospitalId,
        details: `${hospName} declined pre-alert (${reason}).`,
      });
      set({
        hospitals: nextHospitals,
        cases: nextCases,
        auditLog: [audit, ...s.auditLog],
        lastUpdatedAt: Date.now(),
        changedKeys: ['responsiveness', hospitalId],
      });
      broadcast({ title: `${hospName} Declined`, detail: reason, severity: 'critical' });
    },

    needFiveMinPreAlert: (hospitalId, caseId) => {
      if (useConnectionStore.getState().isLiveBackend) {
        void liveCommands.sendHandshake(hospitalId, 'NEED_5_MIN', caseId);
        return;
      }
      const s = get();
      const targetCaseId = caseId ?? s.selectedCaseId;
      const nextHospitals = s.hospitals.map((h) =>
        h.id === hospitalId ? applyHospitalHandshake({ hospital: h, response: 'need_5_min', simTimeMin: s.simTimeMin }) : h,
      );
      const hospName = nextHospitals.find((h) => h.id === hospitalId)?.shortLabel ?? hospitalId;
      const audit = createAuditEntry({
        simTimeMin: s.simTimeMin,
        actor: 'hospital',
        action: 'PREALERT_NEED_5_MIN',
        caseId: targetCaseId,
        hospitalId,
        details: `${hospName} requested 5 min to verify bed/specialist slot.`,
      });
      set({
        hospitals: nextHospitals,
        auditLog: [audit, ...s.auditLog],
        lastUpdatedAt: Date.now(),
        changedKeys: ['responsiveness', hospitalId],
      });
      broadcast({ title: `${hospName}: Need 5 min`, detail: 'Backup remains on soft-hold standby.', severity: 'warn' });
    },

    triggerSilenceTimeout: (hospitalId, caseId) => {
      if (useConnectionStore.getState().isLiveBackend) {
        void liveCommands.triggerSilenceTimeout(caseId);
        return;
      }
      const s = get();
      const targetCaseId = caseId ?? s.selectedCaseId;
      const nextHospitals = s.hospitals.map((h) =>
        h.id === hospitalId ? applyHospitalHandshake({ hospital: h, response: 'unconfirmed', simTimeMin: s.simTimeMin }) : h,
      );
      const hospName = nextHospitals.find((h) => h.id === hospitalId)?.shortLabel ?? hospitalId;
      const tl = makeTimeline(
        s.simTimeMin,
        'prealert',
        `${hospName} response timed out → Unconfirmed`,
        'Silence is never acceptance. Hospital flagged Unconfirmed; dispatcher alerted while keeping hospital selectable.',
        'warn',
      );
      const nextCases = s.cases.map((c) => (c.id === targetCaseId ? { ...c, timeline: [tl, ...c.timeline] } : c));
      const audit = createAuditEntry({
        simTimeMin: s.simTimeMin,
        actor: 'engine',
        action: 'PREALERT_TIMEOUT_UNCONFIRMED',
        caseId: targetCaseId,
        hospitalId,
        details: `${hospName} timed out -> flagged Unconfirmed (silence is never acceptance).`,
      });
      set({
        hospitals: nextHospitals,
        cases: nextCases,
        auditLog: [audit, ...s.auditLog],
        lastUpdatedAt: Date.now(),
        changedKeys: ['responsiveness', hospitalId],
      });
      broadcast({
        title: `${hospName}: Unconfirmed (Timeout)`,
        detail: 'Silence is never acceptance. Dispatcher alerted.',
        severity: 'warn',
      });
    },

    confirmHospitalResource: (hospitalId, resource, available) => {
      if (useConnectionStore.getState().isLiveBackend) {
        void liveCommands.toggleHospitalResource(hospitalId, resource, available);
        return;
      }
      const s = get();
      const nextHolds = available
        ? s.holds
        : releaseNonOverrideHoldsForHospitalResource(
            s.holds,
            hospitalId,
            resource,
            `${hospitalId}_${resource}_unavailable`,
          );
      const nextHospitals = s.hospitals.map((h) =>
        h.id === hospitalId
          ? applyResourceConfirmation({
              hospital: h,
              resource,
              available,
              simTimeMin: s.simTimeMin,
              reliability: s.assumptions.rHospitalReply,
              tauMinutes: s.assumptions.tauMinutes,
            })
          : h,
      );
      const hospName = nextHospitals.find((h) => h.id === hospitalId)?.shortLabel ?? hospitalId;
      const audit = createAuditEntry({
        simTimeMin: s.simTimeMin,
        actor: 'hospital',
        action: available ? 'RESOURCE_CONFIRMED_READY' : 'RESOURCE_MARKED_UNAVAILABLE',
        hospitalId,
        details: `${hospName} set ${resource} = ${available ? 'READY' : 'UNAVAILABLE'}. Readiness estimate updated.`,
      });
      set({
        hospitals: nextHospitals,
        holds: nextHolds,
        auditLog: [audit, ...s.auditLog],
        lastUpdatedAt: Date.now(),
        changedKeys: ['readiness', 'ranking', 'holds', hospitalId],
      });
      broadcast({
        title: `${hospName}: ${resource} ${available ? 'Confirmed Ready' : 'Unavailable'}`,
        detail: 'Readiness estimate and rankings recalculated live.',
        severity: available ? 'success' : 'critical',
      });
    },

    submitCrewArrivalReport: (hospitalId, resource, ok, caseId) => {
      if (useConnectionStore.getState().isLiveBackend) {
        void liveCommands.submitCrewArrivalReport(hospitalId, resource, ok, caseId);
        return;
      }
      const s = get();
      const targetCaseId = caseId ?? s.selectedCaseId;
      const nextHospitals = s.hospitals.map((h) =>
        h.id === hospitalId
          ? applyCrewArrivalFeedback({
              hospital: h,
              resource,
              wasAvailableAsExpected: ok,
              simTimeMin: s.simTimeMin,
            })
          : h,
      );
      const hospName = nextHospitals.find((h) => h.id === hospitalId)?.shortLabel ?? hospitalId;
      const tl = makeTimeline(
        s.simTimeMin,
        'crew',
        `Crew arrival report at ${hospName}: ${resource} ${ok ? 'OK' : 'FULL / CONTRADICTED'}`,
        ok
          ? 'Hospital reliability confirmed (+1 confirmed count).'
          : 'Contradiction recorded; hospital trust reliability lowered for subsequent ambulances.',
        ok ? 'success' : 'critical',
      );
      const nextCases = s.cases.map((c) =>
        c.id === targetCaseId
          ? {
              ...c,
              state: (ok ? 'CLOSED' : 'ARRIVED') as EmergencyCase['state'],
              timeline: [tl, ...c.timeline],
            }
          : c,
      );
      const nextHolds = releaseHoldsForCase(s.holds, targetCaseId);
      const audit = createAuditEntry({
        simTimeMin: s.simTimeMin,
        actor: 'crew',
        action: ok ? 'CREW_ARRIVAL_CLOSED' : 'CREW_ARRIVAL_FEEDBACK',
        caseId: targetCaseId,
        hospitalId,
        details: `Crew reported ${resource} ${ok ? 'available' : 'full'} at ${hospName}.`,
      });
      set({
        hospitals: nextHospitals,
        cases: nextCases,
        holds: nextHolds,
        auditLog: [audit, ...s.auditLog],
        lastUpdatedAt: Date.now(),
        changedKeys: ['readiness', 'trust', hospitalId],
      });
      broadcast({
        title: `Crew Report Logged (${hospName})`,
        detail: `${resource} marked ${ok ? 'OK' : 'FULL'} — Twin updated for oncoming units.`,
        severity: ok ? 'success' : 'warn',
      });
    },

    overridePrimaryHospital: (caseId, hospitalId, reason = 'Crew/dispatcher clinical override', ambulanceId) => {
      if (useConnectionStore.getState().isLiveBackend) {
        void liveCommands.overridePrimaryHospital(caseId, hospitalId, reason, ambulanceId);
        return;
      }
      const s = get();
      const targetCase = s.cases.find((c) => c.id === caseId);
      if (!targetCase) return;
      const protocol = CAPABILITY_MATRIX[targetCase.condition];
      const hosp = s.hospitals.find((h) => h.id === hospitalId);
      if (!hosp) return;

      const released = releaseHoldsForCase(s.holds, caseId);
      const amb = s.ambulances.find((a) => a.caseId === caseId);
      const holdRes = tryAcquireSoftHold({
        holds: released,
        hospital: hosp,
        caseId,
        ambulanceId: amb?.id ?? 'amb-override',
        resource: protocol.primaryBottleneck,
        simTimeMin: s.simTimeMin,
        durationMin: s.assumptions.softHoldDurationMin,
        override: true,
        overrideReason: reason,
      });

      const tl = makeTimeline(
        s.simTimeMin,
        'routing',
        `Manual Override → ${hosp.shortLabel}`,
        `${reason}. Soft-hold ${holdRes.acquired ? 'acquired' : 'conflict flagged'}.`,
        'warn',
      );
      const nextCases = s.cases.map((c) =>
        c.id === caseId ? { ...c, primaryHospitalId: hospitalId, timeline: [tl, ...c.timeline] } : c,
      );
      const areaPrefix = targetCase.locationName.split(' ')[0].toLowerCase();
      const nextAmbs = s.ambulances.map((a) =>
        a.caseId === caseId ? { ...a, routeKey: `${areaPrefix}->${hospitalId}`, progress: 0.15 } : a,
      );
      const audit = createAuditEntry({
        simTimeMin: s.simTimeMin,
        actor: 'dispatcher',
        action: 'HOSPITAL_OVERRIDE',
        caseId,
        hospitalId,
        details: `Overrode primary destination to ${hosp.shortLabel} (${reason}).`,
      });
      set({
        cases: nextCases,
        ambulances: nextAmbs,
        holds: holdRes.nextHolds,
        selectedHospitalId: hospitalId,
        auditLog: [audit, ...s.auditLog],
        lastUpdatedAt: Date.now(),
        changedKeys: ['primary', 'holds', 'route'],
      });
      broadcast({ title: `Destination Changed → ${hosp.shortLabel}`, detail: reason, severity: 'warn' });
    },

    activateBackupHospital: (caseId) => {
      if (useConnectionStore.getState().isLiveBackend) {
        void liveCommands.activateBackupHospital(caseId);
        return;
      }
      const s = get();
      const c = s.cases.find((item) => item.id === caseId);
      if (!c || !c.backupHospitalId) return;
      get().overridePrimaryHospital(caseId, c.backupHospitalId, 'Twin-Lock failover activated');
    },

    requestGreenCorridor: (caseId) => {
      if (useConnectionStore.getState().isLiveBackend) {
        void liveCommands.requestGreenCorridor(caseId);
        return;
      }
      const s = get();
      const nextCases = s.cases.map((c) => {
        if (c.id !== caseId) return c;
        const nextStatus: EmergencyCase['greenCorridorStatus'] =
          c.greenCorridorStatus === 'none' ? 'requested' : 'acknowledged';
        const tl = makeTimeline(
          s.simTimeMin,
          'routing',
          `Green Corridor ${nextStatus === 'requested' ? 'Requested (SIM)' : 'Acknowledged by Traffic Desk (SIM)'}`,
          'AURA submits advisory corridor requests only; signal control stays with traffic police.',
          'info',
        );
        return { ...c, greenCorridorStatus: nextStatus, timeline: [tl, ...c.timeline] };
      });
      const audit = createAuditEntry({
        simTimeMin: s.simTimeMin,
        actor: 'dispatcher',
        action: 'GREEN_CORRIDOR_REQUEST',
        caseId,
        details: 'Submitted advisory green-corridor request (we request, never control signals).',
      });
      set({
        cases: nextCases,
        auditLog: [audit, ...s.auditLog],
        lastUpdatedAt: Date.now(),
        changedKeys: ['greenCorridor'],
      });
      broadcast({
        title: 'Green Corridor Request Updated (SIM)',
        detail: 'Advisory request logged — AURA never directly controls traffic signals.',
        severity: 'info',
      });
    },

    toggleCrewTunnelMode: (ambulanceId = 'amb-108-01') => {
      if (useConnectionStore.getState().isLiveBackend) {
        const current = get().ambulances.find((a) => a.id === ambulanceId);
        void liveCommands.toggleTunnelMode(ambulanceId, !(current?.offlineMode ?? false));
        return;
      }
      const s = get();
      const nextAmbs = s.ambulances.map((a) => {
        if (a.id !== ambulanceId) return a;
        const nextOffline = !a.offlineMode;
        return {
          ...a,
          offlineMode: nextOffline,
          queuedSyncCount: nextOffline ? a.queuedSyncCount + 3 : 0,
        };
      });
      const target = nextAmbs.find((a) => a.id === ambulanceId);
      const audit = createAuditEntry({
        simTimeMin: s.simTimeMin,
        actor: 'crew',
        action: target?.offlineMode ? 'CREW_TUNNEL_OFFLINE' : 'CREW_ONLINE_SYNCED',
        details: target?.offlineMode
          ? `${target.callsign} entered tunnel offline cache mode (queued updates).`
          : `${target?.callsign} reconnected and flushed offline queue.`,
      });
      set({
        ambulances: nextAmbs,
        auditLog: [audit, ...s.auditLog],
        lastUpdatedAt: Date.now(),
        changedKeys: ['offline', ambulanceId],
      });
    },

    syncOfflineQueue: (ambulanceId = 'amb-108-01') => {
      if (useConnectionStore.getState().isLiveBackend) {
        void liveCommands.syncOfflineOutbox(ambulanceId);
        return;
      }
      const s = get();
      const nextAmbs = s.ambulances.map((a) =>
        a.id === ambulanceId ? { ...a, offlineMode: false, queuedSyncCount: 0 } : a,
      );
      const audit = createAuditEntry({
        simTimeMin: s.simTimeMin,
        actor: 'crew',
        action: 'CREW_QUEUE_SYNCED',
        details: `Synced queued updates for ${ambulanceId}.`,
      });
      set({ ambulances: nextAmbs, auditLog: [audit, ...s.auditLog], lastUpdatedAt: Date.now() });
    },

    advanceDisclosureTier: (caseId, tier) => {
      if (useConnectionStore.getState().isLiveBackend) {
        void liveCommands.advanceDisclosureTier(caseId, tier);
        return;
      }
      const s = get();
      const nextCases = s.cases.map((c) => {
        if (c.id !== caseId) return c;
        const tl = makeTimeline(
          s.simTimeMin,
          'privacy',
          `Privacy Tier ${tier} unlocked`,
          tier === 1
            ? 'Condition + age band shared (~15 min).'
            : tier === 2
              ? 'Playbook vitals unlocked (~5 min).'
              : 'Handover bay token unlocked at door.',
          'info',
        );
        return { ...c, disclosureTier: tier, timeline: [tl, ...c.timeline] };
      });
      const audit = createAuditEntry({
        simTimeMin: s.simTimeMin,
        actor: 'engine',
        action: `PRIVACY_TIER_${tier}_UNLOCKED`,
        caseId,
        details: `Progressive disclosure unlocked Tier ${tier} (no patient name or phone).`,
      });
      set({
        cases: nextCases,
        auditLog: [audit, ...s.auditLog],
        lastUpdatedAt: Date.now(),
        changedKeys: ['privacy', caseId],
      });
    },

    createEmergencyCall: ({ condition, locationName, lat, lng, severity }) => {
      if (useConnectionStore.getState().isLiveBackend) {
        void liveCommands.createEmergencyCall({ condition, locationName, lat, lng, severity });
        return get().selectedCaseId;
      }
      const s = get();
      const id = `case-${Date.now().toString(36)}`;
      const tokenId = `trk-${Math.random().toString(36).slice(2, 6)}`;
      const ui = useUiStore.getState();

      const tempCase: EmergencyCase = {
        id,
        tokenId,
        condition,
        ageBand: '45–54 yrs',
        severity,
        locationName,
        lat,
        lng,
        state: 'RANKED',
        primaryHospitalId: null,
        backupHospitalId: null,
        baselineNearestHospitalId: null,
        pnrJunctionName: 'Nearest Arterial Flyover',
        pnrTimeRemainingMin: 7,
        pnrMarginMin: 4,
        pnrTriggered: false,
        disclosureTier: 1,
        autoExpiryHours: 24,
        greenCorridorStatus: 'none',
        playbook: { ...CAPABILITY_MATRIX[condition].defaultPlaybook },
        timeline: [],
        createdAtMin: s.simTimeMin,
        isGoldenScenario: false,
      };

      const snap = computeCaseSnapshot(
        {
          hospitals: s.hospitals,
          floodSpots: s.floodSpots,
          cases: s.cases,
          holds: s.holds,
          simTimeMin: s.simTimeMin,
          hourOfDay: s.hourOfDay,
          assumptions: s.assumptions,
          weatherMode: ui.weatherMode,
          rainfallMmHr: ui.rainfallMmHr,
        },
        tempCase,
      );

      const primaryId = snap.twinLock.primary?.hospital.id ?? 'hosp-b';
      const backupId = snap.twinLock.backup?.hospital.id ?? 'hosp-c';
      const nearestId = snap.ranked.find((r) => r.distanceRank === 1)?.hospital.id ?? primaryId;

      const protocol = CAPABILITY_MATRIX[condition];
      let nextHolds = s.holds;
      const primaryHosp = s.hospitals.find((h) => h.id === primaryId);
      const idleAmb = s.ambulances.find((a) => a.status === 'idle') ?? s.ambulances[0];

      if (primaryHosp) {
        const res = tryAcquireSoftHold({
          holds: nextHolds,
          hospital: primaryHosp,
          caseId: id,
          ambulanceId: idleAmb.id,
          resource: protocol.primaryBottleneck,
          simTimeMin: s.simTimeMin,
          durationMin: s.assumptions.softHoldDurationMin,
        });
        nextHolds = res.nextHolds;
      }

      const tl = makeTimeline(
        s.simTimeMin,
        'case',
        `New ${protocol.label} call · ${locationName}`,
        `Matched ${primaryHosp?.shortLabel ?? primaryId} (E[T] ${snap.twinLock.primary?.expectedTimeMin ?? '--'}m), backup ${backupId}.`,
        severity === 'critical' ? 'critical' : 'warn',
      );

      const finalizedCase: EmergencyCase = {
        ...tempCase,
        primaryHospitalId: primaryId,
        backupHospitalId: backupId,
        baselineNearestHospitalId: nearestId,
        pnrMarginMin: snap.twinLock.marginToNextBestMin,
        pnrTriggered: snap.twinLock.pnrPromptActive,
        timeline: [tl],
      };

      const nextAmbs = s.ambulances.map((a) =>
        a.id === idleAmb.id
          ? {
              ...a,
              status: 'en_route' as const,
              caseId: id,
              routeKey: `${locationName.split(' ')[0].toLowerCase()}->${primaryId}`,
              progress: 0.05,
              lat,
              lng,
            }
          : a,
      );

      const audit = createAuditEntry({
        simTimeMin: s.simTimeMin,
        actor: 'dispatcher',
        action: 'CASE_CREATED_AND_DISPATCHED',
        caseId: id,
        hospitalId: primaryId,
        details: `Created ${condition} call at ${locationName} -> assigned ${primaryId} (backup ${backupId}).`,
      });

      set({
        cases: [finalizedCase, ...s.cases],
        ambulances: nextAmbs,
        holds: nextHolds,
        selectedCaseId: id,
        selectedHospitalId: primaryId,
        auditLog: [audit, ...s.auditLog],
        lastUpdatedAt: Date.now(),
        changedKeys: ['cases', 'ranking', 'holds'],
      });

      broadcast({
        title: `New ${protocol.emoji} ${protocol.label} Dispatched`,
        detail: `${locationName} → ${primaryHosp?.shortLabel ?? primaryId}`,
        severity: 'critical',
      });
      return id;
    },

    stepAmbulances: (deltaSeconds) => {
      const s = get();
      const ui = useUiStore.getState();
      const weatherPenalty = ui.weatherMode === 'floodAlert' ? 0.65 : ui.weatherMode === 'heavyRain' ? 0.8 : 1.0;
      const step = Math.max(0.0005, (deltaSeconds / 180) * weatherPenalty * s.assumptions.ambulanceSpeedFactor);

      set({
        ambulances: s.ambulances.map((a) => {
          if (a.status !== 'en_route') return a;
          const nextProg = a.progress + step;
          return {
            ...a,
            progress: nextProg >= 0.98 ? 0.08 : nextProg,
            speedKmh: Math.round(24 * weatherPenalty * s.assumptions.ambulanceSpeedFactor),
          };
        }),
      });
    },

    triggerChaos: (eventId) => {
      if (useConnectionStore.getState().isLiveBackend) {
        void liveCommands.triggerChaos(eventId);
        return;
      }
      const s = get();
      const ui = useUiStore.getState();

      if (eventId === 'hindmata_flooded') {
        ui.setRainfallMmHr(86); // Sets weatherMode = 'floodAlert'
        const nextFloods = s.floodSpots.map((f) =>
          f.id === 'flood-hindmata' ? { ...f, flooded: true } : f,
        );
        const demoCase = s.cases.find((c) => c.id === 'case-demo-01');
        const snap = demoCase
          ? computeCaseSnapshot(
              {
                hospitals: s.hospitals,
                floodSpots: nextFloods,
                cases: s.cases,
                holds: s.holds,
                simTimeMin: s.simTimeMin,
                hourOfDay: s.hourOfDay,
                assumptions: s.assumptions,
                weatherMode: 'floodAlert',
                rainfallMmHr: 86,
              },
              demoCase,
            )
          : null;

        const tl = makeTimeline(
          s.simTimeMin,
          'chaos',
          'Hindmata Flooded — Route & Margin Updated',
          `Hospital B ETA widened to 29–40m (E[T] 49.2m). Margin shrank to ${snap?.twinLock.marginToNextBestMin ?? 1.6}m -> Point-of-No-Return prompt active for Hospital C.`,
          'critical',
        );
        const nextCases = s.cases.map((c) =>
          c.id === 'case-demo-01'
            ? {
                ...c,
                pnrTriggered: true,
                pnrMarginMin: snap?.twinLock.marginToNextBestMin ?? 1.6,
                pnrTimeRemainingMin: 3,
                timeline: [tl, ...c.timeline],
              }
            : c,
        );
        const audit = createAuditEntry({
          simTimeMin: s.simTimeMin,
          actor: 'chaos',
          action: 'CHAOS_HINDMATA_FLOODED',
          caseId: 'case-demo-01',
          details: 'Hindmata Junction flooded -> Hospital B E[T]=49.2m, margin=1.6m, PNR prompt activated.',
        });

        set({
          floodSpots: nextFloods,
          cases: nextCases,
          auditLog: [audit, ...s.auditLog],
          lastUpdatedAt: Date.now(),
          changedKeys: ['flood', 'eta', 'ranking', 'pnr', 'hosp-b'],
        });
        broadcast({
          title: '🌊 Hindmata Junction Flooded (SIM)',
          detail: 'Hospital B ETA now 29–40m; margin 1.6m. Confirm B within 3 min or divert at Dadar TT.',
          severity: 'critical',
        });
        return;
      }

      if (eventId === 'heavy_rain') {
        ui.setRainfallMmHr(62);
        const nextFloods = s.floodSpots.map((f) =>
          f.id === 'flood-sion' || f.id === 'flood-milan' ? { ...f, flooded: true } : f,
        );
        const audit = createAuditEntry({
          simTimeMin: s.simTimeMin,
          actor: 'chaos',
          action: 'CHAOS_HEAVY_RAIN',
          details: 'Heavy monsoon rain (62 mm/h) activated across Mumbai corridors.',
        });
        set({
          floodSpots: nextFloods,
          auditLog: [audit, ...s.auditLog],
          lastUpdatedAt: Date.now(),
          changedKeys: ['weather', 'eta', 'ranking'],
        });
        broadcast({
          title: '🌧️ Heavy Monsoon Activated (SIM)',
          detail: 'Traffic speed reduced and waterlogging penalties applied.',
          severity: 'warn',
        });
        return;
      }

      if (eventId === 'hospital_a_icu_full') {
        const nextHolds = releaseNonOverrideHoldsForHospitalResource(
          s.holds,
          'hosp-a',
          'ICU',
          'hosp-a_ICU_unavailable',
        );
        const nextHospitals = s.hospitals.map((h) =>
          h.id === 'hosp-a'
            ? applyResourceConfirmation({
                hospital: { ...h, confirmedUse: { ...h.confirmedUse, ICU: h.capacity.ICU ?? 4 } },
                resource: 'ICU',
                available: false,
                simTimeMin: s.simTimeMin,
              })
            : h,
        );
        const audit = createAuditEntry({
          simTimeMin: s.simTimeMin,
          actor: 'chaos',
          action: 'CHAOS_HOSP_A_ICU_FULL',
          hospitalId: 'hosp-a',
          details: 'Hospital A ICU confirmed full (0 beds remaining).',
        });
        set({
          hospitals: nextHospitals,
          holds: nextHolds,
          auditLog: [audit, ...s.auditLog],
          lastUpdatedAt: Date.now(),
          changedKeys: ['readiness', 'ranking', 'holds', 'hosp-a'],
        });
        broadcast({ title: '🏥 Hospital A ICU Full', detail: 'Readiness & rankings updated.', severity: 'warn' });
        return;
      }

      if (eventId === 'hospital_b_cath_unavailable') {
        const nextHospitals = s.hospitals.map((h) =>
          h.id === 'hosp-b'
            ? applyResourceConfirmation({
                hospital: h,
                resource: 'cathLab',
                available: false,
                simTimeMin: s.simTimeMin,
                reliability: 0.95,
              })
            : h,
        );
        const demoCase = s.cases.find((c) => c.id === 'case-demo-01');
        let nextHolds = releaseNonOverrideHoldsForHospitalResource(
          releaseHoldsForCase(s.holds, 'case-demo-01'),
          'hosp-b',
          'cathLab',
          'hosp-b_cathLab_unavailable',
        );
        let switchedTo = 'hosp-c';
        let backupWarningText: string | null = null;

        if (demoCase) {
          const snap = computeCaseSnapshot(
            {
              hospitals: nextHospitals,
              floodSpots: s.floodSpots,
              cases: s.cases,
              holds: nextHolds,
              simTimeMin: s.simTimeMin,
              hourOfDay: s.hourOfDay,
              assumptions: s.assumptions,
              weatherMode: ui.weatherMode,
              rainfallMmHr: ui.rainfallMmHr,
            },
            { ...demoCase, primaryHospitalId: null },
          );
          const preAlertedBackup = demoCase.backupHospitalId
            ? snap.ranked.find((r) => r.hospital.id === demoCase.backupHospitalId && r.evaluation.eligible)
            : null;
          switchedTo =
            (preAlertedBackup && preAlertedBackup.evaluation.bottleneckConfirmed
              ? preAlertedBackup.hospital.id
              : snap.twinLock.primary?.hospital.id) ?? 'hosp-c';
          backupWarningText =
            preAlertedBackup && !preAlertedBackup.evaluation.bottleneckConfirmed
              ? `Unconfirmed backup: ${preAlertedBackup.hospital.shortLabel} lacked fresh confirmation.`
              : snap.twinLock.backupWarning;
          const targetHosp = nextHospitals.find((h) => h.id === switchedTo);
          if (targetHosp) {
            const res = tryAcquireSoftHold({
              holds: nextHolds,
              hospital: targetHosp,
              caseId: 'case-demo-01',
              ambulanceId: 'amb-108-01',
              resource: 'cathLab',
              simTimeMin: s.simTimeMin,
            });
            nextHolds = res.nextHolds;
          }
        }

        const switchedHosp = nextHospitals.find((h) => h.id === switchedTo);
        const tl = makeTimeline(
          s.simTimeMin,
          'chaos',
          `Hospital B Cath Lab Unavailable → Diverted to ${switchedHosp?.shortLabel ?? switchedTo}`,
          `Twin-Lock executed immediate failover using ${switchedHosp?.shortLabel ?? switchedTo}'s confirmed cath lab and dispatched revised pre-alert.${backupWarningText ? ` Note: ${backupWarningText}` : ''}`,
          'critical',
        );

        const nextCases = s.cases.map((c) =>
          c.id === 'case-demo-01'
            ? {
                ...c,
                primaryHospitalId: switchedTo,
                backupHospitalId: null,
                pnrTriggered: false,
                timeline: [tl, ...c.timeline],
              }
            : c,
        );
        const nextAmbs = s.ambulances.map((a) =>
          a.caseId === 'case-demo-01' ? { ...a, routeKey: `ghatkopar->${switchedTo}`, progress: 0.2 } : a,
        );
        const audit = createAuditEntry({
          simTimeMin: s.simTimeMin,
          actor: 'chaos',
          action: 'TWINLOCK_FAILOVER_TO_BACKUP',
          caseId: 'case-demo-01',
          hospitalId: switchedTo,
          details: `Hospital B cathLab unavailable -> switched demo-01 to confirmed backup ${switchedTo} and sent revised pre-alert.`,
        });

        set({
          hospitals: nextHospitals,
          cases: nextCases,
          ambulances: nextAmbs,
          holds: nextHolds,
          selectedHospitalId: switchedTo,
          auditLog: [audit, ...s.auditLog],
          lastUpdatedAt: Date.now(),
          changedKeys: ['primary', 'ranking', 'holds', 'route', 'hosp-b', switchedTo],
        });
        broadcast({
          title: `🫀 Hospital B Cath Lab Unavailable → Diverted to ${switchedHosp?.shortLabel ?? switchedTo}`,
          detail: 'Revised pre-alert sent via confirmed backup.',
          severity: 'critical',
        });
        return;
      }

      if (eventId === 'specialist_leaves') {
        const nextHospitals = s.hospitals.map((h) =>
          h.id === 'hosp-a'
            ? {
                ...h,
                capabilities: { ...h.capabilities, cardiologist: false, neurologist: false },
              }
            : h,
        );
        const audit = createAuditEntry({
          simTimeMin: s.simTimeMin,
          actor: 'chaos',
          action: 'CHAOS_SPECIALIST_LEFT',
          hospitalId: 'hosp-a',
          details: 'Cardiologist/neurologist shift ended at Hospital A.',
        });
        set({
          hospitals: nextHospitals,
          auditLog: [audit, ...s.auditLog],
          lastUpdatedAt: Date.now(),
          changedKeys: ['eligibility', 'ranking', 'hosp-a'],
        });
        broadcast({
          title: '👨‍⚕️ Specialist Shift Gap at Hospital A',
          detail: 'Hospital A ineligible for specialist-required cases.',
          severity: 'warn',
        });
        return;
      }

      if (eventId === 'signal_lost') {
        get().toggleCrewTunnelMode('amb-108-01');
        broadcast({
          title: '📴 Signal Lost (Tunnel Segment)',
          detail: 'Crew app switched to cached route & queued status updates.',
          severity: 'warn',
        });
        return;
      }

      if (eventId === 'second_emergency') {
        // Second cardiac emergency tries to acquire Hospital B cathLab -> Soft-Hold detects slot conflict!
        const hospB = s.hospitals.find((h) => h.id === 'hosp-b');
        const hospC = s.hospitals.find((h) => h.id === 'hosp-c');
        const newCaseId = 'case-cardiac-second';
        const ambId = 'amb-108-05';

        let nextHolds = s.holds;
        let conflictDetected = false;
        if (hospB) {
          const conflictAttempt = tryAcquireSoftHold({
            holds: nextHolds,
            hospital: hospB,
            caseId: newCaseId,
            ambulanceId: ambId,
            resource: 'cathLab',
            simTimeMin: s.simTimeMin,
            durationMin: s.assumptions.softHoldDurationMin,
          });
          nextHolds = conflictAttempt.nextHolds;
          conflictDetected = conflictAttempt.conflict;
        }
        if (hospC) {
          const fallbackHold = tryAcquireSoftHold({
            holds: nextHolds,
            hospital: hospC,
            caseId: newCaseId,
            ambulanceId: ambId,
            resource: 'cathLab',
            simTimeMin: s.simTimeMin,
            durationMin: s.assumptions.softHoldDurationMin,
          });
          nextHolds = fallbackHold.nextHolds;
        }

        const newCase: EmergencyCase = {
          id: newCaseId,
          tokenId: 'trk-04',
          condition: 'cardiac',
          ageBand: '60–69 yrs',
          severity: 'critical',
          locationName: 'Kurla / Sion East',
          lat: 19.064,
          lng: 72.878,
          state: 'ALERTED',
          primaryHospitalId: conflictDetected ? 'hosp-c' : 'hosp-b',
          backupHospitalId: 'hosp-lilavati',
          baselineNearestHospitalId: 'hosp-b',
          pnrJunctionName: 'Sion Flyover',
          pnrTimeRemainingMin: 6,
          pnrMarginMin: 4.5,
          pnrTriggered: false,
          disclosureTier: 1,
          autoExpiryHours: 24,
          greenCorridorStatus: 'none',
          playbook: { ...CAPABILITY_MATRIX.cardiac.defaultPlaybook },
          timeline: [
            makeTimeline(
              s.simTimeMin,
              'hold',
              conflictDetected
                ? 'Soft-Hold Conflict on Hospital B Cath Lab → Split to Hospital C'
                : 'Second cardiac case assigned',
              'Hospital B cathLab slot already held by demo-01. Soft-Hold Mesh prevented double-booking and routed second unit to Hospital C.',
              'warn',
            ),
          ],
          createdAtMin: s.simTimeMin,
          isGoldenScenario: false,
        };

        const nextAmbs = s.ambulances.map((a) =>
          a.id === ambId
            ? { ...a, status: 'en_route' as const, caseId: newCaseId, routeKey: 'ghatkopar->hosp-c', progress: 0.12 }
            : a,
        );
        const audit = createAuditEntry({
          simTimeMin: s.simTimeMin,
          actor: 'engine',
          action: 'SOFT_HOLD_CONFLICT_DETECTED',
          caseId: newCaseId,
          hospitalId: 'hosp-b',
          details: 'Blocked double-hold on Hospital B cathLab; routed second cardiac ambulance to Hospital C.',
        });

        set({
          cases: [newCase, ...s.cases.filter((c) => c.id !== newCaseId)],
          ambulances: nextAmbs,
          holds: nextHolds,
          auditLog: [audit, ...s.auditLog],
          lastUpdatedAt: Date.now(),
          changedKeys: ['holds', 'cases', 'ranking'],
        });
        broadcast({
          title: '🚨 Soft-Hold Conflict Blocked Double-Booking',
          detail: 'Hospital B cath lab held by demo-01; second ambulance routed to Hospital C.',
          severity: 'warn',
        });
      }
    },

    resetScenario: () => {
      if (useConnectionStore.getState().isLiveBackend) {
        void liveCommands.resetScenario();
        return;
      }
      const fresh = createInitialSimState();
      useUiStore.getState().setWeatherMode('overcast');
      set({
        ...fresh,
        selectedCaseId: 'case-demo-01',
        selectedHospitalId: 'hosp-b',
        lastUpdatedAt: Date.now(),
        changedKeys: ['reset'],
        toasts: [],
      });
      broadcast({ title: 'Demo Scenario Reset', detail: 'Restored Ghatkopar 6 pm cardiac baseline.', severity: 'info' });
    },

    hydrateFromSync: (snapshot, options) => {
      set((s) => {
        const preserve = options?.preserveSelection ?? false;
        const nextCases = snapshot.cases ?? s.cases;
        const nextHospitals = snapshot.hospitals ?? s.hospitals;
        const hasCurrentCase = nextCases.some((c) => c.id === s.selectedCaseId);
        const hasCurrentHosp = nextHospitals.some((h) => h.id === s.selectedHospitalId);
        return {
          ...s,
          ...snapshot,
          selectedCaseId:
            preserve && hasCurrentCase
              ? s.selectedCaseId
              : (snapshot.selectedCaseId ?? s.selectedCaseId),
          selectedHospitalId:
            preserve && hasCurrentHosp
              ? s.selectedHospitalId
              : (snapshot.selectedHospitalId ?? s.selectedHospitalId),
        };
      });
    },
  };
});

// Wire cross-tab BroadcastChannel listener once at module load (sim mode only)
simBus.subscribe((ev) => {
  if (useConnectionStore.getState().isLiveBackend) return;
  if (ev.type === 'STATE_SYNC' && ev.payload && typeof ev.payload === 'object') {
    useSimStore.getState().hydrateFromSync(ev.payload as Partial<SyncableState>);
  }
});
