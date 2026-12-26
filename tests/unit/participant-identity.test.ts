import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useParticipantIdentity } from '@/hooks/useParticipantIdentity';
import { AppError } from '@/lib/errors';
import { STORAGE_KEYS } from '@/lib/constants';
import { getSupabase } from '@/lib/supabase';
import {
  clearParticipantIdentity,
  ensureParticipantAuth,
  getStoredIdentity,
  getStoredIdentityByCode,
  joinSession,
  saveParticipantIdentity,
  touchParticipant,
} from '@/services/participant.service';
import type { ParticipantIdentity } from '@/types/participant';
import {
  CREDENTIAL,
  PARTICIPANT_ID,
  SESSION_CODE,
  SESSION_ID,
  makeAuth,
} from './test-utils';

vi.mock('@/lib/supabase', () => ({
  getSupabase: vi.fn(),
}));

const mockedGetSupabase = vi.mocked(getSupabase);

const identity: ParticipantIdentity = {
  sessionId: SESSION_ID,
  sessionCode: SESSION_CODE,
  participantId: PARTICIPANT_ID,
  credential: CREDENTIAL,
  displayName: 'Sam Rivera',
};

function storageKey(sessionId: string): string {
  return `${STORAGE_KEYS.participantPrefix}${sessionId}`;
}

interface FakeSupabaseOptions {
  sessionUser?: { id: string } | null;
  sessionError?: { message: string } | null;
  signInError?: { message: string } | null;
  rpcResult?: { data: unknown; error: unknown };
}

function installFakeSupabase(options: FakeSupabaseOptions = {}) {
  const getSession = vi.fn().mockResolvedValue({
    data: { session: options.sessionUser ? { user: options.sessionUser } : null },
    error: options.sessionError ?? null,
  });
  const signInAnonymously = vi.fn().mockResolvedValue(
    options.signInError
      ? { data: { user: null }, error: options.signInError }
      : { data: { user: { id: 'anon-user-id' } }, error: null },
  );
  const rpc = vi.fn().mockResolvedValue(options.rpcResult ?? { data: { ok: true }, error: null });
  mockedGetSupabase.mockReturnValue({
    auth: { getSession, signInAnonymously },
    rpc,
  } as never);
  return { getSession, signInAnonymously, rpc };
}

beforeEach(() => {
  window.localStorage.clear();
  mockedGetSupabase.mockReset();
});

describe('participant identity storage', () => {
  it('saves and reads a participant identity by session id', () => {
    saveParticipantIdentity(identity);
    expect(window.localStorage.getItem(storageKey(SESSION_ID))).toContain(PARTICIPANT_ID);
    expect(getStoredIdentity(SESSION_ID)).toEqual(identity);
    expect(getStoredIdentity('99999999-9999-4999-8999-999999999999')).toBeNull();
  });

  it('normalizes the stored session code when reading', () => {
    window.localStorage.setItem(
      storageKey(SESSION_ID),
      JSON.stringify({ ...identity, sessionCode: ' k7mpq2 ' }),
    );
    expect(getStoredIdentity(SESSION_ID)?.sessionCode).toBe('K7MPQ2');
  });

  it('rejects malformed or tampered stored identities', () => {
    window.localStorage.setItem(storageKey(SESSION_ID), '{not json');
    expect(getStoredIdentity(SESSION_ID)).toBeNull();

    window.localStorage.setItem(
      storageKey(SESSION_ID),
      JSON.stringify({ ...identity, credential: 'too-short' }),
    );
    expect(getStoredIdentity(SESSION_ID)).toBeNull();

    window.localStorage.setItem(
      storageKey(SESSION_ID),
      JSON.stringify({ ...identity, participantId: 'not-a-uuid' }),
    );
    expect(getStoredIdentity(SESSION_ID)).toBeNull();
  });

  it('finds a stored identity by session code across session keys', () => {
    const otherSessionId = '99999999-9999-4999-8999-999999999999';
    saveParticipantIdentity({ ...identity, sessionId: otherSessionId, sessionCode: 'ZZZZZZ' });
    saveParticipantIdentity(identity);

    expect(getStoredIdentityByCode('k7mpq2')?.sessionId).toBe(SESSION_ID);
    expect(getStoredIdentityByCode('K7M-PQ2')?.displayName).toBe('Sam Rivera');
    expect(getStoredIdentityByCode('AAAAAA')).toBeNull();
  });

  it('clears a participant identity', () => {
    saveParticipantIdentity(identity);
    clearParticipantIdentity(SESSION_ID);
    expect(getStoredIdentity(SESSION_ID)).toBeNull();
  });
});

describe('ensureParticipantAuth', () => {
  it('reuses an existing session (host or anonymous)', async () => {
    const fake = installFakeSupabase({ sessionUser: { id: 'existing-user' } });
    await expect(ensureParticipantAuth()).resolves.toBe('existing-user');
    expect(fake.signInAnonymously).not.toHaveBeenCalled();
  });

  it('creates an anonymous user when no session exists', async () => {
    const fake = installFakeSupabase({ sessionUser: null });
    await expect(ensureParticipantAuth()).resolves.toBe('anon-user-id');
    expect(fake.signInAnonymously).toHaveBeenCalledTimes(1);
  });

  it('surfaces auth failures as friendly AppErrors', async () => {
    installFakeSupabase({ signInError: { message: 'Anonymous sign-ins are disabled' } });
    await expect(ensureParticipantAuth()).rejects.toMatchObject({
      code: 'auth_error',
    });
    installFakeSupabase({ sessionError: { message: 'JWT expired' } });
    await expect(ensureParticipantAuth()).rejects.toBeInstanceOf(AppError);
  });
});

describe('joinSession', () => {
  const joinSuccess = {
    ok: true,
    reconnected: false,
    identity_credential: CREDENTIAL,
    participant: {
      id: PARTICIPANT_ID,
      session_id: SESSION_ID,
      display_name: 'Sam Rivera',
      joined_at: '2026-12-26T11:52:00.000Z',
    },
    session: {
      id: SESSION_ID,
      session_code: SESSION_CODE,
      title: 'Team retro',
      status: 'waiting',
      total_questions: 3,
      current_question_order: 1,
      state_version: 1,
    },
  };

  it('validates the display name before calling the backend', async () => {
    const fake = installFakeSupabase();
    await expect(joinSession(SESSION_CODE, '   ')).rejects.toMatchObject({
      code: 'display_name_required',
    });
    expect(fake.rpc).not.toHaveBeenCalled();
  });

  it('calls join_session with the normalized code and name and stores the identity', async () => {
    const fake = installFakeSupabase({
      sessionUser: null,
      rpcResult: { data: joinSuccess, error: null },
    });

    const { result, identity: saved } = await joinSession(' k7m-pq2 ', '  Sam   Rivera ');

    expect(fake.signInAnonymously).toHaveBeenCalledTimes(1);
    expect(fake.rpc).toHaveBeenCalledWith('join_session', {
      p_session_code: 'K7MPQ2',
      p_display_name: 'Sam Rivera',
    });
    expect(result.ok).toBe(true);
    expect(saved).toEqual({
      sessionId: SESSION_ID,
      sessionCode: SESSION_CODE,
      participantId: PARTICIPANT_ID,
      credential: CREDENTIAL,
      displayName: 'Sam Rivera',
    });
    expect(getStoredIdentity(SESSION_ID)).toEqual(saved);
  });

  it('maps structured RPC failures to AppError and stores nothing', async () => {
    installFakeSupabase({
      sessionUser: { id: 'existing' },
      rpcResult: {
        data: {
          ok: false,
          error_code: 'display_name_taken',
          message: 'That display name is already taken in this session.',
        },
        error: null,
      },
    });

    await expect(joinSession(SESSION_CODE, 'Maya')).rejects.toMatchObject({
      code: 'display_name_taken',
      message: 'That display name is already taken in this session.',
    });
    expect(getStoredIdentity(SESSION_ID)).toBeNull();
  });

  it('maps transport failures to network_error', async () => {
    installFakeSupabase({
      sessionUser: { id: 'existing' },
      rpcResult: { data: null, error: { message: 'Failed to fetch' } },
    });
    await expect(joinSession(SESSION_CODE, 'Maya')).rejects.toMatchObject({
      code: 'network_error',
    });
  });
});

describe('touchParticipant', () => {
  it('sends the identity credential to the touch RPC', async () => {
    const fake = installFakeSupabase({
      rpcResult: { data: { ok: true, last_seen_at: '2026-12-26T12:00:00.000Z' }, error: null },
    });
    await touchParticipant(identity);
    expect(fake.rpc).toHaveBeenCalledWith('touch_participant', {
      p_session_id: SESSION_ID,
      p_participant_id: PARTICIPANT_ID,
      p_identity_credential: CREDENTIAL,
    });
  });
});

describe('useParticipantIdentity', () => {
  it('loads an identity for the session from localStorage', () => {
    saveParticipantIdentity(identity);
    const { result } = renderHook(() => useParticipantIdentity(SESSION_ID));
    expect(result.current.identity).toEqual(identity);
  });

  it('persists and clears the identity, and syncs across tabs', () => {
    const { result } = renderHook(() => useParticipantIdentity(SESSION_ID));
    expect(result.current.identity).toBeNull();

    act(() => {
      result.current.setIdentity(identity);
    });
    expect(result.current.identity).toEqual(identity);
    expect(getStoredIdentity(SESSION_ID)).toEqual(identity);

    // Another tab rotates the stored credential.
    const rotated = { ...identity, credential: 'b'.repeat(64) };
    window.localStorage.setItem(storageKey(SESSION_ID), JSON.stringify(rotated));
    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', { key: storageKey(SESSION_ID), newValue: JSON.stringify(rotated) }),
      );
    });
    expect(result.current.identity).toEqual(rotated);

    act(() => {
      result.current.clearIdentity();
    });
    expect(result.current.identity).toBeNull();
    expect(getStoredIdentity(SESSION_ID)).toBeNull();
  });

  it('derives identity for a different session id after a route change', () => {
    const otherId = '99999999-9999-4999-8999-999999999999';
    saveParticipantIdentity(identity);
    saveParticipantIdentity({ ...identity, sessionId: otherId, displayName: 'Other Session' });

    const { result, rerender } = renderHook(
      ({ sessionId }: { sessionId: string }) => useParticipantIdentity(sessionId),
      { initialProps: { sessionId: SESSION_ID } },
    );
    expect(result.current.identity?.sessionId).toBe(SESSION_ID);

    rerender({ sessionId: otherId });
    expect(result.current.identity?.sessionId).toBe(otherId);
    expect(result.current.identity?.displayName).toBe('Other Session');
  });
});

describe('auth mock sanity', () => {
  it('does not touch Supabase when constructing mock auth', () => {
    expect(makeAuth().isHost).toBe(true);
  });
});
