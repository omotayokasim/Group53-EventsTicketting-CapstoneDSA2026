import { searchEvents } from '../domain/eventSearch.js';

export function createMemoryRepository() {
  const users = new Map();
  const usersByEmail = new Map();
  const events = new Map();
  const tiers = new Map();
  const bookings = new Map();
  const bookingsByReference = new Map();
  const waitlistEntries = new Map();

  const raw = Object.freeze({
    getUserById(id) {
      const user = users.get(id);
      return user ? { ...user } : undefined;
    },

    getUserByEmail(email) {
      const userId = usersByEmail.get(email);
      const user = users.get(userId);
      return user ? { ...user } : undefined;
    },

    createUser(user) {
      if (usersByEmail.has(user.email)) {
        const error = new Error('An account with this email already exists.');
        error.code = 'EMAIL_TAKEN';
        throw error;
      }
      users.set(user.id, { ...user });
      usersByEmail.set(user.email, user.id);
      return { ...user };
    },

    getEvent(id) {
      const event = events.get(id);
      return event ? { ...event } : undefined;
    },

    listEvents() {
      return Array.from(events.values(), (event) => ({ ...event }));
    },

    searchEventPage(criteria, sortBy, limit, offset) {
      const summaries = Array.from(events.values())
        .filter((event) => event.published)
        .map((event) => ({
          ...event,
          tiers: Array.from(tiers.values())
            .filter((tier) => tier.eventId === event.id)
            .map((tier) => ({ ...tier, seatsLeft: tier.capacity - tier.sold }))
        }));
      const matched = searchEvents(summaries, criteria, sortBy);
      return {
        events: matched
          .slice(offset, offset + limit)
          .map(({ tiers: _tiers, ...event }) => event),
        total: matched.length
      };
    },

    saveEvent(event) {
      events.set(event.id, { ...event });
      return { ...event };
    },

    getTier(id) {
      const tier = tiers.get(id);
      return tier ? { ...tier } : undefined;
    },

    listTiersForEvent(eventId) {
      return Array.from(tiers.values())
        .filter((tier) => tier.eventId === eventId)
        .map((tier) => ({ ...tier }));
    },

    saveTier(tier) {
      tiers.set(tier.id, { ...tier });
      return { ...tier };
    },

    updateTier(tier) {
      const current = tiers.get(tier.id);
      if (!current || current.eventId !== tier.eventId || current.sold > tier.capacity) {
        return undefined;
      }
      const updated = { ...tier, sold: current.sold };
      tiers.set(tier.id, updated);
      return { ...updated };
    },

    reserveSeats(id, quantity) {
      const tier = tiers.get(id);
      if (!tier || tier.capacity - tier.sold < quantity) {
        return false;
      }
      tier.sold += quantity;
      return true;
    },

    decrementSeats(id, quantity) {
      const tier = tiers.get(id);
      if (!tier || tier.sold < quantity) {
        return false;
      }
      tier.sold -= quantity;
      return true;
    },

    getBookingByReference(reference) {
      const booking = bookingsByReference.get(reference);
      return booking ? { ...booking } : undefined;
    },

    listBookingsByUser(userId) {
  return Array.from(bookings.values())
    .filter((booking) => booking.userId === userId)
    .map((booking) => {
      const event = events.get(booking.eventId);
      return {
        ...booking,
        eventTitle: event.title,
        eventVenue: event.venue
      };
    });
},

    listBookingsByEvent(eventId) {
      return Array.from(bookings.values())
        .filter((booking) => booking.eventId === eventId)
        .reverse()
        .map((booking) => {
          const attendee = users.get(booking.userId);
          const tier = tiers.get(booking.tierId);
          return {
            reference: booking.reference,
            attendeeName: attendee?.name ?? null,
            attendeeEmail: attendee?.email ?? null,
            tierName: tier?.name ?? null,
            quantity: booking.quantity,
            priceCents: booking.priceCents,
            totalCents: booking.totalCents,
            status: booking.status,
            createdAt: booking.createdAt,
            checkedInAt: booking.checkedInAt ?? null,
            refundCents: booking.refundCents
          };
        });
    },

    listExpiredPendingBookings(now) {
      return Array.from(bookings.values())
        .filter((booking) => booking.status === 'pending' &&
          typeof booking.expiresAt === 'string' && booking.expiresAt <= now)
        .map((booking) => ({ ...booking }));
    },

    saveBooking(booking) {
      const existing = bookingsByReference.get(booking.reference);
      if (existing && existing.id !== booking.id) {
        throw new Error('Booking reference must be unique.');
      }

      const saved = {
        createdAt: new Date().toISOString(),
        expiresAt: null,
        refundCents: 0,
        cancelReason: null,
        ...booking
      };
      bookings.set(saved.id, saved);
      bookingsByReference.set(saved.reference, saved);
      return { ...saved };
    },

    transitionBookingStatus(reference, expectedStatus, status, {
      refundCents = 0,
      cancelReason = null
    } = {}) {
      const booking = bookingsByReference.get(reference);
      if (!booking || booking.status !== expectedStatus) {
        return false;
      }
      booking.status = status;
      booking.refundCents = refundCents;
      booking.cancelReason = cancelReason;
      return true;
    },

    checkInBooking(reference, eventId, checkedInAt) {
      const booking = bookingsByReference.get(reference);
      if (!booking || booking.eventId !== eventId || booking.status !== 'paid') {
        return false;
      }
      booking.status = 'checked_in';
      booking.checkedInAt = checkedInAt;
      return true;
    },

    getWaitlistEntry(id) {
      const entry = waitlistEntries.get(id);
      return entry ? { ...entry } : undefined;
    },

    getActiveWaitlistEntry(tierId, userId) {
      const entry = Array.from(waitlistEntries.values()).find((item) =>
        item.tierId === tierId &&
        item.userId === userId &&
        ['waiting', 'offered'].includes(item.status)
      );
      return entry ? { ...entry } : undefined;
    },

    getNextWaitingEntry(tierId) {
      for (const entry of waitlistEntries.values()) {
        if (entry.tierId === tierId && entry.status === 'waiting') {
          return { ...entry };
        }
      }
      return undefined;
    },

    listWaitlistOffersByUser(userId) {
      return Array.from(waitlistEntries.values())
        .filter((entry) => entry.userId === userId && entry.status === 'offered')
        .map((entry) => ({ ...entry }));
    },

    listExpiredWaitlistOffers(now) {
      return Array.from(waitlistEntries.values())
        .filter((entry) => entry.status === 'offered' && entry.offerExpiresAt <= now)
        .map((entry) => ({ ...entry }));
    },

    createWaitlistEntry(entry) {
      if (this.getActiveWaitlistEntry(entry.tierId, entry.userId)) {
        const error = new Error('This attendee is already on the waitlist.');
        error.code = 'ALREADY_ON_WAITLIST';
        throw error;
      }
      waitlistEntries.set(entry.id, { ...entry });
      return { ...entry };
    },

    transitionWaitlistEntry(id, expectedStatus, status, {
      offerExpiresAt = null,
      bookingReference = null
    } = {}) {
      const entry = waitlistEntries.get(id);
      if (!entry || entry.status !== expectedStatus) {
        return false;
      }
      entry.status = status;
      entry.offerExpiresAt = offerExpiresAt;
      entry.bookingReference = bookingReference;
      return true;
    }
  });

  let operationTail = Promise.resolve();
  function runExclusive(action) {
    const operation = operationTail.then(action);
    operationTail = operation.then(() => undefined, () => undefined);
    return operation;
  }

  function snapshot() {
    const savedBookings = new Map(
      Array.from(bookings, ([key, value]) => [key, { ...value }])
    );
    const savedBookingsByReference = new Map(
      Array.from(bookingsByReference, ([key, value]) => [
        key,
        savedBookings.get(value.id)
      ])
    );
    return {
      users: new Map(Array.from(users, ([key, value]) => [key, { ...value }])),
      usersByEmail: new Map(usersByEmail),
      events: new Map(Array.from(events, ([key, value]) => [key, { ...value }])),
      tiers: new Map(Array.from(tiers, ([key, value]) => [key, { ...value }])),
      bookings: savedBookings,
      bookingsByReference: savedBookingsByReference,
      waitlistEntries: new Map(Array.from(waitlistEntries, ([key, value]) => [key, { ...value }]))
    };
  }

  function restore(saved) {
    for (const [target, source] of [
      [users, saved.users],
      [usersByEmail, saved.usersByEmail],
      [events, saved.events],
      [tiers, saved.tiers],
      [bookings, saved.bookings],
      [bookingsByReference, saved.bookingsByReference],
      [waitlistEntries, saved.waitlistEntries]
    ]) {
      target.clear();
      for (const [key, value] of source) target.set(key, value);
    }
  }

  const repository = Object.freeze({
    getUserById(id) { return runExclusive(() => raw.getUserById(id)); },
    getUserByEmail(email) { return runExclusive(() => raw.getUserByEmail(email)); },
    createUser(user) { return runExclusive(() => raw.createUser(user)); },
    getEvent(id) { return runExclusive(() => raw.getEvent(id)); },
    listEvents() { return runExclusive(() => raw.listEvents()); },
    searchEventPage(criteria, sortBy, limit, offset) {
      return runExclusive(() => raw.searchEventPage(criteria, sortBy, limit, offset));
    },
    saveEvent(event) { return runExclusive(() => raw.saveEvent(event)); },
    getTier(id) { return runExclusive(() => raw.getTier(id)); },
    listTiersForEvent(id) { return runExclusive(() => raw.listTiersForEvent(id)); },
    saveTier(tier) { return runExclusive(() => raw.saveTier(tier)); },
    updateTier(tier) { return runExclusive(() => raw.updateTier(tier)); },
    reserveSeats(id, quantity) { return runExclusive(() => raw.reserveSeats(id, quantity)); },
    decrementSeats(id, quantity) { return runExclusive(() => raw.decrementSeats(id, quantity)); },
    getBookingByReference(reference) { return runExclusive(() => raw.getBookingByReference(reference)); },
    listBookingsByUser(userId) { return runExclusive(() => raw.listBookingsByUser(userId)); },
    listBookingsByEvent(eventId) { return runExclusive(() => raw.listBookingsByEvent(eventId)); },
    listExpiredPendingBookings(now) { return runExclusive(() => raw.listExpiredPendingBookings(now)); },
    saveBooking(booking) { return runExclusive(() => raw.saveBooking(booking)); },
    transitionBookingStatus(reference, expectedStatus, status, options) {
      return runExclusive(() => raw.transitionBookingStatus(reference, expectedStatus, status, options));
    },
    checkInBooking(reference, eventId, checkedInAt) {
      return runExclusive(() => raw.checkInBooking(reference, eventId, checkedInAt));
    },
    getWaitlistEntry(id) { return runExclusive(() => raw.getWaitlistEntry(id)); },
    getActiveWaitlistEntry(tierId, userId) {
      return runExclusive(() => raw.getActiveWaitlistEntry(tierId, userId));
    },
    getNextWaitingEntry(tierId) { return runExclusive(() => raw.getNextWaitingEntry(tierId)); },
    listWaitlistOffersByUser(userId) {
      return runExclusive(() => raw.listWaitlistOffersByUser(userId));
    },
    listExpiredWaitlistOffers(now) { return runExclusive(() => raw.listExpiredWaitlistOffers(now)); },
    createWaitlistEntry(entry) { return runExclusive(() => raw.createWaitlistEntry(entry)); },
    transitionWaitlistEntry(id, expectedStatus, status, options) {
      return runExclusive(() => raw.transitionWaitlistEntry(id, expectedStatus, status, options));
    },
    withTransaction(callback) {
      if (typeof callback !== 'function') {
        return Promise.reject(new TypeError('A transaction callback is required.'));
      }
      return runExclusive(async () => {
        const saved = snapshot();
        try {
          return await callback(raw);
        } catch (error) {
          restore(saved);
          throw error;
        }
      });
    }
  });

  return repository;
}
