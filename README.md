# Pulseboard — Live Collaborative Questionnaire Platform

Pulseboard is a real-time, group-based questionnaire app. The host builds a questionnaire, opens a live session, and shares a link or 6-character code. Everyone in the session sees **the same question at the same time**; **the first valid submission wins**, is recorded against that participant, and the session advances automatically for everyone.

It is not an individual survey: each question has exactly one accepted answer per session, and accepted answers are read-only history.

Built with React, Vite, TypeScript, Tailwind CSS, React Router, Lucide icons, and Supabase (PostgreSQL, Auth, Realtime, RPC functions, and Row Level Security). Deployable as a static Vite app on Vercel with Supabase as the entire backend.

---

## Contents

- [What is included](#what-is-included)
- [How it works](#how-it-works)
- [Routes](#routes)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Local setup](#local-setup)
- [Supabase project setup (hosted)](#supabase-project-setup-hosted)
- [Environment variables](#environment-variables)
- [Run locally](#run-locally)
- [Deploy to Vercel](#deploy-to-vercel)
- [Testing](#testing)
- [Database design](#database-design)
- [Security model](#security-model)
- [Realtime and reconnection](#realtime-and-reconnection)
- [CSV export](#csv-export)
- [Seed data](#seed-data)
- [Troubleshooting](#troubleshooting)
- [Verification status](#verification-status)

---

## What is included

**Host**

- Email/password registration, login, logout, persistent sessions, forgot-password and reset-password flows, protected host routes.
- Dashboard with questionnaire cards, Ready/Draft and Live now badges, recent sessions, and per-questionnaire session history.
- Questionnaire editor: title, optional description, ordered text questions with optional helper text, add/edit/delete, drag-and-drop reordering, accessible Move up/down buttons, read-only preview, inline validation and an error summary, unsaved-changes guard, and duplicate/delete actions.
- Lobby: session title, code, shareable join link, copy buttons, QR code, live participant list, presence, Start questionnaire, and Cancel session.
- Live host dashboard: current question, progress, participants with online indicator, accepted answer and submitter, response history, Pause/Resume, End, Export CSV, and a Results link.
- Results page: summary cards (total, answered, unanswered, participants, status, duration), session metadata, full accepted-answer history, and CSV export.

**Participant**

- Join from `/join` by code or from `/join/:sessionCode`, enter a display name, and land in the session.
- Lobby, active question, submitting, accepted answer, first-answer-wins notice, paused, completed, cancelled, reconnecting, and offline states.
- Draft answers survive refreshes and keyboard dismissal on the same device.
- Reconnect from the same browser without re-entering a name; another device is a new participant.
- Read-only history of accepted answers and who submitted them.

**Backend**

- PostgreSQL schema with UUID keys, constraints, indexes, and immutable per-session question snapshots.
- `SECURITY DEFINER` RPC functions with an empty `search_path`, explicit authorization, and structured `{ ok, error_code, message }` results.
- First-submission-wins enforced by a transaction that locks the session row with `SELECT ... FOR UPDATE` plus `UNIQUE (session_id, session_question_id)` on responses.
- RLS enabled on every application table; hosts get owner-scoped read/write where appropriate and participants have no direct table privileges.
- Private Supabase Realtime Broadcast channels per session (`session:<session UUID>`), authorized through RLS policies on `realtime.messages`, plus Presence for online indicators.
- Monotonic `state_version` so clients ignore duplicate or out-of-order notifications and always reconcile against the database.

## How it works

1. **Host creates a questionnaire.** `save_questionnaire` validates and saves the questionnaire and ordered questions in one transaction. Existing sessions are never affected because...
2. **Starting a session snapshots questions.** `create_live_session` creates a `waiting` session with a unique 6-character code and copies the questions into `session_questions`. Editing the original questionnaire later changes future sessions only.
3. **Participants join with anonymous auth.** Each browser signs in anonymously with Supabase Auth, then calls `join_session`. The database binds the participant to `auth.uid()`, stores only a SHA-256 hash of a one-time 64-hex identity credential, and returns the raw credential once. The browser stores that credential locally.
4. **Host starts the session.** `start_session` moves `waiting → active`. Everyone's current question is `sessions.current_question_order`, read from the backend; clients never advance themselves.
5. **A participant submits.** `submit_answer` requires the session, participant, credential, answer, **and the exact `session_question_id`** the participant was looking at. The session row is locked, identity and membership are checked, and the function accepts at most one answer for that question.
6. **One winner, one advance.** The winning response is inserted, the session advances exactly once (or becomes `completed` after the last question), `state_version` increments, an audit event is written, and a private Broadcast tells connected clients to re-fetch authoritative state.
7. **Losers get the exact race result.** If the question was already answered, the RPC returns `question_already_answered` with the winner's name and answer, and the UI shows: `This question has already been answered by <Participant Name>.`
8. **Realtime is only a hint.** Broadcast payloads carry a state version and never secrets. Clients re-fetch `get_session_state` on events and on reconnect/focus/online, so missed, duplicated, or out-of-order messages cannot diverge state.

To guarantee an answer typed for question N can never be applied to question N+1, `submit_answer` rejects submissions for any question other than the current one and verifies the credential, auth user, and session membership inside the same locked transaction.

## Routes

| Route | Access | Purpose |
| --- | --- | --- |
| `/` | Public | Landing page, code entry, host sign-in links |
| `/join` | Public | Enter a session code |
| `/join/:sessionCode` | Public | Look up a session, join with a display name, reconnect, or see ended/cancelled state |
| `/auth/login` | Public | Host login |
| `/auth/register` | Public | Host registration |
| `/auth/forgot-password` | Public | Request a password reset email |
| `/auth/reset-password` | Public | Set a new password from the recovery link |
| `/auth/callback` | Public | Handle email-confirmation / auth callback links |
| `/sessions/:id/participant` | Participant with saved identity | Live participant experience |
| `/dashboard` | Host only | Questionnaires, live/previous sessions |
| `/questionnaires/new` | Host only | Create a questionnaire |
| `/questionnaires/:id` | Host only | Questionnaire overview with Open/Edit/Preview/Start/Duplicate/Delete |
| `/questionnaires/:id/edit` | Host only | Edit and reorder questions |
| `/questionnaires/:id/preview` | Host only | Read-only preview |
| `/sessions/:id/host` | Host owner | Lobby → live dashboard → final summary |
| `/sessions/:id/results` | Host owner | Results summary and CSV export |
| `/settings` | Host only | Profile display name, read-only email, change password, sign out |
| `*` | Public | Not-found page |

Authorization is enforced in the database, not by route hiding. Host RPCs verify ownership; `get_session_state` verifies the caller is the host or a joined participant; participants have no table-level write access.

## Tech stack

- **Frontend:** React 19, Vite 8, TypeScript 5.9, Tailwind CSS v4, React Router 7, Lucide React, dnd-kit, qrcode.react, `@fontsource-variable/inter`.
- **Backend:** Supabase Postgres, Supabase Auth (email/password for hosts, anonymous for participants), Supabase Realtime (private Broadcast + Presence), PostgreSQL RPC functions, RLS.
- **Testing:** Vitest + Testing Library + jsdom for frontend/unit tests; `embedded-postgres` + `pg` for SQL, RLS, privilege, and concurrency tests.
- **Deployment:** Vercel static build with SPA rewrites (`vercel.json`).

There is no custom Node server, no Edge Functions, no Firebase, no Redis, and no custom WebSocket server.

## Project structure

```text
src/
  app/                 App shell, routes, config-missing screen, error boundary, auth provider
  components/
    common/            Buttons, inputs, modal, confirm dialog, toast, badges, etc.
    layout/            HostLayout, PublicLayout, AuthLayout, ProtectedRoute
    participant/       QuestionAnswerForm
    questionnaire/     QuestionnairePreviewContent
    session/           Lobby, host live dashboard, history, presence/connection UI, QR code
  hooks/               useAuth, useSession, useRealtimeSession, usePresence, useParticipantIdentity...
  lib/                 Supabase client, RPC wrapper, validators, errors, constants, utilities, draft storage
  pages/               One component per route
  services/            auth, questionnaire, session, participant, response, export
  styles/              Tailwind v4 entry with design tokens
  types/               Database, session, questionnaire, participant, response types
supabase/
  migrations/
    20261226000100_schema.sql      Tables, constraints, indexes, triggers
    20261226000200_functions.sql   RPC functions, broadcasts, grants
    20261226000300_rls.sql         RLS, table privileges, Realtime Authorization policies
  seed.sql                         Local-only demo host + sample questionnaire
  functions/README.md              Why no Edge Functions are needed
tests/
  db/                  Migrations applied to embedded PostgreSQL; business logic, concurrency, security tests
  unit/                Validators, export, hooks/identity, realtime, and every major page
```

## Local setup

### Prerequisites

- Node.js 20+ (Node 22 recommended) and npm.
- A Supabase project (hosted or local via Supabase CLI + Docker).
- Nothing else: the DB test suite boots its own embedded PostgreSQL.

### 1. Install dependencies

```bash
npm install
```

### 2. Create a Supabase project

Create a project at [supabase.com/dashboard](https://supabase.com/dashboard). Then configure Auth and apply the migrations as described in [Supabase project setup](#supabase-project-setup-hosted).

### 3. Configure environment variables

```bash
cp .env.example .env
```

Fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from **Project Settings → API**. See [Environment variables](#environment-variables).

### 4. Run the app

```bash
npm run dev
```

Open the printed URL (normally `http://localhost:5173`). If the env vars are missing, the app shows a configuration screen instead of crashing.

## Supabase project setup (hosted)

Follow these steps once per Supabase project.

### 1. Apply the database migrations

Migrations are in `supabase/migrations/` and must be applied **in filename order**:

1. `20261226000100_schema.sql` — tables, constraints, indexes, triggers.
2. `20261226000200_functions.sql` — RPC functions, grants, broadcast helper.
3. `20261226000300_rls.sql` — RLS policies, table privileges, Realtime Authorization.

**Option A — Supabase CLI (recommended)**

```bash
npx supabase login
npx supabase link --project-ref <your-project-ref>
npx supabase db push
```

**Option B — Dashboard SQL Editor**

Open **SQL Editor**, paste the full contents of each file, and run them in the order above. Do not run only part of a file. The third file creates policies on `realtime.messages`; do not add `ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY` yourself — Supabase already enables RLS on that table and owns it.

Migrations are safe to re-run for development except where they create objects without `if not exists`; on a fresh project run them once.

### 2. Configure Authentication

In **Authentication → Sign In / Providers**:

- **Email:** enabled. Hosts register and sign in with email and password.
- **Anonymous sign-ins:** **enabled**. This is required — participants use Supabase anonymous auth to obtain a secure `auth.uid()` without creating an email account. If it is disabled, joining a session fails with a clear “Participant access is unavailable right now” message.

In **Authentication → URL Configuration**:

- **Site URL:** `http://localhost:5173` for local development, or your Vercel production URL.
- **Redirect URLs:** add every origin you use:
  - `http://localhost:5173/auth/callback`
  - `http://localhost:5173/auth/reset-password`
  - `https://<your-vercel-domain>/auth/callback`
  - `https://<your-vercel-domain>/auth/reset-password`

The app sends email confirmation links to `/auth/callback` and password recovery links to `/auth/reset-password`. Both must be allow-listed or Supabase will ignore the redirect.

Optional: keep **Confirm email** enabled (recommended for production) so hosts must confirm their address before signing in. The signup UI handles the “check your inbox” state. A minimum password length of 8 matches the app's validation (8–72 characters).

### 3. Enable Realtime

No publication setup is needed because the app does not use Postgres Changes. It uses:

- **Broadcast** from database functions via `realtime.send(...)` on private topics `session:<session UUID>`.
- **Presence** from the browser on the same private topic.

Realtime is enabled by default on hosted Supabase projects. The migration `20261226000300_rls.sql` adds the RLS policies on `realtime.messages` that authorize the session host and joined participants to receive Broadcast/Presence messages on their session's topic and to track their own presence. Only the database (as definer) broadcasts session events; clients cannot broadcast on these topics.

If your project has Realtime disabled at the organization or project level, re-enable it in the Supabase dashboard. With Realtime unavailable, pages still work through authoritative fetches and reconnect/retry reconciliation, but live updates degrade until reconnect.

### 4. RLS

Nothing extra to toggle: RLS is enabled on `profiles`, `questionnaires`, `questions`, `sessions`, `session_questions`, `participants`, `responses`, and `session_events` by the migration. Review [Security model](#security-model) for the exact policy intent.

## Environment variables

`.env.example` documents the only two frontend variables:

```env
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-supabase-anon-key
```

- `VITE_SUPABASE_URL` — **Project Settings → API → Project URL**.
- `VITE_SUPABASE_ANON_KEY` — the **anon / publishable** key from **Project Settings → API**. If the dashboard labels it “Publishable key”, paste that value here.

Both values are safe to expose in browser code, and RLS/RPC authorization protects the data. **Never** put the `service_role` / secret key, database password, or any other secret in a `VITE_*` variable or in `.env.example`. The app never uses a service-role key.

Vite embeds these values at build time. After changing them in Vercel, redeploy.

## Run locally

```bash
npm install
cp .env.example .env   # fill in the two values
npm run dev
```

Then open `http://localhost:5173`.

### Using the Supabase CLI for a fully local stack (optional)

If you have Docker and the Supabase CLI:

```bash
npx supabase init          # if supabase/config.toml does not exist yet
# In the generated supabase/config.toml:
#   - under [auth]: enable_anonymous_sign_ins = true
#   - set site_url / additional_redirect_urls for http://localhost:5173
npx supabase start
npx supabase db reset      # applies supabase/migrations/*.sql and then supabase/seed.sql
npx supabase status        # copy API URL and anon key into .env
```

`supabase/seed.sql` is intended for this local workflow. Do not run it against production.

### Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the Vite dev server |
| `npm run build` | Type-check and build to `dist/` |
| `npm run preview` | Preview the production build |
| `npm run typecheck` | `tsc -b --pretty false` |
| `npm run lint` | ESLint across the repo |
| `npm run test:unit` | Vitest unit/frontend tests in `tests/unit` (jsdom) |
| `npm run test:db` | Embedded PostgreSQL tests in `tests/db` |
| `npm test` / `npm run test:watch` | All tests / watch mode |
| `npm run test:coverage` | V8 coverage |

## Deploy to Vercel

1. Push this repository to GitHub.
2. In Vercel, **Add New → Project** and import the repository.
3. Vercel reads `vercel.json`:
   - Framework: Vite
   - Build command: `npm run build`
   - Output directory: `dist`
   - SPA rewrite: every path serves `index.html`, so deep links like `/sessions/:id/host` and `/auth/reset-password` work on refresh.
4. Add environment variables for **Production** (and Preview/Development as needed):
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
5. Deploy. Note the assigned production URL.
6. In Supabase **Authentication → URL Configuration**, set the Site URL to the Vercel URL and add `https://<domain>/auth/callback` and `https://<domain>/auth/reset-password` to Redirect URLs.
7. If you later change env vars or the Supabase URL, trigger a new deployment so Vite can embed the new values.

CLI alternative:

```bash
npx vercel
npx vercel --prod
```

Then set the two env vars with `npx vercel env add VITE_SUPABASE_URL` / `npx vercel env add VITE_SUPABASE_ANON_KEY` and redeploy.

### Production checklist

- [ ] All three migrations applied in order.
- [ ] Anonymous sign-ins enabled.
- [ ] Site URL and both auth redirect URLs set for the production origin.
- [ ] Vercel env vars contain only the URL and anon/publishable key.
- [ ] No `service_role` key in the frontend or repository.
- [ ] `supabase/seed.sql` **not** executed on production.
- [ ] Smoke test: register host → create questionnaire → start session → join as participant in a second browser/incognito window → answer → verify advance, pause/resume, end, results and CSV export.

## Testing

```bash
npm run test:unit   # 13 files, 188 tests (frontend + business logic helpers)
npm run test:db     # 14 integration tests against embedded PostgreSQL
npm run lint
npm run typecheck
npm run build
```

### Database tests (`tests/db`)

The harness starts a throwaway embedded PostgreSQL instance, installs minimal stubs for the Supabase-managed `auth` and `realtime` schemas (including `auth.uid()`, `realtime.send()`, and `realtime.messages` with RLS), applies every migration in order, and then exercises the real functions and policies as different roles and users.

Covered:

- Questionnaire validation, ordering, snapshot isolation, duplicate, and deletion while sessions/results remain intact.
- Session creation, unique well-formed codes, waiting → active, pause/resume, host-only transitions, idempotent terminal states.
- Join validation, case-insensitive duplicate-name prevention, reconnect with credential rotation, late join while active, rejection once completed/cancelled.
- First-submission-wins: sequential answers, double-submit, answer for an inactive/old question, empty/too-long answers, and session completion after the last question.
- Concurrency: 10 participants submitting simultaneously against a row-locked session — exactly one response row, one state advance, all others get `question_already_answered` with the winner. Also a paused-in-the-middle race.
- Security: unauthenticated and cross-host access, participant table privileges, exact-column grant checks, direct insert/update/delete bypass attempts, identity spoofing with another participant's ID, invalid/replaced credentials, host-only controls, profile privacy, and Realtime topic authorization (host, member, outsider, malformed topic).

The embedded harness proves the SQL logic and policies against PostgreSQL; it is not a substitute for a smoke test against your hosted Supabase project, where Auth and Realtime are real services.

### Unit and frontend tests (`tests/unit`)

- Validators, CSV export and filename, session utilities, participant identity storage, Data API/Realtime hook behavior, `useSession` stale-response protection and throttled reconciliation.
- Page tests with Testing Library for join, participant live screen (lobby, active, race notice, timeout reconciliation, paused, completed, cancelled, offline, access recovery), editor (validation, add/reorder/delete, preview, unsaved-changes guard, save create vs edit), dashboard, host lobby/live/terminal states, results, and settings.
- Tests run in jsdom; Supabase and browser APIs are mocked at the service/hook boundaries where appropriate.

## Database design

| Table | Purpose | Key protections |
| --- | --- | --- |
| `profiles` | Host profile, 1:1 with `auth.users` | RLS: own row only; update only `display_name`; trigger creates profile on signup |
| `questionnaires` | Reusable questionnaire owned by a host | RLS owner-only CRUD; length/check constraints |
| `questions` | Ordered questions in a questionnaire | Owner-only CRUD via parent; unique `(questionnaire_id, display_order)`; `helper_text` optional |
| `sessions` | Live session state and progress | `session_code` unique, 6 chars from `^[A-Z2-9]{6}$`; status check; `state_version`; host read-only via RLS, writes only via RPC |
| `session_questions` | Immutable snapshot of questions for a session | Unique `(session_id, display_order)`; host read-only via RLS; copied by `create_live_session` |
| `participants` | Session-scoped participant identity | `auth_user_id` bound to `auth.uid()`; unique `(session_id, auth_user_id)`; case-insensitive unique display name per session; SHA-256 credential hash only; hash column never granted |
| `responses` | Accepted answers | `UNIQUE (session_id, session_question_id)`; answer length 1–5000; participant name stored for stable history; read-only to host, never editable |
| `session_events` | Audit trail of meaningful actions | Host read-only; payloads contain no credentials |

`current_question_order` points to the active question. After the final question it becomes `total_questions + 1` and the status becomes `completed`. When the host ends a session early, `completed_at` is set and unanswered questions remain unanswered; cancelling a waiting session marks it `cancelled`.

### RPC functions

All are `SECURITY DEFINER` with `set search_path = ''` and fully qualified names. They return JSONB shaped like `{ "ok": true, ... }` or `{ "ok": false, "error_code": "...", "message": "..." }`.

| Function | Caller | Summary |
| --- | --- | --- |
| `get_public_session(p_session_code)` | anon + authenticated | Title, status, joinable flag, participant count for the join page |
| `join_session(p_session_code, p_display_name)` | authenticated (anonymous participant) | Creates or reconnects a participant, rotates and returns a one-time credential, broadcasts `participant_joined` |
| `save_questionnaire(p_questionnaire_id, p_title, p_description, p_questions)` | authenticated host | Create (`null` id) or replace questionnaire + questions in one transaction |
| `duplicate_questionnaire(p_questionnaire_id)` | authenticated host | Copy questionnaire and questions with a ` (copy)` suffix |
| `create_live_session(p_questionnaire_id)` | authenticated host | Validates questions, creates a `waiting` session with unique code, snapshots questions |
| `start_session(p_session_id)` | session host | `waiting → active`; sets `started_at` on first start; broadcasts state change |
| `pause_session(p_session_id)` | session host | `active → paused`; broadcasts `session_paused` |
| `resume_session(p_session_id)` | session host | `paused → active` on the same question; broadcasts `session_resumed` |
| `end_session(p_session_id, p_as_cancelled)` | session host | Ends an active/paused/waiting session as `completed` or `cancelled`; preserves all responses; broadcasts |
| `submit_answer(p_session_id, p_participant_id, p_answer_text, p_identity_credential, p_session_question_id)` | authenticated joined participant | Critical atomic operation described above |
| `touch_participant(p_session_id, p_participant_id, p_identity_credential)` | authenticated joined participant | Updates informational `last_seen_at`; never used for authorization |
| `get_session_state(p_session_id)` | host or joined participant | Authoritative session, current question, history, counts; participant list only for the host |

Internal helpers (`error_result`, `generate_session_code`, `broadcast_session_event`, `handle_new_user`) are revoked from API roles. `get_public_session` is executable by `anon` and `authenticated`; every other RPC is executable by `authenticated` only. Table privileges are revoked from `anon` and `authenticated` first, then only the minimum safe privileges are granted.

### Session statuses

- `waiting` — lobby open, participants can join and see no question yet.
- `active` — current question accepts the first valid answer.
- `paused` — participants can still read the question, but submissions are rejected; host resumes to the same question.
- `completed` — all questions answered or host ended the session.
- `cancelled` — host cancelled the session before completion.

## Security model

**Hosts** are regular authenticated Supabase users (never anonymous). They own their questionnaires, questions, sessions, participants, responses, and audit events. RLS restricts all direct table reads/writes to their own rows. Session lifecycle mutations go through host-only RPCs that check `host_id = auth.uid()` under a row lock.

**Participants** use Supabase anonymous auth. They have **no direct table privileges** in `public`. Every operation goes through an RPC that checks `auth.uid()` and membership. A participant ID supplied by the frontend is never trusted as proof of identity: `submit_answer` and `touch_participant` require the participant row to be bound to the current `auth.uid()` and require a matching SHA-256 hash of the credential.

**Credentials** are 32 random bytes rendered as 64 hex characters. The raw credential is returned once by `join_session`, stored in the browser's local storage keyed by session, and never stored in the database, exposed through grants, logged in events, or included in Realtime payloads. Reconnecting the same browser/auth user rotates the credential so a copied old credential stops working. Answer text, names, session state, and state versions are the only data in Broadcast payloads.

**Names are not credentials.** Duplicate display names are rejected case-insensitively per session. Two devices with different anonymous auth users are two different participants, even if one types the other's name, and a participant can never submit as someone else.

**Defense in depth:**

- RLS on every application table, explicit column grants (not `select *`) on `participants` so `identity_token_hash` and `auth_user_id` are never readable through the API.
- RPC-only mutations for sessions, snapshots, participants, and responses.
- `UNIQUE (session_id, session_question_id)` prevents duplicate accepted answers even if application logic were bypassed.
- All functions set an empty `search_path`; all objects are schema-qualified.
- Realtime Authorization policies restrict `realtime.messages` select/insert to authorized session members and only for their session topic.
- Error messages are mapped to understandable text; raw database errors are not shown to users.
- `get_session_state` only returns the participant list to the host.

## Realtime and reconnection

Each session uses one private topic: `session:<session UUID>`.

Events emitted from database functions via `realtime.send`:

- `session_state_changed` — session started
- `participant_joined`
- `answer_submitted`
- `session_paused`
- `session_resumed`
- `session_completed`
- `session_cancelled`

The browser (`useRealtimeSession`) subscribes to Broadcast and Presence on the private topic only after the viewer is authorized and the session is loaded. Presence tracks who is online for informational indicators (host dashboard and lobby); it is never used to authorize submissions. Presence entries do not contain credentials.

**Reconciliation rules:**

1. Initial state always comes from `get_session_state`; Broadcast is never the source of truth.
2. Each Broadcast triggers at most one debounced (`120 ms`) re-fetch of authoritative state.
3. Payloads carry `state_version`; a hint older than the state already applied is ignored.
4. On every (re)subscribe, browser `online`, tab focus/visibility change, and manual retry, the client re-fetches state with a short throttle so missed events are recovered.
5. `useSession` applies responses only if they are not older than the newest applied `state_version`, preventing out-of-order responses from rolling state backwards.
6. Submissions are tied to the exact `session_question_id`; a timeout is reconciled by fetching state and checking whether this participant's answer was accepted before showing an error or retrying. Drafts stay in `sessionStorage` until the answer is accepted or the question is already answered.
7. Leaving a session unsubscribes and removes the channel, and duplicate subscriptions are prevented when effects re-run.

## CSV export

Available from the host live dashboard (when answers exist), the final host summary, and the results page. The file is named:

```text
session-<session-code>-results.csv
```

One row per answered question, with this header and column order:

```text
Session ID,Session Code,Session Title,Questionnaire Title,Question Number,Question Text,Accepted Answer,Participant Name,Participant ID,Submission Timestamp (ISO 8601)
```

- Values are RFC 4180 escaped (quotes doubled, fields quoted when needed).
- Line endings are CRLF; a UTF-8 BOM helps spreadsheet apps display names correctly.
- Timestamps are ISO 8601 strings from the database (`submitted_at`).
- Unanswered questions are not exported as rows; they appear in the on-screen summary and unanswered count.

## Seed data

`supabase/seed.sql` is **local development data only**. It creates:

- Demo host account: `host@example.com` / `demo-password-123` (email confirmed, display name “Demo Host”).
- Questionnaire “Sprint retro - quick round” with 4 questions.

Use it with `npx supabase db reset` or paste it into the SQL Editor of a disposable local project. Never run it on production — the credentials are public in this repository. The seed is not required for the app to function and is not loaded by the production build.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Configuration screen instead of the app | Create `.env` from `.env.example` and fill in both `VITE_*` variables, then restart `npm run dev`. |
| “Participant access is unavailable right now” when joining | Enable **Anonymous sign-ins** in Supabase Auth provider settings. |
| Password reset or confirmation link lands on the wrong page / errors | Add `/auth/callback` and `/auth/reset-password` for your origin to Auth Redirect URLs and set the Site URL. |
| Signup says check your inbox but no email arrives | Check Supabase Auth logs / SMTP configuration; for local testing you can disable email confirmation in Auth settings (not recommended for production). |
| Host pages redirect to login repeatedly | Confirm the user is a real email/password account, not an anonymous user; try signing in again. |
| Participant sees stale question | Reconnect indicator will reconcile automatically. Check Realtime is enabled and the third migration (Realtime Authorization policies) was applied. As a fallback, refreshing always fetches authoritative state. |
| `question_not_active` response when answering | Another question replaced it or the submission was for an old question; refresh picks up the current question. |
| CSV download blocked | Allow downloads for the site or try another browser; the results table remains available on screen. |
| `npm run test:db` cannot start PostgreSQL | The first run downloads embedded PostgreSQL binaries; allow network access. On Linux CI as root, embedded PostgreSQL may refuse to run as root — run tests as a non-root user. |

## Verification status

Automated checks performed locally in this repository:

- `npm run typecheck` — passes.
- `npm run lint` — passes.
- `npm run test:unit` — 13 files, 188 tests passing.
- `npm run test:db` — 14 database tests passing against embedded PostgreSQL 19 with Supabase-style auth/realtime stubs.
- `npm run build` — production build succeeds.

**Not performed in the build environment:** applying migrations to a live hosted Supabase project, live Auth/Realtime smoke testing, and deploying to Vercel. Those steps require your Supabase project credentials and Vercel/GitHub access; follow the setup and deployment sections above, then run the production checklist.
