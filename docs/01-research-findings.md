# 01. Hasil Riset Publik GhostHands

Dokumen ini merangkum temuan faktual dari sumber publik resmi pembuat GhostHands (`@didenkuswendi` / `KerjaCepet | Otomasi Kerja`) sebagai basis spesifikasi fungsional *clean-room* (tanpa membongkar/menyalin kode sumber milik pihak lain).

## 1. Sumber Riset Publik

| Sumber | URL | Informasi yang Diperoleh |
|---|---|---|
| Playlist TikTok Resmi (`Panduan GhostHands \| NEW`) | `https://www.tiktok.com/@didenkuswendi/playlist/Panduan%20GhostHands%20%7C%20NEW-7688734018503625480` | 17 dari 22 video terlihat publik (caption penuh + inspeksi visual UI v1.0.0) |
| Playlist Demo (`Show Off : Ghost Hands`) | `https://www.tiktok.com/@didenkuswendi/playlist/Show%20Off%20%3A%20Ghost%20Hands%20%F0%9F%91%BB-7642247069775710994` | 125 video studi kasus otomasi nyata |
| Halaman Indeks & Sandbox Uji Resmi | `https://didenkuswendi.github.io/ghosthands-index/` | Daftar fitur, tabel izin Chrome, sintaks selector, format aksi, dan halaman demo elemen DOM |
| Resource Hub Resmi | `https://www.didenkuswendi.com/p/resource-hub.html` | Model distribusi, FAQ, cakupan target otomasi, dan model penyimpanan lokal |

## 2. Profil Produk & Model Distribusi

- **Jenis Produk:** Ekstensi browser Chromium (Chrome 88+, Edge, Brave, Opera, Vivaldi). Tidak mendukung Firefox/Safari karena ketergantungan pada Chrome `sidePanel` API.
- **Distribusi:** Unduhan ZIP manual (`Load unpacked` lewat `chrome://extensions` dengan Developer Mode aktif), bukan melalui Chrome Web Store.
- **Model Eksekusi:** 100% lokal di mesin pengguna (*client-side*). Ekspor/impor skenario menggunakan file **JSON lokal**.
- **Model Lisensi (Original):**
  - Versi awal: Gratis 10 eksekusi step/hari, upgrade Premium Unlimited via Trakteer dengan verifikasi `Device ID`.
  - Versi v1.0.0 (video Sep–Okt 2026): Login OTP khusus `@gmail.com` + tab `Lisensi` (status kuota & masa aktif).
  - *Keputusan untuk kloning:* **Dihapus sepenuhnya.** Proyek ini khusus untuk pemakaian pribadi & pekerjaan kantor, jadi tidak ada login OTP, Device ID, integrasi pembayaran, tab `Lisensi`, maupun pembatasan kuota/fitur berbayar.
- **Target Kasus Penggunaan yang Sering Didemokan:**
  - Portal pemerintahan/kesehatan Indonesia: Edabu BPJS Kesehatan, P-Care/E-Claim BPJS, CKG/SITB/Microsite/SIHA Kemenkes.
  - Aplikasi internal bisnis: HR, Payroll, data entry rapot/produksi/F&B.
  - Media sosial & konten: WhatsApp Web, Instagram, TikTok, Threads, X, YouTube, Blogger.

## 3. Arsitektur UI yang Diamati (v1.0.0)

### Mode Jendela
1. **Chrome Side Panel (Utama):** Menempel di sisi kanan tab aktif sehingga pengguna melihat langsung proses otomasi pada halaman target.
2. **Detached Floating Window (Sekunder):** Jendela popup `chrome-extension://...` terpisah (diamati pada Video #17).

### Navigasi Atas (3 Tab Utama)
1. **`Dirty Hands`** — Editor skenario & daftar step (memiliki dropdown skenario, rename, toolbar aksi, search bar step, dan tombol utama `▶ Jalankan Semua Step`).
2. **`Death Notes`** — Editor dataset bergaya spreadsheet (`Dataset (Excel-like)`) dengan indikator dimensi (`N baris x M kolom`).
3. **`Lisensi`** — Status lisensi, kuota, dan aktivasi.

### Tab Utilitas Bawah (5 Tab)
1. **`Log`** — Log eksekusi bertanda waktu (*timestamped*), misal `[10:44:10 PM] Semua step selesai dijalankan!`.
2. **`Overlay`** — Kontrol penutup layar penuh pada tab target (`Opacity` slider, `Pesan overlay`, `Terapkan`, `Sembunyi`) untuk mencegah klik tak sengaja sekaligus menampilkan progres.
3. **`Var`** — Inspektor variabel runtime (terlihat mulai update tema hijau di Video #10).
4. **`Tema`** — Pilihan tema warna UI (dark green, dark blue, emerald green).
5. **`Info`** — Informasi versi ekstensi, lisensi, dan kuota.

## 4. Temuan Fitur Kunci dari 17 Video Playlist

| # | Video ID | Fokus Fitur | Detail Teknis yang Diamati |
|---|---|---|---|
| 01 | `7688735708663631111` | Layout Awal & Auth | Side Panel, login OTP Gmail, 3 tab atas, 4–5 tab bawah, tabel step (`No \| Aksi \| Parameter \| Extra \| Aksi`) |
| 02 | `7688893036226481416` | Dataset (`Death Notes`) | Grid Excel-like; impor Excel/CSV/TXT; `Pick Data`, `Auto Map`, `Data Dummy`; sintaks `{{A1}}`, `{{A1+}}`, `{{A+1}}` |
| 03 | `7690264929416367361` | Foldering | Kartu folder *collapsible*, badge jumlah step, toggle hijau aktif/nonaktif, klik kanan buat folder, folder dapat dipanggil ulang seperti **fungsi** |
| 04 | `7692073838275841288` | Klik Elemen (`click`) | Form `+ Tambah Step Baru` dengan 10 kategori aksi; `Parameter`, `Nilai tambahan`, `Kondisi`; dukungan CDP di kategori `Advanced` |
| 05 | `7692290189963660562` | Klik by Text (`click_by_text`) | Cocok untuk user awam tanpa CSS selector; mendukung exact, `*wildcard*`, `awalan*`, `*akhiran`, dan indeks (`Text \| 2`, `Text \| last`) |
| 06 | `7692376365894552833` | Klik Pola / Semua (`click_each`) | Iterasi otomatis mengklik semua elemen yang cocok dengan selector/pola (tag, CSS, class, XPath) + delay antar klik (default 500ms) |
| 07 | `7692390603568499976` | Hover (`hover`) | Simulasi mouse over untuk memunculkan tooltip/menu dropdown |
| 08 | `7692439308229184775` | Scroll (`scroll`) | Scroll halaman (`300`, `-200`), scroll container tertentu arah `down/up/left/right`, dan `#selector\|intoView` |
| 09 | `7692723041234636040` | Buka di Tab Baru (`click_open_new_tab`) | Klik link/elemen ber-URL dan membuka hasilnya di tab baru |
| 10 | `7692735189436435720` | Navigasi URL Dinamis | Aksi `Navigasi` menggabungkan URL statis dengan placeholder dataset seperti `https://.../{{A1}}`; tombol `Export` & toggle `Header: OFF` di Dataset |
| 11 | `7693932632794483986` | Manajemen Tab & Reload | Buka tab, tutup tab, dan reload halaman untuk alur multi-tab |
| 12 | `7694294562575011090` | Pindah Tab (`switch_tab`) | Berpindah tab aktif secara otomatis |
| 13 | `7694877165426445575` | Tutup Tab/Browser (`close_tab_by_index`) | Menutup tab berdasarkan indeks atau menutup browser demi menghemat RAM Chrome |
| 14 | `7696551509374274824` | Download Massal (`download_file`) | Unduh banyak file dengan nama file & subfolder custom (contoh: `Downloads\downloads\laporan.pdf`); kotak pencarian step muncul di UI |
| 15 | `7696716935387565330` | Pengetikan (`type`) | Mengetik teks ke input/textarea termasuk placeholder dataset & variabel |
| 16 | `7696909106958830856` | Keypress (`keypress`) | Mengirim tombol khusus (`Control`, `Shift`, `Backspace`, `F1–F12`, `Escape`, dll.) |
| 17 | `7700019365021781266` | Kondisi Elemen & Wait | Trigger aksi berdasarkan ada/tidaknya elemen; 6 aksi kategori `Tunggu` terlihat (`waitForElement`, `waitForPageLoad`, `waitForNetworkIdle`, `wait_until`, `wait_for_value_change`, `countdown`) |

## 5. Kategori Aksi yang Teramati (10 Kategori)

Dari layar `+ Tambah Step Baru` (Video #04 & #17):

1. `Favorit` (10)
2. `Mouse` (6): `click`, `click_by_text`, `click_each`, `hover`, `scroll`, `click_open_new_tab`
3. `Browser` (7): `navigate`, `switch_tab`, `close_tab_by_index`, `download_file`, dll.
4. `Keyboard` (2): `type`, `keypress`
5. `Form` (2): `selectDropdown`, `uploadFile`
6. `Tunggu` / Wait (6): `waitForElement`, `waitForPageLoad`, `waitForNetworkIdle`, `wait_until`, `wait_for_value_change`, `countdown`
7. `Loop` (9): `loop_start`, `loop_end`, `loop_while_start`, `break`, dll.
8. `Logic` (5): `if_start`, `else`, `if_end`, `retry`, dll.
9. `Variable` (5): `getVariable`, dll.
10. `Advanced` (14): `collectData`, `show_alert`, `show_fullscreen_overlay`, `click_cdp`, `type_cdp`, `keypress_cdp`, `debug_evaluate`, `debug_upload`, `debug_event`, `debug_wait_for`, `http_request`, `click_iframe`, `type_iframe`, `waitForElement_iframe`

> **Temuan Arsitektur Paling Penting:** Keberadaan aksi `*_cdp`, `debug_*`, dan `waitForNetworkIdle` membuktikan bahwa GhostHands menggabungkan **Content Script DOM Injection** dengan **Chrome DevTools Protocol (`chrome.debugger`)**. Strategi hibrida inilah yang membuatnya sanggup mengotomasi situs modern (React/Vue/Angular, Shadow DOM, `<input type="file">`, dan situs dengan validasi event `isTrusted`).

## 6. Izin Chrome yang Didokumentasikan vs Dibutuhkan Kloning

| Permission | Status di Indeks Resmi | Kebutuhan pada Kloning Penuh |
|---|---|---|
| `activeTab` | Didokumentasikan | Akses tab aktif saat user memicu picker/recorder |
| `scripting` | Didokumentasikan | Injeksi content script & eksekusi aksi DOM/iFrame |
| `storage` | Didokumentasikan | Menyimpan skenario, dataset, tema, dan state runtime |
| `sidePanel` | Didokumentasikan | Menampilkan UI utama di Chrome Side Panel |
| `tabs` | Didokumentasikan | Navigasi, buka/tutup/pindah tab, query tab aktif |
| `<all_urls>` (`host_permissions`) | Didokumentasikan | Menjalankan otomasi & `http_request` di domain apa pun |
| `debugger` | Terindikasi di v1.0.0 (`*_cdp`, `debug_*`) | Wajib untuk aksi CDP (`isTrusted` events, upload file, network idle) |
| `downloads` | Terindikasi di Video #14 (`download_file`) | Wajib untuk unduhan dengan nama & subfolder custom |
| `webNavigation` | Rekomendasi kloning | Deteksi `waitForPageLoad` & enumerasi `frameId` iFrame secara akurat |
