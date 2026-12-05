import { createHmac, timingSafeEqual } from 'node:crypto';
import { DomainError } from '../domain/errors.js';

function secretValue(secret) {
  if (typeof secret !== 'string' || secret.length < 32) {
    throw new Error('TICKET_TOKEN_SECRET must be set to at least 32 characters.');
  }
  return secret;
}

function encode(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function signature(payload, secret) {
  return createHmac('sha256', secret).update(payload).digest();
}

function invalidTicket() {
  throw new DomainError('The ticket code is invalid.', 'INVALID');
}

export function signTicketToken(reference, options = {}) {
  const secret = secretValue(options.secret);
  if (typeof reference !== 'string' || reference.trim().length === 0) {
    throw new TypeError('A booking reference is required to sign a ticket token.');
  }

  const issuedAt = options.issuedAt ?? Math.floor(Date.now() / 1000);
  if (!Number.isSafeInteger(issuedAt) || issuedAt < 0) {
    throw new TypeError('Ticket token issued-at time must be a non-negative whole number.');
  }

  const payload = encode({ reference: reference.trim(), issuedAt });
  return `${payload}.${signature(payload, secret).toString('base64url')}`;
}

export function verifyTicketToken(token, options = {}) {
  const secret = secretValue(options.secret);
  if (typeof token !== 'string') invalidTicket();

  const parts = token.split('.');
  if (parts.length !== 2 ||
      parts.some((part) => !/^[A-Za-z0-9_-]+$/.test(part))) {
    invalidTicket();
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
  } catch {
    invalidTicket();
  }

  if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
      Object.keys(payload).length !== 2 ||
      typeof payload.reference !== 'string' || payload.reference.length === 0 ||
      !Number.isSafeInteger(payload.issuedAt) || payload.issuedAt < 0 ||
      encode(payload) !== parts[0]) {
    invalidTicket();
  }

  const expected = signature(parts[0], secret);
  const supplied = Buffer.from(parts[1], 'base64url');
  if (supplied.length !== expected.length || !timingSafeEqual(expected, supplied)) {
    invalidTicket();
  }

  return Object.freeze({
    reference: payload.reference,
    issuedAt: payload.issuedAt
  });
}
