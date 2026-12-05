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
    repository.close();

    repository = createSqliteRepository(createDatabase(databasePath));
    assert.deepEqual(await repository.getEvent(event.id), event);
    assert.deepEqual(await repository.getTier(tier.id), tier);
  } finally {
    repository.close();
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
    repository.close();
    rmSync(directory, { recursive: true, force: true });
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
