import { performance } from 'node:perf_hooks';
import { newReference } from '../src/domain/ids.js';

const BOOKINGS = 100_000;
const LOOKUPS = 500;
const bookings = Array.from({ length: BOOKINGS }, () => ({
  reference: newReference()
}));
const bookingsByReference = new Map(
  bookings.map((booking) => [booking.reference, booking])
);
const references = Array.from(
  { length: LOOKUPS },
  (_, index) => bookings[BOOKINGS - 1 - index].reference
);

function measure(label, lookup) {
  const start = performance.now();

  for (const reference of references) {
    lookup(reference);
  }

  console.log(`${label}: ${(performance.now() - start).toFixed(2)} ms`);
}

console.log(`Looking up ${LOOKUPS} references among ${BOOKINGS} bookings:`);
measure('Map.get', (reference) => bookingsByReference.get(reference));
measure(
  'Array.find',
  (reference) => bookings.find((booking) => booking.reference === reference)
);
