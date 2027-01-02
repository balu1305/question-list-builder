import {
  SELECTABLE_CHECKPOINT_STATUSES,
  type CheckpointStatus,
  type SelectableCheckpointStatus,
} from '@/types/inspection';
import { CHECKPOINT_STATUS_META } from '@/types/inspection';
import { cn } from '@/lib/utils';

export function StatusSelector({
  value,
  onChange,
  disabled = false,
  label,
}: {
  value: CheckpointStatus;
  onChange: (status: SelectableCheckpointStatus) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <div
      role="group"
      aria-label={`${label} status`}
      className="flex flex-nowrap items-center gap-1"
    >
      {SELECTABLE_CHECKPOINT_STATUSES.map((status) => {
        const meta = CHECKPOINT_STATUS_META[status];
        const selected = value === status;
        return (
          <button
            key={status}
            type="button"
            disabled={disabled}
            aria-pressed={selected}
            title={meta.description}
            onClick={() => onChange(status)}
            className={cn(
              'inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2 text-[11px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:cursor-not-allowed disabled:opacity-60',
              selected
                ? meta.selectedButtonClass
                : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50',
            )}
          >
            {!selected ? (
              <span className={cn('h-2 w-2 rounded-full', meta.dotClass)} aria-hidden="true" />
            ) : null}
            {meta.shortLabel}
          </button>
        );
      })}
    </div>
  );
}
