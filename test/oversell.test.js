import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createDatabase } from '../src/db/connection.js';
import { charge } from '../src/lib/mockPaymentGateway.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createEventService } from '../src/services/eventService.js';

test('50 simultaneous bookings for one seat yield one success and 49 SOLD_OUT', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'ticketing-oversell-test-'));
  const repository = createSqliteRepository(createDatabase(path.join(directory, 'test.db')));

  try {
    const eventService = createEventService(repository);
    const bookingService = createBookingService(repository, { charge });
    const event = await eventService.createEvent({
      title: 'Concurrency Test',
      city: 'Lagos',
      venue: 'Civic Centre',
      date: '2027-06-15'
    }, 'test-organizer');
    const tier = await eventService.addTier(event.id, {
      name: 'Last Seat',
      priceCents: 1250,
      capacity: 1
    }, 'test-organizer');
    await eventService.publishEvent(event.id, 'test-organizer');

    const results = await Promise.all(Array.from({ length: 50 }, async (_, index) => {
      try {
        await bookingService.createBooking({
          eventId: event.id,
          tierId: tier.id,
          quantity: 1
        }, `attendee-${index + 1}`);
        return 'SUCCESS';
      } catch (error) {
        if (error.code === 'SOLD_OUT') {
          return 'SOLD_OUT';
        }
        throw error;
      }
    }));

    assert.equal(results.filter((result) => result === 'SUCCESS').length, 1);
    assert.equal(results.filter((result) => result === 'SOLD_OUT').length, 49);
    assert.equal((await repository.getTier(tier.id)).sold, 1);
  } finally {
    await repository.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
