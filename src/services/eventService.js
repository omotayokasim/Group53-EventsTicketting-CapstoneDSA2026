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

function pageSettingsFromQuery(query) {
  const parseInteger = (value, label, defaultValue) => {
    if (value === undefined) return defaultValue;
    if (typeof value !== 'string' || !/^\d+$/.test(value)) {
      fail(`${label} must be a non-negative whole number.`);
    }
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed)) {
      fail(`${label} must be a non-negative whole number.`);
    }
    return parsed;
  };

  const limit = parseInteger(query.limit, 'limit', 20);
  const offset = parseInteger(query.offset, 'offset', 0);
  if (limit < 1 || limit > 100) {
    fail('limit must be a whole number from 1 to 100.');
  }
  return { limit, offset };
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

  async function eventWithTiers(event) {
    return {
      ...event,
      tiers: (await repository.listTiersForEvent(event.id)).map((tier) => ({
        ...tier,
        seatsLeft: tier.capacity - tier.sold
      }))
    };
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

    async updateEvent(eventId, input, organizerId) {
      const event = await getOwnedEvent(eventId, organizerId);
      requireRecord(input, 'Event');
      const allowedFields = ['title', 'city', 'venue', 'date'];
      const fields = Object.keys(input);
      if (fields.length === 0 || fields.some((field) => !allowedFields.includes(field))) {
        fail('Provide one or more valid event fields to update.');
      }

      const updated = { ...event };
      if (Object.hasOwn(input, 'title')) updated.title = requiredText(input.title, 'Event title');
      if (Object.hasOwn(input, 'city')) updated.city = requiredText(input.city, 'Event city');
      if (Object.hasOwn(input, 'venue')) updated.venue = requiredText(input.venue, 'Event venue');
      if (Object.hasOwn(input, 'date')) {
        if (!validISODate(input.date)) {
          fail('Event date must be a valid ISO date or date-time.');
        }
        updated.date = input.date;
      }
      return repository.saveEvent(updated);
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

    async updateTier(eventId, tierId, input, organizerId) {
      const event = await getOwnedEvent(eventId, organizerId);
      requireRecord(input, 'Ticket tier');
      const tier = await repository.getTier(requiredText(tierId, 'Ticket tier id'));
      if (!tier || tier.eventId !== event.id) {
        fail('Ticket tier was not found for this event.', 'NOT_FOUND');
      }

      const allowedFields = ['name', 'priceCents', 'capacity'];
      const fields = Object.keys(input);
      if (fields.length === 0 || fields.some((field) => !allowedFields.includes(field))) {
        fail('Provide one or more valid ticket tier fields to update.');
      }

      const updated = { ...tier };
      if (Object.hasOwn(input, 'name')) {
        updated.name = requiredText(input.name, 'Tier name');
        const duplicate = (await repository.listTiersForEvent(event.id))
          .some((existing) => existing.id !== tier.id && existing.name === updated.name);
        if (duplicate) {
          fail('Ticket tier names must be unique for an event.');
        }
      }
      if (Object.hasOwn(input, 'priceCents')) {
        if (!Number.isSafeInteger(input.priceCents) || input.priceCents < 0) {
          fail('Price must be a non-negative whole number of cents.');
        }
        updated.priceCents = input.priceCents;
      }
      if (Object.hasOwn(input, 'capacity')) {
        if (!Number.isSafeInteger(input.capacity) || input.capacity <= 0) {
          fail('Capacity must be a positive whole number.');
        }
        if (input.capacity < tier.sold) {
          fail('Capacity cannot be lower than tickets already reserved or sold.', 'INVALID_STATE');
        }
        updated.capacity = input.capacity;
      }

      const saved = await repository.updateTier(updated);
      if (!saved) {
        fail('Capacity cannot be lower than tickets already reserved or sold.', 'INVALID_STATE');
      }
      return { ...saved, seatsLeft: saved.capacity - saved.sold };
    },

    async listOrganizerEvents(organizerId) {
      const normalizedOrganizerId = requiredText(organizerId, 'Organizer id');
      const events = await repository.listEvents();
      return Promise.all(events
        .filter((event) => event.organizerId === normalizedOrganizerId)
        .map(eventWithTiers));
    },

    async listOrganizerBookings(eventId, organizerId) {
      const event = await getOwnedEvent(eventId, organizerId);
      return repository.listBookingsByEvent(event.id);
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
        .map(eventWithTiers));

      return searchEvents(summaries, criteria, criteria.sortBy ?? 'date');
    },

    async searchEventPage(query = {}) {
      const criteria = searchCriteriaFromQuery(query);
      const { limit, offset } = pageSettingsFromQuery(query);
      const sortBy = criteria.sortBy ?? 'date';

      // Reuse the domain validator so SQL and memory pagination accept the same filters.
      searchEvents([], criteria, sortBy);

      const page = await repository.searchEventPage(criteria, sortBy, limit, offset);
      return {
        events: await Promise.all(page.events.map(eventWithTiers)),
        total: page.total,
        limit,
        offset
      };
    },

    async getEvent(eventId, viewer = null) {
      const event = await repository.getEvent(requiredText(eventId, 'Event id'));
      const ownerCanPreview = event &&
        viewer?.role === 'organizer' &&
        viewer.id === event.organizerId;
      if (!event || (!event.published && !ownerCanPreview)) {
        fail('Event was not found.', 'NOT_FOUND');
      }
      return eventWithTiers(event);
    }
  });
}
