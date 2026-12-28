import { createContext, useContext } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import type { ProfileRow, UserRole } from '@/types/database';

export interface SignUpOptions {
  email: string;
  password: string;
  displayName: string;
}

export interface AuthContextValue {
  /** Raw Supabase session (host or anonymous participant). */
  session: Session | null;
  user: User | null;
  /** Host profile row (only loaded for non-anonymous users). */
  profile: ProfileRow | null;
  /** True until the initial session has been resolved. */
  loading: boolean;
  isHost: boolean;
  isAnonymous: boolean;
  /** App role from the profile (admin / inspector / viewer; guest for legacy anonymous users). */
  role: UserRole;
  isAdmin: boolean;
  canEdit: boolean;
  isPasswordRecovery: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (input: SignUpOptions) => Promise<{ needsEmailConfirmation: boolean }>;
  signOut: () => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  updatePassword: (password: string) => Promise<void>;
  updateDisplayName: (name: string) => Promise<void>;
  refreshProfile: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside an AuthProvider');
  }
  return context;
}
