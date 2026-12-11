export type ChaosEventId =
  | 'hindmata_flooded'
  | 'hospital_a_icu_full'
  | 'hospital_b_cath_unavailable'
  | 'specialist_leaves'
  | 'signal_lost'
  | 'second_emergency'
  | 'heavy_rain';

export interface ChaosActionDescriptor {
  id: ChaosEventId;
  emoji: string;
  label: string;
  shortEffect: string;
}

export const CHAOS_ACTIONS: ChaosActionDescriptor[] = [
  {
    id: 'hindmata_flooded',
    emoji: '🌊',
    label: 'Hindmata flooded',
    shortEffect: 'Waterlogging on Parel corridor (+7m SIM on Hospital B; triggers PNR prompt)',
  },
  {
    id: 'hospital_a_icu_full',
    emoji: '🏥',
    label: 'Hospital A ICU full',
    shortEffect: 'Updates Hospital A ICU confirmed use to capacity',
  },
  {
    id: 'hospital_b_cath_unavailable',
    emoji: '🫀',
    label: 'Hospital B cath lab unavailable',
    shortEffect: 'Twin-Lock failover diverts active cardiac case to confirmed backup Hospital C',
  },
  {
    id: 'specialist_leaves',
    emoji: '👨‍⚕️',
    label: 'Specialist leaves',
    shortEffect: 'Hospital A loses neurologist/cardiologist availability',
  },
  {
    id: 'signal_lost',
    emoji: '📴',
    label: 'Signal lost (Tunnel)',
    shortEffect: 'Puts active ambulance into cached offline queue mode',
  },
  {
    id: 'second_emergency',
    emoji: '🚨',
    label: 'Second emergency arrives',
    shortEffect: 'Cardiac call requests Hospital B cath lab -> Soft-Hold detects slot conflict',
  },
  {
    id: 'heavy_rain',
    emoji: '🌧️',
    label: 'Heavy rain (Monsoon)',
    shortEffect: 'Activates 65 mm/h monsoon weather + flood speed penalties',
  },
];
