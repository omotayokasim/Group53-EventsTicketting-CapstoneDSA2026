import { systemClock } from './clock.js';

export function createRateLimiter({
  limit = 10,
  windowMs = 60_000,
  maxEntries = 10_000,
  clock = systemClock
} = {}) {
  if (!Number.isSafeInteger(limit) || limit < 1 ||
      !Number.isSafeInteger(windowMs) || windowMs < 1 ||
      !Number.isSafeInteger(maxEntries) || maxEntries < 1 ||
      !clock || typeof clock.now !== 'function') {
    throw new TypeError('Rate limiter settings must be positive whole numbers and a clock.');
  }

  const buckets = new Map();

  return Object.freeze({
    consume(key) {
      if (typeof key !== 'string' || key.length === 0) {
        throw new TypeError('A rate-limit key is required.');
      }

      const now = clock.now().getTime();
      let bucket = buckets.get(key);
      if (!bucket || now >= bucket.resetAt) {
        if (buckets.size >= maxEntries) {
          for (const [candidate, entry] of buckets) {
            if (now >= entry.resetAt) buckets.delete(candidate);
          }
          if (buckets.size >= maxEntries) {
            buckets.delete(buckets.keys().next().value);
          }
        }
        bucket = { count: 0, resetAt: now + windowMs };
        buckets.set(key, bucket);
      }

      if (bucket.count >= limit) {
        return Object.freeze({
          allowed: false,
          retryAfterMs: Math.max(0, bucket.resetAt - now)
        });
      }

      bucket.count += 1;
      return Object.freeze({ allowed: true, retryAfterMs: 0 });
    }
  });
}
