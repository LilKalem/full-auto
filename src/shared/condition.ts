import { normalizeWhitespace } from './text-match';

export type ConditionOp =
  | '=='
  | '!='
  | 'contains'
  | 'not_contains'
  | '>='
  | '<='
  | '>'
  | '<';

export type ParsedCondition =
  | { kind: 'exists'; selector: string }
  | { kind: 'not_exists'; selector: string }
  | { kind: 'visible'; selector: string }
  | { kind: 'text'; selector: string; op: ConditionOp; expected: string }
  | { kind: 'value'; selector: string; op: ConditionOp; expected: string }
  | { kind: 'var'; name: string; op: ConditionOp; expected: string }
  | { kind: 'url'; op: ConditionOp; expected: string };

export type ParsedDomCondition = Extract<
  ParsedCondition,
  { kind: 'exists' | 'not_exists' | 'visible' | 'text' | 'value' }
>;

const OP_REGEX = /^(.*?)\s+(==|!=|contains|not_contains|>=|<=|>|<)\s*(.*)$/i;

function unquote(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseOp(raw: string): ConditionOp {
  const lower = raw.toLowerCase();
  if (lower === 'contains') return 'contains';
  if (lower === 'not_contains') return 'not_contains';
  return raw as ConditionOp;
}

function extractNumeric(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const direct = Number(trimmed);
  if (Number.isFinite(direct)) return direct;
  const match = /-?\d+(?:\.\d+)?/.exec(trimmed.replace(/,/g, ''));
  if (!match) return null;
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) ? parsed : null;
}

export function compareConditionValues(
  actual: string,
  op: ConditionOp,
  expected: string
): boolean {
  const normActual = normalizeWhitespace(actual);
  const normExpected = normalizeWhitespace(expected);

  switch (op) {
    case '==':
      return normActual === normExpected;
    case '!=':
      return normActual !== normExpected;
    case 'contains':
      return normActual.toLowerCase().includes(normExpected.toLowerCase());
    case 'not_contains':
      return !normActual.toLowerCase().includes(normExpected.toLowerCase());
    case '>':
    case '<':
    case '>=':
    case '<=': {
      const a = extractNumeric(normActual);
      const b = extractNumeric(normExpected);
      if (a === null || b === null) return false;
      if (op === '>') return a > b;
      if (op === '<') return a < b;
      if (op === '>=') return a >= b;
      return a <= b;
    }
  }
}

export function parseCondition(raw: string): ParsedCondition | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const firstSpace = trimmed.search(/\s/);
  if (firstSpace === -1) return null;

  const kind = trimmed.slice(0, firstSpace).toLowerCase();
  const rest = trimmed.slice(firstSpace + 1).trim();
  if (!rest) return null;

  if (kind === 'exists' || kind === 'not_exists' || kind === 'visible') {
    return { kind, selector: rest };
  }

  if (kind === 'url') {
    const m = /^(==|!=|contains|not_contains)\s*(.*)$/i.exec(rest);
    if (!m) return null;
    return { kind: 'url', op: parseOp(m[1]), expected: unquote(m[2]) };
  }

  if (kind === 'text' || kind === 'value' || kind === 'var') {
    const m = OP_REGEX.exec(rest);
    if (!m) return null;
    const left = m[1].trim();
    if (!left) return null;
    const op = parseOp(m[2]);
    const expected = unquote(m[3]);
    if (kind === 'var') {
      return { kind: 'var', name: left, op, expected };
    }
    return { kind, selector: left, op, expected };
  }

  return null;
}

export function isDomCondition(cond: ParsedCondition): cond is ParsedDomCondition {
  return cond.kind !== 'var' && cond.kind !== 'url';
}
