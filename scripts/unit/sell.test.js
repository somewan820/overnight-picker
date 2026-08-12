const { test } = require("node:test");
const assert = require("node:assert/strict");

const config = require("../../dist/core/config.js");
const sell = require("../../dist/core/sell.js");

const cfg = config.DEFAULT_CONFIG.sell;
const trade = { id: "T1", code: "000712", name: "锦龙股份", buyPrice: 10, buyDate: "2026-08-12" };

function advice(price, pct, aboveVwap, time, date) {
  return sell.evaluateSell(trade, { price, pct }, aboveVwap, time, cfg, date);
}

test("buildSellPlan 计算止盈止损价位", () => {
  const plan = sell.buildSellPlan(10, cfg);
  assert.equal(plan.takeProfit, 10.3);
  assert.equal(plan.stopLoss, 9.8);
  assert.equal(plan.gapUpSell, 10.2);
  assert.equal(plan.breakEven, 10);
  assert.equal(plan.mustExitBy, "10:00");
});

test("触达止盈价提示卖出", () => {
  assert.equal(advice(10.3, 4, true, "09:35").state, "take_profit");
});

test("跌破止损价立即止损", () => {
  assert.equal(advice(9.79, -2, true, "09:35").state, "stop_loss");
});

test("高开≥+2% 提示开盘即卖", () => {
  assert.equal(advice(10.25, 2.5, true, "09:26").state, "gap_up");
});

test("冲高回落跌破均价线提示卖出", () => {
  assert.equal(advice(10.05, 1, false, "09:40").state, "break_avg");
});

test("9:45 未冲高提示准备离场", () => {
  assert.equal(advice(10.1, 1, true, "09:45").state, "warn_exit");
});

test("10:00 强制离场", () => {
  assert.equal(advice(10.1, 1, true, "10:00").state, "must_exit");
});

test("正常持有状态", () => {
  assert.equal(advice(10.1, 1, true, "09:35").state, "hold");
});

test("买入当日晚上不触发强制离场", () => {
  assert.equal(advice(10.1, 1, true, "22:00", "2026-08-12").state, "hold");
  assert.equal(advice(10.1, 1, true, "22:00", "2026-08-12").action, "等待次日卖出窗口");
});

test("买入次日 10:00 才强制离场", () => {
  assert.equal(advice(10.1, 1, true, "10:00", "2026-08-13").state, "must_exit");
});
