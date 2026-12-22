import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CalendarCheck2,
  CalendarDays,
  Check,
  Clock,
  Copy,
  FileSpreadsheet,
  HandCoins,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  ReceiptText,
  Settings,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { auth, logOut, testConnection } from './lib/firebase';
import {
  DEFAULT_SETTINGS,
  fetchAdjustments,
  fetchAdminProfiles,
  fetchAlertDismissals,
  fetchAppUsers,
  fetchAttendanceBreaks,
  fetchAttendanceLogs,
  fetchAuditLogs,
  fetchCashLedger,
  fetchCorrectionRequests,
  fetchEmployeeDocuments,
  fetchEmployees,
  fetchFnfSettlements,
  fetchHolidays,
  fetchLeaveBalances,
  fetchLeaveRequests,
  fetchLeaveTypes,
  fetchLoanRepayments,
  fetchLoans,
  fetchPayrollItems,
  fetchPayrollLocks,
  fetchPayrollPayouts,
  fetchPayrollRuns,
  fetchRoles,
  fetchSalaryHistory,
  fetchShiftAssignments,
  fetchStatutoryRules,
  fetchWorkspaceSettings,
  resolveUserSession,
  seedSampleOfficeData,
} from './lib/hrService';
import {
  canAccessRouteWithPermissions,
  getRolePermissions,
  roleLabel,
  type RolePermissions,
} from './lib/rbac';
import { sanitizeErrorMessage } from './lib/security';
import type {
  AlertDismissal,
  AppRoute,
  AppUser,
  AttendanceBreak,
  AttendanceCorrectionRequest,
  AttendanceLog,
  AuditLog,
  CashLedgerEntry,
  CompanySettings,
  Employee,
  EmployeeDocument,
  EmployeeSalaryHistory,
  EmployeeSelfProfile,
  FnfSettlement,
  Holiday,
  LeaveBalance,
  LeaveRequest,
  LeaveType,
  Loan,
  LoanRepayment,
  PayrollAdjustment,
  PayrollItem,
  PayrollLock,
  PayrollPayout,
  PayrollRun,
  RoleDefinition,
  ShiftAssignment,
  StaffRole,
  StatutoryDeductionRule,
  UserProfile,
} from './types/hr';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SignInView } from './components/SignInView';
import { PendingApprovalView } from './components/PendingApprovalView';
import { DashboardView } from './components/DashboardView';
import { EmployeesView } from './components/EmployeesView';
import { EmployeeDetailView } from './components/EmployeeDetailView';
import { AttendanceView } from './components/AttendanceView';
import { HolidaysView } from './components/HolidaysView';
import { LeavesView } from './components/LeavesView';
import { LoansView } from './components/LoansView';
import { PayrollView } from './components/PayrollView';
import { AccountsLedgerView } from './components/AccountsLedgerView';
import { ExportsView } from './components/ExportsView';
import { AuditView } from './components/AuditView';
import { SettingsView } from './components/SettingsView';
import { EmployeePortalView } from './components/EmployeePortalView';
import { Toast } from './components/UI';

const NAV_ITEMS: { id: AppRoute; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'employees', label: 'Employees', icon: Users },
  { id: 'attendance', label: 'Attendance', icon: Clock },
  { id: 'holidays', label: 'Holidays', icon: CalendarDays },
  { id: 'leaves', label: 'Leaves', icon: CalendarCheck2 },
  { id: 'loans', label: 'Loans', icon: HandCoins },
  { id: 'payroll', label: 'Payroll', icon: ReceiptText },
  { id: 'accounts', label: 'Cash Ledger', icon: Wallet },
  { id: 'exports', label: 'CSV Center', icon: FileSpreadsheet },
  { id: 'audit', label: 'Audit Logs', icon: History },
  { id: 'settings', label: 'Settings', icon: Settings },
];

function WorkspaceApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState('');
  const [role, setRole] = useState<StaffRole | null>(null);
  const [roleId, setRoleId] = useState<string>('');
  const [dynamicPerms, setDynamicPerms] = useState<RolePermissions | null>(null);
  const [currentAppUser, setCurrentAppUser] = useState<AppUser | null>(null);
  const [gateState, setGateState] = useState<{
    mode: 'pending' | 'suspended' | 'unlinked_employee';
    appUser: AppUser;
    emailVerified: boolean;
  } | null>(null);
  const [employeeProfile, setEmployeeProfile] = useState<EmployeeSelfProfile | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [copiedPortal, setCopiedPortal] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [route, setRoute] = useState<AppRoute>('dashboard');
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string | null>(null);

  const [settings, setSettings] = useState<CompanySettings>(DEFAULT_SETTINGS);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [shiftAssignments, setShiftAssignments] = useState<ShiftAssignment[]>([]);
  const [attendanceLogs, setAttendanceLogs] = useState<AttendanceLog[]>([]);
  const [attendanceBreaks, setAttendanceBreaks] = useState<AttendanceBreak[]>([]);
  const [correctionRequests, setCorrectionRequests] = useState<AttendanceCorrectionRequest[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [adjustments, setAdjustments] = useState<PayrollAdjustment[]>([]);
  const [payrollRuns, setPayrollRuns] = useState<PayrollRun[]>([]);
  const [payrollItems, setPayrollItems] = useState<PayrollItem[]>([]);
  const [payrollLocks, setPayrollLocks] = useState<PayrollLock[]>([]);
  const [payrollPayouts, setPayrollPayouts] = useState<PayrollPayout[]>([]);
  const [fnfSettlements, setFnfSettlements] = useState<FnfSettlement[]>([]);
  const [statutoryRules, setStatutoryRules] = useState<StatutoryDeductionRule[]>([]);
  const [adminProfiles, setAdminProfiles] = useState<UserProfile[]>([]);
  const [roles, setRoles] = useState<RoleDefinition[]>([]);
  const [appUsers, setAppUsers] = useState<AppUser[]>([]);
  const [ledger, setLedger] = useState<CashLedgerEntry[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>([]);
  const [leaveBalances, setLeaveBalances] = useState<LeaveBalance[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [loanRepayments, setLoanRepayments] = useState<LoanRepayment[]>([]);
  const [salaryHistory, setSalaryHistory] = useState<EmployeeSalaryHistory[]>([]);
  const [employeeDocuments, setEmployeeDocuments] = useState<EmployeeDocument[]>([]);
  const [alertDismissals, setAlertDismissals] = useState<AlertDismissal[]>([]);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const notify = useCallback((type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => setToast((curr) => (curr?.text === text ? null : curr)), 3800);
  }, []);

  const applySession = useCallback(async () => {
    const session = await resolveUserSession();
    if (!session) {
      setRole(null);
      setRoleId('');
      setDynamicPerms(null);
      setCurrentAppUser(null);
      setGateState(null);
      setEmployeeProfile(null);
      setAuthError(
        'This account is not authorized as Admin/HR or linked to an active employee profile. Ask HR to approve your account or add your email.',
      );
      return;
    }
    if (session.kind === 'pending') {
      setRole(null);
      setRoleId('');
      setDynamicPerms(null);
      setEmployeeProfile(null);
      setCurrentAppUser(session.appUser);
      setGateState({
        mode: 'pending',
        appUser: session.appUser,
        emailVerified: session.emailVerified,
      });
      return;
    }
    if (session.kind === 'suspended') {
      setRole(null);
      setRoleId('');
      setDynamicPerms(null);
      setEmployeeProfile(null);
      setCurrentAppUser(session.appUser);
      setGateState({
        mode: 'suspended',
        appUser: session.appUser,
        emailVerified: true,
      });
      return;
    }
    if (session.kind === 'unlinked_employee') {
      setRole(null);
      setRoleId('');
      setDynamicPerms(null);
      setEmployeeProfile(null);
      setCurrentAppUser(session.appUser);
      setGateState({
        mode: 'unlinked_employee',
        appUser: session.appUser,
        emailVerified: session.emailVerified,
      });
      return;
    }
    if (session.kind === 'employee') {
      setRole(null);
      setRoleId('employee');
      setDynamicPerms(null);
      setGateState(null);
      setCurrentAppUser(session.appUser || null);
      setEmployeeProfile(session.selfProfile);
      if (window.location.hash !== '#/me') {
        window.location.hash = '#/me';
      }
      return;
    }
    setGateState(null);
    setEmployeeProfile(null);
    setRole(session.role);
    setRoleId(session.roleId);
    setDynamicPerms(session.permissions);
    setCurrentAppUser(session.appUser || null);
  }, []);

  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthError('');
      if (nextUser) {
        await applySession();
      } else {
        setRole(null);
        setRoleId('');
        setDynamicPerms(null);
        setCurrentAppUser(null);
        setGateState(null);
        setEmployeeProfile(null);
      }
      setAuthReady(true);
    });
    return unsub;
  }, [applySession]);

  const refreshAll = useCallback(async () => {
    if (!auth.currentUser || !role) return;
    const perms = dynamicPerms || getRolePermissions(role);
    setLoadingData(true);
    try {
      const safe = <T,>(promise: Promise<T>, fallback: T) =>
        promise.catch(() => fallback);
      const [
        nextSettings,
        nextEmps,
        nextShifts,
        nextLogs,
        nextBreaks,
        nextCorrections,
        nextHols,
        nextAdj,
        nextRuns,
        nextItems,
        nextLocks,
        nextPayouts,
        nextFnf,
        nextStatutory,
        nextAdminProfiles,
        nextRoles,
        nextAppUsers,
        nextLedger,
        nextAudit,
        nextLeaveTypes,
        nextLeaveBalances,
        nextLeaveRequests,
        nextLoans,
        nextLoanRepayments,
        nextSalaryHistory,
        nextDocs,
        nextDismissals,
      ] = await Promise.all([
        safe(fetchWorkspaceSettings(), DEFAULT_SETTINGS),
        perms.canReadEmployees ? safe(fetchEmployees(), []) : Promise.resolve([]),
        perms.canReadEmployees || perms.canReadAllAttendance
          ? safe(fetchShiftAssignments(), [])
          : Promise.resolve([]),
        perms.canReadAllAttendance || perms.canReadTeamAttendance
          ? safe(fetchAttendanceLogs(), [])
          : Promise.resolve([]),
        perms.canReadAllAttendance || perms.canReadTeamAttendance
          ? safe(fetchAttendanceBreaks(), [])
          : Promise.resolve([]),
        perms.canReadAllAttendance || perms.canManageAttendance
          ? safe(fetchCorrectionRequests(), [])
          : Promise.resolve([]),
        safe(fetchHolidays(), []),
        perms.canReadPayroll || perms.canManagePayroll
          ? safe(fetchAdjustments(), [])
          : Promise.resolve([]),
        perms.canReadPayroll || perms.canManagePayroll
          ? safe(fetchPayrollRuns(), [])
          : Promise.resolve([]),
        perms.canReadPayroll || perms.canManagePayroll
          ? safe(fetchPayrollItems(), [])
          : Promise.resolve([]),
        safe(fetchPayrollLocks(), []),
        perms.canRecordPayouts ? safe(fetchPayrollPayouts(), []) : Promise.resolve([]),
        perms.canReadPayroll || perms.canManageFnf
          ? safe(fetchFnfSettlements(), [])
          : Promise.resolve([]),
        safe(fetchStatutoryRules(), []),
        perms.canManageRoles ? safe(fetchAdminProfiles(), []) : Promise.resolve([]),
        perms.canManageRoles || perms.canApproveUsers
          ? safe(fetchRoles(), [])
          : Promise.resolve([]),
        perms.canApproveUsers || perms.canManageRoles
          ? safe(fetchAppUsers(), [])
          : Promise.resolve([]),
        perms.canManageLedger ? safe(fetchCashLedger(), []) : Promise.resolve([]),
        perms.canViewAuditLogs ? safe(fetchAuditLogs(), []) : Promise.resolve([]),
        safe(fetchLeaveTypes(), []),
        safe(fetchLeaveBalances(), []),
        safe(fetchLeaveRequests(), []),
        perms.canManageLoans ? safe(fetchLoans(), []) : Promise.resolve([]),
        perms.canManageLoans ? safe(fetchLoanRepayments(), []) : Promise.resolve([]),
        perms.canReadEmployees ? safe(fetchSalaryHistory(), []) : Promise.resolve([]),
        perms.canReadEmployees ? safe(fetchEmployeeDocuments(), []) : Promise.resolve([]),
        safe(fetchAlertDismissals(), []),
      ]);
      setSettings(nextSettings);
      setEmployees(nextEmps);
      setShiftAssignments(nextShifts);
      setAttendanceLogs(nextLogs);
      setAttendanceBreaks(nextBreaks);
      setCorrectionRequests(nextCorrections);
      setHolidays(nextHols);
      setAdjustments(nextAdj);
      setPayrollRuns(nextRuns);
      setPayrollItems(nextItems);
      setPayrollLocks(nextLocks);
      setPayrollPayouts(nextPayouts);
      setFnfSettlements(nextFnf);
      setStatutoryRules(nextStatutory);
      setAdminProfiles(nextAdminProfiles);
      setRoles(nextRoles);
      setAppUsers(nextAppUsers);
      setLedger(nextLedger);
      setAuditLogs(nextAudit);
      setLeaveTypes(nextLeaveTypes);
      setLeaveBalances(nextLeaveBalances);
      setLeaveRequests(nextLeaveRequests);
      setLoans(nextLoans);
      setLoanRepayments(nextLoanRepayments);
      setSalaryHistory(nextSalaryHistory);
      setEmployeeDocuments(nextDocs);
      setAlertDismissals(nextDismissals);
    } catch (err) {
      console.error('Load error:', err);
      notify('error', 'Unable to load workspace data. Check your permissions or connection.');
    } finally {
      setLoadingData(false);
    }
  }, [role, dynamicPerms, notify]);

  useEffect(() => {
    if (authReady && user && role) {
      refreshAll();
    }
  }, [authReady, user, role, refreshAll]);

  const navigate = (nextRoute: AppRoute) => {
    setRoute(nextRoute);
    setMobileMenuOpen(false);
    if (window.location.hash === '#/me') {
      window.location.hash = '';
    }
  };

  const handleCopyPortalLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/#/me`);
      setCopiedPortal(true);
      notify('success', 'Copied /me Employee Portal link.');
      window.setTimeout(() => setCopiedPortal(false), 2000);
    } catch {
      notify('error', 'Copy failed. Share ' + window.location.origin + '/#/me');
    }
  };

  const handleSeed = async () => {
    setSeeding(true);
    try {
      await seedSampleOfficeData();
      await refreshAll();
      notify('success', 'Loaded 5 sample employees (10h shifts, calendar-day rate, OT pending HR).');
    } catch (err) {
      notify('error', sanitizeErrorMessage(err, 'Unable to seed sample data.'));
    } finally {
      setSeeding(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F7F9]">
        <div className="text-sm text-slate-500">Loading workspace...</div>
      </div>
    );
  }

  // Pending Approval, Suspended, or Unlinked Employee gate — zero workspace data access
  if (user && gateState) {
    return (
      <PendingApprovalView
        mode={gateState.mode}
        appUser={gateState.appUser}
        emailVerified={gateState.emailVerified}
        onRefreshStatus={applySession}
      />
    );
  }

  // Strictly isolated Employee Portal (/me) — zero admin chrome, salaries, or other staff data
  if (user && employeeProfile) {
    return <EmployeePortalView selfProfile={employeeProfile} appUser={currentAppUser} />;
  }

  if (!user || !role) {
    return (
      <SignInView
        error={authError}
        onSignedIn={() => {
          setAuthError('');
        }}
      />
    );
  }

  const perms = dynamicPerms || getRolePermissions(role);
  const activeTeamId = currentAppUser?.teamId?.trim() || '';
  const visibleEmployees = perms.isTeamScoped
    ? employees.filter((e) => activeTeamId && (e.teamId === activeTeamId || e.departmentId === activeTeamId))
    : employees;
  const visibleEmployeeIds = new Set(visibleEmployees.map((e) => e.id));
  const visibleAttendanceLogs = perms.isTeamScoped
    ? attendanceLogs.filter(
        (l) =>
          (activeTeamId && l.teamId === activeTeamId) ||
          visibleEmployeeIds.has(l.employeeId),
      )
    : attendanceLogs;

  const visibleNavItems = NAV_ITEMS.filter((item) =>
    canAccessRouteWithPermissions(perms, item.id),
  );
  const selectedEmployee = visibleEmployees.find((e) => e.id === selectedEmployeeId) || null;
  const activeRouteLabel =
    route === 'employee-detail'
      ? selectedEmployee?.fullName || 'Employee Profile'
      : NAV_ITEMS.find((n) => n.id === route)?.label || 'Dashboard';

  const SidebarContent = (
    <div className="flex flex-col h-full">
      <div className="px-5 py-5 border-b border-slate-100">
        <div className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
          PayLedger HR
        </div>
        <p className="text-[11px] text-slate-500 mt-0.5 truncate">{settings.companyName}</p>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-0.5">
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          const active =
            route === item.id || (route === 'employee-detail' && item.id === 'employees');
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigate(item.id)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-[#EFF8F4] text-[#0A4B38]'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#0C5E46]' : 'text-slate-400'}`} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-3 border-t border-slate-100 space-y-2">
        <button
          type="button"
          onClick={handleCopyPortalLink}
          className="w-full flex items-center justify-center gap-2 h-10 px-3 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
        >
          {copiedPortal ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
          {copiedPortal ? 'Copied /me Link' : 'Copy /me Portal Link'}
        </button>
        <div className="px-2 py-1.5 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-800 truncate">
              {user.displayName || user.email?.split('@')[0]}
            </div>
            <div className="text-[11px] text-slate-500 truncate">
              {roleLabel(roleId || role, roles)} · PKT
            </div>
          </div>
          <button
            type="button"
            onClick={() => logOut()}
            className="p-1.5 text-slate-400 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F6F7F9]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 z-30 no-print">
        {SidebarContent}
      </aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden no-print">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileMenuOpen(false)}
              className="absolute inset-0 bg-slate-900/40"
            />
            <motion.aside
              initial={{ x: -240 }}
              animate={{ x: 0 }}
              exit={{ x: -240 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="relative w-64 h-full bg-white border-r border-slate-200 shadow-xl"
            >
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="absolute top-4 right-4 p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
                aria-label="Close navigation"
              >
                <X className="w-4 h-4" />
              </button>
              {SidebarContent}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <div className="flex-1 lg:pl-60 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 h-14 bg-white/95 backdrop-blur-sm border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900 cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-xs text-slate-500 truncate">
              <span>PayLedger HR</span>
              <span className="mx-2 text-slate-300">/</span>
              <span className="font-medium text-slate-900">{activeRouteLabel}</span>
            </div>
          </div>
          <div className="text-xs font-mono text-slate-500 whitespace-nowrap shrink-0">
            {loadingData ? 'Syncing...' : 'Asia/Karachi (PKT)'}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-[1320px] w-full mx-auto">
          <AnimatePresence mode="wait">
            <motion.div
              key={`${route}-${selectedEmployeeId || ''}`}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
            >
              {route === 'dashboard' && (
                <DashboardView
                  employees={visibleEmployees}
                  attendanceLogs={visibleAttendanceLogs}
                  holidays={holidays}
                  adjustments={adjustments}
                  payrollRuns={payrollRuns}
                  ledger={ledger}
                  auditLogs={auditLogs}
                  settings={settings}
                  leaveRequests={leaveRequests}
                  loans={loans}
                  loanRepayments={loanRepayments}
                  alertDismissals={alertDismissals}
                  seeding={seeding}
                  onSeedSample={handleSeed}
                  onRefresh={refreshAll}
                  onNavigate={navigate}
                />
              )}
              {route === 'employees' && (
                <EmployeesView
                  employees={visibleEmployees}
                  onSelectEmployee={(emp) => {
                    setSelectedEmployeeId(emp.id);
                    setRoute('employee-detail');
                  }}
                  onRefresh={refreshAll}
                  onNotify={notify}
                />
              )}
              {route === 'employee-detail' && selectedEmployee && (
                <EmployeeDetailView
                  employee={selectedEmployee}
                  settings={settings}
                  shiftAssignments={shiftAssignments}
                  adjustments={adjustments}
                  attendanceLogs={visibleAttendanceLogs}
                  leaveBalances={leaveBalances}
                  salaryHistory={salaryHistory}
                  employeeDocuments={employeeDocuments}
                  fnfSettlements={fnfSettlements}
                  loans={loans}
                  loanRepayments={loanRepayments}
                  canManageFnf={perms.canManageFnf}
                  onBack={() => navigate('employees')}
                  onRefresh={refreshAll}
                  onNotify={notify}
                />
              )}
              {route === 'attendance' && (
                <AttendanceView
                  employees={visibleEmployees}
                  attendanceLogs={visibleAttendanceLogs}
                  attendanceBreaks={attendanceBreaks}
                  correctionRequests={correctionRequests}
                  shiftAssignments={shiftAssignments}
                  holidays={holidays}
                  settings={settings}
                  onRefresh={refreshAll}
                  onNotify={notify}
                />
              )}
              {route === 'holidays' && (
                <HolidaysView
                  holidays={holidays}
                  employees={employees}
                  onRefresh={refreshAll}
                  onNotify={notify}
                />
              )}
              {route === 'leaves' && (
                <LeavesView
                  employees={employees}
                  leaveTypes={leaveTypes}
                  leaveBalances={leaveBalances}
                  leaveRequests={leaveRequests}
                  onRefresh={refreshAll}
                  notify={notify}
                />
              )}
              {route === 'loans' && perms.canManageLoans && (
                <LoansView
                  employees={employees}
                  loans={loans}
                  loanRepayments={loanRepayments}
                  onRefresh={refreshAll}
                  notify={notify}
                />
              )}
              {route === 'payroll' && perms.canManagePayroll && (
                <PayrollView
                  employees={employees}
                  attendanceLogs={attendanceLogs}
                  holidays={holidays}
                  adjustments={adjustments}
                  shiftAssignments={shiftAssignments}
                  payrollRuns={payrollRuns}
                  payrollItems={payrollItems}
                  leaveRequests={leaveRequests}
                  loans={loans}
                  loanRepayments={loanRepayments}
                  statutoryRules={statutoryRules}
                  payrollLocks={payrollLocks}
                  payrollPayouts={payrollPayouts}
                  canLockPayroll={perms.canLockPayroll}
                  canRecordPayouts={perms.canRecordPayouts}
                  settings={settings}
                  onRefresh={refreshAll}
                  onNotify={notify}
                />
              )}
              {route === 'accounts' && perms.canManageLedger && (
                <AccountsLedgerView
                  ledger={ledger}
                  employees={employees}
                  onRefresh={refreshAll}
                  onNotify={notify}
                />
              )}
              {route === 'exports' && (
                <ExportsView
                  employees={employees}
                  attendanceLogs={attendanceLogs}
                  shiftAssignments={shiftAssignments}
                  holidays={holidays}
                  payrollItems={payrollItems}
                  ledger={ledger}
                  settings={settings}
                  leaveTypes={leaveTypes}
                  leaveBalances={leaveBalances}
                  leaveRequests={leaveRequests}
                  loans={loans}
                  loanRepayments={loanRepayments}
                  adjustments={adjustments}
                  payrollRuns={payrollRuns}
                  salaryHistory={salaryHistory}
                  employeeDocuments={employeeDocuments}
                  onRefresh={refreshAll}
                  onNotify={notify}
                />
              )}
              {route === 'audit' && perms.canViewAuditLogs && (
                <AuditView auditLogs={auditLogs} />
              )}
              {route === 'settings' &&
                (perms.canManagePolicies || perms.canManageRoles || perms.canApproveUsers) && (
                  <SettingsView
                    settings={settings}
                    statutoryRules={statutoryRules}
                    adminProfiles={adminProfiles}
                    roles={roles}
                    appUsers={appUsers}
                    canManageRoles={perms.canManageRoles}
                    canApproveUsers={perms.canApproveUsers}
                    isSuperAdmin={role === 'super_admin' || roleId === 'super_admin'}
                    currentUid={user.uid}
                    onRefresh={refreshAll}
                    onNotify={notify}
                  />
                )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <WorkspaceApp />
    </ErrorBoundary>
  );
}
