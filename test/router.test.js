import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Router } from '../src/http/router.js';

test('router matches method and exact static paths', () => {
  const router = new Router();
  const handler = () => {};
  router.get('/health', handler);
  router.post('/health', handler);

  assert.equal(router.match('GET', '/health').handler, handler);
  assert.equal(router.match('POST', '/health').handler, handler);
  assert.equal(router.match('DELETE', '/health'), undefined);
  assert.equal(router.match('GET', '/health/extra'), undefined);
});

test('router matches named parameters and isolates param values', () => {
  const router = new Router();
  const handler = () => {};
  router.get('/api/events/:eventId/tickets/:tierId', handler);

  const match = router.match('GET', '/api/events/e-123/tickets/t-456');
  assert.equal(match.handler, handler);
  assert.deepEqual(match.params, { eventId: 'e-123', tierId: 't-456' });
  assert.equal(router.match('GET', '/api/events/e-123/tickets'), undefined);
});

test('router supports encoded parameter values', () => {
  const router = new Router();
  router.get('/api/users/:userId', () => {});

  assert.deepEqual(
    router.match('GET', '/api/users/user%20one').params,
    { userId: 'user one' }
  );
});

test('router rejects invalid route definitions', () => {
  const router = new Router();

  assert.throws(() => router.add('GET', 'api/items', () => {}), /absolute path/);
  assert.throws(() => router.get('/api/:', () => {}), /parameter name/);
  assert.throws(() => router.get('/api/items', null), /function/);
});

test('router converts malformed encoded parameters to a domain bad-path error', () => {
  const router = new Router();
  router.get('/api/users/:userId', () => {});

  assert.throws(
    () => router.match('GET', '/api/users/%'),
    (error) => error.code === 'BAD_PATH'
  );
});
