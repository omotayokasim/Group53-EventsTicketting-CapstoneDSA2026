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
  const booking = {
    id: row.id,
    reference: row.reference,
    userId: row.user_id,
    eventId: row.event_id,
    tierId: row.tier_id,
    quantity: row.quantity,
    priceCents: row.price_cents,
    totalCents: row.total_cents,
    status: row.status,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    refundCents: row.refund_cents,
    cancelReason: row.cancel_reason
  };
  if (Object.hasOwn(row, 'event_title')) {
  booking.eventTitle = row.event_title;
  booking.eventVenue = row.event_venue;
}
  if (row.checked_in_at) booking.checkedInAt = row.checked_in_at;
  return booking;
}

function mapOrganizerBooking(row) {
  return {
    reference: row.reference,
    attendeeName: row.attendee_name,
    attendeeEmail: row.attendee_email,
    tierName: row.tier_name,
    quantity: row.quantity,
    priceCents: row.price_cents,
    totalCents: row.total_cents,
    status: row.status,
    createdAt: row.created_at,
    checkedInAt: row.checked_in_at,
    refundCents: row.refund_cents
  };
}

function mapWaitlistEntry(row) {
  if (!row) return undefined;
  return {
    id: row.id,
    eventId: row.event_id,
    tierId: row.tier_id,
    userId: row.user_id,
    quantity: row.quantity,
    status: row.status,
    createdAt: row.created_at,
    offerExpiresAt: row.offer_expires_at,
    bookingReference: row.booking_reference
  };
}

function searchPageQuery(criteria, sortBy) {
  const eventConditions = ['e.published = 1'];
  const eventParams = [];
  const summaryConditions = [];
  const summaryParams = [];

  if (criteria.q?.trim()) {
    const escaped = criteria.q.trim().replace(/[\\%_]/g, (character) => `\\${character}`);
    const pattern = `%${escaped}%`;
    eventConditions.push("(lower(e.title) LIKE lower(?) ESCAPE '\\' OR lower(e.venue) LIKE lower(?) ESCAPE '\\')");
    eventParams.push(pattern, pattern);
  }
  if (criteria.city?.trim()) {
    eventConditions.push('lower(trim(e.city)) = lower(trim(?))');
    eventParams.push(criteria.city);
  }
  if (criteria.from !== undefined) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(criteria.from)) {
      eventConditions.push('substr(e.date, 1, 10) >= ?');
    } else {
      eventConditions.push('julianday(e.date) >= julianday(?)');
    }
    eventParams.push(criteria.from);
  }
  if (criteria.to !== undefined) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(criteria.to)) {
      eventConditions.push('substr(e.date, 1, 10) <= ?');
    } else {
      eventConditions.push('julianday(e.date) <= julianday(?)');
    }
    eventParams.push(criteria.to);
  }
  if (criteria.maxPriceCents !== undefined) {
    summaryConditions.push('cheapest_price_cents IS NOT NULL AND cheapest_price_cents <= ?');
    summaryParams.push(criteria.maxPriceCents);
  }
  if (criteria.onlyAvailable) {
    summaryConditions.push('seats_left > 0');
  }

  const orderBy = {
    date: 'julianday(date) ASC',
    price: 'CASE WHEN cheapest_price_cents IS NULL THEN 1 ELSE 0 END ASC, cheapest_price_cents ASC',
    availability: 'seats_left DESC'
  }[sortBy];
  if (!orderBy) throw new TypeError('An event sort order is required.');

  const cte = `
    WITH event_summaries AS (
      SELECT
        e.id,
        e.organizer_id,
        e.title,
        e.city,
        e.venue,
        e.date,
        e.status,
        e.published,
        MIN(t.price_cents) AS cheapest_price_cents,
        COALESCE(SUM(t.capacity - t.sold), 0) AS seats_left
      FROM events e
      LEFT JOIN ticket_tiers t ON t.event_id = e.id
      WHERE ${eventConditions.join(' AND ')}
      GROUP BY e.id
    ),
    filtered_events AS (
      SELECT * FROM event_summaries
      ${summaryConditions.length ? `WHERE ${summaryConditions.join(' AND ')}` : ''}
    )
  `;

  return {
    cte,
    params: [...eventParams, ...summaryParams],
    orderBy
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
    updateTier: database.prepare(`
      UPDATE ticket_tiers
      SET name = ?, price_cents = ?, capacity = ?
      WHERE id = ? AND event_id = ? AND sold <= ?
    `),
    getBookingByReference: database.prepare('SELECT * FROM bookings WHERE reference = ?'),
    listBookingsByUser: database.prepare(`
  SELECT
    b.*,
    e.title AS event_title,
    e.venue AS event_venue
  FROM bookings b
  JOIN events e ON e.id = b.event_id
  WHERE b.user_id = ?
  ORDER BY b.rowid DESC
`),
    listBookingsByEvent: database.prepare(`
      SELECT
        b.reference,
        u.name AS attendee_name,
        u.email AS attendee_email,
        t.name AS tier_name,
        b.quantity,
        b.price_cents,
        b.total_cents,
        b.status,
        b.created_at,
        b.checked_in_at,
        b.refund_cents
      FROM bookings b
      JOIN users u ON u.id = b.user_id
      JOIN ticket_tiers t ON t.id = b.tier_id AND t.event_id = b.event_id
      WHERE b.event_id = ?
      ORDER BY b.rowid DESC
    `),
    listExpiredPendingBookings: database.prepare(
      "SELECT * FROM bookings WHERE status = 'pending' AND expires_at IS NOT NULL AND expires_at <= ? ORDER BY expires_at"
    ),
    saveBooking: database.prepare(`
      INSERT INTO bookings (
        id, reference, user_id, event_id, tier_id, quantity, price_cents,
        total_cents, status, created_at, expires_at, refund_cents, cancel_reason,
        checked_in_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET
        reference = excluded.reference,
        user_id = excluded.user_id,
        event_id = excluded.event_id,
        tier_id = excluded.tier_id,
        quantity = excluded.quantity,
        price_cents = excluded.price_cents,
        total_cents = excluded.total_cents,
        status = excluded.status,
        created_at = excluded.created_at,
        expires_at = excluded.expires_at,
        refund_cents = excluded.refund_cents,
        cancel_reason = excluded.cancel_reason,
        checked_in_at = excluded.checked_in_at
    `),
    transitionBookingStatus: database.prepare(`
      UPDATE bookings
      SET status = ?, refund_cents = ?, cancel_reason = ?
      WHERE reference = ? AND status = ?
    `),
    checkInBooking: database.prepare(`
      UPDATE bookings
      SET status = 'checked_in', checked_in_at = ?
      WHERE reference = ? AND event_id = ? AND status = 'paid'
    `),
    decrementSeats: database.prepare(
      'UPDATE ticket_tiers SET sold = sold - ? WHERE id = ? AND sold >= ?'
    ),
    getWaitlistEntry: database.prepare('SELECT * FROM waitlist_entries WHERE id = ?'),
    getActiveWaitlistEntry: database.prepare(`
      SELECT * FROM waitlist_entries
      WHERE tier_id = ? AND user_id = ? AND status IN ('waiting', 'offered')
    `),
    getNextWaitingEntry: database.prepare(`
      SELECT * FROM waitlist_entries
      WHERE tier_id = ? AND status = 'waiting'
      ORDER BY created_at, rowid
      LIMIT 1
    `),
    listWaitlistOffersByUser: database.prepare(`
      SELECT * FROM waitlist_entries
      WHERE user_id = ? AND status = 'offered'
      ORDER BY offer_expires_at, created_at
    `),
    listExpiredWaitlistOffers: database.prepare(`
      SELECT * FROM waitlist_entries
      WHERE status = 'offered' AND offer_expires_at <= ?
      ORDER BY offer_expires_at
    `),
    createWaitlistEntry: database.prepare(`
      INSERT INTO waitlist_entries (
        id, event_id, tier_id, user_id, quantity, status, created_at,
        offer_expires_at, booking_reference
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    transitionWaitlistEntry: database.prepare(`
      UPDATE waitlist_entries
      SET status = ?, offer_expires_at = ?, booking_reference = ?
      WHERE id = ? AND status = ?
    `)
  };

  const raw = Object.freeze({
    getUserById(id) {
      return mapUser(statements.getUserById.get(id));
    },

    getUserByEmail(email) {
      return mapUser(statements.getUserByEmail.get(email));
    },

    createUser(user) {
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

    getEvent(id) {
      return mapEvent(statements.getEvent.get(id));
    },

    listEvents() {
      return statements.listEvents.all().map(mapEvent);
    },

    searchEventPage(criteria, sortBy, limit, offset) {
      const { cte, params, orderBy } = searchPageQuery(criteria, sortBy);
      database.exec('BEGIN');
      try {
        const total = database.prepare(`${cte} SELECT COUNT(*) AS total FROM filtered_events`)
          .get(...params).total;
        const events = database.prepare(`
          ${cte}
          SELECT id, organizer_id, title, city, venue, date, status, published
          FROM filtered_events
          ORDER BY ${orderBy}, title COLLATE BINARY ASC, id ASC
          LIMIT ? OFFSET ?
        `).all(...params, limit, offset).map(mapEvent);
        database.exec('COMMIT');
        return { events, total };
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      }
    },

    saveEvent(event) {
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

    getTier(id) {
      return mapTier(statements.getTier.get(id));
    },

    listTiersForEvent(eventId) {
      return statements.listTiersForEvent.all(eventId).map(mapTier);
    },

    reserveSeats(id, quantity) {
      return statements.reserveSeats.run(quantity, id, quantity).changes === 1;
    },

    decrementSeats(id, quantity) {
      return statements.decrementSeats.run(quantity, id, quantity).changes === 1;
    },

    saveTier(tier) {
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

    updateTier(tier) {
      const result = statements.updateTier.run(
        tier.name,
        tier.priceCents,
        tier.capacity,
        tier.id,
        tier.eventId,
        tier.capacity
      );
      if (result.changes !== 1) return undefined;
      return mapTier(statements.getTier.get(tier.id));
    },

    getBookingByReference(reference) {
      return mapBooking(statements.getBookingByReference.get(reference));
    },

    listBookingsByUser(userId) {
      return statements.listBookingsByUser.all(userId).map(mapBooking);
    },

    listBookingsByEvent(eventId) {
      return statements.listBookingsByEvent.all(eventId).map(mapOrganizerBooking);
    },

    listExpiredPendingBookings(now) {
      return statements.listExpiredPendingBookings.all(now).map(mapBooking);
    },

    saveBooking(booking) {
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
        booking.status,
        booking.createdAt ?? new Date().toISOString(),
        booking.expiresAt ?? null,
        booking.refundCents ?? 0,
        booking.cancelReason ?? null,
        booking.checkedInAt ?? null
      );
      return { ...booking };
    },

    transitionBookingStatus(reference, expectedStatus, status, {
      refundCents = 0,
      cancelReason = null
    } = {}) {
      return statements.transitionBookingStatus.run(
        status,
        refundCents,
        cancelReason,
        reference,
        expectedStatus
      ).changes === 1;
    },

    checkInBooking(reference, eventId, checkedInAt) {
      return statements.checkInBooking.run(
        checkedInAt,
        reference,
        eventId
      ).changes === 1;
    },

    getWaitlistEntry(id) {
      return mapWaitlistEntry(statements.getWaitlistEntry.get(id));
    },

    getActiveWaitlistEntry(tierId, userId) {
      return mapWaitlistEntry(statements.getActiveWaitlistEntry.get(tierId, userId));
    },

    getNextWaitingEntry(tierId) {
      return mapWaitlistEntry(statements.getNextWaitingEntry.get(tierId));
    },

    listWaitlistOffersByUser(userId) {
      return statements.listWaitlistOffersByUser.all(userId).map(mapWaitlistEntry);
    },

    listExpiredWaitlistOffers(now) {
      return statements.listExpiredWaitlistOffers.all(now).map(mapWaitlistEntry);
    },

    createWaitlistEntry(entry) {
      statements.ensureUser.run(entry.userId, entry.userId);
      statements.createWaitlistEntry.run(
        entry.id,
        entry.eventId,
        entry.tierId,
        entry.userId,
        entry.quantity,
        entry.status,
        entry.createdAt,
        entry.offerExpiresAt ?? null,
        entry.bookingReference ?? null
      );
      return { ...entry };
    },

    transitionWaitlistEntry(id, expectedStatus, status, {
      offerExpiresAt = null,
      bookingReference = null
    } = {}) {
      return statements.transitionWaitlistEntry.run(
        status,
        offerExpiresAt,
        bookingReference,
        id,
        expectedStatus
      ).changes === 1;
    }
  });

  let operationTail = Promise.resolve();
  function runExclusive(action) {
    const operation = operationTail.then(action);
    operationTail = operation.then(() => undefined, () => undefined);
    return operation;
  }

  const repository = Object.freeze({
    getUserById(id) {
      return runExclusive(() => raw.getUserById(id));
    },
    getUserByEmail(email) {
      return runExclusive(() => raw.getUserByEmail(email));
    },
    createUser(user) {
      return runExclusive(() => raw.createUser(user));
    },
    getEvent(id) {
      return runExclusive(() => raw.getEvent(id));
    },
    listEvents() {
      return runExclusive(() => raw.listEvents());
    },
    searchEventPage(criteria, sortBy, limit, offset) {
      return runExclusive(() => raw.searchEventPage(criteria, sortBy, limit, offset));
    },
    saveEvent(event) {
      return runExclusive(() => raw.saveEvent(event));
    },
    getTier(id) {
      return runExclusive(() => raw.getTier(id));
    },
    listTiersForEvent(eventId) {
      return runExclusive(() => raw.listTiersForEvent(eventId));
    },
    reserveSeats(id, quantity) {
      return runExclusive(() => raw.reserveSeats(id, quantity));
    },
    decrementSeats(id, quantity) {
      return runExclusive(() => raw.decrementSeats(id, quantity));
    },
    saveTier(tier) {
      return runExclusive(() => raw.saveTier(tier));
    },
    updateTier(tier) {
      return runExclusive(() => raw.updateTier(tier));
    },
    getBookingByReference(reference) {
      return runExclusive(() => raw.getBookingByReference(reference));
    },
    listBookingsByUser(userId) {
      return runExclusive(() => raw.listBookingsByUser(userId));
    },
    listBookingsByEvent(eventId) {
      return runExclusive(() => raw.listBookingsByEvent(eventId));
    },
    listExpiredPendingBookings(now) {
      return runExclusive(() => raw.listExpiredPendingBookings(now));
    },
    saveBooking(booking) {
      return runExclusive(() => raw.saveBooking(booking));
    },
    transitionBookingStatus(reference, expectedStatus, status, options) {
      return runExclusive(() => raw.transitionBookingStatus(reference, expectedStatus, status, options));
    },
    checkInBooking(reference, eventId, checkedInAt) {
      return runExclusive(() => raw.checkInBooking(reference, eventId, checkedInAt));
    },
    getWaitlistEntry(id) {
      return runExclusive(() => raw.getWaitlistEntry(id));
    },
    getActiveWaitlistEntry(tierId, userId) {
      return runExclusive(() => raw.getActiveWaitlistEntry(tierId, userId));
    },
    getNextWaitingEntry(tierId) {
      return runExclusive(() => raw.getNextWaitingEntry(tierId));
    },
    listWaitlistOffersByUser(userId) {
      return runExclusive(() => raw.listWaitlistOffersByUser(userId));
    },
    listExpiredWaitlistOffers(now) {
      return runExclusive(() => raw.listExpiredWaitlistOffers(now));
    },
    createWaitlistEntry(entry) {
      return runExclusive(() => raw.createWaitlistEntry(entry));
    },
    transitionWaitlistEntry(id, expectedStatus, status, options) {
      return runExclusive(() => raw.transitionWaitlistEntry(id, expectedStatus, status, options));
    },
    withTransaction(callback) {
      if (typeof callback !== 'function') {
        return Promise.reject(new TypeError('A transaction callback is required.'));
      }
      return runExclusive(async () => {
        database.exec('BEGIN IMMEDIATE');
        try {
          const result = await callback(raw);
          database.exec('COMMIT');
          return result;
        } catch (error) {
          database.exec('ROLLBACK');
          throw error;
        }
      });
    },
    close() {
      return runExclusive(() => database.close());
    }
  });

  return repository;
}
