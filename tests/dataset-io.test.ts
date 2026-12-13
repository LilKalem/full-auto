import { describe, expect, it } from 'vitest';
import {
  exportXlsxBlob,
  importXlsxData,
  parseCsv,
  parseTsvPaste,
  parseTxtLines,
  stringifyCsv,
} from '../src/shared/dataset-io';

describe('dataset I/O (CSV, TSV, TXT, XLSX)', () => {
  it('parses and stringifies CSV with quotes, commas, semicolons, and BOM', () => {
    const rows = [
      ['Nama', 'Catatan'],
      ['Andi, S.Kom', 'Bilang "Halo"'],
      ['Budi', 'Baris normal'],
    ];
    const csv = stringifyCsv(rows);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(parseCsv(csv)).toEqual(rows);

    const semiCsv = 'Kode;Produk\r\nA1;Kopi Susu\r\nA2;Teh Tarik';
    expect(parseCsv(semiCsv)).toEqual([
      ['Kode', 'Produk'],
      ['A1', 'Kopi Susu'],
      ['A2', 'Teh Tarik'],
    ]);
  });

  it('parses Excel/Sheets TSV paste including quoted multiline cells', () => {
    const tsv = 'Nama\tAlamat\nAndi\t"Jl. Sudirman\nNo. 10"\nBudi\tBandung';
    expect(parseTsvPaste(tsv)).toEqual([
      ['Nama', 'Alamat'],
      ['Andi', 'Jl. Sudirman\nNo. 10'],
      ['Budi', 'Bandung'],
    ]);
  });

  it('parses TXT lines skipping blank lines', () => {
    expect(parseTxtLines('  satu \n\n dua \r\n tiga  ')).toEqual([
      ['satu'],
      ['dua'],
      ['tiga'],
    ]);
  });

  it('roundtrips real .xlsx files via write-excel-file and read-excel-file', async () => {
    const rows = [
      ['No', 'Nama', 'Kota'],
      ['1', 'Andi Pratama', 'Jakarta'],
      ['2', 'Budi Santoso', 'Bandung'],
    ];
    const blob = await exportXlsxBlob(rows);
    expect(blob.size).toBeGreaterThan(0);

    const buffer = await blob.arrayBuffer();
    const imported = await importXlsxData(buffer);
    expect(imported).toEqual(rows);
  });
});
