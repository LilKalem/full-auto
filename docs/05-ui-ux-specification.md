# 05. Spesifikasi UI/UX (Side Panel, Dataset, Picker & Recorder)

Dokumen ini memetakan antarmuka pengguna berdasarkan pola desain GhostHands v1.0.0 agar mudah dipakai oleh pengguna non-teknis sekalipun, sambil tetap cepat untuk power user.

> **Penyesuaian Ruang Lingkup (Pribadi & Kantor):** Layar login OTP dan tab `Lisensi` dari versi asli **dihilangkan**. Ekstensi langsung terbuka ke tab `⚡ Skenario`, dan tab ke-3 diganti menjadi `⚙ Pengaturan` (tanpa pembayaran, kuota, atau fitur terkunci).

## 1. Layout Utama Chrome Side Panel (Lebar 360px – 460px)

```text
+----------------------------------------------------+
| [Full Auto]               [Pop-out ↗] [Tema] [X]  |
+----------------------------------------------------+
|  [⚡ Skenario]   [📊 Dataset]   [⚙ Pengaturan]     |
+----------------------------------------------------+
| Skenario: [ Microsite Kemenkes ▾ ] [✏]             |
| [+ Step] [📁 Folder] [⏺ Rekam] [💾] [📂] [📋] [🗑] |
| [🔍 Cari step: aksi, parameter, folder, #nomor... ]|
+----------------------------------------------------+
| ▾ 📁 Login_Portal                 [3]  [● Aktif]   |
|   [✓] 1 | Navigasi  | https://...      | [✏][🗑]   |
|   [✓] 2 | Ketik     | #user | {{A1}}   | [✏][🗑]   |
|   [✓] 3 | Klik      | #btnLogin        | [✏][🗑]   |
| ▸ 📁 Input_Data (Subroutine)      [5]  [● Aktif]   |
|   [✓] 9 | Loop      | auto             | [✏][🗑]   |
|   [✓]10 | Call      | Input_Data       | [✏][🗑]   |
|   [✓]11 | End Loop  |                  | [✏][🗑]   |
+----------------------------------------------------+
| [             ▶ Jalankan Semua Step              ] |
|   (saat berjalan: [ ⏸ Jeda ]   [ ■ Hentikan ])     |
+----------------------------------------------------+
| [Log]  [Overlay]  [Var]  [Tema]  [Info]            |
+----------------------------------------------------+
| [01:12:04] Step 2 selesai: Ketik #user             |
| [01:12:05] Menunggu elemen #dashboard...           |
+----------------------------------------------------+
```

## 2. Spesifikasi Komponen Utama

### A. Tab 1 — Editor Skenario (Setara `Dirty Hands`)
- **Dropdown Skenario:** Ganti skenario aktif, buat baru, duplikasi, atau rename inline.
- **Toolbar Ikon Cepat:**
  1. `+ Tambah Step` — membuka drawer/modal form step.
  2. `📁 Tambah Folder` — membuat folder baru (juga tersedia via **klik kanan** pada area daftar step).
  3. `⏺ Rekam Aktivitas` — toggle Activity Recorder di tab aktif (ikon berkedip merah saat aktif).
  4. `💾 Export JSON` & `📂 Import JSON` — unduh/muat `ScenarioFile` lokal.
  5. `📋 Duplikasi` & `🗑 Hapus` — operasi cepat pada step/folder terpilih.
- **Pencarian Step Real-Time:** Filter instan berdasarkan nomor (`#5`), nama aksi, parameter, extra, atau nama folder.
- **Daftar Step & Folder:**
  - Drag-and-drop untuk mengurutkan ulang step dan memindahkan step ke dalam/luar folder.
  - Checkbox per step untuk nonaktifkan sementara saat debugging.
  - Kartu folder: tombol collapse (`▾/▸`), nama folder, badge jumlah step, toggle aktif/nonaktif (dot hijau), dan badge `fn` jika `isSubroutine = true`.
  - Highlight baris step yang sedang berjalan (biru/kuning) + ikon centang hijau / silang merah pasca eksekusi.

### B. Form `+ Tambah Step Baru` (Unified Action Form)
1. **Tab / Pill Kategori (10):** `Favorit`, `Mouse`, `Browser`, `Keyboard`, `Form`, `Tunggu`, `Loop`, `Logic`, `Variable`, `Advanced`.
2. **Grid Pilihan Aksi:** Menampilkan nama ramah + ID teknis kecil, dengan tombol bintang `★` untuk pin ke `Favorit`.
3. **Input Utama:**
   - `Parameter` (placeholder dinamis mengikuti aksi yang dipilih).
   - `Nilai tambahan` (otomatis disembunyikan bila aksi tidak membutuhkannya, misal `close_tab`).
   - **Baris Tombol Bantu:**
     - `🎯 Pick Element` (aktivasi Element Picker / `Suggest` di tab aktif)
     - `{ } Sisipkan Placeholder` (dropdown cepat: `{{A1}}`, `{{A1+}}`, `{{A+1}}`, `{{line}}`, dan daftar variabel yang terdeteksi di skenario)
     - `? Bantuan Inline` (menampilkan contoh format parameter & nilai tambahan tepat di bawah form)
4. **Accordion `▸ ⚙ Opsi Lanjutan`:**
   - Kondisi eksekusi (`condition`)
   - Retry count & retry delay
   - Custom timeout & delay sesudah step
   - Checkbox `Lanjutkan jika error`

### C. Tab 2 — Dataset Grid Excel-like (Setara `Death Notes`)
- **Header & Status:** Menampilkan `N baris x M kolom` + toggle `Header: ON / OFF`.
- **Baris Kontrol:**
  - Struktur: `+ Baris`, `+ Kolom`, `Hapus Baris Terakhir`, `Hapus Kolom Terakhir`, `Clear`.
  - I/O: `Import` (`.xlsx`, `.csv`, `.txt` — gunakan `xlsx` / SheetJS atau parser CSV ringan) dan `Export` (`.csv` / `.xlsx`).
  - Asisten Data:
    - **`Pick Data`:** Aktifkan mode pilih elemen di tab aktif; setiap elemen yang diklik pengguna langsung mengambil teksnya dan menambah baris/kolom ke grid.
    - **`Auto Map`:** Jika pengguna mengklik 2 item serupa dalam daftar/tabel web, otomatis deteksi pola selector berulang dan isi seluruh kolom sekaligus!
    - **`Data Dummy`:** Mengisi contoh data (nama, email, angka 1..5) untuk uji cepat tanpa perlu menyiapkan file Excel.
- **Hint Sintaks Selalu Terlihat:**
  `Gunakan {{A1}} (tetap), {{A1+}} (baris otomatis per loop), {{A+1}} (kolom otomatis per loop), atau {{line}}.`

### D. Tab Utilitas Bawah (5 Tab)
1. **`Log`:** Stream pesan bertanda waktu `[HH:mm:ss]`, filter level (`Info`, `Success`, `Warn`, `Error`), tombol `Copy Log` & `Clear`.
2. **`Overlay`:**
   - Slider `Opacity` (`10%` – `95%`, default `75%`).
   - Input `Pesan overlay` (misal `"Otomasi sedang berjalan — jangan klik halaman"`).
   - Tombol `Terapkan` dan `Sembunyi`.
   - Saat aktif, content script memasang layer penuh di Shadow Root tab aktif dengan `pointer-events: all` (mencegah klik tak sengaja user) + badge progres `Step 4/12` + tombol darurat `■ Stop`.
3. **`Var`:** Tabel live key-value dari `ctx.variables` plus posisi `loopIndex` & `callStack` saat ini — sangat membantu debugging.
4. **`Tema`:** Minimal 3 preset via CSS Custom Properties (`--bg`, `--surface`, `--accent`, `--text`): Dark Slate, Dark Emerald, Midnight Blue.
5. **`Info`:** Versi ekstensi, statistik skenario/step tersimpan, status izin (`debugger`, `downloads`), dan link cepat ke halaman sandbox uji.

## 3. Spesifikasi Element Picker (`Suggest`) & Activity Recorder

### Element Picker & `Suggest` Overlay (di Content Script)
1. Saat aktif, cursor berubah menjadi `crosshair` dan mousemove menggambar kotak highlight + tooltip tag/selector pada elemen di bawah kursor (menembus Shadow DOM via `document.elementsFromPoint` rekursif).
2. Saat elemen diklik (`preventDefault` + `stopPropagation`), generator selector menyusun kandidat berdasarkan urutan stabilitas:
   1. `#id` unik (hindari ID acak seperti `#react-select-34821` jika terdeteksi pola angka acak panjang).
   2. Atribut stabil: `[data-testid="..."]`, `[name="..."]`, `[aria-label="..."]`.
   3. Kombinasi `tag.class` unik.
   4. `click_by_text` jika elemen adalah tombol/link dengan teks pendek unik.
   5. Fallback CSS path singkat (`parent > child:nth-of-type(n)`) atau XPath.
3. **Tombol `Suggest`:** Memindai seluruh elemen interaktif visible di halaman (`button, a, input, select, textarea, [role="button"]`, termasuk Shadow DOM), lalu mengirim daftar terurut (label + selector) ke Side Panel agar pengguna awam bisa memilih dari daftar tanpa paham CSS!

### Activity Recorder (`⏺ Rekam`)
- Menangkap event fase *capture* pada halaman aktif:
  - `click` → menghasilkan step `click` (atau `click_by_text` jika tombol teks unik)
  - `change` / `blur` pada `<input>` / `<textarea>` → menghasilkan step `type` (gabungkan input berurutan pada elemen sama agar tidak duplikat)
  - `change` pada `<select>` → menghasilkan step `selectDropdown`
  - Navigasi URL baru (dideteksi di Service Worker via `chrome.webNavigation.onCommitted`) → menghasilkan step `navigate` jika dipicu oleh user di address bar.
- Menambahkan tombol melayang kecil `⏺ Merekam (N step) — Selesai` di sudut halaman target.
