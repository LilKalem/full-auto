# 02. Arsitektur Teknis Chrome Extension (Manifest V3)

Dokumen ini merancang arsitektur *clean-room* untuk kloning GhostHands menggunakan **Chrome Extension Manifest V3** agar stabil saat navigasi lintas halaman, perpindahan tab, Shadow DOM, iFrame, dan eksekusi panjang.

## 1. Prinsip Desain Utama

1. **Orchestrator di Background Service Worker, bukan di Side Panel.**
   Side Panel bisa ditutup pengguna atau di-reload. Jika *execution loop* ditaruh di UI Side Panel, skenario akan mati saat panel ditutup. Service Worker bertindak sebagai pengendali tunggal (*source of truth* eksekusi) dan mengirim event progres ke UI secara real-time.
2. **Dual-Engine Execution (DOM + CDP On-Demand).**
   - Gunakan **Content Script (DOM)** sebagai default: cepat, ringan, tidak memunculkan banner *"Chrome is being controlled by automated test software / debugging this browser"*.
   - Gunakan **CDP (`chrome.debugger`)** hanya saat step meminta aksi `*_cdp`, `debug_*`, atau `waitForNetworkIdle`. Detach debugger secara bersih setelah skenario selesai/berhenti.
3. **Resilient terhadap MV3 Service Worker Sleep.**
   Service Worker MV3 dapat ditidurkan Chrome setelah ~30 detik *idle*. Gunakan koneksi `chrome.runtime.Port` dari Side Panel + *heartbeat* selama eksekusi aktif, dan simpan *checkpoint* state di `chrome.storage.session`.

## 2. Diagram Arsitektur Sistem

```mermaid
flowchart TB
    subgraph UI["UI Layer (Extension Pages)"]
        SP["Side Panel UI\n(Scenario, Dataset, Log, Overlay, Var, Tema)"]
        FW["Floating Window\n(Detached Popup - Opsional)"]
    end

    subgraph BG["Background Service Worker (Orchestrator)"]
        ENG["Workflow Runner Engine\n(AST / Step Pointer / Call Stack)"]
        TPL["Template & Variable Resolver\n({{A1}}, {{A1+}}, {{line}}, {{var}})"]
        CDP["CDP Controller\n(chrome.debugger wrapper)"]
        TAB["Tab & Download Manager\n(chrome.tabs / chrome.downloads)"]
        STORE["Storage Repository\n(chrome.storage.local + session)"]
    end

    subgraph PAGE["Target Web Page (Tab Aktif)"]
        CS["Content Script (MAIN/ISOLATED)\nDOM Actions, Shadow DOM, Text Match"]
        IFR["Content Script (all_frames)\niFrame Actions"]
        PICK["Element Picker & Recorder Overlay\n(Highlight + Suggest Selector)"]
        OVL["Full-Screen Execution Overlay\n(Opacity + Status Message)"]
    end

    SP <-->|"chrome.runtime.Port\n(commands + live log/state)"| ENG
    FW <-->|"chrome.runtime.Port"| ENG
    ENG --> TPL
    ENG --> STORE
    ENG --> TAB
    ENG -->|"DOM Actions"| CS
    ENG -->|"iFrame Actions (frameId)"| IFR
    ENG -->|"CDP Actions\n(Input, DOM, Runtime, Network)"| CDP
    CDP -->|"Chrome DevTools Protocol"| PAGE
    SP <-->|"Toggle Picker / Recorder / Overlay"| PICK
    ENG -->|"Update Status"| OVL
```

## 3. Alur Eksekusi Satu Step

```mermaid
sequenceDiagram
    participant UI as Side Panel
    participant SW as Service Worker (Runner)
    participant TPL as Template Resolver
    participant CS as Content Script (Tab)
    participant CDP as chrome.debugger (CDP)

    UI->>SW: RUN_SCENARIO (scenarioId, datasetId, targetTabId)
    SW->>SW: Compile steps + folders into ExecutionGraph
    loop Untuk setiap step aktif
        SW->>TPL: Resolve {{A1+}}, {{line}}, {{var}} pada param & extra
        TPL-->>SW: ResolvedStep
        SW->>SW: Evaluasi pre-condition & loop/logic control
        alt Aksi Browser (navigate, tab, download)
            SW->>SW: Eksekusi via chrome.tabs / chrome.downloads
        else Aksi DOM / iFrame (click, type, scroll, hover, click_by_text)
            SW->>CS: chrome.tabs.sendMessage (target frameId)
            CS-->>SW: ActionResult { ok, data, error }
        else Aksi CDP (click_cdp, type_cdp, debug_upload, waitForNetworkIdle)
            SW->>CDP: ensureAttached(tabId) + sendCommand(...)
            CDP-->>SW: CDPResult
        end
        alt Gagal & retry > 0
            SW->>SW: Tunggu retryDelayMs lalu ulangi step
        end
        SW->>UI: STEP_EVENT (status, log, updatedVars, progress)
    end
    SW->>CDP: detachIfAttached(tabId)
    SW->>UI: RUN_FINISHED (summary)
```

## 4. Konfigurasi `manifest.json` (Manifest V3)

```json
{
  "manifest_version": 3,
  "name": "Full Auto Studio",
  "version": "1.0.0",
  "description": "No-code browser automation extension with Side Panel, Excel-like Dataset, Foldering, DOM & CDP engine.",
  "permissions": [
    "activeTab",
    "scripting",
    "storage",
    "sidePanel",
    "tabs",
    "downloads",
    "webNavigation",
    "debugger"
  ],
  "host_permissions": [
    "<all_urls>"
  ],
  "background": {
    "service_worker": "src/background/index.ts",
    "type": "module"
  },
  "action": {
    "default_title": "Buka Full Auto Side Panel"
  },
  "side_panel": {
    "default_path": "src/sidepanel/index.html"
  },
  "content_scripts": [
    {
      "matches": ["<all_urls>"],
      "js": ["src/content/index.ts"],
      "all_frames": true,
      "run_at": "document_idle"
    }
  ]
}
```

> **Catatan `debugger` & `optional_permissions`:**
> Jika suatu saat ingin publikasi ke Chrome Web Store, pindahkan `"debugger"` ke `"optional_permissions"` dan minta izin lewat `chrome.permissions.request({ permissions: ['debugger'] })` hanya ketika pengguna menambahkan aksi CDP. Untuk distribusi lokal (`Load unpacked`), menaruhnya di `"permissions"` langsung jauh lebih praktis.

## 5. Detail Teknis Tiap Layer

### A. Background Service Worker (`src/background/`)
Bertanggung jawab atas:
- **Side Panel Trigger:** `chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })` saat `onInstalled` / startup.
- **Floating Window Mode:** `chrome.windows.create({ url: chrome.runtime.getURL('src/sidepanel/index.html?mode=window'), type: 'popup', width: 420, height: 760 })`.
- **Execution Engine (`runner.ts`):**
  - Menjaga status state machine: `IDLE` → `RUNNING` → `PAUSED` → `STOPPING` → `IDLE`.
  - Menggunakan `AbortController` per sesi eksekusi agar tombol **Stop** langsung membatalkan `delay`, `waitForElement`, `countdown`, dan request HTTP yang sedang menunggu.
  - Menangani navigasi: sebelum step `navigate` atau `click` yang memicu perpindahan halaman, simpan `activeTabId` dan tunggu `chrome.tabs.onUpdated` (`status === 'complete'`) bila diperlukan.
- **Injeksi Content Script Defensif:**
  Jika tab sudah terbuka *sebelum* ekstensi di-install/reload, `chrome.tabs.sendMessage` akan melempar `Receiving end does not exist`. Solusi: tangkap error tersebut lalu injeksi ulang dengan `chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['content.js'] })`, lalu kirim ulang pesan.
- **Custom Download Path (`downloads`):**
  Chrome mengizinkan subfolder relatif di dalam folder Downloads pengguna melalui `chrome.downloads.download({ url, filename: 'subfolder/nama.pdf', conflictAction: 'uniquify' })`. Untuk download yang dipicu klik halaman (bukan URL langsung), pasang listener sementara `chrome.downloads.onDeterminingFilename` untuk menimpa path/nama file sebelum dilepas kembali.

### B. Content Script (`src/content/`)
Berjalan di `ISOLATED` world di setiap frame (`all_frames: true`):
- **DOM Engine:** Resolusi selector (CSS, XPath, Shadow DOM piercing `>>>` atau rekursif otomatis, dan pencarian teks `click_by_text`).
- **Framework-Safe Typing (React / Vue / Angular):**
  Mengubah `el.value = text` saja **tidak** memicu state update di React/Vue. Wajib menggunakan native prototype setter:
  ```ts
  const proto = el instanceof HTMLTextAreaElement
    ? HTMLTextAreaElement.prototype
    : HTMLInputElement.prototype;
  const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  nativeSetter?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  ```
- **Element Picker & `Suggest`:**
  Merender *highlight box* di dalam **Shadow Root** terisolasi (`#full-auto-host` dengan `z-index: 2147483647`) agar CSS halaman target tidak merusak tampilan overlay, dan overlay ekstensi tidak merusak layout situs.
- **Activity Recorder:**
  Memasang event listener fase *capture* (`addEventListener('click', ..., true)`, `'change'`, `'keydown'`) untuk merekam interaksi manual pengguna menjadi daftar step secara otomatis (dengan debounce pada `input` agar tidak menghasilkan 1 step per huruf).

### C. CDP Controller (`src/background/cdp.ts`)
Menggunakan `chrome.debugger` versi protokol `"1.3"`:
- **Attach/Detach Terkontrol:** Simpan `Map<tabId, boolean>` status attach + listener `chrome.debugger.onDetach` (jika user menutup banner kuning debugger secara manual, runner langsung mencatat warning & melepas status attach).
- **Mapping Operasi CDP:**
  - `click_cdp`: Ambil koordinat tengah elemen via `DOM.getBoxModel` / `Runtime.evaluate(getBoundingClientRect)`, lalu kirim `Input.dispatchMouseEvent` (`mouseMoved` → `mousePressed` → `mouseReleased`).
  - `type_cdp`: Fokuskan elemen lalu `Input.insertText` (cepat untuk string panjang/Unicode) atau loop `Input.dispatchKeyEvent` (`keyDown` + `char` + `keyUp`) bila mode ketik per karakter aktif.
  - `keypress_cdp`: Mapping nama tombol (`Escape`, `Enter`, `Tab`, `Backspace`, `F1`–`F12`, modifier `Ctrl+Shift+...`) ke Windows virtual key codes + `Input.dispatchKeyEvent`.
  - `debug_upload`: `DOM.getDocument` → `DOM.querySelector` → `DOM.setFileInputFiles({ nodeId, files: [absolutePaths] })` — satu-satunya cara mengunggah file tanpa dialog OS di Chrome Extension.
  - `debug_evaluate`: `Runtime.evaluate({ expression, awaitPromise: true, returnByValue: true })` — berjalan di konteks halaman utama (bisa akses variabel global `window.*` milik situs).
  - `waitForNetworkIdle`: Aktifkan `Network.enable`, hitung `inFlightRequests` (`Network.requestWillBeSent` +1, `loadingFinished`/`loadingFailed` -1), resolve saat `inFlightRequests === 0` stabil selama `idleTimeMs` (misal 500ms).

## 6. Batasan Keamanan & Kepatuhan Chrome MV3

| Batasan Chrome | Dampak | Mitigasi di Arsitektur |
|---|---|---|
| Halaman internal (`chrome://`, `edge://`, Chrome Web Store) | Content script & `chrome.debugger` ditolak Chrome | Validasi URL sebelum eksekusi; tampilkan error jelas tanpa crash |
| CSP halaman ketat (`unsafe-eval` diblokir) | `eval()` / `new Function()` di content script gagal | Jangan pakai `eval()` di content script; gunakan `chrome.scripting.executeScript({ world: 'MAIN' })` atau `CDP Runtime.evaluate` untuk `execute_js` / `debug_evaluate` |
| Cross-Origin iFrame | Content script top-frame tidak bisa akses `iframe.contentDocument` | Karena manifest memakai `all_frames: true`, dapatkan daftar frame via `chrome.webNavigation.getAllFrames({ tabId })` lalu kirim pesan langsung ke `frameId` target |
| Service Worker idle timeout (30 detik) | Timer panjang (`countdown` 60s) bisa terhenti | Pertahankan koneksi `Port` terbuka dengan ping tiap 20 detik selama status `RUNNING` |
| Banner debugging Chrome saat CDP aktif | Muncul bar atas `"started debugging this browser"` | Hanya attach `chrome.debugger` ketika skenario benar-benar menyentuh step `*_cdp`/`debug_*`/`waitForNetworkIdle` |
