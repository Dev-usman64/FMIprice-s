import { useCallback, useEffect, useState } from 'react';
import {
  CalendarCheck2,
  CheckCircle2,
  Clock,
  FileText,
  Lock,
  LogIn,
  LogOut,
  Plus,
  X,
} from 'lucide-react';
import { motion } from 'framer-motion';
import type {
  AttendanceBreak,
  AttendanceCorrectionRequest,
  AttendanceLog,
  BreakType,
  EmployeeSelfProfile,
  HalfDaySlot,
  LeaveBalance,
  LeaveRequest,
  LeaveType,
  PayrollItem,
  PortalFlags,
} from '../types/hr';
import {
  cancelMyLeaveRequest,
  DEFAULT_SETTINGS,
  employeePortalPunch,
  endEmployeeBreak,
  fetchActiveLeaveTypesForPortal,
  fetchMyAttendanceLogs,
  fetchMyBreaksForDate,
  fetchMyCorrectionRequests,
  fetchMyLeaveBalances,
  fetchMyLeaveRequests,
  fetchMyPublishedPayslips,
  fetchPortalFlags,
  startEmployeeBreak,
  submitCorrectionRequest,
  submitLeaveRequest,
} from '../lib/hrService';
import { logOut } from '../lib/firebase';
import {
  calculateLeaveDayCount,
  formatMinutesAsHours,
  formatPeriodLabel,
  formatPKR,
  formatPktDateLabel,
  formatPktTime,
  getTodayPktDate,
  isoToPktHHMM,
  PKT_TIMEZONE,
} from '../lib/pkt';
import { leaveRequestSchema } from '../lib/schemas';
import { btnPrimaryCls, btnSecondaryCls, Field, inputCls } from './UI';
import { PayslipModal } from './PayslipModal';

type PortalTab = 'attendance' | 'leaves' | 'payslips';

export function EmployeePortalView({
  selfProfile,
}: {
  selfProfile: EmployeeSelfProfile;
}) {
  const [tab, setTab] = useState<PortalTab>('attendance');
  const [clockText, setClockText] = useState('');
  const [dateText, setDateText] = useState('');
  const [logs, setLogs] = useState<AttendanceLog[]>([]);
  const [flags, setFlags] = useState<PortalFlags>({
    employeePayslipAccessEnabled: false,
    employeeLeaveRequestEnabled: true,
    updatedBy: '',
  });
  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>([]);
  const [leaveBalances, setLeaveBalances] = useState<LeaveBalance[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [payslips, setPayslips] = useState<PayrollItem[]>([]);
  const [selectedPayslip, setSelectedPayslip] = useState<PayrollItem | null>(null);
  const [todayBreaks, setTodayBreaks] = useState<AttendanceBreak[]>([]);
  const [breakType, setBreakType] = useState<BreakType>('lunch');
  const [correctionRequests, setCorrectionRequests] = useState<AttendanceCorrectionRequest[]>([]);
  const [fixTarget, setFixTarget] = useState<AttendanceLog | null>(null);
  const [fixForm, setFixForm] = useState({
    requestedCheckIn: '09:00',
    requestedCheckOut: '19:00',
    reason: '',
  });

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'in' | 'out' | 'leave' | 'break' | 'fix' | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
    time?: string;
  } | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  // Leave request form state
  const [leaveFormOpen, setLeaveFormOpen] = useState(false);
  const [leaveTypeId, setLeaveTypeId] = useState('');
  const [startDate, setStartDate] = useState(getTodayPktDate());
  const [endDate, setEndDate] = useState(getTodayPktDate());
  const [isHalfDay, setIsHalfDay] = useState(false);
  const [halfDaySlot, setHalfDaySlot] = useState<HalfDaySlot>('first_half');
  const [reason, setReason] = useState('');

  const loadPortalData = useCallback(async () => {
    setLoading(true);
    try {
      const todayKey = getTodayPktDate();
      const [attLogs, portalFlags, myBreaks, myCorrections] = await Promise.all([
        fetchMyAttendanceLogs(selfProfile.employeeId),
        fetchPortalFlags(),
        fetchMyBreaksForDate(selfProfile.employeeId, todayKey),
        fetchMyCorrectionRequests(selfProfile.employeeId),
      ]);
      setLogs(attLogs);
      setFlags(portalFlags);
      setTodayBreaks(myBreaks);
      setCorrectionRequests(myCorrections);

      if (portalFlags.employeeLeaveRequestEnabled) {
        const [types, balances, requests] = await Promise.all([
          fetchActiveLeaveTypesForPortal(),
          fetchMyLeaveBalances(selfProfile.employeeId),
          fetchMyLeaveRequests(selfProfile.employeeId),
        ]);
        setLeaveTypes(types);
        setLeaveBalances(balances);
        setLeaveRequests(requests);
        setLeaveTypeId((prev) => prev || types[0]?.id || '');
      } else {
        setLeaveTypes([]);
        setLeaveBalances([]);
        setLeaveRequests([]);
      }

      if (portalFlags.employeePayslipAccessEnabled) {
        const slips = await fetchMyPublishedPayslips(selfProfile.employeeId);
        setPayslips(slips);
      } else {
        setPayslips([]);
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load your portal data.',
      });
    } finally {
      setLoading(false);
    }
  }, [selfProfile.employeeId]);

  useEffect(() => {
    loadPortalData();
  }, [loadPortalData]);

  useEffect(() => {
    const tick = () => {
      const now = new Date();
      setClockText(
        new Intl.DateTimeFormat('en-PK', {
          timeZone: PKT_TIMEZONE,
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: true,
        }).format(now),
      );
      setDateText(
        new Intl.DateTimeFormat('en-PK', {
          timeZone: PKT_TIMEZONE,
          weekday: 'long',
          day: '2-digit',
          month: 'long',
          year: 'numeric',
        }).format(now),
      );
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, []);

  const today = getTodayPktDate();
  const todayLog = logs.find((l) => l.workDate === today) || null;
  const openYesterdayLog =
    logs.find((l) => l.workDate !== today && l.checkInIso && !l.checkOutIso) || null;
  const canCheckIn = !todayLog?.checkInIso && !openYesterdayLog;
  const canCheckOut = Boolean(
    (todayLog?.checkInIso && !todayLog?.checkOutIso) || openYesterdayLog,
  );
  const activeBreak = todayBreaks.find((b) => !b.breakEndAt) || null;
  const breakTrackingEnabled = flags.breakPolicyMode === 'punch_tracked';

  const handleToggleBreak = async () => {
    if (!todayLog?.id) return;
    setBusy('break');
    setFeedback(null);
    try {
      if (activeBreak) {
        const done = await endEmployeeBreak(activeBreak);
        setFeedback({
          type: 'success',
          text: `Break ended (${done.durationMinutes} min recorded).`,
        });
      } else {
        await startEmployeeBreak({
          selfProfile,
          attendanceLogId: todayLog.id,
          breakType,
          isPaid: false,
        });
        setFeedback({ type: 'success', text: `${breakType} break started.` });
      }
      await loadPortalData();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update break.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleSubmitFix = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fixTarget) return;
    if (fixForm.reason.trim().length < 3) {
      setFeedback({ type: 'error', text: 'Please provide a short reason for your correction.' });
      return;
    }
    setBusy('fix');
    setFeedback(null);
    try {
      await submitCorrectionRequest({
        selfProfile,
        attendanceLogId: fixTarget.id,
        requestDate: fixTarget.workDate,
        requestedCheckIn: fixForm.requestedCheckIn,
        requestedCheckOut: fixForm.requestedCheckOut,
        reason: fixForm.reason.trim(),
      });
      setFixTarget(null);
      setFixForm({ requestedCheckIn: '09:00', requestedCheckOut: '19:00', reason: '' });
      setFeedback({ type: 'success', text: 'Correction request submitted for HR review.' });
      await loadPortalData();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to submit correction request.',
      });
    } finally {
      setBusy(null);
    }
  };

  const initials = selfProfile.fullName
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  const handlePunch = async (action: 'in' | 'out') => {
    setBusy(action);
    setFeedback(null);
    try {
      const res = await employeePortalPunch({ selfProfile, action });
      if (!res.ok) {
        setFeedback({ type: 'error', text: res.message });
      } else {
        setFeedback({
          type: 'success',
          text: res.message,
          time: res.timestampIso ? formatPktTime(res.timestampIso) : undefined,
        });
        await loadPortalData();
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to record attendance right now.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleSubmitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const selectedType = leaveTypes.find((t) => t.id === leaveTypeId);
    if (!selectedType) {
      setFeedback({ type: 'error', text: 'Select a valid leave type.' });
      return;
    }
    const parsed = leaveRequestSchema.safeParse({
      employeeId: selfProfile.employeeId,
      leaveTypeId: selectedType.id,
      startDate,
      endDate: isHalfDay ? startDate : endDate,
      isHalfDay,
      halfDaySlot: isHalfDay ? halfDaySlot : undefined,
      reason: reason.trim(),
    });
    if (!parsed.success) {
      setFeedback({
        type: 'error',
        text: parsed.error.issues[0]?.message || 'Please check your leave request fields.',
      });
      return;
    }
    setBusy('leave');
    try {
      await submitLeaveRequest({
        employeeId: selfProfile.employeeId,
        employeeCode: selfProfile.code,
        employeeName: selfProfile.fullName,
        leaveType: selectedType,
        startDate: parsed.data.startDate,
        endDate: parsed.data.endDate,
        isHalfDay: parsed.data.isHalfDay,
        halfDaySlot: parsed.data.halfDaySlot,
        reason: parsed.data.reason,
        isAdminAction: false,
      });
      setReason('');
      setLeaveFormOpen(false);
      setFeedback({ type: 'success', text: 'Leave request submitted for HR review.' });
      await loadPortalData();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to submit leave request.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleCancelLeave = async (req: LeaveRequest) => {
    setCancellingId(req.id);
    setFeedback(null);
    try {
      await cancelMyLeaveRequest(req);
      setFeedback({ type: 'success', text: 'Cancelled pending leave request.' });
      await loadPortalData();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to cancel leave request.',
      });
    } finally {
      setCancellingId(null);
    }
  };

  const previewLeaveDays = calculateLeaveDayCount(
    startDate,
    isHalfDay ? startDate : endDate,
    isHalfDay,
  );

  const portalSettings = DEFAULT_SETTINGS;

  const currentYear = Number(today.slice(0, 4)) || new Date().getFullYear();
  const currentYearBalances = leaveBalances.filter((b) => b.year === currentYear);

  return (
    <div className="min-h-screen bg-[#F6F7F9] flex flex-col">
      {/* Restricted Employee Portal Top Bar */}
      <header className="bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between gap-4 no-print">
        <div className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
          PayLedger HR
        </div>
        <div className="text-xs font-mono text-slate-500 hidden sm:block">
          Employee Portal · /me · PKT (Asia/Karachi)
        </div>
        <button
          type="button"
          onClick={() => logOut()}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign Out
        </button>
      </header>

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-6 no-print">
        {/* Identity Header */}
        <motion.section
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
            <div className="flex items-center gap-4 min-w-0">
              {selfProfile.photoUrl && !imgFailed ? (
                <img
                  src={selfProfile.photoUrl}
                  alt={selfProfile.fullName}
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="w-16 h-16 rounded-full object-cover border border-slate-200 shrink-0"
                />
              ) : (
                <div className="w-16 h-16 rounded-full bg-[#EFF8F4] border border-[#0C5E46]/20 flex items-center justify-center text-lg font-semibold text-[#0C5E46] shrink-0">
                  {initials || 'EM'}
                </div>
              )}
              <div className="min-w-0">
                <h1 className="text-xl font-semibold text-slate-900 truncate">
                  {selfProfile.fullName}
                </h1>
                <p className="text-xs text-slate-500 font-mono mt-0.5 truncate">
                  {selfProfile.code} · {selfProfile.role}
                </p>
                <p className="text-xs text-slate-600 mt-1">
                  {selfProfile.currentShiftLabel} Shift · {selfProfile.standardStartTime} ({selfProfile.dailyShiftHours}h) ·{' '}
                  <span className="capitalize text-[#0C5E46] font-medium">
                    {selfProfile.status}
                  </span>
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

          {/* Portal Navigation Tabs */}
          <div className="mt-6 pt-4 border-t border-slate-100 flex items-center gap-1 overflow-x-auto">
            <button
              type="button"
              onClick={() => {
                setTab('attendance');
                setFeedback(null);
              }}
              className={`h-9 px-3.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                tab === 'attendance'
                  ? 'bg-[#EFF8F4] text-[#0A4B38]'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              Attendance
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('leaves');
                setFeedback(null);
              }}
              className={`h-9 px-3.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                tab === 'leaves'
                  ? 'bg-[#EFF8F4] text-[#0A4B38]'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <CalendarCheck2 className="w-3.5 h-3.5" />
              Leave Requests
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('payslips');
                setFeedback(null);
              }}
              className={`h-9 px-3.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                tab === 'payslips'
                  ? 'bg-[#EFF8F4] text-[#0A4B38]'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              My Payslips
            </button>
          </div>

          {feedback && (
            <div
              className={`mt-5 px-4 py-3 rounded-lg text-sm flex items-start gap-2.5 border ${
                feedback.type === 'success'
                  ? 'bg-[#EFF8F4] border-[#0C5E46]/30 text-[#0A4B38]'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              {feedback.type === 'success' && <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />}
              <div>
                <div className="font-medium">{feedback.text}</div>
                {feedback.time && (
                  <div className="text-xs font-mono opacity-80 mt-0.5">
                    Recorded at {feedback.time} PKT
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'attendance' && (
            <>
              <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={!canCheckIn || busy !== null}
                  onClick={() => handlePunch('in')}
                  className="h-14 rounded-xl bg-[#0C5E46] hover:bg-[#0A4B38] disabled:opacity-45 disabled:cursor-not-allowed text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  {busy === 'in' ? 'Recording...' : 'Check In'}
                </button>
                <button
                  type="button"
                  disabled={!canCheckOut || busy !== null}
                  onClick={() => handlePunch('out')}
                  className="h-14 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  {busy === 'out' ? 'Recording...' : 'Check Out'}
                </button>
              </div>

              {breakTrackingEnabled && todayLog?.checkInIso && !todayLog?.checkOutIso && (
                <div className="mt-4 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <select
                      value={breakType}
                      disabled={Boolean(activeBreak) || busy !== null}
                      onChange={(e) => setBreakType(e.target.value as BreakType)}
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
                      onClick={handleToggleBreak}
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
                    Today breaks:{' '}
                    {todayBreaks.reduce((s, b) => s + (b.durationMinutes || 0), 0)}m
                  </div>
                </div>
              )}

              {/* Today's snapshot */}
              <div className="mt-6 pt-5 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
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
            </>
          )}
        </motion.section>

        {/* Attendance History */}
        {tab === 'attendance' && (
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100">
              <h2 className="text-sm font-semibold text-slate-900">Your Recent Attendance</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Read-only personal log. Extra hours beyond the grace buffer await HR approval.
              </p>
            </div>
            {loading ? (
              <div className="p-6 text-xs text-slate-500">Loading your logs...</div>
            ) : logs.length === 0 ? (
              <div className="p-6 text-xs text-slate-500">No attendance recorded yet.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/60 text-left text-slate-500">
                      <th className="py-3 px-6 font-medium">Date</th>
                      <th className="py-3 px-4 font-medium">In / Out (PKT)</th>
                      <th className="py-3 px-4 font-medium text-right">Worked</th>
                      <th className="py-3 px-4 font-medium">Overtime</th>
                      <th className="py-3 px-4 font-medium">Status</th>
                      <th className="py-3 px-6 font-medium text-right">Fix</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {logs.map((l) => (
                      <tr key={l.id}>
                        <td className="py-3 px-6 font-mono text-slate-700 whitespace-nowrap">
                          {formatPktDateLabel(l.workDate)}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {formatPktTime(l.checkInIso)} / {formatPktTime(l.checkOutIso)}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-900">
                          {formatMinutesAsHours(l.workedMinutes)}
                        </td>
                        <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                          {l.overtimeStatus === 'approved'
                            ? `${formatMinutesAsHours(l.approvedOvertimeMinutes)} (Approved)`
                            : l.overtimeStatus === 'pending'
                            ? `${formatMinutesAsHours(l.overtimeMinutes)} (Pending HR)`
                            : l.overtimeStatus === 'rejected'
                            ? 'Not approved'
                            : '—'}
                        </td>
                        <td className="py-3 px-4 capitalize text-slate-700">
                          {l.punchStatus === 'missing_checkout'
                            ? 'Missing Out'
                            : l.status.replace('_', ' ')}
                        </td>
                        <td className="py-3 px-6 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setFixTarget(l);
                              setFixForm({
                                requestedCheckIn: l.checkInIso ? isoToPktHHMM(l.checkInIso) : '09:00',
                                requestedCheckOut: l.checkOutIso ? isoToPktHHMM(l.checkOutIso) : '19:00',
                                reason: '',
                              });
                            }}
                            className="text-xs font-medium text-[#0C5E46] hover:underline cursor-pointer"
                          >
                            Request Fix
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {fixTarget && (
              <form
                onSubmit={handleSubmitFix}
                className="p-6 border-t border-slate-200 bg-slate-50/50 space-y-4"
              >
                <div className="flex items-center justify-between">
                  <div className="text-xs font-semibold text-slate-900">
                    Request Attendance Correction · {fixTarget.workDate}
                  </div>
                  <button
                    type="button"
                    onClick={() => setFixTarget(null)}
                    className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Field label="Requested Check-In (PKT)">
                    <input
                      type="time"
                      value={fixForm.requestedCheckIn}
                      onChange={(e) =>
                        setFixForm({ ...fixForm, requestedCheckIn: e.target.value })
                      }
                      className={`${inputCls} font-mono`}
                      required
                    />
                  </Field>
                  <Field label="Requested Check-Out (PKT)">
                    <input
                      type="time"
                      value={fixForm.requestedCheckOut}
                      onChange={(e) =>
                        setFixForm({ ...fixForm, requestedCheckOut: e.target.value })
                      }
                      className={`${inputCls} font-mono`}
                      required
                    />
                  </Field>
                </div>
                <Field label="Reason">
                  <input
                    value={fixForm.reason}
                    onChange={(e) => setFixForm({ ...fixForm, reason: e.target.value })}
                    placeholder="e.g., Forgot to check out after shift ended"
                    className={inputCls}
                    required
                  />
                </Field>
                <div className="flex justify-end">
                  <button type="submit" disabled={busy === 'fix'} className={btnPrimaryCls}>
                    {busy === 'fix' ? 'Submitting...' : 'Submit Correction Request'}
                  </button>
                </div>
              </form>
            )}

            {correctionRequests.length > 0 && (
              <div className="border-t border-slate-200 px-6 py-4 space-y-2">
                <h3 className="text-xs font-semibold text-slate-900">
                  My Correction Requests ({correctionRequests.length})
                </h3>
                <div className="divide-y divide-slate-100 text-xs">
                  {correctionRequests.map((req) => (
                    <div key={req.id} className="py-2 flex items-start justify-between gap-3">
                      <div>
                        <div className="font-mono text-slate-800">
                          {req.requestDate} · {req.requestedCheckIn || '—'} /{' '}
                          {req.requestedCheckOut || '—'}
                        </div>
                        <div className="text-slate-500">{req.reason}</div>
                        {req.reviewNote && (
                          <div className="text-slate-600 mt-0.5">HR Note: {req.reviewNote}</div>
                        )}
                      </div>
                      <span
                        className={`capitalize font-medium shrink-0 ${
                          req.status === 'approved'
                            ? 'text-[#0C5E46]'
                            : req.status === 'rejected'
                            ? 'text-red-700'
                            : 'text-amber-700'
                        }`}
                      >
                        {req.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {/* Leave Requests Tab */}
        {tab === 'leaves' && (
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Leave Requests &amp; Balances</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Personal {currentYear} leave balances and HR-reviewed requests.
                </p>
              </div>
              {flags.employeeLeaveRequestEnabled && leaveTypes.length > 0 && (
                <button
                  type="button"
                  onClick={() => setLeaveFormOpen((prev) => !prev)}
                  className={leaveFormOpen ? btnSecondaryCls : btnPrimaryCls}
                >
                  {leaveFormOpen ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                  {leaveFormOpen ? 'Close Form' : 'Request Leave'}
                </button>
              )}
            </div>

            {!flags.employeeLeaveRequestEnabled ? (
              <div className="p-8 text-center">
                <Lock className="w-6 h-6 text-slate-400 mx-auto mb-2" />
                <p className="text-sm font-medium text-slate-800">
                  Leave requests are currently disabled by HR.
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Please contact Admin/HR to request time off or update your leave policy access.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {/* Balances strip */}
                {currentYearBalances.length > 0 && (
                  <div className="px-6 py-4 grid grid-cols-2 sm:grid-cols-4 gap-4 bg-slate-50/40">
                    {currentYearBalances.map((b) => {
                      const remaining = Math.max(0, b.allocated - b.used);
                      return (
                        <div key={b.id}>
                          <div className="text-[11px] font-mono text-slate-500">
                            {b.leaveTypeCode}
                          </div>
                          <div className="text-sm font-semibold text-slate-900 font-mono tabular-nums mt-0.5">
                            {remaining}d left
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {b.used} / {b.allocated} used
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Request Form */}
                {leaveFormOpen && (
                  <form onSubmit={handleSubmitLeave} className="p-6 space-y-4 bg-slate-50/30">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <Field label="Leave Type">
                        <select
                          value={leaveTypeId}
                          onChange={(e) => setLeaveTypeId(e.target.value)}
                          className={inputCls}
                          required
                        >
                          {leaveTypes.map((lt) => (
                            <option key={lt.id} value={lt.id}>
                              {lt.name} ({lt.isPaid ? 'Paid' : 'Unpaid'})
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Duration">
                        <label className="h-10 flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={isHalfDay}
                            onChange={(e) => setIsHalfDay(e.target.checked)}
                            className="rounded border-slate-300 text-[#0C5E46]"
                          />
                          Half-day leave (0.5 day)
                        </label>
                      </Field>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <Field label={isHalfDay ? 'Date' : 'Start Date'}>
                        <input
                          type="date"
                          value={startDate}
                          onChange={(e) => {
                            setStartDate(e.target.value);
                            if (isHalfDay || e.target.value > endDate) {
                              setEndDate(e.target.value);
                            }
                          }}
                          className={inputCls}
                          required
                        />
                      </Field>
                      {isHalfDay ? (
                        <Field label="Half-Day Slot">
                          <select
                            value={halfDaySlot}
                            onChange={(e) => setHalfDaySlot(e.target.value as HalfDaySlot)}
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
                            value={endDate}
                            min={startDate}
                            onChange={(e) => setEndDate(e.target.value)}
                            className={inputCls}
                            required
                          />
                        </Field>
                      )}
                    </div>
                    <Field label="Reason">
                      <input
                        type="text"
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder="Short reason for your leave request"
                        maxLength={400}
                        className={inputCls}
                        required
                      />
                    </Field>
                    <div className="flex items-center justify-between gap-3 pt-2">
                      <span className="text-xs text-slate-500 font-mono tabular-nums">
                        Requested: {previewLeaveDays} day{previewLeaveDays === 1 ? '' : 's'}
                      </span>
                      <button
                        type="submit"
                        disabled={busy === 'leave' || previewLeaveDays <= 0}
                        className={btnPrimaryCls}
                      >
                        {busy === 'leave' ? 'Submitting...' : 'Submit Request'}
                      </button>
                    </div>
                  </form>
                )}

                {/* Requests History */}
                {loading ? (
                  <div className="p-6 text-xs text-slate-500">Loading leave requests...</div>
                ) : leaveTypes.length === 0 ? (
                  <div className="p-6 text-xs text-slate-500">
                    HR has not configured leave types yet.
                  </div>
                ) : leaveRequests.length === 0 ? (
                  <div className="p-6 text-xs text-slate-500">
                    You have not submitted any leave requests yet.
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
                          <th className="py-3 px-6 font-medium text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {leaveRequests.map((r) => (
                          <tr key={r.id}>
                            <td className="py-3 px-6">
                              <div className="font-mono font-medium text-slate-900">
                                {r.leaveTypeCode}
                              </div>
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
                              {r.unpaidOverflowDays > 0 && (
                                <div className="text-[11px] text-amber-700">
                                  {r.unpaidOverflowDays}d unpaid overflow
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-6 text-right">
                              {r.status === 'pending' ? (
                                <button
                                  type="button"
                                  disabled={cancellingId === r.id}
                                  onClick={() => handleCancelLeave(r)}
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
              </div>
            )}
          </section>
        )}

        {/* My Payslips Tab */}
        {tab === 'payslips' && (
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100">
              <h2 className="text-sm font-semibold text-slate-900">Published Payslips</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Read-only salary slips published specifically for your account.
              </p>
            </div>
            {!flags.employeePayslipAccessEnabled ? (
              <div className="p-8 text-center">
                <Lock className="w-6 h-6 text-slate-400 mx-auto mb-2" />
                <p className="text-sm font-medium text-slate-800">
                  Payslip self-service is currently disabled by Admin/HR.
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Contact HR if you need a printed or PDF copy of your salary slip.
                </p>
              </div>
            ) : loading ? (
              <div className="p-6 text-xs text-slate-500">Loading your payslips...</div>
            ) : payslips.length === 0 ? (
              <div className="p-6 text-xs text-slate-500">
                No published payslips are available yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/60 text-left text-slate-500">
                      <th className="py-3 px-6 font-medium">Period</th>
                      <th className="py-3 px-4 font-medium text-right">Net Payable</th>
                      <th className="py-3 px-4 font-medium">Status</th>
                      <th className="py-3 px-6 font-medium text-right">Slip</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {payslips.map((slip) => (
                      <tr key={slip.id}>
                        <td className="py-3 px-6 font-medium text-slate-900 whitespace-nowrap">
                          {formatPeriodLabel(slip.period)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                          {formatPKR(slip.netPayable)}
                        </td>
                        <td className="py-3 px-4 capitalize text-slate-600">{slip.payoutStatus}</td>
                        <td className="py-3 px-6 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedPayslip(slip)}
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0C5E46] hover:underline cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            View / Print
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </main>

      <PayslipModal
        item={selectedPayslip}
        settings={portalSettings}
        onClose={() => setSelectedPayslip(null)}
      />
    </div>
  );
}
