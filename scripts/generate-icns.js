const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const ROOT = path.resolve(__dirname, "..");
const ICNS = path.join(ROOT, "build", "icon.icns");
const ICNS_TYPES = [
  ["ic11", 32],
  ["ic12", 64],
  ["ic07", 128],
  ["ic08", 256],
  ["ic13", 256],
  ["ic09", 512],
  ["ic14", 512],
  ["ic10", 1024],
];

function renderPng(size) {
  const px = Buffer.alloc(size * size * 3);
  const setPx = (x, y, r, g, b) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const i = (y * size + x) * 3;
    px[i] = r;
    px[i + 1] = g;
    px[i + 2] = b;
  };
  const rect = (x0, y0, x1, y1, color) => {
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) setPx(x, y, ...color);
    }
  };
  const line = (points, color, width) => {
    for (let i = 0; i < points.length - 1; i += 1) {
      const [x0, y0] = points[i];
      const [x1, y1] = points[i + 1];
      const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
      for (let s = 0; s <= steps; s += 1) {
        const x = Math.round(x0 + ((x1 - x0) * s) / steps);
        const y = Math.round(y0 + ((y1 - y0) * s) / steps);
        for (let dx = -width; dx <= width; dx += 1) {
          for (let dy = -width; dy <= width; dy += 1) setPx(x + dx, y + dy, ...color);
        }
      }
    }
  };
  const s = size;
  rect(0, 0, s - 1, s - 1, [15, 20, 28]);
  rect(Math.round(s * 0.32), Math.round(s * 0.22), Math.round(s * 0.36), Math.round(s * 0.78), [38, 166, 154]);
  rect(Math.round(s * 0.28), Math.round(s * 0.38), Math.round(s * 0.40), Math.round(s * 0.74), [38, 166, 154]);
  rect(Math.round(s * 0.63), Math.round(s * 0.25), Math.round(s * 0.67), Math.round(s * 0.81), [239, 83, 80]);
  rect(Math.round(s * 0.59), Math.round(s * 0.45), Math.round(s * 0.71), Math.round(s * 0.75), [239, 83, 80]);
  line(
    [
      [Math.round(s * 0.13), Math.round(s * 0.77)],
      [Math.round(s * 0.30), Math.round(s * 0.62)],
      [Math.round(s * 0.44), Math.round(s * 0.69)],
      [Math.round(s * 0.63), Math.round(s * 0.45)],
      [Math.round(s * 0.84), Math.round(s * 0.28)],
    ],
    [240, 179, 100],
    Math.max(1, Math.round(s * 0.012))
  );

  const crcTable = [];
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf) => {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i += 1) crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const t = Buffer.from(type, "ascii");
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
    return Buffer.concat([len, t, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.alloc(size * (size * 3 + 1));
  for (let y = 0; y < size; y += 1) {
    raw[y * (size * 3 + 1)] = 0;
    px.copy(raw, y * (size * 3 + 1) + 1, y * size * 3, (y + 1) * size * 3);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const chunks = [];
for (const [type, size] of ICNS_TYPES) {
  const png = renderPng(size);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(png.length + 8);
  chunks.push(Buffer.concat([Buffer.from(type, "ascii"), len, png]));
}
const total = Buffer.alloc(4);
total.writeUInt32BE(8 + chunks.reduce((s, c) => s + c.length, 0));
fs.mkdirSync(path.dirname(ICNS), { recursive: true });
fs.writeFileSync(ICNS, Buffer.concat([Buffer.from("icns", "ascii"), total, ...chunks]));
console.log("icns written:", ICNS);
