import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DomainError } from '../src/domain/errors.js';
import {
  filterEvents,
  searchEvents,
  sortEvents
} from '../src/domain/eventSearch.js';

function assertDomainCode(action, code) {
  assert.throws(action, (error) => error instanceof DomainError && error.code === code);
}

function summary({
  id = 'event',
  title = 'Lagos Tech Meetup',
  city = 'Lagos',
  venue = 'Civic Centre',
  date = '2026-12-05T17:00:00',
  tiers = []
} = {}) {
  return Object.freeze({
    id,
    title,
    city,
    venue,
    date,
    tiers: Object.freeze(tiers.map((tier) => Object.freeze({
      id: tier.id ?? `${tier.name ?? 'tier'}-${tier.priceCents}`,
      name: tier.name ?? 'General',
      priceCents: tier.priceCents,
      seatsLeft: tier.seatsLeft ?? tier.capacity ?? 0
    })))
  });
}

test('search text matches title or venue ignoring case', () => {
  const events = [
    summary({ id: 'lagos', title: 'Lagos Tech Meetup' }),
    summary({ id: 'jazz', title: 'Abuja Jazz Night', city: 'Abuja', venue: 'Eko JAZZ Hall' })
  ];

  assert.deepEqual(
    filterEvents(events, { q: 'JAZZ' }).map((event) => event.title),
    ['Abuja Jazz Night']
  );
  assert.deepEqual(
    filterEvents(events, { q: 'cIvIc' }).map((event) => event.title),
    ['Lagos Tech Meetup']
  );
});

test('city filtering is exact and ignores letter case', () => {
  const events = [
    summary({ id: 'lagos-1', city: 'Lagos', title: 'Lagos One' }),
    summary({ id: 'lagos-2', city: 'LAGOS', title: 'Lagos Two' }),
    summary({ id: 'abuja', city: 'Abuja', title: 'Abuja' })
  ];

  assert.deepEqual(
    filterEvents(events, { city: 'lagos' }).map((event) => event.title),
    ['Lagos One', 'Lagos Two']
  );
});

test('maximum price uses the cheapest tier and excludes no-tier events', () => {
  const events = [
    summary({
      id: 'within',
      title: 'Within budget',
      tiers: [
        { name: 'VIP', priceCents: 900, seatsLeft: 2 },
        { name: 'General', priceCents: 700, seatsLeft: 3 }
      ]
    }),
    summary({ id: 'costly', title: 'Too costly', tiers: [{ priceCents: 1200, seatsLeft: 3 }] }),
    summary({ id: 'none', title: 'No tier' })
  ];

  assert.deepEqual(
    filterEvents(events, { maxPriceCents: 800 }).map((event) => event.title),
    ['Within budget']
  );
  assert.deepEqual(
    filterEvents(events, { maxPriceCents: 0 }).map((event) => event.title),
    []
  );
});

test('date filtering includes both bounds and a date-only to includes the whole day', () => {
  const events = [
    summary({ id: 'same-day', title: '5 PM', date: '2026-12-05T17:00:00Z' }),
    summary({ id: 'same-date', title: 'Midnight', date: '2026-12-05' }),
    summary({ id: 'next-day', title: 'Next day', date: '2026-12-06T00:00:00Z' })
  ];

  assert.deepEqual(
    filterEvents(events, { from: '2026-12-05', to: '2026-12-05' }).map((event) => event.title),
    ['5 PM', 'Midnight']
  );
});

test('onlyAvailable excludes sold-out events', () => {
  const events = [
    summary({ id: 'sold', title: 'Sold out', tiers: [{ priceCents: 500, seatsLeft: 0 }] }),
    summary({ id: 'available', title: 'Available', tiers: [{ priceCents: 500, seatsLeft: 2 }] })
  ];

  assert.deepEqual(
    filterEvents(events, { onlyAvailable: true }).map((event) => event.title),
    ['Available']
  );
});

test('searchEvents filters before applying the requested sort', () => {
  const events = [
    summary({ id: 'lagos-900', title: 'Lagos Dearer', city: 'Lagos', tiers: [{ priceCents: 900, seatsLeft: 2 }] }),
    summary({ id: 'lagos-500', title: 'Lagos Cheaper', city: 'Lagos', tiers: [{ priceCents: 500, seatsLeft: 2 }] }),
    summary({ id: 'abuja', title: 'Abuja Event', city: 'Abuja', tiers: [{ priceCents: 100, seatsLeft: 2 }] })
  ];

  assert.deepEqual(
    searchEvents(events, { city: 'lagos' }, 'price').map((event) => event.title),
    ['Lagos Cheaper', 'Lagos Dearer']
  );
});

test('date sort breaks ties by title, then id', () => {
  const events = [
    summary({ id: 'later', title: 'Zulu', date: '2026-12-06' }),
    summary({ id: 'b', title: 'Alpha', date: '2026-12-05' }),
    summary({ id: 'a', title: 'Alpha', date: '2026-12-05' })
  ];

  assert.deepEqual(
    sortEvents(events, 'date').map((event) => event.id),
    ['a', 'b', 'later']
  );
});

test('price sort puts no-price events last and breaks ties by title and id', () => {
  const events = [
    summary({ id: 'none', title: 'No tier' }),
    summary({ id: 'b', title: 'Beta', tiers: [{ priceCents: 500, seatsLeft: 1 }] }),
    summary({ id: 'a', title: 'Alpha', tiers: [{ priceCents: 500, seatsLeft: 1 }] })
  ];

  assert.deepEqual(
    sortEvents(events, 'price').map((event) => event.id),
    ['a', 'b', 'none']
  );
});

test('availability sort puts most seats left first', () => {
  const events = [
    summary({ id: 'sold', title: 'Sold out', tiers: [{ priceCents: 500, seatsLeft: 0 }] }),
    summary({ id: 'roomy', title: 'Roomy', tiers: [{ priceCents: 500, seatsLeft: 5 }, { priceCents: 800, seatsLeft: 3 }] }),
    summary({ id: 'one', title: 'Available', tiers: [{ priceCents: 500, seatsLeft: 2 }] })
  ];

  assert.deepEqual(
    sortEvents(events, 'availability').map((event) => event.id),
    ['roomy', 'one', 'sold']
  );
});

test('bad date, bad price, unknown sort, and malformed criteria throw VALIDATION', () => {
  const events = [summary()];

  assertDomainCode(() => filterEvents(events, { from: 'not-a-date' }), 'VALIDATION');
  assertDomainCode(() => filterEvents(events, { to: '2026-02-30' }), 'VALIDATION');
  assertDomainCode(() => filterEvents(events, { maxPriceCents: 2.5 }), 'VALIDATION');
  assertDomainCode(() => filterEvents(events, { maxPriceCents: -1 }), 'VALIDATION');
  assertDomainCode(() => filterEvents(events, { onlyAvailable: 'yes' }), 'VALIDATION');
  assertDomainCode(() => sortEvents(events, 'popularity'), 'VALIDATION');
});

test('malformed summaries and empty lists throw or return safely', () => {
  assert.deepEqual(filterEvents([], {}), []);
  assert.deepEqual(sortEvents([], 'date'), []);
  assert.deepEqual(searchEvents([], {}, 'price'), []);
  assertDomainCode(() => filterEvents({}, {}), 'VALIDATION');
  assertDomainCode(() => sortEvents([{}], 'date'), 'VALIDATION');
});

test('filtering and sorting never mutate or alias the original list', () => {
  const events = [
    summary({ id: '2', title: 'Zulu', tiers: [{ priceCents: 800, seatsLeft: 2 }] }),
    summary({ id: '1', title: 'Alpha', tiers: [{ priceCents: 500, seatsLeft: 2 }] })
  ];
  const original = structuredClone(events);

  const filtered = filterEvents(events, { city: 'lagos' });
  const sorted = sortEvents(events, 'price');
  const searched = searchEvents(events, {}, 'date');

  assert.notEqual(filtered, events);
  assert.notEqual(sorted, events);
  assert.notEqual(searched, events);
  assert.deepEqual(events, original);
});
