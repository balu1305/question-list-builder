import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/common/ToastProvider';
import { useAuth } from '@/hooks/useAuth';
import { AppError } from '@/lib/errors';
import { JoinSessionPage } from '@/pages/JoinSessionPage';
import { getStoredIdentityByCode, joinSession } from '@/services/participant.service';
import { getPublicSession } from '@/services/session.service';
import type { PublicSessionInfo, PublicSessionResponse } from '@/types/session';
import { CREDENTIAL, PARTICIPANT_ID, SESSION_CODE, SESSION_ID, makeAuth } from './test-utils';

vi.mock('@/hooks/useAuth', () => ({ useAuth: vi.fn() }));
vi.mock('@/services/session.service', () => ({ getPublicSession: vi.fn() }));
vi.mock('@/services/participant.service', () => ({
  getStoredIdentityByCode: vi.fn(),
  joinSession: vi.fn(),
}));

const mockedUseAuth = vi.mocked(useAuth);
const mockedGetPublicSession = vi.mocked(getPublicSession);
const mockedGetStoredIdentity = vi.mocked(getStoredIdentityByCode);
const mockedJoinSession = vi.mocked(joinSession);

const storedIdentity = {
  sessionId: SESSION_ID,
  sessionCode: SESSION_CODE,
  participantId: PARTICIPANT_ID,
  credential: CREDENTIAL,
  displayName: 'Sam Rivera',
};

function publicSession(overrides: Partial<PublicSessionInfo> = {}): PublicSessionInfo {
  return {
    title: 'Team retro — quick round',
    status: 'active',
    joinable: true,
    participant_count: 2,
    ...overrides,
  };
}

function ok(session: PublicSessionInfo): PublicSessionResponse {
  return { ok: true, session };
}

function renderJoin(initialEntry = `/join/${SESSION_CODE}`) {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/join" element={<JoinSessionPage />} />
          <Route path="/join/:sessionCode" element={<JoinSessionPage />} />
          <Route path="/sessions/:id/participant" element={<div>Participant live probe</div>} />
          <Route path="/" element={<div>Home probe</div>} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
}

/** For code-entry tests, keep the lookup route a probe so navigation is observable. */
function renderCodeEntry(initialEntry = '/join') {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/join" element={<JoinSessionPage />} />
          <Route path="/join/:sessionCode" element={<div>Code lookup probe</div>} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedUseAuth.mockReturnValue(makeAuth({ isHost: false }));
  mockedGetStoredIdentity.mockReturnValue(null);
});

describe('/join code entry', () => {
  it('validates the code and navigates to the join URL', async () => {
    const user = userEvent.setup();
    renderCodeEntry();

    expect(screen.getByRole('heading', { name: 'Join a live session' })).toBeInTheDocument();
    expect(screen.getByText('Host sign in')).toBeInTheDocument();

    const input = screen.getByLabelText(/session code/i);
    await user.type(input, 'ABC');
    await user.click(screen.getByRole('button', { name: /continue/i }));
    expect(
      screen.getByText('Session codes are 6 letters or numbers (for example, K7MPQ2).'),
    ).toBeInTheDocument();

    await user.clear(input);
    await user.type(input, 'k7m-pq2');
    await user.click(screen.getByRole('button', { name: /continue/i }));
    expect(screen.getByText('Code lookup probe')).toBeInTheDocument();
  });

  it('shows a dashboard link for signed-in hosts', () => {
    mockedUseAuth.mockReturnValue(makeAuth({ isHost: true }));
    renderCodeEntry();
    const link = screen.getByRole('link', { name: /go to your dashboard/i });
    expect(link).toHaveAttribute('href', '/dashboard');
  });
});

describe('/join/:sessionCode lookup', () => {
  it('shows a loading state while looking up the session', async () => {
    let resolve!: (value: PublicSessionResponse) => void;
    mockedGetPublicSession.mockReturnValue(
      new Promise<PublicSessionResponse>((res) => {
        resolve = res;
      }),
    );
    renderJoin();
    expect(screen.getByText('Looking up session…')).toBeInTheDocument();
    expect(mockedGetPublicSession).toHaveBeenCalledWith(SESSION_CODE);

    resolve(ok(publicSession()));
    expect(await screen.findByText('Team retro — quick round')).toBeInTheDocument();
  });

  it('rejects malformed codes without calling the backend', () => {
    renderJoin('/join/abc');
    expect(screen.getByText("That session code doesn't look right")).toBeInTheDocument();
    expect(mockedGetPublicSession).not.toHaveBeenCalled();
  });

  it('shows not found with a retry that can recover', async () => {
    const user = userEvent.setup();
    mockedGetPublicSession
      .mockResolvedValueOnce({
        ok: false,
        error_code: 'session_not_found',
        message: 'Not found',
      })
      .mockResolvedValueOnce(ok(publicSession({ status: 'waiting', participant_count: 0 })));

    renderJoin();
    expect(await screen.findByText('Session not found')).toBeInTheDocument();
    expect(screen.getByText(SESSION_CODE)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /check again/i }));
    expect(await screen.findByText('Team retro — quick round')).toBeInTheDocument();
    expect(screen.getByText('Be the first to join')).toBeInTheDocument();
    expect(mockedGetPublicSession).toHaveBeenCalledTimes(2);
  });

  it('surfaces network lookup failures and retries', async () => {
    const user = userEvent.setup();
    mockedGetPublicSession
      .mockRejectedValueOnce(new AppError('network_error', 'Offline right now'))
      .mockResolvedValueOnce(ok(publicSession()));

    renderJoin();
    expect(await screen.findByText("We couldn't check that session")).toBeInTheDocument();
    expect(screen.getByText('Offline right now')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText('Team retro — quick round')).toBeInTheDocument();
  });

  it('shows a joinable session with participant count and status hint', async () => {
    mockedGetPublicSession.mockResolvedValue(
      ok(publicSession({ status: 'waiting', participant_count: 1 })),
    );
    renderJoin();

    expect(await screen.findByText('Team retro — quick round')).toBeInTheDocument();
    expect(screen.getByText('1 person already joined')).toBeInTheDocument();
    expect(screen.getByText(/The host hasn’t started yet/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/display name/i)).toBeInTheDocument();
  });
});

describe('/join/:sessionCode joining', () => {
  it('validates the display name before calling joinSession', async () => {
    const user = userEvent.setup();
    mockedGetPublicSession.mockResolvedValue(ok(publicSession()));
    renderJoin();

    await screen.findByText('Team retro — quick round');
    await user.click(screen.getByRole('button', { name: /join session/i }));
    expect(screen.getByText('Please enter your name.')).toBeInTheDocument();
    expect(mockedJoinSession).not.toHaveBeenCalled();
  });

  it('normalizes the name, joins, and navigates to the participant page', async () => {
    const user = userEvent.setup();
    mockedGetPublicSession.mockResolvedValue(ok(publicSession()));
    mockedJoinSession.mockResolvedValue({
      result: {
        ok: true,
        reconnected: false,
        identity_credential: CREDENTIAL,
        participant: {
          id: PARTICIPANT_ID,
          session_id: SESSION_ID,
          display_name: 'Sam Rivera',
          joined_at: '2026-12-26T11:52:00.000Z',
        },
        session: {
          id: SESSION_ID,
          session_code: SESSION_CODE,
          title: 'Team retro — quick round',
          status: 'active',
          total_questions: 3,
          current_question_order: 1,
          state_version: 1,
        },
      },
      identity: storedIdentity,
    });
    renderJoin();

    await screen.findByText('Team retro — quick round');
    await user.type(screen.getByLabelText(/display name/i), '  Sam   Rivera  ');
    await user.click(screen.getByRole('button', { name: /join session/i }));

    await waitFor(() => expect(mockedJoinSession).toHaveBeenCalledWith(SESSION_CODE, 'Sam Rivera'));
    expect(screen.getByText('Participant live probe')).toBeInTheDocument();
  });

  it('shows taken display names as a field error', async () => {
    const user = userEvent.setup();
    mockedGetPublicSession.mockResolvedValue(ok(publicSession()));
    mockedJoinSession.mockRejectedValue(
      new AppError('display_name_taken', 'That display name is already taken in this session.'),
    );
    renderJoin();

    await screen.findByText('Team retro — quick round');
    await user.type(screen.getByLabelText(/display name/i), 'Maya');
    await user.click(screen.getByRole('button', { name: /join session/i }));

    expect(
      await screen.findByText('That display name is already taken in this session.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Participant live probe')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /join session/i })).toBeEnabled();
  });

  it('refreshes the public state and shows the ended card when join fails because the session closed', async () => {
    const user = userEvent.setup();
    mockedGetPublicSession
      .mockResolvedValueOnce(ok(publicSession()))
      .mockResolvedValueOnce(ok(publicSession({ status: 'completed', joinable: false })));
    mockedJoinSession.mockRejectedValue(
      new AppError('session_completed', 'This session has already ended.'),
    );
    renderJoin();

    await screen.findByText('Team retro — quick round');
    await user.type(screen.getByLabelText(/display name/i), 'Sam');
    await user.click(screen.getByRole('button', { name: /join session/i }));

    expect(await screen.findByText('This session has ended')).toBeInTheDocument();
    expect(screen.getByText(/is no longer accepting participants/i)).toBeInTheDocument();
    expect(mockedGetPublicSession).toHaveBeenCalledTimes(2);
  });

  it('surfaces unexpected join errors as an alert and keeps the form', async () => {
    const user = userEvent.setup();
    mockedGetPublicSession.mockResolvedValue(ok(publicSession()));
    mockedJoinSession.mockRejectedValue(new AppError('join_failed', 'Something went wrong.'));
    renderJoin();

    await screen.findByText('Team retro — quick round');
    await user.type(screen.getByLabelText(/display name/i), 'Sam');
    await user.click(screen.getByRole('button', { name: /join session/i }));

    expect(await screen.findByText('Something went wrong.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /join session/i })).toBeEnabled();
  });
});

describe('/join/:sessionCode closed and reconnect states', () => {
  it('lets a returning participant view a completed session from this device', async () => {
    mockedGetPublicSession.mockResolvedValue(
      ok(publicSession({ status: 'completed', joinable: false })),
    );
    mockedGetStoredIdentity.mockReturnValue(storedIdentity);
    renderJoin();

    expect(await screen.findByText('This session has ended')).toBeInTheDocument();
    expect(screen.getByText(/You joined as/i)).toBeInTheDocument();
    const view = screen.getByRole('link', { name: /view session/i });
    expect(view).toHaveAttribute('href', `/sessions/${SESSION_ID}/participant`);
  });

  it('shows a cancelled session card without offering join', async () => {
    mockedGetPublicSession.mockResolvedValue(
      ok(publicSession({ status: 'cancelled', joinable: false })),
    );
    renderJoin();

    expect(await screen.findByText('This session was cancelled')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /view session/i })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /join another session/i })).toHaveAttribute(
      'href',
      '/join',
    );
  });

  it('offers reconnect without asking for a name when this browser already joined', async () => {
    mockedGetPublicSession.mockResolvedValue(ok(publicSession({ status: 'waiting' })));
    mockedGetStoredIdentity.mockReturnValue(storedIdentity);
    renderJoin();

    expect(await screen.findByText("You're already in")).toBeInTheDocument();
    expect(screen.getByText(/Joined as/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/display name/i)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /continue to session/i })).toHaveAttribute(
      'href',
      `/sessions/${SESSION_ID}/participant`,
    );
  });
});
