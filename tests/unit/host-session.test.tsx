import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/common/ToastProvider';
import { useAuth } from '@/hooks/useAuth';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useRealtimeSession } from '@/hooks/useRealtimeSession';
import { useSession } from '@/hooks/useSession';
import { AppError } from '@/lib/errors';
import { HostSessionPage } from '@/pages/HostSessionPage';
import { downloadCsv } from '@/services/export.service';
import type * as ExportService from '@/services/export.service';
import { endSession, pauseSession, resumeSession, startSession } from '@/services/session.service';
import type { SessionState } from '@/types/session';
import {
  PARTICIPANT_ID,
  PROFILE,
  SESSION_CODE,
  SESSION_ID,
  makeAuth,
  makeHistoryItem,
  makeParticipant,
  makeSessionState,
} from './test-utils';

vi.mock('@/hooks/useAuth', () => ({ useAuth: vi.fn() }));
vi.mock('@/hooks/useSession', () => ({ useSession: vi.fn() }));
vi.mock('@/hooks/useRealtimeSession', () => ({ useRealtimeSession: vi.fn() }));
vi.mock('@/hooks/useOnlineStatus', () => ({ useOnlineStatus: vi.fn() }));
vi.mock('@/services/session.service', () => ({
  startSession: vi.fn(),
  pauseSession: vi.fn(),
  resumeSession: vi.fn(),
  endSession: vi.fn(),
}));
vi.mock('@/services/export.service', async (importOriginal) => {
  const actual = await importOriginal<typeof ExportService>();
  return { ...actual, downloadCsv: vi.fn() };
});

const mockedUseAuth = vi.mocked(useAuth);
const mockedUseSession = vi.mocked(useSession);
const mockedUseRealtime = vi.mocked(useRealtimeSession);
const mockedOnline = vi.mocked(useOnlineStatus);
const mockedStart = vi.mocked(startSession);
const mockedPause = vi.mocked(pauseSession);
const mockedResume = vi.mocked(resumeSession);
const mockedEnd = vi.mocked(endSession);
const mockedDownload = vi.mocked(downloadCsv);

let refreshMock: ReturnType<typeof vi.fn>;

function hostState(overrides: Parameters<typeof makeSessionState>[0] = {}): SessionState {
  return makeSessionState({
    ...overrides,
    session: {
      is_host: true,
      status: 'active',
      current_question_order: 1,
      total_questions: 3,
      participant_count: 1,
      ...(overrides.session ?? {}),
    },
    participants:
      overrides.participants === undefined ? [makeParticipant()] : overrides.participants,
  });
}

function setSession(overrides: {
  state?: SessionState | null;
  loading?: boolean;
  error?: AppError | null;
  refreshing?: boolean;
} = {}) {
  mockedUseSession.mockReturnValue({
    state: overrides.state === undefined ? hostState() : overrides.state,
    loading: overrides.loading ?? false,
    refreshing: overrides.refreshing ?? false,
    error: overrides.error ?? null,
    refresh: refreshMock as never,
  });
}

function renderHost(initialEntry = `/sessions/${SESSION_ID}/host`) {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/sessions/:id/host" element={<HostSessionPage />} />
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
    onlineParticipantIds: new Set([PARTICIPANT_ID]),
    onlineParticipantCount: 1,
    presenceSynced: true,
  });
  setSession();
});

describe('HostSessionPage lobby', () => {
  it('shows the waiting lobby with code, participants, and start/cancel controls', () => {
    setSession({
      state: hostState({ session: { status: 'waiting', current_question_order: 1 } }),
    });
    renderHost();

    expect(screen.getByRole('heading', { name: 'Team retro — quick round' })).toBeInTheDocument();
    expect(screen.getAllByText(SESSION_CODE).length).toBeGreaterThan(0);
    expect(screen.getByText('In the lobby')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Participants in the lobby' })).toBeInTheDocument();
    expect(screen.getByText('Sam Rivera')).toBeInTheDocument();
    expect(screen.getByText('Start questionnaire')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /cancel session/i })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /results/i })).not.toBeInTheDocument();
  });

  it('starts the session and refreshes state', async () => {
    const user = userEvent.setup();
    setSession({
      state: hostState({ session: { status: 'waiting', current_question_order: 1 } }),
    });
    mockedStart.mockResolvedValue({ ok: true, status: 'active', state_version: 4 });
    renderHost();

    await user.click(screen.getByRole('button', { name: /start questionnaire/i }));
    await waitFor(() => expect(mockedStart).toHaveBeenCalledWith(SESSION_ID));
    expect(
      await screen.findByText('Session started — everyone can see Question 1 now.'),
    ).toBeInTheDocument();
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });

  it('confirms cancellation and calls endSession with asCancelled=true', async () => {
    const user = userEvent.setup();
    setSession({
      state: hostState({ session: { status: 'waiting', current_question_order: 1 } }),
    });
    mockedEnd.mockResolvedValue({ ok: true, status: 'cancelled', state_version: 4 });
    renderHost();

    await user.click(screen.getByRole('button', { name: /cancel session/i }));
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByRole('heading', { name: 'Cancel this session?' }),
    ).toBeInTheDocument();
    expect(mockedEnd).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: /cancel session/i }));
    await waitFor(() => expect(mockedEnd).toHaveBeenCalledWith(SESSION_ID, true));
    expect(await screen.findByText('Session cancelled.')).toBeInTheDocument();
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });

  it('shows an action error alert and toast when starting fails, then unlocks controls', async () => {
    const user = userEvent.setup();
    setSession({
      state: hostState({ session: { status: 'waiting', current_question_order: 1 } }),
    });
    mockedStart.mockRejectedValue(new AppError('request_failed', 'Could not start right now.'));
    renderHost();

    await user.click(screen.getByRole('button', { name: /start questionnaire/i }));
    expect((await screen.findAllByText('Could not start right now.')).length).toBeGreaterThan(0);
    expect(refreshMock).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /start questionnaire/i })).toBeEnabled(),
    );
  });

  it('disables lobby controls when offline', () => {
    mockedOnline.mockReturnValue(false);
    setSession({
      state: hostState({ session: { status: 'waiting', current_question_order: 1 } }),
    });
    renderHost();
    expect(
      screen.getByText(/You're offline. Controls are disabled until your connection is back/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /start questionnaire/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /cancel session/i })).toBeDisabled();
  });
});

describe('HostSessionPage live controls', () => {
  it('renders the live dashboard with progress, presence, and host controls', () => {
    setSession({
      state: hostState({
        session: { status: 'active', current_question_order: 2, total_questions: 3 },
        current_question: {
          id: '44444444-4444-4444-8444-444444444444',
          display_order: 2,
          question_number: 2,
          question_text: 'What can improve?',
          helper_text: null,
          total_questions: 3,
        },
        history: [makeHistoryItem({ question_order: 1 })],
      }),
    });
    renderHost();

    expect(screen.getByRole('heading', { name: 'Team retro — quick round' })).toBeInTheDocument();
    expect(screen.getByTestId('session-code')).toHaveTextContent(SESSION_CODE);
    expect(screen.getByText('What can improve?')).toBeInTheDocument();
    expect(screen.getByText('1 / 3')).toBeInTheDocument();
    expect(screen.getByText('33%')).toBeInTheDocument();
    expect(screen.getByText('1 online now')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /pause session/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /end session/i })).toBeEnabled();
    expect(screen.getByRole('link', { name: /results/i })).toHaveAttribute(
      'href',
      `/sessions/${SESSION_ID}/results`,
    );
  });

  it('pauses the session without a confirmation dialog', async () => {
    const user = userEvent.setup();
    mockedPause.mockResolvedValue({ ok: true, status: 'paused', state_version: 5 });
    renderHost();

    await user.click(screen.getByRole('button', { name: /pause session/i }));
    await waitFor(() => expect(mockedPause).toHaveBeenCalledWith(SESSION_ID));
    expect(
      await screen.findByText('Session paused. Submissions are disabled until you resume.'),
    ).toBeInTheDocument();
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });

  it('resumes a paused session', async () => {
    const user = userEvent.setup();
    setSession({ state: hostState({ session: { status: 'paused' } }) });
    mockedResume.mockResolvedValue({ ok: true, status: 'active', state_version: 6 });
    renderHost();

    expect(screen.getByText('Paused — submissions disabled')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /resume session/i }));
    await waitFor(() => expect(mockedResume).toHaveBeenCalledWith(SESSION_ID));
    expect(
      await screen.findByText('Session resumed. Participants can answer again.'),
    ).toBeInTheDocument();
  });

  it('warns about unanswered questions before ending and calls endSession(false)', async () => {
    const user = userEvent.setup();
    setSession({
      state: hostState({
        session: { status: 'active', total_questions: 3 },
        history: [makeHistoryItem({ question_order: 1 })],
      }),
    });
    mockedEnd.mockResolvedValue({ ok: true, status: 'completed', state_version: 7 });
    renderHost();

    await user.click(screen.getByRole('button', { name: /end session/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'End this session?' })).toBeInTheDocument();
    expect(
      within(dialog).getByText(/2 questions still have no accepted answer/i),
    ).toBeInTheDocument();
    expect(mockedEnd).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: /^end session$/i }));
    await waitFor(() => expect(mockedEnd).toHaveBeenCalledWith(SESSION_ID, false));
    expect(await screen.findByText('Session ended.')).toBeInTheDocument();
  });

  it('closes the end confirmation without ending when cancelled', async () => {
    const user = userEvent.setup();
    setSession({
      state: hostState({
        session: { status: 'active', total_questions: 1 },
        history: [makeHistoryItem({ question_order: 1 })],
      }),
    });
    renderHost();

    await user.click(screen.getByRole('button', { name: /end session/i }));
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText(/Every question already has an accepted answer/i),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: /cancel/i }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(mockedEnd).not.toHaveBeenCalled();
  });

  it('exports results CSV with the canonical filename and toast', async () => {
    const user = userEvent.setup();
    setSession({
      state: hostState({
        session: { status: 'completed', total_questions: 1, current_question_order: 2 },
        current_question: null,
        history: [makeHistoryItem({ question_order: 1, answer_text: 'We shipped, finally' })],
      }),
    });
    renderHost();

    const exportButtons = screen.getAllByRole('button', { name: /export csv/i });
    await user.click(exportButtons[0]!);

    expect(mockedDownload).toHaveBeenCalledTimes(1);
    const [filename, csv] = mockedDownload.mock.calls[0]!;
    expect(filename).toBe(`session-${SESSION_CODE}-results.csv`);
    expect(csv).toContain('Session ID,Session Code,Session Title');
    expect(csv).toContain('We shipped, finally');
    expect(await screen.findByText('Results CSV downloaded.')).toBeInTheDocument();
  });

  it('refreshes on newer realtime hints and ignores stale versions', async () => {
    renderHost();
    const getOnHint = () => mockedUseRealtime.mock.calls.at(-1)![0].onHint;
    vi.useFakeTimers();
    try {
      act(() => {
        getOnHint()({ type: 'answer_submitted', stateVersion: 3 });
        getOnHint()({ type: 'answer_submitted', stateVersion: 2 });
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(200);
      });
      expect(refreshMock).not.toHaveBeenCalled();

      act(() => {
        getOnHint()({ type: 'answer_submitted', stateVersion: 4 });
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(200);
      });
      expect(refreshMock).toHaveBeenCalledTimes(1);

      act(() => {
        getOnHint()({ type: 'reconnected' });
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(200);
      });
      expect(refreshMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('HostSessionPage access and error states', () => {
  it('rejects invalid session ids with a not-found card', () => {
    renderHost('/sessions/not-a-uuid/host');
    expect(screen.getByRole('heading', { name: 'Session not found' })).toBeInTheDocument();
    expect(mockedUseSession).toHaveBeenCalledWith(null);
  });

  it('shows a loading card while state is pending', () => {
    setSession({ state: null, loading: true });
    renderHost();
    expect(screen.getByText('Opening your session…')).toBeInTheDocument();
  });

  it('shows a not-found card for session_not_found errors', () => {
    setSession({
      state: null,
      error: new AppError('session_not_found', 'Missing session'),
    });
    renderHost();
    expect(screen.getByRole('heading', { name: 'Session not found' })).toBeInTheDocument();
  });

  it('shows an access denied card for forbidden errors', () => {
    setSession({ state: null, error: new AppError('forbidden', 'Not yours') });
    renderHost();
    expect(
      screen.getByRole('heading', { name: "You don't have access to this session" }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /sign in with another account/i })).toHaveAttribute(
      'href',
      '/auth/login',
    );
  });

  it('shows an access denied card when the loaded session belongs to another host', () => {
    setSession({ state: hostState({ session: { is_host: false } }) });
    renderHost();
    expect(
      screen.getByRole('heading', { name: "You don't have access to this session" }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /join as a participant instead/i })).toHaveAttribute(
      'href',
      '/join',
    );
  });

  it('shows an offline error card with retry that calls refresh', async () => {
    const user = userEvent.setup();
    setSession({ state: null, error: new AppError('network_error', 'Offline') });
    renderHost();
    expect(screen.getByRole('heading', { name: "You're offline" })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /try again/i }));
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });

  it('shows a generic error card when no state loaded', () => {
    setSession({ state: null, error: new AppError('request_failed', 'Server hiccup') });
    renderHost();
    expect(screen.getByRole('heading', { name: "We couldn't open this session" })).toBeInTheDocument();
    expect(screen.getByText('Server hiccup')).toBeInTheDocument();
  });
});
