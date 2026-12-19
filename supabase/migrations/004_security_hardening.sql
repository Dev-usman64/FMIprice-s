-- PayLedger HR — Security Hardening Migration 004 (Companion Supabase / PostgreSQL)
-- Closes RLS, search_path, locked-period trigger, MIME allowlist, idempotency,
-- and view security_invoker gaps across migrations 001–003.
-- Preserves all existing table names, columns, branding, and backward compatibility.

-- ---------------------------------------------------------------------------
-- 1. Pin search_path on all SECURITY DEFINER functions
-- ---------------------------------------------------------------------------
ALTER FUNCTION public.is_admin_or_hr() SET search_path = public;
ALTER FUNCTION public.finalize_payroll_run(UUID) SET search_path = public;
ALTER FUNCTION public.reconcile_missing_checkouts() SET search_path = public;
ALTER FUNCTION public.log_salary_history_change() SET search_path = public;
ALTER FUNCTION public.finalize_payroll_run_v2(UUID, BOOLEAN, TEXT) SET search_path = public;

-- Update is_admin_or_hr() to recognize multi-admin super_admin/admin/hr (NOT employee)
CREATE OR REPLACE FUNCTION public.is_admin_or_hr()
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role IN ('super_admin', 'admin', 'hr')
  );
$$;

-- ---------------------------------------------------------------------------
-- 2. Enforce security_invoker on views (Postgres 15+ / Supabase)
-- ---------------------------------------------------------------------------
ALTER VIEW public.employee_self_view SET (security_invoker = true);
ALTER VIEW public.loan_balances_view SET (security_invoker = true);
ALTER VIEW public.hr_alerts_summary SET (security_invoker = true);

-- ---------------------------------------------------------------------------
-- 3. Fix attendance_breaks & attendance_correction_requests RLS policies
--    (reference public.employees instead of nonexistent employee_self_profiles)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS breaks_select ON public.attendance_breaks;
CREATE POLICY breaks_select ON public.attendance_breaks FOR SELECT
  USING (
    public.is_hr_or_owner()
    OR public.is_accountant_or_owner()
    OR employee_id IN (
      SELECT id FROM public.employees WHERE auth_user_id = auth.uid() AND status = 'active'
    )
  );

DROP POLICY IF EXISTS breaks_write ON public.attendance_breaks;
CREATE POLICY breaks_hr_all ON public.attendance_breaks FOR ALL
  USING (public.is_hr_or_owner())
  WITH CHECK (public.is_hr_or_owner());

CREATE POLICY breaks_emp_insert ON public.attendance_breaks FOR INSERT
  WITH CHECK (
    employee_id IN (
      SELECT id FROM public.employees WHERE auth_user_id = auth.uid() AND status = 'active'
    )
    AND is_paid = FALSE
    AND NOT public.is_period_locked(to_char(work_date, 'YYYY-MM'))
  );

CREATE POLICY breaks_emp_close ON public.attendance_breaks FOR UPDATE
  USING (
    employee_id IN (
      SELECT id FROM public.employees WHERE auth_user_id = auth.uid() AND status = 'active'
    )
    AND break_end_at IS NULL
    AND NOT public.is_period_locked(to_char(work_date, 'YYYY-MM'))
  )
  WITH CHECK (
    employee_id IN (
      SELECT id FROM public.employees WHERE auth_user_id = auth.uid() AND status = 'active'
    )
    AND NOT public.is_period_locked(to_char(work_date, 'YYYY-MM'))
  );

DROP POLICY IF EXISTS corrections_select ON public.attendance_correction_requests;
CREATE POLICY corrections_select ON public.attendance_correction_requests FOR SELECT
  USING (
    public.is_hr_or_owner()
    OR public.is_accountant_or_owner()
    OR employee_id IN (
      SELECT id FROM public.employees WHERE auth_user_id = auth.uid() AND status = 'active'
    )
  );

DROP POLICY IF EXISTS corrections_insert ON public.attendance_correction_requests;
CREATE POLICY corrections_insert ON public.attendance_correction_requests FOR INSERT
  WITH CHECK (
    public.is_hr_or_owner()
    OR (
      employee_id IN (
        SELECT id FROM public.employees WHERE auth_user_id = auth.uid() AND status = 'active'
      )
      AND status = 'pending'
      AND reviewed_by IS NULL
      AND created_by = auth.uid()
      AND NOT public.is_period_locked(to_char(request_date, 'YYYY-MM'))
    )
  );

-- ---------------------------------------------------------------------------
-- 4. Tighten multi-admin RBAC on financial & audit tables
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS profiles_admin_hr ON public.profiles;
CREATE POLICY profiles_self_read ON public.profiles FOR SELECT
  USING (id = auth.uid() OR public.is_super_admin());
CREATE POLICY profiles_owner_manage ON public.profiles FOR ALL
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS loans_admin_hr ON public.loans;
CREATE POLICY loans_staff_read ON public.loans FOR SELECT
  USING (public.is_hr_or_owner() OR public.is_accountant_or_owner());
CREATE POLICY loans_finance_write ON public.loans FOR ALL
  USING (public.is_accountant_or_owner())
  WITH CHECK (public.is_accountant_or_owner());

DROP POLICY IF EXISTS loan_rep_admin_hr ON public.loan_repayments;
CREATE POLICY loan_rep_staff_read ON public.loan_repayments FOR SELECT
  USING (public.is_hr_or_owner() OR public.is_accountant_or_owner());
CREATE POLICY loan_rep_finance_insert ON public.loan_repayments FOR INSERT
  WITH CHECK (public.is_accountant_or_owner());

DROP POLICY IF EXISTS runs_admin_hr ON public.payroll_runs;
CREATE POLICY runs_staff_read ON public.payroll_runs FOR SELECT
  USING (public.is_hr_or_owner() OR public.is_accountant_or_owner());
CREATE POLICY runs_finance_write ON public.payroll_runs FOR ALL
  USING (public.is_accountant_or_owner())
  WITH CHECK (public.is_accountant_or_owner());

DROP POLICY IF EXISTS items_admin_hr ON public.payroll_items;
CREATE POLICY items_staff_read ON public.payroll_items FOR SELECT
  USING (public.is_hr_or_owner() OR public.is_accountant_or_owner());
CREATE POLICY items_finance_write ON public.payroll_items FOR ALL
  USING (public.is_accountant_or_owner())
  WITH CHECK (public.is_accountant_or_owner());

DROP POLICY IF EXISTS ledger_admin_hr ON public.cash_ledger;
CREATE POLICY ledger_finance_read ON public.cash_ledger FOR SELECT
  USING (public.is_accountant_or_owner());
CREATE POLICY ledger_finance_insert ON public.cash_ledger FOR INSERT
  WITH CHECK (public.is_accountant_or_owner() AND created_by = auth.uid());
CREATE POLICY ledger_owner_modify ON public.cash_ledger FOR UPDATE
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());
CREATE POLICY ledger_owner_delete ON public.cash_ledger FOR DELETE
  USING (public.is_super_admin());

DROP POLICY IF EXISTS audit_read ON public.audit_logs;
CREATE POLICY audit_read_owner ON public.audit_logs FOR SELECT
  USING (public.is_super_admin());

DROP POLICY IF EXISTS audit_insert ON public.audit_logs;
CREATE POLICY audit_insert_staff ON public.audit_logs FOR INSERT
  WITH CHECK (
    (public.is_hr_or_owner() OR public.is_accountant_or_owner())
    AND actor_id = auth.uid()
  );

-- ---------------------------------------------------------------------------
-- 5. Hardened Locked-Period Triggers (INSERT + UPDATE + DELETE)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_locked_attendance_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_old_period text;
  v_new_period text;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    v_old_period := to_char(OLD.work_date, 'YYYY-MM');
    IF public.is_period_locked(v_old_period) THEN
      RAISE EXCEPTION 'Period % is paid_locked. Record post-lock changes as an Arrear/Adjustment in the next open payroll run.', v_old_period;
    END IF;
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    v_new_period := to_char(NEW.work_date, 'YYYY-MM');
    IF public.is_period_locked(v_new_period) THEN
      RAISE EXCEPTION 'Period % is paid_locked. Inserts into locked periods are forbidden.', v_new_period;
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS trg_lock_attendance_logs ON public.attendance_logs;
CREATE TRIGGER trg_lock_attendance_logs
  BEFORE INSERT OR UPDATE OR DELETE ON public.attendance_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_locked_attendance_mutation();

DROP TRIGGER IF EXISTS trg_lock_attendance_breaks ON public.attendance_breaks;
CREATE TRIGGER trg_lock_attendance_breaks
  BEFORE INSERT OR UPDATE OR DELETE ON public.attendance_breaks
  FOR EACH ROW EXECUTE FUNCTION public.prevent_locked_attendance_mutation();

CREATE OR REPLACE FUNCTION public.prevent_locked_correction_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_period text;
BEGIN
  v_period := to_char(COALESCE(NEW.request_date, OLD.request_date), 'YYYY-MM');
  IF public.is_period_locked(v_period) THEN
    RAISE EXCEPTION 'Period % is paid_locked. Attendance corrections are blocked.', v_period;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS trg_lock_correction_requests ON public.attendance_correction_requests;
CREATE TRIGGER trg_lock_correction_requests
  BEFORE INSERT OR UPDATE OR DELETE ON public.attendance_correction_requests
  FOR EACH ROW EXECUTE FUNCTION public.prevent_locked_correction_mutation();

CREATE OR REPLACE FUNCTION public.prevent_locked_adjustment_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF public.is_period_locked(NEW.period) THEN
    RAISE EXCEPTION 'Period % is paid_locked. Create an Arrear adjustment targeting the next open month.', NEW.period;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_lock_payroll_adjustments ON public.payroll_adjustments;
CREATE TRIGGER trg_lock_payroll_adjustments
  BEFORE INSERT OR UPDATE ON public.payroll_adjustments
  FOR EACH ROW EXECUTE FUNCTION public.prevent_locked_adjustment_insert();

CREATE OR REPLACE FUNCTION public.prevent_locked_payroll_run_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF OLD.status = 'paid_locked' THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'Payroll run % is paid_locked and cannot be deleted.', OLD.period;
    END IF;
    IF NEW.status <> 'paid_locked'
      OR NEW.total_gross <> OLD.total_gross
      OR NEW.total_net_payable <> OLD.total_net_payable
      OR NEW.total_deductions <> OLD.total_deductions
      OR NEW.total_overtime_pay <> OLD.total_overtime_pay THEN
      RAISE EXCEPTION 'Payroll run % is paid_locked and cannot be downgraded or altered.', OLD.period;
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS trg_lock_payroll_runs ON public.payroll_runs;
CREATE TRIGGER trg_lock_payroll_runs
  BEFORE UPDATE OR DELETE ON public.payroll_runs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_locked_payroll_run_mutation();

CREATE OR REPLACE FUNCTION public.prevent_locked_payroll_item_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.payroll_runs
    WHERE id = OLD.run_id AND status = 'paid_locked'
  ) THEN
    IF TG_OP = 'DELETE'
      OR NEW.base_salary <> OLD.base_salary
      OR NEW.prorated_base <> OLD.prorated_base
      OR NEW.hourly_rate <> OLD.hourly_rate
      OR NEW.overtime_hours <> OLD.overtime_hours
      OR NEW.overtime_pay <> OLD.overtime_pay
      OR NEW.allowances_total <> OLD.allowances_total
      OR NEW.bonuses_total <> OLD.bonuses_total
      OR NEW.deductions_total <> OLD.deductions_total
      OR NEW.unpaid_deduction <> OLD.unpaid_deduction
      OR NEW.half_day_deduction <> OLD.half_day_deduction
      OR NEW.leave_deduction <> OLD.leave_deduction
      OR NEW.loan_deductions_total <> OLD.loan_deductions_total
      OR NEW.statutory_deductions_total <> OLD.statutory_deductions_total
      OR NEW.net_payable <> OLD.net_payable THEN
      RAISE EXCEPTION 'Payroll run % is paid_locked. Direct changes to locked payslip figures are forbidden.', OLD.run_id;
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

-- ---------------------------------------------------------------------------
-- 6. Private Storage Bucket MIME/Size Hardening + Document Constraint
-- ---------------------------------------------------------------------------
UPDATE storage.buckets
SET public = FALSE,
    file_size_limit = 20971520,
    allowed_mime_types = ARRAY['application/pdf', 'image/jpeg', 'image/png']
WHERE id = 'employee-documents';

ALTER TABLE public.employee_documents
  DROP CONSTRAINT IF EXISTS employee_documents_mime_check;
ALTER TABLE public.employee_documents
  ADD CONSTRAINT employee_documents_mime_check
  CHECK (mime_type IN ('application/pdf', 'image/jpeg', 'image/png'));

-- ---------------------------------------------------------------------------
-- 7. Idempotency Guard on Split Payroll Payouts
-- ---------------------------------------------------------------------------
ALTER TABLE public.payroll_payouts
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT UNIQUE;

CREATE OR REPLACE FUNCTION public.record_split_payout(
  p_payroll_item_id uuid,
  p_amount numeric,
  p_payment_method text,
  p_reference_no text DEFAULT '',
  p_notes text DEFAULT '',
  p_allow_overpay_as_loan boolean DEFAULT false,
  p_idempotency_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item record;
  v_existing_id uuid;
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

  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_existing_id FROM public.payroll_payouts WHERE idempotency_key = p_idempotency_key;
    IF v_existing_id IS NOT NULL THEN
      RETURN v_existing_id;
    END IF;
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

  INSERT INTO public.cash_ledger (txn_date, direction, category, amount, employee_id, payment_method, reference, notes, payroll_run_id, payroll_item_id, created_by)
  VALUES ((now() AT TIME ZONE 'Asia/Karachi')::date, 'out', 'salary', v_applied, v_item.employee_id, p_payment_method, p_reference_no, COALESCE(NULLIF(p_notes, ''), 'Split salary payout'), v_item.run_id, v_item.id, auth.uid())
  RETURNING id INTO v_ledger_id;

  INSERT INTO public.payroll_payouts (payroll_item_id, run_id, period, employee_id, amount, payment_method, reference_no, recorded_by, notes, ledger_entry_id, idempotency_key)
  VALUES (v_item.id, v_item.run_id, v_item.period, v_item.employee_id, v_applied, p_payment_method, p_reference_no, auth.uid(), p_notes, v_ledger_id, p_idempotency_key)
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
