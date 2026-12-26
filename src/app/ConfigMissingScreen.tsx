import { KeyRound, TerminalSquare } from 'lucide-react';
import { Logo } from '@/components/common/Logo';

/**
 * Shown when the Supabase environment variables are missing. Keeps the app
 * buildable and gives the developer exact instructions instead of crashing.
 */
export function ConfigMissingScreen() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-xl">
        <div className="mb-6 flex justify-center">
          <Logo size="lg" />
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
              <KeyRound className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-slate-900">
                Connect your Supabase project
              </h1>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                This app was built without credentials baked in. Add your Supabase project URL and
                public anon key to a local <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">.env</code>{' '}
                (or your Vercel environment variables), then restart the dev server.
              </p>
            </div>
          </div>

          <div className="mt-6 rounded-xl border border-slate-200 bg-slate-900 p-4 font-mono text-xs leading-relaxed text-slate-100">
            <div className="mb-2 flex items-center gap-2 text-slate-400">
              <TerminalSquare className="h-4 w-4" aria-hidden="true" />
              .env
            </div>
            <div>VITE_SUPABASE_URL=https://your-project.supabase.co</div>
            <div>VITE_SUPABASE_ANON_KEY=your-anon-key</div>
          </div>

          <ol className="mt-6 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-slate-600">
            <li>
              Create a Supabase project and apply the SQL files in{' '}
              <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">supabase/migrations</code>.
            </li>
            <li>Enable anonymous sign-ins under Authentication → Providers.</li>
            <li>Copy the Project URL and the public anon key from Project Settings → API.</li>
            <li>Restart the app. Full setup steps are in README.md.</li>
          </ol>

          <p className="mt-6 rounded-lg bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-800">
            Never put the Supabase service-role key in a frontend environment variable. Only the
            public anon key belongs here.
          </p>
        </div>
      </div>
    </div>
  );
}
