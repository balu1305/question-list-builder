import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  PauseCircle,
  RefreshCw,
  SearchX,
  ShieldAlert,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { Alert } from '@/components/common/Alert';
import { Avatar } from '@/components/common/Avatar';
import { Badge, SessionStatusBadge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { Card } from '@/components/common/Card';
import { LinkButton } from '@/components/common/LinkButton';
import { Logo } from '@/components/common/Logo';
import { ProgressBar } from '@/components/common/ProgressBar';
import { Spinner } from '@/components/common/Spinner';
import { useToast } from '@/components/common/toast-context';
import { ConnectionIndicator } from '@/components/session/ConnectionIndicator';
import { SessionHistoryPanel } from '@/components/session/SessionHistoryPanel';
import { QuestionAnswerForm } from '@/components/participant/QuestionAnswerForm';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useParticipantIdentity } from '@/hooks/useParticipantIdentity';
import { useRealtimeSession } from '@/hooks/useRealtimeSession';
import { useSession } from '@/hooks/useSession';
import { APP_NAME, REFRESH_DEBOUNCE_MS, SUBMIT_TIMEOUT_MS } from '@/lib/constants';
import { clearAnswerDraft } from '@/lib/draft-storage';
import { AppError, getErrorMessage, NETWORK_ERROR_MESSAGE } from '@/lib/errors';
import {
  computeProgressPercent,
  describeCompletion,
  findAcceptedAnswer,
  getLatestAcceptedAnswer,
} from '@/lib/session-utils';
import { cn, formatDateTime, formatDuration, isUuid, pluralize, withTimeout } from '@/lib/utils';
import { normalizeDisplayName } from '@/lib/validators';
import { touchParticipant } from '@/services/participant.service';
import { submitAnswer } from '@/services/response.service';
import type { ParticipantIdentity } from '@/types/participant';
import type {
  ConnectionStatus,
  CurrentQuestion,
  PresenceMember,
  RealtimeHint,
  SessionInfo,
  SessionState,
} from '@/types/session';

const ACCESS_ERROR_CODES = new Set([
  'forbidden',
  'not_authenticated',
  'invalid_credential',
  'invalid_participant',
]);

const RECOVERY_MESSAGES: Record<string, string> = {
  forbidden:
    'This browser’s saved identity doesn’t match this session anymore. This can happen if someone signed in or out on this device.',
  not_authenticated:
    'Your secure participant session ended on this device. Rejoin to pick up where you left off.',
  invalid_credential:
    'Your saved participant credential was replaced or is no longer valid — for example, if you rejoined from another tab.',
  invalid_participant:
    'Your saved participant identity is no longer valid for this session. Rejoin to continue.',
};

/* -------------------------------------------------------------------------- */
/* Layout helpers                                                             */
/* -------------------------------------------------------------------------- */

function ParticipantHeader({
  title,
  subtitle,
  displayName,
  showConnection,
  connectionStatus,
  online,
}: {
  title: string;
  subtitle?: string;
  displayName?: string;
  showConnection: boolean;
  connectionStatus: ConnectionStatus;
  online: boolean;
}) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur">
      <div className="mx-auto flex h-16 w-full max-w-3xl items-center gap-3 px-4 sm:px-6">
        <Link
          to="/"
          aria-label={`${APP_NAME} home`}
          className="shrink-0 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-700"
        >
          <Logo showWordmark={false} />
        </Link>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-slate-900">{title}</p>
          {subtitle ? <p className="truncate text-xs text-slate-500">{subtitle}</p> : null}
        </div>
        {showConnection ? (
          <div className="flex shrink-0 items-center gap-2">
            {displayName ? (
              <span className="hidden items-center gap-1.5 sm:inline-flex">
                <Avatar name={displayName} className="h-7 w-7 text-[10px]" />
                <span className="max-w-[120px] truncate text-sm font-medium text-slate-700">
                  {displayName}
                </span>
              </span>
            ) : null}
            <ConnectionIndicator status={connectionStatus} online={online} />
          </div>
        ) : null}
      </div>
    </header>
  );
}

function ParticipantShell({
  header,
  children,
  footerNote = 'Your participant identity is stored securely on this device.',
}: {
  header: ReactNode;
  children: ReactNode;
  footerNote?: string;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      {header}
      <main
        id="participant-main"
        className="mx-auto w-full max-w-3xl flex-1 px-4 py-6 sm:px-6 sm:py-8"
      >
        {children}
      </main>
      <footer className="px-4 pb-6 text-center text-xs text-slate-400">{footerNote}</footer>
    </div>
  );
}

function CenteredCard({
  icon,
  iconClassName,
  title,
  children,
}: {
  icon: ReactNode;
  iconClassName?: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <Card className="p-6 text-center sm:p-8">
      <div
        className={cn(
          'mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500',
          iconClassName,
        )}
      >
        {icon}
      </div>
      <h1 className="mt-4 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
        {title}
      </h1>
      {children}
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/* Status cards                                                               */
/* -------------------------------------------------------------------------- */

function WaitingRoomCard({ session, displayName }: { session: SessionInfo; displayName: string }) {
  const others = Math.max(0, session.participant_count - 1);
  return (
    <Card className="p-6 text-center sm:p-8">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-50 text-teal-700">
        <Clock className="h-7 w-7" aria-hidden="true" />
      </div>
      <div className="mt-4 flex justify-center">
        <Badge tone="amber">Waiting for the host to start</Badge>
      </div>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight text-slate-900">
        You&apos;re in the lobby
      </h1>
      <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-600">
        Hi <span className="font-medium text-slate-900">{displayName}</span> — you&apos;ve joined{' '}
        <span className="font-medium text-slate-900">{session.title}</span>. The host
        hasn&apos;t opened the first question yet. Keep this page open: the first question
        appears here automatically the moment the session starts.
      </p>

      <dl className="mx-auto mt-6 grid max-w-sm grid-cols-2 gap-3 text-left">
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3">
          <dt className="text-xs font-medium text-slate-500">In the lobby</dt>
          <dd className="mt-1 text-lg font-semibold tabular-nums text-slate-900">
            {session.participant_count}
          </dd>
          <dd className="text-xs text-slate-500">
            {others === 0
              ? 'You’re the first one here'
              : `${others} ${pluralize(others, 'other person', 'other people')} waiting`}
          </dd>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3">
          <dt className="text-xs font-medium text-slate-500">Questions ready</dt>
          <dd className="mt-1 text-lg font-semibold tabular-nums text-slate-900">
            {session.total_questions}
          </dd>
          <dd className="text-xs text-slate-500">Shared for everyone</dd>
        </div>
      </dl>

      <div className="mx-auto mt-5 flex max-w-md items-start gap-2.5 rounded-xl border border-teal-100 bg-teal-50/50 px-4 py-3 text-left text-xs leading-relaxed text-teal-900">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
        <span>
          When the session starts, everyone sees the same question. Only the first valid answer
          is accepted, and the next question opens for everyone right away.
        </span>
      </div>
    </Card>
  );
}

function CompletedCard({
  state,
  identity,
}: {
  state: SessionState;
  identity: ParticipantIdentity;
}) {
  const { session, history } = state;
  const myAnswers = history
    .filter((item) => item.participant_id === identity.participantId)
    .slice()
    .sort((a, b) => a.question_order - b.question_order);
  const totalQuestions = Math.max(0, session.total_questions);
  const duration = session.started_at
    ? formatDuration(session.started_at, session.completed_at)
    : '—';

  return (
    <Card className="p-6 sm:p-8">
      <div className="flex flex-col items-center text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
          <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
        </div>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <SessionStatusBadge status="completed" showPulse={false} />
        </div>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight text-slate-900">
          Session completed
        </h1>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-600">
          {describeCompletion({
            status: 'completed',
            answeredCount: history.length,
            totalQuestions,
          })}{' '}
          Thanks for taking part, <span className="font-medium text-slate-900">{identity.displayName}</span>.
        </p>
      </div>

      <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-3 text-center">
          <dt className="text-xs text-slate-500">Answered</dt>
          <dd className="mt-1 text-lg font-semibold tabular-nums text-slate-900">
            {history.length} / {totalQuestions}
          </dd>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-3 text-center">
          <dt className="text-xs text-slate-500">Your accepted answers</dt>
          <dd className="mt-1 text-lg font-semibold tabular-nums text-slate-900">
            {myAnswers.length}
          </dd>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-3 text-center">
          <dt className="text-xs text-slate-500">Participants</dt>
          <dd className="mt-1 text-lg font-semibold tabular-nums text-slate-900">
            {session.participant_count}
          </dd>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-3 text-center">
          <dt className="text-xs text-slate-500">Duration</dt>
          <dd className="mt-1 text-lg font-semibold tabular-nums text-slate-900">{duration}</dd>
        </div>
      </dl>

      <div className="mt-5 rounded-xl border border-slate-200 bg-white p-4 text-left">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Your accepted answers
        </h2>
        {myAnswers.length > 0 ? (
          <ul className="mt-3 space-y-3">
            {myAnswers.map((item) => (
              <li key={item.id} className="rounded-lg bg-teal-50/60 px-3.5 py-3">
                <p className="text-xs font-medium text-teal-800">
                  Question {item.question_order}
                </p>
                <p className="mt-0.5 text-xs text-slate-500 break-words">{item.question_text}</p>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-900 break-words whitespace-pre-wrap">
                  {item.answer_text}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            You didn&apos;t submit an accepted answer this time — thanks for being part of the
            session.
          </p>
        )}
      </div>

      <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
        <LinkButton to="/join" variant="secondary">
          Join another session
        </LinkButton>
        <LinkButton to="/" variant="ghost">
          Back to home
        </LinkButton>
      </div>
    </Card>
  );
}

function CancelledCard({ state }: { state: SessionState }) {
  const totalQuestions = Math.max(0, state.session.total_questions);
  return (
    <Card className="p-6 text-center sm:p-8">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-red-50 text-red-600">
        <XCircle className="h-7 w-7" aria-hidden="true" />
      </div>
      <div className="mt-4 flex justify-center">
        <SessionStatusBadge status="cancelled" showPulse={false} />
      </div>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight text-slate-900">
        Session cancelled
      </h1>
      <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-600">
        The host cancelled this session before it finished. No more answers can be submitted.
        {state.history.length > 0
          ? ' Answers that were already accepted are kept below.'
          : ''}
      </p>
      <p className="mt-3 text-xs text-slate-500">
        {state.history.length} of {totalQuestions}{' '}
        {pluralize(totalQuestions, 'question')} had been answered.
      </p>
      <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
        <LinkButton to="/join" variant="secondary">
          Join another session
        </LinkButton>
        <LinkButton to="/" variant="ghost">
          Back to home
        </LinkButton>
      </div>
    </Card>
  );
}

function RecoveryCard({
  reason,
  retrying,
  onRetry,
  onRejoin,
}: {
  reason: string;
  retrying: boolean;
  onRetry: () => void;
  onRejoin: () => void;
}) {
  const message =
    RECOVERY_MESSAGES[reason] ??
    'We couldn’t verify your participant identity for this session. Rejoin to continue.';
  return (
    <CenteredCard
      icon={<ShieldAlert className="h-6 w-6" aria-hidden="true" />}
      iconClassName="bg-amber-50 text-amber-600"
      title="We couldn't verify your spot"
    >
      <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-600">{message}</p>
      <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-slate-500">
        Rejoining uses the same session link. You may need to choose your display name again.
      </p>
      <div className="mx-auto mt-6 flex w-full max-w-xs flex-col gap-2.5">
        <Button size="lg" fullWidth onClick={onRejoin}>
          Clear saved identity &amp; rejoin
        </Button>
        <Button
          variant="secondary"
          fullWidth
          loading={retrying}
          loadingText="Checking…"
          onClick={onRetry}
        >
          Try again
        </Button>
        <LinkButton to="/" variant="ghost" fullWidth>
          Back to home
        </LinkButton>
      </div>
    </CenteredCard>
  );
}

/* -------------------------------------------------------------------------- */
/* Page                                                                       */
/* -------------------------------------------------------------------------- */

export function ParticipantSessionPage() {
  const params = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { success: toastSuccess } = useToast();
  const rawId = params.id;
  const sessionId = isUuid(rawId) ? rawId : null;

  const { identity, clearIdentity } = useParticipantIdentity(sessionId);
  const { state, loading, error, refresh, refreshing } = useSession(
    identity && sessionId ? sessionId : null,
  );
  const online = useOnlineStatus();

  const [recoveryReason, setRecoveryReason] = useState<string | null>(null);
  const [sessionGone, setSessionGone] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<{
    questionId: string;
    tone: 'error' | 'warning';
    message: string;
  } | null>(null);
  const [raceNotice, setRaceNotice] = useState<{ message: string } | null>(null);

  // ---- Realtime hints (coalesced, never trusted as state) -----------------
  const stateRef = useRef<SessionState | null>(null);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleRefresh = useCallback(() => {
    if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    refreshTimerRef.current = setTimeout(() => {
      refreshTimerRef.current = null;
      void refresh();
    }, REFRESH_DEBOUNCE_MS);
  }, [refresh]);

  const handleHint = useCallback(
    (hint: RealtimeHint) => {
      if (hint.type !== 'reconnected' && hint.type !== 'online') {
        const currentVersion = stateRef.current?.session.state_version;
        if (
          hint.stateVersion !== undefined &&
          currentVersion !== undefined &&
          hint.stateVersion <= currentVersion
        ) {
          return;
        }
      }
      scheduleRefresh();
    },
    [scheduleRefresh],
  );

  useEffect(
    () => () => {
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    },
    [],
  );

  const selfPresence = useMemo<PresenceMember | null>(
    () =>
      identity
        ? {
            role: 'participant',
            participantId: identity.participantId,
            displayName: identity.displayName,
          }
        : null,
    [identity],
  );

  const realtimeEnabled = Boolean(
    sessionId && identity && state && !recoveryReason && !sessionGone,
  );

  const { connectionStatus } = useRealtimeSession({
    sessionId: identity ? sessionId : null,
    enabled: realtimeEnabled,
    selfPresence,
    onHint: handleHint,
  });

  // Informational last-seen heartbeat (throttled; never used for auth).
  const lastTouchRef = useRef(0);
  useEffect(() => {
    if (!identity) return undefined;
    const touch = () => {
      const now = Date.now();
      if (now - lastTouchRef.current < 60_000) return;
      lastTouchRef.current = now;
      void touchParticipant(identity).catch(() => undefined);
    };
    touch();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') touch();
    };
    window.addEventListener('focus', touch);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('focus', touch);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [identity]);

  // ---- Answer submission + race/timeout reconciliation --------------------
  const handleSubmitAnswer = async (answerText: string) => {
    if (!identity || submitting) return;
    const questionId = state?.current_question?.id;
    if (!questionId) return;

    const activeIdentity = identity;
    const ownName = normalizeDisplayName(activeIdentity.displayName).toLowerCase();
    setSubmitting(true);
    setSubmitError(null);
    setRaceNotice(null);

    const applyAlreadyAnswered = (answeredBy?: string | null, fallbackMessage?: string) => {
      if (answeredBy && normalizeDisplayName(answeredBy).toLowerCase() === ownName) {
        clearAnswerDraft(activeIdentity.sessionId, questionId);
        toastSuccess('Your answer was accepted.');
        return;
      }
      setRaceNotice({
        message: answeredBy
          ? `This question has already been answered by ${answeredBy}.`
          : fallbackMessage ?? 'This question has already been answered by another participant.',
      });
    };

    try {
      const response = await withTimeout(
        submitAnswer({
          sessionId: activeIdentity.sessionId,
          participantId: activeIdentity.participantId,
          credential: activeIdentity.credential,
          sessionQuestionId: questionId,
          answerText,
        }),
        SUBMIT_TIMEOUT_MS,
        () => new AppError('timeout', NETWORK_ERROR_MESSAGE),
      );

      if (response.ok) {
        clearAnswerDraft(activeIdentity.sessionId, questionId);
        setSubmitError(null);
        setRaceNotice(null);
        toastSuccess(
          `Answer accepted — recorded as ${response.submitted_by || activeIdentity.displayName}.`,
        );
        const next = await refresh();
        if (!next) {
          setSubmitError({
            questionId,
            tone: 'warning',
            message:
              'Your answer was accepted, but the next question hasn’t loaded yet. We’ll keep trying — tap “Check again” if the screen doesn’t update.',
          });
        }
        return;
      }

      switch (response.error_code) {
        case 'question_already_answered': {
          applyAlreadyAnswered(response.answered_by, response.message);
          const next = await refresh();
          if (next) {
            const accepted = findAcceptedAnswer(next.history, questionId);
            if (accepted && accepted.participant_id === activeIdentity.participantId) {
              clearAnswerDraft(activeIdentity.sessionId, questionId);
              setRaceNotice(null);
            } else if (accepted) {
              setRaceNotice({
                message: `This question has already been answered by ${accepted.participant_name}.`,
              });
            }
          }
          break;
        }
        case 'session_paused':
          setSubmitError({
            questionId,
            tone: 'warning',
            message:
              'The host paused the session before your answer arrived. Your draft is saved — try again when the session resumes.',
          });
          void refresh();
          break;
        case 'session_completed':
        case 'session_cancelled':
        case 'session_not_started':
        case 'question_not_active':
        case 'invalid_question':
          setSubmitError({
            questionId,
            tone: 'warning',
            message:
              response.message ||
              'The session has moved on. You can try again when a question is active.',
          });
          void refresh();
          break;
        case 'invalid_credential':
        case 'invalid_participant':
        case 'not_authenticated':
          setRecoveryReason(response.error_code);
          break;
        case 'session_not_found':
          setSessionGone(true);
          break;
        default:
          setSubmitError({
            questionId,
            tone: 'error',
            message:
              response.message ||
              'We couldn’t submit your answer. Please check your connection and try again.',
          });
      }
    } catch (caught) {
      // Transport failure or timeout: the answer may or may not have been
      // accepted. Always reconcile against authoritative state first.
      const next = await refresh();
      if (next) {
        const accepted = findAcceptedAnswer(next.history, questionId);
        if (accepted) {
          clearAnswerDraft(activeIdentity.sessionId, questionId);
          if (accepted.participant_id === activeIdentity.participantId) {
            setRaceNotice(null);
            setSubmitError(null);
            toastSuccess('Your answer was accepted.');
          } else {
            setSubmitError(null);
            setRaceNotice({
              message: `This question has already been answered by ${accepted.participant_name}.`,
            });
          }
        } else if (next.session.status === 'paused') {
          setSubmitError({
            questionId,
            tone: 'warning',
            message:
              'The host paused the session before your answer was confirmed. Your draft is saved — try again when the session resumes.',
          });
        } else if (
          next.session.status === 'completed' ||
          next.session.status === 'cancelled'
        ) {
          setSubmitError({
            questionId,
            tone: 'warning',
            message: 'The session ended before your answer was confirmed, so it wasn’t submitted.',
          });
        } else if (next.current_question?.id !== questionId) {
          setSubmitError({
            questionId,
            tone: 'warning',
            message:
              'This question has moved on and your answer wasn’t accepted. Check the new question and try again.',
          });
        } else {
          setSubmitError({
            questionId,
            tone: 'error',
            message:
              'We couldn’t confirm your answer, and it hasn’t been accepted. Your draft is saved — check your connection and try again.',
          });
        }
      } else {
        const message = getErrorMessage(caught, NETWORK_ERROR_MESSAGE);
        setSubmitError({
          questionId,
          tone: 'error',
          message: `${message} Your draft is saved on this device.`,
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRejoin = () => {
    const code = identity?.sessionCode ?? null;
    clearIdentity();
    setRecoveryReason(null);
    navigate(code ? `/join/${code}` : '/join');
  };

  const handleRetryRecovery = () => {
    setRecoveryReason(null);
    void refresh();
  };

  // ---- Render -------------------------------------------------------------
  const effectiveError = state ? null : error;
  const accessCode =
    recoveryReason ??
    (effectiveError && ACCESS_ERROR_CODES.has(effectiveError.code) ? effectiveError.code : null);
  const notFound = sessionGone || effectiveError?.code === 'session_not_found';
  const session = state?.session ?? null;

  const headerTitle = session?.title ?? 'Live session';
  const headerSubtitle = session
    ? `Code ${session.session_code}${identity ? ` · Joined as ${identity.displayName}` : ''}`
    : undefined;

  const header = (
    <ParticipantHeader
      title={headerTitle}
      subtitle={headerSubtitle}
      displayName={identity?.displayName}
      showConnection={Boolean(identity && state && !notFound && !accessCode)}
      connectionStatus={connectionStatus}
      online={online}
    />
  );

  // 1. No saved identity on this device
  if (!identity) {
    return (
      <ParticipantShell
        header={header}
        footerNote={`${APP_NAME} — one shared question at a time.`}
      >
        <CenteredCard
          icon={<ShieldAlert className="h-6 w-6" aria-hidden="true" />}
          title="You haven't joined this session on this device"
        >
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-600">
            {sessionId
              ? 'Open the session link or enter the session code to join with a display name. If you already joined, use the same browser you joined with.'
              : 'This session link doesn’t look right. Open the link your host shared, or enter the session code to join.'}
          </p>
          <div className="mx-auto mt-6 flex w-full max-w-xs flex-col gap-2.5">
            <LinkButton to="/join" size="lg" fullWidth>
              Join a session
            </LinkButton>
            <LinkButton to="/" variant="secondary" fullWidth>
              Back to home
            </LinkButton>
          </div>
        </CenteredCard>
      </ParticipantShell>
    );
  }

  // 2. Invalid session id in URL
  if (!sessionId) {
    return (
      <ParticipantShell header={header}>
        <CenteredCard
          icon={<SearchX className="h-6 w-6" aria-hidden="true" />}
          title="Session not found"
        >
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-600">
            This session link doesn’t point to a valid session. Ask your host for a fresh link.
          </p>
          <div className="mx-auto mt-6 flex w-full max-w-xs flex-col gap-2.5">
            <LinkButton to="/join" size="lg" fullWidth>
              Join a session
            </LinkButton>
            <LinkButton to="/" variant="secondary" fullWidth>
              Back to home
            </LinkButton>
          </div>
        </CenteredCard>
      </ParticipantShell>
    );
  }

  // 3. Session no longer exists
  if (notFound) {
    return (
      <ParticipantShell header={header}>
        <CenteredCard
          icon={<SearchX className="h-6 w-6" aria-hidden="true" />}
          title="Session not found"
        >
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-600">
            This session no longer exists. It may have been removed, or the link may be
            incorrect.
          </p>
          <div className="mx-auto mt-6 flex w-full max-w-xs flex-col gap-2.5">
            <LinkButton to="/join" size="lg" fullWidth>
              Join a session
            </LinkButton>
            <LinkButton to="/" variant="secondary" fullWidth>
              Back to home
            </LinkButton>
          </div>
        </CenteredCard>
      </ParticipantShell>
    );
  }

  // 4. Identity cannot be verified for this session
  if (accessCode) {
    return (
      <ParticipantShell header={header}>
        <RecoveryCard
          reason={accessCode}
          retrying={refreshing}
          onRetry={handleRetryRecovery}
          onRejoin={handleRejoin}
        />
      </ParticipantShell>
    );
  }

  // 5. Initial load / transient failure without state
  if (loading && !state) {
    return (
      <ParticipantShell header={header}>
        <Card className="flex flex-col items-center px-6 py-14 text-center">
          <Spinner className="h-7 w-7" label="Loading session" />
          <p className="mt-4 text-sm font-medium text-slate-700">Joining the session…</p>
          <p className="mt-1 text-sm text-slate-500">Fetching the latest question and history.</p>
        </Card>
      </ParticipantShell>
    );
  }

  if (!state) {
    const isOffline = effectiveError?.code === 'network_error';
    const message = effectiveError
      ? effectiveError.message
      : "We couldn't load this session. Please try again.";
    return (
      <ParticipantShell header={header}>
        <CenteredCard
          icon={
            isOffline ? (
              <WifiOff className="h-6 w-6" aria-hidden="true" />
            ) : (
              <AlertCircle className="h-6 w-6" aria-hidden="true" />
            )
          }
          iconClassName={isOffline ? 'bg-amber-50 text-amber-600' : undefined}
          title={isOffline ? 'You’re offline' : 'We couldn’t load the session'}
        >
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-600">
            {isOffline
              ? 'Check your internet connection. Your participant identity is safe on this device — the current question will load as soon as you’re back.'
              : message}
          </p>
          <div className="mx-auto mt-6 flex w-full max-w-xs flex-col gap-2.5">
            <Button
              size="lg"
              fullWidth
              loading={refreshing}
              loadingText="Checking…"
              leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
              onClick={() => void refresh()}
            >
              Try again
            </Button>
            <Button variant="secondary" fullWidth onClick={handleRejoin}>
              Clear saved identity &amp; rejoin
            </Button>
          </div>
        </CenteredCard>
      </ParticipantShell>
    );
  }

  const status = state.session.status;
  const currentQuestion: CurrentQuestion | null = state.current_question;
  const paused = status === 'paused';
  const history = state.history;
  const latest = getLatestAcceptedAnswer(history);
  const answeredCount = history.length;
  const totalQuestions = Math.max(0, state.session.total_questions);
  const progressPercent = computeProgressPercent(answeredCount, totalQuestions);
  const activeError =
    submitError && submitError.questionId === currentQuestion?.id ? submitError : null;
  const ownLatest = latest ? latest.participant_id === identity.participantId : false;

  return (
    <ParticipantShell header={header}>
      <div className="space-y-5">
        {!online ? (
          <Alert tone="warning">
            You&apos;re offline. Your draft is saved on this device — reconnect to submit or see
            new answers.
          </Alert>
        ) : null}

        {raceNotice ? (
          <Alert
            tone="error"
            action={
              <Button
                variant="ghost"
                size="sm"
                className="-my-1 px-2"
                onClick={() => setRaceNotice(null)}
              >
                Dismiss
              </Button>
            }
          >
            {raceNotice.message}
          </Alert>
        ) : null}

        {status === 'waiting' ? (
          <WaitingRoomCard session={state.session} displayName={identity.displayName} />
        ) : null}

        {status === 'completed' ? <CompletedCard state={state} identity={identity} /> : null}

        {status === 'cancelled' ? <CancelledCard state={state} /> : null}

        {(status === 'active' || status === 'paused') && (
          <Card className="p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">
                Question {currentQuestion?.question_number ?? state.session.current_question_order}{' '}
                of {totalQuestions}
              </p>
              {paused ? (
                <Badge tone="amber">
                  <PauseCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  Paused
                </Badge>
              ) : (
                <Badge tone="green">
                  <span className="relative flex h-2 w-2" aria-hidden="true">
                    <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-60 motion-safe:animate-ping" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-600" />
                  </span>
                  Accepting answers
                </Badge>
              )}
            </div>

            <ProgressBar
              value={progressPercent}
              tone={paused ? 'amber' : 'teal'}
              label="Session progress"
              className="mt-3"
            />
            <p className="mt-1.5 text-xs text-slate-500">
              {answeredCount} of {totalQuestions} {pluralize(totalQuestions, 'question')} answered
            </p>

            {currentQuestion ? (
              <>
                <h1 className="mt-5 text-2xl font-semibold leading-snug tracking-tight text-slate-900 break-words whitespace-pre-wrap sm:text-3xl">
                  {currentQuestion.question_text}
                </h1>
                {currentQuestion.helper_text ? (
                  <p className="mt-2.5 text-base leading-relaxed text-slate-600 break-words whitespace-pre-wrap">
                    {currentQuestion.helper_text}
                  </p>
                ) : null}
              </>
            ) : (
              <>
                <h1 className="mt-5 text-2xl font-semibold tracking-tight text-slate-900">
                  Waiting for the next question…
                </h1>
                <p className="mt-2 text-sm text-slate-600">
                  This page updates automatically as soon as the next question opens.
                </p>
              </>
            )}

            {latest ? (
              <div
                role="status"
                aria-live="polite"
                className={cn(
                  'mt-5 rounded-xl border px-4 py-3.5',
                  ownLatest
                    ? 'border-emerald-200 bg-emerald-50'
                    : 'border-slate-200 bg-slate-50',
                )}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <CheckCircle2
                    className={cn(
                      'h-4 w-4 shrink-0',
                      ownLatest ? 'text-emerald-600' : 'text-teal-600',
                    )}
                    aria-hidden="true"
                  />
                  <p
                    className={cn(
                      'text-sm font-semibold',
                      ownLatest ? 'text-emerald-900' : 'text-slate-900',
                    )}
                  >
                    {ownLatest
                      ? 'Your answer was accepted'
                      : `Answered by ${latest.participant_name}`}
                  </p>
                  <Badge tone="slate" className="ml-auto">
                    Question {latest.question_order}
                  </Badge>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-slate-800 break-words whitespace-pre-wrap">
                  {latest.answer_text}
                </p>
                <p className="mt-2 text-xs text-slate-500">
                  {ownLatest
                    ? `Recorded as ${identity.displayName} · ${formatDateTime(latest.submitted_at)}`
                    : formatDateTime(latest.submitted_at)}
                </p>
              </div>
            ) : null}

            {paused ? (
              <Alert tone="warning" className="mt-5" title="Session paused">
                The host paused the session. You can still read the question, but answers are
                disabled until the session resumes.
              </Alert>
            ) : null}

            {activeError ? (
              <Alert
                tone={activeError.tone === 'warning' ? 'warning' : 'error'}
                className="mt-5"
              >
                {activeError.message}
              </Alert>
            ) : null}

            {currentQuestion ? (
              <QuestionAnswerForm
                key={currentQuestion.id}
                sessionId={identity.sessionId}
                questionId={currentQuestion.id}
                paused={paused}
                offline={!online}
                submitting={submitting}
                onSubmit={handleSubmitAnswer}
              />
            ) : (
              <div className="mt-5 border-t border-slate-100 pt-5">
                <Button
                  variant="secondary"
                  fullWidth
                  loading={refreshing}
                  loadingText="Checking…"
                  leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => void refresh()}
                >
                  Check for the next question
                </Button>
              </div>
            )}

            {currentQuestion && !paused ? (
              <p className="mt-4 text-center text-xs leading-relaxed text-slate-400">
                The question moves on for everyone the moment an answer is accepted.
              </p>
            ) : null}
          </Card>
        )}

        {status !== 'waiting' ? <SessionHistoryPanel history={history} /> : null}
      </div>
    </ParticipantShell>
  );
}
