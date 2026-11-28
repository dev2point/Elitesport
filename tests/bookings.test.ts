import { describe, expect, it } from 'bun:test';
import type { Database } from '@/src/db';
import { createBooking, getDaySlots, isPostgresExclusionError } from '@/src/lib/bookings';
import * as pricing from '@/src/lib/pricing';
import {
  buildPortoNovoSlotRange,
  formatPortoNovoSlotRangeFromDates,
  formatSlotRangeLabel,
  getPortoNovoDateStr,
  getUpcoming7Days,
} from '@/src/lib/timezone';
import { createBookingSchema } from '@/src/lib/validations';

describe('Full-payment-only pricing rules (60 min & 90 min)', () => {
  it('exports flat prorata pricing surface without deposit or payment stages', () => {
    expect(Object.keys(pricing).sort()).toEqual([
      'DAY_RATE_FCFA',
      'HOURLY_RATE_FCFA',
      'NIGHT_RATE_FCFA',
      'PENDING_HOLD_MINUTES',
      'RATE_60_MIN_FCFA',
      'RATE_90_MIN_FCFA',
      'VALID_BOOKING_DURATIONS',
      'formatDurationLabel',
      'formatDurationShort',
      'formatFcfa',
      'formatShortFcfa',
      'getDurationPriceFcfa',
      'getSlotPricing',
      'isValidBookingDuration',
    ]);
    expect('DEPOSIT_PERCENTAGE' in pricing).toBe(false);
    expect('getPaymentProgress' in pricing).toBe(false);
    expect('PaymentStage' in pricing).toBe(false);
    expect('PaymentProgress' in pricing).toBe(false);
  });

  it('charges 25 000 FCFA for 60 min and 37 500 FCFA for 90 min, 24h/24', () => {
    expect(pricing.HOURLY_RATE_FCFA).toBe(25000);
    expect(pricing.RATE_60_MIN_FCFA).toBe(25000);
    expect(pricing.RATE_90_MIN_FCFA).toBe(37500);
    expect(pricing.PENDING_HOLD_MINUTES).toBe(15);

    for (let hour = 0; hour < 24; hour++) {
      const slot60 = pricing.getSlotPricing(hour, 60);
      expect(Object.keys(slot60)).toEqual(['priceFcfa', 'isNightRate']);
      expect(slot60.priceFcfa).toBe(25000);
      expect(Number.isInteger(slot60.priceFcfa)).toBe(true);
      expect(slot60.isNightRate).toBe(hour >= 18 || hour <= 5);

      const slot90 = pricing.getSlotPricing(hour, 90);
      expect(slot90.priceFcfa).toBe(37500);
      expect(Number.isInteger(slot90.priceFcfa)).toBe(true);
      expect(slot90.isNightRate).toBe(hour >= 18 || hour <= 5);
    }
  });

  it('formats integer FCFA amounts and durations cleanly', () => {
    expect(pricing.formatFcfa(25000)).toBe('25 000 FCFA');
    expect(pricing.formatFcfa(37500)).toBe('37 500 FCFA');
    expect(pricing.formatShortFcfa(37500)).toBe('37 500 F');
    expect(pricing.formatDurationLabel(60)).toBe('1 heure');
    expect(pricing.formatDurationLabel(90)).toBe('1h30 (90 min)');
    expect(pricing.formatDurationShort(90)).toBe('1h30');
  });
});

describe('Africa/Porto-Novo (+01:00) timezone & 30-min cadence logic', () => {
  it('builds exact UTC timestamps for +01:00 offset across midnight and 90-min slots', () => {
    const slot60 = buildPortoNovoSlotRange('2026-11-20', 23);
    expect(slot60.startsAt.toISOString()).toBe('2026-11-20T22:00:00.000Z');
    expect(slot60.endsAt.toISOString()).toBe('2026-11-20T23:00:00.000Z');

    const slot90 = buildPortoNovoSlotRange('2026-11-20', 23, 30, 90);
    expect(slot90.startsAt.toISOString()).toBe('2026-11-20T22:30:00.000Z');
    expect(slot90.endsAt.toISOString()).toBe('2026-11-21T00:00:00.000Z');
  });

  it('formats full hours and half-hour slot labels accurately', () => {
    expect(formatSlotRangeLabel(18, 0, 60)).toBe('18h–19h');
    expect(formatSlotRangeLabel(18, 0, 90)).toBe('18h00–19h30');
    expect(formatSlotRangeLabel(18, 30, 90)).toBe('18h30–20h00');
    expect(formatSlotRangeLabel(23, 30, 90)).toBe('23h30–01h00');

    const { startsAt, endsAt } = buildPortoNovoSlotRange('2026-11-20', 18, 30, 90);
    expect(formatPortoNovoSlotRangeFromDates(startsAt, endsAt)).toBe('18h30–20h00');
  });

  it('computes Porto-Novo date without relying on server TZ', () => {
    const utcLate = new Date('2026-11-18T23:30:00.000Z');
    expect(getPortoNovoDateStr(utcLate)).toBe('2026-11-19');
    expect(getUpcoming7Days(utcLate)).toHaveLength(7);
  });
});

describe('Benin phone, minute, and duration validation', () => {
  it('accepts 8 to 10 digits with optional +229 and defaults minute=0, duration=60', () => {
    const a = createBookingSchema.safeParse({
      date: '2026-11-20',
      hour: 18,
      teamName: 'FC Godomey',
      phone: '97000000',
    });
    const b = createBookingSchema.safeParse({
      date: '2026-11-20',
      hour: 18,
      minute: 30,
      durationMinutes: 90,
      teamName: 'FC Godomey',
      phone: '+229 01 97 00 00 00',
    });
    expect(a.success).toBe(true);
    if (a.success) {
      expect(a.data.minute).toBe(0);
      expect(a.data.durationMinutes).toBe(60);
    }
    expect(b.success).toBe(true);
    if (b.success) {
      expect(b.data.minute).toBe(30);
      expect(b.data.durationMinutes).toBe(90);
      expect(b.data.phone).toBe('+2290197000000');
    }
  });

  it('rejects invalid phone lengths, minutes, and durations', () => {
    const badPhone = createBookingSchema.safeParse({
      date: '2026-11-20',
      hour: 18,
      teamName: 'FC Godomey',
      phone: '1234567',
    });
    const badMinute = createBookingSchema.safeParse({
      date: '2026-11-20',
      hour: 18,
      minute: 15,
      durationMinutes: 60,
      teamName: 'FC Godomey',
      phone: '0197000000',
    });
    const badDuration = createBookingSchema.safeParse({
      date: '2026-11-20',
      hour: 18,
      minute: 0,
      durationMinutes: 120,
      teamName: 'FC Godomey',
      phone: '0197000000',
    });
    expect(badPhone.success).toBe(false);
    expect(badMinute.success).toBe(false);
    expect(badDuration.success).toBe(false);
  });
});

describe('Concurrent booking exclusion (23P01) & 30-min / 90-min slot availability', () => {
  it('detects Postgres 23P01 error nested under cause', () => {
    const wrapped = new Error('Failed query', {
      cause: Object.assign(new Error('conflicting key value violates exclusion constraint'), {
        code: '23P01',
      }),
    });
    expect(isPostgresExclusionError(wrapped)).toBe(true);
  });

  it('allows only one overlapping booking and correctly chains 19h30 after 18h00–19h30', async () => {
    const stored: Array<{
      id: string;
      startsAt: Date;
      endsAt: Date;
      teamName: string;
      phone: string;
      status: 'pending' | 'confirmed' | 'cancelled' | 'completed';
      source: 'online' | 'manual';
      priceFcfa: number;
      depositFcfa: number;
      expiresAt: Date | null;
      createdAt: Date;
    }> = [];

    const mockDb = {
      update: () => ({
        set: () => ({
          where: async () => [],
        }),
      }),
      select: () => ({
        from: () => ({
          where: async () =>
            stored.filter((r) => r.status === 'pending' || r.status === 'confirmed'),
        }),
      }),
      insert: () => ({
        values: (vals: {
          startsAt: Date;
          endsAt: Date;
          teamName: string;
          phone: string;
          status: 'pending';
          source: 'online';
          priceFcfa: number;
          depositFcfa: number;
          expiresAt: Date;
        }) => ({
          returning: async () => {
            const overlaps = stored.some(
              (r) =>
                (r.status === 'pending' || r.status === 'confirmed') &&
                r.startsAt.getTime() < vals.endsAt.getTime() &&
                r.endsAt.getTime() > vals.startsAt.getTime()
            );
            if (overlaps) {
              throw new Error('Failed query', {
                cause: Object.assign(new Error('exclusion violation'), {
                  code: '23P01',
                }),
              });
            }
            const row = {
              id: `11111111-1111-4111-8111-11111111111${stored.length + 1}`,
              startsAt: vals.startsAt,
              endsAt: vals.endsAt,
              teamName: vals.teamName,
              phone: vals.phone,
              status: 'pending' as const,
              source: 'online' as const,
              priceFcfa: vals.priceFcfa,
              depositFcfa: vals.depositFcfa,
              expiresAt: vals.expiresAt,
              createdAt: new Date(),
            };
            stored.push(row);
            return [row];
          },
        }),
      }),
    } as unknown as Database;

    const fixedNow = new Date('2026-11-20T10:00:00.000Z');
    // Book 18:00 for 90 minutes (18h00–19h30) concurrently with 19:00 for 60 minutes
    const [res90, resOverlap] = await Promise.all([
      createBooking(
        {
          date: '2026-11-21',
          hour: 18,
          minute: 0,
          durationMinutes: 90,
          teamName: 'Aigles FC',
          phone: '0197111111',
        },
        mockDb,
        fixedNow
      ),
      createBooking(
        {
          date: '2026-11-21',
          hour: 19,
          minute: 0,
          durationMinutes: 60,
          teamName: 'Lions FC',
          phone: '0197222222',
        },
        mockDb,
        fixedNow
      ),
    ]);

    const successes = [res90, resOverlap].filter((r) => r.ok);
    const failures = [res90, resOverlap].filter((r) => !r.ok);

    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(1);
    if (!failures[0].ok) {
      expect(failures[0].code).toBe('SLOT_TAKEN');
      expect(failures[0].error).toBe("Ce créneau vient d'être pris");
    }

    // Ensure 18:00 (90 min) won, or if order differed let's verify clean deterministic test too
    if (res90.ok) {
      expect(res90.booking.priceFcfa).toBe(37500);
      expect(res90.booking.durationMinutes).toBe(90);
      expect(res90.booking.timeLabel).toBe('18h00–19h30');
      expect(Object.keys(res90.booking)).not.toContain('depositFcfa');
      expect(Object.keys(res90.booking)).not.toContain('paidFcfa');
      expect(stored[0]?.depositFcfa).toBe(37500);

      // Verify 48 half-hour slots in 60-min mode: 17h30, 18h00, 18h30, 19h00 taken; 17h00 & 19h30 free!
      const slots60 = await getDaySlots('2026-11-21', mockDb, fixedNow, 60);
      expect(slots60).toHaveLength(48);
      const findSlot = (list: typeof slots60, h: number, m: 0 | 30) =>
        list.find((s) => s.hour === h && s.minute === m);

      expect(findSlot(slots60, 17, 0)?.state).toBe('free');
      expect(findSlot(slots60, 17, 30)?.state).toBe('taken');
      expect(findSlot(slots60, 18, 0)?.state).toBe('taken');
      expect(findSlot(slots60, 18, 30)?.state).toBe('taken');
      expect(findSlot(slots60, 19, 0)?.state).toBe('taken');
      expect(findSlot(slots60, 19, 30)?.state).toBe('free');
      expect(findSlot(slots60, 19, 30)?.label).toBe('19h30–20h30');

      // Verify 48 half-hour slots in 90-min mode: 16h30 free, 17h00 taken (overlaps 18h00), 19h30 free!
      const slots90 = await getDaySlots('2026-11-21', mockDb, fixedNow, 90);
      expect(slots90).toHaveLength(48);
      expect(findSlot(slots90, 16, 30)?.state).toBe('free');
      expect(findSlot(slots90, 17, 0)?.state).toBe('taken');
      expect(findSlot(slots90, 19, 30)?.state).toBe('free');
      expect(findSlot(slots90, 19, 30)?.priceFcfa).toBe(37500);
      expect(findSlot(slots90, 19, 30)?.label).toBe('19h30–21h00');
    }
  });
});
