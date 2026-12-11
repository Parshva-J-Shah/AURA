import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { FastForward, Pause, Play, SkipBack, SkipForward, X } from 'lucide-react';
import { useDemoStore } from './demoStore';
import { useSimStore } from '../../engine/store';
import { useUiStore } from '../../design/themes';
import { SimChip } from '../ui/SimChip';

export interface DemoScriptStep {
  title: string;
  caption: string;
  route: string;
  durationMs: number;
  run: () => void;
}

export const DEMO_STEPS: DemoScriptStep[] = [
  {
    title: '1 / 7 · Cardiac Emergency in Ghatkopar (18:00)',
    caption: 'A critical cardiac call arrives in Ghatkopar at 6 pm rush hour. Sky overcast. AURA evaluates real-time readiness across candidates.',
    route: '/command',
    durationMs: 6500,
    run: () => {
      useSimStore.getState().resetScenario();
      useUiStore.getState().setWeatherMode('overcast');
      useSimStore.getState().selectCase('case-demo-01');
      useSimStore.getState().selectHospital('hosp-a');
    },
  },
  {
    title: '2 / 7 · Nearest Hospital Rejected / Penalized',
    caption: 'Nearest Hospital A (~4 km) has only a 40-min-old crew report (37/100 readiness). Expected detour cost (+25m) pushes E[T_A] to 50.8 min.',
    route: '/command',
    durationMs: 6500,
    run: () => {
      useSimStore.getState().selectHospital('hosp-a');
    },
  },
  {
    title: '3 / 7 · Hospital B Recommended (92/100 SIM)',
    caption: 'Hospital B (~9 km) confirmed its cath lab 4 min ago (92/100 readiness, High confidence) → E[T_B] = 42.2 min (8.6m better). Hospital C is pre-alerted backup with soft-hold.',
    route: '/command',
    durationMs: 7000,
    run: () => {
      useSimStore.getState().selectHospital('hosp-b');
    },
  },
  {
    title: '4 / 7 · Pre-Alert Handshake (Accept != Confirmed)',
    caption: 'Hospital B taps Accept: responsiveness turns Accepted ✅ while readiness remains 92. Acceptance means willing to receive; only resource confirmation raises readiness.',
    route: '/command',
    durationMs: 6500,
    run: () => {
      useSimStore.getState().acceptPreAlert('hosp-b', 'case-demo-01');
    },
  },
  {
    title: '5 / 7 · Chaos: Hindmata Junction Flooded',
    caption: 'Monsoon flood hits Hindmata! Rain & 3D flood zones activate. Hospital B ETA widens to 29–40m (E[T] 49.2m); margin shrinks to 1.6m → Point-of-No-Return prompt appears.',
    route: '/command',
    durationMs: 7000,
    run: () => {
      useSimStore.getState().triggerChaos('hindmata_flooded');
    },
  },
  {
    title: '6 / 7 · Soft-Hold Conflict Detector',
    caption: 'A second cardiac ambulance requests Hospital B’s cath-lab slot: Soft-Hold Mesh blocks double-booking and automatically splits the second ambulance to Hospital C.',
    route: '/command',
    durationMs: 6500,
    run: () => {
      useSimStore.getState().triggerChaos('second_emergency');
    },
  },
  {
    title: '7 / 7 · Twin-Lock Failover to Hospital C',
    caption: 'Hospital B reports its cath lab unavailable. Twin-Lock switches immediately to pre-alerted confirmed backup Hospital C, dispatches revised alert, and logs savings.',
    route: '/command',
    durationMs: 7500,
    run: () => {
      useSimStore.getState().triggerChaos('hospital_b_cath_unavailable');
    },
  },
];

export const DemoController: React.FC = () => {
  const navigate = useNavigate();
  const active = useDemoStore((s) => s.active);
  const stepIndex = useDemoStore((s) => s.stepIndex);
  const paused = useDemoStore((s) => s.paused);
  const speed = useDemoStore((s) => s.speed);
  const setStep = useDemoStore((s) => s.setStep);
  const togglePause = useDemoStore((s) => s.togglePause);
  const setSpeed = useDemoStore((s) => s.setSpeed);
  const stopDemo = useDemoStore((s) => s.stopDemo);

  const isEndCard = stepIndex >= DEMO_STEPS.length;
  const currentStep = DEMO_STEPS[Math.min(stepIndex, DEMO_STEPS.length - 1)];

  // Execute side effects whenever active step changes
  useEffect(() => {
    if (!active || isEndCard) return;
    const step = DEMO_STEPS[stepIndex];
    if (!step) return;
    navigate(step.route);
    step.run();
  }, [active, stepIndex, isEndCard, navigate]);

  // Auto-advance timer
  useEffect(() => {
    if (!active || paused || isEndCard) return;
    const step = DEMO_STEPS[stepIndex];
    if (!step) return;
    const ms = Math.round(step.durationMs / speed);
    const timer = window.setTimeout(() => {
      setStep(stepIndex + 1);
    }, ms);
    return () => window.clearTimeout(timer);
  }, [active, paused, stepIndex, speed, isEndCard, setStep]);

  return (
    <AnimatePresence>
      {active && (
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 24 }}
          className="fixed bottom-12 left-1/2 -translate-x-1/2 z-50 w-[94vw] max-w-2xl"
          role="region"
          aria-label="Guided Demo Player"
        >
          {!isEndCard ? (
            <div className="glass-luminous rounded-2xl p-4 border-pulse/60 shadow-2xl space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded-full bg-emergency text-white font-mono text-[10px] font-bold">
                    GUIDED DEMO
                  </span>
                  <span className="font-display text-xs sm:text-sm font-bold text-text">
                    {currentStep.title}
                  </span>
                  <SimChip />
                </div>
                <button
                  type="button"
                  onClick={stopDemo}
                  className="p-1 rounded-lg text-muted hover:text-text"
                  aria-label="Exit demo mode"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-xs text-text/90 leading-relaxed">{currentStep.caption}</p>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {/* Progress pips */}
                <div className="flex items-center gap-1">
                  {DEMO_STEPS.map((s, idx) => (
                    <button
                      key={s.title}
                      type="button"
                      onClick={() => setStep(idx)}
                      aria-label={`Jump to ${s.title}`}
                      className={`h-2 rounded-full transition-all ${
                        idx === stepIndex ? 'w-7 bg-pulse' : idx < stepIndex ? 'w-3 bg-go' : 'w-3 bg-elevated'
                      }`}
                    />
                  ))}
                </div>

                {/* Transport controls */}
                <div className="flex items-center gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setStep(Math.max(0, stepIndex - 1))}
                    disabled={stepIndex === 0}
                    className="p-1.5 rounded-lg bg-elevated border border-[var(--border-subtle)] disabled:opacity-40"
                    aria-label="Previous demo step"
                  >
                    <SkipBack className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={togglePause}
                    className="px-2.5 py-1.5 rounded-lg bg-pulse text-black font-bold flex items-center gap-1"
                  >
                    {paused ? <Play className="w-3.5 h-3.5 fill-current" /> : <Pause className="w-3.5 h-3.5" />}
                    <span>{paused ? 'Resume' : 'Pause'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep(stepIndex + 1)}
                    className="p-1.5 rounded-lg bg-elevated border border-[var(--border-subtle)]"
                    aria-label="Next demo step"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSpeed(speed === 1 ? 2 : 1)}
                    className="px-2 py-1.5 rounded-lg bg-elevated border border-[var(--border-subtle)] font-mono text-[11px] flex items-center gap-1"
                  >
                    <FastForward className="w-3 h-3" />
                    <span>×{speed}</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="glass-luminous rounded-2xl p-5 border-go/60 shadow-2xl space-y-3 text-center">
              <div className="flex justify-center">
                <SimChip label="SIMULATION SUMMARY" />
              </div>
              <h2 className="font-display text-xl font-bold text-text">Trust Before Transport.</h2>
              <p className="text-xs text-muted max-w-lg mx-auto">
                Golden scenario verified: Hospital B (92/100 SIM) outperformed nearest-first Hospital A by 8.6 min, detected Hindmata PNR (1.6m margin), blocked cath-lab double-booking, and executed Twin-Lock failover to confirmed backup Hospital C.
              </p>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    stopDemo();
                    useSimStore.getState().resetScenario();
                  }}
                  className="px-4 py-2 rounded-xl bg-go text-black font-bold text-xs"
                >
                  Try it yourself
                </button>
                <button
                  type="button"
                  onClick={() => setStep(0)}
                  className="px-4 py-2 rounded-xl bg-elevated border border-[var(--border-subtle)] text-xs font-semibold"
                >
                  Replay Demo
                </button>
              </div>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
};
