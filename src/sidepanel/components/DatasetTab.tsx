import { useEffect, useRef, useState } from 'preact/hooks';
import {
  cloneSnapshot,
  createDatasetHistory,
  pushHistory,
  redoHistory,
  undoHistory,
  type DatasetHistory,
  type DatasetSnapshot,
} from '../../shared/dataset-history';
import {
  createDummyDataset,
  exportXlsxBlob,
  importXlsxData,
  normalizeGrid,
  parseCsv,
  parseTsvPaste,
  parseTxtLines,
  stringifyCsv,
} from '../../shared/dataset-io';
import { appendPickedValueToRows, applyAutoMapColumnToRows } from '../../shared/dataset-pick';
import { indexToColLetters } from '../../shared/template';
import type {
  DatasetIndexEntry,
  DatasetModel,
  PickedElementInfo,
  PickerMode,
} from '../../shared/types';
import {
  IconCheck,
  IconCrosshair,
  IconDownload,
  IconEraser,
  IconMinus,
  IconPencil,
  IconPlus,
  IconRedo,
  IconSparkles,
  IconTable,
  IconTrash,
  IconUndo,
  IconUpload,
  IconX,
} from './Icons';
import { SearchableSelect } from './SearchableSelect';

interface DatasetTabProps {
  index: DatasetIndexEntry[];
  dataset: DatasetModel;
  onSelectDataset: (id: string) => void;
  onCreateDataset: () => void;
  onRenameDataset: (name: string) => void;
  onDeleteDataset: () => void;
  onSaveDataset: (dataset: DatasetModel) => void;
  pickerMode: PickerMode | null;
  onStartPickData: () => void;
  onStartAutoMap: () => void;
  onStopPicker: () => void;
  incomingPickDataQueue: PickedElementInfo[];
  onConsumePickDataQueue: () => void;
  incomingAutoMap: { seq: number; selector: string; values: string[]; headerHint?: string } | null;
  onConsumeAutoMap: () => void;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const CELL_DEBOUNCE_MS = 600;

export function DatasetTab({
  index,
  dataset,
  onSelectDataset,
  onCreateDataset,
  onRenameDataset,
  onDeleteDataset,
  onSaveDataset,
  pickerMode,
  onStartPickData,
  onStartAutoMap,
  onStopPicker,
  incomingPickDataQueue,
  onConsumePickDataQueue,
  incomingAutoMap,
  onConsumeAutoMap,
}: DatasetTabProps) {
  const [notice, setNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);
  const [history, setHistory] = useState<DatasetHistory>(() => createDatasetHistory(50));
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState(dataset.name);
  const [confirmAction, setConfirmAction] = useState<'delete' | 'clear' | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const activeColRef = useRef<number>(0);
  const pendingCellBaseRef = useRef<DatasetSnapshot | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const latestSnapshotRef = useRef<DatasetSnapshot>({ hasHeader: dataset.hasHeader, rows: dataset.rows });

  const colCount = Math.max(
    1,
    dataset.rows.reduce((max, row) => Math.max(max, row.length), 0)
  );
  const rows = dataset.rows.length > 0 ? normalizeGrid(dataset.rows, colCount) : [['']];
  latestSnapshotRef.current = { hasHeader: dataset.hasHeader, rows };

  useEffect(() => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    pendingCellBaseRef.current = null;
    setHistory(createDatasetHistory(50));
    setRenaming(false);
    setConfirmAction(null);
  }, [dataset.id]);

  useEffect(() => {
    if (renaming) {
      window.setTimeout(() => {
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
      }, 0);
    }
  }, [renaming]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  const safeSlug = dataset.name.toLowerCase().replace(/[^a-z0-9-_]+/g, '-') || 'dataset';

  /** Synchronously flushes any pending cell edit session into history and returns the fresh history object. */
  const flushPendingCellHistorySync = (baseHistory: DatasetHistory): DatasetHistory => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    const base = pendingCellBaseRef.current;
    if (!base) return baseHistory;
    pendingCellBaseRef.current = null;
    return pushHistory(baseHistory, base, latestSnapshotRef.current);
  };

  const commitRows = (
    nextRows: string[][],
    nextHeader = dataset.hasHeader,
    recordHistory = true
  ) => {
    if (recordHistory) {
      const effectiveHistory = flushPendingCellHistorySync(history);
      const prevSnapshot: DatasetSnapshot = { hasHeader: dataset.hasHeader, rows };
      const nextSnapshot: DatasetSnapshot = { hasHeader: nextHeader, rows: nextRows };
      setHistory(pushHistory(effectiveHistory, prevSnapshot, nextSnapshot));
    }
    latestSnapshotRef.current = { hasHeader: nextHeader, rows: nextRows };
    onSaveDataset({
      ...dataset,
      hasHeader: nextHeader,
      rows: nextRows,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleUndo = () => {
    const effectiveHistory = flushPendingCellHistorySync(history);
    const current: DatasetSnapshot = { hasHeader: dataset.hasHeader, rows };
    const result = undoHistory(effectiveHistory, current);
    if (!result) return;
    setHistory(result.history);
    onSaveDataset({
      ...dataset,
      hasHeader: result.snapshot.hasHeader,
      rows: result.snapshot.rows,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleRedo = () => {
    const effectiveHistory = flushPendingCellHistorySync(history);
    const current: DatasetSnapshot = { hasHeader: dataset.hasHeader, rows };
    const result = redoHistory(effectiveHistory, current);
    if (!result) return;
    setHistory(result.history);
    onSaveDataset({
      ...dataset,
      hasHeader: result.snapshot.hasHeader,
      rows: result.snapshot.rows,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (renaming) return;
    const mod = e.ctrlKey || e.metaKey;
    if (!mod) return;
    const key = e.key.toLowerCase();
    if (key === 'z' && !e.shiftKey) {
      if (history.past.length > 0 || pendingCellBaseRef.current) {
        e.preventDefault();
        handleUndo();
      }
    } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
      if (history.future.length > 0) {
        e.preventDefault();
        handleRedo();
      }
    }
  };

  const submitRename = () => {
    const trimmed = renameDraft.trim();
    if (trimmed && trimmed !== dataset.name) {
      onRenameDataset(trimmed);
    }
    setRenaming(false);
  };

  const handleCellFocus = (cIdx: number) => {
    activeColRef.current = cIdx;
    if (!pendingCellBaseRef.current) {
      pendingCellBaseRef.current = cloneSnapshot({ hasHeader: dataset.hasHeader, rows });
    }
  };

  const handleCellBlur = () => {
    setHistory((prev) => flushPendingCellHistorySync(prev));
  };

  const handleCellChange = (rIdx: number, cIdx: number, value: string) => {
    if (!pendingCellBaseRef.current) {
      pendingCellBaseRef.current = cloneSnapshot({ hasHeader: dataset.hasHeader, rows });
    }

    const next = rows.map((row, r) =>
      r === rIdx ? row.map((cell, c) => (c === cIdx ? value : cell)) : row
    );
    latestSnapshotRef.current = { hasHeader: dataset.hasHeader, rows: next };
    commitRows(next, dataset.hasHeader, false);

    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      setHistory((prev) => flushPendingCellHistorySync(prev));
    }, CELL_DEBOUNCE_MS);
  };

  const handleCellPaste = (e: ClipboardEvent, startRow: number, startCol: number) => {
    const text = e.clipboardData?.getData('text/plain') ?? '';
    if (!text.includes('\t') && !text.includes('\n')) return;

    const pasted = parseTsvPaste(text);
    if (pasted.length === 0) return;

    e.preventDefault();
    const pastedCols = pasted.reduce((max, r) => Math.max(max, r.length), 0);
    const neededRows = Math.max(rows.length, startRow + pasted.length);
    const neededCols = Math.max(colCount, startCol + pastedCols);

    const next = Array.from({ length: neededRows }, (_, r) =>
      Array.from({ length: neededCols }, (_, c) => rows[r]?.[c] ?? '')
    );

    for (let r = 0; r < pasted.length; r++) {
      for (let c = 0; c < pasted[r].length; c++) {
        next[startRow + r][startCol + c] = pasted[r][c];
      }
    }

    commitRows(next);
    setNotice({
      kind: 'info',
      text: `Paste berhasil: ${pasted.length} baris × ${pastedCols} kolom.`,
    });
  };

  const handleAddRow = () => {
    commitRows([...rows, Array.from({ length: colCount }, () => '')]);
  };

  const handleAddCol = () => {
    commitRows(rows.map((row) => [...row, '']));
  };

  const handleRemoveLastRow = () => {
    if (rows.length <= 1) return;
    commitRows(rows.slice(0, -1));
  };

  const handleRemoveLastCol = () => {
    if (colCount <= 1) return;
    commitRows(rows.map((row) => row.slice(0, -1)));
  };

  const handleLoadDummy = () => {
    const dummy = createDummyDataset();
    commitRows(dummy.rows, dummy.hasHeader);
    setNotice({ kind: 'info', text: 'Data dummy dimuat (bisa dibatalkan dengan Undo).' });
  };

  const handleImportFile = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    try {
      const lowerName = file.name.toLowerCase();
      let importedRows: string[][] = [];

      if (lowerName.endsWith('.xlsx')) {
        importedRows = await importXlsxData(file);
      } else if (lowerName.endsWith('.txt')) {
        importedRows = parseTxtLines(await file.text());
      } else {
        importedRows = parseCsv(await file.text());
      }

      if (importedRows.length === 0) {
        setNotice({ kind: 'error', text: 'File kosong atau tidak berisi baris data valid.' });
        return;
      }

      commitRows(importedRows);
      setNotice({
        kind: 'info',
        text: `Impor "${file.name}" berhasil (${importedRows.length} baris × ${importedRows[0].length} kolom).`,
      });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: `Gagal impor "${file.name}": ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  };

  const handleExportCsv = () => {
    const csv = stringifyCsv(rows);
    downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${safeSlug}.csv`);
    setNotice({ kind: 'info', text: `Export "${safeSlug}.csv" selesai.` });
  };

  const handleExportXlsx = async () => {
    try {
      const blob = await exportXlsxBlob(rows);
      downloadBlob(blob, `${safeSlug}.xlsx`);
      setNotice({ kind: 'info', text: `Export "${safeSlug}.xlsx" selesai.` });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: `Gagal export .xlsx: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  };

  useEffect(() => {
    if (incomingPickDataQueue.length === 0) return;
    let workingRows = latestSnapshotRef.current.rows;
    const hasHeader = latestSnapshotRef.current.hasHeader;
    let addedCount = 0;
    let lastCell = '';

    for (const item of incomingPickDataQueue) {
      const rawVal = item.value || item.text;
      if (!rawVal.trim()) continue;
      const res = appendPickedValueToRows(
        workingRows,
        hasHeader,
        rawVal,
        activeColRef.current,
        item.tag
      );
      workingRows = res.rows;
      addedCount++;
      lastCell = `${indexToColLetters(res.colIndex)}${res.rowIndex + 1}`;
    }

    if (addedCount > 0) {
      commitRows(workingRows, hasHeader);
      setNotice({
        kind: 'info',
        text:
          addedCount === 1
            ? `Pick Data: nilai masuk ke ${lastCell}.`
            : `Pick Data: ${addedCount} nilai ditambahkan (terakhir ${lastCell}).`,
      });
    } else {
      setNotice({
        kind: 'info',
        text: 'Pick Data: elemen yang diklik tidak memiliki teks/nilai.',
      });
    }
    onConsumePickDataQueue();
  }, [incomingPickDataQueue]);

  useEffect(() => {
    if (!incomingAutoMap) return;
    const res = applyAutoMapColumnToRows(
      latestSnapshotRef.current.rows,
      latestSnapshotRef.current.hasHeader,
      incomingAutoMap.values,
      incomingAutoMap.headerHint,
      activeColRef.current
    );
    commitRows(res.rows);
    setNotice({
      kind: 'info',
      text: `Auto Map: ${res.addedCount} item (${incomingAutoMap.selector}) masuk ke kolom ${indexToColLetters(res.colIndex)}.`,
    });
    onConsumeAutoMap();
  }, [incomingAutoMap?.seq]);

  const canUndo = history.past.length > 0 || pendingCellBaseRef.current !== null;
  const canRedo = history.future.length > 0;

  return (
    <div class="main-pane" onKeyDown={handleKeyDown}>
      <div class="scenario-bar">
        {renaming ? (
          <>
            <input
              ref={renameInputRef}
              type="text"
              class="inline-edit-input"
              value={renameDraft}
              onInput={(e) => setRenameDraft((e.currentTarget as HTMLInputElement).value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  submitRename();
                } else if (e.key === 'Escape') {
                  setRenaming(false);
                }
              }}
            />
            <button type="button" class="btn-icon btn-primary" title="Simpan nama" onClick={submitRename}>
              <IconCheck />
            </button>
            <button type="button" class="btn-icon" title="Batal" onClick={() => setRenaming(false)}>
              <IconX />
            </button>
          </>
        ) : (
          <>
            <SearchableSelect
              value={dataset.id}
              options={index.map((item) => ({
                value: item.id,
                label: `${item.name} (${item.rowCount}×${item.colCount})`,
              }))}
              searchPlaceholder="Cari dataset..."
              emptyText="Dataset tidak ditemukan"
              onChange={onSelectDataset}
            />
            <button type="button" class="btn-icon" title="Dataset baru" onClick={onCreateDataset}>
              <IconPlus />
            </button>
            <button
              type="button"
              class="btn-icon"
              title="Ganti nama dataset"
              onClick={() => {
                setRenameDraft(dataset.name);
                setRenaming(true);
              }}
            >
              <IconPencil />
            </button>
            <button
              type="button"
              class="btn-icon"
              title="Hapus dataset"
              onClick={() => setConfirmAction('delete')}
            >
              <IconTrash />
            </button>
          </>
        )}
      </div>

      {confirmAction === 'delete' && (
        <div class="alert-banner warn">
          <span>Hapus dataset "{dataset.name}"?</span>
          <div class="alert-actions">
            <button
              type="button"
              class="btn-danger btn-icon"
              onClick={() => {
                setConfirmAction(null);
                onDeleteDataset();
              }}
            >
              Hapus
            </button>
            <button type="button" class="btn-icon" onClick={() => setConfirmAction(null)}>
              Batal
            </button>
          </div>
        </div>
      )}

      {confirmAction === 'clear' && (
        <div class="alert-banner warn">
          <span>Kosongkan semua sel dataset?</span>
          <div class="alert-actions">
            <button
              type="button"
              class="btn-danger btn-icon"
              onClick={() => {
                setConfirmAction(null);
                commitRows([Array.from({ length: colCount }, () => '')]);
              }}
            >
              Kosongkan
            </button>
            <button type="button" class="btn-icon" onClick={() => setConfirmAction(null)}>
              Batal
            </button>
          </div>
        </div>
      )}

      <div class="dataset-meta">
        <span>
          <strong>
            {rows.length} baris × {colCount} kolom
          </strong>
        </span>
        <label class="checkbox-row" style={{ fontSize: '11px' }}>
          <input
            type="checkbox"
            checked={dataset.hasHeader}
            onChange={(e) => commitRows(rows, (e.currentTarget as HTMLInputElement).checked)}
          />
          <span>Header: {dataset.hasHeader ? 'ON' : 'OFF'}</span>
        </label>
      </div>

      <div class="toolbar-row" style={{ alignItems: 'center' }}>
        <div class="stepper-group">
          <span class="stepper-label">Baris</span>
          <button
            type="button"
            class="stepper-btn"
            disabled={rows.length <= 1}
            title="Hapus baris terakhir"
            onClick={handleRemoveLastRow}
          >
            <IconMinus size={12} />
          </button>
          <button
            type="button"
            class="stepper-btn"
            title="Tambah baris"
            onClick={handleAddRow}
          >
            <IconPlus size={12} />
          </button>
        </div>

        <div class="stepper-group">
          <span class="stepper-label">Kolom</span>
          <button
            type="button"
            class="stepper-btn"
            disabled={colCount <= 1}
            title="Hapus kolom terakhir"
            onClick={handleRemoveLastCol}
          >
            <IconMinus size={12} />
          </button>
          <button
            type="button"
            class="stepper-btn"
            title="Tambah kolom"
            onClick={handleAddCol}
          >
            <IconPlus size={12} />
          </button>
        </div>

        <span class="toolbar-spacer" />

        <button
          type="button"
          class="btn-icon"
          disabled={!canUndo}
          title="Undo (Ctrl+Z)"
          onClick={handleUndo}
        >
          <IconUndo />
        </button>
        <button
          type="button"
          class="btn-icon"
          disabled={!canRedo}
          title="Redo (Ctrl+Y)"
          onClick={handleRedo}
        >
          <IconRedo />
        </button>
      </div>

      <div class="toolbar-row">
        <button
          type="button"
          class="btn-primary"
          title="Import .xlsx / .csv / .txt"
          onClick={() => fileInputRef.current?.click()}
        >
          <IconUpload />
          <span>Import</span>
        </button>
        <button type="button" title="Export CSV" onClick={handleExportCsv}>
          <IconDownload />
          <span>CSV</span>
        </button>
        <button type="button" title="Export .xlsx" onClick={() => void handleExportXlsx()}>
          <IconTable />
          <span>.xlsx</span>
        </button>
        <button type="button" title="Isi Data Dummy" onClick={handleLoadDummy}>
          <IconSparkles />
          <span>Dummy</span>
        </button>
        <button
          type="button"
          class={pickerMode === 'pick_data' ? 'btn-danger' : ''}
          title="Ambil teks elemen langsung ke kolom aktif"
          onClick={() => (pickerMode === 'pick_data' ? onStopPicker() : onStartPickData())}
        >
          <IconCrosshair size={12} />
          <span>{pickerMode === 'pick_data' ? 'Selesai Pick' : 'Pick Data'}</span>
        </button>
        <button
          type="button"
          class={pickerMode === 'auto_map' ? 'btn-danger' : ''}
          title="Klik 2 item sejenis di halaman untuk tarik semua kolom otomatis"
          onClick={() => (pickerMode === 'auto_map' ? onStopPicker() : onStartAutoMap())}
        >
          <IconSparkles size={12} />
          <span>{pickerMode === 'auto_map' ? 'Batal Map' : 'Auto Map'}</span>
        </button>
        <button type="button" title="Kosongkan Dataset" onClick={() => setConfirmAction('clear')}>
          <IconEraser />
          <span>Clear</span>
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.csv,.txt,text/csv,text/plain"
          style={{ display: 'none' }}
          onChange={handleImportFile}
        />
      </div>

      {(pickerMode === 'pick_data' || pickerMode === 'auto_map') && (
        <div class="alert-banner">
          <span>
            {pickerMode === 'pick_data'
              ? `Mode Pick Data aktif — setiap klik masuk ke kolom ${indexToColLetters(activeColRef.current)}.`
              : 'Mode Auto Map aktif — klik 2 item sejenis di halaman (Esc untuk batal).'}
          </span>
          <button type="button" class="btn-icon" onClick={onStopPicker}>
            Selesai
          </button>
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

      <div class="dataset-grid-wrap">
        <table class="dataset-table">
          <thead>
            <tr>
              <th>#</th>
              {Array.from({ length: colCount }, (_, cIdx) => (
                <th key={cIdx}>{indexToColLetters(cIdx)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rIdx) => (
              <tr
                key={rIdx}
                class={dataset.hasHeader && rIdx === 0 ? 'header-row' : undefined}
              >
                <td class="row-num">{rIdx + 1}</td>
                {row.map((cell, cIdx) => (
                  <td key={cIdx}>
                    <input
                      type="text"
                      value={cell}
                      onFocus={() => handleCellFocus(cIdx)}
                      onBlur={handleCellBlur}
                      onInput={(e) =>
                        handleCellChange(rIdx, cIdx, (e.currentTarget as HTMLInputElement).value)
                      }
                      onPaste={(e) => handleCellPaste(e, rIdx, cIdx)}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div class="hint-bar">
        Sintaks: <code>{'{{A1}}'}</code> tetap · <code>{'{{A2+}}'}</code> baris/loop ·{' '}
        <code>{'{{A+1}}'}</code> kolom/loop · <code>{'{{line}}'}</code> ·{' '}
        <code>{'{{NamaKolom}}'}</code>. Bisa langsung <strong>Ctrl+V</strong> dari Excel/Sheets.
      </div>
    </div>
  );
}
