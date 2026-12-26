import { invokeRpc } from '@/lib/rpc';
import type { SubmitAnswerInput, SubmitAnswerResponse } from '@/types/response';

/**
 * Calls the authoritative `submit_answer` RPC.
 *
 * Structured failures (`question_already_answered`, `session_paused`, …) are
 * returned as values so the caller can react precisely. Transport failures
 * throw an `AppError`; because the database may still have accepted the
 * answer, callers must reconcile against `get_session_state` before retrying.
 */
export async function submitAnswer(input: SubmitAnswerInput): Promise<SubmitAnswerResponse> {
  return invokeRpc<SubmitAnswerResponse>(
    'submit_answer',
    {
      p_session_id: input.sessionId,
      p_participant_id: input.participantId,
      p_answer_text: input.answerText,
      p_identity_credential: input.credential,
      p_session_question_id: input.sessionQuestionId,
    },
    "We couldn't submit your answer. Please try again.",
  );
}
