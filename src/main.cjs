const path = require('node:path');
const { app, BrowserWindow, Menu, session, dialog, ipcMain } = require('electron');
const { installGoWBridge } = require('./gow-bridge.cjs');
const { installSessionStore } = require('./session-store.cjs');
let gowBridge;

function createWindow() {
  const window = new BrowserWindow({
    width: 1500,
    height: 900,
    minWidth: 980,
    minHeight: 650,
    backgroundColor: '#0c1118',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  window.setMenuBarVisibility(false);
  gowBridge.attachWindow(window);
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  return window.loadFile(path.join(__dirname, 'index.html'));
}

function openWindow() {
  createWindow().catch(error => {
    console.error('Impossibile aprire WarCouncil:', error);
    app.exit(1);
  });
}

app.whenReady().then(() => {
  installSessionStore({ app, ipcMain });
  gowBridge = installGoWBridge({ app, ipcMain, getWindow: () => BrowserWindow.getAllWindows()[0] });
  Menu.setApplicationMenu(null);
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  openWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) openWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
