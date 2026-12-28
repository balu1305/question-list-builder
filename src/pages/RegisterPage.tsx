import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff, MailCheck, UserPlus } from 'lucide-react';
import { Alert } from '@/components/common/Alert';
import { Button } from '@/components/common/Button';
import { FormField } from '@/components/common/FormField';
import { Input } from '@/components/common/Input';
import { LinkButton } from '@/components/common/LinkButton';
import { FullPageLoader } from '@/components/common/Spinner';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { useAuth } from '@/hooks/useAuth';
import { getErrorMessage } from '@/lib/errors';
import { getSafeNext } from '@/lib/navigation';
import { LIMITS } from '@/lib/constants';
import { validateRegistration } from '@/lib/validators';

interface FieldErrors {
  name?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
}

export function RegisterPage() {
  const { signUp, isHost, loading } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const next = getSafeNext(searchParams.get('next'));

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmationEmail, setConfirmationEmail] = useState<string | null>(null);

  if (loading) {
    return <FullPageLoader message="Checking your session…" />;
  }
  if (isHost && !confirmationEmail) {
    return <Navigate to={next} replace />;
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setFormError(null);

    const result = validateRegistration({ name, email, password, confirmPassword });
    if (!result.valid) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      const outcome = await signUp({
        email: result.values.email,
        password: result.values.password,
        displayName: result.values.name,
      });
      if (outcome.needsEmailConfirmation) {
        setConfirmationEmail(result.values.email);
        return;
      }
      navigate(next, { replace: true });
    } catch (error) {
      setFormError(
        getErrorMessage(error, "We couldn't create your account. Please try again."),
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (confirmationEmail) {
    return (
      <AuthLayout
        title="Check your inbox"
        subtitle="One quick step to finish creating your team account."
      >
        <div className="flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-50 text-teal-700">
            <MailCheck className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="mt-4 text-sm leading-relaxed text-slate-600">
            We sent a confirmation link to{' '}
            <span className="font-medium text-slate-900">{confirmationEmail}</span>. Open it to
            activate your account, then sign in.
          </p>
          <p className="mt-2 text-xs leading-relaxed text-slate-500">
            Can&apos;t find the email? Check your spam folder or try registering again.
          </p>
          <LinkButton to="/auth/login" fullWidth className="mt-6">
            Go to sign in
          </LinkButton>
        </div>
      </AuthLayout>
    );
  }

  const loginPath =
    next === '/dashboard' ? '/auth/login' : `/auth/login?next=${encodeURIComponent(next)}`;

  return (
    <AuthLayout
      title="Create your team account"
      subtitle="Sign in individually to inspect vehicles, update checkpoints, and keep your team's quality records attributed."
      footer={
        <>
          Already have an account?{' '}
          <Link
            to={loginPath}
            className="font-medium text-teal-700 underline-offset-2 hover:text-teal-800 hover:underline"
          >
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-5">
        {formError ? <Alert tone="error">{formError}</Alert> : null}

        <FormField label="Display name" htmlFor="register-name" error={errors.name}>
          <Input
            id="register-name"
            name="name"
            type="text"
            autoComplete="name"
            placeholder="e.g. Alex Morgan"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              if (errors.name) setErrors((current) => ({ ...current, name: undefined }));
            }}
            invalid={Boolean(errors.name)}
            aria-describedby={errors.name ? 'register-name-error' : undefined}
            disabled={submitting}
          />
        </FormField>

        <FormField label="Email" htmlFor="register-email" error={errors.email}>
          <Input
            id="register-email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="you@example.com"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              if (errors.email) setErrors((current) => ({ ...current, email: undefined }));
            }}
            invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? 'register-email-error' : undefined}
            disabled={submitting}
          />
        </FormField>

        <FormField
          label="Password"
          htmlFor="register-password"
          error={errors.password}
          hint={`At least ${LIMITS.passwordMin} characters.`}
        >
          <div className="relative">
            <Input
              id="register-password"
              name="new-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder="Create a password"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                if (errors.password) {
                  setErrors((current) => ({ ...current, password: undefined }));
                }
              }}
              invalid={Boolean(errors.password)}
              aria-describedby={
                errors.password ? 'register-password-error' : 'register-password-hint'
              }
              className="pr-11"
              disabled={submitting}
            />
            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              className="absolute right-1 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-teal-700"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </FormField>

        <FormField
          label="Confirm password"
          htmlFor="register-confirm-password"
          error={errors.confirmPassword}
        >
          <Input
            id="register-confirm-password"
            name="confirm-password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            placeholder="Repeat your password"
            value={confirmPassword}
            onChange={(event) => {
              setConfirmPassword(event.target.value);
              if (errors.confirmPassword) {
                setErrors((current) => ({ ...current, confirmPassword: undefined }));
              }
            }}
            invalid={Boolean(errors.confirmPassword)}
            aria-describedby={
              errors.confirmPassword ? 'register-confirm-password-error' : undefined
            }
            disabled={submitting}
          />
        </FormField>

        <Button
          type="submit"
          size="lg"
          fullWidth
          loading={submitting}
          loadingText="Creating account…"
          leftIcon={<UserPlus className="h-4 w-4" aria-hidden="true" />}
        >
          Create account
        </Button>
      </form>
    </AuthLayout>
  );
}
