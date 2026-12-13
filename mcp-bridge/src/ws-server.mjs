import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import http from 'node:http';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_PAYLOAD_BYTES = 4 * 1024 * 1024; // 4 MB
const AUTH_TIMEOUT_MS = 3000;

export function isAllowedExtensionOrigin(origin, allowEmptyOriginForTest = false) {
  if (!origin || typeof origin !== 'string') {
    return Boolean(allowEmptyOriginForTest);
  }
  const lower = origin.trim().toLowerCase();
  return (
    lower.startsWith('chrome-extension://') ||
    lower.startsWith('edge-extension://') ||
    lower.startsWith('moz-extension://')
  );
}

function sha256(value) {
  return createHash('sha256').update(String(value), 'utf8').digest();
}

export function tokensMatch(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  return timingSafeEqual(sha256(a), sha256(b));
}

export function encodeWsFrame(opcode, payloadBuf = Buffer.alloc(0)) {
  const payload = Buffer.isBuffer(payloadBuf) ? payloadBuf : Buffer.from(payloadBuf);
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function createWsFrameParser(onMessage, onClose, onPing) {
  let buffer = Buffer.alloc(0);
  let fragOpcode = null;
  let fragChunks = [];
  let fragTotal = 0;

  return function feed(chunk) {
    buffer = buffer.length === 0 ? chunk : Buffer.concat([buffer, chunk]);

    while (buffer.length >= 2) {
      const byte0 = buffer[0];
      const byte1 = buffer[1];
      const fin = (byte0 & 0x80) !== 0;
      const opcode = byte0 & 0x0f;
      const masked = (byte1 & 0x80) !== 0;
      let payloadLen = byte1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (buffer.length < 4) return;
        payloadLen = buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (buffer.length < 10) return;
        const bigLen = buffer.readBigUInt64BE(2);
        if (bigLen > BigInt(MAX_PAYLOAD_BYTES)) {
          onClose(1009, 'Payload too large');
          return;
        }
        payloadLen = Number(bigLen);
        offset = 10;
      }

      if (payloadLen > MAX_PAYLOAD_BYTES) {
        onClose(1009, 'Payload too large');
        return;
      }

      const maskLen = masked ? 4 : 0;
      if (buffer.length < offset + maskLen + payloadLen) return;

      const maskKey = masked ? buffer.subarray(offset, offset + 4) : null;
      offset += maskLen;

      const payload = Buffer.allocUnsafe(payloadLen);
      buffer.copy(payload, 0, offset, offset + payloadLen);
      buffer = buffer.subarray(offset + payloadLen);

      if (maskKey) {
        for (let i = 0; i < payloadLen; i++) {
          payload[i] ^= maskKey[i & 3];
        }
      }

      // Control frames (may appear between fragments)
      if (opcode === 0x8) {
        onClose(1000, 'Client closed');
        return;
      }
      if (opcode === 0x9) {
        onPing(payload);
        continue;
      }
      if (opcode === 0x0a) {
        continue;
      }

      if (opcode === 0x0) {
        if (fragOpcode === null) {
          onClose(1002, 'Unexpected continuation frame');
          return;
        }
        fragTotal += payload.length;
        if (fragTotal > MAX_PAYLOAD_BYTES) {
          onClose(1009, 'Fragmented message too large');
          return;
        }
        fragChunks.push(payload);
        if (fin) {
          const full = Buffer.concat(fragChunks);
          const doneOpcode = fragOpcode;
          fragOpcode = null;
          fragChunks = [];
          fragTotal = 0;
          if (doneOpcode === 0x1) {
            onMessage(full.toString('utf8'));
          }
        }
        continue;
      }

      if (opcode === 0x1 || opcode === 0x2) {
        if (!fin) {
          fragOpcode = opcode;
          fragChunks = [payload];
          fragTotal = payload.length;
        } else if (opcode === 0x1) {
          onMessage(payload.toString('utf8'));
        }
      }
    }
  };
}

export function createExtensionBridgeServer({
  host = '127.0.0.1',
  port = 39393,
  token,
  allowEmptyOriginForTest = false,
  logger = (msg) => process.stderr.write(`[full-auto-mcp] ${msg}\n`),
} = {}) {
  let server = null;
  let activeSession = null;
  const pendingRpc = new Map();

  function rejectPending(reason) {
    for (const [, entry] of pendingRpc.entries()) {
      clearTimeout(entry.timer);
      entry.reject(new Error(reason));
    }
    pendingRpc.clear();
  }

  function closeSocket(socket, code = 1000, reason = '') {
    try {
      const reasonBuf = Buffer.from(reason, 'utf8').subarray(0, 120);
      const body = Buffer.allocUnsafe(2 + reasonBuf.length);
      body.writeUInt16BE(code, 0);
      reasonBuf.copy(body, 2);
      socket.write(encodeWsFrame(0x8, body));
    } catch {
      // Ignore write errors
    }
    try {
      socket.end();
      socket.destroy();
    } catch {
      // Ignore destroy errors
    }
  }

  function sendJson(socket, obj) {
    const buf = Buffer.from(JSON.stringify(obj), 'utf8');
    socket.write(encodeWsFrame(0x1, buf));
  }

  function handleUpgrade(req, socket) {
    const urlPath = (req.url ?? '/').split('?')[0];
    if (urlPath !== '/ws' && urlPath !== '/') {
      socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const origin = req.headers.origin;
    if (!isAllowedExtensionOrigin(origin, allowEmptyOriginForTest)) {
      logger(`Rejected WS upgrade from disallowed Origin: ${String(origin ?? '<empty>')}`);
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const wsKey = req.headers['sec-websocket-key'];
    if (!wsKey || typeof wsKey !== 'string') {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const acceptKey = createHash('sha1')
      .update(wsKey.trim() + WS_GUID)
      .digest('base64');

    socket.write(
      [
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${acceptKey}`,
        '\r\n',
      ].join('\r\n')
    );

    const session = { socket, authenticated: false };
    const authTimer = setTimeout(() => {
      if (!session.authenticated) {
        logger('Closing unauthenticated WS client (auth timeout).');
        closeSocket(socket, 1008, 'Auth timeout');
      }
    }, AUTH_TIMEOUT_MS);

    const feed = createWsFrameParser(
      (text) => {
        let msg;
        try {
          msg = JSON.parse(text);
        } catch {
          return;
        }
        if (!msg || typeof msg !== 'object') return;

        if (!session.authenticated) {
          if (msg.type === 'HELLO' && tokensMatch(msg.token, token)) {
            clearTimeout(authTimer);
            session.authenticated = true;
            if (activeSession && activeSession !== session) {
              closeSocket(activeSession.socket, 1000, 'Replaced by new extension connection');
            }
            activeSession = session;
            sendJson(socket, { type: 'HELLO_OK' });
            logger('Full Auto extension connected and authenticated.');
          } else {
            clearTimeout(authTimer);
            logger('Rejected WS client: invalid pairing token.');
            try {
              sendJson(socket, {
                type: 'HELLO_ERR',
                error: 'Invalid pairing token. Check FULL_AUTO_MCP_TOKEN.',
              });
            } catch {
              // Ignore
            }
            closeSocket(socket, 1008, 'Invalid pairing token');
          }
          return;
        }

        if (msg.type === 'PING') {
          try {
            sendJson(socket, { type: 'PONG' });
          } catch {
            // Ignore
          }
          return;
        }

        if (msg.type === 'RPC_RES' && typeof msg.id === 'string') {
          const entry = pendingRpc.get(msg.id);
          if (!entry) return;
          clearTimeout(entry.timer);
          pendingRpc.delete(msg.id);
          if (msg.ok) {
            entry.resolve(msg.result);
          } else {
            entry.reject(new Error(typeof msg.error === 'string' ? msg.error : 'Extension RPC error'));
          }
        }
      },
      (code, reason) => {
        clearTimeout(authTimer);
        closeSocket(socket, code, reason);
      },
      (pingPayload) => {
        try {
          socket.write(encodeWsFrame(0x0a, pingPayload));
        } catch {
          // Ignore
        }
      }
    );

    const onDisconnect = () => {
      clearTimeout(authTimer);
      if (activeSession === session) {
        activeSession = null;
        rejectPending('Full Auto extension disconnected.');
        logger('Full Auto extension disconnected.');
      }
    };

    socket.on('data', feed);
    socket.on('close', onDisconnect);
    socket.on('error', onDisconnect);
  }

  return {
    async start() {
      if (server) return this.getAddress();
      server = http.createServer((_req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            service: 'full-auto-mcp-bridge',
            connected: Boolean(activeSession?.authenticated),
          })
        );
      });
      server.on('upgrade', handleUpgrade);

      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
          server.removeListener('error', reject);
          resolve();
        });
      });

      const addr = server.address();
      const boundPort = typeof addr === 'object' && addr ? addr.port : port;
      logger(`Listening on ws://${host}:${boundPort}/ws (authoring & verification only)`);
      return { host, port: boundPort };
    },

    async stop() {
      rejectPending('MCP bridge server stopped.');
      if (activeSession) {
        closeSocket(activeSession.socket, 1001, 'Server shutting down');
        activeSession = null;
      }
      if (server) {
        const s = server;
        server = null;
        await new Promise((resolve) => s.close(() => resolve()));
      }
    },

    isConnected() {
      return Boolean(activeSession?.authenticated);
    },

    getAddress() {
      if (!server) return null;
      const addr = server.address();
      if (!addr || typeof addr === 'string') return null;
      return { host: addr.address, port: addr.port };
    },

    callExtension(method, params = {}, timeoutMs = 20000) {
      if (!activeSession?.authenticated) {
        return Promise.reject(
          new Error(
            'Full Auto Chrome extension is not connected. Open Full Auto -> Pengaturan -> enable MCP Bridge with matching port & token.'
          )
        );
      }

      const id = randomUUID();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pendingRpc.delete(id);
          reject(new Error(`Timeout (${timeoutMs}ms) waiting for extension response to "${method}".`));
        }, timeoutMs);
        pendingRpc.set(id, { resolve, reject, timer });
        try {
          sendJson(activeSession.socket, {
            type: 'RPC_REQ',
            id,
            method,
            params,
          });
        } catch (err) {
          clearTimeout(timer);
          pendingRpc.delete(id);
          reject(err);
        }
      });
    },
  };
}
