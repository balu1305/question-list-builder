import { getSupabase } from '@/lib/supabase';
import { AppError } from '@/lib/errors';
import { invokeRpc, rpcErrorDetails, type RpcErrorPayload } from '@/lib/rpc';
import { STORAGE_KEYS, UUID_PATTERN } from '@/lib/constants';
import { normalizeSessionCode, validateDisplayName } from '@/lib/validators';
import { mapAuthErrorMessage } from './auth.service';
import type {
  JoinSessionResponse,
  ParticipantIdentity,
} from '@/types/participant';
import type { TouchParticipantResponse } from '@/types/response';

const CREDENTIAL_PATTERN = /^[0-9a-f]{64}$/;

function storageKey(sessionId: string): string {
  return `${STORAGE_KEYS.participantPrefix}${sessionId}`;
}

function parseIdentity(raw: string | null): ParticipantIdentity | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<ParticipantIdentity> | null;
    if (
      !value ||
      typeof value.sessionId !== 'string' ||
      !UUID_PATTERN.test(value.sessionId) ||
      typeof value.sessionCode !== 'string' ||
      typeof value.participantId !== 'string' ||
      !UUID_PATTERN.test(value.participantId) ||
      typeof value.credential !== 'string' ||
      !CREDENTIAL_PATTERN.test(value.credential) ||
      typeof value.displayName !== 'string' ||
      value.displayName.length === 0
    ) {
      return null;
    }
    return {
      sessionId: value.sessionId,
      sessionCode: normalizeSessionCode(value.sessionCode),
      participantId: value.participantId,
      credential: value.credential,
      displayName: value.displayName,
    };
  } catch {
    return null;
  }
}

/** Reads this browser's participant identity for a session (never logs the credential). */
export function getStoredIdentity(sessionId: string): ParticipantIdentity | null {
  try {
    return parseIdentity(window.localStorage.getItem(storageKey(sessionId)));
  } catch {
    return null;
  }
}

/** Finds a stored identity by session code (used on the join page to offer reconnection). */
export function getStoredIdentityByCode(sessionCode: string): ParticipantIdentity | null {
  const code = normalizeSessionCode(sessionCode);
  if (!code) return null;
  try {
    const storage = window.localStorage;
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (!key || !key.startsWith(STORAGE_KEYS.participantPrefix)) continue;
      const identity = parseIdentity(storage.getItem(key));
      if (identity && identity.sessionCode === code) return identity;
    }
  } catch {
    // Storage unavailable — treat as no stored identity.
  }
  return null;
}

export function saveParticipantIdentity(identity: ParticipantIdentity): void {
  try {
    window.localStorage.setItem(storageKey(identity.sessionId), JSON.stringify(identity));
  } catch {
    // Storage unavailable (private mode); the live page keeps the identity in memory.
  }
}

export function clearParticipantIdentity(sessionId: string): void {
  try {
    window.localStorage.removeItem(storageKey(sessionId));
  } catch {
    // Ignore storage errors.
  }
}

/**
 * Ensures there is a Supabase auth session for the participant. Existing
 * sessions (anonymous or a signed-in host) are reused; otherwise an anonymous
 * user is created so RLS and private Realtime channels can authorize requests.
 */
export async function ensureParticipantAuth(): Promise<string> {
  const supabase = getSupabase();
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) {
    throw new AppError('auth_error', mapAuthErrorMessage(sessionError));
  }
  if (sessionData.session?.user) {
    return sessionData.session.user.id;
  }

  const { data, error } = await supabase.auth.signInAnonymously();
  if (error || !data.user) {
    throw new AppError(
      'auth_error',
      mapAuthErrorMessage(error ?? { message: 'Anonymous sign-in failed' }),
    );
  }
  return data.user.id;
}

/**
 * Joins a session (or reconnects the same browser to its existing participant
 * record) and persists the returned identity credential locally.
 */
export async function joinSession(
  sessionCode: string,
  displayName: string,
): Promise<{ result: JoinSessionResponse; identity: ParticipantIdentity }> {
  const code = normalizeSessionCode(sessionCode);
  const name = validateDisplayName(displayName);
  if (name.error) {
    throw new AppError('display_name_required', name.error);
  }

  await ensureParticipantAuth();

  const raw = await invokeRpc<JoinSessionResponse | RpcErrorPayload>(
    'join_session',
    { p_session_code: code, p_display_name: name.value },
    "We couldn't join the session. Please try again.",
  );

  if (!raw.ok) {
    const details = rpcErrorDetails(raw, "We couldn't join the session. Please try again.");
    throw new AppError(details.code, details.message);
  }

  const identity: ParticipantIdentity = {
    sessionId: raw.participant.session_id,
    sessionCode: raw.session.session_code,
    participantId: raw.participant.id,
    credential: raw.identity_credential,
    displayName: raw.participant.display_name,
  };
  saveParticipantIdentity(identity);
  return { result: raw, identity };
}

/** Updates the informational `last_seen_at` timestamp (never used for authorization). */
export async function touchParticipant(identity: ParticipantIdentity): Promise<TouchParticipantResponse> {
  return invokeRpc<TouchParticipantResponse>(
    'touch_participant',
    {
      p_session_id: identity.sessionId,
      p_participant_id: identity.participantId,
      p_identity_credential: identity.credential,
    },
    "We couldn't refresh your presence. Please try again.",
  );
}
