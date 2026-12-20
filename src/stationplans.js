/* stationplans.js - the plan a station or a ship is built from (2026-12-19).
 *
 * Astra: "I want a planetary station designer tool, one for in orbit, and
 * one for floating on water or high density atmospheric cloud layers."
 * They are hers for now, and the stepping stone to players setting up
 * ports of their own in the mid to late game ("This is just a stepping
 * stone to that goal"), so everything here is pure and headless: the
 * format, the catalogue of pieces, the checks, the power chart and the
 * rules. The designer (designer.js) and later the player's version are
 * screens over this file; the game (Plan 2) builds from what it returns.
 *
 * THE CATALOGUE IS BUILT FROM THE GAME. Astra, approving the plan: "a good
 * place to start would be taking every current ship type, module type, and
 * ship subsystem, and turning each of them into its own section." So every
 * Combat.HULLS id is a section (a berth fitted to that hull), every kind of
 * module in Combat.EQUIPMENT is one, and every subsystem the ship decks
 * already have rooms for (shipdeck.js, navaldeck.js) is one. A test fails
 * if a hull or a module kind has none, so a new one cannot be forgotten.
 *
 * CONSOLES BELONG TO ROOM TYPES. "Stellar cartography and geophysics can be
 * reached from the same room, and the console which accesses that
 * subsystem is linked to that room type." So the survey scanners, the
 * magnetometer, the gravimeters and the sounders all work from one room
 * type, the survey room (ROOM_TYPES, consoleRoom).
 *
 * THE ORDER, Astra 2026-12-19: "After the entryway and ship pathing, then
 * crew elevators and catwalks can be added." The crew ways stay locked
 * until crewUnlocked(plan) - the entry and every berth's ship path pass.
 *
 * Units are metres; a plan is axis-aligned boxes on decks, as walk.js deck
 * plans are, and doors are the only way between rooms.
 */
(function (global) {
  'use strict';

  var FORMAT = 1;
  var KINDS = ['ground', 'rock', 'orbit', 'sea', 'cloud', 'ship'];
  /* The designer's four modes, and the kinds of plan each one makes. */
  var MODES = { ground: ['ground', 'rock'], orbit: ['orbit'], floating: ['sea', 'cloud'], ship: ['ship'] };

  /* Astra's groups ("group elevator type components, L, M and S size
   * berths, concourses, and interstitial areas as they are typically
   * found"), then the ship's own: its subsystems and its modules. */
  var GROUPS = ['entry', 'berths', 'elevators', 'concourses', 'interstitial', 'crewways', 'subsystems', 'modules'];
  var GROUP_LABEL = {
    entry: 'Entry', berths: 'Berths', elevators: 'Elevators', concourses: 'Concourses',
    interstitial: 'Interstitial', crewways: 'Crew ways', subsystems: 'Subsystems', modules: 'Modules'
  };
  var STATION = ['ground', 'rock', 'orbit', 'sea', 'cloud'];
  var ALL = KINDS.slice();

  /* The rooms consoles live in. A module's console works only in a room of
   * its type; one room type may serve several module kinds. */
  var ROOM_TYPES = {
    survey:  { label: 'Survey room (stellar cartography and geophysics)', consoles: ['survey', 'magnet', 'gravity', 'sounder'] },
    sensors: { label: 'Sensor room', consoles: ['scanner', 'analyser', 'portanalyser'] },
    weapons: { label: 'Weapons control', consoles: ['gun', 'turret', 'sinkrack', 'decoyrack'] },
    defence: { label: 'Defence room', consoles: ['shield', 'heatshield', 'ecm', 'shroud'] },
    comms:   { label: 'Comms room', consoles: ['transponder'] },
    reactor: { label: 'Reactor room', consoles: ['reactor'] },
    engine:  { label: 'Engine room', consoles: ['cruisedrive', 'gravdrive', 'skimmer'] },
    slip:    { label: 'Slipspace room', consoles: ['slipmildrive', 'slipslipdrive', 'slipbaffle', 'slipanchor'] },
    cargo:   { label: 'Cargo bay', consoles: ['scoop'] },
    hab:     { label: 'Habitation', consoles: ['hab'] }
  };
  function consoleRoom(kind) {
    for (var r in ROOM_TYPES) if (ROOM_TYPES[r].consoles.indexOf(kind) >= 0) return r;
    return null;
  }
  /* Module kinds with a part on the outside of the hull: a muzzle, an
   * antenna, a nozzle, a scoop. They need a mount on the hull's edge, which
   * the power chart has to reach (power below). */
  var EXTERIOR = ['gun', 'turret', 'scanner', 'survey', 'magnet', 'gravity', 'sounder', 'skimmer',
                  'scoop', 'cruisedrive', 'gravdrive', 'sinkrack', 'decoyrack', 'slipmildrive', 'slipslipdrive'];

  /* A berth's airlock room by size, as walk.js BERTH_ROOM has it. */
  var BERTH_ROOM = { L: { w: 12, d: 12, h: 5 }, M: { w: 9, d: 9, h: 4 }, S: { w: 7, d: 7, h: 3.4 } };
  function sizeClass(size) { return size === 'S' ? 'S' : size === 'M' ? 'M' : 'L'; }   // an XL takes an L berth (walk.js)

  /* The fixed pieces. layer: 'walk' (people), 'flight' (ships), 'both'. */
  var BASE = {
    // entry
    lport:      { group: 'entry', label: 'L docking port', w: 20, d: 16, h: 7, layer: 'both', kinds: ['orbit'] },
    shafthead:  { group: 'entry', label: 'Pad shaft head', w: 30, d: 30, h: 12, layer: 'flight', kinds: ['ground', 'rock'], joinsDecks: true },
    padhub:     { group: 'entry', label: 'Pad and hub', w: 28, d: 22, h: 6, layer: 'both', kinds: ['sea', 'cloud'] },
    airlock:    { group: 'entry', label: 'Airlock', w: 4, d: 4, h: 2.6, layer: 'walk', kinds: ['ship'] },
    approach:   { group: 'entry', label: 'Approach (open bay)', w: 20, d: 20, h: 20, layer: 'flight', kinds: STATION.concat(['ship']) },
    // berths
    berthS:     { group: 'berths', label: 'S berth', w: 7, d: 7, h: 3.4, layer: 'both', kinds: STATION, size: 'S' },
    berthM:     { group: 'berths', label: 'M berth', w: 9, d: 9, h: 4, layer: 'both', kinds: STATION, size: 'M' },
    berthL:     { group: 'berths', label: 'L berth', w: 12, d: 12, h: 5, layer: 'both', kinds: STATION, size: 'L' },
    // elevators
    cargolift:  { group: 'elevators', label: 'Cargo lift', w: 6, d: 6, h: 4, layer: 'walk', kinds: ALL, joinsDecks: true },
    padlift:    { group: 'elevators', label: 'Pad lift', w: 24, d: 24, h: 10, layer: 'flight', kinds: ['ground', 'rock'], joinsDecks: true },
    lift:       { group: 'elevators', label: 'Passenger lift', w: 4, d: 4, h: 3, layer: 'walk', kinds: ALL, joinsDecks: true },
    // concourses
    concourse:  { group: 'concourses', label: 'Concourse', w: 28, d: 22, h: 6, layer: 'walk', kinds: STATION },
    bar:        { group: 'concourses', label: 'Bar', w: 14, d: 12, h: 3.6, layer: 'walk', kinds: STATION },
    market:     { group: 'concourses', label: 'Market desk', w: 10, d: 8, h: 3.4, layer: 'walk', kinds: STATION },
    yardcounter:{ group: 'concourses', label: 'Yard counter', w: 10, d: 8, h: 3.4, layer: 'walk', kinds: STATION },
    crewhall:   { group: 'concourses', label: 'Crew hall', w: 12, d: 10, h: 3.4, layer: 'walk', kinds: STATION },
    cargohall:  { group: 'concourses', label: 'Cargo hall', w: 24, d: 18, h: 6, layer: 'walk', kinds: STATION },
    freight:    { group: 'concourses', label: 'Freight office', w: 8, d: 6, h: 3.4, layer: 'walk', kinds: STATION },
    // interstitial
    spine:      { group: 'interstitial', label: 'Spine corridor', w: 4, d: 20, h: 3.4, layer: 'walk', kinds: ALL },
    junction:   { group: 'interstitial', label: 'Junction', w: 6, d: 6, h: 3.4, layer: 'walk', kinds: ALL },
    vestibule:  { group: 'interstitial', label: 'Vestibule', w: 5, d: 4, h: 3, layer: 'walk', kinds: ALL },
    service:    { group: 'interstitial', label: 'Service passage', w: 2, d: 12, h: 2.6, layer: 'walk', kinds: ALL },
    // crew ways - locked until the entry and the ship paths pass
    crewelevator: { group: 'crewways', label: 'Crew elevator', w: 3, d: 3, h: 3, layer: 'walk', kinds: ALL, joinsDecks: true },
    catwalk:    { group: 'crewways', label: 'Catwalk', w: 1.5, d: 12, h: 2.4, layer: 'walk', kinds: ALL },
    // subsystems (the room kinds the ship decks already have)
    reactor:    { group: 'subsystems', label: 'Reactor room', w: 10, d: 8, h: 5, layer: 'walk', kinds: ALL, room: 'reactor', reactor: true },
    reactorctl: { group: 'subsystems', label: 'Reactor control', w: 6, d: 5, h: 3, layer: 'walk', kinds: ALL, room: 'reactor' },
    engine:     { group: 'subsystems', label: 'Engine room', w: 10, d: 8, h: 5, layer: 'walk', kinds: ALL, room: 'engine', exterior: true },
    lifesupport:{ group: 'subsystems', label: 'Life support', w: 6, d: 6, h: 3, layer: 'walk', kinds: ALL },
    quarters:   { group: 'subsystems', label: 'Quarters', w: 8, d: 6, h: 3, layer: 'walk', kinds: ALL, room: 'hab' },
    cargo:      { group: 'subsystems', label: 'Cargo hold', w: 12, d: 10, h: 5, layer: 'walk', kinds: ALL, room: 'cargo' },
    cockpit:    { group: 'subsystems', label: 'Cockpit', w: 6, d: 6, h: 3, layer: 'walk', kinds: ['ship'] },
    bridge:     { group: 'subsystems', label: 'Bridge', w: 10, d: 8, h: 3.4, layer: 'walk', kinds: ALL },
    hangar:     { group: 'subsystems', label: 'Hangar', w: 20, d: 20, h: 8, layer: 'both', kinds: ALL },
    tram:       { group: 'subsystems', label: 'Tram line', w: 4, d: 20, h: 3, layer: 'walk', kinds: ALL }
  };
  /* The subsystems, by the names the ship decks use for their rooms. */
  var SUBSYSTEMS = ['reactor', 'reactorctl', 'engine', 'lifesupport', 'quarters', 'cargo', 'airlock',
                    'cockpit', 'bridge', 'hangar', 'lift', 'tram'];

  var PIECES = {};
  function addPiece(id, def) {
    var p = { id: id };
    for (var k in def) p[k] = def[k];
    PIECES[id] = p;
  }
  function titleCase(s) { return String(s).charAt(0).toUpperCase() + String(s).slice(1); }

  /* Every hull and every module kind the game has, as a section. Run at
   * load and again by refresh() if Combat arrives later. */
  function sectionsFromGame(Combat) {
    if (!Combat) return;
    var H = Combat.HULLS || {}, E = Combat.EQUIPMENT || {};
    Object.keys(H).forEach(function (id) {
      var sz = sizeClass(H[id].size), room = BERTH_ROOM[sz];
      addPiece('hull:' + id, { group: 'berths', label: (H[id].name || id) + ' berth', w: room.w, d: room.d, h: room.h,
                               layer: 'both', kinds: ALL, size: sz, hull: id });
    });
    var seen = {};
    Object.keys(E).forEach(function (id) {
      var e = E[id], key = e.slot + '/' + e.kind;
      if (seen[key]) return;
      seen[key] = 1;
      addPiece('mod:' + key, { group: 'modules', label: titleCase(e.kind) + ' (' + e.slot + ')', w: 6, d: 6, h: 3.4,
                               layer: 'walk', kinds: ALL, module: e.kind, slot: e.slot,
                               room: consoleRoom(e.kind), exterior: EXTERIOR.indexOf(e.kind) >= 0 });
    });
  }
  function refresh() {
    PIECES = {};
    Object.keys(BASE).forEach(function (id) { addPiece(id, BASE[id]); });
    sectionsFromGame(global.Combat);
    SP.PIECES = PIECES;
    return PIECES;
  }

  /* ---- plans ----------------------------------------------------------- */
  function blank(kind, name) {
    return { format: FORMAT, kind: kind, name: name || 'untitled', seq: 0,
             decks: [{ id: 'd0', y: 0 }], pieces: [], doors: [],
             suits: { roles: [], sizes: [] }, share: 0.25 };
  }
  function deckIds(plan) { return plan.decks.map(function (d) { return d.id; }); }
  function sharesDeck(a, b) {
    for (var i = 0; i < a.decks.length; i++) if (b.decks.indexOf(a.decks[i]) >= 0) return true;
    return false;
  }
  function overlaps(a, b) {
    var e = 1e-9;
    return a.x0 < b.x1 - e && b.x0 < a.x1 - e && a.z0 < b.z1 - e && b.z0 < a.z1 - e;
  }
  function byUid(plan, uid) {
    for (var i = 0; i < plan.pieces.length; i++) if (plan.pieces[i].uid === uid) return plan.pieces[i];
    return null;
  }

  /* Until the checks (below) say the entry and the ship paths pass. */
  function crewUnlocked(plan) { return SP.crewUnlockedImpl ? SP.crewUnlockedImpl(plan) : false; }

  /* Put a piece down with its south-west corner at (x, z). `deck` is a deck
   * id, or a list of them for a piece that runs through several (a shaft,
   * a lift). rot is 0 or 90: turned, it is as wide as it was deep. */
  function place(plan, pieceId, x, z, deck, rot) {
    var def = PIECES[pieceId];
    if (!def) return { ok: false, why: 'there is no piece called "' + pieceId + '"' };
    if (def.kinds.indexOf(plan.kind) < 0) return { ok: false, why: def.label + ' does not belong in a ' + plan.kind + ' plan' };
    if (def.group === 'crewways' && !crewUnlocked(plan)) {
      return { ok: false, why: def.label + ' can only go in after the entry and the ship paths are done' };
    }
    rot = rot === 90 ? 90 : 0;
    var decks = Array.isArray(deck) ? deck.slice() : [deck || plan.decks[0].id];
    var known = deckIds(plan);
    for (var i = 0; i < decks.length; i++) {
      if (known.indexOf(decks[i]) < 0) return { ok: false, why: 'there is no deck "' + decks[i] + '" in this plan' };
    }
    var w = rot ? def.d : def.w, d = rot ? def.w : def.d;
    var piece = { uid: 'p' + (++plan.seq), id: pieceId, decks: decks, x0: x, x1: x + w, z0: z, z1: z + d, rot: rot };
    for (var j = 0; j < plan.pieces.length; j++) {
      var o = plan.pieces[j];
      if (sharesDeck(o, piece) && overlaps(o, piece)) {
        plan.seq--;
        return { ok: false, why: def.label + ' would overlap the ' + PIECES[o.id].label };
      }
    }
    plan.pieces.push(piece);
    return { ok: true, piece: piece };
  }

  function remove(plan, uid) {
    var p = byUid(plan, uid);
    if (!p) return { ok: false, why: 'nothing with that number is on the plan' };
    plan.pieces.splice(plan.pieces.indexOf(p), 1);
    plan.doors = plan.doors.filter(function (d) { return d.a !== uid && d.b !== uid; });
    return { ok: true };
  }

  var DOOR_W = 1.8;   // walk.js DOOR_W
  /* The wall two pieces share, if they share one at least a door wide. */
  function sharedWall(a, b) {
    var e = 1e-6;
    if (Math.abs(a.x1 - b.x0) < e || Math.abs(b.x1 - a.x0) < e) {
      var lo = Math.max(a.z0, b.z0), hi = Math.min(a.z1, b.z1);
      if (hi - lo >= DOOR_W - e) return { axis: 'x', at: Math.abs(a.x1 - b.x0) < e ? a.x1 : a.x0, along: (lo + hi) / 2 };
    }
    if (Math.abs(a.z1 - b.z0) < e || Math.abs(b.z1 - a.z0) < e) {
      var lo2 = Math.max(a.x0, b.x0), hi2 = Math.min(a.x1, b.x1);
      if (hi2 - lo2 >= DOOR_W - e) return { axis: 'z', at: Math.abs(a.z1 - b.z0) < e ? a.z1 : a.z0, along: (lo2 + hi2) / 2 };
    }
    return null;
  }
  function addDoor(plan, uidA, uidB) {
    var a = byUid(plan, uidA), b = byUid(plan, uidB);
    if (!a || !b) return { ok: false, why: 'both ends of a door have to be on the plan' };
    if (a === b) return { ok: false, why: 'a door needs two rooms' };
    if (!sharesDeck(a, b)) return { ok: false, why: 'those two are on different decks - a lift joins decks, not a door' };
    for (var i = 0; i < plan.doors.length; i++) {
      var d0 = plan.doors[i];
      if ((d0.a === uidA && d0.b === uidB) || (d0.a === uidB && d0.b === uidA)) return { ok: false, why: 'there is already a door between them' };
    }
    var wall = sharedWall(a, b);
    if (!wall) return { ok: false, why: 'the ' + PIECES[a.id].label + ' and the ' + PIECES[b.id].label + ' do not share a wall a door could go in' };
    var door = { a: uidA, b: uidB, axis: wall.axis, at: wall.at, along: wall.along };
    plan.doors.push(door);
    return { ok: true, door: door };
  }

  /* ---- files ----------------------------------------------------------- */
  function clean(plan) {
    return {
      format: plan.format, kind: plan.kind, name: plan.name, seq: plan.seq || 0,
      decks: plan.decks.map(function (d) { return { id: d.id, y: d.y }; }),
      pieces: plan.pieces.map(function (p) {
        return { uid: p.uid, id: p.id, decks: p.decks.slice(), x0: p.x0, x1: p.x1, z0: p.z0, z1: p.z1, rot: p.rot || 0 };
      }),
      doors: plan.doors.map(function (d) { return { a: d.a, b: d.b, axis: d.axis, at: d.at, along: d.along }; }),
      suits: { roles: (plan.suits && plan.suits.roles || []).slice(), sizes: (plan.suits && plan.suits.sizes || []).slice() },
      share: typeof plan.share === 'number' ? plan.share : 0.25
    };
  }
  function stringify(plan) { return JSON.stringify(clean(plan), null, 2) + '\n'; }

  /* Read a plan file. Anything wrong is refused with what is wrong; a
   * broken file must never throw in the designer or the game. */
  function parse(text) {
    var o;
    try { o = JSON.parse(text); } catch (e) { return { ok: false, why: 'not a plan file - the JSON does not read (' + e.message + ')' }; }
    if (!o || typeof o !== 'object') return { ok: false, why: 'not a plan file - no plan in it' };
    if (o.format !== FORMAT) return { ok: false, why: 'this plan is format ' + o.format + ', and this game reads format ' + FORMAT };
    if (KINDS.indexOf(o.kind) < 0) return { ok: false, why: 'unknown kind of plan "' + o.kind + '"' };
    if (!Array.isArray(o.decks) || !o.decks.length) return { ok: false, why: 'the plan has no decks' };
    if (!Array.isArray(o.pieces) || !Array.isArray(o.doors)) return { ok: false, why: 'the plan is missing its pieces or its doors' };
    var uids = {};
    for (var i = 0; i < o.pieces.length; i++) {
      var p = o.pieces[i];
      if (!p || !PIECES[p.id]) return { ok: false, why: 'unknown piece "' + (p && p.id) + '" - it may be from a newer game' };
      if (!Array.isArray(p.decks)) p.decks = [p.deck || o.decks[0].id];
      if ([p.x0, p.x1, p.z0, p.z1].some(function (v) { return typeof v !== 'number' || !isFinite(v); })) {
        return { ok: false, why: 'piece ' + p.uid + ' (' + PIECES[p.id].label + ') has no proper box' };
      }
      uids[p.uid] = 1;
    }
    for (var j = 0; j < o.doors.length; j++) {
      var d = o.doors[j];
      if (!d || !uids[d.a] || !uids[d.b]) return { ok: false, why: 'a door leads to a piece that is not on the plan' };
    }
    o.suits = o.suits || { roles: [], sizes: [] };
    if (typeof o.share !== 'number') o.share = 0.25;
    o.seq = o.seq || o.pieces.length;
    return { ok: true, plan: o };
  }

  var SP = {
    FORMAT: FORMAT, KINDS: KINDS, MODES: MODES, GROUPS: GROUPS, GROUP_LABEL: GROUP_LABEL,
    ROOM_TYPES: ROOM_TYPES, SUBSYSTEMS: SUBSYSTEMS, BERTH_ROOM: BERTH_ROOM, PIECES: PIECES,
    consoleRoom: consoleRoom, sizeClass: sizeClass, sectionsFromGame: sectionsFromGame, refresh: refresh,
    blank: blank, place: place, remove: remove, addDoor: addDoor, sharedWall: sharedWall,
    byUid: byUid, crewUnlocked: crewUnlocked, parse: parse, stringify: stringify
  };
  refresh();

  global.StationPlans = SP;
  if (typeof module !== 'undefined' && module.exports) module.exports = SP;
})(typeof window !== 'undefined' ? window : this);
