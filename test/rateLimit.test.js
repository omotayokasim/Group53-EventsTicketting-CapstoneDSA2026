import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createClock } from '../src/lib/clock.js';
import { createRateLimiter } from '../src/lib/rateLimit.js';

test('rate limiter rejects attempts after the limit and resets at the window boundary', () => {
  let now = new Date('2027-01-01T00:00:00.000Z');
  const limiter = createRateLimiter({
    limit: 2,
    windowMs: 1_000,
    clock: createClock(() => now)
  });

  assert.equal(limiter.consume('127.0.0.1').allowed, true);
  assert.equal(limiter.consume('127.0.0.1').allowed, true);
  const blocked = limiter.consume('127.0.0.1');
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterMs, 1_000);

  now = new Date(now.getTime() + 1_000);
  assert.equal(limiter.consume('127.0.0.1').allowed, true);
});
