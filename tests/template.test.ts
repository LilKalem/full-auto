import { describe, expect, it } from 'vitest';
import {
  colLettersToIndex,
  getAutoLoopCount,
  indexToColLetters,
  resolveCellAddress,
  resolveTemplate,
} from '../src/shared/template';
import type { DatasetModel } from '../src/shared/types';

const sampleDatasetWithHeader: DatasetModel = {
  id: 'ds1',
  name: 'Users',
  hasHeader: true,
  rows: [
    ['Nama', 'Email', 'Kota'],
    ['Andi', 'andi@id', 'Jakarta'],
    ['Budi', 'budi@id', 'Bandung'],
    ['Citra', 'citra@id', 'Surabaya'],
  ],
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('template & placeholder resolver', () => {
  it('converts Excel column letters bidirectionally', () => {
    expect(colLettersToIndex('A')).toBe(0);
    expect(colLettersToIndex('Z')).toBe(25);
    expect(colLettersToIndex('AA')).toBe(26);
    expect(colLettersToIndex('AB')).toBe(27);

    expect(indexToColLetters(0)).toBe('A');
    expect(indexToColLetters(25)).toBe('Z');
    expect(indexToColLetters(26)).toBe('AA');
    expect(indexToColLetters(27)).toBe('AB');
  });

  it('resolves fixed, row-increment, and column-increment cell addresses', () => {
    expect(resolveCellAddress('A1', 3)).toEqual({ row: 0, col: 0 });
    expect(resolveCellAddress('B2+', 0)).toEqual({ row: 1, col: 1 });
    expect(resolveCellAddress('B2+', 2)).toEqual({ row: 3, col: 1 });
    expect(resolveCellAddress('A+1', 2)).toEqual({ row: 0, col: 2 });
    expect(resolveCellAddress('A+1+', 1)).toEqual({ row: 1, col: 1 });
    expect(resolveCellAddress('notACell', 0)).toBeNull();
  });

  it('computes auto loop count respecting hasHeader toggle', () => {
    expect(getAutoLoopCount(sampleDatasetWithHeader)).toBe(3);
    expect(getAutoLoopCount({ ...sampleDatasetWithHeader, hasHeader: false })).toBe(4);
    expect(getAutoLoopCount(null)).toBe(0);
  });

  it('resolves {{A1}}, {{A2+}}, {{A+1}}, {{line}}, {{row}}, {{NamaKolom}}, and variables', () => {
    const vars = { Nama: 'OverrideVar', status: 'OK' };

    expect(
      resolveTemplate('{{A1}} | {{A2+}} | {{B2+}} | {{A+1}}', {
        dataset: sampleDatasetWithHeader,
        variables: {},
        loopIndex: 1,
      })
    ).toBe('Nama | Budi | budi@id | Email');

    // Header column name works automatically
    expect(
      resolveTemplate('Halo {{Nama}} dari {{Kota}} (baris {{row}}, idx {{index}})', {
        dataset: sampleDatasetWithHeader,
        variables: {},
        loopIndex: 2,
      })
    ).toBe('Halo Citra dari Surabaya (baris 3, idx 2)');

    // Runtime variable takes highest priority over header column name
    expect(
      resolveTemplate('{{Nama}}={{status}}', {
        dataset: sampleDatasetWithHeader,
        variables: vars,
        loopIndex: 0,
      })
    ).toBe('OverrideVar=OK');

    // {{line}} skips header row and always reads column A even after col B/C are populated
    const populatedDataset: DatasetModel = {
      id: 'ds2',
      name: 'Angka',
      hasHeader: true,
      rows: [
        ['Angka', 'HasilKlik', 'DataCustom'],
        ['1', '✅ Tombol 1 ditekan pada 08:01:40', 'ghost-data'],
        ['2', '✅ Tombol 2 ditekan pada 08:01:41', ''],
      ],
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    expect(
      resolveTemplate('#btnLoop-{{line}}', { dataset: populatedDataset, variables: {}, loopIndex: 0 })
    ).toBe('#btnLoop-1');
    expect(
      resolveTemplate('#btnLoop-{{line}}', { dataset: populatedDataset, variables: {}, loopIndex: 1 })
    ).toBe('#btnLoop-2');
  });

  it('returns empty string for out-of-bounds cell and preserves unknown tokens', () => {
    expect(
      resolveTemplate('[{{Z99}}]-{{tidakDikenal}}', {
        dataset: sampleDatasetWithHeader,
        variables: {},
        loopIndex: 0,
      })
    ).toBe('[]-{{tidakDikenal}}');
  });
});
