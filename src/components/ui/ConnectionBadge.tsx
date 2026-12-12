import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshCw, ChevronDown } from 'lucide-react';
import { useConnectionStore } from '../../integration/connection/connectionStore';
import { connectionManager } from '../../integration/connection/ConnectionManager';

export const ConnectionBadge: React.FC = () => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  const state = useConnectionStore((s) => s.state);
  const isLive = useConnectionStore((s) => s.isLiveBackend);
  const lastEventAt = useConnectionStore((s) => s.lastEventAt);
  const lastSeq = useConnectionStore((s) => s.lastSeq);
  const latencyMs = useConnectionStore((s) => s.latencyMs);
  const seed = useConnectionStore((s) => s.seed);
  const degradationRung = useConnectionStore((s) => s.degradationRung);
  const chainTip = useConnectionStore((s) => s.chainTip);
  const chainVerified = useConnectionStore((s) => s.chainVerified);
  const chainCheckedCount = useConnectionStore((s) => s.chainCheckedCount);
  const canManualReconnect = useConnectionStore((s) => s.canManualReconnect);

  const label =
    state === 'LIVE'
      ? t('connection.live')
      : state === 'DEGRADED'
        ? t('connection.degraded')
        : state === 'RECONNECTING'
          ? t('connection.reconnecting')
          : state === 'OFFLINE'
            ? t('connection.offline')
            : state === 'CONNECTING'
              ? t('connection.connecting')
              : t('connection.fallbackSim');

  const toneClass =
    state === 'LIVE'
      ? 'bg-go/15 text-go border-go/40'
      : state === 'DEGRADED' || state === 'RECONNECTING'
        ? 'bg-warn/15 text-warn border-warn/40'
        : state === 'OFFLINE' || state === 'UNREACHABLE_BLOCKED'
          ? 'bg-emergency/15 text-emergency border-emergency/40'
          : 'bg-twin/15 text-twin border-twin/40';

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        data-testid="connection-badge"
        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium border transition-all min-h-[28px] ${toneClass}`}
        aria-expanded={open}
        title={isLive ? t('connection.bannerLive') : t('connection.bannerSim')}
      >
        <span className="whitespace-nowrap">{label}</span>
        <ChevronDown className="w-3 h-3 opacity-75" />
      </button>

      {open && (
        <div
          className="absolute right-0 mt-2 w-72 rounded-2xl bg-surface/95 backdrop-blur-xl border border-[var(--border-luminous)] p-3.5 shadow-2xl z-50 text-xs space-y-2.5"
          role="region"
          aria-label="Connection details"
        >
          <div className="text-[11px] font-semibold text-text leading-snug">
            {isLive ? t('connection.bannerLive') : t('connection.bannerSim')}
          </div>

          <div className="grid grid-cols-2 gap-1.5 text-[11px] font-mono bg-elevated/70 p-2 rounded-xl border border-[var(--border-subtle)]">
            <span className="text-muted">{t('connection.mode')}</span>
            <span className="text-right text-text">{state}</span>

            <span className="text-muted">{t('connection.seq')}</span>
            <span className="text-right text-pulse tabular-nums">#{lastSeq}</span>

            <span className="text-muted">{t('connection.latency')}</span>
            <span className="text-right text-text tabular-nums">{latencyMs !== null ? `${latencyMs}ms` : '—'}</span>

            <span className="text-muted">{t('connection.seed')}</span>
            <span className="text-right text-text tabular-nums">{seed ?? '—'}</span>

            <span className="text-muted">{t('connection.lastEvent')}</span>
            <span className="text-right text-text tabular-nums">
              {lastEventAt ? new Date(lastEventAt).toLocaleTimeString() : '—'}
            </span>

            <span className="text-muted">{t('connection.version')}</span>
            <span className="text-right text-text truncate">{degradationRung ?? 'local-sim'}</span>

            <span className="text-muted">{t('connection.chain')}</span>
            <span className="text-right text-go truncate">
              {chainVerified === true
                ? `✅ (${chainCheckedCount ?? 0})`
                : chainVerified === false
                  ? '⚠️ mismatch'
                  : chainTip
                    ? chainTip.slice(0, 8)
                    : '—'}
            </span>
          </div>

          {(canManualReconnect || !isLive) && (
            <button
              type="button"
              onClick={() => {
                void connectionManager.manualReconnect();
                setOpen(false);
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-pulse text-black font-semibold text-xs hover:brightness-110"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{t('connection.reconnectLive')}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
