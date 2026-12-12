import React from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, ShieldAlert, X } from 'lucide-react';
import { useLiveReadStore } from '../../integration/store/liveReadStore';
import { liveCommands } from '../../integration/commands/liveCommands';

export const HoldConflictBanner: React.FC = () => {
  const conflict = useLiveReadStore((s) => s.lastConflict409);
  const dismiss = useLiveReadStore((s) => s.setLastConflict409);

  if (!conflict) return null;

  return (
    <motion.div
      initial={{ x: -10, opacity: 0 }}
      animate={{ x: [0, -8, 8, -5, 5, 0], opacity: 1 }}
      transition={{ duration: 0.45 }}
      data-testid="hold-conflict-banner"
      role="alert"
      className="rounded-2xl p-3.5 bg-emergency/15 border-2 border-emergency/70 text-xs space-y-2.5 shadow-lg"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-emergency shrink-0 mt-0.5" />
          <div>
            <div className="font-display font-bold text-emergency">
              Soft-Hold Slot Conflict (409)
            </div>
            <p className="text-text mt-0.5">{conflict.reason}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => dismiss(null)}
          aria-label="Dismiss conflict notice"
          className="p-1 rounded-lg text-muted hover:text-text"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {conflict.nextBest.slice(0, 3).map((alt) => (
          <button
            key={alt.hospitalId}
            type="button"
            onClick={() => {
              void liveCommands.overridePrimaryHospital(
                conflict.caseId,
                alt.hospitalId,
                'Selected next-best alternative after 409 soft-hold conflict',
              );
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-go text-black font-semibold text-[11px] hover:brightness-110"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>
              Switch → {alt.shortLabel}
              {alt.expectedTimeMin !== undefined ? ` (${alt.expectedTimeMin.toFixed(1)}m)` : ''}
            </span>
          </button>
        ))}

        {conflict.overrideAllowed && (
          <button
            type="button"
            onClick={() => {
              void liveCommands.acquireHoldWithConflictCheck({
                caseId: conflict.caseId,
                hospitalId: conflict.hospitalId,
                resource: conflict.resource as 'cathLab',
                override: true,
                overrideReason: 'Dispatcher override on contested slot',
              });
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-surface border border-emergency/50 text-emergency font-semibold text-[11px] hover:bg-emergency/10"
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>Dispatcher override</span>
          </button>
        )}
      </div>
    </motion.div>
  );
};
