export interface ParsedTextQuery {
  pattern: string;
  index: number | 'last';
}

export function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function parseTextQuery(raw: string): ParsedTextQuery {
  const parts = raw.split('|').map((s) => s.trim());
  const pattern = parts[0] ?? '';
  let index: number | 'last' = 0;

  if (parts[1]) {
    const rawIndex = parts[1].toLowerCase();
    if (rawIndex === 'last') {
      index = 'last';
    } else {
      const parsed = Number.parseInt(rawIndex, 10);
      if (Number.isFinite(parsed) && parsed >= 1) {
        index = parsed - 1;
      }
    }
  }

  return { pattern, index };
}

export function matchWildcardText(actual: string, pattern: string): boolean {
  const cleanActual = normalizeWhitespace(actual);
  const cleanPattern = normalizeWhitespace(pattern);
  if (!cleanPattern) return false;

  if (!cleanPattern.includes('*')) {
    return cleanActual === cleanPattern;
  }

  const escaped = cleanPattern
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`, 'i').test(cleanActual);
}

export function parseDurationMs(raw: string, fallbackMs = 1000): number {
  const trimmed = raw.trim();
  if (!trimmed) return fallbackMs;

  const rangeMatch = /^(\d+)\s*-\s*(\d+)$/.exec(trimmed);
  if (rangeMatch) {
    const min = Number.parseInt(rangeMatch[1], 10);
    const max = Number.parseInt(rangeMatch[2], 10);
    if (Number.isFinite(min) && Number.isFinite(max)) {
      const low = Math.max(0, Math.min(min, max));
      const high = Math.max(low, max);
      return low + Math.floor(Math.random() * (high - low + 1));
    }
  }

  const single = Number.parseInt(trimmed, 10);
  if (Number.isFinite(single) && single >= 0) {
    return single;
  }

  return fallbackMs;
}
