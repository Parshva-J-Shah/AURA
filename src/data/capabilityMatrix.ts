import type { ConditionType, ResourceKey } from '../engine/schemas';

export interface ConditionProtocol {
  condition: ConditionType;
  label: string;
  emoji: string;
  required: ResourceKey[];
  preferred: ResourceKey[];
  primaryBottleneck: ResourceKey;
  defaultPlaybook: Record<string, string | boolean>;
  checklistNote: string;
}

/**
 * Capability matrix is illustrative and must follow approved local clinical protocols.
 */
export const CAPABILITY_MATRIX: Record<ConditionType, ConditionProtocol> = {
  stroke: {
    condition: 'stroke',
    label: 'Acute Stroke',
    emoji: '🧠',
    required: ['ct', 'thrombolysis', 'strokeTeam'],
    preferred: ['neurologist', 'ICU'],
    primaryBottleneck: 'ct',
    defaultPlaybook: {
      lastKnownWellMin: '45 min ago',
      fastPositive: true,
      glucoseMgDl: '118 mg/dL',
      ctStandbyRequested: true,
    },
    checklistNote: 'CT available now + thrombolysis + neurologist or stroke team',
  },
  cardiac: {
    condition: 'cardiac',
    label: 'Cardiac Emergency (STEMI)',
    emoji: '🫀',
    required: ['cathLab', 'cardiologist', 'CCU'],
    preferred: ['ICU', 'ventilator'],
    primaryBottleneck: 'cathLab',
    defaultPlaybook: {
      ecgFinding: 'Anterior ST-elevation (illustrative)',
      aspirinGiven: true,
      onsetMin: '35 min ago',
      cathStandbyRequested: true,
    },
    checklistNote: '24x7 Cath lab + cardiologist + CCU bed',
  },
  trauma: {
    condition: 'trauma',
    label: 'Major Trauma',
    emoji: '🩸',
    required: ['traumaTeam', 'OT', 'blood', 'ct'],
    preferred: ['neurosurgeon', 'ICU'],
    primaryBottleneck: 'OT',
    defaultPlaybook: {
      mechanism: 'Road traffic collision',
      airwayClear: true,
      bleedingControlled: true,
      bloodTypeRequested: 'O-negative standby',
    },
    checklistNote: 'Trauma team + emergency OT + blood + CT (+ neurosurgeon if head injury)',
  },
  obstetric: {
    condition: 'obstetric',
    label: 'Obstetric Emergency',
    emoji: '🤰',
    required: ['obstetrician', 'bloodBank', 'OT'],
    preferred: ['NICU', 'ICU'],
    primaryBottleneck: 'obstetrician',
    defaultPlaybook: {
      gestationWeeks: '36 weeks',
      bleedingAlert: true,
      nicuNeeded: true,
    },
    checklistNote: 'Obstetrician + blood bank + NICU if premature',
  },
  breathing: {
    condition: 'breathing',
    label: 'Acute Respiratory Failure',
    emoji: '🫁',
    required: ['ICU', 'ventilator'],
    preferred: ['blood'],
    primaryBottleneck: 'ventilator',
    defaultPlaybook: {
      spo2Pct: '84% on O2 (illustrative)',
      oxygenFlowLpm: '12 L/min',
      ventilatorStandby: true,
    },
    checklistNote: 'ICU bed + functional invasive/NIV ventilator',
  },
};
