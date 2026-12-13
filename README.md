# Full Auto — Chrome Extension MV3

Otomasi browser lokal tanpa kode berbasis Chrome Side Panel untuk pemakaian pribadi dan kantor. **100% lokal & terbuka** (tanpa login, OTP, kuota, pembayaran, atau server eksternal).

## Fitur Utama (`v1.0.0`)
- **48 Aksi Terpadu:** DOM (`click`, `click_by_text`, `type`, `selectDropdown`, `scroll`, `hover`, `waitForElement`), Browser/Tab/Download custom subfolder, Loop/If-Else/Subroutine (`call_folder`), Variabel/Dataset, iFrame, HTTP Request, dan CDP on-demand (`chrome.debugger`).
- **Dataset Grid Excel-like:** Import/Export `.xlsx`/`.csv`/`.txt`, copy-paste langsung dari Excel/Sheets, placeholder `{{A1}}`/`{{A2+}}`/`{{A+1}}`/`{{line}}`/`{{var}}`, plus **Pick Data** & **Auto Map**.
- **Element Picker (`Suggest`) & Activity Recorder (`Rekam`):** Highlight hijau emerald + tooltip selector (termasuk open Shadow DOM), rekam klik/ketik/dropdown ber-debounce.
- **Kontrol Eksekusi:** **Jeda/Lanjut** (overlay otomatis tersembunyi sementara untuk CAPTCHA/OTP manual), **Mulai dari step ini**, **Duplikasi step**, dan filter log `Semua / Error / Warn`.
- **Keamanan & Portabilitas:** `unlimitedStorage`, peringatan kredensial inline saat Export JSON/Backup, **Backup & Restore Semua Data (.json)**, 4 tema (`Dark Slate`, `Dark Emerald`, `Midnight Blue`, `Clean Light`), dan pin `★ Favorit`.

## Pemasangan (Load Unpacked)
1. Jalankan `npm install` lalu `npm run verify`.
2. Buka `chrome://extensions`, aktifkan **Developer mode**.
3. Klik **Load unpacked**, pilih folder `dist/` (atau ekstrak `release/full-auto-v1.0.0.zip` di komputer kantor lain).

## Perintah
| Perintah | Fungsi |
|---|---|
| `npm run typecheck` | Cek TypeScript (`strict: true`) |
| `npm test` | Jalankan unit test Vitest (`happy-dom`) |
| `npm run build` | Build 3-pass Vite (`sidepanel`, `background`, `content.js` IIFE) |
| `npm run verify` | Jalankan `typecheck` + `test` + `build` + audit MV3 |
| `npm run pack` | Jalankan `verify` lalu kemas `release/full-auto-v<versi>.zip` |

## Backup & Pindah Komputer
1. Buka tab **Pengaturan** → klik **Backup Semua (.json)**.
2. Di komputer baru, install ekstensi lalu buka **Pengaturan** → **Restore Backup** (pilih **Gabungkan (Aman)** atau **Timpa Semua**).

## Dokumentasi Teknis
Lihat spesifikasi lengkap di [docs/README.md](./docs/README.md).
