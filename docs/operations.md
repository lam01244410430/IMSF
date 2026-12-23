# IMSF — Operations note

Short, verified facts for whoever runs the live system. Last updated for
the Altare backend migration on 2026-12-23. Nothing here is a guess: items
about the live service were read from the live host, code, or provider
documentation; console-only values are explicitly marked as external.

## Backend — Altare

- **Live API:** https://imsf.go.altare.global (`GET /health`, API under
  `/api/v2`). The old Oregon EC2 backend is stopped as part of the
  migration; do not start it for ordinary operations.
- **Repo-provided runtime contract:** root `Procfile` starts the web process
  with `sh scripts/start_altare_web.sh`. That script runs
  `python -m alembic upgrade head` and then execs uvicorn on `0.0.0.0` and
  `$PORT`. New migrations therefore run before the new web process accepts
  traffic; keep migrations backward-compatible with the previously running
  version during rollout. The Procfile also declares
  `worker: python -m worker.main`; Altare does not start non-web Procfile
  entries automatically, so add that worker once from the app's Processes
  page after deploy. Receipt upload/reprocess on Altare fail closed with a
  controlled 503 until both durable object storage is configured and
  `RECEIPT_WORKER_ENABLED=1`, instead of queueing work that no worker can
  complete.
- **Detected build:** Altare should use the repository root, Python runtime,
  `requirements.txt` install, no separate build command, and health path
  `/health`. Use Python 3.12 unless the runtime is deliberately upgraded.
- **Deploy mechanism:** Altare can deploy every push to `main` when the app
  is GitHub-connected and `onPush` is `deploy`. Otherwise a team member with
  Altare access can run `altr deploy <app> --ref main`; `altr deploy` reads
  the commit already pushed to GitHub, not local files. Team API tokens are
  created in the Altare console and stored outside this repo.
- **Required settings are outside the repo:** database/resource connections
  and secrets such as `DATABASE_URL`, `REDIS_URL` (receipt queue/worker),
  `JWT_SECRET`, OCR keys and `RECEIPT_STORAGE_DIR` live in Altare variables.
  Never print or commit their values. `JWT_SECRET` is mandatory: generate it
  with `openssl rand -hex 32`; the API now fails closed if it is missing or is
  one of the old public placeholders or is shorter than 32 bytes, so a
  secret copied from an old `.env.example` and any short secret must be
  rotated before the next deploy. For receipt images, create/connect a
  U3 bucket with read-write access; Altare injects `S3_ENDPOINT`,
  `S3_REGION`, `S3_BUCKET` and the AWS key variables. New receipts then use
  durable object keys (`receipts/{household_id}/{receipt_id}.{ext}`). Legacy
  rows with `image_object_key IS NULL` still use the local filesystem. After
  connecting the bucket, run
  `python scripts/migrate_receipt_images_to_object_storage.py` once as an
  Altare command job to copy legacy local images without deleting the local
  copies. Set `RECEIPT_WORKER_ENABLED=1` only after the bucket, Valkey and
  worker process are all present.
- **Receipt queue recovery and worker liveness:** the worker scans every
  `RECEIPT_RECOVERY_SCAN_SECONDS` (default 60) for pending/processing
  receipts whose current attempt is older than
  `RECEIPT_RECOVERY_STALE_SECONDS` (default 900) and requeues at most
  `RECEIPT_RECOVERY_BATCH_SIZE` (default 20). This is a bounded backstop for
  Valkey/Redis job loss or a worker crash; it does not restart terminal
  `failed`, `needs_review`, or `completed` receipts. If the initial upload
  enqueue itself fails, the new receipt remains `pending` with delayed-service
  copy so this scan can recover it automatically after Redis/Valkey returns.
  Idempotent upload retries use the same durable marker to rate-limit recovery
  copies, so repeated client retries cannot fill the queue while a copy is
  already inside the current stale window. Keep the defaults unless
  measured OCR latency requires a longer stale threshold. A daemon heartbeat
  thread writes `imsf:receipt-worker:heartbeat` every
  `RECEIPT_WORKER_HEARTBEAT_INTERVAL_SECONDS` (default 5) with TTL
  `RECEIPT_WORKER_HEARTBEAT_TTL_SECONDS` (default 30); admin health treats a
  present key as worker-process liveness, not proof that the current OCR call
  is making progress.
- **Self-hosted receipt OCR/structuring on Altare:** after the release that
  includes `app/ocr_rapidocr.py` and `app/receipt_parse_heuristic.py` is
  deployed, set `OCR_PROVIDER=rapidocr` and
  `STRUCTURING_PROVIDER=heuristic`, then set `RECEIPT_WORKER_ENABLED=1`.
  Do not enable the worker flag before that deployment: older worker builds
  do not know those providers. `rapidocr` runs locally on CPU through
  `rapidocr-onnxruntime`; the heuristic parser is deterministic and stores
  OCR raw text even when a receipt ends in `needs_review`. `baidu`/`qwen-vl`
  OCR and `qwen` structuring remain valid choices for other environments
  with their respective credentials/Ollama service.
- **Vercel backend mirror:** https://imsf-api.vercel.app is not the working
  backend; do not route production traffic to it unless its database and
  environment are deliberately configured and verified. The root `vercel.json`
  is only for this root-directory Python mirror: it installs
  `requirements-vercel.txt`, the locked dependency set without the worker-only
  RapidOCR/onnxruntime/OpenCV chain, so the serverless bundle stays within
  Vercel's size limit. `app/ocr_rapidocr.py` lazy-imports that package, so the
  mirror still starts without it; Altare installs the full locked
  `requirements.txt` and has the real OCR dependency. Both locks are exact
  and hash-checked; regenerate them together with `uv pip compile
  requirements.in --generate-hashes --only-binary :all: --emit-build-options
  --python-version 3.12 -o requirements.txt` and the same command with
  `requirements-vercel.in`/`requirements-vercel.txt` after editing either
  `.in` file.
- **Dependency audits:** CI audits backend, website and Mini Program
  production dependencies. The Mini Program gate uses one narrow,
  machine-checked exception for Taro's pinned `swiper` chain. Triage on
  2026-12-23 found no `<Swiper>`/`SwiperItem`
  use in IMSF source outside test stubs and no Swiper implementation bundle
  in the current weapp build, so this advisory is not reachable in the
  shipped Mini Program. Do not force an override to Swiper 12 without
  proving Taro compatibility (even current Taro 4.4 beta pins Swiper
  11.1.15); reassess if Taro updates upstream or IMSF starts using Swiper.

## Daily jobs — legacy Oregon cron, not migrated here

The old Oregon cron below is historical and must not be restarted with the
Oregon host:

```
0 8 * * * cd /home/ubuntu/IMSF && set -a; . /home/ubuntu/imsf.env; set +a; .venv/bin/python -m app.jobs.daily && .venv/bin/python -m app.jobs.send_wechat >> /home/ubuntu/imsf-jobs.log 2>&1
```

No Altare command-job configuration exists in this repository. If daily
notifications are re-enabled on Altare, configure command jobs in the console
for `python -m app.jobs.daily` and `python -m app.jobs.send_wechat` with the
same secret variables; never print or commit those values.

## Email login (Phase 2, migration 0006)

- Endpoints `POST /api/v2/auth/email/register` and `/login`; passwords are
  argon2id hashes (`password_hash` column). Authenticated email users can
  change the password with `POST /api/v2/auth/email/change-password`; a
  successful change increments `auth_version`, invalidates prior access and
  refresh tokens and returns fresh tokens for the current session. The
  existing password-lockout state applies to this endpoint too, so a valid
  bearer token cannot bypass online-guessing protection. Authenticated
  users (email or WeChat) can update their display name with
  `PATCH /api/v2/auth/profile`; names are trimmed, must be non-empty,
  and are limited to the 100-character database column. Profile updates
  do not rotate `auth_version`. **No email verification in v1** (no
  SMTP) and **no forgot/reset email flow**.
- **Admin password reset (manual operator command only):** run
  `python scripts/admin_reset_password.py --email user@example.com` against
  the production database as an Altare command job or equivalent operator
  shell. Provide the temporary password through the temporary secret
  environment variable `IMSF_ADMIN_RESET_PASSWORD` (remove it after use) or
  type it at the hidden interactive prompt twice. Never pass it as a
  command-line argument: argv can leak through shell history, process
  listings and command-job logs. There is no HTTP reset flow.
- **Two separate user rows:** a person with both a WeChat account and an
  email account has **two separate rows in `users`** in v1 (no linking).
- **Rate limiting/lockout:** from migration 0015, PostgreSQL table
  `auth_rate_limits` stores the registration throttles and login lockouts.
  Redis is not required for email auth, though it is still required for the
  receipt queue. If the database store is unavailable, auth fails closed
  with controlled 503 `Authentication service temporarily unavailable`.
- **Email validation, verified from code (2026-11-22):** the endpoints use
  pydantic `EmailStr` (`app/api/auth.py`) with `email-validator==2.4.0`
  (`requirements.txt`); no `check_deliverability` is configured anywhere,
  so validation is **syntax-only — no DNS/MX deliverability check**. A
  syntactically valid but nonexistent domain (e.g.
  `user@nonexistent-domain-xyz123.com`) **passes**. Rejected: missing `@`,
  single-label domains (`a@b`, `user@localhost`), IP-literal domains, and
  reserved/special-use names (`.invalid` TLD). The app strips whitespace
  and lowercases the whole address before storage; invalid syntax returns
  422. Pydantic version in the live venv: 2.14.4.

## /knowledge and the GPU

- **GPU host `qwen-gpu-server` is OFF** on Lam's order (since 2026-11-21).
  Do not start it without Lam's explicit order; its external IP is
  ephemeral and may change on restart.
- While the GPU is off, **live `/knowledge` search returns a controlled 503**
  because the embedding service is unreachable. Re-check citations when Lam
  restarts the GPU. Everything else on the website works without the GPU.

## Web browser hardening headers

- `web/vercel.json` applies baseline response headers to every route:
  `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
  `Referrer-Policy: strict-origin-when-cross-origin`, and a restrictive
  `Permissions-Policy` for browser features the app does not use. Vercel
  already emits HSTS on the HTTPS production hostname. The production CSP
  locks scripts to `'self'` plus the exact SHA-256 hash of the pre-paint
  theme script in `web/index.html` (no `'unsafe-inline'` in `script-src`);
  if that inline script changes, update the hash in the same change or
  the browser will block first paint theming; the web regression test
  verifies that the configured hash matches the script.

## Dark mode + header (Dashboard Phase A, 2026-11-22)

- Two DaisyUI themes in `web/src/index.css`: `imsf-swiss` (light,
  default) + `imsf-swiss-dark`. All custom CSS colours are
  `var(--im-*)` — no hardcoded hex outside the theme blocks and the
  variable definitions.
- **Theme choice:** localStorage `imsf.theme` (`light` | `dark`),
  default light. An inline script in `web/index.html` applies it
  before first paint (no flash of the wrong theme). The production CSP
  allows that one script by SHA-256 hash rather than `'unsafe-inline'`;
  update the hash in `web/vercel.json` whenever the script changes.
  `prefers-color-scheme` is never consulted anywhere.
- **Toggle:** in every header (landing, public, auth, app topbar) +
  the 我的 page (segmented 外观 control). Both read the same
  `ThemeProvider` context.
- **Logo:** `web/src/assets/logo-dark.svg` is the dark wordmark; the
  header swaps `src` by theme.
- **Verify both themes:** build `web/` (`npm run build`), then check
  the landing / login / register pages at 1280px + 375px in light and
  dark, the language dropdown open (must read as a flat extension of
  the header — no shadow), and a hard reload with
  `localStorage['imsf.theme']='dark'` (first paint must already be
  dark).

## Website deploys

- Website: https://imsf-web.vercel.app (Vercel project `imsf-web`,
  Git-linked to `main`, deploys `web/dist/`; `/api/*` rewrites to
  `https://imsf.go.altare.global/api/*` via `web/vercel.json`). A push to `main`
  redeploys it; pushes to other branches do not change the live site.
- Custom domain `imsf.whodesignthis.com` is still deferred: it needs Lam's
  DNS decision; the current production hostname is the Vercel hostname above.
