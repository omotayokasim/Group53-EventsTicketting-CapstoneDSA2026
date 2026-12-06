import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDatabase } from '../src/db/connection.js';
import { searchEvents } from '../src/domain/eventSearch.js';
import { createApp } from '../src/http/app.js';
import { signToken } from '../src/lib/token.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';

const TEST_TOKEN_SECRET = 'test-secret-with-at-least-thirty-two-characters';
const TEST_TICKET_TOKEN_SECRET = 'different-test-ticket-secret-with-32-characters';

async function startTestServer(repository = createMemoryRepository()) {
  const server = createApp({
    repository,
    tokenSecret: TEST_TOKEN_SECRET,
    ticketTokenSecret: TEST_TICKET_TOKEN_SECRET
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

function token(id, role) {
  return signToken({ id, email: `${id}@example.test`, role }, {
    secret: TEST_TOKEN_SECRET
  });
}

async function requestJson(baseUrl, pathname, { method = 'GET', userToken, body } = {}) {
  const headers = {};
  if (userToken) headers.authorization = `Bearer ${userToken}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { statusCode: response.status, body: await response.json() };
}

async function addPageFixture(repository, index) {
  const event = {
    id: `page-event-${String(index).padStart(2, '0')}`,
    organizerId: 'page-organizer',
    title: index % 2 === 0 ? `Jazz Night ${index}` : `Comedy Show ${index}`,
    city: index % 2 === 0 ? 'Lagos' : 'Abuja',
    venue: `Hall ${index}`,
    date: `2027-01-${String(index + 1).padStart(2, '0')}`,
    status: 'published',
    published: true
  };
  const tier = {
    id: `page-tier-${index}`,
    eventId: event.id,
    name: 'General',
    priceCents: 500 + index * 10,
    capacity: 10,
    sold: index % 7 === 0 ? 10 : index % 5
  };
  await repository.saveEvent(event);
  await repository.saveTier(tier);
  return {
    ...event,
    tiers: [{ ...tier, seatsLeft: tier.capacity - tier.sold }]
  };
}

test('SQLite event pages filter and sort before applying the page window', async () => {
  const repository = createSqliteRepository(createDatabase(':memory:'));

  try {
    const summaries = [];
    for (let index = 0; index < 28; index += 1) {
      summaries.push(await addPageFixture(repository, index));
    }

    const criteria = {
      q: 'Jazz',
      city: 'Lagos',
      from: '2027-01-03',
      to: '2027-01-28',
      maxPriceCents: 760,
      onlyAvailable: true
    };
    for (const sortBy of ['date', 'price', 'availability']) {
      const expected = searchEvents(summaries, criteria, sortBy);
      const page = await repository.searchEventPage(criteria, sortBy, 3, 2);
      assert.equal(page.total, expected.length);
      assert.deepEqual(
        page.events.map((event) => event.id),
        expected.slice(2, 5).map((event) => event.id)
      );
      const beyondLastPage = await repository.searchEventPage(criteria, sortBy, 3, 99);
      assert.deepEqual(beyondLastPage.events, []);
      assert.equal(beyondLastPage.total, expected.length);
    }
    const literalWildcard = await repository.searchEventPage({ q: '%' }, 'date', 10, 0);
    assert.equal(literalWildcard.total, 0);
  } finally {
    await repository.close();
  }
});

test('paged event API returns totals, stable pages, and preserves the legacy event-list response', async () => {
  const repository = createMemoryRepository();
  for (let index = 0; index < 23; index += 1) {
    await addPageFixture(repository, index);
  }
  const server = await startTestServer(repository);

  try {
    const first = await requestJson(server.baseUrl, '/api/events/page?limit=10&offset=0');
    const second = await requestJson(server.baseUrl, '/api/events/page?limit=10&offset=10');
    const last = await requestJson(server.baseUrl, '/api/events/page?limit=10&offset=20');
    assert.equal(first.statusCode, 200);
    assert.equal(first.body.total, 23);
    assert.equal(first.body.events.length, 10);
    assert.deepEqual(
      [...first.body.events, ...second.body.events, ...last.body.events]
        .map((event) => event.id),
      Array.from({ length: 23 }, (_, index) => `page-event-${String(index).padStart(2, '0')}`)
    );
    assert.equal(last.body.events.length, 3);

    const legacy = await requestJson(server.baseUrl, '/api/events');
    assert.equal(Array.isArray(legacy.body), true);
    assert.equal(legacy.body.length, 23);

    for (const query of ['limit=0', 'limit=101', 'offset=-1', 'offset=1.5']) {
      const invalid = await requestJson(server.baseUrl, `/api/events/page?${query}`);
      assert.equal(invalid.statusCode, 400);
      assert.equal(invalid.body.error.code, 'VALIDATION');
    }
  } finally {
    await server.close();
  }
});

test('only an event owner can preview an unpublished draft', async () => {
  const server = await startTestServer();
  const ownerToken = token('draft-owner', 'organizer');

  try {
    const created = await requestJson(server.baseUrl, '/api/events', {
      method: 'POST',
      userToken: ownerToken,
      body: {
        title: 'Private Draft',
        city: 'Lagos',
        venue: 'Civic Centre',
        date: '2027-06-15'
      }
    });

    test('mock payment retries reuse an attempt key and new attempts can retry a decline', async () => {
      const server = await startTestServer();
      const organizerToken = token('payment-organizer', 'organizer');
      const attendeeToken = token('payment-attendee', 'attendee');

      try {
        const event = await requestJson(server.baseUrl, '/api/events', {
          method: 'POST',
          userToken: organizerToken,
          body: {
            title: 'Payment Attempt Test',
            city: 'Lagos',
            venue: 'Civic Centre',
            date: '2027-06-15'
          }
        });
        const tier = await requestJson(server.baseUrl, `/api/events/${event.body.id}/tiers`, {
          method: 'POST',
          userToken: organizerToken,
          body: { name: 'General', priceCents: 500, capacity: 4 }
        });
        await requestJson(server.baseUrl, `/api/events/${event.body.id}/publish`, {
          method: 'POST',
          userToken: organizerToken
        });
        const booking = await requestJson(server.baseUrl, '/api/bookings', {
          method: 'POST',
          userToken: attendeeToken,
          body: { eventId: event.body.id, tierId: tier.body.id, quantity: 1 }
        });
        const payPath = `/api/bookings/${booking.body.reference}/pay`;
        const declinedAttempt = {
          paymentToken: 'tok_declined',
          idempotencyKey: 'payment-attempt-decline-0001'
        };

        for (let attempt = 0; attempt < 2; attempt += 1) {
          const declined = await requestJson(server.baseUrl, payPath, {
            method: 'POST',
            userToken: attendeeToken,
            body: declinedAttempt
          });
          assert.equal(declined.statusCode, 402);
          assert.equal(declined.body.error.code, 'PAYMENT_DECLINED');
        }

        const conflictingReuse = await requestJson(server.baseUrl, payPath, {
          method: 'POST',
          userToken: attendeeToken,
          body: {
            paymentToken: 'tok_success',
            idempotencyKey: declinedAttempt.idempotencyKey
          }
        });
        assert.equal(conflictingReuse.statusCode, 409);
        assert.equal(conflictingReuse.body.error.code, 'PAYMENT_IDEMPOTENCY_CONFLICT');

        const paid = await requestJson(server.baseUrl, payPath, {
          method: 'POST',
          userToken: attendeeToken,
          body: {
            paymentToken: 'tok_success',
            idempotencyKey: 'payment-attempt-success-0001'
          }
        });
        assert.equal(paid.statusCode, 200);
        assert.equal(paid.body.status, 'paid');

        const invalidToken = await requestJson(server.baseUrl, payPath, {
          method: 'POST',
          userToken: attendeeToken,
          body: {
            paymentToken: '4111111111111111',
            idempotencyKey: 'payment-attempt-invalid-0001'
          }
        });
        assert.equal(invalidToken.statusCode, 400);
        assert.equal(invalidToken.body.error.code, 'VALIDATION');
      } finally {
        await server.close();
      }
    });
    assert.equal(created.statusCode, 201);

    const ownerPreview = await requestJson(
      server.baseUrl,
      `/api/events/${created.body.id}`,
      { userToken: ownerToken }
    );
    assert.equal(ownerPreview.statusCode, 200);
    assert.equal(ownerPreview.body.status, 'draft');

    for (const options of [
      {},
      { userToken: token('draft-attendee', 'attendee') },
      { userToken: token('other-organizer', 'organizer') }
    ]) {
      const forbidden = await requestJson(
        server.baseUrl,
        `/api/events/${created.body.id}`,
        options
      );
      assert.equal(forbidden.statusCode, 404);
      assert.equal(forbidden.body.error.code, 'NOT_FOUND');
    }

    await requestJson(server.baseUrl, `/api/events/${created.body.id}/tiers`, {
      method: 'POST',
      userToken: ownerToken,
      body: { name: 'General', priceCents: 500, capacity: 4 }
    });
    await requestJson(server.baseUrl, `/api/events/${created.body.id}/publish`, {
      method: 'POST',
      userToken: ownerToken
    });
    const publicListing = await requestJson(
      server.baseUrl,
      `/api/events/${created.body.id}`
    );
    assert.equal(publicListing.statusCode, 200);
    assert.equal(publicListing.body.status, 'published');
  } finally {
    await server.close();
  }
});
