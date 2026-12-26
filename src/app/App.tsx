import { useEffect } from 'react';
import { BrowserRouter, useLocation } from 'react-router-dom';
import { AuthProvider } from '@/app/providers/AuthProvider';
import { ConfigMissingScreen } from '@/app/ConfigMissingScreen';
import { ErrorBoundary } from '@/app/ErrorBoundary';
import { AppRoutes } from '@/app/AppRoutes';
import { ToastProvider } from '@/components/common/ToastProvider';
import { isSupabaseConfigured } from '@/lib/supabase';

/** Scrolls to the top of the page on every route change. */
function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

export function App() {
  if (!isSupabaseConfigured) {
    return <ConfigMissingScreen />;
  }

  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <ScrollToTop />
            <AppRoutes />
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}

export default App;
