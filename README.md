<div align="center">
  <img src="./public/icons/logo.png" alt="Full Auto" width="108" height="108" />
  <h1>Full Auto</h1>
  <p>Ekstensi Chrome Manifest V3 untuk otomasi browser lokal lewat Side Panel.</p>
  <p>
    <img src="https://img.shields.io/badge/Chrome-MV3-10b981?style=flat-square" alt="Chrome MV3" />
    <img src="https://img.shields.io/badge/Aksi-48-0ea5e9?style=flat-square" alt="48 Aksi" />
    <img src="https://img.shields.io/badge/Penyimpanan-Lokal-334155?style=flat-square" alt="Lokal" />
    <img src="https://img.shields.io/badge/MCP-Opsional-f59e0b?style=flat-square" alt="MCP Opsional" />
    <img src="https://img.shields.io/badge/License-MIT-64748b?style=flat-square" alt="MIT License" />
  </p>
</div>

Full Auto menjalankan skenario otomasi langsung di Chrome Side Panel. Semua skenario, dataset, dan log tersimpan lokal di `chrome.storage.local` tanpa akun, server eksternal, atau batasan kuota.

Untuk membuat skenario di halaman yang kompleks, Anda bisa memakai bantuan AI (ChatGPT, Claude, Gemini, Antigravity, Cursor, atau Codex) untuk menyusun `scenario.json` dan template Excel-nya. Setelah skenario masuk ke Full Auto, eksekusi harian berjalan penuh di browser tanpa memanggil AI lagi.

## Daftar Fitur

### 48 Aksi DOM, CDP, dan iFrame
| Kategori | Aksi |
|---|---|
| Browser & Tab | `navigate`, `open_tab`, `reload_tab`, `switch_tab`, `close_tab`, `close_tab_by_index`, `download_file`, `show_fullscreen_overlay` |
| Mouse & Keyboard | `click`, `click_by_text`, `click_each`, `click_open_new_tab`, `hover`, `scroll`, `type` (kompatibel React/Vue/Angular), `keypress`, `selectDropdown` |
| Wait | `waitForElement`, `waitForPageLoad`, `waitForNetworkIdle`, `wait_until`, `wait_for_value_change`, `countdown` |
| Loop & Logika | `loop_start` (`N` atau `auto`), `loop_while_start`, `loop_end`, `break`, `continue`, `if_start`, `else`, `if_end`, `call_folder`, `stop_scenario` |
| Variabel & Data | `getVariable`, `setVariable`, `writeDataset`, `collectData`, `http_request` |
| CDP & iFrame | `click_cdp`, `type_cdp`, `keypress_cdp`, `debug_evaluate`, `debug_upload`, `debug_event`, `debug_wait_for`, `click_iframe`, `type_iframe`, `waitForElement_iframe` |

### Tab AI (Standalone, Tanpa Setup)
- **Multi-State Page Snapshot:** Potret halaman aktif lalu tambah state berikutnya untuk modal atau halaman lanjutan. Scanner menembus open Shadow DOM dan child iFrame (`frame:N >> #selector`), serta membaca `<label>`, opsi `<select>`, kontrol ARIA, `<input type="file">`, tabel, dan alert.
- **Mode Privasi:** Aktif secara bawaan. Nilai `input[type="password"]` tidak pernah disalin. Isi input lain, email, angka panjang, token query URL, dan sample dataset di-mask sebelum masuk ke prompt.
- **Template Dataset 2 Arah:** Jika Anda sudah mengimpor Excel/CSV di tab Dataset, header kolomnya ikut masuk ke prompt agar AI memakai nama kolom yang sama. Jika belum, AI mengembalikan `datasetTemplate` bersama skenario dan Anda bisa mengunduh template `.xlsx` atau `.csv` dalam satu klik.
- **Validasi 3 Lapis & Preflight Selector:** Menormalisasi blok markdown ```` ```json ```` dan parameter opsional, memblokir error fatal (loop/if tak seimbang, operator kondisi `&&`/`||`, `call_folder` hilang, URL terlarang, koordinat sel invalid), menguji selector langsung ke tab aktif, dan menampilkan konfirmasi keamanan untuk aksi sensitif (`debug_evaluate`, `debug_upload`, `http_request`). Jika gagal saat validasi atau saat berjalan, tersedia tombol salin laporan error (`Debug AI`) untuk ditempel balik ke AI.

### Jembatan MCP Opsional (`mcp-bridge/`)
Jika memakai Antigravity, Claude Desktop/Code, Cursor, atau Codex CLI, folder [`mcp-bridge/`](./mcp-bridge/README.md) menyediakan server MCP lokal tanpa dependensi npm (cukup Node.js 18+). Agent dapat memanggil 7 tool (`get_spec`, `list_tabs`, `inspect_page`, `get_dataset_schema`, `validate_scenario`, `push_scenario_draft`, `get_last_run_report`).

Server hanya bind ke `127.0.0.1`, memeriksa origin `chrome-extension://`, memverifikasi pairing token dengan SHA-256 `timingSafeEqual`, dan tidak mengekspos tool eksekusi. Tombol Jalankan tetap hanya bisa ditekan manual oleh pengguna di Side Panel. Ekstensi tetap berjalan normal saat MCP dimatikan.

### Fitur Harian Lainnya
- Dataset grid bergaya Excel dengan import/export `.xlsx`, `.csv`, `.txt`, copy-paste dari spreadsheet, placeholder `{{NamaKolom}}`, `{{A2+}}`, `{{A+1}}`, `{{line}}`, `{{row}}`, `{{var}}`, serta Pick Data dan Auto Map.
- Element Picker (`Suggest`) untuk mencari selector stabil dan Activity Recorder (`Rekam`) dengan debounce input.
- Jeda/Lanjut (overlay otomatis sembunyi sementara untuk CAPTCHA/OTP manual), mulai dari step tertentu, duplikasi step, jendela melayang (Detached Floating Window), Backup & Restore `.json` dengan deteksi kredensial, dan 4 pilihan tema.

## Pemasangan

Prasyarat: Node.js 18.18+, npm, dan Google Chrome (atau browser Chromium lain).

```bash
git clone https://github.com/LilKalem/full-auto.git
cd full-auto
npm install
npm run verify
```

1. Buka `chrome://extensions` dan aktifkan **Developer mode**.
2. Klik **Load unpacked**, lalu pilih folder `dist/`.
3. Klik ikon Full Auto di toolbar Chrome untuk membuka Side Panel.

Untuk memasang di komputer lain tanpa Node.js, jalankan `npm run pack` untuk membuat `release/full-auto-v1.0.0.zip`, ekstrak zip tersebut, lalu Load unpacked.

## Cara Pakai dengan AI

**Tanpa konfigurasi tambahan (ChatGPT / Claude / Gemini Web):**
Buka halaman target, masuk ke tab **AI -> Buat Prompt**, tulis tujuan singkat, klik **Potret Halaman** (dan **Tambah State** untuk modal/halaman lanjutan), lalu klik **Copy Paket Prompt untuk AI**. Tempel JSON hasil AI di sub-tab **Tempel JSON**, cek selector di halaman aktif, unduh template Excel jika ada, lalu klik **Terapkan Skenario**.

**Koneksi langsung via MCP:**
Lihat panduan aktivasi dan contoh konfigurasi client di [`mcp-bridge/README.md`](./mcp-bridge/README.md).

## Struktur Proyek

```text
full-auto/
├── public/                 # manifest.json (MV3) dan aset logo/icon PNG
├── src/
│   ├── shared/             # Tipe, 48 aksi, template, kondisi, validasi AI, prompt, privasi, storage
│   ├── background/         # Service Worker, WorkflowRunner, compiler, CDP, MCP client
│   ├── content/            # DOM actions, selector/Shadow DOM, picker, recorder, overlay, snapshot AI
│   └── sidepanel/          # UI Preact (ScenarioTab, DatasetTab, AiTab, SettingsTab, BottomPanel)
├── mcp-bridge/             # Server MCP opsional tanpa dependensi npm (Node.js 18+)
├── scripts/                # Build 3-pass Vite, audit MV3 CSP, icon generator, zip packer
└── tests/                  # Unit test Vitest (115 kasus uji)
```

## Perintah

| Perintah | Fungsi |
|---|---|
| `npm run typecheck` | Cek TypeScript strict (`tsc --noEmit`) |
| `npm test` | Jalankan unit test Vitest (`happy-dom`) |
| `npm run build` | Build 3-pass Vite (`sidepanel`, `background.js`, `content.js` IIFE) |
| `npm run verify` | Jalankan `typecheck`, `test`, `build`, dan audit bundle MV3 |
| `npm run pack` | Jalankan `verify` lalu kemas `release/full-auto-v<versi>.zip` |
| `npm run generate-icons` | Regenerasi `icon16/48/128.png` dari `public/icons/logo.png` |
| `node --test mcp-bridge/test/bridge.test.mjs` | Jalankan tes keamanan & RPC `mcp-bridge` |

## Lisensi

[MIT License](./LICENSE) (c) 2026 Nafis Muhammad.
