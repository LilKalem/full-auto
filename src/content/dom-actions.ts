import { compareConditionValues, isDomCondition, parseCondition } from '../shared/condition';
import { normalizeWhitespace } from '../shared/text-match';
import type { ActionResult, StepItem } from '../shared/types';
import { findElementsByText, isElementVisible, queryElementsDeep } from './selector';
import { waitForElement } from './wait';

function safeScrollIntoView(el: Element): void {
  try {
    if (typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'center' });
    }
  } catch {
    // Ignore in environments with partial scrollIntoView support
  }
}

function dispatchPointerClick(el: Element): void {
  const init: MouseEventInit = { bubbles: true, cancelable: true, view: window };
  if (typeof PointerEvent === 'function') {
    el.dispatchEvent(new PointerEvent('pointerdown', init));
  }
  el.dispatchEvent(new MouseEvent('mousedown', init));
  if (typeof PointerEvent === 'function') {
    el.dispatchEvent(new PointerEvent('pointerup', init));
  }
  el.dispatchEvent(new MouseEvent('mouseup', init));
  if (el instanceof HTMLElement) {
    el.click();
  } else {
    el.dispatchEvent(new MouseEvent('click', init));
  }
}

function dispatchHover(el: Element): void {
  const init: MouseEventInit = { bubbles: true, cancelable: true, view: window };
  if (typeof PointerEvent === 'function') {
    el.dispatchEvent(new PointerEvent('pointerover', init));
    el.dispatchEvent(new PointerEvent('pointerenter', { ...init, bubbles: false }));
  }
  el.dispatchEvent(new MouseEvent('mouseover', init));
  el.dispatchEvent(new MouseEvent('mouseenter', { ...init, bubbles: false }));
  el.dispatchEvent(new MouseEvent('mousemove', init));
}

function setFrameworkSafeValue(
  el: HTMLInputElement | HTMLTextAreaElement,
  nextValue: string
): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (nativeSetter) {
    nativeSetter.call(el, nextValue);
  } else {
    el.value = nextValue;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function parseKeyCombo(combo: string): {
  key: string;
  code: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
} {
  const tokens = combo.split('+').map((t) => t.trim()).filter(Boolean);
  let ctrlKey = false;
  let shiftKey = false;
  let altKey = false;
  let metaKey = false;
  const mainKey = tokens[tokens.length - 1] ?? '';

  for (let i = 0; i < tokens.length - 1; i++) {
    const mod = tokens[i].toLowerCase();
    if (mod === 'ctrl' || mod === 'control') ctrlKey = true;
    else if (mod === 'shift') shiftKey = true;
    else if (mod === 'alt') altKey = true;
    else if (mod === 'meta' || mod === 'cmd' || mod === 'command') metaKey = true;
  }

  const lower = mainKey.toLowerCase();
  const specialMap: Record<string, { key: string; code: string }> = {
    enter: { key: 'Enter', code: 'Enter' },
    esc: { key: 'Escape', code: 'Escape' },
    escape: { key: 'Escape', code: 'Escape' },
    tab: { key: 'Tab', code: 'Tab' },
    backspace: { key: 'Backspace', code: 'Backspace' },
    delete: { key: 'Delete', code: 'Delete' },
    space: { key: ' ', code: 'Space' },
    arrowup: { key: 'ArrowUp', code: 'ArrowUp' },
    arrowdown: { key: 'ArrowDown', code: 'ArrowDown' },
    arrowleft: { key: 'ArrowLeft', code: 'ArrowLeft' },
    arrowright: { key: 'ArrowRight', code: 'ArrowRight' },
  };

  if (specialMap[lower]) {
    return { ...specialMap[lower], ctrlKey, shiftKey, altKey, metaKey };
  }

  if (/^f([1-9]|1[0-2])$/i.test(mainKey)) {
    const upper = mainKey.toUpperCase();
    return { key: upper, code: upper, ctrlKey, shiftKey, altKey, metaKey };
  }

  if (mainKey.length === 1) {
    const code = /^[a-z]$/i.test(mainKey)
      ? `Key${mainKey.toUpperCase()}`
      : /^[0-9]$/.test(mainKey)
        ? `Digit${mainKey}`
        : mainKey;
    return { key: mainKey, code, ctrlKey, shiftKey, altKey, metaKey };
  }

  return { key: mainKey, code: mainKey, ctrlKey, shiftKey, altKey, metaKey };
}

function sleepMs(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function handleClick(param: string): ActionResult {
  const els = queryElementsDeep(param);
  if (els.length === 0) {
    return { ok: false, error: `Elemen tidak ditemukan untuk selector "${param}".` };
  }
  const target = els[0];
  safeScrollIntoView(target);
  dispatchPointerClick(target);
  return { ok: true, message: `Klik "${param}" berhasil.` };
}

function handleClickByText(param: string): ActionResult {
  const els = findElementsByText(param);
  if (els.length === 0) {
    return { ok: false, error: `Elemen dengan teks "${param}" tidak ditemukan.` };
  }
  const target = els[0];
  safeScrollIntoView(target);
  dispatchPointerClick(target);
  return { ok: true, message: `Klik teks "${param}" berhasil.` };
}

async function handleClickEach(param: string, extra?: string): Promise<ActionResult> {
  const els = queryElementsDeep(param).filter((el) => isElementVisible(el));
  if (els.length === 0) {
    return { ok: false, error: `Tidak ada elemen visible untuk selector "${param}".` };
  }

  const parsedDelay = extra !== undefined && extra.trim() !== '' ? Number.parseInt(extra.trim(), 10) : 500;
  const delayMs = Number.isFinite(parsedDelay) && parsedDelay >= 0 ? parsedDelay : 500;

  for (let i = 0; i < els.length; i++) {
    const el = els[i];
    safeScrollIntoView(el);
    dispatchPointerClick(el);
    if (i < els.length - 1 && delayMs > 0) {
      await sleepMs(delayMs);
    }
  }

  return { ok: true, message: `Klik semua "${param}" selesai (${els.length} elemen).` };
}

function handleHover(param: string): ActionResult {
  const els = queryElementsDeep(param);
  if (els.length === 0) {
    return { ok: false, error: `Elemen hover tidak ditemukan: "${param}".` };
  }
  const target = els[0];
  safeScrollIntoView(target);
  dispatchHover(target);
  return { ok: true, message: `Hover "${param}" berhasil.` };
}

function handleType(param: string, extra?: string): ActionResult {
  const els = queryElementsDeep(param);
  if (els.length === 0) {
    return { ok: false, error: `Elemen input tidak ditemukan: "${param}".` };
  }
  const el = els[0];
  const rawText = extra ?? '';
  const isAppend = rawText.startsWith('append:');
  const textToType = isAppend ? rawText.slice('append:'.length) : rawText;

  safeScrollIntoView(el);
  if (el instanceof HTMLElement) {
    el.focus();
  }

  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const nextValue = isAppend ? `${el.value}${textToType}` : textToType;
    setFrameworkSafeValue(el, nextValue);
    return { ok: true, message: `Mengetik ke "${param}" berhasil.` };
  }

  if (el instanceof HTMLElement && el.isContentEditable) {
    el.textContent = isAppend ? `${el.textContent ?? ''}${textToType}` : textToType;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return { ok: true, message: `Mengetik ke contenteditable "${param}" berhasil.` };
  }

  return { ok: false, error: `Elemen "${param}" bukan input, textarea, atau contenteditable.` };
}

function handleSelectDropdown(param: string, extra?: string): ActionResult {
  let selector = param.trim();
  let targetSpec = (extra ?? '').trim();

  if (!targetSpec && selector.includes('|')) {
    const pipeIndex = selector.indexOf('|');
    targetSpec = selector.slice(pipeIndex + 1).trim();
    selector = selector.slice(0, pipeIndex).trim();
  }

  if (!selector || !targetSpec) {
    return { ok: false, error: 'selectDropdown memerlukan selector dan opsi (teks atau value:...).' };
  }

  const els = queryElementsDeep(selector);
  if (els.length === 0) {
    return { ok: false, error: `Dropdown tidak ditemukan: "${selector}".` };
  }
  const el = els[0];
  if (!(el instanceof HTMLSelectElement)) {
    return { ok: false, error: `Elemen "${selector}" bukan elemen <select>.` };
  }

  const options = Array.from(el.options);
  let matched: HTMLOptionElement | undefined;

  if (targetSpec.toLowerCase().startsWith('value:')) {
    const wantVal = targetSpec.slice('value:'.length).trim();
    matched = options.find((opt) => opt.value === wantVal);
  } else {
    const normalizedSpec = normalizeWhitespace(targetSpec).toLowerCase();
    matched =
      options.find((opt) => normalizeWhitespace(opt.textContent ?? '') === targetSpec) ??
      options.find((opt) => normalizeWhitespace(opt.textContent ?? '').toLowerCase() === normalizedSpec) ??
      options.find((opt) => normalizeWhitespace(opt.textContent ?? '').toLowerCase().includes(normalizedSpec));
  }

  if (!matched) {
    return { ok: false, error: `Opsi "${targetSpec}" tidak ditemukan pada "${selector}".` };
  }

  safeScrollIntoView(el);
  el.value = matched.value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return { ok: true, message: `Dropdown "${selector}" dipilih ke "${matched.textContent?.trim() || matched.value}".` };
}

function handleScroll(param: string): ActionResult {
  const trimmed = param.trim();
  if (!trimmed) {
    return { ok: false, error: 'Parameter scroll tidak boleh kosong.' };
  }

  if (/^-?\d+$/.test(trimmed)) {
    const deltaY = Number.parseInt(trimmed, 10);
    window.scrollBy({ top: deltaY, behavior: 'auto' });
    return { ok: true, message: `Scroll halaman ${deltaY}px berhasil.` };
  }

  const parts = trimmed.split('|').map((s) => s.trim());
  const selector = parts[0];
  const directive = (parts[1] ?? 'intoView').toLowerCase();

  const els = queryElementsDeep(selector);
  if (els.length === 0) {
    return { ok: false, error: `Elemen scroll tidak ditemukan: "${selector}".` };
  }
  const el = els[0];

  if (directive === 'intoview') {
    safeScrollIntoView(el);
    return { ok: true, message: `Scroll ke elemen "${selector}" berhasil.` };
  }

  const amount = parts[2] ? Number.parseInt(parts[2], 10) : 200;
  const dist = Number.isFinite(amount) ? amount : 200;
  const delta = {
    top: directive === 'down' ? dist : directive === 'up' ? -dist : 0,
    left: directive === 'right' ? dist : directive === 'left' ? -dist : 0,
  };

  if (delta.top === 0 && delta.left === 0) {
    return { ok: false, error: `Arah scroll tidak valid: "${directive}". Gunakan up/down/left/right/intoView.` };
  }

  if (typeof el.scrollBy === 'function') {
    el.scrollBy({ top: delta.top, left: delta.left, behavior: 'auto' });
  } else {
    el.scrollTop += delta.top;
    el.scrollLeft += delta.left;
  }
  return { ok: true, message: `Scroll elemen "${selector}" (${directive} ${dist}px) berhasil.` };
}

function handleKeypress(param: string, extra?: string): ActionResult {
  const combo = param.trim();
  if (!combo) {
    return { ok: false, error: 'Nama tombol keypress tidak boleh kosong.' };
  }

  let target: Element | null = document.activeElement ?? document.body;
  if (extra && extra.trim()) {
    const els = queryElementsDeep(extra.trim());
    if (els.length === 0) {
      return { ok: false, error: `Elemen fokus keypress tidak ditemukan: "${extra.trim()}".` };
    }
    target = els[0];
    if (target instanceof HTMLElement) {
      target.focus();
    }
  }

  const parsed = parseKeyCombo(combo);
  const eventInit: KeyboardEventInit = {
    key: parsed.key,
    code: parsed.code,
    ctrlKey: parsed.ctrlKey,
    shiftKey: parsed.shiftKey,
    altKey: parsed.altKey,
    metaKey: parsed.metaKey,
    bubbles: true,
    cancelable: true,
  };

  target.dispatchEvent(new KeyboardEvent('keydown', eventInit));
  target.dispatchEvent(new KeyboardEvent('keypress', eventInit));
  target.dispatchEvent(new KeyboardEvent('keyup', eventInit));
  return { ok: true, message: `Keypress "${combo}" dikirim.` };
}

function handleGetVariable(param: string, extra?: string): ActionResult {
  const varName = (extra ?? '').trim();
  if (!varName) {
    return { ok: false, error: 'Nama variabel tujuan (extra) wajib diisi untuk getVariable.' };
  }

  const pipeIdx = param.indexOf('|');
  const selector = (pipeIdx === -1 ? param : param.slice(0, pipeIdx)).trim();
  const mode = (pipeIdx === -1 ? 'text' : param.slice(pipeIdx + 1)).trim() || 'text';

  const els = queryElementsDeep(selector);
  if (els.length === 0) {
    return { ok: false, error: `Elemen getVariable tidak ditemukan: "${selector}".` };
  }
  const el = els[0];
  let value = '';
  const lowerMode = mode.toLowerCase();

  if (lowerMode === 'text') {
    value = normalizeWhitespace(el.textContent ?? '');
  } else if (lowerMode === 'value') {
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
      value = el.value;
    } else {
      value = normalizeWhitespace(el.textContent ?? '');
    }
  } else if (lowerMode === 'html') {
    value = el.innerHTML;
  } else if (lowerMode === 'href') {
    value = el instanceof HTMLAnchorElement ? el.href : el.getAttribute('href') ?? '';
  } else if (lowerMode.startsWith('attr:')) {
    value = el.getAttribute(mode.slice('attr:'.length).trim()) ?? '';
  } else {
    value = el.getAttribute(mode) ?? '';
  }

  return {
    ok: true,
    value,
    message: `Variabel "${varName}" = "${value.slice(0, 60)}"`,
  };
}

function readSingleElementMode(el: Element, mode: string): string {
  const lowerMode = mode.toLowerCase();
  if (lowerMode === 'text') {
    return normalizeWhitespace(el.textContent ?? '');
  }
  if (lowerMode === 'value') {
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
      return el.value;
    }
    return normalizeWhitespace(el.textContent ?? '');
  }
  if (lowerMode === 'html') {
    return el.innerHTML;
  }
  if (lowerMode === 'href') {
    return el instanceof HTMLAnchorElement ? el.href : el.getAttribute('href') ?? '';
  }
  if (lowerMode.startsWith('attr:')) {
    return el.getAttribute(mode.slice('attr:'.length).trim()) ?? '';
  }
  return el.getAttribute(mode) ?? '';
}

export function collectElementsData(selector: string, mode = 'text'): ActionResult {
  const els = queryElementsDeep(selector);
  if (els.length === 0) {
    return { ok: false, error: `Tidak ada elemen ditemukan untuk collectData: "${selector}".` };
  }
  const cleanMode = mode.trim() || 'text';
  const values = els.map((el) => readSingleElementMode(el, cleanMode));
  return {
    ok: true,
    values,
    message: `Collect ${values.length} item dari "${selector}".`,
  };
}

export function readElementValue(selector: string): ActionResult {
  const els = queryElementsDeep(selector);
  if (els.length === 0) {
    return { ok: false, error: `Elemen tidak ditemukan: "${selector}".` };
  }
  const el = els[0];
  const value =
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    el instanceof HTMLSelectElement
      ? el.value
      : normalizeWhitespace(el.textContent ?? '');
  return { ok: true, value };
}

export function getElementHref(selector: string): ActionResult {
  const els = queryElementsDeep(selector);
  if (els.length === 0) {
    return { ok: false, error: `Elemen tidak ditemukan untuk selector "${selector}".` };
  }
  const el = els[0];
  let url = '';
  if (el instanceof HTMLAnchorElement && el.href) {
    url = el.href;
  } else {
    const anchor = el.closest('a');
    if (anchor && anchor.href) {
      url = anchor.href;
    } else {
      url = el.getAttribute('href') ?? el.getAttribute('data-href') ?? '';
    }
  }
  if (!url) {
    return { ok: false, error: `Elemen "${selector}" tidak memiliki atribut href/URL.` };
  }
  return { ok: true, value: url };
}

export function evaluateDomCondition(expr: string): ActionResult {
  const parsed = parseCondition(expr);
  if (!parsed) {
    return { ok: false, error: `Sintaks kondisi tidak valid: "${expr}".` };
  }
  if (!isDomCondition(parsed)) {
    return { ok: false, error: `Kondisi "${parsed.kind}" harus dievaluasi di service worker.` };
  }

  const els = queryElementsDeep(parsed.selector);
  switch (parsed.kind) {
    case 'exists':
      return { ok: true, matched: els.length > 0 };
    case 'not_exists':
      return { ok: true, matched: els.length === 0 };
    case 'visible':
      return { ok: true, matched: els.some((el) => isElementVisible(el)) };
    case 'text': {
      const actual = els[0] ? normalizeWhitespace(els[0].textContent ?? '') : '';
      return { ok: true, matched: els.length > 0 && compareConditionValues(actual, parsed.op, parsed.expected) };
    }
    case 'value': {
      const el = els[0];
      const actual =
        el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement ||
        el instanceof HTMLSelectElement
          ? el.value
          : '';
      return { ok: true, matched: els.length > 0 && compareConditionValues(actual, parsed.op, parsed.expected) };
    }
  }
}

export async function executeDomAction(
  step: StepItem,
  defaultTimeoutMs = 30000
): Promise<ActionResult> {
  try {
    switch (step.action) {
      case 'click':
        return handleClick(step.param);
      case 'click_by_text':
        return handleClickByText(step.param);
      case 'click_each':
        return handleClickEach(step.param, step.extra);
      case 'hover':
        return handleHover(step.param);
      case 'type':
        return handleType(step.param, step.extra);
      case 'selectDropdown':
        return handleSelectDropdown(step.param, step.extra);
      case 'scroll':
        return handleScroll(step.param);
      case 'keypress':
        return handleKeypress(step.param, step.extra);
      case 'getVariable':
        return handleGetVariable(step.param, step.extra);
      case 'waitForElement': {
        const extraTimeout = step.extra ? Number.parseInt(step.extra, 10) : NaN;
        const timeoutMs =
          step.options?.timeoutMs ??
          (Number.isFinite(extraTimeout) && extraTimeout > 0 ? extraTimeout : defaultTimeoutMs);
        await waitForElement(step.param, timeoutMs);
        return { ok: true, message: `Elemen "${step.param}" sudah tampil.` };
      }
      default:
        return { ok: false, error: `Aksi "${step.action}" bukan aksi DOM content script.` };
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
