import { useCallback, useEffect, useState } from 'react';
import { STORAGE_KEYS } from '@/lib/constants';
import {
  clearParticipantIdentity,
  getStoredIdentity,
  saveParticipantIdentity,
} from '@/services/participant.service';
import type { ParticipantIdentity } from '@/types/participant';

export interface UseParticipantIdentityResult {
  /** This browser's saved identity for the session, or null when none exists. */
  identity: ParticipantIdentity | null;
  /** Replaces the stored identity (e.g. after reconnecting and rotating the credential). */
  setIdentity: (identity: ParticipantIdentity) => void;
  /** Forgets this browser's identity for the session. */
  clearIdentity: () => void;
}

interface StoredIdentityState {
  sessionId: string | null;
  identity: ParticipantIdentity | null;
}

function readForSession(sessionId: string | null): StoredIdentityState {
  return {
    sessionId,
    identity: sessionId ? getStoredIdentity(sessionId) : null,
  };
}

/**
 * Reads the participant identity for a session from localStorage and keeps it
 * in sync across tabs (so a re-join in another tab rotating the credential is
 * picked up here too).
 */
export function useParticipantIdentity(
  sessionId: string | null | undefined,
): UseParticipantIdentityResult {
  const normalizedId = sessionId ?? null;
  const [stored, setStored] = useState<StoredIdentityState>(() => readForSession(normalizedId));

  // Always derive the identity for the session currently in the URL. When the
  // route changes to a different session id before any event fires, read that
  // session's saved identity directly instead of showing the previous one.
  const identity =
    stored.sessionId === normalizedId
      ? stored.identity
      : normalizedId
        ? getStoredIdentity(normalizedId)
        : null;

  // Keep the in-memory identity in sync with other tabs using this browser.
  useEffect(() => {
    if (!normalizedId) return undefined;
    const key = `${STORAGE_KEYS.participantPrefix}${normalizedId}`;
    const handleStorage = (event: StorageEvent) => {
      if (event.key === key || event.key === null) {
        setStored(readForSession(normalizedId));
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [normalizedId]);

  const setIdentity = useCallback(
    (next: ParticipantIdentity) => {
      saveParticipantIdentity(next);
      setStored({ sessionId: normalizedId, identity: next });
    },
    [normalizedId],
  );

  const clearIdentity = useCallback(() => {
    if (normalizedId) clearParticipantIdentity(normalizedId);
    setStored({ sessionId: normalizedId, identity: null });
  }, [normalizedId]);

  return { identity, setIdentity, clearIdentity };
}
