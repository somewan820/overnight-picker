import { app, BrowserWindow, ipcMain, Menu, nativeImage, Notification, Tray } from "electron";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import * as path from "node:path";

import * as config from "./core/config";
import type { AppConfig } from "./core/config";
import * as market from "./core/market";
import * as screener from "./core/screener";
import type { Candidate, ScreenResult } from "./core/screener";
import * as sell from "./core/sell";
import type { SellAdvice, SellPlan } from "./core/sell";
import * as account from "./core/account";
import type { Account, Trade } from "./core/account";
import * as notify from "./core/notify";

const APP_NAME = "Overnight Picker";
const DEV = process.env.PICKER_DEV === "1";
const BASE = DEV ? path.resolve(__dirname, "..") : app.getPath("userData");
const DECISIONS_PATH = path.join(BASE, "decisions.json");
const ICON_PATH = path.join(__dirname, "assets", "icon.png");
const SCREENSHOT_PATH = process.env.PICKER_SCREENSHOT || "";

app.setName(APP_NAME);
process.title = APP_NAME;

interface AppState {
  config: AppConfig;
  account: Account;
  lastScreen: ScreenResult | null;
  finalCandidates: Candidate[];
  lastAdvices: SellAdvice[];
  lastRefresh: string;
  refreshing: boolean;
  screenPhase: string;
  errors: string[];
}

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let state: AppState;

function ensureBaseDir(): void {
  mkdirSync(BASE, { recursive: true });
}

function loadDecisions(): ScreenResult[] {
  if (!existsSync(DECISIONS_PATH)) return [];
  try {
    const data = JSON.parse(readFileSync(DECISIONS_PATH, "utf-8"));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function saveDecisions(decisions: ScreenResult[]): void {
  writeFileSync(DECISIONS_PATH, JSON.stringify(decisions, null, 2), "utf-8");
}

function decisions(): ScreenResult[] {
  return loadDecisions();
}

function persistDecisions(next: ScreenResult): void {
  const list = decisions();
  const idx = list.findIndex((d) => d.date === next.date);
  if (idx >= 0) list[idx] = next;
  else list.push(next);
  saveDecisions(list.slice(-90));
}

function broadcast(): void {
  if (!win || win.isDestroyed()) return;
  win.webContents.send("state:changed", serializeState());
}

function serializeState(): AppState {
  return {
    ...state,
    account: state.account,
    config: state.config,
  };
}

function sendNotification(title: string, body: string): void {
  if (!state.config.notify.enabled) return;
  try {
    const n = new Notification({
      title,
      body,
      silent: !state.config.notify.sound,
      icon: existsSync(ICON_PATH) ? ICON_PATH : undefined,
    });
    n.on("click", () => showWindow());
    n.show();
  } catch (err) {
    console.error("notification failed:", err);
  }
}

function showWindow(): void {
  if (!win || win.isDestroyed()) return;
  win.show();
  win.focus();
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 960,
    minHeight: 640,
    title: APP_NAME,
    backgroundColor: "#ffffff",
    titleBarStyle: "hiddenInset",
    trafficLightPosition: { x: 12, y: 14 },
    icon: existsSync(ICON_PATH) ? ICON_PATH : undefined,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  win.loadFile(path.join(__dirname, "index.html"));
  if (SCREENSHOT_PATH) {
    win.webContents.once("did-finish-load", () => {
      setTimeout(() => {
        void (async () => {
          try {
            win?.show();
            win?.focus();
            for (let i = 0; i < 50; i += 1) {
              const ready = await win!.webContents.executeJavaScript(
                `document.getElementById("screen-content")?.children.length > 0`
              );
              if (ready) break;
              await new Promise((r) => setTimeout(r, 200));
            }
            await new Promise((r) => setTimeout(r, 500));
            const image = await win!.webContents.capturePage();
            writeFileSync(SCREENSHOT_PATH, image.toPNG());
            console.log("screenshot written:", SCREENSHOT_PATH);
          } catch (err) {
            console.error("screenshot failed:", err);
          } finally {
            app.quit();
          }
        })();
      }, 1200);
    });
  }
}

function createTray(): void {
  if (!existsSync(ICON_PATH)) return;
  const image = nativeImage.createFromPath(ICON_PATH);
  tray = new Tray(image.resize({ width: 18, height: 18 }));
  tray.setToolTip(APP_NAME);
  const menu = Menu.buildFromTemplate([
    { label: "打开主窗口", click: showWindow },
    { label: "立即选股", click: () => void runScreenNow() },
    { label: "刷新持仓行情", click: () => void monitorSellNow() },
    { type: "separator" },
    { label: "退出", click: () => app.quit() },
  ]);
  tray.setContextMenu(menu);
  tray.on("click", showWindow);
}

function todayDecision(): ScreenResult | null {
  const d = decisions().find((x) => x.date === market.cnNow().date);
  return d || null;
}

async function runScreenNow(): Promise<{ ok: boolean; error?: string }> {
  if (state.refreshing) return { ok: false, error: "正在执行中" };
  state.refreshing = true;
  state.errors = [];
  broadcast();
  try {
    const result = await screener.runScreen(state.config.screen, (phase) => {
      state.screenPhase = phase;
      broadcast();
    });
    state.lastScreen = result;
    if (result.candidates.length > 0) {
      state.screenPhase = "recheck";
      broadcast();
      result.finalCandidates = await screener.recheckCandidates(result.candidates, state.config.screen);
    } else {
      result.finalCandidates = [];
    }
    persistDecisions(result);
    const msg = notify.screenSummary(result);
    sendNotification(msg.title, msg.body);
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    state.errors.push(message);
    sendNotification("选股失败", `数据获取失败：${message}`);
    return { ok: false, error: message };
  } finally {
    state.refreshing = false;
    state.screenPhase = state.lastScreen?.environmentOk ? "done" : "idle";
    state.lastRefresh = market.cnNow().time;
    broadcast();
  }
}

async function recheckScreen(): Promise<{ ok: boolean; error?: string }> {
  const result = todayDecision() || state.lastScreen;
  if (!result || result.candidates.length === 0) return { ok: true };
  try {
    state.screenPhase = "recheck";
    broadcast();
    result.finalCandidates = await screener.recheckCandidates(result.candidates, state.config.screen);
    state.lastScreen = result;
    persistDecisions(result);
    const msg = notify.screenSummary(result);
    sendNotification("尾盘复核", msg.body);
    state.screenPhase = "done";
    broadcast();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function sellPlans(): Record<string, SellPlan> {
  const out: Record<string, SellPlan> = {};
  for (const t of state.account.openTrades) {
    out[t.id] = sell.buildSellPlan(t.buyPrice, state.config.sell);
  }
  return out;
}

async function monitorSellNow(): Promise<SellAdvice[]> {
  const open = state.account.openTrades;
  if (open.length === 0) {
    state.lastAdvices = [];
    broadcast();
    return [];
  }
  const now = market.cnNow();
  try {
    const quotes = await market.fetchTencentQuotes(open.map((t) => t.code));
    const advices: SellAdvice[] = [];
    for (const t of open) {
      const q = quotes.find((x) => x.code === t.code);
      if (!q) continue;
      let aboveVwap: boolean | null = null;
      try {
        const m = await market.fetchMinute(t.code);
        aboveVwap = m.aboveVwap;
      } catch {
        aboveVwap = null;
      }
      advices.push(sell.evaluateSell(t, q, aboveVwap, now.time, state.config.sell, now.date));
    }
    state.lastAdvices = advices;
    state.lastRefresh = now.time;
    broadcast();
    return advices;
  } catch (err) {
    state.errors.push(err instanceof Error ? err.message : String(err));
    broadcast();
    return state.lastAdvices;
  }
}

const fired: Record<string, string> = {};

function tick(): void {
  const now = market.cnNow();
  const dateKey = now.date;
  if (!market.isTradingDay(dateKey, state.config.holidays)) return;

  const fire = (key: string, fn: () => void | Promise<void>): void => {
    const id = `${dateKey}:${key}`;
    if (fired[id]) return;
    fired[id] = "1";
    void fn();
  };

  if (now.minutes === 14 * 60 + 25) {
    fire("pre", () => sendNotification("即将选股", "14:30 将自动执行一夜持股法八步选股。"));
  }
  if (now.minutes === 14 * 60 + 30) {
    fire("screen", () => void runScreenNow());
  }
  if (now.minutes === 14 * 60 + 50) {
    fire("recheck", () => void recheckScreen());
  }
  if (now.minutes === 9 * 60 + 15 && state.account.openTrades.length > 0) {
    fire("plan", () => {
      for (const t of state.account.openTrades) {
        if (t.buyDate && now.date <= t.buyDate) continue;
        const msg = notify.sellPlanMessage(t, sell.buildSellPlan(t.buyPrice, state.config.sell));
        sendNotification(msg.title, msg.body);
      }
    });
  }
  if (
    now.minutes >= 9 * 60 + 30 &&
    now.minutes < 10 * 60 &&
    state.account.openTrades.length > 0 &&
    (now.minutes - (9 * 60 + 30)) % Math.max(1, Math.floor(state.config.sell.monitorIntervalSec / 60)) === 0
  ) {
    void monitorSellNow();
  }
  if (now.minutes === 10 * 60 && state.account.openTrades.length > 0) {
    fire("exit", () => {
      void monitorSellNow().then((advices) => {
        const critical = advices.filter((a) => a.state === "must_exit" || a.state === "stop_loss");
        for (const a of critical) {
          const msg = notify.adviceMessage(a);
          sendNotification(msg.title, msg.body);
        }
      });
    });
  }
  if (now.minutes === 15 * 60 + 5) {
    fire("snapshot", () => {
      void (async () => {
        if (state.account.openTrades.length === 0) {
          account.snapshotEquity(state.account, now.date);
        } else {
          try {
            const quotes = await market.fetchTencentQuotes(state.account.openTrades.map((t) => t.code));
            const prices: Record<string, number> = {};
            for (const q of quotes) prices[q.code] = q.price;
            account.snapshotEquity(state.account, now.date, prices);
          } catch {
            account.snapshotEquity(state.account, now.date);
          }
        }
        account.saveAccount(BASE, state.account);
        broadcast();
      })();
    });
  }
}

function registerIpc(): void {
  ipcMain.handle("state:get", () => serializeState());
  ipcMain.handle("screen:run", () => runScreenNow());
  ipcMain.handle("screen:recheck", () => recheckScreen());
  ipcMain.handle("quote:refresh", () => monitorSellNow());
  ipcMain.handle("stock:lookup", async (_event, code: unknown) => {
    const c = String(code || "").trim();
    if (!/^\d{6}$/.test(c)) return { ok: false, error: "请输入 6 位股票代码" };
    try {
      const quotes = await market.fetchTencentQuotes([c]);
      const q = quotes[0];
      if (!q) return { ok: false, error: "未找到该股票" };
      return {
        ok: true,
        stock: { code: q.code, name: q.name, price: q.price, pct: q.pct },
      };
    } catch (err) {
      return { ok: false, error: `行情获取失败：${err instanceof Error ? err.message : String(err)}` };
    }
  });

  ipcMain.handle("trade:buy", (_event, input: unknown) => {
    const i = (input || {}) as any;
    const now = market.cnNow();
    const result = account.recordBuy(
      state.account,
      {
        code: String(i.code || ""),
        name: String(i.name || ""),
        shares: Number(i.shares),
        buyPrice: Number(i.buyPrice),
        buyDate: String(i.buyDate || now.date),
        buyTime: String(i.buyTime || now.time),
      },
      state.config.fees
    );
    if (result.error) return { ok: false, error: result.error };
    account.saveAccount(BASE, state.account);
    broadcast();
    return { ok: true, trade: result.trade };
  });

  ipcMain.handle("trade:sell", (_event, input: unknown) => {
    const i = (input || {}) as any;
    const now = market.cnNow();
    const result = account.recordSell(
      state.account,
      String(i.tradeId || ""),
      {
        sellPrice: Number(i.sellPrice),
        sellDate: String(i.sellDate || now.date),
        sellTime: String(i.sellTime || now.time),
      },
      state.config.fees
    );
    if (result.error) return { ok: false, error: result.error };
    account.saveAccount(BASE, state.account);
    broadcast();
    return { ok: true, trade: result.trade };
  });

  ipcMain.handle("config:update", (_event, patch: unknown) => {
    const merged = { ...state.config, ...((patch || {}) as Partial<AppConfig>) };
    state.config = config.normalizeConfig(merged);
    config.saveConfig(BASE, state.config);
    broadcast();
    return { ok: true, config: state.config };
  });
}

app.whenReady().then(() => {
  ensureBaseDir();
  state = {
    config: config.loadConfig(BASE),
    account: account.loadAccount(BASE),
    lastScreen: todayDecision(),
    finalCandidates: todayDecision()?.finalCandidates || [],
    lastAdvices: [],
    lastRefresh: "",
    refreshing: false,
    screenPhase: "idle",
    errors: [],
  };
  registerIpc();
  createWindow();
  createTray();
  setInterval(tick, 20 * 1000);
  tick();
});

app.on("activate", () => {
  if (win) showWindow();
  else createWindow();
});

app.on("window-all-closed", () => {
  app.quit();
});
