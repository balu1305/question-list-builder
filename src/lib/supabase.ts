import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AppError, NOT_CONFIGURED_MESSAGE } from './errors';

const rawUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const rawAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();

function isValidHttpUrl(value: string): boolean {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * True when both required frontend environment variables are present and the
 * URL is well formed. The UI shows setup instructions when this is false and
 * never crashes at import time.
 */
export const isSupabaseConfigured = isValidHttpUrl(rawUrl) && rawAnonKey.length > 0;

let client: SupabaseClient | null = null;

if (isSupabaseConfigured) {
  client = createClient(rawUrl, rawAnonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storageKey: 'pulseboard-auth',
    },
    realtime: {
      params: {
        eventsPerSecond: 20,
      },
    },
  });
}

/**
 * Returns the shared Supabase browser client. Only the public anon key is
 * ever used in the frontend; the service-role key must never be exposed.
 */
export function getSupabase(): SupabaseClient {
  if (!client) {
    throw new AppError('not_configured', NOT_CONFIGURED_MESSAGE);
  }
  return client;
}

export function getSupabaseIfConfigured(): SupabaseClient | null {
  return client;
}
