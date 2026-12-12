import { defineConfig } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const backendDir = path.join(rootDir, 'backend');
const pythonExe =
  process.platform === 'win32'
    ? path.join(backendDir, '.venv', 'Scripts', 'python.exe')
    : path.join(backendDir, '.venv', 'bin', 'python');

export default defineConfig({
  testDir: './e2e',
  timeout: 60000,
  workers: 1,
  retries: 0,
  use: {
    baseURL: 'http://localhost:5173',
    headless: true,
  },
  webServer: [
    {
      command: `"${pythonExe}" -m uvicorn app.main:app --host 127.0.0.1 --port 8000`,
      cwd: backendDir,
      url: 'http://127.0.0.1:8000/ready',
      reuseExistingServer: process.env.PW_REUSE_SERVER === '1',
      timeout: 45000,
    },
    {
      command: 'npm run dev -- --port 5173 --strictPort',
      cwd: rootDir,
      url: 'http://localhost:5173',
      reuseExistingServer: process.env.PW_REUSE_SERVER === '1',
      timeout: 30000,
    },
  ],
});
