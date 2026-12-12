import type { AuditVerifyResponse, TrustProvenanceResponse } from '../guards/schemas';

export interface MappedProvenanceRow {
  dataset: string;
  source: string;
  provenance: 'real' | 'simulated' | 'assumption' | 'derived';
  penaltyWeightsProvenance?: string;
}

export function mapTrustProvenance(raw: TrustProvenanceResponse): {
  globalNotice: string;
  rows: MappedProvenanceRow[];
  deliberatelyExcluded: string[];
} {
  return {
    globalNotice: raw.global_notice,
    rows: raw.matrix.map((m) => ({
      dataset: m.dataset,
      source: m.source,
      provenance: m.provenance,
      penaltyWeightsProvenance: m.penalty_weights_provenance,
    })),
    deliberatelyExcluded: raw.deliberately_excluded,
  };
}

export function mapAuditVerify(raw: AuditVerifyResponse): {
  ok: boolean;
  checked: number;
  chainTip: string;
  firstBreakSeq: number | null;
} {
  return {
    ok: raw.ok,
    checked: raw.checked,
    chainTip: raw.chain_tip,
    firstBreakSeq: raw.first_break_seq ?? null,
  };
}
