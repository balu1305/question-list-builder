import { describe, expect, it } from 'vitest';
import { LIMITS } from '@/lib/constants';
import {
  charLength,
  normalizeDisplayName,
  normalizeSessionCode,
  validateAnswer,
  validateDescription,
  validateDisplayName,
  validateEmail,
  validateHelperText,
  validateLogin,
  validatePassword,
  validateProfileName,
  validateQuestionText,
  validateQuestionnaireInput,
  validateRegistration,
  validateResetPassword,
  validateSessionCode,
  validateTitle,
} from '@/lib/validators';

const goodQuestions = [
  { key: 'a', question_text: '  What went well?  ', helper_text: '  Keep it short. ' },
  { key: 'b', question_text: 'What can improve?', helper_text: '   ' },
];

describe('questionnaire validation', () => {
  it('trims and normalizes a valid questionnaire', () => {
    const result = validateQuestionnaireInput({
      title: '  Team retro  ',
      description: '  A quick round  ',
      questions: goodQuestions,
    });

    expect(result.valid).toBe(true);
    expect(result.normalized).toEqual({
      title: 'Team retro',
      description: 'A quick round',
      questions: [
        { question_text: 'What went well?', helper_text: 'Keep it short.' },
        { question_text: 'What can improve?', helper_text: null },
      ],
    });
    expect(result.errors.questionErrors).toEqual({});
  });

  it('converts empty optional fields to null', () => {
    const result = validateQuestionnaireInput({
      title: 'Quick pulse',
      description: '   ',
      questions: [{ key: 'a', question_text: 'Question?', helper_text: '' }],
    });
    expect(result.valid).toBe(true);
    expect(result.normalized.description).toBeNull();
    expect(result.normalized.questions[0]!.helper_text).toBeNull();
  });

  it('requires a title', () => {
    const result = validateQuestionnaireInput({
      title: '   ',
      questions: goodQuestions,
    });
    expect(result.valid).toBe(false);
    expect(result.errors.title).toBe('A title is required.');
  });

  it('enforces the title length limit', () => {
    expect(validateTitle('a'.repeat(LIMITS.title)).error).toBeUndefined();
    expect(validateTitle('a'.repeat(LIMITS.title + 1)).error).toContain('150');
  });

  it('enforces the description length limit', () => {
    expect(validateDescription('a'.repeat(LIMITS.description)).error).toBeUndefined();
    expect(validateDescription('a'.repeat(LIMITS.description + 1)).error).toContain('1,000');
  });

  it('requires at least one question', () => {
    const result = validateQuestionnaireInput({ title: 'Empty', questions: [] });
    expect(result.valid).toBe(false);
    expect(result.errors.questions).toBe('Add at least one question before saving.');
  });

  it('rejects more than the maximum number of questions', () => {
    const questions = Array.from({ length: LIMITS.maxQuestions + 1 }, (_, index) => ({
      key: `q-${index}`,
      question_text: `Question ${index + 1}`,
    }));
    const result = validateQuestionnaireInput({ title: 'Too many', questions });
    expect(result.valid).toBe(false);
    expect(result.errors.questions).toContain(String(LIMITS.maxQuestions));
  });

  it('reports errors keyed by each question key', () => {
    const result = validateQuestionnaireInput({
      title: 'Draft',
      questions: [
        { key: 'q1', question_text: '   ' },
        { key: 'q2', question_text: 'Valid?', helper_text: 'h'.repeat(LIMITS.helperText + 1) },
      ],
    });
    expect(result.valid).toBe(false);
    expect(result.errors.questionErrors.q1?.text).toBe('Question text is required.');
    expect(result.errors.questionErrors.q2?.helper).toContain('300');
  });

  it('validates question and helper text limits', () => {
    expect(validateQuestionText('x'.repeat(LIMITS.questionText)).error).toBeUndefined();
    expect(validateQuestionText('x'.repeat(LIMITS.questionText + 1)).error).toContain('500');
    expect(validateHelperText('x'.repeat(LIMITS.helperText)).error).toBeUndefined();
    expect(validateHelperText('x'.repeat(LIMITS.helperText + 1)).error).toContain('300');
  });

  it('counts code points like PostgreSQL char_length', () => {
    const emoji = '😀';
    expect(emoji.length).toBe(2);
    expect(charLength(emoji)).toBe(1);
    expect(charLength('a😀b')).toBe(3);
  });
});

describe('display names and session codes', () => {
  it('normalizes display names like the server', () => {
    expect(normalizeDisplayName('  Maya\u0000   Patel\n ')).toBe('Maya Patel');
  });

  it('validates display names for join and profile', () => {
    expect(validateDisplayName('')).toEqual({
      value: '',
      error: 'Please enter your name.',
    });
    expect(validateDisplayName('  Maya  ')).toEqual({ value: 'Maya', error: undefined });
    expect(validateDisplayName('a'.repeat(41)).error).toContain('40');
    expect(validateDisplayName('a'.repeat(40)).error).toBeUndefined();
    expect(validateProfileName('a'.repeat(80)).error).toBeUndefined();
    expect(validateProfileName('a'.repeat(81)).error).toContain('80');
    expect(validateProfileName('   ').error).toBe('Please enter a display name.');
  });

  it('normalizes session codes from user input', () => {
    expect(normalizeSessionCode(' k7m-pq2 ')).toBe('K7MPQ2');
    expect(validateSessionCode('k7mpq2')).toEqual({ value: 'K7MPQ2', error: undefined });
    expect(validateSessionCode('K7M PQ2').value).toBe('K7MPQ2');
  });

  it('rejects empty or malformed session codes', () => {
    expect(validateSessionCode('').error).toContain('6-character');
    expect(validateSessionCode('ABC').error).toContain('6 letters');
    expect(validateSessionCode('ABCDEFG').error).toContain('6 letters');
    // The validator accepts the broader alphabet; the RPC returns session_not_found for 0/O/1/I.
    expect(validateSessionCode('ABCDE0').error).toBeUndefined();
  });
});

describe('answer validation', () => {
  it('requires non-empty answers and trims whitespace', () => {
    expect(validateAnswer('   ').error).toBe('Please enter an answer before submitting.');
    expect(validateAnswer('  Hello  ')).toEqual({ value: 'Hello', error: undefined });
  });

  it('enforces the answer length limit using characters', () => {
    expect(validateAnswer('a'.repeat(LIMITS.answer)).error).toBeUndefined();
    expect(validateAnswer('a'.repeat(LIMITS.answer + 1)).error).toContain('5,000');
    expect(validateAnswer('😀'.repeat(LIMITS.answer)).error).toBeUndefined();
  });
});

describe('auth validation', () => {
  it('validates emails', () => {
    expect(validateEmail(' host@example.com ').value).toBe('host@example.com');
    expect(validateEmail('').error).toBe('Enter your email address.');
    expect(validateEmail('not-an-email').error).toBe('Enter a valid email address.');
  });

  it('validates password length (8..72)', () => {
    expect(validatePassword('short').error).toContain('at least 8');
    expect(validatePassword('a'.repeat(8)).error).toBeUndefined();
    expect(validatePassword('a'.repeat(72)).error).toBeUndefined();
    expect(validatePassword('a'.repeat(73)).error).toContain('72');
    expect(validatePassword('').error).toBe('Enter a password.');
  });

  it('validates login input', () => {
    expect(validateLogin({ email: 'host@example.com', password: 'x' }).valid).toBe(true);
    const invalid = validateLogin({ email: 'bad', password: '' });
    expect(invalid.valid).toBe(false);
    expect(invalid.errors.email).toBeDefined();
    expect(invalid.errors.password).toBe('Enter your password.');
  });

  it('validates registration including password confirmation', () => {
    const ok = validateRegistration({
      name: '  Maya Patel ',
      email: 'maya@example.com',
      password: 'password123',
      confirmPassword: 'password123',
    });
    expect(ok.valid).toBe(true);
    expect(ok.values.name).toBe('Maya Patel');

    const mismatch = validateRegistration({
      name: 'Maya',
      email: 'maya@example.com',
      password: 'password123',
      confirmPassword: 'password124',
    });
    expect(mismatch.valid).toBe(false);
    expect(mismatch.errors.confirmPassword).toBe('Passwords do not match.');

    const missing = validateRegistration({
      name: '',
      email: 'maya@example.com',
      password: 'password123',
      confirmPassword: '',
    });
    expect(missing.errors.name).toBe('Please enter your name.');
    expect(missing.errors.confirmPassword).toBe('Confirm your password.');
  });

  it('validates password reset input', () => {
    expect(
      validateResetPassword({ password: 'newpassword', confirmPassword: 'newpassword' }).valid,
    ).toBe(true);
    expect(validateResetPassword({ password: 'short', confirmPassword: 'short' }).errors.password).toContain('at least 8');
    expect(
      validateResetPassword({ password: 'newpassword', confirmPassword: 'otherpassword' }).errors
        .confirmPassword,
    ).toBe('Passwords do not match.');
  });
});
