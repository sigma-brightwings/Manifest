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
 * THE SCREEN: the palette across the top - Astra's groups, then the
 * ship's subsystems and modules - with the pieces of the chosen group
 * under it; the grid, north up, one deck at a time (the others ghosted);
 * the side panel on the right with the selected piece, the decks, and the
 * check's problems; the keys along the bottom.
 *
 * THE ORDER, Astra 2026-12-19: "After the entryway and ship pathing, then
 * crew elevators and catwalks can be added." The crew ways stay greyed in
 * the palette, with the reason, until the entry and every ship path pass.
 */
(function (global) {
  'use strict';
  var SP = function () { return global.StationPlans; };

  var TOP = 74, SIDE = 330, FOOT = 26;
  var GROUP_INK = {
    entry: '#ffb347', berths: '#5ec8ff', elevators: '#c58cff', concourses: '#7fe08a',
    interstitial: '#9aa8bd', crewways: '#ff7a9c', subsystems: '#ffd84a', modules: '#4fe0c8'
  };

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
      cam: { x: 0, z: 60, scale: 3 }, check: null, msg: '', hot: [], drag: null, mouse: null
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
    } catch (e) {
      d.check = { ok: false, entry: { ok: false }, ships: { ok: false, paths: {} }, reach: { ok: false }, problems: [{ why: 'the checks failed: ' + e.message }] };
      d.powerChart = null; d.unlocked = false;
    }
  }
  function say(G, t) { G.designer.msg = t || ''; }

  /* ---- actions (the keys and the clicks call these; so do the tests) ---- */
  function pick(G, pieceId) {
    var d = G.designer, def = SP().PIECES[pieceId];
    if (!def) { say(G, 'there is no piece called "' + pieceId + '"'); return false; }
    if (def.kinds.indexOf(d.plan.kind) < 0) { say(G, def.label + ' does not belong in a ' + d.plan.kind + ' plan'); return false; }
    if (def.group === 'crewways' && !d.unlocked) {
      say(G, def.label + ' can only go in after the entry and the ship paths are done');
      return false;
    }
    d.pieceId = pieceId; d.stampId = null; d.doorMode = false; d.group = def.group;
    say(G, def.label + (def.resizable ? ' - click to place, or drag to size it' : ' - click to place'));
    return true;
  }
  function stamp(G, stampId) {
    var st = stamps()[stampId];
    if (!st) { say(G, 'there is no stamp called "' + stampId + '"'); return false; }
    G.designer.stampId = stampId; G.designer.pieceId = null; G.designer.doorMode = false;
    say(G, st.label + ' - click to place');
    return true;
  }
  function snap(v) { return Math.round(v); }

  /* Put the picked piece (or stamp) down with its south-west corner at
   * (x, z). `size` stretches a resizable piece. */
  function placeAt(G, x, z, size) {
    var d = G.designer, sp = SP();
    x = snap(x); z = snap(z);
    if (d.stampId) return placeStamp(G, d.stampId, x, z);
    if (!d.pieceId) { say(G, 'pick a piece from the palette first'); return null; }
    var def = sp.PIECES[d.pieceId];
    var decks = def.joinsDecks && d.plan.decks.length > 1 ? d.plan.decks.map(function (k) { return k.id; }) : d.deck;
    var r = sp.place(d.plan, d.pieceId, x, z, decks, d.rot, size);
    if (!r.ok) { say(G, r.why); return null; }
    d.sel = r.piece.uid;
    recheck(G);
    say(G, def.label + ' placed');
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
        say(G, st.label + ': ' + r.why);
        recheck(G);
        return null;
      }
      made.push(r.piece);
    }
    st.doors.forEach(function (pr) { sp.addDoor(d.plan, made[pr[0]].uid, made[pr[1]].uid); });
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
    if (def && def.resizable && dx >= 2 && dz >= 2) {
      var rot = d.rot; d.rot = 0;
      var r = placeAt(G, Math.min(x0, x1), Math.min(z0, z1), { w: snap(dx), d: snap(dz) });
      d.rot = rot;
      return r;
    }
    return placeAt(G, x0, z0);
  }
  function rotate(G) { G.designer.rot = G.designer.rot ? 0 : 90; say(G, 'turned ' + (G.designer.rot ? '90 degrees' : 'back')); }
  function del(G) {
    var d = G.designer;
    if (!d.sel) { say(G, 'nothing is selected'); return false; }
    var p = SP().byUid(d.plan, d.sel), r = SP().remove(d.plan, d.sel);
    if (!r.ok) { say(G, r.why); return false; }
    d.sel = null;
    recheck(G);
    say(G, (p ? SP().PIECES[p.id].label : 'piece') + ' removed, with its doors');
    return true;
  }
  var DOOR_LABEL = { door: 'door', blast: 'blast door', airlock: 'airlock', hatch: 'hatch' };
  function door(G, a, b, kind) {
    var r = SP().addDoor(G.designer.plan, a, b, kind || G.designer.doorKind || 'door');
    if (!r.ok) { say(G, r.why); return false; }
    recheck(G);
    say(G, DOOR_LABEL[r.door.kind] + ' added');
    return true;
  }
  function deck(G, step) {
    var d = G.designer, ids = d.plan.decks.map(function (k) { return k.id; });
    var i = Math.max(0, Math.min(ids.length - 1, ids.indexOf(d.deck) + step));
    d.deck = ids[i];
    say(G, 'deck ' + (i + 1) + ' of ' + ids.length);
  }
  function newDeck(G) {
    var d = G.designer, n = d.plan.decks.length, id = SP().newDeckId(d.plan);
    var low = d.plan.decks.reduce(function (m, k) { return Math.min(m, k.y); }, 0);
    d.plan.decks.push({ id: id, y: low - 10 });
    d.deck = id;
    recheck(G);
    say(G, 'deck ' + (n + 1) + ' added, 10 m below the lowest');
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
    if (!/^[a-z0-9][a-z0-9 _-]{0,47}$/i.test(name)) { say(G, 'a plan name is letters, numbers, spaces, - and _, 48 at most'); return false; }
    G.designer.plan.name = name;
    say(G, 'named ' + name);
    return true;
  }
  /* Naming on the canvas (review, 2026-12-19): Electron's prompt() does
   * not work, and a plan saved untitled would overwrite the last one. T
   * names; S on an untitled plan asks first, then saves on Enter. */
  function startNaming(G, thenSave) {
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
      global.PlansBridge.save(d.plan.kind, name, text).then(function (r) {
        say(G, r.ok ? 'saved ' + name + draft : r.why);
      });
      return true;
    }
    d.download = { name: name + '.json', text: text };
    offerDownload(d.download);
    say(G, 'no plans folder here (a developer\'s Electron run has one) - downloaded ' + name + '.json' + draft);
    return true;
  }
  function offerDownload(dl) {
    var doc = global.document;
    if (!doc || !doc.createElement || typeof global.Blob !== 'function' || !global.URL || !global.URL.createObjectURL) return;
    var a = doc.createElement('a');
    a.href = global.URL.createObjectURL(new global.Blob([dl.text], { type: 'application/json' }));
    a.download = dl.name;
    doc.body.appendChild(a); a.click(); doc.body.removeChild(a);
  }
  function adopt(G, text, from) {
    var r = SP().parse(text);
    if (!r.ok) { say(G, (from || 'that plan') + ': ' + r.why); return false; }
    var d = G.designer;
    if (d.kinds.indexOf(r.plan.kind) < 0) { say(G, 'that is a ' + r.plan.kind + ' plan - open it in its own designer'); return false; }
    d.plan = r.plan; d.deck = r.plan.decks[0].id; d.sel = null;
    recheck(G);
    say(G, 'opened ' + r.plan.name);
    return true;
  }
  function openPlan(G, name) {
    var d = G.designer;
    if (!global.PlansBridge) { say(G, 'no plans folder here - use O to load a file'); return false; }
    var kinds = d.kinds.slice();
    (function next() {
      var k = kinds.shift();
      if (!k) { say(G, 'there is no plan called ' + name + ' for this designer'); return; }
      global.PlansBridge.load(k, name).then(function (r) { if (r.ok) adopt(G, r.text, name); else next(); });
    })();
    return true;
  }
  function openList(G) {
    var d = G.designer;
    if (global.PlansBridge) {
      d.openList = [];
      d.kinds.forEach(function (k) {
        global.PlansBridge.list(k).then(function (r) { if (r.ok) r.names.forEach(function (n) { d.openList.push(n); }); });
      });
      d.page = 'open';
      say(G, 'pick a plan to open');
      return true;
    }
    var doc = global.document;
    if (!doc || !doc.createElement) { say(G, 'nothing to open from here'); return false; }
    var inp = doc.createElement('input');
    inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = function () {
      var f = inp.files && inp.files[0]; if (!f) return;
      f.text().then(function (t) { adopt(G, t, f.name); });
    };
    inp.click();
    return true;
  }

  /* ---- the rule settings page ---------------------------------------------- */
  var ROLES = ['orbital', 'highport', 'refinery', 'shipyard', 'agri', 'mining', 'reprocessing', 'milfuel', 'carrier', 'fab', 'foundry', 'powdermill', 'partsworks', 'arsenal'];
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

  /* Walk it: on foot in the deck on screen; Escape comes back. */
  function walk(G) {
    var W = global.Walk, d = G.designer;
    if (!W) { say(G, 'the walking code is not loaded'); return false; }
    var plan = SP().toWalk(d.plan, d.deck);
    if (!plan.rooms.length) { say(G, 'nothing to walk on this deck yet'); return false; }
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

  /* Only the rules the game reads for this kind (StationPlans.RULES_READ):
   * berth counts and their order for orbital and ground ports, and the
   * share for every station kind. The market desk, crew hall and bar are
   * not switches here: other systems need them, so every station plan has
   * to have them, and the check says so. */
  function drawRules(ctx, G, d, X, y, sp) {
    var r = kindRules(G), x0 = X, read = sp.RULES_READ[d.plan.kind] || [];
    text(ctx, 'RULES  (' + d.plan.kind + ' stations with no plan)', X, y, '#ffb347', 'bold 12px monospace'); y += 20;
    if (read.indexOf('berths') >= 0) {
      ['L', 'M', 'S'].forEach(function (sz) {
        var b = r.berths[sz];
        text(ctx, sz + ' berths  ' + b[0] + ' to ' + b[1], X, y + 13, '#cfe3ff');
        button(ctx, d, X + 150, y, 22, 18, '-', false, true, function () { ruleStep(G, sz, 0, -1); });
        button(ctx, d, X + 174, y, 22, 18, '+', false, true, function () { ruleStep(G, sz, 0, +1); });
        button(ctx, d, X + 210, y, 22, 18, '-', false, true, function () { ruleStep(G, sz, 1, -1); });
        button(ctx, d, X + 234, y, 22, 18, '+', false, true, function () { ruleStep(G, sz, 1, +1); });
        y += 22;
      });
    } else if (d.plan.kind !== 'ship') {
      text(ctx, 'berths come from its pads', X, y + 10, '#6f86a6', '11px monospace'); y += 18;
    }
    if (read.indexOf('largestNearEntry') >= 0) {
      button(ctx, d, X, y, 250, 20, 'largest nearest the entry: ' + (r.largestNearEntry ? 'yes' : 'no'), false, true,
             function () { r.largestNearEntry = !r.largestNearEntry; });
      y += 26;
    }
    if (read.indexOf('share') >= 0) {
      text(ctx, 'plans stand in for ' + Math.round(r.share * 100) + '% of ports', X, y + 13, '#cfe3ff');
      button(ctx, d, X + 210, y, 22, 18, '-', false, true, function () { shareStep(G, -0.05); });
      button(ctx, d, X + 234, y, 22, 18, '+', false, true, function () { shareStep(G, +0.05); });
      y += 26;
      /* The share picks plans for ports, which is Plan 2's work: honest
       * about it until then. */
      text(ctx, 'applies once the game builds from plans (plan 2)', X, y + 4, '#6f86a6', '11px monospace'); y += 16;
    }
    if (d.plan.kind !== 'ship' && d.plan.kind !== 'rock') y = wrap(ctx, 'every station plan needs a market desk, a crew hall and a bar', X, y + 10, SIDE - 28, '#6f86a6') + 8;
    text(ctx, 'THIS PLAN SUITS', X, y, '#ffb347', 'bold 12px monospace'); y += 8;
    ROLES.forEach(function (role, i) {
      var col = i % 3, row = Math.floor(i / 3);
      button(ctx, d, x0 + col * 100, y + row * 24, 96, 20, role, d.plan.suits.roles.indexOf(role) >= 0, true, function () { toggleRole(G, role); });
    });
    y += Math.ceil(ROLES.length / 3) * 24 + 4;
    ['S', 'M', 'L'].forEach(function (sz, i) {
      button(ctx, d, x0 + i * 60, y, 56, 20, 'size ' + sz, d.plan.suits.sizes.indexOf(sz) >= 0, true, function () { toggleSize(G, sz); });
    });
    y += 28;
    text(ctx, 'S saves the rules   U closes this page', X, y + 10, '#6f86a6', '11px monospace');
    return y;
  }
  function drawOpen(ctx, G, d, X, y) {
    text(ctx, 'OPEN A PLAN', X, y, '#ffb347', 'bold 12px monospace'); y += 10;
    (d.openList || []).slice(0, 18).forEach(function (n) {
      button(ctx, d, X, y, 290, 20, n, false, true, function () { d.page = null; openPlan(G, n); });
      y += 24;
    });
    if (!(d.openList || []).length) { text(ctx, 'no saved plans for this designer yet', X, y + 14, '#6f86a6'); y += 20; }
    button(ctx, d, X, y + 6, 120, 20, 'cancel', false, true, function () { d.page = null; say(G, ''); });
    return y;
  }

  /* ---- where things are on screen ----------------------------------------- */
  function view(G, W, H) {
    var c = G.designer.cam, gw = W - SIDE, gh = H - TOP - FOOT;
    return {
      gx: 0, gy: TOP, gw: gw, gh: gh,
      sx: function (x) { return gw / 2 + (x - c.x) * c.scale; },
      sy: function (z) { return TOP + gh / 2 - (z - c.z) * c.scale; },
      wx: function (sx) { return c.x + (sx - gw / 2) / c.scale; },
      wz: function (sy) { return c.z - (sy - TOP - gh / 2) / c.scale; }
    };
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
    var shift = e && e.shiftKey;
    if (k === 'r' || k === 'R') rotate(G);
    else if (k === 'Delete' || k === 'Backspace') del(G);
    else if (k === 'd' || k === 'D') { d.doorMode = !d.doorMode; d.doorFrom = null; d.pieceId = null; d.stampId = null; say(G, d.doorMode ? DOOR_LABEL[d.doorKind] + 's: click one room, then the room beside it (B for the kind)' : 'doors off'); }
    else if ((k === 'b' || k === 'B') && d.doorMode) {
      var kinds = SP().DOOR_KINDS;
      d.doorKind = kinds[(kinds.indexOf(d.doorKind) + 1) % kinds.length];
      say(G, DOOR_LABEL[d.doorKind] + 's: click one room, then the room beside it');
    }
    else if (k === 'p' || k === 'P') { d.power = !d.power; say(G, d.power ? 'power: the flow from the reactor outward' : 'power layer off'); }
    else if (k === 'PageUp') deck(G, -1);
    else if (k === 'PageDown') deck(G, 1);
    else if (k === 'n' || k === 'N') newDeck(G);
    else if (k === 'k' || k === 'K') { var i = d.kinds.indexOf(d.plan.kind); setKind(G, d.kinds[(i + 1) % d.kinds.length]); }
    else if (k === 'Escape' && d.page) { d.page = null; say(G, ''); }
    else if (k === 'Escape') { d.pieceId = null; d.stampId = null; d.doorMode = false; d.doorFrom = null; d.sel = null; say(G, ''); }
    else if (k === 'ArrowLeft') d.cam.x -= 20 / d.cam.scale * (shift ? 5 : 1);
    else if (k === 'ArrowRight') d.cam.x += 20 / d.cam.scale * (shift ? 5 : 1);
    else if (k === 'ArrowUp') d.cam.z += 20 / d.cam.scale * (shift ? 5 : 1);
    else if (k === 'ArrowDown') d.cam.z -= 20 / d.cam.scale * (shift ? 5 : 1);
    else if (k === '+' || k === '=') d.cam.scale = Math.min(40, d.cam.scale * 1.25);
    else if (k === '-' || k === '_') d.cam.scale = Math.max(0.2, d.cam.scale / 1.25);
    else if (extraKey(G, k)) { /* save, walk, open, rules */ }
    else return false;
    return true;
  }

  function mouse(G, ev, W, H) {
    var d = G.designer;
    if (!d) return false;
    W = W || 1600; H = H || 900;
    var v = view(G, W, H);
    d.mouse = { x: ev.x, y: ev.y };
    if (ev.type === 'wheel') {
      var f = ev.dy > 0 ? 1 / 1.15 : 1.15;
      d.cam.scale = Math.max(0.2, Math.min(40, d.cam.scale * f));
      return true;
    }
    if (ev.type === 'down') {
      for (var i = d.hot.length - 1; i >= 0; i--) {
        var h = d.hot[i];
        if (ev.x >= h.x && ev.x <= h.x + h.w && ev.y >= h.y && ev.y <= h.y + h.h) { h.fn(); return true; }
      }
      if (ev.x > v.gw || ev.y < TOP || ev.y > TOP + v.gh) return true;
      if (ev.button === 1 || ev.button === 2) { d.drag = { pan: true, x: ev.x, y: ev.y, cx: d.cam.x, cz: d.cam.z }; return true; }
      var wx = v.wx(ev.x), wz = v.wz(ev.y);
      if (d.doorMode) {
        var p = pieceAt(G, wx, wz);
        if (!p) { say(G, 'click a room'); return true; }
        if (!d.doorFrom) { d.doorFrom = p.uid; say(G, SP().PIECES[p.id].label + ' - now the room beside it'); }
        else { door(G, d.doorFrom, p.uid); d.doorFrom = null; }
        return true;
      }
      if (d.pieceId || d.stampId) { d.drag = { place: true, x0: wx, z0: wz, x1: wx, z1: wz }; return true; }
      var sel = pieceAt(G, wx, wz);
      d.sel = sel ? sel.uid : null;
      say(G, sel ? SP().PIECES[sel.id].label + ' selected - Delete removes it' : '');
      return true;
    }
    if (ev.type === 'move' && d.drag) {
      if (d.drag.pan) { d.cam.x = d.drag.cx - (ev.x - d.drag.x) / d.cam.scale; d.cam.z = d.drag.cz + (ev.y - d.drag.y) / d.cam.scale; }
      else if (d.drag.place) { d.drag.x1 = v.wx(ev.x); d.drag.z1 = v.wz(ev.y); }
      return true;
    }
    if (ev.type === 'up' && d.drag) {
      var dr = d.drag; d.drag = null;
      if (dr.place) {
        var def = d.pieceId ? SP().PIECES[d.pieceId] : null;
        var dx = Math.abs(dr.x1 - dr.x0), dz = Math.abs(dr.z1 - dr.z0);
        placeDragged(G, dr.x0, dr.z0, dr.x1, dr.z1);
      }
      return true;
    }
    return false;
  }

  /* ---- drawing ---------------------------------------------------------------- */
  function text(ctx, s, x, y, col, font, align) {
    ctx.fillStyle = col || '#cfe3ff';
    ctx.font = font || '12px monospace';
    ctx.textAlign = align || 'left';
    ctx.fillText(s, x, y);
  }
  function button(ctx, d, x, y, w, h, label, on, live, fn) {
    ctx.fillStyle = on ? '#1b3150' : '#0c1626';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = on ? '#ffb347' : '#22344f';
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    text(ctx, label, x + w / 2, y + h / 2 + 4, live ? (on ? '#ffb347' : '#cfe3ff') : '#4a5a72', '12px monospace', 'center');
    d.hot.push({ x: x, y: y, w: w, h: h, fn: fn });
  }

  function draw(ctx, G, W, H) {
    var d = G.designer, sp = SP(), v = view(G, W, H);
    d.hot = [];
    ctx.fillStyle = '#04060c';
    ctx.fillRect(0, 0, W, H);
    drawGrid(ctx, d, v);
    drawPieces(ctx, d, v, sp);
    if (d.power) drawPower(ctx, d, v, sp);
    drawPaths(ctx, d, v);
    drawDrag(ctx, d, v, sp);
    drawPalette(ctx, G, d, W, sp);
    drawSide(ctx, G, d, W, H, sp);
    ctx.fillStyle = '#060b14'; ctx.fillRect(0, H - FOOT, W, FOOT);
    text(ctx, 'click place  drag size  R turn  D doors (B kind)  Del remove  P power  PgUp/PgDn deck  N new deck' +
              (d.kinds.length > 1 ? '  K kind' : '') + '  S save  O open  U rules  W walk it  wheel zoom  right-drag pan', 12, H - 9, '#6f86a6', '11px monospace');
  }
  function drawGrid(ctx, d, v) {
    var c = d.cam, step = c.scale > 6 ? 1 : c.scale > 1.2 ? 10 : 50;
    ctx.save();
    ctx.beginPath(); ctx.rect(0, v.gy, v.gw, v.gh); ctx.clip();
    ctx.strokeStyle = '#0d1828'; ctx.lineWidth = 1;
    var x0 = Math.floor(v.wx(0) / step) * step, x1 = v.wx(v.gw), z0 = Math.floor(v.wz(v.gy + v.gh) / step) * step, z1 = v.wz(v.gy);
    for (var x = x0; x <= x1; x += step) { ctx.beginPath(); ctx.moveTo(v.sx(x), v.gy); ctx.lineTo(v.sx(x), v.gy + v.gh); ctx.stroke(); }
    for (var z = z0; z <= z1; z += step) { ctx.beginPath(); ctx.moveTo(0, v.sy(z)); ctx.lineTo(v.gw, v.sy(z)); ctx.stroke(); }
    ctx.strokeStyle = '#1d3354';
    ctx.beginPath(); ctx.moveTo(v.sx(0), v.gy); ctx.lineTo(v.sx(0), v.gy + v.gh); ctx.moveTo(0, v.sy(0)); ctx.lineTo(v.gw, v.sy(0)); ctx.stroke();
    ctx.restore();
  }
  function drawPieces(ctx, d, v, sp) {
    ctx.save();
    ctx.beginPath(); ctx.rect(0, v.gy, v.gw, v.gh); ctx.clip();
    var carried = {};
    (d.powerChart ? d.powerChart.carried : []).forEach(function (c) { carried[c.uid] = c.why; });
    var bad = {};
    (d.check ? d.check.problems : []).forEach(function (p) { if (p.uid) bad[p.uid] = p.why; });
    d.plan.pieces.forEach(function (p) {
      var here = p.decks.indexOf(d.deck) >= 0, def = sp.PIECES[p.id], ink = GROUP_INK[def.group] || '#9aa8bd';
      var x = v.sx(p.x0), y = v.sy(p.z1), w = (p.x1 - p.x0) * d.cam.scale, h = (p.z1 - p.z0) * d.cam.scale;
      ctx.globalAlpha = here ? 1 : 0.18;
      ctx.fillStyle = def.layer === 'flight' ? 'rgba(94,200,255,0.07)' : 'rgba(20,34,56,0.9)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = bad[p.uid] ? '#ff5a5a' : ink;
      ctx.lineWidth = p.uid === d.sel ? 3 : 1.4;
      if (def.layer === 'flight') ctx.setLineDash([6, 4]);
      ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      ctx.setLineDash([]);
      if (d.power && here && carried[p.uid]) {
        ctx.fillStyle = 'rgba(80,80,80,0.55)'; ctx.fillRect(x, y, w, h);
      }
      if (here && w > 34 && h > 14) {
        var lab = def.label, max = Math.floor(w / 7);
        if (lab.length > max) lab = lab.slice(0, Math.max(3, max - 1)) + '.';
        text(ctx, lab, x + w / 2, y + h / 2 + 4, ink, '11px monospace', 'center');
      }
    });
    ctx.globalAlpha = 1;
    /* Doors: a bright bar across the shared wall. */
    /* Doors by kind: white a door, orange and wall-wide a blast door,
     * cyan doubled an airlock, grey and short a hatch. */
    var DINK = { door: '#ffffff', blast: '#ff9a3c', airlock: '#5ee0ff', hatch: '#9aa8bd' };
    d.plan.doors.forEach(function (dr) {
      var a = sp.byUid(d.plan, dr.a);
      if (!a || a.decks.indexOf(d.deck) < 0) return;
      var kind = dr.kind || 'door', half = (dr.w || 1.8) / 2;
      ctx.strokeStyle = DINK[kind] || '#ffffff'; ctx.lineWidth = kind === 'blast' ? 5 : 3;
      var offs = kind === 'airlock' ? [-0.6, 0.6] : [0];
      offs.forEach(function (o) {
        ctx.beginPath();
        if (dr.axis === 'x') { ctx.moveTo(v.sx(dr.at + o), v.sy(dr.along - half)); ctx.lineTo(v.sx(dr.at + o), v.sy(dr.along + half)); }
        else { ctx.moveTo(v.sx(dr.along - half), v.sy(dr.at + o)); ctx.lineTo(v.sx(dr.along + half), v.sy(dr.at + o)); }
        ctx.stroke();
      });
    });
    ctx.lineWidth = 1;
    ctx.restore();
  }
  function centre(p) { return { x: (p.x0 + p.x1) / 2, z: (p.z0 + p.z1) / 2 }; }
  function drawPower(ctx, d, v, sp) {
    var pc = d.powerChart;
    if (!pc) return;
    ctx.save();
    ctx.beginPath(); ctx.rect(0, v.gy, v.gw, v.gh); ctx.clip();
    ctx.strokeStyle = '#ffd84a'; ctx.lineWidth = 2.5;
    pc.flow.forEach(function (f) {
      var a = sp.byUid(d.plan, f[0]), b = sp.byUid(d.plan, f[1]);
      if (!a || !b || a.decks.indexOf(d.deck) < 0) return;
      var ca = centre(a), cb = centre(b);
      ctx.beginPath(); ctx.moveTo(v.sx(ca.x), v.sy(ca.z)); ctx.lineTo(v.sx(cb.x), v.sy(cb.z)); ctx.stroke();
      ctx.fillStyle = '#ffd84a';
      ctx.beginPath(); ctx.arc(v.sx(cb.x), v.sy(cb.z), 3, 0, Math.PI * 2); ctx.fill();
    });
    ctx.restore();
  }
  function drawPaths(ctx, d, v) {
    if (!d.check) return;
    ctx.save();
    ctx.beginPath(); ctx.rect(0, v.gy, v.gw, v.gh); ctx.clip();
    ctx.strokeStyle = 'rgba(94,200,255,0.8)'; ctx.lineWidth = 1.5;
    Object.keys(d.check.ships.paths).forEach(function (uid) {
      var path = d.check.ships.paths[uid];
      ctx.beginPath();
      var on = false;
      for (var i = 0; i < path.length; i += 2) {
        if (path[i][0] !== d.deck) { on = false; continue; }
        var X = v.sx(path[i][1]), Y = v.sy(path[i][2]);
        if (!on) { ctx.moveTo(X, Y); on = true; } else ctx.lineTo(X, Y);
      }
      ctx.stroke();
    });
    ctx.restore();
  }
  function drawDrag(ctx, d, v, sp) {
    if (!d.drag || !d.drag.place || !d.pieceId) return;
    var def = sp.PIECES[d.pieceId], dr = d.drag;
    var dx = Math.abs(dr.x1 - dr.x0), dz = Math.abs(dr.z1 - dr.z0);
    var x0 = Math.min(dr.x0, dr.x1), z0 = Math.min(dr.z0, dr.z1), w = dx, h = dz;
    if (!(def.resizable && dx >= 2 && dz >= 2)) { x0 = dr.x0; z0 = dr.z0; w = d.rot ? def.d : def.w; h = d.rot ? def.w : def.d; }
    ctx.strokeStyle = '#ffb347'; ctx.setLineDash([4, 3]);
    ctx.strokeRect(v.sx(x0), v.sy(z0 + h), w * d.cam.scale, h * d.cam.scale);
    ctx.setLineDash([]);
    text(ctx, Math.round(w) + ' x ' + Math.round(h) + ' m', v.sx(x0) + 4, v.sy(z0 + h) - 4, '#ffb347');
  }
  function drawPalette(ctx, G, d, W, sp) {
    ctx.fillStyle = '#060b14'; ctx.fillRect(0, 0, W, TOP);
    var x = 8;
    sp.GROUPS.forEach(function (g) {
      var any = Object.keys(sp.PIECES).some(function (id) { return sp.PIECES[id].group === g && sp.PIECES[id].kinds.indexOf(d.plan.kind) >= 0; });
      if (!any) return;
      var w = Math.max(70, sp.GROUP_LABEL[g].length * 8 + 16), live = g !== 'crewways' || d.unlocked;
      button(ctx, d, x, 6, w, 24, sp.GROUP_LABEL[g], d.group === g, live, function () {
        d.group = g;
        if (g === 'crewways' && !d.unlocked) say(G, 'crew elevators and catwalks go in after the entry and the ship paths are done');
      });
      x += w + 4;
    });
    var ids = Object.keys(sp.PIECES).filter(function (id) { return sp.PIECES[id].group === d.group && sp.PIECES[id].kinds.indexOf(d.plan.kind) >= 0; });
    var st = stamps();
    /* More pieces than fit (23 hull berths, 25 module kinds): the row pages,
     * with < and > at its ends. */
    var y = 38, xx = 8, live2 = d.group !== 'crewways' || d.unlocked;
    if (d.palGroup !== d.group) { d.palGroup = d.group; d.palOff = 0; }
    var off = d.palOff || 0;
    if (off > 0) { button(ctx, d, xx, y, 24, 26, '<', false, true, function () { d.palOff = Math.max(0, off - 6); }); xx += 28; }
    Object.keys(st).forEach(function (k) {
      if (st[k].group !== d.group) return;
      var w = 30 + st[k].label.split(' (')[0].length * 7;
      button(ctx, d, xx, y, w, 26, '* ' + st[k].label.split(' (')[0], d.stampId === k, true, function () { stamp(G, k); });
      xx += w + 4;
    });
    var shown = 0, more = false;
    ids.slice(off).forEach(function (id) {
      if (more) return;
      var lab = sp.PIECES[id].label, w = Math.min(190, 16 + lab.length * 7);
      if (xx + w > W - SIDE - 40) { more = true; return; }
      button(ctx, d, xx, y, w, 26, lab, d.pieceId === id, live2, function () { pick(G, id); });
      xx += w + 4; shown++;
    });
    if (more) button(ctx, d, W - SIDE - 32, y, 24, 26, '>', false, true, function () { d.palOff = off + Math.max(1, shown); });
  }
  function drawSide(ctx, G, d, W, H, sp) {
    var x = W - SIDE, y = TOP;
    ctx.fillStyle = '#070d18'; ctx.fillRect(x, TOP, SIDE, H - TOP - FOOT);
    ctx.strokeStyle = '#22344f'; ctx.beginPath(); ctx.moveTo(x + 0.5, TOP); ctx.lineTo(x + 0.5, H - FOOT); ctx.stroke();
    var X = x + 14;
    y += 22;
    text(ctx, (d.mode.toUpperCase()) + ' DESIGNER', X, y, '#ffb347', 'bold 13px monospace'); y += 18;
    text(ctx, 'plan: ' + d.plan.name + '   kind: ' + d.plan.kind, X, y, '#cfe3ff'); y += 16;
    var di = d.plan.decks.map(function (k) { return k.id; }).indexOf(d.deck);
    text(ctx, 'deck ' + (di + 1) + ' of ' + d.plan.decks.length + '   pieces ' + d.plan.pieces.length + '   doors ' + d.plan.doors.length, X, y, '#6f86a6'); y += 22;
    var c = d.check;
    var line = function (ok, label, why) { text(ctx, (ok ? 'ok    ' : 'NO    ') + label, X, y, ok ? '#7fe08a' : '#ff7a7a'); y += 16; };
    if (c) {
      line(c.entry.ok, 'entry');
      line(c.ships.ok, 'ship paths');
      line(c.reach.ok, 'every room reachable');
      if (sp.REQUIRED_ROOMS && ['ground', 'orbit', 'sea', 'cloud'].indexOf(d.plan.kind) >= 0) {
        line(sp.REQUIRED_ROOMS.every(function (rq) { return d.plan.pieces.some(function (p) { return p.id === rq.id; }); }), 'market desk, crew hall, bar');
      }
      line(!c.power || c.power.ok, 'power to everything');
      text(ctx, d.unlocked ? 'crew ways: open' : 'crew ways: after the entry and ship paths', X, y, d.unlocked ? '#7fe08a' : '#6f86a6'); y += 20;
    }
    if (d.sel) {
      var p = sp.byUid(d.plan, d.sel);
      if (p) {
        var def = sp.PIECES[p.id];
        text(ctx, 'SELECTED', X, y, '#6f86a6'); y += 16;
        text(ctx, def.label, X, y, GROUP_INK[def.group]); y += 16;
        text(ctx, Math.round(p.x1 - p.x0) + ' x ' + Math.round(p.z1 - p.z0) + ' m at ' + p.x0 + ', ' + p.z0, X, y, '#cfe3ff'); y += 16;
        if (def.room && sp.ROOM_TYPES[def.room]) { text(ctx, 'room: ' + sp.ROOM_TYPES[def.room].label.slice(0, 40), X, y, '#cfe3ff'); y += 16; }
        if (def.group === 'interstitial') {
          var sv = sp.serves(d.plan, p.uid).map(function (u) { var q = sp.byUid(d.plan, u); return q ? sp.PIECES[q.id].label : u; });
          text(ctx, 'serves: ' + (sv.join(', ') || 'nothing yet').slice(0, 40), X, y, '#cfe3ff'); y += 16;
        }
        y += 6;
      }
    }
    if (d.page === 'rules') { drawRules(ctx, G, d, X, y, sp); drawMsg(ctx, d, x, X, H); return; }
    if (d.page === 'open') { drawOpen(ctx, G, d, X, y); drawMsg(ctx, d, x, X, H); return; }
    text(ctx, 'PROBLEMS', X, y, '#6f86a6'); y += 16;
    var probs = (c ? c.problems.map(function (q) { return q.why; }) : []);
    if (d.power && d.powerChart) probs = probs.concat(d.powerChart.carried.map(function (q) { return q.why; }));
    if (!probs.length) { text(ctx, 'none', X, y, '#7fe08a'); y += 16; }
    probs.slice(0, 14).forEach(function (s) { y = wrap(ctx, s, X, y, SIDE - 28, '#ff9a9a'); });
    drawMsg(ctx, d, x, X, H);
  }
  function drawMsg(ctx, d, x, X, H) {
    if (d.naming) {
      var ny = H - FOOT - 96;
      ctx.fillStyle = '#10213a'; ctx.fillRect(x + 6, ny - 18, SIDE - 12, 28);
      ctx.strokeStyle = '#ffb347'; ctx.strokeRect(x + 6.5, ny - 17.5, SIDE - 13, 27);
      if (global.GameClip.picked(d.naming, 'text')) {
        ctx.font = '13px monospace';
        ctx.fillStyle = '#2f6275';
        ctx.fillRect(X + ctx.measureText('name: ').width - 2, ny - 13, ctx.measureText(d.naming.text).width + 4, 18);
      }
      text(ctx, 'name: ' + d.naming.text + '_', X, ny, '#ffb347', '13px monospace');
    }
    if (!d.msg) return;
    var my = H - FOOT - 60;
    ctx.fillStyle = '#0c1626'; ctx.fillRect(x + 6, my - 16, SIDE - 12, 50);
    wrap(ctx, d.msg, X, my, SIDE - 28, '#ffb347');
  }
  function wrap(ctx, s, x, y, w, col) {
    var per = Math.max(10, Math.floor(w / 7)), words = String(s).split(' '), line = '';
    words.forEach(function (wd) {
      if ((line + ' ' + wd).length > per) { text(ctx, line, x, y, col, '11px monospace'); y += 14; line = wd; }
      else line = line ? line + ' ' + wd : wd;
    });
    if (line) { text(ctx, line, x, y, col, '11px monospace'); y += 14; }
    return y;
  }

  /* Called by main.js's frame loop in place of the game while it is open. */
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
    ROLES: ROLES
  };
  global.Designer = Designer;
  if (typeof module !== 'undefined' && module.exports) module.exports = Designer;
})(typeof window !== 'undefined' ? window : this);
