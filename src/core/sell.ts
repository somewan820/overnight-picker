import type { SellConfig } from "./config";

export interface SellPlan {
  takeProfit: number;
  stopLoss: number;
  gapUpSell: number;
  breakEven: number;
  mustExitBy: string;
}

export type SellState =
  | "hold"
  | "gap_up"
  | "take_profit"
  | "break_avg"
  | "stop_loss"
  | "warn_exit"
  | "must_exit";

export interface SellAdvice {
  tradeId: string;
  code: string;
  name: string;
  state: SellState;
  price: number;
  action: string;
  message: string;
  plan: SellPlan;
}

export interface OpenTradeLike {
  id: string;
  code: string;
  name: string;
  buyPrice: number;
  buyDate?: string;
}

export interface QuoteLike {
  price: number;
  pct: number;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function timeToMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + (Number.isFinite(m) ? m : 0);
}

export function buildSellPlan(entryPrice: number, cfg: SellConfig): SellPlan {
  return {
    takeProfit: round2(entryPrice * (1 + cfg.takeProfitPct / 100)),
    stopLoss: round2(entryPrice * (1 - cfg.stopLossPct / 100)),
    gapUpSell: round2(entryPrice * (1 + cfg.gapUpSellPct / 100)),
    breakEven: round2(entryPrice),
    mustExitBy: cfg.mustExitBy,
  };
}

export function evaluateSell(
  trade: OpenTradeLike,
  quote: QuoteLike,
  aboveVwap: boolean | null,
  nowTime: string,
  cfg: SellConfig,
  nowDate?: string
): SellAdvice {
  const plan = buildSellPlan(trade.buyPrice, cfg);
  const minutes = timeToMinutes(nowTime);
  const mustExit = timeToMinutes(cfg.mustExitBy);
  const warnAt = mustExit - 15;

  let state: SellState = "hold";
  let action = "继续持有观察";
  let message = `现价 ${quote.price.toFixed(2)}，未触发卖出条件。`;

  // 卖出窗口仅在买入次日（或之后）生效；买入当日任何时间都不触发离场。
  const sellWindowActive =
    !nowDate || !trade.buyDate || nowDate > trade.buyDate;
  if (!sellWindowActive) {
    return {
      tradeId: trade.id,
      code: trade.code,
      name: trade.name,
      state: "hold",
      price: quote.price,
      action: "等待次日卖出窗口",
      message: `买入日不触发卖出，次日 ${cfg.mustExitBy} 前提醒离场。`,
      plan,
    };
  }

  if (quote.price <= plan.stopLoss) {
    state = "stop_loss";
    action = "立即止损卖出";
    message = `跌破止损价 ${plan.stopLoss.toFixed(2)}（-${cfg.stopLossPct}%），无条件卖出，不扛单。`;
  } else if (quote.price >= plan.takeProfit) {
    state = "take_profit";
    action = "冲高到位，卖出";
    message = `触达止盈价 ${plan.takeProfit.toFixed(2)}（+${cfg.takeProfitPct}%），冲高即走，不贪涨停。`;
  } else if (minutes >= 555 && minutes <= 570 && quote.pct >= cfg.gapUpSellPct) {
    state = "gap_up";
    action = "高开 ≥+2%，开盘即卖";
    message = `集合竞价高开 ${quote.pct.toFixed(2)}%，按纪律开盘直接卖出。`;
  } else if (aboveVwap === false) {
    state = "break_avg";
    action = "冲高回落跌破均价线，卖出";
    message = `股价跌破当日分时均价线，冲高动能结束，立即卖出。`;
  } else if (minutes >= mustExit) {
    state = "must_exit";
    action = "强制离场";
    message = `${cfg.mustExitBy} 已到，无条件卖出，不隔日。`;
  } else if (minutes >= warnAt) {
    state = "warn_exit";
    action = "未冲高，准备离场";
    message = `临近 ${cfg.mustExitBy} 仍未冲高，${cfg.mustExitBy} 前必须卖出。`;
  }

  return { tradeId: trade.id, code: trade.code, name: trade.name, state, price: quote.price, action, message, plan };
}
