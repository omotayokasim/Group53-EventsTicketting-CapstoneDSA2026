const TOKEN_KEY = 'ticketly.token';
const USER_KEY = 'ticketly.user';
const RETURN_PATHS = new Set(['/', '/index.html', '/event.html', '/tickets.html']);

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function getSession() {
  const token = getToken();
  if (!token) return null;

  try {
    const user = JSON.parse(localStorage.getItem(USER_KEY));
    return user && typeof user.id === 'string' ? { token, user } : null;
  } catch {
    return null;
  }
}

export function saveSession(session) {
  localStorage.setItem(TOKEN_KEY, session.token);
  localStorage.setItem(USER_KEY, JSON.stringify(session.user));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function safeReturnTo(value, origin) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) {
    return null;
  }
  try {
    const url = new URL(value, origin);
    if (url.origin !== origin || !RETURN_PATHS.has(url.pathname)) return null;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}