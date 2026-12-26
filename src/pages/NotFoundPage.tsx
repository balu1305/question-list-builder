import { Compass, House, LayoutDashboard } from 'lucide-react';
import { Logo } from '@/components/common/Logo';
import { LinkButton } from '@/components/common/LinkButton';
import { APP_NAME } from '@/lib/constants';

export function NotFoundPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-lg text-center">
        <div className="flex justify-center">
          <Logo size="lg" />
        </div>
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-50 text-teal-700">
            <Compass className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="mt-4 font-mono text-xs font-semibold uppercase tracking-[0.3em] text-slate-400">
            404 · Page not found
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">
            This page doesn&apos;t exist
          </h1>
          <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-slate-600">
            The page you were looking for may have moved, or the link might be incorrect. Head
            back to {APP_NAME} to join a session or manage your questionnaires.
          </p>
          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
            <LinkButton to="/" leftIcon={<House className="h-4 w-4" aria-hidden="true" />}>
              Back to home
            </LinkButton>
            <LinkButton
              to="/dashboard"
              variant="secondary"
              leftIcon={<LayoutDashboard className="h-4 w-4" aria-hidden="true" />}
            >
              Open dashboard
            </LinkButton>
          </div>
        </div>
      </div>
    </div>
  );
}
