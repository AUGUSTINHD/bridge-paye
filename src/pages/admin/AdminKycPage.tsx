import React, { useEffect, useMemo, useState } from 'react';
import { collection, doc, getDocs, setDoc, updateDoc } from 'firebase/firestore';
import {
  ArrowLeft,
  CheckCircle2,
  XCircle,
  Clock,
  ShieldCheck,
  Eye,
  User,
  Camera,
  X,
  ZoomIn,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase.ts';
import { notifyTelegramEvent } from '../../lib/telegram.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { StatusText } from '../../components/StatusText.tsx';
import {
  AdminEmptyState,
  AdminFilterBar,
  AdminKpiStrip,
  AdminPageHeader,
  AdminPanelCard,
  type AdminKpiItem,
} from '../../components/admin/AdminUi.tsx';
import type {
  KycPhoto,
  KycSubmission,
  UserProfile,
} from '../../types/brige.ts';

export const AdminKycPage: React.FC<{
  submissions: KycSubmission[];
  users?: UserProfile[];
  selectedKycId?: string;
  onNavigate?: (path: string) => void;
}> = ({ submissions, users = [], selectedKycId, onNavigate }) => {
  const { profile: adminProfile } = useAuth();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const inspectingSub = useMemo(
    () => (selectedKycId ? submissions.find((s) => s.id === selectedKycId) || null : null),
    [selectedKycId, submissions],
  );
  const [loadedPhotos, setLoadedPhotos] = useState<KycPhoto[]>([]);
  const [loadingPhotos, setLoadingPhotos] = useState(false);
  const [photosError, setPhotosError] = useState<string | null>(null);
  const [decisionNote, setDecisionNote] = useState('');
  const [zoomedPhoto, setZoomedPhoto] = useState<KycPhoto | null>(null);
  const [submittingDecision, setSubmittingDecision] = useState(false);

  const filtered = submissions.filter((s) => {
    if (statusFilter !== 'ALL' && s.status !== statusFilter) return false;
    return `${s.userName} ${s.documentType} ${s.documentNumber} ${s.country}`
      .toLowerCase()
      .includes(search.toLowerCase());
  });

  const kpis: AdminKpiItem[] = [
    {
      label: 'Total dossiers KYC',
      value: submissions.length,
      subtext: 'Demandes d’identité reçues',
      tone: 'blue',
      icon: ShieldCheck,
    },
    {
      label: 'Dossiers validés',
      value: submissions.filter((s) => s.status === 'VERIFIED').length,
      subtext: 'Plafonds niveau 2 activés',
      tone: 'emerald',
      icon: CheckCircle2,
    },
    {
      label: 'En attente de revue',
      value: submissions.filter((s) => s.status === 'PENDING').length,
      subtext: 'À traiter par conformité',
      tone: 'violet',
      icon: Clock,
    },
    {
      label: 'Compléments / Refusés',
      value: submissions.filter((s) => s.status === 'MORE_INFO' || s.status === 'REJECTED').length,
      subtext: 'Justificatifs invalides ou requis',
      tone: 'amber',
      icon: XCircle,
    },
  ];

  useEffect(() => {
    if (!inspectingSub) {
      setLoadedPhotos([]);
      setPhotosError(null);
      setZoomedPhoto(null);
      return;
    }
    let active = true;
    setDecisionNote(inspectingSub.reviewNotes || '');
    setLoadedPhotos([]);
    setPhotosError(null);
    setZoomedPhoto(null);
    setLoadingPhotos(true);
    getDocs(collection(db, 'kyc_submissions', inspectingSub.id, 'photos'))
      .then((snap) => {
        if (!active) return;
        const order: Record<string, number> = { front: 0, back: 1, selfie: 2 };
        const photos = snap.docs
          .map((d) => d.data() as KycPhoto)
          .sort((a, b) => (order[a.id] ?? 9) - (order[b.id] ?? 9));
        setLoadedPhotos(photos);
      })
      .catch((err) => {
        if (!active) return;
        setPhotosError('Impossible de charger les pièces jointes photographiques de ce dossier.');
        handleFirestoreError(err, OperationType.LIST, `kyc_submissions/${inspectingSub.id}/photos`);
      })
      .finally(() => {
        if (active) setLoadingPhotos(false);
      });
    return () => {
      active = false;
    };
  }, [inspectingSub?.id]);

  const openInspection = (sub: KycSubmission) => {
    onNavigate?.(`/admin/kyc/${sub.id}`);
  };

  const reviewKyc = async (
    sub: KycSubmission,
    decision: 'VERIFIED' | 'REJECTED' | 'MORE_INFO',
    customNote?: string,
  ) => {
    if (!adminProfile) return;
    const now = new Date().toISOString();
    const defaultNote =
      decision === 'VERIFIED'
        ? 'Document et identité approuvés par conformité BRIDGE'
        : decision === 'MORE_INFO'
          ? 'Merci de fournir un justificatif complémentaire plus lisible'
          : 'Document non lisible, expiré ou non conforme';
    const finalNote = (customNote ?? '').trim() || defaultNote;

    setSubmittingDecision(true);
    try {
      await updateDoc(doc(db, 'kyc_submissions', sub.id), {
        status: decision,
        reviewedBy: adminProfile.uid,
        reviewNotes: finalNote,
        updatedAt: now,
      });

      await updateDoc(doc(db, 'users', sub.userId), {
        kycStatus: decision,
        kycLevel: decision === 'VERIFIED' ? 2 : 0,
        updatedAt: now,
      });

      const notifId = `ntf_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      await setDoc(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: sub.userId,
        category: 'KYC',
        title: 'Décision KYC',
        message: `Votre dossier KYC (${sub.documentType}) a reçu le statut : ${decision}. ${finalNote}`,
        read: false,
        createdAt: now,
      });

      const auditId = `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      await setDoc(doc(db, 'audit_logs', auditId), {
        id: auditId,
        actorId: adminProfile.uid,
        actorEmail: adminProfile.email,
        actorRole: 'KYC',
        action: `KYC_${decision}`,
        targetType: 'KYC_SUBMISSION',
        targetId: sub.id,
        oldValue: sub.status,
        newValue: decision,
        reason: `Revue KYC client ${sub.userName} : ${finalNote}`,
        createdAt: now,
      });

      notifyTelegramEvent({
        type:
          decision === 'VERIFIED'
            ? 'KYC_APPROVED'
            : decision === 'REJECTED'
              ? 'KYC_REJECTED'
              : 'KYC_DECISION',
        title:
          decision === 'VERIFIED'
            ? 'Dossier KYC approuvé'
            : decision === 'REJECTED'
              ? 'Dossier KYC refusé'
              : 'Complément KYC demandé',
        reference: sub.id,
        method: sub.documentType,
        status: decision,
        targetUserId: sub.userId,
        targetUserName: sub.userName,
        details: finalNote.slice(0, 200),
      });

      setZoomedPhoto(null);
      onNavigate?.('/admin/kyc');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `kyc_submissions/${sub.id}`);
    } finally {
      setSubmittingDecision(false);
    }
  };

  const matchedUser = useMemo(
    () => (inspectingSub ? users.find((u) => u.uid === inspectingSub.userId) : undefined),
    [inspectingSub, users],
  );

  const renderAttachmentSummary = (s: KycSubmission) => {
    const parts = [
      s.hasFrontPhoto && 'Recto',
      s.hasBackPhoto && 'Verso',
      s.hasSelfiePhoto && 'Visage',
    ].filter(Boolean) as string[];
    if (parts.length > 0) return parts.join(' · ');
    return s.selfieAttached ? 'Selfie déclaré' : 'Sans photo';
  };

  // Dedicated KYC Inspection Page (/admin/kyc/:id)
  if (selectedKycId) {
    if (!inspectingSub) {
      return (
        <div className="space-y-5">
          <AdminPageHeader
            icon={ShieldCheck}
            title="Dossier KYC introuvable"
            subtitle="Ce dossier n’existe pas ou a été supprimé."
            actions={
              <button
                type="button"
                onClick={() => onNavigate?.('/admin/kyc')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#1B2F52] bg-white dark:bg-[#0D1A30] night:bg-[#081226] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Retour aux dossiers KYC</span>
              </button>
            }
          />
          <AdminPanelCard title="Revue KYC">
            <AdminEmptyState icon={ShieldCheck} message="Aucun dossier KYC trouvé pour cet identifiant." />
          </AdminPanelCard>
        </div>
      );
    }

    return (
      <div className="space-y-5">
        <AdminPageHeader
          icon={ShieldCheck}
          title={`Vérification KYC — ${inspectingSub.userName}`}
          subtitle={`Dossier ${inspectingSub.id} · soumis le ${new Date(inspectingSub.createdAt).toLocaleString('fr-FR')}`}
          actions={
            <>
              <StatusText status={inspectingSub.status} />
              <button
                type="button"
                onClick={() => {
                  setZoomedPhoto(null);
                  onNavigate?.('/admin/kyc');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#1B2F52] bg-white dark:bg-[#0D1A30] night:bg-[#081226] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Retour aux dossiers KYC</span>
              </button>
            </>
          }
        />

        <AdminPanelCard
          title="Inspection complète du dossier"
          subtitle="Vérifiez le profil client, les pièces justificatives et le selfie avant de statuer"
        >
          <div className="space-y-6">
              {/* 1. Profil complet du client */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 night:border-[#1B2F52] bg-slate-50/60 dark:bg-slate-800/50 night:bg-[#050C1B] p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] uppercase tracking-wide">
                  <User className="w-4 h-4 text-[#1565FF] dark:text-blue-400 night:text-blue-400" />
                  <span>Informations du profil client</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <span className="text-slate-400 dark:text-slate-500 night:text-[#6E85B3] block">Nom complet</span>
                    <span className="font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      {matchedUser
                        ? `${matchedUser.firstName} ${matchedUser.lastName}`.trim()
                        : inspectingSub.userName}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 dark:text-slate-500 night:text-[#6E85B3] block">E-mail</span>
                    <span className="font-medium text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] break-all">
                      {matchedUser?.email || 'Non renseigné'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 dark:text-slate-500 night:text-[#6E85B3] block">Téléphone</span>
                    <span className="font-mono font-medium text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                      {matchedUser?.phone || 'Non renseigné'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 dark:text-slate-500 night:text-[#6E85B3] block">Pays & Ville</span>
                    <span className="font-medium text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                      {matchedUser?.country || inspectingSub.country}
                      {matchedUser?.city ? ` · ${matchedUser.city}` : ''}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 dark:text-slate-500 night:text-[#6E85B3] block">Date de naissance</span>
                    <span className="font-medium text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                      {matchedUser?.birthDate || 'Non renseignée'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 dark:text-slate-500 night:text-[#6E85B3] block">Statut du compte</span>
                    <span className="font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      {matchedUser?.accountStatus || 'ACTIVE'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 dark:text-slate-500 night:text-[#6E85B3] block">Niveau KYC actuel</span>
                    <span className="font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      Niveau {matchedUser?.kycLevel ?? 0} ({matchedUser?.kycStatus || 'UNVERIFIED'})
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 dark:text-slate-500 night:text-[#6E85B3] block">Score de risque</span>
                    <span className="font-mono font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      {matchedUser ? `${matchedUser.riskScore} / 100` : 'N/A'}
                    </span>
                  </div>
                </div>
              </div>

              {/* 2. Détails de la pièce soumise */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 night:border-[#1B2F52] bg-white dark:bg-slate-950/60 night:bg-[#050C1B] p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] uppercase tracking-wide">
                  <ShieldCheck className="w-4 h-4 text-[#1565FF] dark:text-blue-400 night:text-blue-400" />
                  <span>Données déclarées sur la pièce</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <span className="text-slate-400 dark:text-slate-500 night:text-[#6E85B3] block">Type de pièce</span>
                    <span className="font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      {inspectingSub.documentType}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 dark:text-slate-500 night:text-[#6E85B3] block">Numéro de pièce</span>
                    <span className="font-mono font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      {inspectingSub.documentNumber}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 dark:text-slate-500 night:text-[#6E85B3] block">Pays d’émission</span>
                    <span className="font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      {inspectingSub.country}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 dark:text-slate-500 night:text-[#6E85B3] block">Dernière mise à jour</span>
                    <span className="font-medium text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] tabular-nums">
                      {new Date(inspectingSub.updatedAt).toLocaleString('fr-FR')}
                    </span>
                  </div>
                </div>
                {inspectingSub.notes && (
                  <div className="pt-2 border-t border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52] text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                    <span className="font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      Précisions du client :{' '}
                    </span>
                    {inspectingSub.notes}
                  </div>
                )}
              </div>

              {/* 3. Photos de la pièce et du visage */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] uppercase tracking-wide">
                    <Camera className="w-4 h-4 text-[#1565FF] dark:text-blue-400 night:text-blue-400" />
                    <span>Pièces photographiques & selfie visage</span>
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                    Cliquez sur une photo pour l’agrandir
                  </span>
                </div>

                {loadingPhotos ? (
                  <div className="p-8 rounded-xl border border-slate-200 dark:border-slate-800 night:border-[#1B2F52] bg-slate-50 dark:bg-slate-800/50 night:bg-[#050C1B] text-center text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                    Chargement des photos de la pièce et du visage...
                  </div>
                ) : photosError ? (
                  <div className="p-4 rounded-xl border border-red-200 dark:border-red-800/70 night:border-red-800/70 bg-red-50 dark:bg-red-950/50 night:bg-red-950/50 text-xs text-red-700 dark:text-red-300 night:text-red-300">
                    {photosError}
                  </div>
                ) : loadedPhotos.length === 0 ? (
                  <div className="p-5 rounded-xl border border-amber-200 dark:border-amber-800/70 night:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/40 night:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200 night:text-amber-200">
                    Aucune photo n’a été jointe à cet ancien dossier déclaratif. Demandez un complément
                    d’information (« Infos+ ») si vous souhaitez recevoir les photos de la pièce et du visage.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {loadedPhotos.map((ph) => (
                      <button
                        key={ph.id}
                        type="button"
                        onClick={() => setZoomedPhoto(ph)}
                        className="group text-left rounded-xl border border-slate-200 dark:border-slate-800 night:border-[#1B2F52] overflow-hidden bg-slate-50 dark:bg-slate-950 night:bg-[#050C1B] hover:border-[#1565FF] transition-colors cursor-pointer"
                      >
                        <div className="relative aspect-[4/3] bg-slate-900/5 dark:bg-slate-950 night:bg-[#060B17]">
                          <img
                            src={ph.dataUrl}
                            alt={ph.label}
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-950/75 text-white text-[11px] font-semibold opacity-90 group-hover:opacity-100">
                            <ZoomIn className="w-3 h-3" />
                            Agrandir
                          </span>
                        </div>
                        <div className="px-3.5 py-2.5 flex items-center justify-between text-xs bg-white dark:bg-slate-900 night:bg-[#081226] border-t border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52]">
                          <span className="font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                            {ph.label}
                          </span>
                          <span className="text-[11px] text-slate-400 dark:text-slate-500 night:text-[#6E85B3] tabular-nums">
                            {Math.round(ph.sizeBytes / 1024)} Ko
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* 4. Note de conformité & confirmation */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 night:border-[#1B2F52] bg-slate-50/70 dark:bg-slate-800/50 night:bg-[#050C1B] p-4 space-y-4">
                <div>
                  <label className="block text-xs font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] mb-1.5">
                    Note de décision conformité (transmise au client et journalisée)
                  </label>
                  <textarea
                    rows={2}
                    value={decisionNote}
                    onChange={(e) => setDecisionNote(e.target.value)}
                    placeholder="Ex. Pièce valide et selfie conforme à la photo d’identité."
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-white dark:bg-slate-950 night:bg-[#081226] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2.5">
                  <button
                    type="button"
                    disabled={submittingDecision}
                    onClick={() => {
                      setZoomedPhoto(null);
                      onNavigate?.('/admin/kyc');
                    }}
                    className="px-4 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-900 night:bg-[#081226] text-slate-700 dark:text-slate-200 night:text-[#E6EEFF] rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 night:hover:bg-[#0E1C38] cursor-pointer"
                  >
                    Retour sans modifier
                  </button>
                  <button
                    type="button"
                    disabled={submittingDecision}
                    onClick={() => reviewKyc(inspectingSub, 'REJECTED', decisionNote)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-red-700 dark:text-red-300 night:text-red-300 bg-white dark:bg-red-950/40 night:bg-red-950/40 border border-red-200 dark:border-red-800/70 night:border-red-800/70 rounded-xl hover:bg-red-50 dark:hover:bg-red-950/70 night:hover:bg-red-950/70 disabled:opacity-50 cursor-pointer"
                  >
                    <XCircle className="w-4 h-4" />
                    <span>Refuser le dossier</span>
                  </button>
                  <button
                    type="button"
                    disabled={submittingDecision}
                    onClick={() => reviewKyc(inspectingSub, 'MORE_INFO', decisionNote)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold border border-amber-300 dark:border-amber-800/70 night:border-amber-800/70 bg-amber-50 dark:bg-amber-950/50 night:bg-amber-950/50 text-amber-900 dark:text-amber-300 night:text-amber-300 rounded-xl hover:bg-amber-100 dark:hover:bg-amber-900/50 night:hover:bg-amber-900/50 disabled:opacity-50 cursor-pointer"
                  >
                    <Clock className="w-4 h-4" />
                    <span>Demander Infos+</span>
                  </button>
                  <button
                    type="button"
                    disabled={submittingDecision}
                    onClick={() => reviewKyc(inspectingSub, 'VERIFIED', decisionNote)}
                    className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold bg-emerald-700 text-white rounded-xl hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{submittingDecision ? 'Enregistrement...' : 'Confirmer & valider le KYC'}</span>
                  </button>
                </div>
              </div>
            </div>
        </AdminPanelCard>

        {zoomedPhoto && (
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/85 p-4"
            onClick={() => setZoomedPhoto(null)}
          >
            <div
              className="relative max-w-4xl w-full bg-white dark:bg-slate-900 night:bg-[#081226] border border-slate-200 dark:border-slate-800 night:border-[#1B2F52] rounded-2xl overflow-hidden shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-3 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52] flex items-center justify-between">
                <p className="text-sm font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                  {zoomedPhoto.label}
                </p>
                <button
                  type="button"
                  onClick={() => setZoomedPhoto(null)}
                  className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] hover:bg-slate-100 dark:hover:bg-slate-800 night:hover:bg-[#0E1C38] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="bg-slate-950 flex items-center justify-center max-h-[78vh]">
                <img
                  src={zoomedPhoto.dataUrl}
                  alt={zoomedPhoto.label}
                  className="max-h-[78vh] w-auto object-contain"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <AdminPageHeader
        icon={ShieldCheck}
        title="Revue des dossiers KYC"
        subtitle="Visualisez l’identité du client, ses pièces et son selfie avant toute décision"
      />

      <AdminKpiStrip items={kpis} />

      <AdminFilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Rechercher par client, numéro de pièce ou pays..."
        filters={
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
          >
            <option value="ALL">Tous statuts</option>
            <option value="PENDING">En attente</option>
            <option value="VERIFIED">Vérifiés</option>
            <option value="MORE_INFO">Complément requis</option>
            <option value="REJECTED">Refusés</option>
          </select>
        }
      />

      <AdminPanelCard title={`Dossiers soumis (${filtered.length})`} noPadding>
        {filtered.length === 0 ? (
          <AdminEmptyState icon={ShieldCheck} message="Aucun dossier KYC soumis pour ces critères." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/70 night:bg-[#050C1B] border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52] text-xs font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                <tr>
                  <th className="px-4 py-3">Client</th>
                  <th className="px-4 py-3">Document</th>
                  <th className="px-4 py-3">Pièces jointes</th>
                  <th className="px-4 py-3">Pays</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Statut</th>
                  <th className="px-4 py-3 text-right">Inspection & décision</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52] night:divide-[#1B2F52]">
                {filtered.map((s) => (
                  <tr
                    key={s.id}
                    onClick={() => openInspection(s)}
                    className="hover:bg-slate-50/90 dark:hover:bg-slate-800/50 night:hover:bg-[#0E1C38] cursor-pointer transition-colors"
                  >
                    <td className="px-4 py-3 font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      {s.userName}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                      {s.documentType} · {s.documentNumber}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <Camera className="w-3.5 h-3.5 text-[#1565FF] dark:text-blue-400 night:text-blue-400" />
                        {renderAttachmentSummary(s)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-[#061224] dark:text-slate-200 night:text-[#E6EEFF]">
                      {s.country}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] tabular-nums">
                      {new Date(s.createdAt).toLocaleDateString('fr-FR')}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText status={s.status} />
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openInspection(s);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-[#1565FF] text-white rounded-lg hover:bg-[#061224] dark:hover:bg-blue-500 night:hover:bg-blue-500 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Examiner & décider</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </AdminPanelCard>
    </div>
  );
};

