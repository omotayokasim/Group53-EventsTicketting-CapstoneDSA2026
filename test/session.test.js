import assert from 'node:assert/strict';
import { test } from 'node:test';
import { safeReturnTo } from '../eventsFrontend-ui/js/session.js';

test('safeReturnTo accepts only same-origin local paths other than the login page', () => {
  const origin = 'https://ticketly.example';
  assert.equal(
    safeReturnTo('/event.html?id=event-1#tickets', origin),
    '/event.html?id=event-1#tickets'
  );
  for (const value of [
    'https://other.example/event.html',
    '//other.example/event.html',
    '/\\other.example/event.html',
    '/organizer.html',
    '/login.html',
    'event.html'
  ]) {
    assert.equal(safeReturnTo(value, origin), null);
  }
});

test('an expired bearer session is cleared and emits a centralized event', async () => {
  const originals = {
    localStorage: globalThis.localStorage,
    window: globalThis.window,
    fetch: globalThis.fetch,
    CustomEvent: globalThis.CustomEvent
  };
  const values = new Map([
    ['ticketly.token', 'expired-token'],
    ['ticketly.user', JSON.stringify({ id: 'attendee-1', role: 'attendee' })]
  ]);
  const emitted = [];
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key)
  };
  globalThis.window = {
    dispatchEvent: (event) => {
      emitted.push(event.type);
      return true;
    }
  };
  globalThis.CustomEvent = class {
    constructor(type) {
      this.type = type;
    }
  };
  globalThis.fetch = async () => new Response(JSON.stringify({
    error: { code: 'UNAUTHENTICATED', message: 'Session expired.' }
  }), {
    status: 401,
    headers: { 'content-type': 'application/json' }
  });

  try {
    const { getCurrentUser } = await import('../eventsFrontend-ui/js/api.js?session-test');
    await assert.rejects(getCurrentUser(), /Session expired/);
    assert.equal(values.has('ticketly.token'), false);
    assert.equal(values.has('ticketly.user'), false);
    assert.deepEqual(emitted, ['ticketly:session-expired']);
  } finally {
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  }
});
