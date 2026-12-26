export interface Question {
  id: string;
  question_text: string;
  helper_text: string | null;
  display_order: number;
}

export interface Questionnaire {
  id: string;
  title: string;
  description: string | null;
  questions: Question[];
  createdAt: string;
  updatedAt: string;
  /** Number of non-terminal sessions currently using a snapshot of this questionnaire. */
  liveSessionCount: number;
}

export interface QuestionnaireSummary {
  id: string;
  title: string;
  description: string | null;
  questionCount: number;
  createdAt: string;
  updatedAt: string;
  /** Non-terminal sessions (waiting / active / paused) created from this questionnaire. */
  liveSessionCount: number;
  /** Total sessions ever created from this questionnaire. */
  totalSessionCount: number;
}

/** A question being edited in the questionnaire editor (client-side key for drag & drop). */
export interface QuestionDraft {
  key: string;
  question_text: string;
  helper_text: string;
}

/** Payload sent to the `save_questionnaire` RPC. */
export interface QuestionInput {
  question_text: string;
  helper_text?: string | null;
}

export interface QuestionnaireInput {
  title: string;
  description?: string | null;
  questions: QuestionInput[];
}

export interface FieldErrorMap {
  title?: string;
  description?: string;
  questions?: string;
  /** Errors keyed by the question's client-side key. */
  questionErrors: Record<string, { text?: string; helper?: string }>;
}

export interface QuestionnaireValidationResult {
  valid: boolean;
  errors: FieldErrorMap;
  /** Trimmed, normalized values ready to be sent to the server. */
  normalized: {
    title: string;
    description: string | null;
    questions: QuestionInput[];
  };
}

export type SaveQuestionnaireResult =
  | { ok: true; questionnaire_id: string }
  | { ok: false; error_code: string; message: string };

export type DuplicateQuestionnaireResult =
  | { ok: true; questionnaire_id: string }
  | { ok: false; error_code: string; message: string };
