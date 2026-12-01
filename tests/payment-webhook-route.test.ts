import { afterAll, afterEach, describe, expect, it, mock } from 'bun:test';
import { NextRequest } from 'next/server';
import * as realPayments from '@/src/lib/payments';

const processVerifiedFeexPayTransactionMock = mock(async () => ({
  ok: true as const,
  idempotent: false,
  paymentStatus: 'successful' as const,
  bookingId: '11111111-1111-4111-8111-111111111111',
  bookingStatus: 'confirmed' as const,
  amountFcfa: 25000,
  operator: 'MTN BJ',
  transactionRef: 'tx_test_12345',
}));

mock.module('@/src/lib/payments', () => ({
  ...realPayments,
  processVerifiedFeexPayTransaction: processVerifiedFeexPayTransactionMock,
}));

const { POST } = await import('@/app/api/webhooks/payment/route');

const ORIGINAL_WEBHOOK_SECRET = process.env.FEEXPAY_WEBHOOK_SECRET;

afterEach(() => {
  processVerifiedFeexPayTransactionMock.mockClear();
  if (ORIGINAL_WEBHOOK_SECRET === undefined) {
    delete process.env.FEEXPAY_WEBHOOK_SECRET;
  } else {
    process.env.FEEXPAY_WEBHOOK_SECRET = ORIGINAL_WEBHOOK_SECRET;
  }
});

afterAll(() => {
  mock.module('@/src/lib/payments', () => ({ ...realPayments }));
});

describe('POST /api/webhooks/payment', () => {
  it('returns 503 when FEEXPAY_WEBHOOK_SECRET is missing and does not process payment', async () => {
    delete process.env.FEEXPAY_WEBHOOK_SECRET;

    const req = new NextRequest('http://localhost/api/webhooks/payment', {
      method: 'POST',
      body: JSON.stringify({ reference: 'tx_test_12345' }),
      headers: { 'content-type': 'application/json' },
    });

    const response = await POST(req);
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(503);
    expect(body.ok).toBe(false);
    expect(body.code).toBe('NOT_CONFIGURED');
    expect(processVerifiedFeexPayTransactionMock).not.toHaveBeenCalled();
  });
});
