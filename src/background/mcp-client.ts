import type { McpBridgeConfig, McpBridgeStatus } from '../shared/types';

export type McpRpcHandler = (
  method: string,
  params: Record<string, unknown>
) => Promise<unknown>;

export interface WebSocketLike {
  readonly readyState: number;
  readonly OPEN: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: 'open' | 'message' | 'close' | 'error', listener: (ev: { data?: unknown }) => void): void;
}

export type WebSocketFactory = (url: string) => WebSocketLike;

type ServerFrame =
  | { type: 'HELLO_OK' }
  | { type: 'HELLO_ERR'; error?: string }
  | { type: 'PONG' }
  | { type: 'RPC_REQ'; id: string; method: string; params?: Record<string, unknown> };

const HEARTBEAT_MS = 20000;
const BASE_BACKOFF_MS = 2000;
const MAX_BACKOFF_MS = 15000;

function defaultWsFactory(url: string): WebSocketLike {
  return new WebSocket(url) as unknown as WebSocketLike;
}

export class McpBridgeClient {
  private config: McpBridgeConfig = {
    enabled: false,
    port: 39393,
    token: '',
    enforcePrivacy: true,
  };
  private status: McpBridgeStatus = {
    state: 'disabled',
    port: 39393,
  };
  private ws: WebSocketLike | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private backoffMs = BASE_BACKOFF_MS;
  private disposed = false;
  private connectionSeq = 0;

  private readonly onRpc: McpRpcHandler;
  private readonly onStatus: (status: McpBridgeStatus) => void;
  private readonly wsFactory: WebSocketFactory;

  constructor(
    onRpc: McpRpcHandler,
    onStatus: (status: McpBridgeStatus) => void,
    wsFactory: WebSocketFactory = defaultWsFactory
  ) {
    this.onRpc = onRpc;
    this.onStatus = onStatus;
    this.wsFactory = wsFactory;
  }

  getConfig(): McpBridgeConfig {
    return { ...this.config };
  }

  getStatus(): McpBridgeStatus {
    return { ...this.status };
  }

  private setStatus(next: McpBridgeStatus): void {
    this.status = next;
    this.onStatus({ ...next });
  }

  private clearTimers(): void {
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private closeSocket(): void {
    this.connectionSeq++;
    const current = this.ws;
    this.ws = null;
    if (current) {
      try {
        current.close(1000, 'client_reset');
      } catch {
        // Ignore close errors
      }
    }
  }

  applyConfig(config: McpBridgeConfig): void {
    this.config = { ...config };
    this.clearTimers();
    this.closeSocket();
    this.backoffMs = BASE_BACKOFF_MS;

    if (this.disposed || !config.enabled) {
      this.setStatus({ state: 'disabled', port: config.port });
      return;
    }

    if (!config.token.trim()) {
      this.setStatus({
        state: 'disconnected',
        port: config.port,
        lastError: 'Pairing token belum diisi.',
      });
      return;
    }

    this.connectNow();
  }

  reconnectNow(): void {
    if (this.disposed || !this.config.enabled || !this.config.token.trim()) return;
    this.clearTimers();
    this.closeSocket();
    this.backoffMs = BASE_BACKOFF_MS;
    this.connectNow();
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimers();
    this.closeSocket();
  }

  private sendJson(ws: WebSocketLike, payload: Record<string, unknown>): void {
    if (ws.readyState !== ws.OPEN) return;
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Ignore send errors on closing socket
    }
  }

  private startHeartbeat(ws: WebSocketLike, seq: number): void {
    if (this.heartbeatTimer !== null) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = setInterval(() => {
      if (this.disposed || seq !== this.connectionSeq || this.ws !== ws) return;
      this.sendJson(ws, { type: 'PING' });
    }, HEARTBEAT_MS);
  }

  private scheduleReconnect(seq: number, reason?: string): void {
    if (this.disposed || seq !== this.connectionSeq) return;
    if (!this.config.enabled || !this.config.token.trim()) return;
    if (this.status.state === 'auth_failed') return;

    this.setStatus({
      state: 'disconnected',
      port: this.config.port,
      lastError: reason,
    });

    const delay = this.backoffMs;
    this.backoffMs = Math.min(MAX_BACKOFF_MS, this.backoffMs * 2);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.disposed || !this.config.enabled || this.status.state === 'auth_failed') return;
      this.connectNow();
    }, delay);
  }

  private connectNow(): void {
    if (this.disposed || !this.config.enabled || !this.config.token.trim()) return;
    const seq = ++this.connectionSeq;
    const url = `ws://127.0.0.1:${this.config.port}/ws`;
    this.setStatus({ state: 'connecting', port: this.config.port });

    let ws: WebSocketLike;
    try {
      ws = this.wsFactory(url);
    } catch (err) {
      this.scheduleReconnect(
        seq,
        err instanceof Error ? err.message : 'Gagal membuka koneksi WebSocket lokal.'
      );
      return;
    }

    this.ws = ws;

    ws.addEventListener('open', () => {
      if (this.disposed || seq !== this.connectionSeq) return;
      this.sendJson(ws, {
        type: 'HELLO',
        token: this.config.token.trim(),
        version: '1.0.0',
      });
    });

    ws.addEventListener('message', (ev) => {
      if (this.disposed || seq !== this.connectionSeq) return;
      if (typeof ev.data !== 'string') return;
      let msg: ServerFrame;
      try {
        msg = JSON.parse(ev.data) as ServerFrame;
      } catch {
        return;
      }

      if (msg.type === 'HELLO_OK') {
        this.backoffMs = BASE_BACKOFF_MS;
        const now = Date.now();
        this.setStatus({
          state: 'connected',
          port: this.config.port,
          connectedAt: now,
          lastActivityAt: now,
        });
        this.startHeartbeat(ws, seq);
        return;
      }

      if (msg.type === 'HELLO_ERR') {
        this.clearTimers();
        this.setStatus({
          state: 'auth_failed',
          port: this.config.port,
          lastError: msg.error ?? 'Pairing token ditolak oleh server MCP.',
        });
        try {
          ws.close(1008, 'auth_failed');
        } catch {
          // Ignore close errors
        }
        return;
      }

      if (msg.type === 'PONG') {
        this.setStatus({
          ...this.status,
          lastActivityAt: Date.now(),
        });
        return;
      }

      if (msg.type === 'RPC_REQ' && typeof msg.id === 'string' && typeof msg.method === 'string') {
        this.setStatus({
          ...this.status,
          lastActivityAt: Date.now(),
        });
        void (async () => {
          try {
            const result = await this.onRpc(msg.method, msg.params ?? {});
            if (seq !== this.connectionSeq) return;
            this.sendJson(ws, { type: 'RPC_RES', id: msg.id, ok: true, result });
          } catch (err) {
            if (seq !== this.connectionSeq) return;
            this.sendJson(ws, {
              type: 'RPC_RES',
              id: msg.id,
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        })();
      }
    });

    ws.addEventListener('error', () => {
      if (this.disposed || seq !== this.connectionSeq) return;
      if (this.heartbeatTimer !== null) {
        clearInterval(this.heartbeatTimer);
        this.heartbeatTimer = null;
      }
    });

    ws.addEventListener('close', () => {
      if (this.disposed || seq !== this.connectionSeq) return;
      if (this.heartbeatTimer !== null) {
        clearInterval(this.heartbeatTimer);
        this.heartbeatTimer = null;
      }
      this.ws = null;
      if (this.status.state !== 'auth_failed') {
        this.scheduleReconnect(
          seq,
          `Menunggu server mcp-bridge di 127.0.0.1:${this.config.port}...`
        );
      }
    });
  }
}
