import { LIMITS, SESSION_CODE_PATTERN } from './constants';
import type {
  FieldErrorMap,
  QuestionnaireValidationResult,
} from '@/types/questionnaire';

/** Counts characters the same way PostgreSQL `char_length()` does (code points). */
export function charLength(value: string): number {
  return Array.from(value).length;
}

export interface FieldValidation {
  value: string;
  error?: string;
}

/* -------------------------------------------------------------------------- */
/* Questionnaire fields                                                       */
/* -------------------------------------------------------------------------- */

export function validateTitle(raw: string | null | undefined): FieldValidation {
  const value = (raw ?? '').trim();
  if (charLength(value) < 1) return { value, error: 'A title is required.' };
  if (charLength(value) > LIMITS.title) {
    return { value, error: `The title must be ${LIMITS.title} characters or fewer.` };
  }
  return { value };
}

export function validateDescription(raw: string | null | undefined): FieldValidation {
  const value = (raw ?? '').trim();
  if (charLength(value) > LIMITS.description) {
    return { value, error: `The description must be ${LIMITS.description.toLocaleString('en-US')} characters or fewer.` };
  }
  return { value };
}

export function validateQuestionText(raw: string | null | undefined): FieldValidation {
  const value = (raw ?? '').trim();
  if (charLength(value) < 1) return { value, error: 'Question text is required.' };
  if (charLength(value) > LIMITS.questionText) {
    return { value, error: `Question text must be ${LIMITS.questionText} characters or fewer.` };
  }
  return { value };
}

export function validateHelperText(raw: string | null | undefined): FieldValidation {
  const value = (raw ?? '').trim();
  if (charLength(value) > LIMITS.helperText) {
    return { value, error: `Helper text must be ${LIMITS.helperText} characters or fewer.` };
  }
  return { value };
}

export interface ValidatableQuestion {
  key?: string;
  question_text: string;
  helper_text?: string | null;
}

export interface ValidatableQuestionnaire {
  title: string;
  description?: string | null;
  questions: ValidatableQuestion[];
}

/**
 * Validates a questionnaire draft and returns both per-field errors and the
 * trimmed, normalized payload accepted by the `save_questionnaire` RPC.
 */
export function validateQuestionnaireInput(
  input: ValidatableQuestionnaire,
): QuestionnaireValidationResult {
  const errors: FieldErrorMap = { questionErrors: {} };

  const title = validateTitle(input.title);
  if (title.error) errors.title = title.error;

  const description = validateDescription(input.description);
  if (description.error) errors.description = description.error;

  const questions = input.questions ?? [];
  if (questions.length < 1) {
    errors.questions = 'Add at least one question before saving.';
  } else if (questions.length > LIMITS.maxQuestions) {
    errors.questions = `A questionnaire can contain at most ${LIMITS.maxQuestions} questions.`;
  }

  const normalizedQuestions = questions.map((question, index) => {
    const key = question.key ?? String(index);
    const text = validateQuestionText(question.question_text);
    const helper = validateHelperText(question.helper_text);

    if (text.error || helper.error) {
      errors.questionErrors[key] = {
        ...(text.error ? { text: text.error } : {}),
        ...(helper.error ? { helper: helper.error } : {}),
      };
    }

    return {
      question_text: text.value,
      helper_text: helper.value.length > 0 ? helper.value : null,
    };
  });

  const hasQuestionErrors = Object.keys(errors.questionErrors).length > 0;
  const valid =
    !errors.title &&
    !errors.description &&
    !errors.questions &&
    !hasQuestionErrors;

  return {
    valid,
    errors,
    normalized: {
      title: title.value,
      description: description.value.length > 0 ? description.value : null,
      questions: normalizedQuestions,
    },
  };
}

/* -------------------------------------------------------------------------- */
/* Joining / participant fields                                               */
/* -------------------------------------------------------------------------- */

/**
 * Mirrors the server-side normalization: strips control characters, collapses
 * whitespace runs, and trims.
 */
export function normalizeDisplayName(raw: string | null | undefined): string {
  return (raw ?? '')
    // Control characters are intentionally stripped to mirror the server.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function validateDisplayName(raw: string | null | undefined): FieldValidation {
  const value = normalizeDisplayName(raw);
  if (value.length < 1) return { value, error: 'Please enter your name.' };
  if (charLength(value) > LIMITS.displayName) {
    return { value, error: `Your name must be ${LIMITS.displayName} characters or fewer.` };
  }
  return { value };
}

export function validateProfileName(raw: string | null | undefined): FieldValidation {
  const value = normalizeDisplayName(raw);
  if (value.length < 1) return { value, error: 'Please enter a display name.' };
  if (charLength(value) > LIMITS.profileName) {
    return { value, error: `Your display name must be ${LIMITS.profileName} characters or fewer.` };
  }
  return { value };
}

export function normalizeSessionCode(raw: string | null | undefined): string {
  return (raw ?? '').toUpperCase().replace(/[\s-]+/g, '');
}

export function validateSessionCode(raw: string | null | undefined): FieldValidation {
  const value = normalizeSessionCode(raw);
  if (value.length < 1) return { value, error: 'Enter the 6-character session code.' };
  if (!SESSION_CODE_PATTERN.test(value)) {
    return { value, error: 'Session codes are 6 letters or numbers (for example, K7MPQ2).' };
  }
  return { value };
}

export function validateAnswer(raw: string | null | undefined): FieldValidation {
  const value = (raw ?? '').trim();
  if (charLength(value) < 1) {
    return { value, error: 'Please enter an answer before submitting.' };
  }
  if (charLength(value) > LIMITS.answer) {
    return {
      value,
      error: `Answers must be ${LIMITS.answer.toLocaleString('en-US')} characters or fewer.`,
    };
  }
  return { value };
}

/* -------------------------------------------------------------------------- */
/* Authentication forms                                                       */
/* -------------------------------------------------------------------------- */

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEmail(raw: string | null | undefined): FieldValidation {
  const value = (raw ?? '').trim();
  if (value.length < 1) return { value, error: 'Enter your email address.' };
  if (charLength(value) > LIMITS.email || !EMAIL_PATTERN.test(value)) {
    return { value, error: 'Enter a valid email address.' };
  }
  return { value };
}

export function validatePassword(raw: string | null | undefined): FieldValidation {
  const value = raw ?? '';
  if (value.length < 1) return { value, error: 'Enter a password.' };
  if (Array.from(value).length < LIMITS.passwordMin) {
    return { value, error: `Password must be at least ${LIMITS.passwordMin} characters.` };
  }
  if (Array.from(value).length > LIMITS.passwordMax) {
    return { value, error: `Password must be ${LIMITS.passwordMax} characters or fewer.` };
  }
  return { value };
}

export interface LoginValidation {
  valid: boolean;
  email: string;
  errors: { email?: string; password?: string };
}

export function validateLogin(input: { email: string; password: string }): LoginValidation {
  const email = validateEmail(input.email);
  const errors: LoginValidation['errors'] = {};
  if (email.error) errors.email = email.error;
  if (!input.password) errors.password = 'Enter your password.';
  return { valid: Object.keys(errors).length === 0, email: email.value, errors };
}

export interface RegistrationValidation {
  valid: boolean;
  values: { name: string; email: string; password: string };
  errors: { name?: string; email?: string; password?: string; confirmPassword?: string };
}

export function validateRegistration(input: {
  name: string;
  email: string;
  password: string;
  confirmPassword: string;
}): RegistrationValidation {
  const name = validateDisplayName(input.name);
  const email = validateEmail(input.email);
  const password = validatePassword(input.password);
  const errors: RegistrationValidation['errors'] = {};

  if (name.error) errors.name = name.error;
  if (email.error) errors.email = email.error;
  if (password.error) errors.password = password.error;
  if (!input.confirmPassword) {
    errors.confirmPassword = 'Confirm your password.';
  } else if (input.password !== input.confirmPassword) {
    errors.confirmPassword = 'Passwords do not match.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    values: { name: name.value, email: email.value, password: input.password },
    errors,
  };
}

export interface ResetPasswordValidation {
  valid: boolean;
  errors: { password?: string; confirmPassword?: string };
}

export function validateResetPassword(input: {
  password: string;
  confirmPassword: string;
}): ResetPasswordValidation {
  const password = validatePassword(input.password);
  const errors: ResetPasswordValidation['errors'] = {};
  if (password.error) errors.password = password.error;
  if (!input.confirmPassword) {
    errors.confirmPassword = 'Confirm your new password.';
  } else if (input.password !== input.confirmPassword) {
    errors.confirmPassword = 'Passwords do not match.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}
