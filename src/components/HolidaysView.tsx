import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { Employee, Holiday, HolidayType } from '../types/hr';
import { deleteHoliday, saveHoliday } from '../lib/hrService';
import { formatPktDateLabel, getTodayPktDate } from '../lib/pkt';
import {
  btnPrimaryCls,
  btnSecondaryCls,
  EmptyState,
  Field,
  inputCls,
  Modal,
  PageHeader,
} from './UI';

export function HolidaysView({
  holidays,
  employees,
  onRefresh,
  onNotify,
}: {
  holidays: Holiday[];
  employees: Employee[];
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error', text: string) => void;
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    title: '',
    date: getTodayPktDate(),
    type: 'paid_holiday' as HolidayType,
    isPaid: true,
    scope: 'all' as 'all' | 'specific',
    employeeIds: [] as string[],
    notes: '',
  });

  const toggleEmp = (id: string) => {
    setForm((prev) => ({
      ...prev,
      employeeIds: prev.employeeIds.includes(id)
        ? prev.employeeIds.filter((x) => x !== id)
        : [...prev.employeeIds, id],
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) {
      onNotify('error', 'Please enter a holiday or off-day title.');
      return;
    }
    if (form.scope === 'specific' && form.employeeIds.length === 0) {
      onNotify('error', 'Select at least one employee for specific scope.');
      return;
    }
    setBusy(true);
    try {
      await saveHoliday({
        title: form.title.trim(),
        date: form.date,
        type: form.type,
        isPaid: form.isPaid,
        scope: form.scope,
        employeeIds: form.scope === 'all' ? [] : form.employeeIds,
        notes: form.notes.trim(),
      });
      await onRefresh();
      setModalOpen(false);
      setForm({
        title: '',
        date: getTodayPktDate(),
        type: 'paid_holiday',
        isPaid: true,
        scope: 'all',
        employeeIds: [],
        notes: '',
      });
      onNotify('success', 'Holiday / off-day trigger saved.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save holiday.');
    } finally {
      setBusy(false);
    }
  };

  const typeLabel: Record<HolidayType, string> = {
    paid_holiday: 'Paid Holiday',
    company_off: 'Company Off',
    unpaid_off: 'Unpaid Off',
    custom_trigger: 'Custom Trigger',
  };

  return (
    <div>
      <PageHeader
        title="Holidays & Off-Days"
        subtitle="Log public holidays (e.g. Allama Iqbal Day), Sunday/company offs, or unpaid triggers shown across attendance & payroll."
        actions={
          <button type="button" onClick={() => setModalOpen(true)} className={btnPrimaryCls}>
            <Plus className="w-4 h-4" />
            Add Holiday / Off-Day
          </button>
        }
      />

      {holidays.length === 0 ? (
        <EmptyState
          title="No holidays logged yet"
          description="Add national holidays or office-closed days so HR and payslips clearly note why staff had no check-in."
          action={
            <button type="button" onClick={() => setModalOpen(true)} className={btnPrimaryCls}>
              <Plus className="w-4 h-4" />
              Add First Holiday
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
                  <th className="py-3 px-4 font-medium">Title & Notes</th>
                  <th className="py-3 px-4 font-medium">Type</th>
                  <th className="py-3 px-4 font-medium">Pay Treatment</th>
                  <th className="py-3 px-4 font-medium">Scope</th>
                  <th className="py-3 px-5 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {holidays.map((h) => (
                  <tr key={h.id} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-5 font-mono text-xs text-slate-700 whitespace-nowrap">
                      {formatPktDateLabel(h.date)}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-medium text-slate-900">{h.title}</div>
                      {h.notes && <div className="text-xs text-slate-500 mt-0.5">{h.notes}</div>}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-700">{typeLabel[h.type]}</td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`text-xs font-medium ${
                          h.isPaid ? 'text-[#0C5E46]' : 'text-red-700'
                        }`}
                      >
                        {h.isPaid ? 'Paid' : 'Unpaid (deducts day rate)'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-600">
                      {h.scope === 'all' ? 'All employees' : `${h.employeeIds.length} selected`}
                    </td>
                    <td className="py-3.5 px-5 text-right">
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteHoliday(h.id, h.title);
                          await onRefresh();
                          onNotify('success', `Deleted ${h.title}.`);
                        }}
                        className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                        aria-label={`Delete ${h.title}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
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
        title="Add Holiday / Off-Day"
        subtitle="Holiday triggers appear on attendance logs and payslip summaries."
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Title">
              <input
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                className={inputCls}
                placeholder="e.g., Allama Iqbal Day"
              />
            </Field>
            <Field label="Date (PKT)">
              <input
                type="date"
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </Field>
            <Field label="Type">
              <select
                value={form.type}
                onChange={(e) => {
                  const t = e.target.value as HolidayType;
                  setForm({
                    ...form,
                    type: t,
                    isPaid: t === 'unpaid_off' ? false : true,
                  });
                }}
                className={inputCls}
              >
                <option value="paid_holiday">Paid Holiday</option>
                <option value="company_off">Company Off</option>
                <option value="unpaid_off">Unpaid Off</option>
                <option value="custom_trigger">Custom Trigger</option>
              </select>
            </Field>
            <Field label="Scope">
              <select
                value={form.scope}
                onChange={(e) => setForm({ ...form, scope: e.target.value as 'all' | 'specific' })}
                className={inputCls}
              >
                <option value="all">All Employees</option>
                <option value="specific">Specific Employees</option>
              </select>
            </Field>
          </div>

          <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={form.isPaid}
              onChange={(e) => setForm({ ...form, isPaid: e.target.checked })}
              className="rounded border-slate-300 text-[#0C5E46]"
            />
            Paid day (no salary deduction)
          </label>

          {form.scope === 'specific' && (
            <div className="border border-slate-200 rounded-lg p-3 max-h-40 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2">
              {employees.map((emp) => (
                <label
                  key={emp.id}
                  className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={form.employeeIds.includes(emp.id)}
                    onChange={() => toggleEmp(emp.id)}
                    className="rounded border-slate-300 text-[#0C5E46]"
                  />
                  <span>
                    {emp.code} · {emp.fullName}
                  </span>
                </label>
              ))}
            </div>
          )}

          <Field label="Reason / Notes">
            <input
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className={inputCls}
              placeholder="Optional explanation shown on payslips"
            />
          </Field>

          <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondaryCls}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className={btnPrimaryCls}>
              {busy ? 'Saving...' : 'Save Holiday'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
