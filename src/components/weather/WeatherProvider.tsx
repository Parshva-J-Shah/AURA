import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useUiStore, type WeatherMode } from '../../design/themes';

interface WeatherContextValue {
  weatherMode: WeatherMode;
  rainfallMmHr: number;
  isRaining: boolean;
  isFloodAlert: boolean;
  rainAudioOn: boolean;
  toggleRainAudio: () => void;
  bannerDismissed: boolean;
  dismissBanner: () => void;
}

const WeatherContext = createContext<WeatherContextValue | null>(null);

export const WeatherProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const weatherMode = useUiStore((s) => s.weatherMode);
  const rainfallMmHr = useUiStore((s) => s.rainfallMmHr);
  const [rainAudioOn, setRainAudioOn] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const gainRef = useRef<GainNode | null>(null);

  const isRaining = weatherMode === 'heavyRain' || weatherMode === 'floodAlert';
  const isFloodAlert = weatherMode === 'floodAlert';

  // Reset banner dismissal when transitioning back into monsoon mode
  useEffect(() => {
    if (isRaining) {
      setBannerDismissed(false);
    }
  }, [weatherMode, isRaining]);

  // Reflect monsoon/flood mode on document root for subtle wet-glass card sheen
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.setAttribute('data-weather', weatherMode);
  }, [weatherMode]);

  // Synthesised ambient monsoon rain via WebAudio (no audio files required, OFF by default)
  useEffect(() => {
    const stopAudio = () => {
      if (gainRef.current && audioCtxRef.current) {
        gainRef.current.gain.setTargetAtTime(0, audioCtxRef.current.currentTime, 0.25);
      }
    };

    if (!rainAudioOn || !isRaining || typeof window === 'undefined') {
      stopAudio();
      return;
    }

    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;

    if (!audioCtxRef.current) {
      const ctx = new Ctx();
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.95 * b2 + white * 0.048;
        output[i] = (b0 + b1 + b2 + white * 0.05) * 0.16;
      }

      const source = ctx.createBufferSource();
      source.buffer = noiseBuffer;
      source.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1100;

      const gain = ctx.createGain();
      gain.gain.value = 0;

      source.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      source.start();

      audioCtxRef.current = ctx;
      gainRef.current = gain;
    }

    if (audioCtxRef.current.state === 'suspended') {
      void audioCtxRef.current.resume();
    }
    if (gainRef.current) {
      const targetVol = Math.min(0.18, 0.06 + (rainfallMmHr / 100) * 0.1);
      gainRef.current.gain.setTargetAtTime(targetVol, audioCtxRef.current.currentTime, 0.4);
    }

    const onVisibility = () => {
      if (document.hidden && gainRef.current && audioCtxRef.current) {
        gainRef.current.gain.setTargetAtTime(0, audioCtxRef.current.currentTime, 0.1);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      stopAudio();
    };
  }, [rainAudioOn, isRaining, rainfallMmHr]);

  return (
    <WeatherContext.Provider
      value={{
        weatherMode,
        rainfallMmHr,
        isRaining,
        isFloodAlert,
        rainAudioOn,
        toggleRainAudio: () => setRainAudioOn((v) => !v),
        bannerDismissed,
        dismissBanner: () => setBannerDismissed(true),
      }}
    >
      {children}
    </WeatherContext.Provider>
  );
};

export function useWeather(): WeatherContextValue {
  const ctx = useContext(WeatherContext);
  if (!ctx) throw new Error('useWeather must be used inside WeatherProvider');
  return ctx;
}
