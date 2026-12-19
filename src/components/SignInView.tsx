import { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Clock, ShieldCheck, FileSpreadsheet } from 'lucide-react';
import { signInWithGoogle } from '../lib/firebase';

export function SignInView({
  error,
  onSignedIn,
}: {
  error?: string;
  onSignedIn: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState('');
  const [imgFailed, setImgFailed] = useState(false);

  const handleSignIn = async () => {
    setBusy(true);
    setLocalError('');
    try {
      await signInWithGoogle();
      onSignedIn();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in right now.';
      if (!msg.includes('popup-closed-by-user')) {
        setLocalError(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center p-4 lg:p-10">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 bg-white border border-slate-200 rounded-2xl overflow-hidden items-stretch shadow-sm"
      >
        {/* Left: Calm editorial workspace sign-in */}
        <div className="lg:col-span-7 p-8 sm:p-12 flex flex-col justify-between">
          <div>
            <div className="text-lg font-bold tracking-tight text-slate-900 font-display">
              PayLedger HR
            </div>

            <div className="mt-12 max-w-md">
              <p className="text-xs font-medium text-[#0C5E46] tracking-wide mb-3">
                Operations, Attendance & Payroll · PKT (Asia/Karachi)
              </p>
              <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900 leading-[1.15]">
                Accurate shift hours and clean monthly payroll.
              </h1>
              <p className="text-sm sm:text-base text-slate-600 leading-relaxed mt-4">
                Sign in with your Google account. Admin &amp; HR accounts open the full payroll
                dashboard; assigned employee emails open their restricted personal check-in portal
                (<span className="font-mono text-xs text-slate-800">/me</span>).
              </p>

              {(error || localError) && (
                <div className="mt-6 px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
                  {localError || error}
                </div>
              )}

              <button
                type="button"
                onClick={handleSignIn}
                disabled={busy}
                className="mt-8 w-full sm:w-auto inline-flex items-center justify-center gap-3 h-12 px-6 bg-[#0C5E46] text-white text-sm font-medium rounded-lg hover:bg-[#0A4B38] disabled:opacity-60 transition-colors cursor-pointer"
              >
                <span>{busy ? 'Signing in...' : 'Continue with Google'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="mt-12 pt-6 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-5 text-xs text-slate-600">
            <div className="flex items-start gap-2.5">
              <Clock className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
              <span>Calendar-day hourly rate with HR-approved overtime</span>
            </div>
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
              <span>Individual /me employee portal &amp; immutable audit logs</span>
            </div>
            <div className="flex items-start gap-2.5">
              <FileSpreadsheet className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
              <span>Validated CSV imports &amp; print-ready PKR payslips</span>
            </div>
          </div>
        </div>

        {/* Right: Architectural daylight office panel */}
        <div className="lg:col-span-5 relative min-h-[260px] lg:min-h-[540px] bg-slate-900">
          {!imgFailed ? (
            <img
              src="/src/assets/images/office_signin_panel_1797711920349.jpg"
              alt="Minimal modern office interior"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="absolute inset-0 w-full h-full object-cover"
            />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-[#0A4B38] via-slate-800 to-slate-900" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/20 to-transparent" />
          <div className="relative z-10 h-full flex flex-col justify-end p-8 text-white">
            <p className="text-sm font-medium leading-relaxed text-white/95">
              Built for 10–20 person offices with flexible morning, afternoon, and night
              rotations.
            </p>
            <p className="text-xs text-white/70 mt-2">
              Admin &amp; HR console · Isolated Employee Portal (/me)
            </p>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
