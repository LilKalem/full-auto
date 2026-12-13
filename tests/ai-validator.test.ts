import { describe, expect, it } from 'vitest';
import {
  buildDatasetModelFromTemplate,
  extractJsonFromAiOutput,
  mergePreflightResults,
  validateAiScenarioInput,
} from '../src/shared/ai-validator';

describe('ai-validator 3-layer validation', () => {
  it('extracts JSON from markdown fences and prose while recording repairs', () => {
    const raw = `Berikut skenario yang diminta:\n\`\`\`json\n{"scenario":{"name":"Test","steps":[{"action":"navigate","param":"https://example.com","extra":true},{"action":"loop_start","param":"auto"},{"action":"countdown","param":500},{"action":"loop_end"}]}}\n\`\`\`\nSemoga membantu!`;
    const extracted = extractJsonFromAiOutput(raw);
    expect(extracted.ok).toBe(true);
    if (extracted.ok) {
      expect(extracted.repairs.length).toBeGreaterThan(0);
    }

    const report = validateAiScenarioInput(raw);
    expect(report.ok).toBe(true);
    expect(report.inputFormat).toBe('bundle');
    expect(report.scenario?.schemaVersion).toBe(1);
    expect(report.repairs.some((r) => r.includes('markdown'))).toBe(true);
    expect(report.repairs.some((r) => r.includes('schemaVersion'))).toBe(true);
    expect(report.repairs.some((r) => r.includes('loop_end'))).toBe(true);
    expect(report.warnings.some((w) => w.code === 'AUTO_LOOP_NO_DATASET')).toBe(true);
  });

  it('hard-blocks unbalanced loops/ifs, invalid conditions with &&/||, missing call_folder, and bad cell refs', () => {
    const raw = JSON.stringify({
      format: 'full-auto-ai-bundle',
      scenario: {
        schemaVersion: 1,
        name: 'Bad Scenario',
        folders: [],
        steps: [
          { action: 'navigate', param: 'javascript:alert(1)' },
          { action: 'if_start', param: 'exists #a && visible #b' },
          { action: 'call_folder', param: 'FolderTidakAda' },
          { action: 'writeDataset', param: 'BADCELL', extra: 'ok' },
          { action: 'selectDropdown', param: '#selectBox' },
          { action: 'http_request', param: 'GET https://api.example.com', extra: '{broken json' },
        ],
      },
    });

    const report = validateAiScenarioInput(raw);
    expect(report.ok).toBe(false);
    const codes = new Set(report.errors.map((e) => e.code));
    expect(codes.has('INVALID_URL')).toBe(true);
    expect(codes.has('UNSUPPORTED_BOOL_OP')).toBe(true);
    expect(codes.has('MISSING_CALL_FOLDER')).toBe(true);
    expect(codes.has('INVALID_CELL_ADDRESS')).toBe(true);
    expect(codes.has('MISSING_DROPDOWN_OPTION')).toBe(true);
    expect(codes.has('INVALID_HTTP_EXTRA')).toBe(true);
    expect(codes.has('CONTROL_FLOW_ERROR')).toBe(true);
  });

  it('validates datasetTemplate, builds DatasetModel, and warns on placeholder typos and input overwrites', () => {
    const raw = JSON.stringify({
      format: 'full-auto-ai-bundle',
      notes: 'Pastikan sudah login.',
      scenario: {
        schemaVersion: 1,
        name: 'Form Loop',
        steps: [
          { action: 'loop_start', param: 'auto' },
          { action: 'type', param: '#nama', extra: '{{nama}}' },
          { action: 'writeDataset', param: 'A2+', extra: 'Done' },
          { action: 'writeDataset', param: 'B2+', extra: 'OK' },
          { action: 'loop_end', param: '' },
        ],
      },
      datasetTemplate: {
        name: 'Data Pengajuan',
        hasHeader: true,
        columns: [
          { name: 'Nama', direction: 'input', example: 'Andi' },
          { name: 'Status', direction: 'output', example: '' },
        ],
      },
    });

    const report = validateAiScenarioInput(raw);
    expect(report.ok).toBe(true);
    expect(report.datasetTemplate).not.toBeNull();
    expect(report.notes).toBe('Pastikan sudah login.');

    const ds = buildDatasetModelFromTemplate(report.datasetTemplate!);
    expect(ds.name).toBe('Data Pengajuan');
    expect(ds.hasHeader).toBe(true);
    expect(ds.rows).toEqual([
      ['Nama', 'Status'],
      ['Andi', ''],
    ]);

    const typoWarning = report.warnings.find((w) => w.code === 'UNKNOWN_PLACEHOLDER');
    expect(typoWarning?.suggestion).toContain('{{Nama}}');
    expect(report.warnings.some((w) => w.code === 'WRITE_TO_INPUT_COLUMN')).toBe(true);
  });

  it('detects risky actions and hardcoded credentials for safety gate', () => {
    const raw = JSON.stringify({
      schemaVersion: 1,
      name: 'Risky',
      steps: [
        { action: 'type', param: 'input[name="password"]', extra: 'rahasia123' },
        { action: 'debug_evaluate', param: 'document.title', extra: 'ttl' },
      ],
    });

    const report = validateAiScenarioInput(raw);
    expect(report.ok).toBe(true);
    expect(report.riskySteps).toHaveLength(1);
    expect(report.riskySteps[0].action).toBe('debug_evaluate');
    expect(report.credentialFindings.length).toBeGreaterThan(0);
  });

  it('extracts preflight targets accurately and merges live DOM results', () => {
    const raw = JSON.stringify({
      schemaVersion: 1,
      name: 'Preflight Test',
      steps: [
        { action: 'click', param: '#openModal' },
        { action: 'type', param: '#modalInput', extra: 'hello' },
        { action: 'type', param: '#{{dynamicId}}', extra: 'skip' },
        { action: 'click_by_text', param: 'Simpan' },
      ],
    });

    const report = validateAiScenarioInput(raw);
    expect(report.preflightTargets).toHaveLength(3);
    expect(report.preflightTargets[0].afterNavigationOrClick).toBe(false);
    expect(report.preflightTargets[1].afterNavigationOrClick).toBe(true);
    expect(report.preflightTargets[2].kind).toBe('text');

    const merged = mergePreflightResults(
      report,
      [
        {
          stepIndex: 0,
          stepId: report.preflightTargets[0].stepId,
          action: 'click',
          rawTarget: '#openModal',
          kind: 'selector',
          matchCount: 0,
          status: 'missing_initial',
          detail: 'Tidak ditemukan di halaman aktif',
        },
        {
          stepIndex: 1,
          stepId: report.preflightTargets[1].stepId,
          action: 'type',
          rawTarget: '#modalInput',
          kind: 'selector',
          matchCount: 0,
          status: 'missing_dynamic',
          detail: 'Belum muncul',
        },
        {
          stepIndex: 3,
          stepId: report.preflightTargets[2].stepId,
          action: 'click_by_text',
          rawTarget: 'Simpan',
          kind: 'text',
          matchCount: 2,
          status: 'ambiguous',
          detail: '2 elemen cocok',
        },
      ],
      'https://example.com'
    );

    expect(merged.ok).toBe(true);
    expect(merged.warnings.some((w) => w.code === 'PREFLIGHT_MISSING_INITIAL')).toBe(true);
    expect(merged.warnings.some((w) => w.code === 'PREFLIGHT_AMBIGUOUS')).toBe(true);
    expect(merged.infos.some((i) => i.code === 'PREFLIGHT_MISSING_DYNAMIC')).toBe(true);

    const withSyntaxErr = mergePreflightResults(report, [
      {
        stepIndex: 0,
        stepId: report.preflightTargets[0].stepId,
        action: 'click',
        rawTarget: '#[bad',
        kind: 'selector',
        matchCount: -1,
        status: 'invalid_syntax',
        detail: 'Invalid selector',
      },
    ]);
    expect(withSyntaxErr.ok).toBe(false);
    expect(withSyntaxErr.errors.some((e) => e.code === 'PREFLIGHT_INVALID_SYNTAX')).toBe(true);
  });
});
