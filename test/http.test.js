import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { mkdtemp, rm, writeFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { DomainError } from '../src/domain/errors.js';
import { createApp, readJson, sendJson } from '../src/http/app.js';
import { Router } from '../src/http/router.js';
import { loadConfig } from '../src/config.js';

async function startTestServer(app) {
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  const address = app.address();
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () => new Promise((resolve, reject) => {
      app.close((error) => error ? reject(error) : resolve());
    })
  };
}

function requestJson(baseUrl, pathname, options = {}) {
  return new Promise((resolve, reject) => {
    const request = http.request(`${baseUrl}${pathname}`, {
      method: options.method ?? 'GET',
      headers: options.headers
    }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => {
        body += chunk;
      });
      response.on('end', () => {
        let parsed;
        try {
          parsed = JSON.parse(body);
        } catch {
          reject(new Error(`Expected JSON but received: ${body}`));
          return;
        }
        resolve({ statusCode: response.statusCode, body: parsed });
      });
    });

    request.on('error', reject);
    if (options.body !== undefined) {
      request.end(options.body);
    } else {
      request.end();
    }
  });
}

test('GET /health makes a real HTTP request and returns ok', async () => {
  const app = createApp();
  const server = await startTestServer(app);

  try {
    const response = await requestJson(server.baseUrl, '/health');
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body, { status: 'ok' });
  } finally {
    await server.close();
  }
});

test('default static root serves frontend files from eventsFrontend-ui', async () => {
  const app = createApp();
  const server = await startTestServer(app);

  try {
    const home = await fetch(`${server.baseUrl}/`);
    assert.equal(home.status, 200);
    const homeMarkup = await home.text();
    assert.match(homeMarkup, /Ticketly/);
    assert.match(homeMarkup, /name="from" type="date"/);
    assert.match(homeMarkup, /name="to" type="date"/);
    assert.match(homeMarkup, /name="maxPriceNaira" type="text" inputmode="decimal"/);
    assert.match(homeMarkup, /name="onlyAvailable" type="checkbox"/);

    const homeScript = await fetch(`${server.baseUrl}/js/pages/home.js`);
    assert.equal(homeScript.status, 200);
    const homeScriptText = await homeScript.text();
    assert.match(homeScriptText, /listEventPage/);
    assert.match(homeScriptText, /loadMoreButton\.addEventListener/);

    const cameraScanner = await fetch(`${server.baseUrl}/js/cameraQrScanner.js`);
    assert.equal(cameraScanner.status, 200);
    assert.match(await cameraScanner.text(), /BarcodeDetector/);
  } finally {
    await server.close();
  }
});

test('unknown /api paths return the common JSON error shape', async () => {
  const app = createApp();
  const server = await startTestServer(app);

  try {
    const response = await requestJson(server.baseUrl, '/api/not-real');
    assert.equal(response.statusCode, 404);
    assert.deepEqual(response.body.error, {
      code: 'NOT_FOUND',
      message: 'The requested API path was not found.'
    });

    test('/api without a trailing slash is also treated as an unknown API path', async () => {
      const app = createApp();
      const server = await startTestServer(app);

      try {
        const response = await requestJson(server.baseUrl, '/api');
        assert.equal(response.statusCode, 404);
        assert.equal(response.body.error.code, 'NOT_FOUND');
      } finally {
        await server.close();
      }
    });
  } finally {
    await server.close();
  }
});

test('bad JSON returns HTTP 400 without a stack trace', async () => {
  const router = new Router();
  router.post('/api/check-json', async (request, response) => {
    const body = await readJson(request);
    sendJson(response, 200, body);
  });

  test('bad JSON is rejected centrally even by an existing route that does not read the body', async () => {
    const app = createApp();
    const server = await startTestServer(app);

    try {
      const response = await requestJson(server.baseUrl, '/health', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{bad'
      });
      assert.equal(response.statusCode, 400);
      assert.equal(response.body.error.code, 'BAD_JSON');
    } finally {
      await server.close();
    }
  });
  const app = createApp({ router });
  const server = await startTestServer(app);

  try {
    const response = await requestJson(server.baseUrl, '/api/check-json', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{bad'
    });

    assert.equal(response.statusCode, 400);
    assert.equal(response.body.error.code, 'BAD_JSON');
    assert.equal('stack' in response.body.error, false);
  } finally {
    await server.close();
  }
});

test('unhandled domain errors never send a stack trace', async () => {
  const router = new Router();
  router.get('/api/domain-error', (_request, _response) => {
    throw new DomainError('The domain rejected the request.', 'INVALID_TRANSITION');
  });
  const app = createApp({ router });
  const server = await startTestServer(app);

  try {
    const response = await requestJson(server.baseUrl, '/api/domain-error');
    assert.equal(response.statusCode, 409);
    assert.equal(response.body.error.code, 'INVALID_TRANSITION');
    assert.equal(response.body.error.message, 'The domain rejected the request.');
  } finally {
    await server.close();
  }
});

test('static files are served and paths outside public are forbidden', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'ticketing-public-'));

  try {
    await writeFile(path.join(directory, 'hello.txt'), 'hello');
    const app = createApp({ publicDir: directory });
    const server = await startTestServer(app);

    try {
      await new Promise((resolve, reject) => {
        const request = http.get(`${server.baseUrl}/hello.txt`, (response) => {
          let body = '';
          response.setEncoding('utf8');
          response.on('data', (chunk) => {
            body += chunk;
          });

          test('static HEAD requests return headers without a body', async () => {
            const directory = await mkdtemp(path.join(tmpdir(), 'ticketing-head-'));

            try {
              await writeFile(path.join(directory, 'hello.txt'), 'hello');
              const app = createApp({ publicDir: directory });
              const server = await startTestServer(app);

              try {
                const response = await new Promise((resolve, reject) => {
                  const request = http.request(`${server.baseUrl}/hello.txt`, { method: 'HEAD' }, resolve);
                  request.on('error', reject);
                  request.end();
                });
                let bytes = 0;
                response.on('data', (chunk) => {
                  bytes += chunk.length;
                });
                await new Promise((resolve) => response.on('end', resolve));

                assert.equal(response.statusCode, 200);
                assert.equal(response.headers['content-length'], '5');
                assert.equal(bytes, 0);
              } finally {
                await server.close();
              }
            } finally {
              await rm(directory, { recursive: true, force: true });
            }
          });

          test('symlinks escaping public are rejected', async () => {
            const directory = await mkdtemp(path.join(tmpdir(), 'ticketing-public-'));
            const outside = await mkdtemp(path.join(tmpdir(), 'ticketing-outside-'));

            try {
              await writeFile(path.join(outside, 'secret.txt'), 'secret');
              try {
                await symlink(path.join(outside, 'secret.txt'), path.join(directory, 'secret.txt'));
              } catch {
                return;
              }

              const app = createApp({ publicDir: directory });
              const server = await startTestServer(app);

              try {
                const response = await requestJson(server.baseUrl, '/secret.txt');
                assert.equal(response.statusCode, 403);
                assert.equal(response.body.error.code, 'FORBIDDEN_PATH');
              } finally {
                await server.close();
              }
            } finally {
              await rm(directory, { recursive: true, force: true });
              await rm(outside, { recursive: true, force: true });
            }
          });
          response.on('end', () => {
            assert.equal(response.statusCode, 200);
            assert.equal(body, 'hello');
            resolve();
          });
        });
        request.on('error', reject);
      });

      const escaped = await requestJson(server.baseUrl, '/%2e%2e%2fpackage.json');
      assert.equal(escaped.statusCode, 403);
      assert.equal(escaped.body.error.code, 'FORBIDDEN_PATH');
    } finally {
      await server.close();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('loadConfig defaults to port 3000 and validates PORT', () => {
  const secret = 'test-secret-with-at-least-thirty-two-characters';
  const ticketSecret = 'different-ticket-secret-with-at-least-32-characters';
  assert.equal(loadConfig({
    AUTH_TOKEN_SECRET: secret,
    TICKET_TOKEN_SECRET: ticketSecret
  }).port, 3000);
  assert.equal(loadConfig({
    PORT: '4400',
    AUTH_TOKEN_SECRET: secret,
    TICKET_TOKEN_SECRET: ticketSecret
  }).port, 4400);
  assert.throws(() => loadConfig({
    PORT: 'nope',
    AUTH_TOKEN_SECRET: secret,
    TICKET_TOKEN_SECRET: ticketSecret
  }), /PORT/);
  assert.throws(() => loadConfig({
    PORT: '0',
    AUTH_TOKEN_SECRET: secret,
    TICKET_TOKEN_SECRET: ticketSecret
  }), /PORT/);
  assert.throws(() => loadConfig({}), /AUTH_TOKEN_SECRET/);
  assert.throws(() => loadConfig({ AUTH_TOKEN_SECRET: secret }), /TICKET_TOKEN_SECRET/);
  assert.throws(() => loadConfig({
    AUTH_TOKEN_SECRET: secret,
    TICKET_TOKEN_SECRET: secret
  }), /different/);
});

test('security headers are applied to API and static responses', async () => {
  const app = createApp();
  const server = await startTestServer(app);

  try {
    const response = await fetch(`${server.baseUrl}/health`);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.equal(response.headers.get('permissions-policy'), 'camera=(self)');
    const policy = response.headers.get('content-security-policy');
    assert.match(policy, /script-src 'self'/);
    assert.doesNotMatch(policy, /unsafe-inline/);

    const staticResponse = await fetch(`${server.baseUrl}/checkin.html`);
    assert.equal(staticResponse.status, 200);
    assert.ok(staticResponse.headers.get('content-security-policy'));
  } finally {
    await server.close();
  }
});

test('login attempts are rate limited per client IP', async () => {
  const app = createApp({ loginRateLimit: 1, rateLimitWindowMs: 60_000 });
  const server = await startTestServer(app);

  try {
    const options = {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({})
    };
    const first = await fetch(`${server.baseUrl}/api/auth/login`, options);
    assert.equal(first.status, 400);

    const second = await fetch(`${server.baseUrl}/api/auth/login`, options);
    assert.equal(second.status, 429);
    assert.equal((await second.json()).error.code, 'RATE_LIMITED');
    assert.ok(Number(second.headers.get('retry-after')) > 0);
  } finally {
    await server.close();
  }
});

test('check-in attempts are rate limited per client IP', async () => {
  const app = createApp({ checkinRateLimit: 1, rateLimitWindowMs: 60_000 });
  const server = await startTestServer(app);

  try {
    const options = {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({})
    };
    const first = await fetch(`${server.baseUrl}/api/checkin`, options);
    assert.equal(first.status, 401);

    const second = await fetch(`${server.baseUrl}/api/checkin`, options);
    assert.equal(second.status, 429);
    assert.equal((await second.json()).error.code, 'RATE_LIMITED');
  } finally {
    await server.close();
  }
});
