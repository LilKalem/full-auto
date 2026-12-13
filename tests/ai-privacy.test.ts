import { describe, expect, it } from 'vitest';
import {
  isSensitiveFieldHint,
  maskSensitiveText,
  maskVariablesForDebug,
  sanitizeUrlForPrompt,
} from '../src/shared/ai-privacy';

describe('ai-privacy helpers', () => {
  it('blocks password values completely and masks common sensitive data types', () => {
    expect(maskSensitiveText('SuperSecret123!', 'password')).toBe('');
    expect(maskSensitiveText('user@example.com')).toBe('[MASKED:email]');
    expect(maskSensitiveText('3201234567890001')).toBe('[MASKED:number(16)]');
    expect(maskSensitiveText('2026-12-13')).toBe('[MASKED:date]');
    expect(maskSensitiveText('https://internal.corp/doc')).toBe('[MASKED:url]');
    expect(maskSensitiveText('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U')).toBe('[MASKED:secret]');
    expect(maskSensitiveText('sk-proj1234567890abcdef')).toBe('[MASKED:secret]');
    expect(maskSensitiveText('Budi Santoso')).toBe('[MASKED:text(12)]');
  });

  it('sanitizes basic auth and sensitive query parameters from URLs', () => {
    const raw = 'https://admin:secret@app.example.com/list?page=2&token=abc123&email=a@b.com';
    const sanitized = sanitizeUrlForPrompt(raw, true);
    expect(sanitized).not.toContain('admin:secret');
    expect(sanitized).toContain('page=2');
    expect(sanitized).toContain('token=MASKED');
    expect(sanitized).toContain('email=MASKED');
    expect(sanitized).not.toContain('abc123');

    const relaxed = sanitizeUrlForPrompt(raw, false);
    expect(relaxed).not.toContain('secret@');
    expect(relaxed).toContain('token=abc123');
  });

  it('masks sensitive variable keys and values for debug reports', () => {
    expect(isSensitiveFieldHint('api_key')).toBe(true);
    expect(isSensitiveFieldHint('user_password')).toBe(true);
    expect(isSensitiveFieldHint('status')).toBe(false);

    const masked = maskVariablesForDebug(
      {
        status: 'OK',
        userPassword: 'myPassword123',
        email: 'andi@kantor.id',
        nik: '3174012345678901',
        orderCode: '3174012345678901',
        longNote: 'This is a very long corporate customer note that should be masked',
      },
      true
    );

    expect(masked.status).toBe('OK');
    expect(masked.userPassword).toBe('[MASKED:secret]');
    expect(masked.email).toBe('[MASKED:email]');
    expect(masked.nik).toBe('[MASKED:secret]');
    expect(masked.orderCode).toBe('[MASKED:number(16)]');
    expect(masked.longNote).toMatch(/^\[MASKED:text\(\d+\)\]$/);
  });
});
