const { spawn, spawnSync } = require("node:child_process");
const { copyFileSync, mkdirSync, watch } = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const SRC = path.join(ROOT, "src");
const DIST = path.join(ROOT, "dist");
const TSC = path.join(ROOT, "node_modules", ".bin", "tsc");
const ELECTRON = require("electron");

let electron = null;
let stopping = false;
let restartTimer = null;
const watchers = [];

function run(command, args) {
  const result = spawnSync(command, args, { cwd: ROOT, stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status || 1);
}

function copyStatic() {
  mkdirSync(path.join(DIST, "assets"), { recursive: true });
  copyFileSync(path.join(SRC, "index.html"), path.join(DIST, "index.html"));
  copyFileSync(path.join(SRC, "styles.css"), path.join(DIST, "styles.css"));
}

function launchElectron() {
  electron = spawn(ELECTRON, ["."], {
    cwd: ROOT,
    stdio: "inherit",
    env: { ...process.env, PICKER_DEV: "1" },
  });
  electron.on("exit", () => {
    electron = null;
  });
}

function restartElectron() {
  if (stopping || restartTimer) return;
  restartTimer = setTimeout(() => {
    restartTimer = null;
    if (!electron) return launchElectron();
    electron.once("exit", launchElectron);
    electron.kill();
  }, 250);
}

function isMainOutput(filename) {
  if (!filename) return false;
  const file = filename.toString().replaceAll("\\", "/");
  return (
    file === "main.js" ||
    file.endsWith("/main.js") ||
    file === "preload.js" ||
    file.endsWith("/preload.js") ||
    file.startsWith("core/") ||
    file.includes("/core/")
  );
}

run("node", [path.join(ROOT, "scripts", "generate-icon.js")]);
run("node", [path.join(ROOT, "scripts", "generate-icns.js")]);
run(TSC, ["-p", "tsconfig.main.json"]);
run(TSC, ["-p", "tsconfig.renderer.json"]);
copyStatic();

const mainWatcher = spawn(TSC, ["-p", "tsconfig.main.json", "--watch", "--preserveWatchOutput"], {
  cwd: ROOT,
  stdio: "inherit",
});
const rendererWatcher = spawn(TSC, ["-p", "tsconfig.renderer.json", "--watch", "--preserveWatchOutput"], {
  cwd: ROOT,
  stdio: "inherit",
});

for (const file of ["index.html", "styles.css"]) {
  watchers.push(watch(path.join(SRC, file), copyStatic));
}
watchers.push(
  watch(DIST, { recursive: true }, (_event, filename) => {
    if (isMainOutput(filename)) restartElectron();
  })
);

launchElectron();

function shutdown() {
  if (stopping) return;
  stopping = true;
  mainWatcher.kill();
  rendererWatcher.kill();
  watchers.forEach((w) => w.close());
  if (electron) electron.kill();
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
