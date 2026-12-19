import type { AppRoute, StaffRole, UserRole } from '../types/hr';

/**
 * Normalizes legacy 'admin' role to 'super_admin'.
 */
export function normalizeStaffRole(role?: string | null): StaffRole {
  if (role === 'hr') return 'hr';
  if (role === 'accountant') return 'accountant';
  return 'super_admin';
}

export function roleLabel(role?: UserRole | string | null): string {
  switch (role) {
    case 'super_admin':
    case 'admin':
      return 'Owner (Super Admin)';
    case 'hr':
      return 'HR Manager';
    case 'accountant':
      return 'Accountant';
    case 'employee':
      return 'Employee';
    default:
      return 'Unknown';
  }
}

export interface RolePermissions {
  canManageRoles: boolean;
  canManagePolicies: boolean;
  canManageEmployees: boolean;
  canManageDocuments: boolean;
  canManageAttendance: boolean;
  canApproveOvertime: boolean;
  canManageHolidays: boolean;
  canManageLeaves: boolean;
  canManageLoans: boolean;
  canManagePayroll: boolean;
  canLockPayroll: boolean;
  canRecordPayouts: boolean;
  canManageFnf: boolean;
  canManageLedger: boolean;
  canDeleteDrafts: boolean;
  canViewAuditLogs: boolean;
  canViewFinancialExports: boolean;
}

export function getRolePermissions(rawRole?: StaffRole | 'admin' | null): RolePermissions {
  const role = normalizeStaffRole(rawRole);
  if (role === 'super_admin') {
    return {
      canManageRoles: true,
      canManagePolicies: true,
      canManageEmployees: true,
      canManageDocuments: true,
      canManageAttendance: true,
      canApproveOvertime: true,
      canManageHolidays: true,
      canManageLeaves: true,
      canManageLoans: true,
      canManagePayroll: true,
      canLockPayroll: true,
      canRecordPayouts: true,
      canManageFnf: true,
      canManageLedger: true,
      canDeleteDrafts: true,
      canViewAuditLogs: true,
      canViewFinancialExports: true,
    };
  }
  if (role === 'hr') {
    return {
      canManageRoles: false,
      canManagePolicies: false,
      canManageEmployees: true,
      canManageDocuments: true,
      canManageAttendance: true,
      canApproveOvertime: true,
      canManageHolidays: true,
      canManageLeaves: true,
      canManageLoans: false,
      canManagePayroll: false,
      canLockPayroll: false,
      canRecordPayouts: false,
      canManageFnf: false,
      canManageLedger: false,
      canDeleteDrafts: false,
      canViewAuditLogs: false,
      canViewFinancialExports: false,
    };
  }
  // accountant
  return {
    canManageRoles: false,
    canManagePolicies: false,
    canManageEmployees: false,
    canManageDocuments: false,
    canManageAttendance: false,
    canApproveOvertime: false,
    canManageHolidays: false,
    canManageLeaves: false,
    canManageLoans: true,
    canManagePayroll: true,
    canLockPayroll: false,
    canRecordPayouts: true,
    canManageFnf: true,
    canManageLedger: true,
    canDeleteDrafts: false,
    canViewAuditLogs: false,
    canViewFinancialExports: true,
  };
}

export function canAccessRoute(role: StaffRole | 'admin', route: AppRoute): boolean {
  const p = getRolePermissions(role);
  switch (route) {
    case 'dashboard':
    case 'employees':
    case 'employee-detail':
    case 'attendance':
    case 'leaves':
    case 'holidays':
    case 'exports':
      return true;
    case 'loans':
    case 'payroll':
    case 'accounts':
      return p.canManagePayroll || p.canManageLoans || p.canManageLedger;
    case 'audit':
      return p.canViewAuditLogs;
    case 'settings':
      return p.canManagePolicies || p.canManageRoles;
    default:
      return true;
  }
}

export function assertPermission(allowed: boolean, message: string): void {
  if (!allowed) {
    throw new Error(`403 Forbidden: ${message}`);
  }
}
