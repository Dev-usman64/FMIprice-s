import { useMemo, useState } from 'react';
import { CalendarCheck2, Check, Plus, Sparkles, X } from 'lucide-react';
import {
  btnPrimaryCls,
  btnSecondaryCls,
  EmptyState,
  Field,
  inputCls,
  Modal,
  PageHeader,
} from './UI';
import {
  saveLeaveType,
  seedDefaultLeaveTypes,
  submitLeaveRequest,
  reviewLeaveRequest,
  upsertLeaveBalance,
} from '../lib/hrService';
import { calculateLeaveDayCount, formatPktDateLabel, getTodayPktDate } from '../lib/pkt';
import { leaveRequestSchema, leaveTypeSchema } from '../lib/schemas';
import type { Employee, HalfDaySlot, LeaveBalance, LeaveRequest, LeaveType } from '../types/hr';

interface Props {
  employees: Employee[];
  leaveTypes: LeaveType[];
  leaveBalances: LeaveBalance[];
  leaveRequests: LeaveRequest[];
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error', text: string) => void;
}

export function LeavesView({
  employees,
  leaveTypes,
  leaveBalances,
  leaveRequests,
  onRefresh,
  notify,
}: Props) {
  const [tab, setTab] = useState<'requests' | 'balances' | 'types'>('requests');
  const [busy, setBusy] = useState(false);

  // New leave request modal
  const [reqOpen, setReqOpen] = useState(false);
  const [reqEmpId, setReqEmpId] = useState(employees[0]?.id || '');
  const [reqTypeId, setReqTypeId] = useState(leaveTypes[0]?.id || '');
  const [reqStart, setReqStart] = useState(getTodayPktDate());
  const [reqEnd, setReqEnd] = useState(getTodayPktDate());
  const [reqHalf, setReqHalf] = useState(false);
  const [reqSlot, setReqSlot] = useState<HalfDaySlot>('first_half');
  const [reqReason, setReqReason] = useState('');

  // Approve/reject modal
  const [reviewTarget, setReviewTarget] = useState<LeaveRequest | null>(null);
  const [allowOverflow, setAllowOverflow] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  // New/edit leave type modal
  const [typeOpen, setTypeOpen] = useState(false);
  const [typeCode, setTypeCode] = useState('');
  const [typeName, setTypeName] = useState('');
  const [typePaid, setTypePaid] = useState(true);
  const [typeQuota, setTypeQuota] = useState('12');
  const [typeAccrual, setTypeAccrual] = useState<LeaveType['accrualMode']>('annual_upfront');

  // Balance allocation modal
  const [balOpen, setBalOpen] = useState(false);
  const [balEmpId, setBalEmpId] = useState(employees[0]?.id || '');
  const [balTypeId, setBalTypeId] = useState(leaveTypes[0]?.id || '');
  const [balYear, setBalYear] = useState(String(new Date().getFullYear()));
  const [balAllocated, setBalAllocated] = useState('14');

  const pendingCount = useMemo(
    () => leaveRequests.filter((r) => r.status === 'pending').length,
    [leaveRequests],
  );
  const currentYear = new Date().getFullYear();

  const handleSeedDefaults = async () => {
    setBusy(true);
    try {
      await seedDefaultLeaveTypes();
      await onRefresh();
      notify('success', 'Default leave types added (Annual, Sick, Casual, Unpaid).');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to initialize leave types.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = leaveRequestSchema.safeParse({
      employeeId: reqEmpId,
      leaveTypeId: reqTypeId,
      startDate: reqStart,
      endDate: reqHalf ? reqStart : reqEnd,
      isHalfDay: reqHalf,
      halfDaySlot: reqHalf ? reqSlot : '',
      reason: reqReason,
    });
    if (!parsed.success) {
      notify('error', parsed.error.issues[0]?.message || 'Check leave request fields.');
      return;
    }
    const emp = employees.find((x) => x.id === parsed.data.employeeId);
    const lt = leaveTypes.find((x) => x.id === parsed.data.leaveTypeId);
    if (!emp || !lt) return;
    setBusy(true);
    try {
      await submitLeaveRequest({
        employeeId: emp.id,
        employeeCode: emp.code,
        employeeName: emp.fullName,
        leaveType: lt,
        startDate: parsed.data.startDate,
        endDate: parsed.data.endDate,
        isHalfDay: parsed.data.isHalfDay,
        halfDaySlot: parsed.data.halfDaySlot,
        reason: parsed.data.reason,
        isAdminAction: true,
      });
      setReqOpen(false);
      setReqReason('');
      await onRefresh();
      notify('success', 'Leave request logged.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to log leave request.');
    } finally {
      setBusy(false);
    }
  };

  const handleReview = async (decision: 'approved' | 'rejected') => {
    if (!reviewTarget) return;
    setBusy(true);
    try {
      const lt = leaveTypes.find((x) => x.id === reviewTarget.leaveTypeId);
      await reviewLeaveRequest({
        request: reviewTarget,
        decision,
        allowUnpaidOverflow: allowOverflow,
        rejectionReason: rejectReason,
        leaveType: lt,
      });
      setReviewTarget(null);
      setAllowOverflow(false);
      setRejectReason('');
      await onRefresh();
      notify('success', decision === 'approved' ? 'Leave approved and balance updated.' : 'Leave rejected.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not update leave request.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveType = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = leaveTypeSchema.safeParse({
      code: typeCode,
      name: typeName,
      isPaid: typePaid,
      annualQuota: typeQuota,
      accrualMode: typeAccrual,
      isActive: true,
    });
    if (!parsed.success) {
      notify('error', parsed.error.issues[0]?.message || 'Check leave type fields.');
      return;
    }
    setBusy(true);
    try {
      await saveLeaveType(parsed.data);
      setTypeOpen(false);
      setTypeCode('');
      setTypeName('');
      await onRefresh();
      notify('success', `Saved leave type ${parsed.data.code}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save leave type.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveBalance = async (e: React.FormEvent) => {
    e.preventDefault();
    const emp = employees.find((x) => x.id === balEmpId);
    const lt = leaveTypes.find((x) => x.id === balTypeId);
    if (!emp || !lt) return;
    const allocated = Number(balAllocated);
    const year = Number(balYear);
    if (!Number.isFinite(allocated) || allocated < 0 || year < 2020 || year > 2100) {
      notify('error', 'Enter a valid year and quota.');
      return;
    }
    setBusy(true);
    try {
      await upsertLeaveBalance({ employee: emp, leaveType: lt, year, allocated });
      setBalOpen(false);
      await onRefresh();
      notify('success', `Updated ${emp.code} ${lt.code} balance.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to update balance.');
    } finally {
      setBusy(false);
    }
  };

  const previewDays = calculateLeaveDayCount(reqStart, reqHalf ? reqStart : reqEnd, reqHalf);

  return (
    <div>
      <PageHeader
        title="Leaves & Half-Day Policy"
        subtitle="Manage paid/unpaid leave types, annual quotas, half-day requests, and unpaid overflow deductions."
        actions={
          <>
            {leaveTypes.length === 0 && (
              <button type="button" onClick={handleSeedDefaults} disabled={busy} className={btnSecondaryCls}>
                <Sparkles className="w-4 h-4" />
                Load Standard Types
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setReqEmpId(employees[0]?.id || '');
                setReqTypeId(leaveTypes[0]?.id || '');
                setReqOpen(true);
              }}
              disabled={employees.length === 0 || leaveTypes.length === 0}
              className={btnPrimaryCls}
            >
              <Plus className="w-4 h-4" />
              Log Leave Request
            </button>
          </>
        }
      />

      <div className="flex items-center gap-6 border-b border-slate-200 mb-6 overflow-x-auto">
        {(
          [
            { id: 'requests', label: `Requests (${pendingCount} pending)` },
            { id: 'balances', label: `Balances (${currentYear})` },
            { id: 'types', label: `Leave Types (${leaveTypes.length})` },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              tab === item.id
                ? 'border-[#0C5E46] text-[#0C5E46]'
                : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'requests' && (
        leaveRequests.length === 0 ? (
          <EmptyState
            title="No leave requests yet"
            description="Log a full-day or half-day leave request here, or enable self-service leave requests in Settings."
          />
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50/70 border-b border-slate-200 text-xs font-medium text-slate-500 uppercase tracking-wider">
                  <tr>
                    <th className="px-4 py-3">Employee</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Dates</th>
                    <th className="px-4 py-3 text-right">Days</th>
                    <th className="px-4 py-3">Reason</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {leaveRequests.map((req) => (
                    <tr key={req.id} className="hover:bg-slate-50/50">
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{req.employeeName}</div>
                        <div className="text-xs font-mono text-slate-500">{req.employeeCode}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-800">{req.leaveTypeCode}</div>
                        <div className="text-xs text-slate-500">{req.isPaid ? 'Paid' : 'Unpaid'}</div>
                      </td>
                      <td className="px-4 py-3 tabular-nums text-slate-700 whitespace-nowrap">
                        {formatPktDateLabel(req.startDate)}
                        {!req.isHalfDay && req.endDate !== req.startDate && (
                          <span className="text-slate-400"> → {formatPktDateLabel(req.endDate)}</span>
                        )}
                        {req.isHalfDay && (
                          <span className="block text-xs text-slate-500">
                            Half day ({req.halfDaySlot === 'second_half' ? 'Second half' : 'First half'})
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900">
                        {req.totalDays}
                        {req.unpaidOverflowDays > 0 && (
                          <span className="block text-xs text-amber-700">
                            {req.unpaidOverflowDays}d unpaid
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600 max-w-xs truncate">{req.reason}</td>
                      <td className="px-4 py-3 capitalize font-medium text-slate-700">
                        {req.status === 'approved' && (
                          <span className="text-emerald-700">Approved</span>
                        )}
                        {req.status === 'pending' && (
                          <span className="text-amber-700">Pending</span>
                        )}
                        {req.status === 'rejected' && <span className="text-red-700">Rejected</span>}
                        {req.status === 'cancelled' && <span className="text-slate-400">Cancelled</span>}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {req.status === 'pending' ? (
                          <button
                            type="button"
                            onClick={() => {
                              setReviewTarget(req);
                              setAllowOverflow(false);
                              setRejectReason('');
                            }}
                            className="text-xs font-medium text-[#0C5E46] hover:underline cursor-pointer"
                          >
                            Review
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}

      {tab === 'balances' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                setBalEmpId(employees[0]?.id || '');
                setBalTypeId(leaveTypes[0]?.id || '');
                setBalOpen(true);
              }}
              disabled={employees.length === 0 || leaveTypes.length === 0}
              className={btnSecondaryCls}
            >
              <Plus className="w-4 h-4" />
              Set Employee Quota
            </button>
          </div>
          {leaveBalances.length === 0 ? (
            <EmptyState
              title="No leave balances allocated"
              description="Balances are initialized automatically when leave requests are approved or manually via Set Employee Quota."
            />
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50/70 border-b border-slate-200 text-xs font-medium text-slate-500 uppercase tracking-wider">
                    <tr>
                      <th className="px-4 py-3">Employee</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3">Year</th>
                      <th className="px-4 py-3 text-right">Allocated</th>
                      <th className="px-4 py-3 text-right">Used</th>
                      <th className="px-4 py-3 text-right">Remaining</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {leaveBalances.map((b) => {
                      const remaining = Math.max(0, Math.round((b.allocated - b.used) * 10) / 10);
                      return (
                        <tr key={b.id} className="hover:bg-slate-50/50">
                          <td className="px-4 py-3">
                            <span className="font-medium text-slate-900">{b.employeeName}</span>
                            <span className="ml-2 text-xs font-mono text-slate-500">{b.employeeCode}</span>
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-700">{b.leaveTypeCode}</td>
                          <td className="px-4 py-3 font-mono tabular-nums text-slate-600">{b.year}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">{b.allocated}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">{b.used}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-slate-900">
                            {remaining}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'types' && (
        <div className="space-y-4">
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setTypeOpen(true)} className={btnSecondaryCls}>
              <Plus className="w-4 h-4" />
              Add Leave Type
            </button>
          </div>
          {leaveTypes.length === 0 ? (
            <EmptyState
              title="No leave types configured"
              description="Click Load Standard Types to seed Annual, Sick, Casual, and Unpaid leave definitions."
              action={
                <button type="button" onClick={handleSeedDefaults} disabled={busy} className={btnPrimaryCls}>
                  Load Standard Types
                </button>
              }
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {leaveTypes.map((lt) => (
                <div key={lt.id} className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-mono text-slate-500">{lt.code}</div>
                      <div className="text-base font-semibold text-slate-900 mt-0.5">{lt.name}</div>
                    </div>
                    <CalendarCheck2 className="w-4 h-4 text-slate-400 shrink-0" />
                  </div>
                  <div className="mt-4 pt-3 border-t border-slate-100 flex items-baseline justify-between text-sm">
                    <span className="text-slate-500">{lt.isPaid ? 'Paid' : 'Unpaid'}</span>
                    <span className="font-mono tabular-nums font-medium text-slate-900">
                      {lt.annualQuota} days/yr
                    </span>
                  </div>
                  <div className="text-xs text-slate-400 mt-1 capitalize">
                    Accrual: {lt.accrualMode.replace('_', ' ')}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* New Leave Request Modal */}
      <Modal open={reqOpen} onClose={() => setReqOpen(false)} title="Log Leave Request">
        <form onSubmit={handleCreateRequest} className="space-y-4">
          <Field label="Employee">
            <select value={reqEmpId} onChange={(e) => setReqEmpId(e.target.value)} className={inputCls}>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.code} · {emp.fullName}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Leave Type">
            <select value={reqTypeId} onChange={(e) => setReqTypeId(e.target.value)} className={inputCls}>
              {leaveTypes.map((lt) => (
                <option key={lt.id} value={lt.id}>
                  {lt.code} — {lt.name} ({lt.isPaid ? 'Paid' : 'Unpaid'})
                </option>
              ))}
            </select>
          </Field>
          <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={reqHalf}
              onChange={(e) => setReqHalf(e.target.checked)}
              className="rounded border-slate-300"
            />
            Half-day leave (0.5 day)
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label={reqHalf ? 'Leave Date' : 'Start Date'}>
              <input
                type="date"
                value={reqStart}
                onChange={(e) => {
                  setReqStart(e.target.value);
                  if (reqHalf || e.target.value > reqEnd) setReqEnd(e.target.value);
                }}
                className={inputCls}
                required
              />
            </Field>
            {reqHalf ? (
              <Field label="Half-Day Slot">
                <select
                  value={reqSlot}
                  onChange={(e) => setReqSlot(e.target.value as HalfDaySlot)}
                  className={inputCls}
                >
                  <option value="first_half">First Half</option>
                  <option value="second_half">Second Half</option>
                </select>
              </Field>
            ) : (
              <Field label="End Date">
                <input
                  type="date"
                  value={reqEnd}
                  min={reqStart}
                  onChange={(e) => setReqEnd(e.target.value)}
                  className={inputCls}
                  required
                />
              </Field>
            )}
          </div>
          <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 font-mono tabular-nums">
            Total calculated days: {previewDays}
          </div>
          <Field label="Reason">
            <input
              type="text"
              value={reqReason}
              onChange={(e) => setReqReason(e.target.value)}
              placeholder="e.g., Medical appointment"
              className={inputCls}
              required
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setReqOpen(false)} className={btnSecondaryCls}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className={btnPrimaryCls}>
              Submit Request
            </button>
          </div>
        </form>
      </Modal>

      {/* Review Leave Modal */}
      <Modal
        open={Boolean(reviewTarget)}
        onClose={() => setReviewTarget(null)}
        title="Review Leave Request"
        subtitle={
          reviewTarget
            ? `${reviewTarget.employeeName} (${reviewTarget.employeeCode}) · ${reviewTarget.leaveTypeCode}`
            : undefined
        }
      >
        {reviewTarget && (
          <div className="space-y-4">
            <div className="text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1">
              <div>
                Dates: <span className="font-mono">{reviewTarget.startDate}</span> to{' '}
                <span className="font-mono">{reviewTarget.endDate}</span> ({reviewTarget.totalDays}{' '}
                day{reviewTarget.totalDays === 1 ? '' : 's'})
              </div>
              <div>Reason: {reviewTarget.reason}</div>
            </div>
            {reviewTarget.isPaid && (
              <label className="flex items-start gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowOverflow}
                  onChange={(e) => setAllowOverflow(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300"
                />
                <span>
                  Convert any overdraft beyond remaining annual quota to unpaid leave (deducted in payroll)
                </span>
              </label>
            )}
            <Field label="Rejection reason (only required if rejecting)">
              <input
                type="text"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Optional reason"
                className={inputCls}
              />
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => handleReview('rejected')}
                disabled={busy}
                className={btnSecondaryCls}
              >
                <X className="w-4 h-4" />
                Reject
              </button>
              <button
                type="button"
                onClick={() => handleReview('approved')}
                disabled={busy}
                className={btnPrimaryCls}
              >
                <Check className="w-4 h-4" />
                Approve Leave
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Add Leave Type Modal */}
      <Modal open={typeOpen} onClose={() => setTypeOpen(false)} title="Add Leave Type">
        <form onSubmit={handleSaveType} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Field label="Code" hint="e.g. ANNUAL, MATERNITY">
              <input
                value={typeCode}
                onChange={(e) => setTypeCode(e.target.value.toUpperCase())}
                className={inputCls}
                required
              />
            </Field>
            <Field label="Annual Quota (days)">
              <input
                type="number"
                min={0}
                max={366}
                step="0.5"
                value={typeQuota}
                onChange={(e) => setTypeQuota(e.target.value)}
                className={inputCls}
                required
              />
            </Field>
          </div>
          <Field label="Display Name">
            <input
              value={typeName}
              onChange={(e) => setTypeName(e.target.value)}
              placeholder="e.g., Bereavement Leave"
              className={inputCls}
              required
            />
          </Field>
          <Field label="Accrual Mode">
            <select
              value={typeAccrual}
              onChange={(e) => setTypeAccrual(e.target.value as LeaveType['accrualMode'])}
              className={inputCls}
            >
              <option value="annual_upfront">Annual Upfront</option>
              <option value="monthly">Monthly Accrual</option>
              <option value="none">None / On Request</option>
            </select>
          </Field>
          <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={typePaid}
              onChange={(e) => setTypePaid(e.target.checked)}
              className="rounded border-slate-300"
            />
            Paid leave (does not deduct daily rate)
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setTypeOpen(false)} className={btnSecondaryCls}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className={btnPrimaryCls}>
              Save Leave Type
            </button>
          </div>
        </form>
      </Modal>

      {/* Set Employee Quota Modal */}
      <Modal open={balOpen} onClose={() => setBalOpen(false)} title="Set Employee Leave Quota">
        <form onSubmit={handleSaveBalance} className="space-y-4">
          <Field label="Employee">
            <select value={balEmpId} onChange={(e) => setBalEmpId(e.target.value)} className={inputCls}>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.code} · {emp.fullName}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Leave Type">
            <select value={balTypeId} onChange={(e) => setBalTypeId(e.target.value)} className={inputCls}>
              {leaveTypes.map((lt) => (
                <option key={lt.id} value={lt.id}>
                  {lt.code} — {lt.name}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Year">
              <input
                type="number"
                value={balYear}
                onChange={(e) => setBalYear(e.target.value)}
                className={inputCls}
                required
              />
            </Field>
            <Field label="Allocated Days">
              <input
                type="number"
                step="0.5"
                min={0}
                value={balAllocated}
                onChange={(e) => setBalAllocated(e.target.value)}
                className={inputCls}
                required
              />
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setBalOpen(false)} className={btnSecondaryCls}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className={btnPrimaryCls}>
              Save Quota
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
