import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/common/ToastProvider';
import { useAuth } from '@/hooks/useAuth';
import { SettingsPage } from '@/pages/SettingsPage';
import { adminListUsers, adminSetUserRole } from '@/services/inspection.service';
import type { TeamUser } from '@/types/inspection';
import { PROFILE, makeAuth } from './test-utils';

vi.mock('@/hooks/useAuth', () => ({ useAuth: vi.fn() }));
vi.mock('@/services/inspection.service', () => ({
  adminListUsers: vi.fn(),
  adminSetUserRole: vi.fn(),
}));

const mockedUseAuth = vi.mocked(useAuth);
const mockedListUsers = vi.mocked(adminListUsers);
const mockedSetRole = vi.mocked(adminSetUserRole);

const INSPECTOR: TeamUser = {
  id: '88888888-8888-4888-8888-888888888888',
  display_name: 'Ivan Inspector',
  role: 'inspector',
  created_at: '2026-12-20T10:00:00.000Z',
  updated_at: '2026-12-20T10:00:00.000Z',
};

function renderSettings(auth = makeAuth({ profile: PROFILE })) {
  mockedUseAuth.mockReturnValue(auth);
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={['/settings']}>
        <Routes>
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/" element={<div>Home probe</div>} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedListUsers.mockResolvedValue([INSPECTOR]);
  mockedSetRole.mockImplementation(async (id, role) => ({
    ...INSPECTOR,
    id,
    role,
  }));
});

describe('SettingsPage profile', () => {
  it('shows only the display name (no email or password) and saves edits', async () => {
    const user = userEvent.setup();
    const auth = makeAuth({ profile: PROFILE });
    renderSettings(auth);

    expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument();
    const nameInput = screen.getByLabelText(/display name/i);
    expect(nameInput).toHaveValue('Avery Host');
    expect(screen.queryByLabelText(/email/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/password/i)).not.toBeInTheDocument();

    const saveButton = screen.getByRole('button', { name: /save display name/i });
    expect(saveButton).toBeDisabled();

    await user.clear(nameInput);
    await user.type(nameInput, '  Avery Chen  ');
    expect(saveButton).toBeEnabled();

    await user.click(saveButton);
    await waitFor(() => expect(auth.updateDisplayName).toHaveBeenCalledWith('Avery Chen'));
    expect(await screen.findByText('Display name updated.')).toBeInTheDocument();
  });

  it('validates an empty display name before calling the API', async () => {
    const user = userEvent.setup();
    const auth = makeAuth({ profile: PROFILE });
    renderSettings(auth);

    const nameInput = screen.getByLabelText(/display name/i);
    await user.clear(nameInput);
    await user.click(screen.getByRole('button', { name: /save display name/i }));

    expect(screen.getByText('Please enter a display name.')).toBeInTheDocument();
    expect(auth.updateDisplayName).not.toHaveBeenCalled();
  });

  it('surfaces update failures as form error and toast', async () => {
    const user = userEvent.setup();
    const auth = makeAuth({ profile: PROFILE });
    vi.mocked(auth.updateDisplayName).mockRejectedValue(new Error('Update failed'));
    renderSettings(auth);

    const nameInput = screen.getByLabelText(/display name/i);
    await user.clear(nameInput);
    await user.type(nameInput, 'Avery Chen');
    await user.click(screen.getByRole('button', { name: /save display name/i }));

    const messages = await screen.findAllByText(
      "We couldn't update your display name. Please try again.",
    );
    expect(messages.length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /save display name/i })).toBeEnabled();
  });
});

describe('SettingsPage edit & read access', () => {
  it('lets an admin switch a team member between edit and read access', async () => {
    const user = userEvent.setup();
    renderSettings(makeAuth({ profile: PROFILE, role: 'admin', isAdmin: true, canEdit: true }));

    expect(await screen.findByText('Ivan Inspector')).toBeInTheDocument();
    expect(mockedListUsers).toHaveBeenCalledTimes(1);

    const group = screen.getByRole('group', { name: 'Access for Ivan Inspector' });
    const editButton = within(group).getByRole('button', { name: /edit access/i });
    const readButton = within(group).getByRole('button', { name: /read access/i });
    expect(editButton).toHaveAttribute('aria-pressed', 'true');
    expect(readButton).toHaveAttribute('aria-pressed', 'false');

    await user.click(readButton);
    await waitFor(() => expect(mockedSetRole).toHaveBeenCalledWith(INSPECTOR.id, 'viewer'));
    expect(await screen.findByText('Ivan Inspector now has read access.')).toBeInTheDocument();
    expect(
      within(group).getByRole('button', { name: /read access/i }),
    ).toHaveAttribute('aria-pressed', 'true');

    await user.click(within(group).getByRole('button', { name: /edit access/i }));
    await waitFor(() => expect(mockedSetRole).toHaveBeenCalledWith(INSPECTOR.id, 'inspector'));
  });

  it('shows current access to non-admin users without loading team management', async () => {
    renderSettings(
      makeAuth({ profile: PROFILE, role: 'viewer', isAdmin: false, canEdit: false }),
    );

    expect(screen.getByText(/currently has Read access/i)).toBeInTheDocument();
    expect(screen.queryByText('Team access')).not.toBeInTheDocument();
    expect(mockedListUsers).not.toHaveBeenCalled();
  });

  it('signs out and returns to the home page', async () => {
    const user = userEvent.setup();
    const auth = makeAuth({ profile: PROFILE });
    renderSettings(auth);

    await user.click(screen.getByRole('button', { name: /sign out/i }));
    await waitFor(() => expect(auth.signOut).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Home probe')).toBeInTheDocument();
  });
});
