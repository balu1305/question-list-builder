import type { HTMLAttributes } from 'react';
import { Clock, LoaderCircle, PauseCircle, CheckCircle2, XCircle } from 'lucide-react';
import { SESSION_STATUS_META } from '@/lib/constants';
import { cn } from '@/lib/utils';
import type { SessionStatus } from '@/types/database';

export type BadgeTone = 'neutral' | 'teal' | 'green' | 'amber' | 'red' | 'slate';

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'border-slate-200 bg-slate-50 text-slate-700',
  teal: 'border-teal-200 bg-teal-50 text-teal-800',
  green: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  amber: 'border-amber-200 bg-amber-50 text-amber-800',
  red: 'border-red-200 bg-red-50 text-red-700',
  slate: 'border-slate-200 bg-white text-slate-600',
};

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
}

export function Badge({ tone = 'neutral', className, children, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium',
        TONE_CLASSES[tone],
        className,
      )}
      {...props}
    >
      {children}
    </span>
  );
}

const STATUS_TONES: Record<SessionStatus, BadgeTone> = {
  waiting: 'amber',
  active: 'green',
  paused: 'amber',
  completed: 'teal',
  cancelled: 'red',
};

/** Status pill for the five session states, with a matching icon. */
export function SessionStatusBadge({
  status,
  className,
  showPulse = true,
}: {
  status: SessionStatus;
  className?: string;
  showPulse?: boolean;
}) {
  const meta = SESSION_STATUS_META[status];
  const tone = STATUS_TONES[status];

  return (
    <Badge tone={tone} className={className}>
      {status === 'active' ? (
        showPulse ? (
          <span className="relative flex h-2 w-2" aria-hidden="true">
            <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-60 motion-safe:animate-ping" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-600" />
          </span>
        ) : (
          <span className="h-2 w-2 rounded-full bg-emerald-600" aria-hidden="true" />
        )
      ) : status === 'waiting' ? (
        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
      ) : status === 'paused' ? (
        <PauseCircle className="h-3.5 w-3.5" aria-hidden="true" />
      ) : status === 'completed' ? (
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
      ) : status === 'cancelled' ? (
        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
      ) : (
        <LoaderCircle className="h-3.5 w-3.5" aria-hidden="true" />
      )}
      {meta.label}
    </Badge>
  );
}
