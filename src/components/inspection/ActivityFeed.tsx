import { Link } from 'react-router-dom';
import {
  Archive,
  CheckCircle2,
  FilePlus2,
  Pencil,
  RotateCcw,
  Settings2,
  SlidersHorizontal,
} from 'lucide-react';
import { formatDateTime } from '@/lib/utils';
import { CHECKPOINT_STATUS_META, type CheckpointStatus, type InspectionActivity } from '@/types/inspection';
import { cn } from '@/lib/utils';

const ACTION_LABELS: Record<string, string> = {
  vehicle_created: 'Vehicle added',
  vehicle_metadata_updated: 'Vehicle details updated',
  vehicle_archived: 'Vehicle archived',
  vehicle_restored: 'Vehicle restored',
  checkpoint_updated: 'Checkpoint updated',
  checkpoint_added: 'Checkpoint added',
  checkpoint_admin_updated: 'Checkpoint definition updated',
};

function ActionIcon({ action }: { action: string }) {
  if (action === 'vehicle_created') return <FilePlus2 className="h-4 w-4" aria-hidden="true" />;
  if (action === 'vehicle_archived') return <Archive className="h-4 w-4" aria-hidden="true" />;
  if (action === 'vehicle_restored') return <RotateCcw className="h-4 w-4" aria-hidden="true" />;
  if (action === 'checkpoint_updated') return <CheckCircle2 className="h-4 w-4" aria-hidden="true" />;
  if (action === 'checkpoint_admin_updated' || action === 'checkpoint_added') {
    return <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />;
  }
  if (action === 'vehicle_metadata_updated') return <Settings2 className="h-4 w-4" aria-hidden="true" />;
  return <Pencil className="h-4 w-4" aria-hidden="true" />;
}

function statusTransition(entry: InspectionActivity) {
  const oldStatus = entry.old_value?.status;
  const newStatus = entry.new_value?.status;
  if (typeof newStatus !== 'string') return null;
  const next = newStatus as CheckpointStatus;
  const prev = typeof oldStatus === 'string' ? (oldStatus as CheckpointStatus) : null;
  return { prev, next };
}

export function ActivityFeed({
  activity,
  showVin = false,
  compact = false,
  emptyMessage = 'No activity recorded yet.',
  className,
}: {
  activity: InspectionActivity[];
  showVin?: boolean;
  compact?: boolean;
  emptyMessage?: string;
  className?: string;
}) {
  if (activity.length === 0) {
    return <p className={cn('py-6 text-center text-sm text-slate-500', className)}>{emptyMessage}</p>;
  }

  return (
    <ul className={cn('divide-y divide-slate-100', className)}>
      {activity.map((entry) => {
        const transition = statusTransition(entry);
        const oldRemarks =
          typeof entry.old_value?.remarks === 'string' ? entry.old_value.remarks : '';
        const newRemarks =
          typeof entry.new_value?.remarks === 'string' ? entry.new_value.remarks : '';
        const oldMeasurement =
          typeof entry.old_value?.measurement === 'string' ? entry.old_value.measurement : '';
        const newMeasurement =
          typeof entry.new_value?.measurement === 'string' ? entry.new_value.measurement : '';
        const remarksChanged = oldRemarks !== newRemarks;
        const measurementChanged = oldMeasurement !== newMeasurement;

        return (
          <li key={entry.id} className={cn('flex gap-3', compact ? 'py-2.5' : 'py-3')}>
            <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-teal-50 text-teal-700">
              <ActionIcon action={entry.action} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <p className="text-sm text-slate-800">
                  <span className="font-semibold">{entry.actor_name}</span>{' '}
                  {ACTION_LABELS[entry.action]?.toLowerCase() ?? entry.action}
                  {showVin && entry.vin ? (
                    <>
                      {' on '}
                      <Link
                        to={`/inspections/${entry.inspection_id}`}
                        className="font-mono font-semibold text-teal-700 underline-offset-2 hover:underline"
                      >
                        {entry.vin}
                      </Link>
                    </>
                  ) : null}
                </p>
                <time
                  className="shrink-0 text-xs text-slate-500"
                  dateTime={entry.created_at}
                  title={formatDateTime(entry.created_at)}
                >
                  {formatDateTime(entry.created_at)}
                </time>
              </div>

              {entry.checkpoint_title ? (
                <p className="mt-0.5 text-xs text-slate-500">
                  {entry.checkpoint_code ? (
                    <span className="font-mono font-medium text-slate-600">
                      {entry.checkpoint_code}
                    </span>
                  ) : null}
                  {entry.checkpoint_code ? ' · ' : null}
                  {entry.checkpoint_title}
                </p>
              ) : null}

              {transition ? (
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                  {transition.prev ? (
                    <>
                      <span
                        className={cn(
                          'inline-flex items-center rounded-full border px-2 py-0.5 font-medium',
                          CHECKPOINT_STATUS_META[transition.prev].badgeClass,
                        )}
                      >
                        {CHECKPOINT_STATUS_META[transition.prev].label}
                      </span>
                      <span className="text-slate-400" aria-hidden="true">
                        →
                      </span>
                    </>
                  ) : null}
                  <span
                    className={cn(
                      'inline-flex items-center rounded-full border px-2 py-0.5 font-semibold',
                      CHECKPOINT_STATUS_META[transition.next].badgeClass,
                    )}
                  >
                    {CHECKPOINT_STATUS_META[transition.next].label}
                  </span>
                </div>
              ) : null}

              {!compact && (remarksChanged || measurementChanged) ? (
                <div className="mt-1.5 space-y-0.5 text-xs text-slate-600">
                  {remarksChanged ? (
                    <p className="break-words">
                      <span className="font-medium text-slate-700">Remarks:</span>{' '}
                      {oldRemarks ? `“${oldRemarks}”` : '—'} → {newRemarks ? `“${newRemarks}”` : '—'}
                    </p>
                  ) : null}
                  {measurementChanged ? (
                    <p className="break-words">
                      <span className="font-medium text-slate-700">Measurement:</span>{' '}
                      {oldMeasurement || '—'} → {newMeasurement || '—'}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
