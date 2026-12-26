import { Link } from 'react-router-dom';
import { Link2, ListChecks, Play, Users, XCircle } from 'lucide-react';
import { Avatar } from '@/components/common/Avatar';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { Card } from '@/components/common/Card';
import { CopyButton } from '@/components/common/CopyButton';
import { Input } from '@/components/common/Input';
import { cn, formatTime, getJoinUrl, pluralize } from '@/lib/utils';
import type { SessionState } from '@/types/session';
import { JoinQrCode } from './JoinQrCode';

export interface SessionLobbyProps {
  state: SessionState;
  onlineParticipantIds: ReadonlySet<string>;
  presenceSynced: boolean;
  online: boolean;
  pendingAction: 'start' | 'cancel' | null;
  onStart: () => void;
  onRequestCancel: () => void;
}

/**
 * Pre-start lobby: share code / link / QR, watch participants arrive in real
 * time with presence dots, then start the questionnaire or cancel.
 */
export function SessionLobby({
  state,
  onlineParticipantIds,
  presenceSynced,
  online,
  pendingAction,
  onStart,
  onRequestCancel,
}: SessionLobbyProps) {
  const { session, participants } = state;
  const joinUrl = getJoinUrl(session.session_code);
  const list = (participants ?? [])
    .slice()
    .sort((a, b) => Date.parse(a.joined_at) - Date.parse(b.joined_at));
  const onlineCount = list.filter((participant) => onlineParticipantIds.has(participant.id)).length;
  const busy = pendingAction !== null;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)]">
      {/* Share card */}
      <Card className="p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
            <Link2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-semibold tracking-tight text-slate-900">
              Invite participants
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-slate-500">
              Share the code, link, or QR code. Participants only need a display name to join.
            </p>
          </div>
        </div>

        <div className="mt-6 space-y-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Session code
            </p>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
              <div
                className="flex min-h-[60px] flex-1 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 px-4 py-3"
                data-testid="session-code"
              >
                <span className="select-all font-mono text-3xl font-semibold tracking-[0.28em] text-slate-900 sm:text-4xl">
                  {session.session_code}
                </span>
              </div>
              <div className="flex gap-2 sm:flex-col">
                <CopyButton
                  value={session.session_code}
                  label="Copy code"
                  copiedLabel="Code copied!"
                  className="flex-1 sm:flex-none"
                />
              </div>
            </div>
          </div>

          <div>
            <label
              htmlFor="lobby-join-link"
              className="text-xs font-semibold uppercase tracking-wide text-slate-500"
            >
              Joining link
            </label>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <Input
                id="lobby-join-link"
                readOnly
                value={joinUrl}
                aria-label="Joining link"
                className="font-mono text-xs"
                onFocus={(event) => event.currentTarget.select()}
              />
              <CopyButton
                value={joinUrl}
                label="Copy link"
                copiedLabel="Link copied!"
                className="shrink-0"
              />
            </div>
          </div>

          <div className="flex flex-col items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-5 text-center sm:flex-row sm:text-left">
            <JoinQrCode
              value={joinUrl}
              size={148}
              title={`QR code to join ${session.title}`}
              className="shrink-0"
            />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900">Scan to join</p>
              <p className="mt-1 text-sm leading-relaxed text-slate-500">
                Open the camera on a phone and point it at the code to open the join page
                directly.
              </p>
              <p className="mt-2 text-xs text-slate-400">
                Or visit{' '}
                <span className="font-mono text-slate-600">
                  {joinUrl.replace(/^https?:\/\//, '')}
                </span>
              </p>
            </div>
          </div>
        </div>
      </Card>

      {/* Right column: participants + start controls */}
      <div className="space-y-6">
        <Card className="p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                <Users className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-semibold tracking-tight text-slate-900">
                  In the lobby
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  {list.length} {pluralize(list.length, 'participant')} joined
                  {list.length > 0
                    ? presenceSynced
                      ? ` · ${onlineCount} online`
                      : ''
                    : ''}
                </p>
              </div>
            </div>
            <Badge tone="teal" className="mt-1">
              {list.length}
            </Badge>
          </div>

          <div className="mt-4">
            {list.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-8 text-center">
                <p className="text-sm font-medium text-slate-700">Waiting for participants</p>
                <p className="mt-1 text-sm text-slate-500">
                  People who join with the code or link will appear here instantly.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100" aria-label="Participants in the lobby">
                {list.map((participant) => {
                  const isOnline = presenceSynced && onlineParticipantIds.has(participant.id);
                  return (
                    <li
                      key={participant.id}
                      className="flex items-center gap-3 py-3 motion-safe:animate-[fade-in_220ms_ease-out]"
                    >
                      <Avatar name={participant.display_name} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-900">
                          {participant.display_name}
                        </p>
                        <p className="text-xs text-slate-500">
                          Joined {formatTime(participant.joined_at)}
                        </p>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-slate-500">
                        <span
                          className={cn(
                            'h-2 w-2 rounded-full',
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
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </Card>

        <Card className="p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
              <ListChecks className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold tracking-tight text-slate-900">
                Ready when you are
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-slate-500">
                {session.total_questions}{' '}
                {pluralize(session.total_questions, 'question')} ready. When you start,
                everyone in the lobby sees Question 1 at the same time — and only the first
                valid answer is accepted.
              </p>
            </div>
          </div>

          {!online ? (
            <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-800">
              You&apos;re offline. Reconnect to start or cancel the session.
            </p>
          ) : null}

          <div className="mt-5 space-y-2.5">
            <Button
              size="lg"
              fullWidth
              leftIcon={<Play className="h-4 w-4" aria-hidden="true" />}
              loading={pendingAction === 'start'}
              loadingText="Starting…"
              disabled={busy || !online}
              onClick={onStart}
            >
              Start questionnaire
            </Button>
            <Button
              variant="dangerOutline"
              fullWidth
              leftIcon={<XCircle className="h-4 w-4" aria-hidden="true" />}
              disabled={busy || !online}
              onClick={onRequestCancel}
            >
              Cancel session
            </Button>
          </div>

          <p className="mt-4 text-center text-xs text-slate-500">
            Questions advance automatically as answers are accepted. You can still{' '}
            <Link
              to="/dashboard"
              className="font-medium text-teal-700 underline-offset-2 hover:underline"
            >
              return to your dashboard
            </Link>{' '}
            and come back to this page any time.
          </p>
        </Card>
      </div>
    </div>
  );
}
