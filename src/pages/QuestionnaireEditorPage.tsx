import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Eye,
  GripVertical,
  Plus,
  RefreshCw,
  Save,
  Trash2,
} from 'lucide-react';
import { Alert } from '@/components/common/Alert';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { Card } from '@/components/common/Card';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { EmptyState } from '@/components/common/EmptyState';
import { FormField } from '@/components/common/FormField';
import { Input } from '@/components/common/Input';
import { LinkButton } from '@/components/common/LinkButton';
import { Modal } from '@/components/common/Modal';
import { Spinner } from '@/components/common/Spinner';
import { Textarea } from '@/components/common/Textarea';
import { useToast } from '@/components/common/toast-context';
import { QuestionnairePreviewContent } from '@/components/questionnaire/QuestionnairePreviewContent';
import { LIMITS } from '@/lib/constants';
import { getErrorMessage } from '@/lib/errors';
import { cn, createId, formatDateTime, pluralize } from '@/lib/utils';
import { charLength, validateQuestionnaireInput } from '@/lib/validators';
import { getQuestionnaire, saveQuestionnaire } from '@/services/questionnaire.service';
import type { FieldErrorMap, QuestionDraft, Questionnaire } from '@/types/questionnaire';

export interface QuestionnaireEditorPageProps {
  mode: 'create' | 'edit';
}

function newDraft(): QuestionDraft {
  return { key: createId(), question_text: '', helper_text: '' };
}

function snapshotOf(title: string, description: string, questions: QuestionDraft[]): string {
  return JSON.stringify({
    title,
    description,
    questions: questions.map((question) => ({
      text: question.question_text,
      helper: question.helper_text,
    })),
  });
}

function focusField(id: string): void {
  const element = document.getElementById(id);
  if (element) {
    element.focus();
    element.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
}

/* -------------------------------------------------------------------------- */
/* Sortable question card                                                     */
/* -------------------------------------------------------------------------- */

interface SortableQuestionCardProps {
  question: QuestionDraft;
  index: number;
  total: number;
  errors?: { text?: string; helper?: string };
  onChange: (key: string, field: 'question_text' | 'helper_text', value: string) => void;
  onRemove: (key: string) => void;
  onMoveUp: (index: number) => void;
  onMoveDown: (index: number) => void;
}

function SortableQuestionCard({
  question,
  index,
  total,
  errors,
  onChange,
  onRemove,
  onMoveUp,
  onMoveDown,
}: SortableQuestionCardProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: question.key });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const textId = `question-${question.key}-text`;
  const helperId = `question-${question.key}-helper`;
  const textLength = charLength(question.question_text);
  const helperLength = charLength(question.helper_text);

  return (
    <li
      ref={setNodeRef}
      style={style}
      className={cn(
        'rounded-2xl border bg-white p-4 shadow-sm shadow-slate-900/[0.03] sm:p-5',
        isDragging
          ? 'z-10 border-teal-400 shadow-lg ring-2 ring-teal-600/20'
          : 'border-slate-200',
      )}
      data-testid="question-card"
    >
      <div className="flex items-start gap-2 sm:gap-3">
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`Drag to reorder question ${index + 1}`}
          className="mt-1 inline-flex h-9 w-9 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-teal-700 active:cursor-grabbing"
        >
          <GripVertical className="h-4 w-4" aria-hidden="true" />
        </button>

        <div className="min-w-0 flex-1 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-teal-50 text-xs font-semibold text-teal-800">
                {index + 1}
              </span>
              Question {index + 1}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onMoveUp(index)}
                disabled={index === 0}
                aria-label={`Move question ${index + 1} up`}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-teal-700 disabled:cursor-not-allowed disabled:opacity-35"
              >
                <ArrowUp className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onMoveDown(index)}
                disabled={index === total - 1}
                aria-label={`Move question ${index + 1} down`}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-teal-700 disabled:cursor-not-allowed disabled:opacity-35"
              >
                <ArrowDown className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onRemove(question.key)}
                aria-label={`Delete question ${index + 1}`}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-red-50 hover:text-red-600 focus-visible:outline-2 focus-visible:outline-red-600"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <FormField
            label="Question text"
            htmlFor={textId}
            error={errors?.text}
            labelAccessory={
              <span className={cn(textLength > LIMITS.questionText && 'font-semibold text-red-600')}>
                {textLength} / {LIMITS.questionText}
              </span>
            }
          >
            <Textarea
              id={textId}
              name={`question-${index}-text`}
              rows={2}
              value={question.question_text}
              onChange={(event) => onChange(question.key, 'question_text', event.target.value)}
              placeholder="What would you like to ask?"
              invalid={Boolean(errors?.text) || textLength > LIMITS.questionText}
              aria-describedby={errors?.text ? `${textId}-error` : undefined}
              className="min-h-[72px] text-base"
            />
          </FormField>

          <FormField
            label="Helper text"
            htmlFor={helperId}
            error={errors?.helper}
            optional
            labelAccessory={
              <span className={cn(helperLength > LIMITS.helperText && 'font-semibold text-red-600')}>
                {helperLength} / {LIMITS.helperText}
              </span>
            }
          >
            <Input
              id={helperId}
              name={`question-${index}-helper`}
              type="text"
              value={question.helper_text}
              onChange={(event) => onChange(question.key, 'helper_text', event.target.value)}
              placeholder="Optional guidance shown below the question"
              invalid={Boolean(errors?.helper) || helperLength > LIMITS.helperText}
              aria-describedby={errors?.helper ? `${helperId}-error` : undefined}
            />
          </FormField>
        </div>
      </div>
    </li>
  );
}

/* -------------------------------------------------------------------------- */
/* Page                                                                       */
/* -------------------------------------------------------------------------- */

type LoadState = 'loading' | 'ready' | 'not_found' | 'error';

export function QuestionnaireEditorPage({ mode }: QuestionnaireEditorPageProps) {
  const params = useParams<{ id?: string }>();
  const navigate = useNavigate();
  const { success: toastSuccess, error: toastError } = useToast();
  const idParam = params.id;
  const questionnaireId = mode === 'edit' ? idParam ?? null : null;

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [questions, setQuestions] = useState<QuestionDraft[]>(() => [newDraft()]);
  const [baseline, setBaseline] = useState(() =>
    snapshotOf('', '', [{ key: '', question_text: '', helper_text: '' }]),
  );

  const [loadState, setLoadState] = useState<LoadState>(mode === 'edit' ? 'loading' : 'ready');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<Questionnaire | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [errors, setErrors] = useState<FieldErrorMap>({ questionErrors: {} });
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  const [previewOpen, setPreviewOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);

  // Load (edit) or reset (create) when the route changes.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (cancelled) return;

      if (mode === 'create') {
        const blank = { key: '', question_text: '', helper_text: '' };
        setTitle('');
        setDescription('');
        setQuestions([newDraft()]);
        setBaseline(snapshotOf('', '', [blank]));
        setLoaded(null);
        setErrors({ questionErrors: {} });
        setSaveError(null);
        setJustSaved(false);
        setLoadState('ready');
        return;
      }

      if (!questionnaireId) {
        setLoaded(null);
        setLoadState('not_found');
        return;
      }

      setLoadState('loading');
      setLoadError(null);
      setSaveError(null);
      try {
        const result = await getQuestionnaire(questionnaireId);
        if (cancelled) return;
        if (!result) {
          setLoaded(null);
          setLoadState('not_found');
          return;
        }
        const nextDescription = result.description ?? '';
        const nextQuestions: QuestionDraft[] = result.questions.map((question) => ({
          key: question.id,
          question_text: question.question_text,
          helper_text: question.helper_text ?? '',
        }));
        setLoaded(result);
        setTitle(result.title);
        setDescription(nextDescription);
        setQuestions(nextQuestions);
        setBaseline(snapshotOf(result.title, nextDescription, nextQuestions));
        setErrors({ questionErrors: {} });
        setJustSaved(false);
        setLoadState('ready');
      } catch (caught) {
        if (cancelled) return;
        setLoadError(
          getErrorMessage(
            caught,
            "We couldn't load this questionnaire. Please try again.",
          ),
        );
        setLoadState('error');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [mode, questionnaireId, reloadTick]);

  const currentSnapshot = useMemo(
    () => snapshotOf(title, description, questions),
    [title, description, questions],
  );
  const dirty = loadState === 'ready' && currentSnapshot !== baseline;

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    if (!dirty) return undefined;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [dirty]);

  // Keep a ref to the latest dirty flag for the popstate-safe cancel handler.
  const dirtyRef = useRef(dirty);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);

  const backPath = mode === 'edit' && questionnaireId ? `/questionnaires/${questionnaireId}` : '/dashboard';

  const goBack = useCallback(() => {
    if (mode === 'edit' && questionnaireId) {
      navigate(`/questionnaires/${questionnaireId}`);
    } else {
      navigate('/dashboard');
    }
  }, [mode, questionnaireId, navigate]);

  const handleCancel = () => {
    if (dirtyRef.current) {
      setDiscardOpen(true);
    } else {
      goBack();
    }
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const clearQuestionError = (key: string, field: 'text' | 'helper') => {
    setErrors((current) => {
      const existing = current.questionErrors[key];
      if (!existing || !existing[field]) return current;
      const nextForQuestion = { ...existing };
      delete nextForQuestion[field];
      const nextQuestionErrors = { ...current.questionErrors };
      if (nextForQuestion.text || nextForQuestion.helper) {
        nextQuestionErrors[key] = nextForQuestion;
      } else {
        delete nextQuestionErrors[key];
      }
      return { ...current, questionErrors: nextQuestionErrors };
    });
  };

  const handleQuestionChange = (
    key: string,
    field: 'question_text' | 'helper_text',
    value: string,
  ) => {
    setQuestions((current) =>
      current.map((question) =>
        question.key === key ? { ...question, [field]: value } : question,
      ),
    );
    clearQuestionError(key, field === 'question_text' ? 'text' : 'helper');
    if (errors.questions) {
      setErrors((current) => ({ ...current, questions: undefined }));
    }
    setJustSaved(false);
  };

  const handleAddQuestion = () => {
    if (questions.length >= LIMITS.maxQuestions) return;
    setQuestions((current) => [...current, newDraft()]);
    setErrors((current) => ({ ...current, questions: undefined }));
    setJustSaved(false);
  };

  const handleRemoveQuestion = (key: string) => {
    setQuestions((current) => current.filter((question) => question.key !== key));
    setErrors((current) => {
      if (!current.questionErrors[key]) return current;
      const nextQuestionErrors = { ...current.questionErrors };
      delete nextQuestionErrors[key];
      return { ...current, questionErrors: nextQuestionErrors };
    });
    setJustSaved(false);
  };

  const handleMove = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= questions.length) return;
    setQuestions((current) => arrayMove(current, index, target));
    setJustSaved(false);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setQuestions((current) => {
      const oldIndex = current.findIndex((question) => question.key === active.id);
      const newIndex = current.findIndex((question) => question.key === over.id);
      if (oldIndex < 0 || newIndex < 0) return current;
      return arrayMove(current, oldIndex, newIndex);
    });
    setJustSaved(false);
  };

  const handleSave = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    if (saving || loadState !== 'ready') return;

    const validation = validateQuestionnaireInput({ title, description, questions });
    setErrors(validation.errors);
    setSaveError(null);

    if (!validation.valid) {
      return;
    }

    setSaving(true);
    try {
      const result = await saveQuestionnaire(
        mode === 'edit' && questionnaireId ? questionnaireId : null,
        validation.normalized,
      );

      const normalizedTitle = validation.normalized.title;
      const normalizedDescription = validation.normalized.description ?? '';
      const normalizedQuestions: QuestionDraft[] = questions.map((question, index) => {
        const normalized = validation.normalized.questions[index];
        return {
          key: question.key,
          question_text: normalized?.question_text ?? question.question_text.trim(),
          helper_text: normalized?.helper_text ?? '',
        };
      });

      setTitle(normalizedTitle);
      setDescription(normalizedDescription);
      setQuestions(normalizedQuestions);
      setBaseline(snapshotOf(normalizedTitle, normalizedDescription, normalizedQuestions));
      setErrors({ questionErrors: {} });
      setSaveError(null);
      setJustSaved(true);

      if (mode === 'create') {
        toastSuccess('Questionnaire created.');
        navigate(`/questionnaires/${result.questionnaire_id}/edit`, { replace: true });
      } else {
        toastSuccess('Changes saved.');
        setLoaded((current) =>
          current
            ? {
                ...current,
                title: normalizedTitle,
                description: validation.normalized.description,
                questions: current.questions,
              }
            : current,
        );
      }
    } catch (caught) {
      const message = getErrorMessage(
        caught,
        "We couldn't save your questionnaire. Please try again.",
      );
      setSaveError(message);
      toastError(message);
    } finally {
      setSaving(false);
    }
  };

  const errorList = useMemo(() => {
    const items: Array<{ key: string; message: string; targetId: string }> = [];
    if (errors.title) {
      items.push({ key: 'title', message: errors.title, targetId: 'questionnaire-title' });
    }
    if (errors.description) {
      items.push({
        key: 'description',
        message: errors.description,
        targetId: 'questionnaire-description',
      });
    }
    if (errors.questions) {
      const firstQuestion = questions[0];
      items.push({
        key: 'questions',
        message: errors.questions,
        targetId: firstQuestion
          ? `question-${firstQuestion.key}-text`
          : 'add-question-button',
      });
    }
    questions.forEach((question, index) => {
      const questionErrors = errors.questionErrors[question.key];
      if (!questionErrors) return;
      if (questionErrors.text) {
        items.push({
          key: `${question.key}-text`,
          message: `Question ${index + 1}: ${questionErrors.text}`,
          targetId: `question-${question.key}-text`,
        });
      }
      if (questionErrors.helper) {
        items.push({
          key: `${question.key}-helper`,
          message: `Question ${index + 1}: ${questionErrors.helper}`,
          targetId: `question-${question.key}-helper`,
        });
      }
    });
    return items;
  }, [errors, questions]);

  /* ------------------------------ Render states --------------------------- */

  if (loadState === 'loading') {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white px-6 py-20 text-center">
        <Spinner className="h-7 w-7" label="Loading questionnaire" />
        <p className="mt-4 text-sm font-medium text-slate-700">Loading questionnaire…</p>
        <p className="mt-1 text-sm text-slate-500">Fetching the title and questions.</p>
      </div>
    );
  }

  if (loadState === 'not_found') {
    return (
      <EmptyState
        icon={AlertCircle}
        title="Questionnaire not found"
        description="We couldn't find that questionnaire. It may have been deleted, or the link is incorrect."
        action={
          <LinkButton to="/dashboard" leftIcon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />}>
            Back to dashboard
          </LinkButton>
        }
      />
    );
  }

  if (loadState === 'error') {
    return (
      <div className="space-y-4">
        <Alert tone="error">{loadError ?? "We couldn't load this questionnaire."}</Alert>
        <div className="flex flex-wrap gap-2">
          <Button
            leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
            onClick={() => setReloadTick((tick) => tick + 1)}
          >
            Try again
          </Button>
          <LinkButton to="/dashboard" variant="secondary">
            Back to dashboard
          </LinkButton>
        </div>
      </div>
    );
  }

  const titleLength = charLength(title);
  const descriptionLength = charLength(description);
  const atQuestionLimit = questions.length >= LIMITS.maxQuestions;
  const liveSessionCount = loaded?.liveSessionCount ?? 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <Link
            to={backPath}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 transition-colors hover:text-slate-900"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {mode === 'edit' ? 'Back to questionnaire' : 'Back to dashboard'}
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
              {mode === 'create' ? 'New questionnaire' : 'Edit questionnaire'}
            </h1>
            {dirty ? (
              <Badge tone="amber">Unsaved changes</Badge>
            ) : justSaved ? (
              <Badge tone="green">All changes saved</Badge>
            ) : mode === 'edit' && loaded ? (
              <span className="text-xs text-slate-500">
                Last updated {formatDateTime(loaded.updatedAt)}
              </span>
            ) : null}
          </div>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-500">
            {mode === 'create'
              ? 'Give your questionnaire a title, then add the questions in the order you want to ask them.'
              : 'Edit the title or questions and reorder them to match the flow for future sessions.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            leftIcon={<Eye className="h-4 w-4" aria-hidden="true" />}
            onClick={() => setPreviewOpen(true)}
          >
            Preview
          </Button>
          <Button variant="ghost" onClick={handleCancel} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="questionnaire-form"
            loading={saving}
            loadingText="Saving…"
            leftIcon={<Save className="h-4 w-4" aria-hidden="true" />}
            disabled={!dirty && mode === 'edit'}
          >
            {mode === 'create' ? 'Save questionnaire' : 'Save changes'}
          </Button>
        </div>
      </div>

      {mode === 'edit' && liveSessionCount > 0 ? (
        <Alert tone="info">
          This questionnaire is being used by {liveSessionCount}{' '}
          {pluralize(liveSessionCount, 'live session')}. Saving changes only affects sessions
          you start from now on — running sessions keep the questions they started with.
        </Alert>
      ) : null}

      {saveError ? <Alert tone="error">{saveError}</Alert> : null}

      {errorList.length > 0 ? (
        <Alert tone="error" title="Please fix the following before saving:">
          <ul className="mt-1 list-disc space-y-1 pl-4">
            {errorList.map((item) => (
              <li key={item.key}>
                <button
                  type="button"
                  onClick={() => focusField(item.targetId)}
                  className="text-left font-medium underline underline-offset-2 hover:text-red-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
                >
                  {item.message}
                </button>
              </li>
            ))}
          </ul>
        </Alert>
      ) : null}

      <form id="questionnaire-form" onSubmit={(event) => void handleSave(event)} noValidate className="space-y-6">
        {/* Details */}
        <Card className="space-y-5 p-5 sm:p-6">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-slate-900">
              Questionnaire details
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Shown to participants when they join a live session.
            </p>
          </div>

          <FormField
            label="Title"
            htmlFor="questionnaire-title"
            error={errors.title}
            labelAccessory={
              <span className={cn(titleLength > LIMITS.title && 'font-semibold text-red-600')}>
                {titleLength} / {LIMITS.title}
              </span>
            }
          >
            <Input
              id="questionnaire-title"
              name="title"
              type="text"
              value={title}
              onChange={(event) => {
                setTitle(event.target.value);
                if (errors.title) setErrors((current) => ({ ...current, title: undefined }));
                setJustSaved(false);
              }}
              placeholder="e.g. Team retro — quick round"
              invalid={Boolean(errors.title) || titleLength > LIMITS.title}
              aria-describedby={errors.title ? 'questionnaire-title-error' : undefined}
              disabled={saving}
              autoComplete="off"
              maxLength={LIMITS.title + 50}
            />
          </FormField>

          <FormField
            label="Description"
            htmlFor="questionnaire-description"
            error={errors.description}
            optional
            labelAccessory={
              <span
                className={cn(descriptionLength > LIMITS.description && 'font-semibold text-red-600')}
              >
                {descriptionLength.toLocaleString('en-US')} / {LIMITS.description.toLocaleString('en-US')}
              </span>
            }
          >
            <Textarea
              id="questionnaire-description"
              name="description"
              rows={3}
              value={description}
              onChange={(event) => {
                setDescription(event.target.value);
                if (errors.description) {
                  setErrors((current) => ({ ...current, description: undefined }));
                }
                setJustSaved(false);
              }}
              placeholder="A short intro for participants (optional)"
              invalid={Boolean(errors.description) || descriptionLength > LIMITS.description}
              aria-describedby={
                errors.description ? 'questionnaire-description-error' : undefined
              }
              disabled={saving}
            />
          </FormField>
        </Card>

        {/* Questions */}
        <section aria-labelledby="questions-heading" className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="questions-heading" className="text-base font-semibold tracking-tight text-slate-900">
                Questions
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                {questions.length} {pluralize(questions.length, 'question')} · drag the handle or
                use the arrows to reorder
              </p>
            </div>
            <Button
              id="add-question-button"
              variant="secondary"
              leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
              onClick={handleAddQuestion}
              disabled={atQuestionLimit || saving}
            >
              Add question
            </Button>
          </div>

          {atQuestionLimit ? (
            <p className="text-xs text-amber-700">
              You&apos;ve reached the maximum of {LIMITS.maxQuestions} questions.
            </p>
          ) : null}

          {questions.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 px-6 py-10 text-center">
              <p className="text-sm font-medium text-slate-700">No questions yet</p>
              <p className="mx-auto mt-1 max-w-sm text-sm text-slate-500">
                Add at least one question before saving. Each question is a short text prompt
                with an optional helper line.
              </p>
              <Button
                className="mt-4"
                leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                onClick={handleAddQuestion}
                disabled={saving}
              >
                Add your first question
              </Button>
            </div>
          ) : (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
            >
              <SortableContext
                items={questions.map((question) => question.key)}
                strategy={verticalListSortingStrategy}
              >
                <ol className="space-y-4">
                  {questions.map((question, index) => (
                    <SortableQuestionCard
                      key={question.key}
                      question={question}
                      index={index}
                      total={questions.length}
                      errors={errors.questionErrors[question.key]}
                      onChange={handleQuestionChange}
                      onRemove={handleRemoveQuestion}
                      onMoveUp={(from) => handleMove(from, -1)}
                      onMoveDown={(from) => handleMove(from, 1)}
                    />
                  ))}
                </ol>
              </SortableContext>
            </DndContext>
          )}
        </section>

        {/* Footer actions (mobile friendly) */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-5">
          <p className="text-xs text-slate-500">
            {mode === 'edit'
              ? 'Changes are only applied when you save.'
              : 'You can keep editing after saving.'}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" onClick={handleCancel} disabled={saving}>
              Cancel
            </Button>
            <Button
              type="submit"
              loading={saving}
              loadingText="Saving…"
              leftIcon={<Save className="h-4 w-4" aria-hidden="true" />}
              disabled={!dirty && mode === 'edit'}
            >
              {mode === 'create' ? 'Save questionnaire' : 'Save changes'}
            </Button>
          </div>
        </div>
      </form>

      {/* Preview modal */}
      <Modal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title="Questionnaire preview"
        description="This is how the questionnaire reads before any session starts."
        size="lg"
        footer={
          <Button variant="secondary" onClick={() => setPreviewOpen(false)}>
            Back to editing
          </Button>
        }
      >
        <QuestionnairePreviewContent
          title={title}
          description={description}
          questions={questions}
        />
      </Modal>

      <ConfirmDialog
        open={discardOpen}
        title="Discard unsaved changes?"
        description="Your edits haven't been saved yet. If you leave now, they'll be lost."
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        tone="danger"
        onConfirm={() => {
          setDiscardOpen(false);
          goBack();
        }}
        onCancel={() => setDiscardOpen(false)}
      />
    </div>
  );
}
