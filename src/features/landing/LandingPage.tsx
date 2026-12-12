import React, { useEffect, useMemo, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { motion } from 'framer-motion';
import {
  Activity,
  Ambulance,
  ArrowRight,
  Building2,
  CheckCircle2,
  FlaskConical,
  HeartHandshake,
  Play,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useSimStore } from '../../engine/store';
import { useCaseEvaluation } from '../../integration/hooks/useLiveEvaluation';
import { runSeededBenchmark } from '../../engine/benchmarkEngine';
import { MUMBAI_REALITY_FACTS } from '../../data/literature';
import { useUiStore } from '../../design/themes';
import { CityMap3D } from '../../components/map/CityMap3D';
import { AmbulanceSideSvg } from '../../components/characters/AmbulanceSideSvg';
import { SimChip } from '../../components/ui/SimChip';
import { useWeather } from '../../components/weather/WeatherProvider';
import { useDemoStore } from '../../components/demo/demoStore';
import { useConnectionStore } from '../../integration/connection/connectionStore';
import { useLiveReadStore } from '../../integration/store/liveReadStore';

gsap.registerPlugin(ScrollTrigger);

const PIPELINE_STEPS = [
  'Emergency call',
  'Eligibility filter',
  'Readiness + confidence',
  'Expected-time router',
  'Primary + backup',
  'Pre-alert',
  'Hospital reply',
  'Reassess until arrival',
];

export const LandingPage: React.FC = () => {
  const navigate = useNavigate();
  const rootRef = useRef<HTMLDivElement>(null);
  const reduceEffects = useUiStore((s) => s.reduceEffects);
  const { isRaining } = useWeather();
  const startDemo = useDemoStore((s) => s.startDemo);

  const hospitals = useSimStore((s) => s.hospitals);
  const assumptions = useSimStore((s) => s.assumptions);

  const goldenSnap = useCaseEvaluation('case-demo-01');
  const isLiveBackend = useConnectionStore((s) => s.isLiveBackend);
  const liveBenchmark = useLiveReadStore((s) => s.liveBenchmark);
  const localBenchProof = useMemo(
    () => runSeededBenchmark({ totalCases: 240, assumptions }),
    [assumptions],
  );
  const benchProof = isLiveBackend && liveBenchmark ? liveBenchmark : localBenchProof;

  const liveFeedCount = hospitals.filter((h) => h.feedStatus === 'live').length;
  const auraBench = benchProof.policies.find((p) => p.policy === 'aura');
  const nearestBench = benchProof.policies.find((p) => p.policy === 'nearest');

  useEffect(() => {
    const prefersReduced =
      reduceEffects ||
      (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    if (prefersReduced || !rootRef.current) return;

    const ctx = gsap.context(() => {
      gsap.from('.hero-word', {
        y: 36,
        opacity: 0,
        duration: 0.75,
        stagger: 0.12,
        ease: 'power3.out',
      });

      gsap.from('.split-reveal-card', {
        scrollTrigger: { trigger: '.split-section', start: 'top 85%', once: true },
        y: 22,
        duration: 0.55,
        ease: 'power2.out',
        clearProps: 'transform',
      });

      gsap.from('.fact-card', {
        scrollTrigger: { trigger: '.facts-grid', start: 'top 85%', once: true },
        y: 18,
        stagger: 0.06,
        duration: 0.45,
        clearProps: 'transform',
      });

      gsap.from('.flagship-card', {
        scrollTrigger: { trigger: '.flagship-grid', start: 'top 85%', once: true },
        scale: 0.96,
        stagger: 0.08,
        duration: 0.45,
        clearProps: 'transform',
      });
    }, rootRef);

    return () => ctx.revert();
  }, [reduceEffects]);

  const handleWatchDemo = () => {
    startDemo();
    navigate('/command');
  };

  return (
    <div ref={rootRef} className="w-full overflow-x-hidden">
      {/* 1. HERO SECTION */}
      <section className="relative min-h-[82vh] flex items-center justify-center px-4 sm:px-8 py-12 overflow-hidden">
        {/* Orbiting 3D Mumbai city backdrop (disabled cleanly when reduceEffects is active) */}
        {!reduceEffects && (
          <div className="absolute inset-0 opacity-30 pointer-events-none">
            <CityMap3D mode="hero" skipIntroFlyIn />
          </div>
        )}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(circle at 20% 25%, rgba(255,61,87,0.18), transparent 42%), radial-gradient(circle at 80% 70%, rgba(34,211,238,0.16), transparent 45%)',
          }}
        />

        <div className="relative z-10 max-w-6xl w-full mx-auto space-y-7">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full glass-card text-xs font-mono text-pulse">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Singularity 2.0 · PS-01 Golden-Hour Routing (Mumbai Edition)</span>
            <SimChip />
          </div>

          <h1 className="font-display text-4xl sm:text-6xl lg:text-7xl font-bold tracking-tight leading-[1.05]">
            <span className="hero-word inline-block mr-3 text-text">Trust</span>
            <span className="hero-word inline-block mr-3 text-gradient-emergency">Before</span>
            <span className="hero-word inline-block text-gradient-twin">Transport.</span>
          </h1>

          <p className="max-w-3xl text-base sm:text-lg text-muted leading-relaxed">
            Existing systems assume hospitals give perfect data. Mumbai does not.{' '}
            <strong className="text-text">AURA routes under uncertainty:</strong> it estimates which hospital can treat{' '}
            <em>this</em> patient when the ambulance <em>arrives</em>, says how sure it is, prepares the hospital, and keeps a backup ready.
          </p>

          {/* Animated SVG Ambulance driving across stylized Mumbai road */}
          <div className="relative h-20 rounded-2xl glass-card px-4 overflow-hidden flex items-end pb-2">
            <div className="absolute inset-x-0 bottom-3 border-b-2 border-dashed border-pulse/40" />
            <motion.div
              animate={reduceEffects ? undefined : { x: ['-10%', '92%'] }}
              transition={{ repeat: Infinity, duration: 9, ease: 'linear' }}
              className="relative z-10"
            >
              <AmbulanceSideSvg className="w-28 h-14" isRaining={isRaining} />
            </motion.div>
            <div className="ml-auto text-[10px] font-mono text-muted pb-1">
              Eastern Express → Parel Corridor (Illustrative)
            </div>
          </div>

          {/* Primary CTAs */}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleWatchDemo}
              className="inline-flex items-center gap-2 px-6 py-3.5 rounded-2xl bg-emergency text-white font-display font-bold text-sm shadow-glowEmergency hover:brightness-110 active:scale-95 transition-all"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>Watch the 3-minute demo</span>
            </button>
            <a
              href="#role-chooser"
              className="inline-flex items-center gap-2 px-5 py-3.5 rounded-2xl glass-luminous text-sm font-semibold text-text hover:text-pulse transition-colors"
            >
              <span>Choose your role</span>
              <ArrowRight className="w-4 h-4" />
            </a>
          </div>

          {/* Live Ticker Chips */}
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <div className="glass-card rounded-xl px-3 py-2 flex items-center gap-2">
              <span className="font-mono text-go font-bold tabular-nums">
                ⏱ Expected time saved: {goldenSnap.timeSavedVsNearestMin.toFixed(1)} min
              </span>
              <SimChip />
            </div>
            <div className="glass-card rounded-xl px-3 py-2 flex items-center gap-2">
              <span className="font-mono text-pulse font-bold tabular-nums">
                🏥 Hospitals tracked: {hospitals.length}
              </span>
              <SimChip />
            </div>
            <div className="glass-card rounded-xl px-3 py-2 flex items-center gap-2">
              <span className="font-mono text-text font-bold tabular-nums">
                📡 Feeds live: {liveFeedCount}/{hospitals.length}
              </span>
              <SimChip />
            </div>
          </div>
        </div>
      </section>

      <div className="max-w-6xl mx-auto px-4 sm:px-8 space-y-16 pb-16">
        {/* 2. THE NEAREST HOSPITAL IS NOT THE READY HOSPITAL */}
        <section className="split-section space-y-5">
          <div className="space-y-1">
            <span className="font-mono text-xs uppercase tracking-wider text-emergency">
              Why Distance Alone Fails
            </span>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-text">
              The nearest hospital is not the ready hospital.
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="split-reveal-card glass-card rounded-2xl p-6 border-emergency/45 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold text-emergency">NEAREST-FIRST ROUTING</span>
                <SimChip />
              </div>
              <h3 className="font-display text-xl font-bold text-text">Hospital A (Illustrative · ~4 km)</h3>
              <div className="p-3 rounded-xl bg-emergency/15 border border-emergency/40 flex items-start gap-2.5 text-xs">
                <XCircle className="w-5 h-5 text-emergency shrink-0" />
                <div>
                  <div className="font-bold text-emergency">Cath lab unconfirmed / unavailable → Redirect (+25 min)</div>
                  <div className="text-muted mt-0.5">40-min-old crew report · Readiness 37/100 · Expected treatment 50.8 min</div>
                </div>
              </div>
            </div>

            <div className="split-reveal-card glass-luminous rounded-2xl p-6 border-go/50 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold text-go">AURA EXPECTED-DELAY ROUTER</span>
                <SimChip />
              </div>
              <h3 className="font-display text-xl font-bold text-text">Hospital B (Illustrative · ~9 km)</h3>
              <div className="p-3 rounded-xl bg-go/15 border border-go/40 flex items-start gap-2.5 text-xs">
                <CheckCircle2 className="w-5 h-5 text-go shrink-0" />
                <div>
                  <div className="font-bold text-go">Cath lab confirmed 4m ago · Readiness 92/100</div>
                  <div className="text-muted mt-0.5">Backup Hospital C soft-held · Expected treatment 42.2 min (~8.6 min faster)</div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3. MUMBAI REALITY CARDS */}
        <section className="space-y-5">
          <div className="space-y-1">
            <span className="font-mono text-xs uppercase tracking-wider text-pulse">Mumbai EMS Reality</span>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-text">
              Built for Mumbai&apos;s traffic, monsoons, and fragmented feeds.
            </h2>
          </div>

          <div className="facts-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {MUMBAI_REALITY_FACTS.map((f) => (
              <div key={f.id} className="fact-card glass-card rounded-2xl p-4 space-y-2 flex flex-col justify-between">
                <div className="space-y-1.5">
                  <div className="font-display text-2xl font-bold text-pulse tabular-nums">{f.stat}</div>
                  <div className="font-semibold text-sm text-text">{f.label}</div>
                  <p className="text-xs text-muted leading-relaxed">{f.detail}</p>
                </div>
                <div className="text-[10px] font-mono text-muted/85 pt-2 border-t border-[var(--border-subtle)]">
                  {f.source}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 4. FIVE FLAGSHIP INNOVATIONS (with 6s looping mini-animations) */}
        <section className="space-y-5">
          <div className="space-y-1">
            <span className="font-mono text-xs uppercase tracking-wider text-twin">Five Core Innovations</span>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-text">
              Uncertainty-aware routing from call to handover.
            </h2>
          </div>

          <div className="flagship-grid grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
            {[
              {
                title: '1. Readiness Twin',
                desc: '0–100 score + separate confidence c = r·e^(−age/τ).',
                anim: (
                  <div className="h-12 rounded-xl bg-surface flex items-center justify-between px-3 text-xs font-mono">
                    <span className="text-go font-bold">92/100</span>
                    <motion.div
                      animate={reduceEffects ? undefined : { opacity: [1, 0.35, 1] }}
                      transition={{ repeat: Infinity, duration: 6 }}
                      className="text-pulse"
                    >
                      4m ago · High
                    </motion.div>
                  </div>
                ),
              },
              {
                title: '2. Expected-Delay Router',
                desc: 'Ranks by E[T], not distance; ETA range widens in rain.',
                anim: (
                  <div className="h-12 rounded-xl bg-surface flex flex-col justify-center px-3 gap-1 text-[10px] font-mono">
                    <div className="flex justify-between text-go"><span>#1 Hosp B</span><span>42.2m</span></div>
                    <div className="flex justify-between text-muted"><span>#2 Hosp A</span><span>50.8m</span></div>
                  </div>
                ),
              },
              {
                title: '3. Soft-Hold Mesh',
                desc: '10-min slot holds prevent double-booking bottlenecks.',
                anim: (
                  <div className="h-12 rounded-xl bg-surface flex items-center justify-around px-2 text-[10px] font-mono">
                    <span className="px-1.5 py-0.5 rounded bg-twin/25 text-twin">Held 10m</span>
                    <span className="px-1.5 py-0.5 rounded bg-emergency/25 text-emergency">Conflict!</span>
                  </div>
                ),
              },
              {
                title: '4. Twin-Lock Failover',
                desc: 'Pre-alerted confirmed backup + Point-of-No-Return.',
                anim: (
                  <div className="h-12 rounded-xl bg-surface flex items-center justify-between px-3 text-[10px] font-mono">
                    <span className="text-warn">🚩 Dadar TT</span>
                    <span className="text-twin">Backup C ✅</span>
                  </div>
                ),
              },
              {
                title: '5. Pre-Alert Passport',
                desc: 'Playbooks, Accept != Confirmed, DPDP-aligned tiers.',
                anim: (
                  <div className="h-12 rounded-xl bg-surface flex items-center justify-between px-3 text-[10px] font-mono">
                    <span className="text-go">🔓 15m · 5m</span>
                    <span className="text-muted">🔒 PII None</span>
                  </div>
                ),
              },
            ].map((card) => (
              <motion.div
                key={card.title}
                whileHover={reduceEffects ? undefined : { y: -4, scale: 1.01 }}
                className="flagship-card glass-luminous rounded-2xl p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <h3 className="font-display text-sm font-bold text-text">{card.title}</h3>
                  <p className="text-xs text-muted leading-snug">{card.desc}</p>
                </div>
                {card.anim}
              </motion.div>
            ))}
          </div>
        </section>

        {/* 5. ANIMATED PIPELINE EXPLAINER */}
        <section className="glass-card rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-text">Routing Under Uncertainty Pipeline</h2>
            <SimChip />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {PIPELINE_STEPS.map((step, i) => (
              <React.Fragment key={step}>
                <div className="px-3 py-1.5 rounded-xl bg-elevated border border-pulse/30 text-xs font-medium text-text">
                  {step}
                </div>
                {i < PIPELINE_STEPS.length - 1 && (
                  <ArrowRight className="w-3.5 h-3.5 text-pulse shrink-0" />
                )}
              </React.Fragment>
            ))}
          </div>
        </section>

        {/* 6. ROLE CHOOSER */}
        <section id="role-chooser" className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="font-mono text-xs uppercase tracking-wider text-go">Dedicated Rooms</span>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-text">Choose your role</h2>
            </div>
            <button
              type="button"
              onClick={handleWatchDemo}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-twin text-black font-bold text-xs hover:brightness-110"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>I&apos;m a judge: show me everything</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {[
              {
                to: '/crew',
                icon: <Ambulance className="w-6 h-6 text-emergency" />,
                title: '🚑 Ambulance Crew',
                desc: 'One-screen recommendation, big glove-ready buttons, offline tunnel mode.',
              },
              {
                to: '/command',
                icon: <Activity className="w-6 h-6 text-pulse" />,
                title: '🧑‍💼 Dispatcher',
                desc: 'Live 3D Mumbai city map, FLIP rankings, Explain panel & chaos cascades.',
              },
              {
                to: '/hospital',
                icon: <Building2 className="w-6 h-6 text-go" />,
                title: '🏥 Hospital ED',
                desc: 'Accept/Decline handshake separate from resource confirmations & privacy tiers.',
              },
              {
                to: '/track/demo-01',
                icon: <HeartHandshake className="w-6 h-6 text-twin" />,
                title: '👨‍👩‍👧 Family Link',
                desc: 'Calm destination and ETA countdown only — zero medical data shown.',
              },
            ].map((role) => (
              <Link
                key={role.to}
                to={role.to}
                className="glass-card rounded-2xl p-5 space-y-3 hover:border-pulse/50 transition-all group"
              >
                <div className="w-11 h-11 rounded-xl bg-elevated flex items-center justify-center">
                  {role.icon}
                </div>
                <div className="font-display text-base font-bold text-text group-hover:text-pulse">
                  {role.title}
                </div>
                <p className="text-xs text-muted leading-relaxed">{role.desc}</p>
                <div className="text-xs font-semibold text-pulse flex items-center gap-1 pt-1">
                  <span>Open</span>
                  <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-1" />
                </div>
              </Link>
            ))}
          </div>
        </section>

        {/* 7. PROOF STRIP FROM BENCHMARK ENGINE */}
        <section className="glass-luminous rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold text-text">
                Simulation Benchmark Snapshot ({benchProof.totalCases} synthetic emergencies)
              </h2>
              <p className="text-xs text-muted">
                Seeded simulation metrics — reduced expected time to treatment and fewer transfers (simulation result).
              </p>
            </div>
            <Link
              to="/benchmark"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-pulse text-black font-bold text-xs"
            >
              <FlaskConical className="w-3.5 h-3.5" />
              <span>See how we tested</span>
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-4 rounded-xl bg-elevated/70 border border-[var(--border-subtle)] space-y-1">
              <div className="flex justify-between text-muted">
                <span>Mean Time-to-Treat</span>
                <SimChip />
              </div>
              <div className="font-display text-2xl font-bold text-go tabular-nums">
                {auraBench?.meanTimeMin ?? '--'}m vs {nearestBench?.meanTimeMin ?? '--'}m
              </div>
              <div className="text-muted">AURA vs Nearest-First (simulation result)</div>
            </div>

            <div className="p-4 rounded-xl bg-elevated/70 border border-[var(--border-subtle)] space-y-1">
              <div className="flex justify-between text-muted">
                <span>P90 Tail Risk</span>
                <SimChip />
              </div>
              <div className="font-display text-2xl font-bold text-pulse tabular-nums">
                {auraBench?.p90TimeMin ?? '--'}m vs {nearestBench?.p90TimeMin ?? '--'}m
              </div>
              <div className="text-muted">90th percentile treatment time (simulation result)</div>
            </div>

            <div className="p-4 rounded-xl bg-elevated/70 border border-[var(--border-subtle)] space-y-1">
              <div className="flex justify-between text-muted">
                <span>Slot Conflicts</span>
                <SimChip />
              </div>
              <div className="font-display text-2xl font-bold text-twin tabular-nums">
                {auraBench?.bedConflicts ?? '--'} vs {nearestBench?.bedConflicts ?? '--'}
              </div>
              <div className="text-muted">Soft-Hold Mesh contention reduction (simulation result)</div>
            </div>
          </div>
        </section>

        {/* 8. SDGs & TEAM CREDIT */}
        <section className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-[var(--border-subtle)] text-xs text-muted">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-1 rounded-full bg-go/15 text-go font-mono font-bold">SDG 3 Primary</span>
            <span className="px-2.5 py-1 rounded-full bg-elevated text-text font-mono">SDG 9</span>
            <span className="px-2.5 py-1 rounded-full bg-elevated text-text font-mono">SDG 11</span>
            <span className="px-2.5 py-1 rounded-full bg-elevated text-text font-mono">SDG 17</span>
          </div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-go" />
            <span>K.C. College of Engineering &amp; Management Studies &amp; Research · Singularity 2.0</span>
          </div>
        </section>
      </div>
    </div>
  );
};
