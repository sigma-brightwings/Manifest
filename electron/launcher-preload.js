/* launcher-preload.js - what the launcher page may ask the shell
 * (2026-12-19). The launcher is a developer's window; it never opens in a
 * release (launch-url.js wantLauncher). */
'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('Launcher', {
  prefs: () => ipcRenderer.invoke('launcher:prefs'),
  setPrefs: (p) => ipcRenderer.invoke('launcher:setPrefs', p),
  play: (o) => ipcRenderer.invoke('launcher:play', o),
  design: (mode) => ipcRenderer.invoke('launcher:design', mode),
  runTests: (group) => ipcRenderer.invoke('launcher:runTests', group),
  onTestLine: (cb) => ipcRenderer.on('launcher:testLine', (e, line) => cb(line)),
  openCrashLog: () => ipcRenderer.invoke('launcher:crashLog'),
  gpu: () => ipcRenderer.invoke('launcher:gpu'),
  openGpuSettings: () => ipcRenderer.invoke('launcher:gpuSettings'),
  setGpu: (choice) => ipcRenderer.invoke('launcher:setGpu', choice),
  restart: () => ipcRenderer.invoke('launcher:restart'),
  version: () => ipcRenderer.invoke('launcher:version'),
  pickPlansFolder: () => ipcRenderer.invoke('launcher:pickFolder')
});
