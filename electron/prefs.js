/* prefs.js - the launcher's remembered choices (2026-12-19).
 *
 * userData/launcher.json: { seed, start, dev, plansFolder, gpuQuiet }.
 * gpuQuiet is "don't tell me again" on the graphics card warning. The plans
 * folder is where the station designer keeps its plans (data/stations/
 * inside it): the repo, so that plans land in git whether the game runs
 * from source or from the built app (Astra runs the newest build in
 * X:\Manifest, CLAUDE.md 2026-12-19).
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const DEFAULTS = { seed: 'kawartha', start: 'normal', dev: true, plansFolder: '', gpuQuiet: false };

function file(userData) { return path.join(userData, 'launcher.json'); }
function read(userData) {
  const out = Object.assign({}, DEFAULTS);
  try { Object.assign(out, JSON.parse(fs.readFileSync(file(userData), 'utf8'))); } catch (e) { /* first run */ }
  return out;
}
function write(userData, prefs) {
  const out = Object.assign(read(userData), prefs || {});
  fs.mkdirSync(userData, { recursive: true });
  fs.writeFileSync(file(userData), JSON.stringify(out, null, 2));
  return out;
}
/* The repo the plans go in: the setting, else the source tree when run
 * from it (it has a .git), else X:\Manifest where Astra keeps it. */
function plansRoot(userData, sourceRoot, packaged) {
  const p = read(userData).plansFolder;
  if (p) return p;
  if (!packaged || fs.existsSync(path.join(sourceRoot, '.git'))) return sourceRoot;
  return 'X:\\Manifest';
}
module.exports = { DEFAULTS, read, write, plansRoot };
