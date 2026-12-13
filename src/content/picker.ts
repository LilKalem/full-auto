import { normalizeWhitespace } from '../shared/text-match';
import type { PickedElementInfo, PickerMode, SuggestedElement } from '../shared/types';
import {
  findElementsByText,
  getElementReadableText,
  isElementVisible,
  isFullAutoHost,
  isInsideFullAutoHost,
  queryElementsDeep,
} from './selector';

export const PICKER_HOST_ID = 'full-auto-picker-host';

const VOLATILE_CLASS_NAMES = new Set([
  'active',
  'selected',
  'focus',
  'focused',
  'hover',
  'open',
  'closed',
  'show',
  'hide',
  'hidden',
  'visible',
  'disabled',
  'enabled',
]);

const DYNAMIC_ID_RE =
  /^(?::r[0-9a-z]+:|react-select-\d+|mui-\d+|ember\d+|yui_\d+|ext-gen\d+|radix-)/i;
const LONG_DIGITS_RE = /\d{5,}/;
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}/i;
const HASH_CLASS_PREFIX_RE = /^(?:css-|sc-|emotion-|jsx-)/i;
const HASH_CLASS_HEX_RE = /[a-f0-9]{7,}/i;
const HASH_CLASS_UNDERSCORE_RE = /^_[a-zA-Z0-9]{5,}$/;

const STABLE_ATTRS = [
  'data-testid',
  'data-test',
  'data-cy',
  'name',
  'aria-label',
  'placeholder',
] as const;

const INTERACTIVE_SELECTOR =
  'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="link"], [role="tab"], [role="checkbox"], [role="switch"]';

const NON_TEXT_INPUT_TYPES = new Set([
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'file',
  'image',
  'color',
  'range',
]);

function escapeCssIdent(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(value);
  }
  return value.replace(/([^a-zA-Z0-9_-])/g, '\\$1').replace(/^(\d)/, '\\3$1 ');
}

function escapeAttrValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function isDynamicId(id: string): boolean {
  if (!id) return true;
  if (DYNAMIC_ID_RE.test(id)) return true;
  if (LONG_DIGITS_RE.test(id)) return true;
  if (UUID_RE.test(id)) return true;
  return false;
}

function getStableClasses(el: Element): string[] {
  const out: string[] = [];
  for (let i = 0; i < el.classList.length; i++) {
    const cls = el.classList[i];
    if (!cls || cls.length > 48) continue;
    if (/[:[\]/]/.test(cls)) continue;
    const lower = cls.toLowerCase();
    if (VOLATILE_CLASS_NAMES.has(lower)) continue;
    if (/^(?:is-|has-|js-|ng-|v-)/.test(lower)) continue;
    if (HASH_CLASS_PREFIX_RE.test(cls)) continue;
    if (HASH_CLASS_UNDERSCORE_RE.test(cls)) continue;
    if (HASH_CLASS_HEX_RE.test(cls) && /\d/.test(cls)) continue;
    out.push(cls);
  }
  return out;
}

function getNthOfTypeIndex(el: Element): number {
  const parent = el.parentElement;
  if (!parent) return 1;
  let idx = 0;
  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i];
    if (child.tagName === el.tagName) {
      idx++;
      if (child === el) return idx;
    }
  }
  return 1;
}

function hasSameTagSibling(el: Element): boolean {
  const parent = el.parentElement;
  if (!parent) return false;
  let count = 0;
  for (let i = 0; i < parent.children.length; i++) {
    if (parent.children[i].tagName === el.tagName) {
      count++;
      if (count > 1) return true;
    }
  }
  return false;
}

function isUniqueInRoot(
  selector: string,
  root: Document | ShadowRoot,
  expected: Element
): boolean {
  try {
    const matches = root.querySelectorAll(selector);
    return matches.length === 1 && matches[0] === expected;
  } catch {
    return false;
  }
}

function getAnchorSelector(el: Element, localRoot: Document | ShadowRoot): string | null {
  if (el.id && !isDynamicId(el.id)) {
    const idSel = `#${escapeCssIdent(el.id)}`;
    if (isUniqueInRoot(idSel, localRoot, el)) return idSel;
  }
  for (const attr of ['data-testid', 'data-test', 'data-cy'] as const) {
    const val = el.getAttribute(attr);
    if (val && val.length <= 80 && !/[\r\n]/.test(val)) {
      const sel = `[${attr}="${escapeAttrValue(val)}"]`;
      if (isUniqueInRoot(sel, localRoot, el)) return sel;
    }
  }
  return null;
}

function generateLocalSelector(el: Element, localRoot: Document | ShadowRoot): string {
  const tag = el.tagName.toLowerCase();

  // 1. Unique stable #id
  if (el.id && !isDynamicId(el.id)) {
    const idSel = `#${escapeCssIdent(el.id)}`;
    if (isUniqueInRoot(idSel, localRoot, el)) return idSel;
  }

  // 2. Stable attributes
  for (const attr of STABLE_ATTRS) {
    const raw = el.getAttribute(attr);
    if (!raw) continue;
    const val = raw.trim();
    if (!val || val.length > 80 || /[\r\n]/.test(val)) continue;
    const escaped = escapeAttrValue(val);
    const sel =
      attr === 'data-testid' || attr === 'data-test' || attr === 'data-cy'
        ? `[${attr}="${escaped}"]`
        : `${tag}[${attr}="${escaped}"]`;
    if (isUniqueInRoot(sel, localRoot, el)) return sel;
  }

  // 3. Unique tag.class (1 class, then 2 classes)
  const stableClasses = getStableClasses(el);
  for (let i = 0; i < Math.min(3, stableClasses.length); i++) {
    const sel = `${tag}.${escapeCssIdent(stableClasses[i])}`;
    if (isUniqueInRoot(sel, localRoot, el)) return sel;
  }
  if (stableClasses.length >= 2) {
    const sel = `${tag}.${escapeCssIdent(stableClasses[0])}.${escapeCssIdent(stableClasses[1])}`;
    if (isUniqueInRoot(sel, localRoot, el)) return sel;
  }

  // 4. Short CSS path up to 6 levels
  const parts: string[] = [];
  let cur: Element | null = el;
  let depth = 0;
  while (cur && depth < 6) {
    const curTag = cur.tagName.toLowerCase();
    if (curTag === 'html') break;

    if (depth > 0) {
      const anchor = getAnchorSelector(cur, localRoot);
      if (anchor) {
        parts.unshift(anchor);
        const candidate = parts.join(' > ');
        if (isUniqueInRoot(candidate, localRoot, el)) return candidate;
        break;
      }
    }

    const curClasses = getStableClasses(cur);
    let seg = curTag;
    if (curClasses.length > 0) {
      seg += `.${escapeCssIdent(curClasses[0])}`;
    }
    if (hasSameTagSibling(cur)) {
      seg += `:nth-of-type(${getNthOfTypeIndex(cur)})`;
    }
    parts.unshift(seg);

    const candidate = parts.join(' > ');
    if (isUniqueInRoot(candidate, localRoot, el)) return candidate;
    if (curTag === 'body') break;
    cur = cur.parentElement;
    depth++;
  }

  return parts.join(' > ') || tag;
}

export function generateBestSelector(el: Element, root?: Document | ShadowRoot): string {
  const rootNode = root ?? (el.getRootNode() as Document | ShadowRoot);
  if (typeof ShadowRoot !== 'undefined' && rootNode instanceof ShadowRoot) {
    const hostSelector = generateBestSelector(rootNode.host);
    const innerSelector = generateLocalSelector(el, rootNode);
    return `${hostSelector} >>> ${innerSelector}`;
  }
  return generateLocalSelector(el, rootNode);
}

function getElementValueString(el: Element): string {
  if (
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    el instanceof HTMLSelectElement
  ) {
    return el.value;
  }
  return getElementReadableText(el);
}

function getSuggestedAction(el: Element): 'click' | 'type' | 'selectDropdown' {
  if (el instanceof HTMLSelectElement) return 'selectDropdown';
  if (el instanceof HTMLTextAreaElement) return 'type';
  if (el instanceof HTMLInputElement) {
    const t = (el.type || 'text').toLowerCase();
    return NON_TEXT_INPUT_TYPES.has(t) ? 'click' : 'type';
  }
  return 'click';
}

export function describePickedElement(el: Element): PickedElementInfo {
  const selector = generateBestSelector(el);
  const tag = el.tagName.toLowerCase();
  const text = getElementReadableText(el).slice(0, 120);
  const value = getElementValueString(el);
  const suggestedAction = getSuggestedAction(el);

  let uniqueText: string | undefined;
  const isClickable =
    tag === 'button' || tag === 'a' || el.getAttribute('role') === 'button';
  if (isClickable && text.length >= 1 && text.length <= 40) {
    try {
      const matched = findElementsByText(text);
      if (matched.length === 1 && matched[0] === el) {
        uniqueText = text;
      }
    } catch {
      uniqueText = undefined;
    }
  }

  return {
    selector,
    tag,
    text,
    value,
    suggestedAction,
    uniqueText,
  };
}

function collectInteractiveElements(
  root: Document | ShadowRoot,
  inShadow: boolean,
  seenSelectors: Set<string>,
  out: SuggestedElement[],
  limit: number
): void {
  if (out.length >= limit) return;

  const nodes = root.querySelectorAll(INTERACTIVE_SELECTOR);
  for (let i = 0; i < nodes.length && out.length < limit; i++) {
    const el = nodes[i];
    if (isInsideFullAutoHost(el) || !isElementVisible(el)) continue;

    const selector = generateBestSelector(el);
    if (!selector || seenSelectors.has(selector)) continue;
    seenSelectors.add(selector);

    const tag = el.tagName.toLowerCase();
    const text = getElementReadableText(el).slice(0, 80);
    const rawLabel =
      text ||
      normalizeWhitespace(el.getAttribute('aria-label') ?? '') ||
      normalizeWhitespace(el.getAttribute('placeholder') ?? '') ||
      normalizeWhitespace(el.getAttribute('name') ?? '') ||
      (el.id && !isDynamicId(el.id) ? `#${el.id}` : '');
    const label = rawLabel ? rawLabel.slice(0, 50) : `${tag}`;

    out.push({
      label,
      selector,
      tag,
      text,
      suggestedAction: getSuggestedAction(el),
      inShadowDom: inShadow || undefined,
    });
  }

  if (out.length >= limit) return;

  const all = root.querySelectorAll('*');
  for (let i = 0; i < all.length && out.length < limit; i++) {
    const el = all[i];
    if (isFullAutoHost(el)) continue;
    if (el.shadowRoot) {
      collectInteractiveElements(el.shadowRoot, true, seenSelectors, out, limit);
    }
  }
}

export function scanInteractiveElements(
  root: Document | ShadowRoot = document,
  limit = 60
): SuggestedElement[] {
  const out: SuggestedElement[] = [];
  const seen = new Set<string>();
  collectInteractiveElements(root, false, seen, out, limit);
  return out;
}

function getAncestors(el: Element): Element[] {
  const list: Element[] = [];
  let cur: Element | null = el;
  while (cur) {
    list.push(cur);
    cur = cur.parentElement;
  }
  return list;
}

function findLowestCommonAncestor(el1: Element, el2: Element): Element | null {
  const anc1 = new Set(getAncestors(el1));
  let cur: Element | null = el2;
  while (cur) {
    if (anc1.has(cur)) return cur;
    cur = cur.parentElement;
  }
  return null;
}

function chainFromAncestor(ancestor: Element, target: Element): Element[] {
  const chain: Element[] = [];
  let cur: Element | null = target;
  while (cur && cur !== ancestor) {
    chain.unshift(cur);
    cur = cur.parentElement;
  }
  return chain;
}

function inferHeaderHint(el1: Element, sharedClasses: string[]): string {
  const tag = el1.tagName.toLowerCase();
  if (tag === 'td' && el1.parentElement) {
    const colIdx = Array.from(el1.parentElement.children).indexOf(el1);
    const table = el1.closest('table');
    if (table && colIdx >= 0) {
      const headerRow =
        table.querySelector('thead tr') ?? table.querySelector('tr');
      const ths = headerRow ? Array.from(headerRow.querySelectorAll('th')) : [];
      const headerText = ths[colIdx] ? getElementReadableText(ths[colIdx]) : '';
      if (headerText) return headerText.slice(0, 40);
    }
  }
  if (sharedClasses.length > 0) return sharedClasses[0];
  return tag;
}

export function computeRepeatingSelector(
  el1: Element,
  el2: Element
): { selector: string; elements: Element[]; values: string[]; headerHint: string } | null {
  if (el1 === el2) return null;
  const root1 = el1.getRootNode() as Document | ShadowRoot;
  const root2 = el2.getRootNode() as Document | ShadowRoot;
  if (root1 !== root2) return null;

  const localRoot = root1;
  const lca = findLowestCommonAncestor(el1, el2);
  const tag1 = el1.tagName.toLowerCase();
  const tag2 = el2.tagName.toLowerCase();
  const classes1 = getStableClasses(el1);
  const classes2Set = new Set(getStableClasses(el2));
  const sharedTargetClasses = classes1.filter((c) => classes2Set.has(c));

  const lcaTag = lca ? lca.tagName.toLowerCase() : '';
  const lcaPrefix =
    lca && lcaTag !== 'html' && lcaTag !== 'body'
      ? generateLocalSelector(lca, localRoot)
      : '';

  let localSelector = '';

  if (lca) {
    const chain1 = chainFromAncestor(lca, el1);
    const chain2 = chainFromAncestor(lca, el2);

    if (
      chain1.length > 0 &&
      chain1.length === chain2.length &&
      chain1.every((node, i) => node.tagName === chain2[i].tagName)
    ) {
      const parts: string[] = [];
      for (let i = 0; i < chain1.length; i++) {
        const a = chain1[i];
        const b = chain2[i];
        const nodeTag = a.tagName.toLowerCase();
        const cA = getStableClasses(a);
        const cBSet = new Set(getStableClasses(b));
        const shared = cA.filter((c) => cBSet.has(c));

        let seg = nodeTag;
        if (shared.length > 0) {
          seg += shared.slice(0, 2).map((c) => `.${escapeCssIdent(c)}`).join('');
        }
        if (i >= 1) {
          const idxA = getNthOfTypeIndex(a);
          const idxB = getNthOfTypeIndex(b);
          if (idxA === idxB && (hasSameTagSibling(a) || hasSameTagSibling(b))) {
            seg += `:nth-of-type(${idxA})`;
          }
        }
        parts.push(seg);
      }
      localSelector = lcaPrefix
        ? `${lcaPrefix} > ${parts.join(' > ')}`
        : parts.join(' > ');
    }
  }

  if (!localSelector && tag1 === tag2) {
    if (sharedTargetClasses.length > 0) {
      const clsStr = sharedTargetClasses.slice(0, 2).map((c) => `.${escapeCssIdent(c)}`).join('');
      localSelector = lcaPrefix ? `${lcaPrefix} ${tag1}${clsStr}` : `${tag1}${clsStr}`;
    } else if (lcaPrefix) {
      localSelector = `${lcaPrefix} ${tag1}`;
    }
  }

  if (!localSelector) return null;

  const fullSelector =
    typeof ShadowRoot !== 'undefined' && localRoot instanceof ShadowRoot
      ? `${generateBestSelector(localRoot.host)} >>> ${localSelector}`
      : localSelector;

  let matched: Element[] = [];
  try {
    matched = queryElementsDeep(fullSelector).filter(
      (el) => isElementVisible(el) && !isInsideFullAutoHost(el)
    );
  } catch {
    return null;
  }

  if (matched.length < 2 || !matched.includes(el1) || !matched.includes(el2)) {
    return null;
  }

  const values = matched.map((el) => getElementValueString(el));
  return {
    selector: fullSelector,
    elements: matched,
    values,
    headerHint: inferHeaderHint(el1, sharedTargetClasses),
  };
}

export interface PickerCallbacks {
  onPicked: (mode: 'single' | 'pick_data', item: PickedElementInfo) => void;
  onAutoMapped: (result: { selector: string; values: string[]; headerHint: string }) => void;
  onCancelled: () => void;
  onError: (error: string) => void;
}

interface ActivePickerSession {
  mode: PickerMode;
  callbacks: PickerCallbacks;
  pickCount: number;
  firstEl: Element | null;
  prevCursor: string;
  host: HTMLDivElement;
  highlightBox: HTMLDivElement;
  firstPickBox: HTMLDivElement;
  tooltip: HTMLDivElement;
  hudText: HTMLSpanElement;
  cleanup: () => void;
}

let activePicker: ActivePickerSession | null = null;

export function deepElementFromPoint(x: number, y: number): Element | null {
  const stack =
    typeof document.elementsFromPoint === 'function'
      ? document.elementsFromPoint(x, y)
      : (() => {
          const single =
            typeof document.elementFromPoint === 'function'
              ? document.elementFromPoint(x, y)
              : null;
          return single ? [single] : [];
        })();

  let target: Element | null = null;
  for (const el of stack) {
    if (isInsideFullAutoHost(el)) continue;
    target = el;
    break;
  }

  let depth = 0;
  while (target && target.shadowRoot && depth < 10) {
    if (isFullAutoHost(target)) return null;
    if (typeof target.shadowRoot.elementFromPoint !== 'function') break;
    const inner = target.shadowRoot.elementFromPoint(x, y);
    if (!inner || inner === target || isInsideFullAutoHost(inner)) break;
    target = inner;
    depth++;
  }

  return target;
}

function positionBox(box: HTMLDivElement, el: Element): DOMRect {
  const rect = el.getBoundingClientRect();
  const top = Math.max(0, rect.top);
  const left = Math.max(0, rect.left);
  const bottom = Math.min(window.innerHeight, rect.bottom);
  const right = Math.min(window.innerWidth, rect.right);
  box.style.display = 'block';
  box.style.top = `${top}px`;
  box.style.left = `${left}px`;
  box.style.width = `${Math.max(0, right - left)}px`;
  box.style.height = `${Math.max(0, bottom - top)}px`;
  return rect;
}

function formatHudText(mode: PickerMode, pickCount: number, hasFirstEl: boolean): string {
  if (mode === 'single') {
    return '🎯 Klik elemen yang ingin dipilih (Esc untuk batal)';
  }
  if (mode === 'pick_data') {
    return `📊 Pick Data: ${pickCount} dipilih — klik elemen lain atau Selesai`;
  }
  return hasFirstEl
    ? '✨ Auto Map (1/2): Klik item serupa ke-2...'
    : '✨ Auto Map (0/2): Klik item pertama dari daftar/tabel';
}

export function stopPicker(): void {
  if (!activePicker) return;
  const session = activePicker;
  activePicker = null;
  session.cleanup();
}

export function startPicker(mode: PickerMode, callbacks: PickerCallbacks): void {
  stopPicker();

  const host = document.createElement('div');
  host.id = PICKER_HOST_ID;
  host.style.cssText =
    'position:fixed;inset:0;width:0;height:0;z-index:2147483647;pointer-events:none;';
  const shadow = host.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  style.textContent = `
    .highlight {
      position: fixed;
      display: none;
      pointer-events: none;
      border: 2px solid #10b981;
      background: rgba(16, 185, 129, 0.16);
      border-radius: 3px;
      box-sizing: border-box;
      z-index: 2147483646;
    }
    .first-pick {
      position: fixed;
      display: none;
      pointer-events: none;
      border: 2px dashed #f59e0b;
      background: rgba(245, 158, 11, 0.18);
      border-radius: 3px;
      box-sizing: border-box;
      z-index: 2147483645;
    }
    .tooltip {
      position: fixed;
      display: none;
      pointer-events: none;
      max-width: 340px;
      padding: 3px 7px;
      background: #0f172a;
      color: #6ee7b7;
      border: 1px solid #334155;
      border-radius: 5px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 11px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4);
      z-index: 2147483647;
    }
    .hud {
      position: fixed;
      top: 12px;
      left: 50%;
      transform: translateX(-50%);
      pointer-events: auto;
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 7px 12px;
      background: #0f172a;
      color: #f1f5f9;
      border: 1px solid #10b981;
      border-radius: 999px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
      font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
      font-size: 12px;
      font-weight: 600;
      z-index: 2147483647;
    }
    .hud button {
      pointer-events: auto;
      background: #1e293b;
      color: #f8fafc;
      border: 1px solid #475569;
      border-radius: 999px;
      padding: 3px 10px;
      font-size: 11px;
      font-weight: 700;
      cursor: pointer;
    }
    .hud button:hover {
      border-color: #10b981;
      color: #6ee7b7;
    }
  `;

  const highlightBox = document.createElement('div');
  highlightBox.className = 'highlight';

  const firstPickBox = document.createElement('div');
  firstPickBox.className = 'first-pick';

  const tooltip = document.createElement('div');
  tooltip.className = 'tooltip';

  const hud = document.createElement('div');
  hud.className = 'hud';

  const hudText = document.createElement('span');
  hudText.textContent = formatHudText(mode, 0, false);

  const doneBtn = document.createElement('button');
  doneBtn.type = 'button';
  doneBtn.textContent = mode === 'pick_data' ? 'Selesai' : 'Batal (Esc)';
  doneBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    stopPicker();
    callbacks.onCancelled();
  });

  hud.append(hudText, doneBtn);
  shadow.append(style, firstPickBox, highlightBox, tooltip, hud);
  (document.documentElement || document.body).appendChild(host);

  const prevCursor = document.documentElement.style.cursor;
  document.documentElement.style.cursor = 'crosshair';

  const onMouseMove = (e: MouseEvent) => {
    const target = deepElementFromPoint(e.clientX, e.clientY);
    if (!target || isInsideFullAutoHost(target)) {
      highlightBox.style.display = 'none';
      tooltip.style.display = 'none';
      return;
    }
    const rect = positionBox(highlightBox, target);
    const sel = generateBestSelector(target);
    tooltip.textContent = sel;
    tooltip.style.display = 'block';
    const topPos = rect.top >= 28 ? rect.top - 24 : rect.bottom + 4;
    tooltip.style.top = `${Math.max(4, topPos)}px`;
    tooltip.style.left = `${Math.max(4, Math.min(rect.left, window.innerWidth - 260))}px`;
  };

  const onClick = (e: MouseEvent) => {
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    const pathTarget = path[0] instanceof Element ? path[0] : null;
    if (isInsideFullAutoHost(pathTarget) || isInsideFullAutoHost(e.target as Node | null)) {
      return;
    }

    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    const target =
      pathTarget ??
      deepElementFromPoint(e.clientX, e.clientY) ??
      (e.target instanceof Element ? e.target : null);
    if (!target || isInsideFullAutoHost(target)) return;

    const current = activePicker;
    if (!current) return;

    if (current.mode === 'single') {
      const info = describePickedElement(target);
      stopPicker();
      current.callbacks.onPicked('single', info);
      return;
    }

    if (current.mode === 'pick_data') {
      const info = describePickedElement(target);
      current.pickCount++;
      current.hudText.textContent = formatHudText('pick_data', current.pickCount, false);
      current.callbacks.onPicked('pick_data', info);
      return;
    }

    // auto_map mode
    if (!current.firstEl) {
      current.firstEl = target;
      positionBox(current.firstPickBox, target);
      current.hudText.textContent = formatHudText('auto_map', 0, true);
      return;
    }

    const mapped = computeRepeatingSelector(current.firstEl, target);
    if (!mapped) {
      current.firstEl = null;
      current.firstPickBox.style.display = 'none';
      current.hudText.textContent = formatHudText('auto_map', 0, false);
      current.callbacks.onError(
        '2 elemen tidak membentuk pola berulang yang sama. Pilih 2 item sejenis dari daftar/tabel.'
      );
      return;
    }

    stopPicker();
    current.callbacks.onAutoMapped({
      selector: mapped.selector,
      values: mapped.values,
      headerHint: mapped.headerHint,
    });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      stopPicker();
      callbacks.onCancelled();
    }
  };

  const hideHover = () => {
    highlightBox.style.display = 'none';
    tooltip.style.display = 'none';
  };

  const onScroll = () => {
    hideHover();
    if (activePicker?.firstEl) {
      positionBox(activePicker.firstPickBox, activePicker.firstEl);
    }
  };

  const onMouseLeave = () => {
    hideHover();
  };

  document.addEventListener('mousemove', onMouseMove, true);
  window.addEventListener('scroll', onScroll, true);
  document.documentElement.addEventListener('mouseleave', onMouseLeave);
  document.addEventListener('click', onClick, true);
  document.addEventListener('keydown', onKeyDown, true);

  activePicker = {
    mode,
    callbacks,
    pickCount: 0,
    firstEl: null,
    prevCursor,
    host,
    highlightBox,
    firstPickBox,
    tooltip,
    hudText,
    cleanup() {
      document.removeEventListener('mousemove', onMouseMove, true);
      window.removeEventListener('scroll', onScroll, true);
      document.documentElement.removeEventListener('mouseleave', onMouseLeave);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKeyDown, true);
      document.documentElement.style.cursor = prevCursor;
      host.remove();
    },
  };
}
