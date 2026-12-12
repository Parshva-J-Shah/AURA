import { resolveHttpBase } from '../config';
import type { BackendRole } from '../guards/schemas';

const memoryTokens = new Map<BackendRole, string>();
const SESSION_KEY_PREFIX = 'aura-demo-jwt:';

export function getCachedRoleToken(role: BackendRole): string | null {
  if (role === 'family') return null;
  const mem = memoryTokens.get(role);
  if (mem) return mem;
  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      const stored = window.sessionStorage.getItem(`${SESSION_KEY_PREFIX}${role}`);
      if (stored) {
        memoryTokens.set(role, stored);
        return stored;
      }
    } catch {
      // sessionStorage may be disabled in sandboxed environments
    }
  }
  return null;
}

export function clearRoleTokens(): void {
  memoryTokens.clear();
  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      (['dispatcher', 'crew', 'hospital', 'judge', 'admin'] as BackendRole[]).forEach((r) => {
        window.sessionStorage.removeItem(`${SESSION_KEY_PREFIX}${r}`);
      });
    } catch {
      // Ignore storage access errors
    }
  }
}

export async function ensureRoleSession(role: BackendRole): Promise<string | null> {
  if (role === 'family') return null;
  const existing = getCachedRoleToken(role);
  if (existing) return existing;

  try {
    const base = resolveHttpBase();
    const res = await fetch(`${base}/v1/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role, actor_id: `web-${role}` }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { access_token?: string };
    if (typeof data.access_token === 'string' && data.access_token.length > 0) {
      memoryTokens.set(role, data.access_token);
      if (typeof window !== 'undefined' && window.sessionStorage) {
        try {
          window.sessionStorage.setItem(`${SESSION_KEY_PREFIX}${role}`, data.access_token);
        } catch {
          // Ignore storage quota issues
        }
      }
      return data.access_token;
    }
    return null;
  } catch {
    return null;
  }
}

export function inferRoleFromPath(pathname: string): BackendRole {
  if (pathname.startsWith('/crew')) return 'crew';
  if (pathname.startsWith('/hospital')) return 'hospital';
  if (pathname.startsWith('/track')) return 'family';
  if (pathname.startsWith('/analytics') || pathname.startsWith('/benchmark') || pathname.startsWith('/trust')) {
    return 'judge';
  }
  return 'dispatcher';
}
