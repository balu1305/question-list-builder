import { useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { getSupabase } from '@/lib/supabase';
import { createId, getSessionChannelName } from '@/lib/utils';
import { SESSION_EVENTS } from '@/types/session';
import type {
  ConnectionStatus,
  PresenceMember,
  RealtimeHint,
  SessionEventName,
} from '@/types/session';
import { extractOnlineParticipantIds } from './usePresence';

const EMPTY_PARTICIPANT_IDS: ReadonlySet<string> = new Set<string>();

export interface UseRealtimeSessionOptions {
  sessionId: string | null;
  /** Subscribe only when the viewer is authorized and ready. */
  enabled: boolean;
  /** Presence entry for this tab (host or participant). Omit to skip tracking. */
  selfPresence?: PresenceMember | null;
  /** Called for every (re)connection and broadcast event. Never trust payloads as state. */
  onHint: (hint: RealtimeHint) => void;
}

export interface UseRealtimeSessionResult {
  connectionStatus: ConnectionStatus;
  /** IDs of participants with at least one live connection (informational only). */
  onlineParticipantIds: ReadonlySet<string>;
  onlineParticipantCount: number;
  /** True once at least one presence sync has been received on this channel. */
  presenceSynced: boolean;
}

/** Parses a broadcast payload defensively into a lightweight hint. */
export function parseRealtimeHint(payload: unknown, fallbackEvent: string): RealtimeHint {
  const record =
    payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
  const type = typeof record.type === 'string' && record.type.length > 0 ? record.type : fallbackEvent;
  const stateVersion =
    typeof record.state_version === 'number' && Number.isFinite(record.state_version)
      ? record.state_version
      : undefined;
  const participantName =
    typeof record.participant_name === 'string' ? record.participant_name : undefined;
  const status = typeof record.status === 'string' ? record.status : undefined;
  return {
    type,
    ...(stateVersion !== undefined ? { stateVersion } : {}),
    ...(participantName !== undefined ? { participantName } : {}),
    ...(status !== undefined ? { status: status as RealtimeHint['status'] } : {}),
  };
}

/**
 * Subscribes to the private `session:<uuid>` Realtime channel for Broadcast
 * events and Presence. Handles:
 *  - JWT authorization for private channels (`realtime.setAuth`),
 *  - automatic re-subscription reconciliation (refresh on every SUBSCRIBED),
 *  - duplicate/out-of-order/old events (hints carry `state_version`; listeners
 *    ignore hints that are not newer than what they already reconciled),
 *  - presence tracking and online participant extraction,
 *  - cleaning up the channel on unmount / session change (no duplicate subs).
 */
export function useRealtimeSession({
  sessionId,
  enabled,
  selfPresence,
  onHint,
}: UseRealtimeSessionOptions): UseRealtimeSessionResult {
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>(
    enabled && sessionId ? 'connecting' : 'disconnected',
  );
  const [onlineParticipantIds, setOnlineParticipantIds] = useState<ReadonlySet<string>>(
    () => new Set<string>(),
  );
  const [presenceSynced, setPresenceSynced] = useState(false);

  const onHintRef = useRef(onHint);
  const selfPresenceRef = useRef<PresenceMember | null>(selfPresence ?? null);
  const tabIdRef = useRef<string>(createId());
  const trackSelfRef = useRef<(() => void) | null>(null);

  // Keep the latest callback / presence payload without re-subscribing.
  useEffect(() => {
    onHintRef.current = onHint;
  });

  const presenceRole = selfPresence?.role ?? null;
  const presenceParticipantId = selfPresence?.participantId ?? null;
  const presenceDisplayName = selfPresence?.displayName ?? null;

  useEffect(() => {
    selfPresenceRef.current =
      presenceRole && presenceDisplayName !== null
        ? {
            role: presenceRole,
            participantId: presenceParticipantId,
            displayName: presenceDisplayName,
          }
        : null;
  }, [presenceRole, presenceParticipantId, presenceDisplayName]);

  // Update presence when the local identity becomes available or changes.
  useEffect(() => {
    if (enabled && presenceRole) {
      trackSelfRef.current?.();
    }
  }, [enabled, presenceRole, presenceParticipantId, presenceDisplayName]);

  useEffect(() => {
    if (!enabled || !sessionId) {
      return undefined;
    }

    const supabase = getSupabase();
    let cancelled = false;
    let channel: RealtimeChannel | null = null;
    let highestHintVersion = 0;

    const emitHint = (hint: RealtimeHint) => {
      if (cancelled) return;
      if (hint.stateVersion !== undefined) {
        // Ignore duplicate or out-of-order hints older than one already handled.
        if (hint.stateVersion < highestHintVersion) return;
        highestHintVersion = hint.stateVersion;
      }
      onHintRef.current(hint);
    };

    const trackSelf = () => {
      const presence = selfPresenceRef.current;
      if (!channel || cancelled || !presence) return;
      void Promise.resolve(
        channel.track({
          role: presence.role,
          participantId: presence.participantId,
          displayName: presence.displayName,
          onlineAt: new Date().toISOString(),
        }),
      ).catch(() => undefined);
    };
    trackSelfRef.current = trackSelf;

    const setup = async () => {
      // Defer the connecting reset to a microtask so subscribing stays a pure
      // effect subscription (no cascading synchronous renders).
      await Promise.resolve();
      if (cancelled) return;
      setConnectionStatus('connecting');
      setPresenceSynced(false);
      setOnlineParticipantIds(new Set<string>());
      try {
        // Private channels require the Realtime socket to present the user's JWT.
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (token) {
          await supabase.realtime.setAuth(token);
        }
        if (cancelled) return;

        const topic = getSessionChannelName(sessionId);
        const presence = selfPresenceRef.current;
        const presenceKey = presence
          ? `${presence.role}:${presence.participantId ?? 'host'}:${tabIdRef.current}`
          : `viewer:${tabIdRef.current}`;

        channel = supabase.channel(topic, {
          config: {
            private: true,
            broadcast: { ack: false, self: false },
            presence: { key: presenceKey },
          },
        });

        for (const event of SESSION_EVENTS) {
          channel.on('broadcast', { event }, (message: { payload?: unknown }) => {
            const hint = parseRealtimeHint(
              message?.payload,
              event as SessionEventName,
            );
            emitHint(hint);
          });
        }

        channel.on('presence', { event: 'sync' }, () => {
          if (cancelled || !channel) return;
          const presenceState = channel.presenceState() as unknown as Record<string, unknown[]>;
          setOnlineParticipantIds(extractOnlineParticipantIds(presenceState));
          setPresenceSynced(true);
        });

        channel.subscribe((status) => {
          if (cancelled) return;
          if (status === 'SUBSCRIBED') {
            setConnectionStatus('connected');
            trackSelf();
            // Reconcile after (re)connecting: events may have been missed.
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

    // When the browser reconnects, refresh the JWT and reconcile state even if
    // the Realtime client has not re-subscribed yet.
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
      emitHint({ type: 'online' });
    };
    window.addEventListener('online', handleOnline);

    return () => {
      cancelled = true;
      window.removeEventListener('online', handleOnline);
      trackSelfRef.current = null;
      const activeChannel = channel;
      channel = null;
      if (activeChannel) {
        void supabase.removeChannel(activeChannel);
      }
    };
  }, [enabled, sessionId]);

  const active = Boolean(enabled && sessionId);
  return {
    connectionStatus: active ? connectionStatus : 'disconnected',
    onlineParticipantIds: active ? onlineParticipantIds : EMPTY_PARTICIPANT_IDS,
    onlineParticipantCount: active ? onlineParticipantIds.size : 0,
    presenceSynced: active ? presenceSynced : false,
  };
}
