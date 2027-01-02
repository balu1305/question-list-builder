import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type TouchEvent,
} from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  History,
  Pencil,
  RotateCcw,
  Save,
  RefreshCw,
  Share2,
  Trash2,
} from 'lucide-react';
import { Alert } from '@/components/common/Alert';
import { Button } from '@/components/common/Button';
import { Card } from '@/components/common/Card';
import { CopyButton } from '@/components/common/CopyButton';
import { EmptyState } from '@/components/common/EmptyState';
import { FormField } from '@/components/common/FormField';
import { Input } from '@/components/common/Input';
import { Modal } from '@/components/common/Modal';
import { ProgressBar } from '@/components/common/ProgressBar';
import { FullPageLoader, Spinner } from '@/components/common/Spinner';
import { Textarea } from '@/components/common/Textarea';
import { useToast } from '@/components/common/toast-context';
import { ActivityFeed } from '@/components/inspection/ActivityFeed';
import { ConnectionPill } from '@/components/inspection/ConnectionPill';
import { StatusBadge } from '@/components/inspection/StatusBadge';
import { StatusSelector } from '@/components/inspection/StatusSelector';
import { useAuth } from '@/hooks/useAuth';
import { useRealtimeInspections } from '@/hooks/useRealtimeInspections';
import { AppError, getErrorMessage } from '@/lib/errors';
import {
  progressPercent,
  requiresRemarks,
  validateCheckpointDraft,
} from '@/lib/inspection-utils';
import { cn, formatDateTime } from '@/lib/utils';
import {
  deleteInspection,
  getInspectionState,
  getReportData,
  listInspections,
  setInspectionArchived,
  updateInspectionDetails,
  updateInspectionItem,
} from '@/services/inspection.service';
import {
  guestDeleteInspection,
  guestGetInspectionState,
  guestGetReportData,
  guestListInspections,
  guestSetInspectionArchived,
  guestUpdateInspectionDetails,
  guestUpdateInspectionItem,
} from '@/services/inspection-participant.service';
import {
  exportConsolidatedExcel,
  exportIndividualExcel,
  exportIndividualPdf,
} from '@/services/inspection-export.service';
import {
  CHECKPOINT_STATUS_META,
  type CheckpointStatus,
  type InspectionActivity,
  type InspectionInfo,
  type InspectionItem,
  type InspectionParticipantIdentity,
  type InspectionState,
  type InspectionSummary,
  type SelectableCheckpointStatus,
} from '@/types/inspection';

interface DraftValues {
  status: CheckpointStatus;
  remarks: string;
  measurement: string;
  /** Server item version this local draft was based on (for conflict detection). */
  baseVersion: number;
}

type RowSaveStatus = 'idle' | 'saving' | 'saved' | 'error';

interface RowState {
  status: RowSaveStatus;
  message?: string;
  pending?: boolean;
}

interface ConflictState {
  itemId: string;
  serverItem: InspectionItem;
  localDraft: DraftValues;
  message: string;
}

function draftFromItem(item: InspectionItem): DraftValues {
  return {
    status: item.status,
    remarks: item.remarks ?? '',
    measurement: item.measurement ?? '',
    baseVersion: item.version,
  };
}

function normalizeForCompare(draft: DraftValues): {
  status: CheckpointStatus;
  remarks: string;
  measurement: string;
} {
  return {
    status: draft.status,
    remarks: draft.remarks.trim(),
    measurement: draft.measurement.trim(),
  };
}

function draftChanged(draft: DraftValues, item: InspectionItem): boolean {
  const normalized = normalizeForCompare(draft);
  return (
    normalized.status !== item.status ||
    normalized.remarks !== (item.remarks ?? '') ||
    normalized.measurement !== (item.measurement ?? '')
  );
}

function applyCounts(inspection: InspectionInfo, items: InspectionItem[]): InspectionInfo {
  const counts = {
    total_checkpoints: items.length,
    checked_count: 0,
    ok_count: 0,
    not_ok_count: 0,
    minor_issue_count: 0,
    na_count: 0,
    not_checked_count: 0,
  };
  for (const item of items) {
    if (item.status === 'ok') counts.ok_count += 1;
    else if (item.status === 'not_ok') counts.not_ok_count += 1;
    else if (item.status === 'minor_issue') counts.minor_issue_count += 1;
    else if (item.status === 'na') counts.na_count += 1;
    else counts.not_checked_count += 1;
    if (item.status !== 'not_checked') counts.checked_count += 1;
  }
  return { ...inspection, ...counts };
}

function mergeItemResponse(existing: InspectionItem, incoming: Partial<InspectionItem>): InspectionItem {
  return {
    ...existing,
    ...incoming,
    id: existing.id,
    inspection_id: existing.inspection_id,
    checkpoint_id: incoming.checkpoint_id ?? existing.checkpoint_id,
    checkpoint_code: incoming.checkpoint_code ?? existing.checkpoint_code,
    checkpoint_title: incoming.checkpoint_title ?? existing.checkpoint_title,
  };
}

export function InspectionDetailPage({
  guestParticipant = null,
  onInvalidParticipant,
}: {
  guestParticipant?: InspectionParticipantIdentity | null;
  onInvalidParticipant?: () => void;
} = {}) {
  const { id: inspectionId } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { role, canEdit: authCanEdit } = useAuth();
  const isGuest = Boolean(guestParticipant);
  const roleCanEdit = isGuest ? true : authCanEdit;
  const { success: toastSuccess, error: toastError, info: toastInfo } = useToast();

  const onInvalidParticipantRef = useRef(onInvalidParticipant);
  useEffect(() => {
    onInvalidParticipantRef.current = onInvalidParticipant;
  }, [onInvalidParticipant]);

  const fetchState = useCallback(
    (targetId: string) =>
      guestParticipant
        ? guestGetInspectionState(targetId, guestParticipant)
        : getInspectionState(targetId),
    [guestParticipant],
  );

  const shareUrl =
    typeof window !== 'undefined' && inspectionId
      ? `${window.location.origin}/inspections/${inspectionId}`
      : '';

  const [inspection, setInspection] = useState<InspectionInfo | null>(null);
  const [items, setItems] = useState<InspectionItem[]>([]);
  const [activity, setActivity] = useState<InspectionActivity[]>([]);
  const [drafts, setDrafts] = useState<Record<string, DraftValues>>({});
  const [rowStates, setRowStates] = useState<Record<string, RowState>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [historyItem, setHistoryItem] = useState<InspectionItem | null>(null);
  const [activeTab, setActiveTab] = useState<'sheet' | 'activity'>('sheet');
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detailsSaving, setDetailsSaving] = useState(false);
  const [detailsError, setDetailsError] = useState<string | null>(null);
  const [detailModel, setDetailModel] = useState('');
  const [detailLine, setDetailLine] = useState('');
  const [detailNotes, setDetailNotes] = useState('');
  const [archiveTarget, setArchiveTarget] = useState<boolean | null>(null);
  const [archiving, setArchiving] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState<'excel' | 'pdf' | 'all-excel' | null>(null);
  const [filterText, setFilterText] = useState('');
  const [showIssuesOnly, setShowIssuesOnly] = useState(false);
  const [statusFilter, setStatusFilter] = useState<CheckpointStatus | null>(null);
  const [vehicleList, setVehicleList] = useState<InspectionSummary[]>([]);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const itemsRef = useRef<InspectionItem[]>([]);
  const draftsRef = useRef<Record<string, DraftValues>>({});
  const rowStatesRef = useRef<Record<string, RowState>>({});
  const timersRef = useRef<Map<string, number>>(new Map());
  const savingRef = useRef<Set<string>>(new Set());
  const pendingSaveRef = useRef<Set<string>>(new Set());
  const inspectionRef = useRef<InspectionInfo | null>(null);
  const activityRef = useRef<InspectionActivity[]>([]);
  const conflictRef = useRef<ConflictState | null>(null);
  const refreshSeqRef = useRef(0);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);
  useEffect(() => {
    draftsRef.current = drafts;
  }, [drafts]);
  useEffect(() => {
    rowStatesRef.current = rowStates;
  }, [rowStates]);
  useEffect(() => {
    inspectionRef.current = inspection;
  }, [inspection]);
  useEffect(() => {
    activityRef.current = activity;
  }, [activity]);
  useEffect(() => {
    conflictRef.current = conflict;
  }, [conflict]);

  const canEdit = roleCanEdit && Boolean(inspection) && !inspection?.is_archived;

  const clearTimer = useCallback((itemId: string) => {
    const timer = timersRef.current.get(itemId);
    if (timer) {
      window.clearTimeout(timer);
      timersRef.current.delete(itemId);
    }
  }, []);

  const setRowState = useCallback((itemId: string, state: RowState) => {
    setRowStates((current) => ({ ...current, [itemId]: state }));
  }, []);

  const applyIncomingState = useCallback(
    (state: InspectionState, options: { overwriteDrafts?: boolean } = {}) => {
      const existingById = new Map(itemsRef.current.map((item) => [item.id, item]));
      const incomingById = new Map(state.items.map((item) => [item.id, item]));

      // Never roll an individual checkpoint back to an older server version,
      // even if another checkpoint in the snapshot is newer.
      const mergedItems: InspectionItem[] = [];
      for (const incoming of state.items) {
        const existing = existingById.get(incoming.id);
        mergedItems.push(existing && existing.version > incoming.version ? existing : incoming);
      }
      for (const existing of itemsRef.current) {
        if (!incomingById.has(existing.id)) mergedItems.push(existing);
      }
      mergedItems.sort((a, b) => a.display_order - b.display_order);

      const nextDrafts: Record<string, DraftValues> = {};
      for (const item of mergedItems) {
        const localDraft = draftsRef.current[item.id];
        const existingServerItem = existingById.get(item.id);
        const hasLocalEdits =
          localDraft && existingServerItem ? draftChanged(localDraft, existingServerItem) : false;
        if (!options.overwriteDrafts && localDraft && hasLocalEdits && !conflictRef.current) {
          nextDrafts[item.id] = localDraft;
        } else {
          nextDrafts[item.id] = draftFromItem(item);
        }
      }

      const currentInspection = inspectionRef.current;
      const baseInspection =
        currentInspection &&
        currentInspection.id === state.inspection.id &&
        currentInspection.state_version > state.inspection.state_version
          ? currentInspection
          : state.inspection;
      const nextInspection = applyCounts(baseInspection, mergedItems);
      if (
        currentInspection &&
        currentInspection.id === state.inspection.id &&
        currentInspection.state_version > nextInspection.state_version
      ) {
        nextInspection.state_version = currentInspection.state_version;
      }
      setInspection(nextInspection);
      inspectionRef.current = nextInspection;
      setItems(mergedItems);
      itemsRef.current = mergedItems;
      setActivity(state.activity);
      activityRef.current = state.activity;
      setDrafts(nextDrafts);
      draftsRef.current = nextDrafts;
    },
    [],
  );

  const refreshState = useCallback(
    async (
      targetId: string,
      options: { silent?: boolean; overwriteDrafts?: boolean } = {},
    ) => {
      if (!options.silent) setLoading(true);
      else setRefreshing(true);
      const seq = ++refreshSeqRef.current;
      try {
        const state = await fetchState(targetId);
        if (seq !== refreshSeqRef.current) return;
        applyIncomingState(state, { overwriteDrafts: options.overwriteDrafts });
        setLoadError(null);
      } catch (caught) {
        if (caught instanceof AppError && caught.code === 'invalid_participant') {
          onInvalidParticipantRef.current?.();
          return;
        }
        if (caught instanceof AppError && caught.code === 'inspection_not_found') {
          clearTimeoutAllTimers();
          setInspection(null);
          inspectionRef.current = null;
          setItems([]);
          setActivity([]);
          setLoadError('This inspection was deleted or is no longer available.');
          return;
        }
        const message = getErrorMessage(
          caught,
          "We couldn't load this inspection sheet. Please try again.",
        );
        if (!options.silent) setLoadError(message);
        else toastError(message);
      } finally {
        if (seq === refreshSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [applyIncomingState, fetchState, toastError],
  );

  useEffect(() => {
    if (!inspectionId) return undefined;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      clearTimeoutAllTimers();
      setInspection(null);
      setItems([]);
      setActivity([]);
      setDrafts({});
      setRowStates({});
      setConflict(null);
      setHistoryItem(null);
      setArchiveTarget(null);
      setDeleteOpen(false);
      setActiveTab('sheet');
      setFilterText('');
      setShowIssuesOnly(false);
      setStatusFilter(null);
      void refreshState(inspectionId);
    });
    return () => {
      active = false;
    };
  }, [inspectionId, refreshState]);

  // Load sibling vehicles so the sheet can swipe / step between vehicles.
  useEffect(() => {
    let active = true;
    void Promise.resolve()
      .then(() =>
        guestParticipant
          ? guestListInspections(guestParticipant)
          : listInspections({ scope: 'all' }),
      )
      .then((list) => {
        if (active) setVehicleList(Array.isArray(list) ? list : []);
      })
      .catch((caught) => {
        if (!active) return;
        if (caught instanceof AppError && caught.code === 'invalid_participant') {
          onInvalidParticipantRef.current?.();
        }
      });
    return () => {
      active = false;
    };
  }, [guestParticipant]);

  function clearTimeoutAllTimers() {
    for (const timer of timersRef.current.values()) window.clearTimeout(timer);
    timersRef.current.clear();
    savingRef.current.clear();
    pendingSaveRef.current.clear();
  }

  const refreshActivityOnly = useCallback(
    async (targetId: string) => {
      try {
        const state = await fetchState(targetId);
        setActivity(state.activity);
        activityRef.current = state.activity;
      } catch {
        // Silent; the next realtime hint or manual refresh will reconcile history.
      }
    },
    [fetchState],
  );

  const saveItem = useCallback(
    async (
      itemId: string,
      options: { overrideDraft?: DraftValues; overrideVersion?: number; force?: boolean } = {},
    ) => {
      const targetId = inspectionId;
      if (!targetId || !canEdit) return;
      if (conflictRef.current) return;
      const currentInspection = inspectionRef.current;
      if (!currentInspection || currentInspection.is_archived) return;

      const item = itemsRef.current.find((entry) => entry.id === itemId);
      const draft = options.overrideDraft ?? draftsRef.current[itemId];
      if (!item || !draft) return;

      if (savingRef.current.has(itemId)) {
        pendingSaveRef.current.add(itemId);
        return;
      }

      if (draft.status === 'not_checked') {
        setRowState(itemId, { status: 'idle' });
        return;
      }

      const validationError = validateCheckpointDraft(draft);
      if (validationError) {
        setRowState(itemId, { status: 'error', message: validationError });
        return;
      }

      if (!options.force && !options.overrideVersion && !draftChanged(draft, item)) {
        setRowState(itemId, { status: 'idle' });
        return;
      }

      savingRef.current.add(itemId);
      setRowState(itemId, { status: 'saving' });

      try {
        const updatePayload = {
          inspectionId: targetId,
          itemId,
          status: draft.status as SelectableCheckpointStatus,
          remarks: draft.remarks,
          measurement: draft.measurement,
          expectedVersion: options.overrideVersion ?? draft.baseVersion,
        };
        const response = guestParticipant
          ? await guestUpdateInspectionItem(updatePayload, guestParticipant)
          : await updateInspectionItem(updatePayload);

        if (response.ok) {
          const latestItem =
            itemsRef.current.find((entry) => entry.id === itemId) ?? item;
          const merged = mergeItemResponse(latestItem, response.item);
          const nextItems = itemsRef.current.map((entry) =>
            entry.id === itemId ? merged : entry,
          );
          itemsRef.current = nextItems;
          setItems(nextItems);
          if (inspectionRef.current) {
            const nextInspection = applyCounts(inspectionRef.current, nextItems);
            if (typeof response.inspection_state_version === 'number') {
              nextInspection.state_version = Math.max(
                nextInspection.state_version,
                response.inspection_state_version,
              );
            }
            if (merged.updated_at && merged.updated_at > nextInspection.updated_at) {
              nextInspection.updated_at = merged.updated_at;
            }
            inspectionRef.current = nextInspection;
            setInspection(nextInspection);
          }

          const latestDraft = draftsRef.current[itemId];
          const savedSnapshot = normalizeForCompare(draft);
          const latestSnapshot = latestDraft ? normalizeForCompare(latestDraft) : null;
          const hasNewerLocalEdits = Boolean(
            latestDraft &&
              latestSnapshot &&
              (latestSnapshot.status !== savedSnapshot.status ||
                latestSnapshot.remarks !== savedSnapshot.remarks ||
                latestSnapshot.measurement !== savedSnapshot.measurement),
          );
          const syncedDraft: DraftValues = hasNewerLocalEdits
            ? // Newer local edits arrived while saving: keep them, but rebase their
              // expected version on the save we just completed.
              { ...latestDraft!, baseVersion: merged.version }
            : // Saved values are authoritative — and advance the draft's base version.
              draftFromItem(merged);
          const nextDrafts = { ...draftsRef.current, [itemId]: syncedDraft };
          draftsRef.current = nextDrafts;
          setDrafts(nextDrafts);

          setRowState(
            itemId,
            hasNewerLocalEdits
              ? { status: 'idle', pending: true }
              : {
                  status: 'saved',
                  message: response.unchanged ? 'No changes to save' : 'Saved',
                },
          );
          void refreshActivityOnly(targetId);
        } else if (response.error_code === 'version_conflict' && response.current_item) {
          const latestItem =
            itemsRef.current.find((entry) => entry.id === itemId) ?? item;
          const serverItem = mergeItemResponse(latestItem, response.current_item);
          const nextItems = itemsRef.current.map((entry) =>
            entry.id === itemId ? serverItem : entry,
          );
          itemsRef.current = nextItems;
          setItems(nextItems);
          if (inspectionRef.current) {
            const nextInspection = applyCounts(inspectionRef.current, nextItems);
            inspectionRef.current = nextInspection;
            setInspection(nextInspection);
          }
          clearTimer(itemId);
          pendingSaveRef.current.delete(itemId);
          // Preserve any edits typed while the conflicting save was in flight.
          const latestDraft = draftsRef.current[itemId] ?? draft;
          const nextConflict: ConflictState = {
            itemId,
            serverItem,
            localDraft: latestDraft,
            message: response.message,
          };
          conflictRef.current = nextConflict;
          setConflict(nextConflict);
          setRowState(itemId, {
            status: 'error',
            message: 'Conflict detected — review the latest value',
          });
        } else if (response.error_code === 'invalid_participant') {
          onInvalidParticipantRef.current?.();
          return;
        } else {
          setRowState(itemId, {
            status: 'error',
            message: response.message || "We couldn't save this checkpoint.",
          });
        }
      } catch (caught) {
        setRowState(itemId, {
          status: 'error',
          message: getErrorMessage(caught, "We couldn't save this checkpoint. Please try again."),
        });
      } finally {
        savingRef.current.delete(itemId);
        if (pendingSaveRef.current.has(itemId)) {
          pendingSaveRef.current.delete(itemId);
          clearTimer(itemId);
          const stillExists = itemsRef.current.some((entry) => entry.id === itemId);
          if (stillExists && !conflictRef.current) {
            void saveItem(itemId);
          }
        }
      }
    },
    [inspectionId, canEdit, guestParticipant, refreshActivityOnly, setRowState, clearTimer],
  );

  const scheduleSave = useCallback(
    (itemId: string, delay = 700) => {
      clearTimer(itemId);
      const timer = window.setTimeout(() => {
        timersRef.current.delete(itemId);
        void saveItem(itemId);
      }, delay);
      timersRef.current.set(itemId, timer);
    },
    [clearTimer, saveItem],
  );

  const handleDraftChange = useCallback(
    (item: InspectionItem, patch: Partial<DraftValues>, options: { immediate?: boolean } = {}) => {
      if (!canEdit) return;
      const previous = draftsRef.current[item.id] ?? draftFromItem(item);
      const nextDraft: DraftValues = { ...previous, ...patch };
      const nextDrafts = { ...draftsRef.current, [item.id]: nextDraft };
      draftsRef.current = nextDrafts;
      setDrafts(nextDrafts);

      if (nextDraft.status === 'not_checked') {
        setRowState(item.id, { status: 'idle' });
        return;
      }

      if (requiresRemarks(nextDraft.status) && nextDraft.remarks.trim().length === 0) {
        clearTimer(item.id);
        setRowState(item.id, {
          status: 'error',
          message: 'Remarks are required for Not OK and Minor Issue.',
        });
        return;
      }

      const validationError = validateCheckpointDraft(nextDraft);
      if (validationError) {
        clearTimer(item.id);
        setRowState(item.id, { status: 'error', message: validationError });
        return;
      }

      if (!draftChanged(nextDraft, item)) {
        clearTimer(item.id);
        setRowState(item.id, { status: 'idle' });
        return;
      }

      setRowState(item.id, { status: 'idle', pending: true });
      if (options.immediate) {
        clearTimer(item.id);
        void saveItem(item.id);
      } else {
        scheduleSave(item.id, 700);
      }
    },
    [canEdit, clearTimer, saveItem, scheduleSave, setRowState],
  );

  const handleBlur = useCallback(
    (item: InspectionItem) => {
      if (!canEdit) return;
      const draft = draftsRef.current[item.id];
      if (!draft || draft.status === 'not_checked') return;
      if (requiresRemarks(draft.status) && draft.remarks.trim().length === 0) return;
      if (draftChanged(draft, item)) {
        clearTimer(item.id);
        void saveItem(item.id);
      }
    },
    [canEdit, clearTimer, saveItem],
  );

  const handleConflictKeepLatest = useCallback(() => {
    if (!conflict) return;
    clearTimer(conflict.itemId);
    pendingSaveRef.current.delete(conflict.itemId);
    const synced = draftFromItem(conflict.serverItem);
    const nextDrafts = { ...draftsRef.current, [conflict.itemId]: synced };
    draftsRef.current = nextDrafts;
    setDrafts(nextDrafts);
    setRowState(conflict.itemId, { status: 'idle', message: 'Loaded latest value' });
    conflictRef.current = null;
    setConflict(null);
    if (inspectionId) void refreshState(inspectionId, { silent: true });
  }, [conflict, inspectionId, refreshState, setRowState, clearTimer]);

  const handleConflictOverwrite = useCallback(() => {
    if (!conflict) return;
    clearTimer(conflict.itemId);
    pendingSaveRef.current.delete(conflict.itemId);
    const { itemId, localDraft, serverItem } = conflict;
    conflictRef.current = null;
    setConflict(null);
    void saveItem(itemId, {
      overrideDraft: localDraft,
      overrideVersion: serverItem.version,
      force: true,
    }).then(() => {
      if (!conflictRef.current && inspectionId) {
        void refreshState(inspectionId, { silent: true });
      }
    });
  }, [conflict, inspectionId, refreshState, saveItem, clearTimer]);

  const realtimeTimer = useRef<number | null>(null);
  const handleRealtimeHint = useCallback(
    (hint: {
      type: string;
      inspectionId?: string;
      actorName?: string;
      checkpointTitle?: string;
      status?: string;
    }) => {
      if (!inspectionId) return;
      const relevant =
        hint.inspectionId === inspectionId ||
        hint.type === 'reconnected' ||
        hint.type === 'online' ||
        hint.type === 'checkpoints_changed' ||
        !hint.inspectionId;
      if (!relevant) return;

      if (hint.type === 'checkpoint_updated' && hint.actorName && hint.checkpointTitle) {
        const label = hint.status
          ? CHECKPOINT_STATUS_META[hint.status as CheckpointStatus]?.label
          : '';
        toastInfo(
          `${hint.actorName} updated ${hint.checkpointTitle}${label ? ` → ${label}` : ''}.`,
        );
      }

      if (realtimeTimer.current) window.clearTimeout(realtimeTimer.current);
      realtimeTimer.current = window.setTimeout(() => {
        // Resolution of an open conflict triggers its own refresh.
        if (conflictRef.current) return;
        void refreshState(inspectionId, { silent: true });
      }, 200);
    },
    [inspectionId, refreshState, toastInfo],
  );

  useEffect(
    () => () => {
      if (realtimeTimer.current) window.clearTimeout(realtimeTimer.current);
      clearTimeoutAllTimers();
    },
    [],
  );

  const { connectionStatus } = useRealtimeInspections({
    enabled: !isGuest && (role === 'admin' || role === 'inspector' || role === 'viewer'),
    onHint: handleRealtimeHint,
  });

  // Guest participants are unauthenticated (`anon`), so they cannot subscribe
  // to private Realtime Broadcast channels. Keep their view fresh with light
  // visibility-aware polling + focus/online reconciliation.
  useEffect(() => {
    if (!isGuest || !inspectionId) return undefined;
    const sync = () => {
      if (document.visibilityState === 'hidden' || conflictRef.current) return;
      void refreshState(inspectionId, { silent: true });
    };
    const interval = window.setInterval(sync, 10_000);
    window.addEventListener('focus', sync);
    window.addEventListener('online', sync);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', sync);
      window.removeEventListener('online', sync);
    };
  }, [isGuest, inspectionId, refreshState]);

  useEffect(() => {
    if (!canEdit) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (Object.values(rowStatesRef.current).some((state) => state.pending || state.status === 'saving')) {
        event.preventDefault();
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [canEdit]);

  const currentState = useMemo<InspectionState | null>(() => {
    if (!inspection) return null;
    return {
      ok: true,
      inspection,
      items,
      activity,
      server_time: new Date().toISOString(),
    };
  }, [inspection, items, activity]);

  const filteredItems = useMemo(() => {
    const needle = filterText.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter && item.status !== statusFilter) return false;
      if (showIssuesOnly && item.status !== 'not_ok' && item.status !== 'minor_issue') {
        return false;
      }
      if (!needle) return true;
      return (
        item.checkpoint_code.toLowerCase().includes(needle) ||
        item.checkpoint_title.toLowerCase().includes(needle) ||
        (item.checkpoint_description ?? '').toLowerCase().includes(needle) ||
        (item.remarks ?? '').toLowerCase().includes(needle)
      );
    });
  }, [items, filterText, showIssuesOnly, statusFilter]);

  const navVehicles = useMemo(() => {
    if (!inspection) return vehicleList;
    if (vehicleList.some((entry) => entry.id === inspection.id)) return vehicleList;
    return [
      {
        id: inspection.id,
        vin: inspection.vin,
        model: inspection.model,
        production_line: inspection.production_line,
        notes: inspection.notes,
        is_archived: inspection.is_archived,
        created_by: inspection.created_by,
        created_by_name: inspection.created_by_name,
        state_version: inspection.state_version,
        created_at: inspection.created_at,
        updated_at: inspection.updated_at,
        total_checkpoints: inspection.total_checkpoints,
        checked_count: inspection.checked_count,
        ok_count: inspection.ok_count,
        not_ok_count: inspection.not_ok_count,
        minor_issue_count: inspection.minor_issue_count,
        na_count: inspection.na_count,
        not_checked_count: inspection.not_checked_count,
        last_updated_by_name: inspection.created_by_name,
        last_updated_at: inspection.updated_at,
        critical_concerns: [],
      },
      ...vehicleList,
    ];
  }, [inspection, vehicleList]);

  const currentVehicleIndex = inspection
    ? navVehicles.findIndex((entry) => entry.id === inspection.id)
    : -1;
  const previousVehicle =
    currentVehicleIndex > 0 ? navVehicles[currentVehicleIndex - 1] : null;
  const nextVehicle =
    currentVehicleIndex >= 0 && currentVehicleIndex < navVehicles.length - 1
      ? navVehicles[currentVehicleIndex + 1]
      : null;

  const goToVehicle = useCallback(
    (target: InspectionSummary | null) => {
      if (!target || target.id === inspectionId) return;
      navigate(`/inspections/${target.id}`);
    },
    [inspectionId, navigate],
  );

  const handleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    if (event.touches.length !== 1) {
      touchStartRef.current = null;
      return;
    }
    const target = event.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, [data-no-swipe]')) {
      touchStartRef.current = null;
      return;
    }
    const touch = event.touches[0]!;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || conflict || historyItem || detailsOpen || deleteOpen || archiveTarget !== null) {
      return;
    }
    const touch = event.changedTouches[0];
    if (!touch) return;
    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;
    if (Math.abs(deltaX) < 70 || Math.abs(deltaX) <= Math.abs(deltaY) * 1.5) return;
    if (deltaX < 0) goToVehicle(nextVehicle);
    else goToVehicle(previousVehicle);
  };

  const itemHistory = useMemo(() => {
    if (!historyItem) return [];
    return activity.filter(
      (entry) =>
        entry.item_id === historyItem.id || entry.checkpoint_id === historyItem.checkpoint_id,
    );
  }, [activity, historyItem]);

  const openDetails = () => {
    if (!inspection) return;
    setDetailModel(inspection.model ?? '');
    setDetailLine(inspection.production_line ?? '');
    setDetailNotes(inspection.notes ?? '');
    setDetailsError(null);
    setDetailsOpen(true);
  };

  const handleSaveDetails = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!inspection || detailsSaving) return;
    setDetailsError(null);
    setDetailsSaving(true);
    try {
      const detailsPayload = {
        inspectionId: inspection.id,
        model: detailModel,
        productionLine: detailLine,
        notes: detailNotes,
      };
      const result = guestParticipant
        ? await guestUpdateInspectionDetails(detailsPayload, guestParticipant)
        : await updateInspectionDetails(detailsPayload);
      setInspection((current) =>
        current ? { ...current, ...result.inspection, state_version: current.state_version } : current,
      );
      setDetailsOpen(false);
      toastSuccess('Vehicle details updated.');
      void refreshState(inspection.id, { silent: true });
    } catch (caught) {
      if (caught instanceof AppError && caught.code === 'invalid_participant') {
        onInvalidParticipantRef.current?.();
        return;
      }
      setDetailsError(
        getErrorMessage(caught, "We couldn't update vehicle details. Please try again."),
      );
    } finally {
      setDetailsSaving(false);
    }
  };

  const handleArchiveToggle = async () => {
    if (!inspection || archiveTarget === null || archiving) return;
    setArchiving(true);
    try {
      if (guestParticipant) {
        await guestSetInspectionArchived(inspection.id, archiveTarget, guestParticipant);
      } else {
        await setInspectionArchived(inspection.id, archiveTarget);
      }
      setInspection((current) =>
        current ? { ...current, is_archived: archiveTarget } : current,
      );
      setArchiveTarget(null);
      toastSuccess(
        archiveTarget
          ? `Inspection for ${inspection.vin} archived. It remains available under Archived.`
          : `Inspection for ${inspection.vin} restored.`,
      );
      void refreshState(inspection.id, { silent: true });
    } catch (caught) {
      if (caught instanceof AppError && caught.code === 'invalid_participant') {
        onInvalidParticipantRef.current?.();
        return;
      }
      toastError(
        getErrorMessage(caught, "We couldn't update the vehicle status. Please try again."),
      );
    } finally {
      setArchiving(false);
    }
  };

  const handleDelete = async () => {
    if (!inspection || deleting) return;
    setDeleting(true);
    const target = inspection;
    try {
      if (guestParticipant) {
        await guestDeleteInspection(target.id, guestParticipant);
      } else {
        await deleteInspection(target.id);
      }
      setDeleteOpen(false);
      toastSuccess(`Inspection for ${target.vin} deleted.`);
      navigate(isGuest ? '/' : '/dashboard', { replace: true });
    } catch (caught) {
      if (caught instanceof AppError && caught.code === 'invalid_participant') {
        onInvalidParticipantRef.current?.();
        return;
      }
      toastError(
        getErrorMessage(caught, "We couldn't delete this inspection. Please try again."),
      );
    } finally {
      setDeleting(false);
    }
  };

  const handleExport = (kind: 'excel' | 'pdf') => {
    if (!currentState) return;
    if (Object.values(rowStatesRef.current).some((state) => state.pending || state.status === 'saving')) {
      toastInfo('Saving pending edits — export will include the latest saved values.');
    }
    setExporting(kind);
    try {
      if (kind === 'excel') exportIndividualExcel(currentState);
      else exportIndividualPdf(currentState);
      toastSuccess(
        `${kind === 'excel' ? 'Excel' : 'PDF'} report downloaded for ${currentState.inspection.vin}.`,
      );
    } catch {
      toastError("We couldn't generate the report. Please try again.");
    } finally {
      setExporting(null);
    }
  };

  const handleExportAllVins = async () => {
    if (exporting) return;
    setExporting('all-excel');
    try {
      const data = guestParticipant
        ? await guestGetReportData(guestParticipant)
        : await getReportData();
      if (data.inspections.length === 0) {
        toastInfo('No vehicle inspections are available to export yet.');
        return;
      }
      exportConsolidatedExcel(data.inspections);
      toastSuccess(
        `All ${data.inspections.length} vehicle(s) exported in one Excel workbook.`,
      );
    } catch (caught) {
      if (caught instanceof AppError && caught.code === 'invalid_participant') {
        onInvalidParticipantRef.current?.();
        return;
      }
      toastError(
        getErrorMessage(caught, "We couldn't generate the all-vehicle Excel report. Please try again."),
      );
    } finally {
      setExporting(null);
    }
  };

  if (loading && !inspection) {
    return <FullPageLoader message="Loading inspection sheet…" />;
  }

  if (loadError && !inspection) {
    return (
      <div className="mx-auto max-w-xl space-y-4 py-8">
        <Alert tone="error" title="Inspection unavailable">
          {loadError}
        </Alert>
        <div className="flex flex-wrap gap-2">
          <Button
            leftIcon={<RefreshCw className="h-4 w-4" />}
            onClick={() => inspectionId && void refreshState(inspectionId)}
          >
            Try again
          </Button>
          {!isGuest ? (
            <Link to="/dashboard">
              <Button variant="secondary" leftIcon={<ArrowLeft className="h-4 w-4" />}>
                Back to dashboard
              </Button>
            </Link>
          ) : null}
        </div>
      </div>
    );
  }

  if (!inspection) {
    return (
      <EmptyState
        icon={AlertTriangle}
        title="Inspection not found"
        description="This vehicle inspection may have been removed or you may not have access."
        action={
          !isGuest ? (
            <Button onClick={() => navigate('/dashboard')} leftIcon={<ArrowLeft className="h-4 w-4" />}>
              Back to dashboard
            </Button>
          ) : undefined
        }
      />
    );
  }

  const percent = progressPercent(inspection.checked_count, inspection.total_checkpoints);
  const pendingCount = Object.values(rowStates).filter(
    (state) => state.pending || state.status === 'saving',
  ).length;

  return (
    <div
      className="space-y-6 touch-pan-y"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      data-testid="inspection-sheet"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        {!isGuest ? (
          <Link
            to="/dashboard"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 underline-offset-2 hover:text-teal-700 hover:underline"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Dashboard
          </Link>
        ) : (
          <span className="text-xs font-medium uppercase tracking-wider text-teal-700">
            Vehicle inspection sheet
          </span>
        )}
        <div className="flex items-center gap-2">
          {!isGuest ? <ConnectionPill status={connectionStatus} /> : null}
          {shareUrl ? (
            <CopyButton
              value={shareUrl}
              label="Share"
              copiedLabel="Link copied"
              size="sm"
              variant="secondary"
              icon={<Share2 className="h-4 w-4" aria-hidden="true" />}
              ariaLabel={`Share inspection link for ${inspection.vin}`}
            />
          ) : null}
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<RefreshCw className={cn('h-4 w-4', refreshing && 'animate-spin')} />}
            onClick={() => void refreshState(inspection.id, { silent: true })}
            disabled={refreshing}
          >
            Refresh
          </Button>
        </div>
      </div>

      {navVehicles.length > 1 && currentVehicleIndex >= 0 ? (
        <div
          className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-2 shadow-sm"
          data-testid="vehicle-swipe-nav"
        >
          <Button
            size="sm"
            variant="secondary"
            aria-label="Previous vehicle"
            title={previousVehicle ? `Previous: ${previousVehicle.vin}` : 'No previous vehicle'}
            disabled={!previousVehicle}
            leftIcon={<ChevronLeft className="h-4 w-4" aria-hidden="true" />}
            onClick={() => goToVehicle(previousVehicle)}
          >
            <span className="hidden sm:inline">
              {previousVehicle ? previousVehicle.vin : 'Previous'}
            </span>
            <span className="sm:hidden">Prev</span>
          </Button>
          <div className="min-w-0 text-center">
            <p className="text-xs font-semibold text-slate-700">
              Vehicle {currentVehicleIndex + 1} of {navVehicles.length}
            </p>
            <p className="text-[11px] text-slate-500">Swipe left / right to change vehicle</p>
          </div>
          <Button
            size="sm"
            variant="secondary"
            aria-label="Next vehicle"
            title={nextVehicle ? `Next: ${nextVehicle.vin}` : 'No next vehicle'}
            disabled={!nextVehicle}
            rightIcon={<ChevronRight className="h-4 w-4" aria-hidden="true" />}
            onClick={() => goToVehicle(nextVehicle)}
          >
            <span className="hidden sm:inline">{nextVehicle ? nextVehicle.vin : 'Next'}</span>
            <span className="sm:hidden">Next</span>
          </Button>
        </div>
      ) : null}

      <Card className="p-4 sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-mono text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
                {inspection.vin}
              </h1>
              <span
                className="inline-flex items-center rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-xs font-semibold text-teal-800"
                data-testid="sheet-question-count"
              >
                Questions: {items.length || inspection.total_checkpoints}
              </span>
              {inspection.is_archived ? (
                <span className="inline-flex items-center rounded-full border border-slate-300 bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
                  Archived
                </span>
              ) : inspection.not_checked_count === 0 ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  Complete
                </span>
              ) : (
                <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800">
                  In progress
                </span>
              )}
              {!roleCanEdit || inspection.is_archived ? (
                <span className="inline-flex items-center rounded-full border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-500">
                  Read-only
                </span>
              ) : null}
            </div>
            <p className="mt-1.5 text-sm text-slate-600">
              {[inspection.model, inspection.production_line].filter(Boolean).join(' · ') ||
                'No model / production line specified'}
            </p>
            {inspection.notes ? (
              <p className="mt-1 max-w-2xl whitespace-pre-wrap text-xs leading-relaxed text-slate-500">
                {inspection.notes}
              </p>
            ) : null}
            <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
              <span>Created by {inspection.created_by_name} · {formatDateTime(inspection.created_at)}</span>
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                Last updated {formatDateTime(inspection.updated_at)}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canEdit ? (
              <Button size="sm" variant="secondary" leftIcon={<Pencil className="h-4 w-4" />} onClick={openDetails}>
                Edit details
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<FileSpreadsheet className="h-4 w-4" />}
              loading={exporting === 'all-excel'}
              loadingText="Exporting…"
              onClick={() => void handleExportAllVins()}
              title="Export every VIN in one Excel workbook"
            >
              All VINs Excel
            </Button>
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<FileSpreadsheet className="h-4 w-4" />}
              loading={exporting === 'excel'}
              loadingText="Exporting…"
              onClick={() => handleExport('excel')}
            >
              Excel
            </Button>
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<FileText className="h-4 w-4" />}
              loading={exporting === 'pdf'}
              loadingText="Exporting…"
              onClick={() => handleExport('pdf')}
            >
              PDF
            </Button>
            {roleCanEdit ? (
              <>
                {inspection.is_archived ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    leftIcon={<RotateCcw className="h-4 w-4" />}
                    disabled={deleting}
                    onClick={() => setArchiveTarget(false)}
                  >
                    Restore
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    leftIcon={<Archive className="h-4 w-4" />}
                    disabled={deleting}
                    onClick={() => setArchiveTarget(true)}
                  >
                    Archive
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="dangerOutline"
                  leftIcon={<Trash2 className="h-4 w-4" />}
                  disabled={archiving}
                  onClick={() => setDeleteOpen(true)}
                >
                  Delete
                </Button>
              </>
            ) : null}
          </div>
        </div>

        <div className="mt-4">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-slate-700">
              {inspection.checked_count} of {inspection.total_checkpoints} checkpoints checked
              {pendingCount > 0 ? ` · ${pendingCount} change(s) saving` : ''}
            </span>
            <span className="font-semibold text-slate-900">{percent}%</span>
          </div>
          <ProgressBar
            value={percent}
            tone={
              inspection.not_ok_count > 0
                ? 'red'
                : inspection.not_checked_count === 0
                  ? 'green'
                  : inspection.minor_issue_count > 0
                    ? 'amber'
                    : 'teal'
            }
            label={`${inspection.vin} inspection progress`}
          />
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {(
              [
                {
                  status: 'ok',
                  label: 'OK',
                  count: inspection.ok_count,
                  dot: 'bg-emerald-500',
                  className: 'border-emerald-200 bg-emerald-50 text-emerald-800',
                  activeClassName: 'ring-2 ring-emerald-500 ring-offset-1',
                },
                {
                  status: 'not_ok',
                  label: 'Not OK',
                  count: inspection.not_ok_count,
                  dot: 'bg-red-500',
                  className: 'border-red-200 bg-red-50 text-red-700',
                  activeClassName: 'ring-2 ring-red-500 ring-offset-1',
                },
                {
                  status: 'minor_issue',
                  label: 'Minor Issue',
                  count: inspection.minor_issue_count,
                  dot: 'bg-amber-400',
                  className: 'border-amber-200 bg-amber-50 text-amber-800',
                  activeClassName: 'ring-2 ring-amber-400 ring-offset-1',
                },
                {
                  status: 'na',
                  label: 'NA',
                  count: inspection.na_count,
                  dot: 'bg-slate-400',
                  className: 'border-slate-200 bg-white text-slate-600',
                  activeClassName: 'ring-2 ring-slate-400 ring-offset-1',
                },
                {
                  status: 'not_checked',
                  label: 'Not checked',
                  count: inspection.not_checked_count,
                  dot: 'bg-slate-300',
                  className: 'border-slate-200 bg-white text-slate-500',
                  activeClassName: 'ring-2 ring-slate-400 ring-offset-1',
                },
              ] as const
            ).map((entry) => {
              const active = statusFilter === entry.status;
              return (
                <button
                  key={entry.status}
                  type="button"
                  aria-pressed={active}
                  title={`Show ${entry.label} checkpoints`}
                  onClick={() => {
                    setShowIssuesOnly(false);
                    setStatusFilter((current) => (current === entry.status ? null : entry.status));
                  }}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700',
                    entry.className,
                    active && entry.activeClassName,
                  )}
                >
                  <span className={cn('h-1.5 w-1.5 rounded-full', entry.dot)} aria-hidden="true" />
                  {entry.label} {entry.count}
                </button>
              );
            })}
            {statusFilter ? (
              <button
                type="button"
                onClick={() => setStatusFilter(null)}
                className="ml-1 text-xs font-medium text-teal-700 underline-offset-2 hover:underline"
              >
                Show all checkpoints
              </button>
            ) : null}
          </div>
        </div>
      </Card>

      {inspection.is_archived ? (
        <Alert tone="info" title="This inspection is archived">
          Restore the vehicle to continue editing checkpoints. Existing records, history and
          reports remain available.
        </Alert>
      ) : !roleCanEdit ? (
        <Alert tone="info" title="Read-only access">
          Your role ({role}) can view inspections and reports but cannot edit checkpoints.
        </Alert>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1" role="tablist" aria-label="Inspection views">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'sheet'}
            onClick={() => setActiveTab('sheet')}
            className={cn(
              'rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
              activeTab === 'sheet'
                ? 'bg-white text-teal-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-900',
            )}
          >
            Checkpoints ({items.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'activity'}
            onClick={() => setActiveTab('activity')}
            className={cn(
              'rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
              activeTab === 'activity'
                ? 'bg-white text-teal-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-900',
            )}
          >
            Activity & history ({activity.length})
          </button>
        </div>

        {activeTab === 'sheet' ? (
          <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
            <div className="relative min-w-[180px] flex-1 sm:max-w-xs">
              <Input
                value={filterText}
                onChange={(event) => setFilterText(event.target.value)}
                placeholder="Filter checkpoints…"
                aria-label="Filter checkpoints"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setStatusFilter(null);
                setShowIssuesOnly((current) => !current);
              }}
              aria-pressed={showIssuesOnly}
              className={cn(
                'inline-flex h-10 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium transition-colors',
                showIssuesOnly
                  ? 'border-red-300 bg-red-50 text-red-700'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
              )}
            >
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              Issues only
            </button>
          </div>
        ) : null}
      </div>

      {activeTab === 'activity' ? (
        <Card className="p-4 sm:p-5">
          <h2 className="text-base font-semibold tracking-tight text-slate-900">
            Complete update history
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Every status, remark and measurement change is recorded with the user and timestamp.
          </p>
          <ActivityFeed
            activity={activity}
            className="mt-3"
            emptyMessage="No changes recorded yet. Checkpoint updates will appear here."
          />
        </Card>
      ) : filteredItems.length === 0 ? (
        <EmptyState
          icon={CheckCircle2}
          title="No checkpoints match"
          description={
            statusFilter
              ? `No checkpoints are marked ${CHECKPOINT_STATUS_META[statusFilter].label}. Choose another status or show all checkpoints.`
              : 'Adjust the filter or turn off “Issues only” to see all checkpoints.'
          }
        />
      ) : (
        <div className="space-y-2.5" data-testid="checkpoint-list">
          {filteredItems.map((item) => {
            const draft = drafts[item.id] ?? draftFromItem(item);
            const rowState = rowStates[item.id] ?? { status: 'idle' as const };
            const meta = CHECKPOINT_STATUS_META[draft.status];
            const itemEditable = canEdit;
            return (
              <Card
                key={item.id}
                className={cn(
                  'p-2.5 transition-colors sm:px-3 sm:py-2.5',
                  draft.status === 'not_ok' && 'border-red-200 bg-red-50/40',
                  draft.status === 'minor_issue' && 'border-amber-200 bg-amber-50/40',
                )}
                data-testid={`checkpoint-row-${item.checkpoint_code}`}
              >
                {/* Excel-like row: checkpoint | one-line remarks on the left | status on the right */}
                <div className="grid gap-2.5 lg:grid-cols-[minmax(170px,0.9fr)_minmax(0,1.5fr)_auto] lg:items-center lg:gap-3">
                  {/* Checkpoint identity */}
                  <div className="min-w-0">
                    <div className="flex items-start gap-2">
                      <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded bg-slate-100 text-[10px] font-semibold text-slate-600">
                        {item.display_order}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="text-sm font-semibold leading-5 text-slate-900">
                            {item.checkpoint_title}
                          </h3>
                          <StatusBadge status={draft.status} />
                          {!item.is_checkpoint_active ? (
                            <span className="rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-500">
                              Inactive
                            </span>
                          ) : null}
                        </div>
                        <p className="font-mono text-[10px] leading-4 text-slate-400">
                          {item.checkpoint_code}
                        </p>
                        {item.checkpoint_description ? (
                          <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-slate-500">
                            {item.checkpoint_description}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  {/* One-line remarks + measurement, aligned left like a spreadsheet row */}
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5 lg:flex-nowrap">
                    <label
                      htmlFor={`remarks-${item.id}`}
                      className="shrink-0 text-[11px] font-medium uppercase tracking-wide text-slate-500"
                    >
                      Remarks {requiresRemarks(draft.status) ? (
                        <span className="text-red-600">*</span>
                      ) : null}
                    </label>
                    <Input
                      id={`remarks-${item.id}`}
                      value={draft.remarks}
                      disabled={!itemEditable}
                      onChange={(event) =>
                        handleDraftChange(item, { remarks: event.target.value })
                      }
                      onBlur={() => handleBlur(item)}
                      placeholder={
                        requiresRemarks(draft.status)
                          ? 'Describe the issue found…'
                          : 'Optional note…'
                      }
                      maxLength={1000}
                      className={cn(
                        'h-7 min-w-[120px] flex-1 rounded-md px-2 py-1 text-xs',
                        rowState.status === 'error' && 'border-red-300',
                      )}
                    />
                    <label
                      htmlFor={`measurement-${item.id}`}
                      className="shrink-0 text-[11px] font-medium uppercase tracking-wide text-slate-500"
                    >
                      Meas.
                    </label>
                    <Input
                      id={`measurement-${item.id}`}
                      value={draft.measurement}
                      disabled={!itemEditable}
                      onChange={(event) =>
                        handleDraftChange(item, { measurement: event.target.value })
                      }
                      onBlur={() => handleBlur(item)}
                      placeholder="12.5 mm"
                      maxLength={200}
                      className="h-7 w-[92px] shrink-0 rounded-md px-2 py-1 text-xs sm:w-[110px]"
                    />
                  </div>

                  {/* Status buttons right-aligned in one line */}
                  <div className="min-w-0 lg:justify-self-end">
                    <StatusSelector
                      label={item.checkpoint_title}
                      value={draft.status}
                      disabled={!itemEditable || rowState.status === 'saving'}
                      onChange={(status: SelectableCheckpointStatus) =>
                        handleDraftChange(
                          item,
                          { status },
                          { immediate: !requiresRemarks(status) },
                        )
                      }
                    />
                  </div>
                </div>

                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-1.5 text-[11px]">
                  <div className="min-w-0 text-slate-500" aria-live="polite">
                    {rowState.status === 'saving' ? (
                      <span className="inline-flex items-center gap-1.5 text-teal-700">
                        <Spinner className="h-3 w-3" label="Saving" />
                        Saving…
                      </span>
                    ) : rowState.status === 'saved' ? (
                      <span className="inline-flex items-center gap-1.5 text-emerald-700">
                        <Check className="h-3 w-3" aria-hidden="true" />
                        {rowState.message ?? 'Saved'}
                      </span>
                    ) : rowState.status === 'error' ? (
                      <span className="inline-flex items-center gap-1.5 text-red-700" role="alert">
                        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                        {rowState.message ?? 'Could not save'}
                      </span>
                    ) : rowState.pending ? (
                      <span className="text-slate-500">Pending autosave…</span>
                    ) : draft.status === 'not_checked' ? (
                      <span>Not checked yet — choose an outcome to save.</span>
                    ) : requiresRemarks(draft.status) ? (
                      <span className="text-amber-700">Remarks required for {meta.label}.</span>
                    ) : (
                      <span>
                        {item.updated_by_name
                          ? `Last updated by ${item.updated_by_name} · ${formatDateTime(item.updated_at)}`
                          : 'Not checked yet'}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setHistoryItem(item)}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-teal-700 focus-visible:outline-2 focus-visible:outline-teal-700"
                  >
                    <History className="h-3.5 w-3.5" aria-hidden="true" />
                    History
                  </button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Per-checkpoint history modal */}
      <Modal
        open={Boolean(historyItem)}
        onClose={() => setHistoryItem(null)}
        title={
          historyItem
            ? `History — ${historyItem.checkpoint_title}`
            : 'Checkpoint history'
        }
        description={
          historyItem
            ? `${historyItem.checkpoint_code} · previous statuses, remarks and measurements`
            : undefined
        }
        size="lg"
      >
        {historyItem ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-slate-700">Current:</span>
                <StatusBadge status={historyItem.status} />
                {historyItem.remarks ? (
                  <span className="text-slate-600">“{historyItem.remarks}”</span>
                ) : null}
                {historyItem.measurement ? (
                  <span className="rounded bg-white px-1.5 py-0.5 font-mono text-xs text-slate-600">
                    {historyItem.measurement}
                  </span>
                ) : null}
              </div>
              <p className="mt-1.5 text-xs text-slate-500">
                {historyItem.updated_by_name && historyItem.status !== 'not_checked'
                  ? `Last updated by ${historyItem.updated_by_name} on ${formatDateTime(historyItem.updated_at)}`
                  : 'No updates recorded for this checkpoint yet.'}
              </p>
            </div>
            <ActivityFeed
              activity={itemHistory}
              emptyMessage="No history yet for this checkpoint."
            />
          </div>
        ) : null}
      </Modal>

      {/* Conflict resolution modal */}
      <Modal
        open={Boolean(conflict)}
        onClose={() => {
          /* Must resolve explicitly so no update is silently lost or overwritten. */
        }}
        title="Checkpoint update conflict"
        description="Another user updated this checkpoint while you were editing. Nothing has been overwritten."
        size="lg"
      >
        {conflict ? (
          <div className="space-y-4">
            <Alert tone="warning" title="Concurrent update detected">
              {conflict.message}
            </Alert>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Latest saved value
                </p>
                <div className="mt-2 space-y-1.5 text-sm">
                  <StatusBadge status={conflict.serverItem.status} />
                  <p className="text-slate-700">
                    {conflict.serverItem.remarks || <span className="text-slate-400">No remarks</span>}
                  </p>
                  <p className="font-mono text-xs text-slate-500">
                    {conflict.serverItem.measurement || 'No measurement'}
                  </p>
                  <p className="text-xs text-slate-500">
                    {conflict.serverItem.updated_by_name ?? 'Another user'} ·{' '}
                    {formatDateTime(conflict.serverItem.updated_at)}
                  </p>
                </div>
              </div>
              <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-teal-800">
                  Your unsaved change
                </p>
                <div className="mt-2 space-y-1.5 text-sm">
                  <StatusBadge status={conflict.localDraft.status} />
                  <p className="text-slate-700">
                    {conflict.localDraft.remarks.trim() || (
                      <span className="text-slate-400">No remarks</span>
                    )}
                  </p>
                  <p className="font-mono text-xs text-slate-500">
                    {conflict.localDraft.measurement.trim() || 'No measurement'}
                  </p>
                </div>
              </div>
            </div>
            <p className="text-xs leading-relaxed text-slate-500">
              Choose “Keep latest” to discard your local edit, or “Overwrite with mine” to save
              your values on top of the latest version. Overwrites are recorded in history with
              your name.
            </p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                variant="secondary"
                leftIcon={<RefreshCw className="h-4 w-4" />}
                onClick={handleConflictKeepLatest}
              >
                Keep latest (discard mine)
              </Button>
              <Button variant="danger" leftIcon={<Save className="h-4 w-4" />} onClick={handleConflictOverwrite}>
                Overwrite with mine
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Edit vehicle details modal */}
      <Modal
        open={detailsOpen}
        onClose={() => {
          if (!detailsSaving) setDetailsOpen(false);
        }}
        title={`Edit vehicle details — ${inspection.vin}`}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDetailsOpen(false)} disabled={detailsSaving}>
              Cancel
            </Button>
            <Button type="submit" form="vehicle-details-form" loading={detailsSaving} loadingText="Saving…">
              Save details
            </Button>
          </>
        }
      >
        <form id="vehicle-details-form" onSubmit={(event) => void handleSaveDetails(event)} className="space-y-4">
          {detailsError ? <Alert tone="error">{detailsError}</Alert> : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Model" htmlFor="detail-model" optional>
              <Input
                id="detail-model"
                value={detailModel}
                onChange={(event) => setDetailModel(event.target.value)}
                maxLength={100}
                disabled={detailsSaving}
              />
            </FormField>
            <FormField label="Production line" htmlFor="detail-line" optional>
              <Input
                id="detail-line"
                value={detailLine}
                onChange={(event) => setDetailLine(event.target.value)}
                maxLength={100}
                disabled={detailsSaving}
              />
            </FormField>
          </div>
          <FormField label="Notes" htmlFor="detail-notes" optional>
            <Textarea
              id="detail-notes"
              value={detailNotes}
              onChange={(event) => setDetailNotes(event.target.value)}
              maxLength={2000}
              className="min-h-[96px]"
              disabled={detailsSaving}
            />
          </FormField>
        </form>
      </Modal>

      {/* Archive / restore confirmation */}
      <Modal
        open={archiveTarget !== null}
        onClose={() => {
          if (!archiving) setArchiveTarget(null);
        }}
        title={archiveTarget ? 'Archive this inspection?' : 'Restore this inspection?'}
        description={
          archiveTarget
            ? 'Archived vehicles are hidden from the active dashboard but remain fully retrievable under Archived, with all history and reports.'
            : 'Restored vehicles become active and editable again.'
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setArchiveTarget(null)} disabled={archiving}>
              Cancel
            </Button>
            <Button
              variant={archiveTarget ? 'danger' : 'primary'}
              loading={archiving}
              loadingText={archiveTarget ? 'Archiving…' : 'Restoring…'}
              leftIcon={archiveTarget ? <Archive className="h-4 w-4" /> : <RotateCcw className="h-4 w-4" />}
              onClick={() => void handleArchiveToggle()}
            >
              {archiveTarget ? 'Archive inspection' : 'Restore inspection'}
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          Vehicle <span className="font-mono font-semibold">{inspection.vin}</span>
        </p>
      </Modal>

      {/* Permanent delete confirmation */}
      <Modal
        open={deleteOpen}
        onClose={() => {
          if (!deleting) setDeleteOpen(false);
        }}
        title="Delete this inspection?"
        description="This permanently deletes the vehicle inspection sheet, every checkpoint value and remark, and its full update history. This cannot be undone."
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteOpen(false)} disabled={deleting}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={deleting}
              loadingText="Deleting."
              leftIcon={<Trash2 className="h-4 w-4" />}
              onClick={() => void handleDelete()}
            >
              Delete inspection
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          Vehicle <span className="font-mono font-semibold">{inspection.vin}</span>
        </p>
      </Modal>

      {!isGuest ? (
        <div className="flex justify-end">
          <Link to="/dashboard">
            <Button variant="ghost" size="sm" leftIcon={<Download className="h-4 w-4 rotate-90" />}>
              Back to dashboard
            </Button>
          </Link>
        </div>
      ) : null}
    </div>
  );
}
