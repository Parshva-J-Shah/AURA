import React from 'react';

interface EmojiIconProps {
  emoji: string;
  label: string;
  className?: string;
}

/** Pairs functional emoji with an accessible screen-reader label. */
export const EmojiIcon: React.FC<EmojiIconProps> = ({ emoji, label, className = '' }) => (
  <span className={`inline-flex items-center ${className}`}>
    <span aria-hidden="true">{emoji}</span>
    <span className="sr-only">{label}</span>
  </span>
);

export const FUNCTIONAL_EMOJIS = {
  ambulance: { emoji: '🚑', label: 'Ambulance' },
  hospital: { emoji: '🏥', label: 'Hospital' },
  cardiac: { emoji: '🫀', label: 'Cardiac emergency' },
  stroke: { emoji: '🧠', label: 'Stroke emergency' },
  trauma: { emoji: '🩸', label: 'Trauma or bleeding' },
  obstetric: { emoji: '🤰', label: 'Obstetric emergency' },
  breathing: { emoji: '🫁', label: 'Breathing failure' },
  rain: { emoji: '🌧️', label: 'Heavy rain' },
  flood: { emoji: '🌊', label: 'Flood alert' },
  warning: { emoji: '⚠️', label: 'Stale or warning' },
  confirmed: { emoji: '✅', label: 'Confirmed' },
  rejected: { emoji: '❌', label: 'Rejected or unavailable' },
  time: { emoji: '⏱️', label: 'Time' },
  liveFeed: { emoji: '📡', label: 'Live feed' },
  offline: { emoji: '📴', label: 'Offline or no feed' },
  locked: { emoji: '🔒', label: 'Locked privacy tier' },
  unlocked: { emoji: '🔓', label: 'Unlocked privacy tier' },
  route: { emoji: '🛣️', label: 'Route' },
  greenCorridor: { emoji: '🚦', label: 'Green corridor request' },
  location: { emoji: '📍', label: 'Location' },
  formula: { emoji: '🧮', label: 'Formula' },
  privacy: { emoji: '🛡️', label: 'Privacy protection' },
} as const;
