# Build 8 debugging exercise: an expired hold releases the wrong seat

## Scenario

An unpaid booking expires and its seat is returned to inventory. A later
attendee reserves that seat. Then a delayed duplicate expiry task runs for the
first booking and releases the seat again. The second attendee still has a
pending booking, but inventory now appears to have room for another booking.

This simulates an at-least-once job delivery: a worker may receive the same
expiry request more than once, so the booking status must guard the side effect.

## Reproduce the failure

Use an isolated branch or temporary copy. Do not commit the intentionally
broken change.

1. Set up a published event with a one-seat tier and a controllable clock.
2. Create pending booking A and move the clock beyond its expiry.
3. Expire A once. Confirm its status becomes `cancelled` and the tier has zero
   seats sold.
4. Create pending booking B, which now holds the only seat.
5. Call the expiry handler for A again with the same time.
6. Observe that an unsafe implementation can decrement inventory for B's
   reservation even though A was already cancelled.

To inject the bug, temporarily remove the early return for a non-pending
booking, bypass the state-machine assertion for an already-cancelled booking,
and release seats even when the `pending -> cancelled` compare-and-set returns
`false`. This simulates trusting a stale expiry request instead of requiring
the current invocation to win the state transition. Restore the original code
after reproducing the issue.

## Debug systematically

1. Write down the expected state before each operation: booking status, tier
   capacity, and seats sold.
2. Reproduce the issue with a deterministic clock and a focused test rather
   than waiting for a real timer.
3. Trace the transition that should authorize seat release. Check both the
   expected current status and the result of the compare-and-set.
4. Keep status change and inventory release in the same repository transaction.
5. Run the test twice against the same booking and verify the second call is a
   no-op, including after another attendee has reserved the released seat.
6. Run the full suite to check that payment, cancellation, and waitlist offers
   still behave as intended.

## Expected result

The first expiry changes A from `pending` to `cancelled` and releases one seat.
The repeated expiry does not change A, does not release another seat, and does
not affect B. The expiry job reports no additional expired booking on its next
run.

## Reflection

- Which state change proves that this invocation is allowed to release seats?
- Why is checking status in a separate read insufficient under concurrency?
- What should the waitlist receive when the first expiry releases the seat?
- How does the test demonstrate that the repeated task is harmless?
