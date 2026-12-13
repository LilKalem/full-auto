import { compileControlFlow } from '../background/compiler';
import { ACTION_META_MAP, isSupportedAction } from './actions';
import { parseCondition } from './condition';
import { detectScenarioCredentials, type CredentialFinding } from './credential-scan';
import { createId, validateScenarioFile } from './schema';
import { resolveCellAddress } from './template';
import type {
  ActionType,
  DatasetModel,
  DatasetTemplate,
  DatasetTemplateColumn,
  PreflightSelectorResult,
  PreflightSelectorTarget,
  RiskyStepFinding,
  ScenarioFile,
  StepItem,
  ValidationIssue,
} from './types';

export interface AiValidationReport {
  ok: boolean;
  inputFormat: 'bundle' | 'scenario' | 'invalid';
  scenario: ScenarioFile | null;
  datasetTemplate: DatasetTemplate | null;
  notes?: string;
  repairs: string[];
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  infos: ValidationIssue[];
  riskySteps: RiskyStepFinding[];
  credentialFindings: CredentialFinding[];
  preflightTargets: PreflightSelectorTarget[];
  preflightResults: PreflightSelectorResult[];
  preflightPageUrl?: string;
}

const RISKY_ACTIONS = new Set<ActionType>([
  'debug_evaluate',
  'debug_upload',
  'http_request',
  'debug_event',
]);

const NAV_OR_CLICK_ACTIONS = new Set<ActionType>([
  'navigate',
  'open_tab',
  'click',
  'click_by_text',
  'click_each',
  'click_open_new_tab',
  'click_cdp',
  'click_iframe',
  'switch_tab',
  'reload_tab',
]);

const DIRECT_SELECTOR_ACTIONS = new Set<ActionType>([
  'click',
  'click_each',
  'click_open_new_tab',
  'hover',
  'type',
  'click_cdp',
  'type_cdp',
  'debug_upload',
  'waitForElement',
  'wait_for_value_change',
]);

const PIPED_SELECTOR_ACTIONS = new Set<ActionType>([
  'selectDropdown',
  'getVariable',
  'collectData',
]);

const IFRAME_ACTIONS = new Set<ActionType>([
  'click_iframe',
  'type_iframe',
  'waitForElement_iframe',
]);

const PLACEHOLDER_RE = /\{\{([^{}]+)\}\}/g;
const FORBIDDEN_URL_SCHEMES_RE =
  /^(?:javascript|data|vbscript|file|chrome|edge|about|chrome-extension):/i;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validateHttpUrlValue(raw: string): { ok: true } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: 'URL tidak boleh kosong.' };
  if (FORBIDDEN_URL_SCHEMES_RE.test(trimmed)) {
    return { ok: false, error: `Skema URL "${trimmed.split(':')[0]}:" tidak diizinkan.` };
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, error: `Protokol URL "${parsed.protocol}" tidak didukung.` };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: `Format URL tidak valid: "${trimmed}".` };
  }
}

function findOutermostJsonObject(text: string): string | null {
  const start = text.indexOf('{');
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return text.slice(start, i + 1);
      }
    }
  }
  return null;
}

export function extractJsonFromAiOutput(
  rawText: string
): { ok: true; jsonText: string; parsed: unknown; repairs: string[] } | { ok: false; error: string } {
  const cleaned = rawText.replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    return { ok: false, error: 'Teks JSON masih kosong.' };
  }

  // 1. Direct JSON parse
  try {
    return { ok: true, jsonText: cleaned, parsed: JSON.parse(cleaned), repairs: [] };
  } catch {
    // Try safe extractions below
  }

  // 2. Markdown ```json ... ``` fence
  const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(cleaned);
  if (fenceMatch?.[1]) {
    const fenced = fenceMatch[1].trim();
    try {
      return {
        ok: true,
        jsonText: fenced,
        parsed: JSON.parse(fenced),
        repairs: ['Kode JSON diekstrak dari blok markdown ```json.'],
      };
    } catch {
      // Fall through to balanced-brace extraction
    }
  }

  // 3. Outermost balanced { ... }
  const extracted = findOutermostJsonObject(cleaned);
  if (extracted) {
    try {
      return {
        ok: true,
        jsonText: extracted,
        parsed: JSON.parse(extracted),
        repairs: ['Teks penjelasan di luar objek JSON dibersihkan otomatis.'],
      };
    } catch (err) {
      return {
        ok: false,
        error: `JSON tidak valid: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  try {
    JSON.parse(cleaned);
  } catch (err) {
    return {
      ok: false,
      error: `JSON tidak valid: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  return { ok: false, error: 'Format JSON tidak dapat dikenali.' };
}

export function validateDatasetTemplate(
  raw: unknown
):
  | { ok: true; template: DatasetTemplate; repairs: string[]; warnings: ValidationIssue[] }
  | { ok: false; errors: ValidationIssue[] } {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const repairs: string[] = [];

  if (!isPlainObject(raw)) {
    return {
      ok: false,
      errors: [
        {
          severity: 'error',
          code: 'INVALID_DATASET_TEMPLATE',
          field: 'datasetTemplate',
          message: 'datasetTemplate harus berupa objek.',
        },
      ],
    };
  }

  if (!Array.isArray(raw.columns) || raw.columns.length === 0) {
    return {
      ok: false,
      errors: [
        {
          severity: 'error',
          code: 'EMPTY_TEMPLATE_COLUMNS',
          field: 'datasetTemplate.columns',
          message: 'datasetTemplate.columns wajib berupa array non-kosong.',
        },
      ],
    };
  }

  let name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : '';
  if (!name) {
    name = 'Dataset Template AI';
    repairs.push('Nama datasetTemplate kosong — diisi default "Dataset Template AI".');
  }

  let hasHeader = true;
  if (typeof raw.hasHeader === 'boolean') {
    hasHeader = raw.hasHeader;
  } else if (raw.hasHeader !== undefined) {
    repairs.push('datasetTemplate.hasHeader bukan boolean — diset ke true.');
  } else {
    repairs.push('datasetTemplate.hasHeader tidak diisi — diset default true.');
  }

  const columns: DatasetTemplateColumn[] = [];
  const seenNames = new Set<string>();

  for (let i = 0; i < raw.columns.length; i++) {
    const colRaw = raw.columns[i];
    if (typeof colRaw === 'string') {
      const colName = colRaw.trim();
      if (!colName) {
        errors.push({
          severity: 'error',
          code: 'EMPTY_COLUMN_NAME',
          field: `datasetTemplate.columns[${i}]`,
          message: `Nama kolom ke-${i + 1} kosong.`,
        });
        continue;
      }
      const key = colName.toLowerCase();
      if (seenNames.has(key)) {
        errors.push({
          severity: 'error',
          code: 'DUPLICATE_COLUMN_NAME',
          field: `datasetTemplate.columns[${i}]`,
          message: `Nama kolom duplikat: "${colName}".`,
        });
        continue;
      }
      seenNames.add(key);
      columns.push({ name: colName, direction: 'input', required: true });
      repairs.push(`Kolom "${colName}" dikonversi otomatis ke format objek input.`);
      continue;
    }

    if (!isPlainObject(colRaw) || typeof colRaw.name !== 'string' || !colRaw.name.trim()) {
      errors.push({
        severity: 'error',
        code: 'INVALID_COLUMN_DEF',
        field: `datasetTemplate.columns[${i}]`,
        message: `Definisi kolom ke-${i + 1} tidak valid (wajib memiliki "name").`,
      });
      continue;
    }

    const colName = colRaw.name.trim();
    const key = colName.toLowerCase();
    if (seenNames.has(key)) {
      errors.push({
        severity: 'error',
        code: 'DUPLICATE_COLUMN_NAME',
        field: `datasetTemplate.columns[${i}]`,
        message: `Nama kolom duplikat: "${colName}".`,
      });
      continue;
    }
    seenNames.add(key);

    const direction: 'input' | 'output' =
      colRaw.direction === 'output' ? 'output' : 'input';
    if (colRaw.direction !== undefined && colRaw.direction !== 'input' && colRaw.direction !== 'output') {
      warnings.push({
        severity: 'warning',
        code: 'UNKNOWN_COLUMN_DIRECTION',
        field: `datasetTemplate.columns[${i}]`,
        message: `Arah kolom "${colName}" (${String(colRaw.direction)}) tidak dikenal; diperlakukan sebagai "input".`,
      });
    }

    columns.push({
      name: colName,
      direction,
      required: typeof colRaw.required === 'boolean' ? colRaw.required : direction === 'input',
      description: typeof colRaw.description === 'string' ? colRaw.description.trim() : undefined,
      example:
        colRaw.example === undefined || colRaw.example === null
          ? undefined
          : String(colRaw.example),
    });
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  let sampleRows: string[][] = [];
  if (Array.isArray(raw.sampleRows)) {
    let adjustedLength = false;
    for (const rowRaw of raw.sampleRows) {
      if (!Array.isArray(rowRaw)) continue;
      const converted = rowRaw.map((cell) =>
        cell === null || cell === undefined ? '' : String(cell)
      );
      if (converted.length !== columns.length) {
        adjustedLength = true;
      }
      while (converted.length < columns.length) converted.push('');
      if (converted.length > columns.length) converted.length = columns.length;
      sampleRows.push(converted);
    }
    if (adjustedLength) {
      repairs.push('Panjang baris sampleRows disesuaikan dengan jumlah kolom.');
    }
  }

  if (sampleRows.length === 0) {
    sampleRows = [columns.map((c) => c.example ?? '')];
  }

  return {
    ok: true,
    template: { name, hasHeader, columns, sampleRows },
    repairs,
    warnings,
  };
}

export function buildDatasetModelFromTemplate(template: DatasetTemplate): DatasetModel {
  const colCount = Math.max(1, template.columns.length);
  const rows: string[][] = [];
  if (template.hasHeader) {
    rows.push(template.columns.map((c) => c.name));
  }
  const sourceSamples =
    template.sampleRows && template.sampleRows.length > 0
      ? template.sampleRows
      : [template.columns.map((c) => c.example ?? '')];

  for (const row of sourceSamples) {
    const normalized = row.slice(0, colCount).map((cell) => String(cell ?? ''));
    while (normalized.length < colCount) normalized.push('');
    rows.push(normalized);
  }

  return {
    id: createId(),
    name: template.name,
    hasHeader: template.hasHeader,
    rows,
    updatedAt: new Date().toISOString(),
  };
}

function getRootRunnableSteps(scenario: ScenarioFile): StepItem[] {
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

function checkConditionExpression(
  expr: string,
  stepIndex: number,
  stepId: string,
  field: string,
  errors: ValidationIssue[]
): void {
  const trimmed = expr.trim();
  if (!trimmed) return;
  const sanitized = trimmed.replace(PLACEHOLDER_RE, 'placeholder');
  if (sanitized.includes('&&') || sanitized.includes('||')) {
    errors.push({
      severity: 'error',
      code: 'UNSUPPORTED_BOOL_OP',
      stepIndex,
      stepId,
      field,
      message: `Step #${stepIndex + 1}: ekspresi kondisi memakai operator yang tidak didukung ("&&" / "||"): "${trimmed}".`,
      suggestion: 'Full Auto tidak mendukung && atau ||; pecah menjadi blok if_start bersarang.',
    });
    return;
  }
  if (!parseCondition(sanitized)) {
    errors.push({
      severity: 'error',
      code: 'INVALID_CONDITION',
      stepIndex,
      stepId,
      field,
      message: `Step #${stepIndex + 1}: sintaks kondisi tidak valid: "${trimmed}".`,
      suggestion: 'Gunakan format: exists #sel | not_exists #sel | visible #sel | text #sel == val | value #sel contains val | var nama == val | url contains kata.',
    });
  }
}

function isSimpleVarName(value: string): boolean {
  return /^[A-Za-z_][\w-]*$/.test(value);
}

function looksLikeValidJsonWithPlaceholders(raw: string): boolean {
  try {
    JSON.parse(raw);
    return true;
  } catch {
    // Allow unquoted/quoted placeholders substituted with harmless string
    try {
      const replaced = raw.replace(PLACEHOLDER_RE, 'x');
      JSON.parse(replaced);
      return true;
    } catch {
      return false;
    }
  }
}

function extractPreflightTarget(
  step: StepItem,
  stepIndex: number,
  afterNavigationOrClick: boolean
): PreflightSelectorTarget | null {
  const param = step.param.trim();
  if (!param || param.includes('{{')) return null;

  if (step.action === 'click_by_text') {
    return {
      stepIndex,
      stepId: step.id,
      action: step.action,
      rawTarget: param,
      selector: param,
      kind: 'text',
      afterNavigationOrClick,
    };
  }

  if (IFRAME_ACTIONS.has(step.action)) {
    return {
      stepIndex,
      stepId: step.id,
      action: step.action,
      rawTarget: param,
      selector: param,
      kind: 'iframe',
      afterNavigationOrClick,
    };
  }

  if (DIRECT_SELECTOR_ACTIONS.has(step.action)) {
    return {
      stepIndex,
      stepId: step.id,
      action: step.action,
      rawTarget: param,
      selector: param,
      kind: 'selector',
      afterNavigationOrClick,
    };
  }

  if (PIPED_SELECTOR_ACTIONS.has(step.action)) {
    const sel = param.split('|')[0]?.trim() ?? '';
    if (!sel || sel.includes('{{')) return null;
    return {
      stepIndex,
      stepId: step.id,
      action: step.action,
      rawTarget: param,
      selector: sel,
      kind: 'selector',
      afterNavigationOrClick,
    };
  }

  if (step.action === 'scroll' && param.includes('|')) {
    const sel = param.split('|')[0]?.trim() ?? '';
    if (!sel || sel.includes('{{')) return null;
    return {
      stepIndex,
      stepId: step.id,
      action: step.action,
      rawTarget: param,
      selector: sel,
      kind: 'selector',
      afterNavigationOrClick,
    };
  }

  if (step.action === 'download_file' && !/^https?:\/\//i.test(param)) {
    return {
      stepIndex,
      stepId: step.id,
      action: step.action,
      rawTarget: param,
      selector: param,
      kind: 'selector',
      afterNavigationOrClick,
    };
  }

  return null;
}

function emptyInvalidReport(
  errorMsg: string,
  repairs: string[] = []
): AiValidationReport {
  return {
    ok: false,
    inputFormat: 'invalid',
    scenario: null,
    datasetTemplate: null,
    repairs,
    errors: [
      {
        severity: 'error',
        code: 'PARSE_ERROR',
        message: errorMsg,
      },
    ],
    warnings: [],
    infos: [],
    riskySteps: [],
    credentialFindings: [],
    preflightTargets: [],
    preflightResults: [],
  };
}

export function validateAiScenarioInput(
  rawText: string,
  context?: { activeDataset?: DatasetModel | null }
): AiValidationReport {
  const extracted = extractJsonFromAiOutput(rawText);
  if (!extracted.ok) {
    return emptyInvalidReport(extracted.error);
  }

  const repairs = [...extracted.repairs];
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const infos: ValidationIssue[] = [];

  if (!isPlainObject(extracted.parsed)) {
    return emptyInvalidReport('JSON harus berupa objek skenario atau bundel AI.', repairs);
  }

  const root = extracted.parsed;
  const isBundle = isPlainObject(root.scenario);
  const inputFormat: 'bundle' | 'scenario' = isBundle ? 'bundle' : 'scenario';
  const notes = isBundle && typeof root.notes === 'string' && root.notes.trim()
    ? root.notes.trim()
    : undefined;

  let datasetTemplate: DatasetTemplate | null = null;
  if (isBundle && root.datasetTemplate !== undefined && root.datasetTemplate !== null) {
    const tmplRes = validateDatasetTemplate(root.datasetTemplate);
    if (!tmplRes.ok) {
      errors.push(...tmplRes.errors);
    } else {
      datasetTemplate = tmplRes.template;
      repairs.push(...tmplRes.repairs);
      warnings.push(...tmplRes.warnings);
    }
  }

  const rawScenarioCandidate: Record<string, unknown> = isBundle
    ? { ...(root.scenario as Record<string, unknown>) }
    : { ...root };
  if (rawScenarioCandidate.schemaVersion === undefined) {
    rawScenarioCandidate.schemaVersion = 1;
    repairs.push('schemaVersion tidak diisi — ditambahkan otomatis (1).');
  }
  if (rawScenarioCandidate.folders === undefined) {
    rawScenarioCandidate.folders = [];
  }

  if (Array.isArray(rawScenarioCandidate.steps)) {
    rawScenarioCandidate.steps = rawScenarioCandidate.steps.map(
      (rawStep: unknown, idx: number) => {
      if (!isPlainObject(rawStep)) return rawStep;
      const step = { ...rawStep };
      if (typeof step.action === 'string') {
        const trimmedAction = step.action.trim();
        if (trimmedAction !== step.action) {
          step.action = trimmedAction;
          repairs.push(`Step #${idx + 1}: spasi pada nama aksi dirapikan.`);
        }
      }
      const actionMeta =
        typeof step.action === 'string' && isSupportedAction(step.action)
          ? ACTION_META_MAP.get(step.action)
          : undefined;

      if (
        (step.param === undefined || step.param === null) &&
        actionMeta?.paramOptional
      ) {
        step.param = '';
        repairs.push(`Step #${idx + 1} (${step.action}): param opsional diisi "".`);
      } else if (typeof step.param === 'number' || typeof step.param === 'boolean') {
        step.param = String(step.param);
        repairs.push(`Step #${idx + 1}: param dikonversi ke string.`);
      }

      if (typeof step.extra === 'number' || typeof step.extra === 'boolean') {
        step.extra = String(step.extra);
        repairs.push(`Step #${idx + 1}: extra dikonversi ke string.`);
      } else if (
        isPlainObject(step.extra) &&
        (step.action === 'http_request' || step.action === 'debug_event')
      ) {
        step.extra = JSON.stringify(step.extra);
        repairs.push(`Step #${idx + 1} (${step.action}): objek extra diserialisasi ke JSON string.`);
      }

      return step;
    });
  }

  const schemaCheck = validateScenarioFile(rawScenarioCandidate);
  if (!schemaCheck.ok) {
    errors.push({
      severity: 'error',
      code: 'SCHEMA_ERROR',
      message: schemaCheck.error,
    });
    return {
      ok: false,
      inputFormat,
      scenario: null,
      datasetTemplate,
      notes,
      repairs,
      errors,
      warnings,
      infos,
      riskySteps: [],
      credentialFindings: [],
      preflightTargets: [],
      preflightResults: [],
    };
  }

  const scenario = schemaCheck.scenario;
  const sortedSteps = scenario.steps.slice().sort((a, b) => a.order - b.order);
  const stepIndexMap = new Map<string, number>();
  sortedSteps.forEach((s, i) => stepIndexMap.set(s.id, i));
  const folderMap = new Map(scenario.folders.map((f) => [f.id, f]));

  // 1. Control flow balance (root runnable steps + each folder)
  const rootSteps = getRootRunnableSteps(scenario);
  const rootCompile = compileControlFlow(rootSteps);
  if (!rootCompile.ok) {
    errors.push({
      severity: 'error',
      code: 'CONTROL_FLOW_ERROR',
      message: `Alur Root tidak seimbang: ${rootCompile.error}`,
    });
  }

  for (const folder of scenario.folders) {
    const fSteps = sortedSteps.filter((s) => s.folderId === folder.id && s.enabled);
    const fCompile = compileControlFlow(fSteps);
    if (!fCompile.ok) {
      errors.push({
        severity: 'error',
        code: 'FOLDER_CONTROL_FLOW_ERROR',
        message: `Folder "${folder.name}": ${fCompile.error}`,
      });
    }
  }

  // 2. Collect declared variables & dataset headers for placeholder validation
  const declaredVars = new Set<string>();
  for (const step of sortedSteps) {
    if (step.action === 'setVariable' && step.param.trim()) {
      declaredVars.add(step.param.trim());
    } else if (step.action === 'getVariable' && step.extra?.trim()) {
      declaredVars.add(step.extra.trim());
    } else if (step.action === 'debug_evaluate' && step.extra?.trim()) {
      declaredVars.add(step.extra.trim());
    } else if (step.action === 'http_request') {
      const extraTrimmed = (step.extra ?? '').trim();
      let varName = 'httpResponse';
      if (extraTrimmed) {
        if (isSimpleVarName(extraTrimmed)) {
          varName = extraTrimmed;
        } else {
          try {
            const parsed = JSON.parse(extraTrimmed) as { varName?: string };
            if (typeof parsed.varName === 'string' && parsed.varName.trim()) {
              varName = parsed.varName.trim();
            }
          } catch {
            // Handled below as INVALID_HTTP_EXTRA
          }
        }
      }
      declaredVars.add(varName);
      declaredVars.add(`${varName}_status`);
    } else if (step.action === 'collectData') {
      const targetSpec = (step.extra ?? '').trim();
      if (!targetSpec) {
        declaredVars.add('collectedData');
        declaredVars.add('collectedData_count');
      } else if (!resolveCellAddress(targetSpec, 0)) {
        declaredVars.add(targetSpec);
        declaredVars.add(`${targetSpec}_count`);
      }
    }
  }

  const datasetHeaders: string[] = datasetTemplate
    ? datasetTemplate.columns.map((c) => c.name)
    : context?.activeDataset?.hasHeader && context.activeDataset.rows.length > 0
      ? context.activeDataset.rows[0].map((h) => h.trim()).filter(Boolean)
      : [];
  const headerSet = new Set(datasetHeaders);
  const hasAutoLoopData = datasetTemplate
    ? (datasetTemplate.sampleRows?.length ?? 0) > 0 || datasetTemplate.columns.length > 0
    : Boolean(
        context?.activeDataset &&
          (context.activeDataset.hasHeader
            ? context.activeDataset.rows.length > 1
            : context.activeDataset.rows.length > 0)
      );

  const lowerLookup = new Map<string, string>();
  for (const h of datasetHeaders) {
    if (!lowerLookup.has(h.toLowerCase())) lowerLookup.set(h.toLowerCase(), h);
  }
  for (const v of declaredVars) {
    if (!lowerLookup.has(v.toLowerCase())) lowerLookup.set(v.toLowerCase(), v);
  }

  // 3. Per-step semantic checks, safety gate & placeholders
  const riskySteps: RiskyStepFinding[] = [];

  for (let i = 0; i < sortedSteps.length; i++) {
    const step = sortedSteps[i];
    const meta = ACTION_META_MAP.get(step.action);

    if (step.folderId && !folderMap.has(step.folderId)) {
      warnings.push({
        severity: 'warning',
        code: 'ORPHAN_FOLDER_ID',
        stepIndex: i,
        stepId: step.id,
        field: 'folderId',
        message: `Step #${i + 1} merujuk folderId "${step.folderId}" yang tidak ditemukan.`,
      });
    }

    if (!step.enabled) continue;

    // Required param
    if (meta && !meta.paramOptional && !step.param.trim()) {
      errors.push({
        severity: 'error',
        code: 'EMPTY_REQUIRED_PARAM',
        stepIndex: i,
        stepId: step.id,
        field: 'param',
        message: `Step #${i + 1} (${step.action}): field "param" wajib diisi.`,
      });
    }

    // call_folder existence
    if (step.action === 'call_folder' && step.param.trim() && !step.param.includes('{{')) {
      const targetKey = step.param.trim().toLowerCase();
      const found = scenario.folders.find(
        (f) => f.id === step.param.trim() || f.name.trim().toLowerCase() === targetKey
      );
      if (!found) {
        errors.push({
          severity: 'error',
          code: 'MISSING_CALL_FOLDER',
          stepIndex: i,
          stepId: step.id,
          field: 'param',
          message: `Step #${i + 1} (call_folder): folder "${step.param}" tidak ditemukan.`,
        });
      }
    }

    // Condition expressions
    if (
      step.action === 'if_start' ||
      step.action === 'loop_while_start' ||
      step.action === 'wait_until'
    ) {
      checkConditionExpression(step.param, i, step.id, 'param', errors);
    } else if (
      (step.action === 'break' || step.action === 'continue') &&
      step.param.trim()
    ) {
      checkConditionExpression(step.param, i, step.id, 'param', errors);
    }
    if (step.options?.condition?.trim()) {
      checkConditionExpression(step.options.condition, i, step.id, 'options.condition', errors);
    }

    // URL validation
    if (
      (step.action === 'navigate' || step.action === 'open_tab') &&
      step.param.trim() &&
      !step.param.includes('{{')
    ) {
      const urlCheck = validateHttpUrlValue(step.param);
      if (!urlCheck.ok) {
        errors.push({
          severity: 'error',
          code: 'INVALID_URL',
          stepIndex: i,
          stepId: step.id,
          field: 'param',
          message: `Step #${i + 1} (${step.action}): ${urlCheck.error}`,
        });
      }
    }

    // loop_start validation
    if (step.action === 'loop_start' && step.param.trim() && !step.param.includes('{{')) {
      const lp = step.param.trim().toLowerCase();
      if (lp === 'auto') {
        if (!hasAutoLoopData) {
          warnings.push({
            severity: 'warning',
            code: 'AUTO_LOOP_NO_DATASET',
            stepIndex: i,
            stepId: step.id,
            field: 'param',
            message: `Step #${i + 1} memakai loop_start "auto", tetapi belum ada dataset/template berisi baris data.`,
          });
        }
      } else if (!/^\d+$/.test(lp) || Number.parseInt(lp, 10) < 1) {
        errors.push({
          severity: 'error',
          code: 'INVALID_LOOP_COUNT',
          stepIndex: i,
          stepId: step.id,
          field: 'param',
          message: `Step #${i + 1} (loop_start): param harus "auto" atau bilangan bulat >= 1 (bukan "${step.param}").`,
        });
      }
    }

    // selectDropdown option check
    if (
      step.action === 'selectDropdown' &&
      step.param.trim() &&
      !step.param.includes('|') &&
      !(step.extra ?? '').trim()
    ) {
      errors.push({
        severity: 'error',
        code: 'MISSING_DROPDOWN_OPTION',
        stepIndex: i,
        stepId: step.id,
        field: 'extra',
        message: `Step #${i + 1} (selectDropdown): opsi dropdown wajib diisi pada field "extra" atau format "#sel|opsi".`,
      });
    }

    // type text empty warning
    if (
      (step.action === 'type' || step.action === 'type_cdp' || step.action === 'type_iframe') &&
      !(step.extra ?? '').trim()
    ) {
      warnings.push({
        severity: 'warning',
        code: 'EMPTY_TYPE_TEXT',
        stepIndex: i,
        stepId: step.id,
        field: 'extra',
        message: `Step #${i + 1} (${step.action}): teks yang diketik (extra) kosong.`,
      });
    }

    // getVariable target var warning
    if (step.action === 'getVariable' && !(step.extra ?? '').trim()) {
      warnings.push({
        severity: 'warning',
        code: 'MISSING_VAR_NAME',
        stepIndex: i,
        stepId: step.id,
        field: 'extra',
        message: `Step #${i + 1} (getVariable): nama variabel tujuan (extra) kosong.`,
      });
    }

    // writeDataset cell address validation
    if (step.action === 'writeDataset' && step.param.trim() && !step.param.includes('{{')) {
      const addr = resolveCellAddress(step.param, 0);
      if (!addr) {
        errors.push({
          severity: 'error',
          code: 'INVALID_CELL_ADDRESS',
          stepIndex: i,
          stepId: step.id,
          field: 'param',
          message: `Step #${i + 1} (writeDataset): koordinat sel tidak valid ("${step.param}"). Gunakan format seperti B2 atau D2+.`,
        });
      } else if (datasetTemplate) {
        if (addr.col >= datasetTemplate.columns.length) {
          warnings.push({
            severity: 'warning',
            code: 'WRITE_COL_OUT_OF_RANGE',
            stepIndex: i,
            stepId: step.id,
            field: 'param',
            message: `Step #${i + 1} (writeDataset): kolom "${step.param}" melebihi jumlah kolom datasetTemplate (${datasetTemplate.columns.length}).`,
          });
        } else if (datasetTemplate.columns[addr.col]?.direction === 'input') {
          warnings.push({
            severity: 'warning',
            code: 'WRITE_TO_INPUT_COLUMN',
            stepIndex: i,
            stepId: step.id,
            field: 'param',
            message: `Step #${i + 1} (writeDataset): menulis ke kolom "${datasetTemplate.columns[addr.col].name}" yang ditandai sebagai "input".`,
          });
        }
      }
    }

    // debug_upload path check
    if (step.action === 'debug_upload' && !(step.extra ?? '').trim()) {
      errors.push({
        severity: 'error',
        code: 'MISSING_UPLOAD_PATH',
        stepIndex: i,
        stepId: step.id,
        field: 'extra',
        message: `Step #${i + 1} (debug_upload): path file absolut pada field "extra" wajib diisi.`,
      });
    }

    // http_request check
    if (step.action === 'http_request' && step.param.trim()) {
      const trimmed = step.param.trim();
      const methodMatch = /^(GET|POST|PUT|PATCH|DELETE|HEAD)\s+(.+)$/i.exec(trimmed);
      const rawUrl = methodMatch ? methodMatch[2].trim() : trimmed;
      if (!rawUrl.includes('{{')) {
        const urlCheck = validateHttpUrlValue(rawUrl);
        if (!urlCheck.ok) {
          errors.push({
            severity: 'error',
            code: 'INVALID_URL',
            stepIndex: i,
            stepId: step.id,
            field: 'param',
            message: `Step #${i + 1} (http_request): ${urlCheck.error}`,
          });
        }
      }
      const extraTrimmed = (step.extra ?? '').trim();
      if (extraTrimmed && !isSimpleVarName(extraTrimmed) && !looksLikeValidJsonWithPlaceholders(extraTrimmed)) {
        errors.push({
          severity: 'error',
          code: 'INVALID_HTTP_EXTRA',
          stepIndex: i,
          stepId: step.id,
          field: 'extra',
          message: `Step #${i + 1} (http_request): extra harus berupa nama variabel sederhana atau JSON valid.`,
        });
      }
    }

    // Risky action safety gate
    if (RISKY_ACTIONS.has(step.action)) {
      const preview = `${step.param}${step.extra ? ` | ${step.extra}` : ''}`.slice(0, 90);
      riskySteps.push({
        stepIndex: i,
        stepId: step.id,
        action: step.action,
        summary: preview,
      });
      warnings.push({
        severity: 'warning',
        code: 'RISKY_ACTION',
        stepIndex: i,
        stepId: step.id,
        message: `Step #${i + 1} memakai aksi sensitif "${step.action}". Tinjau sebelum dijalankan.`,
      });
    }

    // Placeholder cross-reference
    const fieldsToCheck: Array<{ field: string; text: string }> = [
      { field: 'param', text: step.param },
    ];
    if (step.extra) fieldsToCheck.push({ field: 'extra', text: step.extra });
    if (step.options?.condition) {
      fieldsToCheck.push({ field: 'options.condition', text: step.options.condition });
    }

    for (const item of fieldsToCheck) {
      if (!item.text.includes('{{')) continue;
      for (const m of item.text.matchAll(PLACEHOLDER_RE)) {
        const token = m[1].trim();
        if (!token) continue;
        if (
          token === 'line' ||
          token === 'index' ||
          token === 'row' ||
          declaredVars.has(token) ||
          headerSet.has(token) ||
          resolveCellAddress(token, 0) !== null
        ) {
          continue;
        }
        const matchCaseInsensitive = lowerLookup.get(token.toLowerCase());
        warnings.push({
          severity: 'warning',
          code: 'UNKNOWN_PLACEHOLDER',
          stepIndex: i,
          stepId: step.id,
          field: item.field,
          message: `Step #${i + 1}: placeholder "{{${token}}}" belum terdaftar di variabel atau header dataset.`,
          suggestion: matchCaseInsensitive
            ? `Mungkin maksudnya {{${matchCaseInsensitive}}}?`
            : undefined,
        });
      }
    }
  }

  // 4. Credential scan
  const credentialFindings = detectScenarioCredentials(scenario);
  for (const finding of credentialFindings) {
    warnings.push({
      severity: 'warning',
      code: 'HARDCODED_CREDENTIAL',
      stepIndex: finding.stepIndex,
      stepId: finding.stepId,
      field: finding.field,
      message: `Step #${finding.stepIndex + 1} (${finding.action}): ${finding.reason}.`,
      suggestion: 'Ganti nilai sensitif dengan placeholder dataset (mis. {{Password}}) sebelum disimpan atau dibagikan.',
    });
  }

  // 5. Extract Live DOM Preflight selector targets
  const preflightTargets: PreflightSelectorTarget[] = [];
  let afterNavOrClick = false;
  for (const step of rootSteps) {
    const idx = stepIndexMap.get(step.id) ?? 0;
    const target = extractPreflightTarget(step, idx, afterNavOrClick);
    if (target) preflightTargets.push(target);
    if (NAV_OR_CLICK_ACTIONS.has(step.action)) {
      afterNavOrClick = true;
    }
  }
  for (const folder of scenario.folders) {
    const fSteps = sortedSteps.filter((s) => s.folderId === folder.id && s.enabled);
    for (const step of fSteps) {
      const idx = stepIndexMap.get(step.id) ?? 0;
      const target = extractPreflightTarget(step, idx, true);
      if (target) preflightTargets.push(target);
    }
  }

  return {
    ok: errors.length === 0,
    inputFormat,
    scenario,
    datasetTemplate,
    notes,
    repairs,
    errors,
    warnings,
    infos,
    riskySteps,
    credentialFindings,
    preflightTargets,
    preflightResults: [],
  };
}

export function mergePreflightResults(
  report: AiValidationReport,
  results: PreflightSelectorResult[],
  pageUrl?: string
): AiValidationReport {
  const baseErrors = report.errors.filter((i) => !i.code.startsWith('PREFLIGHT_'));
  const baseWarnings = report.warnings.filter((i) => !i.code.startsWith('PREFLIGHT_'));
  const baseInfos = report.infos.filter((i) => !i.code.startsWith('PREFLIGHT_'));

  for (const r of results) {
    if (r.status === 'invalid_syntax') {
      baseErrors.push({
        severity: 'error',
        code: 'PREFLIGHT_INVALID_SYNTAX',
        stepIndex: r.stepIndex,
        stepId: r.stepId,
        field: 'param',
        message: `Step #${r.stepIndex + 1} (${r.action}): sintaks selector tidak valid ("${r.rawTarget}") — ${r.detail}`,
      });
    } else if (r.status === 'ambiguous') {
      baseWarnings.push({
        severity: 'warning',
        code: 'PREFLIGHT_AMBIGUOUS',
        stepIndex: r.stepIndex,
        stepId: r.stepId,
        field: 'param',
        message: `Step #${r.stepIndex + 1} (${r.action}): "${r.rawTarget}" cocok ke ${r.matchCount} elemen (ambigu).`,
        suggestion:
          r.kind === 'text'
            ? `Tambahkan indeks seperti "${r.rawTarget} | 1" atau gunakan CSS selector unik.`
            : 'Persempit selector agar cocok tepat 1 elemen.',
      });
    } else if (r.status === 'missing_initial') {
      baseWarnings.push({
        severity: 'warning',
        code: 'PREFLIGHT_MISSING_INITIAL',
        stepIndex: r.stepIndex,
        stepId: r.stepId,
        field: 'param',
        message: `Step #${r.stepIndex + 1} (${r.action}): "${r.rawTarget}" tidak ditemukan di halaman aktif.`,
        suggestion: 'Periksa selector atau pastikan halaman yang dibuka sudah benar.',
      });
    } else if (r.status === 'missing_dynamic') {
      baseInfos.push({
        severity: 'info',
        code: 'PREFLIGHT_MISSING_DYNAMIC',
        stepIndex: r.stepIndex,
        stepId: r.stepId,
        field: 'param',
        message: `Step #${r.stepIndex + 1} (${r.action}): "${r.rawTarget}" belum terlihat saat ini (mungkin muncul setelah klik/navigasi).`,
      });
    }
  }

  return {
    ...report,
    ok: baseErrors.length === 0 && report.scenario !== null,
    errors: baseErrors,
    warnings: baseWarnings,
    infos: baseInfos,
    preflightResults: results,
    preflightPageUrl: pageUrl,
  };
}
