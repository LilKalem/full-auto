import { isSupportedAction } from './actions';
import type {
  ActionType,
  DatasetIndexEntry,
  DatasetModel,
  McpBridgeConfig,
  ScenarioFile,
  ScenarioIndexEntry,
  ThemeId,
  UiPrefs,
} from './types';

const SCENARIOS_INDEX_KEY = 'scenarios_index';
const DATASETS_INDEX_KEY = 'datasets_index';
const UI_PREFS_KEY = 'ui_prefs';
const MCP_CONFIG_KEY = 'mcp_bridge_config';
const scenarioKey = (id: string) => `scenario:${id}`;
const datasetKey = (id: string) => `dataset:${id}`;

export async function listScenarioIndex(): Promise<ScenarioIndexEntry[]> {
  const result = await chrome.storage.local.get(SCENARIOS_INDEX_KEY);
  const raw = result[SCENARIOS_INDEX_KEY];
  return Array.isArray(raw) ? (raw as ScenarioIndexEntry[]) : [];
}

export async function getScenario(id: string): Promise<ScenarioFile | null> {
  const key = scenarioKey(id);
  const result = await chrome.storage.local.get(key);
  const raw = result[key];
  return raw ? (raw as ScenarioFile) : null;
}

export async function saveScenario(scenario: ScenarioFile): Promise<ScenarioFile> {
  const updated: ScenarioFile = {
    ...scenario,
    updatedAt: new Date().toISOString(),
  };

  const index = await listScenarioIndex();
  const entry: ScenarioIndexEntry = {
    id: updated.id,
    name: updated.name,
    stepCount: updated.steps.length,
    updatedAt: updated.updatedAt,
  };

  const nextIndex = [entry, ...index.filter((item) => item.id !== updated.id)];

  await chrome.storage.local.set({
    [scenarioKey(updated.id)]: updated,
    [SCENARIOS_INDEX_KEY]: nextIndex,
  });

  return updated;
}

export async function deleteScenario(id: string): Promise<void> {
  const index = await listScenarioIndex();
  const nextIndex = index.filter((item) => item.id !== id);
  await chrome.storage.local.remove(scenarioKey(id));
  await chrome.storage.local.set({ [SCENARIOS_INDEX_KEY]: nextIndex });
}

export async function listDatasetIndex(): Promise<DatasetIndexEntry[]> {
  const result = await chrome.storage.local.get(DATASETS_INDEX_KEY);
  const raw = result[DATASETS_INDEX_KEY];
  return Array.isArray(raw) ? (raw as DatasetIndexEntry[]) : [];
}

export async function getDataset(id: string): Promise<DatasetModel | null> {
  const key = datasetKey(id);
  const result = await chrome.storage.local.get(key);
  const raw = result[key];
  return raw ? (raw as DatasetModel) : null;
}

export async function saveDataset(dataset: DatasetModel): Promise<DatasetModel> {
  const colCount = dataset.rows.reduce((max, row) => Math.max(max, row.length), 0);
  const updated: DatasetModel = {
    ...dataset,
    updatedAt: new Date().toISOString(),
  };

  const index = await listDatasetIndex();
  const entry: DatasetIndexEntry = {
    id: updated.id,
    name: updated.name,
    rowCount: updated.rows.length,
    colCount,
    updatedAt: updated.updatedAt,
  };

  const nextIndex = [entry, ...index.filter((item) => item.id !== updated.id)];

  await chrome.storage.local.set({
    [datasetKey(updated.id)]: updated,
    [DATASETS_INDEX_KEY]: nextIndex,
  });

  return updated;
}

export async function deleteDataset(id: string): Promise<void> {
  const index = await listDatasetIndex();
  const nextIndex = index.filter((item) => item.id !== id);
  await chrome.storage.local.remove(datasetKey(id));
  await chrome.storage.local.set({ [DATASETS_INDEX_KEY]: nextIndex });
}

export const DEFAULT_BOTTOM_PANEL_HEIGHT = 195;
export const BOTTOM_PANEL_COLLAPSE_THRESHOLD = 65;
export const BOTTOM_PANEL_COLLAPSE_MARGIN = 24;

export function clampBottomPanelHeight(height: number, viewportHeight?: number): number {
  const maxH = viewportHeight ? Math.max(160, Math.floor(viewportHeight * 0.7)) : 600;
  if (!Number.isFinite(height)) return DEFAULT_BOTTOM_PANEL_HEIGHT;
  return Math.min(maxH, Math.max(90, Math.round(height)));
}

export function clampBottomPanelDragHeight(
  height: number,
  collapsedHeight: number,
  viewportHeight?: number
): number {
  const minH = Math.max(32, Math.round(collapsedHeight));
  const maxH = viewportHeight ? Math.max(160, Math.floor(viewportHeight * 0.7)) : 600;
  if (!Number.isFinite(height)) return Math.max(minH, DEFAULT_BOTTOM_PANEL_HEIGHT);
  return Math.min(maxH, Math.max(minH, Math.round(height)));
}

export function resolveBottomPanelDragRelease(
  finalHeight: number,
  collapsedHeight: number,
  viewportHeight?: number
): { collapsed: boolean; height?: number } {
  const minH = Math.max(32, Math.round(collapsedHeight));
  if (!Number.isFinite(finalHeight) || finalHeight <= minH + BOTTOM_PANEL_COLLAPSE_MARGIN) {
    return { collapsed: true };
  }
  return {
    collapsed: false,
    height: clampBottomPanelHeight(finalHeight, viewportHeight),
  };
}

export interface ThemePreset {
  id: ThemeId;
  name: string;
  description: string;
  swatches: [string, string, string];
}

export const THEME_PRESETS: readonly ThemePreset[] = [
  {
    id: 'slate',
    name: 'Dark Slate',
    description: 'Gelap netral dengan aksen hijau zamrud',
    swatches: ['#0f172a', '#1e293b', '#10b981'],
  },
  {
    id: 'emerald',
    name: 'Dark Emerald',
    description: 'Nuansa gelap kehijauan kontras lembut',
    swatches: ['#071714', '#102924', '#34d399'],
  },
  {
    id: 'midnight',
    name: 'Midnight Blue',
    description: 'Biru malam pekat dengan aksen biru langit',
    swatches: ['#090d1f', '#141d38', '#38bdf8'],
  },
  {
    id: 'light',
    name: 'Clean Light',
    description: 'Tema terang bersih untuk ruang kerja cerah',
    swatches: ['#f8fafc', '#ffffff', '#059669'],
  },
] as const;

export const DEFAULT_FAVORITE_ACTIONS: readonly ActionType[] = [
  'click',
  'type',
  'waitForElement',
  'navigate',
  'selectDropdown',
];

const THEME_ID_SET = new Set<ThemeId>(THEME_PRESETS.map((t) => t.id));

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && THEME_ID_SET.has(value as ThemeId);
}

export function sanitizeFavoriteActions(raw: unknown): ActionType[] {
  if (!Array.isArray(raw)) {
    return [...DEFAULT_FAVORITE_ACTIONS];
  }
  const seen = new Set<ActionType>();
  const out: ActionType[] = [];
  for (const item of raw) {
    if (isSupportedAction(item) && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

export async function getUiPrefs(): Promise<UiPrefs> {
  const result = await chrome.storage.local.get(UI_PREFS_KEY);
  const raw = result[UI_PREFS_KEY] as Partial<UiPrefs> | undefined;
  return {
    theme: isThemeId(raw?.theme) ? raw.theme : 'slate',
    favoriteActions: sanitizeFavoriteActions(raw?.favoriteActions),
    lastScenarioId: typeof raw?.lastScenarioId === 'string' ? raw.lastScenarioId : null,
    lastDatasetId: typeof raw?.lastDatasetId === 'string' ? raw.lastDatasetId : null,
    bottomPanelHeight:
      typeof raw?.bottomPanelHeight === 'number'
        ? clampBottomPanelHeight(raw.bottomPanelHeight)
        : DEFAULT_BOTTOM_PANEL_HEIGHT,
    bottomPanelCollapsed: Boolean(raw?.bottomPanelCollapsed),
  };
}

export async function saveUiPrefs(prefs: Partial<UiPrefs>): Promise<UiPrefs> {
  const current = await getUiPrefs();
  const next: UiPrefs = {
    ...current,
    ...prefs,
    theme: prefs.theme !== undefined ? (isThemeId(prefs.theme) ? prefs.theme : current.theme) : current.theme,
    favoriteActions:
      prefs.favoriteActions !== undefined
        ? sanitizeFavoriteActions(prefs.favoriteActions)
        : current.favoriteActions,
  };
  await chrome.storage.local.set({ [UI_PREFS_KEY]: next });
  return next;
}

export const DEFAULT_MCP_CONFIG: McpBridgeConfig = {
  enabled: false,
  port: 39393,
  token: '',
  enforcePrivacy: true,
};

export function sanitizeMcpPort(raw: unknown): number {
  const num = typeof raw === 'number' ? raw : Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(num)) return DEFAULT_MCP_CONFIG.port;
  const intPort = Math.floor(num);
  if (intPort < 1024 || intPort > 65535) return DEFAULT_MCP_CONFIG.port;
  return intPort;
}

export async function getMcpConfig(): Promise<McpBridgeConfig> {
  const result = await chrome.storage.local.get(MCP_CONFIG_KEY);
  const raw = result[MCP_CONFIG_KEY] as Partial<McpBridgeConfig> | undefined;
  return {
    enabled: Boolean(raw?.enabled),
    port: sanitizeMcpPort(raw?.port),
    token: typeof raw?.token === 'string' ? raw.token : '',
    enforcePrivacy: typeof raw?.enforcePrivacy === 'boolean' ? raw.enforcePrivacy : true,
  };
}

export async function saveMcpConfig(patch: Partial<McpBridgeConfig>): Promise<McpBridgeConfig> {
  const current = await getMcpConfig();
  const next: McpBridgeConfig = {
    enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : current.enabled,
    port: patch.port !== undefined ? sanitizeMcpPort(patch.port) : current.port,
    token: patch.token !== undefined ? String(patch.token).trim() : current.token,
    enforcePrivacy:
      patch.enforcePrivacy !== undefined ? Boolean(patch.enforcePrivacy) : current.enforcePrivacy,
  };
  await chrome.storage.local.set({ [MCP_CONFIG_KEY]: next });
  return next;
}
