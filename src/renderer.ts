export {};

declare global {
  interface Window {
    picker: {
      getState: () => Promise<unknown>;
      runScreen: () => Promise<unknown>;
      recheck: () => Promise<unknown>;
      refreshQuotes: () => Promise<unknown>;
      lookupStock: (code: string) => Promise<{ ok: boolean; stock?: { code: string; name: string; price: number; pct: number }; error?: string }>;
      recordBuy: (input: unknown) => Promise<{ ok: boolean; trade?: any; error?: string }>;
      recordSell: (tradeId: string, input: unknown) => Promise<{ ok: boolean; error?: string }>;
      updateConfig: (patch: unknown) => Promise<{ ok: boolean; config?: unknown }>;
      onState: (cb: (state: unknown) => void) => void;
    };
  }
}

interface PickerState {
  config: any;
  account: any;
  lastScreen: any;
  finalCandidates: any[];
  lastAdvices: any[];
  lastRefresh: string;
  refreshing: boolean;
  screenPhase: string;
  errors: string[];
}

const api = window.picker;
let state: PickerState | null = null;
let toastTimer: number | undefined;
let lookupTimer: number | undefined;
let manualName = false;
let manualPrice = false;

const PHASE_TEXT: Record<string, string> = {
  index: "检查大盘",
  market: "拉取全市场行情",
  analyze: "分析 K 线与分时",
  recheck: "尾盘复核",
  done: "选股完成",
};

function $(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing element #${id}`);
  return el;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function cnNowParts(): { date: string; time: string } {
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  return {
    date: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
    time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`,
  };
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function fmt2(n: unknown): string {
  const v = Number(n);
  return Number.isFinite(v) ? v.toFixed(2) : "—";
}

function money(n: unknown): string {
  const v = Number(n);
  return Number.isFinite(v)
    ? v.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : "—";
}

function pctClass(v: unknown): string {
  const n = Number(v);
  return n > 0 ? "up" : n < 0 ? "down" : "";
}

function toast(text: string, error = false): void {
  const el = $("toast");
  el.innerHTML = `<span class="toast-icon">${error ? "!" : "✓"}</span><span>${escapeHtml(text)}</span>`;
  el.classList.toggle("error", error);
  el.classList.remove("hidden");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.add("hidden"), 3400);
}

function switchTab(name: string): void {
  document.querySelectorAll(".tab").forEach((t) =>
    t.classList.toggle("active", t.getAttribute("data-tab") === name)
  );
  document.querySelectorAll(".view").forEach((v) =>
    v.classList.toggle("hidden", v.id !== `view-${name}`)
  );
}

function modalRoot(): HTMLElement {
  return $("modal-root");
}

function openModal(html: string): void {
  modalRoot().innerHTML = html;
  modalRoot().classList.remove("hidden");
  modalRoot().querySelectorAll("[data-close]").forEach((b) =>
    b.addEventListener("click", closeModal)
  );
}

function closeModal(): void {
  modalRoot().classList.add("hidden");
  modalRoot().innerHTML = "";
}

function scoreBadge(score: number): string {
  return `<span class="faint">评分 ${fmt2(score)}</span>`;
}

function renderHeader(): void {
  const refresh = $("refresh-status");
  if (state?.refreshing) {
    refresh.innerHTML = `<span class="spinner"></span>${escapeHtml(PHASE_TEXT[state.screenPhase] || "处理中")}`;
  } else {
    refresh.textContent = state?.lastRefresh ? `最近刷新 ${state.lastRefresh}` : "";
  }
  const err = $("err-status");
  err.textContent = state?.errors?.length ? `⚠ ${state.errors[state.errors.length - 1]}` : "";
}

function renderScreen(): void {
  const host = $("screen-content");
  const s = state?.lastScreen;
  if (!s) {
    host.innerHTML = `
      <div class="empty">
        <div class="empty-icon">📋</div>
        还没有选股记录。<br>点击「立即选股」，或等交易日 14:30 自动执行。
      </div>`;
    return;
  }

  const idx = s.index || {};
  const indexTexts = ["sh", "sz", "cyb"]
    .map((k) => {
      const q = idx[k];
      if (!q) return "";
      return `<b>${escapeHtml(q.name)} ${fmt2(q.price)}</b> <span class="${pctClass(q.pct)}">${fmt2(q.pct)}%</span>`;
    })
    .filter(Boolean)
    .join('<span class="sep">·</span>');

  const progress = state?.refreshing
    ? `<div class="panel" style="display:flex;align-items:center;gap:10px;padding:10px 14px">
        <span class="spinner"></span>
        <span class="hint">${escapeHtml(PHASE_TEXT[state.screenPhase] || "正在选股…")}</span>
      </div>`
    : "";

  const final = s.finalCandidates?.length ? s.finalCandidates : s.candidates || [];
  const rows = final
    .map(
      (c: any, i: number) => `
      <div class="row lg">
        <div class="row-main">
          <div class="row-title">
            ${i + 1} · ${escapeHtml(c.name)}<span class="code">${escapeHtml(c.code)}</span>
            ${c.hotSector ? `<span class="tag warn">热点</span>` : ""}
          </div>
          <div class="row-sub">${escapeHtml((c.reasons || []).join(" · "))}</div>
        </div>
        <div class="cell" style="width:64px">${scoreBadge(c.score)}</div>
        <div class="cell ${pctClass(c.pct)}" style="width:76px"><b>${fmt2(c.price)}</b> ${fmt2(c.pct)}%</div>
        <div class="cell" style="width:150px">量比 ${fmt2(c.lb)} · 换手 ${fmt2(c.turnover)}%</div>
        <div class="cell" style="width:80px">触发 ${fmt2(c.triggerPrice)}</div>
        <div class="row-actions always">
          <button class="primary sm buy-from-candidate" data-code="${escapeHtml(c.code)}" data-name="${escapeHtml(c.name)}" data-price="${escapeHtml(c.price)}">买入</button>
        </div>
      </div>`
    )
    .join("");

  host.innerHTML = `
    ${progress}
    <div class="panel">
      <div class="env-row">
        <span>大盘环境</span><b>${s.environmentOk ? "合格" : "空仓"}</b>
        <span class="sep">·</span>
        ${indexTexts}
        <span class="sep">·</span>
        <span>${escapeHtml(s.date)} ${escapeHtml(s.runAt)} 运行</span>
      </div>
    </div>
    ${rows ? `<div class="list">${rows}</div>` : `<div class="panel"><div class="empty">八步筛选后无候选，今日空仓。</div></div>`}
  `;
}

function sellPlanText(t: any): string {
  const cfg = state?.config?.sell || {};
  const tp = (t.buyPrice * (1 + Number(cfg.takeProfitPct || 3) / 100)).toFixed(2);
  const sl = (t.buyPrice * (1 - Number(cfg.stopLossPct || 2) / 100)).toFixed(2);
  const gap = (t.buyPrice * (1 + Number(cfg.gapUpSellPct || 2) / 100)).toFixed(2);
  return `止盈 ${tp} · 止损 ${sl} · 高开≥${gap}即卖 · ${escapeHtml(cfg.mustExitBy || "10:00")}前离场`;
}

function sellFeeEstimate(shares: number, price: number): number {
  const f = state?.config?.fees;
  if (!f?.enabled) return 0;
  const gross = shares * price;
  const comm = Math.max((gross * Number(f.commissionPct || 0)) / 100, Number(f.minCommission || 0));
  const stamp = (gross * Number(f.stampTaxPct || 0)) / 100;
  return comm + stamp;
}

function sellPreviewText(t: any, price: number): string {
  const buyCost = t.shares * t.buyPrice + (t.buyFee || 0);
  const pnl = t.shares * price - sellFeeEstimate(t.shares, price) - buyCost;
  const pct = buyCost > 0 ? (pnl / buyCost) * 100 : 0;
  const sign = pnl >= 0 ? "+" : "";
  return `${sign}${money(pnl)}（${sign}${pct.toFixed(2)}%）`;
}

function renderPositions(): void {
  const s = state;
  if (!s) return;

  $("buy-form").innerHTML = `
    <div class="panel" style="display:flex;align-items:center;justify-content:space-between;gap:14px;padding:10px 14px">
      <div>
        <div class="row-title">记录买入</div>
        <div class="row-sub">输入代码自动带出名称与现价，一键确认</div>
      </div>
      <button id="btn-quick-buy" class="primary">买入</button>
    </div>`;

  const open = s.account?.openTrades || [];
  const content = open
    .map((t: any) => {
      const advice = s.lastAdvices?.find((a: any) => a.tradeId === t.id);
      const price = advice?.price || t.buyPrice;
      const cost = t.shares * t.buyPrice + (t.buyFee || 0);
      const pnl = t.shares * price - cost;
      const stateBadge =
        advice?.state === "hold" || !advice
          ? `<span class="tag">持有</span>`
          : `<span class="tag warn">${escapeHtml(advice.action)}</span>`;
      const plan = sellPlanText(t);
      return `
      <div class="list" data-trade="${escapeHtml(t.id)}">
        <div class="row">
          <div class="row-main">
            <div class="row-title">
              ${escapeHtml(t.name)}<span class="code">${escapeHtml(t.code)}</span>${stateBadge}
            </div>
            <div class="row-sub">买入 ${fmt2(t.buyPrice)} × ${t.shares} 股 · ${escapeHtml(t.buyDate)} ${escapeHtml(t.buyTime)} · ${plan}</div>
          </div>
          <div class="cell" style="width:82px">现价 <b>${fmt2(price)}</b></div>
          <div class="cell ${pctClass(pnl)}" style="width:92px">${fmt2(pnl)}</div>
          <div class="cell" style="width:84px">${advice ? escapeHtml(advice.action) : "等待开盘"}</div>
          <div class="row-actions">
            <button class="sm btn-open-sell">记录卖出</button>
          </div>
        </div>
        <div class="sell-form hidden">
          ${advice && advice.state !== "hold" ? `<div class="hint" style="color:var(--up);margin-bottom:8px">${escapeHtml(advice.message)}</div>` : ""}
          <div class="chips" style="display:flex;gap:6px;margin-bottom:8px">
            <button class="chip sell-chip" data-price="${(t.buyPrice * (1 + Number(s.config.sell.takeProfitPct || 3) / 100)).toFixed(2)}">止盈</button>
            <button class="chip sell-chip" data-price="${fmt2(price)}">现价</button>
            <button class="chip sell-chip" data-price="${(t.buyPrice * (1 - Number(s.config.sell.stopLossPct || 2) / 100)).toFixed(2)}">止损</button>
          </div>
          <div class="form-grid">
            <div><label>卖出价格</label><input class="sell-price" type="number" step="0.01" value="${fmt2(price)}" /></div>
            <div><label>卖出日期</label><input class="sell-date" value="${cnNowParts().date}" /></div>
            <div><label>卖出时间</label><input class="sell-time" value="${cnNowParts().time}" /></div>
          </div>
          <div class="row" style="min-height:auto;padding:10px 0 0;border-bottom:none">
            <span class="sell-preview"></span>
            <span style="flex:1"></span>
            <button class="primary sm btn-confirm-sell" data-trade="${escapeHtml(t.id)}">确认卖出并记录</button>
          </div>
        </div>
      </div>`;
    })
    .join("");

  $("positions-content").innerHTML =
    content ||
    `<div class="panel"><div class="empty">暂无持仓，点「买入」录入或从「今日选股」一键买入。</div></div>`;

  // 初始化各持仓行的卖出预览
  open.forEach((t: any) => {
    const list = document.querySelector(`.list[data-trade="${CSS.escape(t.id)}"]`) as HTMLElement | null;
    const priceInput = list?.querySelector(".sell-price") as HTMLInputElement | null;
    const preview = list?.querySelector(".sell-preview") as HTMLElement | null;
    if (priceInput && preview) {
      const refresh = () => {
        const p = Number(priceInput.value);
        preview.textContent = Number.isFinite(p) && p > 0 ? `预计盈亏 ${sellPreviewText(t, p)}` : "";
      };
      refresh();
      priceInput.addEventListener("input", refresh);
    }
  });
}

function renderStats(): void {
  const s = state;
  if (!s) return;
  const acc = s.account;
  const live: Record<string, number> = {};
  for (const a of s.lastAdvices || []) live[a.code] = a.price;
  const openValue = (acc.openTrades || []).reduce(
    (sum: number, t: any) => sum + t.shares * (live[t.code] || t.buyPrice),
    0
  );
  const equity = acc.cash + openValue;
  const closed = acc.closedTrades || [];
  const totalPnl = closed.reduce((sum: number, t: any) => sum + (t.pnl || 0), 0);
  const wins = closed.filter((t: any) => (t.pnl || 0) > 0).length;
  const winRate = closed.length ? (wins / closed.length) * 100 : 0;
  const avgPnl = closed.length ? closed.reduce((sum: number, t: any) => sum + (t.pnlPct || 0), 0) / closed.length : 0;
  const totalPnlPct = acc.initialCapital > 0 ? (totalPnl / acc.initialCapital) * 100 : 0;
  let peak = acc.initialCapital > 0 ? acc.initialCapital : 0;
  let maxDD = 0;
  for (const p of acc.equityCurve || []) {
    if (p.equity > peak) peak = p.equity;
    maxDD = Math.max(maxDD, peak > 0 ? Math.max(0, ((peak - p.equity) / peak) * 100) : 0);
  }

  $("stats-content").innerHTML = `
    <div class="list">
      <div class="drow"><span>当前权益</span><b>${money(equity)}</b></div>
      <div class="drow"><span>累计盈亏</span><b class="${pctClass(totalPnl)}">${money(totalPnl)}</b></div>
      <div class="drow"><span>累计收益率</span><b class="${pctClass(totalPnl)}">${totalPnlPct.toFixed(2)}%</b></div>
      <div class="drow"><span>胜率（${closed.length} 笔）</span><b>${winRate.toFixed(1)}%</b></div>
      <div class="drow"><span>平均单笔盈亏</span><b class="${pctClass(avgPnl)}">${avgPnl.toFixed(2)}%</b></div>
      <div class="drow"><span>最大回撤</span><b>${maxDD.toFixed(2)}%</b></div>
    </div>
    <div class="panel">
      <h3>权益曲线</h3>
      <canvas id="equity-canvas" width="1000" height="260"></canvas>
    </div>
    <div class="panel">
      <h3>已平仓交易</h3>
      ${closed.length ? `
      <table class="table">
        <thead><tr><th>股票</th><th>买入</th><th>卖出</th><th>数量</th><th>盈亏额</th><th>盈亏率</th></tr></thead>
        <tbody>
          ${closed.map((t: any) => `
            <tr>
              <td>${escapeHtml(t.name)} ${escapeHtml(t.code)}</td>
              <td>${fmt2(t.buyPrice)}</td>
              <td>${fmt2(t.sellPrice)}</td>
              <td>${t.shares}</td>
              <td class="${pctClass(t.pnl)}">${fmt2(t.pnl)}</td>
              <td class="${pctClass(t.pnlPct)}">${fmt2(t.pnlPct)}%</td>
            </tr>`).join("")}
        </tbody>
      </table>` : `<div class="empty">还没有平仓交易。</div>`}
    </div>`;

  const points = acc.equityCurve || [];
  if (points.length > 1) drawEquityCurve(points);
}

function drawEquityCurve(points: { date: string; equity: number }[]): void {
  const canvas = document.getElementById("equity-canvas") as HTMLCanvasElement | null;
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const min = Math.min(...points.map((p) => p.equity));
  const max = Math.max(...points.map((p) => p.equity));
  const padX = 62;
  const padY = 24;
  const range = max - min || 1;
  const x = (i: number) => padX + (i / (points.length - 1)) * (w - padX * 2);
  const y = (v: number) => h - padY - ((v - min) / range) * (h - padY * 2);

  ctx.strokeStyle = "rgba(0,0,0,0.07)";
  ctx.fillStyle = "#9c9c9c";
  ctx.font = "11px sans-serif";
  for (let i = 0; i <= 4; i += 1) {
    const yy = padY + (i / 4) * (h - padY * 2);
    ctx.beginPath();
    ctx.moveTo(padX, yy);
    ctx.lineTo(w - padX, yy);
    ctx.stroke();
  }
  ctx.fillText(money(max), 8, padY + 4);
  ctx.fillText(money(min), 8, h - padY);
  ctx.fillText(points[0].date, padX, h - 6);
  ctx.fillText(points[points.length - 1].date, w - padX - 78, h - 6);

  const path = () => {
    ctx.beginPath();
    points.forEach((p, i) => {
      if (i === 0) ctx.moveTo(x(i), y(p.equity));
      else ctx.lineTo(x(i), y(p.equity));
    });
  };
  path();
  ctx.strokeStyle = "#5e6ad2";
  ctx.lineWidth = 1.6;
  ctx.stroke();

  const last = points[points.length - 1];
  ctx.beginPath();
  ctx.arc(x(points.length - 1), y(last.equity), 4, 0, Math.PI * 2);
  ctx.fillStyle = "#6e79d9";
  ctx.fill();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2;
  ctx.stroke();
}

function numInput(id: string, label: string, value: number, step = "0.01"): string {
  return `<div><label>${escapeHtml(label)}</label><input id="${id}" type="number" step="${step}" value="${value}" /></div>`;
}

function checkRow(id: string, label: string, checked: boolean): string {
  return `<div class="checkbox-row"><input id="${id}" type="checkbox" ${checked ? "checked" : ""} /><label for="${id}">${escapeHtml(label)}</label></div>`;
}

function renderSettings(): void {
  const c = state?.config;
  if (!c) return;
  const s = c.screen;
  const sl = c.sell;
  const f = c.fees;
  const n = c.notify;
  $("settings-content").innerHTML = `
    <div class="grid2">
      <div class="card">
        <h3>账户</h3>
        ${numInput("initialCapital", "初始资金（元，0 = 从零记账）", c.initialCapital, "1000")}
      </div>
      <div class="card">
        <h3>通知</h3>
        ${checkRow("notify-enabled", "启用系统通知", n.enabled)}
        ${checkRow("notify-sound", "通知带声音", n.sound)}
      </div>
    </div>
    <div class="card">
      <h3>选股参数（一夜持股法八步）</h3>
      <div class="form-grid">
        <div><label>开始时间</label><input id="timeStart" value="${escapeHtml(s.timeStart)}" /></div>
        <div><label>结束时间</label><input id="timeEnd" value="${escapeHtml(s.timeEnd)}" /></div>
        ${numInput("pctMin", "涨幅下限 %", s.pctMin)}
        ${numInput("pctMax", "涨幅上限 %", s.pctMax)}
        ${numInput("lbMin", "量比下限", s.lbMin)}
        ${numInput("hsMin", "换手下限 %", s.hsMin)}
        ${numInput("hsMax", "换手上限 %", s.hsMax)}
        ${numInput("floatMinYi", "流通市值下限（亿）", s.floatMinYi, "1")}
        ${numInput("floatMaxYi", "流通市值上限（亿）", s.floatMaxYi, "1")}
        ${numInput("limitUpDays", "涨停天数", s.limitUpDays, "1")}
        ${numInput("volRatioMin", "量能放大倍数", s.volRatioMin)}
        ${numInput("maxCandidates", "候选数量", s.maxCandidates, "1")}
        ${numInput("hotSectorTopN", "热点板块数量", s.hotSectorTopN, "1")}
      </div>
    </div>
    <div class="card">
      <h3>卖出纪律</h3>
      <div class="form-grid">
        ${numInput("takeProfitPct", "止盈 %", sl.takeProfitPct)}
        ${numInput("stopLossPct", "止损 %", sl.stopLossPct)}
        ${numInput("gapUpSellPct", "高开即卖 %", sl.gapUpSellPct)}
        <div><label>强制离场时间</label><input id="mustExitBy" value="${escapeHtml(sl.mustExitBy)}" /></div>
        ${numInput("monitorIntervalSec", "监控间隔（秒）", sl.monitorIntervalSec, "1")}
      </div>
    </div>
    <div class="card">
      <h3>费率</h3>
      <div class="form-grid">
        ${checkRow("fees-enabled", "启用手续费计算", f.enabled)}
        ${numInput("commissionPct", "佣金（万分之）", f.commissionPct)}
        ${numInput("minCommission", "最低佣金（元）", f.minCommission)}
        ${numInput("stampTaxPct", "印花税 %", f.stampTaxPct)}
      </div>
    </div>
    <div class="card">
      <h3>休市日（节假日）</h3>
      <div class="hint" style="margin-bottom:8px">每行一个日期，格式 YYYY-MM-DD；周末自动排除。</div>
      <textarea id="holidays" rows="8">${escapeHtml((c.holidays || []).join("\n"))}</textarea>
    </div>
    <div class="actions"><button id="btn-save-settings" class="primary">保存设置</button></div>
  `;
}

function renderAbout(): void {
  $("about-content").innerHTML = `
    <div class="list">
      <div class="row">
        <div class="row-main">
          <div class="row-title">Overnight Picker</div>
          <div class="row-sub">一夜持股法 · A 股尾盘选股与记录</div>
        </div>
        <div class="cell">v0.2.3</div>
      </div>
      <div class="row">
        <div class="row-main">
          <div class="row-title">GitHub</div>
          <div class="row-sub">github.com/somewan820/overnight-picker</div>
        </div>
        <div class="row-actions always">
          <button class="sm" onclick="window.open('https://github.com/somewan820/overnight-picker')">打开</button>
        </div>
      </div>
    </div>
    <div class="card">
      <h3>说明</h3>
      <p class="sub" style="line-height:1.8">数据全部保存在本机，不自动下单。</p>
      <p class="sub" style="line-height:1.8">选股与卖出建议仅供研究参考，不构成投资建议。</p>
    </div>
  `;
}

function numVal(id: string, fallback: number): number {
  const el = document.getElementById(id) as HTMLInputElement | null;
  const n = Number(el?.value);
  return Number.isFinite(n) ? n : fallback;
}

function saveSettings(): void {
  const patch = {
    initialCapital: numVal("initialCapital", 0),
    screen: {
      timeStart: (document.getElementById("timeStart") as HTMLInputElement)?.value || "14:30",
      timeEnd: (document.getElementById("timeEnd") as HTMLInputElement)?.value || "14:55",
      pctMin: numVal("pctMin", 3),
      pctMax: numVal("pctMax", 5),
      lbMin: numVal("lbMin", 1),
      hsMin: numVal("hsMin", 5),
      hsMax: numVal("hsMax", 10),
      floatMinYi: numVal("floatMinYi", 50),
      floatMaxYi: numVal("floatMaxYi", 200),
      limitUpDays: numVal("limitUpDays", 1),
      volRatioMin: numVal("volRatioMin", 1.1),
      maxCandidates: numVal("maxCandidates", 5),
      hotSectorTopN: numVal("hotSectorTopN", 20),
    },
    sell: {
      takeProfitPct: numVal("takeProfitPct", 3),
      stopLossPct: numVal("stopLossPct", 2),
      gapUpSellPct: numVal("gapUpSellPct", 2),
      mustExitBy: (document.getElementById("mustExitBy") as HTMLInputElement)?.value || "10:00",
      monitorIntervalSec: numVal("monitorIntervalSec", 30),
    },
    fees: {
      enabled: (document.getElementById("fees-enabled") as HTMLInputElement)?.checked || false,
      commissionPct: numVal("commissionPct", 0.025),
      minCommission: numVal("minCommission", 5),
      stampTaxPct: numVal("stampTaxPct", 0.05),
    },
    notify: {
      enabled: (document.getElementById("notify-enabled") as HTMLInputElement)?.checked ?? true,
      sound: (document.getElementById("notify-sound") as HTMLInputElement)?.checked ?? true,
    },
    holidays: ((document.getElementById("holidays") as HTMLTextAreaElement)?.value || "")
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean),
  };
  void api.updateConfig(patch).then((r: any) => toast(r.ok ? "设置已保存" : "保存失败", !r.ok));
}

function suggestShares(price: number): number {
  if (!state) return 0;
  const budget = Math.min(state.config.initialCapital * 0.05, Math.max(0, state.account.cash));
  const shares = Math.floor(budget / price / 100) * 100;
  return shares >= 100 ? shares : 0;
}

function updateSuggestionHint(priceEl: HTMLInputElement, sharesEl: HTMLInputElement): number {
  const hint = $("buy-suggest-hint");
  const price = Number(priceEl.value);
  if (!Number.isFinite(price) || price <= 0) {
    hint.innerHTML = "输入价格后给出建议股数";
    return 0;
  }
  if (!state || state.config.initialCapital <= 0) {
    hint.innerHTML = "初始资金为 0，不自动建议股数";
    return 0;
  }
  const shares = suggestShares(price);
  hint.innerHTML = shares > 0
    ? `按 5% 仓位建议 <b>${shares}</b> 股`
    : "现金不足以买入 100 股";
  if (shares > 0 && !sharesEl.value) sharesEl.value = String(shares);
  return shares;
}

function updateBuyPreview(codeEl: HTMLInputElement, nameEl: HTMLInputElement, priceEl: HTMLInputElement, sharesEl: HTMLInputElement): void {
  const price = Number(priceEl.value);
  const shares = Math.floor(Number(sharesEl.value));
  const amount = price * shares;
  const cash = state?.account?.cash ?? 0;
  $("buy-amount").textContent = money(Number.isFinite(amount) ? amount : 0);
  $("buy-cash").textContent = money(cash);
  const errEl = $("buy-error");
  let err = "";
  if (!/^\d{6}$/.test(codeEl.value.trim())) err = "请输入 6 位股票代码";
  else if (!nameEl.value.trim()) err = "请输入股票名称";
  else if (!Number.isFinite(price) || price <= 0) err = "请输入正确的买入价格";
  else if (!Number.isFinite(shares) || shares <= 0) err = "请输入买入数量";
  else if (shares % 100 !== 0) err = "A 股买入数量须为 100 的整数倍";
  errEl.textContent = err;
  const btn = $("btn-confirm-buy") as HTMLButtonElement;
  btn.disabled = Boolean(err);
}

async function lookupNow(code: string): Promise<void> {
  if (!/^\d{6}$/.test(code)) return;
  const st = $("lookup-status");
  st.textContent = "查询中…";
  st.className = "field-hint";
  const r = await api.lookupStock(code);
  if (!r.ok) {
    st.textContent = r.error || "查询失败";
    st.classList.add("error");
    return;
  }
  if (!manualName) ($("buy-name") as HTMLInputElement).value = r.stock!.name;
  if (!manualPrice) ($("buy-price") as HTMLInputElement).value = fmt2(r.stock!.price);
  st.textContent = `✓ ${r.stock!.name} 现价 ${fmt2(r.stock!.price)}`;
  st.classList.add("ok");
  const priceEl = $("buy-price") as HTMLInputElement;
  const sharesEl = $("buy-shares") as HTMLInputElement;
  updateSuggestionHint(priceEl, sharesEl);
  updateBuyPreview($("buy-code") as HTMLInputElement, $("buy-name") as HTMLInputElement, priceEl, sharesEl);
}

function scheduleLookup(code: string): void {
  window.clearTimeout(lookupTimer);
  const st = $("lookup-status");
  if (!/^\d{6}$/.test(code)) {
    st.textContent = "";
    st.className = "field-hint";
    return;
  }
  st.textContent = "查询中…";
  st.className = "field-hint";
  lookupTimer = window.setTimeout(() => void lookupNow(code), 320);
}

function openBuyModal(prefill?: { code?: string; name?: string; price?: string | number }): void {
  const now = cnNowParts();
  openModal(`
    <div class="modal-card">
      <div class="modal-head">
        <h2>记录买入</h2>
        <button class="icon-btn" data-close>×</button>
      </div>
      <div class="modal-body">
        <div class="form-grid">
          <div><label>股票代码</label><input id="buy-code" placeholder="6 位代码，如 000712" autocomplete="off" /><span id="lookup-status" class="field-hint"></span></div>
          <div><label>股票名称</label><input id="buy-name" placeholder="输入代码自动带出" autocomplete="off" /></div>
          <div><label>买入价格</label><input id="buy-price" type="number" step="0.01" min="0.01" placeholder="0.00" /></div>
          <div><label>数量（股）</label><input id="buy-shares" type="number" min="100" step="100" placeholder="100 的整数倍" /></div>
          <div><label>日期</label><input id="buy-date" value="${now.date}" /></div>
          <div><label>时间</label><input id="buy-time" value="${now.time}" /></div>
        </div>
        <div class="actions" style="margin-top:6px">
          <button id="btn-use-suggest" class="chip">用建议股数</button>
          <span id="buy-suggest-hint" class="field-hint" style="margin:0">输入价格后给出建议股数</span>
        </div>
        <div class="buy-preview">
          <span>买入金额 <b id="buy-amount">0.00</b> 元</span>
          <span>现金余额 <b id="buy-cash">0.00</b> 元</span>
        </div>
        <span id="buy-error" class="inline-error"></span>
      </div>
      <div class="modal-foot">
        <button class="ghost" data-close>取消</button>
        <button id="btn-confirm-buy" class="primary" disabled>确认买入</button>
      </div>
    </div>`);

  const codeEl = $("buy-code") as HTMLInputElement;
  const nameEl = $("buy-name") as HTMLInputElement;
  const priceEl = $("buy-price") as HTMLInputElement;
  const sharesEl = $("buy-shares") as HTMLInputElement;

  if (prefill?.code) {
    codeEl.value = prefill.code;
    if (prefill.name) nameEl.value = prefill.name;
    if (prefill.price) priceEl.value = fmt2(Number(prefill.price));
    void lookupNow(prefill.code);
  }

  codeEl.addEventListener("input", () => {
    manualName = false;
    manualPrice = false;
    scheduleLookup(codeEl.value);
    updateBuyPreview(codeEl, nameEl, priceEl, sharesEl);
  });
  codeEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      window.clearTimeout(lookupTimer);
      void lookupNow(codeEl.value);
    }
  });
  nameEl.addEventListener("input", () => {
    manualName = true;
    updateBuyPreview(codeEl, nameEl, priceEl, sharesEl);
  });
  priceEl.addEventListener("input", () => {
    manualPrice = true;
    updateSuggestionHint(priceEl, sharesEl);
    updateBuyPreview(codeEl, nameEl, priceEl, sharesEl);
  });
  sharesEl.addEventListener("input", () => updateBuyPreview(codeEl, nameEl, priceEl, sharesEl));
  ($("btn-use-suggest") as HTMLButtonElement).addEventListener("click", () => {
    const s = updateSuggestionHint(priceEl, sharesEl);
    if (s > 0) updateBuyPreview(codeEl, nameEl, priceEl, sharesEl);
  });
  ($("btn-confirm-buy") as HTMLButtonElement).addEventListener("click", async () => {
    const r = await api.recordBuy({
      code: codeEl.value.trim(),
      name: nameEl.value.trim(),
      shares: sharesEl.value,
      buyPrice: priceEl.value,
      buyDate: ($("buy-date") as HTMLInputElement).value,
      buyTime: ($("buy-time") as HTMLInputElement).value,
    });
    if (!r.ok) {
      $("buy-error").textContent = r.error || "买入失败";
      toast(r.error || "买入失败", true);
      return;
    }
    const t = r.trade;
    const amount = t.shares * t.buyPrice + (t.buyFee || 0);
    openModal(`
      <div class="modal-card">
        <div class="success-view">
          <div class="success-icon">✓</div>
          <h2>买入已记录</h2>
          <p>${escapeHtml(t.name)}（${escapeHtml(t.code)}）${t.shares} 股 @ ${fmt2(t.buyPrice)}</p>
          <p class="amount">买入金额 ${money(amount)} 元</p>
          <div class="actions" style="justify-content:center;margin-top:20px">
            <button id="btn-again" class="ghost">再买一笔</button>
            <button id="btn-go-positions" class="primary">去持仓查看</button>
          </div>
        </div>
      </div>`);
    ($("btn-again") as HTMLButtonElement).addEventListener("click", () => openBuyModal());
    ($("btn-go-positions") as HTMLButtonElement).addEventListener("click", () => {
      closeModal();
      switchTab("positions");
    });
  });
}

function bindEvents(): void {
  document.querySelectorAll(".tab").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.getAttribute("data-tab") || "screen"));
  });

  const runScreen = () => {
    toast("开始选股，全市场拉取约需 1 分钟…");
    void api.runScreen().then((r: any) => toast(r?.ok ? "选股完成" : `选股失败：${r?.error || ""}`, !r?.ok));
  };
  const refresh = () => {
    void api.refreshQuotes().then(() => toast("行情已刷新"));
  };

  $("btn-screen").addEventListener("click", runScreen);
  $("header-screen").addEventListener("click", runScreen);
  $("btn-recheck").addEventListener("click", () => {
    void api.recheck().then((r: any) => toast(r?.ok ? "复核完成" : `复核失败：${r?.error || ""}`, !r?.ok));
  });
  $("btn-refresh").addEventListener("click", refresh);
  $("header-refresh").addEventListener("click", refresh);
  $("header-buy").addEventListener("click", () => openBuyModal());
  $("buy-form").addEventListener("click", (ev) => {
    if ((ev.target as HTMLElement).closest("#btn-quick-buy")) openBuyModal();
  });

  $("screen-content").addEventListener("click", (ev) => {
    const btn = (ev.target as HTMLElement).closest(".buy-from-candidate");
    if (!btn) return;
    openBuyModal({
      code: btn.getAttribute("data-code") || "",
      name: btn.getAttribute("data-name") || "",
      price: btn.getAttribute("data-price") || "",
    });
  });

  $("positions-content").addEventListener("click", (ev) => {
    const openBtn = (ev.target as HTMLElement).closest(".btn-open-sell");
    const confirmBtn = (ev.target as HTMLElement).closest(".btn-confirm-sell");
    const chip = (ev.target as HTMLElement).closest(".sell-chip");
    if (openBtn) {
      const form = openBtn.closest(".card")?.querySelector(".sell-form");
      form?.classList.toggle("hidden");
      return;
    }
    if (chip) {
      const card = chip.closest(".card");
      const priceInput = card?.querySelector(".sell-price") as HTMLInputElement | null;
      if (priceInput) {
        priceInput.value = chip.getAttribute("data-price") || "";
        priceInput.dispatchEvent(new Event("input"));
      }
      return;
    }
    if (confirmBtn) {
      const card = confirmBtn.closest(".card");
      const tradeId = confirmBtn.getAttribute("data-trade") || "";
      const input = {
        sellPrice: (card?.querySelector(".sell-price") as HTMLInputElement).value,
        sellDate: (card?.querySelector(".sell-date") as HTMLInputElement).value,
        sellTime: (card?.querySelector(".sell-time") as HTMLInputElement).value,
      };
      void api.recordSell(tradeId, input).then((r: any) => {
        if (r.ok) toast("卖出已记录");
        else toast(r.error || "卖出失败", true);
      });
    }
  });

  $("settings-content").addEventListener("click", (ev) => {
    if ((ev.target as HTMLElement).closest("#btn-save-settings")) saveSettings();
  });

  modalRoot().addEventListener("click", (ev) => {
    if (ev.target === modalRoot()) closeModal();
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && !modalRoot().classList.contains("hidden")) closeModal();
  });
}

function renderAll(): void {
  renderHeader();
  renderScreen();
  renderPositions();
  renderStats();
  renderSettings();
  renderAbout();
}

api.onState((next: any) => {
  state = next as PickerState;
  renderAll();
});

void api.getState().then((s: any) => {
  state = s as PickerState;
  bindEvents();
  renderAll();
});
