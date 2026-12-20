/* game-preload.js - the plans bridge, on a developer's run only
 * (2026-12-19).
 *
 * main.js attaches this to the game window only when it adds ?dev=1 (not
 * packaged, or --dev). It hands the page one thing: PlansBridge, which
 * lists, loads and saves station plans in the plans folder (plansfs.js)
 * and opens the launcher. No other Node reaches the page; a release has
 * no preload at all.
 */
'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('PlansBridge', {
  folder: () => ipcRenderer.invoke('plans:folder'),
  list: (kind) => ipcRenderer.invoke('plans:list', kind),
  load: (kind, name) => ipcRenderer.invoke('plans:load', kind, name),
  save: (kind, name, text) => ipcRenderer.invoke('plans:save', kind, name, text),
  loadRules: () => ipcRenderer.invoke('plans:loadRules'),
  saveRules: (text) => ipcRenderer.invoke('plans:saveRules', text),
  openLauncher: () => ipcRenderer.invoke('launcher:open')
});
