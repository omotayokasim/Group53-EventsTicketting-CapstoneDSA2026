import { mockEvents } from './mockData.js';

const events = mockEvents.map((event) => ({
  ...event,
  tiers: event.tiers.map((tier) => ({ ...tier }))
}));
let bookingCounter = 0;

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function shapeError(code, message) {
  const error = new Error(message);
  error.error = { code, message };
  return error;
}

function wait() {
  return new Promise((resolve) => setTimeout(resolve, 180));
}

function withSeats(event) {
  return {
    ...clone(event),
    tiers: event.tiers.map((tier) => ({ ...clone(tier), seatsLeft: tier.capacity - tier.sold }))
  };
}

export async function listEvents(criteria = {}) {
  await wait();
  const query = (criteria.q ?? '').trim().toLowerCase();
  const city = (criteria.city ?? '').trim().toLowerCase();
  const maxPrice = criteria.maxPriceCents;

  let result = events
    .filter((event) => event.published)
    .filter((event) => !query || `${event.title} ${event.venue}`.toLowerCase().includes(query))
    .filter((event) => !city || event.city.toLowerCase() === city)
    .filter((event) => {
      if (maxPrice === undefined || maxPrice === '') return true;
      return event.tiers.some((tier) => tier.priceCents <= Number(maxPrice));
    })
    .filter((event) => !criteria.onlyAvailable || event.tiers.some((tier) => tier.capacity - tier.sold > 0))
    .map(withSeats);

  if (criteria.sortBy === 'price') {
    result.sort((a, b) => Math.min(...a.tiers.map((tier) => tier.priceCents)) - Math.min(...b.tiers.map((tier) => tier.priceCents)));
  } else if (criteria.sortBy === 'availability') {
    result.sort((a, b) => b.tiers.reduce((sum, tier) => sum + tier.seatsLeft, 0) - a.tiers.reduce((sum, tier) => sum + tier.seatsLeft, 0));
  } else {
    result.sort((a, b) => Date.parse(a.date) - Date.parse(b.date) || a.title.localeCompare(b.title));
  }

  return clone(result);
}

export async function getEvent(eventId) {
  await wait();
  const event = events.find((item) => item.id === eventId);
  if (!event) throw shapeError('NOT_FOUND', 'Event was not found.');
  return withSeats(event);
}

export async function createBooking(input) {
  await wait();
  const event = events.find((item) => item.id === input.eventId);
  if (!event || !event.published) throw shapeError('INVALID_STATE', 'Tickets can only be booked for a published event.');
  const tier = event.tiers.find((item) => item.id === input.tierId);
  if (!tier) throw shapeError('NOT_FOUND', 'Ticket tier was not found for this event.');
  if (!Number.isSafeInteger(input.quantity) || input.quantity < 1 || input.quantity > 10) {
    throw shapeError('VALIDATION', 'Ticket quantity must be a whole number from 1 to 10.');
  }
  const seatsLeft = tier.capacity - tier.sold;
  if (input.quantity > seatsLeft) throw shapeError('SOLD_OUT', 'There are not enough tickets remaining.');

  tier.sold += input.quantity;
  bookingCounter += 1;
  const totalCents = tier.priceCents * input.quantity;
  return clone({
    id: `booking-${bookingCounter}`,
    reference: `TKT-${String(bookingCounter).padStart(6, '0')}`,
    eventId: event.id,
    tierId: tier.id,
    quantity: input.quantity,
    priceCents: tier.priceCents,
    totalCents,
    status: 'pending'
  });
}

export async function pay(reference, input = {}) {
  await wait();
  if (input.decline) throw shapeError('PAYMENT_DECLINED', 'The mock payment was declined.');
  return clone({
    reference,
    status: 'paid'
  });
}
