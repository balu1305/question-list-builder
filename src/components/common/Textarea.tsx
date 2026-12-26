import type { TextareaHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean;
}

export const textareaClasses =
  'flex min-h-[96px] w-full resize-y rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm leading-relaxed text-slate-900 shadow-sm transition-colors placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 aria-[invalid=true]:border-red-500 aria-[invalid=true]:focus:border-red-500 aria-[invalid=true]:focus:ring-red-500/20';

export function Textarea({ className, invalid, ...props }: TextareaProps) {
  const ariaInvalid = invalid || props['aria-invalid'] ? true : undefined;
  return (
    <textarea
      {...props}
      aria-invalid={ariaInvalid}
      className={cn(textareaClasses, className)}
    />
  );
}
