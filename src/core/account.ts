import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { FeeConfig } from "./config";

export interface Trade {
  id: string;
  code: string;
  name: string;
  shares: number;
  buyDate: string;
  buyTime: string;
  buyPrice: number;
  buyFee: number;
  status: "open" | "closed";
  sellDate?: string;
  sellTime?: string;
  sellPrice?: number;
  sellFee?: number;
  pnl?: number;
  pnlPct?: number;
  note?: string;
}

export interface EquityPoint {
  date: string;
  equity: number;
}

export interface Account {
  version: 1;
  initialCapital: number;
  cash: number;
  openTrades: Trade[];
  closedTrades: Trade[];
  equityCurve: EquityPoint[];
}

export interface AccountStats {
  currentEquity: number;
  totalPnl: number;
  totalPnlPct: number;
  winRate: number;
  avgPnlPct: number;
  maxDrawdown: number;
  totalFee: number;
  closedCount: number;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * 按“单票 5% × 初始资金”计算建议买入股数：
 * 向下取整到 100 股、最低 100 股、不超过可用现金；
 * 连 100 股都买不起时返回 0。
 */
export function suggestShares(price: number, initialCapital: number, cash: number): number {
  if (!Number.isFinite(price) || price <= 0) return 0;
  if (!Number.isFinite(initialCapital) || initialCapital <= 0) return 0;
  const budget = Math.min(initialCapital * 0.05, Number.isFinite(cash) ? Math.max(0, cash) : 0);
  const shares = Math.floor(budget / price / 100) * 100;
  return shares >= 100 ? shares : 0;
}

export function createAccount(initialCapital: number): Account {
  const today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  return {
    version: 1,
    initialCapital,
    cash: initialCapital,
    openTrades: [],
    closedTrades: [],
    equityCurve: [{ date: today, equity: initialCapital }],
  };
}

export function accountPath(baseDir: string): string {
  return path.join(baseDir, "account.json");
}

export function loadAccount(baseDir: string): Account {
  const file = accountPath(baseDir);
  if (!existsSync(file)) {
    const acc = createAccount(0);
    saveAccount(baseDir, acc);
    return acc;
  }
  try {
    const raw = JSON.parse(readFileSync(file, "utf-8"));
    if (raw && Array.isArray(raw.openTrades) && Array.isArray(raw.closedTrades)) {
      return raw as Account;
    }
  } catch {
    // fallthrough to fresh account
  }
  const acc = createAccount(0);
  saveAccount(baseDir, acc);
  return acc;
}

export function saveAccount(baseDir: string, account: Account): void {
  writeFileSync(accountPath(baseDir), JSON.stringify(account, null, 2), "utf-8");
}

export function calcBuyFee(shares: number, price: number, cfg: FeeConfig): number {
  if (!cfg.enabled) return 0;
  const commission = (shares * price * cfg.commissionPct) / 100;
  return round2(Math.max(commission, cfg.minCommission));
}

export function calcSellFee(shares: number, price: number, cfg: FeeConfig): number {
  if (!cfg.enabled) return 0;
  const commission = (shares * price * cfg.commissionPct) / 100;
  const stamp = (shares * price * cfg.stampTaxPct) / 100;
  return round2(Math.max(commission, cfg.minCommission) + stamp);
}

export function recordBuy(
  account: Account,
  input: { code: string; name: string; shares: number; buyPrice: number; buyDate: string; buyTime: string },
  fees: FeeConfig
): { account: Account; trade: Trade; error?: string } {
  const code = String(input.code || "").trim();
  const shares = Math.floor(Number(input.shares));
  const price = Number(input.buyPrice);
  if (!/^\d{6}$/.test(code)) return { account, trade: null as any, error: "股票代码格式不正确" };
  if (!Number.isFinite(price) || price <= 0) return { account, trade: null as any, error: "买入价格不正确" };
  if (!Number.isFinite(shares) || shares <= 0) return { account, trade: null as any, error: "买入数量不正确" };

  const buyFee = calcBuyFee(shares, price, fees);
  const cost = shares * price + buyFee;
  const trade: Trade = {
    id: `T-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    code,
    name: String(input.name || code),
    shares,
    buyDate: input.buyDate,
    buyTime: input.buyTime,
    buyPrice: price,
    buyFee,
    status: "open",
  };
  account.cash = round2(account.cash - cost);
  account.openTrades.push(trade);
  account.equityCurve.push({
    date: input.buyDate,
    equity: round2(account.cash + account.openTrades.reduce((s, t) => s + t.shares * t.buyPrice, 0)),
  });
  return { account, trade };
}

export function recordSell(
  account: Account,
  tradeId: string,
  input: { sellPrice: number; sellDate: string; sellTime: string },
  fees: FeeConfig
): { account: Account; trade?: Trade; error?: string } {
  const idx = account.openTrades.findIndex((t) => t.id === tradeId);
  if (idx < 0) return { account, error: "未找到该持仓" };
  const price = Number(input.sellPrice);
  if (!Number.isFinite(price) || price <= 0) return { account, error: "卖出价格不正确" };

  const trade = account.openTrades[idx];
  const sellFee = calcSellFee(trade.shares, price, fees);
  const proceeds = trade.shares * price - sellFee;
  const buyCost = trade.shares * trade.buyPrice + trade.buyFee;
  const pnl = round2(proceeds - buyCost);
  const pnlPct = round2((pnl / buyCost) * 100);

  const closed: Trade = {
    ...trade,
    status: "closed",
    sellDate: input.sellDate,
    sellTime: input.sellTime,
    sellPrice: price,
    sellFee,
    pnl,
    pnlPct,
  };
  account.openTrades.splice(idx, 1);
  account.closedTrades.push(closed);
  account.cash = round2(account.cash + proceeds);
  account.equityCurve.push({
    date: input.sellDate,
    equity: round2(account.cash + account.openTrades.reduce((s, t) => s + t.shares * t.buyPrice, 0)),
  });
  return { account, trade: closed };
}

export function computeStats(account: Account, livePrices?: Record<string, number>): AccountStats {
  const openValue = account.openTrades.reduce((sum, t) => {
    const price = livePrices?.[t.code] || t.buyPrice;
    return sum + t.shares * price;
  }, 0);
  const currentEquity = round2(account.cash + openValue);
  const closed = account.closedTrades;
  const totalPnl = round2(closed.reduce((s, t) => s + (t.pnl || 0), 0));
  const totalFee = round2(
    closed.reduce((s, t) => s + t.buyFee + (t.sellFee || 0), 0) +
      account.openTrades.reduce((s, t) => s + t.buyFee, 0)
  );
  const wins = closed.filter((t) => (t.pnl || 0) > 0).length;
  const winRate = closed.length > 0 ? (wins / closed.length) * 100 : 0;
  const avgPnlPct =
    closed.length > 0 ? closed.reduce((s, t) => s + (t.pnlPct || 0), 0) / closed.length : 0;

  let peak = account.initialCapital > 0 ? account.initialCapital : 0;
  let maxDrawdown = 0;
  for (const p of account.equityCurve) {
    if (p.equity > peak) peak = p.equity;
    const dd = peak > 0 ? Math.max(0, ((peak - p.equity) / peak) * 100) : 0;
    if (dd > maxDrawdown) maxDrawdown = dd;
  }

  return {
    currentEquity,
    totalPnl,
    totalPnlPct:
      account.initialCapital > 0 ? round2((totalPnl / account.initialCapital) * 100) : 0,
    winRate: round2(winRate),
    avgPnlPct: round2(avgPnlPct),
    maxDrawdown: round2(maxDrawdown),
    totalFee,
    closedCount: closed.length,
  };
}

export function snapshotEquity(account: Account, date: string, livePrices?: Record<string, number>): void {
  const openValue = account.openTrades.reduce((sum, t) => {
    const price = livePrices?.[t.code] || t.buyPrice;
    return sum + t.shares * price;
  }, 0);
  account.equityCurve.push({ date, equity: round2(account.cash + openValue) });
}
