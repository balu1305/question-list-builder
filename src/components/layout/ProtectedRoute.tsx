import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { FullPageLoader } from '@/components/common/Spinner';
import { useAuth } from '@/hooks/useAuth';

/**
 * Guards host-only routes. Unauthenticated and anonymous (participant) users
 * are redirected to sign in. Server-side RLS and RPC authorization remain the
 * real security boundary — this only improves the UX.
 */
export function ProtectedRoute() {
  const { loading, isHost } = useAuth();
  const location = useLocation();

  if (loading) {
    return <FullPageLoader message="Checking your session…" />;
  }

  if (!isHost) {
    const next = `${location.pathname}${location.search}`;
    return <Navigate to={`/auth/login?next=${encodeURIComponent(next)}`} replace />;
  }

  return <Outlet />;
}
