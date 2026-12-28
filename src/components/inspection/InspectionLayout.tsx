import { useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Activity,
  ClipboardList,
  FileBarChart,
  LayoutDashboard,
  LogOut,
  Settings,
  Settings2,
  Users,
} from 'lucide-react';
import { Avatar } from '@/components/common/Avatar';
import { Logo } from '@/components/common/Logo';
import { Spinner } from '@/components/common/Spinner';
import { useAuth } from '@/hooks/useAuth';
import { APP_NAME } from '@/lib/constants';
import { cn } from '@/lib/utils';

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, adminOnly: false },
  { to: '/reports', label: 'Reports', icon: FileBarChart, adminOnly: false },
  { to: '/activity', label: 'Activity', icon: Activity, adminOnly: false },
  { to: '/checkpoints', label: 'Checkpoints', icon: Settings2, adminOnly: true },
  { to: '/team', label: 'Team', icon: Users, adminOnly: true },
] as const;

function navLinkClasses({ isActive }: { isActive: boolean }) {
  return cn(
    'inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
    isActive
      ? 'bg-teal-50 text-teal-800'
      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
  );
}

/** Authenticated shell for the inspection application. */
export function InspectionLayout({ children }: { children?: ReactNode } = {}) {
  const { user, profile, role, isAdmin, signOut } = useAuth();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);

  const metadataName =
    typeof user?.user_metadata?.display_name === 'string' ? user.user_metadata.display_name : '';
  const displayName = profile?.display_name || metadataName || user?.email?.split('@')[0] || 'Inspector';

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
    } catch {
      // AuthProvider clears local state regardless.
    } finally {
      setSigningOut(false);
      navigate('/', { replace: true });
    }
  };

  const visibleItems = NAV_ITEMS.filter((item) => !item.adminOnly || isAdmin);

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-teal-800 focus:shadow-lg"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-2 px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-4 sm:gap-6">
            <Link
              to="/dashboard"
              className="rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-700"
              aria-label={`${APP_NAME} dashboard`}
            >
              <Logo />
            </Link>
            <nav aria-label="Main navigation" className="hidden items-center gap-1 md:flex">
              {visibleItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink key={item.to} to={item.to} className={navLinkClasses}>
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    {item.label}
                  </NavLink>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-1 sm:gap-2">
            <div className="mr-1 hidden items-center gap-2 lg:flex" title={user?.email ?? undefined}>
              <Avatar name={displayName} size="sm" />
              <div className="leading-tight">
                <p className="max-w-[150px] truncate text-sm font-medium text-slate-700">
                  {displayName}
                </p>
                <p className="text-[11px] font-medium capitalize text-slate-500">{role}</p>
              </div>
            </div>
            <Link
              to="/settings"
              className="inline-flex h-10 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-teal-700 sm:px-3"
              aria-label="Profile and settings"
            >
              <Settings className="h-4 w-4" aria-hidden="true" />
              <span className="hidden lg:inline">Settings</span>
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
              <span className="hidden lg:inline">Sign out</span>
            </button>
          </div>
        </div>

        {/* Mobile / tablet navigation row */}
        <nav
          aria-label="Mobile navigation"
          className="flex items-center gap-1 overflow-x-auto border-t border-slate-100 px-4 py-2 md:hidden"
        >
          {visibleItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink key={item.to} to={item.to} className={navLinkClasses}>
                <Icon className="h-4 w-4" aria-hidden="true" />
                {item.label}
              </NavLink>
            );
          })}
          <NavLink to="/settings" className={navLinkClasses}>
            <ClipboardList className="h-4 w-4" aria-hidden="true" />
            Settings
          </NavLink>
        </nav>
      </header>

      <main id="main-content" className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        {children ?? <Outlet />}
      </main>
    </div>
  );
}
