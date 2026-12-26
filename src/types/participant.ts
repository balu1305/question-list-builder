import type { SessionStatus } from './database';

/**
 * Participant identity persisted in this browser for one session.
 * The credential is the secret returned once by `join_session`; it is stored
 * only in localStorage and never rendered or sent anywhere except the
 * `submit_answer` / `touch_participant` RPCs.
 */
export interface ParticipantIdentity {
  sessionId: string;
  sessionCode: string;
  participantId: string;
  credential: string;
  displayName: string;
}

export interface JoinedSessionInfo {
  id: string;
  session_code: string;
  title: string;
  status: SessionStatus;
  total_questions: number;
  current_question_order: number;
  state_version: number;
}

export interface JoinSessionResponse {
  ok: true;
  reconnected: boolean;
  identity_credential: string;
  participant: {
    id: string;
    session_id: string;
    display_name: string;
    joined_at: string;
  };
  session: JoinedSessionInfo;
}
