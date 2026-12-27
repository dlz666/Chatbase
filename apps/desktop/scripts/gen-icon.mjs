import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const __dir = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dir, '..', '..', '..');
const desktopAssetsDir = resolve(__dir, '..', 'assets');
const webPublicDir = resolve(rootDir, 'apps', 'web', 'public');
const extIconsDir = resolve(rootDir, 'apps', 'extension', 'public', 'icons');

for (const dir of [desktopAssetsDir, webPublicDir, extIconsDir]) {
  mkdirSync(dir, { recursive: true });
}

// Minimal pure-Node PNG encoder
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// Signed distance functions for pure-black squircle + clean tight sans-serif lowercase "cb"
function sdRoundedBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function sdBowl(px, py, cx, cy, rxOut, ryOut, crOut, swX, swY) {
  const dOut = sdRoundedBox(px - cx, py - cy, rxOut, ryOut, crOut);
  const rxIn = Math.max(0.01, rxOut - swX);
  const ryIn = Math.max(0.01, ryOut - swY);
  const crIn = Math.max(0.01, Math.min(rxIn, ryIn, crOut - Math.min(swX, swY) * 0.92));
  const dIn = sdRoundedBox(px - cx, py - cy, rxIn, ryIn, crIn);
  return Math.max(dOut, -dIn);
}

// Shared geometric parameters in normalized [-1, 1] space:
// Crisp neo-grotesk lowercase "cb" with symmetric twin bowls, flat horizontal terminals,
// and a normal full-baseline vertical stem on "b" with a compact ascender height.
const CB = (() => {
  const y0 = 0.13;
  const rx = 0.325;
  const ry = 0.365;
  const cr = 0.285;
  const swX = 0.140;
  const swY = 0.130;
  const gap = 0.048;
  const mouthHalfH = 0.118;
  const stemTop = -0.49;
  const stemCorner = 0.008;

  const span = 2 * rx + gap;
  const xc = -span / 2;
  const xb = span / 2;
  const stemLeft = xb - rx;
  const stemCX = stemLeft + swX / 2;
  const stemBot = y0 + ry;
  const stemCY = (stemTop + stemBot) / 2;
  const stemHalfH = (stemBot - stemTop) / 2;

  const rxIn = rx - swX;
  const ryIn = ry - swY;
  const crIn = Math.min(rxIn, ryIn, cr - Math.min(swX, swY) * 0.92);

  return {
    y0, rx, ry, cr, swX, swY, gap, mouthHalfH,
    stemTop, stemBot, stemLeft, stemCX, stemCY, stemHalfH, stemCorner,
    xc, xb, rxIn, ryIn, crIn,
  };
})();

function sdCB(nx, ny) {
  // Lowercase "c": sans-serif oval bowl with clean horizontal right opening
  const dCBowl = sdBowl(nx, ny, CB.xc, CB.y0, CB.rx, CB.ry, CB.cr, CB.swX, CB.swY);
  const dxC = nx - CB.xc;
  const dyC = ny - CB.y0;
  const dMouth = Math.max(-dxC + 0.01, Math.abs(dyC) - CB.mouthHalfH);
  const dC = Math.max(dCBowl, -dMouth);

  // Lowercase "b": matching bowl + normal vertical stem running down to baseline
  const dBBowl = sdBowl(nx, ny, CB.xb, CB.y0, CB.rx, CB.ry, CB.cr, CB.swX, CB.swY);
  const dStem = sdRoundedBox(nx - CB.stemCX, ny - CB.stemCY, CB.swX / 2, CB.stemHalfH, CB.stemCorner);
  return Math.min(dC, dBBowl, dStem);
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const samples = size <= 32 ? 6 : 3;
  const aa = 0.85 / size;
  const boxHalf = size <= 32 ? 0.95 : 0.92;
  const boxRad = size <= 32 ? 0.36 : 0.38;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let rAcc = 0, gAcc = 0, bAcc = 0, aAcc = 0;
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const nx = ((x + (sx + 0.5) / samples) / size) * 2 - 1;
          const ny = ((y + (sy + 0.5) / samples) / size) * 2 - 1;

          const dOuter = sdRoundedBox(nx, ny, boxHalf, boxHalf, boxRad);
          const outerA = Math.max(0, Math.min(1, 0.5 - dOuter / aa));
          if (outerA <= 0) continue;

          const dFg = sdCB(nx, ny);
          const fgA = Math.max(0, Math.min(1, 0.5 - dFg / aa));

          // Pure #000000 background, pure #ffffff lowercase "cb"
          const v = 255 * fgA;
          rAcc += v * outerA;
          gAcc += v * outerA;
          bAcc += v * outerA;
          aAcc += outerA;
        }
      }
      const inv = 1 / (samples * samples);
      const a = aAcc * inv;
      const idx = (y * size + x) * 4;
      if (a > 0) {
        rgba[idx] = Math.round((rAcc * inv) / a);
        rgba[idx + 1] = Math.round((gAcc * inv) / a);
        rgba[idx + 2] = Math.round((bAcc * inv) / a);
        rgba[idx + 3] = Math.round(a * 255);
      }
    }
  }
  return encodePng(size, size, rgba);
}

function roundedRectPath(x, y, w, h, r) {
  const f = (v) => Number(v.toFixed(2));
  const rr = Math.min(r, w / 2, h / 2);
  return [
    `M ${f(x + rr)} ${f(y)}`,
    `H ${f(x + w - rr)}`,
    `A ${f(rr)} ${f(rr)} 0 0 1 ${f(x + w)} ${f(y + rr)}`,
    `V ${f(y + h - rr)}`,
    `A ${f(rr)} ${f(rr)} 0 0 1 ${f(x + w - rr)} ${f(y + h)}`,
    `H ${f(x + rr)}`,
    `A ${f(rr)} ${f(rr)} 0 0 1 ${f(x)} ${f(y + h - rr)}`,
    `V ${f(y + rr)}`,
    `A ${f(rr)} ${f(rr)} 0 0 1 ${f(x + rr)} ${f(y)} Z`,
  ].join(' ');
}

function buildSvg() {
  const S = 128;
  const f = (v) => Number(v.toFixed(2));
  const toX = (nx) => (nx + 1) * S;
  const toY = (ny) => (ny + 1) * S;

  const boxHalf = 0.94;
  const boxRad = 0.38;
  const bx = f((1 - boxHalf) * S);
  const bw = f(boxHalf * 2 * S);
  const br = f(boxRad * S);

  const bowlPath = (cxNorm) => {
    const outPath = roundedRectPath(
      toX(cxNorm - CB.rx), toY(CB.y0 - CB.ry),
      CB.rx * 2 * S, CB.ry * 2 * S, CB.cr * S
    );
    const inPath = roundedRectPath(
      toX(cxNorm - CB.rxIn), toY(CB.y0 - CB.ryIn),
      CB.rxIn * 2 * S, CB.ryIn * 2 * S, CB.crIn * S
    );
    return `${outPath} ${inPath}`;
  };

  const mouthX = f(toX(CB.xc + 0.01));
  const mouthY = f(toY(CB.y0 - CB.mouthHalfH));
  const mouthW = f((CB.rx + 0.015) * S);
  const mouthH = f(CB.mouthHalfH * 2 * S);

  const stemX = f(toX(CB.stemLeft));
  const stemY = f(toY(CB.stemTop));
  const stemW = f(CB.swX * S);
  const stemH = f((CB.stemBot - CB.stemTop) * S);
  const stemR = f(CB.stemCorner * S);

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">`,
    `  <rect x="${bx}" y="${bx}" width="${bw}" height="${bw}" rx="${br}" fill="#000000"/>`,
    `  <path fill-rule="evenodd" fill="#ffffff" d="${bowlPath(CB.xc)}"/>`,
    `  <rect x="${mouthX}" y="${mouthY}" width="${mouthW}" height="${mouthH}" fill="#000000"/>`,
    `  <path fill-rule="evenodd" fill="#ffffff" d="${bowlPath(CB.xb)}"/>`,
    `  <rect x="${stemX}" y="${stemY}" width="${stemW}" height="${stemH}" rx="${stemR}" fill="#ffffff"/>`,
    `</svg>`,
    '',
  ].join('\n');
}

function encodeIco(pngEntries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngEntries.length, 4);

  let offset = 6 + pngEntries.length * 16;
  const entries = pngEntries.map(({ size, data }) => {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += data.length;
    return entry;
  });

  return Buffer.concat([header, ...entries, ...pngEntries.map((p) => p.data)]);
}

// Render all needed sizes once
const sizes = [256, 128, 64, 48, 32, 16];
const rendered = new Map(sizes.map((s) => [s, renderIcon(s)]));
const icoBuf = encodeIco(sizes.map((size) => ({ size, data: rendered.get(size) })));
const svgText = buildSvg();

// 1. Desktop app icons (PNG 256x256 + multi-res ICO)
writeFileSync(resolve(desktopAssetsDir, 'icon.png'), rendered.get(256));
writeFileSync(resolve(desktopAssetsDir, 'icon.ico'), icoBuf);

// 2. Web favicons (SVG + ICO)
writeFileSync(resolve(webPublicDir, 'favicon.svg'), svgText, 'utf8');
writeFileSync(resolve(webPublicDir, 'favicon.ico'), icoBuf);

// 3. Browser extension icons (16, 32, 48, 128)
for (const size of [16, 32, 48, 128]) {
  writeFileSync(resolve(extIconsDir, `icon-${size}.png`), rendered.get(size));
}

console.log('Generated icons:', {
  desktop: [resolve(desktopAssetsDir, 'icon.png'), resolve(desktopAssetsDir, 'icon.ico')],
  web: [resolve(webPublicDir, 'favicon.svg'), resolve(webPublicDir, 'favicon.ico')],
  extension: [16, 32, 48, 128].map((s) => resolve(extIconsDir, `icon-${s}.png`)),
});
