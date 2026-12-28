import { useCallback, useEffect, useState } from 'react';
import { STORAGE_KEYS } from '@/lib/constants';
import {
  clearInspectionParticipant,
  getStoredInspectionParticipant,
  saveInspectionParticipant,
} from '@/services/inspection-participant.service';
import type { InspectionParticipantIdentity } from '@/types/inspection';

export interface UseInspectionParticipantResult {
  participant: InspectionParticipantIdentity | null;
  setParticipant: (next: InspectionParticipantIdentity) => void;
  clearParticipant: () => void;
}

/**
 * Persists the passwordless participant identity (Name + Email + token) in
 * localStorage and keeps it in sync across browser tabs.
 */
export function useInspectionParticipant(): UseInspectionParticipantResult {
  const [participant, setParticipantState] = useState<InspectionParticipantIdentity | null>(
    () => getStoredInspectionParticipant(),
  );

  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEYS.inspectionParticipant || event.key === null) {
        setParticipantState(getStoredInspectionParticipant());
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const setParticipant = useCallback((next: InspectionParticipantIdentity) => {
    saveInspectionParticipant(next);
    setParticipantState(next);
  }, []);

  const clearParticipant = useCallback(() => {
    clearInspectionParticipant();
    setParticipantState(null);
  }, []);

  return { participant, setParticipant, clearParticipant };
}
