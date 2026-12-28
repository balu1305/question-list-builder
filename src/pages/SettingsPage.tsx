import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { KeyRound, LogOut, Mail, Save, UserRound } from 'lucide-react';
import { Alert } from '@/components/common/Alert';
import { Avatar } from '@/components/common/Avatar';
import { Button } from '@/components/common/Button';
import { Card } from '@/components/common/Card';
import { FormField } from '@/components/common/FormField';
import { Input } from '@/components/common/Input';
import { useToast } from '@/components/common/toast-context';
import { useAuth } from '@/hooks/useAuth';
import { APP_NAME, LIMITS } from '@/lib/constants';
import { getErrorMessage } from '@/lib/errors';
import { validateProfileName, validateResetPassword } from '@/lib/validators';

export function SettingsPage() {
  const { user, profile, updateDisplayName, updatePassword, signOut } = useAuth();
  const navigate = useNavigate();
  const { success: toastSuccess, error: toastError } = useToast();

  const metadataName =
    typeof user?.user_metadata?.display_name === 'string' ? user.user_metadata.display_name : '';
  const fallbackName = profile?.display_name || metadataName || '';

  // `null` means "untouched — mirror the loaded profile". Once the host types,
  // their input is kept until saved or the profile catches up.
  const [nameInput, setNameInput] = useState<string | null>(null);
  const name = nameInput ?? fallbackName;
  const nameDirty = nameInput !== null && nameInput !== fallbackName;
  const [nameError, setNameError] = useState<string | null>(null);
  const [nameFormError, setNameFormError] = useState<string | null>(null);
  const [savingName, setSavingName] = useState(false);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordErrors, setPasswordErrors] = useState<{
    password?: string;
    confirmPassword?: string;
  }>({});
  const [passwordFormError, setPasswordFormError] = useState<string | null>(null);
  const [passwordUpdated, setPasswordUpdated] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  const [signingOut, setSigningOut] = useState(false);

  const handleSaveName = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (savingName) return;
    setNameFormError(null);
    const validation = validateProfileName(name);
    if (validation.error) {
      setNameError(validation.error);
      return;
    }
    setNameError(null);
    setSavingName(true);
    try {
      await updateDisplayName(validation.value);
      setNameInput(null);
      toastSuccess('Display name updated.');
    } catch (caught) {
      const message = getErrorMessage(
        caught,
        "We couldn't update your display name. Please try again.",
      );
      setNameFormError(message);
      toastError(message);
    } finally {
      setSavingName(false);
    }
  };

  const handleSavePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (savingPassword) return;
    setPasswordFormError(null);
    setPasswordUpdated(false);
    const validation = validateResetPassword({ password, confirmPassword });
    if (!validation.valid) {
      setPasswordErrors(validation.errors);
      return;
    }
    setPasswordErrors({});
    setSavingPassword(true);
    try {
      await updatePassword(password);
      setPassword('');
      setConfirmPassword('');
      setPasswordUpdated(true);
      toastSuccess('Password updated.');
    } catch (caught) {
      const message = getErrorMessage(
        caught,
        "We couldn't update your password. Please try again.",
      );
      setPasswordFormError(message);
      toastError(message);
    } finally {
      setSavingPassword(false);
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
    } catch {
      // AuthProvider clears local auth state even when the request fails.
    } finally {
      setSigningOut(false);
      navigate('/', { replace: true });
    }
  };

  const email = user?.email ?? '';
  const previewName = name.trim() || fallbackName || 'Inspector';

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">Account</p>
        <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
          Settings
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600">
          Manage how you appear on inspection updates and how you sign in to {APP_NAME}.
        </p>
      </div>

      {/* Profile */}
      <Card className="p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
            <UserRound className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-base font-semibold tracking-tight text-slate-900">Profile</h2>
            <p className="mt-1 text-sm text-slate-500">
              Your display name is recorded as the last-updated-by user on checkpoints and in activity history.
            </p>
          </div>
        </div>

        <form onSubmit={(event) => void handleSaveName(event)} noValidate className="mt-5 space-y-5">
          {nameFormError ? <Alert tone="error">{nameFormError}</Alert> : null}

          <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3">
            <Avatar name={previewName} size="lg" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 break-words">{previewName}</p>
              <p className="text-xs text-slate-500">Profile preview</p>
            </div>
          </div>

          <FormField
            label="Display name"
            htmlFor="settings-display-name"
            error={nameError}
            hint={`Up to ${LIMITS.profileName} characters.`}
          >
            <Input
              id="settings-display-name"
              name="display-name"
              type="text"
              autoComplete="name"
              value={name}
              onChange={(event) => {
                setNameInput(event.target.value);
                if (nameError) setNameError(null);
              }}
              invalid={Boolean(nameError)}
              aria-describedby={nameError ? 'settings-display-name-error' : 'settings-display-name-hint'}
              disabled={savingName}
            />
          </FormField>

          <FormField label="Email" htmlFor="settings-email" hint="Your sign-in email can't be changed here.">
            <div className="relative">
              <Mail
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <Input
                id="settings-email"
                name="email"
                type="email"
                readOnly
                value={email}
                className="bg-slate-50 pl-9 text-slate-600"
                aria-describedby="settings-email-hint"
              />
            </div>
          </FormField>

          <div className="flex justify-end">
            <Button
              type="submit"
              loading={savingName}
              loadingText="Saving…"
              leftIcon={<Save className="h-4 w-4" aria-hidden="true" />}
              disabled={!nameDirty || savingName}
            >
              Save display name
            </Button>
          </div>
        </form>
      </Card>

      {/* Password */}
      <Card className="p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
            <KeyRound className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-base font-semibold tracking-tight text-slate-900">Password</h2>
            <p className="mt-1 text-sm text-slate-500">
              Choose a new password for your team account. You&apos;ll stay signed in on this
              device.
            </p>
          </div>
        </div>

        <form
          onSubmit={(event) => void handleSavePassword(event)}
          noValidate
          className="mt-5 space-y-5"
        >
          {passwordFormError ? <Alert tone="error">{passwordFormError}</Alert> : null}
          {passwordUpdated ? <Alert tone="success">Your password has been updated.</Alert> : null}

          <FormField
            label="New password"
            htmlFor="settings-new-password"
            error={passwordErrors.password}
            hint={`At least ${LIMITS.passwordMin} characters.`}
          >
            <Input
              id="settings-new-password"
              name="new-password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                setPasswordUpdated(false);
                if (passwordErrors.password) {
                  setPasswordErrors((current) => ({ ...current, password: undefined }));
                }
              }}
              invalid={Boolean(passwordErrors.password)}
              aria-describedby={
                passwordErrors.password
                  ? 'settings-new-password-error'
                  : 'settings-new-password-hint'
              }
              disabled={savingPassword}
            />
          </FormField>

          <FormField
            label="Confirm new password"
            htmlFor="settings-confirm-password"
            error={passwordErrors.confirmPassword}
          >
            <Input
              id="settings-confirm-password"
              name="confirm-new-password"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => {
                setConfirmPassword(event.target.value);
                setPasswordUpdated(false);
                if (passwordErrors.confirmPassword) {
                  setPasswordErrors((current) => ({ ...current, confirmPassword: undefined }));
                }
              }}
              invalid={Boolean(passwordErrors.confirmPassword)}
              aria-describedby={
                passwordErrors.confirmPassword
                  ? 'settings-confirm-password-error'
                  : undefined
              }
              disabled={savingPassword}
            />
          </FormField>

          <div className="flex justify-end">
            <Button
              type="submit"
              loading={savingPassword}
              loadingText="Updating…"
              leftIcon={<KeyRound className="h-4 w-4" aria-hidden="true" />}
              disabled={savingPassword}
            >
              Update password
            </Button>
          </div>
        </form>
      </Card>

      {/* Sign out */}
      <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="min-w-0">
          <h2 className="text-base font-semibold tracking-tight text-slate-900">Sign out</h2>
          <p className="mt-1 text-sm text-slate-500">
            Sign out of your account on this browser. Your inspection updates are already saved to
            the shared record.
          </p>
        </div>
        <Button
          variant="dangerOutline"
          loading={signingOut}
          loadingText="Signing out…"
          leftIcon={<LogOut className="h-4 w-4" aria-hidden="true" />}
          onClick={() => void handleSignOut()}
          className="shrink-0"
        >
          Sign out
        </Button>
      </Card>
    </div>
  );
}
