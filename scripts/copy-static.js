const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const SRC = path.join(ROOT, "src");
const DIST = path.join(ROOT, "dist");

fs.mkdirSync(path.join(DIST, "assets"), { recursive: true });
fs.copyFileSync(path.join(SRC, "index.html"), path.join(DIST, "index.html"));
fs.copyFileSync(path.join(SRC, "styles.css"), path.join(DIST, "styles.css"));
if (fs.existsSync(path.join(SRC, "assets"))) {
  fs.cpSync(path.join(SRC, "assets"), path.join(DIST, "assets"), { recursive: true, force: true });
}
console.log("static files copied to dist");
