import React, { Suspense, lazy } from 'react';
import { Route, Routes } from 'react-router-dom';

const CommandCenterRoute = lazy(() =>
  import('../features/command/CommandCenterPage').then((m) => ({ default: m.CommandCenterPage })),
);
const CrewAppRoute = lazy(() =>
  import('../features/crew/CrewAppPage').then((m) => ({ default: m.CrewAppPage })),
);
const HospitalConsoleRoute = lazy(() =>
  import('../features/hospital/HospitalConsolePage').then((m) => ({ default: m.HospitalConsolePage })),
);
const FamilyTrackRoute = lazy(() =>
  import('../features/family/FamilyTrackPage').then((m) => ({ default: m.FamilyTrackPage })),
);
const AnalyticsRoute = lazy(() =>
  import('../features/analytics/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })),
);
const ChaosLabRoute = lazy(() =>
  import('../features/chaos/ChaosLabPage').then((m) => ({ default: m.ChaosLabPage })),
);
const BenchmarkLabRoute = lazy(() =>
  import('../features/benchmark/BenchmarkLabPage').then((m) => ({ default: m.BenchmarkLabPage })),
);
const TrustRoute = lazy(() =>
  import('../features/trust/TrustPage').then((m) => ({ default: m.TrustPage })),
);
const ImpactRoute = lazy(() =>
  import('../features/impact/ImpactPage').then((m) => ({ default: m.ImpactPage })),
);
const AboutRoute = lazy(() =>
  import('../features/about/AboutPage').then((m) => ({ default: m.AboutPage })),
);

const LandingRoute = lazy(() =>
  import('../features/landing/LandingPage').then((m) => ({ default: m.LandingPage })),
);

export const AppRoutes: React.FC = () => (
  <Suspense
    fallback={
      <div className="p-8 text-sm font-mono text-muted animate-pulse">Loading AURA workspace...</div>
    }
  >
    <Routes>
      <Route path="/" element={<LandingRoute />} />
      <Route path="/command" element={<CommandCenterRoute />} />
      <Route path="/crew" element={<CrewAppRoute />} />
      <Route path="/hospital" element={<HospitalConsoleRoute />} />
      <Route path="/track/:token" element={<FamilyTrackRoute />} />
      <Route path="/analytics" element={<AnalyticsRoute />} />
      <Route path="/chaos" element={<ChaosLabRoute />} />
      <Route path="/benchmark" element={<BenchmarkLabRoute />} />
      <Route path="/trust" element={<TrustRoute />} />
      <Route path="/impact" element={<ImpactRoute />} />
      <Route path="/about" element={<AboutRoute />} />
      <Route path="*" element={<LandingRoute />} />
    </Routes>
  </Suspense>
);
