import { describe, expect, it, vi } from 'vitest';
import {
  CdpController,
  parseCdpKeyCombo,
  type CdpEventListener,
  type CdpTransport,
} from '../src/background/cdp';

function createMockTransport() {
  const eventListeners = new Set<CdpEventListener>();
  const detachListeners = new Set<(tabId: number, reason: string) => void>();
  const sent: Array<{ tabId: number; method: string; params?: Record<string, unknown> }> = [];

  const transport: CdpTransport = {
    attach: vi.fn(async () => {}),
    detach: vi.fn(async () => {}),
    sendCommand: vi.fn(async (tabId: number, method: string, params?: Record<string, unknown>) => {
      sent.push({ tabId, method, params });
      if (method === 'Runtime.evaluate') {
        const expr = String(params?.expression ?? '');
        if (expr.includes('getBoundingClientRect')) {
          return { result: { value: { x: 100, y: 200 } } };
        }
        if (expr.includes('throwErr')) {
          return { exceptionDetails: { text: 'Boom JS' } };
        }
        return { result: { value: true } };
      }
      if (method === 'DOM.getDocument') {
        return { root: { nodeId: 1 } };
      }
      if (method === 'DOM.querySelector') {
        return { nodeId: 77 };
      }
      return {};
    }) as CdpTransport['sendCommand'],
    addEventListener: (l) => eventListeners.add(l),
    removeEventListener: (l) => eventListeners.delete(l),
    addDetachListener: (l) => detachListeners.add(l),
  };

  return {
    transport,
    sent,
    emitEvent: (tabId: number, method: string, params?: Record<string, unknown>) => {
      for (const l of eventListeners) l(tabId, method, params);
    },
    emitDetach: (tabId: number, reason = 'canceled_by_user') => {
      for (const l of detachListeners) l(tabId, reason);
    },
  };
}

describe('CDP controller & key combo parser', () => {
  it('parses CDP key combos with virtual key codes and modifier bitmask', () => {
    expect(parseCdpKeyCombo('Escape')).toEqual({
      key: 'Escape',
      code: 'Escape',
      windowsVirtualKeyCode: 27,
      modifiers: 0,
    });
    expect(parseCdpKeyCombo('Control+Shift+A')).toEqual({
      key: 'A',
      code: 'KeyA',
      windowsVirtualKeyCode: 65,
      modifiers: 2 | 8,
    });
    expect(parseCdpKeyCombo('F5')).toEqual({
      key: 'F5',
      code: 'F5',
      windowsVirtualKeyCode: 116,
      modifiers: 0,
    });
  });

  it('attaches on-demand once, handles click/type/keypress/upload, and detaches on detachAll', async () => {
    const mock = createMockTransport();
    const cdp = new CdpController(mock.transport);

    await cdp.clickCdp(10, '#btn', 'double');
    await cdp.typeCdp(10, '#input', 'Halo CDP');
    await cdp.keypressCdp(10, 'Escape', '#input');
    const count = await cdp.uploadFiles(10, '#file', 'C:\\a.pdf; C:\\b.pdf');

    expect(mock.transport.attach).toHaveBeenCalledTimes(1);
    expect(count).toBe(2);
    expect(mock.sent.some((s) => s.method === 'Input.dispatchMouseEvent')).toBe(true);
    expect(mock.sent.some((s) => s.method === 'Input.insertText')).toBe(true);
    expect(mock.sent.some((s) => s.method === 'Input.dispatchKeyEvent')).toBe(true);
    expect(
      mock.sent.some(
        (s) =>
          s.method === 'DOM.setFileInputFiles' &&
          JSON.stringify(s.params?.files) === JSON.stringify(['C:\\a.pdf', 'C:\\b.pdf'])
      )
    ).toBe(true);

    await cdp.detachAll();
    expect(mock.transport.detach).toHaveBeenCalledWith(10);

    // After external detach, next call re-attaches cleanly
    await cdp.evaluate(10, '1 + 1');
    mock.emitDetach(10, 'canceled_by_user');
    await cdp.evaluate(10, '2 + 2');
    expect(mock.transport.attach).toHaveBeenCalledTimes(3);
  });

  it('surfaces Runtime.evaluate exceptions clearly', async () => {
    const mock = createMockTransport();
    const cdp = new CdpController(mock.transport);
    await expect(cdp.evaluate(10, 'throwErr()')).rejects.toThrow('Boom JS');
  });

  it('waits for in-flight network requests to finish plus idle duration', async () => {
    const mock = createMockTransport();
    const cdp = new CdpController(mock.transport);
    const ac = new AbortController();

    const waitPromise = cdp.waitForNetworkIdle(10, 60, 1500, ac.signal);
    await Promise.resolve();
    await Promise.resolve();
    mock.emitEvent(10, 'Network.requestWillBeSent', { requestId: 'req-1' });
    setTimeout(() => {
      mock.emitEvent(10, 'Network.loadingFinished', { requestId: 'req-1' });
    }, 40);

    await expect(waitPromise).resolves.toBeUndefined();
    expect(mock.sent.some((s) => s.method === 'Network.enable')).toBe(true);
  });
});
