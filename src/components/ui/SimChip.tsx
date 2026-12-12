import React from 'react';
import { useTranslation } from 'react-i18next';

interface SimChipProps {
  label?: string;
  title?: string;
  provenance?: 'real' | 'simulated' | 'assumption' | 'derived';
  className?: string;
}

/** Explicit marker attached to every simulated metric or real reference dataset. */
export const SimChip: React.FC<SimChipProps> = ({
  label,
  title = 'Simulated value generated from documented prototype schema (not live hospital data)',
  provenance,
  className = '',
}) => {
  const { t } = useTranslation();
  const isReal = provenance === 'real';
  return (
    <span
      title={isReal ? 'Verified reference dataset (OpenStreetMap / BMC list)' : title}
      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider border select-none ${
        isReal
          ? 'border-go/40 bg-go/10 text-go'
          : 'border-warn/40 bg-warn/10 text-warn'
      } ${className}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${isReal ? 'bg-go' : 'bg-warn'}`} aria-hidden="true" />
      {label ?? (isReal ? 'REAL' : t('safety.simLabel'))}
    </span>
  );
};
