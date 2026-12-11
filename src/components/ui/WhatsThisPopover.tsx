import React, { useState } from 'react';
import { HelpCircle } from 'lucide-react';

interface WhatsThisPopoverProps {
  term: string;
  emoji: string;
  explanation: string;
  example: string;
}

/** Plain-language contextual "What's this?" popover for non-technical users. */
export const WhatsThisPopover: React.FC<WhatsThisPopoverProps> = ({
  term,
  emoji,
  explanation,
  example,
}) => {
  const [open, setOpen] = useState(false);

  return (
    <span className="relative inline-block">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className="inline-flex items-center gap-0.5 text-[10px] font-mono text-pulse hover:underline ml-1"
        aria-expanded={open}
        aria-label={`What is ${term}?`}
      >
        <HelpCircle className="w-3 h-3" />
      </button>
      {open && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute left-0 top-full mt-1 z-40 w-64 glass-luminous rounded-xl p-3 text-left text-[11px] space-y-1 shadow-2xl"
        >
          <div className="font-bold text-text flex items-center justify-between">
            <span>
              {emoji} {term}
            </span>
            <button type="button" onClick={() => setOpen(false)} className="text-muted hover:text-text">
              ×
            </button>
          </div>
          <p className="text-muted leading-snug">{explanation}</p>
          <p className="text-[10px] font-mono text-pulse">{example}</p>
        </div>
      )}
    </span>
  );
};
