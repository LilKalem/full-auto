# 06. Tech Stack, Struktur Proyek, Roadmap & QA

Dokumen ini menjadi panduan eksekusi langsung untuk membangun kloning GhostHands secara bertahap dengan pendekatan minimalis dan teruji.

## 1. Rekomendasi Tech Stack (Pragmatis & Ringan)

| Komponen | Rekomendasi Utama | Alternatif | Alasan Pemilihan |
|---|---|---|---|
| Bahasa | **TypeScript** (strict) | JavaScript | Wajib untuk menjaga kontrak pesan antara Side Panel ↔ Service Worker ↔ Content Script bebas typo |
| Build Tool | **Vite + `@crxjs/vite-plugin`** (atau Vite multi-entry manual) | WXT | Hot reload cepat saat dev ekstensi MV3, output langsung siap `Load unpacked` |
| UI Framework | **Preact** atau **React** (ringan) | Svelte / Vanilla TS | Side Panel punya banyak state reaktif (tabel step, grid Excel, log live, inspector var); Preact memberi ukuran bundle <10KB |
| Styling | **CSS Variables + Tailwind CSS** (atau CSS Modules) | Vanilla CSS | Mendukung fitur ganti `Tema` instan lewat `data-theme="..."` |
| Parser Excel/CSV | **CSV parser native (<60 baris)** untuk Fase 1–2; tambah **`xlsx` (SheetJS)** atau **`exceljs`** di Fase 2B | `papaparse` | Mulai tanpa dependensi berat; tambah `.xlsx` saat impor Excel benar-benar diimplementasikan |
| Unit Test | **Vitest** | Node `node:test` | Uji cepat untuk Template Resolver (`{{A1+}}`), Condition Evaluator, Wildcard Matcher, dan AST Compiler tanpa perlu buka browser |

## 2. Struktur Folder Proyek yang Direkomendasikan

```text
full-auto-extension/
├── manifest.json
├── package.json
├── tsconfig.json
├── vite.config.ts
├── src/
│   ├── shared/
│   │   ├── types.ts              # Kontrak Scenario, Step, Folder, Dataset, Message
│   │   ├── template.ts           # Parser {{A1}}, {{A1+}}, {{A+1}}, {{line}}, {{var}}
│   │   ├── condition.ts          # Evaluator ekspresi kondisi (exists, text, var, url)
│   │   ├── text-match.ts         # Exact, wildcard, indeks untuk click_by_text
│   │   └── storage.ts            # Wrapper chrome.storage.local & session
│   ├── background/
│   │   ├── index.ts              # Listener lifecycle, Side Panel behavior, Port hub
│   │   ├── runner.ts             # Orchestrator utama (loopStack, callStack, AbortController)
│   │   ├── compiler.ts           # Validasi & pemetaan pasangan loop_start/end, if/else/end
│   │   ├── cdp.ts                # Wrapper chrome.debugger (click/type/keypress/upload/networkIdle)
│   │   ├── tabs.ts               # Navigasi, switch_tab, close_tab, download_file
│   │   └── keepalive.ts          # Penjaga agar Service Worker tidak tidur saat run panjang
│   ├── content/
│   │   ├── index.ts              # Receiver pesan di tiap frame (all_frames: true)
│   │   ├── dom-actions.ts        # click, click_by_text, click_each, type, hover, scroll, dropdown
│   │   ├── selector.ts           # queryElementsDeep (CSS + XPath + Shadow DOM) & generator selector
│   │   ├── wait.ts               # MutationObserver waitForElement & wait_for_value_change
│   │   ├── picker.ts             # Element Picker & Suggest interactive scanner (Shadow Root UI)
│   │   ├── recorder.ts           # Activity Recorder (capture click/input/select)
│   │   └── overlay.ts            # Full-Screen Execution Overlay (opacity + status + stop button)
│   └── sidepanel/
│       ├── index.html
│       ├── main.tsx
│       ├── styles/themes.css     # Preset tema via CSS Custom Properties
│       └── components/
│           ├── ScenarioTab.tsx   # Daftar step, folder collapsible, search, toolbar
│           ├── ActionModal.tsx   # Form + Tambah Step Baru (10 kategori + Opsi lanjutan)
│           ├── DatasetTab.tsx    # Grid Excel-like, Import/Export, Pick Data, Auto Map
│           ├── BottomPanel.tsx   # Tab Log, Overlay, Var, Tema, Info
│           └── SettingsTab.tsx   # Pengaturan global & manajemen izin opsional
└── tests/
    ├── template.test.ts
    ├── condition.test.ts
    ├── text-match.test.ts
    └── compiler.test.ts
```

## 3. Roadmap Pengembangan (5 Fase Terukur)

### Fase 1 — MVP Inti Side Panel + DOM Runner *(Estimasi: 2–3 hari)*
**Target:** Ekstensi bisa di-load di Chrome, menampilkan Side Panel, membuat/simpan/muat skenario JSON, dan menjalankan aksi dasar.
1. Setup Vite + TypeScript + `manifest.json` MV3 (`sidePanel`, `tabs`, `scripting`, `storage`).
2. Implementasi `shared/types.ts`, `storage.ts`, dan `background/runner.ts` linear (belum ada loop/if).
3. Implementasi 8 aksi inti: `navigate`, `click`, `click_by_text`, `type` (React/Vue safe), `selectDropdown`, `scroll`, `waitForElement`, `countdown`.
4. Bangun UI minimal: daftar step, form tambah/edit step, tombol `▶ Jalankan` / `■ Stop`, dan panel `Log` live.
- **Definisi Selesai:** Skenario isi form + klik tombol + scroll sukses jalan di `ghosthands-index`.

### Fase 2 — Dataset Excel-like, Placeholder & Loop *(Estimasi: 2–3 hari)*
**Target:** Otomasi input data massal berjalan end-to-end.
1. Implementasi `shared/template.ts` (`{{A1}}`, `{{A1+}}`, `{{A+1}}`, `{{line}}`, `{{var}}`) + unit test Vitest.
2. Implementasi `compiler.ts` untuk `loop_start` (`N` dan `auto`), `loop_end`, `loop_while_start`, `break`, `continue`.
3. Bangun `DatasetTab.tsx` (grid edit, `+ Baris/Kolom`, `Header ON/OFF`, import/export `.csv`/`.txt`/`.xlsx`, `Data Dummy`).
4. Tambah aksi `getVariable`, `setVariable`, `writeDataset`, `click_each`, dan panel utilitas `Var`.
- **Definisi Selesai:** Loop `auto` dari file CSV 50 baris berhasil mengisi form & klik tombol berurutan tanpa drop.

### Fase 3 — Foldering, Subroutine, Logic & Tab/Download *(Estimasi: 2 hari)*
**Target:** Skenario besar mudah dirawat dan mendukung alur multi-tab + percabangan.
1. Implementasi `FolderItem` collapsible, toggle aktif/nonaktif, klik kanan tambah folder, drag-and-drop, dan `call_folder` (subroutine dengan call stack).
2. Implementasi `if_start`, `else`, `if_end`, per-step `condition`, dan `retry` (`Opsi lanjutan`).
3. Implementasi manajemen tab & file: `click_open_new_tab`, `open_tab`, `reload_tab`, `switch_tab`, `close_tab`, `close_tab_by_index`, `download_file` (nama & subfolder custom).
4. Tambah fitur search bar step & `Full-Screen Execution Overlay` (`Overlay` tab).
- **Definisi Selesai:** Skenario bercabang dengan 2 folder subroutine + pindah tab + download ke subfolder custom berjalan stabil.

### Fase 4 — Engine CDP (`chrome.debugger`) & iFrame/Advanced *(Estimasi: 3 hari)*
**Target:** Menangani situs ketat (React kompleks, upload file tanpa dialog, cross-origin iFrame, network idle).
1. Implementasi `background/cdp.ts` dengan attach on-demand + cleanup otomatis pada `onDetach` & `RUN_FINISHED`.
2. Implementasi aksi CDP: `click_cdp`, `type_cdp`, `keypress_cdp`, `debug_evaluate`, `debug_upload`, `debug_event`, `debug_wait_for`, `waitForNetworkIdle`.
3. Implementasi `click_iframe`, `type_iframe`, `waitForElement_iframe` via `chrome.webNavigation.getAllFrames`.
4. Tambah `http_request`, `collectData`, dan mode jendela melayang (*Detached Floating Window*).
- **Definisi Selesai:** Upload file otomatis tanpa dialog OS + `keypress_cdp` (`Escape`) + `waitForNetworkIdle` lulus pengujian.

### Fase 5 — Element Picker (`Suggest`), Recorder & Polish *(Estimasi: 2 hari)*
**Target:** Pengguna non-coding bisa membuat skenario tanpa menulis selector manual.
1. Implementasi `picker.ts` (highlight Shadow Root + generator selector stabil + pemindai `Suggest`).
2. Implementasi `Pick Data` & `Auto Map` untuk mengisi Dataset Grid langsung dari halaman web.
3. Implementasi `recorder.ts` (`⏺ Rekam`) dengan debounce pengetikan dan konversi otomatis ke step.
4. Implementasi tab `Tema`, `Favorit`, dan validasi ekspor/impor JSON (peringatan keamanan jika mengandung kredensial).
- **Definisi Selesai:** User baru bisa merekam alur login + input 3 field tanpa mengetik satu pun CSS selector.

---

## 4. Matriks Pengujian QA (Target Sandbox Publik)

Gunakan dua situs uji publik yang sama dengan panduan resmi agar perilaku mudah diverifikasi:
- **Sandbox Utama:** `https://didenkuswendi.github.io/ghosthands-index/`
- **Sandbox Sekunder:** `https://the-internet.herokuapp.com/key_presses` dan `https://the-internet.herokuapp.com/add_remove_elements/`

| # | Kasus Uji | Langkah Pengujian | Hasil yang Diharapkan |
|---|---|---|---|
| 1 | DOM Click & Text Match | `click` pada tombol demo + `click_by_text` (`"Simpan"`, `"*hap*"`, `"Simpan \| last"`) | Notifikasi sukses muncul; tidak klik wrapper `div` |
| 2 | Framework-Safe Type & Dropdown | `type` ke input & textarea + `selectDropdown` by text (`Pilihan 2`) & by value (`value:opt2`) | Event `input`/`change` terpanggil, nilai tampil di log halaman |
| 3 | Scroll (Page, Area, IntoView) | `scroll` `300`, `#scrollArea\|down\|200`, `#scrollTarget\|intoView` | Elemen target masuk viewport |
| 4 | Dynamic Element Wait | Klik `#showHiddenBtn` → `waitForElement` `#hiddenElement` | Berhasil tepat saat elemen tampil tanpa perlu delay statis panjang |
| 5 | Loop + Dataset + `{{A1+}}` / `{{line}}` | Isi dataset `1..5` → `loop_start auto` → klik `#btnLoop-{{line}}` | Semua 5 tombol terklik sesuai urutan |
| 6 | Loop While + If/Else + Break | Uji `loop_while_start` pada `#whileCounter` dan `if_start` pada `#conditionCheckbox:checked` + `break` pada iterasi ke-3 | Loop berhenti presisi di iterasi ke-3 |
| 7 | Retry & Error Handling | `click` pada `#failingBtn` (tidak ada) dengan `retryCount: 3` | Log mencatat 3 percobaan ulang lalu berhenti bersih tanpa crash SW |
| 8 | Keypress & CDP | Buka `/key_presses` → jalankan `keypress` & `keypress_cdp` dengan `Escape` | Halaman menampilkan `You entered: ESCAPE` |
| 9 | Download Custom Path | Jalankan `download_file` dengan extra `test-auto/laporan.pdf` | File tersimpan di `Downloads/test-auto/laporan.pdf` |
| 10 | Mid-Run Stop & Side Panel Close | Jalankan loop 20 step → tutup Side Panel di step ke-5 → buka kembali | Skenario tetap berjalan di Service Worker; Side Panel sinkron ke step terkini; tombol `■ Stop` menghentikan dalam <500ms |
