const fs = require("node:fs");
const path = require("node:path");
const { renderPng } = require("./icon-lib");

const ICNS = path.join(__dirname, "..", "build", "icon.icns");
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
