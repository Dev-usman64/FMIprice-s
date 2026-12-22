import { useState } from 'react';
import { motion } from 'framer-motion';
import { Clock, LogOut, MailCheck, RefreshCw, ShieldAlert } from 'lucide-react';
import type { AppUser } from '../types/hr';
import { auth, logOut, reloadAuthUser, sendVerificationEmail } from '../lib/firebase';

export function PendingApprovalView({
  mode,
  appUser,
  emailVerified,
  onRefreshStatus,
}: {
  mode: 'pending' | 'suspended' | 'unlinked_employee';
  appUser: AppUser;
  emailVerified: boolean;
  onRefreshStatus: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [emailBusy, setEmailBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  const handleCheckStatus = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      if (auth.currentUser) {
        await reloadAuthUser(auth.currentUser);
      }
      await onRefreshStatus();
      setFeedback({
        type: 'success',
        text:
          mode === 'pending'
            ? 'Status checked. Still awaiting administrator approval.'
            : 'Status refreshed.',
      });
    } catch {
      setFeedback({ type: 'error', text: 'Unable to refresh status right now.' });
    } finally {
      setBusy(false);
    }
  };

  const handleResendVerification = async () => {
    if (!auth.currentUser) return;
    setEmailBusy(true);
    setFeedback(null);
    try {
      await sendVerificationEmail(auth.currentUser);
      setFeedback({
        type: 'success',
        text: `Verification email sent to ${appUser.email}. Check your inbox or spam folder.`,
      });
    } catch {
      setFeedback({
        type: 'error',
        text: 'Could not resend email right now. Please wait a minute and try again.',
      });
    } finally {
      setEmailBusy(false);
    }
  };

  const title =
    mode === 'suspended'
      ? 'Account Suspended'
      : mode === 'unlinked_employee'
      ? 'Employee Profile Not Linked Yet'
      : 'Pending Admin Approval';

  const subtitle =
    mode === 'suspended'
      ? 'Your account has been suspended by an administrator. You do not currently have access to workspace data.'
      : mode === 'unlinked_employee'
      ? 'Your account is active, but HR has not linked your email to an employee record for the /me check-in portal yet.'
      : 'Your registration is complete. For security, an administrator must approve your account and assign a role before you can access PayLedger HR.';

  return (
    <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl p-8 shadow-sm"
      >
        <div className="flex items-center justify-between gap-4">
          <div className="font-display text-lg font-bold tracking-tight text-slate-900">
            PayLedger HR
          </div>
          <div
            className={`w-10 h-10 rounded-full flex items-center justify-center ${
              mode === 'suspended'
                ? 'bg-red-50 text-red-600'
                : 'bg-[#EFF8F4] text-[#0C5E46]'
            }`}
          >
            {mode === 'suspended' ? (
              <ShieldAlert className="w-5 h-5" />
            ) : (
              <Clock className="w-5 h-5" />
            )}
          </div>
        </div>

        <h1 className="mt-6 text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
        <p className="mt-2 text-sm text-slate-600 leading-relaxed">{subtitle}</p>

        <div className="mt-6 rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-3">
            <span className="text-slate-500">Full Name</span>
            <span className="font-medium text-slate-900">{appUser.fullName}</span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-slate-500">Username</span>
            <span className="font-mono text-slate-800">{appUser.username}</span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-slate-500">Phone</span>
            <span className="font-mono text-slate-800">{appUser.phone}</span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-slate-500">Email</span>
            <span className="text-slate-800">{appUser.email}</span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-slate-500">Email Verification</span>
            <span
              className={`font-medium ${
                emailVerified ? 'text-[#0C5E46]' : 'text-amber-700'
              }`}
            >
              {emailVerified ? 'Verified' : 'Not verified yet'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-slate-500">Account Status</span>
            <span className="font-mono text-slate-800">{appUser.status}</span>
          </div>
        </div>

        {!emailVerified && mode !== 'suspended' && (
          <div className="mt-4 px-3.5 py-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
            Please click the verification link sent to <span className="font-medium">{appUser.email}</span> so your account is ready once approved.
          </div>
        )}

        {feedback && (
          <div
            className={`mt-4 px-3.5 py-2.5 rounded-lg border text-xs ${
              feedback.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-800'
                : 'bg-[#EFF8F4] border-[#0C5E46]/25 text-[#0A4B38]'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleCheckStatus}
            disabled={busy}
            className="inline-flex items-center justify-center gap-2 h-10 px-4 text-sm font-medium bg-[#0C5E46] text-white rounded-lg hover:bg-[#0A4B38] disabled:opacity-60 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
            {busy ? 'Checking...' : 'Check Status'}
          </button>

          {!emailVerified && mode !== 'suspended' && (
            <button
              type="button"
              onClick={handleResendVerification}
              disabled={emailBusy}
              className="inline-flex items-center justify-center gap-2 h-10 px-4 text-sm font-medium bg-white text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <MailCheck className="w-4 h-4" />
              {emailBusy ? 'Sending...' : 'Resend Email'}
            </button>
          )}

          <button
            type="button"
            onClick={() => logOut()}
            className="ml-auto inline-flex items-center justify-center gap-2 h-10 px-4 text-sm font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>
      </motion.div>
    </div>
  );
}
