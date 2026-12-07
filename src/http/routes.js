import { optionalUser, requireRole, requireUser } from './guards.js';

function queryObject(url) {
  const query = {};
  for (const key of ['q', 'city', 'from', 'to', 'maxPriceCents', 'onlyAvailable', 'sortBy', 'limit', 'offset']) {
    const value = url.searchParams.get(key);
    if (value !== null) {
      query[key] = value;
    }
  }
  return query;
}

export function registerApiRoutes(
  router,
  eventService,
  bookingService,
  authService,
  waitlistService,
  sendJson,
  tokenOptions,
  checkinService
) {
  router.post('/api/auth/signup', async (request, response) => {
    sendJson(response, 201, await authService.signup(request.body));
  });

  router.post('/api/auth/login', async (request, response) => {
    sendJson(response, 200, await authService.login(request.body));
  });

  router.get('/api/auth/me', async (request, response) => {
    const user = requireUser(request, tokenOptions);
    sendJson(response, 200, await authService.getCurrentUser(user.id));
  });

  router.get('/api/organizer/events', async (request, response) => {
    const user = requireRole(requireUser(request, tokenOptions), 'organizer');
    sendJson(response, 200, await eventService.listOrganizerEvents(user.id));
  });

  router.get('/api/organizer/events/:id/bookings', async (request, response, params) => {
    const user = requireRole(requireUser(request, tokenOptions), 'organizer');
    sendJson(response, 200, await eventService.listOrganizerBookings(params.id, user.id));
  });

  router.post('/api/events', async (request, response) => {
    const user = requireRole(requireUser(request, tokenOptions), 'organizer');
    const event = await eventService.createEvent(request.body, user.id);
    sendJson(response, 201, event);
  });

  router.patch('/api/events/:id', async (request, response, params) => {
    const user = requireRole(requireUser(request, tokenOptions), 'organizer');
    sendJson(response, 200, await eventService.updateEvent(params.id, request.body, user.id));
  });

  router.post('/api/events/:id/tiers', async (request, response, params) => {
    const user = requireRole(requireUser(request, tokenOptions), 'organizer');
    const tier = await eventService.addTier(params.id, request.body, user.id);
    sendJson(response, 201, tier);
  });

  router.patch('/api/events/:id/tiers/:tierId', async (request, response, params) => {
    const user = requireRole(requireUser(request, tokenOptions), 'organizer');
    sendJson(
      response,
      200,
      await eventService.updateTier(params.id, params.tierId, request.body, user.id)
    );
  });

  router.post('/api/events/:id/publish', async (request, response, params) => {
    const user = requireRole(requireUser(request, tokenOptions), 'organizer');
    const event = await eventService.publishEvent(params.id, user.id);
    sendJson(response, 200, event);
  });

  router.post('/api/events/:id/unpublish', async (request, response, params) => {
    const user = requireRole(requireUser(request, tokenOptions), 'organizer');
    const event = await eventService.unpublishEvent(params.id, user.id);
    sendJson(response, 200, event);
  });

  router.get('/api/events/page', async (request, response) => {
    const query = queryObject(new URL(request.url, 'http://localhost'));
    sendJson(response, 200, await eventService.searchEventPage(query));
  });

  router.get('/api/events/:id', async (request, response, params) => {
    sendJson(
      response,
      200,
      await eventService.getEvent(params.id, optionalUser(request, tokenOptions))
    );
  });

  router.get('/api/events', async (request, response) => {
    const events = await eventService.searchEvents(queryObject(new URL(request.url, 'http://localhost')));
    sendJson(response, 200, events);
  });

  router.post('/api/bookings', async (request, response) => {
    const user = requireRole(requireUser(request, tokenOptions), 'attendee');
    const booking = await bookingService.createBooking(request.body, user.id);
    sendJson(response, 201, booking);
  });

  router.get('/api/bookings', async (request, response) => {
    const user = requireRole(requireUser(request, tokenOptions), 'attendee');
    const bookings = await bookingService.listBookings(user.id);
    sendJson(response, 200, bookings.map((booking) => booking.status === 'paid'
      ? { ...booking, ticketToken: checkinService.createTicketToken(booking) }
      : booking));
  });

  router.get('/api/bookings/:reference', async (request, response, params) => {
    const user = requireRole(requireUser(request, tokenOptions), 'attendee');
    sendJson(response, 200, await bookingService.getBooking(params.reference, user.id));
  });

  router.get('/api/bookings/:reference/cancellation-quote', async (request, response, params) => {
    const user = requireRole(requireUser(request, tokenOptions), 'attendee');
    sendJson(
      response,
      200,
      await bookingService.getCancellationQuote(params.reference, user.id)
    );
  });

  router.post('/api/bookings/:reference/pay', async (request, response, params) => {
    const user = requireRole(requireUser(request, tokenOptions), 'attendee');
    const booking = await bookingService.payBooking(
      params.reference,
      user.id,
      request.body
    );
    sendJson(response, 200, booking);
  });

  router.post('/api/bookings/:reference/cancel', async (request, response, params) => {
    const user = requireRole(requireUser(request, tokenOptions), 'attendee');
    const booking = await bookingService.cancelBooking(
      params.reference,
      user.id
    );
    sendJson(response, 200, booking);
  });

  router.post('/api/waitlist', async (request, response) => {
    const user = requireRole(requireUser(request, tokenOptions), 'attendee');
    sendJson(response, 201, await waitlistService.join(request.body, user.id));
  });

  router.get('/api/waitlist/offers', async (request, response) => {
    const user = requireRole(requireUser(request, tokenOptions), 'attendee');
    sendJson(response, 200, await waitlistService.listOffersForUser(user.id));
  });

  router.post('/api/waitlist/:id/accept', async (request, response, params) => {
    const user = requireRole(requireUser(request, tokenOptions), 'attendee');
    sendJson(response, 201, await waitlistService.acceptOffer(params.id, user.id));
  });

  router.post('/api/checkin', async (request, response) => {
    requireRole(requireUser(request, tokenOptions), 'staff');
    sendJson(response, 200, await checkinService.checkIn(request.body));
  });
}
