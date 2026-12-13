import { useEffect, useMemo, useState } from 'preact/hooks';
import {
  buildAiPromptPacket,
  buildValidationFeedbackPrompt,
} from '../../shared/ai-prompt';
import {
  buildDatasetModelFromTemplate,
  mergePreflightResults,
  validateAiScenarioInput,
  type AiValidationReport,
} from '../../shared/ai-validator';
import { exportXlsxBlob, stringifyCsv } from '../../shared/dataset-io';
import type {
  DatasetModel,
  PageStateSnapshot,
  PreflightSelectorResult,
  PreflightSelectorTarget,
  ScenarioFile,
} from '../../shared/types';
import {
  IconAlertTriangle,
  IconCheck,
  IconCopy,
  IconCrosshair,
  IconDownload,
  IconEraser,
  IconPlus,
  IconSparkles,
  IconTrash,
  IconX,
} from './Icons';

export type AiSubTab = 'prompt' | 'import';

interface AiTabProps {
  subTab: AiSubTab;
  onChangeSubTab: (tab: AiSubTab) => void;
  goal: string;
  onChangeGoal: (goal: string) => void;
  privacyMode: boolean;
  onChangePrivacyMode: (enabled: boolean) => void;
  states: PageStateSnapshot[];
  onChangeStates: (states: PageStateSnapshot[]) => void;
  pasteText: string;
  onChangePasteText: (text: string) => void;
  activeScenario: ScenarioFile | null;
  activeDataset: DatasetModel | null;
  mcpConnected?: boolean;
  onCaptureSnapshot: (privacyMode: boolean, label?: string) => Promise<PageStateSnapshot>;
  onPreflightSelectors: (
    targets: PreflightSelectorTarget[]
  ) => Promise<{ results: PreflightSelectorResult[]; pageUrl?: string }>;
  onImportAiBundle: (
    scenario: ScenarioFile,
    newDataset: DatasetModel | null,
    linkDatasetId?: string
  ) => Promise<void>;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function AiTab({
  subTab,
  onChangeSubTab,
  goal,
  onChangeGoal,
  privacyMode,
  onChangePrivacyMode,
  states,
  onChangeStates,
  pasteText,
  onChangePasteText,
  activeScenario,
  activeDataset,
  mcpConnected = false,
  onCaptureSnapshot,
  onPreflightSelectors,
  onImportAiBundle,
}: AiTabProps) {
  const [includeActiveDataset, setIncludeActiveDataset] = useState(true);
  const [includeActiveSteps, setIncludeActiveSteps] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [promptCopied, setPromptCopied] = useState(false);

  const [preflightLoading, setPreflightLoading] = useState(false);
  const [preflightError, setPreflightError] = useState<string | null>(null);
  const [preflightState, setPreflightState] = useState<{
    results: PreflightSelectorResult[];
    pageUrl?: string;
  } | null>(null);
  const [safetyAck, setSafetyAck] = useState(false);
  const [datasetMode, setDatasetMode] = useState<'create' | 'active'>('create');
  const [feedbackCopied, setFeedbackCopied] = useState(false);
  const [showPreflightDetails, setShowPreflightDetails] = useState(true);
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Reset preflight & safety ack whenever pasted JSON changes
  useEffect(() => {
    setPreflightState(null);
    setPreflightError(null);
    setSafetyAck(false);
  }, [pasteText]);

  const packet = useMemo(
    () =>
      buildAiPromptPacket({
        goal,
        states,
        activeDataset,
        includeActiveDataset,
        activeScenario,
        includeActiveSteps,
        privacyMode,
      }),
    [goal, states, activeDataset, includeActiveDataset, activeScenario, includeActiveSteps, privacyMode]
  );

  const baseReport: AiValidationReport = useMemo(() => {
    if (!pasteText.trim()) {
      return {
        ok: false,
        inputFormat: 'invalid',
        scenario: null,
        datasetTemplate: null,
        repairs: [],
        errors: [],
        warnings: [],
        infos: [],
        riskySteps: [],
        credentialFindings: [],
        preflightTargets: [],
        preflightResults: [],
      };
    }
    return validateAiScenarioInput(pasteText, { activeDataset });
  }, [pasteText, activeDataset]);

  const report: AiValidationReport = useMemo(() => {
    if (!preflightState || !baseReport.scenario) return baseReport;
    return mergePreflightResults(baseReport, preflightState.results, preflightState.pageUrl);
  }, [baseReport, preflightState]);

  const needsSafetyAck =
    report.riskySteps.length > 0 || report.credentialFindings.length > 0;
  const canImport =
    Boolean(report.ok && report.scenario) && (!needsSafetyAck || safetyAck) && !importing;

  const activeDatasetHeaders =
    activeDataset?.hasHeader && activeDataset.rows.length > 0
      ? activeDataset.rows[0].map((h) => h.trim()).filter(Boolean)
      : [];

  const preflightCounts = useMemo(() => {
    const counts = { ok: 0, ambiguous: 0, missingInitial: 0, missingDynamic: 0, invalidSyntax: 0 };
    for (const r of report.preflightResults) {
      if (r.status === 'ok') counts.ok++;
      else if (r.status === 'ambiguous') counts.ambiguous++;
      else if (r.status === 'missing_initial') counts.missingInitial++;
      else if (r.status === 'missing_dynamic') counts.missingDynamic++;
      else if (r.status === 'invalid_syntax') counts.invalidSyntax++;
    }
    return counts;
  }, [report.preflightResults]);

  const handleCapture = async () => {
    setCaptureError(null);
    setCapturing(true);
    try {
      const snap = await onCaptureSnapshot(privacyMode);
      const nextLabel = snap.title
        ? snap.title.slice(0, 48)
        : `State ${states.length + 1}`;
      onChangeStates([...states, { ...snap, label: nextLabel }]);
    } catch (err) {
      setCaptureError(err instanceof Error ? err.message : String(err));
    } finally {
      setCapturing(false);
    }
  };

  const handleRenameState = (id: string, label: string) => {
    onChangeStates(states.map((s) => (s.id === id ? { ...s, label } : s)));
  };

  const handleRemoveState = (id: string) => {
    onChangeStates(states.filter((s) => s.id !== id));
  };

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(packet.text);
      setPromptCopied(true);
      setTimeout(() => setPromptCopied(false), 1800);
    } catch {
      setCaptureError('Gagal menyalin ke clipboard.');
    }
  };

  const handlePasteClipboard = async () => {
    setPreflightError(null);
    try {
      const text = await navigator.clipboard.readText();
      if (text) onChangePasteText(text);
    } catch {
      setPreflightError('Tidak dapat membaca clipboard. Tempel manual dengan Ctrl+V.');
    }
  };

  const handleRunPreflight = async () => {
    if (report.preflightTargets.length === 0) return;
    setPreflightError(null);
    setPreflightLoading(true);
    try {
      const res = await onPreflightSelectors(report.preflightTargets);
      setPreflightState(res);
      setShowPreflightDetails(true);
    } catch (err) {
      setPreflightError(err instanceof Error ? err.message : String(err));
    } finally {
      setPreflightLoading(false);
    }
  };

  const handleCopyFeedback = async () => {
    try {
      await navigator.clipboard.writeText(buildValidationFeedbackPrompt(report));
      setFeedbackCopied(true);
      setTimeout(() => setFeedbackCopied(false), 1800);
    } catch {
      setPreflightError('Gagal menyalin feedback validasi ke clipboard.');
    }
  };

  const handleDownloadTemplate = async (format: 'xlsx' | 'csv') => {
    if (!report.datasetTemplate) return;
    const ds = buildDatasetModelFromTemplate(report.datasetTemplate);
    const safeSlug =
      report.datasetTemplate.name.toLowerCase().replace(/[^a-z0-9-_]+/g, '-') || 'template-dataset';
    if (format === 'csv') {
      const csv = stringifyCsv(ds.rows);
      downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${safeSlug}.csv`);
    } else {
      const blob = await exportXlsxBlob(ds.rows);
      downloadBlob(blob, `${safeSlug}.xlsx`);
    }
    setNotice(`Template "${safeSlug}.${format}" berhasil diunduh.`);
  };

  const handleImport = async () => {
    if (!report.scenario || !canImport) return;
    setImporting(true);
    try {
      let newDataset: DatasetModel | null = null;
      let linkDatasetId: string | undefined;
      if (report.datasetTemplate) {
        if (datasetMode === 'create' || !activeDataset) {
          newDataset = buildDatasetModelFromTemplate(report.datasetTemplate);
        } else {
          linkDatasetId = activeDataset.id;
        }
      }
      await onImportAiBundle(report.scenario, newDataset, linkDatasetId);
    } catch (err) {
      setPreflightError(err instanceof Error ? err.message : String(err));
    } finally {
      setImporting(false);
    }
  };

  const hasFeedback =
    report.errors.length > 0 ||
    report.warnings.length > 0 ||
    preflightCounts.ambiguous > 0 ||
    preflightCounts.missingInitial > 0 ||
    preflightCounts.invalidSyntax > 0;

  return (
    <div class="main-pane ai-pane">
      <div class="ai-subtabs">
        <button
          type="button"
          class={`ai-subtab-btn ${subTab === 'prompt' ? 'active' : ''}`}
          onClick={() => onChangeSubTab('prompt')}
        >
          <IconSparkles size={12} />
          <span>Buat Prompt</span>
        </button>
        <button
          type="button"
          class={`ai-subtab-btn ${subTab === 'import' ? 'active' : ''}`}
          title="Tempel & Validasi JSON dari AI"
          onClick={() => onChangeSubTab('import')}
        >
          <IconCheck size={12} />
          <span>Tempel JSON</span>
        </button>
      </div>

      {mcpConnected && (
        <div class="ai-mcp-bar">
          <span class="ai-badge ai-badge-ok">MCP Tersambung</span>
          <span>Agent lokal bisa inspeksi &amp; kirim draft langsung.</span>
        </div>
      )}

      {subTab === 'prompt' ? (
        <>
          <div class="ai-card">
            <div class="field">
              <label for="ai-goal-input">Tujuan Otomasi (opsional)</label>
              <textarea
                id="ai-goal-input"
                rows={3}
                value={goal}
                placeholder="Contoh: Login tidak perlu. Loop setiap baris Excel (Nama, Email, Kota), isi form pengajuan, klik Kirim, simpan status hasil ke kolom D."
                onInput={(e) => onChangeGoal((e.currentTarget as HTMLTextAreaElement).value)}
              />
            </div>
          </div>

          <div class="ai-card">
            <div class="ai-card-head">
              <strong>State Halaman ({states.length})</strong>
              <div class="toolbar-row">
                <button
                  type="button"
                  class="btn-primary"
                  disabled={capturing}
                  onClick={() => void handleCapture()}
                >
                  <IconPlus size={12} />
                  <span>
                    {capturing
                      ? 'Memotret...'
                      : states.length === 0
                        ? 'Potret Halaman'
                        : 'Tambah State'}
                  </span>
                </button>
                {states.length > 0 && (
                  <button
                    type="button"
                    class="btn-icon"
                    title="Hapus semua state"
                    onClick={() => onChangeStates([])}
                  >
                    <IconTrash size={12} />
                  </button>
                )}
              </div>
            </div>

            {captureError && (
              <div class="alert-banner error">
                <span>{captureError}</span>
                <button type="button" class="btn-icon" onClick={() => setCaptureError(null)}>
                  <IconX size={11} />
                </button>
              </div>
            )}

            {states.length === 0 ? (
              <div class="muted" style={{ fontSize: '11px' }}>
                Buka halaman target di tab aktif, lalu klik <strong>Potret Halaman</strong>. Untuk
                form di modal / halaman ke-2, navigasi lalu klik <strong>Tambah State</strong>.
              </div>
            ) : (
              <div class="ai-state-list">
                {states.map((st, idx) => {
                  const totalEls =
                    st.topFrame.interactive.length +
                    st.childFrames.reduce((sum, f) => sum + f.interactive.length, 0);
                  const totalTables =
                    st.topFrame.tables.length +
                    st.childFrames.reduce((sum, f) => sum + f.tables.length, 0);
                  return (
                    <div key={st.id} class="ai-state-item">
                      <div class="ai-state-row">
                        <span class="ai-badge ai-badge-info">#{idx + 1}</span>
                        <input
                          type="text"
                          value={st.label}
                          title="Ubah label state"
                          onInput={(e) =>
                            handleRenameState(st.id, (e.currentTarget as HTMLInputElement).value)
                          }
                        />
                        <button
                          type="button"
                          class="btn-icon"
                          title="Hapus state ini"
                          onClick={() => handleRemoveState(st.id)}
                        >
                          <IconX size={12} />
                        </button>
                      </div>
                      <div class="ai-state-meta">
                        <span>{totalEls} elemen</span>
                        {st.childFrames.length > 0 && (
                          <span>· {st.childFrames.length} iFrame</span>
                        )}
                        {totalTables > 0 && <span>· {totalTables} tabel</span>}
                        <span>· {st.privacyMode ? 'Privat' : 'Terbuka'}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div class="ai-card">
            <label class="checkbox-row">
              <input
                type="checkbox"
                checked={privacyMode}
                onChange={(e) =>
                  onChangePrivacyMode((e.currentTarget as HTMLInputElement).checked)
                }
              />
              <span>Mode Privasi (mask nilai input &amp; data sensitif)</span>
            </label>
            {!privacyMode && (
              <div class="alert-banner warn" style={{ fontSize: '11px' }}>
                <IconAlertTriangle size={12} />
                <span>
                  Mode Privasi OFF — nilai input non-password ikut disalin. Gunakan hanya untuk data
                  dummy.
                </span>
              </div>
            )}

            <label class="checkbox-row">
              <input
                type="checkbox"
                checked={includeActiveDataset}
                disabled={!activeDataset}
                onChange={(e) =>
                  setIncludeActiveDataset((e.currentTarget as HTMLInputElement).checked)
                }
              />
              <span>
                Sertakan header Dataset aktif
                {activeDataset ? ` (${activeDataset.name})` : ' (belum ada)'}
              </span>
            </label>
            {includeActiveDataset && activeDatasetHeaders.length > 0 && (
              <div class="ai-col-chips">
                {activeDatasetHeaders.map((h) => (
                  <span key={h} class="ai-chip">
                    {h}
                  </span>
                ))}
              </div>
            )}

            <label class="checkbox-row">
              <input
                type="checkbox"
                checked={includeActiveSteps}
                disabled={!activeScenario || activeScenario.steps.length === 0}
                onChange={(e) =>
                  setIncludeActiveSteps((e.currentTarget as HTMLInputElement).checked)
                }
              />
              <span>
                Sertakan langkah/rekaman skenario aktif (
                {activeScenario?.steps.length ?? 0} step)
              </span>
            </label>
          </div>

          <div class="ai-card ai-output-card">
            <button
              type="button"
              class="btn-primary"
              disabled={!goal.trim() && states.length === 0}
              onClick={() => void handleCopyPrompt()}
            >
              {promptCopied ? <IconCheck size={13} /> : <IconCopy size={13} />}
              <span>{promptCopied ? 'Prompt Disalin!' : 'Copy Paket Prompt untuk AI'}</span>
            </button>
            <div class="ai-prompt-meta">
              <span>~{packet.approxTokens.toLocaleString('id-ID')} token</span>
              <span>
                · {packet.stats.stateCount} state · {packet.stats.elementCount} elemen
              </span>
              <button
                type="button"
                class="btn-link"
                onClick={() => setShowPreview((prev) => !prev)}
              >
                {showPreview ? 'Tutup Preview' : 'Preview Prompt'}
              </button>
            </div>
            {showPreview && <pre class="ai-prompt-preview">{packet.text}</pre>}
          </div>
        </>
      ) : (
        <>
          <div class="ai-card">
            <div class="ai-card-head">
              <strong>Tempel JSON dari AI</strong>
              <div class="toolbar-row">
                <button
                  type="button"
                  class="btn-icon"
                  title="Tempel dari clipboard"
                  onClick={() => void handlePasteClipboard()}
                >
                  <IconCopy size={12} />
                  <span>Tempel</span>
                </button>
                <button
                  type="button"
                  class="btn-icon"
                  disabled={!pasteText}
                  title="Bersihkan input"
                  onClick={() => onChangePasteText('')}
                >
                  <IconEraser size={12} />
                </button>
              </div>
            </div>
            <textarea
              rows={6}
              class="mono-textarea"
              value={pasteText}
              placeholder='Tempel bundel JSON (`full-auto-ai-bundle`) atau file `scenario.json` di sini... (blok ```json otomatis dibersihkan)'
              onInput={(e) => onChangePasteText((e.currentTarget as HTMLTextAreaElement).value)}
            />
            {report.scenario && (
              <div class="toolbar-row" style={{ marginTop: '4px' }}>
                <button
                  type="button"
                  disabled={preflightLoading || report.preflightTargets.length === 0}
                  onClick={() => void handleRunPreflight()}
                >
                  <IconCrosshair size={12} />
                  <span>
                    {preflightLoading
                      ? 'Mengecek...'
                      : `Cek Selector di Halaman Aktif (${report.preflightTargets.length})`}
                  </span>
                </button>
              </div>
            )}
            {preflightError && (
              <div class="alert-banner error">
                <span>{preflightError}</span>
                <button type="button" class="btn-icon" onClick={() => setPreflightError(null)}>
                  <IconX size={11} />
                </button>
              </div>
            )}
            {notice && (
              <div class="alert-banner info">
                <span>{notice}</span>
                <button type="button" class="btn-icon" onClick={() => setNotice(null)}>
                  <IconX size={11} />
                </button>
              </div>
            )}
          </div>

          {pasteText.trim() && (
            <>
              {/* Summary status header */}
              <div class="ai-card">
                <div class="ai-card-head">
                  <span
                    class={`ai-badge ${
                      report.ok
                        ? report.warnings.length > 0
                          ? 'ai-badge-warn'
                          : 'ai-badge-ok'
                        : 'ai-badge-error'
                    }`}
                  >
                    {report.ok
                      ? report.warnings.length > 0
                        ? `Siap Impor (${report.warnings.length} peringatan)`
                        : 'Valid & Siap Impor'
                      : `Diblokir (${report.errors.length} error)`}
                  </span>
                  {report.scenario && (
                    <span class="muted" style={{ fontSize: '11px' }}>
                      {report.inputFormat === 'bundle' ? 'Bundel AI' : 'ScenarioFile'} ·{' '}
                      {report.scenario.steps.length} step
                    </span>
                  )}
                </div>
                {report.scenario && (
                  <div class="ai-scenario-summary">
                    <strong>{report.scenario.name}</strong>
                    {report.scenario.folders.length > 0 && (
                      <span class="muted"> · {report.scenario.folders.length} folder</span>
                    )}
                    {report.notes && <div class="muted">{report.notes}</div>}
                  </div>
                )}
              </div>

              {/* Auto-repair notes */}
              {report.repairs.length > 0 && (
                <div class="ai-card ai-tone-info">
                  <strong>Auto-Repair Ringan ({report.repairs.length})</strong>
                  <ul class="ai-issue-list">
                    {report.repairs.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Hard Block Errors */}
              {report.errors.length > 0 && (
                <div class="ai-card ai-tone-error">
                  <strong>Hard Block Error ({report.errors.length})</strong>
                  <ul class="ai-issue-list">
                    {report.errors.map((e, i) => (
                      <li key={i}>
                        {e.message}
                        {e.suggestion && <div class="ai-suggestion">↳ {e.suggestion}</div>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Live DOM Preflight Summary */}
              {report.preflightResults.length > 0 && (
                <div class="ai-card">
                  <div class="ai-card-head">
                    <strong>Hasil Cek Selector Live DOM</strong>
                    <button
                      type="button"
                      class="btn-link"
                      onClick={() => setShowPreflightDetails((p) => !p)}
                    >
                      {showPreflightDetails ? 'Ringkas' : 'Detail'}
                    </button>
                  </div>
                  <div class="ai-col-chips">
                    <span class="ai-badge ai-badge-ok">✓ {preflightCounts.ok} cocok</span>
                    {preflightCounts.ambiguous > 0 && (
                      <span class="ai-badge ai-badge-warn">
                        ⚠ {preflightCounts.ambiguous} ambigu
                      </span>
                    )}
                    {preflightCounts.missingInitial > 0 && (
                      <span class="ai-badge ai-badge-error">
                        ✗ {preflightCounts.missingInitial} hilang (awal)
                      </span>
                    )}
                    {preflightCounts.invalidSyntax > 0 && (
                      <span class="ai-badge ai-badge-error">
                        ✗ {preflightCounts.invalidSyntax} sintaks
                      </span>
                    )}
                    {preflightCounts.missingDynamic > 0 && (
                      <span class="ai-badge ai-badge-info">
                        ℹ {preflightCounts.missingDynamic} dinamis
                      </span>
                    )}
                  </div>
                  {showPreflightDetails && (
                    <ul class="ai-issue-list" style={{ marginTop: '6px' }}>
                      {report.preflightResults.map((r, i) => (
                        <li key={i}>
                          <span class="mono">#{r.stepIndex + 1}</span> {r.action}{' '}
                          <code class="mono">{r.rawTarget}</code> — {r.detail}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {/* Warnings */}
              {report.warnings.length > 0 && (
                <div class="ai-card ai-tone-warn">
                  <strong>Peringatan ({report.warnings.length})</strong>
                  <ul class="ai-issue-list">
                    {report.warnings.map((w, i) => (
                      <li key={i}>
                        {w.message}
                        {w.suggestion && <div class="ai-suggestion">↳ {w.suggestion}</div>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Dataset Template Card */}
              {report.datasetTemplate && (
                <div class="ai-card">
                  <div class="ai-card-head">
                    <strong>Template Dataset: {report.datasetTemplate.name}</strong>
                  </div>
                  <div class="ai-col-chips">
                    {report.datasetTemplate.columns.map((col) => (
                      <span
                        key={col.name}
                        class={`ai-badge ${col.direction === 'output' ? 'ai-badge-info' : 'ai-badge-ok'}`}
                        title={col.description || col.direction}
                      >
                        {col.direction === 'output' ? 'OUT' : 'IN'}: {col.name}
                      </span>
                    ))}
                  </div>
                  <div class="ai-dataset-options">
                    <label class="checkbox-row">
                      <input
                        type="radio"
                        name="ai-ds-mode"
                        checked={datasetMode === 'create' || !activeDataset}
                        onChange={() => setDatasetMode('create')}
                      />
                      <span>Buat Dataset baru &amp; tautkan otomatis</span>
                    </label>
                    {activeDataset && (
                      <label class="checkbox-row">
                        <input
                          type="radio"
                          name="ai-ds-mode"
                          checked={datasetMode === 'active'}
                          onChange={() => setDatasetMode('active')}
                        />
                        <span>Pakai Dataset aktif ({activeDataset.name})</span>
                      </label>
                    )}
                  </div>
                  <div class="cta-split">
                    <button type="button" onClick={() => void handleDownloadTemplate('xlsx')}>
                      <IconDownload size={12} />
                      <span>Template .xlsx</span>
                    </button>
                    <button type="button" onClick={() => void handleDownloadTemplate('csv')}>
                      <IconDownload size={12} />
                      <span>Template .csv</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Safety Gate */}
              {needsSafetyAck && (
                <div class="ai-card ai-safety-box">
                  <div class="ai-safety-title">
                    <IconAlertTriangle size={13} />
                    <strong>Tinjauan Keamanan Wajib</strong>
                  </div>
                  {report.riskySteps.length > 0 && (
                    <ul class="ai-issue-list">
                      {report.riskySteps.map((rs, i) => (
                        <li key={`r-${i}`}>
                          Step #{rs.stepIndex + 1} <strong>{rs.action}</strong>:{' '}
                          <code class="mono">{rs.summary}</code>
                        </li>
                      ))}
                    </ul>
                  )}
                  {report.credentialFindings.length > 0 && (
                    <ul class="ai-issue-list">
                      {report.credentialFindings.map((cf, i) => (
                        <li key={`c-${i}`}>
                          Step #{cf.stepIndex + 1} ({cf.action}): {cf.reason}
                        </li>
                      ))}
                    </ul>
                  )}
                  <label class="checkbox-row" style={{ marginTop: '4px' }}>
                    <input
                      type="checkbox"
                      checked={safetyAck}
                      onChange={(e) => setSafetyAck((e.currentTarget as HTMLInputElement).checked)}
                    />
                    <span>Saya sudah meninjau aksi berisiko / kredensial di atas</span>
                  </label>
                </div>
              )}

              {/* Footer Actions */}
              <div class="ai-footer-actions">
                <button
                  type="button"
                  class="btn-primary"
                  disabled={!canImport}
                  onClick={() => void handleImport()}
                >
                  <IconCheck size={13} />
                  <span>{importing ? 'Menyimpan...' : 'Terapkan Skenario'}</span>
                </button>
                {hasFeedback && (
                  <button type="button" onClick={() => void handleCopyFeedback()}>
                    {feedbackCopied ? <IconCheck size={12} /> : <IconCopy size={12} />}
                    <span>
                      {feedbackCopied ? 'Disalin!' : 'Copy Error Validasi untuk AI'}
                    </span>
                  </button>
                )}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
