import { CHECKPOINT_STATUS_META, type CheckpointStatus } from '@/types/inspection';
import { cn } from '@/lib/utils';

export function StatusBadge({
  status,
  className,
  showDot = true,
}: {
  status: CheckpointStatus;
  className?: string;
  showDot?: boolean;
}) {
  const meta = CHECKPOINT_STATUS_META[status];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold',
        meta.badgeClass,
        className,
      )}
    >
      {showDot ? <span className={cn('h-2 w-2 rounded-full', meta.dotClass)} aria-hidden="true" /> : null}
      {meta.label}
    </span>
  );
}
