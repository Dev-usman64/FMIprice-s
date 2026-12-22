import type { Timestamp } from 'firebase/firestore';

export type StaffRole = 'super_admin' | 'hr' | 'accountant';
export type UserRole = StaffRole | 'admin' | 'employee';
export type AppUserStatus = 'pending_approval' | 'active' | 'suspended';

export type PermissionKey =
  | 'employees.read'
  | 'employees.write'
  | 'attendance.read_all'
  | 'attendance.read_team'
  | 'attendance.write'
  | 'payroll.read'
  | 'payroll.run'
  | 'payroll.lock'
  | 'loans.manage'
  | 'performance.read_team'
  | 'performance.write'
  | 'roles.manage'
  | 'users.approve';

export interface RoleDefinition {
  id: string;
  name: string;
  description: string;
  permissions: PermissionKey[];
  isSystem: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AppUser {
  uid: string;
  fullName: string;
  username: string;
  phone: string;
  email: string;
  roleId: string;
  departmentId?: string;
  teamId?: string;
  status: AppUserStatus;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AuthIdentifier {
  id: string;
  type: 'username' | 'phone';
  identifier: string;
  email: string;
  uid: string;
  createdAt?: Timestamp;
}

export type EmploymentStatus = 'active' | 'notice_period' | 'resigned' | 'terminated';
export type BreakPolicyMode = 'none' | 'fixed_deduction' | 'punch_tracked';
export type BreakType = 'lunch' | 'tea' | 'prayer' | 'other';
export type CorrectionStatus = 'pending' | 'approved' | 'rejected';
export type FnfStatus = 'draft' | 'approved' | 'paid';
export type StatutoryCode = 'tax' | 'eobi' | 'provident_fund' | 'custom';
export type StatutoryCalcMode = 'fixed' | 'percent_of_basic';

export type OvertimeFormula =
  | 'calendar_day_div_shift_hours'
  | 'monthly_rate_div_hours'
  | 'daily_rate_div_hours';
export type OvertimeStatus = 'none' | 'pending' | 'approved' | 'rejected';
export type EmployeeStatus = 'active' | 'left';
export type AttendanceStatus =
  | 'present'
  | 'late'
  | 'absent'
  | 'holiday'
  | 'off_day'
  | 'half_day'
  | 'in_progress';
export type AttendanceSource = 'portal' | 'kiosk' | 'manual' | 'csv';
export type PunchStatus = 'open' | 'complete' | 'missing_checkout' | 'resolved_manual';
export type AttendanceFlag =
  | ''
  | 'late'
  | 'early_leave'
  | 'late_and_early'
  | 'missing_checkout'
  | 'resolved_manual'
  | 'policy_waived';
export type LatePenaltyMode = 'flag_only' | 'half_day' | 'fixed_amount' | 'daily_fraction';
export type HalfDayDeductionMode = 'half_of_daily' | 'fixed_amount' | 'percent';
export type HolidayType = 'paid_holiday' | 'company_off' | 'unpaid_off' | 'custom_trigger';
export type AdjustmentCategory =
  | 'allowance'
  | 'bonus'
  | 'loan_advance'
  | 'deduction'
  | 'loan_repayment';
export type AdjustmentStatus = 'pending' | 'applied' | 'cancelled';
export type LeaveAccrualMode = 'annual_upfront' | 'monthly' | 'none';
export type LeaveRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export type HalfDaySlot = '' | 'first_half' | 'second_half';
export type LoanStatus = 'draft' | 'pending_approval' | 'active' | 'paused' | 'settled';
export type LoanRepaymentSource = 'payroll_deduction' | 'manual_payment' | 'adjustment';
export type EmployeeDocType = 'cnic' | 'offer_letter' | 'contract' | 'other';
export type PayrollRunStatus = 'draft' | 'approved' | 'finalized' | 'paid' | 'paid_locked';
export type PayoutStatus = 'draft' | 'approved' | 'unpaid' | 'partial' | 'paid';
export type PaymentMethod =
  | 'bank_transfer'
  | 'cash'
  | 'jazzcash'
  | 'easypaisa'
  | 'cheque'
  | 'other';
export type LedgerDirection = 'out' | 'in';
export type LedgerCategory =
  | 'salary'
  | 'loan_advance'
  | 'allowance'
  | 'bonus'
  | 'loan_repayment'
  | 'other';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: StaffRole | 'admin';
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PortalFlags {
  employeePayslipAccessEnabled: boolean;
  employeeLeaveRequestEnabled: boolean;
  breakPolicyMode?: BreakPolicyMode;
  updatedAt?: Timestamp;
  updatedBy: string;
}

export interface EmployeeSelfProfile {
  uid: string;
  inviteKey: string;
  employeeId: string;
  code: string;
  email: string;
  fullName: string;
  role: string;
  department?: string;
  departmentId?: string;
  teamId?: string;
  phone?: string;
  joinDate?: string;
  photoUrl?: string;
  currentShiftLabel: string;
  standardStartTime: string;
  dailyShiftHours: number;
  status: EmployeeStatus;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface EmployeeStats {
  uid: string;
  employeeId?: string;
  totalWorkedMinutes: number;
  totalDaysWorked: number;
  currentMonthPeriod: string;
  currentMonthOvertimeMinutes: number;
  currentMonthWorkedMinutes: number;
  lastCheckInIso?: string;
  lastCheckOutIso?: string;
  updatedAt?: Timestamp;
}

export type PortalLeaveCategory = 'casual' | 'sick' | 'annual' | 'unpaid' | 'emergency' | 'other';
export type PortalLeaveStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface PortalLeaveRecord {
  id: string;
  uid: string;
  employeeId?: string;
  employeeCode?: string;
  employeeName: string;
  teamId?: string;
  leaveType: PortalLeaveCategory;
  startDate: string;
  endDate: string;
  totalDays: number;
  reason: string;
  status: PortalLeaveStatus;
  reviewerUid?: string;
  reviewerName?: string;
  reviewerRemarks?: string;
  reviewedAt?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type TaskStatus = 'todo' | 'in_progress' | 'completed';

export interface EmployeeTask {
  id: string;
  title: string;
  description: string;
  assigneeUid: string;
  assigneeName?: string;
  teamId?: string;
  assignedByUid: string;
  assignedByName: string;
  assignedByRole: string;
  priority: TaskPriority;
  dueDate: string;
  status: TaskStatus;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type NotificationCategory = 'admin' | 'hr' | 'payroll' | 'finance' | 'meeting';
export type NotificationTargetScope = 'all' | 'team' | 'user';

export interface WorkspaceNotification {
  id: string;
  category: NotificationCategory;
  title: string;
  message: string;
  targetScope: NotificationTargetScope;
  targetTeamId?: string;
  targetUid?: string;
  senderName: string;
  department?: string;
  meetingDate?: string;
  meetingTime?: string;
  meetingLinkOrLocation?: string;
  createdAt?: Timestamp;
  createdBy: string;
}

export interface NotificationRead {
  id: string;
  uid: string;
  notifId: string;
  readAt?: Timestamp;
}

export interface EmployeeInvite {
  employeeId: string;
  code: string;
  email: string;
  fullName: string;
  role: string;
  photoUrl?: string;
  currentShiftLabel: string;
  standardStartTime: string;
  dailyShiftHours: number;
  status: EmployeeStatus;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy: string;
}

export interface CompanySettings {
  companyName: string;
  companyAddress?: string;
  timezone: string;
  currency: 'PKR';
  overtimeFormula: OvertimeFormula;
  overtimeMultiplier: number;
  defaultMonthlyHours: number;
  defaultDailyShiftHours: number;
  graceMinutes: number;
  overtimeGraceMinutes: number;
  earlyLeaveGraceMinutes?: number;
  lateThresholdCount?: number;
  latePenaltyMode?: LatePenaltyMode;
  latePenaltyValue?: number;
  halfDayDeductionMode?: HalfDayDeductionMode;
  halfDayDeductionValue?: number;
  missingCheckoutHours?: number;
  breakPolicyMode?: BreakPolicyMode;
  defaultBreakMinutes?: number;
  fixedBreakThresholdMinutes?: number;
  employeePayslipAccessEnabled?: boolean;
  employeeLeaveRequestEnabled?: boolean;
  standardStartTime: string;
  workingDaysPerMonth: number;
  updatedAt?: Timestamp;
  updatedBy: string;
}

export interface Employee {
  id: string;
  code: string;
  fullName: string;
  role: string;
  department?: string;
  departmentId?: string;
  teamId?: string;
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
  status: EmployeeStatus;
  employmentStatus?: EmploymentStatus;
  joinDate: string;
  leftDate?: string;
  exitDate?: string;
  exitReason?: string;
  currentShiftLabel: string;
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy: string;
}

export interface EmployeeSalaryHistory {
  id: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  monthlySalary: number;
  standardShiftHours: number;
  effectiveFrom: string;
  effectiveTo?: string;
  changedBy: string;
  changedByEmail: string;
  reason: string;
  createdAt?: Timestamp;
}

export interface EmployeeDocument {
  id: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  docType: EmployeeDocType;
  title: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storagePath: string;
  downloadUrl?: string;
  notes?: string;
  uploadedBy: string;
  uploadedByEmail: string;
  uploadedAt: string;
  createdAt?: Timestamp;
}

export interface ShiftAssignment {
  id: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  shiftLabel: string;
  startDate: string;
  endDate?: string;
  expectedStart: string;
  expectedEnd: string;
  shiftHours: number;
  notes?: string;
  createdAt?: Timestamp;
  createdBy: string;
}

export interface AttendanceLog {
  id: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  teamId?: string;
  workDate: string;
  checkInIso: string;
  checkOutIso: string;
  workedMinutes: number;
  expectedShiftMinutes: number;
  overtimeMinutes: number;
  approvedOvertimeMinutes: number;
  overtimeStatus: OvertimeStatus;
  overtimeApprovedBy?: string;
  overtimeApprovedAt?: string;
  lateMinutes: number;
  earlyLeaveMinutes?: number;
  attendanceFlag?: AttendanceFlag;
  policyOverrideReason?: string;
  punchStatus?: PunchStatus;
  resolvedBy?: string;
  resolvedAt?: string;
  resolutionNote?: string;
  missingCheckoutWaived?: boolean;
  status: AttendanceStatus;
  shiftLabel: string;
  source: AttendanceSource;
  notes?: string;
  isHoliday: boolean;
  holidayTitle?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  updatedBy: string;
}

export interface Holiday {
  id: string;
  title: string;
  date: string;
  type: HolidayType;
  isPaid: boolean;
  scope: 'all' | 'specific';
  employeeIds: string[];
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy: string;
}

export interface LeaveType {
  id: string;
  code: string;
  name: string;
  isPaid: boolean;
  annualQuota: number;
  accrualMode: LeaveAccrualMode;
  isActive: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy: string;
}

export interface LeaveBalance {
  id: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  year: number;
  leaveTypeId: string;
  leaveTypeCode: string;
  allocated: number;
  used: number;
  pending: number;
  updatedAt?: Timestamp;
  updatedBy: string;
}

export interface LeaveRequest {
  id: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  leaveTypeId: string;
  leaveTypeCode: string;
  isPaid: boolean;
  startDate: string;
  endDate: string;
  totalDays: number;
  isHalfDay: boolean;
  halfDaySlot?: HalfDaySlot;
  reason: string;
  status: LeaveRequestStatus;
  unpaidOverflowDays: number;
  approvedBy?: string;
  approvedAt?: string;
  rejectionReason?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy: string;
}

export interface Loan {
  id: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  principalAmount: number;
  monthlyInstallment: number;
  disbursedAt: string;
  status: LoanStatus;
  approvedBy?: string;
  approvedAt?: string;
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy: string;
}

export interface LoanRepayment {
  id: string;
  loanId: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  payrollRunId?: string;
  amount: number;
  source: LoanRepaymentSource;
  idempotencyKey: string;
  recordedAt: string;
  notes?: string;
  createdAt?: Timestamp;
  createdBy: string;
}

export interface PayrollAdjustment {
  id: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  period: string;
  category: AdjustmentCategory;
  subType: string;
  amount: number;
  reason: string;
  status: AdjustmentStatus;
  appliedRunId: string;
  isArrear?: boolean;
  sourcePeriod?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy: string;
}

export interface AdjustmentBreakdownItem {
  id: string;
  category: AdjustmentCategory;
  subType: string;
  amount: number;
  reason: string;
}

export interface LoanRepaymentBreakdownItem {
  loanId: string;
  amount: number;
  idempotencyKey: string;
}

export interface StatutoryBreakdownItem {
  ruleId: string;
  code: StatutoryCode;
  label: string;
  amount: number;
}

export interface PayrollRun {
  id: string;
  period: string;
  status: PayrollRunStatus;
  overtimeFormula: OvertimeFormula;
  overtimeMultiplier: number;
  totalEmployees: number;
  totalGross: number;
  totalOvertimePay: number;
  totalAllowances: number;
  totalDeductions: number;
  totalNetPayable: number;
  publishedToEmployees?: boolean;
  missingCheckoutWaivedBy?: string;
  missingCheckoutWaivedReason?: string;
  notes?: string;
  finalizedAt?: string;
  finalizedBy?: string;
  lockedAt?: string;
  lockedBy?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy: string;
}

export interface PayrollItem {
  id: string;
  runId: string;
  period: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  employeeRole: string;
  bankSummary?: string;
  baseSalary: number;
  proratedBase: number;
  isProrated?: boolean;
  eligibleCalendarDays?: number;
  standardMonthlyHours: number;
  dailyShiftHours: number;
  calendarDaysInMonth?: number;
  hourlyRate: number;
  overtimeFormula: string;
  overtimeMultiplier: number;
  workedHours: number;
  overtimeHours: number;
  pendingOvertimeHours?: number;
  overtimePay: number;
  allowancesTotal: number;
  bonusesTotal: number;
  deductionsTotal: number;
  unpaidOffDays: number;
  unpaidDeduction: number;
  halfDayCount?: number;
  halfDayDeduction?: number;
  leaveUnpaidDays?: number;
  leaveDeduction?: number;
  loanDeductionsTotal?: number;
  loanRepaymentBreakdown?: LoanRepaymentBreakdownItem[];
  statutoryDeductionsTotal?: number;
  statutoryBreakdown?: StatutoryBreakdownItem[];
  latePolicySuggestedCount?: number;
  latePolicySuggestedDeduction?: number;
  paidHolidayDays: number;
  lateCount: number;
  lateMinutesTotal: number;
  lateNotes?: string;
  holidayNotes?: string;
  shiftNotes?: string;
  adjustmentBreakdown: AdjustmentBreakdownItem[];
  netPayable: number;
  paidAmount?: number;
  dueAmount?: number;
  payoutStatus: PayoutStatus;
  publishedToEmployee?: boolean;
  paidAt?: string;
  ledgerEntryId?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CashLedgerEntry {
  id: string;
  date: string;
  direction: LedgerDirection;
  category: LedgerCategory;
  amount: number;
  employeeId?: string;
  employeeCode?: string;
  employeeName?: string;
  paymentMethod: PaymentMethod;
  reference?: string;
  notes?: string;
  payrollRunId?: string;
  payrollItemId?: string;
  createdAt?: Timestamp;
  createdBy: string;
}

export interface FnfSettlement {
  id: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  exitDate: string;
  proratedSalary: number;
  leaveEncashment: number;
  overtimeDue: number;
  pendingLoanDeduction: number;
  manualAdjustments: number;
  netSettlement: number;
  status: FnfStatus;
  settledAt?: string;
  approvedBy?: string;
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy: string;
}

export interface AttendanceBreak {
  id: string;
  attendanceLogId: string;
  employeeId: string;
  employeeCode: string;
  workDate: string;
  breakStartAt: string;
  breakEndAt: string;
  breakType: BreakType;
  isPaid: boolean;
  durationMinutes: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  updatedBy: string;
}

export interface AttendanceCorrectionRequest {
  id: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  attendanceLogId?: string;
  requestDate: string;
  requestedCheckIn: string;
  requestedCheckOut: string;
  reason: string;
  status: CorrectionStatus;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNote?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy: string;
}

export interface PayrollLock {
  period: string;
  runId: string;
  lockedAt: string;
  lockedBy: string;
}

export interface PayrollPayout {
  id: string;
  payrollItemId: string;
  runId: string;
  period: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  amount: number;
  paymentMethod: PaymentMethod;
  referenceNo?: string;
  paidAt: string;
  recordedBy: string;
  notes?: string;
  ledgerEntryId: string;
  idempotencyKey?: string;
  createdAt?: Timestamp;
}

export interface StatutoryDeductionRule {
  id: string;
  code: StatutoryCode;
  label: string;
  isEnabled: boolean;
  calcMode: StatutoryCalcMode;
  value: number;
  minSalaryThreshold: number;
  effectiveFrom: string;
  updatedAt?: Timestamp;
  updatedBy: string;
}

export interface AuditLog {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  actorUid: string;
  actorEmail: string;
  metadataJson?: string;
  timestamp?: Timestamp;
}

export interface AlertDismissal {
  id: string;
  uid: string;
  alertKey: string;
  snoozedUntil: string;
  updatedAt?: Timestamp;
}

export type AppRoute =
  | 'dashboard'
  | 'employees'
  | 'employee-detail'
  | 'attendance'
  | 'leaves'
  | 'loans'
  | 'holidays'
  | 'payroll'
  | 'accounts'
  | 'exports'
  | 'audit'
  | 'settings';
