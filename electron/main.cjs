'use strict';
/**
 * حضور — Electron main process.
 * Owns the window, the SQLite file, the file dialogs and the single RPC channel.
 */
const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const dbModule = require('./db.cjs');
const { createRpc } = require('./rpc.cjs');

/* Demo/screenshot clock: HUDOOR_FAKE_NOW=HH:MM pins "now" to that time today,
   in the main process and (through the preload) in the window too. */
if (process.env.HUDOOR_FAKE_NOW) {
  const [fh, fm] = process.env.HUDOOR_FAKE_NOW.split(':').map(Number);
  const real = new Date();
  const target = new Date(real.getFullYear(), real.getMonth(), real.getDate(), fh, fm, 0);
  process.env.HUDOOR_FAKE_OFFSET = String(target.getTime() - real.getTime());
  const OFFSET = Number(process.env.HUDOOR_FAKE_OFFSET);
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...a) { if (a.length === 0) super(RealDate.now() + OFFSET); else super(...a); }
    static now() { return RealDate.now() + OFFSET; }
  }
  global.Date = FakeDate;
}

app.disableHardwareAcceleration();
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('disable-gpu');
  app.commandLine.appendSwitch('disable-gpu-compositing');
  app.commandLine.appendSwitch('in-process-gpu');
}

let mainWindow = null;
let db = null;
let call = null;

function dataDir() {
  return process.env.HUDOOR_DATA_DIR || app.getPath('userData');
}

function dbPath() {
  return path.join(dataDir(), 'hudoor.db');
}

function bootDatabase() {
  db = dbModule.open(dbPath());
  call = createRpc(db);
  // a fresh demo install can come pre-filled: HUDOOR_SEED=1 npm start
  if (process.env.HUDOOR_SEED === '1') call('demo.seed');
}

function createWindow() {
  const isE2E = !!process.env.HUDOOR_E2E;
  mainWindow = new BrowserWindow({
    width: isE2E ? 1440 : 1360,
    height: isE2E ? 900 : 860,
    minWidth: 1120,
    minHeight: 720,
    show: isE2E,
    backgroundColor: '#F5F2EC',
    title: 'حضور — إدارة الاستقبال',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  });

  Menu.setApplicationMenu(null);
  mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  if (isE2E) {
    require('../scripts/e2e-driver.cjs')(mainWindow, app);
  }
}

ipcMain.handle('hudoor:call', async (_event, method, payload) => {
  try {
    const data = call(method, payload);
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: err.userMessage || err.message || 'حصل خطأ غير متوقع' };
  }
});

ipcMain.handle('hudoor:export-backup', async () => {
  const payload = call('backup.export');
  const stamp = payload.exported_at.replace(/[:T]/g, '-').slice(0, 16);
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'تصدير نسخة من البيانات',
    defaultPath: path.join(app.getPath('documents'), `hudoor-backup-${stamp}.json`),
    filters: [{ name: 'نسخة حضور (JSON)', extensions: ['json'] }],
  });
  if (canceled || !filePath) return { ok: true, data: { canceled: true } };
  fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8');
  return { ok: true, data: { canceled: false, path: filePath } };
});

ipcMain.handle('hudoor:import-backup', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: 'استيراد نسخة',
    properties: ['openFile'],
    filters: [{ name: 'نسخة حضور (JSON)', extensions: ['json'] }],
  });
  if (canceled || !filePaths?.length) return { ok: true, data: { canceled: true } };
  try {
    const payload = JSON.parse(fs.readFileSync(filePaths[0], 'utf8'));
    const result = call('backup.apply', { payload });
    return { ok: true, data: { canceled: false, path: filePaths[0], ...result } };
  } catch (err) {
    return { ok: false, error: err.userMessage || err.message };
  }
});

ipcMain.handle('hudoor:export-csv', async (_event, payload) => {
  const filename = String(payload && payload.filename ? payload.filename : 'hudoor-report.csv').replace(/[^\w.\-]+/g, '-');
  const content = String(payload && payload.content ? payload.content : '');
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'تصدير التقرير (CSV)',
    defaultPath: path.join(app.getPath('documents'), filename),
    filters: [{ name: 'CSV — يفتح على Excel', extensions: ['csv'] }],
  });
  if (canceled || !filePath) return { ok: true, data: { canceled: true } };
  fs.writeFileSync(filePath, content, 'utf8');
  return { ok: true, data: { canceled: false, path: filePath } };
});

ipcMain.handle('hudoor:open-data-folder', async () => {
  await shell.openPath(dataDir());
  return { ok: true, data: { path: dataDir() } };
});

ipcMain.handle('hudoor:print', async () => {
  mainWindow.webContents.print({ silent: false, printBackground: true });
  return { ok: true, data: { ok: true } };
});

app.whenReady().then(() => {
  try {
    bootDatabase();
  } catch (err) {
    dialog.showErrorBox('مش قادر يفتح قاعدة البيانات', String(err && err.message ? err.message : err));
    app.quit();
    return;
  }
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (db) {
    try { db.pragma('wal_checkpoint(TRUNCATE)'); db.close(); } catch (_) { /* ignore */ }
  }
  if (process.platform !== 'darwin') app.quit();
});
