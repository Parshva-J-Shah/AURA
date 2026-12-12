import { describe, expect, it, vi } from 'vitest';
import { WebSocketBus } from '../src/integration/wsBus';
import { useConnectionStore } from '../src/integration/connection/connectionStore';

describe('WebSocketBus ordering, deduplication, and fault tolerance', () => {
  it('deduplicates repeated seq frames and orders out-of-order frames before dispatch', () => {
    const seen: number[] = [];
    const bus = new WebSocketBus({
      initialSeq: 0,
      onEnvelope: (env) => seen.push(env.seq),
    });

    // Out-of-order seq 3 before seq 1 and 2
    bus.handleRawFrame(
      JSON.stringify({
        type: 'ENGINE_EVENT',
        senderTabId: 'aura-backend',
        timestamp: 1000,
        payload: {
          seq: 1,
          id: 'e1',
          type: 'case.created',
          sim_ts: 100,
          wall_ts: '2026-12-12T06:00:00Z',
          payload: {},
          provenance: 'simulated',
        },
      }),
    );
    bus.handleRawFrame(
      JSON.stringify({
        type: 'ENGINE_EVENT',
        senderTabId: 'aura-backend',
        timestamp: 1003,
        payload: {
          seq: 3,
          id: 'e3',
          type: 'ranking.changed',
          sim_ts: 101,
          wall_ts: '2026-12-12T06:01:00Z',
          payload: {},
          provenance: 'derived',
        },
      }),
    );
    // Duplicate seq 1 must be ignored
    bus.handleRawFrame(
      JSON.stringify({
        type: 'ENGINE_EVENT',
        senderTabId: 'aura-backend',
        timestamp: 1001,
        payload: {
          seq: 1,
          id: 'e1',
          type: 'case.created',
          sim_ts: 100,
          wall_ts: '2026-12-12T06:00:00Z',
          payload: {},
          provenance: 'simulated',
        },
      }),
    );
    expect(seen).toEqual([1]);

    // Arrival of seq 2 should drain both seq 2 and buffered seq 3 in strict order
    bus.handleRawFrame(
      JSON.stringify({
        type: 'ENGINE_EVENT',
        senderTabId: 'aura-backend',
        timestamp: 1002,
        payload: {
          seq: 2,
          id: 'e2',
          type: 'case.ranked',
          sim_ts: 100.5,
          wall_ts: '2026-12-12T06:00:30Z',
          payload: {},
          provenance: 'derived',
        },
      }),
    );
    expect(seen).toEqual([1, 2, 3]);
    expect(useConnectionStore.getState().lastSeq).toBe(3);
    bus.close();
  });

  it('safely ignores malformed JSON, invalid envelopes, unknown event types, and triggers resync_required', async () => {
    const resyncMock = vi.fn(async () => {});
    const events: unknown[] = [];
    const bus = new WebSocketBus({
      onResyncRequired: resyncMock,
    });
    const unsub = bus.subscribe((ev) => events.push(ev));

    bus.handleRawFrame('{not-valid-json');
    bus.handleRawFrame(JSON.stringify({ type: 'ENGINE_EVENT', payload: { seq: 'bad' } }));
    bus.handleRawFrame(
      JSON.stringify({
        type: 'ENGINE_EVENT',
        senderTabId: 'aura-backend',
        timestamp: 1005,
        payload: {
          seq: 4,
          id: 'e4',
          type: 'future.unmapped.event',
          sim_ts: 102,
          wall_ts: '2026-12-12T06:02:00Z',
          payload: {},
        },
      }),
    );
    bus.handleRawFrame(JSON.stringify({ type: 'resync_required', resync_url: '/v1/sim/state' }));

    expect(events).toEqual([]);
    expect(resyncMock).toHaveBeenCalledWith('/v1/sim/state');

    bus.handleRawFrame(JSON.stringify({ type: 'heartbeat', sim_ts: 102 }));
    expect(useConnectionStore.getState().lastHeartbeatAt).not.toBeNull();

    unsub();
    bus.close();
  });
});
