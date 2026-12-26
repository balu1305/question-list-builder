import { cn } from '@/lib/utils';

const TONE_CLASSES = {
  teal: 'bg-teal-600',
  green: 'bg-emerald-600',
  amber: 'bg-amber-500',
  red: 'bg-red-500',
  slate: 'bg-slate-700',
} as const;

export function ProgressBar({
  value,
  tone = 'teal',
  label,
  className,
}: {
  /** Percentage 0–100 (clamped). */
  value: number;
  tone?: keyof typeof TONE_CLASSES;
  label?: string;
  className?: string;
}) {
  const clamped = Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0));
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
      aria-label={label ?? 'Progress'}
      className={cn('h-2 w-full overflow-hidden rounded-full bg-slate-100', className)}
    >
      <div
        className={cn('h-full rounded-full transition-[width] duration-500 ease-out', TONE_CLASSES[tone])}
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}
