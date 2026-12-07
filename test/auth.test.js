import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../src/http/app.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { signToken } from '../src/lib/token.js';
import { hashPassword, verifyPassword } from '../src/lib/password.js';

const TEST_TOKEN_SECRET = 'test-secret-with-at-least-thirty-two-characters';
const TEST_TICKET_TOKEN_SECRET = 'different-test-ticket-secret-with-32-characters';

async function startTestServer(options = {}) {
  const server = createApp({
    tokenSecret: TEST_TOKEN_SECRET,
    ticketTokenSecret: TEST_TICKET_TOKEN_SECRET,
    ...options
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    })
  };
}

async function requestJson(baseUrl, pathname, { method = 'GET', token, body } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { statusCode: response.status, body: await response.json() };
}

async function signup(baseUrl, email, role = 'attendee') {
  const response = await requestJson(baseUrl, '/api/auth/signup', {
    method: 'POST',
    body: { email, password: 'correct horse battery', role }
  });
  assert.equal(response.statusCode, 201);
  return response.body;
}

function assertError(response, statusCode, code) {
  assert.equal(response.statusCode, statusCode);
  assert.equal(response.body.error.code, code);
  assert.equal(typeof response.body.error.message, 'string');
}

test('signup hashes passwords, prevents duplicate emails, and login errors are indistinguishable', async () => {
  const repository = createMemoryRepository();
  const server = await startTestServer({ repository });

  try {
    const shortPassword = await requestJson(server.baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: { email: 'short@example.test', password: 'short' }
    });
    assertError(shortPassword, 400, 'VALIDATION');

    const created = await signup(server.baseUrl, 'Person@Example.test');
    assert.equal(created.user.email, 'person@example.test');
    assert.equal(created.user.name, 'person@example.test');
    assert.equal(created.user.role, 'attendee');
    assert.equal(typeof created.token, 'string');
    assert.equal('password' in created, false);
    assert.equal('passwordHash' in created, false);
    assert.equal('password_hash' in created, false);

    const stored = await repository.getUserById(created.user.id);
    assert.notEqual(stored.passwordHash, 'correct horse battery');
    assert.equal(await verifyPassword('correct horse battery', stored.passwordHash), true);
    assert.notEqual(
      await hashPassword('same password'),
      await hashPassword('same password'),
      'each password hash must use a fresh random salt'
    );

    const currentUser = await requestJson(server.baseUrl, '/api/auth/me', { token: created.token });
    assert.equal(currentUser.statusCode, 200);
    assert.deepEqual(currentUser.body, created.user);

    const duplicate = await requestJson(server.baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: { email: 'PERSON@example.test', password: 'correct horse battery' }
    });
    assertError(duplicate, 409, 'EMAIL_TAKEN');

    const correctLogin = await requestJson(server.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'person@example.test', password: 'correct horse battery' }
    });
    assert.equal(correctLogin.statusCode, 200);
    assert.equal(correctLogin.body.user.id, created.user.id);

    const wrongPassword = await requestJson(server.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'person@example.test', password: 'wrong password' }
    });
    const unknownEmail = await requestJson(server.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'missing@example.test', password: 'wrong password' }
    });
    assertError(wrongPassword, 401, 'INVALID_CREDENTIALS');
    assertError(unknownEmail, 401, 'INVALID_CREDENTIALS');
    assert.equal(wrongPassword.body.error.message, unknownEmail.body.error.message);
  } finally {
    await server.close();
  }
});

test('signup stores and returns display names for the header and organizer bookings', async () => {
  const server = await startTestServer({ repository: createMemoryRepository() });

  try {
    const organizer = await requestJson(server.baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: {
        name: '  Event Organizer  ',
        email: 'organizer-name@example.test',
        password: 'correct horse battery',
        role: 'organizer'
      }
    });
    const attendee = await requestJson(server.baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: {
        name: '  Ada Attendee  ',
        email: 'ada@example.test',
        password: 'correct horse battery',
        role: 'attendee'
      }
    });
    assert.equal(organizer.body.user.name, 'Event Organizer');
    assert.equal(attendee.body.user.name, 'Ada Attendee');

    const loggedIn = await requestJson(server.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'ada@example.test', password: 'correct horse battery' }
    });
    assert.equal(loggedIn.body.user.name, 'Ada Attendee');
    const currentUser = await requestJson(server.baseUrl, '/api/auth/me', {
      token: loggedIn.body.token
    });
    assert.equal(currentUser.body.name, 'Ada Attendee');

    const invalidNames = [
      { name: '   ', email: 'blank-name@example.test', password: 'correct horse battery' },
      { name: 'x'.repeat(101), email: 'long-name@example.test', password: 'correct horse battery' }
    ];
    for (const body of invalidNames) {
      assertError(
        await requestJson(server.baseUrl, '/api/auth/signup', { method: 'POST', body }),
        400,
        'VALIDATION'
      );
    }

    const event = await requestJson(server.baseUrl, '/api/events', {
      method: 'POST',
      token: organizer.body.token,
      body: {
        title: 'Display Name Test',
        city: 'Lagos',
        venue: 'Civic Centre',
        date: '2027-06-15'
      }
    });
    const tier = await requestJson(server.baseUrl, `/api/events/${event.body.id}/tiers`, {
      method: 'POST',
      token: organizer.body.token,
      body: { name: 'General', priceCents: 500, capacity: 4 }
    });
    await requestJson(server.baseUrl, `/api/events/${event.body.id}/publish`, {
      method: 'POST',
      token: organizer.body.token
    });
    await requestJson(server.baseUrl, '/api/bookings', {
      method: 'POST',
      token: attendee.body.token,
      body: { eventId: event.body.id, tierId: tier.body.id, quantity: 1 }
    });
    const bookings = await requestJson(
      server.baseUrl,
      `/api/organizer/events/${event.body.id}/bookings`,
      { token: organizer.body.token }
    );
    assert.equal(bookings.body[0].attendeeName, 'Ada Attendee');
  } finally {
    await server.close();
  }
});

test('missing, edited, expired, and non-HS256 tokens are rejected', async () => {
  const server = await startTestServer({ tokenNowSeconds: 200 });

  try {
    assertError(await requestJson(server.baseUrl, '/api/auth/me'), 401, 'UNAUTHENTICATED');

    const user = { id: 'token-user', email: 'token@example.test', role: 'attendee' };
    const valid = signToken(user, { secret: TEST_TOKEN_SECRET, nowSeconds: 100 });
    const [header, payload, signature] = valid.split('.');
    const editedPayload = Buffer.from(JSON.stringify({
      sub: 'changed-user', email: user.email, role: user.role, iat: 100, exp: 500
    })).toString('base64url');
    assertError(
      await requestJson(server.baseUrl, '/api/auth/me', { token: `${header}.${editedPayload}.${signature}` }),
      401,
      'UNAUTHENTICATED'
    );

    const expired = signToken(user, {
      secret: TEST_TOKEN_SECRET,
      nowSeconds: 100,
      expiresInSeconds: 10
    });
    assertError(await requestJson(server.baseUrl, '/api/auth/me', { token: expired }), 401, 'UNAUTHENTICATED');

    const invalidHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    assertError(
      await requestJson(server.baseUrl, '/api/auth/me', { token: `${invalidHeader}.${payload}.${signature}` }),
      401,
      'UNAUTHENTICATED'
    );
  } finally {
    await server.close();
  }
});

test('roles are enforced and attendees can only read or cancel their own bookings', async () => {
  const server = await startTestServer();

  try {
    const organizerA = await signup(server.baseUrl, 'organizer-a@example.test', 'organizer');
    const organizerB = await signup(server.baseUrl, 'organizer-b@example.test', 'organizer');
    const attendeeA = await signup(server.baseUrl, 'attendee-a@example.test');
    const attendeeB = await signup(server.baseUrl, 'attendee-b@example.test');
    const staff = await signup(server.baseUrl, 'staff@example.test', 'staff');

    const attendeeEvent = await requestJson(server.baseUrl, '/api/events', {
      method: 'POST',
      token: attendeeA.token,
      body: { title: 'Denied', city: 'Lagos', venue: 'Hall', date: '2027-06-15' }
    });
    assertError(attendeeEvent, 403, 'FORBIDDEN');

    const staffEvent = await requestJson(server.baseUrl, '/api/events', {
      method: 'POST',
      token: staff.token,
      body: { title: 'Denied', city: 'Lagos', venue: 'Hall', date: '2027-06-15' }
    });
    assertError(staffEvent, 403, 'FORBIDDEN');

    const eventResponse = await requestJson(server.baseUrl, '/api/events', {
      method: 'POST',
      token: organizerA.token,
      body: { title: 'Private Test Event', city: 'Lagos', venue: 'Hall', date: '2027-06-15' }
    });
    assert.equal(eventResponse.statusCode, 201);
    const event = eventResponse.body;

    const wrongOrganizer = await requestJson(server.baseUrl, `/api/events/${event.id}/tiers`, {
      method: 'POST',
      token: organizerB.token,
      body: { name: 'General', priceCents: 500, capacity: 4 }
    });
    assertError(wrongOrganizer, 403, 'FORBIDDEN');

    const tierResponse = await requestJson(server.baseUrl, `/api/events/${event.id}/tiers`, {
      method: 'POST',
      token: organizerA.token,
      body: { name: 'General', priceCents: 500, capacity: 4 }
    });
    assert.equal(tierResponse.statusCode, 201);
    await requestJson(server.baseUrl, `/api/events/${event.id}/publish`, {
      method: 'POST',
      token: organizerA.token
    });
    const eventDetails = await requestJson(server.baseUrl, `/api/events/${event.id}`);
    assert.equal(eventDetails.statusCode, 200);
    assert.equal(eventDetails.body.tiers[0].seatsLeft, 4);

    const bookingResponse = await requestJson(server.baseUrl, '/api/bookings', {
      method: 'POST',
      token: attendeeA.token,
      body: { eventId: event.id, tierId: tierResponse.body.id, quantity: 1 }
    });
    assert.equal(bookingResponse.statusCode, 201);
    const reference = bookingResponse.body.reference;

    const attendeeAList = await requestJson(server.baseUrl, '/api/bookings', { token: attendeeA.token });
    const attendeeBList = await requestJson(server.baseUrl, '/api/bookings', { token: attendeeB.token });
    assert.equal(attendeeAList.body.length, 1);
    assert.deepEqual(attendeeBList.body, []);

    assertError(
      await requestJson(server.baseUrl, `/api/bookings/${reference}`, { token: attendeeB.token }),
      403,
      'FORBIDDEN'
    );
    assertError(
      await requestJson(server.baseUrl, `/api/bookings/${reference}/cancel`, {
        method: 'POST', token: attendeeB.token
      }),
      403,
      'FORBIDDEN'
    );
  } finally {
    await server.close();
  }
});
