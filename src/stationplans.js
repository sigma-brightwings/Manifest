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

  /* THE SHIPS A BERTH HAS TO TAKE, measured 2026-12-19 by
   * tools/measure-envelopes.js from every hull's hangar box
   * (Render.hangarSpec: the hull and her ramp's foot, metres):
   *   S  widest 25.0 (fighter), longest 25.0 (wren),   tallest 11.8 (fighter)
   *   M  widest 40.0 (runner),  longest 35.0 (mule),   tallest 12.8 (enforcerheavy)
   *   L  widest 40.7 (tanker),  longest 51.0 (tanker), tallest 22.6 (tanker)
   *   XL widest 120.5 (capital), longest 300.0 (carrier), tallest 105.0 (capital)
   * XL is kept apart: walk.js walks an XL in an L berth, but an L bay sized
   * for a 300 m carrier would be nonsense, so an XL berths by her own hull
   * section. A berth is the bay itself, her size plus BERTH_MARGIN all
   * round - the floor she stands on, as the hangar is today. */
  var ENVELOPE = {
    S:  { w: 25.0,  d: 25.0,  h: 11.8 },
    M:  { w: 40.0,  d: 35.0,  h: 12.8 },
    L:  { w: 40.7,  d: 51.0,  h: 22.6 },
    XL: { w: 120.5, d: 300.0, h: 105.0 }
  };
  var BERTH_MARGIN = 2;
  function bayOf(sz) {
    var e = ENVELOPE[sz];
    return { w: Math.ceil(e.w + 2 * BERTH_MARGIN), d: Math.ceil(e.d + 2 * BERTH_MARGIN), h: Math.ceil(e.h + 4) };
  }
  function sizeClass(size) { return size === 'S' ? 'S' : size === 'M' ? 'M' : size === 'XL' ? 'XL' : 'L'; }

  /* The fixed pieces. layer: 'walk' (people), 'flight' (ships), 'both'. */
  var BASE = {
    // entry
    lport:      { group: 'entry', label: 'L docking port', w: 60, d: 40, h: 30, layer: 'both', kinds: ['orbit'], entry: true, resizable: true },
    shafthead:  { group: 'entry', label: 'Pad shaft head', w: 60, d: 60, h: 30, layer: 'flight', kinds: ['ground', 'rock'], joinsDecks: true, entry: true, resizable: true },
    padhub:     { group: 'entry', label: 'Pad and hub', w: 60, d: 60, h: 8, layer: 'both', kinds: ['sea', 'cloud'], entry: true, resizable: true },
    airlock:    { group: 'entry', label: 'Airlock', w: 4, d: 4, h: 2.6, layer: 'walk', kinds: ['ship'], entry: true },
    approach:   { group: 'entry', label: 'Approach (open bay)', w: 60, d: 60, h: 30, layer: 'flight', kinds: STATION.concat(['ship']), resizable: true },
    // berths: the bay itself, sized by ENVELOPE
    berthS:     { group: 'berths', label: 'S berth', layer: 'both', kinds: STATION, size: 'S' },
    berthM:     { group: 'berths', label: 'M berth', layer: 'both', kinds: STATION, size: 'M' },
    berthL:     { group: 'berths', label: 'L berth', layer: 'both', kinds: STATION, size: 'L' },
    // elevators
    cargolift:  { group: 'elevators', label: 'Cargo lift', w: 6, d: 6, h: 4, layer: 'walk', kinds: ALL, joinsDecks: true },
    padlift:    { group: 'elevators', label: 'Vertical pad lift', w: 24, d: 24, h: 10, layer: 'flight', kinds: ['ground', 'rock'], joinsDecks: true, resizable: true },
    /* The 45-degree cargo lift a ship rides down at a ground port (Astra,
     * 2026-11-09 and 2026-11-18: a level car riding the sloped shaft floor,
     * render.js levelPad), asked for in the designer 2026-12-20. Its
     * footprint is the run of the slope; it joins the decks it spans. */
    inclinelift: { group: 'elevators', label: 'Angled cargo elevator (45 deg)', w: 60, d: 80, h: 30, layer: 'flight', kinds: STATION, joinsDecks: true, incline: 45, resizable: true },
    lift:       { group: 'elevators', label: 'Passenger lift', w: 4, d: 4, h: 3, layer: 'walk', kinds: ALL, joinsDecks: true },
    // concourses
    concourse:  { group: 'concourses', label: 'Concourse', w: 28, d: 22, h: 6, layer: 'walk', kinds: STATION, resizable: true },
    bar:        { group: 'concourses', label: 'Bar', w: 14, d: 12, h: 3.6, layer: 'walk', kinds: STATION },
    market:     { group: 'concourses', label: 'Market desk', w: 10, d: 8, h: 3.4, layer: 'walk', kinds: STATION },
    yardcounter:{ group: 'concourses', label: 'Yard counter', w: 10, d: 8, h: 3.4, layer: 'walk', kinds: STATION },
    crewhall:   { group: 'concourses', label: 'Crew hall', w: 12, d: 10, h: 3.4, layer: 'walk', kinds: STATION },
    cargohall:  { group: 'concourses', label: 'Cargo hall', w: 24, d: 18, h: 6, layer: 'walk', kinds: STATION, resizable: true },
    freight:    { group: 'concourses', label: 'Freight office', w: 8, d: 6, h: 3.4, layer: 'walk', kinds: STATION },
    // interstitial
    spine:      { group: 'interstitial', label: 'Spine corridor', w: 4, d: 20, h: 3.4, layer: 'walk', kinds: ALL, resizable: true },
    junction:   { group: 'interstitial', label: 'Junction', w: 6, d: 6, h: 3.4, layer: 'walk', kinds: ALL, resizable: true },
    vestibule:  { group: 'interstitial', label: 'Vestibule', w: 5, d: 4, h: 3, layer: 'walk', kinds: ALL },
    stairs:     { group: 'interstitial', label: 'Stairs', w: 4, d: 8, h: 6, layer: 'walk', kinds: ALL, joinsDecks: true },
    service:    { group: 'interstitial', label: 'Service passage', w: 2, d: 12, h: 2.6, layer: 'walk', kinds: ALL, resizable: true },
    // crew ways - locked until the entry and the ship paths pass
    crewelevator: { group: 'crewways', label: 'Crew elevator', w: 3, d: 3, h: 3, layer: 'walk', kinds: ALL, joinsDecks: true },
    /* The inclined ladders the naval decks already have (navaldeck.js):
     * crew circulation, so a crew way, locked like the others. */
    ladder:     { group: 'crewways', label: 'Inclined ladder', w: 1.2, d: 4, h: 3, layer: 'walk', kinds: ALL, joinsDecks: true },
    catwalk:    { group: 'crewways', label: 'Catwalk', w: 1.5, d: 12, h: 2.4, layer: 'walk', kinds: ALL, resizable: true },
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
    tram:       { group: 'subsystems', label: 'Tram line', w: 4, d: 20, h: 3, layer: 'walk', kinds: ALL, resizable: true }
  };
  /* Rooms the game's ships have that no station piece stood for (2026-12-28),
   * so that a game ship opened in the designer keeps every one of them. */
  var SHIP_ROOMS = {
    medbay: ['Medbay', 2.6, 3.2], radio: ['Radio room', 2, 2.2], fleet: ['Fleet room', 2.6, 2.8],
    mess: ['Mess', 5, 6], lounge: ['Lounge', 4, 5], office: ['Office', 3, 3], stores: ['Stores', 3, 4],
    workshop: ['Workshop', 4, 5], magazine: ['Magazine', 4, 5], compartment: ['Compartment', 3, 3]
  };
  Object.keys(SHIP_ROOMS).forEach(function (id) {
    var q = SHIP_ROOMS[id];
    BASE['ship:' + id] = { group: 'subsystems', label: q[0], w: q[1], d: q[2], h: 2.4, layer: 'walk', kinds: ['ship'] };
  });
  /* How big a piece starts in a SHIP plan. The sizes above are a port's; a
   * 10 x 8 m reactor room is wider than most hulls. Measured from the decks
   * the game builds (shipdeck.js), walls included. Every room in a ship
   * plan can be stretched from there. */
  var SHIP_SIZE = {
    airlock: [2.6, 4], cargolift: [4, 4], lift: [2.2, 2.2], spine: [1.5, 8], junction: [2.4, 2.4], vestibule: [2.4, 2.2],
    stairs: [1.6, 4], service: [1.2, 6], crewelevator: [2.2, 2.2], reactor: [3.2, 4], reactorctl: [3.2, 3],
    engine: [3, 4], lifesupport: [2.4, 2.4], quarters: [2.8, 4], cargo: [4.4, 6], cockpit: [2.8, 3], bridge: [2.8, 5],
    tram: [3, 20]
  };
  var SHIP_MODULE = [2.4, 2.4];
  function sizeOf(id, kind) {
    var def = PIECES[id], s = kind === 'ship' ? (def.group === 'modules' ? SHIP_MODULE : SHIP_SIZE[id]) : null;
    return s ? { w: s[0], d: s[1] } : { w: def.w, d: def.d };
  }
  function resizable(plan, id) {
    var def = PIECES[id];
    return !!def.resizable || (plan.kind === 'ship' && def.group !== 'berths');
  }

  /* The subsystems, by the names the ship decks use for their rooms. */
  var SUBSYSTEMS = ['reactor', 'reactorctl', 'engine', 'lifesupport', 'quarters', 'cargo', 'airlock',
                    'cockpit', 'bridge', 'hangar', 'lift', 'tram'];

  var DOOR_W = 1.8;   // walk.js DOOR_W
  /* The furthest a piece may reach from the plan's middle: the 300 m carrier
   * berth many times over, and small enough that the flight grid (1 m
   * cells) stays a size a browser can hold. */
  var MAX_EXTENT = 2000;
  var PIECES = {};
  function addPiece(id, def) {
    var p = { id: id };
    for (var k in def) p[k] = def[k];
    if (p.size && p.w === undefined) { var b = bayOf(p.size); p.w = b.w; p.d = b.d; p.h = b.h; }
    PIECES[id] = p;
  }
  function titleCase(s) { return String(s).charAt(0).toUpperCase() + String(s).slice(1); }

  /* Every hull and every module kind the game has, as a section. Run at
   * load and again by refresh() if Combat arrives later. */
  function sectionsFromGame(Combat) {
    if (!Combat) return;
    var H = Combat.HULLS || {}, E = Combat.EQUIPMENT || {};
    Object.keys(H).forEach(function (id) {
      addPiece('hull:' + id, { group: 'berths', label: (H[id].name || id) + ' berth',
                               layer: 'both', kinds: ALL, size: sizeClass(H[id].size), hull: id });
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
             suits: { roles: [], sizes: [] } };
  }
  function deckIds(plan) { return plan.decks.map(function (d) { return d.id; }); }
  /* A deck id no deck has yet (d0, d1 ... skipping any a file already uses). */
  function newDeckId(plan) {
    var ids = deckIds(plan), n = plan.decks.length;
    while (ids.indexOf('d' + n) >= 0) n++;
    return 'd' + n;
  }
  function sharesDeck(a, b) {
    for (var i = 0; i < a.decks.length; i++) if (b.decks.indexOf(a.decks[i]) >= 0) return true;
    return false;
  }
  function overlaps(a, b) {
    var e = 1e-6;
    return a.x0 < b.x1 - e && b.x0 < a.x1 - e && a.z0 < b.z1 - e && b.z0 < a.z1 - e;
  }
  function byUid(plan, uid) {
    for (var i = 0; i < plan.pieces.length; i++) if (plan.pieces[i].uid === uid) return plan.pieces[i];
    return null;
  }


  /* To the centimetre: walls that touch have to be the same number, and
   * 0.1 m steps do not add up exactly in binary. */
  function cm(v) { return Math.round(v * 100) / 100; }

  /* Put a piece down with its south-west corner at (x, z). `deck` is a deck
   * id, or a list of them for a piece that runs through several (a shaft,
   * a lift). rot is 0 or 90: turned, it is as wide as it was deep. */
  /* `size` ({ w, d }) stretches a resizable piece - a corridor, an open
   * bay - no smaller than a door's width. */
  function place(plan, pieceId, x, z, deck, rot, size) {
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
    var sz0 = sizeOf(pieceId, plan.kind), bw = sz0.w, bd = sz0.d, least = doorWidth(plan, 'door');
    if (size) {
      if (!resizable(plan, pieceId)) return { ok: false, why: def.label + ' comes in one size' };
      if (!(size.w >= least - 1e-6 && size.d >= least - 1e-6)) return { ok: false, why: def.label + ' cannot be narrower than a door (' + least + ' m)' };
      bw = size.w; bd = size.d;
    }
    var w = rot ? bd : bw, d = rot ? bw : bd;
    if (Math.max(Math.abs(x), Math.abs(z), Math.abs(x + w), Math.abs(z + d)) > MAX_EXTENT) {
      return { ok: false, why: def.label + ' would reach more than ' + (MAX_EXTENT / 1000) + ' km from the middle of the plan' };
    }
    var piece = { uid: 'p' + (++plan.seq), id: pieceId, decks: decks, x0: cm(x), x1: cm(x + w), z0: cm(z), z1: cm(z + d), rot: rot };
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

  /* The wall two pieces share, if they share one at least `min` wide (a
   * port's door if not said). */
  function sharedWall(a, b, min) {
    var e = 1e-6;
    if (!min) min = DOOR_W;
    if (Math.abs(a.x1 - b.x0) < e || Math.abs(b.x1 - a.x0) < e) {
      var lo = Math.max(a.z0, b.z0), hi = Math.min(a.z1, b.z1);
      if (hi - lo >= min - e) return { axis: 'x', at: Math.abs(a.x1 - b.x0) < e ? a.x1 : a.x0, along: (lo + hi) / 2, len: hi - lo };
    }
    if (Math.abs(a.z1 - b.z0) < e || Math.abs(b.z1 - a.z0) < e) {
      var lo2 = Math.max(a.x0, b.x0), hi2 = Math.min(a.x1, b.x1);
      if (hi2 - lo2 >= min - e) return { axis: 'z', at: Math.abs(a.z1 - b.z0) < e ? a.z1 : a.z0, along: (lo2 + hi2) / 2, len: hi2 - lo2 };
    }
    return null;
  }
  /* Doors come in kinds (2026-12-20): a door; a blast door, the full width
   * of the wall it closes, as the bays' blast doors are (sim.js
   * routeDoors); an airlock, the L port's double doors; a hatch, crew-sized.
   * Every kind lets people, power and (where both sides are flight space)
   * ships through when open - what kind it is, Plan 2 builds. */
  var DOOR_KINDS = ['door', 'blast', 'airlock', 'hatch'];
  var DOOR_WIDTH = { door: DOOR_W, airlock: 3.2, hatch: 1.0 };
  /* A ship's doors are narrower than a port's: shipdeck.js DOOR_HW x 2, and
   * its crawlway hatch. */
  var SHIP_DOOR = { door: 0.9, airlock: 1.8, hatch: 0.6 };
  function doorWidth(plan, kind) { return (plan.kind === 'ship' ? SHIP_DOOR : DOOR_WIDTH)[kind] || (plan.kind === 'ship' ? SHIP_DOOR.door : DOOR_W); }
  function doorNeeds(plan, kind) { return plan.kind === 'ship' ? Math.min(SHIP_DOOR.door, doorWidth(plan, kind)) : DOOR_W; }
  function addDoor(plan, uidA, uidB, kind) {
    kind = kind || 'door';
    if (DOOR_KINDS.indexOf(kind) < 0) return { ok: false, why: 'there is no kind of door called "' + kind + '" - it is ' + DOOR_KINDS.join(', ') };
    var a = byUid(plan, uidA), b = byUid(plan, uidB);
    if (!a || !b) return { ok: false, why: 'both ends of a door have to be on the plan' };
    if (a === b) return { ok: false, why: 'a door needs two rooms' };
    if (!sharesDeck(a, b)) return { ok: false, why: 'those two are on different decks - a lift joins decks, not a door' };
    for (var i = 0; i < plan.doors.length; i++) {
      var d0 = plan.doors[i];
      if ((d0.a === uidA && d0.b === uidB) || (d0.a === uidB && d0.b === uidA)) return { ok: false, why: 'there is already a door between them' };
    }
    var wall = sharedWall(a, b, doorNeeds(plan, kind));
    if (!wall) return { ok: false, why: 'the ' + PIECES[a.id].label + ' and the ' + PIECES[b.id].label + ' do not share a wall a door could go in' };
    var w = kind === 'blast' ? wall.len : Math.min(doorWidth(plan, kind), wall.len);
    var door = { a: uidA, b: uidB, axis: wall.axis, at: wall.at, along: wall.along, kind: kind, w: w };
    plan.doors.push(door);
    return { ok: true, door: door };
  }
  /* A LADDER (2026-12-28) is a way between two rooms on different decks,
   * standing inside both, the way the naval decks' ladders stand in their
   * passages (navaldeck.js). It is kept with the doors, because everything
   * that follows doors - the walk, the power - follows it too; axis 'y'
   * says which it is. `at`, `along` are its x and z. */
  function addLadder(plan, uidA, uidB, x, z) {
    var a = byUid(plan, uidA), b = byUid(plan, uidB);
    if (!a || !b || a === b) return { ok: false, why: 'a ladder needs a room at each end' };
    if (sharesDeck(a, b)) return { ok: false, why: 'those two are on the same deck - a door joins them, not a ladder' };
    if (!isWalk(a) || !isWalk(b)) return { ok: false, why: 'a ladder joins rooms people walk in' };
    for (var i = 0; i < plan.doors.length; i++) {
      var d0 = plan.doors[i];
      if ((d0.a === uidA && d0.b === uidB) || (d0.a === uidB && d0.b === uidA)) return { ok: false, why: 'there is already a ladder between them' };
    }
    var l = { a: uidA, b: uidB, axis: 'y', at: cm(x), along: cm(z), kind: 'hatch', w: 0.8 };
    plan.doors.push(l);
    return { ok: true, door: l };
  }


  /* ---- the checks --------------------------------------------------------
   * Each answers in words. entry: one way in of the plan's kind. ships: a
   * ship of each berth's size can get from the entry to the berth through
   * flight space without touching anything. reach: every room can be
   * walked to. And a piece that joins decks has to be on two of them. */
  function isFlight(p) { var L = PIECES[p.id].layer; return L === 'flight' || L === 'both'; }
  function isWalk(p) { var L = PIECES[p.id].layer; return L === 'walk' || L === 'both'; }
  function label(p) { return p.name || PIECES[p.id].label; }

  /* The flight cells of the plan, 1 m to a cell, one grid per deck, with
   * each cell's clearance: how many cells to the nearest thing that is not
   * flight space (Chebyshev, so a square of side 2c-1 fits centred on it). */
  function flightGrid(plan) {
    var fl = plan.pieces.filter(isFlight);
    if (!fl.length) return null;
    var x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    fl.forEach(function (p) { x0 = Math.min(x0, p.x0); z0 = Math.min(z0, p.z0); x1 = Math.max(x1, p.x1); z1 = Math.max(z1, p.z1); });
    x0 = Math.floor(x0) - 1; z0 = Math.floor(z0) - 1;
    var nx = Math.ceil(x1) - x0 + 1, nz = Math.ceil(z1) - z0 + 1;
    var decks = deckIds(plan), g = { x0: x0, z0: z0, nx: nx, nz: nz, decks: decks, open: {}, clr: {}, joins: {} };
    decks.forEach(function (dk) {
      var open = new Uint8Array(nx * nz), joins = new Uint8Array(nx * nz);
      fl.forEach(function (p) {
        if (p.decks.indexOf(dk) < 0) return;
        var j0 = Math.max(0, Math.round(p.x0 - x0)), j1 = Math.min(nx, Math.round(p.x1 - x0));
        var k0 = Math.max(0, Math.round(p.z0 - z0)), k1 = Math.min(nz, Math.round(p.z1 - z0));
        var jd = PIECES[p.id].joinsDecks && p.decks.length > 1;
        for (var k = k0; k < k1; k++) for (var j = j0; j < j1; j++) { open[k * nx + j] = 1; if (jd) joins[k * nx + j] = 1; }
      });
      /* Clearance by a breadth-first sweep out from every closed cell. */
      var clr = new Int32Array(nx * nz), q = new Int32Array(nx * nz), qh = 0, qt = 0;
      for (var i = 0; i < nx * nz; i++) {
        var jj = i % nx, kk = (i - jj) / nx;
        if (!open[i] || jj === 0 || kk === 0 || jj === nx - 1 || kk === nz - 1) { clr[i] = open[i] ? 1 : 0; if (!open[i]) q[qt++] = i; }
        else clr[i] = -1;
      }
      while (qh < qt) {
        var c = q[qh++], cj = c % nx, ck = (c - cj) / nx;
        for (var dz = -1; dz <= 1; dz++) for (var dx = -1; dx <= 1; dx++) {
          var nj = cj + dx, nk = ck + dz;
          if (nj < 0 || nk < 0 || nj >= nx || nk >= nz) continue;
          var n = nk * nx + nj;
          if (clr[n] === -1) { clr[n] = clr[c] + 1; q[qt++] = n; }
        }
      }
      g.open[dk] = open; g.clr[dk] = clr; g.joins[dk] = joins;
    });
    return g;
  }
  function cellsOf(g, p, dk) {
    var out = [];
    var j0 = Math.max(0, Math.round(p.x0 - g.x0)), j1 = Math.min(g.nx, Math.round(p.x1 - g.x0));
    var k0 = Math.max(0, Math.round(p.z0 - g.z0)), k1 = Math.min(g.nz, Math.round(p.z1 - g.z0));
    for (var k = k0; k < k1; k++) for (var j = j0; j < j1; j++) out.push(k * g.nx + j);
    return out;
  }
  /* ---- the power flow chart ------------------------------------------------
   * Astra, 2026-12-19: "a power flow-chart, where power has to go from the
   * reactor room outward to exterior components for the ship's instruments
   * to be useful or just carried." Power leaves every reactor and runs
   * through the doors - the hallways are the conduits - each piece taken
   * once, so a loop or a second reactor counts nothing twice. A piece the
   * walk does not reach is carried, not usable. A section with a part
   * outside the hull also needs a mount: it has to touch the plan's outer
   * edge. A station with no reactor takes power from the port mains at its
   * entry. Carried things are listed, never refused: "useful or just
   * carried" is the ship's business, not a fault in the plan. */
  function neighbours(plan, uid) {
    var out = [];
    plan.doors.forEach(function (d) { if (d.a === uid) out.push(d.b); else if (d.b === uid) out.push(d.a); });
    return out;
  }
  /* What a hallway serves: the sections its doors lead to ("hallways ...
   * should match what part of the ship is served by them"). */
  function serves(plan, uid) {
    return neighbours(plan, uid).filter(function (o) {
      var p = byUid(plan, o); return p && PIECES[p.id].group !== 'interstitial';
    });
  }
  function bounds(plan) {
    var b = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
    plan.pieces.forEach(function (p) { b.x0 = Math.min(b.x0, p.x0); b.z0 = Math.min(b.z0, p.z0); b.x1 = Math.max(b.x1, p.x1); b.z1 = Math.max(b.z1, p.z1); });
    return b;
  }
  function onEdge(p, b) {
    var e = 1e-6;
    return Math.abs(p.x0 - b.x0) < e || Math.abs(p.x1 - b.x1) < e || Math.abs(p.z0 - b.z0) < e || Math.abs(p.z1 - b.z1) < e;
  }
  function power(plan) {
    var powered = {}, flow = [], carried = [];
    var sources = plan.pieces.filter(function (p) { return PIECES[p.id].reactor; });
    var mains = !sources.length && plan.kind !== 'ship';
    if (mains) sources = entries(plan);
    var q = [];
    sources.forEach(function (p) { if (!powered[p.uid]) { powered[p.uid] = true; q.push(p.uid); } });
    while (q.length) {
      var u = q.shift();
      neighbours(plan, u).forEach(function (o) {
        if (powered[o]) return;
        powered[o] = true; flow.push([u, o]); q.push(o);
      });
    }
    var b = bounds(plan);
    plan.pieces.forEach(function (p) {
      var def = PIECES[p.id];
      if (!powered[p.uid]) {
        /* Flight space (an open bay) carries no current and needs none. */
        if (def.layer === 'flight') return;
        carried.push({ uid: p.uid, why: def.label + ': no power - nothing joins it to ' + (mains ? 'the port mains' : 'the reactor') });
      } else if (def.exterior && !onEdge(p, b)) {
        carried.push({ uid: p.uid, why: def.label + ': powered, but no mount on the hull edge' });
      }
    });
    return { powered: powered, flow: flow, carried: carried, mains: mains };
  }

  /* THE WIDEST WAY IN (review, 2026-12-19). The first check searched once
   * per berth size and then, for each berth it could not reach, again at
   * every width from its own down to 1 m to find the narrowest gap: a big
   * plan mid-layout took seconds a click. One maximin sweep instead: for
   * every cell, the widest clearance of any way to it from the entry (a
   * bucket queue, widest first). A berth is reachable by a ship needing
   * `need` if its best cell's value is at least that, and the value itself
   * is the narrowest gap on the best way in. The path follows the sweep's
   * parents back to the entry. */
  function widest(g, starts) {
    var N = g.nx * g.nz, D = g.decks.length, best = new Int32Array(N * D), parent = new Int32Array(N * D).fill(-1);
    var done = new Uint8Array(N * D), maxV = 0, buckets = [];
    function push(v, idx) { (buckets[v] = buckets[v] || []).push(idx); if (v > maxV) maxV = v; }
    starts.forEach(function (s) {
      var di = g.decks.indexOf(s.deck), idx = di * N + s.cell, v = g.clr[s.deck][s.cell];
      if (v > best[idx]) { best[idx] = v; push(v, idx); }
    });
    for (var cur = maxV; cur >= 1; cur--) {
      var b = buckets[cur];
      while (b && b.length) {
        var idx = b.pop();
        if (done[idx] || best[idx] !== cur) continue;
        done[idx] = 1;
        var di = (idx / N) | 0, c = idx - di * N, dk = g.decks[di], cj = c % g.nx, ck = (c - cj) / g.nx;
        for (var dz = -1; dz <= 1; dz++) for (var dx = -1; dx <= 1; dx++) {
          if (!dx && !dz) continue;
          var nj = cj + dx, nk = ck + dz;
          if (nj < 0 || nk < 0 || nj >= g.nx || nk >= g.nz) continue;
          var n = nk * g.nx + nj, ni = di * N + n, nv = Math.min(cur, g.clr[dk][n]);
          if (nv > best[ni]) { best[ni] = nv; parent[ni] = idx; push(nv, ni); }
        }
        if (g.joins[dk][c]) {
          for (var e = di - 1; e <= di + 1; e += 2) {
            if (e < 0 || e >= D) continue;
            var ek = g.decks[e], ni2 = e * N + c;
            if (!g.joins[ek][c]) continue;
            var nv2 = Math.min(cur, g.clr[ek][c]);
            if (nv2 > best[ni2]) { best[ni2] = nv2; parent[ni2] = idx; push(nv2, ni2); }
          }
        }
      }
    }
    return { best: best, parent: parent, N: N };
  }
  /* A berth's best cell in the sweep: { value, idx }. */
  function bestInto(g, w, b) {
    var out = { value: 0, idx: -1 };
    b.decks.forEach(function (dk) {
      var di = g.decks.indexOf(dk);
      cellsOf(g, b, dk).forEach(function (c) { var i = di * w.N + c; if (w.best[i] > out.value) { out.value = w.best[i]; out.idx = i; } });
    });
    return out;
  }
  function pathTo(g, w, idx) {
    var path = [];
    while (idx >= 0) { var di = (idx / w.N) | 0, c = idx - di * w.N, j = c % g.nx; path.push([g.decks[di], g.x0 + j + 0.5, g.z0 + (c - j) / g.nx + 0.5]); idx = w.parent[idx]; }
    return path.reverse();
  }

  function entries(plan) { return plan.pieces.filter(function (p) { return PIECES[p.id].entry; }); }

  function check(plan) {
    var problems = [];
    var out = { ok: true, entry: { ok: true }, ships: { ok: true, paths: {} }, reach: { ok: true }, problems: problems };
    /* entry */
    var ents = entries(plan);
    if (ents.length !== 1) {
      out.entry = { ok: false, why: ents.length ? 'a plan has one entry, and this one has ' + ents.length : 'there is no entry yet - ships and people need a way in' };
      problems.push({ why: out.entry.why });
    }
    /* ships */
    var berths = plan.pieces.filter(function (p) { return PIECES[p.id].group === 'berths'; });
    if (berths.length) {
      var g = flightGrid(plan), starts = [];
      var ent = ents[0];
      if (ent && g && isFlight(ent)) {
        /* In at the top: the entry's cells on its highest deck. */
        var top = ent.decks.slice().sort(function (a, b) { return deckY(plan, b) - deckY(plan, a); })[0];
        cellsOf(g, ent, top).forEach(function (c) { starts.push({ deck: top, cell: c }); });
      }
      var sweep = starts.length ? widest(g, starts) : null;
      berths.forEach(function (b) {
        var sz = PIECES[b.id].size;
        /* Nose first: a gap has to be as wide as her narrower side. A
         * square of her full width was the first try, and it could not fit
         * an M ship (40 wide, 35 long) into her own 44 x 39 bay. */
        var side = Math.min(ENVELOPE[sz].w, ENVELOPE[sz].d), need = Math.ceil((side + 1) / 2);
        var bi = sweep ? bestInto(g, sweep, b) : { value: 0, idx: -1 };
        if (bi.value >= need) { out.ships.paths[b.uid] = pathTo(g, sweep, bi.idx); return; }
        var gap = bi.value > 0 ? 2 * bi.value - 1 : 0;
        var why = label(b) + ' (' + sz + '): no way in for an ' + sz + ' ship, ' + Math.ceil(side) + ' m across' +
                  (starts.length ? ', narrowest gap ' + gap + ' m' : ' - nothing to fly in from');
        problems.push({ uid: b.uid, why: why });
        out.ships.ok = false;
      });
      if (!out.ships.ok) out.ships.why = 'not every berth can be flown into';
    }
    /* reach */
    var walk = plan.pieces.filter(isWalk);
    if (walk.length) {
      var startW = (ents[0] && isWalk(ents[0])) ? [ents[0]] : berths.filter(isWalk);
      var seen = {}, q = startW.map(function (p) { seen[p.uid] = 1; return p.uid; });
      while (q.length) {
        var u = q.shift();
        plan.doors.forEach(function (d) {
          var o = d.a === u ? d.b : d.b === u ? d.a : null;
          if (o && !seen[o]) { seen[o] = 1; q.push(o); }
        });
      }
      var lost = walk.filter(function (p) { return !seen[p.uid]; });
      if (lost.length) {
        out.reach = { ok: false, why: 'cannot be walked to: ' + lost.map(label).join(', ') };
        lost.forEach(function (p) { problems.push({ uid: p.uid, why: label(p) + ': no way to walk to it' }); });
      }
    }
    /* Crew ways that went in before the entry or a ship path broke are
     * named, so the designer marks them (review, 2026-12-19). */
    if (!(out.entry.ok && out.ships.ok)) {
      plan.pieces.forEach(function (p) {
        if (PIECES[p.id].group === 'crewways') problems.push({ uid: p.uid, why: label(p) + ': crew ways need the entry and every ship path to pass, and they no longer do' });
      });
    }
    /* The rooms other systems need (REQUIRED_ROOMS). */
    if (NEEDS_ROOMS.indexOf(plan.kind) >= 0) {
      REQUIRED_ROOMS.forEach(function (rq) {
        if (!plan.pieces.some(function (p) { return p.id === rq.id; })) {
          problems.push({ why: 'a station needs a ' + PIECES[rq.id].label.toLowerCase() + ' - ' + rq.why });
        }
      });
    }
    /* power: listed, never a fault */
    var pw = power(plan);
    out.power = pw.carried.length ? { ok: false, why: pw.carried.map(function (c) { return c.why; }).join('; '), carried: pw.carried } : { ok: true };
    /* joining decks */
    plan.pieces.forEach(function (p) {
      if (PIECES[p.id].joinsDecks && p.decks.length < 2) problems.push({ uid: p.uid, why: label(p) + ' has to join two decks or more, and is on one' });
    });
    out.ok = problems.length === 0;
    return out;
  }
  function deckY(plan, id) { for (var i = 0; i < plan.decks.length; i++) if (plan.decks[i].id === id) return plan.decks[i].y; return 0; }

  /* The order rule: crew ways once the entry and every ship path pass. */
  function crewUnlocked(plan) { var c = check(plan); return c.entry.ok && c.ships.ok; }

  /* Finished: the checks pass, and no crew way sits on a plan whose crew
   * ways are locked again (the entry or a ship path broke after it went in). */
  function finished(plan) {
    var c = check(plan);
    var crew = plan.pieces.filter(function (p) { return PIECES[p.id].group === 'crewways'; });
    if (crew.length && !(c.entry.ok && c.ships.ok)) {
      return { ok: false, why: 'the crew ways (' + crew.map(label).join(', ') + ') went in, but the entry or a ship path no longer passes' };
    }
    if (!c.ok) return { ok: false, why: c.problems.map(function (p) { return p.why; }).join('; ') };
    return { ok: true };
  }



  /* ---- walking a plan --------------------------------------------------------
   * The deck plan walk.js walks ({ rooms, doors, items, spawn }), for the
   * designer's Walk it. One room per walkable piece on that deck (open
   * flight space is not a floor), one door per plan door, and you start in
   * the entry, or in the first room if the entry is not walkable. walkAll
   * joins the decks up. */
  var WALK_KIND = { interstitial: 'corridor', berths: 'berth' };
  function toWalk(plan, deckId) {
    var rooms = [], doors = [], here = {};
    plan.pieces.forEach(function (p) {
      var def = PIECES[p.id];
      if (def.layer === 'flight' || p.decks.indexOf(deckId) < 0) return;
      var r = { id: p.uid, kind: WALK_KIND[def.group] || p.id, x0: p.x0, x1: p.x1, z0: p.z0, z1: p.z1,
                y0: 0, y1: def.h || 3.4, label: def.label };
      if (def.group === 'berths') { r.size = def.size === 'XL' ? 'L' : def.size; r.side = 1; }
      rooms.push(r); here[p.uid] = r;
    });
    plan.doors.forEach(function (d) {
      if (d.axis === 'y' || !here[d.a] || !here[d.b]) return;
      var w = d.w || DOOR_W, h = d.kind === 'blast' ? 4.5 : d.kind === 'hatch' ? 1.8 : 2.4;
      var o = { a: d.a, b: d.b, axis: d.axis, w: w, h: h, at: d.at, kind: d.kind || 'door' };
      if (d.axis === 'z') { o.x0 = d.along - w / 2; o.x1 = d.along + w / 2; o.z0 = d.at - 0.8; o.z1 = d.at + 0.8; }
      else { o.z0 = d.along - w / 2; o.z1 = d.along + w / 2; o.x0 = d.at - 0.8; o.x1 = d.at + 0.8; }
      doors.push(o);
    });
    var ent = entries(plan).filter(function (p) { return here[p.uid]; })[0];
    var first = ent ? here[ent.uid] : rooms[0];
    var spawn = first ? { x: (first.x0 + first.x1) / 2, z: (first.z0 + first.z1) / 2, yaw: 0 } : { x: 0, z: 0, yaw: 0 };
    return { portId: 'design:' + plan.name, rooms: rooms, doors: doors, items: [], spawn: spawn, design: true };
  }

  /* The whole plan on foot (2026-12-28): every deck's walk plan, and in each
   * the ways to the others - a ladder where it is drawn, and a panel in
   * every lift and stair. A way is an item { kind: 'deckway', via, up,
   * arrive: { plan, x, z } }; both ends are at one spot on the plan, so you
   * come out standing where you went in. Starts in the entry; on `deckId`
   * if the plan has no entry to walk from. */
  function walkAll(plan, deckId) {
    var ids = plan.decks.slice().sort(function (a, b) { return b.y - a.y; }).map(function (d) { return d.id; }), decks = {};
    function nameOf(id) { var d = plan.decks.filter(function (k) { return k.id === id; })[0]; return (d && d.name) || 'Deck ' + (ids.indexOf(id) + 1); }
    ids.forEach(function (id) { decks[id] = toWalk(plan, id); decks[id].deckId = id; decks[id].decks = decks; decks[id].deckLabel = nameOf(id); });
    function way(from, to, via, x, z, wall) {
      var up = ids.indexOf(to) < ids.indexOf(from), word = via === 'ladder' ? 'Ladder' : via === 'stairs' ? 'Stairs' : 'Lift';
      decks[from].items.push({ kind: 'deckway', via: via, up: up, x: x, z: z, aim: true, wall: wall || null,
        label: (up ? '\u25B2  ' : '\u25BC  ') + word + (up ? ' up' : ' down') + '  \u00B7  ' + nameOf(to), arrive: { plan: decks[to], x: x, z: z } });
    }
    function holds(p, x, z) { return x > p.x0 && x < p.x1 && z > p.z0 && z < p.z1; }
    plan.doors.forEach(function (q) {
      if (q.axis !== 'y') return;
      var a = byUid(plan, q.a), b = byUid(plan, q.b);
      if (!a || !b || !holds(a, q.at, q.along) || !holds(b, q.at, q.along)) return;
      for (var i = 0; i + 1 < ids.length; i++) {
        var hi = ids[i], lo = ids[i + 1], on = function (p, k) { return p.decks.indexOf(k) >= 0; };
        if ((on(a, hi) && on(b, lo)) || (on(b, hi) && on(a, lo))) { way(hi, lo, 'ladder', q.at, q.along); way(lo, hi, 'ladder', q.at, q.along); return; }
      }
    });
    plan.pieces.forEach(function (p) {
      if (!PIECES[p.id].joinsDecks || !isWalk(p) || p.decks.length < 2) return;
      var stops = ids.filter(function (k) { return p.decks.indexOf(k) >= 0; }), via = p.id === 'stairs' ? 'stairs' : p.id === 'ladder' ? 'ladder' : 'lift';
      /* The panel goes on the wall with fewest doors in it on any deck. */
      var walls = { x0: 0, x1: 0, z0: 0, z1: 0 };
      plan.doors.forEach(function (q) {
        if (q.axis === 'y' || (q.a !== p.uid && q.b !== p.uid)) return;
        var lo = q.axis + '0', hi = q.axis + '1';
        walls[Math.abs(q.at - p[lo]) < Math.abs(q.at - p[hi]) ? lo : hi]++;
      });
      var wall = Object.keys(walls).sort(function (a, b) { return walls[a] - walls[b]; })[0], cx = (p.x0 + p.x1) / 2, cz = (p.z0 + p.z1) / 2;
      var IN = Math.min(0.3, (p.x1 - p.x0) / 4, (p.z1 - p.z0) / 4), alongX = wall.charAt(0) === 'z';
      var wx = wall === 'x0' ? p.x0 + IN : wall === 'x1' ? p.x1 - IN : cx, wz = wall === 'z0' ? p.z0 + IN : wall === 'z1' ? p.z1 - IN : cz;
      stops.forEach(function (k, i) {
        [[i - 1, IN], [i + 1, -IN]].forEach(function (s) {
          if (!stops[s[0]]) return;
          way(k, stops[s[0]], via, alongX ? wx + s[1] : wx, alongX ? wz : wz + s[1], wall);
          var it = decks[k].items[decks[k].items.length - 1];
          it.arrive.x = cx; it.arrive.z = cz;
        });
      });
    });
    var ent = entries(plan).filter(isWalk)[0], first = ent ? ent.decks[0] : decks[deckId] && decks[deckId].rooms.length ? deckId : ids.filter(function (k) { return decks[k].rooms.length; })[0];
    return decks[first] || decks[deckId] || decks[ids[0]];
  }

  /* ---- the rule settings ---------------------------------------------------
   * Astra chose the designer "with a bit of rule settings": a few of the
   * generator's numbers, set in the designer and read for every station
   * with no hand-made plan. The defaults are what walk.js layout did before
   * there were rules (2026-12-19), so with them nothing moves. The designer
   * saves changed rules to data/stations/rules.json; tools/bake-plans.js
   * puts them in STATION_PLANS.rules. */
  /* THE RULES WORK WITH ONE ANOTHER (Astra, 2026-12-19: "make sure the
   * rules actually work with one another"):
   *  - every rule shown is read, for the kinds it is shown for (RULES_READ):
   *    berth counts and their order by walk.js layout, which builds orbital
   *    and ground ports; sea platforms, cloud stations and rock pads take
   *    their berths from their pads, so they show only the share, which
   *    picks plans for ports once the game builds from them (Plan 2);
   *  - the rooms other systems need - the market desk (trade), the crew
   *    hall (hiring) and the bar (the people you talk to) - are not
   *    switches, because switching one off would break those systems; they
   *    are REQUIRED_ROOMS, which every station plan must have (check);
   *  - how often a hand-made plan stands in is one setting, the kind's
   *    share; a plan no longer carries a second one. */
  function defaults() {
    return { berths: { L: [1, 1], M: [2, 3], S: [2, 4] }, largestNearEntry: true, rooms: {}, share: 0.25 };
  }
  var RULES_READ = {
    orbit: ['berths', 'largestNearEntry', 'share'], ground: ['berths', 'largestNearEntry', 'share'],
    sea: ['share'], cloud: ['share'], rock: ['share'], ship: []
  };
  var REQUIRED_ROOMS = [
    { id: 'market', why: 'trade happens there' },
    { id: 'crewhall', why: 'hiring happens there' },
    { id: 'bar', why: 'the people you talk to are found there' }
  ];
  /* Kinds that have a concourse, and so need the rooms above: a rock pad
   * is an elevator and quarters (walk.js rockLayout), and a ship is a ship. */
  var NEEDS_ROOMS = ['ground', 'orbit', 'sea', 'cloud'];
  var RULES_DEFAULT = {};
  KINDS.forEach(function (k) { RULES_DEFAULT[k] = defaults(); });
  function rules(kind) {
    var out = defaults(), all = global.STATION_PLANS && global.STATION_PLANS.rules, baked = all && all[kind];
    /* Every generated station reads these, so a value that is not a
     * sensible whole-number range (0 <= low <= high <= 12) is ignored and
     * the default stands (review, 2026-12-19). */
    function range(v) { return Array.isArray(v) && v.length === 2 && v.every(function (n) { return typeof n === 'number' && n === Math.floor(n) && n >= 0 && n <= 12; }) && v[0] <= v[1]; }
    if (baked && typeof baked === 'object') {
      if (baked.berths && typeof baked.berths === 'object') ['L', 'M', 'S'].forEach(function (z) { if (range(baked.berths[z])) out.berths[z] = baked.berths[z].slice(); });
      if (typeof baked.largestNearEntry === 'boolean') out.largestNearEntry = baked.largestNearEntry;
      if (typeof baked.share === 'number' && baked.share >= 0 && baked.share <= 1) out.share = baked.share;
    }
    return out;
  }
  /* The rooms a role cannot do without. */
  var ROLE_NEEDS = { shipyard: ['yardcounter'] };
  /* Does this plan suit this port ({ kind, role, size })? */
  function suits(plan, port) {
    if (plan.kind !== port.kind) return { ok: false, why: 'it is a ' + plan.kind + ' plan, and this is a ' + port.kind + ' port' };
    var roles = (plan.suits && plan.suits.roles) || [], sizes = (plan.suits && plan.suits.sizes) || [];
    if (port.role && roles.indexOf(port.role) < 0) return { ok: false, why: 'it is not marked for ' + port.role + ' ports' };
    if (port.size && sizes.indexOf(port.size) < 0) return { ok: false, why: 'it is not marked for size ' + port.size + ' ports' };
    var needs = ROLE_NEEDS[port.role] || [];
    for (var i = 0; i < needs.length; i++) {
      var has = plan.pieces.some(function (p) { return p.id === needs[i]; });
      if (!has) return { ok: false, why: 'a ' + port.role + ' plan needs a ' + PIECES[needs[i]].label.toLowerCase() };
    }
    return { ok: true };
  }

  /* ---- files ----------------------------------------------------------- */
  function clean(plan) {
    return {
      format: plan.format, kind: plan.kind, name: plan.name, seq: plan.seq || 0,
      decks: plan.decks.map(function (d) { var k = { id: d.id, y: d.y }; if (d.name) k.name = d.name; return k; }),
      pieces: plan.pieces.map(function (p) {
        var o = { uid: p.uid, id: p.id, decks: p.decks.slice(), x0: p.x0, x1: p.x1, z0: p.z0, z1: p.z1, rot: p.rot || 0 };
        if (p.name) o.name = p.name;
        return o;
      }),
      doors: plan.doors.map(function (d) { return { a: d.a, b: d.b, axis: d.axis, at: d.at, along: d.along, kind: d.kind || 'door', w: d.w || DOOR_W }; }),
      suits: { roles: (plan.suits && plan.suits.roles || []).slice(), sizes: (plan.suits && plan.suits.sizes || []).slice() }
    };
  }
  function stringify(plan) { return JSON.stringify(clean(plan), null, 2) + '\n'; }

  /* A name is drawn on the screen and nothing else: one short line. */
  function okName(s) { return typeof s === 'string' && s.length > 0 && s.length <= 40 && !/[\x00-\x1f]/.test(s); }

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
    /* Everything below is checked here, at the door, because a hand-edited
     * file that got past it made the checks throw (review, 2026-12-19):
     * a deck that is not there, a box inside out or kilometres wide, two
     * pieces with one number. */
    var deckSeen = Object.create(null);   // no inherited names: a file can say "constructor"
    for (var di = 0; di < o.decks.length; di++) {
      var dk = o.decks[di];
      if (!dk || typeof dk.id !== 'string' || !dk.id) return { ok: false, why: 'deck ' + (di + 1) + ' has no id' };
      if (typeof dk.y !== 'number' || !isFinite(dk.y)) return { ok: false, why: 'deck ' + dk.id + ' has no height' };
      if (deckSeen[dk.id]) return { ok: false, why: 'two decks are both called ' + dk.id };
      if (dk.name !== undefined && !okName(dk.name)) return { ok: false, why: 'deck ' + dk.id + ' has a name that is not a short line of text' };
      deckSeen[dk.id] = 1;
    }
    var uids = Object.create(null), maxN = 0;
    for (var i = 0; i < o.pieces.length; i++) {
      var p = o.pieces[i];
      if (!p || typeof p.id !== 'string' || !Object.prototype.hasOwnProperty.call(PIECES, p.id)) return { ok: false, why: 'unknown piece "' + (p && p.id) + '" - it may be from a newer game' };
      var lab = PIECES[p.id].label;
      if (typeof p.uid !== 'string' || !p.uid) return { ok: false, why: 'a ' + lab + ' has no number' };
      if (uids[p.uid]) return { ok: false, why: 'two pieces are both numbered ' + p.uid };
      if (!Array.isArray(p.decks)) p.decks = p.deck ? [p.deck] : [];
      if (!p.decks.length) return { ok: false, why: 'piece ' + p.uid + ' (' + lab + ') is on no deck' };
      for (var j = 0; j < p.decks.length; j++) {
        if (!deckSeen[p.decks[j]]) return { ok: false, why: 'piece ' + p.uid + ' (' + lab + ') is on deck "' + p.decks[j] + '", which the plan does not have' };
      }
      if ([p.x0, p.x1, p.z0, p.z1].some(function (v) { return typeof v !== 'number' || !isFinite(v); })) {
        return { ok: false, why: 'piece ' + p.uid + ' (' + lab + ') has no proper box' };
      }
      if (!(p.x1 > p.x0 && p.z1 > p.z0)) return { ok: false, why: 'piece ' + p.uid + ' (' + lab + ') is inside out' };
      if (Math.max(Math.abs(p.x0), Math.abs(p.x1), Math.abs(p.z0), Math.abs(p.z1)) > MAX_EXTENT) {
        return { ok: false, why: 'piece ' + p.uid + ' (' + lab + ') reaches more than ' + (MAX_EXTENT / 1000) + ' km from the middle of the plan' };
      }
      if (p.name !== undefined && !okName(p.name)) return { ok: false, why: 'piece ' + p.uid + ' (' + lab + ') has a name that is not a short line of text' };
      uids[p.uid] = p;
      var m = /^p(\d+)$/.exec(p.uid); if (m) maxN = Math.max(maxN, +m[1]);
    }
    for (var j = 0; j < o.doors.length; j++) {
      var d = o.doors[j];
      if (!d || !uids[d.a] || !uids[d.b]) return { ok: false, why: 'a door leads to a piece that is not on the plan' };
      if (d.kind === undefined) d.kind = 'door';
      if (DOOR_KINDS.indexOf(d.kind) < 0) return { ok: false, why: 'a door is a "' + d.kind + '", which is not a kind of door' };
      if (['x', 'z', 'y'].indexOf(d.axis) < 0 || !isFinite(d.at) || !isFinite(d.along) || typeof d.at !== 'number' || typeof d.along !== 'number') {
        return { ok: false, why: 'a door has no proper place' };
      }
      if ((d.axis === 'y') === sharesDeck(uids[d.a], uids[d.b])) return { ok: false, why: d.axis === 'y' ? 'a ladder joins two rooms on one deck' : 'a door joins rooms on different decks' };
      if (typeof d.w !== 'number' || !(d.w > 0)) d.w = DOOR_WIDTH[d.kind] || DOOR_W;
    }
    o.suits = o.suits || { roles: [], sizes: [] };
    delete o.share;   // the kind's rule now (rules().share); a plan does not carry one
    /* Never hand out a number a piece already has. */
    o.seq = Math.max(typeof o.seq === 'number' ? o.seq : 0, maxN);
    return { ok: true, plan: o };
  }

  var SP = {
    FORMAT: FORMAT, KINDS: KINDS, MODES: MODES, GROUPS: GROUPS, GROUP_LABEL: GROUP_LABEL,
    ROOM_TYPES: ROOM_TYPES, SUBSYSTEMS: SUBSYSTEMS, BERTH_ROOM: BERTH_ROOM, PIECES: PIECES,
    consoleRoom: consoleRoom, sizeClass: sizeClass, sectionsFromGame: sectionsFromGame, refresh: refresh,
    blank: blank, place: place, remove: remove, addDoor: addDoor, sharedWall: sharedWall,
    byUid: byUid, crewUnlocked: crewUnlocked, newDeckId: newDeckId, parse: parse, stringify: stringify,
    sizeOf: sizeOf, resizable: resizable, doorWidth: doorWidth, doorNeeds: doorNeeds, addLadder: addLadder, overlaps: overlaps, sharesDeck: sharesDeck,
    label: label, isWalk: isWalk, isFlight: isFlight, okName: okName, cm: cm, deckY: deckY,
    ENVELOPE: ENVELOPE, DOOR_KINDS: DOOR_KINDS, check: check, finished: finished, power: power, serves: serves,
    RULES_DEFAULT: RULES_DEFAULT, rules: rules, suits: suits, RULES_READ: RULES_READ, REQUIRED_ROOMS: REQUIRED_ROOMS, toWalk: toWalk, walkAll: walkAll
  };
  refresh();

  global.StationPlans = SP;
  if (typeof module !== 'undefined' && module.exports) module.exports = SP;
})(typeof window !== 'undefined' ? window : this);
