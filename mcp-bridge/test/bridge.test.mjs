import assert from 'node:assert/strict';
import http from 'node:http';
import { PassThrough } from 'node:stream';
import { describe, it } from 'node:test';
import { createExtensionBridgeServer } from '../src/ws-server.mjs';
import { MCP_TOOLS, startMcpStdioServer } from '../src/mcp-server.mjs';

function sendRawUpgrade(port, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port,
      path: '/ws',
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
        ...headers,
      },
    });
    req.on('upgrade', (res, socket) => {
      socket.destroy();
      resolve({ statusCode: res.statusCode });
    });
    req.on('response', (res) => {
      res.resume();
      resolve({ statusCode: res.statusCode });
    });
    req.on('error', reject);
    req.end();
  });
}

function waitForJsonRpcLine(stream) {
  return new Promise((resolve) => {
    let buf = '';
    const onData = (chunk) => {
      buf += chunk.toString('utf8');
      const idx = buf.indexOf('\n');
      if (idx !== -1) {
        const line = buf.slice(0, idx);
        stream.removeListener('data', onData);
        resolve(JSON.parse(line));
      }
    };
    stream.on('data', onData);
  });
}

describe('full-auto mcp-bridge security & RPC', () => {
  it('enforces strict chrome-extension:// Origin validation on WS upgrade', async () => {
    const bridge = createExtensionBridgeServer({
      port: 0,
      token: 'test-token-123',
      allowEmptyOriginForTest: false,
      logger: () => {},
    });
    const addr = await bridge.start();
    try {
      const evil = await sendRawUpgrade(addr.port, { Origin: 'https://evil.example.com' });
      assert.equal(evil.statusCode, 403);

      const empty = await sendRawUpgrade(addr.port, {});
      assert.equal(empty.statusCode, 403);

      const valid = await sendRawUpgrade(addr.port, { Origin: 'chrome-extension://abcdefghijklmnop' });
      assert.equal(valid.statusCode, 101);
    } finally {
      await bridge.stop();
    }
  });

  it('rejects wrong pairing token and accepts valid token + >80KB payload round-trip', async () => {
    const bridge = createExtensionBridgeServer({
      port: 0,
      token: 'super-secret-pair-token',
      allowEmptyOriginForTest: true,
      logger: () => {},
    });
    const addr = await bridge.start();

    try {
      // 1. Wrong token
      await new Promise((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${addr.port}/ws`);
        const seen = [];
        ws.addEventListener('open', () => {
          ws.send(JSON.stringify({ type: 'HELLO', token: 'wrong-token' }));
        });
        ws.addEventListener('message', (ev) => {
          seen.push(JSON.parse(ev.data));
        });
        ws.addEventListener('close', () => {
          assert.equal(seen[0]?.type, 'HELLO_ERR');
          assert.equal(bridge.isConnected(), false);
          resolve();
        });
      });

      // 2. Valid token + large (>80KB) snapshot RPC payload
      const bigText = 'X'.repeat(85000);
      const ws = new WebSocket(`ws://127.0.0.1:${addr.port}/ws`);
      await new Promise((resolve, reject) => {
        ws.addEventListener('open', () => {
          ws.send(JSON.stringify({ type: 'HELLO', token: 'super-secret-pair-token' }));
        });
        ws.addEventListener('message', (ev) => {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'HELLO_OK') resolve();
          if (msg.type === 'HELLO_ERR') reject(new Error(msg.error));
        });
        ws.addEventListener('error', reject);
      });

      assert.equal(bridge.isConnected(), true);
      ws.addEventListener('message', (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'RPC_REQ') {
          ws.send(
            JSON.stringify({
              type: 'RPC_RES',
              id: msg.id,
              ok: true,
              result: { method: msg.method, size: bigText.length, payload: bigText },
            })
          );
        }
      });

      const res = await bridge.callExtension('inspect_page', { privacyMode: true });
      assert.equal(res.method, 'inspect_page');
      assert.equal(res.size, 85000);
      assert.equal(res.payload.length, 85000);
      ws.close();
    } finally {
      await bridge.stop();
    }
  });

  it('serves MCP JSON-RPC 2.0 with exactly 7 authoring tools (no execution tools)', async () => {
    const toolNames = MCP_TOOLS.map((t) => t.name);
    assert.deepEqual(toolNames, [
      'get_spec',
      'list_tabs',
      'inspect_page',
      'get_dataset_schema',
      'validate_scenario',
      'push_scenario_draft',
      'get_last_run_report',
    ]);
    assert.equal(toolNames.includes('run_scenario'), false);
    assert.equal(toolNames.includes('click'), false);
    assert.equal(toolNames.includes('type'), false);

    const bridge = createExtensionBridgeServer({
      port: 0,
      token: 'tok',
      allowEmptyOriginForTest: true,
      logger: () => {},
    });
    const input = new PassThrough();
    const output = new PassThrough();
    const mcp = startMcpStdioServer({ bridge, input, output, logger: () => {} });

    try {
      const initPromise = waitForJsonRpcLine(output);
      input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })}\n`);
      const initRes = await initPromise;
      assert.equal(initRes.result.serverInfo.name, 'full-auto-mcp-bridge');

      const listPromise = waitForJsonRpcLine(output);
      input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' })}\n`);
      const listRes = await listPromise;
      assert.equal(listRes.result.tools.length, 7);

      // Offline fallback for get_spec
      const specPromise = waitForJsonRpcLine(output);
      input.write(
        `${JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: { name: 'get_spec', arguments: {} },
        })}\n`
      );
      const specRes = await specPromise;
      const specBody = JSON.parse(specRes.result.content[0].text);
      assert.equal(specBody.source, 'offline-fallback');
      assert.equal(specBody.extensionConnected, false);

      // Actionable error when extension is not connected for inspect_page
      const errPromise = waitForJsonRpcLine(output);
      input.write(
        `${JSON.stringify({
          jsonrpc: '2.0',
          id: 4,
          method: 'tools/call',
          params: { name: 'inspect_page', arguments: {} },
        })}\n`
      );
      const errRes = await errPromise;
      assert.equal(errRes.result.isError, true);
      assert.match(errRes.result.content[0].text, /not connected/i);
    } finally {
      mcp.close();
      await bridge.stop();
    }
  });
});
