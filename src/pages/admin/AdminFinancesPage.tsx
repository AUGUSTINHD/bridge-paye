import React from 'react';
import { AdminTransactionsAndFinancesPage } from './AdminTransactionsAndFinancesPage.tsx';
import type { LedgerEntry, SystemSettings, TransactionRecord, Wallet } from '../../types/brige.ts';

interface AdminFinancesPageProps {
  transactions: TransactionRecord[];
  wallets: Wallet[];
  ledgerEntries: LedgerEntry[];
  systemSettings?: SystemSettings | null;
  subMode?: 'overview' | 'withdraw';
  onNavigate?: (path: string) => void;
}

export const AdminFinancesPage: React.FC<AdminFinancesPageProps> = (props) => (
  <AdminTransactionsAndFinancesPage {...props} mode="finances" />
);
