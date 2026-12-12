import { describe, expect, it, vi } from 'vitest';
import { WebSocketBus } from '../src/integration/wsBus';
import { useConnectionStore } from '../src/integration/connection/connectionStore';
import { applyBackendEnvelope } from '../src/integration/store/eventReducer';
import { useLiveReadStore } from '../src/integration/store/liveReadStore';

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

  it('S1-03 clears replayStatus on non-replay sim.reset envelope and preserves it on replay reset', () => {
    useLiveReadStore.getState().setReplayStatus({
      matched: true,
      chainTip: 'abc123',
      previousTip: 'abc123',
      seed: 202604,
    });
    expect(useLiveReadStore.getState().replayStatus?.matched).toBe(true);

    // Deterministic replay's internal reset note must keep replayStatus intact
    applyBackendEnvelope({
      seq: 5,
      id: 'e5',
      type: 'sim.reset',
      sim_ts: 100,
      wall_ts: '2026-12-12T06:03:00Z',
      payload: { seed: 202604, note: 'Deterministic replay initialized' },
      provenance: 'derived',
    });
    expect(useLiveReadStore.getState().replayStatus?.matched).toBe(true);

    // Explicit sim.reset (or scenario load) clears stale replay status immediately
    applyBackendEnvelope({
      seq: 6,
      id: 'e6',
      type: 'sim.reset',
      sim_ts: 100,
      wall_ts: '2026-12-12T06:04:00Z',
      payload: { seed: 202604, note: 'World reset to default seed' },
      provenance: 'simulated',
    });
    expect(useLiveReadStore.getState().replayStatus).toBeNull();
  });

  it('S1-03 prioritizes explicit is_replay boolean over note text on sim.reset', () => {
    useLiveReadStore.getState().setReplayStatus({
      matched: true,
      chainTip: 'def456',
      previousTip: 'def456',
      seed: 202604,
    });

    // Explicit is_replay: true keeps replayStatus even if note omits the word replay
    applyBackendEnvelope({
      seq: 7,
      id: 'e7',
      type: 'sim.reset',
      sim_ts: 100,
      wall_ts: '2026-12-12T06:05:00Z',
      payload: { seed: 202604, is_replay: true, note: 'Deterministic sequence' },
      provenance: 'derived',
    });
    expect(useLiveReadStore.getState().replayStatus?.matched).toBe(true);

    // Explicit is_replay: false clears replayStatus even if note mentions replay
    applyBackendEnvelope({
      seq: 8,
      id: 'e8',
      type: 'sim.reset',
      sim_ts: 100,
      wall_ts: '2026-12-12T06:06:00Z',
      payload: { seed: 202604, is_replay: false, note: 'Reset after replay test' },
      provenance: 'simulated',
    });
    expect(useLiveReadStore.getState().replayStatus).toBeNull();
  });
});
