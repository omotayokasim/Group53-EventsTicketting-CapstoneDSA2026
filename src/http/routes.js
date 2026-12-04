import { DomainError } from '../domain/errors.js';

function requireUserId(request) {
  const userId = request.headers['x-user-id'];
  if (typeof userId !== 'string' || userId.trim().length === 0) {
    throw new DomainError('The x-user-id header is required.', 'UNAUTHENTICATED');
  }
  return userId.trim();
}

function queryObject(url) {
  const query = {};
  for (const key of ['q', 'city', 'from', 'to', 'maxPriceCents', 'onlyAvailable', 'sortBy']) {
    const value = url.searchParams.get(key);
    if (value !== null) {
      query[key] = value;
    }
  }
  return query;
}

export function registerApiRoutes(router, eventService, bookingService, sendJson) {
  router.post('/api/events', async (request, response) => {
    const event = await eventService.createEvent(request.body, requireUserId(request));
    sendJson(response, 201, event);
  });

  router.post('/api/events/:id/tiers', async (request, response, params) => {
    const tier = await eventService.addTier(params.id, request.body, requireUserId(request));
    sendJson(response, 201, tier);
  });

  router.post('/api/events/:id/publish', async (request, response, params) => {
    const event = await eventService.publishEvent(params.id, requireUserId(request));
    sendJson(response, 200, event);
  });

  router.post('/api/events/:id/unpublish', async (request, response, params) => {
    const event = await eventService.unpublishEvent(params.id, requireUserId(request));
    sendJson(response, 200, event);
  });

  router.get('/api/events', async (request, response) => {
    const events = await eventService.searchEvents(queryObject(new URL(request.url, 'http://localhost')));
    sendJson(response, 200, events);
  });

  router.post('/api/bookings', async (request, response) => {
    const booking = await bookingService.createBooking(request.body, requireUserId(request));
    sendJson(response, 201, booking);
  });

  router.post('/api/bookings/:reference/pay', async (request, response, params) => {
    const booking = await bookingService.payBooking(
      params.reference,
      requireUserId(request),
      request.body
    );
    sendJson(response, 200, booking);
  });

  router.post('/api/bookings/:reference/cancel', async (request, response, params) => {
    const booking = await bookingService.cancelBooking(
      params.reference,
      requireUserId(request)
    );
    sendJson(response, 200, booking);
  });
}
