import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createDatabase } from '../src/db/connection.js';
import { calculateRefund } from '../src/domain/refundPolicy.js';
import { createMaintenanceJob } from '../src/jobs/maintenance.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createEventService } from '../src/services/eventService.js';
import { createSeatService } from '../src/services/seatService.js';
import { createWaitlistService } from '../src/services/waitlistService.js';

const DAY_MS = 24 * 60 * 60 * 1000;

function mutableClock(initial) {
  let time = new Date(initial);
  return {
    now: () => new Date(time),
    advance(milliseconds) {
      time = new Date(time.getTime() + milliseconds);
    }
  };
}

async function setup({
  capacity = 2,
  holdDurationMs = 10 * 60 * 1000,
  offerDurationMs = 10 * 60 * 1000,
  failRefund = false
} = {}) {
  const clock = mutableClock('2027-01-01T12:00:00.000Z');
  const repository = createMemoryRepository();
  const eventService = createEventService(repository);
  const event = await eventService.createEvent({
    title: 'Build 8 Test Event',
    city: 'Lagos',
    venue: 'Test Hall',
    date: new Date(clock.now().getTime() + 10 * DAY_MS).toISOString()
  }, 'organizer');
  const tier = await eventService.addTier(event.id, {
    name: 'General',
    priceCents: 101,
    capacity
  }, 'organizer');
  await eventService.publishEvent(event.id, 'organizer');

  const refunds = [];
  const gateway = {
    async charge() {
      return { status: 'succeeded' };
    },
    async refund(request) {
      refunds.push(request);
      return { status: failRefund ? 'failed' : 'succeeded' };
    }
  };
  const waitlistService = createWaitlistService(repository, {
    clock,
    offerDurationMs,
    bookingHoldMs: holdDurationMs
  });
  const seatService = createSeatService(repository, waitlistService, { clock });
  const bookingService = createBookingService(repository, gateway, {
    clock,
    seatService,
    holdDurationMs
  });
  const maintenance = createMaintenanceJob({
    repository,
    bookingService,
    waitlistService,
    clock
  });
  return {
    clock,
    repository,
    event,
    tier,
    refunds,
    setRefundFailure(value) {
      failRefund = value;
    },
    waitlistService,
    bookingService,
    maintenance
  };
}

test('refund policy applies each exact boundary and floors half-cent results', () => {
  const startsAt = new Date('2027-01-20T12:00:00.000Z');
  const amountCents = 101;
  const at = (millisecondsBeforeStart) =>
    new Date(startsAt.getTime() - millisecondsBeforeStart);

  assert.equal(calculateRefund({
    amountCents,
    startsAt,
    now: at(7 * DAY_MS)
  }), 101);
  assert.equal(calculateRefund({
    amountCents,
    startsAt,
    now: at(7 * DAY_MS - 60 * 60 * 1000)
  }), 50);
  assert.equal(calculateRefund({
    amountCents,
    startsAt,
    now: at(2 * DAY_MS)
  }), 50);
  assert.equal(calculateRefund({
    amountCents,
    startsAt,
    now: at(2 * DAY_MS - 60 * 60 * 1000)
  }), 0);
  assert.throws(() => calculateRefund({
    amountCents,
    startsAt,
    now: startsAt
  }), { code: 'EVENT_STARTED' });
});

test('cancelling a paid booking twice refunds and releases its seats only once', async () => {
  const fixture = await setup();
  const { event, tier, bookingService, repository, refunds } = fixture;
  const booking = await bookingService.createBooking({
    eventId: event.id,
    tierId: tier.id,
    quantity: 1
  }, 'attendee');
  await bookingService.payBooking(booking.reference, 'attendee');

  const cancelled = await bookingService.cancelBooking(booking.reference, 'attendee');
  assert.equal(cancelled.status, 'refunded');
  assert.equal(cancelled.refundCents, 101);
  assert.equal((await repository.getTier(tier.id)).sold, 0);
  assert.equal(refunds.length, 1);
  assert.equal(refunds[0].amountCents, 101);

  await assert.rejects(
    bookingService.cancelBooking(booking.reference, 'attendee'),
    { code: 'INVALID_TRANSITION' }
  );
  assert.equal((await repository.getTier(tier.id)).sold, 0);
  assert.equal(refunds.length, 1);
});

test('a failed refund rolls back cancellation and keeps memory repository indexes consistent', async () => {
  const fixture = await setup({ failRefund: true });
  const { event, tier, bookingService, repository, setRefundFailure } = fixture;
  const booking = await bookingService.createBooking({
    eventId: event.id,
    tierId: tier.id,
    quantity: 1
  }, 'attendee');
  await bookingService.payBooking(booking.reference, 'attendee');

  await assert.rejects(
    bookingService.cancelBooking(booking.reference, 'attendee'),
    { code: 'REFUND_GATEWAY_ERROR' }
  );
  assert.equal((await bookingService.getBooking(booking.reference, 'attendee')).status, 'paid');
  assert.equal((await repository.getTier(tier.id)).sold, 1);

  setRefundFailure(false);
  await bookingService.cancelBooking(booking.reference, 'attendee');
  assert.equal((await bookingService.getBooking(booking.reference, 'attendee')).status, 'refunded');
  assert.equal((await bookingService.listBookings('attendee'))[0].status, 'refunded');
});

test('freed seats are offered in order and an expired offer passes to the next waiter', async () => {
  const fixture = await setup({ capacity: 1, offerDurationMs: 100 });
  const {
    clock,
    event,
    tier,
    repository,
    bookingService,
    waitlistService
  } = fixture;
  const maintenance = createMaintenanceJob({
    repository,
    bookingService,
    waitlistService,
    clock
  });

  await assert.rejects(
    waitlistService.join({ eventId: event.id, tierId: tier.id, quantity: 1 }, 'first'),
    { code: 'NOT_SOLD_OUT' }
  );

  const holder = await bookingService.createBooking({
    eventId: event.id,
    tierId: tier.id,
    quantity: 1
  }, 'holder');

  await waitlistService.join({ eventId: event.id, tierId: tier.id, quantity: 1 }, 'first');
  await assert.rejects(
    waitlistService.join({ eventId: event.id, tierId: tier.id, quantity: 1 }, 'first'),
    { code: 'ALREADY_ON_WAITLIST' }
  );
  await waitlistService.join({ eventId: event.id, tierId: tier.id, quantity: 1 }, 'second');
  await waitlistService.join({ eventId: event.id, tierId: tier.id, quantity: 1 }, 'third');
  await bookingService.cancelBooking(holder.reference, 'holder');

  let offers = await waitlistService.listOffersForUser('first');
  assert.equal(offers.length, 1);
  assert.equal(offers[0].status, 'offered');
  assert.equal((await waitlistService.listOffersForUser('second')).length, 0);
  assert.equal((await repository.getTier(tier.id)).sold, 1);

  clock.advance(101);
  assert.deepEqual(await maintenance.run(), {
    bookingsExpired: 0,
    offersExpired: 1
  });
  await assert.rejects(
    waitlistService.acceptOffer(offers[0].id, 'first'),
    { code: 'OFFER_EXPIRED' }
  );
  offers = await waitlistService.listOffersForUser('second');
  assert.equal(offers.length, 1);
  assert.equal(offers[0].status, 'offered');
  assert.equal((await waitlistService.listOffersForUser('third')).length, 0);
  assert.equal((await repository.getTier(tier.id)).sold, 1);
});

test('maintenance expires unpaid holds once, offers the seat, and preserves paid bookings', async () => {
  const fixture = await setup({ holdDurationMs: 100, offerDurationMs: 1000 });
  const { clock, event, tier, repository, bookingService, waitlistService, maintenance } = fixture;
  const pending = await bookingService.createBooking({
    eventId: event.id,
    tierId: tier.id,
    quantity: 1
  }, 'pending-user');
  const paid = await bookingService.createBooking({
    eventId: event.id,
    tierId: tier.id,
    quantity: 1
  }, 'paid-user');
  await bookingService.payBooking(paid.reference, 'paid-user');
  await waitlistService.join({
    eventId: event.id,
    tierId: tier.id,
    quantity: 1
  }, 'waiter');

  clock.advance(101);
  assert.deepEqual(await maintenance.run(), {
    bookingsExpired: 1,
    offersExpired: 0
  });
  assert.equal((await bookingService.getBooking(pending.reference, 'pending-user')).cancelReason, 'expired');
  assert.equal((await bookingService.getBooking(paid.reference, 'paid-user')).status, 'paid');
  assert.equal((await repository.getTier(tier.id)).sold, 2);
  assert.equal((await waitlistService.listOffersForUser('waiter')).length, 1);
  await assert.rejects(
    bookingService.payBooking(pending.reference, 'pending-user'),
    { code: 'BOOKING_EXPIRED' }
  );

  assert.deepEqual(await maintenance.run(), {
    bookingsExpired: 0,
    offersExpired: 0
  });
  assert.equal((await repository.getTier(tier.id)).sold, 2);
});

test('SQLite persists waitlist offers and accepts them without releasing held seats', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'ticketing-build8-test-'));
  const repository = createSqliteRepository(
    createDatabase(path.join(directory, 'build8.db'))
  );
  const clock = mutableClock('2027-01-01T12:00:00.000Z');

  try {
    const eventService = createEventService(repository);
    const event = await eventService.createEvent({
      title: 'SQLite Build 8 Test Event',
      city: 'Lagos',
      venue: 'Test Hall',
      date: '2027-02-01T12:00:00.000Z'
    }, 'organizer');
    const tier = await eventService.addTier(event.id, {
      name: 'Last seat',
      priceCents: 500,
      capacity: 1
    }, 'organizer');
    await eventService.publishEvent(event.id, 'organizer');
    const waitlistService = createWaitlistService(repository, {
      clock,
      offerDurationMs: 1000
    });
    const seatService = createSeatService(repository, waitlistService, { clock });
    const bookingService = createBookingService(repository, {
      async charge() {
        return { status: 'succeeded' };
      },
      async refund() {
        return { status: 'succeeded' };
      }
    }, { clock, seatService });
    const holder = await bookingService.createBooking({
      eventId: event.id,
      tierId: tier.id,
      quantity: 1
    }, 'holder');
    await waitlistService.join({
      eventId: event.id,
      tierId: tier.id,
      quantity: 1
    }, 'waiter');
    await bookingService.cancelBooking(holder.reference, 'holder');

    const offers = await waitlistService.listOffersForUser('waiter');
    assert.equal(offers.length, 1);
    const accepted = await waitlistService.acceptOffer(offers[0].id, 'waiter');
    assert.equal(accepted.status, 'pending');
    assert.equal((await repository.getTier(tier.id)).sold, 1);
    assert.equal((await repository.getBookingByReference(accepted.reference)).userId, 'waiter');
  } finally {
    await repository.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
