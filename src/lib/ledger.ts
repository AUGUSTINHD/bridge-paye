import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  runTransaction,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase.ts';
import {
  DEFAULT_GLOBAL_WITHDRAWAL_BLOCKED_MSG,
  UNVERIFIED_KYC_MAX_WITHDRAWALS,
  calculateAdminWithdrawalSummary,
  countValidWithdrawals,
  resolveP2PRate,
} from './p2p.ts';
import { convertCurrencyAmount, getCurrencyMeta } from './fx.ts';
import { validateMinimumFcfaAmount } from './fees.ts';
import type {
  DebtRecord,
  LedgerEntry,
  PublicPayProfile,
  SystemSettings,
  TransactionRecord,
  UserProfile,
  Wallet,
} from '../types/brige.ts';

function generateId(prefix: string): string {
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  return `${prefix}_${rand}`;
}

export function generateReference(prefix: string): string {
  const rand = Math.random().toString(36).substring(2, 8).toUpperCase();
  const stamp = Date.now().toString().slice(-4);
  return `BRG-${prefix}-${stamp}${rand}`;
}

export async function executeDeposit(params: {
  profile: UserProfile;
  amount: number;
  fee: number;
  providerFee?: number;
  commissionRate?: number;
  commissionSource?: string;
  currency: string;
  method: string;
  providerReference: string;
  idempotencyKey: string;
  adminTreasuryUid?: string;
  systemSettings?: SystemSettings | null;
}): Promise<TransactionRecord> {
  const minCheck = validateMinimumFcfaAmount(
    params.amount,
    params.currency,
    'DEPOSIT',
    params.systemSettings,
  );
  if (!minCheck.valid) {
    throw new Error(minCheck.error || 'Le montant minimum de dépôt est de 500 FCFA.');
  }

  const now = new Date().toISOString();
  const safeIdem = params.idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  const txId = safeIdem ? `tx_dep_${safeIdem}` : generateId('tx');
  const reference = generateReference('DEP');
  // BRIDGE deposit fee (only when explicitly enabled by admin). Aggregator fee is tracked separately and NEVER double-deducted.
  const bridgeFee = Math.min(
    Math.max(0, Math.round(Number(params.amount || 0) * 100) / 100),
    Math.max(0, Math.round(Number(params.fee || 0) * 100) / 100),
  );
  const separateProviderFee = Math.max(
    0,
    Math.round(Number(params.providerFee || 0) * 100) / 100,
  );
  const netAfterBridgeFee = Math.max(0, Math.round((params.amount - bridgeFee) * 100) / 100);

  try {
    const existing = await getDocs(
      query(
        collection(db, 'transactions'),
        where('userId', '==', params.profile.uid),
        where('idempotencyKey', '==', params.idempotencyKey),
        limit(1),
      ),
    );
    if (!existing.empty) {
      return existing.docs[0].data() as TransactionRecord;
    }

    // Fetch open debts prior to runTransaction (client SDK transactions only get by docRef)
    const debtSnap = await getDocs(
      query(collection(db, 'debts'), where('userId', '==', params.profile.uid), limit(50)),
    );
    const openDebtIds = debtSnap.docs
      .map((d) => d.data() as DebtRecord)
      .filter((d) => ['PENDING', 'PARTIAL', 'OVERDUE'].includes(d.status) && d.remainingAmount > 0)
      .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''))
      .map((d) => d.id);

    const treasuryUid =
      params.adminTreasuryUid && params.adminTreasuryUid !== params.profile.uid
        ? params.adminTreasuryUid
        : params.systemSettings?.adminTreasuryUid &&
            params.systemSettings.adminTreasuryUid !== params.profile.uid
          ? params.systemSettings.adminTreasuryUid
          : undefined;

    let createdTx!: TransactionRecord;

    await runTransaction(db, async (transaction) => {
      const txRef = doc(db, 'transactions', txId);
      const existingTxSnap = await transaction.get(txRef);
      if (existingTxSnap.exists()) {
        createdTx = existingTxSnap.data() as TransactionRecord;
        return;
      }

      const walletRef = doc(db, 'wallets', params.profile.uid);
      const walletSnap = await transaction.get(walletRef);
      if (!walletSnap.exists()) {
        throw new Error('Portefeuille introuvable.');
      }
      const wallet = walletSnap.data() as Wallet;

      const treasuryRef = treasuryUid ? doc(db, 'wallets', treasuryUid) : null;
      const depFeeTxId = `tx_dep_fee_${txId}`.slice(0, 128);
      const depFeeTxRef = bridgeFee > 0 && treasuryUid ? doc(db, 'transactions', depFeeTxId) : null;

      const [treasurySnap, depFeeTxSnap] = await Promise.all([
        treasuryRef ? transaction.get(treasuryRef) : Promise.resolve(null),
        depFeeTxRef ? transaction.get(depFeeTxRef) : Promise.resolve(null),
      ]);
      const treasuryWallet = treasurySnap?.exists() ? (treasurySnap.data() as Wallet) : null;

      // Read latest debt snapshots transactionally
      const debtEntries: Array<{ ref: ReturnType<typeof doc>; data: DebtRecord }> = [];
      for (const id of openDebtIds) {
        const dRef = doc(db, 'debts', id);
        const dSnap = await transaction.get(dRef);
        if (dSnap.exists()) {
          const dData = dSnap.data() as DebtRecord;
          if (['PENDING', 'PARTIAL', 'OVERDUE'].includes(dData.status) && dData.remainingAmount > 0) {
            debtEntries.push({ ref: dRef, data: dData });
          }
        }
      }

      let remainingNet = netAfterBridgeFee;
      let totalDebtCut = 0;

      for (const { ref: dRef, data: dData } of debtEntries) {
        if (remainingNet <= 0) break;
        const cut = Math.min(remainingNet, Number(dData.remainingAmount || 0));
        if (cut <= 0) continue;

        const nextPaid = Math.round((Number(dData.paidAmount || 0) + cut) * 100) / 100;
        const nextRemaining = Math.max(
          0,
          Math.round((Number(dData.initialAmount) - nextPaid) * 100) / 100,
        );
        const nextStatus = nextRemaining <= 0 ? 'PAID' : 'PARTIAL';

        transaction.update(dRef, {
          paidAmount: nextPaid,
          remainingAmount: nextRemaining,
          status: nextStatus,
          updatedAt: now,
        });

        const debtPayId = generateId('dpay');
        transaction.set(doc(db, 'debt_payments', debtPayId), {
          id: debtPayId,
          debtId: dData.id,
          userId: params.profile.uid,
          amount: cut,
          currency: dData.currency,
          reference,
          note: `Coupure automatique sur dépôt ${reference} (vers compte administrateur)`,
          createdAt: now,
        });

        totalDebtCut = Math.round((totalDebtCut + cut) * 100) / 100;
        remainingNet = Math.max(0, Math.round((remainingNet - cut) * 100) / 100);
      }

      const finalUserCredit = remainingNet;
      const beforeAvail = Number(wallet.availableBalance || 0);
      const afterAvail = Math.round((beforeAvail + finalUserCredit) * 100) / 100;
      const nextWalletFees = Math.round((Number(wallet.totalFees || 0) + bridgeFee) * 100) / 100;

      createdTx = {
        id: txId,
        reference,
        userId: params.profile.uid,
        type: 'DEPOSIT',
        amount: params.amount,
        fee: bridgeFee,
        netAmount: finalUserCredit,
        currency: params.currency,
        senderName: `${params.profile.firstName} ${params.profile.lastName}`.trim(),
        recipientName: 'Portefeuille BRIDGE',
        countryFrom: params.profile.country,
        countryTo: params.profile.country,
        method: `${params.method} (${params.providerReference})`.slice(0, 64),
        status: 'COMPLETED',
        riskScore: 8,
        idempotencyKey: params.idempotencyKey,
        providerFee: separateProviderFee,
        debtDeducted: totalDebtCut,
        providerReference: params.providerReference.slice(0, 128),
        ...(treasuryUid ? { adminFeeRecipientId: treasuryUid } : {}),
        ...(bridgeFee > 0 && typeof params.commissionRate === 'number'
          ? { commissionRate: params.commissionRate }
          : {}),
        ...(bridgeFee > 0 && params.commissionSource
          ? { commissionSource: params.commissionSource.slice(0, 64) }
          : {}),
        ...(bridgeFee > 0 ? { bridgeFeeType: 'DEPOSIT_FEE' as const } : {}),
        createdAt: now,
        updatedAt: now,
      };

      const creditEntry: LedgerEntry = {
        id: generateId('ldg'),
        userId: params.profile.uid,
        transactionId: txId,
        reference,
        entryType: 'CREDIT',
        accountBucket: 'AVAILABLE',
        amount: finalUserCredit,
        currency: params.currency,
        balanceBefore: beforeAvail,
        balanceAfter: afterAvail,
        description: (
          totalDebtCut > 0
            ? `Dépôt ${params.method} (net après ${bridgeFee > 0 ? `${bridgeFee} frais BRIDGE et ` : ''}${totalDebtCut} ${params.currency} dette coupée)`
            : bridgeFee > 0
              ? `Dépôt ${params.method} (net après ${bridgeFee} ${params.currency} de frais BRIDGE)`
              : `Dépôt automatique confirmé via ${params.method}`
        ).slice(0, 240),
        createdAt: now,
      };

      const feeEntry: LedgerEntry = {
        id: generateId('ldg'),
        userId: params.profile.uid,
        transactionId: txId,
        reference,
        entryType: 'DEBIT',
        accountBucket: 'FEES',
        amount: bridgeFee,
        currency: params.currency,
        balanceBefore: Number(wallet.totalFees || 0),
        balanceAfter: nextWalletFees,
        description: (
          bridgeFee > 0
            ? `Frais BRIDGE dépôt ${reference} (${bridgeFee} ${params.currency})`
            : separateProviderFee > 0
              ? `Frais agrégateur (${separateProviderFee} ${params.currency}) séparés — 0 frais BRIDGE`
              : `Dépôt ${reference} sans frais BRIDGE`
        ).slice(0, 240),
        createdAt: now,
      };

      transaction.update(walletRef, {
        availableBalance: afterAvail,
        totalDeposited: Math.round((Number(wallet.totalDeposited || 0) + finalUserCredit) * 100) / 100,
        totalFees: nextWalletFees,
        updatedAt: now,
      });

      transaction.set(txRef, createdTx);
      transaction.set(doc(db, 'ledger_entries', creditEntry.id), creditEntry);
      transaction.set(doc(db, 'ledger_entries', feeEntry.id), feeEntry);

      // Accumulate all admin treasury credits (BRIDGE deposit fee + debt cut) into a SINGLE atomic wallet update
      let tRunning = treasuryWallet ? Number(treasuryWallet.availableBalance || 0) : 0;
      let tReceived = treasuryWallet ? Number(treasuryWallet.totalReceived || 0) : 0;
      let tFees = treasuryWallet ? Number(treasuryWallet.totalFees || 0) : 0;
      let treasuryTouched = false;

      if (
        bridgeFee > 0 &&
        treasuryRef &&
        treasuryWallet &&
        treasuryUid &&
        depFeeTxRef &&
        !depFeeTxSnap?.exists()
      ) {
        const feeBefore = tRunning;
        tRunning = Math.round((feeBefore + bridgeFee) * 100) / 100;
        tReceived = Math.round((tReceived + bridgeFee) * 100) / 100;
        tFees = Math.round((tFees + bridgeFee) * 100) / 100;
        treasuryTouched = true;

        const adminFeeLedgerId = generateId('ldg');
        transaction.set(doc(db, 'ledger_entries', adminFeeLedgerId), {
          id: adminFeeLedgerId,
          userId: treasuryUid,
          transactionId: depFeeTxId,
          reference: `${reference}-FEE`.slice(0, 64),
          entryType: 'CREDIT',
          accountBucket: 'AVAILABLE',
          amount: bridgeFee,
          currency: params.currency,
          balanceBefore: feeBefore,
          balanceAfter: tRunning,
          description: `Frais BRIDGE dépôt (${params.profile.firstName} ${params.profile.lastName})`.slice(0, 240),
          createdAt: now,
        });

        transaction.set(depFeeTxRef, {
          id: depFeeTxId,
          reference: `${reference}-FEE`.slice(0, 64),
          userId: treasuryUid,
          relatedUserId: params.profile.uid,
          type: 'DEPOSIT',
          amount: bridgeFee,
          fee: 0,
          netAmount: bridgeFee,
          currency: params.currency,
          senderName: `${params.profile.firstName} ${params.profile.lastName}`.trim().slice(0, 120),
          recipientName: 'Revenus Commissions BRIDGE',
          countryFrom: params.profile.country,
          countryTo: params.profile.country,
          method: 'Commission BRIDGE Dépôt',
          status: 'COMPLETED',
          riskScore: 0,
          idempotencyKey: `${params.idempotencyKey}_dep_fee`.slice(0, 128),
          adminFeeRecipientId: treasuryUid,
          ...(typeof params.commissionRate === 'number' ? { commissionRate: params.commissionRate } : {}),
          ...(params.commissionSource ? { commissionSource: params.commissionSource.slice(0, 64) } : {}),
          bridgeFeeType: 'DEPOSIT_FEE',
          providerReference: params.providerReference.slice(0, 128),
          createdAt: now,
          updatedAt: now,
        });
      }

      if (totalDebtCut > 0 && treasuryRef && treasuryWallet && treasuryUid) {
        const debtBefore = tRunning;
        tRunning = Math.round((debtBefore + totalDebtCut) * 100) / 100;
        tReceived = Math.round((tReceived + totalDebtCut) * 100) / 100;
        treasuryTouched = true;

        const adminLedgerId = generateId('ldg');
        transaction.set(doc(db, 'ledger_entries', adminLedgerId), {
          id: adminLedgerId,
          userId: treasuryUid,
          transactionId: txId,
          reference,
          entryType: 'CREDIT',
          accountBucket: 'AVAILABLE',
          amount: totalDebtCut,
          currency: params.currency,
          balanceBefore: debtBefore,
          balanceAfter: tRunning,
          description: `Recouvrement dette auto (${params.profile.firstName} ${params.profile.lastName})`.slice(0, 240),
          createdAt: now,
        });

        const adminTxId = generateId('tx');
        transaction.set(doc(db, 'transactions', adminTxId), {
          id: adminTxId,
          reference: `${reference}-DBT`.slice(0, 64),
          userId: treasuryUid,
          relatedUserId: params.profile.uid,
          type: 'DEBT_REPAYMENT',
          amount: totalDebtCut,
          fee: 0,
          netAmount: totalDebtCut,
          currency: params.currency,
          senderName: `${params.profile.firstName} ${params.profile.lastName}`.trim().slice(0, 120),
          recipientName: 'Compte Administrateur BRIDGE',
          countryFrom: params.profile.country,
          countryTo: params.profile.country,
          method: 'Coupure dette automatique',
          status: 'COMPLETED',
          riskScore: 0,
          idempotencyKey: `${params.idempotencyKey}_admin_debt`.slice(0, 128),
          createdAt: now,
          updatedAt: now,
        });

        const adminNotifId = generateId('ntf');
        transaction.set(doc(db, 'notifications', adminNotifId), {
          id: adminNotifId,
          userId: treasuryUid,
          category: 'DEBT',
          title: 'Dette client recouvrée automatiquement',
          message: `${totalDebtCut} ${params.currency} prélevés sur le dépôt de ${params.profile.firstName} ${params.profile.lastName} et crédités sur votre compte.`.slice(0, 400),
          read: false,
          createdAt: now,
        });
      }

      if (treasuryTouched && treasuryRef && treasuryWallet) {
        transaction.update(treasuryRef, {
          availableBalance: tRunning,
          totalReceived: tReceived,
          totalFees: tFees,
          updatedAt: now,
        });
      }

      const notifId = generateId('ntf');
      transaction.set(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: params.profile.uid,
        category: 'TRANSACTION',
        title: totalDebtCut > 0 ? 'Dépôt crédité (dette déduite)' : 'Dépôt crédité automatiquement',
        message: (
          totalDebtCut > 0
            ? `Dépôt ${params.amount} ${params.currency} confirmé : ${bridgeFee > 0 ? `${bridgeFee} frais BRIDGE, ` : ''}${totalDebtCut} dette coupée, ${finalUserCredit} ${params.currency} crédités.`
            : bridgeFee > 0
              ? `Votre dépôt de ${params.amount} ${params.currency} a été confirmé (${bridgeFee} ${params.currency} de frais BRIDGE, ${finalUserCredit} ${params.currency} crédités).`
              : `Votre dépôt de ${params.amount} ${params.currency} a été confirmé et crédité automatiquement sur votre portefeuille.`
        ).slice(0, 400),
        read: false,
        createdAt: now,
      });
    });

    return createdTx;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'wallets/transactions');
  }
}

export async function executeP2PTransfer(params: {
  senderProfile: UserProfile;
  recipient: PublicPayProfile;
  amount: number;
  feePercent: number;
  currency: string;
  exchangeRate?: number;
  targetAmount?: number;
  fxSource?: string;
  fxRateTimestamp?: string;
  methodLabel?: string;
  adminTreasuryUid?: string;
  idempotencyKey: string;
}): Promise<TransactionRecord> {
  if (params.senderProfile.accountStatus !== 'ACTIVE') {
    throw new Error('Votre compte est temporairement suspendu ou bloqué.');
  }
  if (params.senderProfile.balanceFrozen) {
    throw new Error('Votre solde est actuellement gelé par l’administration.');
  }
  if (params.recipient.uid === params.senderProfile.uid) {
    throw new Error('Vous ne pouvez pas effectuer un transfert vers votre propre compte.');
  }
  if (params.amount <= 0) {
    throw new Error('Montant invalide.');
  }

  const now = new Date().toISOString();
  const senderTxId = generateId('tx');
  const recipientTxId = generateId('tx');
  const reference = generateReference('P2P');
  const srcMeta = getCurrencyMeta(params.currency);
  const recipientCurrency = (params.recipient.primaryCurrency || params.currency).toUpperCase();
  const destMeta = getCurrencyMeta(recipientCurrency);
  const roundForCurrency = (val: number, decimals: 0 | 2) =>
    decimals === 0 ? Math.round(val) : Math.round(val * 100) / 100;

  // Fees are borne by the platform: 0 charged to the sender
  const fee = 0;
  const totalDebit = roundForCurrency(params.amount, srcMeta.decimals);
  const fallbackRate = resolveP2PRate(params.currency, recipientCurrency);
  const resolvedRate =
    typeof params.exchangeRate === 'number' &&
    Number.isFinite(params.exchangeRate) &&
    params.exchangeRate > 0
      ? params.exchangeRate
      : fallbackRate;
  const conversion = convertCurrencyAmount(
    totalDebit,
    params.currency,
    recipientCurrency,
    undefined,
    resolvedRate,
  );
  const rate = conversion.exchangeRate;
  const creditedToRecipient =
    typeof params.targetAmount === 'number' &&
    Number.isFinite(params.targetAmount) &&
    params.targetAmount > 0
      ? roundForCurrency(params.targetAmount, destMeta.decimals)
      : conversion.convertedAmount;
  const fxSource = (params.fxSource || 'BRIDGE_MARKET_FX').slice(0, 64);
  const fxRateTimestamp = (params.fxRateTimestamp || now).slice(0, 64);
  const treasuryUid = undefined;

  try {
    let createdTx!: TransactionRecord;

    await runTransaction(db, async (transaction) => {
      const senderWalletRef = doc(db, 'wallets', params.senderProfile.uid);
      const recipientWalletRef = doc(db, 'wallets', params.recipient.uid);
      const treasuryWalletRef = treasuryUid ? doc(db, 'wallets', treasuryUid) : null;

      const senderSnap = await transaction.get(senderWalletRef);
      const recipientSnap = await transaction.get(recipientWalletRef);
      const treasurySnap = treasuryWalletRef ? await transaction.get(treasuryWalletRef) : null;

      if (!senderSnap.exists()) {
        throw new Error('Votre portefeuille BRIDGE est introuvable.');
      }
      if (!recipientSnap.exists()) {
        throw new Error('Le portefeuille du destinataire BRIDGE est introuvable.');
      }

      const senderWallet = senderSnap.data() as Wallet;
      const recipientWallet = recipientSnap.data() as Wallet;
      const beforeSenderAvail = Number(senderWallet.availableBalance || 0);
      if (beforeSenderAvail < totalDebit) {
        throw new Error('Solde disponible insuffisant pour couvrir le transfert P2P et les frais.');
      }

      const afterSenderAvail = roundForCurrency(beforeSenderAvail - totalDebit, srcMeta.decimals);
      const beforeRecipientAvail = Number(recipientWallet.availableBalance || 0);
      const afterRecipientAvail = roundForCurrency(
        beforeRecipientAvail + creditedToRecipient,
        destMeta.decimals,
      );

      const senderFullName = `${params.senderProfile.firstName} ${params.senderProfile.lastName}`.trim();
      const methodName = (params.methodLabel || `BRIDGE P2P (${params.recipient.payCode})`).slice(0, 64);

      createdTx = {
        id: senderTxId,
        reference,
        userId: params.senderProfile.uid,
        relatedUserId: params.recipient.uid,
        type: 'TRANSFER',
        amount: totalDebit,
        fee,
        netAmount: totalDebit,
        currency: params.currency.toUpperCase(),
        targetAmount: creditedToRecipient,
        targetCurrency: recipientCurrency,
        exchangeRate: rate,
        fxSource,
        fxRateTimestamp,
        senderName: senderFullName,
        recipientName: params.recipient.displayName,
        countryFrom: params.senderProfile.country,
        countryTo: params.recipient.country,
        method: methodName,
        status: 'COMPLETED',
        riskScore: 5,
        idempotencyKey: params.idempotencyKey,
        ...(treasuryUid ? { adminFeeRecipientId: treasuryUid } : {}),
        createdAt: now,
        updatedAt: now,
      };

      const recipientTx: TransactionRecord = {
        id: recipientTxId,
        reference: `${reference}-IN`,
        userId: params.recipient.uid,
        relatedUserId: params.senderProfile.uid,
        type: 'TRANSFER',
        amount: creditedToRecipient,
        fee: 0,
        netAmount: creditedToRecipient,
        currency: recipientCurrency,
        targetAmount: totalDebit,
        targetCurrency: params.currency.toUpperCase(),
        exchangeRate: rate,
        fxSource,
        fxRateTimestamp,
        senderName: senderFullName,
        recipientName: params.recipient.displayName,
        countryFrom: params.senderProfile.country,
        countryTo: params.recipient.country,
        method: 'BRIDGE P2P Réception',
        status: 'COMPLETED',
        riskScore: 5,
        idempotencyKey: `${params.idempotencyKey}_in`,
        createdAt: now,
        updatedAt: now,
      };

      transaction.update(senderWalletRef, {
        availableBalance: afterSenderAvail,
        totalSent: Math.round((Number(senderWallet.totalSent || 0) + params.amount) * 100) / 100,
        totalFees: Math.round((Number(senderWallet.totalFees || 0) + fee) * 100) / 100,
        updatedAt: now,
      });

      transaction.update(recipientWalletRef, {
        availableBalance: afterRecipientAvail,
        totalReceived:
          Math.round((Number(recipientWallet.totalReceived || 0) + creditedToRecipient) * 100) / 100,
        updatedAt: now,
      });

      const senderDebitEntry: LedgerEntry = {
        id: generateId('ldg'),
        userId: params.senderProfile.uid,
        transactionId: senderTxId,
        reference,
        entryType: 'DEBIT',
        accountBucket: 'AVAILABLE',
        amount: params.amount,
        currency: params.currency,
        balanceBefore: beforeSenderAvail,
        balanceAfter: Math.round((beforeSenderAvail - params.amount) * 100) / 100,
        description: `Transfert P2P BRIDGE vers ${params.recipient.displayName}`,
        createdAt: now,
      };

      const recipientCreditEntry: LedgerEntry = {
        id: generateId('ldg'),
        userId: params.recipient.uid,
        transactionId: recipientTxId,
        reference: `${reference}-IN`,
        entryType: 'CREDIT',
        accountBucket: 'AVAILABLE',
        amount: creditedToRecipient,
        currency: recipientCurrency,
        balanceBefore: beforeRecipientAvail,
        balanceAfter: afterRecipientAvail,
        description: `Reçu BRIDGE de ${senderFullName}`,
        createdAt: now,
      };

      transaction.set(doc(db, 'transactions', senderTxId), createdTx);
      transaction.set(doc(db, 'transactions', recipientTxId), recipientTx);
      transaction.set(doc(db, 'ledger_entries', senderDebitEntry.id), senderDebitEntry);
      transaction.set(doc(db, 'ledger_entries', recipientCreditEntry.id), recipientCreditEntry);

      if (fee > 0) {
        const senderFeeEntry: LedgerEntry = {
          id: generateId('ldg'),
          userId: params.senderProfile.uid,
          transactionId: senderTxId,
          reference,
          entryType: 'DEBIT',
          accountBucket: 'FEES',
          amount: fee,
          currency: params.currency,
          balanceBefore: Math.round((beforeSenderAvail - params.amount) * 100) / 100,
          balanceAfter: afterSenderAvail,
          description: `Frais P2P BRIDGE ${reference}`,
          createdAt: now,
        };
        transaction.set(doc(db, 'ledger_entries', senderFeeEntry.id), senderFeeEntry);

        if (treasuryWalletRef && treasurySnap?.exists() && treasuryUid) {
          const tWallet = treasurySnap.data() as Wallet;
          const tBefore = Number(tWallet.availableBalance || 0);
          const tAfter = Math.round((tBefore + fee) * 100) / 100;
          transaction.update(treasuryWalletRef, {
            availableBalance: tAfter,
            totalReceived: Math.round((Number(tWallet.totalReceived || 0) + fee) * 100) / 100,
            updatedAt: now,
          });
          const tLedgerId = generateId('ldg');
          transaction.set(doc(db, 'ledger_entries', tLedgerId), {
            id: tLedgerId,
            userId: treasuryUid,
            transactionId: senderTxId,
            reference,
            entryType: 'CREDIT',
            accountBucket: 'AVAILABLE',
            amount: fee,
            currency: params.currency,
            balanceBefore: tBefore,
            balanceAfter: tAfter,
            description: `Frais transfert P2P ${reference}`,
            createdAt: now,
          });
        }
      }

      const senderNotifId = generateId('ntf');
      transaction.set(doc(db, 'notifications', senderNotifId), {
        id: senderNotifId,
        userId: params.senderProfile.uid,
        category: 'TRANSACTION',
        title: 'Transfert BRIDGE envoyé',
        message: `Vous avez envoyé ${params.amount} ${params.currency} à ${params.recipient.displayName} (${reference}).`,
        read: false,
        createdAt: now,
      });

      const recipientNotifId = generateId('ntf');
      transaction.set(doc(db, 'notifications', recipientNotifId), {
        id: recipientNotifId,
        userId: params.recipient.uid,
        category: 'TRANSACTION',
        title: 'Argent reçu sur BRIDGE',
        message: `Vous avez reçu ${creditedToRecipient} ${recipientCurrency} de ${senderFullName} (${reference}).`,
        read: false,
        createdAt: now,
      });
    });

    return createdTx;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'wallets/transactions');
  }
}

export async function executeTransfer(params: {
  profile: UserProfile;
  amount: number;
  fee: number;
  providerFee?: number;
  currency: string;
  targetAmount: number;
  targetCurrency: string;
  exchangeRate: number;
  fxSource?: string;
  fxRateTimestamp?: string;
  recipientName: string;
  countryTo: string;
  method: string;
  riskScore: number;
  providerReference?: string;
  idempotencyKey: string;
}): Promise<TransactionRecord> {
  if (params.profile.accountStatus !== 'ACTIVE') {
    throw new Error('Votre compte est temporairement suspendu ou bloqué.');
  }
  if (params.profile.balanceFrozen) {
    throw new Error('Votre solde est actuellement gelé par l’administration.');
  }

  const now = new Date().toISOString();
  const txId = generateId('tx');
  const reference = generateReference('TRF');
  const srcMeta = getCurrencyMeta(params.currency);
  const destMeta = getCurrencyMeta(params.targetCurrency);
  const roundForCurrency = (val: number, decimals: 0 | 2) =>
    decimals === 0 ? Math.round(val) : Math.round(val * 100) / 100;
  // Fees are borne by the platform: sender is only debited the transfer amount
  const absorbedFee = Math.max(0, roundForCurrency(Number(params.providerFee ?? params.fee ?? 0), srcMeta.decimals));
  const clientFee = 0;
  const totalDebit = roundForCurrency(params.amount, srcMeta.decimals);
  const cleanTargetAmount = roundForCurrency(params.targetAmount, destMeta.decimals);
  const fxSource = (params.fxSource || 'BRIDGE_MARKET_FX').slice(0, 64);
  const fxRateTimestamp = (params.fxRateTimestamp || now).slice(0, 64);

  try {
    const existing = await getDocs(
      query(
        collection(db, 'transactions'),
        where('userId', '==', params.profile.uid),
        where('idempotencyKey', '==', params.idempotencyKey),
        limit(1),
      ),
    );
    if (!existing.empty) {
      return existing.docs[0].data() as TransactionRecord;
    }

    let createdTx!: TransactionRecord;

    await runTransaction(db, async (transaction) => {
      const walletRef = doc(db, 'wallets', params.profile.uid);
      const walletSnap = await transaction.get(walletRef);
      if (!walletSnap.exists()) {
        throw new Error('Portefeuille introuvable.');
      }
      const wallet = walletSnap.data() as Wallet;
      const beforeAvail = Number(wallet.availableBalance || 0);
      if (beforeAvail < totalDebit) {
        throw new Error('Solde disponible insuffisant pour couvrir le montant et les frais.');
      }

      const afterAvail = roundForCurrency(beforeAvail - totalDebit, srcMeta.decimals);

      createdTx = {
        id: txId,
        reference,
        userId: params.profile.uid,
        type: 'TRANSFER',
        amount: totalDebit,
        fee: clientFee,
        netAmount: totalDebit,
        currency: params.currency.toUpperCase(),
        targetAmount: cleanTargetAmount,
        targetCurrency: params.targetCurrency.toUpperCase(),
        exchangeRate: params.exchangeRate,
        fxSource,
        fxRateTimestamp,
        senderName: `${params.profile.firstName} ${params.profile.lastName}`.trim(),
        recipientName: params.recipientName,
        countryFrom: params.profile.country,
        countryTo: params.countryTo,
        method: (params.providerReference
          ? `${params.method} (${params.providerReference})`
          : params.method
        ).slice(0, 64),
        status: 'COMPLETED',
        riskScore: params.riskScore,
        idempotencyKey: params.idempotencyKey,
        ...(absorbedFee > 0 ? { providerFee: absorbedFee } : {}),
        createdAt: now,
        updatedAt: now,
      };

      const debitPrincipal: LedgerEntry = {
        id: generateId('ldg'),
        userId: params.profile.uid,
        transactionId: txId,
        reference,
        entryType: 'DEBIT',
        accountBucket: 'AVAILABLE',
        amount: params.amount,
        currency: params.currency,
        balanceBefore: beforeAvail,
        balanceAfter: Math.round((beforeAvail - params.amount) * 100) / 100,
        description: `Transfert vers ${params.recipientName} (${params.countryTo})`,
        createdAt: now,
      };

      const debitFee: LedgerEntry = {
        id: generateId('ldg'),
        userId: params.profile.uid,
        transactionId: txId,
        reference,
        entryType: 'DEBIT',
        accountBucket: 'FEES',
        amount: 0,
        currency: params.currency,
        balanceBefore: wallet.totalFees,
        balanceAfter: wallet.totalFees,
        description:
          absorbedFee > 0
            ? `Frais de transfert (${absorbedFee} ${params.currency}) pris en charge par BRIDGE`
            : `Transfert ${reference} sans frais client`,
        createdAt: now,
      };

      transaction.update(walletRef, {
        availableBalance: afterAvail,
        totalSent: Math.round((wallet.totalSent + params.amount) * 100) / 100,
        totalFees: wallet.totalFees,
        updatedAt: now,
      });

      transaction.set(doc(db, 'transactions', txId), createdTx);
      transaction.set(doc(db, 'ledger_entries', debitPrincipal.id), debitPrincipal);
      transaction.set(doc(db, 'ledger_entries', debitFee.id), debitFee);

      const notifId = generateId('ntf');
      transaction.set(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: params.profile.uid,
        category: 'TRANSACTION',
        title: 'Transfert exécuté',
        message: `Transfert de ${params.amount} ${params.currency} vers ${params.recipientName} (${reference}) confirmé.`,
        read: false,
        createdAt: now,
      });
    });

    return createdTx;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'wallets/transactions');
  }
}

export async function executeWithdrawal(params: {
  profile: UserProfile;
  systemSettings?: SystemSettings | null;
  amount: number;
  fee: number;
  providerFee?: number;
  currency: string;
  recipientName: string;
  method: string;
  riskScore: number;
  requiresManualReview: boolean;
  providerReference?: string;
  idempotencyKey: string;
}): Promise<TransactionRecord> {
  if (params.systemSettings?.withdrawalsGloballyBlocked) {
    throw new Error(
      params.systemSettings.globalWithdrawalBlockedMessage ||
        DEFAULT_GLOBAL_WITHDRAWAL_BLOCKED_MSG,
    );
  }
  if (params.profile.accountStatus !== 'ACTIVE') {
    throw new Error('Votre compte est suspendu ou bloqué : retraits impossibles.');
  }
  if (params.profile.balanceFrozen) {
    throw new Error('Votre solde est gelé : vous ne pouvez pas effectuer de retrait avant le dégel.');
  }
  if (params.profile.withdrawalsDisabled) {
    throw new Error('Les retraits ont été désactivés sur votre compte par l’administration.');
  }

  const now = new Date().toISOString();
  const txId = generateId('tx');
  const reference = generateReference('WDR');
  const totalDebit = Math.round(params.amount * 100) / 100;
  // Fees are borne by the platform: client receives 100% of requested withdrawal
  const absorbedFee = Math.max(0, Math.round(Number(params.providerFee ?? params.fee ?? 0) * 100) / 100);
  const clientFee = 0;
  const netPayout = totalDebit;
  const treasuryUid = undefined;

  try {
    // Check idempotency and historical withdrawal count before transaction
    const existingSnap = await getDocs(
      query(collection(db, 'transactions'), where('userId', '==', params.profile.uid), limit(200)),
    );
    const userTxs = existingSnap.docs.map((d) => d.data() as TransactionRecord);
    const existingByIdem = userTxs.find((t) => t.idempotencyKey === params.idempotencyKey);
    if (existingByIdem) {
      return existingByIdem;
    }
    const historicalWithdrawalCount = countValidWithdrawals(userTxs);

    let createdTx!: TransactionRecord;

    await runTransaction(db, async (transaction) => {
      const walletRef = doc(db, 'wallets', params.profile.uid);
      const userRef = doc(db, 'users', params.profile.uid);
      const treasuryRef = treasuryUid ? doc(db, 'wallets', treasuryUid) : null;

      const walletSnap = await transaction.get(walletRef);
      const userSnap = await transaction.get(userRef);
      const treasurySnap = treasuryRef ? await transaction.get(treasuryRef) : null;

      if (!walletSnap.exists()) {
        throw new Error('Portefeuille introuvable.');
      }

      const freshProfile = userSnap.exists() ? (userSnap.data() as UserProfile) : params.profile;
      if (freshProfile.accountStatus !== 'ACTIVE') {
        throw new Error('Votre compte est suspendu ou bloqué : retraits impossibles.');
      }
      if (freshProfile.balanceFrozen) {
        throw new Error('Votre solde est gelé : vous ne pouvez pas effectuer de retrait avant le dégel.');
      }
      if (freshProfile.withdrawalsDisabled) {
        throw new Error('Les retraits ont été désactivés sur votre compte par l’administration.');
      }

      let nextUnverifiedCount: number | null = null;
      if (freshProfile.kycStatus !== 'VERIFIED') {
        const usedCount = Math.max(
          historicalWithdrawalCount,
          Number(freshProfile.unverifiedWithdrawalsCount || 0),
        );
        if (usedCount >= UNVERIFIED_KYC_MAX_WITHDRAWALS) {
          throw new Error(
            `Limite atteinte : sans vérification KYC confirmée, vous avez droit à un maximum de ${UNVERIFIED_KYC_MAX_WITHDRAWALS} retraits sur votre compte. Veuillez soumettre et faire valider votre KYC.`,
          );
        }
        nextUnverifiedCount = usedCount + 1;
      }

      const wallet = walletSnap.data() as Wallet;
      const beforeAvail = Number(wallet.availableBalance || 0);
      if (beforeAvail < totalDebit) {
        throw new Error('Solde disponible insuffisant pour ce retrait.');
      }

      if (nextUnverifiedCount !== null && userSnap.exists()) {
        transaction.update(userRef, {
          unverifiedWithdrawalsCount: nextUnverifiedCount,
          updatedAt: now,
        });
      }

      const afterAvail = Math.round((beforeAvail - totalDebit) * 100) / 100;
      const nextPending = params.requiresManualReview
        ? Math.round((wallet.pendingBalance + netPayout) * 100) / 100
        : wallet.pendingBalance;

      createdTx = {
        id: txId,
        reference,
        userId: params.profile.uid,
        type: 'WITHDRAWAL',
        amount: params.amount,
        fee: clientFee,
        netAmount: netPayout,
        currency: params.currency,
        senderName: `${params.profile.firstName} ${params.profile.lastName}`.trim(),
        recipientName: params.recipientName,
        countryFrom: params.profile.country,
        countryTo: params.profile.country,
        method: (params.providerReference
          ? `${params.method} (${params.providerReference})`
          : params.method
        ).slice(0, 64),
        status: params.requiresManualReview ? 'PENDING' : 'COMPLETED',
        riskScore: params.riskScore,
        idempotencyKey: params.idempotencyKey,
        ...(absorbedFee > 0 ? { providerFee: absorbedFee } : {}),
        createdAt: now,
        updatedAt: now,
      };

      const debitEntry: LedgerEntry = {
        id: generateId('ldg'),
        userId: params.profile.uid,
        transactionId: txId,
        reference,
        entryType: 'DEBIT',
        accountBucket: params.requiresManualReview ? 'PENDING' : 'AVAILABLE',
        amount: totalDebit,
        currency: params.currency,
        balanceBefore: beforeAvail,
        balanceAfter: afterAvail,
        description: `Retrait via ${params.method} (${params.requiresManualReview ? 'Validation admin' : 'Auto-validé'})`,
        createdAt: now,
      };

      transaction.update(walletRef, {
        availableBalance: afterAvail,
        pendingBalance: nextPending,
        totalWithdrawn: params.requiresManualReview
          ? wallet.totalWithdrawn
          : Math.round((wallet.totalWithdrawn + netPayout) * 100) / 100,
        totalFees: wallet.totalFees,
        updatedAt: now,
      });

      transaction.set(doc(db, 'transactions', txId), createdTx);
      transaction.set(doc(db, 'ledger_entries', debitEntry.id), debitEntry);

      // Fees are borne by the platform; no fee is deducted from the client or credited to admin treasury
      if (clientFee > 0 && treasuryRef && treasurySnap?.exists() && treasuryUid) {
        const tWallet = treasurySnap.data() as Wallet;
        const tBefore = Number(tWallet.availableBalance || 0);
        const tAfter = Math.round((tBefore + clientFee) * 100) / 100;

        transaction.update(treasuryRef, {
          availableBalance: tAfter,
          totalReceived: Math.round((Number(tWallet.totalReceived || 0) + clientFee) * 100) / 100,
          updatedAt: now,
        });

        const adminLedgerId = generateId('ldg');
        transaction.set(doc(db, 'ledger_entries', adminLedgerId), {
          id: adminLedgerId,
          userId: treasuryUid,
          transactionId: txId,
          reference,
          entryType: 'CREDIT',
          accountBucket: 'AVAILABLE',
          amount: clientFee,
          currency: params.currency,
          balanceBefore: tBefore,
          balanceAfter: tAfter,
          description: `Frais retrait client (${params.profile.firstName} ${params.profile.lastName})`,
          createdAt: now,
        });

        const adminTxId = generateId('tx');
        transaction.set(doc(db, 'transactions', adminTxId), {
          id: adminTxId,
          reference: `${reference}-FEE`,
          userId: treasuryUid,
          relatedUserId: params.profile.uid,
          type: 'DEPOSIT',
          amount: clientFee,
          fee: 0,
          netAmount: clientFee,
          currency: params.currency,
          senderName: `${params.profile.firstName} ${params.profile.lastName}`.trim(),
          recipientName: 'Commission Admin Retrait',
          countryFrom: params.profile.country,
          countryTo: params.profile.country,
          method: 'Frais retrait automatique',
          status: 'COMPLETED',
          riskScore: 0,
          idempotencyKey: `${params.idempotencyKey}_admin_fee`,
          createdAt: now,
          updatedAt: now,
        });
      }

      const notifId = generateId('ntf');
      transaction.set(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: params.profile.uid,
        category: 'TRANSACTION',
        title: params.requiresManualReview ? 'Retrait en attente de validation' : 'Retrait effectué',
        message: `Retrait de ${params.amount} ${params.currency} (frais pris en charge par BRIDGE, net versé ${netPayout} ${params.currency}, réf. ${reference}).`,
        read: false,
        createdAt: now,
      });
    });

    return createdTx;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'wallets/transactions');
  }
}

export async function reserveWithdrawal(params: {
  profile: UserProfile;
  systemSettings?: SystemSettings | null;
  amount: number;
  fee: number;
  providerFee?: number;
  commissionRate?: number;
  commissionSource?: string;
  adminTreasuryUid?: string;
  currency: string;
  recipientName: string;
  method: string;
  riskScore: number;
  reference?: string;
  providerReference?: string;
  requiresManualReview?: boolean;
  idempotencyKey: string;
}): Promise<TransactionRecord> {
  if (params.systemSettings?.withdrawalsGloballyBlocked) {
    throw new Error(
      params.systemSettings.globalWithdrawalBlockedMessage ||
        DEFAULT_GLOBAL_WITHDRAWAL_BLOCKED_MSG,
    );
  }
  if (params.profile.accountStatus !== 'ACTIVE') {
    throw new Error('Votre compte est suspendu ou bloqué : retraits impossibles.');
  }
  if (params.profile.balanceFrozen) {
    throw new Error('Votre solde est gelé : vous ne pouvez pas effectuer de retrait avant le dégel.');
  }
  if (params.profile.withdrawalsDisabled) {
    throw new Error('Les retraits ont été désactivés sur votre compte par l’administration.');
  }

  const totalDebit = Math.round(Number(params.amount || 0) * 100) / 100;
  const minCheck = validateMinimumFcfaAmount(
    totalDebit,
    params.currency,
    'WITHDRAWAL',
    params.systemSettings,
  );
  if (!minCheck.valid) {
    throw new Error(minCheck.error || 'Le montant minimum de retrait est de 500 FCFA.');
  }

  const cleanFee = Math.min(totalDebit, Math.max(0, Math.round(Number(params.fee || 0) * 100) / 100));
  const separateProviderFee = Math.max(0, Math.round(Number(params.providerFee || 0) * 100) / 100);
  const netPayout = Math.max(0, Math.round((totalDebit - cleanFee) * 100) / 100);
  if (netPayout <= 0) {
    throw new Error('Le montant net à transférer doit être supérieur à zéro.');
  }

  const now = new Date().toISOString();
  const safeIdem = params.idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  const txId = safeIdem ? `tx_wdr_${safeIdem}` : generateId('tx');
  const reference = (params.reference || generateReference('WDR')).slice(0, 64);
  const resolvedTreasury = params.adminTreasuryUid || params.systemSettings?.adminTreasuryUid;
  const treasuryUid =
    cleanFee > 0 && resolvedTreasury && resolvedTreasury !== params.profile.uid
      ? resolvedTreasury
      : undefined;

  try {
    const existingSnap = await getDocs(
      query(collection(db, 'transactions'), where('userId', '==', params.profile.uid), limit(200)),
    );
    const userTxs = existingSnap.docs.map((d) => d.data() as TransactionRecord);
    const existingByIdem = userTxs.find((t) => t.idempotencyKey === params.idempotencyKey);
    if (existingByIdem) {
      return existingByIdem;
    }
    const historicalWithdrawalCount = countValidWithdrawals(userTxs);

    let createdTx!: TransactionRecord;

    await runTransaction(db, async (transaction) => {
      const txRef = doc(db, 'transactions', txId);
      const existingTxSnap = await transaction.get(txRef);
      if (existingTxSnap.exists()) {
        createdTx = existingTxSnap.data() as TransactionRecord;
        return;
      }

      const walletRef = doc(db, 'wallets', params.profile.uid);
      const userRef = doc(db, 'users', params.profile.uid);
      const [walletSnap, userSnap] = await Promise.all([
        transaction.get(walletRef),
        transaction.get(userRef),
      ]);

      if (!walletSnap.exists()) {
        throw new Error('Portefeuille introuvable.');
      }

      const freshProfile = userSnap.exists() ? (userSnap.data() as UserProfile) : params.profile;
      if (freshProfile.accountStatus !== 'ACTIVE') {
        throw new Error('Votre compte est suspendu ou bloqué : retraits impossibles.');
      }
      if (freshProfile.balanceFrozen) {
        throw new Error('Votre solde est gelé : vous ne pouvez pas effectuer de retrait avant le dégel.');
      }
      if (freshProfile.withdrawalsDisabled) {
        throw new Error('Les retraits ont été désactivés sur votre compte par l’administration.');
      }

      if (freshProfile.kycStatus !== 'VERIFIED') {
        const usedCount = Math.max(
          historicalWithdrawalCount,
          Number(freshProfile.unverifiedWithdrawalsCount || 0),
        );
        if (usedCount >= UNVERIFIED_KYC_MAX_WITHDRAWALS) {
          throw new Error(
            `Limite atteinte : sans vérification KYC confirmée, vous avez droit à un maximum de ${UNVERIFIED_KYC_MAX_WITHDRAWALS} retraits sur votre compte. Veuillez soumettre et faire valider votre KYC.`,
          );
        }
      }

      const wallet = walletSnap.data() as Wallet;
      const beforeAvail = Number(wallet.availableBalance || 0);
      if (beforeAvail < totalDebit) {
        throw new Error('Solde disponible insuffisant pour effectuer ce retrait.');
      }

      const afterAvail = Math.round((beforeAvail - totalDebit) * 100) / 100;
      const nextPending = Math.round((Number(wallet.pendingBalance || 0) + totalDebit) * 100) / 100;

      createdTx = {
        id: txId,
        reference,
        userId: params.profile.uid,
        type: 'WITHDRAWAL',
        amount: totalDebit,
        fee: cleanFee,
        netAmount: netPayout,
        currency: params.currency.slice(0, 8),
        senderName: `${params.profile.firstName} ${params.profile.lastName}`.trim().slice(0, 120),
        recipientName: params.recipientName.slice(0, 120),
        countryFrom: params.profile.country.slice(0, 8),
        countryTo: params.profile.country.slice(0, 8),
        method: (params.providerReference
          ? `${params.method} (${params.providerReference})`
          : params.method
        ).slice(0, 64),
        status: 'PENDING',
        riskScore: Math.min(100, Math.max(0, Number(params.riskScore || 0))),
        idempotencyKey: params.idempotencyKey.slice(0, 128),
        ...(separateProviderFee > 0 ? { providerFee: separateProviderFee } : {}),
        ...(treasuryUid ? { adminFeeRecipientId: treasuryUid } : {}),
        ...(cleanFee > 0 && typeof params.commissionRate === 'number'
          ? { commissionRate: params.commissionRate }
          : {}),
        ...(cleanFee > 0 && params.commissionSource
          ? { commissionSource: params.commissionSource.slice(0, 64) }
          : {}),
        ...(cleanFee > 0 ? { bridgeFeeType: 'WITHDRAWAL_COMMISSION' as const } : {}),
        ...(params.providerReference ? { providerReference: params.providerReference.slice(0, 128) } : {}),
        createdAt: now,
        updatedAt: now,
      };

      const reserveEntry: LedgerEntry = {
        id: generateId('ldg'),
        userId: params.profile.uid,
        transactionId: txId,
        reference,
        entryType: 'DEBIT',
        accountBucket: 'PENDING',
        amount: totalDebit,
        currency: params.currency.slice(0, 8),
        balanceBefore: beforeAvail,
        balanceAfter: afterAvail,
        description: (
          params.requiresManualReview
            ? `Réservation retrait ${params.method} (contrôle sécurité)`
            : cleanFee > 0
              ? `Réservation retrait ${params.method} (net ${netPayout} + commission BRIDGE ${cleanFee} ${params.currency})`
              : `Réservation retrait ${params.method} en cours de traitement`
        ).slice(0, 240),
        createdAt: now,
      };

      transaction.update(walletRef, {
        availableBalance: afterAvail,
        pendingBalance: nextPending,
        updatedAt: now,
      });

      transaction.set(txRef, createdTx);
      transaction.set(doc(db, 'ledger_entries', reserveEntry.id), reserveEntry);

      const notifId = generateId('ntf');
      transaction.set(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: params.profile.uid,
        category: 'TRANSACTION',
        title: params.requiresManualReview
          ? 'Retrait en attente de vérification'
          : 'Retrait transmis à l’agrégateur',
        message: `Retrait ${reference} de ${totalDebit} ${params.currency} en cours${
          cleanFee > 0 ? ` (commission BRIDGE ${cleanFee} ${params.currency}, net versé ${netPayout} ${params.currency})` : ` (net versé ${netPayout} ${params.currency})`
        }.`.slice(0, 400),
        read: false,
        createdAt: now,
      });
    });

    return createdTx;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'wallets/transactions');
  }
}

export async function finalizeWithdrawalSuccess(params: {
  profile: UserProfile;
  systemSettings?: SystemSettings | null;
  txId: string;
  providerReference?: string;
}): Promise<TransactionRecord> {
  const now = new Date().toISOString();

  try {
    let settledTx!: TransactionRecord;

    await runTransaction(db, async (transaction) => {
      const txRef = doc(db, 'transactions', params.txId);
      const txSnap = await transaction.get(txRef);
      if (!txSnap.exists()) {
        throw new Error('Transaction de retrait introuvable.');
      }

      const currentTx = txSnap.data() as TransactionRecord;
      if (currentTx.status === 'COMPLETED') {
        settledTx = currentTx;
        return;
      }
      if (currentTx.status !== 'PENDING') {
        settledTx = currentTx;
        return;
      }

      const walletRef = doc(db, 'wallets', currentTx.userId);
      const userRef = doc(db, 'users', currentTx.userId);
      const treasuryUid =
        currentTx.fee > 0
          ? currentTx.adminFeeRecipientId ||
            (params.systemSettings?.adminTreasuryUid &&
            params.systemSettings.adminTreasuryUid !== currentTx.userId
              ? params.systemSettings.adminTreasuryUid
              : undefined)
          : undefined;
      const treasuryRef = treasuryUid ? doc(db, 'wallets', treasuryUid) : null;
      const adminFeeTxId = `tx_fee_${currentTx.id}`.slice(0, 128);
      const adminFeeTxRef = treasuryUid ? doc(db, 'transactions', adminFeeTxId) : null;

      const [walletSnap, userSnap, treasurySnap, adminFeeTxSnap] = await Promise.all([
        transaction.get(walletRef),
        transaction.get(userRef),
        treasuryRef ? transaction.get(treasuryRef) : Promise.resolve(null),
        adminFeeTxRef ? transaction.get(adminFeeTxRef) : Promise.resolve(null),
      ]);

      if (!walletSnap.exists()) {
        throw new Error('Portefeuille introuvable lors de la finalisation.');
      }

      const wallet = walletSnap.data() as Wallet;
      const pendingBefore = Number(wallet.pendingBalance || 0);
      const nextPending = Math.max(0, Math.round((pendingBefore - currentTx.amount) * 100) / 100);
      const nextWithdrawn =
        Math.round((Number(wallet.totalWithdrawn || 0) + Number(currentTx.netAmount || 0)) * 100) /
        100;
      const nextFees =
        Math.round((Number(wallet.totalFees || 0) + Number(currentTx.fee || 0)) * 100) / 100;

      transaction.update(walletRef, {
        pendingBalance: nextPending,
        totalWithdrawn: nextWithdrawn,
        totalFees: nextFees,
        updatedAt: now,
      });

      const txUpdate: Record<string, unknown> = {
        status: 'COMPLETED',
        updatedAt: now,
      };
      if (params.providerReference) {
        txUpdate.providerReference = params.providerReference.slice(0, 128);
      }
      transaction.update(txRef, txUpdate);

      if (userSnap.exists()) {
        const freshProfile = userSnap.data() as UserProfile;
        if (freshProfile.kycStatus !== 'VERIFIED') {
          const currentCount = Number(freshProfile.unverifiedWithdrawalsCount || 0);
          if (currentCount < UNVERIFIED_KYC_MAX_WITHDRAWALS) {
            transaction.update(userRef, {
              unverifiedWithdrawalsCount: Math.min(
                UNVERIFIED_KYC_MAX_WITHDRAWALS,
                currentCount + 1,
              ),
              updatedAt: now,
            });
          }
        }
      }

      if (currentTx.fee > 0) {
        const feeEntry: LedgerEntry = {
          id: generateId('ldg'),
          userId: currentTx.userId,
          transactionId: currentTx.id,
          reference: currentTx.reference,
          entryType: 'DEBIT',
          accountBucket: 'FEES',
          amount: currentTx.fee,
          currency: currentTx.currency,
          balanceBefore: Number(wallet.totalFees || 0),
          balanceAfter: nextFees,
          description: `Commission BRIDGE retrait confirmé ${currentTx.reference}`.slice(0, 240),
          createdAt: now,
        };
        transaction.set(doc(db, 'ledger_entries', feeEntry.id), feeEntry);

        if (
          treasuryRef &&
          treasurySnap?.exists() &&
          treasuryUid &&
          adminFeeTxRef &&
          !adminFeeTxSnap?.exists()
        ) {
          const tWallet = treasurySnap.data() as Wallet;
          const tBefore = Number(tWallet.availableBalance || 0);
          const tAfter = Math.round((tBefore + currentTx.fee) * 100) / 100;

          transaction.update(treasuryRef, {
            availableBalance: tAfter,
            totalReceived:
              Math.round((Number(tWallet.totalReceived || 0) + currentTx.fee) * 100) / 100,
            totalFees: Math.round((Number(tWallet.totalFees || 0) + currentTx.fee) * 100) / 100,
            updatedAt: now,
          });

          const adminLedgerId = generateId('ldg');
          transaction.set(doc(db, 'ledger_entries', adminLedgerId), {
            id: adminLedgerId,
            userId: treasuryUid,
            transactionId: adminFeeTxId,
            reference: `${currentTx.reference}-FEE`.slice(0, 64),
            entryType: 'CREDIT',
            accountBucket: 'AVAILABLE',
            amount: currentTx.fee,
            currency: currentTx.currency,
            balanceBefore: tBefore,
            balanceAfter: tAfter,
            description: `Commission BRIDGE retrait (${currentTx.senderName})`.slice(0, 240),
            createdAt: now,
          });

          transaction.set(adminFeeTxRef, {
            id: adminFeeTxId,
            reference: `${currentTx.reference}-FEE`.slice(0, 64),
            userId: treasuryUid,
            relatedUserId: currentTx.userId,
            type: 'DEPOSIT',
            amount: currentTx.fee,
            fee: 0,
            netAmount: currentTx.fee,
            currency: currentTx.currency,
            senderName: currentTx.senderName.slice(0, 120),
            recipientName: 'Revenus Commissions BRIDGE',
            countryFrom: currentTx.countryFrom || params.profile.country,
            countryTo: currentTx.countryTo || params.profile.country,
            method: 'Commission BRIDGE Retrait',
            status: 'COMPLETED',
            riskScore: 0,
            idempotencyKey: `${currentTx.idempotencyKey}_admin_fee`.slice(0, 128),
            adminFeeRecipientId: treasuryUid,
            ...(typeof currentTx.commissionRate === 'number'
              ? { commissionRate: currentTx.commissionRate }
              : {}),
            ...(currentTx.commissionSource ? { commissionSource: currentTx.commissionSource } : {}),
            bridgeFeeType: 'WITHDRAWAL_COMMISSION',
            ...(params.providerReference || currentTx.providerReference
              ? { providerReference: (params.providerReference || currentTx.providerReference || '').slice(0, 128) }
              : {}),
            createdAt: now,
            updatedAt: now,
          });

          const adminNotifId = generateId('ntf');
          transaction.set(doc(db, 'notifications', adminNotifId), {
            id: adminNotifId,
            userId: treasuryUid,
            category: 'TRANSACTION',
            title: 'Commission retrait créditée',
            message: `+${currentTx.fee} ${currentTx.currency} de commission BRIDGE crédités sur votre portefeuille revenus (${currentTx.reference}).`.slice(0, 400),
            read: false,
            createdAt: now,
          });
        }
      }

      const notifId = generateId('ntf');
      transaction.set(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: currentTx.userId,
        category: 'TRANSACTION',
        title: 'Retrait réussi',
        message: `Votre retrait ${currentTx.reference} de ${currentTx.netAmount} ${currentTx.currency} a été transféré avec succès vers ${currentTx.recipientName}.`.slice(
          0,
          400,
        ),
        read: false,
        createdAt: now,
      });

      settledTx = {
        ...currentTx,
        status: 'COMPLETED',
        ...(params.providerReference ? { providerReference: params.providerReference.slice(0, 128) } : {}),
        updatedAt: now,
      };
    });

    return settledTx;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `transactions/${params.txId}`);
  }
}

export async function releaseFailedWithdrawal(params: {
  profile: UserProfile;
  txId: string;
  failureReason?: string;
  providerReference?: string;
}): Promise<TransactionRecord> {
  const now = new Date().toISOString();

  try {
    let failedTx!: TransactionRecord;

    await runTransaction(db, async (transaction) => {
      const txRef = doc(db, 'transactions', params.txId);
      const txSnap = await transaction.get(txRef);
      if (!txSnap.exists()) {
        throw new Error('Transaction de retrait introuvable.');
      }

      const currentTx = txSnap.data() as TransactionRecord;
      if (currentTx.status === 'FAILED' || currentTx.status === 'COMPLETED') {
        failedTx = currentTx;
        return;
      }
      if (currentTx.status !== 'PENDING') {
        failedTx = currentTx;
        return;
      }

      const walletRef = doc(db, 'wallets', currentTx.userId);
      const walletSnap = await transaction.get(walletRef);
      if (!walletSnap.exists()) {
        throw new Error('Portefeuille introuvable lors de la libération des fonds.');
      }

      const wallet = walletSnap.data() as Wallet;
      const beforeAvail = Number(wallet.availableBalance || 0);
      const afterAvail = Math.round((beforeAvail + currentTx.amount) * 100) / 100;
      const nextPending = Math.max(
        0,
        Math.round((Number(wallet.pendingBalance || 0) - currentTx.amount) * 100) / 100,
      );

      transaction.update(walletRef, {
        availableBalance: afterAvail,
        pendingBalance: nextPending,
        updatedAt: now,
      });

      const txUpdate: Record<string, unknown> = {
        status: 'FAILED',
        updatedAt: now,
      };
      if (params.providerReference) {
        txUpdate.providerReference = params.providerReference.slice(0, 128);
      }
      transaction.update(txRef, txUpdate);

      const releaseEntry: LedgerEntry = {
        id: generateId('ldg'),
        userId: currentTx.userId,
        transactionId: currentTx.id,
        reference: currentTx.reference,
        entryType: 'CREDIT',
        accountBucket: 'AVAILABLE',
        amount: currentTx.amount,
        currency: currentTx.currency,
        balanceBefore: beforeAvail,
        balanceAfter: afterAvail,
        description: `Libération fonds après échec retrait ${currentTx.reference}${
          params.failureReason ? ` (${params.failureReason})` : ''
        }`.slice(0, 240),
        createdAt: now,
      };
      transaction.set(doc(db, 'ledger_entries', releaseEntry.id), releaseEntry);

      const notifId = generateId('ntf');
      transaction.set(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: currentTx.userId,
        category: 'TRANSACTION',
        title: 'Retrait échoué — montant libéré',
        message: `Le retrait ${currentTx.reference} n’a pas abouti${
          params.failureReason ? ` (${params.failureReason})` : ''
        }. Votre montant intégral de ${currentTx.amount} ${currentTx.currency} a été recrédité sur votre solde disponible.`.slice(
          0,
          400,
        ),
        read: false,
        createdAt: now,
      });

      failedTx = {
        ...currentTx,
        status: 'FAILED',
        ...(params.providerReference ? { providerReference: params.providerReference.slice(0, 128) } : {}),
        updatedAt: now,
      };
    });

    return failedTx;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `transactions/${params.txId}`);
  }
}

export async function executeDebtRepayment(params: {
  profile: UserProfile;
  debt: DebtRecord;
  repayAmount: number;
  note?: string;
  adminTreasuryUid?: string;
}): Promise<TransactionRecord> {
  const now = new Date().toISOString();
  const txId = generateId('tx');
  const debtPayId = generateId('dpay');
  const reference = generateReference('DBT');
  const treasuryUid =
    params.adminTreasuryUid && params.adminTreasuryUid !== params.profile.uid
      ? params.adminTreasuryUid
      : undefined;

  try {
    let createdTx!: TransactionRecord;

    await runTransaction(db, async (transaction) => {
      const walletRef = doc(db, 'wallets', params.profile.uid);
      const debtRef = doc(db, 'debts', params.debt.id);
      const treasuryRef = treasuryUid ? doc(db, 'wallets', treasuryUid) : null;

      const walletSnap = await transaction.get(walletRef);
      const debtSnap = await transaction.get(debtRef);
      const treasurySnap = treasuryRef ? await transaction.get(treasuryRef) : null;

      if (!walletSnap.exists() || !debtSnap.exists()) {
        throw new Error('Portefeuille ou dette introuvable.');
      }

      const wallet = walletSnap.data() as Wallet;
      const latestDebt = debtSnap.data() as DebtRecord;
      const amountToPay = Math.min(params.repayAmount, latestDebt.remainingAmount);

      if (amountToPay <= 0) {
        throw new Error('Cette dette est déjà intégralement réglée.');
      }
      if (wallet.availableBalance < amountToPay) {
        throw new Error('Solde disponible insuffisant pour effectuer ce remboursement.');
      }

      const newPaid = Math.round((latestDebt.paidAmount + amountToPay) * 100) / 100;
      const newRemaining = Math.max(0, Math.round((latestDebt.initialAmount - newPaid) * 100) / 100);
      const nextStatus = newRemaining <= 0 ? 'PAID' : 'PARTIAL';

      const beforeAvail = wallet.availableBalance;
      const afterAvail = Math.round((beforeAvail - amountToPay) * 100) / 100;

      createdTx = {
        id: txId,
        reference,
        userId: params.profile.uid,
        type: 'DEBT_REPAYMENT',
        amount: amountToPay,
        fee: 0,
        netAmount: amountToPay,
        currency: latestDebt.currency,
        senderName: `${params.profile.firstName} ${params.profile.lastName}`.trim(),
        recipientName: `BRIDGE Recouvrement (${latestDebt.reference})`,
        countryFrom: params.profile.country,
        countryTo: params.profile.country,
        method: 'Portefeuille BRIDGE',
        status: 'COMPLETED',
        riskScore: 5,
        idempotencyKey: `debt_${params.debt.id}_${Date.now()}`,
        createdAt: now,
        updatedAt: now,
      };

      const ledgerEntry: LedgerEntry = {
        id: generateId('ldg'),
        userId: params.profile.uid,
        transactionId: txId,
        reference,
        entryType: 'DEBIT',
        accountBucket: 'AVAILABLE',
        amount: amountToPay,
        currency: latestDebt.currency,
        balanceBefore: beforeAvail,
        balanceAfter: afterAvail,
        description: `Remboursement dette ${latestDebt.reference}`,
        createdAt: now,
      };

      transaction.update(walletRef, {
        availableBalance: afterAvail,
        updatedAt: now,
      });

      transaction.update(debtRef, {
        paidAmount: newPaid,
        remainingAmount: newRemaining,
        status: nextStatus,
        updatedAt: now,
      });

      if (treasuryRef && treasurySnap?.exists() && treasuryUid) {
        const tWallet = treasurySnap.data() as Wallet;
        const tBefore = Number(tWallet.availableBalance || 0);
        const tAfter = Math.round((tBefore + amountToPay) * 100) / 100;
        transaction.update(treasuryRef, {
          availableBalance: tAfter,
          totalReceived: Math.round((Number(tWallet.totalReceived || 0) + amountToPay) * 100) / 100,
          updatedAt: now,
        });
        const tLedgerId = generateId('ldg');
        transaction.set(doc(db, 'ledger_entries', tLedgerId), {
          id: tLedgerId,
          userId: treasuryUid,
          transactionId: txId,
          reference,
          entryType: 'CREDIT',
          accountBucket: 'AVAILABLE',
          amount: amountToPay,
          currency: latestDebt.currency,
          balanceBefore: tBefore,
          balanceAfter: tAfter,
          description: `Remboursement dette ${latestDebt.reference}`,
          createdAt: now,
        });
      }

      transaction.set(doc(db, 'debt_payments', debtPayId), {
        id: debtPayId,
        debtId: latestDebt.id,
        userId: params.profile.uid,
        amount: amountToPay,
        currency: latestDebt.currency,
        reference,
        note: params.note || 'Remboursement depuis le portefeuille BRIDGE',
        createdAt: now,
      });

      transaction.set(doc(db, 'transactions', txId), createdTx);
      transaction.set(doc(db, 'ledger_entries', ledgerEntry.id), ledgerEntry);

      const notifId = generateId('ntf');
      transaction.set(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: params.profile.uid,
        category: 'DEBT',
        title: nextStatus === 'PAID' ? 'Dette soldée' : 'Remboursement partiel enregistré',
        message: `Remboursement de ${amountToPay} ${latestDebt.currency} sur ${latestDebt.reference}.`,
        read: false,
        createdAt: now,
      });
    });

    return createdTx;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'debts/wallets');
  }
}

export async function adminAdjustWalletBalance(params: {
  adminProfile: UserProfile;
  targetUser: UserProfile;
  direction: 'CREDIT' | 'DEBIT';
  amount?: number;
  emptyAccount?: boolean;
  reason: string;
  adminTreasuryUid?: string;
}): Promise<{ adjustedAmount: number; creditedTreasuryUid?: string }> {
  const isEmptyOp = params.direction === 'DEBIT' && Boolean(params.emptyAccount);
  if (!isEmptyOp && (!Number.isFinite(params.amount) || (params.amount || 0) <= 0)) {
    throw new Error('Veuillez saisir un montant strictement positif.');
  }

  const now = new Date().toISOString();
  const txId = generateId('tx');
  const reference = generateReference(
    params.direction === 'CREDIT' ? 'ADM+' : isEmptyOp ? 'VID' : 'ADM-',
  );
  const clientName = `${params.targetUser.firstName} ${params.targetUser.lastName}`.trim() || 'Client BRIDGE';
  const configuredTreasuryUid =
    params.adminTreasuryUid && params.adminTreasuryUid !== params.targetUser.uid
      ? params.adminTreasuryUid
      : undefined;
  const fallbackAdminUid =
    params.adminProfile.uid !== params.targetUser.uid ? params.adminProfile.uid : undefined;

  let adjustedAmount = 0;
  let creditedTreasuryUid: string | undefined;

  try {
    await runTransaction(db, async (transaction) => {
      const walletRef = doc(db, 'wallets', params.targetUser.uid);
      const walletSnap = await transaction.get(walletRef);
      if (!walletSnap.exists()) {
        throw new Error('Portefeuille du client introuvable.');
      }

      // Read candidate admin treasury wallets before any writes
      const configuredRef =
        params.direction === 'DEBIT' && configuredTreasuryUid
          ? doc(db, 'wallets', configuredTreasuryUid)
          : null;
      const fallbackRef =
        params.direction === 'DEBIT' &&
        fallbackAdminUid &&
        fallbackAdminUid !== configuredTreasuryUid
          ? doc(db, 'wallets', fallbackAdminUid)
          : null;

      const configuredSnap = configuredRef ? await transaction.get(configuredRef) : null;
      const fallbackSnap = fallbackRef ? await transaction.get(fallbackRef) : null;

      const wallet = walletSnap.data() as Wallet;
      const beforeAvail = Number(wallet.availableBalance || 0);
      const effectiveAmount = isEmptyOp
        ? Math.round(beforeAvail * 100) / 100
        : Math.round(Number(params.amount || 0) * 100) / 100;

      if (effectiveAmount <= 0) {
        throw new Error(
          isEmptyOp
            ? 'Le solde disponible du client est déjà nul.'
            : 'Veuillez saisir un montant strictement positif.',
        );
      }

      if (params.direction === 'DEBIT' && beforeAvail < effectiveAmount) {
        throw new Error('Le solde du client est insuffisant pour ce retrait manuel.');
      }

      adjustedAmount = effectiveAmount;

      const afterAvail = isEmptyOp
        ? 0
        : params.direction === 'CREDIT'
          ? Math.round((beforeAvail + effectiveAmount) * 100) / 100
          : Math.round((beforeAvail - effectiveAmount) * 100) / 100;

      let effectiveTreasuryRef: ReturnType<typeof doc> | null = null;
      let effectiveTreasuryWallet: Wallet | null = null;
      let effectiveTreasuryUid: string | undefined;

      if (params.direction === 'DEBIT') {
        if (configuredRef && configuredSnap?.exists() && configuredTreasuryUid) {
          effectiveTreasuryRef = configuredRef;
          effectiveTreasuryWallet = configuredSnap.data() as Wallet;
          effectiveTreasuryUid = configuredTreasuryUid;
        } else if (fallbackRef && fallbackSnap?.exists() && fallbackAdminUid) {
          effectiveTreasuryRef = fallbackRef;
          effectiveTreasuryWallet = fallbackSnap.data() as Wallet;
          effectiveTreasuryUid = fallbackAdminUid;
        }
      }

      creditedTreasuryUid = effectiveTreasuryUid;

      transaction.update(walletRef, {
        availableBalance: afterAvail,
        ...(params.direction === 'CREDIT'
          ? {
              totalDeposited:
                Math.round((Number(wallet.totalDeposited || 0) + effectiveAmount) * 100) / 100,
            }
          : {
              totalWithdrawn:
                Math.round((Number(wallet.totalWithdrawn || 0) + effectiveAmount) * 100) / 100,
            }),
        updatedAt: now,
      });

      const currency = wallet.primaryCurrency || 'XAF';
      const methodLabel = isEmptyOp
        ? 'Vidage compte vers Admin'
        : params.direction === 'DEBIT'
          ? 'Prélèvement manuel Admin'
          : 'Ajustement manuel Admin';
      const idempotencyKey = `adm_adj_${params.targetUser.uid}_${Date.now()}`;

      const txRecord: TransactionRecord = {
        id: txId,
        reference,
        userId: params.targetUser.uid,
        type: params.direction === 'CREDIT' ? 'DEPOSIT' : 'WITHDRAWAL',
        amount: effectiveAmount,
        fee: 0,
        netAmount: effectiveAmount,
        currency,
        senderName: params.direction === 'CREDIT' ? 'Administration BRIDGE' : clientName,
        recipientName:
          params.direction === 'CREDIT' ? clientName : 'Compte Administrateur BRIDGE',
        countryFrom: params.targetUser.country,
        countryTo: params.targetUser.country,
        method: methodLabel,
        status: 'COMPLETED',
        riskScore: 0,
        idempotencyKey,
        ...(effectiveTreasuryUid ? { adminFeeRecipientId: effectiveTreasuryUid } : {}),
        createdAt: now,
        updatedAt: now,
      };

      const ledgerEntry: LedgerEntry = {
        id: generateId('ldg'),
        userId: params.targetUser.uid,
        transactionId: txId,
        reference,
        entryType: params.direction,
        accountBucket: 'AVAILABLE',
        amount: effectiveAmount,
        currency,
        balanceBefore: beforeAvail,
        balanceAfter: afterAvail,
        description: `${
          params.direction === 'CREDIT'
            ? 'Ajout manuel admin'
            : isEmptyOp
              ? 'Vidage compte vers compte administrateur'
              : 'Prélèvement manuel vers compte administrateur'
        } : ${params.reason.trim() || 'Ajustement solde'}`.slice(0, 240),
        createdAt: now,
      };

      const notifId = generateId('ntf');
      const auditId = generateId('aud');

      transaction.set(doc(db, 'transactions', txId), txRecord);
      transaction.set(doc(db, 'ledger_entries', ledgerEntry.id), ledgerEntry);
      transaction.set(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: params.targetUser.uid,
        category: 'TRANSACTION',
        title:
          params.direction === 'CREDIT'
            ? 'Solde crédité par BRIDGE'
            : isEmptyOp
              ? 'Solde transféré vers l’administration'
              : 'Solde débité par BRIDGE',
        message: `${params.direction === 'CREDIT' ? '+' : '-'}${effectiveAmount} ${currency} (${params.reason.trim() || 'Ajustement administratif'}).`,
        read: false,
        createdAt: now,
      });

      // Credit the Admin Treasury account so debited/emptied client funds can be withdrawn by admin
      if (
        params.direction === 'DEBIT' &&
        effectiveTreasuryRef &&
        effectiveTreasuryWallet &&
        effectiveTreasuryUid
      ) {
        const tBefore = Number(effectiveTreasuryWallet.availableBalance || 0);
        const tAfter = Math.round((tBefore + effectiveAmount) * 100) / 100;

        transaction.update(effectiveTreasuryRef, {
          availableBalance: tAfter,
          totalReceived:
            Math.round((Number(effectiveTreasuryWallet.totalReceived || 0) + effectiveAmount) * 100) /
            100,
          updatedAt: now,
        });

        const adminLedgerId = generateId('ldg');
        transaction.set(doc(db, 'ledger_entries', adminLedgerId), {
          id: adminLedgerId,
          userId: effectiveTreasuryUid,
          transactionId: txId,
          reference,
          entryType: 'CREDIT',
          accountBucket: 'AVAILABLE',
          amount: effectiveAmount,
          currency,
          balanceBefore: tBefore,
          balanceAfter: tAfter,
          description: `${
            isEmptyOp ? 'Vidage compte client' : 'Prélèvement solde client'
          } (${clientName})`.slice(0, 240),
          createdAt: now,
        });

        const adminTxId = generateId('tx');
        transaction.set(doc(db, 'transactions', adminTxId), {
          id: adminTxId,
          reference: `${reference}-ADM`,
          userId: effectiveTreasuryUid,
          relatedUserId: params.targetUser.uid,
          type: 'DEPOSIT',
          amount: effectiveAmount,
          fee: 0,
          netAmount: effectiveAmount,
          currency,
          senderName: clientName.slice(0, 120),
          recipientName: 'Compte Administrateur BRIDGE',
          countryFrom: params.targetUser.country,
          countryTo: params.targetUser.country,
          method: isEmptyOp ? 'Vidage compte client' : 'Prélèvement solde client',
          status: 'COMPLETED',
          riskScore: 0,
          idempotencyKey: `${idempotencyKey}_admin_collect`,
          createdAt: now,
          updatedAt: now,
        });

        const adminNotifId = generateId('ntf');
        transaction.set(doc(db, 'notifications', adminNotifId), {
          id: adminNotifId,
          userId: effectiveTreasuryUid,
          category: 'TRANSACTION',
          title: isEmptyOp
            ? 'Compte client vidé vers votre compte'
            : 'Fonds client prélevés vers votre compte',
          message: `${effectiveAmount} ${currency} récupérés depuis ${clientName} (${reference}) et disponibles pour retrait administrateur.`,
          read: false,
          createdAt: now,
        });
      }

      transaction.set(doc(db, 'audit_logs', auditId), {
        id: auditId,
        actorId: params.adminProfile.uid,
        actorEmail: params.adminProfile.email,
        actorRole: 'SUPER_ADMIN',
        action: isEmptyOp
          ? 'ADMIN_EMPTY_CLIENT_WALLET'
          : params.direction === 'CREDIT'
            ? 'ADMIN_MANUAL_CREDIT'
            : 'ADMIN_MANUAL_DEBIT',
        targetType: 'WALLET',
        targetId: params.targetUser.uid,
        oldValue: `${beforeAvail} ${currency}`,
        newValue:
          params.direction === 'DEBIT' && effectiveTreasuryUid
            ? `${afterAvail} ${currency} (+${effectiveAmount} ${currency} → Admin ${effectiveTreasuryUid})`
            : `${afterAvail} ${currency}`,
        reason: params.reason.trim() || (isEmptyOp ? 'Vidage du compte client' : 'Ajustement manuel de solde'),
        createdAt: now,
      });
    });

    return { adjustedAmount, creditedTreasuryUid };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `wallets/${params.targetUser.uid}`);
  }
}

export async function reserveAdminWithdrawal(params: {
  adminProfile: UserProfile;
  treasuryUid: string;
  amount: number;
  currency: string;
  recipientName: string;
  recipientAccount: string;
  method: string;
  reference?: string;
  idempotencyKey: string;
  systemSettings?: SystemSettings | null;
}): Promise<TransactionRecord> {
  const totalDebit = Math.round(Number(params.amount || 0) * 100) / 100;
  if (!params.treasuryUid) {
    throw new Error('Compte administrateur introuvable.');
  }

  const now = new Date().toISOString();
  const safeIdem = params.idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  const txId = safeIdem ? `tx_admw_${safeIdem}` : generateId('tx');
  const reference = (params.reference || generateReference('ADMW')).slice(0, 64);

  try {
    const existing = await getDocs(
      query(
        collection(db, 'transactions'),
        where('userId', '==', params.treasuryUid),
        where('idempotencyKey', '==', params.idempotencyKey),
        limit(1),
      ),
    );
    if (!existing.empty) {
      return existing.docs[0].data() as TransactionRecord;
    }

    let createdTx!: TransactionRecord;

    await runTransaction(db, async (transaction) => {
      const txRef = doc(db, 'transactions', txId);
      const existingTxSnap = await transaction.get(txRef);
      if (existingTxSnap.exists()) {
        createdTx = existingTxSnap.data() as TransactionRecord;
        return;
      }

      const treasuryRef = doc(db, 'wallets', params.treasuryUid);
      const treasurySnap = await transaction.get(treasuryRef);
      if (!treasurySnap.exists()) {
        throw new Error('Portefeuille administrateur introuvable.');
      }

      const wallet = treasurySnap.data() as Wallet;
      const beforeAvail = Number(wallet.availableBalance || 0);
      const validation = calculateAdminWithdrawalSummary(
        totalDebit,
        beforeAvail,
        params.systemSettings,
      );
      if (!validation.valid) {
        throw new Error(validation.error || 'Retrait administrateur invalide.');
      }

      const afterAvail = Math.round((beforeAvail - totalDebit) * 100) / 100;
      const nextPending = Math.round((Number(wallet.pendingBalance || 0) + totalDebit) * 100) / 100;
      const currency = (params.currency || wallet.primaryCurrency || 'XAF').slice(0, 8);
      const recipientLabel =
        `${params.recipientName.trim() || 'Administrateur BRIDGE'} (${params.recipientAccount.trim()})`.slice(
          0,
          120,
        );

      createdTx = {
        id: txId,
        reference,
        userId: params.treasuryUid,
        type: 'WITHDRAWAL',
        amount: totalDebit,
        fee: 0,
        netAmount: totalDebit,
        currency,
        senderName: 'Compte Revenus Administrateur BRIDGE',
        recipientName: recipientLabel,
        countryFrom: params.adminProfile.country || 'CM',
        countryTo: params.adminProfile.country || 'CM',
        method: params.method.slice(0, 64),
        status: 'PENDING',
        riskScore: 0,
        idempotencyKey: params.idempotencyKey.slice(0, 128),
        createdAt: now,
        updatedAt: now,
      };

      const reserveEntry: LedgerEntry = {
        id: generateId('ldg'),
        userId: params.treasuryUid,
        transactionId: txId,
        reference,
        entryType: 'DEBIT',
        accountBucket: 'PENDING',
        amount: totalDebit,
        currency,
        balanceBefore: beforeAvail,
        balanceAfter: afterAvail,
        description: `Réservation retrait revenus Admin via ${params.method} vers ${params.recipientAccount}`.slice(
          0,
          240,
        ),
        createdAt: now,
      };

      transaction.update(treasuryRef, {
        availableBalance: afterAvail,
        pendingBalance: nextPending,
        updatedAt: now,
      });

      transaction.set(txRef, createdTx);
      transaction.set(doc(db, 'ledger_entries', reserveEntry.id), reserveEntry);

      const auditId = generateId('aud');
      transaction.set(doc(db, 'audit_logs', auditId), {
        id: auditId,
        actorId: params.adminProfile.uid,
        actorEmail: params.adminProfile.email,
        actorRole: 'SUPER_ADMIN',
        action: 'ADMIN_TREASURY_WITHDRAWAL_INITIATED',
        targetType: 'WALLET',
        targetId: params.treasuryUid,
        oldValue: `${beforeAvail} ${currency}`,
        newValue: `${afterAvail} ${currency} (en attente: ${totalDebit} ${currency})`,
        reason: `Retrait revenus admin initié (${params.method} · ${params.recipientAccount} · ${reference})`.slice(0, 300),
        createdAt: now,
      });
    });

    return createdTx;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `wallets/${params.treasuryUid}`);
  }
}

export async function finalizeAdminWithdrawalSuccess(params: {
  adminProfile: UserProfile;
  txId: string;
  providerReference?: string;
}): Promise<TransactionRecord> {
  const now = new Date().toISOString();

  try {
    let settledTx!: TransactionRecord;

    await runTransaction(db, async (transaction) => {
      const txRef = doc(db, 'transactions', params.txId);
      const txSnap = await transaction.get(txRef);
      if (!txSnap.exists()) {
        throw new Error('Transaction de retrait administrateur introuvable.');
      }
      const currentTx = txSnap.data() as TransactionRecord;
      if (currentTx.status !== 'PENDING') {
        settledTx = currentTx;
        return;
      }

      const treasuryRef = doc(db, 'wallets', currentTx.userId);
      const treasurySnap = await transaction.get(treasuryRef);
      if (!treasurySnap.exists()) {
        throw new Error('Portefeuille administrateur introuvable.');
      }

      const wallet = treasurySnap.data() as Wallet;
      const nextPending = Math.max(
        0,
        Math.round((Number(wallet.pendingBalance || 0) - currentTx.amount) * 100) / 100,
      );
      const nextWithdrawn =
        Math.round((Number(wallet.totalWithdrawn || 0) + currentTx.netAmount) * 100) / 100;

      transaction.update(treasuryRef, {
        pendingBalance: nextPending,
        totalWithdrawn: nextWithdrawn,
        updatedAt: now,
      });

      const txUpdate: Record<string, unknown> = {
        status: 'COMPLETED',
        updatedAt: now,
      };
      if (params.providerReference) {
        txUpdate.providerReference = params.providerReference.slice(0, 128);
      }
      transaction.update(txRef, txUpdate);

      const notifId = generateId('ntf');
      transaction.set(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: currentTx.userId,
        category: 'TRANSACTION',
        title: 'Retrait revenus administrateur réussi',
        message: `Votre retrait administrateur de ${currentTx.amount} ${currentTx.currency} vers ${currentTx.recipientName} a été confirmé (${currentTx.reference}).`.slice(
          0,
          400,
        ),
        read: false,
        createdAt: now,
      });

      const auditId = generateId('aud');
      transaction.set(doc(db, 'audit_logs', auditId), {
        id: auditId,
        actorId: params.adminProfile.uid,
        actorEmail: params.adminProfile.email,
        actorRole: 'SUPER_ADMIN',
        action: 'ADMIN_TREASURY_WITHDRAWAL_COMPLETED',
        targetType: 'WALLET',
        targetId: currentTx.userId,
        oldValue: 'PENDING',
        newValue: `COMPLETED (${currentTx.amount} ${currentTx.currency})`,
        reason: `Retrait revenus admin confirmé (${currentTx.reference})`.slice(0, 300),
        createdAt: now,
      });

      settledTx = {
        ...currentTx,
        status: 'COMPLETED',
        ...(params.providerReference ? { providerReference: params.providerReference.slice(0, 128) } : {}),
        updatedAt: now,
      };
    });

    return settledTx;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `transactions/${params.txId}`);
  }
}

export async function releaseFailedAdminWithdrawal(params: {
  adminProfile: UserProfile;
  txId: string;
  failureReason?: string;
  providerReference?: string;
}): Promise<TransactionRecord> {
  const now = new Date().toISOString();

  try {
    let failedTx!: TransactionRecord;

    await runTransaction(db, async (transaction) => {
      const txRef = doc(db, 'transactions', params.txId);
      const txSnap = await transaction.get(txRef);
      if (!txSnap.exists()) {
        throw new Error('Transaction de retrait administrateur introuvable.');
      }
      const currentTx = txSnap.data() as TransactionRecord;
      if (currentTx.status !== 'PENDING') {
        failedTx = currentTx;
        return;
      }

      const treasuryRef = doc(db, 'wallets', currentTx.userId);
      const treasurySnap = await transaction.get(treasuryRef);
      if (!treasurySnap.exists()) {
        throw new Error('Portefeuille administrateur introuvable.');
      }

      const wallet = treasurySnap.data() as Wallet;
      const beforeAvail = Number(wallet.availableBalance || 0);
      const afterAvail = Math.round((beforeAvail + currentTx.amount) * 100) / 100;
      const nextPending = Math.max(
        0,
        Math.round((Number(wallet.pendingBalance || 0) - currentTx.amount) * 100) / 100,
      );

      transaction.update(treasuryRef, {
        availableBalance: afterAvail,
        pendingBalance: nextPending,
        updatedAt: now,
      });

      const txUpdate: Record<string, unknown> = {
        status: 'FAILED',
        updatedAt: now,
      };
      if (params.providerReference) {
        txUpdate.providerReference = params.providerReference.slice(0, 128);
      }
      transaction.update(txRef, txUpdate);

      const releaseEntry: LedgerEntry = {
        id: generateId('ldg'),
        userId: currentTx.userId,
        transactionId: currentTx.id,
        reference: currentTx.reference,
        entryType: 'CREDIT',
        accountBucket: 'AVAILABLE',
        amount: currentTx.amount,
        currency: currentTx.currency,
        balanceBefore: beforeAvail,
        balanceAfter: afterAvail,
        description: `Libération fonds après échec retrait Admin ${currentTx.reference}${
          params.failureReason ? ` (${params.failureReason})` : ''
        }`.slice(0, 240),
        createdAt: now,
      };
      transaction.set(doc(db, 'ledger_entries', releaseEntry.id), releaseEntry);

      const notifId = generateId('ntf');
      transaction.set(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: currentTx.userId,
        category: 'TRANSACTION',
        title: 'Retrait administrateur échoué — solde libéré',
        message: `Le retrait administrateur ${currentTx.reference} n’a pas abouti${
          params.failureReason ? ` (${params.failureReason})` : ''
        }. ${currentTx.amount} ${currentTx.currency} ont été remis sur votre solde disponible.`.slice(0, 400),
        read: false,
        createdAt: now,
      });

      const auditId = generateId('aud');
      transaction.set(doc(db, 'audit_logs', auditId), {
        id: auditId,
        actorId: params.adminProfile.uid,
        actorEmail: params.adminProfile.email,
        actorRole: 'SUPER_ADMIN',
        action: 'ADMIN_TREASURY_WITHDRAWAL_FAILED',
        targetType: 'WALLET',
        targetId: currentTx.userId,
        oldValue: 'PENDING',
        newValue: `FAILED (remboursé ${currentTx.amount} ${currentTx.currency})`,
        reason: (params.failureReason || 'Retrait refusé par l’agrégateur').slice(0, 300),
        createdAt: now,
      });

      failedTx = {
        ...currentTx,
        status: 'FAILED',
        ...(params.providerReference ? { providerReference: params.providerReference.slice(0, 128) } : {}),
        updatedAt: now,
      };
    });

    return failedTx;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `transactions/${params.txId}`);
  }
}

export async function executeAdminWithdrawal(params: {
  adminProfile: UserProfile;
  treasuryUid: string;
  amount: number;
  currency: string;
  recipientName: string;
  recipientAccount: string;
  method: string;
  providerReference?: string;
  idempotencyKey: string;
  systemSettings?: SystemSettings | null;
}): Promise<TransactionRecord> {
  const reserved = await reserveAdminWithdrawal(params);
  return finalizeAdminWithdrawalSuccess({
    adminProfile: params.adminProfile,
    txId: reserved.id,
    providerReference: params.providerReference,
  });
}


export async function adminDeleteUserAccount(params: {
  adminProfile: UserProfile;
  targetUser: UserProfile;
}): Promise<void> {
  if (params.targetUser.uid === params.adminProfile.uid) {
    throw new Error('Impossible de supprimer votre propre compte administrateur.');
  }
  const now = new Date().toISOString();
  const auditId = generateId('aud');
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'users', params.targetUser.uid));
    batch.delete(doc(db, 'wallets', params.targetUser.uid));
    batch.delete(doc(db, 'public_pay_profiles', params.targetUser.uid));
    batch.set(doc(db, 'audit_logs', auditId), {
      id: auditId,
      actorId: params.adminProfile.uid,
      actorEmail: params.adminProfile.email,
      actorRole: 'SUPER_ADMIN',
      action: 'ADMIN_DELETE_USER',
      targetType: 'USER',
      targetId: params.targetUser.uid,
      oldValue: `${params.targetUser.firstName} ${params.targetUser.lastName} (${params.targetUser.email})`,
      newValue: 'DELETED',
      reason: 'Suppression complète du compte utilisateur par administrateur',
      createdAt: now,
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${params.targetUser.uid}`);
  }
}
