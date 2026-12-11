import React from 'react';
import { motion } from 'framer-motion';

interface FamilyAvatarProps {
  arrived?: boolean;
  label?: string;
}

/** Calm, inclusive SVG family character waiting calmly or relieved upon arrival. */
export const FamilyAvatar: React.FC<FamilyAvatarProps> = ({ arrived = false, label = 'Family waiting calmly' }) => {
  const accent = arrived ? '#2EE59D' : '#22D3EE';
  return (
    <div className="inline-flex items-center gap-3">
      <motion.div
        animate={arrived ? { scale: [1, 1.04, 1] } : { y: [0, -1.5, 0] }}
        transition={{ repeat: Infinity, duration: 2.8 }}
        className="w-12 h-12 rounded-2xl bg-elevated border flex items-center justify-center shrink-0"
        style={{ borderColor: accent }}
      >
        <svg viewBox="0 0 64 64" width="44" height="44" role="img" aria-label={label}>
          {/* Soft teal/violet kurta / shawl */}
          <path d="M14 62 C14 46 21 41 32 41 C43 41 50 46 50 62 Z" fill="#0F766E" />
          <path d="M20 44 C26 52 38 52 44 44" fill="none" stroke="#5EEAD4" strokeWidth="2.5" strokeLinecap="round" />
          {/* Head */}
          <circle cx="32" cy="26" r="12" fill="#B67751" />
          <path d="M20 25 C20 12 44 12 44 25 C40 18 24 18 20 25 Z" fill="#1E293B" />
          {/* Calm gentle eyes */}
          <circle cx="27.5" cy="26.5" r="1.7" fill="#0F172A" />
          <circle cx="36.5" cy="26.5" r="1.7" fill="#0F172A" />
          {/* Reassuring smile */}
          <path
            d={arrived ? 'M26 32 Q32 38 38 32' : 'M28 33 Q32 35.5 36 33'}
            stroke="#0F172A"
            strokeWidth="1.9"
            fill="none"
            strokeLinecap="round"
          />
          {arrived && (
            <circle cx="49" cy="18" r="7" fill="#2EE59D" />
          )}
          {arrived && (
            <path d="M46 18.5 L48.5 21 L52.5 15.5" stroke="#052E16" strokeWidth="2" fill="none" strokeLinecap="round" />
          )}
        </svg>
      </motion.div>
    </div>
  );
};
