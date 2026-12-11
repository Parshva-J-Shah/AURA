import React from 'react';
import { motion } from 'framer-motion';

export type MedicMood = 'idle' | 'driving' | 'alert' | 'checking' | 'thumbsUp' | 'worried' | 'relieved';

interface MedicMascotProps {
  mood: MedicMood;
  className?: string;
}

const MOOD_CAPTION: Record<MedicMood, string> = {
  idle: 'Ready on standby',
  driving: 'En route · Smooth flow',
  alert: 'Priority lights active',
  checking: 'Logging vitals',
  thumbsUp: 'Hospital confirmed!',
  worried: 'Flood / PNR check',
  relieved: 'Patient handed over',
};

/**
 * Original hand-crafted SVG paramedic mascot "Medic" reacting to live simulation states.
 */
export const MedicMascot: React.FC<MedicMascotProps> = ({ mood, className = '' }) => {
  const accent =
    mood === 'worried'
      ? '#FFB020'
      : mood === 'alert'
        ? '#FF3D57'
        : mood === 'thumbsUp' || mood === 'relieved'
          ? '#2EE59D'
          : '#22D3EE';

  return (
    <div className={`inline-flex items-center gap-2 ${className}`}>
      <motion.div
        animate={
          mood === 'driving'
            ? { y: [0, -2, 0] }
            : mood === 'alert'
              ? { scale: [1, 1.04, 1] }
              : { y: [0, -1.5, 0] }
        }
        transition={{ repeat: Infinity, duration: mood === 'driving' ? 0.9 : 2.2 }}
        className="relative w-12 h-12 rounded-2xl bg-elevated border flex items-center justify-center shrink-0 overflow-hidden"
        style={{ borderColor: accent }}
      >
        <svg viewBox="0 0 64 64" width="44" height="44" role="img" aria-label={`Paramedic Medic status: ${MOOD_CAPTION[mood]}`}>
          {/* Jacket / shoulders */}
          <path d="M12 62 C12 46 20 42 32 42 C44 42 52 46 52 62 Z" fill="#0F766E" />
          <path d="M26 42 L32 52 L38 42 Z" fill="#F8FAFC" />
          {/* Reflective stripe */}
          <rect x="16" y="52" width="32" height="4" rx="2" fill="#38BDF8" opacity="0.85" />

          {/* Head */}
          <circle cx="32" cy="27" r="13" fill="#D99B72" />
          {/* Hair / Paramedic cap */}
          <path d="M19 24 C19 13 45 13 45 24 C41 20 23 20 19 24 Z" fill="#1E293B" />
          <rect x="27" y="13" width="10" height="4" rx="1.5" fill={accent} />

          {/* Eyes */}
          {mood === 'relieved' ? (
            <>
              <path d="M25 27 Q27 25 29 27" stroke="#0F172A" strokeWidth="2" fill="none" strokeLinecap="round" />
              <path d="M35 27 Q37 25 39 27" stroke="#0F172A" strokeWidth="2" fill="none" strokeLinecap="round" />
            </>
          ) : (
            <>
              <circle cx="27" cy="27" r="1.8" fill="#0F172A" />
              <circle cx="37" cy="27" r="1.8" fill="#0F172A" />
            </>
          )}

          {/* Mouth expression */}
          {mood === 'worried' ? (
            <path d="M27 34 Q32 31 37 34" stroke="#0F172A" strokeWidth="2" fill="none" strokeLinecap="round" />
          ) : mood === 'alert' ? (
            <line x1="28" y1="34" x2="36" y2="34" stroke="#0F172A" strokeWidth="2" strokeLinecap="round" />
          ) : (
            <path d="M27 32 Q32 37 37 32" stroke="#0F172A" strokeWidth="2" fill="none" strokeLinecap="round" />
          )}

          {/* Contextual prop: tablet or thumbs up */}
          {mood === 'thumbsUp' && (
            <g transform="translate(45, 34)">
              <circle cx="6" cy="6" r="6" fill="#2EE59D" />
              <path d="M4 7 L6 9 L9 4" stroke="#052e16" strokeWidth="1.8" fill="none" strokeLinecap="round" />
            </g>
          )}
          {mood === 'checking' && (
            <rect x="40" y="44" width="12" height="14" rx="2" fill="#22D3EE" stroke="#0F172A" strokeWidth="1.2" />
          )}
        </svg>
      </motion.div>
      <div className="leading-tight">
        <div className="text-[10px] font-mono uppercase tracking-wider text-muted">Medic Crew</div>
        <div className="text-xs font-semibold" style={{ color: accent }}>
          {MOOD_CAPTION[mood]}
        </div>
      </div>
    </div>
  );
};
