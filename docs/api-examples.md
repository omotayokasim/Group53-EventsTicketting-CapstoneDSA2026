# Build 4 API examples

Before starting the server, provide both `AUTH_TOKEN_SECRET` and
`TICKET_TOKEN_SECRET`. Each must be at least 32 characters, and they must be
different. For local development, create a root `.env` file with stable,
independently generated values; `npm start` loads it using Node's built-in
environment-file support. Do not generate new values on every restart or commit
the `.env` file. In production, provide both values through the hosting
environment or secret manager. See the Build 7 section of
[README.md](../README.md) for the PowerShell setup steps.

The examples use Bash-style variables; replace them with the values returned
by preceding calls if your shell does not support this syntax. Prices are
whole cents.

## Sign up and log in

Create an organizer account and copy its returned token into `ORGANIZER_TOKEN`:

```bash
curl -X POST http://localhost:3000/api/auth/signup \
  -H "content-type: application/json" \
  -d '{"name":"Event Organizer","email":"organizer@example.test","password":"replace-with-a-private-password","role":"organizer"}'
```

Create an attendee account and copy its returned token into `ATTENDEE_TOKEN`:

```bash
curl -X POST http://localhost:3000/api/auth/signup \
  -H "content-type: application/json" \
  -d '{"name":"Event Attendee","email":"attendee@example.test","password":"replace-with-a-private-password","role":"attendee"}'
```

For later requests, set the shell variables to those tokens. `POST /api/auth/login`
accepts the same email and password fields and returns a fresh token.
The `name` field is optional for API clients; when omitted, the account name
defaults to the normalized email address.

## Create an event

```bash
curl -X POST http://localhost:3000/api/events \
  -H "content-type: application/json" \
  -H "Authorization: Bearer $ORGANIZER_TOKEN" \
  -d '{"title":"Lagos Tech Meetup","city":"Lagos","venue":"Civic Centre","date":"2026-12-05"}'
```

Save the returned event `id` as `EVENT_ID`.

The owning organizer can inspect the draft before publishing. Other users
receive `NOT_FOUND` for an unpublished event:

```bash
curl "http://localhost:3000/api/events/$EVENT_ID" \
  -H "Authorization: Bearer $ORGANIZER_TOKEN"
```

## Create a ticket tier

```bash
curl -X POST "http://localhost:3000/api/events/$EVENT_ID/tiers" \
  -H "content-type: application/json" \
  -H "Authorization: Bearer $ORGANIZER_TOKEN" \
  -d '{"name":"General","priceCents":1250,"capacity":3}'
```

Save the returned tier `id` as `TIER_ID`.

## Publish the event

```bash
curl -X POST "http://localhost:3000/api/events/$EVENT_ID/publish" \
  -H "Authorization: Bearer $ORGANIZER_TOKEN"
```

## Search and filter events

```bash
curl "http://localhost:3000/api/events/page?q=tech&city=lagos&maxPriceCents=1500&onlyAvailable=true&sortBy=price&limit=20&offset=0"
```

Supported filters are `q`, `city`, `from`, `to`, `maxPriceCents`, and
`onlyAvailable`. `sortBy` accepts `date`, `price`, or `availability`.
The paged endpoint returns `{ events, total, limit, offset }`; `limit` defaults
to 20 and must be from 1 to 100. `GET /api/events` remains available for clients
that need the original unpaged array response.

## Book tickets

```bash
curl -X POST http://localhost:3000/api/bookings \
  -H "content-type: application/json" \
  -H "Authorization: Bearer $ATTENDEE_TOKEN" \
  -d "{\"eventId\":\"$EVENT_ID\",\"tierId\":\"$TIER_ID\",\"quantity\":2}"
```

Save the returned `reference` as `BOOKING_REFERENCE`.

## Pay for the booking

```bash
curl -X POST "http://localhost:3000/api/bookings/$BOOKING_REFERENCE/pay" \
  -H "content-type: application/json" \
  -H "Authorization: Bearer $ATTENDEE_TOKEN" \
  -d '{"paymentToken":"tok_declined","idempotencyKey":"sample-payment-decline-0001"}'
```

This simulates a declined payment: the API returns `PAYMENT_DECLINED` and the
booking stays pending, so the attendee can retry with a new idempotency key:

```bash
curl -X POST "http://localhost:3000/api/bookings/$BOOKING_REFERENCE/pay" \
  -H "content-type: application/json" \
  -H "Authorization: Bearer $ATTENDEE_TOKEN" \
  -d '{"paymentToken":"tok_success","idempotencyKey":"sample-payment-success-0001"}'
```

Reuse the same key when retrying a request whose network outcome is unknown.
Use a new key after a confirmed decline. The mock tokens do not process money
or accept card numbers. Mock idempotency results are held in process memory;
a real payment provider must use its durable idempotency facility.

## Cancel a pending booking

Create a separate booking and save its reference as `PENDING_REFERENCE`. Do not
pay for it before cancelling. Pending bookings automatically expire after their
hold window, and cancellation releases any seats still held:

```bash
curl -X POST http://localhost:3000/api/bookings \
  -H "content-type: application/json" \
  -H "Authorization: Bearer $ATTENDEE_TOKEN" \
  -d "{\"eventId\":\"$EVENT_ID\",\"tierId\":\"$TIER_ID\",\"quantity\":1}"
```

Copy the reference returned by that request into a new variable. Do not reuse
`BOOKING_REFERENCE`, which was paid above:

```bash
PENDING_REFERENCE=paste-the-new-reference-here
```

```bash
curl -X POST "http://localhost:3000/api/bookings/$PENDING_REFERENCE/cancel" \
  -H "Authorization: Bearer $ATTENDEE_TOKEN"
```

## Preview and request a paid-booking refund

The cancellation quote is based on the time remaining before the event:

- 7 days or more: 100%
- 2 days or more but under 7 days: 50%, rounded down to whole cents
- Under 2 days: 0%

The attendee's page shows this quote before asking for confirmation. The API can
also be used directly:

```bash
curl "http://localhost:3000/api/bookings/$BOOKING_REFERENCE/cancellation-quote" \
  -H "Authorization: Bearer $ATTENDEE_TOKEN"

curl -X POST "http://localhost:3000/api/bookings/$BOOKING_REFERENCE/cancel" \
  -H "Authorization: Bearer $ATTENDEE_TOKEN"
```

Cancelling an already cancelled or refunded booking returns `INVALID_TRANSITION`.
The mock payment gateway records a refund request; no real money moves.

## Join a waitlist and accept an offer

Only join when the tier is sold out. Duplicate active entries are rejected:

```bash
curl -X POST http://localhost:3000/api/waitlist \
  -H "content-type: application/json" \
  -H "Authorization: Bearer $ATTENDEE_TOKEN" \
  -d "{\"eventId\":\"$EVENT_ID\",\"tierId\":\"$TIER_ID\",\"quantity\":1}"
```

When seats are released, the first eligible attendee receives a time-limited
offer. List your active offers and accept one using its returned `id`:

```bash
curl http://localhost:3000/api/waitlist/offers \
  -H "Authorization: Bearer $ATTENDEE_TOKEN"

curl -X POST "http://localhost:3000/api/waitlist/OFFER_ID/accept" \
  -H "Authorization: Bearer $ATTENDEE_TOKEN"
```

An offer reserves its seats until it is accepted or expires. Expired offers
return `OFFER_EXPIRED` and pass their seats to the next eligible person.

## Unpublish the event

This returns the event to draft status, so it no longer appears in public search
and new bookings are rejected:

```bash
curl -X POST "http://localhost:3000/api/events/$EVENT_ID/unpublish" \
  -H "Authorization: Bearer $ORGANIZER_TOKEN"
```

All errors use the shape `{"error":{"code":"...","message":"..."}}`.
