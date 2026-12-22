import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  deleteDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  deleteAuthUser,
  handleFirestoreError,
  OperationType,
  sendVerificationEmail,
  signInWithEmailPassword,
  signUpWithEmailPassword,
  updateAuthDisplayName,
} from './firebase';
import {
  ALLOWED_DOCUMENT_MIME_TYPES,
  createIdempotencyKey,
  emailInviteKey,
  GENERIC_INVALID_CREDENTIALS,
  identifierDocId,
  isSafeHttpUrl,
  looksLikePhone,
  makeSafeDocId,
  MAX_DOCUMENT_BYTES,
  normalizePhoneE164,
  normalizeUsername,
} from './security';
import {
  DEFAULT_SYSTEM_ROLES,
  deriveRolePermissions,
  getRolePermissions,
  hasAnyDashboardPermission,
  normalizeStaffRole,
  type RolePermissions,
} from './rbac';
import {
  buildShiftIsoPair,
  calculateFnfSettlement,
  calculateLeaveDayCount,
  computeAttendanceMetrics,
  computeEmployeePayrollDraft,
  computeExpectedEndHHMM,
  computeLoanRemainingBalance,
  derivePayoutSummary,
  detectMissingCheckout,
  getCurrentPktPeriod,
  getTodayPktDate,
  resolveShiftForDate,
} from './pkt';
import type {
  AlertDismissal,
  AppUser,
  AppUserStatus,
  AttendanceBreak,
  AttendanceCorrectionRequest,
  AttendanceLog,
  AttendanceSource,
  AuditLog,
  BreakPolicyMode,
  BreakType,
  CashLedgerEntry,
  CompanySettings,
  Employee,
  EmployeeDocument,
  EmployeeInvite,
  EmployeeSalaryHistory,
  EmployeeSelfProfile,
  EmployeeStats,
  EmployeeTask,
  EmploymentStatus,
  FnfSettlement,
  FnfStatus,
  HalfDaySlot,
  Holiday,
  LeaveBalance,
  LeaveRequest,
  LeaveType,
  LedgerCategory,
  Loan,
  LoanRepayment,
  LoanStatus,
  NotificationCategory,
  NotificationRead,
  NotificationTargetScope,
  OvertimeStatus,
  PaymentMethod,
  PayrollAdjustment,
  PayrollItem,
  PayrollLock,
  PayrollPayout,
  PayrollRun,
  PermissionKey,
  PortalFlags,
  PortalLeaveCategory,
  PortalLeaveRecord,
  RoleDefinition,
  ShiftAssignment,
  StaffRole,
  StatutoryCalcMode,
  StatutoryCode,
  StatutoryDeductionRule,
  TaskPriority,
  TaskStatus,
  UserProfile,
  WorkspaceNotification,
} from '../types/hr';
import type { ParsedAttendanceRow, ParsedEmployeeRow } from './csv';

export const DEFAULT_SETTINGS: CompanySettings = {
  companyName: 'PayLedger Studio',
  companyAddress: 'Office 402, Gulberg III, Lahore, Pakistan',
  timezone: 'Asia/Karachi',
  currency: 'PKR',
  overtimeFormula: 'calendar_day_div_shift_hours',
  overtimeMultiplier: 1.0,
  defaultMonthlyHours: 300,
  defaultDailyShiftHours: 10,
  graceMinutes: 15,
  overtimeGraceMinutes: 20,
  earlyLeaveGraceMinutes: 10,
  lateThresholdCount: 3,
  latePenaltyMode: 'flag_only',
  latePenaltyValue: 0,
  halfDayDeductionMode: 'half_of_daily',
  halfDayDeductionValue: 50,
  missingCheckoutHours: 16,
  breakPolicyMode: 'none',
  defaultBreakMinutes: 30,
  fixedBreakThresholdMinutes: 300,
  employeePayslipAccessEnabled: false,
  employeeLeaveRequestEnabled: false,
  standardStartTime: '09:00',
  workingDaysPerMonth: 30,
  updatedBy: 'system',
};

function currentActor() {
  const user = auth.currentUser;
  if (!user || !user.email) throw new Error('Please sign in with a verified account to continue.');
  return {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName || user.email.split('@')[0] || 'HR Admin',
  };
}

export async function writeAuditLog(
  action: string,
  entityType: string,
  entityId: string,
  summary: string,
  metadata?: Record<string, unknown>,
): Promise<void> {
  const actor = currentActor();
  const id = makeSafeDocId('aud');
  const path = 'audit_logs';
  try {
    await setDoc(doc(db, path, id), {
      action: action.slice(0, 80),
      entityType: entityType.slice(0, 40),
      entityId: entityId.slice(0, 128),
      summary: summary.slice(0, 300),
      actorUid: actor.uid,
      actorEmail: actor.email.slice(0, 160),
      metadataJson: metadata ? JSON.stringify(metadata).slice(0, 1950) : '{}',
      timestamp: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${path}/${id}`);
  }
}

export type ResolvedSession =
  | {
      kind: 'admin';
      role: StaffRole;
      roleId: string;
      permissions: RolePermissions;
      appUser?: AppUser;
    }
  | { kind: 'employee'; selfProfile: EmployeeSelfProfile; appUser?: AppUser }
  | { kind: 'pending'; appUser: AppUser; emailVerified: boolean }
  | { kind: 'suspended'; appUser: AppUser }
  | { kind: 'unlinked_employee'; appUser: AppUser; emailVerified: boolean }
  | null;

async function resolvePermissionsForRoleId(roleId: string): Promise<RolePermissions> {
  const isSuper = roleId === 'super_admin' || roleId === 'admin';
  if (isSuper) return getRolePermissions('super_admin');
  try {
    const roleSnap = await getDoc(doc(db, 'roles', roleId));
    if (roleSnap.exists()) {
      const data = roleSnap.data() as Partial<RoleDefinition>;
      return deriveRolePermissions(Array.isArray(data.permissions) ? data.permissions : [], false);
    }
  } catch {
    // Fall back to default built-in definition if roles doc isn't seeded yet
  }
  const fallback = DEFAULT_SYSTEM_ROLES.find((r) => r.id === roleId);
  if (fallback) {
    return deriveRolePermissions(fallback.permissions, false);
  }
  return deriveRolePermissions([], false);
}

export async function resolveUserSession(): Promise<ResolvedSession> {
  const user = auth.currentUser;
  if (!user || !user.email) return null;

  const email = user.email.trim().toLowerCase();

  // 1. Check new dynamic RBAC user record (handles pending_approval, suspended, and custom roles)
  let appUser: AppUser | undefined;
  try {
    const appUserSnap = await getDoc(doc(db, 'users', user.uid));
    if (appUserSnap.exists()) {
      appUser = { uid: user.uid, ...(appUserSnap.data() as Omit<AppUser, 'uid'>) };
      if (appUser.status === 'suspended') {
        return { kind: 'suspended', appUser };
      }
      if (appUser.status === 'pending_approval') {
        // Never allow pending accounts into admin/HR/employee workspaces unless bootstrap owner
        if (!(email === 'musmandev34@gmail.com' && user.emailVerified)) {
          return { kind: 'pending', appUser, emailVerified: user.emailVerified };
        }
      }
      if (appUser.status === 'active') {
        const dynamicPerms = await resolvePermissionsForRoleId(appUser.roleId);
        if (
          appUser.roleId === 'super_admin' ||
          appUser.roleId === 'admin' ||
          hasAnyDashboardPermission(dynamicPerms)
        ) {
          return {
            kind: 'admin',
            role: normalizeStaffRole(appUser.roleId),
            roleId: appUser.roleId,
            permissions: dynamicPerms,
            appUser,
          };
        }
      }
    }
  } catch {
    // Ignore permission/read issue and fall through to legacy admin/employee resolution
  }

  // Remaining legacy resolution requires verified email
  if (!user.emailVerified) {
    if (appUser) {
      return { kind: 'pending', appUser, emailVerified: false };
    }
    return null;
  }

  // 2. Check legacy Admin / HR / Accountant profile (preserves existing Google Sign-In admins)
  try {
    const profileRef = doc(db, 'profiles', user.uid);
    const snap = await getDoc(profileRef);
    if (snap.exists()) {
      const data = snap.data();
      const legacyRole = normalizeStaffRole(data.role);
      const perms = await resolvePermissionsForRoleId(legacyRole);
      return {
        kind: 'admin',
        role: legacyRole,
        roleId: legacyRole,
        permissions: perms,
        appUser,
      };
    }
    if (email === 'musmandev34@gmail.com') {
      await setDoc(profileRef, {
        uid: user.uid,
        email: user.email,
        displayName: user.displayName || 'Workspace Owner',
        role: 'super_admin',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return {
        kind: 'admin',
        role: 'super_admin',
        roleId: 'super_admin',
        permissions: getRolePermissions('super_admin'),
        appUser,
      };
    }
  } catch {
    // Non-admin users may not have access to admin profiles; fall through to employee check
  }

  // 3. Check existing Employee Self Profile (/me)
  try {
    const selfRef = doc(db, 'employee_self_profiles', user.uid);
    const selfSnap = await getDoc(selfRef);
    if (selfSnap.exists()) {
      const profile = selfSnap.data() as EmployeeSelfProfile;
      if (profile.status === 'active') {
        return { kind: 'employee', selfProfile: profile, appUser };
      }
      return null;
    }
  } catch {
    // Ignore and attempt invite bind
  }

  // 4. First-time Employee login: match verified email against Admin-provisioned invite
  try {
    const inviteKey = await emailInviteKey(email);
    const inviteSnap = await getDoc(doc(db, 'employee_invites', inviteKey));
    if (inviteSnap.exists()) {
      const invite = inviteSnap.data() as EmployeeInvite;
      if (invite.status === 'active') {
        const selfPayload = {
          uid: user.uid,
          inviteKey,
          employeeId: invite.employeeId,
          code: invite.code,
          email: user.email,
          fullName: invite.fullName,
          role: invite.role,
          photoUrl: invite.photoUrl || user.photoURL || '',
          currentShiftLabel: invite.currentShiftLabel,
          standardStartTime: invite.standardStartTime,
          dailyShiftHours: invite.dailyShiftHours,
          status: invite.status,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        await setDoc(doc(db, 'employee_self_profiles', user.uid), selfPayload);
        return {
          kind: 'employee',
          selfProfile: {
            ...selfPayload,
            createdAt: undefined,
            updatedAt: undefined,
          },
          appUser,
        };
      }
    }
  } catch (error) {
    console.warn('Employee invite resolution note:', error);
  }

  if (appUser && appUser.status === 'active') {
    return { kind: 'unlinked_employee', appUser, emailVerified: user.emailVerified };
  }

  return null;
}

export async function fetchWorkspaceSettings(): Promise<CompanySettings> {
  try {
    const ref = doc(db, 'settings', 'company');
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      return DEFAULT_SETTINGS;
    }
    return { ...DEFAULT_SETTINGS, ...(snap.data() as Partial<CompanySettings>) };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'settings/company');
  }
}

export async function saveWorkspaceSettings(
  data: Omit<CompanySettings, 'updatedAt' | 'updatedBy'>,
): Promise<void> {
  const actor = currentActor();
  const ref = doc(db, 'settings', 'company');
  const flagsRef = doc(db, 'portal_flags', 'global');
  try {
    const [snap, flagsSnap] = await Promise.all([getDoc(ref), getDoc(flagsRef)]);
    const batch = writeBatch(db);
    const payload = {
      companyName: data.companyName,
      companyAddress: data.companyAddress || '',
      timezone: data.timezone,
      currency: 'PKR' as const,
      overtimeFormula: data.overtimeFormula,
      overtimeMultiplier: Number(data.overtimeMultiplier),
      defaultMonthlyHours: Number(data.defaultMonthlyHours),
      defaultDailyShiftHours: Number(data.defaultDailyShiftHours),
      graceMinutes: Number(data.graceMinutes),
      overtimeGraceMinutes: Number(data.overtimeGraceMinutes ?? 20),
      earlyLeaveGraceMinutes: Number(data.earlyLeaveGraceMinutes ?? 10),
      lateThresholdCount: Number(data.lateThresholdCount ?? 3),
      latePenaltyMode: data.latePenaltyMode ?? 'flag_only',
      latePenaltyValue: Number(data.latePenaltyValue ?? 0),
      halfDayDeductionMode: data.halfDayDeductionMode ?? 'half_of_daily',
      halfDayDeductionValue: Number(data.halfDayDeductionValue ?? 50),
      missingCheckoutHours: Number(data.missingCheckoutHours ?? 16),
      breakPolicyMode: data.breakPolicyMode ?? 'none',
      defaultBreakMinutes: Number(data.defaultBreakMinutes ?? 30),
      fixedBreakThresholdMinutes: Number(data.fixedBreakThresholdMinutes ?? 300),
      employeePayslipAccessEnabled: Boolean(data.employeePayslipAccessEnabled),
      employeeLeaveRequestEnabled: Boolean(data.employeeLeaveRequestEnabled),
      standardStartTime: data.standardStartTime,
      workingDaysPerMonth: Number(data.workingDaysPerMonth),
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    };
    if (snap.exists()) {
      batch.update(ref, payload);
    } else {
      batch.set(ref, payload);
    }

    const flagsPayload = {
      employeePayslipAccessEnabled: Boolean(data.employeePayslipAccessEnabled),
      employeeLeaveRequestEnabled: Boolean(data.employeeLeaveRequestEnabled),
      breakPolicyMode: (data.breakPolicyMode ?? 'none') as BreakPolicyMode,
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    };
    if (flagsSnap.exists()) {
      batch.update(flagsRef, flagsPayload);
    } else {
      batch.set(flagsRef, flagsPayload);
    }

    await batch.commit();
    await writeAuditLog(
      'settings.updated',
      'settings',
      'company',
      `Updated policies (${data.overtimeFormula}, OT grace ${data.overtimeGraceMinutes}m, Payslip access: ${data.employeePayslipAccessEnabled ? 'ON' : 'OFF'})`,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/company');
  }
}

// ---------- Employees ----------
export async function fetchEmployees(): Promise<Employee[]> {
  try {
    const q = query(collection(db, 'employees'), orderBy('code', 'asc'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Employee, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'employees');
  }
}

export async function saveEmployee(params: {
  id?: string;
  previousEmail?: string;
  code: string;
  fullName: string;
  role: string;
  department?: string;
  phone?: string;
  email?: string;
  photoUrl?: string;
  bankName?: string;
  bankAccountTitle?: string;
  bankAccountNumber?: string;
  baseMonthlySalary: number;
  dailyShiftHours: number;
  monthlyShiftHours: number;
  standardStartTime: string;
  status: 'active' | 'left';
  joinDate: string;
  leftDate?: string;
  currentShiftLabel: string;
  notes?: string;
}): Promise<string> {
  const actor = currentActor();
  const isEdit = Boolean(params.id);
  const employeeId = params.id || makeSafeDocId('emp', params.code.toLowerCase());
  const normalizedEmail = (params.email || '').trim().toLowerCase();
  const prevEmail = (params.previousEmail || '').trim().toLowerCase();
  const batch = writeBatch(db);

  try {
    const empRef = doc(db, 'employees', employeeId);

    if (isEdit) {
      const prevSnap = await getDoc(empRef);
      const prevData = prevSnap.exists() ? (prevSnap.data() as Partial<Employee>) : null;
      batch.update(empRef, {
        code: params.code,
        fullName: params.fullName,
        role: params.role,
        department: params.department || '',
        phone: params.phone || '',
        email: normalizedEmail,
        photoUrl: params.photoUrl || '',
        bankName: params.bankName || '',
        bankAccountTitle: params.bankAccountTitle || '',
        bankAccountNumber: params.bankAccountNumber || '',
        baseMonthlySalary: Number(params.baseMonthlySalary),
        dailyShiftHours: Number(params.dailyShiftHours),
        monthlyShiftHours: Number(params.monthlyShiftHours),
        standardStartTime: params.standardStartTime,
        status: params.status,
        joinDate: params.joinDate,
        leftDate: params.leftDate || '',
        currentShiftLabel: params.currentShiftLabel,
        notes: params.notes || '',
        updatedAt: serverTimestamp(),
      });
      if (
        prevData &&
        (prevData.baseMonthlySalary !== Number(params.baseMonthlySalary) ||
          prevData.dailyShiftHours !== Number(params.dailyShiftHours))
      ) {
        const histId = makeSafeDocId('sal');
        batch.set(doc(db, 'employee_salary_history', histId), {
          employeeId,
          employeeCode: params.code,
          employeeName: params.fullName,
          monthlySalary: Number(params.baseMonthlySalary),
          standardShiftHours: Number(params.dailyShiftHours),
          effectiveFrom: getTodayPktDate(),
          effectiveTo: '',
          changedBy: actor.uid,
          changedByEmail: actor.email,
          reason: 'Updated via employee profile',
          createdAt: serverTimestamp(),
        });
      }
    } else {
      batch.set(empRef, {
        code: params.code,
        fullName: params.fullName,
        role: params.role,
        department: params.department || '',
        phone: params.phone || '',
        email: normalizedEmail,
        photoUrl: params.photoUrl || '',
        bankName: params.bankName || '',
        bankAccountTitle: params.bankAccountTitle || '',
        bankAccountNumber: params.bankAccountNumber || '',
        baseMonthlySalary: Number(params.baseMonthlySalary),
        dailyShiftHours: Number(params.dailyShiftHours),
        monthlyShiftHours: Number(params.monthlyShiftHours),
        standardStartTime: params.standardStartTime,
        status: params.status,
        joinDate: params.joinDate,
        leftDate: params.leftDate || '',
        currentShiftLabel: params.currentShiftLabel,
        notes: params.notes || '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
      });
      const histId = makeSafeDocId('sal');
      batch.set(doc(db, 'employee_salary_history', histId), {
        employeeId,
        employeeCode: params.code,
        employeeName: params.fullName,
        monthlySalary: Number(params.baseMonthlySalary),
        standardShiftHours: Number(params.dailyShiftHours),
        effectiveFrom: params.joinDate || getTodayPktDate(),
        effectiveTo: '',
        changedBy: actor.uid,
        changedByEmail: actor.email,
        reason: 'Initial joining salary',
        createdAt: serverTimestamp(),
      });
    }

    // Manage individual /me employee portal login invite
    if (prevEmail && prevEmail !== normalizedEmail) {
      const oldKey = await emailInviteKey(prevEmail);
      batch.delete(doc(db, 'employee_invites', oldKey));
    }
    if (normalizedEmail) {
      const key = await emailInviteKey(normalizedEmail);
      const inviteRef = doc(db, 'employee_invites', key);
      const existingInvite = await getDoc(inviteRef);
      const inviteBase = {
        code: params.code,
        email: normalizedEmail,
        fullName: params.fullName,
        role: params.role,
        photoUrl: params.photoUrl || '',
        currentShiftLabel: params.currentShiftLabel,
        standardStartTime: params.standardStartTime,
        dailyShiftHours: Number(params.dailyShiftHours),
        status: params.status,
        updatedAt: serverTimestamp(),
      };
      if (existingInvite.exists()) {
        batch.update(inviteRef, inviteBase);
      } else {
        batch.set(inviteRef, {
          ...inviteBase,
          employeeId,
          createdAt: serverTimestamp(),
          createdBy: actor.uid,
        });
      }
    }

    await batch.commit();
    await writeAuditLog(
      isEdit ? 'employee.updated' : 'employee.created',
      'employee',
      employeeId,
      `${isEdit ? 'Updated' : 'Added'} ${params.code} · ${params.fullName}${normalizedEmail ? ` (Portal: ${normalizedEmail})` : ''}`,
      { baseSalary: params.baseMonthlySalary, status: params.status },
    );
    return employeeId;
  } catch (error) {
    handleFirestoreError(
      error,
      isEdit ? OperationType.UPDATE : OperationType.CREATE,
      `employees/${employeeId}`,
    );
  }
}

// ---------- Employee Self Portal (/me) ----------
export async function fetchMyAttendanceLogs(employeeId: string): Promise<AttendanceLog[]> {
  try {
    const q = query(
      collection(db, 'attendance_logs'),
      where('employeeId', '==', employeeId),
      orderBy('workDate', 'desc'),
      limit(14),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AttendanceLog, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'attendance_logs');
  }
}

export async function employeePortalPunch(params: {
  selfProfile: EmployeeSelfProfile;
  action: 'in' | 'out';
  graceMinutes?: number;
  overtimeGraceMinutes?: number;
}): Promise<{ ok: boolean; message: string; timestampIso?: string }> {
  const actor = currentActor();
  const { selfProfile, action } = params;
  const nowIso = new Date().toISOString();
  const today = getTodayPktDate();
  const todayId = makeSafeDocId('att', `${selfProfile.employeeId}_${today}`);
  const todayRef = doc(db, 'attendance_logs', todayId);
  const todaySnap = await getDoc(todayRef);

  if (action === 'in') {
    if (todaySnap.exists() && todaySnap.data().checkInIso) {
      return { ok: false, message: 'You are already checked in for today.' };
    }
    const computed = computeAttendanceMetrics({
      workDate: today,
      checkInIso: nowIso,
      checkOutIso: '',
      expectedStartHHMM: selfProfile.standardStartTime || '09:00',
      expectedShiftHours: selfProfile.dailyShiftHours || 10,
      graceMinutes: params.graceMinutes ?? 15,
      overtimeGraceMinutes: params.overtimeGraceMinutes ?? 20,
    });
    await setDoc(todayRef, {
      employeeId: selfProfile.employeeId,
      employeeCode: selfProfile.code,
      employeeName: selfProfile.fullName,
      workDate: today,
      checkInIso: nowIso,
      checkOutIso: '',
      workedMinutes: 0,
      expectedShiftMinutes: computed.expectedShiftMinutes,
      overtimeMinutes: 0,
      approvedOvertimeMinutes: 0,
      overtimeStatus: 'none',
      lateMinutes: computed.lateMinutes,
      earlyLeaveMinutes: 0,
      attendanceFlag: computed.attendanceFlag,
      punchStatus: 'open',
      status: computed.status,
      shiftLabel: selfProfile.currentShiftLabel || 'Morning',
      source: 'portal',
      notes: 'Checked in via Employee Portal (/me)',
      isHoliday: false,
      holidayTitle: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });
    return { ok: true, message: 'Check-in recorded.', timestampIso: nowIso };
  }

  // Check Out: prefer today's open record, else check yesterday's open overnight shift
  const tryClose = async (snapRef: typeof todayRef, snapData: AttendanceLog, workDate: string) => {
    const startHHMM = selfProfile.standardStartTime || '09:00';
    const shiftHours = selfProfile.dailyShiftHours || 10;
    const computed = computeAttendanceMetrics({
      workDate,
      checkInIso: snapData.checkInIso,
      checkOutIso: nowIso,
      expectedStartHHMM: startHHMM,
      expectedEndHHMM: computeExpectedEndHHMM(startHHMM, shiftHours),
      expectedShiftHours: shiftHours,
      graceMinutes: params.graceMinutes ?? 15,
      overtimeGraceMinutes: params.overtimeGraceMinutes ?? 20,
    });
    await updateDoc(snapRef, {
      checkOutIso: nowIso,
      workedMinutes: computed.workedMinutes,
      overtimeMinutes: computed.overtimeMinutes,
      overtimeStatus: computed.overtimeStatus,
      approvedOvertimeMinutes: 0,
      earlyLeaveMinutes: computed.earlyLeaveMinutes,
      attendanceFlag: computed.attendanceFlag,
      punchStatus: 'complete',
      status: computed.status,
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });

    // Atomically update pre-aggregated employee_stats/{uid} to keep Spark reads low
    try {
      const statsRef = doc(db, 'employee_stats', actor.uid);
      const statsSnap = await getDoc(statsRef);
      const period = workDate.slice(0, 7);
      const workedInc = Math.max(0, Math.round(computed.workedMinutes || 0));
      const otInc = Math.max(0, Math.round(computed.overtimeMinutes || 0));
      if (!statsSnap.exists()) {
        await setDoc(statsRef, {
          uid: actor.uid,
          employeeId: selfProfile.employeeId,
          totalWorkedMinutes: workedInc,
          totalDaysWorked: 1,
          currentMonthPeriod: period,
          currentMonthOvertimeMinutes: otInc,
          currentMonthWorkedMinutes: workedInc,
          lastCheckInIso: snapData.checkInIso,
          lastCheckOutIso: nowIso,
          updatedAt: serverTimestamp(),
        });
      } else {
        const sameMonth = statsSnap.data().currentMonthPeriod === period;
        await updateDoc(statsRef, {
          totalWorkedMinutes: increment(workedInc),
          totalDaysWorked: increment(1),
          currentMonthPeriod: period,
          currentMonthOvertimeMinutes: sameMonth ? increment(otInc) : otInc,
          currentMonthWorkedMinutes: sameMonth ? increment(workedInc) : workedInc,
          lastCheckInIso: snapData.checkInIso,
          lastCheckOutIso: nowIso,
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      // Non-fatal: UI falls back to summing loaded attendance logs if stats doc cannot be updated
    }
    return computed;
  };

  if (todaySnap.exists() && todaySnap.data().checkInIso && !todaySnap.data().checkOutIso) {
    const c = await tryClose(todayRef, todaySnap.data() as AttendanceLog, today);
    return {
      ok: true,
      message:
        c.overtimeMinutes > 0
          ? 'Check-out recorded. Extra hours flagged Pending HR Approval.'
          : 'Check-out recorded.',
      timestampIso: nowIso,
    };
  }

  const yesterday = getTodayPktDate(new Date(Date.now() - 86400000));
  const yId = makeSafeDocId('att', `${selfProfile.employeeId}_${yesterday}`);
  const yRef = doc(db, 'attendance_logs', yId);
  const ySnap = await getDoc(yRef);
  if (ySnap.exists() && ySnap.data().checkInIso && !ySnap.data().checkOutIso) {
    const c = await tryClose(yRef, ySnap.data() as AttendanceLog, yesterday);
    return {
      ok: true,
      message:
        c.overtimeMinutes > 0
          ? 'Overnight check-out recorded. Extra hours flagged Pending HR Approval.'
          : 'Overnight check-out recorded.',
      timestampIso: nowIso,
    };
  }

  return { ok: false, message: 'No open check-in found to check out from.' };
}

// ---------- Shift Assignments ----------
export async function fetchShiftAssignments(): Promise<ShiftAssignment[]> {
  try {
    const q = query(collection(db, 'shift_assignments'), orderBy('startDate', 'desc'), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ShiftAssignment, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'shift_assignments');
  }
}

export async function addShiftAssignment(params: {
  employee: Employee;
  shiftLabel: string;
  startDate: string;
  endDate?: string;
  expectedStart: string;
  expectedEnd: string;
  shiftHours: number;
  notes?: string;
}): Promise<void> {
  const actor = currentActor();
  const id = makeSafeDocId('shf');
  try {
    await setDoc(doc(db, 'shift_assignments', id), {
      employeeId: params.employee.id,
      employeeCode: params.employee.code,
      employeeName: params.employee.fullName,
      shiftLabel: params.shiftLabel,
      startDate: params.startDate,
      endDate: params.endDate || '',
      expectedStart: params.expectedStart,
      expectedEnd: params.expectedEnd,
      shiftHours: Number(params.shiftHours),
      notes: params.notes || '',
      createdAt: serverTimestamp(),
      createdBy: actor.uid,
    });
    await writeAuditLog(
      'shift.assigned',
      'shift_assignment',
      id,
      `Logged ${params.shiftLabel} shift for ${params.employee.code} (${params.startDate}${params.endDate ? ` to ${params.endDate}` : '+'})`,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `shift_assignments/${id}`);
  }
}

export async function deleteShiftAssignment(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'shift_assignments', id));
    await writeAuditLog('shift.deleted', 'shift_assignment', id, `Removed shift segment ${id}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `shift_assignments/${id}`);
  }
}

// ---------- Attendance Logs & HR Overtime Approval ----------
export async function fetchAttendanceLogs(period?: string): Promise<AttendanceLog[]> {
  try {
    const q = period
      ? query(
          collection(db, 'attendance_logs'),
          where('workDate', '>=', `${period}-01`),
          where('workDate', '<=', `${period}-31`),
          orderBy('workDate', 'desc'),
          limit(600),
        )
      : query(collection(db, 'attendance_logs'), orderBy('workDate', 'desc'), limit(300));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Omit<AttendanceLog, 'id'>;
      return {
        id: d.id,
        ...data,
        approvedOvertimeMinutes: data.approvedOvertimeMinutes ?? 0,
        overtimeStatus:
          data.overtimeStatus ?? ((data.overtimeMinutes || 0) > 0 ? 'pending' : 'none'),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'attendance_logs');
  }
}

export async function saveAttendanceEntry(params: {
  employee: Employee;
  workDate: string;
  checkInIso: string;
  checkOutIso: string;
  shiftLabel: string;
  expectedStartHHMM: string;
  expectedEndHHMM?: string;
  expectedShiftHours: number;
  graceMinutes: number;
  earlyLeaveGraceMinutes?: number;
  overtimeGraceMinutes?: number;
  source: AttendanceSource;
  notes?: string;
  holiday?: Holiday | null;
  overrideStatus?: AttendanceLog['status'];
}): Promise<AttendanceLog> {
  const actor = currentActor();
  const id = makeSafeDocId('att', `${params.employee.id}_${params.workDate}`);
  const computed = computeAttendanceMetrics({
    workDate: params.workDate,
    checkInIso: params.checkInIso,
    checkOutIso: params.checkOutIso,
    expectedStartHHMM: params.expectedStartHHMM,
    expectedEndHHMM: params.expectedEndHHMM,
    expectedShiftHours: params.expectedShiftHours,
    graceMinutes: params.graceMinutes,
    earlyLeaveGraceMinutes: params.earlyLeaveGraceMinutes ?? 10,
    overtimeGraceMinutes: params.overtimeGraceMinutes ?? 20,
    holiday: params.holiday,
  });
  const finalStatus = params.overrideStatus || computed.status;

  try {
    const ref = doc(db, 'attendance_logs', id);
    const snap = await getDoc(ref);
    const existingData = snap.exists() ? (snap.data() as Partial<AttendanceLog>) : null;

    // Preserve prior explicit HR approval only if worked/OT didn't change; otherwise reset to Pending
    const keepApproval =
      existingData &&
      existingData.overtimeStatus === 'approved' &&
      existingData.overtimeMinutes === computed.overtimeMinutes &&
      computed.overtimeMinutes > 0;

    const overtimeStatus: OvertimeStatus = keepApproval
      ? 'approved'
      : computed.overtimeStatus;
    const approvedOvertimeMinutes = keepApproval
      ? existingData?.approvedOvertimeMinutes ?? 0
      : 0;

    const baseData = {
      employeeId: params.employee.id,
      employeeCode: params.employee.code,
      employeeName: params.employee.fullName,
      workDate: params.workDate,
      checkInIso: params.checkInIso,
      checkOutIso: params.checkOutIso,
      workedMinutes: computed.workedMinutes,
      expectedShiftMinutes: computed.expectedShiftMinutes,
      overtimeMinutes: computed.overtimeMinutes,
      approvedOvertimeMinutes,
      overtimeStatus,
      lateMinutes: computed.lateMinutes,
      earlyLeaveMinutes: computed.earlyLeaveMinutes,
      attendanceFlag: computed.attendanceFlag,
      punchStatus: computed.punchStatus,
      status: finalStatus,
      shiftLabel: params.shiftLabel || params.employee.currentShiftLabel || 'Morning',
      source: params.source,
      notes: (params.notes || '').slice(0, 400),
      isHoliday: Boolean(params.holiday),
      holidayTitle: params.holiday?.title || '',
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    };
    if (snap.exists()) {
      await updateDoc(ref, baseData);
    } else {
      await setDoc(ref, { ...baseData, createdAt: serverTimestamp() });
    }
    await writeAuditLog(
      `attendance.${params.source}`,
      'attendance_log',
      id,
      `${params.source.toUpperCase()} attendance for ${params.employee.code} on ${params.workDate} (${finalStatus}${overtimeStatus === 'pending' ? ' · OT Pending' : ''})`,
      { workedMinutes: computed.workedMinutes, overtimeMinutes: computed.overtimeMinutes },
    );
    return {
      id,
      ...baseData,
      createdAt: undefined,
      updatedAt: undefined,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `attendance_logs/${id}`);
  }
}

export async function reviewOvertime(params: {
  log: AttendanceLog;
  decision: 'approved' | 'rejected';
  approvedMinutes: number;
  note?: string;
}): Promise<void> {
  const actor = currentActor();
  const safeMinutes =
    params.decision === 'approved'
      ? Math.max(0, Math.min(1440, Math.round(params.approvedMinutes)))
      : 0;
  try {
    await updateDoc(doc(db, 'attendance_logs', params.log.id), {
      overtimeStatus: params.decision,
      approvedOvertimeMinutes: safeMinutes,
      overtimeApprovedBy: actor.uid,
      overtimeApprovedAt: new Date().toISOString(),
      ...(params.note !== undefined ? { notes: params.note.slice(0, 400) } : {}),
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });
    await writeAuditLog(
      `overtime.${params.decision}`,
      'attendance_log',
      params.log.id,
      `${params.decision === 'approved' ? 'Approved' : 'Rejected'} OT for ${params.log.employeeCode} (${params.log.workDate}) · ${safeMinutes}m`,
      { detectedMinutes: params.log.overtimeMinutes, approvedMinutes: safeMinutes },
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `attendance_logs/${params.log.id}`);
  }
}

export async function commitAttendanceCsvRows(params: {
  rows: ParsedAttendanceRow[];
  overwriteExisting: boolean;
  employees: Employee[];
  shiftAssignments: ShiftAssignment[];
  holidays: Holiday[];
  settings: CompanySettings;
}): Promise<{ imported: number; skipped: number }> {
  const actor = currentActor();
  const empById = new Map(params.employees.map((e) => [e.id, e]));
  const eligible = params.rows.filter(
    (r) =>
      r.state === 'valid' || (r.state === 'exists_db' && params.overwriteExisting),
  );

  let imported = 0;
  const chunkSize = 150;
  for (let i = 0; i < eligible.length; i += chunkSize) {
    const chunk = eligible.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    for (const row of chunk) {
      if (!row.employeeId) continue;
      const emp = empById.get(row.employeeId);
      if (!emp) continue;
      const { checkInIso, checkOutIso } = buildShiftIsoPair(
        row.workDate,
        row.checkIn,
        row.checkOut,
      );
      const holiday =
        params.holidays.find(
          (h) => h.date === row.workDate && (h.scope === 'all' || h.employeeIds.includes(emp.id)),
        ) || null;
      const resolvedShift = resolveShiftForDate(emp, row.workDate, params.shiftAssignments);
      const computed = computeAttendanceMetrics({
        workDate: row.workDate,
        checkInIso,
        checkOutIso,
        expectedStartHHMM: resolvedShift.expectedStart,
        expectedEndHHMM: resolvedShift.expectedEnd,
        expectedShiftHours: resolvedShift.shiftHours,
        graceMinutes: params.settings.graceMinutes,
        earlyLeaveGraceMinutes: params.settings.earlyLeaveGraceMinutes ?? 10,
        overtimeGraceMinutes: params.settings.overtimeGraceMinutes ?? 20,
        holiday,
      });

      const id = makeSafeDocId('att', `${emp.id}_${row.workDate}`);
      const ref = doc(db, 'attendance_logs', id);
      const existingPayload = {
        employeeId: emp.id,
        employeeCode: emp.code,
        employeeName: emp.fullName,
        workDate: row.workDate,
        checkInIso,
        checkOutIso,
        workedMinutes: computed.workedMinutes,
        expectedShiftMinutes: computed.expectedShiftMinutes,
        overtimeMinutes: computed.overtimeMinutes,
        approvedOvertimeMinutes: 0,
        overtimeStatus: computed.overtimeStatus,
        lateMinutes: computed.lateMinutes,
        earlyLeaveMinutes: computed.earlyLeaveMinutes,
        attendanceFlag: computed.attendanceFlag,
        punchStatus: computed.punchStatus,
        status: computed.status,
        shiftLabel: row.shiftLabel || resolvedShift.shiftLabel,
        source: 'csv' as const,
        notes: row.notes.slice(0, 400),
        isHoliday: Boolean(holiday),
        holidayTitle: holiday?.title || '',
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      };
      if (row.state === 'exists_db') {
        batch.update(ref, existingPayload);
      } else {
        batch.set(ref, { ...existingPayload, createdAt: serverTimestamp() });
      }
      imported += 1;
    }
    await batch.commit();
  }

  if (imported > 0) {
    await writeAuditLog(
      'attendance.csv_import',
      'attendance_log',
      'bulk_csv',
      `Imported ${imported} attendance rows via CSV (detected OT flagged Pending HR Approval)`,
      { imported, skipped: params.rows.length - imported },
    );
  }
  return { imported, skipped: params.rows.length - imported };
}

export async function commitEmployeesCsvRows(rows: ParsedEmployeeRow[]): Promise<number> {
  const actor = currentActor();
  const valid = rows.filter((r) => r.state === 'valid');
  if (valid.length === 0) return 0;

  const batch = writeBatch(db);
  for (const row of valid) {
    const employeeId = makeSafeDocId('emp', row.code.toLowerCase());
    const email = (row.email || '').trim().toLowerCase();
    batch.set(doc(db, 'employees', employeeId), {
      code: row.code,
      fullName: row.fullName,
      role: row.role,
      department: row.department,
      phone: row.phone,
      email,
      photoUrl: '',
      bankName: row.bankName,
      bankAccountTitle: row.fullName,
      bankAccountNumber: row.bankAccountNumber,
      baseMonthlySalary: row.baseMonthlySalary,
      dailyShiftHours: row.dailyShiftHours,
      monthlyShiftHours: row.monthlyShiftHours,
      standardStartTime: /^\d{2}:\d{2}$/.test(row.standardStartTime)
        ? row.standardStartTime
        : '09:00',
      status: 'active',
      joinDate: /^\d{4}-\d{2}-\d{2}$/.test(row.joinDate) ? row.joinDate : getTodayPktDate(),
      leftDate: '',
      currentShiftLabel: row.currentShiftLabel || 'Morning',
      notes: 'Imported via CSV',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
    });
    if (email) {
      const inviteKey = await emailInviteKey(email);
      batch.set(doc(db, 'employee_invites', inviteKey), {
        employeeId,
        code: row.code,
        email,
        fullName: row.fullName,
        role: row.role,
        photoUrl: '',
        currentShiftLabel: row.currentShiftLabel || 'Morning',
        standardStartTime: /^\d{2}:\d{2}$/.test(row.standardStartTime)
          ? row.standardStartTime
          : '09:00',
        dailyShiftHours: row.dailyShiftHours,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
      });
    }
  }
  await batch.commit();
  await writeAuditLog(
    'employee.csv_import',
    'employee',
    'bulk_csv',
    `Imported ${valid.length} employees via CSV`,
  );
  return valid.length;
}

// ---------- Holidays ----------
export async function fetchHolidays(): Promise<Holiday[]> {
  try {
    const q = query(collection(db, 'holidays'), orderBy('date', 'desc'), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Holiday, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'holidays');
  }
}

export async function saveHoliday(
  params: Omit<Holiday, 'id' | 'createdAt' | 'updatedAt' | 'createdBy'> & { id?: string },
): Promise<void> {
  const actor = currentActor();
  const id = params.id || makeSafeDocId('hol', `${params.date}_${params.title.slice(0, 18)}`);
  try {
    const ref = doc(db, 'holidays', id);
    if (params.id) {
      await updateDoc(ref, {
        title: params.title,
        date: params.date,
        type: params.type,
        isPaid: params.isPaid,
        scope: params.scope,
        employeeIds: params.employeeIds.slice(0, 50),
        notes: params.notes || '',
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        title: params.title,
        date: params.date,
        type: params.type,
        isPaid: params.isPaid,
        scope: params.scope,
        employeeIds: params.employeeIds.slice(0, 50),
        notes: params.notes || '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
      });
    }
    await writeAuditLog(
      params.id ? 'holiday.updated' : 'holiday.created',
      'holiday',
      id,
      `${params.isPaid ? 'Paid' : 'Unpaid'} ${params.title} (${params.date})`,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `holidays/${id}`);
  }
}

export async function deleteHoliday(id: string, title: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'holidays', id));
    await writeAuditLog('holiday.deleted', 'holiday', id, `Deleted holiday: ${title}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `holidays/${id}`);
  }
}

// ---------- Adjustments ----------
export async function fetchAdjustments(): Promise<PayrollAdjustment[]> {
  try {
    const q = query(collection(db, 'payroll_adjustments'), orderBy('period', 'desc'), limit(400));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PayrollAdjustment, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'payroll_adjustments');
  }
}

export async function addAdjustment(params: {
  employee: Employee;
  period: string;
  category: PayrollAdjustment['category'];
  subType: string;
  amount: number;
  reason: string;
  recordInLedger?: boolean;
  paymentMethod?: PaymentMethod;
  isArrear?: boolean;
  sourcePeriod?: string;
}): Promise<void> {
  const actor = currentActor();
  const lockSnap = await getDoc(doc(db, 'payroll_locks', params.period));
  if (lockSnap.exists()) {
    throw new Error(
      `Period ${params.period} is paid_locked. Record post-lock changes as an Arrear targeting the next open payroll month.`,
    );
  }
  const id = makeSafeDocId('adj');
  const batch = writeBatch(db);
  try {
    batch.set(doc(db, 'payroll_adjustments', id), {
      employeeId: params.employee.id,
      employeeCode: params.employee.code,
      employeeName: params.employee.fullName,
      period: params.period,
      category: params.category,
      subType: params.subType,
      amount: Number(params.amount),
      reason: params.reason || '',
      status: 'pending',
      appliedRunId: '',
      ...(params.isArrear ? { isArrear: true } : {}),
      ...(params.sourcePeriod ? { sourcePeriod: params.sourcePeriod } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
    });

    if (params.recordInLedger) {
      const ledgerId = makeSafeDocId('led');
      const isMoneyIn = params.category === 'loan_repayment';
      const ledgerCat: LedgerCategory =
        params.category === 'loan_advance'
          ? 'loan_advance'
          : params.category === 'loan_repayment'
          ? 'loan_repayment'
          : params.category === 'bonus'
          ? 'bonus'
          : params.category === 'allowance'
          ? 'allowance'
          : 'other';

      batch.set(doc(db, 'cash_ledger', ledgerId), {
        date: getTodayPktDate(),
        direction: isMoneyIn ? 'in' : 'out',
        category: ledgerCat,
        amount: Number(params.amount),
        employeeId: params.employee.id,
        employeeCode: params.employee.code,
        employeeName: params.employee.fullName,
        paymentMethod: params.paymentMethod || 'cash',
        reference: `ADJ-${id.slice(-6).toUpperCase()}`,
        notes: `${params.subType}: ${params.reason || params.period}`,
        payrollRunId: '',
        payrollItemId: '',
        createdAt: serverTimestamp(),
        createdBy: actor.uid,
      });
    }

    await batch.commit();
    await writeAuditLog(
      'adjustment.created',
      'payroll_adjustment',
      id,
      `Added ${params.category} (${params.subType}) PKR ${params.amount} for ${params.employee.code} · ${params.period}`,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `payroll_adjustments/${id}`);
  }
}

export async function cancelAdjustment(adj: PayrollAdjustment): Promise<void> {
  if (adj.status === 'applied') {
    throw new Error('Cannot cancel an adjustment already applied to a finalized payroll run.');
  }
  try {
    await updateDoc(doc(db, 'payroll_adjustments', adj.id), {
      status: 'cancelled',
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog(
      'adjustment.cancelled',
      'payroll_adjustment',
      adj.id,
      `Cancelled ${adj.subType} (PKR ${adj.amount}) for ${adj.employeeCode}`,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `payroll_adjustments/${adj.id}`);
  }
}

// ---------- Payroll Runs & Items ----------
export async function fetchPayrollRuns(): Promise<PayrollRun[]> {
  try {
    const q = query(collection(db, 'payroll_runs'), orderBy('period', 'desc'), limit(48));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PayrollRun, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'payroll_runs');
  }
}

export async function fetchPayrollItems(runId?: string): Promise<PayrollItem[]> {
  try {
    const q = runId
      ? query(collection(db, 'payroll_items'), where('runId', '==', runId), limit(200))
      : query(collection(db, 'payroll_items'), orderBy('period', 'desc'), limit(300));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PayrollItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'payroll_items');
  }
}

export async function generatePayrollDraft(params: {
  period: string;
  settings: CompanySettings;
  employees: Employee[];
  attendanceLogs: AttendanceLog[];
  holidays: Holiday[];
  adjustments: PayrollAdjustment[];
  shiftAssignments: ShiftAssignment[];
  leaveRequests?: LeaveRequest[];
  loans?: Loan[];
  loanRepayments?: LoanRepayment[];
  statutoryRules?: StatutoryDeductionRule[];
}): Promise<string> {
  const actor = currentActor();
  const runId = `run_${params.period}`;
  const lockRef = doc(db, 'payroll_locks', params.period);
  const lockSnap = await getDoc(lockRef);
  if (lockSnap.exists()) {
    throw new Error(`Payroll period ${params.period} is locked and cannot be regenerated. Use Add Arrear in the next open month.`);
  }
  const runRef = doc(db, 'payroll_runs', runId);
  const existingRun = await getDoc(runRef);
  if (existingRun.exists() && (existingRun.data().status === 'paid' || existingRun.data().status === 'paid_locked')) {
    throw new Error('This payroll period has already been marked paid and locked.');
  }

  // Include active employees AND employees exiting within this payroll month for automatic proration
  const activeEmps = params.employees.filter(
    (e) =>
      e.status === 'active' ||
      (e.exitDate && e.exitDate.startsWith(params.period)) ||
      (e.leftDate && e.leftDate.startsWith(params.period)),
  );
  if (activeEmps.length === 0) {
    throw new Error('Add at least one active employee before generating payroll.');
  }

  let totalGross = 0;
  let totalOvertimePay = 0;
  let totalAllowances = 0;
  let totalDeductions = 0;
  let totalNetPayable = 0;

  const computedItems = activeEmps.map((emp) => {
    const draft = computeEmployeePayrollDraft({
      employee: emp,
      period: params.period,
      settings: params.settings,
      attendanceLogs: params.attendanceLogs,
      holidays: params.holidays,
      adjustments: params.adjustments.filter(
        (a) => a.status === 'pending' || a.appliedRunId === runId,
      ),
      shiftAssignments: params.shiftAssignments,
      leaveRequests: params.leaveRequests || [],
      loans: params.loans || [],
      loanRepayments: params.loanRepayments || [],
      statutoryRules: params.statutoryRules || [],
      runId,
    });
    totalGross += draft.proratedBase;
    totalOvertimePay += draft.overtimePay;
    totalAllowances += draft.allowancesTotal + draft.bonusesTotal;
    totalDeductions +=
      draft.deductionsTotal +
      draft.unpaidDeduction +
      draft.halfDayDeduction +
      draft.leaveDeduction +
      draft.statutoryDeductionsTotal;
    totalNetPayable += draft.netPayable;
    return { emp, draft };
  });

  const batch = writeBatch(db);
  const runData = {
    period: params.period,
    status: existingRun.exists()
      ? (existingRun.data().status as PayrollRun['status'])
      : ('draft' as const),
    overtimeFormula: params.settings.overtimeFormula,
    overtimeMultiplier: params.settings.overtimeMultiplier,
    totalEmployees: activeEmps.length,
    totalGross: Math.round(totalGross),
    totalOvertimePay: Math.round(totalOvertimePay),
    totalAllowances: Math.round(totalAllowances),
    totalDeductions: Math.round(totalDeductions),
    totalNetPayable: Math.round(totalNetPayable),
    publishedToEmployees: existingRun.exists()
      ? Boolean(existingRun.data().publishedToEmployees)
      : false,
    notes: `Calendar-day approved OT only (${params.settings.overtimeMultiplier}x · ${params.settings.overtimeGraceMinutes ?? 20}m buffer)`,
    updatedAt: serverTimestamp(),
  };

  if (existingRun.exists()) {
    batch.update(runRef, runData);
  } else {
    batch.set(runRef, {
      ...runData,
      finalizedAt: '',
      finalizedBy: '',
      createdAt: serverTimestamp(),
      createdBy: actor.uid,
    });
  }

  for (const { emp, draft } of computedItems) {
    const itemId = makeSafeDocId('pit', `${runId}_${emp.id}`);
    const itemRef = doc(db, 'payroll_items', itemId);
    const existingItem = await getDoc(itemRef);
    const existingPaid = existingItem.exists() ? Number(existingItem.data().paidAmount || 0) : 0;
    const dueAmount = Math.max(0, draft.netPayable - existingPaid);
    const payload = {
      runId,
      period: params.period,
      employeeId: emp.id,
      employeeCode: emp.code,
      employeeName: emp.fullName,
      employeeRole: emp.role,
      bankSummary: draft.bankSummary,
      baseSalary: draft.baseSalary,
      proratedBase: draft.proratedBase,
      isProrated: draft.isProrated,
      eligibleCalendarDays: draft.eligibleCalendarDays,
      standardMonthlyHours: draft.standardMonthlyHours,
      dailyShiftHours: draft.dailyShiftHours,
      calendarDaysInMonth: draft.calendarDaysInMonth,
      hourlyRate: draft.hourlyRate,
      overtimeFormula: draft.overtimeFormula,
      overtimeMultiplier: draft.overtimeMultiplier,
      workedHours: draft.workedHours,
      overtimeHours: draft.overtimeHours,
      pendingOvertimeHours: draft.pendingOvertimeHours,
      overtimePay: draft.overtimePay,
      allowancesTotal: draft.allowancesTotal,
      bonusesTotal: draft.bonusesTotal,
      deductionsTotal: draft.deductionsTotal,
      unpaidOffDays: draft.unpaidOffDays,
      unpaidDeduction: draft.unpaidDeduction,
      halfDayCount: draft.halfDayCount,
      halfDayDeduction: draft.halfDayDeduction,
      leaveUnpaidDays: draft.leaveUnpaidDays,
      leaveDeduction: draft.leaveDeduction,
      loanDeductionsTotal: draft.loanDeductionsTotal,
      loanRepaymentBreakdown: draft.loanRepaymentBreakdown,
      statutoryDeductionsTotal: draft.statutoryDeductionsTotal,
      statutoryBreakdown: draft.statutoryBreakdown,
      latePolicySuggestedCount: draft.latePolicySuggestedCount,
      latePolicySuggestedDeduction: draft.latePolicySuggestedDeduction,
      paidHolidayDays: draft.paidHolidayDays,
      lateCount: draft.lateCount,
      lateMinutesTotal: draft.lateMinutesTotal,
      lateNotes: draft.lateNotes,
      holidayNotes: draft.holidayNotes,
      shiftNotes: draft.shiftNotes,
      adjustmentBreakdown: draft.adjustmentBreakdown,
      netPayable: draft.netPayable,
      paidAmount: existingPaid,
      dueAmount,
      payoutStatus: existingItem.exists()
        ? (existingItem.data().payoutStatus as PayrollItem['payoutStatus'])
        : ('draft' as const),
      publishedToEmployee: existingItem.exists()
        ? Boolean(existingItem.data().publishedToEmployee)
        : false,
      paidAt: existingItem.exists() ? existingItem.data().paidAt || '' : '',
      ledgerEntryId: existingItem.exists() ? existingItem.data().ledgerEntryId || '' : '',
      updatedAt: serverTimestamp(),
    };
    if (existingItem.exists()) {
      batch.update(itemRef, payload);
    } else {
      batch.set(itemRef, { ...payload, createdAt: serverTimestamp() });
    }
  }

  try {
    await batch.commit();
    await writeAuditLog(
      'payroll.draft_generated',
      'payroll_run',
      runId,
      `Generated payroll draft for ${params.period} (${activeEmps.length} staff · Approved OT, leaves & loan installments · PKR ${Math.round(totalNetPayable)})`,
    );
    return runId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `payroll_runs/${runId}`);
  }
}

export async function finalizePayrollRun(
  run: PayrollRun,
  items: PayrollItem[],
  adjustments: PayrollAdjustment[],
  options?: {
    attendanceLogs?: AttendanceLog[];
    missingCheckoutHours?: number;
    waiveMissingCheckouts?: boolean;
    waiverReason?: string;
    loans?: Loan[];
    loanRepayments?: LoanRepayment[];
  },
): Promise<void> {
  const actor = currentActor();
  if (run.status === 'paid') {
    throw new Error('This payroll run is already paid and locked.');
  }

  // Block finalization while unresolved missing_checkout logs exist for this period unless explicitly waived
  const unresolvedMissing = (options?.attendanceLogs || []).filter(
    (l) =>
      l.workDate.startsWith(run.period) &&
      !l.missingCheckoutWaived &&
      (l.punchStatus === 'missing_checkout' ||
        detectMissingCheckout(l, Date.now(), options?.missingCheckoutHours ?? 16)),
  );
  if (unresolvedMissing.length > 0 && !options?.waiveMissingCheckouts) {
    throw new Error(
      `Cannot finalize payroll: ${unresolvedMissing.length} unresolved missing check-out record(s) found in ${run.period}. Resolve them or waive with a reason.`,
    );
  }
  if (unresolvedMissing.length > 0 && options?.waiveMissingCheckouts && !(options.waiverReason || '').trim()) {
    throw new Error('A waiver reason is required to finalize payroll with missing check-outs.');
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'payroll_runs', run.id), {
    status: 'finalized',
    finalizedAt: new Date().toISOString(),
    finalizedBy: actor.uid,
    ...(unresolvedMissing.length > 0 && options?.waiveMissingCheckouts
      ? {
          missingCheckoutWaivedBy: actor.uid,
          missingCheckoutWaivedReason: (options.waiverReason || '').trim().slice(0, 300),
        }
      : {}),
    updatedAt: serverTimestamp(),
  });

  if (unresolvedMissing.length > 0 && options?.waiveMissingCheckouts) {
    for (const log of unresolvedMissing) {
      batch.update(doc(db, 'attendance_logs', log.id), {
        missingCheckoutWaived: true,
        resolutionNote: `Waived on payroll finalize: ${(options.waiverReason || '').trim().slice(0, 240)}`,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    }
  }

  const loanMap = new Map((options?.loans || []).map((l) => [l.id, l]));
  const existingRepayments = options?.loanRepayments || [];
  let loanEntriesCreated = 0;

  for (const item of items) {
    if (item.payoutStatus === 'draft') {
      batch.update(doc(db, 'payroll_items', item.id), {
        payoutStatus: 'approved',
        updatedAt: serverTimestamp(),
      });
    }

    // Idempotent loan repayments keyed deterministically by runId + loanId
    for (const lb of item.loanRepaymentBreakdown || []) {
      const repId = makeSafeDocId('lrep', `${run.id}_${lb.loanId}`);
      const alreadyExists = existingRepayments.some(
        (r) => r.id === repId || r.idempotencyKey === lb.idempotencyKey,
      );
      if (alreadyExists || lb.amount <= 0) continue;

      const repRef = doc(db, 'loan_repayments', repId);
      const repSnap = await getDoc(repRef);
      if (repSnap.exists()) continue;

      batch.set(repRef, {
        loanId: lb.loanId,
        employeeId: item.employeeId,
        employeeCode: item.employeeCode,
        employeeName: item.employeeName,
        payrollRunId: run.id,
        amount: lb.amount,
        source: 'payroll_deduction',
        idempotencyKey: lb.idempotencyKey,
        recordedAt: new Date().toISOString(),
        notes: `Auto-deducted in ${run.period} payroll`,
        createdAt: serverTimestamp(),
        createdBy: actor.uid,
      });
      loanEntriesCreated += 1;

      const loanObj = loanMap.get(lb.loanId);
      if (loanObj) {
        const { remainingBalance } = computeLoanRemainingBalance(loanObj, existingRepayments);
        if (remainingBalance - lb.amount <= 0) {
          batch.update(doc(db, 'loans', loanObj.id), {
            status: 'settled',
            updatedAt: serverTimestamp(),
          });
        }
      }
    }
  }

  const linked = adjustments.filter(
    (a) => a.period === run.period && a.status === 'pending',
  );
  for (const adj of linked) {
    batch.update(doc(db, 'payroll_adjustments', adj.id), {
      status: 'applied',
      appliedRunId: run.id,
      updatedAt: serverTimestamp(),
    });
  }
  try {
    await batch.commit();
    await writeAuditLog(
      'payroll.finalized',
      'payroll_run',
      run.id,
      `Finalized ${run.period} payroll · ${linked.length} adjustments locked, ${loanEntriesCreated} loan deductions recorded${unresolvedMissing.length > 0 ? ` (${unresolvedMissing.length} missing checkouts waived)` : ''}`,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `payroll_runs/${run.id}`);
  }
}

export async function markPayrollItemPaid(params: {
  item: PayrollItem;
  run: PayrollRun;
  paymentMethod: PaymentMethod;
  reference?: string;
}): Promise<void> {
  const actor = currentActor();
  const ledgerId = makeSafeDocId('led', `sal_${params.item.period}_${params.item.employeeCode}`);
  const nowIso = new Date().toISOString();

  try {
    await runTransaction(db, async (tx) => {
      const itemRef = doc(db, 'payroll_items', params.item.id);
      const itemSnap = await tx.get(itemRef);
      if (!itemSnap.exists()) {
        throw new Error('Payslip record not found.');
      }
      if (itemSnap.data().payoutStatus === 'paid') {
        throw new Error('This payslip is already marked paid.');
      }
      const netPayable = Math.max(0, Math.round(Number(itemSnap.data().netPayable || 0)));
      const alreadyPaid = Math.max(0, Math.round(Number(itemSnap.data().paidAmount || 0)));
      const remaining = Math.max(0, netPayable - alreadyPaid);
      if (remaining <= 0) {
        throw new Error('No balance remains due on this payslip.');
      }
      tx.update(itemRef, {
        paidAmount: netPayable,
        dueAmount: 0,
        payoutStatus: 'paid',
        paidAt: nowIso,
        ledgerEntryId: ledgerId,
        updatedAt: serverTimestamp(),
      });
      tx.set(doc(db, 'cash_ledger', ledgerId), {
        date: getTodayPktDate(),
        direction: 'out',
        category: 'salary',
        amount: remaining,
        employeeId: params.item.employeeId,
        employeeCode: params.item.employeeCode,
        employeeName: params.item.employeeName,
        paymentMethod: params.paymentMethod,
        reference: params.reference || `PAY-${params.item.period}-${params.item.employeeCode}`,
        notes: `Net salary payout for ${params.item.period}`,
        payrollRunId: params.run.id,
        payrollItemId: params.item.id,
        createdAt: serverTimestamp(),
        createdBy: actor.uid,
      });
    });
    await writeAuditLog(
      'payroll.payout_recorded',
      'payroll_item',
      params.item.id,
      `Marked ${params.item.employeeCode} (${params.item.period}) paid · PKR ${params.item.netPayable} via ${params.paymentMethod}`,
      { ledgerId },
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `payroll_items/${params.item.id}`);
  }
}

// ---------- Cash Ledger ----------
export async function fetchCashLedger(): Promise<CashLedgerEntry[]> {
  try {
    const q = query(collection(db, 'cash_ledger'), orderBy('date', 'desc'), limit(400));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CashLedgerEntry, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'cash_ledger');
  }
}

export async function addCashLedgerEntry(params: {
  date: string;
  direction: 'out' | 'in';
  category: LedgerCategory;
  amount: number;
  employee?: Employee | null;
  paymentMethod: PaymentMethod;
  reference?: string;
  notes?: string;
}): Promise<void> {
  const actor = currentActor();
  const id = makeSafeDocId('led');
  try {
    await setDoc(doc(db, 'cash_ledger', id), {
      date: params.date,
      direction: params.direction,
      category: params.category,
      amount: Number(params.amount),
      employeeId: params.employee?.id || '',
      employeeCode: params.employee?.code || '',
      employeeName: params.employee?.fullName || '',
      paymentMethod: params.paymentMethod,
      reference: params.reference || '',
      notes: params.notes || '',
      payrollRunId: '',
      payrollItemId: '',
      createdAt: serverTimestamp(),
      createdBy: actor.uid,
    });
    await writeAuditLog(
      'ledger.created',
      'cash_ledger',
      id,
      `Recorded ${params.direction === 'in' ? 'Money In' : 'Money Out'} PKR ${params.amount} (${params.category})`,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `cash_ledger/${id}`);
  }
}

// ---------- Audit Logs ----------
export async function fetchAuditLogs(): Promise<AuditLog[]> {
  try {
    const q = query(collection(db, 'audit_logs'), orderBy('timestamp', 'desc'), limit(150));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLog, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'audit_logs');
  }
}

// ---------- Explicit One-Time Sample Office Seeder (User Triggered Only) ----------
export async function seedSampleOfficeData(): Promise<void> {
  const actor = currentActor();
  const today = getTodayPktDate();
  const period = getCurrentPktPeriod();

  const sampleEmployees = [
    { code: 'EMP-001', fullName: 'Usman Tariq', role: 'Operations Lead', dept: 'Operations', salary: 150000, shift: 'Morning', start: '09:00', phone: '0300-4410211', email: '', bank: 'Meezan Bank', acct: 'PK12MEZN000112233445' },
    { code: 'EMP-002', fullName: 'Ayesha Siddiqui', role: 'Accounts Manager', dept: 'Finance', salary: 120000, shift: 'Morning', start: '09:00', phone: '0321-8891204', email: '', bank: 'HBL', acct: 'PK88HABB000998877661' },
    { code: 'EMP-003', fullName: 'Hamza Raza', role: 'Night Support Specialist', dept: 'Support', salary: 84000, shift: 'Night', start: '22:00', phone: '0333-5541920', email: '', bank: 'SadaPay', acct: '03335541920' },
    { code: 'EMP-004', fullName: 'Sana Mahmood', role: 'Product Designer', dept: 'Design', salary: 108000, shift: 'Morning', start: '09:30', phone: '0301-7761134', email: '', bank: 'Alfalah', acct: 'PK45ALFH000556677889' },
    { code: 'EMP-005', fullName: 'Bilal Qureshi', role: 'Dispatch Coordinator', dept: 'Logistics', salary: 66000, shift: 'Afternoon', start: '14:00', phone: '0345-2219803', email: '', bank: 'JazzCash', acct: '03452219803' },
  ];

  const batch = writeBatch(db);
  batch.set(doc(db, 'settings', 'company'), {
    ...DEFAULT_SETTINGS,
    updatedAt: serverTimestamp(),
    updatedBy: actor.uid,
  });

  for (const e of sampleEmployees) {
    const empId = makeSafeDocId('emp', e.code.toLowerCase());
    batch.set(doc(db, 'employees', empId), {
      code: e.code,
      fullName: e.fullName,
      role: e.role,
      department: e.dept,
      phone: e.phone,
      email: e.email,
      photoUrl: '',
      bankName: e.bank,
      bankAccountTitle: e.fullName,
      bankAccountNumber: e.acct,
      baseMonthlySalary: e.salary,
      dailyShiftHours: 10,
      monthlyShiftHours: 300,
      standardStartTime: e.start,
      status: 'active',
      joinDate: `${period}-01`,
      leftDate: '',
      currentShiftLabel: e.shift,
      notes: 'Add Google email to enable /me Employee Portal login',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
    });
  }

  batch.set(doc(db, 'holidays', makeSafeDocId('hol', `${period}_25`)), {
    title: 'Quaid-e-Azam Day',
    date: `${period}-25`,
    type: 'paid_holiday',
    isPaid: true,
    scope: 'all',
    employeeIds: [],
    notes: 'Federal public holiday — Paid off day',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actor.uid,
  });

  const emp1Id = makeSafeDocId('emp', 'emp-001');
  batch.set(doc(db, 'payroll_adjustments', makeSafeDocId('adj', 'petrol_sample')), {
    employeeId: emp1Id,
    employeeCode: 'EMP-001',
    employeeName: 'Usman Tariq',
    period,
    category: 'allowance',
    subType: 'Petrol',
    amount: 8000,
    reason: 'Monthly fuel allowance',
    status: 'pending',
    appliedRunId: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actor.uid,
  });

  const emp5Id = makeSafeDocId('emp', 'emp-005');
  batch.set(doc(db, 'payroll_adjustments', makeSafeDocId('adj', 'loan_deduct_sample')), {
    employeeId: emp5Id,
    employeeCode: 'EMP-005',
    employeeName: 'Bilal Qureshi',
    period,
    category: 'deduction',
    subType: 'Loan Recovery',
    amount: 5000,
    reason: 'Salary advance installment',
    status: 'pending',
    appliedRunId: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actor.uid,
  });

  batch.set(doc(db, 'cash_ledger', makeSafeDocId('led', 'advance_sample')), {
    date: today,
    direction: 'out',
    category: 'loan_advance',
    amount: 15000,
    employeeId: emp5Id,
    employeeCode: 'EMP-005',
    employeeName: 'Bilal Qureshi',
    paymentMethod: 'cash',
    reference: 'ADV-101',
    notes: 'Emergency advance disbursed (3 installments)',
    payrollRunId: '',
    payrollItemId: '',
    createdAt: serverTimestamp(),
    createdBy: actor.uid,
  });

  await batch.commit();
  await writeAuditLog(
    'workspace.sample_seeded',
    'settings',
    'company',
    'Loaded sample 5-employee office dataset (10h shifts, 20m OT buffer, calendar-day rate)',
  );
}

// =========================================================================
// Incremental HR Features: Flags, Leaves, Loans, Vault, Salary History,
// Missing Check-Outs, Policy Override, Alerts, Publishing & JSON Backup
// =========================================================================

export async function fetchPortalFlags(): Promise<PortalFlags> {
  try {
    const snap = await getDoc(doc(db, 'portal_flags', 'global'));
    if (!snap.exists()) {
      return {
        employeePayslipAccessEnabled: false,
        employeeLeaveRequestEnabled: false,
        breakPolicyMode: 'none',
        updatedBy: 'system',
      };
    }
    const data = snap.data() as PortalFlags;
    return { ...data, breakPolicyMode: data.breakPolicyMode ?? 'none' };
  } catch {
    return {
      employeePayslipAccessEnabled: false,
      employeeLeaveRequestEnabled: false,
      breakPolicyMode: 'none',
      updatedBy: 'system',
    };
  }
}

export async function togglePayrollRunPublish(
  run: PayrollRun,
  items: PayrollItem[],
  publish: boolean,
): Promise<void> {
  const actor = currentActor();
  const batch = writeBatch(db);
  batch.update(doc(db, 'payroll_runs', run.id), {
    publishedToEmployees: publish,
    updatedAt: serverTimestamp(),
  });
  for (const item of items) {
    if (item.runId === run.id) {
      batch.update(doc(db, 'payroll_items', item.id), {
        publishedToEmployee: publish,
        updatedAt: serverTimestamp(),
      });
    }
  }
  try {
    await batch.commit();
    await writeAuditLog(
      publish ? 'payroll.published' : 'payroll.unpublished',
      'payroll_run',
      run.id,
      `${publish ? 'Published' : 'Unpublished'} ${run.period} payslips for /me employee portal`,
      { count: items.length, actorUid: actor.uid },
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `payroll_runs/${run.id}`);
  }
}

// ---------- Missing Check-Outs & Policy Override ----------
export async function reconcileMissingCheckouts(
  logs: AttendanceLog[],
  timeoutHours: number,
): Promise<number> {
  const actor = currentActor();
  const stale = logs.filter(
    (l) =>
      l.checkInIso &&
      !l.checkOutIso &&
      l.punchStatus !== 'missing_checkout' &&
      l.punchStatus !== 'resolved_manual' &&
      detectMissingCheckout(l, Date.now(), timeoutHours),
  );
  if (stale.length === 0) return 0;

  const batch = writeBatch(db);
  for (const log of stale) {
    batch.update(doc(db, 'attendance_logs', log.id), {
      punchStatus: 'missing_checkout',
      attendanceFlag: 'missing_checkout',
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });
  }
  await batch.commit();
  await writeAuditLog(
    'attendance.missing_reconciled',
    'attendance_log',
    'reconcile_batch',
    `Flagged ${stale.length} open attendance log(s) past ${timeoutHours}h as missing check-out`,
  );
  return stale.length;
}

export async function resolveMissingCheckout(params: {
  log: AttendanceLog;
  checkOutHHMM: string;
  resolutionNote: string;
  employee: Employee;
  shiftAssignments: ShiftAssignment[];
  settings: CompanySettings;
}): Promise<void> {
  const actor = currentActor();
  const { log, checkOutHHMM, resolutionNote, employee, shiftAssignments, settings } = params;
  const resolvedShift = resolveShiftForDate(employee, log.workDate, shiftAssignments);

  // Build check-out ISO relative to original checkIn date (auto-roll overnight if checkOut <= checkIn)
  const { checkOutIso } = buildShiftIsoPair(
    log.workDate,
    new Date(log.checkInIso).toLocaleTimeString('en-GB', {
      timeZone: 'Asia/Karachi',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }),
    checkOutHHMM,
  );

  const computed = computeAttendanceMetrics({
    workDate: log.workDate,
    checkInIso: log.checkInIso,
    checkOutIso,
    expectedStartHHMM: resolvedShift.expectedStart,
    expectedEndHHMM: resolvedShift.expectedEnd,
    expectedShiftHours: resolvedShift.shiftHours,
    graceMinutes: settings.graceMinutes,
    earlyLeaveGraceMinutes: settings.earlyLeaveGraceMinutes ?? 10,
    overtimeGraceMinutes: settings.overtimeGraceMinutes ?? 20,
  });

  await updateDoc(doc(db, 'attendance_logs', log.id), {
    checkOutIso,
    workedMinutes: computed.workedMinutes,
    overtimeMinutes: computed.overtimeMinutes,
    overtimeStatus: computed.overtimeStatus,
    approvedOvertimeMinutes: 0,
    earlyLeaveMinutes: computed.earlyLeaveMinutes,
    attendanceFlag: 'resolved_manual',
    punchStatus: 'resolved_manual',
    resolvedBy: actor.uid,
    resolvedAt: new Date().toISOString(),
    resolutionNote: resolutionNote.slice(0, 300),
    status: computed.status,
    updatedAt: serverTimestamp(),
    updatedBy: actor.uid,
  });
  await writeAuditLog(
    'attendance.missing_resolved',
    'attendance_log',
    log.id,
    `Manually resolved missing check-out for ${log.employeeCode} (${log.workDate} -> ${checkOutHHMM})`,
    { resolutionNote },
  );
}

export async function overrideAttendancePolicy(params: {
  log: AttendanceLog;
  reason: string;
}): Promise<void> {
  const actor = currentActor();
  await updateDoc(doc(db, 'attendance_logs', params.log.id), {
    attendanceFlag: 'policy_waived',
    policyOverrideReason: params.reason.slice(0, 300),
    updatedAt: serverTimestamp(),
    updatedBy: actor.uid,
  });
  await writeAuditLog(
    'attendance.policy_override',
    'attendance_log',
    params.log.id,
    `Waived late/early policy flag for ${params.log.employeeCode} (${params.log.workDate}): ${params.reason}`,
  );
}

// ---------- Leave Types, Balances & Requests ----------
export async function fetchLeaveTypes(): Promise<LeaveType[]> {
  try {
    const q = query(collection(db, 'leave_types'), orderBy('code', 'asc'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LeaveType, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'leave_types');
  }
}

export async function fetchActiveLeaveTypesForPortal(): Promise<LeaveType[]> {
  try {
    const q = query(collection(db, 'leave_types'), where('isActive', '==', true), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LeaveType, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'leave_types');
  }
}

export async function seedDefaultLeaveTypes(): Promise<void> {
  const actor = currentActor();
  const defaults = [
    { id: 'lt_annual', code: 'ANNUAL', name: 'Annual Leave', isPaid: true, annualQuota: 14, accrualMode: 'annual_upfront' as const },
    { id: 'lt_sick', code: 'SICK', name: 'Sick Leave', isPaid: true, annualQuota: 8, accrualMode: 'annual_upfront' as const },
    { id: 'lt_casual', code: 'CASUAL', name: 'Casual Leave', isPaid: true, annualQuota: 10, accrualMode: 'annual_upfront' as const },
    { id: 'lt_unpaid', code: 'UNPAID', name: 'Unpaid Leave', isPaid: false, annualQuota: 0, accrualMode: 'none' as const },
  ];
  const batch = writeBatch(db);
  for (const t of defaults) {
    batch.set(doc(db, 'leave_types', t.id), {
      code: t.code,
      name: t.name,
      isPaid: t.isPaid,
      annualQuota: t.annualQuota,
      accrualMode: t.accrualMode,
      isActive: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
    });
  }
  await batch.commit();
  await writeAuditLog('leave_type.seeded', 'leave_type', 'defaults', 'Initialized default Annual, Sick, Casual, and Unpaid leave types');
}

export async function saveLeaveType(
  params: Omit<LeaveType, 'id' | 'createdAt' | 'updatedAt' | 'createdBy'> & { id?: string },
): Promise<void> {
  const actor = currentActor();
  const id = params.id || makeSafeDocId('lt', params.code.toLowerCase());
  const ref = doc(db, 'leave_types', id);
  if (params.id) {
    await updateDoc(ref, {
      code: params.code,
      name: params.name,
      isPaid: params.isPaid,
      annualQuota: Number(params.annualQuota),
      accrualMode: params.accrualMode,
      isActive: params.isActive,
      updatedAt: serverTimestamp(),
    });
  } else {
    await setDoc(ref, {
      code: params.code,
      name: params.name,
      isPaid: params.isPaid,
      annualQuota: Number(params.annualQuota),
      accrualMode: params.accrualMode,
      isActive: params.isActive,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
    });
  }
  await writeAuditLog(
    params.id ? 'leave_type.updated' : 'leave_type.created',
    'leave_type',
    id,
    `${params.isPaid ? 'Paid' : 'Unpaid'} leave type ${params.code} (${params.annualQuota}d/yr)`,
  );
}

export async function fetchLeaveBalances(year?: number): Promise<LeaveBalance[]> {
  try {
    const q = year
      ? query(collection(db, 'leave_balances'), where('year', '==', year), limit(400))
      : query(collection(db, 'leave_balances'), limit(400));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LeaveBalance, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'leave_balances');
  }
}

export async function upsertLeaveBalance(params: {
  employee: Employee;
  leaveType: LeaveType;
  year: number;
  allocated: number;
}): Promise<void> {
  const actor = currentActor();
  const id = makeSafeDocId('lb', `${params.employee.id}_${params.year}_${params.leaveType.code.toLowerCase()}`);
  const ref = doc(db, 'leave_balances', id);
  const snap = await getDoc(ref);
  if (snap.exists()) {
    await updateDoc(ref, {
      employeeCode: params.employee.code,
      employeeName: params.employee.fullName,
      leaveTypeCode: params.leaveType.code,
      allocated: Number(params.allocated),
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });
  } else {
    await setDoc(ref, {
      employeeId: params.employee.id,
      employeeCode: params.employee.code,
      employeeName: params.employee.fullName,
      year: params.year,
      leaveTypeId: params.leaveType.id,
      leaveTypeCode: params.leaveType.code,
      allocated: Number(params.allocated),
      used: 0,
      pending: 0,
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });
  }
  await writeAuditLog(
    'leave_balance.updated',
    'leave_balance',
    id,
    `Set ${params.employee.code} ${params.leaveType.code} (${params.year}) allocation to ${params.allocated}d`,
  );
}

export async function fetchLeaveRequests(): Promise<LeaveRequest[]> {
  try {
    const q = query(collection(db, 'leave_requests'), orderBy('startDate', 'desc'), limit(400));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LeaveRequest, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'leave_requests');
  }
}

export async function submitLeaveRequest(params: {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  isHalfDay: boolean;
  halfDaySlot?: HalfDaySlot;
  reason: string;
  isAdminAction?: boolean;
}): Promise<void> {
  const actor = currentActor();
  const totalDays = calculateLeaveDayCount(
    params.startDate,
    params.isHalfDay ? params.startDate : params.endDate,
    params.isHalfDay,
  );
  if (totalDays <= 0) {
    throw new Error('Invalid leave date range.');
  }
  const id = makeSafeDocId('lreq');
  await setDoc(doc(db, 'leave_requests', id), {
    employeeId: params.employeeId,
    employeeCode: params.employeeCode,
    employeeName: params.employeeName,
    leaveTypeId: params.leaveType.id,
    leaveTypeCode: params.leaveType.code,
    isPaid: params.leaveType.isPaid,
    startDate: params.startDate,
    endDate: params.isHalfDay ? params.startDate : params.endDate,
    totalDays,
    isHalfDay: params.isHalfDay,
    halfDaySlot: params.isHalfDay ? params.halfDaySlot || 'first_half' : '',
    reason: params.reason.slice(0, 400),
    status: 'pending',
    unpaidOverflowDays: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actor.uid,
  });
  if (params.isAdminAction) {
    await writeAuditLog(
      'leave.requested',
      'leave_request',
      id,
      `Logged ${params.leaveType.code} leave (${totalDays}d) for ${params.employeeCode} starting ${params.startDate}`,
    );
  }
}

export async function reviewLeaveRequest(params: {
  request: LeaveRequest;
  decision: 'approved' | 'rejected';
  allowUnpaidOverflow?: boolean;
  rejectionReason?: string;
  leaveType?: LeaveType;
}): Promise<void> {
  const actor = currentActor();
  const { request, decision, allowUnpaidOverflow, rejectionReason, leaveType } = params;
  const year = Number(request.startDate.slice(0, 4)) || new Date().getFullYear();
  const balId = makeSafeDocId(
    'lb',
    `${request.employeeId}_${year}_${request.leaveTypeCode.toLowerCase()}`,
  );
  const balRef = doc(db, 'leave_balances', balId);
  const batch = writeBatch(db);
  let unpaidOverflowDays = 0;

  if (decision === 'approved') {
    const balSnap = await getDoc(balRef);
    const allocated = balSnap.exists()
      ? Number(balSnap.data().allocated || 0)
      : Number(leaveType?.annualQuota || 0);
    const used = balSnap.exists() ? Number(balSnap.data().used || 0) : 0;
    const remaining = Math.max(0, allocated - used);

    if (request.isPaid && request.totalDays > remaining) {
      if (!allowUnpaidOverflow) {
        throw new Error(
          `Insufficient ${request.leaveTypeCode} balance (${remaining}d left, requested ${request.totalDays}d). Enable "Convert overflow to unpaid" to approve.`,
        );
      }
      unpaidOverflowDays = Math.round((request.totalDays - remaining) * 10) / 10;
    }

    const paidConsumed = request.isPaid ? Math.min(request.totalDays, remaining) : request.totalDays;
    if (balSnap.exists()) {
      batch.update(balRef, {
        used: Math.round((used + paidConsumed) * 10) / 10,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    } else {
      batch.set(balRef, {
        employeeId: request.employeeId,
        employeeCode: request.employeeCode,
        employeeName: request.employeeName,
        year,
        leaveTypeId: request.leaveTypeId,
        leaveTypeCode: request.leaveTypeCode,
        allocated,
        used: Math.round(paidConsumed * 10) / 10,
        pending: 0,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    }
  }

  batch.update(doc(db, 'leave_requests', request.id), {
    status: decision,
    unpaidOverflowDays,
    approvedBy: actor.uid,
    approvedAt: new Date().toISOString(),
    rejectionReason: decision === 'rejected' ? (rejectionReason || '').slice(0, 300) : '',
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
  await writeAuditLog(
    `leave.${decision}`,
    'leave_request',
    request.id,
    `${decision === 'approved' ? 'Approved' : 'Rejected'} ${request.leaveTypeCode} (${request.totalDays}d) for ${request.employeeCode}${unpaidOverflowDays > 0 ? ` · ${unpaidOverflowDays}d unpaid overflow` : ''}`,
  );
}

// ---------- Loans & Idempotent Repayments ----------
export async function fetchLoans(): Promise<Loan[]> {
  try {
    const q = query(collection(db, 'loans'), orderBy('disbursedAt', 'desc'), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Loan, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'loans');
  }
}

export async function fetchLoanRepayments(): Promise<LoanRepayment[]> {
  try {
    const q = query(collection(db, 'loan_repayments'), orderBy('recordedAt', 'desc'), limit(500));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LoanRepayment, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'loan_repayments');
  }
}

export async function saveLoan(params: {
  employee: Employee;
  principalAmount: number;
  monthlyInstallment: number;
  disbursedAt: string;
  status: LoanStatus;
  notes?: string;
  recordInLedger?: boolean;
  paymentMethod?: PaymentMethod;
}): Promise<void> {
  const actor = currentActor();
  const id = makeSafeDocId('loan');
  const batch = writeBatch(db);
  batch.set(doc(db, 'loans', id), {
    employeeId: params.employee.id,
    employeeCode: params.employee.code,
    employeeName: params.employee.fullName,
    principalAmount: Math.round(params.principalAmount),
    monthlyInstallment: Math.round(params.monthlyInstallment),
    disbursedAt: params.disbursedAt,
    status: params.status,
    approvedBy: params.status === 'active' ? actor.uid : '',
    approvedAt: params.status === 'active' ? new Date().toISOString() : '',
    notes: (params.notes || '').slice(0, 400),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actor.uid,
  });
  if (params.recordInLedger) {
    const ledId = makeSafeDocId('led');
    batch.set(doc(db, 'cash_ledger', ledId), {
      date: params.disbursedAt,
      direction: 'out',
      category: 'loan_advance',
      amount: Math.round(params.principalAmount),
      employeeId: params.employee.id,
      employeeCode: params.employee.code,
      employeeName: params.employee.fullName,
      paymentMethod: params.paymentMethod || 'bank_transfer',
      reference: `LOAN-${id.slice(-6).toUpperCase()}`,
      notes: `Loan disbursed (Rs. ${Math.round(params.monthlyInstallment)}/mo)`,
      payrollRunId: '',
      payrollItemId: '',
      createdAt: serverTimestamp(),
      createdBy: actor.uid,
    });
  }
  await batch.commit();
  await writeAuditLog(
    'loan.created',
    'loan',
    id,
    `Created loan PKR ${Math.round(params.principalAmount)} for ${params.employee.code} (${params.status})`,
  );
}

export async function updateLoanStatus(loan: Loan, status: LoanStatus): Promise<void> {
  const actor = currentActor();
  await updateDoc(doc(db, 'loans', loan.id), {
    status,
    ...(status === 'active' && !loan.approvedBy
      ? { approvedBy: actor.uid, approvedAt: new Date().toISOString() }
      : {}),
    updatedAt: serverTimestamp(),
  });
  await writeAuditLog(
    `loan.${status}`,
    'loan',
    loan.id,
    `Changed loan status for ${loan.employeeCode} to ${status}`,
  );
}

export async function recordManualLoanRepayment(params: {
  loan: Loan;
  existingRepayments: LoanRepayment[];
  amount: number;
  notes?: string;
  recordInLedger?: boolean;
  paymentMethod?: PaymentMethod;
  idempotencyKey?: string;
}): Promise<void> {
  const actor = currentActor();
  const requested = Math.round(params.amount);
  if (!Number.isFinite(requested) || requested <= 0) {
    throw new Error('Repayment amount must be greater than zero.');
  }
  const repId = params.idempotencyKey
    ? makeSafeDocId('lrep', params.idempotencyKey)
    : createIdempotencyKey('lrep');
  const idempotencyKey = params.idempotencyKey || repId;

  // Query live repayments for this loan to avoid stale UI double-submission races
  const liveRepSnap = await getDocs(
    query(collection(db, 'loan_repayments'), where('loanId', '==', params.loan.id), limit(200)),
  );
  const liveRepayments = liveRepSnap.docs.map((d) => ({
    id: d.id,
    ...(d.data() as Omit<LoanRepayment, 'id'>),
  }));

  let safeAmount = 0;
  let alreadyProcessed = false;

  await runTransaction(db, async (tx) => {
    const repRef = doc(db, 'loan_repayments', repId);
    const loanRef = doc(db, 'loans', params.loan.id);
    const [existingRep, loanSnap] = await Promise.all([tx.get(repRef), tx.get(loanRef)]);
    if (existingRep.exists()) {
      alreadyProcessed = true;
      return;
    }
    if (!loanSnap.exists()) {
      throw new Error('Loan record not found.');
    }
    const loanData = { id: loanSnap.id, ...(loanSnap.data() as Omit<Loan, 'id'>) };
    const { remainingBalance } = computeLoanRemainingBalance(loanData, liveRepayments);
    if (remainingBalance <= 0) {
      throw new Error('This loan is already fully settled.');
    }
    safeAmount = Math.min(requested, remainingBalance);

    tx.set(repRef, {
      loanId: params.loan.id,
      employeeId: params.loan.employeeId,
      employeeCode: params.loan.employeeCode,
      employeeName: params.loan.employeeName,
      payrollRunId: '',
      amount: safeAmount,
      source: 'manual_payment',
      idempotencyKey,
      recordedAt: new Date().toISOString(),
      notes: (params.notes || 'Manual repayment').slice(0, 300),
      createdAt: serverTimestamp(),
      createdBy: actor.uid,
    });
    if (remainingBalance - safeAmount <= 0) {
      tx.update(loanRef, {
        status: 'settled',
        updatedAt: serverTimestamp(),
      });
    }
    if (params.recordInLedger) {
      const ledId = makeSafeDocId('led', `rep_${repId}`);
      tx.set(doc(db, 'cash_ledger', ledId), {
        date: getTodayPktDate(),
        direction: 'in',
        category: 'loan_repayment',
        amount: safeAmount,
        employeeId: params.loan.employeeId,
        employeeCode: params.loan.employeeCode,
        employeeName: params.loan.employeeName,
        paymentMethod: params.paymentMethod || 'cash',
        reference: `REP-${repId.slice(-6).toUpperCase()}`,
        notes: (params.notes || 'Manual loan repayment').slice(0, 400),
        payrollRunId: '',
        payrollItemId: '',
        createdAt: serverTimestamp(),
        createdBy: actor.uid,
      });
    }
  });

  if (alreadyProcessed) return;

  await writeAuditLog(
    'loan.repayment_recorded',
    'loan_repayment',
    repId,
    `Recorded manual repayment PKR ${safeAmount} for ${params.loan.employeeCode}`,
  );
}

// ---------- Salary History ----------
export async function fetchSalaryHistory(employeeId?: string): Promise<EmployeeSalaryHistory[]> {
  try {
    const q = employeeId
      ? query(
          collection(db, 'employee_salary_history'),
          where('employeeId', '==', employeeId),
          orderBy('effectiveFrom', 'desc'),
          limit(50),
        )
      : query(
          collection(db, 'employee_salary_history'),
          orderBy('effectiveFrom', 'desc'),
          limit(200),
        );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<EmployeeSalaryHistory, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'employee_salary_history');
  }
}

export async function addSalaryRevision(params: {
  employee: Employee;
  monthlySalary: number;
  standardShiftHours: number;
  effectiveFrom: string;
  reason: string;
}): Promise<void> {
  const actor = currentActor();
  const id = makeSafeDocId('sal');
  const batch = writeBatch(db);
  batch.set(doc(db, 'employee_salary_history', id), {
    employeeId: params.employee.id,
    employeeCode: params.employee.code,
    employeeName: params.employee.fullName,
    monthlySalary: Math.round(params.monthlySalary),
    standardShiftHours: Number(params.standardShiftHours),
    effectiveFrom: params.effectiveFrom,
    effectiveTo: '',
    changedBy: actor.uid,
    changedByEmail: actor.email,
    reason: params.reason.slice(0, 300),
    createdAt: serverTimestamp(),
  });
  batch.update(doc(db, 'employees', params.employee.id), {
    baseMonthlySalary: Math.round(params.monthlySalary),
    dailyShiftHours: Number(params.standardShiftHours),
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
  await writeAuditLog(
    'employee.salary_revised',
    'employee_salary_history',
    id,
    `Revised ${params.employee.code} salary to PKR ${Math.round(params.monthlySalary)} (effective ${params.effectiveFrom})`,
  );
}

// ---------- Documents Vault (Metadata Only — No Blobs) ----------
export async function fetchEmployeeDocuments(employeeId?: string): Promise<EmployeeDocument[]> {
  try {
    const q = employeeId
      ? query(
          collection(db, 'employee_documents'),
          where('employeeId', '==', employeeId),
          limit(100),
        )
      : query(collection(db, 'employee_documents'), limit(300));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<EmployeeDocument, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'employee_documents');
  }
}

export async function addEmployeeDocument(params: {
  employee: Employee;
  docType: EmployeeDocument['docType'];
  title: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storagePath: string;
  downloadUrl?: string;
  notes?: string;
}): Promise<void> {
  const actor = currentActor();
  if (params.storagePath.includes('..') || !params.storagePath.startsWith('employee-documents/')) {
    throw new Error('Invalid storage path. Documents must be scoped under employee-documents/.');
  }
  if (!(ALLOWED_DOCUMENT_MIME_TYPES as readonly string[]).includes(params.mimeType)) {
    throw new Error('Only PDF, JPG, and PNG documents are allowed.');
  }
  const safeSize = Math.round(params.sizeBytes);
  if (!Number.isFinite(safeSize) || safeSize <= 0 || safeSize > MAX_DOCUMENT_BYTES) {
    throw new Error('Document size must be between 1 byte and 20 MB.');
  }
  if (params.downloadUrl && !isSafeHttpUrl(params.downloadUrl)) {
    throw new Error('Download URL must start with https:// or http://.');
  }
  const id = makeSafeDocId('doc');
  await setDoc(doc(db, 'employee_documents', id), {
    employeeId: params.employee.id,
    employeeCode: params.employee.code,
    employeeName: params.employee.fullName,
    docType: params.docType,
    title: params.title.slice(0, 120),
    fileName: params.fileName.slice(0, 160),
    mimeType: params.mimeType.slice(0, 100),
    sizeBytes: Math.max(0, Math.round(params.sizeBytes)),
    storagePath: params.storagePath.slice(0, 300),
    downloadUrl: params.downloadUrl || '',
    notes: (params.notes || '').slice(0, 400),
    uploadedBy: actor.uid,
    uploadedByEmail: actor.email,
    uploadedAt: new Date().toISOString(),
    createdAt: serverTimestamp(),
  });
  await writeAuditLog(
    'document.registered',
    'employee_document',
    id,
    `Added ${params.docType} document "${params.title}" for ${params.employee.code}`,
  );
}

export async function deleteEmployeeDocument(docItem: EmployeeDocument): Promise<void> {
  await deleteDoc(doc(db, 'employee_documents', docItem.id));
  await writeAuditLog(
    'document.deleted',
    'employee_document',
    docItem.id,
    `Removed document "${docItem.title}" from ${docItem.employeeCode}`,
  );
}

// ---------- Dashboard Alert Dismissals ----------
export async function fetchAlertDismissals(): Promise<AlertDismissal[]> {
  const actor = currentActor();
  try {
    const q = query(
      collection(db, 'alert_dismissals'),
      where('uid', '==', actor.uid),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AlertDismissal, 'id'>) }));
  } catch {
    return [];
  }
}

export async function snoozeAlert(alertKey: string, hours = 24): Promise<void> {
  const actor = currentActor();
  const id = makeSafeDocId('ald', `${actor.uid}_${alertKey}`);
  const ref = doc(db, 'alert_dismissals', id);
  const snoozedUntil = new Date(Date.now() + hours * 3600000).toISOString();
  const snap = await getDoc(ref);
  if (snap.exists()) {
    await updateDoc(ref, { snoozedUntil, updatedAt: serverTimestamp() });
  } else {
    await setDoc(ref, {
      uid: actor.uid,
      alertKey,
      snoozedUntil,
      updatedAt: serverTimestamp(),
    });
  }
}

// ---------- Employee Self Portal (/me) Extensions ----------
export async function fetchMyLeaveBalances(employeeId: string): Promise<LeaveBalance[]> {
  try {
    const q = query(
      collection(db, 'leave_balances'),
      where('employeeId', '==', employeeId),
      limit(30),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LeaveBalance, 'id'>) }));
  } catch {
    return [];
  }
}

export async function fetchMyLeaveRequests(employeeId: string): Promise<LeaveRequest[]> {
  try {
    const q = query(
      collection(db, 'leave_requests'),
      where('employeeId', '==', employeeId),
      limit(40),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<LeaveRequest, 'id'>) }))
      .sort((a, b) => b.startDate.localeCompare(a.startDate));
  } catch {
    return [];
  }
}

export async function cancelMyLeaveRequest(request: LeaveRequest): Promise<void> {
  if (request.status !== 'pending') {
    throw new Error('Only pending leave requests can be cancelled.');
  }
  await updateDoc(doc(db, 'leave_requests', request.id), {
    status: 'cancelled',
    updatedAt: serverTimestamp(),
  });
}

export async function fetchMyPublishedPayslips(employeeId: string): Promise<PayrollItem[]> {
  try {
    const q = query(
      collection(db, 'payroll_items'),
      where('employeeId', '==', employeeId),
      where('publishedToEmployee', '==', true),
      limit(24),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<PayrollItem, 'id'>) }))
      .sort((a, b) => b.period.localeCompare(a.period));
  } catch {
    return [];
  }
}

// ---------- Admin/HR Full JSON Backup Snapshot ----------
export function buildJsonBackupSnapshot(data: {
  settings: CompanySettings;
  employees: Employee[];
  shiftAssignments: ShiftAssignment[];
  attendanceLogs: AttendanceLog[];
  holidays: Holiday[];
  leaveTypes: LeaveType[];
  leaveBalances: LeaveBalance[];
  leaveRequests: LeaveRequest[];
  loans: Loan[];
  loanRepayments: LoanRepayment[];
  adjustments: PayrollAdjustment[];
  payrollRuns: PayrollRun[];
  payrollItems: PayrollItem[];
  ledgerEntries: CashLedgerEntry[];
  salaryHistory: EmployeeSalaryHistory[];
  employeeDocuments: EmployeeDocument[];
}) {
  return {
    exportedAt: new Date().toISOString(),
    app: 'PayLedger HR',
    timezone: 'Asia/Karachi',
    schemaVersion: 2,
    counts: {
      employees: data.employees.length,
      attendanceLogs: data.attendanceLogs.length,
      holidays: data.holidays.length,
      leaveRequests: data.leaveRequests.length,
      loans: data.loans.length,
      loanRepayments: data.loanRepayments.length,
      payrollRuns: data.payrollRuns.length,
      payrollItems: data.payrollItems.length,
      ledgerEntries: data.ledgerEntries.length,
      salaryHistory: data.salaryHistory.length,
      employeeDocuments: data.employeeDocuments.length,
    },
    data,
  };
}

// =========================================================================
// Part 2 Modules: FnF Settlements, Break Tracking, Correction Requests,
// Payroll Locks & Arrears, Split Payouts, Statutory Rules, Multi-Admin Roles
// =========================================================================

// ---------- 1. Exit Workflow & Full & Final (FnF) Settlements ----------
export async function fetchFnfSettlements(): Promise<FnfSettlement[]> {
  try {
    const q = query(collection(db, 'fnf_settlements'), orderBy('exitDate', 'desc'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FnfSettlement, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'fnf_settlements');
  }
}

export async function createOrUpdateFnfSettlement(params: {
  id?: string;
  employee: Employee;
  employmentStatus: Exclude<EmploymentStatus, 'active'>;
  exitDate: string;
  exitReason: string;
  unusedPaidLeaveDays: number;
  approvedOvertimeMinutes: number;
  pendingLoanDeduction: number;
  manualAdjustments: number;
  notes?: string;
}): Promise<string> {
  const actor = currentActor();
  const id = params.id || makeSafeDocId('fnf', `${params.employee.code.toLowerCase()}_${params.exitDate}`);
  const calc = calculateFnfSettlement({
    monthlySalary: params.employee.baseMonthlySalary,
    standardShiftHours: params.employee.dailyShiftHours || 10,
    joinDate: params.employee.joinDate,
    exitDate: params.exitDate,
    unusedPaidLeaveDays: params.unusedPaidLeaveDays,
    approvedOvertimeMinutes: params.approvedOvertimeMinutes,
    pendingLoanDeduction: params.pendingLoanDeduction,
    manualAdjustments: params.manualAdjustments,
  });
  const batch = writeBatch(db);
  const ref = doc(db, 'fnf_settlements', id);
  const existing = await getDoc(ref);
  if (existing.exists()) {
    batch.update(ref, {
      proratedSalary: calc.proratedSalary,
      leaveEncashment: calc.leaveEncashment,
      overtimeDue: calc.overtimeDue,
      pendingLoanDeduction: calc.pendingLoanDeduction,
      manualAdjustments: calc.manualAdjustments,
      netSettlement: calc.netSettlement,
      notes: (params.notes || '').slice(0, 500),
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(ref, {
      employeeId: params.employee.id,
      employeeCode: params.employee.code,
      employeeName: params.employee.fullName,
      exitDate: params.exitDate,
      proratedSalary: calc.proratedSalary,
      leaveEncashment: calc.leaveEncashment,
      overtimeDue: calc.overtimeDue,
      pendingLoanDeduction: calc.pendingLoanDeduction,
      manualAdjustments: calc.manualAdjustments,
      netSettlement: calc.netSettlement,
      status: 'draft' as FnfStatus,
      notes: (params.notes || '').slice(0, 500),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
    });
  }
  await batch.commit();
  await writeAuditLog(
    existing.exists() ? 'fnf.updated' : 'fnf.created',
    'fnf_settlement',
    id,
    `Draft FnF for ${params.employee.code} (exit ${params.exitDate}, net PKR ${calc.netSettlement})`,
  );
  return id;
}

export async function updateEmployeeExitStatus(params: {
  employee: Employee;
  employmentStatus: Exclude<EmploymentStatus, 'active'>;
  exitDate: string;
  exitReason: string;
}): Promise<void> {
  const actor = currentActor();
  const status =
    params.employmentStatus === 'notice_period' ? ('active' as const) : ('left' as const);
  await updateDoc(doc(db, 'employees', params.employee.id), {
    employmentStatus: params.employmentStatus,
    status,
    exitDate: params.exitDate,
    leftDate: status === 'left' ? params.exitDate : params.employee.leftDate || '',
    exitReason: params.exitReason.slice(0, 400),
    updatedAt: serverTimestamp(),
  });
  await writeAuditLog(
    'employee.exit_updated',
    'employee',
    params.employee.id,
    `Marked ${params.employee.code} as ${params.employmentStatus} (exit ${params.exitDate}) by ${actor.email}`,
  );
}

export async function updateFnfStatus(
  settlement: FnfSettlement,
  status: FnfStatus,
  recordInLedger?: { paymentMethod: PaymentMethod; reference?: string },
): Promise<void> {
  const actor = currentActor();
  const batch = writeBatch(db);
  batch.update(doc(db, 'fnf_settlements', settlement.id), {
    status,
    ...(status === 'approved' ? { approvedBy: actor.uid } : {}),
    ...(status === 'paid' ? { settledAt: new Date().toISOString() } : {}),
    updatedAt: serverTimestamp(),
  });
  if (status === 'paid' && recordInLedger && settlement.netSettlement > 0) {
    const ledId = makeSafeDocId('led', `fnf_${settlement.employeeCode.toLowerCase()}`);
    batch.set(doc(db, 'cash_ledger', ledId), {
      date: getTodayPktDate(),
      direction: 'out',
      category: 'salary',
      amount: Math.round(settlement.netSettlement),
      employeeId: settlement.employeeId,
      employeeCode: settlement.employeeCode,
      employeeName: settlement.employeeName,
      paymentMethod: recordInLedger.paymentMethod,
      reference: recordInLedger.reference || `FNF-${settlement.employeeCode}`,
      notes: `Full & Final settlement payout (exit ${settlement.exitDate})`,
      payrollRunId: '',
      payrollItemId: '',
      createdAt: serverTimestamp(),
      createdBy: actor.uid,
    });
  }
  await batch.commit();
  await writeAuditLog(
    `fnf.${status}`,
    'fnf_settlement',
    settlement.id,
    `Updated FnF status for ${settlement.employeeCode} to ${status} (net PKR ${settlement.netSettlement})`,
  );
}

// ---------- 2. Break Time Tracking ----------
export async function fetchAttendanceBreaks(period?: string): Promise<AttendanceBreak[]> {
  try {
    const q = period
      ? query(
          collection(db, 'attendance_breaks'),
          where('workDate', '>=', `${period}-01`),
          where('workDate', '<=', `${period}-31`),
          orderBy('workDate', 'desc'),
          limit(500),
        )
      : query(collection(db, 'attendance_breaks'), orderBy('workDate', 'desc'), limit(300));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AttendanceBreak, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'attendance_breaks');
  }
}

export async function fetchMyBreaksForDate(
  employeeId: string,
  workDate: string,
): Promise<AttendanceBreak[]> {
  try {
    const q = query(
      collection(db, 'attendance_breaks'),
      where('employeeId', '==', employeeId),
      where('workDate', '==', workDate),
      limit(20),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<AttendanceBreak, 'id'>) }))
      .sort((a, b) => a.breakStartAt.localeCompare(b.breakStartAt));
  } catch {
    return [];
  }
}

export async function startEmployeeBreak(params: {
  selfProfile: EmployeeSelfProfile;
  attendanceLogId: string;
  breakType: BreakType;
  isPaid?: boolean;
}): Promise<AttendanceBreak> {
  const actor = currentActor();
  const workDate = getTodayPktDate();
  const id = makeSafeDocId('brk');
  const nowIso = new Date().toISOString();
  const payload = {
    attendanceLogId: params.attendanceLogId,
    employeeId: params.selfProfile.employeeId,
    employeeCode: params.selfProfile.code,
    workDate,
    breakStartAt: nowIso,
    breakEndAt: '',
    breakType: params.breakType,
    isPaid: Boolean(params.isPaid),
    durationMinutes: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy: actor.uid,
  };
  await setDoc(doc(db, 'attendance_breaks', id), payload);
  return { id, ...payload, createdAt: undefined, updatedAt: undefined };
}

export async function endEmployeeBreak(breakItem: AttendanceBreak): Promise<AttendanceBreak> {
  const actor = currentActor();
  const nowIso = new Date().toISOString();
  const startMs = new Date(breakItem.breakStartAt).getTime();
  const endMs = new Date(nowIso).getTime();
  const durationMinutes = Math.max(0, Math.min(720, Math.round((endMs - startMs) / 60000)));
  await updateDoc(doc(db, 'attendance_breaks', breakItem.id), {
    breakEndAt: nowIso,
    durationMinutes,
    updatedAt: serverTimestamp(),
    updatedBy: actor.uid,
  });
  return { ...breakItem, breakEndAt: nowIso, durationMinutes };
}

// ---------- 3. Employee Attendance Correction Requests ----------
export async function fetchCorrectionRequests(): Promise<AttendanceCorrectionRequest[]> {
  try {
    const q = query(
      collection(db, 'attendance_correction_requests'),
      orderBy('requestDate', 'desc'),
      limit(200),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<AttendanceCorrectionRequest, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'attendance_correction_requests');
  }
}

export async function fetchMyCorrectionRequests(
  employeeId: string,
): Promise<AttendanceCorrectionRequest[]> {
  try {
    const q = query(
      collection(db, 'attendance_correction_requests'),
      where('employeeId', '==', employeeId),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<AttendanceCorrectionRequest, 'id'>) }))
      .sort((a, b) => b.requestDate.localeCompare(a.requestDate));
  } catch {
    return [];
  }
}

export async function submitCorrectionRequest(params: {
  selfProfile: EmployeeSelfProfile;
  attendanceLogId?: string;
  requestDate: string;
  requestedCheckIn: string;
  requestedCheckOut: string;
  reason: string;
}): Promise<void> {
  const actor = currentActor();
  const period = params.requestDate.slice(0, 7);
  const lockSnap = await getDoc(doc(db, 'payroll_locks', period));
  if (lockSnap.exists()) {
    throw new Error(`Payroll period ${period} is locked. Attendance corrections are blocked.`);
  }
  const id = makeSafeDocId('cor');
  await setDoc(doc(db, 'attendance_correction_requests', id), {
    employeeId: params.selfProfile.employeeId,
    employeeCode: params.selfProfile.code,
    employeeName: params.selfProfile.fullName,
    attendanceLogId: params.attendanceLogId || '',
    requestDate: params.requestDate,
    requestedCheckIn: params.requestedCheckIn,
    requestedCheckOut: params.requestedCheckOut,
    reason: params.reason.slice(0, 400),
    status: 'pending',
    reviewedBy: '',
    reviewedAt: '',
    reviewNote: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actor.uid,
  });
}

export async function reviewCorrectionRequest(params: {
  request: AttendanceCorrectionRequest;
  decision: 'approved' | 'rejected';
  reviewNote: string;
  employee: Employee;
  shiftAssignments: ShiftAssignment[];
  settings: CompanySettings;
}): Promise<void> {
  const actor = currentActor();
  const { request, decision, reviewNote, employee, shiftAssignments, settings } = params;
  const period = request.requestDate.slice(0, 7);

  await runTransaction(db, async (tx) => {
    const reqRef = doc(db, 'attendance_correction_requests', request.id);
    const reqSnap = await tx.get(reqRef);
    if (!reqSnap.exists()) throw new Error('Correction request not found.');
    if (reqSnap.data().status !== 'pending') {
      throw new Error('This correction request has already been reviewed.');
    }

    if (decision === 'approved') {
      const lockSnap = await tx.get(doc(db, 'payroll_locks', period));
      if (lockSnap.exists()) {
        throw new Error(`Cannot approve correction: payroll period ${period} is locked.`);
      }
      const logId =
        request.attendanceLogId || makeSafeDocId('att', `${request.employeeId}_${request.requestDate}`);
      const logRef = doc(db, 'attendance_logs', logId);
      const logSnap = await tx.get(logRef);
      const resolvedShift = resolveShiftForDate(employee, request.requestDate, shiftAssignments);
      const { checkInIso, checkOutIso } = buildShiftIsoPair(
        request.requestDate,
        request.requestedCheckIn,
        request.requestedCheckOut,
      );
      const computed = computeAttendanceMetrics({
        workDate: request.requestDate,
        checkInIso,
        checkOutIso,
        expectedStartHHMM: resolvedShift.expectedStart,
        expectedEndHHMM: resolvedShift.expectedEnd,
        expectedShiftHours: resolvedShift.shiftHours,
        graceMinutes: settings.graceMinutes,
        earlyLeaveGraceMinutes: settings.earlyLeaveGraceMinutes ?? 10,
        overtimeGraceMinutes: settings.overtimeGraceMinutes ?? 20,
      });
      const logPatch = {
        employeeId: employee.id,
        employeeCode: employee.code,
        employeeName: employee.fullName,
        workDate: request.requestDate,
        checkInIso,
        checkOutIso,
        workedMinutes: computed.workedMinutes,
        expectedShiftMinutes: computed.expectedShiftMinutes,
        overtimeMinutes: computed.overtimeMinutes,
        approvedOvertimeMinutes: 0,
        overtimeStatus: computed.overtimeStatus,
        lateMinutes: computed.lateMinutes,
        earlyLeaveMinutes: computed.earlyLeaveMinutes,
        attendanceFlag: 'resolved_manual' as const,
        punchStatus: 'resolved_manual' as const,
        resolvedBy: actor.uid,
        resolvedAt: new Date().toISOString(),
        resolutionNote: `Correction approved: ${(reviewNote || request.reason).slice(0, 250)}`,
        status: computed.status,
        shiftLabel: resolvedShift.shiftLabel,
        source: 'manual' as const,
        notes: `Employee correction request #${request.id.slice(-6)}`,
        isHoliday: false,
        holidayTitle: '',
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      };
      if (logSnap.exists()) {
        tx.update(logRef, logPatch);
      } else {
        tx.set(logRef, { ...logPatch, createdAt: serverTimestamp() });
      }
    }

    tx.update(reqRef, {
      status: decision,
      reviewedBy: actor.uid,
      reviewedAt: new Date().toISOString(),
      reviewNote: reviewNote.slice(0, 300),
      updatedAt: serverTimestamp(),
    });
  });

  await writeAuditLog(
    `attendance_correction.${decision}`,
    'attendance_correction_request',
    request.id,
    `${decision === 'approved' ? 'Approved' : 'Rejected'} correction for ${request.employeeCode} (${request.requestDate})`,
    { reviewNote },
  );
}

// ---------- 4. Payroll Lock & Reversal Protection ----------
export async function fetchPayrollLocks(): Promise<PayrollLock[]> {
  try {
    const q = query(collection(db, 'payroll_locks'), limit(120));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PayrollLock);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'payroll_locks');
  }
}

export async function approvePayrollRun(run: PayrollRun): Promise<void> {
  if (run.status === 'paid_locked') {
    throw new Error('This payroll run is permanently locked.');
  }
  await updateDoc(doc(db, 'payroll_runs', run.id), {
    status: 'approved',
    updatedAt: serverTimestamp(),
  });
  await writeAuditLog(
    'payroll.approved',
    'payroll_run',
    run.id,
    `Approved ${run.period} payroll run for payout & locking`,
  );
}

export async function lockPayrollRun(run: PayrollRun): Promise<void> {
  const actor = currentActor();
  const nowIso = new Date().toISOString();
  let newlyLocked = false;

  await runTransaction(db, async (tx) => {
    const lockRef = doc(db, 'payroll_locks', run.period);
    const runRef = doc(db, 'payroll_runs', run.id);
    const [lockSnap, runSnap] = await Promise.all([tx.get(lockRef), tx.get(runRef)]);
    if (lockSnap.exists() || (runSnap.exists() && runSnap.data().status === 'paid_locked')) {
      return;
    }
    if (!runSnap.exists()) {
      throw new Error('Payroll run not found.');
    }
    newlyLocked = true;
    tx.set(lockRef, {
      period: run.period,
      runId: run.id,
      lockedAt: nowIso,
      lockedBy: actor.uid,
    });
    tx.update(runRef, {
      status: 'paid_locked',
      lockedAt: nowIso,
      lockedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
  });

  if (!newlyLocked) return;

  await writeAuditLog(
    'payroll.locked',
    'payroll_run',
    run.id,
    `Locked payroll period ${run.period} (paid_locked) — edits blocked, use arrears in next month`,
  );
}

export async function addPayrollArrear(params: {
  employee: Employee;
  targetPeriod: string;
  sourcePeriod: string;
  amount: number;
  category: 'allowance' | 'bonus' | 'deduction';
  reason: string;
}): Promise<void> {
  await addAdjustment({
    employee: params.employee,
    period: params.targetPeriod,
    category: params.category,
    subType: `Arrear (${params.sourcePeriod})`,
    amount: params.amount,
    reason: params.reason,
    isArrear: true,
    sourcePeriod: params.sourcePeriod,
  });
}

// ---------- 5. Partial Payments & Split Salary Payouts ----------
export async function fetchPayrollPayouts(): Promise<PayrollPayout[]> {
  try {
    const q = query(collection(db, 'payroll_payouts'), orderBy('paidAt', 'desc'), limit(500));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PayrollPayout, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'payroll_payouts');
  }
}

export async function recordSplitPayrollPayout(params: {
  item: PayrollItem;
  run: PayrollRun;
  existingPayouts: PayrollPayout[];
  amount: number;
  paymentMethod: PaymentMethod;
  referenceNo?: string;
  notes?: string;
  routeExcessAsLoan?: boolean;
  idempotencyKey?: string;
}): Promise<{ excessRoutedToLoan: number }> {
  const actor = currentActor();
  const safeAmount = Math.round(params.amount);
  if (!Number.isFinite(safeAmount) || safeAmount <= 0) {
    throw new Error('Payout amount must be greater than zero.');
  }

  const payoutId = params.idempotencyKey
    ? makeSafeDocId('pay', params.idempotencyKey)
    : createIdempotencyKey('pay');
  const idempotencyKey = params.idempotencyKey || payoutId;
  const ledId = makeSafeDocId('led', `pay_${payoutId}`);
  const nowIso = new Date().toISOString();

  // Read live item payouts outside tx for cross-check, and re-read authoritative item inside tx
  const livePayoutSnap = await getDocs(
    query(collection(db, 'payroll_payouts'), where('payrollItemId', '==', params.item.id), limit(100)),
  );
  const livePayouts = livePayoutSnap.docs.map((d) => ({
    id: d.id,
    ...(d.data() as Omit<PayrollPayout, 'id'>),
  }));

  let salaryPortion = 0;
  let excess = 0;
  let alreadyProcessed = false;

  await runTransaction(db, async (tx) => {
    const payoutRef = doc(db, 'payroll_payouts', payoutId);
    const itemRef = doc(db, 'payroll_items', params.item.id);
    const [existingPaySnap, itemSnap] = await Promise.all([tx.get(payoutRef), tx.get(itemRef)]);
    if (existingPaySnap.exists()) {
      alreadyProcessed = true;
      return;
    }
    if (!itemSnap.exists()) {
      throw new Error('Payroll item not found.');
    }
    const netPayable = Math.max(0, Math.round(Number(itemSnap.data().netPayable || 0)));
    const storedPaid = Math.max(0, Math.round(Number(itemSnap.data().paidAmount || 0)));
    const ledgerPaid = livePayouts.reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const effectivePaid = Math.max(storedPaid, ledgerPaid);
    const dueAmount = Math.max(0, netPayable - effectivePaid);

    excess = Math.max(0, safeAmount - dueAmount);
    if (excess > 0 && !params.routeExcessAsLoan) {
      throw new Error(
        `Overpayment blocked: PKR ${safeAmount} exceeds remaining due PKR ${dueAmount}. Enable "Route excess as loan advance" if intended.`,
      );
    }

    salaryPortion = safeAmount - excess;
    if (salaryPortion > 0) {
      tx.set(payoutRef, {
        payrollItemId: params.item.id,
        runId: params.run.id,
        period: params.item.period,
        employeeId: params.item.employeeId,
        employeeCode: params.item.employeeCode,
        employeeName: params.item.employeeName,
        amount: salaryPortion,
        paymentMethod: params.paymentMethod,
        referenceNo: (params.referenceNo || '').slice(0, 100),
        paidAt: nowIso,
        recordedBy: actor.uid,
        notes: (params.notes || '').slice(0, 300),
        ledgerEntryId: ledId,
        idempotencyKey,
        createdAt: serverTimestamp(),
      });

      tx.set(doc(db, 'cash_ledger', ledId), {
        date: getTodayPktDate(),
        direction: 'out',
        category: 'salary',
        amount: salaryPortion,
        employeeId: params.item.employeeId,
        employeeCode: params.item.employeeCode,
        employeeName: params.item.employeeName,
        paymentMethod: params.paymentMethod,
        reference: params.referenceNo || `PAY-${params.item.period}-${params.item.employeeCode}`,
        notes: `Split payout for ${params.item.period}${params.notes ? ` · ${params.notes}` : ''}`.slice(0, 400),
        payrollRunId: params.run.id,
        payrollItemId: params.item.id,
        createdAt: serverTimestamp(),
        createdBy: actor.uid,
      });

      const nextSummary = derivePayoutSummary(netPayable, [
        { amount: effectivePaid },
        { amount: salaryPortion },
      ]);
      tx.update(itemRef, {
        paidAmount: nextSummary.paidAmount,
        dueAmount: nextSummary.dueAmount,
        payoutStatus: nextSummary.payoutStatus,
        paidAt: nextSummary.payoutStatus === 'paid' ? nowIso : params.item.paidAt || nowIso,
        ledgerEntryId: ledId,
        updatedAt: serverTimestamp(),
      });
    }

    if (excess > 0 && params.routeExcessAsLoan) {
      const loanId = makeSafeDocId('loan', `ovp_${payoutId}`);
      const excessLedId = makeSafeDocId('led', `adv_${payoutId}`);
      tx.set(doc(db, 'loans', loanId), {
        employeeId: params.item.employeeId,
        employeeCode: params.item.employeeCode,
        employeeName: params.item.employeeName,
        principalAmount: excess,
        monthlyInstallment: excess,
        disbursedAt: getTodayPktDate(),
        status: 'active',
        approvedBy: actor.uid,
        approvedAt: nowIso,
        notes: `Auto-routed overpayment from ${params.item.period} salary payout`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
      });
      tx.set(doc(db, 'cash_ledger', excessLedId), {
        date: getTodayPktDate(),
        direction: 'out',
        category: 'loan_advance',
        amount: excess,
        employeeId: params.item.employeeId,
        employeeCode: params.item.employeeCode,
        employeeName: params.item.employeeName,
        paymentMethod: params.paymentMethod,
        reference: params.referenceNo || `ADV-${params.item.period}-${params.item.employeeCode}`,
        notes: `Overpayment routed as loan advance from ${params.item.period}`,
        payrollRunId: params.run.id,
        payrollItemId: params.item.id,
        createdAt: serverTimestamp(),
        createdBy: actor.uid,
      });
    }
  });

  if (alreadyProcessed) {
    return { excessRoutedToLoan: 0 };
  }

  await writeAuditLog(
    'payroll.split_payout',
    'payroll_item',
    params.item.id,
    `Recorded PKR ${salaryPortion} split payout for ${params.item.employeeCode} (${params.item.period}) via ${params.paymentMethod}${excess > 0 ? ` + PKR ${excess} routed as loan` : ''}`,
  );
  return { excessRoutedToLoan: excess };
}

// ---------- 6. Optional Statutory Deductions (OFF by default) ----------
export async function fetchStatutoryRules(): Promise<StatutoryDeductionRule[]> {
  try {
    const q = query(collection(db, 'statutory_deduction_rules'), limit(40));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<StatutoryDeductionRule, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'statutory_deduction_rules');
  }
}

export async function seedDefaultStatutoryRules(): Promise<void> {
  const actor = currentActor();
  const defaults: Array<{
    id: string;
    code: StatutoryCode;
    label: string;
    calcMode: StatutoryCalcMode;
    value: number;
    minSalaryThreshold: number;
  }> = [
    { id: 'stat_tax', code: 'tax', label: 'Income Tax (Withholding)', calcMode: 'percent_of_basic', value: 0, minSalaryThreshold: 50000 },
    { id: 'stat_eobi', code: 'eobi', label: 'EOBI Contribution', calcMode: 'fixed', value: 370, minSalaryThreshold: 0 },
    { id: 'stat_pf', code: 'provident_fund', label: 'Provident Fund', calcMode: 'percent_of_basic', value: 5, minSalaryThreshold: 0 },
  ];
  const batch = writeBatch(db);
  const today = getTodayPktDate();
  for (const r of defaults) {
    batch.set(doc(db, 'statutory_deduction_rules', r.id), {
      code: r.code,
      label: r.label,
      isEnabled: false,
      calcMode: r.calcMode,
      value: r.value,
      minSalaryThreshold: r.minSalaryThreshold,
      effectiveFrom: today,
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });
  }
  await batch.commit();
  await writeAuditLog(
    'statutory.seeded',
    'statutory_deduction_rules',
    'defaults',
    'Initialized optional statutory deduction rules (all OFF by default)',
  );
}

export async function saveStatutoryRule(params: {
  id?: string;
  code: StatutoryCode;
  label: string;
  isEnabled: boolean;
  calcMode: StatutoryCalcMode;
  value: number;
  minSalaryThreshold: number;
  effectiveFrom: string;
}): Promise<void> {
  const actor = currentActor();
  const id = params.id || makeSafeDocId('stat', params.code);
  const ref = doc(db, 'statutory_deduction_rules', id);
  const existing = await getDoc(ref);
  const payload = {
    code: params.code,
    label: params.label.slice(0, 80),
    isEnabled: Boolean(params.isEnabled),
    calcMode: params.calcMode,
    value: Math.max(0, Number(params.value)),
    minSalaryThreshold: Math.max(0, Number(params.minSalaryThreshold)),
    effectiveFrom: params.effectiveFrom,
    updatedAt: serverTimestamp(),
    updatedBy: actor.uid,
  };
  if (existing.exists()) {
    await updateDoc(ref, payload);
  } else {
    await setDoc(ref, payload);
  }
  await writeAuditLog(
    'statutory.updated',
    'statutory_deduction_rules',
    id,
    `${params.isEnabled ? 'Enabled' : 'Disabled'} ${params.label} (${params.calcMode}: ${params.value})`,
  );
}

// ---------- 7. Multi-Admin Role Management (Owner / super_admin only) ----------
export async function fetchAdminProfiles(): Promise<UserProfile[]> {
  try {
    const q = query(collection(db, 'profiles'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      uid: d.id,
      ...(d.data() as Omit<UserProfile, 'uid'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'profiles');
  }
}

export async function upsertAdminRole(params: {
  uid: string;
  email: string;
  displayName: string;
  role: StaffRole;
}): Promise<void> {
  const uid = params.uid.trim();
  const ref = doc(db, 'profiles', uid);
  const existing = await getDoc(ref);
  if (existing.exists()) {
    await updateDoc(ref, {
      email: params.email.trim().toLowerCase(),
      displayName: params.displayName.trim(),
      role: params.role,
      updatedAt: serverTimestamp(),
    });
  } else {
    await setDoc(ref, {
      uid,
      email: params.email.trim().toLowerCase(),
      displayName: params.displayName.trim(),
      role: params.role,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  await writeAuditLog(
    'role.updated',
    'profile',
    uid,
    `Assigned role "${params.role}" to ${params.email}`,
  );
}

export async function removeAdminRole(uid: string, email: string): Promise<void> {
  await deleteDoc(doc(db, 'profiles', uid));
  await writeAuditLog(
    'role.removed',
    'profile',
    uid,
    `Removed staff dashboard access for ${email}`,
  );
}

// ---------- 8. Multi-Identifier Auth & Dynamic Firestore RBAC ----------
function mapAuthErrorToUserMessage(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: unknown }).code)
      : '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-email':
      return GENERIC_INVALID_CREDENTIALS;
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a few minutes and try again.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Contact your workspace administrator.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled yet in Firebase Console.';
    case 'auth/configuration-not-found':
      return 'Firebase Authentication is not enabled yet for this project. Enable it in Firebase Console → Authentication.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized for sign-in. Add it under Firebase Console → Authentication → Settings → Authorized domains.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password is too weak. Use at least 8 characters with mixed case and numbers.';
    case 'auth/network-request-failed':
      return 'Network error. Please check your internet connection and try again.';
    default:
      return GENERIC_INVALID_CREDENTIALS;
  }
}

export async function resolveIdentifierToEmail(rawIdentifier: string): Promise<string> {
  const trimmed = rawIdentifier.trim();
  if (!trimmed) throw new Error(GENERIC_INVALID_CREDENTIALS);
  if (trimmed.includes('@')) {
    return trimmed.toLowerCase();
  }

  let docKey: string;
  if (looksLikePhone(trimmed)) {
    const normalizedPhone = normalizePhoneE164(trimmed);
    if (!normalizedPhone) throw new Error(GENERIC_INVALID_CREDENTIALS);
    docKey = identifierDocId('phone', normalizedPhone);
  } else {
    const username = normalizeUsername(trimmed);
    if (!/^[a-z0-9_]{3,32}$/.test(username)) {
      throw new Error(GENERIC_INVALID_CREDENTIALS);
    }
    docKey = identifierDocId('username', username);
  }

  try {
    const snap = await getDoc(doc(db, 'auth_identifiers', docKey));
    if (!snap.exists()) {
      throw new Error(GENERIC_INVALID_CREDENTIALS);
    }
    const data = snap.data();
    if (typeof data?.email !== 'string' || !data.email.includes('@')) {
      throw new Error(GENERIC_INVALID_CREDENTIALS);
    }
    return data.email.trim().toLowerCase();
  } catch {
    throw new Error(GENERIC_INVALID_CREDENTIALS);
  }
}

export async function signInWithIdentifier(
  rawIdentifier: string,
  password: string,
): Promise<void> {
  const email = await resolveIdentifierToEmail(rawIdentifier);
  try {
    await signInWithEmailPassword(email, password);
  } catch (err) {
    throw new Error(mapAuthErrorToUserMessage(err));
  }
}

export async function signUpWithEmailAndProfile(params: {
  fullName: string;
  username: string;
  phone: string;
  email: string;
  password: string;
}): Promise<void> {
  const fullName = params.fullName.trim();
  const username = normalizeUsername(params.username);
  const phone = normalizePhoneE164(params.phone);
  const email = params.email.trim().toLowerCase();

  if (!phone) {
    throw new Error('Enter a valid phone number (e.g. 03001234567 or +923001234567).');
  }
  const userKey = identifierDocId('username', username);
  const phoneKey = identifierDocId('phone', phone);

  // Pre-check uniqueness before creating the Auth user
  try {
    const [existingUserId, existingPhoneId] = await Promise.all([
      getDoc(doc(db, 'auth_identifiers', userKey)),
      getDoc(doc(db, 'auth_identifiers', phoneKey)),
    ]);
    if (existingUserId.exists()) {
      throw new Error('This username is already taken. Please choose another.');
    }
    if (existingPhoneId.exists()) {
      throw new Error('This phone number is already registered.');
    }
  } catch (err) {
    if (err instanceof Error && (err.message.includes('already taken') || err.message.includes('already registered'))) {
      throw err;
    }
  }

  let createdUser;
  try {
    const cred = await signUpWithEmailPassword(email, params.password);
    createdUser = cred.user;
  } catch (err) {
    throw new Error(mapAuthErrorToUserMessage(err));
  }

  try {
    await updateAuthDisplayName(createdUser, fullName);
  } catch {
    // Non-fatal
  }

  // Atomically claim username, phone, and create users/{uid} with locked employee + pending_approval defaults
  try {
    await runTransaction(db, async (tx) => {
      const userIdRef = doc(db, 'auth_identifiers', userKey);
      const phoneIdRef = doc(db, 'auth_identifiers', phoneKey);
      const userDocRef = doc(db, 'users', createdUser.uid);

      const [uSnap, pSnap] = await Promise.all([tx.get(userIdRef), tx.get(phoneIdRef)]);
      if (uSnap.exists()) {
        throw new Error('This username is already taken. Please choose another.');
      }
      if (pSnap.exists()) {
        throw new Error('This phone number is already registered.');
      }

      tx.set(userIdRef, {
        type: 'username',
        identifier: username,
        email,
        uid: createdUser.uid,
        createdAt: serverTimestamp(),
      });
      tx.set(phoneIdRef, {
        type: 'phone',
        identifier: phone,
        email,
        uid: createdUser.uid,
        createdAt: serverTimestamp(),
      });
      tx.set(userDocRef, {
        uid: createdUser.uid,
        fullName,
        username,
        phone,
        email,
        roleId: 'employee',
        departmentId: '',
        teamId: '',
        status: 'pending_approval',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (txErr) {
    // Roll back Auth user so the account isn't orphaned on uniqueness race collision
    try {
      await deleteAuthUser(createdUser);
    } catch {
      // Ignore rollback error
    }
    if (txErr instanceof Error && (txErr.message.includes('already taken') || txErr.message.includes('already registered'))) {
      throw txErr;
    }
    throw new Error('Unable to complete registration. Please check your details and try again.');
  }

  try {
    await sendVerificationEmail(createdUser);
  } catch {
    // Verification email failure shouldn't block registration; user can resend from Pending screen
  }
}

export async function fetchRoles(): Promise<RoleDefinition[]> {
  try {
    const q = query(collection(db, 'roles'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Omit<RoleDefinition, 'id'>;
      return {
        id: d.id,
        name: data.name || d.id,
        description: data.description || '',
        permissions: Array.isArray(data.permissions) ? data.permissions : [],
        isSystem: Boolean(data.isSystem),
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'roles');
  }
}

export async function seedDefaultRoles(): Promise<void> {
  const batch = writeBatch(db);
  for (const r of DEFAULT_SYSTEM_ROLES) {
    const ref = doc(db, 'roles', r.id);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      batch.set(ref, {
        name: r.name,
        description: r.description,
        permissions: r.permissions,
        isSystem: r.isSystem,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  }
  await batch.commit();
  await writeAuditLog(
    'roles.seeded',
    'role',
    'defaults',
    `Initialized default system RBAC roles (${DEFAULT_SYSTEM_ROLES.length} roles)`,
  );
}

export async function saveRole(params: {
  id: string;
  name: string;
  description: string;
  permissions: PermissionKey[];
}): Promise<void> {
  const roleId = params.id.trim().toLowerCase();
  const ref = doc(db, 'roles', roleId);
  const existing = await getDoc(ref);
  if (existing.exists()) {
    await updateDoc(ref, {
      name: params.name.trim(),
      description: params.description.trim(),
      permissions: Array.from(new Set(params.permissions)),
      updatedAt: serverTimestamp(),
    });
  } else {
    await setDoc(ref, {
      name: params.name.trim(),
      description: params.description.trim(),
      permissions: Array.from(new Set(params.permissions)),
      isSystem: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  await writeAuditLog(
    existing.exists() ? 'role.updated' : 'role.created',
    'role',
    roleId,
    `${existing.exists() ? 'Updated' : 'Created'} dynamic role "${params.name}" (${params.permissions.length} permissions)`,
  );
}

export async function deleteRole(roleId: string, roleName: string): Promise<void> {
  await deleteDoc(doc(db, 'roles', roleId));
  await writeAuditLog(
    'role.deleted',
    'role',
    roleId,
    `Deleted custom role "${roleName}"`,
  );
}

export async function fetchAppUsers(): Promise<AppUser[]> {
  try {
    const q = query(collection(db, 'users'), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({
        uid: d.id,
        ...(d.data() as Omit<AppUser, 'uid'>),
      }))
      .sort((a, b) => {
        if (a.status === 'pending_approval' && b.status !== 'pending_approval') return -1;
        if (a.status !== 'pending_approval' && b.status === 'pending_approval') return 1;
        return a.fullName.localeCompare(b.fullName);
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
}

export async function approveOrUpdateAppUser(params: {
  uid: string;
  roleId: string;
  status: AppUserStatus;
  departmentId?: string;
  teamId?: string;
  emailForAudit: string;
}): Promise<void> {
  const ref = doc(db, 'users', params.uid);
  await updateDoc(ref, {
    roleId: params.roleId.trim().toLowerCase(),
    status: params.status,
    departmentId: (params.departmentId || '').trim(),
    teamId: (params.teamId || '').trim(),
    updatedAt: serverTimestamp(),
  });
  await writeAuditLog(
    'user.approval_updated',
    'user',
    params.uid,
    `Set ${params.emailForAudit} -> status "${params.status}", role "${params.roleId}"${params.teamId ? `, team "${params.teamId}"` : ''}`,
  );
}

// ---------- 9. Upgraded Employee Dashboard (/me) Services ----------
export async function fetchMyEmployeeStats(uid: string): Promise<EmployeeStats | null> {
  try {
    const snap = await getDoc(doc(db, 'employee_stats', uid));
    if (!snap.exists()) return null;
    return {
      uid: snap.id,
      ...(snap.data() as Omit<EmployeeStats, 'uid'>),
    };
  } catch {
    return null;
  }
}

export async function fetchMyPortalLeaves(uid: string): Promise<PortalLeaveRecord[]> {
  try {
    const q = query(
      collection(db, 'leaves'),
      where('uid', '==', uid),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<PortalLeaveRecord, 'id'>) }))
      .sort((a, b) => b.startDate.localeCompare(a.startDate));
  } catch {
    return [];
  }
}

export async function submitPortalLeave(params: {
  selfProfile: EmployeeSelfProfile;
  leaveType: PortalLeaveCategory;
  startDate: string;
  endDate: string;
  reason: string;
}): Promise<void> {
  const actor = currentActor();
  const totalDays = calculateLeaveDayCount(params.startDate, params.endDate, false);
  if (totalDays <= 0) {
    throw new Error('Select a valid date range.');
  }
  const id = makeSafeDocId('lv');
  await setDoc(doc(db, 'leaves', id), {
    uid: actor.uid,
    employeeId: params.selfProfile.employeeId,
    employeeCode: params.selfProfile.code,
    employeeName: params.selfProfile.fullName,
    teamId: params.selfProfile.teamId || '',
    leaveType: params.leaveType,
    startDate: params.startDate,
    endDate: params.endDate,
    totalDays,
    reason: params.reason.trim().slice(0, 500),
    status: 'pending',
    reviewerUid: '',
    reviewerName: '',
    reviewerRemarks: '',
    reviewedAt: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export async function cancelMyPortalLeave(leave: PortalLeaveRecord): Promise<void> {
  if (leave.status !== 'pending') {
    throw new Error('Only pending leave requests can be cancelled.');
  }
  await updateDoc(doc(db, 'leaves', leave.id), {
    status: 'cancelled',
    updatedAt: serverTimestamp(),
  });
}

export async function reviewPortalLeave(params: {
  leaveId: string;
  status: 'approved' | 'rejected';
  reviewerRemarks: string;
}): Promise<void> {
  const actor = currentActor();
  await updateDoc(doc(db, 'leaves', params.leaveId), {
    status: params.status,
    reviewerUid: actor.uid,
    reviewerName: actor.displayName,
    reviewerRemarks: params.reviewerRemarks.trim().slice(0, 400),
    reviewedAt: new Date().toISOString(),
    updatedAt: serverTimestamp(),
  });
  await writeAuditLog(
    `leave.${params.status}`,
    'leave',
    params.leaveId,
    `Marked leave ${params.status}: ${params.reviewerRemarks.slice(0, 120)}`,
  );
}

export async function fetchMyTasks(uid: string): Promise<EmployeeTask[]> {
  try {
    const q = query(
      collection(db, 'tasks'),
      where('assigneeUid', '==', uid),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<EmployeeTask, 'id'>) }))
      .sort((a, b) => (a.dueDate || '9999-99-99').localeCompare(b.dueDate || '9999-99-99'));
  } catch {
    return [];
  }
}

export async function updateMyTaskStatus(
  taskId: string,
  status: TaskStatus,
): Promise<void> {
  await updateDoc(doc(db, 'tasks', taskId), {
    status,
    updatedAt: serverTimestamp(),
  });
}

export async function createEmployeeTask(params: {
  title: string;
  description: string;
  assigneeUid: string;
  assigneeName?: string;
  teamId?: string;
  assignedByRole: string;
  priority: TaskPriority;
  dueDate: string;
}): Promise<void> {
  const actor = currentActor();
  const id = makeSafeDocId('tsk');
  await setDoc(doc(db, 'tasks', id), {
    title: params.title.trim(),
    description: params.description.trim(),
    assigneeUid: params.assigneeUid.trim(),
    assigneeName: (params.assigneeName || '').trim(),
    teamId: (params.teamId || '').trim(),
    assignedByUid: actor.uid,
    assignedByName: actor.displayName,
    assignedByRole: params.assignedByRole,
    priority: params.priority,
    dueDate: params.dueDate,
    status: 'todo',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await writeAuditLog(
    'task.created',
    'task',
    id,
    `Assigned task "${params.title}" to ${params.assigneeName || params.assigneeUid}`,
  );
}

export async function fetchMyNotifications(
  uid: string,
  teamId?: string,
): Promise<WorkspaceNotification[]> {
  const queries = [
    query(collection(db, 'notifications'), where('targetScope', '==', 'all'), limit(50)),
    query(collection(db, 'notifications'), where('targetUid', '==', uid), limit(50)),
  ];
  if (teamId && teamId.trim()) {
    queries.push(
      query(
        collection(db, 'notifications'),
        where('targetScope', '==', 'team'),
        where('targetTeamId', '==', teamId.trim()),
        limit(50),
      ),
    );
  }
  const map = new Map<string, WorkspaceNotification>();
  const results = await Promise.all(
    queries.map((q) => getDocs(q).catch(() => null)),
  );
  for (const snap of results) {
    if (!snap) continue;
    for (const d of snap.docs) {
      map.set(d.id, { id: d.id, ...(d.data() as Omit<WorkspaceNotification, 'id'>) });
    }
  }
  return Array.from(map.values()).sort((a, b) => {
    const aMs = a.createdAt?.toMillis?.() ?? 0;
    const bMs = b.createdAt?.toMillis?.() ?? 0;
    return bMs - aMs;
  });
}

export async function fetchMyNotificationReads(uid: string): Promise<Set<string>> {
  try {
    const q = query(
      collection(db, 'notification_reads'),
      where('uid', '==', uid),
      limit(200),
    );
    const snap = await getDocs(q);
    const ids = new Set<string>();
    for (const d of snap.docs) {
      const data = d.data() as Partial<NotificationRead>;
      if (data.notifId) ids.add(data.notifId);
    }
    return ids;
  } catch {
    return new Set<string>();
  }
}

export async function markNotificationRead(notifId: string): Promise<void> {
  const actor = currentActor();
  const id = makeSafeDocId('nrd', `${actor.uid}_${notifId}`);
  await setDoc(doc(db, 'notification_reads', id), {
    uid: actor.uid,
    notifId,
    readAt: serverTimestamp(),
  });
}

export async function markAllNotificationsRead(notifIds: string[]): Promise<void> {
  if (notifIds.length === 0) return;
  const actor = currentActor();
  const batch = writeBatch(db);
  for (const notifId of notifIds.slice(0, 50)) {
    const id = makeSafeDocId('nrd', `${actor.uid}_${notifId}`);
    batch.set(doc(db, 'notification_reads', id), {
      uid: actor.uid,
      notifId,
      readAt: serverTimestamp(),
    });
  }
  await batch.commit();
}

export async function createWorkspaceNotification(params: {
  category: NotificationCategory;
  title: string;
  message: string;
  targetScope: NotificationTargetScope;
  targetTeamId?: string;
  targetUid?: string;
  department?: string;
  meetingDate?: string;
  meetingTime?: string;
  meetingLinkOrLocation?: string;
}): Promise<void> {
  const actor = currentActor();
  const id = makeSafeDocId('ntf');
  await setDoc(doc(db, 'notifications', id), {
    category: params.category,
    title: params.title.trim(),
    message: params.message.trim(),
    targetScope: params.targetScope,
    targetTeamId: (params.targetTeamId || '').trim(),
    targetUid: (params.targetUid || '').trim(),
    senderName: actor.displayName,
    department: (params.department || '').trim(),
    meetingDate: params.meetingDate || '',
    meetingTime: (params.meetingTime || '').trim(),
    meetingLinkOrLocation: (params.meetingLinkOrLocation || '').trim(),
    createdAt: serverTimestamp(),
    createdBy: actor.uid,
  });
  await writeAuditLog(
    'notification.created',
    'notification',
    id,
    `Sent ${params.category} notification "${params.title}" to ${params.targetScope}`,
  );
}



