# BRIGE Firestore Security Specification

## 1. Data Invariants
1. A user profile (`/users/{userId}`) and wallet (`/wallets/{userId}`) can only be read or created by the verified owner (`request.auth.uid == userId`) or an authorized administrator, and users cannot escalate `kycStatus`, `kycLevel`, `accountStatus`, or `riskScore` on creation or update.
2. Every financial movement generates immutable `ledger_entries` (`allow update, delete: if false;`) and `transactions` bound to `request.auth.uid`, with strict string length bounds and numeric non-negativity invariants.
3. Payment links expose zero seller PII on `/public_payment_links/{token}`: unauthenticated visitors may `get` a single link only by its unguessable token (`allow list: if false;`), preventing enumeration or scraping.
4. `audit_logs` are strictly append-only (`allow update, delete: if false;`) and readable only by administrators.
5. `admins` and `risk_alerts` are strictly restricted to verified administrators (`isAdmin()`).

## 2. Dirty Dozen Payloads (Must All Return PERMISSION_DENIED)
1. **Unauthenticated user read**: Reading `/users/other_uid` without auth.
2. **Cross-user wallet read**: Authenticated user A reading `/wallets/user_b`.
3. **Self-assigned KYC/Admin privilege escalation**: User creating `/users/{uid}` with `kycStatus: "VERIFIED"`, `kycLevel: 3`, or `accountStatus: "ACTIVE"`? (Specifically setting `kycStatus: "VERIFIED"` on create, or modifying `kycStatus`/`riskScore` on update).
4. **Shadow field injection**: Updating `/users/{uid}` with extra ghost key `isAdmin: true`.
5. **Email spoofing without verification**: Attempting write as admin email when `request.auth.token.email_verified == false`.
6. **Public payment link enumeration**: Listing `/public_payment_links` collection without knowing a token.
7. **Ledger tampering**: Updating or deleting an existing `/ledger_entries/{entryId}` document.
8. **Audit log deletion**: Admin or user attempting to delete or modify `/audit_logs/{logId}`.
9. **ID poisoning**: Creating `/beneficiaries/a...1500chars...` exceeding 128-character ID limit or invalid characters.
10. **Blanket query scraping on PII**: Listing `/users` or `/kyc_submissions` as a non-admin user.
11. **Terminal transaction state mutation**: Non-admin user modifying a `COMPLETED` transaction's `amount` or `status`.
12. **Fake admin role creation**: Non-admin user writing to `/admins/{uid}` to grant `SUPER_ADMIN`.
