import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/common/ToastProvider';
import { useAuth } from '@/hooks/useAuth';
import { AppError } from '@/lib/errors';
import { DashboardPage } from '@/pages/DashboardPage';
import {
  deleteQuestionnaire,
  duplicateQuestionnaire,
  listQuestionnaires,
} from '@/services/questionnaire.service';
import { createLiveSession, listHostSessions } from '@/services/session.service';
import type { HostSessionSummary } from '@/types/session';
import type { QuestionnaireSummary } from '@/types/questionnaire';
import {
  QUESTIONNAIRE_ID,
  SESSION_ID,
  makeAuth,
  makeSessionInfo,
} from './test-utils';

vi.mock('@/hooks/useAuth', () => ({ useAuth: vi.fn() }));
vi.mock('@/services/questionnaire.service', () => ({
  listQuestionnaires: vi.fn(),
  duplicateQuestionnaire: vi.fn(),
  deleteQuestionnaire: vi.fn(),
}));
vi.mock('@/services/session.service', () => ({
  listHostSessions: vi.fn(),
  createLiveSession: vi.fn(),
}));

const mockedUseAuth = vi.mocked(useAuth);
const mockedListQuestionnaires = vi.mocked(listQuestionnaires);
const mockedDuplicate = vi.mocked(duplicateQuestionnaire);
const mockedDelete = vi.mocked(deleteQuestionnaire);
const mockedListSessions = vi.mocked(listHostSessions);
const mockedCreateSession = vi.mocked(createLiveSession);

const OTHER_QUESTIONNAIRE_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER_SESSION_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function makeQuestionnaire(overrides: Partial<QuestionnaireSummary> = {}): QuestionnaireSummary {
  return {
    id: QUESTIONNAIRE_ID,
    title: 'Team retro — quick round',
    description: 'A short retro for the sprint.',
    questionCount: 3,
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-22T10:00:00.000Z',
    liveSessionCount: 0,
    totalSessionCount: 1,
    ...overrides,
  };
}

function makeHostSession(overrides: Partial<HostSessionSummary> = {}): HostSessionSummary {
  const info = makeSessionInfo();
  return {
    id: info.id,
    questionnaireId: info.questionnaire_id ?? QUESTIONNAIRE_ID,
    sessionCode: info.session_code,
    title: info.title,
    questionnaireTitle: info.questionnaire_title,
    status: info.status,
    totalQuestions: info.total_questions,
    currentQuestionOrder: info.current_question_order,
    startedAt: info.started_at,
    completedAt: info.completed_at,
    createdAt: info.created_at,
    ...overrides,
  };
}

function renderDashboard() {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={['/dashboard']}>
        <Routes>
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/sessions/:id/host" element={<div>Host session probe</div>} />
          <Route path="/questionnaires/:id/edit" element={<div>Editor probe</div>} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedUseAuth.mockReturnValue(makeAuth());
  mockedListQuestionnaires.mockResolvedValue([makeQuestionnaire()]);
  mockedListSessions.mockResolvedValue([
    makeHostSession({ title: 'Sprint retro live session' }),
  ]);
});

describe('DashboardPage loading and rendering', () => {
  it('shows a loading skeleton and then the host overview', async () => {
    let resolveQuestionnaires!: (value: QuestionnaireSummary[]) => void;
    mockedListQuestionnaires.mockReturnValue(
      new Promise<QuestionnaireSummary[]>((resolve) => {
        resolveQuestionnaires = resolve;
      }),
    );
    renderDashboard();

    expect(screen.getByRole('status', { name: /loading your questionnaires/i })).toBeInTheDocument();
    expect(mockedListQuestionnaires).toHaveBeenCalledTimes(1);
    expect(mockedListSessions).toHaveBeenCalledTimes(1);

    resolveQuestionnaires([makeQuestionnaire()]);
    expect(await screen.findByText('Team retro — quick round')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /welcome back, host/i })).toBeInTheDocument();

    const card = screen.getByTestId('questionnaire-card');
    expect(within(card).getByText('Ready')).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: /start session/i })).toBeEnabled();
    expect(screen.getByText('Questionnaires')).toBeInTheDocument();
    expect(screen.getByText('Sessions hosted')).toBeInTheDocument();
  });

  it('marks zero-question questionnaires as draft and disables start', async () => {
    mockedListQuestionnaires.mockResolvedValue([
      makeQuestionnaire({ questionCount: 0, title: 'Draft quiz' }),
    ]);
    renderDashboard();
    const card = await screen.findByTestId('questionnaire-card');
    expect(within(card).getByText('Draft')).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: /start session/i })).toBeDisabled();
    expect(within(card).getByRole('button', { name: /start session/i })).toHaveAttribute(
      'title',
      'Add at least one question before starting',
    );
  });

  it('shows Live now badges and session counts for live questionnaires', async () => {
    mockedListQuestionnaires.mockResolvedValue([
      makeQuestionnaire({ liveSessionCount: 2, totalSessionCount: 4 }),
    ]);
    renderDashboard();
    const card = await screen.findByTestId('questionnaire-card');
    expect(within(card).getByText('Live now')).toBeInTheDocument();
    expect(within(card).getByText(/3 questions · 2 live sessions/i)).toBeInTheDocument();
  });

  it('shows the empty state when the host has no questionnaires', async () => {
    mockedListQuestionnaires.mockResolvedValue([]);
    mockedListSessions.mockResolvedValue([]);
    renderDashboard();
    expect(await screen.findByText('No questionnaires yet')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /create your first questionnaire/i }),
    ).toHaveAttribute('href', '/questionnaires/new');
  });

  it('shows an error with retry and keeps the user informed', async () => {
    const user = userEvent.setup();
    mockedListQuestionnaires
      .mockRejectedValueOnce(new AppError('request_failed', 'Dashboard unavailable.'))
      .mockResolvedValueOnce([makeQuestionnaire()]);
    renderDashboard();

    expect(await screen.findByText('Dashboard unavailable.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText('Team retro — quick round')).toBeInTheDocument();
    expect(mockedListQuestionnaires).toHaveBeenCalledTimes(2);
  });
});

describe('DashboardPage actions', () => {
  it('starts a live session and opens its host lobby', async () => {
    const user = userEvent.setup();
    const created = {
      ...makeSessionInfo({ status: 'waiting' }),
      questionnaire_id: QUESTIONNAIRE_ID,
    };
    mockedCreateSession.mockResolvedValue(created);
    renderDashboard();

    await screen.findByText('Team retro — quick round');
    await user.click(screen.getByRole('button', { name: /start session/i }));

    await waitFor(() => expect(mockedCreateSession).toHaveBeenCalledWith(QUESTIONNAIRE_ID));
    expect(screen.getByText('Host session probe')).toBeInTheDocument();
  });

  it('reports a start-session failure with a toast and stays on the dashboard', async () => {
    const user = userEvent.setup();
    mockedCreateSession.mockRejectedValue(new AppError('request_failed', 'Could not start.'));
    renderDashboard();

    await screen.findByText('Team retro — quick round');
    await user.click(screen.getByRole('button', { name: /start session/i }));
    expect(await screen.findByText('Could not start.')).toBeInTheDocument();
    expect(screen.queryByText('Host session probe')).not.toBeInTheDocument();
  });

  it('duplicates a questionnaire and navigates to the copy editor', async () => {
    const user = userEvent.setup();
    mockedDuplicate.mockResolvedValue({
      ok: true,
      questionnaire_id: OTHER_QUESTIONNAIRE_ID,
    });
    renderDashboard();

    await screen.findByText('Team retro — quick round');
    await user.click(screen.getByRole('button', { name: /duplicate/i }));

    await waitFor(() => expect(mockedDuplicate).toHaveBeenCalledWith(QUESTIONNAIRE_ID));
    expect(screen.getByText('Editor probe')).toBeInTheDocument();
  });

  it('confirms before deleting and reloads the dashboard afterwards', async () => {
    const user = userEvent.setup();
    mockedDelete.mockResolvedValue(undefined);
    renderDashboard();

    await screen.findByText('Team retro — quick round');
    await user.click(screen.getByRole('button', { name: /^delete$/i }));

    expect(
      await screen.findByRole('heading', { name: 'Delete "Team retro — quick round"?' }),
    ).toBeInTheDocument();
    expect(mockedDelete).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: /delete questionnaire/i }));

    await waitFor(() => expect(mockedDelete).toHaveBeenCalledWith(QUESTIONNAIRE_ID));
    await waitFor(() => expect(mockedListQuestionnaires).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('heading', { name: /delete "team retro/i })).not.toBeInTheDocument();
  });

  it('warns about live sessions in the delete confirmation', async () => {
    const user = userEvent.setup();
    mockedListQuestionnaires.mockResolvedValue([
      makeQuestionnaire({ liveSessionCount: 2 }),
    ]);
    renderDashboard();

    await screen.findByText('Team retro — quick round');
    await user.click(screen.getByRole('button', { name: /^delete$/i }));
    expect(
      await screen.findByText(/2 live sessions currently use this questionnaire/i),
    ).toBeInTheDocument();
  });

  it('filters the sessions modal to the selected questionnaire', async () => {
    const user = userEvent.setup();
    const otherQuestionnaire = makeQuestionnaire({
      id: OTHER_QUESTIONNAIRE_ID,
      title: 'Other questionnaire',
    });
    mockedListQuestionnaires.mockResolvedValue([makeQuestionnaire(), otherQuestionnaire]);
    mockedListSessions.mockResolvedValue([
      makeHostSession({ id: SESSION_ID, title: 'Matching session', status: 'active' }),
      makeHostSession({
        id: OTHER_SESSION_ID,
        questionnaireId: OTHER_QUESTIONNAIRE_ID,
        sessionCode: 'ZZZZ22',
        title: 'Unrelated session',
        status: 'completed',
      }),
    ]);
    renderDashboard();

    await screen.findByText('Team retro — quick round');
    const cards = screen.getAllByTestId('questionnaire-card');
    const firstCard = cards.find((card) => within(card).queryByText('Team retro — quick round'))!;
    await user.click(within(firstCard).getByRole('button', { name: /sessions/i }));

    expect(
      await screen.findByRole('heading', { name: 'Sessions — Team retro — quick round' }),
    ).toBeInTheDocument();
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Matching session')).toBeInTheDocument();
    expect(within(dialog).queryByText('Unrelated session')).not.toBeInTheDocument();
    // "Other questionnaire" has no sessions of its own.
    expect(within(dialog).queryByRole('list')).not.toBeNull();
  });

  it('shows an empty message in the sessions modal when none exist yet', async () => {
    const user = userEvent.setup();
    mockedListSessions.mockResolvedValue([]);
    renderDashboard();

    await screen.findByText('Team retro — quick round');
    await user.click(screen.getByRole('button', { name: /sessions/i }));
    expect(
      await screen.findByText(/No sessions yet for this questionnaire/i),
    ).toBeInTheDocument();
  });

  it('renders recent sessions with status-appropriate links', async () => {
    mockedListQuestionnaires.mockResolvedValue([]);
    mockedListSessions.mockResolvedValue([
      makeHostSession({
        id: SESSION_ID,
        title: 'Live now session',
        status: 'active',
        totalQuestions: 3,
        currentQuestionOrder: 2,
      }),
      makeHostSession({
        id: OTHER_SESSION_ID,
        sessionCode: 'ZZZZ22',
        title: 'Finished session',
        status: 'completed',
        totalQuestions: 4,
        currentQuestionOrder: 5,
      }),
    ]);
    renderDashboard();

    expect(await screen.findByText('Live now session')).toBeInTheDocument();
    const liveRow = screen.getByText('Live now session').closest('li')!;
    expect(within(liveRow).getByText('1 / 3 questions answered')).toBeInTheDocument();
    expect(within(liveRow).getByRole('link', { name: /open session/i })).toHaveAttribute(
      'href',
      `/sessions/${SESSION_ID}/host`,
    );

    const finishedRow = screen.getByText('Finished session').closest('li')!;
    expect(within(finishedRow).getByText('4 / 4 questions answered')).toBeInTheDocument();
    expect(within(finishedRow).getByRole('link', { name: /view results/i })).toHaveAttribute(
      'href',
      `/sessions/${OTHER_SESSION_ID}/results`,
    );
  });
});
