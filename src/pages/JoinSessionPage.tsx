import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  LogIn,
  SearchX,
  UserPlus,
  Users,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { Alert } from '@/components/common/Alert';
import { Avatar } from '@/components/common/Avatar';
import { Button } from '@/components/common/Button';
import { Card } from '@/components/common/Card';
import { FormField } from '@/components/common/FormField';
import { Input } from '@/components/common/Input';
import { LinkButton } from '@/components/common/LinkButton';
import { Spinner } from '@/components/common/Spinner';
import { SessionStatusBadge } from '@/components/common/Badge';
import { useAuth } from '@/hooks/useAuth';
import { AppError } from '@/lib/errors';
import { cn, pluralize } from '@/lib/utils';
import {
  normalizeSessionCode,
  validateDisplayName,
  validateSessionCode,
} from '@/lib/validators';
import { getPublicSession } from '@/services/session.service';
import { getStoredIdentityByCode, joinSession } from '@/services/participant.service';
import type { PublicSessionInfo } from '@/types/session';

type LookupState =
  | { phase: 'loading' }
  | { phase: 'ready'; session: PublicSessionInfo }
  | { phase: 'error'; kind: 'not_found' | 'network' | 'unknown'; message: string };

const FIELD_ERROR_CODES = new Set([
  'display_name_taken',
  'display_name_required',
  'display_name_too_long',
]);

const CLOSED_ERROR_CODES = new Set([
  'session_completed',
  'session_cancelled',
  'session_not_found',
  'session_closed',
]);

function PageShell({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col px-4 py-10 sm:px-6 sm:py-14">
      {children}
    </div>
  );
}

function StateCard({
  icon,
  title,
  children,
  actions,
}: {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <Card className="p-6 text-center sm:p-8">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
        {icon}
      </div>
      <h1 className="mt-4 text-xl font-semibold tracking-tight text-slate-900">{title}</h1>
      {children ? (
        <div className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-slate-600">
          {children}
        </div>
      ) : null}
      {actions ? <div className="mx-auto mt-6 flex w-full max-w-xs flex-col gap-2.5">{actions}</div> : null}
    </Card>
  );
}

/** Entry page for `/join` — asks for the six-character session code. */
function JoinCodeEntryPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [code, setCode] = useState(() => normalizeSessionCode(searchParams.get('code') ?? ''));
  const [error, setError] = useState<string | null>(null);
  const { isHost } = useAuth();

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = validateSessionCode(code);
    if (result.error) {
      setError(result.error);
      return;
    }
    setError(null);
    navigate(`/join/${result.value}`);
  };

  return (
    <PageShell>
      <Card className="p-6 sm:p-8">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
          <LogIn className="h-5 w-5" aria-hidden="true" />
        </div>
        <h1 className="mt-4 text-2xl font-semibold tracking-tight text-slate-900">
          Join a live session
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
          Enter the 6-character code your host shared. You&apos;ll pick a display name on the
          next step — no account needed.
        </p>

        <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
          <FormField
            label="Session code"
            htmlFor="join-session-code"
            error={error}
            hint="Letters and numbers only — for example, K7MPQ2."
          >
            <Input
              id="join-session-code"
              name="session-code"
              type="text"
              inputMode="text"
              autoComplete="off"
              autoCapitalize="characters"
              autoFocus
              spellCheck={false}
              placeholder="K7MPQ2"
              value={code}
              onChange={(event) => {
                setCode(event.target.value);
                if (error) setError(null);
              }}
              invalid={Boolean(error)}
              aria-describedby={
                error ? 'join-session-code-error' : 'join-session-code-hint'
              }
              className="h-12 text-center font-mono text-xl uppercase tracking-[0.3em] placeholder:text-slate-300"
            />
          </FormField>

          <Button
            type="submit"
            size="lg"
            fullWidth
            rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
          >
            Continue
          </Button>
        </form>

        <p className="mt-5 border-t border-slate-100 pt-4 text-center text-xs leading-relaxed text-slate-500">
          {isHost ? (
            <>
              Hosting instead?{' '}
              <Link
                to="/dashboard"
                className="font-medium text-teal-700 underline-offset-2 hover:text-teal-800 hover:underline"
              >
                Go to your dashboard
              </Link>
            </>
          ) : (
            <>
              Hosting instead?{' '}
              <Link
                to="/auth/login"
                className="font-medium text-teal-700 underline-offset-2 hover:text-teal-800 hover:underline"
              >
                Host sign in
              </Link>
            </>
          )}
        </p>
      </Card>
    </PageShell>
  );
}

/** Landing page for `/join/:sessionCode` — resolves the session and joins. */
export function JoinSessionPage() {
  const params = useParams<{ sessionCode?: string }>();
  const rawParam = params.sessionCode;

  if (rawParam === undefined) {
    return <JoinCodeEntryPage />;
  }

  return <JoinByCode sessionCodeParam={rawParam} />;
}

function JoinByCode({ sessionCodeParam }: { sessionCodeParam: string }) {
  const navigate = useNavigate();
  const code = normalizeSessionCode(sessionCodeParam);
  const codeValidation = validateSessionCode(code);
  const validCode = codeValidation.error ? null : codeValidation.value;

  const [retryTick, setRetryTick] = useState(0);
  const [lookup, setLookup] = useState<LookupState>({ phase: 'loading' });

  // Form state
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    if (!validCode) return undefined;
    let cancelled = false;
    void (async () => {
      setLookup({ phase: 'loading' });
      try {
        const result = await getPublicSession(validCode);
        if (cancelled) return;
        if (result.ok) {
          setLookup({ phase: 'ready', session: result.session });
        } else if (result.error_code === 'session_not_found' || result.error_code === 'invalid_code') {
          setLookup({
            phase: 'error',
            kind: 'not_found',
            message: result.message,
          });
        } else {
          setLookup({
            phase: 'error',
            kind: 'unknown',
            message:
              result.message || "We couldn't look up that session. Please try again.",
          });
        }
      } catch (error) {
        if (cancelled) return;
        const message =
          error instanceof Error
            ? error.message
            : "We couldn't look up that session. Please try again.";
        const isNetwork = error instanceof AppError && error.code === 'network_error';
        setLookup({ phase: 'error', kind: isNetwork ? 'network' : 'unknown', message });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [validCode, retryTick]);

  if (!validCode) {
    return (
      <PageShell>
        <StateCard
          icon={<SearchX className="h-6 w-6" aria-hidden="true" />}
          title="That session code doesn't look right"
          actions={
            <>
              <LinkButton to="/join" size="lg" fullWidth>
                Try another code
              </LinkButton>
              <LinkButton to="/" variant="secondary" fullWidth>
                Back to home
              </LinkButton>
            </>
          }
        >
          Session codes are 6 letters or numbers — check the code with your host and try again.
        </StateCard>
      </PageShell>
    );
  }

  const storedIdentity = getStoredIdentityByCode(code);

  if (lookup.phase === 'loading') {
    return (
      <PageShell>
        <Card className="flex flex-col items-center px-6 py-12 text-center">
          <Spinner className="h-7 w-7" label="Looking up session" />
          <p className="mt-4 text-sm font-medium text-slate-700">Looking up session…</p>
          <p className="mt-1 font-mono text-lg font-semibold uppercase tracking-[0.28em] text-slate-500">
            {code}
          </p>
        </Card>
      </PageShell>
    );
  }

  if (lookup.phase === 'error') {
    const retry = () => setRetryTick((tick) => tick + 1);
    if (lookup.kind === 'not_found') {
      return (
        <PageShell>
          <StateCard
            icon={<SearchX className="h-6 w-6" aria-hidden="true" />}
            title="Session not found"
            actions={
              <>
                <LinkButton to="/join" size="lg" fullWidth>
                  Try another code
                </LinkButton>
                <Button variant="secondary" fullWidth onClick={retry}>
                  Check again
                </Button>
              </>
            }
          >
            We couldn&apos;t find a session with the code{' '}
            <span className="font-mono font-semibold text-slate-800">{code}</span>. Double-check
            it with your host and try again.
          </StateCard>
        </PageShell>
      );
    }
    return (
      <PageShell>
        <StateCard
          icon={<WifiOff className="h-6 w-6" aria-hidden="true" />}
          title="We couldn't check that session"
          actions={
            <>
              <Button size="lg" fullWidth onClick={retry}>
                Try again
              </Button>
              <LinkButton to="/join" variant="secondary" fullWidth>
                Enter a different code
              </LinkButton>
            </>
          }
        >
          {lookup.message}
        </StateCard>
      </PageShell>
    );
  }

  const { session } = lookup;

  // Session no longer accepts participants
  if (!session.joinable) {
    const isCancelled = session.status === 'cancelled';
    return (
      <PageShell>
        <Card className="p-6 text-center sm:p-8">
          <div
            className={cn(
              'mx-auto flex h-12 w-12 items-center justify-center rounded-2xl',
              isCancelled ? 'bg-red-50 text-red-600' : 'bg-slate-100 text-slate-500',
            )}
          >
            <XCircle className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="mt-4 flex justify-center">
            <SessionStatusBadge status={session.status} showPulse={false} />
          </div>
          <h1 className="mt-3 text-xl font-semibold tracking-tight text-slate-900">
            {isCancelled ? 'This session was cancelled' : 'This session has ended'}
          </h1>
          <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-slate-600">
            <span className="font-medium text-slate-800">{session.title}</span> is no longer
            accepting participants.
          </p>

          <div className="mx-auto mt-6 flex w-full max-w-xs flex-col gap-2.5">
            {storedIdentity ? (
              <>
                <div className="mb-1 flex items-center justify-center gap-2 text-sm text-slate-600">
                  <Avatar name={storedIdentity.displayName} className="h-6 w-6 text-[10px]" />
                  <span>
                    You joined as{' '}
                    <span className="font-medium text-slate-900">
                      {storedIdentity.displayName}
                    </span>
                  </span>
                </div>
                <LinkButton
                  to={`/sessions/${storedIdentity.sessionId}/participant`}
                  size="lg"
                  fullWidth
                  rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
                >
                  View session
                </LinkButton>
              </>
            ) : (
              <LinkButton to="/join" size="lg" fullWidth>
                Join another session
              </LinkButton>
            )}
            <LinkButton to="/" variant="secondary" fullWidth>
              Back to home
            </LinkButton>
          </div>
        </Card>
      </PageShell>
    );
  }

  // Reconnect: this browser already joined this session
  if (storedIdentity) {
    return (
      <PageShell>
        <Card className="p-6 sm:p-8">
          <div className="flex flex-wrap items-center gap-2">
            <SessionStatusBadge status={session.status} />
            <span className="text-xs text-slate-500">Code {code}</span>
          </div>
          <h1 className="mt-4 text-2xl font-semibold tracking-tight text-slate-900">
            {session.title}
          </h1>
          <div className="mt-5 flex items-center gap-3 rounded-xl border border-teal-100 bg-teal-50/60 p-4">
            <Avatar name={storedIdentity.displayName} size="md" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900">You&apos;re already in</p>
              <p className="text-sm text-slate-600">
                Joined as{' '}
                <span className="font-medium text-slate-900">
                  {storedIdentity.displayName}
                </span>
              </p>
            </div>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-slate-600">
            Your spot is saved on this device. Pick up right where you left off — your display
            name and participant identity stay the same.
          </p>
          <div className="mt-6 space-y-2.5">
            <LinkButton
              to={`/sessions/${storedIdentity.sessionId}/participant`}
              size="lg"
              fullWidth
              rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
            >
              Continue to session
            </LinkButton>
            <LinkButton to="/join" variant="ghost" fullWidth>
              Use a different code
            </LinkButton>
          </div>
        </Card>
      </PageShell>
    );
  }

  // Name entry + join
  const handleJoin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (joining) return;
    setJoinError(null);

    const validation = validateDisplayName(name);
    if (validation.error) {
      setNameError(validation.error);
      return;
    }
    setNameError(null);
    setJoining(true);
    try {
      const { result } = await joinSession(code, validation.value);
      navigate(`/sessions/${result.participant.session_id}/participant`, { replace: true });
    } catch (error) {
      const appError =
        error instanceof AppError
          ? error
          : new AppError('join_failed', "We couldn't join the session. Please try again.");
      if (FIELD_ERROR_CODES.has(appError.code)) {
        setNameError(appError.message);
      } else {
        setJoinError(appError.message);
        if (CLOSED_ERROR_CODES.has(appError.code)) {
          // Refresh the public session state (it may have ended or been cancelled).
          setRetryTick((tick) => tick + 1);
        }
      }
      setJoining(false);
    }
  };

  const joined = session.participant_count;
  const statusHint =
    session.status === 'waiting'
      ? 'The host hasn’t started yet — you’ll wait in the lobby and the first question will appear automatically.'
      : session.status === 'paused'
        ? 'The session is paused right now, but you can still join and wait for the host to resume.'
        : 'The session is live. Join to see the current question right away.';

  return (
    <PageShell>
      <Card className="p-6 sm:p-8">
        <div className="flex flex-wrap items-center gap-2">
          <SessionStatusBadge status={session.status} />
          <span className="text-xs text-slate-500">Code {code}</span>
        </div>
        <h1 className="mt-4 text-2xl font-semibold tracking-tight text-slate-900 break-words">
          {session.title}
        </h1>
        <p className="mt-1.5 flex items-center gap-1.5 text-sm text-slate-500">
          <Users className="h-4 w-4" aria-hidden="true" />
          {joined === 0
            ? 'Be the first to join'
            : `${joined} ${pluralize(joined, 'person', 'people')} already joined`}
        </p>
        <p className="mt-3 text-sm leading-relaxed text-slate-600">{statusHint}</p>

        <div className="my-6 h-px bg-slate-100" />

        <form onSubmit={(event) => void handleJoin(event)} noValidate className="space-y-4">
          {joinError ? <Alert tone="error">{joinError}</Alert> : null}

          <FormField
            label="Display name"
            htmlFor="join-display-name"
            error={nameError}
            hint="This is how you’ll appear next to accepted answers. Up to 40 characters."
          >
            <Input
              id="join-display-name"
              name="display-name"
              type="text"
              autoComplete="name"
              autoFocus
              placeholder="e.g. Maya Patel"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (nameError) setNameError(null);
              }}
              invalid={Boolean(nameError)}
              aria-describedby={
                nameError ? 'join-display-name-error' : 'join-display-name-hint'
              }
              disabled={joining}
            />
          </FormField>

          <Button
            type="submit"
            size="lg"
            fullWidth
            loading={joining}
            loadingText="Joining…"
            leftIcon={<UserPlus className="h-4 w-4" aria-hidden="true" />}
          >
            Join session
          </Button>
        </form>

        <p className="mt-4 text-center text-xs leading-relaxed text-slate-500">
          No email or password needed. Your participant identity is stored securely on this
          device so you can reconnect.
        </p>
      </Card>
    </PageShell>
  );
}
