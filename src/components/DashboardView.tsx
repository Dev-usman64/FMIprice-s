import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BellOff,
  CalendarDays,
  Check,
  Clock,
  Copy,
  Info,
  Plus,
  Users,
  Wallet,
} from 'lucide-react';
import type {
  AlertDismissal,
  AppRoute,
  AttendanceLog,
  AuditLog,
  CashLedgerEntry,
  CompanySettings,
  Employee,
  Holiday,
  LeaveRequest,
  Loan,
  LoanRepayment,
  PayrollAdjustment,
  PayrollRun,
} from '../types/hr';
import {
  buildHrAlertsSummary,
  formatMinutesAsHours,
  formatPKR,
  formatPktDateLabel,
  getCurrentPktPeriod,
  getTodayPktDate,
} from '../lib/pkt';
import { snoozeAlert } from '../lib/hrService';
import { btnPrimaryCls, btnSecondaryCls, EmptyState, PageHeader } from './UI';

export function DashboardView({
  employees,
  attendanceLogs,
  holidays,
  adjustments,
  payrollRuns,
  ledger,
  auditLogs,
  settings,
  leaveRequests = [],
  loans = [],
  loanRepayments = [],
  alertDismissals = [],
  seeding,
  onSeedSample,
  onRefresh,
  onNavigate,
}: {
  employees: Employee[];
  attendanceLogs: AttendanceLog[];
  holidays: Holiday[];
  adjustments: PayrollAdjustment[];
  payrollRuns: PayrollRun[];
  ledger: CashLedgerEntry[];
  auditLogs: AuditLog[];
  settings: CompanySettings;
  leaveRequests?: LeaveRequest[];
  loans?: Loan[];
  loanRepayments?: LoanRepayment[];
  alertDismissals?: AlertDismissal[];
  seeding: boolean;
  onSeedSample: () => void;
  onRefresh?: () => Promise<void>;
  onNavigate: (route: AppRoute) => void;
}) {
  const [copiedLink, setCopiedLink] = useState(false);
  const [snoozingKey, setSnoozingKey] = useState<string | null>(null);
  const [localDismissed, setLocalDismissed] = useState<string[]>([]);
  const today = getTodayPktDate();
  const period = getCurrentPktPeriod();
  const activeEmployees = employees.filter((e) => e.status === 'active');
  const todayLogs = attendanceLogs.filter((l) => l.workDate === today);
  const checkedInCount = todayLogs.filter((l) => Boolean(l.checkInIso)).length;
  const lateTodayCount = todayLogs.filter((l) => l.lateMinutes > 0).length;
  const monthLogs = attendanceLogs.filter((l) => l.workDate.startsWith(period));
  const approvedOvertimeMins = monthLogs
    .filter((l) => l.overtimeStatus === 'approved')
    .reduce((s, l) => s + (l.approvedOvertimeMinutes || 0), 0);
  const pendingOvertimeLogs = monthLogs.filter(
    (l) => l.overtimeStatus === 'pending' || (!l.overtimeStatus && (l.overtimeMinutes || 0) > 0),
  );
  const basePayrollCommitment = activeEmployees.reduce((s, e) => s + e.baseMonthlySalary, 0);

  const alerts = buildHrAlertsSummary({
    period,
    todayPkt: today,
    attendanceLogs,
    holidays,
    leaveRequests,
    loans,
    loanRepayments,
    payrollRuns,
    missingCheckoutHours: settings.missingCheckoutHours ?? 16,
    dismissals: alertDismissals,
  }).filter((a) => !localDismissed.includes(a.key));

  const handleSnooze = async (alertKey: string) => {
    setSnoozingKey(alertKey);
    try {
      await snoozeAlert(alertKey, 24);
      setLocalDismissed((prev) => [...prev, alertKey]);
      if (onRefresh) await onRefresh();
    } finally {
      setSnoozingKey(null);
    }
  };

  const handleCopyPortalLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/#/me`);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Clipboard fallback not needed
    }
  };

  const pendingAdjustments = adjustments.filter((a) => a.status === 'pending' && a.period === period);
  const monthLedgerOut = ledger
    .filter((l) => l.date.startsWith(period) && l.direction === 'out')
    .reduce((s, l) => s + l.amount, 0);
  const monthLedgerIn = ledger
    .filter((l) => l.date.startsWith(period) && l.direction === 'in')
    .reduce((s, l) => s + l.amount, 0);

  const upcomingHolidays = holidays
    .filter((h) => h.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 4);

  const latestRun = payrollRuns[0];

  if (employees.length === 0) {
    return (
      <div>
        <PageHeader
          title="Overview"
          subtitle={`Today is ${formatPktDateLabel(today)} (PKT / Asia/Karachi)`}
          actions={
            <button type="button" onClick={() => onNavigate('employees')} className={btnPrimaryCls}>
              <Plus className="w-4 h-4" />
              Add First Employee
            </button>
          }
        />
        <EmptyState
          title="Set up your office roster"
          description="Add your team members manually, import a CSV sheet, or load a 5-employee sample office (10h shifts, calendar-day rate, HR-approved overtime) to explore attendance, payroll, payslips, and the cash ledger."
          action={
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={onSeedSample}
                disabled={seeding}
                className={btnPrimaryCls}
              >
                {seeding ? 'Loading Sample Data...' : 'Load Sample Office'}
              </button>
              <button
                type="button"
                onClick={() => onNavigate('exports')}
                className={btnSecondaryCls}
              >
                Import Employees CSV
              </button>
            </div>
          }
        />
      </div>
    );
  }

  // Last 7 days attendance bar summary
  const days: { ymd: string; label: string; present: number; late: number }[] = [];
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date(Date.now() - i * 86400000);
    const ymd = getTodayPktDate(d);
    const dayLogs = attendanceLogs.filter((l) => l.workDate === ymd && l.checkInIso);
    days.push({
      ymd,
      label: ymd.slice(8),
      present: dayLogs.length,
      late: dayLogs.filter((l) => l.lateMinutes > 0).length,
    });
  }
  const maxBar = Math.max(activeEmployees.length, 1);

  return (
    <div>
      <PageHeader
        title="Overview"
        subtitle={`${settings.companyName} · ${formatPktDateLabel(today)} · PKT (Asia/Karachi)`}
        actions={
          <>
            <button type="button" onClick={handleCopyPortalLink} className={btnSecondaryCls}>
              {copiedLink ? <Check className="w-4 h-4 text-[#0C5E46]" /> : <Copy className="w-4 h-4" />}
              {copiedLink ? 'Copied /me Link' : 'Copy /me Link'}
            </button>
            <button type="button" onClick={() => onNavigate('attendance')} className={btnSecondaryCls}>
              <Clock className="w-4 h-4" />
              {pendingOvertimeLogs.length > 0
                ? `Review OT (${pendingOvertimeLogs.length})`
                : 'Attendance'}
            </button>
            <button type="button" onClick={() => onNavigate('payroll')} className={btnPrimaryCls}>
              Run Monthly Payroll
              <ArrowRight className="w-4 h-4" />
            </button>
          </>
        }
      />

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-slate-200 bg-white rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200 mb-6 overflow-hidden">
        <div className="p-5">
          <p className="text-xs text-slate-500 font-medium">Active Staff</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {activeEmployees.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {checkedInCount} checked in today · {lateTodayCount} late
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500 font-medium">Base Monthly Payroll</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatPKR(basePayrollCommitment)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {pendingAdjustments.length} pending adjustments · {period}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500 font-medium">Approved OT ({period})</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatMinutesAsHours(approvedOvertimeMins)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {pendingOvertimeLogs.length > 0 ? (
              <span className="text-amber-700 font-medium">
                {pendingOvertimeLogs.length} pending HR approval
              </span>
            ) : (
              'All detected OT reviewed'
            )}{' '}
            · {settings.overtimeGraceMinutes ?? 20}m buffer
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500 font-medium">Cash Flow ({period})</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatPKR(monthLedgerOut)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Paid out · {formatPKR(monthLedgerIn)} recovered
          </p>
        </div>
      </div>

      {/* Dashboard Alert Center */}
      {alerts.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden mb-6">
          <div className="px-6 py-3 bg-slate-50/70 border-b border-slate-100 flex items-center justify-between gap-4">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
              Alert Center ({alerts.length})
            </h2>
            <span className="text-[11px] text-slate-500">
              Actionable reminders · Snooze hides per user for 24h
            </span>
          </div>
          <div className="divide-y divide-slate-100">
            {alerts.map((alert) => {
              const Icon = alert.tone === 'info' ? Info : AlertTriangle;
              const toneClass =
                alert.tone === 'danger'
                  ? 'text-red-700'
                  : alert.tone === 'warning'
                  ? 'text-amber-700'
                  : 'text-[#0C5E46]';
              return (
                <div
                  key={alert.key}
                  className="px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${toneClass}`} />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900">
                        {alert.label}{' '}
                        <span className="font-mono tabular-nums text-xs text-slate-500">
                          ({alert.count})
                        </span>
                      </div>
                      <p className="text-xs text-slate-500">{alert.detail}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onNavigate(alert.route)}
                      className="h-8 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 whitespace-nowrap cursor-pointer"
                    >
                      Open
                    </button>
                    <button
                      type="button"
                      disabled={snoozingKey === alert.key}
                      onClick={() => handleSnooze(alert.key)}
                      className="h-8 px-2.5 rounded-lg text-xs text-slate-500 hover:text-slate-900 hover:bg-slate-100 inline-flex items-center gap-1 whitespace-nowrap disabled:opacity-50 cursor-pointer"
                      title="Snooze for 24 hours"
                    >
                      <BellOff className="w-3.5 h-3.5" />
                      {snoozingKey === alert.key ? '...' : 'Snooze 24h'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Main 2-column content grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-6">
          {/* 7-day Attendance Activity */}
          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center justify-between gap-4 mb-6">
              <div>
                <h2 className="text-base font-semibold text-slate-900">7-Day Check-In Activity</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Daily check-ins vs. active roster ({activeEmployees.length} staff)
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('attendance')}
                className="text-xs font-medium text-[#0C5E46] hover:underline whitespace-nowrap cursor-pointer"
              >
                Open Attendance Grid
              </button>
            </div>
            <div className="grid grid-cols-7 gap-3 items-end h-40">
              {days.map((d) => {
                const heightPct = Math.round((d.present / maxBar) * 100);
                const latePct = d.present > 0 ? Math.round((d.late / d.present) * 100) : 0;
                return (
                  <div key={d.ymd} className="flex flex-col items-center gap-2 h-full justify-end">
                    <span className="text-[11px] font-mono tabular-nums text-slate-500">
                      {d.present}
                    </span>
                    <div className="w-full max-w-[44px] h-28 bg-slate-100 rounded-md overflow-hidden flex flex-col justify-end">
                      <div
                        className="w-full bg-[#0C5E46] transition-all duration-300 relative"
                        style={{ height: `${Math.max(d.present > 0 ? 10 : 0, heightPct)}%` }}
                      >
                        {d.late > 0 && (
                          <div
                            className="w-full bg-amber-500 absolute top-0 left-0 right-0"
                            style={{ height: `${latePct}%` }}
                          />
                        )}
                      </div>
                    </div>
                    <span className="text-[11px] font-mono text-slate-500">{d.label}</span>
                  </div>
                );
              })}
            </div>
            <div className="flex items-center gap-5 mt-4 pt-4 border-t border-slate-100 text-xs text-slate-500">
              <span>Emerald: On-time check-ins</span>
              <span aria-hidden="true">·</span>
              <span>Amber top segment: Late arrivals (&gt;{settings.graceMinutes}m grace)</span>
            </div>
          </div>

          {/* Today's Attendance Snapshot */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
              <h2 className="text-base font-semibold text-slate-900">Today&apos;s Roster Status</h2>
              <span className="text-xs text-slate-500 font-mono">{today}</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100 text-left text-xs text-slate-500">
                    <th className="py-3 px-6 font-medium">Employee</th>
                    <th className="py-3 px-4 font-medium">Shift</th>
                    <th className="py-3 px-4 font-medium">Check-In</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-6 font-medium text-right">Worked</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeEmployees.slice(0, 8).map((emp) => {
                    const log = todayLogs.find((l) => l.employeeId === emp.id);
                    const statusText = log
                      ? log.status.replace('_', ' ')
                      : 'No punch yet';
                    return (
                      <tr key={emp.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 px-6">
                          <div className="font-medium text-slate-900">{emp.fullName}</div>
                          <div className="text-xs text-slate-500 font-mono">{emp.code} · {emp.role}</div>
                        </td>
                        <td className="py-3 px-4 text-slate-600">{log?.shiftLabel || emp.currentShiftLabel}</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-700">
                          {log?.checkInIso
                            ? new Intl.DateTimeFormat('en-PK', {
                                timeZone: 'Asia/Karachi',
                                hour: '2-digit',
                                minute: '2-digit',
                                hour12: true,
                              }).format(new Date(log.checkInIso))
                            : '—'}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`text-xs font-medium capitalize ${
                              log?.status === 'present'
                                ? 'text-[#0C5E46]'
                                : log?.status === 'late'
                                ? 'text-amber-700'
                                : log?.status === 'absent'
                                ? 'text-red-700'
                                : 'text-slate-500'
                            }`}
                          >
                            {statusText}
                          </span>
                        </td>
                        <td className="py-3 px-6 text-right font-mono tabular-nums text-xs text-slate-700">
                          {log ? formatMinutesAsHours(log.workedMinutes) : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Right rail: Quick actions, upcoming holidays, latest audit */}
        <div className="lg:col-span-4 space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="text-base font-semibold text-slate-900 mb-3">Quick Links</h2>
            <div className="divide-y divide-slate-100 text-sm">
              <button
                type="button"
                onClick={() => onNavigate('employees')}
                className="w-full py-2.5 flex items-center justify-between text-slate-700 hover:text-[#0C5E46] cursor-pointer"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Users className="w-4 h-4 text-slate-400" />
                  Employees & Shifts
                </span>
                <span className="text-xs font-mono text-slate-400">{employees.length}</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('holidays')}
                className="w-full py-2.5 flex items-center justify-between text-slate-700 hover:text-[#0C5E46] cursor-pointer"
              >
                <span className="inline-flex items-center gap-2.5">
                  <CalendarDays className="w-4 h-4 text-slate-400" />
                  Holidays & Off-Days
                </span>
                <span className="text-xs font-mono text-slate-400">{holidays.length}</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('accounts')}
                className="w-full py-2.5 flex items-center justify-between text-slate-700 hover:text-[#0C5E46] cursor-pointer"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Wallet className="w-4 h-4 text-slate-400" />
                  Cash-Flow Ledger
                </span>
                <span className="text-xs font-mono text-slate-400">{ledger.length}</span>
              </button>
            </div>
            {latestRun && (
              <div className="mt-4 pt-4 border-t border-slate-100 text-xs text-slate-600">
                Latest payroll: <span className="font-mono font-medium text-slate-900">{latestRun.period}</span>{' '}
                · <span className="capitalize">{latestRun.status}</span> ·{' '}
                <span className="font-mono tabular-nums">{formatPKR(latestRun.totalNetPayable)}</span>
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="text-base font-semibold text-slate-900 mb-3">Upcoming Holidays</h2>
            {upcomingHolidays.length === 0 ? (
              <p className="text-xs text-slate-500">No upcoming holidays logged yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-sm">
                {upcomingHolidays.map((h) => (
                  <li key={h.id} className="py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-900">{h.title}</span>
                      <span className="text-xs font-mono text-slate-500">{h.date.slice(5)}</span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {h.isPaid ? 'Paid' : 'Unpaid'} · {h.scope === 'all' ? 'All staff' : `${h.employeeIds.length} staff`}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-semibold text-slate-900">Recent Activity</h2>
              <button
                type="button"
                onClick={() => onNavigate('audit')}
                className="text-xs font-medium text-[#0C5E46] hover:underline cursor-pointer"
              >
                View all
              </button>
            </div>
            {auditLogs.length === 0 ? (
              <p className="text-xs text-slate-500">Changes will appear here automatically.</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-xs">
                {auditLogs.slice(0, 5).map((log) => (
                  <li key={log.id} className="py-2.5">
                    <p className="text-slate-800 leading-snug">{log.summary}</p>
                    <p className="text-slate-400 mt-0.5 font-mono">
                      {log.actorEmail.split('@')[0]} · {log.action}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
