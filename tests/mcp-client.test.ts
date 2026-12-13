import { describe, expect, it, vi } from 'vitest';
import { McpBridgeClient, type WebSocketLike } from '../src/background/mcp-client';
import { exportAllDataToBackup } from '../src/shared/backup';
import { sanitizeMcpPort } from '../src/shared/storage';
import type { McpBridgeStatus } from '../src/shared/types';

class FakeWebSocket implements WebSocketLike {
  readonly OPEN = 1;
  readyState = 0;
  sent: string[] = [];
  closed = false;
  closeCode?: number;
  private listeners = new Map<string, Array<(ev: { data?: unknown }) => void>>();

  constructor(public readonly url: string) {}

  addEventListener(
    type: 'open' | 'message' | 'close' | 'error',
    listener: (ev: { data?: unknown }) => void
  ): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(code?: number): void {
    this.closed = true;
    this.closeCode = code;
    this.readyState = 3;
    this.emit('close', {});
  }

  triggerOpen(): void {
    this.readyState = this.OPEN;
    this.emit('open', {});
  }

  triggerMessage(obj: Record<string, unknown>): void {
    this.emit('message', { data: JSON.stringify(obj) });
  }

  private emit(type: string, ev: { data?: unknown }): void {
    for (const fn of this.listeners.get(type) ?? []) {
      fn(ev);
    }
  }
}

describe('McpBridgeClient & isolated storage', () => {
  it('stays completely dormant when disabled', () => {
    const statuses: McpBridgeStatus[] = [];
    const created: FakeWebSocket[] = [];
    const client = new McpBridgeClient(
      async () => ({}),
      (s) => statuses.push(s),
      (url) => {
        const ws = new FakeWebSocket(url);
        created.push(ws);
        return ws;
      }
    );

    client.applyConfig({ enabled: false, port: 39393, token: 'abc', enforcePrivacy: true });
    expect(created).toHaveLength(0);
    expect(client.getStatus().state).toBe('disabled');
    client.dispose();
  });

  it('authenticates via HELLO, dispatches RPC_REQ, and stops on HELLO_ERR', async () => {
    const statuses: McpBridgeStatus[] = [];
    const created: FakeWebSocket[] = [];
    const rpcHandler = vi.fn(async (method: string) => {
      if (method === 'ping_test') return { pong: true };
      throw new Error('denied');
    });

    const client = new McpBridgeClient(
      rpcHandler,
      (s) => statuses.push(s),
      (url) => {
        const ws = new FakeWebSocket(url);
        created.push(ws);
        return ws;
      }
    );

    client.applyConfig({ enabled: true, port: 41234, token: 'secret-tok', enforcePrivacy: true });
    expect(created).toHaveLength(1);
    expect(created[0].url).toBe('ws://127.0.0.1:41234/ws');

    created[0].triggerOpen();
    expect(JSON.parse(created[0].sent[0])).toEqual({
      type: 'HELLO',
      token: 'secret-tok',
      version: '1.0.0',
    });

    created[0].triggerMessage({ type: 'HELLO_OK' });
    expect(client.getStatus().state).toBe('connected');

    created[0].triggerMessage({ type: 'RPC_REQ', id: 'r1', method: 'ping_test', params: {} });
    await Promise.resolve();
    await Promise.resolve();
    expect(JSON.parse(created[0].sent[1])).toEqual({
      type: 'RPC_RES',
      id: 'r1',
      ok: true,
      result: { pong: true },
    });

    created[0].triggerMessage({ type: 'RPC_REQ', id: 'r2', method: 'bad_method', params: {} });
    await Promise.resolve();
    await Promise.resolve();
    expect(JSON.parse(created[0].sent[2])).toEqual({
      type: 'RPC_RES',
      id: 'r2',
      ok: false,
      error: 'denied',
    });

    // Auth failure test
    client.applyConfig({ enabled: true, port: 41234, token: 'wrong', enforcePrivacy: true });
    created[1].triggerOpen();
    created[1].triggerMessage({ type: 'HELLO_ERR', error: 'Invalid token' });
    expect(client.getStatus().state).toBe('auth_failed');
    expect(created[1].closed).toBe(true);
    client.dispose();
  });

  it('sanitizes MCP port and never includes mcp_bridge_config in backup exports', async () => {
    expect(sanitizeMcpPort(80)).toBe(39393);
    expect(sanitizeMcpPort(99999)).toBe(39393);
    expect(sanitizeMcpPort('abc')).toBe(39393);
    expect(sanitizeMcpPort(45678)).toBe(45678);

    const store: Record<string, unknown> = {
      scenarios_index: [],
      datasets_index: [],
      ui_prefs: { theme: 'slate', favoriteActions: [] },
      mcp_bridge_config: { enabled: true, port: 39393, token: 'TOP_SECRET_TOKEN', enforcePrivacy: true },
    };
    const origChrome = (globalThis as { chrome?: unknown }).chrome;
    (globalThis as { chrome?: unknown }).chrome = {
      storage: {
        local: {
          get: async (key: string) => ({ [key]: store[key] }),
        },
      },
    };
    try {
      const backup = await exportAllDataToBackup('1.0.0');
      const serialized = JSON.stringify(backup);
      expect(serialized).not.toContain('TOP_SECRET_TOKEN');
      expect(serialized).not.toContain('mcp_bridge_config');
    } finally {
      (globalThis as { chrome?: unknown }).chrome = origChrome;
    }
  });
});
