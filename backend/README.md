# Fukweni backend (API, port 3201)

Express 5 + TypeScript + PostgreSQL (Knex) + Redis. Sign-in is Fukweni's own auth module
(see the plan doc: "Fukweni auth, security and legal plan").

## Run

1. Install Node 22.12+, PostgreSQL 16 with PostGIS, and Redis.
2. `npm install`
3. `cp .env.example .env` (PowerShell: `Copy-Item .env.example .env`), then:
   - fill in the database lines: `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`.
     If the password has `#` or spaces, put it in double quotes, like `DB_PASSWORD="my#pass"`. `@` is fine as it is.
   - run `npm run keys:generate` and paste the values into `.env`.
   - `DATABASE_URL` is optional: leave it empty unless your hosting company gives you one URL. If set, it wins over the `DB_*` lines.
4. Create the database (`createdb fukweni`, or in pgAdmin), then `npm run migrate`
5. `npm run dev` → http://localhost:3201/health
6. First owner (once): `npm run owner:bootstrap -- --phone +2557XXXXXXXX`. Open the printed link in the admin app,
   confirm the SMS code, and make your passkey. Save the recovery codes it shows (shown once).
7. Run `npm run cleanup` once a day (cron or a scheduled job). It removes deleted accounts after 30 days,
   unfinished sign-ups after 30 days, old sessions, and sign-in records older than 12 months.

In development, sign-in codes are printed in the server log (`SMS_PROVIDER=console`). Production refuses that.

### Reading the logs and finding codes (development)

- `npm run dev` shows one coloured line per request, like `10:57:51 INFO: GET /v1/feed -> 200 (150 ms)`.
  A failed request (4xx) is yellow, a server error is red. Set `LOG_FORMAT=json` to get the raw JSON again.
  If you only see JSON, run `npm install` (it installs `pino-pretty`). Production always writes JSON.
- Every mocked SMS or email with a code shows in a green box, apart from the request lines, and is also saved in
  `backend/dev-codes.log` (newest at the bottom). Open that file if you missed the box.
- If you ask for a password reset and NO box appears, a yellow "DEV NOTE" box tells you why. The usual reason: no
  account has that email as a verified email. The app gives the same answer for every email on purpose, so nobody can
  find out who has an account.
- None of this runs in production or in tests, and `dev-codes.log` is never committed.

## Uploads and the antivirus (ClamAV)

Uploads are OFF by default (`UPLOADS_ENABLED=off`). Every file is checked by our own rules and then scanned by ClamAV.
A file that has not been scanned is never shown. Production refuses to turn uploads on without ClamAV.

To try it on your computer:

1. Install Docker Desktop. In `.env` set `DB_PASSWORD` to something long.
2. `docker compose up -d clamav` (the first start downloads the virus list; wait 3 to 5 minutes until `docker compose ps` says `healthy`).
3. In `.env` set `UPLOADS_ENABLED=on`, `MALWARE_SCAN=clamd`, `CLAMD_HOST=127.0.0.1` (and leave `CLAMD_PORT=3310`).
4. Start the API. Test the scanner: upload the harmless EICAR test text file; it must be refused as a virus.
5. In production run `npm run uploads:rescan` every 5 minutes (files that waited because the scanner was down get scanned then).

`docker compose up -d` with no name also starts PostgreSQL and Redis, so you do not need to install them.

## Test

Tests need an empty test database (it is wiped on every run) and Redis.

1. `createdb fukweni_test`
2. In `.env`, set `TEST_DB_NAME=fukweni_test`. It uses the same `DB_HOST`, `DB_PORT`, `DB_USER` and `DB_PASSWORD`.
   The name must contain `test` and differ from `DB_NAME`, so the real database is never wiped.
3. `npm test`

`TEST_DATABASE_URL=postgres://...` still works instead, for CI.

## Layout

| Path | What |
| --- | --- |
| `db/migrations`, `db/sql` | Knex migrations; each runs the matching plain SQL file |
| `src/auth` | Phone codes, password accounts (Argon2id, leak check, reset links), contact codes, sessions, access tokens, limits, middleware, routes |
| `src/authz` | Church-scoped permission checks (`has_permission` in the database) |
| `src/me` | Profile, age check, consents, parent approval for teens, delete account |
| `src/admin` | Staff roles, passkeys, backup codes, staff invites, user support, audit log |
| `src/jobs` | Daily clean-up (retention rules) |
| `scripts` | Key maker, first-owner invite, clean-up |
| `tests` | Sign-in, limits, token reuse, cookies, consent, teens, delete, admin passkeys (software authenticator), roles, clean-up |

## Sign-in API (v1)

| Method | Path | What |
| --- | --- | --- |
| POST | `/v1/auth/otp/request` | `{ phone }` + `X-Device-Id`. Sends a code. Same reply for every number |
| POST | `/v1/auth/otp/verify` | `{ requestId, code }` + `X-Device-Id`. Mobile gets `accessToken` + `sessionToken`; web (`X-Client: web`) gets an HttpOnly cookie |
| GET | `/v1/auth/policy` | Current Terms/Privacy version for the sign-up form |
| GET | `/v1/auth/username/:name` | Is this username free? (reserved words refused) |
| POST | `/v1/auth/signup` | `{ name, username?, email?, phone?, password, birthDate, acceptTerms, policyVersion, remember }`. No username: one is made from the name (neema.joseph, then neema.joseph4821). Under 13 refused. Account starts as `needs_verification`; a code goes to the phone (or email) |
| POST | `/v1/auth/verify-contact/request`, `/confirm` | Send / check the 6-digit code that proves the phone or email |
| POST | `/v1/auth/password/sign-in` | `{ identifier, password, remember }`. Username, verified email or verified phone. 10 wrong tries locks 15 min. One error for every mistake |
| POST | `/v1/auth/password/forgot` | `{ identifier }`. Same reply always. Link to `/reset` by SMS or email, 15 min, one use |
| POST | `/v1/auth/password/reset` | `{ token, password }`. Ends every signed-in device |
| POST | `/v1/auth/refresh` | Mobile `{ sessionToken }`; web uses the cookie. Rotates the session token. Reuse of an old token ends the session |
| POST | `/v1/auth/logout`, `/v1/auth/logout-all` | Sign out this device, or all |
| GET / DELETE | `/v1/auth/sessions`, `/v1/auth/sessions/:id` | Devices page |
| POST | `/v1/auth/step-up/request`, `/verify` | Fresh code for sensitive actions |
| GET / PATCH | `/v1/me`, `/v1/me/profile` | Profile, date of birth (13+) |
| GET / POST | `/v1/me/consents` | Separate consents, saved with policy version |
| POST | `/v1/me/delete` | Fresh code needed. Deleted after 30 days; signing in before then cancels |
| POST / GET | `/v1/me/guardian` | Teen asks a parent (SMS with a link to the web app `/parent`) |
| GET | `/v1/guardian/requests` | Parent: requests sent to my number |
| POST | `/v1/guardian/requests/:id/approve`, `/decline` | Approve needs a fresh code; parent picks the consents |
| GET | `/v1/guardian/children` | Parent: my children, their consents and churches |
| POST | `/v1/guardian/children/:id/consents`, `/pause`, `/resume` | Parent controls (consents need a fresh code) |
| DELETE | `/v1/guardian/children/:id` | Parent deletes the teen account (fresh code; the teen cannot undo it) |

## Admin API (v1, cookie `__Host-fukweni_admin`, 30 min idle, 8 h max)

| Method | Path | What |
| --- | --- | --- |
| POST | `/v1/admin/invites/lookup`, `/invites/otp/request`, `/invites/otp/verify`, `/invites/passkey` | Accept a staff invite: link + SMS code + new passkey |
| POST | `/v1/admin/auth/passkey/options`, `/verify` | Passkey sign-in (no password) |
| POST | `/v1/admin/auth/backup` | Phone + authenticator code or recovery code. 5 tries / 15 min, 10 / day, owners get an SMS |
| POST | `/v1/admin/auth/step-up/options`, `/verify` | Passkey touch, valid 5 min, for dangerous actions |
| POST | `/v1/admin/auth/logout` | Sign out |
| GET | `/v1/admin/me` | Me, role, passkeys, recovery codes left |
| POST / DELETE | `/v1/admin/me/passkeys...`, `/me/recovery-codes` | Manage my passkeys (cannot remove the last one), new recovery codes |
| POST | `/v1/admin/me/passkeys/recover/request`, `/verify` | Lost passkey: after a backup sign-in, an SMS code allows adding one new passkey |
| GET / POST / PATCH | `/v1/admin/staff`, `/staff/invites`, `/staff/:userId` | Owner manages staff. New invites wait 24 h and alert owners |
| GET / POST | `/v1/admin/users`, `/users/:id/suspend`, `/unsuspend`, `/unlock` | Support and moderation (reason or evidence required, all audited) |
| GET | `/v1/admin/audit` | Audit log |

## Not built yet

- Mobile app attestation (Play Integrity / App Attest): needs the Google Play and Apple developer accounts.
  `MOBILE_ATTESTATION=enforce` refuses to start until it is built.
- Upload pipeline (Phase 1, next), data export, passkeys/QR/WhatsApp for users (Phase 2). See the plan doc.
