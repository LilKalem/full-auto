import { matchWildcardText, normalizeWhitespace, parseTextQuery } from '../shared/text-match';

export const FULL_AUTO_HOST_IDS = new Set([
  'full-auto-overlay-host',
  'full-auto-picker-host',
  'full-auto-recorder-host',
]);

export function isFullAutoHost(el: Element): boolean {
  return Boolean(el.id && FULL_AUTO_HOST_IDS.has(el.id));
}

export function isInsideFullAutoHost(node: Node | null): boolean {
  let cur: Node | null = node;
  while (cur) {
    if (cur instanceof Element && isFullAutoHost(cur)) return true;
    if (cur instanceof ShadowRoot) {
      cur = cur.host;
    } else {
      cur = cur.parentNode;
    }
  }
  return false;
}

export function isElementVisible(el: Element): boolean {
  if (el.hasAttribute('hidden')) return false;
  if (el instanceof HTMLElement && el.style.display === 'none') return false;
  if (el instanceof HTMLElement && el.style.visibility === 'hidden') return false;
  if (el instanceof HTMLElement && el.style.opacity === '0') return false;

  const view = el.ownerDocument?.defaultView;
  if (view && typeof view.getComputedStyle === 'function') {
    const style = view.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
  }

  return true;
}

function collectShadowRoots(root: Document | ShadowRoot, out: Element[], selector: string): void {
  const all = root.querySelectorAll('*');
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    if (isFullAutoHost(el)) continue;
    if (el.shadowRoot) {
      try {
        out.push(...Array.from(el.shadowRoot.querySelectorAll(selector)));
      } catch {
        // Skip invalid selector inside shadow root
      }
      collectShadowRoots(el.shadowRoot, out, selector);
    }
  }
}

export function queryElementsDeep(
  selector: string,
  root: Document | ShadowRoot = document
): Element[] {
  const trimmed = selector.trim();
  if (!trimmed) return [];

  // 1. XPath support
  if (trimmed.startsWith('/') || trimmed.startsWith('(/') || trimmed.toLowerCase().startsWith('xpath:')) {
    const xpath = trimmed.replace(/^xpath:/i, '');
    const doc = root instanceof Document ? root : document;
    if (typeof doc.evaluate !== 'function') {
      throw new Error('Browser/environment ini tidak mendukung evaluasi XPath.');
    }
    const snapshotType =
      typeof XPathResult !== 'undefined' ? XPathResult.ORDERED_NODE_SNAPSHOT_TYPE : 7;
    const snap = doc.evaluate(xpath, doc, null, snapshotType, null);
    const out: Element[] = [];
    for (let i = 0; i < snap.snapshotLength; i++) {
      const node = snap.snapshotItem(i);
      if (node instanceof Element) {
        out.push(node);
      }
    }
    return out;
  }

  // 2. Explicit Shadow DOM piercing: "host-el >>> button.save"
  if (trimmed.includes('>>>')) {
    const segments = trimmed.split('>>>').map((s) => s.trim()).filter(Boolean);
    if (segments.length === 0) return [];

    let current: Element[] = Array.from(root.querySelectorAll(segments[0]));
    for (let i = 1; i < segments.length; i++) {
      const next: Element[] = [];
      for (const host of current) {
        if (!host.shadowRoot) continue;
        next.push(...Array.from(host.shadowRoot.querySelectorAll(segments[i])));
      }
      current = next;
    }
    return current;
  }

  // 3. Standard CSS + automatic fallback into open shadow roots
  const direct = Array.from(root.querySelectorAll(trimmed));
  if (direct.length > 0) return direct;

  const deep: Element[] = [];
  collectShadowRoots(root, deep, trimmed);
  return deep;
}

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'HEAD', 'META', 'LINK', 'SVG', 'PATH']);

function gatherCandidates(root: Document | ShadowRoot, out: Element[]): void {
  const all = root.querySelectorAll('*');
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    if (isFullAutoHost(el) || SKIP_TAGS.has(el.tagName)) continue;
    out.push(el);
    if (el.shadowRoot) {
      gatherCandidates(el.shadowRoot, out);
    }
  }
}

export function getElementReadableText(el: Element): string {
  const text = el.textContent ?? '';
  const cleaned = normalizeWhitespace(text);
  if (cleaned) return cleaned;

  if (el instanceof HTMLInputElement && (el.type === 'button' || el.type === 'submit' || el.type === 'reset')) {
    return normalizeWhitespace(el.value);
  }
  return normalizeWhitespace(el.getAttribute('aria-label') ?? '');
}

function findSpecificTextElements(
  pattern: string,
  root: Document | ShadowRoot = document
): Element[] {
  const all: Element[] = [];
  gatherCandidates(root, all);

  const matched = all.filter((el) => {
    if (!isElementVisible(el)) return false;
    const text = getElementReadableText(el);
    if (!text) return false;
    return matchWildcardText(text, pattern);
  });

  // Remove ancestors when a descendant also matches (prevents clicking <div> wrapper)
  const matchedSet = new Set(matched);
  return matched.filter((el) => {
    for (const candidate of matchedSet) {
      if (candidate !== el && el.contains(candidate)) {
        return false;
      }
    }
    return true;
  });
}

export function countElementsByText(
  rawQuery: string,
  root: Document | ShadowRoot = document
): { totalMatches: number; selectedCount: number; hasExplicitIndex: boolean } {
  const hasExplicitIndex = rawQuery.includes('|');
  const { pattern, index } = parseTextQuery(rawQuery);
  if (!pattern) {
    return { totalMatches: 0, selectedCount: 0, hasExplicitIndex };
  }
  const specific = findSpecificTextElements(pattern, root);
  const totalMatches = specific.length;
  let selectedCount = 0;
  if (totalMatches > 0) {
    if (index === 'last') {
      selectedCount = 1;
    } else if (index >= 0 && index < totalMatches) {
      selectedCount = 1;
    }
  }
  return { totalMatches, selectedCount, hasExplicitIndex };
}

export function findElementsByText(
  rawQuery: string,
  root: Document | ShadowRoot = document
): Element[] {
  const { pattern, index } = parseTextQuery(rawQuery);
  if (!pattern) return [];

  const specific = findSpecificTextElements(pattern, root);
  if (specific.length === 0) return [];
  if (index === 'last') return [specific[specific.length - 1]];
  if (index >= 0 && index < specific.length) return [specific[index]];
  return [];
}
