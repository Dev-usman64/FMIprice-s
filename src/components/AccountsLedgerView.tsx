import { useMemo, useState } from 'react';
import { Download, Plus } from 'lucide-react';
import type {
  CashLedgerEntry,
  Employee,
  LedgerCategory,
  PaymentMethod,
} from '../types/hr';
import { addCashLedgerEntry } from '../lib/hrService';
import { exportLedgerCsv } from '../lib/csv';
import { formatPKR, formatPktDateLabel, getTodayPktDate } from '../lib/pkt';
import {
  btnPrimaryCls,
  btnSecondaryCls,
  EmptyState,
  Field,
  inputCls,
  Modal,
  PageHeader,
} from './UI';

export function AccountsLedgerView({
  ledger,
  employees,
  onRefresh,
  onNotify,
}: {
  ledger: CashLedgerEntry[];
  employees: Employee[];
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error', text: string) => void;
}) {
  const [filterDir, setFilterDir] = useState<'all' | 'out' | 'in'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    date: getTodayPktDate(),
    direction: 'out' as 'out' | 'in',
    category: 'loan_advance' as LedgerCategory,
    amount: '',
    employeeId: '',
    paymentMethod: 'cash' as PaymentMethod,
    reference: '',
    notes: '',
  });

  const filtered = useMemo(
    () =>
      ledger.filter((e) => (filterDir === 'all' ? true : e.direction === filterDir)),
    [ledger, filterDir],
  );

  const totalOut = ledger
    .filter((e) => e.direction === 'out')
    .reduce((s, e) => s + e.amount, 0);
  const totalIn = ledger
    .filter((e) => e.direction === 'in')
    .reduce((s, e) => s + e.amount, 0);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(form.amount);
    if (!amount || amount <= 0) {
      onNotify('error', 'Enter a valid amount.');
      return;
    }
    setBusy(true);
    try {
      const emp = employees.find((x) => x.id === form.employeeId) || null;
      await addCashLedgerEntry({
        date: form.date,
        direction: form.direction,
        category: form.category,
        amount,
        employee: emp,
        paymentMethod: form.paymentMethod,
        reference: form.reference,
        notes: form.notes,
      });
      await onRefresh();
      setModalOpen(false);
      setForm({ ...form, amount: '', reference: '', notes: '' });
      onNotify('success', 'Cash-flow transaction posted.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save transaction.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Cash-Flow Ledger"
        subtitle="Track Money Out (salaries, advances, petrol/food payouts, bonuses) and Money In (loan recoveries)."
        actions={
          <>
            <button
              type="button"
              onClick={() => exportLedgerCsv(filtered)}
              className={btnSecondaryCls}
            >
              <Download className="w-4 h-4" />
              Export CSV
            </button>
            <button type="button" onClick={() => setModalOpen(true)} className={btnPrimaryCls}>
              <Plus className="w-4 h-4" />
              Post Entry
            </button>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 border border-slate-200 bg-white rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200 mb-6 overflow-hidden">
        <div className="p-5">
          <p className="text-xs text-slate-500">Total Money Out</p>
          <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {formatPKR(totalOut)}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500">Total Money In (Recoveries)</p>
          <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-[#0C5E46]">
            {formatPKR(totalIn)}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500">Net Outflow</p>
          <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {formatPKR(totalOut - totalIn)}
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between mb-4">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {([
            ['all', 'All Entries'],
            ['out', 'Money Out'],
            ['in', 'Money In'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilterDir(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                filterDir === key
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="text-xs text-slate-500 font-mono">{filtered.length} records</span>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No ledger entries yet"
          description="Salary payouts marked paid in Payroll appear here automatically, or post advances/repayments manually."
          action={
            <button type="button" onClick={() => setModalOpen(true)} className={btnPrimaryCls}>
              Post First Entry
            </button>
          }
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/60 text-left text-xs text-slate-500">
                  <th className="py-3 px-5 font-medium">Date</th>
                  <th className="py-3 px-4 font-medium">Category & Notes</th>
                  <th className="py-3 px-4 font-medium">Employee</th>
                  <th className="py-3 px-4 font-medium">Method / Ref</th>
                  <th className="py-3 px-5 font-medium text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-5 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {formatPktDateLabel(entry.date)}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-medium text-slate-900 capitalize">
                        {entry.category.replace('_', ' ')}
                      </div>
                      {entry.notes && <div className="text-xs text-slate-500">{entry.notes}</div>}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-700">
                      {entry.employeeName ? (
                        <>
                          <div>{entry.employeeName}</div>
                          <div className="font-mono text-slate-400">{entry.employeeCode}</div>
                        </>
                      ) : (
                        'Office / General'
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      <div className="capitalize text-slate-700">
                        {entry.paymentMethod.replace('_', ' ')}
                      </div>
                      <div className="font-mono text-slate-400">{entry.reference || '—'}</div>
                    </td>
                    <td
                      className={`py-3.5 px-5 text-right font-mono tabular-nums font-medium whitespace-nowrap ${
                        entry.direction === 'in' ? 'text-[#0C5E46]' : 'text-slate-900'
                      }`}
                    >
                      {entry.direction === 'in' ? '+' : '-'}
                      {formatPKR(entry.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Post Cash-Flow Entry"
        subtitle="Record an advance, loan repayment, allowance payout, or office disbursement."
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Field label="Date (PKT)">
              <input
                type="date"
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </Field>
            <Field label="Direction">
              <select
                value={form.direction}
                onChange={(e) => {
                  const dir = e.target.value as 'out' | 'in';
                  setForm({
                    ...form,
                    direction: dir,
                    category: dir === 'in' ? 'loan_repayment' : 'loan_advance',
                  });
                }}
                className={inputCls}
              >
                <option value="out">Money Out (Disbursed)</option>
                <option value="in">Money In (Recovery)</option>
              </select>
            </Field>
            <Field label="Category">
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value as LedgerCategory })}
                className={inputCls}
              >
                <option value="salary">Salary</option>
                <option value="loan_advance">Loan / Advance</option>
                <option value="allowance">Allowance (Petrol/Food/Travel)</option>
                <option value="bonus">Bonus</option>
                <option value="loan_repayment">Loan Repayment</option>
                <option value="other">Other</option>
              </select>
            </Field>
            <Field label="Amount (PKR)">
              <input
                type="number"
                min="1"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Employee (optional)">
              <select
                value={form.employeeId}
                onChange={(e) => setForm({ ...form, employeeId: e.target.value })}
                className={inputCls}
              >
                <option value="">Office / General</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.code} · {emp.fullName}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Payment Method">
              <select
                value={form.paymentMethod}
                onChange={(e) => setForm({ ...form, paymentMethod: e.target.value as PaymentMethod })}
                className={inputCls}
              >
                <option value="bank_transfer">Bank Transfer</option>
                <option value="cash">Cash</option>
                <option value="jazzcash">JazzCash</option>
                <option value="easypaisa">Easypaisa</option>
                <option value="cheque">Cheque</option>
              </select>
            </Field>
          </div>
          <Field label="Reference (optional)">
            <input
              value={form.reference}
              onChange={(e) => setForm({ ...form, reference: e.target.value })}
              className={`${inputCls} font-mono`}
              placeholder="SLIP-204"
            />
          </Field>
          <Field label="Notes">
            <input
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className={inputCls}
            />
          </Field>
          <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondaryCls}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className={btnPrimaryCls}>
              {busy ? 'Posting...' : 'Post Transaction'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
