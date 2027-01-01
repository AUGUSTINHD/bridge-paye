import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Download, Printer, Check } from 'lucide-react';

interface QrCodeCanvasProps {
  url: string;
  title: string;
  reference: string;
  amountLabel: string;
}

export const QrCodeCanvas: React.FC<QrCodeCanvasProps> = ({
  url,
  title,
  reference,
  amountLabel,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!canvasRef.current) return;
    QRCode.toCanvas(canvasRef.current, url, {
      width: 220,
      margin: 2,
      color: {
        dark: '#061224',
        light: '#FFFFFF',
      },
    }).catch((err) => {
      console.error('QR generation error:', err);
    });
  }, [url]);

  const handleDownloadPng = () => {
    if (!canvasRef.current) return;
    const dataUrl = canvasRef.current.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `BRIDGE-QR-${reference}.png`;
    a.click();
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="bg-white dark:bg-[#0D1A30] night:bg-[#081226] border border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] rounded-[24px] p-6 flex flex-col items-center text-center shadow-[0_8px_28px_rgba(6,18,36,0.04)] dark:shadow-none">
      <div className="mb-3.5">
        <p className="font-display text-sm font-bold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF]">
          {title}
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] font-mono tabular-nums mt-0.5">
          {reference} · {amountLabel}
        </p>
      </div>
      <div className="p-3.5 bg-white border border-[#E2E9F5] dark:border-[#1B2F52] rounded-[20px] shadow-xs">
        <canvas ref={canvasRef} className="block" />
      </div>
      <p className="mt-3.5 text-xs font-mono text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] break-all max-w-xs">
        {url}
      </p>
      <div className="mt-4 flex flex-wrap items-center justify-center gap-2 no-print">
        <button
          type="button"
          onClick={handleDownloadPng}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#1565FF] text-white rounded-full hover:bg-[#0D4FD6] transition-colors cursor-pointer shadow-[0_6px_16px_rgba(21,101,255,0.24)]"
        >
          <Download className="w-3.5 h-3.5" />
          Télécharger PNG
        </button>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-[#DCE5F4] dark:border-[#1E3354] night:border-[#1A2D50] text-[#061224] dark:text-slate-200 rounded-full hover:bg-[#F4F7FB] dark:hover:bg-[#132544] transition-colors cursor-pointer"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          {copied ? 'Lien copié' : 'Copier le lien'}
        </button>
        <button
          type="button"
          onClick={handlePrint}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-[#DCE5F4] dark:border-[#1E3354] night:border-[#1A2D50] text-[#061224] dark:text-slate-200 rounded-full hover:bg-[#F4F7FB] dark:hover:bg-[#132544] transition-colors cursor-pointer"
        >
          <Printer className="w-3.5 h-3.5" />
          Imprimer
        </button>
      </div>
    </div>
  );
};
