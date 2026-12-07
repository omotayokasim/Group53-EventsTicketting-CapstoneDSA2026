import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createClock } from '../src/lib/clock.js';
import { createApp } from '../src/http/app.js';
import { signTicketToken } from '../src/lib/ticketToken.js';
import { signToken } from '../src/lib/token.js';
import { createMemoryRepository } from '../src/repositories/memory.js';

const AUTH_SECRET = 'test-login-secret-with-at-least-thirty-two-characters';
const TICKET_SECRET = 'separate-test-ticket-secret-with-at-least-32-characters';
const CHECKED_IN_AT = '2027-06-15T12:30:00.000Z';

async function createFixture(status = 'paid') {
  const repository = createMemoryRepository();
  const event = {
    id: 'checkin-event',
    organizerId: 'organizer',
    title: 'Check-in Event',
    city: 'Lagos',
    venue: 'Civic Centre',
    date: '2027-06-15',
    status: 'published',
    published: true
  };
  await repository.saveEvent(event);
  await repository.saveTier({
    id: 'checkin-tier',
    eventId: event.id,
    name: 'General',
    priceCents: 1500,
    capacity: 10,
    sold: 1
  });
  const booking = {
    id: 'checkin-booking',
    reference: 'CHECKIN-123',
    userId: 'attendee-1',
    eventId: event.id,
    tierId: 'checkin-tier',
    quantity: 1,
    priceCents: 1500,
    totalCents: 1500,
    status,
    createdAt: CHECKED_IN_AT,
    expiresAt: null,
    refundCents: status === 'refunded' ? 1500 : 0,
    cancelReason: status === 'cancelled' || status === 'refunded' ? 'attendee' : null
  };
  await repository.saveBooking(booking);
  const clock = createClock(() => new Date(CHECKED_IN_AT));
  const app = createApp({
    repository,
    tokenSecret: AUTH_SECRET,
    ticketTokenSecret: TICKET_SECRET,
    clock,
    runMaintenance: false
  });
  await new Promise((resolve, reject) => {
    app.once('error', reject);
    app.listen(0, '127.0.0.1', resolve);
  });
  const baseUrl = `http://127.0.0.1:${app.address().port}`;
  const code = signTicketToken(booking.reference, {
    secret: TICKET_SECRET,
    issuedAt: 1_800_000_000
  });
  return {
    app,
    baseUrl,
    booking,
    code,
    close: () => new Promise((resolve, reject) => {
      app.close((error) => error ? reject(error) : resolve());
    })
  };
}

function bearer(role = 'staff') {
  const token = signToken({
    id: `${role}-user`,
    email: `${role}@example.test`,
    role
  }, { secret: AUTH_SECRET });
  return `Bearer ${token}`;
}

async function postCheckin(baseUrl, code, eventId = 'checkin-event', role = 'staff') {
  const response = await fetch(`${baseUrl}/api/checkin`, {
    method: 'POST',
    headers: {
      authorization: bearer(role),
      'content-type': 'application/json'
    },
    body: JSON.stringify({ eventId, code })
  });
  return { status: response.status, body: await response.json() };
}

test('forged ticket codes are rejected as INVALID', async () => {
  const fixture = await createFixture();
  try {
    const [payload, signature] = fixture.code.split('.');
    const forgedCode = `${payload}.${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}`;
    const response = await postCheckin(fixture.baseUrl, forgedCode);
    assert.equal(response.status, 400);
    assert.equal(response.body.error.code, 'INVALID');
  } finally {
    await fixture.close();
  }
});

test('only staff can check in and cancelled bookings are rejected', async () => {
  const wrongRoleFixture = await createFixture();
  try {
    const response = await postCheckin(
      wrongRoleFixture.baseUrl,
      wrongRoleFixture.code,
      'checkin-event',
      'attendee'
    );
    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
  } finally {
    await wrongRoleFixture.close();
  }

  const cancelledFixture = await createFixture('cancelled');
  try {
    const response = await postCheckin(cancelledFixture.baseUrl, cancelledFixture.code);
    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, 'BOOKING_CANCELLED');
  } finally {
    await cancelledFixture.close();
  }
});

test('a ticket is admitted once and a duplicate reports the first check-in time', async () => {
  const fixture = await createFixture();
  try {
    const first = await postCheckin(fixture.baseUrl, fixture.code);
    assert.equal(first.status, 200);
    assert.equal(first.body.checkedInAt, CHECKED_IN_AT);

    const duplicate = await postCheckin(fixture.baseUrl, fixture.code);
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.body.error.code, 'DUPLICATE_SCAN');
    assert.equal(duplicate.body.error.checkedInAt, CHECKED_IN_AT);
  } finally {
    await fixture.close();
  }
});

test('two simultaneous staff scans admit exactly one request', async () => {
  const fixture = await createFixture();
  try {
    const responses = await Promise.all([
      postCheckin(fixture.baseUrl, fixture.code),
      postCheckin(fixture.baseUrl, fixture.code)
    ]);

    assert.equal(responses.filter((response) => response.status === 200).length, 1);
    assert.equal(responses.filter((response) =>
      response.body.error?.code === 'DUPLICATE_SCAN'
    ).length, 1);
  } finally {
    await fixture.close();
  }
});

test('a valid ticket for another event is rejected', async () => {
  const fixture = await createFixture();
  try {
    const response = await postCheckin(fixture.baseUrl, fixture.code, 'other-event');
    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, 'WRONG_EVENT');
  } finally {
    await fixture.close();
  }
});

test('paid bookings return a signed ticket code without personal data in its payload', async () => {
  const fixture = await createFixture();
  try {
    const token = signToken({
      id: 'attendee-1',
      email: 'attendee@example.test',
      role: 'attendee'
    }, { secret: AUTH_SECRET });
    const response = await fetch(`${fixture.baseUrl}/api/bookings`, {
      headers: { authorization: `Bearer ${token}` }
    });
    assert.equal(response.status, 200);
    const [booking] = await response.json();
    assert.equal(typeof booking.ticketToken, 'string');
    const payload = JSON.parse(Buffer.from(
      booking.ticketToken.split('.')[0],
      'base64url'
    ).toString('utf8'));
    assert.deepEqual(Object.keys(payload).sort(), ['issuedAt', 'reference']);
    assert.equal(payload.reference, fixture.booking.reference);
  } finally {
    await fixture.close();
  }
});
