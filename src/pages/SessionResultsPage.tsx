import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  Clock,
  Download,
  HelpCircle,
  ListChecks,
  RefreshCw,
  SearchX,
  ShieldAlert,
  Users,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { Alert } from '@/components/common/Alert';
import { Badge, SessionStatusBadge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { Card } from '@/components/common/Card';
import { LinkButton } from '@/components/common/LinkButton';
import { Spinner } from '@/components/common/Spinner';
import { useToast } from '@/components/common/toast-context';
import { ConnectionIndicator } from '@/components/session/ConnectionIndicator';
import { SessionHistoryList } from '@/components/session/SessionHistoryList';
import { useAuth } from '@/hooks/useAuth';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useRealtimeSession } from '@/hooks/useRealtimeSession';
import { useSession } from '@/hooks/useSession';
import { REFRESH_DEBOUNCE_MS } from '@/lib/constants';
import { formatDateTime, isUuid } from '@/lib/utils';
import {
  buildResultsCsv,
  buildResultsCsvFilename,
  buildResultsSummary,
  downloadCsv,
} from '@/services/export.service';
import type { PresenceMember, RealtimeHint } from '@/types/session';

function SummaryCard({
  icon,
  label,
  value,
  hint,
  tone = 'default',
}: {
  icon: ReactNode;
  label: string;
  value: string;
  hint?: string;
  tone?: 'default' | 'success' | 'warning' | 'danger';
}) {
  const iconTone =
    tone === 'success'
      ? 'bg-emerald-50 text-emerald-600'
      : tone === 'warning'
        ? 'bg-amber-50 text-amber-600'
        : tone === 'danger'
          ? 'bg-red-50 text-red-600'
          : 'bg-slate-100 text-slate-600';
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2 text-slate-500">
        <span className={`inline-flex h-7 w-7 items-center justify-center rounded-lg ${iconTone}`}>
          {icon}
        </span>
        <p className="text-xs font-semibold uppercase tracking-wide">{label}</p>
      </div>
      <p className="mt-3 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
        {value}
      </p>
      {hint ? <p className="mt-1 text-xs leading-relaxed text-slate-500">{hint}</p> : null}
    </Card>
  );
}

function ResultsStateCard({
  icon,
  tone = 'slate',
  title,
  description,
  actions,
}: {
  icon: ReactNode;
  tone?: 'slate' | 'amber';
  title: string;
  description: string;
  actions: ReactNode;
}) {
  return (
    <Card className="p-6 text-center sm:p-8">
      <div
        className={
          tone === 'amber'
            ? 'mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-600'
            : 'mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500'
        }
      >
        {icon}
      </div>
      <h1 className="mt-4 text-xl font-semibold tracking-tight text-slate-900">{title}</h1>
      <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-600">{description}</p>
      <div className="mx-auto mt-6 flex w-full max-w-xs flex-col gap-2.5">{actions}</div>
    </Card>
  );
}

export function SessionResultsPage() {
  const params = useParams<{ id: string }>();
  const { user, profile } = useAuth();
  const { success: toastSuccess, error: toastError } = useToast();
  const rawId = params.id;
  const sessionId = isUuid(rawId) ? rawId : null;

  const { state, loading, refreshing, error, refresh } = useSession(sessionId);
  const online = useOnlineStatus();
  const [exportError, setExportError] = useState<string | null>(null);

  const metadataName =
    typeof user?.user_metadata?.display_name === 'string' ? user.user_metadata.display_name : '';
  const hostDisplayName =
    profile?.display_name || metadataName || user?.email?.split('@')[0] || 'Host';

  const stateRef = useRef(state);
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

  const isHost = Boolean(state?.session.is_host);
  const selfPresence = useMemo<PresenceMember | null>(
    () => (isHost ? { role: 'host', participantId: null, displayName: hostDisplayName } : null),
    [isHost, hostDisplayName],
  );
  const { connectionStatus } = useRealtimeSession({
    sessionId,
    enabled: Boolean(sessionId && state && isHost),
    selfPresence,
    onHint: handleHint,
  });

  const handleExportCsv = () => {
    if (!state) return;
    setExportError(null);
    try {
      const csv = buildResultsCsv({ session: state.session, history: state.history });
      downloadCsv(buildResultsCsvFilename(state.session.session_code), csv);
      toastSuccess('Results CSV downloaded.');
    } catch {
      const message = "We couldn't export the results. Please try again.";
      setExportError(message);
      toastError(message);
    }
  };

  if (!sessionId) {
    return (
      <ResultsStateCard
        icon={<SearchX className="h-6 w-6" aria-hidden="true" />}
        title="Session not found"
        description="This link doesn't point to a valid session. Open one of your sessions from the dashboard instead."
        actions={
          <LinkButton to="/dashboard" size="lg" fullWidth>
            Back to dashboard
          </LinkButton>
        }
      />
    );
  }

  if (loading && !state) {
    return (
      <Card className="flex flex-col items-center px-6 py-16 text-center">
        <Spinner className="h-7 w-7" label="Loading results" />
        <p className="mt-4 text-sm font-medium text-slate-700">Loading results…</p>
        <p className="mt-1 text-sm text-slate-500">Gathering the accepted answers for this session.</p>
      </Card>
    );
  }

  if (!state) {
    const code = error?.code ?? null;
    if (code === 'session_not_found') {
      return (
        <ResultsStateCard
          icon={<SearchX className="h-6 w-6" aria-hidden="true" />}
          title="Session not found"
          description="We couldn't find that session. It may have been removed, or the link is incorrect."
          actions={
            <LinkButton to="/dashboard" size="lg" fullWidth>
              Back to dashboard
            </LinkButton>
          }
        />
      );
    }
    if (code === 'forbidden' || code === 'not_authenticated') {
      return (
        <ResultsStateCard
          icon={<ShieldAlert className="h-6 w-6" aria-hidden="true" />}
          tone="amber"
          title="You don't have access to these results"
          description="Only the host who created this session can view its results. If it's yours, make sure you're signed in with the same account."
          actions={
            <>
              <LinkButton to="/dashboard" size="lg" fullWidth>
                Back to dashboard
              </LinkButton>
              <LinkButton to="/auth/login" variant="secondary" fullWidth>
                Sign in with another account
              </LinkButton>
            </>
          }
        />
      );
    }
    const isOffline = code === 'network_error';
    const message = error?.message ?? "We couldn't load these results. Please try again.";
    return (
      <ResultsStateCard
        icon={
          isOffline ? (
            <WifiOff className="h-6 w-6" aria-hidden="true" />
          ) : (
            <AlertCircle className="h-6 w-6" aria-hidden="true" />
          )
        }
        tone={isOffline ? 'amber' : 'slate'}
        title={isOffline ? "You're offline" : "We couldn't load these results"}
        description={
          isOffline
            ? 'Check your internet connection, then try again. Accepted answers are safe on the server.'
            : message
        }
        actions={
          <>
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
            <LinkButton to="/dashboard" variant="secondary" fullWidth>
              Back to dashboard
            </LinkButton>
          </>
        }
      />
    );
  }

  if (!state.session.is_host) {
    return (
      <ResultsStateCard
        icon={<ShieldAlert className="h-6 w-6" aria-hidden="true" />}
        tone="amber"
        title="You don't have access to these results"
        description="Only the host who created this session can view its results. If it's yours, make sure you're signed in with the same account."
        actions={
          <>
            <LinkButton to="/dashboard" size="lg" fullWidth>
              Back to dashboard
            </LinkButton>
            <LinkButton to="/join" variant="secondary" fullWidth>
              Join as a participant instead
            </LinkButton>
          </>
        }
      />
    );
  }

  const { session, history } = state;
  const summary = buildResultsSummary({
    session,
    history,
    serverTime: state.server_time,
  });
  const answeredCount = history.length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <Link
            to={`/sessions/${session.id}/host`}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 transition-colors hover:text-slate-900"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to session
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
              Session results
            </h1>
            <SessionStatusBadge status={session.status} showPulse={false} />
          </div>
          <p className="mt-1.5 text-sm text-slate-600">
            <span className="font-medium text-slate-900">{session.title}</span> · Session code{' '}
            <span className="font-mono font-semibold tracking-wider text-slate-800">
              {session.session_code}
            </span>
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <ConnectionIndicator status={connectionStatus} online={online} />
            {refreshing ? <span>Syncing…</span> : null}
            <span>Updates live while the session is running.</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            leftIcon={<Download className="h-4 w-4" aria-hidden="true" />}
            onClick={handleExportCsv}
          >
            Export CSV
          </Button>
        </div>
      </div>

      {exportError ? <Alert tone="error">{exportError}</Alert> : null}

      {/* Summary cards */}
      <section aria-label="Results summary" className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-6">
        <SummaryCard
          icon={<ListChecks className="h-4 w-4" aria-hidden="true" />}
          label="Total questions"
          value={String(summary.totalQuestions)}
        />
        <SummaryCard
          icon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
          label="Answered"
          value={String(summary.answeredQuestions)}
          hint={`${summary.progressPercent}% complete`}
          tone="success"
        />
        <SummaryCard
          icon={<HelpCircle className="h-4 w-4" aria-hidden="true" />}
          label="Unanswered"
          value={String(summary.unansweredQuestions)}
          tone={summary.unansweredQuestions > 0 ? 'warning' : 'default'}
        />
        <SummaryCard
          icon={<Users className="h-4 w-4" aria-hidden="true" />}
          label="Participants"
          value={String(summary.totalParticipants)}
        />
        <SummaryCard
          icon={
            session.status === 'cancelled' ? (
              <XCircle className="h-4 w-4" aria-hidden="true" />
            ) : session.status === 'completed' ? (
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            ) : (
              <BarChart3 className="h-4 w-4" aria-hidden="true" />
            )
          }
          label="Status"
          value={
            session.status === 'completed'
              ? 'Completed'
              : session.status === 'cancelled'
                ? 'Cancelled'
                : session.status === 'paused'
                  ? 'Paused'
                  : session.status === 'active'
                    ? 'Active'
                    : 'Waiting'
          }
          tone={
            session.status === 'cancelled'
              ? 'danger'
              : session.status === 'completed'
                ? 'success'
                : 'default'
          }
        />
        <SummaryCard
          icon={<Clock className="h-4 w-4" aria-hidden="true" />}
          label="Duration"
          value={summary.durationLabel}
          hint={session.started_at ? undefined : 'Not started yet'}
        />
      </section>

      {/* Session metadata */}
      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-semibold tracking-tight text-slate-900">
            Session details
          </h2>
          <Badge tone={session.status === 'completed' ? 'green' : session.status === 'cancelled' ? 'red' : 'teal'}>
            {session.status === 'completed'
              ? 'Completed'
              : session.status === 'cancelled'
                ? 'Cancelled'
                : 'In progress'}
          </Badge>
        </div>
        <dl className="mt-4 grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Questionnaire
            </dt>
            <dd className="mt-1 font-medium text-slate-900 break-words">
              {session.questionnaire_title}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Session code
            </dt>
            <dd className="mt-1 font-mono font-semibold tracking-wider text-slate-900">
              {session.session_code}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Session ID
            </dt>
            <dd className="mt-1 font-mono text-[11px] leading-relaxed text-slate-600 break-all">
              {session.id}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Created
            </dt>
            <dd className="mt-1 text-slate-800">{formatDateTime(session.created_at)}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Started
            </dt>
            <dd className="mt-1 text-slate-800">
              {session.started_at ? formatDateTime(session.started_at) : 'Not started'}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
              {session.completed_at ? 'Finished' : 'Ended'}
            </dt>
            <dd className="mt-1 text-slate-800">
              {session.completed_at ? formatDateTime(session.completed_at) : 'Still in progress'}
            </dd>
          </div>
        </dl>
      </Card>

      {/* Accepted answers */}
      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-semibold tracking-tight text-slate-900">
            Accepted answers
          </h2>
          <Badge tone={answeredCount > 0 ? 'teal' : 'slate'}>{answeredCount}</Badge>
          <p className="ml-auto text-xs text-slate-500">
            {answeredCount} of {summary.totalQuestions} questions answered
          </p>
        </div>
        <div className="mt-4">
          <SessionHistoryList
            history={history}
            showParticipantId
            emptyMessage="No accepted answers yet. Answers will appear here as soon as someone submits the first one."
          />
        </div>
      </Card>
    </div>
  );
}
