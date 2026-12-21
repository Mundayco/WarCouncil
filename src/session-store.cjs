'use strict';
// Keeps the Supabase login across restarts. Only the refresh token is stored
// (never the password), encrypted with the OS keychain like the GoW key.
const fs = require('node:fs');
const path = require('node:path');
const { safeStorage } = require('electron');

function installSessionStore({ app, ipcMain }) {
  const file = path.join(app.getPath('userData'), 'supabase-session.json');
  const valid = value => typeof value === 'string' && value.length > 0 && value.length <= 4096;

  ipcMain.handle('warcouncil:session-load', async () => {
    try {
      if (!safeStorage.isEncryptionAvailable()) return null;
      const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
      const data = JSON.parse(safeStorage.decryptString(Buffer.from(stored.encrypted, 'base64')));
      return valid(data?.url) && valid(data?.refresh) ? { url: data.url, refresh: data.refresh } : null;
    } catch {
      return null;
    }
  });
  ipcMain.handle('warcouncil:session-save', async (_event, data) => {
    if (!valid(data?.url) || !valid(data?.refresh)) throw new Error('Sessione non valida.');
    if (!safeStorage.isEncryptionAvailable()) return false;
    const encrypted = safeStorage.encryptString(JSON.stringify({ url: data.url, refresh: data.refresh })).toString('base64');
    fs.writeFileSync(file, JSON.stringify({ encrypted }), { mode: 0o600 });
    return true;
  });
  ipcMain.handle('warcouncil:session-clear', async () => {
    fs.rmSync(file, { force: true });
    return true;
  });
}

module.exports = { installSessionStore };
