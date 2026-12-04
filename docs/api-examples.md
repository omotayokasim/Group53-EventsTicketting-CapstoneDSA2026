# Build 4 API examples

Start the server with `npm start`. The examples use Bash-style variables; replace
them with the ids and reference returned by the preceding calls if your shell
does not support this syntax. Mutating requests use `x-user-id` to identify the
caller. Prices are whole cents.

## Create an event

```bash
curl -X POST http://localhost:3000/api/events \
  -H "content-type: application/json" \
  -H "x-user-id: organizer-1" \
  -d '{"title":"Lagos Tech Meetup","city":"Lagos","venue":"Civic Centre","date":"2026-12-05"}'
```

Save the returned event `id` as `EVENT_ID`.

## Create a ticket tier

```bash
curl -X POST "http://localhost:3000/api/events/$EVENT_ID/tiers" \
  -H "content-type: application/json" \
  -H "x-user-id: organizer-1" \
  -d '{"name":"General","priceCents":1250,"capacity":3}'
```

Save the returned tier `id` as `TIER_ID`.

## Publish the event

```bash
curl -X POST "http://localhost:3000/api/events/$EVENT_ID/publish" \
  -H "x-user-id: organizer-1"
```

## Search and filter events

```bash
curl "http://localhost:3000/api/events?q=tech&city=lagos&maxPriceCents=1500&onlyAvailable=true&sortBy=price"
```

Supported filters are `q`, `city`, `from`, `to`, `maxPriceCents`, and
`onlyAvailable`. `sortBy` accepts `date`, `price`, or `availability`.

## Book tickets

```bash
curl -X POST http://localhost:3000/api/bookings \
  -H "content-type: application/json" \
  -H "x-user-id: attendee-1" \
  -d "{\"eventId\":\"$EVENT_ID\",\"tierId\":\"$TIER_ID\",\"quantity\":2}"
```

Save the returned `reference` as `BOOKING_REFERENCE`.

## Pay for the booking

```bash
curl -X POST "http://localhost:3000/api/bookings/$BOOKING_REFERENCE/pay" \
  -H "content-type: application/json" \
  -H "x-user-id: attendee-1" \
  -d '{"decline":true}'
```

This simulates a declined payment: the API returns `PAYMENT_DECLINED` and the
booking stays pending, so the attendee can retry:

```bash
curl -X POST "http://localhost:3000/api/bookings/$BOOKING_REFERENCE/pay" \
  -H "content-type: application/json" \
  -H "x-user-id: attendee-1" \
  -d '{"decline":false}'
```

## Cancel an unpaid booking

Create a separate booking and save its reference as `PENDING_REFERENCE`. Do not
pay for it before cancelling:

```bash
curl -X POST http://localhost:3000/api/bookings \
  -H "content-type: application/json" \
  -H "x-user-id: attendee-1" \
  -d "{\"eventId\":\"$EVENT_ID\",\"tierId\":\"$TIER_ID\",\"quantity\":1}"
```

Copy the reference returned by that request into a new variable. Do not reuse
`BOOKING_REFERENCE`, which was paid above:

```bash
PENDING_REFERENCE=paste-the-new-reference-here
```

```bash
curl -X POST "http://localhost:3000/api/bookings/$PENDING_REFERENCE/cancel" \
  -H "x-user-id: attendee-1"
```

## Unpublish the event

This returns the event to draft status, so it no longer appears in public search
and new bookings are rejected:

```bash
curl -X POST "http://localhost:3000/api/events/$EVENT_ID/unpublish" \
  -H "x-user-id: organizer-1"
```

All errors use the shape `{"error":{"code":"...","message":"..."}}`.
