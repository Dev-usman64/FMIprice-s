# PayLedger HR Security Specification

## Data Invariants
1. **Default-Deny & Zero Public Exposure**: All collections deny read and write by default. Only verified Admin/HR operators (`email_verified == true` and bootstrapped admin email or trusted `admins`/`profiles` role) can access HR, salary, bank, attendance, payroll, ledger, and audit data.
2. **PII & PIN Isolation**: Employee salaries, phone numbers, bank accounts, and salted SHA-256 PIN hashes live in Admin/HR-only collections (`employees`, `kiosk_pins`). Kiosk display data lives separately in `kiosk_directory` with zero PII.
3. **Immutable Audit Trail**: `audit_logs` are append-only (`update` and `delete` permanently denied). `actorUid` must equal `request.auth.uid`.
4. **No Self-Assigned Roles**: Non-admin users cannot create or elevate `profiles.role` or `admins/{uid}`.
5. **Server Timestamps & Bounded Payloads**: `createdAt`, `updatedAt`, and `timestamp` must equal `request.time`. Strings and arrays have strict `.size()` limits.
6. **Terminal Payroll State Protection**: Paid `payroll_items` and `payroll_runs` cannot be silently mutated back or altered by non-admins; updates validate every changed key with `affectedKeys().hasOnly(...)`.

## Dirty Dozen Adversarial Payloads
1. **Unauthenticated Employee Read**: `GET /employees/emp-001` with `auth == null` -> `PERMISSION_DENIED`.
2. **Unverified Admin Email Spoof**: `GET /employees/emp-001` with `email: "musmandev34@gmail.com", email_verified: false` -> `PERMISSION_DENIED`.
3. **Self-Assigned Admin Profile**: `CREATE /profiles/user-99` with `{ role: "admin" }` by non-admin -> `PERMISSION_DENIED`.
4. **Shadow Field Injection on Employee**: `CREATE /employees/emp-001` adding unexpected `isSuperAdmin: true` -> `PERMISSION_DENIED`.
5. **Negative Salary Tampering**: `CREATE /employees/emp-001` with `baseMonthlySalary: -50000` -> `PERMISSION_DENIED`.
6. **ID Poisoning**: `CREATE /employees/<1500-char-id>` -> `PERMISSION_DENIED`.
7. **Audit Log Tampering**: `UPDATE /audit_logs/log-1` modifying `summary` -> `PERMISSION_DENIED`.
8. **Audit Log Deletion**: `DELETE /audit_logs/log-1` -> `PERMISSION_DENIED`.
9. **Spoofed Audit Actor**: `CREATE /audit_logs/log-2` with `actorUid: "someone-else"` -> `PERMISSION_DENIED`.
10. **Client-Forged Timestamp**: `CREATE /attendance_logs/att-1` with past client `createdAt` -> `PERMISSION_DENIED`.
11. **Oversized Holiday Employee Array**: `CREATE /holidays/hol-1` with `employeeIds` length 80 (>50) -> `PERMISSION_DENIED`.
12. **Zero/Negative Cash Ledger Amount**: `CREATE /cash_ledger/txn-1` with `amount: -100` -> `PERMISSION_DENIED`.
