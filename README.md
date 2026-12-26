# Vidya Coaching (version 0.2)

"Vidya Coaching" is a placeholder name. Change it in `web/` and `build.mjs`.

**Stack:** React, TypeScript, Tailwind CSS, Express, PostgreSQL. Logins use revocable server-side sessions in HttpOnly cookies (instead of JWT).

## Run on a server
1. `cp .env.example .env` and fill it in.
2. Put your HTTPS certificate in `certs/fullchain.pem` and `certs/privkey.pem`.
3. `docker compose up -d --build`
4. Once: `docker compose run --rm -e CREDENTIALS_FILE=/data/credentials.csv app npm run seed`
5. `docker compose cp app:/data/credentials.csv .`, then `docker compose exec app rm /data/credentials.csv`

The seed creates 1 admin, 5 teachers, 100 students and 3 demo courses. Delete or unpublish the demo content before launch.

## Run on your computer (Node 22 and PostgreSQL)
    npm install && npm run build
    export DATABASE_URL=postgres://... FILE_SECRET=... ADMIN_EMAIL=... ADMIN_PASSWORD=...
    npm run seed && npm start          # http://localhost:3000

## Razorpay
Add the three keys to `.env` (start with test keys). In the Razorpay dashboard add a webhook for
`payment.captured` pointing to `https://YOUR-DOMAIN/api/payments/webhook`, using the same webhook secret.
Turn on automatic capture.

## Live classes
- **Zoom or Google Meet:** works with no setup. Paste the link when scheduling.
- **Built-in classroom:** set the three `LIVEKIT_*` values in `.env` (LiveKit Cloud is the quickest start). Your plan must allow your class size.
- **Recording:** the teacher records from the browser (Chrome or Edge on a computer). It is uploaded when stopped, then published from Recordings.
  It is held in browser memory while recording (roughly 0.5 GB per hour), so record long classes in parts. There is no server-side cloud recording.

## Status against the brief
| Area | Status |
|---|---|
| Teachers and students: add, edit, deactivate, reset password, import, export | Built |
| Courses and batches: add, edit, archive or delete, assign and remove members | Built |
| Test series: create, edit, publish, time window, results, manual marking | Built |
| Content and recording library, resumable uploads, protected links | Built (server disk, not S3) |
| Live class scheduling, external links, attendance | Built |
| Built-in LiveKit classroom (mic, camera, screen share, chat, people list) | Written, **never run against a LiveKit server** |
| Browser recording, whiteboard | Built (recording checked in Chromium only) |
| Coupons, refund record, printable receipt, reports, notifications, website settings | Built |
| Razorpay checkout and webhook | Written, never run against Razorpay |
| Cloud recording, muting other participants, video quality choice | **Not built** |
| Assignment submissions, email/SMS/WhatsApp, emailed password reset | Not built |
| Course thumbnails, testimonials, separate course detail pages | Not built |
| Subject/chapter tree (subjects and chapters are typed on each upload) | Simplified |

## Testing
`npm test` with `DATABASE_URL` pointing at an empty, disposable database (set `PSQL_URL` too to include the paid-webhook check).

Verified: API tests and a browser run-through against PostgreSQL, using a **test-only substitute for the `pg` package**.
The LiveKit browser library was replaced with a stand-in during testing.
Not verified: `npm install` with real packages, Docker, nginx, backups and restore, LiveKit, Razorpay, a TypeScript type check, and 100-user load.
