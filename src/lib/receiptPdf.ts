import { jsPDF } from 'jspdf';
import { formatMoney } from '../data/catalog.ts';
import type { TransactionRecord } from '../types/brige.ts';

export function downloadTransactionReceiptPdf(tx: TransactionRecord): void {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const dateObj = new Date(tx.createdAt);
  const dateStr = dateObj.toLocaleDateString('fr-FR', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const timeStr = dateObj.toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  // Header band
  doc.setFillColor(6, 18, 36); // #061224 Midnight Navy
  doc.rect(0, 0, 595, 96, 'F');
  doc.setFillColor(21, 101, 255); // #1565FF Electric Blue accent
  doc.rect(0, 96, 595, 4, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.text('BRIDGE', 44, 48);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text('Facilitez vos transferts d’argent en Afrique.', 44, 68);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('REÇU OFFICIEL DE TRANSACTION', 370, 54);

  // Body container
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(`Référence : ${tx.reference}`, 44, 140);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text(`Émis le ${dateStr} à ${timeStr}`, 44, 160);

  doc.setDrawColor(226, 232, 240);
  doc.line(44, 178, 551, 178);

  const rows: Array<[string, string]> = [
    ['Type d’opération', tx.type],
    ['Statut', tx.status],
    ['Expéditeur', tx.senderName],
    ['Destinataire / Bénéficiaire', tx.recipientName],
    ['Méthode / Canal', tx.method],
    ['Montant principal', formatMoney(tx.amount, tx.currency)],
    ['Frais BRIDGE', formatMoney(tx.fee, tx.currency)],
    ['Montant net / débité', formatMoney(tx.netAmount, tx.currency)],
  ];

  if (tx.targetAmount && tx.targetCurrency) {
    rows.push([
      'Montant converti reçu',
      `${formatMoney(tx.targetAmount, tx.targetCurrency)} (Taux: ${tx.exchangeRate || 1})`,
    ]);
  }
  if (tx.countryFrom || tx.countryTo) {
    rows.push(['Corridor', `${tx.countryFrom || 'CM'} → ${tx.countryTo || 'CM'}`]);
  }
  rows.push(['Clé d’idempotence', tx.idempotencyKey]);

  let y = 212;
  rows.forEach(([label, val]) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(71, 85, 105);
    doc.text(label, 44, y);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(String(val), 240, y);

    doc.setDrawColor(241, 245, 249);
    doc.line(44, y + 10, 551, y + 10);
    y += 30;
  });

  // Verification footer
  doc.setFillColor(248, 250, 252);
  doc.rect(44, y + 16, 507, 68, 'F');
  doc.setDrawColor(226, 232, 240);
  doc.rect(44, y + 16, 507, 68, 'S');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(11, 31, 58);
  doc.text('Certification comptable BRIDGE', 60, y + 38);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    'Ce document atteste de l’enregistrement traçable de l’opération dans le grand livre comptable BRIDGE.',
    60,
    y + 56,
  );
  doc.text('Support : support@brige.africa · Vérification : brige.africa', 60, y + 70);

  doc.save(`BRIDGE-Recu-${tx.reference}.pdf`);
}
