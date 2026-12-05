import { systemClock } from '../lib/clock.js';

export function createMaintenanceJob({
  repository,
  bookingService,
  waitlistService,
  clock = systemClock
}) {
  if (!repository || !bookingService || !waitlistService) {
    throw new TypeError('Repository, booking service, and waitlist service are required.');
  }

  return Object.freeze({
    async run() {
      const now = clock.now();
      const nowIso = now.toISOString();
      const expiredBookings = await repository.listExpiredPendingBookings(nowIso);
      let bookingsExpired = 0;
      for (const booking of expiredBookings) {
        if (await bookingService.expirePendingBooking(booking.reference, now)) {
          bookingsExpired += 1;
        }
      }

      const expiredOffers = await repository.listExpiredWaitlistOffers(nowIso);
      let offersExpired = 0;
      for (const offer of expiredOffers) {
        if (await waitlistService.expireOffer(offer.id, now)) {
          offersExpired += 1;
        }
      }

      return Object.freeze({ bookingsExpired, offersExpired });
    }
  });
}
