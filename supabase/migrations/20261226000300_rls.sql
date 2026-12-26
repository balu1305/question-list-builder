-- ============================================================================
-- 03 · Row Level Security, table privileges, and Realtime authorization
--
-- Security model
--   * Hosts are authenticated Supabase users and can read/write only their own
--     questionnaires / questions through the API. Sessions, snapshots,
--     participants, responses and events are read-only to their host; all
--     mutations go through the SECURITY DEFINER RPC functions.
--   * Participants sign in anonymously (Supabase anonymous auth) and have NO
--     direct table privileges in `public`. They can only call the RPCs, which
--     verify membership and credentials on the server.
--   * Participant credentials are never readable: the hash column is not
--     granted and no RPC returns it.
--   * Realtime private channels (`session:<id>`) are authorized through RLS
--     policies on `realtime.messages`: members can receive broadcast/presence
--     messages and may publish their own presence. Clients cannot broadcast.
-- ============================================================================

alter table public.profiles enable row level security;
alter table public.questionnaires enable row level security;
alter table public.questions enable row level security;
alter table public.sessions enable row level security;
alter table public.session_questions enable row level security;
alter table public.participants enable row level security;
alter table public.responses enable row level security;
alter table public.session_events enable row level security;

-- ----------------------------------------------------------------------------
-- Table privileges: start from zero, then grant the minimum required.
-- ----------------------------------------------------------------------------
revoke all on table
  public.profiles,
  public.questionnaires,
  public.questions,
  public.sessions,
  public.session_questions,
  public.participants,
  public.responses,
  public.session_events
from public, anon, authenticated;

revoke all on all sequences in schema public from public, anon, authenticated;

grant usage on schema public to anon, authenticated;

-- Hosts manage their own profile (name only).
grant select on table public.profiles to authenticated;
grant update (display_name) on table public.profiles to authenticated;

-- Hosts manage their own questionnaires and questions (owner enforced by RLS).
grant select, insert, update, delete on table public.questionnaires to authenticated;
grant select, insert, update, delete on table public.questions to authenticated;

-- Hosts can read their own sessions & snapshots; writes are RPC-only.
grant select on table public.sessions to authenticated;
grant select on table public.session_questions to authenticated;

-- Safe participant / response / event columns only. Credential hash is never
-- granted to API roles.
grant select (id, session_id, display_name, joined_at, last_seen_at)
  on table public.participants to authenticated;

grant select (id, session_id, session_question_id, participant_id, participant_name, answer_text, submitted_at)
  on table public.responses to authenticated;

grant select (id, session_id, event_type, event_payload, created_at)
  on table public.session_events to authenticated;

-- ----------------------------------------------------------------------------
-- profiles
-- ----------------------------------------------------------------------------
create policy "profiles_select_own"
  on public.profiles
  for select
  to authenticated
  using (id = (select auth.uid()));

create policy "profiles_update_own"
  on public.profiles
  for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- ----------------------------------------------------------------------------
-- questionnaires
-- ----------------------------------------------------------------------------
create policy "questionnaires_select_own"
  on public.questionnaires
  for select
  to authenticated
  using (host_id = (select auth.uid()));

create policy "questionnaires_insert_own"
  on public.questionnaires
  for insert
  to authenticated
  with check (host_id = (select auth.uid()));

create policy "questionnaires_update_own"
  on public.questionnaires
  for update
  to authenticated
  using (host_id = (select auth.uid()))
  with check (host_id = (select auth.uid()));

create policy "questionnaires_delete_own"
  on public.questionnaires
  for delete
  to authenticated
  using (host_id = (select auth.uid()));

-- ----------------------------------------------------------------------------
-- questions (ownership via parent questionnaire)
-- ----------------------------------------------------------------------------
create policy "questions_select_own"
  on public.questions
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.questionnaires q
      where q.id = questions.questionnaire_id
        and q.host_id = (select auth.uid())
    )
  );

create policy "questions_insert_own"
  on public.questions
  for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.questionnaires q
      where q.id = questions.questionnaire_id
        and q.host_id = (select auth.uid())
    )
  );

create policy "questions_update_own"
  on public.questions
  for update
  to authenticated
  using (
    exists (
      select 1
      from public.questionnaires q
      where q.id = questions.questionnaire_id
        and q.host_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1
      from public.questionnaires q
      where q.id = questions.questionnaire_id
        and q.host_id = (select auth.uid())
    )
  );

create policy "questions_delete_own"
  on public.questions
  for delete
  to authenticated
  using (
    exists (
      select 1
      from public.questionnaires q
      where q.id = questions.questionnaire_id
        and q.host_id = (select auth.uid())
    )
  );

-- ----------------------------------------------------------------------------
-- sessions (host read-only; mutations via RPC)
-- ----------------------------------------------------------------------------
create policy "sessions_select_own_host"
  on public.sessions
  for select
  to authenticated
  using (host_id = (select auth.uid()));

-- ----------------------------------------------------------------------------
-- session_questions (host read-only; snapshots are immutable from the API)
-- ----------------------------------------------------------------------------
create policy "session_questions_select_own_host"
  on public.session_questions
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.sessions s
      where s.id = session_questions.session_id
        and s.host_id = (select auth.uid())
    )
  );

-- ----------------------------------------------------------------------------
-- participants (host read-only, safe columns)
-- ----------------------------------------------------------------------------
create policy "participants_select_own_host"
  on public.participants
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.sessions s
      where s.id = participants.session_id
        and s.host_id = (select auth.uid())
    )
  );

-- ----------------------------------------------------------------------------
-- responses (host read-only; accepted answers can never be edited/deleted)
-- ----------------------------------------------------------------------------
create policy "responses_select_own_host"
  on public.responses
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.sessions s
      where s.id = responses.session_id
        and s.host_id = (select auth.uid())
    )
  );

-- ----------------------------------------------------------------------------
-- session_events (host read-only audit trail)
-- ----------------------------------------------------------------------------
create policy "session_events_select_own_host"
  on public.session_events
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.sessions s
      where s.id = session_events.session_id
        and s.host_id = (select auth.uid())
    )
  );

-- ----------------------------------------------------------------------------
-- Realtime Authorization (private channels)
--
-- NOTE: `realtime.messages` already has RLS enabled by Supabase and is owned
-- by Supabase. Do NOT run ALTER TABLE on it in a migration; only manage
-- policies here. Both Broadcast and Presence events are gated by these rules.
-- ----------------------------------------------------------------------------
drop policy if exists "session_members_can_receive_session_events" on realtime.messages;
create policy "session_members_can_receive_session_events"
  on realtime.messages
  for select
  to authenticated
  using (
    realtime.messages.extension in ('broadcast', 'presence')
    and realtime.messages.topic = realtime.topic()
    and public.can_access_realtime_topic(realtime.topic())
  );

drop policy if exists "session_members_can_track_presence" on realtime.messages;
create policy "session_members_can_track_presence"
  on realtime.messages
  for insert
  to authenticated
  with check (
    realtime.messages.extension = 'presence'
    and realtime.messages.topic = realtime.topic()
    and public.can_access_realtime_topic(realtime.topic())
  );
