import { DomainError } from '../domain/errors.js';
import { systemClock } from '../lib/clock.js';
import { signTicketToken, verifyTicketToken } from '../lib/ticketToken.js';

function requiredText(value, label) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new DomainError(`${label} must be a non-empty string.`, 'VALIDATION');
  }
  return value.trim();
}

export function createCheckinService(repository, options = {}) {
  if (!repository ||
      typeof repository.getBookingByReference !== 'function' ||
      typeof repository.checkInBooking !== 'function') {
    throw new TypeError('A check-in repository is required.');
  }

  const clock = options.clock ?? systemClock;
  const secret = options.secret;

  return Object.freeze({
    createTicketToken(booking) {
      if (!booking || booking.status !== 'paid') {
        throw new DomainError('Only paid bookings have a ticket code.', 'INVALID_STATE');
      }
      return signTicketToken(booking.reference, {
        secret,
        issuedAt: Math.floor(clock.now().getTime() / 1000)
      });
    },

    async checkIn(input) {
      if (!input || typeof input !== 'object' || Array.isArray(input)) {
        throw new DomainError('Check-in details must be an object.', 'VALIDATION');
      }

      const eventId = requiredText(input.eventId, 'Event id');
      const code = requiredText(input.code, 'Ticket code');
      const { reference } = verifyTicketToken(code, { secret });
      const checkedInAt = clock.now().toISOString();

      if (await repository.checkInBooking(reference, eventId, checkedInAt)) {
        return Object.freeze({ reference, eventId, checkedInAt });
      }

      const booking = await repository.getBookingByReference(reference);
      if (!booking) {
        throw new DomainError('The ticket code is invalid.', 'INVALID');
      }
      if (booking.eventId !== eventId) {
        throw new DomainError('This ticket is for a different event.', 'WRONG_EVENT');
      }
      if (booking.status === 'checked_in') {
        throw new DomainError(
          `This ticket was already checked in at ${booking.checkedInAt}.`,
          'DUPLICATE_SCAN',
          { checkedInAt: booking.checkedInAt }
        );
      }
      if (booking.status === 'cancelled' || booking.status === 'refunded') {
        throw new DomainError('Cancelled or refunded tickets cannot be checked in.', 'BOOKING_CANCELLED');
      }
      throw new DomainError('Only paid tickets can be checked in.', 'INVALID');
    }
  });
}
