import React from 'react';
import { CloudRain, Volume2, VolumeX, Waves, X } from 'lucide-react';
import { useWeather } from './WeatherProvider';
import { SimChip } from '../ui/SimChip';

export const MonsoonBanner: React.FC = () => {
  const { isRaining, isFloodAlert, rainfallMmHr, rainAudioOn, toggleRainAudio, bannerDismissed, dismissBanner } =
    useWeather();

  if (!isRaining || bannerDismissed) return null;

  return (
    <div
      role="region"
      aria-label="Simulated monsoon weather alert"
      className={`relative z-20 px-4 py-2 border-b text-xs flex flex-wrap items-center justify-between gap-2 ${
        isFloodAlert
          ? 'bg-flood/15 border-flood/45 text-text'
          : 'bg-flood/10 border-flood/30 text-text'
      }`}
    >
      <div className="flex items-center gap-2 max-w-[1600px]">
        {isFloodAlert ? (
          <Waves className="w-4 h-4 text-flood shrink-0" />
        ) : (
          <CloudRain className="w-4 h-4 text-flood shrink-0" />
        )}
        <span className="font-medium">
          🌧️ Monsoon mode active (simulated, {rainfallMmHr} mm/h). Flood penalties applied to routes near BMC chronic spots.
        </span>
        <SimChip />
      </div>

      <div className="flex items-center gap-2 ml-auto">
        <button
          type="button"
          onClick={toggleRainAudio}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-elevated/80 hover:bg-elevated border border-[var(--border-subtle)] text-[11px] font-medium"
          title="Toggle optional ambient rain audio (synthesised, off by default)"
        >
          {rainAudioOn ? <Volume2 className="w-3.5 h-3.5 text-pulse" /> : <VolumeX className="w-3.5 h-3.5 text-muted" />}
          <span>{rainAudioOn ? 'Rain audio ON' : 'Rain audio OFF'}</span>
        </button>
        <button
          type="button"
          onClick={dismissBanner}
          aria-label="Dismiss monsoon banner"
          className="p-1 rounded-lg text-muted hover:text-text hover:bg-elevated"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
