const operationSelect = document.querySelector('#operation');
const pathInput = document.querySelector('#request-path');
const tokenInput = document.querySelector('#bearer-token');
const bodyInput = document.querySelector('#request-body');
const requestForm = document.querySelector('#request-form');
const sendButton = document.querySelector('#send-request');
const descriptionElement = document.querySelector('#operation-description');
const operationDetailsElement = document.querySelector('#operation-details');
const outputElement = document.querySelector('#response-output');
const operationsList = document.querySelector('#operations-list');
const titleElement = document.querySelector('#api-title');
const apiDescriptionElement = document.querySelector('#api-description');

function showOutput(message) {
  outputElement.textContent = message;
}

function getSelectedOperation(operations) {
  const index = Number(operationSelect.value);
  return Number.isInteger(index) ? operations[index] : undefined;
}

function renderOperationList(operations) {
  operationsList.replaceChildren();

  for (const operation of operations) {
    const item = document.createElement('li');
    const method = document.createElement('span');
    const path = document.createElement('code');
    const summary = document.createElement('span');

    method.className = 'api-docs-method';
    method.textContent = operation.method;
    path.className = 'api-docs-path';
    path.textContent = operation.path;
    summary.className = 'api-docs-summary';
    summary.textContent = operation.summary;
    item.append(method, path, summary);
    operationsList.append(item);
  }
}

function resolveReference(reference, spec) {
  if (typeof reference !== 'string' || !reference.startsWith('#/')) return undefined;
  return reference.slice(2).split('/').map((part) =>
    part.replaceAll('~1', '/').replaceAll('~0', '~')
  ).reduce((value, key) => value?.[key], spec);
}

function expandReferences(value, spec, ancestors = new Set()) {
  if (Array.isArray(value)) {
    return value.map((item) => expandReferences(item, spec, ancestors));
  }
  if (!value || typeof value !== 'object') return value;
  if (typeof value.$ref === 'string') {
    if (ancestors.has(value.$ref)) return { description: 'Circular schema reference omitted.' };
    const referenced = resolveReference(value.$ref, spec);
    if (!referenced) return value;
    const nextAncestors = new Set(ancestors);
    nextAncestors.add(value.$ref);
    return expandReferences(referenced, spec, nextAncestors);
  }
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [
    key,
    expandReferences(child, spec, ancestors)
  ]));
}

function operationDetails(operation, spec) {
  const sections = [];
  if (operation.parameters?.length) {
    const parameters = operation.parameters.map((parameter) => {
      const required = parameter.required ? 'required' : 'optional';
      const schema = JSON.stringify(expandReferences(parameter.schema, spec));
      return `- ${parameter.in} ${parameter.name} (${required}; ${schema}): ${parameter.description ?? ''}`;
    });
    sections.push(`Parameters:\n${parameters.join('\n')}`);
  }

  const requestSchema = operation.requestBody?.content?.['application/json']?.schema;
  if (requestSchema) {
    sections.push(`JSON request body:\n${JSON.stringify(expandReferences(requestSchema, spec), null, 2)}`);
  }

  const responses = Object.entries(operation.responses ?? {}).map(([status, value]) => {
    const response = expandReferences(value, spec);
    const schema = response.content?.['application/json']?.schema;
    return [
      `- HTTP ${status}: ${response.description ?? 'Response'}`,
      schema ? JSON.stringify(schema, null, 2) : null
    ].filter(Boolean).join('\n');
  });
  if (responses.length) sections.push(`Responses:\n${responses.join('\n')}`);

  const optionalAuthentication = operation.security?.some((requirements) =>
    Object.keys(requirements).length === 0
  );
  if (optionalAuthentication) {
    sections.unshift('Authentication: optional bearer token; required for owner-only draft previews.');
  } else if (operation.security?.length) {
    sections.unshift('Authentication: bearer token required.');
  } else {
    sections.unshift('Authentication: none.');
  }
  return sections.join('\n\n');
}

function describeOperation(operation, spec) {
  const role = operation.description ?? '';
  const request = operation.requestBody
    ? ' This operation accepts a JSON request body.'
    : '';
  descriptionElement.textContent = `${role}${request}`.trim();
  operationDetailsElement.textContent = operationDetails(operation, spec);
}

function populateOperations(spec) {
  const operations = Object.entries(spec.paths).flatMap(([path, pathItem]) =>
    Object.entries(pathItem)
      .filter(([method]) => ['get', 'post', 'put', 'patch', 'delete'].includes(method))
      .map(([method, details]) => ({
        method: method.toUpperCase(),
        path,
        summary: details.summary ?? 'API operation',
        description: details.description ?? '',
        requestBody: details.requestBody,
        parameters: details.parameters,
        responses: details.responses,
        security: details.security
      }))
  );

  if (operations.length === 0) {
    throw new Error('The OpenAPI document does not contain any operations.');
  }

  operationSelect.replaceChildren();
  operations.forEach((operation, index) => {
    const option = document.createElement('option');
    option.value = String(index);
    option.textContent = `${operation.method} ${operation.path} - ${operation.summary}`;
    operationSelect.append(option);
  });

  operationSelect.disabled = false;
  sendButton.disabled = false;
  pathInput.value = operations[0].path;
  describeOperation(operations[0], spec);
  operationSelect.addEventListener('change', () => {
    const selected = getSelectedOperation(operations);
    if (!selected) return;
    pathInput.value = selected.path;
    describeOperation(selected, spec);
  });

  renderOperationList(operations);
  requestForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const selected = getSelectedOperation(operations);
    if (!selected) {
      showOutput('Select an API operation first.');
      return;
    }

    const requestPath = pathInput.value.trim();
    if (!requestPath.startsWith('/') || requestPath.startsWith('//')) {
      showOutput('Enter a path beginning with a single slash, such as /api/events.');
      return;
    }
    if (/[{}]/.test(requestPath)) {
      showOutput('Replace path placeholders such as {id} with actual values before sending.');
      return;
    }

    let url;
    try {
      url = new URL(requestPath, window.location.origin);
    } catch {
      showOutput('The request path is not a valid URL path.');
      return;
    }
    if (url.origin !== window.location.origin) {
      showOutput('Requests can only be sent to this Ticketly server.');
      return;
    }

    const requestBody = bodyInput.value.trim();
    if (requestBody && ['GET', 'HEAD'].includes(selected.method)) {
      showOutput(`${selected.method} requests cannot include a request body.`);
      return;
    }

    const headers = { accept: 'application/json' };
    const token = tokenInput.value.trim();
    if (token) headers.authorization = `Bearer ${token}`;
    if (requestBody) headers['content-type'] = 'application/json';

    sendButton.disabled = true;
    showOutput('Sending request...');
    try {
      const response = await fetch(`${url.pathname}${url.search}`, {
        method: selected.method,
        headers,
        ...(requestBody ? { body: requestBody } : {})
      });
      const responseText = await response.text();
      showOutput(`${response.status} ${response.statusText}\n${responseText}`);
    } catch (error) {
      showOutput(`Request failed: ${error.message}`);
    } finally {
      sendButton.disabled = false;
    }
  });

  return operations;
}

async function loadApiReference() {
  const response = await fetch('/openapi.json');
  if (!response.ok) {
    throw new Error(`Could not load the OpenAPI document (HTTP ${response.status}).`);
  }
  const spec = await response.json();
  titleElement.textContent = spec.info?.title ?? 'API reference';
  apiDescriptionElement.textContent = spec.info?.description ?? '';
  populateOperations(spec);
  showOutput('Choose an operation, provide any required values, then send the request.');
}

loadApiReference().catch((error) => {
  operationSelect.replaceChildren();
  operationSelect.add(new Option('API reference unavailable', ''));
  operationSelect.disabled = true;
  sendButton.disabled = true;
  operationsList.replaceChildren();
  const item = document.createElement('li');
  item.textContent = error.message;
  operationsList.append(item);
  showOutput(error.message);
});
