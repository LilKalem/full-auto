import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const distDir = resolve(rootDir, 'dist');
const releaseDir = resolve(rootDir, 'release');

const pkg = JSON.parse(readFileSync(resolve(rootDir, 'package.json'), 'utf8'));
const version = pkg.version || '1.0.0';

if (!existsSync(resolve(distDir, 'manifest.json'))) {
  console.error('Folder dist/ belum siap (manifest.json tidak ditemukan). Jalankan npm run build dahulu.');
  process.exit(1);
}

mkdirSync(releaseDir, { recursive: true });
const zipName = `full-auto-v${version}.zip`;
const zipPath = resolve(releaseDir, zipName);

if (process.platform === 'win32') {
  const esc = (p) => p.replace(/'/g, "''");
  const psScript = `Compress-Archive -Path '${esc(distDir)}\\*' -DestinationPath '${esc(zipPath)}' -Force`;
  execFileSync('powershell', ['-NoProfile', '-Command', psScript], { stdio: 'inherit' });
} else {
  execFileSync('zip', ['-r', '-q', zipPath, '.'], { cwd: distDir, stdio: 'inherit' });
}

if (!existsSync(zipPath)) {
  console.error(`Gagal membuat arsip: ${zipPath}`);
  process.exit(1);
}

const head = readFileSync(zipPath).subarray(0, 4);
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
if (!head.equals(ZIP_MAGIC)) {
  console.error(`Arsip tidak valid (bukan magic bytes ZIP): ${zipPath}`);
  process.exit(1);
}

const sizeKb = (statSync(zipPath).size / 1024).toFixed(1);
console.log(`Paket rilis siap: release/${zipName} (${sizeKb} KB)`);
