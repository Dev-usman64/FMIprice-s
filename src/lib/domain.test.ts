import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildShiftIsoPair,
  calculateFnfSettlement,
  calculateHalfDayDeduction,
  calculateHourlyRate,
  calculateLateThresholdSuggestion,
  calculateLeaveDayCount,
  calculateNetWorkedMinutes,
  calculateProratedSalary,
  calculateStatutoryDeductions,
  computeAttendanceMetrics,
  computeEmployeePayrollDraft,
  computeLoanRemainingBalance,
  derivePayoutSummary,
  detectMissingCheckout,
  getDaysInMonth,
} from './pkt';
import {
  canAccessRouteWithPermissions,
  deriveRolePermissions,
  getRolePermissions,
  hasAnyDashboardPermission,
} from './rbac';
import {
  identifierDocId,
  looksLikePhone,
  normalizePhoneE164,
  normalizeUsername,
} from './security';
import type {
  CompanySettings,
  Employee,
  Loan,
  LoanRepayment,
  StatutoryDeductionRule,
} from '../types/hr';

const baseSettings: CompanySettings = {
  companyName: 'PayLedger Studio',
  timezone: 'Asia/Karachi',
  currency: 'PKR',
  overtimeFormula: 'calendar_day_div_shift_hours',
  overtimeMultiplier: 1,
  defaultMonthlyHours: 300,
  defaultDailyShiftHours: 10,
  graceMinutes: 15,
  overtimeGraceMinutes: 20,
  earlyLeaveGraceMinutes: 10,
  lateThresholdCount: 3,
  latePenaltyMode: 'half_day',
  latePenaltyValue: 0,
  halfDayDeductionMode: 'half_of_daily',
  halfDayDeductionValue: 50,
  missingCheckoutHours: 16,
  employeePayslipAccessEnabled: false,
  employeeLeaveRequestEnabled: false,
  standardStartTime: '09:00',
  workingDaysPerMonth: 30,
  updatedBy: 'test',
};

const baseEmployee: Employee = {
  id: 'emp_1',
  code: 'EMP-001',
  fullName: 'Ali Raza',
  role: 'Analyst',
  baseMonthlySalary: 60000,
  dailyShiftHours: 10,
  monthlyShiftHours: 300,
  standardStartTime: '09:00',
  status: 'active',
  joinDate: '2025-01-01',
  currentShiftLabel: 'Morning',
  createdBy: 'test',
};

test('getDaysInMonth handles Feb 28 (non-leap) and Feb 29 (leap)', () => {
  assert.equal(getDaysInMonth('2025-02'), 28);
  assert.equal(getDaysInMonth('2024-02'), 29);
  assert.equal(getDaysInMonth('2026-01'), 31);
  assert.equal(getDaysInMonth('2026-04'), 30);
});

test('calculateHourlyRate uses actual calendar days for Feb 28 vs Feb 29 vs 31-day month', () => {
  const feb25 = calculateHourlyRate(baseEmployee, baseSettings, '2025-02');
  const feb24 = calculateHourlyRate(baseEmployee, baseSettings, '2024-02');
  assert.equal(feb25.daysInMonth, 28);
  assert.equal(feb25.hourlyRate, 214.29);
  assert.equal(feb24.daysInMonth, 29);
  assert.equal(feb24.hourlyRate, 206.9);
});

test('overnight shift across month-end computes exact duration', () => {
  const pair = buildShiftIsoPair('2026-01-31', '22:00', '06:00');
  assert.equal(pair.isOvernight, true);
  assert.ok(pair.checkOutIso > pair.checkInIso);
  const metrics = computeAttendanceMetrics({
    workDate: '2026-01-31',
    checkInIso: pair.checkInIso,
    checkOutIso: pair.checkOutIso,
    expectedStartHHMM: '22:00',
    expectedEndHHMM: '06:00',
    expectedShiftHours: 8,
    graceMinutes: 15,
    overtimeGraceMinutes: 20,
  });
  assert.equal(metrics.workedMinutes, 480);
  assert.equal(metrics.overtimeMinutes, 0);
  assert.equal(metrics.earlyLeaveMinutes, 0);
  assert.equal(metrics.punchStatus, 'complete');
});

test('20-minute OT grace buffer suppresses minor extra minutes and flags >20m as pending', () => {
  const p19 = buildShiftIsoPair('2026-03-10', '09:00', '19:19');
  const m19 = computeAttendanceMetrics({
    workDate: '2026-03-10',
    checkInIso: p19.checkInIso,
    checkOutIso: p19.checkOutIso,
    expectedStartHHMM: '09:00',
    expectedShiftHours: 10,
    graceMinutes: 15,
    overtimeGraceMinutes: 20,
  });
  assert.equal(m19.overtimeMinutes, 0);
  assert.equal(m19.overtimeStatus, 'none');

  const p21 = buildShiftIsoPair('2026-03-10', '09:00', '19:21');
  const m21 = computeAttendanceMetrics({
    workDate: '2026-03-10',
    checkInIso: p21.checkInIso,
    checkOutIso: p21.checkOutIso,
    expectedStartHHMM: '09:00',
    expectedShiftHours: 10,
    graceMinutes: 15,
    overtimeGraceMinutes: 20,
  });
  assert.equal(m21.overtimeMinutes, 21);
  assert.equal(m21.overtimeStatus, 'pending');
});

test('late coming and early leave flags and threshold suggestions work cleanly', () => {
  const pair = buildShiftIsoPair('2026-03-12', '09:30', '18:00');
  const m = computeAttendanceMetrics({
    workDate: '2026-03-12',
    checkInIso: pair.checkInIso,
    checkOutIso: pair.checkOutIso,
    expectedStartHHMM: '09:00',
    expectedEndHHMM: '19:00',
    expectedShiftHours: 10,
    graceMinutes: 15,
    earlyLeaveGraceMinutes: 10,
    overtimeGraceMinutes: 20,
  });
  assert.equal(m.lateMinutes, 30);
  assert.equal(m.earlyLeaveMinutes, 60);
  assert.equal(m.attendanceFlag, 'late_and_early');

  const sug = calculateLateThresholdSuggestion({
    lateCount: 6,
    dailyRate: 2000,
    thresholdCount: 3,
    penaltyMode: 'half_day',
    penaltyValue: 0,
  });
  assert.equal(sug.triggerCount, 2);
  assert.equal(sug.suggestedDeduction, 2000);
});

test('half-day leave calculation and payroll deduction modes', () => {
  assert.equal(calculateLeaveDayCount('2026-03-10', '2026-03-10', true), 0.5);
  assert.equal(calculateLeaveDayCount('2026-03-10', '2026-03-12', false), 3);
  assert.equal(
    calculateHalfDayDeduction({
      halfDayCount: 2,
      dailyRate: 2000,
      mode: 'half_of_daily',
      value: 50,
    }),
    2000,
  );
  assert.equal(
    calculateHalfDayDeduction({
      halfDayCount: 2,
      dailyRate: 2000,
      mode: 'fixed_amount',
      value: 750,
    }),
    1500,
  );
});

test('missing checkout detection respects timeout hours', () => {
  const inIso = new Date('2026-03-01T04:00:00.000Z').toISOString();
  const after10h = new Date('2026-03-01T14:00:00.000Z').getTime();
  const after17h = new Date('2026-03-01T21:00:00.000Z').getTime();
  assert.equal(
    detectMissingCheckout({ checkInIso: inIso, checkOutIso: '', punchStatus: 'open', status: 'in_progress' }, after10h, 16),
    false,
  );
  assert.equal(
    detectMissingCheckout({ checkInIso: inIso, checkOutIso: '', punchStatus: 'open', status: 'in_progress' }, after17h, 16),
    true,
  );
});

test('loan remaining balance and idempotent payroll draft deduction', () => {
  const loan: Loan = {
    id: 'loan_1',
    employeeId: 'emp_1',
    employeeCode: 'EMP-001',
    employeeName: 'Ali Raza',
    principalAmount: 10000,
    monthlyInstallment: 4000,
    disbursedAt: '2026-01-01',
    status: 'active',
    createdBy: 'test',
  };
  const repayments: LoanRepayment[] = [
    {
      id: 'lrep_1',
      loanId: 'loan_1',
      employeeId: 'emp_1',
      employeeCode: 'EMP-001',
      employeeName: 'Ali Raza',
      amount: 7500,
      source: 'payroll_deduction',
      idempotencyKey: 'lrep_run_2026-01_loan_1',
      recordedAt: '2026-01-31T00:00:00Z',
      createdBy: 'test',
    },
  ];
  const bal = computeLoanRemainingBalance(loan, repayments);
  assert.equal(bal.totalRepaid, 7500);
  assert.equal(bal.remainingBalance, 2500);

  // Payroll draft should cap installment at remaining balance (2500, not 4000)
  const draft = computeEmployeePayrollDraft({
    employee: baseEmployee,
    period: '2026-02',
    settings: baseSettings,
    attendanceLogs: [],
    holidays: [],
    adjustments: [],
    shiftAssignments: [],
    loans: [loan],
    loanRepayments: repayments,
    runId: 'run_2026-02',
  });
  assert.equal(draft.loanDeductionsTotal, 2500);
  assert.equal(draft.loanRepaymentBreakdown[0].idempotencyKey, 'lrep_run_2026-02_loan_1');
});

test('mid-month joining proration and FnF settlement calculate cleanly', () => {
  const prorated = calculateProratedSalary({
    monthlySalary: 60000,
    period: '2026-04', // 30 days
    joinDate: '2026-04-16', // 15 eligible days (16..30)
  });
  assert.equal(prorated.daysInMonth, 30);
  assert.equal(prorated.eligibleCalendarDays, 15);
  assert.equal(prorated.isProrated, true);
  assert.equal(prorated.proratedBase, 30000);

  const fnf = calculateFnfSettlement({
    monthlySalary: 60000,
    exitDate: '2026-04-10', // 10 days = 20000
    unusedPaidLeaveDays: 2, // 2 * 2000 = 4000
    approvedOvertimeMinutes: 300, // 5h * 200 = 1000
    standardShiftHours: 10,
    pendingLoanDeduction: 5000,
    manualAdjustments: -500,
  });
  assert.equal(fnf.proratedSalary, 20000);
  assert.equal(fnf.leaveEncashment, 4000);
  assert.equal(fnf.overtimeDue, 1000);
  assert.equal(fnf.netSettlement, 19500);
});

test('break deduction handles none, fixed_deduction threshold, and punch_tracked unpaid breaks', () => {
  assert.equal(
    calculateNetWorkedMinutes({ grossMinutes: 600, breakPolicyMode: 'none' }).netWorkedMinutes,
    600,
  );
  assert.equal(
    calculateNetWorkedMinutes({
      grossMinutes: 240,
      breakPolicyMode: 'fixed_deduction',
      defaultBreakMinutes: 30,
      fixedBreakThresholdMinutes: 300,
    }).netWorkedMinutes,
    240,
  );
  assert.equal(
    calculateNetWorkedMinutes({
      grossMinutes: 480,
      breakPolicyMode: 'fixed_deduction',
      defaultBreakMinutes: 30,
      fixedBreakThresholdMinutes: 300,
    }).netWorkedMinutes,
    450,
  );
  assert.equal(
    calculateNetWorkedMinutes({
      grossMinutes: 600,
      breakPolicyMode: 'punch_tracked',
      breaks: [
        { durationMinutes: 45, isPaid: false },
        { durationMinutes: 15, isPaid: true },
      ],
    }).netWorkedMinutes,
    555,
  );
});

test('partial payout summary derives unpaid, partial, and paid balances accurately', () => {
  assert.deepEqual(derivePayoutSummary(50000, []), {
    paidAmount: 0,
    dueAmount: 50000,
    payoutStatus: 'unpaid',
  });
  assert.deepEqual(derivePayoutSummary(50000, [{ amount: 30000 }]), {
    paidAmount: 30000,
    dueAmount: 20000,
    payoutStatus: 'partial',
  });
  assert.deepEqual(derivePayoutSummary(50000, [{ amount: 30000 }, { amount: 20000 }]), {
    paidAmount: 50000,
    dueAmount: 0,
    payoutStatus: 'paid',
  });
});

test('statutory deductions stay zero when disabled and evaluate when enabled', () => {
  const rules: StatutoryDeductionRule[] = [
    {
      id: 'stat_tax',
      code: 'tax',
      label: 'Income Tax',
      isEnabled: false,
      calcMode: 'percent_of_basic',
      value: 5,
      minSalaryThreshold: 50000,
      effectiveFrom: '2026-01-01',
      updatedBy: 'test',
    },
    {
      id: 'stat_eobi',
      code: 'eobi',
      label: 'EOBI',
      isEnabled: true,
      calcMode: 'fixed',
      value: 370,
      minSalaryThreshold: 30000,
      effectiveFrom: '2026-01-01',
      updatedBy: 'test',
    },
  ];
  const res = calculateStatutoryDeductions({
    basicSalary: 60000,
    period: '2026-03',
    rules,
  });
  assert.equal(res.total, 370);
  assert.equal(res.breakdown.length, 1);
  assert.equal(res.breakdown[0].code, 'eobi');
});

test('multi-admin RBAC matrix enforces strict role separation', () => {
  const owner = getRolePermissions('super_admin');
  const hr = getRolePermissions('hr');
  const acc = getRolePermissions('accountant');

  assert.equal(owner.canManageRoles, true);
  assert.equal(owner.canLockPayroll, true);

  assert.equal(hr.canManageAttendance, true);
  assert.equal(hr.canRecordPayouts, false);
  assert.equal(hr.canManageRoles, false);

  assert.equal(acc.canRecordPayouts, true);
  assert.equal(acc.canManageLedger, true);
  assert.equal(acc.canManageAttendance, false);
  assert.equal(acc.canLockPayroll, false);
});

test('username and E.164 phone normalization produce collision-free identifier keys', () => {
  assert.equal(normalizeUsername('  Ali_Raza  '), 'ali_raza');
  assert.equal(normalizePhoneE164('0300-1234567'), '+923001234567');
  assert.equal(normalizePhoneE164('923001234567'), '+923001234567');
  assert.equal(normalizePhoneE164('+92 300 1234567'), '+923001234567');
  assert.equal(normalizePhoneE164('3001234567'), '+923001234567');
  assert.equal(normalizePhoneE164('abc'), null);
  assert.equal(looksLikePhone('03001234567'), true);
  assert.equal(looksLikePhone('ali_raza'), false);

  const uKey = identifierDocId('username', 'ali_raza');
  const pKey = identifierDocId('phone', '+923001234567');
  assert.equal(uKey, 'user_ali_raza');
  assert.equal(pKey, 'phone_923001234567');
  assert.match(uKey, /^[a-zA-Z0-9_-]+$/);
  assert.match(pKey, /^[a-zA-Z0-9_-]+$/);
});

test('dynamic RBAC permission derivation enforces team scoping and employee zero-admin access', () => {
  const teamLead = deriveRolePermissions([
    'attendance.read_team',
    'performance.read_team',
    'performance.write',
  ]);
  assert.equal(teamLead.isTeamScoped, true);
  assert.equal(teamLead.canReadAllAttendance, false);
  assert.equal(teamLead.canReadTeamAttendance, true);
  assert.equal(teamLead.canManagePayroll, false);
  assert.equal(canAccessRouteWithPermissions(teamLead, 'attendance'), true);
  assert.equal(canAccessRouteWithPermissions(teamLead, 'payroll'), false);
  assert.equal(canAccessRouteWithPermissions(teamLead, 'settings'), false);

  const emp = deriveRolePermissions([]);
  assert.equal(hasAnyDashboardPermission(emp), false);
  assert.equal(canAccessRouteWithPermissions(emp, 'dashboard'), false);
  assert.equal(canAccessRouteWithPermissions(emp, 'employees'), false);

  const mgmt = deriveRolePermissions([
    'employees.read',
    'attendance.read_all',
    'payroll.read',
    'performance.read_team',
  ]);
  assert.equal(mgmt.isTeamScoped, false);
  assert.equal(mgmt.canReadPayroll, true);
  assert.equal(mgmt.canManagePayroll, false);
  assert.equal(canAccessRouteWithPermissions(mgmt, 'payroll'), true);
  assert.equal(canAccessRouteWithPermissions(mgmt, 'accounts'), false);
});


