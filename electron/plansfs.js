/* plansfs.js - plan files, in one folder and nowhere else (2026-12-19).
 *
 * The game page has no file system (main.js: "it has never wanted a file
 * system. Handing it one would only widen what a bug could reach"). The
 * station designer needs to keep plans in the repo, so on a developer's
 * run only, the shell lends it this much: list, load and save plan files
 * in <root>/data/stations/<kind>/, and the rules file beside them. Every
 * name is checked BEFORE a path is made from it, and the resolved path is
 * checked again after, as the game:// handler does.
 *
 * Pure Node, so it is tested without Electron (test/plansfs.test.js).
 * The full catalogue check of a plan happens in the game, which knows every
 * piece; here a save is only refused if it is not a plan file of its kind.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const KINDS = ['ground', 'rock', 'orbit', 'sea', 'cloud', 'ship'];
const NAME = /^[a-z0-9][a-z0-9 _-]{0,47}$/i;
/* Names Windows will not let a file have, whatever follows them. */
const DEVICE = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;

function folder(root, kind) { return path.join(path.resolve(root), 'data', 'stations', kind); }

function safePath(root, kind, name) {
  if (KINDS.indexOf(kind) < 0) return { ok: false, why: 'there is no kind of plan called "' + kind + '"' };
  if (typeof name !== 'string' || !name.trim()) return { ok: false, why: 'a plan needs a name' };
  if (!NAME.test(name)) return { ok: false, why: 'a plan name is letters, numbers, spaces, - and _, starting with a letter or number, 48 at most' };
  if (DEVICE.test(name.trim())) return { ok: false, why: '"' + name + '" is a name Windows keeps for itself' };
  const dir = folder(root, kind), file = path.resolve(dir, name + '.json');
  if (path.dirname(file) !== dir) return { ok: false, why: 'that name would leave the plans folder' };
  return { ok: true, file: file, dir: dir };
}

function list(root, kind) {
  if (KINDS.indexOf(kind) < 0) return { ok: false, why: 'there is no kind of plan called "' + kind + '"' };
  const dir = folder(root, kind);
  if (!fs.existsSync(dir)) return { ok: true, names: [] };
  const names = fs.readdirSync(dir).filter(f => /\.json$/i.test(f)).map(f => f.replace(/\.json$/i, ''))
    .filter(n => NAME.test(n)).sort();
  return { ok: true, names: names };
}

function load(root, kind, name) {
  const p = safePath(root, kind, name);
  if (!p.ok) return p;
  if (!fs.existsSync(p.file)) return { ok: false, why: 'there is no ' + kind + ' plan called "' + name + '"' };
  return { ok: true, text: fs.readFileSync(p.file, 'utf8') };
}

function save(root, kind, name, text) {
  const p = safePath(root, kind, name);
  if (!p.ok) return p;
  let o;
  try { o = JSON.parse(text); } catch (e) { return { ok: false, why: 'not a plan file - the JSON does not read' }; }
  if (!o || typeof o !== 'object' || !Array.isArray(o.pieces) || !Array.isArray(o.doors)) return { ok: false, why: 'not a plan file - no pieces or doors in it' };
  if (o.kind !== kind) return { ok: false, why: 'it is a ' + o.kind + ' plan, not a ' + kind + ' plan' };
  fs.mkdirSync(p.dir, { recursive: true });
  fs.writeFileSync(p.file, text);
  return { ok: true, file: p.file };
}

function saveRules(root, text) {
  try { JSON.parse(text); } catch (e) { return { ok: false, why: 'the rules do not read as JSON' }; }
  const dir = path.join(path.resolve(root), 'data', 'stations');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'rules.json'), text);
  return { ok: true };
}

function loadRules(root) {
  const f = path.join(path.resolve(root), 'data', 'stations', 'rules.json');
  return fs.existsSync(f) ? { ok: true, text: fs.readFileSync(f, 'utf8') } : { ok: true, text: '{}' };
}

module.exports = { KINDS, safePath, list, load, save, saveRules, loadRules };
