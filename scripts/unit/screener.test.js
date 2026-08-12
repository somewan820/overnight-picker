const { test } = require("node:test");
const assert = require("node:assert/strict");

const config = require("../../dist/core/config.js");
const screener = require("../../dist/core/screener.js");

const cfg = config.DEFAULT_CONFIG.screen;

function quote(partial) {
  return {
    code: "000712",
    name: "测试股",
    price: 10,
    pct: 4,
    amountYi: 5,
    turnover: 7,
    lb: 1.5,
    floatCapYi: 80,
    ...partial,
  };
}

function makeRows(closes, volumes) {
  return closes.map((close, i) => ({
    date: `2026-08-${String(i + 1).padStart(2, "0")}`,
    open: close * 0.99,
    close,
    high: close * 1.01,
    low: close * 0.98,
    volume: volumes ? volumes[i] : 100,
  }));
}

test("environmentOk 大盘环境闸门", () => {
  assert.equal(screener.environmentOk({ price: 3948, avg: 3940, pct: 0.3 }), true);
  assert.equal(screener.environmentOk({ price: 3900, avg: 3940, pct: 0.3 }), false);
  assert.equal(screener.environmentOk({ price: 3948, avg: 3940, pct: -1.2 }), false);
  assert.equal(screener.environmentOk(null), false);
});

test("applyBaseFilters 八步硬性条件", () => {
  const ok = quote({});
  const pool = [
    ok,
    quote({ pct: 2.9 }),
    quote({ pct: 5.1 }),
    quote({ lb: 0.9 }),
    quote({ turnover: 4.9 }),
    quote({ turnover: 10.1 }),
    quote({ floatCapYi: 49 }),
    quote({ floatCapYi: 201 }),
  ];
  const out = screener.applyBaseFilters(pool, cfg);
  assert.deepEqual(out.map((q) => q.code), [ok.code]);
});

test("analyzeKline 涨停基因、均线、量能", () => {
  const closes = Array.from({ length: 24 }, (_, i) => 10 + i * 0.2);
  closes[18] = closes[17] * 1.1; // 一次涨停
  const volumes = Array.from({ length: 24 }, (_, i) => (i < 18 ? 100 : 200));
  const rows = makeRows(closes, volumes);
  const a = screener.analyzeKline(rows, "000712", cfg);
  assert.ok(a.limitUpCount20 >= 1);
  assert.equal(a.maOk, true);
  assert.ok(a.volRatio >= 1.9 && a.volRatio <= 2.1);
});

test("analyzeKline 均线非多头与无量能时失败", () => {
  const flat = makeRows(Array.from({ length: 24 }, () => 10));
  const a = screener.analyzeKline(flat, "000712", cfg);
  assert.equal(a.maOk, false);
  assert.equal(a.volRatio, 1);
});

test("analyzeMinute 分时站上均价线", () => {
  assert.deepEqual(screener.analyzeMinute({ vwap: 10, tailMin: 10.05, aboveVwap: true }), {
    aboveVwap: true,
    tailOk: true,
  });
  assert.deepEqual(screener.analyzeMinute({ vwap: 10, tailMin: 9.9, aboveVwap: false }), {
    aboveVwap: false,
    tailOk: false,
  });
});

test("scoreCandidate 强候选得分更高", () => {
  const base = {
    code: "000712",
    name: "x",
    price: 10,
    pct: 4,
    turnover: 7,
    lb: 1.5,
    floatCapYi: 80,
    limitUpCount20: 1,
    maOk: true,
    volRatio: 1.2,
    aboveVwap: true,
    dayHigh: 10.1,
    gapToHighPct: 1,
    last15TrendPct: 0.2,
    vwap: 9.9,
    triggerPrice: 9.9,
  };
  const weak = screener.scoreCandidate({ ...base, limitUpCount20: 0, lb: 1.1, aboveVwap: false, last15TrendPct: -0.5 }, false, cfg);
  const strong = screener.scoreCandidate({ ...base, limitUpCount20: 3, lb: 2.5, volRatio: 2.0, hotSector: true }, true, cfg);
  assert.ok(strong > weak);
});
