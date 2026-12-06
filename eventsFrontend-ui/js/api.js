import { clearSession, getToken } from './session.js';

async function request(path, options = {}) {
  const headers = new Headers(options.headers);
  const token = getToken();
  if (token) headers.set('authorization', `Bearer ${token}`);
  if (options.body !== undefined) headers.set('content-type', 'application/json');

  let response;
  try {
    response = await fetch(path, {
      ...options,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body)
    });
  } catch {
    const error = new Error('The server could not be reached. Please try again.');
    error.error = { code: 'NETWORK_ERROR', message: error.message };
    throw error;
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    payload = undefined;
  }

  if (!response.ok) {
    const details = payload?.error ?? {
      code: 'HTTP_ERROR',
      message: `Request failed (${response.status}).`
    };
    if (details.code === 'UNAUTHENTICATED' && token) {
      clearSession();
      window.dispatchEvent(new CustomEvent('ticketly:session-expired'));
    }
    const error = new Error(details.message);
    error.error = details;
    throw error;
  }

  return payload;
}

export function listEvents(criteria = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(criteria)) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  const query = params.size ? `?${params}` : '';
  return request(`/api/events${query}`);
}

export function listEventPage(criteria = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(criteria)) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  const query = params.size ? `?${params}` : '';
  return request(`/api/events/page${query}`);
}

export function getEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}`);
}

export function createBooking(input) {
  return request('/api/bookings', { method: 'POST', body: input });
}

export function pay(reference, input = {}) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/pay`, {
    method: 'POST',
    body: input
  });
}

export function cancelBooking(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/cancel`, { method: 'POST' });
}

export function getCancellationQuote(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/cancellation-quote`);
}

export function joinWaitlist(input) {
  return request('/api/waitlist', { method: 'POST', body: input });
}

export function listMyWaitlistOffers() {
  return request('/api/waitlist/offers');
}

export function acceptWaitlistOffer(id) {
  return request(`/api/waitlist/${encodeURIComponent(id)}/accept`, { method: 'POST' });
}

export function signup(input) {
  return request('/api/auth/signup', { method: 'POST', body: input });
}

export function login(input) {
  return request('/api/auth/login', { method: 'POST', body: input });
}

export function getCurrentUser() {
  return request('/api/auth/me');
}

export function listMyBookings() {
  return request('/api/bookings');
}

export function checkInTicket(input) {
  return request('/api/checkin', { method: 'POST', body: input });
}

export function createEvent(input) {
  return request('/api/events', { method: 'POST', body: input });
}

export function updateEvent(eventId, input) {
  return request(`/api/events/${encodeURIComponent(eventId)}`, {
    method: 'PATCH',
    body: input
  });
}

export function addTier(eventId, input) {
  return request(`/api/events/${encodeURIComponent(eventId)}/tiers`, {
    method: 'POST',
    body: input
  });
}

export function updateTier(eventId, tierId, input) {
  return request(`/api/events/${encodeURIComponent(eventId)}/tiers/${encodeURIComponent(tierId)}`, {
    method: 'PATCH',
    body: input
  });
}

export function publishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/publish`, { method: 'POST' });
}

export function unpublishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/unpublish`, { method: 'POST' });
}

export function listOrganizerEvents() {
  return request('/api/organizer/events');
}

export function listOrganizerEventBookings(eventId) {
  return request(`/api/organizer/events/${encodeURIComponent(eventId)}/bookings`);
}