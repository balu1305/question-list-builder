import type { SessionStatus } from './database';

export type { SessionStatus };

export interface SessionInfo {
  id: string;
  questionnaire_id: string | null;
  session_code: string;
  title: string;
  questionnaire_title: string;
  status: SessionStatus;
  current_question_order: number;
  total_questions: number;
  state_version: number;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  is_host: boolean;
  participant_count: number;
  answered_count: number;
}

export interface CurrentQuestion {
  id: string;
  display_order: number;
  question_number: number;
  question_text: string;
  helper_text: string | null;
  total_questions: number;
}

/** One accepted answer in the read-only session history. */
export interface SessionHistoryItem {
  id: string;
  session_question_id: string;
  question_order: number;
  question_text: string;
  helper_text: string | null;
  answer_text: string;
  participant_id: string;
  participant_name: string;
  submitted_at: string;
}

export interface SessionParticipant {
  id: string;
  display_name: string;
  joined_at: string;
  last_seen_at: string;
}

/** Authoritative snapshot returned by `get_session_state`. */
export interface SessionState {
  ok: true;
  session: SessionInfo;
  current_question: CurrentQuestion | null;
  history: SessionHistoryItem[];
  /** Present only for the host of the session. */
  participants: SessionParticipant[] | null;
  server_time: string;
}

/** Host session list entry (direct table read, host-only via RLS). */
export interface HostSessionSummary {
  id: string;
  questionnaireId: string | null;
  sessionCode: string;
  title: string;
  questionnaireTitle: string;
  status: SessionStatus;
  totalQuestions: number;
  currentQuestionOrder: number;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface CreateLiveSessionResponse {
  ok: true;
  session: {
    id: string;
    questionnaire_id: string;
    session_code: string;
    title: string;
    questionnaire_title: string;
    status: SessionStatus;
    current_question_order: number;
    total_questions: number;
    state_version: number;
    created_at: string;
  };
}

export interface SessionActionResponse {
  ok: true;
  status: SessionStatus;
  state_version: number;
}

export interface PublicSessionInfo {
  title: string;
  status: SessionStatus;
  joinable: boolean;
  participant_count: number;
}

export interface PublicSessionResponse {
  ok: true;
  session: PublicSessionInfo;
}

/** Push event names broadcast from the database to the private `session:<id>` channel. */
export const SESSION_EVENTS = [
  'session_state_changed',
  'answer_submitted',
  'participant_joined',
  'session_paused',
  'session_resumed',
  'session_completed',
  'session_cancelled',
] as const;

export type SessionEventName = (typeof SESSION_EVENTS)[number];

/** Hint payload delivered through Realtime. Never treated as the source of truth. */
export interface RealtimeHint {
  type: string;
  stateVersion?: number;
  participantName?: string | null;
  status?: SessionStatus;
}

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export interface PresenceMember {
  role: 'host' | 'participant';
  participantId: string | null;
  displayName: string;
  onlineAt?: string;
}
