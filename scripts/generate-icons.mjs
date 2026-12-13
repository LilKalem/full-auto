import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(__dirname, '../public/icons');
mkdirSync(outDir, { recursive: true });

// Precompute CRC32 lookup table
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createIconPng(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const radius = size * 0.22;
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter type: None

    for (let x = 0; x < size; x++) {
      const idx = rowStart + 1 + x * 4;

      // Rounded square mask
      const dx = Math.max(Math.abs(x - cx) - (size / 2 - radius), 0);
      const dy = Math.max(Math.abs(y - cy) - (size / 2 - radius), 0);
      const insideRounded = dx * dx + dy * dy <= radius * radius;

      if (!insideRounded) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }

      // Background: Dark Slate (#0f172a) with subtle top-left highlight
      let r = 15;
      let g = 23;
      let b = 42;

      // Border glow (#334155)
      const edgeDist = Math.min(x, y, size - 1 - x, size - 1 - y);
      if (edgeDist < Math.max(1, size * 0.06)) {
        r = 51;
        g = 65;
        b = 85;
      }

      // Centered play/lightning triangle (accent emerald #10b981 -> teal #22d3ee)
      const nx = x / size;
      const ny = y / size;
      const inPlayTriangle =
        nx >= 0.34 &&
        nx <= 0.72 &&
        Math.abs(ny - 0.5) <= (0.72 - nx) * 0.68;

      if (inPlayTriangle) {
        const t = Math.min(1, Math.max(0, (nx - 0.34) / 0.38));
        r = Math.round(16 + t * (34 - 16));
        g = Math.round(185 + t * (211 - 185));
        b = Math.round(129 + t * (238 - 129));
      }

      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const compressed = deflateSync(raw, { level: 9 });

  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const size of [16, 48, 128]) {
  const filePath = resolve(outDir, `icon${size}.png`);
  writeFileSync(filePath, createIconPng(size));
  console.log(`Generated ${filePath}`);
}
