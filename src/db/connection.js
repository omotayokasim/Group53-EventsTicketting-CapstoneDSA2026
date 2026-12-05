import { mkdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_DATABASE_PATH = fileURLToPath(new URL('../../data/ticketing.db', import.meta.url));
const SCHEMA_PATH = fileURLToPath(new URL('./schema.sql', import.meta.url));

export function createDatabase(databasePath = process.env.DATABASE_PATH ?? DEFAULT_DATABASE_PATH) {
  const resolvedPath = databasePath === ':memory:' ? databasePath : path.resolve(databasePath);
  if (resolvedPath !== ':memory:') {
    mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }

  const database = new DatabaseSync(resolvedPath);
  database.exec('PRAGMA foreign_keys = ON');
  database.exec('PRAGMA busy_timeout = 5000');
  database.exec(readFileSync(SCHEMA_PATH, 'utf8'));
  const userColumns = new Set(database.prepare('PRAGMA table_info(users)').all().map((column) => column.name));
  if (!userColumns.has('email')) database.exec('ALTER TABLE users ADD COLUMN email TEXT');
  if (!userColumns.has('password_hash')) database.exec('ALTER TABLE users ADD COLUMN password_hash TEXT');
  if (!userColumns.has('role')) {
    database.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'attendee' CHECK (role IN ('attendee', 'organizer', 'staff'))");
  }
  database.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users(email) WHERE email IS NOT NULL');

  const bookingColumns = new Set(database.prepare('PRAGMA table_info(bookings)').all().map((column) => column.name));
  if (!bookingColumns.has('created_at')) {
    database.exec("ALTER TABLE bookings ADD COLUMN created_at TEXT NOT NULL DEFAULT '1970-01-01T00:00:00.000Z'");
  }
  if (!bookingColumns.has('expires_at')) database.exec('ALTER TABLE bookings ADD COLUMN expires_at TEXT');
  if (!bookingColumns.has('refund_cents')) {
    database.exec('ALTER TABLE bookings ADD COLUMN refund_cents INTEGER NOT NULL DEFAULT 0 CHECK (refund_cents >= 0)');
  }
  if (!bookingColumns.has('cancel_reason')) {
    database.exec("ALTER TABLE bookings ADD COLUMN cancel_reason TEXT CHECK (cancel_reason IN ('attendee', 'expired') OR cancel_reason IS NULL)");
  }
  if (!bookingColumns.has('checked_in_at')) database.exec('ALTER TABLE bookings ADD COLUMN checked_in_at TEXT');
  database.exec(`
    UPDATE bookings
    SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
        expires_at = CASE
          WHEN status = 'pending' THEN strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+10 minutes')
          ELSE expires_at
        END
    WHERE created_at = '1970-01-01T00:00:00.000Z'
  `);
  return database;
}
