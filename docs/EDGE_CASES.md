# Edge Cases & Architecture Notes

## 1. Overnight Shifts (Cross-Midnight Timestamps)
- Attendance is never locked to a static shift window. Each record stores explicit ISO Check-In and Check-Out timestamps.
- If a shift starts at `22:00` and ends at `06:00` the next morning, `workDate` anchors to the Check-In calendar date in PKT (`Asia/Karachi`), while `workedMinutes` is calculated directly as `(checkOut - checkIn) / 60000` (480 min / 8.0 hrs).

## 2. Timezone Handling (`Asia/Karachi` / PKT, UTC+5)
- All timestamps are persisted as UTC ISO strings (`serverTimestamp()` / `TIMESTAMPTZ`).
- Formatting, date pickers, daily attendance cutoffs, and monthly payroll periods (`YYYY-MM`) always convert via `Intl.DateTimeFormat(..., { timeZone: 'Asia/Karachi' })`. Pakistan does not observe Daylight Saving Time, keeping offsets reliably at UTC+05:00.

## 3. Duplicate CSV Rows & Re-Imports
- Attendance CSV imports key each row deterministically by `(employeeCode, workDate)`.
- During import preview, rows are flagged as **Valid**, **Duplicate in File**, **Already Exists (Will Update / Skip)**, or **Error** before committing any writes.

## 4. Preventing Double Deductions
- Adjustments (`allowance`, `bonus`, `loan_advance`, `deduction`, `loan_repayment`) carry an explicit lifecycle: `pending` -> `applied` (linked to `appliedRunId`).
- Finalizing a payroll batch atomically locks linked adjustments as `applied`, ensuring a second run for the same or future month cannot double-deduct them.

## 5. Calendar-Day Hourly Rate & 20-Minute OT Buffer
- **Daily Rate**: `monthly_salary / days_in_month` where `days_in_month` is the actual calendar length (`28`, `29`, `30`, or `31`) for the selected payroll period.
- **Hourly Rate**: `daily_rate / standard_shift_hours` (default `10` hours).
- **Grace Buffer**: Minor extra minutes at or below the configurable overtime grace buffer (default **20 minutes**) do **not** trigger overtime, while exact worked minutes are always preserved for reporting.

## 6. Mandatory HR Overtime Approval
- Detected overtime beyond the grace buffer is automatically flagged as `pending`.
- Employees cannot self-approve overtime from `/me`.
- Final monthly payroll **only** pays `approvedOvertimeMinutes` where `overtimeStatus === 'approved'`. Any remaining pending overtime is explicitly surfaced as excluded in both Payroll and Payslip views.

## 7. Individual Employee Portal (`/me`) Isolation
- Shared kiosk PINs are disabled and locked down in security rules.
- Admin/HR links each employee's individual verified email via `employee_invites/{sha256(email)}` (or `auth_user_id` in Supabase PostgreSQL).
- Authenticated employees only see their own Name, Photo, Current Shift/Status, Today's Check-In/Out controls, and read-only recent attendance logs. They cannot access salaries, other employees, adjustments, or Admin/HR routes.

## 8. Free-Tier Deployment Limits (Vercel / Firebase / Supabase)
- Queries are bounded with explicit `limit(...)` clauses and one-time reads rather than heavy background polling.
- CSV parsing and validation run client-side before sending structured validated chunks (`writeBatch`) to avoid serverless timeouts on free tiers.
- Note: In this AI Studio workspace, live persistence runs on Firebase Auth & Firestore with strict security rules. The `supabase/` folder contains the equivalent normalized PostgreSQL schema, RLS policies, and RPC migrations if deploying externally on Vercel + Supabase.
