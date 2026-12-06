const TEST_PAYMENT_TOKENS = new Set(['tok_success', 'tok_declined']);
const paymentAttempts = new Map();

export async function charge({
  paymentToken = 'tok_success',
  bookingReference,
  amountCents,
  idempotencyKey
} = {}) {
  if (!TEST_PAYMENT_TOKENS.has(paymentToken)) {
    throw new TypeError('paymentToken must be a supported mock payment token.');
  }
  if (typeof bookingReference !== 'string' || bookingReference.length === 0) {
    throw new TypeError('A booking reference is required for payment.');
  }
  if (!Number.isSafeInteger(amountCents) || amountCents < 0) {
    throw new TypeError('Payment amount must be a non-negative whole number of cents.');
  }
  if (typeof idempotencyKey !== 'string' || idempotencyKey.length < 16 || idempotencyKey.length > 128) {
    throw new TypeError('Idempotency key must be 16 to 128 characters.');
  }

  const key = `${bookingReference}:${idempotencyKey}`;
  const fingerprint = `${paymentToken}:${amountCents}`;
  const previous = paymentAttempts.get(key);
  if (previous) {
    return Object.freeze(previous.fingerprint === fingerprint
      ? { ...previous.result }
      : { status: 'idempotency_conflict' });
  }

  const result = Object.freeze({
    status: paymentToken === 'tok_declined' ? 'declined' : 'succeeded'
  });
  paymentAttempts.set(key, { fingerprint, result });
  return result;
}

export async function refund({ bookingReference, amountCents } = {}) {
  if (typeof bookingReference !== 'string' || bookingReference.length === 0) {
    throw new TypeError('A booking reference is required for a refund.');
  }
  if (!Number.isSafeInteger(amountCents) || amountCents < 0) {
    throw new TypeError('Refund amount must be a non-negative whole number of cents.');
  }

  return Object.freeze({ status: 'succeeded', bookingReference, amountCents });
}
