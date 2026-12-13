import { ALL_ACTION_IDS } from '../shared/actions';
import { maskSensitiveText, sanitizeUrlForPrompt } from '../shared/ai-privacy';
import { buildCompactActionSpec, buildRuntimeDebugPrompt } from '../shared/ai-prompt';
import {
  buildDatasetModelFromTemplate,
  mergePreflightResults,
  validateAiScenarioInput,
} from '../shared/ai-validator';
import { filterChildFrames, parseIframeTarget, type FrameSummary } from '../shared/iframe';
import { createId } from '../shared/schema';
import {
  getDataset,
  getMcpConfig,
  getScenario,
  getUiPrefs,
  listDatasetIndex,
  saveDataset,
  saveMcpConfig,
  saveScenario,
  saveUiPrefs,
} from '../shared/storage';
import { indexToColLetters } from '../shared/template';
import type {
  ActionResult,
  AiSelectorCheckHit,
  AiSelectorCheckQuery,
  BgToContentMessage,
  BgToSidePanelMessage,
  ContentToBgMessage,
  McpBridgeConfig,
  OverlayPayload,
  PageFrameSnapshot,
  PageStateSnapshot,
  PickerMode,
  PreflightSelectorResult,
  PreflightSelectorTarget,
  RecordedStepDraft,
  RecorderState,
  RunState,
  SidePanelToBgMessage,
  StepItem,
  SuggestedElement,
} from '../shared/types';
import { CdpController, type CdpEventListener, type CdpTransport } from './cdp';
import { McpBridgeClient } from './mcp-client';
import { isRestrictedUrl, WorkflowRunner, type RunnerEnv } from './runner';

const SESSION_STATE_KEY = 'active_run_state';
const ports = new Set<chrome.runtime.Port>();

function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted || ms <= 0) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

interface NavWatcher {
  done: boolean;
  waitForComplete: (timeoutMs: number, signal: AbortSignal) => Promise<void>;
  cleanup: () => void;
}

const navWatchers = new Map<number, NavWatcher>();

function armNavigationWatcher(tabId: number): void {
  const prev = navWatchers.get(tabId);
  if (prev) prev.cleanup();

  let done = false;
  let seenLoading = false;
  let resolveWait: (() => void) | null = null;

  const waitPromise = new Promise<void>((resolve) => {
    resolveWait = resolve;
  });

  const onUpdated = (updatedId: number, changeInfo: chrome.tabs.TabChangeInfo) => {
    if (updatedId !== tabId || done) return;
    if (changeInfo.status === 'loading') {
      seenLoading = true;
      return;
    }
    if (changeInfo.status === 'complete' && (seenLoading || changeInfo.url === undefined)) {
      done = true;
      resolveWait?.();
      cleanup();
    }
  };

  const cleanup = () => {
    chrome.tabs.onUpdated.removeListener(onUpdated);
    if (navWatchers.get(tabId)?.cleanup === cleanup) {
      navWatchers.delete(tabId);
    }
  };

  chrome.tabs.onUpdated.addListener(onUpdated);

  navWatchers.set(tabId, {
    get done() {
      return done;
    },
    waitForComplete(timeoutMs: number, signal: AbortSignal) {
      if (done || signal.aborted) {
        cleanup();
        return Promise.resolve();
      }
      return new Promise<void>((resolve, reject) => {
        let settled = false;
        const finish = (err?: Error) => {
          if (settled) return;
          settled = true;
          signal.removeEventListener('abort', onAbort);
          clearTimeout(timer);
          cleanup();
          if (err) reject(err);
          else resolve();
        };

        const onAbort = () => finish();
        signal.addEventListener('abort', onAbort, { once: true });

        const timer = setTimeout(() => {
          finish(new Error(`Timeout (${timeoutMs}ms): halaman belum selesai dimuat.`));
        }, Math.max(500, timeoutMs));

        void waitPromise.then(() => finish());
      });
    },
    cleanup,
  });
}

function waitForTabComplete(tabId: number, timeoutMs: number, signal: AbortSignal): Promise<void> {
  const armed = navWatchers.get(tabId);
  if (armed) {
    return armed.waitForComplete(timeoutMs, signal);
  }

  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      resolve();
      return;
    }

    let settled = false;
    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      chrome.tabs.onUpdated.removeListener(onUpdated);
      signal.removeEventListener('abort', onAbort);
      clearTimeout(timer);
      if (err) reject(err);
      else resolve();
    };

    const onUpdated = (updatedId: number, changeInfo: chrome.tabs.TabChangeInfo) => {
      if (updatedId === tabId && changeInfo.status === 'complete') {
        finish();
      }
    };

    const onAbort = () => finish();

    chrome.tabs.onUpdated.addListener(onUpdated);
    signal.addEventListener('abort', onAbort, { once: true });

    const timer = setTimeout(() => {
      finish(new Error(`Timeout (${timeoutMs}ms): halaman belum selesai dimuat.`));
    }, Math.max(500, timeoutMs));

    chrome.tabs
      .get(tabId)
      .then((tab) => {
        if (tab.status === 'complete') finish();
      })
      .catch(() => {
        // Let timeout or onUpdated handle transient errors
      });
  });
}

function broadcast(msg: BgToSidePanelMessage): void {
  for (const port of ports) {
    try {
      port.postMessage(msg);
    } catch {
      ports.delete(port);
    }
  }
}

async function sendTabMessageSafe(
  tabId: number,
  message: BgToContentMessage
): Promise<ActionResult> {
  try {
    return (await chrome.tabs.sendMessage(tabId, message)) as ActionResult;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (
      msg.toLowerCase().includes('receiving end does not exist') ||
      msg.toLowerCase().includes('could not establish connection')
    ) {
      await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
      return (await chrome.tabs.sendMessage(tabId, message)) as ActionResult;
    }
    throw err;
  }
}

async function sendTopFrameMessageSafe<T = ActionResult>(
  tabId: number,
  message: BgToContentMessage
): Promise<T> {
  try {
    return (await chrome.tabs.sendMessage(tabId, message, { frameId: 0 })) as T;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (
      msg.toLowerCase().includes('receiving end does not exist') ||
      msg.toLowerCase().includes('could not establish connection')
    ) {
      await chrome.scripting.executeScript({
        target: { tabId, frameIds: [0] },
        files: ['content.js'],
      });
      return (await chrome.tabs.sendMessage(tabId, message, { frameId: 0 })) as T;
    }
    throw err;
  }
}

const cdpEventListeners = new Set<CdpEventListener>();
const cdpDetachListeners = new Set<(tabId: number, reason: string) => void>();

chrome.debugger.onEvent.addListener((source, method, params) => {
  if (typeof source.tabId !== 'number') return;
  for (const listener of cdpEventListeners) {
    listener(source.tabId, method, params as Record<string, unknown> | undefined);
  }
});

chrome.debugger.onDetach.addListener((source, reason) => {
  if (typeof source.tabId !== 'number') return;
  for (const listener of cdpDetachListeners) {
    listener(source.tabId, reason);
  }
});

const chromeCdpTransport: CdpTransport = {
  async attach(tabId, protocolVersion) {
    await chrome.debugger.attach({ tabId }, protocolVersion);
  },
  async detach(tabId) {
    await chrome.debugger.detach({ tabId });
  },
  async sendCommand<T = Record<string, unknown>>(
    tabId: number,
    method: string,
    params?: Record<string, unknown>
  ): Promise<T> {
    return (await chrome.debugger.sendCommand({ tabId }, method, params)) as T;
  },
  addEventListener(listener) {
    cdpEventListeners.add(listener);
  },
  removeEventListener(listener) {
    cdpEventListeners.delete(listener);
  },
  addDetachListener(listener) {
    cdpDetachListeners.add(listener);
  },
};

const cdpController = new CdpController(chromeCdpTransport);

const env: RunnerEnv = {
  async getActiveTab() {
    // Prefer normal browser window so Detached Floating Window popup never targets itself
    const normalTabs = await chrome.tabs.query({
      active: true,
      lastFocusedWindow: true,
      windowType: 'normal',
    });
    if (normalTabs[0]) return normalTabs[0];
    const fallback = await chrome.tabs.query({ active: true, windowType: 'normal' });
    return fallback[0] ?? null;
  },
  async getTab(tabId: number) {
    try {
      return await chrome.tabs.get(tabId);
    } catch {
      return null;
    }
  },
  async listWindowTabs(nearTabId?: number) {
    let windowId: number | undefined;
    if (typeof nearTabId === 'number') {
      try {
        const refTab = await chrome.tabs.get(nearTabId);
        windowId = refTab.windowId;
      } catch {
        windowId = undefined;
      }
    }
    const tabs =
      windowId !== undefined
        ? await chrome.tabs.query({ windowId })
        : await chrome.tabs.query({ windowType: 'normal' });
    return tabs
      .filter((t): t is chrome.tabs.Tab & { id: number } => typeof t.id === 'number')
      .map((t) => ({
        id: t.id,
        index: t.index,
        url: t.url,
        title: t.title,
      }));
  },
  async listTabFrames(tabId: number): Promise<FrameSummary[]> {
    const frames = await chrome.webNavigation.getAllFrames({ tabId });
    if (!frames) return [];
    return frames.map((f) => ({
      frameId: f.frameId,
      url: f.url,
      parentFrameId: f.parentFrameId,
    }));
  },
  async navigateTab(tabId: number, url: string) {
    armNavigationWatcher(tabId);
    await chrome.tabs.update(tabId, { url });
  },
  async createTab(url: string | undefined, active: boolean) {
    return chrome.tabs.create({ url, active });
  },
  async activateTab(tabId: number) {
    await chrome.tabs.update(tabId, { active: true });
  },
  async reloadTab(tabId: number, bypassCache: boolean) {
    armNavigationWatcher(tabId);
    await chrome.tabs.reload(tabId, { bypassCache });
  },
  async closeTabs(tabIds: number[]) {
    if (tabIds.length === 0) return;
    await chrome.tabs.remove(tabIds);
  },
  waitForTabComplete,
  async sendMessageToTab(tabId: number, message: BgToContentMessage): Promise<ActionResult> {
    return (await chrome.tabs.sendMessage(tabId, message)) as ActionResult;
  },
  async sendMessageToFrame(
    tabId: number,
    frameId: number,
    message: BgToContentMessage
  ): Promise<ActionResult> {
    try {
      return (await chrome.tabs.sendMessage(tabId, message, { frameId })) as ActionResult;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (
        msg.toLowerCase().includes('receiving end does not exist') ||
        msg.toLowerCase().includes('could not establish connection')
      ) {
        try {
          await chrome.scripting.executeScript({
            target: { tabId, frameIds: [frameId] },
            files: ['content.js'],
          });
          return (await chrome.tabs.sendMessage(tabId, message, { frameId })) as ActionResult;
        } catch (retryErr) {
          return {
            ok: false,
            error: retryErr instanceof Error ? retryErr.message : String(retryErr),
          };
        }
      }
      return { ok: false, error: msg };
    }
  },
  async injectContentScript(tabId: number) {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content.js'],
    });
  },
  async fetchHttp(url: string, init: RequestInit) {
    const resp = await fetch(url, init);
    const body = await resp.text();
    return { status: resp.status, ok: resp.ok, body };
  },
  cdp: cdpController,
  async downloadUrl(url: string, filename?: string): Promise<number> {
    return chrome.downloads.download({
      url,
      filename,
      conflictAction: 'uniquify',
    });
  },
  async downloadViaClick(
    tabId: number,
    step: StepItem,
    filename?: string
  ): Promise<ActionResult> {
    let cleanup: (() => void) | null = null;
    if (filename && chrome.downloads.onDeterminingFilename) {
      const listener = (
        _item: chrome.downloads.DownloadItem,
        suggest: (suggestion?: chrome.downloads.DownloadFilenameSuggestion) => void
      ) => {
        suggest({ filename, conflictAction: 'uniquify' });
        cleanup?.();
      };
      const timer = setTimeout(() => cleanup?.(), 10000);
      cleanup = () => {
        clearTimeout(timer);
        chrome.downloads.onDeterminingFilename.removeListener(listener);
      };
      chrome.downloads.onDeterminingFilename.addListener(listener);
    }

    try {
      const clickStep: StepItem = { ...step, action: 'click' };
      const res = await sendTabMessageSafe(tabId, {
        type: 'EXECUTE_DOM_ACTION',
        step: clickStep,
        defaultTimeoutMs: 10000,
      });
      if (!res.ok) cleanup?.();
      return res.ok
        ? { ok: true, message: `Klik download "${step.param}" berhasil${filename ? ` → ${filename}` : ''}.` }
        : res;
    } catch (err) {
      cleanup?.();
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  },
  async updateOverlay(tabId: number, payload: OverlayPayload) {
    await sendTabMessageSafe(tabId, { type: 'OVERLAY_UPDATE', payload });
  },
  getDataset,
  saveDataset,
  async saveSessionState(state: RunState) {
    try {
      await chrome.storage.session.set({ [SESSION_STATE_KEY]: state });
    } catch {
      // Ignore if session storage is unavailable
    }
  },
  emit(state: RunState) {
    broadcast({ type: 'RUN_STATE_SYNC', state });
  },
  sleep: abortableSleep,
};

let runner = new WorkflowRunner(env);

void chrome.storage.session
  .get(SESSION_STATE_KEY)
  .then((res) => {
    const saved = res[SESSION_STATE_KEY] as RunState | undefined;
    if (saved) {
      runner = new WorkflowRunner(env, saved);
      broadcast({ type: 'RUN_STATE_SYNC', state: runner.getState() });
    }
  })
  .catch(() => {
    // Ignore hydration failure
  });

async function resolveTargetTab(tabId?: number): Promise<chrome.tabs.Tab | null> {
  if (typeof tabId === 'number') {
    const tab = await env.getTab(tabId);
    return (tab as chrome.tabs.Tab | null) ?? null;
  }
  return ((await env.getActiveTab()) as chrome.tabs.Tab | null) ?? null;
}

async function captureTabSnapshot(
  tabId: number | undefined,
  privacyMode: boolean,
  stateLabel?: string
): Promise<PageStateSnapshot> {
  const active = await resolveTargetTab(tabId);
  if (typeof active?.id !== 'number') {
    throw new Error('Tidak ada tab aktif yang ditemukan.');
  }
  if (isRestrictedUrl(active.url)) {
    throw new Error('Tidak dapat memotret halaman internal browser.');
  }

  const topRes = await sendTopFrameMessageSafe<{
    ok: boolean;
    frame?: PageFrameSnapshot;
    error?: string;
  }>(active.id, {
    type: 'AI_CAPTURE_FRAME_SNAPSHOT',
    privacyMode,
    maxInteractive: 120,
  });
  if (!topRes?.ok || !topRes.frame) {
    throw new Error(topRes?.error ?? 'Gagal memotret frame utama halaman.');
  }

  const childFrames: PageFrameSnapshot[] = [];
  try {
    const allFrames = await env.listTabFrames(active.id);
    const children = allFrames.filter(
      (f) => f.frameId !== 0 && /^https?:\/\//i.test(f.url) && !isRestrictedUrl(f.url)
    );
    for (let i = 0; i < children.length && i < 8; i++) {
      const cf = children[i];
      try {
        const frameRes = (await env.sendMessageToFrame(active.id, cf.frameId, {
          type: 'AI_CAPTURE_FRAME_SNAPSHOT',
          privacyMode,
          maxInteractive: 60,
        })) as { ok: boolean; frame?: PageFrameSnapshot };
        if (frameRes?.ok && frameRes.frame) {
          childFrames.push({
            ...frameRes.frame,
            frameId: cf.frameId,
            frameIndex: i + 1,
          });
        }
      } catch {
        // Skip unreachable cross-origin/sandboxed child frames
      }
    }
  } catch {
    // Continue with top frame snapshot only
  }

  const topFrame: PageFrameSnapshot = {
    ...topRes.frame,
    frameId: 0,
    frameIndex: 0,
  };
  const title = active.title || topFrame.title || '';
  return {
    id: createId(),
    label: stateLabel?.trim() || title || topFrame.url,
    capturedAt: new Date().toISOString(),
    url: topFrame.url,
    title,
    privacyMode,
    topFrame,
    childFrames,
  };
}

async function preflightTabSelectors(
  tabId: number | undefined,
  targets: PreflightSelectorTarget[],
  privacyMode = true
): Promise<{ results: PreflightSelectorResult[]; pageUrl?: string }> {
  const active = await resolveTargetTab(tabId);
  if (typeof active?.id !== 'number') {
    throw new Error('Tidak ada tab aktif untuk pengecekan selector.');
  }
  if (isRestrictedUrl(active.url)) {
    throw new Error('Preflight selector tidak dapat berjalan di halaman internal browser.');
  }

  const hitMap = new Map<string, AiSelectorCheckHit>();
  const topQueries: AiSelectorCheckQuery[] = [];
  const iframeTargets: Array<{ id: string; rawTarget: string }> = [];

  targets.forEach((t, idx) => {
    const id = String(idx);
    if (t.kind === 'iframe') {
      iframeTargets.push({ id, rawTarget: t.rawTarget });
    } else {
      topQueries.push({ id, kind: t.kind, query: t.selector });
    }
  });

  if (topQueries.length > 0) {
    const topRes = await sendTopFrameMessageSafe<{
      ok: boolean;
      hits?: AiSelectorCheckHit[];
      error?: string;
    }>(active.id, {
      type: 'AI_CHECK_SELECTORS',
      queries: topQueries,
    });
    if (topRes?.ok && Array.isArray(topRes.hits)) {
      for (const h of topRes.hits) hitMap.set(h.id, h);
    }
  }

  if (iframeTargets.length > 0) {
    const allFrames = await env.listTabFrames(active.id);
    const perFrameQueries = new Map<number, AiSelectorCheckQuery[]>();
    for (const it of iframeTargets) {
      const parsed = parseIframeTarget(it.rawTarget);
      const matchingFrames = filterChildFrames(allFrames, parsed);
      if (matchingFrames.length === 0) {
        hitMap.set(it.id, { id: it.id, matchCount: 0 });
        continue;
      }
      for (const f of matchingFrames) {
        const list = perFrameQueries.get(f.frameId) ?? [];
        list.push({ id: it.id, kind: 'selector', query: parsed.selector });
        perFrameQueries.set(f.frameId, list);
      }
    }

    for (const [frameId, queries] of perFrameQueries.entries()) {
      try {
        const frameRes = (await env.sendMessageToFrame(active.id, frameId, {
          type: 'AI_CHECK_SELECTORS',
          queries,
        })) as { ok: boolean; hits?: AiSelectorCheckHit[] };
        if (frameRes?.ok && Array.isArray(frameRes.hits)) {
          for (const h of frameRes.hits) {
            const prev = hitMap.get(h.id);
            if (h.syntaxError) {
              hitMap.set(h.id, h);
            } else if (!prev) {
              hitMap.set(h.id, h);
            } else if (!prev.syntaxError) {
              hitMap.set(h.id, {
                ...prev,
                matchCount: Math.max(0, prev.matchCount) + Math.max(0, h.matchCount),
              });
            }
          }
        }
      } catch {
        // Skip unreachable frame
      }
    }
  }

  const results: PreflightSelectorResult[] = targets.map((t, idx) => {
    const hit = hitMap.get(String(idx)) ?? { id: String(idx), matchCount: 0 };
    if (hit.syntaxError) {
      return {
        stepIndex: t.stepIndex,
        stepId: t.stepId,
        action: t.action,
        rawTarget: t.rawTarget,
        kind: t.kind,
        matchCount: -1,
        status: 'invalid_syntax',
        detail: hit.syntaxError,
      };
    }
    if (hit.matchCount === 1) {
      return {
        stepIndex: t.stepIndex,
        stepId: t.stepId,
        action: t.action,
        rawTarget: t.rawTarget,
        kind: t.kind,
        matchCount: 1,
        status: 'ok',
        detail: '1 elemen visible cocok',
      };
    }
    if (hit.matchCount > 1) {
      return {
        stepIndex: t.stepIndex,
        stepId: t.stepId,
        action: t.action,
        rawTarget: t.rawTarget,
        kind: t.kind,
        matchCount: hit.matchCount,
        status: 'ambiguous',
        detail: `${hit.matchCount} elemen cocok (ambigu)`,
      };
    }
    return {
      stepIndex: t.stepIndex,
      stepId: t.stepId,
      action: t.action,
      rawTarget: t.rawTarget,
      kind: t.kind,
      matchCount: 0,
      status: t.afterNavigationOrClick ? 'missing_dynamic' : 'missing_initial',
      detail: t.afterNavigationOrClick
        ? 'Belum muncul (mungkin tampil setelah navigasi/klik)'
        : 'Tidak ditemukan di halaman aktif',
    };
  });

  return {
    results,
    pageUrl: active.url ? sanitizeUrlForPrompt(active.url, privacyMode) : undefined,
  };
}

let currentMcpConfig: McpBridgeConfig = {
  enabled: false,
  port: 39393,
  token: '',
  enforcePrivacy: true,
};

async function resolveActiveDatasetForMcp(explicitDatasetId?: string) {
  if (explicitDatasetId) {
    const found = await getDataset(explicitDatasetId);
    if (found) return found;
  }
  const prefs = await getUiPrefs();
  if (prefs.lastScenarioId) {
    const sc = await getScenario(prefs.lastScenarioId);
    if (sc?.datasetId) {
      const ds = await getDataset(sc.datasetId);
      if (ds) return ds;
    }
  }
  if (prefs.lastDatasetId) {
    const ds = await getDataset(prefs.lastDatasetId);
    if (ds) return ds;
  }
  const idx = await listDatasetIndex();
  if (idx.length > 0) {
    return getDataset(idx[0].id);
  }
  return null;
}

async function handleMcpRpc(method: string, params: Record<string, unknown>): Promise<unknown> {
  const effectivePrivacy = currentMcpConfig.enforcePrivacy
    ? true
    : params.privacyMode !== false;

  switch (method) {
    case 'get_spec':
      return {
        spec: buildCompactActionSpec(),
        version: '1.0.0',
        actionCount: ALL_ACTION_IDS.length,
      };

    case 'list_tabs': {
      const tabs = await chrome.tabs.query({ windowType: 'normal' });
      return {
        tabs: tabs.map((t) => ({
          id: t.id,
          index: t.index,
          active: Boolean(t.active),
          title: t.title ?? '',
          url: sanitizeUrlForPrompt(t.url ?? '', effectivePrivacy),
        })),
      };
    }

    case 'inspect_page': {
      const tabId = typeof params.tabId === 'number' ? params.tabId : undefined;
      const stateLabel = typeof params.stateLabel === 'string' ? params.stateLabel : undefined;
      const snapshot = await captureTabSnapshot(tabId, effectivePrivacy, stateLabel);
      return { snapshot, privacyEnforced: currentMcpConfig.enforcePrivacy };
    }

    case 'get_dataset_schema': {
      const explicitId = typeof params.datasetId === 'string' ? params.datasetId : undefined;
      const datasets = await listDatasetIndex();
      const active = await resolveActiveDatasetForMcp(explicitId);
      if (!active) {
        return { activeDataset: null, datasets };
      }
      const headers = active.hasHeader && active.rows.length > 0 ? active.rows[0] : [];
      const dataRows = active.hasHeader ? active.rows.slice(1) : active.rows;
      const colCount = Math.max(
        headers.length,
        active.rows.reduce((max, r) => Math.max(max, r.length), 0)
      );
      const columns = Array.from({ length: colCount }, (_, i) => ({
        letter: indexToColLetters(i),
        header: headers[i] ?? '',
      }));
      const sampleRow =
        dataRows.length > 0
          ? dataRows[0].map((cell) =>
              effectivePrivacy ? maskSensitiveText(cell) : cell.slice(0, 60)
            )
          : undefined;
      return {
        activeDataset: {
          id: active.id,
          name: active.name,
          hasHeader: active.hasHeader,
          rowCount: dataRows.length,
          columns,
          sampleRow,
        },
        datasets,
      };
    }

    case 'validate_scenario': {
      const rawJson =
        typeof params.rawJson === 'string'
          ? params.rawJson
          : params.rawJson !== undefined
            ? JSON.stringify(params.rawJson)
            : '';
      const datasetId = typeof params.datasetId === 'string' ? params.datasetId : undefined;
      const activeDataset = await resolveActiveDatasetForMcp(datasetId);
      let report = validateAiScenarioInput(rawJson, { activeDataset });

      const runPreflight = params.runPreflight !== false;
      let preflightNote: string | undefined;
      if (report.scenario && runPreflight && report.preflightTargets.length > 0) {
        try {
          const tabId = typeof params.tabId === 'number' ? params.tabId : undefined;
          const pf = await preflightTabSelectors(tabId, report.preflightTargets, effectivePrivacy);
          report = mergePreflightResults(report, pf.results, pf.pageUrl);
        } catch (err) {
          preflightNote = `Preflight skipped: ${err instanceof Error ? err.message : String(err)}`;
        }
      }
      return preflightNote ? { ...report, preflightNote } : report;
    }

    case 'push_scenario_draft': {
      const rawJson =
        typeof params.rawJson === 'string'
          ? params.rawJson
          : params.rawJson !== undefined
            ? JSON.stringify(params.rawJson)
            : '';
      const activeDataset = await resolveActiveDatasetForMcp();
      const report = validateAiScenarioInput(rawJson, { activeDataset });
      if (!report.ok || !report.scenario) {
        return {
          saved: false,
          blocked: true,
          errors: report.errors,
          warnings: report.warnings,
          message: 'Blocked by Hard Block validation errors. Fix errors before pushing.',
        };
      }

      let linkedDatasetId = report.scenario.datasetId;
      const shouldCreateDataset = params.createDatasetFromTemplate !== false;
      if (report.datasetTemplate && shouldCreateDataset) {
        const ds = buildDatasetModelFromTemplate(report.datasetTemplate);
        const savedDs = await saveDataset(ds);
        linkedDatasetId = savedDs.id;
        await saveUiPrefs({ lastDatasetId: savedDs.id });
      } else if (typeof params.linkDatasetId === 'string' && params.linkDatasetId.trim()) {
        const existingDs = await getDataset(params.linkDatasetId.trim());
        if (existingDs) {
          linkedDatasetId = existingDs.id;
          await saveUiPrefs({ lastDatasetId: existingDs.id });
        }
      }

      const savedScenario = await saveScenario({
        ...report.scenario,
        id: createId(),
        datasetId: linkedDatasetId,
      });
      await saveUiPrefs({ lastScenarioId: savedScenario.id });

      broadcast({
        type: 'MCP_DRAFT_PUSHED',
        scenarioId: savedScenario.id,
        scenarioName: savedScenario.name,
        datasetId: linkedDatasetId,
        warningCount: report.warnings.length,
        riskyCount: report.riskySteps.length,
      });

      return {
        saved: true,
        scenarioId: savedScenario.id,
        scenarioName: savedScenario.name,
        datasetId: linkedDatasetId,
        warnings: report.warnings,
        riskySteps: report.riskySteps,
        credentialFindings: report.credentialFindings,
        message: 'Draft saved in Full Auto. Ask user to review and click Run in the Side Panel.',
      };
    }

    case 'get_last_run_report': {
      const state = runner.getState();
      const prefs = await getUiPrefs();
      const targetScenarioId = state.scenarioId ?? prefs.lastScenarioId;
      const scenario = targetScenarioId ? await getScenario(targetScenarioId) : null;
      const activeDataset = scenario?.datasetId
        ? await getDataset(scenario.datasetId)
        : await resolveActiveDatasetForMcp();

      let currentSnapshot: PageStateSnapshot | null = null;
      if (params.includeLiveSnapshot !== false) {
        try {
          currentSnapshot = await captureTabSnapshot(undefined, effectivePrivacy);
        } catch {
          currentSnapshot = null;
        }
      }

      const reportMarkdown = scenario
        ? buildRuntimeDebugPrompt({
            scenario,
            runState: state,
            activeDataset,
            currentSnapshot,
            privacyMode: effectivePrivacy,
          })
        : 'No scenario found for last run.';

      return {
        runState: {
          status: state.status,
          scenarioName: state.scenarioName,
          failedStepId: state.failedStepId,
          currentIndex: state.currentIndex,
          totalSteps: state.totalSteps,
          activeLoop: state.activeLoop,
          lastLogs: state.logs.slice(-15),
        },
        reportMarkdown,
      };
    }

    default:
      throw new Error(`Method not allowed or unknown: ${method}`);
  }
}

const mcpClient = new McpBridgeClient(handleMcpRpc, (status) => {
  broadcast({ type: 'MCP_STATUS_SYNC', status });
});

void getMcpConfig()
  .then((cfg) => {
    currentMcpConfig = cfg;
    mcpClient.applyConfig(cfg);
  })
  .catch(() => {
    // Stay dormant if storage read fails
  });

function configureSidePanel(): void {
  if (chrome.sidePanel?.setPanelBehavior) {
    void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {
      // Ignore on unsupported Chromium variants
    });
  }
}

configureSidePanel();
chrome.runtime.onInstalled.addListener(() => configureSidePanel());

let pickerState: { active: boolean; mode: PickerMode | null; tabId: number | null } = {
  active: false,
  mode: null,
  tabId: null,
};
let recorderState: RecorderState = { active: false, tabId: null, count: 0 };
let lastRecordedTypeParam: string | null = null;

function emitPickerState(): void {
  broadcast({ type: 'PICKER_STATE', active: pickerState.active, mode: pickerState.mode });
}

function emitRecorderState(): void {
  broadcast({ type: 'RECORDER_STATE_SYNC', state: { ...recorderState } });
}

function recordDraftFromPage(draft: RecordedStepDraft): void {
  const isMergedType = draft.action === 'type' && lastRecordedTypeParam === draft.param;
  if (!isMergedType) {
    recorderState = { ...recorderState, count: recorderState.count + 1 };
  }
  lastRecordedTypeParam = draft.action === 'type' ? draft.param : null;
  broadcast({ type: 'RECORDER_STEP', draft });
  emitRecorderState();
}

async function stopPickerIfActive(): Promise<void> {
  const targetTabId = pickerState.tabId;
  const wasActive = pickerState.active;
  pickerState = { active: false, mode: null, tabId: null };
  if (wasActive && typeof targetTabId === 'number') {
    try {
      await chrome.tabs.sendMessage(targetTabId, { type: 'PICKER_STOP' } satisfies BgToContentMessage, {
        frameId: 0,
      });
    } catch {
      // Tab might be closed or navigated away
    }
  }
  emitPickerState();
}

async function stopRecorderIfActive(): Promise<void> {
  const targetTabId = recorderState.tabId;
  const wasActive = recorderState.active;
  if (wasActive && typeof targetTabId === 'number') {
    try {
      const res = (await chrome.tabs.sendMessage(
        targetTabId,
        { type: 'RECORDER_STOP' } satisfies BgToContentMessage,
        { frameId: 0 }
      )) as { ok?: boolean; flushedDraft?: RecordedStepDraft | null } | undefined;
      if (res?.flushedDraft) {
        recordDraftFromPage(res.flushedDraft);
      }
    } catch {
      // Tab might be closed or navigated away
    }
  }
  recorderState = { active: false, tabId: null, count: 0 };
  lastRecordedTypeParam = null;
  emitRecorderState();
}

chrome.tabs.onRemoved.addListener((tabId) => {
  if (pickerState.tabId === tabId) {
    pickerState = { active: false, mode: null, tabId: null };
    emitPickerState();
  }
  if (recorderState.tabId === tabId) {
    recorderState = { active: false, tabId: null, count: 0 };
    lastRecordedTypeParam = null;
    emitRecorderState();
  }
});

chrome.webNavigation.onCommitted.addListener((details) => {
  if (!recorderState.active || details.tabId !== recorderState.tabId || details.frameId !== 0) {
    return;
  }
  if (!['typed', 'generated', 'auto_bookmark'].includes(details.transitionType)) {
    return;
  }
  if (!details.url.startsWith('http') || isRestrictedUrl(details.url)) {
    return;
  }
  lastRecordedTypeParam = null;
  recordDraftFromPage({
    action: 'navigate',
    param: details.url,
    extra: 'true',
    label: 'Navigasi halaman',
  });
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (
    !recorderState.active ||
    tabId !== recorderState.tabId ||
    changeInfo.status !== 'complete' ||
    !tab.url ||
    isRestrictedUrl(tab.url)
  ) {
    return;
  }
  void sendTopFrameMessageSafe(tabId, {
    type: 'RECORDER_START',
    count: recorderState.count,
  }).catch(() => {
    // Ignore reinjection failure on restricted pages
  });
});

chrome.runtime.onMessage.addListener((msg: ContentToBgMessage) => {
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'STOP_RUN_FROM_PAGE') {
    runner.stop();
    return;
  }

  if (msg.type === 'PICKER_PICKED') {
    if (msg.mode === 'single') {
      pickerState = { active: false, mode: null, tabId: null };
      emitPickerState();
      broadcast({ type: 'PICKER_RESULT', mode: 'single', item: msg.item });
    } else {
      broadcast({ type: 'PICKER_DATA_ITEM', item: msg.item });
    }
    return;
  }

  if (msg.type === 'PICKER_AUTO_MAPPED') {
    pickerState = { active: false, mode: null, tabId: null };
    emitPickerState();
    broadcast({
      type: 'AUTO_MAP_RESULT',
      selector: msg.selector,
      values: msg.values,
      headerHint: msg.headerHint,
    });
    return;
  }

  if (msg.type === 'PICKER_CANCELLED') {
    pickerState = { active: false, mode: null, tabId: null };
    emitPickerState();
    return;
  }

  if (msg.type === 'PICKER_ERROR') {
    broadcast({ type: 'RUN_ERROR', error: msg.error });
    return;
  }

  if (msg.type === 'RECORDER_EVENT') {
    if (!recorderState.active) return;
    recordDraftFromPage(msg.draft);
    if (typeof recorderState.tabId === 'number') {
      void chrome.tabs
        .sendMessage(
          recorderState.tabId,
          { type: 'RECORDER_UPDATE_COUNT', count: recorderState.count } satisfies BgToContentMessage,
          { frameId: 0 }
        )
        .catch(() => {
          // Ignore transient error during navigation
        });
    }
    return;
  }

  if (msg.type === 'RECORDER_STOP_FROM_PAGE') {
    void stopRecorderIfActive();
  }
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'sidepanel') return;
  ports.add(port);

  port.postMessage({ type: 'RUN_STATE_SYNC', state: runner.getState() } satisfies BgToSidePanelMessage);
  port.postMessage({
    type: 'RECORDER_STATE_SYNC',
    state: { ...recorderState },
  } satisfies BgToSidePanelMessage);
  port.postMessage({
    type: 'PICKER_STATE',
    active: pickerState.active,
    mode: pickerState.mode,
  } satisfies BgToSidePanelMessage);
  port.postMessage({
    type: 'MCP_STATUS_SYNC',
    status: mcpClient.getStatus(),
  } satisfies BgToSidePanelMessage);

  port.onMessage.addListener((msg: SidePanelToBgMessage) => {
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'PING') {
      port.postMessage({ type: 'PONG' } satisfies BgToSidePanelMessage);
      return;
    }

    if (msg.type === 'GET_RUN_STATE') {
      port.postMessage({ type: 'RUN_STATE_SYNC', state: runner.getState() } satisfies BgToSidePanelMessage);
      port.postMessage({
        type: 'RECORDER_STATE_SYNC',
        state: { ...recorderState },
      } satisfies BgToSidePanelMessage);
      port.postMessage({
        type: 'PICKER_STATE',
        active: pickerState.active,
        mode: pickerState.mode,
      } satisfies BgToSidePanelMessage);
      port.postMessage({
        type: 'MCP_STATUS_SYNC',
        status: mcpClient.getStatus(),
      } satisfies BgToSidePanelMessage);
      return;
    }

    if (msg.type === 'CLEAR_LOGS') {
      runner.clearLogs();
      return;
    }

    if (msg.type === 'STOP_RUN') {
      runner.stop();
      return;
    }

    if (msg.type === 'PAUSE_RUN') {
      runner.pause();
      return;
    }

    if (msg.type === 'RESUME_RUN') {
      runner.resume();
      return;
    }

    if (msg.type === 'PICKER_START') {
      void (async () => {
        await stopRecorderIfActive();
        await stopPickerIfActive();
        const active = await env.getActiveTab();
        if (typeof active?.id !== 'number') {
          port.postMessage({
            type: 'RUN_ERROR',
            error: 'Tidak ada tab aktif yang ditemukan.',
          } satisfies BgToSidePanelMessage);
          return;
        }
        if (isRestrictedUrl(active.url)) {
          port.postMessage({
            type: 'RUN_ERROR',
            error: 'Element Picker tidak dapat berjalan di halaman internal browser.',
          } satisfies BgToSidePanelMessage);
          return;
        }
        try {
          await sendTopFrameMessageSafe(active.id, { type: 'PICKER_START', mode: msg.mode });
          pickerState = { active: true, mode: msg.mode, tabId: active.id };
          emitPickerState();
        } catch (err) {
          port.postMessage({
            type: 'RUN_ERROR',
            error: err instanceof Error ? err.message : String(err),
          } satisfies BgToSidePanelMessage);
        }
      })();
      return;
    }

    if (msg.type === 'PICKER_STOP') {
      void stopPickerIfActive();
      return;
    }

    if (msg.type === 'SUGGEST_SCAN') {
      void (async () => {
        const active = await env.getActiveTab();
        if (typeof active?.id !== 'number') {
          port.postMessage({
            type: 'RUN_ERROR',
            error: 'Tidak ada tab aktif untuk dipindai.',
          } satisfies BgToSidePanelMessage);
          return;
        }
        if (isRestrictedUrl(active.url)) {
          port.postMessage({
            type: 'RUN_ERROR',
            error: 'Suggest tidak dapat memindai halaman internal browser.',
          } satisfies BgToSidePanelMessage);
          return;
        }
        try {
          const res = await sendTopFrameMessageSafe<{
            ok: boolean;
            items?: SuggestedElement[];
            error?: string;
          }>(active.id, { type: 'SUGGEST_SCAN' });
          if (res?.ok) {
            port.postMessage({
              type: 'SUGGEST_RESULT',
              items: Array.isArray(res.items) ? res.items : [],
            } satisfies BgToSidePanelMessage);
          } else {
            port.postMessage({
              type: 'RUN_ERROR',
              error: res?.error ?? 'Gagal memindai elemen halaman.',
            } satisfies BgToSidePanelMessage);
          }
        } catch (err) {
          port.postMessage({
            type: 'RUN_ERROR',
            error: err instanceof Error ? err.message : String(err),
          } satisfies BgToSidePanelMessage);
        }
      })();
      return;
    }

    if (msg.type === 'RECORDER_START') {
      void (async () => {
        const status = runner.getState().status;
        if (status === 'running' || status === 'paused' || status === 'stopping') {
          port.postMessage({
            type: 'RUN_ERROR',
            error: 'Hentikan skenario yang sedang berjalan sebelum mulai merekam.',
          } satisfies BgToSidePanelMessage);
          return;
        }
        await stopPickerIfActive();
        const active = await env.getActiveTab();
        if (typeof active?.id !== 'number') {
          port.postMessage({
            type: 'RUN_ERROR',
            error: 'Tidak ada tab aktif untuk direkam.',
          } satisfies BgToSidePanelMessage);
          return;
        }
        if (isRestrictedUrl(active.url)) {
          port.postMessage({
            type: 'RUN_ERROR',
            error: 'Recorder tidak dapat berjalan di halaman internal browser.',
          } satisfies BgToSidePanelMessage);
          return;
        }
        try {
          recorderState = { active: true, tabId: active.id, count: 0 };
          lastRecordedTypeParam = null;
          await sendTopFrameMessageSafe(active.id, { type: 'RECORDER_START', count: 0 });
          emitRecorderState();
        } catch (err) {
          recorderState = { active: false, tabId: null, count: 0 };
          lastRecordedTypeParam = null;
          emitRecorderState();
          port.postMessage({
            type: 'RUN_ERROR',
            error: err instanceof Error ? err.message : String(err),
          } satisfies BgToSidePanelMessage);
        }
      })();
      return;
    }

    if (msg.type === 'RECORDER_STOP') {
      void stopRecorderIfActive();
      return;
    }

    if (msg.type === 'OVERLAY_SHOW') {
      void (async () => {
        const active = await env.getActiveTab();
        if (typeof active?.id === 'number') {
          try {
            await env.updateOverlay(active.id, {
              visible: true,
              opacity: msg.opacity,
              message: msg.message,
            });
          } catch (err) {
            port.postMessage({
              type: 'RUN_ERROR',
              error: err instanceof Error ? err.message : String(err),
            } satisfies BgToSidePanelMessage);
          }
        }
      })();
      return;
    }

    if (msg.type === 'OVERLAY_HIDE') {
      void (async () => {
        const active = await env.getActiveTab();
        if (typeof active?.id === 'number') {
          try {
            await env.updateOverlay(active.id, { visible: false, opacity: 0.75, message: '' });
          } catch {
            // Ignore hide failure on restricted pages
          }
        }
      })();
      return;
    }

    if (msg.type === 'GET_MCP_STATUS') {
      port.postMessage({
        type: 'MCP_STATUS_SYNC',
        status: mcpClient.getStatus(),
      } satisfies BgToSidePanelMessage);
      return;
    }

    if (msg.type === 'SET_MCP_CONFIG') {
      void (async () => {
        const saved = await saveMcpConfig(msg.config);
        currentMcpConfig = saved;
        mcpClient.applyConfig(saved);
        broadcast({ type: 'MCP_STATUS_SYNC', status: mcpClient.getStatus() });
      })();
      return;
    }

    if (msg.type === 'RECONNECT_MCP') {
      mcpClient.reconnectNow();
      return;
    }

    if (msg.type === 'AI_CAPTURE_SNAPSHOT') {
      void (async () => {
        try {
          const snapshot = await captureTabSnapshot(undefined, msg.privacyMode, msg.stateLabel);
          port.postMessage({
            type: 'AI_SNAPSHOT_RESULT',
            requestId: msg.requestId,
            ok: true,
            snapshot,
          } satisfies BgToSidePanelMessage);
        } catch (err) {
          port.postMessage({
            type: 'AI_SNAPSHOT_RESULT',
            requestId: msg.requestId,
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          } satisfies BgToSidePanelMessage);
        }
      })();
      return;
    }

    if (msg.type === 'AI_PREFLIGHT_SELECTORS') {
      void (async () => {
        try {
          const { results, pageUrl } = await preflightTabSelectors(
            undefined,
            msg.targets,
            msg.privacyMode ?? true
          );
          port.postMessage({
            type: 'AI_PREFLIGHT_RESULT',
            requestId: msg.requestId,
            ok: true,
            results,
            pageUrl,
          } satisfies BgToSidePanelMessage);
        } catch (err) {
          port.postMessage({
            type: 'AI_PREFLIGHT_RESULT',
            requestId: msg.requestId,
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          } satisfies BgToSidePanelMessage);
        }
      })();
      return;
    }

    if (msg.type === 'RUN_SCENARIO') {
      void (async () => {
        await stopPickerIfActive();
        await stopRecorderIfActive();
        await runner.run(msg.scenario, msg.tabId, msg.startFromStepId);
      })().catch((err) => {
        port.postMessage({
          type: 'RUN_ERROR',
          error: err instanceof Error ? err.message : String(err),
        } satisfies BgToSidePanelMessage);
      });
    }
  });

  port.onDisconnect.addListener(() => {
    ports.delete(port);
  });
});
