const ILLEGAL_CHARS_REGEX = /[<>:"|?*\u0000-\u001f]/g;

/**
 * Sanitizes a user-provided relative download filename/subfolder path for Chrome Downloads API.
 * Strips drive prefixes, illegal Windows characters, leading slashes, and `..` / `.` traversal segments.
 */
export function sanitizeDownloadFilename(raw?: string): string | undefined {
  if (!raw) return undefined;

  const normalized = raw
    .trim()
    .replace(/\\/g, '/')
    .replace(/^[a-zA-Z]:/, '')
    .replace(/^\/+/, '');

  if (!normalized) return undefined;

  const segments = normalized
    .split('/')
    .map((seg) => seg.replace(ILLEGAL_CHARS_REGEX, '').trim().replace(/\.+$/, ''))
    .filter((seg) => seg.length > 0 && seg !== '.' && seg !== '..');

  if (segments.length === 0) return undefined;
  return segments.join('/');
}
