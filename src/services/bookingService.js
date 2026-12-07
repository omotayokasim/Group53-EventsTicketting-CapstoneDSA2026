import { DomainError } from '../domain/errors.js';
import { assertTransition } from '../domain/bookingStateMachine.js';
import { calculateRefund } from '../domain/refundPolicy.js';
import { newId, newReference } from '../domain/ids.js';
import { systemClock } from '../lib/clock.js';

const MAX_BOOKING_QUANTITY = 10;
const MAX_REFERENCE_ATTEMPTS = 5;
const DEFAULT_HOLD_DURATION_MS = 10 * 60 * 1000;

function fail(message, code = 'VALIDATION') {
  throw new DomainError(message, code);
}

function requireRecord(value, label) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    fail(`${label} must be an object.`);
  }
}

function requiredText(value, label) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    fail(`${label} must be a non-empty string.`);
  }
  return value.trim();
}

function bookingQuantity(value) {
  if (!Number.isSafeInteger(value) || value < 1 || value > MAX_BOOKING_QUANTITY) {
    fail(`Ticket quantity must be a whole number from 1 to ${MAX_BOOKING_QUANTITY}.`);
  }
  return value;
}

function paymentDetails(paymentRequest) {
  const hasToken = Object.hasOwn(paymentRequest, 'paymentToken');
  const hasDecline = Object.hasOwn(paymentRequest, 'decline');
  if (hasToken && hasDecline) {
    fail('Provide paymentToken instead of decline.');
  }
  if (hasDecline && typeof paymentRequest.decline !== 'boolean') {
    fail('decline must be a boolean.');
  }

  const paymentToken = hasToken
    ? paymentRequest.paymentToken
    : paymentRequest.decline === true
      ? 'tok_declined'
      : 'tok_success';
  if (!['tok_success', 'tok_declined'].includes(paymentToken)) {
    fail('paymentToken must be tok_success or tok_declined.');
  }

  const idempotencyKey = paymentRequest.idempotencyKey ??
    (hasToken ? undefined : `legacy-attempt-${paymentToken}`);
  if (typeof idempotencyKey !== 'string' || !/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) {
    fail('Idempotency key must be 16 to 128 safe characters.');
  }
  return { paymentToken, idempotencyKey };
}

export function createBookingService(repository, paymentGateway, options = {}) {
  if (!repository || typeof repository.withTransaction !== 'function' ||
      !paymentGateway || typeof paymentGateway.charge !== 'function') {
    throw new TypeError('A transactional booking repository and payment gateway are required.');
  }

  const clock = options.clock ?? systemClock;
  const seatService = options.seatService;
  const holdDurationMs = options.holdDurationMs ?? DEFAULT_HOLD_DURATION_MS;
  if (!Number.isSafeInteger(holdDurationMs) || holdDurationMs <= 0) {
    throw new TypeError('Booking hold duration must be a positive whole number of milliseconds.');
  }

  function isoDate(date) {
    return date.toISOString();
  }

  function uniqueReference(transaction) {
    for (let attempt = 0; attempt < MAX_REFERENCE_ATTEMPTS; attempt += 1) {
      const candidate = newReference();
      if (!transaction.getBookingByReference(candidate)) return candidate;
    }
    fail('Could not generate a unique booking reference.', 'REFERENCE_COLLISION');
  }

  function releaseAndOffer(transaction, booking, now) {
    if (seatService) {
      return seatService.releaseAndOfferInTransaction(
        transaction,
        booking.tierId,
        booking.quantity,
        now
      );
    }
    if (!transaction.decrementSeats(booking.tierId, booking.quantity)) {
      fail('Ticket inventory is inconsistent.', 'INVENTORY_ERROR');
    }
    return [];
  }

  function expirePendingInTransaction(transaction, booking, now) {
    if (booking.status !== 'pending' || !booking.expiresAt ||
        booking.expiresAt > isoDate(now)) {
      return false;
    }
    assertTransition(booking.status, 'cancelled');
    if (!transaction.transitionBookingStatus(
      booking.reference,
      'pending',
      'cancelled',
      { refundCents: 0, cancelReason: 'expired' }
    )) {
      return false;
    }
    releaseAndOffer(transaction, booking, now);
    return true;
  }

  return Object.freeze({
    async createBooking(input, userId) {
      const normalizedUserId = requiredText(userId, 'User id');
      requireRecord(input, 'Booking');
      const eventId = requiredText(input.eventId, 'Event id');
      const tierId = requiredText(input.tierId, 'Tier id');
      const quantity = bookingQuantity(input.quantity);
      const now = clock.now();

      return repository.withTransaction((transaction) => {
        const event = transaction.getEvent(eventId);
        if (!event) fail('Event was not found.', 'NOT_FOUND');
        if (!event.published) {
          fail('Tickets can only be booked for a published event.', 'INVALID_STATE');
        }

        const tier = transaction.getTier(tierId);
        if (!tier || tier.eventId !== eventId) {
          fail('Ticket tier was not found for this event.', 'NOT_FOUND');
        }

        const totalCents = tier.priceCents * quantity;
        if (!Number.isSafeInteger(totalCents)) {
          fail('Booking total exceeds the supported whole-cent range.');
        }
        if (!transaction.reserveSeats(tier.id, quantity)) {
          fail('There are not enough tickets remaining.', 'SOLD_OUT');
        }

        const booking = {
          id: newId(),
          reference: uniqueReference(transaction),
          userId: normalizedUserId,
          eventId,
          tierId,
          quantity,
          priceCents: tier.priceCents,
          totalCents,
          status: 'pending',
          createdAt: isoDate(now),
          expiresAt: isoDate(new Date(now.getTime() + holdDurationMs)),
          refundCents: 0,
          cancelReason: null
        };
        return transaction.saveBooking(booking);
      });
    },

    async payBooking(reference, userId, paymentRequest = {}) {
      const normalizedUserId = requiredText(userId, 'User id');
      const normalizedReference = requiredText(reference, 'Booking reference');
      requireRecord(paymentRequest, 'Payment');
      const { paymentToken, idempotencyKey } = paymentDetails(paymentRequest);

      const now = clock.now();
      const outcome = await repository.withTransaction(async (transaction) => {
        const booking = transaction.getBookingByReference(normalizedReference);
        if (!booking) fail('Booking was not found.', 'NOT_FOUND');
        if (booking.userId !== normalizedUserId) {
          fail('Only the attendee who made this booking can pay for it.', 'FORBIDDEN');
        }
        if (booking.cancelReason === 'expired') return { expired: true };
        if (booking.status === 'pending' && expirePendingInTransaction(transaction, booking, now)) {
          return { expired: true };
        }

        assertTransition(booking.status, 'paid');
        if (!transaction.transitionBookingStatus(booking.reference, 'pending', 'paid')) {
          fail('Booking state changed before payment could be completed.', 'INVALID_TRANSITION');
        }
        const result = await paymentGateway.charge({
          paymentToken,
          bookingReference: booking.reference,
          amountCents: booking.totalCents,
          idempotencyKey
        });
        if (result.status === 'declined') {
          fail('The mock payment was declined.', 'PAYMENT_DECLINED');
        }
        if (result.status === 'idempotency_conflict') {
          fail('The idempotency key was already used with different payment details.', 'PAYMENT_IDEMPOTENCY_CONFLICT');
        }
        if (result.status !== 'succeeded') {
          fail('The payment gateway returned an unsupported result.', 'PAYMENT_GATEWAY_ERROR');
        }
        return { expired: false, booking: transaction.getBookingByReference(booking.reference) };
      });

      if (outcome.expired) fail('This booking has expired.', 'BOOKING_EXPIRED');
      return outcome.booking;
    },

    async cancelBooking(reference, userId) {
      const normalizedUserId = requiredText(userId, 'User id');
      const normalizedReference = requiredText(reference, 'Booking reference');
      const now = clock.now();

      return repository.withTransaction(async (transaction) => {
        const booking = transaction.getBookingByReference(normalizedReference);
        if (!booking) fail('Booking was not found.', 'NOT_FOUND');
        if (booking.userId !== normalizedUserId) {
          fail('Only the attendee who made this booking can cancel it.', 'FORBIDDEN');
        }
        assertTransition(booking.status, 'cancelled');
        if (!['pending', 'paid'].includes(booking.status)) {
          fail('This booking can no longer be cancelled.', 'INVALID_TRANSITION');
        }

        const tier = transaction.getTier(booking.tierId);
        if (!tier || tier.sold < booking.quantity) {
          fail('Ticket inventory is inconsistent.', 'INVENTORY_ERROR');
        }

        let refundCents = 0;
        let nextStatus = 'cancelled';
        if (booking.status === 'paid') {
          const event = transaction.getEvent(booking.eventId);
          if (!event) fail('Event was not found.', 'NOT_FOUND');
          refundCents = calculateRefund({
            amountCents: booking.totalCents,
            startsAt: event.date,
            now
          });
          nextStatus = refundCents > 0 ? 'refunded' : 'cancelled';
        }
        assertTransition(booking.status, nextStatus);
        if (!transaction.transitionBookingStatus(
          booking.reference,
          booking.status,
          nextStatus,
          { refundCents, cancelReason: 'attendee' }
        )) {
          fail('Booking state changed before cancellation could be completed.', 'INVALID_TRANSITION');
        }

        releaseAndOffer(transaction, booking, now);
        if (booking.status === 'paid') {
          if (typeof paymentGateway.refund !== 'function') {
            fail('The payment gateway does not support refunds.', 'REFUND_GATEWAY_ERROR');
          }
          const result = await paymentGateway.refund({
            bookingReference: booking.reference,
            amountCents: refundCents
          });
          if (result.status !== 'succeeded') {
            fail('The mock refund was not successful.', 'REFUND_GATEWAY_ERROR');
          }
        }
        return transaction.getBookingByReference(booking.reference);
      });
    },

    async getCancellationQuote(reference, userId) {
      const normalizedUserId = requiredText(userId, 'User id');
      const normalizedReference = requiredText(reference, 'Booking reference');
      const booking = await repository.getBookingByReference(normalizedReference);
      if (!booking) fail('Booking was not found.', 'NOT_FOUND');
      if (booking.userId !== normalizedUserId) {
        fail('Only the attendee who made this booking can view it.', 'FORBIDDEN');
      }
      if (booking.status === 'pending') {
        return { reference: booking.reference, refundCents: 0, status: booking.status };
      }
      if (booking.status !== 'paid') {
        fail('This booking can no longer be cancelled.', 'INVALID_TRANSITION');
      }
      const event = await repository.getEvent(booking.eventId);
      if (!event) fail('Event was not found.', 'NOT_FOUND');
      return {
        reference: booking.reference,
        refundCents: calculateRefund({
          amountCents: booking.totalCents,
          startsAt: event.date,
          now: clock.now()
        }),
        status: booking.status
      };
    },

    async expirePendingBooking(reference, now = clock.now()) {
      const normalizedReference = requiredText(reference, 'Booking reference');
      return repository.withTransaction((transaction) => {
        const booking = transaction.getBookingByReference(normalizedReference);
        if (!booking) return false;
        return expirePendingInTransaction(transaction, booking, now);
      });
    },

    async getBooking(reference, userId) {
      const normalizedUserId = requiredText(userId, 'User id');
      const normalizedReference = requiredText(reference, 'Booking reference');
      const booking = await repository.getBookingByReference(normalizedReference);
      if (!booking) fail('Booking was not found.', 'NOT_FOUND');
      if (booking.userId !== normalizedUserId) {
        fail('Only the attendee who made this booking can view it.', 'FORBIDDEN');
      }
      return booking;
    },

    async listBookings(userId) {
      return repository.listBookingsByUser(requiredText(userId, 'User id'));
    }
  });
}
