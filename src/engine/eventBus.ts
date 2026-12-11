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

const CHANNEL_NAME = 'aura-sim-bus-v1';

/** In-browser simulation bus backed by BroadcastChannel for cross-tab live linking. */
export class SimBus implements EventBus {
  private channel: BroadcastChannel | null = null;
  private listeners = new Set<(event: BusEvent) => void>();
  public readonly tabId: string;

  constructor() {
    this.tabId = `tab-${Math.random().toString(36).slice(2, 9)}`;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.channel = new BroadcastChannel(CHANNEL_NAME);
        this.channel.onmessage = (ev: MessageEvent<BusEvent>) => {
          if (!ev.data || ev.data.senderTabId === this.tabId) return;
          for (const listener of this.listeners) {
            listener(ev.data);
          }
        };
      } catch {
        this.channel = null;
      }
    }
  }

  getMode(): 'sim' | 'websocket' {
    return 'sim';
  }

  publish(event: Omit<BusEvent, 'senderTabId' | 'timestamp'>): void {
    const wrapped: BusEvent = {
      ...event,
      senderTabId: this.tabId,
      timestamp: Date.now(),
    };
    if (this.channel) {
      try {
        this.channel.postMessage(wrapped);
      } catch {
        // Ignore serialization issues
      }
    }
  }

  subscribe(handler: (event: BusEvent) => void): () => void {
    this.listeners.add(handler);
    return () => {
      this.listeners.delete(handler);
    };
  }

  close(): void {
    this.listeners.clear();
    if (this.channel) {
      this.channel.close();
      this.channel = null;
    }
  }
}

/** Typed adapter stub showing how a FastAPI + WebSocket backend replaces SimBus in production. */
export class WebSocketBus implements EventBus {
  private readonly url: string;
  constructor(url: string) {
    this.url = url;
  }
  getMode(): 'sim' | 'websocket' {
    return 'websocket';
  }
  publish(): void {
    // Future: ws.send(JSON.stringify(event)) to this.url
    void this.url;
  }
  subscribe(): () => void {
    return () => {};
  }
  close(): void {}
}
