import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/common/ToastProvider';
import { useAuth } from '@/hooks/useAuth';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useRealtimeSession } from '@/hooks/useRealtimeSession';
import { useSession } from '@/hooks/useSession';
import { AppError } from '@/lib/errors';
import { SessionResultsPage } from '@/pages/SessionResultsPage';
import { downloadCsv } from '@/services/export.service';
import type * as ExportService from '@/services/export.service';
import type { SessionState } from '@/types/session';
import {
  OTHER_PARTICIPANT_ID,
  PROFILE,
  SESSION_CODE,
  SESSION_ID,
  makeAuth,
  makeHistoryItem,
  makeSessionState,
} from './test-utils';

vi.mock('@/hooks/useAuth', () => ({ useAuth: vi.fn() }));
vi.mock('@/hooks/useSession', () => ({ useSession: vi.fn() }));
vi.mock('@/hooks/useRealtimeSession', () => ({ useRealtimeSession: vi.fn() }));
vi.mock('@/hooks/useOnlineStatus', () => ({ useOnlineStatus: vi.fn() }));
vi.mock('@/services/export.service', async (importOriginal) => {
  const actual = await importOriginal<typeof ExportService>();
  return { ...actual, downloadCsv: vi.fn() };
});

const mockedUseAuth = vi.mocked(useAuth);
const mockedUseSession = vi.mocked(useSession);
const mockedUseRealtime = vi.mocked(useRealtimeSession);
const mockedOnline = vi.mocked(useOnlineStatus);
const mockedDownload = vi.mocked(downloadCsv);

let refreshMock: ReturnType<typeof vi.fn>;

function resultsState(overrides: Parameters<typeof makeSessionState>[0] = {}): SessionState {
  return makeSessionState({
    ...overrides,
    session: {
      is_host: true,
      status: 'completed',
      total_questions: 3,
      current_question_order: 4,
      participant_count: 4,
      started_at: '2026-12-26T11:55:00.000Z',
      completed_at: '2026-12-26T12:00:30.000Z',
      ...(overrides.session ?? {}),
    },
    current_question: overrides.current_question ?? null,
  });
}

function setSession(
  state: SessionState | null = resultsState(),
  overrides: { loading?: boolean; refreshing?: boolean; error?: AppError | null } = {},
) {
  mockedUseSession.mockReturnValue({
    state,
    loading: overrides.loading ?? false,
    refreshing: overrides.refreshing ?? false,
    error: overrides.error ?? null,
    refresh: refreshMock as never,
  });
}

function renderResults(initialEntry = `/sessions/${SESSION_ID}/results`) {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/sessions/:id/results" element={<SessionResultsPage />} />
          <Route path="/dashboard" element={<div>Dashboard probe</div>} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  refreshMock = vi.fn().mockResolvedValue(null);
  mockedUseAuth.mockReturnValue(makeAuth({ profile: PROFILE }));
  mockedOnline.mockReturnValue(true);
  mockedUseRealtime.mockReturnValue({
    connectionStatus: 'connected',
    onlineParticipantIds: new Set(),
    onlineParticipantCount: 0,
    presenceSynced: true,
  });
  mockedDownload.mockReturnValue(undefined);
  setSession();
});

describe('SessionResultsPage summary and answers', () => {
  it('renders summary cards, metadata, and accepted answers with participant ids', () => {
    setSession(
      resultsState({
        history: [
          makeHistoryItem({
            question_order: 1,
            question_text: 'What went well?',
            answer_text: 'We shipped, finally',
            participant_id: OTHER_PARTICIPANT_ID,
            participant_name: 'Maya Patel',
            submitted_at: '2026-12-26T11:58:00.000Z',
          }),
        ],
      }),
    );
    renderResults();

    expect(screen.getByRole('heading', { name: 'Session results' })).toBeInTheDocument();
    expect(screen.getByText('Team retro — quick round')).toBeInTheDocument();
    expect(screen.getAllByText(SESSION_CODE).length).toBeGreaterThan(0);

    const totalCard = screen.getByText('Total questions').closest<HTMLElement>('div.rounded-2xl')!;
    expect(within(totalCard).getByText('3')).toBeInTheDocument();
    const answeredCard = screen.getByText('Answered').closest<HTMLElement>('div.rounded-2xl')!;
    expect(within(answeredCard).getByText('1')).toBeInTheDocument();
    expect(within(answeredCard).getByText('33% complete')).toBeInTheDocument();
    const unansweredCard = screen.getByText('Unanswered').closest<HTMLElement>('div.rounded-2xl')!;
    expect(within(unansweredCard).getByText('2')).toBeInTheDocument();
    const participantsCard = screen.getByText('Participants').closest<HTMLElement>('div.rounded-2xl')!;
    expect(within(participantsCard).getByText('4')).toBeInTheDocument();
    const statusCard = screen.getByText('Status').closest<HTMLElement>('div.rounded-2xl')!;
    expect(within(statusCard).getByText('Completed')).toBeInTheDocument();
    const durationCard = screen.getByText('Duration').closest<HTMLElement>('div.rounded-2xl')!;
    expect(within(durationCard).getByText('5m 30s')).toBeInTheDocument();

    // Session details metadata
    expect(screen.getByText('Session ID')).toBeInTheDocument();
    expect(screen.getByText(SESSION_ID)).toBeInTheDocument();
    expect(screen.getByText('Team retro')).toBeInTheDocument();
    expect(screen.getByText('1 of 3 questions answered')).toBeInTheDocument();

    // Accepted answer content + participant id
    expect(screen.getByText('We shipped, finally')).toBeInTheDocument();
    expect(screen.getByText('Maya Patel')).toBeInTheDocument();
    expect(screen.getByText(`ID: ${OTHER_PARTICIPANT_ID}`)).toBeInTheDocument();
  });

  it('shows an empty answers message and zero counts before any answer exists', () => {
    setSession(
      resultsState({
        session: {
          status: 'active',
          total_questions: 3,
          completed_at: null,
          participant_count: 2,
          current_question_order: 1,
        },
        current_question: {
          id: '44444444-4444-4444-8444-444444444444',
          display_order: 1,
          question_number: 1,
          question_text: 'What went well?',
          helper_text: null,
          total_questions: 3,
        },
        history: [],
      }),
    );
    renderResults();

    expect(
      screen.getByText(
        'No accepted answers yet. Answers will appear here as soon as someone submits the first one.',
      ),
    ).toBeInTheDocument();
    const answeredCard = screen.getByText('Answered').closest<HTMLElement>('div.rounded-2xl')!;
    expect(within(answeredCard).getByText('0')).toBeInTheDocument();
    expect(within(answeredCard).getByText('0% complete')).toBeInTheDocument();
    expect(screen.getByText('Still in progress')).toBeInTheDocument();
    expect(
      screen.getByText('Updates live while the session is running.'),
    ).toBeInTheDocument();
  });

  it('labels a cancelled session honestly', () => {
    setSession(
      resultsState({
        session: { status: 'cancelled', completed_at: null, total_questions: 3 },
        history: [],
      }),
    );
    renderResults();
    const statusCard = screen.getByText('Status').closest<HTMLElement>('div.rounded-2xl')!;
    expect(within(statusCard).getByText('Cancelled')).toBeInTheDocument();
    expect(screen.getByText('0 of 3 questions answered')).toBeInTheDocument();
  });
});

describe('SessionResultsPage CSV export', () => {
  it('downloads the results CSV with canonical filename and contents', async () => {
    const user = userEvent.setup();
    setSession(
      resultsState({
        history: [
          makeHistoryItem({
            question_order: 1,
            question_text: 'What went well?',
            answer_text: 'We shipped, finally',
            participant_name: 'Maya Patel',
            participant_id: OTHER_PARTICIPANT_ID,
            submitted_at: '2026-12-26T11:58:00.000Z',
          }),
        ],
      }),
    );
    renderResults();

    await user.click(screen.getByRole('button', { name: /export csv/i }));

    await waitFor(() => expect(mockedDownload).toHaveBeenCalledTimes(1));
    const [filename, csv] = mockedDownload.mock.calls[0]!;
    expect(filename).toBe(`session-${SESSION_CODE}-results.csv`);
    expect(csv.split('\r\n')[0]).toBe(
      'Session ID,Session Code,Session Title,Questionnaire Title,Question Number,Question Text,Accepted Answer,Participant Name,Participant ID,Submission Timestamp (ISO 8601)',
    );
    expect(csv).toContain('"We shipped, finally"');
    expect(csv).toContain(OTHER_PARTICIPANT_ID);
    expect(csv).toContain('2026-12-26T11:58:00.000Z');
    expect(await screen.findByText('Results CSV downloaded.')).toBeInTheDocument();
  });

  it('shows an error alert and toast when the download throws', async () => {
    const user = userEvent.setup();
    mockedDownload.mockImplementation(() => {
      throw new Error('Download blocked');
    });
    renderResults();

    await user.click(screen.getByRole('button', { name: /export csv/i }));
    const alerts = await screen.findAllByText("We couldn't export the results. Please try again.");
    expect(alerts.length).toBeGreaterThan(0);
  });
});

describe('SessionResultsPage error and access states', () => {
  it('shows not-found for invalid session ids', () => {
    renderResults('/sessions/not-a-uuid/results');
    expect(screen.getByRole('heading', { name: 'Session not found' })).toBeInTheDocument();
    expect(mockedUseSession).toHaveBeenCalledWith(null);
  });

  it('shows a loading state while results load', () => {
    setSession(null, { loading: true });
    renderResults();
    expect(screen.getByText('Loading results…')).toBeInTheDocument();
  });

  it('shows session_not_found errors', () => {
    setSession(null, { error: new AppError('session_not_found', 'Gone') });
    renderResults();
    expect(screen.getByRole('heading', { name: 'Session not found' })).toBeInTheDocument();
  });

  it('shows access denied for forbidden errors', () => {
    setSession(null, { error: new AppError('forbidden', 'Nope') });
    renderResults();
    expect(
      screen.getByRole('heading', { name: "You don't have access to these results" }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /sign in with another account/i })).toHaveAttribute(
      'href',
      '/auth/login',
    );
  });

  it('shows access denied when the session belongs to a different host', () => {
    setSession(resultsState({ session: { is_host: false } }));
    renderResults();
    expect(
      screen.getByRole('heading', { name: "You don't have access to these results" }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /join as a participant instead/i })).toHaveAttribute(
      'href',
      '/join',
    );
  });

  it('shows an offline card with retry for network errors', async () => {
    const user = userEvent.setup();
    setSession(null, { error: new AppError('network_error', 'Offline') });
    renderResults();
    expect(screen.getByRole('heading', { name: "You're offline" })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /try again/i }));
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });

  it('shows a generic error card for other load failures', () => {
    setSession(null, { error: new AppError('request_failed', 'Temporary hiccup') });
    renderResults();
    expect(
      screen.getByRole('heading', { name: "We couldn't load these results" }),
    ).toBeInTheDocument();
    expect(screen.getByText('Temporary hiccup')).toBeInTheDocument();
  });
});
