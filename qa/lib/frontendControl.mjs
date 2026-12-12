import path from 'node:path';
import { spawn } from 'node:child_process';
import { isPortOpen, killPortListeners, killProcessTree, waitForPortFree } from './backendControl.mjs';

export const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');

export class FrontendController {
  constructor({ mode = 'preview', port = mode === 'preview' ? 4173 : 5173 } = {}) {
    this.mode = mode;
    this.port = port;
    this.proc = null;
    this.logs = [];
  }

  get baseUrl() {
    return `http://localhost:${this.port}`;
  }

  async start() {
    if (await isPortOpen(this.port)) {
      await killPortListeners(this.port);
      await waitForPortFree(this.port, 5000);
    }

    const npmScript =
      this.mode === 'preview'
        ? `npm run preview -- --port ${this.port} --strictPort`
        : `npm run dev -- --port ${this.port} --strictPort`;

    this.logs = [];
    this.proc = spawn('cmd', ['/c', npmScript], {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const push = (d) => this.logs.push(d.toString('utf8'));
    this.proc.stdout?.on('data', push);
    this.proc.stderr?.on('data', push);

    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      try {
        const res = await fetch(this.baseUrl);
        if (res.ok) return true;
      } catch {
        // retry
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error(`Frontend (${this.mode}) failed on port ${this.port}. Logs:\n${this.logs.join('')}`);
  }

  async stop() {
    killProcessTree(this.proc);
    this.proc = null;
    await killPortListeners(this.port);
    await waitForPortFree(this.port, 8000);
  }
}
