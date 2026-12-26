import { useId, useState } from 'react';
import { ChevronDown, History } from 'lucide-react';
import { Badge } from '@/components/common/Badge';
import { cn } from '@/lib/utils';
import type { SessionHistoryItem } from '@/types/session';
import { SessionHistoryList } from './SessionHistoryList';

export interface SessionHistoryPanelProps {
  history: SessionHistoryItem[];
  defaultOpen?: boolean;
}

/**
 * Collapsible history section for participants. It sits below the active
 * question card (never over it) and is open by default so accepted answers
 * stay visible without blocking the question.
 */
export function SessionHistoryPanel({ history, defaultOpen = true }: SessionHistoryPanelProps) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();

  return (
    <section
      aria-label="Answer history"
      className="rounded-2xl border border-slate-200/80 bg-white shadow-sm shadow-slate-900/[0.03]"
    >
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex w-full items-center justify-between gap-3 rounded-2xl px-5 py-4 text-left transition-colors hover:bg-slate-50/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
      >
        <span className="flex min-w-0 items-center gap-2">
          <History className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
          <span className="text-sm font-semibold text-slate-900">Answer history</span>
          <Badge tone={history.length > 0 ? 'teal' : 'slate'}>{history.length}</Badge>
        </span>
        <ChevronDown
          className={cn(
            'h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200',
            open && 'rotate-180',
          )}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div id={panelId} className="border-t border-slate-100 p-4 sm:p-5">
          <SessionHistoryList
            history={history}
            emptyMessage="Answered questions and their accepted answers will appear here."
          />
        </div>
      ) : null}
    </section>
  );
}
