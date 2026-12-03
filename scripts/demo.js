import {
  addTier,
  bookTickets,
  cancelBooking,
  createEvent,
  createStore,
  findBookingByReference,
  joinWaitlist,
  peekWaitlist,
  publishEvent
} from '../src/domain/inventory.js';

const store = createStore();
const event = createEvent(store, {
  title: 'Summer Sounds',
  city: 'Lagos',
  venue: 'Freedom Park',
  date: '2026-12-05T17:00:00'
});
const tier = addTier(store, event.id, {
  name: 'General admission',
  priceCents: 2500,
  capacity: 3
});
publishEvent(store, event.id);

const adaBooking = bookTickets(store, {
  eventId: event.id,
  tierId: tier.id,
  attendeeName: 'Ada',
  quantity: 2
});
console.log(`Ada books 2 tickets (${adaBooking.reference}).`);

try {
  bookTickets(store, {
    eventId: event.id,
    tierId: tier.id,
    attendeeName: 'Bayo',
    quantity: 2
  });
} catch (error) {
  if (error.code !== 'SOLD_OUT') {
    throw error;
  }
  console.log(`Bayo's request for 2 is refused: ${error.code}; only 1 ticket remains.`);
}

bookTickets(store, {
  eventId: event.id,
  tierId: tier.id,
  attendeeName: 'Ada',
  quantity: 1
});
console.log('Ada books the final ticket. The event is sold out.');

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
console.log('Chika and Dami join the waitlist.');

const found = findBookingByReference(store, adaBooking.reference);
console.log(`Reference lookup found ${found.attendeeName}'s ${found.quantity}-ticket booking.`);

cancelBooking(store, adaBooking.reference);
const nextPerson = peekWaitlist(store, event.id, tier.id);
console.log(`Ada cancels. The next person in line is ${nextPerson.attendeeName}.`);
