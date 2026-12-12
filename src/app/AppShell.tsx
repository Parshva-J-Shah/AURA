import React from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import {
  Activity,
  Ambulance,
  BarChart3,
  Building2,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudRain,
  Flame,
  FlaskConical,
  Globe,
  HeartHandshake,
  HelpCircle,
  Home,
  Info,
  Moon,
  Play,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  Waves,
} from 'lucide-react';
import { useUiStore, type WeatherMode } from '../design/themes';
import { setAppLanguage, type SupportedLang } from '../i18n';
import { SimChip } from '../components/ui/SimChip';
import { ConnectionBadge } from '../components/ui/ConnectionBadge';
import { ToastLayer } from '../components/ui/ToastLayer';
import { LivingBackground } from '../components/weather/LivingBackground';
import { MonsoonBanner } from '../components/weather/MonsoonBanner';
import { useSimStore } from '../engine/store';
import { useConnectionStore } from '../integration/connection/connectionStore';
import { liveCommands } from '../integration/commands/liveCommands';
import { useDemoStore } from '../components/demo/demoStore';
import { CommandPalette } from './CommandPalette';
import { useSearchParams } from 'react-router-dom';

interface AppShellProps {
  children: React.ReactNode;
}

const WEATHER_OPTIONS: { mode: WeatherMode; icon: React.ReactNode; key: string }[] = [
  { mode: 'clear', icon: <Sun className="w-3.5 h-3.5" />, key: 'clear' },
  { mode: 'overcast', icon: <Cloud className="w-3.5 h-3.5" />, key: 'overcast' },
  { mode: 'heavyRain', icon: <CloudRain className="w-3.5 h-3.5" />, key: 'heavyRain' },
  { mode: 'floodAlert', icon: <Waves className="w-3.5 h-3.5" />, key: 'floodAlert' },
];

export const AppShell: React.FC<AppShellProps> = ({ children }) => {
  const { t, i18n } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();

  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const weatherMode = useUiStore((s) => s.weatherMode);
  const rainfallMmHr = useUiStore((s) => s.rainfallMmHr);
  const setWeatherMode = useUiStore((s) => s.setWeatherMode);
  const setRainfallMmHr = useUiStore((s) => s.setRainfallMmHr);
  const simpleMode = useUiStore((s) => s.simpleMode);
  const toggleSimpleMode = useUiStore((s) => s.toggleSimpleMode);
  const textScale = useUiStore((s) => s.textScale);
  const toggleTextScale = useUiStore((s) => s.toggleTextScale);
  const reduceEffects = useUiStore((s) => s.reduceEffects);
  const toggleReduceEffects = useUiStore((s) => s.toggleReduceEffects);
  const leftRailCollapsed = useUiStore((s) => s.leftRailCollapsed);
  const toggleLeftRail = useUiStore((s) => s.toggleLeftRail);
  const setCommandPaletteOpen = useUiStore((s) => s.setCommandPaletteOpen);
  const setOnboardingOpen = useUiStore((s) => s.setOnboardingOpen);
  const startDemo = useDemoStore((s) => s.startDemo);
  const [searchParams] = useSearchParams();
  const isShotMode = searchParams.get('shot') === '1';

  const isLanding = location.pathname === '/';

  const navItems = [
    { to: '/', labelKey: 'nav.landing', icon: <Home className="w-4 h-4" /> },
    { to: '/command', labelKey: 'nav.command', icon: <Activity className="w-4 h-4" /> },
    { to: '/crew', labelKey: 'nav.crew', icon: <Ambulance className="w-4 h-4" /> },
    { to: '/hospital', labelKey: 'nav.hospital', icon: <Building2 className="w-4 h-4" /> },
    { to: '/track/demo-01', labelKey: 'nav.family', icon: <HeartHandshake className="w-4 h-4" /> },
    { to: '/analytics', labelKey: 'nav.analytics', icon: <BarChart3 className="w-4 h-4" /> },
    { to: '/chaos', labelKey: 'nav.chaos', icon: <Flame className="w-4 h-4" /> },
    { to: '/benchmark', labelKey: 'nav.benchmark', icon: <FlaskConical className="w-4 h-4" /> },
    { to: '/trust', labelKey: 'nav.trust', icon: <ShieldCheck className="w-4 h-4" /> },
    { to: '/impact', labelKey: 'nav.impact', icon: <Globe className="w-4 h-4" /> },
    { to: '/about', labelKey: 'nav.about', icon: <Info className="w-4 h-4" /> },
  ];

  const handleThemeClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    toggleTheme({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
  };

  const handleReset = () => {
    useSimStore.getState().resetScenario();
    navigate('/command');
  };

  return (
    <div className="min-h-screen flex flex-col bg-bg text-text noise-surface relative">
      <LivingBackground />
      {/* Top Global Command Bar */}
      <header className="sticky top-0 z-40 glass-card border-b border-[var(--border-subtle)] px-3 sm:px-5 py-2">
        <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-2">
          {/* Brand + persistent safety badge */}
          <div className="flex items-center gap-3 min-w-0">
            <NavLink to="/" className="flex items-center gap-2.5 group focus-visible:outline-none shrink-0">
              <div className="w-8 h-8 rounded-xl bg-elevated border border-pulse/35 flex items-center justify-center shadow-glowPulse transition-transform group-hover:scale-105">
                <span className="font-display font-bold text-sm text-gradient-twin">A</span>
              </div>
              <div className="leading-tight">
                <div className="flex items-center gap-1.5">
                  <span className="font-display font-bold tracking-wide text-sm">{t('brand.name')}</span>
                  <span className="hidden md:inline-block text-[10px] font-mono text-pulse">PS-01 · MUMBAI</span>
                </div>
                <p className="text-[10px] text-muted hidden sm:block">{t('brand.tagline')}</p>
              </div>
            </NavLink>

            <div
              className="hidden md:inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium bg-go/10 text-go border border-go/30 shrink-0"
              role="status"
            >
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>{t('safety.decisionSupport')}</span>
            </div>
          </div>

          {/* Right Controls */}
          <div className="flex items-center flex-wrap gap-1.5 w-full sm:w-auto justify-between sm:justify-end">
            {/* 4-state Weather Switch + Rainfall SIM */}
            <div
              className="inline-flex items-center gap-0.5 rounded-xl p-0.5 bg-elevated/80 border border-[var(--border-subtle)]"
              role="group"
              aria-label="Simulated weather selector"
            >
              {WEATHER_OPTIONS.map((opt) => {
                const active = weatherMode === opt.mode;
                const defaultRainByMode: Record<WeatherMode, number> = {
                  clear: 0,
                  overcast: 8,
                  heavyRain: 58,
                  floodAlert: 86,
                };
                return (
                  <button
                    key={opt.mode}
                    type="button"
                    onClick={() => {
                      if (useConnectionStore.getState().isLiveBackend) {
                        void liveCommands.setWeather(opt.mode, defaultRainByMode[opt.mode]);
                      } else {
                        setWeatherMode(opt.mode);
                      }
                    }}
                    title={t(`controls.weather.${opt.key}`)}
                    aria-pressed={active}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium transition-all min-h-[30px] ${
                      active
                        ? opt.mode === 'floodAlert'
                          ? 'bg-emergency/20 text-emergency border border-emergency/40'
                          : opt.mode === 'heavyRain'
                            ? 'bg-flood/20 text-flood border border-flood/40'
                            : 'bg-pulse/15 text-pulse border border-pulse/35'
                        : 'text-muted hover:text-text border border-transparent'
                    }`}
                  >
                    {opt.icon}
                    <span className="hidden xl:inline">{t(`controls.weather.${opt.key}`)}</span>
                  </button>
                );
              })}
              <div className="hidden sm:flex items-center gap-1.5 pl-1.5 pr-1 border-l border-[var(--border-subtle)]">
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={rainfallMmHr}
                  onChange={(e) => {
                    const mm = Number(e.target.value);
                    if (useConnectionStore.getState().isLiveBackend) {
                      const modeForRain: WeatherMode =
                        mm >= 70 ? 'floodAlert' : mm >= 35 ? 'heavyRain' : mm >= 5 ? 'overcast' : 'clear';
                      useUiStore.setState({ rainfallMmHr: mm });
                      void liveCommands.setWeather(modeForRain, mm);
                    } else {
                      setRainfallMmHr(mm);
                    }
                  }}
                  aria-label={t('controls.weather.rainfall')}
                  className="w-12 accent-[var(--flood)] cursor-pointer"
                />
                <span className="font-mono text-[11px] tabular-nums text-muted w-10 text-right">
                  {rainfallMmHr}mm
                </span>
                <SimChip />
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {/* Command Palette trigger */}
              <button
                type="button"
                onClick={() => setCommandPaletteOpen(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-elevated/80 hover:bg-elevated border border-[var(--border-subtle)] text-xs text-muted hover:text-text min-h-[36px]"
                title="Command Palette (Ctrl/Cmd+K)"
              >
                <Search className="w-3.5 h-3.5" />
                <span className="hidden xl:inline font-mono text-[11px]">Ctrl+K</span>
              </button>

              {/* Language Switcher */}
              <div
                className="inline-flex items-center rounded-xl p-0.5 bg-elevated/80 border border-[var(--border-subtle)]"
                role="group"
                aria-label={t('controls.language')}
              >
                {(['en', 'hi', 'mr'] as SupportedLang[]).map((lang) => {
                  const active = i18n.language === lang;
                  const label = lang === 'en' ? 'EN' : lang === 'hi' ? 'हि' : 'म';
                  return (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => setAppLanguage(lang)}
                      aria-pressed={active}
                      className={`px-2 py-1 rounded-lg text-xs font-semibold min-h-[30px] transition-colors ${
                        active ? 'bg-pulse/20 text-pulse' : 'text-muted hover:text-text'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              {/* Theme Morph Switch */}
              <button
                type="button"
                onClick={handleThemeClick}
                aria-label={t('controls.theme.toggle')}
                title={`${t('controls.theme.toggle')} (${theme === 'dark' ? t('controls.theme.dark') : t('controls.theme.light')})`}
                className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-elevated/80 hover:bg-elevated border border-[var(--border-subtle)] text-text transition-transform active:scale-95"
              >
                <motion.span
                  key={theme}
                  initial={{ rotate: -45, scale: 0.7, opacity: 0 }}
                  animate={{ rotate: 0, scale: 1, opacity: 1 }}
                  transition={{ duration: 0.2 }}
                >
                  {theme === 'dark' ? <Moon className="w-4 h-4 text-twin" /> : <Sun className="w-4 h-4 text-warn" />}
                </motion.span>
              </button>

              {/* Backend Connection Badge */}
              <ConnectionBadge />

              {/* Demo CTA */}
              <button
                type="button"
                onClick={() => {
                  startDemo();
                  navigate('/command');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emergency text-white font-semibold text-xs shadow-glowEmergency hover:brightness-110 active:scale-95 transition-all min-h-[36px]"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>{t('controls.demo')}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Secondary Room Navigation & Accessibility Strip */}
        <div className="max-w-[1600px] mx-auto mt-1.5 pt-1.5 border-t border-[var(--border-subtle)] flex flex-wrap md:flex-nowrap items-center justify-between gap-2 text-xs">
          <nav aria-label="Primary navigation" className="flex items-center gap-1 overflow-x-auto min-w-0 w-full md:w-auto md:flex-1 pb-0.5">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg whitespace-nowrap min-h-[32px] transition-colors shrink-0 ${
                    isActive
                      ? 'bg-pulse/15 text-pulse border border-pulse/35'
                      : 'text-muted hover:text-text bg-elevated/50 border border-transparent'
                  }`
                }
              >
                {item.icon}
                <span>{t(item.labelKey)}</span>
              </NavLink>
            ))}
          </nav>

          <div className="flex items-center gap-2 md:hidden text-go text-[11px] font-medium">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>{t('safety.decisionSupport')}</span>
          </div>

          <div className="flex items-center gap-1.5 ml-auto">
            <button
              type="button"
              onClick={toggleSimpleMode}
              className={`px-2 py-1 rounded-lg border text-[11px] font-medium min-h-[28px] transition-colors ${
                simpleMode ? 'bg-twin/20 text-twin border-twin/40' : 'bg-elevated/70 text-muted border-[var(--border-subtle)] hover:text-text'
              }`}
            >
              {simpleMode ? t('controls.simple') : t('controls.pro')}
            </button>
            <button
              type="button"
              onClick={toggleTextScale}
              aria-label={t('controls.textSize')}
              className="px-2 py-1 rounded-lg bg-elevated/70 border border-[var(--border-subtle)] text-[11px] font-mono text-muted hover:text-text min-h-[28px]"
            >
              {textScale === 'large' ? 'A−' : 'A+'}
            </button>
            <button
              type="button"
              onClick={toggleReduceEffects}
              aria-pressed={reduceEffects}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] min-h-[28px] ${
                reduceEffects ? 'bg-warn/15 text-warn border-warn/40' : 'bg-elevated/70 text-muted border-[var(--border-subtle)] hover:text-text'
              }`}
            >
              <Sparkles className="w-3 h-3" />
              <span className="hidden sm:inline">{t('controls.reduceEffects')}</span>
            </button>
            <button
              type="button"
              onClick={() => setOnboardingOpen(true)}
              title={t('controls.tour')}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-elevated/70 border border-[var(--border-subtle)] text-[11px] text-muted hover:text-text min-h-[28px]"
            >
              <HelpCircle className="w-3 h-3" />
              <span className="sr-only sm:not-sr-only">?</span>
            </button>
            <button
              type="button"
              onClick={handleReset}
              title={t('controls.resetDemo')}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-elevated/70 border border-[var(--border-subtle)] text-[11px] text-muted hover:text-text min-h-[28px]"
            >
              <RotateCcw className="w-3 h-3" />
              <span className="hidden sm:inline">{t('controls.resetDemo')}</span>
            </button>
          </div>
        </div>
      </header>

      <MonsoonBanner />

      {/* Main Layout: optional collapsible left rail on app pages (hidden in ?shot=1) */}
      <div className={`flex-1 flex relative z-10 w-full mx-auto ${isShotMode ? 'max-w-[1440px] aspect-video' : 'max-w-[1600px]'}`}>
        {!isLanding && !isShotMode && (
          <aside
            aria-label="Workspace navigation"
            className={`hidden lg:flex flex-col shrink-0 border-r border-[var(--border-subtle)] bg-surface/65 backdrop-blur-md transition-all duration-200 ${
              leftRailCollapsed ? 'w-16' : 'w-52'
            }`}
          >
            <div className="flex items-center justify-end p-2 border-b border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={toggleLeftRail}
                aria-label={leftRailCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                className="p-1.5 rounded-lg text-muted hover:text-text hover:bg-elevated"
              >
                {leftRailCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
              </button>
            </div>
            <nav className="p-2 space-y-1 flex-1">
              {navItems.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  title={t(item.labelKey)}
                  className={({ isActive }) =>
                    `flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors min-h-[40px] ${
                      isActive
                        ? 'bg-pulse/15 text-pulse border border-pulse/35'
                        : 'text-muted hover:text-text hover:bg-elevated/75 border border-transparent'
                    } ${leftRailCollapsed ? 'justify-center' : ''}`
                  }
                >
                  <span className="shrink-0">{item.icon}</span>
                  {!leftRailCollapsed && <span className="truncate">{t(item.labelKey)}</span>}
                </NavLink>
              ))}
            </nav>
          </aside>
        )}

        <main className="flex-1 min-w-0 flex flex-col">{children}</main>
      </div>

      {/* Global Mandatory Real-vs-Simulated Footer */}
      <footer className="relative z-10 border-t border-[var(--border-subtle)] bg-surface/80 backdrop-blur-md px-4 sm:px-6 py-3 text-xs text-muted">
        <div className="max-w-[1600px] mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-display font-semibold text-text">{t('brand.name')}</span>
            <span>·</span>
            <span className="text-pulse font-medium">{t('brand.tagline')}</span>
            <span>·</span>
            <span>{t('safety.footerDisclaimer')}</span>
          </div>
          <div className="text-[11px] font-mono shrink-0">
            K.C. College of Engineering &amp; Management Studies &amp; Research · Singularity 2.0
          </div>
        </div>
      </footer>

      <CommandPalette />
      <ToastLayer />
    </div>
  );
};
