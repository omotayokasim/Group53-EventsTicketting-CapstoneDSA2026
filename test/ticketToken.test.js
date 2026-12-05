import assert from 'node:assert/strict';
import { test } from 'node:test';
import { signTicketToken, verifyTicketToken } from '../src/lib/ticketToken.js';

const SECRET = 'a-separate-ticket-signing-secret-with-32-characters';

test('ticket token contains only a booking reference and issued-at time', () => {
  const token = signTicketToken('BOOKING-123', { secret: SECRET, issuedAt: 1_800_000_000 });
  const payload = JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString('utf8'));

  assert.deepEqual(Object.keys(payload).sort(), ['issuedAt', 'reference']);
  assert.deepEqual(verifyTicketToken(token, { secret: SECRET }), {
    reference: 'BOOKING-123',
    issuedAt: 1_800_000_000
  });
});

test('edited and unsigned ticket tokens are rejected', () => {
  const token = signTicketToken('BOOKING-123', { secret: SECRET, issuedAt: 1_800_000_000 });
  const [payload, signature] = token.split('.');
  const replacement = signature[0] === 'A' ? 'B' : 'A';

  assert.throws(
    () => verifyTicketToken(`${payload}.${replacement}${signature.slice(1)}`, { secret: SECRET }),
    (error) => error.code === 'INVALID'
  );
  assert.throws(
    () => verifyTicketToken('made-up-code', { secret: SECRET }),
    (error) => error.code === 'INVALID'
  );
});

test('ticket signing requires an explicit sufficiently long secret', () => {
  assert.throws(() => signTicketToken('BOOKING-123'), /TICKET_TOKEN_SECRET/);
  assert.throws(() => signTicketToken('BOOKING-123', { secret: 'short' }), /TICKET_TOKEN_SECRET/);
});
