import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, getDoc, setDoc, onSnapshot, runTransaction } from 'firebase/firestore';
import {
  auth,
  authFetch,
  db,
  logOut,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase.ts';
import { BOOTSTRAPPED_ADMIN_EMAIL } from '../data/catalog.ts';
import { getCountryByCode, normalizeInternationalPhone } from '../lib/fx.ts';
import {
  DEFAULT_GLOBAL_WITHDRAWAL_BLOCKED_MSG,
  generatePayCode,
  syncAuthDirectoryEntries,
  syncPublicPayProfile,
} from '../lib/p2p.ts';
import { notifyTelegramEvent } from '../lib/telegram.ts';
import type { AdminMember, SystemSettings, UserProfile, Wallet } from '../types/brige.ts';

interface AuthContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  profile: UserProfile | null;
  wallet: Wallet | null;
  systemSettings: SystemSettings | null;
  isAdmin: boolean;
  adminRecord: AdminMember | null;
  needsProfileCompletion: boolean;
  refreshProfile: () => Promise<void>;
  ensureUserWorkspace: (overrides?: Partial<UserProfile>) => Promise<UserProfile>;
  logoutUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const inFlightBootstrap = new Map<string, Promise<UserProfile>>();

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [systemSettings, setSystemSettings] = useState<SystemSettings | null>(null);
  const [adminRecord, setAdminRecord] = useState<AdminMember | null>(null);
  const [needsProfileCompletion, setNeedsProfileCompletion] = useState(false);

  const isBootstrappedAdmin =
    Boolean(firebaseUser?.emailVerified) &&
    firebaseUser?.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();

  const isAdmin = Boolean(isBootstrappedAdmin || (adminRecord && adminRecord.active));

  const ensureUserWorkspace = useCallback(
    async (overrides?: Partial<UserProfile>): Promise<UserProfile> => {
      const user = auth.currentUser;
      if (!user) throw new Error('Utilisateur non authentifié.');

      const existingPromise = inFlightBootstrap.get(user.uid);
      if (existingPromise) {
        return existingPromise;
      }

      const runBootstrap = (async (): Promise<UserProfile> => {
        const now = new Date().toISOString();
        const pendingRaw = sessionStorage.getItem('brige_pending_profile');
        const pendingOverrides = pendingRaw ? (JSON.parse(pendingRaw) as Partial<UserProfile>) : {};
        const finalOverrides = { ...pendingOverrides, ...overrides };
        if (pendingRaw) sessionStorage.removeItem('brige_pending_profile');

        const userRef = doc(db, 'users', user.uid);
        const walletRef = doc(db, 'wallets', user.uid);

        const displayParts = (user.displayName || 'Client BRIDGE')
          .trim()
          .split(/\s+/)
          .filter(Boolean);
        const rawCountry = (finalOverrides?.country || 'CM').trim().toUpperCase().slice(0, 8);
        const countryObj = getCountryByCode(rawCountry.length >= 2 ? rawCountry : 'CM');
        const countryCode = countryObj.code;

        const safePhoto =
          user.photoURL && user.photoURL.length <= 480
            ? user.photoURL
            : '/src/assets/images/avatar_user_profile_1797195522911.jpg';

        const firstName =
          (finalOverrides?.firstName || displayParts[0] || 'Utilisateur').trim().slice(0, 80) ||
          'Utilisateur';
        const lastName =
          (finalOverrides?.lastName || displayParts.slice(1).join(' ') || 'BRIDGE')
            .trim()
            .slice(0, 80) || 'BRIDGE';
        const fullName =
          (finalOverrides?.fullName || `${firstName} ${lastName}`).replace(/\s+/g, ' ').trim().slice(0, 160);
        const email =
          (user.email || finalOverrides?.email || 'client@brige.app').trim().toLowerCase().slice(0, 160);
        const rawPhone = (finalOverrides?.phone || '').trim();
        const normalizedPhone = rawPhone
          ? (rawPhone.startsWith('+')
              ? rawPhone.replace(/[^\d+]/g, '')
              : normalizeInternationalPhone(rawPhone, countryCode)
            ).slice(0, 32)
          : '';

        let result: { profile: UserProfile; wallet: Wallet; createdUser: boolean };
        try {
          result = await runTransaction(db, async (tx) => {
            const userSnap = await tx.get(userRef);
            const walletSnap = await tx.get(walletRef);

            let resolvedProfile: UserProfile;
            let createdUser = false;

            if (!userSnap.exists()) {
              resolvedProfile = {
                uid: user.uid,
                firstName,
                lastName,
                fullName,
                email,
                phone: normalizedPhone,
                country: countryCode,
                currency: countryObj.currencyCode,
                city: (finalOverrides?.city || '').trim().slice(0, 80),
                birthDate: (finalOverrides?.birthDate || '').trim().slice(0, 20),
                referralCode: (finalOverrides?.referralCode || '').trim().slice(0, 32),
                kycStatus: 'UNVERIFIED',
                kycLevel: 0,
                accountStatus: 'ACTIVE',
                twoFactorEnabled: false,
                riskScore: 0,
                photoUrl: safePhoto,
                emailVerified: Boolean(user.emailVerified),
                phoneVerified: Boolean(finalOverrides?.phoneVerified),
                payCode: generatePayCode(user.uid),
                createdAt: now,
                updatedAt: now,
              };
              tx.set(userRef, resolvedProfile);
              createdUser = true;
            } else {
              resolvedProfile = userSnap.data() as UserProfile;
              if (!resolvedProfile.payCode) {
                const nextPayCode = generatePayCode(user.uid);
                resolvedProfile = { ...resolvedProfile, payCode: nextPayCode, updatedAt: now };
                tx.set(userRef, { payCode: nextPayCode, updatedAt: now }, { merge: true });
              }
            }

            let resolvedWallet: Wallet;
            if (!walletSnap.exists()) {
              const walletCountry = getCountryByCode(resolvedProfile.country);
              resolvedWallet = {
                userId: user.uid,
                primaryCurrency: walletCountry.currencyCode,
                availableBalance: 0,
                pendingBalance: 0,
                blockedBalance: 0,
                totalSent: 0,
                totalReceived: 0,
                totalDeposited: 0,
                totalWithdrawn: 0,
                totalFees: 0,
                createdAt: now,
                updatedAt: now,
              };
              tx.set(walletRef, resolvedWallet);
            } else {
              resolvedWallet = walletSnap.data() as Wallet;
            }

            return { profile: resolvedProfile, wallet: resolvedWallet, createdUser };
          });
        } catch (error) {
          const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
          const isTransientNetwork =
            msg.includes('offline') ||
            msg.includes('unavailable') ||
            msg.includes('network') ||
            msg.includes('deadline');
          if (isTransientNetwork) {
            const [userSnap, walletSnap] = await Promise.all([
              getDoc(userRef).catch(() => null),
              getDoc(walletRef).catch(() => null),
            ]);
            if (userSnap?.exists() && walletSnap?.exists()) {
              const existingProfile = userSnap.data() as UserProfile;
              const existingWallet = walletSnap.data() as Wallet;
              setProfile(existingProfile);
              setWallet(existingWallet);
              setNeedsProfileCompletion(false);
              return existingProfile;
            }
            throw error;
          }
          handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
        }

        if (result.createdUser) {
          try {
            const sessionId = `ses_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
            await setDoc(doc(db, 'user_sessions', sessionId), {
              id: sessionId,
              userId: user.uid,
              deviceName: (navigator.platform || 'Navigateur Web').slice(0, 120),
              browser: navigator.userAgent.includes('Chrome')
                ? 'Chrome / Chromium'
                : navigator.userAgent.includes('Firefox')
                  ? 'Firefox'
                  : 'Navigateur Web',
              ipAddress: 'Session sécurisée',
              country: result.profile.country,
              active: true,
              lastActiveAt: now,
              createdAt: now,
            });
          } catch (sessionErr) {
            console.warn('Initial session log skipped:', sessionErr);
          }

          // Automatically dispatch premium BRIDGE welcome email (server enforces idempotency)
          const fullName = `${result.profile.firstName} ${result.profile.lastName}`.trim();
          void authFetch('/api/email/welcome', {
            method: 'POST',
            body: JSON.stringify({ name: fullName }),
          }).catch(() => {});

          notifyTelegramEvent({
            type: 'USER_REGISTERED',
            title: 'Nouveau compte créé',
            country: result.profile.country,
            details: `Compte activé : ${fullName}`,
            dedupKey: `user_reg_${result.profile.uid}`,
          });
        }

        setProfile(result.profile);
        setWallet(result.wallet);
        setNeedsProfileCompletion(false);
        void syncPublicPayProfile(result.profile, result.wallet).catch(() => {});
        void syncAuthDirectoryEntries(result.profile).catch(() => {});
        void authFetch('/api/auth/sync-directory', {
          method: 'POST',
          body: JSON.stringify({
            phone: result.profile.phone || '',
            country: result.profile.country || 'CM',
          }),
        }).catch(() => {});
        return result.profile;
      })();

      inFlightBootstrap.set(user.uid, runBootstrap);
      try {
        return await runBootstrap;
      } finally {
        inFlightBootstrap.delete(user.uid);
      }
    },
    [],
  );

  const refreshProfile = useCallback(async () => {
    const user = auth.currentUser;
    if (!user) return;
    try {
      const snap = await getDoc(doc(db, 'users', user.uid));
      if (snap.exists()) {
        setProfile(snap.data() as UserProfile);
        setNeedsProfileCompletion(false);
      } else {
        setNeedsProfileCompletion(true);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `users/${user.uid}`);
    }
  }, []);

  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setProfile(null);
        setWallet(null);
        setAdminRecord(null);
        setNeedsProfileCompletion(false);
        setAuthReady(true);
        return;
      }

      try {
        await ensureUserWorkspace();

        const adminSnap = await getDoc(doc(db, 'admins', user.uid));
        if (adminSnap.exists()) {
          setAdminRecord(adminSnap.data() as AdminMember);
        } else {
          setAdminRecord(null);
        }
      } catch (err) {
        console.warn('Workspace bootstrap warning:', err instanceof Error ? err.message : err);
      } finally {
        setAuthReady(true);
      }
    });

    const onOnline = () => {
      const current = auth.currentUser;
      if (current) {
        void ensureUserWorkspace().catch(() => {});
      }
    };
    window.addEventListener('online', onOnline);

    return () => {
      unsubAuth();
      window.removeEventListener('online', onOnline);
    };
  }, [ensureUserWorkspace]);

  // Live sync wallet, profile, and global system settings when signed in
  useEffect(() => {
    if (!authReady || !firebaseUser?.uid) {
      setSystemSettings(null);
      return;
    }

    const unsubProfile = onSnapshot(
      doc(db, 'users', firebaseUser.uid),
      (snap) => {
        if (snap.exists()) {
          setProfile(snap.data() as UserProfile);
        }
      },
      (error) => {
        console.warn('Profile snapshot warning:', error.message);
      },
    );

    const unsubWallet = onSnapshot(
      doc(db, 'wallets', firebaseUser.uid),
      (snap) => {
        if (snap.exists()) {
          setWallet(snap.data() as Wallet);
        }
      },
      (error) => {
        console.warn('Wallet snapshot warning:', error.message);
      },
    );

    const unsubSettings = onSnapshot(
      doc(db, 'system_settings', 'global'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as SystemSettings;
          setSystemSettings(data);
          if (isAdmin && (!data.adminTreasuryUid || data.withdrawalCommissionEnabled === undefined)) {
            const patch: Partial<SystemSettings> = {
              updatedAt: new Date().toISOString(),
            };
            if (!data.adminTreasuryUid) {
              patch.adminTreasuryUid = firebaseUser.uid;
            }
            if (data.withdrawalCommissionEnabled === undefined) {
              patch.withdrawalCommissionEnabled = true;
              patch.globalWithdrawalFeePercent =
                data.globalWithdrawalFeePercent === 1.5 || data.globalWithdrawalFeePercent === undefined
                  ? 7
                  : data.globalWithdrawalFeePercent;
              patch.minDepositAmount = Math.max(500, data.minDepositAmount ?? 500);
              patch.minWithdrawalAmount = Math.max(500, data.minWithdrawalAmount ?? 500);
              patch.depositFeeEnabled = data.depositFeeEnabled ?? false;
              patch.depositFeeMode = data.depositFeeMode ?? 'PERCENT';
              patch.globalDepositFeeFixed = data.globalDepositFeeFixed ?? 0;
            }
            void setDoc(
              doc(db, 'system_settings', 'global'),
              { ...data, ...patch },
              { merge: true },
            ).catch(() => {});
          }
        } else {
          setSystemSettings(null);
          if (isAdmin) {
            const seed: SystemSettings = {
              id: 'global',
              maintenanceMode: false,
              defaultOtpProvider: 'console_hmac',
              defaultPaymentProvider: 'bridgepay',
              autoApproveLowRiskWithdrawalLimit: 500000,
              withdrawalsGloballyBlocked: false,
              globalWithdrawalBlockedMessage: DEFAULT_GLOBAL_WITHDRAWAL_BLOCKED_MSG,
              minDepositAmount: 500,
              minWithdrawalAmount: 500,
              withdrawalCommissionEnabled: true,
              depositFeeEnabled: false,
              depositFeeMode: 'PERCENT',
              globalDepositFeeFixed: 0,
              depositProviderFeePercent: 5,
              globalDepositFeePercent: 0,
              globalTransferFeePercent: 1.2,
              globalWithdrawalFeePercent: 7,
              globalPaymentLinkFeePercent: 1.5,
              adminTreasuryUid: firebaseUser.uid,
              updatedAt: new Date().toISOString(),
            };
            void setDoc(doc(db, 'system_settings', 'global'), seed).catch(() => {});
          }
        }
      },
      (error) => {
        console.warn('System settings snapshot warning:', error.message);
      },
    );

    return () => {
      unsubProfile();
      unsubWallet();
      unsubSettings();
    };
  }, [authReady, firebaseUser?.uid, isAdmin]);

  // Keep public pay profile & auth directory synced whenever signed-in user profile or wallet currency changes
  useEffect(() => {
    if (!authReady || !firebaseUser?.uid || !profile?.uid) return;
    void syncPublicPayProfile(profile, wallet).catch(() => {});
    void syncAuthDirectoryEntries(profile).catch(() => {});
    void authFetch('/api/auth/sync-directory', {
      method: 'POST',
      body: JSON.stringify({
        phone: profile.phone || '',
        country: profile.country || 'CM',
      }),
    }).catch(() => {});
  }, [
    authReady,
    firebaseUser?.uid,
    profile?.uid,
    profile?.firstName,
    profile?.lastName,
    profile?.phone,
    profile?.country,
    profile?.payCode,
    wallet?.primaryCurrency,
  ]);

  const logoutUser = async () => {
    await logOut();
    setProfile(null);
    setWallet(null);
    setSystemSettings(null);
    setAdminRecord(null);
  };

  return (
    <AuthContext.Provider
      value={{
        authReady,
        firebaseUser,
        profile,
        wallet,
        systemSettings,
        isAdmin,
        adminRecord,
        needsProfileCompletion,
        refreshProfile,
        ensureUserWorkspace,
        logoutUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
