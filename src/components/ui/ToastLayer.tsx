import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useSimStore } from '../../engine/store';

export const ToastLayer: React.FC = () => {
  const toasts = useSimStore((s) => s.toasts);
  const dismissToast = useSimStore((s) => s.dismissToast);

  useEffect(() => {
    if (toasts.length === 0) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      for (const toast of useSimStore.getState().toasts) {
        if (now - toast.createdAt > 5500) {
          dismissToast(toast.id);
        }
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [dismissToast, toasts.length]);

  const iconFor = (severity: 'info' | 'success' | 'warn' | 'critical') => {
    if (severity === 'success') return <CheckCircle2 className="w-4 h-4 text-go shrink-0" />;
    if (severity === 'warn') return <AlertTriangle className="w-4 h-4 text-warn shrink-0" />;
    if (severity === 'critical') return <XCircle className="w-4 h-4 text-emergency shrink-0" />;
    return <Info className="w-4 h-4 text-pulse shrink-0" />;
  };

  return (
    <div
      className="fixed bottom-16 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none px-2 sm:px-0"
      aria-live="polite"
      aria-atomic="false"
    >
      <AnimatePresence>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, x: 24, scale: 0.95 }}
            transition={{ duration: 0.2 }}
            role="status"
            className={`pointer-events-auto glass-luminous rounded-xl px-3.5 py-2.5 flex items-start gap-2.5 border ${
              toast.severity === 'critical'
                ? 'border-emergency/50'
                : toast.severity === 'warn'
                  ? 'border-warn/50'
                  : toast.severity === 'success'
                    ? 'border-go/50'
                    : 'border-pulse/40'
            }`}
          >
            <div className="mt-0.5">{iconFor(toast.severity)}</div>
            <div className="flex-1 min-w-0">
              <div className="text-xs font-semibold text-text">{toast.title}</div>
              <div className="text-[11px] text-muted mt-0.5 leading-snug">{toast.detail}</div>
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
              className="text-muted hover:text-text p-1 rounded-md shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
};
