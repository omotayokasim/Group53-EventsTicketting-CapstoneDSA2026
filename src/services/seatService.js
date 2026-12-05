import { DomainError } from '../domain/errors.js';
import { systemClock } from '../lib/clock.js';

export function createSeatService(repository, waitlistService, { clock = systemClock } = {}) {
  if (!repository || typeof repository.withTransaction !== 'function') {
    throw new TypeError('A transactional seat repository is required.');
  }

  function releaseAndOfferInTransaction(transaction, tierId, quantity, now = clock.now()) {
    if (!transaction.decrementSeats(tierId, quantity)) {
      throw new DomainError('Ticket inventory is inconsistent.', 'INVENTORY_ERROR');
    }

    return waitlistService
      ? waitlistService.offerFreedSeatsInTransaction(transaction, tierId, quantity, now)
      : [];
  }

  return Object.freeze({
    async releaseAndOffer(tierId, quantity) {
      const now = clock.now();
      return repository.withTransaction((transaction) =>
        releaseAndOfferInTransaction(transaction, tierId, quantity, now)
      );
    },
    releaseAndOfferInTransaction
  });
}
