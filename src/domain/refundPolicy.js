import { DomainError } from './errors.js';

const DAY_MS = 24 * 60 * 60 * 1000;

function timestamp(value, label) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new DomainError(`${label} must be a valid date.`, 'VALIDATION');
  }
  return date.getTime();
}

export function calculateRefund({ amountCents, startsAt, now }) {
  if (!Number.isSafeInteger(amountCents) || amountCents < 0) {
    throw new DomainError('Refund amount must be a non-negative whole number of cents.', 'VALIDATION');
  }

  const startTime = timestamp(startsAt, 'Event start');
  const nowTime = timestamp(now, 'Current time');
  const millisecondsUntilStart = startTime - nowTime;

  if (millisecondsUntilStart <= 0) {
    throw new DomainError('The event has already started.', 'EVENT_STARTED');
  }
  if (millisecondsUntilStart >= 7 * DAY_MS) {
    return amountCents;
  }
  if (millisecondsUntilStart >= 2 * DAY_MS) {
    return Math.floor(amountCents * 0.5);
  }
  return 0;
}
