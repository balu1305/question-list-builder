import { ClipboardCheck } from 'lucide-react';
import { APP_NAME } from '@/lib/constants';
import { cn } from '@/lib/utils';

interface LogoProps {
  className?: string;
  showWordmark?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

const MARK_SIZES = {
  sm: 'h-7 w-7 rounded-lg',
  md: 'h-9 w-9 rounded-xl',
  lg: 'h-11 w-11 rounded-2xl',
} as const;

const ICON_SIZES = {
  sm: 'h-4 w-4',
  md: 'h-5 w-5',
  lg: 'h-6 w-6',
} as const;

const TEXT_SIZES = {
  sm: 'text-base',
  md: 'text-lg',
  lg: 'text-xl',
} as const;

/** Brand mark: a quality-check clipboard in a restrained teal tile. */
export function Logo({ className, showWordmark = true, size = 'md' }: LogoProps) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <span
        className={cn(
          'inline-flex shrink-0 items-center justify-center bg-teal-700 text-white shadow-sm',
          MARK_SIZES[size],
        )}
        aria-hidden="true"
      >
        <ClipboardCheck className={ICON_SIZES[size]} strokeWidth={2.25} />
      </span>
      {showWordmark ? (
        <span className={cn('font-semibold tracking-tight text-slate-900', TEXT_SIZES[size])}>
          {APP_NAME}
        </span>
      ) : (
        <span className="sr-only">{APP_NAME}</span>
      )}
    </span>
  );
}
