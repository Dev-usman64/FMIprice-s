import { z } from 'zod';
import {
  ALLOWED_DOCUMENT_MIME_TYPES,
  isSafeHttpUrl,
  MAX_DOCUMENT_BYTES,
  normalizePhoneE164,
} from './security';

export const employeeSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(2, 'Employee code is required (min 2 chars)')
    .max(24)
    .regex(/^[A-Z0-9-]+$/, 'Use uppercase letters, digits, or hyphens only (e.g. EMP-001)'),
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  role: z.string().trim().min(1, 'Role / designation is required').max(80),
  department: z.string().trim().max(80).optional().default(''),
  phone: z.string().trim().max(32).optional().default(''),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(160)
    .refine(
      (v) => v === '' || z.string().email().safeParse(v).success,
      'Enter a valid Google login email',
    )
    .optional()
    .default(''),
  photoUrl: z
    .string()
    .trim()
    .max(400)
    .refine((v) => isSafeHttpUrl(v), 'Photo URL must start with https:// or http://')
    .optional()
    .default(''),
  bankName: z.string().trim().max(80).optional().default(''),
  bankAccountTitle: z.string().trim().max(120).optional().default(''),
  bankAccountNumber: z.string().trim().max(64).optional().default(''),
  baseMonthlySalary: z.coerce.number().min(0, 'Salary cannot be negative').max(100000000),
  dailyShiftHours: z.coerce.number().gt(0).max(24),
  monthlyShiftHours: z.coerce.number().gt(0).max(744),
  standardStartTime: z.string().regex(/^[0-2][0-9]:[0-5][0-9]$/, 'Use HH:mm format'),
  status: z.enum(['active', 'left']),
  employmentStatus: z
    .enum(['active', 'notice_period', 'resigned', 'terminated'])
    .optional()
    .default('active'),
  joinDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
  leftDate: z.string().max(10).optional().default(''),
  exitDate: z
    .string()
    .refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Use YYYY-MM-DD')
    .optional()
    .default(''),
  exitReason: z.string().trim().max(400).optional().default(''),
  currentShiftLabel: z.string().trim().min(1).max(40),
  notes: z.string().trim().max(500).optional().default(''),
});

export const shiftAssignmentSchema = z.object({
  employeeId: z.string().min(1),
  shiftLabel: z.string().trim().min(1).max(40),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z
    .string()
    .refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Invalid end date')
    .optional()
    .default(''),
  expectedStart: z.string().regex(/^[0-2][0-9]:[0-5][0-9]$/),
  expectedEnd: z.string().regex(/^[0-2][0-9]:[0-5][0-9]$/),
  shiftHours: z.coerce.number().gt(0).max(24),
  notes: z.string().trim().max(300).optional().default(''),
});

export const holidaySchema = z.object({
  title: z.string().trim().min(2).max(120),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  type: z.enum(['paid_holiday', 'company_off', 'unpaid_off', 'custom_trigger']),
  isPaid: z.boolean(),
  scope: z.enum(['all', 'specific']),
  employeeIds: z.array(z.string()).max(50).default([]),
  notes: z.string().trim().max(400).optional().default(''),
});

export const adjustmentSchema = z.object({
  employeeId: z.string().min(1),
  period: z.string().regex(/^\d{4}-\d{2}$/),
  category: z.enum(['allowance', 'bonus', 'loan_advance', 'deduction', 'loan_repayment']),
  subType: z.string().trim().min(1).max(60),
  amount: z.coerce.number().gt(0, 'Amount must be greater than zero').max(100000000),
  reason: z.string().trim().max(300).default(''),
  isArrear: z.boolean().optional().default(false),
  sourcePeriod: z
    .string()
    .refine((v) => v === '' || /^\d{4}-\d{2}$/.test(v), 'Use YYYY-MM')
    .optional()
    .default(''),
});

export const ledgerEntrySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  direction: z.enum(['out', 'in']),
  category: z.enum(['salary', 'loan_advance', 'allowance', 'bonus', 'loan_repayment', 'other']),
  amount: z.coerce.number().gt(0, 'Amount must be greater than zero').max(1000000000),
  employeeId: z.string().max(128).optional().default(''),
  paymentMethod: z.enum(['bank_transfer', 'cash', 'jazzcash', 'easypaisa', 'cheque', 'other']),
  reference: z.string().trim().max(100).optional().default(''),
  notes: z.string().trim().max(400).optional().default(''),
});

export const settingsSchema = z.object({
  companyName: z.string().trim().min(1).max(120),
  companyAddress: z.string().trim().max(240).optional().default(''),
  timezone: z.string().trim().min(3).max(60),
  currency: z.literal('PKR'),
  overtimeFormula: z.enum([
    'calendar_day_div_shift_hours',
    'monthly_rate_div_hours',
    'daily_rate_div_hours',
  ]),
  overtimeMultiplier: z.coerce.number().gt(0).max(5),
  defaultMonthlyHours: z.coerce.number().gt(0).max(744),
  defaultDailyShiftHours: z.coerce.number().gt(0).max(24),
  graceMinutes: z.coerce.number().min(0).max(180),
  overtimeGraceMinutes: z.coerce.number().min(0).max(180),
  earlyLeaveGraceMinutes: z.coerce.number().min(0).max(180).default(10),
  lateThresholdCount: z.coerce.number().min(0).max(31).default(3),
  latePenaltyMode: z
    .enum(['flag_only', 'half_day', 'fixed_amount', 'daily_fraction'])
    .default('flag_only'),
  latePenaltyValue: z.coerce.number().min(0).max(1000000).default(0),
  halfDayDeductionMode: z
    .enum(['half_of_daily', 'fixed_amount', 'percent'])
    .default('half_of_daily'),
  halfDayDeductionValue: z.coerce.number().min(0).max(1000000).default(50),
  missingCheckoutHours: z.coerce.number().gt(0).max(48).default(16),
  breakPolicyMode: z.enum(['none', 'fixed_deduction', 'punch_tracked']).default('none'),
  defaultBreakMinutes: z.coerce.number().min(0).max(240).default(30),
  fixedBreakThresholdMinutes: z.coerce.number().min(0).max(960).default(300),
  employeePayslipAccessEnabled: z.boolean().default(false),
  employeeLeaveRequestEnabled: z.boolean().default(false),
  standardStartTime: z.string().regex(/^[0-2][0-9]:[0-5][0-9]$/),
  workingDaysPerMonth: z.coerce.number().gt(0).max(31),
});

export const leaveTypeSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(2)
    .max(24)
    .regex(/^[A-Z0-9_-]+$/, 'Uppercase letters, digits, underscore, or hyphen only'),
  name: z.string().trim().min(2).max(80),
  isPaid: z.boolean(),
  annualQuota: z.coerce.number().min(0).max(366),
  accrualMode: z.enum(['annual_upfront', 'monthly', 'none']),
  isActive: z.boolean().default(true),
});

export const leaveRequestSchema = z
  .object({
    employeeId: z.string().min(1),
    leaveTypeId: z.string().min(1),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
    isHalfDay: z.boolean().default(false),
    halfDaySlot: z.enum(['', 'first_half', 'second_half']).optional().default(''),
    reason: z.string().trim().min(2, 'Provide a brief reason').max(400),
    allowUnpaidOverflow: z.boolean().optional().default(false),
  })
  .refine((d) => d.endDate >= d.startDate, {
    message: 'End date must be on or after start date',
    path: ['endDate'],
  });

export const loanSchema = z.object({
  employeeId: z.string().min(1),
  principalAmount: z.coerce.number().gt(0, 'Principal must be positive').max(100000000),
  monthlyInstallment: z.coerce.number().gt(0, 'Installment must be positive').max(100000000),
  disbursedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
  status: z.enum(['draft', 'pending_approval', 'active', 'paused', 'settled']).default('pending_approval'),
  notes: z.string().trim().max(400).optional().default(''),
});

export const loanRepaymentSchema = z.object({
  loanId: z.string().min(1),
  amount: z.coerce.number().gt(0, 'Amount must be greater than zero').max(100000000),
  notes: z.string().trim().max(300).optional().default(''),
  recordInLedger: z.boolean().optional().default(true),
  paymentMethod: z
    .enum(['bank_transfer', 'cash', 'jazzcash', 'easypaisa', 'cheque'])
    .optional()
    .default('cash'),
  idempotencyKey: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{4,120}$/)
    .optional(),
});

export const missingCheckoutResolveSchema = z.object({
  checkOutHHMM: z.string().regex(/^[0-2][0-9]:[0-5][0-9]$/, 'Use 24h HH:mm format'),
  resolutionNote: z.string().trim().min(3, 'Enter a reason or note (min 3 chars)').max(300),
});

export const policyOverrideSchema = z.object({
  reason: z.string().trim().min(4, 'Override reason is required for audit trail').max(300),
});

export const salaryHistorySchema = z.object({
  employeeId: z.string().min(1),
  monthlySalary: z.coerce.number().min(0).max(100000000),
  standardShiftHours: z.coerce.number().gt(0).max(24),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
  reason: z.string().trim().min(3, 'Reason is required').max(300),
});

export const employeeDocumentSchema = z.object({
  employeeId: z.string().min(1),
  docType: z.enum(['cnic', 'offer_letter', 'contract', 'other']),
  title: z.string().trim().min(2).max(120),
  fileName: z
    .string()
    .trim()
    .min(1)
    .max(160)
    .refine((n) => !n.includes('..') && !/[\\/]/.test(n), 'Invalid file name'),
  mimeType: z.enum(ALLOWED_DOCUMENT_MIME_TYPES, {
    message: 'Only PDF, JPG, and PNG documents are allowed',
  }),
  sizeBytes: z.coerce
    .number()
    .int()
    .min(1, 'File size must be greater than zero')
    .max(MAX_DOCUMENT_BYTES, 'Document size must not exceed 20 MB'),
  storagePath: z
    .string()
    .trim()
    .min(1)
    .max(300)
    .refine((p) => !p.includes('..') && p.startsWith('employee-documents/'), 'Storage path must stay inside employee-documents/ and cannot contain ..'),
  downloadUrl: z
    .string()
    .trim()
    .max(500)
    .refine((v) => isSafeHttpUrl(v), 'URL must start with https:// or http://')
    .optional()
    .default(''),
  notes: z.string().trim().max(400).optional().default(''),
});

export const exitWorkflowSchema = z.object({
  employmentStatus: z.enum(['notice_period', 'resigned', 'terminated']),
  exitDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
  exitReason: z.string().trim().min(3, 'Provide exit reason').max(400),
  unusedPaidLeaveDays: z.coerce.number().min(0).max(366).default(0),
  manualAdjustments: z.coerce.number().min(-100000000).max(100000000).default(0),
  notes: z.string().trim().max(500).optional().default(''),
});

export const correctionRequestSchema = z.object({
  requestDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
  requestedCheckIn: z.string().regex(/^[0-2][0-9]:[0-5][0-9]$/, 'Use 24h HH:mm'),
  requestedCheckOut: z
    .string()
    .refine((v) => v === '' || /^[0-2][0-9]:[0-5][0-9]$/.test(v), 'Use 24h HH:mm'),
  reason: z.string().trim().min(3, 'Provide a brief reason').max(400),
});

export const correctionReviewSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  reviewNote: z.string().trim().min(2, 'Enter a review comment').max(300),
});

export const payrollPayoutSchema = z.object({
  amount: z.coerce.number().gt(0, 'Amount must be greater than zero').max(1000000000),
  paymentMethod: z.enum(['cash', 'bank_transfer', 'jazzcash', 'easypaisa', 'cheque', 'other']),
  referenceNo: z.string().trim().max(100).optional().default(''),
  notes: z.string().trim().max(300).optional().default(''),
  routeOverpayAsLoan: z.boolean().optional().default(false),
  idempotencyKey: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{4,120}$/)
    .optional(),
});

export const statutoryRuleSchema = z.object({
  code: z.enum(['tax', 'eobi', 'provident_fund', 'custom']),
  label: z.string().trim().min(2).max(80),
  isEnabled: z.boolean(),
  calcMode: z.enum(['fixed', 'percent_of_basic']),
  value: z.coerce.number().min(0).max(10000000),
  minSalaryThreshold: z.coerce.number().min(0).max(100000000).default(0),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
});

export const adminRoleSchema = z.object({
  uid: z.string().trim().min(4).max(128),
  email: z.string().trim().toLowerCase().email('Enter a valid Google email'),
  displayName: z.string().trim().min(2).max(120),
  role: z.enum(['super_admin', 'hr', 'accountant']),
});

export const loginSchema = z.object({
  identifier: z.string().trim().min(3, 'Enter your email, username, or phone number').max(160),
  password: z.string().min(1, 'Enter your password').max(128),
});

export const signUpSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name is required (min 2 chars)').max(120),
    username: z
      .string()
      .trim()
      .toLowerCase()
      .min(3, 'Username must be at least 3 characters')
      .max(32, 'Username must be 32 characters or fewer')
      .regex(/^[a-z0-9_]+$/, 'Use lowercase letters, numbers, and underscores only'),
    phone: z
      .string()
      .trim()
      .min(7, 'Enter a valid phone number')
      .max(24)
      .refine((v) => normalizePhoneE164(v) !== null, 'Enter a valid phone number (e.g. 03001234567 or +923001234567)'),
    email: z.string().trim().toLowerCase().email('Enter a valid email address').max(160),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(128)
      .refine((v) => /[a-z]/.test(v) && /[A-Z]/.test(v) && /\d/.test(v), {
        message: 'Include uppercase, lowercase, and at least one number',
      }),
    confirmPassword: z.string().min(1, 'Confirm your password'),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export const roleDefinitionSchema = z.object({
  id: z
    .string()
    .trim()
    .toLowerCase()
    .min(2, 'Role ID must be at least 2 chars')
    .max(40)
    .regex(/^[a-z0-9_]+$/, 'Use lowercase letters, numbers, and underscores only'),
  name: z.string().trim().min(2, 'Role name is required').max(80),
  description: z.string().trim().max(240).default(''),
  permissions: z
    .array(
      z.enum([
        'employees.read',
        'employees.write',
        'attendance.read_all',
        'attendance.read_team',
        'attendance.write',
        'payroll.read',
        'payroll.run',
        'payroll.lock',
        'loans.manage',
        'performance.read_team',
        'performance.write',
        'roles.manage',
        'users.approve',
      ]),
    )
    .max(30),
});

export const userApprovalSchema = z.object({
  uid: z.string().trim().min(4).max(128),
  roleId: z
    .string()
    .trim()
    .toLowerCase()
    .min(2)
    .max(40)
    .regex(/^[a-z0-9_]+$/),
  status: z.enum(['pending_approval', 'active', 'suspended']),
  departmentId: z.string().trim().max(80).optional().default(''),
  teamId: z.string().trim().max(80).optional().default(''),
});

export const portalLeaveSchema = z
  .object({
    leaveType: z.enum(['casual', 'sick', 'annual', 'unpaid', 'emergency', 'other']),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
    reason: z.string().trim().min(3, 'Please provide a brief reason (min 3 chars)').max(500),
  })
  .refine((d) => d.endDate >= d.startDate, {
    message: 'End date must be on or after start date',
    path: ['endDate'],
  });

export const taskStatusSchema = z.enum(['todo', 'in_progress', 'completed']);

export const employeeTaskCreateSchema = z.object({
  title: z.string().trim().min(2, 'Task title is required').max(140),
  description: z.string().trim().min(2, 'Provide task details').max(1500),
  assigneeUid: z.string().trim().min(2).max(128),
  assigneeName: z.string().trim().max(120).optional().default(''),
  teamId: z.string().trim().max(80).optional().default(''),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
});

export const workspaceNotificationSchema = z.object({
  category: z.enum(['admin', 'hr', 'payroll', 'finance', 'meeting']),
  title: z.string().trim().min(2, 'Title is required').max(140),
  message: z.string().trim().min(2, 'Message is required').max(1000),
  targetScope: z.enum(['all', 'team', 'user']).default('all'),
  targetTeamId: z.string().trim().max(80).optional().default(''),
  targetUid: z.string().trim().max(128).optional().default(''),
  department: z.string().trim().max(80).optional().default(''),
  meetingDate: z
    .string()
    .refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Use YYYY-MM-DD format')
    .optional()
    .default(''),
  meetingTime: z.string().trim().max(40).optional().default(''),
  meetingLinkOrLocation: z.string().trim().max(400).optional().default(''),
});


