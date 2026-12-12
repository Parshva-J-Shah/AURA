import React from 'react';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'framer-motion';
import { AppShell } from './AppShell';
import { AppRoutes } from './router';
import { useUiStore } from '../design/themes';
import { WeatherProvider } from '../components/weather/WeatherProvider';
import { DemoController } from '../components/demo/DemoController';
import { JudgePanel } from '../components/demo/JudgePanel';
import { ShotModeToolbar } from '../components/demo/ShotModeToolbar';
import { OnboardingModal } from '../components/ui/OnboardingModal';
import { ErrorBoundary } from '../components/ui/ErrorBoundary';
import { BusProvider } from '../integration/BusProvider';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

export const App: React.FC = () => {
  const reduceEffects = useUiStore((s) => s.reduceEffects);

  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <MotionConfig reducedMotion={reduceEffects ? 'always' : 'user'}>
          <WeatherProvider>
            <BrowserRouter>
              <BusProvider>
                <AppShell>
                  <AppRoutes />
                </AppShell>
                <DemoController />
                <JudgePanel />
                <ShotModeToolbar />
                <OnboardingModal />
              </BusProvider>
            </BrowserRouter>
          </WeatherProvider>
        </MotionConfig>
      </QueryClientProvider>
    </ErrorBoundary>
  );
};

export default App;
