-- ============================================================================
-- 04 · Assembly Line Checkpoint Inspection
--
-- Additive migration: keeps every existing table/function from the previous
-- questionnaire deployment intact so the already-deployed backend does not
-- lose data. Adds:
--   * Role support on profiles (admin / inspector / viewer; legacy anonymous
--     accounts become 'guest' and have no access to inspection data)
--   * Admin-managed checkpoint definitions (54 seeded defaults)
--   * Vehicles / inspections with automatic per-VIN checkpoint sheets
--   * Per-checkpoint status, remarks, measurements, version for conflict
--     detection, last-updated-by and timestamp
--   * Immutable update history + live activity log
--   * RPCs for dashboard, sheet, updates, history, reports, admin
--   * RLS + Realtime authorization on inspection topics
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0 · Profiles: app roles
-- ----------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profiles'
      and column_name = 'role'
  ) then
    alter table public.profiles
      add column role text not null default 'inspector';

    -- One-time backfill when the role column is introduced: existing real
    -- accounts (deployed hosts) become administrators; legacy anonymous
    -- participant auth users (null email) become guests with no access.
    update public.profiles p
       set role = case
         when exists (
           select 1 from auth.users u where u.id = p.id and u.email is null
         ) then 'guest'
         else 'admin'
       end;
  end if;
end;
$$;

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check
  check (role in ('admin', 'inspector', 'viewer', 'guest'));

create or replace function public.current_app_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.role from public.profiles p where p.id = auth.uid();
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_role text;
begin
  v_name := btrim(coalesce(
    nullif(new.raw_user_meta_data ->> 'display_name', ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'Inspector'
  ));

  if new.email is null then
    v_role := 'guest';
  elsif not exists (select 1 from public.profiles where role = 'admin') then
    v_role := 'admin';
  else
    v_role := 'inspector';
  end if;

  insert into public.profiles (id, display_name, role)
  values (new.id, left(coalesce(nullif(v_name, ''), 'Inspector'), 80), v_role)
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 1 · Inspection checkpoints (admin-managed; 54 defaults seed below)
-- ----------------------------------------------------------------------------
create table if not exists public.inspection_checkpoints (
  id uuid primary key default gen_random_uuid(),
  code text not null unique
    check (code ~ '^[A-Z0-9_]{2,40}$'),
  title text not null
    check (char_length(btrim(title)) between 1 and 200),
  description text
    check (description is null or char_length(description) <= 1000),
  display_order integer not null
    check (display_order between 1 and 9999),
  is_active boolean not null default true,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists inspection_checkpoints_order_idx
  on public.inspection_checkpoints (display_order, id);
create index if not exists inspection_checkpoints_active_idx
  on public.inspection_checkpoints (is_active);

-- ----------------------------------------------------------------------------
-- 2 · Inspections (one per VIN / vehicle number)
-- ----------------------------------------------------------------------------
create table if not exists public.inspections (
  id uuid primary key default gen_random_uuid(),
  vin text not null unique
    check (vin = upper(vin) and vin ~ '^[A-Z0-9][A-Z0-9-]{2,31}$'),
  model text
    check (model is null or char_length(model) <= 100),
  production_line text
    check (production_line is null or char_length(production_line) <= 100),
  notes text
    check (notes is null or char_length(notes) <= 2000),
  is_archived boolean not null default false,
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_by_name text not null,
  state_version bigint not null default 1 check (state_version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists inspections_archived_updated_idx
  on public.inspections (is_archived, updated_at desc);
create index if not exists inspections_created_at_idx
  on public.inspections (created_at desc);

-- ----------------------------------------------------------------------------
-- 3 · Inspection items (one row per checkpoint per vehicle)
-- ----------------------------------------------------------------------------
create table if not exists public.inspection_items (
  id uuid primary key default gen_random_uuid(),
  inspection_id uuid not null references public.inspections (id) on delete cascade,
  checkpoint_id uuid not null references public.inspection_checkpoints (id) on delete restrict,
  status text not null default 'not_checked'
    check (status in ('not_checked', 'ok', 'not_ok', 'minor_issue', 'na')),
  remarks text
    check (remarks is null or char_length(remarks) <= 1000),
  measurement text
    check (measurement is null or char_length(measurement) <= 200),
  version integer not null default 1 check (version >= 1),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_by_name text,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint inspection_items_inspection_checkpoint_unique
    unique (inspection_id, checkpoint_id)
);

create index if not exists inspection_items_inspection_idx
  on public.inspection_items (inspection_id);
create index if not exists inspection_items_status_idx
  on public.inspection_items (inspection_id, status);
create index if not exists inspection_items_updated_by_idx
  on public.inspection_items (updated_by_name);

-- ----------------------------------------------------------------------------
-- 4 · Immutable history + live activity log
-- ----------------------------------------------------------------------------
create table if not exists public.inspection_activity (
  id uuid primary key default gen_random_uuid(),
  inspection_id uuid not null references public.inspections (id) on delete cascade,
  item_id uuid references public.inspection_items (id) on delete set null,
  checkpoint_id uuid references public.inspection_checkpoints (id) on delete set null,
  checkpoint_code text,
  checkpoint_title text,
  action text not null
    check (action in (
      'vehicle_created',
      'vehicle_metadata_updated',
      'vehicle_archived',
      'vehicle_restored',
      'checkpoint_updated',
      'checkpoint_added',
      'checkpoint_admin_updated'
    )),
  actor_id uuid references public.profiles (id) on delete set null,
  actor_name text not null,
  old_value jsonb,
  new_value jsonb,
  created_at timestamptz not null default now()
);

create index if not exists inspection_activity_inspection_created_idx
  on public.inspection_activity (inspection_id, created_at desc);
create index if not exists inspection_activity_created_idx
  on public.inspection_activity (created_at desc);
create index if not exists inspection_activity_item_idx
  on public.inspection_activity (item_id);

-- updated_at triggers
drop trigger if exists inspection_checkpoints_set_updated_at on public.inspection_checkpoints;
create trigger inspection_checkpoints_set_updated_at
  before update on public.inspection_checkpoints
  for each row execute function public.set_updated_at();

drop trigger if exists inspections_set_updated_at on public.inspections;
create trigger inspections_set_updated_at
  before update on public.inspections
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 5 · Seed 54 preset assembly-line checkpoints
-- ----------------------------------------------------------------------------
insert into public.inspection_checkpoints (code, title, description, display_order)
values
  ('VIN_VERIFICATION', 'VIN verification', 'VIN plate and chassis number match the work order.', 1),
  ('BODY_PANEL_ALIGNMENT', 'Body panel alignment', 'Body panel gaps and alignment are uniform.', 2),
  ('PAINT_FINISH', 'Paint finish', 'Paint finish is free from runs, scratches and defects.', 3),
  ('DOOR_OPERATION', 'Door operation', 'Door fit, alignment, latching and opening/closing.', 4),
  ('HOOD_LATCH', 'Hood fit and latch', 'Hood alignment, latch and safety catch operation.', 5),
  ('TRUNK_TAILGATE', 'Trunk / tailgate operation', 'Trunk or tailgate fit, latch and opening/closing.', 6),
  ('WINDSHIELD_GLASS', 'Windshield and glass', 'Windshield, windows and glass condition and fitment.', 7),
  ('WIPER_WASHER', 'Wiper and washer', 'Wiper blades, speeds, intermittent mode and washer jets.', 8),
  ('HEADLAMPS', 'Headlamps', 'Low beam, high beam, aim and headlamp function.', 9),
  ('TAIL_LAMPS', 'Tail and brake lamps', 'Tail lamps, brake lamps and license plate lamp.', 10),
  ('TURN_SIGNALS', 'Turn signals and hazards', 'Turn signals, hazard lamps and indicators.', 11),
  ('REVERSE_LAMPS', 'Reverse lamps', 'Reverse lamps and reversing alarm operation.', 12),
  ('HORN', 'Horn', 'Horn operation and tone.', 13),
  ('BATTERY_MOUNT', 'Battery mounting', 'Battery mount, hold-down and terminal tightness.', 14),
  ('BATTERY_VOLTAGE', 'Battery voltage', 'Battery voltage and state of charge.', 15),
  ('ENGINE_OIL', 'Engine oil', 'Engine oil level, condition and filler cap.', 16),
  ('COOLANT_LEVEL', 'Coolant level', 'Coolant level, concentration and visible leaks.', 17),
  ('BRAKE_FLUID', 'Brake fluid', 'Brake fluid level and visible leaks.', 18),
  ('POWER_STEERING_FLUID', 'Power steering / EPS', 'Power steering fluid level or EPS function.', 19),
  ('WASHER_FLUID', 'Washer fluid', 'Windshield washer fluid level.', 20),
  ('BELT_TENSION', 'Drive belt', 'Drive belt condition, tension and routing.', 21),
  ('AIR_FILTER', 'Air filter', 'Air filter element condition and housing fit.', 22),
  ('ENGINE_MOUNT', 'Engine mounts', 'Engine and transmission mount condition.', 23),
  ('EXHAUST_SYSTEM', 'Exhaust system', 'Exhaust system fitment, mounting and leaks.', 24),
  ('FUEL_LINES', 'Fuel lines', 'Fuel lines, connections and visible leaks.', 25),
  ('RADIATOR_HOSES', 'Radiator hoses', 'Radiator hoses, clamps and coolant leaks.', 26),
  ('TRANSMISSION_FLUID', 'Transmission fluid', 'Transmission fluid level and visible leaks.', 27),
  ('CLUTCH_OPERATION', 'Clutch operation', 'Clutch operation, pedal feel and free play.', 28),
  ('BRAKE_PEDAL', 'Brake pedal', 'Brake pedal feel, travel and braking response.', 29),
  ('PARKING_BRAKE', 'Parking brake', 'Parking brake operation and adjustment.', 30),
  ('BRAKE_LINES', 'Brake lines', 'Brake lines, hoses and connections.', 31),
  ('TIRE_PRESSURE', 'Tire pressure', 'Tire pressure on all wheels including spare.', 32),
  ('TIRE_CONDITION', 'Tire condition', 'Tire condition, tread depth and sidewalls.', 33),
  ('WHEEL_NUTS', 'Wheel nuts', 'Wheel nut presence and torque on all wheels.', 34),
  ('SUSPENSION_FRONT', 'Front suspension', 'Front suspension components and fasteners.', 35),
  ('SUSPENSION_REAR', 'Rear suspension', 'Rear suspension components and fasteners.', 36),
  ('STEERING_PLAY', 'Steering play', 'Steering wheel play and column operation.', 37),
  ('WHEEL_ALIGNMENT', 'Wheel alignment', 'Wheel alignment check and steering centering.', 38),
  ('SEAT_MOUNTS', 'Seat mounts', 'Seat mounts, rails and adjustment mechanisms.', 39),
  ('SEAT_BELTS', 'Seat belts', 'Seat belts, buckles and retractors on all seats.', 40),
  ('AIRBAGS', 'Airbags', 'Airbag warning lamp check and sensors.', 41),
  ('INSTRUMENT_CLUSTER', 'Instrument cluster', 'Instrument cluster warning lamps and gauges.', 42),
  ('INFOTAINMENT', 'Infotainment system', 'Infotainment, audio, display and connectivity.', 43),
  ('HVAC_SYSTEM', 'HVAC system', 'Heating, ventilation, defrost and air conditioning.', 44),
  ('INTERIOR_TRIM', 'Interior trim', 'Interior trim, panels and fitment.', 45),
  ('MIRRORS', 'Mirrors', 'Interior and exterior mirrors and adjustment.', 46),
  ('WINDOW_OPERATION', 'Window operation', 'Power window operation on all doors.', 47),
  ('CENTRAL_LOCKING', 'Central locking', 'Central locking and remote keyless entry.', 48),
  ('KEY_IMMOBILIZER', 'Key and immobilizer', 'Key programming and immobilizer function.', 49),
  ('UNDERBODY_INSPECTION', 'Underbody inspection', 'Underbody condition, fasteners and protection.', 50),
  ('FLUID_LEAK_CHECK', 'Fluid leak check', 'Check for fluid leaks after engine run.', 51),
  ('ROAD_TEST', 'Road test', 'Short road test and rolling check.', 52),
  ('FINAL_VISUAL', 'Final visual inspection', 'Final visual inspection of the complete vehicle.', 53),
  ('RELEASE_SIGNOFF', 'Release sign-off', 'Release documentation, tools and sign-off complete.', 54)
on conflict (code) do nothing;

-- ----------------------------------------------------------------------------
-- 6 · Internal helpers
-- ----------------------------------------------------------------------------
create or replace function public.broadcast_inspection_event(
  p_inspection_id uuid,
  p_event text,
  p_payload jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb)
    || jsonb_build_object('inspection_id', p_inspection_id, 'emitted_at', now());
begin
  begin
    perform realtime.send(
      payload => v_payload,
      event => p_event,
      topic => 'inspections:all',
      private => true
    );
    if p_inspection_id is not null then
      perform realtime.send(
        payload => v_payload,
        event => p_event,
        topic => 'inspection:' || p_inspection_id::text,
        private => true
      );
    end if;
  exception when others then
    raise warning 'broadcast_inspection_event failed for inspection %: %', p_inspection_id, sqlerrm;
  end;
end;
$$;

-- Extend the existing Realtime Authorization helper: preserve legacy session
-- channels exactly as before and authorize inspection channels for app users.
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
  v_inspection_id uuid;
begin
  if v_uid is null or p_topic is null then
    return false;
  end if;

  if p_topic = 'inspections:all' then
    return coalesce(public.current_app_role(), '') in ('admin', 'inspector', 'viewer');
  end if;

  if p_topic ~ '^inspection:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    if coalesce(public.current_app_role(), '') not in ('admin', 'inspector', 'viewer') then
      return false;
    end if;
    v_inspection_id := substring(p_topic from 12)::uuid;
    return exists (select 1 from public.inspections i where i.id = v_inspection_id);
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

-- ----------------------------------------------------------------------------
-- 7 · list_inspections (dashboard, with search/filters)
-- ----------------------------------------------------------------------------
create or replace function public.list_inspections(
  p_scope text default 'active',
  p_search text default null,
  p_status text default null,
  p_user text default null,
  p_date_from timestamptz default null,
  p_date_to timestamptz default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role text := public.current_app_role();
  v_scope text := lower(btrim(coalesce(p_scope, 'active')));
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_status text := nullif(lower(btrim(coalesce(p_status, ''))), '');
  v_user text := nullif(btrim(coalesce(p_user, '')), '');
  v_result jsonb;
begin
  if auth.uid() is null then
    return public.error_result('not_authenticated', 'You need to sign in to view inspections.');
  end if;
  if coalesce(v_role, '') not in ('admin', 'inspector', 'viewer') then
    return public.error_result('forbidden', 'You do not have access to inspections.');
  end if;

  if v_scope not in ('active', 'archived', 'all') then
    v_scope := 'active';
  end if;
  if v_status = 'all' then
    v_status := null;
  end if;
  if v_status is not null and v_status not in ('not_checked', 'ok', 'not_ok', 'minor_issue', 'na') then
    return public.error_result('invalid_filter', 'Unknown checkpoint status filter.');
  end if;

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
    'critical_concerns', coalesce(
      (select jsonb_agg(jsonb_build_object(
          'item_id', ii.id,
          'checkpoint_id', c.id,
          'checkpoint_code', c.code,
          'checkpoint_title', c.title,
          'status', ii.status,
          'remarks', ii.remarks,
          'measurement', ii.measurement,
          'updated_by_name', ii.updated_by_name,
          'updated_at', ii.updated_at
        ) order by ii.updated_at desc)
       from public.inspection_items ii
       join public.inspection_checkpoints c on c.id = ii.checkpoint_id
       where ii.inspection_id = i.id and ii.status in ('not_ok', 'minor_issue')),
      '[]'::jsonb
    )
  ) order by i.updated_at desc, i.id desc), '[]'::jsonb)
  into v_result
  from public.inspections i
  where (
    v_scope = 'all'
    or (v_scope = 'active' and not i.is_archived)
    or (v_scope = 'archived' and i.is_archived)
  )
  and (p_date_from is null or i.created_at >= p_date_from)
  and (p_date_to is null or i.created_at <= p_date_to)
  and (
    v_search is null
    or i.vin ilike '%' || v_search || '%'
    or coalesce(i.model, '') ilike '%' || v_search || '%'
    or coalesce(i.production_line, '') ilike '%' || v_search || '%'
    or coalesce(i.notes, '') ilike '%' || v_search || '%'
    or exists (
      select 1
      from public.inspection_items ii
      join public.inspection_checkpoints c on c.id = ii.checkpoint_id
      where ii.inspection_id = i.id
        and (
          c.code ilike '%' || v_search || '%'
          or c.title ilike '%' || v_search || '%'
          or coalesce(ii.remarks, '') ilike '%' || v_search || '%'
          or coalesce(ii.measurement, '') ilike '%' || v_search || '%'
        )
    )
  )
  and (
    v_status is null
    or exists (
      select 1 from public.inspection_items ii
      where ii.inspection_id = i.id and ii.status = v_status
    )
  )
  and (
    v_user is null
    or coalesce(i.created_by_name, '') ilike '%' || v_user || '%'
    or exists (
      select 1 from public.inspection_items ii
      where ii.inspection_id = i.id
        and coalesce(ii.updated_by_name, '') ilike '%' || v_user || '%'
    )
  );

  return jsonb_build_object('ok', true, 'inspections', v_result);
end;
$$;

-- ----------------------------------------------------------------------------
-- 8 · create_or_get_inspection
-- ----------------------------------------------------------------------------
create or replace function public.create_or_get_inspection(
  p_vin text,
  p_model text default null,
  p_production_line text default null,
  p_notes text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text := public.current_app_role();
  v_name text;
  v_vin text := upper(btrim(coalesce(p_vin, '')));
  v_model text := nullif(btrim(coalesce(p_model, '')), '');
  v_line text := nullif(btrim(coalesce(p_production_line, '')), '');
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_insp public.inspections%rowtype;
  v_created boolean := false;
begin
  if v_uid is null then
    return public.error_result('not_authenticated', 'You need to sign in to create an inspection.');
  end if;
  if coalesce(v_role, '') not in ('admin', 'inspector') then
    return public.error_result('forbidden', 'You do not have permission to create inspections.');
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

  select display_name into v_name from public.profiles where id = v_uid;
  v_name := coalesce(nullif(v_name, ''), 'Inspector');

  select * into v_insp from public.inspections where vin = v_vin for update;
  if not found then
    begin
      insert into public.inspections (vin, model, production_line, notes, created_by, created_by_name)
      values (v_vin, v_model, v_line, v_notes, v_uid, v_name)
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

  if v_created then
    insert into public.inspection_activity (
      inspection_id, action, actor_id, actor_name, new_value
    )
    values (
      v_insp.id, 'vehicle_created', v_uid, v_name,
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
        'created_by_name', v_name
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
      'state_version', v_insp.state_version,
      'created_at', v_insp.created_at,
      'updated_at', v_insp.updated_at
    )
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 9 · get_inspection_state (full sheet + history/activity)
-- ----------------------------------------------------------------------------
create or replace function public.get_inspection_state(p_inspection_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text := public.current_app_role();
  v_result jsonb;
begin
  if v_uid is null then
    return public.error_result('not_authenticated', 'You need to sign in to view this inspection.');
  end if;
  if coalesce(v_role, '') not in ('admin', 'inspector', 'viewer') then
    return public.error_result('forbidden', 'You do not have access to inspections.');
  end if;
  if p_inspection_id is null then
    return public.error_result('inspection_not_found', 'Inspection not found.');
  end if;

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
-- 10 · update_inspection_item
-- Optimistic concurrency: caller must pass the item version it last saw.
-- A stale version returns version_conflict with the latest item so the UI can
-- show the conflict and let the user choose to reload or explicitly overwrite.
-- ----------------------------------------------------------------------------
create or replace function public.update_inspection_item(
  p_inspection_id uuid,
  p_item_id uuid,
  p_status text,
  p_remarks text,
  p_measurement text,
  p_expected_version integer
)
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
  v_status text := lower(btrim(coalesce(p_status, '')));
  v_remarks text := nullif(btrim(coalesce(p_remarks, '')), '');
  v_measurement text := nullif(btrim(coalesce(p_measurement, '')), '');
  v_item public.inspection_items%rowtype;
  v_insp public.inspections%rowtype;
  v_code text;
  v_title text;
  v_old jsonb;
  v_new jsonb;
  v_result jsonb;
begin
  if v_uid is null then
    return public.error_result('not_authenticated', 'You need to sign in to update an inspection.');
  end if;
  if coalesce(v_role, '') not in ('admin', 'inspector') then
    return public.error_result('forbidden', 'You do not have permission to update checkpoints.');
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
        'updated_at', v_item.updated_at
      )
    );
  end if;

  -- Saving identical values is a harmless no-op (no history spam).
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
        'updated_at', v_item.updated_at
      )
    );
  end if;

  select display_name into v_actor from public.profiles where id = v_uid;
  v_actor := coalesce(nullif(v_actor, ''), 'Inspector');

  v_old := jsonb_build_object(
    'status', v_item.status,
    'remarks', v_item.remarks,
    'measurement', v_item.measurement,
    'version', v_item.version,
    'updated_by_name', v_item.updated_by_name,
    'updated_at', v_item.updated_at
  );

  update public.inspection_items
     set status = v_status,
         remarks = v_remarks,
         measurement = v_measurement,
         version = version + 1,
         updated_by = v_uid,
         updated_by_name = v_actor,
         updated_at = now()
   where id = p_item_id
   returning * into v_item;

  update public.inspections
     set state_version = state_version + 1,
         updated_at = now()
   where id = p_inspection_id
   returning * into v_insp;

  v_new := jsonb_build_object(
    'status', v_item.status,
    'remarks', v_item.remarks,
    'measurement', v_item.measurement,
    'version', v_item.version,
    'updated_by_name', v_item.updated_by_name,
    'updated_at', v_item.updated_at
  );

  insert into public.inspection_activity (
    inspection_id, item_id, checkpoint_id, checkpoint_code, checkpoint_title,
    action, actor_id, actor_name, old_value, new_value
  )
  values (
    p_inspection_id, v_item.id, v_item.checkpoint_id, v_code, v_title,
    'checkpoint_updated', v_uid, v_actor, v_old, v_new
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

  v_result := jsonb_build_object(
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
      'updated_at', v_item.updated_at
    ),
    'inspection_state_version', v_insp.state_version
  );
  return v_result;
end;
$$;

-- ----------------------------------------------------------------------------
-- 11 · Vehicle metadata and archive helpers
-- ----------------------------------------------------------------------------
create or replace function public.update_inspection_details(
  p_inspection_id uuid,
  p_model text,
  p_production_line text,
  p_notes text
)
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
  v_model text := nullif(btrim(coalesce(p_model, '')), '');
  v_line text := nullif(btrim(coalesce(p_production_line, '')), '');
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_insp public.inspections%rowtype;
  v_old jsonb;
begin
  if v_uid is null then
    return public.error_result('not_authenticated', 'You need to sign in to update an inspection.');
  end if;
  if coalesce(v_role, '') not in ('admin', 'inspector') then
    return public.error_result('forbidden', 'You do not have permission to update inspections.');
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

  select display_name into v_actor from public.profiles where id = v_uid;
  v_actor := coalesce(nullif(v_actor, ''), 'Inspector');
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
    inspection_id, action, actor_id, actor_name, old_value, new_value
  )
  values (
    p_inspection_id, 'vehicle_metadata_updated', v_uid, v_actor, v_old,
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

create or replace function public.set_inspection_archived(
  p_inspection_id uuid,
  p_archived boolean
)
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
  v_target boolean := coalesce(p_archived, false);
begin
  if v_uid is null then
    return public.error_result('not_authenticated', 'You need to sign in to update an inspection.');
  end if;
  if coalesce(v_role, '') not in ('admin', 'inspector') then
    return public.error_result('forbidden', 'You do not have permission to archive inspections.');
  end if;

  select * into v_insp from public.inspections where id = p_inspection_id for update;
  if not found then
    return public.error_result('inspection_not_found', 'Inspection not found.');
  end if;
  if v_insp.is_archived = v_target then
    return jsonb_build_object('ok', true, 'inspection_id', v_insp.id, 'is_archived', v_insp.is_archived);
  end if;

  select display_name into v_actor from public.profiles where id = v_uid;
  v_actor := coalesce(nullif(v_actor, ''), 'Inspector');

  update public.inspections
     set is_archived = v_target,
         state_version = state_version + 1,
         updated_at = now()
   where id = p_inspection_id
   returning * into v_insp;

  insert into public.inspection_activity (
    inspection_id, action, actor_id, actor_name, old_value, new_value
  )
  values (
    p_inspection_id,
    case when v_target then 'vehicle_archived' else 'vehicle_restored' end,
    v_uid, v_actor,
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
-- 12 · Activity log
-- ----------------------------------------------------------------------------
create or replace function public.get_recent_activity(p_limit integer default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role text := public.current_app_role();
  v_limit integer := least(greatest(coalesce(p_limit, 100), 1), 500);
  v_activity jsonb;
begin
  if auth.uid() is null then
    return public.error_result('not_authenticated', 'You need to sign in to view activity.');
  end if;
  if coalesce(v_role, '') not in ('admin', 'inspector', 'viewer') then
    return public.error_result('forbidden', 'You do not have access to activity.');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id,
    'inspection_id', a.inspection_id,
    'vin', i.vin,
    'model', i.model,
    'item_id', a.item_id,
    'checkpoint_id', a.checkpoint_id,
    'checkpoint_code', a.checkpoint_code,
    'checkpoint_title', a.checkpoint_title,
    'action', a.action,
    'actor_id', a.actor_id,
    'actor_name', a.actor_name,
    'old_value', a.old_value,
    'new_value', a.new_value,
    'created_at', a.created_at
  ) order by a.created_at desc, a.id desc), '[]'::jsonb)
  into v_activity
  from (
    select * from public.inspection_activity
    order by created_at desc, id desc
    limit v_limit
  ) a
  join public.inspections i on i.id = a.inspection_id;

  return jsonb_build_object('ok', true, 'activity', v_activity);
end;
$$;

-- ----------------------------------------------------------------------------
-- 13 · Checkpoint administration
-- ----------------------------------------------------------------------------
create or replace function public.list_checkpoints()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role text := public.current_app_role();
  v_result jsonb;
begin
  if auth.uid() is null then
    return public.error_result('not_authenticated', 'You need to sign in to view checkpoints.');
  end if;
  if coalesce(v_role, '') not in ('admin', 'inspector', 'viewer') then
    return public.error_result('forbidden', 'You do not have access to checkpoints.');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id,
    'code', c.code,
    'title', c.title,
    'description', c.description,
    'display_order', c.display_order,
    'is_active', c.is_active,
    'created_at', c.created_at,
    'updated_at', c.updated_at,
    'inspection_count', (select count(*)::int from public.inspection_items ii where ii.checkpoint_id = c.id),
    'checked_count', (select count(*)::int from public.inspection_items ii where ii.checkpoint_id = c.id and ii.status <> 'not_checked')
  ) order by c.display_order asc, c.id asc), '[]'::jsonb)
  into v_result
  from public.inspection_checkpoints c;

  return jsonb_build_object('ok', true, 'checkpoints', v_result);
end;
$$;

create or replace function public.admin_save_checkpoint(
  p_checkpoint_id uuid,
  p_code text,
  p_title text,
  p_description text,
  p_display_order integer,
  p_is_active boolean default true
)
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
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_title text := btrim(coalesce(p_title, ''));
  v_description text := nullif(btrim(coalesce(p_description, '')), '');
  v_order integer := coalesce(p_display_order, 0);
  v_active boolean := coalesce(p_is_active, true);
  v_cp public.inspection_checkpoints%rowtype;
  v_is_new boolean := false;
begin
  if v_uid is null then
    return public.error_result('not_authenticated', 'You need to sign in to manage checkpoints.');
  end if;
  if coalesce(v_role, '') <> 'admin' then
    return public.error_result('forbidden', 'Only administrators can manage checkpoints.');
  end if;

  if v_code !~ '^[A-Z0-9_]{2,40}$' then
    return public.error_result('invalid_code', 'Checkpoint code must be 2–40 uppercase letters, numbers or underscores.');
  end if;
  if char_length(v_title) < 1 or char_length(v_title) > 200 then
    return public.error_result('invalid_title', 'A checkpoint title is required and must be 200 characters or fewer.');
  end if;
  if v_description is not null and char_length(v_description) > 1000 then
    return public.error_result('invalid_description', 'Description must be 1,000 characters or fewer.');
  end if;
  if v_order < 1 or v_order > 9999 then
    return public.error_result('invalid_order', 'Display order must be between 1 and 9999.');
  end if;

  select display_name into v_actor from public.profiles where id = v_uid;
  v_actor := coalesce(nullif(v_actor, ''), 'Administrator');

  begin
    if p_checkpoint_id is null then
      insert into public.inspection_checkpoints (
        code, title, description, display_order, is_active, created_by
      )
      values (v_code, v_title, v_description, v_order, v_active, v_uid)
      returning * into v_cp;
      v_is_new := true;
    else
      select * into v_cp
      from public.inspection_checkpoints
      where id = p_checkpoint_id
      for update;
      if not found then
        return public.error_result('checkpoint_not_found', 'Checkpoint not found.');
      end if;
      update public.inspection_checkpoints
         set code = v_code,
             title = v_title,
             description = v_description,
             display_order = v_order,
             is_active = v_active
       where id = p_checkpoint_id
       returning * into v_cp;
    end if;
  exception when unique_violation then
    return public.error_result('checkpoint_code_exists', 'A checkpoint with that code already exists.');
  end;

  if v_active then
    insert into public.inspection_items (inspection_id, checkpoint_id)
    select i.id, v_cp.id
    from public.inspections i
    on conflict (inspection_id, checkpoint_id) do nothing;
  end if;

  perform public.broadcast_inspection_event(
    null,
    'checkpoints_changed',
    jsonb_build_object(
      'type', 'checkpoints_changed',
      'checkpoint_id', v_cp.id,
      'checkpoint_code', v_cp.code,
      'action', case when v_is_new then 'created' else 'updated' end
    )
  );

  return jsonb_build_object(
    'ok', true,
    'checkpoint', jsonb_build_object(
      'id', v_cp.id,
      'code', v_cp.code,
      'title', v_cp.title,
      'description', v_cp.description,
      'display_order', v_cp.display_order,
      'is_active', v_cp.is_active,
      'created_at', v_cp.created_at,
      'updated_at', v_cp.updated_at
    )
  );
end;
$$;

create or replace function public.admin_delete_checkpoint(p_checkpoint_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text := public.current_app_role();
  v_cp public.inspection_checkpoints%rowtype;
begin
  if v_uid is null then
    return public.error_result('not_authenticated', 'You need to sign in to manage checkpoints.');
  end if;
  if coalesce(v_role, '') <> 'admin' then
    return public.error_result('forbidden', 'Only administrators can manage checkpoints.');
  end if;

  select * into v_cp
  from public.inspection_checkpoints
  where id = p_checkpoint_id
  for update;

  if not found then
    return public.error_result('checkpoint_not_found', 'Checkpoint not found.');
  end if;

  update public.inspection_checkpoints
     set is_active = false
   where id = p_checkpoint_id
   returning * into v_cp;

  perform public.broadcast_inspection_event(
    null,
    'checkpoints_changed',
    jsonb_build_object(
      'type', 'checkpoints_changed',
      'checkpoint_id', v_cp.id,
      'checkpoint_code', v_cp.code,
      'action', 'deactivated'
    )
  );

  return jsonb_build_object('ok', true, 'checkpoint_id', v_cp.id, 'is_active', false);
end;
$$;

-- ----------------------------------------------------------------------------
-- 14 · Team / role administration
-- ----------------------------------------------------------------------------
create or replace function public.admin_list_users()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role text := public.current_app_role();
  v_users jsonb;
begin
  if auth.uid() is null then
    return public.error_result('not_authenticated', 'You need to sign in to view users.');
  end if;
  if coalesce(v_role, '') <> 'admin' then
    return public.error_result('forbidden', 'Only administrators can manage users.');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id,
    'display_name', p.display_name,
    'role', p.role,
    'created_at', p.created_at,
    'updated_at', p.updated_at
  ) order by case when p.role = 'admin' then 0 else 1 end, lower(p.display_name), p.id), '[]'::jsonb)
  into v_users
  from public.profiles p
  where p.role in ('admin', 'inspector', 'viewer');

  return jsonb_build_object('ok', true, 'users', v_users);
end;
$$;

create or replace function public.admin_set_user_role(
  p_user_id uuid,
  p_role text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text := public.current_app_role();
  v_target_role text := lower(btrim(coalesce(p_role, '')));
  v_target public.profiles%rowtype;
  v_admin_count integer;
begin
  if v_uid is null then
    return public.error_result('not_authenticated', 'You need to sign in to manage users.');
  end if;
  if coalesce(v_role, '') <> 'admin' then
    return public.error_result('forbidden', 'Only administrators can manage users.');
  end if;
  if v_target_role not in ('admin', 'inspector', 'viewer') then
    return public.error_result('invalid_role', 'Role must be admin, inspector or viewer.');
  end if;

  select * into v_target from public.profiles where id = p_user_id for update;
  if not found or v_target.role = 'guest' then
    return public.error_result('user_not_found', 'User not found.');
  end if;

  if v_target.role = 'admin' and v_target_role <> 'admin' then
    select count(*)::int into v_admin_count from public.profiles where role = 'admin';
    if v_admin_count <= 1 then
      return public.error_result('last_admin', 'At least one administrator is required.');
    end if;
  end if;

  update public.profiles
     set role = v_target_role
   where id = p_user_id
   returning * into v_target;

  return jsonb_build_object(
    'ok', true,
    'user', jsonb_build_object(
      'id', v_target.id,
      'display_name', v_target.display_name,
      'role', v_target.role,
      'created_at', v_target.created_at,
      'updated_at', v_target.updated_at
    )
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 15 · Report data
-- ----------------------------------------------------------------------------
create or replace function public.get_report_data(p_inspection_ids uuid[] default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role text := public.current_app_role();
  v_inspections jsonb;
begin
  if auth.uid() is null then
    return public.error_result('not_authenticated', 'You need to sign in to generate reports.');
  end if;
  if coalesce(v_role, '') not in ('admin', 'inspector', 'viewer') then
    return public.error_result('forbidden', 'You do not have access to reports.');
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
-- 16 · RLS, privileges, and function grants
-- ----------------------------------------------------------------------------
alter table public.inspection_checkpoints enable row level security;
alter table public.inspections enable row level security;
alter table public.inspection_items enable row level security;
alter table public.inspection_activity enable row level security;

revoke all on table
  public.inspection_checkpoints,
  public.inspections,
  public.inspection_items,
  public.inspection_activity
from public, anon, authenticated;

grant select on table public.inspection_checkpoints to authenticated;
grant select on table public.inspections to authenticated;
grant select on table public.inspection_items to authenticated;
grant select on table public.inspection_activity to authenticated;

drop policy if exists "inspection_checkpoints_select_app_users" on public.inspection_checkpoints;
create policy "inspection_checkpoints_select_app_users"
  on public.inspection_checkpoints
  for select
  to authenticated
  using ((select public.current_app_role()) in ('admin', 'inspector', 'viewer'));

drop policy if exists "inspections_select_app_users" on public.inspections;
create policy "inspections_select_app_users"
  on public.inspections
  for select
  to authenticated
  using ((select public.current_app_role()) in ('admin', 'inspector', 'viewer'));

drop policy if exists "inspection_items_select_app_users" on public.inspection_items;
create policy "inspection_items_select_app_users"
  on public.inspection_items
  for select
  to authenticated
  using ((select public.current_app_role()) in ('admin', 'inspector', 'viewer'));

drop policy if exists "inspection_activity_select_app_users" on public.inspection_activity;
create policy "inspection_activity_select_app_users"
  on public.inspection_activity
  for select
  to authenticated
  using ((select public.current_app_role()) in ('admin', 'inspector', 'viewer'));

-- Internal helpers: never callable by API roles.
revoke all on function public.current_app_role() from public, anon;
grant execute on function public.current_app_role() to authenticated;
revoke all on function public.broadcast_inspection_event(uuid, text, jsonb) from public, anon, authenticated;

revoke all on function public.can_access_realtime_topic(text) from public, anon;
grant execute on function public.can_access_realtime_topic(text) to authenticated;

revoke all on function public.list_inspections(text, text, text, text, timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.create_or_get_inspection(text, text, text, text) from public, anon, authenticated;
revoke all on function public.get_inspection_state(uuid) from public, anon, authenticated;
revoke all on function public.update_inspection_item(uuid, uuid, text, text, text, integer) from public, anon, authenticated;
revoke all on function public.update_inspection_details(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.set_inspection_archived(uuid, boolean) from public, anon, authenticated;
revoke all on function public.get_recent_activity(integer) from public, anon, authenticated;
revoke all on function public.list_checkpoints() from public, anon, authenticated;
revoke all on function public.admin_save_checkpoint(uuid, text, text, text, integer, boolean) from public, anon, authenticated;
revoke all on function public.admin_delete_checkpoint(uuid) from public, anon, authenticated;
revoke all on function public.admin_list_users() from public, anon, authenticated;
revoke all on function public.admin_set_user_role(uuid, text) from public, anon, authenticated;
revoke all on function public.get_report_data(uuid[]) from public, anon, authenticated;

grant execute on function public.list_inspections(text, text, text, text, timestamptz, timestamptz) to authenticated;
grant execute on function public.create_or_get_inspection(text, text, text, text) to authenticated;
grant execute on function public.get_inspection_state(uuid) to authenticated;
grant execute on function public.update_inspection_item(uuid, uuid, text, text, text, integer) to authenticated;
grant execute on function public.update_inspection_details(uuid, text, text, text) to authenticated;
grant execute on function public.set_inspection_archived(uuid, boolean) to authenticated;
grant execute on function public.get_recent_activity(integer) to authenticated;
grant execute on function public.list_checkpoints() to authenticated;
grant execute on function public.admin_save_checkpoint(uuid, text, text, text, integer, boolean) to authenticated;
grant execute on function public.admin_delete_checkpoint(uuid) to authenticated;
grant execute on function public.admin_list_users() to authenticated;
grant execute on function public.admin_set_user_role(uuid, text) to authenticated;
grant execute on function public.get_report_data(uuid[]) to authenticated;
