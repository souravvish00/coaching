# Ohm Classes

Admin: `https://ohmclasses.in/#/admin`. Set `ADMIN_PASSWORD` in `.env`, and `APP_URL=https://ohmclasses.in`. To change the logo, replace `web/logo.svg` and rebuild.

**Stack:** React, TypeScript, Tailwind CSS, Express, PostgreSQL. Logins use revocable server-side sessions in HttpOnly cookies (instead of JWT).

## Quick start on your own computer
1. Install **Docker Desktop** and open it.
2. Unzip, then **Windows:** double-click `start.bat`. **Mac or Linux:** run `sh start.sh` in this folder.
3. The first run takes several minutes. It then shows your admin email and password (also saved in `ADMIN-LOGIN.txt`).
4. Open http://localhost:3000 and click **Log in**.

The trial has demo courses; teacher and student logins are in `credentials.csv`. After logging in, change the admin password under **Profile**
(`ADMIN-LOGIN.txt` is not updated), and delete both files once you have noted what you need.

Online payment stays off in this trial until the PhonePe settings are added under `environment:` in
`docker-compose.local.yml`, with `APP_URL: "http://localhost:3000"`.

To stop: `docker compose -f docker-compose.local.yml down`. Your data is kept.
This setup is only for trying the app on one computer. For students to use it, follow "Run on a server".

## Run on a server
1. `cp .env.example .env` and fill it in. See "Settings in .env".
2. Put your HTTPS certificate in `certs/fullchain.pem` and `certs/privkey.pem`.
3. `docker compose up -d --build`
4. Once: `docker compose run --rm -e CREDENTIALS_FILE=/data/credentials.csv app npm run seed`
5. `docker compose cp app:/data/credentials.csv .`, then `docker compose exec app rm /data/credentials.csv`

The seed creates only the admin. Set `SEED_DEMO=1` if you want demo teachers, students and courses.

## Settings in .env
Put comments on their own lines. Never commit or share `.env`.

| Setting | Meaning |
|---|---|
| `DB_PASSWORD` | Database password used by Docker. Letters and digits only. |
| `DATABASE_URL` | Only without Docker: `postgres://user:password@host:5432/database` |
| `FILE_SECRET` | 32+ random characters (`openssl rand -hex 32`) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | First admin account |
| `APP_URL` | Your public address, e.g. `https://ohmclasses.in`. Required for payments and password reset. |
| `PHONEPE_*` | See below |

## Database and migrations
PostgreSQL holds everything. Tables are created and changed by the numbered files in `server/migrations/`.
They are applied automatically when the app starts, or by hand with `npm run migrate`. Each file runs once
(recorded in `schema_migrations`), in one transaction. To change the database later, add `003_name.sql`;
never edit a file that has already run.

## Upgrading your current site (v0.4)
1. **Back up first:** `docker compose exec db pg_dump -U coaching -Fc coaching > before-upgrade.dump`
2. Copy the new files over the old folder, keeping the folder name, `.env` and `certs/`.
3. Add the new settings from `.env.example` to `.env` and remove the `RAZORPAY_*` lines.
4. `docker compose up -d --build`. The database upgrades itself; users, courses, enrolments and old payments stay.

Razorpay is no longer part of the app. Do not upgrade while a Razorpay payment is still unconfirmed.

## Backups
The `backup` service saves a database dump and the uploaded files to `./backups` every day and keeps 14 days.
Copy that folder to another machine. Restore the database (this replaces current data):

    docker compose stop app
    docker compose exec -T db pg_restore -U coaching -d coaching --clean --if-exists < backups/db-DATE.dump
    docker compose start app

## PhonePe payments
**A UPI ID alone is not enough.** A UPI ID can receive money, but it cannot tell this website who paid for what,
so the site could not safely open a course. You need a **PhonePe Payment Gateway business account**:
1. Sign up at business.phonepe.com and complete KYC (business/owner documents and bank account).
2. Make sure your site shows privacy, terms and refund pages (Admin > Website settings) and contact details.
3. From the PhonePe dashboard's developer settings get the **Client ID, Client Version and Client Secret**.
   PhonePe's current checkout uses these instead of the older Merchant ID and Salt Key.
4. Add a webhook to `https://YOUR-DOMAIN/api/payments/phonepe/webhook`, choose a username and password, and select
   the order completed, order failed, refund completed and refund failed events. Put the same two values in `.env`.

Sandbox and production have separate settings. Start with `PHONEPE_ENV=sandbox` and the sandbox credentials,
buy a test course, try a failed payment and a refund, then fill in the production values and set
`PHONEPE_ENV=production`. Finish with one real low-value purchase and refund.

How it stays safe: the server calculates the price, and access opens only after the server has asked PhonePe for
the order status and the amount matches. Redirects, screenshots and webhook bodies are never trusted on their own.
Unfinished payments are re-checked every minute. An amount mismatch is shown as "needs review" and gives no access.

## Managing courses and prices (admin)
- **Courses:** create, edit, publish, archive; image, banner, category, subjects, duration, dates, eligibility,
  seat limit, open/close enrolment. Lessons and files are added per batch, organised by subject and chapter.
- **Prices:** original and selling price per course. **Offers** are timed discounts for one course or all.
  The student pays the lower of the selling price and the best running offer; a coupon then applies on top.
- **Bundles** sell several courses for one price. **Coupons** have dates, a use limit and an optional course.
- **Enrolment requests** are for students who pay offline.

## Without Docker (Node 22 and PostgreSQL)
    npm install && npm run build
    export DATABASE_URL=postgres://... FILE_SECRET=... ADMIN_EMAIL=... ADMIN_PASSWORD=... APP_URL=...
    npm run seed && npm start          # http://localhost:3000
Use `export NODE_ENV=production` on a server, keep it behind HTTPS, and run it with a process manager.
For development, run `npm run build` after changing `web/` and set `COOKIE_SECURE=0` on plain http.

## Live classes
- **Zoom or Google Meet:** paste the link when scheduling.
- **Built-in classroom:** set the three `LIVEKIT_*` values. Teachers can mute, allow or remove students.
  For the local trial, add them under `environment:` in `docker-compose.local.yml`.
- **Recording:** from the teacher's browser (Chrome or Edge on a computer), then publish from Recordings.
  It is held in memory while recording (roughly 0.5 GB per hour), so record long classes in parts.

## Password reset by email (optional)
Set `RESEND_API_KEY`, `MAIL_FROM` and `APP_URL`. Without them, the admin resets passwords.

## Main API routes
`/api/register|login|logout|me|password|forgot|reset` · `/api/courses|bundles|settings` ·
`/api/quote/:batch`, `/api/checkout/:batch`, `/api/checkout/bundle/:id` · `/api/payments`,
`/api/payments/status/:order`, `/api/payments/phonepe/webhook` · `/api/admin/...` (admin only: users, courses,
offers, bundles, coupons, requests, refunds, analytics, CSV exports).

## Status and test results
See `TESTING.md`.

**Not built:** server-side cloud recording; video conversion or quality selection; S3 storage (files are kept on the
server disk); email/SMS/WhatsApp notices other than password reset; partial refunds; multiple files per assignment;
a question bank.

## Testing
`npm test` with `DATABASE_URL` pointing at an empty, disposable database.


## Cashfree Payment Gateway

New online course purchases use Cashfree Hosted Web Checkout. Historical PhonePe orders remain readable and can still be reconciled/refunded using the retained PhonePe configuration if needed.

Add these values to the server-side `.env` file (never commit `.env`):

```env
CASHFREE_ENV=sandbox
CASHFREE_CLIENT_ID=
CASHFREE_CLIENT_SECRET=
CASHFREE_API_VERSION=2025-01-01
```

Use Cashfree sandbox credentials until the complete test flow has passed. For production, use approved production credentials and set `CASHFREE_ENV=production`. Student accounts must have a valid phone number because Cashfree requires a customer phone number when creating an order.

Configure the Cashfree payment webhook in the Merchant Dashboard as:

`https://YOUR_DOMAIN/api/payments/cashfree/webhook`

Subscribe to payment success/failure/user-dropped and refund status events. The application verifies Cashfree signatures against the exact raw request body. The webhook endpoint is served by the application; it must be reachable over HTTPS.

The browser receives only the `payment_session_id`; the Cashfree Client Secret remains on the server. Payment status is fetched server-to-server before enrolment is activated.
