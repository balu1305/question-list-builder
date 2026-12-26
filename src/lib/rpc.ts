import { getSupabase } from './supabase';
import { AppError, getErrorMessage, isNetworkError, NETWORK_ERROR_MESSAGE } from './errors';

/**
 * Invokes a PostgreSQL RPC through PostgREST. Transport failures are converted
 * into friendly `AppError`s; structured `{ ok: false }` responses are returned
 * as-is so callers can branch on the domain error code.
 */
export async function invokeRpc<T>(
  fn: string,
  params: Record<string, unknown>,
  fallbackMessage: string,
): Promise<T> {
  let data: unknown;
  try {
    const response = await getSupabase().rpc(fn, params);
    if (response.error) {
      if (isNetworkError(response.error)) {
        throw new AppError('network_error', NETWORK_ERROR_MESSAGE);
      }
      throw new AppError('request_failed', fallbackMessage);
    }
    data = response.data;
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (isNetworkError(error)) throw new AppError('network_error', NETWORK_ERROR_MESSAGE);
    throw new AppError('request_failed', getErrorMessage(error, fallbackMessage));
  }

  if (data === null || data === undefined || typeof data !== 'object') {
    throw new AppError('invalid_response', fallbackMessage);
  }

  return data as T;
}

export interface RpcErrorPayload {
  ok: false;
  error_code: string;
  message: string;
}

export function isRpcError(value: { ok: boolean }): value is RpcErrorPayload {
  return value.ok === false;
}

/** Defensive access to the fields of an unknown RPC error payload. */
export function rpcErrorDetails(
  value: Partial<RpcErrorPayload> | null | undefined,
  fallbackMessage: string,
): { code: string; message: string } {
  const code =
    value && typeof value.error_code === 'string' && value.error_code.length > 0
      ? value.error_code
      : 'request_failed';
  const message =
    value && typeof value.message === 'string' && value.message.length > 0
      ? value.message
      : fallbackMessage;
  return { code, message };
}
