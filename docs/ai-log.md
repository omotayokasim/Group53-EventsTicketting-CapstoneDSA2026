## Build 1: Domain core

- **Asked:** Implement the Build 1 terminal domain core with ES modules, validated in-memory inventory, FIFO waitlists, and a lookup benchmark.
- **Returned:** Added the domain modules, demo, benchmark, and npm scripts.
- **What was wrong / changed:** The first demo draft did not read the next waiter from inventory, so it could not demonstrate the real FIFO result. Added `peekWaitlist` and used it after cancellation. The booking API uses an event id, tier id, attendee name, and quantity; waitlist entries are accepted only when the requested seats are unavailable.

## Build 2: Search, sorting, and tests

- **Asked:** Add stable merge sort, event publishing and summaries, pure event search/filter/sort functions, and acceptance-criteria tests.
- **Returned:** Added these domain features, a Node test suite, and the `npm test` script.
- **What was wrong / changed:** The S04 section criteria needed to be refined, this was worked on, added to the build document and tested. Inventory now stores the S02 event fields and creates pending bookings as required by the Build 2 criteria; the demo was updated to publish its event before booking.

### Test-suite review improvement

- **Asked:** Compare the implementation tests against the reference project's modular test suite and implement the recommended improvements.
- **Returned:** Split the monolithic Build 2 test file into `inventory.test.js`, `eventSearch.test.js`, `sorting.test.js`, and `queue.test.js`. Expanded coverage for venue validation, cheap-tier filtering, no-tier events, title/id tie-breaking, malformed data, queue reuse, cancellation, reference lookup, and waitlist FIFO behavior.
- **What was wrong / changed:** `mergeSort` previously required a comparator in the standalone sorting API. It now also supports a default ascending comparator, preserving custom comparators and existing merge-sort behavior.