import { beforeEach, describe, expect, it } from 'vitest';
import {
  detectBackupCredentials,
  exportAllDataToBackup,
  restoreBackupData,
  validateBackupFile,
} from '../src/shared/backup';
import { createEmptyScenario, createStep } from '../src/shared/schema';
import {
  getDataset,
  getScenario,
  getUiPrefs,
  listDatasetIndex,
  listScenarioIndex,
  saveDataset,
  saveScenario,
  saveUiPrefs,
} from '../src/shared/storage';
import type { DatasetModel } from '../src/shared/types';

describe('Full backup & restore helpers', () => {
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

  it('exports all scenarios, datasets, and uiPrefs, detects credentials, and validates format', async () => {
    const s = createEmptyScenario('Login Kantor');
    s.steps = [createStep({ action: 'type', param: '#password', extra: 'rahasia123', order: 0 })];
    await saveScenario(s);

    const ds: DatasetModel = {
      id: 'ds-1',
      name: 'Data Pegawai',
      hasHeader: true,
      rows: [['Nama'], ['Budi']],
      updatedAt: new Date().toISOString(),
    };
    await saveDataset(ds);
    await saveUiPrefs({ theme: 'emerald', favoriteActions: ['click', 'type'] });

    const backup = await exportAllDataToBackup('1.0.0');
    expect(backup.format).toBe('full-auto-backup');
    expect(backup.schemaVersion).toBe(1);
    expect(backup.scenarios).toHaveLength(1);
    expect(backup.datasets).toHaveLength(1);
    expect(backup.uiPrefs?.theme).toBe('emerald');

    const warnings = detectBackupCredentials(backup);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].scenarioName).toBe('Login Kantor');

    const valid = validateBackupFile(JSON.parse(JSON.stringify(backup)));
    expect(valid.ok).toBe(true);

    expect(validateBackupFile(null).ok).toBe(false);
    expect(validateBackupFile({ format: 'wrong', schemaVersion: 1, scenarios: [], datasets: [] }).ok).toBe(false);
    expect(validateBackupFile({ format: 'full-auto-backup', schemaVersion: 2, scenarios: [], datasets: [] }).ok).toBe(false);
  });

  it('restores backup in merge and replace modes accurately', async () => {
    const existing = createEmptyScenario('Lama');
    await saveScenario(existing);
    await saveDataset({
      id: 'ds-old',
      name: 'Dataset Lama',
      hasHeader: false,
      rows: [['x']],
      updatedAt: new Date().toISOString(),
    });

    const incomingScenario = createEmptyScenario('Baru');
    const backup = {
      format: 'full-auto-backup' as const,
      schemaVersion: 1 as const,
      exportedAt: new Date().toISOString(),
      appVersion: '1.0.0',
      scenarios: [incomingScenario],
      datasets: [
        {
          id: 'ds-new',
          name: 'Dataset Baru',
          hasHeader: true,
          rows: [['Kode'], ['A1']],
          updatedAt: new Date().toISOString(),
        },
      ],
      uiPrefs: { theme: 'light' as const },
    };

    // Merge keeps existing + adds new
    await restoreBackupData(backup, 'merge');
    expect(await listScenarioIndex()).toHaveLength(2);
    expect(await listDatasetIndex()).toHaveLength(2);
    expect((await getUiPrefs()).theme).toBe('light');

    // Replace wipes existing and keeps only backup items
    await restoreBackupData(backup, 'replace');
    expect(await listScenarioIndex()).toHaveLength(1);
    expect(await listDatasetIndex()).toHaveLength(1);
    expect(await getScenario(existing.id)).toBeNull();
    expect(await getDataset('ds-old')).toBeNull();
    expect(await getScenario(incomingScenario.id)).not.toBeNull();
    expect(await getDataset('ds-new')).not.toBeNull();
  });
});
