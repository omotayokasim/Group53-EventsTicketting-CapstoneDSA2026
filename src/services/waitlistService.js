import { DomainError } from '../domain/errors.js';
import { newId, newReference } from '../domain/ids.js';
import { systemClock } from '../lib/clock.js';

const MAX_BOOKING_QUANTITY = 10;
const MAX_REFERENCE_ATTEMPTS = 5;
export const DEFAULT_OFFER_DURATION_MS = 10 * 60 * 1000;
export const DEFAULT_BOOKING_HOLD_MS = 10 * 60 * 1000;

function fail(message, code = 'VALIDATION') {
  throw new DomainError(message, code);
}

function requiredText(value, label) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    fail(`${label} must be a non-empty string.`);
  }
  return value.trim();
}

function quantityValue(value) {
  if (!Number.isSafeInteger(value) || value < 1 || value > MAX_BOOKING_QUANTITY) {
    fail(`Ticket quantity must be a whole number from 1 to ${MAX_BOOKING_QUANTITY}.`);
  }
  return value;
}

function isoDate(value) {
  return value.toISOString();
}

export function createWaitlistService(repository, {
  clock = systemClock,
  offerDurationMs = DEFAULT_OFFER_DURATION_MS,
  bookingHoldMs = DEFAULT_BOOKING_HOLD_MS
} = {}) {
  if (!repository || typeof repository.withTransaction !== 'function') {
    throw new TypeError('A transactional waitlist repository is required.');
  }
  if (!Number.isSafeInteger(offerDurationMs) || offerDurationMs <= 0 ||
      !Number.isSafeInteger(bookingHoldMs) || bookingHoldMs <= 0) {
    throw new TypeError('Waitlist and booking hold durations must be positive whole milliseconds.');
  }

  function offerFreedSeatsInTransaction(transaction, tierId, quantity, now) {
    const offers = [];
    let remaining = quantity;

    while (remaining > 0) {
      const entry = transaction.getNextWaitingEntry(tierId);
      if (!entry || entry.quantity > remaining) break;

      const offerExpiresAt = isoDate(new Date(now.getTime() + offerDurationMs));
      if (!transaction.reserveSeats(tierId, entry.quantity)) break;

      const transitioned = transaction.transitionWaitlistEntry(
        entry.id,
        'waiting',
        'offered',
        { offerExpiresAt }
      );
      if (!transitioned) {
        if (!transaction.decrementSeats(tierId, entry.quantity)) {
          throw new DomainError('Could not release a failed waitlist reservation.', 'INVENTORY_ERROR');
        }
        break;
      }

      offers.push({ ...entry, status: 'offered', offerExpiresAt });
      remaining -= entry.quantity;
    }

    return offers;
  }

  function expireOfferInTransaction(transaction, entry, now) {
    if (!entry || entry.status !== 'offered' ||
        !entry.offerExpiresAt || entry.offerExpiresAt > isoDate(now)) {
      return false;
    }
    if (!transaction.transitionWaitlistEntry(entry.id, 'offered', 'expired')) {
      return false;
    }
    if (!transaction.decrementSeats(entry.tierId, entry.quantity)) {
      throw new DomainError('An expired waitlist offer has inconsistent inventory.', 'INVENTORY_ERROR');
    }
    offerFreedSeatsInTransaction(transaction, entry.tierId, entry.quantity, now);
    return true;
  }

  async function expireOffer(id, now = clock.now()) {
    return repository.withTransaction((transaction) =>
      expireOfferInTransaction(transaction, transaction.getWaitlistEntry(id), now)
    );
  }

  return Object.freeze({
    async join(input, userId) {
      if (!input || typeof input !== 'object' || Array.isArray(input)) {
        fail('Waitlist entry must be an object.');
      }
      const eventId = requiredText(input.eventId, 'Event id');
      const tierId = requiredText(input.tierId, 'Tier id');
      const attendeeId = requiredText(userId, 'User id');
      const quantity = quantityValue(input.quantity);

      return repository.withTransaction((transaction) => {
        const event = transaction.getEvent(eventId);
        if (!event || !event.published) {
          fail('Event was not found.', 'NOT_FOUND');
        }
        const tier = transaction.getTier(tierId);
        if (!tier || tier.eventId !== eventId) {
          fail('Ticket tier was not found for this event.', 'NOT_FOUND');
        }
        if (tier.capacity - tier.sold > 0) {
          fail('Waitlist is only available when the tier is sold out.', 'NOT_SOLD_OUT');
        }
        if (quantity > tier.capacity) {
          fail('Waitlist quantity cannot exceed the tier capacity.');
        }
        if (transaction.getActiveWaitlistEntry(tierId, attendeeId)) {
          fail('You are already on the waitlist for this tier.', 'ALREADY_ON_WAITLIST');
        }

        const entry = {
          id: newId(),
          eventId,
          tierId,
          userId: attendeeId,
          quantity,
          status: 'waiting',
          createdAt: isoDate(clock.now()),
          offerExpiresAt: null,
          bookingReference: null
        };
        return transaction.createWaitlistEntry(entry);
      });
    },

    async listOffersForUser(userId) {
      const now = clock.now();
      const expired = await repository.listExpiredWaitlistOffers(isoDate(now));
      for (const entry of expired) {
        await expireOffer(entry.id, now);
      }
      return repository.listWaitlistOffersByUser(requiredText(userId, 'User id'));
    },

    async acceptOffer(id, userId) {
      const attendeeId = requiredText(userId, 'User id');
      const now = clock.now();
      const outcome = await repository.withTransaction(async (transaction) => {
        const entry = transaction.getWaitlistEntry(requiredText(id, 'Waitlist offer id'));
        if (!entry) {
          fail('Waitlist offer was not found.', 'NOT_FOUND');
        }
        if (entry.userId !== attendeeId) {
          fail('This waitlist offer belongs to another attendee.', 'FORBIDDEN');
        }
        if (entry.status !== 'offered') {
          return { expired: true };
        }
        if (!entry.offerExpiresAt || entry.offerExpiresAt <= isoDate(now)) {
          expireOfferInTransaction(transaction, entry, now);
          return { expired: true };
        }

        const event = transaction.getEvent(entry.eventId);
        const tier = transaction.getTier(entry.tierId);
        if (!event || !tier) {
          fail('Waitlist offer inventory is unavailable.', 'INVENTORY_ERROR');
        }

        let reference;
        for (let attempt = 0; attempt < MAX_REFERENCE_ATTEMPTS; attempt += 1) {
          const candidate = newReference();
          if (!transaction.getBookingByReference(candidate)) {
            reference = candidate;
            break;
          }
        }
        if (!reference) {
          fail('Could not generate a unique booking reference.', 'REFERENCE_COLLISION');
        }

        const booking = {
          id: newId(),
          reference,
          userId: attendeeId,
          eventId: entry.eventId,
          tierId: entry.tierId,
          quantity: entry.quantity,
          priceCents: tier.priceCents,
          totalCents: tier.priceCents * entry.quantity,
          status: 'pending',
          createdAt: isoDate(now),
          expiresAt: isoDate(new Date(now.getTime() + bookingHoldMs)),
          refundCents: 0,
          cancelReason: null
        };
        if (!Number.isSafeInteger(booking.totalCents)) {
          fail('Booking total exceeds the supported whole-cent range.');
        }
        transaction.saveBooking(booking);
        if (!transaction.transitionWaitlistEntry(entry.id, 'offered', 'accepted', {
          bookingReference: reference
        })) {
          fail('Waitlist offer is no longer available.', 'OFFER_EXPIRED');
        }
        return { expired: false, booking };
      });

      if (outcome.expired) {
        fail('This waitlist offer has expired.', 'OFFER_EXPIRED');
      }
      return outcome.booking;
    },

    expireOffer,
    offerFreedSeatsInTransaction
  });
}
