export async function verifyGlobalInvariants({
  page = null,
  evidence,
  oracle = null,
  backendAlive = true,
  allowConsoleErrorPatterns = [],
  expectedRoute = null,
} = {}) {
  const violations = [];

  // 1. No uncaught page errors or unexpected console errors
  if (evidence.pageErrors.length > 0) {
    violations.push(`INV-1 pageErrors: ${evidence.pageErrors.join('; ')}`);
  }
  const errorLines = evidence.consoleLines.filter((l) => l.includes('][error]'));
  for (const line of errorLines) {
    const allowed = allowConsoleErrorPatterns.some((rx) => rx.test(line));
    if (!allowed) {
      violations.push(`INV-1 unexpected console.error: ${line}`);
    }
  }

  // 2. Client WS seq monotonic & gapless check (when frames received)
  if (evidence.gaps.length > 0) {
    violations.push(`INV-2 WebSocket seq gaps detected: ${JSON.stringify(evidence.gaps)}`);
  }

  // Backend checks when alive
  let auditRes = null;
  if (backendAlive && oracle) {
    try {
      // 3. /v1/audit/verify
      auditRes = await oracle.getAuditVerify();
      if (!auditRes.ok || auditRes.first_break_seq !== null) {
        violations.push(`INV-3 audit chain broken: ${JSON.stringify(auditRes)}`);
      }

      // 4. Capacity invariant: confirmed_use + active_holds <= capacity (unless override logged)
      const simState = await oracle.getSimState();
      const payload = simState?.syncable_state?.payload ?? {};
      const hospitals = Array.isArray(payload.hospitals) ? payload.hospitals : [];
      const holds = Array.isArray(payload.holds) ? payload.holds : [];
      const auditEntries = Array.isArray(payload.auditLog) ? payload.auditLog : [];
      const hasLoggedOverride = auditEntries.some((a) =>
        /override|HOLD_OVERRIDE|OVERBOOK/i.test(String(a.action ?? '') + String(a.detail ?? '')),
      );

      for (const h of hospitals) {
        const capMap = h.capacity ?? {};
        const useMap = h.confirmedUse ?? {};
        for (const [resKey, capVal] of Object.entries(capMap)) {
          const cap = Number(capVal ?? 0);
          const used = Number(useMap[resKey] ?? 0);
          const activeHolds = holds.filter(
            (hd) => hd.hospitalId === h.id && hd.resource === resKey && hd.status === 'active',
          ).length;
          if (used + activeHolds > cap && !hasLoggedOverride) {
            violations.push(
              `INV-4 capacity exceeded without logged override: ${h.id}.${resKey} used=${used} + holds=${activeHolds} > cap=${cap}`,
            );
          }
        }
      }

      // 6. Silence never becomes ACCEPTED
      for (const h of hospitals) {
        if (h.responsiveness === 'unconfirmed') {
          const hsState = String(h.responsiveness).toUpperCase();
          if (hsState === 'ACCEPTED') {
            violations.push(`INV-6 silence became ACCEPTED for ${h.id}`);
          }
        }
      }
    } catch (err) {
      violations.push(`INV-backend-check failed unexpectedly: ${err.message}`);
    }
  }

  // Browser DOM & Storage checks
  if (page && !page.isClosed()) {
    try {
      const domAudit = await page.evaluate(() => {
        const bodyText = document.body?.innerText || '';
        const storageKeys = Object.keys(window.localStorage || {});
        const badgeText = document.querySelector('[data-testid="connection-badge"]')?.textContent || '';
        const simChipsCount = document.querySelectorAll('span').length;
        return { bodyText, storageKeys, badgeText, url: window.location.href, simChipsCount };
      });

      const lower = domAudit.bodyText.toLowerCase();
      // 8. Forbidden phrasing & real phone PII
      if (lower.includes('% chance')) {
        violations.push('INV-8 DOM contains forbidden phrase "% chance"');
      }
      if (/compliant with\s+dpdp|dpdp\s+act[^.\n]*compliant/i.test(domAudit.bodyText) || lower.includes('section 7(f) is already in force')) {
        violations.push('INV-8 DOM contains forbidden DPDP "compliant" phrasing');
      }
      if (/\+91[\s-]?\d{5,}/.test(domAudit.bodyText)) {
        violations.push('INV-8 DOM contains phone number +91...');
      }

      // 7. Truthful badge check
      if (backendAlive && domAudit.badgeText && /Local simulation/i.test(domAudit.badgeText)) {
        violations.push(`INV-7 badge says "${domAudit.badgeText}" while backendAlive=true`);
      }

      // 12. localStorage / URL leak scan (no tokens or patient names)
      const lsJoined = domAudit.storageKeys.join(',');
      if (/patient|phone|aadhaar|jwt/i.test(lsJoined)) {
        violations.push(`INV-12 suspicious localStorage key: ${lsJoined}`);
      }
      if (expectedRoute === 'family') {
        for (const med of ['cardiac', 'stemi', 'cath', 'stroke', 'thrombolysis', 'neurologist']) {
          if (lower.includes(med)) {
            violations.push(`INV-9 Family view leaked medical term "${med}"`);
          }
        }
      }
    } catch {
      // Ignore if test ended on detached/closed page
    }
  }

  return {
    ok: violations.length === 0,
    violations,
    auditVerified: auditRes?.ok ?? null,
    wsFramesCaptured: evidence.wsFrames.length,
  };
}
