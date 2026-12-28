import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  FileSpreadsheet,
  History,
  ListChecks,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Users,
} from 'lucide-react';
import { Badge } from '@/components/common/Badge';
import { LinkButton } from '@/components/common/LinkButton';
import { useAuth } from '@/hooks/useAuth';
import { APP_NAME } from '@/lib/constants';

const FEATURES = [
  {
    icon: ListChecks,
    title: '54 checkpoints, auto-created per VIN',
    description:
      'Enter a VIN or vehicle number once. A complete inspection sheet is created automatically, and existing VINs always reopen their saved record.',
  },
  {
    icon: AlertTriangle,
    title: 'Clear four-status outcomes',
    description:
      'Mark each checkpoint OK, Not OK, Minor Issue or NA with colour-coded rows. Not OK and Minor Issue require remarks; measurements are tracked alongside.',
  },
  {
    icon: RefreshCw,
    title: 'Live collaborative updates',
    description:
      'Multiple inspectors work on different vehicles or checkpoints at the same time. Changes sync without a refresh, with the last-updated user and timestamp shown.',
  },
  {
    icon: LockKeyhole,
    title: 'Conflicts surfaced, never silent',
    description:
      'Every checkpoint update is version-checked. If someone else changed it first, you see both values and explicitly choose to keep the latest or overwrite.',
  },
  {
    icon: History,
    title: 'Full history and live activity',
    description:
      'Previous statuses, remarks, measurements, users and timestamps are preserved per checkpoint and in a team-wide live activity log.',
  },
  {
    icon: FileSpreadsheet,
    title: 'Excel and PDF reports',
    description:
      'Download an individual VIN inspection as Excel or PDF, or export a consolidated multi-vehicle Excel workbook with summary, checkpoint and issue sheets.',
  },
  {
    icon: Users,
    title: 'Role-based team access',
    description:
      'Every team member signs in individually. Administrators manage roles (admin, inspector, viewer) and can add, edit, reorder or deactivate checkpoints.',
  },
  {
    icon: Smartphone,
    title: 'Works on desktop, tablet and phone',
    description:
      'A responsive layout keeps the dashboard, inspection sheet, filters and exports usable on the factory floor, in the office or on a tablet.',
  },
] as const;

export function InspectionLandingPage() {
  const { isHost } = useAuth();

  return (
    <div className="bg-slate-50">
      <section className="mx-auto w-full max-w-6xl px-4 pb-16 pt-10 sm:px-6 sm:pt-16 lg:px-8 lg:pb-20 lg:pt-20">
        <div className="mx-auto max-w-3xl text-center">
          <Badge tone="teal" className="px-3 py-1 text-xs">
            Assembly line quality control
          </Badge>
          <h1 className="mt-5 text-4xl font-semibold leading-[1.08] tracking-tight text-slate-900 sm:text-5xl">
            Every vehicle.
            <br />
            <span className="text-teal-700">Every checkpoint in sync.</span>
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-slate-600 sm:text-lg">
            {APP_NAME} tracks vehicles by VIN through a standard assembly-line checkpoint
            inspection. Capture pass/fail outcomes, remarks and measurements on a shared live
            sheet, with history, conflict protection and one-click reports.
          </p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            {isHost ? (
              <LinkButton
                to="/dashboard"
                size="lg"
                rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
              >
                Open inspection dashboard
              </LinkButton>
            ) : (
              <>
                <LinkButton
                  to="/auth/login"
                  size="lg"
                  rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
                >
                  Sign in to inspect
                </LinkButton>
                <LinkButton to="/auth/register" size="lg" variant="secondary">
                  Create a team account
                </LinkButton>
              </>
            )}
          </div>
          <ul className="mt-7 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-slate-500">
            <li className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
              54 preset checkpoints
            </li>
            <li className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
              Live team sync
            </li>
            <li className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
              Excel & PDF exports
            </li>
            <li className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
              Role-based permissions
            </li>
          </ul>
        </div>

        {/* Product preview */}
        <div className="mx-auto mt-12 max-w-4xl">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xl shadow-slate-900/[0.06] sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-teal-700 text-white">
                  <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-slate-900">1HGCM82633A004352</p>
                  <p className="text-xs text-slate-500">Sedan X · Line A</p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
                <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
                Live · synced
              </span>
            </div>
            <div className="mt-4 grid gap-2 sm:grid-cols-3">
              {[
                { label: 'VIN verification', status: 'OK', tone: 'emerald', remark: '' },
                {
                  label: 'Paint finish',
                  status: 'Minor Issue',
                  tone: 'amber',
                  remark: 'Light swirl mark on rear quarter panel',
                },
                {
                  label: 'Brake pedal',
                  status: 'Not OK',
                  tone: 'red',
                  remark: 'Pedal travel exceeds specification',
                },
              ].map((row) => (
                <div
                  key={row.label}
                  className={
                    row.tone === 'amber'
                      ? 'rounded-xl border border-amber-200 bg-amber-50/60 p-3'
                      : row.tone === 'red'
                        ? 'rounded-xl border border-red-200 bg-red-50/60 p-3'
                        : 'rounded-xl border border-emerald-200 bg-emerald-50/50 p-3'
                  }
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-800">{row.label}</p>
                    <span
                      className={
                        row.tone === 'amber'
                          ? 'rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-semibold text-white'
                          : row.tone === 'red'
                            ? 'rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-semibold text-white'
                            : 'rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white'
                      }
                    >
                      {row.status}
                    </span>
                  </div>
                  <p className="mt-1.5 min-h-[16px] text-[11px] text-slate-600">
                    {row.remark || 'No remarks'}
                  </p>
                </div>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <Activity className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
                Last updated by Ivan Inspector · just now
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
                Version-checked saves
              </span>
            </div>
          </div>
        </div>
      </section>

      <section className="border-y border-slate-200/80 bg-white">
        <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">
              Built for assembly-line inspection
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
              From VIN intake to release sign-off
            </h2>
          </div>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((feature) => (
              <article
                key={feature.title}
                className="rounded-2xl border border-slate-200/80 bg-slate-50/60 p-5"
              >
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-teal-700 text-white">
                  <feature.icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <h3 className="mt-4 text-sm font-semibold tracking-tight text-slate-900">
                  {feature.title}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  {feature.description}
                </p>
              </article>
            ))}
          </div>
          <div className="mt-10 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-teal-200 bg-teal-50/60 p-5">
            <div>
              <p className="text-sm font-semibold text-slate-900">
                Ready to inspect your next vehicle?
              </p>
              <p className="mt-0.5 text-xs text-slate-600">
                Sign in with your team account or ask an administrator to set up your role.
              </p>
            </div>
            <Link
              to={isHost ? '/dashboard' : '/auth/login'}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-teal-700 px-4 text-sm font-medium text-white shadow-sm transition-colors hover:bg-teal-800"
            >
              {isHost ? 'Open dashboard' : 'Sign in'}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
