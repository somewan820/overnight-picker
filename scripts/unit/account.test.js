const { test } = require("node:test");
const assert = require("node:assert/strict");

const config = require("../../dist/core/config.js");
const account = require("../../dist/core/account.js");

function buySell(fees) {
  const acc = account.createAccount(200000);
  const buy = account.recordBuy(
    acc,
    { code: "000712", name: "锦龙股份", shares: 1000, buyPrice: 10, buyDate: "2026-08-12", buyTime: "14:52" },
    fees
  );
  assert.ok(!buy.error);
  const sell = account.recordSell(
    acc,
    buy.trade.id,
    { sellPrice: 10.3, sellDate: "2026-08-13", sellTime: "09:35" },
    fees
  );
  assert.ok(!sell.error);
  return acc;
}

test("买入卖出闭环（无费率）", () => {
  const acc = buySell(config.DEFAULT_CONFIG.fees);
  assert.equal(acc.cash, 200300);
  const t = acc.closedTrades[0];
  assert.equal(t.pnl, 300);
  assert.equal(t.pnlPct, 3);
  assert.equal(acc.openTrades.length, 0);
});

test("买入扣除现金", () => {
  const acc = account.createAccount(200000);
  const r = account.recordBuy(
    acc,
    { code: "000712", name: "x", shares: 1100, buyPrice: 9.67, buyDate: "2026-08-12", buyTime: "14:52" },
    config.DEFAULT_CONFIG.fees
  );
  assert.ok(!r.error);
  assert.equal(acc.cash, 200000 - 1100 * 9.67);
});

test("初始资金为 0 时允许负现金买入", () => {
  const acc = account.createAccount(0);
  const r = account.recordBuy(
    acc,
    { code: "000712", name: "x", shares: 1000, buyPrice: 10, buyDate: "2026-08-12", buyTime: "14:52" },
    config.DEFAULT_CONFIG.fees
  );
  assert.ok(!r.error);
  assert.equal(acc.cash, -10000);
  assert.equal(acc.openTrades.length, 1);
});

test("suggestShares 按 5% 仓位建议股数", () => {
  // 20 万 × 5% = 1 万；价格 10 元 → 1000 股
  assert.equal(account.suggestShares(10, 200000, 200000), 1000);
  // 价格 33 元 → 10000/33 = 303 → 300 股
  assert.equal(account.suggestShares(33, 200000, 200000), 300);
  // 现金只有 5000 → 500 股
  assert.equal(account.suggestShares(10, 200000, 5000), 500);
  // 现金买不起 100 股 → 0
  assert.equal(account.suggestShares(60, 200000, 5000), 0);
  // 非法价格 → 0
  assert.equal(account.suggestShares(0, 200000, 200000), 0);
  // 初始资金 0 → 无建议
  assert.equal(account.suggestShares(10, 0, 0), 0);
});

test("初始资金 0 时统计不出现除零", () => {
  const acc = account.createAccount(0);
  const fees = config.DEFAULT_CONFIG.fees;
  const b = account.recordBuy(acc, { code: "000712", name: "x", shares: 1000, buyPrice: 10, buyDate: "2026-08-12", buyTime: "14:52" }, fees);
  account.recordSell(acc, b.trade.id, { sellPrice: 10.3, sellDate: "2026-08-13", sellTime: "09:40" }, fees);
  const stats = account.computeStats(acc);
  assert.equal(stats.totalPnlPct, 0);
  assert.equal(stats.maxDrawdown, 0);
  assert.equal(stats.totalPnl, 300);
});

test("费率开启后计算佣金与印花税", () => {
  const fees = {
    enabled: true,
    commissionPct: 0.025,
    minCommission: 5,
    stampTaxPct: 0.05,
  };
  const acc = buySell(fees);
  const t = acc.closedTrades[0];
  assert.equal(t.buyFee, 5);
  assert.equal(t.sellFee, 10.15);
  assert.equal(t.pnl, 284.85);
  assert.equal(t.pnlPct, 2.85);
});

test("统计：胜率、累计盈亏、回撤", () => {
  const acc = account.createAccount(100000);
  const fees = config.DEFAULT_CONFIG.fees;
  const b1 = account.recordBuy(acc, { code: "000001", name: "a", shares: 100, buyPrice: 10, buyDate: "2026-08-01", buyTime: "10:00" }, fees);
  account.recordSell(acc, b1.trade.id, { sellPrice: 11, sellDate: "2026-08-02", sellTime: "09:40" }, fees);
  const b2 = account.recordBuy(acc, { code: "000002", name: "b", shares: 100, buyPrice: 10, buyDate: "2026-08-03", buyTime: "10:00" }, fees);
  account.recordSell(acc, b2.trade.id, { sellPrice: 9, sellDate: "2026-08-04", sellTime: "09:40" }, fees);
  const stats = account.computeStats(acc);
  assert.equal(stats.closedCount, 2);
  assert.equal(stats.totalPnl, 0);
  assert.equal(stats.winRate, 50);
  assert.equal(stats.avgPnlPct, 0);
  assert.ok(stats.maxDrawdown >= 0);
  assert.equal(stats.currentEquity, 100000);
});
