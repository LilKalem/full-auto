import { createId } from '../shared/schema';
import type {
  BgToSidePanelMessage,
  McpBridgeConfig,
  McpBridgeStatus,
  McpDraftPushedPayload,
  PageStateSnapshot,
  PickedElementInfo,
  PickerMode,
  PreflightSelectorResult,
  PreflightSelectorTarget,
  RecordedStepDraft,
  RecorderState,
  RunState,
  ScenarioFile,
  SidePanelToBgMessage,
  SuggestedElement,
} from '../shared/types';

type StateListener = (state: RunState) => void;
type ErrorListener = (error: string) => void;

export interface BridgeEventHandlers {
  onPickerState?: (active: boolean, mode: PickerMode | null) => void;
  onPickerResult?: (item: PickedElementInfo) => void;
  onPickerDataItem?: (item: PickedElementInfo) => void;
  onAutoMapResult?: (payload: { selector: string; values: string[]; headerHint?: string }) => void;
  onSuggestResult?: (items: SuggestedElement[]) => void;
  onRecorderState?: (state: RecorderState) => void;
  onRecorderStep?: (draft: RecordedStepDraft) => void;
  onMcpStatus?: (status: McpBridgeStatus) => void;
  onMcpDraftPushed?: (payload: McpDraftPushedPayload) => void;
}

export class BackgroundBridge {
  private port: chrome.runtime.Port | null = null;
  private keepAliveTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private disposed = false;
  private readonly onState: StateListener;
  private readonly onError: ErrorListener;
  private handlers: BridgeEventHandlers = {};
  private pendingRequests = new Map<
    string,
    { resolve: (value: unknown) => void; reject: (err: Error) => void; timer: number }
  >();

  constructor(onState: StateListener, onError: ErrorListener) {
    this.onState = onState;
    this.onError = onError;
    this.connect();
  }

  setHandlers(handlers: BridgeEventHandlers): void {
    this.handlers = handlers;
  }

  private connect(): void {
    if (this.disposed) return;

    try {
      const port = chrome.runtime.connect({ name: 'sidepanel' });
      this.port = port;

      port.onMessage.addListener((msg: BgToSidePanelMessage) => {
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'RUN_STATE_SYNC') {
          this.onState(msg.state);
          this.syncKeepAlive(
            msg.state.status === 'running' || msg.state.status === 'paused'
          );
        } else if (msg.type === 'RUN_ERROR') {
          this.onError(msg.error);
        } else if (msg.type === 'PICKER_STATE') {
          this.handlers.onPickerState?.(msg.active, msg.mode);
        } else if (msg.type === 'PICKER_RESULT') {
          this.handlers.onPickerResult?.(msg.item);
        } else if (msg.type === 'PICKER_DATA_ITEM') {
          this.handlers.onPickerDataItem?.(msg.item);
        } else if (msg.type === 'AUTO_MAP_RESULT') {
          this.handlers.onAutoMapResult?.({
            selector: msg.selector,
            values: msg.values,
            headerHint: msg.headerHint,
          });
        } else if (msg.type === 'SUGGEST_RESULT') {
          this.handlers.onSuggestResult?.(msg.items);
        } else if (msg.type === 'RECORDER_STATE_SYNC') {
          this.handlers.onRecorderState?.(msg.state);
        } else if (msg.type === 'RECORDER_STEP') {
          this.handlers.onRecorderStep?.(msg.draft);
        } else if (msg.type === 'AI_SNAPSHOT_RESULT') {
          const pending = this.pendingRequests.get(msg.requestId);
          if (pending) {
            clearTimeout(pending.timer);
            this.pendingRequests.delete(msg.requestId);
            if (msg.ok && msg.snapshot) {
              pending.resolve(msg.snapshot);
            } else {
              pending.reject(new Error(msg.error ?? 'Gagal memotret halaman.'));
            }
          }
        } else if (msg.type === 'AI_PREFLIGHT_RESULT') {
          const pending = this.pendingRequests.get(msg.requestId);
          if (pending) {
            clearTimeout(pending.timer);
            this.pendingRequests.delete(msg.requestId);
            if (msg.ok && msg.results) {
              pending.resolve({ results: msg.results, pageUrl: msg.pageUrl });
            } else {
              pending.reject(new Error(msg.error ?? 'Gagal mengecek selector di halaman aktif.'));
            }
          }
        } else if (msg.type === 'MCP_STATUS_SYNC') {
          this.handlers.onMcpStatus?.(msg.status);
        } else if (msg.type === 'MCP_DRAFT_PUSHED') {
          this.handlers.onMcpDraftPushed?.({
            scenarioId: msg.scenarioId,
            scenarioName: msg.scenarioName,
            datasetId: msg.datasetId,
            warningCount: msg.warningCount,
            riskyCount: msg.riskyCount,
          });
        }
      });

      port.onDisconnect.addListener(() => {
        this.port = null;
        this.syncKeepAlive(false);
        if (!this.disposed) {
          this.reconnectTimer = window.setTimeout(() => this.connect(), 800);
        }
      });

      this.post({ type: 'GET_RUN_STATE' });
    } catch {
      if (!this.disposed) {
        this.reconnectTimer = window.setTimeout(() => this.connect(), 1000);
      }
    }
  }

  private syncKeepAlive(active: boolean): void {
    if (active && this.keepAliveTimer === null) {
      this.keepAliveTimer = window.setInterval(() => {
        this.post({ type: 'PING' });
      }, 20000);
    } else if (!active && this.keepAliveTimer !== null) {
      clearInterval(this.keepAliveTimer);
      this.keepAliveTimer = null;
    }
  }

  private post(message: SidePanelToBgMessage): void {
    if (!this.port) {
      this.connect();
    }
    try {
      this.port?.postMessage(message);
    } catch {
      this.onError('Koneksi ke background service worker terputus. Mencoba menyambung ulang...');
    }
  }

  runScenario(scenario: ScenarioFile, startFromStepId?: string): void {
    this.post({ type: 'RUN_SCENARIO', scenario, startFromStepId });
  }

  pauseRun(): void {
    this.post({ type: 'PAUSE_RUN' });
  }

  resumeRun(): void {
    this.post({ type: 'RESUME_RUN' });
  }

  stopRun(): void {
    this.post({ type: 'STOP_RUN' });
  }

  clearLogs(): void {
    this.post({ type: 'CLEAR_LOGS' });
  }

  showOverlay(opacity: number, message: string): void {
    this.post({ type: 'OVERLAY_SHOW', opacity, message });
  }

  hideOverlay(): void {
    this.post({ type: 'OVERLAY_HIDE' });
  }

  startPicker(mode: PickerMode): void {
    this.post({ type: 'PICKER_START', mode });
  }

  stopPicker(): void {
    this.post({ type: 'PICKER_STOP' });
  }

  scanSuggest(): void {
    this.post({ type: 'SUGGEST_SCAN' });
  }

  startRecorder(): void {
    this.post({ type: 'RECORDER_START' });
  }

  stopRecorder(): void {
    this.post({ type: 'RECORDER_STOP' });
  }

  getMcpStatus(): void {
    this.post({ type: 'GET_MCP_STATUS' });
  }

  setMcpConfig(config: McpBridgeConfig): void {
    this.post({ type: 'SET_MCP_CONFIG', config });
  }

  reconnectMcp(): void {
    this.post({ type: 'RECONNECT_MCP' });
  }

  captureAiSnapshot(privacyMode: boolean, stateLabel?: string): Promise<PageStateSnapshot> {
    const requestId = createId();
    return new Promise<PageStateSnapshot>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pendingRequests.delete(requestId);
        reject(new Error('Timeout (15s): gagal memotret halaman aktif.'));
      }, 15000);
      this.pendingRequests.set(requestId, {
        resolve: resolve as (v: unknown) => void,
        reject,
        timer,
      });
      this.post({ type: 'AI_CAPTURE_SNAPSHOT', requestId, privacyMode, stateLabel });
    });
  }

  preflightAiSelectors(
    targets: PreflightSelectorTarget[],
    privacyMode = true
  ): Promise<{ results: PreflightSelectorResult[]; pageUrl?: string }> {
    const requestId = createId();
    return new Promise<{ results: PreflightSelectorResult[]; pageUrl?: string }>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pendingRequests.delete(requestId);
        reject(new Error('Timeout (15s): gagal mengecek selector di halaman aktif.'));
      }, 15000);
      this.pendingRequests.set(requestId, {
        resolve: resolve as (v: unknown) => void,
        reject,
        timer,
      });
      this.post({ type: 'AI_PREFLIGHT_SELECTORS', requestId, targets, privacyMode });
    });
  }

  dispose(): void {
    this.disposed = true;
    this.syncKeepAlive(false);
    for (const [, pending] of this.pendingRequests.entries()) {
      clearTimeout(pending.timer);
      pending.reject(new Error('Koneksi bridge ditutup.'));
    }
    this.pendingRequests.clear();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    try {
      this.port?.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    this.port = null;
  }
}
