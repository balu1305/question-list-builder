import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/common/ToastProvider';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useRealtimeSession } from '@/hooks/useRealtimeSession';
import { useSession } from '@/hooks/useSession';
import { AppError } from '@/lib/errors';
import { ParticipantSessionPage } from '@/pages/ParticipantSessionPage';
import { getStoredIdentity, saveParticipantIdentity } from '@/services/participant.service';
import type * as ParticipantService from '@/services/participant.service';
import { submitAnswer } from '@/services/response.service';
import type { SubmitAnswerResponse } from '@/types/response';
import type { SessionState } from '@/types/session';
import {
  CREDENTIAL,
  NEXT_QUESTION_ID,
  PARTICIPANT_ID,
  QUESTION_ID,
  SESSION_CODE,
  SESSION_ID,
  makeHistoryItem,
  makeSessionState,
} from './test-utils';

vi.mock('@/hooks/useSession', () => ({ useSession: vi.fn() }));
vi.mock('@/hooks/useRealtimeSession', () => ({ useRealtimeSession: vi.fn() }));
vi.mock('@/hooks/useOnlineStatus', () => ({ useOnlineStatus: vi.fn() }));
vi.mock('@/services/response.service', () => ({ submitAnswer: vi.fn() }));
vi.mock('@/services/participant.service', async (importOriginal) => {
  const actual = await importOriginal<typeof ParticipantService>();
  return { ...actual, touchParticipant: vi.fn().mockResolvedValue({ ok: true }) };
});

const mockedUseSession = vi.mocked(useSession);
const mockedUseRealtime = vi.mocked(useRealtimeSession);
const mockedOnline = vi.mocked(useOnlineStatus);
const mockedSubmitAnswer = vi.mocked(submitAnswer);

const DRAFT_KEY = `pulseboard:draft:${SESSION_ID}:${QUESTION_ID}`;

const identity = {
  sessionId: SESSION_ID,
  sessionCode: SESSION_CODE,
  participantId: PARTICIPANT_ID,
  credential: CREDENTIAL,
  displayName: 'Sam Rivera',
};

function activeState(overrides: Parameters<typeof makeSessionState>[0] = {}): SessionState {
  return makeSessionState({
    ...overrides,
    session: {
      status: 'active',
      current_question_order: 1,
      is_host: false,
      ...(overrides.session ?? {}),
    },
  });
}

function submitSuccess(overrides: Partial<Extract<SubmitAnswerResponse, { ok: true }>> = {}) {
  return {
    ok: true as const,
    response_id: '99999999-9999-4999-8999-999999999999',
    accepted_answer: 'Pairing on the tricky migration.',
    submitted_by: 'Sam Rivera',
    participant_id: PARTICIPANT_ID,
    answered_question_order: 1,
    answered_question_id: QUESTION_ID,
    current_question_order: 2,
    next_question_order: 2,
    next_question: {
      id: NEXT_QUESTION_ID,
      display_order: 2,
      question_text: 'What can improve?',
      helper_text: null,
    },
    session_status: 'active' as const,
    state_version: 5,
    submitted_at: '2026-12-26T12:01:00.000Z',
    completed_at: null,
    ...overrides,
  };
}

function renderPage(initialEntry = `/sessions/${SESSION_ID}/participant`) {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/sessions/:id/participant" element={<ParticipantSessionPage />} />
          <Route path="/join/:sessionCode" element={<div>Join page probe</div>} />
          <Route path="/join" element={<div>Join entry probe</div>} />
          <Route path="/" element={<div>Home probe</div>} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
}

let refreshMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
  saveParticipantIdentity(identity);
  mockedOnline.mockReturnValue(true);
  mockedUseRealtime.mockReturnValue({
    connectionStatus: 'connected',
    onlineParticipantIds: new Set(),
    onlineParticipantCount: 0,
    presenceSynced: true,
  });
  refreshMock = vi.fn().mockResolvedValue(null);
  mockedUseSession.mockReturnValue({
    state: activeState(),
    loading: false,
    refreshing: false,
    error: null,
    refresh: refreshMock as never,
  });
});

describe('ParticipantSessionPage access states', () => {
  it('asks an unjoined device to join instead of revealing the session', () => {
    window.localStorage.clear();
    const state = activeState();
    mockedUseSession.mockReturnValue({
      state,
      loading: false,
      refreshing: false,
      error: null,
      refresh: refreshMock as never,
    });
    renderPage();
    expect(screen.getByText("You haven't joined this session on this device")).toBeInTheDocument();
    expect(screen.queryByText(state.current_question!.question_text)).not.toBeInTheDocument();
    expect(mockedUseSession).toHaveBeenCalledWith(null);
  });

  it('shows a loading card while the first state request is in flight', () => {
    mockedUseSession.mockReturnValue({
      state: null,
      loading: true,
      refreshing: false,
      error: null,
      refresh: refreshMock as never,
    });
    renderPage();
    expect(screen.getByText('Joining the session…')).toBeInTheDocument();
  });

  it('flags an invalid session id in the URL', () => {
    renderPage('/sessions/not-a-uuid/participant');
    expect(mockedUseSession).toHaveBeenCalledWith(null);
    expect(screen.getByText('Join a session')).toBeInTheDocument();
  });

  it('offers identity recovery for forbidden access and rejoin clears the saved identity', async () => {
    const user = userEvent.setup();
    mockedUseSession.mockReturnValue({
      state: null,
      loading: false,
      refreshing: false,
      error: new AppError('forbidden', 'Nope'),
      refresh: refreshMock as never,
    });
    renderPage();
    expect(screen.getByText("We couldn't verify your spot")).toBeInTheDocument();
    expect(screen.getByText(/saved identity doesn’t match this session/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /clear saved identity & rejoin/i }));
    expect(getStoredIdentity(SESSION_ID)).toBeNull();
    expect(screen.getByText('Join page probe')).toBeInTheDocument();
    expect(screen.getByText('Join page probe')).toBeInTheDocument();
  });

  it('shows a not-found card for session_not_found without leaking anything else', () => {
    mockedUseSession.mockReturnValue({
      state: null,
      loading: false,
      refreshing: false,
      error: new AppError('session_not_found', 'Missing'),
      refresh: refreshMock as never,
    });
    renderPage();
    expect(screen.getByText('Session not found')).toBeInTheDocument();
    expect(
      screen.getByText(/This session no longer exists/i),
    ).toBeInTheDocument();
  });

  it('shows an offline card with retry when the initial load fails due to network', async () => {
    const user = userEvent.setup();
    mockedUseSession.mockReturnValue({
      state: null,
      loading: false,
      refreshing: false,
      error: new AppError('network_error', 'Offline'),
      refresh: refreshMock as never,
    });
    renderPage();
    expect(screen.getByText('You’re offline')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /try again/i }));
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });
});

describe('ParticipantSessionPage live states', () => {
  it('does not reveal or allow answering the question while waiting in the lobby', () => {
    const state = makeSessionState({
      session: { status: 'waiting', current_question_order: 1, is_host: false },
    });
    mockedUseSession.mockReturnValue({
      state,
      loading: false,
      refreshing: false,
      error: null,
      refresh: refreshMock as never,
    });
    renderPage();
    expect(screen.getByText("You're in the lobby")).toBeInTheDocument();
    expect(screen.getByText('Waiting for the host to start')).toBeInTheDocument();
    // Backend includes current_question in the waiting snapshot, but the UI must hide it.
    expect(screen.queryByText(state.current_question!.question_text)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /submit answer/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /your answer/i })).not.toBeInTheDocument();
  });

  it('shows the active question, saves drafts, submits, and clears the draft on acceptance', async () => {
    const user = userEvent.setup();
    mockedSubmitAnswer.mockResolvedValue(submitSuccess());
    const refreshed = activeState({
      session: { state_version: 5, current_question_order: 2 },
      current_question: {
        id: NEXT_QUESTION_ID,
        display_order: 2,
        question_number: 2,
        question_text: 'What can improve?',
        helper_text: null,
        total_questions: 3,
      },
    });
    refreshMock.mockResolvedValueOnce(refreshed);

    renderPage();
    const state = activeState();
    expect(screen.getByRole('heading', { name: state.current_question!.question_text })).toBeInTheDocument();
    expect(screen.getByText('Accepting answers')).toBeInTheDocument();

    const textarea = screen.getByRole('textbox', { name: /your answer/i });
    await user.type(textarea, '  Pairing on the tricky migration.  ');
    expect(window.sessionStorage.getItem(DRAFT_KEY)).toBe('  Pairing on the tricky migration.  ');

    await user.click(screen.getByRole('button', { name: /submit answer/i }));

    await waitFor(() =>
      expect(mockedSubmitAnswer).toHaveBeenCalledWith({
        sessionId: SESSION_ID,
        participantId: PARTICIPANT_ID,
        credential: CREDENTIAL,
        sessionQuestionId: QUESTION_ID,
        answerText: 'Pairing on the tricky migration.',
      }),
    );
    await waitFor(() =>
      expect(screen.getByText(/Answer accepted — recorded as Sam Rivera/i)).toBeInTheDocument(),
    );
    expect(refreshMock).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.getItem(DRAFT_KEY)).toBeNull();
  });

  it('shows the exact race notice when another participant answer wins and refreshes', async () => {
    const user = userEvent.setup();
    mockedSubmitAnswer.mockResolvedValue({
      ok: false,
      error_code: 'question_already_answered',
      message: 'This question has already been answered.',
      answered_by: 'Maya Patel',
      answer_text: 'Maya answer',
      answered_question_order: 1,
      session_status: 'active',
      state_version: 6,
    });
    const refreshed = activeState({
      session: { state_version: 6, current_question_order: 2 },
      history: [
        makeHistoryItem({
          participant_id: '33333333-3333-4333-8333-333333333333',
          participant_name: 'Maya Patel',
          answer_text: 'Maya answer',
        }),
      ],
    });
    refreshMock.mockResolvedValueOnce(refreshed);

    renderPage();
    await user.type(screen.getByRole('textbox', { name: /your answer/i }), 'Sam answer');
    await user.click(screen.getByRole('button', { name: /submit answer/i }));

    await waitFor(() =>
      expect(
        screen.getByText('This question has already been answered by Maya Patel.'),
      ).toBeInTheDocument(),
    );
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });

  it('treats own already-answered response as accepted instead of showing a race notice', async () => {
    const user = userEvent.setup();
    mockedSubmitAnswer.mockResolvedValue({
      ok: false,
      error_code: 'question_already_answered',
      message: 'Already answered.',
      answered_by: 'Sam Rivera',
      answer_text: 'Sam answer',
      answered_question_order: 1,
      session_status: 'active',
      state_version: 6,
    });
    refreshMock.mockResolvedValueOnce(
      activeState({
        session: { state_version: 6, current_question_order: 2 },
        history: [
          makeHistoryItem({
            participant_id: PARTICIPANT_ID,
            participant_name: 'Sam Rivera',
            answer_text: 'Sam answer',
          }),
        ],
      }),
    );

    renderPage();
    await user.type(screen.getByRole('textbox', { name: /your answer/i }), 'Sam answer');
    await user.click(screen.getByRole('button', { name: /submit answer/i }));

    await waitFor(() =>
      expect(screen.getByText('Your answer was accepted.')).toBeInTheDocument(),
    );
    expect(
      screen.queryByText(/This question has already been answered by/i),
    ).not.toBeInTheDocument();
    expect(window.sessionStorage.getItem(DRAFT_KEY)).toBeNull();
  });

  it('reconciles a timeout by refreshing and discovering its own accepted answer', async () => {
    const user = userEvent.setup();
    mockedSubmitAnswer.mockRejectedValue(new AppError('network_error', 'Connection lost'));
    refreshMock.mockResolvedValueOnce(
      activeState({
        session: { state_version: 6, current_question_order: 2 },
        history: [
          makeHistoryItem({
            participant_id: PARTICIPANT_ID,
            participant_name: 'Sam Rivera',
            answer_text: 'Sam answer',
          }),
        ],
      }),
    );

    renderPage();
    await user.type(screen.getByRole('textbox', { name: /your answer/i }), 'Sam answer');
    await user.click(screen.getByRole('button', { name: /submit answer/i }));

    await waitFor(() =>
      expect(screen.getByText('Your answer was accepted.')).toBeInTheDocument(),
    );
    expect(window.sessionStorage.getItem(DRAFT_KEY)).toBeNull();
    expect(
      screen.queryByText(/This question has already been answered by/i),
    ).not.toBeInTheDocument();
  });

  it('reconciles a timeout and reports the real winner when another answer was accepted', async () => {
    const user = userEvent.setup();
    mockedSubmitAnswer.mockRejectedValue(new AppError('network_error', 'Connection lost'));
    refreshMock.mockResolvedValueOnce(
      activeState({
        session: { state_version: 6, current_question_order: 2 },
        history: [
          makeHistoryItem({
            participant_id: '33333333-3333-4333-8333-333333333333',
            participant_name: 'Maya Patel',
            answer_text: 'Maya answer',
          }),
        ],
      }),
    );

    renderPage();
    await user.type(screen.getByRole('textbox', { name: /your answer/i }), 'Sam answer');
    await user.click(screen.getByRole('button', { name: /submit answer/i }));

    await waitFor(() =>
      expect(
        screen.getByText('This question has already been answered by Maya Patel.'),
      ).toBeInTheDocument(),
    );
    // The question is already answered, so the stale draft is discarded.
    expect(window.sessionStorage.getItem(DRAFT_KEY)).toBeNull();
  });

  it('keeps the draft and shows a warning when the host paused before the answer arrived', async () => {
    const user = userEvent.setup();
    mockedSubmitAnswer.mockResolvedValue({
      ok: false,
      error_code: 'session_paused',
      message: 'The session is paused.',
    });
    refreshMock.mockResolvedValueOnce(
      activeState({
        session: { state_version: 7, status: 'paused' },
      }),
    );

    renderPage();
    await user.type(screen.getByRole('textbox', { name: /your answer/i }), 'Sam answer');
    await user.click(screen.getByRole('button', { name: /submit answer/i }));

    await waitFor(() =>
      expect(
        screen.getByText(/The host paused the session before your answer arrived/i),
      ).toBeInTheDocument(),
    );
    expect(window.sessionStorage.getItem(DRAFT_KEY)).toBe('Sam answer');
  });

  it('pauses input while the session is paused and keeps the draft', async () => {
    window.sessionStorage.setItem(DRAFT_KEY, 'Saved draft');
    const state = activeState({ session: { status: 'paused' } });
    mockedUseSession.mockReturnValue({
      state,
      loading: false,
      refreshing: false,
      error: null,
      refresh: refreshMock as never,
    });

    renderPage();
    const textarea = screen.getByRole('textbox', { name: /your answer/i });
    expect(textarea).toBeDisabled();
    expect(textarea).toHaveValue('Saved draft');
    expect(screen.getByRole('button', { name: /submit answer/i })).toBeDisabled();
    expect(screen.getByText('Session paused')).toBeInTheDocument();
    expect(screen.getByText('The host paused the session. You can still read the question, but answers are disabled until the session resumes.')).toBeInTheDocument();
  });

  it('shows the completed summary with only this participant answers listed as theirs', () => {
    const state = makeSessionState({
      session: {
        status: 'completed',
        current_question_order: 4,
        total_questions: 3,
        is_host: false,
        completed_at: '2026-12-26T12:05:00.000Z',
      },
      current_question: null,
      history: [
        makeHistoryItem({
          id: 'h1',
          session_question_id: 'sq-1',
          question_order: 1,
          question_text: 'Q1',
          participant_id: PARTICIPANT_ID,
          participant_name: 'Sam Rivera',
          answer_text: 'My accepted answer',
        }),
        makeHistoryItem({
          id: 'h2',
          session_question_id: 'sq-2',
          question_order: 2,
          question_text: 'Q2',
          participant_id: '33333333-3333-4333-8333-333333333333',
          participant_name: 'Maya Patel',
          answer_text: 'Maya accepted answer',
        }),
      ],
    });
    mockedUseSession.mockReturnValue({
      state,
      loading: false,
      refreshing: false,
      error: null,
      refresh: refreshMock as never,
    });

    renderPage();
    expect(screen.getByRole('heading', { name: 'Session completed' })).toBeInTheDocument();
    expect(
      screen.getByText(/The host ended this session before every question was answered/i),
    ).toBeInTheDocument();
    const heading = screen.getByRole('heading', { level: 2, name: 'Your accepted answers' });
    const acceptedSection = heading.parentElement!;
    expect(acceptedSection).toHaveTextContent('My accepted answer');
    expect(acceptedSection).not.toHaveTextContent('Maya accepted answer');
    expect(screen.getByText(/Thanks for taking part/i)).toBeInTheDocument();
  });

  it('shows a cancelled session card', () => {
    const state = makeSessionState({
      session: { status: 'cancelled', is_host: false, total_questions: 3 },
      current_question: null,
    });
    mockedUseSession.mockReturnValue({
      state,
      loading: false,
      refreshing: false,
      error: null,
      refresh: refreshMock as never,
    });
    renderPage();
    expect(screen.getByRole('heading', { name: 'Session cancelled' })).toBeInTheDocument();
    expect(
      screen.getByText('The host cancelled this session before it finished. No more answers can be submitted.'),
    ).toBeInTheDocument();
  });

  it('shows an offline warning and disables submit when connectivity drops mid-session', () => {
    mockedOnline.mockReturnValue(false);
    renderPage();
    expect(
      screen.getByText(/You're offline. Your draft is saved on this device/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /submit answer/i })).toBeDisabled();
  });

  it('surfaces access errors returned by submit as the recovery card', async () => {
    const user = userEvent.setup();
    mockedSubmitAnswer.mockResolvedValue({
      ok: false,
      error_code: 'invalid_credential',
      message: 'Credential invalid',
    });
    renderPage();
    await user.type(screen.getByRole('textbox', { name: /your answer/i }), 'Answer');
    await user.click(screen.getByRole('button', { name: /submit answer/i }));
    await waitFor(() =>
      expect(screen.getByText("We couldn't verify your spot")).toBeInTheDocument(),
    );
    expect(screen.getByText(/saved participant credential was replaced/i)).toBeInTheDocument();
  });
});
