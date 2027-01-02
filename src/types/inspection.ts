import type { UserRole } from './database';

export type { UserRole };

export type CheckpointStatus = 'not_checked' | 'ok' | 'not_ok' | 'minor_issue' | 'na';
export type SelectableCheckpointStatus = Exclude<CheckpointStatus, 'not_checked'>;

export const CHECKPOINT_STATUSES: CheckpointStatus[] = [
  'not_checked',
  'ok',
  'not_ok',
  'minor_issue',
  'na',
];

export const SELECTABLE_CHECKPOINT_STATUSES: SelectableCheckpointStatus[] = [
  'ok',
  'not_ok',
  'minor_issue',
  'na',
];

export const CHECKPOINT_STATUS_META: Record<
  CheckpointStatus,
  {
    label: string;
    shortLabel: string;
    tone: 'green' | 'red' | 'amber' | 'slate' | 'neutral';
    dotClass: string;
    badgeClass: string;
    selectedButtonClass: string;
    rowClass: string;
    description: string;
  }
> = {
  not_checked: {
    label: 'Not Checked',
    shortLabel: 'Not Checked',
    tone: 'neutral',
    dotClass: 'bg-slate-300',
    badgeClass: 'border-slate-200 bg-slate-50 text-slate-600',
    selectedButtonClass: 'border-slate-400 bg-slate-100 text-slate-700',
    rowClass: '',
    description: 'Initial state — select an inspection outcome.',
  },
  ok: {
    label: 'OK',
    shortLabel: 'OK',
    tone: 'green',
    dotClass: 'bg-emerald-500',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    selectedButtonClass: 'border-emerald-600 bg-emerald-600 text-white shadow-sm',
    rowClass: '',
    description: 'Checkpoint passed.',
  },
  not_ok: {
    label: 'Not OK',
    shortLabel: 'Not OK',
    tone: 'red',
    dotClass: 'bg-red-500',
    badgeClass: 'border-red-200 bg-red-50 text-red-700',
    selectedButtonClass: 'border-red-600 bg-red-600 text-white shadow-sm',
    rowClass: 'bg-red-50/70',
    description: 'Critical failure — remarks are required.',
  },
  minor_issue: {
    label: 'Minor Issue',
    shortLabel: 'Minor',
    tone: 'amber',
    dotClass: 'bg-amber-400',
    badgeClass: 'border-amber-200 bg-amber-50 text-amber-800',
    selectedButtonClass: 'border-amber-500 bg-amber-500 text-white shadow-sm',
    rowClass: 'bg-amber-50/70',
    description: 'Minor issue — remarks are required.',
  },
  na: {
    label: 'NA',
    shortLabel: 'NA',
    tone: 'slate',
    dotClass: 'bg-slate-400',
    badgeClass: 'border-slate-300 bg-slate-100 text-slate-600',
    selectedButtonClass: 'border-slate-600 bg-slate-600 text-white shadow-sm',
    rowClass: '',
    description: 'Not applicable to this vehicle.',
  },
};

export interface CriticalConcern {
  item_id: string;
  checkpoint_id: string;
  checkpoint_code: string;
  checkpoint_title: string;
  status: CheckpointStatus;
  remarks: string | null;
  measurement: string | null;
  updated_by_name: string | null;
  updated_at: string;
}

export interface InspectionSummary {
  id: string;
  vin: string;
  model: string | null;
  production_line: string | null;
  notes: string | null;
  is_archived: boolean;
  created_by: string | null;
  created_by_name: string;
  created_by_email?: string | null;
  state_version: number;
  created_at: string;
  updated_at: string;
  total_checkpoints: number;
  checked_count: number;
  ok_count: number;
  not_ok_count: number;
  minor_issue_count: number;
  na_count: number;
  not_checked_count: number;
  last_updated_by_name: string;
  last_updated_at: string;
  critical_concerns: CriticalConcern[];
}

export interface InspectionInfo {
  id: string;
  vin: string;
  model: string | null;
  production_line: string | null;
  notes: string | null;
  is_archived: boolean;
  created_by: string | null;
  created_by_name: string;
  created_by_email?: string | null;
  state_version: number;
  created_at: string;
  updated_at: string;
  total_checkpoints: number;
  checked_count: number;
  ok_count: number;
  not_ok_count: number;
  minor_issue_count: number;
  na_count: number;
  not_checked_count: number;
}

export interface InspectionItem {
  id: string;
  inspection_id: string;
  checkpoint_id: string;
  checkpoint_code: string;
  checkpoint_title: string;
  checkpoint_description: string | null;
  display_order: number;
  is_checkpoint_active: boolean;
  status: CheckpointStatus;
  remarks: string | null;
  measurement: string | null;
  version: number;
  updated_by: string | null;
  updated_by_name: string | null;
  updated_by_email?: string | null;
  updated_at: string;
  created_at: string;
}

export type InspectionAction =
  | 'vehicle_created'
  | 'vehicle_metadata_updated'
  | 'vehicle_archived'
  | 'vehicle_restored'
  | 'checkpoint_updated'
  | 'checkpoint_added'
  | 'checkpoint_admin_updated';

export interface InspectionActivity {
  id: string;
  inspection_id: string;
  vin?: string;
  model?: string | null;
  item_id: string | null;
  checkpoint_id: string | null;
  checkpoint_code: string | null;
  checkpoint_title: string | null;
  action: InspectionAction;
  actor_id: string | null;
  actor_name: string;
  actor_email?: string | null;
  old_value: Record<string, unknown> | null;
  new_value: Record<string, unknown> | null;
  created_at: string;
}

export interface InspectionState {
  ok: true;
  inspection: InspectionInfo;
  items: InspectionItem[];
  activity: InspectionActivity[];
  server_time: string;
}

export interface CheckpointDefinition {
  id: string;
  code: string;
  title: string;
  description: string | null;
  display_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  inspection_count?: number;
  checked_count?: number;
}

export interface TeamUser {
  id: string;
  display_name: string;
  role: UserRole;
  created_at: string;
  updated_at: string;
}

export type InspectionScope = 'active' | 'archived' | 'all';

export interface InspectionFilters {
  scope?: InspectionScope;
  search?: string;
  status?: CheckpointStatus | '';
  user?: string;
  dateFrom?: string;
  dateTo?: string;
}

export interface ReportInspection extends Omit<InspectionInfo, 'created_by'> {
  items: Array<
    Pick<
      InspectionItem,
      | 'id'
      | 'checkpoint_id'
      | 'checkpoint_code'
      | 'checkpoint_title'
      | 'checkpoint_description'
      | 'display_order'
      | 'status'
      | 'remarks'
      | 'measurement'
      | 'version'
      | 'updated_by_name'
      | 'updated_at'
      | 'created_at'
    >
  >;
}

export type UpdateItemResponse =
  | {
      ok: true;
      unchanged?: boolean;
      item: InspectionItem;
      inspection_state_version?: number;
    }
  | {
      ok: false;
      error_code: string;
      message: string;
      current_item?: InspectionItem;
    };

export const INSPECTION_EVENTS = [
  'checkpoint_updated',
  'vehicle_created',
  'vehicle_updated',
  'vehicle_deleted',
  'checkpoints_changed',
] as const;

export type InspectionEventName = (typeof INSPECTION_EVENTS)[number];

export interface InspectionParticipantIdentity {
  id: string;
  displayName: string;
  /** Legacy optional email; new name-only participants store `null`. */
  email?: string | null;
  token: string;
}

export interface InspectionPreview {
  id: string;
  vin: string;
  model: string | null;
  production_line: string | null;
  is_archived: boolean;
}

export interface InspectionRealtimeHint {
  type: string;
  event?: InspectionEventName;
  inspectionId?: string;
  itemId?: string;
  actorName?: string;
  status?: string;
  checkpointTitle?: string;
}
