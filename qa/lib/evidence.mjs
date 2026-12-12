import fs from 'node:fs';
import path from 'node:path';

export const QA_EVIDENCE_ROOT = path.resolve(import.meta.dirname, '..', 'evidence');

export class EvidenceCollector {
  constructor(scenarioId) {
    this.scenarioId = scenarioId;
    this.dir = path.join(QA_EVIDENCE_ROOT, scenarioId);
    this.shotsDir = path.join(this.dir, 'screenshots');
    fs.mkdirSync(this.shotsDir, { recursive: true });
    this.consoleLines = [];
    this.pageErrors = [];
    this.wsFrames = [];
    this.seenSeqs = [];
    this.gaps = [];
    this.duplicates = [];
    this.lastSeq = 0;
  }

  attachPage(page, label = 'main') {
    page.on('console', (msg) => {
      const entry = `[${new Date().toISOString()}][${label}][${msg.type()}] ${msg.text()}`;
      this.consoleLines.push(entry);
    });
    page.on('pageerror', (err) => {
      const msg = `[${new Date().toISOString()}][${label}][PAGEERROR] ${err.message}`;
      this.consoleLines.push(msg);
      this.pageErrors.push(err.message);
    });
    page.on('websocket', (ws) => {
      ws.on('framereceived', (frame) => {
        const raw = typeof frame.payload === 'string' ? frame.payload : frame.payload.toString('utf8');
        let parsed = null;
        try {
          parsed = JSON.parse(raw);
        } catch {
          parsed = { raw };
        }
        const env = parsed?.type === 'ENGINE_EVENT' ? parsed.payload : parsed;
        const seq = typeof env?.seq === 'number' ? env.seq : null;
        if (seq !== null) {
          if (this.seenSeqs.includes(seq)) {
            this.duplicates.push(seq);
          } else {
            if (this.lastSeq > 0 && seq > this.lastSeq + 1) {
              this.gaps.push({ expected: this.lastSeq + 1, got: seq });
            }
            this.seenSeqs.push(seq);
            this.lastSeq = Math.max(this.lastSeq, seq);
          }
        }
        this.wsFrames.push({
          ts: Date.now(),
          label,
          url: ws.url(),
          type: env?.type ?? parsed?.type ?? 'unknown',
          seq,
          cause_id: env?.cause_id ?? null,
          payload: parsed,
        });
      });
    });
  }

  async screenshot(page, stepName) {
    const safe = stepName.replace(/[^a-zA-Z0-9._-]+/g, '_');
    const outPath = path.join(this.shotsDir, `${safe}.png`);
    await page.screenshot({ path: outPath, fullPage: true });
    return outPath;
  }

  async saveVideo(page, name = 'recording') {
    try {
      const vid = page.video();
      if (!vid) return null;
      const dest = path.join(this.dir, `${name}.webm`);
      await vid.saveAs(dest);
      return dest;
    } catch {
      return null;
    }
  }

  async finalize({
    context = null,
    oracle = null,
    backendLog = '',
    metrics = {},
  } = {}) {
    if (context) {
      try {
        await context.tracing.stop({ path: path.join(this.dir, 'trace.zip') });
      } catch {
        // tracing may not have been started
      }
    }

    fs.writeFileSync(path.join(this.dir, 'console.log'), this.consoleLines.join('\n'), 'utf8');
    fs.writeFileSync(path.join(this.dir, 'ws_frames.json'), JSON.stringify({
      totalFrames: this.wsFrames.length,
      seenSeqCount: this.seenSeqs.length,
      duplicates: this.duplicates,
      gaps: this.gaps,
      frames: this.wsFrames.slice(0, 500),
    }, null, 2), 'utf8');

    if (backendLog) {
      fs.writeFileSync(path.join(this.dir, 'backend.log'), backendLog, 'utf8');
    }

    if (oracle) {
      try {
        const auditVerify = await oracle.getAuditVerify();
        fs.writeFileSync(path.join(this.dir, 'audit_verify.json'), JSON.stringify(auditVerify, null, 2), 'utf8');
      } catch {
        // backend intentionally killed in some scenarios
      }
      try {
        const adminStats = await oracle.getAdminStats();
        fs.writeFileSync(path.join(this.dir, 'admin_stats.json'), JSON.stringify(adminStats, null, 2), 'utf8');
      } catch {
        // optional if backend offline
      }
    }

    fs.writeFileSync(path.join(this.dir, 'metrics.json'), JSON.stringify(metrics, null, 2), 'utf8');
  }
}
