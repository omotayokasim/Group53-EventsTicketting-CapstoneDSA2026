import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../src/http/app.js';
import { charge } from '../src/lib/mockPaymentGateway.js';
import { signToken } from '../src/lib/token.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createEventService } from '../src/services/eventService.js';

const TEST_TOKEN_SECRET = 'test-secret-with-at-least-thirty-two-characters';
const TEST_TICKET_TOKEN_SECRET = 'different-test-ticket-secret-with-32-characters';

async function startTestServer(options) {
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

async function requestJson(baseUrl, pathname, { method = 'GET', userId, body } = {}) {
  const headers = {};
  if (userId !== undefined) {
    const role = userId.toLowerCase().includes('organizer') ? 'organizer' : 'attendee';
    const token = signToken({ id: userId, email: `${userId}@example.test`, role }, {
      secret: TEST_TOKEN_SECRET
    });
    headers.authorization = `Bearer ${token}`;
  }
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  const response = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { statusCode: response.status, body: await response.json() };
}

function assertError(response, statusCode, code) {
  assert.equal(response.statusCode, statusCode);
  assert.deepEqual(Object.keys(response.body), ['error']);
  assert.deepEqual(Object.keys(response.body.error), ['code', 'message']);
  assert.equal(response.body.error.code, code);
  assert.equal(typeof response.body.error.message, 'string');
}

test('event routes create, publish, search, and validate user identity', async () => {
  const server = await startTestServer();

  try {
    const invalidEvent = await requestJson(server.baseUrl, '/api/events', {
      method: 'POST',
      userId: 'organizer-1',
      body: {
        title: 'Invalid Date',
        city: 'Lagos',
        venue: 'Civic Centre',
        date: '2026-02-30'
      }
    });
    assertError(invalidEvent, 400, 'VALIDATION');

    for (const body of [
      { city: 'Lagos', venue: 'Civic Centre', date: '2026-12-05' },
      { title: 'Missing city', venue: 'Civic Centre', date: '2026-12-05' }
    ]) {
      const invalidFields = await requestJson(server.baseUrl, '/api/events', {
        method: 'POST',
        userId: 'organizer-1',
        body
      });
      assertError(invalidFields, 400, 'VALIDATION');
    }

    const missingIdentity = await requestJson(server.baseUrl, '/api/events', {
      method: 'POST',
      body: {
        title: 'Lagos Tech Meetup',
        city: 'Lagos',
        venue: 'Civic Centre',
        date: '2026-12-05'
      }
    });
    assertError(missingIdentity, 401, 'UNAUTHENTICATED');
    assert.equal(missingIdentity.body.error.message, 'A valid bearer token is required.');

    const created = await requestJson(server.baseUrl, '/api/events', {
      method: 'POST',
      userId: 'organizer-1',
      body: {
        title: 'Lagos Tech Meetup',
        city: 'Lagos',
        venue: 'Civic Centre',
        date: '2026-12-05'
      }
    });
    assert.equal(created.statusCode, 201);
    assert.equal(created.body.status, 'draft');
    assert.equal(created.body.organizerId, 'organizer-1');
    assert.equal(created.body.date, '2026-12-05');
    assert.deepEqual((await requestJson(server.baseUrl, '/api/events')).body, []);

    const missingTierIdentity = await requestJson(
      server.baseUrl,
      `/api/events/${created.body.id}/tiers`,
      {
        method: 'POST',
        body: { name: 'General', priceCents: 1250, capacity: 3 }
      }
    );
    assertError(missingTierIdentity, 401, 'UNAUTHENTICATED');

    const wrongOrganizerTier = await requestJson(
      server.baseUrl,
      `/api/events/${created.body.id}/tiers`,
      {
        method: 'POST',
        userId: 'organizer-2',
        body: { name: 'General', priceCents: 1250, capacity: 3 }
      }
    );
    assertError(wrongOrganizerTier, 403, 'FORBIDDEN');

    const missingPublishIdentity = await requestJson(
      server.baseUrl,
      `/api/events/${created.body.id}/publish`,
      { method: 'POST' }
    );
    assertError(missingPublishIdentity, 401, 'UNAUTHENTICATED');

    const wrongOrganizerPublish = await requestJson(
      server.baseUrl,
      `/api/events/${created.body.id}/publish`,
      { method: 'POST', userId: 'organizer-2' }
    );
    assertError(wrongOrganizerPublish, 403, 'FORBIDDEN');

    const invalidTier = await requestJson(
      server.baseUrl,
      `/api/events/${created.body.id}/tiers`,
      {
        method: 'POST',
        userId: 'organizer-1',
        body: { name: 'General', priceCents: 12.5, capacity: 3 }
      }
    );
    assertError(invalidTier, 400, 'VALIDATION');

    const invalidCapacity = await requestJson(
      server.baseUrl,
      `/api/events/${created.body.id}/tiers`,
      {
        method: 'POST',
        userId: 'organizer-1',
        body: { name: 'General', priceCents: 1250, capacity: 0 }
      }
    );
    assertError(invalidCapacity, 400, 'VALIDATION');

    const missingEvent = await requestJson(
      server.baseUrl,
      '/api/events/not-an-event/tiers',
      {
        method: 'POST',
        userId: 'organizer-1',
        body: { name: 'General', priceCents: 1250, capacity: 3 }
      }
    );
    assertError(missingEvent, 404, 'NOT_FOUND');

    const tier = await requestJson(
      server.baseUrl,
      `/api/events/${created.body.id}/tiers`,
      {
        method: 'POST',
        userId: 'organizer-1',
        body: { name: 'General', priceCents: 1250, capacity: 3 }
      }
    );
    assert.equal(tier.statusCode, 201);
    assert.equal(tier.body.sold, 0);
    assert.equal(tier.body.seatsLeft, 3);

    const published = await requestJson(
      server.baseUrl,
      `/api/events/${created.body.id}/publish`,
      { method: 'POST', userId: 'organizer-1' }
    );
    assert.equal(published.statusCode, 200);
    assert.equal(published.body.status, 'published');

    const search = await requestJson(
      server.baseUrl,
      '/api/events?q=TECH&city=lagos&maxPriceCents=1250&onlyAvailable=true&sortBy=price'
    );
    assert.equal(search.statusCode, 200);
    assert.deepEqual(search.body.map((event) => event.id), [created.body.id]);
    const invalidSearch = await requestJson(
      server.baseUrl,
      '/api/events?maxPriceCents=12.5'
    );
    assertError(invalidSearch, 400, 'VALIDATION');

    const invalidPublishEvent = await requestJson(server.baseUrl, '/api/events', {
      method: 'POST',
      userId: 'organizer-1',
      body: {
        title: 'No tiers',
        city: 'Lagos',
        venue: 'Hall',
        date: '2026-12-05'
      }
    });
    const invalidPublish = await requestJson(
      server.baseUrl,
      `/api/events/${invalidPublishEvent.body.id}/publish`,
      { method: 'POST', userId: 'organizer-1' }
    );
    assertError(invalidPublish, 409, 'INVALID_STATE');
  } finally {
    await server.close();
  }
});

test('organizers can unpublish events, hiding them and preventing new bookings', async () => {
  const server = await startTestServer();

  try {
    const event = await requestJson(server.baseUrl, '/api/events', {
      method: 'POST',
      userId: 'organizer-1',
      body: {
        title: 'Unpublish Test',
        city: 'Lagos',
        venue: 'Civic Centre',
        date: '2026-12-05'
      }
    });
    const tier = await requestJson(server.baseUrl, `/api/events/${event.body.id}/tiers`, {
      method: 'POST',
      userId: 'organizer-1',
      body: { name: 'General', priceCents: 1250, capacity: 3 }
    });
    await requestJson(server.baseUrl, `/api/events/${event.body.id}/publish`, {
      method: 'POST',
      userId: 'organizer-1'
    });

    const wrongOrganizer = await requestJson(
      server.baseUrl,
      `/api/events/${event.body.id}/unpublish`,
      { method: 'POST', userId: 'organizer-2' }
    );
    assertError(wrongOrganizer, 403, 'FORBIDDEN');
    assert.deepEqual(
      (await requestJson(server.baseUrl, '/api/events')).body.map((item) => item.id),
      [event.body.id]
    );

    const unpublished = await requestJson(
      server.baseUrl,
      `/api/events/${event.body.id}/unpublish`,
      { method: 'POST', userId: 'organizer-1' }
    );
    assert.equal(unpublished.statusCode, 200);
    assert.equal(unpublished.body.status, 'draft');
    assert.equal(unpublished.body.published, false);
    assert.deepEqual((await requestJson(server.baseUrl, '/api/events')).body, []);

    const booking = await requestJson(server.baseUrl, '/api/bookings', {
      method: 'POST',
      userId: 'attendee-1',
      body: {
        eventId: event.body.id,
        tierId: tier.body.id,
        quantity: 1
      }
    });
    assertError(booking, 409, 'INVALID_STATE');
  } finally {
    await server.close();
  }
});

test('event search routes apply text, city, date, price, availability, and sort filters', async () => {
  const server = await startTestServer();

  try {
    async function publishEvent({ title, city, date, priceCents, capacity }) {
      const event = await requestJson(server.baseUrl, '/api/events', {
        method: 'POST',
        userId: 'organizer-1',
        body: { title, city, venue: `${title} Hall`, date }
      });
      assert.equal(event.statusCode, 201);

      const tier = await requestJson(server.baseUrl, `/api/events/${event.body.id}/tiers`, {
        method: 'POST',
        userId: 'organizer-1',
        body: { name: 'General', priceCents, capacity }
      });
      assert.equal(tier.statusCode, 201);

      const published = await requestJson(
        server.baseUrl,
        `/api/events/${event.body.id}/publish`,
        { method: 'POST', userId: 'organizer-1' }
      );
      assert.equal(published.statusCode, 200);
      return { event: event.body, tier: tier.body };
    }

    const tech = await publishEvent({
      title: 'Lagos Tech Meetup',
      city: 'Lagos',
      date: '2026-12-05T17:00:00Z',
      priceCents: 300,
      capacity: 2
    });
    const jazz = await publishEvent({
      title: 'Abuja Jazz Night',
      city: 'Abuja',
      date: '2026-12-05T19:00:00Z',
      priceCents: 100,
      capacity: 1
    });
    const art = await publishEvent({
      title: 'Lagos Art Fair',
      city: 'Lagos',
      date: '2026-12-06',
      priceCents: 500,
      capacity: 3
    });

    const soldOut = await requestJson(server.baseUrl, '/api/bookings', {
      method: 'POST',
      userId: 'attendee-1',
      body: { eventId: jazz.event.id, tierId: jazz.tier.id, quantity: 1 }
    });
    assert.equal(soldOut.statusCode, 201);

    async function matchingIds(query) {
      const response = await requestJson(server.baseUrl, `/api/events?${query}`);
      assert.equal(response.statusCode, 200);
      return response.body.map((event) => event.id);
    }

    assert.deepEqual(await matchingIds('q=JAZZ'), [jazz.event.id]);
    assert.deepEqual(await matchingIds('city=lagos'), [tech.event.id, art.event.id]);
    assert.deepEqual(
      await matchingIds('from=2026-12-05&to=2026-12-05'),
      [tech.event.id, jazz.event.id]
    );
    assert.deepEqual(
      await matchingIds('maxPriceCents=300&sortBy=price'),
      [jazz.event.id, tech.event.id]
    );
    assert.deepEqual(
      await matchingIds('onlyAvailable=true&sortBy=availability'),
      [art.event.id, tech.event.id]
    );
    assertError(
      await requestJson(server.baseUrl, '/api/events?onlyAvailable=maybe'),
      400,
      'VALIDATION'
    );
    assertError(
      await requestJson(server.baseUrl, '/api/events?sortBy=unknown'),
      400,
      'VALIDATION'
    );
  } finally {
    await server.close();
  }
});

test('declined payments can be retried and cancellation refunds paid bookings', async () => {
  const gatewayCalls = [];
  const refundCalls = [];
  const server = await startTestServer({
    clock: { now: () => new Date('2026-01-01T12:00:00.000Z') },
    paymentGateway: {
      async charge(request) {
        gatewayCalls.push(request);
        return charge(request);
      },
      async refund(request) {
        refundCalls.push(request);
        return { status: 'succeeded' };
      }
    }
  });

  try {
    const event = await requestJson(server.baseUrl, '/api/events', {
      method: 'POST',
      userId: 'organizer-1',
      body: {
        title: 'Community Concert',
        city: 'Lagos',
        venue: 'Civic Centre',
        date: '2026-12-05'
      }
    });
    const tier = await requestJson(server.baseUrl, `/api/events/${event.body.id}/tiers`, {
      method: 'POST',
      userId: 'organizer-1',
      body: { name: 'General', priceCents: 500, capacity: 3 }
    });
    await requestJson(server.baseUrl, `/api/events/${event.body.id}/publish`, {
      method: 'POST',
      userId: 'organizer-1'
    });

    const booking = await requestJson(server.baseUrl, '/api/bookings', {
      method: 'POST',
      userId: 'attendee-1',
      body: { eventId: event.body.id, tierId: tier.body.id, quantity: 2 }
    });
    assert.equal(booking.statusCode, 201);
    assert.equal(booking.body.status, 'pending');
    assert.equal(booking.body.totalCents, 1000);

    const missingBookingIdentity = await requestJson(server.baseUrl, '/api/bookings', {
      method: 'POST',
      body: { eventId: event.body.id, tierId: tier.body.id, quantity: 1 }
    });
    assertError(missingBookingIdentity, 401, 'UNAUTHENTICATED');

    const tooMany = await requestJson(server.baseUrl, '/api/bookings', {
      method: 'POST',
      userId: 'attendee-1',
      body: { eventId: event.body.id, tierId: tier.body.id, quantity: 11 }
    });
    assertError(tooMany, 400, 'VALIDATION');

    const soldOut = await requestJson(server.baseUrl, '/api/bookings', {
      method: 'POST',
      userId: 'attendee-1',
      body: { eventId: event.body.id, tierId: tier.body.id, quantity: 2 }
    });
    assertError(soldOut, 409, 'SOLD_OUT');

    const declined = await requestJson(
      server.baseUrl,
      `/api/bookings/${booking.body.reference}/pay`,
      { method: 'POST', userId: 'attendee-1', body: { decline: true } }
    );
    assertError(declined, 402, 'PAYMENT_DECLINED');
    assert.deepEqual(gatewayCalls, [{ decline: true }]);

    const paid = await requestJson(
      server.baseUrl,
      `/api/bookings/${booking.body.reference}/pay`,
      { method: 'POST', userId: 'attendee-1', body: { decline: false } }
    );
    assert.equal(paid.statusCode, 200);
    assert.equal(paid.body.status, 'paid');
    assert.deepEqual(gatewayCalls, [{ decline: true }, { decline: false }]);

    const wrongAttendee = await requestJson(
      server.baseUrl,
      `/api/bookings/${booking.body.reference}/pay`,
      { method: 'POST', userId: 'attendee-2', body: {} }
    );
    assertError(wrongAttendee, 403, 'FORBIDDEN');

    const paidAgain = await requestJson(
      server.baseUrl,
      `/api/bookings/${booking.body.reference}/pay`,
      { method: 'POST', userId: 'attendee-1', body: {} }
    );
    assertError(paidAgain, 409, 'INVALID_TRANSITION');
    assert.deepEqual(gatewayCalls, [{ decline: true }, { decline: false }]);

    const cancellationQuote = await requestJson(
      server.baseUrl,
      `/api/bookings/${booking.body.reference}/cancellation-quote`,
      { userId: 'attendee-1' }
    );
    assert.equal(cancellationQuote.statusCode, 200);
    assert.equal(cancellationQuote.body.refundCents, 1000);

    const cancelPaid = await requestJson(
      server.baseUrl,
      `/api/bookings/${booking.body.reference}/cancel`,
      { method: 'POST', userId: 'attendee-1' }
    );
    assert.equal(cancelPaid.statusCode, 200);
    assert.equal(cancelPaid.body.status, 'refunded');
    assert.equal(cancelPaid.body.refundCents, 1000);
    assert.deepEqual(refundCalls, [{
      bookingReference: booking.body.reference,
      amountCents: 1000
    }]);

    const pending = await requestJson(server.baseUrl, '/api/bookings', {
      method: 'POST',
      userId: 'attendee-1',
      body: { eventId: event.body.id, tierId: tier.body.id, quantity: 1 }
    });
    const missingCancelIdentity = await requestJson(
      server.baseUrl,
      `/api/bookings/${pending.body.reference}/cancel`,
      { method: 'POST' }
    );
    assertError(missingCancelIdentity, 401, 'UNAUTHENTICATED');

    const wrongAttendeeCancel = await requestJson(
      server.baseUrl,
      `/api/bookings/${pending.body.reference}/cancel`,
      { method: 'POST', userId: 'attendee-2' }
    );
    assertError(wrongAttendeeCancel, 403, 'FORBIDDEN');

    const cancelled = await requestJson(
      server.baseUrl,
      `/api/bookings/${pending.body.reference}/cancel`,
      { method: 'POST', userId: 'attendee-1' }
    );
    assert.equal(cancelled.statusCode, 200);
    assert.equal(cancelled.body.status, 'cancelled');
    const payCancelled = await requestJson(
      server.baseUrl,
      `/api/bookings/${pending.body.reference}/pay`,
      { method: 'POST', userId: 'attendee-1', body: {} }
    );
    assertError(payCancelled, 409, 'INVALID_TRANSITION');

    const available = await requestJson(server.baseUrl, '/api/events?onlyAvailable=true');
    assert.equal(available.body[0].tiers[0].seatsLeft, 3);
  } finally {
    await server.close();
  }
});

test('waitlist routes reject unnecessary/duplicate entries, offer freed seats, and accept offers', async () => {
  const repository = createMemoryRepository();
  const eventService = createEventService(repository);
  const clock = { now: () => new Date('2027-01-01T12:00:00.000Z') };
  const event = await eventService.createEvent({
    title: 'Waitlist API Test',
    city: 'Lagos',
    venue: 'Civic Centre',
    date: '2027-02-01T12:00:00.000Z'
  }, 'organizer-1');
  const tier = await eventService.addTier(event.id, {
    name: 'Last seat',
    priceCents: 500,
    capacity: 1
  }, 'organizer-1');
  await eventService.publishEvent(event.id, 'organizer-1');

  const server = await startTestServer({
    repository,
    clock,
    runMaintenance: false,
    offerDurationMs: 60_000
  });

  try {
    const joinInput = { eventId: event.id, tierId: tier.id, quantity: 1 };
    assertError(
      await requestJson(server.baseUrl, '/api/waitlist', {
        method: 'POST',
        userId: 'attendee-waiter',
        body: joinInput
      }),
      409,
      'NOT_SOLD_OUT'
    );

    const booking = await requestJson(server.baseUrl, '/api/bookings', {
      method: 'POST',
      userId: 'attendee-holder',
      body: joinInput
    });
    assert.equal(booking.statusCode, 201);

    const joined = await requestJson(server.baseUrl, '/api/waitlist', {
      method: 'POST',
      userId: 'attendee-waiter',
      body: joinInput
    });
    assert.equal(joined.statusCode, 201);
    assert.equal(joined.body.status, 'waiting');
    assertError(
      await requestJson(server.baseUrl, '/api/waitlist', {
        method: 'POST',
        userId: 'attendee-waiter',
        body: joinInput
      }),
      409,
      'ALREADY_ON_WAITLIST'
    );

    const cancelled = await requestJson(
      server.baseUrl,
      `/api/bookings/${booking.body.reference}/cancel`,
      { method: 'POST', userId: 'attendee-holder' }
    );
    assert.equal(cancelled.body.status, 'cancelled');

    const offers = await requestJson(server.baseUrl, '/api/waitlist/offers', {
      userId: 'attendee-waiter'
    });
    assert.equal(offers.statusCode, 200);
    assert.equal(offers.body.length, 1);
    assert.equal(offers.body[0].status, 'offered');

    const accepted = await requestJson(
      server.baseUrl,
      `/api/waitlist/${offers.body[0].id}/accept`,
      { method: 'POST', userId: 'attendee-waiter' }
    );
    assert.equal(accepted.statusCode, 201);
    assert.equal(accepted.body.status, 'pending');
    assert.equal(accepted.body.userId, 'attendee-waiter');
    assert.equal((await repository.getTier(tier.id)).sold, 1);
  } finally {
    await server.close();
  }
});

test('unsupported payment gateway results return a stable domain error', async () => {
  const server = await startTestServer({
    paymentGateway: {
      async charge() {
        return { status: 'unknown' };
      }
    }
  });

  try {
    const event = await requestJson(server.baseUrl, '/api/events', {
      method: 'POST',
      userId: 'organizer-1',
      body: {
        title: 'Gateway Test',
        city: 'Lagos',
        venue: 'Civic Centre',
        date: '2026-12-05'
      }
    });
    const tier = await requestJson(server.baseUrl, `/api/events/${event.body.id}/tiers`, {
      method: 'POST',
      userId: 'organizer-1',
      body: { name: 'General', priceCents: 500, capacity: 1 }
    });
    await requestJson(server.baseUrl, `/api/events/${event.body.id}/publish`, {
      method: 'POST',
      userId: 'organizer-1'
    });
    const booking = await requestJson(server.baseUrl, '/api/bookings', {
      method: 'POST',
      userId: 'attendee-1',
      body: { eventId: event.body.id, tierId: tier.body.id, quantity: 1 }
    });

    const payment = await requestJson(
      server.baseUrl,
      `/api/bookings/${booking.body.reference}/pay`,
      { method: 'POST', userId: 'attendee-1', body: {} }
    );
    assertError(payment, 502, 'PAYMENT_GATEWAY_ERROR');
    assert.equal(payment.body.error.message, 'The payment gateway returned an unsupported result.');
  } finally {
    await server.close();
  }
});
