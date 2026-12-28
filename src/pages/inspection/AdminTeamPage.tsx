import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Shield, ShieldCheck, Users, Eye, Wrench } from 'lucide-react';
import { Alert } from '@/components/common/Alert';
import { Avatar } from '@/components/common/Avatar';
import { Button } from '@/components/common/Button';
import { Card } from '@/components/common/Card';
import { EmptyState } from '@/components/common/EmptyState';
import { Spinner } from '@/components/common/Spinner';
import { useToast } from '@/components/common/toast-context';
import { useAuth } from '@/hooks/useAuth';
import { getErrorMessage } from '@/lib/errors';
import { cn, formatDate } from '@/lib/utils';
import { adminListUsers, adminSetUserRole } from '@/services/inspection.service';
import type { TeamUser, UserRole } from '@/types/inspection';

const ROLE_OPTIONS: Array<{
  value: Exclude<UserRole, 'guest'>;
  label: string;
  description: string;
  icon: typeof Shield;
}> = [
  {
    value: 'admin',
    label: 'Admin',
    description: 'Full access: inspect vehicles, manage checkpoints, users, archives and reports.',
    icon: ShieldCheck,
  },
  {
    value: 'inspector',
    label: 'Inspector',
    description: 'Create vehicles and edit checkpoints, remarks and measurements. Export reports.',
    icon: Wrench,
  },
  {
    value: 'viewer',
    label: 'Viewer',
    description: 'Read-only access to dashboards, inspection sheets, activity and reports.',
    icon: Eye,
  },
];

const ROLE_BADGE: Record<UserRole, string> = {
  admin: 'border-violet-200 bg-violet-50 text-violet-800',
  inspector: 'border-teal-200 bg-teal-50 text-teal-800',
  viewer: 'border-slate-200 bg-slate-100 text-slate-700',
  guest: 'border-slate-200 bg-slate-50 text-slate-500',
};

function RoleIcon({ role }: { role: UserRole }) {
  if (role === 'admin') return <ShieldCheck className="h-4 w-4" aria-hidden="true" />;
  if (role === 'inspector') return <Wrench className="h-4 w-4" aria-hidden="true" />;
  if (role === 'viewer') return <Eye className="h-4 w-4" aria-hidden="true" />;
  return <Shield className="h-4 w-4" aria-hidden="true" />;
}

export function AdminTeamPage() {
  const { isAdmin, role, user, profile } = useAuth();
  const { success: toastSuccess, error: toastError } = useToast();

  const [users, setUsers] = useState<TeamUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async (options: { silent?: boolean } = {}) => {
    if (options.silent) setRefreshing(true);
    else setLoading(true);
    try {
      const data = await adminListUsers();
      setUsers(data);
      setError(null);
    } catch (caught) {
      if (!options.silent) {
        setError(getErrorMessage(caught, "We couldn't load the team list. Please try again."));
      } else {
        toastError(getErrorMessage(caught, "We couldn't refresh the team list."));
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [toastError]);

  useEffect(() => {
    if (!isAdmin) return undefined;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
    };
  }, [isAdmin, load]);

  const handleRoleChange = async (target: TeamUser, nextRole: Exclude<UserRole, 'guest'>) => {
    if (busyId || target.role === nextRole) return;
    setBusyId(target.id);
    try {
      const updated = await adminSetUserRole(target.id, nextRole);
      setUsers((current) =>
        current.map((entry) => (entry.id === updated.id ? updated : entry)),
      );
      toastSuccess(
        `${target.display_name} is now ${ROLE_OPTIONS.find((option) => option.value === nextRole)?.label.toLowerCase() ?? nextRole}.`,
      );
    } catch (caught) {
      toastError(
        getErrorMessage(caught, "We couldn't update that user's role. Please try again."),
      );
      await load({ silent: true });
    } finally {
      setBusyId(null);
    }
  };

  if (!isAdmin) {
    return (
      <EmptyState
        icon={Users}
        title="Administrator access required"
        description={`Your role (${role}) cannot manage team roles. Ask an administrator for access.`}
      />
    );
  }

  const currentRole = profile?.role ?? role;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
            Administration
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
            Team & roles
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-500">
            Every person signs in with their own account so updates, history and reports are
            attributed correctly. New sign-ups start as Inspectors; administrators can promote or
            restrict access below.
          </p>
        </div>
        <Button
          variant="secondary"
          leftIcon={<RefreshCw className={cn('h-4 w-4', refreshing && 'animate-spin')} />}
          onClick={() => void load({ silent: true })}
          disabled={loading || refreshing}
        >
          Refresh
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {ROLE_OPTIONS.map((option) => {
          const Icon = option.icon;
          return (
            <Card key={option.value} className="p-4">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <h2 className="text-sm font-semibold text-slate-900">{option.label}</h2>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-500">{option.description}</p>
            </Card>
          );
        })}
      </div>

      {error ? (
        <Alert tone="error" title="Team list unavailable">
          {error}
        </Alert>
      ) : null}

      {loading ? (
        <Card className="flex items-center justify-center gap-3 p-10 text-sm text-slate-500">
          <Spinner label="Loading team" />
          Loading team members…
        </Card>
      ) : users.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No application users yet"
          description="Share the sign-up link with your inspection team. Each person creates their own email/password account."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="border-b border-slate-100 px-4 py-3 sm:px-5">
            <p className="text-sm font-medium text-slate-700">
              {users.length} application user{users.length === 1 ? '' : 's'}
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              Legacy anonymous participant accounts are not shown and have no inspection access.
            </p>
          </div>
          <ul className="divide-y divide-slate-100">
            {users.map((member) => {
              const isSelf = member.id === user?.id;
              const busy = busyId === member.id;
              return (
                <li
                  key={member.id}
                  className="flex flex-col gap-3 px-4 py-4 sm:px-5 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar name={member.display_name} size="md" />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-sm font-semibold text-slate-900">
                          {member.display_name}
                        </p>
                        {isSelf ? (
                          <span className="rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-800">
                            You
                          </span>
                        ) : null}
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold capitalize',
                            ROLE_BADGE[member.role],
                          )}
                        >
                          <RoleIcon role={member.role} />
                          {member.role}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Joined {formatDate(member.created_at)}
                        {isSelf && currentRole === 'admin'
                          ? ' · You cannot demote the last administrator'
                          : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2 pl-12 lg:pl-0">
                    <label
                      htmlFor={`role-${member.id}`}
                      className="text-xs font-medium text-slate-500"
                    >
                      Role
                    </label>
                    <select
                      id={`role-${member.id}`}
                      value={member.role}
                      disabled={busy}
                      onChange={(event) =>
                        void handleRoleChange(
                          member,
                          event.target.value as Exclude<UserRole, 'guest'>,
                        )
                      }
                      className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-medium text-slate-800 shadow-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 disabled:opacity-60"
                    >
                      {ROLE_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                    {busy ? <Spinner className="h-4 w-4" label="Updating role" /> : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}
