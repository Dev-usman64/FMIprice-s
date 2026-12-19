-- PayLedger HR — Companion PostgreSQL / Supabase Migration (Part 2: 7 Additional Modules)
-- Timezone: Asia/Karachi (PKT)
-- Backward-compatible incremental upgrade. Preserves existing tables, columns, and branding.

-- ---------------------------------------------------------------------------
-- 1. Multi-Admin Role Separation (Owner / HR / Accountant / Employee)
-- ---------------------------------------------------------------------------
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_role_check
  CHECK (role IN ('super_admin', 'admin', 'hr', 'accountant', 'employee'));

-- Helper functions for strict role-scoped RLS
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT role FROM public.profiles WHERE id = auth.uid()),
    'employee'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT public.current_user_role() IN ('super_admin', 'admin');
$$;

CREATE OR REPLACE FUNCTION public.is_hr_or_owner()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT public.current_user_role() IN ('super_admin', 'admin', 'hr');
$$;

CREATE OR REPLACE FUNCTION public.is_accountant_or_owner()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT public.current_user_role() IN ('super_admin', 'admin', 'accountant');
$$;

-- ---------------------------------------------------------------------------
-- 2. Mid-Month Joining, Resignation & Full & Final (FnF) Settlement
-- ---------------------------------------------------------------------------
ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS joining_date date,
  ADD COLUMN IF NOT EXISTS exit_date date,
  ADD COLUMN IF NOT EXISTS exit_reason text DEFAULT '',
  ADD COLUMN IF NOT EXISTS employment_status text NOT NULL DEFAULT 'active'
    CHECK (employment_status IN ('active', 'notice_period', 'resigned', 'terminated'));

UPDATE public.employees
SET joining_date = COALESCE(joining_date, join_date)
WHERE joining_date IS NULL;

CREATE TABLE IF NOT EXISTS public.fnf_settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  exit_date date NOT NULL,
  prorated_salary numeric(12,2) NOT NULL DEFAULT 0 CHECK (prorated_salary >= 0),
  leave_encashment numeric(12,2) NOT NULL DEFAULT 0 CHECK (leave_encashment >= 0),
  overtime_due numeric(12,2) NOT NULL DEFAULT 0 CHECK (overtime_due >= 0),
  pending_loan_deduction numeric(12,2) NOT NULL DEFAULT 0 CHECK (pending_loan_deduction >= 0),
  manual_adjustments numeric(12,2) NOT NULL DEFAULT 0,
  net_settlement numeric(12,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'paid')),
  settled_at timestamptz,
  approved_by uuid REFERENCES auth.users(id),
  notes text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL REFERENCES auth.users(id)
);

CREATE INDEX IF NOT EXISTS idx_fnf_employee ON public.fnf_settlements(employee_id, status);

-- ---------------------------------------------------------------------------
-- 3. Break Time Tracking (Lunch / Tea / Prayer Breaks)
-- ---------------------------------------------------------------------------
ALTER TABLE public.attendance_policy_settings
  ADD COLUMN IF NOT EXISTS break_policy_mode text NOT NULL DEFAULT 'none'
    CHECK (break_policy_mode IN ('none', 'fixed_deduction', 'punch_tracked')),
  ADD COLUMN IF NOT EXISTS default_break_minutes integer NOT NULL DEFAULT 30
    CHECK (default_break_minutes >= 0 AND default_break_minutes <= 240),
  ADD COLUMN IF NOT EXISTS fixed_break_threshold_minutes integer NOT NULL DEFAULT 300
    CHECK (fixed_break_threshold_minutes >= 0 AND fixed_break_threshold_minutes <= 960);

CREATE TABLE IF NOT EXISTS public.attendance_breaks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attendance_log_id uuid NOT NULL REFERENCES public.attendance_logs(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  work_date date NOT NULL,
  break_start_at timestamptz NOT NULL,
  break_end_at timestamptz,
  break_type text NOT NULL CHECK (break_type IN ('lunch', 'tea', 'prayer', 'other')),
  is_paid boolean NOT NULL DEFAULT false,
  duration_minutes integer NOT NULL DEFAULT 0 CHECK (duration_minutes >= 0 AND duration_minutes <= 720),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_breaks_log ON public.attendance_breaks(attendance_log_id);
CREATE INDEX IF NOT EXISTS idx_breaks_emp_date ON public.attendance_breaks(employee_id, work_date);

-- ---------------------------------------------------------------------------
-- 4. Employee Attendance Correction Requests (Dispute Resolution)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.attendance_correction_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  attendance_log_id uuid REFERENCES public.attendance_logs(id) ON DELETE SET NULL,
  request_date date NOT NULL,
  requested_check_in text NOT NULL,
  requested_check_out text NOT NULL,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 3 AND 400),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by uuid REFERENCES auth.users(id),
  reviewed_at timestamptz,
  review_note text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL REFERENCES auth.users(id)
);

CREATE INDEX IF NOT EXISTS idx_corrections_emp ON public.attendance_correction_requests(employee_id, status);

-- ---------------------------------------------------------------------------
-- 5. Payroll Lock & Reversal Protection (Paid Months Safeguard)
-- ---------------------------------------------------------------------------
ALTER TABLE public.payroll_runs DROP CONSTRAINT IF EXISTS payroll_runs_status_check;
ALTER TABLE public.payroll_runs
  ADD CONSTRAINT payroll_runs_status_check
  CHECK (status IN ('draft', 'approved', 'finalized', 'paid', 'paid_locked'));

ALTER TABLE public.payroll_runs
  ADD COLUMN IF NOT EXISTS locked_at timestamptz,
  ADD COLUMN IF NOT EXISTS locked_by uuid REFERENCES auth.users(id);

ALTER TABLE public.payroll_adjustments
  ADD COLUMN IF NOT EXISTS is_arrear boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS source_period text CHECK (source_period IS NULL OR source_period ~ '^\d{4}-\d{2}$');

-- Trigger helper to prevent mutating locked period records
CREATE OR REPLACE FUNCTION public.is_period_locked(target_period text)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.payroll_runs
    WHERE period = target_period
      AND status IN ('paid_locked', 'paid')
  );
$$;

CREATE OR REPLACE FUNCTION public.prevent_locked_attendance_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_period text;
BEGIN
  v_period := to_char(COALESCE(OLD.work_date, NEW.work_date), 'YYYY-MM');
  IF public.is_period_locked(v_period) THEN
    RAISE EXCEPTION 'Period % is paid_locked. Record post-lock changes as an Arrear/Adjustment in the next open payroll run.', v_period;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS trg_lock_attendance_logs ON public.attendance_logs;
CREATE TRIGGER trg_lock_attendance_logs
  BEFORE UPDATE OR DELETE ON public.attendance_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_locked_attendance_mutation();

CREATE OR REPLACE FUNCTION public.prevent_locked_payroll_item_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.payroll_runs
    WHERE id = OLD.run_id AND status = 'paid_locked'
  ) THEN
    -- Allow payout status / paid_amount updates for split payouts, block salary math mutation
    IF TG_OP = 'DELETE' OR NEW.net_payable <> OLD.net_payable OR NEW.prorated_base <> OLD.prorated_base THEN
      RAISE EXCEPTION 'Payroll run % is paid_locked. Direct changes to locked payslip figures are forbidden.', OLD.run_id;
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS trg_lock_payroll_items ON public.payroll_items;
CREATE TRIGGER trg_lock_payroll_items
  BEFORE UPDATE OR DELETE ON public.payroll_items
  FOR EACH ROW EXECUTE FUNCTION public.prevent_locked_payroll_item_mutation();

CREATE OR REPLACE FUNCTION public.prevent_locked_loan_repayment_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' OR TG_OP = 'UPDATE' THEN
    IF OLD.payroll_run_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.payroll_runs
      WHERE id = OLD.payroll_run_id AND status = 'paid_locked'
    ) THEN
      RAISE EXCEPTION 'Loan repayment is linked to a paid_locked payroll run and cannot be altered.';
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS trg_lock_loan_repayments ON public.loan_repayments;
CREATE TRIGGER trg_lock_loan_repayments
  BEFORE UPDATE OR DELETE ON public.loan_repayments
  FOR EACH ROW EXECUTE FUNCTION public.prevent_locked_loan_repayment_mutation();

-- ---------------------------------------------------------------------------
-- 6. Partial Payments & Split Salary Payouts
-- ---------------------------------------------------------------------------
ALTER TABLE public.payroll_items
  ADD COLUMN IF NOT EXISTS paid_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  ADD COLUMN IF NOT EXISTS due_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (due_amount >= 0),
  ADD COLUMN IF NOT EXISTS statutory_deductions_total numeric(12,2) NOT NULL DEFAULT 0 CHECK (statutory_deductions_total >= 0),
  ADD COLUMN IF NOT EXISTS statutory_breakdown jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.payroll_items DROP CONSTRAINT IF EXISTS payroll_items_payout_status_check;
ALTER TABLE public.payroll_items
  ADD CONSTRAINT payroll_items_payout_status_check
  CHECK (payout_status IN ('draft', 'approved', 'unpaid', 'partial', 'paid'));

CREATE TABLE IF NOT EXISTS public.payroll_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payroll_item_id uuid NOT NULL REFERENCES public.payroll_items(id) ON DELETE RESTRICT,
  run_id uuid NOT NULL REFERENCES public.payroll_runs(id) ON DELETE RESTRICT,
  period text NOT NULL CHECK (period ~ '^\d{4}-\d{2}$'),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  payment_method text NOT NULL CHECK (payment_method IN ('cash', 'bank_transfer', 'jazzcash', 'easypaisa', 'cheque', 'other')),
  reference_no text DEFAULT '',
  paid_at timestamptz NOT NULL DEFAULT now(),
  recorded_by uuid NOT NULL REFERENCES auth.users(id),
  notes text DEFAULT '',
  ledger_entry_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payouts_item ON public.payroll_payouts(payroll_item_id);
CREATE INDEX IF NOT EXISTS idx_payouts_emp ON public.payroll_payouts(employee_id, period);

-- Atomic Payout -> Cash Ledger RPC
CREATE OR REPLACE FUNCTION public.record_split_payout(
  p_payroll_item_id uuid,
  p_amount numeric,
  p_payment_method text,
  p_reference_no text DEFAULT '',
  p_notes text DEFAULT '',
  p_allow_overpay_as_loan boolean DEFAULT false
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item record;
  v_paid_total numeric;
  v_due numeric;
  v_applied numeric;
  v_excess numeric;
  v_ledger_id uuid;
  v_payout_id uuid;
  v_new_status text;
BEGIN
  IF NOT public.is_accountant_or_owner() THEN
    RAISE EXCEPTION '403 Forbidden: Only Owner or Accountant can record salary payouts.';
  END IF;

  SELECT * INTO v_item FROM public.payroll_items WHERE id = p_payroll_item_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payroll item not found.';
  END IF;

  SELECT COALESCE(SUM(amount), 0) INTO v_paid_total
  FROM public.payroll_payouts WHERE payroll_item_id = p_payroll_item_id;

  v_due := GREATEST(0, v_item.net_payable - v_paid_total);

  IF p_amount <= 0 THEN
    RAISE EXCEPTION 'Payout amount must be greater than zero.';
  END IF;

  IF p_amount > v_due AND NOT p_allow_overpay_as_loan THEN
    RAISE EXCEPTION 'Overpayment blocked: amount % exceeds due balance %.', p_amount, v_due;
  END IF;

  v_applied := LEAST(p_amount, v_due);
  v_excess := GREATEST(0, p_amount - v_due);

  INSERT INTO public.cash_ledger (date, direction, category, amount, employee_id, payment_method, reference, notes, payroll_run_id, payroll_item_id, created_by)
  VALUES ((now() AT TIME ZONE 'Asia/Karachi')::date, 'out', 'salary', v_applied, v_item.employee_id, p_payment_method, p_reference_no, COALESCE(NULLIF(p_notes, ''), 'Split salary payout'), v_item.run_id, v_item.id, auth.uid())
  RETURNING id INTO v_ledger_id;

  INSERT INTO public.payroll_payouts (payroll_item_id, run_id, period, employee_id, amount, payment_method, reference_no, recorded_by, notes, ledger_entry_id)
  VALUES (v_item.id, v_item.run_id, v_item.period, v_item.employee_id, v_applied, p_payment_method, p_reference_no, auth.uid(), p_notes, v_ledger_id)
  RETURNING id INTO v_payout_id;

  v_paid_total := v_paid_total + v_applied;
  v_new_status := CASE
    WHEN v_paid_total <= 0 THEN 'unpaid'
    WHEN v_paid_total < v_item.net_payable THEN 'partial'
    ELSE 'paid'
  END;

  UPDATE public.payroll_items
  SET paid_amount = v_paid_total,
      due_amount = GREATEST(0, net_payable - v_paid_total),
      payout_status = v_new_status,
      paid_at = now(),
      updated_at = now()
  WHERE id = v_item.id;

  IF v_excess > 0 AND p_allow_overpay_as_loan THEN
    INSERT INTO public.loans (employee_id, principal_amount, monthly_installment, disbursed_at, status, notes, created_by)
    VALUES (v_item.employee_id, v_excess, v_excess, (now() AT TIME ZONE 'Asia/Karachi')::date, 'active', 'Overpayment advance routed from payroll item ' || v_item.id, auth.uid());
  END IF;

  RETURN v_payout_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- 7. Optional Statutory Deductions (Tax / EOBI / Provident Fund — OFF by default)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.statutory_deduction_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL CHECK (code IN ('tax', 'eobi', 'provident_fund', 'custom')),
  label text NOT NULL,
  is_enabled boolean NOT NULL DEFAULT false,
  calc_mode text NOT NULL CHECK (calc_mode IN ('fixed', 'percent_of_basic')),
  value numeric(12,4) NOT NULL DEFAULT 0 CHECK (value >= 0),
  min_salary_threshold numeric(12,2) NOT NULL DEFAULT 0 CHECK (min_salary_threshold >= 0),
  effective_from date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Karachi')::date,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id)
);

-- ---------------------------------------------------------------------------
-- 8. Row-Level Security (RLS) for All Part 2 Tables
-- ---------------------------------------------------------------------------
ALTER TABLE public.fnf_settlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_breaks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_correction_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.statutory_deduction_rules ENABLE ROW LEVEL SECURITY;

-- FnF Settlements: Owner & Accountant manage, HR can view
DROP POLICY IF EXISTS fnf_read ON public.fnf_settlements;
CREATE POLICY fnf_read ON public.fnf_settlements FOR SELECT
  USING (public.is_super_admin() OR public.is_accountant_or_owner() OR public.is_hr_or_owner());

DROP POLICY IF EXISTS fnf_write ON public.fnf_settlements;
CREATE POLICY fnf_write ON public.fnf_settlements FOR ALL
  USING (public.is_accountant_or_owner())
  WITH CHECK (public.is_accountant_or_owner());

-- Attendance Breaks: HR/Owner full, Accountant read, Employee own
DROP POLICY IF EXISTS breaks_select ON public.attendance_breaks;
CREATE POLICY breaks_select ON public.attendance_breaks FOR SELECT
  USING (
    public.is_hr_or_owner()
    OR public.is_accountant_or_owner()
    OR employee_id IN (SELECT employee_id FROM public.employee_self_profiles WHERE auth_uid = auth.uid())
  );

DROP POLICY IF EXISTS breaks_write ON public.attendance_breaks;
CREATE POLICY breaks_write ON public.attendance_breaks FOR ALL
  USING (
    public.is_hr_or_owner()
    OR employee_id IN (SELECT employee_id FROM public.employee_self_profiles WHERE auth_uid = auth.uid())
  )
  WITH CHECK (
    public.is_hr_or_owner()
    OR employee_id IN (SELECT employee_id FROM public.employee_self_profiles WHERE auth_uid = auth.uid())
  );

-- Correction Requests: HR/Owner review, Employee create/read own
DROP POLICY IF EXISTS corrections_select ON public.attendance_correction_requests;
CREATE POLICY corrections_select ON public.attendance_correction_requests FOR SELECT
  USING (
    public.is_hr_or_owner()
    OR public.is_accountant_or_owner()
    OR employee_id IN (SELECT employee_id FROM public.employee_self_profiles WHERE auth_uid = auth.uid())
  );

DROP POLICY IF EXISTS corrections_insert ON public.attendance_correction_requests;
CREATE POLICY corrections_insert ON public.attendance_correction_requests FOR INSERT
  WITH CHECK (
    public.is_hr_or_owner()
    OR (
      employee_id IN (SELECT employee_id FROM public.employee_self_profiles WHERE auth_uid = auth.uid())
      AND status = 'pending'
    )
  );

DROP POLICY IF EXISTS corrections_update ON public.attendance_correction_requests;
CREATE POLICY corrections_update ON public.attendance_correction_requests FOR UPDATE
  USING (public.is_hr_or_owner())
  WITH CHECK (public.is_hr_or_owner());

-- Payroll Payouts: Accountant & Owner only
DROP POLICY IF EXISTS payouts_select ON public.payroll_payouts;
CREATE POLICY payouts_select ON public.payroll_payouts FOR SELECT
  USING (public.is_accountant_or_owner());

DROP POLICY IF EXISTS payouts_insert ON public.payroll_payouts;
CREATE POLICY payouts_insert ON public.payroll_payouts FOR INSERT
  WITH CHECK (public.is_accountant_or_owner());

-- Statutory Rules: Owner writes, Staff reads
DROP POLICY IF EXISTS statutory_select ON public.statutory_deduction_rules;
CREATE POLICY statutory_select ON public.statutory_deduction_rules FOR SELECT
  USING (public.is_hr_or_owner() OR public.is_accountant_or_owner());

DROP POLICY IF EXISTS statutory_write ON public.statutory_deduction_rules;
CREATE POLICY statutory_write ON public.statutory_deduction_rules FOR ALL
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());
