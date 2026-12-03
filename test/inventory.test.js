import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DomainError } from '../src/domain/errors.js';
import {
  addTier,
  bookTickets,
  cancelBooking,
  createEvent,
  createStore,
  findBookingByReference,
  joinWaitlist,
  listEventSummaries,
  peekWaitlist,
  publishEvent
} from '../src/domain/inventory.js';

function assertDomainCode(action, code) {
  assert.throws(action, (error) => error instanceof DomainError && error.code === code);
}

function eventInput(overrides = {}) {
  return {
    title: 'Lagos Tech Meetup',
    city: 'Lagos',
    venue: 'Civic Centre',
    date: '2026-12-05T17:00:00',
    ...overrides
  };
}

function createPublishedEvent(store, capacity = 3) {
  const event = createEvent(store, eventInput());
  const tier = addTier(store, event.id, {
    name: 'General',
    priceCents: 1250,
    capacity
  });
  publishEvent(store, event.id);
  return { event, tier };
}

test('S02: creates a draft event with an id and hides it publicly', () => {
  const store = createStore();
  const event = createEvent(store, eventInput());

  assert.ok(event.id);
  assert.equal(event.status, 'draft');
  assert.equal(event.published, false);
  assert.deepEqual(listEventSummaries(store), []);
  assert.equal(
    listEventSummaries(store, { publishedOnly: false })[0].title,
    event.title
  );
});

test('S02: rejects missing title, city, venue, or impossible date without saving', () => {
  const store = createStore();

  assertDomainCode(() => createEvent(store, eventInput({ title: '' })), 'VALIDATION');
  assertDomainCode(() => createEvent(store, eventInput({ city: '' })), 'VALIDATION');
  assertDomainCode(() => createEvent(store, eventInput({ venue: '' })), 'VALIDATION');
  assertDomainCode(() => createEvent(store, eventInput({ date: '2026-02-30' })), 'VALIDATION');
  assert.deepEqual(listEventSummaries(store, { publishedOnly: false }), []);
});

test('S03: adds a tier with zero sold and full capacity left', () => {
  const store = createStore();
  const event = createEvent(store, eventInput());
  const tier = addTier(store, event.id, {
    name: 'General',
    priceCents: 500000,
    capacity: 100
  });

  assert.equal(tier.sold, 0);
  assert.equal(tier.seatsLeft, 100);
});

test('S03: rejects fractional prices and capacities below one', () => {
  const store = createStore();
  const event = createEvent(store, eventInput());

  assertDomainCode(
    () => addTier(store, event.id, { name: 'General', priceCents: 10.5, capacity: 10 }),
    'VALIDATION'
  );
  assertDomainCode(
    () => addTier(store, event.id, { name: 'General', priceCents: 10, capacity: 0 }),
    'VALIDATION'
  );
});

test('S03: rejects a tier for an unknown event', () => {
  const store = createStore();

  assertDomainCode(
    () => addTier(store, 'missing-event', { name: 'General', priceCents: 10, capacity: 10 }),
    'NOT_FOUND'
  );
});

test('S04: new drafts are omitted while publishing remains controlled', () => {
  const store = createStore();
  const draft = createEvent(store, eventInput());
  addTier(store, draft.id, { name: 'General', priceCents: 500, capacity: 5 });

  assert.equal(listEventSummaries(store).length, 0);
  assert.equal(listEventSummaries(store, { publishedOnly: false })[0].status, 'draft');

  const published = publishEvent(store, draft.id);
  assert.equal(published.status, 'published');
  assert.equal(listEventSummaries(store)[0].id, draft.id);
});

test('S04: publishing without tiers throws INVALID_STATE and leaves event hidden', () => {
  const store = createStore();
  const event = createEvent(store, eventInput());

  assertDomainCode(() => publishEvent(store, event.id), 'INVALID_STATE');
  assert.equal(listEventSummaries(store).length, 0);
  assert.equal(
    listEventSummaries(store, { publishedOnly: false })[0].status,
    'draft'
  );
});

test('S06: creates a pending whole-cent booking and leaves the remaining seats', () => {
  const store = createStore();
  const { event, tier } = createPublishedEvent(store, 3);
  const booking = bookTickets(store, {
    eventId: event.id,
    tierId: tier.id,
    attendeeName: 'Ada',
    quantity: 2
  });

  assert.equal(booking.status, 'pending');
  assert.equal(booking.quantity, 2);
  assert.equal(booking.totalCents, 2500);
  assert.equal(listEventSummaries(store)[0].tiers[0].seatsLeft, 1);
});

test('S06: sold-out booking throws SOLD_OUT without changing inventory', () => {
  const store = createStore();
  const { event, tier } = createPublishedEvent(store, 3);

  bookTickets(store, {
    eventId: event.id,
    tierId: tier.id,
    attendeeName: 'Ada',
    quantity: 2
  });
  const before = listEventSummaries(store);

  assertDomainCode(
    () => bookTickets(store, {
      eventId: event.id,
      tierId: tier.id,
      attendeeName: 'Bayo',
      quantity: 2
    }),
    'SOLD_OUT'
  );
  assert.deepEqual(listEventSummaries(store), before);
});

test('S06: quantity 0, negative, fractional, and above 10 throw VALIDATION', () => {
  const store = createStore();
  const { event, tier } = createPublishedEvent(store, 20);

  for (const quantity of [0, -1, 1.5, 11, '2', undefined]) {
    assertDomainCode(
      () => bookTickets(store, {
        eventId: event.id,
        tierId: tier.id,
        attendeeName: 'Ada',
        quantity
      }),
      'VALIDATION'
    );
  }
});

test('findBookingByReference finds a booking once and reports misses as absent', () => {
  const store = createStore();
  const { event, tier } = createPublishedEvent(store, 3);
  const booking = bookTickets(store, {
    eventId: event.id,
    tierId: tier.id,
    attendeeName: 'Ada',
    quantity: 1
  });

  assert.match(booking.reference, /^[A-Z2-9]{8}$/);
  assert.equal(findBookingByReference(store, booking.reference)?.id, booking.id);
  assert.equal(findBookingByReference(store, 'NOPE0000'), undefined);
});

test('cancellation releases seats once and rejects a second cancellation', () => {
  const store = createStore();
  const { event, tier } = createPublishedEvent(store, 3);
  const booking = bookTickets(store, {
    eventId: event.id,
    tierId: tier.id,
    attendeeName: 'Ada',
    quantity: 2
  });

  cancelBooking(store, booking.reference);
  assert.equal(listEventSummaries(store)[0].tiers[0].seatsLeft, 3);
  assertDomainCode(
    () => cancelBooking(store, booking.reference),
    'ALREADY_CANCELLED'
  );
  assert.equal(listEventSummaries(store)[0].tiers[0].seatsLeft, 3);
});

test('waitlist entries remain FIFO and can be peeked by tier', () => {
  const store = createStore();
  const { event, tier } = createPublishedEvent(store, 2);
  bookTickets(store, {
    eventId: event.id,
    tierId: tier.id,
    attendeeName: 'Ada',
    quantity: 2
  });

  joinWaitlist(store, {
    eventId: event.id,
    tierId: tier.id,
    attendeeName: 'Chika',
    quantity: 1
  });
  joinWaitlist(store, {
    eventId: event.id,
    tierId: tier.id,
    attendeeName: 'Dami',
    quantity: 1
  });

  assert.equal(peekWaitlist(store, event.id, tier.id).attendeeName, 'Chika');
});
