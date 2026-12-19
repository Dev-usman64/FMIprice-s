import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { PaymentMethod, PayrollItem, PayrollPayout, PayrollRun } from '../types/hr';
import { derivePayoutSummary, formatPKR, formatPktDateTime } from '../lib/pkt';
import { recordSplitPayrollPayout } from '../lib/hrService';
import { createIdempotencyKey, sanitizeErrorMessage } from '../lib/security';
import { btnPrimaryCls, btnSecondaryCls, inputCls, labelCls } from './UI';

export function SplitPayoutModal({
  item,
  run,
  payouts,
  onClose,
  onSaved,
  onToast,
}: {
  item: PayrollItem;
  run: PayrollRun;
  payouts: PayrollPayout[];
  onClose: () => void;
  onSaved: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}) {
  const itemPayouts = useMemo(
    () => payouts.filter((p) => p.payrollItemId === item.id),
    [payouts, item.id],
  );
  const summary = useMemo(
    () => derivePayoutSummary(item.netPayable, itemPayouts),
    [item.netPayable, itemPayouts],
  );

  const [amount, setAmount] = useState(String(summary.dueAmount > 0 ? summary.dueAmount : 0));
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('bank_transfer');
  const [referenceNo, setReferenceNo] = useState('');
  const [notes, setNotes] = useState('');
  const [routeExcessAsLoan, setRouteExcessAsLoan] = useState(false);
  const [busy, setBusy] = useState(false);
  const [idempotencyKey] = useState(() => createIdempotencyKey('pay'));

  const entered = Number(amount) || 0;
  const isOverpay = entered > summary.dueAmount;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (entered <= 0) {
      onToast('Enter a positive payout amount.', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await recordSplitPayrollPayout({
        item,
        run,
        existingPayouts: payouts,
        amount: entered,
        paymentMethod,
        referenceNo: referenceNo.trim(),
        notes: notes.trim(),
        routeExcessAsLoan,
        idempotencyKey,
      });
      await onSaved();
      onToast(
        res.excessRoutedToLoan > 0
          ? `Payout logged. Excess ${formatPKR(res.excessRoutedToLoan)} routed as loan advance.`
          : 'Partial/split payout logged and mirrored to Cash Ledger.',
      );
      onClose();
    } catch (err) {
      onToast(sanitizeErrorMessage(err, 'Could not record payout.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[2px]">
      <div className="w-full max-w-2xl max-h-[90vh] bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col shadow-xl">
        <div className="flex items-center justify-between px-6 py-3.5 border-b border-slate-200 bg-slate-50">
          <div className="text-sm font-medium text-slate-900">
            Split Salary Payouts · {item.employeeCode} ({item.period})
          </div>
          <button type="button" onClick={onClose} className={btnSecondaryCls}>
            <X className="w-4 h-4" />
            Close
          </button>
        </div>

        <div className="overflow-y-auto p-6 space-y-6">
          <div className="grid grid-cols-3 gap-4 pb-4 border-b border-slate-200 text-xs">
            <div>
              <div className="text-slate-500">Net Payable</div>
              <div className="text-lg font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                {formatPKR(item.netPayable)}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Paid to Date</div>
              <div className="text-lg font-mono tabular-nums font-semibold text-[#0C5E46] mt-0.5">
                {formatPKR(summary.paidAmount)}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Remaining Due</div>
              <div className="text-lg font-mono tabular-nums font-semibold text-amber-700 mt-0.5">
                {formatPKR(summary.dueAmount)}
              </div>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4 pb-5 border-b border-slate-200">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={labelCls}>Amount (PKR)</label>
                <input
                  type="number"
                  min={1}
                  className={inputCls}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </div>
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
                <label className={labelCls}>Reference / Slip No.</label>
                <input
                  type="text"
                  className={inputCls}
                  placeholder={`PAY-${item.period}-${item.employeeCode}`}
                  value={referenceNo}
                  onChange={(e) => setReferenceNo(e.target.value)}
                />
              </div>
              <div>
                <label className={labelCls}>Notes</label>
                <input
                  type="text"
                  className={inputCls}
                  placeholder="Optional installment note"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
            </div>

            {isOverpay && (
              <label className="flex items-start gap-2.5 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={routeExcessAsLoan}
                  onChange={(e) => setRouteExcessAsLoan(e.target.checked)}
                />
                <span>
                  Amount exceeds remaining due by{' '}
                  <strong className="font-mono">{formatPKR(entered - summary.dueAmount)}</strong>.
                  Check to explicitly route excess as an active <strong>Loan Advance</strong> (otherwise overpayment is blocked).
                </span>
              </label>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy || (isOverpay && !routeExcessAsLoan)}
                className={btnPrimaryCls}
              >
                {busy ? 'Recording...' : 'Record Payout & Mirror Ledger'}
              </button>
            </div>
          </form>

          <div>
            <h4 className="text-xs font-semibold text-slate-900 mb-2">
              Payment History ({itemPayouts.length})
            </h4>
            {itemPayouts.length === 0 ? (
              <p className="text-xs text-slate-500">No payments recorded for this payslip yet.</p>
            ) : (
              <table className="w-full text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 text-left font-medium">Paid At</th>
                    <th className="py-2 text-left font-medium">Method</th>
                    <th className="py-2 text-left font-medium">Reference</th>
                    <th className="py-2 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {itemPayouts.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2 text-slate-700 font-mono">
                        {formatPktDateTime(p.paidAt)}
                      </td>
                      <td className="py-2 text-slate-700 capitalize">
                        {p.paymentMethod.replace('_', ' ')}
                      </td>
                      <td className="py-2 text-slate-600 font-mono">
                        {p.referenceNo || '—'}
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums font-medium text-slate-900">
                        {formatPKR(p.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
