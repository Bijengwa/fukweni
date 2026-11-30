# Fukweni API

Express + PostgreSQL + Knex. Runs on port **3201**. It stops with an error if that port is busy; it never moves to another port.

This first part covers **accounts and login**. See "Accounts and login" in `docs/Fukweni-Design-Document.md`.

## Run

```bash
cd server
npm install
cp .env.example .env          # then fill in DATABASE_URL and the two secrets
createdb fukweni              # PostgreSQL 14+ with the ltree extension (part of contrib)
npm run migrate
npm run make-admin -- 07xxxxxxxx   # make yourself a Fukweni platform admin
npm run dev
```

With `SMS_PROVIDER=console`, codes are printed in the terminal instead of being sent.

## Test

The tests use a real PostgreSQL database. **The test database is wiped on every run.**

```bash
createdb fukweni_test
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/fukweni_test npm test
```

## Endpoints

| Method | Path | What it does |
| --- | --- | --- |
| POST | `/auth/otp/request` | `{ phone, deviceId }` → sends a code by SMS |
| POST | `/auth/otp/verify` | `{ phone, code, deviceId, deviceName? }` → `signed_in` (tokens) or `verify_identity` |
| POST | `/auth/identity` | `{ challengeToken, name }` or `{ challengeToken, newOwner: true }` (dormant numbers only) |
| POST | `/auth/refresh` | `{ refreshToken }` → new token pair (each refresh token works once) |
| POST | `/auth/logout` | Ends this device's session |
| GET / PATCH | `/me` | Profile, profile switcher list, pending invite count / change name and language |
| GET / DELETE | `/me/sessions`, `/me/sessions/:id` | Logged-in devices / log one out |
| POST | `/me/phone/request`, `/me/phone/confirm` | Change number (codes to old **and** new number) |
| GET | `/me/invites` | Invites waiting for my number |
| POST | `/units` | Create organization, level or church (rules below) |
| GET | `/units/:id` | Unit, my roles, `canManage`, admin count |
| POST | `/units/:id/verification` | `{ status: 'verified' \| 'rejected' }` |
| GET / DELETE | `/units/:id/roles`, `/units/:id/roles/:roleId` | People with roles / remove or leave a role |
| GET / POST | `/units/:id/invites` | Open invites / invite `{ phone, role }` |
| POST / DELETE | `/invites/:id/accept`, `/invites/:id` | Accept / cancel |

Errors look like `{ "error": "wrong_code", "message": "That code is not right.", "attemptsLeft": 3 }`. The app shows `message` and uses `error` to decide what to do.

## Security rules (all enforced here, not in the app)

| Rule | Where |
| --- | --- |
| OTP limits: 60 s resend cooldown; 5 per phone per hour; 10 per phone per day; 10 per device per day; 30 per IP per hour | `services/otp.ts` (values in `.env`) |
| Codes are stored as HMAC hashes, expire after 5 minutes, and die after 5 wrong tries | `services/otp.ts` |
| Number not used for 180 days → OTP **plus** the account's name, or "this number is new to me" (old account is detached and locked; its roles are not passed on) | `routes/auth.ts`, `services/identity.ts` |
| One session per device; refresh tokens rotate; reusing an old refresh token closes the session | `lib/tokens.ts` |
| Invites expire after 14 days, can be cancelled, and only the invited number can accept | `routes/units.ts` |
| The last admin of a church or organization cannot be removed (even by themselves) | `routes/units.ts` |
| Every login, invite, role change, verification and phone change goes into `audit_log`. A database trigger blocks changes and deletes on it | `lib/audit.ts`, migration |
| Pilot is invite-only: only platform admins add organizations and independent churches; org leaders add churches in their own tree | `routes/units.ts`, `REGISTRATION_MODE` |

## Not built yet

- Giving. When it comes: verified churches only, and a second admin must approve any payout number change.
- Posting "as" a church (the `audit_log` is ready: `as_unit_id`).
- Church locations (PostGIS), services, attendance.
- Admin web dashboard (port 3200).
