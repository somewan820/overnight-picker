/** A 股公开行情客户端：东方财富全市场 + 腾讯行情/日K/分时，无需 API Key。 */

const EASTMONEY_HOSTS = [
  "push2.eastmoney.com",
  "1.push2.eastmoney.com",
  "82.push2.eastmoney.com",
  "push2delay.eastmoney.com",
];

const CN_OFFSET_MS = 8 * 3600 * 1000;
const FULL_MARKET_FS = "m:0+t:6,m:0+t:80,m:1+t:2,m:1+t:23";
const PAGE_SIZE = 100;

export interface IndexQuote {
  code: string;
  name: string;
  price: number;
  prevClose: number;
  pct: number;
  high: number;
  low: number;
  avg: number;
}

export interface StockQuote {
  code: string;
  name: string;
  price: number;
  pct: number;
  amountYi: number;
  turnover: number;
  lb: number;
  floatCapYi: number;
}

export interface KlineRow {
  date: string;
  open: number;
  close: number;
  high: number;
  low: number;
  volume: number;
}

export interface MinuteStats {
  current: number;
  vwap: number;
  dayHigh: number;
  gapToHighPct: number;
  tailMin: number;
  tailTrendPct: number;
  aboveVwap: boolean;
}

export interface SectorQuote {
  name: string;
  pct: number;
  leaderName: string;
}

export interface CnTime {
  date: string;
  time: string;
  minutes: number;
  weekday: number;
}

export function pad(n: number): string {
  return String(n).padStart(2, "0");
}

export function cnNow(): CnTime {
  const d = new Date(Date.now() + CN_OFFSET_MS);
  const date = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const time = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  const minutes = d.getUTCHours() * 60 + d.getUTCMinutes();
  const weekday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())).getUTCDay();
  return { date, time, minutes, weekday };
}

export function isTradingDay(date: string, holidays: string[]): boolean {
  const [y, m, d] = date.split("-").map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return weekday !== 0 && weekday !== 6 && !holidays.includes(date);
}

export function marketPrefix(code: string): "sh" | "sz" {
  return /^(6|9)/.test(code) ? "sh" : "sz";
}

export function secidOf(code: string): string {
  return (/^(6|9)/.test(code) ? "1" : "0") + "." + code;
}

export function limitUpThreshold(code: string): number {
  return /^(300|301|688)/.test(code) ? 19.5 : 9.7;
}

async function fetchText(
  url: string,
  timeoutMs = 15000,
  encoding: "utf-8" | "gbk" = "utf-8"
): Promise<string> {
  const resp = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (OvernightPicker/0.1)" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status} ${url}`);
  const buf = Buffer.from(await resp.arrayBuffer());
  return new TextDecoder(encoding).decode(buf);
}

async function fetchJsonFallback(
  buildUrl: (host: string) => string,
  hosts: string[],
  timeoutMs = 15000
): Promise<any> {
  let lastError: unknown = null;
  for (const host of hosts) {
    try {
      const text = await fetchText(buildUrl(host), timeoutMs);
      const data = JSON.parse(text);
      if (data && data.rc === 0) return data;
      if (data && typeof data === "object" && data.data) return data;
      lastError = new Error(`bad payload from ${host}`);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("行情接口全部失败");
}

function parseTencentLine(
  line: string
): (StockQuote & { prevClose: number; high: number; low: number; avg: number }) | null {
  const arr = line.split("~");
  if (arr.length < 53) return null;
  const num = (i: number) => Number(arr[i]);
  if (!arr[2] || !Number.isFinite(num(3))) return null;
  return {
    code: arr[2],
    name: arr[1],
    price: num(3),
    prevClose: num(4),
    pct: num(32),
    high: num(33),
    low: num(34),
    turnover: num(38),
    floatCapYi: num(44),
    lb: num(49),
    avg: num(51),
    amountYi: 0,
  };
}

async function fetchTencentRaw(codes: string[]): Promise<string> {
  if (codes.length === 0) return "";
  const unique = [
    ...new Set(codes.map((c) => (/^(sh|sz)/.test(c) ? c : marketPrefix(c) + c))),
  ];
  const url = `http://qt.gtimg.cn/q=${unique.join(",")}`;
  return fetchText(url, 12000, "gbk");
}

export async function fetchTencentQuotes(codes: string[]): Promise<StockQuote[]> {
  const text = await fetchTencentRaw(codes);
  return text
    .split(";")
    .map((line) => parseTencentLine(line))
    .filter((q): q is NonNullable<typeof q> => Boolean(q))
    .map(({ prevClose: _p, high: _h, low: _l, avg: _a, ...q }) => q);
}

export async function fetchIndex(): Promise<IndexQuote[]> {
  const text = await fetchTencentRaw(["sh000001", "sz399001", "sz399006"]);
  return text
    .split(";")
    .map((line) => parseTencentLine(line))
    .filter((q): q is NonNullable<typeof q> => Boolean(q))
    .map((q) => ({
      code: q.code,
      name: q.name,
      price: q.price,
      prevClose: q.prevClose,
      pct: q.pct,
      high: q.high,
      low: q.low,
      avg: q.avg,
    }));
}

function emNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export async function fetchFullMarket(): Promise<StockQuote[]> {
  const fields = "f2,f3,f6,f8,f10,f12,f14,f21";
  const first = await fetchJsonFallback(
    (host) =>
      `https://${host}/api/qt/clist/get?pn=1&pz=${PAGE_SIZE}&po=1&np=1&fltt=2&invt=2&fid=f3&fs=${FULL_MARKET_FS}&fields=${fields}`,
    EASTMONEY_HOSTS
  );
  const total = Number(first.data?.total) || 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const out: StockQuote[] = [];

  for (let pn = 1; pn <= pages; pn += 1) {
    let page: any = null;
    for (let attempt = 0; attempt < 3 && !page; attempt += 1) {
      try {
        page = await fetchJsonFallback(
          (host) =>
            `https://${host}/api/qt/clist/get?pn=${pn}&pz=${PAGE_SIZE}&po=1&np=1&fltt=2&invt=2&fid=f3&fs=${FULL_MARKET_FS}&fields=${fields}&_=${Date.now()}-${pn}-${attempt}`,
          EASTMONEY_HOSTS,
          12000
        );
      } catch {
        if (attempt === 2) throw new Error(`全市场第 ${pn} 页行情获取失败`);
      }
    }
    const diff: any[] = page?.data?.diff || [];
    for (const d of diff) {
      const price = emNumber(d.f2);
      const pct = emNumber(d.f3);
      if (price <= 0 || !d.f12 || !d.f14) continue;
      out.push({
        code: String(d.f12),
        name: String(d.f14),
        price,
        pct,
        amountYi: emNumber(d.f6) / 1e8,
        turnover: emNumber(d.f8),
        lb: emNumber(d.f10),
        floatCapYi: emNumber(d.f21) / 1e8,
      });
    }
    if (pn < pages) await new Promise((r) => setTimeout(r, 80));
  }
  return out;
}

export async function fetchKline(code: string, days = 35): Promise<KlineRow[]> {
  const secid = `${marketPrefix(code)}${code}`;
  const url = `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${secid},day,,,${days},qfq`;
  const text = await fetchText(url, 15000);
  const data = JSON.parse(text);
  const rows: any[] = data?.data?.[secid]?.qfqday || data?.data?.[secid]?.day || [];
  return rows.map((r) => ({
    date: String(r[0]),
    open: Number(r[1]),
    close: Number(r[2]),
    high: Number(r[3]),
    low: Number(r[4]),
    volume: Number(r[5]),
  }));
}

export async function fetchMinute(code: string): Promise<MinuteStats> {
  const secid = `${marketPrefix(code)}${code}`;
  const url = `https://web.ifzq.gtimg.cn/appstock/app/minute/query?code=${secid}`;
  const text = await fetchText(url, 15000);
  const data = JSON.parse(text);
  const lines: string[] = data?.data?.[secid]?.data?.data || [];
  const points = lines
    .map((line) => {
      const parts = String(line).split(" ");
      if (parts.length < 3) return null;
      return {
        t: parts[0],
        price: Number(parts[1]),
        volume: Number(parts[2]),
        amount: Number(parts[3] || 0),
      };
    })
    .filter((p): p is NonNullable<typeof p> => Boolean(p));
  if (points.length === 0) throw new Error(`${code} 分时数据为空`);

  const last = points[points.length - 1];
  const vwap = last.amount > 0 && last.volume > 0 ? last.amount / (last.volume * 100) : 0;
  const dayHigh = Math.max(...points.map((p) => p.price));
  const tail = points.filter((p) => p.t >= "1400");
  const tailMin = tail.length > 0 ? Math.min(...tail.map((p) => p.price)) : last.price;
  const base1430 = points.find((p) => p.t >= "1430")?.price ?? last.price;
  const tailTrendPct = ((last.price - base1430) / base1430) * 100;
  return {
    current: last.price,
    vwap,
    dayHigh,
    gapToHighPct: ((dayHigh - last.price) / dayHigh) * 100,
    tailMin,
    tailTrendPct,
    aboveVwap: vwap > 0 && last.price > vwap,
  };
}

export async function fetchSectorRanks(topN = 20): Promise<SectorQuote[]> {
  const fsIndustry = encodeURIComponent("m:90+t:2+f:!50");
  const fsConcept = encodeURIComponent("m:90+t:3+f:!50");
  const fields = "f3,f12,f14,f104";
  const all: SectorQuote[] = [];
  for (const fs of [fsIndustry, fsConcept]) {
    const data = await fetchJsonFallback(
      (host) =>
        `https://${host}/api/qt/clist/get?pn=1&pz=120&po=1&np=1&fltt=2&invt=2&fid=f3&fs=${fs}&fields=${fields}`,
      EASTMONEY_HOSTS,
      12000
    );
    for (const d of data?.data?.diff || []) {
      if (!d.f14) continue;
      all.push({
        name: String(d.f14),
        pct: emNumber(d.f3),
        leaderName: String(d.f104 || ""),
      });
    }
  }
  return all.sort((a, b) => b.pct - a.pct).slice(0, topN);
}

export async function fetchStockSectors(codes: string[]): Promise<Record<string, string>> {
  if (codes.length === 0) return {};
  const secids = [...new Set(codes.map(secidOf))].join(",");
  const data = await fetchJsonFallback(
    (host) =>
      `https://${host}/api/qt/ulist.np/get?secids=${secids}&fields=f12,f14,f100`,
    EASTMONEY_HOSTS,
    12000
  );
  const map: Record<string, string> = {};
  for (const d of data?.data?.diff || []) {
    if (d.f12 && d.f100) map[String(d.f12)] = String(d.f100);
  }
  return map;
}
