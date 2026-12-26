import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { Send } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { Textarea } from '@/components/common/Textarea';
import { LIMITS } from '@/lib/constants';
import { readAnswerDraft, writeAnswerDraft } from '@/lib/draft-storage';
import { cn } from '@/lib/utils';
import { charLength, validateAnswer } from '@/lib/validators';

export interface QuestionAnswerFormProps {
  sessionId: string;
  questionId: string;
  /** True while the host has paused the session. */
  paused: boolean;
  /** True when the browser is offline (draft stays editable, submit disabled). */
  offline: boolean;
  /** True while an answer submission is in flight. */
  submitting: boolean;
  /** Called with the trimmed answer text. May return a promise. */
  onSubmit: (answerText: string) => void | Promise<void>;
}

const MAX_ANSWER_LABEL = LIMITS.answer.toLocaleString('en-US');

/**
 * Answer composer for the current question. Mount it with
 * `key={question.id}` so the draft resets when the question changes while
 * surviving pause/resume, re-renders and page refreshes (sessionStorage).
 */
export function QuestionAnswerForm({
  sessionId,
  questionId,
  paused,
  offline,
  submitting,
  onSubmit,
}: QuestionAnswerFormProps) {
  const [draft, setDraft] = useState(() => readAnswerDraft(sessionId, questionId));
  const [error, setError] = useState<string | null>(null);

  const length = charLength(draft);
  const overLimit = length > LIMITS.answer;
  const disabled = paused || submitting;
  const submitDisabled = paused || offline || submitting;

  const submit = () => {
    if (submitDisabled) return;
    const validation = validateAnswer(draft);
    if (validation.error) {
      setError(validation.error);
      return;
    }
    setError(null);
    void onSubmit(validation.value);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submit();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      submit();
    }
  };

  const handleChange = (value: string) => {
    setDraft(value);
    if (error) setError(null);
    writeAnswerDraft(sessionId, questionId, value);
  };

  const hintText = paused
    ? offline
      ? 'You’re offline and the session is paused. Your draft is saved on this device.'
      : 'The host paused the session. Your draft is kept and will still be here when the session resumes.'
    : offline
      ? 'You’re offline. Keep typing — your draft is saved here until you reconnect to submit.'
      : 'Only the first valid answer is accepted. Once submitted, an answer can’t be changed.';

  return (
    <form onSubmit={handleSubmit} noValidate className="mt-5 border-t border-slate-100 pt-5">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor="participant-answer" className="text-sm font-semibold text-slate-900">
          Your answer
        </label>
        <span
          id="participant-answer-counter"
          className={cn(
            'text-xs tabular-nums',
            overLimit ? 'font-semibold text-red-600' : 'text-slate-500',
          )}
        >
          {length.toLocaleString('en-US')} / {MAX_ANSWER_LABEL}
        </span>
      </div>

      <Textarea
        id="participant-answer"
        name="answer"
        rows={5}
        value={draft}
        onChange={(event) => handleChange(event.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={
          paused ? 'Answers are disabled while the session is paused.' : 'Type your answer…'
        }
        disabled={disabled}
        invalid={Boolean(error) || overLimit}
        aria-describedby={error ? 'participant-answer-error' : 'participant-answer-counter'}
        autoFocus={!paused}
        autoCapitalize="sentences"
        spellCheck
        className="mt-2 min-h-[140px] resize-y text-base leading-relaxed"
      />

      {error ? (
        <p
          id="participant-answer-error"
          role="alert"
          className="mt-2 text-sm font-medium text-red-600"
        >
          {error}
        </p>
      ) : null}

      <p className="mt-2 text-xs leading-relaxed text-slate-500">{hintText}</p>

      <div className="mt-4">
        <Button
          type="submit"
          size="lg"
          fullWidth
          loading={submitting}
          loadingText="Submitting answer…"
          disabled={submitDisabled}
          leftIcon={<Send className="h-4 w-4" aria-hidden="true" />}
          title={
            offline && !paused ? 'Reconnect to submit your answer' : undefined
          }
        >
          Submit answer
        </Button>
      </div>

      {!paused && !offline ? (
        <p className="mt-2.5 text-center text-xs text-slate-400">
          Tip: press <kbd className="rounded border border-slate-200 bg-slate-50 px-1 py-0.5 font-sans text-[11px] text-slate-500">Ctrl</kbd>{' '}
          / <kbd className="rounded border border-slate-200 bg-slate-50 px-1 py-0.5 font-sans text-[11px] text-slate-500">⌘</kbd> +{' '}
          <kbd className="rounded border border-slate-200 bg-slate-50 px-1 py-0.5 font-sans text-[11px] text-slate-500">Enter</kbd> to submit
        </p>
      ) : null}
    </form>
  );
}
