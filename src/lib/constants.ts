import type { SessionStatus } from '@/types/database';

export const APP_NAME = 'LineCheck';
export const APP_TAGLINE = 'Assembly line checkpoint inspection.';

export const LIMITS = {
  title: 150,
  description: 1000,
  questionText: 500,
  helperText: 300,
  maxQuestions: 200,
  answer: 5000,
  displayName: 40,
  profileName: 80,
  sessionCode: 6,
  passwordMin: 8,
  passwordMax: 72,
  email: 254,
} as const;

/** Unambiguous 6-character alphabet (mirrors `generate_session_code()` in SQL). */
export const SESSION_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const SESSION_CODE_PATTERN = /^[A-Z0-9]{6}$/;
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const STORAGE_KEYS = {
  participantPrefix: 'pulseboard:participant:',
  inspectionParticipant: 'linecheck:participant',
} as const;

export const REALTIME_TOPIC_PREFIX = 'session:';

/** Sessions in these states still accept participants and are considered live. */
export const LIVE_SESSION_STATUSES: SessionStatus[] = ['waiting', 'active', 'paused'];

/** Terminal states that can never change again. */
export const TERMINAL_SESSION_STATUSES: SessionStatus[] = ['completed', 'cancelled'];

export const SESSION_STATUS_META: Record<
  SessionStatus,
  { label: string; description: string }
> = {
  waiting: { label: 'Waiting', description: 'Lobby is open. Participants can join.' },
  active: { label: 'Active', description: 'The current question accepts answers.' },
  paused: { label: 'Paused', description: 'Submissions are temporarily disabled.' },
  completed: { label: 'Completed', description: 'This session has ended.' },
  cancelled: { label: 'Cancelled', description: 'This session was cancelled by the host.' },
};

/** Timeout after which an answer submission is treated as uncertain. */
export const SUBMIT_TIMEOUT_MS = 15_000;
/** Coalescing window for Realtime-triggered state refreshes. */
export const REFRESH_DEBOUNCE_MS = 120;
