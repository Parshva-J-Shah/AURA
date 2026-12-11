import React from 'react';
import { useUiStore } from '../../design/themes';

interface AmbulanceSideSvgProps {
  className?: string;
  isRaining?: boolean;
  driving?: boolean;
}

/**
 * Hand-built side-view SVG ambulance with rotating wheels, animated red/blue siren bar,
 * headlight cone, green medical cross, gentle body bob, and wipers in monsoon mode.
 */
export const AmbulanceSideSvg: React.FC<AmbulanceSideSvgProps> = ({
  className = 'w-32 h-16',
  isRaining = false,
  driving = true,
}) => {
  const reduceEffects = useUiStore((s) => s.reduceEffects);
  const animate = driving && !reduceEffects;

  return (
    <svg viewBox="0 0 180 86" className={className} role="img" aria-label="AURA animated ambulance">
      <defs>
        <linearGradient id="sideHeadlight" x1="158" y1="54" x2="180" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FEF08A" stopOpacity="0.65" />
          <stop offset="100%" stopColor="#FEF08A" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Headlight beam */}
      <polygon points="154,50 180,41 180,66 154,60" fill="url(#sideHeadlight)" />

      {/* Ground shadow */}
      <ellipse cx="86" cy="75" rx="64" ry="4" fill="rgba(0,0,0,0.35)" />

      <g>
        {animate && (
          <animateTransform
            attributeName="transform"
            type="translate"
            values="0,0; 0,-1.5; 0,0"
            dur="0.7s"
            repeatCount="indefinite"
          />
        )}

        {/* Siren glow halo */}
        <circle cx="105" cy="17" r="11" fill="#FF3D57" opacity="0.28">
          {animate && <animate attributeName="opacity" values="0.35;0.05;0.35" dur="0.55s" repeatCount="indefinite" />}
        </circle>
        <circle cx="114" cy="17" r="11" fill="#3B82F6" opacity="0.28">
          {animate && <animate attributeName="opacity" values="0.05;0.35;0.05" dur="0.55s" repeatCount="indefinite" />}
        </circle>

        {/* Siren bar */}
        <rect x="98" y="14" width="11" height="5" rx="2" fill="#FF3D57" />
        <rect x="109" y="14" width="11" height="5" rx="2" fill="#3B82F6" />

        {/* Ambulance body */}
        <path
          d="M22 22 C22 19 25 18 28 18 L112 18 C116 18 119 20 123 26 L138 38 L153 43 C157 44 159 47 159 51 L159 64 C159 66 157 68 154 68 L24 68 C21 68 19 66 19 63 Z"
          fill="#F8FAFC"
          stroke="#1E293B"
          strokeWidth="2"
        />

        {/* Emergency stripe */}
        <path d="M20 47 L158 47 L158 53 L20 53 Z" fill="#FF3D57" />

        {/* Cabin window */}
        <path d="M114 23 L134 38 L114 38 Z" fill="#0F172A" />

        {/* Rain wiper on windshield */}
        {isRaining && (
          <line x1="120" y1="38" x2="128" y2="27" stroke="#38BDF8" strokeWidth="1.8" strokeLinecap="round">
            {animate && (
              <animateTransform
                attributeName="transform"
                type="rotate"
                values="0 120 38; -28 120 38; 0 120 38"
                dur="0.8s"
                repeatCount="indefinite"
              />
            )}
          </line>
        )}

        {/* Generic Green Medical Cross */}
        <rect x="61" y="25" width="5" height="16" rx="1" fill="#059669" />
        <rect x="55.5" y="30.5" width="16" height="5" rx="1" fill="#059669" />

        {/* Headlight & Tail light */}
        <rect x="155" y="51" width="4" height="6" rx="1" fill="#FEF08A" />
        <rect x="19" y="51" width="3" height="6" rx="1" fill="#FF3D57" />
      </g>

      {/* Rotating Wheels */}
      {[46, 132].map((cx) => (
        <g key={cx} transform={`translate(${cx}, 68)`}>
          <circle r="10.5" fill="#0F172A" stroke="#CBD5E1" strokeWidth="2" />
          <g>
            {animate && (
              <animateTransform
                attributeName="transform"
                type="rotate"
                from="0"
                to="360"
                dur="0.6s"
                repeatCount="indefinite"
              />
            )}
            <circle r="4" fill="#64748B" />
            <line x1="-6" y1="0" x2="6" y2="0" stroke="#E2E8F0" strokeWidth="1.5" />
            <line x1="0" y1="-6" x2="0" y2="6" stroke="#E2E8F0" strokeWidth="1.5" />
          </g>
        </g>
      ))}
    </svg>
  );
};
