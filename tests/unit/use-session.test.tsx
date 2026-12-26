import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useSession } from '@/hooks/useSession';
import { AppError } from '@/lib/errors';
import { getSessionState } from '@/services/session.service';
import type { SessionState } from '@/types/session';
import { SESSION_ID, makeSessionState } from './test-utils';

vi.mock('@/services/session.service', () => ({
  getSessionState: vi.fn(),
}));

const mockedGetSessionState = vi.mocked(getSessionState);

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function versionOf(state: SessionState | null): number | undefined {
  return state?.session.state_version;
}

function stateWithVersion(version: number, overrides: Parameters<typeof makeSessionState>[0] = {}): SessionState {
  return makeSessionState({
    ...overrides,
    session: { state_version: version, ...(overrides.session ?? {}) },
  });
}

beforeEach(() => {
  mockedGetSessionState.mockReset();
});

describe('useSession', () => {
  it('does nothing when no session id is provided', () => {
    const { result } = renderHook(() => useSession(null));
    expect(result.current).toMatchObject({
      state: null,
      loading: false,
      error: null,
    });
    expect(mockedGetSessionState).not.toHaveBeenCalled();
  });

  it('loads the authoritative session state and toggles loading', async () => {
    const pending = deferred<SessionState>();
    mockedGetSessionState.mockReturnValue(pending.promise);

    const { result } = renderHook(() => useSession(SESSION_ID));
    expect(result.current.loading).toBe(true);

    await waitFor(() => expect(mockedGetSessionState).toHaveBeenCalledWith(SESSION_ID));
    const state = stateWithVersion(1);
    pending.resolve(state);

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.state).toEqual(state);
    expect(result.current.error).toBeNull();
    expect(result.current.refreshing).toBe(false);
  });

  it('surfaces an error only when there is no state, then clears it after a successful retry', async () => {
    mockedGetSessionState.mockRejectedValueOnce(new AppError('network_error', 'Offline'));
    const { result } = renderHook(() => useSession(SESSION_ID));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.state).toBeNull();
    expect(result.current.error).toMatchObject({
      code: 'network_error',
      message: 'Offline',
    });

    const state = stateWithVersion(1);
    mockedGetSessionState.mockResolvedValueOnce(state);
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.error).toBeNull();
    expect(result.current.state).toEqual(state);
  });

  it('keeps the last good state when a background refresh fails', async () => {
    const initial = stateWithVersion(2);
    mockedGetSessionState.mockResolvedValueOnce(initial);
    const { result } = renderHook(() => useSession(SESSION_ID));
    await waitFor(() => expect(result.current.state).toEqual(initial));

    mockedGetSessionState.mockRejectedValueOnce(new AppError('network_error', 'Offline'));
    let refreshed: SessionState | null = null;
    await act(async () => {
      refreshed = await result.current.refresh();
    });

    expect(refreshed).toBeNull();
    expect(result.current.state).toEqual(initial);
    expect(result.current.error).toBeNull();
  });

  it('does not overwrite newer state with an older state_version', async () => {
    const v3 = stateWithVersion(3);
    const v2 = stateWithVersion(2, { session: { status: 'paused', current_question_order: 2 } });
    mockedGetSessionState.mockResolvedValueOnce(v3);

    const { result } = renderHook(() => useSession(SESSION_ID));
    await waitFor(() => expect(result.current.state).toEqual(v3));

    mockedGetSessionState.mockResolvedValueOnce(v2);
    let refreshed: SessionState | null = null;
    await act(async () => {
      refreshed = await result.current.refresh();
    });

    expect(result.current.state).toEqual(v3);
    expect(versionOf(refreshed)).toBe(3);
  });

  it('ignores an out-of-order response when a newer request already applied', async () => {
    const initial = stateWithVersion(1);
    mockedGetSessionState.mockResolvedValueOnce(initial);
    const { result } = renderHook(() => useSession(SESSION_ID));
    await waitFor(() => expect(result.current.state).toEqual(initial));

    const slow = deferred<SessionState>();
    const fast = deferred<SessionState>();
    mockedGetSessionState.mockReturnValueOnce(slow.promise).mockReturnValueOnce(fast.promise);

    let slowResult: SessionState | null = null;
    let fastPromise!: Promise<SessionState | null>;
    act(() => {
      void result.current.refresh().then((value) => {
        slowResult = value;
      });
      fastPromise = result.current.refresh();
    });

    const newer = stateWithVersion(4, { session: { status: 'paused' } });
    await act(async () => {
      fast.resolve(newer);
      await fastPromise;
    });
    expect(result.current.state).toEqual(newer);

    const older = stateWithVersion(2);
    await act(async () => {
      slow.resolve(older);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.state).toEqual(newer);
    expect(versionOf(slowResult)).toBe(4);
  });

  it('reconciles automatically when the window regains focus or connectivity', async () => {
    let now = 1_000_000;
    const spy = vi.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      const first = stateWithVersion(1);
      const second = stateWithVersion(2);
      const third = stateWithVersion(3);
      mockedGetSessionState
        .mockResolvedValueOnce(first)
        .mockResolvedValueOnce(second)
        .mockResolvedValueOnce(third);

      const { result } = renderHook(() => useSession(SESSION_ID));
      await waitFor(() => expect(result.current.state).toEqual(first));

      await act(async () => {
        window.dispatchEvent(new Event('focus'));
        await Promise.resolve();
      });
      await waitFor(() => expect(result.current.state).toEqual(second));

      // Auto-refresh is throttled, so advance the clock past the window.
      now += 1_000;
      await act(async () => {
        window.dispatchEvent(new Event('online'));
        await Promise.resolve();
      });
      await waitFor(() => expect(result.current.state).toEqual(third));
      expect(mockedGetSessionState).toHaveBeenCalledTimes(3);

      // Events within the throttle window are ignored.
      window.dispatchEvent(new Event('focus'));
      expect(mockedGetSessionState).toHaveBeenCalledTimes(3);
    } finally {
      spy.mockRestore();
    }
  });

  it('resets state when the session id changes', async () => {
    const first = stateWithVersion(5);
    const otherId = '99999999-9999-4999-8999-999999999999';
    const second = stateWithVersion(1, { session: { id: otherId, title: 'Second session' } });
    mockedGetSessionState.mockImplementation(async (id: string) => (id === SESSION_ID ? first : second));

    const { result, rerender } = renderHook(
      ({ id }: { id: string }) => useSession(id),
      { initialProps: { id: SESSION_ID } },
    );
    await waitFor(() => expect(result.current.state).toEqual(first));

    rerender({ id: otherId });
    await waitFor(() => expect(result.current.state?.session.id).toBe(otherId));
    expect(result.current.state?.session.state_version).toBe(1);
  });
});
