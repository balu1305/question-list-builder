import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Pencil,
  Plus,
  PowerOff,
  Power,
  RefreshCw,
  Search,
  Settings2,
} from 'lucide-react';
import { Alert } from '@/components/common/Alert';
import { Button } from '@/components/common/Button';
import { Card } from '@/components/common/Card';
import { EmptyState } from '@/components/common/EmptyState';
import { FormField } from '@/components/common/FormField';
import { Input } from '@/components/common/Input';
import { Modal } from '@/components/common/Modal';
import { Spinner } from '@/components/common/Spinner';
import { Textarea } from '@/components/common/Textarea';
import { useToast } from '@/components/common/toast-context';
import { ConnectionPill } from '@/components/inspection/ConnectionPill';
import { useAuth } from '@/hooks/useAuth';
import { useRealtimeInspections } from '@/hooks/useRealtimeInspections';
import { getErrorMessage } from '@/lib/errors';
import { cn, formatDateTime } from '@/lib/utils';
import {
  adminDeleteCheckpoint,
  adminSaveCheckpoint,
  listCheckpoints,
} from '@/services/inspection.service';
import type { CheckpointDefinition } from '@/types/inspection';

const CODE_PATTERN = /^[A-Z0-9_]{2,40}$/;

interface CheckpointFormState {
  id: string | null;
  code: string;
  title: string;
  description: string;
  displayOrder: string;
  isActive: boolean;
}

const EMPTY_FORM: CheckpointFormState = {
  id: null,
  code: '',
  title: '',
  description: '',
  displayOrder: '1',
  isActive: true,
};

export function AdminCheckpointsPage() {
  const { isAdmin, role } = useAuth();
  const { success: toastSuccess, error: toastError } = useToast();

  const [checkpoints, setCheckpoints] = useState<CheckpointDefinition[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [showInactive, setShowInactive] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<CheckpointFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deactivateTarget, setDeactivateTarget] = useState<CheckpointDefinition | null>(null);

  const requestSeq = useRef(0);

  const load = useCallback(async (options: { silent?: boolean } = {}) => {
    const seq = ++requestSeq.current;
    if (options.silent) setRefreshing(true);
    else setLoading(true);
    try {
      const data = await listCheckpoints();
      if (seq !== requestSeq.current) return;
      setCheckpoints(data);
      setError(null);
    } catch (caught) {
      if (seq !== requestSeq.current) return;
      if (!options.silent) {
        setError(getErrorMessage(caught, "We couldn't load checkpoint definitions."));
      }
    } finally {
      if (seq === requestSeq.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!isAdmin) return undefined;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
    };
  }, [isAdmin, load]);

  const realtimeTimer = useRef<number | null>(null);
  const { connectionStatus } = useRealtimeInspections({
    enabled: isAdmin,
    onHint: (hint) => {
      if (hint.type !== 'checkpoints_changed' && hint.type !== 'reconnected') return;
      if (realtimeTimer.current) window.clearTimeout(realtimeTimer.current);
      realtimeTimer.current = window.setTimeout(() => void load({ silent: true }), 200);
    },
  });
  useEffect(
    () => () => {
      if (realtimeTimer.current) window.clearTimeout(realtimeTimer.current);
    },
    [],
  );

  const nextOrder = useMemo(() => {
    if (checkpoints.length === 0) return 1;
    return Math.max(...checkpoints.map((checkpoint) => checkpoint.display_order)) + 1;
  }, [checkpoints]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return checkpoints.filter((checkpoint) => {
      if (!showInactive && !checkpoint.is_active) return false;
      if (!needle) return true;
      return (
        checkpoint.code.toLowerCase().includes(needle) ||
        checkpoint.title.toLowerCase().includes(needle) ||
        (checkpoint.description ?? '').toLowerCase().includes(needle)
      );
    });
  }, [checkpoints, search, showInactive]);

  const openCreate = () => {
    setForm({ ...EMPTY_FORM, displayOrder: String(nextOrder) });
    setFormError(null);
    setFieldErrors({});
    setModalOpen(true);
  };

  const openEdit = (checkpoint: CheckpointDefinition) => {
    setForm({
      id: checkpoint.id,
      code: checkpoint.code,
      title: checkpoint.title,
      description: checkpoint.description ?? '',
      displayOrder: String(checkpoint.display_order),
      isActive: checkpoint.is_active,
    });
    setFormError(null);
    setFieldErrors({});
    setModalOpen(true);
  };

  const validateForm = (): boolean => {
    const errors: Record<string, string> = {};
    const code = form.code.trim().toUpperCase();
    const title = form.title.trim();
    const description = form.description.trim();
    const order = Number(form.displayOrder);

    if (!CODE_PATTERN.test(code)) {
      errors.code = 'Use 2–40 uppercase letters, numbers or underscores.';
    }
    if (title.length < 1 || title.length > 200) {
      errors.title = 'Title is required (max 200 characters).';
    }
    if (description.length > 1000) {
      errors.description = 'Description must be 1,000 characters or fewer.';
    }
    if (!Number.isInteger(order) || order < 1 || order > 9999) {
      errors.displayOrder = 'Display order must be a whole number between 1 and 9999.';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setFormError(null);
    if (!validateForm()) return;

    setSaving(true);
    try {
      const saved = await adminSaveCheckpoint({
        checkpointId: form.id,
        code: form.code.trim().toUpperCase(),
        title: form.title.trim(),
        description: form.description.trim() || null,
        displayOrder: Number(form.displayOrder),
        isActive: form.isActive,
      });
      setModalOpen(false);
      toastSuccess(
        form.id
          ? `Checkpoint “${saved.title}” updated.`
          : `Checkpoint “${saved.title}” added to active inspections.`,
      );
      await load({ silent: true });
    } catch (caught) {
      setFormError(
        getErrorMessage(caught, "We couldn't save that checkpoint. Please try again."),
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDeactivate = async () => {
    if (!deactivateTarget || busyId) return;
    setBusyId(deactivateTarget.id);
    try {
      await adminDeleteCheckpoint(deactivateTarget.id);
      toastSuccess(
        `Checkpoint “${deactivateTarget.title}” deactivated. Existing inspection history is kept.`,
      );
      setDeactivateTarget(null);
      await load({ silent: true });
    } catch (caught) {
      toastError(
        getErrorMessage(caught, "We couldn't deactivate that checkpoint. Please try again."),
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleReactivate = async (checkpoint: CheckpointDefinition) => {
    if (busyId) return;
    setBusyId(checkpoint.id);
    try {
      await adminSaveCheckpoint({
        checkpointId: checkpoint.id,
        code: checkpoint.code,
        title: checkpoint.title,
        description: checkpoint.description,
        displayOrder: checkpoint.display_order,
        isActive: true,
      });
      toastSuccess(`Checkpoint “${checkpoint.title}” reactivated.`);
      await load({ silent: true });
    } catch (caught) {
      toastError(getErrorMessage(caught, "We couldn't reactivate that checkpoint."));
    } finally {
      setBusyId(null);
    }
  };

  if (!isAdmin) {
    return (
      <EmptyState
        icon={Settings2}
        title="Administrator access required"
        description={`Your role (${role}) cannot manage checkpoint definitions. Ask an administrator for access.`}
      />
    );
  }

  const activeCount = checkpoints.filter((checkpoint) => checkpoint.is_active).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
            Administration
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
            Checkpoint definitions
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-500">
            Add, edit, reorder or deactivate the checkpoints that make up every vehicle inspection
            sheet. New active checkpoints are automatically added to existing and future
            inspections. Deactivated checkpoints stay on historical sheets.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ConnectionPill status={connectionStatus} />
          <Button
            variant="secondary"
            leftIcon={<RefreshCw className={cn('h-4 w-4', refreshing && 'animate-spin')} />}
            onClick={() => void load({ silent: true })}
            disabled={loading || refreshing}
          >
            Refresh
          </Button>
          <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
            Add checkpoint
          </Button>
        </div>
      </div>

      <Card className="p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-sm">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search code, title or description…"
              aria-label="Search checkpoints"
              className="pl-9"
            />
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-600">
              <input
                type="checkbox"
                checked={showInactive}
                onChange={(event) => setShowInactive(event.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              Show inactive
            </label>
            <p className="text-xs text-slate-500">
              {activeCount} active · {checkpoints.length} total
            </p>
          </div>
        </div>
      </Card>

      {error ? (
        <Alert tone="error" title="Checkpoints unavailable">
          {error}
        </Alert>
      ) : null}

      {loading ? (
        <Card className="flex items-center justify-center gap-3 p-10 text-sm text-slate-500">
          <Spinner label="Loading checkpoints" />
          Loading checkpoint definitions…
        </Card>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Settings2}
          title={checkpoints.length === 0 ? 'No checkpoints defined' : 'No checkpoints match'}
          description={
            checkpoints.length === 0
              ? 'Add the first checkpoint to start building inspection sheets.'
              : 'Adjust the search or include inactive checkpoints.'
          }
          action={
            checkpoints.length === 0 ? (
              <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
                Add checkpoint
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-2.5">
          {filtered.map((checkpoint) => (
            <Card
              key={checkpoint.id}
              className={cn(
                'p-4',
                !checkpoint.is_active && 'border-slate-200 bg-slate-50/70',
              )}
            >
              <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-xs font-semibold text-slate-600">
                    {checkpoint.display_order}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2
                        className={cn(
                          'text-sm font-semibold',
                          checkpoint.is_active ? 'text-slate-900' : 'text-slate-500 line-through',
                        )}
                      >
                        {checkpoint.title}
                      </h2>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-500">
                        {checkpoint.code}
                      </span>
                      {checkpoint.is_active ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          Active
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full border border-slate-300 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                          Inactive
                        </span>
                      )}
                    </div>
                    {checkpoint.description ? (
                      <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-500">
                        {checkpoint.description}
                      </p>
                    ) : null}
                    <p className="mt-1.5 text-[11px] text-slate-400">
                      Used on {checkpoint.inspection_count ?? 0} sheet(s) ·{' '}
                      {checkpoint.checked_count ?? 0} checked · Updated{' '}
                      {formatDateTime(checkpoint.updated_at)}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2 pl-11 lg:pl-0">
                  <Button
                    size="sm"
                    variant="secondary"
                    leftIcon={<Pencil className="h-4 w-4" />}
                    onClick={() => openEdit(checkpoint)}
                  >
                    Edit
                  </Button>
                  {checkpoint.is_active ? (
                    <Button
                      size="sm"
                      variant="dangerOutline"
                      leftIcon={<PowerOff className="h-4 w-4" />}
                      onClick={() => setDeactivateTarget(checkpoint)}
                    >
                      Deactivate
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      leftIcon={<Power className="h-4 w-4" />}
                      loading={busyId === checkpoint.id}
                      loadingText="Reactivating…"
                      onClick={() => void handleReactivate(checkpoint)}
                    >
                      Reactivate
                    </Button>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => {
          if (!saving) setModalOpen(false);
        }}
        title={form.id ? 'Edit checkpoint' : 'Add checkpoint'}
        description={
          form.id
            ? 'Changes update the checkpoint label on every inspection sheet that includes it. Historical activity keeps the original snapshots.'
            : 'New active checkpoints are added to every existing inspection sheet and all future vehicles.'
        }
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="checkpoint-form"
              loading={saving}
              loadingText="Saving…"
            >
              {form.id ? 'Save checkpoint' : 'Add checkpoint'}
            </Button>
          </>
        }
      >
        <form
          id="checkpoint-form"
          onSubmit={(event) => void handleSubmit(event)}
          noValidate
          className="space-y-4"
        >
          {formError ? <Alert tone="error">{formError}</Alert> : null}
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_160px]">
            <FormField label="Title" htmlFor="checkpoint-title" error={fieldErrors.title}>
              <Input
                id="checkpoint-title"
                value={form.title}
                onChange={(event) =>
                  setForm((current) => ({ ...current, title: event.target.value }))
                }
                maxLength={200}
                placeholder="e.g. Brake pedal free play"
                invalid={Boolean(fieldErrors.title)}
                disabled={saving}
              />
            </FormField>
            <FormField
              label="Display order"
              htmlFor="checkpoint-order"
              error={fieldErrors.displayOrder}
            >
              <Input
                id="checkpoint-order"
                type="number"
                min={1}
                max={9999}
                value={form.displayOrder}
                onChange={(event) =>
                  setForm((current) => ({ ...current, displayOrder: event.target.value }))
                }
                invalid={Boolean(fieldErrors.displayOrder)}
                disabled={saving}
              />
            </FormField>
          </div>
          <FormField
            label="Code"
            htmlFor="checkpoint-code"
            error={fieldErrors.code}
            hint="Uppercase letters, numbers and underscores only (2–40 characters). Shown in reports and audit history."
          >
            <Input
              id="checkpoint-code"
              value={form.code}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  code: event.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '_'),
                }))
              }
              maxLength={40}
              placeholder="e.g. BRAKE_PEDAL_FREE_PLAY"
              className="font-mono"
              invalid={Boolean(fieldErrors.code)}
              disabled={saving}
            />
          </FormField>
          <FormField
            label="Description / work instruction"
            htmlFor="checkpoint-description"
            error={fieldErrors.description}
            optional
          >
            <Textarea
              id="checkpoint-description"
              value={form.description}
              onChange={(event) =>
                setForm((current) => ({ ...current, description: event.target.value }))
              }
              maxLength={1000}
              placeholder="What should the inspector verify?"
              className="min-h-[88px]"
              disabled={saving}
            />
          </FormField>
          <label className="inline-flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(event) =>
                setForm((current) => ({ ...current, isActive: event.target.checked }))
              }
              disabled={saving}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            <span>
              <span className="font-medium text-slate-800">Active checkpoint</span>
              <span className="mt-0.5 block text-xs text-slate-500">
                Active checkpoints appear on new vehicles and are added to existing inspection
                sheets. Inactive checkpoints remain visible on sheets that already have them, but
                new vehicles will not include them.
              </span>
            </span>
          </label>
        </form>
      </Modal>

      <Modal
        open={Boolean(deactivateTarget)}
        onClose={() => {
          if (!busyId) setDeactivateTarget(null);
        }}
        title="Deactivate checkpoint?"
        description="Deactivated checkpoints are not added to new vehicle sheets. Existing inspection records, values and history are preserved."
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setDeactivateTarget(null)}
              disabled={Boolean(busyId)}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              leftIcon={<PowerOff className="h-4 w-4" />}
              loading={Boolean(busyId)}
              loadingText="Deactivating…"
              onClick={() => void handleDeactivate()}
            >
              Deactivate checkpoint
            </Button>
          </>
        }
      >
        {deactivateTarget ? (
          <p className="text-sm text-slate-600">
            <span className="font-medium text-slate-900">{deactivateTarget.title}</span>{' '}
            <span className="font-mono text-xs text-slate-500">({deactivateTarget.code})</span> is
            currently used on {deactivateTarget.inspection_count ?? 0} sheet(s).
          </p>
        ) : null}
      </Modal>
    </div>
  );
}
