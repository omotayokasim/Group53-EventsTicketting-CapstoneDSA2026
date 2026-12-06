import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readEventSearchCriteria } from '../eventsFrontend-ui/js/eventFilters.js';

function formData(values) {
  return {
    get(name) {
      return Object.hasOwn(values, name) ? values[name] : null;
    }
  };
}

test('homepage search criteria include inclusive date bounds and availability', () => {
  assert.deepEqual(readEventSearchCriteria(formData({
    q: '  jazz ',
    city: 'Lagos',
    from: '2026-12-01',
    to: '2026-12-31',
    maxPriceNaira: '125.00',
    onlyAvailable: 'true',
    sortBy: 'price'
  })), {
    q: 'jazz',
    city: 'Lagos',
    from: '2026-12-01',
    to: '2026-12-31',
    maxPriceCents: 12500,
    onlyAvailable: true,
    sortBy: 'price'
  });
});

test('empty date and price filters are omitted and availability defaults off', () => {
  assert.deepEqual(readEventSearchCriteria(formData({
    q: '',
    city: '',
    from: '',
    to: '',
    maxPriceNaira: '',
    onlyAvailable: null,
    sortBy: 'date'
  })), {
    q: '',
    city: '',
    from: undefined,
    to: undefined,
    maxPriceCents: undefined,
    onlyAvailable: false,
    sortBy: 'date'
  });
});

test('invalid homepage price input fails validation before searching', () => {
  assert.throws(
    () => readEventSearchCriteria(formData({
      q: '',
      city: '',
      from: '',
      to: '',
      maxPriceNaira: '12.345',
      onlyAvailable: null,
      sortBy: 'date'
    })),
    /Maximum price must be a non-negative Naira amount/
  );
});
