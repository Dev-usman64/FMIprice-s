import { useRef, useState } from 'react';
import { Download, FileJson, Upload } from 'lucide-react';
import type {
  AttendanceLog,
  CashLedgerEntry,
  CompanySettings,
  Employee,
  EmployeeDocument,
  EmployeeSalaryHistory,
  Holiday,
  LeaveBalance,
  LeaveRequest,
  LeaveType,
  Loan,
  LoanRepayment,
  PayrollAdjustment,
  PayrollItem,
  PayrollRun,
  ShiftAssignment,
} from '../types/hr';
import {
  downloadAttendanceTemplateCsv,
  downloadEmployeeTemplateCsv,
  downloadJsonBackup,
  exportDailyAttendanceCsv,
  exportLedgerCsv,
  exportMonthlyAttendanceCsv,
  exportPayrollCsv,
  parseAttendanceCsvFile,
  parseEmployeesCsvFile,
  type ParsedAttendanceRow,
  type ParsedEmployeeRow,
} from '../lib/csv';
import {
  buildJsonBackupSnapshot,
  commitAttendanceCsvRows,
  commitEmployeesCsvRows,
} from '../lib/hrService';
import { getCurrentPktPeriod, getTodayPktDate } from '../lib/pkt';
import { btnPrimaryCls, btnSecondaryCls, Modal, PageHeader } from './UI';

export function ExportsView({
  employees,
  attendanceLogs,
  shiftAssignments,
  holidays,
  payrollItems,
  ledger,
  settings,
  leaveTypes = [],
  leaveBalances = [],
  leaveRequests = [],
  loans = [],
  loanRepayments = [],
  adjustments = [],
  payrollRuns = [],
  salaryHistory = [],
  employeeDocuments = [],
  onRefresh,
  onNotify,
}: {
  employees: Employee[];
  attendanceLogs: AttendanceLog[];
  shiftAssignments: ShiftAssignment[];
  holidays: Holiday[];
  payrollItems: PayrollItem[];
  ledger: CashLedgerEntry[];
  settings: CompanySettings;
  leaveTypes?: LeaveType[];
  leaveBalances?: LeaveBalance[];
  leaveRequests?: LeaveRequest[];
  loans?: Loan[];
  loanRepayments?: LoanRepayment[];
  adjustments?: PayrollAdjustment[];
  payrollRuns?: PayrollRun[];
  salaryHistory?: EmployeeSalaryHistory[];
  employeeDocuments?: EmployeeDocument[];
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error', text: string) => void;
}) {
  const [dailyDate, setDailyDate] = useState(getTodayPktDate());
  const [period, setPeriod] = useState(getCurrentPktPeriod());

  const empFileRef = useRef<HTMLInputElement | null>(null);
  const attFileRef = useRef<HTMLInputElement | null>(null);

  const [empPreview, setEmpPreview] = useState<ParsedEmployeeRow[] | null>(null);
  const [attPreview, setAttPreview] = useState<ParsedAttendanceRow[] | null>(null);
  const [overwriteAtt, setOverwriteAtt] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleEmpFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    try {
      const existing = new Set(employees.map((x) => x.code.toUpperCase()));
      const rows = await parseEmployeesCsvFile(file, existing);
      setEmpPreview(rows);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to parse employees CSV.');
    }
  };

  const handleAttFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    try {
      const existing = new Set(attendanceLogs.map((l) => `${l.employeeId}_${l.workDate}`));
      const rows = await parseAttendanceCsvFile(file, employees, existing);
      setOverwriteAtt(false);
      setAttPreview(rows);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to parse attendance CSV.');
    }
  };

  const commitEmp = async () => {
    if (!empPreview) return;
    setBusy(true);
    try {
      const count = await commitEmployeesCsvRows(empPreview);
      await onRefresh();
      setEmpPreview(null);
      onNotify('success', `Imported ${count} employees.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Employee import failed.');
    } finally {
      setBusy(false);
    }
  };

  const commitAtt = async () => {
    if (!attPreview) return;
    setBusy(true);
    try {
      const res = await commitAttendanceCsvRows({
        rows: attPreview,
        overwriteExisting: overwriteAtt,
        employees,
        shiftAssignments,
        holidays,
        settings,
      });
      await onRefresh();
      setAttPreview(null);
      onNotify('success', `Imported ${res.imported} attendance records.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Attendance import failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="CSV Import & Export Center"
        subtitle="Bulk import employees or attendance sheets with duplicate detection, and download clean reports."
      />

      {/* Exports Grid */}
      <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200 mb-6 overflow-hidden">
        <div className="px-6 py-4 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">Export Reports</h2>
          <span className="text-[11px] text-slate-500">
            CSV files include UTF-8 BOM &amp; formula-injection protection for Excel
          </span>
        </div>

        <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Daily Attendance CSV</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Single-day check-in/out timestamps (PKT), worked hours, overtime, late minutes, early leaves, and holiday triggers.
            </p>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <input
              type="date"
              value={dailyDate}
              onChange={(e) => setDailyDate(e.target.value)}
              className="h-10 px-3 text-xs font-mono border border-slate-200 rounded-lg bg-white"
            />
            <button
              type="button"
              onClick={() =>
                exportDailyAttendanceCsv(
                  dailyDate,
                  attendanceLogs.filter((l) => l.workDate === dailyDate),
                )
              }
              className={btnSecondaryCls}
            >
              <Download className="w-4 h-4" />
              Export
            </button>
          </div>
        </div>

        <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Monthly Attendance CSV</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Full monthly register with shift notes, worked hours, overtime, and holiday triggers.
            </p>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <input
              type="month"
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
              className="h-10 px-3 text-xs font-mono border border-slate-200 rounded-lg bg-white"
            />
            <button
              type="button"
              onClick={() => exportMonthlyAttendanceCsv(period, attendanceLogs, employees)}
              className={btnSecondaryCls}
            >
              <Download className="w-4 h-4" />
              Export
            </button>
          </div>
        </div>

        <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Payroll Summary & Payout CSV</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Per-employee base salary, overtime pay, allowances, leave/loan deductions, net payable, and bank details for {period}.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              exportPayrollCsv(
                period,
                payrollItems.filter((i) => i.period === period),
              )
            }
            className={btnSecondaryCls}
          >
            <Download className="w-4 h-4" />
            Export Payroll
          </button>
        </div>

        <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Accounts / Cash-Flow Ledger CSV</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              All Money Out (salaries, advances, allowances) and Money In (loan recoveries) entries.
            </p>
          </div>
          <button
            type="button"
            onClick={() => exportLedgerCsv(ledger)}
            className={btnSecondaryCls}
          >
            <Download className="w-4 h-4" />
            Export Ledger
          </button>
        </div>

        <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-50/40">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Full JSON Backup Snapshot</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Admin/HR backup containing settings, roster, attendance, leaves, loans, payroll runs, ledger, salary history, and document metadata (no binary blobs).
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              const snapshot = buildJsonBackupSnapshot({
                settings,
                employees,
                shiftAssignments,
                attendanceLogs,
                holidays,
                leaveTypes,
                leaveBalances,
                leaveRequests,
                loans,
                loanRepayments,
                adjustments,
                payrollRuns,
                payrollItems,
                ledgerEntries: ledger,
                salaryHistory,
                employeeDocuments,
              });
              const stamp = getTodayPktDate();
              downloadJsonBackup(`payledger_backup_${stamp}.json`, snapshot);
              onNotify('success', `Downloaded JSON backup snapshot (${employees.length} staff).`);
            }}
            className={btnSecondaryCls}
          >
            <FileJson className="w-4 h-4" />
            Download JSON Backup
          </button>
        </div>
      </div>

      {/* Imports Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h3 className="text-base font-semibold text-slate-900">Import Employees CSV</h3>
          <p className="text-xs text-slate-500 mt-1">
            Add multiple employees at once with bank details, 10h shift defaults, salaries, and optional Google login emails for the /me portal.
          </p>
          <input
            ref={empFileRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={handleEmpFile}
          />
          <div className="flex flex-wrap items-center gap-3 mt-5">
            <button type="button" onClick={() => empFileRef.current?.click()} className={btnPrimaryCls}>
              <Upload className="w-4 h-4" />
              Upload Employees CSV
            </button>
            <button
              type="button"
              onClick={downloadEmployeeTemplateCsv}
              className="text-xs text-slate-600 hover:text-slate-900 underline cursor-pointer"
            >
              Template CSV
            </button>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h3 className="text-base font-semibold text-slate-900">Import Attendance CSV</h3>
          <p className="text-xs text-slate-500 mt-1">
            Upload check-in/out logs in PKT 24h format (overnight shifts like 22:00 to 06:00 supported automatically).
          </p>
          <input
            ref={attFileRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={handleAttFile}
          />
          <div className="flex flex-wrap items-center gap-3 mt-5">
            <button type="button" onClick={() => attFileRef.current?.click()} className={btnPrimaryCls}>
              <Upload className="w-4 h-4" />
              Upload Attendance CSV
            </button>
            <button
              type="button"
              onClick={downloadAttendanceTemplateCsv}
              className="text-xs text-slate-600 hover:text-slate-900 underline cursor-pointer"
            >
              Template CSV
            </button>
          </div>
        </div>
      </div>

      {/* Employees Import Preview */}
      <Modal
        open={Boolean(empPreview)}
        onClose={() => setEmpPreview(null)}
        title="Employees CSV Preview"
        subtitle={
          empPreview
            ? `${empPreview.filter((r) => r.state === 'valid').length} valid · ${empPreview.filter((r) => r.state === 'duplicate').length} duplicate · ${empPreview.filter((r) => r.state === 'error').length} errors`
            : ''
        }
        maxWidth="max-w-3xl"
      >
        {empPreview && (
          <div className="space-y-4">
            <div className="border border-slate-200 rounded-lg overflow-hidden max-h-72 overflow-y-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-left text-slate-500">
                    <th className="py-2 px-3">Row</th>
                    <th className="py-2 px-3">Code</th>
                    <th className="py-2 px-3">Name</th>
                    <th className="py-2 px-3 text-right">Salary</th>
                    <th className="py-2 px-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {empPreview.map((r) => (
                    <tr key={`${r.rowIndex}-${r.code}`}>
                      <td className="py-2 px-3 font-mono">{r.rowIndex}</td>
                      <td className="py-2 px-3 font-mono">{r.code}</td>
                      <td className="py-2 px-3">{r.fullName}</td>
                      <td className="py-2 px-3 text-right font-mono">{r.baseMonthlySalary}</td>
                      <td
                        className={`py-2 px-3 font-medium ${
                          r.state === 'valid' ? 'text-[#0C5E46]' : 'text-red-700'
                        }`}
                      >
                        {r.message}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
              <button type="button" onClick={() => setEmpPreview(null)} className={btnSecondaryCls}>
                Cancel
              </button>
              <button
                type="button"
                onClick={commitEmp}
                disabled={busy || empPreview.filter((r) => r.state === 'valid').length === 0}
                className={btnPrimaryCls}
              >
                {busy ? 'Importing...' : 'Import Valid Employees'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Attendance Import Preview */}
      <Modal
        open={Boolean(attPreview)}
        onClose={() => setAttPreview(null)}
        title="Attendance CSV Preview"
        maxWidth="max-w-3xl"
      >
        {attPreview && (
          <div className="space-y-4">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={overwriteAtt}
                onChange={(e) => setOverwriteAtt(e.target.checked)}
                className="rounded border-slate-300 text-[#0C5E46]"
              />
              Overwrite existing database rows for matching Employee + Date
            </label>
            <div className="border border-slate-200 rounded-lg overflow-hidden max-h-72 overflow-y-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-left text-slate-500">
                    <th className="py-2 px-3">Row</th>
                    <th className="py-2 px-3">Code</th>
                    <th className="py-2 px-3">Date</th>
                    <th className="py-2 px-3">In / Out</th>
                    <th className="py-2 px-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {attPreview.map((r) => (
                    <tr key={`${r.rowIndex}-${r.employeeCode}`}>
                      <td className="py-2 px-3 font-mono">{r.rowIndex}</td>
                      <td className="py-2 px-3 font-mono">{r.employeeCode}</td>
                      <td className="py-2 px-3 font-mono">{r.workDate}</td>
                      <td className="py-2 px-3 font-mono">
                        {r.checkIn || '—'} / {r.checkOut || '—'}
                      </td>
                      <td
                        className={`py-2 px-3 font-medium ${
                          r.state === 'valid'
                            ? 'text-[#0C5E46]'
                            : r.state === 'exists_db'
                            ? 'text-amber-700'
                            : 'text-red-700'
                        }`}
                      >
                        {r.message}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
              <button type="button" onClick={() => setAttPreview(null)} className={btnSecondaryCls}>
                Cancel
              </button>
              <button type="button" onClick={commitAtt} disabled={busy} className={btnPrimaryCls}>
                {busy ? 'Importing...' : 'Commit Rows'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
