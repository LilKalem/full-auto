import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_FAVORITE_ACTIONS,
  getUiPrefs,
  saveUiPrefs,
} from '../src/shared/storage';

describe('UiPrefs theme & favoriteActions storage', () => {
  let mem: Record<string, unknown>;

  beforeEach(() => {
    mem = {};
    const g = globalThis as unknown as { chrome: typeof chrome };
    g.chrome = {
      storage: {
        local: {
          get: async (key: string) => ({ [key]: mem[key] }),
          set: async (obj: Record<string, unknown>) => {
            Object.assign(mem, obj);
          },
          remove: async (key: string) => {
            delete mem[key];
          },
        },
      },
    } as unknown as typeof chrome;
  });

  it('returns default theme and favorite actions when empty', async () => {
    const prefs = await getUiPrefs();
    expect(prefs.theme).toBe('slate');
    expect(prefs.favoriteActions).toEqual([...DEFAULT_FAVORITE_ACTIONS]);
  });

  it('persists valid theme and sanitizes invalid theme or duplicate/unknown favorite actions', async () => {
    await saveUiPrefs({
      theme: 'midnight',
      favoriteActions: ['click', 'click', 'click_cdp', 'not_a_real_action' as never],
    });
    const saved = await getUiPrefs();
    expect(saved.theme).toBe('midnight');
    expect(saved.favoriteActions).toEqual(['click', 'click_cdp']);

    // Invalid theme in storage falls back safely to 'slate'
    mem.ui_prefs = { theme: 'neon-invalid', favoriteActions: ['type'] };
    const fallback = await getUiPrefs();
    expect(fallback.theme).toBe('slate');
    expect(fallback.favoriteActions).toEqual(['type']);
  });
});
