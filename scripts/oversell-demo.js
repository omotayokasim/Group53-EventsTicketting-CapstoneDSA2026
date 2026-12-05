import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDatabase } from '../src/db/connection.js';
import { newId } from '../src/domain/ids.js';
import { charge } from '../src/lib/mockPaymentGateway.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createEventService } from '../src/services/eventService.js';

const directory = mkdtempSync(path.join(tmpdir(), 'ticketing-oversell-'));
console.log('Opening temporary SQLite database.');
const repository = createSqliteRepository(createDatabase(path.join(directory, 'demo.db')));
const eventService = createEventService(repository);
const bookingService = createBookingService(repository, { charge });

try {
  console.log('Creating a published event with one seat.');
  const event = await eventService.createEvent({
    title: 'Last Ticket Race',
    city: 'Lagos',
    venue: 'Civic Centre',
    date: '2027-06-15'
  }, 'demo-organizer');
  const tier = await eventService.addTier(event.id, {
    name: 'Last Seat',
    priceCents: 1250,
    capacity: 1
  }, 'demo-organizer');
  await eventService.publishEvent(event.id, 'demo-organizer');

  console.log('Starting 50 concurrent booking requests.');
  const results = await Promise.all(Array.from({ length: 50 }, (_, index) =>
    bookingService.createBooking({ eventId: event.id, tierId: tier.id, quantity: 1 }, `attendee-${index + 1}`)
      .then(() => ({ status: 'success' }))
      .catch((error) => ({ status: error.code ?? 'ERROR', error }))
  ));
  console.log('All booking requests completed.');
  const succeeded = results.filter((result) => result.status === 'success').length;
  const soldOut = results.filter((result) => result.status === 'SOLD_OUT').length;
  const finalTier = await repository.getTier(tier.id);

  console.log('Concurrent booking race: 50 requests for 1 seat');
  console.log(`Successful bookings: ${succeeded}`);
  console.log(`SOLD_OUT responses: ${soldOut}`);
  console.log(`Seats sold in SQLite: ${finalTier.sold}`);
} finally {
  repository.close();
  rmSync(directory, { recursive: true, force: true });
}
