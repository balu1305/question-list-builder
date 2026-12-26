/**
 * Per-question answer drafts stored in sessionStorage so a refresh or a mobile
 * keyboard dismissal never loses typed text. Drafts are scoped to one session
 * question and removed once that question's answer is accepted.
 */

function draftKey(sessionId: string, questionId: string): string {
  return `pulseboard:draft:${sessionId}:${questionId}`;
}

export function readAnswerDraft(sessionId: string, questionId: string): string {
  try {
    return window.sessionStorage.getItem(draftKey(sessionId, questionId)) ?? '';
  } catch {
    return '';
  }
}

export function writeAnswerDraft(sessionId: string, questionId: string, value: string): void {
  try {
    if (value.length === 0) {
      window.sessionStorage.removeItem(draftKey(sessionId, questionId));
    } else {
      window.sessionStorage.setItem(draftKey(sessionId, questionId), value);
    }
  } catch {
    // Storage may be unavailable (private mode / quota); the in-memory draft still works.
  }
}

export function clearAnswerDraft(sessionId: string, questionId: string): void {
  try {
    window.sessionStorage.removeItem(draftKey(sessionId, questionId));
  } catch {
    // Ignore storage errors.
  }
}
