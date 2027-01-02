/* designer.js - the station and ship designer (2026-12-19).
 *
 * Astra: "I want a planetary station designer tool, one for in orbit, and
 * one for floating on water or high density atmospheric cloud layers" -
 * and, approving the plan, a Ship mode, with "every current ship type,
 * module type, and ship subsystem" as its own section and "a power
 * flow-chart, where power has to go from the reactor room outward".
 *
 * Opened by the launcher: index.html?dev=1&design=ground|orbit|floating|ship
 * (&plan=<name>). The game boots its seed as usual and this takes the
 * screen and the input; no save is read or written while it is open
 * (save.js store). Everything it does to a plan goes through StationPlans,
 * so every refusal there reaches the screen in words (G.designer.msg).
 *
 * This file is the state, the actions, the keys and the pointer. The screen
 * is designerui.js; what an edit does to a plan is planedit.js.
 *
 * EVERY EDIT GOES THROUGH edit(), which keeps the plan as it was before it,
 * so undo brings back anything - a deleted room, or the whole design that
 * was open before another was opened over it (2026-12-28).
 *
 * THE ORDER, Astra 2026-12-19: "After the entryway and ship pathing, then
 * crew elevators and catwalks can be added." The crew ways stay greyed in
 * the palette, with the reason, until the entry and every ship path pass.
 */
(function (global) {
  'use strict';
  var SP = function () { return global.StationPlans; };

  var PE = function () { return global.PlanEdit; }, UI = function () { return global.DesignerUI; };
  var UNDO_MOST = 100;
  /* "As they are typically found": each group's usual arrangement, placed
   * as one unit and editable afterwards. Offsets in metres from the click,
   * doors by index into the list. */
  function stamps() {
    var P = SP().PIECES, L = P.berthL, M = P.berthM, S = P.berthS;
    return {
      berthRow: { group: 'berths', label: 'Berth row (L, M, S off a spine)',
        pieces: [
          { id: 'spine', dx: 0, dz: 0, size: { w: 4, d: L.d + M.d + S.d } },
          { id: 'berthL', dx: 4, dz: 0 },
          { id: 'berthM', dx: 4, dz: L.d },
          { id: 'berthS', dx: 4, dz: L.d + M.d }
        ], doors: [[0, 1], [0, 2], [0, 3]] },
      concourseBlock: { group: 'concourses', label: 'Concourse block (hall, bar, crew hall, market)',
        pieces: [
          { id: 'concourse', dx: 0, dz: 0 },
          { id: 'bar', dx: 0, dz: 22 },
          { id: 'crewhall', dx: 14, dz: 22 },
          { id: 'market', dx: 28, dz: 0 }
        ], doors: [[0, 1], [0, 2], [0, 3]] },
      liftCore: { group: 'elevators', label: 'Lift core (cargo lift beside a passenger lift)',
        pieces: [
          { id: 'cargolift', dx: 0, dz: 0, allDecks: true },
          { id: 'lift', dx: 6, dz: 0, allDecks: true }
        ], doors: [[0, 1]] }
    };
  }

  /* ---- opening and closing ---------------------------------------------- */
  function open(G, mode, planName) {
    var kinds = SP().MODES[mode];
    if (!kinds) return { ok: false, why: 'there is no "' + mode + '" designer' };
    var d = G.designer = {
      mode: mode, kinds: kinds, plan: SP().blank(kinds[0], 'untitled'),
      deck: 'd0', group: 'entry', pieceId: null, stampId: null, rot: 0,
      sel: null, doorFrom: null, doorMode: false, doorKind: 'door', power: false,
      cam: mode === 'ship' ? { x: 0, z: 0, scale: 14 } : { x: 0, z: 60, scale: 3 }, check: null, msg: '', hot: [], drag: null, mouse: null,
      hall: false, ladder: false, hallFrom: null, hallW: mode === 'ship' ? 1.5 : 4, undo: [], redo: [], dirty: false, savedAs: null, scroll: {}, ask: null
    };
    recheck(G);
    if (planName) d.msg = 'opening ' + planName + '...';
    if (planName) openPlan(G, planName);
    return { ok: true };
  }
  function close(G) { G.designer = null; }
  function isOpen(G) { return !!(G && G.designer); }

  function recheck(G) {
    var d = G.designer;
    /* A throw here would stop every later key and click (review,
     * 2026-12-19); parse refuses what used to cause one, and this keeps
     * the designer alive if anything ever does. */
    try {
      d.check = SP().check(d.plan);
      d.powerChart = SP().power(d.plan);
      d.unlocked = d.check.entry.ok && d.check.ships.ok;
      var ship = d.plan.kind === 'ship' && d.plan.pieces.length && global.CustomHull;
      d.bill = ship ? global.CustomHull.cost(d.plan) : null;
      /* Everything between this drawing and a ship a yard would build:
       * the checks above and what a hull needs besides (customhull.js). */
      d.unbuilt = ship ? global.CustomHull.problems(d.plan) : null;
    } catch (e) {
      d.bill = null; d.unbuilt = null;
      d.check = { ok: false, entry: { ok: false }, ships: { ok: false, paths: {} }, reach: { ok: false }, problems: [{ why: 'the checks failed: ' + e.message }] };
      d.powerChart = null; d.unlocked = false;
    }
  }
  /* `bad`: a refusal, which the screen shows in red. */
  function say(G, t, bad) { G.designer.msg = t || ''; G.designer.msgBad = !!bad; }

  /* ---- undo ------------------------------------------------------------------ */
  function keep(d) { return { text: SP().stringify(d.plan), deck: d.deck, savedAs: d.savedAs, dirty: d.dirty }; }
  function edit(G, fn) {
    var d = G.designer;
    if (d.editing) return fn();                        // one step, however many edits are in it
    var was = keep(d), out;
    d.editing = true;
    try { out = fn(); } finally { d.editing = false; }
    if (SP().stringify(d.plan) !== was.text) {
      d.undo.push(was);
      if (d.undo.length > UNDO_MOST) d.undo.shift();
      d.redo = [];
      if (d.fresh) d.fresh = false; else d.dirty = true;
    }
    return out;
  }
  function putBack(G, k) {
    var d = G.designer;
    d.plan = JSON.parse(k.text); d.savedAs = k.savedAs; d.dirty = k.dirty;
    d.deck = d.plan.decks.some(function (q) { return q.id === k.deck; }) ? k.deck : d.plan.decks[0].id;
    if (!SP().byUid(d.plan, d.sel)) d.sel = null;
    d.doorFrom = null; d.hallFrom = null; d.drag = null; d.route = null;
    recheck(G);
  }
  function undo(G) {
    var d = G.designer, k = d.undo.pop();
    if (!k) { say(G, 'nothing to undo', true); return false; }
    d.redo.push(keep(d)); putBack(G, k); say(G, 'undone');
    return true;
  }
  function redo(G) {
    var d = G.designer, k = d.redo.pop();
    if (!k) { say(G, 'nothing to redo', true); return false; }
    d.undo.push(keep(d)); putBack(G, k); say(G, 'done again');
    return true;
  }

  /* ---- actions (the keys and the clicks call these; so do the tests) ---- */
  function pick(G, pieceId) {
    var d = G.designer, def = SP().PIECES[pieceId];
    if (!def) { say(G, 'there is no piece called "' + pieceId + '"'); return false; }
    if (def.kinds.indexOf(d.plan.kind) < 0) { say(G, def.label + ' does not belong in a ' + d.plan.kind + ' plan'); return false; }
    if (def.group === 'crewways' && !d.unlocked) {
      say(G, def.label + ' can only go in after the entry and the ship paths are done');
      return false;
    }
    setTool(G, 'select'); d.pieceId = pieceId; d.group = def.group;
    say(G, def.label + (SP().resizable(d.plan, pieceId) ? ' - click to place it, or drag to size it. Escape when done' : ' - click to place it. Escape when done'));
    return true;
  }
  function stamp(G, stampId) {
    var st = stamps()[stampId];
    if (!st) { say(G, 'there is no stamp called "' + stampId + '"'); return false; }
    setTool(G, 'select'); G.designer.stampId = stampId;
    say(G, st.label + ' - click to place');
    return true;
  }
  /* One tool at a time. 'select' is also what is left when the others go. */
  function setTool(G, t) {
    var d = G.designer;
    d.pieceId = null; d.stampId = null; d.doorFrom = null; d.hallFrom = null; d.drag = null; d.route = null;
    d.doorMode = t === 'door'; d.hall = t === 'hall'; d.ladder = t === 'ladder';
    say(G, t === 'door' ? DOOR_LABEL[d.doorKind] + 's: click a wall two rooms share, or a door to take it out' :
           t === 'hall' ? 'hallway: drag from one room to another' :
           t === 'ladder' ? 'ladder: click in a room that has another under it' : '');
  }
  function tool(d) { return d.doorMode ? 'door' : d.hall ? 'hall' : d.ladder ? 'ladder' : d.pieceId || d.stampId ? 'place' : 'select'; }

  /* Put the picked piece (or stamp) down with its south-west corner at
   * (x, z). `size` stretches a resizable piece. */
  function placeAt(G, x, z, size) { return edit(G, function () { return placeAt1(G, x, z, size); }); }
  function placeAt1(G, x, z, size) {
    var d = G.designer, sp = SP();
    x = SP().cm(x); z = SP().cm(z);
    if (d.stampId) return placeStamp(G, d.stampId, x, z);
    if (!d.pieceId) { say(G, 'pick a piece from the palette first'); return null; }
    var def = sp.PIECES[d.pieceId];
    /* A lift takes in every deck it can from this one, up and down. */
    var decks = d.deck;
    if (def.joinsDecks && d.plan.decks.length > 1) {
      var q = size || sp.sizeOf(d.pieceId, d.plan.kind), w = d.rot ? q.d : q.w, h = d.rot ? q.w : q.d;
      decks = PE().reach(d.plan, { x0: x, x1: x + w, z0: z, z1: z + h }, d.deck);
    }
    var r = sp.place(d.plan, d.pieceId, x, z, decks, d.rot, size);
    if (!r.ok) { say(G, r.why, true); return null; }
    d.sel = r.piece.uid;
    var n = PE().connect(d.plan, r.piece.uid).length;
    recheck(G);
    var ends = r.piece.decks, runs = ends.length > 1 ? ' from ' + PE().deckLabel(d.plan, ends[0]) + ' to ' + PE().deckLabel(d.plan, ends[ends.length - 1]) : '';
    say(G, def.label + ' placed' + runs + (n ? ', with ' + (n === 1 ? 'a door' : n + ' doors') : sp.isWalk(r.piece) && d.plan.pieces.length > 1 ? ' - it touches nothing yet, so it has no door' : ''));
    return r.piece;
  }
  function placeStamp(G, stampId, x, z) {
    var d = G.designer, sp = SP(), st = stamps()[stampId], made = [];
    var allDecks = d.plan.decks.length > 1 ? d.plan.decks.map(function (k) { return k.id; }) : d.deck;
    for (var i = 0; i < st.pieces.length; i++) {
      var s = st.pieces[i];
      var r = sp.place(d.plan, s.id, x + s.dx, z + s.dz, s.allDecks ? allDecks : d.deck, 0, s.size);
      if (!r.ok) {
        made.forEach(function (p) { sp.remove(d.plan, p.uid); });
        say(G, st.label + ': ' + r.why, true);
        recheck(G);
        return null;
      }
      made.push(r.piece);
    }
    st.doors.forEach(function (pr) { sp.addDoor(d.plan, made[pr[0]].uid, made[pr[1]].uid); });
    PE().connect(d.plan, made[0].uid);
    recheck(G);
    say(G, st.label + ' placed');
    return made;
  }
  /* A drag is already in world axes, so a dragged size goes down unturned
   * whatever R says (review, 2026-12-19: a 30 x 4 drag with R on became
   * a 4 x 30 piece somewhere it was not drawn). */
  function placeDragged(G, x0, z0, x1, z1) {
    var d = G.designer, def = d.pieceId ? SP().PIECES[d.pieceId] : null;
    var dx = Math.abs(x1 - x0), dz = Math.abs(z1 - z0);
    if (def && SP().resizable(d.plan, d.pieceId) && Math.min(dx, dz) >= (d.plan.kind === 'ship' ? SP().doorNeeds(d.plan, 'door') : 2) - 1e-6) {
      var rot = d.rot; d.rot = 0;
      var r = placeAt(G, Math.min(x0, x1), Math.min(z0, z1), { w: PE().toGrid(d.plan, dx), d: PE().toGrid(d.plan, dz) });
      d.rot = rot;
      return r;
    }
    return placeAt(G, x0, z0);
  }
  /* R turns what is in hand; with nothing in hand, the selected room. */
  function rotate(G) {
    var d = G.designer;
    if (d.sel && tool(d) === 'select') return change(G, function () { return PE().turn(d.plan, d.sel); }, 'turned');
    turnHand(G);
  }
  function turnHand(G) { G.designer.rot = G.designer.rot ? 0 : 90; say(G, 'turned ' + (G.designer.rot ? '90 degrees' : 'back')); }
  function del(G) { return edit(G, function () { return del1(G); }); }
  function del1(G) {
    var d = G.designer;
    if (!d.sel) { say(G, 'nothing is selected', true); return false; }
    var p = SP().byUid(d.plan, d.sel), r = SP().remove(d.plan, d.sel);
    if (!r.ok) { say(G, r.why); return false; }
    d.sel = null;
    recheck(G);
    say(G, (p ? SP().label(p) : 'piece') + ' removed, with its doors');
    return true;
  }
  var DOOR_LABEL = { door: 'door', blast: 'blast door', airlock: 'airlock', hatch: 'hatch' };
  function door(G, a, b, kind) {
    var r = edit(G, function () { return SP().addDoor(G.designer.plan, a, b, kind || G.designer.doorKind || 'door'); });
    if (!r.ok) { say(G, r.why, true); return false; }
    recheck(G);
    say(G, DOOR_LABEL[r.door.kind] + ' added');
    return true;
  }
  /* Up and down the decks as they stand, whatever order they were made in. */
  function deck(G, step) {
    var d = G.designer, ids = PE().sorted(d.plan);
    toDeck(G, ids[Math.max(0, Math.min(ids.length - 1, ids.indexOf(d.deck) + step))]);
  }
  function toDeck(G, id) {
    var d = G.designer;
    if (PE().sorted(d.plan).indexOf(id) < 0) return;      // a row clicked as its deck went
    d.deck = id; d.doorFrom = null; d.hallFrom = null; d.route = null;
    say(G, PE().deckLabel(d.plan, id) + ', ' + (PE().sorted(d.plan).indexOf(id) + 1) + ' of ' + d.plan.decks.length);
  }
  /* N: under the lowest. addDeck: above (-1) or below (1) the one on screen. */
  function newDeck(G) { var ids = PE().sorted(G.designer.plan); return addDeck(G, 1, ids[ids.length - 1]); }
  function addDeck(G, dir, by) {
    var d = G.designer;
    return change(G, function () {
      var r = PE().addDeck(d.plan, by || d.deck, dir);
      if (r.ok) { d.deck = r.id; r.say = 'deck added' + (r.carried ? ', and ' + (r.carried === 1 ? 'the lift or stair' : r.carried + ' lifts and stairs') + ' carried on to it' : ''); }
      return r;
    });
  }
  function dropDeck(G) {
    var d = G.designer, ids = PE().sorted(d.plan), i = ids.indexOf(d.deck);
    return change(G, function () {
      var r = PE().removeDeck(d.plan, d.deck);
      if (r.ok) d.deck = ids[i + 1] || ids[i - 1];
      return r;
    }, 'deck removed');
  }

  /* One edit from planedit.js: done, checked, and said - or refused. */
  function change(G, fn, done) {
    var r = edit(G, fn);
    G.designer.route = null;
    recheck(G);
    say(G, r.ok ? r.say || done || '' : r.why, !r.ok);
    return r.ok;
  }
  function doorsSaid(r, what) {
    if (r.ok) r.say = what + (r.made ? ', and joined by ' + (r.made === 1 ? 'a door' : r.made + ' doors') : '') + (r.gone ? ' - ' + (r.gone === 1 ? 'a door' : r.gone + ' doors') + ' no longer fitted and went' : '');
    return r;
  }
  function moveTo(G, uid, x, z) { return change(G, function () { return doorsSaid(PE().move(G.designer.plan, uid, x, z), 'moved'); }); }
  function resizeTo(G, uid, box) { return change(G, function () { return doorsSaid(PE().resize(G.designer.plan, uid, box), 'resized'); }); }
  function copySel(G) {
    var d = G.designer;
    return change(G, function () { var r = PE().copy(d.plan, d.sel); if (r.ok) d.sel = r.piece.uid; return r; }, 'copied beside it');
  }
  function hallway(G, a, b) {
    var d = G.designer;
    return change(G, function () {
      var r = PE().hallway(d.plan, a, b, d.hallW, d.deck);
      if (r.ok) { d.sel = r.uids[0]; r.say = 'hallway laid, with a door at each end'; }
      return r;
    });
  }
  function ladderAt(G, x, z, up) {
    var d = G.designer;
    return change(G, function () {
      var r = PE().ladder(d.plan, x, z, d.deck, up ? -1 : 1);
      /* The bottom deck has only an up. */
      if (!r.ok && !up) { var u = PE().ladder(d.plan, x, z, d.deck, -1); if (u.ok) { r = u; r.say = 'ladder up'; } }
      return r;
    }, up ? 'ladder up' : 'ladder down');
  }
  /* The selected lift's top (0) or bottom (1) deck, a deck up or down. */
  function spanStep(G, end, by) {
    var d = G.designer, p = SP().byUid(d.plan, d.sel), ids = PE().sorted(d.plan);
    if (!p) return false;
    var on = p.decks.map(function (k) { return ids.indexOf(k); }).sort(function (a, b) { return a - b; });
    var t = [on[0], on[on.length - 1]];
    t[end] = Math.max(0, Math.min(ids.length - 1, t[end] + by));
    if (t[0] > t[1]) return false;
    return change(G, function () { return PE().span(d.plan, p.uid, ids[t[0]], ids[t[1]]); }, SP().label(p) + ' runs from ' + PE().deckLabel(d.plan, ids[t[0]]) + ' to ' + PE().deckLabel(d.plan, ids[t[1]]));
  }
  /* Bring everything on this deck into view. */
  function fit(G) {
    var d = G.designer, on = d.plan.pieces.filter(function (p) { return p.decks.indexOf(d.deck) >= 0; });
    if (!on.length) on = d.plan.pieces;
    if (!on.length) return;
    var b = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
    on.forEach(function (p) { b.x0 = Math.min(b.x0, p.x0); b.x1 = Math.max(b.x1, p.x1); b.z0 = Math.min(b.z0, p.z0); b.z1 = Math.max(b.z1, p.z1); });
    var nose = d.plan.kind === 'ship' && global.CustomDeck ? global.CustomDeck.noseBox(d.plan) : null;
    if (nose && nose.deck === d.deck) b.z1 = Math.max(b.z1, nose.z1);
    var v = UI().view(G, d.W || 1366, d.H || 768);
    d.cam.x = (b.x0 + b.x1) / 2; d.cam.z = (b.z0 + b.z1) / 2;
    d.cam.scale = clampScale(Math.min(v.gw / (b.x1 - b.x0 + 2), v.gh / (b.z1 - b.z0 + 2)) * 0.94);
  }
  function clampScale(s) { return Math.max(0.2, Math.min(60, s)); }
  /* To the room a problem is about. */
  function show(G, uid) {
    var d = G.designer, p = SP().byUid(d.plan, uid);
    if (!p) return;
    setTool(G, 'select');
    if (p.decks.indexOf(d.deck) < 0) d.deck = p.decks[0];
    d.sel = uid;
    d.cam.x = (p.x0 + p.x1) / 2; d.cam.z = (p.z0 + p.z1) / 2;
    say(G, SP().label(p));
  }
  function setKind(G, kind) {
    var d = G.designer;
    if (d.kinds.indexOf(kind) < 0) { say(G, 'this designer makes ' + d.kinds.join(' or ') + ' plans'); return false; }
    if (d.plan.pieces.length) { say(G, 'the kind is chosen before the first piece goes down'); return false; }
    d.plan.kind = kind;
    recheck(G);
    say(G, 'a ' + kind + ' plan');
    return true;
  }


  /* ---- naming, saving, opening (Task 8) ------------------------------------
   * On a developer's Electron run, PlansBridge (electron/game-preload.js)
   * saves into data/stations/<kind>/ in the repo; anywhere else the plan is
   * offered as a file to download. A plan that does not pass its checks is
   * saved as a draft - and the message says why - and the bake leaves it
   * out, so the game never builds from it. */
  function rename(G, name) {
    name = String(name || '').trim();
    var nm = G.designer.naming;
    if (nm && nm.what) {
      if (name && !SP().okName(name)) { say(G, 'a name is one short line, 40 letters at most', true); return false; }
      edit(G, function () { if (name) nm.what.name = name; else delete nm.what.name; });
      say(G, name ? 'named ' + name : 'back to its own name');
      return true;
    }
    if (!/^[a-z0-9][a-z0-9 _-]{0,47}$/i.test(name)) { say(G, 'a plan name is letters, numbers, spaces, - and _, 48 at most', true); return false; }
    edit(G, function () { G.designer.plan.name = name; });
    say(G, 'named ' + name);
    return true;
  }
  /* Naming on the canvas (review, 2026-12-19): Electron's prompt() does
   * not work, and a plan saved untitled would overwrite the last one. T
   * names; S on an untitled plan asks first, then saves on Enter. */
  function startNaming(G, thenSave, what) {
    if (what) { G.designer.naming = { text: what.name || '', what: what }; say(G, 'type a name, Enter to keep it, Escape to leave it'); return; }
    G.designer.naming = { text: G.designer.plan.name === 'untitled' ? '' : G.designer.plan.name, thenSave: !!thenSave };
    say(G, 'type a name, Enter to keep it, Escape to leave it');
  }
  function namingKey(G, k, e) {
    var nm = G.designer.naming;
    if (k === 'Escape') { G.designer.naming = null; say(G, 'name unchanged'); return true; }
    if (k === 'Enter') {
      if (!rename(G, nm.text)) return true;
      G.designer.naming = null;
      if (nm.thenSave) save(G);
      return true;
    }
    /* The game's own copy and paste, as every typed line has (clipboard.js). */
    global.GameClip.fieldKey(nm, 'text', e || { key: k }, { max: 48 });
    if (nm.clipSay) say(G, nm.clipSay);
    return true;
  }
  function save(G) {
    var d = G.designer, sp = SP();
    if (d.page === 'rules') return saveRules(G);
    if (d.plan.name === 'untitled') { startNaming(G, true); return true; }
    var fin = sp.finished(d.plan), text = sp.stringify(d.plan), name = d.plan.name;
    var draft = fin.ok ? '' : ' as a draft - ' + fin.why;
    if (global.PlansBridge) {
      say(G, 'saving ' + name + '...');
      var write = function () {
        return global.PlansBridge.save(d.plan.kind, name, text).then(function (r) {
          if (r.ok) saved(d, name, text);
          say(G, r.ok ? 'saved ' + name + draft : r.why, !r.ok);
        });
      };
      /* Its own file: saved. Another design's: asked first. Windows and
       * macOS take "Ring" and "ring" for one file. */
      if (d.savedAs && d.savedAs.toLowerCase() === name.toLowerCase()) { write(); return true; }
      global.PlansBridge.list(d.plan.kind).then(function (r) {
        var there = r.ok && r.names.some(function (n) { return n.toLowerCase() === name.toLowerCase(); });
        if (!there) return write();
        say(G, 'not saved yet');
        d.ask = { text: 'There is already a design called ' + name + '. Replace it with this one?', yes: 'Replace it', no: 'Keep both', onYes: write, onNo: function () { startNaming(G, true); } };
      });
      return true;
    }
    d.download = { name: name + '.json', text: text };
    offerDownload(d.download);
    saved(d, name, text);
    say(G, 'no plans folder here (a developer\'s Electron run has one) - downloaded ' + name + '.json' + draft);
    return true;
  }
  function saved(d, name, text) { d.savedAs = name; if (SP().stringify(d.plan) === text) d.dirty = false; }
  function offerDownload(dl) {
    var doc = global.document;
    if (!doc || !doc.createElement || typeof global.Blob !== 'function' || !global.URL || !global.URL.createObjectURL) return;
    var a = doc.createElement('a');
    a.href = global.URL.createObjectURL(new global.Blob([dl.text], { type: 'application/json' }));
    a.download = dl.name;
    if (global.FullScreen) global.FullScreen.picking();
    doc.body.appendChild(a); a.click(); doc.body.removeChild(a);
  }
  function adopt(G, text, from, savedAs) {
    var r = SP().parse(text);
    if (!r.ok) { say(G, (from || 'that plan') + ': ' + r.why, true); return false; }
    if (G.designer.kinds.indexOf(r.plan.kind) < 0) { say(G, 'that is a ' + r.plan.kind + ' plan - open it in its own designer', true); return false; }
    takeUp(G, r.plan, savedAs || null);
    say(G, 'opened ' + r.plan.name + ' - Undo brings back what was here');
    return true;
  }
  /* Put another plan on the table. The one that was there is one undo away. */
  function takeUp(G, plan, savedAs) {
    var d = G.designer;
    edit(G, function () {
      d.plan = plan; d.fresh = true;
    });
    d.fresh = false; d.dirty = false; d.savedAs = savedAs; d.sel = null; d.page = null; d.ask = null;
    d.deck = PE().sorted(plan)[0];
    setTool(G, 'select');
    recheck(G);
    fit(G);
  }
  /* A drawing kept from before (yarddesign.js): on the table as it was left. */
  function resume(G, plan) {
    takeUp(G, plan, null);
    G.designer.dirty = true; G.designer.undo = [];
    say(G, plan.name + ', as you left it');
  }
  function fresh(G) {
    var d = G.designer;
    takeUp(G, SP().blank(d.plan.kind, 'untitled'), null);
    say(G, 'a new design - Undo brings back what was here');
  }
  /* One of the game's own ships, as a copy to work on. */
  function openShip(G, hullId) {
    var r = global.ShipPlans ? global.ShipPlans.fromHull(hullId) : { ok: false, why: 'the ships are not loaded' };
    if (!r.ok) { say(G, r.why, true); return false; }
    takeUp(G, r.plan, null);
    G.designer.dirty = true;
    say(G, r.plan.name + ' - the game\'s own ship is not changed by anything you do here');
    return true;
  }
  function openPlan(G, name) {
    var d = G.designer;
    if (!global.PlansBridge) { say(G, 'no plans folder here - use O to load a file'); return false; }
    var kinds = d.kinds.slice();
    (function next() {
      var k = kinds.shift();
      if (!k) { say(G, 'there is no plan called ' + name + ' for this designer'); return; }
      global.PlansBridge.load(k, name).then(function (r) { if (r.ok) adopt(G, r.text, name, name); else next(); });
    })();
    return true;
  }
  /* The Open window: saved designs, the game's ships, or a file. */
  function openList(G) {
    var d = G.designer;
    d.openList = [];
    if (global.PlansBridge) d.kinds.forEach(function (k) {
      global.PlansBridge.list(k).then(function (r) { if (r.ok) r.names.forEach(function (n) { d.openList.push(n); }); });
    });
    d.page = 'open'; d.scroll.saved = 0; d.scroll.ships = 0;
    say(G, 'pick a design to open');
    return true;
  }
  function openFile(G) {
    var doc = global.document;
    if (!doc || !doc.createElement) { say(G, 'no file can be picked from here', true); return false; }
    var inp = doc.createElement('input');
    inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = function () {
      var f = inp.files && inp.files[0]; if (!f) return;
      if (f.size > 4e6) { say(G, f.name + ' is too big to be a plan', true); return; }
      f.text().then(function (t) { adopt(G, t, f.name); });
    };
    if (global.FullScreen) global.FullScreen.picking();
    inp.click();
    return true;
  }

  /* ---- the rule settings page ---------------------------------------------- */
  var ROLES = ['orbital', 'highport', 'refinery', 'shipyard', 'agri', 'mining', 'reprocessing', 'milfuel', 'carrier', 'fab'];
  function ensureRules(G) {
    var d = G.designer;
    if (d.rules) return d.rules;
    d.rules = JSON.parse(JSON.stringify((global.STATION_PLANS && global.STATION_PLANS.rules) || {}));
    if (global.PlansBridge) global.PlansBridge.loadRules().then(function (r) { try { if (r.ok) d.rules = JSON.parse(r.text); } catch (e) { /* keep */ } });
    return d.rules;
  }
  /* A partial or broken rules file (review, 2026-12-19) is filled in from
   * the defaults, so the page always has every field to draw. */
  function kindRules(G) {
    var d = G.designer, all = ensureRules(G), k = d.plan.kind, have = all[k], base = SP().rules(k);
    if (!have || typeof have !== 'object') { all[k] = base; return base; }
    if (!have.berths || typeof have.berths !== 'object') have.berths = base.berths;
    ['L', 'M', 'S'].forEach(function (z) { if (!Array.isArray(have.berths[z]) || have.berths[z].length !== 2) have.berths[z] = base.berths[z]; });
    if (typeof have.largestNearEntry !== 'boolean') have.largestNearEntry = base.largestNearEntry;
    if (typeof have.share !== 'number') have.share = base.share;
    return have;
  }
  function ruleStep(G, size, end, by) {
    var r = kindRules(G), b = r.berths[size];
    var v = Math.max(0, Math.min(12, b[end] + by));
    if (end === 0 && v > b[1]) v = b[1];
    if (end === 1 && v < b[0]) v = b[0];
    b[end] = v;
    say(G, size + ' berths: ' + b[0] + ' to ' + b[1] + ' (S saves the rules)');
  }
  function toggleRole(G, role) {
    var s = G.designer.plan.suits, i = s.roles.indexOf(role);
    if (i >= 0) s.roles.splice(i, 1); else s.roles.push(role);
    say(G, 'marked for: ' + (s.roles.join(', ') || 'no roles yet'));
  }
  function toggleSize(G, size) {
    var s = G.designer.plan.suits, i = s.sizes.indexOf(size);
    if (i >= 0) s.sizes.splice(i, 1); else s.sizes.push(size);
  }
  /* How often a hand-made plan stands in: the kind's rule, the one share. */
  function shareStep(G, by) {
    var r = kindRules(G);
    r.share = Math.max(0, Math.min(1, Math.round((r.share + by) * 100) / 100));
    say(G, 'plans stand in for ' + Math.round(r.share * 100) + '% of ' + G.designer.plan.kind + ' ports (S saves the rules)');
  }
  function saveRules(G) {
    var text = JSON.stringify(ensureRules(G), null, 2) + '\n';
    if (global.PlansBridge) { global.PlansBridge.saveRules(text).then(function (r) { say(G, r.ok ? 'rules saved - npm run plans bakes them in' : r.why); }); return true; }
    G.designer.download = { name: 'rules.json', text: text };
    offerDownload(G.designer.download);
    say(G, 'no plans folder here - downloaded rules.json');
    return true;
  }

  /* Walk it: on foot from the way in, and to every deck by its own lifts,
   * stairs and ladders. Escape comes back to the deck you were on. */
  function walk(G) {
    var W = global.Walk, d = G.designer;
    if (!W) { say(G, 'the walking code is not loaded'); return false; }
    var plan = SP().walkAll(d.plan, d.deck);
    if (!plan.rooms.length) { say(G, 'nothing to walk on yet'); return false; }
    var w = W.start(plan);
    w.design = true; w.portName = d.plan.name;
    G.walk = w;
    say(G, 'walking ' + d.plan.name + ' - Escape to come back');
    return true;
  }
  function extraKey(G, k) {
    if (k === 's' || k === 'S') return save(G);
    if (k === 'w' || k === 'W') return walk(G);
    if (k === 'o' || k === 'O') return openList(G);
    if (k === 't' || k === 'T') { startNaming(G, false); return true; }
    if (k === 'u' || k === 'U') { G.designer.page = G.designer.page === 'rules' ? null : 'rules'; if (G.designer.page) ensureRules(G); return true; }
    return false;
  }

  function pieceAt(G, x, z) {
    var d = G.designer, hit = null;
    d.plan.pieces.forEach(function (p) {
      if (p.decks.indexOf(d.deck) < 0) return;
      if (x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1) {
        /* The smaller of two (a door-sized vestibule over a hall) wins. */
        if (!hit || (p.x1 - p.x0) * (p.z1 - p.z0) < (hit.x1 - hit.x0) * (hit.z1 - hit.z0)) hit = p;
      }
    });
    return hit;
  }

  /* ---- input ---------------------------------------------------------------- */
  function key(G, k, e) {
    var d = G.designer;
    if (!d) return false;
    if (d.naming) return namingKey(G, k, e);
    if (d.ask) { if (k === 'Escape') d.ask = null; else if (k === 'Enter') answer(G, true); return true; }
    var shift = e && e.shiftKey, K = k.length === 1 ? k.toLowerCase() : k;
    if (e && (e.ctrlKey || e.metaKey)) {
      if ('zysod'.indexOf(K) < 0 || k.length !== 1) return false;
      if (e.preventDefault) e.preventDefault();
      if (K === 'z' && !shift) undo(G);
      else if (K === 'z' || K === 'y') redo(G);
      else if (K === 's') save(G);
      else if (K === 'o') openList(G);
      else copySel(G);
      return true;
    }
    if (k === 'Escape' && d.page) { d.page = null; say(G, ''); return true; }
    if (d.page === 'open' || d.page === 'help' || d.page === 'bill' || d.page === 'order') return true;
    if (K === 'r') rotate(G);
    else if (k === 'Delete' || k === 'Backspace') del(G);
    else if (K === 'd') setTool(G, d.doorMode ? 'select' : 'door');
    else if (K === 'h') setTool(G, d.hall ? 'select' : 'hall');
    else if (K === 'l') setTool(G, d.ladder ? 'select' : 'ladder');
    else if (K === 'v') setTool(G, 'select');
    else if (K === 'f') fit(G);
    else if (K === 'b' && d.doorMode) {
      var kinds = SP().DOOR_KINDS;
      setDoorKind(G, kinds[(kinds.indexOf(d.doorKind) + 1) % kinds.length]);
    }
    else if (K === 'p') togglePower(G);
    else if (k === 'PageUp') deck(G, -1);
    else if (k === 'PageDown') deck(G, 1);
    else if (K === 'n') newDeck(G);
    else if (K === 'k') { var i = d.kinds.indexOf(d.plan.kind); setKind(G, d.kinds[(i + 1) % d.kinds.length]); }
    else if (k === '?') d.page = 'help';
    else if (k === 'Escape') { setTool(G, 'select'); d.sel = null; }
    else if (k === 'ArrowLeft') d.cam.x -= 20 / d.cam.scale * (shift ? 5 : 1);
    else if (k === 'ArrowRight') d.cam.x += 20 / d.cam.scale * (shift ? 5 : 1);
    else if (k === 'ArrowUp') d.cam.z += 20 / d.cam.scale * (shift ? 5 : 1);
    else if (k === 'ArrowDown') d.cam.z -= 20 / d.cam.scale * (shift ? 5 : 1);
    else if (k === '+' || k === '=') d.cam.scale = clampScale(d.cam.scale * 1.25);
    else if (k === '-' || k === '_') d.cam.scale = clampScale(d.cam.scale / 1.25);
    else if (extraKey(G, k)) { /* save, walk, open, rules */ }
    else return false;
    return true;
  }
  function togglePower(G) { var d = G.designer; d.power = !d.power; say(G, d.power ? 'power: the flow from the reactor outward' : 'power layer off'); }
  function setDoorKind(G, kind) { setTool(G, 'door'); G.designer.doorKind = kind; setTool(G, 'door'); }
  function answer(G, yes) {
    var a = G.designer.ask; G.designer.ask = null;
    if (a) (yes ? a.onYes : a.onNo)();
  }

  /* How near counts as beside: a finger's width on the screen, and however
   * close the view is, never less than a gap a person could use - a slot
   * half a metre wide between two rooms is a miss, not a choice. Shift
   * held puts a room exactly where the pointer is. */
  function tol(d) {
    if (d.free) return 0;
    var ship = d.plan.kind === 'ship';
    return Math.max(ship ? 1.2 : 3, Math.min(ship ? 3 : 25, 22 / d.cam.scale));
  }

  /* What would happen if the pointer let go here: the box, whether it can go
   * there, and what it would join. The screen draws it; mouse-up does it. */
  function ghost(G) {
    var d = G.designer, sp = SP(), m = d.at;
    if (!m) return null;
    var dr = d.drag, p;
    if (dr && dr.move && dr.far) {
      p = sp.byUid(d.plan, dr.uid);
      if (!p) return null;
      var x = m.x - dr.ox, z = m.z - dr.oz;
      return PE().snap(d.plan, { x0: x, x1: x + p.x1 - p.x0, z0: z, z1: z + p.z1 - p.z0 }, p.decks, p.uid, tol(d));
    }
    if (dr && dr.size) {
      p = sp.byUid(d.plan, dr.uid);
      if (!p) return null;
      var b = PE().boxOf(p), least = Math.min(sp.doorNeeds(d.plan, 'door'), p.x1 - p.x0, p.z1 - p.z0);
      if (dr.size.x) { var xk = dr.size.x < 0 ? 'x0' : 'x1'; b[xk] = edgeTo(d, p, 'x', m.x); if (dr.size.x < 0) b.x0 = Math.min(b.x0, b.x1 - least); else b.x1 = Math.max(b.x1, b.x0 + least); }
      if (dr.size.z) { var zk = dr.size.z < 0 ? 'z0' : 'z1'; b[zk] = edgeTo(d, p, 'z', m.z); if (dr.size.z < 0) b.z0 = Math.min(b.z0, b.z1 - least); else b.z1 = Math.max(b.z1, b.z0 + least); }
      Object.keys(b).forEach(function (k) { b[k] = sp.cm(b[k]); });
      return { box: b, hit: PE().blocker(d.plan, b, p.decks, p.uid), touches: PE().touching(d.plan, b, p.decks, p.uid) };
    }
    if (!d.pieceId) return null;
    var def = sp.PIECES[d.pieceId], q = sp.sizeOf(d.pieceId, d.plan.kind), w = d.rot ? q.d : q.w, h = d.rot ? q.w : q.d;
    var box = { x0: m.x - w / 2, x1: m.x + w / 2, z0: m.z - h / 2, z1: m.z + h / 2 }, sized = null;
    if (dr && dr.place && sp.resizable(d.plan, d.pieceId)) {
      var g = function (v) { return PE().toGrid(d.plan, v); }, sx = g(Math.abs(m.x - dr.x0)), sz = g(Math.abs(m.z - dr.z0)), min = d.plan.kind === 'ship' ? sp.doorNeeds(d.plan, 'door') : 2;
      if (dr.far && Math.max(sx, sz) >= min) {
        sx = Math.max(sx, min); sz = Math.max(sz, min);
        sized = { w: sx, d: sz };
        box = { x0: m.x < dr.x0 ? dr.x0 - sx : dr.x0, z0: m.z < dr.z0 ? dr.z0 - sz : dr.z0 };
        box.x1 = box.x0 + sx; box.z1 = box.z0 + sz;
      }
    }
    var out = null, near = tol(d);
    /* A lift or a stair is for the other decks too: it goes to the wall of a
     * room on any of them, unless that is a long way from the pointer. */
    if (def.joinsDecks && d.plan.decks.length > 1) {
      out = PE().snap(d.plan, box, PE().sorted(d.plan), null, near);
      if (out.hit || Math.max(Math.abs(out.box.x0 - box.x0), Math.abs(out.box.z0 - box.z0)) > near * 1.5) out = null;
    }
    out = out || PE().snap(d.plan, box, [d.deck], null, near);
    if (def.joinsDecks) out.decks = PE().reach(d.plan, out.box, d.deck);
    out.size = sized;
    /* Flight space is not walked into: nothing to join, and not a fault. */
    out.plain = !sp.isWalk({ id: d.pieceId });
    out.def = def;
    return out;
  }
  /* A pulled wall goes to another room's wall if one is near, else the grid. */
  function edgeTo(d, p, ax, v) {
    var best = PE().toGrid(d.plan, v), bd = tol(d) * 0.6;
    d.plan.pieces.forEach(function (o) {
      if (o.uid === p.uid || !SP().sharesDeck(o, p)) return;
      [o[ax + '0'], o[ax + '1']].forEach(function (w) { if (Math.abs(w - v) < bd) { bd = Math.abs(w - v); best = w; } });
    });
    return best;
  }
  /* The selected room's handles: each wall's middle and each corner. */
  function handleAt(d, x, z) {
    var p = d.sel && SP().byUid(d.plan, d.sel);
    if (!p || p.decks.indexOf(d.deck) < 0 || !SP().resizable(d.plan, p.id)) return null;
    var r = 7 / d.cam.scale, best = null, bd = r;
    [-1, 0, 1].forEach(function (i) { [-1, 0, 1].forEach(function (j) {
      if (!i && !j) return;
      var hx = i < 0 ? p.x0 : i > 0 ? p.x1 : (p.x0 + p.x1) / 2, hz = j < 0 ? p.z0 : j > 0 ? p.z1 : (p.z0 + p.z1) / 2;
      var q = Math.max(Math.abs(hx - x), Math.abs(hz - z));
      if (q <= bd) { bd = q; best = { x: i, z: j }; }
    }); });
    return best;
  }
  function doorHere(d, a, b) { return a && b && a.decks.indexOf(d.deck) >= 0 && b.decks.indexOf(d.deck) >= 0; }
  function doorAt(d, x, z) {
    var r = 8 / d.cam.scale, sp = SP(), best = null, bd = Infinity;
    d.plan.doors.forEach(function (q) {
      var a = sp.byUid(d.plan, q.a), b = sp.byUid(d.plan, q.b), dx, dz;
      if (q.axis === 'y') { if (!a || !b || (a.decks.indexOf(d.deck) < 0 && b.decks.indexOf(d.deck) < 0)) return; dx = Math.max(0, Math.abs(x - q.at) - 0.4); dz = Math.max(0, Math.abs(z - q.along) - 0.4); }
      else {
        if (!doorHere(d, a, b)) return;
        var al = Math.max(0, Math.abs((q.axis === 'x' ? z : x) - q.along) - q.w / 2), ac = Math.abs((q.axis === 'x' ? x : z) - q.at);
        dx = al; dz = ac;
      }
      var m = Math.max(dx, dz);
      if (m <= r && m < bd) { bd = m; best = q; }
    });
    return best;
  }
  /* The two rooms whose shared wall is under the pointer. */
  function wallAt(d, x, z) {
    var r = 8 / d.cam.scale, near = d.plan.pieces.filter(function (p) { return p.decks.indexOf(d.deck) >= 0 && x > p.x0 - r && x < p.x1 + r && z > p.z0 - r && z < p.z1 + r; });
    for (var i = 0; i < near.length; i++) for (var j = 0; j < i; j++) {
      var w = SP().sharedWall(near[i], near[j], SP().doorNeeds(d.plan, d.doorKind));
      if (!w) continue;
      var c = w.axis === 'x' ? x : z, l = w.axis === 'x' ? z : x;
      if (Math.abs(c - w.at) <= r && Math.abs(l - w.along) <= w.len / 2) return { a: near[i].uid, b: near[j].uid, along: l };
    }
    return null;
  }
  function doorClick(G, x, z) {
    var d = G.designer, q = doorAt(d, x, z), w = q ? null : wallAt(d, x, z);
    if (q) {
      return change(G, function () { d.plan.doors.splice(d.plan.doors.indexOf(q), 1); return { ok: true }; }, (q.axis === 'y' ? 'ladder' : DOOR_LABEL[q.kind || 'door']) + ' taken out');
    }
    if (w) {
      d.doorFrom = null;
      return edit(G, function () {
        if (!door(G, w.a, w.b)) return false;
        /* Where the wall was clicked, as near as the door fits. */
        d.plan.doors[d.plan.doors.length - 1].along = w.along;
        PE().refit(d.plan, w.a);
        recheck(G);
        return true;
      });
    }
    var p = pieceAt(G, x, z);
    if (!p) { say(G, 'click a wall two rooms share', true); return false; }
    if (!d.doorFrom) { d.doorFrom = p.uid; say(G, SP().label(p) + ' - now the room beside it'); }
    else { door(G, d.doorFrom, p.uid); d.doorFrom = null; }
    return true;
  }

  function mouse(G, ev, W, H) {
    var d = G.designer;
    if (!d) return false;
    W = W || 1600; H = H || 900;
    d.W = W; d.H = H;
    var v = UI().view(G, W, H), wx = v.wx(ev.x), wz = v.wz(ev.y);
    d.mouse = { x: ev.x, y: ev.y }; d.free = !!ev.shift;
    var over = ev.x >= v.gx && ev.x <= v.gx + v.gw && ev.y >= v.gy && ev.y <= v.gy + v.gh && !d.page && !d.ask;
    d.at = over || d.drag ? { x: wx, z: wz } : null;
    if (ev.type === 'wheel') {
      if (!over || d.page === 'open') { UI().wheel(G, ev, W, H); return true; }
      /* About the pointer, so what is under it stays under it. */
      d.cam.scale = clampScale(d.cam.scale * (ev.dy > 0 ? 1 / 1.15 : 1.15));
      var v2 = UI().view(G, W, H);
      d.cam.x += wx - v2.wx(ev.x); d.cam.z += wz - v2.wz(ev.y);
      return true;
    }
    if (ev.type === 'down') {
      if (d.naming) { namingKey(G, 'Escape'); }
      for (var i = d.hot.length - 1; i >= 0; i--) {
        var h = d.hot[i];
        if (ev.x >= h.x && ev.x <= h.x + h.w && ev.y >= h.y && ev.y <= h.y + h.h) { if (h.fn) h.fn(); return true; }
      }
      if (!over) return true;
      if (ev.button === 1 || ev.button === 2) { startPan(d, ev); return true; }
      var t = tool(d), p = pieceAt(G, wx, wz);
      if (t === 'door') doorClick(G, wx, wz);
      else if (t === 'ladder') ladderAt(G, wx, wz, ev.shift);
      else if (t === 'hall') hallDown(G, p, wx, wz, ev);
      else if (t === 'place') d.drag = { place: true, x0: wx, z0: wz, px: ev.x, py: ev.y };
      else {
        var hd = handleAt(d, wx, wz);
        if (hd) { d.drag = { size: hd, uid: d.sel, px: ev.x, py: ev.y }; return true; }
        d.sel = p ? p.uid : null;
        say(G, p ? SP().label(p) + ' - drag it to move it' + (SP().resizable(d.plan, p.id) ? ', or pull a square to stretch it' : '') : '');
        if (p) d.drag = { move: true, uid: p.uid, ox: wx - p.x0, oz: wz - p.z0, px: ev.x, py: ev.y };
        else startPan(d, ev);
      }
      return true;
    }
    if (ev.type === 'move' && d.drag) {
      var dr0 = d.drag;
      if (dr0.pan) { d.cam.x = dr0.cx - (ev.x - dr0.x) / d.cam.scale; d.cam.z = dr0.cz + (ev.y - dr0.y) / d.cam.scale; }
      /* A click that shakes is still a click. */
      else if (Math.abs(ev.x - dr0.px) + Math.abs(ev.y - dr0.py) > 5) dr0.far = true;
      return true;
    }
    if (ev.type === 'up' && d.drag) {
      var dr = d.drag, g = dr.pan ? null : ghost(G);
      d.drag = null;
      if (dr.place) drop(G, dr, g, wx, wz);
      else if (dr.hall) hallUp(G, dr, pieceAt(G, wx, wz), wx, wz);
      else if (dr.move && dr.far && g) moveTo(G, dr.uid, g.box.x0, g.box.z0);
      else if (dr.size && dr.far && g) resizeTo(G, dr.uid, g.box);
      return true;
    }
    return false;
  }
  function startPan(d, ev) { d.drag = { pan: true, x: ev.x, y: ev.y, cx: d.cam.x, cz: d.cam.z }; }
  function drop(G, dr, g, wx, wz) {
    var d = G.designer;
    if (d.stampId) { placeAt(G, PE().toGrid(d.plan, wx), PE().toGrid(d.plan, wz)); return; }
    if (!g) return;
    /* The ghost's box is in world axes already, so nothing more is turned. */
    var rot = d.rot, b = g.box;
    if (g.size) { d.rot = 0; placeAt(G, b.x0, b.z0, g.size); d.rot = rot; }
    else placeAt(G, b.x0, b.z0);
  }
  /* A hallway: drag room to room, or click one and then the other. Dragged
   * over empty deck it is a plain length of hallway. */
  function hallDown(G, p, wx, wz, ev) {
    var d = G.designer;
    if (d.hallFrom && p && p.uid !== d.hallFrom) { var a = d.hallFrom; d.hallFrom = null; hallway(G, a, p.uid); return; }
    d.hallFrom = p ? p.uid : null;
    d.drag = { hall: true, from: d.hallFrom, x0: wx, z0: wz, px: ev.x, py: ev.y };
    if (p) say(G, 'from the ' + SP().label(p) + ' - to which room?');
  }
  function hallUp(G, dr, p, wx, wz) {
    var d = G.designer;
    if (!dr.far) { if (!dr.from) say(G, 'start a hallway in a room, or drag a length of it over empty deck', true); return; }
    if (dr.from && p && p.uid !== dr.from) { d.hallFrom = null; hallway(G, dr.from, p.uid); return; }
    if (dr.from) { d.hallFrom = null; if (!p) say(G, 'let go over a room, and the hallway finds its way there', true); return; }
    var along = Math.abs(wx - dr.x0) > Math.abs(wz - dr.z0), w = d.hallW, b = along ?
      { x0: Math.min(wx, dr.x0), x1: Math.max(wx, dr.x0), z0: dr.z0 - w / 2, z1: dr.z0 + w / 2 } : { x0: dr.x0 - w / 2, x1: dr.x0 + w / 2, z0: Math.min(wz, dr.z0), z1: Math.max(wz, dr.z0) };
    var least = SP().doorNeeds(d.plan, 'door');
    if (b.x1 - b.x0 < least || b.z1 - b.z0 < least) { say(G, 'too short for a hallway', true); return; }
    b.x1 = b.x0 + PE().toGrid(d.plan, b.x1 - b.x0); b.z1 = b.z0 + PE().toGrid(d.plan, b.z1 - b.z0);
    if (along) b.z1 = b.z0 + w; else b.x1 = b.x0 + w;
    var s = PE().snap(d.plan, b, [d.deck], null, tol(d)).box, rot = d.rot;
    d.pieceId = 'spine'; d.rot = 0;
    edit(G, function () {
      var p = placeAt(G, s.x0, s.z0, { w: SP().cm(s.x1 - s.x0), d: SP().cm(s.z1 - s.z0) });
      if (p) p.name = 'Hallway';
    });
    d.pieceId = null; d.rot = rot;
  }

  /* Called by main.js's frame loop in place of the game while it is open. */
  function draw(ctx, G, W, H) { G.designer.W = W; G.designer.H = H; UI().draw(ctx, G, W, H); }
  function frame(ctx, G, canvas, ps) {
    var W = canvas.width / ps, H = canvas.height / ps;
    ctx.setTransform(ps, 0, 0, ps, 0, 0);
    draw(ctx, G, W, H);
  }

  var Designer = {
    open: open, close: close, isOpen: isOpen, stamps: stamps,
    pick: pick, stamp: stamp, placeAt: placeAt, rotate: rotate, del: del, door: door,
    deck: deck, newDeck: newDeck, setKind: setKind, key: key, mouse: mouse, draw: draw, frame: frame,
    recheck: recheck, pieceAt: pieceAt, rename: rename, placeDragged: placeDragged, save: save, openPlan: openPlan, openList: openList,
    ruleStep: ruleStep, toggleRole: toggleRole, toggleSize: toggleSize, shareStep: shareStep, saveRules: saveRules, walk: walk,
    ROLES: ROLES, edit: edit, undo: undo, redo: redo, setTool: setTool, tool: tool, toDeck: toDeck, addDeck: addDeck, dropDeck: dropDeck, moveTo: moveTo,
    resizeTo: resizeTo, copySel: copySel, hallway: hallway, ladderAt: ladderAt, spanStep: spanStep, fit: fit, show: show, fresh: fresh, resume: resume, openShip: openShip,
    openFile: openFile, startNaming: startNaming, kindRules: kindRules, ghost: ghost, doorAt: doorAt, wallAt: wallAt, answer: answer, setDoorKind: setDoorKind, togglePower: togglePower, DOOR_LABEL: DOOR_LABEL, say: say
  };
  global.Designer = Designer;
  if (typeof module !== 'undefined' && module.exports) module.exports = Designer;
})(typeof window !== 'undefined' ? window : this);
