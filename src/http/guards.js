import { DomainError } from '../domain/errors.js';
import { verifyToken } from '../lib/token.js';

export function requireUser(request, tokenOptions = {}) {
  const authorization = request.headers.authorization;
  const match = typeof authorization === 'string'
    ? /^Bearer ([^\s]+)$/i.exec(authorization)
    : null;
  if (!match) {
    throw new DomainError('A valid bearer token is required.', 'UNAUTHENTICATED');
  }

  return verifyToken(match[1], tokenOptions);
}

export function optionalUser(request, tokenOptions = {}) {
  if (request.headers.authorization === undefined) return null;
  return requireUser(request, tokenOptions);
}

export function requireRole(user, ...allowedRoles) {
  if (!user || !allowedRoles.includes(user.role)) {
    throw new DomainError('Your account is not allowed to perform this action.', 'FORBIDDEN');
  }
  return user;
}