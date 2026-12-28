-- ============================================================================
-- 05 · Guest Participants (Passwordless Name + Email Access for Shared Links)
--
-- Additive migration: leaves all existing migrations, tables, policies, and
-- authenticated RPCs intact. Allows unauthenticated participants opening a
-- shared inspection link (/inspections/:id) to enter only their Name + Email:
--   * Stores Name + Email in public.inspection_participants with a hashed
--     session token (mirroring the repo's legacy participant token pattern).
--   * Records Name everywhere as created_by_name / updated_by_name / actor_name
--     and stores Email alongside for traceability.
--   * Grants full inspector capabilities on inspections via SECURITY DEFINER
--     RPCs (admin-only checkpoint & team management stay login-protected).
--   * Broadcasts events on the existing private Realtime topics so signed-in
--     team members on the dashboard/activity/sheets update live.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1 · Guest participant records
-- ----------------------------------------------------------------------------
create table if not exists public.inspection_participants (
  id uuid primary key default gen_random_uuid(),
  display_name text not null
    check (char_length(btrim(display_name)) between 1 and 80),
  email text not null unique
    check (email = lower(email) and char_length(email) between 3 and 254),
  identity_token_hash text not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index if not exists inspection_participants_email_idx
  on public.inspection_participants (email);

alter table public.inspection_participants enable row level security;

revoke all on table public.inspection_participants from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2 · Additive columns on existing inspection tables
-- ----------------------------------------------------------------------------
alter table public.inspections
  alter column created_by drop not null;

alter table public.inspections
  add column if not exists created_by_email text
    check (created_by_email is null or char_length(created_by_email) <= 254);

alter table public.inspections
  add column if not exists created_by_participant_id uuid
    references public.inspection_participants (id) on delete set null;

alter table public.inspection_items
  add column if not exists updated_by_email text
    check (updated_by_email is null or char_length(updated_by_email) <= 254);

alter table public.inspection_items
  add column if not exists updated_by_participant_id uuid
    references public.inspection_participants (id) on delete set null;

alter table public.inspection_activity
  add column if not exists actor_email text
    check (actor_email is null or char_length(actor_email) <= 254);

alter table public.inspection_activity
  add column if not exists actor_participant_id uuid
    references public.inspection_participants (id) on delete set null;

-- ----------------------------------------------------------------------------
-- 3 · Internal helper: verify a guest participant credential
-- ----------------------------------------------------------------------------
create or replace function public.verify_inspection_participant(
  p_participant_id uuid,
  p_token text
)
returns public.inspection_participants
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_participant public.inspection_participants%rowtype;
  v_hash text;
begin
  if p_participant_id is null or p_token is null or char_length(btrim(p_token)) < 16 then
    return null;
  end if;

  select * into v_participant
  from public.inspection_participants
  where id = p_participant_id;

  if not found then
    return null;
  end if;

  v_hash := encode(extensions.digest(p_token, 'sha256'), 'hex');
  if v_participant.identity_token_hash <> v_hash then
    return null;
  end if;

  return v_participant;
end;
$$;

-- ----------------------------------------------------------------------------
-- 4 · Register / update guest participant (Name + Email only)
-- ----------------------------------------------------------------------------
create or replace function public.register_inspection_participant(
  p_name text,
  p_email text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_token text;
  v_token_hash text;
  v_participant public.inspection_participants%rowtype;
begin
  -- Strip control chars, collapse whitespace runs, and trim.
  v_name := btrim(regexp_replace(
    regexp_replace(coalesce(p_name, ''), E'[\\x00-\\x1F\\x7F]', '', 'g'),
    '\s+', ' ', 'g'
  ));

  if char_length(v_name) < 1 then
    return public.error_result('invalid_name', 'Please enter your name.');
  end if;
  if char_length(v_name) > 80 then
    return public.error_result('invalid_name', 'Your name must be 80 characters or fewer.');
  end if;
  if char_length(v_email) < 1 then
    return public.error_result('invalid_email', 'Please enter your email address.');
  end if;
  if char_length(v_email) > 254 or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    return public.error_result('invalid_email', 'Enter a valid email address.');
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  v_token_hash := encode(extensions.digest(v_token, 'sha256'), 'hex');

  insert into public.inspection_participants (display_name, email, identity_token_hash)
  values (v_name, v_email, v_token_hash)
  on conflict (email) do update
    set display_name = excluded.display_name,
        identity_token_hash = excluded.identity_token_hash,
        last_seen_at = now()
  returning * into v_participant;

  return jsonb_build_object(
    'ok', true,
    'token', v_token,
    'participant', jsonb_build_object(
      'id', v_participant.id,
      'display_name', v_participant.display_name,
      'email', v_participant.email,
      'created_at', v_participant.created_at,
      'last_seen_at', v_participant.last_seen_at
    )
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 5 · Public vehicle preview for the Name + Email gate on /inspections/:id
-- ----------------------------------------------------------------------------
create or replace function public.guest_get_inspection_preview(p_inspection_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_insp record;
begin
  if p_inspection_id is null then
    return public.error_result('inspection_not_found', 'Inspection not found.');
  end if;

  select id, vin, model, production_line, is_archived
    into v_insp
  from public.inspections
  where id = p_inspection_id;

  if not found then
    return public.error_result('inspection_not_found', 'Inspection not found.');
  end if;

  return jsonb_build_object(
    'ok', true,
    'inspection', jsonb_build_object(
      'id', v_insp.id,
      'vin', v_insp.vin,
      'model', v_insp.model,
      'production_line', v_insp.production_line,
      'is_archived', v_insp.is_archived
    )
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 6 · Guest inspection sheet read
-- ----------------------------------------------------------------------------
create or replace function public.guest_get_inspection_state(
  p_inspection_id uuid,
  p_participant_id uuid,
  p_token text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_participant public.inspection_participants;
  v_result jsonb;
begin
  v_participant := public.verify_inspection_participant(p_participant_id, p_token);
  if v_participant.id is null then
    return public.error_result('invalid_participant', 'Please enter your name and email to continue.');
  end if;
  if p_inspection_id is null then
    return public.error_result('inspection_not_found', 'Inspection not found.');
  end if;

  update public.inspection_participants
     set last_seen_at = now()
   where id = v_participant.id;

  select jsonb_build_object(
    'ok', true,
    'inspection', jsonb_build_object(
      'id', i.id,
      'vin', i.vin,
      'model', i.model,
      'production_line', i.production_line,
      'notes', i.notes,
      'is_archived', i.is_archived,
      'created_by', i.created_by,
      'created_by_name', i.created_by_name,
      'created_by_email', i.created_by_email,
      'state_version', i.state_version,
      'created_at', i.created_at,
      'updated_at', i.updated_at,
      'total_checkpoints', (select count(*)::int from public.inspection_items ii where ii.inspection_id = i.id),
      'checked_count', (select count(*)::int from public.inspection_items ii where ii.inspection_id = i.id and ii.status <> 'not_checked'),
      'ok_count', (select count(*)::int from public.inspection_items ii where ii.inspection_id = i.id and ii.status = 'ok'),
      'not_ok_count', (select count(*)::int from public.inspection_items ii where ii.inspection_id = i.id and ii.status = 'not_ok'),
      'minor_issue_count', (select count(*)::int from public.inspection_items ii where ii.inspection_id = i.id and ii.status = 'minor_issue'),
      'na_count', (select count(*)::int from public.inspection_items ii where ii.inspection_id = i.id and ii.status = 'na'),
      'not_checked_count', (select count(*)::int from public.inspection_items ii where ii.inspection_id = i.id and ii.status = 'not_checked')
    ),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', ii.id,
        'inspection_id', ii.inspection_id,
        'checkpoint_id', ii.checkpoint_id,
        'checkpoint_code', c.code,
        'checkpoint_title', c.title,
        'checkpoint_description', c.description,
        'display_order', c.display_order,
        'is_checkpoint_active', c.is_active,
        'status', ii.status,
        'remarks', ii.remarks,
        'measurement', ii.measurement,
        'version', ii.version,
        'updated_by', ii.updated_by,
        'updated_by_name', ii.updated_by_name,
        'updated_by_email', ii.updated_by_email,
        'updated_at', ii.updated_at,
        'created_at', ii.created_at
      ) order by c.display_order asc, c.id asc)
      from public.inspection_items ii
      join public.inspection_checkpoints c on c.id = ii.checkpoint_id
      where ii.inspection_id = i.id
    ), '[]'::jsonb),
    'activity', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id,
        'inspection_id', a.inspection_id,
        'item_id', a.item_id,
        'checkpoint_id', a.checkpoint_id,
        'checkpoint_code', a.checkpoint_code,
        'checkpoint_title', a.checkpoint_title,
        'action', a.action,
        'actor_id', a.actor_id,
        'actor_name', a.actor_name,
        'actor_email', a.actor_email,
        'old_value', a.old_value,
        'new_value', a.new_value,
        'created_at', a.created_at
      ) order by a.created_at desc, a.id desc)
      from public.inspection_activity a
      where a.inspection_id = i.id
    ), '[]'::jsonb),
    'server_time', now()
  )
  into v_result
  from public.inspections i
  where i.id = p_inspection_id;

  if v_result is null then
    return public.error_result('inspection_not_found', 'Inspection not found.');
  end if;
  return v_result;
end;
$$;

-- ----------------------------------------------------------------------------
-- 7 · Guest checkpoint update (optimistic concurrency + history + broadcast)
-- ----------------------------------------------------------------------------
create or replace function public.guest_update_inspection_item(
  p_inspection_id uuid,
  p_item_id uuid,
  p_status text,
  p_remarks text,
  p_measurement text,
  p_expected_version integer,
  p_participant_id uuid,
  p_token text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_participant public.inspection_participants;
  v_status text := lower(btrim(coalesce(p_status, '')));
  v_remarks text := nullif(btrim(coalesce(p_remarks, '')), '');
  v_measurement text := nullif(btrim(coalesce(p_measurement, '')), '');
  v_item public.inspection_items%rowtype;
  v_insp public.inspections%rowtype;
  v_code text;
  v_title text;
  v_old jsonb;
  v_new jsonb;
begin
  v_participant := public.verify_inspection_participant(p_participant_id, p_token);
  if v_participant.id is null then
    return public.error_result('invalid_participant', 'Please enter your name and email to save changes.');
  end if;
  if p_inspection_id is null or p_item_id is null then
    return public.error_result('invalid_request', 'Missing inspection or checkpoint information.');
  end if;
  if v_status not in ('ok', 'not_ok', 'minor_issue', 'na') then
    return public.error_result('invalid_status', 'Select OK, Not OK, Minor Issue or NA.');
  end if;
  if v_remarks is not null and char_length(v_remarks) > 1000 then
    return public.error_result('remarks_too_long', 'Remarks must be 1,000 characters or fewer.');
  end if;
  if v_measurement is not null and char_length(v_measurement) > 200 then
    return public.error_result('measurement_too_long', 'Measurement must be 200 characters or fewer.');
  end if;
  if v_status in ('not_ok', 'minor_issue') and v_remarks is null then
    return public.error_result('remarks_required', 'Remarks are required when marking a checkpoint Not OK or Minor Issue.');
  end if;
  if p_expected_version is null then
    return public.error_result('invalid_request', 'Missing expected checkpoint version.');
  end if;

  select * into v_item
  from public.inspection_items
  where id = p_item_id and inspection_id = p_inspection_id
  for update;

  if not found then
    return public.error_result('item_not_found', 'That checkpoint does not exist on this inspection.');
  end if;

  select * into v_insp
  from public.inspections
  where id = p_inspection_id
  for update;
  if v_insp.is_archived then
    return public.error_result('inspection_archived', 'Restore this archived inspection before editing checkpoints.');
  end if;

  select code, title into v_code, v_title
  from public.inspection_checkpoints where id = v_item.checkpoint_id;

  if v_item.version <> p_expected_version then
    return jsonb_build_object(
      'ok', false,
      'error_code', 'version_conflict',
      'message', format(
        'This checkpoint was updated by %s. Review the latest values before saving.',
        coalesce(v_item.updated_by_name, 'another user')
      ),
      'current_item', jsonb_build_object(
        'id', v_item.id,
        'inspection_id', v_item.inspection_id,
        'checkpoint_id', v_item.checkpoint_id,
        'checkpoint_code', v_code,
        'checkpoint_title', v_title,
        'status', v_item.status,
        'remarks', v_item.remarks,
        'measurement', v_item.measurement,
        'version', v_item.version,
        'updated_by', v_item.updated_by,
        'updated_by_name', v_item.updated_by_name,
        'updated_by_email', v_item.updated_by_email,
        'updated_at', v_item.updated_at
      )
    );
  end if;

  if v_item.status = v_status
     and coalesce(v_item.remarks, '') = coalesce(v_remarks, '')
     and coalesce(v_item.measurement, '') = coalesce(v_measurement, '') then
    return jsonb_build_object(
      'ok', true,
      'unchanged', true,
      'item', jsonb_build_object(
        'id', v_item.id,
        'inspection_id', v_item.inspection_id,
        'checkpoint_id', v_item.checkpoint_id,
        'checkpoint_code', v_code,
        'checkpoint_title', v_title,
        'status', v_item.status,
        'remarks', v_item.remarks,
        'measurement', v_item.measurement,
        'version', v_item.version,
        'updated_by', v_item.updated_by,
        'updated_by_name', v_item.updated_by_name,
        'updated_by_email', v_item.updated_by_email,
        'updated_at', v_item.updated_at
      )
    );
  end if;

  v_old := jsonb_build_object(
    'status', v_item.status,
    'remarks', v_item.remarks,
    'measurement', v_item.measurement,
    'version', v_item.version,
    'updated_by_name', v_item.updated_by_name,
    'updated_by_email', v_item.updated_by_email,
    'updated_at', v_item.updated_at
  );

  update public.inspection_items
     set status = v_status,
         remarks = v_remarks,
         measurement = v_measurement,
         version = version + 1,
         updated_by = null,
         updated_by_participant_id = v_participant.id,
         updated_by_name = v_participant.display_name,
         updated_by_email = v_participant.email,
         updated_at = now()
   where id = p_item_id
   returning * into v_item;

  update public.inspections
     set state_version = state_version + 1,
         updated_at = now()
   where id = p_inspection_id
   returning * into v_insp;

  update public.inspection_participants
     set last_seen_at = now()
   where id = v_participant.id;

  v_new := jsonb_build_object(
    'status', v_item.status,
    'remarks', v_item.remarks,
    'measurement', v_item.measurement,
    'version', v_item.version,
    'updated_by_name', v_item.updated_by_name,
    'updated_by_email', v_item.updated_by_email,
    'updated_at', v_item.updated_at
  );

  insert into public.inspection_activity (
    inspection_id, item_id, checkpoint_id, checkpoint_code, checkpoint_title,
    action, actor_id, actor_participant_id, actor_name, actor_email, old_value, new_value
  )
  values (
    p_inspection_id, v_item.id, v_item.checkpoint_id, v_code, v_title,
    'checkpoint_updated', null, v_participant.id, v_participant.display_name, v_participant.email,
    v_old, v_new
  );

  perform public.broadcast_inspection_event(
    p_inspection_id,
    'checkpoint_updated',
    jsonb_build_object(
      'type', 'checkpoint_updated',
      'inspection_id', p_inspection_id,
      'item_id', v_item.id,
      'checkpoint_id', v_item.checkpoint_id,
      'checkpoint_code', v_code,
      'checkpoint_title', v_title,
      'status', v_item.status,
      'version', v_item.version,
      'updated_by_name', v_item.updated_by_name,
      'updated_at', v_item.updated_at,
      'inspection_state_version', v_insp.state_version
    )
  );

  return jsonb_build_object(
    'ok', true,
    'item', jsonb_build_object(
      'id', v_item.id,
      'inspection_id', v_item.inspection_id,
      'checkpoint_id', v_item.checkpoint_id,
      'checkpoint_code', v_code,
      'checkpoint_title', v_title,
      'status', v_item.status,
      'remarks', v_item.remarks,
      'measurement', v_item.measurement,
      'version', v_item.version,
      'updated_by', v_item.updated_by,
      'updated_by_name', v_item.updated_by_name,
      'updated_by_email', v_item.updated_by_email,
      'updated_at', v_item.updated_at
    ),
    'inspection_state_version', v_insp.state_version
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 8 · Guest create_or_get_inspection
-- ----------------------------------------------------------------------------
create or replace function public.guest_create_or_get_inspection(
  p_vin text,
  p_model text,
  p_production_line text,
  p_notes text,
  p_participant_id uuid,
  p_token text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_participant public.inspection_participants;
  v_vin text := upper(btrim(coalesce(p_vin, '')));
  v_model text := nullif(btrim(coalesce(p_model, '')), '');
  v_line text := nullif(btrim(coalesce(p_production_line, '')), '');
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_insp public.inspections%rowtype;
  v_created boolean := false;
begin
  v_participant := public.verify_inspection_participant(p_participant_id, p_token);
  if v_participant.id is null then
    return public.error_result('invalid_participant', 'Please enter your name and email to add a vehicle.');
  end if;

  if v_vin !~ '^[A-Z0-9][A-Z0-9-]{2,31}$' then
    return public.error_result('invalid_vin', 'Enter a valid VIN or vehicle number (3–32 letters, numbers or hyphens).');
  end if;
  if v_model is not null and char_length(v_model) > 100 then
    return public.error_result('invalid_model', 'Model must be 100 characters or fewer.');
  end if;
  if v_line is not null and char_length(v_line) > 100 then
    return public.error_result('invalid_line', 'Production line must be 100 characters or fewer.');
  end if;
  if v_notes is not null and char_length(v_notes) > 2000 then
    return public.error_result('invalid_notes', 'Notes must be 2,000 characters or fewer.');
  end if;

  select * into v_insp from public.inspections where vin = v_vin for update;
  if not found then
    begin
      insert into public.inspections (
        vin, model, production_line, notes,
        created_by, created_by_participant_id, created_by_name, created_by_email
      )
      values (
        v_vin, v_model, v_line, v_notes,
        null, v_participant.id, v_participant.display_name, v_participant.email
      )
      returning * into v_insp;
      v_created := true;
    exception when unique_violation then
      select * into v_insp from public.inspections where vin = v_vin for update;
    end;
  end if;

  insert into public.inspection_items (inspection_id, checkpoint_id)
  select v_insp.id, c.id
  from public.inspection_checkpoints c
  where c.is_active = true
  on conflict (inspection_id, checkpoint_id) do nothing;

  update public.inspection_participants
     set last_seen_at = now()
   where id = v_participant.id;

  if v_created then
    insert into public.inspection_activity (
      inspection_id, action, actor_id, actor_participant_id, actor_name, actor_email, new_value
    )
    values (
      v_insp.id, 'vehicle_created', null, v_participant.id, v_participant.display_name, v_participant.email,
      jsonb_build_object(
        'vin', v_insp.vin,
        'model', v_insp.model,
        'production_line', v_insp.production_line
      )
    );

    perform public.broadcast_inspection_event(
      v_insp.id,
      'vehicle_created',
      jsonb_build_object(
        'type', 'vehicle_created',
        'inspection_id', v_insp.id,
        'vin', v_insp.vin,
        'created_by_name', v_participant.display_name
      )
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'created', v_created,
    'inspection', jsonb_build_object(
      'id', v_insp.id,
      'vin', v_insp.vin,
      'model', v_insp.model,
      'production_line', v_insp.production_line,
      'notes', v_insp.notes,
      'is_archived', v_insp.is_archived,
      'created_by_name', v_insp.created_by_name,
      'created_by_email', v_insp.created_by_email,
      'state_version', v_insp.state_version,
      'created_at', v_insp.created_at,
      'updated_at', v_insp.updated_at
    )
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 9 · Guest update_inspection_details & set_inspection_archived
-- ----------------------------------------------------------------------------
create or replace function public.guest_update_inspection_details(
  p_inspection_id uuid,
  p_model text,
  p_production_line text,
  p_notes text,
  p_participant_id uuid,
  p_token text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_participant public.inspection_participants;
  v_model text := nullif(btrim(coalesce(p_model, '')), '');
  v_line text := nullif(btrim(coalesce(p_production_line, '')), '');
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_insp public.inspections%rowtype;
  v_old jsonb;
begin
  v_participant := public.verify_inspection_participant(p_participant_id, p_token);
  if v_participant.id is null then
    return public.error_result('invalid_participant', 'Please enter your name and email to update vehicle details.');
  end if;
  if v_model is not null and char_length(v_model) > 100 then
    return public.error_result('invalid_model', 'Model must be 100 characters or fewer.');
  end if;
  if v_line is not null and char_length(v_line) > 100 then
    return public.error_result('invalid_line', 'Production line must be 100 characters or fewer.');
  end if;
  if v_notes is not null and char_length(v_notes) > 2000 then
    return public.error_result('invalid_notes', 'Notes must be 2,000 characters or fewer.');
  end if;

  select * into v_insp from public.inspections where id = p_inspection_id for update;
  if not found then
    return public.error_result('inspection_not_found', 'Inspection not found.');
  end if;
  if v_insp.is_archived then
    return public.error_result('inspection_archived', 'Restore this archived inspection before editing vehicle details.');
  end if;

  v_old := jsonb_build_object(
    'model', v_insp.model,
    'production_line', v_insp.production_line,
    'notes', v_insp.notes
  );

  update public.inspections
     set model = v_model,
         production_line = v_line,
         notes = v_notes,
         state_version = state_version + 1,
         updated_at = now()
   where id = p_inspection_id
   returning * into v_insp;

  insert into public.inspection_activity (
    inspection_id, action, actor_id, actor_participant_id, actor_name, actor_email, old_value, new_value
  )
  values (
    p_inspection_id, 'vehicle_metadata_updated', null, v_participant.id,
    v_participant.display_name, v_participant.email, v_old,
    jsonb_build_object('model', v_insp.model, 'production_line', v_insp.production_line, 'notes', v_insp.notes)
  );

  perform public.broadcast_inspection_event(
    p_inspection_id,
    'vehicle_updated',
    jsonb_build_object('type', 'vehicle_updated', 'inspection_id', p_inspection_id, 'vin', v_insp.vin, 'state_version', v_insp.state_version)
  );

  return jsonb_build_object(
    'ok', true,
    'inspection', jsonb_build_object(
      'id', v_insp.id, 'vin', v_insp.vin, 'model', v_insp.model,
      'production_line', v_insp.production_line, 'notes', v_insp.notes,
      'is_archived', v_insp.is_archived, 'state_version', v_insp.state_version,
      'updated_at', v_insp.updated_at
    )
  );
end;
$$;

create or replace function public.guest_set_inspection_archived(
  p_inspection_id uuid,
  p_archived boolean,
  p_participant_id uuid,
  p_token text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_participant public.inspection_participants;
  v_insp public.inspections%rowtype;
  v_target boolean := coalesce(p_archived, false);
begin
  v_participant := public.verify_inspection_participant(p_participant_id, p_token);
  if v_participant.id is null then
    return public.error_result('invalid_participant', 'Please enter your name and email to update this vehicle.');
  end if;

  select * into v_insp from public.inspections where id = p_inspection_id for update;
  if not found then
    return public.error_result('inspection_not_found', 'Inspection not found.');
  end if;
  if v_insp.is_archived = v_target then
    return jsonb_build_object('ok', true, 'inspection_id', v_insp.id, 'is_archived', v_insp.is_archived);
  end if;

  update public.inspections
     set is_archived = v_target,
         state_version = state_version + 1,
         updated_at = now()
   where id = p_inspection_id
   returning * into v_insp;

  insert into public.inspection_activity (
    inspection_id, action, actor_id, actor_participant_id, actor_name, actor_email, old_value, new_value
  )
  values (
    p_inspection_id,
    case when v_target then 'vehicle_archived' else 'vehicle_restored' end,
    null, v_participant.id, v_participant.display_name, v_participant.email,
    jsonb_build_object('is_archived', not v_target),
    jsonb_build_object('is_archived', v_target)
  );

  perform public.broadcast_inspection_event(
    p_inspection_id,
    'vehicle_updated',
    jsonb_build_object(
      'type', 'vehicle_updated',
      'inspection_id', p_inspection_id,
      'vin', v_insp.vin,
      'is_archived', v_insp.is_archived,
      'state_version', v_insp.state_version
    )
  );

  return jsonb_build_object('ok', true, 'inspection_id', v_insp.id, 'is_archived', v_insp.is_archived);
end;
$$;

-- ----------------------------------------------------------------------------
-- 10 · Function grants
-- ----------------------------------------------------------------------------
revoke all on function public.verify_inspection_participant(uuid, text) from public, anon, authenticated;

revoke all on function public.register_inspection_participant(text, text) from public, anon, authenticated;
revoke all on function public.guest_get_inspection_preview(uuid) from public, anon, authenticated;
revoke all on function public.guest_get_inspection_state(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.guest_update_inspection_item(uuid, uuid, text, text, text, integer, uuid, text) from public, anon, authenticated;
revoke all on function public.guest_create_or_get_inspection(text, text, text, text, uuid, text) from public, anon, authenticated;
revoke all on function public.guest_update_inspection_details(uuid, text, text, text, uuid, text) from public, anon, authenticated;
revoke all on function public.guest_set_inspection_archived(uuid, boolean, uuid, text) from public, anon, authenticated;

grant execute on function public.register_inspection_participant(text, text) to anon, authenticated;
grant execute on function public.guest_get_inspection_preview(uuid) to anon, authenticated;
grant execute on function public.guest_get_inspection_state(uuid, uuid, text) to anon, authenticated;
grant execute on function public.guest_update_inspection_item(uuid, uuid, text, text, text, integer, uuid, text) to anon, authenticated;
grant execute on function public.guest_create_or_get_inspection(text, text, text, text, uuid, text) to anon, authenticated;
grant execute on function public.guest_update_inspection_details(uuid, text, text, text, uuid, text) to anon, authenticated;
grant execute on function public.guest_set_inspection_archived(uuid, boolean, uuid, text) to anon, authenticated;
