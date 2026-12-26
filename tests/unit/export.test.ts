import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  RESULTS_CSV_COLUMNS,
  buildResultsCsv,
  buildResultsCsvFilename,
  buildResultsSummary,
  downloadCsv,
  escapeCsvCell,
} from '@/services/export.service';
import { makeHistoryItem, makeSessionInfo } from './test-utils';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('CSV escaping', () => {
  it('leaves plain values untouched', () => {
    expect(escapeCsvCell('Hello world')).toBe('Hello world');
    expect(escapeCsvCell('')).toBe('');
  });

  it('quotes cells containing commas, quotes, or newlines', () => {
    expect(escapeCsvCell('Hello, world')).toBe('"Hello, world"');
    expect(escapeCsvCell('She said "hi"')).toBe('"She said ""hi"""');
    expect(escapeCsvCell('line 1\nline 2')).toBe('"line 1\nline 2"');
    expect(escapeCsvCell('line 1\r\nline 2')).toBe('"line 1\r\nline 2"');
  });

  it('neutralizes spreadsheet formula injection', () => {
    expect(escapeCsvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(escapeCsvCell('+1+1')).toBe("'+1+1");
    expect(escapeCsvCell('-2')).toBe("'-2");
    expect(escapeCsvCell('@cmd')).toBe("'@cmd");
    expect(escapeCsvCell('=danger, with comma')).toBe('"\'=danger, with comma"');
  });
});

describe('buildResultsCsv', () => {
  it('uses the required columns in the exact order', () => {
    expect(RESULTS_CSV_COLUMNS.map((column) => column.header)).toEqual([
      'Session ID',
      'Session Code',
      'Session Title',
      'Questionnaire Title',
      'Question Number',
      'Question Text',
      'Accepted Answer',
      'Participant Name',
      'Participant ID',
      'Submission Timestamp (ISO 8601)',
    ]);
  });

  it('emits a header and one row per accepted answer sorted by question order', () => {
    const session = makeSessionInfo({
      id: '11111111-1111-4111-8111-111111111111',
      session_code: 'K7MPQ2',
      title: 'Retro, round 1',
      questionnaire_title: 'Team "retro"',
      status: 'completed',
    });
    const history = [
      makeHistoryItem({
        id: 'h2',
        session_question_id: 'sq2',
        question_order: 2,
        question_text: 'What can improve?',
        answer_text: 'Fewer meetings',
        participant_id: 'p2',
        participant_name: 'Maya Patel',
        submitted_at: '2026-12-26T10:05:00.000Z',
      }),
      makeHistoryItem({
        id: 'h1',
        session_question_id: 'sq1',
        question_order: 1,
        question_text: 'What went well?',
        answer_text: 'We shipped, finally',
        participant_id: 'p1',
        participant_name: 'Sam Rivera',
        submitted_at: '2026-12-26T10:00:00.000Z',
      }),
    ];

    const csv = buildResultsCsv({ session, history });
    const lines = csv.split('\r\n');

    // Header + 2 rows + trailing empty segment from the final CRLF.
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe(RESULTS_CSV_COLUMNS.map((column) => escapeCsvCell(column.header)).join(','));
    expect(lines[1]).toBe(
      [
        session.id,
        'K7MPQ2',
        '"Retro, round 1"',
        '"Team ""retro"""',
        '1',
        'What went well?',
        '"We shipped, finally"',
        'Sam Rivera',
        'p1',
        '2026-12-26T10:00:00.000Z',
      ].join(','),
    );
    expect(lines[2]).toContain('2026-12-26T10:05:00.000Z');
    expect(csv.endsWith('\r\n')).toBe(true);
  });

  it('exports only the header row when no answers were accepted', () => {
    const csv = buildResultsCsv({
      session: makeSessionInfo({ status: 'cancelled' }),
      history: [],
    });
    expect(csv.trimEnd().split('\r\n')).toHaveLength(1);
  });

  it('normalizes timestamps to ISO 8601 UTC', () => {
    const csv = buildResultsCsv({
      session: makeSessionInfo(),
      history: [
        makeHistoryItem({ submitted_at: '2026-12-26T17:30:00+05:30', answer_text: 'Answer' }),
      ],
    });
    const row = csv.split('\r\n')[1]!;
    expect(row).toContain('2026-12-26T12:00:00.000Z');
  });
});

describe('buildResultsSummary', () => {
  it('summarizes a completed session with duration', () => {
    const summary = buildResultsSummary({
      session: makeSessionInfo({
        status: 'completed',
        total_questions: 4,
        participant_count: 7,
        started_at: '2026-12-26T11:00:00.000Z',
        completed_at: '2026-12-26T11:01:05.000Z',
      }),
      history: [makeHistoryItem(), makeHistoryItem({ id: 'h2' }), makeHistoryItem({ id: 'h3' })],
    });

    expect(summary).toMatchObject({
      totalQuestions: 4,
      answeredQuestions: 3,
      unansweredQuestions: 1,
      totalParticipants: 7,
      completed: true,
      status: 'completed',
      progressPercent: 75,
      durationMs: 65_000,
      durationLabel: '1m 5s',
    });
  });

  it('measures in-progress duration up to server time', () => {
    const summary = buildResultsSummary({
      session: makeSessionInfo({
        status: 'active',
        total_questions: 3,
        started_at: '2026-12-26T11:58:00.000Z',
        completed_at: null,
      }),
      history: [],
      serverTime: '2026-12-26T12:00:00.000Z',
    });
    expect(summary.durationMs).toBe(120_000);
    expect(summary.durationLabel).toBe('2m');
    expect(summary.completed).toBe(false);
    expect(summary.answeredQuestions).toBe(0);
  });

  it('has no duration when the session has not started', () => {
    const summary = buildResultsSummary({
      session: makeSessionInfo({ status: 'waiting', started_at: null, total_questions: 0 }),
      history: [],
    });
    expect(summary.durationMs).toBeNull();
    expect(summary.durationLabel).toBe('—');
    expect(summary.progressPercent).toBe(0);
  });

  it('caps answered questions at total questions', () => {
    const summary = buildResultsSummary({
      session: makeSessionInfo({ total_questions: 1 }),
      history: [makeHistoryItem(), makeHistoryItem({ id: 'h2' })],
    });
    expect(summary.answeredQuestions).toBe(1);
    expect(summary.unansweredQuestions).toBe(0);
  });
});

describe('CSV filename and download', () => {
  it('builds a safe filename from the session code', () => {
    expect(buildResultsCsvFilename('k7mpq2')).toBe('session-K7MPQ2-results.csv');
    expect(buildResultsCsvFilename('ab/cd ef')).toBe('session-ABCDEF-results.csv');
    expect(buildResultsCsvFilename('***')).toBe('session-SESSION-results.csv');
  });

  it('creates a UTF-8 BOM blob download and revokes it afterwards', () => {
    vi.useFakeTimers();
    const createObjectURL = vi.fn().mockReturnValue('blob:mock-url');
    const revokeObjectURL = vi.fn();
    class MockUrl extends URL {
      static createObjectURL = createObjectURL;
      static revokeObjectURL = revokeObjectURL;
    }
    vi.stubGlobal('URL', MockUrl);
    const click = vi
      .spyOn(window.HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    downloadCsv('session-K7MPQ2-results.csv', 'a,b\r\n1,2\r\n');

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const blob = createObjectURL.mock.calls[0]![0] as Blob;
    expect(blob.type).toBe('text/csv;charset=utf-8;');
    expect(click).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1000);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');

    expect(document.querySelectorAll('a[download]')).toHaveLength(0);
  });
});
