import React from 'react';
import { motion } from 'framer-motion';

export type DoctorMood = 'reviewing' | 'nodding' | 'standby' | 'alert';

interface DoctorAvatarProps {
  mood: DoctorMood;
  hospitalName: string;
}

const MOOD_TEXT: Record<DoctorMood, string> = {
  reviewing: 'Reviewing pre-alert',
  nodding: 'Accepted — prepping bay',
  standby: 'CT / Cath team on standby',
  alert: 'Attention: capacity check',
};

/** Original hand-built SVG ED Doctor avatar reacting to Hospital Console events. */
export const DoctorAvatar: React.FC<DoctorAvatarProps> = ({ mood, hospitalName }) => {
  const accent =
    mood === 'standby' || mood === 'nodding' ? '#2EE59D' : mood === 'alert' ? '#FFB020' : '#22D3EE';

  return (
    <div className="inline-flex items-center gap-2.5">
      <motion.div
        animate={mood === 'nodding' ? { y: [0, 3, 0] } : { y: [0, -1, 0] }}
        transition={{ repeat: Infinity, duration: mood === 'nodding' ? 1.1 : 2.5 }}
        className="w-12 h-12 rounded-2xl bg-elevated border flex items-center justify-center shrink-0"
        style={{ borderColor: accent }}
      >
        <svg viewBox="0 0 64 64" width="44" height="44" role="img" aria-label={`ED Doctor at ${hospitalName}: ${MOOD_TEXT[mood]}`}>
          {/* White lab coat */}
          <path d="M12 62 C12 46 20 41 32 41 C44 41 52 46 52 62 Z" fill="#F8FAFC" />
          <path d="M26 41 L32 54 L38 41 Z" fill="#0891B2" />
          {/* Stethoscope */}
          <path d="M23 43 C21 52 25 57 32 57 C39 57 43 52 41 43" fill="none" stroke="#334155" strokeWidth="2.2" />
          {/* Head */}
          <circle cx="32" cy="26" r="12.5" fill="#C6865C" />
          <path d="M19 24 C20 12 44 12 45 24 C40 19 24 19 19 24 Z" fill="#0F172A" />
          {/* Glasses */}
          <rect x="22" y="24" width="8" height="5" rx="1.5" fill="none" stroke="#0F172A" strokeWidth="1.5" />
          <rect x="34" y="24" width="8" height="5" rx="1.5" fill="none" stroke="#0F172A" strokeWidth="1.5" />
          <line x1="30" y1="26.5" x2="34" y2="26.5" stroke="#0F172A" strokeWidth="1.4" />
          {/* Smile / focus */}
          <path d="M28 33 Q32 36 36 33" stroke="#0F172A" strokeWidth="1.8" fill="none" strokeLinecap="round" />
          {/* Clipboard or standby indicator */}
          <rect x="44" y="43" width="11" height="14" rx="2" fill={accent} stroke="#0F172A" strokeWidth="1.2" />
        </svg>
      </motion.div>
      <div className="leading-tight">
        <div className="text-[10px] font-mono uppercase text-muted">ED Team · {hospitalName}</div>
        <div className="text-xs font-semibold" style={{ color: accent }}>
          {MOOD_TEXT[mood]}
        </div>
      </div>
    </div>
  );
};
