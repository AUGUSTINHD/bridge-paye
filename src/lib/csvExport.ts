/**
 * Escapes CSV cell values safely and prevents spreadsheet formula injection
 * when exported files are opened in Excel, LibreOffice, or Google Sheets.
 */
export function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const trimmedLeading = str.replace(/^[\t\r ]+/, '');
  const safe =
    /^[=+\-@\t\r]/.test(str) || /^[=+\-@]/.test(trimmedLeading)
      ? `'${str}`
      : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildCsvDocument(headers: string[], rows: Array<Array<unknown>>): string {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  return '\uFEFF' + lines.join('\n');
}

export function downloadCsvFile(filename: string, headers: string[], rows: Array<Array<unknown>>): void {
  const csv = buildCsvDocument(headers, rows);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
