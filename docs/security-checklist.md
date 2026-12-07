# Security checklist

- [ ] Keep `AUTH_TOKEN_SECRET` and `TICKET_TOKEN_SECRET` private, independently generated, and at least 32 characters long. They are never committed.
- [ ] Login tokens authenticate users; server-side role checks restrict check-in to staff.
- [ ] Ticket codes are HMAC-SHA256 signed and contain only a booking reference and issued-at time. Compare signatures with `timingSafeEqual`.
- [ ] Admit only paid tickets for the selected event. A conditional database update admits at most one simultaneous scan; cancelled, refunded, and already-used tickets are rejected.
- [ ] Apply a same-origin Content Security Policy with no inline scripts, `X-Content-Type-Options: nosniff`, a restrictive `Referrer-Policy`, and a `Permissions-Policy` that limits camera access to this origin.
- [ ] Limit login and check-in attempts per client IP. The server uses the socket peer address and does not trust forwarded-IP headers.
- [ ] Before production, restrict privileged-role provisioning: the existing Build 7 signup flow lets registrants choose the staff and organizer roles.
- [ ] Run `npm test` locally and in GitHub Actions on every push and pull request.
