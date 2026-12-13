import assert from 'node:assert/strict';
import test from 'node:test';
import {
  eventDateTimeForInput,
  eventDateToApiValue,
  formatEventDate
} from '../eventsFrontend-ui/js/eventDate.js';

test('event start times are sent with the Africa/Lagos offset while date-only stays supported', () => {
  assert.equal(eventDateToApiValue('2026-12-06'), '2026-12-06');
  assert.equal(eventDateToApiValue('2026-12-06', '14:30'), '2026-12-06T14:30:00+01:00');
});

test('event date-time values populate organizer inputs in Africa/Lagos time', () => {
  assert.deepEqual(
    eventDateTimeForInput('2026-12-06T13:30:00Z'),
    { date: '2026-12-06', time: '14:30' }
  );
  assert.deepEqual(
    eventDateTimeForInput('2026-12-06'),
    { date: '2026-12-06', time: '' }
  );
});

test('public event dates use a consistent 12-hour WAT format', () => {
  assert.equal(
    formatEventDate('2026-12-06T14:30:00+01:00'),
    '6 Dec 2026, 2:30 pm WAT'
  );
  assert.equal(
    formatEventDate('2026-12-06T13:30:00Z'),
    '6 Dec 2026, 2:30 pm WAT'
  );
  assert.equal(formatEventDate('2026-12-06'), '6 Dec 2026');
  assert.equal(
    formatEventDate('2026-12-06T14:30:00+01:00', {
      weekday: true,
      longMonth: true
    }),
    'Sunday, 6 December 2026, 2:30 pm WAT'
  );
});

test('invalid event date and time inputs are rejected', () => {
  assert.throws(() => eventDateToApiValue('2026-02-30'), /valid event date/);
  assert.throws(() => eventDateToApiValue('2026-12-06', '25:00'), /valid event start time/);
  assert.throws(() => eventDateTimeForInput('not-a-date'), /date or ISO date-time/);
});
