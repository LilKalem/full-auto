import { isPhase1Action } from './actions';
import type {
  FolderItem,
  Phase1ActionType,
  ScenarioFile,
  ScenarioSettings,
  StepAdvancedOptions,
  StepItem,
} from './types';

export const DEFAULT_SCENARIO_SETTINGS: ScenarioSettings = {
  defaultStepDelayMs: 300,
  defaultTimeoutMs: 30000,
  stopOnError: true,
  showOverlayOnRun: false,
  overlayOpacity: 0.75,
  overlayMessage: 'Otomasi sedang berjalan...',
};

export function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createEmptyScenario(name = 'Skenario Baru'): ScenarioFile {
  const now = new Date().toISOString();
  return {
    schemaVersion: 1,
    id: createId(),
    name,
    createdAt: now,
    updatedAt: now,
    settings: { ...DEFAULT_SCENARIO_SETTINGS },
    folders: [],
    steps: [],
  };
}

export function createFolder(
  name: string,
  order = 0,
  isSubroutine = false
): FolderItem {
  return {
    id: createId(),
    name: name.trim() || 'Folder Baru',
    enabled: true,
    collapsed: false,
    isSubroutine,
    order,
  };
}

export function createStep(input: {
  action: Phase1ActionType;
  param: string;
  extra?: string;
  label?: string;
  folderId?: string | null;
  order?: number;
  enabled?: boolean;
  options?: StepAdvancedOptions;
}): StepItem {
  return {
    id: createId(),
    folderId: input.folderId ?? null,
    order: input.order ?? 0,
    enabled: input.enabled ?? true,
    action: input.action,
    label: input.label?.trim() || undefined,
    param: input.param,
    extra: input.extra !== undefined && input.extra !== '' ? input.extra : undefined,
    options: input.options,
  };
}

export function exportScenarioJson(scenario: ScenarioFile): string {
  return JSON.stringify(scenario, null, 2);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeNumber(value: unknown, fallback: number, min = 0): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min
    ? value
    : fallback;
}

function sanitizeSettings(raw: unknown): ScenarioSettings {
  if (!isPlainObject(raw)) {
    return { ...DEFAULT_SCENARIO_SETTINGS };
  }
  return {
    defaultStepDelayMs: sanitizeNumber(
      raw.defaultStepDelayMs,
      DEFAULT_SCENARIO_SETTINGS.defaultStepDelayMs
    ),
    defaultTimeoutMs: sanitizeNumber(
      raw.defaultTimeoutMs,
      DEFAULT_SCENARIO_SETTINGS.defaultTimeoutMs,
      100
    ),
    stopOnError:
      typeof raw.stopOnError === 'boolean'
        ? raw.stopOnError
        : DEFAULT_SCENARIO_SETTINGS.stopOnError,
    showOverlayOnRun:
      typeof raw.showOverlayOnRun === 'boolean'
        ? raw.showOverlayOnRun
        : DEFAULT_SCENARIO_SETTINGS.showOverlayOnRun,
    overlayOpacity: Math.min(
      0.95,
      Math.max(
        0.1,
        typeof raw.overlayOpacity === 'number' && Number.isFinite(raw.overlayOpacity)
          ? raw.overlayOpacity
          : DEFAULT_SCENARIO_SETTINGS.overlayOpacity
      )
    ),
    overlayMessage:
      typeof raw.overlayMessage === 'string'
        ? raw.overlayMessage
        : DEFAULT_SCENARIO_SETTINGS.overlayMessage,
  };
}

function sanitizeOptions(raw: unknown): StepAdvancedOptions | undefined {
  if (!isPlainObject(raw)) return undefined;
  const opts: StepAdvancedOptions = {};
  if (typeof raw.condition === 'string' && raw.condition.trim()) {
    opts.condition = raw.condition.trim();
  }
  if (typeof raw.retryCount === 'number' && Number.isFinite(raw.retryCount) && raw.retryCount >= 0) {
    opts.retryCount = Math.floor(raw.retryCount);
  }
  if (typeof raw.retryDelayMs === 'number' && Number.isFinite(raw.retryDelayMs) && raw.retryDelayMs >= 0) {
    opts.retryDelayMs = Math.floor(raw.retryDelayMs);
  }
  if (typeof raw.timeoutMs === 'number' && Number.isFinite(raw.timeoutMs) && raw.timeoutMs > 0) {
    opts.timeoutMs = Math.floor(raw.timeoutMs);
  }
  if (typeof raw.delayAfterMs === 'number' && Number.isFinite(raw.delayAfterMs) && raw.delayAfterMs >= 0) {
    opts.delayAfterMs = Math.floor(raw.delayAfterMs);
  }
  if (typeof raw.continueOnError === 'boolean') {
    opts.continueOnError = raw.continueOnError;
  }
  if (typeof raw.iframeSelector === 'string' && raw.iframeSelector.trim()) {
    opts.iframeSelector = raw.iframeSelector.trim();
  }
  return Object.keys(opts).length > 0 ? opts : undefined;
}

export function validateScenarioFile(
  raw: unknown
): { ok: true; scenario: ScenarioFile } | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'Format JSON tidak valid: harus berupa objek skenario.' };
  }

  if (raw.schemaVersion !== 1) {
    return {
      ok: false,
      error: `Versi skema tidak didukung (${String(raw.schemaVersion)}). Harus schemaVersion: 1.`,
    };
  }

  if (typeof raw.name !== 'string' || !raw.name.trim()) {
    return { ok: false, error: 'Field "name" wajib berupa teks non-kosong.' };
  }

  if (!Array.isArray(raw.steps)) {
    return { ok: false, error: 'Field "steps" wajib berupa array.' };
  }

  const folders: FolderItem[] = [];
  if (raw.folders !== undefined) {
    if (!Array.isArray(raw.folders)) {
      return { ok: false, error: 'Field "folders" harus berupa array.' };
    }
    for (let i = 0; i < raw.folders.length; i++) {
      const f = raw.folders[i];
      if (!isPlainObject(f) || typeof f.id !== 'string' || typeof f.name !== 'string') {
        return { ok: false, error: `Folder pada indeks ${i} tidak valid.` };
      }
      folders.push({
        id: f.id,
        name: f.name,
        enabled: typeof f.enabled === 'boolean' ? f.enabled : true,
        collapsed: typeof f.collapsed === 'boolean' ? f.collapsed : false,
        isSubroutine: typeof f.isSubroutine === 'boolean' ? f.isSubroutine : false,
        color: typeof f.color === 'string' ? f.color : undefined,
        order: typeof f.order === 'number' && Number.isFinite(f.order) ? f.order : i,
      });
    }
  }

  const steps: StepItem[] = [];
  for (let i = 0; i < raw.steps.length; i++) {
    const s = raw.steps[i];
    if (!isPlainObject(s)) {
      return { ok: false, error: `Step #${i + 1} bukan objek yang valid.` };
    }
    if (!isPhase1Action(s.action)) {
      return {
        ok: false,
        error: `Step #${i + 1} memakai aksi yang tidak didukung: "${String(s.action)}".`,
      };
    }
    if (typeof s.param !== 'string') {
      return { ok: false, error: `Step #${i + 1} wajib memiliki field "param" bertipe string.` };
    }
    steps.push({
      id: typeof s.id === 'string' && s.id.trim() ? s.id : createId(),
      folderId: typeof s.folderId === 'string' ? s.folderId : null,
      order: typeof s.order === 'number' && Number.isFinite(s.order) ? s.order : i,
      enabled: typeof s.enabled === 'boolean' ? s.enabled : true,
      action: s.action,
      label: typeof s.label === 'string' && s.label.trim() ? s.label.trim() : undefined,
      param: s.param,
      extra: typeof s.extra === 'string' && s.extra !== '' ? s.extra : undefined,
      options: sanitizeOptions(s.options),
    });
  }

  const now = new Date().toISOString();
  return {
    ok: true,
    scenario: {
      schemaVersion: 1,
      id: typeof raw.id === 'string' && raw.id.trim() ? raw.id : createId(),
      name: raw.name.trim(),
      description: typeof raw.description === 'string' ? raw.description : undefined,
      createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : now,
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : now,
      settings: sanitizeSettings(raw.settings),
      folders,
      steps,
      datasetId: typeof raw.datasetId === 'string' ? raw.datasetId : undefined,
    },
  };
}
