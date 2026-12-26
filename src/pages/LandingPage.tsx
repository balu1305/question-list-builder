import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  Download,
  FilePlus2,
  History,
  PauseCircle,
  QrCode,
  ShieldCheck,
  Users,
  Zap,
} from 'lucide-react';
import { Badge } from '@/components/common/Badge';
import { Avatar } from '@/components/common/Avatar';
import { Button } from '@/components/common/Button';
import { Card } from '@/components/common/Card';
import { LinkButton } from '@/components/common/LinkButton';
import { useAuth } from '@/hooks/useAuth';
import { validateSessionCode } from '@/lib/validators';

const HOW_IT_WORKS = [
  {
    step: '1',
    icon: FilePlus2,
    title: 'Build your questionnaire',
    description:
      'Add text questions, drag them into the right order, and preview the whole set before going live.',
  },
  {
    step: '2',
    icon: QrCode,
    title: 'Open a live session',
    description:
      'Share a six-character code, a link, or a QR code. Participants join from any phone with just a display name.',
  },
  {
    step: '3',
    icon: Zap,
    title: 'First answer wins',
    description:
      'Everyone sees the same question at the same time. The first valid answer is accepted and the next question opens for everyone instantly.',
  },
] as const;

const FEATURES = [
  {
    icon: Users,
    title: 'One question for everyone',
    description:
      'The active question comes from the server, so late joiners and reconnecting devices always land on the same question as the room.',
  },
  {
    icon: ShieldCheck,
    title: 'First submission wins',
    description:
      'A database transaction locks the session when an answer arrives. Simultaneous submissions can never create two accepted answers.',
  },
  {
    icon: PauseCircle,
    title: 'Pause and resume anytime',
    description:
      'Need a moment? Pause submissions without losing the current question or anyone’s typed draft, then resume where you left off.',
  },
  {
    icon: History,
    title: 'History stays visible',
    description:
      'Every accepted answer is recorded with the participant’s name and time, and remains available in read-only history.',
  },
  {
    icon: Download,
    title: 'Export results as CSV',
    description:
      'The host can download every accepted answer with question numbers, participant names, IDs and ISO 8601 timestamps.',
  },
  {
    icon: Zap,
    title: 'Live updates, no refresh',
    description:
      'Realtime broadcasts notify every screen when a session starts, pauses, advances or completes — and each client reconciles with the database.',
  },
] as const;

export function LandingPage() {
  const { isHost } = useAuth();
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);

  const handleJoin = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = validateSessionCode(code);
    if (result.error) {
      setCodeError(result.error);
      return;
    }
    setCodeError(null);
    navigate(`/join/${result.value}`);
  };

  return (
    <div className="bg-slate-50">
      {/* Hero */}
      <section className="mx-auto w-full max-w-6xl px-4 pb-16 pt-10 sm:px-6 sm:pt-16 lg:px-8 lg:pb-24 lg:pt-20">
        <div className="grid items-center gap-12 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-14">
          <div className="min-w-0">
            <Badge tone="teal" className="px-3 py-1 text-xs">
              Live collaborative questionnaires
            </Badge>
            <h1 className="mt-5 text-4xl font-semibold leading-[1.08] tracking-tight text-slate-900 sm:text-5xl lg:text-[3.4rem]">
              One question.
              <br />
              <span className="text-teal-700">Everyone in sync.</span>
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
              Pulseboard keeps every participant on the same question at the same time. The
              first valid answer wins, gets recorded with its author, and moves the whole room
              to the next question — automatically.
            </p>

            {/* Join by code */}
            <form
              onSubmit={handleJoin}
              noValidate
              className="mt-8 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm shadow-slate-900/[0.03] sm:p-5"
            >
              <label
                htmlFor="landing-session-code"
                className="text-sm font-semibold text-slate-900"
              >
                Have a session code?
              </label>
              <p className="mt-0.5 text-xs text-slate-500">
                Join the live session on this device in a couple of taps.
              </p>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <input
                  id="landing-session-code"
                  name="session-code"
                  type="text"
                  inputMode="text"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  placeholder="e.g. K7MPQ2"
                  value={code}
                  onChange={(event) => {
                    setCode(event.target.value);
                    if (codeError) setCodeError(null);
                  }}
                  aria-invalid={codeError ? true : undefined}
                  aria-describedby={codeError ? 'landing-session-code-error' : undefined}
                  className="flex h-12 w-full flex-1 rounded-xl border border-slate-300 bg-white px-4 font-mono text-lg uppercase tracking-[0.2em] text-slate-900 shadow-sm transition-colors placeholder:font-sans placeholder:text-base placeholder:uppercase placeholder:tracking-normal placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 aria-[invalid=true]:border-red-500"
                />
                <Button type="submit" size="lg" rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}>
                  Join session
                </Button>
              </div>
              {codeError ? (
                <p
                  id="landing-session-code-error"
                  role="alert"
                  className="mt-2 text-sm text-red-600"
                >
                  {codeError}
                </p>
              ) : null}
            </form>

            <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3 text-sm">
              {isHost ? (
                <LinkButton
                  to="/dashboard"
                  variant="secondary"
                  size="lg"
                  rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
                >
                  Open your dashboard
                </LinkButton>
              ) : (
                <>
                  <LinkButton to="/auth/register" variant="secondary" size="lg">
                    Host a session
                  </LinkButton>
                  <Link
                    to="/auth/login"
                    className="font-medium text-teal-700 underline-offset-2 hover:text-teal-800 hover:underline"
                  >
                    Host sign in
                  </Link>
                </>
              )}
              <Link
                to="/join"
                className="font-medium text-slate-600 underline-offset-2 hover:text-slate-900 hover:underline"
              >
                Join with a code
              </Link>
            </div>

            <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-slate-500">
              <li className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
                No participant account needed
              </li>
              <li className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
                Works great on phones
              </li>
              <li className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
                Built for live rooms
              </li>
            </ul>
          </div>

          {/* Illustrative mock */}
          <figure className="relative mx-auto w-full max-w-md lg:max-w-none">
            <div
              aria-hidden="true"
              className="absolute -inset-3 -z-10 hidden rounded-[2rem] bg-teal-50 sm:block"
            />
            <div
              aria-hidden="true"
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xl shadow-slate-900/[0.06] sm:p-6"
            >
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
                  <span className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-60" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-600" />
                  </span>
                  Live · Sample session
                </span>
                <span className="text-xs text-slate-500">3 of 5 answered</span>
              </div>
              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                <div className="h-full w-3/5 rounded-full bg-teal-600" />
              </div>

              <p className="mt-6 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Question 4 of 5
              </p>
              <p className="mt-1.5 text-lg font-semibold leading-snug tracking-tight text-slate-900">
                What&apos;s one small habit that has improved your focus?
              </p>

              <div className="mt-4 rounded-xl border border-teal-200 bg-teal-50/40 px-3.5 py-3 text-sm text-slate-500">
                Start your answer here…
              </div>
              <div className="mt-3 inline-flex h-10 items-center justify-center rounded-lg bg-teal-700 px-4 text-sm font-medium text-white">
                Submit answer
              </div>
              <p className="mt-3 text-xs text-slate-500">
                Only the first valid answer is accepted.
              </p>
            </div>

            <div
              aria-hidden="true"
              className="mt-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-lg shadow-slate-900/[0.07] sm:absolute sm:-bottom-8 sm:-right-2 sm:mt-0 sm:w-72"
            >
              <div className="flex items-center gap-2.5">
                <Avatar name="Maya Patel" className="h-8 w-8 text-[10px]" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-slate-900">Maya Patel</p>
                  <p className="text-[11px] text-slate-500">First valid answer · just now</p>
                </div>
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
              </div>
              <p className="mt-2.5 text-sm leading-relaxed text-slate-700">
                “Two minutes of planning before opening my laptop.”
              </p>
            </div>

            <figcaption className="mt-4 text-center text-xs text-slate-500 sm:mt-12 sm:text-left">
              Illustration — a live session in action.
            </figcaption>
          </figure>
        </div>
      </section>

      {/* How it works */}
      <section className="border-y border-slate-200/80 bg-white">
        <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">
              How it works
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
              From blank page to a live room in three steps
            </h2>
          </div>
          <ol className="mt-8 grid gap-4 md:grid-cols-3 md:gap-6">
            {HOW_IT_WORKS.map((item) => (
              <li
                key={item.step}
                className="rounded-2xl border border-slate-200/80 bg-slate-50/60 p-5 sm:p-6"
              >
                <div className="flex items-center justify-between">
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-teal-700 text-white">
                    <item.icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="font-mono text-xs font-semibold text-slate-400">
                    STEP {item.step}
                  </span>
                </div>
                <h3 className="mt-4 text-base font-semibold tracking-tight text-slate-900">
                  {item.title}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                  {item.description}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Features */}
      <section className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">
            Built for the moment
          </p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
            Everything a live group question needs, and nothing it doesn&apos;t
          </h2>
        </div>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-5">
          {FEATURES.map((feature) => (
            <Card key={feature.title} className="p-5">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                <feature.icon className="h-[18px] w-[18px]" aria-hidden="true" />
              </span>
              <h3 className="mt-3.5 text-sm font-semibold tracking-tight text-slate-900">
                {feature.title}
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                {feature.description}
              </p>
            </Card>
          ))}
        </div>
      </section>

      {/* Closing CTA */}
      <section className="mx-auto w-full max-w-6xl px-4 pb-16 sm:px-6 lg:px-8">
        <div className="flex flex-col items-start justify-between gap-5 rounded-2xl bg-teal-800 px-6 py-8 text-white sm:px-8 md:flex-row md:items-center">
          <div className="max-w-xl">
            <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">
              Ready to run your next group question?
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-teal-100">
              Create a questionnaire and open a live session in under a minute. Participants
              only need the code and a display name.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            {isHost ? (
              <LinkButton
                to="/dashboard"
                className="bg-white text-teal-800 hover:bg-teal-50 focus-visible:outline-white"
                size="lg"
                rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
              >
                Open dashboard
              </LinkButton>
            ) : (
              <>
                <LinkButton
                  to="/auth/register"
                  className="bg-white text-teal-800 hover:bg-teal-50 focus-visible:outline-white"
                  size="lg"
                >
                  Host a session
                </LinkButton>
                <LinkButton
                  to="/auth/login"
                  variant="ghost"
                  size="lg"
                  className="text-teal-50 hover:bg-teal-700/60 hover:text-white focus-visible:outline-white"
                >
                  Sign in
                </LinkButton>
              </>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
