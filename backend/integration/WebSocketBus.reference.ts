/**
 * Reference WebSocketBus adapter shaped identically to the frozen frontend EventBus interface
 * (`src/engine/eventBus.ts`). Stored under `backend/integration/` for review only.
 * The frontend continues to run cleanly on `SimBus` whenever the backend is stopped.
 */

export interface BusEvent {
  type: 'STATE_SYNC' | 'ENGINE_EVENT';
  senderTabId: string;
  timestamp: number;
  payload: unknown;
}

export interface EventBus {
  getMode(): 'sim' | 'websocket';
  publish(event: Omit<BusEvent, 'senderTabId' | 'timestamp'>): void;
  subscribe(handler: (event: BusEvent) => void): () => void;
  close(): void;
}

export class WebSocketBus implements EventBus {
  private readonly baseUrl: string;
  private readonly role: string;
  private ws: WebSocket | null = null;
  private lastSeq = 0;
  private closed = false;
  private reconnectTimer: number | null = null;
  private readonly listeners = new Set<(event: BusEvent) => void>();

  constructor(url: string, role = 'dispatcher') {
    this.baseUrl = url;
    this.role = role;
    if (typeof WebSocket !== 'undefined') {
      this.connect();
    }
  }

  getMode(): 'sim' | 'websocket' {
    return 'websocket';
  }

  private buildWsUrl(): string {
    const sep = this.baseUrl.includes('?') ? '&' : '?';
    return `${this.baseUrl}${sep}role=${encodeURIComponent(this.role)}&format=bus&since_seq=${this.lastSeq}`;
  }

  private connect(): void {
    if (this.closed) return;
    this.ws = new WebSocket(this.buildWsUrl());
    this.ws.onmessage = (msg) => {
      try {
        const parsed = JSON.parse(String(msg.data)) as Record<string, unknown>;
        if (parsed.type === 'resync_required' && typeof parsed.resync_url === 'string') {
          void this.fetchSnapshotResync(parsed.resync_url);
          return;
        }
        if (parsed.type === 'heartbeat' || parsed.type === 'pong') {
          return;
        }
        const payload = parsed.payload as Record<string, unknown> | undefined;
        if (payload && typeof payload.seq === 'number') {
          this.lastSeq = Math.max(this.lastSeq, payload.seq);
        }
        const busEvent: BusEvent = {
          type: parsed.type === 'STATE_SYNC' ? 'STATE_SYNC' : 'ENGINE_EVENT',
          senderTabId: String(parsed.senderTabId ?? 'aura-backend'),
          timestamp: Number(parsed.timestamp ?? Date.now()),
          payload: parsed.payload ?? parsed,
        };
        this.listeners.forEach((fn) => fn(busEvent));
      } catch {
        // Ignore malformed frame safely
      }
    };
    this.ws.onclose = () => {
      if (!this.closed && typeof window !== 'undefined') {
        this.reconnectTimer = window.setTimeout(() => this.connect(), 2000);
      }
    };
  }

  private async fetchSnapshotResync(resyncPath: string): Promise<void> {
    try {
      const httpBase = this.baseUrl.replace(/^ws(s?):\/\//, 'http$1://').split('/ws')[0];
      const res = await fetch(`${httpBase}${resyncPath}`);
      if (!res.ok) return;
      const body = (await res.json()) as { syncable_state?: BusEvent };
      if (body.syncable_state) {
        this.listeners.forEach((fn) => fn(body.syncable_state!));
      }
    } catch {
      // Keep UI responsive; frontend falls back cleanly
    }
  }

  publish(event: Omit<BusEvent, 'senderTabId' | 'timestamp'>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(
        JSON.stringify({
          ...event,
          senderTabId: 'frontend-tab',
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
    if (this.reconnectTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.reconnectTimer);
    }
    this.ws?.close();
    this.ws = null;
  }
}
