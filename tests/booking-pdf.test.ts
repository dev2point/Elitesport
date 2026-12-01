import { afterAll, afterEach, describe, expect, it, mock } from 'bun:test';
import { NextRequest } from 'next/server';
import { PDFDocument } from 'pdf-lib';
import * as realBookings from '@/src/lib/bookings';
import * as realDb from '@/src/db';
import { formatFcfa } from '@/src/lib/pricing';
import * as realBookingPdf from '@/src/lib/booking-pdf';

type BookingDetails = realBookings.BookingDetails;

const {
  generateBookingPdf,
  generateBookingQrPng,
  normalizeWinAnsiText,
  resolveAppOrigin,
  resolveBookingQrUrl,
} = realBookingPdf;

const sampleBooking: BookingDetails = {
  id: '11111111-1111-4111-8111-111111111111',
  reference: 'ESG-111111',
  dateStr: '2026-11-22',
  dateLabel: 'Dimanche 22 Nov 2026',
  timeLabel: '18h30-20h00',
  durationMinutes: 90,
  startsAtIso: '2026-11-22T17:30:00.000Z',
  endsAtIso: '2026-11-22T19:00:00.000Z',
  teamName: 'Équipe Étoile Bénin ⚽',
  phone: '0197000000',
  status: 'confirmed',
  priceFcfa: 37500,
  expiresAtIso: null,
};

const originalAppUrl = process.env.APP_URL;
const originalBetterAuthUrl = process.env.BETTER_AUTH_URL;

let capturedQrPayload: string | undefined;

const generateBookingPdfMock = mock(
  async (_booking: BookingDetails, qrPayload: string): Promise<Uint8Array> => {
    capturedQrPayload = qrPayload;
    return new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]);
  }
);

// Bun keeps module mocks across test files; spread the real modules so later
// suites still see every export.
mock.module('@/src/lib/bookings', () => ({
  ...realBookings,
  getBookingById: mock(
    async (_id: string): Promise<BookingDetails | null> => sampleBooking
  ),
}));

mock.module('@/src/db', () => ({
  ...realDb,
  isDatabaseConfigured: () => true,
}));

mock.module('@/src/lib/booking-pdf', () => ({
  ...realBookingPdf,
  generateBookingPdf: generateBookingPdfMock,
}));

const { GET } = await import('@/app/api/bookings/[id]/pdf/route');

afterEach(() => {
  if (originalAppUrl === undefined) {
    delete process.env.APP_URL;
  } else {
    process.env.APP_URL = originalAppUrl;
  }

  if (originalBetterAuthUrl === undefined) {
    delete process.env.BETTER_AUTH_URL;
  } else {
    process.env.BETTER_AUTH_URL = originalBetterAuthUrl;
  }

  capturedQrPayload = undefined;
});

afterAll(() => {
  mock.module('@/src/db', () => ({ ...realDb }));
  mock.module('@/src/lib/bookings', () => ({ ...realBookings }));
  mock.module('@/src/lib/booking-pdf', () => ({ ...realBookingPdf }));
});

describe('resolveAppOrigin', () => {
  it('normalizes a configured http(s) origin', () => {
    expect(resolveAppOrigin(' https://elitesport.bj/ ')).toBe(
      'https://elitesport.bj'
    );
    expect(resolveAppOrigin('http://elitesport.bj')).toBe(
      'http://elitesport.bj'
    );
  });

  it('throws for missing, placeholder, or non-http(s) values', () => {
    expect(() => resolveAppOrigin('')).toThrow(/APP_URL/);
    expect(() => resolveAppOrigin('   ')).toThrow(/APP_URL/);
    expect(() => resolveAppOrigin('MY_APP_URL')).toThrow(/APP_URL/);
    expect(() => resolveAppOrigin('javascript:alert(1)')).toThrow(/APP_URL/);
    expect(() => resolveAppOrigin('ftp://elitesport.bj')).toThrow(/APP_URL/);
  });
});

describe('Booking PDF & QR code generation', () => {
  it('sanitizes WinAnsi text and strips emojis or narrow spaces cleanly', () => {
    expect(normalizeWinAnsiText('37\u202f500\u00a0FCFA — Équipe ⚽')).toBe(
      '37 500 FCFA - Équipe'
    );
  });

  it('resolves the canonical verification URL only from the configured origin', () => {
    expect(
      resolveBookingQrUrl(sampleBooking.id, 'https://elitesport.bj')
    ).toBe(`https://elitesport.bj/reservation/${sampleBooking.id}`);

    expect(
      resolveBookingQrUrl(
        sampleBooking.id,
        ' https://elitesport.bj/path?ignored=1 '
      )
    ).toBe(`https://elitesport.bj/reservation/${sampleBooking.id}`);
  });

  it('throws when the configured origin is missing, placeholder, or unsupported', () => {
    expect(() => resolveBookingQrUrl(sampleBooking.id, '')).toThrow(/APP_URL/);
    expect(() => resolveBookingQrUrl(sampleBooking.id, 'MY_APP_URL')).toThrow(
      /APP_URL/
    );
    expect(() =>
      resolveBookingQrUrl(sampleBooking.id, 'javascript:alert(1)')
    ).toThrow(/APP_URL/);
    expect(() =>
      resolveBookingQrUrl(sampleBooking.id, 'ftp://elitesport.bj')
    ).toThrow(/APP_URL/);
  });

  it('does not fall back to BETTER_AUTH_URL or localhost when APP_URL is missing', () => {
    delete process.env.APP_URL;
    process.env.BETTER_AUTH_URL = 'https://better.example';

    expect(() => resolveBookingQrUrl(sampleBooking.id)).toThrow(/APP_URL/);
  });

  it('generates a valid PNG QR buffer and loadable single-page A5 PDF document', async () => {
    const qrUrl = resolveBookingQrUrl(sampleBooking.id, 'https://elitesport.bj');
    const qrPng = await generateBookingQrPng(qrUrl);

    // PNG magic bytes: 89 50 4E 47
    expect(qrPng[0]).toBe(0x89);
    expect(qrPng[1]).toBe(0x50);
    expect(qrPng[2]).toBe(0x4e);
    expect(qrPng[3]).toBe(0x47);

    const pdfBytes = await generateBookingPdf(sampleBooking, qrUrl);
    const header = Buffer.from(pdfBytes.slice(0, 5)).toString('ascii');
    expect(header).toBe('%PDF-');

    const loaded = await PDFDocument.load(pdfBytes);
    expect(loaded.getPageCount()).toBe(1);
    expect(loaded.getTitle()).toBe('Fiche de reservation ESG-111111');
    expect(normalizeWinAnsiText(formatFcfa(sampleBooking.priceFcfa))).toBe(
      '37 500 FCFA'
    );

    const pendingPdfBytes = await generateBookingPdf(
      { ...sampleBooking, status: 'pending' },
      qrUrl
    );
    expect(Buffer.from(pendingPdfBytes).toString('latin1')).not.toContain('ACOMPTE');
  });
});

describe('PDF route QR origin hardening', () => {
  function buildRequest(): NextRequest {
    return new NextRequest(
      `https://request.example/api/bookings/${sampleBooking.id}/pdf`,
      {
        headers: {
          host: 'attacker.example',
          'x-forwarded-host': 'attacker.example',
          'x-forwarded-proto': 'http',
        },
      }
    );
  }

  it('ignores request headers and derives the QR payload from APP_URL', async () => {
    process.env.APP_URL = 'https://elitesport.bj';

    const response = await GET(buildRequest(), {
      params: Promise.resolve({ id: sampleBooking.id }),
    });

    expect(response.status).toBe(200);
    expect(capturedQrPayload).toBe(
      `https://elitesport.bj/reservation/${sampleBooking.id}`
    );
  });

  it('returns a French 503 error when APP_URL is not configured', async () => {
    delete process.env.APP_URL;

    const response = await GET(buildRequest(), {
      params: Promise.resolve({ id: sampleBooking.id }),
    });

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      ok: false,
      error: 'La configuration APP_URL est invalide. Contactez le gérant.',
    });
  });

  it('returns a French 503 error when APP_URL is a placeholder', async () => {
    process.env.APP_URL = 'MY_APP_URL';

    const response = await GET(buildRequest(), {
      params: Promise.resolve({ id: sampleBooking.id }),
    });

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      ok: false,
      error: 'La configuration APP_URL est invalide. Contactez le gérant.',
    });
  });
});
