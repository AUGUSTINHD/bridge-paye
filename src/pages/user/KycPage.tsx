import React, { useMemo, useState } from "react";
import { collection, doc, getDocs, writeBatch } from "firebase/firestore";
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  Globe2,
  Shield,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { notifyTelegramEvent } from "../../lib/telegram.ts";
import { db, handleFirestoreError, OperationType } from "../../lib/firebase.ts";
import { DEFAULT_COUNTRIES } from "../../data/catalog.ts";
import { prepareKycImageFile, type PreparedKycImage } from "../../lib/kycMedia.ts";
import { useAuth } from "../../context/AuthContext.tsx";
import { StatusText } from "../../components/StatusText.tsx";
import { KycCameraModal } from "../../components/KycCameraModal.tsx";
import {
  DashboardEmptyState,
  DashboardKpiStrip,
  DashboardPageHeader,
  DashboardPanelCard,
} from "../../components/DashboardUi.tsx";
import type { KycPhoto, KycPhotoKind, KycSubmission } from "../../types/brige.ts";

export const KycPage: React.FC<{ submissions: KycSubmission[] }> = ({ submissions }) => {
  const { profile } = useAuth();
  const [docType, setDocType] = useState<'CNI' | 'PASSPORT' | 'PERMIT'>('CNI');
  const [docNumber, setDocNumber] = useState('');
  const [country, setCountry] = useState(profile?.country || 'CM');
  const [notes, setNotes] = useState('');

  const [frontPhoto, setFrontPhoto] = useState<PreparedKycImage | null>(null);
  const [backPhoto, setBackPhoto] = useState<PreparedKycImage | null>(null);
  const [selfiePhoto, setSelfiePhoto] = useState<PreparedKycImage | null>(null);
  const [processingSlot, setProcessingSlot] = useState<KycPhotoKind | null>(null);
  const [cameraTarget, setCameraTarget] = useState<KycPhotoKind | null>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const [previewSub, setPreviewSub] = useState<KycSubmission | null>(null);
  const [previewPhotos, setPreviewPhotos] = useState<KycPhoto[]>([]);
  const [loadingPreview, setLoadingPreview] = useState(false);

  const backRequired = docType !== 'PASSPORT';

  const docLabels = useMemo(() => {
    if (docType === 'PASSPORT') {
      return {
        frontTitle: 'Page d’identité du passeport',
        frontHint: 'Page principale avec photo et bande MRZ lisible',
        backTitle: 'Page visa / cachet (facultatif)',
        backHint: 'Optionnel pour le passeport',
      };
    }
    if (docType === 'PERMIT') {
      return {
        frontTitle: 'Recto du permis de conduire',
        frontHint: 'Face avant nette, sans reflet ni coupure',
        backTitle: 'Verso du permis de conduire',
        backHint: 'Face arrière complète et lisible',
      };
    }
    return {
      frontTitle: 'Recto de la CNI',
      frontHint: 'Face avant avec photo et numéro lisibles',
      backTitle: 'Verso de la CNI',
      backHint: 'Face arrière complète avec signature/cachet',
    };
  }, [docType]);

  const setSlotPhoto = (slot: KycPhotoKind, img: PreparedKycImage | null) => {
    setErrorMsg(null);
    setSaved(false);
    if (slot === 'front') setFrontPhoto(img);
    else if (slot === 'back') setBackPhoto(img);
    else setSelfiePhoto(img);
  };

  const handleFileChange = async (slot: KycPhotoKind, file?: File | null) => {
    if (!file) return;
    setErrorMsg(null);
    setSaved(false);
    setProcessingSlot(slot);
    try {
      const prepared = await prepareKycImageFile(file);
      setSlotPhoto(slot, prepared);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Impossible de traiter cette image.');
    } finally {
      setProcessingSlot(null);
    }
  };

  const handleOpenPreview = async (sub: KycSubmission) => {
    setPreviewSub(sub);
    setPreviewPhotos([]);
    setLoadingPreview(true);
    try {
      const snap = await getDocs(collection(db, 'kyc_submissions', sub.id, 'photos'));
      const order: Record<string, number> = { front: 0, back: 1, selfie: 2 };
      const list = snap.docs
        .map((d) => d.data() as KycPhoto)
        .sort((a, b) => (order[a.id] ?? 9) - (order[b.id] ?? 9));
      setPreviewPhotos(list);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, `kyc_submissions/${sub.id}/photos`);
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setErrorMsg(null);
    setSaved(false);

    if (docNumber.trim().length < 3) {
      setErrorMsg('Veuillez renseigner un numéro de pièce valide (au moins 3 caractères).');
      return;
    }
    if (!frontPhoto) {
      setErrorMsg(`Veuillez joindre la photo : ${docLabels.frontTitle}.`);
      return;
    }
    if (backRequired && !backPhoto) {
      setErrorMsg(`Veuillez joindre la photo : ${docLabels.backTitle}.`);
      return;
    }
    if (!selfiePhoto) {
      setErrorMsg('Veuillez joindre une photo claire de votre visage (selfie de vérification).');
      return;
    }

    setSaving(true);
    try {
      const now = new Date().toISOString();
      const id = `kyc_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      const batch = writeBatch(db);

      const submissionPayload: Record<string, unknown> = {
        id,
        userId: profile.uid,
        userName: `${profile.firstName} ${profile.lastName}`.trim(),
        documentType: docType,
        documentNumber: docNumber.trim(),
        country,
        selfieAttached: true,
        hasFrontPhoto: true,
        hasBackPhoto: Boolean(backPhoto),
        hasSelfiePhoto: true,
        documentFrontName: frontPhoto.fileName,
        selfieName: selfiePhoto.fileName,
        notes: notes.trim(),
        status: 'PENDING',
        createdAt: now,
        updatedAt: now,
      };
      if (backPhoto) {
        submissionPayload.documentBackName = backPhoto.fileName;
      }

      batch.set(doc(db, 'kyc_submissions', id), submissionPayload);

      batch.set(doc(db, 'kyc_submissions', id, 'photos', 'front'), {
        id: 'front',
        submissionId: id,
        userId: profile.uid,
        label: docLabels.frontTitle,
        mimeType: frontPhoto.mimeType,
        dataUrl: frontPhoto.dataUrl,
        sizeBytes: frontPhoto.sizeBytes,
        createdAt: now,
      });

      if (backPhoto) {
        batch.set(doc(db, 'kyc_submissions', id, 'photos', 'back'), {
          id: 'back',
          submissionId: id,
          userId: profile.uid,
          label: docLabels.backTitle,
          mimeType: backPhoto.mimeType,
          dataUrl: backPhoto.dataUrl,
          sizeBytes: backPhoto.sizeBytes,
          createdAt: now,
        });
      }

      batch.set(doc(db, 'kyc_submissions', id, 'photos', 'selfie'), {
        id: 'selfie',
        submissionId: id,
        userId: profile.uid,
        label: 'Photo du visage (Selfie)',
        mimeType: selfiePhoto.mimeType,
        dataUrl: selfiePhoto.dataUrl,
        sizeBytes: selfiePhoto.sizeBytes,
        createdAt: now,
      });

      await batch.commit();

      notifyTelegramEvent({
        type: 'KYC_SUBMITTED',
        title: 'Nouveau dossier KYC soumis',
        reference: id,
        country,
        method: docType,
        status: 'PENDING',
        details: `Document : ${docType}`,
      });

      setSaved(true);
      setDocNumber('');
      setNotes('');
      setFrontPhoto(null);
      setBackPhoto(null);
      setSelfiePhoto(null);
    } catch (err) {
      setErrorMsg('Échec de l’envoi du dossier KYC. Vérifiez votre connexion et réessayez.');
      handleFirestoreError(err, OperationType.CREATE, 'kyc_submissions');
    } finally {
      setSaving(false);
    }
  };

  const renderPhotoCard = (
    slot: KycPhotoKind,
    title: string,
    hint: string,
    required: boolean,
    photo: PreparedKycImage | null,
  ) => {
    const busy = processingSlot === slot;
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-slate-50/40 dark:bg-slate-800/40 night:bg-[#050C1B] p-3.5 flex flex-col justify-between gap-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-xs font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
              {title}{' '}
              <span className={required ? 'text-red-600 dark:text-red-400 night:text-red-400' : 'text-slate-400 dark:text-slate-400 night:text-[#8DA2CB] font-medium'}>
                {required ? '*' : '(optionnel)'}
              </span>
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] mt-0.5">{hint}</p>
          </div>
          {photo && (
            <button
              type="button"
              onClick={() => setSlotPhoto(slot, null)}
              className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/50 cursor-pointer"
              title="Retirer cette photo"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {photo ? (
          <div className="space-y-2">
            <div className="relative rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-900 night:bg-[#081226] aspect-[16/10]">
              <img
                src={photo.dataUrl}
                alt={title}
                className="w-full h-full object-cover"
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
              <span className="truncate max-w-[140px] font-medium text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">{photo.fileName}</span>
              <span className="tabular-nums">{Math.round(photo.sizeBytes / 1024)} Ko</span>
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 night:border-[#1E3354] bg-white/80 dark:bg-slate-900/70 night:bg-[#081226]/80 aspect-[16/10] flex flex-col items-center justify-center text-center px-3">
            <Camera className="w-5 h-5 text-slate-400 dark:text-slate-500 night:text-[#8DA2CB] mb-1.5" />
            <p className="text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
              {busy ? 'Compression de la photo...' : 'Aucune photo ajoutée'}
            </p>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          <label className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-900 night:bg-[#081226] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 night:hover:bg-[#0E1C38] cursor-pointer">
            <Upload className="w-3.5 h-3.5 text-[#1565FF] dark:text-blue-400 night:text-blue-400" />
            <span>{photo ? 'Remplacer' : 'Importer'}</span>
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              disabled={busy || saving}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                handleFileChange(slot, f);
              }}
            />
          </label>
          <button
            type="button"
            disabled={busy || saving}
            onClick={() => setCameraTarget(slot)}
            className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold bg-[#061224] dark:bg-[#1565FF] text-white rounded-lg hover:bg-[#1565FF] dark:hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Caméra</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <DashboardPageHeader
        icon={ShieldCheck}
        title="Vérification d’identité (KYC)"
        subtitle="Joignez les photos de votre pièce d’identité et de votre visage pour débloquer les retraits illimités et plafonds supérieurs."
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7">
          <DashboardPanelCard
            title="Nouveau dossier KYC"
            subtitle="Pièce d’identité officielle + photo de votre visage requises"
          >
            <form onSubmit={handleSubmit} className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Type de document</label>
                  <select
                    value={docType}
                    onChange={(e) => setDocType(e.target.value as 'CNI' | 'PASSPORT' | 'PERMIT')}
                    className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
                  >
                    <option value="CNI">Carte Nationale d’Identité (CNI)</option>
                    <option value="PASSPORT">Passeport</option>
                    <option value="PERMIT">Permis de conduire</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Numéro de pièce</label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    value={docNumber}
                    onChange={(e) => setDocNumber(e.target.value)}
                    placeholder="Ex. 109482716"
                    className="w-full px-3.5 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Pays d’émission</label>
                  <select
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
                  >
                    {DEFAULT_COUNTRIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                    Justificatifs photographiques obligatoires
                  </p>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                    Compression sécurisée automatique
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {renderPhotoCard(
                    'front',
                    docLabels.frontTitle,
                    docLabels.frontHint,
                    true,
                    frontPhoto,
                  )}
                  {renderPhotoCard(
                    'back',
                    docLabels.backTitle,
                    docLabels.backHint,
                    backRequired,
                    backPhoto,
                  )}
                  {renderPhotoCard(
                    'selfie',
                    'Photo du visage (Selfie)',
                    'Visage centré, bien éclairé, sans lunettes ni masque',
                    true,
                    selfiePhoto,
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">
                  Informations complémentaires (adresse, justificatif d’activité)
                </label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Précisions utiles pour l’équipe conformité..."
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
                />
              </div>

              {errorMsg && (
                <div className="flex items-center gap-2 text-xs text-red-700 dark:text-red-300 night:text-red-300 bg-red-50 dark:bg-red-950/50 night:bg-red-950/50 border border-red-200 dark:border-red-900 night:border-red-900 rounded-xl p-3">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {saved && (
                <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300 night:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/45 night:bg-emerald-950/45 border border-emerald-200 dark:border-emerald-900 night:border-emerald-900 rounded-xl p-3">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Dossier KYC et photos transmis avec succès à l’équipe Conformité.</span>
                </div>
              )}

              <button
                type="submit"
                disabled={saving || processingSlot !== null}
                className="px-5 py-2.5 text-xs font-bold bg-[#1565FF] text-white rounded-full shadow-[0_6px_16px_rgba(21,101,255,0.22)] hover:bg-[#061224] dark:hover:bg-blue-500 night:hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Envoi du dossier et des photos...' : 'Soumettre mon dossier KYC'}
              </button>
            </form>
          </DashboardPanelCard>
        </div>

        <div className="lg:col-span-5">
          <DashboardPanelCard
            title="Historique de mes soumissions"
            subtitle={`${submissions.length} dossier(s)`}
            noPadding
          >
            {submissions.length === 0 ? (
              <DashboardEmptyState
                icon={ShieldCheck}
                message="Aucune soumission KYC enregistrée pour le moment."
              />
            ) : (
              <div className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52] night:divide-[#1B2F52]">
                {submissions.map((s) => (
                  <div key={s.id} className="p-4 flex items-center justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <p className="font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] truncate">
                        {s.documentType} · {s.documentNumber}
                      </p>
                      <p className="text-[11px] text-slate-400 dark:text-slate-400 night:text-[#8DA2CB] tabular-nums mt-0.5">
                        {new Date(s.createdAt).toLocaleDateString('fr-FR')} ·{' '}
                        {s.hasFrontPhoto || s.hasSelfiePhoto
                          ? `${[s.hasFrontPhoto && 'Recto', s.hasBackPhoto && 'Verso', s.hasSelfiePhoto && 'Visage'].filter(Boolean).join(' + ')}`
                          : 'Dossier déclaratif'}
                      </p>
                      {s.reviewNotes && <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] mt-1">{s.reviewNotes}</p>}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <StatusText status={s.status} />
                      <button
                        type="button"
                        onClick={() => handleOpenPreview(s)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-lg text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#0E1C38] cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5 text-[#1565FF] dark:text-blue-400 night:text-blue-400" />
                        <span>Voir</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </DashboardPanelCard>
        </div>
      </div>

      <DashboardKpiStrip
        items={[
          {
            label: 'Statut KYC actuel',
            value: profile?.kycStatus || 'UNVERIFIED',
            subtext: 'Décision conformité',
            tone: 'emerald',
            icon: ShieldCheck,
          },
          {
            label: 'Niveau de vérification',
            value: `${profile?.kycLevel ?? 0} / 3`,
            subtext: 'Palier de plafonds actif',
            tone: 'blue',
            icon: Shield,
          },
          {
            label: 'Dossiers soumis',
            value: submissions.length,
            subtext: `${submissions.filter((s) => s.status === 'PENDING').length} en cours de revue`,
            tone: 'violet',
            icon: FileText,
          },
          {
            label: 'Pays du profil',
            value: profile?.country || 'CM',
            subtext: 'Juridiction rattachée',
            tone: 'amber',
            icon: Globe2,
          },
        ]}
      />

      <KycCameraModal
        open={cameraTarget !== null}
        title={
          cameraTarget === 'selfie'
            ? 'Capturer la photo de votre visage'
            : cameraTarget === 'back'
              ? docLabels.backTitle
              : docLabels.frontTitle
        }
        facingMode={cameraTarget === 'selfie' ? 'user' : 'environment'}
        defaultFileName={`kyc-${cameraTarget || 'photo'}.jpg`}
        onCapture={(img) => {
          if (cameraTarget) setSlotPhoto(cameraTarget, img);
        }}
        onClose={() => setCameraTarget(null)}
      />

      {previewSub && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 night:bg-[#081226] rounded-2xl border border-slate-200 dark:border-slate-800 night:border-[#1B2F52] shadow-2xl">
            <div className="px-5 py-4 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52] flex items-center justify-between sticky top-0 bg-white dark:bg-slate-900 night:bg-[#081226] z-10">
              <div>
                <h3 className="font-display font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] text-base">
                  Mon dossier {previewSub.documentType} · {previewSub.documentNumber}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                  Soumis le {new Date(previewSub.createdAt).toLocaleString('fr-FR')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewSub(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 night:hover:bg-[#0E1C38] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 dark:bg-slate-800/70 night:bg-[#050C1B] rounded-xl p-3.5 border border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52]">
                <div>
                  <span className="text-slate-400 dark:text-slate-400 night:text-[#8DA2CB] block">Statut</span>
                  <StatusText status={previewSub.status} />
                </div>
                <div>
                  <span className="text-slate-400 dark:text-slate-400 night:text-[#8DA2CB] block">Pièce</span>
                  <span className="font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">{previewSub.documentType}</span>
                </div>
                <div>
                  <span className="text-slate-400 dark:text-slate-400 night:text-[#8DA2CB] block">Numéro</span>
                  <span className="font-mono font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">{previewSub.documentNumber}</span>
                </div>
                <div>
                  <span className="text-slate-400 dark:text-slate-400 night:text-[#8DA2CB] block">Pays</span>
                  <span className="font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">{previewSub.country}</span>
                </div>
              </div>

              {previewSub.reviewNotes && (
                <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/40 night:bg-blue-950/40 border border-blue-100 dark:border-blue-900 night:border-blue-900 text-xs text-slate-700 dark:text-slate-200 night:text-[#B4C4E4]">
                  <span className="font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">Note Conformité : </span>
                  {previewSub.reviewNotes}
                </div>
              )}

              {loadingPreview ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] py-6 text-center">Chargement des photos du dossier...</p>
              ) : previewPhotos.length === 0 ? (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 night:bg-[#050C1B] border border-slate-200 dark:border-slate-700 night:border-[#1E3354] text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] text-center">
                  Aucune photo enregistrée sur ce dossier.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {previewPhotos.map((ph) => (
                    <div key={ph.id} className="rounded-xl border border-slate-200 dark:border-slate-700 night:border-[#1E3354] overflow-hidden bg-slate-50 dark:bg-slate-800/70 night:bg-[#050C1B]">
                      <div className="aspect-[4/3] bg-white dark:bg-slate-950 night:bg-[#050A14]">
                        <img
                          src={ph.dataUrl}
                          alt={ph.label}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="px-3 py-2 text-[11px] font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                        {ph.label}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

