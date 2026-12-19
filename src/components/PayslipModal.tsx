import { Printer, X } from 'lucide-react';
import type { CompanySettings, PayrollItem } from '../types/hr';
import { formatPeriodLabel, formatPKR, formatPktDateTime } from '../lib/pkt';
import { btnPrimaryCls, btnSecondaryCls } from './UI';

export function PayslipModal({
  item,
  settings,
  onClose,
}: {
  item: PayrollItem | null;
  settings: CompanySettings;
  onClose: () => void;
}) {
  if (!item) return null;

  const allowances = item.adjustmentBreakdown.filter(
    (a) => a.category === 'allowance' || a.category === 'bonus',
  );
  const deductions = item.adjustmentBreakdown.filter(
    (a) => a.category === 'deduction' || a.category === 'loan_repayment',
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[2px] print:static print:bg-white print:p-0 print:block">
      <div className="w-full max-w-3xl max-h-[92vh] bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col shadow-xl print-surface print:max-h-none">
        {/* Toolbar hidden when printing */}
        <div className="flex items-center justify-between px-6 py-3.5 border-b border-slate-200 bg-slate-50 no-print">
          <div className="text-sm font-medium text-slate-800">
            Payslip Preview · {item.employeeCode} ({item.period})
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className={btnPrimaryCls}
            >
              <Printer className="w-4 h-4" />
              Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className={btnSecondaryCls}
              aria-label="Close payslip"
            >
              <X className="w-4 h-4" />
              Close
            </button>
          </div>
        </div>

        {/* Printable A4 Payslip Surface */}
        <div className="overflow-y-auto p-8 sm:p-10 print:overflow-visible print:p-2">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-6 border-b border-slate-900">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 font-display">
                {settings.companyName}
              </h1>
              {settings.companyAddress && (
                <p className="text-xs text-slate-600 mt-1">{settings.companyAddress}</p>
              )}
              <p className="text-xs text-slate-500 mt-0.5">
                Salary Slip · {settings.timezone} ({settings.currency})
              </p>
            </div>
            <div className="sm:text-right">
              <div className="text-xs text-slate-500 font-medium">Pay Period</div>
              <div className="text-lg font-semibold text-slate-900">
                {formatPeriodLabel(item.period)}
              </div>
              <div className="text-xs font-mono text-slate-600 mt-1 capitalize">
                Status: {item.payoutStatus}
                {item.paidAt ? ` · ${formatPktDateTime(item.paidAt)}` : ''}
              </div>
            </div>
          </div>

          {/* Employee Metadata Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-5 border-b border-slate-200 text-xs">
            <div>
              <div className="text-slate-500">Employee</div>
              <div className="font-semibold text-slate-900 mt-0.5">{item.employeeName}</div>
              <div className="font-mono text-slate-600">{item.employeeCode}</div>
            </div>
            <div>
              <div className="text-slate-500">Designation</div>
              <div className="font-medium text-slate-900 mt-0.5">{item.employeeRole}</div>
            </div>
            <div>
              <div className="text-slate-500">Worked / Approved OT</div>
              <div className="font-mono tabular-nums font-medium text-slate-900 mt-0.5">
                {item.workedHours.toFixed(1)}h / {item.overtimeHours.toFixed(1)}h OT
              </div>
            </div>
            <div>
              <div className="text-slate-500">Bank / Wallet</div>
              <div className="font-mono text-slate-800 mt-0.5 break-all">
                {item.bankSummary || 'Cash / On file'}
              </div>
            </div>
          </div>

          {/* Earnings & Deductions Side-by-Side */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-8 py-6 border-b border-slate-200">
            <div>
              <h3 className="text-xs font-semibold text-slate-900 pb-2 border-b border-slate-200">
                Earnings
              </h3>
              <table className="w-full text-xs mt-2">
                <tbody className="divide-y divide-slate-100">
                  <tr>
                    <td className="py-2 text-slate-700">
                      Basic Monthly Salary
                      {item.isProrated && item.eligibleCalendarDays !== undefined ? (
                        <span className="text-slate-500">
                          {' '}
                          (Prorated · {item.eligibleCalendarDays}/{item.calendarDaysInMonth || 30}d)
                        </span>
                      ) : null}
                    </td>
                    <td className="py-2 text-right font-mono tabular-nums text-slate-900">
                      {formatPKR(item.isProrated ? item.proratedBase : item.baseSalary)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 text-slate-700">
                      Approved Overtime ({item.overtimeHours.toFixed(2)}h × {formatPKR(item.hourlyRate, true)} ×{' '}
                      {item.overtimeMultiplier.toFixed(1)}x)
                    </td>
                    <td className="py-2 text-right font-mono tabular-nums text-slate-900">
                      {formatPKR(item.overtimePay)}
                    </td>
                  </tr>
                  {allowances.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2 text-slate-700">
                        {a.subType}
                        {a.reason ? <span className="text-slate-500"> · {a.reason}</span> : null}
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums text-slate-900">
                        {formatPKR(a.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-300 font-semibold text-slate-900">
                    <td className="pt-2.5">Total Earnings</td>
                    <td className="pt-2.5 text-right font-mono tabular-nums">
                      {formatPKR(
                        (item.isProrated ? item.proratedBase : item.baseSalary) +
                          item.overtimePay +
                          item.allowancesTotal +
                          item.bonusesTotal,
                      )}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-slate-900 pb-2 border-b border-slate-200">
                Deductions & Recoveries
              </h3>
              <table className="w-full text-xs mt-2">
                <tbody className="divide-y divide-slate-100">
                  <tr>
                    <td className="py-2 text-slate-700">
                      Unpaid / Absent Days ({item.unpaidOffDays})
                    </td>
                    <td className="py-2 text-right font-mono tabular-nums text-slate-900">
                      {formatPKR(item.unpaidDeduction)}
                    </td>
                  </tr>
                  {(item.halfDayDeduction ?? 0) > 0 && (
                    <tr>
                      <td className="py-2 text-slate-700">
                        Half-Day Deductions ({item.halfDayCount ?? 0})
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums text-slate-900">
                        {formatPKR(item.halfDayDeduction ?? 0)}
                      </td>
                    </tr>
                  )}
                  {(item.leaveDeduction ?? 0) > 0 && (
                    <tr>
                      <td className="py-2 text-slate-700">
                        Unpaid Leave / Overflow ({item.leaveUnpaidDays ?? 0}d)
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums text-slate-900">
                        {formatPKR(item.leaveDeduction ?? 0)}
                      </td>
                    </tr>
                  )}
                  {(item.loanDeductionsTotal ?? 0) > 0 && (
                    <tr>
                      <td className="py-2 text-slate-700">
                        Active Loan Installment(s)
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums text-slate-900">
                        {formatPKR(item.loanDeductionsTotal ?? 0)}
                      </td>
                    </tr>
                  )}
                  {deductions.map((d) => (
                    <tr key={d.id}>
                      <td className="py-2 text-slate-700">
                        {d.subType}
                        {d.reason ? <span className="text-slate-500"> · {d.reason}</span> : null}
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums text-slate-900">
                        {formatPKR(d.amount)}
                      </td>
                    </tr>
                  ))}
                  {(item.statutoryBreakdown || []).map((st) => (
                    <tr key={st.ruleId}>
                      <td className="py-2 text-slate-700">{st.label}</td>
                      <td className="py-2 text-right font-mono tabular-nums text-slate-900">
                        {formatPKR(st.amount)}
                      </td>
                    </tr>
                  ))}
                  {deductions.length === 0 &&
                    item.unpaidDeduction === 0 &&
                    (item.halfDayDeduction ?? 0) === 0 &&
                    (item.leaveDeduction ?? 0) === 0 &&
                    (item.loanDeductionsTotal ?? 0) === 0 &&
                    (item.statutoryDeductionsTotal ?? 0) === 0 && (
                      <tr>
                        <td className="py-2 text-slate-400" colSpan={2}>
                          No deductions for this period
                        </td>
                      </tr>
                    )}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-300 font-semibold text-slate-900">
                    <td className="pt-2.5">Total Deductions</td>
                    <td className="pt-2.5 text-right font-mono tabular-nums">
                      {formatPKR(
                        item.unpaidDeduction +
                          (item.halfDayDeduction ?? 0) +
                          (item.leaveDeduction ?? 0) +
                          item.deductionsTotal +
                          (item.statutoryDeductionsTotal ?? 0),
                      )}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Net Payable Summary */}
          <div className="my-6 px-6 py-4 bg-slate-50 border border-slate-200 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <div className="text-xs font-medium text-slate-500">Net Payable Amount</div>
              <div className="text-[11px] text-slate-500">
                Formula:{' '}
                {item.overtimeFormula === 'calendar_day_div_shift_hours'
                  ? `Monthly ÷ ${item.calendarDaysInMonth || 30} days ÷ ${item.dailyShiftHours}h`
                  : item.overtimeFormula === 'daily_rate_div_hours'
                  ? `Daily Rate ÷ ${item.dailyShiftHours}h`
                  : 'Monthly Rate ÷ Monthly Hours'}{' '}
                · Hourly Rate {formatPKR(item.hourlyRate, true)}
              </div>
            </div>
            <div className="sm:text-right">
              <div className="text-2xl font-bold font-mono tabular-nums text-[#0C5E46]">
                {formatPKR(item.netPayable)}
              </div>
              {item.payoutStatus === 'partial' && (
                <div className="text-[11px] font-mono tabular-nums text-slate-600 mt-0.5">
                  Paid: {formatPKR(item.paidAmount ?? 0)} · Due: {formatPKR(item.dueAmount ?? item.netPayable)}
                </div>
              )}
            </div>
          </div>

          {/* Late / Holiday / Shift Notes */}
          <div className="space-y-2 text-xs text-slate-600 pb-8 border-b border-slate-200">
            <p>
              <strong className="text-slate-800">Attendance &amp; Late Notes:</strong>{' '}
              {item.lateCount > 0
                ? `${item.lateCount} late arrival(s), ${item.lateMinutesTotal} min total — ${item.lateNotes}`
                : 'No late arrivals recorded.'}
            </p>
            {(item.pendingOvertimeHours ?? 0) > 0 && (
              <p className="text-amber-800">
                <strong>Unapproved Overtime Excluded:</strong>{' '}
                {(item.pendingOvertimeHours ?? 0).toFixed(2)}h detected overtime was pending HR approval and is excluded from this payslip.
              </p>
            )}
            {(item.latePolicySuggestedDeduction ?? 0) > 0 && (
              <p className="text-slate-700">
                <strong>Late Policy Note (Advisory):</strong>{' '}
                {item.latePolicySuggestedCount ?? 0} threshold trigger(s) suggest{' '}
                {formatPKR(item.latePolicySuggestedDeduction ?? 0)} deduction — add manually if HR chooses to apply.
              </p>
            )}
            <p>
              <strong className="text-slate-800">Holidays / Off-Days ({item.paidHolidayDays} paid):</strong>{' '}
              {item.holidayNotes || 'None logged for this month.'}
            </p>
            <p>
              <strong className="text-slate-800">Shift Segment Notes:</strong>{' '}
              {item.shiftNotes || 'Standard shift schedule.'}
            </p>
          </div>

          {/* Signature Lines */}
          <div className="grid grid-cols-2 gap-12 pt-12 text-xs text-slate-600">
            <div className="border-t border-slate-300 pt-2">Authorized HR / Admin Signature</div>
            <div className="border-t border-slate-300 pt-2 text-right">Employee Acknowledgement</div>
          </div>
        </div>
      </div>
    </div>
  );
}
