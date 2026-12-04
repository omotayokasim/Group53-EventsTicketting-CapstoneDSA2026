import { DomainError } from './errors.js';

export const BOOKING_STATES = Object.freeze([
  'pending',
  'paid',
  'cancelled',
  'refunded',
  'checked_in'
]);

export const BOOKING_TRANSITIONS = Object.freeze({
  pending: Object.freeze(['paid', 'cancelled']),
  paid: Object.freeze(['checked_in', 'refunded', 'cancelled']),
  cancelled: Object.freeze([]),
  refunded: Object.freeze([]),
  checked_in: Object.freeze([])
});

export function canTransition(fromState, toState) {
  if (typeof fromState !== 'string' || typeof toState !== 'string') {
    return false;
  }

  return BOOKING_TRANSITIONS[fromState]?.includes(toState) === true;
}

export function assertTransition(fromState, toState) {
  if (!canTransition(fromState, toState)) {
    throw new DomainError(
      `Illegal booking transition from ${String(fromState)} to ${String(toState)}.`,
      'INVALID_TRANSITION'
    );
  }

  return true;
}
