/** Corner Shop's main process: one window with the web pages in it. InsightFlow runs in the window, not here. */
const { app, BrowserWindow } = require("electron");
const path = require("node:path");

app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: 480,
    height: 860,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      // Optional: tells the window when the app was started, so InsightFlow can measure the whole start.
      additionalArguments: [`--started-at=${process.getCreationTime() ?? ""}`],
    },
  });
  win.loadFile(path.join(__dirname, "../www/index.html"));
});
app.on("window-all-closed", () => app.quit());
