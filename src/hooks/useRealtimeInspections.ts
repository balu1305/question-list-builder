import { useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { getSupabase } from '@/lib/supabase';
import { INSPECTION_EVENTS } from '@/types/inspection';
import type { InspectionRealtimeHint } from '@/types/inspection';
import type { ConnectionStatus } from '@/types/session';

export const INSPECTION_CHANNEL = 'inspections:all';

function parseHint(payload: unknown, fallbackEvent: string): InspectionRealtimeHint {
  const record =
    payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
  return {
    type: typeof record.type === 'string' ? record.type : fallbackEvent,
    event: fallbackEvent as InspectionRealtimeHint['event'],
    inspectionId:
      typeof record.inspection_id === 'string' ? record.inspection_id : undefined,
    itemId: typeof record.item_id === 'string' ? record.item_id : undefined,
    actorName:
      typeof record.updated_by_name === 'string'
        ? record.updated_by_name
        : typeof record.created_by_name === 'string'
          ? record.created_by_name
          : undefined,
    status: typeof record.status === 'string' ? record.status : undefined,
    checkpointTitle:
      typeof record.checkpoint_title === 'string' ? record.checkpoint_title : undefined,
  };
}

/**
 * Subscribes to the private `inspections:all` Realtime channel. Broadcasts are
 * treated only as hints to re-fetch authoritative state from the database.
 */
export function useRealtimeInspections(options: {
  enabled: boolean;
  onHint: (hint: InspectionRealtimeHint) => void;
}): { connectionStatus: ConnectionStatus } {
  const { enabled } = options;
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>(
    enabled ? 'connecting' : 'disconnected',
  );
  const onHintRef = useRef(options.onHint);

  useEffect(() => {
    onHintRef.current = options.onHint;
  });

  useEffect(() => {
    if (!enabled) return undefined;

    const supabase = getSupabase();
    let cancelled = false;
    let channel: RealtimeChannel | null = null;

    const setup = async () => {
      await Promise.resolve();
      if (cancelled) return;
      setConnectionStatus('connecting');
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (token) {
          await supabase.realtime.setAuth(token);
        }
        if (cancelled) return;

        channel = supabase.channel(INSPECTION_CHANNEL, {
          config: {
            private: true,
            broadcast: { ack: false, self: false },
          },
        });

        for (const event of INSPECTION_EVENTS) {
          channel.on('broadcast', { event }, (message: { payload?: unknown }) => {
            if (cancelled) return;
            onHintRef.current(parseHint(message?.payload, event));
          });
        }

        channel.subscribe((status) => {
          if (cancelled) return;
          if (status === 'SUBSCRIBED') {
            setConnectionStatus('connected');
            onHintRef.current({ type: 'reconnected' });
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            setConnectionStatus('reconnecting');
          }
        });
      } catch {
        if (!cancelled) setConnectionStatus('reconnecting');
      }
    };

    void setup();

    const handleOnline = () => {
      if (cancelled) return;
      void supabase.auth
        .getSession()
        .then(({ data }) => {
          if (data.session?.access_token) {
            return supabase.realtime.setAuth(data.session.access_token);
          }
          return undefined;
        })
        .catch(() => undefined);
      onHintRef.current({ type: 'online' });
    };
    window.addEventListener('online', handleOnline);

    return () => {
      cancelled = true;
      window.removeEventListener('online', handleOnline);
      const active = channel;
      channel = null;
      if (active) {
        void supabase.removeChannel(active);
      }
    };
  }, [enabled]);

  return { connectionStatus: enabled ? connectionStatus : 'disconnected' };
}
