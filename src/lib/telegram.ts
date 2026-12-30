import { authFetch } from './firebase.ts';

export type ClientTelegramEventType =
  | 'USER_REGISTERED'
  | 'USER_LOGIN'
  | 'DEPOSIT_COMPLETED'
  | 'WITHDRAWAL_APPROVED'
  | 'WITHDRAWAL_REJECTED'
  | 'WITHDRAWAL_COMPLETED'
  | 'WITHDRAWAL_FAILED'
  | 'TRANSFER_COMPLETED'
  | 'TRANSFER_RECEIVED'
  | 'PAYMENT_LINK_CREATED'
  | 'DEBT_CREATED'
  | 'DEBT_REPAYMENT'
  | 'KYC_SUBMITTED'
  | 'KYC_APPROVED'
  | 'KYC_REJECTED'
  | 'KYC_DECISION'
  | 'SUPPORT_TICKET'
  | 'SYSTEM_ERROR';

/**
 * Fires a non-blocking authenticated event notification to the BRIDGE server
 * so the BRIDGE PAY CONTROL Telegram bot notifies admins and the linked user.
 */
export function notifyTelegramEvent(payload: {
  type: ClientTelegramEventType;
  title: string;
  reference?: string;
  amount?: number;
  currency?: string;
  method?: string;
  status?: string;
  country?: string;
  details?: string;
  dedupKey?: string;
  recipientUserId?: string;
  targetUserId?: string;
  targetUserName?: string;
  targetUserEmail?: string;
}): void {
  void authFetch('/api/telegram/event', {
    method: 'POST',
    body: JSON.stringify(payload),
  }).catch(() => {});
}
