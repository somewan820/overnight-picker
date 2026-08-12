import * as market from "./market";
import type { IndexQuote, KlineRow, MinuteStats, StockQuote } from "./market";
import type { ScreenConfig } from "./config";

export interface Candidate {
  code: string;
  name: string;
  price: number;
  pct: number;
  turnover: number;
  lb: number;
  floatCapYi: number;
  limitUpCount20: number;
  maOk: boolean;
  volRatio: number;
  aboveVwap: boolean;
  dayHigh: number;
  gapToHighPct: number;
  last15TrendPct: number;
  vwap: number;
  triggerPrice: number;
  sector: string;
  hotSector: boolean;
  score: number;
  reasons: string[];
}

export interface IndexState {
  sh: IndexQuote | null;
  sz: IndexQuote | null;
  cyb: IndexQuote | null;
}

export interface ScreenResult {
  date: string;
  runAt: string;
  index: IndexState;
  environmentOk: boolean;
  reason: string;
  rawPoolCount: number;
  candidates: Candidate[];
  finalCandidates: Candidate[];
  error?: string;
}

export type ScreenPhase = "index" | "market" | "analyze" | "recheck" | "done";

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function environmentOk(sh: Pick<IndexQuote, "price" | "avg" | "pct"> | null): boolean {
  if (!sh) return false;
  if (sh.pct <= -1) return false;
  return sh.avg > 0 && sh.price >= sh.avg;
}

export function applyBaseFilters(
  quotes: StockQuote[],
  cfg: ScreenConfig
): StockQuote[] {
  return quotes.filter(
    (q) =>
      q.pct >= cfg.pctMin &&
      q.pct <= cfg.pctMax &&
      q.lb > cfg.lbMin &&
      q.turnover >= cfg.hsMin &&
      q.turnover <= cfg.hsMax &&
      q.floatCapYi >= cfg.floatMinYi &&
      q.floatCapYi <= cfg.floatMaxYi
  );
}

export interface KlineAnalysis {
  limitUpCount20: number;
  maOk: boolean;
  volRatio: number;
}

export function analyzeKline(rows: KlineRow[], code: string, cfg: ScreenConfig): KlineAnalysis {
  if (rows.length < 21) return { limitUpCount20: 0, maOk: false, volRatio: 0 };
  const closes = rows.map((r) => r.close);
  const vols = rows.map((r) => r.volume);
  const threshold = market.limitUpThreshold(code);

  let limitUpCount20 = 0;
  const start = Math.max(1, rows.length - 20);
  for (let i = start; i < rows.length; i += 1) {
    const prev = rows[i - 1].close;
    const pct = prev > 0 ? ((rows[i].close - prev) / prev) * 100 : 0;
    if (pct >= threshold) limitUpCount20 += 1;
  }

  const avg = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;
  const ma5 = avg(closes.slice(-5));
  const ma10 = avg(closes.slice(-10));
  const ma20 = avg(closes.slice(-20));
  const close = closes[closes.length - 1];
  const maOk = close > ma5 && ma5 > ma10 && ma10 > ma20;

  let volRatio = 0;
  if (rows.length >= 12) {
    const v5 = avg(vols.slice(-6, -1));
    const vPrev5 = avg(vols.slice(-11, -6));
    if (vPrev5 > 0) volRatio = v5 / vPrev5;
  }
  return { limitUpCount20, maOk, volRatio };
}

export function analyzeMinute(stats: MinuteStats): { aboveVwap: boolean; tailOk: boolean } {
  const aboveVwap = stats.aboveVwap;
  const tailOk = stats.vwap > 0 && stats.tailMin >= stats.vwap * 0.995;
  return { aboveVwap, tailOk };
}

export function scoreCandidate(
  c: Omit<Candidate, "score" | "reasons" | "sector" | "hotSector">,
  hotSector: boolean,
  cfg: ScreenConfig
): number {
  let score = 0;
  score += Math.min(c.limitUpCount20, 5) * 2;
  score += Math.min(c.lb, 3) * 1.5;
  score += Math.min(Math.max(c.volRatio, 0), 3) * 1;
  score += c.aboveVwap ? 2 : 0;
  score += c.last15TrendPct >= 0 ? 1 : 0;
  score += hotSector ? 2 : 0;
  score += c.gapToHighPct <= 2 ? 1 : 0;
  void cfg;
  return round1(score);
}

export function buildReasons(c: Candidate): string[] {
  const r: string[] = [];
  r.push(`涨幅 ${c.pct.toFixed(2)}% 在 3%-5% 区间`);
  r.push(`量比 ${c.lb.toFixed(2)} > 1`);
  r.push(`换手 ${c.turnover.toFixed(2)}% 在 5%-10% 区间`);
  r.push(`流通市值 ${c.floatCapYi.toFixed(0)} 亿`);
  r.push(`近 20 日 ${c.limitUpCount20} 次涨停`);
  r.push(c.maOk ? "均线多头排列" : "均线未多头（评分参考）");
  r.push(`量能放大 ${c.volRatio.toFixed(2)} 倍`);
  r.push(c.aboveVwap ? `站上均价线 ${c.vwap.toFixed(2)}` : "未站上均价线");
  if (c.hotSector) r.push(`属于热点板块：${c.sector}`);
  else if (c.sector) r.push(`所属板块：${c.sector}`);
  return r;
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      out[idx] = await fn(items[idx]);
    }
  });
  await Promise.all(workers);
  return out;
}

export async function runScreen(
  cfg: ScreenConfig,
  onPhase?: (phase: ScreenPhase) => void
): Promise<ScreenResult> {
  const now = market.cnNow();
  const result: ScreenResult = {
    date: now.date,
    runAt: now.time,
    index: { sh: null, sz: null, cyb: null },
    environmentOk: false,
    reason: "",
    rawPoolCount: 0,
    candidates: [],
    finalCandidates: [],
  };

  try {
    onPhase?.("index");
    const indexes = await market.fetchIndex();
    const sh = indexes.find((i) => i.code === "000001") || null;
    const sz = indexes.find((i) => i.code === "399001") || null;
    const cyb = indexes.find((i) => i.code === "399006") || null;
    result.index = { sh, sz, cyb };

    if (!environmentOk(sh)) {
      const parts: string[] = [];
      if (sh) {
        if (sh.pct <= -1) parts.push(`上证跌幅 ${sh.pct.toFixed(2)}% 超过 1%`);
        if (sh.avg > 0 && sh.price < sh.avg) parts.push("上证现价低于当日均价（尾盘趋势不向上）");
      } else {
        parts.push("无法获取上证指数");
      }
      result.reason = parts.join("；") || "大盘环境不满足开仓条件";
      return result;
    }
    result.environmentOk = true;

    onPhase?.("market");
    const quotes = await market.fetchFullMarket();
    result.rawPoolCount = quotes.length;
    const base = applyBaseFilters(quotes, cfg);

    onPhase?.("analyze");
    const analyzed = await mapLimit(base, 6, async (q) => {
      try {
        const [krows, minute] = await Promise.all([
          market.fetchKline(q.code),
          market.fetchMinute(q.code),
        ]);
        const k = analyzeKline(krows, q.code, cfg);
        const m = analyzeMinute(minute);
        if (k.limitUpCount20 < cfg.limitUpDays || !k.maOk) return null;
        if (k.volRatio < cfg.volRatioMin || !m.aboveVwap || !m.tailOk) return null;
        return {
          code: q.code,
          name: q.name,
          price: q.price,
          pct: q.pct,
          turnover: q.turnover,
          lb: q.lb,
          floatCapYi: q.floatCapYi,
          limitUpCount20: k.limitUpCount20,
          maOk: k.maOk,
          volRatio: k.volRatio,
          aboveVwap: m.aboveVwap,
          dayHigh: minute.dayHigh,
          gapToHighPct: minute.gapToHighPct,
          last15TrendPct: minute.tailTrendPct,
          vwap: minute.vwap,
          triggerPrice: round2(minute.vwap),
        };
      } catch {
        return null;
      }
    });

    const valid = analyzed.filter((c): c is NonNullable<typeof c> => Boolean(c));
    if (valid.length > 0) {
      const [sectors, hot] = await Promise.all([
        market.fetchStockSectors(valid.map((c) => c.code)),
        market.fetchSectorRanks(cfg.hotSectorTopN),
      ]);
      const hotNames = new Set(hot.map((s) => s.name));
      const candidates: Candidate[] = valid.map((v) => {
        const sector = sectors[v.code] || "";
        const hotSector = hotNames.has(sector);
        const baseCandidate = {
          ...v,
          sector,
          hotSector,
          score: 0,
          reasons: [],
        };
        return {
          ...baseCandidate,
          score: scoreCandidate(v, hotSector, cfg),
          reasons: [],
        };
      });
      candidates.sort((a, b) => b.score - a.score);
      result.candidates = candidates.slice(0, cfg.maxCandidates).map((c) => ({
        ...c,
        reasons: buildReasons(c),
      }));
    }
    result.reason = result.candidates.length > 0 ? "有候选" : "八步筛选后无候选，今日空仓";
    onPhase?.("done");
  } catch (err) {
    result.reason = "选股过程出错";
    result.error = err instanceof Error ? err.message : String(err);
    onPhase?.("done");
  }
  return result;
}

export async function recheckCandidates(
  candidates: Candidate[],
  cfg: ScreenConfig
): Promise<Candidate[]> {
  if (candidates.length === 0) return [];
  let quotes: StockQuote[] = [];
  try {
    quotes = await market.fetchTencentQuotes(candidates.map((c) => c.code));
  } catch {
    return candidates;
  }
  const out: Candidate[] = [];
  for (const c of candidates) {
    try {
      const q = quotes.find((x) => x.code === c.code);
      if (!q) continue;
      if (q.pct < cfg.pctMin || q.pct > cfg.pctMax || q.turnover > cfg.hsMax) continue;
      const minute = await market.fetchMinute(c.code);
      const m = analyzeMinute(minute);
      if (!m.aboveVwap || !m.tailOk) continue;
      out.push({
        ...c,
        price: q.price,
        pct: q.pct,
        turnover: q.turnover,
        lb: q.lb,
        vwap: minute.vwap,
        triggerPrice: round2(minute.vwap),
        dayHigh: minute.dayHigh,
        gapToHighPct: minute.gapToHighPct,
        last15TrendPct: minute.tailTrendPct,
        aboveVwap: m.aboveVwap,
      });
    } catch {
      out.push(c);
    }
  }
  return out;
}
