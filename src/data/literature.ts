export interface MumbaiFact {
  id: string;
  stat: string;
  label: string;
  detail: string;
  source: string;
}

export const MUMBAI_REALITY_FACTS: MumbaiFact[] = [
  {
    id: 'flood-spots',
    stat: '453 → 498',
    label: 'Chronic waterlogging spots',
    detail: 'About 498 waterlogging spots in Mumbai, up ~10% from 453 the prior year; Hindmata, Dadar, Sion, Wadala and Milan Subway flood repeatedly.',
    source: 'Source: BMC data via Free Press Journal (verify before use)',
  },
  {
    id: 'traffic-speed',
    stat: '17.6 km/h',
    label: 'Mumbai rush-hour average speed',
    detail: '10 km takes about 32 min in the morning rush and about 35 min in the evening rush.',
    source: 'Source: TomTom Traffic Index 2025 (verify before use)',
  },
  {
    id: 'ems-times',
    stat: '39 / 74 min',
    label: 'Mean travel time (emergency vs transfer)',
    detail: 'Mean scene-to-hospital travel time ~39 min for emergency calls and ~74 min for hospital-to-hospital inter-facility transfers.',
    source: 'Source: IIT Bombay-affiliated study, Scientific Reports 2023 (verify before use)',
  },
  {
    id: 'fleet-gap',
    stat: '1,076 + ~4,750',
    label: 'MEMS 108 + private/trust/NGO fleet',
    detail: 'Maharashtra operates ~1,076 MEMS 108 ambulances plus an estimated 4,500–5,000 private/trust/NGO ambulances without shared hospital readiness.',
    source: 'Source: Maharashtra EMS / MEMS 108 reporting (verify before use)',
  },
  {
    id: 'bmc-dashboard',
    stat: 'Beds only',
    label: 'BMC real-time dashboard (Apr 2026)',
    detail: 'Reported under testing for general, ICU and NICU beds; does not cover specialists, equipment, ETA uncertainty, pre-alerts or private hospitals.',
    source: 'Source: BMC public announcement Apr 2026 (verify before use)',
  },
  {
    id: 'prealert-gap',
    stat: '13 vs 19 min',
    label: 'Median door-to-CT with pre-notification',
    detail: 'Taipei stroke study measured 13 min median door-to-CT with pre-notification vs 19 min without.',
    source: 'Source: Hsieh et al., 2016 (verify before use)',
  },
];

export interface LiteratureGapRow {
  capability: string;
  doneByOthers: string;
  gapAuraAddresses: string;
}

export const LITERATURE_GAP_TABLE: LiteratureGapRow[] = [
  {
    capability: 'Bed / ICU availability',
    doneByOthers: 'Xu et al. (2024) forecasts ED/ICU beds 20–60 min ahead; BMC planning a bed dashboard.',
    gapAuraAddresses: 'Covers beds only. Lacks specialist, equipment, confidence decay and no-feed handling.',
  },
  {
    capability: 'Hospital selection',
    doneByOthers: 'Caicedo & Rivera (2021) review; 2024 assignment simulation shows wait/saturation beats proximity.',
    gapAuraAddresses: 'Mostly offline models, rarely a shared operational system; not condition-specific.',
  },
  {
    capability: 'Nearest then check',
    doneByOthers: 'Springer (2025) two-stage routing.',
    gapAuraAddresses: 'Ranks by distance first; AURA ranks by expected time to treatment under uncertainty.',
  },
  {
    capability: 'Central destination control',
    doneByOthers: 'CAD-D (San Francisco, 2021).',
    gapAuraAddresses: 'Human-run for stable patients; critical cases bypassed.',
  },
  {
    capability: 'Crowding prediction',
    doneByOthers: 'CRAMMED (BMC Emerg Med, 2026) LSTM AUC 0.84 vs 0.73, single-centre.',
    gapAuraAddresses: 'Predicts crowding, not whether a specific resource is confirmed for this patient.',
  },
  {
    capability: 'Offload delay',
    doneByOthers: 'MDP destination model with handover delays (2021).',
    gapAuraAddresses: 'Lacks Mumbai monsoon flood penalties, specialist checks, and pre-alert handshake.',
  },
  {
    capability: 'Pre-alert',
    doneByOthers: 'Stroke prenotification (Hsieh et al., 2016; door-to-CT 13 vs 19 min).',
    gapAuraAddresses: 'Phone/radio only, unlinked to matching, ETA uncertainty, or structured hospital reply.',
  },
  {
    capability: 'Dispatch tools',
    doneByOthers: 'ICMR INDIA-EMS, MEMS 108 digitisation.',
    gapAuraAddresses: 'Tracks ambulance dispatch, not downstream hospital readiness.',
  },
  {
    capability: 'Flood data',
    doneByOthers: 'BMC chronic waterlogging spot list and rain gauges.',
    gapAuraAddresses: 'Not connected to ambulance routing or hospital choice.',
  },
];

export const CITED_PAPERS: { id: number; citation: string; note?: string }[] = [
  { id: 1, citation: 'Caicedo, J. & Rivera, J. (2021). Ambulance destination selection and hospital routing review.' },
  { id: 2, citation: 'CAD-D San Francisco Destination Diversion Study, Western Journal of Emergency Medicine (2021).' },
  { id: 3, citation: 'Hospital Selection Assignment-Criteria Simulation Study (2024).' },
  { id: 4, citation: 'Xu et al. (2024). Short-term ED/ICU bed availability forecasting. BMC Health Services Research.' },
  { id: 5, citation: 'MDP Ambulance Destination Model with Hospital Handover/Offload Delays (2021).' },
  { id: 6, citation: 'CRAMMED (2026). Single-centre ED crowding prediction via LSTM (AUC 0.84 vs 0.73). BMC Emergency Medicine.' },
  { id: 7, citation: 'Hsieh et al. (2016). Taipei stroke prenotification impact on door-to-CT times (13 vs 19 min).' },
  {
    id: 8,
    citation: 'IIT Bombay-affiliated Maharashtra EMS Study, Scientific Reports (2023).',
    note: 'Analyses the Nov 2022 MEMS dataset (38,823 records); cited alongside Paper 9 without summing record counts.',
  },
  {
    id: 9,
    citation: 'Maharashtra Ambulance Service 108 Study, Health Systems & Reform (2024).',
    note: 'Analyses the same Nov 2022 MEMS dataset (38,823 records); cited as distinct analysis, never double-counted.',
  },
];
