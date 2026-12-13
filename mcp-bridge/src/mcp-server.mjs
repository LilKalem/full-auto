import readline from 'node:readline';
import { OFFLINE_FULL_AUTO_SPEC } from './offline-spec.mjs';

export const MCP_TOOLS = [
  {
    name: 'get_spec',
    description:
      'Return the compact Full Auto 48-action authoring specification, condition grammar, placeholder rules, and full-auto-ai-bundle JSON contract.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'list_tabs',
    description:
      'List open normal Chrome tabs (id, index, active, title, privacy-sanitized URL).',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'inspect_page',
    description:
      'Capture a compact, privacy-masked DOM snapshot of the active tab (or specified tabId) including top frame, child iFrames (frame:N >> sel), open Shadow DOM, labels, select options, tables, and notices.',
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'number', description: 'Optional Chrome tab ID. Defaults to active tab.' },
        privacyMode: {
          type: 'boolean',
          description: 'Mask input values & sensitive query params (may be enforced ON by user Settings).',
        },
        stateLabel: { type: 'string', description: 'Optional label for this captured page state.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_dataset_schema',
    description:
      'Inspect the active dataset schema (column letters, exact header names, row count, privacy-masked sample row) and list available datasets.',
    inputSchema: {
      type: 'object',
      properties: {
        datasetId: { type: 'string', description: 'Optional dataset ID.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'validate_scenario',
    description:
      'Run Full Auto 3-layer accuracy validation (auto-repair, Hard Blocks, placeholders, credentials, risky actions) plus optional live DOM selector preflight against the active tab.',
    inputSchema: {
      type: 'object',
      properties: {
        rawJson: {
          type: 'string',
          description: 'JSON string of a full-auto-ai-bundle or standalone ScenarioFile.',
        },
        runPreflight: {
          type: 'boolean',
          description: 'If true (default), verify CSS/XPath/text/iFrame selectors against the live tab.',
        },
        tabId: { type: 'number', description: 'Optional tab ID for live DOM preflight.' },
        datasetId: { type: 'string', description: 'Optional dataset ID for placeholder checks.' },
      },
      required: ['rawJson'],
      additionalProperties: false,
    },
  },
  {
    name: 'push_scenario_draft',
    description:
      'Validate and save a scenario draft (plus optional datasetTemplate) directly into Full Auto local storage. Blocked if Hard Block errors exist. Never executes the scenario — the user reviews and clicks Run.',
    inputSchema: {
      type: 'object',
      properties: {
        rawJson: {
          type: 'string',
          description: 'JSON string of a full-auto-ai-bundle or standalone ScenarioFile.',
        },
        createDatasetFromTemplate: {
          type: 'boolean',
          description: 'If true (default) and bundle includes datasetTemplate, create and link a new Dataset.',
        },
        linkDatasetId: {
          type: 'string',
          description: 'Optional existing dataset ID to link when createDatasetFromTemplate is false or no datasetTemplate is provided.',
        },
      },
      required: ['rawJson'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_last_run_report',
    description:
      'Fetch a privacy-masked runtime failure debug report (failed step, last 15 logs, masked runtime variables, and optional live page snapshot) to diagnose and fix errors.',
    inputSchema: {
      type: 'object',
      properties: {
        includeLiveSnapshot: {
          type: 'boolean',
          description: 'Include a fresh snapshot of the active tab (default true).',
        },
        privacyMode: {
          type: 'boolean',
          description: 'Mask variables & input values (may be enforced ON by user Settings).',
        },
      },
      additionalProperties: false,
    },
  },
];

function formatToolText(payload) {
  return typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2);
}

export function startMcpStdioServer({
  bridge,
  input = process.stdin,
  output = process.stdout,
  logger = (msg) => process.stderr.write(`[full-auto-mcp] ${msg}\n`),
}) {
  function writeResponse(msg) {
    output.write(`${JSON.stringify(msg)}\n`);
  }

  async function handleRpcMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    const { id, method, params } = msg;

    // Notifications have no id
    if (id === undefined || id === null) {
      return;
    }

    if (method === 'initialize') {
      writeResponse({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: params?.protocolVersion ?? '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: {
            name: 'full-auto-mcp-bridge',
            version: '1.0.0',
          },
        },
      });
      return;
    }

    if (method === 'ping') {
      writeResponse({ jsonrpc: '2.0', id, result: {} });
      return;
    }

    if (method === 'tools/list') {
      writeResponse({
        jsonrpc: '2.0',
        id,
        result: { tools: MCP_TOOLS },
      });
      return;
    }

    if (method === 'tools/call') {
      const toolName = params?.name;
      const toolArgs = params?.arguments && typeof params.arguments === 'object'
        ? params.arguments
        : {};

      const knownTool = MCP_TOOLS.find((t) => t.name === toolName);
      if (!knownTool) {
        writeResponse({
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [{ type: 'text', text: `Unknown or disallowed tool: "${String(toolName)}".` }],
          },
        });
        return;
      }

      if (toolName === 'get_spec' && !bridge.isConnected()) {
        writeResponse({
          jsonrpc: '2.0',
          id,
          result: {
            content: [
              {
                type: 'text',
                text: JSON.stringify(
                  {
                    source: 'offline-fallback',
                    spec: OFFLINE_FULL_AUTO_SPEC,
                    extensionConnected: false,
                  },
                  null,
                  2
                ),
              },
            ],
          },
        });
        return;
      }

      try {
        const result = await bridge.callExtension(toolName, toolArgs);
        writeResponse({
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: formatToolText(result) }],
          },
        });
      } catch (err) {
        writeResponse({
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [
              {
                type: 'text',
                text: err instanceof Error ? err.message : String(err),
              },
            ],
          },
        });
      }
      return;
    }

    writeResponse({
      jsonrpc: '2.0',
      id,
      error: {
        code: -32601,
        message: `Method not found: ${String(method)}`,
      },
    });
  }

  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      logger(`Ignored malformed JSON-RPC line: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    void handleRpcMessage(parsed);
  });

  return {
    close() {
      rl.close();
    },
  };
}
