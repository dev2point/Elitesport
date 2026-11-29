import { NextRequest, NextResponse } from 'next/server';
import { isDatabaseConfigured } from '@/src/db';
import { getBookingById } from '@/src/lib/bookings';
import { generateBookingPdf, resolveBookingQrUrl } from '@/src/lib/booking-pdf';
import { bookingIdSchema } from '@/src/lib/validations';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: 'Service momentanément indisponible.' },
      { status: 503 }
    );
  }

  const { id } = await context.params;
  const parsed = bookingIdSchema.safeParse(id);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: 'Identifiant de réservation invalide.' },
      { status: 400 }
    );
  }

  const booking = await getBookingById(parsed.data);
  if (!booking) {
    return NextResponse.json(
      { ok: false, error: 'Réservation introuvable.' },
      { status: 404 }
    );
  }

  let qrUrl: string;
  try {
    qrUrl = resolveBookingQrUrl(booking.id);
  } catch {
    return NextResponse.json(
      {
        ok: false,
        error: 'La configuration APP_URL est invalide. Contactez le gérant.',
      },
      { status: 503 }
    );
  }

  const pdfBytes = await generateBookingPdf(booking, qrUrl);

  const safeRef = booking.reference.replace(/[^A-Z0-9-]/g, '');

  return new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="fiche-reservation-${safeRef}.pdf"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
