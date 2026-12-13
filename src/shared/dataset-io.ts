import { readSheet, type CellValue } from 'read-excel-file/universal-single-thread';
import writeXlsxFile, { type Row as XlsxRow } from 'write-excel-file/universal';
import { createId } from './schema';
import type { DatasetModel } from './types';

export function normalizeGrid(rows: string[][], minCols = 1): string[][] {
  if (rows.length === 0) return [];
  const maxCols = Math.max(
    minCols,
    rows.reduce((max, r) => Math.max(max, r.length), 0)
  );
  return rows.map((row) => {
    const copy = row.map((cell) => (cell === undefined || cell === null ? '' : String(cell)));
    while (copy.length < maxCols) copy.push('');
    return copy;
  });
}

export function createEmptyDataset(
  name = 'Dataset Baru',
  rowCount = 3,
  colCount = 2,
  hasHeader = true
): DatasetModel {
  const rows: string[][] = Array.from({ length: Math.max(1, rowCount) }, () =>
    Array.from({ length: Math.max(1, colCount) }, () => '')
  );
  return {
    id: createId(),
    name,
    hasHeader,
    rows,
    updatedAt: new Date().toISOString(),
  };
}

export function createDummyDataset(): DatasetModel {
  return {
    id: createId(),
    name: 'Dataset Dummy',
    hasHeader: true,
    rows: [
      ['No', 'Nama', 'Email', 'Status'],
      ['1', 'Andi Pratama', 'andi@contoh.id', ''],
      ['2', 'Budi Santoso', 'budi@contoh.id', ''],
      ['3', 'Citra Dewi', 'citra@contoh.id', ''],
      ['4', 'Dina Lestari', 'dina@contoh.id', ''],
      ['5', 'Eko Saputra', 'eko@contoh.id', ''],
    ],
    updatedAt: new Date().toISOString(),
  };
}

function parseDelimited(text: string, delimiter: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"') {
        if (next === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (next === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  // Push trailing cell/row if non-empty or mid-row
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return normalizeGrid(rows);
}

function detectCsvDelimiter(text: string): ',' | ';' {
  const clean = text.replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/)[0] ?? '';
  let commas = 0;
  let semis = 0;
  let inQuotes = false;
  for (let i = 0; i < firstLine.length; i++) {
    const ch = firstLine[i];
    if (ch === '"') {
      if (inQuotes && firstLine[i + 1] === '"') i++;
      else inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === ',') commas++;
      else if (ch === ';') semis++;
    }
  }
  return semis > commas ? ';' : ',';
}

export function parseCsv(text: string): string[][] {
  if (!text.replace(/^\uFEFF/, '').trim()) return [];
  return parseDelimited(text, detectCsvDelimiter(text));
}

export function stringifyCsv(rows: string[][], delimiter = ','): string {
  const lines = rows.map((row) =>
    row
      .map((cell) => {
        const str = cell ?? '';
        const needsQuote =
          str.includes(delimiter) ||
          str.includes('"') ||
          str.includes('\n') ||
          str.includes('\r');
        return needsQuote ? `"${str.replace(/"/g, '""')}"` : str;
      })
      .join(delimiter)
  );
  return `\uFEFF${lines.join('\r\n')}`;
}

export function parseTsvPaste(text: string): string[][] {
  if (!text.trim()) return [];
  return parseDelimited(text, '\t');
}

export function parseTxtLines(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  return clean
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => [line]);
}

function cellValueToString(val: CellValue<number> | null | undefined): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    return val.toISOString().slice(0, 10);
  }
  if (typeof val === 'boolean') {
    return val ? 'TRUE' : 'FALSE';
  }
  return String(val);
}

export async function importXlsxData(
  input: Blob | ArrayBuffer | ArrayBufferView
): Promise<string[][]> {
  const sheetRows = await readSheet(input);
  const converted = sheetRows.map((row) => row.map((cell) => cellValueToString(cell)));
  return normalizeGrid(converted);
}

export async function exportXlsxBlob(rows: string[][]): Promise<Blob> {
  const xlsxRows: XlsxRow[] = rows.map((row) =>
    row.map((cell) => ({
      value: cell ?? '',
      type: String,
    }))
  );
  return writeXlsxFile(xlsxRows).toBlob();
}
