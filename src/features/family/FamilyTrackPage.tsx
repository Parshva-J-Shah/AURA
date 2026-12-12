import React, { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Copy, MapPin, ShieldCheck } from 'lucide-react';
import { useSimStore } from '../../engine/store';
import { CityMap3D } from '../../components/map/CityMap3D';
import { FamilyAvatar } from '../../components/characters/FamilyAvatar';
import { AmbulanceSideSvg } from '../../components/characters/AmbulanceSideSvg';
import { SimChip } from '../../components/ui/SimChip';
import { useWeather } from '../../components/weather/WeatherProvider';
import { useConnectionStore } from '../../integration/connection/connectionStore';
import { useLiveReadStore } from '../../integration/store/liveReadStore';
import { auraClient } from '../../integration/api/client';
import type { FamilyTrackResponse } from '../../integration/guards/schemas';

/**
 * Calm, reassuring family tracking page.
 * Strictly zero medical data — shows destination and ETA only.
 */
export const FamilyTrackPage: React.FC = () => {
  const { token = 'demo-01' } = useParams<{ token: string }>();
  const { t } = useTranslation();
  const { isRaining } = useWeather();

  const cases = useSimStore((s) => s.cases);
  const hospitals = useSimStore((s) => s.hospitals);
  const ambulances = useSimStore((s) => s.ambulances);
  const evaluateCase = useSimStore((s) => s.evaluateCase);

  const [copied, setCopied] = useState(false);
  const isLiveBackend = useConnectionStore((s) => s.isLiveBackend);
  const evalGeneration = useLiveReadStore((s) => s.evalGeneration);
  const simTimeMin = useSimStore((s) => s.simTimeMin);
  const [liveTrack, setLiveTrack] = useState<FamilyTrackResponse | null>(null);

  useEffect(() => {
    if (!isLiveBackend) return;
    let cancelled = false;
    void auraClient
      .getFamilyTrack(token)
      .then((res) => {
        if (!cancelled) setLiveTrack(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isLiveBackend, token, evalGeneration, simTimeMin]);

  const targetCase = useMemo(
    () => cases.find((c) => c.tokenId === token || c.id === token) ?? cases[0],
    [cases, token],
  );
  const linkedAmb = useMemo(
    () => ambulances.find((a) => a.caseId === targetCase?.id) ?? ambulances[0],
    [ambulances, targetCase],
  );
  const evaluation = useMemo(() => evaluateCase(targetCase?.id), [evaluateCase, targetCase, hospitals]);

  const destHospital =
    hospitals.find((h) => h.id === targetCase?.primaryHospitalId) ??
    evaluation.twinLock.primary?.hospital ??
    hospitals[0];
  const destRanked = evaluation.ranked.find((r) => r.hospital.id === destHospital?.id);

  const arrived =
    isLiveBackend && liveTrack
      ? liveTrack.status === 'ARRIVED' || liveTrack.status === 'CLOSED'
      : targetCase?.state === 'ARRIVED' || targetCase?.state === 'CLOSED';
  const rawProgress =
    isLiveBackend && liveTrack ? liveTrack.ambulance_progress : linkedAmb?.progress ?? 0.35;
  const progressPct = arrived ? 100 : Math.max(12, Math.min(92, Math.round(rawProgress * 100)));
  const etaLow = isLiveBackend && liveTrack ? liveTrack.eta_range_min[0] : destRanked?.eta.rangeMin[0] ?? 22;
  const etaHigh = isLiveBackend && liveTrack ? liveTrack.eta_range_min[1] : destRanked?.eta.rangeMin[1] ?? 30;
  const destName = isLiveBackend && liveTrack ? liveTrack.destination.hospital_name : destHospital?.shortLabel ?? 'Hospital B';
  const destArea = isLiveBackend && liveTrack ? liveTrack.destination.area : destHospital?.area ?? 'Mumbai';
  const tokenDisplay = isLiveBackend && liveTrack ? liveTrack.token_id : targetCase?.tokenId ?? token;
  const shareUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/track/${targetCase?.tokenId ?? token}`
      : `/track/${token}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(true);
    }
  };

  return (
    <div className="p-4 sm:p-8 max-w-4xl w-full mx-auto space-y-5">
      {/* Calm Header & Privacy Shield */}
      <div className="glass-luminous rounded-3xl p-5 sm:p-7 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <FamilyAvatar arrived={arrived} label={t('family.heading')} />
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs uppercase tracking-wider text-go">
                  {t('family.heading')}
                </span>
                <SimChip />
              </div>
              <p className="text-sm font-medium text-text mt-0.5">
                {arrived ? t('family.statusArrived') : t('family.statusEnRoute')}
              </p>
            </div>
          </div>

          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-go/10 border border-go/35 text-go text-xs font-medium">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>{t('family.privacyNotice')}</span>
          </div>
        </div>

        {/* Giant ETA & Destination */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
          <div className="rounded-2xl p-4 bg-elevated/70 border border-[var(--border-subtle)] space-y-1">
            <div className="text-xs font-medium text-muted">{t('family.eta')}</div>
            <div className="font-display text-3xl sm:text-4xl font-bold text-pulse tabular-nums">
              {arrived
                ? '0 min'
                : `${etaLow}–${etaHigh} min`}
            </div>
            <div className="text-[11px] font-mono text-muted">
              Token #{tokenDisplay}
            </div>
          </div>

          <div className="rounded-2xl p-4 bg-elevated/70 border border-[var(--border-subtle)] space-y-1">
            <div className="text-xs font-medium text-muted">{t('family.destination')}</div>
            <div className="font-display text-xl sm:text-2xl font-bold text-text flex items-center gap-2">
              <MapPin className="w-5 h-5 text-go shrink-0" />
              <span>{destName}</span>
            </div>
            <div className="text-xs text-muted">{destArea}</div>
          </div>
        </div>

        {/* Friendly Progress Road with Animated Side-View Ambulance */}
        <div className="pt-3 space-y-2">
          <div className="relative h-16 flex items-end">
            <div className="absolute inset-x-0 bottom-2 h-2.5 rounded-full bg-elevated overflow-hidden border border-[var(--border-subtle)]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-go via-pulse to-pulse transition-all duration-700"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <div
              className="absolute bottom-2.5 -translate-x-1/2 transition-all duration-700"
              style={{ left: `${progressPct}%` }}
            >
              <AmbulanceSideSvg className="w-20 h-10" isRaining={isRaining} driving={!arrived} />
            </div>
          </div>
          <div className="flex items-center justify-between text-[11px] font-mono text-muted">
            <span>{isLiveBackend ? 'Active Transit Corridor' : targetCase?.locationName ?? 'Pickup Area'}</span>
            <span>{progressPct}%</span>
            <span>🏥 {destName}</span>
          </div>
        </div>
      </div>

      {/* Minimal Calm 2D Map + Share Link / QR */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-stretch">
        <div className="md:col-span-8 h-[360px] rounded-3xl overflow-hidden">
          <CityMap3D mode="family" caseId={targetCase?.id} skipIntroFlyIn />
        </div>

        <div className="md:col-span-4 glass-card rounded-3xl p-4 flex flex-col items-center justify-between gap-3 text-center">
          <div className="text-xs font-semibold text-text">{t('family.shareQr')}</div>
          <div className="p-3 rounded-2xl bg-white">
            <QRCodeSVG value={shareUrl} size={128} level="M" />
          </div>
          <button
            type="button"
            onClick={handleCopy}
            className="w-full min-h-[44px] rounded-xl bg-pulse/15 hover:bg-pulse/25 border border-pulse/40 text-pulse font-semibold text-xs flex items-center justify-center gap-1.5"
          >
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? t('family.copied') : t('family.copyLink')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
