import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { SANDBOX_URL } from '../../shared/demo-scenario';
import {
  clampBottomPanelDragHeight,
  clampBottomPanelHeight,
  DEFAULT_BOTTOM_PANEL_HEIGHT,
  resolveBottomPanelDragRelease,
} from '../../shared/storage';
import type { LogEntry, LoopSnapshot, ScenarioSettings } from '../../shared/types';
import { IconChevronDown, IconChevronUp, IconCopy, IconEraser, IconLayers, IconSparkles } from './Icons';

interface BottomPanelProps {
  logs: LogEntry[];
  variables: Record<string, string>;
  activeLoop: LoopSnapshot | null;
  scenarioCount: number;
  activeStepCount: number;
  overlaySettings: Pick<ScenarioSettings, 'showOverlayOnRun' | 'overlayOpacity' | 'overlayMessage'>;
  height: number;
  collapsed: boolean;
  onPanelChange: (patch: { height?: number; collapsed?: boolean }) => void;
  onUpdateOverlaySettings: (patch: Partial<ScenarioSettings>) => void;
  onOverlayShow: (opacity: number, message: string) => void;
  onOverlayHide: () => void;
  onClearLogs: () => void;
  onCopyAiDebug?: () => Promise<boolean> | boolean;
}

export const VAR_PREVIEW_LIMIT = 160;
export const VAR_EXPANDED_CAP = 8000;

export function formatVarPreview(
  value: string,
  maxLen = VAR_PREVIEW_LIMIT
): { preview: string; truncated: boolean; length: number } {
  const length = value.length;
  if (length <= maxLen) {
    return { preview: value, truncated: false, length };
  }
  return {
    preview: `${value.slice(0, maxLen)}…`,
    truncated: true,
    length,
  };
}

const INTERACTIVE_HEADER_SELECTOR = 'button, input, a, select, textarea';
const FALLBACK_COLLAPSED_HEIGHT = 44;

export function BottomPanel({
  logs,
  variables,
  activeLoop,
  scenarioCount,
  activeStepCount,
  overlaySettings,
  height,
  collapsed,
  onPanelChange,
  onUpdateOverlaySettings,
  onOverlayShow,
  onOverlayHide,
  onClearLogs,
  onCopyAiDebug,
}: BottomPanelProps) {
  const [tab, setTab] = useState<'log' | 'overlay' | 'var' | 'info'>('log');
  const [logFilter, setLogFilter] = useState<'all' | 'error' | 'warn'>('all');
  const [copied, setCopied] = useState(false);
  const [debugCopying, setDebugCopying] = useState(false);
  const [debugCopied, setDebugCopied] = useState(false);
  const [expandedVars, setExpandedVars] = useState<Record<string, boolean>>({});
  const [copiedVarKey, setCopiedVarKey] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [collapsedHeight, setCollapsedHeight] = useState<number>(FALLBACK_COLLAPSED_HEIGHT);
  const panelRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const logEndRef = useRef<HTMLDivElement>(null);
  const cleanupDragRef = useRef<(() => void) | null>(null);

  const varEntries = Object.entries(variables);
  const errorCount = logs.filter((l) => l.level === 'error').length;
  const warnCount = logs.filter((l) => l.level === 'warn').length;
  const visibleLogs =
    logFilter === 'all' ? logs : logs.filter((l) => l.level === logFilter);

  const measureCollapsedHeight = () => {
    const measured = headerRef.current?.offsetHeight ?? 0;
    return measured > 0 ? measured + 1 : FALLBACK_COLLAPSED_HEIGHT;
  };

  useLayoutEffect(() => {
    const updateHeight = () => {
      const next = measureCollapsedHeight();
      setCollapsedHeight((prev) => (prev === next ? prev : next));
    };
    updateHeight();
    window.addEventListener('resize', updateHeight);
    return () => window.removeEventListener('resize', updateHeight);
  }, []);

  useEffect(() => () => cleanupDragRef.current?.(), []);

  useEffect(() => {
    if (!collapsed && tab === 'log') {
      logEndRef.current?.scrollIntoView({ behavior: 'auto' });
    }
  }, [logs.length, tab, collapsed]);

  const handleSelectTab = (next: 'log' | 'overlay' | 'var' | 'info') => {
    setTab(next);
    if (collapsed) {
      onPanelChange({ collapsed: false });
    }
  };

  const handleCopy = async () => {
    const text = visibleLogs
      .map((item) => `[${item.timestamp}] [${item.level.toUpperCase()}] ${item.message}`)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleCopyDebug = async () => {
    if (!onCopyAiDebug || debugCopying) return;
    setDebugCopying(true);
    try {
      const ok = await onCopyAiDebug();
      if (ok) {
        setDebugCopied(true);
        setTimeout(() => setDebugCopied(false), 1800);
      }
    } finally {
      setDebugCopying(false);
    }
  };

  const handleCopyVar = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedVarKey(key);
      setTimeout(() => {
        setCopiedVarKey((prev) => (prev === key ? null : prev));
      }, 1500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const startDrag = (e: PointerEvent) => {
    if (typeof e.button === 'number' && e.button !== 0) return;
    e.preventDefault();

    cleanupDragRef.current?.();

    const targetEl = e.currentTarget instanceof Element ? e.currentTarget : null;
    try {
      targetEl?.setPointerCapture?.(e.pointerId);
    } catch {
      // Pointer capture may be unavailable in synthetic environments
    }

    const panelEl = panelRef.current;
    const currentCollapsedH = measureCollapsedHeight();
    const measuredRectH = panelEl ? panelEl.getBoundingClientRect().height : 0;
    const startHeight = measuredRectH > 0 ? measuredRectH : collapsed ? currentCollapsedH : height;
    const startY = e.clientY;

    let didDrag = false;
    let latestHeight = startHeight;
    let rafId: number | null = null;
    let finished = false;

    const releaseResources = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      try {
        targetEl?.releasePointerCapture?.(e.pointerId);
      } catch {
        // Ignore if not captured
      }
      if (cleanupDragRef.current === forceCleanup) {
        cleanupDragRef.current = null;
      }
    };

    const forceCleanup = () => {
      if (finished) return;
      finished = true;
      releaseResources();
      panelEl?.classList.remove('dragging');
      setDragging(false);
    };

    const applyHeightFrame = () => {
      rafId = null;
      if (panelRef.current) {
        panelRef.current.style.height = `${latestHeight}px`;
      }
    };

    const onMove = (moveEvent: PointerEvent) => {
      const deltaY = startY - moveEvent.clientY;
      if (!didDrag) {
        if (Math.abs(deltaY) < 2) return;
        didDrag = true;
        panelEl?.classList.add('dragging');
        document.body.style.cursor = 'ns-resize';
        document.body.style.userSelect = 'none';
        setDragging(true);
      }

      latestHeight = clampBottomPanelDragHeight(
        startHeight + deltaY,
        currentCollapsedH,
        window.innerHeight
      );
      if (rafId === null) {
        rafId = requestAnimationFrame(applyHeightFrame);
      }
    };

    const onUp = () => {
      if (finished) return;
      finished = true;
      releaseResources();

      if (!didDrag) return;

      if (panelEl) {
        panelEl.style.height = `${latestHeight}px`;
        void panelEl.offsetHeight;
        panelEl.classList.remove('dragging');
      }
      setDragging(false);

      const resolved = resolveBottomPanelDragRelease(
        latestHeight,
        currentCollapsedH,
        window.innerHeight
      );
      const targetHeight = resolved.collapsed ? currentCollapsedH : (resolved.height ?? height);
      if (panelEl) {
        panelEl.style.height = `${targetHeight}px`;
      }
      onPanelChange(resolved);
    };

    cleanupDragRef.current = forceCleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleHeaderPointerDown = (e: PointerEvent) => {
    const target = e.target as Element | null;
    if (target?.closest(INTERACTIVE_HEADER_SELECTOR)) return;
    startDrag(e);
  };

  const handleResetHeight = () => {
    const next = clampBottomPanelHeight(DEFAULT_BOTTOM_PANEL_HEIGHT, window.innerHeight);
    onPanelChange({ collapsed: false, height: next });
  };

  const handleHeaderDoubleClick = (e: MouseEvent) => {
    const target = e.target as Element | null;
    if (target?.closest(INTERACTIVE_HEADER_SELECTOR)) return;
    handleResetHeight();
  };

  const targetHeight = collapsed ? collapsedHeight : height;

  return (
    <div
      ref={panelRef}
      class={`bottom-panel ${collapsed ? 'collapsed' : ''} ${dragging ? 'dragging' : ''}`}
      style={{ height: `${targetHeight}px` }}
    >
      <div class="bottom-panel-header" ref={headerRef}>
        <div
          class={`resize-handle ${dragging ? 'dragging' : ''}`}
          title="Tarik naik/turun untuk ubah tinggi atau lipat (double-click reset)"
          onPointerDown={startDrag}
          onDblClick={handleResetHeight}
        >
          <div class="resize-handle-bar" />
        </div>

        <div
          class="bottom-tabs"
          onPointerDown={handleHeaderPointerDown}
          onDblClick={handleHeaderDoubleClick}
        >
          <div class="bottom-tab-group">
            <button
              type="button"
              class={`bottom-tab-btn ${!collapsed && tab === 'log' ? 'active' : ''}`}
              onClick={() => handleSelectTab('log')}
            >
              Log ({logs.length})
            </button>
            <button
              type="button"
              class={`bottom-tab-btn ${!collapsed && tab === 'overlay' ? 'active' : ''}`}
              onClick={() => handleSelectTab('overlay')}
            >
              Overlay
            </button>
            <button
              type="button"
              class={`bottom-tab-btn ${!collapsed && tab === 'var' ? 'active' : ''}`}
              onClick={() => handleSelectTab('var')}
            >
              Var ({varEntries.length})
            </button>
            <button
              type="button"
              class={`bottom-tab-btn ${!collapsed && tab === 'info' ? 'active' : ''}`}
              onClick={() => handleSelectTab('info')}
            >
              Info
            </button>
          </div>

          <div class="toolbar-row" style={{ alignItems: 'center' }}>
            {!collapsed && tab === 'log' && (
              <>
                <button
                  type="button"
                  class="btn-icon"
                  disabled={logs.length === 0}
                  title="Salin semua log"
                  onClick={handleCopy}
                >
                  <IconCopy size={12} />
                  <span>{copied ? 'Disalin' : 'Salin'}</span>
                </button>
                <button
                  type="button"
                  class="btn-icon"
                  disabled={logs.length === 0}
                  title="Bersihkan log"
                  onClick={onClearLogs}
                >
                  <IconEraser size={12} />
                  <span>Bersihkan</span>
                </button>
              </>
            )}
            <button
              type="button"
              class="btn-icon"
              title={collapsed ? 'Buka panel bawah' : 'Sembunyikan panel bawah'}
              onClick={() => onPanelChange({ collapsed: !collapsed })}
            >
              {collapsed ? <IconChevronUp size={13} /> : <IconChevronDown size={13} />}
            </button>
          </div>
        </div>
      </div>

      <div class="bottom-panel-body" aria-hidden={collapsed}>
        {tab === 'log' ? (
          <>
            <div class="log-filter-bar">
              <button
                type="button"
                class={`log-filter-btn ${logFilter === 'all' ? 'active' : ''}`}
                onClick={() => setLogFilter('all')}
              >
                Semua ({logs.length})
              </button>
              <button
                type="button"
                class={`log-filter-btn ${logFilter === 'error' ? 'active' : ''} ${errorCount > 0 ? 'has-error' : ''}`}
                onClick={() => setLogFilter('error')}
              >
                Error ({errorCount})
              </button>
              <button
                type="button"
                class={`log-filter-btn ${logFilter === 'warn' ? 'active' : ''}`}
                onClick={() => setLogFilter('warn')}
              >
                Warn ({warnCount})
              </button>
              {onCopyAiDebug && (
                <button
                  type="button"
                  class={`log-filter-btn log-filter-debug ${errorCount > 0 ? 'btn-debug-ai' : ''}`}
                  disabled={logs.length === 0 || debugCopying}
                  title="Salin paket Debug Report (step gagal + log + snapshot ter-mask) untuk AI"
                  onClick={() => void handleCopyDebug()}
                >
                  <IconSparkles size={11} />
                  <span>{debugCopying ? '...' : debugCopied ? 'Disalin' : 'Debug AI'}</span>
                </button>
              )}
            </div>
            <div class="log-list">
              {visibleLogs.length === 0 ? (
                <div class="muted">
                  {logs.length === 0
                    ? 'Belum ada log eksekusi.'
                    : `Tidak ada log level "${logFilter}".`}
                </div>
              ) : (
                visibleLogs.map((entry) => (
                  <div key={entry.id} class={`log-item ${entry.level}`}>
                    <span class="log-time">[{entry.timestamp}]</span>
                    <span>{entry.message}</span>
                  </div>
                ))
              )}
              <div ref={logEndRef} />
            </div>
          </>
        ) : tab === 'overlay' ? (
          <div class="info-box overlay-controls">
            <div class="overlay-slider-row">
              <span style={{ minWidth: '54px' }}>Opacity:</span>
              <input
                type="range"
                min={10}
                max={95}
                step={5}
                value={Math.round(overlaySettings.overlayOpacity * 100)}
                onInput={(e) => {
                  const pct = Number.parseInt((e.currentTarget as HTMLInputElement).value, 10) || 75;
                  onUpdateOverlaySettings({ overlayOpacity: pct / 100 });
                }}
              />
              <strong style={{ minWidth: '34px', textAlign: 'right' }}>
                {Math.round(overlaySettings.overlayOpacity * 100)}%
              </strong>
            </div>
            <input
              type="text"
              value={overlaySettings.overlayMessage}
              placeholder="Pesan overlay..."
              onInput={(e) =>
                onUpdateOverlaySettings({
                  overlayMessage: (e.currentTarget as HTMLInputElement).value,
                })
              }
            />
            <label class="checkbox-row" style={{ fontSize: '11px' }}>
              <input
                type="checkbox"
                checked={overlaySettings.showOverlayOnRun}
                onChange={(e) =>
                  onUpdateOverlaySettings({
                    showOverlayOnRun: (e.currentTarget as HTMLInputElement).checked,
                  })
                }
              />
              <span>Tampilkan overlay otomatis saat skenario berjalan</span>
            </label>
            <div class="toolbar-row">
              <button
                type="button"
                class="btn-primary"
                onClick={() =>
                  onOverlayShow(overlaySettings.overlayOpacity, overlaySettings.overlayMessage)
                }
              >
                <IconLayers size={12} />
                <span>Terapkan</span>
              </button>
              <button type="button" onClick={onOverlayHide}>
                Sembunyi
              </button>
            </div>
          </div>
        ) : tab === 'var' ? (
          <div class="info-box">
            {activeLoop && (
              <div class="loop-status-badge">
                Loop ({activeLoop.mode}) · Iterasi {activeLoop.iteration}/{activeLoop.maxIterations} ·
                Depth {activeLoop.depth}
              </div>
            )}
            {varEntries.length === 0 ? (
              <div class="muted">Belum ada variabel runtime. Jalankan getVariable atau setVariable.</div>
            ) : (
              <table class="var-table">
                <thead>
                  <tr>
                    <th>Variabel</th>
                    <th>Nilai</th>
                  </tr>
                </thead>
                <tbody>
                  {varEntries.map(([k, v]) => {
                    const info = formatVarPreview(v);
                    const isExpanded = Boolean(expandedVars[k]);
                    const extraHidden = Math.max(0, info.length - VAR_EXPANDED_CAP);
                    return (
                      <tr key={k}>
                        <td class="var-key">{`{{${k}}}`}</td>
                        <td>
                          <div class="var-val-cell">
                            {info.truncated ? (
                              isExpanded ? (
                                <pre class="var-val-expanded">
                                  {v.slice(0, VAR_EXPANDED_CAP)}
                                  {extraHidden > 0
                                    ? `\n... (+${extraHidden.toLocaleString('id-ID')} karakter lagi; klik Salin untuk teks penuh)`
                                    : ''}
                                </pre>
                              ) : (
                                <span class="var-val-preview">{info.preview}</span>
                              )
                            ) : (
                              <span class="var-val-preview">{v}</span>
                            )}
                            <div class="var-val-actions">
                              {info.truncated && (
                                <>
                                  <span class="var-len-badge">
                                    {info.length.toLocaleString('id-ID')} kar.
                                  </span>
                                  <button
                                    type="button"
                                    class="btn-icon"
                                    onClick={() =>
                                      setExpandedVars((prev) => ({ ...prev, [k]: !isExpanded }))
                                    }
                                  >
                                    {isExpanded ? 'Ringkas' : 'Lihat'}
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                class="btn-icon"
                                title="Salin nilai variabel"
                                onClick={() => void handleCopyVar(k, v)}
                              >
                                {copiedVarKey === k ? 'Disalin' : 'Salin'}
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        ) : (
          <div class="info-box">
            <div>
              <strong>Full Auto</strong> v1.0.0 (Siap Pakai — DOM, CDP, Dataset, Picker & Recorder)
            </div>
            <div>100% lokal untuk pemakaian pribadi & kantor. Tanpa login, kuota, atau pembayaran.</div>
            <div>
              Skenario tersimpan: <strong>{scenarioCount}</strong> · Step aktif:{' '}
              <strong>{activeStepCount}</strong>
            </div>
            <div>
              Sandbox uji:{' '}
              <a href={SANDBOX_URL} target="_blank" rel="noreferrer">
                didenkuswendi.github.io/ghosthands-index
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
