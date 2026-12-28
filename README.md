# Ohm Classes

Admin: `https://ohmclasses.in/#/admin`. Set `ADMIN_PASSWORD` in `.env`, and `APP_URL=https://ohmclasses.in`. To change the logo, replace `web/logo.svg` and rebuild.

**Stack:** React, TypeScript, Tailwind CSS, Express, PostgreSQL. Logins use revocable server-side sessions in HttpOnly cookies (instead of JWT).

## Quick start on your own computer
1. Install **Docker Desktop** and open it.
2. Unzip, then **Windows:** double-click `start.bat`. **Mac or Linux:** run `sh start.sh` in this folder.
3. The first run takes several minutes. It then shows your admin email and password (also saved in `ADMIN-LOGIN.txt`).
4. Open http://localhost:3000 and click **Log in**.

Teacher and student logins are in `credentials.csv`. After logging in, change the admin password under **Profile**
(`ADMIN-LOGIN.txt` is not updated), and delete both files once you have noted what you need.

To stop: `docker compose -f docker-compose.local.yml down`. Your data is kept.
This setup is only for trying the app on one computer. For students to use it, follow "Run on a server".

## Run on a server
1. `cp .env.example .env` and fill it in.
2. Put your HTTPS certificate in `certs/fullchain.pem` and `certs/privkey.pem`.
3. `docker compose up -d --build`
4. Once: `docker compose run --rm -e CREDENTIALS_FILE=/data/credentials.csv app npm run seed`
5. `docker compose cp app:/data/credentials.csv .`, then `docker compose exec app rm /data/credentials.csv`

The seed creates only the admin. Set `SEED_DEMO=1` if you want demo teachers, students and courses.

## Without Docker (Node 22 and PostgreSQL)
    npm install && npm run build
    export DATABASE_URL=postgres://... FILE_SECRET=... ADMIN_EMAIL=... ADMIN_PASSWORD=...
    npm run seed && npm start          # http://localhost:3000

## Razorpay
Add the three keys to `.env` (start with test keys). In the Razorpay dashboard add a webhook for
`payment.captured` pointing to `https://YOUR-DOMAIN/api/payments/webhook`, using the same webhook secret.
Turn on automatic capture.

## Live classes
- **Zoom or Google Meet:** paste the link when scheduling.
- **Built-in classroom:** set the three `LIVEKIT_*` values. Teachers can mute, allow or remove students.
  For the local trial, add them under `environment:` in `docker-compose.local.yml`.
- **Recording:** from the teacher's browser (Chrome or Edge on a computer), then publish from Recordings.
  It is held in memory while recording (roughly 0.5 GB per hour), so record long classes in parts.

## Password reset by email (optional)
Set `RESEND_API_KEY`, `MAIL_FROM` and `APP_URL`. Without them, the admin resets passwords.

## Status
**Built:** admin, teacher and student dashboards; people management with CSV import and export; courses with images and
detail pages; batches; subjects and chapters; uploads; live class scheduling, attendance and classroom; browser recording;
whiteboard; assignments with marking; test series with results and answer review; coupons; Razorpay; refunds record;
receipts; notifications; reports; website text, FAQ and testimonials; audit log; password reset.

**Not built:** server-side cloud recording; video quality selection and conversion to other formats; S3 storage;
email/SMS/WhatsApp notifications; multiple files per assignment; a test question bank.

**Not yet tried for real:** the Docker setup and start scripts, the real `pg` package, LiveKit, Razorpay, Resend,
backups and restore, a TypeScript type check, and 100 users at once.

## Testing
`npm test` with `DATABASE_URL` pointing at an empty, disposable database (set `PSQL_URL` too to include the paid-webhook check).
13 API tests and a browser run-through passed against PostgreSQL with a test-only substitute for `pg`; LiveKit and Resend
were simulated.
