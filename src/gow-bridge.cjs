'use strict';
// Main-process side of the Guilds of WoW integration. The API key never reaches the
// renderer after configuration: it is encrypted with the OS keychain (safeStorage).
const fs = require('node:fs');
const path = require('node:path');
const { safeStorage } = require('electron');
const { fetchCalendar, fetchRoster, localDate } = require('./gow-api.cjs');

const AUTO_SYNC_MS = 15 * 60 * 1000;
const MIN_SYNC_GAP_MS = 60 * 1000;
// The guild roster changes rarely: one extra request at most once an hour.
const ROSTER_REFRESH_MS = 60 * 60 * 1000;
const REQUEST_GAP_MS = 12000;

function installGoWBridge({ app, ipcMain, getWindow }) {
  const configPath = path.join(app.getPath('userData'), 'guilds-of-wow.json');
  let key = null;
  let latest = null;
  let error = null;
  let busy = false;
  let lastAttempt = 0;
  let nextAllowedAt = 0;
  let offset = 0;
  let updatedAt = null;
  let roster = null;
  let rosterAt = 0;

  try {
    if (safeStorage.isEncryptionAvailable()) {
      const stored = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      if (stored?.encrypted) key = safeStorage.decryptString(Buffer.from(stored.encrypted, 'base64'));
    }
  } catch { /* First run or unavailable keychain: the user can configure the key again. */ }

  const waitSeconds = () => Math.max(0, Math.ceil((Math.max(nextAllowedAt, lastAttempt + MIN_SYNC_GAP_MS) - Date.now()) / 1000));
  const status = () => ({
    configured: !!key, busy, calendar: latest, roster, error, updatedAt,
    retryAfterSeconds: Math.max(0, Math.ceil((nextAllowedAt - Date.now()) / 1000)),
  });
  function send(message) {
    const window = getWindow();
    if (window && !window.isDestroyed()) window.webContents.send('warcouncil:gow-update', message);
  }

  async function sync() {
    if (!key) return { ...status(), error: 'Collega prima la chiave API di Guilds of WoW.' };
    if (busy) return { ...status(), busy: true };
    if (Date.now() < nextAllowedAt || Date.now() - lastAttempt < MIN_SYNC_GAP_MS) {
      return { ...status(), cooldown: true, retryAfterSeconds: waitSeconds() };
    }
    busy = true;
    lastAttempt = Date.now();
    send(status());
    try {
      if (!roster || Date.now() - rosterAt >= ROSTER_REFRESH_MS) {
        roster = await fetchRoster(key);
        rosterAt = Date.now();
        send(status());
        await new Promise(resolve => setTimeout(resolve, REQUEST_GAP_MS));
      }
      const data = await fetchCalendar(key, { offset, today: localDate() });
      offset += data.loadedEvents;
      latest = data;
      error = null;
      updatedAt = new Date().toISOString();
    } catch (failure) {
      // Never hammer an API that told us to slow down.
      if (failure.code === 'GOW_RATE_LIMIT') nextAllowedAt = Date.now() + Math.max(90000, failure.retryAfterMs || 0);
      error = failure?.message || 'Errore Guilds of WoW.';
    } finally {
      busy = false;
    }
    send(status());
    return error ? { ...status(), failed: true } : status();
  }

  ipcMain.handle('warcouncil:gow-configure', async (_event, apiKey) => {
    if (typeof apiKey !== 'string' || apiKey.trim().length < 12 || apiKey.length > 2048) throw new Error('Chiave API non valida.');
    if (!safeStorage.isEncryptionAvailable()) throw new Error('Protezione credenziali del sistema non disponibile: impossibile salvare la chiave in sicurezza.');
    key = apiKey.trim();
    latest = null;
    roster = null;
    rosterAt = 0;
    error = null;
    offset = 0;
    lastAttempt = 0;
    // Keep an active 429 cooldown even if the same key is entered again.
    if (Date.now() >= nextAllowedAt) nextAllowedAt = 0;
    fs.writeFileSync(configPath, JSON.stringify({ encrypted: safeStorage.encryptString(key).toString('base64') }), { mode: 0o600 });
    send(status());
    return { configured: true };
  });
  ipcMain.handle('warcouncil:gow-sync', async () => sync());
  ipcMain.handle('warcouncil:gow-status', async () => status());

  const timer = setInterval(() => { if (key) void sync(); }, AUTO_SYNC_MS);
  timer.unref();
  return {
    attachWindow(window) { window.webContents.once('did-finish-load', () => { if (key) void sync(); }); },
    close() { clearInterval(timer); },
  };
}

module.exports = { installGoWBridge };
