## Build 1: Domain core

- **Asked:** Implement the Build 1 terminal domain core with ES modules, validated in-memory inventory, FIFO waitlists, and a lookup benchmark.
- **Returned:** Added the domain modules, demo, benchmark, and npm scripts.
- **What was wrong / changed:** The first demo draft did not read the next waiter from inventory, so it could not demonstrate the real FIFO result. Added `peekWaitlist` and used it after cancellation. The booking API uses an event id, tier id, attendee name, and quantity; waitlist entries are accepted only when the requested seats are unavailable.

## Build 2: Search, sorting, and tests

- **Asked:** Add stable merge sort, event publishing and summaries, pure event search/filter/sort functions, and acceptance-criteria tests.
- **Returned:** Added these domain features, a Node test suite, and the `npm test` script.
- **What was wrong / changed:** The S04 section contained no criteria, so the accepted defaults were added to the build document and tested. Inventory now stores the S02 event fields and creates pending bookings as required by the Build 2 criteria; the demo was updated to publish its event before booking.

### Test-suite review improvement

- **Asked:** Compare the implementation tests against the reference project's modular test suite and implement the recommended improvements.
- **Returned:** Split the monolithic Build 2 test file into `inventory.test.js`, `eventSearch.test.js`, `sorting.test.js`, and `queue.test.js`. Expanded coverage for venue validation, cheap-tier filtering, no-tier events, title/id tie-breaking, malformed data, queue reuse, cancellation, reference lookup, and waitlist FIFO behavior.
- **What was wrong / changed:** `mergeSort` previously required a comparator in the standalone sorting API. It now also supports a default ascending comparator, preserving custom comparators and existing merge-sort behavior.

## Build 3: Architecture, state machine, and HTTP skeleton

- **Asked:** Document the architecture, implement the booking state machine, add a parameterized router and HTTP server, and test both routing and real health requests.
- **Returned:** Added the Mermaid architecture document, state machine, router, HTTP app/server/configuration, static public page, and Build 3 tests.
- **What was wrong / changed:** The first static-traversal test passed `/../` in a form that the HTTP client normalized, so it did not reliably exercise the guard. Updated the test to use an encoded separator and changed static handling to inspect and decode the raw request path before containment checks. The HTTP app centralizes JSON error responses so route handlers do not expose stack traces.

### HTTP hardening review

- **Asked:** Implement the HTTP/router improvements identified during the Build 3 comparison.
- **Returned:** Added route registration validation, malformed parameter handling, centralized JSON parsing/status mapping, `/api` matching, real-path static containment, HEAD support, extensionless HTML fallback, and symlink/traversal tests.
- **What was wrong / changed:** Static serving now resolves both the public root and target with `realpath`, streams files instead of reading them into memory, and rejects resolved targets outside the public directory.

## Booking state-machine transition table

- **Asked:** Export an immutable booking-transition table and make successful `assertTransition` calls return `true`.
- **Returned:** Added `BOOKING_TRANSITIONS` and updated tests to derive allowed moves from that exported table.
- **What was wrong / changed:** The tests no longer duplicate the allowed-transition list separately from the implementation.

## Build 4: Working REST API

- **Asked:** Add an in-memory REST API for events, ticket tiers, bookings, mock payments, and unpaid cancellation, using injected repositories and services.
- **Returned:** Added the memory repository, event and booking services, mock payment gateway, API routes, curl examples, and real-server API tests.
- **What was wrong / changed:** The shared state machine allows `paid -> cancelled` for later builds, but Build 4 permits cancellation only while unpaid. The booking service therefore applies an additional pending-only guard after checking the shared transition rule.
- **Review follow-up:** Added organizer ownership checks for adding tiers and publishing, attendee ownership checks for cancellation, and explicit gateway-error handling. Routes reject missing identity headers before invoking services. Expanded real-server API tests for field validation and search filters, and standardized error-shape assertions. The curl guide now demonstrates a declined-payment retry and clearly separates the unpaid cancellation reference. The mock gateway validates direct decline flags, with a focused unit test; API tests prove a declined booking can be retried and an already-paid booking does not call the gateway again. The existing project has no shared booking-validation helpers, so its local validation remains in place; event dates continue using the established `date` field.
- **S04 unpublish follow-up:** The S04 story named unpublishing, but Build 4 had no unpublish route or service operation. Added the acceptance criteria, owner-authorized `POST /api/events/:id/unpublish`, and API coverage proving the event becomes hidden and cannot receive new bookings.

## Build 5: SQLite and overselling

- **Asked:** Move the API repository to SQLite, seed persistent data, reproduce the 50-request last-seat race, then fix reservation atomically and add a regression test.
- **Returned:** Added the SQLite schema, connection and repository, persistent server wiring, seed and oversell scripts, an atomic seat reservation, and SQLite race/persistence tests.
- **What was wrong / changed:** Before the fix, all 50 requests succeeded while `sold` ended at 1 because concurrent read-check-save calls overwrote one another. The SQLite conditional update now reserves only when capacity remains; the service creates a booking only when that update changes one row.
- **Why not a lock or a second check:** An in-process lock only coordinates callers inside one Node process and cannot protect the database if another process or server instance writes it. A second read/check still has a race between the check and update, so the database must evaluate the capacity predicate and increment in the same statement.
- **Verification:** The demo returned 50 successes before the fix and 1 success / 49 `SOLD_OUT` afterward, with `sold` equal to 1 both times. The 50-way regression test and close/reopen persistence test pass.

## Build 6: Frontend on mock data

- **Asked:** Build the plain HTML/CSS/JavaScript frontend for browsing, filtering, viewing events, reserving tickets, and completing mock checkout.
- **Returned:** Added a responsive homepage and event detail/checkout pages, DOM helpers, mock data/API modules, whole-cents formatting, sold-out states, quantity limits, checkout countdown, and declined-card retry handling.
- **What was wrong / changed:** The mock API is intentionally separate from the real server and keeps in-browser state only. The first draft had to ensure checkout listeners use the event id captured from the page rather than the click event object, and booking errors are rendered inside the visible checkout panel instead of being left outside the layout.

## Build 7: Login, roles, and connected app

- **Asked:** Add scrypt password hashing, signed expiring HS256 bearer tokens, server-side role checks, private bookings, and browser signup/login, attendee tickets, and organizer event publishing.
- **Returned:** Added the auth service and routes, SQLite user persistence with an additive migration, token guards, authenticated fetch helpers, and account pages with loading and error states.
- **What was wrong / changed:** The pasted implementation prompt requested `NOT_FOUND` for another attendee's booking, which conflicts with S13's explicit `FORBIDDEN` acceptance criterion. Followed S13 and updated the Build 7 prompt text. Replaced the remaining `x-user-id` test and API-example usage with bearer tokens; added tests for credential privacy, expired/edited tokens, wrong roles, and attendee booking isolation.

## Build 8: refunds, waitlists, and expiry

- **Asked:** Add an injectable clock, whole-cent refund policy, idempotent paid cancellation, FIFO timed waitlist offers, expiry maintenance, attendee UI, and boundary/regression tests.
- **Returned:** Added refund quotes and gateway refunds; booking holds and scheduled expiry; transactional seat release and waitlist offers with accept/expiry routes; a refund preview, sold-out waitlist action, and offer countdown in the UI; and a debugging exercise.
- **What was wrong / changed:** Duplicate cancellation initially checked inventory before the booking state, so it returned an inventory error instead of rejecting an already-cancelled booking. The state/CAS check now happens first. Memory-repository rollback snapshots also needed to preserve the shared booking objects across both indexes. SQLite waitlist inserts now ensure their attendee row exists, and failed offer transitions release their temporary seat reservation and stop safely.
- **Verification:** Added exact refund-boundary, duplicate-cancel, offer ordering/expiry, unpaid-hold expiry, HTTP route, rollback, and SQLite migration/lifecycle tests. `npm test` passes all 77 tests; changed JavaScript parses, and `git diff --check` passes.

## Build 9: signed tickets, check-in, and security

- **Asked:** Add signed QR tickets, staff check-in with duplicate and concurrency protection, security headers, per-IP rate limits, CI, secrets documentation, and regression tests.
- **Returned:** Added separate HMAC-SHA256 ticket signing, paid-booking ticket codes, event-specific staff check-in, an atomic SQLite status update with a check-in timestamp, the staff paste-code page, security headers and rate limits, GitHub Actions, a security checklist, and the required local QR encoder.
- **What was wrong / changed:** The required `eventsFrontend-ui/js/qr.js` was absent from both this repository and the referenced sibling project. To keep the browser self-contained and avoid sending ticket codes to a QR website or adding an npm runtime dependency, vendored the MIT-licensed `qrcode-generator` ES module at that path and included its license. Its documented API is only called by the tickets page. Ticket tokens contain only the booking reference and issued-at time. Existing Build 7 signup behavior permits choosing the staff role, so it was preserved and flagged for production role-provisioning review in the security checklist.
- **Verification:** Added tests for forged codes, cancelled tickets, wrong roles and events, duplicate and concurrent scans, privacy of token payloads, security headers, rate limits, database migration/atomicity, and the vendored encoder. `npm test` passes all 92 tests; changed frontend JavaScript parses, and `git diff --check` passes.

### Build 9 camera-scanning follow-up

- **Asked:** Add camera-based QR scanning to the staff check-in page without changing the app's architecture or adding packages.
- **Returned:** Added a browser-native `BarcodeDetector` scanner with rear-camera access, start/stop controls, automatic submission through the existing check-in API, visible permission/support errors, and paste fallback. Camera tracks are stopped after a decode, on explicit stop, on scanner errors, and when the page is left. Added a same-origin camera `Permissions-Policy`.
- **What was wrong / changed:** The prior Build 9 UI accepted pasted ticket tokens only. The QR encoder generates codes but does not decode them; camera decoding is now handled separately by the browser API, leaving ticket validation and single-use admission on the server.
- **Verification:** Added unit tests for browser capability checks, successful single-code decoding, detector errors, and camera/frame cleanup. `npm test` passes all 96 tests, changed frontend modules pass `node --check`, and `git diff --check` passes. The browser-native `BarcodeDetector` is not available in every browser, so camera scanning requires a compatible browser and HTTPS or localhost; paste remains available otherwise.

### Homepage event search follow-up

- **Asked:** Implement the missing date-range and available-only filters on the homepage and update this log.
- **Returned:** Added labeled start/end date controls and an “Available tickets only” checkbox. The homepage now passes `from`, `to`, and `onlyAvailable` with its existing search, city, price, and sort criteria to the existing events API.
- **What changed:** Reused the API and domain filtering already present; no backend, database, dependency, or API-contract changes were needed. The date bounds are omitted when blank, and availability defaults to off.
- **Verification:** Added focused tests for filter-criteria mapping and homepage controls. `npm test` passes all 98 tests; changed frontend modules pass `node --check`, and `git diff --check` passes.

### Build 7 organizer-management follow-up

- **Asked:** Complete the organizer capabilities promised in the overview: edit events and ticket tiers, see bookings for owned events, and unpublish from the dashboard.
- **Returned:** Added owner-protected event and tier updates, organizer event and booking-list endpoints, and dashboard forms/actions for editing, publishing, unpublishing, and viewing bookings.
- **What changed:** Updates to published event details appear immediately in the public listing. Existing booking totals remain unchanged when tier prices change; capacity cannot be reduced below reserved/sold seats. Organizer booking responses include attendee name/email and booking status but omit internal user IDs and ticket tokens. No schema or dependency changes were needed.
- **Verification:** Added API authorization, validation, booking-privacy, capacity-invariant, and SQLite repository tests. `npm test` passes all 100 tests; changed frontend modules pass `node --check`, and `git diff --check` passes. A temporary isolated browser check covered create, edit, add/edit tier, publish, unpublish, and the empty bookings view.

### Naira price-entry follow-up

- **Asked:** Replace user-facing “price in cents” inputs with Naira amounts while preserving the existing whole-cent API and storage contract.
- **Returned:** Added shared string-based Naira-to-cents parsing and cents-to-input formatting. Organizer tier create/edit forms and the homepage maximum-price filter now accept Naira values, including two decimal places.
- **What changed:** Tier requests still send integer `priceCents`; homepage criteria still send integer `maxPriceCents`. Invalid and unsafe amounts are rejected with visible validation feedback. No API, schema, dependency, or project-structure changes were needed.
- **Verification:** `npm test` passes all 104 tests; changed frontend modules pass `node --check`, and `git diff --check` passes. A temporary browser check added and edited tiers using decimal Naira values, confirmed stored values of `250050` and `300025` cents, and verified the homepage maximum-price filter returns the matching event.

### Build 7 inventory-clarity follow-up

- **Asked:** Explain why publishing is disabled when an event has no tiers and make tier inventory clearer without describing reserved seats as sales.
- **Returned:** Added an explicit no-tier publishing hint and a capacity/reserved/available summary for each tier.
- **What changed:** The hint appears only while an unpublished event has no tiers and is associated with its disabled Publish button. Adding the first tier removes the hint and enables publishing. Inventory keeps the existing “reserved” terminology, including pending holds. No API, database, or dependency changes were needed.
- **Verification:** `npm test` passes all 104 tests; the organizer page passes `node --check`, and `git diff --check` passes. A browser check confirmed the hint, disabled state, and accessible description before adding a tier, then confirmed the hint disappears, publishing is enabled, and a tier shows “Capacity: 10 · 0 reserved · 10 available.”

### Build 7 organizer UX follow-up

- **Asked:** Localize organizer feedback, support optional event start times, and make navigation role-aware with account details and logout.
- **Returned:** Added feedback regions beside create/edit/tier forms and event publication controls; optional Africa/Lagos start-time inputs; and shared role-aware navigation with logout.
- **What changed:** Timed events use an ISO date-time with the Africa/Lagos `+01:00` offset in the existing `date` field. Date-only values remain supported. A shared formatter displays event dates consistently on the homepage, details, organizer dashboard, and staff check-in page. Navigation displays role-appropriate links and account identity; logout clears the stored session. Server-side role enforcement is unchanged.
- **Verification:** `npm test` passes all 108 tests; changed frontend modules pass `node --check`, and `git diff --check` passes. Browser checks verified local feedback with multiple event cards, timed and date-only creation/editing and display, and attendee/organizer/staff navigation plus logout.

### Build 4 API documentation follow-up

- **Asked:** Implement the API documentation resources promised in the README and reconcile the API-example secret setup.
- **Returned:** Added a canonical OpenAPI document, `/openapi.json`, a same-origin `/docs` request console, an OpenAPI JSON export script, and Hoppscotch-compatible collection/environment imports.
- **What changed:** The docs are based on current routes and API contracts. The README now points to the files and import formats that exist. `docs/api-examples.md` already documents both distinct 32+ character server secrets, so runtime secret handling was preserved.
- **Verification:** Added coverage for the docs routes, exported OpenAPI parity, and collection/environment route and credential consistency; `npm run export:openapi` and `npm test` pass.

### Reference-project adoption follow-up

- **Asked:** Implement the first five approved ideas from the comparison with the reference project: event pagination, owner-only draft previews, session return navigation, idempotent mock payments, and account display names.
- **Returned:** Added `GET /api/events/page` and a homepage Load more flow while preserving the legacy event-list response; optional-auth draft previews limited to the owning organizer; centralized expired-session handling and safe attendee return paths; tokenized mock payment attempts with idempotency keys; and optional signup names shown in account navigation and organizer booking rows.
- **What changed:** Pagination applies search and sorting before the page window and reports the total. Published event details remain public. Return paths are restricted to same-origin attendee pages. Legacy payment payloads remain supported, but the newer mock gateway only accepts its documented test tokens. Payment attempt idempotency is process-memory only and does not provide durable or real payment processing.
- **Verification:** Added regression coverage for pagination and legacy API compatibility, draft ownership, session expiry and safe return paths, idempotent payment retries/conflicts, and display-name persistence. `npm run export:openapi` succeeds; changed JavaScript passes `node --check`; `npm test` passes all 121 tests; and `git diff --check` passes.
