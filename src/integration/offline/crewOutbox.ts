import { auraClient, makeIdempotencyKey } from '../api/client';
import { resolveHttpBase } from '../config';
import { ensureRoleSession, getCachedRoleToken } from '../auth/session';
import { CrewBundleResponseSchema, safeValidate, type CrewBundleResponse } from '../guards/schemas';

export interface OutboxQueuedEvent {
  client_ts: number;
  client_seq: number;
  idempotency_key: string;
  event_type: 'position' | 'arrival_report' | 'hold_request' | 'handshake_override';
  case_id: string | null;
  ambulance_id: string;
  payload: Record<string, unknown>;
}

const DB_NAME = 'aura-crew-offline-v1';
const BUNDLE_KEY = 'crew-bundle';
const OUTBOX_LS_KEY = 'aura-crew-outbox-v1';
const BUNDLE_LS_KEY = 'aura-crew-bundle-v1';
const SEQ_LS_KEY = 'aura-crew-seq-v1';

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('bundle')) db.createObjectStore('bundle');
        if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'idempotency_key' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function nextClientSeq(): number {
  let current = 1;
  try {
    current = Number(window.localStorage.getItem(SEQ_LS_KEY) || '0') + 1;
    window.localStorage.setItem(SEQ_LS_KEY, String(current));
  } catch {
    current = Date.now();
  }
  return current;
}

export async function saveCrewBundle(bundle: CrewBundleResponse, etag?: string): Promise<void> {
  const record = { etag: etag ?? '', bundle, cachedAt: Date.now() };
  try {
    window.localStorage.setItem(BUNDLE_LS_KEY, JSON.stringify(record));
  } catch {
    // Ignore storage quota warnings
  }
  const db = await openIdb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction('bundle', 'readwrite');
      tx.objectStore('bundle').put(record, BUNDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadCachedCrewBundle(): Promise<{ etag?: string; bundle?: CrewBundleResponse }> {
  const db = await openIdb();
  if (db) {
    const idbRes = await new Promise<{ etag?: string; bundle?: CrewBundleResponse } | null>((resolve) => {
      try {
        const tx = db.transaction('bundle', 'readonly');
        const req = tx.objectStore('bundle').get(BUNDLE_KEY);
        req.onsuccess = () => resolve((req.result as { etag?: string; bundle?: CrewBundleResponse }) ?? null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    if (idbRes?.bundle) return idbRes;
  }
  try {
    const raw = window.localStorage.getItem(BUNDLE_LS_KEY);
    if (raw) return JSON.parse(raw) as { etag?: string; bundle?: CrewBundleResponse };
  } catch {
    // Ignore
  }
  return {};
}

export async function fetchAndCacheCrewBundle(): Promise<CrewBundleResponse | null> {
  const cached = await loadCachedCrewBundle();
  try {
    const token = getCachedRoleToken('crew') ?? (await ensureRoleSession('crew'));
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (cached.etag) headers['If-None-Match'] = cached.etag;

    const res = await fetch(`${resolveHttpBase()}/v1/crew/bundle`, { headers });
    if (res.status === 304 && cached.bundle) {
      return cached.bundle;
    }
    if (!res.ok) return cached.bundle ?? null;
    const raw = await res.json();
    const parsed = safeValidate(CrewBundleResponseSchema, raw, '/v1/crew/bundle');
    if (!parsed.ok) return cached.bundle ?? null;
    await saveCrewBundle(parsed.data, res.headers.get('ETag') ?? undefined);
    return parsed.data;
  } catch {
    return cached.bundle ?? null;
  }
}

export async function readOutbox(): Promise<OutboxQueuedEvent[]> {
  const db = await openIdb();
  if (db) {
    const rows = await new Promise<OutboxQueuedEvent[] | null>((resolve) => {
      try {
        const tx = db.transaction('outbox', 'readonly');
        const req = tx.objectStore('outbox').getAll();
        req.onsuccess = () => resolve((req.result as OutboxQueuedEvent[]) ?? []);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    if (rows) return rows.sort((a, b) => a.client_seq - b.client_seq);
  }
  try {
    const raw = window.localStorage.getItem(OUTBOX_LS_KEY);
    if (raw) return (JSON.parse(raw) as OutboxQueuedEvent[]).sort((a, b) => a.client_seq - b.client_seq);
  } catch {
    // Ignore
  }
  return [];
}

export async function enqueueOutboxEvent(
  ev: Omit<OutboxQueuedEvent, 'client_seq' | 'client_ts' | 'idempotency_key'> & { idempotency_key?: string },
): Promise<OutboxQueuedEvent> {
  const full: OutboxQueuedEvent = {
    ...ev,
    client_seq: nextClientSeq(),
    client_ts: Date.now() / 1000,
    idempotency_key: ev.idempotency_key ?? makeIdempotencyKey(`outbox-${ev.event_type}`),
  };

  try {
    const list = await readOutbox();
    window.localStorage.setItem(OUTBOX_LS_KEY, JSON.stringify([...list, full]));
  } catch {
    // Ignore
  }
  const db = await openIdb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction('outbox', 'readwrite');
        tx.objectStore('outbox').put(full);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  return full;
}

export async function clearOutbox(): Promise<void> {
  try {
    window.localStorage.removeItem(OUTBOX_LS_KEY);
  } catch {
    // Ignore
  }
  const db = await openIdb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction('outbox', 'readwrite');
        tx.objectStore('outbox').clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
}

export async function flushCrewOutbox(ambulanceId = 'amb-108-01'): Promise<{ syncedCount: number; ok: boolean }> {
  const events = await readOutbox();
  if (events.length === 0) return { syncedCount: 0, ok: true };
  try {
    await auraClient.syncCrewOutbox({
      ambulance_id: ambulanceId,
      events,
    });
    await clearOutbox();
    return { syncedCount: events.length, ok: true };
  } catch {
    return { syncedCount: events.length, ok: false };
  }
}
