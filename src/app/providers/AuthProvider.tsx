import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { getSupabaseIfConfigured } from '@/lib/supabase';
import { AppError } from '@/lib/errors';
import {
  fetchProfile,
  isAnonymousUser,
  isHostUser,
  requestPasswordReset as requestResetService,
  signInWithEmail,
  signOut as signOutService,
  signUpHost,
  updatePassword as updatePasswordService,
  updateProfileName,
} from '@/services/auth.service';
import type { ProfileRow } from '@/types/database';
import { AuthContext, type AuthContextValue, type SignUpOptions } from './auth-context';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loadedProfile, setProfile] = useState<ProfileRow | null>(null);
  const [loading, setLoading] = useState(() => Boolean(getSupabaseIfConfigured()));
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);

  // Resolve the persisted session once, then stay in sync with Supabase Auth.
  useEffect(() => {
    const supabase = getSupabaseIfConfigured();
    if (!supabase) {
      return undefined;
    }

    let active = true;

    void supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setSession(null);
          setUser(null);
        } else {
          setSession(data.session ?? null);
          setUser(data.session?.user ?? null);
          if (isAnonymousUser(data.session?.user ?? null)) setProfile(null);
        }
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setLoading(false);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
      }
      if (event === 'SIGNED_OUT') {
        setSession(null);
        setUser(null);
        setProfile(null);
        setIsPasswordRecovery(false);
      } else {
        setSession(nextSession ?? null);
        setUser(nextSession?.user ?? null);
        if (isAnonymousUser(nextSession?.user ?? null)) {
          setProfile(null);
        }
      }
      setLoading(false);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const userId = user?.id ?? null;
  const anonymous = isAnonymousUser(user);
  const profile = anonymous ? null : loadedProfile;

  // Load the host profile whenever the signed-in host changes.
  useEffect(() => {
    if (!userId || anonymous) {
      return undefined;
    }
    let active = true;
    void fetchProfile(userId)
      .then((row) => {
        if (active) setProfile(row);
      })
      .catch(() => {
        if (active) setProfile(null);
      });
    return () => {
      active = false;
    };
  }, [userId, anonymous]);

  const refreshProfile = useCallback(async () => {
    if (!userId || anonymous) {
      setProfile(null);
      return;
    }
    try {
      const row = await fetchProfile(userId);
      setProfile(row);
    } catch {
      // Keep the previous profile; the UI falls back to the auth metadata.
    }
  }, [userId, anonymous]);

  const signIn = useCallback(async (email: string, password: string) => {
    const nextSession = await signInWithEmail(email, password);
    setSession(nextSession);
    setUser(nextSession.user);
    setLoading(false);
  }, []);

  const signUp = useCallback(async (input: SignUpOptions) => {
    const result = await signUpHost(input);
    if (result.session) {
      setSession(result.session);
      setUser(result.session.user);
      setLoading(false);
    }
    return { needsEmailConfirmation: result.needsEmailConfirmation };
  }, []);

  const signOut = useCallback(async () => {
    try {
      await signOutService();
    } finally {
      // Even if the network call failed, never leave the UI in a half-signed-in state.
      setSession(null);
      setUser(null);
      setProfile(null);
      setIsPasswordRecovery(false);
    }
  }, []);

  const requestPasswordReset = useCallback(async (email: string) => {
    await requestResetService(email);
  }, []);

  const updatePassword = useCallback(async (password: string) => {
    await updatePasswordService(password);
  }, []);

  const updateDisplayName = useCallback(
    async (name: string) => {
      if (!userId) {
        throw new AppError('not_authenticated', 'You need to sign in to update your profile.');
      }
      const updated = await updateProfileName(userId, name);
      setProfile(updated);
    },
    [userId],
  );

  const role = anonymous ? 'guest' : (profile?.role ?? 'inspector');
  const isAdmin = role === 'admin';
  const canEdit = role === 'admin' || role === 'inspector';

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user,
      profile,
      loading,
      isHost: isHostUser(user),
      isAnonymous: anonymous,
      role,
      isAdmin,
      canEdit,
      isPasswordRecovery,
      signIn,
      signUp,
      signOut,
      requestPasswordReset,
      updatePassword,
      updateDisplayName,
      refreshProfile,
    }),
    [
      session,
      user,
      profile,
      loading,
      anonymous,
      role,
      isAdmin,
      canEdit,
      isPasswordRecovery,
      signIn,
      signUp,
      signOut,
      requestPasswordReset,
      updatePassword,
      updateDisplayName,
      refreshProfile,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
