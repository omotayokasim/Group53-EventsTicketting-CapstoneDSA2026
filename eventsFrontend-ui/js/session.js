const TOKEN_KEY = 'ticketly.token';
const USER_KEY = 'ticketly.user';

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