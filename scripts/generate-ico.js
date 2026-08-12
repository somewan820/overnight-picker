const fs = require("node:fs");
const path = require("node:path");
const { renderPng } = require("./icon-lib");

const ICO = path.join(__dirname, "..", "build", "icon.ico");
const SIZES = [16, 32, 48, 256];

const images = SIZES.map((size) => ({ size, data: renderPng(size) }));
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(images.length, 4);

let offset = 6 + images.length * 16;
const entries = [];
for (const img of images) {
  const entry = Buffer.alloc(16);
  entry.writeUInt8(img.size === 256 ? 0 : img.size, 0);
  entry.writeUInt8(img.size === 256 ? 0 : img.size, 1);
  entry.writeUInt8(0, 2);
  entry.writeUInt8(0, 3);
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(img.data.length, 8);
  entry.writeUInt32LE(offset, 12);
  offset += img.data.length;
  entries.push(entry);
}

fs.mkdirSync(path.dirname(ICO), { recursive: true });
fs.writeFileSync(ICO, Buffer.concat([header, ...entries, ...images.map((i) => i.data)]));
console.log("ico written:", ICO);
