# Product

IMSF — a family household management system: snap a receipt and the fridge
and the expense book are both recorded. Built for families who cook at home,
track what they spend, and want nothing wasted.

> Source: IMSF reform plan (`IMSF-cai-cach-ke-hoach.md`, 2026-11-21, Lam
> approved the whole reform 2026-11-21 20:51, new name IMSF) and the shipped
> IMSF-v2 Phases 1–2 + frontend FE-01–FE-04. Written by hand following the
> Impeccable `init` flow — the `/impeccable init` slash command is not
> available to this agent, so this file is the manual equivalent. No fact
> here is inferred beyond the plan and the shipped code; anything still
> undecided is marked as such.

## Platform

- **web** — a standalone website in `web/` (Vite + React + TypeScript),
  containing the landing page, auth pages, app shell, and blog.
- **WeChat Mini Program** — the existing Taro build (`frontend/`) stays for
  the Mini Program only. Taro H5 was retired in Reform Phase 5
  (decision §10 Q1 of the plan); the H5 build target was removed from
  frontend CI and the website is `web/`.

## Stack

- Backend: Python FastAPI, API `/api/v2`, on Altare at
  https://imsf.go.altare.global; PostgreSQL + Redis/Valkey. The old
  Oregon EC2 backend is stopped and is not the production target. No API
  change in this reform.
- Website (`web/`): Vite 8.3.8 + React 18.3.1 + TypeScript 5.9.3 +
  Tailwind CSS 4.3.0 + DaisyUI 5.8.2 (themes `imsf-swiss` light +
  `imsf-swiss-dark`, default light, choice in localStorage
  `imsf.theme`), react-router-dom
  6.x. MUI is the fallback only and is NOT installed in `web/`.
- Mini Program (`frontend/`): Taro 4.3.3 + React 18 + MUI 9.5.0 (H5) +
  NutUI 3.0.20 (Mini Program). Never mix DaisyUI + MUI in one app.
- Design method: Impeccable (pbakaus/impeccable v4.10.0) — a design skill
  for coding agents, NOT a component library; nothing to import.

## Users

- **Primary user:** a family that cooks at home — one household, several
  members sharing one fridge and one expense book.
- **Situation:** after grocery shopping, someone photographs the receipt;
  during the week, members check what is about to expire and what was spent.
- **Job to be done:** know what food is in the fridge and when it expires,
  know what the household spent and on what, and cook from what is about to
  expire instead of wasting it.
- **China-first:** default language zh-CN, default currency CNY, default
  timezone Asia/Shanghai; Vietnamese and English interfaces supported.
  Receipt OCR covers simplified-Chinese and Vietnamese supermarket receipts.

## Product Purpose

One receipt photo drives two records: the ingredients go into the fridge
with shelf-life reminders, and the spending goes into the expense book.
Around that core, IMSF provides:

1. **Receipt scan** — photograph a receipt; OCR + LLM extract items, prices
   and totals; the user confirms, then items enter the fridge and the
   expense is booked.
2. **Smart fridge + Lazy Tracking** — every ingredient has a shelf-life
   reminder; when something is about to expire, IMSF asks one question and
   the user answers in one tap (finished it, or keep three more days).
3. **Expense book** — manual entries or automatic booking from receipts;
   monthly view, by-category totals, 14 currencies summed only within one
   currency, never mixed, never converted.
4. **Community recipes** — a public blog (`/blog`) sharing recipes, so
   families can see what others cooked from soon-to-expire ingredients;
   like/save, and one-tap shopping lists (posting + comments deferred).
5. **Appliance maintenance** — purchase date and maintenance cycle per
   appliance, reminders before due, records always checkable.

## Positioning

- IMSF is **one household system** (scan + fridge + ledger + recipes +
  maintenance), not a catalogue of separate products and not an enterprise
  reporting tool. It is designed for a family's daily cooking, bookkeeping
  and fridge management.
- Free for family use. No paid plan, no advertising in the interface
  (advertising-free is a product commitment to confirm, plan §4.4).
- The website's three modes (Impeccable): landing = Persuade, app =
  Operate, blog = Read.

## Operating Context

- **China-first, GFW reality:** Google Fonts and Google-hosted assets are
  blocked in China, so the site uses **system fonts only** and self-hosts
  every asset (icons as local SVG files, no icon font via CDN, no emoji as
  icons). Nothing is fetched from a third-party CDN at runtime.
- **14 currencies, no conversion:** CNY, VND, USD, EUR, HKD, THB, MYR,
  SGD, IDR, PHP, KHR, LAK, MMK, BND. Amounts are summed only within one
  currency.
- **Auth split:** website uses **email + password** login (register/login
  endpoints, argon2id); the WeChat Mini Program uses **WeChat login**.
  Tokens use the existing keys `imsf2.access_token` /
  `imsf2.refresh_token` / `imsf2.household_id`, single-flight refresh.
  Authenticated users own a canonical 100-character display name through
  `PATCH /api/v2/auth/profile`; web stores only a local cache for chrome.
- **WeChat template messages are NOT available:** Lam's Mini Program
  account has no template-message function (error 48001, confirmed
  2026-11-21). Notifications run on the in-app channel (the designed
  fallback). Do not design a flow that depends on WeChat template messages.
- **No automatic shutdown of the GPU host; no deployment without Lam's
  separate approval.** Verification green auto-pushes/auto-merges; deploy
  still needs his word.
- **Dark mode (Dashboard Phase A, 2026-11-22):** two DaisyUI themes,
  `imsf-swiss` (light, default) + `imsf-swiss-dark`; the choice is
  stored in localStorage `imsf.theme` and applied before first paint
  by an inline script in `web/index.html` (no flash of the wrong
  theme). `prefers-color-scheme` is never consulted. The toggle sits
  in every header (landing, public, auth, app topbar) + the 我的 page
  (segmented 外观 control). All custom CSS colours are `var(--im-*)`
  (see DESIGN.md); the header follows the page theme. The language
  dropdown panel is âm tường — same background as the header, no
  shadow, one hairline — in both themes. The hero is a solid dark
  band (no gradient, no mock screenshot) with the real dashboard
  screenshot inside it: `web/public/dashboard-hero.png` (1280×860,
  light theme, from the Phase B verification session 2026-11-22 —
  real `/app/dashboard` data; the milk row was inserted directly
  into the DB, see the plan note).
- **User dashboard (Dashboard Phase B, 2026-11-22):** `/app/dashboard`
  is the post-login destination (D1 — replaces the Q2 redirect to
  `/app/upload`); the sidebar's first item is 仪表盘 (icon `home`),
  there is no 首页 nav item and no duplicate 拍照 nav item
  (`/app/upload` stays reachable via the sidebar 拍照 button + the
  mobile FAB). 7 widgets, all from existing endpoints: monthly
  spending (household default currency, top 3 categories), expiring
  soon (Lazy Tracking 1-tap 已用完 / 再放三天), recent transactions
  (8), quick actions, fridge counts, upcoming maintenance (dated
  only, overdue first), unread notifications. The notifications
  widget is non-navigating — there is no web notifications page. Unread
  is server-side (`sent`/`delivered`); opening the topbar bell marks
  visible rows `read` through the batch notification API so the count
  syncs across devices, while `read` rows remain open/actionable. Every
  widget has an honest empty state for a new household. Layout: desktop 12-column grid (8+4 / 8+4 /
  4+4+4), mobile 1 column, quick actions a 2×2 grid. Hero image:
  `web/public/dashboard-hero.png` — the 1280 light screenshot from
  the Phase B verification session (milk row visible, chip 还剩 2 天).
- **First-household onboarding:** a web account with no household sees real
  create-or-join choices inside the app shell instead of permanent empty
  pages. Creation uses the real POST /households API, stores the created
  household selection, trims the name server-side, and rejects blank or
  over-100-character names with 422; joining uses the same single-use invite
  API as 我的, so an invitee does not need a placeholder household first.
  Accounts that already have a stored
  household render optimistically while the shell verifies membership.
  Accounts with multiple households can switch the active ledger from the web
  我的 page; the shell chrome, notification bell and household-scoped hooks
  follow that explicit selection, including its currency and timezone. Owners
  can generate single-use household invitation codes and other signed-in
  accounts can join from the same page; the Mini Program 我的 page exposes the
  same join, invite, member-list, revocation and member-removal flows. Only
  the SHA-256 hash is stored. Owners can revoke unused invitations and remove
  non-owner members; non-owner members can also leave a household themselves.
  Because membership is checked live, removed or relinquished access ends
  immediately, while data already contributed stays in the household ledger.
- **Admin dashboard (Dashboard Phase C, 2026-11-22):** `/admin/*` is
  a separate area from the family app, with its own shell
  (`AdminShell` — the user `AppShell` sidebar is unchanged) and a
  persistent "Admin / 管理后台" banner + a "Return to family app"
  link to `/app/dashboard`, so admin scope is never confused with
  household scope. 5 pages: Overview (operational counts — accounts
  are labelled as not-people — + actionable exceptions linking to
  System), Users (search by email exact / openid exact / name,
  login-method + enabled/disabled filters, paginated; detail with
  households, ownership and data counts; Disable / Re-enable with a
  REQUIRED reason; deliberate audited "Inspect household data",
  read-only, paginated), Recipes (seed list incl. drafts + hidden,
  create/edit draft, publish / hide / republish; honest empty state
  "No recipes yet."; no community approval states in v1), System
  (dependency statuses with check timestamps, cron last/next run +
  `job_runs` history, receipt worker + receipt jobs, Vercel links
  with `imsf-api` marked hollow/unconfigured, read-only config),
  Audit (filterable, paginated, append-only). Guard: `GET
  /api/v2/admin/me` on mount — 401 → `/login`, 403 → a plain
  "no access" page that names no admin. The "管理后台" link on 我的
  appears only when that same `/me` check says admin (checked on
  我的, never on every app page). Admin identity is the env
  allowlist `IMSF_ADMIN_USER_IDS` (user IDs, never email; empty /
  missing / malformed → nobody is admin); `demo@imsf.app` is never
  in it. Every admin response sets `Cache-Control: no-store`. v1 has
  NO user/household delete, NO password reset UI, NO bulk export, NO
  secret editor, NO deploy/GPU controls, NO blind retry buttons.
  The frontend guard only decides what to show — enforcement is the
  backend `require_admin` dependency on every `/api/v2/admin`
  request (JWT + enabled user + allowlist; disabled → 403, stale
  token version → 401). Knowledge search returns a controlled 503
  when the GPU is off (was 500).
- **Dark error-text correction (R3):** the plan's dark error `#EF5350`
  is 4.38:1 on card surfaces (below 4.5:1), so dark error *text* is
  `#FF8A80` (6.69:1 on cards); `#EF5350` survives only as DaisyUI
  `--color-error` (a background) with dark content `#1A1C1A`.
- **Known light-theme gap (R7, documented, not fixed):** the light
  input border `#E3E3E4` on white is 1.28:1 (below WCAG 1.4.11's 3:1
  for UI boundaries) — kept deliberately to avoid visibly changing
  the approved light design; the `:focus-visible` ring is the focused
  boundary. The dark input border `#6E756E` passes (3.62:1 / 3.22:1).

## Capabilities and Constraints

Capabilities (shipped): Phase 1 receipt pipeline (OCR → Qwen 14B JSON
contract → 2% reconciliation → inventory) with 13 tables; Phase 2 (fridge,
transactions, per-currency spending summary, notifications, shopping lists,
equipment maintenance, RAG shelf-life) with 20 tables; Phase 3 email login
(migration 0006) with 22 tables; frontend FE-01–FE-04 (Taro + MUI/NutUI,
Swiss style, desktop shell ≥1024px).

Constraints that future work must preserve:

- **Swiss anchor + one accent:** fresh bright white surfaces, hairline
  1px dividers, left-aligned type, and a single accent, dark orange
  `#C2410C`. No decorative gradients of any kind.
- **System font stack only** — `"PingFang SC", "Hiragino Sans GB",
  "Microsoft YaHei", system-ui, -apple-system, "Segoe UI", sans-serif`.
  No Google Fonts, no web fonts at all.
- **No guessed blue:** the guessed info blue `#1565C0` was deleted; info
  states fall back to accent + icon. Green `#2E7D32` is semantic success
  only.
- **No fabricated content:** no invented reviews, star ratings, user
  counts, prices, or legal text. Empty review slots stay visibly empty
  until real feedback exists; the privacy-policy / terms pages stay
  "being written" until real text exists.
- **Known open gaps (do not paper over):** SMS OTP H5 login, offline
  queue and WebSocket are deferred. D-F2 is closed: receipt reprocess is
  available only for `failed`/`needs_review`, deletes the old OCR line
  set after explicit user confirmation, resets the receipt to `pending`,
  requeues the same image, and rejects `completed` receipts because
  inventory/ledger side effects already exist. `processing_started_at`
  tracks the current pass so reprocessed receipts do not inherit the
  original upload's timeout age. D-F3 is closed: confirm accepts a full
  corrected line set — updates existing lines, inserts `line_id: null`
  lines with `raw_name`, deletes omitted lines, accepts `canonical_name`
  for master-ingredient mapping (explicit null clears/re-resolves a
  wrong mapping), and uses optional `base_line_ids` to reject stale
  concurrent review drafts. Dark mode shipped in Dashboard Phase A; the
  `#D32F2F` error-text gap is closed too — all light error text is now
  `#B71C1C`.

## Brand Commitments

- **Name:** IMSF (product-facing). `IMSF-v2` is an internal repo/brand
  block name and does not appear on the landing page.
- **Visual identity:** Swiss anchor (see DESIGN.md), accent `#C2410C`,
  fresh bright white, no cream / warm paper.
- **Language:** UI copy in zh-CN by default; every user-facing string
  exists in zh-CN, vi and en.
- **Honesty:** the product never claims what it cannot do — the FAQ
  answer about login states the post-reform truth (web = email, Mini
  Program = WeChat), and the reviews section shows empty slots rather
  than invented testimonials.

## Evidence on Hand

- Reform plan `IMSF-cai-cach-ke-hoach.md` (§§1–11, 17 decisions Q1–Q17
  approved by Lam 2026-11-21 20:51).
- Design docs `IMSF-v2-phase1-api-db-design.md` and
  `IMSF-v2-phase2-api-db-design.md`; frontend design doc + Figma file
  `IMSF-v2` (`jL0zlVLR9NxURqHV5OOZaq`, Screen 1 built; MCP blocked on
  Starter tool-call limit).
- Shipped code: backend main @ 20c908b (Phase 2 email login); frontend
  FE-01–FE-04 on main. The Oregon live API and retired H5 URL that were
  present when this evidence was captured are historical; current
  production endpoints are in `README.md` and `docs/operations.md`.
- DaisyUI decision: Codex verdict 2026-11-21 ~20:47 — DaisyUI 5.8.2 +
  Tailwind v4 for `web/`, Impeccable for quality control, MUI as fallback.
- The >90% receipt-eval gate still needs 50 real simplified-Chinese +
  Vietnamese supermarket receipts (the Taiwan B2B invoice dataset Lam
  uploaded is NOT usable for it).

## Product Principles

1. **One photo, two records.** Every flow is judged by whether the
   receipt-to-fridge-and-ledger path gets shorter.
2. **Verify by looking.** Ship only what a real render at real sizes
   proves: screenshots at 375px / 768px / 1024px / 1280px, computed
   styles, and test counts — never an agent's self-report alone.
3. **Nothing invented.** Meanings, conclusions, numbers and copy come
   from a source or a draft Lam approved; a field the source lacks stays
   empty.
4. **Small decisions without asking, Lam-only choices brought once.**
   Verify-green auto-pushes and auto-merges; deploy needs Lam's separate
   approval.
5. **Plans first, then small implementation steps after scope is
   approved.** Proposals stay proposals until Lam confirms them.

## Accessibility & Inclusion

- All text ≥ 4.5:1 contrast against its background in BOTH themes
  (contrast table in DESIGN.md, dark palette added in Dashboard
  Phase A). Never use `#79747E` (outline) as text colour; never use
  warning `#B45309` on white at 12px.
- Every interactive element has a visible `:focus-visible` outline:
  2px solid `var(--im-focus)` (`#9A3412` light / `#F97316` dark),
  offset 2px.
- Real links and buttons (not divs with click handlers), labels on
  inputs, `aria-current` on the active nav item, `aria-expanded` /
  `aria-controls` on the FAQ accordion.
- Touch targets ≥ 44px; sidebar nav items are 48px high × 240px wide.
- No information hidden behind hover: labels are always visible; icons
  are decorative (`aria-hidden="true"`).
