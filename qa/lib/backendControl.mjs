import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

export const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
export const BACKEND_DIR = path.join(REPO_ROOT, 'backend');

export function resolvePythonExe() {
  return process.platform === 'win32'
    ? path.join(BACKEND_DIR, '.venv', 'Scripts', 'python.exe')
    : path.join(BACKEND_DIR, '.venv', 'bin', 'python');
}

export async function isPortOpen(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const sock = net.createConnection({ port, host });
    sock.once('connect', () => {
      sock.destroy();
      resolve(true);
    });
    sock.once('error', () => {
      sock.destroy();
      resolve(false);
    });
  });
}

export async function waitForPortFree(port, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const open = await isPortOpen(port);
    if (!open) return true;
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}

export async function killPortListeners(port) {
  if (process.platform === 'win32') {
    const psCmd = `Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }`;
    spawnSync('powershell', ['-NoProfile', '-Command', psCmd], { stdio: 'ignore' });
  }
}

export function killProcessTree(proc) {
  if (!proc || !proc.pid) return;
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      proc.kill('SIGKILL');
    }
  } catch {
    // ignore already exited
  }
}

export class BackendController {
  constructor({ port = 8000, logFilePath = null, envOverrides = {} } = {}) {
    this.port = port;
    this.logFilePath = logFilePath;
    this.envOverrides = envOverrides;
    this.proc = null;
    this.logLines = [];
  }

  async start({ cleanPorts = true } = {}) {
    if (cleanPorts && (await isPortOpen(this.port))) {
      await killPortListeners(this.port);
      await waitForPortFree(this.port, 5000);
    }

    const py = resolvePythonExe();
    const env = { ...process.env, ...this.envOverrides };
    this.logLines = [];
    const spawnAt = Date.now();
    this.proc = spawn(
      py,
      ['-u', '-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', String(this.port)],
      {
        cwd: BACKEND_DIR,
        env: { ...env, PYTHONUNBUFFERED: '1' },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );

    const capture = (chunk) => {
      const txt = chunk.toString('utf8');
      this.logLines.push(txt);
      if (this.logFilePath) {
        fs.mkdirSync(path.dirname(this.logFilePath), { recursive: true });
        fs.appendFileSync(this.logFilePath, txt, 'utf8');
      }
    };
    this.proc.stdout?.on('data', capture);
    this.proc.stderr?.on('data', capture);

    const ready = await this.waitForReady(110000);
    if (!ready) {
      throw new Error(
        `Backend failed to become ready on port ${this.port} after ${Date.now() - spawnAt}ms. Logs:\n${this.getLogs().slice(-2000)}`,
      );
    }
    return ready;
  }

  async waitForReady(timeoutMs = 30000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      try {
        const res = await fetch(`http://127.0.0.1:${this.port}/ready`, {
          signal: AbortSignal.timeout(2000),
        });
        if (res.ok) return await res.json();
      } catch {
        // retry
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    return null;
  }

  async kill() {
    killProcessTree(this.proc);
    this.proc = null;
    await killPortListeners(this.port);
    await waitForPortFree(this.port, 10000);
    await new Promise((r) => setTimeout(r, 250));
  }

  async restart(envOverrides = null) {
    if (envOverrides) {
      this.envOverrides = { ...this.envOverrides, ...envOverrides };
    }
    await this.kill();
    return this.start({ cleanPorts: true });
  }

  async resetSeed(seed = 202604) {
    const res = await fetch(`http://127.0.0.1:${this.port}/v1/sim/reset?seed=${seed}`, {
      method: 'POST',
    });
    if (!res.ok) {
      throw new Error(`Failed resetSeed(${seed}): HTTP ${res.status}`);
    }
    return res.json();
  }

  getLogs() {
    return this.logLines.join('');
  }
}
