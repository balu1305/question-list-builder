import type { PresenceMember } from '@/types/session';

/**
 * Supabase Presence state is shaped as `{ [presenceKey]: PresenceMeta[] }`.
 * Extract the unique participant IDs that currently have at least one live
 * connection. Presence is informational only — never used for authorization.
 */
export function extractOnlineParticipantIds(
  presenceState: Record<string, unknown[]> | null | undefined,
): Set<string> {
  const ids = new Set<string>();
  if (!presenceState) return ids;

  for (const metas of Object.values(presenceState)) {
    if (!Array.isArray(metas)) continue;
    for (const meta of metas) {
      if (!meta || typeof meta !== 'object') continue;
      const member = meta as Partial<PresenceMember>;
      if (member.role === 'participant' && typeof member.participantId === 'string' && member.participantId.length > 0) {
        ids.add(member.participantId);
      }
    }
  }
  return ids;
}

/** Counts unique online participants from a Supabase presence state map. */
export function countOnlineParticipants(
  presenceState: Record<string, unknown[]> | null | undefined,
): number {
  return extractOnlineParticipantIds(presenceState).size;
}

/** Whether the given participant id currently has a live connection. */
export function isParticipantOnline(onlineIds: ReadonlySet<string>, participantId: string): boolean {
  return onlineIds.has(participantId);
}
