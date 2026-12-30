/**
 * BRIGE Firestore Rules Security Specification & Dirty Dozen Assertions
 * Validates the 12 adversarial payloads against the deployed ruleset invariants.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  path: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  rationale: string;
}

export const DIRTY_DOZEN_TESTS: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Unauthenticated user profile read',
    path: '/users/user_123',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    rationale: 'Global safety net and isOwner() require verified authentication.',
  },
  {
    id: 2,
    name: 'Cross-user wallet read',
    path: '/wallets/victim_uid',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    rationale: 'Wallets are isolated to owner or verified admin.',
  },
  {
    id: 3,
    name: 'Self-assigned KYC verification on signup',
    path: '/users/attacker_uid',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'create requires kycStatus == UNVERIFIED, kycLevel == 0, riskScore == 0.',
  },
  {
    id: 4,
    name: 'Shadow field injection on profile update',
    path: '/users/attacker_uid',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    rationale: 'isValidUserProfile enforces keys().hasOnly(...) and affectedKeys().hasOnly(...).',
  },
  {
    id: 5,
    name: 'Email spoofing without email_verified',
    path: '/admins/spoofed_uid',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'isAdmin() mandates request.auth.token.email_verified == true.',
  },
  {
    id: 6,
    name: 'Public payment link enumeration',
    path: '/public_payment_links',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    rationale: 'allow list: if false prevents token scraping.',
  },
  {
    id: 7,
    name: 'Ledger entry tampering',
    path: '/ledger_entries/entry_001',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    rationale: 'Double-entry ledger entries are strictly immutable.',
  },
  {
    id: 8,
    name: 'Audit log deletion',
    path: '/audit_logs/log_001',
    operation: 'delete',
    expected: 'PERMISSION_DENIED',
    rationale: 'Audit logs forbid update and delete for all actors including admins.',
  },
  {
    id: 9,
    name: 'ID poisoning exceeding 128 characters',
    path: '/beneficiaries/' + 'a'.repeat(200),
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'isValidId() enforces length <= 128 and strict alphanumeric regex.',
  },
  {
    id: 10,
    name: 'Blanket list query on users PII',
    path: '/users',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    rationale: 'Users list is restricted exclusively to verified administrators.',
  },
  {
    id: 11,
    name: 'Terminal transaction mutation by user',
    path: '/transactions/tx_completed',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    rationale: 'Non-admin users cannot modify COMPLETED transactions or amounts.',
  },
  {
    id: 12,
    name: 'Privilege escalation into admins collection',
    path: '/admins/attacker_uid',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'Only an existing verified administrator can create admin entries.',
  },
];
