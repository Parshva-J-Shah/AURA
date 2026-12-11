import React from 'react';
import type { Ambulance, FloodSpot, Hospital } from '../../engine/schemas';
import type { LngLat } from '../../data/routes/mumbaiRoutes';
import { SimChip } from '../ui/SimChip';

interface MumbaiFallbackSvgProps {
  hospitals: Hospital[];
  floodSpots: FloodSpot[];
  ambulances: Ambulance[];
  primaryRoute: LngLat[];
  backupRoute: LngLat[];
  selectedHospitalId: string;
  isRaining: boolean;
  onSelectHospital?: (id: string) => void;
  reason?: string;
}

const BOUNDS = {
  minLng: 72.79,
  maxLng: 72.97,
  minLat: 18.96,
  maxLat: 19.19,
};

function project(lng: number, lat: number): [number, number] {
  const x = ((lng - BOUNDS.minLng) / (BOUNDS.maxLng - BOUNDS.minLng)) * 760 + 20;
  const y = (1 - (lat - BOUNDS.minLat) / (BOUNDS.maxLat - BOUNDS.minLat)) * 820 + 40;
  return [x, y];
}

function toPolyline(coords: LngLat[]): string {
  return coords.map(([lng, lat]) => project(lng, lat).join(',')).join(' ');
}

/** Interactive 2D SVG Mumbai basemap fallback when WebGL or tiles are unavailable. */
export const MumbaiFallbackSvg: React.FC<MumbaiFallbackSvgProps> = ({
  hospitals,
  floodSpots,
  ambulances,
  primaryRoute,
  backupRoute,
  selectedHospitalId,
  isRaining,
  onSelectHospital,
  reason = '2D SVG fallback active (WebGL or tiles unavailable)',
}) => {
  return (
    <div className="relative w-full h-full bg-[#050914] overflow-hidden rounded-2xl border border-[var(--border-subtle)]">
      <div className="absolute top-3 left-3 z-10 glass-card rounded-xl px-3 py-1.5 text-[11px] flex items-center gap-2 text-warn">
        <span>{reason}</span>
        <SimChip />
      </div>

      <svg viewBox="0 0 800 900" className="w-full h-full object-cover" role="img" aria-label="Mumbai 2D Fallback Route Map">
        <image href="/fallback-mumbai.svg" width="800" height="900" preserveAspectRatio="none" />

        {/* Flood hotspots in monsoon mode */}
        {isRaining &&
          floodSpots.map((f) => {
            const [cx, cy] = project(f.lng, f.lat);
            return (
              <g key={f.id}>
                <circle
                  cx={cx}
                  cy={cy}
                  r={f.flooded ? 22 : 13}
                  fill="rgba(59, 130, 246, 0.28)"
                  stroke={f.flooded ? '#FF3D57' : '#3B82F6'}
                  strokeWidth="2"
                  strokeDasharray="4 3"
                />
                <text x={cx} y={cy - 18} textAnchor="middle" fill="#93C5FD" fontSize="11">
                  🌊 {f.name.split(' ')[0]}
                </text>
              </g>
            );
          })}

        {/* Backup route */}
        {backupRoute.length > 1 && (
          <polyline
            points={toPolyline(backupRoute)}
            fill="none"
            stroke="#A78BFA"
            strokeWidth="4"
            strokeDasharray="8 6"
          />
        )}

        {/* Primary route */}
        {primaryRoute.length > 1 && (
          <>
            <polyline points={toPolyline(primaryRoute)} fill="none" stroke="rgba(34,211,238,0.28)" strokeWidth="11" />
            <polyline points={toPolyline(primaryRoute)} fill="none" stroke="#22D3EE" strokeWidth="4.5" />
          </>
        )}

        {/* Hospital markers */}
        {hospitals.map((h) => {
          const [cx, cy] = project(h.lng, h.lat);
          const selected = h.id === selectedHospitalId;
          return (
            <g
              key={h.id}
              onClick={() => onSelectHospital?.(h.id)}
              className="cursor-pointer"
              transform={`translate(${cx}, ${cy})`}
            >
              <circle
                r={selected ? 12 : 8}
                fill={h.feedStatus === 'live' ? '#2EE59D' : h.feedStatus === 'stale' ? '#FFB020' : '#94A3B8'}
                stroke="#070B14"
                strokeWidth="2.5"
              />
              <text y={-14} textAnchor="middle" fill="#E8EEFF" fontSize="11" fontWeight="600">
                🏥 {h.shortLabel}
              </text>
            </g>
          );
        })}

        {/* Moving ambulances */}
        {ambulances.map((a) => {
          const [cx, cy] = project(a.lng, a.lat);
          return (
            <g key={a.id} transform={`translate(${cx}, ${cy})`}>
              <circle r="9" fill="#FF3D57" stroke="#FFFFFF" strokeWidth="2" />
              <text y={19} textAnchor="middle" fill="#FFFFFF" fontSize="10" fontFamily="monospace">
                🚑 {a.callsign}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
