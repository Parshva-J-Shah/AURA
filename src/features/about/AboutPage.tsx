import React from 'react';
import { Award, Keyboard, Layers, PlayCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { SimChip } from '../../components/ui/SimChip';

export const AboutPage: React.FC = () => {
  return (
    <div className="p-4 sm:p-6 max-w-5xl w-full mx-auto space-y-5">
      <div className="glass-luminous rounded-2xl p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Award className="w-5 h-5 text-pulse" />
            <span className="font-mono text-xs uppercase tracking-wider text-pulse">
              Singularity 2.0 Hackathon · PS-01
            </span>
          </div>
          <SimChip />
        </div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-text">
          AURA — Trust Before Transport.
        </h1>
        <p className="text-sm text-muted leading-relaxed">
          Built by the team at <strong>K.C. College of Engineering &amp; Management Studies &amp; Research</strong> for
          Problem Statement PS-01: Golden-Hour Ambulance Routing &amp; Hospital Pre-Alert (Mumbai Edition).
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div className="glass-card rounded-2xl p-5 space-y-2.5">
          <h2 className="font-display text-sm font-bold flex items-center gap-2">
            <PlayCircle className="w-4 h-4 text-emergency" />
            <span>How to Use This Demo (3-Minute Judge Flow)</span>
          </h2>
          <ol className="list-decimal pl-4 space-y-1.5 text-muted">
            <li>Click <strong>▶ Demo</strong> in the top bar for the guided Golden Test walkthrough.</li>
            <li>Or open <Link to="/command" className="text-pulse underline">Command Center</Link> and press <strong>🌊 Hindmata flooded</strong> to watch ETA ranges widen, PNR activate, and rankings re-order live.</li>
            <li>Open <Link to="/hospital" className="text-pulse underline">Hospital Console</Link> in a second tab and tap <strong>Accept</strong> — confirm Readiness stays 92/100 until resource confirmation changes.</li>
            <li>Inspect <Link to="/analytics" className="text-pulse underline">Analytics BI</Link> and <Link to="/benchmark" className="text-pulse underline">Benchmark Lab</Link> for the 1,000-case Web Worker simulation.</li>
          </ol>
        </div>

        <div className="glass-card rounded-2xl p-5 space-y-2.5">
          <h2 className="font-display text-sm font-bold flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-twin" />
            <span>Keyboard Shortcuts</span>
          </h2>
          <ul className="space-y-1.5 text-muted font-mono">
            <li><kbd className="px-1.5 py-0.5 rounded bg-elevated text-text">Ctrl / Cmd + K</kbd> — Open Command Palette</li>
            <li><kbd className="px-1.5 py-0.5 rounded bg-elevated text-text">J</kbd> — Toggle Judge Control Panel</li>
            <li><kbd className="px-1.5 py-0.5 rounded bg-elevated text-text">Esc</kbd> — Close active dialog / palette</li>
            <li><kbd className="px-1.5 py-0.5 rounded bg-elevated text-text">?</kbd> — Re-open Role Onboarding Tour</li>
          </ul>
        </div>
      </div>

      <div className="glass-card rounded-2xl p-5 space-y-2.5 text-xs">
        <h2 className="font-display text-sm font-bold flex items-center gap-2">
          <Layers className="w-4 h-4 text-go" />
          <span>Architecture &amp; Stack</span>
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-muted">
          <div className="p-2.5 rounded-xl bg-elevated/60">React 18 + Strict TypeScript</div>
          <div className="p-2.5 rounded-xl bg-elevated/60">MapLibre GL 4.7.1 + OpenFreeMap + PMTiles</div>
          <div className="p-2.5 rounded-xl bg-elevated/60">Zustand + BroadcastChannel SimBus</div>
          <div className="p-2.5 rounded-xl bg-elevated/60">Apache ECharts + TanStack Table v8</div>
          <div className="p-2.5 rounded-xl bg-elevated/60">Web Worker Seeded Benchmark</div>
          <div className="p-2.5 rounded-xl bg-elevated/60">i18next (EN / हिंदी / मराठी) + PWA</div>
        </div>
      </div>
    </div>
  );
};
