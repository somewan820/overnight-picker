import type { ScreenResult } from "./screener";
import type { SellAdvice, SellPlan } from "./sell";
import type { Trade } from "./account";

export function screenSummary(result: ScreenResult): { title: string; body: string } {
  if (!result.environmentOk) {
    return { title: "今日空仓", body: `大盘环境不满足：${result.reason}` };
  }
  if (result.candidates.length === 0) {
    return { title: "今日无候选", body: result.reason };
  }
  const names = result.candidates
    .map((c, i) => `${i + 1}. ${c.name}(${c.code}) ${c.pct.toFixed(2)}% 触发价 ${c.triggerPrice.toFixed(2)}`)
    .join("\n");
  return { title: `选出 ${result.candidates.length} 只候选`, body: names };
}

export function sellPlanMessage(trade: Trade, plan: SellPlan): { title: string; body: string } {
  return {
    title: `卖出计划：${trade.name}(${trade.code})`,
    body: [
      `买入价 ${trade.buyPrice.toFixed(2)} × ${trade.shares} 股`,
      `止盈 ${plan.takeProfit.toFixed(2)}（+3%）｜止损 ${plan.stopLoss.toFixed(2)}（-2%）`,
      `高开 ≥ ${plan.gapUpSell.toFixed(2)} 开盘即卖；${plan.mustExitBy} 前必须离场`,
    ].join("\n"),
  };
}

export function adviceMessage(advice: SellAdvice): { title: string; body: string } {
  return {
    title: `卖出提醒：${advice.name}(${advice.code})`,
    body: `【${advice.action}】${advice.message}`,
  };
}
