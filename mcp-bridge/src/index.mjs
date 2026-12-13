import { randomBytes } from 'node:crypto';
import { startMcpStdioServer } from './mcp-server.mjs';
import { createExtensionBridgeServer } from './ws-server.mjs';

function parsePort(raw) {
  const num = Number.parseInt(String(raw ?? '39393'), 10);
  if (!Number.isFinite(num) || num < 1024 || num > 65535) return 39393;
  return num;
}

async function main() {
  const port = parsePort(process.env.FULL_AUTO_MCP_PORT);
  let token = (process.env.FULL_AUTO_MCP_TOKEN ?? '').trim();

  if (!token) {
    token = randomBytes(16).toString('hex');
    process.stderr.write(
      `[full-auto-mcp] WARNING: FULL_AUTO_MCP_TOKEN not set. Generated ephemeral token: ${token}\n` +
        `[full-auto-mcp] Paste this token in Full Auto -> Pengaturan -> MCP Bridge Lokal (or set FULL_AUTO_MCP_TOKEN in your MCP client config).\n`
    );
  }

  const bridge = createExtensionBridgeServer({
    host: '127.0.0.1',
    port,
    token,
  });

  await bridge.start();
  const stdio = startMcpStdioServer({ bridge });

  const shutdown = async () => {
    stdio.close();
    await bridge.stop();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

main().catch((err) => {
  process.stderr.write(`[full-auto-mcp] Fatal error: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
