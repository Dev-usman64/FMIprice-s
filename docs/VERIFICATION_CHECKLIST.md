# PayLedger HR — Verification Checklist

Use this checklist to verify the incremental feature upgrade across timezone boundaries, payroll math, security rules, and exports before rolling out broadly to staff.

## 1. Automated Unit Tests
Run the domain math suite:
```bash
npx tsx --test src/lib/domain.test.ts
```
Verify all cases pass:
- **Feb 28 (2025-02)**: `dailyRate = monthlySalary / 28`, `hourlyRate = dailyRate / standardShiftHours`.
- **Feb 29 (2024-02 leap year)**: `dailyRate = monthlySalary / 29`, `hourlyRate = dailyRate / standardShiftHours`.
- **Overnight shift across month-end**: Check-in `2026-01-31 22:00` PKT → Check-out `2026-02-01 06:00` PKT resolves to `480` minutes (`8.0h`) with no negative duration.
- **20-minute OT buffer**: Extra `1–20` minutes beyond shift end yields `0` detected overtime minutes; `21+` minutes flags `overtimeStatus: 'pending'`.
- **HR approval gate**: Pending/rejected OT minutes never enter `overtimePay`; only HR-approved minutes are paid.
- **Late threshold suggestion**: Reaching `N` late arrivals creates an advisory suggestion (`latePolicySuggestedDeduction`) without silently mutating historical logs or net pay.
- **Half-day & unpaid leave overflow**: `0.5` day leave calculates correctly, and approved paid-leave overflow beyond remaining quota generates explicit `unpaidOverflowDays` deduction.
- **Loan remaining balance**: Live balance equals `principalAmount - SUM(loan_repayments)` and never drops below `0`.

## 2. Payroll Locking & Loan Idempotency
- Generate payroll draft for a period (e.g., `2026-01`) with at least one active loan whose `remainingBalance > 0`.
- Re-run draft generation: confirm no duplicate loan deduction is added.
- Finalize the payroll run: confirm `loan_repayments` creates deterministic doc IDs / `idempotencyKey = lrep_${runId}_${loanId}`.
- Attempt to re-run or finalize the same paid period: confirm payroll lock rejects duplicate payout/repayment.
- Confirm loan status automatically transitions to `settled` when live `remainingBalance` reaches `0`.

## 3. Missing Check-Out Handling
- Log an open check-in older than `missingCheckoutHours` (default `16h`) without check-out.
- Run **Flag Overdue Punches** in **Attendance → Missing Outs**; verify status becomes `missing_checkout`.
- Attempt to finalize payroll for that period: confirm finalization is **blocked** unless HR either resolves the check-out time manually OR checks the explicit waiver box with a mandatory reason (logged to `audit_logs`).

## 4. Late / Early Leave Policy Override
- Configure grace minutes, monthly threshold `N`, penalty mode (`flag_only | half_day | fixed_amount | daily_fraction`), and value in **Settings**.
- Verify late and early-leave minutes display in **Attendance**.
- Use **Waive flag** on a row: confirm a reason is required and waiving records an entry in `audit_logs`.

## 5. Employee Documents Vault & Salary History
- In **Employee Detail**, add a salary revision: confirm a new immutable row is added to **Salary History** and the employee's current rate updates.
- Add document metadata with a valid `https://` link: verify no file blob/base64 is stored in Firestore.
- Attempt saving a `javascript:` URL: confirm client and server validation reject it.

## 6. Employee Portal (`/me`) Access Control & Firestore Rules
- In **Settings**, set `employeePayslipAccessEnabled = false` and `employeeLeaveRequestEnabled = false`.
  - Sign in as a linked employee on `/#/me`.
  - Verify **My Payslips** displays the locked state message and cannot read `payroll_items`.
  - Verify **Leave Requests** displays the disabled message and cannot create `leave_requests`.
- Enable `employeePayslipAccessEnabled = true` without publishing a run:
  - Verify `/me` shows **No published payslips are available yet.**
- Click **Publish to /me** on a payroll run:
  - Verify the employee sees **only their own** published slip and can open/print it.
  - Verify another employee's ID is rejected by `firestore.rules`.
- Confirm employee cannot read `audit_logs`, `loans`, `employee_documents`, or `employees` master docs.

## 7. Exports & Backups
- Download Daily Attendance, Monthly Attendance, Payroll Summary, and Cash Ledger CSVs.
- Confirm existing filename prefixes are preserved (`attendance_daily_`, `attendance_monthly_`, `payroll_summary_`, `cash_ledger_`).
- Open in Excel: verify UTF-8 BOM (`\uFEFF`) renders cleanly and formula-like cells (`=`, `+`, `-`, `@`) are escaped with `'`.
- In **CSV Center**, click **Download JSON Backup** and confirm the downloaded `payledger_backup_<date>.json` contains `schemaVersion: 2`, record counts, and zero binary blobs.

## 8. Dashboard Alert Center
- Verify pending OT, missing check-outs, pending leave requests, upcoming holidays (14d), active period payroll status, and active loan deductions appear in the **Alert Center** strip on the Dashboard.
- Click **Open** on an alert to confirm deep-link navigation works.
- Click **Snooze 24h**: confirm the alert disappears for the current user and persists across page refresh.
