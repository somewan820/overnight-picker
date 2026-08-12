const fs = require("node:fs");
const path = require("node:path");
const { renderPng } = require("./icon-lib");

const OUT = path.join(__dirname, "..", "dist", "assets", "icon.png");
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, renderPng(256));
console.log("icon written:", OUT);
