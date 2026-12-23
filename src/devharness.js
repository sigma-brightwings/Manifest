/* devharness.js — the developer's panel (2026-11-23).
 *
 * Astra: "Give me some kind of game harness so I can debug features without
 * playing all the way to them. Not cheat codes but a developer interface."
 *
 * ON ONLY IN A DEVELOPER'S BUILD. The page has to be opened with `?dev`
 * (index.html?dev=1): the Electron dev shell does that by itself (it is not
 * packaged), `electron . --dev` does it for a packaged-style run, and a
 * browser does it when you add it to the address. The released game never
 * opens it, so there is nothing for a player to find: no key, no code.
 *
 * CTRL+` opens and closes it (2026-12-19; it was plain ` until then). The
 * plain key is the station cutaway's, and has been since 2026-11-02: the
 * panel took it first, before the game could hear it, so in every
 * developer's run the cutaway could only be reached through Options. That
 * is the view the station work most wants to look at. While a field in the
 * panel has the keyboard the game hears nothing, so typing a star's name
 * does not fly the ship. What it does, every part of it through the game's
 * own functions:
 *
 *   - WHERE YOU ARE: system, port, hull and integrity, the deck, the room
 *     and its compartment number, x/z, frames a second.
 *   - SHIP: become any hull (the Crawler in any livery), with or without a
 *     crew, docked where you are.
 *   - ABOARD: stand up; go to any room on any deck of her, by its name and
 *     number; and check her decks (every room reachable from her airlock,
 *     at sea, at general quarters, at GQ with the tram out).
 *   - WORLD: go to any star by name, dock at any port in the system, launch.
 *   - STATE: hull integrity (what the tram's battery rule reads), credits.
 *   - LAUNCH: the launcher (devlaunch.js) — open its form, launch the last
 *     scenario again from scratch, or keep where you are as a scenario.
 *
 * THE LAUNCHER'S FORM lives here too, because it is the same kind of thing:
 * a developer's page over the game, that the released game never builds.
 * `?dev=1&start=dev` opens it instead of the title card (`npm run launcher`
 * in the Electron shell); the panel's Launcher button opens it in a run.
 *
 * Nothing it does is saved specially: what it changes is the career's own
 * state, so a save made after using it is a save of that state. Use a
 * scratch career (the probe tools already run with a scratch profile). */
(function (global) {
  'use strict';
  var loc = global.location;
  var on = !!(loc && /[?&]dev(=|&|$)/.test(loc.search || ''));
  var H = { on: on };
  global.DevHarness = H;
  if (!on || !global.document) return;

  var doc = global.document, panel = null, out = null, open = false, timer = null;
  function G() { return global.Game; }
  function log(s) {
    if (!out) return;
    var line = doc.createElement('div');
    line.textContent = s;
    out.insertBefore(line, out.firstChild);
    while (out.childNodes.length > 40) out.removeChild(out.lastChild);
  }
  H.log = log;

  /* ---- the game's own handles ------------------------------------------ */
  function ship() { var g = G(); return g && g.ship; }
  function plan() { var g = G(); return g && g.walk && g.walk.plan ? (g.walk.plan.ship || g.walk.plan) : null; }
  function interior() {
    var s = ship(), R = global.Render;
    return s && R && R.shipInterior ? R.shipInterior(s) : null;
  }
  function standUp() {
    var g = G(), dev = global.GameDev;
    if (g.walk) return true;
    if (!dev || !dev.startShipWalk) { log('no GameDev.startShipWalk'); return false; }
    dev.startShipWalk('seat');
    return !!g.walk;
  }

  /* Become a hull: as the probes do it (tools/probe-naval.js). */
  function become(hullId, livery, crew) {
    var g = G(), C = global.Combat, h = C && C.HULLS[hullId];
    if (!h) { log('no hull ' + hullId); return; }
    g.walk = null;
    var s = g.ship;
    s.hullId = hullId; s.dryMass = h.dryMass; s.turret = null; s._deck = null; s._cockpit = null;
    if (hullId === 'crawler') s.livery = livery === 'civ' ? null : livery; else s.livery = null;
    if (s.hullMax !== undefined && h.hullMax) { s.hullMax = h.hullMax; s.hullHp = h.hullMax; }
    if (crew && global.Crew && global.Crew.crewNeeded) {
      var need = global.Crew.crewNeeded(hullId, true), list = [], n = 0;
      ['pilot', 'engineer', 'gunner', 'medic'].forEach(function (role) {
        for (var i = 0; i < (need[role] || 0); i++) {
          list.push({ id: 'dev|' + role + i, name: 'Dev ' + role + ' ' + (i + 1), role: role, rating: 3, paidTo: g.t });
          n++;
        }
      });
      s.crew = list;
      log('crew: ' + n);
    }
    log('now a ' + (h.name || hullId) + (hullId === 'crawler' ? ' (' + (livery || 'civ') + ')' : ''));
  }

  /* Somewhere to stand in a room: its middle, or the nearest spot to it
   * walk.js will stand you on. devlaunch.js's, since the launcher stands
   * you in rooms too (2026-12-19); one copy. */
  function spotIn(dp, r) { return global.DevLaunch.spotIn(dp, r); }
  function goTo(deck, roomId) {
    if (!standUp()) return;
    var g = G(), whole = plan();
    if (!whole) { log('not aboard'); return; }
    var dp = whole.decks ? whole.decks[deck] : whole;
    var r = whole.rooms.filter(function (q) { return q.id === roomId; })[0];
    if (!dp || !r) { log('no such room'); return; }
    var at = spotIn(dp, r);
    g.walk.plan = dp; g.walk.deck = dp.deck; g.walk.x = at[0]; g.walk.z = at[1];
    g.walk.ride = null; g.walk.rideDy = 0; g.walk.dy = 0; g.walk.outside = false;
    log('→ ' + roomName(r) + ' (' + deckName(whole, deck) + ')');
  }
  function roomName(r) { return (r.label || r.sub || r.kind || r.id).trim(); }
  function deckName(whole, dk) {
    return (whole.deckName && whole.deckName[dk]) || (global.ShipDeck && global.ShipDeck.DECK_NAME[dk]) || dk;
  }

  /* Every room of her decks reachable from her airlock: at sea, at
   * general quarters, and at GQ with the tram out (navaldeck.js). */
  function checkDecks() {
    var d = interior(), N = global.NavalDeck;
    if (d && d.plan.block) {
      /* The reactor block: every room joined to her airlock through doors. */
      var pl = d.plan, adj = {}, seen = {}, q = ['airlock'];
      pl.rooms.forEach(function (r) { adj[r.id] = []; });
      pl.doors.forEach(function (dr) { if (adj[dr.a] && adj[dr.b]) { adj[dr.a].push(dr.b); adj[dr.b].push(dr.a); } });
      seen.airlock = true;
      while (q.length) { var id = q.shift(); adj[id].forEach(function (o) { if (!seen[o]) { seen[o] = true; q.push(o); } }); }
      var cut = pl.rooms.filter(function (r) { return r.walk !== false && !seen[r.id]; });
      log('reactor block, layout ' + pl.block + ': ' + (cut.length ? cut.length + ' rooms cut off: ' + cut.map(function (r) { return r.id; }).join(', ') : 'every room reachable'));
      return;
    }
    if (!d || !d.plan.naval || !N) { log('no naval decks on this hull'); return; }
    var L = d.plan.naval.layout, from = L.airlock || L.bridge;
    /* Under 75 % hull she is at GQ by herself (NavalDeck.GQ_BELOW). */
    [['at sea, hull 100 %', 'normal', 1], ['GQ called', 'zebra', 1], ['hull 60 % (GQ by itself)', 'normal', 0.6],
     ['hull 30 % (tram out)', 'normal', 0.3]].forEach(function (c) {
      var seen = N.reachable(L, from, c[1], null, c[2]);
      var miss = L.rooms.filter(function (r) { return r.walk !== false && !seen[r.id]; });
      log(c[0] + ': ' + (miss.length ? miss.length + ' rooms cut off: ' + miss.slice(0, 4).map(function (r) { return r.comp || r.id; }).join(', ') : 'every room reachable'));
    });
    var nv = d.plan.naval;
    log('fitted: ' + (nv.narrowed || []).length + ' narrowed, ' + (nv.lowered || []).length + ' lowered, ' + (nv.dropped || []).length + ' dropped, ' +
        (nv.misfit || []).length + ' outside her');
  }

  /* ---- the world ---------------------------------------------------------- */
  function stars(q) {
    var g = G(), Gx = global.Galaxy;
    q = (q || '').toLowerCase();
    return g.galaxy.stars.filter(function (s) { return !q || String(s.name || '').toLowerCase().indexOf(q) >= 0; })
      .sort(function (a, b) { return Gx.distance3(a, g.here) - Gx.distance3(b, g.here); }).slice(0, 12);
  }
  function enterStar(id) {
    var g = G(), st = g.galaxy.stars.filter(function (s) { return String(s.id) === String(id); })[0];
    if (!st) return;
    g.walk = null;
    if (g.ship.docked) global.Sim.undockShip(g.ship, g.sys, g.t, 0.003);
    g.enterSystem(st, { fresh: true });
    log('→ ' + st.name);
  }
  function ports() {
    var g = G();
    return ((g.sys && g.sys.bodies) || []).filter(function (b) { return b.market; });
  }
  function dockAt(id) {
    var g = G(), b = ports().filter(function (p) { return String(p.id) === String(id); })[0];
    if (!b) return;
    g.walk = null;
    if (g.ship.docked) global.Sim.undockShip(g.ship, g.sys, g.t, 0.003);
    global.Sim.dockShip(g.ship, b, g.sys, g.t);
    log('docked at ' + b.name);
  }
  function launch() {
    var g = G();
    if (!g.ship.docked) { log('not docked'); return; }
    g.walk = null;
    global.Sim.undockShip(g.ship, g.sys, g.t, 0.003);
    log('launched');
  }

  /* ---- the panel ---------------------------------------------------------- */
  var CSS = [
    '#devh{position:fixed;top:44px;right:8px;width:360px;max-height:calc(100vh - 120px);overflow:auto;z-index:99999;',
    'background:rgba(8,12,18,.94);color:#cfe3f4;font:12px/1.4 Consolas,monospace;border:1px solid #2f4a63;padding:8px 10px;}',
    '#devh h4{margin:10px 0 4px;color:#7fd6c0;font-size:12px;letter-spacing:.06em;}',
    '#devh select,#devh input,#devh button{font:12px Consolas,monospace;background:#132030;color:#dfefff;border:1px solid #34506b;margin:2px 2px 2px 0;padding:2px 5px;}',
    '#devh button:hover{background:#1d3246;cursor:pointer}',
    '#devh .st{white-space:pre;color:#e8f2fb;background:#0c1622;padding:4px;border:1px solid #1f3346}',
    '#devh .log{color:#9fb8cc;max-height:150px;overflow:auto;border-top:1px solid #23394e;margin-top:6px;padding-top:4px}',
    '#devh .tag{float:right;color:#ffb86b}'
  ].join('');
  function el(tag, attrs, kids) {
    var e = doc.createElement(tag);
    for (var k in (attrs || {})) {
      if (k === 'on') for (var ev in attrs.on) e.addEventListener(ev, attrs.on[ev]);
      else if (k === 'text') e.textContent = attrs[k];
      else e.setAttribute(k, attrs[k]);
    }
    (kids || []).forEach(function (c) { if (c) e.appendChild(c); });
    return e;
  }
  function opt(v, t) { var o = el('option', { value: v, text: t }); return o; }

  /* The reactor block's layout (shipdeck.js BLOCK_HULLS): A or B, or her
   * own seed's. Rebuilt and stood up again where you were standing. */
  function setBlock(v) {
    var s = ship(), SD = global.ShipDeck, g = G();
    if (!s || !SD || !SD.BLOCK_HULLS || !SD.BLOCK_HULLS[s.hullId]) { log('only the Peregrine, Cutter, Longhaul and Tanker have it'); return; }
    var was = !!g.walk;
    if (v) s.blockVariant = v; else delete s.blockVariant;
    g.walk = null;
    if (was) standUp();
    var d = interior();
    log('reactor block layout ' + (d && d.plan.block) + (v ? '' : ' (her own)'));
  }
  var blockSel;
  var st = null, hullSel, livSel, crewChk, deckSel, roomSel, starIn, starSel, portSel, hullIn, credIn;
  function build() {
    var style = el('style', { text: CSS });
    doc.head.appendChild(style);
    st = el('div', { 'class': 'st' });
    hullSel = el('select');
    Object.keys(global.Combat.HULLS).sort().forEach(function (id) { hullSel.appendChild(opt(id, id + ' — ' + (global.Combat.HULLS[id].name || ''))); });
    livSel = el('select', {}, [opt('civ', 'civilian'), opt('navy', 'navy'), opt('syn', 'syndicate')]);
    blockSel = el('select', {}, [opt('', 'her own'), opt('A', 'A: side door into the bridge'), opt('B', 'B: avionics bay, bridge forward')]);
    crewChk = el('input', { type: 'checkbox', checked: 'checked' });
    deckSel = el('select', { on: { change: fillRooms } });
    roomSel = el('select');
    starIn = el('input', { placeholder: 'star name', size: 14, on: { input: fillStars } });
    starSel = el('select');
    portSel = el('select');
    hullIn = el('input', { type: 'range', min: 0, max: 100, value: 100, on: { input: function () { setHull(+hullIn.value); } } });
    credIn = el('input', { type: 'number', value: 1000000, style: 'width:110px' });
    out = el('div', { 'class': 'log' });
    panel = el('div', { id: 'devh' }, [
      el('span', { 'class': 'tag', text: 'DEV' }),
      el('div', { text: 'Developer harness  ·  Ctrl+` to close' }),
      /* Back to the launcher (2026-12-19), on the Electron dev run that has
       * the plans bridge; a browser has no launcher to go back to. Named
       * "window" since 2026-12-23: the LAUNCH section's "Launcher…" below
       * is the other one, the in-page scenario form (devlaunch.js), and two
       * buttons with one name is a coin toss. */
      global.PlansBridge ? el('button', { text: 'Launcher window', title: 'seed, start, the four designers, tests and the crash log', on: { click: function () { global.PlansBridge.openLauncher(); } } }) : el('span'),
      st,
      el('h4', { text: 'LAUNCH' }),
      el('button', { text: 'Launcher…', on: { click: function () { toggle(); launcher(true); } } }),
      el('button', { text: 'Relaunch', title: 'the last scenario again, from scratch', on: { click: relaunch } }),
      el('button', { text: 'Keep as scenario', title: 'where you are now, as a scenario in the launcher', on: { click: keepHere } }),
      el('h4', { text: 'SHIP' }),
      hullSel, livSel, el('label', { text: ' crew ' }), crewChk,
      el('button', { text: 'Become', on: { click: function () { become(hullSel.value, livSel.value, crewChk.checked); refresh(true); } } }),
      el('br'), el('label', { text: 'reactor block layout ' }), blockSel,
      el('button', { text: 'Use', on: { click: function () { setBlock(blockSel.value); refresh(true); } } }),
      el('h4', { text: 'ABOARD' }),
      el('button', { text: 'Stand up', on: { click: function () { standUp(); refresh(true); } } }),
      el('button', { text: 'Refresh decks', on: { click: function () { refresh(true); } } }),
      el('button', { text: 'Check decks', on: { click: checkDecks } }),
      el('br'), deckSel, el('br'), roomSel,
      el('button', { text: 'Go', on: { click: function () { goTo(deckSel.value, roomSel.value); } } }),
      el('h4', { text: 'WORLD' }),
      starIn, starSel, el('button', { text: 'Go to star', on: { click: function () { enterStar(starSel.value); refresh(true); } } }),
      el('br'), portSel, el('button', { text: 'Dock', on: { click: function () { dockAt(portSel.value); refresh(true); } } }),
      el('button', { text: 'Launch', on: { click: launch } }),
      el('h4', { text: 'STATE' }),
      el('label', { text: 'reactor ' }),
      el('button', { text: 'Scram', on: { click: function () { reactor('scram'); } } }),
      el('button', { text: 'Restart', on: { click: function () { reactor('restart'); } } }),
      el('br'),
      el('label', { text: 'hull % ' }), hullIn,
      el('br'), el('label', { text: 'credits ' }), credIn,
      el('button', { text: 'Set', on: { click: function () { G().ship.credits = +credIn.value || 0; log('credits ' + G().ship.credits); } } }),
      out
    ]);
    /* The game listens on the window; a field in here keeps its keys. */
    panel.addEventListener('keydown', function (e) { if (!devKey(e)) e.stopPropagation(); });
    panel.addEventListener('keyup', function (e) { e.stopPropagation(); });
    doc.body.appendChild(panel);
  }
  /* The reactor (shipdeck.js reactorPower): scram drops her to the
   * afterglow; restart brings her back up, slowly. Your ship. */
  function reactor(how) {
    var s = ship(), SD = global.ShipDeck, g = G();
    if (!s || !SD || !SD.scramReactor) return;
    if (how === 'scram') SD.scramReactor(s, g.t); else SD.restartReactor(s, g.t);
    log('reactor ' + (how === 'scram' ? 'scrammed' : 'restarting'));
  }
  function reactorLine() {
    var s = ship(), SD = global.ShipDeck, g = G();
    if (!s || !SD || !SD.reactorPower) return '-';
    var p = SD.reactorPower(s, g.t), sc = s.reactor && s.reactor.scramAt !== undefined && s.reactor.scramAt !== null;
    return (p * 100).toFixed(1) + ' %' + (sc ? '  SCRAMMED' : '');
  }
  function setHull(pct) {
    var s = ship();
    if (!s || !s.hullMax) return;
    s.hullHp = s.hullMax * pct / 100;
    log('hull ' + pct + ' %');
  }
  function fillRooms() {
    var whole = plan() || (interior() || {}).plan;
    roomSel.innerHTML = '';
    if (!whole) return;
    var dk = deckSel.value;
    whole.rooms.filter(function (r) { return (whole.decks ? r.deck === dk : true) && r.walk !== false; })
      .sort(function (a, b) { return b.z1 - a.z1; })
      .forEach(function (r) { roomSel.appendChild(opt(r.id, roomName(r))); });
  }
  function fillStars() {
    starSel.innerHTML = '';
    stars(starIn.value).forEach(function (s) { starSel.appendChild(opt(s.id, s.name)); });
  }
  function refresh(lists) {
    var g = G();
    if (!g || !g.ship) return;
    var s = g.ship, w = g.walk, whole = plan() || (interior() || {}).plan;
    var room = w && global.Walk ? global.Walk.roomAt(w.plan, w.x, w.z) : null;
    var port = s.docked && g.sys ? (g.sys.bodies.filter(function (b) { return b.id === s.docked; })[0] || {}).name : null;
    st.textContent = [
      'system  ' + (g.here ? g.here.name : '-') + (port ? '   docked: ' + port : ''),
      'ship    ' + s.hullId + (s.livery ? ' (' + s.livery + ')' : '') + '   hull ' + (s.hullMax ? Math.round(100 * s.hullHp / s.hullMax) + ' %' : '-'),
      'aboard  ' + (w ? (whole && whole.decks ? deckName(whole, w.plan.deck || 'main') : 'her deck') : 'seated / flying'),
      'room    ' + (room ? roomName(room) : '-'),
      'at      ' + (w ? 'x ' + w.x.toFixed(2) + '  z ' + w.z.toFixed(2) + '  floor ' + (w.plan.floorY || 0).toFixed(2) : '-'),
      'reactor ' + reactorLine(),
      'fps     ' + Math.round(g.fps || 0)
    ].join('\n');
    if (!lists) return;
    hullSel.value = s.hullId; livSel.value = s.livery || 'civ';
    deckSel.innerHTML = '';
    if (whole) {
      (whole.decks ? (whole.deckAll || whole.deckOrder || Object.keys(whole.decks)) : ['main']).forEach(function (dk) {
        if (whole.decks && !whole.decks[dk]) return;
        deckSel.appendChild(opt(dk, deckName(whole, dk)));
      });
    }
    if (w && whole && whole.decks && w.plan.deck) deckSel.value = w.plan.deck;
    fillRooms();
    fillStars();
    portSel.innerHTML = '';
    ports().forEach(function (b) { portSel.appendChild(opt(b.id, b.name)); });
  }
  function toggle() {
    if (!panel) build();
    /* The panel is for the run; over the launcher's form it would open
     * underneath it, so the key takes you back to the run first. */
    if (!open && lopen) launcher(false);
    open = !open;
    panel.style.display = open ? 'block' : 'none';
    if (open) { refresh(true); timer = setInterval(function () { refresh(false); }, 250); }
    else { clearInterval(timer); if (doc.activeElement && panel.contains(doc.activeElement)) doc.activeElement.blur(); }
  }
  /* ---- the launcher's form (devlaunch.js) ---------------------------------
   * A page over the game, like the panel: the scenario on the left of every
   * row, and LAUNCH. Every list in it comes from the game's own tables —
   * Combat.HULLS and EQUIPMENT, the galaxy and the system built from the
   * seed — so a hull or a fitting added to the game turns up here without
   * anybody touching this file. While it is open the game is paused and
   * hears no keys. */
  var LCSS = [
    '#devl{position:fixed;inset:0;z-index:100000;overflow:auto;background:rgba(3,6,12,.97);color:#cfe3f4;',
    'font:12px/1.45 Consolas,ui-monospace,monospace;padding:10px 14px 70px;box-sizing:border-box}',
    '#devl *{box-sizing:border-box}',
    '#devl header{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;border-bottom:1px solid #2f4a63;padding-bottom:8px;margin-bottom:8px}',
    '#devl header b{color:#7fd6c0;font-size:14px;letter-spacing:.08em}',
    '#devl .cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:10px}',
    '#devl section{border:1px solid #23394e;background:#08111b;padding:8px 10px}',
    '#devl h4{margin:8px 0 4px;color:#7fd6c0;font-size:12px;letter-spacing:.06em}',
    '#devl h4:first-child{margin-top:0}',
    '#devl label{display:inline-block;margin:2px 10px 2px 0;color:#9fb8cc}',
    '#devl select,#devl input,#devl button,#devl textarea{font:12px Consolas,monospace;background:#132030;color:#dfefff;',
    'border:1px solid #34506b;margin:2px 2px 2px 0;padding:3px 5px}',
    '#devl input[type=number]{width:84px}',
    '#devl select{max-width:100%}',
    '#devl select[size]{width:100%}',
    '#devl button:hover{background:#1d3246;cursor:pointer}',
    '#devl button.go{background:#c8552f;border-color:#ff8a5c;color:#160803;font-weight:bold;padding:4px 18px}',
    '#devl .row{display:flex;flex-wrap:wrap;align-items:center;gap:2px 6px}',
    '#devl .mut{color:#7d93a6}',
    '#devl .bad{color:#ff8a7a}',
    '#devl .warn{color:#ffcf6b}',
    '#devl .chips span{display:inline-block;background:#132a3c;border:1px solid #2a4a63;padding:1px 6px;margin:2px 3px 2px 0}',
    '#devl .chips span button{margin:0 0 0 4px;padding:0 4px;border:0;background:none;color:#ff9b8a}',
    '#devl .meter{height:6px;background:#132030;margin:1px 0 4px}',
    '#devl .meter i{display:block;height:100%;background:#5fb4e6}',
    '#devl .meter i.over{background:#ff7a59}',
    '#devl footer{position:fixed;left:0;right:0;bottom:0;background:#060c14;border-top:1px solid #2f4a63;padding:6px 14px;',
    'display:flex;flex-wrap:wrap;gap:4px 10px;align-items:center}',
    '#devl .kv{white-space:pre;color:#e8f2fb;background:#0c1622;padding:4px;border:1px solid #1f3346;margin-top:4px}',
    '#devl textarea{width:100%;height:90px}'
  ].join('');
  var lpanel = null, lopen = false, cur = null, wasPaused = false, lbits = {};
  function L() { return global.DevLaunch; }
  function lsay(t, cls) { if (lbits.status) { lbits.status.textContent = t; lbits.status.className = cls || 'mut'; } }

  function relaunch() {
    var s = (G() && G().devScenario) || L().lastOne();
    if (!s) { log('nothing launched yet: open the launcher'); return; }
    go(s);
  }
  function keepHere() {
    var g = G();
    if (!g || !g.ship) return;
    cur = L().capture(g);
    if (open) toggle();
    launcher(true);
    lsay('Where you are, as a scenario: name it and press Keep, or launch it.', 'warn');
  }
  /* LAUNCH: from scratch every time — newGame for the seed, then the
   * scenario — and the address follows, so reloading the page launches it
   * again and the address is a link to it. */
  function go(s) {
    var D = L(), g = G();
    s = D.normalize(s);
    D.remember(s);
    var res = D.apply(g, s, global.GameDev, { fresh: true });
    try { global.history.replaceState(null, '', '?' + D.query(s) + '#' + encodeURIComponent(s.seed)); } catch (e) {}
    log('launched: ' + D.describe(s, g));
    res.notes.forEach(function (n) { log('  note: ' + n); });
    res.refused.forEach(function (n) { log('  refused ' + n); });
    res.forced.forEach(function (n) { log('  fitted anyway ' + n); });
    if (lopen) launcher(false);
    wasPaused = false;
    return res;
  }

  /* ---- the form's parts -------------------------------------------------- */
  function sel(list, value, onchange, attrs) {
    var s = el('select', attrs || {});
    fillSel(s, list, value);
    if (onchange) s.addEventListener('change', function () { onchange(s.value); });
    return s;
  }
  /* list: [[value, text]] or [[groupLabel, [[value, text]...]]] */
  function fillSel(s, list, value) {
    s.innerHTML = '';
    list.forEach(function (o) {
      if (Array.isArray(o[1])) {
        var g = el('optgroup', { label: o[0] });
        o[1].forEach(function (q) { g.appendChild(opt(q[0], q[1])); });
        s.appendChild(g);
      } else s.appendChild(opt(o[0], o[1]));
    });
    if (value !== undefined && value !== null) s.value = String(value);
  }
  function inp(type, value, onchange, attrs) {
    var a = attrs || {};
    a.type = type;
    var i = el('input', a);
    if (type === 'checkbox') { i.checked = !!value; i.addEventListener('change', function () { onchange(i.checked); }); }
    else { i.value = value === null || value === undefined ? '' : value; i.addEventListener('change', function () { onchange(i.value); }); }
    return i;
  }
  function lab(text, ctl) { return el('label', {}, [doc.createTextNode(text + ' '), ctl]); }
  function setVal(ctl, v) {
    if (!ctl || doc.activeElement === ctl) return;
    if (ctl.type === 'checkbox' || ctl.type === 'radio') ctl.checked = !!v;
    else ctl.value = v === null || v === undefined ? '' : String(v);
  }
  function radios(name, list, value, onchange) {
    var box = el('div', { 'class': 'row' }), inputs = {};
    list.forEach(function (o) {
      var r = el('input', { type: 'radio', name: name, value: o[0] });
      if (o[0] === value) r.checked = true;
      r.addEventListener('change', function () { if (r.checked) onchange(o[0]); });
      inputs[o[0]] = r;
      box.appendChild(el('label', {}, [r, doc.createTextNode(' ' + o[1])]));
    });
    box._set = function (v) { Object.keys(inputs).forEach(function (k) { inputs[k].checked = k === v; }); };
    return box;
  }
  function edit(fn) { return function (v) { fn(v); redraw(); }; }

  function hullList() {
    var C = global.Combat, order = { S: 0, M: 1, L: 2, XL: 3 };
    return Object.keys(C.HULLS).map(function (id) { return C.HULLS[id]; })
      .sort(function (a, b) { return (order[a.size] - order[b.size]) || (a.price - b.price); })
      .map(function (h) { return [h.id, h.name + '  (' + h.id + ', ' + h.size + ', ' + Math.round(h.price / 1000) + 'k)']; });
  }
  function equipList() {
    var C = global.Combat, by = {};
    Object.keys(C.EQUIPMENT).forEach(function (id) {
      var it = C.EQUIPMENT[id];
      (by[it.slot] = by[it.slot] || []).push([id, it.name + '  · ' + (it.power || 0) + ' MW, ' + (it.mass || 0) + ' t']);
    });
    return (C.SLOT_ORDER || Object.keys(by)).filter(function (k) { return by[k]; })
      .map(function (k) { return [(C.SLOT_LABEL && C.SLOT_LABEL[k]) || k, by[k].sort(function (a, b) { return a[1] < b[1] ? -1 : 1; })]; });
  }

  function buildLauncher() {
    var D = L(), C = global.Combat;
    if (!doc.getElementById('devl-css')) { var css = el('style', { id: 'devl-css', text: LCSS }); doc.head.appendChild(css); }
    var b = lbits;
    /* WORLD */
    b.seed = inp('text', cur.seed, function (v) { cur.seed = v.trim() || 'kawartha'; cur.star = null; cur.where.port = null; cur.where.body = null; cur.where.field = null; redraw(true); }, { size: 14 });
    b.starQ = inp('text', '', function () {}, { placeholder: 'search stars', size: 14 });
    b.starQ.addEventListener('input', function () { fillStars2(); });
    b.stars = sel([], null, edit(function (v) { cur.star = v; cur.where.port = null; cur.where.body = null; cur.where.field = null; }), { size: 9 });
    b.sysInfo = el('div', { 'class': 'mut' });
    b.worlds = el('div', { 'class': 'kv' });
    /* WHERE */
    b.kind = radios('devl-kind', D.KINDS.map(function (k) { return [k, D.KIND_NAME[k]]; }), cur.where.kind, edit(function (v) { cur.where.kind = v; }));
    b.port = sel([], null, edit(function (v) { cur.where.port = v; }));
    var models = global.PortLib ? Object.keys(global.PortLib).sort() : [];
    b.modelList = el('datalist', { id: 'devl-models' });
    models.forEach(function (m) { b.modelList.appendChild(opt(m, m + ' (' + (global.PortLib[m].kind || '?') + ')')); });
    b.portModel = inp('text', cur.where.portModel, edit(function (v) { cur.where.portModel = v.trim(); }), { list: 'devl-models', placeholder: 'its own', size: 18 });
    b.pose = radios('devl-pose', D.POSES.map(function (k) { return [k, D.POSE_NAME[k]]; }), cur.where.pose, edit(function (v) { cur.where.pose = v; cur.where.room = ''; }));
    b.deckRoom = sel(D.DECK_ROOMS.map(function (k) { return [k, D.DECK_ROOM_NAME[k]]; }), cur.where.room, edit(function (v) { cur.where.room = v; }));
    b.shipRoom = inp('text', cur.where.room, edit(function (v) { cur.where.room = v.trim(); }), { placeholder: 'e.g. reactor, bridge, n2', size: 20 });
    b.body = sel([], null, edit(function (v) { cur.where.body = v; }));
    b.radii = inp('number', cur.where.radii, edit(function (v) { cur.where.radii = +v; cur.where.altKm = null; }), { step: 0.05, min: 1.001 });
    b.alt = inp('number', cur.where.altKm, edit(function (v) { cur.where.altKm = v === '' ? null : +v; }), { step: 10, min: 0, placeholder: 'from radii' });
    b.incl = inp('number', cur.where.inclDeg, edit(function (v) { cur.where.inclDeg = +v; }), { step: 5 });
    b.polar = inp('checkbox', cur.where.polar, edit(function (v) { cur.where.polar = v; }));
    b.phase = inp('number', cur.where.phaseDeg, edit(function (v) { cur.where.phaseDeg = +v; }), { step: 15 });
    b.field = sel([], null, edit(function (v) { cur.where.field = v; }));
    b.rock = inp('number', cur.where.rock, edit(function (v) { cur.where.rock = +v; }), { step: 1, min: 0 });
    b.stand = inp('number', cur.where.standKm, edit(function (v) { cur.where.standKm = +v; }), { step: 0.05, min: 0.01 });
    b.nearBody = sel([], null, edit(function (v) { cur.where.body = v; }));
    b.dist = inp('number', cur.where.distKm, edit(function (v) { cur.where.distKm = +v; }), { step: 1, min: 0.01 });
    b.stateInfo = el('div', { 'class': 'mut' });
    b.view = radios('devl-view', [['cockpit', 'cockpit'], ['orbit', 'outside (orbit camera)']], cur.view.mode, edit(function (v) { cur.view.mode = v; }));
    b.cutaway = inp('checkbox', cur.view.cutaway, edit(function (v) { cur.view.cutaway = v; }));
    b.clock = inp('number', cur.state.clockDays, edit(function (v) { cur.state.clockDays = +v || 0; }), { step: 1, min: 0 });
    b.pDocked = el('div', {}, [lab('port', b.port), el('br'), lab('port model', b.portModel), b.modelList,
      el('div', { 'class': 'mut', text: 'A model from src/ports.js worn by every port of this one\'s role, for this run.' }),
      b.pose, b.deckRoomRow = el('div', {}, [lab('room on the deck', b.deckRoom)]),
      b.shipRoomRow = el('div', {}, [lab('room aboard', b.shipRoom)])]);
    b.pOrbit = el('div', {}, [lab('world', b.body), el('br'), lab('radius in radii', b.radii), lab('or altitude km', b.alt), el('br'),
      lab('inclination°', b.incl), lab('polar', b.polar), lab('phase°', b.phase)]);
    b.pRock = el('div', {}, [lab('field', b.field), el('br'), lab('rock #', b.rock), lab('stand off km', b.stand)]);
    b.pNear = el('div', {}, [lab('body', b.nearBody), lab('km off', b.dist),
      el('div', { 'class': 'mut', text: 'Sunward of it, matched to it, nose on: an approach to fly from.' })]);
    b.pState = el('div', {}, [b.stateInfo]);
    /* SHIP */
    b.hull = sel(hullList(), cur.ship.hull, edit(function (v) { cur.ship.hull = v; }));
    b.hullInfo = el('div', { 'class': 'mut' });
    b.livery = sel([['civ', 'civilian'], ['navy', 'navy'], ['syn', 'syndicate']], cur.ship.livery, edit(function (v) { cur.ship.livery = v; }));
    b.block = sel([['', 'her own'], ['A', 'A: side door into the bridge'], ['B', 'B: avionics bay, bridge forward']], cur.ship.block, edit(function (v) { cur.ship.block = v; }));
    b.liveryRow = el('div', {}, [lab('livery', b.livery)]);
    b.blockRow = el('div', {}, [lab('reactor block', b.block)]);
    b.std = inp('checkbox', cur.fit.standard, edit(function (v) { cur.fit.standard = v; }));
    b.stock = inp('checkbox', cur.fit.stock, edit(function (v) { cur.fit.stock = v; }));
    b.force = inp('checkbox', cur.fit.force, edit(function (v) { cur.fit.force = v; }));
    b.addEq = sel(equipList(), null);
    b.chosen = el('div', { 'class': 'chips' });
    b.budget = el('div');
    var mis = Object.keys(C.MISSILES).map(function (id) { return [id, C.MISSILES[id].name || id]; });
    b.seekId = sel([['', 'none']].concat(mis), cur.seekers.id, edit(function (v) { cur.seekers.id = v; if (v && !cur.seekers.n) cur.seekers.n = 4; }));
    b.seekN = inp('number', cur.seekers.n, edit(function (v) { cur.seekers.n = +v || 0; }), { min: 0, step: 1 });
    b.drones = inp('number', cur.drones, edit(function (v) { cur.drones = +v || 0; }), { min: 0, step: 1 });
    /* CREW AND STATE */
    b.crewMode = radios('devl-crew', [['none', 'nobody'], ['needed', 'what she needs'], ['custom', 'these']], cur.crew.mode, edit(function (v) { cur.crew.mode = v; }));
    b.cPilot = inp('number', cur.crew.pilot, edit(function (v) { cur.crew.pilot = +v || 0; }), { min: 0, step: 1 });
    b.cEng = inp('number', cur.crew.engineer, edit(function (v) { cur.crew.engineer = +v || 0; }), { min: 0, step: 1 });
    b.cGun = inp('number', cur.crew.gunner, edit(function (v) { cur.crew.gunner = +v || 0; }), { min: 0, step: 1 });
    b.rating = sel([1, 2, 3, 4, 5].map(function (n) { return [n, n + ' ' + global.Crew.ratingWord(n)]; }), cur.crew.rating, edit(function (v) { cur.crew.rating = +v; }));
    b.crewInfo = el('div', { 'class': 'mut' });
    b.credits = inp('number', cur.state.credits, edit(function (v) { cur.state.credits = +v || 0; }), { step: 1000 });
    b.fuel = inp('number', cur.state.fuelPct, edit(function (v) { cur.state.fuelPct = +v; }), { min: 0, step: 10 });
    b.hullPct = inp('number', cur.state.hullPct, edit(function (v) { cur.state.hullPct = +v; }), { min: 0, max: 100, step: 5 });
    var goods = ((global.Economy && global.Economy.COMMODITIES) || []).map(function (c) { return [c.id, c.name]; });
    b.cargoId = sel(goods, null);
    b.cargoT = inp('number', 10, function () {}, { min: 1, step: 1 });
    b.cargo = el('div', { 'class': 'chips' });
    /* FOOTER */
    b.name = inp('text', cur.name, edit(function (v) { cur.name = v.trim(); }), { placeholder: 'name this scenario', size: 34 });
    b.ready = sel([], null);
    b.kept = sel([], null);
    b.text = el('textarea', { placeholder: 'a scenario as JSON, or a link\'s scn=…' });
    b.textBox = el('div', { style: 'display:none;flex-basis:100%' }, [b.text,
      el('button', { text: 'Load this', on: { click: function () {
        var t = b.text.value, m = /[?&]scn=([^&#\s]+)/.exec(t), s = L().decode(m ? m[1] : t);
        if (!s) { lsay('That is not a scenario.', 'bad'); return; }
        cur = s; redraw(true); lsay('Loaded from text.');
      } } })]);
    b.status = el('span', { 'class': 'mut' });

    lpanel = el('div', { id: 'devl' }, [
      el('header', {}, [el('b', { text: 'MANIFEST · developer\'s launcher' }), b.name,
        el('button', { 'class': 'go', text: 'LAUNCH ▶', on: { click: function () { go(cur); } } }),
        el('button', { text: 'Close', title: 'back to the run behind (Esc)', on: { click: function () { launcher(false); } } }),
        el('button', { text: 'Play normally', title: 'the title card and your saved career for this seed', on: { click: function () {
          global.location.href = global.location.pathname + '?dev=1#' + encodeURIComponent(cur.seed);
        } } }),
        el('span', { 'class': 'mut', text: 'Nothing a launch does is saved. Ctrl+` in the run: the panel, Relaunch, Keep as scenario.' })]),
      el('div', { 'class': 'cols' }, [
        el('section', {}, [el('h4', { text: 'WORLD' }), lab('seed', b.seed), el('br'), b.starQ, b.stars, b.sysInfo, b.worlds]),
        el('section', {}, [el('h4', { text: 'WHERE' }), b.kind, b.pDocked, b.pOrbit, b.pRock, b.pNear, b.pState,
          el('h4', { text: 'VIEW' }), b.view, lab('station cutaway on', b.cutaway), el('br'), lab('clock, days from the epoch', b.clock),
          el('div', { 'class': 'mut', text: 'The clock moves everything to where it is on that day: orbits, traffic, markets.' })]),
        el('section', {}, [el('h4', { text: 'SHIP' }), b.hull, b.hullInfo, b.liveryRow, b.blockRow,
          el('h4', { text: 'FIT' }), lab('standard kit (scoop, cruise drive)', b.std), el('br'), lab('her stock outfit', b.stock), el('br'),
          lab('fit anyway where a slot is free', b.force), el('br'), b.addEq,
          el('button', { text: 'Add', on: { click: function () { if (b.addEq.value) { cur.fit.items.push(b.addEq.value); redraw(); } } } }),
          b.chosen, b.budget,
          el('h4', { text: 'RACKS' }), lab('seekers', b.seekId), lab('×', b.seekN), lab('drones', b.drones)]),
        el('section', {}, [el('h4', { text: 'CREW' }), b.crewMode,
          el('div', { 'class': 'row' }, [lab('pilots', b.cPilot), lab('engineers', b.cEng), lab('gunners', b.cGun)]),
          lab('rating', b.rating), b.crewInfo,
          el('h4', { text: 'STATE' }), lab('credits', b.credits), lab('fuel %', b.fuel), lab('hull %', b.hullPct),
          el('h4', { text: 'CARGO' }), b.cargoId, b.cargoT,
          el('button', { text: 'Add', on: { click: function () {
            var id = b.cargoId.value, t = +b.cargoT.value || 0;
            if (id && t > 0) { cur.state.cargo[id] = (cur.state.cargo[id] || 0) + t; redraw(); }
          } } }), b.cargo])
      ]),
      el('footer', {}, [
        lab('ready-made', b.ready), el('button', { text: 'Load', on: { click: function () {
          var s = L().builtIns()[+b.ready.value]; if (s) { cur = s; redraw(true); lsay('Loaded: ' + s.name); } } } }),
        lab('kept', b.kept),
        el('button', { text: 'Load', on: { click: function () { var s = L().saved()[b.kept.value]; if (s) { cur = s; redraw(true); lsay('Loaded: ' + s.name); } } } }),
        el('button', { text: 'Delete', on: { click: function () { if (b.kept.value) { L().forget(b.kept.value); redraw(); lsay('Deleted.'); } } } }),
        el('button', { text: 'Keep', title: 'save under the name above', on: { click: function () {
          if (!cur.name) { lsay('Name it first (the box at the top).', 'bad'); return; }
          L().keep(cur); redraw(); lsay('Kept as "' + cur.name + '".'); } } }),
        el('button', { text: 'Copy link', on: { click: function () {
          var url = global.location.href.split('?')[0].split('#')[0] + '?' + L().query(cur) + '#' + encodeURIComponent(cur.seed);
          b.textBox.style.display = 'block'; b.text.value = url;
          try { global.navigator.clipboard.writeText(url); lsay('Link copied.'); } catch (e) { lsay('Link below.'); }
        } } }),
        el('button', { text: 'Export / import', on: { click: function () {
          var showing = b.textBox.style.display !== 'none';
          b.textBox.style.display = showing ? 'none' : 'block';
          if (!showing) b.text.value = JSON.stringify(L().normalize(cur), null, 1);
        } } }),
        b.status, b.textBox])
    ]);
    lpanel.addEventListener('keydown', function (e) {
      if (devKey(e)) return;
      e.stopPropagation();
      if (e.key === 'Escape') launcher(false);
      if (e.key === 'Enter' && e.ctrlKey) go(cur);
    });
    lpanel.addEventListener('keyup', function (e) { e.stopPropagation(); });
    doc.body.appendChild(lpanel);
  }

  function fillStars2() {
    var b = lbits, D = L(), list;
    try { list = D.stars(cur.seed, b.starQ.value, 60); } catch (e) { list = []; }
    var opts = list.map(function (s) {
      return [s.id, s.name + '  ' + s.ly.toFixed(1) + ' ly' + (s.faction ? '  ' + s.faction : '') + (s.restricted ? '  restricted' : '') + (s.blackSite ? '  black site' : '')];
    });
    var home = D.galaxyFor(cur.seed).home;
    var want = cur.star === null ? home.id : cur.star;
    if (!list.some(function (s) { return String(s.id) === String(want); })) {
      var st = D.galaxyFor(cur.seed).stars.filter(function (s) { return String(s.id) === String(want); })[0];
      if (st) opts.unshift([st.id, st.name + '  (chosen)']);
    }
    fillSel(b.stars, opts, want);
  }

  /* Everything that follows from the scenario, put back into the form. */
  function redraw(all) {
    var b = lbits, D = L(), C = global.Combat, w = cur.where;
    if (!lpanel) return;
    setVal(b.seed, cur.seed); setVal(b.name, cur.name);
    if (all) { b.starQ.value = ''; }
    fillStars2();
    var sys = null;
    try { sys = D.systemOf(cur.seed, cur.star); } catch (e) { sys = null; }
    var pl = D.places(sys);
    b.sysInfo.textContent = sys ? sys.name + ': ' + pl.worlds.length + ' worlds, ' + pl.ports.length + ' ports, ' + pl.fields.length + ' belt fields' +
      (sys.government && sys.government.name ? ', ' + sys.government.name : '') : 'no such star in this seed';
    b.worlds.textContent = pl.worlds.filter(function (x) { return x.kind !== 'star'; }).slice(0, 14).map(function (x) {
      return (x.kind === 'moon' ? '  ' : '') + x.name + '  ' + Math.round(x.radiusKm) + ' km, ' + x.g.toFixed(2) + ' g' +
        (x.air ? ', air' : '') + (x.habitable ? ', habitable' : '');
    }).join('\n') || '-';
    /* where */
    b.kind._set(w.kind);
    var dp = D.defaultPort(sys);
    fillSel(b.port, pl.ports.map(function (p) {
      return [p.id, p.name + '  · ' + (p.role || 'port') + ', ' + p.where + (p.livery !== 'civ' ? ', ' + p.livery : '') + '  (' + p.parent + ')'];
    }), w.port || (dp && dp.id));
    setVal(b.portModel, w.portModel);
    b.pose._set(w.pose);
    b.deckRoomRow.style.display = w.pose === 'deck' ? '' : 'none';
    b.shipRoomRow.style.display = w.pose === 'aboard' ? '' : 'none';
    setVal(b.deckRoom, w.pose === 'deck' ? w.room : ''); setVal(b.shipRoom, w.pose === 'aboard' ? w.room : '');
    var worldOpts = pl.worlds.map(function (x) { return [x.id, (x.kind === 'moon' ? '  ' : '') + x.name + ' (' + x.kind + ', ' + Math.round(x.radiusKm) + ' km)']; });
    fillSel(b.body, worldOpts, w.body || (sys && sys.bodies[1] ? sys.bodies[1].id : null));
    fillSel(b.nearBody, [['Ports', pl.ports.map(function (p) { return [p.id, p.name]; })], ['Worlds', worldOpts]], w.body || (dp && dp.id));
    fillSel(b.field, pl.fields.map(function (f) { return [f.id, f.name + ' · ' + f.belt + ' · ' + f.rocks + ' rocks']; }), w.field || (pl.fields[0] && pl.fields[0].id));
    setVal(b.radii, w.radii); setVal(b.alt, w.altKm); setVal(b.incl, w.inclDeg); setVal(b.polar, w.polar); setVal(b.phase, w.phaseDeg);
    setVal(b.rock, w.rock); setVal(b.stand, w.standKm); setVal(b.dist, w.distKm);
    b.incl.disabled = w.polar;
    b.stateInfo.textContent = w.rel ? 'Kept from a run: ' + Math.round(Math.sqrt(w.rel.pos.x * w.rel.pos.x + w.rel.pos.y * w.rel.pos.y + w.rel.pos.z * w.rel.pos.z)) +
      ' km from ' + w.body + ', with her velocity, at day ' + cur.state.clockDays.toFixed(3) + '.' : 'Only a kept scenario has this: Ctrl+` in a run, Keep as scenario.';
    b.pDocked.style.display = w.kind === 'docked' ? '' : 'none';
    b.pOrbit.style.display = w.kind === 'orbit' ? '' : 'none';
    b.pRock.style.display = w.kind === 'rock' ? '' : 'none';
    b.pNear.style.display = w.kind === 'near' ? '' : 'none';
    b.pState.style.display = w.kind === 'state' ? '' : 'none';
    b.view._set(cur.view.mode); setVal(b.cutaway, cur.view.cutaway); setVal(b.clock, cur.state.clockDays);
    /* ship */
    var h = C.HULLS[cur.ship.hull];
    setVal(b.hull, cur.ship.hull);
    b.hullInfo.textContent = h ? h.size + ' · ' + h.dryMass + ' t dry · hold ' + h.cargoCap + ' t · fit ' + (h.fitMass || 0) + ' t · ' + (h.powerMW || 0) + ' MW · hull ' + h.hullMax +
      ' · slots ' + Object.keys(h.slots || {}).filter(function (k) { return h.slots[k]; }).map(function (k) { return h.slots[k] + ' ' + k; }).join(', ') : 'no such hull';
    b.liveryRow.style.display = C.LIVERY_HULLS && C.LIVERY_HULLS[cur.ship.hull] ? '' : 'none';
    var SD = global.ShipDeck;
    b.blockRow.style.display = SD && SD.BLOCK_HULLS && SD.BLOCK_HULLS[cur.ship.hull] ? '' : 'none';
    setVal(b.livery, cur.ship.livery); setVal(b.block, cur.ship.block);
    setVal(b.std, cur.fit.standard); setVal(b.stock, cur.fit.stock); setVal(b.force, cur.fit.force);
    b.chosen.innerHTML = '';
    cur.fit.items.forEach(function (id, i) {
      var it = C.EQUIPMENT[id];
      b.chosen.appendChild(el('span', {}, [doc.createTextNode(it ? it.name : id),
        el('button', { text: '×', title: 'take it off the list', on: { click: function () { cur.fit.items.splice(i, 1); redraw(); } } })]));
    });
    if (!cur.fit.items.length) b.chosen.appendChild(el('span', { 'class': 'mut', text: 'nothing added' }));
    var fp = D.fitPreview(cur);
    b.budget.innerHTML = '';
    if (fp.summary) {
      var S = fp.summary;
      [['power', S.powerUsed, S.powerCap, 'MW'], ['fit mass', S.massUsed, S.massCap, 't'], ['slots', S.slots, S.slotsTotal, '']].forEach(function (m) {
        var frac = m[2] > 0 ? m[1] / m[2] : (m[1] > 0 ? 2 : 0);
        b.budget.appendChild(el('div', { 'class': frac > 1 ? 'bad' : '' , text: m[0] + '  ' + m[1] + ' / ' + m[2] + ' ' + m[3] }));
        b.budget.appendChild(el('div', { 'class': 'meter' }, [el('i', { 'class': frac > 1 ? 'over' : '', style: 'width:' + Math.min(100, Math.round(frac * 100)) + '%' })]));
      });
      b.budget.appendChild(el('div', { 'class': 'mut', text: 'fitted: ' + fp.fitted.map(function (f) { return f.name; }).join(', ') }));
      fp.forced.forEach(function (r) { b.budget.appendChild(el('div', { 'class': 'warn', text: 'fitted anyway - ' + r })); });
      fp.refused.forEach(function (r) { b.budget.appendChild(el('div', { 'class': 'bad', text: 'refused - ' + r })); });
    }
    setVal(b.seekId, cur.seekers.id); setVal(b.seekN, cur.seekers.n); setVal(b.drones, cur.drones);
    /* crew and state */
    b.crewMode._set(cur.crew.mode);
    setVal(b.cPilot, cur.crew.pilot); setVal(b.cEng, cur.crew.engineer); setVal(b.cGun, cur.crew.gunner); setVal(b.rating, cur.crew.rating);
    [b.cPilot, b.cEng, b.cGun].forEach(function (x) { x.disabled = cur.crew.mode !== 'custom'; });
    var need = fp.crew;
    b.crewInfo.textContent = need ? 'She needs, with you flying: ' + need.pilot + ' pilot, ' + need.engineer + ' engineer, ' + need.gunner + ' gunner.' : '';
    setVal(b.credits, cur.state.credits); setVal(b.fuel, cur.state.fuelPct); setVal(b.hullPct, cur.state.hullPct);
    b.cargo.innerHTML = '';
    Object.keys(cur.state.cargo).forEach(function (id) {
      b.cargo.appendChild(el('span', {}, [doc.createTextNode(id + ' ' + cur.state.cargo[id] + ' t'),
        el('button', { text: '×', on: { click: function () { delete cur.state.cargo[id]; redraw(); } } })]));
    });
    if (!Object.keys(cur.state.cargo).length) b.cargo.appendChild(el('span', { 'class': 'mut', text: 'empty hold' }));
    /* footer lists */
    fillSel(b.ready, D.builtIns().map(function (s, i) { return [i, s.name]; }));
    var kept = D.saved();
    fillSel(b.kept, Object.keys(kept).sort().map(function (k) { return [k, k]; }));
  }

  /* Open (true) or close (false) the launcher's form. */
  function launcher(want) {
    var g = G();
    if (want === undefined) want = !lopen;
    if (want && !lopen) {
      cur = cur || (g && g.devScenario) || L().lastOne() || L().defaults();
      if (!lpanel) buildLauncher();
      lpanel.style.display = 'block';
      lopen = true;
      if (g) { wasPaused = !!g.paused; g.paused = true; }
      if (global.document.exitPointerLock) try { global.document.exitPointerLock(); } catch (e) {}
      redraw(true);
    } else if (!want && lopen) {
      lpanel.style.display = 'none';
      lopen = false;
      if (g) g.paused = wasPaused;
      if (doc.activeElement && lpanel.contains(doc.activeElement)) doc.activeElement.blur();
    }
    return lopen;
  }
  H.launcher = launcher; H.go = go; H.relaunch = relaunch; H.keepHere = keepHere;
  H.scenario = function () { return cur; };

  function after(fn) { return function () { var r = fn.apply(null, arguments); if (open) refresh(true); return r; }; }
  become = after(become); goTo = after(goTo);
  H.toggle = toggle; H.reactor = function (how) { reactor(how); }; H.become = become; H.goTo = goTo; H.checkDecks = checkDecks; H.dockAt = dockAt; H.enterStar = enterStar;
  /* CTRL+` opens and closes it — first, before the game hears the key.
   * Plain ` goes on to the game, which flips the station cutaway with it
   * (see the note at the top). */
  function devKey(e) { return !!e.ctrlKey && (e.key === '`' || e.code === 'Backquote'); }
  global.addEventListener('keydown', function (e) {
    if (devKey(e)) { toggle(); e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
})(typeof window !== 'undefined' ? window : globalThis);
