# Full Auto MCP Bridge (`mcp-bridge/`)

Jembatan lokal **opsional** untuk menghubungkan AI Agent (Antigravity, Claude Code / Claude Desktop, Cursor, Codex CLI) langsung ke ekstensi Chrome **Full Auto** agar agent bisa mereview halaman, mengecek header dataset, memvalidasi selector live DOM, dan mengirim draft skenario + template dataset secara akurat.

> **Ekstensi tetap 100% normal tanpa folder ini.** Anda hanya perlu mengaktifkan MCP Bridge jika ingin AI agent terhubung langsung ke Chrome.

## Prasyarat
- **Node.js >= 18.18** (tidak perlu `npm install` — **0 dependensi eksternal!**)
- Ekstensi **Full Auto** sudah terpasang di Chrome (`chrome://extensions` → Load unpacked `dist/`).

## Desain Keamanan
- **Bind lokal ketat:** WebSocket server hanya mendengarkan di `127.0.0.1` (tidak dapat diakses dari jaringan luar).
- **Origin check:** Hanya menerima koneksi WebSocket dari origin `chrome-extension://`, `edge-extension://`, atau `moz-extension://`.
- **Pairing Token:** Handshake `HELLO` wajib mencocokkan `FULL_AUTO_MCP_TOKEN` menggunakan SHA-256 + `crypto.timingSafeEqual`.
- **Authoring & Verifikasi saja:** AI via MCP **tidak memiliki tool eksekusi** (`run_scenario`, `click`, `type`, dsb.). Tombol **Jalankan** tetap sepenuhnya di tangan Anda di Side Panel.
- **Mode Privasi Terpaksa:** Opsi *Paksa Mode Privasi untuk permintaan MCP* aktif secara default di tab **Pengaturan**.
- **Token terpisah dari Backup:** Konfigurasi `mcp_bridge_config` tidak ikut diekspor saat Anda menekan *Backup Semua (.json)*.

## Cara Aktivasi (3 Langkah)
1. Buka ekstensi **Full Auto** → tab **Pengaturan** → kartu **MCP Bridge Lokal (Opsional)**.
2. Centang **Aktifkan MCP Bridge lokal (127.0.0.1)**, klik **Buat Token**, lalu klik **Simpan & Terapkan**.
3. Klik **Salin Config MCP**, lalu tempel ke konfigurasi MCP client Anda dan ganti `<PATH_KE_REPO>` dengan path absolut folder repo ini di komputer Anda.

## Contoh Konfigurasi MCP Client

### Antigravity / Claude Desktop / Cursor (`mcp.json` / `claude_desktop_config.json`)
```json
{
  "mcpServers": {
    "full-auto": {
      "command": "node",
      "args": ["D:/path/ke/Full Auto/mcp-bridge/src/index.mjs"],
      "env": {
        "FULL_AUTO_MCP_PORT": "39393",
        "FULL_AUTO_MCP_TOKEN": "TEMPEL_TOKEN_DARI_EKSTENSI"
      }
    }
  }
}
```

### Claude Code CLI
```bash
claude mcp add full-auto -e FULL_AUTO_MCP_PORT=39393 -e FULL_AUTO_MCP_TOKEN=TEMPEL_TOKEN_DARI_EKSTENSI -- node "/path/ke/Full Auto/mcp-bridge/src/index.mjs"
```

## Daftar Tool MCP (7 Tool)
| Tool | Fungsi |
|---|---|
| `get_spec` | Mengambil spesifikasi 48 aksi, aturan kondisi, placeholder, dan kontrak JSON `full-auto-ai-bundle` (bekerja offline juga). |
| `list_tabs` | Melihat daftar tab browser normal (URL otomatis di-mask jika Mode Privasi aktif). |
| `inspect_page` | Memotret DOM ringkas (top frame + child iFrame `frame:N >> sel` + open Shadow DOM + `<select>` options + tabel + status notice). |
| `get_dataset_schema` | Membaca huruf kolom, header dataset aktif, jumlah baris, dan 1 baris contoh ter-mask. |
| `validate_scenario` | Menjalankan validasi 3 lapis (auto-repair, Hard Block, placeholder, kredensial, aksi sensitif) + Live DOM Preflight selector. |
| `push_scenario_draft` | Memvalidasi lalu menyimpan draft skenario (+ opsional membuat & menautkan Dataset dari `datasetTemplate`). **Diblokir bila ada Hard Block error.** |
| `get_last_run_report` | Membaca laporan gagal terakhir (step gagal, 15 log terakhir, variabel ter-mask, dan opsional snapshot halaman live). |

## Menjalankan Tes Bridge
```bash
node --test mcp-bridge/test/bridge.test.mjs
```

## Troubleshooting
- **Status "Menunggu Server":** Pastikan MCP client Anda sudah memuat server `full-auto` dan port (`39393` default) sama.
- **Status "Token Ditolak":** Pastikan `FULL_AUTO_MCP_TOKEN` di config MCP client sama persis dengan token di tab **Pengaturan** ekstensi, lalu klik **Sambung Ulang**.
- **Error halaman internal browser:** Ekstensi tidak dapat memotret/memvalidasi halaman `chrome://`, `edge://`, atau Chrome Web Store. Pindah ke tab situs target terlebih dahulu.
