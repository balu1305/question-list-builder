import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff, LogIn } from 'lucide-react';
import { Alert } from '@/components/common/Alert';
import { Button } from '@/components/common/Button';
import { FormField } from '@/components/common/FormField';
import { Input } from '@/components/common/Input';
import { FullPageLoader } from '@/components/common/Spinner';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { useAuth } from '@/hooks/useAuth';
import { getErrorMessage } from '@/lib/errors';
import { getSafeNext } from '@/lib/navigation';
import { validateLogin } from '@/lib/validators';
import { APP_NAME } from '@/lib/constants';

export function LoginPage() {
  const { signIn, isHost, loading } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const next = getSafeNext(searchParams.get('next'));

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (loading) {
    return <FullPageLoader message="Checking your session…" />;
  }
  if (isHost) {
    return <Navigate to={next} replace />;
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setFormError(null);

    const result = validateLogin({ email, password });
    if (!result.valid) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      await signIn(result.email, password);
      navigate(next, { replace: true });
    } catch (error) {
      setFormError(
        getErrorMessage(error, 'Something went wrong while signing you in. Please try again.'),
      );
      setSubmitting(false);
    }
  };

  const registerPath =
    next === '/dashboard' ? '/auth/register' : `/auth/register?next=${encodeURIComponent(next)}`;

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Sign in to build questionnaires, host live sessions, and export results."
      footer={
        <>
          New to {APP_NAME}?{' '}
          <Link
            to={registerPath}
            className="font-medium text-teal-700 underline-offset-2 hover:text-teal-800 hover:underline"
          >
            Create a host account
          </Link>
        </>
      }
    >
      <form onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-5">
        {formError ? <Alert tone="error">{formError}</Alert> : null}

        <FormField label="Email" htmlFor="login-email" error={errors.email}>
          <Input
            id="login-email"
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
            aria-describedby={errors.email ? 'login-email-error' : undefined}
            disabled={submitting}
          />
        </FormField>

        <FormField
          label="Password"
          htmlFor="login-password"
          error={errors.password}
          labelAccessory={
            <Link
              to="/auth/forgot-password"
              className="text-xs font-medium text-teal-700 underline-offset-2 hover:text-teal-800 hover:underline"
            >
              Forgot password?
            </Link>
          }
        >
          <div className="relative">
            <Input
              id="login-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="Your password"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                if (errors.password) setErrors((current) => ({ ...current, password: undefined }));
              }}
              invalid={Boolean(errors.password)}
              aria-describedby={errors.password ? 'login-password-error' : undefined}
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

        <Button
          type="submit"
          size="lg"
          fullWidth
          loading={submitting}
          loadingText="Signing in…"
          leftIcon={<LogIn className="h-4 w-4" aria-hidden="true" />}
        >
          Sign in
        </Button>

        <p className="border-t border-slate-100 pt-4 text-center text-xs leading-relaxed text-slate-500">
          Joining a session as a participant? No account needed —{' '}
          <Link
            to="/join"
            className="font-medium text-teal-700 underline-offset-2 hover:text-teal-800 hover:underline"
          >
            enter your session code
          </Link>
          .
        </p>
      </form>
    </AuthLayout>
  );
}
