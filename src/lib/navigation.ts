import { mapAuthErrorMessage } from '@/services/auth.service';

/**
 * Only allow in-app relative paths as post-login destinations. Anything that
 * looks like an external URL or auth loop falls back to the dashboard.
 */
export function getSafeNext(raw: string | null | undefined): string {
  if (!raw) return '/dashboard';
  if (!raw.startsWith('/')) return '/dashboard';
  if (raw.startsWith('//') || raw.startsWith('/\\')) return '/dashboard';
  if (raw.startsWith('/auth/')) return '/dashboard';
  return raw;
}

function parseUrlParams(): { hash: URLSearchParams; query: URLSearchParams } | null {
  if (typeof window === 'undefined') return null;
  return {
    hash: new URLSearchParams(window.location.hash.replace(/^#/, '')),
    query: new URLSearchParams(window.location.search),
  };
}

/**
 * Reads an auth link failure from the URL (expired recovery links, denied
 * email confirmations) and returns a friendly message, or null when absent.
 */
export function readAuthLinkError(): string | null {
  const params = parseUrlParams();
  if (!params) return null;
  const { hash, query } = params;

  const errorCode =
    hash.get('error_code') ?? query.get('error_code') ?? undefined;
  const error =
    hash.get('error_description') ??
    query.get('error_description') ??
    hash.get('error') ??
    query.get('error') ??
    query.get('error_code');

  if (!error && !errorCode) return null;

  const friendlyCode =
    errorCode ?? (error === 'access_denied' ? 'otp_expired' : undefined);

  return mapAuthErrorMessage({
    code: friendlyCode,
    message: decodeURIComponent((error ?? '').replace(/\+/g, ' ')),
  });
}

/** True when the current URL carries an auth error (expired/invalid link). */
export function hasAuthLinkError(): boolean {
  const params = parseUrlParams();
  if (!params) return false;
  const { hash, query } = params;
  return Boolean(
    hash.get('error') ||
      hash.get('error_code') ||
      query.get('error') ||
      query.get('error_code'),
  );
}
