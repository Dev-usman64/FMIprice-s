import { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Building2,
  Calendar,
  CalendarCheck2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  ListTodo,
  LogIn,
  LogOut,
  Mail,
  MapPin,
  Phone,
  Plus,
  Timer,
  TrendingUp,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  AppUser,
  AttendanceBreak,
  AttendanceLog,
  BreakType,
  EmployeeSelfProfile,
  EmployeeStats,
  EmployeeTask,
  LeaveRequest,
  NotificationCategory,
  PortalLeaveCategory,
  PortalLeaveRecord,
  TaskStatus,
  WorkspaceNotification,
} from '../../types/hr';
import {
  calculateLeaveDayCount,
  formatMinutesAsHours,
  formatPktDateLabel,
  formatPktTime,
  getCurrentPktPeriod,
  getTodayPktDate,
} from '../../lib/pkt';
import { portalLeaveSchema } from '../../lib/schemas';
import { isSafeHttpUrl } from '../../lib/security';
import { btnPrimaryCls, btnSecondaryCls, Field, inputCls } from '../UI';

function formatElapsedHMS(startIso: string, nowMs: number): string {
  const startMs = new Date(startIso).getTime();
  if (Number.isNaN(startMs)) return '00:00:00';
  const totalSec = Math.max(0, Math.floor((nowMs - startMs) / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatWorkedMinutesAsHMS(minutes: number): string {
  const totalSec = Math.max(0, Math.round((minutes || 0) * 60));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function ProfileIdentityHeader({
  selfProfile,
  appUser,
  imgFailed,
  onImgError,
  clockText,
  dateText,
}: {
  selfProfile: EmployeeSelfProfile;
  appUser?: AppUser | null;
  imgFailed: boolean;
  onImgError: () => void;
  clockText: string;
  dateText: string;
}) {
  const initials = selfProfile.fullName
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  const department =
    selfProfile.department || selfProfile.departmentId || appUser?.departmentId || 'General';
  const team = selfProfile.teamId || appUser?.teamId || '—';
  const phone = selfProfile.phone || appUser?.phone || '—';
  const joinDate = selfProfile.joinDate ? formatPktDateLabel(selfProfile.joinDate) : '—';
  const statusLabel = appUser?.status === 'suspended' ? 'suspended' : selfProfile.status;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
        <div className="flex items-center gap-4 min-w-0">
          {selfProfile.photoUrl && !imgFailed ? (
            <img
              src={selfProfile.photoUrl}
              alt={selfProfile.fullName}
              referrerPolicy="no-referrer"
              onError={onImgError}
              className="w-16 h-16 rounded-full object-cover border border-slate-200 shrink-0"
            />
          ) : (
            <div className="w-16 h-16 rounded-full bg-[#EFF8F4] border border-[#0C5E46]/20 flex items-center justify-center text-lg font-semibold text-[#0C5E46] shrink-0">
              {initials || 'EM'}
            </div>
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold text-slate-900 truncate">
                {selfProfile.fullName}
              </h1>
              <span
                className={`text-[11px] font-medium capitalize px-2 py-0.5 rounded-full border ${
                  statusLabel === 'active'
                    ? 'bg-[#EFF8F4] border-[#0C5E46]/25 text-[#0C5E46]'
                    : 'bg-slate-100 border-slate-200 text-slate-600'
                }`}
              >
                {statusLabel}
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-0.5 truncate">
              {selfProfile.role} ·{' '}
              <span className="font-mono text-slate-500">{selfProfile.code}</span>
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {selfProfile.currentShiftLabel} Shift · {selfProfile.standardStartTime} (
              {selfProfile.dailyShiftHours}h) · Read-only identity profile
            </p>
          </div>
        </div>

        <div className="sm:text-right shrink-0">
          <div className="font-mono text-2xl sm:text-3xl font-semibold text-slate-900 tabular-nums">
            {clockText}
          </div>
          <div className="text-xs text-slate-500 mt-1">{dateText}</div>
        </div>
      </div>

      {/* Strictly read-only identity metadata strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-4 border-t border-slate-100 text-xs">
        <div className="flex items-start gap-2 min-w-0">
          <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <div className="text-[11px] text-slate-500">Dept / Team</div>
            <div className="font-medium text-slate-800 truncate">
              {department} {team !== '—' ? `· ${team}` : ''}
            </div>
          </div>
        </div>
        <div className="flex items-start gap-2 min-w-0">
          <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <div className="text-[11px] text-slate-500">Joining Date</div>
            <div className="font-mono text-slate-800 truncate">{joinDate}</div>
          </div>
        </div>
        <div className="flex items-start gap-2 min-w-0">
          <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <div className="text-[11px] text-slate-500">Official Email</div>
            <div className="text-slate-800 truncate">{selfProfile.email}</div>
          </div>
        </div>
        <div className="flex items-start gap-2 min-w-0">
          <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <div className="text-[11px] text-slate-500">Phone Number</div>
            <div className="font-mono text-slate-800 truncate">{phone}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function DutyTimerBoard({
  logs,
  stats,
  todayLog,
  openYesterdayLog,
  canCheckIn,
  canCheckOut,
  busy,
  onPunch,
  breakTrackingEnabled,
  todayBreaks,
  activeBreak,
  breakType,
  onBreakTypeChange,
  onToggleBreak,
}: {
  logs: AttendanceLog[];
  stats: EmployeeStats | null;
  todayLog: AttendanceLog | null;
  openYesterdayLog: AttendanceLog | null;
  canCheckIn: boolean;
  canCheckOut: boolean;
  busy: 'in' | 'out' | 'leave' | 'break' | 'fix' | null;
  onPunch: (action: 'in' | 'out') => void;
  breakTrackingEnabled: boolean;
  todayBreaks: AttendanceBreak[];
  activeBreak: AttendanceBreak | null;
  breakType: BreakType;
  onBreakTypeChange: (t: BreakType) => void;
  onToggleBreak: () => void;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const activeSessionLog =
    (todayLog?.checkInIso && !todayLog.checkOutIso ? todayLog : null) || openYesterdayLog;
  const isCheckedIn = Boolean(activeSessionLog?.checkInIso);

  useEffect(() => {
    if (!isCheckedIn) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [isCheckedIn]);

  const currentPeriod = getCurrentPktPeriod();
  const fallbackTotalMinutes = useMemo(
    () => logs.reduce((s, l) => s + (l.workedMinutes || 0), 0),
    [logs],
  );
  const fallbackMonthOtMinutes = useMemo(
    () =>
      logs
        .filter((l) => l.workDate.startsWith(currentPeriod))
        .reduce((s, l) => s + (l.overtimeMinutes || 0), 0),
    [logs, currentPeriod],
  );

  const cumulativeMinutes =
    stats && stats.totalWorkedMinutes > 0 ? stats.totalWorkedMinutes : fallbackTotalMinutes;
  const monthlyOtMinutes =
    stats && stats.currentMonthPeriod === currentPeriod
      ? stats.currentMonthOvertimeMinutes
      : fallbackMonthOtMinutes;

  const liveDutyText = activeSessionLog?.checkInIso
    ? formatElapsedHMS(activeSessionLog.checkInIso, nowMs)
    : todayLog?.workedMinutes
    ? formatWorkedMinutesAsHMS(todayLog.workedMinutes)
    : '00:00:00';

  return (
    <div className="space-y-4">
      {/* Three metric cards: Live Duty Timer, Cumulative Hours, Monthly Overtime */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div
          className={`rounded-xl border p-4 ${
            isCheckedIn
              ? 'bg-[#EFF8F4] border-[#0C5E46]/30'
              : 'bg-slate-50/70 border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Timer className={`w-3.5 h-3.5 ${isCheckedIn ? 'text-[#0C5E46]' : 'text-slate-400'}`} />
              Live Duty Timer
            </span>
            <span
              className={`text-[10px] font-medium uppercase tracking-wider ${
                isCheckedIn ? 'text-[#0C5E46]' : 'text-slate-400'
              }`}
            >
              {isCheckedIn ? 'Running' : todayLog?.checkOutIso ? 'Paused' : 'Idle'}
            </span>
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {liveDutyText}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {activeSessionLog?.checkInIso
              ? `Started at ${formatPktTime(activeSessionLog.checkInIso)} PKT`
              : todayLog?.checkOutIso
              ? `Checked out at ${formatPktTime(todayLog.checkOutIso)} PKT`
              : 'Persists across reloads'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
            <Clock className="w-3.5 h-3.5 text-slate-400" />
            Cumulative Hours
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {formatMinutesAsHours(cumulativeMinutes)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {stats?.totalDaysWorked
              ? `${stats.totalDaysWorked} day(s) · Day 1 to today`
              : `${logs.filter((l) => l.workedMinutes > 0).length} recent shift(s) logged`}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
            <TrendingUp className="w-3.5 h-3.5 text-slate-400" />
            Monthly Overtime
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {formatMinutesAsHours(monthlyOtMinutes)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {currentPeriod} · Beyond scheduled shift
          </div>
        </div>
      </div>

      {/* Check-In / Check-Out Buttons */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          type="button"
          disabled={!canCheckIn || busy !== null}
          onClick={() => onPunch('in')}
          className="h-14 rounded-xl bg-[#0C5E46] hover:bg-[#0A4B38] disabled:opacity-45 disabled:cursor-not-allowed text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <LogIn className="w-4 h-4" />
          {busy === 'in' ? 'Recording...' : 'Check In'}
        </button>
        <button
          type="button"
          disabled={!canCheckOut || busy !== null}
          onClick={() => onPunch('out')}
          className="h-14 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          {busy === 'out' ? 'Recording...' : 'Check Out'}
        </button>
      </div>

      {breakTrackingEnabled && todayLog?.checkInIso && !todayLog?.checkOutIso && (
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <select
              value={breakType}
              disabled={Boolean(activeBreak) || busy !== null}
              onChange={(e) => onBreakTypeChange(e.target.value as BreakType)}
              className="h-9 px-2.5 text-xs bg-white border border-slate-200 rounded-lg"
            >
              <option value="lunch">Lunch Break</option>
              <option value="tea">Tea Break</option>
              <option value="prayer">Prayer Break</option>
              <option value="other">Other Break</option>
            </select>
            <button
              type="button"
              disabled={busy !== null}
              onClick={onToggleBreak}
              className={activeBreak ? btnSecondaryCls : btnPrimaryCls}
            >
              {busy === 'break'
                ? 'Updating...'
                : activeBreak
                ? `End ${activeBreak.breakType} Break`
                : 'Start Break'}
            </button>
          </div>
          <div className="text-xs font-mono text-slate-500">
            Today breaks: {todayBreaks.reduce((s, b) => s + (b.durationMinutes || 0), 0)}m
          </div>
        </div>
      )}

      {/* Today snapshot */}
      <div className="pt-4 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
        <div>
          <div className="text-slate-500">Today Check-In</div>
          <div className="font-mono font-medium text-slate-900 mt-1 tabular-nums">
            {todayLog?.checkInIso ? formatPktTime(todayLog.checkInIso) : '—'}
          </div>
        </div>
        <div>
          <div className="text-slate-500">Today Check-Out</div>
          <div className="font-mono font-medium text-slate-900 mt-1 tabular-nums">
            {todayLog?.checkOutIso ? formatPktTime(todayLog.checkOutIso) : '—'}
          </div>
        </div>
        <div>
          <div className="text-slate-500">Worked Today</div>
          <div className="font-mono font-medium text-slate-900 mt-1 tabular-nums">
            {todayLog ? formatMinutesAsHours(todayLog.workedMinutes) : '0h 00m'}
          </div>
        </div>
        <div>
          <div className="text-slate-500">Status</div>
          <div className="font-medium text-slate-900 mt-1 capitalize">
            {openYesterdayLog
              ? 'Overnight Shift Open'
              : todayLog
              ? todayLog.status.replace('_', ' ')
              : 'Not checked in'}
          </div>
        </div>
      </div>
    </div>
  );
}

export function LeavesSection({
  logs,
  portalLeaves,
  legacyLeaves,
  loading,
  submitting,
  cancellingId,
  onSubmitPortalLeave,
  onCancelPortalLeave,
  onCancelLegacyLeave,
}: {
  logs: AttendanceLog[];
  portalLeaves: PortalLeaveRecord[];
  legacyLeaves: LeaveRequest[];
  loading: boolean;
  submitting: boolean;
  cancellingId: string | null;
  onSubmitPortalLeave: (data: {
    leaveType: PortalLeaveCategory;
    startDate: string;
    endDate: string;
    reason: string;
  }) => Promise<void>;
  onCancelPortalLeave: (leave: PortalLeaveRecord) => Promise<void>;
  onCancelLegacyLeave: (leave: LeaveRequest) => Promise<void>;
}) {
  const [formOpen, setFormOpen] = useState(false);
  const [leaveType, setLeaveType] = useState<PortalLeaveCategory>('casual');
  const [startDate, setStartDate] = useState(getTodayPktDate());
  const [endDate, setEndDate] = useState(getTodayPktDate());
  const [reason, setReason] = useState('');
  const [localError, setLocalError] = useState('');

  const metrics = useMemo(() => {
    const approvedPortal = portalLeaves.filter((l) => l.status === 'approved');
    const pendingPortal = portalLeaves.filter((l) => l.status === 'pending');
    const approvedLegacy = legacyLeaves.filter((l) => l.status === 'approved');
    const pendingLegacy = legacyLeaves.filter((l) => l.status === 'pending');

    const totalApprovedDays =
      approvedPortal.reduce((s, l) => s + (l.totalDays || 0), 0) +
      approvedLegacy.reduce((s, l) => s + (l.totalDays || 0), 0);
    const totalPending = pendingPortal.length + pendingLegacy.length;
    const totalApprovedCount = approvedPortal.length + approvedLegacy.length;
    const absences = logs.filter((l) => l.status === 'absent').length;
    const workingDays = logs.filter(
      (l) => l.status === 'present' || l.status === 'late' || l.status === 'half_day' || l.status === 'in_progress',
    ).length;

    return {
      totalLeavesTaken: totalApprovedDays,
      approvedLeaves: totalApprovedCount,
      absences,
      pendingRequests: totalPending,
      totalWorkingDays: workingDays,
    };
  }, [portalLeaves, legacyLeaves, logs]);

  const previewDays = calculateLeaveDayCount(startDate, endDate, false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError('');
    const parsed = portalLeaveSchema.safeParse({
      leaveType,
      startDate,
      endDate,
      reason,
    });
    if (!parsed.success) {
      setLocalError(parsed.error.issues[0]?.message || 'Check your leave request fields.');
      return;
    }
    try {
      await onSubmitPortalLeave(parsed.data);
      setReason('');
      setFormOpen(false);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to submit leave request.');
    }
  };

  return (
    <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <CalendarCheck2 className="w-4 h-4 text-[#0C5E46]" />
            Leave Summary &amp; Applications
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Track approved days, absences, pending requests, and apply for new leave.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setFormOpen((v) => !v);
            setLocalError('');
          }}
          className={formOpen ? btnSecondaryCls : btnPrimaryCls}
        >
          {formOpen ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
          {formOpen ? 'Close Form' : 'Apply New Leave'}
        </button>
      </div>

      {/* Summary Metrics Strip */}
      <div className="px-6 py-4 grid grid-cols-2 sm:grid-cols-5 gap-4 bg-slate-50/50 border-b border-slate-100 text-xs">
        <div>
          <div className="text-slate-500">Leaves Taken</div>
          <div className="font-mono text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
            {metrics.totalLeavesTaken}d
          </div>
        </div>
        <div>
          <div className="text-slate-500">Approved</div>
          <div className="font-mono text-lg font-semibold text-[#0C5E46] tabular-nums mt-0.5">
            {metrics.approvedLeaves}
          </div>
        </div>
        <div>
          <div className="text-slate-500">Absences</div>
          <div className="font-mono text-lg font-semibold text-red-700 tabular-nums mt-0.5">
            {metrics.absences}
          </div>
        </div>
        <div>
          <div className="text-slate-500">Pending</div>
          <div className="font-mono text-lg font-semibold text-amber-700 tabular-nums mt-0.5">
            {metrics.pendingRequests}
          </div>
        </div>
        <div>
          <div className="text-slate-500">Working Days</div>
          <div className="font-mono text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
            {metrics.totalWorkingDays}
          </div>
        </div>
      </div>

      {/* Apply New Leave Form */}
      {formOpen && (
        <form onSubmit={handleSubmit} className="p-6 space-y-4 bg-slate-50/30 border-b border-slate-100">
          {localError && (
            <div className="px-3.5 py-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              {localError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Leave Type">
              <select
                value={leaveType}
                onChange={(e) => setLeaveType(e.target.value as PortalLeaveCategory)}
                className={inputCls}
                required
              >
                <option value="casual">Casual Leave</option>
                <option value="sick">Sick Leave</option>
                <option value="annual">Annual Leave</option>
                <option value="emergency">Emergency Leave</option>
                <option value="unpaid">Unpaid Leave</option>
                <option value="other">Other</option>
              </select>
            </Field>
            <Field label="Start Date">
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  if (e.target.value > endDate) setEndDate(e.target.value);
                }}
                className={inputCls}
                required
              />
            </Field>
            <Field label="End Date">
              <input
                type="date"
                value={endDate}
                min={startDate}
                onChange={(e) => setEndDate(e.target.value)}
                className={inputCls}
                required
              />
            </Field>
          </div>
          <Field label="Reason">
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              maxLength={500}
              placeholder="Explain briefly why you need leave..."
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F7657]/20 focus:border-[#0F7657]"
              required
            />
          </Field>
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              Duration: {previewDays} day{previewDays === 1 ? '' : 's'}
            </span>
            <button
              type="submit"
              disabled={submitting || previewDays <= 0}
              className={btnPrimaryCls}
            >
              {submitting ? 'Submitting...' : 'Submit Leave Request'}
            </button>
          </div>
        </form>
      )}

      {/* Combined History Table */}
      {loading ? (
        <div className="p-6 text-xs text-slate-500">Loading leave history...</div>
      ) : portalLeaves.length === 0 && legacyLeaves.length === 0 ? (
        <div className="p-6 text-xs text-slate-500">
          No leave requests submitted yet. Click &ldquo;Apply New Leave&rdquo; above to create one.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50/60 border-b border-slate-100 text-left text-slate-500">
                <th className="py-3 px-6 font-medium">Type</th>
                <th className="py-3 px-4 font-medium">Dates</th>
                <th className="py-3 px-4 font-medium text-right">Days</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium">Reviewer Remarks</th>
                <th className="py-3 px-6 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {portalLeaves.map((r) => (
                <tr key={`pl_${r.id}`}>
                  <td className="py-3 px-6">
                    <div className="capitalize font-medium text-slate-900">{r.leaveType}</div>
                    <div className="text-[11px] text-slate-500 truncate max-w-[160px]">{r.reason}</div>
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap">
                    {r.startDate} → {r.endDate}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                    {r.totalDays}
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={`capitalize font-medium ${
                        r.status === 'approved'
                          ? 'text-[#0C5E46]'
                          : r.status === 'rejected'
                          ? 'text-red-700'
                          : r.status === 'cancelled'
                          ? 'text-slate-400'
                          : 'text-amber-700'
                      }`}
                    >
                      {r.status}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-slate-600 max-w-[200px]">
                    {r.reviewerRemarks || '—'}
                  </td>
                  <td className="py-3 px-6 text-right">
                    {r.status === 'pending' ? (
                      <button
                        type="button"
                        disabled={cancellingId === r.id}
                        onClick={() => onCancelPortalLeave(r)}
                        className="text-xs text-red-700 hover:underline disabled:opacity-50 cursor-pointer"
                      >
                        {cancellingId === r.id ? 'Cancelling...' : 'Cancel'}
                      </button>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              ))}
              {legacyLeaves.map((r) => (
                <tr key={`lg_${r.id}`}>
                  <td className="py-3 px-6">
                    <div className="font-mono font-medium text-slate-900">{r.leaveTypeCode}</div>
                    <div className="text-[11px] text-slate-500">
                      {r.isPaid ? 'Paid' : 'Unpaid'}
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap">
                    {r.isHalfDay
                      ? `${r.startDate} (${r.halfDaySlot === 'second_half' ? '2nd half' : '1st half'})`
                      : `${r.startDate} → ${r.endDate}`}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                    {r.totalDays}
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={`capitalize font-medium ${
                        r.status === 'approved'
                          ? 'text-[#0C5E46]'
                          : r.status === 'rejected'
                          ? 'text-red-700'
                          : r.status === 'cancelled'
                          ? 'text-slate-400'
                          : 'text-amber-700'
                      }`}
                    >
                      {r.status}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-slate-600 max-w-[200px]">
                    {r.rejectionReason || '—'}
                  </td>
                  <td className="py-3 px-6 text-right">
                    {r.status === 'pending' ? (
                      <button
                        type="button"
                        disabled={cancellingId === r.id}
                        onClick={() => onCancelLegacyLeave(r)}
                        className="text-xs text-red-700 hover:underline disabled:opacity-50 cursor-pointer"
                      >
                        {cancellingId === r.id ? 'Cancelling...' : 'Cancel'}
                      </button>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function TasksSection({
  tasks,
  loading,
  updatingTaskId,
  onUpdateStatus,
}: {
  tasks: EmployeeTask[];
  loading: boolean;
  updatingTaskId: string | null;
  onUpdateStatus: (taskId: string, status: TaskStatus) => Promise<void>;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | TaskStatus>('all');

  const visible = useMemo(
    () => (filter === 'all' ? tasks : tasks.filter((t) => t.status === filter)),
    [tasks, filter],
  );

  const priorityTone = (p: EmployeeTask['priority']) => {
    switch (p) {
      case 'urgent':
        return 'text-red-700 bg-red-50 border-red-200';
      case 'high':
        return 'text-amber-800 bg-amber-50 border-amber-200';
      case 'medium':
        return 'text-slate-700 bg-slate-100 border-slate-200';
      default:
        return 'text-slate-500 bg-white border-slate-200';
    }
  };

  return (
    <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <ListTodo className="w-4 h-4 text-[#0C5E46]" />
            Assigned Tasks ({tasks.filter((t) => t.status !== 'completed').length} open)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Tasks assigned by Team Lead, HR, or Management. You can update progress status only.
          </p>
        </div>

        <div className="inline-flex p-1 rounded-lg bg-slate-100 border border-slate-200/70 self-start">
          {(['all', 'todo', 'in_progress', 'completed'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setFilter(s)}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md capitalize transition-colors cursor-pointer ${
                filter === s
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              {s.replace('_', ' ')}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="p-6 text-xs text-slate-500">Loading your tasks...</div>
      ) : visible.length === 0 ? (
        <div className="p-6 text-xs text-slate-500">
          No tasks assigned in this view right now.
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {visible.map((task) => {
            const expanded = expandedId === task.id;
            const busy = updatingTaskId === task.id;
            return (
              <div key={task.id} className="px-6 py-4 space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-sm font-medium ${
                          task.status === 'completed'
                            ? 'line-through text-slate-400'
                            : 'text-slate-900'
                        }`}
                      >
                        {task.title}
                      </span>
                      <span
                        className={`text-[10px] font-medium uppercase px-1.5 py-0.5 rounded border ${priorityTone(task.priority)}`}
                      >
                        {task.priority}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="inline-flex items-center gap-1">
                        <UserCheck className="w-3 h-3 text-slate-400" />
                        Assigned by {task.assignedByName} ({task.assignedByRole})
                      </span>
                      <span className="font-mono">Due: {formatPktDateLabel(task.dueDate)}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <select
                      aria-label={`Status for ${task.title}`}
                      value={task.status}
                      disabled={busy}
                      onChange={(e) => onUpdateStatus(task.id, e.target.value as TaskStatus)}
                      className="h-8 px-2 text-xs bg-white border border-slate-200 rounded-md font-medium text-slate-800 disabled:opacity-50"
                    >
                      <option value="todo">To Do</option>
                      <option value="in_progress">In Progress</option>
                      <option value="completed">Completed</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setExpandedId(expanded ? null : task.id)}
                      className="p-1.5 text-slate-400 hover:text-slate-800 rounded-md hover:bg-slate-100 cursor-pointer"
                      aria-label="Toggle task details"
                    >
                      {expanded ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Details always accessible and expandable */}
                <div
                  className={`text-xs text-slate-600 leading-relaxed bg-slate-50/70 border border-slate-100 rounded-lg px-3.5 py-2.5 ${
                    expanded ? '' : 'line-clamp-2'
                  }`}
                >
                  {task.description}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function NotificationsSection({
  notifications,
  readIds,
  loading,
  onMarkRead,
  onMarkAllRead,
}: {
  notifications: WorkspaceNotification[];
  readIds: Set<string>;
  loading: boolean;
  onMarkRead: (notifId: string) => Promise<void>;
  onMarkAllRead: (notifIds: string[]) => Promise<void>;
}) {
  const [category, setCategory] = useState<'all' | NotificationCategory>('all');
  const [busyId, setBusyId] = useState('');

  const unreadIds = useMemo(
    () => notifications.filter((n) => !readIds.has(n.id)).map((n) => n.id),
    [notifications, readIds],
  );

  const visible = useMemo(
    () =>
      category === 'all'
        ? notifications
        : notifications.filter((n) => n.category === category),
    [notifications, category],
  );

  const categoryColor = (cat: NotificationCategory) => {
    switch (cat) {
      case 'meeting':
        return 'bg-[#EFF8F4] text-[#0C5E46] border-[#0C5E46]/25';
      case 'payroll':
      case 'finance':
        return 'bg-slate-100 text-slate-800 border-slate-200';
      case 'hr':
        return 'bg-amber-50 text-amber-800 border-amber-200';
      default:
        return 'bg-white text-slate-700 border-slate-200';
    }
  };

  return (
    <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#0C5E46]" />
            Notifications &amp; Meeting Schedules
            {unreadIds.length > 0 && (
              <span className="ml-1 inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-[#0C5E46] text-white">
                {unreadIds.length} unread
              </span>
            )}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Announcements across Admin, HR, Payroll, Finance, and scheduled meetings.
          </p>
        </div>

        {unreadIds.length > 0 && (
          <button
            type="button"
            disabled={busyId === 'all'}
            onClick={async () => {
              setBusyId('all');
              try {
                await onMarkAllRead(unreadIds);
              } finally {
                setBusyId('');
              }
            }}
            className={btnSecondaryCls}
          >
            <Check className="w-3.5 h-3.5" />
            {busyId === 'all' ? 'Marking...' : 'Mark All Read'}
          </button>
        )}
      </div>

      {/* Category Filter */}
      <div className="px-6 py-3 border-b border-slate-100 bg-slate-50/40 flex items-center gap-1.5 overflow-x-auto">
        {(['all', 'admin', 'hr', 'payroll', 'finance', 'meeting'] as const).map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategory(cat)}
            className={`px-3 py-1 rounded-md text-[11px] font-medium capitalize transition-colors whitespace-nowrap cursor-pointer ${
              category === cat
                ? 'bg-slate-900 text-white'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="p-6 text-xs text-slate-500">Loading notifications...</div>
      ) : visible.length === 0 ? (
        <div className="p-6 text-xs text-slate-500">
          No notifications or scheduled meetings in this category.
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {visible.map((item) => {
            const isRead = readIds.has(item.id);
            const isMeeting = item.category === 'meeting';
            const hasSafeLink =
              item.meetingLinkOrLocation && isSafeHttpUrl(item.meetingLinkOrLocation) &&
              item.meetingLinkOrLocation.startsWith('http');

            return (
              <div
                key={item.id}
                className={`px-6 py-4 transition-colors ${isRead ? 'bg-white' : 'bg-[#EFF8F4]/35'}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-[10px] font-medium uppercase px-1.5 py-0.5 rounded border ${categoryColor(item.category)}`}
                      >
                        {item.category}
                      </span>
                      <span className="text-sm font-semibold text-slate-900">{item.title}</span>
                      {!isRead && (
                        <span className="w-2 h-2 rounded-full bg-[#0C5E46] shrink-0" />
                      )}
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{item.message}</p>

                    {isMeeting && (
                      <div className="mt-2 rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-700">
                        {item.meetingDate && (
                          <span className="inline-flex items-center gap-1 font-mono">
                            <Calendar className="w-3.5 h-3.5 text-[#0C5E46]" />
                            {formatPktDateLabel(item.meetingDate)}
                          </span>
                        )}
                        {item.meetingTime && (
                          <span className="inline-flex items-center gap-1 font-mono">
                            <Clock className="w-3.5 h-3.5 text-[#0C5E46]" />
                            {item.meetingTime}
                          </span>
                        )}
                        {(item.senderName || item.department) && (
                          <span className="text-slate-600">
                            Organizer: {item.senderName}
                            {item.department ? ` (${item.department})` : ''}
                          </span>
                        )}
                        {item.meetingLinkOrLocation &&
                          (hasSafeLink ? (
                            <a
                              href={item.meetingLinkOrLocation}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-medium text-[#0C5E46] hover:underline"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              Join Meeting
                            </a>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-slate-700">
                              <MapPin className="w-3.5 h-3.5 text-slate-400" />
                              {item.meetingLinkOrLocation}
                            </span>
                          ))}
                      </div>
                    )}

                    <div className="text-[11px] text-slate-400">
                      From {item.senderName}
                      {item.department ? ` · ${item.department}` : ''}
                    </div>
                  </div>

                  {!isRead ? (
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={async () => {
                        setBusyId(item.id);
                        try {
                          await onMarkRead(item.id);
                        } finally {
                          setBusyId('');
                        }
                      }}
                      className="text-xs font-medium text-[#0C5E46] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {busyId === item.id ? 'Saving...' : 'Mark as Read'}
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Read
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
