import { Route, Routes } from 'react-router-dom';
import { HostLayout } from '@/components/layout/HostLayout';
import { ProtectedRoute } from '@/components/layout/ProtectedRoute';
import { PublicLayout } from '@/components/layout/PublicLayout';
import { AuthCallbackPage } from '@/pages/AuthCallbackPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { ForgotPasswordPage } from '@/pages/ForgotPasswordPage';
import { HostSessionPage } from '@/pages/HostSessionPage';
import { JoinSessionPage } from '@/pages/JoinSessionPage';
import { LandingPage } from '@/pages/LandingPage';
import { LoginPage } from '@/pages/LoginPage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { ParticipantSessionPage } from '@/pages/ParticipantSessionPage';
import { QuestionnaireDetailPage } from '@/pages/QuestionnaireDetailPage';
import { QuestionnaireEditorPage } from '@/pages/QuestionnaireEditorPage';
import { QuestionnairePreviewPage } from '@/pages/QuestionnairePreviewPage';
import { RegisterPage } from '@/pages/RegisterPage';
import { ResetPasswordPage } from '@/pages/ResetPasswordPage';
import { SessionResultsPage } from '@/pages/SessionResultsPage';
import { SettingsPage } from '@/pages/SettingsPage';

/**
 * Route table for the whole app. Kept free of providers / BrowserRouter so
 * tests can render it inside a MemoryRouter with mocked hooks.
 */
export function AppRoutes() {
  return (
    <Routes>
      {/* Public pages */}
      <Route element={<PublicLayout />}>
        <Route path="/" element={<LandingPage />} />
        <Route path="/join" element={<JoinSessionPage />} />
        <Route path="/join/:sessionCode" element={<JoinSessionPage />} />
      </Route>

      {/* Participant live session (standalone, no host shell) */}
      <Route path="/sessions/:id/participant" element={<ParticipantSessionPage />} />

      {/* Auth pages (standalone centered layout) */}
      <Route path="/auth/login" element={<LoginPage />} />
      <Route path="/auth/register" element={<RegisterPage />} />
      <Route path="/auth/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/auth/reset-password" element={<ResetPasswordPage />} />
      <Route path="/auth/callback" element={<AuthCallbackPage />} />

      {/* Host-only pages */}
      <Route element={<ProtectedRoute />}>
        <Route element={<HostLayout />}>
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/questionnaires/new" element={<QuestionnaireEditorPage mode="create" />} />
          <Route path="/questionnaires/:id" element={<QuestionnaireDetailPage />} />
          <Route path="/questionnaires/:id/edit" element={<QuestionnaireEditorPage mode="edit" />} />
          <Route path="/questionnaires/:id/preview" element={<QuestionnairePreviewPage />} />
          <Route path="/sessions/:id/host" element={<HostSessionPage />} />
          <Route path="/sessions/:id/results" element={<SessionResultsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Route>
      </Route>

      {/* Fallback */}
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
