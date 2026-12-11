import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toPng } from 'html-to-image';
import { Camera, Download, X } from 'lucide-react';
import { useSimStore } from '../../engine/store';
import { useUiStore } from '../../design/themes';

/**
 * PPT / Screenshot Mode (`?shot=1`):
 * Provides clean 16:9 framing presets for the 3 hero views and 1-click PNG export.
 */
export const ShotModeToolbar: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const isShotMode = params.get('shot') === '1';
  const [exporting, setExporting] = useState(false);

  if (!isShotMode) return null;

  const loadPreset = (preset: 'command-flood' | 'crew' | 'analytics') => {
    useUiStore.setState({ reduceEffects: true });
    if (preset === 'command-flood') {
      useSimStore.getState().resetScenario();
      useSimStore.getState().triggerChaos('hindmata_flooded');
      navigate('/command?shot=1');
    } else if (preset === 'crew') {
      navigate('/crew?shot=1');
    } else {
      navigate('/analytics?shot=1');
    }
  };

  const handleExportPng = async () => {
    const target = document.getElementById('root');
    if (!target) return;
    setExporting(true);
    try {
      const dataUrl = await toPng(target, { cacheBust: true, pixelRatio: 1.5 });
      const link = document.createElement('a');
      link.download = `aura-ppt-shot-${Date.now()}.png`;
      link.href = dataUrl;
      link.click();
    } finally {
      setExporting(false);
    }
  };

  const exitShot = () => {
    const next = new URLSearchParams(params);
    next.delete('shot');
    setParams(next);
  };

  return (
    <div className="fixed bottom-4 left-4 z-50 glass-luminous rounded-2xl px-3.5 py-2 flex flex-wrap items-center gap-2 text-xs shadow-2xl border-pulse/60">
      <span className="font-mono font-bold text-pulse flex items-center gap-1.5">
        <Camera className="w-3.5 h-3.5" />
        PPT Shot Mode (16:9)
      </span>
      <button
        type="button"
        onClick={() => loadPreset('command-flood')}
        className="px-2.5 py-1 rounded-lg bg-elevated hover:bg-pulse/20 font-medium"
      >
        1. Command + Flood
      </button>
      <button
        type="button"
        onClick={() => loadPreset('crew')}
        className="px-2.5 py-1 rounded-lg bg-elevated hover:bg-pulse/20 font-medium"
      >
        2. Crew App
      </button>
      <button
        type="button"
        onClick={() => loadPreset('analytics')}
        className="px-2.5 py-1 rounded-lg bg-elevated hover:bg-pulse/20 font-medium"
      >
        3. Analytics BI
      </button>
      <button
        type="button"
        onClick={handleExportPng}
        disabled={exporting}
        className="px-3 py-1 rounded-lg bg-go text-black font-bold inline-flex items-center gap-1"
      >
        <Download className="w-3.5 h-3.5" />
        <span>{exporting ? 'Capturing...' : 'Export PNG'}</span>
      </button>
      <button type="button" onClick={exitShot} className="p-1 text-muted hover:text-text" aria-label="Exit shot mode">
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};
