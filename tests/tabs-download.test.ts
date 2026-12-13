import { describe, expect, it } from 'vitest';
import { resolveTabsToClose, selectTabBySpec, type TabSummary } from '../src/background/tabs';
import { sanitizeDownloadFilename } from '../src/shared/download-path';

const tabs: TabSummary[] = [
  { id: 10, index: 0, url: 'https://didenkuswendi.github.io/ghosthands-index/', title: 'Ghost Hands Demo' },
  { id: 20, index: 1, url: 'https://example.com/report', title: 'Laporan Harian' },
  { id: 30, index: 2, url: 'https://mail.google.com/mail', title: 'Inbox Gmail' },
];

describe('tab helpers & download path sanitizer', () => {
  it('selects tabs by 1-based index, last, next, prev, and wildcard', () => {
    expect(selectTabBySpec(tabs, 10, '2')?.id).toBe(20);
    expect(selectTabBySpec(tabs, 10, 'last')?.id).toBe(30);
    expect(selectTabBySpec(tabs, 20, 'next')?.id).toBe(30);
    expect(selectTabBySpec(tabs, 30, 'next')?.id).toBe(10);
    expect(selectTabBySpec(tabs, 10, 'prev')?.id).toBe(30);
    expect(selectTabBySpec(tabs, 10, '*gmail*')?.id).toBe(30);
    expect(selectTabBySpec(tabs, 10, 'ghosthands')?.id).toBe(10);
    expect(selectTabBySpec(tabs, 10, '99')).toBeNull();
  });

  it('resolves tabs to close (single, last, all_others)', () => {
    expect(resolveTabsToClose(tabs, 10, '')).toEqual([10]);
    expect(resolveTabsToClose(tabs, 10, '2')).toEqual([20]);
    expect(resolveTabsToClose(tabs, 10, 'last')).toEqual([30]);
    expect(resolveTabsToClose(tabs, 20, 'all_others')).toEqual([10, 30]);
  });

  it('sanitizes download filenames against traversal and illegal Windows chars', () => {
    expect(sanitizeDownloadFilename('full-auto\\laporan.pdf')).toBe('full-auto/laporan.pdf');
    expect(sanitizeDownloadFilename('C:\\../../secret/file:1?.pdf')).toBe('secret/file1.pdf');
    expect(sanitizeDownloadFilename('/folder/./data*.csv')).toBe('folder/data.csv');
    expect(sanitizeDownloadFilename('   ')).toBeUndefined();
    expect(sanitizeDownloadFilename('../..')).toBeUndefined();
  });
});
