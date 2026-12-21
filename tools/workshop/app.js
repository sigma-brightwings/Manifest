/* app.js — the station workshop's page (2026-12-19).
 *
 * Astra: "an app which will make it much easier to make minor changes to
 * the station geometry including moving surfaces with collision on, for
 * designing ports of my own."
 *
 * What it does, all of it on the model's own named parts (glb.js says why
 * the art and not the converted geometry):
 *   - pick a part by clicking its surface, climb to its group with P;
 *   - move it along an axis, by dragging an arrow or nudging with the keys;
 *   - resize it one face at a time: that face moves, the opposite stays;
 *   - duplicate, delete, rename, hide;
 *   - with collision on (collide.js) whatever it is doing stops where the
 *     part first presses into another, and the status line names the part;
 *   - cut the model open on a section plane, fly inside it;
 *   - Check: the converter and the game's own code on the edit, with the
 *     berths, the routes in, the lift rides and the game's pits drawn over
 *     the model in the colours of the section drawings;
 *   - save it back, save it as a new design, or put it in the game.
 *
 * Undo keeps whole snapshots of the model's JSON (a station's is ~0.8 MB),
 * because a delete renumbers every part after it and a snapshot cannot get
 * that wrong. Fifty deep.
 */
(function (global) {
  'use strict';
  var G = global.WorkshopGlb, C = global.WorkshopCollide, View = global.WorkshopView;
  var $ = function (id) { return document.getElementById(id); };

  var A = {
    models: [], id: null, doc: null, S: null, dirty: false, sel: -1, hidden: {},
    undo: [], redo: [], tool: 'move', collide: true,
    cam: { target: [0, 0, 0], yaw: 0.6, pitch: -0.35, dist: 300, fov: 0.9 },
    clip: { on: false, axis: 0, t: 0.5, flip: false },
    check: null, checkStale: false, showGame: false, span: 100, lo: [0, 0, 0], hi: [1, 1, 1],
    keys: {}, drag: null, hover: -1, expanded: {}
  };
  var view = null, ov = null, octx = null, needDraw = true;

  /* ---- status -------------------------------------------------------------- */
  function say(msg, kind) {
    var el = $('stMsg');
    el.textContent = msg;
    el.className = 'msg' + (kind ? ' ' + kind : '');
  }
  function busy(msg) { var b = $('busy'); b.textContent = msg || ''; b.className = msg ? 'show' : ''; }
  function nameOf(k) { var n = A.doc && A.doc.json.nodes[k]; return n ? (n.name || '(unnamed #' + k + ')') : '?'; }
  function fmt(v) { return (Math.round(v * 1000) / 1000).toString(); }
  function redraw() { needDraw = true; }

  /* ---- models ------------------------------------------------------------- */
  function loadList(selectId) {
    return fetch('/api/models').then(function (r) { return r.json(); }).then(function (j) {
      A.models = j.models;
      var sel = $('modelSel');
      sel.innerHTML = '';
      j.models.forEach(function (m) {
        var o = document.createElement('option');
        o.value = m.id;
        o.textContent = m.id + (m.handedOut ? '' : '  (no port wears it)');
        sel.appendChild(o);
      });
      var want = selectId || (location.hash && location.hash.slice(1)) || 'spine-m';
      if (!j.models.some(function (m) { return m.id === want; })) want = j.models.length ? j.models[0].id : null;
      if (want) { sel.value = want; return open(want); }
    });
  }
  function open(id) {
    if (A.dirty) {
      return ask('Leave ' + A.id + ' without saving your changes?', { yes: 'Leave', no: 'Stay' }).then(function (yes) {
        if (!yes) { $('modelSel').value = A.id; return; }
        A.dirty = false;
        return open(id);
      });
    }
    busy('Opening ' + id + '…');
    return fetch('/api/model?id=' + encodeURIComponent(id)).then(function (r) {
      if (!r.ok) throw new Error('no model ' + id);
      return r.arrayBuffer();
    }).then(function (ab) {
      var t0 = performance.now();
      var doc = G.parse(ab);
      view.forget();
      A.doc = doc; A.id = id; A.dirty = false; A.sel = -1; A.hidden = {}; A.undo = []; A.redo = [];
      A.check = null; A.checkStale = false; A.showGame = false; A.expanded = {};
      A.S = C.build(doc);
      A.lo = A.S.lo; A.hi = A.S.hi;
      A.span = Math.max(A.hi[0] - A.lo[0], A.hi[1] - A.lo[1], A.hi[2] - A.lo[2], 1);
      location.hash = id;
      frameAll();
      buildTree();
      showSel();
      showResults();
      updateButtons();
      var m = A.models.filter(function (x) { return x.id === id; })[0];
      say('Opened ' + id + ': ' + doc.json.nodes.length + ' parts, ' + A.S.list.length + ' with surfaces, read in ' +
          Math.round(performance.now() - t0) + ' ms. ' + (m && m.handedOut ? 'Ports wear it: ' + m.handedOut + '.' : 'No port is handed this model.'));
      busy('');
      redraw();
    }).catch(function (e) { busy(''); say(String(e.message || e), 'warn'); });
  }
  function updateButtons() {
    $('btnUndo').disabled = !A.undo.length;
    $('btnRedo').disabled = !A.redo.length;
    $('btnGame').disabled = !(A.check && A.check.geo);
    $('btnGame').className = A.showGame ? 'on' : '';
    $('btnSave').textContent = A.dirty ? 'Save *' : 'Save';
    $('stModel').textContent = A.id ? A.id + (A.dirty ? ' (edited)' : '') : '';
    document.title = (A.dirty ? '* ' : '') + (A.id || '') + ' — Station workshop';
  }

  /* ---- undo ---------------------------------------------------------------- */
  function snapshot() { return JSON.stringify(A.doc.json); }
  function pushUndo() {
    A.undo.push({ json: snapshot(), sel: A.sel >= 0 ? nameOf(A.sel) : null, selK: A.sel });
    if (A.undo.length > 50) A.undo.shift();
    A.redo = [];
  }
  function restore(st) {
    A.doc.json = JSON.parse(st.json);
    G.index(A.doc);
    A.S = C.build(A.doc);
    var k = st.selK;
    if (st.sel && !(k >= 0 && k < A.doc.json.nodes.length && nameOf(k) === st.sel)) {
      k = A.doc.json.nodes.findIndex(function (n) { return n.name === st.sel; });
    }
    A.sel = k >= 0 && k < A.doc.json.nodes.length ? k : -1;
  }
  function edited() {
    A.dirty = true;
    if (A.check) A.checkStale = true;
    updateButtons();
    showResults();
    redraw();
  }
  function undo() {
    if (!A.undo.length) return;
    A.redo.push({ json: snapshot(), sel: A.sel >= 0 ? nameOf(A.sel) : null, selK: A.sel });
    restore(A.undo.pop());
    buildTree(); showSel(); edited();
    say('Undone.');
  }
  function redo() {
    if (!A.redo.length) return;
    A.undo.push({ json: snapshot(), sel: A.sel >= 0 ? nameOf(A.sel) : null, selK: A.sel });
    restore(A.redo.pop());
    buildTree(); showSel(); edited();
    say('Redone.');
  }

  /* ---- geometry of the selection -------------------------------------------- */
  /* The part's own box, in its own frame, and its corners in the world. */
  function partBox(k) {
    var b = G.localBox(A.doc, k);
    if (!b) {
      var p = G.apply(A.doc.world[k], [0, 0, 0]);
      return { lo: [-0.5, -0.5, -0.5], hi: [0.5, 0.5, 0.5], empty: true, centre: p };
    }
    var W = A.doc.world[k];
    b.centre = G.apply(W, [(b.lo[0] + b.hi[0]) / 2, (b.lo[1] + b.hi[1]) / 2, (b.lo[2] + b.hi[2]) / 2]);
    return b;
  }
  function axisScale(W, a) { return Math.hypot(W[a * 4], W[a * 4 + 1], W[a * 4 + 2]); }
  function partAxis(W, a) { var s = axisScale(W, a) || 1; return [W[a * 4] / s, W[a * 4 + 1] / s, W[a * 4 + 2] / s]; }
  function movingOf(k) { return G.subtree(A.doc, k).filter(function (i) { return A.S.entries[i]; }); }
  /* The moving parts' depth along a direction: the sweep's step. */
  function depthAlong(moving, d) {
    var best = Infinity;
    moving.forEach(function (k) {
      var e = A.S.entries[k], x;
      if (e.obb) x = 2 * (e.obb.h[0] * Math.abs(View.util.dot(e.obb.u[0], d)) + e.obb.h[1] * Math.abs(View.util.dot(e.obb.u[1], d)) +
                          e.obb.h[2] * Math.abs(View.util.dot(e.obb.u[2], d)));
      else x = Math.abs(d[0]) * (e.hi[0] - e.lo[0]) + Math.abs(d[1]) * (e.hi[1] - e.lo[1]) + Math.abs(d[2]) * (e.hi[2] - e.lo[2]);
      if (x < best) best = x;
    });
    return isFinite(best) ? best : A.span;
  }

  /* ---- the two edits: move and resize, both swept -----------------------------
   * Each starts from the part as it stood when the edit began (`base`), so a
   * drag re-run on every mouse move cannot accumulate error, and asks the
   * collision sweep how much of the wanted change it may have. */
  function beginEdit(k) {
    var moving = movingOf(k);
    return { k: k, local0: G.localOf(A.doc.json.nodes[k]), W0: A.doc.world[k].slice(), moving: moving,
             ctx: moving.length ? C.start(A.S, moving) : null };
  }
  function resetTo(base) { G.setLocal(A.doc, base.k, base.local0); }
  function sweepOrFree(base, Dof, travel, depth, free) {
    if (free || !A.collide || !base.moving.length || !(travel > 0)) return { t: 1, blocker: -1 };
    var r = C.sweep(A.S, base.moving, Dof, { travel: travel, depth: depth, ctx: base.ctx });
    /* Blocked at once: a part resting on a floor and pushed down is let in
     * by up to the tolerance before it counts, which would leave it sunk a
     * fraction of a millimetre and the model marked edited. Call that no
     * move at all. */
    if (r.blocker >= 0 && r.t * travel < A.S.eps * 2) r.t = 0;
    return r;
  }
  function applyMove(base, d, free) {
    resetTo(base);
    var len = Math.hypot(d[0], d[1], d[2]);
    var dir = len > 0 ? [d[0] / len, d[1] / len, d[2] / len] : [1, 0, 0];
    var r = sweepOrFree(base, function (t) { return G.translation([d[0] * t, d[1] * t, d[2] * t]); },
                        len, base.moving.length ? depthAlong(base.moving, dir) : 1, free);
    G.setWorld(A.doc, base.k, G.mul(G.translation([d[0] * r.t, d[1] * r.t, d[2] * r.t]), base.W0));
    return { got: len * r.t, want: len, blocker: r.blocker };
  }
  /* Resize along the part's own axis `a`: face `side` (+1 the high face, -1
   * the low) moves by `s` metres, the opposite face stays where it is.
   * `both` resizes about the middle instead (a typed size). */
  function applyResize(base, a, side, s, free, both) {
    resetTo(base);
    var b = G.localBox(A.doc, base.k) || { lo: [-0.5, -0.5, -0.5], hi: [0.5, 0.5, 0.5] };
    var sc = axisScale(base.W0, a) || 1, ext = b.hi[a] - b.lo[a];
    if (!(ext > 1e-9)) return { got: 0, want: s, blocker: -1 };
    var grow = s / sc;
    var minExt = Math.max(ext * 0.01, 0.01 / sc);
    if (ext + grow < minExt) grow = minExt - ext;
    var f = (ext + grow) / ext;
    var pivot = both ? (b.lo[a] + b.hi[a]) / 2 : (side > 0 ? b.lo[a] : b.hi[a]);
    var W0 = base.W0, Winv = G.invert(W0);
    function Sof(t) { return G.scaleAbout(a, 1 + (f - 1) * t, pivot); }
    var travel = Math.abs(grow) * sc * (both ? 0.5 : 1);
    var r = sweepOrFree(base, function (t) { return G.mul(G.mul(W0, Sof(t)), Winv); }, travel, Math.max(ext * sc, A.S.eps * 50), free);
    G.setLocal(A.doc, base.k, G.mul(base.local0, Sof(r.t)));
    return { got: grow * sc * r.t, want: grow * sc, blocker: r.blocker };
  }
  function finishEdit(base, res, what) {
    C.refresh(A.S, G.subtree(A.doc, base.k));
    var moved = Math.abs(res.got) > 1e-9;
    var excused = base.ctx && base.ctx.names.length ? ' (already in ' + base.ctx.names.length + ' part(s) it is allowed to stay in: ' +
                  base.ctx.names.slice(0, 3).map(nameOf).join(', ') + (base.ctx.names.length > 3 ? '…' : '') + ')' : '';
    if (res.blocker >= 0) {
      say((moved ? what + ' ' + fmt(res.got) + ' of ' + fmt(res.want) + ' m: stopped by ' + nameOf(res.blocker)
                 : 'Did not move: ' + nameOf(res.blocker) + ' is in the way') +
          '. Hold Alt to push through.' + excused, 'warn');
      flash(res.blocker);
    } else if (moved) say(what + ' ' + fmt(res.got) + ' m.' + excused);
    return moved;
  }
  var flashK = -1, flashUntil = 0;
  function flash(k) { flashK = k; flashUntil = performance.now() + 1500; redraw(); setTimeout(redraw, 1600); }

  /* Keyboard and typed edits: one undo step each. */
  function nudge(d, free) {
    if (A.sel < 0) return;
    pushUndo();
    var base = beginEdit(A.sel), res = applyMove(base, d, free);
    if (finishEdit(base, res, 'Moved')) edited(); else A.undo.pop();
    showSel();
  }
  function typedMove(axis, value) {
    if (A.sel < 0) return;
    var c = partBox(A.sel).centre, d = [0, 0, 0];
    d[axis] = value - c[axis];
    nudge(d, false);
  }
  function typedSize(a, value) {
    if (A.sel < 0) return;
    var b = G.localBox(A.doc, A.sel);
    if (!b) return;
    var cur = (b.hi[a] - b.lo[a]) * axisScale(A.doc.world[A.sel], a);
    pushUndo();
    var base = beginEdit(A.sel), res = applyResize(base, a, 1, value - cur, false, true);
    if (finishEdit(base, res, 'Resized')) edited(); else A.undo.pop();
    showSel();
  }

  /* ---- structural edits --------------------------------------------------- */
  function duplicate() {
    if (A.sel < 0) return;
    pushUndo();
    var k = G.duplicate(A.doc, A.sel);
    A.S = C.build(A.doc);
    A.sel = k;
    buildTree(); showSel(); edited();
    say('Copied as ' + nameOf(k) + ', in the same place: move it off the original. Names are what the game reads, so rename it if it should be a berth, a door or a floor.');
  }
  function del() {
    if (A.sel < 0) return;
    var name = nameOf(A.sel), n = G.subtree(A.doc, A.sel).length;
    pushUndo();
    G.remove(A.doc, A.sel);
    A.S = C.build(A.doc);
    A.sel = -1; A.hidden = {};
    buildTree(); showSel(); edited();
    say('Deleted ' + name + (n > 1 ? ' and the ' + (n - 1) + ' part(s) under it' : '') + '. Ctrl+Z brings it back.');
  }
  function rename(v) {
    if (A.sel < 0) return;
    v = String(v || '').trim();
    if (!v || v === nameOf(A.sel)) return;
    var clash = A.doc.json.nodes.some(function (n, i) { return i !== A.sel && n.name === v; });
    pushUndo();
    A.doc.json.nodes[A.sel].name = v;
    buildTree(); showSel(); edited();
    say(clash ? 'Renamed, but another part is already called ' + v + ': the converter reads parts by name, so one of them may be ignored. Check will say.' : 'Renamed to ' + v + '.', clash ? 'warn' : null);
  }
  function hideSel() {
    if (A.sel < 0) return;
    G.subtree(A.doc, A.sel).forEach(function (i) { A.hidden[i] = true; });
    say('Hid ' + nameOf(A.sel) + '. Shift+H shows everything again. Hidden parts still collide.');
    A.sel = -1; showSel(); buildTree(); redraw();
  }
  function showAll() { A.hidden = {}; buildTree(); redraw(); say('Everything shown.'); }

  /* ---- asking ---------------------------------------------------------------
   * The page's own question box, not the browser's prompt() and confirm().
   * The Electron shell (electron . --workshop) has no prompt() at all: it
   * returns null and says so only in the console, so "Save as…" did nothing
   * there. One box that behaves the same in a browser tab and in the shell.
   * Resolves to the typed text (when `input` is given), true, or null when
   * turned down. */
  function ask(message, opts) {
    opts = opts || {};
    var dlg = $('ask'), inp = $('askInput');
    $('askMsg').textContent = message;
    inp.style.display = opts.input !== undefined ? '' : 'none';
    inp.value = opts.input !== undefined ? opts.input : '';
    $('askYes').textContent = opts.yes || 'OK';
    $('askNo').textContent = opts.no || 'Cancel';
    return new Promise(function (resolve) {
      dlg.returnValue = 'no';                 // Esc closes it without a button: that is a no
      dlg.onclose = function () {
        dlg.onclose = null;
        if (dlg.returnValue !== 'yes') return resolve(null);
        resolve(opts.input !== undefined ? inp.value : true);
      };
      $('askNo').onclick = function () { dlg.close('no'); };
      dlg.showModal();
      if (opts.input !== undefined) { inp.focus(); inp.select(); } else $('askYes').focus();
    });
  }

  /* ---- saving and the tools --------------------------------------------------- */
  function post(url, bytes) {
    return fetch(url, { method: 'POST', body: bytes, headers: { 'Content-Type': 'model/gltf-binary' } })
      .then(function (r) { return r.json(); });
  }
  function save() {
    if (!A.doc) return;
    busy('Saving ' + A.id + '…');
    post('/api/save?id=' + encodeURIComponent(A.id), G.write(A.doc)).then(function (j) {
      busy('');
      if (!j.ok) return say(j.error, 'warn');
      A.dirty = false; updateButtons();
      say('Saved ref/ports/' + A.id + '.glb and its .gz. The game uses the old conversion until you press Use in game.', 'ok');
    }).catch(function (e) { busy(''); say(String(e), 'warn'); });
  }
  /* The name Save as offers. The game's models get `my-` in front, which
   * puts them outside every table. A design that is already your own gets
   * a number instead: offering my-my-dock for my-dock helped nobody. */
  function ownName(stem) {
    if (!/^my-/.test(stem)) return 'my-' + stem;
    var m = /^(.*?)-(\d+)$/.exec(stem);
    return m ? m[1] + '-' + (parseInt(m[2], 10) + 1) : stem + '-2';
  }
  function saveAs() {
    if (!A.doc) return;
    var stem = A.id.replace(/-(s|m|l)$/, ''), size = (/-(s|m|l)$/.exec(A.id) || [, 'm'])[1];
    ask('Name for your design (lower case, digits, dashes). It keeps a size letter at the end.\n\n' +
        'A name outside the game\'s tables (not spine, ring, cradle, cylinder, yard, ... and not starting station-, city- or deep-) ' +
        'is handed to no port, so nobody\'s universe changes until you assign it.',
        { input: ownName(stem) + '-' + size, yes: 'Save' }).then(function (nm) {
      if (!nm) return;
      nm = nm.trim().toLowerCase();
      busy('Saving ' + nm + '…');
      return post('/api/save?new=1&id=' + encodeURIComponent(nm), G.write(A.doc)).then(function (j) {
        busy('');
        if (!j.ok) return say(j.error, 'warn');
        A.id = nm; A.dirty = false; location.hash = nm;
        return loadList(nm).then(function () {
          say('Saved as ref/ports/' + nm + '.glb. ' + (j.handedOut ? 'Ports will wear it once it is in the game: ' + j.handedOut + '.' : 'No port is handed it until you assign it.'),
              j.handedOut ? 'warn' : 'ok');
        });
      });
    }).catch(function (e) { busy(''); say(String(e), 'warn'); });
  }
  function check() {
    if (!A.doc) return;
    busy('Checking ' + A.id + ': converting, then asking the game…');
    var t0 = performance.now();
    post('/api/check?id=' + encodeURIComponent(A.id), G.write(A.doc)).then(function (j) {
      A.check = j; A.checkStale = false; A.checkAt = new Date();
      if (j.geo) {
        return fetch(j.geo).then(function (r) { return r.arrayBuffer(); }).then(function (ab) { view.setGame(ab); });
      }
      view.setGame(null);
    }).then(function () {
      busy('');
      showResults(); updateButtons(); redraw();
      var j = A.check, warn = j.converter.filter(function (l) { return /^\s*!/.test(l); }).length;
      say(j.ok ? 'Checked in ' + (Math.round(performance.now() - t0) / 1000).toFixed(1) + ' s: ' + (j.read ? j.read.berths.length + ' berths, ' + j.read.lifts.length + ' lifts' : '') +
          (warn ? ', ' + warn + ' warning(s) from the converter.' : ', no converter warnings.') : 'The check failed: see the right-hand panel.', j.ok && !warn ? 'ok' : 'warn');
    }).catch(function (e) { busy(''); say(String(e), 'warn'); });
  }
  function useInGame() {
    if (!A.doc) return;
    var m = A.models.filter(function (x) { return x.id === A.id; })[0];
    ask('Put ' + A.id + ' in the game?\n\nThis saves the .glb, converts it at the full route grid (can take a minute for a big station) ' +
        'and rewrites src/ports.js and src/ports/' + A.id + '.js.gz, which the repo tracks.' +
        (m && m.handedOut ? '\n\nPorts wear this model (' + m.handedOut + '), so every such port changes.' : '\n\nNo port is handed this name; open it in the game with the link the results give.'),
        { yes: 'Use in game' }).then(function (yes) {
      if (!yes) return;
      busy('Converting ' + A.id + ' at full resolution and putting it in the game…');
      return post('/api/use?id=' + encodeURIComponent(A.id), G.write(A.doc)).then(function (j) {
        busy('');
        A.dirty = false; updateButtons();
        A.used = j;
        showResults();
        say(j.ok ? A.id + ' is in the game. A game that is already open still has the old one: close it and open it again from the link (in a browser tab, Ctrl+Shift+R).' : 'Use in game failed: see the right-hand panel.', j.ok ? 'ok' : 'warn');
      });
    }).catch(function (e) { busy(''); say(String(e), 'warn'); });
  }

  /* ---- panels ------------------------------------------------------------------ */
  function buildTree() {
    var tree = $('tree'), q = $('partSearch').value.trim().toLowerCase();
    tree.innerHTML = '';
    if (!A.doc) return;
    var nodes = A.doc.json.nodes, frag = document.createDocumentFragment(), count = 0;
    if (A.sel >= 0) G.pathOf(A.doc, A.sel).slice(0, -1).forEach(function (i) { A.expanded[i] = true; });
    function row(k, depth, label) {
      var n = nodes[k], d = document.createElement('div');
      d.className = 'tn' + (k === A.sel ? ' sel' : '') + (A.hidden[k] ? ' hid' : '');
      d.style.paddingLeft = (6 + depth * 12) + 'px';
      var kids = n.children && n.children.length;
      var tw = document.createElement('span');
      tw.className = 'tw';
      tw.textContent = kids && !q ? (A.expanded[k] ? '▾' : '▸') : '';
      tw.onclick = function (ev) { ev.stopPropagation(); A.expanded[k] = !A.expanded[k]; buildTree(); };
      d.appendChild(tw);
      d.appendChild(document.createTextNode(label || n.name || '(unnamed #' + k + ')'));
      if (kids) { var s = document.createElement('span'); s.className = 'mesh'; s.textContent = n.children.length; d.appendChild(s); }
      d.onclick = function () { select(k, true); };
      d.dataset.k = k;
      frag.appendChild(d);
      count++;
    }
    if (q) {
      nodes.forEach(function (n, k) {
        if (count < 600 && n.name && n.name.toLowerCase().indexOf(q) >= 0) row(k, 0);
      });
      if (count >= 600) { var more = document.createElement('div'); more.className = 'note'; more.textContent = 'First 600 shown; type more of the name.'; frag.appendChild(more); }
    } else {
      (function walk(list, depth) {
        list.forEach(function (k) {
          row(k, depth);
          if (A.expanded[k] && nodes[k].children) walk(nodes[k].children, depth + 1);
        });
      })(A.doc.roots, 0);
    }
    tree.appendChild(frag);
    var s = tree.querySelector('.tn.sel');
    if (s) s.scrollIntoView({ block: 'nearest' });
  }
  function select(k, fromTree) {
    A.sel = k;
    showSel();
    buildTree();
    redraw();
    if (k >= 0) say(nameOf(k) + (fromTree ? '' : ' — P selects its group, F frames it.'));
  }
  function showSel() {
    var p = $('selPanel');
    if (!A.doc || A.sel < 0) { p.innerHTML = '<div class="note">Click a surface to select it. Click a name on the left for a part with nothing to click, like a group.</div>'; return; }
    var k = A.sel, n = A.doc.json.nodes[k], b = partBox(k), W = A.doc.world[k];
    var crumbs = G.pathOf(A.doc, k).map(function (i) { return '<a data-k="' + i + '">' + esc(nameOf(i)) + '</a>'; }).join(' › ');
    var size = b.empty ? null : [0, 1, 2].map(function (a) { return (b.hi[a] - b.lo[a]) * axisScale(W, a); });
    var extras = n.extras ? JSON.stringify(n.extras) : '';
    var html = '<div class="crumbs">' + crumbs + '</div>' +
      '<div class="row"><label class="w">Name</label><input id="selName" value="' + esc(n.name || '') + '" style="flex:1" spellcheck="false"></div>' +
      '<div class="row"><label class="w">Centre</label>' + [0, 1, 2].map(function (a) {
        return '<input type="number" step="any" data-pos="' + a + '" value="' + fmt(b.centre[a]) + '" title="' + 'XYZ'[a] + ' in metres">';
      }).join('') + '</div>' +
      (size ? '<div class="row"><label class="w">Size</label>' + [0, 1, 2].map(function (a) {
        return '<input type="number" step="any" min="0" data-size="' + a + '" value="' + fmt(size[a]) + '" title="along the part\'s own ' + 'xyz'[a] + ' axis, metres">';
      }).join('') + '</div>' : '<div class="note">Nothing drawable under this part.</div>') +
      '<div class="row"><button id="bDup" title="Ctrl+D">Duplicate</button><button id="bDel" title="Del">Delete</button>' +
      '<button id="bParent" title="P"' + (A.doc.parent[k] < 0 ? ' disabled' : '') + '>Select group</button><button id="bHide" title="H">Hide</button><button id="bFrame" title="F">Frame</button></div>' +
      '<div class="note">' + (n.mesh !== undefined ? 'mesh ' + n.mesh + ' (' + G.meshTris(A.doc, n.mesh).n + ' triangles' + (G.meshTris(A.doc, n.mesh).isBox ? ', a box' : '') + ')' : 'a group') +
      (n.children ? ' · ' + G.subtree(A.doc, k).length + ' parts under it' : '') + '</div>' +
      (extras ? '<div class="note" title="extras: the game reads some of these">extras: ' + esc(extras.length > 300 ? extras.slice(0, 300) + '…' : extras) + '</div>' : '');
    p.innerHTML = html;
    p.querySelectorAll('.crumbs a').forEach(function (a) { a.onclick = function () { select(+a.dataset.k, true); }; });
    $('selName').onchange = function () { rename(this.value); };
    p.querySelectorAll('[data-pos]').forEach(function (inp) { inp.onchange = function () { typedMove(+inp.dataset.pos, parseFloat(inp.value)); }; });
    p.querySelectorAll('[data-size]').forEach(function (inp) {
      inp.onchange = function () { var v = parseFloat(inp.value); if (v > 0) typedSize(+inp.dataset.size, v); };
    });
    $('bDup').onclick = duplicate; $('bDel').onclick = del; $('bHide').onclick = hideSel; $('bFrame').onclick = frameSel;
    $('bParent').onclick = function () { if (A.doc.parent[A.sel] >= 0) select(A.doc.parent[A.sel], true); };
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  function showResults() {
    var el = $('results'), j = A.check;
    $('checkAge').textContent = j ? (A.checkStale ? '(out of date: edited since)' : '(' + A.checkAt.toLocaleTimeString() + ')') : '';
    if (!j && !A.used) return;
    var h = '';
    if (A.used) {
      h += '<div class="line ' + (A.used.ok ? 'good' : 'bad') + '">' + (A.used.ok ? 'In the game library. ' : 'Use in game failed. ') + esc(A.used.merge || '') + '</div>';
      if (A.used.ok) {
        var url = '/index.html?dev=1&start=dev&portModel=' + encodeURIComponent(A.id);
        h += '<div class="line"><a href="' + url + '" target="_blank" style="color:#5aa9ff">Open the game docked at a port wearing ' + esc(A.id) + '</a> ' +
             '<span class="note">(the developer launcher\'s portModel option)</span></div>';
      }
    }
    if (j) {
      if (j.read) {
        var r = j.read;
        h += '<table>' + r.berths.map(function (b) {
          var route = b.via ? (b.ride ? 'route in, rides ' + esc((b.rideNode || '').replace(/^mover:/, '')) : 'route in') : (b.exitVia ? 'no route' : 'own door');
          var bad = b.exitVia && !b.via;
          return '<tr><td>' + esc(b.node) + '</td><td>' + esc(b.cls || '') + '</td><td class="' + (bad ? 'bad' : '') + '" style="' + (bad ? 'color:#e5704f' : '') + '">' + route + '</td></tr>';
        }).join('') + '</table>';
        r.reports.forEach(function (x) {
          var good = x.built === true || (x.built === null && !x.why);
          h += '<div class="line ' + (x.built === false ? 'bad' : (good ? 'good' : '')) + '">' + esc(x.what) + (x.node ? ' ' + esc(x.node) : '') + ': ' +
               (x.built === false ? 'not built — ' + esc(x.why || '') : (x.why ? esc(x.why) : 'built')) + (x.note ? ' (' + esc(x.note) + ')' : '') + '</div>';
        });
      }
      if (j.handedOut) h += '<div class="line">Ports wear this model: ' + esc(j.handedOut) + '.</div>';
      else h += '<div class="line">No port is handed this model; it only appears where you assign it.</div>';
      h += '<h3>Converter</h3>' + j.converter.map(function (l) {
        return '<div class="line' + (/^\s*!/.test(l) ? ' bad' : '') + '">' + esc(l) + '</div>';
      }).join('');
      if (j.game) h += '<h3>Game</h3>' + j.game.map(function (l) { return '<div class="line bad">' + esc(l) + '</div>'; }).join('');
    }
    el.innerHTML = h;
  }

  /* ---- camera ------------------------------------------------------------------ */
  function fwd() {
    var c = A.cam;
    return [Math.sin(c.yaw) * Math.cos(c.pitch), Math.sin(c.pitch), -Math.cos(c.yaw) * Math.cos(c.pitch)];
  }
  function eye() { var f = fwd(), c = A.cam; return [c.target[0] - f[0] * c.dist, c.target[1] - f[1] * c.dist, c.target[2] - f[2] * c.dist]; }
  function camRight() { var f = fwd(); return View.util.norm(View.util.cross(f, [0, 1, 0])); }
  function camUp() { return View.util.cross(camRight(), fwd()); }
  function frameBox(lo, hi) {
    A.cam.target = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
    A.cam.dist = Math.max(1.5, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) * 0.9);
    redraw();
  }
  function frameAll() { A.cam.yaw = 0.6; A.cam.pitch = -0.35; frameBox(A.lo, A.hi); }
  function frameSel() {
    if (A.sel < 0) return frameAll();
    var b = partBox(A.sel), W = A.doc.world[A.sel], lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (var c = 0; c < 8; c++) {
      var p = G.apply(W, [c & 1 ? b.hi[0] : b.lo[0], c & 2 ? b.hi[1] : b.lo[1], c & 4 ? b.hi[2] : b.lo[2]]);
      for (var a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], p[a]); hi[a] = Math.max(hi[a], p[a]); }
    }
    frameBox(lo, hi);
  }
  /* Cut here: the plane through the selected part (or the point the camera
   * orbits, with nothing selected), across the world axis the camera looks
   * most nearly along, taking away the half nearer the camera. One key from
   * "what is that" to a section through it, like the drawings. */
  function setClipAxis(a) {
    A.clip.axis = a;
    ['clipX', 'clipY', 'clipZ'].forEach(function (j, b) { $(j).className = a === b ? 'on' : ''; });
  }
  function cutHere() {
    if (!A.doc) return;
    var f = fwd(), a = 0;
    for (var i = 1; i < 3; i++) if (Math.abs(f[i]) > Math.abs(f[a])) a = i;
    var c = A.sel >= 0 ? partBox(A.sel).centre : A.cam.target;
    setClipAxis(a);
    A.clip.flip = f[a] > 0;
    A.clip.t = Math.max(0, Math.min(1, (c[a] - A.lo[a]) / Math.max(1e-9, A.hi[a] - A.lo[a])));
    A.clip.on = true;
    $('clipChk').checked = true; $('clipFlip').checked = A.clip.flip; $('clipPos').value = Math.round(A.clip.t * 1000);
    say('Cut across ' + 'XYZ'[a] + ' at ' + fmt(c[a]) + ' m' + (A.sel >= 0 ? ', through ' + nameOf(A.sel) : '') + '. C puts the halves back.');
    redraw();
  }
  function clipPlane() {
    var c = A.clip, n = [0, 0, 0];
    n[c.axis] = c.flip ? -1 : 1;
    var pos = A.lo[c.axis] + (A.hi[c.axis] - A.lo[c.axis]) * c.t;
    return { on: c.on, n: n, d: c.flip ? -pos : pos };
  }

  /* ---- picking -------------------------------------------------------------------
   * The ray against every visible part's world triangles, skipping what the
   * section plane has cut away, so a click lands on what you can see. */
  function pick(sx, sy) {
    if (!A.S) return null;
    var r = view.ray(sx, sy), o = r.o, d = r.d, best = Infinity, bk = -1, cp = clipPlane();
    var inv = [1 / d[0], 1 / d[1], 1 / d[2]];
    for (var q = 0; q < A.S.list.length; q++) {
      var k = A.S.list[q];
      if (A.hidden[k]) continue;
      var e = A.S.entries[k];
      var t0 = 0, t1 = best;
      for (var a = 0; a < 3; a++) {
        var ta = (e.lo[a] - o[a]) * inv[a], tb = (e.hi[a] - o[a]) * inv[a];
        if (ta > tb) { var tt = ta; ta = tb; tb = tt; }
        if (ta > t0) t0 = ta;
        if (tb < t1) t1 = tb;
      }
      if (t0 > t1) continue;
      var T = e.tris;
      for (var i = 0; i < T.length; i += 9) {
        var e1x = T[i + 3] - T[i], e1y = T[i + 4] - T[i + 1], e1z = T[i + 5] - T[i + 2];
        var e2x = T[i + 6] - T[i], e2y = T[i + 7] - T[i + 1], e2z = T[i + 8] - T[i + 2];
        var px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x;
        var det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-12) continue;
        var id = 1 / det, sxv = o[0] - T[i], syv = o[1] - T[i + 1], szv = o[2] - T[i + 2];
        var u = (sxv * px + syv * py + szv * pz) * id;
        if (u < 0 || u > 1) continue;
        var qx = syv * e1z - szv * e1y, qy = szv * e1x - sxv * e1z, qz = sxv * e1y - syv * e1x;
        var v = (d[0] * qx + d[1] * qy + d[2] * qz) * id;
        if (v < 0 || u + v > 1) continue;
        var t = (e2x * qx + e2y * qy + e2z * qz) * id;
        if (!(t > view.near * 0.5) || t >= best) continue;
        var hp = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
        if (cp.on && View.util.dot(hp, cp.n) > cp.d) continue;
        best = t; bk = k;
      }
    }
    return bk >= 0 ? { k: bk, t: best, p: [o[0] + d[0] * best, o[1] + d[1] * best, o[2] + d[2] * best] } : null;
  }

  /* ---- the handles -------------------------------------------------------------
   * Move: three arrows from the part's centre, along the world's axes (or
   * the part's own). Resize: a square on each face of the part's box, along
   * the part's own axes, because a box's faces are. Drawn and hit-tested
   * in screen space, at a fixed size on screen. */
  var AXIS_COL = ['#e5504f', '#58d36b', '#5aa9ff'];
  function handles() {
    if (A.sel < 0 || A.showGame || !A.doc) return [];
    var k = A.sel, b = partBox(k), W = A.doc.world[k], c = b.centre, out = [];
    var pc = view.project(c);
    if (!pc) return out;
    var pxWorld = (2 * Math.tan(A.cam.fov / 2) * pc[2]) / view.h;
    if (A.tool === 'move') {
      var L = 80 * pxWorld, useP = $('partAxesChk').checked;
      for (var a = 0; a < 3; a++) {
        var ax = useP ? partAxis(W, a) : [a === 0 ? 1 : 0, a === 1 ? 1 : 0, a === 2 ? 1 : 0];
        var tip = [c[0] + ax[0] * L, c[1] + ax[1] * L, c[2] + ax[2] * L], pt = view.project(tip);
        if (pt) out.push({ kind: 'move', a: a, dir: ax, from: pc, to: pt, col: AXIS_COL[a], worldPerPx: pxWorld });
      }
    } else if (!b.empty) {
      for (var a2 = 0; a2 < 3; a2++) for (var s = -1; s <= 1; s += 2) {
        var lp = [(b.lo[0] + b.hi[0]) / 2, (b.lo[1] + b.hi[1]) / 2, (b.lo[2] + b.hi[2]) / 2];
        lp[a2] = s > 0 ? b.hi[a2] : b.lo[a2];
        var wp = G.apply(W, lp), pp = view.project(wp), ad = partAxis(W, a2);
        ad = [ad[0] * s, ad[1] * s, ad[2] * s];
        var p2 = view.project([wp[0] + ad[0] * 40 * pxWorld, wp[1] + ad[1] * 40 * pxWorld, wp[2] + ad[2] * 40 * pxWorld]);
        if (pp && p2) out.push({ kind: 'resize', a: a2, side: s, dir: ad, from: pp, to: p2, col: AXIS_COL[a2], worldPerPx: pxWorld });
      }
    }
    return out;
  }
  function hitHandle(x, y) {
    var hs = handles(), best = null, bd = 9;
    hs.forEach(function (h) {
      var d = h.kind === 'resize' ? Math.hypot(x - h.to[0], y - h.to[1]) : segDist(x, y, h.from, h.to);
      if (d < bd) { bd = d; best = h; }
    });
    return best;
  }
  function segDist(x, y, a, b) {
    var dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
    var t = l > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l)) : 0;
    return Math.hypot(x - (a[0] + dx * t), y - (a[1] + dy * t));
  }

  /* ---- mouse --------------------------------------------------------------------- */
  function onDown(ev) {
    var r = ov.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top;
    $('gl').focus();
    var h = ev.button === 0 && !ev.shiftKey ? hitHandle(x, y) : null;
    if (h) {
      /* A handle: the edit runs from the part as it stands now. */
      var sd = [h.to[0] - h.from[0], h.to[1] - h.from[1]], sl = Math.hypot(sd[0], sd[1]) || 1;
      var worldPerScreenPx = (h.kind === 'resize' ? 40 : 80) * h.worldPerPx / sl;
      pushUndo();
      A.drag = { mode: 'edit', h: h, x0: x, y0: y, su: [sd[0] / sl, sd[1] / sl], k: worldPerScreenPx, base: beginEdit(A.sel), last: null };
      return;
    }
    A.drag = { mode: ev.button === 2 ? 'look' : (ev.button === 1 || ev.shiftKey ? 'pan' : 'orbit'), x0: x, y0: y, x: x, y: y, moved: false };
  }
  function onMove(ev) {
    var r = ov.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top, d = A.drag;
    if (!d) { hoverAt(x, y); return; }
    if (d.mode === 'edit') {
      var along = ((x - d.x0) * d.su[0] + (y - d.y0) * d.su[1]) * d.k, step = parseFloat($('stepSel').value);
      if ($('snapChk').checked && !ev.ctrlKey) along = Math.round(along / step) * step;
      if (d.lastAlong === along && d.lastAlt === ev.altKey) return;
      d.lastAlong = along; d.lastAlt = ev.altKey;
      d.last = d.h.kind === 'move'
        ? applyMove(d.base, [d.h.dir[0] * along, d.h.dir[1] * along, d.h.dir[2] * along], ev.altKey)
        : applyResize(d.base, d.h.a, d.h.side, along, ev.altKey, false);
      showLive(d);
      redraw();
      return;
    }
    var dx = x - d.x, dy = y - d.y;
    if (Math.abs(x - d.x0) + Math.abs(y - d.y0) > 4) d.moved = true;
    d.x = x; d.y = y;
    var c = A.cam;
    if (d.mode === 'orbit') {
      c.yaw += dx * 0.006; c.pitch = Math.max(-1.55, Math.min(1.55, c.pitch - dy * 0.006));
    } else if (d.mode === 'look') {
      var e0 = eye();
      c.yaw += dx * 0.004; c.pitch = Math.max(-1.55, Math.min(1.55, c.pitch - dy * 0.004));
      var f = fwd();
      c.target = [e0[0] + f[0] * c.dist, e0[1] + f[1] * c.dist, e0[2] + f[2] * c.dist];
    } else if (d.mode === 'pan') {
      var s = (2 * Math.tan(c.fov / 2) * c.dist) / view.h, rr = camRight(), uu = camUp();
      for (var a = 0; a < 3; a++) c.target[a] += (-dx * rr[a] + dy * uu[a]) * s;
    }
    redraw();
  }
  function showLive(d) {
    if (!d.last) return;
    var res = d.last;
    if (res.blocker >= 0) say((d.h.kind === 'move' ? 'Moving' : 'Resizing') + ': ' + fmt(res.got) + ' m, stopped by ' + nameOf(res.blocker) + ' (Alt pushes through)', 'warn');
    else say((d.h.kind === 'move' ? 'Moving' : 'Resizing') + ': ' + fmt(res.got) + ' m');
  }
  function onUp(ev) {
    var d = A.drag;
    A.drag = null;
    if (!d) return;
    if (d.mode === 'edit') {
      var moved = d.last ? finishEdit(d.base, d.last, d.h.kind === 'move' ? 'Moved' : 'Resized') : false;
      if (moved) edited(); else { A.undo.pop(); resetTo(d.base); }
      showSel();
      redraw();
      return;
    }
    if (!d.moved && d.mode === 'orbit' && !A.showGame) {
      var hit = pick(d.x0, d.y0);
      select(hit ? hit.k : -1);
      if (!hit) say('Nothing there. Click a surface to select it.');
    }
  }
  var hoverT = 0;
  function hoverAt(x, y) {
    var now = performance.now();
    if (now - hoverT < 60 || A.showGame) return;
    hoverT = now;
    var h = pick(x, y), k = h ? h.k : -1;
    if (k !== A.hover) { A.hover = k; $('stHover').textContent = k >= 0 ? nameOf(k) : ''; redraw(); }
  }
  function onWheel(ev) {
    ev.preventDefault();
    var f = Math.pow(1.0015, ev.deltaY);
    A.cam.dist = Math.max(0.3, Math.min(A.span * 10, A.cam.dist * f));
    redraw();
  }

  /* ---- keys ------------------------------------------------------------------------ */
  /* Keys belong to a text box while one has the focus, and to the question
   * box while it is up: Delete with "Use in game?" on the screen must not
   * delete the part behind it. */
  function typing() {
    if ($('ask').open) return true;
    var a = document.activeElement;
    return a && (a.tagName === 'INPUT' || a.tagName === 'SELECT' || a.tagName === 'TEXTAREA') && a.type !== 'checkbox' && a.type !== 'range';
  }
  /* Arrow keys move along the floor relative to the camera, snapped to the
   * world axis nearest to where the camera is looking, so "up" on the
   * keyboard is "away from me" whichever way round the station you are. */
  function floorAxes() {
    var f = fwd(), r = camRight();
    function snap(v) {
      return Math.abs(v[0]) >= Math.abs(v[2]) ? [Math.sign(v[0]) || 1, 0, 0] : [0, 0, Math.sign(v[2]) || 1];
    }
    return { fwd: snap([f[0], 0, f[2]]), right: snap([r[0], 0, r[2]]) };
  }
  function onKey(ev) {
    if (typing()) return;
    var k = ev.key, ctrl = ev.ctrlKey || ev.metaKey, step = parseFloat($('stepSel').value) * (ev.shiftKey ? 10 : 1);
    if (ctrl && (k === 's' || k === 'S')) { ev.preventDefault(); save(); return; }
    if (ctrl && (k === 'z' || k === 'Z')) { ev.preventDefault(); if (ev.shiftKey) redo(); else undo(); return; }
    if (ctrl && (k === 'y' || k === 'Y')) { ev.preventDefault(); redo(); return; }
    if (ctrl && (k === 'd' || k === 'D')) { ev.preventDefault(); duplicate(); return; }
    if (ctrl) return;
    var fa = floorAxes();
    switch (k) {
      case 'ArrowUp': if (A.sel >= 0) { ev.preventDefault(); nudge(fa.fwd.map(function (v) { return v * step; }), ev.altKey); } return;
      case 'ArrowDown': if (A.sel >= 0) { ev.preventDefault(); nudge(fa.fwd.map(function (v) { return -v * step; }), ev.altKey); } return;
      case 'ArrowRight': if (A.sel >= 0) { ev.preventDefault(); nudge(fa.right.map(function (v) { return v * step; }), ev.altKey); } return;
      case 'ArrowLeft': if (A.sel >= 0) { ev.preventDefault(); nudge(fa.right.map(function (v) { return -v * step; }), ev.altKey); } return;
      case 'PageUp': if (A.sel >= 0) { ev.preventDefault(); nudge([0, step, 0], ev.altKey); } return;
      case 'PageDown': if (A.sel >= 0) { ev.preventDefault(); nudge([0, -step, 0], ev.altKey); } return;
      case 'Delete': case 'Backspace': if (A.sel >= 0) { ev.preventDefault(); del(); } return;
      case 'Escape': select(-1); return;
      case 'Home': frameAll(); return;
    }
    switch (k.toLowerCase()) {
      case 'f': frameSel(); break;
      case 'p': if (A.sel >= 0 && A.doc.parent[A.sel] >= 0) select(A.doc.parent[A.sel]); break;
      case 'h': if (ev.shiftKey) showAll(); else hideSel(); break;
      case 'm': setTool('move'); break;
      case 'r': setTool('resize'); break;
      case 'k': setCollide(!A.collide); break;
      case 'c': $('clipChk').checked = !$('clipChk').checked; A.clip.on = $('clipChk').checked; redraw(); break;
      case 'x': cutHere(); break;
      case '?': $('help').classList.toggle('show'); break;
      case 'w': case 'a': case 's': case 'd': case 'q': case 'e': A.keys[k.toLowerCase()] = true; A.keys.shift = ev.shiftKey; break;
    }
  }
  function onKeyUp(ev) { var k = ev.key.toLowerCase(); if (A.keys[k]) delete A.keys[k]; A.keys.shift = ev.shiftKey; }
  function fly(dt) {
    var K = A.keys, any = K.w || K.a || K.s || K.d || K.q || K.e;
    if (!any || typing()) return false;
    var sp = A.span * 0.25 * (K.shift ? 4 : 1) * dt, f = fwd(), r = camRight(), c = A.cam;
    var m = [0, 0, 0];
    for (var a = 0; a < 3; a++) {
      m[a] = f[a] * ((K.w ? 1 : 0) - (K.s ? 1 : 0)) + r[a] * ((K.d ? 1 : 0) - (K.a ? 1 : 0)) + (a === 1 ? (K.e ? 1 : 0) - (K.q ? 1 : 0) : 0);
      c.target[a] += m[a] * sp;
    }
    return true;
  }
  function setTool(t) { A.tool = t; $('toolMove').className = t === 'move' ? 'on' : ''; $('toolResize').className = t === 'resize' ? 'on' : ''; redraw(); }
  function setCollide(on) {
    A.collide = on;
    $('btnCollide').className = on ? 'on' : '';
    $('btnCollide').textContent = on ? 'Collision on' : 'Collision off';
    say(on ? 'Collision on: a part stops where it first presses into another.' : 'Collision off: parts pass through each other.');
  }

  /* ---- drawing ---------------------------------------------------------------------- */
  function tints() {
    var t = {};
    if (A.sel >= 0) G.subtree(A.doc, A.sel).forEach(function (i) { t[i] = [0.95, 0.65, 0.2, 0.42]; });
    if (A.hover >= 0 && !t[A.hover]) t[A.hover] = [0.4, 0.7, 1.0, 0.25];
    if (flashK >= 0 && performance.now() < flashUntil) t[flashK] = [0.95, 0.25, 0.2, 0.6];
    return t;
  }
  function draw() {
    view.draw({ doc: A.doc, cam: { eye: eye(), target: A.cam.target, fov: A.cam.fov }, span: A.span,
                clip: clipPlane(), hidden: A.hidden, tint: tints(), game: A.showGame });
    drawOverlay();
  }
  /* A segment clipped to the near plane, in screen space. */
  function seg(a, b) {
    var V = view.V, nz = -view.near;
    function vz(p) { return V[2] * p[0] + V[6] * p[1] + V[10] * p[2] + V[14]; }
    var za = vz(a), zb = vz(b);
    if (za > nz && zb > nz) return null;
    if (za > nz) { var t = (nz - za) / (zb - za); a = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
    else if (zb > nz) { var t2 = (nz - zb) / (za - zb); b = [b[0] + (a[0] - b[0]) * t2, b[1] + (a[1] - b[1]) * t2, b[2] + (a[2] - b[2]) * t2]; }
    var pa = view.project(a), pb = view.project(b);
    return pa && pb ? [pa, pb] : null;
  }
  function line(a, b, col, w, dash) {
    var s = seg(a, b);
    if (!s) return;
    octx.strokeStyle = col; octx.lineWidth = w || 1.5;
    octx.setLineDash(dash || []);
    octx.beginPath(); octx.moveTo(s[0][0], s[0][1]); octx.lineTo(s[1][0], s[1][1]); octx.stroke();
  }
  function wireBox(lo, hi, col, w, M) {
    var P = [];
    for (var c = 0; c < 8; c++) {
      var p = [c & 1 ? hi[0] : lo[0], c & 2 ? hi[1] : lo[1], c & 4 ? hi[2] : lo[2]];
      P.push(M ? G.apply(M, p) : p);
    }
    [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]].forEach(function (e) { line(P[e[0]], P[e[1]], col, w); });
  }
  function dotAt(p, col, r) {
    var s = view.project(p);
    if (!s) return;
    octx.fillStyle = col; octx.beginPath(); octx.arc(s[0], s[1], r || 3, 0, Math.PI * 2); octx.fill();
  }
  function label(p, text, col) {
    var s = view.project(p);
    if (!s) return;
    octx.font = '11px system-ui, sans-serif'; octx.fillStyle = col || '#d6dde6';
    octx.fillText(text, s[0] + 5, s[1] - 5);
  }
  function drawOverlay() {
    var dpr = global.devicePixelRatio || 1, W = ov.clientWidth, H = ov.clientHeight;
    if (ov.width !== Math.round(W * dpr) || ov.height !== Math.round(H * dpr)) { ov.width = Math.round(W * dpr); ov.height = Math.round(H * dpr); }
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
    octx.clearRect(0, 0, W, H);
    if (!A.doc) return;
    /* What the game read, from the last check: dimmed once the model has
     * been edited since, because it is then a picture of the old model. */
    var r = A.check && A.check.read;
    if (r) {
      octx.globalAlpha = A.checkStale ? 0.35 : 1;
      r.berths.forEach(function (b) {
        wireBox(b.box.lo, b.box.hi, '#f2e06a', 1.2);
        label([(b.box.lo[0] + b.box.hi[0]) / 2, b.box.hi[1], (b.box.lo[2] + b.box.hi[2]) / 2], b.node, '#f2e06a');
        if (b.via) {
          var ride = b.ride || [];
          for (var i = 0; i + 1 < b.via.length; i++) {
            var on = ride.length === 2 && i >= ride[0] && i < ride[1];
            line(b.via[i], b.via[i + 1], on ? '#58d36b' : '#5aa9ff', on ? 3 : 2);
          }
          b.via.forEach(function (p) { dotAt(p, '#5aa9ff', 2.5); });
        }
      });
      r.lifts.forEach(function (l) {
        wireBox(l.low.lo, l.low.hi, '#e0a63a', 1.5);
        wireBox(l.high.lo, l.high.hi, '#e5504f', 1.5);
      });
      r.entrances.forEach(function (e) { wireBox(e.box.lo, e.box.hi, '#4fd6d6', 1.5); });
      octx.globalAlpha = 1;
    }
    if (A.showGame) return;
    /* The selection's box, and its handles. */
    if (A.sel >= 0) {
      var b2 = partBox(A.sel);
      if (!b2.empty) wireBox(b2.lo, b2.hi, '#ffb84a', 1.2, A.doc.world[A.sel]);
      handles().forEach(function (h) {
        octx.setLineDash([]);
        octx.strokeStyle = h.col; octx.fillStyle = h.col; octx.lineWidth = 3;
        octx.beginPath(); octx.moveTo(h.from[0], h.from[1]); octx.lineTo(h.to[0], h.to[1]); octx.stroke();
        if (h.kind === 'move') {
          var ang = Math.atan2(h.to[1] - h.from[1], h.to[0] - h.from[0]);
          octx.beginPath();
          octx.moveTo(h.to[0] + Math.cos(ang) * 9, h.to[1] + Math.sin(ang) * 9);
          octx.lineTo(h.to[0] + Math.cos(ang + 2.5) * 8, h.to[1] + Math.sin(ang + 2.5) * 8);
          octx.lineTo(h.to[0] + Math.cos(ang - 2.5) * 8, h.to[1] + Math.sin(ang - 2.5) * 8);
          octx.fill();
          octx.font = 'bold 11px system-ui'; octx.fillText('XYZ'[h.a], h.to[0] + Math.cos(ang) * 14 - 3, h.to[1] + Math.sin(ang) * 14 + 4);
        } else {
          octx.fillRect(h.to[0] - 5, h.to[1] - 5, 10, 10);
        }
      });
    }
  }
  function loop(now) {
    var dt = Math.min(0.1, (now - (loop.t || now)) / 1000);
    loop.t = now;
    if (fly(dt)) needDraw = true;
    if (needDraw && A.doc) { needDraw = false; draw(); }
    requestAnimationFrame(loop);
  }

  /* ---- start ------------------------------------------------------------------------ */
  function start() {
    var gl = $('gl');
    gl.tabIndex = 0;
    try { view = new View(gl); } catch (e) { say(String(e.message || e), 'warn'); return; }
    ov = $('ov'); octx = ov.getContext('2d');
    $('hint').textContent = 'GPU: ' + view.adapter + ' · ? for controls';
    gl.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    gl.addEventListener('wheel', onWheel, { passive: false });
    gl.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('resize', redraw);
    window.addEventListener('beforeunload', function (e) { if (A.dirty) { e.preventDefault(); e.returnValue = ''; } });
    $('modelSel').onchange = function () { open(this.value); };
    $('btnSave').onclick = save; $('btnSaveAs').onclick = saveAs; $('btnCheck').onclick = check; $('btnUse').onclick = useInGame;
    $('btnUndo').onclick = undo; $('btnRedo').onclick = redo;
    $('btnGame').onclick = function () { A.showGame = !A.showGame; updateButtons(); redraw(); say(A.showGame ? 'Showing the model as the game builds it (from the last check). Read-only.' : 'Showing your model.'); };
    $('btnHelp').onclick = function () { $('help').classList.toggle('show'); };
    $('toolMove').onclick = function () { setTool('move'); };
    $('toolResize').onclick = function () { setTool('resize'); };
    $('btnCollide').onclick = function () { setCollide(!A.collide); };
    $('partSearch').oninput = buildTree;
    $('clipChk').onchange = function () { A.clip.on = this.checked; redraw(); };
    $('clipFlip').onchange = function () { A.clip.flip = this.checked; redraw(); };
    $('clipPos').oninput = function () { A.clip.t = this.value / 1000; if (!A.clip.on) { A.clip.on = true; $('clipChk').checked = true; } redraw(); };
    ['clipX', 'clipY', 'clipZ'].forEach(function (id, a) { $(id).onclick = function () { setClipAxis(a); redraw(); }; });
    $('clipHere').onclick = cutHere;
    $('partAxesChk').onchange = redraw;
    requestAnimationFrame(loop);
    loadList().catch(function (e) { say('Could not reach the workshop server: ' + e, 'warn'); });
  }
  global.Workshop = { A: A, open: open, select: select, pick: pick, check: check, nudge: nudge, setTool: setTool,
                      frameSel: frameSel, frameAll: frameAll, draw: function () { draw(); }, beginEdit: beginEdit,
                      applyMove: applyMove, applyResize: applyResize, finishEdit: finishEdit, duplicate: duplicate, del: del, undo: undo,
                      cutHere: cutHere, handles: function () { return handles(); }, save: save };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})(window);
