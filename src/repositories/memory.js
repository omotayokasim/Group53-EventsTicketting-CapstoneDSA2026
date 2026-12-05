export function createMemoryRepository() {
  const users = new Map();
  const usersByEmail = new Map();
  const events = new Map();
  const tiers = new Map();
  const bookings = new Map();
  const bookingsByReference = new Map();

  return Object.freeze({
    async getUserById(id) {
      const user = users.get(id);
      return user ? { ...user } : undefined;
    },

    async getUserByEmail(email) {
      const userId = usersByEmail.get(email);
      const user = users.get(userId);
      return user ? { ...user } : undefined;
    },

    async createUser(user) {
      if (usersByEmail.has(user.email)) {
        const error = new Error('An account with this email already exists.');
        error.code = 'EMAIL_TAKEN';
        throw error;
      }
      users.set(user.id, { ...user });
      usersByEmail.set(user.email, user.id);
      return { ...user };
    },

    async getEvent(id) {
      const event = events.get(id);
      return event ? { ...event } : undefined;
    },

    async listEvents() {
      return Array.from(events.values(), (event) => ({ ...event }));
    },

    async saveEvent(event) {
      events.set(event.id, { ...event });
      return { ...event };
    },

    async getTier(id) {
      const tier = tiers.get(id);
      return tier ? { ...tier } : undefined;
    },

    async listTiersForEvent(eventId) {
      return Array.from(tiers.values())
        .filter((tier) => tier.eventId === eventId)
        .map((tier) => ({ ...tier }));
    },

    async saveTier(tier) {
      tiers.set(tier.id, { ...tier });
      return { ...tier };
    },

    async reserveSeats(id, quantity) {
      const tier = tiers.get(id);
      if (!tier || tier.capacity - tier.sold < quantity) {
        return false;
      }
      tier.sold += quantity;
      return true;
    },

    async getBookingByReference(reference) {
      const booking = bookingsByReference.get(reference);
      return booking ? { ...booking } : undefined;
    },

    async listBookingsByUser(userId) {
      return Array.from(bookings.values())
        .filter((booking) => booking.userId === userId)
        .map((booking) => ({ ...booking }));
    },

    async saveBooking(booking) {
      const existing = bookingsByReference.get(booking.reference);
      if (existing && existing.id !== booking.id) {
        throw new Error('Booking reference must be unique.');
      }

      const saved = { ...booking };
      bookings.set(saved.id, saved);
      bookingsByReference.set(saved.reference, saved);
      return { ...saved };
    }
  });
}
