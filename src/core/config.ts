import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export interface ScreenConfig {
  timeStart: string;
  timeEnd: string;
  pctMin: number;
  pctMax: number;
  lbMin: number;
  hsMin: number;
  hsMax: number;
  floatMinYi: number;
  floatMaxYi: number;
  limitUpDays: number;
  volRatioMin: number;
  maxCandidates: number;
  hotSectorTopN: number;
}

export interface SellConfig {
  takeProfitPct: number;
  stopLossPct: number;
  gapUpSellPct: number;
  mustExitBy: string;
  monitorIntervalSec: number;
}

export interface FeeConfig {
  enabled: boolean;
  commissionPct: number;
  minCommission: number;
  stampTaxPct: number;
}

export interface NotifyConfig {
  enabled: boolean;
  sound: boolean;
}

export interface AppConfig {
  initialCapital: number;
  screen: ScreenConfig;
  sell: SellConfig;
  fees: FeeConfig;
  notify: NotifyConfig;
  holidays: string[];
}

export const DEFAULT_CONFIG: AppConfig = {
  initialCapital: 0,
  screen: {
    timeStart: "14:30",
    timeEnd: "14:55",
    pctMin: 3,
    pctMax: 5,
    lbMin: 1,
    hsMin: 5,
    hsMax: 10,
    floatMinYi: 50,
    floatMaxYi: 200,
    limitUpDays: 1,
    volRatioMin: 1.1,
    maxCandidates: 5,
    hotSectorTopN: 20,
  },
  sell: {
    takeProfitPct: 3,
    stopLossPct: 2,
    gapUpSellPct: 2,
    mustExitBy: "10:00",
    monitorIntervalSec: 30,
  },
  fees: {
    enabled: false,
    commissionPct: 0.025,
    minCommission: 5,
    stampTaxPct: 0.05,
  },
  notify: {
    enabled: true,
    sound: true,
  },
  holidays: [
    "2026-01-01",
    "2026-01-02",
    "2026-02-16",
    "2026-02-17",
    "2026-02-18",
    "2026-02-19",
    "2026-02-20",
    "2026-04-06",
    "2026-05-01",
    "2026-05-04",
    "2026-05-05",
    "2026-06-19",
    "2026-09-25",
    "2026-10-01",
    "2026-10-02",
    "2026-10-05",
    "2026-10-06",
    "2026-10-07",
    "2026-10-08",
  ],
};

function num(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function str(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

export function normalizeConfig(raw: Partial<AppConfig> | null | undefined): AppConfig {
  const d = DEFAULT_CONFIG;
  const screen = { ...d.screen, ...(raw?.screen || {}) };
  const sell = { ...d.sell, ...(raw?.sell || {}) };
  const fees = { ...d.fees, ...(raw?.fees || {}) };
  const notify = { ...d.notify, ...(raw?.notify || {}) };
  return {
    initialCapital: num(raw?.initialCapital, d.initialCapital),
    screen: {
      timeStart: str(screen.timeStart, d.screen.timeStart),
      timeEnd: str(screen.timeEnd, d.screen.timeEnd),
      pctMin: num(screen.pctMin, d.screen.pctMin),
      pctMax: num(screen.pctMax, d.screen.pctMax),
      lbMin: num(screen.lbMin, d.screen.lbMin),
      hsMin: num(screen.hsMin, d.screen.hsMin),
      hsMax: num(screen.hsMax, d.screen.hsMax),
      floatMinYi: num(screen.floatMinYi, d.screen.floatMinYi),
      floatMaxYi: num(screen.floatMaxYi, d.screen.floatMaxYi),
      limitUpDays: num(screen.limitUpDays, d.screen.limitUpDays),
      volRatioMin: num(screen.volRatioMin, d.screen.volRatioMin),
      maxCandidates: num(screen.maxCandidates, d.screen.maxCandidates),
      hotSectorTopN: num(screen.hotSectorTopN, d.screen.hotSectorTopN),
    },
    sell: {
      takeProfitPct: num(sell.takeProfitPct, d.sell.takeProfitPct),
      stopLossPct: num(sell.stopLossPct, d.sell.stopLossPct),
      gapUpSellPct: num(sell.gapUpSellPct, d.sell.gapUpSellPct),
      mustExitBy: str(sell.mustExitBy, d.sell.mustExitBy),
      monitorIntervalSec: num(sell.monitorIntervalSec, d.sell.monitorIntervalSec),
    },
    fees: {
      enabled: bool(fees.enabled, d.fees.enabled),
      commissionPct: num(fees.commissionPct, d.fees.commissionPct),
      minCommission: num(fees.minCommission, d.fees.minCommission),
      stampTaxPct: num(fees.stampTaxPct, d.fees.stampTaxPct),
    },
    notify: {
      enabled: bool(notify.enabled, d.notify.enabled),
      sound: bool(notify.sound, d.notify.sound),
    },
    holidays: Array.isArray(raw?.holidays)
      ? raw!.holidays.map(String).filter(Boolean)
      : [...d.holidays],
  };
}

export function configPath(baseDir: string): string {
  return path.join(baseDir, "config.json");
}

export function loadConfig(baseDir: string): AppConfig {
  const file = configPath(baseDir);
  let cfg = DEFAULT_CONFIG;
  if (existsSync(file)) {
    try {
      cfg = normalizeConfig(JSON.parse(readFileSync(file, "utf-8")));
    } catch {
      cfg = DEFAULT_CONFIG;
    }
  }
  saveConfig(baseDir, cfg);
  return cfg;
}

export function saveConfig(baseDir: string, cfg: AppConfig): void {
  writeFileSync(configPath(baseDir), JSON.stringify(cfg, null, 2), "utf-8");
}
