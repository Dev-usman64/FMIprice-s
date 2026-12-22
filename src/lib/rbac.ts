import type { AppRoute, PermissionKey, RoleDefinition, StaffRole, UserRole } from '../types/hr';

export interface PermissionMeta {
  key: PermissionKey;
  label: string;
  group: 'Employees' | 'Attendance' | 'Payroll & Finance' | 'Performance' | 'Administration';
  description: string;
}

export const PERMISSION_CATALOG: PermissionMeta[] = [
  {
    key: 'employees.read',
    label: 'View Employees',
    group: 'Employees',
    description: 'Read employee profiles, shifts, and directory.',
  },
  {
    key: 'employees.write',
    label: 'Manage Employees',
    group: 'Employees',
    description: 'Create/edit employees, shifts, documents, and exit workflow.',
  },
  {
    key: 'attendance.read_all',
    label: 'View All Attendance',
    group: 'Attendance',
    description: 'Read attendance logs, breaks, and leaves across the office.',
  },
  {
    key: 'attendance.read_team',
    label: 'View Team Attendance',
    group: 'Attendance',
    description: 'Read attendance logs scoped only to the assigned teamId.',
  },
  {
    key: 'attendance.write',
    label: 'Manage Attendance & OT',
    group: 'Attendance',
    description: 'Record check-ins, approve overtime, manage holidays and leaves.',
  },
  {
    key: 'payroll.read',
    label: 'View Payroll',
    group: 'Payroll & Finance',
    description: 'View payroll runs, payslips, and financial summaries.',
  },
  {
    key: 'payroll.run',
    label: 'Run Payroll & Payouts',
    group: 'Payroll & Finance',
    description: 'Generate drafts, finalize runs, record payouts, manage ledger.',
  },
  {
    key: 'payroll.lock',
    label: 'Lock Payroll Periods',
    group: 'Payroll & Finance',
    description: 'Permanently lock paid payroll periods (paid_locked).',
  },
  {
    key: 'loans.manage',
    label: 'Manage Loans & Advances',
    group: 'Payroll & Finance',
    description: 'Create, approve, pause, and record repayments on employee loans.',
  },
  {
    key: 'performance.read_team',
    label: 'View Team Performance',
    group: 'Performance',
    description: 'View punctuality, overtime, and team attendance metrics.',
  },
  {
    key: 'performance.write',
    label: 'Manage Team Performance',
    group: 'Performance',
    description: 'Add performance remarks and attendance review notes.',
  },
  {
    key: 'roles.manage',
    label: 'Manage Roles & Permissions',
    group: 'Administration',
    description: 'Create, edit, and delete custom dynamic RBAC roles.',
  },
  {
    key: 'users.approve',
    label: 'Approve & Manage Users',
    group: 'Administration',
    description: 'Approve pending sign-ups, assign roles/teams, or suspend accounts.',
  },
];

export const ALL_PERMISSION_KEYS: PermissionKey[] = PERMISSION_CATALOG.map((p) => p.key);

export const DEFAULT_SYSTEM_ROLES: Omit<RoleDefinition, 'createdAt' | 'updatedAt'>[] = [
  {
    id: 'super_admin',
    name: 'Owner (Super Admin)',
    description: 'Full unrestricted workspace, payroll lock, role builder, and user approval access.',
    permissions: [...ALL_PERMISSION_KEYS],
    isSystem: true,
  },
  {
    id: 'hr',
    name: 'HR Manager',
    description: 'Manages employees, attendance, shifts, holidays, leaves, and team performance.',
    permissions: [
      'employees.read',
      'employees.write',
      'attendance.read_all',
      'attendance.write',
      'performance.read_team',
      'performance.write',
    ],
    isSystem: true,
  },
  {
    id: 'accountant',
    name: 'Accountant / Finance',
    description: 'Runs payroll, manages loans, cash ledger, FnF settlements, and payouts.',
    permissions: ['employees.read', 'payroll.read', 'payroll.run', 'loans.manage'],
    isSystem: true,
  },
  {
    id: 'management',
    name: 'Management (Read-Only)',
    description: 'Executive read-only visibility across staff, attendance, payroll, and performance.',
    permissions: ['employees.read', 'attendance.read_all', 'payroll.read', 'performance.read_team'],
    isSystem: true,
  },
  {
    id: 'team_lead',
    name: 'Team Lead',
    description: 'View attendance and manage performance scoped strictly to their assigned teamId.',
    permissions: ['attendance.read_team', 'performance.read_team', 'performance.write'],
    isSystem: true,
  },
  {
    id: 'employee',
    name: 'Employee',
    description: 'Standard self-service role restricted to the personal /me check-in portal.',
    permissions: [],
    isSystem: true,
  },
];

/**
 * Normalizes legacy 'admin' role to 'super_admin'.
 */
export function normalizeStaffRole(role?: string | null): StaffRole {
  if (role === 'hr') return 'hr';
  if (role === 'accountant') return 'accountant';
  return 'super_admin';
}

export function roleLabel(role?: UserRole | string | null, customRoles?: RoleDefinition[]): string {
  if (customRoles && role) {
    const matched = customRoles.find((r) => r.id === role);
    if (matched) return matched.name;
  }
  switch (role) {
    case 'super_admin':
    case 'admin':
      return 'Owner (Super Admin)';
    case 'hr':
      return 'HR Manager';
    case 'accountant':
      return 'Accountant';
    case 'management':
      return 'Management';
    case 'team_lead':
      return 'Team Lead';
    case 'employee':
      return 'Employee';
    default:
      return role || 'Unknown';
  }
}

export interface RolePermissions {
  canManageRoles: boolean;
  canApproveUsers: boolean;
  canManagePolicies: boolean;
  canReadEmployees: boolean;
  canManageEmployees: boolean;
  canManageDocuments: boolean;
  canReadAllAttendance: boolean;
  canReadTeamAttendance: boolean;
  canManageAttendance: boolean;
  canApproveOvertime: boolean;
  canManageHolidays: boolean;
  canManageLeaves: boolean;
  canManageLoans: boolean;
  canReadPayroll: boolean;
  canManagePayroll: boolean;
  canLockPayroll: boolean;
  canRecordPayouts: boolean;
  canManageFnf: boolean;
  canManageLedger: boolean;
  canReadTeamPerformance: boolean;
  canWritePerformance: boolean;
  canDeleteDrafts: boolean;
  canViewAuditLogs: boolean;
  canViewFinancialExports: boolean;
  isTeamScoped: boolean;
  rawPermissions: PermissionKey[];
}

export function deriveRolePermissions(
  permissionKeys: readonly string[],
  isSuperAdmin = false,
): RolePermissions {
  const has = (k: PermissionKey) => isSuperAdmin || permissionKeys.includes(k);
  const canReadAllAttendance = has('attendance.read_all') || has('attendance.write');
  const canReadTeamAttendance = has('attendance.read_team');
  const rawSet = new Set<PermissionKey>(
    (isSuperAdmin ? ALL_PERMISSION_KEYS : permissionKeys).filter((k): k is PermissionKey =>
      ALL_PERMISSION_KEYS.includes(k as PermissionKey),
    ),
  );

  return {
    canManageRoles: has('roles.manage'),
    canApproveUsers: has('users.approve') || has('roles.manage'),
    canManagePolicies: isSuperAdmin || has('roles.manage'),
    canReadEmployees: has('employees.read') || has('employees.write') || canReadTeamAttendance,
    canManageEmployees: has('employees.write'),
    canManageDocuments: has('employees.write'),
    canReadAllAttendance,
    canReadTeamAttendance,
    canManageAttendance: has('attendance.write'),
    canApproveOvertime: has('attendance.write'),
    canManageHolidays: has('attendance.write'),
    canManageLeaves: has('attendance.write'),
    canManageLoans: has('loans.manage'),
    canReadPayroll: has('payroll.read') || has('payroll.run') || has('payroll.lock'),
    canManagePayroll: has('payroll.run'),
    canLockPayroll: has('payroll.lock'),
    canRecordPayouts: has('payroll.run'),
    canManageFnf: has('payroll.run'),
    canManageLedger: has('payroll.run'),
    canReadTeamPerformance: has('performance.read_team') || has('performance.write'),
    canWritePerformance: has('performance.write'),
    canDeleteDrafts: isSuperAdmin,
    canViewAuditLogs: isSuperAdmin || has('roles.manage'),
    canViewFinancialExports: has('payroll.read') || has('payroll.run') || has('loans.manage'),
    isTeamScoped: !isSuperAdmin && canReadTeamAttendance && !canReadAllAttendance,
    rawPermissions: Array.from(rawSet),
  };
}

export function getRolePermissions(rawRole?: StaffRole | 'admin' | null): RolePermissions {
  const role = normalizeStaffRole(rawRole);
  if (role === 'super_admin') {
    return deriveRolePermissions(ALL_PERMISSION_KEYS, true);
  }
  if (role === 'hr') {
    return deriveRolePermissions([
      'employees.read',
      'employees.write',
      'attendance.read_all',
      'attendance.write',
      'performance.read_team',
      'performance.write',
    ]);
  }
  // accountant
  return deriveRolePermissions(['employees.read', 'payroll.read', 'payroll.run', 'loans.manage']);
}

export function hasAnyDashboardPermission(p: RolePermissions): boolean {
  return (
    p.canReadEmployees ||
    p.canManageEmployees ||
    p.canReadAllAttendance ||
    p.canReadTeamAttendance ||
    p.canManageAttendance ||
    p.canReadPayroll ||
    p.canManagePayroll ||
    p.canManageLoans ||
    p.canReadTeamPerformance ||
    p.canManageRoles ||
    p.canApproveUsers
  );
}

export function canAccessRouteWithPermissions(p: RolePermissions, route: AppRoute): boolean {
  switch (route) {
    case 'dashboard':
      return hasAnyDashboardPermission(p);
    case 'employees':
    case 'employee-detail':
      return p.canReadEmployees || p.canManageEmployees;
    case 'attendance':
      return p.canReadAllAttendance || p.canReadTeamAttendance || p.canManageAttendance;
    case 'holidays':
    case 'leaves':
      return p.canReadAllAttendance || p.canManageAttendance || p.canManageHolidays || p.canManageLeaves;
    case 'exports':
      return p.canViewFinancialExports || p.canManageEmployees || p.canReadAllAttendance;
    case 'loans':
      return p.canManageLoans;
    case 'payroll':
      return p.canReadPayroll || p.canManagePayroll;
    case 'accounts':
      return p.canManageLedger;
    case 'audit':
      return p.canViewAuditLogs;
    case 'settings':
      return p.canManagePolicies || p.canManageRoles || p.canApproveUsers;
    default:
      return false;
  }
}

export function canAccessRoute(role: StaffRole | 'admin', route: AppRoute): boolean {
  return canAccessRouteWithPermissions(getRolePermissions(role), route);
}

export function assertPermission(allowed: boolean, message: string): void {
  if (!allowed) {
    throw new Error(`403 Forbidden: ${message}`);
  }
}

