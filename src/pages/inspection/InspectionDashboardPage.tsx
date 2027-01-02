import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CircleDot,
  ClipboardList,
  Clock,
  Download,
  FileBarChart,
  FileSpreadsheet,
  FileText,
  Filter,
  Plus,
  RefreshCw,
  Search,
  Share2,
  Truck,
  X,
} from 'lucide-react';
import { Alert } from '@/components/common/Alert';
import { Button } from '@/components/common/Button';
import { Card } from '@/components/common/Card';
import { CopyButton } from '@/components/common/CopyButton';
import { EmptyState } from '@/components/common/EmptyState';
import { FormField } from '@/components/common/FormField';
import { Input } from '@/components/common/Input';
import { ProgressBar } from '@/components/common/ProgressBar';
import { Spinner } from '@/components/common/Spinner';
import { useToast } from '@/components/common/toast-context';
import { ActivityFeed } from '@/components/inspection/ActivityFeed';
import { ConnectionPill } from '@/components/inspection/ConnectionPill';
import {
  CreateVehicleModal,
  type CreatedVehicleResult,
} from '@/components/inspection/CreateVehicleModal';
import { StatusBadge } from '@/components/inspection/StatusBadge';
import { useAuth } from '@/hooks/useAuth';
import { useRealtimeInspections } from '@/hooks/useRealtimeInspections';
import { getErrorMessage } from '@/lib/errors';
import { progressPercent } from '@/lib/inspection-utils';
import { cn, formatDateTime } from '@/lib/utils';
import {
  getRecentActivity,
  getReportData,
  listInspections,
} from '@/services/inspection.service';
import {
  exportConsolidatedExcel,
  exportConsolidatedPdf,
} from '@/services/inspection-export.service';
import {
  CHECKPOINT_STATUSES,
  CHECKPOINT_STATUS_META,
  type CheckpointStatus,
  type InspectionActivity,
  type InspectionFilters,
  type InspectionScope,
  type InspectionSummary,
} from '@/types/inspection';

const SCOPE_TABS: Array<{ value: InspectionScope; label: string }> = [
  { value: 'active', label: 'Active vehicles' },
  { value: 'archived', label: 'Archived' },
  { value: 'all', label: 'All' },
];

const EMPTY_FILTERS: InspectionFilters = {
  scope: 'active',
  search: '',
  status: '',
  user: '',
  dateFrom: '',
  dateTo: '',
};

function hasActiveFilters(filters: InspectionFilters): boolean {
  return Boolean(
    filters.search?.trim() ||
      filters.status ||
      filters.user?.trim() ||
      filters.dateFrom ||
      filters.dateTo,
  );
}

function isComplete(summary: InspectionSummary): boolean {
  return summary.total_checkpoints > 0 && summary.not_checked_count === 0;
}

export function InspectionDashboardPage() {
  const navigate = useNavigate();
  const { role, canEdit, profile } = useAuth();
  const { success: toastSuccess, info: toastInfo, error: toastError } = useToast();

  const [filters, setFilters] = useState<InspectionFilters>(EMPTY_FILTERS);
  const [searchInput, setSearchInput] = useState('');
  const [inspections, setInspections] = useState<InspectionSummary[]>([]);
  const [activity, setActivity] = useState<InspectionActivity[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activityError, setActivityError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [bulkDownload, setBulkDownload] = useState<'excel' | 'pdf' | null>(null);

  const requestSeq = useRef(0);

  // Debounce the free-text search box into the applied filters.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setFilters((current) =>
        current.search === searchInput ? current : { ...current, search: searchInput },
      );
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadInspections = useCallback(
    async (options: { silent?: boolean } = {}) => {
      const seq = ++requestSeq.current;
      if (options.silent) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const data = await listInspections(filters);
        if (seq !== requestSeq.current) return;
        setInspections(data);
        setLastSyncedAt(new Date());
      } catch (caught) {
        if (seq !== requestSeq.current) return;
        setError(
          getErrorMessage(caught, "We couldn't load the inspection dashboard. Please try again."),
        );
      } finally {
        if (seq === requestSeq.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [filters],
  );

  const loadActivity = useCallback(async (options: { silent?: boolean } = {}) => {
    try {
      const data = await getRecentActivity(25);
      setActivity(data);
      setActivityError(null);
    } catch (caught) {
      if (!options.silent) {
        setActivityError(
          getErrorMessage(caught, "We couldn't load recent activity. Please try again."),
        );
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadInspections();
    });
    return () => {
      active = false;
    };
  }, [loadInspections]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadActivity();
    });
    return () => {
      active = false;
    };
  }, [loadActivity]);

  const refreshTimer = useRef<number | null>(null);
  const handleRealtimeHint = useCallback(
    (hint: { type: string; actorName?: string; checkpointTitle?: string; status?: string }) => {
      if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
      refreshTimer.current = window.setTimeout(() => {
        void loadInspections({ silent: true });
        void loadActivity({ silent: true });
      }, 150);
      if (hint.type === 'checkpoint_updated' && hint.actorName && hint.checkpointTitle) {
        const statusLabel = hint.status
          ? CHECKPOINT_STATUS_META[hint.status as CheckpointStatus]?.label
          : '';
        toastInfo(
          `${hint.actorName} updated ${hint.checkpointTitle}${statusLabel ? ` → ${statusLabel}` : ''}.`,
        );
      }
    },
    [loadInspections, loadActivity, toastInfo],
  );

  useEffect(
    () => () => {
      if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
    },
    [],
  );

  const { connectionStatus } = useRealtimeInspections({
    enabled: role === 'admin' || role === 'inspector' || role === 'viewer',
    onHint: handleRealtimeHint,
  });

  const stats = useMemo(() => {
    const active = inspections.filter((item) => !item.is_archived);
    const completed = active.filter(isComplete);
    const critical = active.reduce(
      (sum, item) => sum + item.not_ok_count + item.minor_issue_count,
      0,
    );
    const totalCheckpoints = active.reduce(
      (sum, item) => sum + item.total_checkpoints,
      0,
    );
    const checkedCheckpoints = active.reduce(
      (sum, item) => sum + item.checked_count,
      0,
    );
    return {
      activeCount: active.length,
      completedCount: completed.length,
      pendingCount: Math.max(0, active.length - completed.length),
      criticalCount: critical,
      totalCheckpoints,
      checkedCheckpoints,
    };
  }, [inspections]);

  const updateFilter = <K extends keyof InspectionFilters>(
    key: K,
    value: InspectionFilters[K],
  ) => {
    setFilters((current) => ({ ...current, [key]: value }));
  };

  const resetFilters = () => {
    setSearchInput('');
    setFilters((current) => ({ ...EMPTY_FILTERS, scope: current.scope ?? 'active' }));
  };

  const handleDownloadAllActive = async (kind: 'excel' | 'pdf') => {
    if (bulkDownload) return;
    setBulkDownload(kind);
    try {
      // Always export every active VIN, independent of the current dashboard filters.
      const activeVehicles = await listInspections({ scope: 'active' });
      if (activeVehicles.length === 0) {
        toastInfo('There are no active VINs to download yet.');
        return;
      }
      const data = await getReportData(activeVehicles.map((vehicle) => vehicle.id));
      if (data.inspections.length === 0) {
        toastError('No active vehicle data was returned for the download.');
        return;
      }
      if (kind === 'excel') exportConsolidatedExcel(data.inspections);
      else exportConsolidatedPdf(data.inspections);
      toastSuccess(
        `Downloaded ${data.inspections.length} active VIN(s) as one ${kind === 'excel' ? 'Excel' : 'PDF'} file.`,
      );
    } catch (caught) {
      toastError(
        getErrorMessage(caught, "We couldn't download the active VIN reports. Please try again."),
      );
    } finally {
      setBulkDownload(null);
    }
  };

  const handleVehiclesAdded = (results: CreatedVehicleResult[], failures: string[]) => {
    const created = results.filter((result) => result.created);
    const existing = results.length - created.length;
    const parts: string[] = [];
    if (created.length > 0) parts.push(`${created.length} new inspection(s) created`);
    if (existing > 0) parts.push(`${existing} existing VIN(s) reused`);

    if (failures.length > 0) {
      // Keep the modal open so the per-VIN failures stay visible, but refresh
      // the dashboard for whatever succeeded.
      if (results.length > 0) {
        toastInfo(`${parts.join(' · ')}. ${failures.length} VIN(s) still failed.`);
        void loadInspections({ silent: true });
        void loadActivity({ silent: true });
      }
      return;
    }

    setCreateOpen(false);
    if (results.length === 1) {
      const result = results[0]!;
      if (result.created) {
        toastSuccess(`Inspection sheet created for ${result.vin}.`);
      } else {
        toastInfo(`${result.vin} already exists — opening its existing inspection.`);
      }
      navigate(`/inspections/${result.id}`);
      return;
    }
    toastSuccess(`${parts.join(' · ')}.`);
    void loadInspections({ silent: true });
    void loadActivity({ silent: true });
  };

  const appliedFilterCount = [
    filters.search?.trim(),
    filters.status,
    filters.user?.trim(),
    filters.dateFrom,
    filters.dateTo,
  ].filter(Boolean).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
            Assembly line quality control
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
            Inspection dashboard
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-500">
            Track every vehicle by VIN, follow checkpoint progress in real time, and surface
            critical concerns before release.
            {profile?.display_name ? ` Signed in as ${profile.display_name} (${role}).` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ConnectionPill status={connectionStatus} />
          <Button
            variant="secondary"
            leftIcon={<RefreshCw className={cn('h-4 w-4', refreshing && 'animate-spin')} />}
            onClick={() => {
              void loadInspections({ silent: true });
              void loadActivity({ silent: true });
            }}
            disabled={loading || refreshing}
          >
            Refresh
          </Button>
          <Link
            to="/reports"
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-700 shadow-sm transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
          >
            <FileBarChart className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Reports</span>
          </Link>
          {canEdit ? (
            <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setCreateOpen(true)}>
              Add vehicles
            </Button>
          ) : null}
        </div>
      </div>

      {/* Super download: all active VINs in one Excel or PDF file */}
      <Card className="border-teal-200 bg-gradient-to-r from-teal-50/70 via-white to-white p-4 sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-600 text-white shadow-sm">
              <Download className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-900 sm:text-base">
                Super Download — All Active VINs
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-600 sm:text-sm">
                Download every active VIN ({loading ? '…' : stats.activeCount}) into a single PDF
                or Excel file, grouped and labelled by VIN number. Archived vehicles are excluded.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button
              leftIcon={<FileText className="h-4 w-4" aria-hidden="true" />}
              loading={bulkDownload === 'pdf'}
              loadingText="Building PDF…"
              disabled={bulkDownload !== null}
              onClick={() => void handleDownloadAllActive('pdf')}
            >
              All Active VINs PDF
            </Button>
            <Button
              variant="secondary"
              leftIcon={<FileSpreadsheet className="h-4 w-4" aria-hidden="true" />}
              loading={bulkDownload === 'excel'}
              loadingText="Building Excel…"
              disabled={bulkDownload !== null}
              onClick={() => void handleDownloadAllActive('excel')}
            >
              All Active VINs Excel
            </Button>
          </div>
        </div>
      </Card>

      {/* Summary stats */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Active vehicles
            </p>
            <Truck className="h-4 w-4 text-teal-600" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">
            {loading ? '—' : stats.activeCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {loading
              ? 'Loading…'
              : `${stats.checkedCheckpoints} / ${stats.totalCheckpoints} checkpoints checked`}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Completed
            </p>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">
            {loading ? '—' : stats.completedCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">All checkpoints answered</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Pending</p>
            <CircleDot className="h-4 w-4 text-amber-500" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">
            {loading ? '—' : stats.pendingCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">Inspections still in progress</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Critical concerns
            </p>
            <AlertTriangle className="h-4 w-4 text-red-500" aria-hidden="true" />
          </div>
          <p
            className={cn(
              'mt-2 text-2xl font-semibold tracking-tight',
              stats.criticalCount > 0 ? 'text-red-700' : 'text-slate-900',
            )}
          >
            {loading ? '—' : stats.criticalCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">Not OK + Minor Issue checkpoints</p>
        </Card>
      </div>

      {/* Filters */}
      <Card className="p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1" role="tablist" aria-label="Vehicle scope">
            {SCOPE_TABS.map((tab) => (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={(filters.scope ?? 'active') === tab.value}
                onClick={() => updateFilter('scope', tab.value)}
                className={cn(
                  'rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-teal-700',
                  (filters.scope ?? 'active') === tab.value
                    ? 'bg-white text-teal-800 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900',
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
          {hasActiveFilters(filters) ? (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<X className="h-4 w-4" />}
              onClick={resetFilters}
            >
              Clear {appliedFilterCount > 0 ? `${appliedFilterCount} filter(s)` : 'filters'}
            </Button>
          ) : null}
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <FormField label="Search" htmlFor="filter-search" className="sm:col-span-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <Input
                id="filter-search"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="VIN, model, checkpoint, remarks…"
                className="pl-9"
              />
            </div>
          </FormField>

          <FormField label="Checkpoint status" htmlFor="filter-status">
            <select
              id="filter-status"
              value={filters.status ?? ''}
              onChange={(event) =>
                updateFilter('status', event.target.value as CheckpointStatus | '')
              }
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 shadow-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
            >
              <option value="">Any status</option>
              {CHECKPOINT_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {CHECKPOINT_STATUS_META[status].label}
                </option>
              ))}
            </select>
          </FormField>

          <FormField label="Updated by user" htmlFor="filter-user">
            <Input
              id="filter-user"
              value={filters.user ?? ''}
              onChange={(event) => updateFilter('user', event.target.value)}
              placeholder="User name"
            />
          </FormField>

          <div className="grid grid-cols-2 gap-2">
            <FormField label="From date" htmlFor="filter-date-from">
              <Input
                id="filter-date-from"
                type="date"
                value={filters.dateFrom ?? ''}
                onChange={(event) => updateFilter('dateFrom', event.target.value)}
              />
            </FormField>
            <FormField label="To date" htmlFor="filter-date-to">
              <Input
                id="filter-date-to"
                type="date"
                value={filters.dateTo ?? ''}
                onChange={(event) => updateFilter('dateTo', event.target.value)}
              />
            </FormField>
          </div>
        </div>
        {lastSyncedAt ? (
          <p className="mt-3 text-xs text-slate-400" aria-live="polite">
            Last synced {formatDateTime(lastSyncedAt)}
          </p>
        ) : null}
      </Card>

      {error ? (
        <Alert
          tone="error"
          title="Dashboard unavailable"
          action={
            <Button variant="secondary" size="sm" onClick={() => void loadInspections()}>
              Try again
            </Button>
          }
        >
          {error}
        </Alert>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          {loading ? (
            <Card className="flex items-center justify-center gap-3 p-10 text-sm text-slate-500">
              <Spinner label="Loading inspections" />
              Loading vehicle inspections…
            </Card>
          ) : inspections.length === 0 ? (
            <EmptyState
              icon={ClipboardList}
              title={
                hasActiveFilters(filters)
                  ? 'No vehicles match these filters'
                  : filters.scope === 'archived'
                    ? 'No archived vehicles'
                    : 'No vehicle inspections yet'
              }
              description={
                hasActiveFilters(filters)
                  ? 'Try clearing a filter or searching by a different VIN, checkpoint or user.'
                  : canEdit
                    ? 'Add a VIN to automatically create a 54-checkpoint inspection sheet. Existing VINs open their saved sheet.'
                    : 'Vehicles added by the inspection team will appear here in real time.'
              }
              action={
                hasActiveFilters(filters) ? (
                  <Button variant="secondary" leftIcon={<Filter className="h-4 w-4" />} onClick={resetFilters}>
                    Clear filters
                  </Button>
                ) : canEdit ? (
                  <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setCreateOpen(true)}>
                    Add vehicles
                  </Button>
                ) : null
              }
            />
          ) : (
            <div className="space-y-3" data-testid="inspection-list">
              {inspections.map((summary) => {
                const percent = progressPercent(summary.checked_count, summary.total_checkpoints);
                const complete = isComplete(summary);
                return (
                  <Card key={summary.id} className="overflow-hidden">
                    <div className="flex flex-col gap-4 p-4 sm:p-5">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              to={`/inspections/${summary.id}`}
                              className="font-mono text-base font-semibold tracking-tight text-slate-900 underline-offset-4 hover:text-teal-700 hover:underline focus-visible:outline-2 focus-visible:outline-teal-700"
                            >
                              {summary.vin}
                            </Link>
                            {summary.is_archived ? (
                              <span className="inline-flex items-center rounded-full border border-slate-300 bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                                Archived
                              </span>
                            ) : complete ? (
                              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                Complete
                              </span>
                            ) : (
                              <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800">
                                In progress
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-sm text-slate-600">
                            {[summary.model, summary.production_line].filter(Boolean).join(' · ') ||
                              'No model / line specified'}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                          <CopyButton
                            value={
                              typeof window !== 'undefined'
                                ? `${window.location.origin}/inspections/${summary.id}`
                                : `/inspections/${summary.id}`
                            }
                            label="Share"
                            copiedLabel="Link copied"
                            size="sm"
                            variant="secondary"
                            icon={<Share2 className="h-4 w-4" aria-hidden="true" />}
                            ariaLabel={`Share inspection link for ${summary.vin}`}
                          />
                          <Link to={`/inspections/${summary.id}`}>
                            <Button
                              size="sm"
                              variant="secondary"
                              rightIcon={<ArrowRight className="h-4 w-4" />}
                            >
                              Open sheet
                            </Button>
                          </Link>
                        </div>
                      </div>

                      <div>
                        <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-slate-700">
                            {summary.checked_count} of {summary.total_checkpoints} checkpoints checked
                          </span>
                          <span className="font-semibold text-slate-900">{percent}%</span>
                        </div>
                        <ProgressBar
                          value={percent}
                          tone={
                            summary.not_ok_count > 0
                              ? 'red'
                              : complete
                                ? 'green'
                                : summary.minor_issue_count > 0
                                  ? 'amber'
                                  : 'teal'
                          }
                          label={`${summary.vin} inspection progress`}
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                          OK {summary.ok_count}
                        </span>
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">
                          <span className="h-1.5 w-1.5 rounded-full bg-red-500" aria-hidden="true" />
                          Not OK {summary.not_ok_count}
                        </span>
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">
                          <span className="h-1.5 w-1.5 rounded-full bg-amber-400" aria-hidden="true" />
                          Minor {summary.minor_issue_count}
                        </span>
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-600">
                          <span className="h-1.5 w-1.5 rounded-full bg-slate-400" aria-hidden="true" />
                          NA {summary.na_count}
                        </span>
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-500">
                          Not checked {summary.not_checked_count}
                        </span>
                      </div>

                      {summary.critical_concerns.length > 0 ? (
                        <div className="rounded-xl border border-red-100 bg-red-50/60 p-3">
                          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-red-800">
                            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                            Critical concerns ({summary.critical_concerns.length})
                          </p>
                          <ul className="mt-2 space-y-1.5">
                            {summary.critical_concerns.slice(0, 3).map((concern) => (
                              <li
                                key={concern.item_id}
                                className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-700"
                              >
                                <StatusBadge status={concern.status} />
                                <span className="font-medium text-slate-800">
                                  {concern.checkpoint_title}
                                </span>
                                {concern.remarks ? (
                                  <span className="min-w-0 truncate text-slate-600">
                                    — {concern.remarks}
                                  </span>
                                ) : null}
                              </li>
                            ))}
                          </ul>
                          {summary.critical_concerns.length > 3 ? (
                            <p className="mt-1.5 text-xs text-red-700">
                              +{summary.critical_concerns.length - 3} more on this vehicle
                            </p>
                          ) : null}
                        </div>
                      ) : null}

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1.5">
                          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                          Updated by{' '}
                          <span className="font-medium text-slate-700">
                            {summary.last_updated_by_name}
                          </span>{' '}
                          · {formatDateTime(summary.last_updated_at)}
                        </span>
                        <span>Created by {summary.created_by_name}</span>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>

        {/* Live activity column */}
        <aside className="min-w-0">
          <Card className="xl:sticky xl:top-24">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3.5">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-teal-600" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-slate-900">Live activity</h2>
              </div>
              <Link
                to="/activity"
                className="text-xs font-medium text-teal-700 underline-offset-2 hover:text-teal-800 hover:underline"
              >
                View all
              </Link>
            </div>
            <div className="max-h-[520px] overflow-y-auto px-4">
              {activityError ? (
                <p className="py-6 text-sm text-red-700">{activityError}</p>
              ) : (
                <ActivityFeed
                  activity={activity}
                  showVin
                  compact
                  emptyMessage="No activity yet. Updates from your team will appear here live."
                />
              )}
            </div>
          </Card>
        </aside>
      </div>

      {createOpen ? (
        <CreateVehicleModal
          open
          onClose={() => setCreateOpen(false)}
          onCompleted={handleVehiclesAdded}
        />
      ) : null}
    </div>
  );
}
