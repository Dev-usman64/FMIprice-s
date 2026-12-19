import Papa from 'papaparse';
import type {
  AttendanceLog,
  CashLedgerEntry,
  Employee,
  PayrollItem,
} from '../types/hr';
import { formatPktTime } from './pkt';
import { MAX_CSV_BYTES, MAX_CSV_ROWS } from './security';

function sanitizeCsvCell(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  // Protect against spreadsheet formula injection (including leading whitespace variants)
  if (/^[\s]*[=+\-@\t\r]/.test(s)) {
    return `'${s}`;
  }
  return s;
}

function validateCsvUploadFile(file: File): string | null {
  const nameOk = /\.csv$/i.test(file.name);
  const typeOk =
    file.type === '' ||
    file.type === 'text/csv' ||
    file.type === 'application/vnd.ms-excel' ||
    file.type === 'text/plain';
  if (!nameOk || !typeOk) {
    return 'Only .csv files are permitted.';
  }
  if (file.size <= 0) {
    return 'CSV file is empty.';
  }
  if (file.size > MAX_CSV_BYTES) {
    return `CSV file exceeds maximum allowed size of ${Math.round(MAX_CSV_BYTES / (1024 * 1024))} MB.`;
  }
  return null;
}

export function downloadCsv(filename: string, rows: Record<string, unknown>[]): void {
  const safeRows = rows.map((row) => {
    const out: Record<string, string> = {};
    Object.entries(row).forEach(([k, v]) => {
      out[k] = sanitizeCsvCell(v);
    });
    return out;
  });
  const csv = Papa.unparse(safeRows);
  // Prepend UTF-8 BOM for reliable Excel compatibility
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadJsonBackup(filename: string, data: unknown): void {
  const json = JSON.stringify(data, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportDailyAttendanceCsv(date: string, logs: AttendanceLog[]): void {
  const rows = logs.map((l) => ({
    Date: l.workDate,
    EmployeeCode: l.employeeCode,
    EmployeeName: l.employeeName,
    Shift: l.shiftLabel,
    CheckIn_PKT: formatPktTime(l.checkInIso),
    CheckOut_PKT: formatPktTime(l.checkOutIso),
    PunchStatus: l.punchStatus || (l.checkOutIso ? 'complete' : l.checkInIso ? 'open' : 'complete'),
    WorkedHours: (l.workedMinutes / 60).toFixed(2),
    DetectedOTHours: (l.overtimeMinutes / 60).toFixed(2),
    ApprovedOTHours: ((l.approvedOvertimeMinutes || 0) / 60).toFixed(2),
    OvertimeStatus: l.overtimeStatus || (l.overtimeMinutes > 0 ? 'pending' : 'none'),
    LateMinutes: l.lateMinutes,
    EarlyLeaveMinutes: l.earlyLeaveMinutes ?? 0,
    AttendanceFlag: l.attendanceFlag || '',
    PolicyOverrideReason: l.policyOverrideReason || '',
    Status: l.status,
    Holiday: l.holidayTitle || '',
    Source: l.source,
    Notes: l.notes || '',
  }));
  downloadCsv(`attendance_daily_${date}.csv`, rows);
}

export function exportMonthlyAttendanceCsv(
  period: string,
  logs: AttendanceLog[],
  employees: Employee[],
): void {
  const empMap = new Map(employees.map((e) => [e.id, e]));
  const rows = logs
    .filter((l) => l.workDate.startsWith(period))
    .sort((a, b) => a.workDate.localeCompare(b.workDate) || a.employeeCode.localeCompare(b.employeeCode))
    .map((l) => ({
      Month: period,
      Date: l.workDate,
      EmployeeCode: l.employeeCode,
      EmployeeName: l.employeeName,
      Role: empMap.get(l.employeeId)?.role ?? '',
      ShiftNote: l.shiftLabel,
      CheckIn_PKT: formatPktTime(l.checkInIso),
      CheckOut_PKT: formatPktTime(l.checkOutIso),
      PunchStatus: l.punchStatus || (l.checkOutIso ? 'complete' : l.checkInIso ? 'open' : 'complete'),
      WorkedHours: (l.workedMinutes / 60).toFixed(2),
      DetectedOTHours: (l.overtimeMinutes / 60).toFixed(2),
      ApprovedOTHours: ((l.approvedOvertimeMinutes || 0) / 60).toFixed(2),
      OvertimeStatus: l.overtimeStatus || (l.overtimeMinutes > 0 ? 'pending' : 'none'),
      LateMinutes: l.lateMinutes,
      EarlyLeaveMinutes: l.earlyLeaveMinutes ?? 0,
      AttendanceFlag: l.attendanceFlag || '',
      Status: l.status,
      HolidayTrigger: l.holidayTitle || '',
      Notes: l.notes || '',
    }));
  downloadCsv(`attendance_monthly_${period}.csv`, rows);
}

export function exportPayrollCsv(period: string, items: PayrollItem[]): void {
  const rows = items.map((i) => ({
    Period: period,
    EmployeeCode: i.employeeCode,
    EmployeeName: i.employeeName,
    Role: i.employeeRole,
    BankDetails: i.bankSummary || '',
    BaseMonthlySalary: i.baseSalary,
    CalendarDaysInMonth: i.calendarDaysInMonth ?? '',
    DailyShiftHours: i.dailyShiftHours,
    UnpaidOffDays: i.unpaidOffDays,
    UnpaidDeduction: i.unpaidDeduction,
    HalfDayCount: i.halfDayCount ?? 0,
    HalfDayDeduction: i.halfDayDeduction ?? 0,
    UnpaidLeaveDays: i.leaveUnpaidDays ?? 0,
    UnpaidLeaveDeduction: i.leaveDeduction ?? 0,
    ProratedBase: i.proratedBase,
    WorkedHours: i.workedHours,
    ApprovedOTHours: i.overtimeHours,
    PendingOTHoursExcluded: i.pendingOvertimeHours ?? 0,
    HourlyRate: i.hourlyRate,
    OvertimeMultiplier: i.overtimeMultiplier,
    OvertimePay: i.overtimePay,
    AllowancesTotal: i.allowancesTotal,
    BonusesTotal: i.bonusesTotal,
    LoanDeductionsTotal: i.loanDeductionsTotal ?? 0,
    DeductionsAndLoans: i.deductionsTotal,
    SuggestedLatePenaltyPKR: i.latePolicySuggestedDeduction ?? 0,
    NetPayablePKR: i.netPayable,
    PayoutStatus: i.payoutStatus,
    PublishedToEmployee: i.publishedToEmployee ? 'Yes' : 'No',
    PaidHolidayDays: i.paidHolidayDays,
    LateCount: i.lateCount,
    LateNotes: i.lateNotes || '',
    ShiftNotes: i.shiftNotes || '',
  }));
  downloadCsv(`payroll_summary_${period}.csv`, rows);
}

export function exportLedgerCsv(entries: CashLedgerEntry[]): void {
  const rows = entries.map((e) => ({
    Date: e.date,
    Direction: e.direction === 'in' ? 'Money In' : 'Money Out',
    Category: e.category,
    AmountPKR: e.amount,
    EmployeeCode: e.employeeCode || '',
    EmployeeName: e.employeeName || '',
    PaymentMethod: e.paymentMethod,
    Reference: e.reference || '',
    Notes: e.notes || '',
  }));
  downloadCsv(`cash_ledger_${new Date().toISOString().slice(0, 10)}.csv`, rows);
}

export interface ParsedAttendanceRow {
  rowIndex: number;
  employeeCode: string;
  workDate: string;
  checkIn: string;
  checkOut: string;
  shiftLabel: string;
  notes: string;
  state: 'valid' | 'duplicate_file' | 'exists_db' | 'error';
  message: string;
  employeeId?: string;
  employeeName?: string;
}

export function parseAttendanceCsvFile(
  file: File,
  employees: Employee[],
  existingKeys: Set<string>,
): Promise<ParsedAttendanceRow[]> {
  return new Promise((resolve, reject) => {
    const fileError = validateCsvUploadFile(file);
    if (fileError) {
      reject(new Error(fileError));
      return;
    }
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        if (results.data.length > MAX_CSV_ROWS) {
          reject(new Error(`CSV exceeds maximum limit of ${MAX_CSV_ROWS} rows per import.`));
          return;
        }
        const byCode = new Map(employees.map((e) => [e.code.toUpperCase(), e]));
        const seen = new Set<string>();

        const parsed: ParsedAttendanceRow[] = results.data.map((raw, idx) => {
          const employeeCode = String(
            raw.employee_code || raw.EmployeeCode || raw.code || raw.Code || '',
          )
            .trim()
            .toUpperCase();
          const workDate = String(
            raw.date || raw.Date || raw.work_date || raw.WorkDate || '',
          ).trim();
          const checkIn = String(
            raw.check_in || raw.CheckIn || raw.check_in_time || raw.in || '',
          ).trim();
          const checkOut = String(
            raw.check_out || raw.CheckOut || raw.check_out_time || raw.out || '',
          ).trim();
          const shiftLabel = String(raw.shift || raw.Shift || raw.shift_label || 'Morning').trim();
          const notes = String(raw.notes || raw.Notes || '').trim();

          const emp = byCode.get(employeeCode);
          if (!employeeCode || !emp) {
            return {
              rowIndex: idx + 2,
              employeeCode,
              workDate,
              checkIn,
              checkOut,
              shiftLabel,
              notes,
              state: 'error',
              message: employeeCode ? `Unknown code: ${employeeCode}` : 'Missing employee_code',
            };
          }
          if (!/^\d{4}-\d{2}-\d{2}$/.test(workDate)) {
            return {
              rowIndex: idx + 2,
              employeeCode,
              workDate,
              checkIn,
              checkOut,
              shiftLabel,
              notes,
              state: 'error',
              message: 'Date must be YYYY-MM-DD',
              employeeId: emp.id,
              employeeName: emp.fullName,
            };
          }
          if (checkIn && !/^\d{2}:\d{2}$/.test(checkIn)) {
            return {
              rowIndex: idx + 2,
              employeeCode,
              workDate,
              checkIn,
              checkOut,
              shiftLabel,
              notes,
              state: 'error',
              message: 'check_in must be HH:mm (24h)',
              employeeId: emp.id,
              employeeName: emp.fullName,
            };
          }
          if (checkOut && !/^\d{2}:\d{2}$/.test(checkOut)) {
            return {
              rowIndex: idx + 2,
              employeeCode,
              workDate,
              checkIn,
              checkOut,
              shiftLabel,
              notes,
              state: 'error',
              message: 'check_out must be HH:mm (24h)',
              employeeId: emp.id,
              employeeName: emp.fullName,
            };
          }

          const key = `${emp.id}_${workDate}`;
          if (seen.has(key)) {
            return {
              rowIndex: idx + 2,
              employeeCode,
              workDate,
              checkIn,
              checkOut,
              shiftLabel,
              notes,
              state: 'duplicate_file',
              message: 'Duplicate row in CSV file',
              employeeId: emp.id,
              employeeName: emp.fullName,
            };
          }
          seen.add(key);

          if (existingKeys.has(key)) {
            return {
              rowIndex: idx + 2,
              employeeCode,
              workDate,
              checkIn,
              checkOut,
              shiftLabel,
              notes,
              state: 'exists_db',
              message: 'Record exists — will overwrite if checked',
              employeeId: emp.id,
              employeeName: emp.fullName,
            };
          }

          return {
            rowIndex: idx + 2,
            employeeCode,
            workDate,
            checkIn,
            checkOut,
            shiftLabel,
            notes,
            state: 'valid',
            message: 'Ready to import',
            employeeId: emp.id,
            employeeName: emp.fullName,
          };
        });

        resolve(parsed);
      },
      error: (err) => reject(err),
    });
  });
}

export interface ParsedEmployeeRow {
  rowIndex: number;
  code: string;
  fullName: string;
  role: string;
  department: string;
  phone: string;
  email: string;
  bankName: string;
  bankAccountNumber: string;
  baseMonthlySalary: number;
  dailyShiftHours: number;
  monthlyShiftHours: number;
  standardStartTime: string;
  currentShiftLabel: string;
  joinDate: string;
  state: 'valid' | 'duplicate' | 'error';
  message: string;
}

export function parseEmployeesCsvFile(
  file: File,
  existingCodes: Set<string>,
): Promise<ParsedEmployeeRow[]> {
  return new Promise((resolve, reject) => {
    const fileError = validateCsvUploadFile(file);
    if (fileError) {
      reject(new Error(fileError));
      return;
    }
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        if (results.data.length > MAX_CSV_ROWS) {
          reject(new Error(`CSV exceeds maximum limit of ${MAX_CSV_ROWS} rows per import.`));
          return;
        }
        const seen = new Set<string>();
        const parsed: ParsedEmployeeRow[] = results.data.map((raw, idx) => {
          const code = String(raw.code || raw.Code || raw.employee_code || '')
            .trim()
            .toUpperCase();
          const fullName = String(raw.full_name || raw.FullName || raw.name || '').trim();
          const role = String(raw.role || raw.Role || 'Staff').trim();
          const department = String(raw.department || raw.Department || 'Operations').trim();
          const phone = String(raw.phone || raw.Phone || '').trim();
          const email = String(raw.email || raw.Email || '').trim().toLowerCase();
          const bankName = String(raw.bank_name || raw.BankName || '').trim();
          const bankAccountNumber = String(
            raw.bank_account_number || raw.BankAccount || '',
          ).trim();
          const baseMonthlySalary = Number(raw.base_salary || raw.Salary || 0);
          const dailyShiftHours = Number(raw.daily_shift_hours || 10) || 10;
          const monthlyShiftHours = Number(raw.monthly_shift_hours || 300) || 300;
          const standardStartTime = String(raw.start_time || '09:00').trim();
          const currentShiftLabel = String(raw.shift_label || 'Morning').trim();
          const joinDate = String(raw.join_date || new Date().toISOString().slice(0, 10)).trim();

          if (!code || !/^[A-Z0-9-]+$/.test(code)) {
            return {
              rowIndex: idx + 2,
              code,
              fullName,
              role,
              department,
              phone,
              email,
              bankName,
              bankAccountNumber,
              baseMonthlySalary,
              dailyShiftHours,
              monthlyShiftHours,
              standardStartTime,
              currentShiftLabel,
              joinDate,
              state: 'error',
              message: 'Invalid or missing code',
            };
          }
          if (!fullName) {
            return {
              rowIndex: idx + 2,
              code,
              fullName,
              role,
              department,
              phone,
              email,
              bankName,
              bankAccountNumber,
              baseMonthlySalary,
              dailyShiftHours,
              monthlyShiftHours,
              standardStartTime,
              currentShiftLabel,
              joinDate,
              state: 'error',
              message: 'Missing full_name',
            };
          }
          if (!Number.isFinite(baseMonthlySalary) || baseMonthlySalary < 0) {
            return {
              rowIndex: idx + 2,
              code,
              fullName,
              role,
              department,
              phone,
              email,
              bankName,
              bankAccountNumber,
              baseMonthlySalary: 0,
              dailyShiftHours,
              monthlyShiftHours,
              standardStartTime,
              currentShiftLabel,
              joinDate,
              state: 'error',
              message: 'Invalid base_salary',
            };
          }
          if (seen.has(code) || existingCodes.has(code)) {
            return {
              rowIndex: idx + 2,
              code,
              fullName,
              role,
              department,
              phone,
              email,
              bankName,
              bankAccountNumber,
              baseMonthlySalary,
              dailyShiftHours,
              monthlyShiftHours,
              standardStartTime,
              currentShiftLabel,
              joinDate,
              state: 'duplicate',
              message: seen.has(code) ? 'Duplicate code in CSV' : 'Code already exists',
            };
          }
          seen.add(code);
          return {
            rowIndex: idx + 2,
            code,
            fullName,
            role,
            department,
            phone,
            email,
            bankName,
            bankAccountNumber,
            baseMonthlySalary,
            dailyShiftHours,
            monthlyShiftHours,
            standardStartTime,
            currentShiftLabel,
            joinDate,
            state: 'valid',
            message: 'Ready to import',
          };
        });
        resolve(parsed);
      },
      error: (err) => reject(err),
    });
  });
}

export function downloadAttendanceTemplateCsv(): void {
  downloadCsv('attendance_import_template.csv', [
    {
      employee_code: 'EMP-001',
      date: '2026-12-18',
      check_in: '09:05',
      check_out: '18:00',
      shift: 'Morning',
      notes: '1h overtime',
    },
    {
      employee_code: 'EMP-002',
      date: '2026-12-18',
      check_in: '22:00',
      check_out: '06:00',
      shift: 'Night',
      notes: 'Overnight shift auto-rolls to next day',
    },
  ]);
}

export function downloadEmployeeTemplateCsv(): void {
  downloadCsv('employees_import_template.csv', [
    {
      code: 'EMP-011',
      full_name: 'Bilal Ahmed',
      role: 'Operations Coordinator',
      department: 'Operations',
      phone: '0300-5550199',
      email: 'bilal.ahmed@company.com',
      bank_name: 'Meezan Bank',
      bank_account_number: 'PK36MEZN00012345678901',
      base_salary: 65000,
      daily_shift_hours: 10,
      monthly_shift_hours: 300,
      start_time: '09:00',
      shift_label: 'Morning',
      join_date: '2026-12-01',
    },
  ]);
}
