import { createSqliteRepository } from '../src/repositories/sqlite.js';

const repository = createSqliteRepository();
const eventId = 'seed-event-lagos-tech';
const tierId = 'seed-tier-general';

try {
  if (!await repository.getEvent(eventId)) {
    await repository.saveEvent({
      id: eventId,
      organizerId: 'seed-organizer',
      title: 'Lagos Tech Meetup',
      city: 'Lagos',
      venue: 'Civic Centre',
      date: '2027-06-15T17:00:00Z',
      status: 'published',
      published: true
    });
  }
  if (!(await repository.listTiersForEvent(eventId)).some((tier) => tier.id === tierId)) {
    await repository.saveTier({
      id: tierId,
      eventId,
      name: 'General',
      priceCents: 1250,
      capacity: 100,
      sold: 0
    });
  }
  console.log('Seed event and ticket tier are ready.');
} finally {
  repository.close();
}
