-- ============================================================================
-- 02 · Business logic: PostgreSQL RPC functions
--
-- Every RPC:
--   * is SECURITY DEFINER with an empty search_path (all objects qualified),
--   * verifies authorization itself (never trusts a client supplied identity),
--   * returns a structured JSONB result: { ok: true, ... } or
--     { ok: false, error_code, message }.
--
-- All writes to sessions / session_questions / participants / responses are
-- only possible through these functions (table privileges are revoked in the
-- RLS migration).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Internal helpers
-- ----------------------------------------------------------------------------
create or replace function public.error_result(p_code text, p_message text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object('ok', false, 'error_code', p_code, 'message', p_message);
$$;

-- 6-character code from an unambiguous 32-character alphabet (no 0/O/1/I).
create or replace function public.generate_session_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea := extensions.gen_random_bytes(6);
  v_code text := '';
  i integer;
begin
  for i in 0..5 loop
    v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
  end loop;
  return v_code;
end;
$$;

-- Realtime Authorization helper: can the current auth user subscribe to the
-- private channel `session:<uuid>`? True for the session host and for any
-- participant registered in that session.
create or replace function public.can_access_realtime_topic(p_topic text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_session_id uuid;
begin
  if v_uid is null or p_topic is null then
    return false;
  end if;

  if p_topic !~ '^session:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    return false;
  end if;

  v_session_id := substring(p_topic from 9)::uuid;

  return exists (
    select 1
    from public.sessions s
    where s.id = v_session_id
      and (
        s.host_id = v_uid
        or exists (
          select 1
          from public.participants p
          where p.session_id = s.id
            and p.auth_user_id = v_uid
        )
      )
  );
end;
$$;

-- Broadcast an application event from the database to `session:<id>`.
-- Notification failures must never roll back the business transaction.
create or replace function public.broadcast_session_event(
  p_session_id uuid,
  p_event text,
  p_payload jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform realtime.send(
      payload => coalesce(p_payload, '{}'::jsonb)
        || jsonb_build_object('session_id', p_session_id, 'emitted_at', now()),
      event => p_event,
      topic => 'session:' || p_session_id::text,
      private => true
    );
  exception when others then
    raise warning 'broadcast_session_event failed for session %: %', p_session_id, sqlerrm;
  end;
end;
$$;

-- ----------------------------------------------------------------------------
-- New auth user -> profile (also runs for anonymous participant users; harmless)
-- ----------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  v_name := btrim(coalesce(
    nullif(new.raw_user_meta_data ->> 'display_name', ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'Host'
  ));

  insert into public.profiles (id, display_name)
  values (new.id, left(coalesce(nullif(v_name, ''), 'Host'), 80))
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Backfill profiles for accounts that existed before this migration.
insert into public.profiles (id, display_name)
select
  u.id,
  left(coalesce(
    nullif(u.raw_user_meta_data ->> 'display_name', ''),
    nullif(split_part(coalesce(u.email, ''), '@', 1), ''),
    'Host'
  ), 80)
from auth.users u
on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- save_questionnaire
-- Creates (p_questionnaire_id IS NULL) or replaces a questionnaire together
-- with its ordered questions in one transaction. Only the owner can write.
-- ----------------------------------------------------------------------------
create or replace function public.save_questionnaire(
  p_questionnaire_id uuid,
  p_title text,
  p_description text,
  p_questions jsonb
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_title text := btrim(coalesce(p_title, ''));
  v_description text := nullif(btrim(coalesce(p_description, '')), '');
  v_total integer;
  v_index integer := 0;
  v_item jsonb;
  v_text text;
  v_helper text;
begin
  if v_uid is null then
    return public.error_result('not_authenticated', 'You need to sign in to save a questionnaire.');
  end if;

  if char_length(v_title) < 1 or char_length(v_title) > 150 then
    return public.error_result('invalid_title', 'A title is required and must be 150 characters or fewer.');
  end if;

  if v_description is not null and char_length(v_description) > 1000 then
    return public.error_result('invalid_description', 'The description must be 1,000 characters or fewer.');
  end if;

  if p_questions is null or jsonb_typeof(p_questions) <> 'array' then
    return public.error_result('questions_required', 'Add at least one question before saving.');
  end if;

  v_total := jsonb_array_length(p_questions);

  if v_total < 1 then
    return public.error_result('questions_required', 'Add at least one question before saving.');
  end if;

  if v_total > 200 then
    return public.error_result('too_many_questions', 'A questionnaire can contain at most 200 questions.');
  end if;

  -- Validate everything before touching the database.
  for v_item in select value from jsonb_array_elements(p_questions) loop
    v_index := v_index + 1;

    if jsonb_typeof(v_item) <> 'object' then
      return public.error_result('invalid_question', format('Question %s is not valid.', v_index));
    end if;

    v_text := btrim(coalesce(v_item ->> 'question_text', ''));
    v_helper := nullif(btrim(coalesce(v_item ->> 'helper_text', '')), '');

    if char_length(v_text) < 1 then
      return public.error_result('question_text_required', format('Question %s needs question text.', v_index));
    end if;

    if char_length(v_text) > 500 then
      return public.error_result('question_text_too_long', format('Question %s must be 500 characters or fewer.', v_index));
    end if;

    if v_helper is not null and char_length(v_helper) > 300 then
      return public.error_result('helper_text_too_long', format('The helper text for question %s must be 300 characters or fewer.', v_index));
    end if;
  end loop;

  if p_questionnaire_id is null then
    insert into public.questionnaires (host_id, title, description)
    values (v_uid, v_title, v_description)
    returning id into v_id;
  else
    select q.id
      into v_id
      from public.questionnaires q
     where q.id = p_questionnaire_id
       and q.host_id = v_uid
       for update;

    if v_id is null then
      return public.error_result('questionnaire_not_found', 'Questionnaire not found.');
    end if;

    update public.questionnaires
       set title = v_title,
           description = v_description
     where id = v_id;

    -- Existing sessions keep their own immutable snapshots.
    delete from public.questions where questionnaire_id = v_id;
  end if;

  v_index := 0;
  for v_item in select value from jsonb_array_elements(p_questions) loop
    v_index := v_index + 1;
    insert into public.questions (questionnaire_id, question_text, helper_text, display_order)
    values (
      v_id,
      btrim(v_item ->> 'question_text'),
      nullif(btrim(coalesce(v_item ->> 'helper_text', '')), ''),
      v_index
    );
  end loop;

  return jsonb_build_object('ok', true, 'questionnaire_id', v_id);
end;
$$;

-- ----------------------------------------------------------------------------
-- duplicate_questionnaire
-- ----------------------------------------------------------------------------
create or replace function public.duplicate_questionnaire(p_questionnaire_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_original public.questionnaires%rowtype;
  v_new_id uuid;
begin
  if v_uid is null then
    return public.error_result('not_authenticated', 'You need to sign in to duplicate a questionnaire.');
  end if;

  select * into v_original
    from public.questionnaires
   where id = p_questionnaire_id
     and host_id = v_uid;

  if not found then
    return public.error_result('questionnaire_not_found', 'Questionnaire not found.');
  end if;

  insert into public.questionnaires (host_id, title, description)
  values (v_uid, left(v_original.title, 142) || ' (copy)', v_original.description)
  returning id into v_new_id;

  insert into public.questions (questionnaire_id, question_text, helper_text, display_order)
  select v_new_id, q.question_text, q.helper_text, q.display_order
    from public.questions q
   where q.questionnaire_id = v_original.id
   order by q.display_order;

  return jsonb_build_object('ok', true, 'questionnaire_id', v_new_id);
end;
$$;

-- ----------------------------------------------------------------------------
-- create_live_session
-- Snapshots the questionnaire questions and creates a `waiting` session.
-- ----------------------------------------------------------------------------
create or replace function public.create_live_session(p_questionnaire_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_questionnaire public.questionnaires%rowtype;
  v_session public.sessions%rowtype;
  v_code text;
  v_attempt integer;
  v_total integer;
begin
  if v_uid is null then
    return public.error_result('not_authenticated', 'You need to sign in to start a session.');
  end if;

  if p_questionnaire_id is null then
    return public.error_result('questionnaire_not_found', 'Questionnaire not found.');
  end if;

  select * into v_questionnaire
    from public.questionnaires
   where id = p_questionnaire_id
     and host_id = v_uid
     for update;

  if not found then
    return public.error_result('questionnaire_not_found', 'Questionnaire not found.');
  end if;

  select count(*)::integer into v_total
    from public.questions
   where questionnaire_id = v_questionnaire.id;

  if v_total < 1 then
    return public.error_result('questions_required', 'Add at least one question before starting a session.');
  end if;

  if v_total > 200 then
    return public.error_result('too_many_questions', 'A session can contain at most 200 questions.');
  end if;

  for v_attempt in 1..25 loop
    v_code := public.generate_session_code();
    begin
      insert into public.sessions (
        questionnaire_id,
        host_id,
        session_code,
        title,
        questionnaire_title,
        status,
        current_question_order,
        total_questions
      )
      values (
        v_questionnaire.id,
        v_uid,
        v_code,
        v_questionnaire.title,
        v_questionnaire.title,
        'waiting',
        1,
        v_total
      )
      returning * into v_session;
      exit;
    exception when unique_violation then
      if v_attempt = 25 then
        return public.error_result('session_code_generation_failed', 'Could not generate a unique session code. Please try again.');
      end if;
    end;
  end loop;

  insert into public.session_questions (
    session_id,
    original_question_id,
    question_text,
    helper_text,
    display_order
  )
  select
    v_session.id,
    q.id,
    q.question_text,
    q.helper_text,
    row_number() over (order by q.display_order, q.id)::integer
  from public.questions q
  where q.questionnaire_id = v_questionnaire.id
  order by q.display_order, q.id;

  insert into public.session_events (session_id, event_type, event_payload)
  values (
    v_session.id,
    'session_created',
    jsonb_build_object('questionnaire_id', v_questionnaire.id, 'total_questions', v_total)
  );

  return jsonb_build_object(
    'ok', true,
    'session', jsonb_build_object(
      'id', v_session.id,
      'questionnaire_id', v_session.questionnaire_id,
      'session_code', v_session.session_code,
      'title', v_session.title,
      'questionnaire_title', v_session.questionnaire_title,
      'status', v_session.status,
      'current_question_order', v_session.current_question_order,
      'total_questions', v_session.total_questions,
      'state_version', v_session.state_version,
      'created_at', v_session.created_at
    )
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- start_session (waiting -> active)
-- ----------------------------------------------------------------------------
create or replace function public.start_session(p_session_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_session public.sessions%rowtype;
begin
  if v_uid is null then
    return public.error_result('not_authenticated', 'You need to sign in to start a session.');
  end if;

  select * into v_session from public.sessions where id = p_session_id for update;

  if not found then
    return public.error_result('session_not_found', 'Session not found.');
  end if;

  if v_session.host_id <> v_uid then
    return public.error_result('forbidden', 'Only the host can start this session.');
  end if;

  if v_session.status = 'active' then
    return jsonb_build_object('ok', true, 'status', v_session.status, 'state_version', v_session.state_version);
  end if;

  if v_session.status <> 'waiting' then
    return public.error_result('invalid_state', 'This session can no longer be started.');
  end if;

  update public.sessions
     set status = 'active',
         started_at = coalesce(started_at, now()),
         state_version = state_version + 1
   where id = p_session_id
   returning * into v_session;

  insert into public.session_events (session_id, event_type, event_payload)
  values (p_session_id, 'session_started', jsonb_build_object('state_version', v_session.state_version));

  perform public.broadcast_session_event(
    p_session_id,
    'session_state_changed',
    jsonb_build_object(
      'type', 'session_started',
      'status', 'active',
      'state_version', v_session.state_version,
      'current_question_order', v_session.current_question_order
    )
  );

  return jsonb_build_object('ok', true, 'status', v_session.status, 'state_version', v_session.state_version);
end;
$$;

-- ----------------------------------------------------------------------------
-- pause_session (active -> paused)
-- ----------------------------------------------------------------------------
create or replace function public.pause_session(p_session_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_session public.sessions%rowtype;
begin
  if v_uid is null then
    return public.error_result('not_authenticated', 'You need to sign in to manage this session.');
  end if;

  select * into v_session from public.sessions where id = p_session_id for update;

  if not found then
    return public.error_result('session_not_found', 'Session not found.');
  end if;

  if v_session.host_id <> v_uid then
    return public.error_result('forbidden', 'Only the host can pause this session.');
  end if;

  if v_session.status = 'paused' then
    return jsonb_build_object('ok', true, 'status', v_session.status, 'state_version', v_session.state_version);
  end if;

  if v_session.status <> 'active' then
    return public.error_result('invalid_state', 'Only an active session can be paused.');
  end if;

  update public.sessions
     set status = 'paused',
         state_version = state_version + 1
   where id = p_session_id
   returning * into v_session;

  insert into public.session_events (session_id, event_type, event_payload)
  values (p_session_id, 'session_paused', jsonb_build_object('state_version', v_session.state_version));

  perform public.broadcast_session_event(
    p_session_id,
    'session_paused',
    jsonb_build_object('type', 'session_paused', 'status', 'paused', 'state_version', v_session.state_version)
  );

  return jsonb_build_object('ok', true, 'status', v_session.status, 'state_version', v_session.state_version);
end;
$$;

-- ----------------------------------------------------------------------------
-- resume_session (paused -> active, same question)
-- ----------------------------------------------------------------------------
create or replace function public.resume_session(p_session_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_session public.sessions%rowtype;
begin
  if v_uid is null then
    return public.error_result('not_authenticated', 'You need to sign in to manage this session.');
  end if;

  select * into v_session from public.sessions where id = p_session_id for update;

  if not found then
    return public.error_result('session_not_found', 'Session not found.');
  end if;

  if v_session.host_id <> v_uid then
    return public.error_result('forbidden', 'Only the host can resume this session.');
  end if;

  if v_session.status = 'active' then
    return jsonb_build_object('ok', true, 'status', v_session.status, 'state_version', v_session.state_version);
  end if;

  if v_session.status <> 'paused' then
    return public.error_result('invalid_state', 'Only a paused session can be resumed.');
  end if;

  update public.sessions
     set status = 'active',
         state_version = state_version + 1
   where id = p_session_id
   returning * into v_session;

  insert into public.session_events (session_id, event_type, event_payload)
  values (p_session_id, 'session_resumed', jsonb_build_object('state_version', v_session.state_version));

  perform public.broadcast_session_event(
    p_session_id,
    'session_resumed',
    jsonb_build_object('type', 'session_resumed', 'status', 'active', 'state_version', v_session.state_version)
  );

  return jsonb_build_object('ok', true, 'status', v_session.status, 'state_version', v_session.state_version);
end;
$$;

-- ----------------------------------------------------------------------------
-- end_session
-- Ends an active / paused / waiting session. p_as_cancelled = true marks a
-- waiting session as cancelled instead of completed. Existing responses are
-- always preserved and further submissions are rejected.
-- ----------------------------------------------------------------------------
create or replace function public.end_session(
  p_session_id uuid,
  p_as_cancelled boolean default false
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_session public.sessions%rowtype;
  v_target text := case when coalesce(p_as_cancelled, false) then 'cancelled' else 'completed' end;
  v_event text := case when coalesce(p_as_cancelled, false) then 'session_cancelled' else 'session_completed' end;
begin
  if v_uid is null then
    return public.error_result('not_authenticated', 'You need to sign in to manage this session.');
  end if;

  select * into v_session from public.sessions where id = p_session_id for update;

  if not found then
    return public.error_result('session_not_found', 'Session not found.');
  end if;

  if v_session.host_id <> v_uid then
    return public.error_result('forbidden', 'Only the host can end this session.');
  end if;

  -- Ending an already terminal session is idempotent.
  if v_session.status in ('completed', 'cancelled') then
    return jsonb_build_object('ok', true, 'status', v_session.status, 'state_version', v_session.state_version);
  end if;

  update public.sessions
     set status = v_target,
         completed_at = now(),
         state_version = state_version + 1
   where id = p_session_id
   returning * into v_session;

  insert into public.session_events (session_id, event_type, event_payload)
  values (
    p_session_id,
    v_event,
    jsonb_build_object(
      'state_version', v_session.state_version,
      'current_question_order', v_session.current_question_order,
      'ended_by_host', true
    )
  );

  perform public.broadcast_session_event(
    p_session_id,
    v_event,
    jsonb_build_object(
      'type', v_event,
      'status', v_target,
      'state_version', v_session.state_version,
      'current_question_order', v_session.current_question_order
    )
  );

  return jsonb_build_object('ok', true, 'status', v_session.status, 'state_version', v_session.state_version);
end;
$$;

-- ----------------------------------------------------------------------------
-- get_public_session
-- Minimal public metadata for the join screen. Callable without signing in.
-- ----------------------------------------------------------------------------
create or replace function public.get_public_session(p_session_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_code text := upper(btrim(coalesce(p_session_code, '')));
  v_session public.sessions%rowtype;
  v_count integer;
begin
  if v_code !~ '^[A-Z0-9]{6}$' then
    return public.error_result('session_not_found', 'No session was found for that code. Check the code and try again.');
  end if;

  select * into v_session from public.sessions where session_code = v_code;

  if not found then
    return public.error_result('session_not_found', 'No session was found for that code. Check the code and try again.');
  end if;

  select count(*)::integer into v_count
    from public.participants
   where session_id = v_session.id;

  return jsonb_build_object(
    'ok', true,
    'session', jsonb_build_object(
      'title', v_session.title,
      'status', v_session.status,
      'joinable', v_session.status in ('waiting', 'active', 'paused'),
      'participant_count', v_count
    )
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- join_session
-- Registers an anonymous-auth user as a participant of the session. A browser
-- that already registered (same auth user) is reconnected to the same
-- participant record instead of creating a duplicate; its credential is
-- rotated and returned once.
-- ----------------------------------------------------------------------------
create or replace function public.join_session(
  p_session_code text,
  p_display_name text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(btrim(coalesce(p_session_code, '')));
  v_name text;
  v_session public.sessions%rowtype;
  v_participant public.participants%rowtype;
  v_token text;
  v_token_hash text;
  v_reconnected boolean := false;
begin
  if v_uid is null then
    return public.error_result('not_authenticated', 'Your secure participant session could not be created. Please try again.');
  end if;

  if v_code !~ '^[A-Z0-9]{6}$' then
    return public.error_result('session_not_found', 'No session was found for that code. Check the code and try again.');
  end if;

  select * into v_session
    from public.sessions
   where session_code = v_code
   for update;

  if not found then
    return public.error_result('session_not_found', 'No session was found for that code. Check the code and try again.');
  end if;

  if v_session.status = 'completed' then
    return public.error_result('session_completed', 'This session has already ended.');
  end if;

  if v_session.status = 'cancelled' then
    return public.error_result('session_cancelled', 'This session was cancelled by the host.');
  end if;

  if v_session.status not in ('waiting', 'active', 'paused') then
    return public.error_result('session_closed', 'This session is not accepting participants.');
  end if;

  v_name := btrim(
    regexp_replace(
      regexp_replace(coalesce(p_display_name, ''), '[[:cntrl:]]', '', 'g'),
      '\s+', ' ', 'g'
    )
  );

  if char_length(v_name) < 1 then
    return public.error_result('display_name_required', 'Please enter your name.');
  end if;

  if char_length(v_name) > 40 then
    return public.error_result('display_name_too_long', 'Your name must be 40 characters or fewer.');
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  v_token_hash := encode(extensions.digest(v_token, 'sha256'), 'hex');

  -- Same browser / auth user reconnecting: reuse the participant record.
  select * into v_participant
    from public.participants
   where session_id = v_session.id
     and auth_user_id = v_uid;

  if found then
    v_reconnected := true;
    update public.participants
       set identity_token_hash = v_token_hash,
           last_seen_at = now()
     where id = v_participant.id
     returning * into v_participant;
  else
    if exists (
      select 1
      from public.participants p
      where p.session_id = v_session.id
        and lower(p.display_name) = lower(v_name)
    ) then
      return public.error_result('display_name_taken', 'That name is already in use in this session. Please choose another.');
    end if;

    begin
      insert into public.participants (session_id, auth_user_id, display_name, identity_token_hash)
      values (v_session.id, v_uid, v_name, v_token_hash)
      returning * into v_participant;
    exception when unique_violation then
      return public.error_result('display_name_taken', 'That name is already in use in this session. Please choose another.');
    end;

    update public.sessions
       set state_version = state_version + 1
     where id = v_session.id
     returning * into v_session;

    insert into public.session_events (session_id, event_type, event_payload)
    values (
      v_session.id,
      'participant_joined',
      jsonb_build_object('participant_id', v_participant.id, 'display_name', v_participant.display_name)
    );

    perform public.broadcast_session_event(
      v_session.id,
      'participant_joined',
      jsonb_build_object(
        'type', 'participant_joined',
        'state_version', v_session.state_version,
        'participant_id', v_participant.id,
        'display_name', v_participant.display_name
      )
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'reconnected', v_reconnected,
    'identity_credential', v_token,
    'participant', jsonb_build_object(
      'id', v_participant.id,
      'session_id', v_participant.session_id,
      'display_name', v_participant.display_name,
      'joined_at', v_participant.joined_at
    ),
    'session', jsonb_build_object(
      'id', v_session.id,
      'session_code', v_session.session_code,
      'title', v_session.title,
      'status', v_session.status,
      'total_questions', v_session.total_questions,
      'current_question_order', v_session.current_question_order,
      'state_version', v_session.state_version
    )
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- submit_answer
-- THE critical operation. Runs as a single transaction.
--
--   1. Locks the session row (SELECT ... FOR UPDATE) -> serializes every
--      submission and host control action for this session.
--   2. Verifies the participant's auth user, session membership and secret
--      credential hash.
--   3. Verifies the question the participant is answering is the active one
--      and that it has no accepted response yet.
--   4. Inserts the single accepted response (also protected by UNIQUE
--      (session_id, session_question_id)).
--   5. Advances the session exactly once / completes it after the last answer.
--   6. Broadcasts the state change.
--
-- p_session_question_id is required so an answer typed for question N can
-- never be applied to question N+1 after losing a race.
-- ----------------------------------------------------------------------------
create or replace function public.submit_answer(
  p_session_id uuid,
  p_participant_id uuid,
  p_answer_text text,
  p_identity_credential text,
  p_session_question_id uuid
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_session public.sessions%rowtype;
  v_participant public.participants%rowtype;
  v_question public.session_questions%rowtype;
  v_response public.responses%rowtype;
  v_answer text := btrim(coalesce(p_answer_text, ''));
  v_expected_hash text;
  v_next_order integer;
  v_new_status text;
  v_completed_at timestamptz;
  v_next_question jsonb;
  v_payload jsonb;
begin
  if v_uid is null then
    return public.error_result('not_authenticated', 'You need to join the session before answering.');
  end if;

  if p_session_id is null or p_participant_id is null or p_session_question_id is null then
    return public.error_result('invalid_request', 'The submission is missing required information.');
  end if;

  if char_length(v_answer) < 1 then
    return public.error_result('empty_answer', 'Please enter an answer before submitting.');
  end if;

  if char_length(v_answer) > 5000 then
    return public.error_result('answer_too_long', 'Answers must be 5,000 characters or fewer.');
  end if;

  if p_identity_credential is null or p_identity_credential !~ '^[0-9a-f]{64}$' then
    return public.error_result('invalid_credential', 'Your session credential is invalid. Please rejoin the session.');
  end if;

  -- Serialize every submission / host action for this session.
  select * into v_session
    from public.sessions
   where id = p_session_id
   for update;

  if not found then
    return public.error_result('session_not_found', 'This session no longer exists.');
  end if;

  select * into v_participant
    from public.participants
   where id = p_participant_id
     and session_id = p_session_id;

  if not found then
    return public.error_result('invalid_participant', 'Your participant identity is not valid for this session.');
  end if;

  v_expected_hash := encode(extensions.digest(p_identity_credential, 'sha256'), 'hex');

  if v_participant.auth_user_id is distinct from v_uid
     or v_participant.identity_token_hash is distinct from v_expected_hash
  then
    return public.error_result('invalid_credential', 'Your session credential is invalid or has been replaced. Please rejoin the session.');
  end if;

  select * into v_question
    from public.session_questions
   where id = p_session_question_id
     and session_id = p_session_id;

  if not found then
    return public.error_result('invalid_question', 'That question does not belong to this session.');
  end if;

  -- Has this exact question already been answered? (First submission wins.)
  select * into v_response
    from public.responses
   where session_id = p_session_id
     and session_question_id = p_session_question_id;

  if found then
    return jsonb_build_object(
      'ok', false,
      'error_code', 'question_already_answered',
      'message', format('This question has already been answered by %s.', v_response.participant_name),
      'answered_by', v_response.participant_name,
      'answer_text', v_response.answer_text,
      'answered_question_order', v_question.display_order,
      'session_status', v_session.status,
      'state_version', v_session.state_version
    );
  end if;

  if v_session.status = 'waiting' then
    return public.error_result('session_not_started', 'The host has not started this session yet.');
  elsif v_session.status = 'paused' then
    return jsonb_build_object(
      'ok', false,
      'error_code', 'session_paused',
      'message', 'The host has paused this session. Wait for it to resume.',
      'session_status', v_session.status,
      'state_version', v_session.state_version
    );
  elsif v_session.status = 'completed' then
    return jsonb_build_object(
      'ok', false,
      'error_code', 'session_completed',
      'message', 'This session has ended.',
      'session_status', v_session.status,
      'state_version', v_session.state_version
    );
  elsif v_session.status = 'cancelled' then
    return jsonb_build_object(
      'ok', false,
      'error_code', 'session_cancelled',
      'message', 'This session was cancelled by the host.',
      'session_status', v_session.status,
      'state_version', v_session.state_version
    );
  end if;

  if v_question.display_order <> v_session.current_question_order then
    return jsonb_build_object(
      'ok', false,
      'error_code', 'question_not_active',
      'message', 'This question is no longer active. The session has moved on.',
      'session_status', v_session.status,
      'state_version', v_session.state_version
    );
  end if;

  begin
    insert into public.responses (
      session_id,
      session_question_id,
      participant_id,
      participant_name,
      answer_text,
      submitted_at
    )
    values (
      p_session_id,
      p_session_question_id,
      p_participant_id,
      v_participant.display_name,
      v_answer,
      now()
    )
    returning * into v_response;
  exception when unique_violation then
    -- Defensive fallback; the session row lock should make this unreachable.
    select * into v_response
      from public.responses
     where session_id = p_session_id
       and session_question_id = p_session_question_id;

    return jsonb_build_object(
      'ok', false,
      'error_code', 'question_already_answered',
      'message', format('This question has already been answered by %s.', coalesce(v_response.participant_name, 'another participant')),
      'answered_by', v_response.participant_name,
      'answer_text', v_response.answer_text,
      'answered_question_order', v_question.display_order,
      'session_status', v_session.status,
      'state_version', v_session.state_version
    );
  end;

  -- Advance exactly one question, or complete the session after the last one.
  if v_session.current_question_order + 1 > v_session.total_questions then
    v_new_status := 'completed';
    v_completed_at := now();
    v_next_order := v_session.total_questions + 1;
  else
    v_new_status := 'active';
    v_completed_at := null;
    v_next_order := v_session.current_question_order + 1;
  end if;

  update public.sessions
     set current_question_order = v_next_order,
         status = v_new_status,
         completed_at = v_completed_at,
         state_version = state_version + 1
   where id = p_session_id
   returning * into v_session;

  update public.participants
     set last_seen_at = now()
   where id = p_participant_id;

  insert into public.session_events (session_id, event_type, event_payload)
  values (
    p_session_id,
    'answer_accepted',
    jsonb_build_object(
      'response_id', v_response.id,
      'session_question_id', p_session_question_id,
      'question_order', v_question.display_order,
      'participant_id', p_participant_id,
      'participant_name', v_participant.display_name,
      'submitted_at', v_response.submitted_at,
      'next_question_order', case when v_new_status = 'completed' then null else v_next_order end,
      'session_status', v_new_status,
      'state_version', v_session.state_version
    )
  );

  if v_new_status = 'completed' then
    insert into public.session_events (session_id, event_type, event_payload)
    values (
      p_session_id,
      'session_completed',
      jsonb_build_object('state_version', v_session.state_version, 'answered_all_questions', true)
    );
  end if;

  select jsonb_build_object(
    'id', sq.id,
    'display_order', sq.display_order,
    'question_text', sq.question_text,
    'helper_text', sq.helper_text
  )
    into v_next_question
    from public.session_questions sq
   where sq.session_id = p_session_id
     and sq.display_order = v_next_order;

  v_payload := jsonb_build_object(
    'type', 'answer_submitted',
    'state_version', v_session.state_version,
    'question_order', v_question.display_order,
    'session_question_id', p_session_question_id,
    'response_id', v_response.id,
    'participant_id', p_participant_id,
    'participant_name', v_participant.display_name,
    'next_question_order', case when v_new_status = 'completed' then null else v_next_order end,
    'status', v_new_status
  );

  perform public.broadcast_session_event(p_session_id, 'answer_submitted', v_payload);

  if v_new_status = 'completed' then
    perform public.broadcast_session_event(p_session_id, 'session_completed', v_payload);
  end if;

  return jsonb_build_object(
    'ok', true,
    'response_id', v_response.id,
    'accepted_answer', v_response.answer_text,
    'submitted_by', v_participant.display_name,
    'participant_id', p_participant_id,
    'answered_question_order', v_question.display_order,
    'answered_question_id', p_session_question_id,
    'current_question_order', v_session.current_question_order,
    'next_question_order', case when v_new_status = 'completed' then null else v_next_order end,
    'next_question', v_next_question,
    'session_status', v_session.status,
    'state_version', v_session.state_version,
    'submitted_at', v_response.submitted_at,
    'completed_at', v_session.completed_at
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- touch_participant (updates informational last_seen_at; not used for auth)
-- ----------------------------------------------------------------------------
create or replace function public.touch_participant(
  p_session_id uuid,
  p_participant_id uuid,
  p_identity_credential text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_participant public.participants%rowtype;
  v_seen timestamptz;
begin
  if v_uid is null then
    return public.error_result('not_authenticated', 'Not signed in.');
  end if;

  select * into v_participant
    from public.participants
   where id = p_participant_id
     and session_id = p_session_id
     and auth_user_id = v_uid;

  if not found
     or p_identity_credential is null
     or p_identity_credential !~ '^[0-9a-f]{64}$'
     or v_participant.identity_token_hash is distinct from encode(extensions.digest(p_identity_credential, 'sha256'), 'hex')
  then
    return public.error_result('invalid_credential', 'Your session credential is invalid.');
  end if;

  update public.participants
     set last_seen_at = now()
   where id = p_participant_id
   returning last_seen_at into v_seen;

  return jsonb_build_object('ok', true, 'last_seen_at', v_seen);
end;
$$;

-- ----------------------------------------------------------------------------
-- get_session_state
-- Authoritative snapshot for the host and for participants of the session.
-- Hosts additionally receive the participant list. Credentials / hashes are
-- never returned.
-- ----------------------------------------------------------------------------
create or replace function public.get_session_state(p_session_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_session public.sessions%rowtype;
  v_is_host boolean := false;
  v_is_participant boolean := false;
  v_current_question jsonb := null;
  v_history jsonb := '[]'::jsonb;
  v_participants jsonb := null;
  v_participant_count integer := 0;
  v_answered_count integer := 0;
begin
  if v_uid is null then
    return public.error_result('not_authenticated', 'You need to be signed in to view this session.');
  end if;

  select * into v_session from public.sessions where id = p_session_id;

  if not found then
    return public.error_result('session_not_found', 'Session not found.');
  end if;

  v_is_host := (v_session.host_id = v_uid);

  if not v_is_host then
    select exists (
      select 1
      from public.participants p
      where p.session_id = p_session_id
        and p.auth_user_id = v_uid
    ) into v_is_participant;

    if not v_is_participant then
      return public.error_result('forbidden', 'You do not have access to this session.');
    end if;
  end if;

  -- Current question (only while it is the active / paused / waiting question).
  if v_session.current_question_order between 1 and v_session.total_questions then
    select jsonb_build_object(
      'id', sq.id,
      'display_order', sq.display_order,
      'question_number', sq.display_order,
      'question_text', sq.question_text,
      'helper_text', sq.helper_text,
      'total_questions', v_session.total_questions
    )
      into v_current_question
      from public.session_questions sq
     where sq.session_id = p_session_id
       and sq.display_order = v_session.current_question_order;
  end if;

  -- Full read-only history of accepted answers.
  select coalesce(jsonb_agg(x.item order by x.ord), '[]'::jsonb)
    into v_history
    from (
      select
        sq.display_order as ord,
        jsonb_build_object(
          'id', r.id,
          'session_question_id', r.session_question_id,
          'question_order', sq.display_order,
          'question_text', sq.question_text,
          'helper_text', sq.helper_text,
          'answer_text', r.answer_text,
          'participant_id', r.participant_id,
          'participant_name', r.participant_name,
          'submitted_at', r.submitted_at
        ) as item
      from public.responses r
      join public.session_questions sq on sq.id = r.session_question_id
      where r.session_id = p_session_id
    ) x;

  v_answered_count := jsonb_array_length(v_history);

  select count(*)::integer into v_participant_count
    from public.participants p
   where p.session_id = p_session_id;

  -- Participant list is only returned to the host; safe columns only.
  if v_is_host then
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', p.id,
             'display_name', p.display_name,
             'joined_at', p.joined_at,
             'last_seen_at', p.last_seen_at
           ) order by p.joined_at asc, p.id asc), '[]'::jsonb)
      into v_participants
      from public.participants p
     where p.session_id = p_session_id;
  end if;

  return jsonb_build_object(
    'ok', true,
    'session', jsonb_build_object(
      'id', v_session.id,
      'questionnaire_id', v_session.questionnaire_id,
      'session_code', v_session.session_code,
      'title', v_session.title,
      'questionnaire_title', v_session.questionnaire_title,
      'status', v_session.status,
      'current_question_order', v_session.current_question_order,
      'total_questions', v_session.total_questions,
      'state_version', v_session.state_version,
      'started_at', v_session.started_at,
      'completed_at', v_session.completed_at,
      'created_at', v_session.created_at,
      'updated_at', v_session.updated_at,
      'is_host', v_is_host,
      'participant_count', v_participant_count,
      'answered_count', v_answered_count
    ),
    'current_question', v_current_question,
    'history', v_history,
    'participants', v_participants,
    'server_time', now()
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- Function privileges
-- ----------------------------------------------------------------------------
revoke all on function public.error_result(text, text) from public, anon, authenticated;
revoke all on function public.generate_session_code() from public, anon, authenticated;
revoke all on function public.broadcast_session_event(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;

revoke all on function public.can_access_realtime_topic(text) from public;
grant execute on function public.can_access_realtime_topic(text) to authenticated;

revoke all on function public.save_questionnaire(uuid, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.duplicate_questionnaire(uuid) from public, anon, authenticated;
revoke all on function public.create_live_session(uuid) from public, anon, authenticated;
revoke all on function public.start_session(uuid) from public, anon, authenticated;
revoke all on function public.pause_session(uuid) from public, anon, authenticated;
revoke all on function public.resume_session(uuid) from public, anon, authenticated;
revoke all on function public.end_session(uuid, boolean) from public, anon, authenticated;
revoke all on function public.join_session(text, text) from public, anon, authenticated;
revoke all on function public.submit_answer(uuid, uuid, text, text, uuid) from public, anon, authenticated;
revoke all on function public.touch_participant(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.get_session_state(uuid) from public, anon, authenticated;
revoke all on function public.get_public_session(text) from public, anon, authenticated;

grant execute on function public.save_questionnaire(uuid, text, text, jsonb) to authenticated;
grant execute on function public.duplicate_questionnaire(uuid) to authenticated;
grant execute on function public.create_live_session(uuid) to authenticated;
grant execute on function public.start_session(uuid) to authenticated;
grant execute on function public.pause_session(uuid) to authenticated;
grant execute on function public.resume_session(uuid) to authenticated;
grant execute on function public.end_session(uuid, boolean) to authenticated;
grant execute on function public.join_session(text, text) to authenticated;
grant execute on function public.submit_answer(uuid, uuid, text, text, uuid) to authenticated;
grant execute on function public.touch_participant(uuid, uuid, text) to authenticated;
grant execute on function public.get_session_state(uuid) to authenticated;
grant execute on function public.get_public_session(text) to anon, authenticated;
