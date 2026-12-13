export type CdpEventListener = (
  tabId: number,
  method: string,
  params?: Record<string, unknown>
) => void;

export interface CdpTransport {
  attach(tabId: number, protocolVersion: string): Promise<void>;
  detach(tabId: number): Promise<void>;
  sendCommand<T = Record<string, unknown>>(
    tabId: number,
    method: string,
    params?: Record<string, unknown>
  ): Promise<T>;
  addEventListener(listener: CdpEventListener): void;
  removeEventListener(listener: CdpEventListener): void;
  addDetachListener(listener: (tabId: number, reason: string) => void): void;
}

export interface CdpKeyInfo {
  key: string;
  code: string;
  windowsVirtualKeyCode: number;
  modifiers: number; // Alt=1, Ctrl=2, Meta=4, Shift=8
}

export function parseCdpKeyCombo(combo: string): CdpKeyInfo {
  const tokens = combo.split('+').map((t) => t.trim()).filter(Boolean);
  let modifiers = 0;
  const mainKey = tokens[tokens.length - 1] ?? '';

  for (let i = 0; i < tokens.length - 1; i++) {
    const mod = tokens[i].toLowerCase();
    if (mod === 'alt') modifiers |= 1;
    else if (mod === 'ctrl' || mod === 'control') modifiers |= 2;
    else if (mod === 'meta' || mod === 'cmd' || mod === 'command') modifiers |= 4;
    else if (mod === 'shift') modifiers |= 8;
  }

  const lower = mainKey.toLowerCase();
  const map: Record<string, { key: string; code: string; vk: number }> = {
    backspace: { key: 'Backspace', code: 'Backspace', vk: 8 },
    tab: { key: 'Tab', code: 'Tab', vk: 9 },
    enter: { key: 'Enter', code: 'Enter', vk: 13 },
    escape: { key: 'Escape', code: 'Escape', vk: 27 },
    esc: { key: 'Escape', code: 'Escape', vk: 27 },
    space: { key: ' ', code: 'Space', vk: 32 },
    arrowleft: { key: 'ArrowLeft', code: 'ArrowLeft', vk: 37 },
    arrowup: { key: 'ArrowUp', code: 'ArrowUp', vk: 38 },
    arrowright: { key: 'ArrowRight', code: 'ArrowRight', vk: 39 },
    arrowdown: { key: 'ArrowDown', code: 'ArrowDown', vk: 40 },
    delete: { key: 'Delete', code: 'Delete', vk: 46 },
  };

  if (map[lower]) {
    return {
      key: map[lower].key,
      code: map[lower].code,
      windowsVirtualKeyCode: map[lower].vk,
      modifiers,
    };
  }

  const fnMatch = /^f([1-9]|1[0-2])$/i.exec(mainKey);
  if (fnMatch) {
    const n = Number.parseInt(fnMatch[1], 10);
    return {
      key: `F${n}`,
      code: `F${n}`,
      windowsVirtualKeyCode: 111 + n,
      modifiers,
    };
  }

  if (mainKey.length === 1) {
    const upper = mainKey.toUpperCase();
    if (/^[A-Z]$/.test(upper)) {
      return {
        key: mainKey,
        code: `Key${upper}`,
        windowsVirtualKeyCode: upper.charCodeAt(0),
        modifiers,
      };
    }
    if (/^[0-9]$/.test(mainKey)) {
      return {
        key: mainKey,
        code: `Digit${mainKey}`,
        windowsVirtualKeyCode: mainKey.charCodeAt(0),
        modifiers,
      };
    }
  }

  return {
    key: mainKey,
    code: mainKey,
    windowsVirtualKeyCode: 0,
    modifiers,
  };
}

function buildDeepFindScript(selector: string): string {
  const selJson = JSON.stringify(selector.trim());
  return `(() => {
    const sel = ${selJson};
    if (sel.startsWith('/') || sel.startsWith('(/') || sel.toLowerCase().startsWith('xpath:')) {
      const xp = sel.replace(/^xpath:/i, '');
      const r = document.evaluate(xp, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
      return r.singleNodeValue instanceof Element ? r.singleNodeValue : null;
    }
    const direct = document.querySelector(sel);
    if (direct) return direct;
    const walk = (root) => {
      for (const el of root.querySelectorAll('*')) {
        if (el.shadowRoot) {
          const hit = el.shadowRoot.querySelector(sel);
          if (hit) return hit;
          const nested = walk(el.shadowRoot);
          if (nested) return nested;
        }
      }
      return null;
    };
    return walk(document);
  })()`;
}

export interface CdpActions {
  clickCdp(tabId: number, selector: string, mode?: string): Promise<void>;
  typeCdp(tabId: number, selector: string, rawText: string): Promise<void>;
  keypressCdp(tabId: number, combo: string, focusSelector?: string): Promise<void>;
  evaluate(tabId: number, expression: string): Promise<unknown>;
  uploadFiles(tabId: number, selector: string, rawFiles: string): Promise<number>;
  dispatchDebugEvent(tabId: number, spec: string, payloadJson?: string): Promise<unknown>;
  waitForExpression(tabId: number, exprOrSelector: string, timeoutMs: number, signal: AbortSignal): Promise<void>;
  waitForNetworkIdle(tabId: number, idleTimeMs: number, timeoutMs: number, signal: AbortSignal): Promise<void>;
  detachAll(): Promise<void>;
}

export class CdpController implements CdpActions {
  private readonly transport: CdpTransport;
  private readonly attachedTabs = new Set<number>();

  constructor(transport: CdpTransport) {
    this.transport = transport;
    this.transport.addDetachListener((tabId) => {
      this.attachedTabs.delete(tabId);
    });
  }

  async ensureAttached(tabId: number): Promise<void> {
    if (this.attachedTabs.has(tabId)) return;
    await this.transport.attach(tabId, '1.3');
    this.attachedTabs.add(tabId);
  }

  async detachTab(tabId: number): Promise<void> {
    if (!this.attachedTabs.has(tabId)) return;
    this.attachedTabs.delete(tabId);
    try {
      await this.transport.detach(tabId);
    } catch {
      // Tab may already be closed or detached by user
    }
  }

  async detachAll(): Promise<void> {
    const ids = Array.from(this.attachedTabs);
    for (const id of ids) {
      await this.detachTab(id);
    }
  }

  async evaluate(tabId: number, expression: string): Promise<unknown> {
    await this.ensureAttached(tabId);
    const res = await this.transport.sendCommand<{
      result?: { value?: unknown; description?: string };
      exceptionDetails?: { text?: string; exception?: { description?: string } };
    }>(tabId, 'Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });

    if (res?.exceptionDetails) {
      const msg =
        res.exceptionDetails.exception?.description ??
        res.exceptionDetails.text ??
        'CDP Runtime.evaluate error';
      throw new Error(msg);
    }

    return res?.result?.value;
  }

  async clickCdp(tabId: number, selector: string, mode = 'single'): Promise<void> {
    await this.ensureAttached(tabId);
    const coords = (await this.evaluate(
      tabId,
      `(() => {
        const el = ${buildDeepFindScript(selector)};
        if (!el) return null;
        el.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'center' });
        const rect = el.getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      })()`
    )) as { x: number; y: number } | null;

    if (!coords) {
      throw new Error(`CDP Click gagal: elemen "${selector}" tidak ditemukan.`);
    }

    const cleanMode = mode.trim().toLowerCase();
    const button = cleanMode === 'right' ? 'right' : 'left';
    const clickCount = cleanMode === 'double' ? 2 : 1;

    await this.transport.sendCommand(tabId, 'Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: coords.x,
      y: coords.y,
    });
    for (let i = 1; i <= clickCount; i++) {
      await this.transport.sendCommand(tabId, 'Input.dispatchMouseEvent', {
        type: 'mousePressed',
        x: coords.x,
        y: coords.y,
        button,
        clickCount: i,
      });
      await this.transport.sendCommand(tabId, 'Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        x: coords.x,
        y: coords.y,
        button,
        clickCount: i,
      });
    }
  }

  async typeCdp(tabId: number, selector: string, rawText: string): Promise<void> {
    await this.ensureAttached(tabId);
    const isAppend = rawText.startsWith('append:');
    const text = isAppend ? rawText.slice('append:'.length) : rawText;

    const focused = (await this.evaluate(
      tabId,
      `(() => {
        const el = ${buildDeepFindScript(selector)};
        if (!el) return false;
        el.scrollIntoView({ behavior: 'auto', block: 'center' });
        el.focus();
        if (!${JSON.stringify(isAppend)} && ('value' in el)) {
          if (typeof el.select === 'function') el.select();
          else el.value = '';
        }
        return true;
      })()`
    )) as boolean;

    if (!focused) {
      throw new Error(`CDP Type gagal: elemen "${selector}" tidak ditemukan.`);
    }

    await this.transport.sendCommand(tabId, 'Input.insertText', { text });
  }

  async keypressCdp(tabId: number, combo: string, focusSelector?: string): Promise<void> {
    await this.ensureAttached(tabId);
    if (focusSelector && focusSelector.trim()) {
      await this.evaluate(
        tabId,
        `(() => { const el = ${buildDeepFindScript(focusSelector)}; if (el && typeof el.focus === 'function') el.focus(); })()`
      );
    }

    const info = parseCdpKeyCombo(combo);
    await this.transport.sendCommand(tabId, 'Input.dispatchKeyEvent', {
      type: 'rawKeyDown',
      key: info.key,
      code: info.code,
      windowsVirtualKeyCode: info.windowsVirtualKeyCode,
      modifiers: info.modifiers,
    });
    await this.transport.sendCommand(tabId, 'Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: info.key,
      code: info.code,
      windowsVirtualKeyCode: info.windowsVirtualKeyCode,
      modifiers: info.modifiers,
    });
  }

  async uploadFiles(tabId: number, selector: string, rawFiles: string): Promise<number> {
    const files = rawFiles
      .split(/[;\r\n]+/)
      .map((f) => f.trim())
      .filter(Boolean);
    if (files.length === 0) {
      throw new Error('debug_upload memerlukan minimal 1 path file lokal.');
    }

    await this.ensureAttached(tabId);
    await this.transport.sendCommand(tabId, 'DOM.enable');
    const doc = await this.transport.sendCommand<{ root: { nodeId: number } }>(
      tabId,
      'DOM.getDocument',
      { depth: -1, pierce: true }
    );
    const queried = await this.transport.sendCommand<{ nodeId: number }>(
      tabId,
      'DOM.querySelector',
      { nodeId: doc.root.nodeId, selector: selector.trim() }
    );

    if (!queried?.nodeId) {
      throw new Error(`CDP Upload gagal: input file "${selector}" tidak ditemukan.`);
    }

    await this.transport.sendCommand(tabId, 'DOM.setFileInputFiles', {
      nodeId: queried.nodeId,
      files,
    });
    return files.length;
  }

  async dispatchDebugEvent(
    tabId: number,
    spec: string,
    payloadJson?: string
  ): Promise<unknown> {
    await this.ensureAttached(tabId);
    let payload: Record<string, unknown> | undefined;
    if (payloadJson && payloadJson.trim()) {
      payload = JSON.parse(payloadJson) as Record<string, unknown>;
    }

    if (spec.includes('.')) {
      return this.transport.sendCommand(tabId, spec.trim(), payload);
    }

    return this.evaluate(
      tabId,
      `document.dispatchEvent(new CustomEvent(${JSON.stringify(spec.trim())}, { detail: ${JSON.stringify(payload ?? null)}, bubbles: true }))`
    );
  }

  async waitForExpression(
    tabId: number,
    exprOrSelector: string,
    timeoutMs: number,
    signal: AbortSignal
  ): Promise<void> {
    await this.ensureAttached(tabId);
    const trimmed = exprOrSelector.trim();
    const isLikelySelector =
      trimmed.startsWith('#') ||
      trimmed.startsWith('.') ||
      trimmed.startsWith('[') ||
      trimmed.startsWith('/') ||
      trimmed.toLowerCase().startsWith('xpath:');

    const expr = isLikelySelector
      ? `Boolean(${buildDeepFindScript(trimmed)})`
      : trimmed;

    const deadline = Date.now() + Math.max(200, timeoutMs);
    while (!signal.aborted) {
      const value = await this.evaluate(tabId, expr);
      if (value) return;
      if (Date.now() >= deadline) {
        throw new Error(`Timeout CDP (${timeoutMs}ms): "${trimmed}" belum terpenuhi.`);
      }
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  async waitForNetworkIdle(
    tabId: number,
    idleTimeMs: number,
    timeoutMs: number,
    signal: AbortSignal
  ): Promise<void> {
    await this.ensureAttached(tabId);
    await this.transport.sendCommand(tabId, 'Network.enable');

    const inFlight = new Set<string>();

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      let idleTimer: ReturnType<typeof setTimeout> | null = null;

      const clearIdleTimer = () => {
        if (idleTimer !== null) {
          clearTimeout(idleTimer);
          idleTimer = null;
        }
      };

      const finish = (err?: Error) => {
        if (settled) return;
        settled = true;
        clearIdleTimer();
        clearTimeout(timeoutTimer);
        signal.removeEventListener('abort', onAbort);
        this.transport.removeEventListener(onEvent);
        if (err) reject(err);
        else resolve();
      };

      const scheduleIdle = () => {
        clearIdleTimer();
        if (inFlight.size === 0) {
          idleTimer = setTimeout(() => finish(), Math.max(50, idleTimeMs));
        }
      };

      const onEvent: CdpEventListener = (eventTabId, method, params) => {
        if (eventTabId !== tabId || settled) return;
        const reqId = typeof params?.requestId === 'string' ? params.requestId : null;
        if (!reqId) return;

        if (method === 'Network.requestWillBeSent') {
          inFlight.add(reqId);
          clearIdleTimer();
        } else if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') {
          inFlight.delete(reqId);
          scheduleIdle();
        }
      };

      const onAbort = () => finish();

      this.transport.addEventListener(onEvent);
      signal.addEventListener('abort', onAbort, { once: true });

      const timeoutTimer = setTimeout(() => {
        finish(new Error(`Timeout network idle (${timeoutMs}ms): masih ada ${inFlight.size} request aktif.`));
      }, Math.max(200, timeoutMs));

      scheduleIdle();
    });
  }
}
