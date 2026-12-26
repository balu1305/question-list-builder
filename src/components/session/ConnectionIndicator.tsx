import { LoaderCircle, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ConnectionStatus } from '@/types/session';

export interface ConnectionIndicatorProps {
  status: ConnectionStatus;
  /** Browser connectivity (`navigator.onLine`). */
  online: boolean;
  className?: string;
}

type VisualKind = 'live' | 'connecting' | 'reconnecting' | 'offline';

const VISUALS: Record<VisualKind, { label: string; classes: string }> = {
  live: { label: 'Live', classes: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
  connecting: { label: 'Connecting…', classes: 'border-amber-200 bg-amber-50 text-amber-800' },
  reconnecting: { label: 'Reconnecting…', classes: 'border-amber-200 bg-amber-50 text-amber-800' },
  offline: { label: 'Offline', classes: 'border-red-200 bg-red-50 text-red-700' },
};

function resolveKind(status: ConnectionStatus, online: boolean): VisualKind {
  if (!online) return 'offline';
  if (status === 'reconnecting') return 'reconnecting';
  if (status === 'disconnected') return 'offline';
  if (status === 'connected') return 'live';
  return 'connecting';
}

/**
 * Live-sync status pill. Distinguishes browser offline from temporary realtime
 * reconnection so people know whether to wait or check their connection.
 */
export function ConnectionIndicator({ status, online, className }: ConnectionIndicatorProps) {
  const kind = resolveKind(status, online);
  const visual = VISUALS[kind];

  return (
    <span
      role="status"
      aria-live="polite"
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium',
        visual.classes,
        className,
      )}
    >
      {kind === 'live' ? (
        <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
      ) : kind === 'offline' ? (
        <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
      ) : kind === 'connecting' ? (
        <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
      ) : (
        <RefreshCw className="h-3.5 w-3.5 motion-safe:animate-spin" aria-hidden="true" />
      )}
      {visual.label}
    </span>
  );
}
