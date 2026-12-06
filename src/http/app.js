import http from 'node:http';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DomainError } from '../domain/errors.js';
import { createMemoryRepository } from '../repositories/memory.js';
import { createBookingService } from '../services/bookingService.js';
import { createEventService } from '../services/eventService.js';
import { createAuthService } from '../services/authService.js';
import { createSeatService } from '../services/seatService.js';
import { createWaitlistService } from '../services/waitlistService.js';
import { createCheckinService } from '../services/checkinService.js';
import { createMaintenanceJob } from '../jobs/maintenance.js';
import { systemClock } from '../lib/clock.js';
import { createRateLimiter } from '../lib/rateLimit.js';
import { charge, refund } from '../lib/mockPaymentGateway.js';
import { applySecurityHeaders } from './securityHeaders.js';
import { Router } from './router.js';
import { registerApiRoutes } from './routes.js';
import { openApiDocument } from './openapi.js';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DEFAULT_PUBLIC_DIR = path.join(PROJECT_ROOT, 'eventsFrontend-ui');

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp'
});

const STATUS_BY_CODE = Object.freeze({
  VALIDATION: 400,
  BAD_JSON: 400,
  INVALID_JSON: 400,
  BAD_PATH: 400,
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  FORBIDDEN: 403,
  FORBIDDEN_PATH: 403,
  NOT_FOUND: 404,
  EMAIL_TAKEN: 409,
  INVALID_TRANSITION: 409,
  SOLD_OUT: 409,
  INVALID_STATE: 409,
  ALREADY_CANCELLED: 409,
  WAITLIST_NOT_NEEDED: 409,
  NOT_SOLD_OUT: 409,
  ALREADY_ON_WAITLIST: 409,
  OFFER_EXPIRED: 409,
  BOOKING_EXPIRED: 409,
  EVENT_STARTED: 409,
  REFERENCE_COLLISION: 409,
  INVALID: 400,
  WRONG_EVENT: 409,
  DUPLICATE_SCAN: 409,
  BOOKING_CANCELLED: 409,
  RATE_LIMITED: 429,
  PAYMENT_DECLINED: 402,
  PAYMENT_IDEMPOTENCY_CONFLICT: 409,
  PAYMENT_GATEWAY_ERROR: 502,
  REFUND_GATEWAY_ERROR: 502,
  INVENTORY_ERROR: 500,
  INTERNAL_ERROR: 500
});

function errorCode(error, fallback = 'INTERNAL_ERROR') {
  return error instanceof DomainError && typeof error.code === 'string'
    ? error.code
    : fallback;
}

export function sendJson(response, statusCode, body) {
  const payload = JSON.stringify(body);
  response.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload)
  });
  response.end(payload);
}

export function sendError(response, statusCode, code, message, details) {
  const error = { code, message };
  if (details && typeof details === 'object' && !Array.isArray(details)) {
    Object.assign(error, details);
  }
  sendJson(response, statusCode, {
    error
  });
}

export async function readJson(request) {
  if (Object.prototype.hasOwnProperty.call(request, 'body')) {
    if (request.body === undefined) {
      throw new DomainError('Request body must contain valid JSON.', 'BAD_JSON');
    }
    return request.body;
  }

  let body = '';

  for await (const chunk of request) {
    body += chunk;
  }

  if (body.trim().length === 0) {
    throw new DomainError('Request body must contain valid JSON.', 'BAD_JSON');
  }

  try {
    return JSON.parse(body);
  } catch {
    throw new DomainError('Request body contains invalid JSON.', 'BAD_JSON');
  }
}

async function readJsonBody(request) {
  const contentType = request.headers['content-type'];
  const normalizedContentType = typeof contentType === 'string'
    ? contentType.split(';', 1)[0].trim().toLowerCase()
    : '';

  if (normalizedContentType !== 'application/json') {
    return undefined;
  }

  let body = '';
  for await (const chunk of request) {
    body += chunk;
  }

  if (body.trim().length === 0) {
    return undefined;
  }

  try {
    return JSON.parse(body);
  } catch {
    throw new DomainError('Request body contains invalid JSON.', 'BAD_JSON');
  }
}

function isWithinDirectory(directory, candidate) {
  const relative = path.relative(directory, candidate);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

async function serveStatic(requestUrl, publicDir, response, method) {
  let pathname;

  try {
    const rawPath = String(requestUrl).split('?')[0];
    pathname = decodeURIComponent(rawPath);
  } catch {
    sendError(response, 400, 'BAD_PATH', 'The request path is invalid.');
    return true;
  }

  if (pathname.includes('\0') ||
      pathname.split(/[\\/]+/).includes('..')) {
    sendError(response, 403, 'FORBIDDEN_PATH', 'The requested file is outside the public directory.');
    return true;
  }

  const relativePath = pathname === '/'
    ? 'index.html'
    : pathname.replace(/^[/\\]+/, '');
  const resolvedRoot = path.resolve(publicDir);
  let resolvedFile = path.resolve(resolvedRoot, relativePath);

  if (!isWithinDirectory(resolvedRoot, resolvedFile)) {
    sendError(response, 403, 'FORBIDDEN_PATH', 'The requested file is outside the public directory.');
    return true;
  }

  try {
    if (!path.extname(resolvedFile)) {
      const htmlCandidate = `${resolvedFile}.html`;
      try {
        await stat(htmlCandidate);
        resolvedFile = htmlCandidate;
      } catch {
        // Keep the original path and return 404 below.
      }
    }

    const [realRoot, realFile] = await Promise.all([
      realpath(resolvedRoot),
      realpath(resolvedFile)
    ]);
    if (!isWithinDirectory(realRoot, realFile)) {
      sendError(response, 403, 'FORBIDDEN_PATH', 'The requested file is outside the public directory.');
      return true;
    }

    const fileStats = await stat(realFile);
    if (!fileStats.isFile()) {
      throw new Error('Not a file');
    }

    response.writeHead(200, {
      'content-type': MIME_TYPES[path.extname(realFile).toLowerCase()] ?? 'application/octet-stream',
      'content-length': fileStats.size
    });
    if (method === 'HEAD') {
      response.end();
      return true;
    }

    const stream = createReadStream(realFile);
    stream.on('error', () => {
      if (!response.headersSent) {
        sendError(response, 500, 'INTERNAL_ERROR', 'An unexpected error occurred.');
      } else {
        response.destroy();
      }
    });
    stream.pipe(response);
  } catch {
    sendError(response, 404, 'NOT_FOUND', 'The requested file was not found.');
  }

  return true;
}

export function createApp(options = {}) {
  const publicDir = path.resolve(options.publicDir ?? DEFAULT_PUBLIC_DIR);
  const router = options.router instanceof Router ? options.router : new Router();
  const repository = options.repository ?? createMemoryRepository();
  const paymentGateway = options.paymentGateway ?? { charge, refund };
  const clock = options.clock ?? systemClock;
  if (options.ticketTokenSecret && options.tokenSecret &&
      options.ticketTokenSecret === options.tokenSecret) {
    throw new Error('Ticket-token and login-token secrets must be different.');
  }
  const checkinService = createCheckinService(repository, {
    secret: options.ticketTokenSecret,
    clock
  });
  const rateLimitWindowMs = options.rateLimitWindowMs ?? 60_000;
  const loginRateLimiter = createRateLimiter({
    limit: options.loginRateLimit ?? 10,
    windowMs: rateLimitWindowMs,
    clock
  });
  const checkinRateLimiter = createRateLimiter({
    limit: options.checkinRateLimit ?? 30,
    windowMs: rateLimitWindowMs,
    clock
  });
  const routeRateLimiters = new Map([
    ['POST /api/auth/login', loginRateLimiter],
    ['POST /api/checkin', checkinRateLimiter]
  ]);
  const waitlistService = createWaitlistService(repository, {
    clock,
    offerDurationMs: options.offerDurationMs,
    bookingHoldMs: options.bookingHoldMs
  });
  const seatService = createSeatService(repository, waitlistService, { clock });
  const bookingService = createBookingService(repository, paymentGateway, {
    clock,
    seatService,
    holdDurationMs: options.bookingHoldMs
  });
  const maintenance = createMaintenanceJob({ repository, bookingService, waitlistService, clock });
  const tokenOptions = {
    secret: options.tokenSecret,
    expiresInSeconds: options.tokenExpiresInSeconds,
    nowSeconds: options.tokenNowSeconds
  };
  const eventService = createEventService(repository);
  const authService = createAuthService(repository, tokenOptions);

  router.get('/health', (_request, response) => {
    sendJson(response, 200, { status: 'ok' });
  });
  router.get('/openapi.json', (_request, response) => {
    sendJson(response, 200, openApiDocument);
  });
  registerApiRoutes(
    router,
    eventService,
    bookingService,
    authService,
    waitlistService,
    sendJson,
    tokenOptions,
    checkinService
  );

  const server = http.createServer(async (request, response) => {
    applySecurityHeaders(response);
    try {
      let requestUrl;
      try {
        requestUrl = new URL(request.url ?? '/', 'http://localhost');
      } catch {
        throw new DomainError('The request path is invalid.', 'BAD_PATH');
      }

      const method = request.method ?? 'GET';
      const limiter = routeRateLimiters.get(`${method} ${requestUrl.pathname}`);
      if (limiter) {
        const address = request.socket && request.socket.remoteAddress
          ? request.socket.remoteAddress
          : 'unknown';
        const result = limiter.consume(address);
        if (!result.allowed) {
          response.setHeader('retry-after', String(Math.max(1, Math.ceil(result.retryAfterMs / 1000))));
          sendError(response, 429, 'RATE_LIMITED', 'Too many attempts. Please try again later.');
          return;
        }
      }

      const parsedBody = await readJsonBody(request);
      if (parsedBody !== undefined) {
        request.body = parsedBody;
      }

      const match = router.match(method, requestUrl.pathname);

      if (match) {
        await match.handler(request, response, match.params);
        return;
      }

      if (requestUrl.pathname === '/api' || requestUrl.pathname.startsWith('/api/')) {
        sendError(response, 404, 'NOT_FOUND', 'The requested API path was not found.');
        return;
      }

      if (request.method === 'GET' || request.method === 'HEAD') {
        await serveStatic(request.url ?? '/', publicDir, response, request.method);
        return;
      }

      sendError(response, 404, 'NOT_FOUND', 'The requested route was not found.');
    } catch (error) {
      const code = errorCode(error);
      const statusCode = STATUS_BY_CODE[code] ?? 500;
      if (response.headersSent) {
        response.destroy();
        return;
      }

      sendError(
        response,
        statusCode,
        code,
        statusCode === 500 ? 'An internal server error occurred.' : error.message,
        error instanceof DomainError ? error.details : undefined
      );
    }
  });

  const maintenanceIntervalMs = options.maintenanceIntervalMs ?? 30_000;
  if (options.runMaintenance !== false) {
    const timer = setInterval(() => {
      maintenance.run().catch((error) => {
        console.error('Booking maintenance failed:', error);
      });
    }, maintenanceIntervalMs);
    timer.unref();
    server.on('close', () => clearInterval(timer));
  }
  return server;
}
