import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(__dirname, '../public/icons');
const masterLogo = resolve(outDir, 'logo.png');

if (!existsSync(masterLogo)) {
  console.error(`Master logo tidak ditemukan: ${masterLogo}`);
  process.exit(1);
}

if (process.platform === 'win32') {
  const esc = (p) => p.replace(/'/g, "''");
  const ps = `
Add-Type -AssemblyName System.Drawing
$src = [System.Drawing.Image]::FromFile('${esc(masterLogo)}')
foreach ($size in @(128, 48, 16)) {
  $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  $g.Clear([System.Drawing.Color]::Transparent)
  $g.DrawImage($src, 0, 0, $size, $size)
  $dest = Join-Path '${esc(outDir)}' ("icon" + $size + ".png")
  $bmp.Save($dest, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose()
  $bmp.Dispose()
  Write-Host "Generated $dest"
}
$src.Dispose()
`;
  execFileSync('powershell', ['-NoProfile', '-Command', ps], { stdio: 'inherit' });
} else {
  const missing = [16, 48, 128].filter((s) => !existsSync(resolve(outDir, `icon${s}.png`)));
  if (missing.length > 0) {
    console.error(`Icon belum lengkap (${missing.join(', ')}). Resize public/icons/logo.png ke 16/48/128px.`);
    process.exit(1);
  }
  console.log('Semua icon PNG (16/48/128) sudah tersedia dari public/icons/logo.png.');
}
