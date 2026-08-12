const { test } = require("node:test");
const assert = require("node:assert/strict");

const market = require("../../dist/core/market.js");

test("marketPrefix 识别沪深市场", () => {
  assert.equal(market.marketPrefix("600519"), "sh");
  assert.equal(market.marketPrefix("688073"), "sh");
  assert.equal(market.marketPrefix("000712"), "sz");
  assert.equal(market.marketPrefix("300692"), "sz");
});

test("secidOf 生成东方财富 secid", () => {
  assert.equal(market.secidOf("600519"), "1.600519");
  assert.equal(market.secidOf("000712"), "0.000712");
});

test("limitUpThreshold 区分主板与双创", () => {
  assert.equal(market.limitUpThreshold("000712"), 9.7);
  assert.equal(market.limitUpThreshold("600519"), 9.7);
  assert.equal(market.limitUpThreshold("300692"), 19.5);
  assert.equal(market.limitUpThreshold("301051"), 19.5);
  assert.equal(market.limitUpThreshold("688073"), 19.5);
});

test("isTradingDay 排除周末与节假日", () => {
  const holidays = ["2026-10-01"];
  assert.equal(market.isTradingDay("2026-08-12", holidays), true);
  assert.equal(market.isTradingDay("2026-08-15", holidays), false);
  assert.equal(market.isTradingDay("2026-10-01", holidays), false);
});

test("cnNow 返回北京时间格式", () => {
  const now = market.cnNow();
  assert.match(now.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(now.time, /^\d{2}:\d{2}$/);
  assert.ok(now.minutes >= 0 && now.minutes < 1440);
});
