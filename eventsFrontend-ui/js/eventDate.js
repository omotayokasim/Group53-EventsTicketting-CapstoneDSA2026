const EVENT_TIME_ZONE = 'Africa/Lagos';
const EVENT_TIME_OFFSET = '+01:00';
const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})?$/;

function isValidDateOnly(value) {
  if (!DATE_ONLY_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function parseEventDate(value) {
  if (typeof value !== 'string') {
    throw new TypeError('Event date must be a date or ISO date-time string.');
  }
  if (isValidDateOnly(value)) return new Date(`${value}T00:00:00${EVENT_TIME_OFFSET}`);
  if (!DATE_TIME_PATTERN.test(value)) {
    throw new TypeError('Event date must be a date or ISO date-time string.');
  }

  const hasOffset = /(?:Z|[+-]\d{2}:\d{2})$/i.test(value);
  return new Date(hasOffset ? value : `${value}${EVENT_TIME_OFFSET}`);
}

export function eventDateTimeForInput(value) {
  if (isValidDateOnly(value)) return { date: value, time: '' };

  const date = parseEventDate(value);
  if (!Number.isFinite(date.getTime())) {
    throw new TypeError('Event date must be a valid date or ISO date-time.');
  }

  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: EVENT_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(date).map(({ type, value: part }) => [type, part]));

  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`
  };
}

export function eventDateToApiValue(date, time = '') {
  if (!isValidDateOnly(date)) {
    throw new Error('Choose a valid event date.');
  }
  if (time === '') return date;
  if (typeof time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    throw new Error('Enter a valid event start time.');
  }

  const value = `${date}T${time}:00${EVENT_TIME_OFFSET}`;
  if (!Number.isFinite(Date.parse(value))) {
    throw new Error('Enter a valid event date and start time.');
  }
  return value;
}

export function formatEventDate(value, { weekday = false, longMonth = false } = {}) {
  const hasTime = typeof value === 'string' && value.includes('T');
  const date = parseEventDate(value);

  if (!Number.isFinite(date.getTime())) {
    throw new TypeError('Event date must be a valid date or ISO date-time.');
  }

  const dateParts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: EVENT_TIME_ZONE,
      ...(weekday ? { weekday: 'long' } : {}),
      day: 'numeric',
      month: longMonth ? 'long' : 'short',
      year: 'numeric'
    })
      .formatToParts(date)
      .map(({ type, value: part }) => [type, part])
  );

  const dateLabel = [
    ...(weekday ? [`${dateParts.weekday},`] : []),
    dateParts.day,
    dateParts.month,
    dateParts.year
  ].join(' ');

  if (!hasTime) return dateLabel;

  const timeParts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: EVENT_TIME_ZONE,
      hour: 'numeric',
      minute: '2-digit',
      hourCycle: 'h12'
    })
      .formatToParts(date)
      .map(({ type, value: part }) => [type, part])
  );

  return `${dateLabel}, ${timeParts.hour}:${timeParts.minute} ${timeParts.dayPeriod.toLowerCase()} WAT`;
}

