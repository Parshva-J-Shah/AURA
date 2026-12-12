import type { BusEvent, EventBus } from '../engine/eventBus';
import { INTEGRATION_CONFIG, resolveHttpBase, resolveWsEndpoint } from './config';
import { getCachedRoleToken } from './auth/session';
import {
  EventEnvelopeSchema,
  FrontendBusEventSchema,
  isKnownEventType,
  safeValidate,
  type BackendRole,
  type EventEnvelope,
} from './guards/schemas';
import { safeLogWarn } from './guards/scrubber';
import { useConnectionStore } from './connection/connectionStore';

const CRITICAL_EVENT_TYPES = new Set([
  'handshake.replied',
  'handshake.unconfirmed',
  'resource.confirmed',
  'resource.contradicted',
  'hold.placed',
  'hold.conflict',
  'case.diverted',
  'case.overridden',
  'case.alerted',
  'chaos.triggered',
  'ranking.changed',
  'weather.changed',
  'flood.zone_activated',
  'disclosure.unlocked',
  'sim.reset',
]);

export interface WebSocketBusOptions {
  url?: string;
  role?: BackendRole;
  initialSeq?: number;
  onResyncRequired?: (resyncUrl: string) => Promise<void>;
  onEnvelope?: (envelope: EventEnvelope) => void;
  onConnectionLost?: () => void;
  onConnectionOpen?: () => void;
}

/**
 * Full WebSocket EventBus adapter matching the frozen `EventBus` interface,
 * with `seq` ordering/dedupe, heartbeat supervision, resync recovery, and rAF batching.
 */
export class WebSocketBus implements EventBus {
  private readonly baseUrl: string;
  private role: BackendRole;
  private ws: WebSocket | null = null;
  private lastSeq: number;
  private closed = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatWatchTimer: ReturnType<typeof setInterval> | null = null;
  private oooFlushTimer: ReturnType<typeof setTimeout> | null = null;
  private lastPingSentAt = 0;
  private pendingRafId: number | null = null;
  private rafQueue: BusEvent[] = [];
  private readonly oooBuffer = new Map<number, { busEvent: BusEvent; env?: EventEnvelope }>();
  private readonly listeners = new Set<(event: BusEvent) => void>();
  private readonly opts: WebSocketBusOptions;

  constructor(opts: WebSocketBusOptions = {}) {
    this.baseUrl = opts.url ?? resolveWsEndpoint();
    this.role = opts.role ?? 'dispatcher';
    this.lastSeq = opts.initialSeq ?? 0;
    this.opts = opts;
  }

  getMode(): 'sim' | 'websocket' {
    return 'websocket';
  }

  setRole(role: BackendRole): void {
    if (this.role !== role) {
      this.role = role;
      if (this.ws && !this.closed) {
        this.reconnectSoon(true);
      }
    }
  }

  setLastSeq(seq: number): void {
    this.lastSeq = Math.max(this.lastSeq, seq);
    useConnectionStore.getState().setMeta({ lastSeq: this.lastSeq });
  }

  start(): void {
    if (this.closed) return;
    this.connect();
    this.startHeartbeatMonitor();
  }

  private buildWsUrl(): string {
    const sep = this.baseUrl.includes('?') ? '&' : '?';
    const token = this.role !== 'family' ? getCachedRoleToken(this.role) : null;
    const tokenPart = token ? `&token=${encodeURIComponent(token)}` : '';
    return `${this.baseUrl}${sep}role=${encodeURIComponent(this.role)}&format=bus&since_seq=${this.lastSeq}${tokenPart}`;
  }

  private startHeartbeatMonitor(): void {
    if (this.heartbeatWatchTimer) clearInterval(this.heartbeatWatchTimer);
    this.heartbeatWatchTimer = setInterval(() => {
      if (this.closed) return;
      const store = useConnectionStore.getState();
      if (!store.isLiveBackend) return;

      // Send client ping to measure latency & confirm socket liveness
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        try {
          this.lastPingSentAt = performance.now();
          this.ws.send(JSON.stringify({ type: 'ping' }));
        } catch {
          // Ignore write failures
        }
      }

      const lastBeat = store.lastHeartbeatAt ?? store.lastEventAt;
      const staleMs = lastBeat ? Date.now() - lastBeat : 0;
      const thresholdMs =
        INTEGRATION_CONFIG.heartbeatIntervalMs * INTEGRATION_CONFIG.heartbeatMissThreshold + 2500;
      if (lastBeat && staleMs > thresholdMs) {
        safeLogWarn(`Missed ${INTEGRATION_CONFIG.heartbeatMissThreshold} heartbeats; reconnecting WS`);
        this.ws?.close();
      }
    }, INTEGRATION_CONFIG.heartbeatIntervalMs);
  }

  private connect(): void {
    if (this.closed || typeof WebSocket === 'undefined') return;
    try {
      this.ws = new WebSocket(this.buildWsUrl());
    } catch (err) {
      safeLogWarn('WebSocket construction failed', err);
      this.scheduleReconnect();
      return;
    }

    this.ws.onopen = () => {
      this.reconnectAttempts = 0;
      const now = Date.now();
      useConnectionStore.getState().setMeta({
        lastHeartbeatAt: now,
        errorNote: null,
      });
      this.opts.onConnectionOpen?.();
    };

    this.ws.onmessage = (msg) => {
      this.handleRawFrame(String(msg.data));
    };

    this.ws.onerror = () => {
      // Closed handler triggers reconnect/fallback state cleanly
    };

    this.ws.onclose = () => {
      if (this.closed) return;
      this.opts.onConnectionLost?.();
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect(): void {
    if (this.closed) return;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    const exp = Math.min(
      INTEGRATION_CONFIG.reconnectMaxMs,
      INTEGRATION_CONFIG.reconnectBaseMs * Math.pow(1.6, this.reconnectAttempts),
    );
    const jitter = Math.floor(Math.random() * 250);
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.connect();
    }, exp + jitter);
  }

  private reconnectSoon(immediate = false): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      try {
        old.onclose = null;
        old.close();
      } catch {
        // Ignore close error
      }
    }
    if (immediate) {
      this.connect();
    } else {
      this.scheduleReconnect();
    }
  }

  public handleRawFrame(rawText: string): void {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      safeLogWarn('Ignored non-JSON WebSocket frame');
      return;
    }

    const now = Date.now();
    if (parsed.type === 'pong' || parsed.type === 'heartbeat') {
      const patch: { lastHeartbeatAt: number; latencyMs?: number } = { lastHeartbeatAt: now };
      if (parsed.type === 'pong' && this.lastPingSentAt > 0) {
        patch.latencyMs = Math.max(1, Math.round(performance.now() - this.lastPingSentAt));
        this.lastPingSentAt = 0;
      }
      useConnectionStore.getState().setMeta(patch);
      return;
    }

    if (parsed.type === 'resync_required') {
      const resyncUrl = typeof parsed.resync_url === 'string' ? parsed.resync_url : '/v1/sim/state';
      void this.performResync(resyncUrl);
      return;
    }

    const busCheck = safeValidate(FrontendBusEventSchema, parsed, 'ws:busEvent');
    if (!busCheck.ok) {
      return;
    }

    const busEvent: BusEvent = {
      type: busCheck.data.type,
      senderTabId: busCheck.data.senderTabId,
      timestamp: busCheck.data.timestamp,
      payload: busCheck.data.payload,
    };

    if (busEvent.type === 'STATE_SYNC') {
      useConnectionStore.getState().setMeta({ lastEventAt: now, lastHeartbeatAt: now });
      this.dispatchImmediate(busEvent);
      return;
    }

    // Validate inner EventEnvelope
    const envCheck = safeValidate(EventEnvelopeSchema, busEvent.payload, 'ws:eventEnvelope');
    if (!envCheck.ok) {
      return;
    }
    const env = envCheck.data;
    if (!isKnownEventType(env.type)) {
      safeLogWarn(`Ignoring unknown domain event type: ${env.type}`);
      return;
    }

    useConnectionStore.getState().setMeta({ lastEventAt: now, lastHeartbeatAt: now });

    // Sequence dedupe & ordering buffer
    if (env.seq <= this.lastSeq) {
      return; // Idempotent drop
    }

    if (this.lastSeq === 0 || env.seq === this.lastSeq + 1) {
      this.applyOrderedEvent(busEvent, env);
      this.drainBufferedEvents();
    } else {
      this.oooBuffer.set(env.seq, { busEvent, env });
      if (!this.oooFlushTimer) {
        this.oooFlushTimer = setTimeout(() => {
          this.oooFlushTimer = null;
          this.drainBufferedEvents(true);
        }, 400);
      }
    }
  }

  private applyOrderedEvent(busEvent: BusEvent, env: EventEnvelope): void {
    this.lastSeq = Math.max(this.lastSeq, env.seq);
    useConnectionStore.getState().setMeta({
      lastSeq: this.lastSeq,
      chainTip: env.hash || useConnectionStore.getState().chainTip,
    });
    this.opts.onEnvelope?.(env);

    if (CRITICAL_EVENT_TYPES.has(env.type)) {
      this.dispatchImmediate(busEvent);
    } else {
      this.enqueueRaf(busEvent);
    }
  }

  private drainBufferedEvents(forceGapAdvance = false): void {
    while (this.oooBuffer.has(this.lastSeq + 1)) {
      const next = this.oooBuffer.get(this.lastSeq + 1)!;
      this.oooBuffer.delete(this.lastSeq + 1);
      if (next.env) {
        this.applyOrderedEvent(next.busEvent, next.env);
      }
    }

    if (forceGapAdvance && this.oooBuffer.size > 0) {
      const sortedKeys = Array.from(this.oooBuffer.keys()).sort((a, b) => a - b);
      for (const k of sortedKeys) {
        const item = this.oooBuffer.get(k);
        this.oooBuffer.delete(k);
        if (item?.env && item.env.seq > this.lastSeq) {
          this.applyOrderedEvent(item.busEvent, item.env);
        }
      }
    }
  }

  private async performResync(resyncPath: string): Promise<void> {
    this.oooBuffer.clear();
    if (this.opts.onResyncRequired) {
      await this.opts.onResyncRequired(resyncPath);
      return;
    }
    try {
      const base = resolveHttpBase();
      const url = `${base}${resyncPath.startsWith('/') ? resyncPath : `/${resyncPath}`}`;
      const res = await fetch(url);
      if (!res.ok) return;
      const body = (await res.json()) as { syncable_state?: BusEvent; events_count?: number };
      if (typeof body.events_count === 'number') {
        this.setLastSeq(body.events_count);
      }
      if (body.syncable_state) {
        this.dispatchImmediate(body.syncable_state);
      }
    } catch (err) {
      safeLogWarn('Resync fetch failed', err);
    }
  }

  private dispatchImmediate(event: BusEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  private enqueueRaf(event: BusEvent): void {
    this.rafQueue.push(event);
    if (typeof requestAnimationFrame === 'undefined') {
      const copy = this.rafQueue.splice(0, this.rafQueue.length);
      copy.forEach((ev) => this.dispatchImmediate(ev));
      return;
    }
    if (this.pendingRafId === null) {
      this.pendingRafId = requestAnimationFrame(() => {
        this.pendingRafId = null;
        const copy = this.rafQueue.splice(0, this.rafQueue.length);
        for (const ev of copy) {
          this.dispatchImmediate(ev);
        }
      });
    }
  }

  publish(event: Omit<BusEvent, 'senderTabId' | 'timestamp'>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(
        JSON.stringify({
          ...event,
          senderTabId: 'aura-frontend',
          timestamp: Date.now(),
        }),
      );
    }
  }

  subscribe(handler: (event: BusEvent) => void): () => void {
    this.listeners.add(handler);
    return () => {
      this.listeners.delete(handler);
    };
  }

  close(): void {
    this.closed = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.heartbeatWatchTimer) clearInterval(this.heartbeatWatchTimer);
    if (this.oooFlushTimer) clearTimeout(this.oooFlushTimer);
    if (this.pendingRafId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.pendingRafId);
    }
    this.listeners.clear();
    this.oooBuffer.clear();
    this.rafQueue = [];
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
  }
}
