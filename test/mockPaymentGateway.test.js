import assert from 'node:assert/strict';
import { test } from 'node:test';
import { charge } from '../src/lib/mockPaymentGateway.js';

test('mock payment succeeds by default and declines when explicitly requested', async () => {
  const success = await charge();
  const decline = await charge({ decline: true });

  assert.deepEqual(success, { status: 'succeeded' });
  assert.deepEqual(decline, { status: 'declined' });
  assert.equal(Object.isFrozen(success), true);
  assert.equal(Object.isFrozen(decline), true);
});

test('mock payment rejects non-boolean decline flags', async () => {
  for (const decline of [null, 1, 'true']) {
    await assert.rejects(
      charge({ decline }),
      (error) => error instanceof TypeError && error.message === 'decline must be a boolean.'
    );
  }
});
