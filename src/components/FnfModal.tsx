import { useMemo, useState } from 'react';
import { Printer, X } from 'lucide-react';
import type {
  CompanySettings,
  Employee,
  EmploymentStatus,
  FnfSettlement,
  FnfStatus,
  PaymentMethod,
} from '../types/hr';
import { calculateFnfSettlement, formatPKR, formatPktDateTime, getTodayPktDate } from '../lib/pkt';
import {
  createOrUpdateFnfSettlement,
  updateEmployeeExitStatus,
  updateFnfStatus,
} from '../lib/hrService';
import { btnPrimaryCls, btnSecondaryCls, inputCls, labelCls } from './UI';

export function FnfModal({
  employee,
  existingSettlement,
  defaultPendingLoan,
  defaultApprovedOtMinutes,
  defaultUnusedPaidLeaveDays,
  settings,
  canManageFnf,
  onClose,
  onSaved,
  onToast,
}: {
  employee: Employee;
  existingSettlement?: FnfSettlement | null;
  defaultPendingLoan: number;
  defaultApprovedOtMinutes: number;
  defaultUnusedPaidLeaveDays: number;
  settings: CompanySettings;
  canManageFnf: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}) {
  const [employmentStatus, setEmploymentStatus] = useState<Exclude<EmploymentStatus, 'active'>>(
    employee.employmentStatus && employee.employmentStatus !== 'active'
      ? employee.employmentStatus
      : 'resigned',
  );
  const [exitDate, setExitDate] = useState(
    existingSettlement?.exitDate || employee.exitDate || getTodayPktDate(),
  );
  const [exitReason, setExitReason] = useState(employee.exitReason || '');
  const [unusedPaidLeaveDays, setUnusedPaidLeaveDays] = useState(
    String(defaultUnusedPaidLeaveDays || 0),
  );
  const [approvedOvertimeMinutes, setApprovedOvertimeMinutes] = useState(
    String(defaultApprovedOtMinutes || 0),
  );
  const [pendingLoanDeduction, setPendingLoanDeduction] = useState(
    String(existingSettlement?.pendingLoanDeduction ?? defaultPendingLoan ?? 0),
  );
  const [manualAdjustments, setManualAdjustments] = useState(
    String(existingSettlement?.manualAdjustments ?? 0),
  );
  const [notes, setNotes] = useState(existingSettlement?.notes || '');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('bank_transfer');
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);

  const preview = useMemo(
    () =>
      calculateFnfSettlement({
        monthlySalary: employee.baseMonthlySalary,
        standardShiftHours: employee.dailyShiftHours || settings.defaultDailyShiftHours || 10,
        joinDate: employee.joinDate,
        exitDate: exitDate || getTodayPktDate(),
        unusedPaidLeaveDays: Number(unusedPaidLeaveDays) || 0,
        approvedOvertimeMinutes: Number(approvedOvertimeMinutes) || 0,
        pendingLoanDeduction: Number(pendingLoanDeduction) || 0,
        manualAdjustments: Number(manualAdjustments) || 0,
      }),
    [
      employee.baseMonthlySalary,
      employee.dailyShiftHours,
      employee.joinDate,
      settings.defaultDailyShiftHours,
      exitDate,
      unusedPaidLeaveDays,
      approvedOvertimeMinutes,
      pendingLoanDeduction,
      manualAdjustments,
    ],
  );

  const handleSaveDraft = async () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(exitDate)) {
      onToast('Enter a valid exit date (YYYY-MM-DD).', 'error');
      return;
    }
    setBusy(true);
    try {
      await updateEmployeeExitStatus({
        employee,
        employmentStatus,
        exitDate,
        exitReason: exitReason.trim(),
      });
      await createOrUpdateFnfSettlement({
        id: existingSettlement?.id,
        employee,
        employmentStatus,
        exitDate,
        exitReason: exitReason.trim(),
        unusedPaidLeaveDays: Number(unusedPaidLeaveDays) || 0,
        approvedOvertimeMinutes: Number(approvedOvertimeMinutes) || 0,
        pendingLoanDeduction: Number(pendingLoanDeduction) || 0,
        manualAdjustments: Number(manualAdjustments) || 0,
        notes: notes.trim(),
      });
      await onSaved();
      onToast('Full & Final settlement draft saved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not save FnF settlement.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleStatusChange = async (next: FnfStatus) => {
    if (!existingSettlement) return;
    setBusy(true);
    try {
      await updateFnfStatus(
        existingSettlement,
        next,
        next === 'paid'
          ? { paymentMethod, reference: reference.trim() || `FNF-${employee.code}` }
          : undefined,
      );
      await onSaved();
      onToast(
        next === 'paid'
          ? 'FnF marked paid and recorded in Cash Ledger.'
          : `FnF status updated to ${next}.`,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update FnF status.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const isLocked = existingSettlement?.status === 'paid';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[2px] print:static print:bg-white print:p-0 print:block">
      <div className="w-full max-w-3xl max-h-[92vh] bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col shadow-xl print-surface print:max-h-none">
        <div className="flex items-center justify-between px-6 py-3.5 border-b border-slate-200 bg-slate-50 no-print">
          <div className="text-sm font-medium text-slate-900">
            Exit Workflow &amp; Full &amp; Final Settlement · {employee.code}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => window.print()} className={btnSecondaryCls}>
              <Printer className="w-4 h-4" />
              Print Statement
            </button>
            <button type="button" onClick={onClose} className={btnSecondaryCls}>
              <X className="w-4 h-4" />
              Close
            </button>
          </div>
        </div>

        <div className="overflow-y-auto p-6 sm:p-8 space-y-6 print:overflow-visible print:p-2">
          {/* Printable Statement Header */}
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-slate-900">
            <div>
              <h2 className="text-xl font-bold text-slate-900 font-display">
                {settings.companyName}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Full &amp; Final (FnF) Settlement Statement · Asia/Karachi
              </p>
            </div>
            <div className="sm:text-right text-xs">
              <div className="font-semibold text-slate-900">{employee.fullName}</div>
              <div className="font-mono text-slate-600">{employee.code} · {employee.role}</div>
              <div className="text-slate-500 mt-1 capitalize">
                Status: {existingSettlement?.status || 'draft'}
                {existingSettlement?.settledAt
                  ? ` · ${formatPktDateTime(existingSettlement.settledAt)}`
                  : ''}
              </div>
            </div>
          </div>

          {/* Interactive Inputs (hidden in print) */}
          {canManageFnf && !isLocked && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pb-5 border-b border-slate-200 no-print">
              <div>
                <label className={labelCls}>Exit Status</label>
                <select
                  className={inputCls}
                  value={employmentStatus}
                  onChange={(e) =>
                    setEmploymentStatus(e.target.value as Exclude<EmploymentStatus, 'active'>)
                  }
                >
                  <option value="notice_period">Notice Period</option>
                  <option value="resigned">Resigned</option>
                  <option value="terminated">Terminated</option>
                </select>
              </div>
              <div>
                <label className={labelCls}>Exit Date (PKT)</label>
                <input
                  type="date"
                  className={inputCls}
                  value={exitDate}
                  onChange={(e) => setExitDate(e.target.value)}
                />
              </div>
              <div>
                <label className={labelCls}>Unused Paid Leave Days</label>
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  className={inputCls}
                  value={unusedPaidLeaveDays}
                  onChange={(e) => setUnusedPaidLeaveDays(e.target.value)}
                />
              </div>
              <div>
                <label className={labelCls}>Approved OT (minutes)</label>
                <input
                  type="number"
                  min={0}
                  className={inputCls}
                  value={approvedOvertimeMinutes}
                  onChange={(e) => setApprovedOvertimeMinutes(e.target.value)}
                />
              </div>
              <div>
                <label className={labelCls}>Pending Loan Deduction (PKR)</label>
                <input
                  type="number"
                  min={0}
                  className={inputCls}
                  value={pendingLoanDeduction}
                  onChange={(e) => setPendingLoanDeduction(e.target.value)}
                />
              </div>
              <div>
                <label className={labelCls}>Manual Adjustment (+/- PKR)</label>
                <input
                  type="number"
                  className={inputCls}
                  value={manualAdjustments}
                  onChange={(e) => setManualAdjustments(e.target.value)}
                />
              </div>
              <div className="sm:col-span-3">
                <label className={labelCls}>Exit Reason</label>
                <input
                  type="text"
                  className={inputCls}
                  placeholder="Optional reason / handover note"
                  value={exitReason}
                  onChange={(e) => setExitReason(e.target.value)}
                />
              </div>
              <div className="sm:col-span-3">
                <label className={labelCls}>Settlement Notes</label>
                <input
                  type="text"
                  className={inputCls}
                  placeholder="Final dues, asset clearance, or gratuity notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
            </div>
          )}

          {/* Printable Breakdown */}
          <div className="border-b border-slate-200 pb-5">
            <table className="w-full text-xs">
              <tbody className="divide-y divide-slate-100">
                <tr>
                  <td className="py-2 text-slate-600">
                    Prorated Salary (Join {employee.joinDate} to Exit {exitDate})
                  </td>
                  <td className="py-2 text-right font-mono tabular-nums text-slate-900">
                    {formatPKR(preview.proratedSalary)}
                  </td>
                </tr>
                <tr>
                  <td className="py-2 text-slate-600">
                    Leave Encashment ({unusedPaidLeaveDays}d × {formatPKR(preview.dailyRate, true)})
                  </td>
                  <td className="py-2 text-right font-mono tabular-nums text-slate-900">
                    {formatPKR(preview.leaveEncashment)}
                  </td>
                </tr>
                <tr>
                  <td className="py-2 text-slate-600">
                    Approved Overtime Due ({approvedOvertimeMinutes} min × {formatPKR(preview.hourlyRate, true)}/h)
                  </td>
                  <td className="py-2 text-right font-mono tabular-nums text-slate-900">
                    {formatPKR(preview.overtimeDue)}
                  </td>
                </tr>
                <tr>
                  <td className="py-2 text-slate-600">Less: Pending Loan Balance Recovery</td>
                  <td className="py-2 text-right font-mono tabular-nums text-red-700">
                    -{formatPKR(preview.pendingLoanDeduction)}
                  </td>
                </tr>
                <tr>
                  <td className="py-2 text-slate-600">Manual Adjustments</td>
                  <td className="py-2 text-right font-mono tabular-nums text-slate-900">
                    {preview.manualAdjustments >= 0 ? '' : '-'}
                    {formatPKR(Math.abs(preview.manualAdjustments))}
                  </td>
                </tr>
              </tbody>
              <tfoot>
                <tr className="border-t border-slate-300 text-sm font-semibold">
                  <td className="pt-3 text-slate-900">Net Full &amp; Final Settlement</td>
                  <td className="pt-3 text-right font-mono tabular-nums text-[#0C5E46]">
                    {preview.netSettlement < 0 ? '-' : ''}
                    {formatPKR(Math.abs(preview.netSettlement))}
                  </td>
                </tr>
              </tfoot>
            </table>
            {(exitReason || notes) && (
              <div className="mt-4 text-xs text-slate-600 space-y-1">
                {exitReason && (
                  <p>
                    <strong className="text-slate-800">Exit Reason:</strong> {exitReason}
                  </p>
                )}
                {notes && (
                  <p>
                    <strong className="text-slate-800">Notes:</strong> {notes}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Payout Controls (hidden in print) */}
          {canManageFnf && (
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 no-print">
              {!isLocked && existingSettlement?.status === 'approved' ? (
                <div className="flex flex-wrap items-end gap-2">
                  <div>
                    <label className={labelCls}>Payment Method</label>
                    <select
                      className={inputCls}
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                    >
                      <option value="bank_transfer">Bank Transfer</option>
                      <option value="cash">Cash</option>
                      <option value="jazzcash">JazzCash</option>
                      <option value="easypaisa">Easypaisa</option>
                      <option value="cheque">Cheque</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                  <div>
                    <label className={labelCls}>Reference</label>
                    <input
                      type="text"
                      className={inputCls}
                      placeholder={`FNF-${employee.code}`}
                      value={reference}
                      onChange={(e) => setReference(e.target.value)}
                    />
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleStatusChange('paid')}
                    className={btnPrimaryCls}
                  >
                    Mark FnF Paid &amp; Log Ledger
                  </button>
                </div>
              ) : (
                <div className="text-xs text-slate-500">
                  {isLocked
                    ? 'This settlement is paid and locked.'
                    : 'Save draft first, then approve and record final payout.'}
                </div>
              )}

              {!isLocked && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSaveDraft}
                    className={btnSecondaryCls}
                  >
                    Save Exit &amp; Draft FnF
                  </button>
                  {existingSettlement && existingSettlement.status === 'draft' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleStatusChange('approved')}
                      className={btnPrimaryCls}
                    >
                      Approve FnF
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Printable Signature Lines */}
          <div className="hidden print:grid grid-cols-2 gap-12 pt-14 text-xs text-slate-600">
            <div className="border-t border-slate-300 pt-2">Authorized HR / Finance Signature</div>
            <div className="border-t border-slate-300 pt-2 text-right">Employee Clearance Signature</div>
          </div>
        </div>
      </div>
    </div>
  );
}
