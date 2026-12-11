import React from 'react';
import { AlertTriangle, CheckCircle2, Radio } from 'lucide-react';
import type { ConfidenceBand } from '../../engine/twin';

interface ConfidenceChipProps {
  band: ConfidenceBand;
  confidence?: number;
  className?: string;
}

/** Colour-blind-safe confidence badge pairing colour, icon, text, and border pattern. */
export const ConfidenceChip: React.FC<ConfidenceChipProps> = ({ band, confidence, className = '' }) => {
  const pct = confidence !== undefined ? ` (${Math.round(confidence * 100)}%)` : '';
  if (band === 'high') {
    return (
      <span
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border border-go/50 status-pattern-solid bg-go/10 text-go ${className}`}
      >
        <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>High{pct}</span>
      </span>
    );
  }
  if (band === 'medium') {
    return (
      <span
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border border-warn/60 status-pattern-dashed bg-warn/10 text-warn ${className}`}
      >
        <Radio className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>Medium{pct}</span>
      </span>
    );
  }
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border border-emergency/55 status-pattern-cross bg-emergency/10 text-emergency ${className}`}
    >
      <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
      <span>Low{pct}</span>
    </span>
  );
};
