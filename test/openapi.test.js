import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { createApp } from '../src/http/app.js';
import { openApiDocument } from '../src/http/openapi.js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function startTestServer() {
  const server = createApp();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    })
  };
}

function operationEntries(paths) {
  return Object.entries(paths).flatMap(([route, pathItem]) =>
    Object.keys(pathItem)
      .filter((method) => ['get', 'post', 'put', 'patch', 'delete'].includes(method))
      .map((method) => `${method.toUpperCase()} ${route}`)
  );
}

function postmanRequests(items) {
  return items.flatMap((item) => {
    if (item.request) return [item.request];
    return postmanRequests(item.item ?? []);
  });
}

function routeMatches(template, pathname) {
  const templateParts = template.split('/');
  const requestParts = pathname.split('/');
  return templateParts.length === requestParts.length &&
    templateParts.every((part, index) =>
      (part.startsWith('{') && part.endsWith('}')) || part === requestParts[index]
    );
}

test('docs page and interactive client are served from the default public directory', async () => {
  const server = await startTestServer();

  try {
    const docsResponse = await fetch(`${server.baseUrl}/docs`);
    assert.equal(docsResponse.status, 200);
    assert.match(docsResponse.headers.get('content-type'), /text\/html/);
    assert.match(await docsResponse.text(), /API reference \| Ticketly/);

    const scriptResponse = await fetch(`${server.baseUrl}/js/apiDocs.js`);
    assert.equal(scriptResponse.status, 200);
    assert.match(await scriptResponse.text(), /Requests can only be sent to this Ticketly server/);
  } finally {
    await server.close();
  }
});

test('GET /openapi.json serves the canonical OpenAPI document', async () => {
  const server = await startTestServer();

  try {
    const response = await fetch(`${server.baseUrl}/openapi.json`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /application\/json/);
    assert.deepEqual(await response.json(), openApiDocument);
  } finally {
    await server.close();
  }
});

test('OpenAPI documents paginated search, optional draft-preview auth, names, and payment attempts', () => {
  const searchPage = openApiDocument.paths['/api/events/page'].get;
  assert.deepEqual(searchPage.responses[200].content['application/json'].schema, {
    $ref: '#/components/schemas/EventPage'
  });
  assert.ok(searchPage.parameters.some((parameter) => parameter.name === 'limit'));
  assert.ok(searchPage.parameters.some((parameter) => parameter.name === 'offset'));
  assert.deepEqual(openApiDocument.paths['/api/events/{id}'].get.security, [
    {},
    { bearerAuth: [] }
  ]);
  assert.ok(openApiDocument.components.schemas.User.required.includes('name'));
  assert.ok(openApiDocument.components.schemas.SignupInput.properties.name);
  assert.ok(openApiDocument.components.schemas.PaymentInput.oneOf.some((schema) =>
    schema.required.includes('idempotencyKey')
  ));
});

test('generated OpenAPI JSON is synchronized with its source', async () => {
  const generated = JSON.parse(await readFile(
    path.join(projectRoot, 'docs', 'openapi.json'),
    'utf8'
  ));
  assert.deepEqual(generated, openApiDocument);
});

test('Hoppscotch Postman imports cover every documented API operation without secrets', async () => {
  const collectionPath = path.join(
    projectRoot,
    'docs',
    'hoppscotch',
    'ticketly.collection.json'
  );
  const environmentPath = path.join(
    projectRoot,
    'docs',
    'hoppscotch',
    'local.environment.json'
  );
  const [collectionText, environmentText] = await Promise.all([
    readFile(collectionPath, 'utf8'),
    readFile(environmentPath, 'utf8')
  ]);
  const collection = JSON.parse(collectionText);
  const environment = JSON.parse(environmentText);
  const requests = postmanRequests(collection.item);
  const expectedOperations = operationEntries(openApiDocument.paths);
  const coveredOperations = new Set();

  for (const request of requests) {
    assert.equal(typeof request.url, 'string');
    const expandedUrl = request.url
      .replace('{{baseUrl}}', 'http://localhost:3000')
      .replace(/\{\{[^{}]+\}\}/g, 'placeholder');
    const pathname = decodeURIComponent(new URL(expandedUrl).pathname);
    const matchingRoute = Object.keys(openApiDocument.paths).find((route) =>
      openApiDocument.paths[route][request.method.toLowerCase()] &&
      routeMatches(route, pathname)
    );
    assert.ok(matchingRoute, `No OpenAPI route for ${request.method} ${pathname}`);
    coveredOperations.add(`${request.method} ${matchingRoute}`);
  }

  assert.deepEqual([...coveredOperations].sort(), expectedOperations.sort());
  assert.equal(collection.info.schema, 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json');
  assert.equal(environment.name, 'Ticketly Local');

  const environmentValues = new Map(environment.values.map(({ key, value }) => [key, value]));
  for (const tokenName of ['organizerToken', 'attendeeToken', 'staffToken', 'ticketCode']) {
    assert.equal(environmentValues.get(tokenName), '');
  }
  assert.equal(environmentValues.get('baseUrl'), 'http://localhost:3000');
  assert.doesNotMatch(collectionText + environmentText, /AUTH_TOKEN_SECRET=|TICKET_TOKEN_SECRET=/);
});
