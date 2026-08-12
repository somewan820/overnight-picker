const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert");

const ROOT = path.resolve(__dirname, "..");
const DIST = path.join(ROOT, "dist");

for (const file of ["main.js", "preload.js", "renderer.js", "index.html", "styles.css", "assets/icon.png"]) {
  assert.ok(fs.existsSync(path.join(DIST, file)), `missing dist/${file}`);
}

const market = require(path.join(DIST, "core", "market.js"));
const screener = require(path.join(DIST, "core", "screener.js"));
const sell = require(path.join(DIST, "core", "sell.js"));
const account = require(path.join(DIST, "core", "account.js"));
const config = require(path.join(DIST, "core", "config.js"));

assert.strictEqual(market.marketPrefix("600519"), "sh");
assert.strictEqual(market.marketPrefix("000712"), "sz");
assert.strictEqual(market.limitUpThreshold("300692"), 19.5);
assert.strictEqual(market.limitUpThreshold("000712"), 9.7);
assert.strictEqual(screener.environmentOk({ price: 10, avg: 9.9, pct: 0.3 }), true);

const cfg = config.DEFAULT_CONFIG;
const plan = sell.buildSellPlan(10, cfg.sell);
assert.strictEqual(plan.takeProfit, 10.3);
assert.strictEqual(plan.stopLoss, 9.8);

const acc = account.createAccount(200000);
const buy = account.recordBuy(
  acc,
  { code: "000712", name: "锦龙股份", shares: 1100, buyPrice: 9.67, buyDate: "2026-08-12", buyTime: "14:52" },
  cfg.fees
);
assert.ok(!buy.error);
assert.strictEqual(acc.cash, 200000 - 1100 * 9.67);

console.log("OK: dist artifacts and core modules are working");

(async () => {
  try {
    const idx = await market.fetchIndex();
    console.log("LIVE: 指数", idx.map((i) => `${i.name} ${i.price} ${i.pct}%`).join(" | "));
  } catch (err) {
    console.log("LIVE: 指数接口不可用（跳过，不影响离线检查）:", err.message);
  }
})();
