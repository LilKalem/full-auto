import { useRef, useState } from 'preact/hooks';
import {
  detectBackupCredentials,
  exportAllDataToBackup,
  restoreBackupData,
  validateBackupFile,
  type FullBackupFile,
} from '../../shared/backup';
import { THEME_PRESETS } from '../../shared/storage';
import type { ScenarioFile, ThemeId } from '../../shared/types';
import { IconAlertTriangle, IconDownload, IconUpload, IconX } from './Icons';

interface SettingsTabProps {
  scenario: ScenarioFile;
  theme: ThemeId;
  scenarioCount: number;
  datasetCount: number;
  onChangeTheme: (theme: ThemeId) => void;
  onUpdateSettings: (patch: Partial<ScenarioFile['settings']>) => void;
  onDataRestored: () => Promise<void> | void;
}

export function SettingsTab({
  scenario,
  theme,
  scenarioCount,
  datasetCount,
  onChangeTheme,
  onUpdateSettings,
  onDataRestored,
}: SettingsTabProps) {
  const { settings } = scenario;
  const restoreInputRef = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);
  const [pendingBackup, setPendingBackup] = useState<{
    backup: FullBackupFile;
    warningCount: number;
  } | null>(null);
  const [pendingRestore, setPendingRestore] = useState<FullBackupFile | null>(null);

  const downloadBackupJson = (backup: FullBackupFile) => {
    const json = JSON.stringify(backup, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const stamp = new Date().toISOString().slice(0, 10);
    const a = document.createElement('a');
    a.href = url;
    a.download = `full-auto-backup-${stamp}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setPendingBackup(null);
    setNotice({
      kind: 'info',
      text: `Backup selesai (${backup.scenarios.length} skenario, ${backup.datasets.length} dataset).`,
    });
  };

  const handleExportBackup = async () => {
    try {
      const backup = await exportAllDataToBackup('1.0.0');
      const warnings = detectBackupCredentials(backup);
      if (warnings.length > 0) {
        setPendingBackup({ backup, warningCount: warnings.length });
        return;
      }
      downloadBackupJson(backup);
    } catch (err) {
      setNotice({
        kind: 'error',
        text: `Gagal membuat backup: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  };

  const handleSelectRestoreFile = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    try {
      const parsed: unknown = JSON.parse(await file.text());
      const check = validateBackupFile(parsed);
      if (!check.ok) {
        setNotice({ kind: 'error', text: check.error });
        return;
      }
      setPendingRestore(check.backup);
      setNotice(null);
    } catch {
      setNotice({ kind: 'error', text: 'File backup JSON rusak atau tidak dapat dibaca.' });
    }
  };

  const executeRestore = async (mode: 'merge' | 'replace') => {
    if (!pendingRestore) return;
    try {
      const res = await restoreBackupData(pendingRestore, mode);
      setPendingRestore(null);
      await onDataRestored();
      setNotice({
        kind: 'info',
        text: `Restore (${mode === 'merge' ? 'Gabungkan' : 'Timpa'}) berhasil: ${res.scenariosRestored} skenario & ${res.datasetsRestored} dataset.`,
      });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: `Gagal restore backup: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  };

  return (
    <div class="main-pane">
      <div class="settings-card">
        <div style={{ fontWeight: 700 }}>Tampilan & Tema</div>
        <div class="theme-grid">
          {THEME_PRESETS.map((preset) => {
            const active = theme === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                class={`theme-card ${active ? 'active' : ''}`}
                aria-pressed={active}
                onClick={() => onChangeTheme(preset.id)}
              >
                <div class="theme-swatches">
                  {preset.swatches.map((hex) => (
                    <span
                      key={hex}
                      class="theme-swatch"
                      style={{ background: hex }}
                    />
                  ))}
                </div>
                <span class="theme-name">{preset.name}</span>
                <span class="theme-desc">{preset.description}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div class="settings-card">
        <div style={{ fontWeight: 700 }}>Pengaturan Skenario: {scenario.name}</div>

        <div class="field">
          <label>Jeda bawaan antar step (ms)</label>
          <input
            type="number"
            min={0}
            step={50}
            value={settings.defaultStepDelayMs}
            onInput={(e) => {
              const val = Number.parseInt((e.currentTarget as HTMLInputElement).value, 10);
              onUpdateSettings({ defaultStepDelayMs: Number.isFinite(val) && val >= 0 ? val : 0 });
            }}
          />
        </div>

        <div class="field">
          <label>Timeout bawaan waitForElement / navigasi (ms)</label>
          <input
            type="number"
            min={500}
            step={500}
            value={settings.defaultTimeoutMs}
            onInput={(e) => {
              const val = Number.parseInt((e.currentTarget as HTMLInputElement).value, 10);
              onUpdateSettings({
                defaultTimeoutMs: Number.isFinite(val) && val >= 500 ? val : 30000,
              });
            }}
          />
        </div>

        <label class="checkbox-row">
          <input
            type="checkbox"
            checked={settings.stopOnError}
            onChange={(e) =>
              onUpdateSettings({ stopOnError: (e.currentTarget as HTMLInputElement).checked })
            }
          />
          <span>Berhenti otomatis saat ada step gagal (stopOnError)</span>
        </label>
      </div>

      <div class="settings-card">
        <div style={{ fontWeight: 700 }}>Penyimpanan & Backup Lokal</div>
        <div class="muted">
          Tersimpan lokal: <strong>{scenarioCount}</strong> skenario ·{' '}
          <strong>{datasetCount}</strong> dataset (<code>unlimitedStorage</code> aktif, tanpa login
          atau server luar).
        </div>

        <div class="toolbar-row">
          <button type="button" class="btn-primary" onClick={() => void handleExportBackup()}>
            <IconDownload size={12} />
            <span>Backup Semua (.json)</span>
          </button>
          <button type="button" onClick={() => restoreInputRef.current?.click()}>
            <IconUpload size={12} />
            <span>Restore Backup</span>
          </button>
          <input
            ref={restoreInputRef}
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            onChange={handleSelectRestoreFile}
          />
        </div>

        {pendingBackup && (
          <div class="alert-banner warn warn-col">
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700 }}>
              <IconAlertTriangle size={14} />
              <span>
                Terdeteksi {pendingBackup.warningCount} potensi kredensial/rahasia di backup ini.
              </span>
            </div>
            <div class="alert-actions" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                class="btn-danger btn-icon"
                onClick={() => downloadBackupJson(pendingBackup.backup)}
              >
                Tetap Backup
              </button>
              <button type="button" class="btn-icon" onClick={() => setPendingBackup(null)}>
                Batal
              </button>
            </div>
          </div>
        )}

        {pendingRestore && (
          <div class="alert-banner warn warn-col">
            <span>
              Restore <strong>{pendingRestore.scenarios.length}</strong> skenario &{' '}
              <strong>{pendingRestore.datasets.length}</strong> dataset?
            </span>
            <div class="alert-actions" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                class="btn-primary btn-icon"
                onClick={() => void executeRestore('merge')}
              >
                Gabungkan (Aman)
              </button>
              <button
                type="button"
                class="btn-danger btn-icon"
                onClick={() => void executeRestore('replace')}
              >
                Timpa Semua
              </button>
              <button type="button" class="btn-icon" onClick={() => setPendingRestore(null)}>
                Batal
              </button>
            </div>
          </div>
        )}

        {notice && (
          <div class={`alert-banner ${notice.kind === 'error' ? 'error' : ''}`}>
            <span>{notice.text}</span>
            <button type="button" class="btn-icon" onClick={() => setNotice(null)}>
              <IconX size={11} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
