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
      className="fixed inset-0 z-50 bg-[#061224]/75 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Scanner un QR Code BRIDGE"
    >
      <div className="w-full max-w-md bg-white dark:bg-[#0D1A30] night:bg-[#081226] rounded-[26px] border border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-2xl bg-[#EEF4FF] dark:bg-[#1565FF]/15 text-[#1565FF] dark:text-sky-400 flex items-center justify-center">
              <QrCode className="w-5 h-5" />
            </span>
            <div>
              <h3 className="font-display text-sm font-bold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF]">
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
            className="p-1.5 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-[#F4F7FB] dark:hover:bg-[#132544] cursor-pointer transition-colors"
            aria-label="Fermer le scanner"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div className="relative rounded-[18px] overflow-hidden bg-[#061224] aspect-video flex items-center justify-center">
            <video
              ref={videoRef}
              playsInline
              muted
              className="w-full h-full object-cover"
            />
            <canvas ref={canvasRef} className="hidden" />
            {cameraActive && (
              <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                <div className="w-40 h-40 border-2 border-[#38BDF8] rounded-2xl shadow-[0_0_0_9999px_rgba(6,18,36,0.45)]" />
              </div>
            )}
            {!cameraActive && !cameraError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-white/80 text-xs gap-2">
                <Camera className="w-6 h-6 animate-pulse text-[#38BDF8]" />
                <span>Activation de la caméra...</span>
              </div>
            )}
          </div>

          {cameraError && (
            <p className="text-xs text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 rounded-[14px] p-3">
              {cameraError}
            </p>
          )}

          <div className="flex items-center justify-between gap-3">
            <label className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold border border-[#DCE5F4] dark:border-[#1E3354] night:border-[#1A2D50] rounded-full bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] hover:bg-[#EEF4FF] dark:hover:bg-[#132544] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] cursor-pointer transition-colors">
              <Upload className="w-4 h-4 text-[#1565FF] dark:text-sky-400" />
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
            <p className="text-xs text-rose-700 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 rounded-[14px] p-3">
              {uploadError}
            </p>
          )}

          <form
            onSubmit={handleManualSubmit}
            className="pt-3 border-t border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] space-y-2.5"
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
                className="flex-1 px-3.5 py-2.5 text-xs font-mono bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] text-[#061224] dark:text-white border border-[#DCE5F4] dark:border-[#1E3354] rounded-[14px] focus:outline-none focus:border-[#1565FF]"
              />
              <button
                type="submit"
                className="px-5 py-2.5 text-xs font-bold bg-[#1565FF] text-white rounded-full hover:bg-[#0D4FD6] cursor-pointer shadow-[0_6px_16px_rgba(21,101,255,0.26)]"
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
