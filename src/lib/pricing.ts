export const HOURLY_RATE_FCFA = 25000;
export const RATE_60_MIN_FCFA = HOURLY_RATE_FCFA;
export const RATE_90_MIN_FCFA = 37500;
export const DAY_RATE_FCFA = HOURLY_RATE_FCFA;
export const NIGHT_RATE_FCFA = HOURLY_RATE_FCFA;
export const PENDING_HOLD_MINUTES = 15;

export const VALID_BOOKING_DURATIONS = [60, 90] as const;
export type BookingDurationMinutes = (typeof VALID_BOOKING_DURATIONS)[number];

export interface SlotPricing {
  priceFcfa: number;
  isNightRate: boolean;
}

export function isValidBookingDuration(
  value: unknown
): value is BookingDurationMinutes {
  return value === 60 || value === 90;
}

export function getDurationPriceFcfa(
  durationMinutes: BookingDurationMinutes = 60
): number {
  if (durationMinutes === 60) {
    return RATE_60_MIN_FCFA;
  }
  if (durationMinutes === 90) {
    return RATE_90_MIN_FCFA;
  }
  throw new RangeError(`Invalid booking duration: ${durationMinutes}`);
}

export function formatDurationLabel(durationMinutes: number): string {
  if (durationMinutes === 90) return '1h30 (90 min)';
  if (durationMinutes === 60) return '1 heure';
  return `${durationMinutes} min`;
}

export function formatDurationShort(durationMinutes: number): string {
  if (durationMinutes === 90) return '1h30';
  if (durationMinutes === 60) return '1h';
  return `${durationMinutes} min`;
}

/**
 * Integer FCFA pricing for a 60-min or 90-min slot starting at `hour` (0..23)
 * in Africa/Porto-Novo local time.
 * Flat prorata rate 24h/24: 25 000 FCFA / 1h, 37 500 FCFA / 1h30,
 * payable at 100% in full before confirmation.
 */
export function getSlotPricing(
  hour: number,
  durationMinutes: BookingDurationMinutes = 60
): SlotPricing {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    throw new RangeError(`Invalid slot hour: ${hour}`);
  }

  return {
    priceFcfa: getDurationPriceFcfa(durationMinutes),
    isNightRate: hour >= 18 || hour <= 5,
  };
}

export function formatFcfa(amount: number): string {
  const safeInt = Math.trunc(amount);
  const formatted = safeInt
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${formatted} FCFA`;
}

export function formatShortFcfa(amount: number): string {
  const safeInt = Math.trunc(amount);
  const formatted = safeInt
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${formatted} F`;
}
