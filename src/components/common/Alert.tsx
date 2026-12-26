import type { ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Info, TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';

export type AlertTone = 'error' | 'success' | 'info' | 'warning';

const TONE_CLASSES: Record<AlertTone, string> = {
  error: 'border-red-200 bg-red-50 text-red-800',
  success: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  info: 'border-teal-200 bg-teal-50 text-teal-900',
  warning: 'border-amber-200 bg-amber-50 text-amber-900',
};

const ICON_CLASSES: Record<AlertTone, string> = {
  error: 'text-red-600',
  success: 'text-emerald-600',
  info: 'text-teal-700',
  warning: 'text-amber-600',
};

export interface AlertProps {
  tone?: AlertTone;
  title?: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}

export function Alert({ tone = 'info', title, children, action, className }: AlertProps) {
  const role = tone === 'error' || tone === 'warning' ? 'alert' : 'status';
  return (
    <div
      role={role}
      className={cn('flex items-start gap-3 rounded-xl border px-4 py-3 text-sm', TONE_CLASSES[tone], className)}
    >
      {tone === 'error' ? (
        <AlertCircle className={cn('mt-0.5 h-5 w-5 shrink-0', ICON_CLASSES[tone])} aria-hidden="true" />
      ) : tone === 'success' ? (
        <CheckCircle2 className={cn('mt-0.5 h-5 w-5 shrink-0', ICON_CLASSES[tone])} aria-hidden="true" />
      ) : tone === 'warning' ? (
        <TriangleAlert className={cn('mt-0.5 h-5 w-5 shrink-0', ICON_CLASSES[tone])} aria-hidden="true" />
      ) : (
        <Info className={cn('mt-0.5 h-5 w-5 shrink-0', ICON_CLASSES[tone])} aria-hidden="true" />
      )}
      <div className="min-w-0 flex-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children ? <div className={cn('leading-relaxed', title && 'mt-0.5')}>{children}</div> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
