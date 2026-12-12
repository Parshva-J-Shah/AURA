import { create } from 'zustand';
import type { BackendMode } from '../config';

export type ConnectionState =
  | 'CONNECTING'
  | 'LIVE'
  | 'DEGRADED'
  | 'RECONNECTING'
  | 'FALLBACK_SIM'
  | 'OFFLINE'
  | 'UNREACHABLE_BLOCKED';

export interface ConnectionMetadata {
  configuredMode: BackendMode;
  state: ConnectionState;
  isLiveBackend: boolean;
  lastEventAt: number | null;
  lastHeartbeatAt: number | null;
  lastSeq: number;
  latencyMs: number | null;
  backendVersion: string | null;
  degradationRung: string | null;
  seed: number | null;
  chainTip: string | null;
  chainVerified: boolean | null;
  chainCheckedCount: number | null;
  canManualReconnect: boolean;
  errorNote: string | null;
}

interface ConnectionStore extends ConnectionMetadata {
  setMeta: (patch: Partial<ConnectionMetadata>) => void;
}

export const useConnectionStore = create<ConnectionStore>((set) => ({
  configuredMode: 'auto',
  state: 'CONNECTING',
  isLiveBackend: false,
  lastEventAt: null,
  lastHeartbeatAt: null,
  lastSeq: 0,
  latencyMs: null,
  backendVersion: null,
  degradationRung: null,
  seed: null,
  chainTip: null,
  chainVerified: null,
  chainCheckedCount: null,
  canManualReconnect: false,
  errorNote: null,
  setMeta: (patch) => set((s) => ({ ...s, ...patch })),
}));
