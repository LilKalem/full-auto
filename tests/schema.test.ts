import { describe, expect, it } from 'vitest';
import {
  createPhase2DemoBundle,
  createPhase3DemoBundle,
  createPhase4DemoBundle,
  createSandboxDemoScenario,
} from '../src/shared/demo-scenario';
import {
  createEmptyScenario,
  exportScenarioJson,
  validateScenarioFile,
} from '../src/shared/schema';

describe('ScenarioFile schema & validation', () => {
  it('roundtrips Export/Import JSON cleanly', () => {
    const demo = createSandboxDemoScenario();
    const json = exportScenarioJson(demo);
    const parsed: unknown = JSON.parse(json);
    const result = validateScenarioFile(parsed);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.scenario.schemaVersion).toBe(1);
      expect(result.scenario.steps).toHaveLength(demo.steps.length);
      expect(result.scenario.settings.stopOnError).toBe(true);
    }
  });

  it('includes all 10 Phase 1 actions in sandbox demo scenario', () => {
    const phase1Actions = [
      'navigate',
      'click',
      'click_by_text',
      'type',
      'selectDropdown',
      'scroll',
      'waitForElement',
      'countdown',
      'hover',
      'keypress',
    ];
    const demo = createSandboxDemoScenario();
    const usedActions = new Set(demo.steps.map((s) => s.action));
    for (const actionId of phase1Actions) {
      expect(usedActions.has(actionId as typeof demo.steps[number]['action'])).toBe(true);
    }
  });

  it('creates a valid Phase 2 demo bundle linked to its dataset', () => {
    const { scenario, dataset } = createPhase2DemoBundle();
    expect(scenario.datasetId).toBe(dataset.id);
    expect(dataset.hasHeader).toBe(true);
    expect(dataset.rows).toHaveLength(5); // 1 header + 4 data rows

    const check = validateScenarioFile(JSON.parse(exportScenarioJson(scenario)));
    expect(check.ok).toBe(true);
    const used = new Set(scenario.steps.map((s) => s.action));
    expect(used.has('loop_start')).toBe(true);
    expect(used.has('loop_while_start')).toBe(true);
    expect(used.has('loop_end')).toBe(true);
    expect(used.has('getVariable')).toBe(true);
    expect(used.has('setVariable')).toBe(true);
    expect(used.has('writeDataset')).toBe(true);
  });

  it('creates a valid Phase 3 demo bundle with 2 subroutine folders, if/else, tab, and download', () => {
    const demo = createPhase3DemoBundle();
    expect(demo.folders).toHaveLength(2);
    expect(demo.folders.every((f) => f.isSubroutine)).toBe(true);
    const check = validateScenarioFile(JSON.parse(exportScenarioJson(demo)));
    expect(check.ok).toBe(true);

    const used = new Set(demo.steps.map((s) => s.action));
    expect(used.has('call_folder')).toBe(true);
    expect(used.has('if_start')).toBe(true);
    expect(used.has('else')).toBe(true);
    expect(used.has('if_end')).toBe(true);
    expect(used.has('open_tab')).toBe(true);
    expect(used.has('close_tab')).toBe(true);
    expect(used.has('download_file')).toBe(true);
  });

  it('creates a valid Phase 4 demo bundle with CDP, collectData, waitForNetworkIdle, and http_request', () => {
    const { scenario, dataset } = createPhase4DemoBundle();
    expect(scenario.datasetId).toBe(dataset.id);
    expect(dataset.hasHeader).toBe(true);
    const check = validateScenarioFile(JSON.parse(exportScenarioJson(scenario)));
    expect(check.ok).toBe(true);

    const used = new Set(scenario.steps.map((s) => s.action));
    expect(used.has('waitForPageLoad')).toBe(true);
    expect(used.has('waitForNetworkIdle')).toBe(true);
    expect(used.has('debug_evaluate')).toBe(true);
    expect(used.has('collectData')).toBe(true);
    expect(used.has('click_cdp')).toBe(true);
    expect(used.has('type_cdp')).toBe(true);
    expect(used.has('keypress_cdp')).toBe(true);
    expect(used.has('http_request')).toBe(true);
  });

  it('rejects invalid schemaVersion, unknown action, or malformed payload', () => {
    expect(validateScenarioFile(null).ok).toBe(false);
    expect(validateScenarioFile({ schemaVersion: 2, name: 'x', steps: [] }).ok).toBe(false);

    const badAction = createEmptyScenario('Bad');
    (badAction.steps as unknown[]).push({
      id: '1',
      folderId: null,
      order: 0,
      enabled: true,
      action: 'magic_unknown',
      param: '#x',
    });
    const res = validateScenarioFile(badAction);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain('magic_unknown');
    }
  });
});
