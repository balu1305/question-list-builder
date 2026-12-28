import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, KeyRound, LinkIcon } from 'lucide-react';
import { Alert } from '@/components/common/Alert';
import { Button } from '@/components/common/Button';
import { FormField } from '@/components/common/FormField';
import { Input } from '@/components/common/Input';
import { LinkButton } from '@/components/common/LinkButton';
import { FullPageLoader } from '@/components/common/Spinner';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { useAuth } from '@/hooks/useAuth';
import { getErrorMessage } from '@/lib/errors';
import { LIMITS } from '@/lib/constants';
import { hasAuthLinkError, readAuthLinkError } from '@/lib/navigation';
import { validateResetPassword } from '@/lib/validators';

interface FieldErrors {
  password?: string;
  confirmPassword?: string;
}

export function ResetPasswordPage() {
  const { loading, session, updatePassword } = useAuth();
  const navigate = useNavigate();

  const linkError = useMemo(() => readAuthLinkError(), []);
  const linkFailed = useMemo(() => hasAuthLinkError(), []);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [updated, setUpdated] = useState(false);

  if (loading) {
    return <FullPageLoader message="Checking your reset link…" />;
  }

  if (updated) {
    return (
      <AuthLayout
        title="Password updated"
        subtitle="Your new password is ready to use."
      >
        <div className="flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
            <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="mt-4 text-sm leading-relaxed text-slate-600">
            You&apos;re still signed in on this device. Use your new password the next time you
            sign in.
          </p>
          <Button
            size="lg"
            fullWidth
            className="mt-6"
            onClick={() => navigate('/dashboard', { replace: true })}
          >
            Continue to dashboard
          </Button>
        </div>
      </AuthLayout>
    );
  }

  // The recovery token arrives in the URL and is exchanged for a session by
  // Supabase Auth when the page loads. Without a session the link is unusable.
  if (!session || linkFailed) {
    return (
      <AuthLayout
        title="Reset link expired"
        subtitle="This password reset link is invalid or has already been used."
      >
        <div className="flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
            <LinkIcon className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="mt-4 text-sm leading-relaxed text-slate-600">
            {linkError ??
              'Open the most recent reset link from your email, or request a fresh one below.'}
          </p>
          <div className="mt-6 flex w-full flex-col gap-2.5">
            <LinkButton to="/auth/forgot-password" size="lg" fullWidth>
              Request a new link
            </LinkButton>
            <LinkButton to="/auth/login" variant="secondary" fullWidth>
              Back to sign in
            </LinkButton>
          </div>
        </div>
      </AuthLayout>
    );
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setFormError(null);

    const result = validateResetPassword({ password, confirmPassword });
    if (!result.valid) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      await updatePassword(password);
      setPassword('');
      setConfirmPassword('');
      setUpdated(true);
    } catch (error) {
      setFormError(
        getErrorMessage(error, "We couldn't update your password. Please try again."),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Choose a new password"
      subtitle="Enter a new password for your team account."
      footer={
        <Link
          to="/auth/login"
          className="inline-flex items-center gap-1.5 font-medium text-teal-700 underline-offset-2 hover:text-teal-800 hover:underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to sign in
        </Link>
      }
    >
      <form onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-5">
        {formError ? <Alert tone="error">{formError}</Alert> : null}

        <FormField
          label="New password"
          htmlFor="reset-password"
          error={errors.password}
          hint={`At least ${LIMITS.passwordMin} characters.`}
        >
          <Input
            id="reset-password"
            name="new-password"
            type="password"
            autoComplete="new-password"
            placeholder="New password"
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              if (errors.password) setErrors((current) => ({ ...current, password: undefined }));
            }}
            invalid={Boolean(errors.password)}
            aria-describedby={errors.password ? 'reset-password-error' : 'reset-password-hint'}
            disabled={submitting}
          />
        </FormField>

        <FormField
          label="Confirm new password"
          htmlFor="reset-confirm-password"
          error={errors.confirmPassword}
        >
          <Input
            id="reset-confirm-password"
            name="confirm-new-password"
            type="password"
            autoComplete="new-password"
            placeholder="Repeat your new password"
            value={confirmPassword}
            onChange={(event) => {
              setConfirmPassword(event.target.value);
              if (errors.confirmPassword) {
                setErrors((current) => ({ ...current, confirmPassword: undefined }));
              }
            }}
            invalid={Boolean(errors.confirmPassword)}
            aria-describedby={
              errors.confirmPassword ? 'reset-confirm-password-error' : undefined
            }
            disabled={submitting}
          />
        </FormField>

        <Button
          type="submit"
          size="lg"
          fullWidth
          loading={submitting}
          loadingText="Updating password…"
          leftIcon={<KeyRound className="h-4 w-4" aria-hidden="true" />}
        >
          Update password
        </Button>
      </form>
    </AuthLayout>
  );
}
