import type { SessionStatus } from './database';

export interface SubmitAnswerInput {
  sessionId: string;
  participantId: string;
  credential: string;
  sessionQuestionId: string;
  answerText: string;
}

/** Next question preview returned by a successful `submit_answer`. */
export interface NextQuestionInfo {
  id: string;
  display_order: number;
  question_text: string;
  helper_text: string | null;
}

/** Structured success result returned by the `submit_answer` RPC. */
export interface SubmitAnswerSuccess {
  ok: true;
  response_id: string;
  accepted_answer: string;
  submitted_by: string;
  participant_id: string;
  answered_question_order: number;
  answered_question_id: string;
  current_question_order: number;
  next_question_order: number | null;
  next_question: NextQuestionInfo | null;
  session_status: SessionStatus;
  state_version: number;
  submitted_at: string;
  completed_at: string | null;
}

/** Structured failure result returned by the `submit_answer` RPC. */
export interface SubmitAnswerFailure {
  ok: false;
  error_code: string;
  message: string;
  answered_by?: string;
  answer_text?: string;
  answered_question_order?: number;
  session_status?: SessionStatus;
  state_version?: number;
}

export type SubmitAnswerResponse = SubmitAnswerSuccess | SubmitAnswerFailure;

export interface TouchParticipantResponse {
  ok: boolean;
  last_seen_at?: string;
  error_code?: string;
  message?: string;
}
