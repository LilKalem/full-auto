<div align="center">
  <img src="./public/icons/logo.png" alt="Full Auto Logo" width="116" height="116" />
  <h1>Full Auto</h1>
  <p>
    <strong>Ekstensi Chrome Manifest V3 untuk otomasi browser lokal tanpa kode — cepat, deterministik, 100% lokal, dan siap berkolaborasi dengan AI Agent.</strong>
  </p>
  <p>
    <img src="https://img.shields.io/badge/Chrome-Manifest%20V3-10b981?style=flat-square" alt="Chrome MV3" />
    <img src="https://img.shields.io/badge/Actions-48%20Built--in-0ea5e9?style=flat-square" alt="48 Actions" />
    <img src="https://img.shields.io/badge/100%25%20Local-No%20Login%20%7C%20No%20Quota-334155?style=flat-square" alt="100% Local" />
    <img src="https://img.shields.io/badge/AI%20Ready-Prompt%20%2B%20Optional%20MCP-f59e0b?style=flat-square" alt="AI Ready" />
    <img src="https://img.shields.io/badge/License-MIT-64748b?style=flat-square" alt="MIT License" />
  </p>
</div>

---

## Mengapa Full Auto?

**Full Auto** dibangun untuk otomasi pekerjaan harian pribadi maupun kantor langsung dari **Chrome Side Panel** — tanpa login, tanpa OTP, tanpa kuota harian, tanpa server eksternal, dan tanpa biaya tambahan.

Saat butuh membuat alur kompleks, Anda bisa melibatkan **AI Agent** (ChatGPT, Claude, Gemini, Antigravity, Cursor, Codex) untuk mereview halaman dan menyusun `scenario.json` + template Excel-nya. Setelah jadi, eksekusi sehari-hari berjalan **100% deterministik di Chrome dengan 0 token AI**.

---

## Fitur Utama

### 1. Engine Hibrida DOM + CDP (48 Aksi Terpadu)
| Kategori | Aksi Utama |
|---|---|
| **Browser & Tab** | `navigate`, `open_tab`, `reload_tab`, `switch_tab`, `close_tab`, `close_tab_by_index`, `download_file` (subfolder & nama file custom), `show_fullscreen_overlay` |
| **Mouse & Keyboard** | `click`, `click_by_text` (exact, `*wildcard*`, `\| 2`, `\| last`), `click_each`, `click_open_new_tab`, `hover`, `scroll`, `type` (aman untuk React/Vue/Angular), `keypress`, `selectDropdown` |
| **Wait & Sinkronisasi** | `waitForElement`, `waitForPageLoad`, `waitForNetworkIdle` (CDP), `wait_until`, `wait_for_value_change`, `countdown` (tetap / rentang acak) |
| **Alur & Logika** | `loop_start` (`N` atau `auto`), `loop_while_start`, `loop_end`, `break`, `continue`, `if_start`, `else`, `if_end`, `call_folder` (subroutine), `stop_scenario` |
| **Data & Variabel** | `getVariable`, `setVariable`, `writeDataset`, `collectData`, `http_request` |
| **Advanced CDP & iFrame** | `click_cdp`, `type_cdp`, `keypress_cdp`, `debug_evaluate`, `debug_upload` (upload file tanpa dialog OS), `debug_event`, `debug_wait_for`, `click_iframe`, `type_iframe`, `waitForElement_iframe` |

### 2. Tab `AI` — Siap Pakai Tanpa Setup (Zero-Setup Standalone)
- **Multi-State Page Snapshot:** Potret halaman aktif lalu klik **Tambah State** untuk modal atau halaman lanjutan. Otomatis menembus **open Shadow DOM** dan **child iFrame** (`frame:N >> #sel`), lengkap dengan `<label>`, opsi `<select>`, ARIA combobox, `<input type="file">`, struktur tabel, dan alert/heading.
- **Mode Privasi (Aktif Default):** Nilai `input[type="password"]` diblokir total; nilai input terketik, email, nomor panjang/NIK, token query URL, dan sample dataset di-mask otomatis sebelum disalin ke AI.
- **Template Dataset 2 Arah:**
  - *Sudah punya Excel?* Header dataset aktif otomatis masuk ke paket prompt agar AI langsung memakai nama kolom Anda.
  - *Belum punya Excel?* AI mengembalikan bundel `scenario` + `datasetTemplate`, lalu Full Auto otomatis membuat dataset + menyediakan tombol 1-klik **Download Template `.xlsx` / `.csv`**.
- **Validasi 3 Lapis & Live DOM Preflight:**
  - *Auto-repair ringan transparan:* kupas markdown ```` ```json ```` / teks luar, lengkapi `param` opsional.
  - *Hard Block:* deteksi `loop`/`if` tak seimbang, operator kondisi tidak didukung (`&&`/`||`), target `call_folder` hilang, URL terlarang, koordinat `writeDataset` invalid.
  - *Live DOM Preflight + Safety Gate:* uji selector langsung ke tab aktif & iFrame (`cocok`, `ambigu`, `hilang`, `dinamis`), deteksi kredensial literal, konfirmasi wajib untuk aksi sensitif (`debug_evaluate`, `debug_upload`, `http_request`), serta tombol 1-klik **Copy Error Validasi untuk AI** dan **Debug AI** di panel Log.

### 3. Integrasi MCP Opsional (`mcp-bridge/`)
Bagi pengguna **Antigravity**, **Claude Code / Desktop**, **Cursor**, atau **Codex CLI**, tersedia folder terpisah **[`mcp-bridge/`](./mcp-bridge/README.md)** (**0 dependensi npm**, cukup Node.js ≥18) agar AI Agent bisa langsung:
- membaca spesifikasi 48 aksi (`get_spec`),
- menginspeksi tab & DOM halaman (`list_tabs`, `inspect_page`, `get_dataset_schema`),
- menjalankan validasi + Live DOM Preflight (`validate_scenario`),
- mengirim draft skenario + template dataset ke Full Auto (`push_scenario_draft`),
- membaca laporan error terakhir untuk perbaikan cepat (`get_last_run_report`).

> **Prinsip Keamanan MCP:** Bind ketat ke `127.0.0.1`, validasi `Origin` ekstensi Chrome, autentikasi token SHA-256 `timingSafeEqual`, dan **tidak ada tool eksekusi** — tombol **Jalankan** tetap sepenuhnya di tangan Anda. Ekstensi tetap **100% normal & offline** saat MCP tidak diaktifkan.

### 4. Produktivitas & Kontrol Eksekusi
- **Dataset Grid Excel-like:** Import/Export `.xlsx`/`.csv`/`.txt`, copy-paste langsung dari Excel/Sheets, placeholder `{{NamaKolom}}`, `{{A2+}}`, `{{A+1}}`, `{{line}}`, `{{row}}`, `{{var}}`, plus **Pick Data** & **Auto Map**.
- **Element Picker (`Suggest`) & Activity Recorder (`Rekam`):** Highlight hijau emerald + generator selector stabil (tahan ID dinamis React/MUI/Radix) dan rekaman klik/ketik ber-debounce.
- **Kontrol Penuh:** **Jeda/Lanjut** (overlay otomatis sembunyi sementara untuk CAPTCHA/OTP manual), **Mulai dari step ini**, **Duplikasi step**, **Detached Floating Window**, **Backup & Restore Semua (.json)** dengan deteksi kredensial, dan **4 Tema** (`Dark Slate`, `Dark Emerald`, `Midnight Blue`, `Clean Light`).

---

## Cara Pemasangan

### Prasyarat
- **Node.js ≥ 18.18** & **npm**
- **Google Chrome** (atau browser berbasis Chromium seperti Edge / Brave)

### Langkah Install (Load Unpacked)
```bash
git clone https://github.com/LilKalem/full-auto.git
cd full-auto
npm install
npm run verify
```
1. Buka `chrome://extensions` di Chrome.
2. Aktifkan **Developer mode** di pojok kanan atas.
3. Klik **Load unpacked** lalu pilih folder **`dist/`**.
4. Klik ikon **Full Auto** di toolbar Chrome untuk membuka Side Panel.

*(Untuk membagikan ke komputer kantor lain tanpa Node.js, jalankan `npm run pack` untuk menghasilkan `release/full-auto-v1.0.0.zip`, ekstrak, lalu Load unpacked.)*

---

## Cara Pakai dengan AI Agent

### Opsi A — Tanpa Konfigurasi Tambahan (ChatGPT / Claude / Gemini Web)
1. Buka situs target di Chrome, lalu buka tab **`AI` → `Buat Prompt`**.
2. Isi singkat **Tujuan Otomasi**, klik **Potret Halaman** *(dan **Tambah State** jika ada modal/halaman 2)*.
3. Klik **Copy Paket Prompt untuk AI**, tempel ke chat AI pilihan Anda.
4. Salin JSON hasil AI, pindah ke sub-tab **`Tempel JSON`**, klik **Cek Selector di Halaman Aktif**, unduh template Excel jika perlu, lalu klik **Terapkan Skenario**.

### Opsi B — Koneksi Langsung via MCP (`mcp-bridge/`)
Ikuti panduan 3 langkah lengkap (termasuk contoh config Antigravity, Claude Desktop/Code, dan Cursor) di **[`mcp-bridge/README.md`](./mcp-bridge/README.md)**.

---

## Struktur Proyek

```text
full-auto/
├── public/                 # manifest.json (MV3) & logo/icon PNG (16/48/128/512)
├── src/
│   ├── shared/             # Tipe, 48 aksi, template, kondisi, validasi AI, prompt, privasi, storage
│   ├── background/         # Service Worker, WorkflowRunner, compiler, CDP controller, MCP client
│   ├── content/            # DOM actions, selector/Shadow DOM, picker, recorder, overlay, AI snapshot
│   └── sidepanel/          # UI Preact (ScenarioTab, DatasetTab, AiTab, SettingsTab, BottomPanel)
├── mcp-bridge/             # Paket MCP server terpisah (zero-dependency Node.js >=18)
├── scripts/                # Build 3-pass Vite, verifikasi MV3 CSP, icon generator, zip packer
├── tests/                  # Unit test Vitest (115+ kasus uji)
└── docs/                   # Dokumentasi arsitektur, katalog aksi, dan spesifikasi teknis
```

## Perintah Pengembangan

| Perintah | Fungsi |
|---|---|
| `npm run typecheck` | Cek TypeScript strict (`tsc --noEmit`) |
| `npm test` | Jalankan seluruh unit test Vitest (`happy-dom`) |
| `npm run build` | Build 3-pass Vite (`sidepanel`, `background.js`, `content.js` IIFE) |
| `npm run verify` | Jalankan `typecheck` + `test` + `build` + audit bundle MV3 |
| `npm run pack` | Jalankan `verify` lalu kemas `release/full-auto-v<versi>.zip` |
| `npm run generate-icons` | Regenerasi `icon16/48/128.png` dari `public/icons/logo.png` |
| `node --test mcp-bridge/test/bridge.test.mjs` | Jalankan tes keamanan & RPC `mcp-bridge` |

## Dokumentasi & Lisensi

- Dokumentasi teknis lengkap: [docs/README.md](./docs/README.md)
- Panduan MCP Bridge: [mcp-bridge/README.md](./mcp-bridge/README.md)
- Lisensi: [MIT License](./LICENSE) © 2026 Nafis Muhammad
