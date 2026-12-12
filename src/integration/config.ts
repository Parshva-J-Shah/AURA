/// <reference types="vite/client" />

export type BackendMode = 'auto' | 'live' | 'sim';

export const INTEGRATION_CONFIG = {
  backendMode: ((import.meta.env.VITE_BACKEND_MODE as string | undefined) || 'auto').toLowerCase() as BackendMode,
  apiBaseUrl: (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api',
  wsUrl: (import.meta.env.VITE_WS_URL as string | undefined) || '/ws',
  healthCheckTimeoutMs: 4500,
  heartbeatIntervalMs: 15000,
  heartbeatMissThreshold: 2,
  demoFallbackWindowMs: 8000,
  reconnectBaseMs: 600,
  reconnectMaxMs: 4000,
} as const;

export function resolveHttpBase(): string {
  const base = INTEGRATION_CONFIG.apiBaseUrl.replace(/\/+$/, '');
  return base;
}

export function resolveWsEndpoint(): string {
  const configured = INTEGRATION_CONFIG.wsUrl;
  if (configured.startsWith('ws://') || configured.startsWith('wss://')) {
    return configured;
  }
  if (typeof window === 'undefined') {
    return `ws://127.0.0.1:8000${configured.startsWith('/') ? '' : '/'}${configured}`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const path = configured.startsWith('/') ? configured : `/${configured}`;
  return `${proto}//${window.location.host}${path}`;
}
