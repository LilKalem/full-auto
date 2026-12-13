import { useEffect, useRef, useState } from 'preact/hooks';
import { ACTION_CATALOG, getActionMeta } from '../../shared/actions';
import { createStep } from '../../shared/schema';
import type {
  ActionType,
  FolderItem,
  PickedElementInfo,
  StepItem,
  SuggestedElement,
} from '../../shared/types';
import { IconCrosshair, IconSparkles, IconStar, IconX } from './Icons';

interface ActionModalProps {
  initialStep: StepItem | null;
  defaultFolderId: string | null;
  folders: FolderItem[];
  nextOrder: number;
  datasetHeaders: string[];
  knownVariables: string[];
  favoriteActions: ActionType[];
  onToggleFavorite: (action: ActionType) => void;
  pickerActive: boolean;
  pickedItem: PickedElementInfo | null;
  onConsumePickedItem: () => void;
  onStartPick: () => void;
  onStopPick: () => void;
  suggestItems: SuggestedElement[] | null;
  suggestLoading: boolean;
  onScanSuggest: () => void;
  onClearSuggest: () => void;
  onSave: (step: StepItem) => void;
  onClose: () => void;
}

const CATEGORIES = [
  { id: 'all', label: 'Semua' },
  { id: 'favorite', label: '★ Favorit' },
  { id: 'mouse', label: 'Mouse' },
  { id: 'browser', label: 'Browser' },
  { id: 'keyboard', label: 'Keyboard' },
  { id: 'form', label: 'Form' },
  { id: 'wait', label: 'Tunggu' },
  { id: 'loop', label: 'Loop' },
  { id: 'logic', label: 'Logic' },
  { id: 'variable', label: 'Variabel' },
  { id: 'advanced', label: 'Advanced' },
] as const;

export function ActionModal({
  initialStep,
  defaultFolderId,
  folders,
  nextOrder,
  datasetHeaders,
  knownVariables,
  favoriteActions,
  onToggleFavorite,
  pickerActive,
  pickedItem,
  onConsumePickedItem,
  onStartPick,
  onStopPick,
  suggestItems,
  suggestLoading,
  onScanSuggest,
  onClearSuggest,
  onSave,
  onClose,
}: ActionModalProps) {
  const [category, setCategory] = useState<string>('all');
  const [action, setAction] = useState<ActionType>(initialStep?.action ?? 'click');
  const [folderId, setFolderId] = useState<string | null>(
    initialStep ? initialStep.folderId : defaultFolderId
  );
  const [param, setParam] = useState(initialStep?.param ?? '');
  const [extra, setExtra] = useState(initialStep?.extra ?? '');
  const [label, setLabel] = useState(initialStep?.label ?? '');
  const [lastFocused, setLastFocused] = useState<'param' | 'extra'>('param');
  const [showPlaceholders, setShowPlaceholders] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(Boolean(initialStep?.options));
  const [suggestFilter, setSuggestFilter] = useState('');

  const [condition, setCondition] = useState(initialStep?.options?.condition ?? '');
  const [retryCount, setRetryCount] = useState(initialStep?.options?.retryCount ?? 0);
  const [retryDelayMs, setRetryDelayMs] = useState(initialStep?.options?.retryDelayMs ?? 1000);
  const [timeoutMs, setTimeoutMs] = useState(
    initialStep?.options?.timeoutMs !== undefined ? String(initialStep.options.timeoutMs) : ''
  );
  const [delayAfterMs, setDelayAfterMs] = useState(
    initialStep?.options?.delayAfterMs !== undefined ? String(initialStep.options.delayAfterMs) : ''
  );
  const [continueOnError, setContinueOnError] = useState(
    initialStep?.options?.continueOnError ?? false
  );
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (!pickedItem) return;
    if (action === 'click_by_text' && pickedItem.text) {
      setParam(pickedItem.text);
    } else {
      setParam(pickedItem.selector);
    }
    setValidationError(null);
    onConsumePickedItem();
  }, [pickedItem, action, onConsumePickedItem]);

  const pickerActiveRef = useRef(pickerActive);
  const onStopPickRef = useRef(onStopPick);
  pickerActiveRef.current = pickerActive;
  onStopPickRef.current = onStopPick;

  useEffect(() => {
    return () => {
      if (pickerActiveRef.current) {
        onStopPickRef.current();
      }
    };
  }, []);

  const meta = getActionMeta(action);
  const favSet = new Set(favoriteActions);
  const filteredActions =
    category === 'all'
      ? ACTION_CATALOG
      : category === 'favorite'
        ? ACTION_CATALOG.filter((item) => favSet.has(item.id))
        : ACTION_CATALOG.filter((item) => item.category === category);

  const sFilter = suggestFilter.trim().toLowerCase();
  const visibleSuggestItems = (suggestItems ?? []).filter((item) => {
    if (!sFilter) return true;
    return `${item.label} ${item.selector} ${item.tag} ${item.text}`.toLowerCase().includes(sFilter);
  });

  const placeholderTokens = Array.from(
    new Set([
      'A1',
      'A2+',
      'A+1',
      'line',
      'row',
      ...datasetHeaders,
      ...knownVariables,
    ])
  );

  const insertToken = (token: string) => {
    const wrapped = `{{${token}}}`;
    if (lastFocused === 'extra' && meta.hasExtra) {
      setExtra((prev) => `${prev}${wrapped}`);
    } else {
      setParam((prev) => `${prev}${wrapped}`);
      setValidationError(null);
    }
  };

  const handleSubmit = (e: Event) => {
    e.preventDefault();
    if (!meta.paramOptional && !param.trim()) {
      setValidationError(`${meta.paramLabel} wajib diisi.`);
      return;
    }

    const options: StepItem['options'] = {};
    if (condition.trim()) {
      options.condition = condition.trim();
    }
    if (retryCount > 0) {
      options.retryCount = retryCount;
      options.retryDelayMs = Math.max(0, retryDelayMs);
    }
    const parsedTimeout = Number.parseInt(timeoutMs, 10);
    if (Number.isFinite(parsedTimeout) && parsedTimeout > 0) {
      options.timeoutMs = parsedTimeout;
    }
    const parsedDelayAfter = Number.parseInt(delayAfterMs, 10);
    if (Number.isFinite(parsedDelayAfter) && parsedDelayAfter >= 0) {
      options.delayAfterMs = parsedDelayAfter;
    }
    if (continueOnError) {
      options.continueOnError = true;
    }

    const cleanOptions = Object.keys(options).length > 0 ? options : undefined;

    if (initialStep) {
      onSave({
        ...initialStep,
        folderId,
        action,
        param: param.trim(),
        extra: meta.hasExtra && extra !== '' ? extra : undefined,
        label: label.trim() || undefined,
        options: cleanOptions,
      });
    } else {
      onSave(
        createStep({
          folderId,
          action,
          param: param.trim(),
          extra: meta.hasExtra && extra !== '' ? extra : undefined,
          label: label.trim() || undefined,
          order: nextOrder,
          options: cleanOptions,
        })
      );
    }
  };

  return (
    <div class="modal-backdrop" onClick={onClose}>
      <form class="modal-card" onSubmit={handleSubmit} onClick={(e) => e.stopPropagation()}>
        <div class="modal-title">
          <span>{initialStep ? 'Edit Step' : 'Tambah Step Baru'}</span>
          <button type="button" class="btn-icon" onClick={onClose}>
            ✕
          </button>
        </div>

        <div class="pill-row">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              class={`pill-btn ${category === cat.id ? 'active' : ''}`}
              onClick={() => setCategory(cat.id)}
            >
              {cat.label}
            </button>
          ))}
        </div>

        <div class="action-grid">
          {filteredActions.length === 0 ? (
            <div class="muted" style={{ gridColumn: '1 / -1', padding: '6px 2px' }}>
              Belum ada aksi favorit. Klik ikon bintang ★ pada kartu aksi untuk menyematkan.
            </div>
          ) : (
            filteredActions.map((item) => {
              const isFav = favSet.has(item.id);
              return (
                <div
                  key={item.id}
                  class={`action-tile-wrap ${action === item.id ? 'active' : ''}`}
                >
                  <button
                    type="button"
                    class="action-tile-main"
                    onClick={() => {
                      setAction(item.id);
                      setValidationError(null);
                    }}
                  >
                    <span class="action-tile-name">{item.label}</span>
                    <span class="action-tile-id">{item.id}</span>
                  </button>
                  <button
                    type="button"
                    class={`fav-star-btn ${isFav ? 'active' : ''}`}
                    aria-label={isFav ? `Hapus ${item.label} dari Favorit` : `Simpan ${item.label} ke Favorit`}
                    title={isFav ? 'Lepas dari Favorit' : 'Pin ke Favorit'}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleFavorite(item.id);
                    }}
                  >
                    <IconStar size={12} filled={isFav} />
                  </button>
                </div>
              );
            })
          )}
        </div>

        {folders.length > 0 && (
          <div class="field">
            <label>Lokasi Folder</label>
            <select
              value={folderId ?? ''}
              onChange={(e) => {
                const v = (e.currentTarget as HTMLSelectElement).value;
                setFolderId(v || null);
              }}
            >
              <option value="">(Root — di luar folder)</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name} {f.isSubroutine ? '(fn)' : ''}
                </option>
              ))}
            </select>
          </div>
        )}

        <div class="field">
          <label>{meta.paramLabel}</label>
          <input
            type="text"
            value={param}
            placeholder={meta.paramPlaceholder}
            onFocus={() => setLastFocused('param')}
            onInput={(e) => {
              setParam((e.currentTarget as HTMLInputElement).value);
              setValidationError(null);
            }}
          />
          {action === 'call_folder' && folders.length > 0 && (
            <div class="placeholder-menu" style={{ marginTop: '4px' }}>
              {folders.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  class="placeholder-chip"
                  onClick={() => {
                    setParam(f.name);
                    setValidationError(null);
                  }}
                >
                  {f.name}
                </button>
              ))}
            </div>
          )}
        </div>

        {meta.hasExtra && (
          <div class="field">
            <label>{meta.extraLabel}</label>
            {action === 'type' ? (
              <textarea
                rows={2}
                value={extra}
                placeholder={meta.extraPlaceholder}
                onFocus={() => setLastFocused('extra')}
                onInput={(e) => setExtra((e.currentTarget as HTMLTextAreaElement).value)}
              />
            ) : (
              <input
                type="text"
                value={extra}
                placeholder={meta.extraPlaceholder}
                onFocus={() => setLastFocused('extra')}
                onInput={(e) => setExtra((e.currentTarget as HTMLInputElement).value)}
              />
            )}
          </div>
        )}

        <div class="field">
          <label>Label catatan (opsional)</label>
          <input
            type="text"
            value={label}
            placeholder="Misal: Isi kolom nama pelanggan"
            onInput={(e) => setLabel((e.currentTarget as HTMLInputElement).value)}
          />
        </div>

        <div class="toolbar-row">
          <button
            type="button"
            class={pickerActive ? 'btn-danger' : ''}
            onClick={() => (pickerActive ? onStopPick() : onStartPick())}
          >
            <IconCrosshair size={12} />
            <span>{pickerActive ? 'Batal Pick' : 'Pick'}</span>
          </button>
          <button
            type="button"
            disabled={suggestLoading}
            onClick={() => {
              setSuggestFilter('');
              onScanSuggest();
            }}
          >
            <IconSparkles size={12} />
            <span>{suggestLoading ? 'Memindai...' : 'Suggest'}</span>
          </button>
          <button type="button" onClick={() => setShowPlaceholders((v) => !v)}>
            {'{ }'} Placeholder
          </button>
          <button type="button" onClick={() => setShowHelp((v) => !v)}>
            ? {showHelp ? 'Tutup Bantuan' : 'Bantuan'}
          </button>
          <button type="button" onClick={() => setShowAdvanced((v) => !v)}>
            {showAdvanced ? '▾' : '▸'} Opsi Lanjutan
          </button>
        </div>

        {pickerActive && (
          <div class="alert-banner">
            <span>Mode Pick aktif — klik elemen pada halaman tab aktif (Esc untuk batal).</span>
          </div>
        )}

        {suggestItems !== null && (
          <div class="suggest-panel">
            <div style={{ display: 'flex', gap: '5px', alignItems: 'center' }}>
              <input
                type="text"
                placeholder="Filter elemen halaman..."
                value={suggestFilter}
                onInput={(e) => setSuggestFilter((e.currentTarget as HTMLInputElement).value)}
              />
              <button type="button" class="btn-icon" title="Tutup Suggest" onClick={onClearSuggest}>
                <IconX size={11} />
              </button>
            </div>
            {visibleSuggestItems.length === 0 ? (
              <div class="muted">Tidak ada elemen interaktif yang cocok.</div>
            ) : (
              visibleSuggestItems.map((item) => (
                <button
                  key={item.selector}
                  type="button"
                  class="suggest-item"
                  onClick={() => {
                    if (action === 'click_by_text' && item.text) {
                      setParam(item.text);
                    } else {
                      setParam(item.selector);
                    }
                    setValidationError(null);
                    onClearSuggest();
                  }}
                >
                  <div class="suggest-meta">
                    <span class="suggest-label">
                      {item.label} {item.inShadowDom ? '(Shadow DOM)' : ''}
                    </span>
                    <span class="suggest-selector">{item.selector}</span>
                  </div>
                  <span class="action-badge">{item.tag}</span>
                </button>
              ))
            )}
          </div>
        )}

        {showPlaceholders && (
          <div class="placeholder-menu">
            {placeholderTokens.map((token) => (
              <button
                key={token}
                type="button"
                class="placeholder-chip"
                onClick={() => insertToken(token)}
              >
                {`{{${token}}}`}
              </button>
            ))}
          </div>
        )}

        {showHelp && (
          <div class="help-card">
            <div>{meta.helpText}</div>
            <div>
              Contoh: <code>{meta.example}</code>
            </div>
          </div>
        )}

        {showAdvanced && (
          <div class="help-card" style={{ gap: '6px' }}>
            <div class="field">
              <label>Kondisi eksekusi step (opsional — skip jika false)</label>
              <input
                type="text"
                placeholder="exists #modal / var aktif == ya"
                value={condition}
                onInput={(e) => setCondition((e.currentTarget as HTMLInputElement).value)}
              />
            </div>
            <div class="grid-2">
              <div class="field">
                <label>Retry jika gagal</label>
                <input
                  type="number"
                  min={0}
                  max={10}
                  value={retryCount}
                  onInput={(e) =>
                    setRetryCount(Number.parseInt((e.currentTarget as HTMLInputElement).value, 10) || 0)
                  }
                />
              </div>
              <div class="field">
                <label>Jeda retry (ms)</label>
                <input
                  type="number"
                  min={0}
                  step={100}
                  value={retryDelayMs}
                  onInput={(e) =>
                    setRetryDelayMs(
                      Number.parseInt((e.currentTarget as HTMLInputElement).value, 10) || 0
                    )
                  }
                />
              </div>
            </div>
            <div class="grid-2">
              <div class="field">
                <label>Timeout khusus (ms)</label>
                <input
                  type="number"
                  min={100}
                  step={500}
                  placeholder="Default skenario"
                  value={timeoutMs}
                  onInput={(e) => setTimeoutMs((e.currentTarget as HTMLInputElement).value)}
                />
              </div>
              <div class="field">
                <label>Jeda sesudah step (ms)</label>
                <input
                  type="number"
                  min={0}
                  step={100}
                  placeholder="Default skenario"
                  value={delayAfterMs}
                  onInput={(e) => setDelayAfterMs((e.currentTarget as HTMLInputElement).value)}
                />
              </div>
            </div>
            <label class="checkbox-row">
              <input
                type="checkbox"
                checked={continueOnError}
                onChange={(e) => setContinueOnError((e.currentTarget as HTMLInputElement).checked)}
              />
              <span>Lanjutkan eksekusi walau step ini error</span>
            </label>
          </div>
        )}

        {validationError && <div class="alert-banner error">{validationError}</div>}

        <div class="modal-footer">
          <button type="button" onClick={onClose}>
            Batal
          </button>
          <button type="submit" class="btn-primary">
            {initialStep ? 'Simpan Perubahan' : '+ Tambah Step'}
          </button>
        </div>
      </form>
    </div>
  );
}
