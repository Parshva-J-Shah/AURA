import React from 'react';
import { SimChip } from './SimChip';

interface FormulaBarProps {
  cellRef: string;
  formula: string;
  valuePreview: string;
}

/** Excel-style fx formula bar displaying the active cell or KPI equation. */
export const FormulaBar: React.FC<FormulaBarProps> = ({ cellRef, formula, valuePreview }) => {
  return (
    <div className="glass-card rounded-xl px-3 py-1.5 flex flex-wrap items-center gap-2 text-xs border border-[var(--border-subtle)]">
      <div className="px-2 py-0.5 rounded bg-elevated font-mono text-[11px] font-bold text-pulse border border-[var(--border-subtle)] min-w-[54px] text-center">
        {cellRef}
      </div>
      <div className="font-mono font-bold text-twin italic px-1 select-none">fx</div>
      <div className="flex-1 min-w-[200px] font-mono text-[11px] sm:text-xs text-text truncate">
        {formula}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <span className="font-mono text-[11px] text-go font-semibold tabular-nums">
          = {valuePreview}
        </span>
        <SimChip />
      </div>
    </div>
  );
};
