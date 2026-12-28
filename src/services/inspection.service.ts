import { AppError } from '@/lib/errors';
import { invokeRpc, rpcErrorDetails, type RpcErrorPayload } from '@/lib/rpc';
import { isUuid } from '@/lib/utils';
import type {
  CheckpointDefinition,
  InspectionActivity,
  InspectionFilters,
  InspectionState,
  InspectionSummary,
  ReportInspection,
  SelectableCheckpointStatus,
  TeamUser,
  UpdateItemResponse,
  UserRole,
} from '@/types/inspection';

const LOAD_FALLBACK = "We couldn't load inspection data. Please try again.";

function assertOk<T extends { ok: boolean }>(
  result: T,
  fallback: string,
): asserts result is T & { ok: true } {
  if (!result.ok) {
    const details = rpcErrorDetails(result as unknown as Partial<RpcErrorPayload>, fallback);
    throw new AppError(details.code, details.message);
  }
}

export async function listInspections(filters: InspectionFilters = {}): Promise<InspectionSummary[]> {
  const result = await invokeRpc<
    { ok: true; inspections: InspectionSummary[] } | RpcErrorPayload
  >(
    'list_inspections',
    {
      p_scope: filters.scope ?? 'active',
      p_search: filters.search?.trim() || null,
      p_status: filters.status || null,
      p_user: filters.user?.trim() || null,
      p_date_from: filters.dateFrom
        ? new Date(`${filters.dateFrom}T00:00:00`).toISOString()
        : null,
      p_date_to: filters.dateTo
        ? new Date(`${filters.dateTo}T23:59:59.999`).toISOString()
        : null,
    },
    LOAD_FALLBACK,
  );
  assertOk(result, LOAD_FALLBACK);
  return result.inspections;
}

export async function createOrGetInspection(input: {
  vin: string;
  model?: string | null;
  productionLine?: string | null;
  notes?: string | null;
}): Promise<{ created: boolean; inspection: InspectionSummary }> {
  const fallback = "We couldn't add this vehicle. Please try again.";
  const result = await invokeRpc<
    | {
        ok: true;
        created: boolean;
        inspection: Pick<
          InspectionSummary,
          | 'id'
          | 'vin'
          | 'model'
          | 'production_line'
          | 'notes'
          | 'is_archived'
          | 'created_by_name'
          | 'state_version'
          | 'created_at'
          | 'updated_at'
        >;
      }
    | RpcErrorPayload
  >(
    'create_or_get_inspection',
    {
      p_vin: input.vin,
      p_model: input.model ?? null,
      p_production_line: input.productionLine ?? null,
      p_notes: input.notes ?? null,
    },
    fallback,
  );
  assertOk(result, fallback);
  return {
    created: result.created,
    inspection: result.inspection as InspectionSummary,
  };
}

export async function getInspectionState(inspectionId: string): Promise<InspectionState> {
  if (!isUuid(inspectionId)) {
    throw new AppError('inspection_not_found', "We couldn't find that inspection.");
  }
  const fallback = "We couldn't load this inspection sheet. Please try again.";
  const result = await invokeRpc<InspectionState | RpcErrorPayload>(
    'get_inspection_state',
    { p_inspection_id: inspectionId },
    fallback,
  );
  assertOk(result, fallback);
  return result;
}

export async function updateInspectionItem(input: {
  inspectionId: string;
  itemId: string;
  status: SelectableCheckpointStatus;
  remarks?: string | null;
  measurement?: string | null;
  expectedVersion: number;
}): Promise<UpdateItemResponse> {
  const fallback = "We couldn't save that checkpoint. Please try again.";
  const result = await invokeRpc<UpdateItemResponse>(
    'update_inspection_item',
    {
      p_inspection_id: input.inspectionId,
      p_item_id: input.itemId,
      p_status: input.status,
      p_remarks: input.remarks ?? null,
      p_measurement: input.measurement ?? null,
      p_expected_version: input.expectedVersion,
    },
    fallback,
  );
  return result;
}

export async function updateInspectionDetails(input: {
  inspectionId: string;
  model?: string | null;
  productionLine?: string | null;
  notes?: string | null;
}): Promise<{ ok: true; inspection: Partial<InspectionSummary> }> {
  const fallback = "We couldn't update vehicle details. Please try again.";
  const result = await invokeRpc<
    { ok: true; inspection: Partial<InspectionSummary> } | RpcErrorPayload
  >(
    'update_inspection_details',
    {
      p_inspection_id: input.inspectionId,
      p_model: input.model ?? null,
      p_production_line: input.productionLine ?? null,
      p_notes: input.notes ?? null,
    },
    fallback,
  );
  assertOk(result, fallback);
  return result;
}

export async function setInspectionArchived(
  inspectionId: string,
  archived: boolean,
): Promise<{ inspectionId: string; isArchived: boolean }> {
  const fallback = "We couldn't update the vehicle status. Please try again.";
  const result = await invokeRpc<
    { ok: true; inspection_id: string; is_archived: boolean } | RpcErrorPayload
  >(
    'set_inspection_archived',
    { p_inspection_id: inspectionId, p_archived: archived },
    fallback,
  );
  assertOk(result, fallback);
  return { inspectionId: result.inspection_id, isArchived: result.is_archived };
}

export async function deleteInspection(
  inspectionId: string,
): Promise<{ inspectionId: string; vin: string }> {
  const fallback = "We couldn't delete this inspection. Please try again.";
  const result = await invokeRpc<
    { ok: true; inspection_id: string; vin: string } | RpcErrorPayload
  >('delete_inspection', { p_inspection_id: inspectionId }, fallback);
  assertOk(result, fallback);
  return { inspectionId: result.inspection_id, vin: result.vin };
}

export async function getRecentActivity(limit = 100): Promise<InspectionActivity[]> {
  const fallback = "We couldn't load recent activity. Please try again.";
  const result = await invokeRpc<
    { ok: true; activity: InspectionActivity[] } | RpcErrorPayload
  >('get_recent_activity', { p_limit: limit }, fallback);
  assertOk(result, fallback);
  return result.activity;
}

export async function listCheckpoints(): Promise<CheckpointDefinition[]> {
  const fallback = "We couldn't load checkpoint definitions. Please try again.";
  const result = await invokeRpc<
    { ok: true; checkpoints: CheckpointDefinition[] } | RpcErrorPayload
  >('list_checkpoints', {}, fallback);
  assertOk(result, fallback);
  return result.checkpoints;
}

export async function adminSaveCheckpoint(input: {
  checkpointId?: string | null;
  code: string;
  title: string;
  description?: string | null;
  displayOrder: number;
  isActive: boolean;
}): Promise<CheckpointDefinition> {
  const fallback = "We couldn't save that checkpoint. Please try again.";
  const result = await invokeRpc<
    { ok: true; checkpoint: CheckpointDefinition } | RpcErrorPayload
  >(
    'admin_save_checkpoint',
    {
      p_checkpoint_id: input.checkpointId ?? null,
      p_code: input.code,
      p_title: input.title,
      p_description: input.description ?? null,
      p_display_order: input.displayOrder,
      p_is_active: input.isActive,
    },
    fallback,
  );
  assertOk(result, fallback);
  return result.checkpoint;
}

export async function adminDeleteCheckpoint(
  checkpointId: string,
): Promise<{ checkpointId: string; isActive: boolean }> {
  const fallback = "We couldn't deactivate that checkpoint. Please try again.";
  const result = await invokeRpc<
    { ok: true; checkpoint_id: string; is_active: boolean } | RpcErrorPayload
  >('admin_delete_checkpoint', { p_checkpoint_id: checkpointId }, fallback);
  assertOk(result, fallback);
  return { checkpointId: result.checkpoint_id, isActive: result.is_active };
}

export async function adminListUsers(): Promise<TeamUser[]> {
  const fallback = "We couldn't load the team list. Please try again.";
  const result = await invokeRpc<{ ok: true; users: TeamUser[] } | RpcErrorPayload>(
    'admin_list_users',
    {},
    fallback,
  );
  assertOk(result, fallback);
  return result.users;
}

export async function adminSetUserRole(userId: string, role: UserRole): Promise<TeamUser> {
  const fallback = "We couldn't update that user's role. Please try again.";
  const result = await invokeRpc<{ ok: true; user: TeamUser } | RpcErrorPayload>(
    'admin_set_user_role',
    { p_user_id: userId, p_role: role },
    fallback,
  );
  assertOk(result, fallback);
  return result.user;
}

export async function getReportData(inspectionIds?: string[]): Promise<{
  generatedAt: string;
  inspections: ReportInspection[];
}> {
  const fallback = "We couldn't build the report data. Please try again.";
  const result = await invokeRpc<
    { ok: true; generated_at: string; inspections: ReportInspection[] } | RpcErrorPayload
  >(
    'get_report_data',
    { p_inspection_ids: inspectionIds && inspectionIds.length > 0 ? inspectionIds : null },
    fallback,
  );
  assertOk(result, fallback);
  return { generatedAt: result.generated_at, inspections: result.inspections };
}
