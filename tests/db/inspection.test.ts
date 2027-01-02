/**
 * Database tests for the Assembly Line Checkpoint Inspection module:
 * seed checkpoints, VIN sheets, validation, conflict handling, history,
 * concurrency, roles/permissions, filters, reports and Realtime authorization.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import {
  type DbActor,
  type TestDatabase,
  createAnonUser,
  createHost,
  rpc,
  startDatabase,
} from './harness';

let db: TestDatabase;
const actors: DbActor[] = [];

async function actor(uid: string | null, role: 'authenticated' | 'anon' = 'authenticated'): Promise<DbActor> {
  const a = await db.actor(uid, role);
  actors.push(a);
  return a;
}

interface RpcResult {
  ok: boolean;
  error_code?: string;
  message?: string;
  [key: string]: unknown;
}

interface Item {
  id: string;
  checkpoint_id: string;
  checkpoint_code: string;
  checkpoint_title: string;
  status: string;
  remarks: string | null;
  measurement: string | null;
  version: number;
  updated_by_name: string | null;
  updated_at: string;
}

async function createInspection(a: DbActor, vin: string, extra: Record<string, unknown> = {}): Promise<string> {
  const result = await rpc<RpcResult & { inspection: { id: string } }>(
    a,
    'create_or_get_inspection',
    [vin, extra.model ?? null, extra.line ?? null, extra.notes ?? null],
  );
  expect(result.ok, `create_or_get_inspection failed: ${result.error_code} ${result.message}`).toBe(true);
  return result.inspection.id;
}

async function getState(a: DbActor, id: string): Promise<{
  ok: boolean;
  error_code?: string;
  inspection: Record<string, unknown>;
  items: Item[];
  activity: Array<Record<string, unknown>>;
}> {
  return rpc(a, 'get_inspection_state', [id]);
}

let adminUid = '';
let admin: DbActor;
let inspectorUid = '';
let inspector: DbActor;
let viewerUid = '';
let viewer: DbActor;
let guestUid = '';
let guest: DbActor;

beforeAll(async () => {
  db = await startDatabase();
  adminUid = await createHost(db, 'admin@example.com', 'Ada Admin');
  admin = await actor(adminUid);
  inspectorUid = await createHost(db, 'inspector@example.com', 'Ivan Inspector');
  inspector = await actor(inspectorUid);
  viewerUid = await createHost(db, 'viewer@example.com', 'Vera Viewer');
  viewer = await actor(viewerUid);
  guestUid = await createAnonUser(db);
  guest = await actor(guestUid);
});

afterAll(async () => {
  await Promise.all(actors.map((a) => a.release()));
  await db.stop();
});

describe('checkpoints seed and roles', () => {
  it('seeds exactly 54 predefined checkpoints and assigns roles', async () => {
    const list = await rpc<RpcResult & { checkpoints: Array<{ code: string; is_active: boolean }> }>(
      inspector,
      'list_checkpoints',
    );
    expect(list.ok).toBe(true);
    expect(list.checkpoints).toHaveLength(54);
    expect(list.checkpoints.every((c) => c.is_active)).toBe(true);

    const roleOf = async (uid: string) =>
      (await db.asAdmin((c) => c.query('select role from public.profiles where id = $1', [uid]))).rows[0].role;
    expect(await roleOf(adminUid)).toBe('admin');
    expect(await roleOf(inspectorUid)).toBe('inspector');
    expect(await roleOf(viewerUid)).toBe('inspector');
    expect(await roleOf(guestUid)).toBe('guest');

    // Promote the third user to viewer and verify admin-only operations.
    const changed = await rpc<{ ok: boolean }>(admin, 'admin_set_user_role', [viewerUid, 'viewer']);
    expect(changed.ok).toBe(true);
    expect(await roleOf(viewerUid)).toBe('viewer');

    const users = await rpc<RpcResult & { users: Array<{ id: string; role: string }> }>(
      admin,
      'admin_list_users',
    );
    expect(users.ok).toBe(true);
    expect(users.users.map((u) => u.role).sort()).toEqual(['admin', 'inspector', 'viewer']);
  });
});

describe('vehicle sheets and checkpoint updates', () => {
  it('creates one 54-checkpoint sheet per VIN and reuses existing VINs', async () => {
    const id = await createInspection(inspector, 'vin-test-001', {
      model: 'Sedan X',
      line: 'Line A',
      notes: 'First unit',
    });
    const state = await getState(inspector, id);
    expect(state.ok).toBe(true);
    expect(state.inspection.vin).toBe('VIN-TEST-001');
    expect(state.items).toHaveLength(54);
    expect(state.items.every((i) => i.status === 'not_checked' && i.version === 1)).toBe(true);

    const again = await rpc<RpcResult & { created: boolean; inspection: { id: string } }>(
      admin,
      'create_or_get_inspection',
      ['VIN-TEST-001', null, null, null],
    );
    expect(again.ok).toBe(true);
    expect(again.created).toBe(false);
    expect(again.inspection.id).toBe(id);

    // Invalid VIN rejected.
    expect(await rpc(inspector, 'create_or_get_inspection', ['!', null, null, null])).toMatchObject({
      ok: false,
      error_code: 'invalid_vin',
    });

    // Viewer cannot create.
    expect(await rpc(viewer, 'create_or_get_inspection', ['VIN-VIEWER-1', null, null, null])).toMatchObject({
      ok: false,
      error_code: 'forbidden',
    });
    // Guest cannot view or create.
    expect(await rpc(guest, 'get_inspection_state', [id])).toMatchObject({ ok: false, error_code: 'forbidden' });
    expect(await rpc(guest, 'list_inspections', [])).toMatchObject({ ok: false, error_code: 'forbidden' });
  });

  it('updates status, remarks and measurement with validation and history', async () => {
    const id = await createInspection(inspector, 'VIN-UPDATE-1');
    const { items } = await getState(inspector, id);
    const target = items[0]!;

    // Mandatory remarks for not_ok / minor_issue.
    expect(
      await rpc(inspector, 'update_inspection_item', [id, target.id, 'not_ok', '   ', null, target.version]),
    ).toMatchObject({ ok: false, error_code: 'remarks_required' });
    expect(
      await rpc(inspector, 'update_inspection_item', [id, target.id, 'minor_issue', null, null, target.version]),
    ).toMatchObject({ ok: false, error_code: 'remarks_required' });

    // Invalid / not_checked status rejected.
    expect(
      await rpc(inspector, 'update_inspection_item', [id, target.id, 'not_checked', 'x', null, target.version]),
    ).toMatchObject({ ok: false, error_code: 'invalid_status' });

    // OK allows optional remarks and measurement.
    const okResult = await rpc<RpcResult & { item: Item }>(inspector, 'update_inspection_item', [
      id,
      target.id,
      'ok',
      '',
      '12.5 mm',
      target.version,
    ]);
    expect(okResult.ok).toBe(true);
    expect(okResult.item.status).toBe('ok');
    expect(okResult.item.remarks).toBeNull();
    expect(okResult.item.measurement).toBe('12.5 mm');
    expect(okResult.item.version).toBe(2);
    expect(okResult.item.updated_by_name).toBe('Ivan Inspector');

    // Not OK requires remarks and succeeds when provided.
    const issue = await rpc<RpcResult & { item: Item }>(inspector, 'update_inspection_item', [
      id,
      target.id,
      'not_ok',
      '  Scratch on panel ',
      '3 mm',
      okResult.item.version,
    ]);
    expect(issue.ok).toBe(true);
    expect(issue.item.remarks).toBe('Scratch on panel');
    expect(issue.item.version).toBe(3);

    // History retains previous states and actor/timestamps.
    const state = await getState(viewer, id);
    expect(state.activity.length).toBeGreaterThanOrEqual(3); // created + two updates
    const updates = state.activity.filter((a) => a.action === 'checkpoint_updated');
    expect(updates).toHaveLength(2);
    const latest = updates[0]!;
    expect(latest.actor_name).toBe('Ivan Inspector');
    expect((latest.old_value as Record<string, unknown>).status).toBe('ok');
    expect((latest.new_value as Record<string, unknown>).status).toBe('not_ok');

    // Viewer can read but not write; admin can write.
    expect(await rpc(viewer, 'update_inspection_item', [id, target.id, 'na', null, null, issue.item.version])).toMatchObject({
      ok: false,
      error_code: 'forbidden',
    });
    const adminUpdate = await rpc<RpcResult & { item: Item }>(admin, 'update_inspection_item', [
      id,
      target.id,
      'na',
      null,
      null,
      issue.item.version,
    ]);
    expect(adminUpdate.ok).toBe(true);
    expect(adminUpdate.item.updated_by_name).toBe('Ada Admin');
  });

  it('detects version conflicts and serializes concurrent same-item writes', async () => {
    const id = await createInspection(inspector, 'VIN-CONFLICT-1');
    const { items } = await getState(inspector, id);
    const target = items[0]!;

    const first = await rpc<RpcResult & { item: Item }>(inspector, 'update_inspection_item', [
      id,
      target.id,
      'ok',
      null,
      null,
      target.version,
    ]);
    expect(first.ok).toBe(true);

    const stale = await rpc<
      RpcResult & { current_item: Item }
    >(admin, 'update_inspection_item', [id, target.id, 'minor_issue', 'Stale change', null, target.version]);
    expect(stale).toMatchObject({ ok: false, error_code: 'version_conflict' });
    expect(stale.current_item.status).toBe('ok');
    expect(stale.current_item.version).toBe(first.item.version);
    expect(stale.current_item.updated_by_name).toBe('Ivan Inspector');

    // Explicit overwrite using the latest version succeeds.
    const retry = await rpc<RpcResult & { item: Item }>(admin, 'update_inspection_item', [
      id,
      target.id,
      'minor_issue',
      'Explicit overwrite',
      null,
      stale.current_item.version,
    ]);
    expect(retry.ok).toBe(true);
    expect(retry.item.version).toBe(stale.current_item.version + 1);

    // Two concurrent writers with the same expected version: exactly one wins.
    const item2 = items[1]!;
    const [a, b] = await Promise.all([
      rpc<RpcResult>(inspector, 'update_inspection_item', [id, item2.id, 'ok', 'A', null, item2.version]),
      rpc<RpcResult>(admin, 'update_inspection_item', [id, item2.id, 'ok', 'B', null, item2.version]),
    ]);
    const successes = [a, b].filter((r) => r.ok);
    const conflicts = [a, b].filter((r) => !r.ok && r.error_code === 'version_conflict');
    expect(successes).toHaveLength(1);
    expect(conflicts).toHaveLength(1);

    // Concurrent updates to different checkpoints of the same vehicle both succeed.
    const item3 = items[2]!;
    const item4 = items[3]!;
    const [c, d] = await Promise.all([
      rpc<RpcResult>(inspector, 'update_inspection_item', [id, item3.id, 'ok', null, 'M1', item3.version]),
      rpc<RpcResult>(admin, 'update_inspection_item', [id, item4.id, 'na', null, null, item4.version]),
    ]);
    expect(c.ok).toBe(true);
    expect(d.ok).toBe(true);
  });
});

describe('dashboard filters, archive, reports and checkpoint admin', () => {
  it('filters vehicles by VIN, checkpoint, status, user and scope', async () => {
    const id = await createInspection(inspector, 'VIN-FILTER-9', { model: 'Truck Z', line: 'Line B' });
    const state = await getState(inspector, id);
    const item = state.items.find((i) => i.checkpoint_code === 'BRAKE_PEDAL')!;
    await rpc(inspector, 'update_inspection_item', [id, item.id, 'not_ok', 'Pedal spongy', '80 mm', item.version]);

    const byVin = await rpc<RpcResult & { inspections: Array<{ vin: string; issue_count?: number }> }>(
      viewer,
      'list_inspections',
      ['active', 'VIN-FILTER-9', null, null, null, null],
    );
    expect(byVin.ok).toBe(true);
    expect(byVin.inspections).toHaveLength(1);
    expect(byVin.inspections[0]!.vin).toBe('VIN-FILTER-9');
    const summary = byVin.inspections[0] as unknown as {
      not_ok_count: number;
      checked_count: number;
      critical_concerns: Array<{ checkpoint_code: string }>;
    };
    expect(summary.not_ok_count).toBe(1);
    expect(summary.checked_count).toBe(1);
    expect(summary.critical_concerns[0]!.checkpoint_code).toBe('BRAKE_PEDAL');

    const byCheckpoint = await rpc<RpcResult & { inspections: unknown[] }>(viewer, 'list_inspections', [
      'active',
      'breathing', // no match
      null,
      null,
      null,
      null,
    ]);
    expect(byCheckpoint.inspections).toHaveLength(0);

    const byCheckpointTitle = await rpc<RpcResult & { inspections: unknown[] }>(viewer, 'list_inspections', [
      'active',
      'Brake pedal',
      null,
      null,
      null,
      null,
    ]);
    expect(byCheckpointTitle.inspections.length).toBeGreaterThanOrEqual(1);

    const byStatus = await rpc<RpcResult & { inspections: Array<{ vin: string }> }>(viewer, 'list_inspections', [
      'active',
      null,
      'not_ok',
      null,
      null,
      null,
    ]);
    expect(byStatus.inspections.map((i) => i.vin)).toContain('VIN-FILTER-9');

    const byUser = await rpc<RpcResult & { inspections: Array<{ vin: string }> }>(viewer, 'list_inspections', [
      'active',
      null,
      null,
      'Ivan',
      null,
      null,
    ]);
    expect(byUser.inspections.map((i) => i.vin)).toContain('VIN-FILTER-9');

    expect(
      await rpc(viewer, 'list_inspections', ['active', null, 'bogus', null, null, null]),
    ).toMatchObject({ ok: false, error_code: 'invalid_filter' });

    // Archive hides from default scope, appears in archived/all.
    const archived = await rpc<{ ok: boolean }>(inspector, 'set_inspection_archived', [id, true]);
    expect(archived.ok).toBe(true);
    const archivedState = await getState(inspector, id);
    expect(
      await rpc(inspector, 'update_inspection_item', [
        id,
        archivedState.items[0]!.id,
        'ok',
        null,
        null,
        archivedState.items[0]!.version,
      ]),
    ).toMatchObject({ ok: false, error_code: 'inspection_archived' });
    expect(
      await rpc(inspector, 'update_inspection_details', [id, 'Blocked', null, null]),
    ).toMatchObject({ ok: false, error_code: 'inspection_archived' });
    const active = await rpc<RpcResult & { inspections: Array<{ id: string }> }>(viewer, 'list_inspections', [
      'active',
      null,
      null,
      null,
      null,
      null,
    ]);
    expect(active.inspections.map((i) => i.id)).not.toContain(id);
    const archivedList = await rpc<RpcResult & { inspections: Array<{ id: string }> }>(viewer, 'list_inspections', [
      'archived',
      null,
      null,
      null,
      null,
      null,
    ]);
    expect(archivedList.inspections.map((i) => i.id)).toContain(id);

    // Activity feed includes the issue update with VIN attached.
    const activity = await rpc<RpcResult & { activity: Array<{ vin: string; action: string }> }>(
      viewer,
      'get_recent_activity',
      [50],
    );
    expect(activity.ok).toBe(true);
    expect(activity.activity.some((a) => a.vin === 'VIN-FILTER-9' && a.action === 'checkpoint_updated')).toBe(true);

    // Restore.
    const restored = await rpc<{ ok: boolean }>(inspector, 'set_inspection_archived', [id, false]);
    expect(restored.ok).toBe(true);

    // Metadata update.
    const details = await rpc<{ ok: boolean; inspection: { model: string } }>(
      inspector,
      'update_inspection_details',
      [id, 'Truck Z2', 'Line C', 'Updated note'],
    );
    expect(details.ok).toBe(true);
    expect(details.inspection.model).toBe('Truck Z2');
  });

  it('admin can add/update/deactivate checkpoints and report data covers vehicles', async () => {
    const id = await createInspection(inspector, 'VIN-ADMIN-1');

    // Inspector cannot manage checkpoints.
    expect(
      await rpc(inspector, 'admin_save_checkpoint', [null, 'EXTRA_1', 'Extra checkpoint', 'desc', 55, true]),
    ).toMatchObject({ ok: false, error_code: 'forbidden' });

    const created = await rpc<RpcResult & { checkpoint: { id: string; code: string } }>(
      admin,
      'admin_save_checkpoint',
      [null, 'EXTRA_CHECK', 'Extra checkpoint', 'Additional check', 55, true],
    );
    expect(created.ok).toBe(true);
    expect(created.checkpoint.code).toBe('EXTRA_CHECK');

    // Existing inspection gets the new checkpoint automatically.
    let state = await getState(inspector, id);
    expect(state.items).toHaveLength(55);
    expect(state.items.some((i) => i.checkpoint_code === 'EXTRA_CHECK')).toBe(true);

    // Duplicate code rejected.
    expect(
      await rpc(admin, 'admin_save_checkpoint', [null, 'EXTRA_CHECK', 'Dup', null, 56, true]),
    ).toMatchObject({ ok: false, error_code: 'checkpoint_code_exists' });

    // Update title and deactivate.
    const updated = await rpc<{ ok: boolean }>(admin, 'admin_save_checkpoint', [
      created.checkpoint.id,
      'EXTRA_CHECK',
      'Extra checkpoint renamed',
      'Updated description',
      55,
      false,
    ]);
    expect(updated.ok).toBe(true);
    state = await getState(inspector, id);
    const item = state.items.find((i) => i.checkpoint_code === 'EXTRA_CHECK')!;
    expect(item.checkpoint_title).toBe('Extra checkpoint renamed');

    // Deactivating keeps existing sheet rows but new vehicles don't get it.
    const newId = await createInspection(inspector, 'VIN-ADMIN-2');
    const newState = await getState(inspector, newId);
    expect(newState.items).toHaveLength(54);
    expect(newState.items.some((i) => i.checkpoint_code === 'EXTRA_CHECK')).toBe(false);

    const deleted = await rpc<{ ok: boolean; is_active: boolean }>(admin, 'admin_delete_checkpoint', [
      created.checkpoint.id,
    ]);
    expect(deleted.ok).toBe(true);
    expect(deleted.is_active).toBe(false);

    // Report data for selected inspection ids.
    const report = await rpc<RpcResult & { inspections: Array<{ vin: string; items: unknown[] }> }>(
      viewer,
      'get_report_data',
      [[newId]],
    );
    expect(report.ok).toBe(true);
    expect(report.inspections).toHaveLength(1);
    expect(report.inspections[0]!.vin).toBe('VIN-ADMIN-2');
    expect(report.inspections[0]!.items).toHaveLength(54);

    // Last admin cannot be demoted.
    expect(await rpc(admin, 'admin_set_user_role', [adminUid, 'inspector'])).toMatchObject({
      ok: false,
      error_code: 'last_admin',
    });
    expect(await rpc(admin, 'admin_set_user_role', [guestUid, 'inspector'])).toMatchObject({
      ok: false,
      error_code: 'user_not_found',
    });
  });

  it('authorizes inspection Realtime channels only for app users', async () => {
    const id = await createInspection(inspector, 'VIN-REALTIME-1');
    const canAccess = async (a: DbActor, topic: string) =>
      (await a.query('select public.can_access_realtime_topic($1) as ok', [topic])).rows[0].ok as boolean;

    expect(await canAccess(inspector, 'inspections:all')).toBe(true);
    expect(await canAccess(viewer, 'inspections:all')).toBe(true);
    expect(await canAccess(inspector, `inspection:${id}`)).toBe(true);
    expect(await canAccess(inspector, `inspection:${randomUUID()}`)).toBe(false);
    expect(await canAccess(guest, 'inspections:all')).toBe(false);
    expect(await canAccess(inspector, 'inspections:other')).toBe(false);

    const anon = await actor(null, 'anon');
    await expect(anon.query('select public.can_access_realtime_topic($1)', ['inspections:all'])).rejects.toThrow(
      /permission denied/i,
    );

    // Legacy session topics remain untouched (no rows for a random session).
    expect(await canAccess(inspector, `session:${randomUUID()}`)).toBe(false);
  });
});

describe('guest participants (name-only access)', () => {
  it('registers by name only, allows full inspector actions, and records the name', async () => {
    const anon = await actor(null, 'anon');

    // Validation failures
    expect(await rpc(anon, 'register_inspection_participant', ['   '])).toMatchObject({
      ok: false,
      error_code: 'invalid_name',
    });

    // Direct table read blocked
    await expect(anon.query('select * from public.inspection_participants')).rejects.toThrow(
      /permission denied/i,
    );

    // Register participant with only a name
    const reg = await rpc<
      RpcResult & {
        token: string;
        participant: { id: string; display_name: string; email: string | null };
      }
    >(anon, 'register_inspection_participant', ['  Maya   Patel  ']);
    expect(reg.ok).toBe(true);
    expect(reg.participant.display_name).toBe('Maya Patel');
    expect(reg.participant.email).toBeNull();
    expect(reg.token.length).toBeGreaterThanOrEqual(32);

    // Guest can create a vehicle (gets 54 checkpoints, records name)
    const created = await rpc<RpcResult & { created: boolean; inspection: { id: string; vin: string; created_by_name: string; created_by_email: string | null } }>(
      anon,
      'guest_create_or_get_inspection',
      ['VIN-GUEST-1', 'EV SUV', 'Line G', 'Guest note', reg.participant.id, reg.token],
    );
    expect(created.ok).toBe(true);
    expect(created.created).toBe(true);
    expect(created.inspection.created_by_name).toBe('Maya Patel');
    expect(created.inspection.created_by_email).toBeNull();

    // Public preview works without token (minimal fields only)
    const preview = await rpc<RpcResult & { inspection: { vin: string; model: string } }>(
      anon,
      'guest_get_inspection_preview',
      [created.inspection.id],
    );
    expect(preview.ok).toBe(true);
    expect(preview.inspection.vin).toBe('VIN-GUEST-1');

    // Wrong token rejected
    expect(
      await rpc(anon, 'guest_get_inspection_state', [created.inspection.id, reg.participant.id, 'bad-token-0000000000']),
    ).toMatchObject({ ok: false, error_code: 'invalid_participant' });

    // Valid token reads full sheet
    const state = await rpc<{ ok: boolean; items: Item[] }>(
      anon,
      'guest_get_inspection_state',
      [created.inspection.id, reg.participant.id, reg.token],
    );
    expect(state.ok).toBe(true);
    expect(state.items).toHaveLength(54);

    // Update checkpoint -> records name
    const target = state.items[0]!;
    const updated = await rpc<RpcResult & { item: Item & { updated_by_email: string | null } }>(
      anon,
      'guest_update_inspection_item',
      [created.inspection.id, target.id, 'minor_issue', 'Small scuff', '2 mm', target.version, reg.participant.id, reg.token],
    );
    expect(updated.ok).toBe(true);
    expect(updated.item.updated_by_name).toBe('Maya Patel');
    expect(updated.item.updated_by_email).toBeNull();

    // Activity and authenticated dashboard see the guest's name
    const authState = await getState(inspector, created.inspection.id);
    expect(authState.ok).toBe(true);
    expect(authState.items[0]!.updated_by_name).toBe('Maya Patel');
    expect(authState.activity.some((a) => a.actor_name === 'Maya Patel' && a.action === 'checkpoint_updated')).toBe(true);

    // Guests can list vehicles (for swipe navigation) and fetch all-VIN report data.
    const list = await rpc<RpcResult & { inspections: Array<{ id: string; vin: string }> }>(
      anon,
      'guest_list_inspections',
      [reg.participant.id, reg.token],
    );
    expect(list.ok).toBe(true);
    expect(list.inspections.some((entry) => entry.id === created.inspection.id)).toBe(true);
    expect(await rpc(anon, 'guest_list_inspections', [reg.participant.id, 'bad-token-0000000000'])).toMatchObject({
      ok: false,
      error_code: 'invalid_participant',
    });

    const report = await rpc<RpcResult & { inspections: Array<{ id: string; items: Item[] }> }>(
      anon,
      'guest_get_report_data',
      [[created.inspection.id], reg.participant.id, reg.token],
    );
    expect(report.ok).toBe(true);
    expect(report.inspections).toHaveLength(1);
    expect(report.inspections[0]!.items).toHaveLength(54);

    // Two people can share a first name — each gets an independent identity.
    const reg2 = await rpc<
      RpcResult & { token: string; participant: { id: string; display_name: string } }
    >(anon, 'register_inspection_participant', ['Maya Patel']);
    expect(reg2.ok).toBe(true);
    expect(reg2.participant.id).not.toBe(reg.participant.id);
    expect(reg2.token).not.toBe(reg.token);
    const originalStillValid = await rpc<{ ok: boolean }>(
      anon,
      'guest_get_inspection_state',
      [created.inspection.id, reg.participant.id, reg.token],
    );
    expect(originalStillValid.ok).toBe(true);
  });
});

describe('permanent inspection delete', () => {
  it('deletes an active inspection, its checkpoints, and its history for admins and inspectors', async () => {
    const id = await createInspection(inspector, 'VIN-DELETE-1');
    const state = await getState(inspector, id);
    const target = state.items[0]!;
    const updated = await rpc<{ ok: boolean }>(inspector, 'update_inspection_item', [
      id,
      target.id,
      'ok',
      null,
      null,
      target.version,
    ]);
    expect(updated.ok).toBe(true);

    const before = await db.asAdmin((c) =>
      c.query(
        `select
           (select count(*)::int from public.inspection_items where inspection_id = $1) as items,
           (select count(*)::int from public.inspection_activity where inspection_id = $1) as activity`,
        [id],
      ),
    );
    expect(before.rows[0].items).toBe(54);
    expect(before.rows[0].activity).toBeGreaterThanOrEqual(2);

    const deleted = await rpc<RpcResult & { inspection_id: string; vin: string }>(
      inspector,
      'delete_inspection',
      [id],
    );
    expect(deleted).toMatchObject({ ok: true, inspection_id: id, vin: 'VIN-DELETE-1' });

    expect(await getState(inspector, id)).toMatchObject({
      ok: false,
      error_code: 'inspection_not_found',
    });
    expect(await rpc(inspector, 'delete_inspection', [id])).toMatchObject({
      ok: false,
      error_code: 'inspection_not_found',
    });

    const after = await db.asAdmin((c) =>
      c.query(
        `select
           (select count(*)::int from public.inspections where id = $1) as inspections,
           (select count(*)::int from public.inspection_items where inspection_id = $1) as items,
           (select count(*)::int from public.inspection_activity where inspection_id = $1) as activity`,
        [id],
      ),
    );
    expect(after.rows[0]).toEqual({ inspections: 0, items: 0, activity: 0 });
  });

  it('enforces permissions, supports guest delete with a valid token, and leaves other inspections intact', async () => {
    const id = await createInspection(inspector, 'VIN-DELETE-2');
    const other = await createInspection(inspector, 'VIN-DELETE-3');

    expect(await rpc(viewer, 'delete_inspection', [id])).toMatchObject({
      ok: false,
      error_code: 'forbidden',
    });
    expect(await rpc(guest, 'delete_inspection', [id])).toMatchObject({
      ok: false,
      error_code: 'forbidden',
    });
    const anon = await actor(null, 'anon');
    await expect(
      anon.query('select public.delete_inspection($1)', [id]),
    ).rejects.toThrow(/permission denied/i);

    const reg = await rpc<
      RpcResult & { token: string; participant: { id: string } }
    >(anon, 'register_inspection_participant', ['Delete Guest']);
    expect(reg.ok).toBe(true);

    expect(
      await rpc(anon, 'guest_delete_inspection', [id, reg.participant.id, 'wrong-token-00000000']),
    ).toMatchObject({ ok: false, error_code: 'invalid_participant' });
    expect(await getState(inspector, id)).toMatchObject({ ok: true });

    const guestDeleted = await rpc<RpcResult & { inspection_id: string; vin: string }>(
      anon,
      'guest_delete_inspection',
      [id, reg.participant.id, reg.token],
    );
    expect(guestDeleted).toMatchObject({ ok: true, inspection_id: id, vin: 'VIN-DELETE-2' });

    expect(await getState(inspector, id)).toMatchObject({
      ok: false,
      error_code: 'inspection_not_found',
    });
    expect(await rpc(anon, 'guest_get_inspection_preview', [id])).toMatchObject({
      ok: false,
      error_code: 'inspection_not_found',
    });
    expect(await getState(inspector, other)).toMatchObject({ ok: true });
  });
});
