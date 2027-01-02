# LineCheck — Assembly Line Checkpoint Inspection

LineCheck is a real-time assembly-line quality inspection app built on React, Vite, TypeScript, Tailwind CSS, and Supabase. Each vehicle is identified by its VIN / vehicle number and automatically gets its own inspection sheet with **54 predefined checkpoints**. Multiple team members can work on different vehicles — or different checkpoints of the same vehicle — at the same time, with updates synced live, full update history, conflict protection, and Excel/PDF reports.

Built with React 19, Vite, TypeScript, Tailwind CSS v4, React Router, Lucide icons, and Supabase (PostgreSQL, Auth, Realtime Broadcast, RPC functions, and Row Level Security). Deployable as a static Vite app on Vercel with Supabase as the entire backend.

---

## Contents

- [Features](#features)
- [Routes](#routes)
- [How concurrent updates work](#how-concurrent-updates-work)
- [Project structure](#project-structure)
- [Local setup](#local-setup)
- [Applying the inspection migration to an existing deployment](#applying-the-inspection-migration-to-an-existing-deployment)
- [Authentication and roles](#authentication-and-roles)
- [Realtime setup](#realtime-setup)
- [Reports and exports](#reports-and-exports)
- [Backup and recovery](#backup-and-recovery)
- [Testing](#testing)
- [Deployment](#deployment)
- [Troubleshooting](#troubleshooting)

---

## Features

**Vehicle management**

- Enter one or many VINs / vehicle numbers in a single dialog (newline, comma, or semicolon separated).
- Every new VIN gets a separate inspection sheet containing all 54 active checkpoints.
- Entering an existing VIN opens and reuses the saved record — VIN uniqueness is enforced in PostgreSQL, so duplicates are impossible.
- Optional model, production line, and notes per vehicle.
- Archive and restore vehicles. Archived vehicles remain available under the Archived/All dashboard tabs with their full history and reports.
- Permanently delete any vehicle inspection (active or archived) from its sheet after an explicit confirmation. Deleting removes the sheet, all checkpoint values, and its history, and is restricted to admins, inspectors, and verified guest participants on that shared link.
- Share any inspection with one small **Share** button that copies its `/inspections/:id` link. The button appears on every dashboard card and in the sheet header (including immediately after creating a vehicle), and opens the passwordless Name-only participant view.

**Checkpoint inspection**

- Four selectable outcomes per checkpoint: **OK (green)**, **Not OK (red)**, **Minor Issue (yellow)**, **NA (grey)**.
- **Not Checked** is the initial-only state and is not offered as a selectable outcome.
- Remarks are required for Not OK and Minor Issue, and optional for OK and NA.
- Optional measurement value per checkpoint (e.g. `12.5 mm`).
- Checkpoints are scored one at a time; selecting a status replaces the previous one.
- Auto-save with a short debounce, per-row save/error feedback, and immediate save on status selection and blur.
- Each checkpoint shows who last updated it and when, plus a per-checkpoint history modal.

**Dashboard and history**

- Common vehicle dashboard with active vehicles, completed/pending progress, and critical concerns (Not OK + Minor Issue) highlighted.
- Search and filter by VIN/model/production line, checkpoint code/title, remarks/measurement, checkpoint status, user name, and created date; switch between Active, Archived, and All scopes.
- Live activity feed on the dashboard and a searchable full Activity page showing who updated which VIN and checkpoint, including previous and new values.
- Per-checkpoint history retains previous status, remarks, measurements, actor, and timestamp.

**Multi-user collaboration**

- Individual email/password accounts with roles and server-side authorization.
- Optimistic concurrency control per checkpoint. Stale saves return a visible conflict with both the latest saved value and the local edit; the user must explicitly choose **Keep latest** or **Overwrite with mine**.
- Realtime Broadcast hints trigger an authoritative re-fetch, so missed or duplicate events cannot corrupt state.

**Administration**

- Admin checkpoint management: add, edit, reorder, activate, and deactivate checkpoint definitions.
  - Active checkpoints are added automatically to existing and future inspection sheets.
  - Deactivated checkpoints remain on historical sheets; new vehicles only get active checkpoints.
- Admin team role management: promote/demote between Admin, Inspector, and Viewer, with protection against demoting the last administrator.
- Account settings for display name, edit/read team access management, and sign-out.

**Reports**

- Individual VIN report as Excel (inspection + full history sheets) or PDF (inspection table + history section).
- Consolidated multi-vehicle Excel workbook with Summary, Checkpoints, and Issues sheets.
- Consolidated multi-vehicle PDF with a summary table and a detail page per vehicle.
- Reports include status colours, remarks, measurements, progress, last-updated user, and timestamps.

**Responsive UI**

- Desktop, tablet, and mobile layouts for dashboard, inspection sheet, filters, admin pages, and exports.

---

## Routes

| Route | Access | Purpose |
| --- | --- | --- |
| `/` | Public | Landing page; signed-in users get a dashboard link |
| `/auth/login` | Public | Email/password sign in |
| `/auth/register` | Public | Create a team account |
| `/auth/forgot-password` | Public | Request a password reset email |
| `/auth/reset-password` | Public | Set a new password from the recovery link |
| `/auth/callback` | Public | Handle email-confirmation callback links |
| `/dashboard` | Signed-in app users | Vehicle dashboard, filters, live activity, add vehicles |
| `/inspections/:id` | Signed-in app users | 54-checkpoint inspection sheet, history, conflict resolution, exports |
| `/reports` | Signed-in app users | Individual and consolidated Excel/PDF exports |
| `/activity` | Signed-in app users | Live, searchable activity log |
| `/checkpoints` | Admin | Checkpoint definitions management (non-admins see an access message) |
| `/team` | Admin | Team role management (non-admins see an access message) |
| `/settings` | Signed-in app users | Display name, edit/read access, sign out |
| `*` | Public | Not-found page |

The legacy Pulseboard pages/components from the previous questionnaire deployment remain in the repository and their tests continue to pass, but the route table now serves the inspection application. The old database tables and RPCs are preserved untouched by the additive migration.

---

## How concurrent updates work

1. **Authoritative storage** — all inspections, items, checkpoint definitions, and history live in PostgreSQL. The browser never writes directly to inspection tables; every mutation goes through `SECURITY DEFINER` RPC functions with an empty `search_path`.
2. **Per-checkpoint versioning** — every `inspection_items` row has a `version` column starting at `1`. `update_inspection_item` requires the version the client last saw.
3. **Row locking** — the update locks the item row with `SELECT ... FOR UPDATE`. If another transaction changed it first, the caller receives `version_conflict` with the latest item, and no write occurs.
4. **Explicit conflict resolution** — the UI opens a modal showing the latest saved value and the unsaved local value. “Keep latest” discards the local edit; “Overwrite with mine” retries against the latest version and records the overwrite in history. Neither path silently overwrites or discards data.
5. **Concurrent different checkpoints** — updates to different checkpoint rows of the same vehicle proceed independently; each increments `inspections.state_version` and writes its own history row.
6. **History** — every real change writes an immutable `inspection_activity` row containing the old and new status/remarks/measurement JSON, actor, checkpoint snapshot, and timestamp. Saving identical values is a no-op and does not spam history.
7. **Realtime as a hint** — successful writes broadcast on private topics `inspections:all` and `inspection:<uuid>`. Clients treat broadcasts only as a signal to re-fetch authoritative state via `get_inspection_state`, and also reconcile on reconnect/online events.

---

## Project structure

```text
src/
  app/
    AppRoutes.tsx              Inspection route table + preserved auth routes
    providers/                 AuthProvider with app role, admin/edit capabilities
  components/
    inspection/                Status selector/badge, activity feed, create vehicle,
                               connection pill, inspection shell
    layout/                    PublicLayout (landing), ProtectedRoute, AuthLayout
    common/                    Shared buttons, inputs, modals, cards, toasts
    ...                        Legacy Pulseboard components preserved
  hooks/
    useRealtimeInspections.ts  Private realtime subscription for inspection topics
    ...
  lib/
    inspection-utils.ts        VIN parsing/validation, status validation/counts
    rpc.ts, errors.ts, constants.ts, utils.ts, supabase.ts
  pages/
    inspection/                Landing, dashboard, inspection detail, reports, activity,
                               admin checkpoints, admin team
    ...                        Legacy Pulseboard pages preserved; Settings updated
  services/
    inspection.service.ts      Typed RPC wrappers
    inspection-export.service.ts  Excel/PDF exports (xlsx, jspdf, jspdf-autotable)
    auth.service.ts, ...       Existing auth services
  types/
    inspection.ts              Inspection/checkpoint/activity/report types
    database.ts                ProfileRow with app role
supabase/
  migrations/
    20261226000100_schema.sql       Original legacy schema (unchanged)
    20261226000200_functions.sql    Original legacy RPCs (unchanged)
    20261226000300_rls.sql          Original legacy RLS + Realtime (unchanged)
    20261228000100_inspection.sql       Additive inspection migration
    20261229000100_guest_participants.sql
                                       Passwordless Name-only guest participants
    20261230000100_delete_inspection.sql
                                       Permanent authenticated + guest inspection delete
  seed.sql                          Legacy local-only demo seed
tests/
  db/
    database.test.ts           Legacy database/RLS/concurrency tests
    inspection.test.ts         Inspection seed, RPC, conflict, role, report, Realtime tests
    harness.ts                 Embedded PostgreSQL + Supabase auth/realtime stubs
  unit/
    inspection.test.ts         Inspection utils, validation, filenames, Excel/PDF exports
    ...                        Existing unit/page tests preserved
```

---

## Local setup

### Prerequisites

- Node.js 20+ (Node 22 recommended) and npm.
- A Supabase project (hosted or local via Supabase CLI + Docker).
- Nothing else for tests: the DB suite boots its own embedded PostgreSQL.

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

```bash
cp .env.example .env
```

Fill in `VITE_SUPABASE_URL` and your **anon/public** key from **Project Settings → API**:

```env
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-supabase-anon-key
```

Never put the service-role key, database password, or other secrets in `VITE_*` variables.

### 3. Apply migrations

For a fresh project apply all migrations in filename order (see below). For the existing deployed Pulseboard project, apply the additive inspection migrations in filename order (`20261228000100_inspection.sql`, `20261229000100_guest_participants.sql`, `20261230000100_delete_inspection.sql`) on top of the three legacy files.

### 4. Run the app

```bash
npm run dev
```

Open the printed URL (normally `http://localhost:5173`).

---

## Applying the inspection migration to an existing deployment

The existing deployed backend uses the three legacy migrations (`20261226000100_schema.sql`, `20261226000200_functions.sql`, `20261226000300_rls.sql`). Do **not** edit or re-run those deployed files. Apply the additive inspection migrations (`20261228000100_inspection.sql`, `20261229000100_guest_participants.sql`, `20261230000100_delete_inspection.sql`):

**Option A — Supabase CLI (recommended)**

```bash
npx supabase login
npx supabase link --project-ref <your-project-ref>
npx supabase db push
```

`db push` applies the unapplied inspection migrations (all earlier versions are already recorded as applied).

**Option A.1 - Direct Postgres (if CLI is unavailable)**

Apply each unapplied file in `supabase/migrations/` in filename order using your Postgres connection string. The guest migration adds `inspection_participants` and the guest RPCs; the delete migration adds `delete_inspection` and `guest_delete_inspection` along with their grants.

**Option B — Dashboard SQL Editor**

Open **SQL Editor**, paste the full contents of `supabase/migrations/20261228000100_inspection.sql`, and run it once.

What the migration does:

- Adds `profiles.role` with constraint `admin | inspector | viewer | guest`.
- Backfills existing **real email accounts** (the current deployed Pulseboard hosts) as `admin`.
- Backfills legacy anonymous / email-null profiles as `guest` (no access to inspection data).
- Replaces `handle_new_user()` so future real sign-ups become `inspector`, unless there is no admin yet (fresh project first real account becomes `admin`); anonymous sign-ups become `guest`.
- Creates `inspection_checkpoints`, `inspections`, `inspection_items`, `inspection_activity` and seeds the 54 checkpoints.
- Creates inspection RPCs (`list_inspections`, `create_or_get_inspection`, `get_inspection_state`, `update_inspection_item`, `update_inspection_details`, `set_inspection_archived`, `get_recent_activity`, `list_checkpoints`, `admin_save_checkpoint`, `admin_delete_checkpoint`, `admin_list_users`, `admin_set_user_role`, `get_report_data`).
- Extends `can_access_realtime_topic()` to authorize `inspections:all` and `inspection:<uuid>` for app users while preserving legacy `session:<uuid>` authorization exactly as before.
- Leaves all existing questionnaire/session tables, data, functions, policies, and grants intact.

The migration is conflict-safe (`if not exists`, `create or replace`, `on conflict do nothing`) for fresh test databases. Apply it once to production.

---

## Authentication and roles

Configure **Authentication → Sign In / Providers → Email** as enabled. Email confirmation and password recovery use:

- `/auth/callback`
- `/auth/reset-password`

Add those URLs (plus the Site URL) in **Authentication → URL Configuration** for every origin you use.

Roles are stored on `public.profiles` and checked server-side in every inspection RPC and RLS policy:

| Role | Access |
| --- | --- |
| `admin` | Everything an inspector can do, plus checkpoint administration, team role management, and archive/restore |
| `inspector` | Create vehicles and inspections, update checkpoint statuses, remarks, measurements and vehicle details, archive/restore, share links, permanently delete inspections, export reports |
| `viewer` | Read-only access to dashboards, inspection sheets, activity, history, and exports |
| `guest` | No inspection access (legacy anonymous accounts are assigned this role) |

- Existing deployed hosts are admins after the migration.
- New email sign-ups become inspectors once an admin exists; the first real account on a fresh install becomes admin.
- Admins cannot demote the last remaining admin (`last_admin` error).
- Legacy anonymous sign-ins are no longer needed for this app; if Anonymous sign-ins remains enabled in Supabase, such accounts get `guest` and cannot access inspection data.

---

## Realtime setup

No Postgres Changes publication is needed. The app uses private Supabase Realtime Broadcast:

- Database triggers/functions send events with `realtime.send(..., private => true)` on `inspections:all` and `inspection:<uuid>`.
- `can_access_realtime_topic(text)` authorizes these topics for users whose profile role is `admin`, `inspector`, or `viewer`, while preserving legacy `session:<uuid>` authorization.
- No client can broadcast; clients only subscribe to receive hints and re-fetch authoritative data via RPC.
- The `useRealtimeInspections` hook subscribes with the current access token, re-authenticates on `online`, and shows connection status in the UI.

Realtime is enabled by default on hosted Supabase projects. If disabled at the organization/project level, re-enable it in the dashboard; pages still work via manual refresh and reconnect reconciliation, but live updates will lag until reconnect.

---

## Reports and exports

Report generation runs in the browser using `xlsx`, `jspdf`, and `jspdf-autotable`:

- **Individual Excel** (`inspection-<VIN>-<date>.xlsx`): Inspection sheet + History sheet with old/new values.
- **Individual PDF** (`inspection-<VIN>-<date>.pdf`): Colour-coded checkpoint table plus history section.
- **Consolidated Excel** (`consolidated-inspections-<date>.xlsx`): Summary, Checkpoints, and Issues sheets for selected/filtered vehicles.
- **Consolidated PDF** (`consolidated-inspections-<date>.pdf`): Summary table plus one checkpoint detail page per vehicle.

Exports are available from the inspection sheet, the Reports page, and via `get_report_data` for selected vehicles.

---

## Backup and recovery

- **Hosted backups:** Supabase provides automatic database backups according to your project plan. Enable **Point-in-Time Recovery (PITR)** for production if your plan supports it. Configure and verify backups in **Project Settings → Database → Backups**.
- **Manual backup:** For an additional off-platform copy, run `pg_dump` against the project's direct database connection on a schedule and store it securely.
- **Recovery mechanism:** Inspection data is additive, and permanent deletion cascades through the database:
  - Vehicles can be archived/restored for temporary removal, or permanently deleted from the sheet with confirmation. `delete_inspection` / `guest_delete_inspection` permanently remove the inspection, its checkpoint rows, and its activity history via `ON DELETE CASCADE`.
  - Checkpoints are deactivated rather than deleted; existing sheet rows and history remain.
  - `inspection_activity` is append-only from app RPCs and retains old/new values, actor, checkpoint snapshots, and timestamps until the inspection is deleted. If a checkpoint value is changed accidentally by an authorized user, the previous value can be recovered from its History modal or the Activity log and re-entered.
  - Deletion broadcasts a `vehicle_deleted` Realtime hint so open dashboards and sheets reconcile immediately; recovery of a permanently deleted vehicle requires a database backup/PITR restore.
  - Legacy questionnaire/session tables are untouched by the inspection migration.
- **Recovery drill:** Periodically restore a backup/PITR snapshot to a disposable Supabase project, apply any missing migrations, and verify sign-in and inspection reads before relying on it.

---

## Testing

```bash
npm run typecheck     # tsc project check
npm run lint          # ESLint
npm run test:unit     # Vitest + Testing Library (jsdom)
npm run test:db       # Embedded PostgreSQL migration/RPC/RLS/Realtime tests
npm run build         # TypeScript + production Vite build
```

The DB harness boots a throwaway PostgreSQL cluster, installs Supabase-style `auth`/`realtime` stubs, applies all six migrations in filename order, and exercises:

- 54 seeded checkpoints and 54-item inspection sheet creation per VIN.
- Existing VIN reuse, validation, status/remarks/measurement rules, version conflicts, concurrent same-item and different-item updates, history and activity.
- Role permissions (admin/inspector/viewer/guest), last-admin protection, checkpoint add/edit/deactivate behavior, filters, archive/restore, permanent delete (authenticated role checks, guest token validation, cascading cleanup and leaving other inspections intact), report data, and Realtime topic authorization.
- All existing legacy database tests remain in place and passing.

Unit tests cover inspection helpers, VIN parsing, mandatory remarks validation, progress counts, export filenames, individual Excel/PDF generation, and consolidated Excel/PDF generation, alongside the preserved legacy unit/page tests.

---

## Deployment

The app builds to static assets in `dist/` and includes `vercel.json` with SPA rewrites.

1. Apply the additive inspection migrations (`20261228000100_inspection.sql`, `20261229000100_guest_participants.sql`, `20261230000100_delete_inspection.sql`) in filename order to the production Supabase project.
2. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in the Vercel project environment variables.
3. Deploy (`vercel --prod` or connect the Git repository).
4. In Supabase **Authentication → URL Configuration**, set the Site URL to the Vercel URL and add `/auth/callback` and `/auth/reset-password` for the production domain.
5. Sign in with an existing deployed host account (migrated as admin), or create the first account (becomes admin on a fresh project), then invite the team to register and adjust roles under **Team**.

If environment variables or the Supabase URL change, trigger a new Vercel deployment so Vite embeds the new values.

---

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Configuration screen instead of the app | Create `.env` from `.env.example`, fill both `VITE_*` values, restart `npm run dev`. |
| `inspection_*` RPC not found or 404 | Apply the additive inspection migrations (`20261228000100_inspection.sql`, `20261229000100_guest_participants.sql`, `20261230000100_delete_inspection.sql`) to the Supabase project and reload the API schema cache if needed. |
| Signed in but dashboard says forbidden | Check your `profiles.role`; legacy anonymous accounts are `guest`. An admin can promote real accounts under **Team**. |
| No admin access after migration | Existing real email profiles are backfilled as `admin`; promote a user via SQL Editor as a one-time recovery (`update public.profiles set role = 'admin' where id = '<user uuid>'`) or create a fresh account only if no admin exists. |
| Password reset or confirmation link lands on the wrong page | Add `/auth/callback` and `/auth/reset-password` for your origin in Auth Redirect URLs and set the Site URL. |
| Live updates not appearing | Confirm Realtime is enabled and the inspection migration was applied; the connection pill shows reconnect state, and manual refresh always reconciles from the database. |
| Conflict modal appears while editing | Another user changed that checkpoint first. Review both values and explicitly choose **Keep latest** or **Overwrite with mine**. |
| Export button does nothing | Allow downloads for the site; check the browser console for popup/download blocking. |
| `npm run test:db` cannot start PostgreSQL | The first run downloads embedded PostgreSQL binaries; allow network access. On Linux CI as root, embedded PostgreSQL may refuse to run as root — run tests as a non-root user. |
