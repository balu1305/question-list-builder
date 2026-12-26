import { FileQuestion, ListChecks } from 'lucide-react';
import { Badge } from '@/components/common/Badge';
import { cn, pluralize } from '@/lib/utils';

export interface PreviewQuestion {
  key?: string;
  question_text: string;
  helper_text?: string | null;
}

export interface QuestionnairePreviewContentProps {
  title: string;
  description?: string | null;
  questions: PreviewQuestion[];
  className?: string;
}

/**
 * Read-only rendering of a questionnaire as participants will experience it.
 * Shared by the editor's preview modal and the dedicated preview page.
 */
export function QuestionnairePreviewContent({
  title,
  description,
  questions,
  className,
}: QuestionnairePreviewContentProps) {
  const displayTitle = title.trim() || 'Untitled questionnaire';
  const displayDescription = description?.trim() ?? '';
  const count = questions.length;

  return (
    <article className={cn('space-y-6', className)}>
      <header className="border-b border-slate-100 pb-5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="teal">
            <ListChecks className="h-3.5 w-3.5" aria-hidden="true" />
            {count} {pluralize(count, 'question')}
          </Badge>
          <span className="text-xs text-slate-500">Preview — read only</span>
        </div>
        <h2 className="mt-3 text-2xl font-semibold leading-tight tracking-tight text-slate-900 break-words">
          {displayTitle}
        </h2>
        {displayDescription ? (
          <p className="mt-2 text-sm leading-relaxed text-slate-600 break-words whitespace-pre-wrap">
            {displayDescription}
          </p>
        ) : (
          <p className="mt-2 text-sm italic text-slate-400">No description provided.</p>
        )}
      </header>

      {count === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-10 text-center">
          <FileQuestion className="mx-auto h-6 w-6 text-slate-400" aria-hidden="true" />
          <p className="mt-2 text-sm font-medium text-slate-700">No questions yet</p>
          <p className="mt-1 text-sm text-slate-500">
            Add at least one question before saving or starting a session.
          </p>
        </div>
      ) : (
        <ol className="space-y-4">
          {questions.map((question, index) => {
            const text = question.question_text.trim();
            const helper = question.helper_text?.trim() ?? '';
            return (
              <li
                key={question.key ?? index}
                className="rounded-xl border border-slate-200 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:p-5"
              >
                <div className="flex items-start gap-3">
                  <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-teal-50 text-xs font-semibold text-teal-800">
                    {index + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p
                      className={cn(
                        'text-base font-medium leading-snug text-slate-900 break-words whitespace-pre-wrap',
                        !text && 'italic text-slate-400',
                      )}
                    >
                      {text || 'Untitled question'}
                    </p>
                    {helper ? (
                      <p className="mt-1.5 text-sm leading-relaxed text-slate-500 break-words whitespace-pre-wrap">
                        {helper}
                      </p>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </article>
  );
}
