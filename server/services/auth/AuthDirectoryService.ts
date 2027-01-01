import crypto from 'node:crypto';
import { adminDb, isAdminDbConfigured } from '../../middleware/auth.ts';
import {
  buildPhoneLookupCandidates,
  detectIdentifierType,
  isValidInternationalPhone,
  normalizeInternationalPhone,
} from '../../../src/lib/fx.ts';

export interface AuthDirectoryRecord {
  uid: string;
  email: string;
  phone?: string;
  country: string;
  updatedAt: string;
}

export function sha256HexServer(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

/**
 * Cryptographic scrypt password hashing helper (never stores plaintext passwords).
 */
export function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPasswordScrypt(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

class AuthDirectoryService {
  private emailToRecord = new Map<string, AuthDirectoryRecord>();
  private phoneToRecord = new Map<string, AuthDirectoryRecord>();

  rememberUser(record: AuthDirectoryRecord): void {
    const cleanEmail = record.email.trim().toLowerCase();
    if (cleanEmail) {
      this.emailToRecord.set(cleanEmail, { ...record, email: cleanEmail });
    }
    if (record.phone) {
      const e164 = record.phone.startsWith('+')
        ? record.phone.replace(/[^\d+]/g, '')
        : normalizeInternationalPhone(record.phone, record.country || 'CM');
      if (e164.length >= 9) {
        this.phoneToRecord.set(e164, { ...record, email: cleanEmail, phone: e164 });
      }
    }
  }

  async checkAvailability(params: {
    email: string;
    phone: string;
    country: string;
  }): Promise<{
    valid: boolean;
    normalizedEmail: string;
    normalizedPhone: string;
    emailTaken: boolean;
    phoneTaken: boolean;
    error?: string;
  }> {
    const normalizedEmail = (params.email || '').trim().toLowerCase();
    const country = (params.country || 'CM').trim().toUpperCase();
    const normalizedPhone = normalizeInternationalPhone(params.phone || '', country);

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return {
        valid: false,
        normalizedEmail,
        normalizedPhone,
        emailTaken: false,
        phoneTaken: false,
        error: 'Veuillez saisir une adresse e-mail valide.',
      };
    }

    if (!isValidInternationalPhone(normalizedPhone, country)) {
      return {
        valid: false,
        normalizedEmail,
        normalizedPhone,
        emailTaken: false,
        phoneTaken: false,
        error: 'Veuillez saisir un numéro de téléphone valide pour le pays sélectionné.',
      };
    }

    let emailTaken = this.emailToRecord.has(normalizedEmail);
    let phoneTaken = this.phoneToRecord.has(normalizedPhone);

    if (isAdminDbConfigured()) {
      const emailHash = sha256HexServer(normalizedEmail);
      const phoneHash = sha256HexServer(normalizedPhone);
      try {
        const [emailDirSnap, phoneDirSnap] = await Promise.all([
          adminDb.collection('auth_directory').doc(`email_${emailHash}`).get(),
          adminDb.collection('auth_directory').doc(`phone_${phoneHash}`).get(),
        ]);
        if (emailDirSnap.exists) emailTaken = true;
        if (phoneDirSnap.exists) phoneTaken = true;

        if (!emailTaken) {
          const userEmailSnap = await adminDb
            .collection('users')
            .where('email', '==', normalizedEmail)
            .limit(1)
            .get();
          if (!userEmailSnap.empty) emailTaken = true;
        }
        if (!phoneTaken) {
          const userPhoneSnap = await adminDb
            .collection('users')
            .where('phone', '==', normalizedPhone)
            .limit(1)
            .get();
          if (!userPhoneSnap.empty) phoneTaken = true;
        }
      } catch {
        // Non-blocking in environments without Admin IAM (client Firestore auth_directory check also runs)
      }
    }

    return {
      valid: !emailTaken && !phoneTaken,
      normalizedEmail,
      normalizedPhone,
      emailTaken,
      phoneTaken,
      error: emailTaken
        ? 'Un compte BRIDGE existe déjà avec cette adresse e-mail.'
        : phoneTaken
          ? 'Un compte BRIDGE existe déjà avec ce numéro de téléphone.'
          : undefined,
    };
  }

  async resolveIdentifier(rawIdentifier: string, countryHint = 'CM'): Promise<{
    identifierType: 'EMAIL' | 'PHONE';
    normalizedIdentifier: string;
    resolvedEmail: string | null;
    found: boolean;
  }> {
    const trimmed = (rawIdentifier || '').trim();
    const identifierType = detectIdentifierType(trimmed);

    if (identifierType === 'EMAIL') {
      const cleanEmail = trimmed.toLowerCase();
      return {
        identifierType: 'EMAIL',
        normalizedIdentifier: cleanEmail,
        resolvedEmail: cleanEmail,
        found: true,
      };
    }

    const candidates = buildPhoneLookupCandidates(trimmed, countryHint);
    const primaryPhone = candidates[0] || trimmed;

    // 1. Check local memory cache first
    for (const candidate of candidates) {
      const cached = this.phoneToRecord.get(candidate);
      if (cached?.email) {
        return {
          identifierType: 'PHONE',
          normalizedIdentifier: candidate,
          resolvedEmail: cached.email,
          found: true,
        };
      }
    }

    // 2. Check Firestore Admin SDK (auth_directory + legacy users collection)
    if (isAdminDbConfigured()) {
      for (const candidate of candidates) {
        try {
          const phoneHash = sha256HexServer(candidate);
          const dirSnap = await adminDb.collection('auth_directory').doc(`phone_${phoneHash}`).get();
          if (dirSnap.exists) {
            const data = dirSnap.data() as { loginEmail?: string; uid?: string; country?: string };
            if (data.loginEmail) {
              this.rememberUser({
                uid: data.uid || '',
                email: data.loginEmail,
                phone: candidate,
                country: data.country || countryHint,
                updatedAt: new Date().toISOString(),
              });
              return {
                identifierType: 'PHONE',
                normalizedIdentifier: candidate,
                resolvedEmail: data.loginEmail.toLowerCase(),
                found: true,
              };
            }
          }

          // Backwards-compatible lookup for existing users registered before auth_directory existed
          const usersSnap = await adminDb
            .collection('users')
            .where('phone', '==', candidate)
            .limit(1)
            .get();
          if (!usersSnap.empty) {
            const userData = usersSnap.docs[0].data() as { email?: string; uid?: string; country?: string };
            if (userData.email) {
              const email = userData.email.trim().toLowerCase();
              this.rememberUser({
                uid: userData.uid || usersSnap.docs[0].id,
                email,
                phone: candidate,
                country: userData.country || countryHint,
                updatedAt: new Date().toISOString(),
              });
              return {
                identifierType: 'PHONE',
                normalizedIdentifier: candidate,
                resolvedEmail: email,
                found: true,
              };
            }
          }
        } catch {
          // Fallback to client exact-hash auth_directory lookup if Admin SDK lacks IAM
        }
      }
    }

    return {
      identifierType: 'PHONE',
      normalizedIdentifier: primaryPhone,
      resolvedEmail: null,
      found: false,
    };
  }
}

export const authDirectoryService = new AuthDirectoryService();
