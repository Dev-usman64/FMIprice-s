import { useState } from 'react';
import { ArrowLeft, ExternalLink, FileText, Plus, Trash2 } from 'lucide-react';
import type {
  AttendanceLog,
  CompanySettings,
  Employee,
  EmployeeDocument,
  EmployeeSalaryHistory,
  FnfSettlement,
  LeaveBalance,
  Loan,
  LoanRepayment,
  PaymentMethod,
  PayrollAdjustment,
  ShiftAssignment,
} from '../types/hr';
import {
  addAdjustment,
  addEmployeeDocument,
  addSalaryRevision,
  addShiftAssignment,
  cancelAdjustment,
  deleteEmployeeDocument,
  deleteShiftAssignment,
} from '../lib/hrService';
import {
  calculateHourlyRate,
  computeLoanRemainingBalance,
  formatMinutesAsHours,
  formatPKR,
  formatPktDateLabel,
  getCurrentPktPeriod,
  getTodayPktDate,
} from '../lib/pkt';
import { employeeDocumentSchema, salaryHistorySchema } from '../lib/schemas';
import { isSafeHttpUrl, sanitizeErrorMessage } from '../lib/security';
import { FnfModal } from './FnfModal';
import { btnPrimaryCls, btnSecondaryCls, Field, inputCls, Modal, PageHeader } from './UI';

export function EmployeeDetailView({
  employee,
  settings,
  shiftAssignments,
  adjustments,
  attendanceLogs,
  leaveBalances = [],
  salaryHistory = [],
  employeeDocuments = [],
  fnfSettlements = [],
  loans = [],
  loanRepayments = [],
  canManageFnf = false,
  onBack,
  onRefresh,
  onNotify,
}: {
  employee: Employee;
  settings: CompanySettings;
  shiftAssignments: ShiftAssignment[];
  adjustments: PayrollAdjustment[];
  attendanceLogs: AttendanceLog[];
  leaveBalances?: LeaveBalance[];
  salaryHistory?: EmployeeSalaryHistory[];
  employeeDocuments?: EmployeeDocument[];
  fnfSettlements?: FnfSettlement[];
  loans?: Loan[];
  loanRepayments?: LoanRepayment[];
  canManageFnf?: boolean;
  onBack: () => void;
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error', text: string) => void;
}) {
  const [shiftModal, setShiftModal] = useState(false);
  const [adjModal, setAdjModal] = useState(false);
  const [salModal, setSalModal] = useState(false);
  const [docModal, setDocModal] = useState(false);
  const [fnfModalOpen, setFnfModalOpen] = useState(false);
  const [selectedFnf, setSelectedFnf] = useState<FnfSettlement | null>(null);
  const [busy, setBusy] = useState(false);

  const [salForm, setSalForm] = useState({
    monthlySalary: String(employee.baseMonthlySalary),
    standardShiftHours: String(employee.dailyShiftHours),
    effectiveFrom: getTodayPktDate(),
    reason: '',
  });
  const [docForm, setDocForm] = useState({
    docType: 'cnic' as EmployeeDocument['docType'],
    title: '',
    fileName: '',
    mimeType: 'application/pdf',
    sizeBytes: '250000',
    storagePath: `employee-documents/${employee.code}/`,
    downloadUrl: '',
    notes: '',
  });

  const [shiftForm, setShiftForm] = useState({
    shiftLabel: 'Night',
    startDate: getTodayPktDate(),
    endDate: '',
    expectedStart: '22:00',
    expectedEnd: '06:00',
    shiftHours: '10',
    notes: '',
  });

  const [adjForm, setAdjForm] = useState({
    period: getCurrentPktPeriod(),
    category: 'allowance' as PayrollAdjustment['category'],
    subType: 'Petrol',
    amount: '',
    reason: '',
    recordInLedger: false,
    paymentMethod: 'cash' as PaymentMethod,
  });

  const empShifts = shiftAssignments
    .filter((s) => s.employeeId === employee.id)
    .sort((a, b) => b.startDate.localeCompare(a.startDate));
  const empAdjustments = adjustments
    .filter((a) => a.employeeId === employee.id)
    .sort((a, b) => b.period.localeCompare(a.period));
  const empLogs = attendanceLogs
    .filter((l) => l.employeeId === employee.id)
    .slice(0, 15);
  const empLeaveBalances = leaveBalances.filter((b) => b.employeeId === employee.id);
  const empSalaryHistory = salaryHistory
    .filter((h) => h.employeeId === employee.id)
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
  const empDocs = employeeDocuments.filter((d) => d.employeeId === employee.id);

  const loansIssued = empAdjustments
    .filter((a) => a.category === 'loan_advance' && a.status !== 'cancelled')
    .reduce((s, a) => s + a.amount, 0);
  const loansRecovered = empAdjustments
    .filter(
      (a) =>
        (a.category === 'loan_repayment' ||
          (a.category === 'deduction' && a.subType.toLowerCase().includes('loan'))) &&
        a.status !== 'cancelled',
    )
    .reduce((s, a) => s + a.amount, 0);
  const loanBalance = Math.max(0, loansIssued - loansRecovered);
  const empFnf = fnfSettlements.filter((f) => f.employeeId === employee.id);
  const liveLoanPending = loans
    .filter((l) => l.employeeId === employee.id && l.status === 'active')
    .reduce(
      (sum, loan) => sum + computeLoanRemainingBalance(loan, loanRepayments).remainingBalance,
      0,
    );
  const approvedOtPendingMins = attendanceLogs
    .filter(
      (l) =>
        l.employeeId === employee.id &&
        l.overtimeStatus === 'approved' &&
        l.workDate.startsWith(getCurrentPktPeriod()),
    )
    .reduce((sum, l) => sum + (l.approvedOvertimeMinutes || 0), 0);
  const unusedPaidLeaves = empLeaveBalances.reduce(
    (sum, b) => sum + Math.max(0, b.allocated - b.used),
    0,
  );
  const currentPeriod = getCurrentPktPeriod();
  const { dailyRate, hourlyRate, daysInMonth } = calculateHourlyRate(
    employee,
    settings,
    currentPeriod,
  );

  const handleAddShift = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await addShiftAssignment({
        employee,
        shiftLabel: shiftForm.shiftLabel,
        startDate: shiftForm.startDate,
        endDate: shiftForm.endDate,
        expectedStart: shiftForm.expectedStart,
        expectedEnd: shiftForm.expectedEnd,
        shiftHours: Number(shiftForm.shiftHours) || 8,
        notes: shiftForm.notes,
      });
      await onRefresh();
      setShiftModal(false);
      onNotify('success', 'Shift segment logged.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to log shift.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(adjForm.amount);
    if (!amount || amount <= 0) {
      onNotify('error', 'Enter a valid amount greater than 0.');
      return;
    }
    setBusy(true);
    try {
      await addAdjustment({
        employee,
        period: adjForm.period,
        category: adjForm.category,
        subType: adjForm.subType,
        amount,
        reason: adjForm.reason,
        recordInLedger: adjForm.recordInLedger,
        paymentMethod: adjForm.paymentMethod,
      });
      await onRefresh();
      setAdjModal(false);
      setAdjForm({ ...adjForm, amount: '', reason: '', recordInLedger: false });
      onNotify('success', 'Adjustment added for payroll.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to add adjustment.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddSalaryRevision = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = salaryHistorySchema.safeParse({
      employeeId: employee.id,
      ...salForm,
    });
    if (!parsed.success) {
      onNotify('error', parsed.error.issues[0]?.message || 'Check salary revision fields.');
      return;
    }
    setBusy(true);
    try {
      await addSalaryRevision({
        employee,
        monthlySalary: parsed.data.monthlySalary,
        standardShiftHours: parsed.data.standardShiftHours,
        effectiveFrom: parsed.data.effectiveFrom,
        reason: parsed.data.reason,
      });
      await onRefresh();
      setSalModal(false);
      setSalForm({ ...salForm, reason: '' });
      onNotify('success', 'Salary revision recorded. Historical payslips remain unchanged.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not save salary revision.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = employeeDocumentSchema.safeParse({
      employeeId: employee.id,
      ...docForm,
    });
    if (!parsed.success) {
      onNotify('error', parsed.error.issues[0]?.message || 'Check document metadata.');
      return;
    }
    setBusy(true);
    try {
      await addEmployeeDocument({
        employee,
        docType: parsed.data.docType,
        title: parsed.data.title,
        fileName: parsed.data.fileName,
        mimeType: parsed.data.mimeType,
        sizeBytes: parsed.data.sizeBytes,
        storagePath: parsed.data.storagePath,
        downloadUrl: parsed.data.downloadUrl,
        notes: parsed.data.notes,
      });
      await onRefresh();
      setDocModal(false);
      setDocForm({
        ...docForm,
        title: '',
        fileName: '',
        downloadUrl: '',
        notes: '',
      });
      onNotify('success', 'Document metadata added to vault.');
    } catch (err) {
      onNotify('error', sanitizeErrorMessage(err, 'Could not register document.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 mb-3 cursor-pointer"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Back to Employees
      </button>

      <PageHeader
        title={employee.fullName}
        subtitle={`${employee.code} · ${employee.role} · ${(employee.employmentStatus || employee.status).replace('_', ' ').toUpperCase()} · Joined ${formatPktDateLabel(employee.joinDate)}${employee.exitDate ? ` · Exit ${formatPktDateLabel(employee.exitDate)}` : ''}`}
        actions={
          <>
            <button type="button" onClick={() => setShiftModal(true)} className={btnSecondaryCls}>
              <Plus className="w-4 h-4" />
              Log Shift Segment
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedFnf(empFnf[0] || null);
                setFnfModalOpen(true);
              }}
              className={btnSecondaryCls}
            >
              Exit / FnF Settlement
            </button>
            <button type="button" onClick={() => setAdjModal(true)} className={btnPrimaryCls}>
              <Plus className="w-4 h-4" />
              Allowance / Loan / Deduction
            </button>
          </>
        }
      />

      {/* Profile KPI strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-slate-200 bg-white rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200 mb-6 overflow-hidden">
        <div className="p-5">
          <p className="text-xs text-slate-500">Base Monthly Salary</p>
          <p className="mt-1.5 text-xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatPKR(employee.baseMonthlySalary)}
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            {formatPKR(dailyRate, true)} / {daysInMonth}d · {formatPKR(hourlyRate, true)}/h
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500">Default Shift Baseline</p>
          <p className="mt-1.5 text-xl font-semibold text-slate-900">
            {employee.currentShiftLabel}
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            {employee.standardStartTime} · {employee.dailyShiftHours}h/day · {employee.monthlyShiftHours}h/mo
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500">Outstanding Loan Balance</p>
          <p className="mt-1.5 text-xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatPKR(loanBalance)}
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            Issued {formatPKR(loansIssued)} · Recovered {formatPKR(loansRecovered)}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500">Bank / Wallet</p>
          <p className="mt-1.5 text-base font-semibold text-slate-900 truncate">
            {employee.bankName || 'Not set'}
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono truncate">
            {employee.bankAccountNumber || '—'}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Adjustments */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Allowances, Loans & Deductions
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Applied entries lock automatically when payroll finalizes to prevent double deductions.
              </p>
            </div>
          </div>
          {empAdjustments.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No manual allowances, loans, or deductions recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100 text-left text-xs text-slate-500">
                    <th className="py-3 px-6 font-medium">Period</th>
                    <th className="py-3 px-4 font-medium">Item & Reason</th>
                    <th className="py-3 px-4 font-medium text-right">Amount</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-6 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {empAdjustments.map((adj) => {
                    const isDeduction =
                      adj.category === 'deduction' || adj.category === 'loan_repayment';
                    return (
                      <tr key={adj.id}>
                        <td className="py-3 px-6 font-mono text-xs text-slate-600">{adj.period}</td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{adj.subType}</div>
                          <div className="text-xs text-slate-500">
                            {adj.category.replace('_', ' ')} {adj.reason ? `· ${adj.reason}` : ''}
                          </div>
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono tabular-nums font-medium ${
                            isDeduction ? 'text-red-700' : 'text-[#0C5E46]'
                          }`}
                        >
                          {isDeduction ? '-' : '+'}
                          {formatPKR(adj.amount)}
                        </td>
                        <td className="py-3 px-4 text-xs capitalize text-slate-600">
                          {adj.status}
                        </td>
                        <td className="py-3 px-6 text-right">
                          {adj.status === 'pending' && (
                            <button
                              type="button"
                              onClick={async () => {
                                await cancelAdjustment(adj);
                                await onRefresh();
                                onNotify('success', 'Adjustment cancelled.');
                              }}
                              className="text-xs text-red-600 hover:underline cursor-pointer"
                            >
                              Cancel
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Dynamic Shift Segment History */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100">
            <h2 className="text-base font-semibold text-slate-900">Shift Change Segments</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Reference notes for mid-month rotations (e.g., Jan 1–6 Morning, Jan 7–10 Night).
            </p>
          </div>
          {empShifts.length === 0 ? (
            <div className="p-6 text-sm text-slate-500">
              No shift changes logged. Calculations use default baseline ({employee.standardStartTime},{' '}
              {employee.dailyShiftHours}h).
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {empShifts.map((s) => (
                <li key={s.id} className="px-6 py-3.5 flex items-start justify-between gap-3">
                  <div>
                    <div className="font-medium text-slate-900">
                      {s.shiftLabel} ·{' '}
                      <span className="font-mono text-xs font-normal text-slate-600">
                        {s.expectedStart}–{s.expectedEnd} ({s.shiftHours}h)
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 font-mono mt-0.5">
                      {s.startDate} to {s.endDate || 'Ongoing'}
                    </div>
                    {s.notes && <p className="text-xs text-slate-500 mt-1">{s.notes}</p>}
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteShiftAssignment(s.id);
                      await onRefresh();
                      onNotify('success', 'Shift segment removed.');
                    }}
                    className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                    aria-label="Delete shift segment"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Recent Attendance */}
      <div className="mt-6 bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100">
          <h2 className="text-base font-semibold text-slate-900">Recent Attendance Logs</h2>
        </div>
        {empLogs.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">No attendance logged yet for this employee.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs text-slate-500">
                  <th className="py-3 px-6 font-medium">Date</th>
                  <th className="py-3 px-4 font-medium">Shift</th>
                  <th className="py-3 px-4 font-medium">Worked</th>
                  <th className="py-3 px-4 font-medium">Overtime</th>
                  <th className="py-3 px-4 font-medium">Late</th>
                  <th className="py-3 px-6 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {empLogs.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2.5 px-6 font-mono text-xs text-slate-700">{l.workDate}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">{l.shiftLabel}</td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-xs">
                      {formatMinutesAsHours(l.workedMinutes)}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-xs">
                      {l.overtimeMinutes > 0 ? (
                        <div>
                          <div
                            className={
                              l.overtimeStatus === 'approved'
                                ? 'text-[#0C5E46] font-medium'
                                : l.overtimeStatus === 'rejected'
                                ? 'text-slate-400 line-through'
                                : 'text-amber-700'
                            }
                          >
                            {formatMinutesAsHours(
                              l.overtimeStatus === 'approved'
                                ? l.approvedOvertimeMinutes || l.overtimeMinutes
                                : l.overtimeMinutes,
                            )}
                          </div>
                          <div className="text-[10px] font-sans text-slate-500 capitalize">
                            {l.overtimeStatus === 'approved'
                              ? 'Approved'
                              : l.overtimeStatus === 'rejected'
                              ? 'Rejected'
                              : 'Pending HR'}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-xs text-amber-700">
                      {l.lateMinutes > 0 ? `${l.lateMinutes}m` : '—'}
                    </td>
                    <td className="py-2.5 px-6 text-xs capitalize text-slate-700">
                      {l.status.replace('_', ' ')}
                      {l.holidayTitle ? ` · ${l.holidayTitle}` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Leave Balances Strip */}
      {empLeaveBalances.length > 0 && (
        <div className="mt-6">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Leave Balances</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {empLeaveBalances.map((b) => (
              <div key={b.id} className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-xs font-mono text-slate-500">
                  {b.leaveTypeCode} · {b.year}
                </div>
                <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900">
                  {Math.max(0, Math.round((b.allocated - b.used) * 10) / 10)} left
                </div>
                <div className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                  {b.used} used / {b.allocated} allocated
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Salary History & Documents Vault */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-6 items-start">
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Salary History</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Immutable timeline. Payroll snapshots rates so increments never alter past slips.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSalModal(true)}
              className="text-xs font-medium text-[#0C5E46] hover:underline shrink-0 cursor-pointer"
            >
              + Add Revision
            </button>
          </div>
          {empSalaryHistory.length === 0 ? (
            <div className="p-6 text-sm text-slate-500">
              No revisions logged yet. Current base: {formatPKR(employee.baseMonthlySalary)}.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {empSalaryHistory.map((h) => (
                <li key={h.id} className="px-6 py-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-mono tabular-nums font-medium text-slate-900">
                      {formatPKR(h.monthlySalary)}{' '}
                      <span className="text-xs font-normal text-slate-500">
                        · {h.standardShiftHours}h shift
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      Effective {formatPktDateLabel(h.effectiveFrom)} · {h.reason}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Documents Vault</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Metadata registry for CNIC, offer letters &amp; contracts (Admin/HR only).
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDocModal(true)}
              className="text-xs font-medium text-[#0C5E46] hover:underline shrink-0 cursor-pointer"
            >
              + Add Document
            </button>
          </div>
          {empDocs.length === 0 ? (
            <div className="p-6 text-sm text-slate-500">
              No vault documents registered for this employee.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {empDocs.map((d) => (
                <li key={d.id} className="px-6 py-3.5 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-medium text-slate-900">
                      <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">{d.title}</span>
                    </div>
                    <div className="text-xs text-slate-500 font-mono mt-0.5 truncate">
                      {d.docType.replace('_', ' ')} · {d.fileName}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {d.downloadUrl && isSafeHttpUrl(d.downloadUrl) && (
                      <a
                        href={d.downloadUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-1.5 text-[#0C5E46] hover:bg-slate-100 rounded-md"
                        aria-label="Open document link"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteEmployeeDocument(d);
                        await onRefresh();
                        onNotify('success', 'Document removed from vault.');
                      }}
                      className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                      aria-label="Delete document"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Shift Modal */}
      <Modal
        open={shiftModal}
        onClose={() => setShiftModal(false)}
        title="Log Shift Change Segment"
        subtitle={`Assign a reference shift window for ${employee.fullName}`}
      >
        <form onSubmit={handleAddShift} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Field label="Shift Label">
              <select
                value={shiftForm.shiftLabel}
                onChange={(e) => setShiftForm({ ...shiftForm, shiftLabel: e.target.value })}
                className={inputCls}
              >
                <option value="Morning">Morning</option>
                <option value="Afternoon">Afternoon</option>
                <option value="Evening">Evening</option>
                <option value="Night">Night</option>
              </select>
            </Field>
            <Field label="Shift Hours">
              <input
                type="number"
                step="0.5"
                value={shiftForm.shiftHours}
                onChange={(e) => setShiftForm({ ...shiftForm, shiftHours: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </Field>
            <Field label="Start Date">
              <input
                type="date"
                value={shiftForm.startDate}
                onChange={(e) => setShiftForm({ ...shiftForm, startDate: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </Field>
            <Field label="End Date (optional)">
              <input
                type="date"
                value={shiftForm.endDate}
                onChange={(e) => setShiftForm({ ...shiftForm, endDate: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </Field>
            <Field label="Expected Start (PKT)">
              <input
                type="time"
                value={shiftForm.expectedStart}
                onChange={(e) => setShiftForm({ ...shiftForm, expectedStart: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </Field>
            <Field label="Expected End (PKT)">
              <input
                type="time"
                value={shiftForm.expectedEnd}
                onChange={(e) => setShiftForm({ ...shiftForm, expectedEnd: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </Field>
          </div>
          <Field label="Notes">
            <input
              value={shiftForm.notes}
              onChange={(e) => setShiftForm({ ...shiftForm, notes: e.target.value })}
              className={inputCls}
              placeholder="e.g., Covered night support rotation"
            />
          </Field>
          <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
            <button type="button" onClick={() => setShiftModal(false)} className={btnSecondaryCls}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className={btnPrimaryCls}>
              {busy ? 'Saving...' : 'Save Shift Segment'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Adjustment Modal */}
      <Modal
        open={adjModal}
        onClose={() => setAdjModal(false)}
        title="Add Allowance, Loan, or Deduction"
        subtitle={`${employee.code} · ${employee.fullName}`}
      >
        <form onSubmit={handleAddAdjustment} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Field label="Payroll Month">
              <input
                type="month"
                value={adjForm.period}
                onChange={(e) => setAdjForm({ ...adjForm, period: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </Field>
            <Field label="Category">
              <select
                value={adjForm.category}
                onChange={(e) => {
                  const cat = e.target.value as PayrollAdjustment['category'];
                  const defaultSub =
                    cat === 'allowance'
                      ? 'Petrol'
                      : cat === 'bonus'
                      ? 'Performance Bonus'
                      : cat === 'loan_advance'
                      ? 'Salary Advance'
                      : cat === 'loan_repayment'
                      ? 'Loan Recovery'
                      : 'Manual Deduction';
                  setAdjForm({ ...adjForm, category: cat, subType: defaultSub });
                }}
                className={inputCls}
              >
                <option value="allowance">Allowance (+)</option>
                <option value="bonus">Bonus (+)</option>
                <option value="deduction">Manual Deduction (-)</option>
                <option value="loan_advance">Loan / Advance Disbursed</option>
                <option value="loan_repayment">Loan Repayment (-)</option>
              </select>
            </Field>
            <Field label="Type / Label">
              <input
                value={adjForm.subType}
                onChange={(e) => setAdjForm({ ...adjForm, subType: e.target.value })}
                className={inputCls}
                placeholder="Petrol / Food / Travel / Loan"
              />
            </Field>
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
          </div>
          <Field label="Reason / Note">
            <input
              value={adjForm.reason}
              onChange={(e) => setAdjForm({ ...adjForm, reason: e.target.value })}
              className={inputCls}
              placeholder="e.g., Monthly petrol allowance or advance installment"
            />
          </Field>
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 pt-2">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={adjForm.recordInLedger}
                onChange={(e) => setAdjForm({ ...adjForm, recordInLedger: e.target.checked })}
                className="rounded border-slate-300 text-[#0C5E46]"
              />
              Also post cash-flow entry to Accounts Ledger
            </label>
            {adjForm.recordInLedger && (
              <select
                value={adjForm.paymentMethod}
                onChange={(e) =>
                  setAdjForm({ ...adjForm, paymentMethod: e.target.value as PaymentMethod })
                }
                className="h-9 px-2.5 text-xs bg-white border border-slate-200 rounded-lg"
              >
                <option value="cash">Cash</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="jazzcash">JazzCash</option>
                <option value="easypaisa">Easypaisa</option>
                <option value="cheque">Cheque</option>
              </select>
            )}
          </div>
          <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
            <button type="button" onClick={() => setAdjModal(false)} className={btnSecondaryCls}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className={btnPrimaryCls}>
              {busy ? 'Saving...' : 'Save Adjustment'}
            </button>
          </div>
        </form>
      </Modal>
      {/* Salary Revision Modal */}
      <Modal
        open={salModal}
        onClose={() => setSalModal(false)}
        title="Add Salary Revision"
        subtitle={`${employee.code} · ${employee.fullName}`}
      >
        <form onSubmit={handleAddSalaryRevision} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Field label="New Monthly Salary (PKR)">
              <input
                type="number"
                min={0}
                value={salForm.monthlySalary}
                onChange={(e) => setSalForm({ ...salForm, monthlySalary: e.target.value })}
                className={`${inputCls} font-mono tabular-nums`}
                required
              />
            </Field>
            <Field label="Standard Shift Hours">
              <input
                type="number"
                step="0.5"
                min={1}
                max={24}
                value={salForm.standardShiftHours}
                onChange={(e) => setSalForm({ ...salForm, standardShiftHours: e.target.value })}
                className={`${inputCls} font-mono tabular-nums`}
                required
              />
            </Field>
          </div>
          <Field label="Effective From">
            <input
              type="date"
              value={salForm.effectiveFrom}
              onChange={(e) => setSalForm({ ...salForm, effectiveFrom: e.target.value })}
              className={inputCls}
              required
            />
          </Field>
          <Field label="Reason">
            <input
              value={salForm.reason}
              onChange={(e) => setSalForm({ ...salForm, reason: e.target.value })}
              placeholder="e.g., Annual increment / promotion"
              className={inputCls}
              required
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setSalModal(false)} className={btnSecondaryCls}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className={btnPrimaryCls}>
              Save Revision
            </button>
          </div>
        </form>
      </Modal>

      {/* Document Vault Modal */}
      <Modal
        open={docModal}
        onClose={() => setDocModal(false)}
        title="Register Vault Document"
        subtitle="Stores document metadata and private storage reference only (no raw blobs in Firestore)."
      >
        <form onSubmit={handleAddDocument} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Field label="Document Type">
              <select
                value={docForm.docType}
                onChange={(e) =>
                  setDocForm({ ...docForm, docType: e.target.value as EmployeeDocument['docType'] })
                }
                className={inputCls}
              >
                <option value="cnic">CNIC</option>
                <option value="offer_letter">Offer Letter</option>
                <option value="contract">Contract</option>
                <option value="other">Other</option>
              </select>
            </Field>
            <Field label="Title">
              <input
                value={docForm.title}
                onChange={(e) => setDocForm({ ...docForm, title: e.target.value })}
                placeholder="e.g., Signed Offer Letter"
                className={inputCls}
                required
              />
            </Field>
          </div>
          <Field label="File Name" hint="PDF, JPG, or PNG only (max 20 MB)">
            <input
              value={docForm.fileName}
              onChange={(e) => {
                const name = e.target.value;
                setDocForm({
                  ...docForm,
                  fileName: name,
                  storagePath: `employee-documents/${employee.code}/${name}`,
                });
              }}
              placeholder="offer_letter_2026.pdf"
              className={inputCls}
              required
            />
          </Field>
          <Field label="Document Format (MIME Type)">
            <select
              value={docForm.mimeType}
              onChange={(e) => setDocForm({ ...docForm, mimeType: e.target.value })}
              className={inputCls}
            >
              <option value="application/pdf">PDF (application/pdf)</option>
              <option value="image/jpeg">JPEG Image (image/jpeg)</option>
              <option value="image/png">PNG Image (image/png)</option>
            </select>
          </Field>
          <Field label="Private Storage Path">
            <input
              value={docForm.storagePath}
              onChange={(e) => setDocForm({ ...docForm, storagePath: e.target.value })}
              className={`${inputCls} font-mono text-xs`}
              required
            />
          </Field>
          <Field label="Secure HTTPS Link (optional)" hint="Only https:// or http:// links allowed">
            <input
              value={docForm.downloadUrl}
              onChange={(e) => setDocForm({ ...docForm, downloadUrl: e.target.value })}
              placeholder="https://..."
              className={inputCls}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setDocModal(false)} className={btnSecondaryCls}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className={btnPrimaryCls}>
              Add to Vault
            </button>
          </div>
        </form>
      </Modal>

      {fnfModalOpen && (
        <FnfModal
          employee={employee}
          existingSettlement={selectedFnf}
          defaultPendingLoan={liveLoanPending > 0 ? liveLoanPending : loanBalance}
          defaultApprovedOtMinutes={approvedOtPendingMins}
          defaultUnusedPaidLeaveDays={unusedPaidLeaves}
          settings={settings}
          canManageFnf={canManageFnf}
          onClose={() => setFnfModalOpen(false)}
          onSaved={onRefresh}
          onToast={(msg, tone) => onNotify(tone === 'error' ? 'error' : 'success', msg)}
        />
      )}
    </div>
  );
}
