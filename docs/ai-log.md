## Build 1: Domain core

- **Asked:** Implement the Build 1 terminal domain core with ES modules, validated in-memory inventory, FIFO waitlists, and a lookup benchmark.
- **Returned:** Added the domain modules, demo, benchmark, and npm scripts.
- **What was wrong / changed:** The first demo draft did not read the next waiter from inventory, so it could not demonstrate the real FIFO result. Added `peekWaitlist` and used it after cancellation. The booking API uses an event id, tier id, attendee name, and quantity; waitlist entries are accepted only when the requested seats are unavailable.