-- PayLedger HR — Normalized PostgreSQL Schema for Supabase (Free Tier Ready)
-- Timezone convention: store TIMESTAMPTZ in UTC, display/group work_date in Asia/Karachi (PKT, UTC+5)

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Operator Profiles (Admin / HR only)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'hr')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Employees Master (Individual Supabase Auth link replaces shared Kiosk PIN)
CREATE TABLE IF NOT EXISTS public.employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  code TEXT NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9-]+$'),
  full_name TEXT NOT NULL,
  role TEXT NOT NULL,
  department TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  email TEXT DEFAULT '',
  photo_url TEXT DEFAULT '',
  bank_name TEXT DEFAULT '',
  bank_account_title TEXT DEFAULT '',
  bank_account_number TEXT DEFAULT '',
  base_monthly_salary NUMERIC(12, 2) NOT NULL CHECK (base_monthly_salary >= 0),
  daily_shift_hours NUMERIC(4, 2) NOT NULL DEFAULT 10.0 CHECK (daily_shift_hours > 0 AND daily_shift_hours <= 24),
  monthly_shift_hours NUMERIC(6, 2) NOT NULL DEFAULT 300.0 CHECK (monthly_shift_hours > 0 AND monthly_shift_hours <= 744),
  standard_start_time TEXT NOT NULL DEFAULT '09:00',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'left')),
  join_date DATE NOT NULL DEFAULT CURRENT_DATE,
  left_date DATE,
  current_shift_label TEXT NOT NULL DEFAULT 'Morning',
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Restricted view for /me employee portal (no salary/bank/other employees exposed)
CREATE OR REPLACE VIEW public.employee_self_view AS
SELECT id, auth_user_id, code, full_name, role, photo_url, current_shift_label, standard_start_time, daily_shift_hours, status
FROM public.employees
WHERE auth_user_id = auth.uid() AND status = 'active';

-- 3. Dynamic Shift Assignments (Reference segments, e.g., Jan 1-6 Morning, Jan 7-10 Night)
CREATE TABLE IF NOT EXISTS public.shift_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  shift_label TEXT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE,
  expected_start TEXT NOT NULL,
  expected_end TEXT NOT NULL,
  shift_hours NUMERIC(4, 2) NOT NULL CHECK (shift_hours > 0 AND shift_hours <= 24),
  notes TEXT DEFAULT '',
  created_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Attendance Logs (Computed from actual Check-In / Check-Out timestamps; mandatory HR OT approval)
CREATE TABLE IF NOT EXISTS public.attendance_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  work_date DATE NOT NULL,
  check_in_at TIMESTAMPTZ,
  check_out_at TIMESTAMPTZ,
  worked_minutes INTEGER NOT NULL DEFAULT 0 CHECK (worked_minutes >= 0 AND worked_minutes <= 1440),
  expected_shift_minutes INTEGER NOT NULL DEFAULT 600,
  overtime_minutes INTEGER NOT NULL DEFAULT 0 CHECK (overtime_minutes >= 0),
  approved_overtime_minutes INTEGER NOT NULL DEFAULT 0 CHECK (approved_overtime_minutes >= 0),
  overtime_status TEXT NOT NULL DEFAULT 'none' CHECK (overtime_status IN ('none', 'pending', 'approved', 'rejected')),
  overtime_approved_by UUID REFERENCES public.profiles(id),
  overtime_approved_at TIMESTAMPTZ,
  late_minutes INTEGER NOT NULL DEFAULT 0 CHECK (late_minutes >= 0),
  status TEXT NOT NULL CHECK (status IN ('present', 'late', 'absent', 'holiday', 'off_day', 'half_day', 'in_progress')),
  shift_label TEXT NOT NULL DEFAULT 'Morning',
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('portal', 'manual', 'csv')),
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (employee_id, work_date)
);

-- 5. Holidays & Off-Days Log
CREATE TABLE IF NOT EXISTS public.holidays (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  holiday_date DATE NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('paid_holiday', 'company_off', 'unpaid_off', 'custom_trigger')),
  is_paid BOOLEAN NOT NULL DEFAULT TRUE,
  scope TEXT NOT NULL DEFAULT 'all' CHECK (scope IN ('all', 'specific')),
  employee_ids UUID[] NOT NULL DEFAULT '{}',
  notes TEXT DEFAULT '',
  created_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Manual Payroll Adjustments (Allowances, Bonuses, Loans/Advances, Deductions, Repayments)
CREATE TABLE IF NOT EXISTS public.payroll_adjustments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  period TEXT NOT NULL CHECK (period ~ '^[0-9]{4}-[0-9]{2}$'),
  category TEXT NOT NULL CHECK (category IN ('allowance', 'bonus', 'loan_advance', 'deduction', 'loan_repayment')),
  sub_type TEXT NOT NULL,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  reason TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'applied', 'cancelled')),
  applied_run_id UUID,
  created_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Payroll Runs
CREATE TABLE IF NOT EXISTS public.payroll_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  period TEXT NOT NULL UNIQUE CHECK (period ~ '^[0-9]{4}-[0-9]{2}$'),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'finalized', 'paid')),
  overtime_formula TEXT NOT NULL DEFAULT 'calendar_day_div_shift_hours' CHECK (overtime_formula IN ('calendar_day_div_shift_hours', 'monthly_rate_div_hours', 'daily_rate_div_hours')),
  overtime_grace_minutes INTEGER NOT NULL DEFAULT 20 CHECK (overtime_grace_minutes >= 0 AND overtime_grace_minutes <= 180),
  overtime_multiplier NUMERIC(4, 2) NOT NULL DEFAULT 1.0 CHECK (overtime_multiplier > 0),
  total_employees INTEGER NOT NULL DEFAULT 0,
  total_gross NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_overtime_pay NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_allowances NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_deductions NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_net_payable NUMERIC(14, 2) NOT NULL DEFAULT 0,
  notes TEXT DEFAULT '',
  finalized_at TIMESTAMPTZ,
  finalized_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Payroll Items (Computed Payslips)
CREATE TABLE IF NOT EXISTS public.payroll_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id UUID NOT NULL REFERENCES public.payroll_runs(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.employees(id),
  base_salary NUMERIC(12, 2) NOT NULL,
  prorated_base NUMERIC(12, 2) NOT NULL,
  hourly_rate NUMERIC(12, 4) NOT NULL,
  calendar_days_in_month INTEGER NOT NULL DEFAULT 30 CHECK (calendar_days_in_month BETWEEN 28 AND 31),
  worked_hours NUMERIC(8, 2) NOT NULL DEFAULT 0,
  overtime_hours NUMERIC(8, 2) NOT NULL DEFAULT 0, -- Approved OT hours only
  pending_overtime_hours NUMERIC(8, 2) NOT NULL DEFAULT 0, -- Excluded pending OT for audit visibility
  overtime_pay NUMERIC(12, 2) NOT NULL DEFAULT 0,
  allowances_total NUMERIC(12, 2) NOT NULL DEFAULT 0,
  bonuses_total NUMERIC(12, 2) NOT NULL DEFAULT 0,
  deductions_total NUMERIC(12, 2) NOT NULL DEFAULT 0,
  unpaid_off_days NUMERIC(4, 1) NOT NULL DEFAULT 0,
  unpaid_deduction NUMERIC(12, 2) NOT NULL DEFAULT 0,
  paid_holiday_days INTEGER NOT NULL DEFAULT 0,
  late_count INTEGER NOT NULL DEFAULT 0,
  late_minutes_total INTEGER NOT NULL DEFAULT 0,
  late_notes TEXT DEFAULT '',
  holiday_notes TEXT DEFAULT '',
  shift_notes TEXT DEFAULT '',
  net_payable NUMERIC(12, 2) NOT NULL,
  payout_status TEXT NOT NULL DEFAULT 'draft' CHECK (payout_status IN ('draft', 'approved', 'paid')),
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (run_id, employee_id)
);

-- 9. Accounts / Cash-Flow Ledger
CREATE TABLE IF NOT EXISTS public.cash_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  txn_date DATE NOT NULL DEFAULT CURRENT_DATE,
  direction TEXT NOT NULL CHECK (direction IN ('out', 'in')),
  category TEXT NOT NULL CHECK (category IN ('salary', 'loan_advance', 'allowance', 'bonus', 'loan_repayment', 'other')),
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  employee_id UUID REFERENCES public.employees(id),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('bank_transfer', 'cash', 'jazzcash', 'easypaisa', 'cheque')),
  reference TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  payroll_run_id UUID REFERENCES public.payroll_runs(id),
  payroll_item_id UUID REFERENCES public.payroll_items(id),
  created_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Immutable Audit Logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  summary TEXT NOT NULL,
  actor_id UUID REFERENCES public.profiles(id),
  actor_email TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Helper: Check Admin/HR role
CREATE OR REPLACE FUNCTION public.is_admin_or_hr()
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role IN ('admin', 'hr')
  );
$$;

-- Enable RLS on all tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shift_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.holidays ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Strict RLS Policies: Admin/HR full access + strict employee self-isolation for /me
CREATE POLICY profiles_admin_hr ON public.profiles FOR ALL USING (public.is_admin_or_hr()) WITH CHECK (public.is_admin_or_hr());
CREATE POLICY employees_admin_hr ON public.employees FOR ALL USING (public.is_admin_or_hr()) WITH CHECK (public.is_admin_or_hr());
CREATE POLICY shifts_admin_hr ON public.shift_assignments FOR ALL USING (public.is_admin_or_hr()) WITH CHECK (public.is_admin_or_hr());
CREATE POLICY attendance_admin_hr ON public.attendance_logs FOR ALL USING (public.is_admin_or_hr()) WITH CHECK (public.is_admin_or_hr());

-- Employee (/me) row-level isolation: ONLY own attendance logs; cannot approve OT or read salaries
CREATE POLICY attendance_self_read ON public.attendance_logs FOR SELECT USING (
  employee_id IN (SELECT id FROM public.employees WHERE auth_user_id = auth.uid() AND status = 'active')
);
CREATE POLICY attendance_self_checkin ON public.attendance_logs FOR INSERT WITH CHECK (
  employee_id IN (SELECT id FROM public.employees WHERE auth_user_id = auth.uid() AND status = 'active')
  AND source = 'portal'
  AND overtime_status = 'none'
  AND approved_overtime_minutes = 0
);
CREATE POLICY attendance_self_checkout ON public.attendance_logs FOR UPDATE USING (
  employee_id IN (SELECT id FROM public.employees WHERE auth_user_id = auth.uid() AND status = 'active')
  AND check_out_at IS NULL
) WITH CHECK (
  employee_id IN (SELECT id FROM public.employees WHERE auth_user_id = auth.uid() AND status = 'active')
  AND approved_overtime_minutes = 0
  AND overtime_status IN ('none', 'pending')
);

CREATE POLICY holidays_admin_hr ON public.holidays FOR ALL USING (public.is_admin_or_hr()) WITH CHECK (public.is_admin_or_hr());
CREATE POLICY adjustments_admin_hr ON public.payroll_adjustments FOR ALL USING (public.is_admin_or_hr()) WITH CHECK (public.is_admin_or_hr());
CREATE POLICY runs_admin_hr ON public.payroll_runs FOR ALL USING (public.is_admin_or_hr()) WITH CHECK (public.is_admin_or_hr());
CREATE POLICY items_admin_hr ON public.payroll_items FOR ALL USING (public.is_admin_or_hr()) WITH CHECK (public.is_admin_or_hr());
CREATE POLICY ledger_admin_hr ON public.cash_ledger FOR ALL USING (public.is_admin_or_hr()) WITH CHECK (public.is_admin_or_hr());
CREATE POLICY audit_read ON public.audit_logs FOR SELECT USING (public.is_admin_or_hr());
CREATE POLICY audit_insert ON public.audit_logs FOR INSERT WITH CHECK (public.is_admin_or_hr());
-- No UPDATE or DELETE policy on audit_logs (immutable)

-- Atomic RPC: Finalize Payroll Run & mark adjustments applied
CREATE OR REPLACE FUNCTION public.finalize_payroll_run(p_run_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  IF NOT public.is_admin_or_hr() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  UPDATE public.payroll_runs
  SET status = 'finalized', finalized_at = NOW(), finalized_by = auth.uid(), updated_at = NOW()
  WHERE id = p_run_id AND status = 'draft';

  UPDATE public.payroll_items
  SET payout_status = 'approved'
  WHERE run_id = p_run_id AND payout_status = 'draft';

  UPDATE public.payroll_adjustments
  SET status = 'applied', applied_run_id = p_run_id, updated_at = NOW()
  WHERE period = (SELECT period FROM public.payroll_runs WHERE id = p_run_id)
    AND status = 'pending';
END;
$$;
