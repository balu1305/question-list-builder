import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Copy,
  Eye,
  ListChecks,
  Pencil,
  Play,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { Alert } from '@/components/common/Alert';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { Card } from '@/components/common/Card';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { EmptyState } from '@/components/common/EmptyState';
import { LinkButton } from '@/components/common/LinkButton';
import { Spinner } from '@/components/common/Spinner';
import { useToast } from '@/components/common/toast-context';
import { getErrorMessage } from '@/lib/errors';
import { formatDateTime, isUuid, pluralize } from '@/lib/utils';
import {
  deleteQuestionnaire,
  duplicateQuestionnaire,
  getQuestionnaire,
} from '@/services/questionnaire.service';
import { createLiveSession } from '@/services/session.service';
import type { Questionnaire } from '@/types/questionnaire';

type LoadState = 'loading' | 'ready' | 'not_found' | 'error';

export function QuestionnaireDetailPage() {
  const params = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { success: toastSuccess, error: toastError } = useToast();
  const rawId = params.id;
  const id = isUuid(rawId) ? rawId : null;

  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [questionnaire, setQuestionnaire] = useState<Questionnaire | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [starting, setStarting] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!id) return undefined;
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (cancelled) return;
      setLoadState('loading');
      setLoadError(null);
      try {
        const result = await getQuestionnaire(id);
        if (cancelled) return;
        if (!result) {
          setQuestionnaire(null);
          setLoadState('not_found');
          return;
        }
        setQuestionnaire(result);
        setLoadState('ready');
      } catch (caught) {
        if (cancelled) return;
        setLoadError(
          getErrorMessage(caught, "We couldn't load this questionnaire. Please try again."),
        );
        setLoadState('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id, reloadTick]);

  const reload = useCallback(() => setReloadTick((tick) => tick + 1), []);
  const viewState: LoadState = id ? loadState : 'not_found';

  const handleStart = async () => {
    if (!questionnaire || starting) return;
    setStarting(true);
    try {
      const session = await createLiveSession(questionnaire.id);
      navigate(`/sessions/${session.id}/host`);
    } catch (caught) {
      toastError(
        getErrorMessage(caught, "We couldn't start a session for this questionnaire. Please try again."),
      );
    } finally {
      setStarting(false);
    }
  };

  const handleDuplicate = async () => {
    if (!questionnaire || duplicating) return;
    setDuplicating(true);
    try {
      const result = await duplicateQuestionnaire(questionnaire.id);
      toastSuccess('Questionnaire duplicated.');
      navigate(`/questionnaires/${result.questionnaire_id}/edit`);
    } catch (caught) {
      toastError(getErrorMessage(caught, "We couldn't duplicate that questionnaire. Please try again."));
    } finally {
      setDuplicating(false);
    }
  };

  const handleDelete = async () => {
    if (!questionnaire || deleting) return;
    setDeleting(true);
    try {
      await deleteQuestionnaire(questionnaire.id);
      toastSuccess('Questionnaire deleted.');
      setDeleteOpen(false);
      navigate('/dashboard', { replace: true });
    } catch (caught) {
      toastError(getErrorMessage(caught, "We couldn't delete that questionnaire. Please try again."));
      setDeleteOpen(false);
    } finally {
      setDeleting(false);
    }
  };

  if (viewState === 'loading') {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white px-6 py-20 text-center">
        <Spinner className="h-7 w-7" label="Loading questionnaire" />
        <p className="mt-4 text-sm font-medium text-slate-700">Loading questionnaire…</p>
      </div>
    );
  }

  if (viewState === 'not_found') {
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

  if (viewState === 'error' || !questionnaire) {
    return (
      <div className="space-y-4">
        <Alert tone="error">
          {loadError ?? "We couldn't load this questionnaire. Please try again."}
        </Alert>
        <div className="flex flex-wrap gap-2">
          <Button
            leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
            onClick={reload}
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

  const questionCount = questionnaire.questions.length;
  const canStart = questionCount > 0;

  return (
    <div className="space-y-6">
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
              {questionnaire.title}
            </h1>
            <Badge tone={canStart ? 'teal' : 'slate'}>
              {canStart ? 'Ready' : 'Draft'}
            </Badge>
          </div>
          {questionnaire.description ? (
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600 break-words whitespace-pre-wrap">
              {questionnaire.description}
            </p>
          ) : null}
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1">
              <ListChecks className="h-3.5 w-3.5" aria-hidden="true" />
              {questionCount} {pluralize(questionCount, 'question')}
            </span>
            <span>Created {formatDateTime(questionnaire.createdAt)}</span>
            <span>Updated {formatDateTime(questionnaire.updatedAt)}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            leftIcon={<Play className="h-4 w-4" aria-hidden="true" />}
            loading={starting}
            loadingText="Starting…"
            disabled={!canStart || duplicating || deleting}
            title={!canStart ? 'Add at least one question first' : undefined}
            onClick={() => void handleStart()}
          >
            Start session
          </Button>
          <LinkButton
            to={`/questionnaires/${questionnaire.id}/edit`}
            variant="secondary"
            leftIcon={<Pencil className="h-4 w-4" aria-hidden="true" />}
          >
            Edit
          </LinkButton>
          <LinkButton
            to={`/questionnaires/${questionnaire.id}/preview`}
            variant="secondary"
            leftIcon={<Eye className="h-4 w-4" aria-hidden="true" />}
          >
            Preview
          </LinkButton>
          <Button
            variant="secondary"
            leftIcon={<Copy className="h-4 w-4" aria-hidden="true" />}
            loading={duplicating}
            loadingText="Duplicating…"
            disabled={starting || deleting}
            onClick={() => void handleDuplicate()}
          >
            Duplicate
          </Button>
          <Button
            variant="dangerOutline"
            leftIcon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
            disabled={starting || duplicating}
            onClick={() => setDeleteOpen(true)}
          >
            Delete
          </Button>
        </div>
      </div>

      {!canStart ? (
        <Alert tone="warning">
          This questionnaire has no questions yet. Add at least one question before starting a
          live session.
        </Alert>
      ) : null}

      {questionnaire.liveSessionCount > 0 ? (
        <Alert tone="info">
          {questionnaire.liveSessionCount}{' '}
          {pluralize(questionnaire.liveSessionCount, 'live session')} currently uses this
          questionnaire. Editing it won&apos;t change those sessions — they keep their own
          question snapshot.
        </Alert>
      ) : null}

      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold tracking-tight text-slate-900">Questions</h2>
          <Badge tone="slate">{questionCount}</Badge>
        </div>

        {questionCount === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-8 text-center">
            <p className="text-sm font-medium text-slate-700">No questions yet</p>
            <p className="mt-1 text-sm text-slate-500">
              Open the editor to add the questions participants will answer.
            </p>
            <LinkButton
              to={`/questionnaires/${questionnaire.id}/edit`}
              className="mt-4"
              leftIcon={<Pencil className="h-4 w-4" aria-hidden="true" />}
            >
              Edit questionnaire
            </LinkButton>
          </div>
        ) : (
          <ol className="mt-4 space-y-3">
            {questionnaire.questions.map((question, index) => (
              <li
                key={question.id}
                className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-4"
              >
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-teal-50 text-xs font-semibold text-teal-800">
                  {index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium leading-relaxed text-slate-900 break-words whitespace-pre-wrap">
                    {question.question_text}
                  </p>
                  {question.helper_text ? (
                    <p className="mt-1 text-sm leading-relaxed text-slate-500 break-words whitespace-pre-wrap">
                      {question.helper_text}
                    </p>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
        )}
      </Card>

      <ConfirmDialog
        open={deleteOpen}
        title="Delete this questionnaire?"
        description="The questionnaire and its questions will be permanently deleted. Any sessions already created from it remain available with their own question snapshot and results."
        confirmLabel="Delete questionnaire"
        loading={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteOpen(false)}
      />
    </div>
  );
}
