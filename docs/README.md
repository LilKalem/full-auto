# Dokumentasi Riset & Pengembangan — Kloning GhostHands (Chrome Extension MV3)

Dokumentasi teknis untuk membangun ulang (*clean-room implementation*) ekstensi otomasi browser tanpa kode bergaya **GhostHands** berbasis Chrome Extension Manifest V3.

## Ruang Lingkup Proyek

- **Tujuan:** Khusus penggunaan pribadi dan pekerjaan kantor (*internal/personal use*).
- **Tanpa Monetisasi:** Tidak menyertakan login/OTP, sistem pembayaran, verifikasi lisensi/Device ID, pembatasan kuota harian, maupun penguncian fitur berbayar.
- **100% Lokal & Terbuka Penuh:** Seluruh fitur (DOM, CDP, Dataset, Foldering, Recorder, Download) aktif penuh tanpa komunikasi ke server eksternal.

## Peta Dokumen

| # | Dokumen | Isi Utama | Kapan Dibaca |
|---|---|---|---|
| 01 | [01-research-findings.md](./01-research-findings.md) | Hasil riset publik GhostHands (UI, fitur, 17 video panduan, sandbox, izin) | Sebelum desain fitur |
| 02 | [02-system-architecture.md](./02-system-architecture.md) | Arsitektur MV3: Side Panel, Service Worker, Content Script, dan CDP (`chrome.debugger`) | Sebelum setup proyek |
| 03 | [03-data-models-and-storage.md](./03-data-models-and-storage.md) | Tipe TypeScript untuk Scenario JSON, Step, Folder, Dataset Grid, Variabel, dan Parser `{{...}}` | Saat membuat core state & engine |
| 04 | [04-action-catalog-spec.md](./04-action-catalog-spec.md) | Spesifikasi 10 kategori aksi (DOM + CDP + iFrame + Loop + Logic + Download) | Saat implementasi executor aksi |
| 05 | [05-ui-ux-specification.md](./05-ui-ux-specification.md) | Wireframe Side Panel, Dataset Excel-like, Element Picker (`Suggest`), Recorder, Overlay | Saat membangun antarmuka |
| 06 | [06-development-roadmap-and-qa.md](./06-development-roadmap-and-qa.md) | Pilihan tech stack, struktur folder, roadmap 5 fase, dan skenario QA | Saat mulai coding & testing |

## Ringkasan Cara Kerja GhostHands (Inti Teknis)

1. **Host UI di Chrome Side Panel** (`chrome.sidePanel`) dengan opsi *detached floating popup window* agar panel tetap terlihat saat berpindah halaman.
2. **Engine Eksekusi Hibrida (2 Lapisan):**
   - **Lapisan DOM (Content Script / `chrome.scripting`):** menangani klik, ketik, hover, scroll, dropdown, `click_by_text`, Shadow DOM, dan iFrame tanpa memunculkan banner debugger Chrome.
   - **Lapisan CDP (`chrome.debugger`):** diaktifkan untuk aksi berat/ketat (`click_cdp`, `type_cdp`, `keypress_cdp`, `debug_upload`, `debug_evaluate`, `waitForNetworkIdle`) agar menghasilkan event browser asli (`isTrusted: true`) dan bypass keterbatasan JS halaman.
3. **Alur Kerja Terstruktur:** Step disusun berurutan, dikelompokkan dalam **Folder** (yang bisa di-toggle aktif/nonaktif sekaligus dipanggil ulang seperti *function/subroutine*), dan mendukung `Loop`, `If/Else`, `Retry`, dan `Break`.
4. **Dataset Grid Excel-like:** Impor dari Excel/CSV/TXT atau *live DOM picker*, lalu disuntikkan ke parameter step memakai sintaks `{{A1}}`, `{{A1+}}`, `{{A+1}}`, `{{line}}`, dan `{{namaVariabel}}`.
5. **Penyimpanan 100% Lokal:** Skenario diekspor/impor sebagai file JSON lokal dan disimpan di `chrome.storage.local`.

## Mulai Developing (Urutan Eksekusi)

1. Baca [02-system-architecture.md](./02-system-architecture.md) untuk memahami pembagian proses MV3.
2. Salin kontrak tipe data dari [03-data-models-and-storage.md](./03-data-models-and-storage.md).
3. Ikuti **Fase 1 (MVP)** di [06-development-roadmap-and-qa.md](./06-development-roadmap-and-qa.md) — estimasi 2–3 hari kerja untuk ekstensi pertama yang bisa klik, ketik, navigasi, dan jalan di Side Panel.
