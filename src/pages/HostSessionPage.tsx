import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  BarChart3,
  Download,
  RefreshCw,
  ShieldAlert,
  SearchX,
  WifiOff,
} from 'lucide-react';
import { Alert } from '@/components/common/Alert';
import { Button } from '@/components/common/Button';
import { Card } from '@/components/common/Card';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { LinkButton } from '@/components/common/LinkButton';
import { Spinner } from '@/components/common/Spinner';
import { useToast } from '@/components/common/toast-context';
import { ConnectionIndicator } from '@/components/session/ConnectionIndicator';
import { HostLiveDashboard } from '@/components/session/HostLiveDashboard';
import { SessionLobby } from '@/components/session/SessionLobby';
import { useAuth } from '@/hooks/useAuth';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useRealtimeSession } from '@/hooks/useRealtimeSession';
import { useSession } from '@/hooks/useSession';
import { REFRESH_DEBOUNCE_MS } from '@/lib/constants';
import { getErrorMessage } from '@/lib/errors';
import { SessionStatusBadge } from '@/components/common/Badge';
import { buildResultsCsv, buildResultsCsvFilename, downloadCsv } from '@/services/export.service';
import { endSession, pauseSession, resumeSession, startSession } from '@/services/session.service';
import { isUuid, pluralize } from '@/lib/utils';
import type { PresenceMember, RealtimeHint } from '@/types/session';

type HostAction = 'start' | 'cancel' | 'pause' | 'resume' | 'end';

function getHostErrorCode(error: { code?: string } | null): string | null {
  return error?.code ?? null;
}

function HostStateCard({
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

export function HostSessionPage() {
  const params = useParams<{ id: string }>();
  const { user, profile } = useAuth();
  const { success: toastSuccess, error: toastError } = useToast();
  const rawId = params.id;
  const sessionId = isUuid(rawId) ? rawId : null;

  const { state, loading, error, refresh, refreshing } = useSession(sessionId);
  const online = useOnlineStatus();

  const [pendingAction, setPendingAction] = useState<HostAction | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<'end' | 'cancel' | null>(null);

  const metadataName =
    typeof user?.user_metadata?.display_name === 'string' ? user.user_metadata.display_name : '';
  const hostDisplayName =
    profile?.display_name || metadataName || user?.email?.split('@')[0] || 'Host';

  // ---- Realtime hints (coalesced, reconciled via get_session_state) -------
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
  const realtimeEnabled = Boolean(sessionId && state && isHost);

  const selfPresence = useMemo<PresenceMember | null>(
    () =>
      isHost
        ? { role: 'host', participantId: null, displayName: hostDisplayName }
        : null,
    [isHost, hostDisplayName],
  );

  const { connectionStatus, onlineParticipantIds, presenceSynced } = useRealtimeSession({
    sessionId,
    enabled: realtimeEnabled,
    selfPresence,
    onHint: handleHint,
  });

  // ---- Host actions -------------------------------------------------------
  const runAction = async (
    action: HostAction,
    operation: () => Promise<unknown>,
    successMessage: string,
    fallbackError: string,
  ) => {
    if (pendingAction) return;
    setPendingAction(action);
    setActionError(null);
    try {
      await operation();
      toastSuccess(successMessage);
    } catch (caught) {
      const message = getErrorMessage(caught, fallbackError);
      setActionError(message);
      toastError(message);
    } finally {
      await refresh();
      setPendingAction(null);
      setConfirmDialog(null);
    }
  };

  const handleStart = () => {
    if (!sessionId) return;
    void runAction(
      'start',
      () => startSession(sessionId),
      'Session started — everyone can see Question 1 now.',
      "We couldn't start the session. Please try again.",
    );
  };

  const handlePause = () => {
    if (!sessionId) return;
    void runAction(
      'pause',
      () => pauseSession(sessionId),
      'Session paused. Submissions are disabled until you resume.',
      "We couldn't pause the session. Please try again.",
    );
  };

  const handleResume = () => {
    if (!sessionId) return;
    void runAction(
      'resume',
      () => resumeSession(sessionId),
      'Session resumed. Participants can answer again.',
      "We couldn't resume the session. Please try again.",
    );
  };

  const handleEnd = () => {
    if (!sessionId) return;
    void runAction(
      'end',
      () => endSession(sessionId, false),
      'Session ended.',
      "We couldn't end the session. Please try again.",
    );
  };

  const handleCancel = () => {
    if (!sessionId) return;
    void runAction(
      'cancel',
      () => endSession(sessionId, true),
      'Session cancelled.',
      "We couldn't cancel the session. Please try again.",
    );
  };

  const handleExportCsv = () => {
    if (!state) return;
    try {
      const csv = buildResultsCsv({ session: state.session, history: state.history });
      downloadCsv(buildResultsCsvFilename(state.session.session_code), csv);
      toastSuccess('Results CSV downloaded.');
    } catch {
      toastError("We couldn't export the results. Please try again.");
    }
  };

  /* ------------------------------ Render states ------------------------- */

  if (!sessionId) {
    return (
      <HostStateCard
        icon={<SearchX className="h-6 w-6" aria-hidden="true" />}
        title="Session not found"
        description="This link doesn't point to a valid session. Head back to your dashboard to open one of your sessions."
        actions={
          <>
            <LinkButton to="/dashboard" size="lg" fullWidth>
              Back to dashboard
            </LinkButton>
          </>
        }
      />
    );
  }

  if (loading && !state) {
    return (
      <Card className="flex flex-col items-center px-6 py-16 text-center">
        <Spinner className="h-7 w-7" label="Loading session" />
        <p className="mt-4 text-sm font-medium text-slate-700">Opening your session…</p>
        <p className="mt-1 text-sm text-slate-500">Checking the latest lobby and question state.</p>
      </Card>
    );
  }

  if (!state) {
    const code = getHostErrorCode(error);

    if (code === 'session_not_found') {
      return (
        <HostStateCard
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
        <HostStateCard
          icon={<ShieldAlert className="h-6 w-6" aria-hidden="true" />}
          tone="amber"
          title="You don't have access to this session"
          description="Only the host who created this session can open the host lobby. If it's yours, make sure you're signed in with the same account."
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
    const message = error?.message ?? "We couldn't load this session. Please try again.";
    return (
      <HostStateCard
        icon={
          isOffline ? (
            <WifiOff className="h-6 w-6" aria-hidden="true" />
          ) : (
            <AlertCircle className="h-6 w-6" aria-hidden="true" />
          )
        }
        tone={isOffline ? 'amber' : 'slate'}
        title={isOffline ? "You're offline" : "We couldn't open this session"}
        description={
          isOffline
            ? 'Check your internet connection, then try again. The session keeps running while you reconnect.'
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
      <HostStateCard
        icon={<ShieldAlert className="h-6 w-6" aria-hidden="true" />}
        tone="amber"
        title="You don't have access to this session"
        description="Only the host who created this session can open the host lobby. If it's yours, make sure you're signed in with the same account."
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

  const { session } = state;
  const waiting = session.status === 'waiting';
  const unanswered = Math.max(0, session.total_questions - state.history.length);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <Link
            to="/dashboard"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 transition-colors hover:text-slate-900"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to dashboard
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 break-words sm:text-3xl">
              {session.title}
            </h1>
            <SessionStatusBadge status={session.status} />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>
              Session code{' '}
              <span className="font-mono font-semibold tracking-wider text-slate-800">
                {session.session_code}
              </span>
            </span>
            <span aria-hidden="true">·</span>
            <ConnectionIndicator status={connectionStatus} online={online} />
            {refreshing ? <span>Syncing…</span> : null}
          </div>
        </div>

        {!waiting ? (
          <div className="flex flex-wrap items-center gap-2">
            <LinkButton
              to={`/sessions/${session.id}/results`}
              variant="secondary"
              leftIcon={<BarChart3 className="h-4 w-4" aria-hidden="true" />}
            >
              Results
            </LinkButton>
            <Button
              variant="secondary"
              leftIcon={<Download className="h-4 w-4" aria-hidden="true" />}
              onClick={handleExportCsv}
            >
              Export CSV
            </Button>
          </div>
        ) : null}
      </div>

      {!online ? (
        <Alert tone="warning">
          You&apos;re offline. Controls are disabled until your connection is back — the session
          state will reconcile automatically when you reconnect.
        </Alert>
      ) : null}

      {actionError ? (
        <Alert
          tone="error"
          action={
            <Button
              variant="ghost"
              size="sm"
              className="-my-1 px-2"
              onClick={() => setActionError(null)}
            >
              Dismiss
            </Button>
          }
        >
          {actionError}
        </Alert>
      ) : null}

      {waiting ? (
        <SessionLobby
          state={state}
          onlineParticipantIds={onlineParticipantIds}
          presenceSynced={presenceSynced}
          online={online}
          pendingAction={pendingAction === 'start' || pendingAction === 'cancel' ? pendingAction : null}
          onStart={handleStart}
          onRequestCancel={() => setConfirmDialog('cancel')}
        />
      ) : (
        <HostLiveDashboard
          state={state}
          onlineParticipantIds={onlineParticipantIds}
          presenceSynced={presenceSynced}
          online={online}
          pendingAction={
            pendingAction === 'pause' || pendingAction === 'resume' || pendingAction === 'end'
              ? pendingAction
              : null
          }
          onPause={handlePause}
          onResume={handleResume}
          onRequestEnd={() => setConfirmDialog('end')}
          onExportCsv={handleExportCsv}
        />
      )}

      <ConfirmDialog
        open={confirmDialog === 'end'}
        title="End this session?"
        description="This finishes the session for everyone, closes the current question, and marks the session as completed. Accepted answers are kept in the results."
        confirmLabel="End session"
        loading={pendingAction === 'end'}
        onConfirm={handleEnd}
        onCancel={() => {
          if (!pendingAction) setConfirmDialog(null);
        }}
      >
        {unanswered > 0 ? (
          <Alert tone="warning">
            {unanswered} {pluralize(unanswered, 'question')} still{' '}
            {unanswered === 1 ? 'has' : 'have'} no accepted answer.{' '}
            {unanswered === 1 ? 'It' : 'They'} will remain unanswered in the results.
          </Alert>
        ) : (
          <p className="text-sm text-slate-600">
            Every question already has an accepted answer. Ending now marks the session as
            completed.
          </p>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={confirmDialog === 'cancel'}
        title="Cancel this session?"
        description="This cancels the session before it starts. Everyone in the lobby will see that the session was cancelled, and no answers can be collected."
        confirmLabel="Cancel session"
        loading={pendingAction === 'cancel'}
        onConfirm={handleCancel}
        onCancel={() => {
          if (!pendingAction) setConfirmDialog(null);
        }}
      />
    </div>
  );
}
