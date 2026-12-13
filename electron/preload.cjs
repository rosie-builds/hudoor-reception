'use strict';
const { contextBridge, ipcRenderer, webFrame } = require('electron');

if (process.env.HUDOOR_FAKE_OFFSET) {
  webFrame.executeJavaScript(`(() => {
    const OFFSET = ${Number(process.env.HUDOOR_FAKE_OFFSET)};
    const RealDate = Date;
    class FakeDate extends RealDate {
      constructor(...a) { if (a.length === 0) super(RealDate.now() + OFFSET); else super(...a); }
      static now() { return RealDate.now() + OFFSET; }
    }
    window.Date = FakeDate;
  })()`);
}

contextBridge.exposeInMainWorld('hudoor', {
  call: (method, payload) => ipcRenderer.invoke('hudoor:call', method, payload),
  exportBackup: () => ipcRenderer.invoke('hudoor:export-backup'),
  importBackup: () => ipcRenderer.invoke('hudoor:import-backup'),
  openDataFolder: () => ipcRenderer.invoke('hudoor:open-data-folder'),
  exportCsv: (payload) => ipcRenderer.invoke('hudoor:export-csv', payload),
  print: () => ipcRenderer.invoke('hudoor:print'),
  platform: process.platform,
});
