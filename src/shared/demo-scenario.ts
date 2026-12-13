import { createFolder, createId, createStep, DEFAULT_SCENARIO_SETTINGS } from './schema';
import type { DatasetModel, ScenarioFile } from './types';

export const SANDBOX_URL = 'https://didenkuswendi.github.io/ghosthands-index/';

export function createSandboxDemoScenario(): ScenarioFile {
  const now = new Date().toISOString();
  const steps = [
    createStep({
      action: 'navigate',
      param: SANDBOX_URL,
      extra: 'true',
      label: 'Buka Sandbox GhostHands',
    }),
    createStep({
      action: 'waitForElement',
      param: '#demoInput',
      extra: '10000',
      label: 'Tunggu input demo siap',
    }),
    createStep({
      action: 'type',
      param: '#demoInput',
      extra: 'Halo dari Full Auto!',
      label: 'Isi input teks',
    }),
    createStep({
      action: 'keypress',
      param: 'Tab',
      extra: '#demoInput',
      label: 'Kirim tombol Tab',
    }),
    createStep({
      action: 'type',
      param: '#demoTextarea',
      extra: 'Baris 1\nBaris 2 otomatis',
      label: 'Isi textarea multi-baris',
    }),
    createStep({
      action: 'selectDropdown',
      param: '#demoSelect',
      extra: 'Pilihan 2 (Opt2)',
      label: 'Pilih opsi dropdown',
    }),
    createStep({
      action: 'click',
      param: '#btnClickMe',
      label: 'Klik tombol demo',
    }),
    createStep({
      action: 'hover',
      param: '#hoverTarget',
      label: 'Hover untuk tooltip',
    }),
    createStep({
      action: 'click_by_text',
      param: '*Simpan*',
      label: 'Klik tombol berdasarkan teks',
    }),
    createStep({
      action: 'scroll',
      param: '#scrollTarget|intoView',
      label: 'Scroll ke target',
    }),
    createStep({
      action: 'click',
      param: '#showDynamicBtn',
      label: 'Munculkan elemen dinamis',
    }),
    createStep({
      action: 'countdown',
      param: '400',
      label: 'Jeda singkat',
    }),
    createStep({
      action: 'waitForElement',
      param: '#hiddenElement',
      extra: '10000',
      label: 'Tunggu elemen tersembunyi tampil',
    }),
  ].map((step, order) => ({ ...step, order }));

  return {
    schemaVersion: 1,
    id: createId(),
    name: 'Demo Sandbox (ghosthands-index)',
    description: 'Menguji seluruh 10 aksi Fase 1 di sandbox publik ghosthands-index.',
    createdAt: now,
    updatedAt: now,
    settings: { ...DEFAULT_SCENARIO_SETTINGS },
    folders: [],
    steps,
  };
}

export function createPhase2DemoBundle(): { scenario: ScenarioFile; dataset: DatasetModel } {
  const now = new Date().toISOString();
  const dataset: DatasetModel = {
    id: createId(),
    name: 'Demo Fase 2 Dataset',
    hasHeader: true,
    rows: [
      ['Angka', 'HasilKlik', 'DataCustom'],
      ['1', '', ''],
      ['2', '', ''],
      ['3', '', ''],
      ['4', '', ''],
    ],
    updatedAt: now,
  };

  const steps = [
    createStep({
      action: 'navigate',
      param: SANDBOX_URL,
      extra: 'true',
      label: 'Buka Sandbox GhostHands',
    }),
    createStep({
      action: 'waitForElement',
      param: '#btnLoop-1',
      extra: '10000',
      label: 'Tunggu tombol loop siap',
    }),
    createStep({
      action: 'loop_start',
      param: 'auto',
      label: 'Loop 4 baris dataset',
    }),
    createStep({
      action: 'click',
      param: '#btnLoop-{{line}}',
      label: 'Klik tombol sesuai baris',
    }),
    createStep({
      action: 'getVariable',
      param: '#loopResult|text',
      extra: 'hasilLoop',
      label: 'Ambil hasil klik',
    }),
    createStep({
      action: 'writeDataset',
      param: 'B2+',
      extra: '{{hasilLoop}}',
      label: 'Simpan ke kolom B',
    }),
    createStep({
      action: 'loop_end',
      param: '',
      label: 'Akhir loop dataset',
    }),
    createStep({
      action: 'getVariable',
      param: '#varText|text',
      extra: 'teksContoh',
      label: 'Ambil teks contoh',
    }),
    createStep({
      action: 'getVariable',
      param: '#varSource|data-custom',
      extra: 'atributCustom',
      label: 'Ambil atribut data-custom',
    }),
    createStep({
      action: 'writeDataset',
      param: 'C2',
      extra: '{{atributCustom}}',
      label: 'Tulis atribut ke sel C2',
    }),
    createStep({
      action: 'loop_while_start',
      param: 'text #whileCounter < 3',
      extra: '10',
      label: 'Loop while sampai counter = 3',
    }),
    createStep({
      action: 'click',
      param: '#incrementWhileBtn',
      label: 'Tambah nilai counter',
    }),
    createStep({
      action: 'countdown',
      param: '150',
      label: 'Jeda animasi counter',
    }),
    createStep({
      action: 'loop_end',
      param: '',
      label: 'Akhir loop while',
    }),
    createStep({
      action: 'setVariable',
      param: 'statusAkhir',
      extra: 'Selesai ({{teksContoh}} | {{atributCustom}})',
      label: 'Set ringkasan hasil',
    }),
  ].map((step, order) => ({ ...step, order }));

  const scenario: ScenarioFile = {
    schemaVersion: 1,
    id: createId(),
    name: 'Demo Fase 2: Loop, Dataset & Var',
    description: 'Menguji loop auto, loop while, getVariable, setVariable, dan writeDataset di ghosthands-index.',
    createdAt: now,
    updatedAt: now,
    settings: { ...DEFAULT_SCENARIO_SETTINGS, defaultStepDelayMs: 180 },
    folders: [],
    steps,
    datasetId: dataset.id,
  };

  return { scenario, dataset };
}

export function createPhase3DemoBundle(): ScenarioFile {
  const now = new Date().toISOString();
  const folderCond = createFolder('Sub_Cek_Kondisi', 0, true);
  const folderTab = createFolder('Sub_Buka_Tutup_Tab', 1, true);

  const rawSteps = [
    createStep({
      action: 'navigate',
      param: SANDBOX_URL,
      extra: 'true',
      label: 'Buka Sandbox GhostHands',
    }),
    createStep({
      action: 'waitForElement',
      param: '#conditionCheckbox',
      extra: '10000',
      label: 'Tunggu checkbox kondisi',
    }),
    createStep({
      action: 'call_folder',
      param: folderCond.name,
      extra: '1',
      label: 'Panggil fungsi cek kondisi',
    }),
    createStep({
      action: 'call_folder',
      param: folderTab.name,
      extra: '1',
      label: 'Panggil fungsi tab baru',
    }),
    createStep({
      action: 'download_file',
      param: SANDBOX_URL,
      extra: 'full-auto-demo/sandbox-index.html',
      label: 'Download halaman ke subfolder',
    }),
    createStep({
      action: 'setVariable',
      param: 'ringkasanFase3',
      extra: 'Cabang: {{cabangIf}} | Tab OK',
      label: 'Simpan ringkasan',
    }),
    // Subroutine 1: Sub_Cek_Kondisi
    createStep({
      folderId: folderCond.id,
      action: 'if_start',
      param: 'exists #conditionCheckbox:checked',
      label: 'Cek apakah tercentang',
    }),
    createStep({
      folderId: folderCond.id,
      action: 'setVariable',
      param: 'cabangIf',
      extra: 'TRUE (Tercentang)',
      label: 'Catat cabang TRUE',
    }),
    createStep({
      folderId: folderCond.id,
      action: 'else',
      param: '',
    }),
    createStep({
      folderId: folderCond.id,
      action: 'setVariable',
      param: 'cabangIf',
      extra: 'FALSE (Belum dicentang)',
      label: 'Catat cabang FALSE',
    }),
    createStep({
      folderId: folderCond.id,
      action: 'if_end',
      param: '',
    }),
    // Subroutine 2: Sub_Buka_Tutup_Tab
    createStep({
      folderId: folderTab.id,
      action: 'open_tab',
      param: 'https://example.com',
      extra: 'true',
      label: 'Buka tab example.com',
    }),
    createStep({
      folderId: folderTab.id,
      action: 'countdown',
      param: '500',
      label: 'Tahan 500ms di tab baru',
    }),
    createStep({
      folderId: folderTab.id,
      action: 'close_tab',
      param: '',
      label: 'Tutup tab baru',
    }),
  ];

  return {
    schemaVersion: 1,
    id: createId(),
    name: 'Demo Fase 3: Folder, If/Else & Tab',
    description: 'Menguji 2 folder subroutine, if_start/else/if_end, open_tab/close_tab, dan download_file custom path.',
    createdAt: now,
    updatedAt: now,
    settings: { ...DEFAULT_SCENARIO_SETTINGS, defaultStepDelayMs: 200 },
    folders: [folderCond, folderTab],
    steps: rawSteps.map((step, order) => ({ ...step, order })),
  };
}

export function createPhase4DemoBundle(): { scenario: ScenarioFile; dataset: DatasetModel } {
  const now = new Date().toISOString();
  const dataset: DatasetModel = {
    id: createId(),
    name: 'Demo Fase 4 Dataset',
    hasHeader: true,
    rows: [['LabelTombol']],
    updatedAt: now,
  };

  const steps = [
    createStep({
      action: 'navigate',
      param: SANDBOX_URL,
      extra: 'true',
      label: 'Buka Sandbox GhostHands',
    }),
    createStep({
      action: 'waitForPageLoad',
      param: '15000',
      label: 'Pastikan halaman selesai load',
    }),
    createStep({
      action: 'waitForNetworkIdle',
      param: '400',
      extra: '10000',
      label: 'Tunggu network idle (CDP)',
    }),
    createStep({
      action: 'debug_evaluate',
      param: '(() => { const el = document.getElementById("jsResult"); if (el) el.innerText = "Dieksekusi lewat CDP!"; return document.title; })()',
      extra: 'judulHalaman',
      label: 'Jalankan JS di MAIN world (CDP)',
    }),
    createStep({
      action: 'collectData',
      param: '.loop-btn|text',
      extra: 'A2+',
      label: 'Scrape label tombol ke Dataset',
    }),
    createStep({
      action: 'click_cdp',
      param: '#btnClickMe',
      extra: 'single',
      label: 'Klik asli via CDP (isTrusted)',
    }),
    createStep({
      action: 'type_cdp',
      param: '#demoInput',
      extra: 'Ketik via CDP isTrusted!',
      label: 'Ketik asli via CDP',
    }),
    createStep({
      action: 'keypress_cdp',
      param: 'Escape',
      extra: '#demoInput',
      label: 'Kirim Escape via CDP',
    }),
    createStep({
      action: 'http_request',
      param: `GET ${SANDBOX_URL}`,
      extra: 'statusSandbox',
      label: 'HTTP GET dari Service Worker',
    }),
    createStep({
      action: 'setVariable',
      param: 'ringkasanFase4',
      extra: 'Title={{judulHalaman}} | HTTP={{statusSandbox_status}}',
      label: 'Set ringkasan Fase 4',
    }),
  ].map((step, order) => ({ ...step, order }));

  const scenario: ScenarioFile = {
    schemaVersion: 1,
    id: createId(),
    name: 'Demo Fase 4: CDP, Collect & HTTP',
    description: 'Menguji CDP on-demand, collectData ke Dataset, waitForNetworkIdle, dan http_request bebas CORS.',
    createdAt: now,
    updatedAt: now,
    settings: { ...DEFAULT_SCENARIO_SETTINGS, defaultStepDelayMs: 200 },
    folders: [],
    steps,
    datasetId: dataset.id,
  };

  return { scenario, dataset };
}
