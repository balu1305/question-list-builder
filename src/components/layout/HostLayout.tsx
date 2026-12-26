import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { LayoutDashboard, LogOut, Settings } from 'lucide-react';
import { Logo } from '@/components/common/Logo';
import { Avatar } from '@/components/common/Avatar';
import { Spinner } from '@/components/common/Spinner';
import { useAuth } from '@/hooks/useAuth';
import { APP_NAME } from '@/lib/constants';
import { cn } from '@/lib/utils';

/** Authenticated host shell: top navigation + centered content column. */
export function HostLayout() {
  const { user, profile, signOut } = useAuth();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);

  const metadataName =
    typeof user?.user_metadata?.display_name === 'string' ? user.user_metadata.display_name : '';
  const displayName = profile?.display_name || metadataName || user?.email?.split('@')[0] || 'Host';

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
    } catch {
      // AuthProvider always clears local state; continue to the landing page.
    } finally {
      setSigningOut(false);
      navigate('/', { replace: true });
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <a
        href="#host-main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-teal-800 focus:shadow-lg"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-2 px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-4 sm:gap-6">
            <Link
              to="/dashboard"
              className="rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-700"
              aria-label={`${APP_NAME} dashboard`}
            >
              <Logo />
            </Link>
            <nav aria-label="Host navigation" className="hidden sm:block">
              <NavLink
                to="/dashboard"
                className={({ isActive }) =>
                  cn(
                    'inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                    isActive
                      ? 'bg-teal-50 text-teal-800'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
                  )
                }
              >
                <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
                Dashboard
              </NavLink>
            </nav>
          </div>

          <div className="flex items-center gap-1 sm:gap-2">
            <div className="mr-1 hidden items-center gap-2 lg:flex" title={user?.email ?? undefined}>
              <Avatar name={displayName} size="sm" />
              <span className="max-w-[150px] truncate text-sm font-medium text-slate-700">
                {displayName}
              </span>
            </div>
            <Link
              to="/settings"
              className="inline-flex h-10 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-teal-700 sm:px-3"
              aria-label="Profile and settings"
            >
              <Settings className="h-4 w-4" aria-hidden="true" />
              <span className="hidden md:inline">Settings</span>
            </Link>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              disabled={signingOut}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-teal-700 disabled:opacity-60 sm:px-3"
              aria-label="Sign out"
            >
              {signingOut ? (
                <Spinner className="h-4 w-4" label="Signing out" />
              ) : (
                <LogOut className="h-4 w-4" aria-hidden="true" />
              )}
              <span className="hidden md:inline">Sign out</span>
            </button>
          </div>
        </div>
      </header>

      <main id="host-main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
        <Outlet />
      </main>
    </div>
  );
}
