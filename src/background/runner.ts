import { filterChildFrames, parseIframeTarget, type FrameSummary } from '../shared/iframe';
import { getActionMeta } from '../shared/actions';
import { compareConditionValues, parseCondition } from '../shared/condition';
import { sanitizeDownloadFilename } from '../shared/download-path';
import { createId } from '../shared/schema';
import {
  getAutoLoopCount,
  resolveCellAddress,
  resolveTemplate,
} from '../shared/template';
import { parseDurationMs } from '../shared/text-match';
import type {
  ActionResult,
  BgToContentMessage,
  DatasetModel,
  LogEntry,
  LogLevel,
  LoopSnapshot,
  OverlayPayload,
  RunState,
  ScenarioFile,
  StepItem,
} from '../shared/types';
import type { CdpActions } from './cdp';
import { compileControlFlow } from './compiler';
import { resolveTabsToClose, selectTabBySpec, type TabSummary } from './tabs';

export interface TabLike {
  id?: number;
  url?: string;
}

export interface RunnerEnv {
  getActiveTab: () => Promise<TabLike | null>;
  getTab: (tabId: number) => Promise<TabLike | null>;
  listWindowTabs: (nearTabId?: number) => Promise<TabSummary[]>;
  listTabFrames: (tabId: number) => Promise<FrameSummary[]>;
  navigateTab: (tabId: number, url: string) => Promise<void>;
  createTab: (url: string | undefined, active: boolean) => Promise<TabLike>;
  activateTab: (tabId: number) => Promise<void>;
  reloadTab: (tabId: number, bypassCache: boolean) => Promise<void>;
  closeTabs: (tabIds: number[]) => Promise<void>;
  waitForTabComplete: (tabId: number, timeoutMs: number, signal: AbortSignal) => Promise<void>;
  sendMessageToTab: (tabId: number, message: BgToContentMessage) => Promise<ActionResult>;
  sendMessageToFrame: (tabId: number, frameId: number, message: BgToContentMessage) => Promise<ActionResult>;
  injectContentScript: (tabId: number) => Promise<void>;
  downloadUrl: (url: string, filename?: string) => Promise<number>;
  downloadViaClick: (tabId: number, step: StepItem, filename?: string) => Promise<ActionResult>;
  updateOverlay: (tabId: number, payload: OverlayPayload) => Promise<void>;
  fetchHttp: (url: string, init: RequestInit) => Promise<{ status: number; ok: boolean; body: string }>;
  cdp: CdpActions;
  getDataset: (id: string) => Promise<DatasetModel | null>;
  saveDataset: (dataset: DatasetModel) => Promise<DatasetModel>;
  saveSessionState: (state: RunState) => Promise<void>;
  emit: (state: RunState) => void;
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
}

interface LoopFrame {
  startIndex: number;
  endIndex: number;
  mode: 'count' | 'auto' | 'while';
  iteration: number; // 0-based
  maxIterations: number;
  whileCondition?: string;
}

interface RunContext {
  scenario: ScenarioFile;
  variables: Map<string, string>;
  dataset: DatasetModel | null;
  signal: AbortSignal;
  activeTabId: number;
  overlayVisible: boolean;
  overlayOpacity: number;
  overlayMessage: string;
  overlayTabIds: Set<number>;
  stopRequested: boolean;
}

const MAX_LOGS = 300;
const DEFAULT_WHILE_CAP = 500;
const MAX_CALL_DEPTH = 16;

export function createInitialRunState(): RunState {
  return {
    runId: null,
    scenarioId: null,
    scenarioName: null,
    status: 'idle',
    activeTabId: null,
    currentStepId: null,
    currentIndex: 0,
    totalSteps: 0,
    completedStepIds: [],
    failedStepId: null,
    variables: {},
    activeLoop: null,
    datasetRevision: 0,
    logs: [],
    startedAt: null,
    finishedAt: null,
  };
}

export function isRestrictedUrl(url?: string): boolean {
  if (!url) return false;
  const lower = url.toLowerCase();
  return (
    lower.startsWith('chrome://') ||
    lower.startsWith('edge://') ||
    lower.startsWith('about:') ||
    lower.startsWith('chrome-extension://') ||
    lower.startsWith('https://chromewebstore.google.com')
  );
}

export function normalizeNavigateUrl(
  raw: string
): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'URL navigasi tidak boleh kosong.' };
  }
  const withScheme = /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        ok: false,
        error: `Protokol URL tidak didukung: "${parsed.protocol}". Gunakan http:// atau https://.`,
      };
    }
    return { ok: true, url: parsed.toString() };
  } catch {
    return { ok: false, error: `URL tidak valid: "${trimmed}".` };
  }
}

function isDirectUrl(raw: string): boolean {
  const trimmed = raw.trim();
  return /^https?:\/\//i.test(trimmed);
}

function isMissingReceiverError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('receiving end does not exist') ||
    lower.includes('could not establish connection')
  );
}

function formatTime(date = new Date()): string {
  return date.toTimeString().slice(0, 8);
}

function loopSnapshotFromStack(stack: LoopFrame[]): LoopSnapshot | null {
  if (stack.length === 0) return null;
  const top = stack[stack.length - 1];
  return {
    depth: stack.length,
    mode: top.mode,
    iteration: top.iteration + 1,
    maxIterations: top.maxIterations,
  };
}

function mapToRecord(map: Map<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of map.entries()) {
    out[k] = v;
  }
  return out;
}

export class WorkflowRunner {
  private state: RunState;
  private abortController: AbortController | null = null;
  private pausePromise: Promise<void> | null = null;
  private pauseResolve: (() => void) | null = null;
  private readonly env: RunnerEnv;

  constructor(env: RunnerEnv, initialState?: RunState) {
    this.env = env;
    this.state = initialState
      ? {
          ...createInitialRunState(),
          ...initialState,
          status: 'idle',
          currentStepId: null,
          activeLoop: null,
          variables: initialState.variables ?? {},
          datasetRevision: initialState.datasetRevision ?? 0,
        }
      : createInitialRunState();
  }

  getState(): RunState {
    return {
      ...this.state,
      completedStepIds: [...this.state.completedStepIds],
      variables: { ...this.state.variables },
      activeLoop: this.state.activeLoop ? { ...this.state.activeLoop } : null,
      logs: [...this.state.logs],
    };
  }

  clearLogs(): void {
    this.state = { ...this.state, logs: [] };
    this.sync();
  }

  private releasePauseGate(): void {
    const r = this.pauseResolve;
    this.pausePromise = null;
    this.pauseResolve = null;
    r?.();
  }

  pause(): void {
    if (this.state.status !== 'running') return;
    this.pausePromise = new Promise<void>((r) => {
      this.pauseResolve = r;
    });
    this.state = { ...this.state, status: 'paused' };
    this.log('warn', 'Eksekusi dijeda oleh pengguna. Klik Lanjut untuk meneruskan.');
  }

  resume(): void {
    if (this.state.status !== 'paused') return;
    this.state = { ...this.state, status: 'running' };
    this.log('info', 'Eksekusi dilanjutkan.');
    this.releasePauseGate();
  }

  stop(): void {
    if (this.state.status !== 'running' && this.state.status !== 'paused') return;
    this.state = { ...this.state, status: 'stopping' };
    this.log('warn', 'Menghentikan eksekusi...');
    this.abortController?.abort();
    this.releasePauseGate();
  }

  private async waitIfPaused(ctx: RunContext): Promise<void> {
    while (this.pausePromise && !ctx.signal.aborted && !ctx.stopRequested) {
      if (ctx.overlayVisible) {
        await this.safeUpdateOverlay(
          ctx,
          { visible: false, opacity: ctx.overlayOpacity, message: '' },
          ctx.activeTabId
        );
      }
      await this.pausePromise;
      if (!ctx.signal.aborted && !ctx.stopRequested && ctx.overlayVisible) {
        await this.safeUpdateOverlay(
          ctx,
          {
            visible: true,
            opacity: ctx.overlayOpacity,
            message: ctx.overlayMessage,
            progressText: `${this.state.currentIndex}/${this.state.totalSteps}`,
          },
          ctx.activeTabId
        );
      }
    }
  }

  private log(level: LogLevel, message: string, stepId?: string): void {
    const entry: LogEntry = {
      id: createId(),
      timestamp: formatTime(),
      level,
      message,
      stepId,
    };
    const nextLogs = [...this.state.logs, entry];
    if (nextLogs.length > MAX_LOGS) {
      nextLogs.splice(0, nextLogs.length - MAX_LOGS);
    }
    this.state = { ...this.state, logs: nextLogs };
    this.sync();
  }

  private sync(): void {
    const snapshot = this.getState();
    this.env.emit(snapshot);
    void this.env.saveSessionState(snapshot);
  }

  private getRootRunnableSteps(scenario: ScenarioFile): StepItem[] {
    const folderMap = new Map(scenario.folders.map((f) => [f.id, f]));
    return scenario.steps
      .slice()
      .sort((a, b) => a.order - b.order)
      .filter((step) => {
        if (!step.enabled) return false;
        if (step.folderId) {
          const folder = folderMap.get(step.folderId);
          if (folder && (!folder.enabled || folder.isSubroutine)) {
            return false;
          }
        }
        return true;
      });
  }

  private async sendMessageWithAutoInject(
    tabId: number,
    msg: BgToContentMessage
  ): Promise<ActionResult> {
    const tab = await this.env.getTab(tabId);
    if (isRestrictedUrl(tab?.url)) {
      return {
        ok: false,
        error: `Tidak bisa menjalankan aksi DOM di halaman terbatas (${tab?.url}).`,
      };
    }

    try {
      return await this.env.sendMessageToTab(tabId, msg);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      if (!isMissingReceiverError(errMsg)) {
        return { ok: false, error: errMsg };
      }

      try {
        await this.env.injectContentScript(tabId);
        return await this.env.sendMessageToTab(tabId, msg);
      } catch (retryErr) {
        return {
          ok: false,
          error: retryErr instanceof Error ? retryErr.message : String(retryErr),
        };
      }
    }
  }

  private async evaluateCondition(
    tabId: number,
    expr: string,
    variables: Map<string, string>
  ): Promise<{ ok: true; matched: boolean } | { ok: false; error: string }> {
    const parsed = parseCondition(expr);
    if (!parsed) {
      return { ok: false, error: `Sintaks kondisi tidak valid: "${expr}".` };
    }

    if (parsed.kind === 'var') {
      const actual = variables.get(parsed.name) ?? '';
      return { ok: true, matched: compareConditionValues(actual, parsed.op, parsed.expected) };
    }

    if (parsed.kind === 'url') {
      const tab = await this.env.getTab(tabId);
      const url = tab?.url ?? '';
      return { ok: true, matched: compareConditionValues(url, parsed.op, parsed.expected) };
    }

    const res = await this.sendMessageWithAutoInject(tabId, {
      type: 'EVALUATE_CONDITION',
      expr,
    });
    if (!res.ok) {
      return { ok: false, error: res.error ?? 'Gagal mengevaluasi kondisi DOM.' };
    }
    return { ok: true, matched: Boolean(res.matched) };
  }

  private async writeDatasetCell(
    dataset: DatasetModel | null,
    cellRef: string,
    value: string,
    loopIndex: number
  ): Promise<ActionResult> {
    if (!dataset) {
      return { ok: false, error: 'Tidak ada dataset terhubung pada skenario untuk writeDataset.' };
    }
    const addr = resolveCellAddress(cellRef, loopIndex);
    if (!addr) {
      return { ok: false, error: `Koordinat sel writeDataset tidak valid: "${cellRef}".` };
    }

    const colCount = Math.max(
      addr.col + 1,
      dataset.rows.reduce((max, r) => Math.max(max, r.length), 0)
    );
    while (dataset.rows.length <= addr.row) {
      dataset.rows.push(Array.from({ length: colCount }, () => ''));
    }
    for (const row of dataset.rows) {
      while (row.length < colCount) row.push('');
    }

    dataset.rows[addr.row][addr.col] = value;
    dataset.updatedAt = new Date().toISOString();
    const saved = await this.env.saveDataset(dataset);
    dataset.updatedAt = saved.updatedAt;

    this.state = { ...this.state, datasetRevision: this.state.datasetRevision + 1 };
    return { ok: true, message: `Sel ${cellRef} diisi "${value.slice(0, 60)}".` };
  }

  private async safeUpdateOverlay(
    ctx: RunContext,
    payload: OverlayPayload,
    tabId = ctx.activeTabId
  ): Promise<void> {
    try {
      await this.env.updateOverlay(tabId, payload);
      if (payload.visible) {
        ctx.overlayTabIds.add(tabId);
      } else {
        ctx.overlayTabIds.delete(tabId);
      }
    } catch {
      if (!payload.visible) {
        ctx.overlayTabIds.delete(tabId);
      }
      // Never abort scenario solely due to overlay render failure
    }
  }

  private async syncOverlayOnTabSwitch(ctx: RunContext, oldTabId: number): Promise<void> {
    if (!ctx.overlayVisible || oldTabId === ctx.activeTabId) return;
    await this.safeUpdateOverlay(
      ctx,
      { visible: false, opacity: ctx.overlayOpacity, message: '' },
      oldTabId
    );
    await this.safeUpdateOverlay(
      ctx,
      {
        visible: true,
        opacity: ctx.overlayOpacity,
        message: ctx.overlayMessage,
        progressText: `${this.state.currentIndex}/${this.state.totalSteps}`,
      },
      ctx.activeTabId
    );
  }

  private async executeBlock(
    steps: StepItem[],
    ctx: RunContext,
    callDepth: number,
    inheritedLoopIndex: number,
    startIndex = 0
  ): Promise<{ ok: boolean; halted?: boolean }> {
    const compiled = compileControlFlow(steps);
    if (!compiled.ok) {
      this.log('error', `Kompilasi control flow gagal: ${compiled.error}`);
      return { ok: false, halted: true };
    }

    const clampedStart = Math.max(0, startIndex);
    if (callDepth === 0 && clampedStart > 0) {
      const depthAtStart = compiled.map.depthByIndex[clampedStart] ?? 0;
      if (depthAtStart > 0) {
        this.log(
          'warn',
          `Mulai dari dalam blok loop/if (depth ${depthAtStart}) — dijalankan sekali tanpa inisialisasi loop induk.`
        );
      }
    }

    const loopStack: LoopFrame[] = [];
    const syncRuntimeMeta = () => {
      this.state = {
        ...this.state,
        activeTabId: ctx.activeTabId,
        variables: mapToRecord(ctx.variables),
        activeLoop: loopSnapshotFromStack(loopStack),
      };
    };

    const currentLoopIndex = () =>
      loopStack.length > 0 ? loopStack[loopStack.length - 1].iteration : inheritedLoopIndex;

    const resolveStep = (step: StepItem): StepItem => {
      const tplCtx = {
        variables: ctx.variables,
        dataset: ctx.dataset,
        loopIndex: currentLoopIndex(),
      };
      return {
        ...step,
        param: resolveTemplate(step.param, tplCtx),
        extra: step.extra !== undefined ? resolveTemplate(step.extra, tplCtx) : undefined,
        options: step.options?.condition
          ? { ...step.options, condition: resolveTemplate(step.options.condition, tplCtx) }
          : step.options,
      };
    };

    let ip = clampedStart;

    while (ip < steps.length) {
      await this.waitIfPaused(ctx);
      if (ctx.signal.aborted || ctx.stopRequested) {
        if (ctx.signal.aborted && callDepth === 0) {
          this.log('warn', 'Eksekusi dihentikan oleh pengguna.');
        }
        return { ok: true, halted: true };
      }

      const rawStep = steps[ip];
      const meta = getActionMeta(rawStep.action);
      const resolved = resolveStep(rawStep);
      const stepTitle =
        rawStep.label || `${meta.label}${resolved.param ? ` (${resolved.param})` : ''}`;

      if (callDepth === 0) {
        this.state = {
          ...this.state,
          currentStepId: rawStep.id,
          currentIndex: ip + 1,
          activeTabId: ctx.activeTabId,
          activeLoop: loopSnapshotFromStack(loopStack),
        };
      } else {
        this.state = {
          ...this.state,
          currentStepId: rawStep.id,
          activeTabId: ctx.activeTabId,
          activeLoop: loopSnapshotFromStack(loopStack),
        };
      }
      this.sync();

      if (ctx.overlayVisible) {
        await this.safeUpdateOverlay(ctx, {
          visible: true,
          opacity: ctx.overlayOpacity,
          message: ctx.overlayMessage,
          progressText: `${stepTitle} (${this.state.currentIndex}/${this.state.totalSteps})`,
        });
      }

      // Per-step optional precondition (skip cleanly if false)
      if (resolved.options?.condition) {
        const pre = await this.evaluateCondition(
          ctx.activeTabId,
          resolved.options.condition,
          ctx.variables
        );
        if (!pre.ok) {
          this.state = { ...this.state, failedStepId: rawStep.id };
          this.log('error', `[${ip + 1}] Error kondisi step (${stepTitle}): ${pre.error}`, rawStep.id);
          const shouldContinue = rawStep.options?.continueOnError ?? !ctx.scenario.settings.stopOnError;
          if (!shouldContinue) return { ok: false, halted: true };
          ip++;
          continue;
        }
        if (!pre.matched) {
          this.log('info', `[${ip + 1}] Dilewati (kondisi false): ${stepTitle}`, rawStep.id);
          ip++;
          continue;
        }
      }

      // --- Control Flow: IF / ELSE / IF_END ---
      if (rawStep.action === 'if_start') {
        const check = await this.evaluateCondition(ctx.activeTabId, resolved.param, ctx.variables);
        if (!check.ok) {
          this.state = { ...this.state, failedStepId: rawStep.id };
          this.log('error', `[${ip + 1}] Error kondisi if_start: ${check.error}`, rawStep.id);
          if (ctx.scenario.settings.stopOnError) return { ok: false, halted: true };
          ip = (compiled.map.ifToEnd.get(ip) ?? ip) + 1;
          continue;
        }
        if (check.matched) {
          this.log('info', `[${ip + 1}] Kondisi IF TRUE: ${resolved.param}`, rawStep.id);
          ip++;
        } else {
          const elseIdx = compiled.map.ifToElse.get(ip);
          const endIdx = compiled.map.ifToEnd.get(ip)!;
          this.log('info', `[${ip + 1}] Kondisi IF FALSE: ${resolved.param}`, rawStep.id);
          ip = elseIdx !== undefined ? elseIdx + 1 : endIdx + 1;
        }
        continue;
      }

      if (rawStep.action === 'else') {
        const endIdx = compiled.map.elseToEnd.get(ip)!;
        ip = endIdx + 1;
        continue;
      }

      if (rawStep.action === 'if_end') {
        ip++;
        continue;
      }

      if (rawStep.action === 'stop_scenario') {
        const isErr = (resolved.extra ?? 'success').trim().toLowerCase() === 'error';
        const reason = resolved.param.trim() || 'Dihentikan oleh aksi stop_scenario.';
        if (isErr) {
          this.state = { ...this.state, failedStepId: rawStep.id };
          this.log('error', reason, rawStep.id);
        } else {
          this.log('warn', reason, rawStep.id);
        }
        ctx.stopRequested = true;
        return { ok: !isErr, halted: true };
      }

      // --- Control Flow: LOOPS ---
      if (rawStep.action === 'loop_start') {
        const endIdx = compiled.map.startToEnd.get(ip)!;
        const spec = resolved.param.trim().toLowerCase();
        const isAuto = spec === 'auto';
        const maxIterations = isAuto
          ? getAutoLoopCount(ctx.dataset)
          : Math.max(0, Number.parseInt(spec, 10) || 0);

        if (maxIterations === 0) {
          this.log('info', `[${ip + 1}] Loop dilewati (0 iterasi).`, rawStep.id);
          ip = endIdx + 1;
          continue;
        }

        loopStack.push({
          startIndex: ip,
          endIndex: endIdx,
          mode: isAuto ? 'auto' : 'count',
          iteration: 0,
          maxIterations,
        });
        syncRuntimeMeta();
        this.log(
          'info',
          `[${ip + 1}] Mulai loop ${isAuto ? 'auto' : maxIterations} (${maxIterations} iterasi).`,
          rawStep.id
        );
        ip++;
        continue;
      }

      if (rawStep.action === 'loop_while_start') {
        const endIdx = compiled.map.startToEnd.get(ip)!;
        const capParsed = resolved.extra ? Number.parseInt(resolved.extra.trim(), 10) : NaN;
        const safetyCap =
          Number.isFinite(capParsed) && capParsed > 0 ? capParsed : DEFAULT_WHILE_CAP;
        const condCheck = await this.evaluateCondition(ctx.activeTabId, resolved.param, ctx.variables);

        if (!condCheck.ok) {
          this.state = { ...this.state, failedStepId: rawStep.id };
          this.log('error', `[${ip + 1}] Error kondisi loop_while: ${condCheck.error}`, rawStep.id);
          if (ctx.scenario.settings.stopOnError) return { ok: false, halted: true };
          ip = endIdx + 1;
          continue;
        }

        if (!condCheck.matched) {
          this.log('info', `[${ip + 1}] loop_while selesai (kondisi false).`, rawStep.id);
          ip = endIdx + 1;
          continue;
        }

        loopStack.push({
          startIndex: ip,
          endIndex: endIdx,
          mode: 'while',
          iteration: 0,
          maxIterations: safetyCap,
          whileCondition: rawStep.param,
        });
        syncRuntimeMeta();
        this.log('info', `[${ip + 1}] Mulai loop_while (cap ${safetyCap}).`, rawStep.id);
        ip++;
        continue;
      }

      if (rawStep.action === 'loop_end') {
        if (loopStack.length === 0) {
          ip++;
          continue;
        }
        const frame = loopStack[loopStack.length - 1];
        const nextIter = frame.iteration + 1;

        if (frame.mode === 'while') {
          if (nextIter >= frame.maxIterations) {
            this.log('warn', `loop_while mencapai safety cap (${frame.maxIterations} iterasi).`, rawStep.id);
            loopStack.pop();
            syncRuntimeMeta();
            ip++;
            continue;
          }
          const resolvedWhileCond = resolveTemplate(frame.whileCondition ?? '', {
            variables: ctx.variables,
            dataset: ctx.dataset,
            loopIndex: nextIter,
          });
          const check = await this.evaluateCondition(ctx.activeTabId, resolvedWhileCond, ctx.variables);
          if (!check.ok) {
            this.state = { ...this.state, failedStepId: rawStep.id };
            this.log('error', `Error kondisi loop_while: ${check.error}`, rawStep.id);
            loopStack.pop();
            syncRuntimeMeta();
            if (ctx.scenario.settings.stopOnError) return { ok: false, halted: true };
            ip++;
            continue;
          }
          if (!check.matched) {
            loopStack.pop();
            syncRuntimeMeta();
            this.log('info', `loop_while selesai setelah ${nextIter} iterasi.`, rawStep.id);
            ip++;
            continue;
          }
          frame.iteration = nextIter;
          syncRuntimeMeta();
          ip = frame.startIndex + 1;
          continue;
        }

        if (nextIter < frame.maxIterations) {
          frame.iteration = nextIter;
          syncRuntimeMeta();
          ip = frame.startIndex + 1;
          continue;
        }

        loopStack.pop();
        syncRuntimeMeta();
        this.log('success', `[${ip + 1}] Loop selesai (${frame.maxIterations} iterasi).`, rawStep.id);
        ip++;
        continue;
      }

      if (rawStep.action === 'break') {
        let shouldBreak = true;
        if (resolved.param.trim()) {
          const cond = await this.evaluateCondition(ctx.activeTabId, resolved.param, ctx.variables);
          if (!cond.ok) {
            this.state = { ...this.state, failedStepId: rawStep.id };
            this.log('error', `[${ip + 1}] Error kondisi break: ${cond.error}`, rawStep.id);
            if (ctx.scenario.settings.stopOnError) return { ok: false, halted: true };
            shouldBreak = false;
          } else {
            shouldBreak = cond.matched;
          }
        }
        if (shouldBreak && loopStack.length > 0) {
          const frame = loopStack.pop()!;
          syncRuntimeMeta();
          this.log('warn', `[${ip + 1}] Break: keluar dari loop.`, rawStep.id);
          ip = frame.endIndex + 1;
          continue;
        }
        ip++;
        continue;
      }

      if (rawStep.action === 'continue') {
        let shouldContinue = true;
        if (resolved.param.trim()) {
          const cond = await this.evaluateCondition(ctx.activeTabId, resolved.param, ctx.variables);
          if (!cond.ok) {
            this.state = { ...this.state, failedStepId: rawStep.id };
            this.log('error', `[${ip + 1}] Error kondisi continue: ${cond.error}`, rawStep.id);
            if (ctx.scenario.settings.stopOnError) return { ok: false, halted: true };
            shouldContinue = false;
          } else {
            shouldContinue = cond.matched;
          }
        }
        if (shouldContinue && loopStack.length > 0) {
          const frame = loopStack[loopStack.length - 1];
          this.log('info', `[${ip + 1}] Continue ke iterasi berikutnya.`, rawStep.id);
          ip = frame.endIndex;
          continue;
        }
        ip++;
        continue;
      }

      // --- Subroutine call_folder ---
      if (rawStep.action === 'call_folder') {
        if (callDepth >= MAX_CALL_DEPTH) {
          this.state = { ...this.state, failedStepId: rawStep.id };
          this.log(
            'error',
            `Kedalaman call_folder melebihi batas aman (${MAX_CALL_DEPTH}). Cek rekursi pada "${resolved.param}".`,
            rawStep.id
          );
          return { ok: false, halted: true };
        }
        const targetKey = resolved.param.trim().toLowerCase();
        const folder = ctx.scenario.folders.find(
          (f) => f.id === resolved.param.trim() || f.name.trim().toLowerCase() === targetKey
        );
        if (!folder) {
          this.state = { ...this.state, failedStepId: rawStep.id };
          this.log('error', `Folder subroutine tidak ditemukan: "${resolved.param}".`, rawStep.id);
          if (ctx.scenario.settings.stopOnError) return { ok: false, halted: true };
          ip++;
          continue;
        }
        if (!folder.enabled) {
          this.log('info', `Folder "${folder.name}" nonaktif — dilewati.`, rawStep.id);
          ip++;
          continue;
        }

        const folderSteps = ctx.scenario.steps
          .filter((s) => s.folderId === folder.id && s.enabled)
          .sort((a, b) => a.order - b.order);

        const repeatRaw = resolved.extra ? Number.parseInt(resolved.extra.trim(), 10) : 1;
        const repeatCount = Number.isFinite(repeatRaw) && repeatRaw >= 1 ? repeatRaw : 1;
        this.log('info', `Memanggil folder "${folder.name}" (${folderSteps.length} step × ${repeatCount}).`, rawStep.id);

        let subFailed = false;
        for (let r = 0; r < repeatCount; r++) {
          const subRes = await this.executeBlock(folderSteps, ctx, callDepth + 1, currentLoopIndex());
          if (!subRes.ok) {
            subFailed = true;
            if (subRes.halted) return { ok: false, halted: true };
            break;
          }
          if (subRes.halted) return { ok: true, halted: true };
        }

        if (!subFailed && !this.state.completedStepIds.includes(rawStep.id)) {
          this.state = {
            ...this.state,
            completedStepIds: [...this.state.completedStepIds, rawStep.id],
          };
          this.sync();
        }
        ip++;
        continue;
      }

      // --- Regular, tab, download, overlay & variable actions ---
      const maxRetries = Math.max(0, rawStep.options?.retryCount ?? 0);
      const retryDelayMs = Math.max(0, rawStep.options?.retryDelayMs ?? 1000);
      let result: ActionResult = { ok: false, error: 'Belum dieksekusi.' };

      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        if (ctx.signal.aborted) {
          result = { ok: false, error: 'Dibatalkan.' };
          break;
        }

        if (attempt > 0) {
          this.log(
            'warn',
            `Retry ${attempt}/${maxRetries} untuk step ${ip + 1}: ${stepTitle}`,
            rawStep.id
          );
          await this.env.sleep(retryDelayMs, ctx.signal);
          if (ctx.signal.aborted) {
            result = { ok: false, error: 'Dibatalkan.' };
            break;
          }
        }

        try {
          result = await this.executeLeafAction(rawStep, resolved, ctx, currentLoopIndex());
        } catch (err) {
          if (ctx.signal.aborted) {
            result = { ok: false, error: 'Dibatalkan.' };
            break;
          }
          result = { ok: false, error: err instanceof Error ? err.message : String(err) };
        }

        if (result.ok) break;
      }

      if (ctx.signal.aborted) {
        if (callDepth === 0) this.log('warn', 'Eksekusi dihentikan oleh pengguna.');
        return { ok: true, halted: true };
      }

      if (result.ok) {
        if (!this.state.completedStepIds.includes(rawStep.id)) {
          this.state = {
            ...this.state,
            completedStepIds: [...this.state.completedStepIds, rawStep.id],
          };
        }
        this.log(
          'success',
          `[${ip + 1}/${steps.length}] ${result.message ?? stepTitle}`,
          rawStep.id
        );
      } else {
        this.state = { ...this.state, failedStepId: rawStep.id };
        this.log(
          'error',
          `[${ip + 1}/${steps.length}] Gagal (${stepTitle}): ${
            result.error ?? 'Error tidak diketahui.'
          }`,
          rawStep.id
        );

        const shouldContinue = rawStep.options?.continueOnError ?? !ctx.scenario.settings.stopOnError;
        if (!shouldContinue) {
          this.log('warn', 'Eksekusi berhenti karena opsi stopOnError aktif.');
          return { ok: false, halted: true };
        }
      }

      const delayAfter = rawStep.options?.delayAfterMs ?? ctx.scenario.settings.defaultStepDelayMs;
      if (ip < steps.length - 1 && delayAfter > 0 && !ctx.signal.aborted) {
        await this.env.sleep(delayAfter, ctx.signal);
      }

      ip++;
    }

    return { ok: true, halted: false };
  }

  private async executeLeafAction(
    rawStep: StepItem,
    resolved: StepItem,
    ctx: RunContext,
    loopIndex: number
  ): Promise<ActionResult> {
    switch (resolved.action) {
      case 'navigate': {
        const normalized = normalizeNavigateUrl(resolved.param);
        if (!normalized.ok) return { ok: false, error: normalized.error };
        await this.env.navigateTab(ctx.activeTabId, normalized.url);
        const shouldWait = (resolved.extra ?? 'true').trim().toLowerCase() !== 'false';
        if (shouldWait) {
          const timeoutMs = rawStep.options?.timeoutMs ?? ctx.scenario.settings.defaultTimeoutMs;
          await this.env.waitForTabComplete(ctx.activeTabId, timeoutMs, ctx.signal);
        }
        return { ok: true, message: `Navigasi ke ${normalized.url} selesai.` };
      }

      case 'open_tab': {
        let targetUrl: string | undefined;
        if (resolved.param.trim()) {
          const normalized = normalizeNavigateUrl(resolved.param);
          if (!normalized.ok) return { ok: false, error: normalized.error };
          targetUrl = normalized.url;
        }
        const active = (resolved.extra ?? 'true').trim().toLowerCase() !== 'false';
        const oldTabId = ctx.activeTabId;
        const created = await this.env.createTab(targetUrl, active);
        if (active && typeof created.id === 'number') {
          ctx.activeTabId = created.id;
          if (targetUrl) {
            const timeoutMs = rawStep.options?.timeoutMs ?? ctx.scenario.settings.defaultTimeoutMs;
            await this.env.waitForTabComplete(ctx.activeTabId, timeoutMs, ctx.signal);
          }
          await this.syncOverlayOnTabSwitch(ctx, oldTabId);
        }
        return { ok: true, message: `Tab baru dibuka${targetUrl ? `: ${targetUrl}` : ''}.` };
      }

      case 'click_open_new_tab': {
        const urlRes = await this.sendMessageWithAutoInject(ctx.activeTabId, {
          type: 'GET_ELEMENT_URL',
          selector: resolved.param,
        });
        if (!urlRes.ok || !urlRes.value) {
          return { ok: false, error: urlRes.error ?? `URL tidak ditemukan pada "${resolved.param}".` };
        }
        const active = (resolved.extra ?? 'true').trim().toLowerCase() !== 'false';
        const oldTabId = ctx.activeTabId;
        const created = await this.env.createTab(urlRes.value, active);
        if (active && typeof created.id === 'number') {
          ctx.activeTabId = created.id;
          const timeoutMs = rawStep.options?.timeoutMs ?? ctx.scenario.settings.defaultTimeoutMs;
          await this.env.waitForTabComplete(ctx.activeTabId, timeoutMs, ctx.signal);
          await this.syncOverlayOnTabSwitch(ctx, oldTabId);
        }
        return { ok: true, message: `Membuka link di tab baru: ${urlRes.value}` };
      }

      case 'reload_tab': {
        const bypassCache = resolved.param.trim().toLowerCase() === 'true';
        await this.env.reloadTab(ctx.activeTabId, bypassCache);
        const shouldWait = (resolved.extra ?? 'true').trim().toLowerCase() !== 'false';
        if (shouldWait) {
          const timeoutMs = rawStep.options?.timeoutMs ?? ctx.scenario.settings.defaultTimeoutMs;
          await this.env.waitForTabComplete(ctx.activeTabId, timeoutMs, ctx.signal);
        }
        return { ok: true, message: `Halaman di-reload${bypassCache ? ' (bypass cache)' : ''}.` };
      }

      case 'switch_tab': {
        const tabs = await this.env.listWindowTabs(ctx.activeTabId);
        const target = selectTabBySpec(tabs, ctx.activeTabId, resolved.param);
        if (!target) {
          return { ok: false, error: `Tab tidak ditemukan untuk "${resolved.param}".` };
        }
        const oldTabId = ctx.activeTabId;
        await this.env.activateTab(target.id);
        ctx.activeTabId = target.id;
        await this.syncOverlayOnTabSwitch(ctx, oldTabId);
        return { ok: true, message: `Pindah ke tab #${target.index + 1} (${target.title || target.url || 'tanpa judul'}).` };
      }

      case 'close_tab': {
        const oldId = ctx.activeTabId;
        ctx.overlayTabIds.delete(oldId);
        await this.env.closeTabs([oldId]);
        const fallback = await this.env.getActiveTab();
        if (typeof fallback?.id === 'number') {
          ctx.activeTabId = fallback.id;
          await this.syncOverlayOnTabSwitch(ctx, oldId);
        }
        return { ok: true, message: 'Tab aktif ditutup.' };
      }

      case 'close_tab_by_index': {
        const tabs = await this.env.listWindowTabs(ctx.activeTabId);
        const idsToClose = resolveTabsToClose(tabs, ctx.activeTabId, resolved.param);
        if (idsToClose.length === 0) {
          return { ok: false, error: `Tidak ada tab cocok untuk ditutup: "${resolved.param}".` };
        }
        const oldTabId = ctx.activeTabId;
        for (const id of idsToClose) {
          ctx.overlayTabIds.delete(id);
        }
        await this.env.closeTabs(idsToClose);
        if (idsToClose.includes(oldTabId)) {
          const fallback = await this.env.getActiveTab();
          if (typeof fallback?.id === 'number') {
            ctx.activeTabId = fallback.id;
            await this.syncOverlayOnTabSwitch(ctx, oldTabId);
          }
        }
        return { ok: true, message: `Menutup ${idsToClose.length} tab.` };
      }

      case 'download_file': {
        const safeFilename = sanitizeDownloadFilename(resolved.extra);
        if (isDirectUrl(resolved.param)) {
          const dlId = await this.env.downloadUrl(resolved.param.trim(), safeFilename);
          return {
            ok: true,
            message: `Download #${dlId} dimulai${safeFilename ? ` → ${safeFilename}` : ''}.`,
          };
        }
        return this.env.downloadViaClick(ctx.activeTabId, resolved, safeFilename);
      }

      case 'show_fullscreen_overlay': {
        const paramLower = resolved.param.trim().toLowerCase();
        if (paramLower === 'hide' || paramLower === 'off') {
          ctx.overlayVisible = false;
          await this.safeUpdateOverlay(ctx, {
            visible: false,
            opacity: ctx.overlayOpacity,
            message: '',
          });
          return { ok: true, message: 'Overlay disembunyikan.' };
        }
        const parsedOpacity = resolved.extra ? Number.parseFloat(resolved.extra) : NaN;
        if (Number.isFinite(parsedOpacity)) {
          ctx.overlayOpacity = Math.min(0.95, Math.max(0.1, parsedOpacity));
        }
        if (resolved.param.trim() && paramLower !== 'show' && paramLower !== 'on') {
          ctx.overlayMessage = resolved.param.trim();
        }
        ctx.overlayVisible = true;
        await this.safeUpdateOverlay(ctx, {
          visible: true,
          opacity: ctx.overlayOpacity,
          message: ctx.overlayMessage,
          progressText: `${this.state.currentIndex}/${this.state.totalSteps}`,
        });
        return { ok: true, message: `Overlay aktif (${Math.round(ctx.overlayOpacity * 100)}%).` };
      }

      case 'countdown': {
        const durationMs = parseDurationMs(resolved.param, 1000);
        await this.env.sleep(durationMs, ctx.signal);
        return { ok: true, message: `Jeda ${durationMs}ms selesai.` };
      }

      case 'setVariable': {
        const name = resolved.param.trim();
        if (!name) return { ok: false, error: 'Nama variabel setVariable tidak boleh kosong.' };
        const value = resolved.extra ?? '';
        ctx.variables.set(name, value);
        this.state = { ...this.state, variables: mapToRecord(ctx.variables) };
        return { ok: true, message: `Variabel "${name}" = "${value.slice(0, 60)}".` };
      }

      case 'writeDataset': {
        return this.writeDatasetCell(ctx.dataset, rawStep.param, resolved.extra ?? '', loopIndex);
      }

      case 'getVariable': {
        const res = await this.sendMessageWithAutoInject(ctx.activeTabId, {
          type: 'EXECUTE_DOM_ACTION',
          step: resolved,
          defaultTimeoutMs: ctx.scenario.settings.defaultTimeoutMs,
        });
        if (res.ok) {
          const varName = (resolved.extra ?? '').trim();
          if (varName) {
            ctx.variables.set(varName, res.value ?? '');
            this.state = { ...this.state, variables: mapToRecord(ctx.variables) };
          }
        }
        return res;
      }

      case 'waitForPageLoad': {
        const parsed = resolved.param.trim() ? Number.parseInt(resolved.param.trim(), 10) : NaN;
        const timeoutMs =
          rawStep.options?.timeoutMs ??
          (Number.isFinite(parsed) && parsed > 0 ? parsed : ctx.scenario.settings.defaultTimeoutMs);
        await this.env.waitForTabComplete(ctx.activeTabId, timeoutMs, ctx.signal);
        return { ok: true, message: 'Halaman selesai dimuat.' };
      }

      case 'waitForNetworkIdle': {
        const idleParsed = resolved.param.trim() ? Number.parseInt(resolved.param.trim(), 10) : NaN;
        const idleMs = Number.isFinite(idleParsed) && idleParsed >= 50 ? idleParsed : 500;
        const timeoutParsed = resolved.extra ? Number.parseInt(resolved.extra.trim(), 10) : NaN;
        const timeoutMs =
          rawStep.options?.timeoutMs ??
          (Number.isFinite(timeoutParsed) && timeoutParsed > 0
            ? timeoutParsed
            : ctx.scenario.settings.defaultTimeoutMs);
        await this.env.cdp.waitForNetworkIdle(ctx.activeTabId, idleMs, timeoutMs, ctx.signal);
        return { ok: true, message: `Network idle stabil selama ${idleMs}ms.` };
      }

      case 'wait_until': {
        const timeoutParsed = resolved.extra ? Number.parseInt(resolved.extra.trim(), 10) : NaN;
        const timeoutMs =
          rawStep.options?.timeoutMs ??
          (Number.isFinite(timeoutParsed) && timeoutParsed > 0
            ? timeoutParsed
            : ctx.scenario.settings.defaultTimeoutMs);
        const deadline = Date.now() + Math.max(200, timeoutMs);
        while (!ctx.signal.aborted) {
          const check = await this.evaluateCondition(ctx.activeTabId, resolved.param, ctx.variables);
          if (!check.ok) return { ok: false, error: check.error };
          if (check.matched) return { ok: true, message: `Kondisi "${resolved.param}" terpenuhi.` };
          if (Date.now() >= deadline) {
            return { ok: false, error: `Timeout wait_until (${timeoutMs}ms): "${resolved.param}".` };
          }
          await this.env.sleep(200, ctx.signal);
        }
        return { ok: false, error: 'Dibatalkan.' };
      }

      case 'wait_for_value_change': {
        const timeoutParsed = resolved.extra ? Number.parseInt(resolved.extra.trim(), 10) : NaN;
        const timeoutMs =
          rawStep.options?.timeoutMs ??
          (Number.isFinite(timeoutParsed) && timeoutParsed > 0
            ? timeoutParsed
            : ctx.scenario.settings.defaultTimeoutMs);
        const initial = await this.sendMessageWithAutoInject(ctx.activeTabId, {
          type: 'READ_ELEMENT_VALUE',
          selector: resolved.param,
        });
        if (!initial.ok) return initial;
        const startVal = initial.value ?? '';
        const deadline = Date.now() + Math.max(200, timeoutMs);

        while (!ctx.signal.aborted) {
          await this.env.sleep(200, ctx.signal);
          if (ctx.signal.aborted) break;
          const current = await this.sendMessageWithAutoInject(ctx.activeTabId, {
            type: 'READ_ELEMENT_VALUE',
            selector: resolved.param,
          });
          if (current.ok && (current.value ?? '') !== startVal) {
            return {
              ok: true,
              value: current.value,
              message: `Nilai "${resolved.param}" berubah: "${startVal}" → "${current.value}".`,
            };
          }
          if (Date.now() >= deadline) {
            return {
              ok: false,
              error: `Timeout (${timeoutMs}ms): nilai "${resolved.param}" tidak berubah.`,
            };
          }
        }
        return { ok: false, error: 'Dibatalkan.' };
      }

      case 'click_cdp': {
        await this.env.cdp.clickCdp(ctx.activeTabId, resolved.param, resolved.extra || 'single');
        return { ok: true, message: `CDP Click "${resolved.param}" berhasil.` };
      }

      case 'type_cdp': {
        await this.env.cdp.typeCdp(ctx.activeTabId, resolved.param, resolved.extra ?? '');
        return { ok: true, message: `CDP Type ke "${resolved.param}" berhasil.` };
      }

      case 'keypress_cdp': {
        await this.env.cdp.keypressCdp(ctx.activeTabId, resolved.param, resolved.extra);
        return { ok: true, message: `CDP Keypress "${resolved.param}" dikirim.` };
      }

      case 'debug_evaluate': {
        const value = await this.env.cdp.evaluate(ctx.activeTabId, resolved.param);
        const asString =
          value === undefined || value === null
            ? ''
            : typeof value === 'object'
              ? JSON.stringify(value)
              : String(value);
        const varName = (resolved.extra ?? '').trim();
        if (varName) {
          ctx.variables.set(varName, asString);
          this.state = { ...this.state, variables: mapToRecord(ctx.variables) };
        }
        return {
          ok: true,
          value: asString,
          message: varName
            ? `Evaluate → {{${varName}}} = "${asString.slice(0, 60)}"`
            : `Evaluate selesai: "${asString.slice(0, 60)}"`,
        };
      }

      case 'debug_upload': {
        const count = await this.env.cdp.uploadFiles(ctx.activeTabId, resolved.param, resolved.extra ?? '');
        return { ok: true, message: `CDP Upload ${count} file ke "${resolved.param}" berhasil.` };
      }

      case 'debug_event': {
        await this.env.cdp.dispatchDebugEvent(ctx.activeTabId, resolved.param, resolved.extra);
        return { ok: true, message: `CDP Event/Command "${resolved.param}" dikirim.` };
      }

      case 'debug_wait_for': {
        const timeoutParsed = resolved.extra ? Number.parseInt(resolved.extra.trim(), 10) : NaN;
        const timeoutMs =
          rawStep.options?.timeoutMs ??
          (Number.isFinite(timeoutParsed) && timeoutParsed > 0
            ? timeoutParsed
            : ctx.scenario.settings.defaultTimeoutMs);
        await this.env.cdp.waitForExpression(ctx.activeTabId, resolved.param, timeoutMs, ctx.signal);
        return { ok: true, message: `CDP Wait For "${resolved.param}" terpenuhi.` };
      }

      case 'http_request': {
        const trimmed = resolved.param.trim();
        const methodMatch = /^(GET|POST|PUT|PATCH|DELETE|HEAD)\s+(.+)$/i.exec(trimmed);
        const method = methodMatch ? methodMatch[1].toUpperCase() : 'GET';
        const rawUrl = methodMatch ? methodMatch[2].trim() : trimmed;
        const normalized = normalizeNavigateUrl(rawUrl);
        if (!normalized.ok) return { ok: false, error: normalized.error };

        let varName = 'httpResponse';
        let headers: Record<string, string> | undefined;
        let body: string | undefined;
        const extraTrimmed = (resolved.extra ?? '').trim();

        if (extraTrimmed) {
          if (/^[A-Za-z_][\w-]*$/.test(extraTrimmed)) {
            varName = extraTrimmed;
          } else {
            try {
              const cfg = JSON.parse(extraTrimmed) as {
                varName?: string;
                headers?: Record<string, string>;
                body?: unknown;
              };
              if (cfg.varName && cfg.varName.trim()) varName = cfg.varName.trim();
              if (cfg.headers) headers = cfg.headers;
              if (cfg.body !== undefined) {
                body = typeof cfg.body === 'string' ? cfg.body : JSON.stringify(cfg.body);
              }
            } catch {
              return { ok: false, error: 'Format extra http_request tidak valid (gunakan nama variabel atau JSON).' };
            }
          }
        }

        const resp = await this.env.fetchHttp(normalized.url, { method, headers, body });
        ctx.variables.set(varName, resp.body);
        ctx.variables.set(`${varName}_status`, String(resp.status));
        this.state = { ...this.state, variables: mapToRecord(ctx.variables) };
        return {
          ok: true,
          value: resp.body,
          message: `HTTP ${method} ${resp.status} → {{${varName}}} (${resp.body.length} char).`,
        };
      }

      case 'collectData': {
        const pipeIdx = resolved.param.indexOf('|');
        const selector = (pipeIdx === -1 ? resolved.param : resolved.param.slice(0, pipeIdx)).trim();
        const mode = (pipeIdx === -1 ? 'text' : resolved.param.slice(pipeIdx + 1)).trim() || 'text';
        const res = await this.sendMessageWithAutoInject(ctx.activeTabId, {
          type: 'COLLECT_DATA',
          selector,
          mode,
        });
        if (!res.ok || !res.values) {
          return res.ok ? { ok: false, error: 'Tidak ada data yang terkumpul.' } : res;
        }

        const targetSpec = (rawStep.extra ?? '').trim();
        const cellAddr = targetSpec ? resolveCellAddress(targetSpec, loopIndex) : null;

        if (cellAddr && ctx.dataset) {
          const colCount = Math.max(
            cellAddr.col + 1,
            ctx.dataset.rows.reduce((max, r) => Math.max(max, r.length), 0)
          );
          const lastRow = cellAddr.row + res.values.length - 1;
          while (ctx.dataset.rows.length <= lastRow) {
            ctx.dataset.rows.push(Array.from({ length: colCount }, () => ''));
          }
          for (const row of ctx.dataset.rows) {
            while (row.length < colCount) row.push('');
          }
          for (let i = 0; i < res.values.length; i++) {
            ctx.dataset.rows[cellAddr.row + i][cellAddr.col] = res.values[i];
          }
          ctx.dataset.updatedAt = new Date().toISOString();
          const saved = await this.env.saveDataset(ctx.dataset);
          ctx.dataset.updatedAt = saved.updatedAt;
          this.state = { ...this.state, datasetRevision: this.state.datasetRevision + 1 };
          return {
            ok: true,
            values: res.values,
            message: `Collect ${res.values.length} item → Dataset (${targetSpec}).`,
          };
        }

        const varName = targetSpec || 'collectedData';
        ctx.variables.set(varName, JSON.stringify(res.values));
        ctx.variables.set(`${varName}_count`, String(res.values.length));
        this.state = { ...this.state, variables: mapToRecord(ctx.variables) };
        return {
          ok: true,
          values: res.values,
          message: `Collect ${res.values.length} item → {{${varName}}}.`,
        };
      }

      case 'click_iframe':
      case 'type_iframe': {
        const parsedTarget = parseIframeTarget(resolved.param);
        const allFrames = await this.env.listTabFrames(ctx.activeTabId);
        const targets = filterChildFrames(allFrames, parsedTarget);
        if (targets.length === 0) {
          return { ok: false, error: `Tidak ada child iFrame cocok untuk "${resolved.param}".` };
        }
        const domStep: StepItem = {
          ...resolved,
          action: resolved.action === 'click_iframe' ? 'click' : 'type',
          param: parsedTarget.selector,
        };
        let lastError = 'Elemen tidak ditemukan di seluruh iFrame.';
        for (const frame of targets) {
          const res = await this.env.sendMessageToFrame(ctx.activeTabId, frame.frameId, {
            type: 'EXECUTE_DOM_ACTION',
            step: domStep,
            defaultTimeoutMs: ctx.scenario.settings.defaultTimeoutMs,
          });
          if (res.ok) {
            return { ok: true, message: `${resolved.action} berhasil (frame #${frame.frameId}).` };
          }
          if (res.error) lastError = res.error;
        }
        return { ok: false, error: lastError };
      }

      case 'waitForElement_iframe': {
        const parsedTarget = parseIframeTarget(resolved.param);
        const timeoutParsed = resolved.extra ? Number.parseInt(resolved.extra.trim(), 10) : NaN;
        const timeoutMs =
          rawStep.options?.timeoutMs ??
          (Number.isFinite(timeoutParsed) && timeoutParsed > 0
            ? timeoutParsed
            : ctx.scenario.settings.defaultTimeoutMs);
        const deadline = Date.now() + Math.max(200, timeoutMs);

        while (!ctx.signal.aborted) {
          const allFrames = await this.env.listTabFrames(ctx.activeTabId);
          const targets = filterChildFrames(allFrames, parsedTarget);
          for (const frame of targets) {
            const check = await this.env.sendMessageToFrame(ctx.activeTabId, frame.frameId, {
              type: 'EVALUATE_CONDITION',
              expr: `visible ${parsedTarget.selector}`,
            });
            if (check.ok && check.matched) {
              return { ok: true, message: `Elemen "${parsedTarget.selector}" tampil di frame #${frame.frameId}.` };
            }
          }
          if (Date.now() >= deadline) {
            return {
              ok: false,
              error: `Timeout (${timeoutMs}ms): "${parsedTarget.selector}" tidak muncul di iFrame.`,
            };
          }
          await this.env.sleep(200, ctx.signal);
        }
        return { ok: false, error: 'Dibatalkan.' };
      }

      default:
        return this.sendMessageWithAutoInject(ctx.activeTabId, {
          type: 'EXECUTE_DOM_ACTION',
          step: resolved,
          defaultTimeoutMs: ctx.scenario.settings.defaultTimeoutMs,
        });
    }
  }

  async run(
    scenario: ScenarioFile,
    explicitTabId?: number,
    startFromStepId?: string
  ): Promise<RunState> {
    if (
      this.state.status === 'running' ||
      this.state.status === 'paused' ||
      this.state.status === 'stopping'
    ) {
      throw new Error('Skenario lain sedang berjalan.');
    }

    const runnableSteps = this.getRootRunnableSteps(scenario);
    if (runnableSteps.length === 0) {
      this.log('warn', `Skenario "${scenario.name}" tidak memiliki step aktif.`);
      return this.getState();
    }

    let startIndex = 0;
    if (startFromStepId) {
      const foundIdx = runnableSteps.findIndex((s) => s.id === startFromStepId);
      if (foundIdx === -1) {
        this.log(
          'warn',
          'Step tujuan tidak aktif atau berada di dalam folder subroutine — tidak dapat dijalankan langsung.'
        );
        return this.getState();
      }
      startIndex = foundIdx;
    }

    let tabId = explicitTabId ?? null;
    if (tabId === null) {
      const active = await this.env.getActiveTab();
      tabId = active?.id ?? null;
    }

    if (tabId === null) {
      this.log('error', 'Tidak menemukan tab browser aktif.');
      return this.getState();
    }

    const loadedDataset = scenario.datasetId
      ? await this.env.getDataset(scenario.datasetId)
      : null;
    const activeDataset: DatasetModel | null = loadedDataset
      ? {
          ...loadedDataset,
          rows: loadedDataset.rows.map((r) => [...r]),
        }
      : null;

    const controller = new AbortController();
    this.abortController = controller;
    const ctx: RunContext = {
      scenario,
      variables: new Map<string, string>(),
      dataset: activeDataset,
      signal: controller.signal,
      activeTabId: tabId,
      overlayVisible: Boolean(scenario.settings.showOverlayOnRun),
      overlayOpacity: scenario.settings.overlayOpacity ?? 0.75,
      overlayMessage: scenario.settings.overlayMessage || 'Otomasi sedang berjalan...',
      overlayTabIds: new Set<number>(),
      stopRequested: false,
    };

    this.state = {
      ...this.state,
      runId: createId(),
      scenarioId: scenario.id,
      scenarioName: scenario.name,
      status: 'running',
      activeTabId: tabId,
      currentStepId: null,
      currentIndex: 0,
      totalSteps: runnableSteps.length,
      completedStepIds: [],
      failedStepId: null,
      variables: {},
      activeLoop: null,
      startedAt: Date.now(),
      finishedAt: null,
    };

    this.log(
      'info',
      startIndex > 0
        ? `Memulai "${scenario.name}" dari Step #${startIndex + 1} (${
            runnableSteps.length - startIndex
          } step tersisa${activeDataset ? `, dataset: ${activeDataset.name}` : ''}).`
        : `Memulai "${scenario.name}" (${runnableSteps.length} step aktif${
            activeDataset ? `, dataset: ${activeDataset.name}` : ''
          }).`
    );

    if (ctx.overlayVisible) {
      await this.safeUpdateOverlay(ctx, {
        visible: true,
        opacity: ctx.overlayOpacity,
        message: ctx.overlayMessage,
        progressText: `${startIndex}/${runnableSteps.length}`,
      });
    }

    try {
      const outcome = await this.executeBlock(runnableSteps, ctx, 0, 0, startIndex);
      if (outcome.ok && !outcome.halted && !controller.signal.aborted && !this.state.failedStepId) {
        this.log('success', `Selesai: semua step di "${scenario.name}" berhasil.`);
      }
    } finally {
      this.releasePauseGate();
      const tabIdsToClean = new Set<number>(ctx.overlayTabIds);
      if (ctx.overlayVisible) {
        tabIdsToClean.add(ctx.activeTabId);
      }
      for (const id of tabIdsToClean) {
        await this.safeUpdateOverlay(
          ctx,
          { visible: false, opacity: ctx.overlayOpacity, message: '' },
          id
        );
      }
      await this.env.cdp.detachAll();
      this.abortController = null;
      this.state = {
        ...this.state,
        status: 'idle',
        currentStepId: null,
        activeLoop: null,
        variables: mapToRecord(ctx.variables),
        finishedAt: Date.now(),
      };
      this.sync();
    }

    return this.getState();
  }
}
