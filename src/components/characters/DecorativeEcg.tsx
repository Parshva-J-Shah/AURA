import React from 'react';
import { useUiStore } from '../../design/themes';

interface DecorativeEcgProps {
  bpm?: number;
  className?: string;
}

/** Purely decorative pulsing ECG visual (never presented as live clinical telemetry). */
export const DecorativeEcg: React.FC<DecorativeEcgProps> = ({ bpm = 86, className = '' }) => {
  const reduceEffects = useUiStore((s) => s.reduceEffects);

  return (
    <div className={`rounded-xl px-3 py-2 bg-surface/80 border border-[var(--border-subtle)] flex items-center justify-between gap-3 ${className}`}>
      <div className="flex items-center gap-2 shrink-0">
        <span className={`w-2.5 h-2.5 rounded-full bg-emergency ${reduceEffects ? '' : 'animate-pulse'}`} />
        <div>
          <div className="font-mono text-xs font-bold tabular-nums text-text">{bpm} BPM</div>
          <div className="text-[9px] text-muted">Illustrative visual</div>
        </div>
      </div>
      <svg viewBox="0 0 180 34" className="w-full h-7 overflow-visible" aria-hidden="true">
        <path
          d="M0 20 L35 20 L44 14 L52 20 L62 20 L68 4 L75 30 L82 12 L88 20 L118 20 L127 14 L135 20 L180 20"
          fill="none"
          stroke="var(--go)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray={reduceEffects ? undefined : '180'}
        >
          {!reduceEffects && (
            <animate attributeName="stroke-dashoffset" from="180" to="0" dur="1.8s" repeatCount="indefinite" />
          )}
        </path>
      </svg>
    </div>
  );
};
