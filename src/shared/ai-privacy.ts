const SENSITIVE_HINT_RE =
  /pass(?:word|wd)?|\bpwd\b|secret|api[_-]?key|apikey|\btoken\b|\botp\b|\bpin\b|sandi|auth|bearer|cookie|credential|private[_-]?key|nik|ktp|npwp|rekening|cvv|card/i;

const SENSITIVE_QUERY_KEY_RE =
  /token|key|secret|auth|code|pass|pwd|session|sig|signature|nik|email|phone|hp|user/i;

const JWT_RE = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/;
const API_KEY_RE =
  /\b(?:ghp_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]{10,}|sk-[A-Za-z0-9_-]{10,}|sk_live_[A-Za-z0-9]{10,}|AIza[0-9A-Za-z_-]{10,}|xox[baprs]-[A-Za-z0-9-]{8,})/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const INLINE_EMAIL_RE = /\b[^\s@]+@[^\s@]+\.[^\s@]+\b/;
const DATE_RE = /^(?:\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4})/;
const URL_RE = /^https?:\/\//i;

export function isSensitiveFieldHint(nameOrLabel: string): boolean {
  return SENSITIVE_HINT_RE.test(nameOrLabel);
}

export function looksLikeSecretValue(value: string): boolean {
  if (!value) return false;
  return JWT_RE.test(value) || API_KEY_RE.test(value);
}

export function maskSensitiveText(value: string, inputType?: string): string {
  if ((inputType ?? '').toLowerCase() === 'password') {
    return '';
  }
  const trimmed = value.trim();
  if (!trimmed) return '';

  if (JWT_RE.test(trimmed) || API_KEY_RE.test(trimmed)) {
    return '[MASKED:secret]';
  }
  if (EMAIL_RE.test(trimmed)) {
    return '[MASKED:email]';
  }
  if (DATE_RE.test(trimmed)) {
    return '[MASKED:date]';
  }
  if (URL_RE.test(trimmed)) {
    return '[MASKED:url]';
  }
  const digitsOnly = trimmed.replace(/[\s.-]/g, '');
  if (/^\d{6,}$/.test(digitsOnly) || digitsOnly.length >= 6 && /\d/.test(digitsOnly) && /^[\d+\-()./\s]+$/.test(trimmed)) {
    return `[MASKED:number(${trimmed.length})]`;
  }
  return `[MASKED:text(${trimmed.length})]`;
}

export function sanitizeUrlForPrompt(rawUrl: string, privacyMode: boolean): string {
  if (!rawUrl) return rawUrl;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return rawUrl;
  }

  if (parsed.username || parsed.password) {
    parsed.username = 'MASKED';
    parsed.password = '';
  }

  if (privacyMode) {
    for (const [key, value] of Array.from(parsed.searchParams.entries())) {
      if (
        SENSITIVE_QUERY_KEY_RE.test(key) ||
        JWT_RE.test(value) ||
        API_KEY_RE.test(value) ||
        INLINE_EMAIL_RE.test(value)
      ) {
        parsed.searchParams.set(key, 'MASKED');
      }
    }
  }

  return parsed.toString();
}

export function maskVariablesForDebug(
  vars: Record<string, string>,
  privacyMode: boolean
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, rawVal] of Object.entries(vars)) {
    const val = String(rawVal ?? '');
    if (isSensitiveFieldHint(key) || looksLikeSecretValue(val)) {
      out[key] = '[MASKED:secret]';
      continue;
    }
    if (privacyMode) {
      const trimmed = val.trim();
      const digitsOnly = trimmed.replace(/[\s.-]/g, '');
      if (
        INLINE_EMAIL_RE.test(trimmed) ||
        (digitsOnly.length >= 8 && /^\d+$/.test(digitsOnly)) ||
        trimmed.length > 24
      ) {
        out[key] = maskSensitiveText(trimmed);
      } else {
        out[key] = val;
      }
    } else {
      out[key] = val.length > 160 ? `${val.slice(0, 160)}…` : val;
    }
  }
  return out;
}
