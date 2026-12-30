import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, QrCode, Upload, X } from 'lucide-react';

interface QrScannerModalProps {
  open: boolean;
  onDetected: (payload: string) => void;
  onClose: () => void;
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({ open, onDetected, onClose }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [manualInput, setManualInput] = useState('');
  const [uploadError, setUploadError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      setCameraActive(false);
      return;
    }

    let cancelled = false;
    let timerId: number | null = null;

    const startCamera = async () => {
      setCameraError(null);
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError(
          'La caméra n’est pas disponible sur ce navigateur. Vous pouvez importer une image QR ou coller le code ci-dessous.',
        );
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
          setCameraActive(true);
        }

        const scanFrame = () => {
          if (cancelled) return;
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (video && canvas && video.readyState >= 2 && video.videoWidth > 0) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const decoded = jsQR(imgData.data, imgData.width, imgData.height);
              if (decoded?.data) {
                onDetected(decoded.data);
                return;
              }
            }
          }
          timerId = window.setTimeout(scanFrame, 200);
        };
        timerId = window.setTimeout(scanFrame, 300);
      } catch {
        if (!cancelled) {
          setCameraError(
            'Accès caméra refusé ou indisponible. Importez l’image du QR Code BRIDGE ou saisissez le code manuellement.',
          );
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [open, onDetected]);

  if (!open) return null;

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError(null);

    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Impossible de lire le fichier.'));
        reader.readAsDataURL(file);
      });

      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Image QR invalide.'));
        image.src = dataUrl;
      });

      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Contexte graphique indisponible.');
      ctx.drawImage(img, 0, 0);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const decoded = jsQR(imageData.data, imageData.width, imageData.height);
      if (!decoded?.data) {
        setUploadError('Aucun QR Code BRIDGE détecté sur cette image.');
        return;
      }
      onDetected(decoded.data);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Erreur de lecture du QR Code.');
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    onDetected(manualInput.trim());
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Scanner un QR Code BRIDGE"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 night:bg-[#0B1224] rounded-2xl border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 night:border-[#1E2E4F] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-[#1D63ED] dark:text-blue-400 flex items-center justify-center">
              <QrCode className="w-4 h-4" />
            </span>
            <div>
              <h3 className="font-display text-sm font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                Scanner un QR Code BRIDGE
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                Visez le QR Code d’un utilisateur BRIDGE pour lui envoyer de l’argent
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 night:hover:bg-[#101A33] cursor-pointer"
            aria-label="Fermer le scanner"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="relative rounded-xl overflow-hidden bg-slate-900 aspect-video flex items-center justify-center">
            <video
              ref={videoRef}
              playsInline
              muted
              className="w-full h-full object-cover"
            />
            <canvas ref={canvasRef} className="hidden" />
            {cameraActive && (
              <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                <div className="w-40 h-40 border-2 border-emerald-400 rounded-2xl shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
              </div>
            )}
            {!cameraActive && !cameraError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-white/80 text-xs gap-2">
                <Camera className="w-6 h-6 animate-pulse" />
                <span>Activation de la caméra...</span>
              </div>
            )}
          </div>

          {cameraError && (
            <p className="text-xs text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 rounded-xl p-3">
              {cameraError}
            </p>
          )}

          <div className="flex items-center justify-between gap-3">
            <label className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold border border-slate-200 dark:border-slate-700 night:border-[#1E2E4F] rounded-xl bg-slate-50 dark:bg-slate-800/70 night:bg-[#070D1B] hover:bg-slate-100 dark:hover:bg-slate-800 night:hover:bg-[#101A33] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] cursor-pointer transition-colors">
              <Upload className="w-4 h-4 text-[#1D63ED] dark:text-blue-400" />
              <span>Importer une image QR</span>
              <input
                type="file"
                accept="image/*"
                onChange={handleImageUpload}
                className="sr-only"
              />
            </label>
          </div>

          {uploadError && (
            <p className="text-xs text-red-700 dark:text-red-200 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 rounded-xl p-2.5">
              {uploadError}
            </p>
          )}

          <form
            onSubmit={handleManualSubmit}
            className="pt-2 border-t border-slate-100 dark:border-slate-800 night:border-[#1E2E4F] space-y-2"
          >
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
              Ou coller le code QR / identifiant PayCode (ex: BRG-U-...)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
                placeholder="BRIDGE_PAY:... ou BRG-U-XXXXXX"
                className="flex-1 px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl"
              />
              <button
                type="submit"
                className="px-4 py-2 text-xs font-bold bg-[#1D63ED] text-white rounded-xl hover:bg-[#0B1F3A] dark:hover:bg-blue-500 cursor-pointer"
              >
                Valider
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
