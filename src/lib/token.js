import { createHmac, timingSafeEqual } from 'node:crypto';
import { DomainError } from '../domain/errors.js';

const ALGORITHM = 'HS256';
const ROLES = new Set(['attendee', 'organizer', 'staff']);
const DEFAULT_EXPIRY_SECONDS = 60 * 60;

function secretValue(secret) {
  const resolved = secret ?? process.env.AUTH_TOKEN_SECRET;
  if (typeof resolved !== 'string' || resolved.length === 0) {
    throw new Error('AUTH_TOKEN_SECRET must be set.');
  }
  return resolved;
}

function encode(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function signature(input, secret) {
  return createHmac('sha256', secret).update(input).digest();
}

export function signToken(user, options = {}) {
  const secret = secretValue(options.secret);
  if (!user || typeof user.id !== 'string' || typeof user.email !== 'string' || !ROLES.has(user.role)) {
    throw new TypeError('A user id, email, and valid role are required to sign a token.');
  }

  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const expiresInSeconds = options.expiresInSeconds ?? DEFAULT_EXPIRY_SECONDS;
  if (!Number.isSafeInteger(now) || !Number.isSafeInteger(expiresInSeconds) || expiresInSeconds <= 0) {
    throw new TypeError('Token time values must be positive whole seconds.');
  }

  const header = encode({ alg: ALGORITHM, typ: 'JWT' });
  const payload = encode({
    sub: user.id,
    email: user.email,
    role: user.role,
    iat: now,
    exp: now + expiresInSeconds
  });
  const unsignedToken = `${header}.${payload}`;
  return `${unsignedToken}.${signature(unsignedToken, secret).toString('base64url')}`;
}

export function verifyToken(token, options = {}) {
  const reject = () => {
    throw new DomainError('A valid bearer token is required.', 'UNAUTHENTICATED');
  };

  if (typeof token !== 'string') reject();
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((part) => !/^[A-Za-z0-9_-]+$/.test(part))) reject();

  let header;
  let payload;
  try {
    header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    reject();
  }

  if (!header || header.alg !== ALGORITHM) reject();

  let expected;
  try {
    expected = signature(`${parts[0]}.${parts[1]}`, secretValue(options.secret));
  } catch {
    reject();
  }
  const supplied = Buffer.from(parts[2], 'base64url');
  if (supplied.length !== expected.length || !timingSafeEqual(expected, supplied)) reject();

  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (!payload || typeof payload.sub !== 'string' || payload.sub.length === 0 ||
      typeof payload.email !== 'string' || !ROLES.has(payload.role) ||
      !Number.isSafeInteger(payload.exp) || payload.exp <= now ||
      (payload.nbf !== undefined && (!Number.isSafeInteger(payload.nbf) || payload.nbf > now))) {
    reject();
  }

  return Object.freeze({
    id: payload.sub,
    email: payload.email,
    role: payload.role,
    issuedAt: payload.iat,
    expiresAt: payload.exp
  });
}