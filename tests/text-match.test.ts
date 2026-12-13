import { describe, expect, it } from 'vitest';
import {
  matchWildcardText,
  normalizeWhitespace,
  parseDurationMs,
  parseTextQuery,
} from '../src/shared/text-match';

describe('text-match utilities', () => {
  it('normalizes extra whitespace', () => {
    expect(normalizeWhitespace('  Simpan   Data \n Baru  ')).toBe('Simpan Data Baru');
  });

  it('parses text queries with optional indices', () => {
    expect(parseTextQuery('Simpan')).toEqual({ pattern: 'Simpan', index: 0 });
    expect(parseTextQuery('Simpan | 2')).toEqual({ pattern: 'Simpan', index: 1 });
    expect(parseTextQuery('Simpan | last')).toEqual({ pattern: 'Simpan', index: 'last' });
    expect(parseTextQuery('  *hap*  |  0  ')).toEqual({ pattern: '*hap*', index: 0 });
  });

  it('matches exact text case-sensitively when no wildcard is used', () => {
    expect(matchWildcardText('Simpan', 'Simpan')).toBe(true);
    expect(matchWildcardText('  Simpan  ', 'Simpan')).toBe(true);
    expect(matchWildcardText('simpan', 'Simpan')).toBe(false);
    expect(matchWildcardText('Simpan Data', 'Simpan')).toBe(false);
  });

  it('matches wildcard patterns case-insensitively', () => {
    expect(matchWildcardText('💾 Simpan Data', '*simpan*')).toBe(true);
    expect(matchWildcardText('Simpan Perubahan', 'Simpan*')).toBe(true);
    expect(matchWildcardText('Draft Simpan', '*Simpan')).toBe(true);
    expect(matchWildcardText('Hapus Item', '*simpan*')).toBe(false);
  });

  it('parses single durations and random ranges', () => {
    expect(parseDurationMs('450')).toBe(450);
    expect(parseDurationMs('0')).toBe(0);
    expect(parseDurationMs('', 750)).toBe(750);
    expect(parseDurationMs('abc', 900)).toBe(900);

    for (let i = 0; i < 20; i++) {
      const val = parseDurationMs('100-150');
      expect(val).toBeGreaterThanOrEqual(100);
      expect(val).toBeLessThanOrEqual(150);
    }
  });
});
