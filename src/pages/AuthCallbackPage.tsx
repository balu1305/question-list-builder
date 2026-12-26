import { useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, MailWarning } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { LinkButton } from '@/components/common/LinkButton';
import { FullPageLoader } from '@/components/common/Spinner';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { useAuth } from '@/hooks/useAuth';
import { hasAuthLinkError, readAuthLinkError } from '@/lib/navigation';

/**
 * Landing point for email confirmation links. Supabase Auth (with
 * `detectSessionInUrl`) exchanges the token in the URL for a session; we then
 * show a clear confirmation and continue to the dashboard.
 */
export function AuthCallbackPage() {
  const { loading, user, isHost } = useAuth();
  const navigate = useNavigate();
  const linkError = useMemo(() => readAuthLinkError(), []);
  const linkFailed = useMemo(() => hasAuthLinkError(), []);
  const confirmed = Boolean(user && isHost) && !linkFailed;

  useEffect(() => {
    if (loading || !confirmed) return undefined;
    const timer = setTimeout(() => {
      navigate('/dashboard', { replace: true });
    }, 1800);
    return () => clearTimeout(timer);
  }, [loading, confirmed, navigate]);

  if (loading) {
    return <FullPageLoader message="Confirming your account…" />;
  }

  if (!confirmed) {
    return (
      <AuthLayout
        title="We couldn't confirm your email"
        subtitle="The confirmation link is invalid or has already been used."
      >
        <div className="flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
            <MailWarning className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="mt-4 text-sm leading-relaxed text-slate-600">
            {linkFailed && linkError
              ? linkError
              : 'If you already confirmed your email, just sign in. Otherwise register again to get a new confirmation link.'}
          </p>
          <div className="mt-6 flex w-full flex-col gap-2.5">
            <LinkButton to="/auth/login" size="lg" fullWidth>
              Go to sign in
            </LinkButton>
            <LinkButton to="/auth/register" variant="secondary" fullWidth>
              Create an account
            </LinkButton>
          </div>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Email confirmed" subtitle="Your host account is ready to go.">
      <div className="flex flex-col items-center text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
          <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
        </div>
        <p className="mt-4 text-sm leading-relaxed text-slate-600">
          Thanks for confirming your email address. Taking you to your dashboard…
        </p>
        <Button
          size="lg"
          fullWidth
          className="mt-6"
          onClick={() => navigate('/dashboard', { replace: true })}
        >
          Go to dashboard now
        </Button>
      </div>
    </AuthLayout>
  );
}
