import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Pencil, RefreshCw } from 'lucide-react';
import { Alert } from '@/components/common/Alert';
import { Button } from '@/components/common/Button';
import { Card } from '@/components/common/Card';
import { EmptyState } from '@/components/common/EmptyState';
import { LinkButton } from '@/components/common/LinkButton';
import { Spinner } from '@/components/common/Spinner';
import { QuestionnairePreviewContent } from '@/components/questionnaire/QuestionnairePreviewContent';
import { getErrorMessage } from '@/lib/errors';
import { isUuid } from '@/lib/utils';
import { getQuestionnaire } from '@/services/questionnaire.service';
import type { Questionnaire } from '@/types/questionnaire';

type LoadState = 'loading' | 'ready' | 'not_found' | 'error';

export function QuestionnairePreviewPage() {
  const params = useParams<{ id: string }>();
  const rawId = params.id;
  const id = isUuid(rawId) ? rawId : null;

  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [questionnaire, setQuestionnaire] = useState<Questionnaire | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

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
        setLoadError(getErrorMessage(caught, "We couldn't load this questionnaire. Please try again."));
        setLoadState('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id, reloadTick]);

  const viewState: LoadState = id ? loadState : 'not_found';

  if (viewState === 'loading') {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white px-6 py-20 text-center">
        <Spinner className="h-7 w-7" label="Loading preview" />
        <p className="mt-4 text-sm font-medium text-slate-700">Loading preview…</p>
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <Link
            to={`/questionnaires/${questionnaire.id}`}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 transition-colors hover:text-slate-900"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to questionnaire
          </Link>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
            Preview
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-500">
            This is a read-only preview of the questionnaire. Participants see each question one
            at a time during a live session, in this order.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <LinkButton
            to={`/questionnaires/${questionnaire.id}/edit`}
            leftIcon={<Pencil className="h-4 w-4" aria-hidden="true" />}
          >
            Edit questionnaire
          </LinkButton>
        </div>
      </div>

      <Card className="p-5 sm:p-7">
        <QuestionnairePreviewContent
          title={questionnaire.title}
          description={questionnaire.description}
          questions={questionnaire.questions.map((question) => ({
            key: question.id,
            question_text: question.question_text,
            helper_text: question.helper_text,
          }))}
        />
      </Card>
    </div>
  );
}
