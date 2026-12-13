import { matchWildcardText } from '../shared/text-match';

export interface TabSummary {
  id: number;
  index: number;
  url?: string;
  title?: string;
}

export function selectTabBySpec(
  tabs: TabSummary[],
  activeTabId: number,
  rawSpec: string
): TabSummary | null {
  if (tabs.length === 0) return null;
  const sorted = tabs.slice().sort((a, b) => a.index - b.index);
  const spec = rawSpec.trim();
  const lower = spec.toLowerCase();

  if (!spec) return null;
  if (lower === 'last') return sorted[sorted.length - 1];

  const currentIdx = sorted.findIndex((t) => t.id === activeTabId);
  if (lower === 'next') {
    const nextIdx = currentIdx >= 0 ? (currentIdx + 1) % sorted.length : 0;
    return sorted[nextIdx];
  }
  if (lower === 'prev') {
    const prevIdx = currentIdx >= 0 ? (currentIdx - 1 + sorted.length) % sorted.length : sorted.length - 1;
    return sorted[prevIdx];
  }

  if (/^\d+$/.test(spec)) {
    const oneBased = Number.parseInt(spec, 10);
    if (oneBased >= 1 && oneBased <= sorted.length) {
      return sorted[oneBased - 1];
    }
    return null;
  }

  const pattern = spec.includes('*') ? spec : `*${spec}*`;
  return (
    sorted.find((t) => matchWildcardText(t.url ?? '', pattern)) ??
    sorted.find((t) => matchWildcardText(t.title ?? '', pattern)) ??
    null
  );
}

export function resolveTabsToClose(
  tabs: TabSummary[],
  activeTabId: number,
  rawSpec: string
): number[] {
  const sorted = tabs.slice().sort((a, b) => a.index - b.index);
  const lower = rawSpec.trim().toLowerCase();

  if (!lower) return [activeTabId];
  if (lower === 'all_others') {
    return sorted.filter((t) => t.id !== activeTabId).map((t) => t.id);
  }

  const target = selectTabBySpec(sorted, activeTabId, rawSpec);
  return target ? [target.id] : [];
}
