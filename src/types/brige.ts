export type KycStatus = 'UNVERIFIED' | 'PENDING' | 'VERIFIED' | 'REJECTED' | 'MORE_INFO';
export type AccountStatus = 'ACTIVE' | 'SUSPENDED' | 'BLOCKED';
export type TransactionType = 'DEPOSIT' | 'TRANSFER' | 'WITHDRAWAL' | 'PAYMENT_LINK' | 'DEBT_REPAYMENT' | 'REFUND';
export type TransactionStatus = 'PENDING' | 'COMPLETED' | 'FAILED' | 'BLOCKED' | 'REFUNDED';
export type DebtStatus = 'PENDING' | 'PARTIAL' | 'PAID' | 'CANCELLED' | 'DISPUTED' | 'OVERDUE';
export type AdminRole = 'SUPER_ADMIN' | 'FINANCE' | 'KYC' | 'SUPPORT' | 'RISK_SECURITY' | 'ANALYST';

export interface UserProfile {
  uid: string;
  firstName: string;
  lastName: string;
  fullName?: string;
  email: string;
  phone?: string;
  country: string;
  currency?: string;
  city?: string;
  birthDate?: string;
  referralCode?: string;
  kycStatus: KycStatus;
  kycLevel: number;
  accountStatus: AccountStatus;
  twoFactorEnabled: boolean;
  riskScore: number;
  photoUrl?: string;
  emailVerified?: boolean;
  phoneVerified?: boolean;
  payCode?: string;
  withdrawalsDisabled?: boolean;
  balanceFrozen?: boolean;
  customDepositFeePercent?: number;
  customDepositFeeEnabled?: boolean;
  customDepositFeeMode?: 'PERCENT' | 'FIXED';
  customDepositFeeFixed?: number;
  customWithdrawalFeePercent?: number;
  customWithdrawalCommissionEnabled?: boolean;
  adminCommissionPercent?: number;
  unverifiedWithdrawalsCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface DepositMethodFeeConfig {
  enabled: boolean;
  mode: 'PERCENT' | 'FIXED';
  percent: number;
  fixed: number;
  providerFeePercent?: number;
}

export type DepositMethodFeeMap = Record<string, DepositMethodFeeConfig>;

export interface PublicPayProfile {
  uid: string;
  displayName: string;
  payCode: string;
  emailHash: string;
  phoneHash?: string;
  country: string;
  primaryCurrency: string;
  updatedAt: string;
}

export interface AuthDirectoryEntry {
  id: string;
  kind: 'EMAIL' | 'PHONE';
  identifierHash: string;
  loginEmail: string;
  uid: string;
  country: string;
  createdAt: string;
  updatedAt: string;
}

export interface Wallet {
  userId: string;
  primaryCurrency: string;
  availableBalance: number;
  pendingBalance: number;
  blockedBalance: number;
  totalSent: number;
  totalReceived: number;
  totalDeposited: number;
  totalWithdrawn: number;
  totalFees: number;
  createdAt: string;
  updatedAt: string;
}

export interface LedgerEntry {
  id: string;
  userId: string;
  transactionId: string;
  reference: string;
  entryType: 'DEBIT' | 'CREDIT';
  accountBucket: 'AVAILABLE' | 'PENDING' | 'BLOCKED' | 'FEES';
  amount: number;
  currency: string;
  balanceBefore: number;
  balanceAfter: number;
  description: string;
  createdAt: string;
}

export interface TransactionRecord {
  id: string;
  reference: string;
  userId: string;
  type: TransactionType;
  amount: number;
  fee: number;
  netAmount: number;
  currency: string;
  targetAmount?: number;
  targetCurrency?: string;
  exchangeRate?: number;
  senderName: string;
  recipientName: string;
  countryFrom?: string;
  countryTo?: string;
  method: string;
  status: TransactionStatus;
  riskScore: number;
  idempotencyKey: string;
  relatedUserId?: string;
  debtDeducted?: number;
  providerFee?: number;
  adminFeeRecipientId?: string;
  commissionRate?: number;
  commissionSource?: string;
  bridgeFeeType?: 'WITHDRAWAL_COMMISSION' | 'DEPOSIT_FEE';
  providerReference?: string;
  fxSource?: string;
  fxRateTimestamp?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Beneficiary {
  id: string;
  userId: string;
  firstName: string;
  lastName: string;
  phone: string;
  country: string;
  currency: string;
  receptionAccount: string;
  channel: string;
  createdAt: string;
}

export interface PaymentLink {
  id: string;
  userId: string;
  sellerName: string;
  token: string;
  reference: string;
  title: string;
  description?: string;
  amount: number;
  currency: string;
  country?: string;
  quantity: number;
  amountMode: 'FIXED' | 'FLEXIBLE';
  feePaidBy?: 'CLIENT' | 'MERCHANT';
  feePercent?: number;
  usageType: 'SINGLE' | 'MULTIPLE';
  status: 'ACTIVE' | 'EXPIRED' | 'COMPLETED' | 'DISABLED';
  clientEmail?: string;
  clientPhone?: string;
  imageUrl?: string;
  expiresAt?: string;
  visits: number;
  clicks: number;
  paymentsCount: number;
  successfulPayments: number;
  failedPayments: number;
  pendingPayments: number;
  totalCollected: number;
  createdAt: string;
  updatedAt: string;
}

export interface PublicPaymentLink {
  token: string;
  linkId: string;
  sellerId: string;
  sellerName: string;
  title: string;
  description?: string;
  amount: number;
  currency: string;
  country?: string;
  quantity: number;
  amountMode: 'FIXED' | 'FLEXIBLE';
  feePaidBy?: 'CLIENT' | 'MERCHANT';
  feePercent?: number;
  usageType: 'SINGLE' | 'MULTIPLE';
  status: 'ACTIVE' | 'EXPIRED' | 'COMPLETED' | 'DISABLED';
  expiresAt?: string;
  paymentsCount?: number;
  totalCollected?: number;
  imageUrl?: string;
  createdAt: string;
}

export interface PaymentLinkPayment {
  id: string;
  linkId: string;
  token: string;
  sellerId: string;
  payerName: string;
  payerEmail?: string;
  amount: number;
  currency: string;
  method: string;
  status: 'PENDING' | 'COMPLETED' | 'FAILED';
  reference: string;
  createdAt: string;
}

export interface DebtRecord {
  id: string;
  userId: string;
  userEmail?: string;
  userName?: string;
  reference: string;
  initialAmount: number;
  paidAmount: number;
  remainingAmount: number;
  currency: string;
  reason: string;
  description?: string;
  dueDate: string;
  status: DebtStatus;
  attachmentName?: string;
  createdByAdminId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DebtPayment {
  id: string;
  debtId: string;
  userId: string;
  amount: number;
  currency: string;
  reference: string;
  note?: string;
  createdAt: string;
}

export interface KycSubmission {
  id: string;
  userId: string;
  userName: string;
  documentType: 'CNI' | 'PASSPORT' | 'PERMIT';
  documentNumber: string;
  country: string;
  selfieAttached: boolean;
  hasFrontPhoto?: boolean;
  hasBackPhoto?: boolean;
  hasSelfiePhoto?: boolean;
  documentFrontName?: string;
  documentBackName?: string;
  selfieName?: string;
  notes?: string;
  status: KycStatus;
  reviewNotes?: string;
  reviewedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export type KycPhotoKind = 'front' | 'back' | 'selfie';

export interface KycPhoto {
  id: KycPhotoKind;
  submissionId: string;
  userId: string;
  label: string;
  mimeType: string;
  dataUrl: string;
  sizeBytes: number;
  createdAt: string;
}

export interface AppNotification {
  id: string;
  userId: string;
  category: 'TRANSACTION' | 'SECURITY' | 'PAYMENT' | 'DEBT' | 'KYC' | 'SYSTEM';
  title: string;
  message: string;
  read: boolean;
  createdAt: string;
}

export interface SupportTicket {
  id: string;
  userId: string;
  userName: string;
  userEmail?: string;
  category: string;
  subject: string;
  message: string;
  attachmentName?: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
  adminReply?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UserSession {
  id: string;
  userId: string;
  deviceName: string;
  browser: string;
  ipAddress?: string;
  country?: string;
  active: boolean;
  lastActiveAt: string;
  createdAt: string;
}

export interface CountryConfig {
  code: string;
  name: string;
  currencyCode: string;
  currencyName: string;
  dialCode: string;
  active: boolean;
  minTransfer: number;
  maxTransfer: number;
  dailyLimit: number;
  monthlyLimit: number;
  minDeposit?: number;
  maxDeposit?: number;
  minWithdrawal?: number;
  maxWithdrawal?: number;
  depositMethods?: string[];
  withdrawalMethods?: string[];
  receiveMethods?: string[];
  sendMethods?: string[];
  allowedCurrencies?: string[];
  depositFeePercent?: number;
  withdrawalFeePercent?: number;
  transferFeePercent?: number;
}

export interface CorridorConfig {
  id: string;
  fromCountry: string;
  toCountry: string;
  fromCurrency: string;
  toCurrency: string;
  exchangeRate: number;
  fixedFee: number;
  percentFee: number;
  minFee: number;
  maxFee: number;
  active: boolean;
  updatedAt: string;
}

export interface RiskAlert {
  id: string;
  userId: string;
  userName?: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  ruleTriggered: string;
  details: string;
  riskScore: number;
  status: 'OPEN' | 'INVESTIGATING' | 'RESOLVED' | 'DISMISSED';
  createdAt: string;
}

export interface AuditLog {
  id: string;
  actorId: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  ipAddress?: string;
  device?: string;
  oldValue?: string;
  newValue?: string;
  reason?: string;
  createdAt: string;
}

export interface AdminMember {
  uid: string;
  email: string;
  name: string;
  role: AdminRole;
  active: boolean;
  feeSharePercent?: number;
  customDepositFeePercent?: number;
  customWithdrawalFeePercent?: number;
  createdAt: string;
}

export interface SystemSettings {
  id: string;
  maintenanceMode: boolean;
  defaultOtpProvider: string;
  defaultPaymentProvider: string;
  autoApproveLowRiskWithdrawalLimit: number;
  withdrawalsGloballyBlocked?: boolean;
  globalWithdrawalBlockedMessage?: string;
  minDepositAmount?: number;
  minWithdrawalAmount?: number;
  withdrawalCommissionEnabled?: boolean;
  depositFeeEnabled?: boolean;
  depositFeeMode?: 'PERCENT' | 'FIXED';
  globalDepositFeeFixed?: number;
  depositMethodFees?: DepositMethodFeeMap;
  depositProviderFeePercent?: number;
  globalDepositFeePercent?: number;
  globalTransferFeePercent?: number;
  globalWithdrawalFeePercent?: number;
  globalPaymentLinkFeePercent?: number;
  adminTreasuryUid?: string;
  updatedAt: string;
}
