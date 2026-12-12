import React, { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { connectionManager } from './connection/ConnectionManager';
import { useConnectionStore } from './connection/connectionStore';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, RefreshCw } from 'lucide-react';

export const BusProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const location = useLocation();
  const { t } = useTranslation();
  const connState = useConnectionStore((s) => s.state);
  const errorNote = useConnectionStore((s) => s.errorNote);

  useEffect(() => {
    connectionManager.start(location.pathname);
    // Start once on mount; route role updates handled below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    connectionManager.updateRouteRole(location.pathname);
  }, [location.pathname]);

  if (connState === 'UNREACHABLE_BLOCKED') {
    return (
      <>
        {children}
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-bg/85 backdrop-blur-md p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="aura-backend-unreachable-title"
        >
          <div className="glass-luminous rounded-2xl max-w-md w-full p-6 border border-emergency/45 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3 text-emergency">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h2 id="aura-backend-unreachable-title" className="font-display text-lg font-bold">
                {t('connection.unreachable')}
              </h2>
            </div>
            <p className="text-sm text-muted leading-relaxed">
              {t('connection.unreachableDesc')}
              {errorNote ? ` (${errorNote})` : ''}
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => void connectionManager.manualReconnect()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-pulse text-black font-semibold text-xs hover:brightness-110"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{t('connection.reconnectLive')}</span>
              </button>
              <button
                type="button"
                onClick={() => connectionManager.continueInLocalSimulation()}
                className="px-4 py-2 rounded-xl bg-elevated hover:bg-surface border border-[var(--border-subtle)] text-xs font-semibold text-text"
              >
                {t('connection.continueLocal')}
              </button>
            </div>
          </div>
        </div>
      </>
    );
  }

  return <>{children}</>;
};
