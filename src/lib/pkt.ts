import type {
  AlertDismissal,
  AppRoute,
  AttendanceBreak,
  AttendanceFlag,
  AttendanceLog,
  BreakPolicyMode,
  CompanySettings,
  Employee,
  Holiday,
  LeaveRequest,
  Loan,
  LoanRepayment,
  LoanRepaymentBreakdownItem,
  OvertimeStatus,
  PayrollAdjustment,
  PayrollPayout,
  PayrollRun,
  PayoutStatus,
  PunchStatus,
  ShiftAssignment,
  StatutoryBreakdownItem,
  StatutoryDeductionRule,
} from '../types/hr';

export const PKT_TIMEZONE = 'Asia/Karachi';

export function formatPKR(amount: number, showDecimals = false): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const formatted = new Intl.NumberFormat('en-PK', {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(Math.round(showDecimals ? safe * 100 : safe) / (showDecimals ? 100 : 1));
  return `Rs. ${formatted}`;
}

export function getTodayPktDate(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: PKT_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

export function getCurrentPktPeriod(now: Date = new Date()): string {
  return getTodayPktDate(now).slice(0, 7);
}

/**
 * Returns actual calendar days in a YYYY-MM month (28, 29, 30, or 31).
 */
export function getDaysInMonth(period: string): number {
  const match = /^(\d{4})-(\d{2})$/.exec(period);
  if (!match) return 30;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return 30;
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function formatPktTime(iso: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-PK', {
    timeZone: PKT_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

export function formatPktDateTime(iso: string | Date): string {
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-PK', {
    timeZone: PKT_TIMEZONE,
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

export function formatPktDateLabel(ymd: string): string {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd || '—';
  const date = new Date(`${ymd}T12:00:00+05:00`);
  return new Intl.DateTimeFormat('en-PK', {
    timeZone: PKT_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatPeriodLabel(period: string): string {
  if (!period || !/^\d{4}-\d{2}$/.test(period)) return period;
  const date = new Date(`${period}-15T12:00:00+05:00`);
  return new Intl.DateTimeFormat('en-PK', {
    timeZone: PKT_TIMEZONE,
    month: 'long',
    year: 'numeric',
  }).format(date);
}

export function formatMinutesAsHours(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes || 0));
  const hrs = Math.floor(safe / 60);
  const mins = safe % 60;
  return `${hrs}h ${String(mins).padStart(2, '0')}m`;
}

export function pktDateTimeToIso(ymd: string, hhmm: string): string {
  if (!ymd || !hhmm) return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd) || !/^\d{2}:\d{2}$/.test(hhmm)) return '';
  const date = new Date(`${ymd}T${hhmm}:00+05:00`);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString();
}

export function isoToPktHHMM(iso: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: PKT_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const h = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const m = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${h === '24' ? '00' : h}:${m}`;
}

export function addDaysYmd(ymd: string, days: number): string {
  const d = new Date(`${ymd}T12:00:00+05:00`);
  d.setUTCDate(d.getUTCDate() + days);
  return getTodayPktDate(d);
}

export function computeExpectedEndHHMM(startHHMM: string, shiftHours: number): string {
  const m = /^(\d{2}):(\d{2})$/.exec(startHHMM);
  if (!m) return '19:00';
  const startTotal = Number(m[1]) * 60 + Number(m[2]);
  const endTotal = (startTotal + Math.round((shiftHours || 10) * 60)) % 1440;
  const h = Math.floor(endTotal / 60);
  const min = endTotal % 60;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

export function buildShiftIsoPair(
  workDate: string,
  checkInHHMM: string,
  checkOutHHMM: string,
): { checkInIso: string; checkOutIso: string; isOvernight: boolean } {
  const checkInIso = checkInHHMM ? pktDateTimeToIso(workDate, checkInHHMM) : '';
  if (!checkOutHHMM) {
    return { checkInIso, checkOutIso: '', isOvernight: false };
  }
  let outDate = workDate;
  let isOvernight = false;
  if (checkInHHMM && checkOutHHMM <= checkInHHMM) {
    outDate = addDaysYmd(workDate, 1);
    isOvernight = true;
  }
  const checkOutIso = pktDateTimeToIso(outDate, checkOutHHMM);
  return { checkInIso, checkOutIso, isOvernight };
}

export function resolveShiftForDate(
  employee: Employee,
  workDate: string,
  shiftAssignments: ShiftAssignment[],
): { shiftLabel: string; expectedStart: string; expectedEnd: string; shiftHours: number } {
  const matching = shiftAssignments
    .filter(
      (s) =>
        s.employeeId === employee.id &&
        s.startDate <= workDate &&
        (!s.endDate || s.endDate >= workDate),
    )
    .sort((a, b) => b.startDate.localeCompare(a.startDate));

  if (matching.length > 0) {
    const s = matching[0];
    return {
      shiftLabel: s.shiftLabel,
      expectedStart: s.expectedStart,
      expectedEnd: s.expectedEnd || computeExpectedEndHHMM(s.expectedStart, s.shiftHours),
      shiftHours: s.shiftHours,
    };
  }
  const expectedStart = employee.standardStartTime || '09:00';
  const shiftHours = employee.dailyShiftHours || 10;
  return {
    shiftLabel: employee.currentShiftLabel || 'Morning',
    expectedStart,
    expectedEnd: computeExpectedEndHHMM(expectedStart, shiftHours),
    shiftHours,
  };
}

export interface ComputedAttendance {
  workedMinutes: number;
  expectedShiftMinutes: number;
  overtimeMinutes: number;
  overtimeStatus: OvertimeStatus;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  attendanceFlag: AttendanceFlag;
  punchStatus: PunchStatus;
  status: AttendanceLog['status'];
}

export function computeAttendanceMetrics(params: {
  workDate: string;
  checkInIso: string;
  checkOutIso: string;
  expectedStartHHMM: string;
  expectedEndHHMM?: string;
  expectedShiftHours: number;
  graceMinutes: number;
  earlyLeaveGraceMinutes?: number;
  overtimeGraceMinutes?: number;
  holiday?: Holiday | null;
}): ComputedAttendance {
  const expectedShiftMinutes = Math.round((params.expectedShiftHours || 10) * 60);
  const otBuffer = params.overtimeGraceMinutes ?? 20;
  const earlyGrace = params.earlyLeaveGraceMinutes ?? 10;

  if (params.holiday && !params.checkInIso) {
    return {
      workedMinutes: 0,
      expectedShiftMinutes,
      overtimeMinutes: 0,
      overtimeStatus: 'none',
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
      attendanceFlag: '',
      punchStatus: 'complete',
      status: params.holiday.isPaid ? 'holiday' : 'off_day',
    };
  }

  if (!params.checkInIso) {
    return {
      workedMinutes: 0,
      expectedShiftMinutes,
      overtimeMinutes: 0,
      overtimeStatus: 'none',
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
      attendanceFlag: '',
      punchStatus: 'complete',
      status: 'absent',
    };
  }

  const checkInMs = new Date(params.checkInIso).getTime();
  let lateMinutes = 0;

  if (params.expectedStartHHMM && /^\d{2}:\d{2}$/.test(params.expectedStartHHMM)) {
    const expectedStartIso = pktDateTimeToIso(params.workDate, params.expectedStartHHMM);
    const expectedMs = new Date(expectedStartIso).getTime();
    const diffMin = Math.round((checkInMs - expectedMs) / 60000);
    if (diffMin > (params.graceMinutes ?? 15) && diffMin < 600) {
      lateMinutes = diffMin;
    }
  }

  if (!params.checkOutIso) {
    return {
      workedMinutes: 0,
      expectedShiftMinutes,
      overtimeMinutes: 0,
      overtimeStatus: 'none',
      lateMinutes,
      earlyLeaveMinutes: 0,
      attendanceFlag: lateMinutes > 0 ? 'late' : '',
      punchStatus: 'open',
      status: 'in_progress',
    };
  }

  let checkOutMs = new Date(params.checkOutIso).getTime();
  if (checkOutMs < checkInMs) {
    checkOutMs += 24 * 60 * 60 * 1000;
  }

  const rawWorked = Math.round((checkOutMs - checkInMs) / 60000);
  const workedMinutes = Math.max(0, Math.min(1440, rawWorked));

  // Early leave check against active shift expected end (handles overnight shifts)
  let earlyLeaveMinutes = 0;
  if (params.expectedStartHHMM && /^\d{2}:\d{2}$/.test(params.expectedStartHHMM)) {
    const resolvedEndHHMM =
      params.expectedEndHHMM && /^\d{2}:\d{2}$/.test(params.expectedEndHHMM)
        ? params.expectedEndHHMM
        : computeExpectedEndHHMM(params.expectedStartHHMM, params.expectedShiftHours || 10);
    const expectedStartIso = pktDateTimeToIso(params.workDate, params.expectedStartHHMM);
    const endDate =
      resolvedEndHHMM <= params.expectedStartHHMM ? addDaysYmd(params.workDate, 1) : params.workDate;
    const expectedEndIso = pktDateTimeToIso(endDate, resolvedEndHHMM);
    const expectedEndMs = new Date(expectedEndIso).getTime();
    if (expectedEndMs > new Date(expectedStartIso).getTime()) {
      const earlyDiff = Math.round((expectedEndMs - checkOutMs) / 60000);
      if (earlyDiff > earlyGrace && earlyDiff < 720) {
        earlyLeaveMinutes = earlyDiff;
      }
    }
  }

  // Configurable OT grace buffer (default 20 min): minor extra minutes do NOT trigger overtime
  const rawExtra = workedMinutes - expectedShiftMinutes;
  const overtimeMinutes = rawExtra > otBuffer ? rawExtra : 0;
  const overtimeStatus: OvertimeStatus = overtimeMinutes > 0 ? 'pending' : 'none';

  let status: AttendanceLog['status'] = 'present';
  if (workedMinutes > 0 && workedMinutes < expectedShiftMinutes * 0.6) {
    status = 'half_day';
  } else if (lateMinutes > 0) {
    status = 'late';
  }

  let attendanceFlag: AttendanceFlag = '';
  if (lateMinutes > 0 && earlyLeaveMinutes > 0) {
    attendanceFlag = 'late_and_early';
  } else if (lateMinutes > 0) {
    attendanceFlag = 'late';
  } else if (earlyLeaveMinutes > 0) {
    attendanceFlag = 'early_leave';
  }

  return {
    workedMinutes,
    expectedShiftMinutes,
    overtimeMinutes,
    overtimeStatus,
    lateMinutes,
    earlyLeaveMinutes,
    attendanceFlag,
    punchStatus: 'complete',
    status,
  };
}

/**
 * Detects whether an open attendance record has exceeded the missing check-out timeout.
 */
export function detectMissingCheckout(
  log: Pick<AttendanceLog, 'checkInIso' | 'checkOutIso' | 'punchStatus' | 'status'>,
  nowMs: number = Date.now(),
  timeoutHours: number = 16,
): boolean {
  if (!log.checkInIso || log.checkOutIso) return false;
  if (log.punchStatus === 'resolved_manual' || log.punchStatus === 'complete') return false;
  if (log.punchStatus === 'missing_checkout') return true;
  const inMs = new Date(log.checkInIso).getTime();
  if (Number.isNaN(inMs)) return false;
  const elapsedHours = (nowMs - inMs) / 3600000;
  return elapsedHours >= Math.max(1, timeoutHours);
}

/**
 * Evaluates rolling/monthly late threshold policy as a draft/suggested adjustment.
 * Never mutates historical attendance records.
 */
export function calculateLateThresholdSuggestion(params: {
  lateCount: number;
  dailyRate: number;
  thresholdCount: number;
  penaltyMode: NonNullable<CompanySettings['latePenaltyMode']>;
  penaltyValue: number;
}): { triggerCount: number; suggestedDeduction: number } {
  const { lateCount, dailyRate, thresholdCount, penaltyMode, penaltyValue } = params;
  if (!thresholdCount || thresholdCount <= 0 || penaltyMode === 'flag_only' || lateCount < thresholdCount) {
    return { triggerCount: 0, suggestedDeduction: 0 };
  }
  const triggerCount = Math.floor(lateCount / thresholdCount);
  if (penaltyMode === 'half_day') {
    return { triggerCount, suggestedDeduction: Math.round(triggerCount * dailyRate * 0.5) };
  }
  if (penaltyMode === 'fixed_amount') {
    return { triggerCount, suggestedDeduction: Math.round(triggerCount * Math.max(0, penaltyValue)) };
  }
  // daily_fraction
  const fraction = penaltyValue > 0 ? Math.min(1, penaltyValue) : 0.5;
  return { triggerCount, suggestedDeduction: Math.round(triggerCount * dailyRate * fraction) };
}

/**
 * Computes half-day leave/attendance deduction according to payroll policy settings.
 */
export function calculateHalfDayDeduction(params: {
  halfDayCount: number;
  dailyRate: number;
  mode: NonNullable<CompanySettings['halfDayDeductionMode']>;
  value: number;
}): number {
  const { halfDayCount, dailyRate, mode, value } = params;
  if (halfDayCount <= 0) return 0;
  if (mode === 'fixed_amount') {
    return Math.round(halfDayCount * Math.max(0, value));
  }
  if (mode === 'percent') {
    const pct = value > 0 ? Math.min(100, value) : 50;
    return Math.round(halfDayCount * dailyRate * (pct / 100));
  }
  // default: half_of_daily
  return Math.round(halfDayCount * dailyRate * 0.5);
}

/**
 * Computes exact leave days between inclusive YYYY-MM-DD dates (0.5 for half-day).
 */
export function calculateLeaveDayCount(
  startDate: string,
  endDate: string,
  isHalfDay: boolean,
): number {
  if (isHalfDay) return 0.5;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) return 0;
  const s = new Date(`${startDate}T12:00:00+05:00`).getTime();
  const e = new Date(`${endDate}T12:00:00+05:00`).getTime();
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return 0;
  return Math.round((e - s) / 86400000) + 1;
}

/**
 * Returns leave days falling within a specific YYYY-MM payroll period.
 */
export function getLeaveDaysInPeriod(
  req: Pick<LeaveRequest, 'startDate' | 'endDate' | 'isHalfDay' | 'totalDays'>,
  period: string,
): number {
  if (req.isHalfDay) {
    return req.startDate.startsWith(period) ? 0.5 : 0;
  }
  const daysInMonth = getDaysInMonth(period);
  const periodStart = `${period}-01`;
  const periodEnd = `${period}-${String(daysInMonth).padStart(2, '0')}`;
  const effStart = req.startDate > periodStart ? req.startDate : periodStart;
  const effEnd = req.endDate < periodEnd ? req.endDate : periodEnd;
  if (effEnd < effStart) return 0;
  return calculateLeaveDayCount(effStart, effEnd, false);
}

/**
 * Computes live remaining loan balance from principal minus sum of repayments.
 */
export function computeLoanRemainingBalance(
  loan: Pick<Loan, 'id' | 'principalAmount'>,
  repayments: Pick<LoanRepayment, 'loanId' | 'amount'>[],
): { totalRepaid: number; remainingBalance: number } {
  const totalRepaid = Math.round(
    repayments
      .filter((r) => r.loanId === loan.id)
      .reduce((sum, r) => sum + (Number(r.amount) || 0), 0),
  );
  const remainingBalance = Math.max(0, Math.round((Number(loan.principalAmount) || 0) - totalRepaid));
  return { totalRepaid, remainingBalance };
}

/**
 * Computes mid-month joining/exit calendar-day salary proration.
 * Formula: (monthly_salary / days_in_month) * eligible_calendar_days
 */
export function calculateProratedSalary(params: {
  monthlySalary: number;
  period: string;
  joinDate?: string;
  exitDate?: string;
}): {
  daysInMonth: number;
  eligibleCalendarDays: number;
  proratedBase: number;
  isProrated: boolean;
} {
  const daysInMonth = getDaysInMonth(params.period);
  const periodStart = `${params.period}-01`;
  const periodEnd = `${params.period}-${String(daysInMonth).padStart(2, '0')}`;
  const effectiveStart =
    params.joinDate && /^\d{4}-\d{2}-\d{2}$/.test(params.joinDate) && params.joinDate > periodStart
      ? params.joinDate
      : periodStart;
  const effectiveEnd =
    params.exitDate && /^\d{4}-\d{2}-\d{2}$/.test(params.exitDate) && params.exitDate < periodEnd
      ? params.exitDate
      : periodEnd;

  if (effectiveEnd < effectiveStart) {
    return { daysInMonth, eligibleCalendarDays: 0, proratedBase: 0, isProrated: true };
  }
  const eligibleCalendarDays = calculateLeaveDayCount(effectiveStart, effectiveEnd, false);
  const isProrated = eligibleCalendarDays < daysInMonth;
  const proratedBase = isProrated
    ? Math.round((params.monthlySalary / Math.max(1, daysInMonth)) * eligibleCalendarDays)
    : Math.round(params.monthlySalary);

  return { daysInMonth, eligibleCalendarDays, proratedBase, isProrated };
}

/**
 * Computes draft Full & Final (FnF) settlement figures for an exiting employee.
 */
export function calculateFnfSettlement(params: {
  monthlySalary: number;
  exitDate: string;
  joinDate?: string;
  unusedPaidLeaveDays: number;
  approvedOvertimeMinutes: number;
  standardShiftHours: number;
  pendingLoanDeduction: number;
  manualAdjustments: number;
}): {
  proratedSalary: number;
  leaveEncashment: number;
  overtimeDue: number;
  pendingLoanDeduction: number;
  manualAdjustments: number;
  netSettlement: number;
  dailyRate: number;
  hourlyRate: number;
} {
  const period = params.exitDate.slice(0, 7);
  const proration = calculateProratedSalary({
    monthlySalary: params.monthlySalary,
    period,
    joinDate: params.joinDate,
    exitDate: params.exitDate,
  });
  const dailyRate = params.monthlySalary / Math.max(1, proration.daysInMonth);
  const hourlyRate = dailyRate / Math.max(1, params.standardShiftHours || 10);
  const leaveEncashment = Math.round(Math.max(0, params.unusedPaidLeaveDays) * dailyRate);
  const overtimeDue = Math.round((Math.max(0, params.approvedOvertimeMinutes) / 60) * hourlyRate);
  const pendingLoanDeduction = Math.round(Math.max(0, params.pendingLoanDeduction));
  const manualAdjustments = Math.round(params.manualAdjustments || 0);
  const netSettlement = Math.round(
    proration.proratedBase + leaveEncashment + overtimeDue - pendingLoanDeduction + manualAdjustments,
  );
  return {
    proratedSalary: proration.proratedBase,
    leaveEncashment,
    overtimeDue,
    pendingLoanDeduction,
    manualAdjustments,
    netSettlement,
    dailyRate: Math.round(dailyRate * 100) / 100,
    hourlyRate: Math.round(hourlyRate * 100) / 100,
  };
}

/**
 * Computes net worked minutes after applying break policy rules.
 */
export function calculateNetWorkedMinutes(params: {
  grossMinutes: number;
  breakPolicyMode?: BreakPolicyMode;
  defaultBreakMinutes?: number;
  fixedBreakThresholdMinutes?: number;
  breaks?: Pick<AttendanceBreak, 'durationMinutes' | 'isPaid'>[];
}): { breakDeductionMinutes: number; netWorkedMinutes: number } {
  const gross = Math.max(0, Math.round(params.grossMinutes || 0));
  const mode = params.breakPolicyMode ?? 'none';

  if (mode === 'punch_tracked') {
    const unpaidBreakMins = (params.breaks || [])
      .filter((b) => !b.isPaid)
      .reduce((sum, b) => sum + Math.max(0, Math.round(b.durationMinutes || 0)), 0);
    return {
      breakDeductionMinutes: unpaidBreakMins,
      netWorkedMinutes: Math.max(0, gross - unpaidBreakMins),
    };
  }

  if (mode === 'fixed_deduction') {
    const threshold = params.fixedBreakThresholdMinutes ?? 300; // > 5h default
    const defaultBreak = Math.max(0, Math.round(params.defaultBreakMinutes ?? 30));
    if (gross > threshold && defaultBreak > 0) {
      return {
        breakDeductionMinutes: defaultBreak,
        netWorkedMinutes: Math.max(0, gross - defaultBreak),
      };
    }
  }

  return { breakDeductionMinutes: 0, netWorkedMinutes: gross };
}

/**
 * Derives paid amount, due balance, and payout status from split salary payouts.
 */
export function derivePayoutSummary(
  netPayable: number,
  payouts: Pick<PayrollPayout, 'amount'>[],
): { paidAmount: number; dueAmount: number; payoutStatus: PayoutStatus } {
  const safeNet = Math.max(0, Math.round(netPayable || 0));
  const paidAmount = Math.round(
    payouts.reduce((sum, p) => sum + Math.max(0, Number(p.amount) || 0), 0),
  );
  const dueAmount = Math.max(0, safeNet - paidAmount);
  let payoutStatus: PayoutStatus = 'unpaid';
  if (paidAmount > 0 && paidAmount < safeNet) {
    payoutStatus = 'partial';
  } else if (paidAmount >= safeNet && safeNet > 0) {
    payoutStatus = 'paid';
  } else if (safeNet === 0) {
    payoutStatus = 'paid';
  }
  return { paidAmount, dueAmount, payoutStatus };
}

/**
 * Evaluates optional statutory deduction rules (Tax, EOBI, Provident Fund).
 * Disabled rules (isEnabled=false) produce zero deduction.
 */
export function calculateStatutoryDeductions(params: {
  basicSalary: number;
  period: string;
  rules: StatutoryDeductionRule[];
}): { total: number; breakdown: StatutoryBreakdownItem[] } {
  const periodEnd = `${params.period}-${String(getDaysInMonth(params.period)).padStart(2, '0')}`;
  const breakdown: StatutoryBreakdownItem[] = [];
  let total = 0;

  for (const rule of params.rules) {
    if (!rule.isEnabled) continue;
    if (rule.effectiveFrom && rule.effectiveFrom > periodEnd) continue;
    if (params.basicSalary < (rule.minSalaryThreshold || 0)) continue;
    const amount =
      rule.calcMode === 'percent_of_basic'
        ? Math.round(params.basicSalary * (Math.max(0, rule.value) / 100))
        : Math.round(Math.max(0, rule.value));
    if (amount > 0) {
      breakdown.push({
        ruleId: rule.id,
        code: rule.code,
        label: rule.label,
        amount,
      });
      total += amount;
    }
  }
  return { total, breakdown };
}

/**
 * Computes hourly rate using calendar days in month (28/29/30/31) by default:
 *   daily_rate = monthly_salary / days_in_month
 *   hourly_rate = daily_rate / standard_shift_hours
 */
export function calculateHourlyRate(
  employee: Employee,
  settings: CompanySettings,
  period: string = getCurrentPktPeriod(),
): { dailyRate: number; hourlyRate: number; daysInMonth: number } {
  const monthlySalary = employee.baseMonthlySalary || 0;
  const daysInMonth = getDaysInMonth(period);
  const dailyHours = employee.dailyShiftHours || settings.defaultDailyShiftHours || 10;

  if (settings.overtimeFormula === 'daily_rate_div_hours') {
    const workingDays = settings.workingDaysPerMonth || 26;
    const dailyRate = monthlySalary / Math.max(1, workingDays);
    return {
      dailyRate: Math.round(dailyRate * 100) / 100,
      hourlyRate: Math.round((dailyRate / Math.max(1, dailyHours)) * 100) / 100,
      daysInMonth: workingDays,
    };
  }

  if (settings.overtimeFormula === 'monthly_rate_div_hours') {
    const monthlyHours =
      employee.monthlyShiftHours || settings.defaultMonthlyHours || daysInMonth * dailyHours;
    const dailyRate = monthlySalary / Math.max(1, daysInMonth);
    return {
      dailyRate: Math.round(dailyRate * 100) / 100,
      hourlyRate: Math.round((monthlySalary / Math.max(1, monthlyHours)) * 100) / 100,
      daysInMonth,
    };
  }

  // Default final rule: calendar_day_div_shift_hours
  const dailyRate = monthlySalary / Math.max(1, daysInMonth);
  const hourlyRate = dailyRate / Math.max(1, dailyHours);
  return {
    dailyRate: Math.round(dailyRate * 100) / 100,
    hourlyRate: Math.round(hourlyRate * 100) / 100,
    daysInMonth,
  };
}

export function computeEmployeePayrollDraft(params: {
  employee: Employee;
  period: string;
  settings: CompanySettings;
  attendanceLogs: AttendanceLog[];
  holidays: Holiday[];
  adjustments: PayrollAdjustment[];
  shiftAssignments: ShiftAssignment[];
  leaveRequests?: LeaveRequest[];
  loans?: Loan[];
  loanRepayments?: LoanRepayment[];
  statutoryRules?: StatutoryDeductionRule[];
  runId?: string;
}) {
  const {
    employee,
    period,
    settings,
    attendanceLogs,
    holidays,
    adjustments,
    shiftAssignments,
    leaveRequests = [],
    loans = [],
    loanRepayments = [],
    statutoryRules = [],
    runId = `run_${period}`,
  } = params;

  const monthLogs = attendanceLogs.filter(
    (l) => l.employeeId === employee.id && l.workDate.startsWith(period),
  );
  const monthHolidays = holidays.filter(
    (h) =>
      h.date.startsWith(period) &&
      (h.scope === 'all' || h.employeeIds.includes(employee.id)),
  );
  const empAdjustments = adjustments.filter(
    (a) => a.employeeId === employee.id && a.period === period && a.status !== 'cancelled',
  );

  const workedMinutes = monthLogs.reduce((sum, l) => sum + (l.workedMinutes || 0), 0);

  // Mandatory HR approval gate: ONLY approved overtime minutes enter payroll!
  const approvedOvertimeMinutes = monthLogs
    .filter((l) => l.overtimeStatus === 'approved')
    .reduce((sum, l) => sum + (l.approvedOvertimeMinutes || 0), 0);
  const pendingOvertimeMinutes = monthLogs
    .filter((l) => l.overtimeStatus === 'pending')
    .reduce((sum, l) => sum + (l.overtimeMinutes || 0), 0);

  const lateLogs = monthLogs.filter(
    (l) => (l.lateMinutes || 0) > 0 && l.attendanceFlag !== 'policy_waived',
  );
  const lateMinutesTotal = lateLogs.reduce((sum, l) => sum + (l.lateMinutes || 0), 0);

  const { dailyRate, hourlyRate, daysInMonth } = calculateHourlyRate(employee, settings, period);
  const overtimeHours = Math.round((approvedOvertimeMinutes / 60) * 100) / 100;
  const pendingOvertimeHours = Math.round((pendingOvertimeMinutes / 60) * 100) / 100;
  const workedHours = Math.round((workedMinutes / 60) * 100) / 100;
  const multiplier = settings.overtimeMultiplier || 1;
  const overtimePay = Math.round(overtimeHours * hourlyRate * multiplier);

  const paidHolidayDays = monthHolidays.filter((h) => h.isPaid).length;
  const holidayUnpaidCount = monthHolidays.filter((h) => !h.isPaid).length;
  const logUnpaidCount = monthLogs.filter(
    (l) => l.status === 'absent' || l.status === 'off_day',
  ).length;
  const loggedHolidayDates = new Set(monthLogs.filter((l) => l.isHoliday).map((l) => l.workDate));
  const extraUnpaidHolidays = monthHolidays.filter(
    (h) => !h.isPaid && !loggedHolidayDates.has(h.date),
  ).length;
  const unpaidOffDays = logUnpaidCount + extraUnpaidHolidays;
  const unpaidDeduction = Math.round(unpaidOffDays * dailyRate);

  // Half-day deductions from attendance logs + approved half-day unpaid leaves
  const halfDayAttCount = monthLogs.filter((l) => l.status === 'half_day').length;
  const empApprovedLeaves = leaveRequests.filter(
    (lr) => lr.employeeId === employee.id && lr.status === 'approved',
  );
  let leaveHalfDayUnpaidCount = 0;
  let leaveUnpaidDays = 0;

  for (const lr of empApprovedLeaves) {
    const daysInPeriod = getLeaveDaysInPeriod(lr, period);
    if (daysInPeriod <= 0) continue;
    if (!lr.isPaid) {
      if (lr.isHalfDay) {
        leaveHalfDayUnpaidCount += 1;
      } else {
        leaveUnpaidDays += daysInPeriod;
      }
    } else if ((lr.unpaidOverflowDays || 0) > 0) {
      // Clamp overflow to days actually inside this period
      leaveUnpaidDays += Math.min(daysInPeriod, lr.unpaidOverflowDays);
    }
  }

  const halfDayCount = halfDayAttCount + leaveHalfDayUnpaidCount;
  const halfDayDeduction = calculateHalfDayDeduction({
    halfDayCount,
    dailyRate,
    mode: settings.halfDayDeductionMode ?? 'half_of_daily',
    value: settings.halfDayDeductionValue ?? 50,
  });
  const leaveDeduction = Math.round(leaveUnpaidDays * dailyRate);

  // Rolling/monthly late penalty SUGGESTION (draft/suggested only — not silently deducted)
  const lateSuggestion = calculateLateThresholdSuggestion({
    lateCount: lateLogs.length,
    dailyRate,
    thresholdCount: settings.lateThresholdCount ?? 0,
    penaltyMode: settings.latePenaltyMode ?? 'flag_only',
    penaltyValue: settings.latePenaltyValue ?? 0,
  });

  // Active loan installments capped at live remaining balance (with deterministic idempotency key)
  const loanRepaymentBreakdown: LoanRepaymentBreakdownItem[] = [];
  let loanDeductionsTotal = 0;
  for (const loan of loans) {
    if (loan.employeeId !== employee.id || loan.status !== 'active') continue;
    const idempotencyKey = `lrep_${runId}_${loan.id}`;
    // Skip double deduction if already recorded for this run
    const existingForRun = loanRepayments.find(
      (r) => r.loanId === loan.id && r.idempotencyKey === idempotencyKey,
    );
    if (existingForRun) {
      loanRepaymentBreakdown.push({
        loanId: loan.id,
        amount: existingForRun.amount,
        idempotencyKey,
      });
      loanDeductionsTotal += existingForRun.amount;
      continue;
    }
    const { remainingBalance } = computeLoanRemainingBalance(loan, loanRepayments);
    if (remainingBalance <= 0) continue;
    const installment = Math.min(Math.round(loan.monthlyInstallment || 0), remainingBalance);
    if (installment > 0) {
      loanRepaymentBreakdown.push({ loanId: loan.id, amount: installment, idempotencyKey });
      loanDeductionsTotal += installment;
    }
  }

  const allowancesTotal = Math.round(
    empAdjustments
      .filter((a) => a.category === 'allowance')
      .reduce((s, a) => s + a.amount, 0),
  );
  const bonusesTotal = Math.round(
    empAdjustments
      .filter((a) => a.category === 'bonus')
      .reduce((s, a) => s + a.amount, 0),
  );
  const manualDeductionsTotal = Math.round(
    empAdjustments
      .filter((a) => a.category === 'deduction' || a.category === 'loan_repayment')
      .reduce((s, a) => s + a.amount, 0),
  );
  const deductionsTotal = manualDeductionsTotal + loanDeductionsTotal;

  const proration = calculateProratedSalary({
    monthlySalary: employee.baseMonthlySalary,
    period,
    joinDate: employee.joinDate,
    exitDate: employee.exitDate || employee.leftDate,
  });
  const statutory = calculateStatutoryDeductions({
    basicSalary: proration.proratedBase,
    period,
    rules: statutoryRules,
  });

  const proratedBase = Math.max(
    0,
    Math.round(proration.proratedBase - unpaidDeduction - halfDayDeduction - leaveDeduction),
  );
  const netPayable = Math.max(
    0,
    Math.round(
      proratedBase + overtimePay + allowancesTotal + bonusesTotal - deductionsTotal - statutory.total,
    ),
  );

  const lateNotes = lateLogs
    .slice(0, 8)
    .map((l) => `${l.workDate.slice(5)}: ${l.lateMinutes}m late`)
    .join('; ')
    .slice(0, 780);

  const holidayNotes = monthHolidays
    .slice(0, 8)
    .map((h) => `${h.date.slice(5)} ${h.title} (${h.isPaid ? 'Paid' : 'Unpaid'})`)
    .join('; ')
    .slice(0, 780);

  const monthShifts = shiftAssignments
    .filter((s) => s.employeeId === employee.id)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
    .slice(-5);
  const shiftNotes = monthShifts
    .map(
      (s) =>
        `${s.startDate.slice(5)}${s.endDate ? `–${s.endDate.slice(5)}` : '+'} ${s.shiftLabel} (${s.expectedStart}-${s.expectedEnd})`,
    )
    .join('; ')
    .slice(0, 780);

  const bankSummary = [employee.bankName, employee.bankAccountNumber]
    .filter(Boolean)
    .join(' · ')
    .slice(0, 150);

  return {
    baseSalary: employee.baseMonthlySalary,
    proratedBase,
    isProrated: proration.isProrated,
    eligibleCalendarDays: proration.eligibleCalendarDays,
    standardMonthlyHours: employee.monthlyShiftHours || settings.defaultMonthlyHours,
    dailyShiftHours: employee.dailyShiftHours || settings.defaultDailyShiftHours,
    calendarDaysInMonth: daysInMonth,
    hourlyRate,
    overtimeFormula: settings.overtimeFormula,
    overtimeMultiplier: multiplier,
    workedHours,
    overtimeHours,
    pendingOvertimeHours,
    overtimePay,
    allowancesTotal,
    bonusesTotal,
    deductionsTotal,
    unpaidOffDays,
    unpaidDeduction,
    halfDayCount,
    halfDayDeduction,
    leaveUnpaidDays,
    leaveDeduction,
    loanDeductionsTotal,
    loanRepaymentBreakdown,
    statutoryDeductionsTotal: statutory.total,
    statutoryBreakdown: statutory.breakdown,
    latePolicySuggestedCount: lateSuggestion.triggerCount,
    latePolicySuggestedDeduction: lateSuggestion.suggestedDeduction,
    paidHolidayDays,
    holidayUnpaidCount,
    lateCount: lateLogs.length,
    lateMinutesTotal,
    lateNotes,
    holidayNotes,
    shiftNotes,
    bankSummary,
    adjustmentBreakdown: empAdjustments.slice(0, 40).map((a) => ({
      id: a.id,
      category: a.category,
      subType: a.subType,
      amount: a.amount,
      reason: a.reason || '',
    })),
    netPayable,
  };
}

export interface HrAlertItem {
  key: string;
  label: string;
  count: number;
  detail: string;
  route: AppRoute;
  tone: 'warning' | 'info' | 'danger';
}

export function buildHrAlertsSummary(params: {
  period: string;
  todayPkt?: string;
  attendanceLogs: AttendanceLog[];
  holidays: Holiday[];
  leaveRequests: LeaveRequest[];
  loans: Loan[];
  loanRepayments: LoanRepayment[];
  payrollRuns: PayrollRun[];
  missingCheckoutHours?: number;
  dismissals?: AlertDismissal[];
}): HrAlertItem[] {
  const today = params.todayPkt || getTodayPktDate();
  const next14 = addDaysYmd(today, 14);
  const nowIso = new Date().toISOString();
  const snoozedSet = new Set(
    (params.dismissals || [])
      .filter((d) => d.snoozedUntil && d.snoozedUntil > nowIso)
      .map((d) => d.alertKey),
  );

  const pendingOt = params.attendanceLogs.filter((l) => l.overtimeStatus === 'pending').length;
  const missingOuts = params.attendanceLogs.filter(
    (l) =>
      !l.missingCheckoutWaived &&
      (l.punchStatus === 'missing_checkout' ||
        detectMissingCheckout(l, Date.now(), params.missingCheckoutHours ?? 16)),
  ).length;
  const pendingLeaves = params.leaveRequests.filter((r) => r.status === 'pending').length;
  const upcomingHolidays = params.holidays.filter(
    (h) => h.date >= today && h.date <= next14,
  ).length;
  const activeLoansWithBalance = params.loans.filter((loan) => {
    if (loan.status !== 'active') return false;
    return computeLoanRemainingBalance(loan, params.loanRepayments).remainingBalance > 0;
  }).length;
  const activeRun = params.payrollRuns.find((r) => r.period === params.period);
  const unpaidPayrollCount = !activeRun || activeRun.status !== 'paid' ? 1 : 0;

  const candidates: HrAlertItem[] = [
    {
      key: 'pending_ot',
      label: 'Pending OT Approvals',
      count: pendingOt,
      detail: `${pendingOt} overtime record${pendingOt === 1 ? '' : 's'} awaiting HR decision`,
      route: 'attendance',
      tone: 'warning',
    },
    {
      key: 'missing_checkouts',
      label: 'Missing Check-Outs',
      count: missingOuts,
      detail: `${missingOuts} open punch${missingOuts === 1 ? '' : 'es'} past timeout`,
      route: 'attendance',
      tone: 'danger',
    },
    {
      key: 'pending_leaves',
      label: 'Pending Leave Requests',
      count: pendingLeaves,
      detail: `${pendingLeaves} leave request${pendingLeaves === 1 ? '' : 's'} awaiting review`,
      route: 'leaves',
      tone: 'warning',
    },
    {
      key: 'upcoming_holidays',
      label: 'Upcoming Holidays (14d)',
      count: upcomingHolidays,
      detail: `${upcomingHolidays} scheduled holiday${upcomingHolidays === 1 ? '' : 's'} next 2 weeks`,
      route: 'holidays',
      tone: 'info',
    },
    {
      key: 'unpaid_payroll',
      label: 'Active Period Payroll',
      count: unpaidPayrollCount,
      detail: !activeRun
        ? `${params.period} payroll draft not generated`
        : `${params.period} payroll status: ${activeRun.status}`,
      route: 'payroll',
      tone: 'warning',
    },
    {
      key: 'active_loans',
      label: 'Active Loan Deductions',
      count: activeLoansWithBalance,
      detail: `${activeLoansWithBalance} active loan${activeLoansWithBalance === 1 ? '' : 's'} due next run`,
      route: 'loans',
      tone: 'info',
    },
  ];

  return candidates.filter((item) => item.count > 0 && !snoozedSet.has(item.key));
}
