import { useMemo, useState } from 'react';
import { Eye, Plus, Search } from 'lucide-react';
import type { Employee } from '../types/hr';
import { employeeSchema } from '../lib/schemas';
import { saveEmployee } from '../lib/hrService';
import { formatPKR, getTodayPktDate } from '../lib/pkt';
import {
  btnPrimaryCls,
  btnSecondaryCls,
  EmptyState,
  Field,
  inputCls,
  Modal,
  PageHeader,
} from './UI';

export function EmployeesView({
  employees,
  onSelectEmployee,
  onRefresh,
  onNotify,
}: {
  employees: Employee[];
  onSelectEmployee: (emp: Employee) => void;
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error', text: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'left'>('active');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [saving, setSaving] = useState(false);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  const emptyForm = {
    code: '',
    fullName: '',
    role: '',
    department: 'Operations',
    phone: '',
    email: '',
    photoUrl: '',
    bankName: 'Meezan Bank',
    bankAccountTitle: '',
    bankAccountNumber: '',
    baseMonthlySalary: '60000',
    dailyShiftHours: '10',
    monthlyShiftHours: '300',
    standardStartTime: '09:00',
    status: 'active' as 'active' | 'left',
    joinDate: getTodayPktDate(),
    leftDate: '',
    currentShiftLabel: 'Morning',
    notes: '',
  };

  const [form, setForm] = useState(emptyForm);

  const openAdd = () => {
    const nextNum = String(employees.length + 1).padStart(3, '0');
    setEditing(null);
    setForm({ ...emptyForm, code: `EMP-${nextNum}` });
    setFormErrors({});
    setModalOpen(true);
  };

  const openEdit = (emp: Employee) => {
    setEditing(emp);
    setForm({
      code: emp.code,
      fullName: emp.fullName,
      role: emp.role,
      department: emp.department || '',
      phone: emp.phone || '',
      email: emp.email || '',
      photoUrl: emp.photoUrl || '',
      bankName: emp.bankName || '',
      bankAccountTitle: emp.bankAccountTitle || '',
      bankAccountNumber: emp.bankAccountNumber || '',
      baseMonthlySalary: String(emp.baseMonthlySalary),
      dailyShiftHours: String(emp.dailyShiftHours),
      monthlyShiftHours: String(emp.monthlyShiftHours),
      standardStartTime: emp.standardStartTime || '09:00',
      status: emp.status,
      joinDate: emp.joinDate || getTodayPktDate(),
      leftDate: emp.leftDate || '',
      currentShiftLabel: emp.currentShiftLabel || 'Morning',
      notes: emp.notes || '',
    });
    setFormErrors({});
    setModalOpen(true);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((e) => {
      if (statusFilter !== 'all' && e.status !== statusFilter) return false;
      if (!q) return true;
      return (
        e.fullName.toLowerCase().includes(q) ||
        e.code.toLowerCase().includes(q) ||
        e.role.toLowerCase().includes(q) ||
        (e.currentShiftLabel || '').toLowerCase().includes(q)
      );
    });
  }, [employees, search, statusFilter]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = employeeSchema.safeParse(form);
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      parsed.error.issues.forEach((issue) => {
        if (issue.path[0]) errs[String(issue.path[0])] = issue.message;
      });
      setFormErrors(errs);
      return;
    }
    setSaving(true);
    try {
      await saveEmployee({ id: editing?.id, previousEmail: editing?.email, ...parsed.data });
      await onRefresh();
      setModalOpen(false);
      onNotify(
        'success',
        editing
          ? 'Employee updated.'
          : parsed.data.email
          ? `Employee added & /me login enabled for ${parsed.data.email}.`
          : 'Employee added.',
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save employee.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Employees"
        subtitle="Master roster, bank details, monthly salary, shift baselines, and individual /me portal login emails."
        actions={
          <button type="button" onClick={openAdd} className={btnPrimaryCls}>
            <Plus className="w-4 h-4" />
            Add Employee
          </button>
        }
      />

      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
        <div className="relative w-full sm:max-w-xs">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, code, or role..."
            className={`${inputCls} pl-9`}
          />
        </div>
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
          {(['active', 'left', 'all'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap cursor-pointer ${
                statusFilter === tab
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No matching employees"
          description="Try clearing the search filter or add a new team member."
          action={
            <button type="button" onClick={openAdd} className={btnPrimaryCls}>
              <Plus className="w-4 h-4" />
              Add Employee
            </button>
          }
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/60 text-left text-xs text-slate-500">
                  <th className="py-3 px-5 font-medium">Employee</th>
                  <th className="py-3 px-4 font-medium">Phone & Bank</th>
                  <th className="py-3 px-4 font-medium">Default Shift</th>
                  <th className="py-3 px-4 font-medium text-right">Monthly Salary</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((emp) => (
                  <tr key={emp.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3.5 px-5">
                      <button
                        type="button"
                        onClick={() => onSelectEmployee(emp)}
                        className="text-left group cursor-pointer"
                      >
                        <div className="font-medium text-slate-900 group-hover:text-[#0C5E46]">
                          {emp.fullName}
                        </div>
                        <div className="text-xs text-slate-500 font-mono">
                          {emp.code} · {emp.role}
                        </div>
                        {emp.email && (
                          <div className="text-[11px] text-[#0C5E46] truncate max-w-[230px]">
                            /me: {emp.email}
                          </div>
                        )}
                      </button>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="text-xs text-slate-700 font-mono">{emp.phone || '—'}</div>
                      <div className="text-xs text-slate-500 truncate max-w-[200px]">
                        {emp.bankName ? `${emp.bankName} · ${emp.bankAccountNumber || ''}` : 'No bank set'}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="text-xs font-medium text-slate-800">{emp.currentShiftLabel}</div>
                      <div className="text-xs text-slate-500 font-mono tabular-nums">
                        {emp.standardStartTime} · {emp.dailyShiftHours}h/d ({emp.monthlyShiftHours}h/m)
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                      {formatPKR(emp.baseMonthlySalary)}
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`text-xs font-medium capitalize ${
                          emp.status === 'active' ? 'text-[#0C5E46]' : 'text-slate-500'
                        }`}
                      >
                        {emp.status}
                      </span>
                    </td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectEmployee(emp)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Profile
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(emp)}
                          className="px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
                        >
                          Edit
                        </button>
                      </div>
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
        title={editing ? `Edit ${editing.code}` : 'Add Employee'}
        subtitle="Assign a Google login email so the employee can access their restricted /me check-in portal."
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Employee Code" error={formErrors.code}>
              <input
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                className={`${inputCls} font-mono`}
                placeholder="EMP-006"
              />
            </Field>
            <Field label="Full Name" error={formErrors.fullName}>
              <input
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                className={inputCls}
                placeholder="Muhammad Ali"
              />
            </Field>
            <Field label="Role / Designation" error={formErrors.role}>
              <input
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
                className={inputCls}
                placeholder="Accounts Officer"
              />
            </Field>
            <Field label="Department" error={formErrors.department}>
              <input
                value={form.department}
                onChange={(e) => setForm({ ...form, department: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Phone" error={formErrors.phone}>
              <input
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className={`${inputCls} font-mono`}
                placeholder="0300-1234567"
              />
            </Field>
            <Field label="Status" error={formErrors.status}>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as 'active' | 'left' })}
                className={inputCls}
              >
                <option value="active">Active</option>
                <option value="left">Left</option>
              </select>
            </Field>
          </div>

          <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Base Monthly Salary (PKR)" error={formErrors.baseMonthlySalary}>
              <input
                type="number"
                min="0"
                step="1"
                value={form.baseMonthlySalary}
                onChange={(e) => setForm({ ...form, baseMonthlySalary: e.target.value })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Daily Shift Hours" error={formErrors.dailyShiftHours}>
              <input
                type="number"
                step="0.5"
                value={form.dailyShiftHours}
                onChange={(e) => setForm({ ...form, dailyShiftHours: e.target.value })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Monthly Shift Hours" error={formErrors.monthlyShiftHours}>
              <input
                type="number"
                step="1"
                value={form.monthlyShiftHours}
                onChange={(e) => setForm({ ...form, monthlyShiftHours: e.target.value })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Current Shift Label" error={formErrors.currentShiftLabel}>
              <select
                value={form.currentShiftLabel}
                onChange={(e) => setForm({ ...form, currentShiftLabel: e.target.value })}
                className={inputCls}
              >
                <option value="Morning">Morning</option>
                <option value="Afternoon">Afternoon</option>
                <option value="Evening">Evening</option>
                <option value="Night">Night</option>
                <option value="Flexible">Flexible</option>
              </select>
            </Field>
            <Field label="Expected Start (PKT 24h)" error={formErrors.standardStartTime}>
              <input
                type="time"
                value={form.standardStartTime}
                onChange={(e) => setForm({ ...form, standardStartTime: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </Field>
            <Field label="Join Date" error={formErrors.joinDate}>
              <input
                type="date"
                value={form.joinDate}
                onChange={(e) => setForm({ ...form, joinDate: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </Field>
          </div>

          <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Bank / Wallet" error={formErrors.bankName}>
              <input
                value={form.bankName}
                onChange={(e) => setForm({ ...form, bankName: e.target.value })}
                className={inputCls}
                placeholder="Meezan / HBL / JazzCash"
              />
            </Field>
            <Field label="Account / IBAN / Number" error={formErrors.bankAccountNumber}>
              <input
                value={form.bankAccountNumber}
                onChange={(e) => setForm({ ...form, bankAccountNumber: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </Field>
            <Field
              label="Google Login Email (/me Portal)"
              hint="Employee signs in with this email to check in/out only"
              error={formErrors.email}
            >
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className={inputCls}
                placeholder="name@company.com"
              />
            </Field>
            <Field
              label="Photo URL (optional)"
              hint="https:// image shown inside /me portal"
              error={formErrors.photoUrl}
            >
              <input
                type="url"
                value={form.photoUrl}
                onChange={(e) => setForm({ ...form, photoUrl: e.target.value })}
                className={inputCls}
                placeholder="https://..."
              />
            </Field>
          </div>

          <Field label="Internal Notes">
            <input
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className={inputCls}
              placeholder="Contract or allowance notes..."
            />
          </Field>

          <div className="flex justify-end gap-2.5 pt-4 border-t border-slate-100">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondaryCls}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimaryCls}>
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Employee'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
