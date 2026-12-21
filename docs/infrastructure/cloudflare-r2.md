# Cloudflare R2 media storage

Fukweni keeps uploaded files (pictures, sound, video, PDFs) in a **private** Cloudflare R2 bucket.
PostgreSQL keeps everything about each file (owner, type, size, status, which post it is on).
The API decides who may upload, checks and scans every file, and decides who may see it.

R2 is an extra place to keep files. It does not replace the upload safety rules: every file, whatever its type,
is still checked on its real bytes and scanned by ClamAV before it can be used.

## 1. How it fits together

```
 Mobile / Web app ──(1) ask for upload link──▶  Fukweni API  ──▶ PostgreSQL (media_assets, post_media)
        │                                          │
        └──(2) PUT file to quarantine/<id>──▶  R2 bucket (private)
                                                   │
 Fukweni API ◀──(3) "done": read, check, clean, scan, save cleaned copy as <kind>s/<id>.<ext>
        │
        └──(4) serves /v1/media/<id> after its permission check
```

- `quarantine/` holds files the app sent but nobody has checked. Nothing there is ever served or given a read link.
- `images/`, `audios/`, `videos/`, `documents/` hold the cleaned, scanned copies. Their names are the file id; the
  sender's file name is never used or kept.
- The bucket has no public access (r2.dev is off, no custom domain). Files leave the bucket only through the API.

## 2. Buckets

| Environment | Bucket | Status |
|---|---|---|
| Development | `fukweni-dev-media` | Created 2026-12-21. Western Europe, Standard storage, private. |
| Staging | `fukweni-staging-media` | Not created. Needs the owner's approval. |
| Production | `fukweni-production-media` | Not created. Needs the owner's approval. |

Rules set on `fukweni-dev-media` (set the same on every bucket):

- **Lifecycle:** delete objects under `quarantine/` after 1 day; abort unfinished multipart uploads after 1 day.
- **CORS:** `PUT` only, with headers `content-type` and `content-length`, from the app's own origins.
  Development: `http://localhost:3200`, `http://localhost:3202`, `http://localhost:8200`. Production: the exact
  https origins only. Phones (the Expo app) do not need CORS.
- **Public access:** off. Do not turn on r2.dev or a public custom domain for these buckets.

## 3. Settings (`backend/.env`)

```
STORAGE_DRIVER=r2            # local = keep files on this server's disk (default)
R2_ACCOUNT_ID=               # Cloudflare account id
R2_ACCESS_KEY_ID=            # from an R2 API token
R2_SECRET_ACCESS_KEY=        # from the same token. Never commit, never paste in chat or tickets.
R2_BUCKET=fukweni-dev-media
R2_ENDPOINT=                 # leave empty (only for special buckets, for example EU jurisdiction)
UPLOAD_URL_TTL_S=600         # how long an upload link works
UPLOADS_ENABLED=on           # uploads are still off by default
MALWARE_SCAN=clamd           # production refuses uploads without a real antivirus
CLAMD_HOST=localhost
```

The server refuses to start with `STORAGE_DRIVER=r2` unless the bucket and key settings are all present.
The R2 key lives only on the server. The app never sees it; it only gets one-file, short-lived upload links.

### Making the R2 key (owner)

1. Cloudflare dashboard, R2, **Manage API tokens**, **Create API token**.
2. Permission: **Object Read & Write**. Apply to **one bucket** (the environment's own bucket).
3. Copy the Access Key ID and Secret Access Key into that server's `.env`. They are shown once.
4. Use a different token for each environment. Revoke a token at once if it may have leaked.

## 4. Upload steps (API)

| Call | What it does |
|---|---|
| `GET /v1/uploads/status` | `direct: true` when R2 uploads are available. |
| `POST /v1/media/upload-intents` `{ kind, size }` | Same gates as every upload: uploads on, signed in, active account, 18+, 20 uploads an hour, 200 MB space (files still being sent count), size limit for the kind. Creates a `media_assets` row (`storage='r2'`, `status='uploading'`) and returns a PUT link for `quarantine/<id>`, signed for that exact size and `application/octet-stream`, valid `UPLOAD_URL_TTL_S` seconds. |
| `PUT <link>` (app to R2) | The app sends the bytes with the `Content-Type` it was given. |
| `POST /v1/media/<id>/complete` | Owner only. Checks the file arrived and is exactly the size promised. Then runs the **same** checks as `POST /v1/uploads`: real type from the bytes must match `kind`, allow list, hidden code, damaged files, PDF actions; pictures are cleaned (EXIF, GPS, comments, trailing data removed). Then the antivirus scans the cleaned bytes. Clean: the cleaned copy is saved as `<kind>s/<id>.<ext>`, quarantine is deleted, row becomes `ready`. Refused or infected: deleted, row `rejected`. Scanner down: stays in quarantine, `202 checking`, retried by `npm run uploads:rescan`. Calling it again is safe. |
| `GET /v1/uploads/<id>` | `waiting_upload`, `checking`, `ready` or `refused`. |
| `GET /v1/media/<id>` | Unchanged rules: the owner always; anyone else only if the file is on a published public post. The API reads the file from R2 and sends it with `nosniff` and a sandbox CSP. |
| `DELETE /v1/media/<id>` | Owner only. Deletes from R2 and marks the row `removed`. |
| `POST /v1/posts` `{ mediaIds }` | Unchanged: up to 4 of your own `ready` pictures, in order. |

Limits (from `src/uploads/inspect.ts`): image 8 MB, document 15 MB, audio 25 MB, video 50 MB.

### Statuses in `media_assets.status`

`uploading` (link given) → `quarantined` (arrived, being checked) → `ready`, or `rejected` / `failed`, and later `removed`.

### Clean-up

`npm run uploads:rescan` (run every few minutes in production):

- gives up uploads still `uploading` after the link time plus 15 minutes, and deletes anything sent;
- retries scans that were waiting for the antivirus;
- gives up R2 files still waiting after 1 day (local files: 7 days). The bucket's own 1-day rule deletes
  anything left in `quarantine/` even if this job does not run.

## 5. Database

No new tables. R2 uses the existing ones:

- `media_assets`: `storage` (`'r2'`), `storage_key` (`quarantine/<id>` while uploading, then `<kind>s/<id>.<ext>`),
  `kind`, `mime_type` (from the bytes, not from the app), `size_bytes`, `sha256`, `status`, scan fields,
  `width`/`height`/`duration_s`/`thumbnail_url` (for later processing).
- `post_media`: many files per post with `position`. `sermons.audio_media_id`, `sermons.video_media_id` and
  `sermon_series.cover_media_id` point at `media_assets` too.

## 6. Code

| File | Role |
|---|---|
| `backend/src/uploads/objectStore.ts` | The only Cloudflare code: R2 through its S3 API (`@aws-sdk/client-s3`), plus an in-memory store for tests. |
| `backend/src/uploads/process.ts` | Check, clean and scan for local and R2 files; the clean-up job. |
| `backend/src/uploads/routes.ts` | Upload, upload-intent, complete, status, serve and delete routes. |
| `backend/src/uploads/inspect.ts`, `scanner.ts` | The byte checks and ClamAV (unchanged). |
| `backend/scripts/r2-check.ts` | `npm run r2:check`: sends, reads and deletes one tiny test file through a real upload link. |
| `backend/tests/r2-uploads.test.ts` | Tests for the R2 flow, using the in-memory store. |

## 7. Testing

- `npm test` runs everything against `fukweni_test` (wiped on each run) and an in-memory bucket. No Cloudflare
  account is needed.
- `npm run r2:check` checks a real bucket with the keys in `.env`. It prints no secrets.
- R2 tests cover: no link without R2 or with uploads off; sign-in; link only for the quarantine key, exact size,
  short life; not served before checks; size mismatch; wrong type; program; EICAR; virus from the engine;
  scanner down then rescan; EXIF removed before saving; deletion from the bucket; expired and abandoned uploads;
  size limits and upload space; several kinds of files; several photos on one post in order; public post access.

## 8. Fresh development setup

1. Follow `backend/README.md` (PostgreSQL, Redis, `npm ci`, `npm run migrate`).
2. Start ClamAV: `docker compose up -d clamav` in `backend/` (or keep `MALWARE_SCAN=builtin` for local tests only;
   it only knows the EICAR test file).
3. Ask the owner for an R2 token for `fukweni-dev-media` (or use `STORAGE_DRIVER=local`).
4. Put the settings from section 3 in `backend/.env`, then run `npm run r2:check`.
5. `npm run dev`.

## 9. Delivery and later work

- **Now:** all files go through `/v1/media/<id>`. The API checks permission every time; R2 egress is free, but every
  view is an R2 read (Class B) and uses API bandwidth.
- **Later, for public posts:** short-lived signed read links (redirect after the permission check) or a Cloudflare
  custom domain with caching for public pictures only. Private and members-only media must keep the permission check.
  Needs the owner's decision before any public access.
- **Video:** R2 stores the original only; it does not convert video. Cloudflare Stream could add converting,
  adaptive streaming and thumbnails later (paid; needs the owner's approval). `media_assets.storage` already allows
  `'stream'`.
- **Big files:** checks read the whole file into memory (fine up to 50 MB). Longer sermons need streaming checks and
  multipart uploads before the limits go up.
- **Posts:** the post route accepts pictures only (up to 4). Video and audio on posts is the next step (composer and
  post route), see the composer work.
- **Profile photos and church logos** are still plain URLs (`users.image`, `units.photo`, `units.cover_image`);
  linking them to `media_assets` is a separate migration.
- **Terms and Privacy** (fukweni.com/terms, /privacy) must name Cloudflare as a storage provider before real users
  upload to R2.

## 10. Costs (checked 2026-12-21 on developers.cloudflare.com/r2/pricing)

| | Free each month | After that |
|---|---|---|
| Storage (Standard) | 10 GB | $0.015 per GB a month; $0.0185 for subscriptions from 1 January 2027 (existing ones move on 15 March 2027) |
| Class A (writes, lists) | 1 million | $4.50 per million |
| Class B (reads, heads) | 10 million | $0.36 per million |
| Egress (downloads) | free | free |
| Deletes | free | free |

Each upload costs about 2 writes (send, saved copy) and 2 to 3 reads (size check, read for scan). Each view is 1 read.
Example: 100 GB stored, 200,000 uploads and 3 million views a month is roughly $1.70 storage + $0 operations.

## 11. Troubleshooting

| Problem | Likely cause |
|---|---|
| Server will not start: "STORAGE_DRIVER=r2 needs ..." | A setting in section 3 is empty. |
| `npm run r2:check` says HTTP 403 | Wrong key, key not allowed on this bucket, or wrong account id. |
| Browser upload blocked by CORS | The web origin is not in the bucket's CORS rule. |
| `complete` answers 409 `not_uploaded` | The PUT did not finish; send again, then call `complete`. |
| `complete` answers 410 `upload_expired` | The link ran out; ask for a new one. |
| Files stay "checking" | ClamAV is not reachable. Files wait safely; run `npm run uploads:rescan` once it is back. |
