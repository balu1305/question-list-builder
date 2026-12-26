import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, MailCheck, Send } from 'lucide-react';
import { Alert } from '@/components/common/Alert';
import { Button } from '@/components/common/Button';
import { FormField } from '@/components/common/FormField';
import { Input } from '@/components/common/Input';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { useAuth } from '@/hooks/useAuth';
import { getErrorMessage } from '@/lib/errors';
import { validateEmail } from '@/lib/validators';

export function ForgotPasswordPage() {
  const { requestPasswordReset } = useAuth();
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setFormError(null);

    const result = validateEmail(email);
    if (result.error) {
      setEmailError(result.error);
      return;
    }
    setEmailError(null);
    setSubmitting(true);
    try {
      await requestPasswordReset(result.value);
      setSentTo(result.value);
    } catch (error) {
      setFormError(
        getErrorMessage(error, "We couldn't send the reset email. Please try again."),
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (sentTo) {
    return (
      <AuthLayout
        title="Check your inbox"
        subtitle="Password reset instructions are on their way."
      >
        <div className="flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-50 text-teal-700">
            <MailCheck className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="mt-4 text-sm leading-relaxed text-slate-600">
            If an account exists for <span className="font-medium text-slate-900">{sentTo}</span>
            , we sent a link to choose a new password. The link opens a page where you can set
            it.
          </p>
          <p className="mt-2 text-xs leading-relaxed text-slate-500">
            Didn&apos;t receive it? Check your spam folder, or try again in a few minutes.
          </p>
          <Link
            to="/auth/login"
            className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-teal-700 underline-offset-2 hover:text-teal-800 hover:underline"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to sign in
          </Link>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Forgot your password?"
      subtitle="Enter the email for your host account and we'll send you a reset link."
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

        <FormField label="Email" htmlFor="forgot-email" error={emailError}>
          <Input
            id="forgot-email"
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
              if (emailError) setEmailError(null);
            }}
            invalid={Boolean(emailError)}
            aria-describedby={emailError ? 'forgot-email-error' : undefined}
            disabled={submitting}
          />
        </FormField>

        <Button
          type="submit"
          size="lg"
          fullWidth
          loading={submitting}
          loadingText="Sending reset link…"
          leftIcon={<Send className="h-4 w-4" aria-hidden="true" />}
        >
          Send reset link
        </Button>
      </form>
    </AuthLayout>
  );
}
