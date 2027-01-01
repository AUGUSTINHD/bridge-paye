import React from 'react';
import { OperationsPages } from './OperationsPages.tsx';
import type { Beneficiary, CorridorConfig, CountryConfig, DebtRecord, TransactionRecord } from '../../types/brige.ts';

interface DepositPageProps {
  beneficiaries: Beneficiary[];
  corridors: CorridorConfig[];
  countries?: CountryConfig[];
  debts?: DebtRecord[];
  transactions?: TransactionRecord[];
  onNavigate: (path: string) => void;
}

export const DepositPage: React.FC<DepositPageProps> = (props) => (
  <OperationsPages mode="deposit" {...props} />
);
