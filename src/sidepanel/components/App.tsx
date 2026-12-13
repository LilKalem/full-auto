import { useEffect, useRef, useState } from 'preact/hooks';
import { createInitialRunState } from '../../background/runner';
import { createEmptyDataset } from '../../shared/dataset-io';
import {
  createPhase2DemoBundle,
  createPhase3DemoBundle,
  createPhase4DemoBundle,
  createSandboxDemoScenario,
} from '../../shared/demo-scenario';
import { appendRecordedStep, duplicateScenario } from '../../shared/scenario-ops';
import { createEmptyScenario, createId, DEFAULT_SCENARIO_SETTINGS } from '../../shared/schema';
import {
  clampBottomPanelHeight,
  DEFAULT_BOTTOM_PANEL_HEIGHT,
  DEFAULT_FAVORITE_ACTIONS,
  deleteDataset,
  deleteScenario,
  getDataset,
  getScenario,
  getUiPrefs,
  listDatasetIndex,
  listScenarioIndex,
  saveDataset,
  saveScenario,
  saveUiPrefs,
  THEME_PRESETS,
} from '../../shared/storage';
import type {
  ActionType,
  DatasetIndexEntry,
  DatasetModel,
  FolderItem,
  PickedElementInfo,
  PickerMode,
  RecorderState,
  RunState,
  ScenarioFile,
  ScenarioIndexEntry,
  StepItem,
  SuggestedElement,
  ThemeId,
} from '../../shared/types';
import { BackgroundBridge } from '../bridge';
import { BottomPanel } from './BottomPanel';
import { DatasetTab } from './DatasetTab';
import { IconExternalLink, IconPalette, IconSettings, IconTable, IconZap } from './Icons';
import { ScenarioTab } from './ScenarioTab';
import { SettingsTab } from './SettingsTab';

type TopTab = 'scenario' | 'dataset' | 'settings';

export function App() {
  const [topTab, setTopTab] = useState<TopTab>('scenario');
  const [index, setIndex] = useState<ScenarioIndexEntry[]>([]);
  const [scenario, setScenario] = useState<ScenarioFile | null>(null);
  const [datasetIndex, setDatasetIndex] = useState<DatasetIndexEntry[]>([]);
  const [dataset, setDataset] = useState<DatasetModel | null>(null);
  const [bottomPanelHeight, setBottomPanelHeight] = useState<number>(DEFAULT_BOTTOM_PANEL_HEIGHT);
  const [bottomPanelCollapsed, setBottomPanelCollapsed] = useState<boolean>(false);
  const [theme, setTheme] = useState<ThemeId>('slate');
  const [favoriteActions, setFavoriteActions] = useState<ActionType[]>([
    ...DEFAULT_FAVORITE_ACTIONS,
  ]);
  const [pickerActive, setPickerActive] = useState(false);
  const [pickerMode, setPickerMode] = useState<PickerMode | null>(null);
  const [pickedItem, setPickedItem] = useState<PickedElementInfo | null>(null);
  const [suggestItems, setSuggestItems] = useState<SuggestedElement[] | null>(null);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [recorderState, setRecorderState] = useState<RecorderState>({
    active: false,
    tabId: null,
    count: 0,
  });
  const [incomingPickDataQueue, setIncomingPickDataQueue] = useState<PickedElementInfo[]>([]);
  const [incomingAutoMap, setIncomingAutoMap] = useState<{
    seq: number;
    selector: string;
    values: string[];
    headerHint?: string;
  } | null>(null);
  const [runState, setRunState] = useState<RunState>(createInitialRunState());
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const bridgeRef = useRef<BackgroundBridge | null>(null);
  const lastDatasetRevisionRef = useRef<number>(0);
  const scenarioRef = useRef<ScenarioFile | null>(null);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const datasetPickSeqRef = useRef<number>(0);
  const pickerActiveRef = useRef(false);

  useEffect(() => {
    scenarioRef.current = scenario;
  }, [scenario]);

  useEffect(() => {
    pickerActiveRef.current = pickerActive;
  }, [pickerActive]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const reloadAllDataFromStorage = async () => {
    const prefs = await getUiPrefs();

    // Load scenarios
    let idx = await listScenarioIndex();
    let active: ScenarioFile | null = null;
    if (prefs.lastScenarioId) {
      active = await getScenario(prefs.lastScenarioId);
    }
    if (!active && idx.length > 0) {
      active = await getScenario(idx[0].id);
    }
    if (!active) {
      active = await saveScenario(createEmptyScenario('Skenario Pertama'));
      idx = await listScenarioIndex();
      await saveUiPrefs({ lastScenarioId: active.id });
    }

    // Load datasets
    let dsIdx = await listDatasetIndex();
    let activeDs: DatasetModel | null = null;
    if (active.datasetId) {
      activeDs = await getDataset(active.datasetId);
    }
    if (!activeDs && prefs.lastDatasetId) {
      activeDs = await getDataset(prefs.lastDatasetId);
    }
    if (!activeDs && dsIdx.length > 0) {
      activeDs = await getDataset(dsIdx[0].id);
    }
    if (!activeDs) {
      activeDs = await saveDataset(createEmptyDataset('Dataset Pertama', 3, 2, true));
      dsIdx = await listDatasetIndex();
      await saveUiPrefs({ lastDatasetId: activeDs.id });
    }

    setIndex(idx);
    setScenario(active);
    scenarioRef.current = active;
    setDatasetIndex(dsIdx);
    setDataset(activeDs);
    setTheme(prefs.theme);
    setFavoriteActions(prefs.favoriteActions);
    setBottomPanelHeight(clampBottomPanelHeight(prefs.bottomPanelHeight, window.innerHeight));
    setBottomPanelCollapsed(prefs.bottomPanelCollapsed);
  };

  useEffect(() => {
    const bridge = new BackgroundBridge(
      (nextState) => setRunState(nextState),
      (err) => {
        setSuggestLoading(false);
        setRuntimeError(err);
      }
    );
    bridge.setHandlers({
      onPickerState: (active, mode) => {
        setPickerActive(active);
        setPickerMode(active ? mode : null);
      },
      onPickerResult: (item) => {
        setPickedItem(item);
      },
      onPickerDataItem: (item) => {
        setIncomingPickDataQueue((prev) => [...prev, item]);
      },
      onAutoMapResult: (payload) => {
        datasetPickSeqRef.current++;
        setIncomingAutoMap({ seq: datasetPickSeqRef.current, ...payload });
      },
      onSuggestResult: (items) => {
        setSuggestLoading(false);
        setSuggestItems(items);
      },
      onRecorderState: (state) => {
        setRecorderState(state);
      },
      onRecorderStep: (draft) => {
        saveQueueRef.current = saveQueueRef.current
          .then(async () => {
            const current = scenarioRef.current;
            if (!current) return;
            const nextSteps = appendRecordedStep(current.steps, draft);
            const nextScenario: ScenarioFile = { ...current, steps: nextSteps };
            scenarioRef.current = nextScenario;
            const saved = await saveScenario(nextScenario);
            const nextIdx = await listScenarioIndex();
            scenarioRef.current = saved;
            setScenario(saved);
            setIndex(nextIdx);
          })
          .catch((err) => {
            setRuntimeError(err instanceof Error ? err.message : String(err));
          });
      },
    });
    bridgeRef.current = bridge;

    void reloadAllDataFromStorage();

    const onWindowResize = () => {
      setBottomPanelHeight((prev) => clampBottomPanelHeight(prev, window.innerHeight));
    };
    window.addEventListener('resize', onWindowResize);

    return () => {
      window.removeEventListener('resize', onWindowResize);
      bridge.dispose();
      bridgeRef.current = null;
    };
  }, []);

  // Auto-refresh active dataset when background writeDataset updates storage
  useEffect(() => {
    if (runState.datasetRevision <= lastDatasetRevisionRef.current) return;
    lastDatasetRevisionRef.current = runState.datasetRevision;

    void (async () => {
      const targetId = scenario?.datasetId ?? dataset?.id;
      const dsIdx = await listDatasetIndex();
      setDatasetIndex(dsIdx);
      if (targetId) {
        const reloaded = await getDataset(targetId);
        if (reloaded) setDataset(reloaded);
      }
    })();
  }, [runState.datasetRevision, scenario?.datasetId, dataset?.id]);

  const persistActive = async (next: ScenarioFile) => {
    scenarioRef.current = next;
    const saved = await saveScenario(next);
    const nextIdx = await listScenarioIndex();
    await saveUiPrefs({ lastScenarioId: saved.id });
    scenarioRef.current = saved;
    setScenario(saved);
    setIndex(nextIdx);
  };

  const handleChangeTopTab = (nextTab: TopTab) => {
    if (nextTab !== topTab && pickerActiveRef.current) {
      bridgeRef.current?.stopPicker();
    }
    setTopTab(nextTab);
  };

  const persistDataset = async (next: DatasetModel) => {
    const saved = await saveDataset(next);
    const nextDsIdx = await listDatasetIndex();
    await saveUiPrefs({ lastDatasetId: saved.id });
    setDataset(saved);
    setDatasetIndex(nextDsIdx);
  };

  const handleSelectScenario = async (id: string) => {
    const loaded = await getScenario(id);
    if (!loaded) return;
    await saveUiPrefs({ lastScenarioId: loaded.id });
    setScenario(loaded);
    if (loaded.datasetId) {
      const linked = await getDataset(loaded.datasetId);
      if (linked) {
        await saveUiPrefs({ lastDatasetId: linked.id });
        setDataset(linked);
      }
    }
  };

  const handleCreateScenario = async () => {
    const created = createEmptyScenario(`Skenario ${index.length + 1}`);
    await persistActive(created);
  };

  const handleRenameScenario = async (name: string) => {
    if (!scenario) return;
    await persistActive({ ...scenario, name });
  };

  const handleDuplicateScenario = async () => {
    if (!scenario) return;
    await persistActive(duplicateScenario(scenario));
  };

  const handleDeleteScenario = async () => {
    if (!scenario) return;
    await deleteScenario(scenario.id);
    let nextIdx = await listScenarioIndex();
    let nextActive: ScenarioFile | null = null;
    if (nextIdx.length > 0) {
      nextActive = await getScenario(nextIdx[0].id);
    }
    if (!nextActive) {
      nextActive = await saveScenario(createEmptyScenario('Skenario Pertama'));
      nextIdx = await listScenarioIndex();
    }
    await saveUiPrefs({ lastScenarioId: nextActive.id });
    setIndex(nextIdx);
    setScenario(nextActive);
  };

  const handleLoadSandboxDemo = async () => {
    const demo = createSandboxDemoScenario();
    const existing = index.find((item) => item.name === demo.name);
    await persistActive(existing ? { ...demo, id: existing.id } : demo);
    setTopTab('scenario');
  };

  const handleLoadPhase2Demo = async () => {
    const { scenario: demoScenario, dataset: demoDataset } = createPhase2DemoBundle();
    const existingDs = datasetIndex.find((item) => item.name === demoDataset.name);
    const resolvedDataset = existingDs ? { ...demoDataset, id: existingDs.id } : demoDataset;

    const existingScenario = index.find((item) => item.name === demoScenario.name);
    const resolvedScenario: ScenarioFile = {
      ...demoScenario,
      id: existingScenario ? existingScenario.id : demoScenario.id,
      datasetId: resolvedDataset.id,
    };

    await persistDataset(resolvedDataset);
    await persistActive(resolvedScenario);
    setTopTab('scenario');
  };

  const isFloatingWindow =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('mode') === 'window';

  const handleOpenFloatingWindow = () => {
    void chrome.windows.create({
      url: chrome.runtime.getURL('sidepanel.html?mode=window'),
      type: 'popup',
      width: 430,
      height: 780,
    });
  };

  const handleLoadPhase3Demo = async () => {
    const demo = createPhase3DemoBundle();
    const existing = index.find((item) => item.name === demo.name);
    await persistActive(existing ? { ...demo, id: existing.id } : demo);
    setTopTab('scenario');
  };

  const handleLoadPhase4Demo = async () => {
    const { scenario: demoScenario, dataset: demoDataset } = createPhase4DemoBundle();
    const existingDs = datasetIndex.find((item) => item.name === demoDataset.name);
    const resolvedDataset = existingDs ? { ...demoDataset, id: existingDs.id } : demoDataset;

    const existingScenario = index.find((item) => item.name === demoScenario.name);
    const resolvedScenario: ScenarioFile = {
      ...demoScenario,
      id: existingScenario ? existingScenario.id : demoScenario.id,
      datasetId: resolvedDataset.id,
    };

    await persistDataset(resolvedDataset);
    await persistActive(resolvedScenario);
    setTopTab('scenario');
  };

  const handleImportScenario = async (imported: ScenarioFile) => {
    const withFreshId: ScenarioFile = { ...imported, id: createId() };
    await persistActive(withFreshId);
  };

  const handleSaveScenarioData = async (steps: StepItem[], folders: FolderItem[]) => {
    if (!scenario) return;
    await persistActive({ ...scenario, steps, folders });
  };

  const handleUpdateSettings = async (patch: Partial<ScenarioFile['settings']>) => {
    if (!scenario) return;
    await persistActive({
      ...scenario,
      settings: { ...scenario.settings, ...patch },
    });
  };

  const handleChangeDatasetLink = async (datasetId: string | undefined) => {
    if (!scenario) return;
    await persistActive({ ...scenario, datasetId });
    if (datasetId) {
      const linked = await getDataset(datasetId);
      if (linked) {
        await saveUiPrefs({ lastDatasetId: linked.id });
        setDataset(linked);
      }
    }
  };

  const handleSelectDataset = async (id: string) => {
    const loaded = await getDataset(id);
    if (!loaded) return;
    await saveUiPrefs({ lastDatasetId: loaded.id });
    setDataset(loaded);
  };

  const handleCreateDataset = async () => {
    await persistDataset(createEmptyDataset(`Dataset ${datasetIndex.length + 1}`, 3, 2, true));
  };

  const handleRenameDataset = async (name: string) => {
    if (!dataset) return;
    await persistDataset({ ...dataset, name });
  };

  const handleDeleteDataset = async () => {
    if (!dataset) return;
    await deleteDataset(dataset.id);
    let nextDsIdx = await listDatasetIndex();
    let nextDs: DatasetModel | null = null;
    if (nextDsIdx.length > 0) {
      nextDs = await getDataset(nextDsIdx[0].id);
    }
    if (!nextDs) {
      nextDs = await saveDataset(createEmptyDataset('Dataset Pertama', 3, 2, true));
      nextDsIdx = await listDatasetIndex();
    }
    await saveUiPrefs({ lastDatasetId: nextDs.id });
    setDatasetIndex(nextDsIdx);
    setDataset(nextDs);
    if (scenario?.datasetId === dataset.id) {
      await persistActive({ ...scenario, datasetId: undefined });
    }
  };

  const handleChangeTheme = (nextTheme: ThemeId) => {
    setTheme(nextTheme);
    void saveUiPrefs({ theme: nextTheme });
  };

  const handleCycleTheme = () => {
    const idx = THEME_PRESETS.findIndex((p) => p.id === theme);
    const next = THEME_PRESETS[(idx + 1) % THEME_PRESETS.length].id;
    handleChangeTheme(next);
  };

  const handleToggleFavorite = (action: ActionType) => {
    const exists = favoriteActions.includes(action);
    const next = exists
      ? favoriteActions.filter((a) => a !== action)
      : [...favoriteActions, action];
    setFavoriteActions(next);
    void saveUiPrefs({ favoriteActions: next });
  };

  const activeThemePreset = THEME_PRESETS.find((p) => p.id === theme) ?? THEME_PRESETS[0];
  const isPaused = runState.status === 'paused';
  const isRunning =
    runState.status === 'running' || runState.status === 'paused' || runState.status === 'stopping';
  const activeStepCount = scenario ? scenario.steps.filter((s) => s.enabled).length : 0;

  return (
    <div class="app-shell">
      <header class="app-header">
        <div class="brand">
          <span class="brand-dot" />
          <span>Full Auto</span>
        </div>
        <div class="header-actions">
          <span class={`status-pill ${isPaused ? 'paused' : isRunning ? 'running' : ''}`}>
            {isPaused
              ? `Dijeda ${runState.currentIndex}/${runState.totalSteps}`
              : isRunning
                ? `Berjalan ${runState.currentIndex}/${runState.totalSteps}`
                : 'Siap'}
          </span>
          <button
            type="button"
            class="btn-icon"
            title={`Ganti tema (aktif: ${activeThemePreset.name})`}
            onClick={handleCycleTheme}
          >
            <IconPalette size={13} />
          </button>
          {!isFloatingWindow && (
            <button
              type="button"
              class="btn-icon"
              title="Buka sebagai jendela melayang"
              onClick={handleOpenFloatingWindow}
            >
              <IconExternalLink size={13} />
            </button>
          )}
        </div>
      </header>

      <nav class="top-tabs">
        <button
          type="button"
          class={`tab-btn ${topTab === 'scenario' ? 'active' : ''}`}
          onClick={() => handleChangeTopTab('scenario')}
        >
          <IconZap size={13} />
          <span>Skenario</span>
        </button>
        <button
          type="button"
          class={`tab-btn ${topTab === 'dataset' ? 'active' : ''}`}
          onClick={() => handleChangeTopTab('dataset')}
        >
          <IconTable size={13} />
          <span>Dataset</span>
        </button>
        <button
          type="button"
          class={`tab-btn ${topTab === 'settings' ? 'active' : ''}`}
          onClick={() => handleChangeTopTab('settings')}
        >
          <IconSettings size={13} />
          <span>Pengaturan</span>
        </button>
      </nav>

      {runtimeError && (
        <div class="alert-banner error" style={{ margin: '8px 10px 0' }}>
          <span>{runtimeError}</span>
          <button type="button" class="btn-icon" onClick={() => setRuntimeError(null)}>
            ✕
          </button>
        </div>
      )}

      {!scenario ? (
        <div class="main-pane">
          <div class="empty-state">Memuat skenario lokal...</div>
        </div>
      ) : topTab === 'scenario' ? (
        <ScenarioTab
          index={index}
          datasetIndex={datasetIndex}
          activeDataset={dataset}
          scenario={scenario}
          runState={runState}
          onSelectScenario={(id) => void handleSelectScenario(id)}
          onChangeDatasetLink={(dsId) => void handleChangeDatasetLink(dsId)}
          onCreateScenario={() => void handleCreateScenario()}
          onRenameScenario={(name) => void handleRenameScenario(name)}
          onDuplicateScenario={() => void handleDuplicateScenario()}
          onDeleteScenario={() => void handleDeleteScenario()}
          onLoadSandboxDemo={() => void handleLoadSandboxDemo()}
          onLoadPhase2Demo={() => void handleLoadPhase2Demo()}
          onLoadPhase3Demo={() => void handleLoadPhase3Demo()}
          onLoadPhase4Demo={() => void handleLoadPhase4Demo()}
          onImportScenario={(imp) => void handleImportScenario(imp)}
          onSaveScenarioData={(steps, folders) => void handleSaveScenarioData(steps, folders)}
          onRun={() => {
            setRuntimeError(null);
            bridgeRef.current?.runScenario(scenario);
          }}
          onRunFromStep={(stepId) => {
            setRuntimeError(null);
            bridgeRef.current?.runScenario(scenario, stepId);
          }}
          onPause={() => bridgeRef.current?.pauseRun()}
          onResume={() => bridgeRef.current?.resumeRun()}
          onStop={() => bridgeRef.current?.stopRun()}
          recorderState={recorderState}
          onToggleRecorder={() => {
            setRuntimeError(null);
            if (recorderState.active) {
              bridgeRef.current?.stopRecorder();
            } else {
              bridgeRef.current?.startRecorder();
            }
          }}
          favoriteActions={favoriteActions}
          onToggleFavorite={handleToggleFavorite}
          pickerActive={pickerActive && pickerMode === 'single'}
          pickedItem={pickedItem}
          onConsumePickedItem={() => setPickedItem(null)}
          onStartPick={() => {
            setRuntimeError(null);
            bridgeRef.current?.startPicker('single');
          }}
          onStopPick={() => bridgeRef.current?.stopPicker()}
          suggestItems={suggestItems}
          suggestLoading={suggestLoading}
          onScanSuggest={() => {
            setRuntimeError(null);
            setSuggestLoading(true);
            bridgeRef.current?.scanSuggest();
          }}
          onClearSuggest={() => {
            setSuggestItems(null);
            setSuggestLoading(false);
          }}
        />
      ) : topTab === 'dataset' && dataset ? (
        <DatasetTab
          index={datasetIndex}
          dataset={dataset}
          onSelectDataset={(id) => void handleSelectDataset(id)}
          onCreateDataset={() => void handleCreateDataset()}
          onRenameDataset={(name) => void handleRenameDataset(name)}
          onDeleteDataset={() => void handleDeleteDataset()}
          onSaveDataset={(next) => void persistDataset(next)}
          pickerMode={pickerActive && pickerMode !== 'single' ? pickerMode : null}
          onStartPickData={() => {
            setRuntimeError(null);
            bridgeRef.current?.startPicker('pick_data');
          }}
          onStartAutoMap={() => {
            setRuntimeError(null);
            bridgeRef.current?.startPicker('auto_map');
          }}
          onStopPicker={() => bridgeRef.current?.stopPicker()}
          incomingPickDataQueue={incomingPickDataQueue}
          onConsumePickDataQueue={() => setIncomingPickDataQueue([])}
          incomingAutoMap={incomingAutoMap}
          onConsumeAutoMap={() => setIncomingAutoMap(null)}
        />
      ) : topTab === 'dataset' ? (
        <div class="main-pane">
          <div class="empty-state">Memuat dataset...</div>
        </div>
      ) : (
        <SettingsTab
          scenario={scenario}
          theme={theme}
          scenarioCount={index.length}
          datasetCount={datasetIndex.length}
          onChangeTheme={handleChangeTheme}
          onUpdateSettings={(patch) => void handleUpdateSettings(patch)}
          onDataRestored={reloadAllDataFromStorage}
        />
      )}

      <BottomPanel
        logs={runState.logs}
        variables={runState.variables}
        activeLoop={runState.activeLoop}
        scenarioCount={index.length}
        activeStepCount={activeStepCount}
        overlaySettings={
          scenario
            ? {
                showOverlayOnRun: scenario.settings.showOverlayOnRun,
                overlayOpacity: scenario.settings.overlayOpacity,
                overlayMessage: scenario.settings.overlayMessage,
              }
            : {
                showOverlayOnRun: DEFAULT_SCENARIO_SETTINGS.showOverlayOnRun,
                overlayOpacity: DEFAULT_SCENARIO_SETTINGS.overlayOpacity,
                overlayMessage: DEFAULT_SCENARIO_SETTINGS.overlayMessage,
              }
        }
        height={bottomPanelHeight}
        collapsed={bottomPanelCollapsed}
        onPanelChange={(patch) => {
          const prefsPatch: { bottomPanelHeight?: number; bottomPanelCollapsed?: boolean } = {};
          if (typeof patch.height === 'number') {
            setBottomPanelHeight(patch.height);
            prefsPatch.bottomPanelHeight = patch.height;
          }
          if (typeof patch.collapsed === 'boolean') {
            setBottomPanelCollapsed(patch.collapsed);
            prefsPatch.bottomPanelCollapsed = patch.collapsed;
          }
          if (Object.keys(prefsPatch).length > 0) {
            void saveUiPrefs(prefsPatch);
          }
        }}
        onUpdateOverlaySettings={(patch) => void handleUpdateSettings(patch)}
        onOverlayShow={(opacity, message) => bridgeRef.current?.showOverlay(opacity, message)}
        onOverlayHide={() => bridgeRef.current?.hideOverlay()}
        onClearLogs={() => bridgeRef.current?.clearLogs()}
      />
    </div>
  );
}
