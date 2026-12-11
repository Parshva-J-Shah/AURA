import { create } from 'zustand';

interface DemoState {
  active: boolean;
  stepIndex: number;
  paused: boolean;
  speed: 1 | 2;
  judgePanelOpen: boolean;
  startDemo: () => void;
  stopDemo: () => void;
  setStep: (idx: number) => void;
  togglePause: () => void;
  setSpeed: (s: 1 | 2) => void;
  toggleJudgePanel: () => void;
}

export const useDemoStore = create<DemoState>((set) => ({
  active: false,
  stepIndex: 0,
  paused: false,
  speed: 1,
  judgePanelOpen: false,
  startDemo: () => set({ active: true, stepIndex: 0, paused: false }),
  stopDemo: () => set({ active: false, paused: false }),
  setStep: (stepIndex) => set({ stepIndex }),
  togglePause: () => set((s) => ({ paused: !s.paused })),
  setSpeed: (speed) => set({ speed }),
  toggleJudgePanel: () => set((s) => ({ judgePanelOpen: !s.judgePanelOpen })),
}));
