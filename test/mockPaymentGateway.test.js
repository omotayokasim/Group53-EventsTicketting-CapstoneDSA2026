import assert from 'node:assert/strict';
import { test } from 'node:test';
import { charge } from '../src/lib/mockPaymentGateway.js';

test('mock payments accept only the two documented test tokens', async () => {
  const success = await charge({
    paymentToken: 'tok_success',
    bookingReference: 'mock-booking-success',
    amountCents: 2500,
    idempotencyKey: 'mock-attempt-success-0001'
  });
  const decline = await charge({
    paymentToken: 'tok_declined',
    bookingReference: 'mock-booking-decline',
    amountCents: 2500,
    idempotencyKey: 'mock-attempt-decline-0001'
  });

  assert.deepEqual(success, { status: 'succeeded' });
  assert.deepEqual(decline, { status: 'declined' });
  assert.equal(Object.isFrozen(success), true);
  assert.equal(Object.isFrozen(decline), true);
});

test('mock payment retries are idempotent and reject key reuse with different details', async () => {
  const request = {
    paymentToken: 'tok_success',
    bookingReference: 'mock-idempotent-booking',
    amountCents: 1200,
    idempotencyKey: 'mock-attempt-repeat-0001'
  };
  assert.deepEqual(await charge(request), { status: 'succeeded' });
  assert.deepEqual(await charge(request), { status: 'succeeded' });
  assert.deepEqual(await charge({ ...request, amountCents: 1300 }), {
    status: 'idempotency_conflict'
  });
  assert.deepEqual(await charge({ ...request, paymentToken: 'tok_declined' }), {
    status: 'idempotency_conflict'
  });
});

test('mock payment rejects unsupported tokens and malformed idempotency keys', async () => {
  const request = {
    bookingReference: 'mock-invalid-booking',
    amountCents: 500,
    idempotencyKey: 'mock-attempt-invalid-0001'
  };
  for (const paymentToken of [null, 'real-card-number', '']) {
    await assert.rejects(
      charge({ ...request, paymentToken }),
      (error) => error instanceof TypeError && /paymentToken/.test(error.message)
    );
  }
  await assert.rejects(
    charge({ ...request, paymentToken: 'tok_success', idempotencyKey: 'short' }),
    (error) => error instanceof TypeError && /Idempotency key/.test(error.message)
  );
});
