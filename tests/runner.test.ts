import { describe, expect, it, vi } from 'vitest';
import {
  isRestrictedUrl,
  normalizeNavigateUrl,
  WorkflowRunner,
  type RunnerEnv,
} from '../src/background/runner';
import { createEmptyScenario, createFolder, createStep } from '../src/shared/schema';
import type { ActionResult, BgToContentMessage, DatasetModel, OverlayPayload, RunState } from '../src/shared/types';
import type { TabSummary } from '../src/background/tabs';
import type { CdpActions } from '../src/background/cdp';
import type { FrameSummary } from '../src/shared/iframe';

function createMockCdp(): CdpActions {
  return {
    clickCdp: vi.fn(async () => {}),
    typeCdp: vi.fn(async () => {}),
    keypressCdp: vi.fn(async () => {}),
    evaluate: vi.fn(async () => 'Judul Mock'),
    uploadFiles: vi.fn(async () => 1),
    dispatchDebugEvent: vi.fn(async () => ({})),
    waitForExpression: vi.fn(async () => {}),
    waitForNetworkIdle: vi.fn(async () => {}),
    detachAll: vi.fn(async () => {}),
  };
}

function createMockEnv(overrides: Partial<RunnerEnv> = {}) {
  const states: RunState[] = [];
  const env: RunnerEnv = {
    getActiveTab: vi.fn(async () => ({ id: 42, url: 'https://example.com' })),
    getTab: vi.fn(async (id: number) => ({ id, url: 'https://example.com' })),
    listWindowTabs: vi.fn(async (): Promise<TabSummary[]> => [
      { id: 42, index: 0, url: 'https://example.com', title: 'Main' },
    ]),
    listTabFrames: vi.fn(async (): Promise<FrameSummary[]> => [
      { frameId: 0, url: 'https://example.com', parentFrameId: -1 },
      { frameId: 11, url: 'https://example.com/embed', parentFrameId: 0 },
    ]),
    navigateTab: vi.fn(async () => {}),
    createTab: vi.fn(async (url?: string) => ({ id: 99, url })),
    activateTab: vi.fn(async () => {}),
    reloadTab: vi.fn(async () => {}),
    closeTabs: vi.fn(async () => {}),
    waitForTabComplete: vi.fn(async () => {}),
    sendMessageToTab: vi.fn(async (): Promise<ActionResult> => ({ ok: true, message: 'OK' })),
    sendMessageToFrame: vi.fn(async (): Promise<ActionResult> => ({ ok: true, message: 'Frame OK' })),
    injectContentScript: vi.fn(async () => {}),
    downloadUrl: vi.fn(async () => 123),
    downloadViaClick: vi.fn(async () => ({ ok: true, message: 'downloaded' })),
    updateOverlay: vi.fn(async (_tabId: number, _payload: OverlayPayload) => {}),
    fetchHttp: vi.fn(async () => ({ status: 200, ok: true, body: '{"ok":true}' })),
    cdp: createMockCdp(),
    getDataset: vi.fn(async () => null),
    saveDataset: vi.fn(async (ds: DatasetModel) => ds),
    saveSessionState: vi.fn(async () => {}),
    emit: vi.fn((s: RunState) => {
      states.push(s);
    }),
    sleep: vi.fn(async (ms: number, signal: AbortSignal) => {
      if (signal.aborted || ms <= 0) return;
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, ms);
        signal.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true }
        );
      });
    }),
    ...overrides,
  };
  return { env, states };
}

describe('WorkflowRunner', () => {
  it('validates restricted URLs and normalizes navigate URLs', () => {
    expect(isRestrictedUrl('chrome://extensions')).toBe(true);
    expect(isRestrictedUrl('edge://settings')).toBe(true);
    expect(isRestrictedUrl('https://chromewebstore.google.com/detail/abc')).toBe(true);
    expect(isRestrictedUrl('https://example.com')).toBe(false);

    expect(normalizeNavigateUrl('example.com')).toEqual({ ok: true, url: 'https://example.com/' });
    expect(normalizeNavigateUrl('javascript:alert(1)').ok).toBe(false);
    expect(normalizeNavigateUrl('').ok).toBe(false);
  });

  it('runs enabled steps sequentially and skips disabled steps', async () => {
    const { env } = createMockEnv();
    const scenario = createEmptyScenario('Sequential');
    scenario.settings.defaultStepDelayMs = 0;
    const s1 = createStep({ action: 'navigate', param: 'https://example.com', order: 0 });
    const s2 = createStep({ action: 'click', param: '#skip', enabled: false, order: 1 });
    const s3 = createStep({ action: 'click', param: '#ok', order: 2 });
    scenario.steps = [s1, s2, s3];

    const runner = new WorkflowRunner(env);
    const finalState = await runner.run(scenario);

    expect(finalState.status).toBe('idle');
    expect(finalState.completedStepIds).toEqual([s1.id, s3.id]);
    expect(finalState.failedStepId).toBeNull();
    expect(env.navigateTab).toHaveBeenCalledTimes(1);
    expect(env.sendMessageToTab).toHaveBeenCalledTimes(1);
  });

  it('stops immediately on error when stopOnError is true', async () => {
    const { env } = createMockEnv({
      sendMessageToTab: vi
        .fn()
        .mockResolvedValueOnce({ ok: false, error: 'Elemen gagal' })
        .mockResolvedValueOnce({ ok: true }),
    });

    const scenario = createEmptyScenario('StopOnError');
    scenario.settings.defaultStepDelayMs = 0;
    scenario.settings.stopOnError = true;
    const s1 = createStep({ action: 'click', param: '#fail', order: 0 });
    const s2 = createStep({ action: 'click', param: '#never', order: 1 });
    scenario.steps = [s1, s2];

    const runner = new WorkflowRunner(env);
    const finalState = await runner.run(scenario);

    expect(finalState.failedStepId).toBe(s1.id);
    expect(finalState.completedStepIds).toEqual([]);
    expect(env.sendMessageToTab).toHaveBeenCalledTimes(1);
  });

  it('retries failed step and continues when continueOnError is true', async () => {
    const sendMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: 'sementara gagal' })
      .mockResolvedValueOnce({ ok: true, message: 'berhasil retry' })
      .mockResolvedValueOnce({ ok: false, error: 'gagal diabaikan' })
      .mockResolvedValueOnce({ ok: true, message: 'step akhir' });

    const { env } = createMockEnv({ sendMessageToTab: sendMock });
    const scenario = createEmptyScenario('Retry');
    scenario.settings.defaultStepDelayMs = 0;
    const s1 = createStep({
      action: 'click',
      param: '#flaky',
      order: 0,
      options: { retryCount: 1, retryDelayMs: 0 },
    });
    const s2 = createStep({
      action: 'click',
      param: '#optional',
      order: 1,
      options: { continueOnError: true },
    });
    const s3 = createStep({ action: 'click', param: '#last', order: 2 });
    scenario.steps = [s1, s2, s3];

    const runner = new WorkflowRunner(env);
    const finalState = await runner.run(scenario);

    expect(finalState.completedStepIds).toEqual([s1.id, s3.id]);
    expect(sendMock).toHaveBeenCalledTimes(4);
  });

  it('auto re-injects content script when receiving end does not exist', async () => {
    const sendMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('Could not establish connection. Receiving end does not exist.'))
      .mockImplementationOnce(async (_tabId: number, _msg: BgToContentMessage) => ({
        ok: true,
        message: 'after inject',
      }));

    const { env } = createMockEnv({ sendMessageToTab: sendMock });
    const scenario = createEmptyScenario('AutoInject');
    scenario.settings.defaultStepDelayMs = 0;
    const s1 = createStep({ action: 'click', param: '#btn', order: 0 });
    scenario.steps = [s1];

    const runner = new WorkflowRunner(env);
    const finalState = await runner.run(scenario);

    expect(env.injectContentScript).toHaveBeenCalledTimes(1);
    expect(env.injectContentScript).toHaveBeenCalledWith(42);
    expect(finalState.completedStepIds).toEqual([s1.id]);
  });

  it('refuses DOM actions on restricted chrome:// URLs', async () => {
    const { env } = createMockEnv({
      getTab: vi.fn(async (id: number) => ({ id, url: 'chrome://extensions' })),
    });
    const scenario = createEmptyScenario('Restricted');
    scenario.steps = [createStep({ action: 'click', param: '#x', order: 0 })];

    const runner = new WorkflowRunner(env);
    const finalState = await runner.run(scenario);

    expect(finalState.failedStepId).toBe(scenario.steps[0].id);
    expect(env.sendMessageToTab).not.toHaveBeenCalled();
  });

  it('cancels a long countdown immediately when stop() is called', async () => {
    const { env } = createMockEnv();
    const scenario = createEmptyScenario('Abort');
    scenario.steps = [createStep({ action: 'countdown', param: '5000', order: 0 })];

    const runner = new WorkflowRunner(env);
    const start = Date.now();
    const promise = runner.run(scenario);

    setTimeout(() => runner.stop(), 30);
    const finalState = await promise;
    const elapsed = Date.now() - start;

    expect(elapsed).toBeLessThan(300);
    expect(finalState.status).toBe('idle');
    expect(finalState.completedStepIds).toEqual([]);
  });

  it('runs loop_start auto with Header ON, resolves {{line}}/{{A2+}}/{{Nama}}, and saves writeDataset', async () => {
    const dataset: DatasetModel = {
      id: 'ds-1',
      name: 'Users',
      hasHeader: true,
      rows: [
        ['Angka', 'Nama', 'Hasil'],
        ['1', 'Andi', ''],
        ['2', 'Budi', ''],
        ['3', 'Citra', ''],
      ],
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const savedSnapshots: DatasetModel[] = [];
    const seenClicks: string[] = [];

    const { env } = createMockEnv({
      getDataset: vi.fn(async () => dataset),
      saveDataset: vi.fn(async (ds: DatasetModel) => {
        savedSnapshots.push({ ...ds, rows: ds.rows.map((r) => [...r]) });
        return ds;
      }),
      sendMessageToTab: vi.fn(async (_tabId: number, msg: BgToContentMessage) => {
        if (msg.type === 'EXECUTE_DOM_ACTION' && msg.step.action === 'click') {
          seenClicks.push(msg.step.param);
          return { ok: true, message: 'clicked' };
        }
        if (msg.type === 'EXECUTE_DOM_ACTION' && msg.step.action === 'getVariable') {
          return { ok: true, value: `OK-${seenClicks.length}` };
        }
        return { ok: true };
      }),
    });

    const scenario = createEmptyScenario('AutoLoop');
    scenario.datasetId = dataset.id;
    scenario.settings.defaultStepDelayMs = 0;
    scenario.steps = [
      createStep({ action: 'loop_start', param: 'auto', order: 0 }),
      createStep({ action: 'click', param: '#btn-{{A2+}}-{{Nama}}', order: 1 }),
      createStep({ action: 'getVariable', param: '#res|text', extra: 'hasil', order: 2 }),
      createStep({ action: 'writeDataset', param: 'C2+', extra: '{{hasil}}', order: 3 }),
      createStep({ action: 'loop_end', param: '', order: 4 }),
    ];

    const runner = new WorkflowRunner(env);
    const finalState = await runner.run(scenario);

    expect(seenClicks).toEqual(['#btn-1-Andi', '#btn-2-Budi', '#btn-3-Citra']);
    expect(finalState.datasetRevision).toBe(3);
    expect(finalState.variables.hasil).toBe('OK-3');
    const latest = savedSnapshots[savedSnapshots.length - 1];
    expect(latest.rows[1][2]).toBe('OK-1');
    expect(latest.rows[2][2]).toBe('OK-2');
    expect(latest.rows[3][2]).toBe('OK-3');
  });

  it('supports loop_while_start, break, and continue with safety cap', async () => {
    let counter = 0;
    const { env } = createMockEnv({
      sendMessageToTab: vi.fn(async (_tabId: number, msg: BgToContentMessage) => {
        if (msg.type === 'EVALUATE_CONDITION') {
          return { ok: true, matched: counter < 3 };
        }
        if (msg.type === 'EXECUTE_DOM_ACTION' && msg.step.action === 'click') {
          counter++;
          return { ok: true };
        }
        return { ok: true };
      }),
    });

    const scenario = createEmptyScenario('WhileLoop');
    scenario.settings.defaultStepDelayMs = 0;
    scenario.steps = [
      createStep({ action: 'loop_while_start', param: 'text #c < 3', extra: '10', order: 0 }),
      createStep({ action: 'click', param: '#inc', order: 1 }),
      createStep({ action: 'loop_end', param: '', order: 2 }),
      createStep({ action: 'setVariable', param: 'afterWhile', extra: 'done', order: 3 }),
    ];

    const runner = new WorkflowRunner(env);
    const finalState = await runner.run(scenario);
    expect(counter).toBe(3);
    expect(finalState.variables.afterWhile).toBe('done');

    // Break and continue test
    const hits: string[] = [];
    const { env: env2 } = createMockEnv({
      sendMessageToTab: vi.fn(async (_tabId: number, msg: BgToContentMessage) => {
        if (msg.type === 'EXECUTE_DOM_ACTION' && msg.step.action === 'click') {
          hits.push(msg.step.param);
        }
        return { ok: true };
      }),
    });
    const s2 = createEmptyScenario('BreakContinue');
    s2.settings.defaultStepDelayMs = 0;
    s2.steps = [
      createStep({ action: 'loop_start', param: '5', order: 0 }),
      createStep({ action: 'setVariable', param: 'rowNum', extra: '{{row}}', order: 1 }),
      createStep({ action: 'continue', param: 'var rowNum == 2', order: 2 }),
      createStep({ action: 'break', param: 'var rowNum == 4', order: 3 }),
      createStep({ action: 'click', param: '#hit-{{row}}', order: 4 }),
      createStep({ action: 'loop_end', param: '', order: 5 }),
    ];
    const final2 = await new WorkflowRunner(env2).run(s2);
    expect(final2.failedStepId).toBeNull();
    // Skips 2 via continue, stops at 4 via break -> clicks 1 and 3 only
    expect(hits).toEqual(['#hit-1', '#hit-3']);
  });

  it('succeeds when re-running the same scenario twice on a dataset mutated by writeDataset', async () => {
    let storedDataset: DatasetModel = {
      id: 'ds-repeat',
      name: 'Demo Fase 2 Dataset',
      hasHeader: true,
      rows: [
        ['Angka', 'HasilKlik', 'DataCustom'],
        ['1', '', ''],
        ['2', '', ''],
      ],
      updatedAt: '2026-01-01T00:00:00.000Z',
    };

    const clickedSelectors: string[] = [];
    const { env } = createMockEnv({
      getDataset: vi.fn(async () => ({
        ...storedDataset,
        rows: storedDataset.rows.map((r) => [...r]),
      })),
      saveDataset: vi.fn(async (ds: DatasetModel) => {
        storedDataset = { ...ds, rows: ds.rows.map((r) => [...r]) };
        return storedDataset;
      }),
      sendMessageToTab: vi.fn(async (_tabId: number, msg: BgToContentMessage) => {
        if (msg.type === 'EXECUTE_DOM_ACTION' && msg.step.action === 'click') {
          clickedSelectors.push(msg.step.param);
          return { ok: true };
        }
        return { ok: true };
      }),
    });

    const scenario = createEmptyScenario('RepeatRun');
    scenario.datasetId = storedDataset.id;
    scenario.settings.defaultStepDelayMs = 0;
    scenario.steps = [
      createStep({ action: 'loop_start', param: 'auto', order: 0 }),
      createStep({ action: 'click', param: '#btnLoop-{{line}}', order: 1 }),
      createStep({ action: 'writeDataset', param: 'B2+', extra: 'Hasil {{line}}', order: 2 }),
      createStep({ action: 'loop_end', param: '', order: 3 }),
      createStep({ action: 'writeDataset', param: 'C2', extra: 'ghost-data', order: 4 }),
    ];

    const runner = new WorkflowRunner(env);
    const run1 = await runner.run(scenario);
    const run2 = await runner.run(scenario);

    expect(run1.failedStepId).toBeNull();
    expect(run2.failedStepId).toBeNull();
    expect(clickedSelectors).toEqual(['#btnLoop-1', '#btnLoop-2', '#btnLoop-1', '#btnLoop-2']);
  });

  it('executes if_start/else/if_end and skips steps with false options.condition', async () => {
    const { env } = createMockEnv();
    const scenario = createEmptyScenario('Branching');
    scenario.settings.defaultStepDelayMs = 0;
    scenario.steps = [
      createStep({ action: 'setVariable', param: 'mode', extra: 'B', order: 0 }),
      createStep({ action: 'if_start', param: 'var mode == A', order: 1 }),
      createStep({ action: 'setVariable', param: 'branch', extra: 'IS_A', order: 2 }),
      createStep({ action: 'else', param: '', order: 3 }),
      createStep({ action: 'setVariable', param: 'branch', extra: 'IS_B', order: 4 }),
      createStep({ action: 'if_end', param: '', order: 5 }),
      createStep({
        action: 'setVariable',
        param: 'skipped',
        extra: 'SHOULD_NOT_SET',
        options: { condition: 'var mode == A' },
        order: 6,
      }),
      createStep({
        action: 'setVariable',
        param: 'ran',
        extra: 'YES',
        options: { condition: 'var mode == B' },
        order: 7,
      }),
    ];

    const finalState = await new WorkflowRunner(env).run(scenario);
    expect(finalState.failedStepId).toBeNull();
    expect(finalState.variables.branch).toBe('IS_B');
    expect(finalState.variables.skipped).toBeUndefined();
    expect(finalState.variables.ran).toBe('YES');
  });

  it('skips subroutine folders linearly and calls them via call_folder inheriting loopIndex', async () => {
    const dataset: DatasetModel = {
      id: 'ds-sub',
      name: 'Items',
      hasHeader: true,
      rows: [['Item'], ['Satu'], ['Dua']],
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const seen: string[] = [];
    const { env } = createMockEnv({
      getDataset: vi.fn(async () => dataset),
      sendMessageToTab: vi.fn(async (_tabId: number, msg: BgToContentMessage) => {
        if (msg.type === 'EXECUTE_DOM_ACTION' && msg.step.action === 'click') {
          seen.push(msg.step.param);
        }
        return { ok: true };
      }),
    });

    const sub = createFolder('Sub_Item', 0, true);
    const scenario = createEmptyScenario('Subroutine');
    scenario.datasetId = dataset.id;
    scenario.settings.defaultStepDelayMs = 0;
    scenario.folders = [sub];
    scenario.steps = [
      createStep({ action: 'loop_start', param: 'auto', order: 0 }),
      createStep({ action: 'call_folder', param: 'Sub_Item', extra: '1', order: 1 }),
      createStep({ action: 'loop_end', param: '', order: 2 }),
      // Subroutine body — must NOT run linearly after loop_end
      createStep({ folderId: sub.id, action: 'click', param: '#item-{{line}}', order: 3 }),
    ];

    const finalState = await new WorkflowRunner(env).run(scenario);
    expect(finalState.failedStepId).toBeNull();
    expect(seen).toEqual(['#item-Satu', '#item-Dua']);
  });

  it('manages tabs, sanitized download_file, and auto-hides overlay even on error', async () => {
    const overlayUpdates: OverlayPayload[] = [];
    const { env } = createMockEnv({
      downloadUrl: vi.fn(async () => 77),
      updateOverlay: vi.fn(async (_tabId: number, payload: OverlayPayload) => {
        overlayUpdates.push(payload);
      }),
      sendMessageToTab: vi.fn(async (_tabId: number, msg: BgToContentMessage) => {
        if (msg.type === 'EXECUTE_DOM_ACTION' && msg.step.param === '#boom') {
          return { ok: false, error: 'forced failure' };
        }
        return { ok: true };
      }),
    });

    const scenario = createEmptyScenario('TabsDownloadOverlay');
    scenario.settings.defaultStepDelayMs = 0;
    scenario.settings.showOverlayOnRun = true;
    scenario.settings.stopOnError = true;
    scenario.steps = [
      createStep({ action: 'open_tab', param: 'https://example.com/b', extra: 'true', order: 0 }),
      createStep({ action: 'download_file', param: 'https://example.com/file.pdf', extra: '../out\\file:1.pdf', order: 1 }),
      createStep({ action: 'close_tab', param: '', order: 2 }),
      createStep({ action: 'click', param: '#boom', order: 3 }),
    ];

    const finalState = await new WorkflowRunner(env).run(scenario);
    expect(env.createTab).toHaveBeenCalledWith('https://example.com/b', true);
    expect(env.downloadUrl).toHaveBeenCalledWith('https://example.com/file.pdf', 'out/file1.pdf');
    expect(env.closeTabs).toHaveBeenCalledWith([99]);
    expect(finalState.failedStepId).toBe(scenario.steps[3].id);
    // Overlay turned ON at start and guaranteed OFF in finally block
    expect(overlayUpdates[0]?.visible).toBe(true);
    expect(overlayUpdates[overlayUpdates.length - 1]?.visible).toBe(false);
  });

  it('moves overlay to newly opened/switched tab and cleans up all touched tabs on finish', async () => {
    const calls: Array<{ tabId: number; visible: boolean }> = [];
    const { env } = createMockEnv({
      createTab: vi.fn(async (url?: string) => ({ id: 99, url })),
      updateOverlay: vi.fn(async (tabId: number, payload: OverlayPayload) => {
        calls.push({ tabId, visible: payload.visible });
      }),
    });

    const scenario = createEmptyScenario('OverlayMove');
    scenario.settings.defaultStepDelayMs = 0;
    scenario.settings.showOverlayOnRun = true;
    scenario.steps = [
      createStep({ action: 'open_tab', param: 'https://example.com/new', extra: 'true', order: 0 }),
      createStep({ action: 'countdown', param: '1', order: 1 }),
    ];

    await new WorkflowRunner(env).run(scenario);

    // Initial show on 42
    expect(calls[0]).toEqual({ tabId: 42, visible: true });
    // After open_tab -> hide on old tab 42, show on new tab 99
    expect(calls.some((c) => c.tabId === 42 && !c.visible)).toBe(true);
    expect(calls.some((c) => c.tabId === 99 && c.visible)).toBe(true);
    // Final cleanup hides overlay on active tab 99
    expect(calls[calls.length - 1]).toEqual({ tabId: 99, visible: false });
  });

  it('runs CDP, iFrame, HTTP, collectData (dataset & var), and detaches CDP in finally', async () => {
    let savedDs: DatasetModel = {
      id: 'ds-collect',
      name: 'Collect',
      hasHeader: true,
      rows: [['Label']],
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const { env } = createMockEnv({
      getDataset: vi.fn(async () => ({ ...savedDs, rows: savedDs.rows.map((r) => [...r]) })),
      saveDataset: vi.fn(async (ds: DatasetModel) => {
        savedDs = { ...ds, rows: ds.rows.map((r) => [...r]) };
        return savedDs;
      }),
      sendMessageToTab: vi.fn(async (_tabId: number, msg: BgToContentMessage) => {
        if (msg.type === 'COLLECT_DATA') {
          return { ok: true, values: ['Btn 1', 'Btn 2'] };
        }
        return { ok: true };
      }),
    });

    const scenario = createEmptyScenario('Phase4');
    scenario.datasetId = savedDs.id;
    scenario.settings.defaultStepDelayMs = 0;
    scenario.steps = [
      createStep({ action: 'debug_evaluate', param: 'document.title', extra: 'judul', order: 0 }),
      createStep({ action: 'collectData', param: '.btn|text', extra: 'A2+', order: 1 }),
      createStep({ action: 'collectData', param: '.btn|text', extra: 'itemsVar', order: 2 }),
      createStep({ action: 'click_iframe', param: '*embed* >> #go', order: 3 }),
      createStep({ action: 'http_request', param: 'GET https://api.example.com/ok', extra: 'apiResp', order: 4 }),
    ];

    const finalState = await new WorkflowRunner(env).run(scenario);
    expect(finalState.failedStepId).toBeNull();
    expect(finalState.variables.judul).toBe('Judul Mock');
    expect(finalState.variables.itemsVar).toBe('["Btn 1","Btn 2"]');
    expect(finalState.variables.itemsVar_count).toBe('2');
    expect(finalState.variables.apiResp).toBe('{"ok":true}');
    expect(finalState.variables.apiResp_status).toBe('200');
    expect(savedDs.rows).toEqual([['Label'], ['Btn 1'], ['Btn 2']]);
    expect(env.sendMessageToFrame).toHaveBeenCalledWith(42, 11, expect.anything());
    expect(env.cdp.detachAll).toHaveBeenCalledTimes(1);
  });

  it('pauses execution, hides/restores overlay, resumes cleanly, and supports stop while paused', async () => {
    const overlayUpdates: OverlayPayload[] = [];
    let releaseFirst!: () => void;
    const firstStepStarted = new Promise<void>((r) => {
      releaseFirst = r;
    });
    let callCount = 0;

    const { env } = createMockEnv({
      updateOverlay: vi.fn(async (_tabId: number, payload: OverlayPayload) => {
        overlayUpdates.push(payload);
      }),
      sendMessageToTab: vi.fn(async () => {
        callCount++;
        if (callCount === 1) {
          releaseFirst();
          await new Promise((r) => setTimeout(r, 15));
        }
        return { ok: true };
      }),
    });

    const scenario = createEmptyScenario('PauseTest');
    scenario.settings.defaultStepDelayMs = 0;
    scenario.settings.showOverlayOnRun = true;
    const s1 = createStep({ action: 'click', param: '#one', order: 0 });
    const s2 = createStep({ action: 'click', param: '#two', order: 1 });
    scenario.steps = [s1, s2];

    const runner = new WorkflowRunner(env);
    const runPromise = runner.run(scenario);
    await firstStepStarted;
    runner.pause();
    expect(runner.getState().status).toBe('paused');

    // Wait briefly to confirm step 2 does NOT execute while paused
    await new Promise((r) => setTimeout(r, 40));
    expect(callCount).toBe(1);
    expect(overlayUpdates.some((p) => p.visible === false)).toBe(true);

    runner.resume();
    const finalState = await runPromise;
    expect(finalState.status).toBe('idle');
    expect(finalState.completedStepIds).toEqual([s1.id, s2.id]);
    expect(callCount).toBe(2);

    // Stop while paused wakes up immediately and skips remaining step
    callCount = 0;
    let releaseSecond!: () => void;
    const secondStarted = new Promise<void>((r) => {
      releaseSecond = r;
    });
    env.sendMessageToTab = vi.fn(async () => {
      callCount++;
      if (callCount === 1) {
        releaseSecond();
        await new Promise((r) => setTimeout(r, 15));
      }
      return { ok: true };
    });

    const stopPromise = runner.run(scenario);
    await secondStarted;
    runner.pause();
    await new Promise((r) => setTimeout(r, 30));
    runner.stop();
    const stoppedState = await stopPromise;
    expect(stoppedState.status).toBe('idle');
    expect(stoppedState.completedStepIds).toEqual([s1.id]);
  });

  it('runs from a selected middle step and skips disabled/subroutine targets safely', async () => {
    const { env } = createMockEnv();
    const sub = createFolder('Sub', 0, true);
    const scenario = createEmptyScenario('StartFrom');
    scenario.settings.defaultStepDelayMs = 0;
    scenario.folders = [sub];
    const s1 = createStep({ action: 'click', param: '#s1', order: 0 });
    const s2 = createStep({ action: 'click', param: '#s2', order: 1 });
    const s3 = createStep({ action: 'click', param: '#s3', order: 2 });
    const sSub = createStep({ folderId: sub.id, action: 'click', param: '#sub', order: 3 });
    scenario.steps = [s1, s2, s3, sSub];

    const runner = new WorkflowRunner(env);
    const state = await runner.run(scenario, undefined, s2.id);
    expect(state.completedStepIds).toEqual([s2.id, s3.id]);
    expect(env.sendMessageToTab).toHaveBeenCalledTimes(2);

    // Subroutine step cannot be started directly
    const badState = await runner.run(scenario, undefined, sSub.id);
    expect(badState.logs.some((l) => l.level === 'warn')).toBe(true);
  });
});
