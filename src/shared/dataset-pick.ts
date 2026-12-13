import { normalizeGrid } from './dataset-io';
import { indexToColLetters } from './template';

export function appendPickedValueToRows(
  rows: string[][],
  hasHeader: boolean,
  value: string,
  colIndex = 0,
  headerHint?: string
): { rows: string[][]; rowIndex: number; colIndex: number } {
  const safeCol = Math.max(0, Math.floor(colIndex));
  const colCount = Math.max(1, safeCol + 1, ...rows.map((r) => r.length));
  const baseRows = rows.length > 0 ? rows : [Array.from({ length: colCount }, () => '')];
  const next = normalizeGrid(baseRows, colCount).map((r) => r.slice());
  const startRow = hasHeader ? 1 : 0;

  const colHasData = next.slice(startRow).some((r) => (r[safeCol] ?? '').trim() !== '');
  if (hasHeader && (next[0][safeCol] ?? '').trim() === '' && !colHasData) {
    next[0][safeCol] = headerHint?.trim() || `Kolom ${indexToColLetters(safeCol)}`;
    if (next.length === 1) {
      next.push(Array.from({ length: colCount }, () => ''));
    }
  }

  for (let r = startRow; r < next.length; r++) {
    if ((next[r][safeCol] ?? '').trim() === '') {
      next[r][safeCol] = value;
      return { rows: next, rowIndex: r, colIndex: safeCol };
    }
  }

  const newRow = Array.from({ length: colCount }, () => '');
  newRow[safeCol] = value;
  next.push(newRow);
  return { rows: next, rowIndex: next.length - 1, colIndex: safeCol };
}

export function applyAutoMapColumnToRows(
  rows: string[][],
  hasHeader: boolean,
  values: string[],
  headerHint?: string,
  preferredCol = 0
): { rows: string[][]; colIndex: number; addedCount: number } {
  if (values.length === 0) {
    const colCount = Math.max(1, ...rows.map((r) => r.length));
    const normalized = rows.length > 0 ? normalizeGrid(rows, colCount) : [Array.from({ length: colCount }, () => '')];
    return { rows: normalized, colIndex: Math.max(0, Math.floor(preferredCol)), addedCount: 0 };
  }

  const baseColCount = Math.max(1, ...rows.map((r) => r.length));
  const baseRows = rows.length > 0 ? rows : [Array.from({ length: baseColCount }, () => '')];
  const next = normalizeGrid(baseRows, baseColCount).map((r) => r.slice());
  const startRow = hasHeader ? 1 : 0;

  const isColEmpty = (c: number) => next.slice(startRow).every((r) => (r[c] ?? '').trim() === '');

  let targetCol = -1;
  const pref = Math.max(0, Math.floor(preferredCol));
  if (pref < baseColCount && isColEmpty(pref)) {
    targetCol = pref;
  } else {
    for (let c = 0; c < baseColCount; c++) {
      if (isColEmpty(c)) {
        targetCol = c;
        break;
      }
    }
  }

  let finalColCount = baseColCount;
  if (targetCol === -1) {
    targetCol = baseColCount;
    finalColCount = baseColCount + 1;
    for (const row of next) {
      row.push('');
    }
  }

  const neededRows = startRow + values.length;
  while (next.length < neededRows) {
    next.push(Array.from({ length: finalColCount }, () => ''));
  }

  if (hasHeader && (next[0][targetCol] ?? '').trim() === '') {
    next[0][targetCol] = headerHint?.trim() || `Data ${indexToColLetters(targetCol)}`;
  }

  for (let i = 0; i < values.length; i++) {
    next[startRow + i][targetCol] = values[i];
  }

  return { rows: next, colIndex: targetCol, addedCount: values.length };
}
