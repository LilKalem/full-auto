# 04. Spesifikasi Katalog Aksi (10 Kategori)

Dokumen ini mendefinisikan spesifikasi lengkap seluruh aksi yang perlu dibangun di engine kloning.

**Legenda Status:**
- `[Observed]` — ID/perilaku aksi teramati langsung di UI video `Panduan GhostHands | NEW` atau situs `ghosthands-index`.
- `[Clone Addition]` — Aksi pelengkap yang direkomendasikan untuk melengkapi kategori (`Loop`, `Logic`, `Variable`, `Browser`) pada implementasi *clean-room*.

---

## 1. Kategori: Mouse (6 Aksi)

| Action ID | Label UI | Status | `param` | `extra` | Cara Kerja & Implementasi |
|---|---|---|---|---|---|
| `click` | Klik Element | `[Observed]` | Selector (CSS / XPath / `>>>` Shadow) | Index opsional atau offset | Cari elemen → `scrollIntoView({ block: 'center' })` → dispatch `pointerdown`, `mousedown`, `pointerup`, `mouseup`, `click` |
| `click_by_text` | Klik Teks | `[Observed]` | Pola teks (`"Simpan"`, `"*simpan*"`, `"Simpan*"`, `"*Simpan"`, `"Simpan \| 2"`, `"Simpan \| last"`) | Opsional: tag filter (`button,a`) | Cari semua elemen visible (`button`, `a`, `[role=button]`, atau leaf text node) yang cocok pola → pilih berdasarkan indeks → klik |
| `click_each` | Klik Semua | `[Observed]` | CSS/XPath selector (tanpa indeks), misal `.btn-delete` | Delay antar klik dalam ms (default `500`) | `querySelectorAll` (termasuk Shadow DOM) → loop setiap elemen visible, klik lalu `await sleep(delayMs)` |
| `hover` | Hover | `[Observed]` | Selector target (`.dropdown-menu`) | Durasi tahan opsional (ms) | Dispatch `pointerover`, `pointerenter`, `mouseover`, `mouseenter`, `mousemove` pada target |
| `scroll` | Scroll | `[Observed]` | `300` / `-200` (halaman), `#area\|down\|200` (elemen + arah `up/down/left/right`), atau `#target\|intoView` | Jumlah ulang / smooth opsional | `window.scrollBy`, `el.scrollBy`, atau `el.scrollIntoView({ behavior: 'smooth', block: 'center' })` |
| `click_open_new_tab` | Buka Tab | `[Observed]` | Selector link/elemen ber-URL | `active` (`true`/`false`) | Baca `el.href` (atau atribut URL terdekat), lalu buka via `chrome.tabs.create({ url, active })`; fallback Ctrl+Click jika link JS |

### Algoritma `click_by_text` (Exact, Wildcard, Indeks)
```ts
export function parseTextQuery(raw: string): { pattern: string; index: number | 'last' } {
  const parts = raw.split('|').map((s) => s.trim());
  const pattern = parts[0];
  let index: number | 'last' = 0; // 0-based internal, 1-based dari user
  if (parts[1]) {
    index = parts[1].toLowerCase() === 'last' ? 'last' : Math.max(0, Number(parts[1]) - 1);
  }
  return { pattern, index };
}

export function matchWildcardText(actual: string, pattern: string): boolean {
  const clean = actual.replace(/\s+/g, ' ').trim();
  const hasWildcard = pattern.includes('*');
  if (!hasWildcard) return clean === pattern; // exact (case-sensitive sesuai dokumentasi)
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`, 'i').test(clean); // wildcard case-insensitive
}
```
> **Anti-Duplikasi Elemen:** Saat mencari by text, pilih elemen **terdalam** (*most specific clickable ancestor/node*) yang cocok agar `<body>` atau `<div>` pembungkus tidak ikut terpilih sebagai indeks ke-1.

---

## 2. Kategori: Browser (7 Aksi)

| Action ID | Label UI | Status | `param` | `extra` | Cara Kerja & Implementasi |
|---|---|---|---|---|---|
| `navigate` | Navigasi | `[Observed]` | URL (mendukung `{{A1}}`, `{{A1+}}`) | `waitLoad` (`true`/`false`, default `true`) | `chrome.tabs.update(tabId, { url })` + tunggu `status === 'complete'` |
| `open_tab` | Buka Tab Baru | `[Observed]` | URL opsional (`about:blank` jika kosong) | `active` (`true`/`false`) | `chrome.tabs.create({ url, active })` dan perbarui `ctx.activeTabId` bila `active` |
| `reload_tab` | Reload Halaman | `[Observed]` | Kosong / `bypassCache` | `waitLoad` (`true`) | `chrome.tabs.reload(tabId, { bypassCache })` |
| `switch_tab` | Pindah Tab | `[Observed]` | Indeks tab (`1`, `2`, `last`, `next`, `prev`) atau pola URL/judul `*gmail*` | Kosong | `chrome.tabs.query({ currentWindow: true })` → `chrome.tabs.update(target.id, { active: true })` → update `ctx.activeTabId` |
| `close_tab` | Tutup Tab Aktif | `[Observed]` | Kosong | Kosong | `chrome.tabs.remove(ctx.activeTabId)` → fallback `activeTabId` ke tab aktif terbaru |
| `close_tab_by_index` | Tutup Tab (Indeks) | `[Observed]` | Indeks (`1`, `2`, `last`) atau `all_others` / `browser` | Kosong | Tutup tab spesifik; jika `browser`, tutup seluruh tab jendela target (`chrome.windows.remove`) untuk membersihkan RAM |
| `download_file` | Download File | `[Observed]` | URL file langsung **atau** CSS selector tombol/link download | `subfolder/namafile.ext` (contoh: `downloads/laporan.pdf`) | Jika URL → `chrome.downloads.download({ url, filename })`. Jika selector → pasang one-shot `chrome.downloads.onDeterminingFilename` untuk menimpa `filename`, lalu klik elemen |

---

## 3. Kategori: Keyboard (2 Aksi)

| Action ID | Label UI | Status | `param` | `extra` | Cara Kerja & Implementasi |
|---|---|---|---|---|---|
| `type` | Ketik Teks | `[Observed]` | Selector input/textarea/contenteditable | Teks yang diketik (mendukung `{{A1+}}`, `{{line}}`, `{{var}}`) + opsional mode `clear`/`append` | Fokus elemen → gunakan native `value` setter (React/Vue safe) atau `execCommand('insertText')` untuk `contenteditable` → dispatch `input` & `change` |
| `keypress` | Tekan Tombol | `[Observed]` | Nama tombol / kombinasi: `Enter`, `Escape`, `Tab`, `Backspace`, `Delete`, `ArrowDown`, `F1`–`F12`, `Control+A`, `Shift+Tab` | Selector fokus opsional | Fokus target (atau `document.activeElement`) → dispatch `keydown`, `keypress`, `keyup` dengan `key`, `code`, `keyCode`, `ctrlKey`, `shiftKey`, `altKey`, `metaKey` |

---

## 4. Kategori: Form (2 Aksi)

| Action ID | Label UI | Status | `param` | `extra` | Cara Kerja & Implementasi |
|---|---|---|---|---|---|
| `selectDropdown` | Pilih Dropdown | `[Observed]` | Selector `<select>` (atau `#selectId\|Pilihan 2` / `#selectId\|value:opt2`) | Teks opsi atau `value:<val>` (bisa di `extra` atau dipisah `\|` di `param`) | Cocokkan `option.value` (jika prefix `value:`) atau `option.textContent.trim()` → set `select.value` → dispatch `input` & `change` |
| `uploadFile` | Upload File | `[Observed]` | Selector `<input type="file">` | Kosong (buka dialog) | Memicu klik pada `<input type="file">` untuk membuka dialog file browser (untuk unggah **tanpa dialog**, gunakan `debug_upload` di kategori `Advanced`) |

---

## 5. Kategori: Tunggu / Wait (6 Aksi)

| Action ID | Label UI | Status | `param` | `extra` | Cara Kerja & Implementasi |
|---|---|---|---|---|---|
| `waitForElement` | Tunggu Elemen | `[Observed]` | Selector target (`.modal-content`, `#hiddenElement`) | Timeout ms (default `30000`) | Gunakan `MutationObserver` + polling fallback 200ms di content script hingga elemen ada & visible (`offsetParent !== null`) |
| `waitForPageLoad` | Tunggu Load | `[Observed]` | Kosong | Timeout ms (default `30000`) | Cek `document.readyState === 'complete'` + listener `chrome.tabs.onUpdated` |
| `waitForNetworkIdle` | Network Idle | `[Observed]` | Durasi tenang ms (default `500`) | Timeout ms (default `30000`) | Attach `chrome.debugger` (`Network.enable`), pantau counter request aktif hingga `0` stabil selama durasi tenang |
| `wait_until` | Wait Until | `[Observed]` | Ekspresi kondisi (`exists #el`, `not_exists .spinner`, `text #status == Selesai`, `url *dashboard*`) | Timeout ms (default `30000`) | Poll evaluasi kondisi tiap 250ms hingga bernilai `true` atau timeout |
| `wait_for_value_change` | Tunggu Perubahan | `[Observed]` | Selector elemen yang dipantau | Timeout ms (default `30000`) | Ambil snapshot nilai awal (`value` atau `textContent`), lalu pantau hingga berbeda dari snapshot awal |
| `countdown` | Countdown / Delay | `[Observed]` | Durasi ms (contoh: `1000`, `5000`) atau rentang acak `1000-3000` | Pesan opsional di log/overlay | Tidur asinkron yang dapat dibatalkan oleh `AbortController` sambil memperbarui sisa detik di UI/Overlay |

---

## 6. Kategori: Loop (9 Aksi)

| Action ID | Label UI | Status | `param` | `extra` | Cara Kerja |
|---|---|---|---|---|---|
| `loop_start` | Mulai Loop | `[Observed]` | Angka tetap (`5`) atau `auto` (otomatis sejumlah baris dataset) | Opsional: `startRow` | Push `LoopFrame` ke `ctx.loopStack` |
| `loop_end` | Akhir Loop | `[Observed]` | Kosong | Kosong | Increment `iteration`; jika masih `< maxIterations`, lompat pointer ke `startStepIndex + 1`; jika selesai, pop `LoopFrame` |
| `loop_while_start` | Loop While | `[Observed]` | Kondisi (`text #whileCounter < 5`, `exists .next-btn`) | Max safety iterations (default `1000`) | Evaluasi kondisi; jika `false`, lompat ke step setelah `loop_end` pasangannya |
| `break` | Break | `[Observed]` | Kondisi opsional | Kosong | Keluar segera dari loop terdalam ke step setelah `loop_end` |
| `continue` | Continue | `[Clone Addition]` | Kondisi opsional | Kosong | Lompat langsung ke iterasi berikutnya pada loop terdalam |
| `loop_dataset_col` | Loop Kolom Dataset | `[Clone Addition]` | Nomor baris atau `auto` | Kosong | Iterasi menyamping per kolom (cocok dengan `{{A+1}}`) |
| `loop_elements` | Loop Elemen | `[Clone Addition]` | Selector banyak elemen (`.card-item`) | Nama variabel indeks opsional | Iterasi seluruh elemen yang cocok; menyuntikkan `{{loopElementIndex}}` |
| `call_folder` | Panggil Folder (Fungsi) | `[Observed]` | Nama/ID folder subroutine | Jumlah pengulangan opsional (default `1`) | Push return pointer ke `ctx.callStack`, jalankan semua step aktif di folder target, lalu kembali |
| `retry_block` | Retry Step | `[Observed]` | Jumlah retry (`3`) | Delay antar retry ms (`1000`) | Mengulangi step sebelumnya atau blok hingga sukses atau kuota retry habis |

---

## 7. Kategori: Logic (5 Aksi)

| Action ID | Label UI | Status | `param` | `extra` | Cara Kerja |
|---|---|---|---|---|---|
| `if_start` | Jika (If) | `[Observed]` | Kondisi (lihat sintaks kondisi di bawah) | Kosong | Evaluasi kondisi; jika `false`, lompat ke `else` atau `if_end` pada kedalaman nesting yang sama |
| `else` | Selain Itu (Else) | `[Observed]` | Kosong | Kosong | Jika cabang `if` sebelumnya dieksekusi, lompat ke `if_end` |
| `if_end` | Akhir Jika (End If) | `[Observed]` | Kosong | Kosong | Penutup blok percabangan |
| `stop_scenario` | Hentikan Skenario | `[Clone Addition]` | Pesan opsional | Status (`success` / `error`) | Mengakhiri eksekusi secara terkontrol |
| `goto_step` | Lompat ke Step/Folder | `[Clone Addition]` | `#nomorStep` atau nama label | Kosong | Memindahkan instruction pointer (dengan batas guard anti-infinite-loop) |

### Sintaks Kondisi Terpadu (untuk `if_start`, `loop_while_start`, `wait_until`, dan `options.condition`)
- `exists <selector>` — elemen ditemukan di DOM
- `not_exists <selector>` — elemen tidak ditemukan
- `visible <selector>` — elemen ditemukan dan terlihat
- `text <selector> == <nilai>` / `!=` / `contains` / `>` / `<` / `>=` / `<=`
- `value <selector> == <nilai>`
- `var <namaVar> == <nilai>` (dan operator perbandingan angka/teks)
- `url contains <potonganUrl>`

---

## 8. Kategori: Variable (5 Aksi)

| Action ID | Label UI | Status | `param` | `extra` | Cara Kerja |
|---|---|---|---|---|---|
| `getVariable` | Ambil dari Elemen | `[Observed]` | `#el\|text`, `#el\|value`, `#el\|html`, `#el\|href`, atau `#el\|attr:data-custom` | Nama variabel tujuan (case-sensitive) | Baca nilai dari elemen DOM lalu simpan ke `ctx.variables.set(name, val)` |
| `setVariable` | Set Variabel | `[Clone Addition]` | Nama variabel | Nilai statis atau template `{{A1}}-ok` | Menyimpan nilai langsung ke `ctx.variables` |
| `mathVariable` | Operasi Angka | `[Clone Addition]` | Nama variabel | Ekspresi sederhana (`+1`, `-1`, `*100`, `{{harga}} * {{qty}}`) | Kalkulasi aritmetika aman tanpa `eval()` |
| `regexExtract` | Ekstrak Regex / Split | `[Clone Addition]` | `{{sumber}}` | Pola regex atau delimiter + nama variabel output | Membersihkan angka/teks hasil scraping (misal ambil digit dari `"Rp 50.000"`) |
| `writeDataset` | Tulis ke Dataset | `[Clone Addition]` | Koordinat sel (`C1+` atau `B2`) | Nilai (`{{hasilScrape}}`) | Menulis hasil ekstraksi kembali ke grid Dataset agar bisa diekspor ke CSV/Excel |

---

## 9. Kategori: Advanced (14 Aksi — Seluruhnya `[Observed]`)

| Action ID | Label UI | Engine | `param` | `extra` | Implementasi Teknis |
|---|---|---|---|---|---|
| `collectData` | Collect Data | DOM | Selector baris/elemen atau aturan kolom JSON | Target kolom Dataset (`C1+`) atau nama variabel | Scrape banyak elemen sekaligus dan masukkan ke Dataset Grid |
| `show_alert` | Alert | DOM/UI | Pesan alert | Judul opsional | Menampilkan notifikasi toast / dialog non-blocking (atau `window.alert` jika diminta) |
| `show_fullscreen_overlay` | Overlay | DOM | `show` / `hide` / teks pesan | Opacity (`0.1`–`0.95`) | Render/update overlay penuh layar di Shadow Root halaman target |
| `click_cdp` | CDP Click | **CDP** | Selector target | Opsional: `double` / `right` | Ambil bounding box tengah elemen → `Input.dispatchMouseEvent` (`isTrusted: true`) |
| `type_cdp` | CDP Type | **CDP** | Selector target | Teks + delay per huruf opsional | Fokus via CDP → `Input.insertText` atau loop `Input.dispatchKeyEvent` |
| `keypress_cdp` | CDP Keypress | **CDP** | Kombinasi tombol (`Control+V`, `Enter`, `Escape`, `F5`) | Kosong | `Input.dispatchKeyEvent` dengan modifier bitmask CDP (`Alt=1, Ctrl=2, Meta=4, Shift=8`) |
| `debug_evaluate` | Debug Evaluate | **CDP** | Kode JavaScript (menggantikan `execute_js` yang kebal CSP) | Nama variabel penyimpan return value (opsional) | `Runtime.evaluate({ expression, awaitPromise: true, returnByValue: true })` |
| `debug_upload` | Debug Upload | **CDP** | Selector `<input type="file">` | Path file lokal absolut (pisahkan `;` untuk multi-file) | `DOM.getDocument` → `DOM.querySelector` → `DOM.setFileInputFiles` (tanpa dialog OS) |
| `debug_event` | Debug Event | **CDP** | Nama event CDP / DOM custom event | Payload JSON opsional | Kirim event tingkat protokol atau `dispatchEvent` dari konteks MAIN world |
| `debug_wait_for` | Debug Wait For | **CDP** | Ekspresi JS / selector yang dievaluasi via CDP | Timeout ms (default `30000`) | Poll via `Runtime.evaluate` hingga truthy (bekerja meski CSP memblokir eval content script) |
| `http_request` | HTTP Request | **SW** | `METHOD URL` (misal `POST https://api.example.com/hook`) | JSON body / headers | `fetch()` langsung dari Service Worker (bebas CORS situs berkat `host_permissions: <all_urls>`) |
| `click_iframe` | Klik di iFrame | **DOM (Frame)** | `iframeSelector >> targetSelector` (atau selector langsung scan semua frame) | Index opsional | Enumerasi frame lewat `chrome.webNavigation.getAllFrames`, kirim pesan `click` ke `frameId` yang cocok |
| `type_iframe` | Ketik di iFrame | **DOM (Frame)** | `iframeSelector >> targetSelector` | Teks yang diketik | Sama seperti `click_iframe`, menjalankan `type` (framework-safe) di dalam `frameId` target |
| `waitForElement_iframe` | Tunggu Elemen iFrame | **DOM (Frame)** | `iframeSelector >> targetSelector` | Timeout ms (default `30000`) | Polling di seluruh frame cocok hingga elemen muncul & visible |

---

## 10. Kategori: Favorit (Dinamis)

- Menyimpan daftar hingga 10 `ActionType` yang di-pin oleh pengguna di `chrome.storage.local` (`ui_prefs.favoriteActions`).
- Default awal (10 aksi paling sering dipakai): `click`, `click_by_text`, `type`, `navigate`, `waitForElement`, `countdown`, `scroll`, `selectDropdown`, `loop_start`, `getVariable`.

---

## 11. Utilitas Resolver Selector (CSS + XPath + Shadow DOM)

Semua aksi DOM memakai satu fungsi resolver tunggal agar konsisten:

```ts
export function queryElementsDeep(selector: string, root: Document | ShadowRoot = document): Element[] {
  const trimmed = selector.trim();

  // 1. XPath (dimulai dengan '/' atau '(/' atau 'xpath:')
  if (trimmed.startsWith('/') || trimmed.startsWith('(/') || trimmed.startsWith('xpath:')) {
    const xpath = trimmed.replace(/^xpath:/i, '');
    const snap = document.evaluate(xpath, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
    const out: Element[] = [];
    for (let i = 0; i < snap.snapshotLength; i++) {
      const node = snap.snapshotItem(i);
      if (node instanceof Element) out.push(node);
    }
    return out;
  }

  // 2. Explicit Shadow Piercing (contoh: "my-app >>> button.save")
  if (trimmed.includes('>>>')) {
    const segments = trimmed.split('>>>').map((s) => s.trim());
    let currentRoots: (Document | ShadowRoot | Element)[] = [root];
    for (let i = 0; i < segments.length; i++) {
      const next: Element[] = [];
      for (const r of currentRoots) {
        const scope = r instanceof Element ? r.shadowRoot : r;
        if (!scope) continue;
        next.push(...Array.from(scope.querySelectorAll(segments[i])));
      }
      currentRoots = next;
    }
    return currentRoots as Element[];
  }

  // 3. CSS standar + auto-rekursif ke open Shadow Roots jika tidak ditemukan di light DOM
  const direct = Array.from(root.querySelectorAll(trimmed));
  if (direct.length > 0) return direct;

  const found: Element[] = [];
  const walk = (node: Document | ShadowRoot) => {
    for (const el of Array.from(node.querySelectorAll('*'))) {
      if (el.shadowRoot) {
        found.push(...Array.from(el.shadowRoot.querySelectorAll(trimmed)));
        walk(el.shadowRoot);
      }
    }
  };
  walk(root);
  return found;
}
```
