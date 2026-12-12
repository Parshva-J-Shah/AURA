import type { WeatherMode as UiWeatherMode } from '../../design/themes';
import type { CaseState, ResponsivenessState } from '../../engine/schemas';
import type { BackendProvenance } from '../guards/schemas';

export function toFrontendCaseState(state: string): CaseState {
  if (state === 'DIVERTED') return 'EN_ROUTE';
  if (state === 'UNCONFIRMED_ESCALATED') return 'AWAITING_REPLY';
  if (state === 'CANCELLED') return 'CLOSED';
  return state as CaseState;
}

export function toUiWeatherMode(mode: string): UiWeatherMode {
  if (mode === 'lightRain' || mode === 'light_rain') return 'overcast';
  if (mode === 'heavy_rain') return 'heavyRain';
  if (mode === 'flood_alert') return 'floodAlert';
  if (mode === 'clear' || mode === 'overcast' || mode === 'heavyRain' || mode === 'floodAlert') {
    return mode;
  }
  return 'overcast';
}

export function toBackendWeatherMode(mode: UiWeatherMode): string {
  return mode;
}

export function toFrontendResponsiveness(state: string): ResponsivenessState {
  const lower = state.toLowerCase();
  if (
    lower === 'pending' ||
    lower === 'accepted' ||
    lower === 'declined' ||
    lower === 'need_5_min' ||
    lower === 'unconfirmed'
  ) {
    return lower;
  }
  return 'pending';
}

export function isRealProvenance(provenance: BackendProvenance | string | undefined): boolean {
  return provenance === 'real';
}
