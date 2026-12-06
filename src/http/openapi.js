const schemaRef = (name) => ({ $ref: `#/components/schemas/${name}` });

const errorResponseNames = Object.freeze({
  400: 'BadRequest',
  401: 'Unauthenticated',
  402: 'PaymentDeclined',
  403: 'Forbidden',
  404: 'NotFound',
  409: 'Conflict',
  429: 'RateLimited',
  500: 'InternalError',
  502: 'GatewayError'
});

function operation({
  summary,
  description,
  authenticated = false,
  role,
  parameters = [],
  requestSchema,
  successCode = 200,
  successDescription,
  responseSchema,
  optionalAuthentication = false,
  errors = []
}) {
  const operationDescription = [
    description,
    role ? `Requires the ${role} role.` : null
  ].filter(Boolean).join(' ');
  const responses = {
    [successCode]: {
      description: successDescription,
      ...(responseSchema
        ? { content: { 'application/json': { schema: responseSchema } } }
        : {})
    }
  };

  for (const status of errors) {
    const responseName = errorResponseNames[status];
    if (!responseName) {
      throw new TypeError(`No OpenAPI error response is defined for HTTP ${status}.`);
    }
    responses[status] = { $ref: `#/components/responses/${responseName}` };
  }

  return {
    summary,
    ...(operationDescription ? { description: operationDescription } : {}),
    security: authenticated
      ? [{ bearerAuth: [] }]
      : optionalAuthentication
        ? [{}, { bearerAuth: [] }]
        : [],
    ...(parameters.length > 0 ? { parameters } : {}),
    ...(requestSchema
      ? {
          requestBody: {
            required: true,
            content: {
              'application/json': { schema: requestSchema }
            }
          }
        }
      : {}),
    responses
  };
}

function pathParameter(name, description) {
  return {
    in: 'path',
    name,
    required: true,
    description,
    schema: { type: 'string', minLength: 1 }
  };
}

function queryParameter(name, description, schema) {
  return {
    in: 'query',
    name,
    description,
    required: false,
    schema
  };
}

function jsonResponse(description, schema) {
  return {
    description,
    content: { 'application/json': { schema } }
  };
}

const eventId = pathParameter('id', 'Event identifier.');
const bookingReference = pathParameter('reference', 'Booking reference.');
const waitlistId = pathParameter('id', 'Waitlist entry identifier.');
const tierId = pathParameter('tierId', 'Ticket tier identifier.');
const eventSearchParameters = [
  queryParameter('q', 'Search text in event titles and venues.', { type: 'string' }),
  queryParameter('city', 'City to match.', { type: 'string' }),
  queryParameter('from', 'Earliest event date, inclusive (YYYY-MM-DD).', {
    type: 'string',
    format: 'date'
  }),
  queryParameter('to', 'Latest event date, inclusive (YYYY-MM-DD).', {
    type: 'string',
    format: 'date'
  }),
  queryParameter('maxPriceCents', 'Maximum ticket price in whole cents.', {
    type: 'integer',
    minimum: 0
  }),
  queryParameter('onlyAvailable', 'When true, include only events with available tickets.', {
    type: 'boolean'
  }),
  queryParameter('sortBy', 'Sort order.', {
    type: 'string',
    enum: ['date', 'price', 'availability']
  })
];

export const openApiDocument = {
  openapi: '3.1.0',
  info: {
    title: 'Ticketly API',
    version: '0.1.0',
    description: 'HTTP API for event discovery, ticketing, waitlists, and staff check-in.'
  },
  servers: [{ url: '/', description: 'The current Ticketly server.' }],
  tags: [
    { name: 'Health' },
    { name: 'Authentication' },
    { name: 'Events' },
    { name: 'Organizer' },
    { name: 'Bookings' },
    { name: 'Waitlist' },
    { name: 'Check-in' }
  ],
  paths: {
    '/health': {
      get: operation({
        summary: 'Check server health',
        successDescription: 'The server is healthy.',
        responseSchema: schemaRef('Health'),
        errors: [500]
      })
    },
    '/api/auth/signup': {
      post: operation({
        summary: 'Create an account',
        description: 'Accepts an optional display name; when omitted, it defaults to the normalized email.',
        requestSchema: schemaRef('SignupInput'),
        successCode: 201,
        successDescription: 'Account created and session issued.',
        responseSchema: schemaRef('Session'),
        errors: [400, 409, 500]
      })
    },
    '/api/auth/login': {
      post: operation({
        summary: 'Log in',
        requestSchema: schemaRef('LoginInput'),
        successDescription: 'Session issued.',
        responseSchema: schemaRef('Session'),
        errors: [400, 401, 429, 500]
      })
    },
    '/api/auth/me': {
      get: operation({
        summary: 'Get the current account',
        authenticated: true,
        successDescription: 'Public account details.',
        responseSchema: schemaRef('User'),
        errors: [401, 500]
      })
    },
    '/api/organizer/events': {
      get: operation({
        summary: "List the organizer's events",
        authenticated: true,
        role: 'organizer',
        successDescription: 'Events owned by the authenticated organizer, including tiers.',
        responseSchema: { type: 'array', items: schemaRef('Event') },
        errors: [401, 403, 500]
      })
    },
    '/api/organizer/events/{id}/bookings': {
      get: operation({
        summary: 'List bookings for an organizer-owned event',
        authenticated: true,
        role: 'organizer',
        parameters: [eventId],
        successDescription: 'Booking summaries for the event.',
        responseSchema: { type: 'array', items: schemaRef('OrganizerBooking') },
        errors: [401, 403, 404, 500]
      })
    },
    '/api/events': {
      get: operation({
        summary: 'Search published events',
        parameters: eventSearchParameters,
        successDescription: 'The full matching published-event array, including ticket tiers; use /api/events/page for pagination.',
        responseSchema: { type: 'array', items: schemaRef('Event') },
        errors: [400, 500]
      }),
      post: operation({
        summary: 'Create an event',
        authenticated: true,
        role: 'organizer',
        requestSchema: schemaRef('CreateEventInput'),
        successCode: 201,
        successDescription: 'Draft event created.',
        responseSchema: schemaRef('Event'),
        errors: [400, 401, 403, 500]
      })
    },
    '/api/events/page': {
      get: operation({
        summary: 'Search a page of published events',
        description: 'Uses SQLite filtering and stable ordering before applying the page window.',
        parameters: [
          ...eventSearchParameters,
          queryParameter('limit', 'Page size from 1 to 100; defaults to 20.', {
            type: 'integer',
            minimum: 1,
            maximum: 100,
            default: 20
          }),
          queryParameter('offset', 'Number of matching events to skip; defaults to 0.', {
            type: 'integer',
            minimum: 0,
            default: 0
          })
        ],
        successDescription: 'Page of matching published events and the total matching count.',
        responseSchema: schemaRef('EventPage'),
        errors: [400, 500]
      })
    },
    '/api/events/{id}': {
      get: operation({
        summary: 'Get a published event or owner-only draft preview',
        description: 'Published events are public. A draft is visible only to its owning organizer.',
        optionalAuthentication: true,
        parameters: [eventId],
        successDescription: 'Published event details or an owner-authorized draft preview, including tiers.',
        responseSchema: schemaRef('Event'),
        errors: [400, 401, 404, 500]
      }),
      patch: operation({
        summary: 'Update an event',
        authenticated: true,
        role: 'organizer',
        parameters: [eventId],
        requestSchema: schemaRef('UpdateEventInput'),
        successDescription: 'Updated event.',
        responseSchema: schemaRef('Event'),
        errors: [400, 401, 403, 404, 500]
      })
    },
    '/api/events/{id}/tiers': {
      post: operation({
        summary: 'Add a ticket tier',
        authenticated: true,
        role: 'organizer',
        parameters: [eventId],
        requestSchema: schemaRef('CreateTierInput'),
        successCode: 201,
        successDescription: 'Ticket tier created.',
        responseSchema: schemaRef('TicketTier'),
        errors: [400, 401, 403, 404, 500]
      })
    },
    '/api/events/{id}/tiers/{tierId}': {
      patch: operation({
        summary: 'Update a ticket tier',
        authenticated: true,
        role: 'organizer',
        parameters: [eventId, tierId],
        requestSchema: schemaRef('UpdateTierInput'),
        successDescription: 'Updated ticket tier.',
        responseSchema: schemaRef('TicketTier'),
        errors: [400, 401, 403, 404, 409, 500]
      })
    },
    '/api/events/{id}/publish': {
      post: operation({
        summary: 'Publish an event',
        authenticated: true,
        role: 'organizer',
        parameters: [eventId],
        successDescription: 'Published event.',
        responseSchema: schemaRef('Event'),
        errors: [401, 403, 404, 409, 500]
      })
    },
    '/api/events/{id}/unpublish': {
      post: operation({
        summary: 'Unpublish an event',
        authenticated: true,
        role: 'organizer',
        parameters: [eventId],
        successDescription: 'Unpublished event.',
        responseSchema: schemaRef('Event'),
        errors: [401, 403, 404, 500]
      })
    },
    '/api/bookings': {
      get: operation({
        summary: "List the attendee's bookings",
        authenticated: true,
        role: 'attendee',
        successDescription: 'Bookings owned by the authenticated attendee.',
        responseSchema: { type: 'array', items: schemaRef('Booking') },
        errors: [401, 403, 500]
      }),
      post: operation({
        summary: 'Create a ticket booking',
        authenticated: true,
        role: 'attendee',
        requestSchema: schemaRef('CreateBookingInput'),
        successCode: 201,
        successDescription: 'Pending booking with a temporary inventory hold.',
        responseSchema: schemaRef('Booking'),
        errors: [400, 401, 403, 404, 409, 500]
      })
    },
    '/api/bookings/{reference}': {
      get: operation({
        summary: 'Get an attendee-owned booking',
        authenticated: true,
        role: 'attendee',
        parameters: [bookingReference],
        successDescription: 'Booking details.',
        responseSchema: schemaRef('Booking'),
        errors: [400, 401, 403, 404, 500]
      })
    },
    '/api/bookings/{reference}/cancellation-quote': {
      get: operation({
        summary: 'Get a booking cancellation quote',
        authenticated: true,
        role: 'attendee',
        parameters: [bookingReference],
        successDescription: 'Estimated refund in whole cents.',
        responseSchema: schemaRef('CancellationQuote'),
        errors: [401, 403, 404, 409, 500]
      })
    },
    '/api/bookings/{reference}/pay': {
      post: operation({
        summary: 'Pay for a pending booking',
        description: 'Use tok_success or tok_declined with a unique idempotency key. Legacy decline requests remain supported. No card numbers are accepted.',
        authenticated: true,
        role: 'attendee',
        parameters: [bookingReference],
        requestSchema: schemaRef('PaymentInput'),
        successDescription: 'Paid booking.',
        responseSchema: schemaRef('Booking'),
        errors: [400, 401, 402, 403, 404, 409, 500, 502]
      })
    },
    '/api/bookings/{reference}/cancel': {
      post: operation({
        summary: 'Cancel an attendee-owned booking',
        authenticated: true,
        role: 'attendee',
        parameters: [bookingReference],
        successDescription: 'Cancelled or refunded booking.',
        responseSchema: schemaRef('Booking'),
        errors: [401, 403, 404, 409, 500, 502]
      })
    },
    '/api/waitlist': {
      post: operation({
        summary: 'Join a sold-out ticket tier waitlist',
        authenticated: true,
        role: 'attendee',
        requestSchema: schemaRef('JoinWaitlistInput'),
        successCode: 201,
        successDescription: 'Waitlist entry created.',
        responseSchema: schemaRef('WaitlistEntry'),
        errors: [400, 401, 403, 404, 409, 500]
      })
    },
    '/api/waitlist/offers': {
      get: operation({
        summary: "List the attendee's waitlist offers",
        authenticated: true,
        role: 'attendee',
        successDescription: 'Active or historical offers for the authenticated attendee.',
        responseSchema: { type: 'array', items: schemaRef('WaitlistEntry') },
        errors: [401, 403, 500]
      })
    },
    '/api/waitlist/{id}/accept': {
      post: operation({
        summary: 'Accept a waitlist offer',
        authenticated: true,
        role: 'attendee',
        parameters: [waitlistId],
        successCode: 201,
        successDescription: 'Pending booking created from the offer.',
        responseSchema: schemaRef('Booking'),
        errors: [400, 401, 403, 404, 409, 500]
      })
    },
    '/api/checkin': {
      post: operation({
        summary: 'Check in a ticket',
        authenticated: true,
        role: 'staff',
        requestSchema: schemaRef('CheckinInput'),
        successDescription: 'Ticket checked in.',
        responseSchema: schemaRef('CheckinResult'),
        errors: [400, 401, 403, 409, 429, 500]
      })
    }
  },
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT'
      }
    },
    responses: {
      BadRequest: {
        description: 'Invalid input. The response body contains the API error envelope.',
        content: { 'application/json': { schema: schemaRef('ApiErrorEnvelope') } }
      },
      Unauthenticated: {
        description: 'A valid bearer token is required or credentials are invalid.',
        content: { 'application/json': { schema: schemaRef('ApiErrorEnvelope') } }
      },
      PaymentDeclined: {
        description: 'The mock payment was declined.',
        content: { 'application/json': { schema: schemaRef('ApiErrorEnvelope') } }
      },
      Forbidden: {
        description: 'The account lacks the required role or resource ownership.',
        content: { 'application/json': { schema: schemaRef('ApiErrorEnvelope') } }
      },
      NotFound: {
        description: 'The requested resource was not found.',
        content: { 'application/json': { schema: schemaRef('ApiErrorEnvelope') } }
      },
      Conflict: {
        description: 'The request conflicts with resource state or ticket availability.',
        content: { 'application/json': { schema: schemaRef('ApiErrorEnvelope') } }
      },
      RateLimited: {
        description: 'The request rate limit was exceeded.',
        content: { 'application/json': { schema: schemaRef('ApiErrorEnvelope') } }
      },
      InternalError: {
        description: 'An unexpected server-side error occurred.',
        content: { 'application/json': { schema: schemaRef('ApiErrorEnvelope') } }
      },
      GatewayError: {
        description: 'The mock payment or refund gateway failed.',
        content: { 'application/json': { schema: schemaRef('ApiErrorEnvelope') } }
      }
    },
    schemas: {
      ApiErrorEnvelope: {
        type: 'object',
        required: ['error'],
        properties: {
          error: {
            type: 'object',
            required: ['code', 'message'],
            properties: {
              code: { type: 'string' },
              message: { type: 'string' },
              checkedInAt: { type: ['string', 'null'], format: 'date-time' }
            },
            additionalProperties: true
          }
        }
      },
      Health: {
        type: 'object',
        required: ['status'],
        properties: { status: { type: 'string', const: 'ok' } }
      },
      User: {
        type: 'object',
        required: ['id', 'name', 'email', 'role'],
        properties: {
          id: { type: 'string' },
          name: { type: 'string', maxLength: 100 },
          email: { type: 'string', format: 'email' },
          role: { type: 'string', enum: ['attendee', 'organizer', 'staff'] }
        }
      },
      Session: {
        type: 'object',
        required: ['token', 'user'],
        properties: {
          token: { type: 'string' },
          user: schemaRef('User')
        }
      },
      SignupInput: {
        type: 'object',
        required: ['email', 'password'],
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 100 },
          email: { type: 'string', format: 'email' },
          password: { type: 'string', minLength: 8 },
          role: {
            type: 'string',
            enum: ['attendee', 'organizer', 'staff'],
            default: 'attendee'
          }
        },
        additionalProperties: true
      },
      LoginInput: {
        type: 'object',
        required: ['email', 'password'],
        properties: {
          email: { type: 'string', format: 'email' },
          password: { type: 'string' }
        },
        additionalProperties: true
      },
      Event: {
        type: 'object',
        required: ['id', 'organizerId', 'title', 'city', 'venue', 'date', 'status', 'published'],
        properties: {
          id: { type: 'string' },
          organizerId: { type: 'string' },
          title: { type: 'string' },
          city: { type: 'string' },
          venue: { type: 'string' },
          date: {
            type: 'string',
            description: 'ISO date or ISO date-time.'
          },
          status: { type: 'string', enum: ['draft', 'published'] },
          published: { type: 'boolean' },
          tiers: { type: 'array', items: schemaRef('TicketTier') }
        },
        additionalProperties: true
      },
      EventPage: {
        type: 'object',
        required: ['events', 'total', 'limit', 'offset'],
        properties: {
          events: { type: 'array', items: schemaRef('Event') },
          total: { type: 'integer', minimum: 0 },
          limit: { type: 'integer', minimum: 1, maximum: 100 },
          offset: { type: 'integer', minimum: 0 }
        }
      },
      CreateEventInput: {
        type: 'object',
        required: ['title', 'city', 'venue', 'date'],
        properties: {
          title: { type: 'string', minLength: 1 },
          city: { type: 'string', minLength: 1 },
          venue: { type: 'string', minLength: 1 },
          date: { type: 'string', description: 'Valid ISO date or ISO date-time.' }
        },
        additionalProperties: true
      },
      UpdateEventInput: {
        type: 'object',
        minProperties: 1,
        properties: {
          title: { type: 'string', minLength: 1 },
          city: { type: 'string', minLength: 1 },
          venue: { type: 'string', minLength: 1 },
          date: { type: 'string', description: 'Valid ISO date or ISO date-time.' }
        },
        additionalProperties: false
      },
      TicketTier: {
        type: 'object',
        required: ['id', 'eventId', 'name', 'priceCents', 'capacity', 'sold', 'seatsLeft'],
        properties: {
          id: { type: 'string' },
          eventId: { type: 'string' },
          name: { type: 'string' },
          priceCents: { type: 'integer', minimum: 0 },
          capacity: { type: 'integer', minimum: 1 },
          sold: { type: 'integer', minimum: 0 },
          seatsLeft: { type: 'integer', minimum: 0 }
        }
      },
      CreateTierInput: {
        type: 'object',
        required: ['name', 'priceCents', 'capacity'],
        properties: {
          name: { type: 'string', minLength: 1 },
          priceCents: { type: 'integer', minimum: 0 },
          capacity: { type: 'integer', minimum: 1 }
        },
        additionalProperties: true
      },
      UpdateTierInput: {
        type: 'object',
        minProperties: 1,
        properties: {
          name: { type: 'string', minLength: 1 },
          priceCents: { type: 'integer', minimum: 0 },
          capacity: { type: 'integer', minimum: 1 }
        },
        additionalProperties: false
      },
      CreateBookingInput: {
        type: 'object',
        required: ['eventId', 'tierId', 'quantity'],
        properties: {
          eventId: { type: 'string', minLength: 1 },
          tierId: { type: 'string', minLength: 1 },
          quantity: { type: 'integer', minimum: 1, maximum: 10 }
        },
        additionalProperties: true
      },
      Booking: {
        type: 'object',
        required: [
          'id', 'reference', 'userId', 'eventId', 'tierId', 'quantity',
          'priceCents', 'totalCents', 'status', 'createdAt', 'expiresAt',
          'refundCents', 'cancelReason'
        ],
        properties: {
          id: { type: 'string' },
          reference: { type: 'string' },
          userId: { type: 'string' },
          eventId: { type: 'string' },
          tierId: { type: 'string' },
          quantity: { type: 'integer', minimum: 1, maximum: 10 },
          priceCents: { type: 'integer', minimum: 0 },
          totalCents: { type: 'integer', minimum: 0 },
          status: { type: 'string', enum: ['pending', 'paid', 'cancelled', 'refunded', 'checked_in'] },
          createdAt: { type: 'string', format: 'date-time' },
          expiresAt: { type: ['string', 'null'], format: 'date-time' },
          refundCents: { type: 'integer', minimum: 0 },
          cancelReason: { type: ['string', 'null'], enum: ['attendee', 'expired', null] },
          ticketToken: { type: 'string' },
          checkedInAt: { type: ['string', 'null'], format: 'date-time' }
        },
        additionalProperties: true
      },
      OrganizerBooking: {
        type: 'object',
        required: ['reference', 'quantity', 'priceCents', 'totalCents', 'status', 'createdAt'],
        properties: {
          reference: { type: 'string' },
          attendeeName: { type: ['string', 'null'] },
          attendeeEmail: { type: ['string', 'null'], format: 'email' },
          tierName: { type: ['string', 'null'] },
          quantity: { type: 'integer', minimum: 1 },
          priceCents: { type: 'integer', minimum: 0 },
          totalCents: { type: 'integer', minimum: 0 },
          status: { type: 'string', enum: ['pending', 'paid', 'cancelled', 'refunded', 'checked_in'] },
          createdAt: { type: 'string', format: 'date-time' },
          checkedInAt: { type: ['string', 'null'], format: 'date-time' },
          refundCents: { type: 'integer', minimum: 0 }
        },
        additionalProperties: true
      },
      PaymentInput: {
        type: 'object',
        oneOf: [
          {
            required: ['paymentToken', 'idempotencyKey'],
            not: { required: ['decline'] },
            properties: {
              paymentToken: { type: 'string', enum: ['tok_success', 'tok_declined'] },
              idempotencyKey: { type: 'string', minLength: 16, maxLength: 128 }
            }
          },
          {
            required: ['decline'],
            not: { required: ['paymentToken'] },
            properties: {
              decline: {
                type: 'boolean',
                deprecated: true,
                description: 'Legacy mock-payment input. Prefer paymentToken and idempotencyKey.'
              },
              idempotencyKey: { type: 'string', minLength: 16, maxLength: 128 }
            }
          }
        ],
        additionalProperties: true
      },
      CancellationQuote: {
        type: 'object',
        required: ['reference', 'refundCents', 'status'],
        properties: {
          reference: { type: 'string' },
          refundCents: { type: 'integer', minimum: 0 },
          status: { type: 'string', enum: ['pending', 'paid'] }
        }
      },
      JoinWaitlistInput: {
        type: 'object',
        required: ['eventId', 'tierId', 'quantity'],
        properties: {
          eventId: { type: 'string', minLength: 1 },
          tierId: { type: 'string', minLength: 1 },
          quantity: { type: 'integer', minimum: 1, maximum: 10 }
        },
        additionalProperties: true
      },
      WaitlistEntry: {
        type: 'object',
        required: ['id', 'eventId', 'tierId', 'userId', 'quantity', 'status', 'createdAt'],
        properties: {
          id: { type: 'string' },
          eventId: { type: 'string' },
          tierId: { type: 'string' },
          userId: { type: 'string' },
          quantity: { type: 'integer', minimum: 1, maximum: 10 },
          status: { type: 'string', enum: ['waiting', 'offered', 'accepted', 'expired'] },
          createdAt: { type: 'string', format: 'date-time' },
          offerExpiresAt: { type: ['string', 'null'], format: 'date-time' },
          bookingReference: { type: ['string', 'null'] }
        },
        additionalProperties: true
      },
      CheckinInput: {
        type: 'object',
        required: ['eventId', 'code'],
        properties: {
          eventId: { type: 'string', minLength: 1 },
          code: { type: 'string', minLength: 1 }
        },
        additionalProperties: true
      },
      CheckinResult: {
        type: 'object',
        required: ['reference', 'eventId', 'checkedInAt'],
        properties: {
          reference: { type: 'string' },
          eventId: { type: 'string' },
          checkedInAt: { type: 'string', format: 'date-time' }
        }
      }
    }
  }
};
