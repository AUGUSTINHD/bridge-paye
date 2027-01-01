import React from 'react';
import { OperationsPages } from './OperationsPages.tsx';
import type { Beneficiary, CorridorConfig, CountryConfig, DebtRecord, TransactionRecord } from '../../types/brige.ts';

interface WithdrawPageProps {
  beneficiaries: Beneficiary[];
  corridors: CorridorConfig[];
  countries?: CountryConfig[];
  debts?: DebtRecord[];
  transactions?: TransactionRecord[];
  onNavigate: (path: string) => void;
}

export const WithdrawPage: React.FC<WithdrawPageProps> = (props) => (
  <OperationsPages mode="withdraw" {...props} />
);
