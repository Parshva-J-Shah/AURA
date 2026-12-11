import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Play, X } from 'lucide-react';
import { useUiStore } from '../../design/themes';
import { useDemoStore } from '../demo/demoStore';

export const OnboardingModal: React.FC = () => {
  const navigate = useNavigate();
  const open = useUiStore((s) => s.onboardingOpen);
  const setOpen = useUiStore((s) => s.setOnboardingOpen);
  const startDemo = useDemoStore((s) => s.startDemo);
  const [step, setStep] = useState<1 | 2 | 3>(1);

  if (!open) return null;

  const pickRole = (path: string) => {
    setOpen(false);
    navigate(path);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="AURA Quick Role Tour"
    >
      <div className="glass-luminous max-w-lg w-full rounded-3xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <span className="font-mono text-xs uppercase text-pulse">Welcome to AURA · Step {step}/3</span>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="p-1 rounded-lg text-muted hover:text-text"
            aria-label="Skip welcome tour"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {step === 1 && (
          <div className="space-y-3">
            <h2 className="font-display text-xl font-bold text-text">Who are you?</h2>
            <p className="text-xs text-muted">
              Jump directly to your tailored screen, or continue to see how AURA routes ambulances under uncertainty.
            </p>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <button type="button" onClick={() => pickRole('/crew')} className="p-3 rounded-xl bg-elevated hover:bg-pulse/15 border border-[var(--border-subtle)] text-left font-semibold">
                🚑 Ambulance Crew
              </button>
              <button type="button" onClick={() => pickRole('/command')} className="p-3 rounded-xl bg-elevated hover:bg-pulse/15 border border-[var(--border-subtle)] text-left font-semibold">
                🧑‍💼 Dispatcher
              </button>
              <button type="button" onClick={() => pickRole('/hospital')} className="p-3 rounded-xl bg-elevated hover:bg-pulse/15 border border-[var(--border-subtle)] text-left font-semibold">
                🏥 Hospital ED Team
              </button>
              <button type="button" onClick={() => pickRole('/track/demo-01')} className="p-3 rounded-xl bg-elevated hover:bg-pulse/15 border border-[var(--border-subtle)] text-left font-semibold">
                👨‍👩‍👧 Family / Judge
              </button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-3">
            <h2 className="font-display text-xl font-bold text-text">Quick Tour</h2>
            <ul className="space-y-2 text-xs text-muted">
              <li>✅ <strong>Readiness != Proximity:</strong> AURA estimates who can treat the patient on arrival, not just who is nearest.</li>
              <li>🔒 <strong>Accept != Confirmed:</strong> Tapping Accept updates responsiveness only; only confirmed equipment raises Readiness.</li>
              <li>🌊 <strong>Live Monsoon &amp; Chaos:</strong> Press <strong>Hindmata flooded</strong> to watch ETAs, PNR, and rankings swap live across all views.</li>
            </ul>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-3">
            <h2 className="font-display text-xl font-bold text-text">Ready for the 3-Minute Demo?</h2>
            <p className="text-xs text-muted">
              Launch the narrated Ghatkopar 6 pm cardiac walkthrough, or explore freely. Press <kbd className="px-1.5 py-0.5 rounded bg-elevated font-mono">J</kbd> anytime for the Judge panel.
            </p>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                startDemo();
                navigate('/command');
              }}
              className="w-full py-3 rounded-xl bg-emergency text-white font-bold text-sm inline-flex items-center justify-center gap-2"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>Start Guided Demo</span>
            </button>
          </div>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)] text-xs">
          <button type="button" onClick={() => setOpen(false)} className="text-muted hover:text-text">
            Skip tour
          </button>
          <div className="flex gap-2">
            {step > 1 && (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                className="px-3 py-1.5 rounded-lg bg-elevated text-text"
              >
                Back
              </button>
            )}
            {step < 3 && (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
                className="px-3 py-1.5 rounded-lg bg-pulse text-black font-bold"
              >
                Next
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
