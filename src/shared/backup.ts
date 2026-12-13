import { detectScenarioCredentials, type CredentialFinding } from './credential-scan';
import { normalizeGrid } from './dataset-io';
import { validateScenarioFile } from './schema';
import {
  clampBottomPanelHeight,
  deleteDataset,
  deleteScenario,
  getDataset,
  getScenario,
  getUiPrefs,
  isThemeId,
  listDatasetIndex,
  listScenarioIndex,
  sanitizeFavoriteActions,
  saveDataset,
  saveScenario,
  saveUiPrefs,
} from './storage';
import type { DatasetModel, ScenarioFile, UiPrefs } from './types';

export interface FullBackupFile {
  format: 'full-auto-backup';
  schemaVersion: 1;
  exportedAt: string;
  appVersion: string;
  scenarios: ScenarioFile[];
  datasets: DatasetModel[];
  uiPrefs?: Partial<UiPrefs>;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function exportAllDataToBackup(appVersion: string): Promise<FullBackupFile> {
  const [scenarioIdx, datasetIdx, uiPrefs] = await Promise.all([
    listScenarioIndex(),
    listDatasetIndex(),
    getUiPrefs(),
  ]);

  const scenarios: ScenarioFile[] = [];
  for (const entry of scenarioIdx) {
    const s = await getScenario(entry.id);
    if (s) scenarios.push(s);
  }

  const datasets: DatasetModel[] = [];
  for (const entry of datasetIdx) {
    const ds = await getDataset(entry.id);
    if (ds) datasets.push(ds);
  }

  return {
    format: 'full-auto-backup',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    appVersion,
    scenarios,
    datasets,
    uiPrefs: {
      theme: uiPrefs.theme,
      favoriteActions: uiPrefs.favoriteActions,
      bottomPanelHeight: uiPrefs.bottomPanelHeight,
      bottomPanelCollapsed: uiPrefs.bottomPanelCollapsed,
    },
  };
}

export function detectBackupCredentials(
  backup: FullBackupFile
): Array<{ scenarioName: string; finding: CredentialFinding }> {
  const hits: Array<{ scenarioName: string; finding: CredentialFinding }> = [];
  for (const scenario of backup.scenarios) {
    for (const finding of detectScenarioCredentials(scenario)) {
      hits.push({ scenarioName: scenario.name, finding });
    }
  }
  return hits;
}

export function validateBackupFile(
  raw: unknown
): { ok: true; backup: FullBackupFile } | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'File backup tidak valid: harus berupa objek JSON.' };
  }
  if (raw.format !== 'full-auto-backup') {
    return { ok: false, error: 'Format file bukan backup Full Auto (format !== "full-auto-backup").' };
  }
  if (raw.schemaVersion !== 1) {
    return { ok: false, error: `Versi skema backup tidak didukung (${String(raw.schemaVersion)}).` };
  }
  if (!Array.isArray(raw.scenarios)) {
    return { ok: false, error: 'Field "scenarios" pada backup wajib berupa array.' };
  }
  if (!Array.isArray(raw.datasets)) {
    return { ok: false, error: 'Field "datasets" pada backup wajib berupa array.' };
  }

  const scenarios: ScenarioFile[] = [];
  for (let i = 0; i < raw.scenarios.length; i++) {
    const res = validateScenarioFile(raw.scenarios[i]);
    if (!res.ok) {
      return { ok: false, error: `Skenario backup #${i + 1} tidak valid: ${res.error}` };
    }
    scenarios.push(res.scenario);
  }

  const datasets: DatasetModel[] = [];
  for (let i = 0; i < raw.datasets.length; i++) {
    const item = raw.datasets[i];
    if (!isPlainObject(item)) {
      return { ok: false, error: `Dataset backup #${i + 1} bukan objek valid.` };
    }
    if (typeof item.id !== 'string' || !item.id.trim()) {
      return { ok: false, error: `Dataset backup #${i + 1} tidak memiliki "id" valid.` };
    }
    if (typeof item.name !== 'string' || !item.name.trim()) {
      return { ok: false, error: `Dataset backup #${i + 1} tidak memiliki "name" valid.` };
    }
    if (!Array.isArray(item.rows)) {
      return { ok: false, error: `Dataset backup #${i + 1} wajib memiliki "rows" berupa array.` };
    }
    const rawRows = item.rows.map((r) =>
      Array.isArray(r) ? r.map((c) => String(c ?? '')) : []
    );
    const colCount = Math.max(
      1,
      rawRows.reduce((max, r) => Math.max(max, r.length), 0)
    );
    const rows = rawRows.length > 0 ? normalizeGrid(rawRows, colCount) : [];

    datasets.push({
      id: item.id.trim(),
      name: item.name.trim(),
      hasHeader: typeof item.hasHeader === 'boolean' ? item.hasHeader : true,
      rows,
      updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : new Date().toISOString(),
    });
  }

  let uiPrefs: Partial<UiPrefs> | undefined;
  if (isPlainObject(raw.uiPrefs)) {
    const sanitized: Partial<UiPrefs> = {};
    if (isThemeId(raw.uiPrefs.theme)) sanitized.theme = raw.uiPrefs.theme;
    if (raw.uiPrefs.favoriteActions !== undefined) {
      sanitized.favoriteActions = sanitizeFavoriteActions(raw.uiPrefs.favoriteActions);
    }
    if (typeof raw.uiPrefs.bottomPanelHeight === 'number') {
      sanitized.bottomPanelHeight = clampBottomPanelHeight(raw.uiPrefs.bottomPanelHeight);
    }
    if (typeof raw.uiPrefs.bottomPanelCollapsed === 'boolean') {
      sanitized.bottomPanelCollapsed = raw.uiPrefs.bottomPanelCollapsed;
    }
    if (Object.keys(sanitized).length > 0) uiPrefs = sanitized;
  }

  return {
    ok: true,
    backup: {
      format: 'full-auto-backup',
      schemaVersion: 1,
      exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : new Date().toISOString(),
      appVersion: typeof raw.appVersion === 'string' ? raw.appVersion : '1.0.0',
      scenarios,
      datasets,
      uiPrefs,
    },
  };
}

export async function restoreBackupData(
  backup: FullBackupFile,
  mode: 'merge' | 'replace'
): Promise<{ scenariosRestored: number; datasetsRestored: number }> {
  if (mode === 'replace') {
    const [existingScenarios, existingDatasets] = await Promise.all([
      listScenarioIndex(),
      listDatasetIndex(),
    ]);
    for (const s of existingScenarios) {
      await deleteScenario(s.id);
    }
    for (const d of existingDatasets) {
      await deleteDataset(d.id);
    }
  }

  for (const ds of backup.datasets) {
    await saveDataset(ds);
  }
  for (const sc of backup.scenarios) {
    await saveScenario(sc);
  }

  if (backup.uiPrefs) {
    const patch: Partial<UiPrefs> = {};
    if (backup.uiPrefs.theme) patch.theme = backup.uiPrefs.theme;
    if (backup.uiPrefs.favoriteActions !== undefined) {
      patch.favoriteActions = backup.uiPrefs.favoriteActions;
    }
    if (typeof backup.uiPrefs.bottomPanelHeight === 'number') {
      patch.bottomPanelHeight = backup.uiPrefs.bottomPanelHeight;
    }
    if (typeof backup.uiPrefs.bottomPanelCollapsed === 'boolean') {
      patch.bottomPanelCollapsed = backup.uiPrefs.bottomPanelCollapsed;
    }
    if (Object.keys(patch).length > 0) {
      await saveUiPrefs(patch);
    }
  }

  return {
    scenariosRestored: backup.scenarios.length,
    datasetsRestored: backup.datasets.length,
  };
}
