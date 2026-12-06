import { DomainError } from '../domain/errors.js';
import { newId } from '../domain/ids.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { signToken } from '../lib/token.js';

const ROLES = new Set(['attendee', 'organizer', 'staff']);

function fail(message, code = 'VALIDATION') {
  throw new DomainError(message, code);
}

function requireRecord(value, label) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    fail(`${label} must be an object.`);
  }
}

function normalizeEmail(value) {
  if (typeof value !== 'string') fail('Email must be a valid email address.');
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    fail('Email must be a valid email address.');
  }
  return email;
}

function requirePassword(value) {
  if (typeof value !== 'string' || value.length < 8) {
    fail('Password must be at least 8 characters long.');
  }
  return value;
}

function normalizeName(value, email) {
  if (value === undefined) return email;
  if (typeof value !== 'string') fail('Name must be a non-empty string of at most 100 characters.');
  const name = value.trim();
  if (name.length === 0 || name.length > 100) {
    fail('Name must be a non-empty string of at most 100 characters.');
  }
  return name;
}

function publicUser(user) {
  return { id: user.id, name: user.name ?? user.email, email: user.email, role: user.role };
}

export function createAuthService(repository, tokenOptions = {}) {
  if (!repository || typeof repository.createUser !== 'function') {
    throw new TypeError('A user repository is required.');
  }

  function issueSession(user) {
    return { token: signToken(user, tokenOptions), user: publicUser(user) };
  }

  return Object.freeze({
    async signup(input) {
      requireRecord(input, 'Signup');
      const email = normalizeEmail(input.email);
      const password = requirePassword(input.password);
      const name = normalizeName(input.name, email);
      const role = input.role ?? 'attendee';
      if (!ROLES.has(role)) fail('Role must be attendee, organizer, or staff.');

      if (await repository.getUserByEmail(email)) {
        fail('An account with this email already exists.', 'EMAIL_TAKEN');
      }

      const user = {
        id: newId(),
        email,
        name,
        passwordHash: await hashPassword(password),
        role
      };

      try {
        await repository.createUser(user);
      } catch (error) {
        if (error.code === 'EMAIL_TAKEN') {
          fail('An account with this email already exists.', 'EMAIL_TAKEN');
        }
        throw error;
      }
      return issueSession(user);
    },

    async login(input) {
      requireRecord(input, 'Login');
      const email = normalizeEmail(input.email);
      if (typeof input.password !== 'string') {
        fail('Email or password is incorrect.', 'INVALID_CREDENTIALS');
      }

      const user = await repository.getUserByEmail(email);
      const passwordMatches = user
        ? await verifyPassword(input.password, user.passwordHash)
        : false;
      if (!passwordMatches) {
        fail('Email or password is incorrect.', 'INVALID_CREDENTIALS');
      }
      return issueSession(user);
    },

    async getCurrentUser(userId) {
      const user = await repository.getUserById(userId);
      if (!user) fail('The account for this token no longer exists.', 'UNAUTHENTICATED');
      return publicUser(user);
    }
  });
}