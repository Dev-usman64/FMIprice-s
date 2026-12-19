-- PayLedger HR — Incremental Migration 002
-- Features: Late/Early Policy Engine, Paid/Unpaid Leaves & Half-Day Policy,
--           Loans & Advances with Idempotent Repayments, Missing Check-Out Queue,
--           Employee Salary History Snapshots, Private Documents Vault (RLS + Storage),
--           Payslip Visibility Toggle, and Dashboard Alert Center View.
-- Timezone: Asia/Karachi (PKT, UTC+05:00)

-- ============================================================
-- 1. Attendance & Payroll Policy Settings
-- ============================================================
CREATE TABLE IF NOT EXISTS public.attendance_policy_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  late_grace_minutes INTEGER NOT NULL DEFAULT 15 CHECK (late_grace_minutes BETWEEN 0 AND 180),
  early_leave_grace_minutes INTEGER NOT NULL DEFAULT 15 CHECK (early_leave_grace_minutes BETWEEN 0 AND 180),
  overtime_grace_minutes INTEGER NOT NULL DEFAULT 20 CHECK (overtime_grace_minutes BETWEEN 0 AND 180),
  late_threshold_count INTEGER NOT NULL DEFAULT 3 CHECK (late_threshold_count BETWEEN 1 AND 31),
  penalty_mode TEXT NOT NULL DEFAULT 'flag_only'
    CHECK (penalty_mode IN ('flag_only', 'half_day', 'fixed_amount', 'daily_fraction')),
  penalty_value NUMERIC(12, 4) NOT NULL DEFAULT 0 CHECK (penalty_value >= 0),
  missing_checkout_timeout_hours INTEGER NOT NULL DEFAULT 16 CHECK (missing_checkout_timeout_hours BETWEEN 8 AND 48),
  updated_by UUID REFERENCES public.profiles(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.attendance_policy_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.payroll_policy_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  half_day_deduction_mode TEXT NOT NULL DEFAULT 'half_of_daily'
    CHECK (half_day_deduction_mode IN ('half_of_daily', 'fixed_amount', 'percent')),
  half_day_deduction_value NUMERIC(12, 4) NOT NULL DEFAULT 0 CHECK (half_day_deduction_value >= 0),
  employee_payslip_access_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  employee_leave_request_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by UUID REFERENCES public.profiles(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.payroll_policy_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- Extend attendance_logs for late/early policy & missing check-out resolution
ALTER TABLE public.attendance_logs
  ADD COLUMN IF NOT EXISTS early_leave_minutes INTEGER NOT NULL DEFAULT 0 CHECK (early_leave_minutes >= 0),
  ADD COLUMN IF NOT EXISTS attendance_flag TEXT NOT NULL DEFAULT ''
    CHECK (attendance_flag IN ('', 'late', 'early_leave', 'late_and_early', 'missing_checkout', 'resolved_manual', 'policy_waived')),
  ADD COLUMN IF NOT EXISTS policy_override_reason TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS punch_status TEXT NOT NULL DEFAULT 'complete'
    CHECK (punch_status IN ('open', 'complete', 'missing_checkout', 'resolved_manual')),
  ADD COLUMN IF NOT EXISTS resolved_by UUID REFERENCES public.profiles(id),
  ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS resolution_note TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS missing_checkout_waived BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_attendance_punch_status ON public.attendance_logs (punch_status, work_date);
CREATE INDEX IF NOT EXISTS idx_attendance_emp_date ON public.attendance_logs (employee_id, work_date DESC);

-- Reconcile stale open check-ins as missing_checkout past configured timeout
CREATE OR REPLACE FUNCTION public.reconcile_missing_checkouts()
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_hours INTEGER;
  v_count INTEGER;
BEGIN
  IF NOT public.is_admin_or_hr() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  SELECT missing_checkout_timeout_hours INTO v_hours FROM public.attendance_policy_settings WHERE id = 1;
  v_hours := COALESCE(v_hours, 16);

  UPDATE public.attendance_logs
  SET punch_status = 'missing_checkout',
      attendance_flag = 'missing_checkout',
      updated_at = NOW()
  WHERE check_in_at IS NOT NULL
    AND check_out_at IS NULL
    AND punch_status = 'open'
    AND check_in_at < NOW() - make_interval(hours => v_hours);

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- ============================================================
-- 2. Paid vs. Unpaid Leaves & Balances
-- ============================================================
CREATE TABLE IF NOT EXISTS public.leave_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9_]+$'),
  name TEXT NOT NULL,
  is_paid BOOLEAN NOT NULL DEFAULT TRUE,
  annual_quota NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (annual_quota >= 0),
  accrual_mode TEXT NOT NULL DEFAULT 'annual_upfront'
    CHECK (accrual_mode IN ('annual_upfront', 'monthly', 'none')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.leave_types (code, name, is_paid, annual_quota, accrual_mode)
VALUES
  ('ANNUAL', 'Annual Leave', TRUE, 14, 'annual_upfront'),
  ('SICK', 'Sick Leave', TRUE, 8, 'annual_upfront'),
  ('CASUAL', 'Casual Leave', TRUE, 6, 'annual_upfront'),
  ('UNPAID', 'Unpaid Leave', FALSE, 0, 'none')
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.leave_balances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  year INTEGER NOT NULL CHECK (year BETWEEN 2020 AND 2100),
  leave_type_id UUID NOT NULL REFERENCES public.leave_types(id) ON DELETE RESTRICT,
  allocated NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (allocated >= 0),
  used NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (used >= 0),
  pending NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (pending >= 0),
  updated_by UUID REFERENCES public.profiles(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (employee_id, year, leave_type_id)
);

CREATE TABLE IF NOT EXISTS public.leave_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  leave_type_id UUID NOT NULL REFERENCES public.leave_types(id) ON DELETE RESTRICT,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  total_days NUMERIC(5, 2) NOT NULL CHECK (total_days > 0),
  is_half_day BOOLEAN NOT NULL DEFAULT FALSE,
  half_day_slot TEXT CHECK (half_day_slot IN ('first_half', 'second_half') OR half_day_slot IS NULL),
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  unpaid_overflow_days NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (unpaid_overflow_days >= 0),
  approved_by UUID REFERENCES public.profiles(id),
  approved_at TIMESTAMPTZ,
  rejection_reason TEXT DEFAULT '',
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_date >= start_date),
  CHECK (NOT is_half_day OR (start_date = end_date AND total_days = 0.5))
);

CREATE INDEX IF NOT EXISTS idx_leave_requests_emp_status ON public.leave_requests (employee_id, status, start_date);

-- ============================================================
-- 3. Loans & Advances + Idempotent Repayments
-- ============================================================
CREATE TABLE IF NOT EXISTS public.loans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  principal_amount NUMERIC(12, 2) NOT NULL CHECK (principal_amount > 0),
  monthly_installment NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (monthly_installment >= 0),
  disbursed_at DATE NOT NULL DEFAULT CURRENT_DATE,
  status TEXT NOT NULL DEFAULT 'pending_approval'
    CHECK (status IN ('draft', 'pending_approval', 'active', 'paused', 'settled')),
  approved_by UUID REFERENCES public.profiles(id),
  approved_at TIMESTAMPTZ,
  notes TEXT DEFAULT '',
  created_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.loan_repayments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  loan_id UUID NOT NULL REFERENCES public.loans(id) ON DELETE RESTRICT,
  payroll_run_id UUID REFERENCES public.payroll_runs(id) ON DELETE SET NULL,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  source TEXT NOT NULL CHECK (source IN ('payroll_deduction', 'manual_payment', 'adjustment')),
  idempotency_key TEXT NOT NULL UNIQUE,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notes TEXT DEFAULT '',
  created_by UUID REFERENCES public.profiles(id)
);

-- Guard against double deduction of the same loan in a single payroll run
CREATE UNIQUE INDEX IF NOT EXISTS uniq_loan_repayment_run
  ON public.loan_repayments (payroll_run_id, loan_id)
  WHERE payroll_run_id IS NOT NULL;

-- Live computed remaining loan balance view
CREATE OR REPLACE VIEW public.loan_balances_view AS
SELECT
  l.id AS loan_id,
  l.employee_id,
  l.principal_amount,
  l.monthly_installment,
  l.status,
  l.disbursed_at,
  COALESCE(SUM(r.amount), 0) AS total_repaid,
  GREATEST(l.principal_amount - COALESCE(SUM(r.amount), 0), 0) AS remaining_balance
FROM public.loans l
LEFT JOIN public.loan_repayments r ON r.loan_id = l.id
GROUP BY l.id;

-- ============================================================
-- 4. Immutable Employee Salary History & Payroll Snapshots
-- ============================================================
CREATE TABLE IF NOT EXISTS public.employee_salary_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  monthly_salary NUMERIC(12, 2) NOT NULL CHECK (monthly_salary >= 0),
  standard_shift_hours NUMERIC(4, 2) NOT NULL CHECK (standard_shift_hours > 0 AND standard_shift_hours <= 24),
  effective_from DATE NOT NULL,
  effective_to DATE,
  changed_by UUID REFERENCES public.profiles(id),
  reason TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_salary_history_emp ON public.employee_salary_history (employee_id, effective_from DESC);

-- Snapshot trigger when employee salary or shift hours change
CREATE OR REPLACE FUNCTION public.log_salary_history_change()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.base_monthly_salary <> OLD.base_monthly_salary OR NEW.daily_shift_hours <> OLD.daily_shift_hours THEN
    UPDATE public.employee_salary_history
      SET effective_to = CURRENT_DATE - 1
      WHERE employee_id = NEW.id AND effective_to IS NULL;

    INSERT INTO public.employee_salary_history (
      employee_id, monthly_salary, standard_shift_hours, effective_from, changed_by, reason
    ) VALUES (
      NEW.id, NEW.base_monthly_salary, NEW.daily_shift_hours, CURRENT_DATE, auth.uid(),
      CASE WHEN TG_OP = 'INSERT' THEN 'Initial salary record' ELSE 'Profile salary/shift update' END
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_employee_salary_history ON public.employees;
CREATE TRIGGER trg_employee_salary_history
  AFTER INSERT OR UPDATE OF base_monthly_salary, daily_shift_hours ON public.employees
  FOR EACH ROW EXECUTE FUNCTION public.log_salary_history_change();

-- Extend payroll_runs & payroll_items for visibility toggles & snapshots
ALTER TABLE public.payroll_runs
  ADD COLUMN IF NOT EXISTS published_to_employees BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS missing_checkout_waived_by UUID REFERENCES public.profiles(id),
  ADD COLUMN IF NOT EXISTS missing_checkout_waived_reason TEXT DEFAULT '';

ALTER TABLE public.payroll_items
  ADD COLUMN IF NOT EXISTS standard_shift_hours NUMERIC(4, 2) NOT NULL DEFAULT 10.0,
  ADD COLUMN IF NOT EXISTS half_day_count NUMERIC(4, 1) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS half_day_deduction NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS leave_unpaid_days NUMERIC(4, 1) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS leave_deduction NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS loan_deductions_total NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS published_to_employee BOOLEAN NOT NULL DEFAULT FALSE;

-- ============================================================
-- 5. Employee Documents Vault (Private Storage Bucket + Metadata)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.employee_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  doc_type TEXT NOT NULL CHECK (doc_type IN ('cnic', 'offer_letter', 'contract', 'other')),
  title TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 20971520),
  storage_path TEXT NOT NULL UNIQUE,
  notes TEXT DEFAULT '',
  uploaded_by UUID REFERENCES public.profiles(id),
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Create private Supabase Storage bucket (no public reads; signed URLs only)
INSERT INTO storage.buckets (id, name, public)
VALUES ('employee-documents', 'employee-documents', FALSE)
ON CONFLICT (id) DO NOTHING;

-- ============================================================
-- 6. Dashboard Alerts Aggregation View & Per-User Dismissals
-- ============================================================
CREATE TABLE IF NOT EXISTS public.alert_dismissals (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  alert_key TEXT NOT NULL,
  snoozed_until TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, alert_key)
);

CREATE OR REPLACE VIEW public.hr_alerts_summary AS
SELECT
  (SELECT COUNT(*) FROM public.attendance_logs WHERE overtime_status = 'pending') AS pending_overtime_count,
  (SELECT COUNT(*) FROM public.attendance_logs WHERE punch_status = 'missing_checkout' AND NOT missing_checkout_waived) AS missing_checkout_count,
  (SELECT COUNT(*) FROM public.holidays WHERE holiday_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 14) AS upcoming_holidays_count,
  (SELECT COUNT(*) FROM public.payroll_items pi
     JOIN public.payroll_runs pr ON pr.id = pi.run_id
     WHERE pr.period = TO_CHAR(NOW() AT TIME ZONE 'Asia/Karachi', 'YYYY-MM')
       AND pi.payout_status <> 'paid') AS unpaid_payroll_items_count,
  (SELECT COUNT(*) FROM public.loan_balances_view WHERE status = 'active' AND remaining_balance > 0) AS active_loans_count,
  (SELECT COUNT(*) FROM public.leave_requests WHERE status = 'pending') AS pending_leave_requests_count;

-- ============================================================
-- 7. Strict Transactional Payroll Finalize RPC (blocks missing_checkout)
-- ============================================================
CREATE OR REPLACE FUNCTION public.finalize_payroll_run_v2(
  p_run_id UUID,
  p_waive_missing_checkouts BOOLEAN DEFAULT FALSE,
  p_waiver_reason TEXT DEFAULT ''
)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_period TEXT;
  v_missing_count INTEGER;
  v_loan RECORD;
  v_remaining NUMERIC(12, 2);
  v_deduct NUMERIC(12, 2);
BEGIN
  IF NOT public.is_admin_or_hr() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT period INTO v_period FROM public.payroll_runs WHERE id = p_run_id AND status = 'draft';
  IF v_period IS NULL THEN
    RAISE EXCEPTION 'Payroll run not found or already finalized';
  END IF;

  SELECT COUNT(*) INTO v_missing_count
  FROM public.attendance_logs
  WHERE TO_CHAR(work_date, 'YYYY-MM') = v_period
    AND punch_status = 'missing_checkout'
    AND NOT missing_checkout_waived;

  IF v_missing_count > 0 AND NOT p_waive_missing_checkouts THEN
    RAISE EXCEPTION 'Blocked: % unresolved missing check-out record(s) exist for %', v_missing_count, v_period;
  END IF;

  IF p_waive_missing_checkouts AND v_missing_count > 0 THEN
    UPDATE public.payroll_runs
    SET missing_checkout_waived_by = auth.uid(),
        missing_checkout_waived_reason = COALESCE(p_waiver_reason, 'Waived during finalize')
    WHERE id = p_run_id;
  END IF;

  -- Idempotently record active loan repayments for this payroll run
  FOR v_loan IN
    SELECT loan_id, monthly_installment, remaining_balance
    FROM public.loan_balances_view
    WHERE status = 'active' AND remaining_balance > 0 AND monthly_installment > 0
  LOOP
    v_deduct := LEAST(v_loan.monthly_installment, v_loan.remaining_balance);
    INSERT INTO public.loan_repayments (
      loan_id, payroll_run_id, amount, source, idempotency_key, notes, created_by
    ) VALUES (
      v_loan.loan_id, p_run_id, v_deduct, 'payroll_deduction',
      'run:' || p_run_id::text || ':loan:' || v_loan.loan_id::text,
      'Payroll deduction for ' || v_period, auth.uid()
    )
    ON CONFLICT (idempotency_key) DO NOTHING;

    SELECT remaining_balance INTO v_remaining FROM public.loan_balances_view WHERE loan_id = v_loan.loan_id;
    IF v_remaining <= 0 THEN
      UPDATE public.loans SET status = 'settled', updated_at = NOW() WHERE id = v_loan.loan_id;
    END IF;
  END LOOP;

  UPDATE public.payroll_runs
  SET status = 'finalized', finalized_at = NOW(), finalized_by = auth.uid(), updated_at = NOW()
  WHERE id = p_run_id;

  UPDATE public.payroll_items
  SET payout_status = 'approved'
  WHERE run_id = p_run_id AND payout_status = 'draft';

  UPDATE public.payroll_adjustments
  SET status = 'applied', applied_run_id = p_run_id, updated_at = NOW()
  WHERE period = v_period AND status = 'pending';
END;
$$;

-- ============================================================
-- 8. Row-Level Security Policies (All New Tables & Storage)
-- ============================================================
ALTER TABLE public.attendance_policy_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_policy_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loan_repayments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_salary_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alert_dismissals ENABLE ROW LEVEL SECURITY;

CREATE POLICY att_policy_admin_hr ON public.attendance_policy_settings FOR ALL USING (public.is_admin_or_hr()) WITH CHECK (public.is_admin_or_hr());
CREATE POLICY pay_policy_admin_hr ON public.payroll_policy_settings FOR ALL USING (public.is_admin_or_hr()) WITH CHECK (public.is_admin_or_hr());
CREATE POLICY leave_types_admin_hr ON public.leave_types FOR ALL USING (public.is_admin_or_hr()) WITH CHECK (public.is_admin_or_hr());
CREATE POLICY leave_types_emp_read ON public.leave_types FOR SELECT USING (is_active = TRUE AND auth.uid() IS NOT NULL);
CREATE POLICY leave_bal_admin_hr ON public.leave_balances FOR ALL USING (public.is_admin_or_hr()) WITH CHECK (public.is_admin_or_hr());
CREATE POLICY leave_bal_emp_self ON public.leave_balances FOR SELECT USING (
  employee_id IN (SELECT id FROM public.employees WHERE auth_user_id = auth.uid() AND status = 'active')
);
CREATE POLICY leave_req_admin_hr ON public.leave_requests FOR ALL USING (public.is_admin_or_hr()) WITH CHECK (public.is_admin_or_hr());
CREATE POLICY leave_req_emp_self_read ON public.leave_requests FOR SELECT USING (
  employee_id IN (SELECT id FROM public.employees WHERE auth_user_id = auth.uid() AND status = 'active')
);
CREATE POLICY leave_req_emp_self_insert ON public.leave_requests FOR INSERT WITH CHECK (
  employee_id IN (SELECT id FROM public.employees WHERE auth_user_id = auth.uid() AND status = 'active')
  AND status = 'pending'
  AND approved_by IS NULL
  AND (SELECT employee_leave_request_enabled FROM public.payroll_policy_settings WHERE id = 1) = TRUE
);
CREATE POLICY loans_admin_hr ON public.loans FOR ALL USING (public.is_admin_or_hr()) WITH CHECK (public.is_admin_or_hr());
CREATE POLICY loan_rep_admin_hr ON public.loan_repayments FOR ALL USING (public.is_admin_or_hr()) WITH CHECK (public.is_admin_or_hr());
CREATE POLICY salary_hist_admin_hr ON public.employee_salary_history FOR ALL USING (public.is_admin_or_hr()) WITH CHECK (public.is_admin_or_hr());
CREATE POLICY emp_docs_admin_hr ON public.employee_documents FOR ALL USING (public.is_admin_or_hr()) WITH CHECK (public.is_admin_or_hr());
CREATE POLICY alert_dismiss_self ON public.alert_dismissals FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- Toggle-gated Employee self-service payslip read (only own published payslips)
CREATE POLICY items_emp_self_published ON public.payroll_items FOR SELECT USING (
  published_to_employee = TRUE
  AND (SELECT employee_payslip_access_enabled FROM public.payroll_policy_settings WHERE id = 1) = TRUE
  AND employee_id IN (SELECT id FROM public.employees WHERE auth_user_id = auth.uid() AND status = 'active')
);

-- Storage RLS for private employee-documents bucket (Admin/HR only; short-lived signed URLs)
CREATE POLICY storage_emp_docs_admin_hr ON storage.objects FOR ALL
  USING (bucket_id = 'employee-documents' AND public.is_admin_or_hr())
  WITH CHECK (bucket_id = 'employee-documents' AND public.is_admin_or_hr());
