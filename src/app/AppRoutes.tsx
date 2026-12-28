import { Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from '@/components/layout/ProtectedRoute';
import { PublicLayout } from '@/components/layout/PublicLayout';
import { InspectionLayout } from '@/components/inspection/InspectionLayout';
import { AuthCallbackPage } from '@/pages/AuthCallbackPage';
import { ForgotPasswordPage } from '@/pages/ForgotPasswordPage';
import { LoginPage } from '@/pages/LoginPage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { RegisterPage } from '@/pages/RegisterPage';
import { ResetPasswordPage } from '@/pages/ResetPasswordPage';
import { SettingsPage } from '@/pages/SettingsPage';
import { ActivityPage } from '@/pages/inspection/ActivityPage';
import { AdminCheckpointsPage } from '@/pages/inspection/AdminCheckpointsPage';
import { AdminTeamPage } from '@/pages/inspection/AdminTeamPage';
import { InspectionDashboardPage } from '@/pages/inspection/InspectionDashboardPage';
import { InspectionLandingPage } from '@/pages/inspection/InspectionLandingPage';
import { ReportsPage } from '@/pages/inspection/ReportsPage';
import { SharedInspectionPage } from '@/pages/inspection/SharedInspectionPage';

/**
 * Route table for the assembly-line checkpoint inspection app. Kept free of
 * providers / BrowserRouter so tests can render it inside a MemoryRouter.
 */
export function AppRoutes() {
  return (
    <Routes>
      {/* Public landing */}
      <Route element={<PublicLayout />}>
        <Route path="/" element={<InspectionLandingPage />} />
      </Route>

      {/* Auth pages (standalone centered layout) */}
      <Route path="/auth/login" element={<LoginPage />} />
      <Route path="/auth/register" element={<RegisterPage />} />
      <Route path="/auth/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/auth/reset-password" element={<ResetPasswordPage />} />
      <Route path="/auth/callback" element={<AuthCallbackPage />} />

      {/* Shared vehicle inspection link (supports passwordless Name + Email for participants) */}
      <Route path="/inspections/:id" element={<SharedInspectionPage />} />

      {/* Signed-in team members */}
      <Route element={<ProtectedRoute />}>
        <Route element={<InspectionLayout />}>
          <Route path="/dashboard" element={<InspectionDashboardPage />} />
          <Route path="/reports" element={<ReportsPage />} />
          <Route path="/activity" element={<ActivityPage />} />
          <Route path="/checkpoints" element={<AdminCheckpointsPage />} />
          <Route path="/team" element={<AdminTeamPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Route>
      </Route>

      {/* Fallback */}
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
