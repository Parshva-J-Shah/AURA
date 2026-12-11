import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, Zap } from 'lucide-react';
import { useDemoStore } from './demoStore';
import { DEMO_STEPS } from './DemoController';
import { useSimStore } from '../../engine/store';

/** Hidden Judge Control Panel toggled via pressing the 'J' key anywhere. */
export const JudgePanel: React.FC = () => {
  const navigate = useNavigate();
  const open = useDemoStore((s) => s.judgePanelOpen);
  const toggleJudgePanel = useDemoStore((s) => s.toggleJudgePanel);
  const speed = useDemoStore((s) => s.speed);
  const setSpeed = useDemoStore((s) => s.setSpeed);
  const startDemo = useDemoStore((s) => s.startDemo);
  const setStep = useDemoStore((s) => s.setStep);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        toggleJudgePanel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleJudgePanel]);

  if (!open) return null;

  return (
    <div
      className="fixed top-20 right-4 z-50 w-80 glass-luminous rounded-2xl p-4 space-y-3 shadow-2xl border-twin/50"
      role="dialog"
      aria-label="Judge quick control panel"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 font-display text-xs font-bold text-twin">
          <Zap className="w-4 h-4" />
          <span>Judge Panel (Shortcut: J)</span>
        </div>
        <button type="button" onClick={toggleJudgePanel} className="p-1 text-muted hover:text-text">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex items-center justify-between text-xs">
        <span className="text-muted">Demo Speed</span>
        <div className="flex gap-1">
          {([1, 2] as const).map((sp) => (
            <button
              key={sp}
              type="button"
              onClick={() => setSpeed(sp)}
              className={`px-2.5 py-1 rounded-lg font-mono text-xs ${
                speed === sp ? 'bg-twin text-black font-bold' : 'bg-elevated text-muted'
              }`}
            >
              ×{sp}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1">
        <div className="text-[11px] font-mono text-muted">Jump directly to Demo step:</div>
        <div className="space-y-1 max-h-56 overflow-y-auto">
          {DEMO_STEPS.map((st, idx) => (
            <button
              key={st.title}
              type="button"
              onClick={() => {
                startDemo();
                setStep(idx);
              }}
              className="w-full text-left px-2.5 py-1.5 rounded-lg bg-elevated/70 hover:bg-pulse/20 text-[11px] font-medium text-text truncate"
            >
              {st.title}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-[var(--border-subtle)] text-[11px]">
        <button
          type="button"
          onClick={() => navigate('/command?shot=1')}
          className="px-2 py-1.5 rounded-lg bg-elevated hover:bg-pulse/15 font-mono"
        >
          ?shot=1 Mode
        </button>
        <button
          type="button"
          onClick={() => useSimStore.getState().resetScenario()}
          className="px-2 py-1.5 rounded-lg bg-elevated hover:bg-warn/15 font-mono"
        >
          Reset Engine
        </button>
      </div>
    </div>
  );
};
