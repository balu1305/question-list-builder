import type { ReactElement, ReactNode } from 'react';
import { render } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi } from 'vitest';
import type { AuthContextValue } from '@/app/providers/auth-context';
import { ToastProvider } from '@/components/common/ToastProvider';
import type { ProfileRow } from '@/types/database';
import type {
  CurrentQuestion,
  SessionHistoryItem,
  SessionInfo,
  SessionParticipant,
  SessionState,
} from '@/types/session';

export const SESSION_ID = '11111111-1111-4111-8111-111111111111';
export const PARTICIPANT_ID = '22222222-2222-4222-8222-222222222222';
export const OTHER_PARTICIPANT_ID = '33333333-3333-4333-8333-333333333333';
export const QUESTION_ID = '44444444-4444-4444-8444-444444444444';
export const NEXT_QUESTION_ID = '55555555-5555-4555-8555-555555555555';
export const QUESTIONNAIRE_ID = '66666666-6666-4666-8666-666666666666';
export const HOST_USER_ID = '77777777-7777-4777-8777-777777777777';
export const SESSION_CODE = 'K7MPQ2';
export const CREDENTIAL = 'a'.repeat(64);

export const PROFILE: ProfileRow = {
  id: HOST_USER_ID,
  display_name: 'Avery Host',
  role: 'admin',
  created_at: '2026-12-20T10:00:00.000Z',
  updated_at: '2026-12-20T10:00:00.000Z',
};

/** Builds a complete mocked auth context for page tests. */
export function makeAuth(overrides: Partial<AuthContextValue> = {}): AuthContextValue {
  return {
    session: null,
    user: null,
    profile: null,
    loading: false,
    isHost: true,
    isAnonymous: false,
    role: 'admin',
    isAdmin: true,
    canEdit: true,
    isPasswordRecovery: false,
    signIn: vi.fn().mockResolvedValue(undefined),
    signUp: vi.fn().mockResolvedValue({ needsEmailConfirmation: false }),
    signOut: vi.fn().mockResolvedValue(undefined),
    requestPasswordReset: vi.fn().mockResolvedValue(undefined),
    updatePassword: vi.fn().mockResolvedValue(undefined),
    updateDisplayName: vi.fn().mockResolvedValue(undefined),
    refreshProfile: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

export function makeSessionInfo(overrides: Partial<SessionInfo> = {}): SessionInfo {
  return {
    id: SESSION_ID,
    questionnaire_id: QUESTIONNAIRE_ID,
    session_code: SESSION_CODE,
    title: 'Team retro — quick round',
    questionnaire_title: 'Team retro',
    status: 'active',
    current_question_order: 1,
    total_questions: 3,
    state_version: 3,
    started_at: '2026-12-26T11:55:00.000Z',
    completed_at: null,
    created_at: '2026-12-26T11:50:00.000Z',
    updated_at: '2026-12-26T12:00:00.000Z',
    is_host: false,
    participant_count: 3,
    answered_count: 0,
    ...overrides,
  };
}

export function makeCurrentQuestion(overrides: Partial<CurrentQuestion> = {}): CurrentQuestion {
  return {
    id: QUESTION_ID,
    display_order: 1,
    question_number: 1,
    question_text: 'What went well this sprint?',
    helper_text: 'One thing that made the team faster.',
    total_questions: 3,
    ...overrides,
  };
}

export function makeHistoryItem(overrides: Partial<SessionHistoryItem> = {}): SessionHistoryItem {
  return {
    id: '88888888-8888-4888-8888-888888888888',
    session_question_id: QUESTION_ID,
    question_order: 1,
    question_text: 'What went well this sprint?',
    helper_text: 'One thing that made the team faster.',
    answer_text: 'Pairing on the tricky migration.',
    participant_id: OTHER_PARTICIPANT_ID,
    participant_name: 'Maya Patel',
    submitted_at: '2026-12-26T11:58:00.000Z',
    ...overrides,
  };
}

export function makeParticipant(
  overrides: Partial<SessionParticipant> = {},
): SessionParticipant {
  return {
    id: PARTICIPANT_ID,
    display_name: 'Sam Rivera',
    joined_at: '2026-12-26T11:52:00.000Z',
    last_seen_at: '2026-12-26T11:59:00.000Z',
    ...overrides,
  };
}

export function makeSessionState(
  overrides: {
    session?: Partial<SessionInfo>;
    current_question?: CurrentQuestion | null;
    history?: SessionHistoryItem[];
    participants?: SessionParticipant[] | null;
    server_time?: string;
  } = {},
): SessionState {
  const session = makeSessionInfo(overrides.session);
  const current_question =
    overrides.current_question === undefined
      ? makeCurrentQuestion({
          display_order: session.current_question_order,
          question_number: session.current_question_order,
          total_questions: session.total_questions,
        })
      : overrides.current_question;

  return {
    ok: true,
    session,
    current_question,
    history: overrides.history ?? [],
    participants: overrides.participants === undefined ? [] : overrides.participants,
    server_time: overrides.server_time ?? '2026-12-26T12:00:00.000Z',
  };
}

/**
 * Renders a component inside the ToastProvider and MemoryRouter. Pass `path`
 * (and a matching `route`) for pages that read `useParams`.
 */
export function renderWithProviders(
  ui: ReactNode,
  options: { route?: string; path?: string } = {},
): ReturnType<typeof render> {
  const { route = '/', path } = options;
  const tree: ReactElement = (
    <ToastProvider>
      <MemoryRouter initialEntries={[route]}>
        {path ? (
          <Routes>
            <Route path={path} element={ui} />
            <Route path="*" element={<div>Unmatched test route</div>} />
          </Routes>
        ) : (
          <>{ui}</>
        )}
      </MemoryRouter>
    </ToastProvider>
  );
  return render(tree);
}
