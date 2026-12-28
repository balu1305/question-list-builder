import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CheckSquare,
  FileBarChart,
  FileSpreadsheet,
  FileText,
  RefreshCw,
  Search,
  Square,
} from 'lucide-react';
import { Alert } from '@/components/common/Alert';
import { Button } from '@/components/common/Button';
import { Card } from '@/components/common/Card';
import { EmptyState } from '@/components/common/EmptyState';
import { Input } from '@/components/common/Input';
import { ProgressBar } from '@/components/common/ProgressBar';
import { Spinner } from '@/components/common/Spinner';
import { useToast } from '@/components/common/toast-context';
import { ConnectionPill } from '@/components/inspection/ConnectionPill';
import { useAuth } from '@/hooks/useAuth';
import { useRealtimeInspections } from '@/hooks/useRealtimeInspections';
import { getErrorMessage } from '@/lib/errors';
import { progressPercent } from '@/lib/inspection-utils';
import { cn, formatDateTime } from '@/lib/utils';
import {
  getInspectionState,
  getReportData,
  listInspections,
} from '@/services/inspection.service';
import {
  exportConsolidatedExcel,
  exportConsolidatedPdf,
  exportIndividualExcel,
  exportIndividualPdf,
} from '@/services/inspection-export.service';
import type { InspectionScope, InspectionSummary } from '@/types/inspection';

export function ReportsPage() {
  const { role } = useAuth();
  const { success: toastSuccess, error: toastError } = useToast();

  const [scope, setScope] = useState<InspectionScope>('all');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [inspections, setInspections] = useState<InspectionSummary[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const requestSeq = useRef(0);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput), 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const load = useCallback(
    async (silent = false) => {
      const seq = ++requestSeq.current;
      if (!silent) setLoading(true);
      try {
        const data = await listInspections({ scope, search });
        if (seq !== requestSeq.current) return;
        setInspections(data);
        setSelected((current) => {
          const validIds = new Set(data.map((item) => item.id));
          const next = new Set<string>();
          for (const id of current) if (validIds.has(id)) next.add(id);
          return next;
        });
        setError(null);
      } catch (caught) {
        if (seq !== requestSeq.current) return;
        if (!silent) {
          setError(getErrorMessage(caught, "We couldn't load vehicles for reporting."));
        }
      } finally {
        if (seq === requestSeq.current) setLoading(false);
      }
    },
    [scope, search],
  );

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
    };
  }, [load]);

  const realtimeTimer = useRef<number | null>(null);
  const { connectionStatus } = useRealtimeInspections({
    enabled: role === 'admin' || role === 'inspector' || role === 'viewer',
    onHint: () => {
      if (realtimeTimer.current) window.clearTimeout(realtimeTimer.current);
      realtimeTimer.current = window.setTimeout(() => void load(true), 250);
    },
  });
  useEffect(
    () => () => {
      if (realtimeTimer.current) window.clearTimeout(realtimeTimer.current);
    },
    [],
  );

  const allSelected = inspections.length > 0 && inspections.every((item) => selected.has(item.id));
  const selectedCount = selected.size;

  const toggleAll = () => {
    if (allSelected) setSelected(new Set());
    else setSelected(new Set(inspections.map((item) => item.id)));
  };

  const toggleOne = (id: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const idsToExport = useMemo(() => {
    if (selectedCount > 0) return inspections.filter((item) => selected.has(item.id)).map((item) => item.id);
    return inspections.map((item) => item.id);
  }, [inspections, selected, selectedCount]);

  const handleConsolidated = async (kind: 'xlsx' | 'pdf') => {
    if (idsToExport.length === 0) {
      toastError('Select at least one vehicle to export.');
      return;
    }
    setBusy(`consolidated-${kind}`);
    try {
      const data = await getReportData(idsToExport);
      if (data.inspections.length === 0) {
        toastError('No report data was returned for the selected vehicles.');
        return;
      }
      if (kind === 'xlsx') exportConsolidatedExcel(data.inspections);
      else exportConsolidatedPdf(data.inspections);
      toastSuccess(
        `Consolidated ${kind === 'xlsx' ? 'Excel' : 'PDF'} report downloaded (${data.inspections.length} vehicle(s)).`,
      );
    } catch (caught) {
      toastError(getErrorMessage(caught, "We couldn't build the report data. Please try again."));
    } finally {
      setBusy(null);
    }
  };

  const handleIndividual = async (id: string, kind: 'excel' | 'pdf') => {
    setBusy(`${kind}-${id}`);
    try {
      const state = await getInspectionState(id);
      if (kind === 'excel') exportIndividualExcel(state);
      else exportIndividualPdf(state);
      toastSuccess(
        `${kind === 'excel' ? 'Excel' : 'PDF'} report downloaded for ${state.inspection.vin}.`,
      );
    } catch (caught) {
      toastError(getErrorMessage(caught, "We couldn't generate the report. Please try again."));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
            Exports & historical records
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
            Reports
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-500">
            Download an individual VIN inspection as Excel or PDF, or export a consolidated
            multi-vehicle Excel workbook with summary, checkpoint and issue sheets.
          </p>
        </div>
        <ConnectionPill status={connectionStatus} />
      </div>

      <Card className="p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div>
              <label
                htmlFor="report-scope"
                className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500"
              >
                Vehicle scope
              </label>
              <select
                id="report-scope"
                value={scope}
                onChange={(event) => setScope(event.target.value as InspectionScope)}
                className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 shadow-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              >
                <option value="all">All vehicles</option>
                <option value="active">Active vehicles</option>
                <option value="archived">Archived vehicles</option>
              </select>
            </div>
            <div className="min-w-[220px]">
              <label
                htmlFor="report-search"
                className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500"
              >
                Search
              </label>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <Input
                  id="report-search"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder="VIN, model, checkpoint…"
                  className="pl-9"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              leftIcon={<RefreshCw className="h-4 w-4" />}
              onClick={() => void load()}
              disabled={loading}
            >
              Refresh
            </Button>
            <Button
              leftIcon={<FileSpreadsheet className="h-4 w-4" />}
              loading={busy === 'consolidated-xlsx'}
              loadingText="Building…"
              onClick={() => void handleConsolidated('xlsx')}
              disabled={idsToExport.length === 0}
            >
              Consolidated Excel
              {selectedCount > 0 ? ` (${selectedCount})` : ''}
            </Button>
            <Button
              variant="secondary"
              leftIcon={<FileText className="h-4 w-4" />}
              loading={busy === 'consolidated-pdf'}
              loadingText="Building…"
              onClick={() => void handleConsolidated('pdf')}
              disabled={idsToExport.length === 0}
            >
              Consolidated PDF
            </Button>
          </div>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          {selectedCount > 0
            ? `Exporting ${selectedCount} selected vehicle(s).`
            : `No selection — consolidated export will include all ${inspections.length} filtered vehicle(s).`}
        </p>
      </Card>

      {error ? (
        <Alert tone="error" title="Reports unavailable">
          {error}
        </Alert>
      ) : null}

      {loading ? (
        <Card className="flex items-center justify-center gap-3 p-10 text-sm text-slate-500">
          <Spinner label="Loading report vehicles" />
          Loading vehicles…
        </Card>
      ) : inspections.length === 0 ? (
        <EmptyState
          icon={FileBarChart}
          title="No vehicles available for reports"
          description="Add or inspect a vehicle first, or adjust the search/scope filters."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 sm:px-5">
            <button
              type="button"
              onClick={toggleAll}
              className="inline-flex items-center gap-2 text-sm font-medium text-slate-700 hover:text-teal-700"
            >
              {allSelected ? (
                <CheckSquare className="h-4 w-4 text-teal-700" aria-hidden="true" />
              ) : (
                <Square className="h-4 w-4 text-slate-400" aria-hidden="true" />
              )}
              {allSelected ? 'Clear selection' : 'Select all filtered'}
            </button>
            <p className="text-xs text-slate-500">{inspections.length} vehicle(s)</p>
          </div>

          <ul className="divide-y divide-slate-100">
            {inspections.map((summary) => {
              const percent = progressPercent(summary.checked_count, summary.total_checkpoints);
              const checked = selected.has(summary.id);
              const issueCount = summary.not_ok_count + summary.minor_issue_count;
              return (
                <li key={summary.id} className="flex flex-col gap-3 px-4 py-4 sm:px-5 lg:flex-row lg:items-center">
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <button
                      type="button"
                      onClick={() => toggleOne(summary.id)}
                      aria-label={`${checked ? 'Deselect' : 'Select'} ${summary.vin}`}
                      aria-pressed={checked}
                      className="mt-0.5 rounded-md p-0.5 text-slate-500 hover:bg-slate-100 hover:text-teal-700 focus-visible:outline-2 focus-visible:outline-teal-700"
                    >
                      {checked ? (
                        <CheckSquare className="h-5 w-5 text-teal-700" aria-hidden="true" />
                      ) : (
                        <Square className="h-5 w-5 text-slate-300" aria-hidden="true" />
                      )}
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          to={`/inspections/${summary.id}`}
                          className="font-mono text-sm font-semibold text-slate-900 underline-offset-4 hover:text-teal-700 hover:underline"
                        >
                          {summary.vin}
                        </Link>
                        {summary.is_archived ? (
                          <span className="rounded-full border border-slate-300 bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                            Archived
                          </span>
                        ) : null}
                        {summary.not_ok_count > 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                            {summary.not_ok_count} Not OK
                          </span>
                        ) : null}
                        {summary.minor_issue_count > 0 ? (
                          <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                            {summary.minor_issue_count} Minor
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {[summary.model, summary.production_line].filter(Boolean).join(' · ') ||
                          'No model / line'}
                        {' · '}Last updated by {summary.last_updated_by_name} ·{' '}
                        {formatDateTime(summary.last_updated_at)}
                      </p>
                      <div className="mt-2 flex items-center gap-2">
                        <ProgressBar
                          value={percent}
                          tone={summary.not_ok_count > 0 ? 'red' : percent === 100 ? 'green' : 'teal'}
                          className="max-w-[220px]"
                          label={`${summary.vin} progress`}
                        />
                        <span className="text-xs font-medium text-slate-600">
                          {summary.checked_count}/{summary.total_checkpoints} ({percent}%)
                        </span>
                        {issueCount > 0 ? (
                          <span className="text-xs text-slate-500">· {issueCount} issue(s)</span>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2 pl-8 lg:pl-0">
                    <Button
                      size="sm"
                      variant="secondary"
                      leftIcon={<FileSpreadsheet className="h-4 w-4" />}
                      loading={busy === `excel-${summary.id}`}
                      loadingText="Exporting…"
                      onClick={() => void handleIndividual(summary.id, 'excel')}
                      disabled={busy !== null}
                      className={cn(busy && busy !== `excel-${summary.id}` && 'opacity-60')}
                    >
                      Excel
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      leftIcon={<FileText className="h-4 w-4" />}
                      loading={busy === `pdf-${summary.id}`}
                      loadingText="Exporting…"
                      onClick={() => void handleIndividual(summary.id, 'pdf')}
                      disabled={busy !== null}
                      className={cn(busy && busy !== `pdf-${summary.id}` && 'opacity-60')}
                    >
                      PDF
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}
