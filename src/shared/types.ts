export type ActionCategory =
  | 'favorite'
  | 'mouse'
  | 'browser'
  | 'keyboard'
  | 'form'
  | 'wait'
  | 'loop'
  | 'logic'
  | 'variable'
  | 'advanced';

export type ActionType =
  | 'navigate'
  | 'click'
  | 'click_by_text'
  | 'click_each'
  | 'click_open_new_tab'
  | 'open_tab'
  | 'reload_tab'
  | 'switch_tab'
  | 'close_tab'
  | 'close_tab_by_index'
  | 'download_file'
  | 'show_fullscreen_overlay'
  | 'type'
  | 'selectDropdown'
  | 'scroll'
  | 'waitForElement'
  | 'waitForPageLoad'
  | 'waitForNetworkIdle'
  | 'wait_until'
  | 'wait_for_value_change'
  | 'countdown'
  | 'hover'
  | 'keypress'
  | 'loop_start'
  | 'loop_end'
  | 'loop_while_start'
  | 'break'
  | 'continue'
  | 'call_folder'
  | 'if_start'
  | 'else'
  | 'if_end'
  | 'stop_scenario'
  | 'getVariable'
  | 'setVariable'
  | 'writeDataset'
  | 'collectData'
  | 'http_request'
  | 'click_cdp'
  | 'type_cdp'
  | 'keypress_cdp'
  | 'debug_evaluate'
  | 'debug_upload'
  | 'debug_event'
  | 'debug_wait_for'
  | 'click_iframe'
  | 'type_iframe'
  | 'waitForElement_iframe';

export type Phase1ActionType = ActionType;

export interface ScenarioSettings {
  defaultStepDelayMs: number;
  defaultTimeoutMs: number;
  stopOnError: boolean;
  showOverlayOnRun: boolean;
  overlayOpacity: number;
  overlayMessage: string;
}

export interface FolderItem {
  id: string;
  name: string;
  enabled: boolean;
  collapsed: boolean;
  isSubroutine: boolean;
  color?: string;
  order: number;
}

export interface StepAdvancedOptions {
  condition?: string;
  retryCount?: number;
  retryDelayMs?: number;
  timeoutMs?: number;
  delayAfterMs?: number;
  continueOnError?: boolean;
  iframeSelector?: string;
}

export interface StepItem {
  id: string;
  folderId: string | null;
  order: number;
  enabled: boolean;
  action: ActionType;
  label?: string;
  param: string;
  extra?: string;
  options?: StepAdvancedOptions;
}

export interface ScenarioFile {
  schemaVersion: 1;
  id: string;
  name: string;
  description?: string;
  createdAt: string;
  updatedAt: string;
  settings: ScenarioSettings;
  folders: FolderItem[];
  steps: StepItem[];
  datasetId?: string;
}

export interface ScenarioIndexEntry {
  id: string;
  name: string;
  stepCount: number;
  updatedAt: string;
}

export interface DatasetModel {
  id: string;
  name: string;
  hasHeader: boolean;
  rows: string[][];
  updatedAt: string;
}

export interface DatasetIndexEntry {
  id: string;
  name: string;
  rowCount: number;
  colCount: number;
  updatedAt: string;
}

export type ThemeId = 'slate' | 'emerald' | 'midnight' | 'light';

export interface UiPrefs {
  theme: ThemeId;
  favoriteActions: ActionType[];
  lastScenarioId: string | null;
  lastDatasetId: string | null;
  bottomPanelHeight: number;
  bottomPanelCollapsed: boolean;
}

export type LogLevel = 'info' | 'success' | 'warn' | 'error';

export interface LogEntry {
  id: string;
  timestamp: string;
  level: LogLevel;
  message: string;
  stepId?: string;
}

export type RunStatus = 'idle' | 'running' | 'paused' | 'stopping';

export interface LoopSnapshot {
  depth: number;
  mode: 'count' | 'auto' | 'while';
  iteration: number;
  maxIterations: number;
}

export interface RunState {
  runId: string | null;
  scenarioId: string | null;
  scenarioName: string | null;
  status: RunStatus;
  activeTabId: number | null;
  currentStepId: string | null;
  currentIndex: number;
  totalSteps: number;
  completedStepIds: string[];
  failedStepId: string | null;
  variables: Record<string, string>;
  activeLoop: LoopSnapshot | null;
  datasetRevision: number;
  logs: LogEntry[];
  startedAt: number | null;
  finishedAt: number | null;
}

export interface ActionResult {
  ok: boolean;
  message?: string;
  error?: string;
  value?: string;
  values?: string[];
  matched?: boolean;
}

export interface OverlayPayload {
  visible: boolean;
  opacity: number;
  message: string;
  progressText?: string;
}

export type PickerMode = 'single' | 'pick_data' | 'auto_map';

export interface PickedElementInfo {
  selector: string;
  tag: string;
  text: string;
  value: string;
  suggestedAction: 'click' | 'click_by_text' | 'type' | 'selectDropdown';
  uniqueText?: string;
}

export interface SuggestedElement {
  label: string;
  selector: string;
  tag: string;
  text: string;
  suggestedAction: 'click' | 'type' | 'selectDropdown';
  inShadowDom?: boolean;
}

export interface RecordedStepDraft {
  action: 'click' | 'click_by_text' | 'type' | 'selectDropdown' | 'keypress' | 'navigate';
  param: string;
  extra?: string;
  label?: string;
}

export interface RecorderState {
  active: boolean;
  tabId: number | null;
  count: number;
}

export interface PageSnapshotOption {
  value: string;
  text: string;
}

export interface PageSnapshotElement {
  selector: string;
  tag: string;
  role?: string;
  inputType?: string;
  label: string;
  text?: string;
  placeholder?: string;
  name?: string;
  required?: boolean;
  disabled?: boolean;
  inShadowDom?: boolean;
  uniqueText?: string;
  suggestedAction: 'click' | 'click_by_text' | 'type' | 'selectDropdown' | 'debug_upload';
  valuePreview?: string;
  options?: PageSnapshotOption[];
  section?: string;
}

export interface PageSnapshotTable {
  selector: string;
  headers: string[];
  rowCount: number;
  rowSelector: string;
  sampleRow?: string[];
}

export interface PageSnapshotNotice {
  selector: string;
  kind: 'heading' | 'alert' | 'status' | 'badge';
  text: string;
}

export interface PageFrameSnapshot {
  frameId: number;
  frameIndex: number;
  url: string;
  title?: string;
  interactive: PageSnapshotElement[];
  tables: PageSnapshotTable[];
  notices: PageSnapshotNotice[];
  truncated?: boolean;
}

export interface PageStateSnapshot {
  id: string;
  label: string;
  capturedAt: string;
  url: string;
  title: string;
  privacyMode: boolean;
  topFrame: PageFrameSnapshot;
  childFrames: PageFrameSnapshot[];
}

export interface DatasetTemplateColumn {
  name: string;
  direction: 'input' | 'output';
  required?: boolean;
  description?: string;
  example?: string;
}

export interface DatasetTemplate {
  name: string;
  hasHeader: boolean;
  columns: DatasetTemplateColumn[];
  sampleRows?: string[][];
}

export interface AiScenarioBundle {
  format?: 'full-auto-ai-bundle';
  bundleVersion?: 1;
  notes?: string;
  scenario: ScenarioFile;
  datasetTemplate?: DatasetTemplate;
}

export type ValidationSeverity = 'error' | 'warning' | 'info';

export interface ValidationIssue {
  severity: ValidationSeverity;
  code: string;
  stepIndex?: number;
  stepId?: string;
  field?: string;
  message: string;
  suggestion?: string;
}

export interface RiskyStepFinding {
  stepIndex: number;
  stepId: string;
  action: ActionType;
  summary: string;
}

export interface PreflightSelectorTarget {
  stepIndex: number;
  stepId: string;
  action: ActionType;
  rawTarget: string;
  selector: string;
  kind: 'selector' | 'text' | 'iframe';
  afterNavigationOrClick: boolean;
}

export type PreflightSelectorStatus =
  | 'ok'
  | 'ambiguous'
  | 'missing_initial'
  | 'missing_dynamic'
  | 'invalid_syntax';

export interface PreflightSelectorResult {
  stepIndex: number;
  stepId: string;
  action: ActionType;
  rawTarget: string;
  kind: 'selector' | 'text' | 'iframe';
  matchCount: number;
  status: PreflightSelectorStatus;
  detail: string;
}

export interface AiSelectorCheckQuery {
  id: string;
  kind: 'selector' | 'text';
  query: string;
}

export interface AiSelectorCheckHit {
  id: string;
  matchCount: number;
  totalMatches?: number;
  hasExplicitIndex?: boolean;
  syntaxError?: string;
}

export interface McpBridgeConfig {
  enabled: boolean;
  port: number;
  token: string;
  enforcePrivacy: boolean;
}

export type McpConnectionState =
  | 'disabled'
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'auth_failed';

export interface McpBridgeStatus {
  state: McpConnectionState;
  port: number;
  lastError?: string;
  connectedAt?: number;
  lastActivityAt?: number;
}

export interface McpDraftPushedPayload {
  scenarioId: string;
  scenarioName: string;
  datasetId?: string;
  warningCount: number;
  riskyCount: number;
}

export type SidePanelToBgMessage =
  | { type: 'PING' }
  | { type: 'GET_RUN_STATE' }
  | { type: 'RUN_SCENARIO'; scenario: ScenarioFile; tabId?: number; startFromStepId?: string }
  | { type: 'PAUSE_RUN' }
  | { type: 'RESUME_RUN' }
  | { type: 'STOP_RUN' }
  | { type: 'CLEAR_LOGS' }
  | { type: 'OVERLAY_SHOW'; opacity: number; message: string }
  | { type: 'OVERLAY_HIDE' }
  | { type: 'PICKER_START'; mode: PickerMode }
  | { type: 'PICKER_STOP' }
  | { type: 'SUGGEST_SCAN' }
  | { type: 'RECORDER_START' }
  | { type: 'RECORDER_STOP' }
  | { type: 'AI_CAPTURE_SNAPSHOT'; requestId: string; privacyMode: boolean; stateLabel?: string }
  | {
      type: 'AI_PREFLIGHT_SELECTORS';
      requestId: string;
      targets: PreflightSelectorTarget[];
      privacyMode?: boolean;
    }
  | { type: 'GET_MCP_STATUS' }
  | { type: 'SET_MCP_CONFIG'; config: McpBridgeConfig }
  | { type: 'RECONNECT_MCP' };

export type BgToSidePanelMessage =
  | { type: 'PONG' }
  | { type: 'RUN_STATE_SYNC'; state: RunState }
  | { type: 'RUN_ERROR'; error: string }
  | { type: 'PICKER_STATE'; active: boolean; mode: PickerMode | null }
  | { type: 'PICKER_RESULT'; mode: 'single'; item: PickedElementInfo }
  | { type: 'PICKER_DATA_ITEM'; item: PickedElementInfo }
  | { type: 'AUTO_MAP_RESULT'; selector: string; values: string[]; headerHint?: string }
  | { type: 'SUGGEST_RESULT'; items: SuggestedElement[] }
  | { type: 'RECORDER_STATE_SYNC'; state: RecorderState }
  | { type: 'RECORDER_STEP'; draft: RecordedStepDraft }
  | {
      type: 'AI_SNAPSHOT_RESULT';
      requestId: string;
      ok: boolean;
      snapshot?: PageStateSnapshot;
      error?: string;
    }
  | {
      type: 'AI_PREFLIGHT_RESULT';
      requestId: string;
      ok: boolean;
      results?: PreflightSelectorResult[];
      pageUrl?: string;
      error?: string;
    }
  | { type: 'MCP_STATUS_SYNC'; status: McpBridgeStatus }
  | ({ type: 'MCP_DRAFT_PUSHED' } & McpDraftPushedPayload);

export type BgToContentMessage =
  | { type: 'PING' }
  | { type: 'EXECUTE_DOM_ACTION'; step: StepItem; defaultTimeoutMs: number }
  | { type: 'EVALUATE_CONDITION'; expr: string }
  | { type: 'GET_ELEMENT_URL'; selector: string }
  | { type: 'COLLECT_DATA'; selector: string; mode: string }
  | { type: 'READ_ELEMENT_VALUE'; selector: string }
  | { type: 'OVERLAY_UPDATE'; payload: OverlayPayload }
  | { type: 'PICKER_START'; mode: PickerMode }
  | { type: 'PICKER_STOP' }
  | { type: 'SUGGEST_SCAN' }
  | { type: 'RECORDER_START'; count: number }
  | { type: 'RECORDER_UPDATE_COUNT'; count: number }
  | { type: 'RECORDER_STOP' }
  | { type: 'AI_CAPTURE_FRAME_SNAPSHOT'; privacyMode: boolean; maxInteractive?: number }
  | { type: 'AI_CHECK_SELECTORS'; queries: AiSelectorCheckQuery[] };

export type ContentToBgMessage =
  | { type: 'STOP_RUN_FROM_PAGE' }
  | { type: 'PICKER_PICKED'; mode: 'single' | 'pick_data'; item: PickedElementInfo }
  | { type: 'PICKER_AUTO_MAPPED'; selector: string; values: string[]; headerHint?: string }
  | { type: 'PICKER_CANCELLED' }
  | { type: 'PICKER_ERROR'; error: string }
  | { type: 'RECORDER_EVENT'; draft: RecordedStepDraft }
  | { type: 'RECORDER_STOP_FROM_PAGE' };
