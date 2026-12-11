import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  Ambulance,
  BarChart3,
  Building2,
  CloudRain,
  Flame,
  FlaskConical,
  Globe,
  HeartHandshake,
  Home,
  Info,
  Languages,
  Moon,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  Waves,
} from 'lucide-react';
import { useUiStore, type WeatherMode } from '../design/themes';
import { setAppLanguage, type SupportedLang } from '../i18n';
import { CHAOS_ACTIONS } from '../engine/chaos';
import { useSimStore } from '../engine/store';

interface PaletteAction {
  id: string;
  group: 'pages' | 'controls' | 'languages' | 'chaos';
  label: string;
  keywords: string;
  shortcut?: string;
  icon: React.ReactNode;
  run: () => void;
}

export const CommandPalette: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const open = useUiStore((s) => s.commandPaletteOpen);
  const setOpen = useUiStore((s) => s.setCommandPaletteOpen);
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const setWeatherMode = useUiStore((s) => s.setWeatherMode);
  const toggleReduceEffects = useUiStore((s) => s.toggleReduceEffects);
  const toggleSimpleMode = useUiStore((s) => s.toggleSimpleMode);
  const toggleTextScale = useUiStore((s) => s.toggleTextScale);

  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(!useUiStore.getState().commandPaletteOpen);
      } else if (e.key === 'Escape' && useUiStore.getState().commandPaletteOpen) {
        e.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setOpen]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const actions = useMemo<PaletteAction[]>(() => {
    const go = (path: string) => () => {
      navigate(path);
      setOpen(false);
    };
    const setWeather = (mode: WeatherMode) => () => {
      setWeatherMode(mode);
      setOpen(false);
    };
    const setLang = (lang: SupportedLang) => () => {
      setAppLanguage(lang);
      setOpen(false);
    };

    return [
      { id: 'pg-landing', group: 'pages', label: t('nav.landing'), keywords: 'home story hero landing', icon: <Home className="w-4 h-4" />, run: go('/') },
      { id: 'pg-command', group: 'pages', label: t('nav.command'), keywords: 'dispatcher map command center', icon: <Activity className="w-4 h-4 text-pulse" />, run: go('/command') },
      { id: 'pg-crew', group: 'pages', label: t('nav.crew'), keywords: 'ambulance driver paramedic offline crew', icon: <Ambulance className="w-4 h-4 text-emergency" />, run: go('/crew') },
      { id: 'pg-hospital', group: 'pages', label: t('nav.hospital'), keywords: 'ed doctor console beds pre-alert hospital', icon: <Building2 className="w-4 h-4 text-go" />, run: go('/hospital') },
      { id: 'pg-family', group: 'pages', label: t('nav.family'), keywords: 'family track eta patient link', icon: <HeartHandshake className="w-4 h-4 text-twin" />, run: go('/track/demo-01') },
      { id: 'pg-analytics', group: 'pages', label: t('nav.analytics'), keywords: 'excel bi charts grid analytics', icon: <BarChart3 className="w-4 h-4 text-pulse" />, run: go('/analytics') },
      { id: 'pg-chaos', group: 'pages', label: t('nav.chaos'), keywords: 'chaos flood failure replay', icon: <Flame className="w-4 h-4 text-warn" />, run: go('/chaos') },
      { id: 'pg-benchmark', group: 'pages', label: t('nav.benchmark'), keywords: 'benchmark 1000 worker simulation', icon: <FlaskConical className="w-4 h-4 text-twin" />, run: go('/benchmark') },
      { id: 'pg-trust', group: 'pages', label: t('nav.trust'), keywords: 'dpdp privacy audit real simulated trust', icon: <ShieldCheck className="w-4 h-4 text-go" />, run: go('/trust') },
      { id: 'pg-impact', group: 'pages', label: t('nav.impact'), keywords: 'sdg city pack literature impact', icon: <Globe className="w-4 h-4 text-pulse" />, run: go('/impact') },
      { id: 'pg-about', group: 'pages', label: t('nav.about'), keywords: 'team college shortcuts about', icon: <Info className="w-4 h-4" />, run: go('/about') },

      {
        id: 'ctl-theme',
        group: 'controls',
        label: `${t('controls.theme.toggle')} (${theme === 'dark' ? t('controls.theme.light') : t('controls.theme.dark')})`,
        keywords: 'dark light night ops daylight clinic theme',
        icon: theme === 'dark' ? <Sun className="w-4 h-4 text-warn" /> : <Moon className="w-4 h-4 text-twin" />,
        run: () => {
          toggleTheme({ x: window.innerWidth / 2, y: 32 });
          setOpen(false);
        },
      },
      { id: 'ctl-w-clear', group: 'controls', label: `Weather → ${t('controls.weather.clear')}`, keywords: 'weather clear calm', icon: <Sun className="w-4 h-4 text-go" />, run: setWeather('clear') },
      { id: 'ctl-w-overcast', group: 'controls', label: `Weather → ${t('controls.weather.overcast')}`, keywords: 'weather overcast clouds', icon: <Sparkles className="w-4 h-4 text-muted" />, run: setWeather('overcast') },
      { id: 'ctl-w-rain', group: 'controls', label: `Weather → ${t('controls.weather.heavyRain')}`, keywords: 'weather monsoon heavy rain', icon: <CloudRain className="w-4 h-4 text-flood" />, run: setWeather('heavyRain') },
      { id: 'ctl-w-flood', group: 'controls', label: `Weather → ${t('controls.weather.floodAlert')}`, keywords: 'weather flood alert monsoon', icon: <Waves className="w-4 h-4 text-emergency" />, run: setWeather('floodAlert') },
      { id: 'ctl-reduce', group: 'controls', label: t('controls.reduceEffects'), keywords: 'motion reduce accessibility performance', icon: <Sparkles className="w-4 h-4" />, run: () => { toggleReduceEffects(); setOpen(false); } },
      { id: 'ctl-simple', group: 'controls', label: `${t('controls.simple')} / ${t('controls.pro')}`, keywords: 'simple pro mode toggle', icon: <Activity className="w-4 h-4" />, run: () => { toggleSimpleMode(); setOpen(false); } },
      { id: 'ctl-text', group: 'controls', label: `${t('controls.textSize')} (A+ / A−)`, keywords: 'font size large accessibility', icon: <Search className="w-4 h-4" />, run: () => { toggleTextScale(); setOpen(false); } },

      { id: 'lang-en', group: 'languages', label: 'English (EN)', keywords: 'english language en', icon: <Languages className="w-4 h-4" />, run: setLang('en') },
      { id: 'lang-hi', group: 'languages', label: 'हिंदी (Hindi)', keywords: 'hindi भाषा hi', icon: <Languages className="w-4 h-4" />, run: setLang('hi') },
      { id: 'lang-mr', group: 'languages', label: 'मराठी (Marathi)', keywords: 'marathi मराठी भाषा mr', icon: <Languages className="w-4 h-4" />, run: setLang('mr') },
      ...CHAOS_ACTIONS.map((c) => ({
        id: `chaos-${c.id}`,
        group: 'chaos' as const,
        label: `${c.emoji} Chaos: ${c.label}`,
        keywords: `chaos trigger simulation ${c.label} ${c.shortEffect}`,
        icon: <Flame className="w-4 h-4 text-emergency" />,
        run: () => {
          useSimStore.getState().triggerChaos(c.id);
          setOpen(false);
        },
      })),
    ];
  }, [navigate, setOpen, setWeatherMode, t, theme, toggleReduceEffects, toggleSimpleMode, toggleTextScale, toggleTheme]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter((a) => `${a.label} ${a.keywords}`.toLowerCase().includes(q));
  }, [actions, query]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIdx((i) => (filtered.length ? (i + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIdx((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0));
    } else if (e.key === 'Enter' && filtered[selectedIdx]) {
      e.preventDefault();
      filtered[selectedIdx].run();
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-black/55 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => setOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label={t('controls.searchShortcut')}
        >
          <motion.div
            className="glass-luminous w-full max-w-xl rounded-2xl overflow-hidden"
            initial={{ opacity: 0, scale: 0.96, y: -12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -8 }}
            transition={{ duration: 0.16 }}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={handleKeyDown}
          >
            <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[var(--border-subtle)]">
              <Search className="w-4 h-4 text-pulse shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('palette.placeholder')}
                className="w-full bg-transparent text-sm text-text placeholder:text-muted focus:outline-none"
                aria-label={t('palette.placeholder')}
              />
              <kbd className="hidden sm:inline-block rounded px-1.5 py-0.5 text-[10px] font-mono bg-elevated text-muted border border-[var(--border-subtle)]">
                ESC
              </kbd>
            </div>

            <div className="max-h-[58vh] overflow-y-auto p-2">
              {filtered.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted">{t('palette.noResults')}</p>
              ) : (
                filtered.map((item, idx) => {
                  const active = idx === selectedIdx;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={item.run}
                      onMouseEnter={() => setSelectedIdx(idx)}
                      className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left text-sm transition-colors ${
                        active ? 'bg-pulse/15 text-text border border-pulse/35' : 'text-text/90 hover:bg-elevated/70 border border-transparent'
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <span className="shrink-0">{item.icon}</span>
                        <span className="font-medium">{item.label}</span>
                      </span>
                      <span className="text-[11px] font-mono uppercase tracking-wider text-muted">
                        {item.group === 'chaos' ? 'Chaos Event' : t(`palette.groups.${item.group}`)}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
