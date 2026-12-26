import { formatDateTime } from '@/lib/utils';
import { Avatar } from '@/components/common/Avatar';
import { Badge } from '@/components/common/Badge';
import type { SessionHistoryItem } from '@/types/session';

export interface SessionHistoryListProps {
  history: SessionHistoryItem[];
  /** Show the participant UUID under each answer (host results view). */
  showParticipantId?: boolean;
  emptyMessage?: string;
}

/**
 * Read-only list of accepted answers in question order. Answers are never
 * editable — this is the shared history for participants, hosts and results.
 */
export function SessionHistoryList({
  history,
  showParticipantId = false,
  emptyMessage = 'Accepted answers will appear here as soon as someone submits one.',
}: SessionHistoryListProps) {
  if (!history || history.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-6 text-center text-sm text-slate-500">
        {emptyMessage}
      </p>
    );
  }

  const ordered = history.slice().sort((a, b) => a.question_order - b.question_order);

  return (
    <ol className="space-y-3">
      {ordered.map((item) => (
        <li
          key={item.id}
          className="rounded-xl border border-slate-200 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
        >
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="slate">Question {item.question_order}</Badge>
            <time
              dateTime={item.submitted_at}
              className="ml-auto text-xs text-slate-500"
            >
              {formatDateTime(item.submitted_at)}
            </time>
          </div>

          <p className="mt-2.5 text-sm font-medium leading-relaxed text-slate-900 break-words whitespace-pre-wrap">
            {item.question_text}
          </p>

          <div className="mt-3 rounded-lg border border-teal-100 bg-teal-50/60 px-3.5 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-teal-800/80">
              Accepted answer
            </p>
            <p className="mt-1 text-sm leading-relaxed text-slate-900 break-words whitespace-pre-wrap">
              {item.answer_text}
            </p>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-slate-500">
            <span className="inline-flex min-w-0 items-center gap-2">
              <Avatar
                name={item.participant_name}
                className="h-6 w-6 text-[10px]"
              />
              <span className="font-medium text-slate-700 break-words">
                {item.participant_name}
              </span>
            </span>
            {showParticipantId ? (
              <span className="font-mono text-[11px] text-slate-500 break-all">
                ID: {item.participant_id}
              </span>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  );
}
