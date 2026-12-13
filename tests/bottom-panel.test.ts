// @vitest-environment happy-dom
import { h, render } from 'preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BottomPanel, formatVarPreview, VAR_EXPANDED_CAP, VAR_PREVIEW_LIMIT } from '../src/sidepanel/components/BottomPanel';

type PanelPatch = { height?: number; collapsed?: boolean };

function dispatchPointer(target: EventTarget, type: string, clientY: number, button = 0) {
  const EventCtor = typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
  const ev = new EventCtor(type, {
    bubbles: true,
    cancelable: true,
    clientY,
    button,
  });
  target.dispatchEvent(ev);
}

describe('BottomPanel smooth drag & collapse', () => {
  let container: HTMLDivElement;
  let rafQueue: FrameRequestCallback[];
  let origRaf: typeof window.requestAnimationFrame;
  let origCancelRaf: typeof window.cancelAnimationFrame;

  const flushRaf = () => {
    const callbacks = rafQueue.splice(0, rafQueue.length);
    for (const cb of callbacks) cb(performance.now());
  };

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });

    rafQueue = [];
    origRaf = window.requestAnimationFrame;
    origCancelRaf = window.cancelAnimationFrame;
    window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    }) as typeof window.requestAnimationFrame;
    window.cancelAnimationFrame = vi.fn();
  });

  afterEach(() => {
    render(null, container);
    container.remove();
    window.requestAnimationFrame = origRaf;
    window.cancelAnimationFrame = origCancelRaf;
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  });

  const mount = (opts: { height?: number; collapsed?: boolean; onPanelChange: (p: PanelPatch) => void }) => {
    render(
      h(BottomPanel, {
        logs: [],
        variables: {},
        activeLoop: null,
        scenarioCount: 1,
        activeStepCount: 0,
        overlaySettings: { showOverlayOnRun: false, overlayOpacity: 0.75, overlayMessage: 'Run' },
        height: opts.height ?? 195,
        collapsed: opts.collapsed ?? false,
        onPanelChange: opts.onPanelChange,
        onUpdateOverlaySettings: vi.fn(),
        onOverlayShow: vi.fn(),
        onOverlayHide: vi.fn(),
        onClearLogs: vi.fn(),
      }),
      container
    );
    return container.querySelector('.bottom-panel') as HTMLDivElement;
  };

  it('toggles collapsed via chevron and expands via tab click while collapsed', () => {
    const onPanelChange = vi.fn();
    mount({ height: 195, collapsed: false, onPanelChange });

    const toggleBtn = container.querySelector('button[title="Sembunyikan panel bawah"]') as HTMLButtonElement;
    toggleBtn.click();
    expect(onPanelChange).toHaveBeenCalledWith({ collapsed: true });

    onPanelChange.mockClear();
    mount({ height: 195, collapsed: true, onPanelChange });
    const varTab = Array.from(container.querySelectorAll('.bottom-tab-btn')).find((el) =>
      el.textContent?.includes('Var')
    ) as HTMLButtonElement;
    varTab.click();
    expect(onPanelChange).toHaveBeenCalledWith({ collapsed: false });
  });

  it('resizes DOM directly via rAF without calling onPanelChange during move, then collapses on release', () => {
    const onPanelChange = vi.fn();
    const panel = mount({ height: 195, collapsed: false, onPanelChange });
    const handle = container.querySelector('.resize-handle') as HTMLDivElement;

    dispatchPointer(handle, 'pointerdown', 400);
    dispatchPointer(window, 'pointermove', 540); // 195 - 140 = 55px (below collapse margin)
    flushRaf();

    expect(panel.style.height).toBe('55px');
    expect(panel.classList.contains('dragging')).toBe(true);
    expect(onPanelChange).not.toHaveBeenCalled();

    dispatchPointer(window, 'pointerup', 540);
    expect(panel.classList.contains('dragging')).toBe(false);
    expect(onPanelChange).toHaveBeenCalledTimes(1);
    expect(onPanelChange).toHaveBeenCalledWith({ collapsed: true });
    expect(panel.style.height).toBe('44px');
  });

  it('expands when dragging empty .bottom-tabs upward, but ignores pointerdown on tab buttons', () => {
    const onPanelChange = vi.fn();
    const panel = mount({ height: 195, collapsed: true, onPanelChange });
    const tabsBar = container.querySelector('.bottom-tabs') as HTMLDivElement;
    const logBtn = container.querySelector('.bottom-tab-btn') as HTMLButtonElement;

    // Button click inside header must NOT initiate drag
    dispatchPointer(logBtn, 'pointerdown', 700);
    dispatchPointer(window, 'pointermove', 550);
    flushRaf();
    dispatchPointer(window, 'pointerup', 550);
    expect(onPanelChange).not.toHaveBeenCalled();

    // Dragging empty space inside .bottom-tabs upward expands smoothly
    dispatchPointer(tabsBar, 'pointerdown', 700);
    dispatchPointer(window, 'pointermove', 520); // 44 + 180 = 224px
    flushRaf();
    expect(panel.style.height).toBe('224px');
    expect(onPanelChange).not.toHaveBeenCalled();

    dispatchPointer(window, 'pointerup', 520);
    expect(onPanelChange).toHaveBeenCalledTimes(1);
    expect(onPanelChange).toHaveBeenCalledWith({ collapsed: false, height: 224 });
  });

  it('resets panel inline height to collapsed height if dragged slightly up and released inside collapse zone', () => {
    const onPanelChange = vi.fn();
    const panel = mount({ height: 195, collapsed: true, onPanelChange });
    const handle = container.querySelector('.resize-handle') as HTMLDivElement;

    dispatchPointer(handle, 'pointerdown', 700);
    dispatchPointer(window, 'pointermove', 684); // 44 + 16 = 60px (<= 44 + 24)
    flushRaf();
    expect(panel.style.height).toBe('60px');

    dispatchPointer(window, 'pointerup', 684);
    expect(onPanelChange).toHaveBeenCalledWith({ collapsed: true });
    expect(panel.style.height).toBe('44px');
  });

  it('resets height to 195px and expands on handle double-click', () => {
    const onPanelChange = vi.fn();
    mount({ height: 340, collapsed: true, onPanelChange });
    const handle = container.querySelector('.resize-handle') as HTMLDivElement;

    handle.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(onPanelChange).toHaveBeenCalledWith({ collapsed: false, height: 195 });
  });

  it('truncates long Var values, toggles Lihat/Ringkas safely, copies full value, and shows v0.5.0', async () => {
    const longHtml = '<div>'.repeat(7400); // 37,000 chars
    const shortVal = 'OK-200';
    const previewInfo = formatVarPreview(longHtml);
    expect(previewInfo.truncated).toBe(true);
    expect(previewInfo.preview.length).toBe(VAR_PREVIEW_LIMIT + 1);
    expect(previewInfo.length).toBe(37000);
    expect(formatVarPreview(shortVal).truncated).toBe(false);

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    render(
      h(BottomPanel, {
        logs: [],
        variables: { statusSandbox: longHtml, kode: shortVal },
        activeLoop: null,
        scenarioCount: 1,
        activeStepCount: 0,
        overlaySettings: { showOverlayOnRun: false, overlayOpacity: 0.75, overlayMessage: 'Run' },
        height: 195,
        collapsed: false,
        onPanelChange: vi.fn(),
        onUpdateOverlaySettings: vi.fn(),
        onOverlayShow: vi.fn(),
        onOverlayHide: vi.fn(),
        onClearLogs: vi.fn(),
      }),
      container
    );

    // Switch to Var tab
    const varTab = Array.from(container.querySelectorAll('.bottom-tab-btn')).find((el) =>
      el.textContent?.includes('Var')
    ) as HTMLButtonElement;
    varTab.click();
    await Promise.resolve();

    expect(container.querySelector('.var-len-badge')?.textContent).toContain('37');
    expect(container.querySelector('.var-val-expanded')).toBeNull();

    // Expand long value
    const toggleBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Lihat'
    ) as HTMLButtonElement;
    toggleBtn.click();
    await Promise.resolve();

    const expanded = container.querySelector('.var-val-expanded') as HTMLPreElement;
    expect(expanded).not.toBeNull();
    expect(expanded.textContent!.length).toBeLessThan(VAR_EXPANDED_CAP + 200);
    expect(expanded.textContent).toContain('klik Salin untuk teks penuh');

    // Copy full 37,000 char value
    const copyBtns = container.querySelectorAll('button[title="Salin nilai variabel"]');
    (copyBtns[0] as HTMLButtonElement).click();
    await Promise.resolve();
    expect(writeText).toHaveBeenCalledWith(longHtml);

    // Collapse back
    const collapseBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Ringkas'
    ) as HTMLButtonElement;
    collapseBtn.click();
    await Promise.resolve();
    expect(container.querySelector('.var-val-expanded')).toBeNull();

    // Info tab displays v1.0.0
    const infoTab = Array.from(container.querySelectorAll('.bottom-tab-btn')).find((el) =>
      el.textContent?.includes('Info')
    ) as HTMLButtonElement;
    infoTab.click();
    await Promise.resolve();
    expect(container.textContent).toContain('v1.0.0');
  });

  it('filters Log tab by level (Semua / Error / Warn) and copies only visible entries', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    render(
      h(BottomPanel, {
        logs: [
          { id: '1', timestamp: '01:00:00', level: 'info', message: 'Info line' },
          { id: '2', timestamp: '01:00:01', level: 'warn', message: 'Warn line' },
          { id: '3', timestamp: '01:00:02', level: 'error', message: 'Error line' },
        ],
        variables: {},
        activeLoop: null,
        scenarioCount: 1,
        activeStepCount: 0,
        overlaySettings: { showOverlayOnRun: false, overlayOpacity: 0.75, overlayMessage: 'Run' },
        height: 195,
        collapsed: false,
        onPanelChange: vi.fn(),
        onUpdateOverlaySettings: vi.fn(),
        onOverlayShow: vi.fn(),
        onOverlayHide: vi.fn(),
        onClearLogs: vi.fn(),
      }),
      container
    );

    const errFilterBtn = Array.from(container.querySelectorAll('.log-filter-btn')).find((b) =>
      b.textContent?.includes('Error')
    ) as HTMLButtonElement;
    errFilterBtn.click();
    await Promise.resolve();

    expect(container.querySelectorAll('.log-item')).toHaveLength(1);
    expect(container.querySelector('.log-item')?.textContent).toContain('Error line');

    const copyBtn = container.querySelector('button[title="Salin semua log"]') as HTMLButtonElement;
    copyBtn.click();
    await Promise.resolve();
    expect(writeText).toHaveBeenCalledWith('[01:00:02] [ERROR] Error line');

    const warnFilterBtn = Array.from(container.querySelectorAll('.log-filter-btn')).find((b) =>
      b.textContent?.includes('Warn')
    ) as HTMLButtonElement;
    warnFilterBtn.click();
    await Promise.resolve();
    expect(container.querySelectorAll('.log-item')).toHaveLength(1);
    expect(container.querySelector('.log-item')?.textContent).toContain('Warn line');
  });
});
