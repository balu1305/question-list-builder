-- ============================================================================
-- 06 · Delete inspection (permanent removal)
--
-- Additive migration: adds permanent delete for inspections alongside the
-- existing archive/restore flow.
--   * Signed-in admins and inspectors may delete any inspection.
--   * Guests with a valid participant token may delete an inspection shared
--     with them (same access level as editing / archiving via a shared link).
--   * Deletion cascades to inspection_items and inspection_activity so the
--     vehicle sheet, checkpoint data, and history are permanently removed.
--   * A private Realtime `vehicle_deleted` hint is broadcast so dashboards
--     and open sheets reconcile immediately.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1 · Authenticated team member delete
-- ----------------------------------------------------------------------------
create or replace function public.delete_inspection(p_inspection_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text := public.current_app_role();
  v_actor text;
  v_insp public.inspections%rowtype;
begin
  if v_uid is null then
    return public.error_result('not_authenticated', 'You need to sign in to delete an inspection.');
  end if;
  if coalesce(v_role, '') not in ('admin', 'inspector') then
    return public.error_result('forbidden', 'You do not have permission to delete inspections.');
  end if;
  if p_inspection_id is null then
    return public.error_result('inspection_not_found', 'Inspection not found.');
  end if;

  select * into v_insp
  from public.inspections
  where id = p_inspection_id
  for update;

  if not found then
    return public.error_result('inspection_not_found', 'Inspection not found.');
  end if;

  select display_name into v_actor from public.profiles where id = v_uid;
  v_actor := coalesce(nullif(v_actor, ''), 'Inspector');

  delete from public.inspections where id = p_inspection_id;

  perform public.broadcast_inspection_event(
    p_inspection_id,
    'vehicle_deleted',
    jsonb_build_object(
      'type', 'vehicle_deleted',
      'inspection_id', p_inspection_id,
      'vin', v_insp.vin,
      'deleted_by_name', v_actor
    )
  );

  return jsonb_build_object(
    'ok', true,
    'inspection_id', p_inspection_id,
    'vin', v_insp.vin
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 2 · Guest participant delete (shared link with valid participant token)
-- ----------------------------------------------------------------------------
create or replace function public.guest_delete_inspection(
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
  v_insp public.inspections%rowtype;
begin
  v_participant := public.verify_inspection_participant(p_participant_id, p_token);
  if v_participant.id is null then
    return public.error_result('invalid_participant', 'Please enter your name and email to delete this inspection.');
  end if;
  if p_inspection_id is null then
    return public.error_result('inspection_not_found', 'Inspection not found.');
  end if;

  select * into v_insp
  from public.inspections
  where id = p_inspection_id
  for update;

  if not found then
    return public.error_result('inspection_not_found', 'Inspection not found.');
  end if;

  delete from public.inspections where id = p_inspection_id;

  update public.inspection_participants
     set last_seen_at = now()
   where id = v_participant.id;

  perform public.broadcast_inspection_event(
    p_inspection_id,
    'vehicle_deleted',
    jsonb_build_object(
      'type', 'vehicle_deleted',
      'inspection_id', p_inspection_id,
      'vin', v_insp.vin,
      'deleted_by_name', v_participant.display_name,
      'deleted_by_email', v_participant.email
    )
  );

  return jsonb_build_object(
    'ok', true,
    'inspection_id', p_inspection_id,
    'vin', v_insp.vin
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 3 · Function grants
-- ----------------------------------------------------------------------------
revoke all on function public.delete_inspection(uuid) from public, anon, authenticated;
revoke all on function public.guest_delete_inspection(uuid, uuid, text) from public, anon, authenticated;

grant execute on function public.delete_inspection(uuid) to authenticated;
grant execute on function public.guest_delete_inspection(uuid, uuid, text) to anon, authenticated;
