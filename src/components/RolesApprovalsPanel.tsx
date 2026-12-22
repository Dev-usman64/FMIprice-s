import { useMemo, useState } from 'react';
import { Check, Pencil, Plus, Shield, Trash2, Users } from 'lucide-react';
import type {
  AppUser,
  AppUserStatus,
  PermissionKey,
  RoleDefinition,
} from '../types/hr';
import {
  DEFAULT_SYSTEM_ROLES,
  PERMISSION_CATALOG,
  type PermissionMeta,
} from '../lib/rbac';
import { roleDefinitionSchema, userApprovalSchema } from '../lib/schemas';
import {
  approveOrUpdateAppUser,
  deleteRole,
  saveRole,
  seedDefaultRoles,
} from '../lib/hrService';
import { sanitizeErrorMessage } from '../lib/security';
import { btnPrimaryCls, btnSecondaryCls, Field, inputCls } from './UI';

const PERMISSION_GROUPS: PermissionMeta['group'][] = [
  'Employees',
  'Attendance',
  'Payroll & Finance',
  'Performance',
  'Administration',
];

export function RolesApprovalsPanel({
  roles,
  appUsers,
  canManageRoles,
  canApproveUsers,
  isSuperAdmin,
  currentUid,
  onRefresh,
  onNotify,
}: {
  roles: RoleDefinition[];
  appUsers: AppUser[];
  canManageRoles: boolean;
  canApproveUsers: boolean;
  isSuperAdmin: boolean;
  currentUid: string;
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error', text: string) => void;
}) {
  const [subTab, setSubTab] = useState<'users' | 'roles'>(
    canApproveUsers ? 'users' : 'roles',
  );
  const [busyId, setBusyId] = useState('');
  const [userEdits, setUserEdits] = useState<
    Record<string, { roleId: string; teamId: string; departmentId: string }>
  >({});

  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [roleForm, setRoleForm] = useState<{
    id: string;
    name: string;
    description: string;
    permissions: PermissionKey[];
  }>({
    id: '',
    name: '',
    description: '',
    permissions: ['employees.read'],
  });

  const effectiveRoles = useMemo(() => {
    if (roles.length > 0) return roles;
    return DEFAULT_SYSTEM_ROLES.map((r) => ({ ...r }));
  }, [roles]);

  const assignableRoles = useMemo(
    () =>
      isSuperAdmin
        ? effectiveRoles
        : effectiveRoles.filter((r) => r.id !== 'super_admin'),
    [effectiveRoles, isSuperAdmin],
  );

  const pendingCount = appUsers.filter((u) => u.status === 'pending_approval').length;

  const getUserDraft = (u: AppUser) =>
    userEdits[u.uid] || {
      roleId: u.roleId || 'employee',
      teamId: u.teamId || '',
      departmentId: u.departmentId || '',
    };

  const setUserDraft = (
    uid: string,
    u: AppUser,
    patch: Partial<{ roleId: string; teamId: string; departmentId: string }>,
  ) => {
    setUserEdits((prev) => ({
      ...prev,
      [uid]: {
        ...(prev[uid] || {
          roleId: u.roleId || 'employee',
          teamId: u.teamId || '',
          departmentId: u.departmentId || '',
        }),
        ...patch,
      },
    }));
  };

  const handleUpdateUser = async (u: AppUser, nextStatus: AppUserStatus) => {
    const draft = getUserDraft(u);
    const parsed = userApprovalSchema.safeParse({
      uid: u.uid,
      roleId: draft.roleId,
      status: nextStatus,
      teamId: draft.teamId,
      departmentId: draft.departmentId,
    });
    if (!parsed.success) {
      onNotify('error', parsed.error.issues[0]?.message || 'Check user approval values.');
      return;
    }
    setBusyId(`user_${u.uid}`);
    try {
      await approveOrUpdateAppUser({
        uid: u.uid,
        roleId: parsed.data.roleId,
        status: parsed.data.status,
        teamId: parsed.data.teamId,
        departmentId: parsed.data.departmentId,
        emailForAudit: u.email,
      });
      await onRefresh();
      onNotify(
        'success',
        `Updated ${u.fullName} (${parsed.data.status} · ${parsed.data.roleId}).`,
      );
    } catch (err) {
      onNotify('error', sanitizeErrorMessage(err, 'Could not update user access.'));
    } finally {
      setBusyId('');
    }
  };

  const handleSeedRoles = async () => {
    setBusyId('seed_roles');
    try {
      await seedDefaultRoles();
      await onRefresh();
      onNotify('success', 'Default RBAC system roles initialized in Firestore.');
    } catch (err) {
      onNotify('error', sanitizeErrorMessage(err, 'Unable to initialize default roles.'));
    } finally {
      setBusyId('');
    }
  };

  const togglePermission = (key: PermissionKey) => {
    setRoleForm((prev) => ({
      ...prev,
      permissions: prev.permissions.includes(key)
        ? prev.permissions.filter((k) => k !== key)
        : [...prev.permissions, key],
    }));
  };

  const startEditRole = (r: RoleDefinition) => {
    setEditingRoleId(r.id);
    setRoleForm({
      id: r.id,
      name: r.name,
      description: r.description || '',
      permissions: [...(r.permissions || [])],
    });
  };

  const resetRoleForm = () => {
    setEditingRoleId(null);
    setRoleForm({
      id: '',
      name: '',
      description: '',
      permissions: ['employees.read'],
    });
  };

  const handleSaveRole = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = roleDefinitionSchema.safeParse(roleForm);
    if (!parsed.success) {
      onNotify('error', parsed.error.issues[0]?.message || 'Check role fields.');
      return;
    }
    setBusyId('save_role');
    try {
      await saveRole(parsed.data);
      await onRefresh();
      resetRoleForm();
      onNotify('success', `Saved role "${parsed.data.name}".`);
    } catch (err) {
      onNotify('error', sanitizeErrorMessage(err, 'Could not save role definition.'));
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="mt-6 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            User Approvals &amp; Dynamic RBAC
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Approve new Email/Password registrations, assign roles &amp; teams, and manage granular
            permissions stored in Firestore (<span className="font-mono">roles</span> /{' '}
            <span className="font-mono">users</span>).
          </p>
        </div>

        <div className="inline-flex p-1 rounded-lg bg-slate-100 border border-slate-200/80 self-start">
          {canApproveUsers && (
            <button
              type="button"
              onClick={() => setSubTab('users')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                subTab === 'users'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Users {pendingCount > 0 ? `(${pendingCount} pending)` : ''}
            </button>
          )}
          {canManageRoles && (
            <button
              type="button"
              onClick={() => setSubTab('roles')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                subTab === 'roles'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Shield className="w-3.5 h-3.5" />
              Roles ({effectiveRoles.length})
            </button>
          )}
        </div>
      </div>

      {subTab === 'users' && canApproveUsers && (
        <div className="space-y-4">
          {appUsers.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">
              No self-registered accounts yet. Users who sign up with Email, Username &amp; Phone
              appear here in <span className="font-mono">pending_approval</span> status.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-slate-500">
                    <th className="py-2 pr-3 font-medium">User</th>
                    <th className="py-2 px-3 font-medium">Status</th>
                    <th className="py-2 px-3 font-medium">Role</th>
                    <th className="py-2 px-3 font-medium">Team ID</th>
                    <th className="py-2 px-3 font-medium">Dept ID</th>
                    <th className="py-2 pl-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {appUsers.map((u) => {
                    const draft = getUserDraft(u);
                    const isSelf = u.uid === currentUid;
                    const rowBusy = busyId === `user_${u.uid}`;
                    return (
                      <tr key={u.uid}>
                        <td className="py-3 pr-3">
                          <div className="font-medium text-slate-900">{u.fullName}</div>
                          <div className="text-[11px] text-slate-500">{u.email}</div>
                          <div className="text-[10px] font-mono text-slate-400">
                            @{u.username} · {u.phone}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`text-[11px] font-medium font-mono ${
                              u.status === 'active'
                                ? 'text-[#0C5E46]'
                                : u.status === 'pending_approval'
                                ? 'text-amber-700'
                                : 'text-red-600'
                            }`}
                          >
                            {u.status}
                          </span>
                        </td>
                        <td className="py-3 px-3">
                          <select
                            value={draft.roleId}
                            disabled={isSelf || rowBusy}
                            onChange={(e) => setUserDraft(u.uid, u, { roleId: e.target.value })}
                            className="h-8 px-2 text-xs bg-white border border-slate-200 rounded-md"
                          >
                            {assignableRoles.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-3 px-3">
                          <input
                            value={draft.teamId}
                            disabled={rowBusy}
                            onChange={(e) => setUserDraft(u.uid, u, { teamId: e.target.value })}
                            placeholder="e.g. sales_a"
                            className="h-8 w-24 px-2 text-xs font-mono bg-white border border-slate-200 rounded-md"
                          />
                        </td>
                        <td className="py-3 px-3">
                          <input
                            value={draft.departmentId}
                            disabled={rowBusy}
                            onChange={(e) =>
                              setUserDraft(u.uid, u, { departmentId: e.target.value })
                            }
                            placeholder="e.g. ops"
                            className="h-8 w-24 px-2 text-xs font-mono bg-white border border-slate-200 rounded-md"
                          />
                        </td>
                        <td className="py-3 pl-3 text-right whitespace-nowrap space-x-1.5">
                          {u.status !== 'active' && (
                            <button
                              type="button"
                              disabled={rowBusy || isSelf}
                              onClick={() => handleUpdateUser(u, 'active')}
                              className="inline-flex items-center gap-1 h-8 px-2.5 text-[11px] font-medium bg-[#0C5E46] text-white rounded-md hover:bg-[#0A4B38] disabled:opacity-50 cursor-pointer"
                            >
                              <Check className="w-3 h-3" />
                              Approve
                            </button>
                          )}
                          {u.status === 'active' && (
                            <button
                              type="button"
                              disabled={rowBusy}
                              onClick={() => handleUpdateUser(u, 'active')}
                              className="inline-flex items-center gap-1 h-8 px-2.5 text-[11px] font-medium bg-white border border-slate-200 text-slate-700 rounded-md hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                            >
                              Save
                            </button>
                          )}
                          {u.status !== 'suspended' && !isSelf && (
                            <button
                              type="button"
                              disabled={rowBusy}
                              onClick={() => handleUpdateUser(u, 'suspended')}
                              className="inline-flex items-center gap-1 h-8 px-2.5 text-[11px] font-medium bg-white border border-red-200 text-red-700 rounded-md hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                            >
                              Suspend
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {subTab === 'roles' && canManageRoles && (
        <div className="space-y-6">
          {roles.length < DEFAULT_SYSTEM_ROLES.length && (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-3.5 rounded-lg bg-[#EFF8F4] border border-[#0C5E46]/20 text-xs text-[#0A4B38]">
              <span>
                Initialize default system roles (Super Admin, HR, Accountant, Management, Team
                Lead, Employee) in Firestore so permissions are managed dynamically.
              </span>
              <button
                type="button"
                onClick={handleSeedRoles}
                disabled={busyId === 'seed_roles'}
                className={btnPrimaryCls}
              >
                {busyId === 'seed_roles' ? 'Initializing...' : 'Seed Default Roles'}
              </button>
            </div>
          )}

          {/* Create / Edit Role Form */}
          <form
            onSubmit={handleSaveRole}
            className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-semibold text-slate-900">
                {editingRoleId ? `Edit Role: ${editingRoleId}` : 'Create Custom Role'}
              </div>
              {editingRoleId && (
                <button
                  type="button"
                  onClick={resetRoleForm}
                  className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Cancel edit
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label="Role ID">
                <input
                  value={roleForm.id}
                  disabled={Boolean(editingRoleId)}
                  onChange={(e) =>
                    setRoleForm({ ...roleForm, id: e.target.value.toLowerCase() })
                  }
                  placeholder="e.g. shift_supervisor"
                  className={`${inputCls} font-mono text-xs disabled:bg-slate-100`}
                  required
                />
              </Field>
              <Field label="Display Name">
                <input
                  value={roleForm.name}
                  onChange={(e) => setRoleForm({ ...roleForm, name: e.target.value })}
                  placeholder="Shift Supervisor"
                  className={inputCls}
                  required
                />
              </Field>
              <Field label="Description">
                <input
                  value={roleForm.description}
                  onChange={(e) => setRoleForm({ ...roleForm, description: e.target.value })}
                  placeholder="Monitors team attendance and remarks"
                  className={inputCls}
                />
              </Field>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pt-2">
              {PERMISSION_GROUPS.map((group) => {
                const items = PERMISSION_CATALOG.filter((p) => p.group === group);
                return (
                  <div
                    key={group}
                    className="bg-white border border-slate-200 rounded-lg p-3 space-y-2"
                  >
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      {group}
                    </div>
                    {items.map((perm) => (
                      <label
                        key={perm.key}
                        className="flex items-start gap-2 text-xs cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={roleForm.permissions.includes(perm.key)}
                          onChange={() => togglePermission(perm.key)}
                          className="mt-0.5 rounded border-slate-300 text-[#0C5E46] focus:ring-[#0F7657]"
                        />
                        <span>
                          <span className="font-medium text-slate-800">{perm.label}</span>
                          <span className="block text-[10px] font-mono text-slate-400">
                            {perm.key}
                          </span>
                        </span>
                      </label>
                    ))}
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busyId === 'save_role'}
                className={editingRoleId ? btnPrimaryCls : btnSecondaryCls}
              >
                <Plus className="w-4 h-4" />
                {busyId === 'save_role'
                  ? 'Saving...'
                  : editingRoleId
                  ? 'Save Role Changes'
                  : 'Save Custom Role'}
              </button>
            </div>
          </form>

          {/* Existing Roles Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-left text-slate-500">
                  <th className="py-2 pr-4 font-medium">Role</th>
                  <th className="py-2 px-4 font-medium">ID</th>
                  <th className="py-2 px-4 font-medium">Permissions</th>
                  <th className="py-2 pl-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {effectiveRoles.map((r) => (
                  <tr key={r.id}>
                    <td className="py-3 pr-4">
                      <div className="font-medium text-slate-900">
                        {r.name}{' '}
                        {r.isSystem && (
                          <span className="ml-1 text-[10px] font-mono text-slate-400">
                            [system]
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500">{r.description}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-500">{r.id}</td>
                    <td className="py-3 px-4 font-mono text-slate-700">
                      {r.permissions.length} keys
                    </td>
                    <td className="py-3 pl-4 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        onClick={() => startEditRole(r)}
                        className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                        aria-label={`Edit ${r.name}`}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {!r.isSystem && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await deleteRole(r.id, r.name);
                              await onRefresh();
                              onNotify('success', `Deleted custom role "${r.name}".`);
                            } catch (err) {
                              onNotify(
                                'error',
                                sanitizeErrorMessage(err, 'Could not delete role.'),
                              );
                            }
                          }}
                          className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                          aria-label={`Delete ${r.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
