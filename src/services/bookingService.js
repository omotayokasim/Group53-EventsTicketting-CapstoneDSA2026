import { DomainError } from '../domain/errors.js';
import { assertTransition } from '../domain/bookingStateMachine.js';
import { newId, newReference } from '../domain/ids.js';

const MAX_BOOKING_QUANTITY = 10;
const MAX_REFERENCE_ATTEMPTS = 5;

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

export function createBookingService(repository, paymentGateway) {
  if (!repository || !paymentGateway || typeof paymentGateway.charge !== 'function') {
    throw new TypeError('A booking repository and payment gateway are required.');
  }

  return Object.freeze({
    async createBooking(input, userId) {
      const normalizedUserId = requiredText(userId, 'User id');
      requireRecord(input, 'Booking');
      const eventId = requiredText(input.eventId, 'Event id');
      const tierId = requiredText(input.tierId, 'Tier id');
      const quantity = bookingQuantity(input.quantity);
      const event = await repository.getEvent(eventId);
      if (!event) {
        fail('Event was not found.', 'NOT_FOUND');
      }
      if (!event.published) {
        fail('Tickets can only be booked for a published event.', 'INVALID_STATE');
      }

      const tier = await repository.getTier(tierId);
      if (!tier || tier.eventId !== eventId) {
        fail('Ticket tier was not found for this event.', 'NOT_FOUND');
      }

      const totalCents = tier.priceCents * quantity;
      if (!Number.isSafeInteger(totalCents)) {
        fail('Booking total exceeds the supported whole-cent range.');
      }

      let reference;
      for (let attempt = 0; attempt < MAX_REFERENCE_ATTEMPTS; attempt += 1) {
        const candidate = newReference();
        if (!await repository.getBookingByReference(candidate)) {
          reference = candidate;
          break;
        }
      }
      if (!reference) {
        fail('Could not generate a unique booking reference.', 'REFERENCE_COLLISION');
      }

      if (!await repository.reserveSeats(tier.id, quantity)) {
        fail('There are not enough tickets remaining.', 'SOLD_OUT');
      }

      const booking = {
        id: newId(),
        reference,
        userId: normalizedUserId,
        eventId,
        tierId,
        quantity,
        priceCents: tier.priceCents,
        totalCents,
        status: 'pending'
      };

      return repository.saveBooking(booking);
    },

    async payBooking(reference, userId, paymentRequest = {}) {
      const normalizedUserId = requiredText(userId, 'User id');
      const normalizedReference = requiredText(reference, 'Booking reference');
      requireRecord(paymentRequest, 'Payment');
      if (paymentRequest.decline !== undefined && typeof paymentRequest.decline !== 'boolean') {
        fail('decline must be a boolean.');
      }

      const booking = await repository.getBookingByReference(normalizedReference);
      if (!booking) {
        fail('Booking was not found.', 'NOT_FOUND');
      }
      if (booking.userId !== normalizedUserId) {
        fail('Only the attendee who made this booking can pay for it.', 'FORBIDDEN');
      }

      assertTransition(booking.status, 'paid');
      const result = await paymentGateway.charge({ decline: paymentRequest.decline ?? false });
      if (result.status === 'declined') {
        fail('The mock payment was declined.', 'PAYMENT_DECLINED');
      }
      if (result.status !== 'succeeded') {
        fail('The payment gateway returned an unsupported result.', 'PAYMENT_GATEWAY_ERROR');
      }

      booking.status = 'paid';
      return repository.saveBooking(booking);
    },

    async cancelBooking(reference, userId) {
      const normalizedUserId = requiredText(userId, 'User id');
      const normalizedReference = requiredText(reference, 'Booking reference');
      const booking = await repository.getBookingByReference(normalizedReference);
      if (!booking) {
        fail('Booking was not found.', 'NOT_FOUND');
      }
      if (booking.userId !== normalizedUserId) {
        fail('Only the attendee who made this booking can cancel it.', 'FORBIDDEN');
      }
      assertTransition(booking.status, 'cancelled');
      if (booking.status !== 'pending') {
        fail('Only pending bookings can be cancelled.', 'INVALID_TRANSITION');
      }

      const tier = await repository.getTier(booking.tierId);
      if (!tier || tier.sold < booking.quantity) {
        fail('Ticket inventory is inconsistent.', 'INVENTORY_ERROR');
      }

      tier.sold -= booking.quantity;
      await repository.saveTier(tier);
      booking.status = 'cancelled';
      return repository.saveBooking(booking);
    },

    async getBooking(reference, userId) {
      const normalizedUserId = requiredText(userId, 'User id');
      const normalizedReference = requiredText(reference, 'Booking reference');
      const booking = await repository.getBookingByReference(normalizedReference);
      if (!booking) {
        fail('Booking was not found.', 'NOT_FOUND');
      }
      if (booking.userId !== normalizedUserId) {
        fail('Only the attendee who made this booking can view it.', 'FORBIDDEN');
      }
      return booking;
    },

    async listBookings(userId) {
      const normalizedUserId = requiredText(userId, 'User id');
      return repository.listBookingsByUser(normalizedUserId);
    }
  });
}
