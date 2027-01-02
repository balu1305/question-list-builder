import { STORAGE_KEYS } from '@/lib/constants';
import { AppError } from '@/lib/errors';
import { invokeRpc, rpcErrorDetails, type RpcErrorPayload } from '@/lib/rpc';
import { isUuid } from '@/lib/utils';
import { validateProfileName } from '@/lib/validators';
import type {
  InspectionParticipantIdentity,
  InspectionPreview,
  InspectionState,
  InspectionSummary,
  ReportInspection,
  SelectableCheckpointStatus,
  UpdateItemResponse,
} from '@/types/inspection';

/* -------------------------------------------------------------------------- */
/* Local storage persistence                                                  */
/* -------------------------------------------------------------------------- */

function isValidIdentity(value: unknown): value is InspectionParticipantIdentity {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.id === 'string' &&
    isUuid(candidate.id) &&
    typeof candidate.displayName === 'string' &&
    candidate.displayName.trim().length > 0 &&
    (candidate.email === undefined ||
      candidate.email === null ||
      typeof candidate.email === 'string') &&
    typeof candidate.token === 'string' &&
    candidate.token.length >= 16
  );
}

export function getStoredInspectionParticipant(): InspectionParticipantIdentity | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.inspectionParticipant);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isValidIdentity(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function saveInspectionParticipant(identity: InspectionParticipantIdentity): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      STORAGE_KEYS.inspectionParticipant,
      JSON.stringify(identity),
    );
  } catch {
    // Storage may be unavailable (private browsing / quota); in-memory state still works.
  }
}

export function clearInspectionParticipant(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(STORAGE_KEYS.inspectionParticipant);
  } catch {
    // Ignore storage errors.
  }
}

/* -------------------------------------------------------------------------- */
/* Guest participant RPCs                                                     */
/* -------------------------------------------------------------------------- */

function assertOk<T extends { ok: boolean }>(
  result: T,
  fallback: string,
): asserts result is T & { ok: true } {
  if (!result.ok) {
    const details = rpcErrorDetails(result as unknown as Partial<RpcErrorPayload>, fallback);
    throw new AppError(details.code, details.message);
  }
}

export async function registerInspectionParticipant(input: {
  name: string;
}): Promise<InspectionParticipantIdentity> {
  const nameCheck = validateProfileName(input.name);
  if (nameCheck.error) throw new AppError('invalid_name', nameCheck.error);

  const fallback = "We couldn't save your details. Please try again.";
  const result = await invokeRpc<
    | {
        ok: true;
        token: string;
        participant: {
          id: string;
          display_name: string;
          email?: string | null;
          created_at: string;
          last_seen_at: string;
        };
      }
    | RpcErrorPayload
  >(
    'register_inspection_participant',
    {
      p_name: nameCheck.value,
    },
    fallback,
  );
  assertOk(result, fallback);

  const identity: InspectionParticipantIdentity = {
    id: result.participant.id,
    displayName: result.participant.display_name,
    email: result.participant.email ?? null,
    token: result.token,
  };
  saveInspectionParticipant(identity);
  return identity;
}

export async function guestGetInspectionPreview(
  inspectionId: string,
): Promise<InspectionPreview> {
  if (!isUuid(inspectionId)) {
    throw new AppError('inspection_not_found', "We couldn't find that inspection.");
  }
  const fallback = "We couldn't load this inspection. Please check the link and try again.";
  const result = await invokeRpc<
    { ok: true; inspection: InspectionPreview } | RpcErrorPayload
  >('guest_get_inspection_preview', { p_inspection_id: inspectionId }, fallback);
  assertOk(result, fallback);
  return result.inspection;
}

export async function guestListInspections(
  participant: InspectionParticipantIdentity,
): Promise<InspectionSummary[]> {
  const fallback = "We couldn't load the vehicle list. Please try again.";
  const result = await invokeRpc<
    { ok: true; inspections: InspectionSummary[] } | RpcErrorPayload
  >(
    'guest_list_inspections',
    {
      p_participant_id: participant.id,
      p_token: participant.token,
    },
    fallback,
  );
  assertOk(result, fallback);
  return result.inspections;
}

export async function guestGetReportData(
  participant: InspectionParticipantIdentity,
  inspectionIds?: string[],
): Promise<{ generatedAt: string; inspections: ReportInspection[] }> {
  const fallback = "We couldn't build the report data. Please try again.";
  const result = await invokeRpc<
    { ok: true; generated_at: string; inspections: ReportInspection[] } | RpcErrorPayload
  >(
    'guest_get_report_data',
    {
      p_inspection_ids:
        inspectionIds && inspectionIds.length > 0 ? inspectionIds : null,
      p_participant_id: participant.id,
      p_token: participant.token,
    },
    fallback,
  );
  assertOk(result, fallback);
  return { generatedAt: result.generated_at, inspections: result.inspections };
}

export async function guestGetInspectionState(
  inspectionId: string,
  participant: InspectionParticipantIdentity,
): Promise<InspectionState> {
  if (!isUuid(inspectionId)) {
    throw new AppError('inspection_not_found', "We couldn't find that inspection.");
  }
  const fallback = "We couldn't load this inspection sheet. Please try again.";
  const result = await invokeRpc<InspectionState | RpcErrorPayload>(
    'guest_get_inspection_state',
    {
      p_inspection_id: inspectionId,
      p_participant_id: participant.id,
      p_token: participant.token,
    },
    fallback,
  );
  assertOk(result, fallback);
  return result;
}

export async function guestUpdateInspectionItem(
  input: {
    inspectionId: string;
    itemId: string;
    status: SelectableCheckpointStatus;
    remarks?: string | null;
    measurement?: string | null;
    expectedVersion: number;
  },
  participant: InspectionParticipantIdentity,
): Promise<UpdateItemResponse> {
  const fallback = "We couldn't save that checkpoint. Please try again.";
  return invokeRpc<UpdateItemResponse>(
    'guest_update_inspection_item',
    {
      p_inspection_id: input.inspectionId,
      p_item_id: input.itemId,
      p_status: input.status,
      p_remarks: input.remarks ?? null,
      p_measurement: input.measurement ?? null,
      p_expected_version: input.expectedVersion,
      p_participant_id: participant.id,
      p_token: participant.token,
    },
    fallback,
  );
}

export async function guestCreateOrGetInspection(
  input: {
    vin: string;
    model?: string | null;
    productionLine?: string | null;
    notes?: string | null;
  },
  participant: InspectionParticipantIdentity,
): Promise<{ created: boolean; inspection: InspectionSummary }> {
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
          | 'created_by_email'
          | 'state_version'
          | 'created_at'
          | 'updated_at'
        >;
      }
    | RpcErrorPayload
  >(
    'guest_create_or_get_inspection',
    {
      p_vin: input.vin,
      p_model: input.model ?? null,
      p_production_line: input.productionLine ?? null,
      p_notes: input.notes ?? null,
      p_participant_id: participant.id,
      p_token: participant.token,
    },
    fallback,
  );
  assertOk(result, fallback);
  return {
    created: result.created,
    inspection: result.inspection as InspectionSummary,
  };
}

export async function guestUpdateInspectionDetails(
  input: {
    inspectionId: string;
    model?: string | null;
    productionLine?: string | null;
    notes?: string | null;
  },
  participant: InspectionParticipantIdentity,
): Promise<{ ok: true; inspection: Partial<InspectionSummary> }> {
  const fallback = "We couldn't update vehicle details. Please try again.";
  const result = await invokeRpc<
    { ok: true; inspection: Partial<InspectionSummary> } | RpcErrorPayload
  >(
    'guest_update_inspection_details',
    {
      p_inspection_id: input.inspectionId,
      p_model: input.model ?? null,
      p_production_line: input.productionLine ?? null,
      p_notes: input.notes ?? null,
      p_participant_id: participant.id,
      p_token: participant.token,
    },
    fallback,
  );
  assertOk(result, fallback);
  return result;
}

export async function guestSetInspectionArchived(
  inspectionId: string,
  archived: boolean,
  participant: InspectionParticipantIdentity,
): Promise<{ inspectionId: string; isArchived: boolean }> {
  const fallback = "We couldn't update the vehicle status. Please try again.";
  const result = await invokeRpc<
    { ok: true; inspection_id: string; is_archived: boolean } | RpcErrorPayload
  >(
    'guest_set_inspection_archived',
    {
      p_inspection_id: inspectionId,
      p_archived: archived,
      p_participant_id: participant.id,
      p_token: participant.token,
    },
    fallback,
  );
  assertOk(result, fallback);
  return { inspectionId: result.inspection_id, isArchived: result.is_archived };
}

export async function guestDeleteInspection(
  inspectionId: string,
  participant: InspectionParticipantIdentity,
): Promise<{ inspectionId: string; vin: string }> {
  const fallback = "We couldn't delete this inspection. Please try again.";
  const result = await invokeRpc<
    { ok: true; inspection_id: string; vin: string } | RpcErrorPayload
  >(
    'guest_delete_inspection',
    {
      p_inspection_id: inspectionId,
      p_participant_id: participant.id,
      p_token: participant.token,
    },
    fallback,
  );
  assertOk(result, fallback);
  return { inspectionId: result.inspection_id, vin: result.vin };
}
