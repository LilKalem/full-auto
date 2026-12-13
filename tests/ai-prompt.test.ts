import { describe, expect, it } from 'vitest';
import { ALL_ACTION_IDS } from '../src/shared/actions';
import {
  buildAiPromptPacket,
  buildCompactActionSpec,
  buildRuntimeDebugPrompt,
  buildValidationFeedbackPrompt,
} from '../src/shared/ai-prompt';
import { validateAiScenarioInput } from '../src/shared/ai-validator';
import { createInitialRunState } from '../src/background/runner';
import { createEmptyScenario, createStep } from '../src/shared/schema';
import type { DatasetModel, PageStateSnapshot } from '../src/shared/types';

describe('ai-prompt builders', () => {
  it('includes all 48 action IDs and stays free of forbidden CSP strings', () => {
    const spec = buildCompactActionSpec();
    for (const actionId of ALL_ACTION_IDS) {
      expect(spec).toContain(actionId);
    }
    expect(/\beval\s*\(|\bnew\s+Function\s*\(/.test(spec)).toBe(false);
  });

  it('builds a multi-state prompt packet with iFrame prefix, dataset headers, and masked sample data', () => {
    const state: PageStateSnapshot = {
      id: 'st-1',
      label: 'Halaman Form',
      capturedAt: '2026-12-13T00:00:00.000Z',
      url: 'https://example.com/form',
      title: 'Form Pengajuan',
      privacyMode: true,
      topFrame: {
        frameId: 0,
        frameIndex: 0,
        url: 'https://example.com/form',
        interactive: [
          {
            selector: '#nama',
            tag: 'input',
            inputType: 'text',
            label: 'Nama Lengkap',
            suggestedAction: 'type',
          },
        ],
        tables: [],
        notices: [],
      },
      childFrames: [
        {
          frameId: 2,
          frameIndex: 1,
          url: 'https://pay.example.com/widget',
          interactive: [
            {
              selector: '#btnPay',
              tag: 'button',
              label: 'Bayar',
              suggestedAction: 'click',
            },
          ],
          tables: [],
          notices: [],
        },
      ],
    };

    const dataset: DatasetModel = {
      id: 'ds-1',
      name: 'Data Nasabah',
      hasHeader: true,
      rows: [
        ['Nama', 'Email'],
        ['Budi Santoso', 'budi@rahasia.id'],
      ],
      updatedAt: '2026-12-13T00:00:00.000Z',
    };

    const packet = buildAiPromptPacket({
      goal: 'Isi form dari Excel',
      states: [state],
      activeDataset: dataset,
      includeActiveDataset: true,
      activeScenario: null,
      includeActiveSteps: false,
      privacyMode: true,
    });

    expect(packet.stats).toEqual({ stateCount: 1, elementCount: 2, frameCount: 2 });
    expect(packet.approxTokens).toBeGreaterThan(100);
    expect(packet.text).toContain('Isi form dari Excel');
    expect(packet.text).toContain('A="Nama", B="Email"');
    expect(packet.text).toContain('[MASKED:email]');
    expect(packet.text).not.toContain('budi@rahasia.id');
    expect(packet.text).toContain('frame:1 >> <selector>');
  });

  it('builds validation feedback and runtime debug prompts without leaking secrets', () => {
    const report = validateAiScenarioInput(
      JSON.stringify({
        schemaVersion: 1,
        name: 'Broken',
        steps: [{ action: 'if_start', param: 'exists #a && exists #b' }],
      })
    );
    const feedback = buildValidationFeedbackPrompt(report);
    expect(feedback).toContain('UNSUPPORTED_BOOL_OP');
    expect(feedback).toContain('Hard Block Errors');

    const scenario = createEmptyScenario('Login Flow');
    const s1 = createStep({
      action: 'type',
      param: '#pw',
      extra: 'TopSecretPassword!',
      label: 'Isi password',
    });
    scenario.steps = [s1];

    const runState = {
      ...createInitialRunState(),
      status: 'idle' as const,
      failedStepId: s1.id,
      variables: {
        apiToken: 'sk-supersecret1234567890',
        status: 'ERROR',
      },
      logs: [
        {
          id: 'l1',
          timestamp: '10:00:00',
          level: 'error' as const,
          message: 'Element #pw not found',
          stepId: s1.id,
        },
      ],
    };

    const debugPrompt = buildRuntimeDebugPrompt({
      scenario,
      runState,
      activeDataset: null,
      currentSnapshot: null,
      privacyMode: true,
    });

    expect(debugPrompt).toContain('Element #pw not found');
    expect(debugPrompt).toContain('[MASKED:secret]');
    expect(debugPrompt).not.toContain('sk-supersecret1234567890');
    expect(debugPrompt).not.toContain('TopSecretPassword!');
  });
});
