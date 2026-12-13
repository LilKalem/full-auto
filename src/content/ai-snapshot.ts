import { looksLikeSecretValue, maskSensitiveText, sanitizeUrlForPrompt } from '../shared/ai-privacy';
import { normalizeWhitespace } from '../shared/text-match';
import type {
  AiSelectorCheckHit,
  AiSelectorCheckQuery,
  PageFrameSnapshot,
  PageSnapshotElement,
  PageSnapshotNotice,
  PageSnapshotOption,
  PageSnapshotTable,
} from '../shared/types';
import { generateBestSelector, isDynamicId } from './picker';
import {
  countElementsByText,
  getElementReadableText,
  isElementVisible,
  isFullAutoHost,
  isInsideFullAutoHost,
  queryElementsDeep,
} from './selector';

const SNAPSHOT_INTERACTIVE_SELECTOR =
  'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="link"], [role="tab"], [role="checkbox"], [role="switch"], [role="combobox"], [role="listbox"], [role="menuitem"], [role="option"], [contenteditable="true"]';

const NOTICE_SELECTOR =
  'h1, h2, h3, [role="alert"], [role="status"], .alert, .toast, .badge, .error, .success';

const NON_TEXT_INPUT_TYPES = new Set([
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'image',
  'color',
  'range',
]);

const INLINE_EMAIL_RE = /\b[^\s@]+@[^\s@]+\.[^\s@]+\b/;

function isFileInput(el: Element): el is HTMLInputElement {
  return el instanceof HTMLInputElement && (el.type || '').toLowerCase() === 'file';
}

function getSuggestedActionForSnapshot(
  el: Element
): PageSnapshotElement['suggestedAction'] {
  if (isFileInput(el)) return 'debug_upload';
  if (el instanceof HTMLSelectElement) return 'selectDropdown';
  if (el instanceof HTMLTextAreaElement) return 'type';
  if (el instanceof HTMLInputElement) {
    const t = (el.type || 'text').toLowerCase();
    return NON_TEXT_INPUT_TYPES.has(t) ? 'click' : 'type';
  }
  if (el.getAttribute('contenteditable') === 'true') return 'type';
  return 'click';
}

function resolveSemanticLabel(el: Element, doc: Document): string {
  const id = el.id;
  if (id) {
    try {
      const escaped =
        typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
          ? CSS.escape(id)
          : id.replace(/([^a-zA-Z0-9_-])/g, '\\$1');
      const forLabel = doc.querySelector(`label[for="${escaped}"]`);
      const forText = forLabel ? normalizeWhitespace(forLabel.textContent ?? '') : '';
      if (forText) return forText.slice(0, 80);
    } catch {
      // Ignore invalid selector edge cases
    }
  }

  const wrappingLabel = el.closest('label');
  if (wrappingLabel) {
    const wrapText = normalizeWhitespace(wrappingLabel.textContent ?? '');
    if (wrapText) return wrapText.slice(0, 80);
  }

  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    const parts = labelledBy
      .split(/\s+/)
      .map((refId) => doc.getElementById(refId))
      .filter((node): node is HTMLElement => Boolean(node))
      .map((node) => normalizeWhitespace(node.textContent ?? ''))
      .filter(Boolean);
    if (parts.length > 0) return parts.join(' ').slice(0, 80);
  }

  const ariaLabel = normalizeWhitespace(el.getAttribute('aria-label') ?? '');
  if (ariaLabel) return ariaLabel.slice(0, 80);

  const placeholder = normalizeWhitespace(el.getAttribute('placeholder') ?? '');
  if (placeholder) return placeholder.slice(0, 80);

  const title = normalizeWhitespace(el.getAttribute('title') ?? '');
  if (title) return title.slice(0, 80);

  const text = getElementReadableText(el);
  if (text) return text.slice(0, 80);

  const name = normalizeWhitespace(el.getAttribute('name') ?? '');
  if (name) return name.slice(0, 80);

  if (id && !isDynamicId(id)) return `#${id}`;
  return el.tagName.toLowerCase();
}

function resolveSectionContext(el: Element): string | undefined {
  const dialog = el.closest('dialog, [role="dialog"], [aria-modal="true"]');
  if (dialog) {
    const heading = dialog.querySelector('h1, h2, h3, h4');
    const txt =
      normalizeWhitespace(heading?.textContent ?? '') ||
      normalizeWhitespace(dialog.getAttribute('aria-label') ?? '');
    return txt ? `modal:${txt.slice(0, 40)}` : 'modal';
  }

  const fieldset = el.closest('fieldset');
  if (fieldset) {
    const legend = fieldset.querySelector('legend');
    const txt = normalizeWhitespace(legend?.textContent ?? '');
    if (txt) return txt.slice(0, 40);
  }

  const form = el.closest('form');
  if (form) {
    const txt =
      normalizeWhitespace(form.getAttribute('aria-label') ?? '') ||
      (form.id && !isDynamicId(form.id) ? `#${form.id}` : '');
    if (txt) return `form:${txt.slice(0, 40)}`;
  }

  return undefined;
}

function collectSelectOptions(el: HTMLSelectElement): PageSnapshotOption[] {
  const opts: PageSnapshotOption[] = [];
  for (let i = 0; i < el.options.length && opts.length < 25; i++) {
    const o = el.options[i];
    opts.push({
      value: o.value,
      text: normalizeWhitespace(o.textContent ?? o.label ?? '').slice(0, 50),
    });
  }
  return opts;
}

function collectInteractiveRecursive(
  root: Document | ShadowRoot,
  doc: Document,
  inShadow: boolean,
  privacyMode: boolean,
  seenSelectors: Set<string>,
  out: PageSnapshotElement[],
  limit: number,
  state: { truncated: boolean }
): void {
  if (out.length >= limit) {
    state.truncated = true;
    return;
  }

  const nodes = root.querySelectorAll(SNAPSHOT_INTERACTIVE_SELECTOR);
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    if (isInsideFullAutoHost(el)) continue;
    const fileEl =
      el instanceof HTMLInputElement && (el.type || '').toLowerCase() === 'file';
    if (!fileEl && !isElementVisible(el)) continue;

    if (out.length >= limit) {
      state.truncated = true;
      return;
    }

    const selector = generateBestSelector(el);
    if (!selector || seenSelectors.has(selector)) continue;
    seenSelectors.add(selector);

    const tag = el.tagName.toLowerCase();
    const inputType =
      el instanceof HTMLInputElement ? (el.type || 'text').toLowerCase() : undefined;
    const role = el.getAttribute('role') || undefined;
    const isPassword = inputType === 'password';
    const text =
      el instanceof HTMLInputElement ||
      el instanceof HTMLTextAreaElement ||
      el instanceof HTMLSelectElement
        ? undefined
        : getElementReadableText(el).slice(0, 80) || undefined;
    const label = resolveSemanticLabel(el, doc);
    const suggestedAction = getSuggestedActionForSnapshot(el);

    let valuePreview: string | undefined;
    if (!isPassword) {
      if (el instanceof HTMLInputElement && !NON_TEXT_INPUT_TYPES.has(inputType ?? '') && !fileEl) {
        if (el.value) {
          valuePreview = privacyMode
            ? maskSensitiveText(el.value, inputType)
            : el.value.slice(0, 60);
        }
      } else if (el instanceof HTMLTextAreaElement && el.value) {
        valuePreview = privacyMode
          ? maskSensitiveText(el.value)
          : el.value.slice(0, 60);
      }
    }

    let uniqueText: string | undefined;
    const isClickable = tag === 'button' || tag === 'a' || role === 'button';
    if (isClickable && text && text.length >= 1 && text.length <= 40) {
      try {
        const counts = countElementsByText(text, doc);
        if (counts.totalMatches === 1) {
          uniqueText = text;
        }
      } catch {
        uniqueText = undefined;
      }
    }

    const item: PageSnapshotElement = {
      selector,
      tag,
      label,
      suggestedAction,
    };
    if (role) item.role = role;
    if (inputType) item.inputType = inputType;
    if (text) item.text = text;
    const placeholder = normalizeWhitespace(el.getAttribute('placeholder') ?? '');
    if (placeholder) item.placeholder = placeholder.slice(0, 60);
    const nameAttr = normalizeWhitespace(el.getAttribute('name') ?? '');
    if (nameAttr) item.name = nameAttr.slice(0, 60);
    if (el.hasAttribute('required')) item.required = true;
    if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') {
      item.disabled = true;
    }
    if (inShadow) item.inShadowDom = true;
    if (uniqueText) item.uniqueText = uniqueText;
    if (valuePreview) item.valuePreview = valuePreview;
    if (el instanceof HTMLSelectElement) {
      const options = collectSelectOptions(el);
      if (options.length > 0) item.options = options;
    }
    const section = resolveSectionContext(el);
    if (section) item.section = section;

    out.push(item);
  }

  const all = root.querySelectorAll('*');
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    if (isFullAutoHost(el)) continue;
    if (el.shadowRoot) {
      collectInteractiveRecursive(
        el.shadowRoot,
        doc,
        true,
        privacyMode,
        seenSelectors,
        out,
        limit,
        state
      );
      if (state.truncated) return;
    }
  }
}

function collectTables(doc: Document, privacyMode: boolean): PageSnapshotTable[] {
  const out: PageSnapshotTable[] = [];
  const tables = doc.querySelectorAll('table');
  for (let i = 0; i < tables.length && out.length < 8; i++) {
    const table = tables[i];
    if (isInsideFullAutoHost(table) || !isElementVisible(table)) continue;
    const selector = generateBestSelector(table);
    const headers = Array.from(table.querySelectorAll('thead th, tr:first-child th'))
      .map((th) => normalizeWhitespace(th.textContent ?? '').slice(0, 40))
      .filter(Boolean)
      .slice(0, 20);
    const bodyRows = Array.from(table.querySelectorAll('tbody tr')).length > 0
      ? Array.from(table.querySelectorAll('tbody tr'))
      : Array.from(table.querySelectorAll('tr')).slice(headers.length > 0 ? 1 : 0);

    const rowSelector =
      table.querySelectorAll('tbody tr').length > 0
        ? `${selector} tbody tr`
        : `${selector} tr`;

    let sampleRow: string[] | undefined;
    if (bodyRows.length > 0) {
      sampleRow = Array.from(bodyRows[0].querySelectorAll('td, th'))
        .slice(0, 20)
        .map((cell) => {
          const raw = normalizeWhitespace(cell.textContent ?? '');
          return privacyMode ? maskSensitiveText(raw) : raw.slice(0, 40);
        });
    }

    out.push({
      selector,
      headers,
      rowCount: bodyRows.length,
      rowSelector,
      sampleRow,
    });
  }
  return out;
}

function collectNotices(doc: Document, privacyMode: boolean): PageSnapshotNotice[] {
  const out: PageSnapshotNotice[] = [];
  const seen = new Set<string>();
  const nodes = doc.querySelectorAll(NOTICE_SELECTOR);
  for (let i = 0; i < nodes.length && out.length < 20; i++) {
    const el = nodes[i];
    if (isInsideFullAutoHost(el) || !isElementVisible(el)) continue;
    const rawText = normalizeWhitespace(el.textContent ?? '');
    if (!rawText) continue;

    const tag = el.tagName.toLowerCase();
    const role = (el.getAttribute('role') ?? '').toLowerCase();
    let kind: PageSnapshotNotice['kind'] = 'badge';
    if (tag === 'h1' || tag === 'h2' || tag === 'h3') kind = 'heading';
    else if (role === 'alert' || el.classList.contains('alert') || el.classList.contains('error')) {
      kind = 'alert';
    } else if (
      role === 'status' ||
      el.classList.contains('toast') ||
      el.classList.contains('success')
    ) {
      kind = 'status';
    }

    const text =
      privacyMode && (looksLikeSecretValue(rawText) || INLINE_EMAIL_RE.test(rawText))
        ? maskSensitiveText(rawText)
        : rawText.slice(0, 80);

    const key = `${kind}:${text}`;
    if (seen.has(key)) continue;
    seen.add(key);

    out.push({
      selector: generateBestSelector(el),
      kind,
      text,
    });
  }
  return out;
}

export function captureFrameSnapshot(
  root: Document = document,
  opts: { frameId: number; frameIndex: number; privacyMode: boolean; maxInteractive?: number }
): PageFrameSnapshot {
  const maxInteractive = opts.maxInteractive ?? 120;
  const interactive: PageSnapshotElement[] = [];
  const seenSelectors = new Set<string>();
  const state = { truncated: false };

  collectInteractiveRecursive(
    root,
    root,
    false,
    opts.privacyMode,
    seenSelectors,
    interactive,
    maxInteractive,
    state
  );

  const tables = collectTables(root, opts.privacyMode);
  const notices = collectNotices(root, opts.privacyMode);
  const rawUrl = root.location?.href ?? '';

  return {
    frameId: opts.frameId,
    frameIndex: opts.frameIndex,
    url: sanitizeUrlForPrompt(rawUrl, opts.privacyMode),
    title: root.title || undefined,
    interactive,
    tables,
    notices,
    truncated: state.truncated || undefined,
  };
}

export function checkSelectorsInFrame(
  queries: AiSelectorCheckQuery[],
  root: Document = document
): AiSelectorCheckHit[] {
  return queries.map((q) => {
    if (q.kind === 'text') {
      try {
        const res = countElementsByText(q.query, root);
        return {
          id: q.id,
          matchCount: res.hasExplicitIndex ? res.selectedCount : res.totalMatches,
          totalMatches: res.totalMatches,
          hasExplicitIndex: res.hasExplicitIndex,
        };
      } catch (err) {
        return {
          id: q.id,
          matchCount: -1,
          syntaxError: err instanceof Error ? err.message : String(err),
        };
      }
    }

    try {
      const elements = queryElementsDeep(q.query, root);
      const visibleMatches = elements.filter(
        (el) => !isInsideFullAutoHost(el) && (isFileInput(el) || isElementVisible(el))
      );
      return {
        id: q.id,
        matchCount: visibleMatches.length,
      };
    } catch (err) {
      return {
        id: q.id,
        matchCount: -1,
        syntaxError: err instanceof Error ? err.message : String(err),
      };
    }
  });
}
