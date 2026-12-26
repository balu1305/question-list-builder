import { describe, expect, it, vi } from 'vitest';
import { AppError, getErrorMessage, isNetworkError } from '@/lib/errors';
import {
  canAcceptAnswers,
  computeProgressPercent,
  describeCompletion,
  findAcceptedAnswer,
  getAnsweredCountFromOrder,
  getLatestAcceptedAnswer,
  isNewerOrEqualStateVersion,
  isTerminalStatus,
} from '@/lib/session-utils';
import {
  formatDate,
  formatDateTime,
  formatDuration,
  formatDurationMs,
  getInitials,
  getJoinUrl,
  getSessionChannelName,
  isUuid,
  pluralize,
  toIsoString,
  withTimeout,
} from '@/lib/utils';
import type { SessionStatus } from '@/types/session';
import { makeHistoryItem, SESSION_ID } from './test-utils';

describe('session-utils', () => {
  const history = [
    makeHistoryItem({ id: 'a', session_question_id: 'q1', question_order: 1, answer_text: 'First' }),
    makeHistoryItem({ id: 'b', session_question_id: 'q2', question_order: 2, answer_text: 'Second' }),
    makeHistoryItem({ id: 'c', session_question_id: 'q1-dupe', question_order: 1 }),
  ];

  it('finds the latest accepted answer by highest question order', () => {
    expect(getLatestAcceptedAnswer([])).toBeNull();
    expect(getLatestAcceptedAnswer(history)?.answer_text).toBe('Second');
    expect(getLatestAcceptedAnswer([history[0]!])?.id).toBe('a');
  });

  it('finds the accepted answer for a specific question id', () => {
    expect(findAcceptedAnswer(history, 'q2')?.id).toBe('b');
    expect(findAcceptedAnswer(history, 'missing')).toBeNull();
  });

  it('computes clamped progress percentages', () => {
    expect(computeProgressPercent(0, 5)).toBe(0);
    expect(computeProgressPercent(1, 3)).toBe(33);
    expect(computeProgressPercent(2, 3)).toBe(67);
    expect(computeProgressPercent(5, 5)).toBe(100);
    expect(computeProgressPercent(9, 5)).toBe(100);
    expect(computeProgressPercent(3, 0)).toBe(0);
    expect(computeProgressPercent(Number.NaN, 5)).toBe(0);
  });

  it('classifies statuses', () => {
    expect(canAcceptAnswers('active')).toBe(true);
    expect(canAcceptAnswers('paused')).toBe(false);
    expect(canAcceptAnswers('waiting')).toBe(false);
    expect(isTerminalStatus('completed')).toBe(true);
    expect(isTerminalStatus('cancelled')).toBe(true);
    expect(isTerminalStatus('active')).toBe(false);
  });

  it('describes completion honestly for each status', () => {
    expect(describeCompletion({ status: 'completed', answeredCount: 3, totalQuestions: 3 })).toBe(
      'Every question has been answered.',
    );
    expect(describeCompletion({ status: 'completed', answeredCount: 1, totalQuestions: 3 })).toBe(
      'The host ended this session before every question was answered.',
    );
    expect(describeCompletion({ status: 'cancelled', answeredCount: 0, totalQuestions: 3 })).toBe(
      'The host cancelled this session.',
    );
    expect(describeCompletion({ status: 'active', answeredCount: 0, totalQuestions: 3 })).toBe('');
  });

  it('guards state versions against older snapshots', () => {
    expect(isNewerOrEqualStateVersion(2, 1)).toBe(true);
    expect(isNewerOrEqualStateVersion(2, 2)).toBe(true);
    expect(isNewerOrEqualStateVersion(1, 2)).toBe(false);
  });

  it('derives answered count from current question order', () => {
    expect(getAnsweredCountFromOrder(5, 1)).toBe(0);
    expect(getAnsweredCountFromOrder(5, 3)).toBe(2);
    expect(getAnsweredCountFromOrder(5, 6)).toBe(5);
    expect(getAnsweredCountFromOrder(0, 1)).toBe(0);
  });
});

describe('utils', () => {
  it('formats durations', () => {
    expect(formatDurationMs(null)).toBe('—');
    expect(formatDurationMs(undefined)).toBe('—');
    expect(formatDurationMs(999)).toBe('0s');
    expect(formatDurationMs(45_000)).toBe('45s');
    expect(formatDurationMs(60_000)).toBe('1m');
    expect(formatDurationMs(125_000)).toBe('2m 5s');
    expect(formatDurationMs(3_600_000)).toBe('1h');
    expect(formatDurationMs(3_780_000)).toBe('1h 3m');
    expect(formatDuration('2026-12-26T10:00:00.000Z', '2026-12-26T10:00:30.000Z')).toBe('30s');
    expect(formatDuration(null)).toBe('—');
    expect(formatDuration('not-a-date')).toBe('—');
    expect(formatDuration('2026-12-26T10:00:00.000Z', null, Date.parse('2026-12-26T10:01:00.000Z'))).toBe('1m');
  });

  it('formats dates, times and ISO strings with safe fallbacks', () => {
    expect(formatDate(null)).toBe('—');
    expect(formatDateTime('invalid')).toBe('—');
    expect(formatDate('2026-12-26T12:00:00.000Z')).toContain('2026');
    expect(formatDateTime('2026-12-26T12:00:00.000Z')).toContain('2026');
    expect(toIsoString('2026-12-26T17:30:00+05:30')).toBe('2026-12-26T12:00:00.000Z');
    expect(toIsoString('nope')).toBe('');
  });

  it('derives avatar initials', () => {
    expect(getInitials('Ada Lovelace')).toBe('AL');
    expect(getInitials('Ada')).toBe('AD');
    expect(getInitials('  Grace   Brewster   Hopper ')).toBe('GH');
    expect(getInitials('')).toBe('?');
    expect(getInitials(null)).toBe('?');
  });

  it('builds join URLs and channel names', () => {
    expect(getJoinUrl('k7mpq2', 'https://pulse.example.com/')).toBe(
      'https://pulse.example.com/join/K7MPQ2',
    );
    expect(getSessionChannelName(SESSION_ID)).toBe(`session:${SESSION_ID}`);
  });

  it('validates UUIDs', () => {
    expect(isUuid(SESSION_ID)).toBe(true);
    expect(isUuid('not-a-uuid')).toBe(false);
    expect(isUuid(null)).toBe(false);
    expect(isUuid(undefined)).toBe(false);
  });

  it('pluralizes', () => {
    expect(pluralize(1, 'question')).toBe('question');
    expect(pluralize(0, 'question')).toBe('questions');
    expect(pluralize(2, 'person', 'people')).toBe('people');
    expect(pluralize(1, 'person', 'people')).toBe('person');
  });

  it('races promises against timeouts without double settling', async () => {
    vi.useFakeTimers();
    try {
      const createError = () => new AppError('timeout', 'Timed out');
      const pending = withTimeout(new Promise<string>(() => undefined), 1000, createError);
      const expectation = expect(pending).rejects.toThrow('Timed out');
      await vi.advanceTimersByTimeAsync(1000);
      await expectation;

      await expect(
        withTimeout(Promise.resolve('ok'), 1000, createError),
      ).resolves.toBe('ok');

      const rejection = withTimeout(Promise.reject(new Error('boom')), 1000, createError);
      await expect(rejection).rejects.toThrow('boom');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('error helpers', () => {
  it('maps AppErrors and network failures to friendly messages', () => {
    expect(getErrorMessage(new AppError('forbidden', 'No access'), 'fallback')).toBe('No access');
    expect(getErrorMessage(new TypeError('Failed to fetch'), 'fallback')).toMatch(/reach the server/i);
    expect(getErrorMessage('permission denied for table sessions', 'fallback')).toBe('fallback');
    expect(getErrorMessage(new Error('select * from secret'), 'fallback')).toBe('fallback');
    expect(getErrorMessage('Short friendly message', 'fallback')).toBe('Short friendly message');
    expect(getErrorMessage(null, 'fallback')).toBe('fallback');
  });

  it('detects network errors', () => {
    expect(isNetworkError(new AppError('network_error', 'x'))).toBe(true);
    expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isNetworkError({ message: 'timeout exceeded' })).toBe(true);
    expect(isNetworkError(new AppError('forbidden', 'no'))).toBe(false);
    expect(isNetworkError(null)).toBe(false);
  });
});

describe('status type coverage', () => {
  it('treats only active as accepting and terminal statuses as finished', () => {
    const statuses: SessionStatus[] = ['waiting', 'active', 'paused', 'completed', 'cancelled'];
    expect(statuses.filter(canAcceptAnswers)).toEqual(['active']);
    expect(statuses.filter(isTerminalStatus)).toEqual(['completed', 'cancelled']);
  });
});
