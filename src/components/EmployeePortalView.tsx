import { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  FileText,
  LayoutDashboard,
  ListTodo,
  Lock,
  LogOut,
} from 'lucide-react';
import { motion } from 'framer-motion';
import type {
  AppUser,
  AttendanceBreak,
  AttendanceCorrectionRequest,
  AttendanceLog,
  BreakType,
  EmployeeSelfProfile,
  EmployeeStats,
  EmployeeTask,
  LeaveRequest,
  PayrollItem,
  PortalFlags,
  PortalLeaveCategory,
  PortalLeaveRecord,
  TaskStatus,
  WorkspaceNotification,
} from '../types/hr';
import {
  cancelMyLeaveRequest,
  cancelMyPortalLeave,
  DEFAULT_SETTINGS,
  employeePortalPunch,
  endEmployeeBreak,
  fetchMyAttendanceLogs,
  fetchMyBreaksForDate,
  fetchMyCorrectionRequests,
  fetchMyEmployeeStats,
  fetchMyLeaveRequests,
  fetchMyNotificationReads,
  fetchMyNotifications,
  fetchMyPortalLeaves,
  fetchMyPublishedPayslips,
  fetchMyTasks,
  fetchPortalFlags,
  markAllNotificationsRead,
  markNotificationRead,
  startEmployeeBreak,
  submitCorrectionRequest,
  submitPortalLeave,
  updateMyTaskStatus,
} from '../lib/hrService';
import { logOut } from '../lib/firebase';
import {
  formatMinutesAsHours,
  formatPeriodLabel,
  formatPKR,
  formatPktDateLabel,
  formatPktTime,
  getTodayPktDate,
  isoToPktHHMM,
  PKT_TIMEZONE,
} from '../lib/pkt';
import { Field, inputCls, btnPrimaryCls } from './UI';
import { PayslipModal } from './PayslipModal';
import {
  DutyTimerBoard,
  LeavesSection,
  NotificationsSection,
  ProfileIdentityHeader,
  TasksSection,
} from './portal/EmployeePortalSections';

type PortalTab =
  | 'overview'
  | 'attendance'
  | 'leaves'
  | 'tasks'
  | 'notifications'
  | 'payslips';

export function EmployeePortalView({
  selfProfile,
  appUser = null,
}: {
  selfProfile: EmployeeSelfProfile;
  appUser?: AppUser | null;
}) {
  const [tab, setTab] = useState<PortalTab>('overview');
  const [clockText, setClockText] = useState('');
  const [dateText, setDateText] = useState('');
  const [logs, setLogs] = useState<AttendanceLog[]>([]);
  const [stats, setStats] = useState<EmployeeStats | null>(null);
  const [flags, setFlags] = useState<PortalFlags>({
    employeePayslipAccessEnabled: false,
    employeeLeaveRequestEnabled: true,
    updatedBy: '',
  });
  const [portalLeaves, setPortalLeaves] = useState<PortalLeaveRecord[]>([]);
  const [legacyLeaves, setLegacyLeaves] = useState<LeaveRequest[]>([]);
  const [tasks, setTasks] = useState<EmployeeTask[]>([]);
  const [notifications, setNotifications] = useState<WorkspaceNotification[]>([]);
  const [readIds, setReadIds] = useState<Set<string>>(new Set());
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
  const [updatingTaskId, setUpdatingTaskId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
    time?: string;
  } | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const effectiveTeamId = selfProfile.teamId || appUser?.teamId || '';
  const authUid = selfProfile.uid || appUser?.uid || '';

  const loadPortalData = useCallback(async () => {
    setLoading(true);
    try {
      const todayKey = getTodayPktDate();
      const [
        attLogs,
        portalFlags,
        myBreaks,
        myCorrections,
        myStats,
        myPortalLeaves,
        myLegacyLeaves,
        myTasks,
        myNotifs,
        myReadIds,
      ] = await Promise.all([
        fetchMyAttendanceLogs(selfProfile.employeeId),
        fetchPortalFlags(),
        fetchMyBreaksForDate(selfProfile.employeeId, todayKey),
        fetchMyCorrectionRequests(selfProfile.employeeId),
        authUid ? fetchMyEmployeeStats(authUid) : Promise.resolve(null),
        authUid ? fetchMyPortalLeaves(authUid) : Promise.resolve([]),
        fetchMyLeaveRequests(selfProfile.employeeId),
        authUid ? fetchMyTasks(authUid) : Promise.resolve([]),
        authUid ? fetchMyNotifications(authUid, effectiveTeamId) : Promise.resolve([]),
        authUid ? fetchMyNotificationReads(authUid) : Promise.resolve(new Set<string>()),
      ]);
      setLogs(attLogs);
      setFlags(portalFlags);
      setTodayBreaks(myBreaks);
      setCorrectionRequests(myCorrections);
      setStats(myStats);
      setPortalLeaves(myPortalLeaves);
      setLegacyLeaves(myLegacyLeaves);
      setTasks(myTasks);
      setNotifications(myNotifs);
      setReadIds(myReadIds);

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
  }, [selfProfile.employeeId, authUid, effectiveTeamId]);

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
  const unreadCount = notifications.filter((n) => !readIds.has(n.id)).length;
  const openTaskCount = tasks.filter((t) => t.status !== 'completed').length;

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

  const handlePunch = async (action: 'in' | 'out') => {
    if (busy !== null) return;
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

  const handleSubmitPortalLeave = async (data: {
    leaveType: PortalLeaveCategory;
    startDate: string;
    endDate: string;
    reason: string;
  }) => {
    setBusy('leave');
    setFeedback(null);
    try {
      await submitPortalLeave({
        selfProfile,
        ...data,
      });
      setFeedback({ type: 'success', text: 'Leave request submitted for review.' });
      await loadPortalData();
    } finally {
      setBusy(null);
    }
  };

  const handleCancelPortalLeave = async (leave: PortalLeaveRecord) => {
    setCancellingId(leave.id);
    setFeedback(null);
    try {
      await cancelMyPortalLeave(leave);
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

  const handleCancelLegacyLeave = async (req: LeaveRequest) => {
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

  const handleUpdateTaskStatus = async (taskId: string, status: TaskStatus) => {
    setUpdatingTaskId(taskId);
    setFeedback(null);
    try {
      await updateMyTaskStatus(taskId, status);
      setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, status } : t)));
      setFeedback({ type: 'success', text: `Task status updated to "${status.replace('_', ' ')}".` });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update task status.',
      });
    } finally {
      setUpdatingTaskId(null);
    }
  };

  const handleMarkRead = async (notifId: string) => {
    try {
      await markNotificationRead(notifId);
      setReadIds((prev) => new Set(prev).add(notifId));
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to mark notification as read.',
      });
    }
  };

  const handleMarkAllRead = async (notifIds: string[]) => {
    try {
      await markAllNotificationsRead(notifIds);
      setReadIds((prev) => {
        const next = new Set(prev);
        notifIds.forEach((id) => next.add(id));
        return next;
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update read receipts.',
      });
    }
  };

  const navTabs: {
    id: PortalTab;
    label: string;
    icon: typeof Clock;
    badge?: number;
  }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'attendance', label: 'Attendance', icon: Clock },
    { id: 'leaves', label: 'Leaves', icon: CalendarCheck2 },
    { id: 'tasks', label: 'Tasks', icon: ListTodo, badge: openTaskCount || undefined },
    {
      id: 'notifications',
      label: 'Notifications',
      icon: Bell,
      badge: unreadCount || undefined,
    },
    { id: 'payslips', label: 'My Payslips', icon: FileText },
  ];

  return (
    <div className="min-h-screen bg-[#F6F7F9] flex flex-col">
      {/* Restricted Employee Portal Top Bar */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-sm border-b border-slate-200 px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4 no-print">
        <div className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
          PayLedger HR
        </div>
        <div className="text-xs font-mono text-slate-500 hidden sm:block">
          Employee Portal · /me · PKT (Asia/Karachi)
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setTab('notifications');
              setFeedback(null);
            }}
            className="relative p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 cursor-pointer"
            aria-label="Open notifications"
          >
            <Bell className="w-4 h-4" />
            {unreadCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#0C5E46] text-white text-[10px] font-mono flex items-center justify-center">
                {unreadCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => logOut()}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 no-print">
        {/* Identity Header & Tabs */}
        <motion.section
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-7"
        >
          <ProfileIdentityHeader
            selfProfile={selfProfile}
            appUser={appUser}
            imgFailed={imgFailed}
            onImgError={() => setImgFailed(true)}
            clockText={clockText}
            dateText={dateText}
          />

          <nav
            className="mt-5 pt-4 border-t border-slate-100 flex items-center gap-1 overflow-x-auto"
            aria-label="Employee portal sections"
          >
            {navTabs.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    setFeedback(null);
                  }}
                  className={`h-9 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#EFF8F4] text-[#0A4B38]'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                  {item.badge !== undefined && (
                    <span
                      className={`ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-mono leading-none ${
                        active
                          ? 'bg-[#0C5E46] text-white'
                          : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {feedback && (
            <div
              className={`mt-4 px-4 py-3 rounded-lg text-sm flex items-start gap-2.5 border ${
                feedback.type === 'success'
                  ? 'bg-[#EFF8F4] border-[#0C5E46]/30 text-[#0A4B38]'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              {feedback.type === 'success' && (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              )}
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

          {(tab === 'overview' || tab === 'attendance') && (
            <div className="mt-5 pt-5 border-t border-slate-100">
              <DutyTimerBoard
                logs={logs}
                stats={stats}
                todayLog={todayLog}
                openYesterdayLog={openYesterdayLog}
                canCheckIn={canCheckIn}
                canCheckOut={canCheckOut}
                busy={busy}
                onPunch={handlePunch}
                breakTrackingEnabled={breakTrackingEnabled}
                todayBreaks={todayBreaks}
                activeBreak={activeBreak}
                breakType={breakType}
                onBreakTypeChange={setBreakType}
                onToggleBreak={handleToggleBreak}
              />
            </div>
          )}
        </motion.section>

        {/* Overview shows Leaves, Tasks, and Notifications stacked cleanly */}
        {tab === 'overview' && (
          <div className="space-y-6">
            <LeavesSection
              logs={logs}
              portalLeaves={portalLeaves}
              legacyLeaves={legacyLeaves}
              loading={loading}
              submitting={busy === 'leave'}
              cancellingId={cancellingId}
              onSubmitPortalLeave={handleSubmitPortalLeave}
              onCancelPortalLeave={handleCancelPortalLeave}
              onCancelLegacyLeave={handleCancelLegacyLeave}
            />
            <TasksSection
              tasks={tasks}
              loading={loading}
              updatingTaskId={updatingTaskId}
              onUpdateStatus={handleUpdateTaskStatus}
            />
            <NotificationsSection
              notifications={notifications}
              readIds={readIds}
              loading={loading}
              onMarkRead={handleMarkRead}
              onMarkAllRead={handleMarkAllRead}
            />
          </div>
        )}

        {/* Attendance History & Request Fix */}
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

        {tab === 'leaves' && (
          <LeavesSection
            logs={logs}
            portalLeaves={portalLeaves}
            legacyLeaves={legacyLeaves}
            loading={loading}
            submitting={busy === 'leave'}
            cancellingId={cancellingId}
            onSubmitPortalLeave={handleSubmitPortalLeave}
            onCancelPortalLeave={handleCancelPortalLeave}
            onCancelLegacyLeave={handleCancelLegacyLeave}
          />
        )}

        {tab === 'tasks' && (
          <TasksSection
            tasks={tasks}
            loading={loading}
            updatingTaskId={updatingTaskId}
            onUpdateStatus={handleUpdateTaskStatus}
          />
        )}

        {tab === 'notifications' && (
          <NotificationsSection
            notifications={notifications}
            readIds={readIds}
            loading={loading}
            onMarkRead={handleMarkRead}
            onMarkAllRead={handleMarkAllRead}
          />
        )}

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
        settings={DEFAULT_SETTINGS}
        onClose={() => setSelectedPayslip(null)}
      />
    </div>
  );
}
