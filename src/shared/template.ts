import type { DatasetModel } from './types';

export interface TemplateContext {
  variables: Record<string, string> | Map<string, string>;
  dataset: DatasetModel | null;
  loopIndex: number; // 0-based
}

const PLACEHOLDER_REGEX = /\{\{([^{}]+)\}\}/g;
const CELL_REF_REGEX = /^([A-Za-z]+)(\+)?(\d+)(\+)?$/;

export function colLettersToIndex(letters: string): number {
  const upper = letters.trim().toUpperCase();
  if (!upper || !/^[A-Z]+$/.test(upper)) return -1;
  let index = 0;
  for (let i = 0; i < upper.length; i++) {
    index = index * 26 + (upper.charCodeAt(i) - 64);
  }
  return index - 1;
}

export function indexToColLetters(index: number): string {
  if (index < 0 || !Number.isFinite(index)) return '';
  let result = '';
  let n = Math.floor(index) + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

export function resolveCellAddress(
  ref: string,
  loopIndex = 0
): { row: number; col: number } | null {
  const match = CELL_REF_REGEX.exec(ref.trim());
  if (!match) return null;

  const [, colStr, colInc, rowStr, rowInc] = match;
  const baseCol = colLettersToIndex(colStr);
  const baseRow = Number.parseInt(rowStr, 10) - 1;
  if (baseCol < 0 || !Number.isFinite(baseRow) || baseRow < 0) return null;

  const offset = Math.max(0, Math.floor(loopIndex));
  return {
    col: colInc ? baseCol + offset : baseCol,
    row: rowInc ? baseRow + offset : baseRow,
  };
}

export function getDataRowIndex(dataset: DatasetModel, loopIndex: number): number {
  const safeIdx = Math.max(0, Math.floor(loopIndex));
  return dataset.hasHeader ? safeIdx + 1 : safeIdx;
}

export function getAutoLoopCount(dataset: DatasetModel | null): number {
  if (!dataset || dataset.rows.length === 0) return 0;
  return dataset.hasHeader ? Math.max(0, dataset.rows.length - 1) : dataset.rows.length;
}

export function getDatasetCell(dataset: DatasetModel | null, row: number, col: number): string {
  if (!dataset || row < 0 || col < 0) return '';
  const targetRow = dataset.rows[row];
  if (!targetRow || col >= targetRow.length) return '';
  return targetRow[col] ?? '';
}

export function getDatasetLine(dataset: DatasetModel | null, loopIndex: number): string {
  if (!dataset) return '';
  const rowIndex = getDataRowIndex(dataset, loopIndex);
  const row = dataset.rows[rowIndex];
  if (!row || row.length === 0) return '';
  return row[0] ?? '';
}

function getVariable(
  vars: Record<string, string> | Map<string, string>,
  key: string
): string | undefined {
  if (vars instanceof Map) {
    return vars.has(key) ? String(vars.get(key) ?? '') : undefined;
  }
  return Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key] ?? '') : undefined;
}

export function resolveTemplate(template: string, ctx: TemplateContext): string {
  if (!template || !template.includes('{{')) return template;

  const loopIdx = Math.max(0, Math.floor(ctx.loopIndex));

  return template.replace(PLACEHOLDER_REGEX, (match, rawToken: string) => {
    const token = rawToken.trim();
    if (!token) return match;

    // 1. Runtime variable (exact case-sensitive priority)
    const runtimeVal = getVariable(ctx.variables, token);
    if (runtimeVal !== undefined) return runtimeVal;

    // 2. Meta loop tokens
    if (token === 'line') return getDatasetLine(ctx.dataset, loopIdx);
    if (token === 'index') return String(loopIdx);
    if (token === 'row') return String(loopIdx + 1);

    // 3. Excel-style cell reference: A1, A2+, A+1, A+1+
    const addr = resolveCellAddress(token, loopIdx);
    if (addr) {
      return getDatasetCell(ctx.dataset, addr.row, addr.col);
    }

    // 4. Header column name (when Header: ON)
    if (ctx.dataset?.hasHeader && ctx.dataset.rows.length > 0) {
      const headers = ctx.dataset.rows[0];
      const colIdx = headers.findIndex((h) => h.trim() === token);
      if (colIdx !== -1) {
        return getDatasetCell(ctx.dataset, getDataRowIndex(ctx.dataset, loopIdx), colIdx);
      }
    }

    // Unknown placeholder stays intact for easy debugging
    return match;
  });
}
