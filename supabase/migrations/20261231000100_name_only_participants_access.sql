-- ============================================================================
-- 06 · Name-only guest participants + guest navigation/report helpers
--
-- The shared inspection link now asks visitors for their Name only (no email,
-- no password). This migration is additive:
--   * Makes the legacy participant email column optional and removes its
--     uniqueness requirement so multiple people can share a name.
--   * Replaces register_inspection_participant(text, text) with a name-only
--     register_inspection_participant(text).
--   * Adds guest_list_inspections() so shared-link visitors can swipe/step
--     between vehicles, and guest_get_report_data() so they can download all
--     VINs in a single Excel workbook.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1 · Allow name-only participants
-- ----------------------------------------------------------------------------
alter table public.inspection_participants
  alter column email drop not null;

alter table public.inspection_participants
  drop constraint if exists inspection_participants_email_key;

drop index if exists public.inspection_participants_email_idx;

-- ----------------------------------------------------------------------------
-- 2 · Register / update guest participant (Name only)
-- ----------------------------------------------------------------------------
drop function if exists public.register_inspection_participant(text, text);

create or replace function public.register_inspection_participant(p_name text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_name text;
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

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  v_token_hash := encode(extensions.digest(v_token, 'sha256'), 'hex');

  insert into public.inspection_participants (display_name, email, identity_token_hash)
  values (v_name, null, v_token_hash)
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
-- 3 · List inspections for a guest participant (for swipe / next vehicle)
-- ----------------------------------------------------------------------------
create or replace function public.guest_list_inspections(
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
    return public.error_result('invalid_participant', 'Please enter your name to continue.');
  end if;

  update public.inspection_participants
     set last_seen_at = now()
   where id = v_participant.id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', i.id,
    'vin', i.vin,
    'model', i.model,
    'production_line', i.production_line,
    'notes', i.notes,
    'is_archived', i.is_archived,
    'created_by', i.created_by,
    'created_by_name', i.created_by_name,
    'state_version', i.state_version,
    'created_at', i.created_at,
    'updated_at', i.updated_at,
    'total_checkpoints', (select count(*)::int from public.inspection_items ii where ii.inspection_id = i.id),
    'checked_count', (select count(*)::int from public.inspection_items ii where ii.inspection_id = i.id and ii.status <> 'not_checked'),
    'ok_count', (select count(*)::int from public.inspection_items ii where ii.inspection_id = i.id and ii.status = 'ok'),
    'not_ok_count', (select count(*)::int from public.inspection_items ii where ii.inspection_id = i.id and ii.status = 'not_ok'),
    'minor_issue_count', (select count(*)::int from public.inspection_items ii where ii.inspection_id = i.id and ii.status = 'minor_issue'),
    'na_count', (select count(*)::int from public.inspection_items ii where ii.inspection_id = i.id and ii.status = 'na'),
    'not_checked_count', (select count(*)::int from public.inspection_items ii where ii.inspection_id = i.id and ii.status = 'not_checked'),
    'last_updated_by_name', coalesce(
      (select ii.updated_by_name from public.inspection_items ii
        where ii.inspection_id = i.id and ii.updated_by_name is not null
        order by ii.updated_at desc limit 1),
      i.created_by_name
    ),
    'last_updated_at', coalesce(
      (select max(ii.updated_at) from public.inspection_items ii where ii.inspection_id = i.id and ii.status <> 'not_checked'),
      i.updated_at
    ),
    'critical_concerns', '[]'::jsonb
  ) order by i.updated_at desc, i.id desc), '[]'::jsonb)
  into v_result
  from public.inspections i;

  return jsonb_build_object('ok', true, 'inspections', v_result);
end;
$$;

-- ----------------------------------------------------------------------------
-- 4 · All-VIN report data for a guest participant (single Excel workbook)
-- ----------------------------------------------------------------------------
create or replace function public.guest_get_report_data(
  p_inspection_ids uuid[],
  p_participant_id uuid,
  p_token text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_participant public.inspection_participants;
  v_inspections jsonb;
begin
  v_participant := public.verify_inspection_participant(p_participant_id, p_token);
  if v_participant.id is null then
    return public.error_result('invalid_participant', 'Please enter your name to generate reports.');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', i.id,
    'vin', i.vin,
    'model', i.model,
    'production_line', i.production_line,
    'notes', i.notes,
    'is_archived', i.is_archived,
    'created_by_name', i.created_by_name,
    'state_version', i.state_version,
    'created_at', i.created_at,
    'updated_at', i.updated_at,
    'total_checkpoints', (select count(*)::int from public.inspection_items ii where ii.inspection_id = i.id),
    'checked_count', (select count(*)::int from public.inspection_items ii where ii.inspection_id = i.id and ii.status <> 'not_checked'),
    'ok_count', (select count(*)::int from public.inspection_items ii where ii.inspection_id = i.id and ii.status = 'ok'),
    'not_ok_count', (select count(*)::int from public.inspection_items ii where ii.inspection_id = i.id and ii.status = 'not_ok'),
    'minor_issue_count', (select count(*)::int from public.inspection_items ii where ii.inspection_id = i.id and ii.status = 'minor_issue'),
    'na_count', (select count(*)::int from public.inspection_items ii where ii.inspection_id = i.id and ii.status = 'na'),
    'not_checked_count', (select count(*)::int from public.inspection_items ii where ii.inspection_id = i.id and ii.status = 'not_checked'),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', ii.id,
        'checkpoint_id', ii.checkpoint_id,
        'checkpoint_code', c.code,
        'checkpoint_title', c.title,
        'checkpoint_description', c.description,
        'display_order', c.display_order,
        'status', ii.status,
        'remarks', ii.remarks,
        'measurement', ii.measurement,
        'version', ii.version,
        'updated_by_name', ii.updated_by_name,
        'updated_at', ii.updated_at,
        'created_at', ii.created_at
      ) order by c.display_order asc, c.id asc)
      from public.inspection_items ii
      join public.inspection_checkpoints c on c.id = ii.checkpoint_id
      where ii.inspection_id = i.id
    ), '[]'::jsonb)
  ) order by i.vin asc), '[]'::jsonb)
  into v_inspections
  from public.inspections i
  where p_inspection_ids is null
     or cardinality(p_inspection_ids) = 0
     or i.id = any(p_inspection_ids);

  return jsonb_build_object(
    'ok', true,
    'generated_at', now(),
    'inspections', v_inspections
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 5 · Function grants
-- ----------------------------------------------------------------------------
revoke all on function public.register_inspection_participant(text) from public, anon, authenticated;
revoke all on function public.guest_list_inspections(uuid, text) from public, anon, authenticated;
revoke all on function public.guest_get_report_data(uuid[], uuid, text) from public, anon, authenticated;

grant execute on function public.register_inspection_participant(text) to anon, authenticated;
grant execute on function public.guest_list_inspections(uuid, text) to anon, authenticated;
grant execute on function public.guest_get_report_data(uuid[], uuid, text) to anon, authenticated;
