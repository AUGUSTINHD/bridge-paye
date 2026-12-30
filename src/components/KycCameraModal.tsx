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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4">
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 night:bg-[#0B1224] rounded-2xl border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 night:border-[#1E2E4F] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-[#1D63ED] dark:text-blue-400 flex items-center justify-center">
              <Camera className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-display font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] text-sm">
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
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 night:hover:bg-[#101A33] cursor-pointer"
            aria-label="Fermer la caméra"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {error ? (
            <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-900 dark:text-amber-200">
              {error}
            </div>
          ) : (
            <div className="relative rounded-xl overflow-hidden bg-slate-950 aspect-video flex items-center justify-center">
              <video
                ref={videoRef}
                playsInline
                muted
                onLoadedMetadata={() => setReady(true)}
                className={`w-full h-full object-cover ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`}
              />
              {!ready && (
                <span className="absolute text-xs text-slate-300">Initialisation caméra...</span>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#101A33] cursor-pointer"
            >
              Annuler
            </button>
            {!error && (
              <button
                type="button"
                disabled={!ready}
                onClick={handleSnap}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-[#1D63ED] text-white rounded-xl hover:bg-[#0B1F3A] dark:hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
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
