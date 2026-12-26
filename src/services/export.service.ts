import { toIsoString, formatDurationMs } from '@/lib/utils';
import type { SessionHistoryItem, SessionInfo } from '@/types/session';

/** CSV columns required for results export, in display order. */
export const RESULTS_CSV_COLUMNS = [
  { key: 'session_id', header: 'Session ID' },
  { key: 'session_code', header: 'Session Code' },
  { key: 'session_title', header: 'Session Title' },
  { key: 'questionnaire_title', header: 'Questionnaire Title' },
  { key: 'question_number', header: 'Question Number' },
  { key: 'question_text', header: 'Question Text' },
  { key: 'accepted_answer', header: 'Accepted Answer' },
  { key: 'participant_name', header: 'Participant Name' },
  { key: 'participant_id', header: 'Participant ID' },
  { key: 'submitted_at', header: 'Submission Timestamp (ISO 8601)' },
] as const;

/**
 * Escapes a single CSV cell (RFC 4180) and neutralizes spreadsheet formula
 * injection by prefixing risky leading characters with an apostrophe.
 */
export function escapeCsvCell(value: string): string {
  let cell = value ?? '';
  if (/^[=+\-@\t\r]/.test(cell)) {
    cell = `'${cell}`;
  }
  if (/[",\r\n]/.test(cell)) {
    return `"${cell.replace(/"/g, '""')}"`;
  }
  return cell;
}

function csvRow(cells: string[]): string {
  return cells.map(escapeCsvCell).join(',');
}

/**
 * Builds the session results CSV: a header row plus one row per answered
 * question, oldest question first. Timestamps are normalized to ISO 8601 UTC.
 */
export function buildResultsCsv(input: {
  session: SessionInfo;
  history: SessionHistoryItem[];
}): string {
  const { session, history } = input;
  const rows = history
    .slice()
    .sort((a, b) => a.question_order - b.question_order)
    .map((item) =>
      csvRow([
        session.id,
        session.session_code,
        session.title,
        session.questionnaire_title,
        String(item.question_order),
        item.question_text,
        item.answer_text,
        item.participant_name,
        item.participant_id,
        toIsoString(item.submitted_at),
      ]),
    );

  const header = csvRow(RESULTS_CSV_COLUMNS.map((column) => column.header));
  return `${[header, ...rows].join('\r\n')}\r\n`;
}

export interface ResultsSummary {
  totalQuestions: number;
  answeredQuestions: number;
  unansweredQuestions: number;
  totalParticipants: number;
  completed: boolean;
  status: SessionInfo['status'];
  progressPercent: number;
  durationMs: number | null;
  durationLabel: string;
}

/**
 * Computes the on-screen results summary, including the session duration.
 * For in-progress sessions the duration is measured up to `server_time`.
 */
export function buildResultsSummary(input: {
  session: SessionInfo;
  history: SessionHistoryItem[];
  serverTime?: string | null;
}): ResultsSummary {
  const { session, history } = input;
  const totalQuestions = Math.max(0, session.total_questions);
  const answeredQuestions = Math.min(totalQuestions, history.length);
  const unansweredQuestions = Math.max(0, totalQuestions - answeredQuestions);
  const progressPercent =
    totalQuestions > 0 ? Math.round((answeredQuestions / totalQuestions) * 100) : 0;

  const completed = session.status === 'completed';
  const started = session.started_at ? Date.parse(session.started_at) : NaN;
  let ended: number | null = null;
  if (session.completed_at) {
    ended = Date.parse(session.completed_at);
  } else if (
    (session.status === 'active' || session.status === 'paused') &&
    input.serverTime
  ) {
    ended = Date.parse(input.serverTime);
  }
  const durationMs =
    Number.isFinite(started) && ended !== null && Number.isFinite(ended)
      ? Math.max(0, ended - started)
      : null;

  return {
    totalQuestions,
    answeredQuestions,
    unansweredQuestions,
    totalParticipants: session.participant_count,
    completed,
    status: session.status,
    progressPercent,
    durationMs,
    durationLabel: formatDurationMs(durationMs),
  };
}

export function buildResultsCsvFilename(sessionCode: string): string {
  const safeCode = sessionCode.replace(/[^A-Za-z0-9_-]/g, '').toUpperCase() || 'SESSION';
  return `session-${safeCode}-results.csv`;
}

/**
 * Triggers a browser download of the CSV (UTF-8 with BOM so Excel renders
 * special characters correctly).
 */
export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  // Give the browser a tick to start the download before revoking the URL.
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}
