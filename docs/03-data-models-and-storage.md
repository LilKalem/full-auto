# 03. Model Data, Penyimpanan & Mesin Placeholder

Dokumen ini mendefinisikan struktur data inti dalam TypeScript untuk skenario JSON, folder/subroutine, dataset bergaya Excel, state eksekusi, dan spesifikasi parser placeholder `{{...}}`.

## 1. Struktur Data Skenario (JSON Lokal)

Format ekspor/impor memakai versi skema (`schemaVersion`) agar mudah dimigrasi di masa depan.

```ts
export interface ScenarioFile {
  schemaVersion: 1;
  id: string;                 // UUID v4
  name: string;               // Contoh: "Microsite Kemenkes"
  description?: string;
  createdAt: string;          // ISO-8601
  updatedAt: string;          // ISO-8601
  settings: ScenarioSettings;
  folders: FolderItem[];      // Daftar grup/subroutine
  steps: StepItem[];          // Urutan eksekusi utama (bisa berada di root atau folderId)
  datasetId?: string;         // Dataset default yang terhubung (opsional)
}

export interface ScenarioSettings {
  defaultStepDelayMs: number; // Jeda bawaan antar step (misal 300ms)
  defaultTimeoutMs: number;   // Timeout bawaan wait (misal 30000ms)
  stopOnError: boolean;       // Hentikan seluruh skenario jika step gagal
  showOverlayOnRun: boolean;  // Otomatis tampilkan overlay saat run
  overlayOpacity: number;     // 0.1 - 0.95 (default 0.75)
  overlayMessage: string;     // Pesan default pada overlay
}
```

## 2. Folder (Grouping + Reusable Function)

Di GhostHands, folder punya 2 fungsi: merapikan daftar step (bisa collapse & enable/disable) dan dapat dipanggil ulang seperti **fungsi/subroutine**.

```ts
export interface FolderItem {
  id: string;
  name: string;               // Contoh: "Login_Portal", "Input_Baris"
  enabled: boolean;           // Toggle hijau aktif/nonaktif
  collapsed: boolean;         // Status UI expand/collapse
  isSubroutine: boolean;      // Jika true, dilewati saat run linear dan hanya jalan saat dipanggil `call_folder`
  color?: string;
  order: number;
}
```

> **Aturan Eksekusi Folder:**
> - Jika `enabled === false`, seluruh step dengan `folderId === folder.id` dilewati.
> - Jika `isSubroutine === false`, folder dieksekusi berurutan sesuai posisinya di daftar utama.
> - Jika `isSubroutine === true`, folder hanya dieksekusi ketika aksi `call_folder` memanggil `folder.id` atau `folder.name` (dengan batas kedalaman rekursi `MAX_CALL_DEPTH = 16` untuk mencegah infinite recursion).

## 3. Struktur Data Step

Mengadopsi pola form terpadu GhostHands (`Parameter`, `Nilai tambahan`, `Opsi lanjutan`) agar UX sederhana namun cukup ekspresif.

```ts
export type ActionCategory =
  | 'favorite'
  | 'mouse'
  | 'browser'
  | 'keyboard'
  | 'form'
  | 'wait'
  | 'loop'
  | 'logic'
  | 'variable'
  | 'advanced';

export interface StepItem {
  id: string;
  folderId: string | null;    // null = berada di root
  order: number;
  enabled: boolean;           // Checkbox aktif/nonaktif per step
  action: ActionType;         // Lihat 04-action-catalog-spec.md
  label?: string;             // Catatan singkat opsional dari pengguna
  param: string;              // Field "Parameter" (selector / URL / teks / kondisi)
  extra?: string;             // Field "Nilai tambahan" (teks ketik, delay, atribut, nama var)
  options?: StepAdvancedOptions;
}

export interface StepAdvancedOptions {
  condition?: string;         // Kondisi singkat sebelum step dijalankan (opsional)
  retryCount?: number;        // Jumlah ulang otomatis jika gagal (default 0)
  retryDelayMs?: number;      // Jeda antar retry (default 1000ms)
  timeoutMs?: number;         // Override timeout default
  delayAfterMs?: number;      // Override jeda setelah step selesai
  continueOnError?: boolean;  // Abaikan error khusus step ini
  iframeSelector?: string;    // Selector/URL pattern iframe target jika diperlukan
}
```

## 4. Model Data Dataset (`Death Notes` / Excel-like Grid)

```ts
export interface DatasetModel {
  id: string;
  name: string;
  hasHeader: boolean;         // Toggle "Header: ON/OFF" (baris 0 dianggap nama kolom jika ON)
  rows: string[][];           // Matriks 2D: rows[rowIndex][colIndex]
  updatedAt: string;
}
```

### Konversi Koordinat Excel (`A1`, `B2`, `AA10`)
- Kolom memakai basis-26 alfabet (`A = 0`, `B = 1`, ..., `Z = 25`, `AA = 26`).
- Baris berbasis 1 di UI (`1` → `rows[0]`, atau jika `hasHeader === true`, iterasi loop `auto` mulai dari baris ke-2 / indeks `1`).

```ts
export function colLettersToIndex(letters: string): number {
  let index = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    index = index * 26 + (upper.charCodeAt(i) - 64);
  }
  return index - 1;
}

export function indexToColLetters(index: number): string {
  let result = '';
  let n = index + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}
```

## 5. Spesifikasi Mesin Placeholder (`Template Resolver`)

Setiap field `param` dan `extra` pada step melewati fungsi `resolveTemplate(input, ctx)` tepat sebelum step dieksekusi.

| Sintaks | Jenis | Cara Resolusi | Contoh (pada iterasi loop `i = 2`, 0-based) |
|---|---|---|---|
| `{{A1}}`, `{{B2}}` | Sel tetap (*Fixed cell*) | Ambil `rows[row-1][col]` apa adanya | `{{A1}}` → selalu `rows[0][0]` |
| `{{A1+}}` | *Row auto-increment* | `rows[(row - 1) + loopIndex][col]` | `{{A1+}}` pada `i=2` → `rows[2][0]` (`A3`) |
| `{{A+1}}` | *Column auto-increment* | `rows[row - 1][col + loopIndex]` | `{{A+1}}` pada `i=2` → `rows[0][2]` (`C1`) |
| `{{line}}` | Baris aktif (mode 1 kolom / kompatibilitas) | Ambil seluruh baris aktif (kolom 0 jika 1 kolom, atau join `,`) sesuai `loopIndex` | Dataset `["1","2","3"]`, `i=2` → `"3"` |
| `{{row}}` / `{{index}}` | Meta loop (*rekomendasi*) | Nomor iterasi 1-based (`loopIndex + 1`) / 0-based (`loopIndex`) | `i=2` → `{{row}}` = `"3"` |
| `{{namaVariabel}}` | Variabel runtime (*case-sensitive*) | Ambil dari `ctx.variables.get("namaVariabel")` | `{{totalHarga}}` → `"42000"` |

### Urutan Prioritas & Regex Parser

```ts
const PLACEHOLDER_REGEX = /\{\{([^{}]+)\}\}/g;
const CELL_REF_REGEX = /^([A-Za-z]+)(\+)?(\d+)(\+)?$/;

export function resolveTemplate(template: string, ctx: ExecutionContext): string {
  if (!template || !template.includes('{{')) return template;

  return template.replace(PLACEHOLDER_REGEX, (match, rawToken: string) => {
    const token = rawToken.trim();

    // 1. Variabel runtime (prioritas tertinggi jika nama persis ada)
    if (ctx.variables.has(token)) {
      return String(ctx.variables.get(token) ?? '');
    }

    // 2. Meta token loop
    const loopIdx = ctx.getCurrentLoopIndex(); // 0-based, 0 jika di luar loop
    if (token === 'line') return ctx.getDatasetLine(loopIdx);
    if (token === 'index') return String(loopIdx);
    if (token === 'row') return String(loopIdx + 1);

    // 3. Referensi sel Excel: A1, A1+, A+1, A+1+
    const cellMatch = CELL_REF_REGEX.exec(token);
    if (cellMatch) {
      const [, colStr, colInc, rowStr, rowInc] = cellMatch;
      const baseCol = colLettersToIndex(colStr);
      const baseRow = Number(rowStr) - 1;
      const targetCol = colInc ? baseCol + loopIdx : baseCol;
      const targetRow = rowInc ? baseRow + loopIdx : baseRow;
      return ctx.getDatasetCell(targetRow, targetCol);
    }

    // Tidak dikenali: biarkan utuh agar mudah di-debug di log
    return match;
  });
}
```

## 6. State Eksekusi Runtime (`ExecutionContext`)

```ts
export type RunStatus = 'idle' | 'running' | 'paused' | 'stopping';

export interface LoopFrame {
  startStepIndex: number;
  endStepIndex: number;
  mode: 'count' | 'auto' | 'while';
  iteration: number;          // 0-based
  maxIterations: number;      // Infinity untuk mode 'while' (dibatasi safety cap misal 10_000)
  condition?: string;
}

export interface ExecutionContext {
  runId: string;
  scenarioId: string;
  status: RunStatus;
  activeTabId: number;
  currentStepId: string | null;
  completedSteps: number;
  totalSteps: number;
  variables: Map<string, string>;
  loopStack: LoopFrame[];
  callStack: { folderId: string; returnPointer: number }[];
  startedAt: number;
}
```

## 7. Strategi Penyimpanan Chrome Storage

| Key / Area | Storage API | Kapasitas | Isi |
|---|---|---|---|
| `scenarios_index` | `chrome.storage.local` | ~10MB (atau `unlimitedStorage`) | Metadata daftar skenario (`id`, `name`, `updatedAt`) |
| `scenario:<id>` | `chrome.storage.local` | Per skenario | Objek `ScenarioFile` penuh (dipecah per ID agar tidak menulis ulang semua skenario saat edit 1 step) |
| `dataset:<id>` | `chrome.storage.local` | Per dataset | Objek `DatasetModel` (untuk dataset >50.000 sel, pindahkan ke **IndexedDB**) |
| `ui_prefs` | `chrome.storage.local` | Kecil | Tema aktif, favorit aksi, pengaturan overlay terakhir |
| `active_run_state` | `chrome.storage.session` | Memori sesi | Ringkasan `ExecutionContext` agar Side Panel yang baru dibuka ulang langsung sinkron status & log |

> **Tips Performa Dataset Besar:** Jika pengguna mengimpor Excel berisi 10.000+ baris, simpan dataset di **IndexedDB** (bisa pakai wrapper tipis `<100` baris tanpa library berat) dan render tabel UI dengan *windowing/virtual scroll* agar Side Panel tetap 60fps.
