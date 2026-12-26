import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Calendar,
  Clock,
  Copy,
  Eye,
  FilePlus2,
  FileText,
  History,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { Alert } from '@/components/common/Alert';
import { Badge, SessionStatusBadge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { Card } from '@/components/common/Card';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { EmptyState } from '@/components/common/EmptyState';
import { LinkButton } from '@/components/common/LinkButton';
import { Modal } from '@/components/common/Modal';
import { useToast } from '@/components/common/toast-context';
import { useAuth } from '@/hooks/useAuth';
import { LIVE_SESSION_STATUSES, TERMINAL_SESSION_STATUSES } from '@/lib/constants';
import { getErrorMessage } from '@/lib/errors';
import { getAnsweredCountFromOrder } from '@/lib/session-utils';
import { formatDate, formatDateTime, pluralize } from '@/lib/utils';
import { deleteQuestionnaire, duplicateQuestionnaire, listQuestionnaires } from '@/services/questionnaire.service';
import { createLiveSession, listHostSessions } from '@/services/session.service';
import type { QuestionnaireSummary } from '@/types/questionnaire';
import type { HostSessionSummary, SessionStatus } from '@/types/session';

function isLiveStatus(status: SessionStatus): boolean {
  return LIVE_SESSION_STATUSES.includes(status);
}

function isTerminalStatus(status: SessionStatus): boolean {
  return TERMINAL_SESSION_STATUSES.includes(status);
}

function DashboardSkeleton() {
  return (
    <div
      className="grid gap-4 md:grid-cols-2 lg:grid-cols-3"
      role="status"
      aria-label="Loading your questionnaires"
    >
      {[0, 1, 2].map((item) => (
        <div
          key={item}
          className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="h-5 w-2/3 animate-pulse rounded bg-slate-200" />
            <div className="h-5 w-14 animate-pulse rounded-full bg-slate-100" />
          </div>
          <div className="mt-3 h-4 w-full animate-pulse rounded bg-slate-100" />
          <div className="mt-2 h-4 w-4/5 animate-pulse rounded bg-slate-100" />
          <div className="mt-5 h-3 w-1/2 animate-pulse rounded bg-slate-100" />
          <div className="mt-4 flex gap-2">
            <div className="h-9 flex-1 animate-pulse rounded-lg bg-slate-100" />
            <div className="h-9 w-20 animate-pulse rounded-lg bg-slate-100" />
          </div>
        </div>
      ))}
    </div>
  );
}

function SessionRow({
  session,
  onOpen,
}: {
  session: HostSessionSummary;
  onOpen?: () => void;
}) {
  const answered = getAnsweredCountFromOrder(session.totalQuestions, session.currentQuestionOrder);
  const live = isLiveStatus(session.status);
  const terminal = isTerminalStatus(session.status);

  return (
    <li className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate text-sm font-semibold text-slate-900">{session.title}</p>
          <SessionStatusBadge status={session.status} showPulse={false} />
        </div>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
          <span className="font-mono font-semibold tracking-wider text-slate-700">
            {session.sessionCode}
          </span>
          <span>
            {answered} / {session.totalQuestions}{' '}
            {pluralize(session.totalQuestions, 'question')} answered
          </span>
          <span>Created {formatDateTime(session.createdAt)}</span>
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        {live ? (
          <LinkButton to={`/sessions/${session.id}/host`} size="sm" onClick={onOpen}>
            Open session
          </LinkButton>
        ) : null}
        {terminal ? (
          <LinkButton to={`/sessions/${session.id}/results`} size="sm" variant="secondary" onClick={onOpen}>
            View results
          </LinkButton>
        ) : null}
      </div>
    </li>
  );
}

export function DashboardPage() {
  const { user, profile, isAnonymous } = useAuth();
  const navigate = useNavigate();
  const { success: toastSuccess, error: toastError } = useToast();

  const [questionnaires, setQuestionnaires] = useState<QuestionnaireSummary[]>([]);
  const [sessions, setSessions] = useState<HostSessionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [startingId, setStartingId] = useState<string | null>(null);
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<QuestionnaireSummary | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [sessionsTarget, setSessionsTarget] = useState<QuestionnaireSummary | null>(null);

  const metadataName =
    typeof user?.user_metadata?.display_name === 'string' ? user.user_metadata.display_name : '';
  const displayName =
    profile?.display_name || metadataName || user?.email?.split('@')[0] || 'Host';
  const firstName = displayName.split(/\s+/)[0] || displayName;

  useEffect(() => {
    let active = true;
    void Promise.all([listQuestionnaires(), listHostSessions()])
      .then(([questionnaireRows, sessionRows]) => {
        if (!active) return;
        setQuestionnaires(questionnaireRows);
        setSessions(sessionRows);
      })
      .catch((caught) => {
        if (!active) return;
        setLoadError(
          getErrorMessage(caught, "We couldn't load your dashboard. Please try again."),
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reloadTick]);

  const reload = () => {
    setLoading(true);
    setLoadError(null);
    setReloadTick((tick) => tick + 1);
  };

  const handleStartSession = async (questionnaire: QuestionnaireSummary) => {
    if (startingId) return;
    setStartingId(questionnaire.id);
    try {
      const session = await createLiveSession(questionnaire.id);
      navigate(`/sessions/${session.id}/host`);
    } catch (caught) {
      toastError(
        getErrorMessage(
          caught,
          "We couldn't start a session for this questionnaire. Please try again.",
        ),
      );
    } finally {
      setStartingId(null);
    }
  };

  const handleDuplicate = async (questionnaire: QuestionnaireSummary) => {
    if (duplicatingId) return;
    setDuplicatingId(questionnaire.id);
    try {
      const result = await duplicateQuestionnaire(questionnaire.id);
      toastSuccess(`Duplicated "${questionnaire.title}".`);
      reload();
      navigate(`/questionnaires/${result.questionnaire_id}/edit`);
    } catch (caught) {
      toastError(
        getErrorMessage(caught, "We couldn't duplicate that questionnaire. Please try again."),
      );
    } finally {
      setDuplicatingId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await deleteQuestionnaire(deleteTarget.id);
      toastSuccess(`Deleted "${deleteTarget.title}".`);
      setDeleteTarget(null);
      reload();
    } catch (caught) {
      toastError(
        getErrorMessage(caught, "We couldn't delete that questionnaire. Please try again."),
      );
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const recentSessions = sessions.slice(0, 6);
  const sessionsForQuestionnaire = sessionsTarget
    ? sessions.filter((session) => session.questionnaireId === sessionsTarget.id)
    : [];
  const liveQuestionnaireCount = questionnaires.filter((q) => q.liveSessionCount > 0).length;

  return (
    <div className="space-y-8">
      {/* Welcome */}
      <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">
            Host dashboard
          </p>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
            Welcome back{isAnonymous ? '' : `, ${firstName}`}
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600">
            Build a questionnaire, open a live session, and watch answers roll in one shared
            question at a time.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <LinkButton
            to="/questionnaires/new"
            leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
          >
            New questionnaire
          </LinkButton>
        </div>
      </section>

      {!loading && !loadError && questionnaires.length > 0 ? (
        <section
          aria-label="Overview"
          className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4"
        >
          <Card className="p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Questionnaires
            </p>
            <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {questionnaires.length}
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Live now
            </p>
            <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {liveQuestionnaireCount}
            </p>
          </Card>
          <Card className="hidden p-4 sm:block">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Sessions hosted
            </p>
            <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {sessions.length}
            </p>
          </Card>
        </section>
      ) : null}

      {/* Questionnaires */}
      <section aria-labelledby="questionnaires-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2
              id="questionnaires-heading"
              className="text-lg font-semibold tracking-tight text-slate-900"
            >
              Your questionnaires
            </h2>
            <p className="mt-0.5 text-sm text-slate-500">
              A questionnaire can be reused for as many live sessions as you like.
            </p>
          </div>
          {!loading && !loadError && questionnaires.length > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
              onClick={reload}
            >
              Refresh
            </Button>
          ) : null}
        </div>

        {loading ? (
          <DashboardSkeleton />
        ) : loadError ? (
          <Card className="flex flex-col items-start gap-3 p-5">
            <Alert tone="error" className="w-full">
              {loadError}
            </Alert>
            <Button
              leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
              onClick={reload}
            >
              Try again
            </Button>
          </Card>
        ) : questionnaires.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="No questionnaires yet"
            description="Create your first questionnaire to start running live collaborative sessions. Add a few text questions, reorder them, and go live."
            action={
              <LinkButton
                to="/questionnaires/new"
                leftIcon={<FilePlus2 className="h-4 w-4" aria-hidden="true" />}
              >
                Create your first questionnaire
              </LinkButton>
            }
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {questionnaires.map((questionnaire) => {
              const ready = questionnaire.questionCount > 0;
              const isStarting = startingId === questionnaire.id;
              const isDuplicating = duplicatingId === questionnaire.id;
              const busy = Boolean(startingId || duplicatingId || deleting);
              const hasLive = questionnaire.liveSessionCount > 0;

              return (
                <Card
                  key={questionnaire.id}
                  className="flex flex-col p-5"
                  data-testid="questionnaire-card"
                >
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="min-w-0 text-base font-semibold leading-snug tracking-tight text-slate-900 break-words">
                      <Link
                        to={`/questionnaires/${questionnaire.id}`}
                        className="rounded-sm underline-offset-2 hover:text-teal-800 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
                      >
                        {questionnaire.title}
                      </Link>
                    </h3>
                    <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                      {hasLive ? (
                        <Badge tone="green">
                          <span className="relative flex h-2 w-2" aria-hidden="true">
                            <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-60 motion-safe:animate-ping" />
                            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-600" />
                          </span>
                          Live now
                        </Badge>
                      ) : null}
                      <Badge tone={ready ? 'teal' : 'slate'}>{ready ? 'Ready' : 'Draft'}</Badge>
                    </div>
                  </div>

                  {questionnaire.description ? (
                    <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-slate-600 break-words">
                      {questionnaire.description}
                    </p>
                  ) : (
                    <p className="mt-2 text-sm italic text-slate-400">No description</p>
                  )}

                  <dl className="mt-4 space-y-1.5 text-xs text-slate-500">
                    <div className="flex items-center gap-1.5">
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      <dt className="sr-only">Questions</dt>
                      <dd>
                        {questionnaire.questionCount}{' '}
                        {pluralize(questionnaire.questionCount, 'question')}
                        {hasLive
                          ? ` · ${questionnaire.liveSessionCount} live ${pluralize(questionnaire.liveSessionCount, 'session')}`
                          : questionnaire.totalSessionCount > 0
                            ? ` · ${questionnaire.totalSessionCount} ${pluralize(questionnaire.totalSessionCount, 'session')} hosted`
                            : ''}
                      </dd>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                      <dt className="sr-only">Created</dt>
                      <dd>Created {formatDate(questionnaire.createdAt)}</dd>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      <dt className="sr-only">Last updated</dt>
                      <dd>Updated {formatDate(questionnaire.updatedAt)}</dd>
                    </div>
                  </dl>

                  <div className="mt-4 flex-1" />

                  <div className="space-y-2 border-t border-slate-100 pt-4">
                    <Button
                      fullWidth
                      leftIcon={<Play className="h-4 w-4" aria-hidden="true" />}
                      loading={isStarting}
                      loadingText="Opening lobby…"
                      disabled={!ready || busy}
                      title={!ready ? 'Add at least one question before starting' : undefined}
                      onClick={() => void handleStartSession(questionnaire)}
                    >
                      Start session
                    </Button>
                    <div className="grid grid-cols-2 gap-2">
                      <LinkButton
                        to={`/questionnaires/${questionnaire.id}`}
                        variant="secondary"
                        size="sm"
                        leftIcon={<Eye className="h-4 w-4" aria-hidden="true" />}
                      >
                        Open
                      </LinkButton>
                      <LinkButton
                        to={`/questionnaires/${questionnaire.id}/edit`}
                        variant="secondary"
                        size="sm"
                        leftIcon={<Pencil className="h-4 w-4" aria-hidden="true" />}
                      >
                        Edit
                      </LinkButton>
                      <Button
                        variant="secondary"
                        size="sm"
                        leftIcon={<Copy className="h-4 w-4" aria-hidden="true" />}
                        loading={isDuplicating}
                        loadingText="Copying…"
                        disabled={busy}
                        onClick={() => void handleDuplicate(questionnaire)}
                      >
                        Duplicate
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        leftIcon={<History className="h-4 w-4" aria-hidden="true" />}
                        disabled={busy}
                        onClick={() => setSessionsTarget(questionnaire)}
                      >
                        Sessions
                      </Button>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      fullWidth
                      className="text-red-600 hover:bg-red-50 hover:text-red-700"
                      leftIcon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
                      disabled={busy}
                      onClick={() => setDeleteTarget(questionnaire)}
                    >
                      Delete
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* Recent sessions */}
      {!loading && !loadError && recentSessions.length > 0 ? (
        <section aria-labelledby="recent-sessions-heading" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2
                id="recent-sessions-heading"
                className="text-lg font-semibold tracking-tight text-slate-900"
              >
                Recent sessions
              </h2>
              <p className="mt-0.5 text-sm text-slate-500">
                Jump back into a live session or open the results of a finished one.
              </p>
            </div>
          </div>
          <ul className="space-y-3" aria-label="Recent sessions">
            {recentSessions.map((session) => (
              <SessionRow key={session.id} session={session} />
            ))}
          </ul>
        </section>
      ) : null}

      {/* Per-questionnaire sessions modal */}
      <Modal
        open={Boolean(sessionsTarget)}
        onClose={() => setSessionsTarget(null)}
        title={sessionsTarget ? `Sessions — ${sessionsTarget.title}` : 'Sessions'}
        description="Every session created from this questionnaire, newest first."
        size="lg"
        footer={
          <Button variant="secondary" onClick={() => setSessionsTarget(null)}>
            Close
          </Button>
        }
      >
        {sessionsForQuestionnaire.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-8 text-center text-sm text-slate-500">
            No sessions yet for this questionnaire. Start a session to open a lobby and share the
            joining code.
          </p>
        ) : (
          <ul className="space-y-3" aria-label="Sessions for this questionnaire">
            {sessionsForQuestionnaire.map((session) => (
              <SessionRow
                key={session.id}
                session={session}
                onOpen={() => setSessionsTarget(null)}
              />
            ))}
          </ul>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={deleteTarget ? `Delete "${deleteTarget.title}"?` : 'Delete questionnaire?'}
        description="The questionnaire and its questions will be permanently deleted. Sessions already hosted from it — and their results — remain available."
        confirmLabel="Delete questionnaire"
        loading={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      >
        {deleteTarget && deleteTarget.liveSessionCount > 0 ? (
          <Alert tone="warning">
            {deleteTarget.liveSessionCount}{' '}
            {pluralize(deleteTarget.liveSessionCount, 'live session')} currently use this
            questionnaire. They keep their own question snapshot, so they&apos;ll keep working —
            but this questionnaire won&apos;t be reusable afterwards.
          </Alert>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
