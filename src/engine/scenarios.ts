import hospitalsRaw from '../data/hospitals.json';
import floodSpotsRaw from '../data/floodSpots.json';
import { CAPABILITY_MATRIX } from '../data/capabilityMatrix';
import type {
  Ambulance,
  AuditEntry,
  EmergencyCase,
  EngineAssumptions,
  FloodSpot,
  Hospital,
  SoftHold,
  TimelineEvent,
} from './schemas';
import { HospitalSchema } from './schemas';
import { createAuditEntry } from './privacy';

export const DEFAULT_ASSUMPTIONS: EngineAssumptions = {
  rLiveFeed: 0.95,
  rHospitalReply: 0.9,
  rCrewReport: 0.7,
  tauMinutes: 30,
  pnrThresholdMin: 3.0,
  softHoldDurationMin: 10,
  ambulanceSpeedFactor: 1.0,
  seed: 202604,
};

export function loadInitialHospitals(): Hospital[] {
  return (hospitalsRaw as unknown[]).map((item) => HospitalSchema.parse(item));
}

export function loadInitialFloodSpots(): FloodSpot[] {
  return (floodSpotsRaw as FloodSpot[]).map((spot) => ({ ...spot }));
}

export function createInitialSimState(): {
  simTimeMin: number;
  hourOfDay: number;
  hospitals: Hospital[];
  floodSpots: FloodSpot[];
  cases: EmergencyCase[];
  ambulances: Ambulance[];
  holds: SoftHold[];
  auditLog: AuditEntry[];
  assumptions: EngineAssumptions;
} {
  const simTimeMin = 100;
  const hourOfDay = 18; // 6 pm rush hour (Golden Test)
  const hospitals = loadInitialHospitals();
  const floodSpots = loadInitialFloodSpots();

  const timelineBase: TimelineEvent[] = [
    {
      id: 'tl-init-1',
      simTimeMin: 98,
      wallTimeIso: new Date().toISOString(),
      type: 'case',
      title: 'Cardiac emergency reported · Ghatkopar (18:00)',
      detail: 'Tokenised ID AURA-GHT-01 created. No name or phone stored.',
      severity: 'critical',
    },
    {
      id: 'tl-init-2',
      simTimeMin: 99,
      wallTimeIso: new Date().toISOString(),
      type: 'routing',
      title: 'Expected-Delay Router selected Hospital B (E[T] 42.2m)',
      detail: 'Nearest Hospital A (50.8m) has stale/unconfirmed cath-lab status (37/100). Hospital B confirmed cath lab 4m ago (92/100).',
      severity: 'info',
    },
    {
      id: 'tl-init-3',
      simTimeMin: 100,
      wallTimeIso: new Date().toISOString(),
      type: 'hold',
      title: 'Twin-Lock Backup + Soft-Hold active on Hospital B & C',
      detail: '10-min soft-hold acquired on Hospital B cath lab; Hospital C pre-alerted with confirmed cath lab backup.',
      severity: 'success',
    },
  ];

  const cases: EmergencyCase[] = [
    {
      id: 'case-demo-01',
      tokenId: 'demo-01',
      condition: 'cardiac',
      ageBand: '55–64 yrs',
      severity: 'critical',
      locationName: 'Ghatkopar East (LBS / Pant Nagar)',
      lat: 19.086,
      lng: 72.9082,
      state: 'AWAITING_REPLY',
      primaryHospitalId: 'hosp-b',
      backupHospitalId: 'hosp-c',
      baselineNearestHospitalId: 'hosp-a',
      pnrJunctionName: 'Dadar TT Flyover',
      pnrTimeRemainingMin: 8,
      pnrMarginMin: 8.6,
      pnrTriggered: false,
      disclosureTier: 1,
      autoExpiryHours: 24,
      greenCorridorStatus: 'none',
      playbook: { ...CAPABILITY_MATRIX.cardiac.defaultPlaybook },
      timeline: timelineBase,
      createdAtMin: 98,
      isGoldenScenario: true,
    },
    {
      id: 'case-stroke-02',
      tokenId: 'trk-02',
      condition: 'stroke',
      ageBand: '65–74 yrs',
      severity: 'critical',
      locationName: 'Andheri West (SV Road)',
      lat: 19.1197,
      lng: 72.8465,
      state: 'EN_ROUTE',
      primaryHospitalId: 'hosp-lilavati',
      backupHospitalId: 'hosp-kem',
      baselineNearestHospitalId: 'hosp-lilavati',
      pnrJunctionName: 'Milan Subway Junction',
      pnrTimeRemainingMin: 6,
      pnrMarginMin: 6.4,
      pnrTriggered: false,
      disclosureTier: 2,
      autoExpiryHours: 24,
      greenCorridorStatus: 'requested',
      playbook: { ...CAPABILITY_MATRIX.stroke.defaultPlaybook },
      timeline: [
        {
          id: 'tl-s2-1',
          simTimeMin: 95,
          wallTimeIso: new Date().toISOString(),
          type: 'prealert',
          title: 'Stroke CT Standby pre-alert sent to Lilavati (SIM)',
          detail: 'Tier 2 vitals unlocked at ~5 min proximity.',
          severity: 'info',
        },
      ],
      createdAtMin: 94,
      isGoldenScenario: false,
    },
    {
      id: 'case-trauma-03',
      tokenId: 'trk-03',
      condition: 'trauma',
      ageBand: '25–34 yrs',
      severity: 'urgent',
      locationName: 'Bhandup / Mulund Link',
      lat: 19.142,
      lng: 72.937,
      state: 'EN_ROUTE',
      primaryHospitalId: 'hosp-fortis',
      backupHospitalId: 'hosp-c',
      baselineNearestHospitalId: 'hosp-fortis',
      pnrJunctionName: 'Mulund Check Naka',
      pnrTimeRemainingMin: 5,
      pnrMarginMin: 5.2,
      pnrTriggered: false,
      disclosureTier: 1,
      autoExpiryHours: 24,
      greenCorridorStatus: 'none',
      playbook: { ...CAPABILITY_MATRIX.trauma.defaultPlaybook },
      timeline: [],
      createdAtMin: 96,
      isGoldenScenario: false,
    },
  ];

  const ambulances: Ambulance[] = [
    {
      id: 'amb-108-01',
      callsign: 'MH-01-108-A1',
      operator: 'MEMS108',
      lat: 19.078,
      lng: 72.899,
      bearing: 225,
      status: 'en_route',
      caseId: 'case-demo-01',
      routeKey: 'ghatkopar->hosp-b',
      progress: 0.14,
      speedKmh: 21,
      inFloodZone: false,
      offlineMode: false,
      queuedSyncCount: 0,
    },
    {
      id: 'amb-pvt-02',
      callsign: 'PVT-CARD-07',
      operator: 'private',
      lat: 19.103,
      lng: 72.8438,
      bearing: 185,
      status: 'en_route',
      caseId: 'case-stroke-02',
      routeKey: 'andheri->hosp-lilavati',
      progress: 0.35,
      speedKmh: 24,
      inFloodZone: false,
      offlineMode: false,
      queuedSyncCount: 0,
    },
    {
      id: 'amb-ngo-03',
      callsign: 'NGO-TRM-12',
      operator: 'NGO',
      lat: 19.1495,
      lng: 72.9395,
      bearing: 20,
      status: 'en_route',
      caseId: 'case-trauma-03',
      routeKey: 'mulund->hosp-fortis',
      progress: 0.45,
      speedKmh: 27,
      inFloodZone: false,
      offlineMode: false,
      queuedSyncCount: 0,
    },
    {
      id: 'amb-108-04',
      callsign: 'MH-01-108-D4',
      operator: 'MEMS108',
      lat: 19.021,
      lng: 72.8398,
      bearing: 160,
      status: 'idle',
      caseId: null,
      routeKey: 'dadar->hosp-kem',
      progress: 0.0,
      speedKmh: 0,
      inFloodZone: false,
      offlineMode: false,
      queuedSyncCount: 0,
    },
    {
      id: 'amb-108-05',
      callsign: 'MH-01-108-S5',
      operator: 'MEMS108',
      lat: 19.048,
      lng: 72.868,
      bearing: 140,
      status: 'idle',
      caseId: null,
      routeKey: 'ghatkopar->hosp-c',
      progress: 0.0,
      speedKmh: 0,
      inFloodZone: false,
      offlineMode: false,
      queuedSyncCount: 0,
    },
    {
      id: 'amb-ngo-06',
      callsign: 'NGO-CARE-19',
      operator: 'NGO',
      lat: 19.0764,
      lng: 72.891,
      bearing: 250,
      status: 'idle',
      caseId: null,
      routeKey: 'ghatkopar->hosp-a',
      progress: 0.0,
      speedKmh: 0,
      inFloodZone: false,
      offlineMode: false,
      queuedSyncCount: 0,
    },
  ];

  const holds: SoftHold[] = [
    {
      id: 'hold-case-demo-01-hosp-b-cathLab',
      caseId: 'case-demo-01',
      ambulanceId: 'amb-108-01',
      hospitalId: 'hosp-b',
      resource: 'cathLab',
      createdAtMin: 100,
      expiresAtMin: 110,
      status: 'active',
    },
    {
      id: 'hold-case-demo-01-hosp-c-cathLab',
      caseId: 'case-demo-01',
      ambulanceId: 'amb-108-01',
      hospitalId: 'hosp-c',
      resource: 'cathLab',
      createdAtMin: 100,
      expiresAtMin: 110,
      status: 'active',
    },
    {
      id: 'hold-case-stroke-02-hosp-lilavati-ct',
      caseId: 'case-stroke-02',
      ambulanceId: 'amb-pvt-02',
      hospitalId: 'hosp-lilavati',
      resource: 'ct',
      createdAtMin: 95,
      expiresAtMin: 105,
      status: 'active',
    },
  ];

  const auditLog: AuditEntry[] = [
    createAuditEntry({
      simTimeMin: 98,
      actor: 'engine',
      action: 'CASE_TOKENISED',
      caseId: 'case-demo-01',
      details: 'Generated tokenised ID demo-01 (no PII stored).',
    }),
    createAuditEntry({
      simTimeMin: 100,
      actor: 'engine',
      action: 'SOFT_HOLD_CREATED',
      caseId: 'case-demo-01',
      hospitalId: 'hosp-b',
      details: '10-min soft-hold acquired on Hospital B cathLab + backup hold on Hospital C.',
    }),
  ];

  return {
    simTimeMin,
    hourOfDay,
    hospitals,
    floodSpots,
    cases,
    ambulances,
    holds,
    auditLog,
    assumptions: { ...DEFAULT_ASSUMPTIONS },
  };
}
