import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/common/ToastProvider';
import { useAuth } from '@/hooks/useAuth';
import { SettingsPage } from '@/pages/SettingsPage';
import { PROFILE, makeAuth } from './test-utils';

vi.mock('@/hooks/useAuth', () => ({ useAuth: vi.fn() }));

const mockedUseAuth = vi.mocked(useAuth);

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

const hostUser = { email: 'host@example.com', id: PROFILE.id } as never;

beforeEach(() => {
  vi.clearAllMocks();
});

describe('SettingsPage profile', () => {
  it('mirrors the profile display name and enables saving only when edited', async () => {
    const user = userEvent.setup();
    const auth = makeAuth({ profile: PROFILE, user: hostUser });
    renderSettings(auth);

    expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument();
    const nameInput = screen.getByLabelText(/display name/i);
    expect(nameInput).toHaveValue('Avery Host');
    const saveButton = screen.getByRole('button', { name: /save display name/i });
    expect(saveButton).toBeDisabled();

    const emailInput = screen.getByLabelText(/email/i);
    expect(emailInput).toHaveValue('host@example.com');
    expect(emailInput).toHaveAttribute('readonly');

    await user.clear(nameInput);
    await user.type(nameInput, '  Avery Chen  ');
    expect(saveButton).toBeEnabled();

    await user.click(saveButton);
    await waitFor(() => expect(auth.updateDisplayName).toHaveBeenCalledWith('Avery Chen'));
    expect(await screen.findByText('Display name updated.')).toBeInTheDocument();
  });

  it('validates an empty display name before calling the API', async () => {
    const user = userEvent.setup();
    const auth = makeAuth({ profile: PROFILE, user: hostUser });
    renderSettings(auth);

    const nameInput = screen.getByLabelText(/display name/i);
    await user.clear(nameInput);
    await user.click(screen.getByRole('button', { name: /save display name/i }));

    expect(screen.getByText('Please enter a display name.')).toBeInTheDocument();
    expect(auth.updateDisplayName).not.toHaveBeenCalled();
  });

  it('surfaces update failures as form error and toast', async () => {
    const user = userEvent.setup();
    const auth = makeAuth({ profile: PROFILE, user: hostUser });
    vi.mocked(auth.updateDisplayName).mockRejectedValue(new Error('Update failed'));
    renderSettings(auth);

    const nameInput = screen.getByLabelText(/display name/i);
    await user.clear(nameInput);
    await user.type(nameInput, 'Avery Chen');
    await user.click(screen.getByRole('button', { name: /save display name/i }));

    const messages = await screen.findAllByText("We couldn't update your display name. Please try again.");
    expect(messages.length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /save display name/i })).toBeEnabled();
  });
});

describe('SettingsPage password and sign out', () => {
  it('validates password confirmation locally', async () => {
    const user = userEvent.setup();
    const auth = makeAuth({ profile: PROFILE, user: hostUser });
    renderSettings(auth);

    await user.type(screen.getByLabelText(/^new password$/i), 'password123');
    await user.type(screen.getByLabelText(/confirm new password/i), 'password124');
    await user.click(screen.getByRole('button', { name: /update password/i }));

    expect(screen.getByText('Passwords do not match.')).toBeInTheDocument();
    expect(auth.updatePassword).not.toHaveBeenCalled();
  });

  it('updates the password and clears the fields', async () => {
    const user = userEvent.setup();
    const auth = makeAuth({ profile: PROFILE, user: hostUser });
    renderSettings(auth);

    const newPassword = screen.getByLabelText(/^new password$/i);
    const confirmPassword = screen.getByLabelText(/confirm new password/i);
    await user.type(newPassword, 'newpassword123');
    await user.type(confirmPassword, 'newpassword123');
    await user.click(screen.getByRole('button', { name: /update password/i }));

    await waitFor(() => expect(auth.updatePassword).toHaveBeenCalledWith('newpassword123'));
    expect(await screen.findByText('Your password has been updated.')).toBeInTheDocument();
    expect(newPassword).toHaveValue('');
    expect(confirmPassword).toHaveValue('');
  });

  it('surfaces password update failures without clearing the fields', async () => {
    const user = userEvent.setup();
    const auth = makeAuth({ profile: PROFILE, user: hostUser });
    vi.mocked(auth.updatePassword).mockRejectedValue(new Error('Weak password'));
    renderSettings(auth);

    const newPassword = screen.getByLabelText(/^new password$/i);
    await user.type(newPassword, 'newpassword123');
    await user.type(screen.getByLabelText(/confirm new password/i), 'newpassword123');
    await user.click(screen.getByRole('button', { name: /update password/i }));

    const messages = await screen.findAllByText("We couldn't update your password. Please try again.");
    expect(messages.length).toBeGreaterThan(0);
    expect(newPassword).toHaveValue('newpassword123');
  });

  it('signs out and returns to the home page', async () => {
    const user = userEvent.setup();
    const auth = makeAuth({ profile: PROFILE, user: hostUser });
    renderSettings(auth);

    await user.click(screen.getAllByRole('button', { name: /sign out/i })[0]!);
    await waitFor(() => expect(auth.signOut).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Home probe')).toBeInTheDocument();
  });
});
