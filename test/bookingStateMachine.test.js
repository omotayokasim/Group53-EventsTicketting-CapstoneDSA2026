import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DomainError } from '../src/domain/errors.js';
import {
  BOOKING_STATES,
  BOOKING_TRANSITIONS,
  assertTransition,
  canTransition
} from '../src/domain/bookingStateMachine.js';

test('every allowed booking transition succeeds', () => {
  for (const [fromState, toStates] of Object.entries(BOOKING_TRANSITIONS)) {
    for (const toState of toStates) {
      assert.equal(canTransition(fromState, toState), true);
      assert.equal(assertTransition(fromState, toState), true);
    }
  }
});

test('every illegal move between known states is rejected', () => {
  const allowed = new Set(
    Object.entries(BOOKING_TRANSITIONS).flatMap(([fromState, toStates]) =>
      toStates.map((toState) => `${fromState}->${toState}`)
    )
  );

  for (const fromState of BOOKING_STATES) {
    for (const toState of BOOKING_STATES) {
      if (allowed.has(`${fromState}->${toState}`)) {
        continue;
      }

      assert.equal(canTransition(fromState, toState), false);
      assert.throws(
        () => assertTransition(fromState, toState),
        (error) => error instanceof DomainError && error.code === 'INVALID_TRANSITION'
      );
    }
  }
});

test('unknown states and same-state moves are invalid', () => {
  assert.equal(canTransition('unknown', 'paid'), false);
  assert.equal(canTransition('pending', 'unknown'), false);
  assert.equal(canTransition('pending', 'pending'), false);

  for (const state of ['cancelled', 'refunded', 'checked_in']) {
    assert.equal(canTransition(state, state), false);
  }
});

test('states are immutable and assertTransition never returns a stack-bearing error', () => {
  assert.equal(Object.isFrozen(BOOKING_STATES), true);
  assert.throws(
    () => assertTransition('cancelled', 'paid'),
    (error) => error instanceof DomainError &&
      error.code === 'INVALID_TRANSITION' &&
      !error.message.includes('Error')
  );
});
