import { createDatabase } from '../db/connection.js';
import { DomainError } from '../domain/errors.js';

function mapUser(row) {
  if (!row) return undefined;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    passwordHash: row.password_hash,
    role: row.role
  };
}

function mapEvent(row) {
  if (!row) return undefined;
  return {
    id: row.id,
    organizerId: row.organizer_id,
    title: row.title,
    city: row.city,
    venue: row.venue,
    date: row.date,
    status: row.status,
    published: row.published === 1
  };
}

function mapTier(row) {
  if (!row) return undefined;
  return {
    id: row.id,
    eventId: row.event_id,
    name: row.name,
    priceCents: row.price_cents,
    capacity: row.capacity,
    sold: row.sold
  };
}

function mapBooking(row) {
  if (!row) return undefined;
  return {
    id: row.id,
    reference: row.reference,
    userId: row.user_id,
    eventId: row.event_id,
    tierId: row.tier_id,
    quantity: row.quantity,
    priceCents: row.price_cents,
    totalCents: row.total_cents,
    status: row.status
  };
}

export function createSqliteRepository(database = createDatabase()) {
  const statements = {
    getUserById: database.prepare('SELECT * FROM users WHERE id = ?'),
    getUserByEmail: database.prepare('SELECT * FROM users WHERE email = ?'),
    createUser: database.prepare(`
      INSERT INTO users (id, name, email, password_hash, role)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT DO NOTHING
    `),
    ensureUser: database.prepare(`
      INSERT INTO users (id, name) VALUES (?, ?)
      ON CONFLICT (id) DO NOTHING
    `),
    getEvent: database.prepare('SELECT * FROM events WHERE id = ?'),
    listEvents: database.prepare('SELECT * FROM events'),
    saveEvent: database.prepare(`
      INSERT INTO events (id, organizer_id, title, city, venue, date, status, published)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET
        organizer_id = excluded.organizer_id,
        title = excluded.title,
        city = excluded.city,
        venue = excluded.venue,
        date = excluded.date,
        status = excluded.status,
        published = excluded.published
    `),
    getTier: database.prepare('SELECT * FROM ticket_tiers WHERE id = ?'),
    listTiersForEvent: database.prepare('SELECT * FROM ticket_tiers WHERE event_id = ?'),
    reserveSeats: database.prepare(
      'UPDATE ticket_tiers SET sold = sold + ? WHERE id = ? AND sold + ? <= capacity'
    ),
    saveTier: database.prepare(`
      INSERT INTO ticket_tiers (id, event_id, name, price_cents, capacity, sold)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET
        event_id = excluded.event_id,
        name = excluded.name,
        price_cents = excluded.price_cents,
        capacity = excluded.capacity,
        sold = excluded.sold
    `),
    getBookingByReference: database.prepare('SELECT * FROM bookings WHERE reference = ?'),
    listBookingsByUser: database.prepare('SELECT * FROM bookings WHERE user_id = ? ORDER BY rowid DESC'),
    saveBooking: database.prepare(`
      INSERT INTO bookings (id, reference, user_id, event_id, tier_id, quantity, price_cents, total_cents, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET
        reference = excluded.reference,
        user_id = excluded.user_id,
        event_id = excluded.event_id,
        tier_id = excluded.tier_id,
        quantity = excluded.quantity,
        price_cents = excluded.price_cents,
        total_cents = excluded.total_cents,
        status = excluded.status
    `)
  };

  return Object.freeze({
    async getUserById(id) {
      return mapUser(statements.getUserById.get(id));
    },

    async getUserByEmail(email) {
      return mapUser(statements.getUserByEmail.get(email));
    },

    async createUser(user) {
      const result = statements.createUser.run(
        user.id,
        user.name,
        user.email,
        user.passwordHash,
        user.role
      );
      if (result.changes !== 1) {
        throw new DomainError('An account with this email already exists.', 'EMAIL_TAKEN');
      }
      return { ...user };
    },

    async getEvent(id) {
      return mapEvent(statements.getEvent.get(id));
    },

    async listEvents() {
      return statements.listEvents.all().map(mapEvent);
    },

    async saveEvent(event) {
      statements.ensureUser.run(event.organizerId, event.organizerId);
      statements.saveEvent.run(
        event.id,
        event.organizerId,
        event.title,
        event.city,
        event.venue,
        event.date,
        event.status,
        event.published ? 1 : 0
      );
      return { ...event };
    },

    async getTier(id) {
      return mapTier(statements.getTier.get(id));
    },

    async listTiersForEvent(eventId) {
      return statements.listTiersForEvent.all(eventId).map(mapTier);
    },

    async reserveSeats(id, quantity) {
      return statements.reserveSeats.run(quantity, id, quantity).changes === 1;
    },

    async saveTier(tier) {
      statements.saveTier.run(
        tier.id,
        tier.eventId,
        tier.name,
        tier.priceCents,
        tier.capacity,
        tier.sold
      );
      return { ...tier };
    },

    async getBookingByReference(reference) {
      return mapBooking(statements.getBookingByReference.get(reference));
    },

    async listBookingsByUser(userId) {
      return statements.listBookingsByUser.all(userId).map(mapBooking);
    },

    async saveBooking(booking) {
      statements.ensureUser.run(booking.userId, booking.userId);
      statements.saveBooking.run(
        booking.id,
        booking.reference,
        booking.userId,
        booking.eventId,
        booking.tierId,
        booking.quantity,
        booking.priceCents,
        booking.totalCents,
        booking.status
      );
      return { ...booking };
    },

    close() {
      database.close();
    }
  });
}
