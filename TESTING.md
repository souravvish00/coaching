# Test results (29 December 2026)

Automated API tests: 17 of 17 passed. Browser run-through (desktop and phone width, light and dark): no script errors
or sideways scrolling. A database upgraded from the v0.4 tables kept its test user's enrolment and paid order.

**Test conditions:** PostgreSQL was real. The `pg` library was replaced by a small test-only stand-in, and PhonePe,
LiveKit and Resend were simulated, because no packages or credentials were available.

| Area asked for | Result |
|---|---|
| Student registration and login | Passed |
| Admin login, role protection | Passed |
| PostgreSQL, migrations, upgrade | Passed |
| Course create, edit, delete, publish | Passed |
| Prices, offers, coupons, bundles, seat limit | Passed |
| Purchase, verification, automatic enrolment, no duplicates | Passed against a simulated PhonePe |
| Failed, pending, wrong amount, gateway down, refund | Passed against a simulated PhonePe |
| PhonePe **sandbox** | **Not tested**: needs your credentials |
| Student and admin dashboards, theme switch and persistence, phone layout | Passed |
| Production build (`npm run build`) | Passed |
| Docker deployment, start scripts, Nginx, backup and restore | **Not tested** |
| Real `pg` package, LiveKit, Resend, load with many users | **Not tested** |

Do the untested items on a staging copy before taking real payments.
