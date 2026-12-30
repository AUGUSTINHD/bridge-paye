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
        dark: '#0B1F3A',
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
    <div className="bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] rounded-xl p-5 flex flex-col items-center text-center">
      <div className="mb-3">
        <p className="text-sm font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
          {title}
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] font-mono tabular-nums mt-0.5">
          {reference} · {amountLabel}
        </p>
      </div>
      <div className="p-3 bg-white border border-slate-200 dark:border-slate-700 rounded-lg">
        <canvas ref={canvasRef} className="block" />
      </div>
      <p className="mt-3 text-xs font-mono text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] break-all max-w-xs">
        {url}
      </p>
      <div className="mt-4 flex flex-wrap items-center justify-center gap-2 no-print">
        <button
          type="button"
          onClick={handleDownloadPng}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#0B1F3A] dark:bg-[#1D63ED] text-white rounded-lg hover:bg-slate-800 dark:hover:bg-blue-500 transition-colors cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Télécharger PNG
        </button>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 night:border-[#25365C] text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#101A33] transition-colors cursor-pointer"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          {copied ? 'Lien copié' : 'Copier le lien'}
        </button>
        <button
          type="button"
          onClick={handlePrint}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 night:border-[#25365C] text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#101A33] transition-colors cursor-pointer"
        >
          <Printer className="w-3.5 h-3.5" />
          Imprimer
        </button>
      </div>
    </div>
  );
};
