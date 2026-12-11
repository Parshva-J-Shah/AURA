import React from 'react';
import { useTranslation } from 'react-i18next';

interface SimChipProps {
  label?: string;
  title?: string;
  className?: string;
}

/** Explicit marker attached to every simulated metric or model parameter. */
export const SimChip: React.FC<SimChipProps> = ({
  label,
  title = 'Simulated value generated from documented prototype schema (not live hospital data)',
  className = '',
}) => {
  const { t } = useTranslation();
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider border border-warn/40 bg-warn/10 text-warn select-none ${className}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-warn" aria-hidden="true" />
      {label ?? t('safety.simLabel')}
    </span>
  );
};
