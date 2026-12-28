import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { ConnectionIndicator } from '@/components/session/ConnectionIndicator';
import type { ConnectionStatus } from '@/types/session';

export function ConnectionPill({ status }: { status: ConnectionStatus }) {
  const online = useOnlineStatus();
  return <ConnectionIndicator status={status} online={online} />;
}
