import { useState, type ReactNode } from 'react';
import {
  Activity,
  CheckCircle2,
  Download,
  ListChecks,
  Pause,
  Play,
  QrCode,
  Square,
  Users,
  XCircle,
} from 'lucide-react';
import { Alert } from '@/components/common/Alert';
import { Avatar } from '@/components/common/Avatar';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { Card } from '@/components/common/Card';
import { CopyButton } from '@/components/common/CopyButton';
import { Input } from '@/components/common/Input';
import { LinkButton } from '@/components/common/LinkButton';
import { Modal } from '@/components/common/Modal';
import { ProgressBar } from '@/components/common/ProgressBar';
import { SESSION_STATUS_META } from '@/lib/constants';
import {
  computeProgressPercent,
  describeCompletion,
  getLatestAcceptedAnswer,
} from '@/lib/session-utils';
import { cn, formatDateTime, formatDuration, formatTime, getJoinUrl, pluralize } from '@/lib/utils';
import type { SessionHistoryItem, SessionState } from '@/types/session';
import { JoinQrCode } from './JoinQrCode';
import { SessionHistoryList } from './SessionHistoryList';

export interface HostLiveDashboardProps {
  state: SessionState;
  onlineParticipantIds: ReadonlySet<string>;
  presenceSynced: boolean;
  online: boolean;
  pendingAction: 'pause' | 'resume' | 'end' | null;
  onPause: () => void;
  onResume: () => void;
  onRequestEnd: () => void;
  onExportCsv: () => void;
}

function StatCard({
  icon,
  label,
  value,
  hint,
  children,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  hint?: string;
  children?: ReactNode;
}) {
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex items-center gap-2 text-slate-500">
        <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
          {icon}
        </span>
        <p className="text-xs font-semibold uppercase tracking-wide">{label}</p>
      </div>
      <p className="mt-3 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
        {value}
      </p>
      {children}
      {hint ? <p className="mt-1 text-xs leading-relaxed text-slate-500">{hint}</p> : null}
    </Card>
  );
}

function LatestAnswer({ item }: { item: SessionHistoryItem }) {
  return (
    <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          Latest accepted answer
        </span>
        <Badge tone="slate">Question {item.question_order}</Badge>
        <time dateTime={item.submitted_at} className="ml-auto text-xs text-slate-500">
          {formatDateTime(item.submitted_at)}
        </time>
      </div>
      <p className="mt-2 text-sm font-medium leading-relaxed text-slate-900 break-words whitespace-pre-wrap">
        {item.answer_text}
      </p>
      <div className="mt-3 flex items-center gap-2 text-xs text-slate-500">
        <Avatar name={item.participant_name} className="h-6 w-6 text-[10px]" />
        <span className="font-medium text-slate-700">{item.participant_name}</span>
      </div>
    </div>
  );
}

/**
 * Host's live view of a running / paused / finished session. Everything shown
 * comes from the authoritative session snapshot; questions advance only when
 * the database accepts an answer.
 */
export function HostLiveDashboard({
  state,
  onlineParticipantIds,
  presenceSynced,
  online,
  pendingAction,
  onPause,
  onResume,
  onRequestEnd,
  onExportCsv,
}: HostLiveDashboardProps) {
  const [qrOpen, setQrOpen] = useState(false);
  const { session, current_question: currentQuestion, history } = state;
  const { status } = session;
  const joinUrl = getJoinUrl(session.session_code);
  const isTerminal = status === 'completed' || status === 'cancelled';
  const isPaused = status === 'paused';

  const totalQuestions = Math.max(0, session.total_questions);
  const answeredCount = history.length;
  const unansweredCount = Math.max(0, totalQuestions - answeredCount);
  const progressPercent = computeProgressPercent(answeredCount, totalQuestions);
  const latest = getLatestAcceptedAnswer(history);
  const participants = (state.participants ?? [])
    .slice()
    .sort((a, b) => Date.parse(a.joined_at) - Date.parse(b.joined_at));
  const onlineCount = participants.filter((participant) =>
    onlineParticipantIds.has(participant.id),
  ).length;
  const busy = pendingAction !== null;
  const controlsDisabled = busy || !online;
  const statusMeta = SESSION_STATUS_META[status];
  const durationLabel = session.started_at
    ? formatDuration(session.started_at, session.completed_at)
    : '—';

  return (
    <div className="space-y-6">
      {/* Share strip (hidden once the session is over) */}
      {!isTerminal ? (
        <Card className="p-4 sm:p-5">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Session code
                </p>
                <p
                  className="mt-0.5 font-mono text-2xl font-semibold tracking-[0.2em] text-slate-900"
                  data-testid="session-code"
                >
                  {session.session_code}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <CopyButton
                  value={session.session_code}
                  label="Copy code"
                  copiedLabel="Code copied!"
                  size="sm"
                />
                <CopyButton
                  value={joinUrl}
                  label="Copy link"
                  copiedLabel="Link copied!"
                  size="sm"
                />
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<QrCode className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => setQrOpen(true)}
                >
                  QR code
                </Button>
              </div>
            </div>

            <div className="min-w-0 flex-1 xl:max-w-md">
              <label
                htmlFor="host-join-link"
                className="text-xs font-semibold uppercase tracking-wide text-slate-500"
              >
                Join link
              </label>
              <div className="mt-2">
                <Input
                  id="host-join-link"
                  readOnly
                  value={joinUrl}
                  className="h-9 font-mono text-xs"
                  onFocus={(event) => event.currentTarget.select()}
                />
              </div>
            </div>
          </div>
        </Card>
      ) : null}

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard
          icon={<Users className="h-4 w-4" aria-hidden="true" />}
          label="Participants"
          value={String(session.participant_count)}
          hint={
            presenceSynced
              ? `${onlineCount} online now`
              : 'Checking who is online…'
          }
        />
        <StatCard
          icon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
          label="Answered"
          value={`${answeredCount} / ${totalQuestions}`}
          hint={`${unansweredCount} ${pluralize(unansweredCount, 'question')} left`}
        />
        <StatCard
          icon={<Activity className="h-4 w-4" aria-hidden="true" />}
          label="Progress"
          value={`${progressPercent}%`}
        >
          <ProgressBar
            value={progressPercent}
            tone={isTerminal && status === 'cancelled' ? 'red' : 'teal'}
            label="Session progress"
            className="mt-3"
          />
        </StatCard>
        <StatCard
          icon={<ListChecks className="h-4 w-4" aria-hidden="true" />}
          label="Current question"
          value={
            isTerminal
              ? '—'
              : currentQuestion
                ? `${currentQuestion.question_number} of ${currentQuestion.total_questions}`
                : '—'
          }
          hint={isTerminal ? 'Session finished' : statusMeta.description}
        />
      </div>

      {/* Main grid */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* Current question / terminal summary */}
        <div className="lg:col-start-1 lg:row-start-1">
          {isTerminal ? (
            <Card className="p-5 sm:p-6">
              <div className="flex flex-col items-start gap-4 sm:flex-row">
                <div
                  className={cn(
                    'flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl',
                    status === 'completed'
                      ? 'bg-emerald-50 text-emerald-600'
                      : 'bg-red-50 text-red-600',
                  )}
                >
                  {status === 'completed' ? (
                    <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
                  ) : (
                    <XCircle className="h-6 w-6" aria-hidden="true" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="text-xl font-semibold tracking-tight text-slate-900">
                    {status === 'completed' ? 'Session completed' : 'Session cancelled'}
                  </h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                    {describeCompletion({
                      status,
                      answeredCount,
                      totalQuestions,
                    })}
                  </p>
                  <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                    <div className="rounded-lg bg-slate-50 px-3 py-2">
                      <dt className="text-xs text-slate-500">Answered</dt>
                      <dd className="mt-0.5 font-semibold text-slate-900 tabular-nums">
                        {answeredCount} of {totalQuestions}
                      </dd>
                    </div>
                    <div className="rounded-lg bg-slate-50 px-3 py-2">
                      <dt className="text-xs text-slate-500">Participants</dt>
                      <dd className="mt-0.5 font-semibold text-slate-900 tabular-nums">
                        {session.participant_count}
                      </dd>
                    </div>
                    <div className="rounded-lg bg-slate-50 px-3 py-2">
                      <dt className="text-xs text-slate-500">Duration</dt>
                      <dd className="mt-0.5 font-semibold text-slate-900 tabular-nums">
                        {durationLabel}
                      </dd>
                    </div>
                  </dl>
                  <div className="mt-5 flex flex-wrap gap-2">
                    <LinkButton
                      to={`/sessions/${session.id}/results`}
                      leftIcon={<Activity className="h-4 w-4" aria-hidden="true" />}
                    >
                      View full results
                    </LinkButton>
                    <Button
                      variant="secondary"
                      leftIcon={<Download className="h-4 w-4" aria-hidden="true" />}
                      onClick={onExportCsv}
                    >
                      Export CSV
                    </Button>
                  </div>
                </div>
              </div>
            </Card>
          ) : (
            <Card className="p-5 sm:p-6">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="slate">
                  Question {currentQuestion?.question_number ?? session.current_question_order}{' '}
                  of {totalQuestions}
                </Badge>
                {isPaused ? (
                  <Badge tone="amber">
                    <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                    Paused — submissions disabled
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

              {currentQuestion ? (
                <>
                  <h2 className="mt-4 text-xl font-semibold leading-snug tracking-tight text-slate-900 break-words whitespace-pre-wrap sm:text-2xl">
                    {currentQuestion.question_text}
                  </h2>
                  {currentQuestion.helper_text ? (
                    <p className="mt-2 text-sm leading-relaxed text-slate-500 break-words whitespace-pre-wrap">
                      {currentQuestion.helper_text}
                    </p>
                  ) : null}
                </>
              ) : (
                <div className="mt-4">
                  <h2 className="text-xl font-semibold tracking-tight text-slate-900">
                    Waiting for the next question…
                  </h2>
                  <p className="mt-1.5 text-sm text-slate-500">
                    This screen updates automatically as soon as the session state changes.
                  </p>
                </div>
              )}

              {isPaused ? (
                <Alert tone="warning" className="mt-5" title="Session paused">
                  Participants can still read the current question, but nobody can submit an
                  answer until you resume.
                </Alert>
              ) : null}

              {latest ? (
                <LatestAnswer item={latest} />
              ) : (
                <p className="mt-5 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-4 text-sm leading-relaxed text-slate-500">
                  No answers accepted yet. The first valid submission wins the question and
                  moves everyone to the next one automatically.
                </p>
              )}

              {!isPaused ? (
                <p className="mt-4 text-xs leading-relaxed text-slate-500">
                  There is no manual advance — the session moves on the moment an answer is
                  accepted.
                </p>
              ) : null}
            </Card>
          )}
        </div>

        {/* Host controls (only while the session can still be controlled) */}
        {!isTerminal ? (
          <div className="lg:col-start-2 lg:row-start-1">
            <Card className="p-5">
              <h2 className="text-base font-semibold tracking-tight text-slate-900">
                Host controls
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-slate-500">
                {isPaused
                  ? 'Resume to let participants answer the current question again.'
                  : 'Pause to temporarily stop submissions, or end the session when you are done.'}
              </p>

              {!online ? (
                <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-800">
                  You&apos;re offline. Controls are disabled until you reconnect.
                </p>
              ) : null}

              <div className="mt-4 space-y-2.5">
                {isPaused ? (
                  <Button
                    fullWidth
                    leftIcon={<Play className="h-4 w-4" aria-hidden="true" />}
                    loading={pendingAction === 'resume'}
                    loadingText="Resuming…"
                    disabled={controlsDisabled}
                    onClick={onResume}
                  >
                    Resume session
                  </Button>
                ) : (
                  <Button
                    variant="secondary"
                    fullWidth
                    leftIcon={<Pause className="h-4 w-4" aria-hidden="true" />}
                    loading={pendingAction === 'pause'}
                    loadingText="Pausing…"
                    disabled={controlsDisabled}
                    onClick={onPause}
                  >
                    Pause session
                  </Button>
                )}
                <Button
                  variant="dangerOutline"
                  fullWidth
                  leftIcon={<Square className="h-4 w-4" aria-hidden="true" />}
                  loading={pendingAction === 'end'}
                  loadingText="Ending…"
                  disabled={controlsDisabled}
                  onClick={onRequestEnd}
                >
                  End session
                </Button>
              </div>
            </Card>
          </div>
        ) : null}

        {/* Participants */}
        <div className="lg:col-start-2 lg:row-start-2">
          <Card className="p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold tracking-tight text-slate-900">
                  Participants
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  {participants.length} {pluralize(participants.length, 'person', 'people')} joined
                  {presenceSynced ? ` · ${onlineCount} online` : ''}
                </p>
              </div>
              <Badge tone="teal" className="mt-0.5">
                {participants.length}
              </Badge>
            </div>

            <div className="mt-4">
              {participants.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-6 text-center text-sm text-slate-500">
                  No one has joined yet. Share the session code or link above.
                </p>
              ) : (
                <ul className="divide-y divide-slate-100" aria-label="Session participants">
                  {participants.map((participant) => {
                    const isOnline = presenceSynced && onlineParticipantIds.has(participant.id);
                    return (
                      <li key={participant.id} className="flex items-start gap-3 py-3">
                        <div className="relative shrink-0">
                          <Avatar name={participant.display_name} size="sm" />
                          <span
                            className={cn(
                              'absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white',
                              !presenceSynced
                                ? 'bg-slate-300'
                                : isOnline
                                  ? 'bg-emerald-500'
                                  : 'bg-slate-300',
                            )}
                            aria-hidden="true"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-sm font-medium text-slate-900">
                              {participant.display_name}
                            </p>
                            <span
                              className={cn(
                                'inline-flex shrink-0 items-center gap-1 text-xs font-medium',
                                !presenceSynced
                                  ? 'text-slate-400'
                                  : isOnline
                                    ? 'text-emerald-700'
                                    : 'text-slate-400',
                              )}
                            >
                              <span
                                className={cn(
                                  'h-1.5 w-1.5 rounded-full',
                                  !presenceSynced
                                    ? 'bg-slate-300'
                                    : isOnline
                                      ? 'bg-emerald-500'
                                      : 'bg-slate-300',
                                )}
                                aria-hidden="true"
                              />
                              {!presenceSynced ? 'Checking…' : isOnline ? 'Online' : 'Offline'}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-slate-500">
                            Joined {formatTime(participant.joined_at)} · Last seen{' '}
                            {formatTime(participant.last_seen_at)}
                          </p>
                          <p className="mt-0.5 font-mono text-[11px] leading-relaxed text-slate-400 break-all">
                            {participant.id}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </Card>
        </div>

        {/* Answer history */}
        <div className="lg:col-start-1 lg:row-start-2">
          <Card className="p-5 sm:p-6">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold tracking-tight text-slate-900">
                Answer history
              </h2>
              <Badge tone={history.length > 0 ? 'teal' : 'slate'}>{history.length}</Badge>
              <p className="ml-auto text-xs text-slate-500">
                Read-only · in question order
              </p>
            </div>
            <div className="mt-4">
              <SessionHistoryList
                history={history}
                emptyMessage="Accepted answers will appear here as participants submit them."
              />
            </div>
          </Card>
        </div>
      </div>

      <Modal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        title="Invite with a QR code"
        description="Point a phone camera at the code to open the join page."
        size="sm"
        footer={
          <Button variant="secondary" onClick={() => setQrOpen(false)}>
            Close
          </Button>
        }
      >
        <div className="flex flex-col items-center gap-4 text-center">
          <JoinQrCode
            value={joinUrl}
            size={208}
            title={`QR code to join ${session.title}`}
          />
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Session code
            </p>
            <p className="mt-1 font-mono text-2xl font-semibold tracking-[0.24em] text-slate-900">
              {session.session_code}
            </p>
          </div>
          <div className="w-full">
            <label htmlFor="qr-modal-join-link" className="sr-only">
              Joining link
            </label>
            <div className="flex items-center gap-2">
              <Input
                id="qr-modal-join-link"
                readOnly
                value={joinUrl}
                className="font-mono text-xs"
                onFocus={(event) => event.currentTarget.select()}
              />
              <CopyButton value={joinUrl} label="Copy" copiedLabel="Copied!" />
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
