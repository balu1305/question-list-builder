import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Eye,
  LogOut,
  RefreshCw,
  Save,
  ShieldCheck,
  UserRound,
  Wrench,
} from 'lucide-react';
import { Alert } from '@/components/common/Alert';
import { Avatar } from '@/components/common/Avatar';
import { Button } from '@/components/common/Button';
import { Card } from '@/components/common/Card';
import { FormField } from '@/components/common/FormField';
import { Input } from '@/components/common/Input';
import { Spinner } from '@/components/common/Spinner';
import { useToast } from '@/components/common/toast-context';
import { useAuth } from '@/hooks/useAuth';
import { APP_NAME, LIMITS } from '@/lib/constants';
import { getErrorMessage } from '@/lib/errors';
import { cn } from '@/lib/utils';
import { validateProfileName } from '@/lib/validators';
import { adminListUsers, adminSetUserRole } from '@/services/inspection.service';
import type { TeamUser } from '@/types/inspection';

type AccessLevel = 'edit' | 'read';

export function SettingsPage() {
  const {
    role,
    isAdmin,
    canEdit,
    profile,
    updateDisplayName,
    signOut,
  } = useAuth();
  const navigate = useNavigate();
  const { success: toastSuccess, error: toastError } = useToast();

  const metadataName =
    typeof profile?.display_name === 'string' ? profile.display_name : '';
  const fallbackName = profile?.display_name || metadataName || '';

  // `null` means "untouched — mirror the loaded profile". Once the host types,
  // their input is kept until saved or the profile catches up.
  const [nameInput, setNameInput] = useState<string | null>(null);
  const name = nameInput ?? fallbackName;
  const nameDirty = nameInput !== null && nameInput !== fallbackName;
  const [nameError, setNameError] = useState<string | null>(null);
  const [nameFormError, setNameFormError] = useState<string | null>(null);
  const [savingName, setSavingName] = useState(false);

  const [signingOut, setSigningOut] = useState(false);

  const [team, setTeam] = useState<TeamUser[]>([]);
  const [teamLoading, setTeamLoading] = useState(false);
  const [teamError, setTeamError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadTeam = useCallback(async () => {
    if (!isAdmin) return;
    setTeamLoading(true);
    try {
      const users = await adminListUsers();
      setTeam(users);
      setTeamError(null);
    } catch (caught) {
      setTeamError(
        getErrorMessage(caught, "We couldn't load the team access list. Please try again."),
      );
    } finally {
      setTeamLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin) return undefined;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadTeam();
    });
    return () => {
      active = false;
    };
  }, [isAdmin, loadTeam]);

  const handleSaveName = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (savingName) return;
    setNameFormError(null);
    const validation = validateProfileName(name);
    if (validation.error) {
      setNameError(validation.error);
      return;
    }
    setNameError(null);
    setSavingName(true);
    try {
      await updateDisplayName(validation.value);
      setNameInput(null);
      toastSuccess('Display name updated.');
    } catch (caught) {
      const message = getErrorMessage(
        caught,
        "We couldn't update your display name. Please try again.",
      );
      setNameFormError(message);
      toastError(message);
    } finally {
      setSavingName(false);
    }
  };

  const handleAccessChange = async (member: TeamUser, access: AccessLevel) => {
    if (busyId || member.role === 'admin') return;
    const nextRole = access === 'edit' ? 'inspector' : 'viewer';
    if (member.role === nextRole) return;
    setBusyId(member.id);
    try {
      const updated = await adminSetUserRole(member.id, nextRole);
      setTeam((current) =>
        current.map((entry) => (entry.id === updated.id ? updated : entry)),
      );
      toastSuccess(
        `${member.display_name} now has ${access === 'edit' ? 'edit' : 'read'} access.`,
      );
    } catch (caught) {
      toastError(
        getErrorMessage(caught, "We couldn't update that user's access. Please try again."),
      );
      await loadTeam();
    } finally {
      setBusyId(null);
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
    } catch {
      // AuthProvider clears local auth state even when the request fails.
    } finally {
      setSigningOut(false);
      navigate('/', { replace: true });
    }
  };

  const previewName = name.trim() || fallbackName || 'Inspector';
  const currentAccess: AccessLevel = canEdit ? 'edit' : 'read';

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">Account</p>
        <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
          Settings
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600">
          Manage the name shown on inspection updates and control edit or read access for{' '}
          {APP_NAME}.
        </p>
      </div>

      {/* Profile — name only */}
      <Card className="p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
            <UserRound className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-base font-semibold tracking-tight text-slate-900">Profile</h2>
            <p className="mt-1 text-sm text-slate-500">
              Only your name is used. It is recorded as the last-updated-by user on checkpoints and
              in activity history.
            </p>
          </div>
        </div>

        <form onSubmit={(event) => void handleSaveName(event)} noValidate className="mt-5 space-y-5">
          {nameFormError ? <Alert tone="error">{nameFormError}</Alert> : null}

          <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3">
            <Avatar name={previewName} size="lg" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 break-words">{previewName}</p>
              <p className="text-xs text-slate-500">Profile preview</p>
            </div>
          </div>

          <FormField
            label="Display name"
            htmlFor="settings-display-name"
            error={nameError}
            hint={`Up to ${LIMITS.profileName} characters.`}
          >
            <Input
              id="settings-display-name"
              name="display-name"
              type="text"
              autoComplete="name"
              value={name}
              onChange={(event) => {
                setNameInput(event.target.value);
                if (nameError) setNameError(null);
              }}
              invalid={Boolean(nameError)}
              aria-describedby={nameError ? 'settings-display-name-error' : 'settings-display-name-hint'}
              disabled={savingName}
            />
          </FormField>

          <div className="flex justify-end">
            <Button
              type="submit"
              loading={savingName}
              loadingText="Saving…"
              leftIcon={<Save className="h-4 w-4" aria-hidden="true" />}
              disabled={!nameDirty || savingName}
            >
              Save display name
            </Button>
          </div>
        </form>
      </Card>

      {/* Edit & read access */}
      <Card className="p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-base font-semibold tracking-tight text-slate-900">Access</h2>
              <p className="mt-1 text-sm text-slate-500">
                Edit access lets a member update checkpoints, remarks and vehicles. Read access lets
                them view sheets, activity and reports without changing anything.
              </p>
            </div>
          </div>
          {isAdmin ? (
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<RefreshCw className={cn('h-4 w-4', teamLoading && 'animate-spin')} />}
              onClick={() => void loadTeam()}
              disabled={teamLoading}
            >
              Refresh
            </Button>
          ) : null}
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div
            className={cn(
              'rounded-xl border p-4',
              currentAccess === 'edit'
                ? 'border-teal-300 bg-teal-50/60'
                : 'border-slate-200 bg-slate-50/60',
            )}
          >
            <div className="flex items-center gap-2">
              <Wrench className="h-4 w-4 text-teal-700" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-slate-900">Edit access</h3>
              {currentAccess === 'edit' ? (
                <span className="ml-auto rounded-full border border-teal-200 bg-white px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-teal-800">
                  Current
                </span>
              ) : null}
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Create vehicles, mark checkpoints OK / Not OK / Minor / NA, and add remarks.
            </p>
          </div>
          <div
            className={cn(
              'rounded-xl border p-4',
              currentAccess === 'read'
                ? 'border-slate-400 bg-slate-100'
                : 'border-slate-200 bg-slate-50/60',
            )}
          >
            <div className="flex items-center gap-2">
              <Eye className="h-4 w-4 text-slate-600" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-slate-900">Read access</h3>
              {currentAccess === 'read' ? (
                <span className="ml-auto rounded-full border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-700">
                  Current
                </span>
              ) : null}
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              View inspection sheets, dashboard, activity history and export reports only.
            </p>
          </div>
        </div>

        {isAdmin ? (
          <div className="mt-5 border-t border-slate-100 pt-5">
            <h3 className="text-sm font-semibold text-slate-900">Team access</h3>
            <p className="mt-1 text-xs text-slate-500">
              Choose Edit access or Read access for each team member.
            </p>
            {teamError ? (
              <Alert tone="error" className="mt-3">
                {teamError}
              </Alert>
            ) : null}
            {teamLoading ? (
              <div className="mt-3 flex items-center gap-2 text-sm text-slate-500">
                <Spinner label="Loading team access" />
                Loading team…
              </div>
            ) : team.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">
                No team accounts yet. Role {role || 'admin'} is active for this session.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200">
                {team.map((member) => {
                  const busy = busyId === member.id;
                  const isAdminMember = member.role === 'admin';
                  return (
                    <li
                      key={member.id}
                      className="flex flex-col gap-3 px-3 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Avatar name={member.display_name} size="sm" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-900">
                            {member.display_name}
                          </p>
                          <p className="text-xs capitalize text-slate-500">
                            {isAdminMember ? 'Admin — full access' : member.role}
                          </p>
                        </div>
                      </div>
                      {isAdminMember ? (
                        <span className="shrink-0 rounded-full border border-violet-200 bg-violet-50 px-2.5 py-1 text-xs font-semibold text-violet-800">
                          Admin
                        </span>
                      ) : (
                        <div
                          role="group"
                          aria-label={`Access for ${member.display_name}`}
                          className="inline-flex shrink-0 rounded-lg border border-slate-200 bg-slate-50 p-1"
                        >
                          <button
                            type="button"
                            aria-pressed={member.role === 'inspector'}
                            disabled={busy}
                            onClick={() => void handleAccessChange(member, 'edit')}
                            className={cn(
                              'inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-60',
                              member.role === 'inspector'
                                ? 'bg-white text-teal-800 shadow-sm'
                                : 'text-slate-600 hover:text-slate-900',
                            )}
                          >
                            <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                            Edit access
                          </button>
                          <button
                            type="button"
                            aria-pressed={member.role === 'viewer'}
                            disabled={busy}
                            onClick={() => void handleAccessChange(member, 'read')}
                            className={cn(
                              'inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-60',
                              member.role === 'viewer'
                                ? 'bg-white text-slate-900 shadow-sm'
                                : 'text-slate-600 hover:text-slate-900',
                            )}
                          >
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            Read access
                          </button>
                          {busy ? <Spinner className="ml-1 h-3.5 w-3.5" label="Updating access" /> : null}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ) : (
          <p className="mt-4 text-xs text-slate-500">
            Your account currently has {currentAccess === 'edit' ? 'Edit access' : 'Read access'}.
            Ask an administrator to change your access level.
          </p>
        )}
      </Card>

      {/* Sign out */}
      <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="min-w-0">
          <h2 className="text-base font-semibold tracking-tight text-slate-900">Sign out</h2>
          <p className="mt-1 text-sm text-slate-500">
            Sign out of your account on this browser. Your inspection updates are already saved to
            the shared record.
          </p>
        </div>
        <Button
          variant="dangerOutline"
          loading={signingOut}
          loadingText="Signing out…"
          leftIcon={<LogOut className="h-4 w-4" aria-hidden="true" />}
          onClick={() => void handleSignOut()}
          className="shrink-0"
        >
          Sign out
        </Button>
      </Card>
    </div>
  );
}
