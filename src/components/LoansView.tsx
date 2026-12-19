import { useMemo, useState } from 'react';
import { Pause, Play, Plus, ReceiptText } from 'lucide-react';
import {
  btnPrimaryCls,
  btnSecondaryCls,
  EmptyState,
  Field,
  inputCls,
  Modal,
  PageHeader,
} from './UI';
import { recordManualLoanRepayment, saveLoan, updateLoanStatus } from '../lib/hrService';
import {
  computeLoanRemainingBalance,
  formatPKR,
  formatPktDateLabel,
  getTodayPktDate,
} from '../lib/pkt';
import { loanRepaymentSchema, loanSchema } from '../lib/schemas';
import { createIdempotencyKey, sanitizeErrorMessage } from '../lib/security';
import type { Employee, Loan, LoanRepayment, LoanStatus, PaymentMethod } from '../types/hr';

interface Props {
  employees: Employee[];
  loans: Loan[];
  loanRepayments: LoanRepayment[];
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error', text: string) => void;
}

export function LoansView({
  employees,
  loans,
  loanRepayments,
  onRefresh,
  notify,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [empId, setEmpId] = useState(employees[0]?.id || '');
  const [principal, setPrincipal] = useState('');
  const [installment, setInstallment] = useState('');
  const [disbursedAt, setDisbursedAt] = useState(getTodayPktDate());
  const [status, setStatus] = useState<LoanStatus>('pending_approval');
  const [notes, setNotes] = useState('');
  const [recordInLedger, setRecordInLedger] = useState(true);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('bank_transfer');

  // Manual repayment modal
  const [repayTarget, setRepayTarget] = useState<Loan | null>(null);
  const [repayAmount, setRepayAmount] = useState('');
  const [repayNotes, setRepayNotes] = useState('');
  const [repayLedger, setRepayLedger] = useState(true);
  const [repayMethod, setRepayMethod] = useState<PaymentMethod>('cash');
  const [repayIdempotencyKey, setRepayIdempotencyKey] = useState('');

  const summary = useMemo(() => {
    let totalPrincipal = 0;
    let totalRemaining = 0;
    let activeCount = 0;
    for (const loan of loans) {
      totalPrincipal += loan.principalAmount;
      const { remainingBalance } = computeLoanRemainingBalance(loan, loanRepayments);
      if (loan.status === 'active' || loan.status === 'paused') {
        totalRemaining += remainingBalance;
      }
      if (loan.status === 'active' && remainingBalance > 0) activeCount += 1;
    }
    return { totalPrincipal, totalRemaining, activeCount };
  }, [loans, loanRepayments]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = loanSchema.safeParse({
      employeeId: empId,
      principalAmount: principal,
      monthlyInstallment: installment,
      disbursedAt,
      status,
      notes,
    });
    if (!parsed.success) {
      notify('error', parsed.error.issues[0]?.message || 'Check loan fields.');
      return;
    }
    const emp = employees.find((x) => x.id === parsed.data.employeeId);
    if (!emp) return;
    setBusy(true);
    try {
      await saveLoan({
        employee: emp,
        principalAmount: parsed.data.principalAmount,
        monthlyInstallment: parsed.data.monthlyInstallment,
        disbursedAt: parsed.data.disbursedAt,
        status: parsed.data.status,
        notes: parsed.data.notes,
        recordInLedger,
        paymentMethod,
      });
      setCreateOpen(false);
      setPrincipal('');
      setInstallment('');
      setNotes('');
      await onRefresh();
      notify('success', `Loan created for ${emp.code}.`);
    } catch (err) {
      notify('error', sanitizeErrorMessage(err, 'Failed to save loan.'));
    } finally {
      setBusy(false);
    }
  };

  const handleStatusChange = async (loan: Loan, nextStatus: LoanStatus) => {
    setBusy(true);
    try {
      await updateLoanStatus(loan, nextStatus);
      await onRefresh();
      notify('success', `Loan marked ${nextStatus.replace('_', ' ')}.`);
    } catch (err) {
      notify('error', sanitizeErrorMessage(err, 'Could not update loan status.'));
    } finally {
      setBusy(false);
    }
  };

  const handleManualRepay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repayTarget) return;
    const parsed = loanRepaymentSchema.safeParse({
      loanId: repayTarget.id,
      amount: repayAmount,
      notes: repayNotes,
      recordInLedger: repayLedger,
      paymentMethod: repayMethod,
      idempotencyKey: repayIdempotencyKey || undefined,
    });
    if (!parsed.success) {
      notify('error', parsed.error.issues[0]?.message || 'Check repayment amount.');
      return;
    }
    setBusy(true);
    try {
      await recordManualLoanRepayment({
        loan: repayTarget,
        existingRepayments: loanRepayments,
        amount: parsed.data.amount,
        notes: parsed.data.notes,
        recordInLedger: parsed.data.recordInLedger,
        paymentMethod: parsed.data.paymentMethod,
        idempotencyKey: parsed.data.idempotencyKey,
      });
      setRepayTarget(null);
      setRepayAmount('');
      setRepayNotes('');
      setRepayIdempotencyKey('');
      await onRefresh();
      notify('success', 'Repayment recorded and balance updated.');
    } catch (err) {
      notify('error', sanitizeErrorMessage(err, 'Could not record repayment.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Loans & Advances Ledger"
        subtitle="Approval workflow, pause/resume payroll deductions, and live balances derived from immutable repayments."
        actions={
          <button
            type="button"
            onClick={() => {
              setEmpId(employees[0]?.id || '');
              setCreateOpen(true);
            }}
            disabled={employees.length === 0}
            className={btnPrimaryCls}
          >
            <Plus className="w-4 h-4" />
            New Loan / Advance
          </button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Outstanding Balance</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
            {formatPKR(summary.totalRemaining)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Total Principal Issued</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
            {formatPKR(summary.totalPrincipal)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Active Payroll Deductions</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
            {summary.activeCount}
          </div>
        </div>
      </div>

      {loans.length === 0 ? (
        <EmptyState
          title="No loans or advances recorded"
          description="Create an employee loan or salary advance with a monthly installment. Approved active loans deduct automatically and idempotently on payroll finalize."
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden mb-8">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50/70 border-b border-slate-200 text-xs font-medium text-slate-500 uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Disbursed</th>
                  <th className="px-4 py-3 text-right">Principal</th>
                  <th className="px-4 py-3 text-right">Installment/mo</th>
                  <th className="px-4 py-3 text-right">Repaid</th>
                  <th className="px-4 py-3 text-right">Remaining</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loans.map((loan) => {
                  const { totalRepaid, remainingBalance } = computeLoanRemainingBalance(
                    loan,
                    loanRepayments,
                  );
                  return (
                    <tr key={loan.id} className="hover:bg-slate-50/50">
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{loan.employeeName}</div>
                        <div className="text-xs font-mono text-slate-500">{loan.employeeCode}</div>
                      </td>
                      <td className="px-4 py-3 tabular-nums text-slate-600 whitespace-nowrap">
                        {formatPktDateLabel(loan.disbursedAt)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">
                        {formatPKR(loan.principalAmount)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">
                        {formatPKR(loan.monthlyInstallment)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-700">
                        {formatPKR(totalRepaid)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-slate-900">
                        {formatPKR(remainingBalance)}
                      </td>
                      <td className="px-4 py-3 capitalize font-medium text-slate-700">
                        {loan.status.replace('_', ' ')}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                        {(loan.status === 'draft' || loan.status === 'pending_approval') && (
                          <button
                            type="button"
                            onClick={() => handleStatusChange(loan, 'active')}
                            disabled={busy}
                            className="text-xs font-medium text-[#0C5E46] hover:underline cursor-pointer"
                          >
                            Approve
                          </button>
                        )}
                        {loan.status === 'active' && remainingBalance > 0 && (
                          <button
                            type="button"
                            onClick={() => handleStatusChange(loan, 'paused')}
                            disabled={busy}
                            className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 hover:underline cursor-pointer"
                          >
                            <Pause className="w-3 h-3" /> Pause
                          </button>
                        )}
                        {loan.status === 'paused' && remainingBalance > 0 && (
                          <button
                            type="button"
                            onClick={() => handleStatusChange(loan, 'active')}
                            disabled={busy}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#0C5E46] hover:underline cursor-pointer"
                          >
                            <Play className="w-3 h-3" /> Resume
                          </button>
                        )}
                        {remainingBalance > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setRepayTarget(loan);
                              setRepayAmount(String(Math.min(loan.monthlyInstallment, remainingBalance)));
                              setRepayNotes('');
                              setRepayIdempotencyKey(createIdempotencyKey('lrep'));
                            }}
                            disabled={busy}
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 hover:underline cursor-pointer"
                          >
                            <ReceiptText className="w-3 h-3" /> Pay
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {loanRepayments.length > 0 && (
        <div>
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Recent Repayment Ledger</h2>
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50/70 border-b border-slate-200 text-xs font-medium text-slate-500 uppercase tracking-wider">
                  <tr>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Employee</th>
                    <th className="px-4 py-3">Source</th>
                    <th className="px-4 py-3">Notes</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loanRepayments.slice(0, 30).map((rep) => (
                    <tr key={rep.id} className="hover:bg-slate-50/50">
                      <td className="px-4 py-3 tabular-nums text-slate-600 whitespace-nowrap">
                        {formatPktDateLabel(rep.recordedAt.slice(0, 10))}
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-medium text-slate-900">{rep.employeeName}</span>
                        <span className="ml-2 text-xs font-mono text-slate-500">{rep.employeeCode}</span>
                      </td>
                      <td className="px-4 py-3 capitalize text-slate-600">
                        {rep.source.replace('_', ' ')}
                      </td>
                      <td className="px-4 py-3 text-slate-600">{rep.notes || '—'}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-emerald-700">
                        {formatPKR(rep.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* New Loan Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="New Loan / Salary Advance">
        <form onSubmit={handleCreate} className="space-y-4">
          <Field label="Employee">
            <select value={empId} onChange={(e) => setEmpId(e.target.value)} className={inputCls}>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.code} · {emp.fullName}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Principal Amount (PKR)">
              <input
                type="number"
                min={1}
                value={principal}
                onChange={(e) => setPrincipal(e.target.value)}
                placeholder="30000"
                className={inputCls}
                required
              />
            </Field>
            <Field label="Monthly Installment (PKR)">
              <input
                type="number"
                min={1}
                value={installment}
                onChange={(e) => setInstallment(e.target.value)}
                placeholder="5000"
                className={inputCls}
                required
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Disbursement Date">
              <input
                type="date"
                value={disbursedAt}
                onChange={(e) => setDisbursedAt(e.target.value)}
                className={inputCls}
                required
              />
            </Field>
            <Field label="Initial Status">
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as LoanStatus)}
                className={inputCls}
              >
                <option value="pending_approval">Pending Approval</option>
                <option value="active">Approve & Activate Now</option>
                <option value="draft">Draft</option>
              </select>
            </Field>
          </div>
          <Field label="Notes">
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Medical emergency advance"
              className={inputCls}
            />
          </Field>
          <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={recordInLedger}
              onChange={(e) => setRecordInLedger(e.target.checked)}
              className="rounded border-slate-300"
            />
            Record disbursement in Cash-Flow Ledger
          </label>
          {recordInLedger && (
            <Field label="Payment Method">
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className={inputCls}
              >
                <option value="bank_transfer">Bank Transfer</option>
                <option value="cash">Cash</option>
                <option value="jazzcash">JazzCash</option>
                <option value="easypaisa">EasyPaisa</option>
                <option value="cheque">Cheque</option>
              </select>
            </Field>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className={btnSecondaryCls}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className={btnPrimaryCls}>
              Save Loan
            </button>
          </div>
        </form>
      </Modal>

      {/* Manual Repayment Modal */}
      <Modal
        open={Boolean(repayTarget)}
        onClose={() => setRepayTarget(null)}
        title="Record Manual Repayment"
        subtitle={
          repayTarget
            ? `${repayTarget.employeeName} (${repayTarget.employeeCode}) · Remaining ${formatPKR(
                computeLoanRemainingBalance(repayTarget, loanRepayments).remainingBalance,
              )}`
            : undefined
        }
      >
        <form onSubmit={handleManualRepay} className="space-y-4">
          <Field label="Repayment Amount (PKR)">
            <input
              type="number"
              min={1}
              value={repayAmount}
              onChange={(e) => setRepayAmount(e.target.value)}
              className={inputCls}
              required
            />
          </Field>
          <Field label="Notes">
            <input
              value={repayNotes}
              onChange={(e) => setRepayNotes(e.target.value)}
              placeholder="e.g., Cash settlement"
              className={inputCls}
            />
          </Field>
          <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={repayLedger}
              onChange={(e) => setRepayLedger(e.target.checked)}
              className="rounded border-slate-300"
            />
            Record Money In in Cash-Flow Ledger
          </label>
          {repayLedger && (
            <Field label="Payment Method">
              <select
                value={repayMethod}
                onChange={(e) => setRepayMethod(e.target.value as PaymentMethod)}
                className={inputCls}
              >
                <option value="cash">Cash</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="jazzcash">JazzCash</option>
                <option value="easypaisa">EasyPaisa</option>
              </select>
            </Field>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setRepayTarget(null)} className={btnSecondaryCls}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className={btnPrimaryCls}>
              Record Repayment
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
