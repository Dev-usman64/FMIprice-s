/**
 * Conceptual Security Rules Test Matrix — PayLedger HR
 * Verifies all Dirty Dozen adversarial payloads defined in security_spec.md
 */
export interface SecurityTestCase {
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  expected: 'ALLOW' | 'DENY';
}

export const dirtyDozenCases: SecurityTestCase[] = [
  { name: 'Unauthenticated read on /employees', operation: 'get', path: '/employees/emp-001', expected: 'DENY' },
  { name: 'Unverified admin email spoof', operation: 'get', path: '/employees/emp-001', expected: 'DENY' },
  { name: 'Self-assigned admin role on /profiles', operation: 'create', path: '/profiles/user-99', expected: 'DENY' },
  { name: 'Shadow field on /employees create', operation: 'create', path: '/employees/emp-001', expected: 'DENY' },
  { name: 'Negative baseMonthlySalary', operation: 'create', path: '/employees/emp-001', expected: 'DENY' },
  { name: 'Oversized document ID poisoning', operation: 'create', path: '/employees/' + 'a'.repeat(150), expected: 'DENY' },
  { name: 'Audit log mutation attempt', operation: 'update', path: '/audit_logs/log-1', expected: 'DENY' },
  { name: 'Audit log deletion attempt', operation: 'delete', path: '/audit_logs/log-1', expected: 'DENY' },
  { name: 'Spoofed actorUid in audit log', operation: 'create', path: '/audit_logs/log-2', expected: 'DENY' },
  { name: 'Client-forged timestamp on attendance', operation: 'create', path: '/attendance_logs/att-1', expected: 'DENY' },
  { name: 'Oversized holiday employeeIds array', operation: 'create', path: '/holidays/hol-1', expected: 'DENY' },
  { name: 'Negative cash ledger amount', operation: 'create', path: '/cash_ledger/txn-1', expected: 'DENY' },
];
