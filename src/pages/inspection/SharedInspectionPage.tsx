import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowRight,
  ClipboardCheck,
  LogOut,
  Plus,
  SearchX,
  UserRound,
} from 'lucide-react';
import { Alert } from '@/components/common/Alert';
import { Avatar } from '@/components/common/Avatar';
import { Button } from '@/components/common/Button';
import { Card } from '@/components/common/Card';
import { FormField } from '@/components/common/FormField';
import { Input } from '@/components/common/Input';
import { LinkButton } from '@/components/common/LinkButton';
import { Logo } from '@/components/common/Logo';
import { FullPageLoader, Spinner } from '@/components/common/Spinner';
import { useToast } from '@/components/common/toast-context';
import {
  CreateVehicleModal,
  type CreatedVehicleResult,
} from '@/components/inspection/CreateVehicleModal';
import { InspectionLayout } from '@/components/inspection/InspectionLayout';
import { useAuth } from '@/hooks/useAuth';
import { useInspectionParticipant } from '@/hooks/useInspectionParticipant';
import { APP_NAME } from '@/lib/constants';
import { AppError, getErrorMessage } from '@/lib/errors';
import { isUuid } from '@/lib/utils';
import { validateEmail, validateProfileName } from '@/lib/validators';
import {
  guestGetInspectionPreview,
  registerInspectionParticipant,
} from '@/services/inspection-participant.service';
import type { InspectionPreview } from '@/types/inspection';
import { InspectionDetailPage } from './InspectionDetailPage';

type PreviewState =
  | { phase: 'loading' }
  | { phase: 'ready'; preview: InspectionPreview }
  | { phase: 'not_found' }
  | { phase: 'error'; message: string };

/**
 * Route wrapper for `/inspections/:id`.
 * - Signed-in team members see the normal InspectionLayout + sheet.
 * - Everyone else opening a shared link enters just their Name + Email (no
 *   account, password, or signup/login required) and gets full inspector
 *   access, with their Name recorded on every update and history entry.
 */
export function SharedInspectionPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { loading: authLoading, isHost } = useAuth();
  const { participant, setParticipant, clearParticipant } = useInspectionParticipant();
  const { success: toastSuccess, info: toastInfo } = useToast();

  const [sessionResetNotice, setSessionResetNotice] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  if (authLoading) {
    return <FullPageLoader message="Loading inspection…" />;
  }

  // Authenticated team member -> regular app shell.
  if (isHost) {
    return (
      <InspectionLayout>
        <InspectionDetailPage />
      </InspectionLayout>
    );
  }

  // Unauthenticated participant without saved Name + Email -> prompt gate.
  if (!participant) {
    return (
      <ParticipantEntryGate
        inspectionId={id ?? ''}
        notice={sessionResetNotice}
        onRegistered={(identity) => {
          setSessionResetNotice(null);
          setParticipant(identity);
        }}
      />
    );
  }

  const handleInvalidParticipant = () => {
    clearParticipant();
    setSessionResetNotice(
      'Your participant session expired or was updated on another device. Please enter your name and email again.',
    );
  };

  const handleVehiclesAdded = (results: CreatedVehicleResult[], failures: string[]) => {
    const created = results.filter((result) => result.created);
    const existing = results.length - created.length;
    const parts: string[] = [];
    if (created.length > 0) parts.push(`${created.length} new inspection(s) created`);
    if (existing > 0) parts.push(`${existing} existing VIN(s) reused`);

    if (failures.length > 0) {
      if (results.length > 0) {
        toastInfo(`${parts.join(' · ')}. ${failures.length} VIN(s) still failed.`);
      }
      return;
    }

    setCreateOpen(false);
    if (results.length > 0) {
      const target = results[0]!;
      if (target.created) {
        toastSuccess(`Inspection sheet created for ${target.vin}.`);
      } else {
        toastInfo(`${target.vin} already exists — opening its existing inspection.`);
      }
      navigate(`/inspections/${target.id}`);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-2 px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              to="/"
              className="rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-700"
              aria-label={`${APP_NAME} home`}
            >
              <Logo />
            </Link>
            <span className="hidden rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-[11px] font-medium text-teal-800 sm:inline-flex">
              Participant access
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
              onClick={() => setCreateOpen(true)}
            >
              <span className="hidden sm:inline">Add vehicle</span>
              <span className="sm:hidden">Add</span>
            </Button>
            <div
              className="hidden items-center gap-2 sm:flex"
              title={`${participant.displayName} (${participant.email})`}
            >
              <Avatar name={participant.displayName} size="sm" />
              <div className="leading-tight">
                <p className="max-w-[150px] truncate text-sm font-medium text-slate-700">
                  {participant.displayName}
                </p>
                <p className="max-w-[150px] truncate text-[11px] text-slate-500">
                  {participant.email}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                clearParticipant();
                setSessionResetNotice(null);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-teal-700"
              aria-label="Change participant"
              title="Switch name or email"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span className="hidden md:inline">Change</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <InspectionDetailPage
          guestParticipant={participant}
          onInvalidParticipant={handleInvalidParticipant}
        />
      </main>

      {createOpen ? (
        <CreateVehicleModal
          open
          guestParticipant={participant}
          onClose={() => setCreateOpen(false)}
          onCompleted={handleVehiclesAdded}
        />
      ) : null}
    </div>
  );
}

function ParticipantEntryGate({
  inspectionId,
  notice,
  onRegistered,
}: {
  inspectionId: string;
  notice: string | null;
  onRegistered: (identity: {
    id: string;
    displayName: string;
    email: string;
    token: string;
  }) => void;
}) {
  const validId = isUuid(inspectionId);
  const [previewState, setPreviewState] = useState<PreviewState>(() =>
    validId ? { phase: 'loading' } : { phase: 'not_found' },
  );
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!validId) return undefined;
    let cancelled = false;
    void guestGetInspectionPreview(inspectionId)
      .then((preview) => {
        if (!cancelled) setPreviewState({ phase: 'ready', preview });
      })
      .catch((caught) => {
        if (cancelled) return;
        if (caught instanceof AppError && caught.code === 'inspection_not_found') {
          setPreviewState({ phase: 'not_found' });
        } else {
          setPreviewState({
            phase: 'error',
            message: getErrorMessage(
              caught,
              "We couldn't load this inspection link. Please try again.",
            ),
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [inspectionId, validId]);

  const effectivePreview = validId ? previewState : ({ phase: 'not_found' } as const);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setFormError(null);

    const nameCheck = validateProfileName(name);
    const emailCheck = validateEmail(email);
    setNameError(nameCheck.error ?? null);
    setEmailError(emailCheck.error ?? null);
    if (nameCheck.error || emailCheck.error) return;

    setSubmitting(true);
    try {
      const identity = await registerInspectionParticipant({
        name: nameCheck.value,
        email: emailCheck.value,
      });
      onRegistered(identity);
    } catch (caught) {
      setFormError(
        getErrorMessage(caught, "We couldn't save your details. Please try again."),
      );
      setSubmitting(false);
    }
  };

  const loginNext = encodeURIComponent(`/inspections/${inspectionId}`);

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <header className="border-b border-slate-200/80 bg-white">
        <div className="mx-auto flex h-16 w-full max-w-4xl items-center justify-between px-4 sm:px-6">
          <Link
            to="/"
            className="rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-700"
            aria-label={`${APP_NAME} home`}
          >
            <Logo />
          </Link>
          <Link
            to={`/auth/login?next=${loginNext}`}
            className="text-sm font-medium text-slate-600 underline-offset-2 hover:text-teal-700 hover:underline"
          >
            Admin sign in
          </Link>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center px-4 py-10 sm:px-6">
        {effectivePreview.phase === 'loading' ? (
          <Card className="flex flex-col items-center px-6 py-12 text-center">
            <Spinner className="h-7 w-7" label="Loading inspection" />
            <p className="mt-4 text-sm font-medium text-slate-700">Loading inspection sheet…</p>
          </Card>
        ) : effectivePreview.phase === 'not_found' ? (
          <Card className="p-6 text-center sm:p-8">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
              <SearchX className="h-6 w-6" aria-hidden="true" />
            </div>
            <h1 className="mt-4 text-xl font-semibold tracking-tight text-slate-900">
              Inspection not found
            </h1>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-slate-600">
              This vehicle inspection link doesn&apos;t exist or may have been mistyped. Ask your
              coordinator for a fresh link.
            </p>
            <div className="mx-auto mt-6 flex w-full max-w-xs flex-col gap-2.5">
              <LinkButton to="/" size="lg" fullWidth>
                Back to home
              </LinkButton>
            </div>
          </Card>
        ) : effectivePreview.phase === 'error' ? (
          <Card className="p-6 text-center sm:p-8">
            <Alert tone="error" title="Could not open inspection">
              {effectivePreview.message}
            </Alert>
            <div className="mx-auto mt-6 flex w-full max-w-xs flex-col gap-2.5">
              <Button size="lg" fullWidth onClick={() => window.location.reload()}>
                Try again
              </Button>
            </div>
          </Card>
        ) : (
          <Card className="p-6 sm:p-8">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
              <UserRound className="h-5 w-5" aria-hidden="true" />
            </div>
            <h1 className="mt-4 text-2xl font-semibold tracking-tight text-slate-900">
              Enter your details to continue
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
              No account or password needed. Your name will be saved with every checkpoint update
              you make.
            </p>

            <div className="mt-5 flex items-center gap-3 rounded-xl border border-teal-100 bg-teal-50/60 px-4 py-3">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-700 text-white">
                <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="truncate font-mono text-sm font-semibold text-slate-900">
                  {effectivePreview.preview.vin}
                </p>
                <p className="truncate text-xs text-slate-600">
                  {[effectivePreview.preview.model, effectivePreview.preview.production_line]
                    .filter(Boolean)
                    .join(' · ') || 'Vehicle inspection sheet'}
                </p>
              </div>
            </div>

            {notice ? (
              <Alert tone="warning" className="mt-4">
                {notice}
              </Alert>
            ) : null}

            <form
              onSubmit={(event) => void handleSubmit(event)}
              noValidate
              className="mt-6 space-y-4"
            >
              {formError ? <Alert tone="error">{formError}</Alert> : null}

              <FormField
                label="Full name"
                htmlFor="participant-name"
                error={nameError}
                hint="Shown as the inspector name on saved checkpoints and reports."
              >
                <Input
                  id="participant-name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  autoFocus
                  placeholder="e.g. Maya Patel"
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                    if (nameError) setNameError(null);
                  }}
                  invalid={Boolean(nameError)}
                  aria-describedby={nameError ? 'participant-name-error' : 'participant-name-hint'}
                  disabled={submitting}
                />
              </FormField>

              <FormField
                label="Email address"
                htmlFor="participant-email"
                error={emailError}
              >
                <Input
                  id="participant-email"
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="you@example.com"
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    if (emailError) setEmailError(null);
                  }}
                  invalid={Boolean(emailError)}
                  aria-describedby={emailError ? 'participant-email-error' : undefined}
                  disabled={submitting}
                />
              </FormField>

              <Button
                type="submit"
                size="lg"
                fullWidth
                loading={submitting}
                loadingText="Opening sheet…"
                rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
              >
                Open inspection sheet
              </Button>
            </form>

            <p className="mt-5 border-t border-slate-100 pt-4 text-center text-xs leading-relaxed text-slate-500">
              Saved on this device so you don&apos;t have to re-enter it. Managing dashboard or
              checkpoints?{' '}
              <Link
                to={`/auth/login?next=${loginNext}`}
                className="font-medium text-teal-700 underline-offset-2 hover:text-teal-800 hover:underline"
              >
                Sign in as admin
              </Link>
            </p>
          </Card>
        )}
      </main>
    </div>
  );
}
