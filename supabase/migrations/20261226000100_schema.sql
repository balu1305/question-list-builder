-- ============================================================================
-- 01 · Core schema
-- Live Collaborative Questionnaire Platform
--
-- Design notes
--  * All primary keys are UUIDs generated in the database.
--  * A session owns immutable snapshots of its questions (session_questions),
--    so editing a questionnaire never affects a running or historical session.
--  * `sessions.state_version` is a monotonically increasing version that is
--    bumped on every meaningful state change. Realtime broadcasts carry this
--    version so clients can ignore duplicate / out-of-order notifications.
--  * `sessions.current_question_order` points at the current (unanswered)
--    question. When every question is answered it becomes total_questions + 1
--    and the status becomes `completed`.
-- ============================================================================

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- ----------------------------------------------------------------------------
-- Shared updated_at trigger
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- profiles (host profile, 1:1 with auth.users)
-- ----------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default 'Host'
    check (char_length(btrim(display_name)) between 1 and 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- questionnaires
-- ----------------------------------------------------------------------------
create table public.questionnaires (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references public.profiles (id) on delete cascade,
  title text not null
    check (char_length(btrim(title)) between 1 and 150),
  description text
    check (description is null or char_length(description) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index questionnaires_host_id_idx on public.questionnaires (host_id);
create index questionnaires_host_updated_idx on public.questionnaires (host_id, updated_at desc);

-- ----------------------------------------------------------------------------
-- questions
-- ----------------------------------------------------------------------------
create table public.questions (
  id uuid primary key default gen_random_uuid(),
  questionnaire_id uuid not null references public.questionnaires (id) on delete cascade,
  question_text text not null
    check (char_length(btrim(question_text)) between 1 and 500),
  helper_text text
    check (helper_text is null or char_length(helper_text) <= 300),
  display_order integer not null check (display_order >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Deferred so a host can re-order questions inside a single transaction.
  constraint questions_questionnaire_order_unique
    unique (questionnaire_id, display_order) deferrable initially deferred
);

create index questions_questionnaire_order_idx
  on public.questions (questionnaire_id, display_order);

-- ----------------------------------------------------------------------------
-- sessions
-- ----------------------------------------------------------------------------
create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  -- Questionnaire can be deleted later; session keeps its own snapshot + titles.
  questionnaire_id uuid references public.questionnaires (id) on delete set null,
  host_id uuid not null references public.profiles (id) on delete cascade,
  session_code text not null unique
    check (session_code ~ '^[A-Z2-9]{6}$'),
  title text not null
    check (char_length(btrim(title)) between 1 and 150),
  questionnaire_title text not null,
  status text not null default 'waiting'
    check (status in ('waiting', 'active', 'paused', 'completed', 'cancelled')),
  current_question_order integer not null default 1
    check (current_question_order >= 1),
  total_questions integer not null
    check (total_questions >= 1),
  state_version bigint not null default 1
    check (state_version >= 1),
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index sessions_host_id_idx on public.sessions (host_id);
create index sessions_host_created_idx on public.sessions (host_id, created_at desc);
create index sessions_questionnaire_id_idx on public.sessions (questionnaire_id);
create index sessions_status_idx on public.sessions (status);

-- ----------------------------------------------------------------------------
-- session_questions (immutable snapshots taken when a session is created)
-- ----------------------------------------------------------------------------
create table public.session_questions (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions (id) on delete cascade,
  original_question_id uuid references public.questions (id) on delete set null,
  question_text text not null
    check (char_length(btrim(question_text)) between 1 and 500),
  helper_text text,
  display_order integer not null check (display_order >= 1),
  created_at timestamptz not null default now(),
  constraint session_questions_session_order_unique unique (session_id, display_order)
);

create index session_questions_session_id_idx
  on public.session_questions (session_id, display_order);

-- ----------------------------------------------------------------------------
-- participants (anonymous session-scoped identities)
-- ----------------------------------------------------------------------------
create table public.participants (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions (id) on delete cascade,
  -- Supabase anonymous auth user bound to this participant (never sent to clients
  -- by our RPCs; used to prevent impersonation and duplicate registrations).
  auth_user_id uuid references auth.users (id) on delete set null,
  display_name text not null
    check (char_length(btrim(display_name)) between 1 and 40),
  -- SHA-256 hex of the participant identity credential. The raw credential is
  -- only returned once by join_session and is never stored in the database.
  identity_token_hash text not null
    check (identity_token_hash ~ '^[0-9a-f]{64}$'),
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index participants_session_id_idx on public.participants (session_id);
create unique index participants_session_auth_user_unique
  on public.participants (session_id, auth_user_id)
  where auth_user_id is not null;
create unique index participants_session_display_name_unique
  on public.participants (session_id, lower(display_name));

-- ----------------------------------------------------------------------------
-- responses (accepted answers; one per question per session enforced by UNIQUE)
-- ----------------------------------------------------------------------------
create table public.responses (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions (id) on delete cascade,
  session_question_id uuid not null references public.session_questions (id) on delete cascade,
  participant_id uuid not null references public.participants (id) on delete restrict,
  participant_name text not null,
  answer_text text not null
    check (char_length(btrim(answer_text)) between 1 and 5000),
  submitted_at timestamptz not null default now(),
  constraint responses_session_question_unique unique (session_id, session_question_id)
);

create index responses_session_id_idx on public.responses (session_id, submitted_at);
create index responses_participant_id_idx on public.responses (participant_id);

-- ----------------------------------------------------------------------------
-- session_events (optional audit trail, never contains credentials)
-- ----------------------------------------------------------------------------
create table public.session_events (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions (id) on delete cascade,
  event_type text not null,
  event_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index session_events_session_created_idx
  on public.session_events (session_id, created_at desc);

-- ----------------------------------------------------------------------------
-- updated_at triggers
-- ----------------------------------------------------------------------------
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create trigger questionnaires_set_updated_at
  before update on public.questionnaires
  for each row execute function public.set_updated_at();

create trigger questions_set_updated_at
  before update on public.questions
  for each row execute function public.set_updated_at();

create trigger sessions_set_updated_at
  before update on public.sessions
  for each row execute function public.set_updated_at();
