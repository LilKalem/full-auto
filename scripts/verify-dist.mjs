import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const distDir = resolve(__dirname, '../dist');

const errors = [];
const checks = [];

function check(label, ok, detail = '') {
  if (ok) {
    checks.push(`✓ ${label}${detail ? ` (${detail})` : ''}`);
  } else {
    errors.push(`✗ ${label}${detail ? `: ${detail}` : ''}`);
  }
}

function assertFileExists(relPath) {
  const full = resolve(distDir, relPath);
  const ok = existsSync(full) && statSync(full).size > 0;
  check(`File ${relPath}`, ok, ok ? `${statSync(full).size} byte` : 'hilang atau kosong');
  return full;
}

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

// 1. Validate manifest.json
const manifestPath = assertFileExists('manifest.json');
let manifest = null;
if (existsSync(manifestPath)) {
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    check('manifest_version === 3', manifest.manifest_version === 3, String(manifest.manifest_version));
  } catch (err) {
    check('manifest.json valid JSON', false, err.message);
  }
}

if (manifest) {
  // 2. Check all manifest-referenced files
  if (manifest.background?.service_worker) {
    assertFileExists(manifest.background.service_worker);
  }
  if (manifest.side_panel?.default_path) {
    const htmlPath = assertFileExists(manifest.side_panel.default_path);
    if (existsSync(htmlPath)) {
      const html = readFileSync(htmlPath, 'utf8');
      const assetRefs = Array.from(html.matchAll(/(?:src|href)="([^"]+)"/g))
        .map((m) => m[1])
        .filter((ref) => !/^https?:|^data:|^#/.test(ref));
      for (const ref of assetRefs) {
        const clean = ref.replace(/^\.\//, '');
        assertFileExists(clean);
      }
    }
  }

  for (const cs of manifest.content_scripts ?? []) {
    for (const jsFile of cs.js ?? []) {
      const jsPath = assertFileExists(jsFile);
      if (existsSync(jsPath)) {
        const content = readFileSync(jsPath, 'utf8');
        const hasTopLevelImport = /^\s*import\s+/m.test(content);
        const hasTopLevelExport = /^\s*export\s+/m.test(content);
        check(
          `${jsFile} format IIFE murni (tanpa import/export top-level)`,
          !hasTopLevelImport && !hasTopLevelExport
        );
        const hasEval = /\beval\s*\(|\bnew\s+Function\s*\(/.test(content);
        check(`${jsFile} bebas eval/new Function (patuh CSP MV3)`, !hasEval);
      }
    }
  }

  const iconEntries = new Set([
    ...Object.values(manifest.icons ?? {}),
    ...Object.values(manifest.action?.default_icon ?? {}),
  ]);
  for (const iconPath of iconEntries) {
    const full = assertFileExists(iconPath);
    if (existsSync(full)) {
      const head = readFileSync(full).subarray(0, 8);
      check(`PNG magic bytes valid (${iconPath})`, head.equals(PNG_SIG));
    }
  }

  // 3. Check background & Side Panel JS assets CSP compliance
  if (manifest.background?.service_worker) {
    const bgPath = resolve(distDir, manifest.background.service_worker);
    if (existsSync(bgPath)) {
      const bgContent = readFileSync(bgPath, 'utf8');
      const hasEval = /\beval\s*\(|\bnew\s+Function\s*\(/.test(bgContent);
      check(
        `${manifest.background.service_worker} bebas eval/new Function (patuh CSP MV3)`,
        !hasEval
      );
    }
  }

  if (manifest.side_panel?.default_path) {
    const htmlPath = resolve(distDir, manifest.side_panel.default_path);
    if (existsSync(htmlPath)) {
      const html = readFileSync(htmlPath, 'utf8');
      const jsAssets = Array.from(html.matchAll(/src="([^"]+\.js)"/g))
        .map((m) => m[1].replace(/^\.\//, ''))
        .filter((ref) => !/^https?:/.test(ref));
      for (const jsRel of jsAssets) {
        const jsFull = resolve(distDir, jsRel);
        if (existsSync(jsFull)) {
          const code = readFileSync(jsFull, 'utf8');
          const hasEval = /\beval\s*\(|\bnew\s+Function\s*\(/.test(code);
          check(`${jsRel} bebas eval/new Function (patuh CSP MV3)`, !hasEval);
        }
      }
    }
  }
}

// 4. Audit src/ for zero blocking browser popups (window.prompt / window.confirm)
function collectSrcFiles(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      collectSrcFiles(full, out);
    } else if (full.endsWith('.ts') || full.endsWith('.tsx')) {
      out.push(full);
    }
  }
  return out;
}

const srcFiles = collectSrcFiles(resolve(__dirname, '../src'));
const popupOffenders = srcFiles.filter((file) =>
  /\bwindow\.prompt\s*\(|\bwindow\.confirm\s*\(/.test(readFileSync(file, 'utf8'))
);
check(
  'src/ bebas popup browser (window.prompt / window.confirm)',
  popupOffenders.length === 0,
  popupOffenders.length > 0 ? popupOffenders.join(', ') : `${srcFiles.length} file bersih`
);

console.log('=== Verifikasi Bundle MV3 (dist/) ===');
for (const line of checks) console.log(line);

if (errors.length > 0) {
  console.error('\n=== GAGAL ===');
  for (const line of errors) console.error(line);
  process.exit(1);
}

console.log(`\nSemua ${checks.length} pemeriksaan bundle MV3 LULUS.`);
