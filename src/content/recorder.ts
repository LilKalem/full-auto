import type { RecordedStepDraft } from '../shared/types';
import { deepElementFromPoint, describePickedElement, generateBestSelector } from './picker';
import { isElementVisible, isInsideFullAutoHost } from './selector';

export const RECORDER_HOST_ID = 'full-auto-recorder-host';
const TYPE_DEBOUNCE_MS = 450;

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

interface PendingType {
  el: Element;
  selector: string;
  value: string;
  label?: string;
  timer: ReturnType<typeof setTimeout>;
}

interface ActiveRecorderSession {
  count: number;
  pendingType: PendingType | null;
  lastEmittedType: { el: Element; value: string } | null;
  callbacks: {
    onEvent: (draft: RecordedStepDraft) => void;
    onStopClick: () => void;
  };
  host: HTMLDivElement;
  badgeText: HTMLSpanElement;
  cleanup: () => void;
}

let activeRecorder: ActiveRecorderSession | null = null;

function isTextLikeInput(el: Element): el is HTMLInputElement | HTMLTextAreaElement {
  if (el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLInputElement) {
    const type = (el.type || 'text').toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(type);
  }
  return false;
}

function getEventTargetElement(e: Event): Element | null {
  if (typeof e.composedPath === 'function') {
    const path = e.composedPath();
    if (path.length > 0 && path[0] instanceof Element) {
      return path[0];
    }
  }
  return e.target instanceof Element ? e.target : null;
}

function buildInputLabel(el: Element): string {
  const hint =
    el.getAttribute('placeholder') ||
    el.getAttribute('name') ||
    el.id ||
    el.tagName.toLowerCase();
  return `Ketik di ${hint.slice(0, 32)}`;
}

function flushPendingType(emit = true): RecordedStepDraft | null {
  const session = activeRecorder;
  if (!session || !session.pendingType) return null;
  const pending = session.pendingType;
  session.pendingType = null;
  clearTimeout(pending.timer);

  if (
    session.lastEmittedType &&
    session.lastEmittedType.el === pending.el &&
    session.lastEmittedType.value === pending.value
  ) {
    return null;
  }

  session.lastEmittedType = { el: pending.el, value: pending.value };
  const draft: RecordedStepDraft = {
    action: 'type',
    param: pending.selector,
    extra: pending.value,
    label: pending.label,
  };
  if (emit) {
    session.callbacks.onEvent(draft);
  }
  return draft;
}

function formatBadgeText(count: number): string {
  return `Merekam (${count} step)`;
}

function resolveRecordHoverTarget(raw: Element): Element {
  const tag = raw.tagName.toLowerCase();
  if (tag === 'select' || tag === 'option' || isTextLikeInput(raw)) {
    return raw;
  }
  return raw.closest('button, a, [role="button"], input, label') ?? raw;
}

function formatHoverTooltip(el: Element, selector: string): string {
  if (el instanceof HTMLSelectElement) {
    return `dropdown · ${selector}`;
  }
  if (isTextLikeInput(el) || (el instanceof HTMLElement && el.isContentEditable)) {
    return `ketik · ${selector}`;
  }
  return `klik · ${selector}`;
}

export function isRecorderActive(): boolean {
  return activeRecorder !== null;
}

export function updateRecorderCount(count: number): void {
  if (!activeRecorder) return;
  activeRecorder.count = count;
  activeRecorder.badgeText.textContent = formatBadgeText(count);
}

export function stopRecorder(emitFlush = true): RecordedStepDraft | null {
  if (!activeRecorder) return null;
  const flushed = flushPendingType(emitFlush);
  const session = activeRecorder;
  activeRecorder = null;
  session.cleanup();
  return flushed;
}

export function startRecorder(
  initialCount: number,
  callbacks: { onEvent: (draft: RecordedStepDraft) => void; onStopClick: () => void }
): void {
  if (activeRecorder) {
    activeRecorder.callbacks = callbacks;
    updateRecorderCount(initialCount);
    return;
  }

  const host = document.createElement('div');
  host.id = RECORDER_HOST_ID;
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
    .badge {
      position: fixed;
      right: 16px;
      bottom: 16px;
      pointer-events: auto;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 7px 12px;
      background: #0f172a;
      color: #f8fafc;
      border: 1px solid #10b981;
      border-radius: 999px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
      font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
      font-size: 12px;
      font-weight: 600;
      z-index: 2147483647;
    }
    .dot {
      width: 9px;
      height: 9px;
      border-radius: 999px;
      background: #ef4444;
      animation: fa-rec-pulse 1.2s ease-in-out infinite;
    }
    @keyframes fa-rec-pulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.35; }
    }
    @media (prefers-reduced-motion: reduce) {
      .dot { animation: none; }
    }
    .stop-btn {
      background: #ef4444;
      color: #ffffff;
      border: none;
      border-radius: 999px;
      padding: 3px 10px;
      font-size: 11px;
      font-weight: 700;
      cursor: pointer;
    }
    .stop-btn:hover {
      background: #dc2626;
    }
  `;

  const highlightBox = document.createElement('div');
  highlightBox.className = 'highlight';

  const tooltip = document.createElement('div');
  tooltip.className = 'tooltip';

  const badge = document.createElement('div');
  badge.className = 'badge';

  const dot = document.createElement('span');
  dot.className = 'dot';

  const badgeText = document.createElement('span');
  badgeText.textContent = formatBadgeText(initialCount);

  const stopBtn = document.createElement('button');
  stopBtn.type = 'button';
  stopBtn.className = 'stop-btn';
  stopBtn.textContent = '■ Selesai';
  stopBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const cb = activeRecorder?.callbacks.onStopClick;
    stopRecorder();
    cb?.();
  });

  badge.append(dot, badgeText, stopBtn);
  shadow.append(style, highlightBox, tooltip, badge);
  (document.documentElement || document.body).appendChild(host);

  const scheduleType = (target: Element, value: string) => {
    const session = activeRecorder;
    if (!session) return;
    if (session.pendingType && session.pendingType.el !== target) {
      flushPendingType();
    }
    if (session.pendingType) {
      clearTimeout(session.pendingType.timer);
    }
    const selector = generateBestSelector(target);
    const label = buildInputLabel(target);
    const timer = setTimeout(() => flushPendingType(), TYPE_DEBOUNCE_MS);
    session.pendingType = { el: target, selector, value, label, timer };
  };

  const onInput = (e: Event) => {
    const target = getEventTargetElement(e);
    if (!target || isInsideFullAutoHost(target)) return;
    if (isTextLikeInput(target)) {
      scheduleType(target, target.value);
    } else if (target instanceof HTMLElement && target.isContentEditable) {
      scheduleType(target, target.textContent ?? '');
    }
  };

  const onChange = (e: Event) => {
    const target = getEventTargetElement(e);
    if (!target || isInsideFullAutoHost(target)) return;

    if (target instanceof HTMLSelectElement) {
      flushPendingType();
      const opt = target.selectedOptions?.[0];
      const extra = opt
        ? opt.value
          ? `value:${opt.value}`
          : (opt.textContent ?? '').trim()
        : target.value
          ? `value:${target.value}`
          : '';
      activeRecorder?.callbacks.onEvent({
        action: 'selectDropdown',
        param: generateBestSelector(target),
        extra,
        label: 'Pilih dropdown',
      });
      return;
    }

    if (isTextLikeInput(target)) {
      const session = activeRecorder;
      if (!session) return;
      if (
        session.lastEmittedType &&
        session.lastEmittedType.el === target &&
        session.lastEmittedType.value === target.value
      ) {
        return;
      }
      if (session.pendingType) {
        clearTimeout(session.pendingType.timer);
      }
      session.pendingType = {
        el: target,
        selector: generateBestSelector(target),
        value: target.value,
        label: buildInputLabel(target),
        timer: setTimeout(() => flushPendingType(), 0),
      };
      flushPendingType();
    }
  };

  const onBlur = (e: Event) => {
    const target = getEventTargetElement(e);
    if (!target || isInsideFullAutoHost(target)) return;
    if (activeRecorder?.pendingType && activeRecorder.pendingType.el === target) {
      flushPendingType();
    }
  };

  const onClick = (e: MouseEvent) => {
    const target = getEventTargetElement(e);
    if (!target || isInsideFullAutoHost(target)) return;

    const tag = target.tagName.toLowerCase();
    if (tag === 'select' || tag === 'option') return;
    if (isTextLikeInput(target)) return;

    const labelEl = target.closest('label') as HTMLLabelElement | null;
    if (
      labelEl?.control instanceof HTMLElement &&
      target !== labelEl.control &&
      isElementVisible(labelEl.control)
    ) {
      return;
    }

    const clickable = target.closest('button, a, [role="button"], input, label') ?? target;
    if (isTextLikeInput(clickable)) return;

    flushPendingType();

    const info = describePickedElement(clickable);
    if (info.selector.includes(':nth-of-type') && info.uniqueText) {
      activeRecorder?.callbacks.onEvent({
        action: 'click_by_text',
        param: info.uniqueText,
        label: `Klik "${info.uniqueText}"`,
      });
      return;
    }

    activeRecorder?.callbacks.onEvent({
      action: 'click',
      param: info.selector,
      label: info.text ? `Klik "${info.text.slice(0, 32)}"` : `Klik ${info.tag}`,
    });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' && e.key !== 'Escape') return;
    const target = getEventTargetElement(e);
    if (target && isInsideFullAutoHost(target)) return;

    flushPendingType();

    const hasTargetSelector =
      target && target !== document.body && target !== document.documentElement;
    activeRecorder?.callbacks.onEvent({
      action: 'keypress',
      param: e.key,
      extra: hasTargetSelector ? generateBestSelector(target) : undefined,
      label: `Tekan ${e.key}`,
    });
  };

  let lastHoveredEl: Element | null = null;
  let lastHoverText = '';

  const hideHover = () => {
    lastHoveredEl = null;
    highlightBox.style.display = 'none';
    tooltip.style.display = 'none';
  };

  const onMouseMove = (e: MouseEvent) => {
    const raw = deepElementFromPoint(e.clientX, e.clientY) ?? getEventTargetElement(e);
    if (!raw || isInsideFullAutoHost(raw)) {
      hideHover();
      return;
    }

    const target = resolveRecordHoverTarget(raw);
    if (
      isInsideFullAutoHost(target) ||
      target === document.body ||
      target === document.documentElement
    ) {
      hideHover();
      return;
    }

    if (target !== lastHoveredEl) {
      lastHoveredEl = target;
      const selector = generateBestSelector(target);
      lastHoverText = formatHoverTooltip(target, selector);
      tooltip.textContent = lastHoverText;
    }

    const rect = target.getBoundingClientRect();
    const top = Math.max(0, rect.top);
    const left = Math.max(0, rect.left);
    const bottom = Math.min(window.innerHeight, rect.bottom);
    const right = Math.min(window.innerWidth, rect.right);

    highlightBox.style.display = 'block';
    highlightBox.style.top = `${top}px`;
    highlightBox.style.left = `${left}px`;
    highlightBox.style.width = `${Math.max(0, right - left)}px`;
    highlightBox.style.height = `${Math.max(0, bottom - top)}px`;

    tooltip.style.display = 'block';
    const topPos = top >= 28 ? top - 24 : bottom + 4;
    tooltip.style.top = `${Math.max(4, topPos)}px`;
    tooltip.style.left = `${Math.max(4, Math.min(left, window.innerWidth - 260))}px`;
  };

  const onScroll = () => {
    hideHover();
  };

  const onMouseLeave = () => {
    hideHover();
  };

  document.addEventListener('mousemove', onMouseMove, true);
  window.addEventListener('scroll', onScroll, true);
  document.documentElement.addEventListener('mouseleave', onMouseLeave);
  document.addEventListener('input', onInput, true);
  document.addEventListener('change', onChange, true);
  document.addEventListener('blur', onBlur, true);
  document.addEventListener('click', onClick, true);
  document.addEventListener('keydown', onKeyDown, true);

  activeRecorder = {
    count: initialCount,
    pendingType: null,
    lastEmittedType: null,
    callbacks,
    host,
    badgeText,
    cleanup() {
      document.removeEventListener('mousemove', onMouseMove, true);
      window.removeEventListener('scroll', onScroll, true);
      document.documentElement.removeEventListener('mouseleave', onMouseLeave);
      document.removeEventListener('input', onInput, true);
      document.removeEventListener('change', onChange, true);
      document.removeEventListener('blur', onBlur, true);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKeyDown, true);
      host.remove();
    },
  };
}
