import type { Session, User } from '@supabase/supabase-js';
import { getSupabase } from '@/lib/supabase';
import { AppError, isNetworkError, NETWORK_ERROR_MESSAGE } from '@/lib/errors';
import { validateProfileName } from '@/lib/validators';
import type { ProfileRow } from '@/types/database';

interface AuthErrorLike {
  message?: string;
  code?: string;
  status?: number;
  name?: string;
}

/** Supabase reports anonymous users through `is_anonymous` (and the provider). */
export function isAnonymousUser(user: User | null | undefined): boolean {
  if (!user) return false;
  const candidate = user as User & { is_anonymous?: boolean };
  if (typeof candidate.is_anonymous === 'boolean') return candidate.is_anonymous;
  const metadata = user.app_metadata as Record<string, unknown> | undefined;
  return metadata?.provider === 'anonymous';
}

/** True only for fully registered host accounts (never anonymous participants). */
export function isHostUser(user: User | null | undefined): boolean {
  return Boolean(user) && !isAnonymousUser(user);
}

/** Translate Supabase auth errors into clear, non-technical messages. */
export function mapAuthErrorMessage(error: AuthErrorLike | null | undefined): string {
  if (!error) return 'Something went wrong while signing you in. Please try again.';
  if (isNetworkError(error)) return NETWORK_ERROR_MESSAGE;

  const message = error.message ?? '';
  const code = error.code ?? '';
  const lower = message.toLowerCase();

  if (code === 'invalid_credentials' || /invalid login credentials/.test(lower)) {
    return 'Email or password is incorrect.';
  }
  if (code === 'email_not_confirmed' || /email not confirmed/.test(lower)) {
    return 'Please confirm your email address before signing in. Check your inbox for the confirmation link.';
  }
  if (
    code === 'user_already_exists' ||
    code === 'email_exists' ||
    /already registered|already been registered|already exists/.test(lower)
  ) {
    return 'An account with this email already exists. Try signing in instead.';
  }
  if (code === 'anonymous_provider_disabled' || /anonymous sign-ins are disabled/.test(lower)) {
    return 'Participant access is unavailable right now. Please ask the host for help.';
  }
  if (code === 'weak_password' || /password should be at least|weak password/.test(lower)) {
    return 'Password is too weak. Use at least 8 characters.';
  }
  if (code === 'same_password' || /should be different from the old password/.test(lower)) {
    return 'Choose a password that is different from your current one.';
  }
  if (
    code === 'over_email_send_rate_limit' ||
    code === 'over_request_rate_limit' ||
    /for security purposes|rate limit|too many requests/.test(lower)
  ) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  if (code === 'signup_disabled' || /signups not allowed|signup.*disabled/.test(lower)) {
    return 'New registrations are currently disabled.';
  }
  if (
    code === 'otp_expired' ||
    code === 'flow_state_expired' ||
    /expired|invalid.*token|auth session missing/.test(lower)
  ) {
    return 'That link or session has expired. Please request a new one and try again.';
  }
  if (/invalid email|unable to validate email/.test(lower)) {
    return 'Enter a valid email address.';
  }
  if (error.status === 429) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  return 'Something went wrong while signing you in. Please try again.';
}

function toAuthError(error: AuthErrorLike): AppError {
  return new AppError('auth_error', mapAuthErrorMessage(error));
}

export async function getCurrentSession(): Promise<Session | null> {
  const { data, error } = await getSupabase().auth.getSession();
  if (error) throw toAuthError(error);
  return data.session;
}

export async function signInWithEmail(email: string, password: string): Promise<Session> {
  const { data, error } = await getSupabase().auth.signInWithPassword({ email, password });
  if (error) throw toAuthError(error);
  if (!data.session) {
    throw new AppError('auth_error', 'We could not start your session. Please try again.');
  }
  return data.session;
}

export interface SignUpResult {
  session: Session | null;
  needsEmailConfirmation: boolean;
}

export async function signUpHost(input: {
  email: string;
  password: string;
  displayName: string;
}): Promise<SignUpResult> {
  const { data, error } = await getSupabase().auth.signUp({
    email: input.email,
    password: input.password,
    options: {
      data: { display_name: input.displayName },
      emailRedirectTo: `${window.location.origin}/auth/callback`,
    },
  });
  if (error) throw toAuthError(error);

  // Supabase obfuscates existing accounts by returning a user with no identities.
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    throw new AppError(
      'email_in_use',
      'An account with this email already exists. Try signing in instead.',
    );
  }

  return { session: data.session ?? null, needsEmailConfirmation: !data.session };
}

export async function signOut(): Promise<void> {
  const { error } = await getSupabase().auth.signOut();
  if (error) throw toAuthError(error);
}

export async function requestPasswordReset(email: string): Promise<void> {
  const { error } = await getSupabase().auth.resetPasswordForEmail(email, {
    redirectTo: `${window.location.origin}/auth/reset-password`,
  });
  if (error) throw toAuthError(error);
}

export async function updatePassword(password: string): Promise<void> {
  const { error } = await getSupabase().auth.updateUser({ password });
  if (error) throw toAuthError(error);
}

export async function fetchProfile(userId: string): Promise<ProfileRow | null> {
  const { data, error } = await getSupabase()
    .from('profiles')
    .select('id, display_name, role, created_at, updated_at')
    .eq('id', userId)
    .maybeSingle();

  if (error) {
    throw new AppError('profile_load_failed', "We couldn't load your profile. Please refresh and try again.");
  }
  return (data as ProfileRow | null) ?? null;
}

export async function updateProfileName(userId: string, displayName: string): Promise<ProfileRow> {
  const name = validateProfileName(displayName);
  if (name.error) throw new AppError('invalid_name', name.error);

  const { data, error } = await getSupabase()
    .from('profiles')
    .update({ display_name: name.value })
    .eq('id', userId)
    .select('id, display_name, role, created_at, updated_at')
    .single();

  if (error || !data) {
    throw new AppError('profile_update_failed', "We couldn't update your profile. Please try again.");
  }
  return data as ProfileRow;
}
