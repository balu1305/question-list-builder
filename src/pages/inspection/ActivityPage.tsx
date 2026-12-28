import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, RefreshCw, Search } from 'lucide-react';
import { Alert } from '@/components/common/Alert';
import { Button } from '@/components/common/Button';
import { Card } from '@/components/common/Card';
import { EmptyState } from '@/components/common/EmptyState';
import { Input } from '@/components/common/Input';
import { Spinner } from '@/components/common/Spinner';
import { useToast } from '@/components/common/toast-context';
import { ActivityFeed } from '@/components/inspection/ActivityFeed';
import { ConnectionPill } from '@/components/inspection/ConnectionPill';
import { useAuth } from '@/hooks/useAuth';
import { useRealtimeInspections } from '@/hooks/useRealtimeInspections';
import { getErrorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/utils';
import { getRecentActivity } from '@/services/inspection.service';
import type { InspectionActivity } from '@/types/inspection';

const ACTION_FILTERS: Array<{ value: string; label: string }> = [
  { value: '', label: 'All actions' },
  { value: 'checkpoint_updated', label: 'Checkpoint updates' },
  { value: 'vehicle_created', label: 'Vehicles added' },
  { value: 'vehicle_metadata_updated', label: 'Vehicle details updated' },
  { value: 'vehicle_archived', label: 'Archived' },
  { value: 'vehicle_restored', label: 'Restored' },
];

export function ActivityPage() {
  const { role } = useAuth();
  const { info: toastInfo } = useToast();
  const [activity, setActivity] = useState<InspectionActivity[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [limit, setLimit] = useState(150);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const requestSeq = useRef(0);

  const load = useCallback(
    async (options: { silent?: boolean } = {}) => {
      const seq = ++requestSeq.current;
      if (options.silent) setRefreshing(true);
      else setLoading(true);
      try {
        const data = await getRecentActivity(limit);
        if (seq !== requestSeq.current) return;
        setActivity(data);
        setLastUpdated(new Date());
        setError(null);
      } catch (caught) {
        if (seq !== requestSeq.current) return;
        if (!options.silent) {
          setError(getErrorMessage(caught, "We couldn't load the activity log. Please try again."));
        }
      } finally {
        if (seq === requestSeq.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [limit],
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

  const refreshTimer = useRef<number | null>(null);
  const { connectionStatus } = useRealtimeInspections({
    enabled: role === 'admin' || role === 'inspector' || role === 'viewer',
    onHint: (hint) => {
      if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
      refreshTimer.current = window.setTimeout(() => void load({ silent: true }), 200);
      if (hint.type === 'checkpoint_updated' && hint.actorName) {
        toastInfo(`${hint.actorName} updated ${hint.checkpointTitle ?? 'a checkpoint'}.`);
      }
    },
  });

  useEffect(
    () => () => {
      if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
    },
    [],
  );

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return activity.filter((entry) => {
      if (actionFilter && entry.action !== actionFilter) return false;
      if (!needle) return true;
      const haystack = [
        entry.actor_name,
        entry.vin,
        entry.model,
        entry.checkpoint_code,
        entry.checkpoint_title,
        entry.action,
        JSON.stringify(entry.old_value ?? {}),
        JSON.stringify(entry.new_value ?? {}),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [activity, actionFilter, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
            Audit trail
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
            Live activity log
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-500">
            Every vehicle creation, status change, remark and measurement edit from the whole team,
            newest first — with previous values preserved for traceability.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ConnectionPill status={connectionStatus} />
          <Button
            variant="secondary"
            leftIcon={<RefreshCw className={refreshing ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />}
            onClick={() => void load({ silent: true })}
            disabled={loading || refreshing}
          >
            Refresh
          </Button>
        </div>
      </div>

      <Card className="p-4 sm:p-5">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_220px_160px]">
          <div>
            <label
              htmlFor="activity-search"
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
                id="activity-search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="User, VIN, checkpoint, remark…"
                className="pl-9"
              />
            </div>
          </div>
          <div>
            <label
              htmlFor="activity-action"
              className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500"
            >
              Action
            </label>
            <select
              id="activity-action"
              value={actionFilter}
              onChange={(event) => setActionFilter(event.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 shadow-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
            >
              {ACTION_FILTERS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="activity-limit"
              className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500"
            >
              Show latest
            </label>
            <select
              id="activity-limit"
              value={limit}
              onChange={(event) => setLimit(Number(event.target.value))}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 shadow-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
            >
              <option value={50}>50 entries</option>
              <option value={150}>150 entries</option>
              <option value={300}>300 entries</option>
              <option value={500}>500 entries</option>
            </select>
          </div>
        </div>
        {lastUpdated ? (
          <p className="mt-3 text-xs text-slate-400" aria-live="polite">
            Showing {filtered.length} of {activity.length} entries · Last synced{' '}
            {formatDateTime(lastUpdated)}
          </p>
        ) : null}
      </Card>

      {error ? (
        <Alert tone="error" title="Activity unavailable">
          {error}
        </Alert>
      ) : null}

      {loading ? (
        <Card className="flex items-center justify-center gap-3 p-10 text-sm text-slate-500">
          <Spinner label="Loading activity" />
          Loading activity log…
        </Card>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Activity}
          title={activity.length === 0 ? 'No activity recorded yet' : 'No activity matches these filters'}
          description={
            activity.length === 0
              ? 'Add a vehicle or update a checkpoint and the live activity log will record it here.'
              : 'Try a different search term or action filter.'
          }
        />
      ) : (
        <Card className="p-4 sm:p-5">
          <ActivityFeed activity={filtered} showVin />
        </Card>
      )}
    </div>
  );
}
