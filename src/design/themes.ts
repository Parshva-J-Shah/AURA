import { create } from 'zustand';

export type ThemeMode = 'dark' | 'light';
export type TextScale = 'normal' | 'large';
export type WeatherMode = 'clear' | 'overcast' | 'heavyRain' | 'floodAlert';

const STORAGE_KEYS = {
  theme: 'aura:theme',
  reduceEffects: 'aura:reduce-effects',
  textScale: 'aura:text-scale',
  simpleMode: 'aura:simple-mode',
} as const;

function safeGetStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage failures in restricted browser modes
  }
}

function detectInitialTheme(): ThemeMode {
  const saved = safeGetStorage(STORAGE_KEYS.theme);
  if (saved === 'dark' || saved === 'light') return saved;
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches) {
    return 'light';
  }
  return 'dark';
}

function detectReducedMotion(): boolean {
  const saved = safeGetStorage(STORAGE_KEYS.reduceEffects);
  if (saved === 'true') return true;
  if (saved === 'false') return false;
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    return true;
  }
  return false;
}

export function applyDocumentThemeAttributes(
  theme: ThemeMode,
  reduceEffects: boolean,
  textScale: TextScale,
): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);
  root.setAttribute('data-reduce-effects', reduceEffects ? 'true' : 'false');
  root.setAttribute('data-text-scale', textScale);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', theme === 'dark' ? '#070B14' : '#F4F7FB');
  }
}

interface UiPreferencesState {
  theme: ThemeMode;
  reduceEffects: boolean;
  textScale: TextScale;
  simpleMode: boolean;
  weatherMode: WeatherMode;
  rainfallMmHr: number;
  leftRailCollapsed: boolean;
  commandPaletteOpen: boolean;
  onboardingOpen: boolean;
  setTheme: (theme: ThemeMode, origin?: { x: number; y: number }) => void;
  toggleTheme: (origin?: { x: number; y: number }) => void;
  toggleReduceEffects: () => void;
  setTextScale: (scale: TextScale) => void;
  toggleTextScale: () => void;
  toggleSimpleMode: () => void;
  setWeatherMode: (mode: WeatherMode) => void;
  setRainfallMmHr: (mm: number) => void;
  toggleLeftRail: () => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setOnboardingOpen: (open: boolean) => void;
}

const initialTheme = detectInitialTheme();
const initialReduceEffects = detectReducedMotion();
const initialTextScale: TextScale = safeGetStorage(STORAGE_KEYS.textScale) === 'large' ? 'large' : 'normal';
const initialSimpleMode = safeGetStorage(STORAGE_KEYS.simpleMode) === 'true';

applyDocumentThemeAttributes(initialTheme, initialReduceEffects, initialTextScale);

type DocumentWithTransition = Document & {
  startViewTransition?: (cb: () => void) => { finished: Promise<void> };
};

export const useUiStore = create<UiPreferencesState>((set, get) => ({
  theme: initialTheme,
  reduceEffects: initialReduceEffects,
  textScale: initialTextScale,
  simpleMode: initialSimpleMode,
  weatherMode: 'overcast',
  rainfallMmHr: 12,
  leftRailCollapsed: false,
  commandPaletteOpen: false,
  onboardingOpen: false,

  setTheme: (nextTheme, origin) => {
    const state = get();
    const doc = document as DocumentWithTransition;
    const commit = () => {
      safeSetStorage(STORAGE_KEYS.theme, nextTheme);
      applyDocumentThemeAttributes(nextTheme, state.reduceEffects, state.textScale);
      set({ theme: nextTheme });
    };

    if (
      origin &&
      !state.reduceEffects &&
      typeof doc.startViewTransition === 'function' &&
      !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      const root = document.documentElement;
      const maxX = Math.max(origin.x, window.innerWidth - origin.x);
      const maxY = Math.max(origin.y, window.innerHeight - origin.y);
      const radius = Math.hypot(maxX, maxY);
      root.style.setProperty('--theme-reveal-x', `${origin.x}px`);
      root.style.setProperty('--theme-reveal-y', `${origin.y}px`);
      root.style.setProperty('--theme-reveal-r', `${Math.ceil(radius)}px`);
      doc.startViewTransition(commit);
    } else {
      commit();
    }
  },

  toggleTheme: (origin) => {
    const next = get().theme === 'dark' ? 'light' : 'dark';
    get().setTheme(next, origin);
  },

  toggleReduceEffects: () => {
    const next = !get().reduceEffects;
    safeSetStorage(STORAGE_KEYS.reduceEffects, String(next));
    applyDocumentThemeAttributes(get().theme, next, get().textScale);
    set({ reduceEffects: next });
  },

  setTextScale: (textScale) => {
    safeSetStorage(STORAGE_KEYS.textScale, textScale);
    applyDocumentThemeAttributes(get().theme, get().reduceEffects, textScale);
    set({ textScale });
  },

  toggleTextScale: () => {
    const next: TextScale = get().textScale === 'normal' ? 'large' : 'normal';
    get().setTextScale(next);
  },

  toggleSimpleMode: () => {
    const next = !get().simpleMode;
    safeSetStorage(STORAGE_KEYS.simpleMode, String(next));
    set({ simpleMode: next });
  },

  setWeatherMode: (weatherMode) => {
    const defaultRain: Record<WeatherMode, number> = {
      clear: 0,
      overcast: 8,
      heavyRain: 58,
      floodAlert: 86,
    };
    set({ weatherMode, rainfallMmHr: defaultRain[weatherMode] });
  },

  setRainfallMmHr: (rainfallMmHr) => {
    const clamped = Math.max(0, Math.min(100, rainfallMmHr));
    const derived: WeatherMode =
      clamped >= 70 ? 'floodAlert' : clamped >= 35 ? 'heavyRain' : clamped >= 5 ? 'overcast' : 'clear';
    set({ rainfallMmHr: clamped, weatherMode: derived });
  },

  toggleLeftRail: () => set((s) => ({ leftRailCollapsed: !s.leftRailCollapsed })),
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  setOnboardingOpen: (onboardingOpen) => set({ onboardingOpen }),
}));
