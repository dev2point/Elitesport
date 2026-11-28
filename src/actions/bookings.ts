'use server';

import { revalidatePath } from 'next/cache';
import { isDatabaseConfigured } from '@/src/db';
import {
  createBooking,
  extractDbErrorDetails,
  getDaySlots,
  type CreateBookingResult,
  type DaySlot,
} from '@/src/lib/bookings';
import type { BookingDurationMinutes } from '@/src/lib/pricing';
import {
  getPortoNovoDateStr,
  isValidDateStr,
  type SlotMinute,
} from '@/src/lib/timezone';

export async function reserveSlotAction(input: {
  date: string;
  hour: number;
  minute?: SlotMinute;
  durationMinutes?: BookingDurationMinutes;
  teamName: string;
  phone: string;
}): Promise<CreateBookingResult> {
  const result = await createBooking(input);
  revalidatePath('/');
  return result;
}

export async function fetchDaySlotsAction(
  dateStr: string,
  durationMinutes: BookingDurationMinutes = 60
): Promise<{
  ok: boolean;
  slots: DaySlot[];
  error?: string;
}> {
  const targetDate = isValidDateStr(dateStr) ? dateStr : getPortoNovoDateStr();
  const safeDuration: BookingDurationMinutes =
    durationMinutes === 90 ? 90 : 60;

  if (!isDatabaseConfigured()) {
    return {
      ok: false,
      slots: [],
      error: 'Base de données non configurée (DATABASE_URL manquant).',
    };
  }

  try {
    const slots = await getDaySlots(targetDate, undefined, undefined, safeDuration);
    return { ok: true, slots };
  } catch (error) {
    const details = extractDbErrorDetails(error);
    console.error('fetchDaySlotsAction failed:', details.code ?? 'UNKNOWN', details.message);
    return {
      ok: false,
      slots: [],
      error:
        details.code === '42P01'
          ? 'La table « bookings » est introuvable dans la base Supabase connectée.'
          : 'Impossible de charger les créneaux. Vérifiez votre connexion.',
    };
  }
}
