import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { extractOnlineParticipantIds, countOnlineParticipants, isParticipantOnline } from '@/hooks/usePresence';
import {
  parseRealtimeHint,
  useRealtimeSession,
} from '@/hooks/useRealtimeSession';
import { getSupabase } from '@/lib/supabase';
import { SESSION_EVENTS, type PresenceMember, type RealtimeHint } from '@/types/session';
import { PARTICIPANT_ID, SESSION_ID } from './test-utils';

vi.mock('@/lib/supabase', () => ({
  getSupabase: vi.fn(),
}));

const mockedGetSupabase = vi.mocked(getSupabase);

type ChannelCallback = (payload?: unknown) => void;

class FakeChannel {
  readonly topic: string;
  readonly options: unknown;
  broadcastHandlers = new Map<string, ChannelCallback>();
  presenceHandler: ChannelCallback | null = null;
  subscribeCallback: ((status: string) => void) | null = null;
  tracked: unknown[] = [];
  presenceStateValue: Record<string, unknown[]> = {};

  constructor(topic: string, options: unknown) {
    this.topic = topic;
    this.options = options;
  }

  on(type: string, filter: { event?: string }, callback: ChannelCallback) {
    if (type === 'broadcast' && filter.event) {
      this.broadcastHandlers.set(filter.event, callback);
    } else if (type === 'presence') {
      this.presenceHandler = callback;
    }
    return this;
  }

  subscribe(callback: (status: string) => void) {
    this.subscribeCallback = callback;
    return this;
  }

  track(payload: unknown) {
    this.tracked.push(payload);
    return Promise.resolve('ok');
  }

  presenceState() {
    return this.presenceStateValue;
  }

  emitBroadcast(event: string, payload: unknown) {
    this.broadcastHandlers.get(event)?.({ payload });
  }

  emitPresence(state: Record<string, unknown[]>) {
    this.presenceStateValue = state;
    this.presenceHandler?.({});
  }
}

function installFakeSupabase() {
  let channel: FakeChannel | null = null;
  const getSession = vi.fn().mockResolvedValue({
    data: { session: { access_token: 'jwt-token' } },
    error: null,
  });
  const setAuth = vi.fn().mockResolvedValue(undefined);
  const channelFactory = vi.fn((topic: string, options: unknown) => {
    channel = new FakeChannel(topic, options);
    return channel;
  });
  const removeChannel = vi.fn().mockResolvedValue('ok');
  const client = {
    auth: { getSession },
    realtime: { setAuth },
    channel: channelFactory,
    removeChannel,
  };
  mockedGetSupabase.mockReturnValue(client as never);
  return {
    client,
    getChannel: () => channel,
    getSession,
    setAuth,
    channelFactory,
    removeChannel,
  };
}

beforeEach(() => {
  mockedGetSupabase.mockReset();
});

const selfParticipant: PresenceMember = {
  role: 'participant',
  participantId: PARTICIPANT_ID,
  displayName: 'Sam Rivera',
};

async function mountHook(
  options: Partial<Parameters<typeof useRealtimeSession>[0]> = {},
) {
  const onHint = vi.fn<(hint: RealtimeHint) => void>();
  const initialProps: Parameters<typeof useRealtimeSession>[0] = {
    sessionId: SESSION_ID,
    enabled: true,
    selfPresence: selfParticipant,
    onHint,
    ...options,
  };
  const hook = renderHook(
    (props: Parameters<typeof useRealtimeSession>[0]) => useRealtimeSession(props),
    { initialProps },
  );
  await waitFor(() => expect(hook.result.current.connectionStatus).toBe('connecting'));
  return { ...hook, onHint };
}

describe('parseRealtimeHint', () => {
  it('extracts known fields from a broadcast payload', () => {
    expect(
      parseRealtimeHint(
        {
          type: 'answer_submitted',
          state_version: 7,
          participant_name: 'Maya Patel',
          status: 'active',
          ignored: 'x',
        },
        'participant_joined',
      ),
    ).toEqual({
      type: 'answer_submitted',
      stateVersion: 7,
      participantName: 'Maya Patel',
      status: 'active',
    });
  });

  it('falls back to the event name and ignores malformed fields', () => {
    expect(parseRealtimeHint(null, 'session_paused')).toEqual({ type: 'session_paused' });
    expect(parseRealtimeHint('oops', 'session_resumed')).toEqual({ type: 'session_resumed' });
    expect(
      parseRealtimeHint(
        { type: '', state_version: '3', participant_name: 42, status: null },
        'session_state_changed',
      ),
    ).toEqual({ type: 'session_state_changed' });
    expect(parseRealtimeHint({ state_version: Number.NaN }, 'answer_submitted')).toEqual({
      type: 'answer_submitted',
    });
  });
});

describe('extractOnlineParticipantIds', () => {
  const state: Record<string, unknown[]> = {
    'participant:p1:tab1': [{ role: 'participant', participantId: 'p1', displayName: 'A' }],
    'participant:p1:tab2': [{ role: 'participant', participantId: 'p1', displayName: 'A' }],
    'participant:p2:tab1': [{ role: 'participant', participantId: 'p2', displayName: 'B' }],
    'host:host:tab1': [{ role: 'host', participantId: null, displayName: 'Host' }],
    'weird:tab': [null, 'nope', { role: 'participant', participantId: '' }],
    'not-array': 'ignored' as unknown as unknown[],
  };

  it('collects unique participant ids and ignores hosts/malformed entries', () => {
    const ids = extractOnlineParticipantIds(state);
    expect(Array.from(ids).sort()).toEqual(['p1', 'p2']);
    expect(countOnlineParticipants(state)).toBe(2);
    expect(isParticipantOnline(ids, 'p1')).toBe(true);
    expect(isParticipantOnline(ids, 'p3')).toBe(false);
  });

  it('handles empty or missing presence state', () => {
    expect(extractOnlineParticipantIds(null).size).toBe(0);
    expect(extractOnlineParticipantIds(undefined).size).toBe(0);
    expect(countOnlineParticipants(null)).toBe(0);
  });
});

describe('useRealtimeSession', () => {
  it('does not subscribe while disabled', async () => {
    const fake = installFakeSupabase();
    const { result } = renderHook(() =>
      useRealtimeSession({
        sessionId: SESSION_ID,
        enabled: false,
        selfPresence: selfParticipant,
        onHint: vi.fn(),
      }),
    );
    expect(result.current).toEqual({
      connectionStatus: 'disconnected',
      onlineParticipantIds: expect.any(Set),
      onlineParticipantCount: 0,
      presenceSynced: false,
    });
    expect(fake.channelFactory).not.toHaveBeenCalled();
    expect(result.current.onlineParticipantIds.size).toBe(0);
  });

  it('subscribes to a private session channel, tracks presence, and reconciles on subscribe', async () => {
    const fake = installFakeSupabase();
    const { onHint } = await mountHook();

    await waitFor(() => expect(fake.channelFactory).toHaveBeenCalled());
    const channel = fake.getChannel()!;
    expect(channel.topic).toBe(`session:${SESSION_ID}`);
    expect(channel.options).toMatchObject({
      config: expect.objectContaining({ private: true }),
    });
    expect(Array.from(channel.broadcastHandlers.keys()).sort()).toEqual(
      [...SESSION_EVENTS].sort(),
    );
    expect(fake.setAuth).toHaveBeenCalledWith('jwt-token');

    await act(async () => {
      channel.subscribeCallback?.('SUBSCRIBED');
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onHint).toHaveBeenCalledWith({ type: 'reconnected' });
    expect(channel.tracked).toHaveLength(1);
    expect(channel.tracked[0]).toMatchObject({
      role: 'participant',
      participantId: PARTICIPANT_ID,
      displayName: 'Sam Rivera',
    });
  });

  it('emits parsed hints and ignores stale out-of-order versions', async () => {
    const fake = installFakeSupabase();
    const { onHint } = await mountHook();
    await waitFor(() => expect(fake.getChannel()).not.toBeNull());
    const channel = fake.getChannel()!;

    act(() => {
      channel.emitBroadcast('answer_submitted', {
        type: 'answer_submitted',
        state_version: 5,
        participant_name: 'Maya Patel',
      });
      channel.emitBroadcast('session_state_changed', {
        type: 'session_state_changed',
        state_version: 4,
      });
      channel.emitBroadcast('session_paused', {
        type: 'session_paused',
        state_version: 5,
      });
      channel.emitBroadcast('participant_joined', {
        type: 'participant_joined',
        state_version: 6,
        participant_name: 'New Person',
      });
    });

    expect(onHint).toHaveBeenCalledTimes(3);
    expect(onHint).toHaveBeenNthCalledWith(1, {
      type: 'answer_submitted',
      stateVersion: 5,
      participantName: 'Maya Patel',
    });
    expect(onHint).toHaveBeenNthCalledWith(2, { type: 'session_paused', stateVersion: 5 });
    expect(onHint).toHaveBeenNthCalledWith(3, {
      type: 'participant_joined',
      stateVersion: 6,
      participantName: 'New Person',
    });
  });

  it('reports reconnect status and reconciles when the browser comes back online', async () => {
    const fake = installFakeSupabase();
    const { result, onHint, unmount } = await mountHook();
    await waitFor(() => expect(fake.getChannel()).not.toBeNull());
    const channel = fake.getChannel()!;

    await act(async () => {
      channel.subscribeCallback?.('SUBSCRIBED');
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.connectionStatus).toBe('connected');

    await act(async () => {
      channel.subscribeCallback?.('CHANNEL_ERROR');
      await Promise.resolve();
    });
    expect(result.current.connectionStatus).toBe('reconnecting');

    onHint.mockClear();
    fake.getSession.mockClear();
    fake.setAuth.mockClear();

    await act(async () => {
      window.dispatchEvent(new Event('online'));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onHint).toHaveBeenCalledWith({ type: 'online' });
    expect(fake.getSession).toHaveBeenCalledTimes(1);
    expect(fake.setAuth).toHaveBeenCalledWith('jwt-token');

    unmount();
    expect(fake.removeChannel).toHaveBeenCalledWith(channel);
  });

  it('syncs presence into online participant ids', async () => {
    const fake = installFakeSupabase();
    const { result } = await mountHook();
    await waitFor(() => expect(fake.getChannel()).not.toBeNull());
    const channel = fake.getChannel()!;

    act(() => {
      channel.emitPresence({
        [`participant:${PARTICIPANT_ID}:tab`]: [
          { role: 'participant', participantId: PARTICIPANT_ID, displayName: 'Sam Rivera' },
        ],
        'host:host:tab': [{ role: 'host', participantId: null, displayName: 'Host' }],
      });
    });

    expect(result.current.presenceSynced).toBe(true);
    expect(result.current.onlineParticipantCount).toBe(1);
    expect(result.current.onlineParticipantIds.has(PARTICIPANT_ID)).toBe(true);
  });

  it('unsubscribes and ignores late events on unmount', async () => {
    const fake = installFakeSupabase();
    const { onHint, unmount } = await mountHook();
    await waitFor(() => expect(fake.getChannel()).not.toBeNull());
    const channel = fake.getChannel()!;

    unmount();
    expect(fake.removeChannel).toHaveBeenCalledTimes(1);

    channel.subscribeCallback?.('SUBSCRIBED');
    channel.emitBroadcast('session_state_changed', { type: 'session_state_changed', state_version: 9 });
    window.dispatchEvent(new Event('online'));
    await Promise.resolve();

    expect(onHint).not.toHaveBeenCalled();
  });

  it('re-tracks presence when the local identity changes', async () => {
    const fake = installFakeSupabase();
    const onHint = vi.fn();
    const { result, rerender } = renderHook(
      (props: Parameters<typeof useRealtimeSession>[0]) => useRealtimeSession(props),
      {
        initialProps: {
          sessionId: SESSION_ID,
          enabled: true,
          selfPresence: null as PresenceMember | null,
          onHint,
        },
      },
    );
    await waitFor(() => expect(fake.getChannel()).not.toBeNull());
    const channel = fake.getChannel()!;
    await act(async () => {
      channel.subscribeCallback?.('SUBSCRIBED');
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(channel.tracked).toHaveLength(0);

    rerender({
      sessionId: SESSION_ID,
      enabled: true,
      selfPresence: { role: 'host', participantId: null, displayName: 'Avery Host' },
      onHint,
    });
    await waitFor(() => expect(channel.tracked).toHaveLength(1));
    expect(channel.tracked[0]).toMatchObject({ role: 'host', participantId: null, displayName: 'Avery Host' });
    expect(result.current.connectionStatus).toBe('connected');
  });
});
