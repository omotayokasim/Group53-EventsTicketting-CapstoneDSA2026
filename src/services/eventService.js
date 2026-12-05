import { DomainError } from '../domain/errors.js';
import { newId } from '../domain/ids.js';
import { searchEvents } from '../domain/eventSearch.js';

function fail(message, code = 'VALIDATION') {
  throw new DomainError(message, code);
}

function requireRecord(value, label) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    fail(`${label} must be an object.`);
  }
}

function requiredText(value, label) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    fail(`${label} must be a non-empty string.`);
  }
  return value.trim();
}

function validISODate(value) {
  if (typeof value !== 'string') {
    return false;
  }

  const match = /^(\d{4}-\d{2}-\d{2})(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})?)?$/.exec(value);
  if (!match) {
    return false;
  }

  const day = new Date(`${match[1]}T00:00:00.000Z`);
  return Number.isFinite(day.getTime()) &&
    day.toISOString().slice(0, 10) === match[1] &&
    Number.isFinite(Date.parse(value));
}

function searchCriteriaFromQuery(query) {
  const criteria = { ...query };

  if (typeof criteria.maxPriceCents === 'string') {
    if (!/^\d+$/.test(criteria.maxPriceCents)) {
      fail('Maximum price must be a non-negative whole number of cents.');
    }
    criteria.maxPriceCents = Number(criteria.maxPriceCents);
  }

  if (typeof criteria.onlyAvailable === 'string') {
    if (criteria.onlyAvailable !== 'true' && criteria.onlyAvailable !== 'false') {
      fail('onlyAvailable must be true or false.');
    }
    criteria.onlyAvailable = criteria.onlyAvailable === 'true';
  }

  if (criteria.maxPriceCents !== undefined &&
      (!Number.isSafeInteger(criteria.maxPriceCents) || criteria.maxPriceCents < 0)) {
    fail('Maximum price must be a non-negative whole number of cents.');
  }

  return criteria;
}

export function createEventService(repository) {
  if (!repository) {
    throw new TypeError('An event repository is required.');
  }

  async function getOwnedEvent(eventId, organizerId) {
    const normalizedOrganizerId = requiredText(organizerId, 'Organizer id');
    const normalizedEventId = requiredText(eventId, 'Event id');
    const event = await repository.getEvent(normalizedEventId);
    if (!event) {
      fail('Event was not found.', 'NOT_FOUND');
    }
    if (event.organizerId !== normalizedOrganizerId) {
      fail('Only the event organizer can change this event.', 'FORBIDDEN');
    }
    return event;
  }

  return Object.freeze({
    async createEvent(input, organizerId) {
      const normalizedOrganizerId = requiredText(organizerId, 'Organizer id');
      requireRecord(input, 'Event');
      const title = requiredText(input.title ?? input.name, 'Event title');
      const city = requiredText(input.city, 'Event city');
      const venue = requiredText(input.venue, 'Event venue');

      if (!validISODate(input.date)) {
        fail('Event date must be a valid ISO date or date-time.');
      }

      return repository.saveEvent({
        id: newId(),
        organizerId: normalizedOrganizerId,
        title,
        city,
        venue,
        date: input.date,
        status: 'draft',
        published: false
      });
    },

    async addTier(eventId, input, organizerId) {
      const event = await getOwnedEvent(eventId, organizerId);
      requireRecord(input, 'Ticket tier');

      if (!Number.isSafeInteger(input.priceCents) || input.priceCents < 0) {
        fail('Price must be a non-negative whole number of cents.');
      }
      if (!Number.isSafeInteger(input.capacity) || input.capacity <= 0) {
        fail('Capacity must be a positive whole number.');
      }

      const tier = {
        id: newId(),
        eventId: event.id,
        name: requiredText(input.name, 'Tier name'),
        priceCents: input.priceCents,
        capacity: input.capacity,
        sold: 0
      };
      return { ...await repository.saveTier(tier), seatsLeft: tier.capacity };
    },

    async publishEvent(eventId, organizerId) {
      const event = await getOwnedEvent(eventId, organizerId);
      if ((await repository.listTiersForEvent(event.id)).length === 0) {
        fail('An event needs at least one ticket tier before it can be published.', 'INVALID_STATE');
      }

      event.status = 'published';
      event.published = true;
      return repository.saveEvent(event);
    },

    async unpublishEvent(eventId, organizerId) {
      const event = await getOwnedEvent(eventId, organizerId);
      event.status = 'draft';
      event.published = false;
      return repository.saveEvent(event);
    },

    async searchEvents(query = {}) {
      const criteria = searchCriteriaFromQuery(query);
      const events = await repository.listEvents();
      const summaries = await Promise.all(events
        .filter((event) => event.published)
        .map(async (event) => ({
          ...event,
          tiers: (await repository.listTiersForEvent(event.id)).map((tier) => ({
            ...tier,
            seatsLeft: tier.capacity - tier.sold
          }))
        })));

      return searchEvents(summaries, criteria, criteria.sortBy ?? 'date');
    },

    async getEvent(eventId) {
      const event = await repository.getEvent(requiredText(eventId, 'Event id'));
      if (!event || !event.published) {
        fail('Event was not found.', 'NOT_FOUND');
      }
      return {
        ...event,
        tiers: (await repository.listTiersForEvent(event.id)).map((tier) => ({
          ...tier,
          seatsLeft: tier.capacity - tier.sold
        }))
      };
    }
  });
}
