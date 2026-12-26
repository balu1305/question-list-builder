import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/common/ToastProvider';
import { AppError } from '@/lib/errors';
import { QuestionnaireEditorPage } from '@/pages/QuestionnaireEditorPage';
import { getQuestionnaire, saveQuestionnaire } from '@/services/questionnaire.service';
import type { Questionnaire } from '@/types/questionnaire';
import { QUESTIONNAIRE_ID } from './test-utils';

vi.mock('@/services/questionnaire.service', () => ({
  getQuestionnaire: vi.fn(),
  saveQuestionnaire: vi.fn(),
}));

const SAVED_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const mockedGetQuestionnaire = vi.mocked(getQuestionnaire);
const mockedSave = vi.mocked(saveQuestionnaire);

const loadedQuestionnaire: Questionnaire = {
  id: QUESTIONNAIRE_ID,
  title: 'Team retro',
  description: 'A short retro for the sprint.',
  questions: [
    {
      id: 'q-one',
      question_text: 'What went well?',
      helper_text: 'Keep it short.',
      display_order: 1,
    },
    {
      id: 'q-two',
      question_text: 'What can improve?',
      helper_text: null,
      display_order: 2,
    },
  ],
  createdAt: '2026-12-20T10:00:00.000Z',
  updatedAt: '2026-12-22T10:00:00.000Z',
  liveSessionCount: 2,
};

function renderCreate() {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={['/questionnaires/new']}>
        <Routes>
          <Route path="/questionnaires/new" element={<QuestionnaireEditorPage mode="create" />} />
          <Route path="/questionnaires/:id/edit" element={<div>Edit page probe</div>} />
          <Route path="/dashboard" element={<div>Dashboard probe</div>} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
}

function renderEdit() {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[`/questionnaires/${QUESTIONNAIRE_ID}/edit`]}>
        <Routes>
          <Route path="/questionnaires/:id/edit" element={<QuestionnaireEditorPage mode="edit" />} />
          <Route path="/questionnaires/:id" element={<div>Detail page probe</div>} />
          <Route path="/dashboard" element={<div>Dashboard probe</div>} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
}

function questionTextareas(): HTMLTextAreaElement[] {
  return screen.getAllByLabelText(/^question text$/i) as HTMLTextAreaElement[];
}

/** The page renders matching actions in both the header and the mobile footer. */
function saveButtons(name: RegExp): HTMLElement[] {
  return screen.getAllByRole('button', { name });
}

function cancelButtons(): HTMLElement[] {
  return screen.getAllByRole('button', { name: /^cancel$/i });
}

/** Flush the deferred create-mode reset effect before interacting. */
async function settleCreateForm(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedGetQuestionnaire.mockResolvedValue(loadedQuestionnaire);
  mockedSave.mockResolvedValue({ ok: true, questionnaire_id: SAVED_ID });
});

describe('QuestionnaireEditorPage create mode', () => {
  it('starts with one blank question and is not dirty until edited', () => {
    renderCreate();
    expect(screen.getByRole('heading', { name: 'New questionnaire' })).toBeInTheDocument();
    expect(screen.getByLabelText(/^title$/i)).toHaveValue('');
    expect(questionTextareas()).toHaveLength(1);
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
    expect(mockedGetQuestionnaire).not.toHaveBeenCalled();
  });

  it('blocks saving an empty questionnaire and lists focusable errors', async () => {
    const user = userEvent.setup();
    renderCreate();
    await settleCreateForm();
    await user.click(saveButtons(/save questionnaire/i)[0]!);

    expect(mockedSave).not.toHaveBeenCalled();
    expect(screen.getByText('Please fix the following before saving:')).toBeInTheDocument();
    expect(screen.getByText('Question 1: Question text is required.')).toBeInTheDocument();
    const titleErrorButtons = screen.getAllByRole('button', { name: 'A title is required.' });
    expect(titleErrorButtons.length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('A title is required.').length).toBeGreaterThanOrEqual(1);
  });

  it('adds, reorders, and deletes questions', async () => {
    const user = userEvent.setup();
    renderCreate();
    await settleCreateForm();

    await user.type(questionTextareas()[0]!, 'First question');
    await user.click(screen.getByRole('button', { name: /add question/i }));
    await user.type(questionTextareas()[1]!, 'Second question');
    expect(screen.getByText(/^2 questions/)).toBeInTheDocument();

    // Move second up to first
    await user.click(screen.getByRole('button', { name: 'Move question 2 up' }));
    expect(questionTextareas().map((el) => el.value)).toEqual(['Second question', 'First question']);

    // Move first down back to second
    await user.click(screen.getByRole('button', { name: 'Move question 1 down' }));
    expect(questionTextareas().map((el) => el.value)).toEqual(['First question', 'Second question']);

    // Delete first; remaining question becomes #1
    await user.click(screen.getByRole('button', { name: 'Delete question 1' }));
    expect(questionTextareas().map((el) => el.value)).toEqual(['Second question']);
    expect(screen.queryByRole('button', { name: 'Move question 1 up' })).toBeDisabled();
  });

  it('allows deleting all questions but blocks saving with a clear error', async () => {
    const user = userEvent.setup();
    renderCreate();
    await settleCreateForm();
    await user.click(screen.getByRole('button', { name: 'Delete question 1' }));
    expect(screen.getByText('No questions yet')).toBeInTheDocument();
    await user.type(screen.getByLabelText(/^title$/i), 'Empty draft');
    await user.click(saveButtons(/save questionnaire/i)[0]!);
    expect(screen.getByText('Add at least one question before saving.')).toBeInTheDocument();
    expect(mockedSave).not.toHaveBeenCalled();
  });

  it('validates question length limits in the error summary', async () => {
    const user = userEvent.setup();
    renderCreate();
    await settleCreateForm();
    await user.type(screen.getByLabelText(/^title$/i), 'Long question');
    const textarea = questionTextareas()[0]!;
    await user.click(textarea);
    await user.paste('a'.repeat(501));
    await user.click(saveButtons(/save questionnaire/i)[0]!);
    expect(
      screen.getByText('Question 1: Question text must be 500 characters or fewer.'),
    ).toBeInTheDocument();
    expect(mockedSave).not.toHaveBeenCalled();
  });

  it('normalizes, saves, and navigates to the edit route after creating', async () => {
    const user = userEvent.setup();
    renderCreate();
    await settleCreateForm();

    await user.type(screen.getByLabelText(/^title$/i), '  Team retro  ');
    await user.type(screen.getByLabelText(/^description/i), '  A quick round  ');
    await user.type(questionTextareas()[0]!, '  What went well?  ');
    await user.type(screen.getAllByLabelText(/^helper text/i)[0]!, '  Keep it short. ');
    await user.click(screen.getByRole('button', { name: /add question/i }));
    await user.type(questionTextareas()[1]!, 'What can improve?');

    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    await user.click(saveButtons(/save questionnaire/i)[0]!);

    await waitFor(() =>
      expect(mockedSave).toHaveBeenCalledWith(null, {
        title: 'Team retro',
        description: 'A quick round',
        questions: [
          { question_text: 'What went well?', helper_text: 'Keep it short.' },
          { question_text: 'What can improve?', helper_text: null },
        ],
      }),
    );
    expect(await screen.findByText('Edit page probe')).toBeInTheDocument();
  });

  it('opens a read-only preview with untrimmed draft content', async () => {
    const user = userEvent.setup();
    renderCreate();
    await settleCreateForm();
    await user.type(screen.getByLabelText(/^title$/i), 'Draft title');
    await user.type(questionTextareas()[0]!, 'Draft question');
    await user.click(screen.getByRole('button', { name: /^preview$/i }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Questionnaire preview' })).toBeInTheDocument();
    expect(within(dialog).getByRole('heading', { name: 'Draft title' })).toBeInTheDocument();
    expect(within(dialog).getByText('Draft question')).toBeInTheDocument();
    expect(within(dialog).getByText('No description provided.')).toBeInTheDocument();
    expect(within(dialog).getByText('1 question')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /back to editing/i }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('confirms before discarding dirty changes and respects keep editing', async () => {
    const user = userEvent.setup();
    renderCreate();
    await settleCreateForm();
    await user.type(screen.getByLabelText(/^title$/i), 'Dirty title');

    await user.click(cancelButtons()[0]!);
    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Discard unsaved changes?' })).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /keep editing/i }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByLabelText(/^title$/i)).toHaveValue('Dirty title');

    await user.click(cancelButtons()[0]!);
    dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /discard changes/i }));
    expect(await screen.findByText('Dashboard probe')).toBeInTheDocument();
  });

  it('navigates back immediately from a clean form', async () => {
    const user = userEvent.setup();
    renderCreate();
    await settleCreateForm();
    await user.click(cancelButtons()[0]!);
    expect(await screen.findByText('Dashboard probe')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('registers beforeunload only while dirty', async () => {
    const user = userEvent.setup();
    renderCreate();
    await settleCreateForm();

    const cleanEvent = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(cleanEvent);
    expect(cleanEvent.defaultPrevented).toBe(false);

    await user.type(screen.getByLabelText(/^title$/i), 'Dirty');
    const dirtyEvent = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(dirtyEvent);
    expect(dirtyEvent.defaultPrevented).toBe(true);
  });

  it('shows save failures as an error alert and toast, staying on the form', async () => {
    const user = userEvent.setup();
    mockedSave.mockRejectedValue(new AppError('request_failed', 'Could not save right now.'));
    renderCreate();
    await settleCreateForm();
    await user.type(screen.getByLabelText(/^title$/i), 'Title');
    await user.type(questionTextareas()[0]!, 'Question?');
    await user.click(saveButtons(/save questionnaire/i)[0]!);

    const messages = await screen.findAllByText('Could not save right now.');
    expect(messages.length).toBeGreaterThan(0);
    expect(screen.getByLabelText(/^title$/i)).toHaveValue('Title');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    expect(mockedSave).toHaveBeenCalledTimes(1);
  });
});

describe('QuestionnaireEditorPage edit mode', () => {
  it('loads the questionnaire, shows live-session notice, and only enables save when dirty', async () => {
    const user = userEvent.setup();
    renderEdit();

    expect(await screen.findByRole('heading', { name: 'Edit questionnaire' })).toBeInTheDocument();
    expect(mockedGetQuestionnaire).toHaveBeenCalledWith(QUESTIONNAIRE_ID);
    expect(screen.getByLabelText(/^title$/i)).toHaveValue('Team retro');
    expect(screen.getByLabelText(/^description/i)).toHaveValue('A short retro for the sprint.');
    expect(questionTextareas().map((el) => el.value)).toEqual([
      'What went well?',
      'What can improve?',
    ]);
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
    const save = saveButtons(/save changes/i)[0]!;
    expect(save).toBeDisabled();

    expect(
      screen.getByText(/This questionnaire is being used by 2 live sessions/i),
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText(/^title$/i), ' v2');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    expect(save).toBeEnabled();
  });

  it('saves changes in place, shows saved state, and disables save again', async () => {
    const user = userEvent.setup();
    renderEdit();
    await screen.findByRole('heading', { name: 'Edit questionnaire' });

    const title = screen.getByLabelText(/^title$/i);
    await user.clear(title);
    await user.type(title, '  Team retro v2  ');
    await user.click(saveButtons(/save changes/i)[0]!);

    await waitFor(() =>
      expect(mockedSave).toHaveBeenCalledWith(QUESTIONNAIRE_ID, {
        title: 'Team retro v2',
        description: 'A short retro for the sprint.',
        questions: [
          { question_text: 'What went well?', helper_text: 'Keep it short.' },
          { question_text: 'What can improve?', helper_text: null },
        ],
      }),
    );
    expect(await screen.findByText('Changes saved.')).toBeInTheDocument();
    expect(screen.getByText('All changes saved')).toBeInTheDocument();
    expect(title).toHaveValue('Team retro v2');
    expect(screen.queryByText('Detail page probe')).not.toBeInTheDocument();
    expect(saveButtons(/save changes/i)[0]!).toBeDisabled();
  });

  it('shows a not-found state when the questionnaire does not exist', async () => {
    mockedGetQuestionnaire.mockResolvedValue(null);
    renderEdit();
    expect(await screen.findByText('Questionnaire not found')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /back to dashboard/i })).toHaveAttribute(
      'href',
      '/dashboard',
    );
  });

  it('shows a load error with retry that recovers', async () => {
    const user = userEvent.setup();
    mockedGetQuestionnaire
      .mockRejectedValueOnce(new AppError('request_failed', 'Load failed.'))
      .mockResolvedValueOnce(loadedQuestionnaire);
    renderEdit();

    expect(await screen.findByText('Load failed.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByRole('heading', { name: 'Edit questionnaire' })).toBeInTheDocument();
    expect(mockedGetQuestionnaire).toHaveBeenCalledTimes(2);
  });

  it('navigates back to the detail page when cancelling a clean edit', async () => {
    const user = userEvent.setup();
    renderEdit();
    await screen.findByRole('heading', { name: 'Edit questionnaire' });
    await user.click(cancelButtons()[0]!);
    expect(await screen.findByText('Detail page probe')).toBeInTheDocument();
  });

  it('exposes a keyboard-focusable drag handle alongside the arrow buttons', async () => {
    renderEdit();
    await screen.findByRole('heading', { name: 'Edit questionnaire' });

    const handle = screen.getByRole('button', { name: 'Drag to reorder question 1' });
    expect(handle).toHaveAttribute('aria-roledescription', 'sortable');
    expect(handle).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('button', { name: 'Drag to reorder question 2' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Move question 1 up' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move question 2 down' })).toBeDisabled();
  });
});
