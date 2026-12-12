/// <reference types="vite/client" />

/**
 * Redacts potential tokens, coordinates, and case identifiers from debug logs
 * in production builds (Section 11 privacy rule).
 */
export function redactLogString(input: string): string {
  if (!import.meta.env.PROD) return input;
  return input
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/token=[A-Za-z0-9._-]+/gi, 'token=[REDACTED]')
    .replace(/\b(trk|demo)-\d{2,6}\b/gi, '[CASE-TOKEN]')
    .replace(/\b1[89]\.\d{3,6},\s*7[23]\.\d{3,6}\b/g, '[COORD-REDACTED]');
}

export function safeLogWarn(context: string, detail?: unknown): void {
  const msg = `[AURA integration] ${redactLogString(context)}`;
  if (import.meta.env.PROD) {
    console.warn(msg);
  } else {
    console.warn(msg, detail);
  }
}
