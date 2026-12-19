import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Download, Save, Upload, X } from 'lucide-react';
import type {
  AttendanceBreak,
  AttendanceCorrectionRequest,
  AttendanceLog,
  CompanySettings,
  Employee,
  Holiday,
  ShiftAssignment,
} from '../types/hr';
import {
  buildShiftIsoPair,
  detectMissingCheckout,
  formatMinutesAsHours,
  getTodayPktDate,
  isoToPktHHMM,
  resolveShiftForDate,
} from '../lib/pkt';
import {
  downloadAttendanceTemplateCsv,
  exportDailyAttendanceCsv,
  parseAttendanceCsvFile,
  type ParsedAttendanceRow,
} from '../lib/csv';
import {
  commitAttendanceCsvRows,
  overrideAttendancePolicy,
  reconcileMissingCheckouts,
  resolveMissingCheckout,
  reviewCorrectionRequest,
  reviewOvertime,
  saveAttendanceEntry,
} from '../lib/hrService';
import { missingCheckoutResolveSchema, policyOverrideSchema } from '../lib/schemas';
import { btnPrimaryCls, btnSecondaryCls, Field, inputCls, Modal, PageHeader } from './UI';

interface BulkRowDraft {
  checkIn: string;
  checkOut: string;
  shiftLabel: string;
  notes: string;
  overrideStatus: '' | AttendanceLog['status'];
}

export function AttendanceView({
  employees,
  attendanceLogs,
  attendanceBreaks = [],
  correctionRequests = [],
  shiftAssignments,
  holidays,
  settings,
  onRefresh,
  onNotify,
}: {
  employees: Employee[];
  attendanceLogs: AttendanceLog[];
  attendanceBreaks?: AttendanceBreak[];
  correctionRequests?: AttendanceCorrectionRequest[];
  shiftAssignments: ShiftAssignment[];
  holidays: Holiday[];
  settings: CompanySettings;
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error', text: string) => void;
}) {
  const [selectedDate, setSelectedDate] = useState(getTodayPktDate());
  const [drafts, setDrafts] = useState<Record<string, BulkRowDraft>>({});
  const [savingRowId, setSavingRowId] = useState<string | null>(null);
  const [savingAll, setSavingAll] = useState(false);

  // HR Overtime Approval, Missing Check-Outs, Corrections & Policy Override state
  const [viewMode, setViewMode] = useState<'daily' | 'ot_queue' | 'missing_queue' | 'corrections'>('daily');
  const [reviewLog, setReviewLog] = useState<AttendanceLog | null>(null);
  const [approvedMinsInput, setApprovedMinsInput] = useState('0');
  const [reviewNote, setReviewNote] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);

  const [resolveTarget, setResolveTarget] = useState<AttendanceLog | null>(null);
  const [resolveOutTime, setResolveOutTime] = useState('18:00');
  const [resolveNote, setResolveNote] = useState('');
  const [reconciling, setReconciling] = useState(false);

  const [overrideTarget, setOverrideTarget] = useState<AttendanceLog | null>(null);
  const [overrideReason, setOverrideReason] = useState('');

  const [correctionTarget, setCorrectionTarget] = useState<AttendanceCorrectionRequest | null>(null);
  const [correctionNote, setCorrectionNote] = useState('');

  // CSV Import state
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [csvRows, setCsvRows] = useState<ParsedAttendanceRow[]>([]);
  const [overwriteExisting, setOverwriteExisting] = useState(false);
  const [importingCsv, setImportingCsv] = useState(false);

  const pendingOtLogs = useMemo(
    () =>
      attendanceLogs
        .filter(
          (l) =>
            l.overtimeStatus === 'pending' ||
            (!l.overtimeStatus && (l.overtimeMinutes || 0) > 0),
        )
        .sort((a, b) => b.workDate.localeCompare(a.workDate)),
    [attendanceLogs],
  );

  const missingCheckoutLogs = useMemo(
    () =>
      attendanceLogs
        .filter(
          (l) =>
            l.checkInIso &&
            !l.checkOutIso &&
            l.punchStatus !== 'resolved_manual' &&
            detectMissingCheckout(l, Date.now(), settings.missingCheckoutHours ?? 16),
        )
        .sort((a, b) => b.workDate.localeCompare(a.workDate)),
    [attendanceLogs, settings.missingCheckoutHours],
  );

  const pendingCorrections = useMemo(
    () => correctionRequests.filter((r) => r.status === 'pending'),
    [correctionRequests],
  );

  const breaksByEmployeeDate = useMemo(() => {
    const map = new Map<string, number>();
    attendanceBreaks
      .filter((b) => b.workDate === selectedDate)
      .forEach((b) => {
        const key = b.employeeId;
        map.set(key, (map.get(key) || 0) + (b.durationMinutes || 0));
      });
    return map;
  }, [attendanceBreaks, selectedDate]);

  const handleCorrectionDecision = async (decision: 'approved' | 'rejected') => {
    if (!correctionTarget) return;
    const emp = employees.find((e) => e.id === correctionTarget.employeeId);
    if (!emp) {
      onNotify('error', 'Employee record not found.');
      return;
    }
    setReviewBusy(true);
    try {
      await reviewCorrectionRequest({
        request: correctionTarget,
        decision,
        reviewNote: correctionNote.trim(),
        employee: emp,
        shiftAssignments,
        settings,
      });
      await onRefresh();
      setCorrectionTarget(null);
      setCorrectionNote('');
      onNotify(
        'success',
        decision === 'approved'
          ? `Approved correction & recalculated attendance for ${correctionTarget.employeeCode}.`
          : `Rejected correction request for ${correctionTarget.employeeCode}.`,
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to process correction.');
    } finally {
      setReviewBusy(false);
    }
  };

  const handleReconcileMissing = async () => {
    setReconciling(true);
    try {
      const count = await reconcileMissingCheckouts(
        attendanceLogs,
        settings.missingCheckoutHours ?? 16,
      );
      await onRefresh();
      onNotify(
        'success',
        count > 0
          ? `Flagged ${count} overdue open punch(es) as missing check-out.`
          : 'All open punches are within timeout.',
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Reconciliation failed.');
    } finally {
      setReconciling(false);
    }
  };

  const handleResolveMissing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolveTarget) return;
    const parsed = missingCheckoutResolveSchema.safeParse({
      checkOutHHMM: resolveOutTime,
      resolutionNote: resolveNote,
    });
    if (!parsed.success) {
      onNotify('error', parsed.error.issues[0]?.message || 'Check time and resolution note.');
      return;
    }
    const emp = employees.find((x) => x.id === resolveTarget.employeeId);
    if (!emp) return;
    setReviewBusy(true);
    try {
      await resolveMissingCheckout({
        log: resolveTarget,
        checkOutHHMM: parsed.data.checkOutHHMM,
        resolutionNote: parsed.data.resolutionNote,
        employee: emp,
        shiftAssignments,
        settings,
      });
      await onRefresh();
      setResolveTarget(null);
      setResolveNote('');
      onNotify('success', `Resolved missing check-out for ${resolveTarget.employeeCode}.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not resolve check-out.');
    } finally {
      setReviewBusy(false);
    }
  };

  const handlePolicyOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overrideTarget) return;
    const parsed = policyOverrideSchema.safeParse({ reason: overrideReason });
    if (!parsed.success) {
      onNotify('error', parsed.error.issues[0]?.message || 'Override reason is required.');
      return;
    }
    setReviewBusy(true);
    try {
      await overrideAttendancePolicy({ log: overrideTarget, reason: parsed.data.reason });
      await onRefresh();
      setOverrideTarget(null);
      setOverrideReason('');
      onNotify('success', `Policy flag waived for ${overrideTarget.employeeCode}.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Override failed.');
    } finally {
      setReviewBusy(false);
    }
  };

  const openOtReview = (log: AttendanceLog) => {
    setReviewLog(log);
    setApprovedMinsInput(
      String(
        log.overtimeStatus === 'approved'
          ? log.approvedOvertimeMinutes || log.overtimeMinutes
          : log.overtimeMinutes,
      ),
    );
    setReviewNote(log.notes || '');
  };

  const handleOtDecision = async (decision: 'approved' | 'rejected') => {
    if (!reviewLog) return;
    setReviewBusy(true);
    try {
      const mins = decision === 'approved' ? Math.max(0, Number(approvedMinsInput) || 0) : 0;
      await reviewOvertime({
        log: reviewLog,
        decision,
        approvedMinutes: mins,
        note: reviewNote,
      });
      await onRefresh();
      setReviewLog(null);
      onNotify(
        'success',
        decision === 'approved'
          ? `Approved ${formatMinutesAsHours(mins)} OT for ${reviewLog.employeeCode}.`
          : `Rejected OT for ${reviewLog.employeeCode}.`,
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to save OT decision.');
    } finally {
      setReviewBusy(false);
    }
  };

  const activeEmployees = useMemo(
    () => employees.filter((e) => e.status === 'active'),
    [employees],
  );

  const logsForDate = useMemo(() => {
    const map = new Map<string, AttendanceLog>();
    attendanceLogs
      .filter((l) => l.workDate === selectedDate)
      .forEach((l) => map.set(l.employeeId, l));
    return map;
  }, [attendanceLogs, selectedDate]);

  useEffect(() => {
    const next: Record<string, BulkRowDraft> = {};
    activeEmployees.forEach((emp) => {
      const log = logsForDate.get(emp.id);
      const shift = resolveShiftForDate(emp, selectedDate, shiftAssignments);
      next[emp.id] = {
        checkIn: log?.checkInIso ? isoToPktHHMM(log.checkInIso) : '',
        checkOut: log?.checkOutIso ? isoToPktHHMM(log.checkOutIso) : '',
        shiftLabel: log?.shiftLabel || shift.shiftLabel,
        notes: log?.notes || '',
        overrideStatus: '',
      };
    });
    setDrafts(next);
  }, [activeEmployees, logsForDate, selectedDate, shiftAssignments]);

  const holidayForEmployee = (empId: string) =>
    holidays.find(
      (h) => h.date === selectedDate && (h.scope === 'all' || h.employeeIds.includes(empId)),
    ) || null;

  const officeWideHoliday = holidays.find((h) => h.date === selectedDate && h.scope === 'all');

  const updateDraft = (empId: string, patch: Partial<BulkRowDraft>) => {
    setDrafts((prev) => ({ ...prev, [empId]: { ...prev[empId], ...patch } }));
  };

  const saveOneRow = async (
    emp: Employee,
    customCheckInIso?: string,
    customCheckOutIso?: string,
    overrideStatus?: AttendanceLog['status'],
  ) => {
    const d = drafts[emp.id];
    if (!d) return;
    setSavingRowId(emp.id);
    try {
      const shift = resolveShiftForDate(emp, selectedDate, shiftAssignments);
      const pair =
        customCheckInIso !== undefined || customCheckOutIso !== undefined
          ? {
              checkInIso: customCheckInIso ?? (logsForDate.get(emp.id)?.checkInIso || ''),
              checkOutIso: customCheckOutIso ?? (logsForDate.get(emp.id)?.checkOutIso || ''),
            }
          : buildShiftIsoPair(selectedDate, d.checkIn, d.checkOut);

      await saveAttendanceEntry({
        employee: emp,
        workDate: selectedDate,
        checkInIso: pair.checkInIso,
        checkOutIso: pair.checkOutIso,
        shiftLabel: d.shiftLabel || shift.shiftLabel,
        expectedStartHHMM: shift.expectedStart,
        expectedEndHHMM: shift.expectedEnd,
        expectedShiftHours: shift.shiftHours,
        graceMinutes: settings.graceMinutes,
        earlyLeaveGraceMinutes: settings.earlyLeaveGraceMinutes ?? 10,
        overtimeGraceMinutes: settings.overtimeGraceMinutes ?? 20,
        source: 'manual',
        notes: d.notes,
        holiday: holidayForEmployee(emp.id),
        overrideStatus: overrideStatus || d.overrideStatus || undefined,
      });
      await onRefresh();
      onNotify('success', `Saved ${emp.code} (${selectedDate}).`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save row.');
    } finally {
      setSavingRowId(null);
    }
  };

  const saveAllEdited = async () => {
    setSavingAll(true);
    let savedCount = 0;
    try {
      for (const emp of activeEmployees) {
        const d = drafts[emp.id];
        if (!d) continue;
        const hasInput = Boolean(d.checkIn || d.checkOut || d.notes || d.overrideStatus);
        const existing = logsForDate.get(emp.id);
        if (!hasInput && !existing) continue;
        const shift = resolveShiftForDate(emp, selectedDate, shiftAssignments);
        const pair = buildShiftIsoPair(selectedDate, d.checkIn, d.checkOut);
        await saveAttendanceEntry({
          employee: emp,
          workDate: selectedDate,
          checkInIso: pair.checkInIso,
          checkOutIso: pair.checkOutIso,
          shiftLabel: d.shiftLabel || shift.shiftLabel,
          expectedStartHHMM: shift.expectedStart,
          expectedEndHHMM: shift.expectedEnd,
          expectedShiftHours: shift.shiftHours,
          graceMinutes: settings.graceMinutes,
          earlyLeaveGraceMinutes: settings.earlyLeaveGraceMinutes ?? 10,
          overtimeGraceMinutes: settings.overtimeGraceMinutes ?? 20,
          source: 'manual',
          notes: d.notes,
          holiday: holidayForEmployee(emp.id),
          overrideStatus: d.overrideStatus || undefined,
        });
        savedCount += 1;
      }
      await onRefresh();
      onNotify('success', `Saved ${savedCount} attendance rows for ${selectedDate}.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Bulk save failed.');
    } finally {
      setSavingAll(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    try {
      const existingKeys = new Set(
        attendanceLogs.map((l) => `${l.employeeId}_${l.workDate}`),
      );
      const parsed = await parseAttendanceCsvFile(file, employees, existingKeys);
      setCsvRows(parsed);
      setOverwriteExisting(false);
      setCsvModalOpen(true);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to parse CSV.');
    }
  };

  const handleCommitCsv = async () => {
    setImportingCsv(true);
    try {
      const res = await commitAttendanceCsvRows({
        rows: csvRows,
        overwriteExisting,
        employees,
        shiftAssignments,
        holidays,
        settings,
      });
      await onRefresh();
      setCsvModalOpen(false);
      setCsvRows([]);
      onNotify('success', `Imported ${res.imported} attendance rows (${res.skipped} skipped).`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'CSV import failed.');
    } finally {
      setImportingCsv(false);
    }
  };

  const csvSummary = useMemo(() => {
    return {
      valid: csvRows.filter((r) => r.state === 'valid').length,
      exists: csvRows.filter((r) => r.state === 'exists_db').length,
      duplicate: csvRows.filter((r) => r.state === 'duplicate_file').length,
      errors: csvRows.filter((r) => r.state === 'error').length,
    };
  }, [csvRows]);

  return (
    <div>
      <PageHeader
        title="Attendance"
        subtitle="Live In/Out buttons, manual bulk editor (overnight shift safe), and validated CSV upload."
        actions={
          <>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={handleFileChange}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className={btnSecondaryCls}
            >
              <Upload className="w-4 h-4" />
              Import CSV
            </button>
            <button
              type="button"
              onClick={() => exportDailyAttendanceCsv(selectedDate, Array.from(logsForDate.values()))}
              className={btnSecondaryCls}
            >
              <Download className="w-4 h-4" />
              Daily CSV
            </button>
            <button
              type="button"
              onClick={saveAllEdited}
              disabled={savingAll || activeEmployees.length === 0}
              className={btnPrimaryCls}
            >
              <Save className="w-4 h-4" />
              {savingAll ? 'Saving...' : 'Save All'}
            </button>
          </>
        }
      />

      {/* Mode Toggle + Date bar & Holiday notice */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('daily')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'daily'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Daily Grid
            </button>
            <button
              type="button"
              onClick={() => setViewMode('ot_queue')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'ot_queue'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Pending OT ({pendingOtLogs.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('missing_queue')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'missing_queue'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Missing Outs ({missingCheckoutLogs.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('corrections')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'corrections'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Corrections ({pendingCorrections.length})
            </button>
          </div>

          {viewMode === 'daily' && (
            <div className="flex items-center gap-2.5">
              <label className="text-xs font-medium text-slate-600" htmlFor="att-date">
                Work Date (PKT)
              </label>
              <input
                id="att-date"
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="h-10 px-3 text-sm font-mono bg-white border border-slate-200 rounded-lg"
              />
              <button
                type="button"
                onClick={() => setSelectedDate(getTodayPktDate())}
                className="text-xs font-medium text-[#0C5E46] hover:underline cursor-pointer"
              >
                Today
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={downloadAttendanceTemplateCsv}
          className="text-xs text-slate-500 hover:text-slate-800 underline self-start md:self-auto cursor-pointer"
        >
          Download CSV template
        </button>
      </div>

      {officeWideHoliday && viewMode === 'daily' && (
        <div className="mb-5 px-4 py-3 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-900">
          Holiday / Off-Day Trigger: <strong>{officeWideHoliday.title}</strong> ·{' '}
          {officeWideHoliday.isPaid ? 'Paid Day' : 'Unpaid Off Day'}
          {officeWideHoliday.notes ? ` · ${officeWideHoliday.notes}` : ''}
        </div>
      )}

      {viewMode === 'ot_queue' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100">
            <h2 className="text-base font-semibold text-slate-900">
              Pending Overtime Approvals
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Grace buffer: {settings.overtimeGraceMinutes ?? 20} min. Only explicitly approved
              overtime enters monthly payroll.
            </p>
          </div>
          {pendingOtLogs.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No overtime entries waiting for HR approval.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/60 text-left text-xs text-slate-500">
                    <th className="py-3 px-5 font-medium">Date</th>
                    <th className="py-3 px-4 font-medium">Employee</th>
                    <th className="py-3 px-4 font-medium">Worked</th>
                    <th className="py-3 px-4 font-medium">Detected OT</th>
                    <th className="py-3 px-4 font-medium">Notes</th>
                    <th className="py-3 px-5 font-medium text-right">HR Decision</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pendingOtLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/60">
                      <td className="py-3 px-5 font-mono text-xs text-slate-700">{log.workDate}</td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{log.employeeName}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {log.employeeCode} · {log.shiftLabel}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs">
                        {formatMinutesAsHours(log.workedMinutes)}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs font-medium text-amber-800">
                        {formatMinutesAsHours(log.overtimeMinutes)} ({log.overtimeMinutes}m)
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 max-w-[240px] truncate">
                        {log.notes || '—'}
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openOtReview(log)}
                          className="h-8 px-3 text-xs font-medium bg-[#0C5E46] text-white rounded-md hover:bg-[#0A4B38] cursor-pointer"
                        >
                          Review OT
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : viewMode === 'missing_queue' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Missing Check-Outs Queue
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Open punches exceeding {settings.missingCheckoutHours ?? 16}h timeout block final
                payroll lock until resolved or waived.
              </p>
            </div>
            <button
              type="button"
              onClick={handleReconcileMissing}
              disabled={reconciling}
              className={btnSecondaryCls}
            >
              {reconciling ? 'Scanning...' : 'Flag Overdue Punches'}
            </button>
          </div>
          {missingCheckoutLogs.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No unresolved missing check-outs.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/60 text-left text-xs text-slate-500">
                    <th className="py-3 px-5 font-medium">Date</th>
                    <th className="py-3 px-4 font-medium">Employee</th>
                    <th className="py-3 px-4 font-medium">Checked In (PKT)</th>
                    <th className="py-3 px-4 font-medium">State</th>
                    <th className="py-3 px-5 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {missingCheckoutLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/60">
                      <td className="py-3 px-5 font-mono text-xs text-slate-700">{log.workDate}</td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{log.employeeName}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {log.employeeCode} · {log.shiftLabel}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-700">
                        {isoToPktHHMM(log.checkInIso)}
                      </td>
                      <td className="py-3 px-4 text-xs text-red-700 font-medium">
                        {log.missingCheckoutWaived ? 'Waived' : 'Missing check-out'}
                      </td>
                      <td className="py-3 px-5 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setResolveTarget(log);
                            setResolveOutTime('18:00');
                            setResolveNote('');
                          }}
                          className="h-8 px-3 text-xs font-medium bg-[#0C5E46] text-white rounded-md hover:bg-[#0A4B38] cursor-pointer"
                        >
                          Resolve Time
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : viewMode === 'corrections' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100">
            <h2 className="text-base font-semibold text-slate-900">
              Employee Attendance Correction Requests
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Approving a request transactionally recalculates worked, late, early-leave, and OT
              minutes with an audit note. Locked payroll months are blocked.
            </p>
          </div>
          {correctionRequests.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No correction requests submitted yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/60 text-left text-xs text-slate-500">
                    <th className="py-3 px-5 font-medium">Date</th>
                    <th className="py-3 px-4 font-medium">Employee</th>
                    <th className="py-3 px-4 font-medium">Requested In / Out</th>
                    <th className="py-3 px-4 font-medium">Reason</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-5 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {correctionRequests.map((req) => (
                    <tr key={req.id} className="hover:bg-slate-50/60">
                      <td className="py-3 px-5 font-mono text-xs text-slate-700">
                        {req.requestDate}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{req.employeeName}</div>
                        <div className="text-[11px] font-mono text-slate-500">{req.employeeCode}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-700">
                        {req.requestedCheckIn || '—'} / {req.requestedCheckOut || '—'}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 max-w-[240px]">
                        {req.reason}
                        {req.reviewNote ? (
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            HR Note: {req.reviewNote}
                          </div>
                        ) : null}
                      </td>
                      <td className="py-3 px-4 text-xs capitalize">
                        <span
                          className={
                            req.status === 'approved'
                              ? 'text-[#0C5E46] font-medium'
                              : req.status === 'rejected'
                              ? 'text-red-700 font-medium'
                              : 'text-amber-700 font-medium'
                          }
                        >
                          {req.status}
                        </span>
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        {req.status === 'pending' && (
                          <button
                            type="button"
                            onClick={() => {
                              setCorrectionTarget(req);
                              setCorrectionNote('');
                            }}
                            className="h-8 px-3 text-xs font-medium bg-[#0C5E46] text-white rounded-md hover:bg-[#0A4B38] cursor-pointer"
                          >
                            Review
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
      ) : (
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/60 text-left text-xs text-slate-500">
                <th className="py-3 px-4 font-medium">Employee</th>
                <th className="py-3 px-3 font-medium">Shift</th>
                <th className="py-3 px-3 font-medium">In (PKT)</th>
                <th className="py-3 px-3 font-medium">Out (PKT)</th>
                <th className="py-3 px-3 font-medium">Computed</th>
                <th className="py-3 px-3 font-medium">Breaks</th>
                <th className="py-3 px-3 font-medium">Status / Notes</th>
                <th className="py-3 px-4 font-medium text-right">Quick Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {activeEmployees.map((emp) => {
                const log = logsForDate.get(emp.id);
                const d = drafts[emp.id] || {
                  checkIn: '',
                  checkOut: '',
                  shiftLabel: emp.currentShiftLabel,
                  notes: '',
                  overrideStatus: '',
                };
                const empHoliday = holidayForEmployee(emp.id);
                const isOvernight = Boolean(d.checkIn && d.checkOut && d.checkOut <= d.checkIn);

                return (
                  <tr key={emp.id} className="hover:bg-slate-50/60">
                    <td className="py-3 px-4 min-w-[165px]">
                      <div className="font-medium text-slate-900">{emp.fullName}</div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {emp.code}
                        {empHoliday ? ` · ${empHoliday.title}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <select
                        value={d.shiftLabel}
                        onChange={(e) => updateDraft(emp.id, { shiftLabel: e.target.value })}
                        className="h-9 px-2 text-xs bg-white border border-slate-200 rounded-md"
                      >
                        <option value="Morning">Morning</option>
                        <option value="Afternoon">Afternoon</option>
                        <option value="Evening">Evening</option>
                        <option value="Night">Night</option>
                      </select>
                    </td>
                    <td className="py-3 px-3">
                      <input
                        type="time"
                        value={d.checkIn}
                        onChange={(e) => updateDraft(emp.id, { checkIn: e.target.value })}
                        className="h-9 px-2 text-xs font-mono bg-white border border-slate-200 rounded-md w-[112px]"
                      />
                    </td>
                    <td className="py-3 px-3">
                      <input
                        type="time"
                        value={d.checkOut}
                        onChange={(e) => updateDraft(emp.id, { checkOut: e.target.value })}
                        className="h-9 px-2 text-xs font-mono bg-white border border-slate-200 rounded-md w-[112px]"
                      />
                      {isOvernight && (
                        <div className="text-[10px] text-[#0C5E46] mt-0.5">+1 day overnight</div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-xs font-mono tabular-nums whitespace-nowrap">
                      {log ? (
                        <div>
                          <div className="text-slate-900">
                            {formatMinutesAsHours(log.workedMinutes)}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {log.overtimeMinutes > 0 ? (
                              <button
                                type="button"
                                onClick={() => openOtReview(log)}
                                className={`underline cursor-pointer ${
                                  log.overtimeStatus === 'approved'
                                    ? 'text-[#0C5E46]'
                                    : log.overtimeStatus === 'rejected'
                                    ? 'text-slate-400'
                                    : 'text-amber-700 font-medium'
                                }`}
                              >
                                {log.overtimeStatus === 'approved'
                                  ? `OT ${formatMinutesAsHours(log.approvedOvertimeMinutes || log.overtimeMinutes)} ok`
                                  : log.overtimeStatus === 'rejected'
                                  ? 'OT rejected'
                                  : `OT ${formatMinutesAsHours(log.overtimeMinutes)} pending`}
                              </button>
                            ) : (
                              'No OT'
                            )}
                            {log.lateMinutes > 0 ? ` · Late ${log.lateMinutes}m` : ''}
                            {(log.earlyLeaveMinutes ?? 0) > 0 ? ` · Early ${log.earlyLeaveMinutes}m` : ''}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-xs font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {(breaksByEmployeeDate.get(emp.id) || 0) > 0
                        ? `${breaksByEmployeeDate.get(emp.id)}m`
                        : settings.breakPolicyMode === 'fixed_deduction' && log?.workedMinutes
                        ? log.workedMinutes > (settings.fixedBreakThresholdMinutes ?? 300)
                          ? `${settings.defaultBreakMinutes ?? 30}m (fixed)`
                          : '0m'
                        : '—'}
                    </td>
                    <td className="py-3 px-3 min-w-[180px]">
                      <div className="flex items-center flex-wrap gap-1.5 mb-1">
                        <span
                          className={`text-[11px] font-medium capitalize ${
                            log?.attendanceFlag === 'policy_waived'
                              ? 'text-[#0C5E46]'
                              : log?.status === 'present'
                              ? 'text-[#0C5E46]'
                              : log?.status === 'late'
                              ? 'text-amber-700'
                              : log?.status === 'absent'
                              ? 'text-red-700'
                              : 'text-slate-500'
                          }`}
                        >
                          {log
                            ? log.attendanceFlag === 'policy_waived'
                              ? 'Policy waived'
                              : log.status.replace('_', ' ')
                            : 'Unlogged'}
                        </span>
                        {log?.source && (
                          <span className="text-[10px] text-slate-400 font-mono">
                            · {log.source}
                          </span>
                        )}
                        {log &&
                          ((log.lateMinutes || 0) > 0 || (log.earlyLeaveMinutes || 0) > 0) &&
                          log.attendanceFlag !== 'policy_waived' && (
                            <button
                              type="button"
                              onClick={() => {
                                setOverrideTarget(log);
                                setOverrideReason('');
                              }}
                              className="text-[10px] text-[#0C5E46] underline cursor-pointer ml-1"
                            >
                              Waive flag
                            </button>
                          )}
                      </div>
                      <input
                        type="text"
                        value={d.notes}
                        onChange={(e) => updateDraft(emp.id, { notes: e.target.value })}
                        placeholder="Note / late reason"
                        className="h-8 w-full px-2 text-xs bg-white border border-slate-200 rounded-md"
                      />
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {selectedDate === getTodayPktDate() && !log?.checkInIso && (
                          <button
                            type="button"
                            onClick={() => saveOneRow(emp, new Date().toISOString(), '')}
                            disabled={savingRowId === emp.id}
                            className="h-8 px-2.5 text-xs font-medium bg-[#0C5E46] text-white rounded-md hover:bg-[#0A4B38] cursor-pointer"
                          >
                            In Now
                          </button>
                        )}
                        {selectedDate === getTodayPktDate() &&
                          log?.checkInIso &&
                          !log?.checkOutIso && (
                            <button
                              type="button"
                              onClick={() =>
                                saveOneRow(emp, log.checkInIso, new Date().toISOString())
                              }
                              disabled={savingRowId === emp.id}
                              className="h-8 px-2.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer"
                            >
                              Out Now
                            </button>
                          )}
                        <button
                          type="button"
                          onClick={() => saveOneRow(emp)}
                          disabled={savingRowId === emp.id}
                          className="h-8 px-2.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
                        >
                          {savingRowId === emp.id ? '...' : 'Save'}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      )}

      {/* HR Overtime Review Modal */}
      <Modal
        open={Boolean(reviewLog)}
        onClose={() => setReviewLog(null)}
        title="Review Overtime Entry"
        subtitle={
          reviewLog
            ? `${reviewLog.employeeCode} · ${reviewLog.employeeName} · ${reviewLog.workDate}`
            : ''
        }
      >
        {reviewLog && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs">
              <div>
                <div className="text-slate-500">Total Worked</div>
                <div className="font-mono font-semibold text-slate-900 mt-0.5">
                  {formatMinutesAsHours(reviewLog.workedMinutes)} ({reviewLog.workedMinutes}m)
                </div>
              </div>
              <div>
                <div className="text-slate-500">Detected OT (&gt;{settings.overtimeGraceMinutes ?? 20}m buffer)</div>
                <div className="font-mono font-semibold text-amber-800 mt-0.5">
                  {formatMinutesAsHours(reviewLog.overtimeMinutes)} ({reviewLog.overtimeMinutes}m)
                </div>
              </div>
            </div>

            <Field
              label="Approved Overtime Minutes"
              hint="Adjust manually before approving. Only approved minutes enter payroll."
            >
              <input
                type="number"
                min="0"
                max="1440"
                value={approvedMinsInput}
                onChange={(e) => setApprovedMinsInput(e.target.value)}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>

            <Field label="HR Decision Note">
              <input
                value={reviewNote}
                onChange={(e) => setReviewNote(e.target.value)}
                className={inputCls}
                placeholder="Reason for approval, adjustment, or rejection..."
              />
            </Field>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => handleOtDecision('rejected')}
                disabled={reviewBusy}
                className="inline-flex items-center gap-1.5 h-10 px-3.5 text-sm font-medium text-red-700 border border-red-200 bg-red-50/50 rounded-lg hover:bg-red-50 cursor-pointer"
              >
                <X className="w-4 h-4" />
                Reject OT
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setReviewLog(null)}
                  className={btnSecondaryCls}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => handleOtDecision('approved')}
                  disabled={reviewBusy}
                  className={btnPrimaryCls}
                >
                  <Check className="w-4 h-4" />
                  {reviewBusy ? 'Saving...' : 'Approve OT'}
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* CSV Validation Preview Modal */}
      <Modal
        open={csvModalOpen}
        onClose={() => setCsvModalOpen(false)}
        title="Attendance CSV Validation Preview"
        subtitle={`${csvSummary.valid} valid · ${csvSummary.exists} existing · ${csvSummary.duplicate} duplicate · ${csvSummary.errors} errors`}
        maxWidth="max-w-3xl"
      >
        <div className="space-y-4">
          {csvSummary.exists > 0 && (
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={overwriteExisting}
                onChange={(e) => setOverwriteExisting(e.target.checked)}
                className="rounded border-slate-300 text-[#0C5E46]"
              />
              Overwrite {csvSummary.exists} existing database record(s)
            </label>
          )}
          <div className="border border-slate-200 rounded-lg overflow-hidden max-h-80 overflow-y-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-left text-slate-500">
                  <th className="py-2 px-3 font-medium">Row</th>
                  <th className="py-2 px-3 font-medium">Code</th>
                  <th className="py-2 px-3 font-medium">Date</th>
                  <th className="py-2 px-3 font-medium">In / Out</th>
                  <th className="py-2 px-3 font-medium">Validation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {csvRows.map((row) => (
                  <tr key={`${row.rowIndex}-${row.employeeCode}`}>
                    <td className="py-2 px-3 font-mono text-slate-500">{row.rowIndex}</td>
                    <td className="py-2 px-3 font-mono text-slate-900">{row.employeeCode || '—'}</td>
                    <td className="py-2 px-3 font-mono">{row.workDate || '—'}</td>
                    <td className="py-2 px-3 font-mono">
                      {row.checkIn || '—'} / {row.checkOut || '—'}
                    </td>
                    <td
                      className={`py-2 px-3 font-medium ${
                        row.state === 'valid'
                          ? 'text-[#0C5E46]'
                          : row.state === 'exists_db'
                          ? 'text-amber-700'
                          : 'text-red-700'
                      }`}
                    >
                      {row.message}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
            <button type="button" onClick={() => setCsvModalOpen(false)} className={btnSecondaryCls}>
              Cancel
            </button>
            <button
              type="button"
              onClick={handleCommitCsv}
              disabled={
                importingCsv ||
                (csvSummary.valid === 0 && !(overwriteExisting && csvSummary.exists > 0))
              }
              className={btnPrimaryCls}
            >
              {importingCsv ? 'Importing...' : 'Commit Valid Rows'}
            </button>
          </div>
        </div>
      </Modal>
      {/* Missing Check-Out Resolution Modal */}
      <Modal
        open={Boolean(resolveTarget)}
        onClose={() => setResolveTarget(null)}
        title="Resolve Missing Check-Out"
        subtitle={
          resolveTarget
            ? `${resolveTarget.employeeCode} · ${resolveTarget.employeeName} · ${resolveTarget.workDate}`
            : ''
        }
      >
        <form onSubmit={handleResolveMissing} className="space-y-4">
          <Field
            label="Actual Check-Out Time (PKT, 24h)"
            hint="Overnight times earlier than check-in automatically roll to the next day."
          >
            <input
              type="time"
              value={resolveOutTime}
              onChange={(e) => setResolveOutTime(e.target.value)}
              className={`${inputCls} font-mono`}
              required
            />
          </Field>
          <Field label="Resolution Note (Audit Required)">
            <input
              value={resolveNote}
              onChange={(e) => setResolveNote(e.target.value)}
              placeholder="e.g., Confirmed departure with floor supervisor"
              className={inputCls}
              required
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setResolveTarget(null)} className={btnSecondaryCls}>
              Cancel
            </button>
            <button type="submit" disabled={reviewBusy} className={btnPrimaryCls}>
              {reviewBusy ? 'Saving...' : 'Save Resolution'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Policy Override Modal */}
      <Modal
        open={Boolean(overrideTarget)}
        onClose={() => setOverrideTarget(null)}
        title="Waive Late / Early Policy Flag"
        subtitle={
          overrideTarget
            ? `${overrideTarget.employeeCode} · ${overrideTarget.workDate}`
            : ''
        }
      >
        <form onSubmit={handlePolicyOverride} className="space-y-4">
          <Field
            label="Override Reason (Required for Audit Log)"
            hint="Waived records are excluded from monthly late threshold penalty suggestions."
          >
            <input
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
              placeholder="e.g., Approved traffic delay / official errand"
              className={inputCls}
              required
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setOverrideTarget(null)} className={btnSecondaryCls}>
              Cancel
            </button>
            <button type="submit" disabled={reviewBusy} className={btnPrimaryCls}>
              {reviewBusy ? 'Saving...' : 'Confirm Waiver'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Correction Request Review Modal */}
      <Modal
        open={Boolean(correctionTarget)}
        onClose={() => setCorrectionTarget(null)}
        title="Review Correction Request"
        subtitle={
          correctionTarget
            ? `${correctionTarget.employeeCode} · ${correctionTarget.employeeName} · ${correctionTarget.requestDate}`
            : ''
        }
      >
        {correctionTarget && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs">
              <div>
                <div className="text-slate-500">Requested In</div>
                <div className="font-mono font-semibold text-slate-900 mt-0.5">
                  {correctionTarget.requestedCheckIn || '—'}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Requested Out</div>
                <div className="font-mono font-semibold text-slate-900 mt-0.5">
                  {correctionTarget.requestedCheckOut || '—'}
                </div>
              </div>
              <div className="col-span-2">
                <div className="text-slate-500">Employee Reason</div>
                <div className="text-slate-800 mt-0.5">{correctionTarget.reason}</div>
              </div>
            </div>
            <Field label="HR Resolution Note">
              <input
                value={correctionNote}
                onChange={(e) => setCorrectionNote(e.target.value)}
                placeholder="Approved / rejected reason for audit log"
                className={inputCls}
              />
            </Field>
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={reviewBusy}
                onClick={() => handleCorrectionDecision('rejected')}
                className="inline-flex items-center gap-1.5 h-10 px-3.5 text-sm font-medium text-red-700 border border-red-200 bg-red-50/50 rounded-lg hover:bg-red-50 cursor-pointer"
              >
                <X className="w-4 h-4" />
                Reject
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCorrectionTarget(null)}
                  className={btnSecondaryCls}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={reviewBusy}
                  onClick={() => handleCorrectionDecision('approved')}
                  className={btnPrimaryCls}
                >
                  <Check className="w-4 h-4" />
                  {reviewBusy ? 'Applying...' : 'Approve & Recalculate'}
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
