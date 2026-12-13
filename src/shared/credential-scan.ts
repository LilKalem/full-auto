import type { ActionType, ScenarioFile } from './types';

export interface CredentialFinding {
  stepIndex: number;
  stepId: string;
  action: ActionType;
  field: 'param' | 'extra';
  reason: string;
}

const PURE_PLACEHOLDER_RE = /^\s*\{\{[^{}]+\}\}\s*$/;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/;
const API_KEY_RE =
  /\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,}|sk_live_[A-Za-z0-9]{16,}|AIza[0-9A-Za-z_-]{20,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/;
const URL_BASIC_AUTH_RE = /https?:\/\/[^/\s:@]+:[^/\s@]+@/i;

const PASSWORD_TARGET_RE =
  /pass(?:word|wd)?|\bpwd\b|secret|api[_-]?key|\btoken\b|\botp\b|\bpin\b|sandi|kata\s*sandi/i;
const SENSITIVE_VAR_RE =
  /pass(?:word|wd)?|pwd|secret|token|api[_-]?key|apikey|auth|bearer|cookie|credential|private[_-]?key/i;
const HTTP_SECRET_HEADER_RE =
  /(?:authorization|x-api-key|api-key|apikey|cookie)\s*["']?\s*[:=]\s*["']?(?!\{\{)[^"'\s,}]{4,}/i;
const HTTP_AUTH_SCHEME_RE = /\b(?:Bearer|Basic)\s+(?!\{\{)[A-Za-z0-9._~+/=-]{6,}/i;
const HTTP_QUERY_SECRET_RE = /[?&](?:api[_-]?key|token|access_token|secret|password|passwd)=([^&\s]+)/i;

function isPurePlaceholder(val: string): boolean {
  return PURE_PLACEHOLDER_RE.test(val);
}

function hasSecretTokenPattern(text: string): string | null {
  if (!text || isPurePlaceholder(text)) return null;
  if (JWT_RE.test(text)) return 'Token JWT terdeteksi';
  if (API_KEY_RE.test(text)) return 'Pola API key / token rahasia';
  if (URL_BASIC_AUTH_RE.test(text)) return 'Kredensial di dalam URL (user:pass@)';
  return null;
}

export function detectScenarioCredentials(scenario: ScenarioFile): CredentialFinding[] {
  const sorted = scenario.steps.slice().sort((a, b) => a.order - b.order);
  const findings: CredentialFinding[] = [];
  const seen = new Set<string>();

  const add = (
    stepIndex: number,
    stepId: string,
    action: ActionType,
    field: 'param' | 'extra',
    reason: string
  ) => {
    const key = `${stepId}:${field}`;
    if (seen.has(key)) return;
    seen.add(key);
    findings.push({ stepIndex, stepId, action, field, reason });
  };

  for (let i = 0; i < sorted.length; i++) {
    const step = sorted[i];
    const param = step.param ?? '';
    const extra = step.extra ?? '';

    const paramToken = hasSecretTokenPattern(param);
    if (paramToken) {
      add(i, step.id, step.action, 'param', paramToken);
    }

    const extraToken = hasSecretTokenPattern(extra);
    if (extraToken) {
      add(i, step.id, step.action, 'extra', extraToken);
    }

    if (
      (step.action === 'type' || step.action === 'type_cdp' || step.action === 'type_iframe') &&
      extra.trim() &&
      !isPurePlaceholder(extra)
    ) {
      if (PASSWORD_TARGET_RE.test(param) || PASSWORD_TARGET_RE.test(step.label ?? '')) {
        add(i, step.id, step.action, 'extra', 'Nilai literal pada input password/rahasia');
      }
    }

    if (
      step.action === 'setVariable' &&
      extra.trim() &&
      !isPurePlaceholder(extra) &&
      SENSITIVE_VAR_RE.test(param)
    ) {
      add(i, step.id, step.action, 'extra', 'Variabel sensitif berisi nilai literal');
    }

    if (step.action === 'http_request') {
      if (
        extra &&
        !isPurePlaceholder(extra) &&
        (HTTP_SECRET_HEADER_RE.test(extra) || HTTP_AUTH_SCHEME_RE.test(extra))
      ) {
        add(i, step.id, step.action, 'extra', 'Header otorisasi/API key pada HTTP Request');
      }
      const queryMatch = HTTP_QUERY_SECRET_RE.exec(param);
      if (queryMatch && !isPurePlaceholder(queryMatch[1])) {
        add(i, step.id, step.action, 'param', 'Parameter rahasia pada URL HTTP Request');
      }
    }
  }

  return findings;
}
