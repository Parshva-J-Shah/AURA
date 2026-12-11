/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: ['class', '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        bg: 'var(--bg)',
        surface: 'var(--surface)',
        elevated: 'var(--elevated)',
        text: 'var(--text)',
        muted: 'var(--muted)',
        emergency: 'var(--emergency)',
        pulse: 'var(--pulse)',
        go: 'var(--go)',
        warn: 'var(--warn)',
        twin: 'var(--twin)',
        flood: 'var(--flood)',
      },
      fontFamily: {
        display: ['"Unbounded"', '"Noto Sans Devanagari"', 'system-ui', 'sans-serif'],
        sans: ['"Manrope"', '"Noto Sans Devanagari"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'monospace'],
        flourish: ['"Syne"', '"Unbounded"', 'sans-serif'],
      },
      boxShadow: {
        glass: 'var(--shadow-glass)',
        glowEmergency: '0 0 28px -4px color-mix(in srgb, var(--emergency) 45%, transparent)',
        glowPulse: '0 0 28px -4px color-mix(in srgb, var(--pulse) 45%, transparent)',
      },
    },
  },
  plugins: [],
};
