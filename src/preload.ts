import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("picker", {
  getState: () => ipcRenderer.invoke("state:get"),
  runScreen: () => ipcRenderer.invoke("screen:run"),
  recheck: () => ipcRenderer.invoke("screen:recheck"),
  refreshQuotes: () => ipcRenderer.invoke("quote:refresh"),
  lookupStock: (code: string) => ipcRenderer.invoke("stock:lookup", code),
  recordBuy: (input: unknown) => ipcRenderer.invoke("trade:buy", input),
  recordSell: (tradeId: string, input: unknown) =>
    ipcRenderer.invoke("trade:sell", { tradeId, ...(input as object) }),
  updateConfig: (patch: unknown) => ipcRenderer.invoke("config:update", patch),
  onState: (callback: (state: unknown) => void) => {
    ipcRenderer.on("state:changed", (_event, state) => callback(state));
  },
});
