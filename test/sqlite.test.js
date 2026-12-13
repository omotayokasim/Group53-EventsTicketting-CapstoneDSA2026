import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { createDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { signToken } from '../src/lib/token.js';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const TEST_TOKEN_SECRET = 'test-secret-with-at-least-thirty-two-characters';
const TEST_TICKET_TOKEN_SECRET = 'different-test-ticket-secret-with-32-characters';

async function getFreePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  await new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
  return port;
}

function startServer(databasePath, port) {
  return spawn(process.execPath, ['src/server.js'], {
    cwd: projectRoot,
    env: {
      ...process.env,
      AUTH_TOKEN_SECRET: TEST_TOKEN_SECRET,
      TICKET_TOKEN_SECRET: TEST_TICKET_TOKEN_SECRET,
      DATABASE_PATH: databasePath,
      PORT: String(port)
    },
    stdio: 'ignore'
  });
}

async function waitForServer(server, baseUrl) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (server.exitCode !== null) {
      throw new Error(`Server exited before becoming ready with code ${server.exitCode}.`);
    }
    try {
      const response = await fetch(`${baseUrl}/health`);
      if (response.ok) return;
    } catch {
      // The server may not be listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('Server did not become ready in time.');
}

async function stopServer(server) {
  if (server.exitCode !== null) return;
  await new Promise((resolve) => {
    server.once('exit', resolve);
    server.kill();
  });
}

test('SQLite repository data survives closing and reopening the database', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'ticketing-persistence-test-'));
  const databasePath = path.join(directory, 'ticketing.db');
  let repository = createSqliteRepository(createDatabase(databasePath));

  try {
    const event = {
      id: 'persistent-event',
      organizerId: 'persistent-organizer',
      title: 'Persistent Event',
      city: 'Lagos',
      venue: 'Civic Centre',
      date: '2027-06-15',
      status: 'published',
      published: true
    };
    const tier = {
      id: 'persistent-tier',
      eventId: event.id,
      name: 'General',
      priceCents: 1250,
      capacity: 10,
      sold: 0
    };

    await repository.saveEvent(event);
    await repository.saveTier(tier);
    await repository.close();

    repository = createSqliteRepository(createDatabase(databasePath));
    assert.deepEqual(await repository.getEvent(event.id), event);
    assert.deepEqual(await repository.getTier(tier.id), tier);
  } finally {
    await repository.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('SQLite organizer reads are event-scoped and tier edits preserve reserved seats', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'ticketing-organizer-test-'));
  const repository = createSqliteRepository(createDatabase(path.join(directory, 'ticketing.db')));
  const event = {
    id: 'organizer-event',
    organizerId: 'organizer-1',
    title: 'Organizer Event',
    city: 'Lagos',
    venue: 'Civic Centre',
    date: '2027-06-15',
    status: 'published',
    published: true
  };
  const tier = {
    id: 'organizer-tier',
    eventId: event.id,
    name: 'General',
    priceCents: 500,
    capacity: 4,
    sold: 0
  };

  try {
    await repository.saveEvent(event);
    await repository.saveTier(tier);
    await repository.createUser({
      id: 'organizer-attendee',
      name: 'A User',
      email: 'a-user@example.test',
      passwordHash: 'not-used-by-this-test',
      role: 'attendee'
    });
    assert.equal(await repository.reserveSeats(tier.id, 2), true);

    const updatedTier = await repository.updateTier({
      ...tier,
      name: 'Standard',
      priceCents: 750,
      capacity: 5
    });
    assert.equal(updatedTier.name, 'Standard');
    assert.equal(updatedTier.priceCents, 750);
    assert.equal(updatedTier.capacity, 5);
    assert.equal(updatedTier.sold, 2);
    assert.equal(await repository.updateTier({ ...updatedTier, capacity: 1 }), undefined);
    assert.equal((await repository.getTier(tier.id)).capacity, 5);

    await repository.saveBooking({
      id: 'organizer-booking',
      reference: 'ORG-BOOKING',
      userId: 'organizer-attendee',
      eventId: event.id,
      tierId: tier.id,
      quantity: 2,
      priceCents: 500,
      totalCents: 1000,
      status: 'pending',
      createdAt: '2026-12-01T10:00:00.000Z',
      expiresAt: null,
      refundCents: 0,
      cancelReason: null
    });
    const attendeeBookings = await repository.listBookingsByUser('organizer-attendee');
    assert.equal(attendeeBookings.length, 1);
    assert.equal(attendeeBookings[0].eventTitle, event.title);
    assert.equal(attendeeBookings[0].eventVenue, event.venue);
    const bookings = await repository.listBookingsByEvent(event.id);
    assert.equal(bookings.length, 1);
    assert.equal(bookings[0].attendeeName, 'A User');
    assert.equal(bookings[0].attendeeEmail, 'a-user@example.test');
    assert.equal(bookings[0].tierName, 'Standard');
    assert.equal(bookings[0].totalCents, 1000);
    assert.equal('userId' in bookings[0], false);
    assert.deepEqual(await repository.listBookingsByEvent('different-event'), []);
  } finally {
    await repository.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('Build 7 migrates a Build 5 users table without losing old rows', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'ticketing-user-migration-test-'));
  const databasePath = path.join(directory, 'ticketing.db');
  const legacyDatabase = new DatabaseSync(databasePath);
  legacyDatabase.exec(`
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL CHECK (length(trim(name)) > 0)
    );
    INSERT INTO users (id, name) VALUES ('legacy-user', 'Legacy User');
  `);
  legacyDatabase.close();

  const repository = createSqliteRepository(createDatabase(databasePath));
  try {
    const newUser = {
      id: 'new-user',
      email: 'new@example.test',
      name: 'new@example.test',
      passwordHash: 'scrypt-hash',
      role: 'attendee'
    };
    await repository.createUser(newUser);
    assert.equal((await repository.getUserById('legacy-user')).role, 'attendee');
    assert.equal((await repository.getUserByEmail(newUser.email)).id, newUser.id);
  } finally {
    await repository.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('Build 8 adds expiry and refund fields to existing bookings without losing rows', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'ticketing-booking-migration-test-'));
  const databasePath = path.join(directory, 'ticketing.db');
  const legacyDatabase = new DatabaseSync(databasePath);
  legacyDatabase.exec(`
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL
    );
    CREATE TABLE events (
      id TEXT PRIMARY KEY,
      organizer_id TEXT NOT NULL,
      title TEXT NOT NULL,
      city TEXT NOT NULL,
      venue TEXT NOT NULL,
      date TEXT NOT NULL,
      status TEXT NOT NULL,
      published INTEGER NOT NULL
    );
    CREATE TABLE ticket_tiers (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL,
      name TEXT NOT NULL,
      price_cents INTEGER NOT NULL,
      capacity INTEGER NOT NULL,
      sold INTEGER NOT NULL DEFAULT 0,
      UNIQUE (id, event_id)
    );
    CREATE TABLE bookings (
      id TEXT PRIMARY KEY,
      reference TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL,
      event_id TEXT NOT NULL,
      tier_id TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      price_cents INTEGER NOT NULL,
      total_cents INTEGER NOT NULL,
      status TEXT NOT NULL
    );
    INSERT INTO users (id, name) VALUES ('legacy-user', 'Legacy User');
    INSERT INTO events (id, organizer_id, title, city, venue, date, status, published)
      VALUES ('legacy-event', 'legacy-organizer', 'Legacy Event', 'Lagos', 'Hall',
        '2027-06-15', 'published', 1);
    INSERT INTO ticket_tiers (id, event_id, name, price_cents, capacity, sold)
      VALUES ('legacy-tier', 'legacy-event', 'General', 500, 2, 1);
    INSERT INTO bookings (
      id, reference, user_id, event_id, tier_id, quantity, price_cents, total_cents, status
    ) VALUES (
      'legacy-booking', 'LEGACY-REF', 'legacy-user', 'legacy-event', 'legacy-tier', 1, 500, 500, 'pending'
    );
  `);
  legacyDatabase.close();

  const migratedDatabase = createDatabase(databasePath);
  try {
    const booking = migratedDatabase.prepare(
      'SELECT * FROM bookings WHERE reference = ?'
    ).get('LEGACY-REF');
    assert.equal(booking.id, 'legacy-booking');
    assert.equal(booking.status, 'pending');
    assert.notEqual(booking.created_at, '1970-01-01T00:00:00.000Z');
    assert.ok(booking.expires_at);
    assert.equal(booking.refund_cents, 0);
    assert.equal(booking.cancel_reason, null);
    assert.equal(booking.checked_in_at, null);
    assert.ok(migratedDatabase.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'waitlist_entries'"
    ).get());
  } finally {
    migratedDatabase.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('SQLite check-in is a single conditional update that admits only one concurrent scan', async () => {
  const repository = createSqliteRepository(createDatabase(':memory:'));
  try {
    await repository.saveEvent({
      id: 'checkin-sqlite-event',
      organizerId: 'checkin-organizer',
      title: 'SQLite Check-in',
      city: 'Lagos',
      venue: 'Hall',
      date: '2027-06-15',
      status: 'published',
      published: true
    });
    await repository.saveTier({
      id: 'checkin-sqlite-tier',
      eventId: 'checkin-sqlite-event',
      name: 'General',
      priceCents: 500,
      capacity: 2,
      sold: 1
    });
    await repository.saveBooking({
      id: 'checkin-sqlite-booking',
      reference: 'CHECKIN-SQLITE-REF',
      userId: 'checkin-attendee',
      eventId: 'checkin-sqlite-event',
      tierId: 'checkin-sqlite-tier',
      quantity: 1,
      priceCents: 500,
      totalCents: 500,
      status: 'paid',
      checkedInAt: null
    });

    const results = await Promise.all([
      repository.checkInBooking(
        'CHECKIN-SQLITE-REF',
        'checkin-sqlite-event',
        '2027-06-15T12:00:00.000Z'
      ),
      repository.checkInBooking(
        'CHECKIN-SQLITE-REF',
        'checkin-sqlite-event',
        '2027-06-15T12:00:01.000Z'
      )
    ]);

    assert.equal(results.filter(Boolean).length, 1);
    const booking = await repository.getBookingByReference('CHECKIN-SQLITE-REF');
    assert.equal(booking.status, 'checked_in');
    assert.ok(booking.checkedInAt);
  } finally {
    await repository.close();
  }
});

test('seed script can run twice without duplicating seed data', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'ticketing-seed-test-'));
  const databasePath = path.join(directory, 'ticketing.db');

  try {
    for (let run = 0; run < 2; run += 1) {
      const result = spawnSync(process.execPath, ['scripts/seed.js'], {
        cwd: projectRoot,
        env: { ...process.env, DATABASE_PATH: databasePath },
        encoding: 'utf8'
      });
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /Seed event and ticket tier are ready\./);
    }

    const database = createDatabase(databasePath);
    try {
      assert.equal(database.prepare('SELECT count(*) AS count FROM events').get().count, 1);
      assert.equal(database.prepare('SELECT count(*) AS count FROM ticket_tiers').get().count, 1);
    } finally {
      database.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('server data survives restarting the actual HTTP server process', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'ticketing-server-restart-test-'));
  const databasePath = path.join(directory, 'ticketing.db');
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  let server = startServer(databasePath, port);

  try {
    await waitForServer(server, baseUrl);
    const createdResponse = await fetch(`${baseUrl}/api/events`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${signToken({
          id: 'restart-organizer',
          email: 'restart-organizer@example.test',
          role: 'organizer'
        }, { secret: TEST_TOKEN_SECRET })}`
      },
      body: JSON.stringify({
        title: 'Restarted Event',
        city: 'Lagos',
        venue: 'Civic Centre',
        date: '2027-06-15'
      })
    });
    assert.equal(createdResponse.status, 201);
    const event = await createdResponse.json();

    const tierResponse = await fetch(`${baseUrl}/api/events/${event.id}/tiers`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${signToken({
          id: 'restart-organizer',
          email: 'restart-organizer@example.test',
          role: 'organizer'
        }, { secret: TEST_TOKEN_SECRET })}`
      },
      body: JSON.stringify({ name: 'General', priceCents: 1250, capacity: 10 })
    });
    assert.equal(tierResponse.status, 201);
    const publishResponse = await fetch(`${baseUrl}/api/events/${event.id}/publish`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${signToken({
          id: 'restart-organizer',
          email: 'restart-organizer@example.test',
          role: 'organizer'
        }, { secret: TEST_TOKEN_SECRET })}`
      }
    });
    assert.equal(publishResponse.status, 200);

    await stopServer(server);
    server = startServer(databasePath, port);
    await waitForServer(server, baseUrl);

    const eventsResponse = await fetch(`${baseUrl}/api/events?q=Restarted`);
    assert.equal(eventsResponse.status, 200);
    const events = await eventsResponse.json();
    assert.equal(events.length, 1);
    assert.equal(events[0].id, event.id);
  } finally {
    await stopServer(server);
    rmSync(directory, { recursive: true, force: true });
  }
});
