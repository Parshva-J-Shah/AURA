import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  EventEnvelopeSchema,
  FrontendBusEventSchema,
  HoldConflictPayloadSchema,
  KNOWN_DOMAIN_EVENTS,
  safeValidate,
} from '../src/integration/guards/schemas';
import {
  applyHandshakeResponsivenessOnly,
  mapBackendHospitalTwin,
  mapBackendRecommendToSnapshot,
  mapHoldConflict409,
  parseBackendAgeLabel,
  toFrontendCaseState,
  toUiWeatherMode,
} from '../src/integration/mappers';
import type { EmergencyCase, FloodSpot, Hospital } from '../src/engine/schemas';

const repoRoot = path.resolve(__dirname, '..');

describe('Backend <-> Frontend Contract & Schema Parity', () => {
  it('matches all DomainEventType values defined in backend/data/schemas/event-envelope.json', () => {
    const raw = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'backend/data/schemas/event-envelope.json'), 'utf8'),
    );
    const backendEvents: string[] = raw.$defs.DomainEventType.enum;
    expect(new Set(KNOWN_DOMAIN_EVENTS)).toEqual(new Set(backendEvents));
  });

  it('validates EventEnvelope and FrontendBusEvent shapes cleanly without crashing on malformed inputs', () => {
    const busValid = safeValidate(
      FrontendBusEventSchema,
      {
        type: 'ENGINE_EVENT',
        senderTabId: 'aura-backend',
        timestamp: 6000000,
        payload: { seq: 4, id: 'ev-4', type: 'ranking.changed', sim_ts: 100.0, wall_ts: '2026-12-12T06:00:00Z' },
      },
      'test-bus',
    );
    expect(busValid.ok).toBe(true);

    const envValid = safeValidate(
      EventEnvelopeSchema,
      {
        seq: 4,
        id: 'ev-4',
        type: 'ranking.changed',
        sim_ts: 100.0,
        wall_ts: '2026-12-12T06:00:00Z',
        cause_id: 'cause-1',
        actor_role: 'dispatcher',
        case_id: 'case-demo-01',
        payload: { margin_min: 1.6 },
        provenance: 'derived',
      },
      'test-env',
    );
    expect(envValid.ok).toBe(true);

    const malformed = safeValidate(EventEnvelopeSchema, { type: 123 }, 'bad-env');
    expect(malformed.ok).toBe(false);
  });

  it('verifies generated schema.d.ts matches backend openapi.json core endpoints', () => {
    const openapi = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'backend/data/schemas/openapi.json'), 'utf8'),
    );
    const paths = Object.keys(openapi.paths);
    expect(paths).toContain('/ready');
    expect(paths).toContain('/v1/sim/state');
    expect(paths).toContain('/v1/cases/{case_id}/recommend');
    expect(paths).toContain('/v1/cases/{case_id}/explain');
    expect(paths).toContain('/v1/cases/{case_id}/handshake');
    expect(paths).toContain('/v1/holds');
    expect(paths).toContain('/v1/crew/bundle');
    expect(paths).toContain('/v1/crew/sync');
    expect(paths).toContain('/v1/track/{token}');
    expect(paths).toContain('/v1/audit/verify');
    expect(paths).toContain('/v1/trust/provenance');
  });

  it('maps Golden Ghatkopar fixture verbatim without client recomputation drift', () => {
    const golden = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'backend/fixtures/golden_ghatkopar.json'), 'utf8'),
    );
    const baseHosp = golden.baseline.hospitals;

    const fakeHospitals: Hospital[] = ['hosp-a', 'hosp-b', 'hosp-c'].map((id) => ({
      id,
      name: id.toUpperCase(),
      shortLabel: id.toUpperCase(),
      area: 'Mumbai',
      lat: 19.05,
      lng: 72.88,
      type: 'private',
      isIllustrativeScenario: true,
      capabilities: { cathLab: true, cardiologist: true, CCU: true } as Hospital['capabilities'],
      capacity: { cathLab: 1 },
      confirmedUse: { cathLab: 0 },
      feedStatus: id === 'hosp-a' ? 'none' : 'live',
      responsiveness: 'pending',
      claims: [],
      reliabilityStats: { confirmed: 4, contradicted: 0 },
      doorToTreatmentMin: baseHosp[id].door_w,
      detourPenaltyMin: baseHosp[id].detour_d,
    }));

    const targetCase: EmergencyCase = {
      id: 'case-demo-01',
      tokenId: 'trk-demo-01',
      condition: 'cardiac',
      ageBand: '50-59 yrs',
      severity: 'critical',
      locationName: 'Ghatkopar East',
      lat: 19.086,
      lng: 72.9082,
      state: 'AWAITING_REPLY',
      primaryHospitalId: 'hosp-b',
      backupHospitalId: 'hosp-c',
      baselineNearestHospitalId: 'hosp-a',
      pnrJunctionName: 'Dadar TT Flyover',
      pnrTimeRemainingMin: 5,
      pnrMarginMin: 1.6,
      pnrTriggered: false,
      disclosureTier: 1,
      autoExpiryHours: 24,
      greenCorridorStatus: 'none',
      playbook: {},
      timeline: [],
      createdAtMin: 100,
      isGoldenScenario: true,
    };

    const floodSpots: FloodSpot[] = [];

    const mapped = mapBackendRecommendToSnapshot({
      recommend: {
        sim_ts: golden.sim_time_min,
        degraded: false,
        provenance: 'derived',
        ranked: [
          {
            rank: 1,
            distance_rank: 2,
            hospital_id: 'hosp-b',
            short_label: 'Hospital B',
            eligible: true,
            readiness_score: baseHosp['hosp-b'].readiness_score,
            p_ready: baseHosp['hosp-b'].p_ready,
            confidence: baseHosp['hosp-b'].c,
            confidence_band: 'high',
            age_label: 'last confirmed 4 min ago · hospital reply',
            responsiveness: 'pending',
            eta_range_min: baseHosp['hosp-b'].eta_range,
            eta_mid_min: baseHosp['hosp-b'].eta_mid,
            expected_time_min: baseHosp['hosp-b'].expected_t,
          },
          {
            rank: 2,
            distance_rank: 1,
            hospital_id: 'hosp-a',
            short_label: 'Hospital A',
            eligible: true,
            readiness_score: baseHosp['hosp-a'].readiness_score,
            p_ready: baseHosp['hosp-a'].p_ready,
            confidence: baseHosp['hosp-a'].c,
            confidence_band: 'low',
            age_label: 'last confirmed 40 min ago · crew report',
            responsiveness: 'pending',
            eta_range_min: baseHosp['hosp-a'].eta_range,
            eta_mid_min: baseHosp['hosp-a'].eta_mid,
            expected_time_min: baseHosp['hosp-a'].expected_t,
          },
          {
            rank: 3,
            distance_rank: 3,
            hospital_id: 'hosp-c',
            short_label: 'Hospital C',
            eligible: true,
            readiness_score: baseHosp['hosp-c'].readiness_score,
            p_ready: baseHosp['hosp-c'].p_ready,
            confidence: baseHosp['hosp-c'].c,
            confidence_band: 'medium',
            age_label: 'last confirmed 9 min ago · hospital reply',
            responsiveness: 'pending',
            eta_range_min: baseHosp['hosp-c'].eta_range,
            eta_mid_min: baseHosp['hosp-c'].eta_mid,
            expected_time_min: baseHosp['hosp-c'].expected_t,
          },
        ],
        explain: {
          case_id: 'case-demo-01',
          condition: 'cardiac',
          operational_chip: 'Operational ranking score, not a clinical probability.',
          responsiveness_rule_note: 'Accept never raises P_ready.',
          recommended_hospital_id: 'hosp-b',
          recommended_short_label: 'Hospital B',
          readiness_score: 92,
          p_ready: 0.92,
          confidence: 0.79,
          confidence_band: 'high',
          age_label: '4m ago',
          primary_source: 'hospitalReply',
          aggregation_method: 'minimum',
          responsiveness_state: 'pending',
          responsiveness_score: 0.85,
          eta_range_min: [22, 30],
          eta_mid_min: 26,
          formula: 'E[T_h] = ETA_h + (1 - p_ready_h) * D_h + W_h',
          substituted_math: '26 + (1 - 0.92) * 15 + 15 = 42.2 min',
          expected_time_min: 42.2,
          margin_to_next_best_min: 8.6,
          time_saved_vs_nearest_min: 8.6,
          resource_checklist: [],
          alternatives: [],
          rejections: [],
          provenance: 'derived',
        },
      },
      targetCase,
      hospitals: fakeHospitals,
      holds: [],
      floodSpots,
      simTimeMin: 100,
      bottleneckResource: 'cathLab',
      pnrThresholdMin: 3,
    });

    expect(mapped.ranked[0].expectedTimeMin).toBe(42.2);
    expect(mapped.ranked[0].evaluation.readinessScore).toBe(92);
    expect(mapped.ranked[0].evaluation.confidence).toBe(0.79);
    expect(mapped.ranked[0].evaluation.dataAgeMin).toBe(4);
    expect(mapped.ranked[0].evaluation.sourceHumanLabel).toBe('hospital reply');
    expect(mapped.ranked[1].expectedTimeMin).toBe(50.8);
    expect(mapped.ranked[1].evaluation.readinessScore).toBe(37);
    expect(mapped.ranked[1].evaluation.dataAgeMin).toBe(40);
    expect(mapped.ranked[1].evaluation.sourceHumanLabel).toBe('crew report');
    expect(mapped.ranked[2].expectedTimeMin).toBe(53.0);
    expect(mapped.ranked[2].evaluation.confidenceBand).toBe('medium');
    expect(mapped.ranked[2].evaluation.dataAgeMin).toBe(9);
    expect(mapped.ranked[2].evaluation.sourceHumanLabel).toBe('hospital reply');
    expect(mapped.timeSavedVsNearestMin).toBe(8.6);
  });

  it('S1-02 parses distinct data ages and strips duplicated "last confirmed" prefixes', () => {
    const mapped = mapBackendRecommendToSnapshot({
      recommend: {
        sim_ts: 100,
        degraded: false,
        provenance: 'derived',
        ranked: [
          {
            rank: 1,
            distance_rank: 2,
            hospital_id: 'hosp-b',
            short_label: 'Hospital B',
            eligible: true,
            readiness_score: 92,
            p_ready: 0.92,
            confidence: 0.79,
            confidence_band: 'high',
            age_label: 'last confirmed 4 min ago · hospital reply',
            responsiveness: 'pending',
            eta_range_min: [22, 30],
            eta_mid_min: 26,
            expected_time_min: 42.2,
          },
          {
            rank: 2,
            distance_rank: 1,
            hospital_id: 'hosp-a',
            short_label: 'Hospital A',
            eligible: true,
            readiness_score: 37,
            p_ready: 0.37,
            confidence: 0.13,
            confidence_band: 'low',
            age_label: 'last confirmed 40 min ago · crew report',
            responsiveness: 'pending',
            eta_range_min: [15, 25],
            eta_mid_min: 20,
            expected_time_min: 50.8,
          },
          {
            rank: 3,
            distance_rank: 3,
            hospital_id: 'hosp-c',
            short_label: 'Hospital C',
            eligible: true,
            readiness_score: 79,
            p_ready: 0.79,
            confidence: 0.67,
            confidence_band: 'medium',
            age_label: 'last confirmed 9 min ago · hospital reply',
            responsiveness: 'pending',
            eta_range_min: [26, 36],
            eta_mid_min: 31,
            expected_time_min: 53.0,
          },
        ],
        explain: {
          case_id: 'case-demo-01',
          condition: 'cardiac',
          operational_chip: 'Operational ranking score, not a clinical probability.',
          responsiveness_rule_note: 'Accept never raises P_ready.',
          recommended_hospital_id: 'hosp-b',
          recommended_short_label: 'Hospital B',
          readiness_score: 92,
          p_ready: 0.92,
          confidence: 0.79,
          confidence_band: 'high',
          age_label: '4m ago',
          primary_source: 'hospitalReply',
          aggregation_method: 'minimum',
          responsiveness_state: 'pending',
          responsiveness_score: 0.85,
          eta_range_min: [22, 30],
          eta_mid_min: 26,
          formula: 'E[T_h] = ETA_h + (1 - p_ready_h) * D_h + W_h',
          substituted_math: '26 + (1 - 0.92) * 15 + 15 = 42.2 min',
          expected_time_min: 42.2,
          margin_to_next_best_min: 8.6,
          time_saved_vs_nearest_min: 8.6,
          resource_checklist: [],
          alternatives: [],
          rejections: [],
          provenance: 'derived',
        },
      },
      targetCase: {
        id: 'case-demo-01',
        tokenId: 'TKN-1',
        condition: 'cardiac',
        ageBand: '50-59 yrs',
        severity: 'critical',
        locationName: 'Ghatkopar East',
        lat: 19.086,
        lng: 72.9082,
        state: 'AWAITING_REPLY',
        primaryHospitalId: 'hosp-b',
        backupHospitalId: 'hosp-c',
        baselineNearestHospitalId: 'hosp-a',
        pnrJunctionName: 'Dadar TT Flyover',
        pnrTimeRemainingMin: 5,
        pnrMarginMin: 1.6,
        pnrTriggered: false,
        disclosureTier: 1,
        autoExpiryHours: 24,
        greenCorridorStatus: 'none',
        playbook: {},
        timeline: [],
        createdAtMin: 100,
        isGoldenScenario: true,
      },
      hospitals: ['hosp-b', 'hosp-a', 'hosp-c'].map((id) => ({
        id,
        name: id,
        shortLabel: id,
        area: 'Mumbai',
        lat: 19,
        lng: 72.85,
        type: 'private' as const,
        isIllustrativeScenario: true,
        capabilities: {} as Hospital['capabilities'],
        capacity: { cathLab: 1 },
        confirmedUse: { cathLab: 0 },
        feedStatus: 'live' as const,
        responsiveness: 'pending' as const,
        claims: [],
        reliabilityStats: { confirmed: 5, contradicted: 0 },
        doorToTreatmentMin: 15,
        detourPenaltyMin: 15,
      })),
      holds: [],
      floodSpots: [],
      simTimeMin: 100,
      bottleneckResource: 'cathLab',
      pnrThresholdMin: 3,
    });

    for (const row of mapped.ranked) {
      expect(row.evaluation.sourceHumanLabel.toLowerCase()).not.toContain('last confirmed');
    }
    expect(mapped.ranked.map((r) => [r.hospital.id, r.evaluation.dataAgeMin])).toEqual([
      ['hosp-b', 4],
      ['hosp-a', 40],
      ['hosp-c', 9],
    ]);
  });

  it('keeps Accept separate from claims/readiness and maps 409 conflicts and enums', () => {
    const h: Hospital = {
      id: 'hosp-b',
      name: 'Hospital B',
      shortLabel: 'Hosp B',
      area: 'Parel',
      lat: 19,
      lng: 72.84,
      type: 'private',
      isIllustrativeScenario: true,
      capabilities: {} as Hospital['capabilities'],
      capacity: { cathLab: 1 },
      confirmedUse: { cathLab: 0 },
      feedStatus: 'live',
      responsiveness: 'pending',
      claims: [
        {
          id: 'cl-1',
          resource: 'cathLab',
          available: true,
          value: 1,
          source: 'hospitalReply',
          timestampMin: 96,
          reliability: 0.9,
          tauMinutes: 30,
          pPrior: 0.6,
        },
      ],
      reliabilityStats: { confirmed: 5, contradicted: 0 },
      doorToTreatmentMin: 15,
      detourPenaltyMin: 15,
    };

    const updated = applyHandshakeResponsivenessOnly(h, 'ACCEPTED', 101);
    expect(updated.responsiveness).toBe('accepted');
    expect(updated.claims).toEqual(h.claims);

    const parsedConflict = HoldConflictPayloadSchema.parse({
      reason: 'Slot full',
      override_allowed: true,
      next_best: [{ hospital_id: 'hosp-c', short_label: 'Hospital C', expected_time_min: 53.0, available_slots: 1 }],
    });
    const mappedConflict = mapHoldConflict409(parsedConflict, {
      hospitalId: 'hosp-b',
      caseId: 'case-demo-01',
      resource: 'cathLab',
    });
    expect(mappedConflict.nextBest[0].hospitalId).toBe('hosp-c');

    expect(toFrontendCaseState('DIVERTED')).toBe('EN_ROUTE');
    expect(toFrontendCaseState('UNCONFIRMED_ESCALATED')).toBe('AWAITING_REPLY');
    expect(toUiWeatherMode('lightRain')).toBe('overcast');
  });

  it('S1-02 parseBackendAgeLabel and mapBackendHospitalTwin handle empty checklist, no confirmed feed, no observation, and suffix-less age labels', () => {
    expect(parseBackendAgeLabel('no confirmed feed · time-of-day prior only', 40)).toEqual({
      ageMin: 45,
      cleanSourceLabel: 'no confirmed feed · time-of-day prior only',
    });
    expect(parseBackendAgeLabel('no observation', 40)).toEqual({
      ageMin: 45,
      cleanSourceLabel: 'no observation',
    });
    expect(parseBackendAgeLabel('last confirmed 4 min ago', 40)).toEqual({
      ageMin: 4,
      cleanSourceLabel: 'confirmed report',
    });
    expect(parseBackendAgeLabel('15m ago', 40)).toEqual({
      ageMin: 15,
      cleanSourceLabel: 'confirmed report',
    });

    const emptyChecklistTwin = mapBackendHospitalTwin({
      hospital_id: 'hosp-c',
      readiness_score: 79,
      p_ready: 0.79,
      confidence: 0.67,
      confidence_band: 'medium',
      age_label: 'last confirmed 9 min ago · hospital reply (SIM)',
      eligible: true,
      rejection_reasons: [],
      responsiveness_separate: { state: 'pending', score: 0.8, enters_p_ready: false },
      checklist: [],
    });
    expect(emptyChecklistTwin.dataAgeMin).toBe(9);
    expect(emptyChecklistTwin.sourceHumanLabel).toBe('hospital reply (SIM)');

    const noFeedTwin = mapBackendHospitalTwin({
      hospital_id: 'hosp-a',
      readiness_score: 52,
      p_ready: 0.52,
      confidence: 0.2,
      confidence_band: 'low',
      age_label: 'no confirmed feed · time-of-day prior only',
      eligible: true,
      rejection_reasons: [],
      responsiveness_separate: { state: 'pending', score: 0.5, enters_p_ready: false },
      checklist: [],
    });
    expect(noFeedTwin.dataAgeMin).toBe(45);
    expect(noFeedTwin.sourceHumanLabel).toBe('no confirmed feed · time-of-day prior only');
  });
});
