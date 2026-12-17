const { contextBridge } = require("electron");

const startedAt = Number(process.argv.find((a) => a.startsWith("--started-at="))?.split("=")[1]);
contextBridge.exposeInMainWorld("appInfo", { startedAt: startedAt || undefined });
