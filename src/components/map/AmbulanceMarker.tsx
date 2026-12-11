import React from 'react';
import type { AmbulanceOperator } from '../../engine/schemas';

interface AmbulanceMarkerProps {
  callsign: string;
  operator: AmbulanceOperator;
  selected?: boolean;
  isRaining?: boolean;
  inFloodZone?: boolean;
  offlineMode?: boolean;
  bearing?: number;
}

/**
 * Hand-crafted top-down SVG ambulance marker for MapLibre HTML overlay.
 * Includes animated red/blue siren bar, headlight cone, green medical cross, and monsoon wheel spray.
 */
export const AmbulanceMarkerSvg: React.FC<AmbulanceMarkerProps> = ({
  callsign,
  operator,
  selected = false,
  isRaining = false,
  inFloodZone = false,
  offlineMode = false,
}) => {
  const accentColor =
    operator === 'MEMS108' ? '#FF3D57' : operator === 'private' ? '#22D3EE' : '#2EE59D';

  return (
    <div className="relative flex flex-col items-center select-none cursor-pointer group">
      {/* Selected pulse halo */}
      {selected && (
        <span className="absolute -inset-3 rounded-full border-2 border-pulse/60 animate-ping pointer-events-none" />
      )}

      {/* Top-down SVG Ambulance pointing North (0 deg); MapLibre rotates marker by bearing */}
      <svg
        width={selected ? 38 : 30}
        height={selected ? 52 : 42}
        viewBox="0 0 40 56"
        className="drop-shadow-[0_4px_12px_rgba(0,0,0,0.65)] transition-transform group-hover:scale-110"
        aria-label={`Ambulance ${callsign}`}
      >
        <defs>
          <linearGradient id="headlight" x1="20" y1="12" x2="20" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FEF08A" stopOpacity="0.6" />
            <stop offset="100%" stopColor="#FEF08A" stopOpacity="0" />
          </linearGradient>
          <radialGradient id="sirenRed" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#FF3D57" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#FF3D57" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="sirenBlue" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#3B82F6" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Headlight beams */}
        <polygon points="12,14 6,0 16,0" fill="url(#headlight)" />
        <polygon points="28,14 24,0 34,0" fill="url(#headlight)" />

        {/* Wheel spray in rain / flood */}
        {(isRaining || inFloodZone) && (
          <g fill="#60A5FA" opacity="0.65">
            <circle cx="8" cy="48" r="2.2">
              <animate attributeName="r" values="1.5;4;1.5" dur="0.55s" repeatCount="indefinite" />
              <animate attributeName="opacity" values="0.7;0.1;0.7" dur="0.55s" repeatCount="indefinite" />
            </circle>
            <circle cx="32" cy="48" r="2.2">
              <animate attributeName="r" values="2;4.5;2" dur="0.55s" repeatCount="indefinite" />
              <animate attributeName="opacity" values="0.7;0.1;0.7" dur="0.55s" repeatCount="indefinite" />
            </circle>
          </g>
        )}

        {/* Vehicle chassis */}
        <rect x="10" y="12" width="20" height="36" rx="5" fill="#F8FAFC" stroke="#1E293B" strokeWidth="1.5" />
        {/* Side accent stripe */}
        <rect x="10" y="24" width="20" height="22" rx="3" fill="#FFFFFF" />
        <line x1="11" y1="26" x2="11" y2="44" stroke={accentColor} strokeWidth="2.4" />
        <line x1="29" y1="26" x2="29" y2="44" stroke={accentColor} strokeWidth="2.4" />

        {/* Windshield */}
        <path d="M12 16 Q20 13 28 16 L26 22 L14 22 Z" fill="#0F172A" />

        {/* Roof Green Medical Cross (generic, non-trademark) */}
        <rect x="18.2" y="31" width="3.6" height="10" rx="0.8" fill="#059669" />
        <rect x="15" y="34.2" width="10" height="3.6" rx="0.8" fill="#059669" />

        {/* Alternating Red/Blue Siren Bar */}
        <circle cx="15.5" cy="24" r="5" fill="url(#sirenRed)">
          <animate attributeName="opacity" values="1;0.2;1" dur="0.65s" repeatCount="indefinite" />
        </circle>
        <circle cx="24.5" cy="24" r="5" fill="url(#sirenBlue)">
          <animate attributeName="opacity" values="0.2;1;0.2" dur="0.65s" repeatCount="indefinite" />
        </circle>
        <rect x="13" y="22.8" width="6.5" height="2.6" rx="1" fill="#FF3D57" />
        <rect x="20.5" y="22.8" width="6.5" height="2.6" rx="1" fill="#3B82F6" />
      </svg>

      {/* Callsign + offline pill */}
      <div className="mt-0.5 px-1.5 py-0.5 rounded bg-surface/90 border border-[var(--border-luminous)] text-[9px] font-mono font-semibold text-text whitespace-nowrap shadow">
        {callsign}
        {offlineMode ? ' 📴' : ''}
      </div>
    </div>
  );
};
