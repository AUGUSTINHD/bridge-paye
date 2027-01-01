import React from 'react';
import { AdminTransactionsAndFinancesPage } from './AdminTransactionsAndFinancesPage.tsx';
import type { LedgerEntry, SystemSettings, TransactionRecord, Wallet } from '../../types/brige.ts';

interface AdminTransactionsPageProps {
  transactions: TransactionRecord[];
  wallets: Wallet[];
  ledgerEntries: LedgerEntry[];
  systemSettings?: SystemSettings | null;
  onNavigate?: (path: string) => void;
}

export const AdminTransactionsPage: React.FC<AdminTransactionsPageProps> = (props) => (
  <AdminTransactionsAndFinancesPage {...props} mode="transactions" />
);
