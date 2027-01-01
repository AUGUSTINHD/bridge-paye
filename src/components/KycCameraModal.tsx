import React, { useEffect, useRef, useState } from 'react';
import { Camera, X, RotateCcw } from 'lucide-react';
import { prepareKycCanvasSnapshot, type PreparedKycImage } from '../lib/kycMedia.ts';

interface KycCameraModalProps {
  open: boolean;
  title: string;
  facingMode: 'user' | 'environment';
  defaultFileName: string;
  onCapture: (img: PreparedKycImage) => void;
  onClose: () => void;
}

export const KycCameraModal: React.FC<KycCameraModalProps> = ({
  open,
  title,
  facingMode,
  defaultFileName,
  onCapture,
  onClose,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setError(null);
    setReady(false);

    if (!navigator.mediaDevices?.getUserMedia) {
      setError('La caméra directe n’est pas disponible sur ce navigateur. Utilisez le bouton Importer une photo.');
      return;
    }

    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      })
      .then((stream) => {
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {
            // Auto-play handled on loadedmetadata
          });
        }
        setReady(true);
      })
      .catch(() => {
        if (active) {
          setError('Accès caméra refusé ou indisponible. Vous pouvez importer un fichier photo depuis votre appareil.');
        }
      });

    return () => {
      active = false;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [open, facingMode]);

  if (!open) return null;

  const handleSnap = () => {
    if (!videoRef.current) return;
    try {
      const prepared = prepareKycCanvasSnapshot(videoRef.current, defaultFileName);
      onCapture(prepared);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec de la capture.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#061224]/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg bg-white dark:bg-[#0D1A30] night:bg-[#081226] rounded-[26px] border border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#EEF4FF] dark:bg-[#1565FF]/15 text-[#1565FF] dark:text-sky-400 flex items-center justify-center">
              <Camera className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-display font-bold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] text-sm">
                {title}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                Cadrez clairement dans un endroit bien éclairé
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-[#F4F7FB] dark:hover:bg-[#132544] cursor-pointer transition-colors"
            aria-label="Fermer la caméra"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {error ? (
            <div className="p-4 rounded-[16px] bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-900 dark:text-amber-200">
              {error}
            </div>
          ) : (
            <div className="relative rounded-[18px] overflow-hidden bg-[#061224] aspect-video flex items-center justify-center">
              <video
                ref={videoRef}
                playsInline
                muted
                onLoadedMetadata={() => setReady(true)}
                className={`w-full h-full object-cover ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`}
              />
              {!ready && (
                <span className="absolute text-xs text-blue-100/80">Initialisation caméra...</span>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 text-xs font-semibold border border-[#DCE5F4] dark:border-[#1E3354] rounded-full text-[#061224] dark:text-slate-200 hover:bg-[#F4F7FB] dark:hover:bg-[#132544] cursor-pointer"
            >
              Annuler
            </button>
            {!error && (
              <button
                type="button"
                disabled={!ready}
                onClick={handleSnap}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold bg-[#1565FF] text-white rounded-full hover:bg-[#0D4FD6] disabled:opacity-50 cursor-pointer shadow-[0_8px_20px_rgba(21,101,255,0.28)]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Capturer la photo</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
