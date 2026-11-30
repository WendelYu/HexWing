import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT_DIR = process.cwd();
const BUILD_DIR = path.join(ROOT_DIR, 'build');
const WEB_PUBLIC_DIR = path.join(ROOT_DIR, 'web', 'public');
const LOGO_SOURCE = path.join(BUILD_DIR, 'logo.jpg');

if (!existsSync(LOGO_SOURCE)) {
  console.error(`Missing source logo at ${LOGO_SOURCE}`);
  process.exit(1);
}

mkdirSync(BUILD_DIR, { recursive: true });
mkdirSync(WEB_PUBLIC_DIR, { recursive: true });

const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'hexwing-icons-'));

function resizeToPng(size, outPath) {
  execFileSync('sips', ['-s', 'format', 'png', '-z', String(size), String(size), LOGO_SOURCE, '--out', outPath], {
    stdio: 'pipe',
  });
}

function buildMultiSizeIco(entries) {
  // ICONDIR (6 bytes) + N * ICONDIRENTRY (16 bytes) + PNG payloads
  const headerSize = 6 + entries.length * 16;
  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = 1 (icon)
  header.writeUInt16LE(entries.length, 4);

  let offset = headerSize;
  const buffers = [header];

  entries.forEach((entry, idx) => {
    const entryOffset = 6 + idx * 16;
    header[entryOffset] = entry.size >= 256 ? 0 : entry.size;
    header[entryOffset + 1] = entry.size >= 256 ? 0 : entry.size;
    header[entryOffset + 2] = 0; // palette colors
    header[entryOffset + 3] = 0; // reserved
    header.writeUInt16LE(1, entryOffset + 4); // color planes
    header.writeUInt16LE(32, entryOffset + 6); // bits per pixel
    header.writeUInt32LE(entry.buffer.length, entryOffset + 8);
    header.writeUInt32LE(offset, entryOffset + 12);
    offset += entry.buffer.length;
    buffers.push(entry.buffer);
  });

  return Buffer.concat(buffers);
}

try {
  const icon512Path = path.join(BUILD_DIR, 'icon.png');
  const tray32Path = path.join(BUILD_DIR, 'tray.png');
  const webLogo192Path = path.join(WEB_PUBLIC_DIR, 'logo.png');

  resizeToPng(512, icon512Path);
  resizeToPng(32, tray32Path);
  resizeToPng(192, webLogo192Path);

  const icoSizes = [16, 32, 48, 256];
  const icoEntries = icoSizes.map((size) => {
    const out = path.join(tmpDir, `icon-${size}.png`);
    resizeToPng(size, out);
    return { size, buffer: readFileSync(out) };
  });

  const icoBuffer = buildMultiSizeIco(icoEntries);
  writeFileSync(path.join(BUILD_DIR, 'icon.ico'), icoBuffer);

  console.log('Generated build/icon.png (512x512), build/tray.png (32x32), build/icon.ico (16/32/48/256), web/public/logo.png (192x192)');
} finally {
  rmSync(tmpDir, { recursive: true, force: true });
}
