import { useEffect, useRef, useState } from 'preact/hooks';
import { getActionMeta } from '../../shared/actions';
import { detectScenarioCredentials, type CredentialFinding } from '../../shared/credential-scan';
import { duplicateStepInList, hasRunnableRootSteps, renameFolderAndRefs } from '../../shared/scenario-ops';
import { createFolder, exportScenarioJson, validateScenarioFile } from '../../shared/schema';
import type {
  ActionType,
  DatasetIndexEntry,
  DatasetModel,
  FolderItem,
  PickedElementInfo,
  RecorderState,
  RunState,
  ScenarioFile,
  ScenarioIndexEntry,
  StepItem,
  SuggestedElement,
} from '../../shared/types';
import { ActionModal } from './ActionModal';
import {
  IconAlertTriangle,
  IconArrowDown,
  IconArrowUp,
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconCopy,
  IconDownload,
  IconFlask,
  IconFolder,
  IconFolderOpen,
  IconFolderPlus,
  IconPause,
  IconPencil,
  IconPlay,
  IconPlus,
  IconRecord,
  IconStop,
  IconTrash,
  IconUpload,
  IconX,
} from './Icons';
import { SearchableSelect } from './SearchableSelect';

interface ScenarioTabProps {
  index: ScenarioIndexEntry[];
  datasetIndex: DatasetIndexEntry[];
  activeDataset: DatasetModel | null;
  scenario: ScenarioFile;
  runState: RunState;
  onSelectScenario: (id: string) => void;
  onChangeDatasetLink: (datasetId: string | undefined) => void;
  onCreateScenario: () => void;
  onRenameScenario: (name: string) => void;
  onDuplicateScenario: () => void;
  onDeleteScenario: () => void;
  onLoadSandboxDemo: () => void;
  onLoadPhase2Demo: () => void;
  onLoadPhase3Demo: () => void;
  onLoadPhase4Demo: () => void;
  onImportScenario: (imported: ScenarioFile) => void;
  onSaveScenarioData: (steps: StepItem[], folders: FolderItem[]) => void;
  onRun: () => void;
  onRunFromStep: (stepId: string) => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  recorderState: RecorderState;
  onToggleRecorder: () => void;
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
}

function computeVisualDepths(steps: StepItem[]): number[] {
  const depths: number[] = [];
  let depth = 0;
  for (const step of steps) {
    if (step.action === 'loop_end' || step.action === 'if_end') {
      depth = Math.max(0, depth - 1);
      depths.push(depth);
    } else if (step.action === 'else') {
      depths.push(Math.max(0, depth - 1));
    } else if (
      step.action === 'loop_start' ||
      step.action === 'loop_while_start' ||
      step.action === 'if_start'
    ) {
      depths.push(depth);
      depth++;
    } else {
      depths.push(depth);
    }
  }
  return depths;
}

export function ScenarioTab({
  index,
  datasetIndex,
  activeDataset,
  scenario,
  runState,
  onSelectScenario,
  onChangeDatasetLink,
  onCreateScenario,
  onRenameScenario,
  onDuplicateScenario,
  onDeleteScenario,
  onLoadSandboxDemo,
  onLoadPhase2Demo,
  onLoadPhase3Demo,
  onLoadPhase4Demo,
  onImportScenario,
  onSaveScenarioData,
  onRun,
  onRunFromStep,
  onPause,
  onResume,
  onStop,
  recorderState,
  onToggleRecorder,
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
}: ScenarioTabProps) {
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingStep, setEditingStep] = useState<StepItem | null>(null);
  const [defaultModalFolderId, setDefaultModalFolderId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'info' | 'error'; text: string; undo?: () => void } | null>(null);
  const [dragStepId, setDragStepId] = useState<string | null>(null);
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);

  const [renamingScenario, setRenamingScenario] = useState(false);
  const [scenarioNameDraft, setScenarioNameDraft] = useState(scenario.name);
  const [confirmDeleteScenario, setConfirmDeleteScenario] = useState(false);

  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [folderNameDraft, setFolderNameDraft] = useState('');
  const [demoMenuOpen, setDemoMenuOpen] = useState(false);
  const [pendingExportWarnings, setPendingExportWarnings] = useState<CredentialFinding[] | null>(
    null
  );

  const fileInputRef = useRef<HTMLInputElement>(null);
  const scenarioRenameRef = useRef<HTMLInputElement>(null);
  const folderRenameRef = useRef<HTMLInputElement>(null);
  const demoMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setRenamingScenario(false);
    setConfirmDeleteScenario(false);
    setEditingFolderId(null);
    setPendingExportWarnings(null);
  }, [scenario.id]);

  useEffect(() => {
    if (renamingScenario) {
      window.setTimeout(() => {
        scenarioRenameRef.current?.focus();
        scenarioRenameRef.current?.select();
      }, 0);
    }
  }, [renamingScenario]);

  useEffect(() => {
    if (!editingFolderId) return;
    window.setTimeout(() => {
      const input = folderRenameRef.current;
      if (!input) return;
      try {
        input.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch {
        // Fallback for environments without smooth scroll support
      }
      input.focus();
      input.select();
    }, 20);
  }, [editingFolderId]);

  useEffect(() => {
    if (!demoMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (demoMenuRef.current && !demoMenuRef.current.contains(e.target as Node)) {
        setDemoMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [demoMenuOpen]);

  const isPaused = runState.status === 'paused';
  const isRunning =
    runState.status === 'running' || runState.status === 'paused' || runState.status === 'stopping';
  const sortedSteps = scenario.steps.slice().sort((a, b) => a.order - b.order);
  const sortedFolders = scenario.folders.slice().sort((a, b) => a.order - b.order);

  const query = search.trim().toLowerCase();
  const folderMap = new Map(sortedFolders.map((f) => [f.id, f]));

  const stepMatches = (step: StepItem, idx: number): boolean => {
    if (!query) return true;
    const meta = getActionMeta(step.action);
    const folderName = step.folderId ? folderMap.get(step.folderId)?.name ?? '' : '';
    const haystack = `#${idx + 1} ${meta.label} ${step.action} ${step.label ?? ''} ${step.param} ${step.extra ?? ''} ${folderName}`.toLowerCase();
    return haystack.includes(query);
  };

  const knownVariables = Array.from(
    new Set(
      sortedSteps
        .map((s) => {
          if (s.action === 'getVariable' && s.extra?.trim()) return s.extra.trim();
          if (s.action === 'setVariable' && s.param.trim()) return s.param.trim();
          return '';
        })
        .filter(Boolean)
    )
  );

  const datasetHeaders =
    activeDataset?.hasHeader && activeDataset.rows.length > 0
      ? activeDataset.rows[0].map((h) => h.trim()).filter(Boolean)
      : [];

  const rootSteps = sortedSteps.filter((s) => !s.folderId || !folderMap.has(s.folderId));
  const rootDepths = computeVisualDepths(rootSteps);
  const canRun = hasRunnableRootSteps(scenario);

  const submitScenarioRename = () => {
    const trimmed = scenarioNameDraft.trim();
    if (trimmed && trimmed !== scenario.name) {
      onRenameScenario(trimmed);
    }
    setRenamingScenario(false);
  };

  const handleCreateFolder = () => {
    setContextMenu(null);
    const newFolder = createFolder(`Folder_${sortedFolders.length + 1}`, sortedFolders.length, false);
    onSaveScenarioData(sortedSteps, [...sortedFolders, newFolder]);
    setFolderNameDraft(newFolder.name);
    setEditingFolderId(newFolder.id);
  };

  const commitFolderRename = (folderId: string) => {
    const trimmed = folderNameDraft.trim();
    setEditingFolderId(null);
    if (!trimmed) return;
    const updated = renameFolderAndRefs(
      { ...scenario, steps: sortedSteps, folders: sortedFolders },
      folderId,
      trimmed
    );
    if (updated !== scenario) {
      onSaveScenarioData(updated.steps, updated.folders);
    }
  };

  const handleToggleFolderCollapse = (folderId: string) => {
    onSaveScenarioData(
      sortedSteps,
      sortedFolders.map((f) => (f.id === folderId ? { ...f, collapsed: !f.collapsed } : f))
    );
  };

  const handleToggleFolderEnabled = (folderId: string) => {
    onSaveScenarioData(
      sortedSteps,
      sortedFolders.map((f) => (f.id === folderId ? { ...f, enabled: !f.enabled } : f))
    );
  };

  const handleToggleFolderSubroutine = (folderId: string) => {
    onSaveScenarioData(
      sortedSteps,
      sortedFolders.map((f) =>
        f.id === folderId ? { ...f, isSubroutine: !f.isSubroutine } : f
      )
    );
  };

  /** Deletes folder immediately without browser confirm; steps move to Root and Undo restores it. */
  const handleDeleteFolder = (folder: FolderItem) => {
    const backupSteps = sortedSteps.map((s) => ({ ...s }));
    const backupFolders = sortedFolders.map((f) => ({ ...f }));
    const nextFolders = sortedFolders
      .filter((f) => f.id !== folder.id)
      .map((f, order) => ({ ...f, order }));
    const nextSteps = sortedSteps.map((s) =>
      s.folderId === folder.id ? { ...s, folderId: null } : s
    );
    onSaveScenarioData(nextSteps, nextFolders);
    setNotice({
      kind: 'info',
      text: `Folder "${folder.name}" dihapus (step dipindah ke Root).`,
      undo: () => {
        onSaveScenarioData(backupSteps, backupFolders);
        setNotice(null);
      },
    });
  };

  const executeDownloadScenario = () => {
    const json = exportScenarioJson(scenario);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const safeName = scenario.name.toLowerCase().replace(/[^a-z0-9-_]+/g, '-') || 'skenario';
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setPendingExportWarnings(null);
    setNotice({ kind: 'info', text: `Export "${safeName}.json" selesai.` });
  };

  const handleExport = () => {
    const findings = detectScenarioCredentials(scenario);
    if (findings.length > 0) {
      setPendingExportWarnings(findings);
      return;
    }
    executeDownloadScenario();
  };

  const handleImportFile = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      const check = validateScenarioFile(parsed);
      if (!check.ok) {
        setNotice({ kind: 'error', text: check.error });
        return;
      }
      onImportScenario(check.scenario);
      setNotice({ kind: 'info', text: `Skenario "${check.scenario.name}" berhasil diimpor.` });
    } catch {
      setNotice({ kind: 'error', text: 'File JSON rusak atau tidak dapat dibaca.' });
    }
  };

  const handleToggleStep = (stepId: string) => {
    onSaveScenarioData(
      sortedSteps.map((s) => (s.id === stepId ? { ...s, enabled: !s.enabled } : s)),
      sortedFolders
    );
  };

  const handleMoveStepWithinGroup = (step: StepItem, dir: -1 | 1) => {
    const groupSteps = sortedSteps.filter((s) => (s.folderId ?? null) === (step.folderId ?? null));
    const localIdx = groupSteps.findIndex((s) => s.id === step.id);
    const targetIdx = localIdx + dir;
    if (localIdx < 0 || targetIdx < 0 || targetIdx >= groupSteps.length) return;
    const neighbor = groupSteps[targetIdx];

    const globalA = sortedSteps.findIndex((s) => s.id === step.id);
    const globalB = sortedSteps.findIndex((s) => s.id === neighbor.id);
    const next = sortedSteps.slice();
    [next[globalA], next[globalB]] = [next[globalB], next[globalA]];
    onSaveScenarioData(
      next.map((s, order) => ({ ...s, order })),
      sortedFolders
    );
  };

  const handleDeleteStep = (stepId: string) => {
    const next = sortedSteps
      .filter((s) => s.id !== stepId)
      .map((s, order) => ({ ...s, order }));
    onSaveScenarioData(next, sortedFolders);
  };

  const handleDuplicateStep = (stepId: string) => {
    const next = duplicateStepInList(sortedSteps, stepId);
    onSaveScenarioData(next, sortedFolders);
  };

  const handleSaveModalStep = (saved: StepItem) => {
    const exists = sortedSteps.some((s) => s.id === saved.id);
    const next = exists
      ? sortedSteps.map((s) => (s.id === saved.id ? saved : s))
      : [...sortedSteps, { ...saved, order: sortedSteps.length }];
    onSaveScenarioData(
      next.map((s, order) => ({ ...s, order })),
      sortedFolders
    );
    setModalOpen(false);
    setEditingStep(null);
  };

  const moveStepByDrop = (sourceId: string, targetFolderId: string | null, beforeStepId?: string) => {
    if (!sourceId || sourceId === beforeStepId) return;
    const sourceStep = sortedSteps.find((s) => s.id === sourceId);
    if (!sourceStep) return;

    const remaining = sortedSteps.filter((s) => s.id !== sourceId);
    const moved: StepItem = { ...sourceStep, folderId: targetFolderId };

    if (beforeStepId) {
      const insertIdx = remaining.findIndex((s) => s.id === beforeStepId);
      if (insertIdx >= 0) {
        remaining.splice(insertIdx, 0, moved);
      } else {
        remaining.push(moved);
      }
    } else {
      remaining.push(moved);
    }

    onSaveScenarioData(
      remaining.map((s, order) => ({ ...s, order })),
      sortedFolders
    );
  };

  const getStepStatusClass = (step: StepItem): string => {
    if (!step.enabled) return 'disabled';
    if (runState.currentStepId === step.id && isRunning) return 'running';
    if (runState.failedStepId === step.id) return 'failed';
    if (runState.completedStepIds.includes(step.id)) return 'done';
    return '';
  };

  const renderStepRow = (step: StepItem, visualDepth: number, groupIdx: number, groupLen: number) => {
    const globalIdx = sortedSteps.findIndex((s) => s.id === step.id);
    if (!stepMatches(step, globalIdx)) return null;
    const meta = getActionMeta(step.action);
    const indentPx = Math.min(3, visualDepth) * 14;
    const targetKey = `step:${step.id}`;
    const stepFolder = step.folderId ? folderMap.get(step.folderId) : undefined;
    const canStartHere =
      step.enabled && (!stepFolder || (stepFolder.enabled && !stepFolder.isSubroutine));

    return (
      <div
        key={step.id}
        class={`step-row ${getStepStatusClass(step)} ${dropTargetKey === targetKey ? 'drop-target-active' : ''}`}
        style={indentPx > 0 ? { marginLeft: `${indentPx}px` } : undefined}
        draggable={!isRunning}
        onDragStart={(e) => {
          setDragStepId(step.id);
          e.dataTransfer?.setData('text/plain', step.id);
        }}
        onDragOver={(e) => {
          if (!dragStepId || dragStepId === step.id) return;
          e.preventDefault();
          setDropTargetKey(targetKey);
        }}
        onDragLeave={() => {
          if (dropTargetKey === targetKey) setDropTargetKey(null);
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const id = dragStepId || e.dataTransfer?.getData('text/plain') || '';
          moveStepByDrop(id, step.folderId ?? null, step.id);
          setDragStepId(null);
          setDropTargetKey(null);
        }}
        onDragEnd={() => {
          setDragStepId(null);
          setDropTargetKey(null);
        }}
      >
        <input
          type="checkbox"
          checked={step.enabled}
          disabled={isRunning}
          onChange={() => handleToggleStep(step.id)}
        />
        <span class="step-num">{globalIdx + 1}</span>
        <div class="step-body">
          <div class="step-head">
            <span class="action-badge">{meta.label}</span>
            {step.options?.condition && (
              <span class="fn-badge active" title={`Kondisi: ${step.options.condition}`}>
                if
              </span>
            )}
            {step.label && <span class="step-label">{step.label}</span>}
          </div>
          <div class="step-detail">
            {step.param || '(tanpa parameter)'}
            {step.extra ? ` | ${step.extra}` : ''}
          </div>
        </div>
        <div class="step-actions">
          <button
            type="button"
            class="btn-icon"
            disabled={isRunning || !canStartHere}
            title="Jalankan mulai dari step ini"
            onClick={() => onRunFromStep(step.id)}
          >
            <IconPlay size={11} />
          </button>
          <button
            type="button"
            class="btn-icon"
            disabled={isRunning}
            title="Duplikasi step"
            onClick={() => handleDuplicateStep(step.id)}
          >
            <IconCopy size={12} />
          </button>
          <button
            type="button"
            class="btn-icon"
            disabled={isRunning || groupIdx === 0}
            title="Geser ke atas"
            onClick={() => handleMoveStepWithinGroup(step, -1)}
          >
            <IconArrowUp size={12} />
          </button>
          <button
            type="button"
            class="btn-icon"
            disabled={isRunning || groupIdx === groupLen - 1}
            title="Geser ke bawah"
            onClick={() => handleMoveStepWithinGroup(step, 1)}
          >
            <IconArrowDown size={12} />
          </button>
          <button
            type="button"
            class="btn-icon"
            disabled={isRunning}
            title="Edit step"
            onClick={() => {
              setEditingStep(step);
              setDefaultModalFolderId(step.folderId ?? null);
              setModalOpen(true);
            }}
          >
            <IconPencil size={12} />
          </button>
          <button
            type="button"
            class="btn-icon"
            disabled={isRunning}
            title="Hapus step"
            onClick={() => handleDeleteStep(step.id)}
          >
            <IconTrash size={12} />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div class="main-pane" onClick={() => contextMenu && setContextMenu(null)}>
      <div class="scenario-bar">
        {renamingScenario ? (
          <>
            <input
              ref={scenarioRenameRef}
              type="text"
              class="inline-edit-input"
              value={scenarioNameDraft}
              onInput={(e) => setScenarioNameDraft((e.currentTarget as HTMLInputElement).value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  submitScenarioRename();
                } else if (e.key === 'Escape') {
                  setRenamingScenario(false);
                }
              }}
            />
            <button type="button" class="btn-icon btn-primary" title="Simpan nama" onClick={submitScenarioRename}>
              <IconCheck />
            </button>
            <button type="button" class="btn-icon" title="Batal" onClick={() => setRenamingScenario(false)}>
              <IconX />
            </button>
          </>
        ) : (
          <>
            <SearchableSelect
              value={scenario.id}
              options={index.map((item) => ({
                value: item.id,
                label: `${item.name} (${item.stepCount})`,
              }))}
              searchPlaceholder="Cari skenario..."
              emptyText="Skenario tidak ditemukan"
              onChange={onSelectScenario}
            />
            <button type="button" class="btn-icon" title="Buat skenario baru" onClick={onCreateScenario}>
              <IconPlus />
            </button>
            <button
              type="button"
              class="btn-icon"
              title="Ganti nama skenario"
              onClick={() => {
                setScenarioNameDraft(scenario.name);
                setRenamingScenario(true);
              }}
            >
              <IconPencil />
            </button>
            <button type="button" class="btn-icon" title="Duplikasi skenario" onClick={onDuplicateScenario}>
              <IconCopy />
            </button>
            <button
              type="button"
              class="btn-icon"
              title="Hapus skenario"
              onClick={() => setConfirmDeleteScenario(true)}
            >
              <IconTrash />
            </button>
          </>
        )}
      </div>

      {confirmDeleteScenario && (
        <div class="alert-banner warn">
          <span>Hapus skenario "{scenario.name}"?</span>
          <div class="alert-actions">
            <button
              type="button"
              class="btn-danger btn-icon"
              onClick={() => {
                setConfirmDeleteScenario(false);
                onDeleteScenario();
              }}
            >
              Hapus
            </button>
            <button type="button" class="btn-icon" onClick={() => setConfirmDeleteScenario(false)}>
              Batal
            </button>
          </div>
        </div>
      )}

      <div class="dataset-link-row">
        <label>Dataset:</label>
        <SearchableSelect
          value={scenario.datasetId ?? ''}
          options={[
            { value: '', label: '(Tanpa Dataset)' },
            ...datasetIndex.map((ds) => ({
              value: ds.id,
              label: `${ds.name} (${ds.rowCount}×${ds.colCount})`,
            })),
          ]}
          searchPlaceholder="Cari dataset..."
          emptyText="Dataset tidak ditemukan"
          onChange={(val) => onChangeDatasetLink(val || undefined)}
        />
      </div>

      <div class="toolbar-row">
        <button
          type="button"
          class="btn-primary"
          onClick={() => {
            setEditingStep(null);
            setDefaultModalFolderId(null);
            setModalOpen(true);
          }}
        >
          <IconPlus />
          <span>Step</span>
        </button>
        <button type="button" title="Buat folder baru" onClick={handleCreateFolder}>
          <IconFolderPlus />
          <span>Folder</span>
        </button>
        <button
          type="button"
          class={recorderState.active ? 'btn-recording' : ''}
          disabled={isRunning}
          title={
            recorderState.active
              ? 'Hentikan perekaman aktivitas'
              : 'Rekam klik, ketik, dan dropdown dari tab aktif'
          }
          onClick={onToggleRecorder}
        >
          <IconRecord size={11} />
          <span>{recorderState.active ? `Stop (${recorderState.count})` : 'Rekam'}</span>
        </button>
        <div class="demo-menu-wrap" ref={demoMenuRef}>
          <button
            type="button"
            title="Muat skenario demo siap pakai"
            onClick={() => setDemoMenuOpen((v) => !v)}
          >
            <IconFlask />
            <span>Demo</span>
            <IconChevronDown size={12} />
          </button>
          {demoMenuOpen && (
            <div class="demo-popover">
              <button
                type="button"
                onClick={() => {
                  setDemoMenuOpen(false);
                  onLoadSandboxDemo();
                }}
              >
                <IconFlask size={12} />
                <span>Demo 1: Aksi Dasar</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setDemoMenuOpen(false);
                  onLoadPhase2Demo();
                }}
              >
                <IconFlask size={12} />
                <span>Demo 2: Loop & Dataset</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setDemoMenuOpen(false);
                  onLoadPhase3Demo();
                }}
              >
                <IconFlask size={12} />
                <span>Demo 3: Folder, If/Else & Tab</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setDemoMenuOpen(false);
                  onLoadPhase4Demo();
                }}
              >
                <IconFlask size={12} />
                <span>Demo 4: CDP, Collect & HTTP</span>
              </button>
            </div>
          )}
        </div>
        <button type="button" class="btn-icon" title="Export skenario JSON" onClick={handleExport}>
          <IconDownload />
        </button>
        <button
          type="button"
          class="btn-icon"
          title="Import skenario JSON"
          onClick={() => fileInputRef.current?.click()}
        >
          <IconUpload />
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          style={{ display: 'none' }}
          onChange={handleImportFile}
        />
      </div>

      {recorderState.active && (
        <div class="alert-banner warn">
          <span>
            Sedang merekam aktivitas di tab aktif ({recorderState.count} step terekam)...
          </span>
          <button type="button" class="btn-danger btn-icon" onClick={onToggleRecorder}>
            Selesai
          </button>
        </div>
      )}

      {pendingExportWarnings && (
        <div class="alert-banner warn warn-col">
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700 }}>
            <IconAlertTriangle size={14} />
            <span>
              Terdeteksi {pendingExportWarnings.length} potensi kredensial/rahasia di skenario ini:
            </span>
          </div>
          <ul class="warn-list">
            {pendingExportWarnings.slice(0, 3).map((item) => (
              <li key={`${item.stepId}:${item.field}`}>
                Step #{item.stepIndex + 1} ({item.action}): {item.reason}
              </li>
            ))}
            {pendingExportWarnings.length > 3 && (
              <li>...dan {pendingExportWarnings.length - 3} temuan lainnya.</li>
            )}
          </ul>
          <div class="alert-actions" style={{ justifyContent: 'flex-end' }}>
            <button
              type="button"
              class="btn-danger btn-icon"
              onClick={executeDownloadScenario}
            >
              Tetap Export
            </button>
            <button
              type="button"
              class="btn-icon"
              onClick={() => setPendingExportWarnings(null)}
            >
              Batal
            </button>
          </div>
        </div>
      )}

      {notice && (
        <div class={`alert-banner ${notice.kind === 'error' ? 'error' : ''}`}>
          <span>{notice.text}</span>
          <div class="alert-actions">
            {notice.undo && (
              <button type="button" class="btn-icon" onClick={notice.undo}>
                Undo
              </button>
            )}
            <button type="button" class="btn-icon" onClick={() => setNotice(null)}>
              <IconX size={11} />
            </button>
          </div>
        </div>
      )}

      <input
        type="text"
        class="search-input-bare"
        value={search}
        placeholder="Cari step: aksi, parameter, folder, #nomor..."
        onInput={(e) => setSearch((e.currentTarget as HTMLInputElement).value)}
      />

      <div
        class="step-list"
        onContextMenu={(e) => {
          e.preventDefault();
          setContextMenu({ x: e.clientX, y: e.clientY });
        }}
      >
        {sortedSteps.length === 0 && sortedFolders.length === 0 ? (
          <div class="empty-state">
            <div>Belum ada step. Klik kanan di sini untuk membuat folder baru, atau klik + Step.</div>
            <div class="toolbar-row">
              <button
                type="button"
                class="btn-primary"
                onClick={() => {
                  setEditingStep(null);
                  setDefaultModalFolderId(null);
                  setModalOpen(true);
                }}
              >
                <IconPlus />
                <span>Tambah Step Pertama</span>
              </button>
              <button type="button" onClick={onLoadPhase3Demo}>
                <IconFlask />
                <span>Demo 3</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            {rootSteps.map((step, idx) =>
              renderStepRow(step, rootDepths[idx] ?? 0, idx, rootSteps.length)
            )}

            {dragStepId && sortedFolders.length > 0 && (
              <div
                class={`root-drop-zone ${dropTargetKey === 'root' ? 'drop-target-active' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDropTargetKey('root');
                }}
                onDragLeave={() => {
                  if (dropTargetKey === 'root') setDropTargetKey(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const id = dragStepId || e.dataTransfer?.getData('text/plain') || '';
                  moveStepByDrop(id, null);
                  setDragStepId(null);
                  setDropTargetKey(null);
                }}
              >
                Lepas di sini untuk memindahkan ke Root
              </div>
            )}

            {sortedFolders.map((folder) => {
              const fSteps = sortedSteps.filter((s) => s.folderId === folder.id);
              const fDepths = computeVisualDepths(fSteps);
              const fTargetKey = `folder:${folder.id}`;

              if (query) {
                const nameHit = folder.name.toLowerCase().includes(query);
                const anyStepHit = fSteps.some((s) =>
                  stepMatches(s, sortedSteps.findIndex((x) => x.id === s.id))
                );
                if (!nameHit && !anyStepHit) return null;
              }

              const isEditingThis = editingFolderId === folder.id;

              return (
                <div
                  key={folder.id}
                  class={`folder-card ${!folder.enabled ? 'disabled' : ''} ${
                    dropTargetKey === fTargetKey ? 'drop-target-active' : ''
                  }`}
                  onDragOver={(e) => {
                    if (!dragStepId) return;
                    e.preventDefault();
                    setDropTargetKey(fTargetKey);
                  }}
                  onDragLeave={() => {
                    if (dropTargetKey === fTargetKey) setDropTargetKey(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const id = dragStepId || e.dataTransfer?.getData('text/plain') || '';
                    moveStepByDrop(id, folder.id);
                    setDragStepId(null);
                    setDropTargetKey(null);
                  }}
                >
                  <div class="folder-header">
                    <button
                      type="button"
                      class="folder-toggle-btn"
                      onClick={() => handleToggleFolderCollapse(folder.id)}
                      title={folder.collapsed ? 'Buka folder' : 'Lipat folder'}
                    >
                      {folder.collapsed ? (
                        <IconChevronRight size={14} />
                      ) : (
                        <IconChevronDown size={14} />
                      )}
                    </button>
                    {folder.collapsed ? <IconFolder size={14} /> : <IconFolderOpen size={14} />}
                    {isEditingThis ? (
                      <input
                        ref={folderRenameRef}
                        type="text"
                        class="inline-edit-input"
                        value={folderNameDraft}
                        onInput={(e) =>
                          setFolderNameDraft((e.currentTarget as HTMLInputElement).value)
                        }
                        onBlur={() => commitFolderRename(folder.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            commitFolderRename(folder.id);
                          } else if (e.key === 'Escape') {
                            setEditingFolderId(null);
                          }
                        }}
                      />
                    ) : (
                      <span
                        class="folder-name"
                        title="Double-click untuk rename folder"
                        onDblClick={() => {
                          setFolderNameDraft(folder.name);
                          setEditingFolderId(folder.id);
                        }}
                      >
                        {folder.name}
                      </span>
                    )}
                    <span class="folder-badge">{fSteps.length}</span>
                    <button
                      type="button"
                      class={`fn-badge ${folder.isSubroutine ? 'active' : ''}`}
                      title="Toggle mode Subroutine (hanya jalan saat dipanggil call_folder)"
                      onClick={() => handleToggleFolderSubroutine(folder.id)}
                    >
                      fn
                    </button>
                    <button
                      type="button"
                      class={`folder-dot ${folder.enabled ? 'active' : ''}`}
                      title={folder.enabled ? 'Folder aktif (klik untuk nonaktifkan)' : 'Folder nonaktif'}
                      onClick={() => handleToggleFolderEnabled(folder.id)}
                    />
                    <button
                      type="button"
                      class="btn-icon"
                      title="Tambah step ke folder ini"
                      disabled={isRunning}
                      onClick={() => {
                        setEditingStep(null);
                        setDefaultModalFolderId(folder.id);
                        setModalOpen(true);
                      }}
                    >
                      <IconPlus size={12} />
                    </button>
                    <button
                      type="button"
                      class="btn-icon"
                      title="Rename folder"
                      disabled={isRunning}
                      onClick={() => {
                        setFolderNameDraft(folder.name);
                        setEditingFolderId(folder.id);
                      }}
                    >
                      <IconPencil size={12} />
                    </button>
                    <button
                      type="button"
                      class="btn-icon"
                      title="Hapus folder (langsung, bisa Undo)"
                      disabled={isRunning}
                      onClick={() => handleDeleteFolder(folder)}
                    >
                      <IconTrash size={12} />
                    </button>
                  </div>

                  {!folder.collapsed && (
                    <div class="folder-body">
                      {fSteps.length === 0 ? (
                        <div class="folder-empty">
                          Folder kosong — tarik step ke sini atau klik + di header folder.
                        </div>
                      ) : (
                        fSteps.map((step, idx) =>
                          renderStepRow(step, fDepths[idx] ?? 0, idx, fSteps.length)
                        )
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </>
        )}
      </div>

      {contextMenu && (
        <div
          class="context-menu"
          style={{
            left: `${Math.min(contextMenu.x, window.innerWidth - 180)}px`,
            top: `${Math.min(contextMenu.y, window.innerHeight - 90)}px`,
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <button type="button" onClick={handleCreateFolder}>
            <IconFolderPlus size={13} />
            <span>Buat Folder Baru</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setContextMenu(null);
              setEditingStep(null);
              setDefaultModalFolderId(null);
              setModalOpen(true);
            }}
          >
            <IconPlus size={13} />
            <span>Tambah Step Baru</span>
          </button>
        </div>
      )}

      <div class="cta-bar">
        {isRunning ? (
          <div class="cta-split">
            {isPaused ? (
              <button type="button" class="btn-primary cta-btn" onClick={onResume}>
                <IconPlay size={13} />
                <span>Lanjut</span>
              </button>
            ) : (
              <button
                type="button"
                class="btn-warn cta-btn"
                disabled={runState.status === 'stopping'}
                onClick={onPause}
              >
                <IconPause size={13} />
                <span>Jeda</span>
              </button>
            )}
            <button type="button" class="btn-danger cta-btn" onClick={onStop}>
              <IconStop size={13} />
              <span>
                Stop ({runState.currentIndex}/{runState.totalSteps})
              </span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            class="btn-primary cta-btn"
            disabled={!canRun}
            onClick={onRun}
          >
            <IconPlay size={13} />
            <span>Jalankan Semua Step</span>
          </button>
        )}
      </div>

      {modalOpen && (
        <ActionModal
          initialStep={editingStep}
          defaultFolderId={defaultModalFolderId}
          folders={sortedFolders}
          nextOrder={sortedSteps.length}
          datasetHeaders={datasetHeaders}
          knownVariables={knownVariables}
          favoriteActions={favoriteActions}
          onToggleFavorite={onToggleFavorite}
          pickerActive={pickerActive}
          pickedItem={pickedItem}
          onConsumePickedItem={onConsumePickedItem}
          onStartPick={onStartPick}
          onStopPick={onStopPick}
          suggestItems={suggestItems}
          suggestLoading={suggestLoading}
          onScanSuggest={onScanSuggest}
          onClearSuggest={onClearSuggest}
          onSave={handleSaveModalStep}
          onClose={() => {
            if (pickerActive) onStopPick();
            onClearSuggest();
            setModalOpen(false);
            setEditingStep(null);
          }}
        />
      )}
    </div>
  );
}
