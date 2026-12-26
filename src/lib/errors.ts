/**
 * Application error helpers. Every user-facing failure is mapped to a short,
 * friendly message — raw database or network errors are never shown.
 */

export class AppError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'AppError';
    this.code = code;
  }
}

export const NETWORK_ERROR_MESSAGE =
  "We couldn't reach the server. Check your internet connection and try again.";

const NETWORK_PATTERN =
  /failed to fetch|fetch failed|networkerror|network error|load failed|network request failed|networkerror when attempting|err_internet_disconnected|err_network|socket|timed? ?out|timeout|aborted/i;

/** Heuristic: did a fetch/WebSocket call fail because the network is unavailable? */
export function isNetworkError(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof AppError) return error.code === 'network_error';
  const message =
    typeof error === 'string'
      ? error
      : error instanceof Error
        ? error.message
        : typeof error === 'object' && 'message' in error && typeof error.message === 'string'
          ? error.message
          : '';
  if (!message) return false;
  if (error instanceof TypeError) return true;
  return NETWORK_PATTERN.test(message);
}

/**
 * Extract a safe, user-friendly message for any thrown value.
 * Unknown errors fall back to the provided generic message so raw internals
 * (SQL, stack traces, etc.) are never exposed.
 */
export function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof AppError) return error.message;
  if (isNetworkError(error)) return NETWORK_ERROR_MESSAGE;
  if (typeof error === 'string' && error.length > 0 && error.length < 200 && !/[{}<]/.test(error)) {
    if (/permission denied|row-level security|violates|syntax error|pgrst|postgrest|jwt|sql/i.test(error)) {
      return fallback;
    }
    return error;
  }
  return fallback;
}

/** Reason the Supabase credentials are missing or invalid. */
export const NOT_CONFIGURED_MESSAGE =
  'The app is not connected to Supabase yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your environment.';
