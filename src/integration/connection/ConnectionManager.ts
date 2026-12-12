import { INTEGRATION_CONFIG } from '../config';
import { auraClient } from '../api/client';
import { ensureRoleSession, inferRoleFromPath } from '../auth/session';
import type { BackendRole, EventEnvelope } from '../guards/schemas';
import { safeLogWarn } from '../guards/scrubber';
import { WebSocketBus } from '../wsBus';
import { useConnectionStore } from './connectionStore';
import { useSimStore } from '../../engine/store';
import { toUiWeatherMode } from '../mappers';
import { useUiStore } from '../../design/themes';
import { applyBackendEnvelope } from '../store/eventReducer';
import { useLiveReadStore } from '../store/liveReadStore';

class AuraConnectionManager {
  private wsBus: WebSocketBus | null = null;
  private wsUnsub: (() => void) | null = null;
  private fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  private started = false;
  private activeRole: BackendRole = 'dispatcher';
  private envelopeHandlers = new Set<(env: EventEnvelope) => void>();

  start(initialPathname = '/'): void {
    if (this.started) return;
    this.started = true;
    this.activeRole = inferRoleFromPath(initialPathname);
    this.subscribeEnvelopes(applyBackendEnvelope);

    const mode = INTEGRATION_CONFIG.backendMode;
    useConnectionStore.getState().setMeta({ configuredMode: mode });

    if (typeof window !== 'undefined') {
      window.addEventListener('offline', this.handleOffline);
      window.addEventListener('online', this.handleOnline);
    }

    if (mode === 'sim') {
      this.enterFallbackSim(false);
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.handleOffline();
      return;
    }

    void this.attemptLiveConnection(false);
  }

  subscribeEnvelopes(fn: (env: EventEnvelope) => void): () => void {
    this.envelopeHandlers.add(fn);
    return () => {
      this.envelopeHandlers.delete(fn);
    };
  }

  updateRouteRole(pathname: string): void {
    const nextRole = inferRoleFromPath(pathname);
    if (nextRole !== this.activeRole) {
      this.activeRole = nextRole;
      if (nextRole !== 'family' && useConnectionStore.getState().isLiveBackend) {
        void ensureRoleSession(nextRole);
      }
      this.wsBus?.setRole(nextRole);
    }
  }

  private handleOffline = (): void => {
    const store = useConnectionStore.getState();
    this.clearFallbackTimer();
    this.closeWs();
    store.setMeta({
      state: 'OFFLINE',
      isLiveBackend: false,
      canManualReconnect: false,
      errorNote: 'Browser offline',
    });
  };

  private handleOnline = (): void => {
    const store = useConnectionStore.getState();
    if (store.state === 'OFFLINE') {
      if (store.configuredMode === 'sim') {
        this.enterFallbackSim(false);
      } else {
        store.setMeta({
          state: 'FALLBACK_SIM',
          isLiveBackend: false,
          canManualReconnect: true,
        });
      }
    }
  };

  public async attemptLiveConnection(manual = false): Promise<boolean> {
    const store = useConnectionStore.getState();
    this.clearFallbackTimer();
    store.setMeta({ state: 'CONNECTING', errorNote: null });

    try {
      const t0 = performance.now();
      const ready = await auraClient.getReady();
      const rtt = Math.max(1, Math.round(performance.now() - t0));

      if (!ready.ready) {
        throw new Error('Backend reported ready=false');
      }

      if (this.activeRole !== 'family') {
        await ensureRoleSession(this.activeRole);
      }

      const simSnap = await auraClient.getSimState();
      const syncPayload = simSnap.syncable_state?.payload as Record<string, unknown> | undefined;
      if (syncPayload) {
        useSimStore.getState().hydrateFromSync(syncPayload, { preserveSelection: manual });
      }
      if (simSnap.weather_mode) {
        useUiStore.getState().setWeatherMode(toUiWeatherMode(simSnap.weather_mode));
      }

      const selCaseId = useSimStore.getState().selectedCaseId;
      if (selCaseId) {
        await useLiveReadStore.getState().fetchCaseEvaluation(selCaseId);
      }

      this.openWs(simSnap.events_count);

      store.setMeta({
        state: ready.degraded ? 'DEGRADED' : 'LIVE',
        isLiveBackend: true,
        degradationRung: ready.degradation_rung,
        backendVersion: 'AURA-API',
        seed: simSnap.seed,
        chainTip: simSnap.chain_tip,
        lastSeq: simSnap.events_count,
        latencyMs: rtt,
        lastHeartbeatAt: Date.now(),
        lastEventAt: Date.now(),
        canManualReconnect: false,
        errorNote: null,
      });

      // Hydrate audit chain check silently on operator/judge routes (never fetch role tokens on /track/*)
      if (this.activeRole !== 'family') {
        void auraClient
          .verifyAuditChain()
          .then((v) => {
            useConnectionStore.getState().setMeta({
              chainVerified: v.ok,
              chainCheckedCount: v.checked,
              chainTip: v.chain_tip,
            });
          })
          .catch(() => {});
      }

      if (manual) {
        this.pushLocalToast(
          'Connected to AURA Backend',
          `Live engine active (seed ${simSnap.seed}, seq ${simSnap.events_count}).`,
          'success',
        );
      }
      return true;
    } catch (err) {
      safeLogWarn('Live backend check failed', err);
      if (store.configuredMode === 'live' && !manual) {
        this.closeWs();
        store.setMeta({
          state: 'UNREACHABLE_BLOCKED',
          isLiveBackend: false,
          canManualReconnect: true,
          errorNote: err instanceof Error ? err.message : 'Backend unreachable',
        });
      } else {
        this.enterFallbackSim(manual || store.isLiveBackend);
      }
      return false;
    }
  }

  public continueInLocalSimulation(): void {
    this.enterFallbackSim(true);
  }

  public async manualReconnect(): Promise<boolean> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.handleOffline();
      return false;
    }
    return this.attemptLiveConnection(true);
  }

  private openWs(initialSeq: number): void {
    this.closeWs();
    const bus = new WebSocketBus({
      role: this.activeRole,
      initialSeq,
      onConnectionOpen: () => {
        const s = useConnectionStore.getState();
        this.clearFallbackTimer();
        if (s.state === 'RECONNECTING') {
          void auraClient
            .getReady()
            .then((r) => {
              useConnectionStore.getState().setMeta({
                state: r.degraded ? 'DEGRADED' : 'LIVE',
                isLiveBackend: true,
                degradationRung: r.degradation_rung,
                canManualReconnect: false,
              });
            })
            .catch(() => {
              useConnectionStore.getState().setMeta({
                state: 'LIVE',
                isLiveBackend: true,
                canManualReconnect: false,
              });
            });
        }
      },
      onConnectionLost: () => {
        const s = useConnectionStore.getState();
        if (!s.isLiveBackend && s.state !== 'RECONNECTING') return;
        s.setMeta({ state: 'RECONNECTING' });
        this.startBoundedFallbackTimer();
      },
      onResyncRequired: async () => {
        try {
          const snap = await auraClient.getSimState();
          const payload = snap.syncable_state?.payload as Record<string, unknown> | undefined;
          if (payload) {
            useSimStore.getState().hydrateFromSync(payload, { preserveSelection: true });
          }
          bus.setLastSeq(snap.events_count);
          useConnectionStore.getState().setMeta({
            seed: snap.seed,
            chainTip: snap.chain_tip,
            lastSeq: snap.events_count,
          });
        } catch (err) {
          safeLogWarn('Resync failed cleanly', err);
        }
      },
      onEnvelope: (env) => {
        for (const fn of this.envelopeHandlers) {
          fn(env);
        }
      },
    });

    this.wsUnsub = bus.subscribe((ev) => {
      if (ev.type === 'STATE_SYNC' && ev.payload && typeof ev.payload === 'object') {
        useSimStore.getState().hydrateFromSync(ev.payload as Record<string, unknown>, { preserveSelection: true });
      }
    });
    this.wsBus = bus;
    bus.start();
  }

  private startBoundedFallbackTimer(): void {
    if (this.fallbackTimer) return;
    this.fallbackTimer = setTimeout(() => {
      this.fallbackTimer = null;
      const s = useConnectionStore.getState();
      if (s.state === 'RECONNECTING') {
        if (s.configuredMode === 'live') {
          this.closeWs();
          s.setMeta({
            state: 'UNREACHABLE_BLOCKED',
            isLiveBackend: false,
            canManualReconnect: true,
          });
        } else {
          this.enterFallbackSim(true);
        }
      }
    }, INTEGRATION_CONFIG.demoFallbackWindowMs);
  }

  private enterFallbackSim(notifyUser: boolean): void {
    this.clearFallbackTimer();
    this.closeWs();
    const prevSeed = useConnectionStore.getState().seed;
    if (prevSeed !== null) {
      useSimStore.getState().updateAssumptions({ seed: prevSeed });
    }
    useConnectionStore.getState().setMeta({
      state: typeof navigator !== 'undefined' && navigator.onLine === false ? 'OFFLINE' : 'FALLBACK_SIM',
      isLiveBackend: false,
      canManualReconnect: INTEGRATION_CONFIG.backendMode !== 'sim',
    });
    if (notifyUser) {
      this.pushLocalToast(
        'Switched to local simulation',
        'Backend unavailable; continuing seamlessly on in-browser SimBus.',
        'warn',
      );
    }
  }

  private pushLocalToast(
    title: string,
    detail: string,
    severity: 'info' | 'success' | 'warn' | 'critical',
  ): void {
    const st = useSimStore.getState();
    const toast = {
      id: `toast-conn-${Date.now()}`,
      title,
      detail,
      severity,
      createdAt: Date.now(),
    };
    useSimStore.setState({ toasts: [toast, ...st.toasts].slice(0, 4) });
  }

  private clearFallbackTimer(): void {
    if (this.fallbackTimer) {
      clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
  }

  private closeWs(): void {
    if (this.wsUnsub) {
      this.wsUnsub();
      this.wsUnsub = null;
    }
    if (this.wsBus) {
      this.wsBus.close();
      this.wsBus = null;
    }
  }
}

export const connectionManager = new AuraConnectionManager();
