import { LoaderCircle } from 'lucide-react';
import { cn } from '@/lib/utils';

export function Spinner({ className, label }: { className?: string; label?: string }) {
  return (
    <span className="inline-flex items-center justify-center" role="status">
      <LoaderCircle className={cn('h-5 w-5 animate-spin text-teal-700', className)} aria-hidden="true" />
      <span className="sr-only">{label ?? 'Loading'}</span>
    </span>
  );
}

export function FullPageLoader({ message = 'Loading…' }: { message?: string }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-50 px-4 text-center">
      <Spinner className="h-7 w-7" label={message} />
      <p className="text-sm text-slate-500">{message}</p>
    </div>
  );
}
