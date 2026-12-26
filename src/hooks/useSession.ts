import { useCallback, useEffect, useRef, useState } from 'react';
import { getSessionState } from '@/services/session.service';
import { AppError, getErrorMessage } from '@/lib/errors';
import { isNewerOrEqualStateVersion } from '@/lib/session-utils';
import type { SessionState } from '@/types/session';

export interface UseSessionResult {
  /** Latest authoritative snapshot (never older than a previously applied one). */
  state: SessionState | null;
  /** True until the first fetch for the current session id settles. */
  loading: boolean;
  /** True while any background/foreground refresh is in flight. */
  refreshing: boolean;
  /** Initial load failure (only set while no state is available). */
  error: AppError | null;
  /**
   * Fetches the authoritative state. Resolves with the latest state applied
   * (or `null` when the request failed / session id is missing).
   */
  refresh: () => Promise<SessionState | null>;
}

const LOAD_FALLBACK = "We couldn't load this session. Please try again.";

/**
 * Authoritative session state loader with:
 *  - out-of-order response protection (`state_version` + request sequence),
 *  - automatic refresh when the tab regains focus / becomes visible / reconnects.
 */
export function useSession(sessionId: string | null | undefined): UseSessionResult {
  const normalizedId = sessionId ?? null;

  const [state, setState] = useState<SessionState | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(normalizedId));
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

  const sessionIdRef = useRef<string | null>(normalizedId);
  const stateRef = useRef<SessionState | null>(null);
  const requestSeqRef = useRef(0);
  const appliedSeqRef = useRef(0);

  const refresh = useCallback(async (): Promise<SessionState | null> => {
    const sid = normalizedId;
    if (!sid) return null;

    const seq = ++requestSeqRef.current;
    setRefreshing(true);

    try {
      const next = await getSessionState(sid);
      if (sessionIdRef.current !== sid) return null;

      // A newer request already applied its result; do not overwrite with stale data.
      if (seq < appliedSeqRef.current) return stateRef.current;

      appliedSeqRef.current = seq;
      const current = stateRef.current;
      if (
        !current ||
        isNewerOrEqualStateVersion(next.session.state_version, current.session.state_version)
      ) {
        stateRef.current = next;
        setState(next);
      }
      setError(null);
      return stateRef.current;
    } catch (err) {
      if (sessionIdRef.current !== sid) return null;
      if (seq < appliedSeqRef.current) return stateRef.current;

      const appError =
        err instanceof AppError
          ? err
          : new AppError('request_failed', getErrorMessage(err, LOAD_FALLBACK));
      // Only surface the error when there is nothing useful on screen.
      if (!stateRef.current) setError(appError);
      return null;
    } finally {
      if (sessionIdRef.current === sid) {
        setRefreshing(false);
        setLoading(false);
      }
    }
  }, [normalizedId]);

  // Reset and load whenever the session id changes.
  useEffect(() => {
    sessionIdRef.current = normalizedId;
    stateRef.current = null;
    appliedSeqRef.current = 0;
    let cancelled = false;
    void (async () => {
      // Defer state resets to a microtask so this effect only starts the load
      // (avoiding cascading synchronous renders on prop changes).
      await Promise.resolve();
      if (cancelled || sessionIdRef.current !== normalizedId) return;
      setState(null);
      setError(null);
      setRefreshing(false);
      if (normalizedId) {
        setLoading(true);
        void refresh();
      } else {
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [normalizedId, refresh]);

  // Safety net: reconcile when the tab becomes visible, regains focus or reconnects.
  useEffect(() => {
    if (!normalizedId) return undefined;

    let lastAutoRefresh = 0;
    const autoRefresh = () => {
      const now = Date.now();
      if (now - lastAutoRefresh < 800) return;
      lastAutoRefresh = now;
      void refresh();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') autoRefresh();
    };
    const handleFocus = () => autoRefresh();
    const handleOnline = () => autoRefresh();

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('online', handleOnline);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('online', handleOnline);
    };
  }, [normalizedId, refresh]);

  return { state, loading, refreshing, error, refresh };
}
