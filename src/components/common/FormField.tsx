import type { ReactNode } from 'react';
import { AlertCircle } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface FormFieldProps {
  label: string;
  htmlFor: string;
  error?: string | null;
  hint?: ReactNode;
  optional?: boolean;
  className?: string;
  labelClassName?: string;
  children: ReactNode;
  /** Optional content aligned to the right of the label (e.g. character counter). */
  labelAccessory?: ReactNode;
}

export function FormField({
  label,
  htmlFor,
  error,
  hint,
  optional = false,
  className,
  labelClassName,
  children,
  labelAccessory,
}: FormFieldProps) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <div className="flex items-baseline justify-between gap-3">
        <label
          htmlFor={htmlFor}
          className={cn('text-sm font-medium text-slate-800', labelClassName)}
        >
          {label}
          {optional ? (
            <span className="ml-1.5 text-xs font-normal text-slate-500">(optional)</span>
          ) : null}
        </label>
        {labelAccessory ? (
          <span className="text-xs tabular-nums text-slate-500">{labelAccessory}</span>
        ) : null}
      </div>
      {children}
      {hint && !error ? (
        <p id={`${htmlFor}-hint`} className="text-xs leading-relaxed text-slate-500">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p
          id={`${htmlFor}-error`}
          role="alert"
          className="flex items-start gap-1.5 text-sm text-red-600"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
}
