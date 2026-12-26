import type { SessionHistoryItem, SessionStatus } from '@/types/session';

/** Latest accepted answer in chronological history, or null when none exist. */
export function getLatestAcceptedAnswer(
  history: SessionHistoryItem[],
): SessionHistoryItem | null {
  if (!history || history.length === 0) return null;
  return history.reduce((latest, item) =>
    item.question_order >= latest.question_order ? item : latest,
  );
}

/** Find the accepted answer for a specific session question (used for race reconciliation). */
export function findAcceptedAnswer(
  history: SessionHistoryItem[],
  sessionQuestionId: string,
): SessionHistoryItem | null {
  return history.find((item) => item.session_question_id === sessionQuestionId) ?? null;
}

/** Percentage of questions that have an accepted answer (0–100, rounded). */
export function computeProgressPercent(answeredCount: number, totalQuestions: number): number {
  if (!Number.isFinite(totalQuestions) || totalQuestions <= 0) return 0;
  const answered = Number.isFinite(answeredCount) ? Math.max(0, answeredCount) : 0;
  const raw = Math.round((answered / totalQuestions) * 100);
  return Math.min(100, Math.max(0, raw));
}

/** Whether a session still accepts answers for its current question. */
export function canAcceptAnswers(status: SessionStatus): boolean {
  return status === 'active';
}

/** Whether a session is finished (completed or cancelled). */
export function isTerminalStatus(status: SessionStatus): boolean {
  return status === 'completed' || status === 'cancelled';
}

/** Human-friendly completion summary for a finished or ended-early session. */
export function describeCompletion(input: {
  status: SessionStatus;
  answeredCount: number;
  totalQuestions: number;
}): string {
  const { status, answeredCount, totalQuestions } = input;
  if (status === 'cancelled') return 'The host cancelled this session.';
  if (status === 'completed') {
    if (answeredCount >= totalQuestions) {
      return 'Every question has been answered.';
    }
    return 'The host ended this session before every question was answered.';
  }
  return '';
}

/** Relative ordering guard: ignore snapshots that are older than what we already show. */
export function isNewerOrEqualStateVersion(incoming: number, current: number): boolean {
  return incoming >= current;
}

/**
 * Derives how many questions have an accepted answer from
 * `current_question_order` (the next unanswered question, or total + 1).
 */
export function getAnsweredCountFromOrder(
  totalQuestions: number,
  currentQuestionOrder: number,
): number {
  const total = Math.max(0, totalQuestions);
  const answered = Math.max(0, currentQuestionOrder - 1);
  return Math.min(total, answered);
}
