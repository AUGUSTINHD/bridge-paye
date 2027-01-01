import React from 'react';
import { OperationsPages } from './OperationsPages.tsx';
import type { Beneficiary, CorridorConfig, CountryConfig, DebtRecord, TransactionRecord } from '../../types/brige.ts';

interface SendMoneyPageProps {
  beneficiaries: Beneficiary[];
  corridors: CorridorConfig[];
  countries?: CountryConfig[];
  debts?: DebtRecord[];
  transactions?: TransactionRecord[];
  onNavigate: (path: string) => void;
}

export const SendMoneyPage: React.FC<SendMoneyPageProps> = (props) => (
  <OperationsPages mode="send-money" {...props} />
);
