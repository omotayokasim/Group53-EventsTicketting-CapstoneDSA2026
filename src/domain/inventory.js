import { DomainError } from './errors.js';
import { newId, newReference } from './ids.js';
import { Queue } from './waitlistQueue.js';

const stores = new WeakMap();
const MAX_BOOKING_QUANTITY = 10;
const MAX_REFERENCE_ATTEMPTS = 5;

function fail(message, code = 'VALIDATION') {
  throw new DomainError(message, code);
}

function getState(store) {
  const state = store && stores.get(store);

  if (!state) {
    fail('A store created by createStore() is required.');
  }

  return state;
}

function requiredText(value, label) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    fail(`${label} must be a non-empty string.`);
  }

  return value.trim();
}

function positiveInteger(value, label) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    fail(`${label} must be a positive whole number.`);
  }

  return value;
}

function bookingQuantity(value) {
  if (!Number.isSafeInteger(value) || value < 1 || value > MAX_BOOKING_QUANTITY) {
    fail(`Ticket quantity must be a whole number from 1 to ${MAX_BOOKING_QUANTITY}.`);
  }

  return value;
}

function requireRecord(value, label) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    fail(`${label} must be an object.`);
  }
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

function eventFor(state, eventId) {
  const event = state.events.get(requiredText(eventId, 'Event id'));

  if (!event) {
    fail('Event was not found.', 'NOT_FOUND');
  }

  return event;
}

function tierFor(state, eventId, tierId) {
  const normalizedEventId = requiredText(eventId, 'Event id');
  eventFor(state, normalizedEventId);
  const tier = state.tiers.get(requiredText(tierId, 'Tier id'));

  if (!tier || tier.eventId !== normalizedEventId) {
    fail('Ticket tier was not found for this event.', 'NOT_FOUND');
  }

  return tier;
}

function bookingSnapshot(booking) {
  return Object.freeze({ ...booking });
}

function waitlistSnapshot(entry) {
  return Object.freeze({ ...entry });
}

export function createStore() {
  const store = Object.freeze({});
  stores.set(store, {
    events: new Map(),
    tiers: new Map(),
    bookings: new Map(),
    bookingsByReference: new Map(),
    waitlists: new Map()
  });
  return store;
}

export function createEvent(store, input) {
  const state = getState(store);
  requireRecord(input, 'Event');
  const title = requiredText(input.title ?? input.name, 'Event title');
  const city = requiredText(input.city, 'Event city');
  const venue = requiredText(input.venue, 'Event venue');

  if (!validISODate(input.date)) {
    fail('Event date must be a valid ISO date or date-time.');
  }

  const event = {
    id: newId(),
    title,
    name: title,
    city,
    venue,
    date: input.date,
    status: 'draft',
    published: false
  };

  state.events.set(event.id, event);
  return Object.freeze({ ...event });
}

export function addTier(store, eventId, input) {
  const state = getState(store);
  const normalizedEventId = requiredText(eventId, 'Event id');
  eventFor(state, normalizedEventId);
  requireRecord(input, 'Ticket tier');

  if (!Number.isSafeInteger(input.priceCents) || input.priceCents < 0) {
    fail('Price must be a non-negative whole number of cents.');
  }

  const capacity = positiveInteger(input.capacity, 'Capacity');
  const tier = {
    id: newId(),
    eventId: normalizedEventId,
    name: requiredText(input.name, 'Tier name'),
    priceCents: input.priceCents,
    capacity,
    sold: 0
  };

  state.tiers.set(tier.id, tier);
  return Object.freeze({ ...tier, seatsLeft: tier.capacity - tier.sold });
}

export function publishEvent(store, eventId) {
  const state = getState(store);
  const event = eventFor(state, eventId);
  const hasTiers = Array.from(state.tiers.values()).some((tier) => tier.eventId === event.id);

  if (!hasTiers) {
    fail('An event needs at least one ticket tier before it can be published.', 'INVALID_STATE');
  }

  event.status = 'published';
  event.published = true;
  return Object.freeze({ ...event });
}

export function listEventSummaries(store, options = {}) {
  const state = getState(store);
  requireRecord(options, 'List options');
  const { publishedOnly = true } = options;

  if (typeof publishedOnly !== 'boolean') {
    fail('publishedOnly must be a boolean.');
  }

  return Array.from(state.events.values())
    .filter((event) => !publishedOnly || event.published)
    .map((event) => {
      const tiers = Array.from(state.tiers.values())
        .filter((tier) => tier.eventId === event.id)
        .map((tier) => Object.freeze({
          id: tier.id,
          name: tier.name,
          priceCents: tier.priceCents,
          capacity: tier.capacity,
          sold: tier.sold,
          seatsLeft: tier.capacity - tier.sold
        }));

      return Object.freeze({
        ...event,
        tiers: Object.freeze(tiers)
      });
    });
}

export function bookTickets(store, input) {
  const state = getState(store);
  requireRecord(input, 'Booking');
  const eventId = requiredText(input.eventId, 'Event id');
  const tierId = requiredText(input.tierId, 'Tier id');
  const attendeeName = requiredText(input.attendeeName, 'Attendee name');
  const quantity = bookingQuantity(input.quantity);
  const event = eventFor(state, eventId);

  if (!event.published) {
    fail('Tickets can only be booked for a published event.', 'INVALID_STATE');
  }

  const tier = tierFor(state, eventId, tierId);

  if (tier.capacity - tier.sold < quantity) {
    fail('There are not enough tickets remaining.', 'SOLD_OUT');
  }

  const totalCents = tier.priceCents * quantity;
  if (!Number.isSafeInteger(totalCents)) {
    fail('Booking total exceeds the supported whole-cent range.');
  }

  let reference;
  for (let attempt = 0; attempt < MAX_REFERENCE_ATTEMPTS; attempt += 1) {
    const candidate = newReference();
    if (!state.bookingsByReference.has(candidate)) {
      reference = candidate;
      break;
    }
  }

  if (!reference) {
    fail('Could not generate a unique booking reference.', 'REFERENCE_COLLISION');
  }

  const booking = {
    id: newId(),
    reference,
    eventId,
    tierId,
    attendeeName,
    quantity,
    priceCents: tier.priceCents,
    totalCents,
    status: 'pending'
  };

  tier.sold += quantity;
  state.bookings.set(booking.id, booking);
  state.bookingsByReference.set(booking.reference, booking);

  return bookingSnapshot(booking);
}

export function cancelBooking(store, reference) {
  const state = getState(store);
  const bookingReference = requiredText(reference, 'Booking reference');
  const booking = state.bookingsByReference.get(bookingReference);

  if (!booking) {
    fail('Booking was not found.', 'NOT_FOUND');
  }
  if (booking.status === 'cancelled') {
    fail('Booking has already been cancelled.', 'ALREADY_CANCELLED');
  }

  const tier = state.tiers.get(booking.tierId);
  if (!tier || tier.sold < booking.quantity) {
    fail('Ticket inventory is inconsistent.', 'INVENTORY_ERROR');
  }

  tier.sold -= booking.quantity;
  booking.status = 'cancelled';
  return bookingSnapshot(booking);
}

export function findBookingByReference(store, reference) {
  const state = getState(store);
  const bookingReference = requiredText(reference, 'Booking reference');
  const booking = state.bookingsByReference.get(bookingReference);
  return booking ? bookingSnapshot(booking) : undefined;
}

export function joinWaitlist(store, input) {
  const state = getState(store);
  requireRecord(input, 'Waitlist entry');
  const eventId = requiredText(input.eventId, 'Event id');
  const tierId = requiredText(input.tierId, 'Tier id');
  const attendeeName = requiredText(input.attendeeName, 'Attendee name');
  const quantity = bookingQuantity(input.quantity);
  const tier = tierFor(state, eventId, tierId);

  if (quantity > tier.capacity) {
    fail('Waitlist quantity cannot exceed the tier capacity.');
  }
  if (tier.capacity - tier.sold >= quantity) {
    fail('Tickets are still available for this request.', 'WAITLIST_NOT_NEEDED');
  }

  const entry = waitlistSnapshot({
    id: newId(),
    eventId,
    tierId,
    attendeeName,
    quantity
  });
  let queue = state.waitlists.get(tierId);

  if (!queue) {
    queue = new Queue();
    state.waitlists.set(tierId, queue);
  }

  queue.enqueue(entry);
  return entry;
}

export function peekWaitlist(store, eventId, tierId) {
  const state = getState(store);
  const tier = tierFor(state, eventId, tierId);
  const entry = state.waitlists.get(tier.id)?.peek();
  return entry ? waitlistSnapshot(entry) : undefined;
}
