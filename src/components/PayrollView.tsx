import { useMemo, useState } from 'react';
import { Check, Download, Eye, EyeOff, FileText, Lock, Plus, RefreshCw } from 'lucide-react';
import type {
  AttendanceLog,
  CompanySettings,
  Employee,
  Holiday,
  LeaveRequest,
  Loan,
  LoanRepayment,
  PaymentMethod,
  PayrollAdjustment,
  PayrollItem,
  PayrollLock,
  PayrollPayout,
  PayrollRun,
  ShiftAssignment,
  StatutoryDeductionRule,
} from '../types/hr';
import {
  addAdjustment,
  addPayrollArrear,
  approvePayrollRun,
  finalizePayrollRun,
  generatePayrollDraft,
  lockPayrollRun,
  markPayrollItemPaid,
  togglePayrollRunPublish,
} from '../lib/hrService';
import { exportPayrollCsv } from '../lib/csv';
import {
  detectMissingCheckout,
  formatPeriodLabel,
  formatPKR,
  getCurrentPktPeriod,
} from '../lib/pkt';
import {
  btnPrimaryCls,
  btnSecondaryCls,
  EmptyState,
  Field,
  inputCls,
  Modal,
  PageHeader,
} from './UI';
import { PayslipModal } from './PayslipModal';
import { SplitPayoutModal } from './SplitPayoutModal';

export function PayrollView({
  employees,
  attendanceLogs,
  holidays,
  adjustments,
  shiftAssignments,
  payrollRuns,
  payrollItems,
  leaveRequests = [],
  loans = [],
  loanRepayments = [],
  statutoryRules = [],
  payrollLocks = [],
  payrollPayouts = [],
  canLockPayroll = false,
  canRecordPayouts = true,
  settings,
  onRefresh,
  onNotify,
}: {
  employees: Employee[];
  attendanceLogs: AttendanceLog[];
  holidays: Holiday[];
  adjustments: PayrollAdjustment[];
  shiftAssignments: ShiftAssignment[];
  payrollRuns: PayrollRun[];
  payrollItems: PayrollItem[];
  leaveRequests?: LeaveRequest[];
  loans?: Loan[];
  loanRepayments?: LoanRepayment[];
  statutoryRules?: StatutoryDeductionRule[];
  payrollLocks?: PayrollLock[];
  payrollPayouts?: PayrollPayout[];
  canLockPayroll?: boolean;
  canRecordPayouts?: boolean;
  settings: CompanySettings;
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error', text: string) => void;
}) {
  const [period, setPeriod] = useState(getCurrentPktPeriod());
  const [busy, setBusy] = useState(false);
  const [payslipItem, setPayslipItem] = useState<PayrollItem | null>(null);
  const [splitPayoutItem, setSplitPayoutItem] = useState<PayrollItem | null>(null);
  const [payModalItem, setPayModalItem] = useState<PayrollItem | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('bank_transfer');
  const [paymentRef, setPaymentRef] = useState('');
  const [waiveModalOpen, setWaiveModalOpen] = useState(false);
  const [waiverReason, setWaiverReason] = useState('');
  const [lockModalOpen, setLockModalOpen] = useState(false);

  // Arrear for locked/past month modal
  const [arrearModalOpen, setArrearModalOpen] = useState(false);
  const [arrearForm, setArrearForm] = useState({
    employeeId: '',
    targetPeriod: getCurrentPktPeriod(),
    category: 'allowance' as 'allowance' | 'bonus' | 'deduction',
    amount: '',
    reason: '',
  });

  // Quick manual adjustment modal
  const [adjModal, setAdjModal] = useState(false);
  const [adjForm, setAdjForm] = useState({
    employeeId: '',
    category: 'allowance' as PayrollAdjustment['category'],
    subType: 'Petrol',
    amount: '',
    reason: '',
  });

  const activeRun = useMemo(
    () => payrollRuns.find((r) => r.period === period) || null,
    [payrollRuns, period],
  );

  const runItems = useMemo(
    () =>
      activeRun
        ? payrollItems
            .filter((i) => i.runId === activeRun.id)
            .sort((a, b) => a.employeeCode.localeCompare(b.employeeCode))
        : [],
    [payrollItems, activeRun],
  );

  const periodAdjustments = useMemo(
    () => adjustments.filter((a) => a.period === period && a.status !== 'cancelled'),
    [adjustments, period],
  );

  const pendingOtLogsCount = useMemo(
    () =>
      attendanceLogs.filter(
        (l) =>
          l.workDate.startsWith(period) &&
          (l.overtimeStatus === 'pending' || (!l.overtimeStatus && l.overtimeMinutes > 0)),
      ).length,
    [attendanceLogs, period],
  );

  const unresolvedMissingCount = useMemo(
    () =>
      attendanceLogs.filter(
        (l) =>
          l.workDate.startsWith(period) &&
          !l.missingCheckoutWaived &&
          (l.punchStatus === 'missing_checkout' ||
            detectMissingCheckout(l, Date.now(), settings.missingCheckoutHours ?? 16)),
      ).length,
    [attendanceLogs, period, settings.missingCheckoutHours],
  );

  const isPeriodLocked = useMemo(
    () =>
      activeRun?.status === 'paid_locked' ||
      payrollLocks.some((l) => l.period === period),
    [activeRun, payrollLocks, period],
  );

  const handleGenerate = async () => {
    setBusy(true);
    try {
      await generatePayrollDraft({
        period,
        settings,
        employees,
        attendanceLogs,
        holidays,
        adjustments,
        shiftAssignments,
        leaveRequests,
        loans,
        loanRepayments,
        statutoryRules,
      });
      await onRefresh();
      onNotify('success', `Generated payroll draft for ${formatPeriodLabel(period)}.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to generate payroll.');
    } finally {
      setBusy(false);
    }
  };

  const handleApproveRun = async () => {
    if (!activeRun) return;
    setBusy(true);
    try {
      await approvePayrollRun(activeRun);
      await onRefresh();
      onNotify('success', `${period} payroll approved.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not approve payroll.');
    } finally {
      setBusy(false);
    }
  };

  const handleLockRun = async () => {
    if (!activeRun) return;
    setBusy(true);
    try {
      await lockPayrollRun(activeRun);
      await onRefresh();
      setLockModalOpen(false);
      onNotify('success', `${period} payroll is now permanently locked (paid_locked).`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not lock payroll.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddArrear = async (e: React.FormEvent) => {
    e.preventDefault();
    const emp = employees.find((x) => x.id === arrearForm.employeeId);
    const amount = Number(arrearForm.amount);
    if (!emp || !amount || amount <= 0 || !arrearForm.reason.trim()) {
      onNotify('error', 'Select employee, positive amount, and reason.');
      return;
    }
    setBusy(true);
    try {
      await addPayrollArrear({
        employee: emp,
        targetPeriod: arrearForm.targetPeriod,
        sourcePeriod: period,
        amount,
        category: arrearForm.category,
        reason: arrearForm.reason.trim(),
      });
      await onRefresh();
      setArrearModalOpen(false);
      setArrearForm({ ...arrearForm, amount: '', reason: '' });
      onNotify('success', `Arrear added to ${arrearForm.targetPeriod} referencing ${period}.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to add arrear.');
    } finally {
      setBusy(false);
    }
  };

  const handleFinalize = async (waiveMissingCheckouts = false) => {
    if (!activeRun) return;
    if (unresolvedMissingCount > 0 && !waiveMissingCheckouts) {
      setWaiveModalOpen(true);
      return;
    }
    setBusy(true);
    try {
      await finalizePayrollRun(activeRun, runItems, adjustments, {
        attendanceLogs,
        missingCheckoutHours: settings.missingCheckoutHours ?? 16,
        waiveMissingCheckouts,
        waiverReason,
        loans,
        loanRepayments,
      });
      await onRefresh();
      setWaiveModalOpen(false);
      setWaiverReason('');
      onNotify('success', `Finalized ${period} payroll & locked adjustments and loan deductions.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Finalize failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePublish = async () => {
    if (!activeRun) return;
    const next = !activeRun.publishedToEmployees;
    setBusy(true);
    try {
      await togglePayrollRunPublish(activeRun, runItems, next);
      await onRefresh();
      onNotify(
        'success',
        next
          ? `Published ${period} payslips for /me portal.`
          : `Unpublished ${period} payslips from /me portal.`,
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not update visibility.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmPaid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModalItem || !activeRun) return;
    setBusy(true);
    try {
      await markPayrollItemPaid({
        item: payModalItem,
        run: activeRun,
        paymentMethod,
        reference: paymentRef,
      });
      await onRefresh();
      setPayModalItem(null);
      setPaymentRef('');
      onNotify('success', `Recorded salary payout for ${payModalItem.employeeName}.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to record payout.');
    } finally {
      setBusy(false);
    }
  };

  const handleQuickAdj = async (e: React.FormEvent) => {
    e.preventDefault();
    const emp = employees.find((x) => x.id === adjForm.employeeId);
    const amount = Number(adjForm.amount);
    if (!emp || !amount || amount <= 0) {
      onNotify('error', 'Select an employee and enter a positive amount.');
      return;
    }
    setBusy(true);
    try {
      await addAdjustment({
        employee: emp,
        period,
        category: adjForm.category,
        subType: adjForm.subType,
        amount,
        reason: adjForm.reason,
      });
      await onRefresh();
      setAdjModal(false);
      setAdjForm({ ...adjForm, amount: '', reason: '' });
      onNotify('success', 'Adjustment saved. Re-run draft to include it.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save adjustment.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Payroll & Payslips"
        subtitle={`Monthly salary calculations · ${settings.overtimeFormula === 'calendar_day_div_shift_hours' ? 'Monthly ÷ Calendar Days ÷ Shift Hrs' : settings.overtimeFormula === 'daily_rate_div_hours' ? 'Daily ÷ Daily Hrs' : 'Monthly ÷ Monthly Hrs'} · ${settings.overtimeMultiplier.toFixed(1)}x Approved OT only`}
        actions={
          <>
            <button
              type="button"
              onClick={() => {
                setAdjForm({
                  ...adjForm,
                  employeeId: employees.find((e) => e.status === 'active')?.id || '',
                });
                setAdjModal(true);
              }}
              className={btnSecondaryCls}
            >
              <Plus className="w-4 h-4" />
              Add Adjustment
            </button>
            {runItems.length > 0 && (
              <button
                type="button"
                onClick={() => exportPayrollCsv(period, runItems)}
                className={btnSecondaryCls}
              >
                <Download className="w-4 h-4" />
                Export CSV
              </button>
            )}
            <button
              type="button"
              onClick={handleGenerate}
              disabled={busy || activeRun?.status === 'paid' || isPeriodLocked}
              className={btnPrimaryCls}
            >
              <RefreshCw className="w-4 h-4" />
              {activeRun ? 'Recalculate Draft' : 'Generate Draft'}
            </button>
          </>
        }
      />

      {/* Period Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div className="flex items-center gap-3">
          <label className="text-xs font-medium text-slate-600" htmlFor="pay-period">
            Pay Period
          </label>
          <input
            id="pay-period"
            type="month"
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            className="h-10 px-3 text-sm font-mono bg-white border border-slate-200 rounded-lg"
          />
          {activeRun && (
            <span className="text-xs font-medium text-slate-600 capitalize">
              · Status: {activeRun.status}
            </span>
          )}
        </div>

        <div className="flex items-center flex-wrap gap-2 self-start sm:self-auto">
          {activeRun &&
            (activeRun.status === 'approved' ||
              activeRun.status === 'finalized' ||
              activeRun.status === 'paid' ||
              activeRun.status === 'paid_locked') && (
              <button
                type="button"
                onClick={handleTogglePublish}
                disabled={busy}
                className="inline-flex items-center gap-2 h-9 px-3.5 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                {activeRun.publishedToEmployees ? (
                  <>
                    <EyeOff className="w-3.5 h-3.5" />
                    Unpublish Slips
                  </>
                ) : (
                  <>
                    <Eye className="w-3.5 h-3.5" />
                    Publish to /me
                  </>
                )}
              </button>
            )}
          {activeRun && activeRun.status === 'draft' && (
            <>
              <button
                type="button"
                onClick={handleApproveRun}
                disabled={busy}
                className="inline-flex items-center gap-2 h-9 px-3.5 text-xs font-medium bg-white border border-slate-200 text-slate-800 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                Approve Run
              </button>
              <button
                type="button"
                onClick={() => handleFinalize(false)}
                disabled={busy}
                className="inline-flex items-center gap-2 h-9 px-3.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                Finalize &amp; Lock Adjustments
              </button>
            </>
          )}
          {activeRun &&
            !isPeriodLocked &&
            canLockPayroll &&
            (activeRun.status === 'approved' ||
              activeRun.status === 'finalized' ||
              activeRun.status === 'paid') && (
              <button
                type="button"
                onClick={() => setLockModalOpen(true)}
                disabled={busy}
                className="inline-flex items-center gap-2 h-9 px-3.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                Lock Month (paid_locked)
              </button>
            )}
          {isPeriodLocked && (
            <button
              type="button"
              onClick={() => {
                setArrearForm({
                  ...arrearForm,
                  employeeId: employees.find((e) => e.status === 'active')?.id || '',
                  targetPeriod: getCurrentPktPeriod(),
                });
                setArrearModalOpen(true);
              }}
              className="inline-flex items-center gap-2 h-9 px-3.5 text-xs font-medium bg-white border border-slate-200 text-slate-800 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Arrear for Past Month
            </button>
          )}
        </div>
      </div>

      {isPeriodLocked && (
        <div className="mb-4 px-4 py-3 rounded-lg bg-slate-100 border border-slate-300 text-xs text-slate-800 flex items-center gap-2">
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span>
            <strong>Locked Month ({period}):</strong> Salary calculations and attendance logs are
            immutable. Split payouts remain allowed; use <strong>Add Arrear for Past Month</strong>{' '}
            for post-lock adjustments.
          </span>
        </div>
      )}

      {unresolvedMissingCount > 0 && activeRun?.status === 'draft' && (
        <div className="mb-4 px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-900">
          <strong>{unresolvedMissingCount} missing check-out record(s)</strong> in {period} must be
          resolved in Attendance (or explicitly waived with a reason) before finalizing payroll.
        </div>
      )}

      {pendingOtLogsCount > 0 && (
        <div className="mb-5 px-4 py-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
          <strong>{pendingOtLogsCount} attendance log(s)</strong> in {period} have detected overtime
          still <strong>Pending HR Approval</strong>. Unapproved overtime is excluded from payroll
          totals until approved in Attendance.
        </div>
      )}

      {!activeRun ? (
        <EmptyState
          title={`No payroll run for ${formatPeriodLabel(period)}`}
          description={`Generate a draft using active employees, logged attendance hours, overtime (${settings.overtimeMultiplier.toFixed(1)}x), holidays, and ${periodAdjustments.length} adjustment(s) for this period.`}
          action={
            <button type="button" onClick={handleGenerate} disabled={busy} className={btnPrimaryCls}>
              Generate {formatPeriodLabel(period)} Payroll
            </button>
          }
        />
      ) : (
        <>
          {/* Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-slate-200 bg-white rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200 mb-6 overflow-hidden">
            <div className="p-5">
              <p className="text-xs text-slate-500">Prorated Base</p>
              <p className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-slate-900">
                {formatPKR(activeRun.totalGross)}
              </p>
            </div>
            <div className="p-5">
              <p className="text-xs text-slate-500">Overtime Pay</p>
              <p className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-slate-900">
                {formatPKR(activeRun.totalOvertimePay)}
              </p>
            </div>
            <div className="p-5">
              <p className="text-xs text-slate-500">Allowances & Bonuses</p>
              <p className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-[#0C5E46]">
                +{formatPKR(activeRun.totalAllowances)}
              </p>
            </div>
            <div className="p-5">
              <p className="text-xs text-slate-500">Net Payable Total</p>
              <p className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-slate-900">
                {formatPKR(activeRun.totalNetPayable)}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                Deductions: -{formatPKR(activeRun.totalDeductions)}
              </p>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/60 text-left text-xs text-slate-500">
                    <th className="py-3 px-5 font-medium">Employee</th>
                    <th className="py-3 px-3 font-medium text-right">Base</th>
                    <th className="py-3 px-3 font-medium text-right">OT</th>
                    <th className="py-3 px-3 font-medium text-right">Allowances</th>
                    <th className="py-3 px-3 font-medium text-right">Deductions</th>
                    <th className="py-3 px-3 font-medium text-right">Net Payable</th>
                    <th className="py-3 px-3 font-medium">Status</th>
                    <th className="py-3 px-5 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {runItems.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-5">
                        <div className="font-medium text-slate-900">
                          {item.employeeName}
                          {item.isProrated && item.eligibleCalendarDays !== undefined ? (
                            <span className="ml-1.5 text-[10px] font-mono text-amber-800">
                              (Prorated {item.eligibleCalendarDays}d)
                            </span>
                          ) : null}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {item.employeeCode} · {item.workedHours.toFixed(1)}h · {item.lateCount} late
                        </div>
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums text-xs text-slate-700">
                        {formatPKR(item.proratedBase)}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums text-xs text-slate-700">
                        <div>{formatPKR(item.overtimePay)}</div>
                        <div className="text-[10px] text-slate-400">
                          {item.overtimeHours.toFixed(1)}h approved
                        </div>
                        {(item.pendingOvertimeHours ?? 0) > 0 && (
                          <div className="text-[10px] text-amber-700">
                            {(item.pendingOvertimeHours ?? 0).toFixed(1)}h pending (excl.)
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums text-xs text-[#0C5E46]">
                        +{formatPKR(item.allowancesTotal + item.bonusesTotal)}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums text-xs text-red-700">
                        <div>
                          -
                          {formatPKR(
                            item.deductionsTotal +
                              item.unpaidDeduction +
                              (item.halfDayDeduction ?? 0) +
                              (item.leaveDeduction ?? 0) +
                              (item.statutoryDeductionsTotal ?? 0),
                          )}
                        </div>
                        {(item.loanDeductionsTotal ?? 0) > 0 && (
                          <div className="text-[10px] text-slate-500">
                            incl. {formatPKR(item.loanDeductionsTotal ?? 0)} loan
                          </div>
                        )}
                        {(item.statutoryDeductionsTotal ?? 0) > 0 && (
                          <div className="text-[10px] text-slate-500">
                            incl. {formatPKR(item.statutoryDeductionsTotal ?? 0)} statutory
                          </div>
                        )}
                        {(item.latePolicySuggestedDeduction ?? 0) > 0 && (
                          <div className="text-[10px] text-amber-700">
                            +{formatPKR(item.latePolicySuggestedDeduction ?? 0)} late sug.
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {formatPKR(item.netPayable)}
                      </td>
                      <td className="py-3.5 px-3 text-xs capitalize">
                        <span
                          className={
                            item.payoutStatus === 'paid'
                              ? 'text-[#0C5E46] font-medium'
                              : item.payoutStatus === 'partial'
                              ? 'text-amber-700 font-medium'
                              : item.payoutStatus === 'approved'
                              ? 'text-slate-900 font-medium'
                              : 'text-slate-500'
                          }
                        >
                          {item.payoutStatus}
                        </span>
                        {item.payoutStatus === 'partial' && (
                          <div className="text-[10px] font-mono tabular-nums text-slate-500">
                            Due {formatPKR(item.dueAmount ?? item.netPayable)}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setPayslipItem(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            Payslip
                          </button>
                          {canRecordPayouts && item.payoutStatus !== 'paid' && (
                            <button
                              type="button"
                              onClick={() => setSplitPayoutItem(item)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-[#0C5E46] text-white rounded-md hover:bg-[#0A4B38] cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Payout
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Printable Payslip Modal */}
      <PayslipModal
        item={payslipItem}
        settings={settings}
        onClose={() => setPayslipItem(null)}
      />

      {/* Mark Paid -> Post to Cash Ledger */}
      <Modal
        open={Boolean(payModalItem)}
        onClose={() => setPayModalItem(null)}
        title="Record Salary Payout"
        subtitle={
          payModalItem
            ? `${payModalItem.employeeName} · ${formatPKR(payModalItem.netPayable)} will be posted to Cash Ledger`
            : ''
        }
      >
        <form onSubmit={handleConfirmPaid} className="space-y-4">
          <Field label="Payment Method">
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
              className={inputCls}
            >
              <option value="bank_transfer">Bank Transfer</option>
              <option value="cash">Cash</option>
              <option value="jazzcash">JazzCash</option>
              <option value="easypaisa">Easypaisa</option>
              <option value="cheque">Cheque</option>
            </select>
          </Field>
          <Field label="Reference / Slip Number (optional)">
            <input
              value={paymentRef}
              onChange={(e) => setPaymentRef(e.target.value)}
              className={`${inputCls} font-mono`}
              placeholder="TXN-98421"
            />
          </Field>
          <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
            <button type="button" onClick={() => setPayModalItem(null)} className={btnSecondaryCls}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className={btnPrimaryCls}>
              {busy ? 'Posting...' : 'Confirm & Post Payout'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Quick Adjustment Modal */}
      <Modal
        open={adjModal}
        onClose={() => setAdjModal(false)}
        title={`Add Adjustment (${period})`}
        subtitle="Add Petrol, Food, Travel, Bonus, Loan, or Manual Deduction"
      >
        <form onSubmit={handleQuickAdj} className="space-y-4">
          <Field label="Employee">
            <select
              value={adjForm.employeeId}
              onChange={(e) => setAdjForm({ ...adjForm, employeeId: e.target.value })}
              className={inputCls}
            >
              <option value="">Select employee...</option>
              {employees
                .filter((e) => e.status === 'active')
                .map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.code} · {e.fullName}
                  </option>
                ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Category">
              <select
                value={adjForm.category}
                onChange={(e) => {
                  const cat = e.target.value as PayrollAdjustment['category'];
                  setAdjForm({
                    ...adjForm,
                    category: cat,
                    subType:
                      cat === 'allowance'
                        ? 'Petrol'
                        : cat === 'bonus'
                        ? 'Bonus'
                        : cat === 'loan_advance'
                        ? 'Salary Advance'
                        : cat === 'loan_repayment'
                        ? 'Loan Recovery'
                        : 'Manual Deduction',
                  });
                }}
                className={inputCls}
              >
                <option value="allowance">Allowance (+)</option>
                <option value="bonus">Bonus (+)</option>
                <option value="deduction">Deduction (-)</option>
                <option value="loan_repayment">Loan Recovery (-)</option>
                <option value="loan_advance">Loan / Advance Disbursed</option>
              </select>
            </Field>
            <Field label="Label">
              <input
                value={adjForm.subType}
                onChange={(e) => setAdjForm({ ...adjForm, subType: e.target.value })}
                className={inputCls}
              />
            </Field>
          </div>
          <Field label="Amount (PKR)">
            <input
              type="number"
              min="1"
              value={adjForm.amount}
              onChange={(e) => setAdjForm({ ...adjForm, amount: e.target.value })}
              className={`${inputCls} font-mono tabular-nums`}
              placeholder="5000"
            />
          </Field>
          <Field label="Reason">
            <input
              value={adjForm.reason}
              onChange={(e) => setAdjForm({ ...adjForm, reason: e.target.value })}
              className={inputCls}
            />
          </Field>
          <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
            <button type="button" onClick={() => setAdjModal(false)} className={btnSecondaryCls}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className={btnPrimaryCls}>
              Save Adjustment
            </button>
          </div>
        </form>
      </Modal>
      {/* Missing Check-Out Waiver Modal */}
      <Modal
        open={waiveModalOpen}
        onClose={() => setWaiveModalOpen(false)}
        title="Unresolved Missing Check-Outs"
        subtitle={`${unresolvedMissingCount} open punch(es) in ${period} exceed the timeout threshold.`}
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Best practice is to resolve missing check-outs in Attendance first. If you must finalize
            now, provide a documented waiver reason for the audit trail.
          </p>
          <Field label="Waiver Reason (Required)">
            <input
              value={waiverReason}
              onChange={(e) => setWaiverReason(e.target.value)}
              placeholder="e.g., Floor outage verified; manual attendance confirmed"
              className={inputCls}
              required
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setWaiveModalOpen(false)}
              className={btnSecondaryCls}
            >
              Cancel &amp; Fix First
            </button>
            <button
              type="button"
              onClick={() => handleFinalize(true)}
              disabled={busy || waiverReason.trim().length < 3}
              className={btnPrimaryCls}
            >
              Waive &amp; Finalize
            </button>
          </div>
        </div>
      </Modal>
      {/* Split Payout Modal */}
      {splitPayoutItem && activeRun && (
        <SplitPayoutModal
          item={splitPayoutItem}
          run={activeRun}
          payouts={payrollPayouts}
          onClose={() => setSplitPayoutItem(null)}
          onSaved={onRefresh}
          onToast={(msg, tone) => onNotify(tone === 'error' ? 'error' : 'success', msg)}
        />
      )}

      {/* Lock Confirmation Modal */}
      <Modal
        open={lockModalOpen}
        onClose={() => setLockModalOpen(false)}
        title={`Lock Payroll Month (${period})`}
        subtitle="Pre-lock integrity check before marking paid_locked"
      >
        <div className="space-y-4 text-sm text-slate-700">
          <div className="space-y-2 border border-slate-200 rounded-lg p-3.5 text-xs bg-slate-50">
            <div className="flex justify-between">
              <span>Unresolved Missing Check-Outs:</span>
              <strong className={unresolvedMissingCount > 0 ? 'text-red-700' : 'text-[#0C5E46]'}>
                {unresolvedMissingCount}
              </strong>
            </div>
            <div className="flex justify-between">
              <span>Pending Overtime Approvals:</span>
              <strong className={pendingOtLogsCount > 0 ? 'text-amber-700' : 'text-[#0C5E46]'}>
                {pendingOtLogsCount}
              </strong>
            </div>
          </div>
          <p className="text-xs text-slate-600">
            Once locked, attendance logs, breaks, and payroll calculations for{' '}
            <strong>{period}</strong> become read-only. Future changes must be added as an{' '}
            <strong>Arrear</strong> in an open month.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setLockModalOpen(false)} className={btnSecondaryCls}>
              Cancel
            </button>
            <button type="button" onClick={handleLockRun} disabled={busy} className={btnPrimaryCls}>
              {busy ? 'Locking...' : 'Confirm paid_locked'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Add Arrear for Past Month Modal */}
      <Modal
        open={arrearModalOpen}
        onClose={() => setArrearModalOpen(false)}
        title={`Add Arrear (Source: ${period})`}
        subtitle="Creates a tracked adjustment in an open payroll period without modifying locked history."
      >
        <form onSubmit={handleAddArrear} className="space-y-4">
          <Field label="Employee">
            <select
              value={arrearForm.employeeId}
              onChange={(e) => setArrearForm({ ...arrearForm, employeeId: e.target.value })}
              className={inputCls}
              required
            >
              <option value="">Select employee...</option>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.code} · {e.fullName}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Apply to Open Month">
              <input
                type="month"
                value={arrearForm.targetPeriod}
                onChange={(e) => setArrearForm({ ...arrearForm, targetPeriod: e.target.value })}
                className={`${inputCls} font-mono`}
                required
              />
            </Field>
            <Field label="Type">
              <select
                value={arrearForm.category}
                onChange={(e) =>
                  setArrearForm({
                    ...arrearForm,
                    category: e.target.value as 'allowance' | 'bonus' | 'deduction',
                  })
                }
                className={inputCls}
              >
                <option value="allowance">Arrear Addition (+)</option>
                <option value="bonus">Retroactive Bonus (+)</option>
                <option value="deduction">Arrear Deduction (-)</option>
              </select>
            </Field>
          </div>
          <Field label="Amount (PKR)">
            <input
              type="number"
              min={1}
              value={arrearForm.amount}
              onChange={(e) => setArrearForm({ ...arrearForm, amount: e.target.value })}
              className={`${inputCls} font-mono tabular-nums`}
              required
            />
          </Field>
          <Field label="Reason">
            <input
              value={arrearForm.reason}
              onChange={(e) => setArrearForm({ ...arrearForm, reason: e.target.value })}
              placeholder={`Missed OT/allowance adjustment from ${period}`}
              className={inputCls}
              required
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setArrearModalOpen(false)} className={btnSecondaryCls}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className={btnPrimaryCls}>
              Save Arrear
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
