import { useState } from 'react';
import { Save, Trash2 } from 'lucide-react';
import type {
  AppUser,
  BreakPolicyMode,
  CompanySettings,
  HalfDayDeductionMode,
  LatePenaltyMode,
  OvertimeFormula,
  RoleDefinition,
  StaffRole,
  StatutoryCalcMode,
  StatutoryDeductionRule,
  UserProfile,
} from '../types/hr';
import {
  removeAdminRole,
  saveStatutoryRule,
  saveWorkspaceSettings,
  seedDefaultStatutoryRules,
  upsertAdminRole,
} from '../lib/hrService';
import { roleLabel } from '../lib/rbac';
import { settingsSchema } from '../lib/schemas';
import { getTodayPktDate } from '../lib/pkt';
import { btnPrimaryCls, btnSecondaryCls, Field, inputCls, PageHeader } from './UI';
import { RolesApprovalsPanel } from './RolesApprovalsPanel';

export function SettingsView({
  settings,
  statutoryRules = [],
  adminProfiles = [],
  roles = [],
  appUsers = [],
  canManageRoles = false,
  canApproveUsers = false,
  isSuperAdmin = false,
  currentUid = '',
  onRefresh,
  onNotify,
}: {
  settings: CompanySettings;
  statutoryRules?: StatutoryDeductionRule[];
  adminProfiles?: UserProfile[];
  roles?: RoleDefinition[];
  appUsers?: AppUser[];
  canManageRoles?: boolean;
  canApproveUsers?: boolean;
  isSuperAdmin?: boolean;
  currentUid?: string;
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error', text: string) => void;
}) {
  const [form, setForm] = useState({
    companyName: settings.companyName,
    companyAddress: settings.companyAddress || '',
    timezone: settings.timezone || 'Asia/Karachi',
    currency: 'PKR' as const,
    overtimeFormula: settings.overtimeFormula,
    overtimeMultiplier: String(settings.overtimeMultiplier),
    defaultMonthlyHours: String(settings.defaultMonthlyHours),
    defaultDailyShiftHours: String(settings.defaultDailyShiftHours),
    graceMinutes: String(settings.graceMinutes),
    overtimeGraceMinutes: String(settings.overtimeGraceMinutes ?? 20),
    earlyLeaveGraceMinutes: String(settings.earlyLeaveGraceMinutes ?? 10),
    lateThresholdCount: String(settings.lateThresholdCount ?? 3),
    latePenaltyMode: (settings.latePenaltyMode ?? 'flag_only') as LatePenaltyMode,
    latePenaltyValue: String(settings.latePenaltyValue ?? 0),
    halfDayDeductionMode: (settings.halfDayDeductionMode ?? 'half_of_daily') as HalfDayDeductionMode,
    halfDayDeductionValue: String(settings.halfDayDeductionValue ?? 50),
    missingCheckoutHours: String(settings.missingCheckoutHours ?? 16),
    breakPolicyMode: (settings.breakPolicyMode ?? 'none') as BreakPolicyMode,
    defaultBreakMinutes: String(settings.defaultBreakMinutes ?? 30),
    fixedBreakThresholdMinutes: String(settings.fixedBreakThresholdMinutes ?? 300),
    employeePayslipAccessEnabled: Boolean(settings.employeePayslipAccessEnabled),
    employeeLeaveRequestEnabled: Boolean(settings.employeeLeaveRequestEnabled),
    standardStartTime: settings.standardStartTime,
    workingDaysPerMonth: String(settings.workingDaysPerMonth),
  });
  const [busy, setBusy] = useState(false);
  const [statBusy, setStatBusy] = useState(false);
  const [roleForm, setRoleForm] = useState({
    uid: '',
    email: '',
    displayName: '',
    role: 'hr' as StaffRole,
  });
  const [roleBusy, setRoleBusy] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = settingsSchema.safeParse(form);
    if (!parsed.success) {
      onNotify('error', parsed.error.issues[0]?.message || 'Check your configuration values.');
      return;
    }
    setBusy(true);
    try {
      await saveWorkspaceSettings(parsed.data);
      await onRefresh();
      onNotify('success', 'Workspace payroll & shift settings saved.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Settings"
        subtitle="Configure overtime formula, late grace period, working days, and payslip company header."
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSave}
          className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 space-y-5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Company Name (Payslip Header)">
              <input
                value={form.companyName}
                onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Timezone">
              <input
                value={form.timezone}
                onChange={(e) => setForm({ ...form, timezone: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </Field>
          </div>

          <Field label="Office Address (Payslip Header)">
            <input
              value={form.companyAddress}
              onChange={(e) => setForm({ ...form, companyAddress: e.target.value })}
              className={inputCls}
            />
          </Field>

          <div className="pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Overtime Hourly Rate Formula">
              <select
                value={form.overtimeFormula}
                onChange={(e) =>
                  setForm({ ...form, overtimeFormula: e.target.value as OvertimeFormula })
                }
                className={inputCls}
              >
                <option value="calendar_day_div_shift_hours">
                  Monthly ÷ Actual Days in Month (28–31) ÷ Shift Hours (default)
                </option>
                <option value="monthly_rate_div_hours">
                  Monthly Salary ÷ Monthly Hours
                </option>
                <option value="daily_rate_div_hours">
                  Daily Rate (Fixed Working Days) ÷ Shift Hours
                </option>
              </select>
            </Field>
            <Field label="Overtime Multiplier" hint="Default 1.0x straight hourly rate">
              <input
                type="number"
                step="0.1"
                min="0.5"
                max="5"
                value={form.overtimeMultiplier}
                onChange={(e) => setForm({ ...form, overtimeMultiplier: e.target.value })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Default Working Days / Month">
              <input
                type="number"
                min="1"
                max="31"
                value={form.workingDaysPerMonth}
                onChange={(e) => setForm({ ...form, workingDaysPerMonth: e.target.value })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field
              label="Late Arrival Grace (minutes)"
              hint="Punches within this window after shift start are on time"
            >
              <input
                type="number"
                min="0"
                max="180"
                value={form.graceMinutes}
                onChange={(e) => setForm({ ...form, graceMinutes: e.target.value })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field
              label="Overtime Grace Buffer (minutes)"
              hint="Extra minutes at or below this buffer do NOT trigger OT"
            >
              <input
                type="number"
                min="0"
                max="120"
                value={form.overtimeGraceMinutes}
                onChange={(e) => setForm({ ...form, overtimeGraceMinutes: e.target.value })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Default Daily Shift Hours" hint="Standard shift length (e.g., 10h)">
              <input
                type="number"
                step="0.5"
                value={form.defaultDailyShiftHours}
                onChange={(e) => setForm({ ...form, defaultDailyShiftHours: e.target.value })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Default Monthly Hours">
              <input
                type="number"
                step="1"
                value={form.defaultMonthlyHours}
                onChange={(e) => setForm({ ...form, defaultMonthlyHours: e.target.value })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
          </div>

          <div className="pt-4 border-t border-slate-100 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900">
              Late Coming, Early Leave &amp; Half-Day Rules Engine
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Early Leave Grace (minutes)">
                <input
                  type="number"
                  min="0"
                  max="180"
                  value={form.earlyLeaveGraceMinutes}
                  onChange={(e) => setForm({ ...form, earlyLeaveGraceMinutes: e.target.value })}
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </Field>
              <Field
                label="Missing Check-Out Timeout (hours)"
                hint="Open punches past this mark as Missing Out"
              >
                <input
                  type="number"
                  min="1"
                  max="48"
                  value={form.missingCheckoutHours}
                  onChange={(e) => setForm({ ...form, missingCheckoutHours: e.target.value })}
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </Field>
              <Field
                label="Monthly Late Threshold (N lates)"
                hint="Suggests draft deduction per N lates (never auto-mutates logs)"
              >
                <input
                  type="number"
                  min="0"
                  max="31"
                  value={form.lateThresholdCount}
                  onChange={(e) => setForm({ ...form, lateThresholdCount: e.target.value })}
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </Field>
              <Field label="Late Threshold Penalty Mode">
                <select
                  value={form.latePenaltyMode}
                  onChange={(e) =>
                    setForm({ ...form, latePenaltyMode: e.target.value as LatePenaltyMode })
                  }
                  className={inputCls}
                >
                  <option value="flag_only">Flag Only (no suggested deduction)</option>
                  <option value="half_day">Half Day Salary</option>
                  <option value="fixed_amount">Fixed Amount (PKR)</option>
                  <option value="daily_fraction">Daily Rate Fraction (0–1)</option>
                </select>
              </Field>
              <Field
                label="Late Penalty Value"
                hint="PKR for fixed_amount, or fraction (e.g. 0.5) for daily_fraction"
              >
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  value={form.latePenaltyValue}
                  onChange={(e) => setForm({ ...form, latePenaltyValue: e.target.value })}
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </Field>
              <Field label="Half-Day Deduction Mode">
                <select
                  value={form.halfDayDeductionMode}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      halfDayDeductionMode: e.target.value as HalfDayDeductionMode,
                    })
                  }
                  className={inputCls}
                >
                  <option value="half_of_daily">50% of Daily Rate (default)</option>
                  <option value="fixed_amount">Fixed Amount (PKR)</option>
                  <option value="percent">Custom % of Daily Rate</option>
                </select>
              </Field>
              <Field
                label="Half-Day Deduction Value"
                hint="PKR for fixed_amount, or % (e.g. 50) for percent"
              >
                <input
                  type="number"
                  step="1"
                  min="0"
                  value={form.halfDayDeductionValue}
                  onChange={(e) => setForm({ ...form, halfDayDeductionValue: e.target.value })}
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </Field>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900">Break Time Policy</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Field label="Break Tracking Mode">
                <select
                  value={form.breakPolicyMode}
                  onChange={(e) =>
                    setForm({ ...form, breakPolicyMode: e.target.value as BreakPolicyMode })
                  }
                  className={inputCls}
                >
                  <option value="none">None (no break deduction)</option>
                  <option value="fixed_deduction">Fixed Deduction</option>
                  <option value="punch_tracked">Employee Punch Tracked (/me)</option>
                </select>
              </Field>
              <Field label="Default Break (minutes)">
                <input
                  type="number"
                  min="0"
                  max="240"
                  value={form.defaultBreakMinutes}
                  onChange={(e) => setForm({ ...form, defaultBreakMinutes: e.target.value })}
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </Field>
              <Field
                label="Fixed Threshold (minutes)"
                hint="Apply fixed break if shift exceeds this"
              >
                <input
                  type="number"
                  min="0"
                  max="960"
                  value={form.fixedBreakThresholdMinutes}
                  onChange={(e) => setForm({ ...form, fixedBreakThresholdMinutes: e.target.value })}
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </Field>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Employee Portal (/me) Access Controls</h3>
            <label className="flex items-start gap-3 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.employeePayslipAccessEnabled}
                onChange={(e) =>
                  setForm({ ...form, employeePayslipAccessEnabled: e.target.checked })
                }
                className="mt-0.5 rounded border-slate-300"
              />
              <span>
                <strong className="text-slate-900">Allow employees to view published payslips</strong>
                <span className="block text-xs text-slate-500">
                  Off by default. Even when enabled, employees can only see their own explicitly published slips.
                </span>
              </span>
            </label>
            <label className="flex items-start gap-3 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.employeeLeaveRequestEnabled}
                onChange={(e) =>
                  setForm({ ...form, employeeLeaveRequestEnabled: e.target.checked })
                }
                className="mt-0.5 rounded border-slate-300"
              />
              <span>
                <strong className="text-slate-900">Allow employees to submit leave requests</strong>
                <span className="block text-xs text-slate-500">
                  Lets staff view their own leave balances and submit pending requests on /me.
                </span>
              </span>
            </label>
          </div>

          <div className="pt-4 border-t border-slate-100 flex justify-end">
            <button type="submit" disabled={busy} className={btnPrimaryCls}>
              <Save className="w-4 h-4" />
              {busy ? 'Saving...' : 'Save Configuration'}
            </button>
          </div>
        </form>

        <div className="lg:col-span-4 space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 text-xs text-slate-600 leading-relaxed">
            <h2 className="text-sm font-semibold text-slate-900">Payroll &amp; OT Rules</h2>
            <div>
              <p className="font-medium text-slate-800">Calendar-Day Hourly Rate</p>
              <p className="mt-0.5">
                Daily rate divides monthly salary by actual calendar days (28, 29, 30, or 31).
                Hourly rate divides that daily rate by the employee&apos;s standard shift hours (e.g., 10h).
              </p>
            </div>
            <div>
              <p className="font-medium text-slate-800">20-Min OT Grace &amp; HR Approval</p>
              <p className="mt-0.5">
                Minor extra minutes at or below the OT grace buffer never trigger overtime.
                Detected overtime stays <span className="font-medium text-slate-900">Pending</span> until
                Admin/HR explicitly approves (or adjusts) it in Attendance.
              </p>
            </div>
            <div>
              <p className="font-medium text-slate-800">Overnight Shifts &amp; PKT</p>
              <p className="mt-0.5">
                Timestamps save in UTC and display in PKT (UTC+05:00). Check-outs earlier than
                check-in roll cleanly to the next day.
              </p>
            </div>
            <div>
              <p className="font-medium text-slate-800">Double-Deduction Safeguard</p>
              <p className="mt-0.5">
                Finalizing payroll marks linked adjustments as applied so they cannot be deducted twice.
              </p>
            </div>
          </div>

          {/* Optional Statutory Deductions Panel (OFF by default) */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Statutory Deductions</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Optional Tax, EOBI &amp; Provident Fund. All rules default to OFF.
                </p>
              </div>
              {statutoryRules.length === 0 && (
                <button
                  type="button"
                  disabled={statBusy}
                  onClick={async () => {
                    setStatBusy(true);
                    try {
                      await seedDefaultStatutoryRules();
                      await onRefresh();
                      onNotify('success', 'Default statutory rules initialized (OFF).');
                    } catch (err) {
                      onNotify('error', err instanceof Error ? err.message : 'Seed failed.');
                    } finally {
                      setStatBusy(false);
                    }
                  }}
                  className="text-xs font-medium text-[#0C5E46] hover:underline shrink-0 cursor-pointer"
                >
                  Initialize
                </button>
              )}
            </div>
            {statutoryRules.length === 0 ? (
              <p className="text-xs text-slate-500">
                No statutory rules active. Payroll runs without Tax/EOBI/PF deductions.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {statutoryRules.map((rule) => (
                  <div key={rule.id} className="py-3 space-y-2 text-xs">
                    <label className="flex items-center justify-between gap-2 cursor-pointer">
                      <span className="font-medium text-slate-900">{rule.label}</span>
                      <input
                        type="checkbox"
                        checked={rule.isEnabled}
                        disabled={statBusy}
                        onChange={async (e) => {
                          setStatBusy(true);
                          try {
                            await saveStatutoryRule({
                              id: rule.id,
                              code: rule.code,
                              label: rule.label,
                              isEnabled: e.target.checked,
                              calcMode: rule.calcMode,
                              value: rule.value,
                              minSalaryThreshold: rule.minSalaryThreshold,
                              effectiveFrom: rule.effectiveFrom || getTodayPktDate(),
                            });
                            await onRefresh();
                            onNotify(
                              'success',
                              `${rule.label} ${e.target.checked ? 'enabled' : 'disabled'}.`,
                            );
                          } catch (err) {
                            onNotify('error', err instanceof Error ? err.message : 'Update failed.');
                          } finally {
                            setStatBusy(false);
                          }
                        }}
                      />
                    </label>
                    <div className="flex items-center gap-2 text-[11px] text-slate-500">
                      <select
                        value={rule.calcMode}
                        disabled={statBusy}
                        onChange={async (e) => {
                          await saveStatutoryRule({
                            ...rule,
                            calcMode: e.target.value as StatutoryCalcMode,
                            effectiveFrom: rule.effectiveFrom || getTodayPktDate(),
                          });
                          await onRefresh();
                        }}
                        className="h-7 px-1.5 border border-slate-200 rounded bg-white text-[11px]"
                      >
                        <option value="fixed">Fixed PKR</option>
                        <option value="percent_of_basic">% of Basic</option>
                      </select>
                      <input
                        type="number"
                        defaultValue={rule.value}
                        min={0}
                        step="0.5"
                        onBlur={async (e) => {
                          const v = Number(e.target.value);
                          if (v !== rule.value && !Number.isNaN(v)) {
                            await saveStatutoryRule({
                              ...rule,
                              value: v,
                              effectiveFrom: rule.effectiveFrom || getTodayPktDate(),
                            });
                            await onRefresh();
                          }
                        }}
                        className="h-7 w-20 px-2 border border-slate-200 rounded font-mono text-[11px]"
                      />
                      <span className="font-mono">
                        {rule.calcMode === 'percent_of_basic' ? '%' : 'PKR'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Multi-Admin Role Management (Owner / super_admin only) */}
      {canManageRoles && (
        <div className="mt-6 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Admin &amp; Staff Role Management
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Separate Owner (Super Admin), HR Manager, and Accountant permissions. Enforced by
              Firestore security rules and UI guards.
            </p>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!roleForm.uid.trim() || !roleForm.email.trim() || !roleForm.displayName.trim()) {
                onNotify('error', 'Enter Firebase UID, email, and display name.');
                return;
              }
              setRoleBusy(true);
              try {
                await upsertAdminRole(roleForm);
                await onRefresh();
                setRoleForm({ uid: '', email: '', displayName: '', role: 'hr' });
                onNotify('success', 'Staff role updated.');
              } catch (err) {
                onNotify('error', err instanceof Error ? err.message : 'Role update failed.');
              } finally {
                setRoleBusy(false);
              }
            }}
            className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end pb-4 border-b border-slate-100"
          >
            <Field label="Firebase UID">
              <input
                value={roleForm.uid}
                onChange={(e) => setRoleForm({ ...roleForm, uid: e.target.value })}
                placeholder="User UID"
                className={`${inputCls} font-mono text-xs`}
                required
              />
            </Field>
            <Field label="Google Email">
              <input
                type="email"
                value={roleForm.email}
                onChange={(e) => setRoleForm({ ...roleForm, email: e.target.value })}
                placeholder="hr@company.com"
                className={inputCls}
                required
              />
            </Field>
            <Field label="Display Name">
              <input
                value={roleForm.displayName}
                onChange={(e) => setRoleForm({ ...roleForm, displayName: e.target.value })}
                placeholder="Full name"
                className={inputCls}
                required
              />
            </Field>
            <Field label="Role">
              <select
                value={roleForm.role}
                onChange={(e) => setRoleForm({ ...roleForm, role: e.target.value as StaffRole })}
                className={inputCls}
              >
                <option value="hr">HR Manager</option>
                <option value="accountant">Accountant</option>
                <option value="super_admin">Owner (Super Admin)</option>
              </select>
            </Field>
            <button type="submit" disabled={roleBusy} className={btnSecondaryCls}>
              Assign Role
            </button>
          </form>

          {adminProfiles.length === 0 ? (
            <p className="text-xs text-slate-500">No additional staff profiles found.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-slate-500">
                    <th className="py-2 pr-4 font-medium">Name</th>
                    <th className="py-2 px-4 font-medium">Email</th>
                    <th className="py-2 px-4 font-medium">UID</th>
                    <th className="py-2 px-4 font-medium">Role</th>
                    <th className="py-2 pl-4 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {adminProfiles.map((p) => (
                    <tr key={p.uid}>
                      <td className="py-2.5 pr-4 font-medium text-slate-900">{p.displayName}</td>
                      <td className="py-2.5 px-4 text-slate-600">{p.email}</td>
                      <td className="py-2.5 px-4 font-mono text-slate-400">{p.uid.slice(0, 14)}…</td>
                      <td className="py-2.5 px-4 font-medium text-[#0C5E46]">
                        {roleLabel(p.role)}
                      </td>
                      <td className="py-2.5 pl-4 text-right">
                        {p.uid !== currentUid && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await removeAdminRole(p.uid, p.email);
                                await onRefresh();
                                onNotify('success', `Removed access for ${p.email}.`);
                              } catch (err) {
                                onNotify('error', err instanceof Error ? err.message : 'Delete failed.');
                              }
                            }}
                            className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                            aria-label="Remove role"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Dynamic User Approvals & Custom Roles Builder */}
      {(canManageRoles || canApproveUsers) && (
        <RolesApprovalsPanel
          roles={roles}
          appUsers={appUsers}
          canManageRoles={canManageRoles}
          canApproveUsers={canApproveUsers}
          isSuperAdmin={isSuperAdmin}
          currentUid={currentUid}
          onRefresh={onRefresh}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
