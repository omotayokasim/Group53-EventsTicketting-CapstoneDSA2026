export async function charge({ decline = false } = {}) {
  if (typeof decline !== 'boolean') {
    throw new TypeError('decline must be a boolean.');
  }

  return decline
    ? Object.freeze({ status: 'declined' })
    : Object.freeze({ status: 'succeeded' });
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
