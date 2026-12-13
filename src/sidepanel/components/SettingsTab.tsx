import { useEffect, useRef, useState } from 'preact/hooks';
import {
  detectBackupCredentials,
  exportAllDataToBackup,
  restoreBackupData,
  validateBackupFile,
  type FullBackupFile,
} from '../../shared/backup';
import { DEFAULT_MCP_CONFIG, sanitizeMcpPort, THEME_PRESETS } from '../../shared/storage';
import type { McpBridgeConfig, McpBridgeStatus, ScenarioFile, ThemeId } from '../../shared/types';
import { IconAlertTriangle, IconCheck, IconCopy, IconDownload, IconUpload, IconX } from './Icons';

interface SettingsTabProps {
  scenario: ScenarioFile;
  theme: ThemeId;
  scenarioCount: number;
  datasetCount: number;
  onChangeTheme: (theme: ThemeId) => void;
  onUpdateSettings: (patch: Partial<ScenarioFile['settings']>) => void;
  onDataRestored: () => Promise<void> | void;
  mcpConfig?: McpBridgeConfig;
  mcpStatus?: McpBridgeStatus;
  onSaveMcpConfig?: (cfg: McpBridgeConfig) => Promise<void> | void;
  onReconnectMcp?: () => void;
}

function generatePairingToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function formatMcpStatusLabel(status?: McpBridgeStatus): { label: string; cls: string } {
  switch (status?.state) {
    case 'connected':
      return { label: 'Tersambung', cls: 'ai-badge-ok' };
    case 'connecting':
      return { label: 'Menyambung...', cls: 'ai-badge-info' };
    case 'auth_failed':
      return { label: 'Token Ditolak', cls: 'ai-badge-error' };
    case 'disconnected':
      return { label: 'Menunggu Server', cls: 'ai-badge-warn' };
    default:
      return { label: 'Nonaktif', cls: '' };
  }
}

export function SettingsTab({
  scenario,
  theme,
  scenarioCount,
  datasetCount,
  onChangeTheme,
  onUpdateSettings,
  onDataRestored,
  mcpConfig,
  mcpStatus,
  onSaveMcpConfig,
  onReconnectMcp,
}: SettingsTabProps) {
  const { settings } = scenario;
  const restoreInputRef = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);
  const [pendingBackup, setPendingBackup] = useState<{
    backup: FullBackupFile;
    warningCount: number;
  } | null>(null);
  const [pendingRestore, setPendingRestore] = useState<FullBackupFile | null>(null);
  const [mcpDraft, setMcpDraft] = useState<McpBridgeConfig>(mcpConfig ?? { ...DEFAULT_MCP_CONFIG });
  const [portText, setPortText] = useState<string>(
    String(mcpConfig?.port ?? DEFAULT_MCP_CONFIG.port)
  );
  const [showToken, setShowToken] = useState(false);
  const [mcpNotice, setMcpNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);
  const [tokenCopied, setTokenCopied] = useState(false);
  const [configCopied, setConfigCopied] = useState(false);

  useEffect(() => {
    if (mcpConfig) {
      setMcpDraft(mcpConfig);
      setPortText(String(mcpConfig.port));
    }
  }, [mcpConfig?.enabled, mcpConfig?.port, mcpConfig?.token, mcpConfig?.enforcePrivacy]);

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

      {onSaveMcpConfig && (
        <div class="settings-card">
          <div class="mcp-status-row">
            <strong>MCP Bridge Lokal (Opsional)</strong>
            <span class={`ai-badge ${formatMcpStatusLabel(mcpStatus).cls}`}>
              {formatMcpStatusLabel(mcpStatus).label}
            </span>
          </div>
          <div class="muted" style={{ fontSize: '11px' }}>
            Ekstensi berjalan normal tanpa MCP. AI via MCP hanya dapat membaca halaman,
            memvalidasi, dan mengirim draft — tombol <strong>Jalankan</strong> tetap di tangan Anda.
          </div>

          <label class="checkbox-row">
            <input
              type="checkbox"
              checked={mcpDraft.enabled}
              onChange={(e) => {
                const checked = (e.currentTarget as HTMLInputElement).checked;
                const cleanPort = sanitizeMcpPort(portText);
                const nextCfg: McpBridgeConfig = {
                  ...mcpDraft,
                  enabled: checked,
                  port: cleanPort,
                };
                setMcpDraft(nextCfg);
                setMcpNotice(null);
                if (!checked && mcpConfig?.enabled) {
                  setPortText(String(cleanPort));
                  void Promise.resolve(onSaveMcpConfig(nextCfg)).then(() => {
                    setMcpNotice({ kind: 'info', text: 'MCP Bridge dinonaktifkan.' });
                  });
                }
              }}
            />
            <span>Aktifkan MCP Bridge lokal (127.0.0.1)</span>
          </label>

          {mcpDraft.enabled && (
            <div class="mcp-form-body">
              <div class="field">
                <label>Port WebSocket Lokal (1024–65535)</label>
                <input
                  type="number"
                  min={1024}
                  max={65535}
                  value={portText}
                  onInput={(e) => {
                    setPortText((e.currentTarget as HTMLInputElement).value);
                  }}
                  onBlur={() => {
                    const clean = sanitizeMcpPort(portText);
                    setPortText(String(clean));
                    setMcpDraft((prev) => ({ ...prev, port: clean }));
                  }}
                />
              </div>

              <div class="field">
                <label>Pairing Token</label>
                <div class="mcp-token-row">
                  <input
                    type={showToken ? 'text' : 'password'}
                    class="mono-input"
                    value={mcpDraft.token}
                    placeholder="Klik Buat Token atau tempel token..."
                    onInput={(e) =>
                      setMcpDraft((prev) => ({
                        ...prev,
                        token: (e.currentTarget as HTMLInputElement).value,
                      }))
                    }
                  />
                  <button
                    type="button"
                    class="btn-icon mcp-toggle-btn"
                    onClick={() => setShowToken((p) => !p)}
                  >
                    {showToken ? 'Tutup' : 'Lihat'}
                  </button>
                </div>
                <div class="toolbar-row" style={{ marginTop: '4px' }}>
                  <button
                    type="button"
                    class="btn-icon"
                    onClick={() => {
                      setMcpDraft((prev) => ({ ...prev, token: generatePairingToken() }));
                      setMcpNotice({
                        kind: 'info',
                        text: 'Token baru dibuat. Klik "Simpan & Terapkan".',
                      });
                    }}
                  >
                    Buat Token
                  </button>
                  <button
                    type="button"
                    class="btn-icon"
                    disabled={!mcpDraft.token.trim()}
                    onClick={() => {
                      void navigator.clipboard.writeText(mcpDraft.token.trim()).then(() => {
                        setTokenCopied(true);
                        setTimeout(() => setTokenCopied(false), 1500);
                      });
                    }}
                  >
                    {tokenCopied ? <IconCheck size={12} /> : <IconCopy size={12} />}
                    <span>{tokenCopied ? 'Disalin' : 'Salin Token'}</span>
                  </button>
                </div>
              </div>

              <label class="checkbox-row">
                <input
                  type="checkbox"
                  checked={mcpDraft.enforcePrivacy}
                  onChange={(e) =>
                    setMcpDraft((prev) => ({
                      ...prev,
                      enforcePrivacy: (e.currentTarget as HTMLInputElement).checked,
                    }))
                  }
                />
                <span>Paksa Mode Privasi untuk permintaan MCP</span>
              </label>

              {mcpStatus?.lastError && (
                <div class="alert-banner warn" style={{ fontSize: '11px' }}>
                  <span>{mcpStatus.lastError}</span>
                </div>
              )}

              <div class="toolbar-row">
                <button
                  type="button"
                  class="btn-primary"
                  onClick={() => {
                    const cleanPort = sanitizeMcpPort(portText);
                    const trimmedToken = mcpDraft.token.trim();
                    setPortText(String(cleanPort));
                    if (!trimmedToken) {
                      setMcpNotice({
                        kind: 'error',
                        text: 'Pairing token wajib diisi. Klik "Buat Token" terlebih dahulu.',
                      });
                      return;
                    }
                    const finalCfg: McpBridgeConfig = {
                      ...mcpDraft,
                      port: cleanPort,
                      token: trimmedToken,
                    };
                    setMcpDraft(finalCfg);
                    void Promise.resolve(onSaveMcpConfig(finalCfg)).then(() => {
                      setMcpNotice({
                        kind: 'info',
                        text: `Konfigurasi MCP disimpan (127.0.0.1:${cleanPort}).`,
                      });
                    });
                  }}
                >
                  Simpan &amp; Terapkan
                </button>
                {mcpConfig?.enabled && mcpConfig.token.trim() && onReconnectMcp && (
                  <button type="button" onClick={onReconnectMcp}>
                    Sambung Ulang
                  </button>
                )}
                <button
                  type="button"
                  disabled={!mcpDraft.token.trim()}
                  onClick={() => {
                    const cleanPort = sanitizeMcpPort(portText);
                    const snippet = JSON.stringify(
                      {
                        mcpServers: {
                          'full-auto': {
                            command: 'node',
                            args: ['<PATH_KE_REPO>/mcp-bridge/src/index.mjs'],
                            env: {
                              FULL_AUTO_MCP_PORT: String(cleanPort),
                              FULL_AUTO_MCP_TOKEN: mcpDraft.token.trim(),
                            },
                          },
                        },
                      },
                      null,
                      2
                    );
                    void navigator.clipboard.writeText(snippet).then(() => {
                      setConfigCopied(true);
                      setTimeout(() => setConfigCopied(false), 1800);
                    });
                  }}
                >
                  {configCopied ? <IconCheck size={12} /> : <IconCopy size={12} />}
                  <span>{configCopied ? 'Config Disalin!' : 'Salin Config MCP'}</span>
                </button>
              </div>
            </div>
          )}

          {mcpNotice && (
            <div
              class={`alert-banner ${mcpNotice.kind === 'error' ? 'error' : ''}`}
              style={{ fontSize: '11px' }}
            >
              <span>{mcpNotice.text}</span>
              <button type="button" class="btn-icon" onClick={() => setMcpNotice(null)}>
                <IconX size={11} />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
