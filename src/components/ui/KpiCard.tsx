import React, { useEffect, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Info } from 'lucide-react';
import { SimChip } from './SimChip';

interface KpiCardProps {
  title: string;
  value: string | number;
  unit?: string;
  delta?: string;
  deltaGood?: boolean;
  sim?: boolean;
  sparkline?: number[];
  formula?: string;
  definition?: string;
  sourceLabel?: string;
  flashKey?: string | number;
}

export const KpiCard: React.FC<KpiCardProps> = ({
  title,
  value,
  unit = '',
  delta,
  deltaGood = true,
  sim = true,
  sparkline = [42, 46, 44, 48, 43, 42],
  formula,
  definition,
  sourceLabel = 'Engine Store (SIM)',
  flashKey,
}) => {
  const [flipped, setFlipped] = useState(false);
  const [flashing, setFlashing] = useState(false);

  useEffect(() => {
    if (flashKey === undefined) return;
    setFlashing(true);
    const t = window.setTimeout(() => setFlashing(false), 900);
    return () => window.clearTimeout(t);
  }, [flashKey, value]);

  const minS = Math.min(...sparkline);
  const maxS = Math.max(...sparkline);
  const span = Math.max(1, maxS - minS);
  const points = sparkline
    .map((v, i) => {
      const x = (i / Math.max(1, sparkline.length - 1)) * 68;
      const y = 20 - ((v - minS) / span) * 16;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <button
      type="button"
      onClick={() => setFlipped((f) => !f)}
      className={`text-left glass-card rounded-xl p-3 transition-all hover:border-pulse/45 cursor-pointer w-full ${
        flashing ? 'aura-updated-flash' : ''
      }`}
      title="Click to inspect definition, formula, and source"
    >
      {!flipped ? (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11px] font-medium text-muted truncate">{title}</span>
            <div className="flex items-center gap-1 shrink-0">
              {sim && <SimChip />}
              <Info className="w-3 h-3 text-muted/70" aria-hidden="true" />
            </div>
          </div>

          <div className="flex items-end justify-between gap-2">
            <div className="flex items-baseline gap-1">
              <span className="font-display text-lg sm:text-xl font-bold tabular-nums text-text">
                {value}
              </span>
              {unit && <span className="text-xs font-mono text-muted">{unit}</span>}
            </div>

            <svg width="70" height="22" viewBox="0 0 70 22" className="shrink-0 opacity-85" aria-hidden="true">
              <polyline
                fill="none"
                stroke={deltaGood ? 'var(--pulse)' : 'var(--warn)'}
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={points}
              />
            </svg>
          </div>

          {delta && (
            <div
              className={`inline-flex items-center gap-0.5 text-[10px] font-mono ${
                deltaGood ? 'text-go' : 'text-warn'
              }`}
            >
              {deltaGood ? <ArrowDownRight className="w-3 h-3" /> : <ArrowUpRight className="w-3 h-3" />}
              <span>{delta}</span>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-1 text-[11px]">
          <div className="font-semibold text-pulse flex items-center justify-between">
            <span>{title}</span>
            <span className="text-[10px] font-mono text-muted">Click to flip</span>
          </div>
          {definition && <p className="text-muted leading-snug">{definition}</p>}
          {formula && (
            <div className="font-mono text-[10px] px-1.5 py-1 rounded bg-elevated text-text truncate">
              {formula}
            </div>
          )}
          <div className="text-[10px] text-muted">Source: {sourceLabel}</div>
        </div>
      )}
    </button>
  );
};
