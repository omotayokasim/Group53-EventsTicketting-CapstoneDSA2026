import { DomainError } from './errors.js';
import { mergeSort } from './sorting.js';

const SORT_OPTIONS = new Set(['date', 'price', 'availability']);

function fail(message) {
  throw new DomainError(message, 'VALIDATION');
}

function requireRecord(value, label) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    fail(`${label} must be an object.`);
  }
}

function parseISODate(value, label) {
  if (typeof value !== 'string') {
    fail(`${label} must be an ISO date or date-time.`);
  }

  const match = /^(\d{4}-\d{2}-\d{2})(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})?)?$/.exec(value);
  if (!match) {
    fail(`${label} must be an ISO date or date-time.`);
  }

  const day = new Date(`${match[1]}T00:00:00.000Z`);
  const timestamp = Date.parse(value);
  if (!Number.isFinite(day.getTime()) ||
      day.toISOString().slice(0, 10) !== match[1] ||
      !Number.isFinite(timestamp)) {
    fail(`${label} must be a real date.`);
  }

  return timestamp;
}

function validateSummaries(summaries) {
  if (!Array.isArray(summaries)) {
    fail('Event summaries must be an array.');
  }

  for (const summary of summaries) {
    requireRecord(summary, 'Event summary');
    for (const field of ['id', 'title', 'city', 'venue']) {
      if (typeof summary[field] !== 'string' || summary[field].trim().length === 0) {
        fail(`Event summary ${field} must be a non-empty string.`);
      }
    }
    parseISODate(summary.date, 'Event date');

    if (!Array.isArray(summary.tiers)) {
      fail('Event summary tiers must be an array.');
    }
    for (const tier of summary.tiers) {
      requireRecord(tier, 'Ticket tier');
      if (!Number.isSafeInteger(tier.priceCents) || tier.priceCents < 0) {
        fail('Ticket tier price must be a non-negative whole number of cents.');
      }
      if (!Number.isSafeInteger(tier.seatsLeft) || tier.seatsLeft < 0) {
        fail('Ticket tier seatsLeft must be a non-negative whole number.');
      }
    }
  }
}

function cheapestPrice(summary) {
  if (summary.tiers.length === 0) {
    return undefined;
  }

  return summary.tiers.reduce(
    (cheapest, tier) => Math.min(cheapest, tier.priceCents),
    Number.POSITIVE_INFINITY
  );
}

function availableSeats(summary) {
  return summary.tiers.reduce((sum, tier) => sum + tier.seatsLeft, 0);
}

function compareText(left, right) {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}

function compareTitleAndId(left, right) {
  return compareText(left.title, right.title) || compareText(left.id, right.id);
}

export function filterEvents(summaries, criteria = {}) {
  validateSummaries(summaries);
  requireRecord(criteria, 'Search criteria');

  const { q, city, from, to, maxPriceCents, onlyAvailable = false } = criteria;

  if (q !== undefined && typeof q !== 'string') {
    fail('Search text must be a string.');
  }
  if (city !== undefined && typeof city !== 'string') {
    fail('City must be a string.');
  }
  if (from !== undefined) {
    parseISODate(from, 'from');
  }
  if (to !== undefined) {
    parseISODate(to, 'to');
  }
  if (maxPriceCents !== undefined &&
      (!Number.isSafeInteger(maxPriceCents) || maxPriceCents < 0)) {
    fail('Maximum price must be a non-negative whole number of cents.');
  }
  if (typeof onlyAvailable !== 'boolean') {
    fail('onlyAvailable must be a boolean.');
  }

  const fromIsDateOnly = from !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(from);
  const toIsDateOnly = to !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(to);
  const fromTime = from === undefined || fromIsDateOnly ? undefined : parseISODate(from, 'from');
  const toTime = to === undefined || toIsDateOnly ? undefined : parseISODate(to, 'to');
  const query = q?.trim().toLowerCase();
  const normalizedCity = city?.trim().toLowerCase();

  return summaries.filter((summary) => {
    const eventTime = Date.parse(summary.date);

    if (query && !`${summary.title}\n${summary.venue}`.toLowerCase().includes(query)) {
      return false;
    }
    if (normalizedCity && summary.city.trim().toLowerCase() !== normalizedCity) {
      return false;
    }
    if (from !== undefined) {
      if (fromIsDateOnly && summary.date.slice(0, 10) < from) {
        return false;
      }
      if (!fromIsDateOnly && eventTime < fromTime) {
        return false;
      }
    }
    if (to !== undefined) {
      if (toIsDateOnly && summary.date.slice(0, 10) > to) {
        return false;
      }
      if (!toIsDateOnly && eventTime > toTime) {
        return false;
      }
    }
    if (maxPriceCents !== undefined) {
      const price = cheapestPrice(summary);
      if (price === undefined || price > maxPriceCents) {
        return false;
      }
    }
    if (onlyAvailable && availableSeats(summary) === 0) {
      return false;
    }

    return true;
  });
}

export function sortEvents(summaries, sortBy) {
  validateSummaries(summaries);

  if (!SORT_OPTIONS.has(sortBy)) {
    fail(`Unknown event sort option: ${sortBy}`);
  }

  return mergeSort(summaries, (left, right) => {
    let primaryOrder = 0;

    if (sortBy === 'date') {
      primaryOrder = Date.parse(left.date) - Date.parse(right.date);
    } else if (sortBy === 'price') {
      const leftPrice = cheapestPrice(left);
      const rightPrice = cheapestPrice(right);
      if (leftPrice === undefined && rightPrice !== undefined) {
        primaryOrder = 1;
      } else if (leftPrice !== undefined && rightPrice === undefined) {
        primaryOrder = -1;
      } else if (leftPrice !== undefined && rightPrice !== undefined) {
        primaryOrder = leftPrice - rightPrice;
      }
    } else {
      primaryOrder = availableSeats(right) - availableSeats(left);
    }

    return primaryOrder || compareTitleAndId(left, right);
  });
}

export function searchEvents(summaries, criteria, sortBy) {
  return sortEvents(filterEvents(summaries, criteria), sortBy);
}
