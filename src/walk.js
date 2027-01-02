/* walk.js — on foot in a station (2026-10-20).
 *
 * Astra: "full first person walking. We do need to model station interiors
 * to walk in. We also want to be able to talk to NPC characters who are
 * also on site." And before that, the reason for it: "There needs to be a
 * way for the player to seamlessly move from one ship to another … if
 * they're docked at a port where two of their ships are."
 *
 * Asked where the rooms come from, Astra: code-built now, her generator's
 * modules later. So this file builds a DECK PLAN for every port from the
 * seed — the same port is the same building every visit — and walks and
 * draws it. When her modules arrive they replace rooms one kind at a time;
 * the plan's shape (rooms, doors between them, things to use) is what they
 * have to fill.
 *
 * THE PLAN, as Astra laid stations out on 2026-10-20: ships come in at the
 * L port, which "has double doors" and works as an airlock, and the berths
 * "descend in size as they get further from the L size docking port". So:
 *
 *   L port (the big airlock) — spine corridor — berths off both sides of it,
 *   L first, then M, then S — and at the far end the concourse: the bar,
 *   the market desk, the yard counter where there is a yard, the crew hall.
 *
 * Units are metres, +y up, the deck at y = 0. The plan is axis-aligned
 * boxes, which keeps collision exact and cheap: you may stand anywhere a
 * room or a doorway contains you, and nowhere else. Walls are simply the
 * edges of rooms, so THE DOORS ARE THE ONLY WAY BETWEEN ROOMS — the same
 * rule Astra set for the stations you fly into.
 *
 * Drawn on the 2D canvas with its own small camera: floors, walls and
 * ceilings tiled so the painter's sort holds, the walls cut where a door
 * goes through them, and only the room you are in plus the rooms its doors
 * open on — a corridor two rooms away is behind a wall anyway.
 */
(function (global) {
  'use strict';

  /* ---- a seeded stream of its own --------------------------------------
   * Its own hash and generator rather than a draw from any stream another
   * module relies on, so adding the deck plan moved no star, port or
   * market (the project's seed doctrine). */
  function hash(str) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h >>> 0;
  }
  function stream(key) {
    var a = hash(key) || 1;
    function next() {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    return {
      next: next,
      int: function (lo, hi) { return lo + Math.floor(next() * (hi - lo + 1)); },
      pick: function (arr) { return arr[Math.floor(next() * arr.length)]; }
    };
  }

  /* ---- sizes ------------------------------------------------------------ */
  var EYE = 1.65;              // m, standing eye height
  var RADIUS = 0.3;            // m, how close you can stand to a wall
  /* THE PACE (2026-12-23). Astra found that in many places walking feels
   * like a slow walk, and running is at walking pace. They were 1.7 and 3.6,
   * true to a person and wrong for a screen: with no body to feel and a
   * narrow view, a true walk reads as a stroll, and a station's spine is
   * a couple of hundred metres. */
  var WALK = 2.8, RUN = 6.0;   // m/s
  var TURN = 2.2;              // rad/s, arrow keys
  var DOOR_W = 1.8, DOOR_H = 2.4, BIG_DOOR_W = 6, BIG_DOOR_H = 4.5;
  var REACH = 1.8;             // m, how far E reaches
  /* Crouching (2026-10-31, Astra: "we also need to be able to crouch with
   * L Ctrl"). Held, not toggled. CROUCH_EYE is only the fallback for when
   * there is no body to measure (node, or no NpcModel): with a body, the
   * eye is wherever the crouched body's eyes actually are (selfFigure). */
  var CROUCH_EYE = 1.1;        // m
  var CROUCH = 0.8;            // m/s, walking crouched; no running
  var CROUCH_RATE = 5;         // 1/s, how fast you go down and come up
  /* LOW PLACES (2026-11-09). Astra chose "a small crouch-height service
   * crawlspace aft of the seat on every S hull" for the life support
   * console (shipdeck.js). Before it, crouching changed only the eye: no
   * plan had anywhere you could not stand up, so nothing asked how tall
   * you were. A room or door marked `low` is ground only for a walker who
   * is down (CROUCH_PASS of the way: you duck to go in, you do not have to
   * finish ducking), and once you are in it you stay down until you are
   * out - standing up in it would put your head through its deckhead.
   * Crouched, you hug its walls closer: a crawl hatch is a crouched
   * body's width, not a walking one's, and at RADIUS a 0.7 m hatch would
   * be 10 cm of floor wide. NPCs never crouch, so they never go in. */
  var CROUCH_PASS = 0.7;
  var LOW_RADIUS = 0.2;        // m, how close a crouched body comes to a low place's walls
  /* How far down you can look: 83 degrees, up from the 69 the deck had
   * before there was a body to look down at - at 69 a standing walker
   * saw the toes of their boots and nothing else. Up stays at 1.2. */
  var LOOK_DOWN = 1.45;        // rad

  /* A berth's airlock room, by the size of ship it serves. */
  var BERTH_ROOM = { L: { w: 12, d: 12, h: 5 }, M: { w: 9, d: 9, h: 4 }, S: { w: 7, d: 7, h: 3.4 } };
  var SPINE_W = 4, SPINE_H = 3.4;
  /* Where the berths are the station's own (layout, `opts.berths`). */
  var BAY_SPINE_H = 4.8;       // m: the spine, with a four-line sign over each berth's door
  var LOBBY_D = 6;             // m: the berth lifts' lobby, out from the cargo hall's wall
  var BAY_TILE = 8;            // m: a bay's floor and wall plates (a room's are TILE)
  var DOOR_REACH_M = 3.4;      // m: a sliding door opens for a body this close
  /* A berth's lock module (bayFitQuads): the stretch of the spine behind
   * a berth's door, as it stands in the station's own bay. */
  var GATE_LEN = 12;           // m along the spine
  var LIFT_LEN = 8;            // m: the same, where it is the head of a lift
  var CAR_D = 2.6;             // m: the lift's car, front to back
  var GATE_WALL = 0.3;         // m of plating round it
  var GATE_SIGN_UP = 0.6;      // m from its roof to the foot of the berth's sign
  var DOOR_TIME_S = 0.9;       // s: shut to open

  function sizeClass(hullSize) { return hullSize === 'S' ? 'S' : hullSize === 'M' ? 'M' : 'L'; }

  /* ---- the deck plan ----------------------------------------------------
   * `opts`: { seed, yard (bool), ships: [{ id, size, name, mine, current }] }
   * Every ship in `ships` is given a berth of its own size (an XL takes an
   * L berth), the current one first; the rest of the berths are empty or
   * somebody else's. */
  function layout(portId, opts) {
    opts = opts || {};
    if (opts.sea) return seaLayout(portId, opts);
    if (opts.rockPad) return rockLayout(portId, opts);
    var rng = stream('walk|' + (opts.seed || '') + '|' + portId);
    var rooms = [], doors = [], items = [];

    function room(id, kind, x0, x1, z0, z1, h, label) {
      var r = { id: id, kind: kind, x0: x0, x1: x1, z0: z0, z1: z1, y0: 0, y1: h, label: label || '' };
      rooms.push(r);
      return r;
    }
    /* A doorway between two rooms that share a wall. `axis` is the way you
     * walk through it; the box reaches 0.8 m into each room so the step
     * across the threshold is always inside something. */
    function door(a, b, axis, at, along, w, h) {
      var d = { a: a.id, b: b.id, axis: axis, w: w || DOOR_W, h: h || DOOR_H };
      if (axis === 'z') {          // a wall of constant z, crossed walking along z
        d.x0 = along - d.w / 2; d.x1 = along + d.w / 2; d.z0 = at - 0.8; d.z1 = at + 0.8; d.at = at;
      } else {
        d.z0 = along - d.w / 2; d.z1 = along + d.w / 2; d.x0 = at - 0.8; d.x1 = at + 0.8; d.at = at;
      }
      doors.push(d);
      return d;
    }

    /* Berths: one L, two or three M, two to four S — more where the port
     * is busier — and at least one of each size a ship of yours needs. */
    var need = { L: 0, M: 0, S: 0 };
    (opts.ships || []).forEach(function (s) { need[sizeClass(s.size)]++; });
    /* The ships moored here as well (2026-10-28): every one of them is in a
     * berth, so the deck has room for all of them. Adds berths, never draws
     * — the rng below is asked the same questions either way. */
    var needOthers = { L: 0, M: 0, S: 0 };
    (opts.others || []).slice(0, 6).forEach(function (o) { needOthers[sizeClass(o.size)]++; });
    /* How many of each (2026-12-19): the station rules the designer sets
     * (StationPlans.rules), whose defaults are the numbers that were here -
     * L one, M two or three, S two to four. The rng is asked the same
     * questions in the same order as before, so with the defaults every
     * deck is what it was; L draws only when its range is a range. */
    /* By the port's kind (2026-12-19, "make sure the rules actually work
     * with one another"): this builds orbital and ground ports, and each
     * reads its own. A port with no kind is orbital, as before. */
    var RK = (global.StationPlans && global.StationPlans.rules) ? global.StationPlans.rules(opts.kind === 'ground' ? 'ground' : 'orbit') : null;
    var BR = RK ? RK.berths : { L: [1, 1], M: [2, 3], S: [2, 4] };
    var count = {
      L: Math.max(BR.L[0] === BR.L[1] ? BR.L[0] : rng.int(BR.L[0], BR.L[1]), need.L + needOthers.L),
      M: Math.max(rng.int(BR.M[0], BR.M[1]), need.M + needOthers.M),
      S: Math.max(rng.int(BR.S[0], BR.S[1]), need.S + needOthers.S)
    };
    var order = [];
    /* Largest nearest the L port, as Astra laid stations out (2026-10-20),
     * unless the station rules turn it round. */
    (RK && RK.largestNearEntry === false ? ['S', 'M', 'L'] : ['L', 'M', 'S']).forEach(function (sz) { for (var i = 0; i < count[sz]; i++) order.push(sz); });
    /* THE STATION'S OWN BERTHS (2026-12-21). Astra: "do not spawn a
     * walkable berth around the ship once it lands; station berths should
     * already be walkable and with either an elevator or sliding door
     * access the rest of the station."
     *
     * Everything above this line is the old answer, and it is what she is
     * describing: the deck grew a berth for each ship that happened to be
     * in, the one you flew was sized to her hull, and its number was its
     * place in that list - so the same port was a different building every
     * visit, and "Hangar 1" was wherever you were. With `opts.berths` the
     * list is the PORT's (main.js walkBerths: one entry per berth the
     * station really has, in the station's own order, each with the floor
     * measured off its walls and the stand painted on it), and nothing
     * about a room depends on who is in it. Berth 3 is the same room, the
     * same size, behind the same door, whether it holds your ship, a
     * stranger's, or nobody's; you can walk into it empty.
     *
     * Without `opts.berths` (the deck tests, and anything that has no
     * station to ask) the old list stands, untouched: the rng below is
     * asked the same questions either way, so no plan that exists moved. */
    var bays = (opts.berths && opts.berths.length) ? opts.berths : null;
    var mineAt = bays ? (((opts.berth | 0) % bays.length) + bays.length) % bays.length : -1;
    if (bays) order = bays.map(function (b) { return b.size || 'L'; });

    /* THE HANGAR (2026-10-31). Astra: "we want to be able to get into our
     * ship, not walk into a room and use a door. I want the inside of the
     * ship and the inside of the station to be a clean, walkable path" -
     * and, asked, a hangar with her ramp rather than a docking collar. The
     * berth of the ship you are flying is sized to HER (main.js hands her
     * measurements in as ships[].hangar: her hull's box and her ramp's
     * foot in her cockpit's metres, and the floor her gear stands on), her
     * nose pointing out away from the spine so her ramp faces the door you
     * come in by. plan.hangar says where she stands in it, which is all
     * main.js needs to walk you from this floor up her ramp and back. */
    var hs = null;
    (opts.ships || []).forEach(function (s) { if (s.current && s.hangar) hs = s; });
    var hangarSize = hs ? sizeClass(hs.size) : null, hangarDone = false, hangar = null;

    var berthRooms = [], spine, cargo, conc, bar, hall, lobby = null, back = null;
    var SW = bays && opts.shape && global.StationWalks;
    if (SW) {
      /* A PLAN BY THE KIND OF STATION (2027-01-02, stationwalks.js): the same
       * rooms and the same berths, laid out as this kind of building is. */
      var pitchS = Math.min(1.6, 16 / bays.length);
      var bt = SW.build({
        shape: opts.shape, bays: bays, room: room, door: door, lobbyLen: Math.max(6, pitchS * bays.length + 1.6),
        dims: function (i) { return bayDims(bays[i].floor, bays[i].turn); },
        berth: function (i, x0, side, zc, dim) {
          var bay = bays[i], br = room('berth' + i, 'berth', x0, x0 + dim.w, zc - dim.d / 2, zc + dim.d / 2, dim.h, 'Berth ' + (i + 1) + '  ·  ' + (bay.sizeName || order[i]));
          br.size = order[i]; br.side = side; br.index = i;
          placeBay(br, bay);
          if (hs && i === mineAt) { hangar = placeShip(br, bayHangar(hs.hangar, bay)); hangarDone = true; }
          br.at0 = br.at1 = bayDoorZ(br, bay);
          return br;
        },
        doorOf: function (i, side, dim) {
          var br = { side: side, x0: 0, x1: dim.w, z0: -dim.d / 2, z1: dim.d / 2 };
          placeBay(br, bays[i]);
          return bayDoorZ(br, bays[i]);
        },
        berthDoor: function (br, from, dz) {
          var bd = door(from, br, 'x', br.side < 0 ? br.x1 : br.x0, dz, br.stair ? 2 * SW.STAIR.half - 0.1 : 3.2, DOOR_H + 0.3);
          bd.id = br.id + '-door'; bd.slide = true; bd.open = 0; bd.shut = true; bd.berth = br.index; br.door = bd;
        }
      });
      berthRooms = bt.berths; spine = bt.main; cargo = bt.cargo; conc = bt.conc; bar = bt.bar; hall = bt.hall; lobby = bt.lobby; back = bt.back;
      lobby.pitch = pitchS;
      if (opts.view) bar.view = barView(bar, bar.x0 + 2);
    } else {
    /* The L port at the south end, the spine running north from it. */
    var lport = room('lport', 'lport', -10, 10, -16, 0, 7, 'L docking port');
    /* Berths alternate sides up the spine, biggest nearest the L port. */
    var z = 2, spineLen;
    var west = [], east = [];
    for (var i = 0; i < order.length; i++) {
      var sz = order[i], dim = BERTH_ROOM[sz] || BERTH_ROOM.L;
      var bay = bays ? bays[i] : null;
      var isHangar = bay ? !!(hs && i === mineAt) : !!(hs && !hangarDone && sz === hangarSize);
      /* A station's berth is as big as it is; only the old list sizes one
       * to the hull in it. */
      if (bay) { dim = bayDims(bay.floor, bay.turn); if (isHangar) hangarDone = true; }
      else if (isHangar) { dim = hangarDims(hs.hangar); hangarDone = true; }
      var side = (i % 2 === 0) ? -1 : 1;
      var list = side < 0 ? west : east;
      var zc = (list.length ? list[list.length - 1].zEnd + 1 : 2) + dim.d / 2;
      var x0 = side < 0 ? -SPINE_W / 2 - dim.w : SPINE_W / 2;
      var br = room('berth' + i, 'berth', x0, x0 + dim.w, zc - dim.d / 2, zc + dim.d / 2, dim.h,
                    'Berth ' + (i + 1) + '  ·  ' + ((bay && bay.sizeName) || sz));
      br.size = sz; br.side = side; br.index = i;
      if (bay) placeBay(br, bay);
      if (isHangar) hangar = placeShip(br, bay ? bayHangar(hs.hangar, bay) : hs.hangar);
      list.push({ zEnd: zc + dim.d / 2 });
      berthRooms.push(br);
    }
    var westEnd = west.length ? west[west.length - 1].zEnd : 0;
    var eastEnd = east.length ? east[east.length - 1].zEnd : 0;
    spineLen = Math.max(westEnd, eastEnd) + 2;
    /* Taller where the berths are the station's own: each door carries a
     * sign over it saying whose ship is behind it (signQuads), and four
     * lines of that want more wall than 3.4 m leaves over a door. */
    spine = room('spine', 'corridor', -SPINE_W / 2, SPINE_W / 2, 0, spineLen, bays ? BAY_SPINE_H : SPINE_H, 'Spine');
    door(lport, spine, 'z', 0, 0, BIG_DOOR_W > SPINE_W ? SPINE_W - 0.4 : BIG_DOOR_W, DOOR_H + 0.4);
    berthRooms.forEach(function (br) {
      var wallX = br.side < 0 ? br.x1 : br.x0;
      /* A hangar's door is wide enough to bring a cargo cart through. */
      /* A bay's door is on the line of its stand (2026-12-21): the gangway
       * from it runs straight to the park point, wherever in the bay's
       * floor that is. */
      var dAlong = br.bay ? Math.max(br.z0 + 2.2, Math.min(br.z1 - 2.2, br.bay.way ? toStation(br.park, 0, br.bay.gateAt).z : br.park.Z0)) : (br.z0 + br.z1) / 2;
      var bd = door(spine, br, 'x', wallX, dAlong, (br.hangar || br.bay) ? 3.2 : DOOR_W + (br.size === 'L' ? 1.2 : 0), DOOR_H + 0.3);
      /* A SLIDING DOOR, where the berth is the station's own: shut until
       * somebody walks up to it (updateDoors), so a bay is a room of its
       * own and not a hole in the corridor wall - and so a bay a hundred
       * metres across is not drawn through every doorway on the spine. */
      if (br.bay) { bd.id = br.id + '-door'; bd.slide = true; bd.open = 0; bd.shut = true; bd.berth = br.index; br.door = bd; }
    });

    /* THE CARGO HALL (2026-10-31). Astra: "there should be a central cargo
     * area on the station". Between the spine and the concourse, so every
     * walk from a berth to the bar goes through it: the station's freight
     * comes and goes here, and the freight office (`freight`, the market
     * by another door) is on its east wall. */
    var CARGO_W = 24, CARGO_D = 18;
    cargo = room('cargo', 'cargohall', -CARGO_W / 2, CARGO_W / 2, spineLen, spineLen + CARGO_D, 9, 'Cargo hall');
    door(spine, cargo, 'z', spineLen, 0, SPINE_W - 0.4, DOOR_H + 0.4);
    var hub = spineLen + CARGO_D;
    /* THE BERTH LIFTS. Real bays are big - measured over kawartha's
     * stations, 50 m to 150 m of spine each once the stand and its apron
     * are in - so six of them are a third of a kilometre of corridor and
     * ten are half of one: a minute and a half at a run to reach the bar
     * from the far berth. The spine and its doors are still the walked way
     * (and the only way a body on the deck goes); the lift is the quick
     * one. A lobby off the cargo hall's west wall with a call panel for
     * every berth, and a panel beside the door inside every bay. */
    if (bays) {
      var pitch = Math.min(1.6, (CARGO_D - 2) / bays.length), lobbyLen = Math.max(6, pitch * bays.length + 1.6);
      var lz0 = spineLen + (CARGO_D - lobbyLen) / 2;
      lobby = room('lifts', 'liftlobby', -CARGO_W / 2 - LOBBY_D, -CARGO_W / 2, lz0, lz0 + lobbyLen, 3.6, 'Berth lifts');
      door(lobby, cargo, 'x', -CARGO_W / 2, lz0 + lobbyLen / 2, 2.6, DOOR_H + 0.2);
      lobby.pitch = pitch;
    }

    /* The concourse, north of the cargo hall, and what is in it. */
    var cw = 26, cd = 20;
    conc = room('concourse', 'concourse', -cw / 2, cw / 2, hub, hub + cd, 6, 'Concourse');
    door(cargo, conc, 'z', hub, 0, 4.4, DOOR_H + 0.8);
    bar = room('bar', 'bar', -cw / 2 - 12, -cw / 2, hub + 4, hub + 16, 3.6, 'The bar');
    door(conc, bar, 'x', -cw / 2, hub + 10, 2.4, DOOR_H);
    /* THE BAR'S WINDOW (2026-12-22): at a station in orbit, where there is
     * a planet under the deck to look at. See barView. */
    if (opts.view) bar.view = barView(bar, -cw / 2 - 10);
    hall = room('crewhall', 'crewhall', cw / 2, cw / 2 + 10, hub + 3, hub + 13, 3.4, 'Crew hall');
    door(conc, hall, 'x', cw / 2, hub + 8, 2.0, DOOR_H);
    }

    /* Things to use, each a spot you stand near and face. */
    function item(kind, x, zz, label, extra) {
      var it = { kind: kind, x: x, z: zz, label: label };
      for (var k in (extra || {})) it[k] = extra[k];
      items.push(it);
      return it;
    }
    var kx = (conc.x0 + conc.x1) / 2, kz = conc.z1;
    item('market', kx + 6, kz - 1.2, 'Market desk', { counter: [kx + 3, kz - 1.4, kx + 9, kz] });
    if (opts.yard) item('yard', kx - 6, kz - 1.2, 'Shipyard counter', { counter: [kx - 9, kz - 1.4, kx - 3, kz] });
    /* The freight office, on the cargo hall's east wall: the same trade
     * as the market desk, at the window the freight goes past. */
    item('freight', cargo.x1 - 1.6, cargo.z0 + 5, 'Freight office', { counter: [cargo.x1 - 1.0, cargo.z0 + 3, cargo.x1, cargo.z0 + 7] });
    /* The bar counter stands 1.3 m off its wall (2026-10-31), so the
     * bartender works behind it and the back bar (dressing.js) is behind
     * them; it used to be flush to the wall, with the bartender on the
     * customers' side. */
    var bz = (bar.z0 + bar.z1) / 2, hz = (hall.z0 + hall.z1) / 2;
    item('bar', bar.x0 + 2.6, bz, 'The bar', { counter: [bar.x0 + 1.3, bz - 4, bar.x0 + 2, bz + 4],
                                                       post: { x: bar.x0 + 0.7, z: bz, yaw: Math.PI / 2 } });
    item('crew', hall.x1 - 1.2, hz, 'Crew hall board', { counter: [hall.x1 - 0.6, hz - 3, hall.x1, hz + 3] });
    /* THE DEPARTURES BOARD (2026-11-18, concourse.js): on the concourse's
     * south wall, over the door in from the cargo hall (3.2 m high), where
     * the whole concourse sees it between the pillars - the first place
     * tried, east of the door, was half behind the east pillar from the
     * middle of the room. walk.js only says where it hangs; dressing.js
     * frames it and main.js writes the live timetable on it. */
    var boards = [{ id: 'departures', room: conc.id, x0: kx - 4.2, x1: kx + 4.2, y0: 3.45, y1: 5.75, z: conc.z0 + 0.16 }];
    item('departures', kx + 3.4, conc.z0 + 1.6, 'Departures and arrivals', { board: 'departures' });
    /* THE NOTICEBOARD (2026-11-19): the contract board as paper on the
     * same wall, at eye height west of the door, one slip per contract
     * this port is letting (main.js writes them from Missions.boardAt). E
     * opens the board itself, the way the freight office does. */
    boards.push({ id: 'notices', kind: 'notices', room: conc.id, x0: kx - 7.4, x1: kx - 4.4, y0: 0.95, y1: 2.45, z: conc.z0 + 0.1 });
    item('notices', kx - 5.9, conc.z0 + 1.3, 'Noticeboard', { board: 'notices', labelY: 2.95 });

    /* The lift panels: fixed things, in the plan before the dressing so
     * the dressing leaves them room. Whose ship each one names is written
     * on it afterwards (setBerth). */
    if (bays) {
      berthRooms.forEach(function (br, k) {
        /* Beside the door, on the lock's face, and you step out of it
         * onto the gangway (within its 3 m either side of the door's
         * line): the bay's own floor is the station's, and it is not
         * everywhere (main.js bayFloorOk). */
        var into = br.side < 0 ? -1 : 1, zc = br.door ? (br.door.z0 + br.door.z1) / 2 : (br.z0 + br.z1) / 2;
        var wallX = br.side < 0 ? br.x1 : br.x0;
        /* A BERTH WITH NO AIR IN IT (2026-12-25, main.js dockTube): its door
         * stays shut and the lift lets you out on this side of it. */
        var on = br.bay && br.bay.airless ? -into : into;
        br.liftItem = item('berthlift', wallX + on * 0.7, zc - 2.5, '\u25B2  Lift  \u00B7  cargo hall and concourse',
                           { berth: br.id, lift: 'hub', wall: on < 0 ? 'x1' : 'x0', arrive: { x: wallX + on * (on === into ? 2.2 : 1.6), z: zc - 1.6, yaw: into < 0 ? -Math.PI / 2 : Math.PI / 2 } });
        var pz = lobby.z0 + 0.8 + lobby.pitch * (k + 0.5);
        br.callItem = item('berthlift', lobby.x0 + 0.7, pz, '\u25BC  Berth ' + (k + 1),
                           { berth: br.id, lift: 'berth', aim: true, wall: 'x0', arrive: { x: lobby.x0 + 2.2, z: pz, yaw: Math.PI / 2 } });
      });
    }

    /* A MICROCHIP FAB'S OTHER LIFT (2026-12-26, fabfloor.js): from the same
     * lobby, on the wall across its end, up to the hub where the fabs are.
     * It is placed, not drawn from the stream, and the lobby has no
     * dressing, so no other port's deck and nothing else on this one moves. */
    if (lobby && opts.fab) {
      item('fablift', (lobby.x0 + lobby.x1) / 2, lobby.z1 - 0.7, '\u25B2  The fab floor  \u00B7  no weight up there',
           { lift: 'hub', aim: true, wall: 'z1', arrive: { x: (lobby.x0 + lobby.x1) / 2, z: lobby.z1 - 2.2, yaw: Math.PI } });
    }

    /* Your ships into berths of their size, the current one first. */
    var ships = (opts.ships || []).slice().sort(function (a, b) { return (b.current ? 1 : 0) - (a.current ? 1 : 0); });
    var free = bays ? [] : berthRooms.slice();
    var spawn = null;
    ships.forEach(function (s) {
      var want = sizeClass(s.size);
      var k = -1;
      for (var j = 0; j < free.length; j++) if (free[j].size === want) { k = j; break; }
      if (k < 0) return;
      var br = free.splice(k, 1)[0];
      br.ship = s;
      /* In her hangar there is no hatch to use: her ramp is the way
       * aboard, walked. The item marks its foot (silent - nothing to press)
       * and that is where you stand on the deck by default. */
      if (br.hangar && hangar && s.current) {
        var ft = hangar.foot;
        item('mine', ft.x, ft.z, 'Your ship  -  ' + (s.name || 'ship'), { ship: s, berth: br.id, silent: true });
        var away = br.side < 0 ? 1 : -1;
        spawn = { x: ft.x + away * 1.6, z: ft.z, yaw: away > 0 ? Math.PI / 2 : -Math.PI / 2 };
        return;
      }
      /* The hatch is on the berth's outer wall, opposite its door. */
      var hx = br.side < 0 ? br.x0 + 0.9 : br.x1 - 0.9;
      item(s.current ? 'mine' : 'fleet', hx, (br.z0 + br.z1) / 2,
           (s.current ? 'Your ship' : 'Board') + '  ·  ' + (s.name || 'ship'), { ship: s, berth: br.id });
      if (s.current) spawn = { x: hx + (br.side < 0 ? 1.4 : -1.4), z: (br.z0 + br.z1) / 2,
                               yaw: br.side < 0 ? Math.PI / 2 : -Math.PI / 2 };
    });
    /* AND EVERYBODY ELSE'S (2026-10-28), for boarding. `opts.others` are the
     * ships moored here now ({ name, size, route }) in the order the port's
     * timetable gives them; each takes a free berth of its size after yours,
     * and its hatch is the way aboard her. A ship with no berth of her size
     * left is still in port — her crew still drink in the bar — she just
     * has no hatch on this deck. */
    (opts.others || []).slice(0, 6).forEach(function (o) {
      var want = sizeClass(o.size);
      var k = -1;
      for (var j = 0; j < free.length; j++) if (free[j].size === want) { k = j; break; }
      if (k < 0) return;
      var br = free.splice(k, 1)[0];
      br.other = o;
      var hx = br.side < 0 ? br.x0 + 0.9 : br.x1 - 0.9;
      item('other', hx, (br.z0 + br.z1) / 2, 'Board  ·  ' + (o.name || 'ship'), { other: o, berth: br.id });
    });
    if (!spawn) spawn = SW ? { x: (spine.x0 + spine.x1) / 2, z: spine.z0 + 3, yaw: 0 } : { x: 0, z: -6, yaw: 0 };

    var plan = { portId: portId, rooms: rooms, doors: doors, items: items, spawn: spawn, boards: boards };
    if (hangar) plan.hangar = hangar;
    if (SW) { plan.shape = opts.shape; plan.backX = back.ox; if (opts.view) SW.windows(plan); }
    if (bays) { plan.bays = berthRooms; plan.lobby = lobby; plan.mineAt = mineAt; }
    /* Whose port it is (generate.js stampLiveries: civ, navy or syn, and
     * pir should one ever fly it): the walls' colours here, and the whole
     * of the dressing's style. */
    plan.livery = opts.livery || 'civ';
    /* What is in the rooms (dressing.js): furniture, fittings, neon, and
     * the ads - for the bar, and for the outfitters (the yard counter, or
     * opts.outfitter: the nearest port in the system that has one). Its
     * own seeded stream, so this changes nothing above. */
    if (global.Dressing && global.Dressing.apply) global.Dressing.apply(plan, opts.seed || '', { livery: plan.livery, outfitter: opts.outfitter || null });
    placeTradeTerminal(plan, opts.seed || '');
    backRooms(plan, opts.seed || '', cargo, conc, back);
    /* WHO IS IN, LAST - after the dressing, as the trade terminal is, and
     * for the same reason: a berth's crates and lamps must not move
     * because somebody berthed in it. Everything setBerth writes is inside
     * the painted stand, which the dressing keeps clear for whoever comes. */
    if (bays) occupyBays(plan, opts);
    return plan;
  }

  /* ---- BEHIND THE SHOPS (2026-12-24) ----------------------------------------
   *
   * Astra's design: stations have more to walk through, so that going aboard
   * one to sabotage it can be a mission of its own. The first places are a
   * reactor hall (fission, as every station runs on) and a data center,
   * where the administration console keeps track of the ships coming and
   * going, the markets, the harbour master and the staff.
   *
   * So, off the cargo hall and the concourse, at every station that has
   * them (a sea platform's hub and a rock's quarters are laid out on their
   * own, and have none of this yet):
   *
   *   cargo hall --- service way --- concourse     a loop, with a public
   *                   |        |                   door at each end of it
   *             data center   reactor hall
   *                   |________|
   *                   the cable crawl              crouched, and the only
   *                                                way between the two that
   *                                                is not the service way
   *
   * Each of the two rooms has ONE console that runs it (`reactorctl` and
   * `admin`): the thing a mission is about, where Renegade put a master
   * terminal in every building. Nothing can be broken yet; they are read.
   * And every room has two ways out, because a room with one is a trap and
   * not a place to be chased out of.
   *
   * AFTER THE DRESSING AND THE TRADE TERMINAL, and it draws nothing from
   * any stream they use: the public deck is, plate for plate, the one it
   * was, but for the two new doorways in its walls. Those are 2.1 m high
   * because the Syndicate's gold line runs round every room at 2.2 m
   * (dressing.js factionDetail) and was laid before there was a door to
   * stop at. Where they are is measured, not rolled: the stretch of the
   * cargo hall's east wall that the containers keep clear of for the
   * freight office, and the gap between the yard counter and the market
   * desk. test/backrooms.test.js walks through both at 60 ports.
   *
   * The crawl is `low` (LOW PLACES, above). People on the deck do not
   * crouch, so nobody follows you in: npc.js roomRoute leaves a low door
   * out of every route. */
  var SERVICE_W = 2.8, SERVICE_H = 3.0, SERVICE_DOOR_H = 2.1;
  var CRAWL_W = 1.3, CRAWL_H = 1.4, CRAWL_HATCH_H = 1.2;
  function backRooms(plan, seed, cargo, conc, at) {
    var added = [];
    function room(id, kind, x0, x1, z0, z1, h, label, extra) {
      var r = { id: id, kind: kind, x0: x0, x1: x1, z0: z0, z1: z1, y0: 0, y1: h, label: label, back: true };
      for (var k in (extra || {})) r[k] = extra[k];
      plan.rooms.push(r); added.push(r);
      return r;
    }
    function door(a, b, axis, at, along, w, h, low) {
      var d = { a: a.id, b: b.id, axis: axis, w: w, h: h, at: at, back: true };
      if (axis === 'z') { d.x0 = along - w / 2; d.x1 = along + w / 2; d.z0 = at - 0.8; d.z1 = at + 0.8; }
      else { d.z0 = along - w / 2; d.z1 = along + w / 2; d.x0 = at - 0.8; d.x1 = at + 0.8; }
      /* A low hatch keeps you down for as long as you are within a body of
       * its wall (lowAt), or letting go of the key in the last of it left
       * you standing where only a crouched walker may. No further out than
       * that: an upright walker comes no nearer than RADIUS, and must be
       * stopped there and told, not ducked for. */
      if (low) { d.low = true; d.wall = [at - RADIUS, at + RADIUS]; }
      plan.doors.push(d);
      return d;
    }
    function item(kind, x, z, label, counter) {
      plan.items.push({ kind: kind, x: x, z: z, label: label, counter: counter });
    }
    /* `at` (stationwalks.js): where the block stands on a deck of another
     * shape, `ox` its middle line, and the room its far door opens on - the
     * concourse here, a corridor there. */
    at = at || { ox: 0, X: cargo.x1, S: cargo.z0, H: conc.z1, out: conc };
    var X = at.X, S = at.S, H = at.H, ox = at.ox, aside = at.out !== conc;            // the hall's east wall, its south end; the concourse's north wall
    var ex = X + 12.4, e1 = ex + SERVICE_W;                  // the long leg, outside the crew hall
    /* The service way, in three legs round the back of the crew hall. */
    var a = room('service', 'service', X, e1, S + 8, S + 8 + SERVICE_W, SERVICE_H, 'Service way');
    var b = room('service-e', 'service', ex, e1, a.z1, H, SERVICE_H, 'Service way');
    var c = room('service-n', 'service', aside ? at.out.x1 : ox - 1.4, e1, H, H + SERVICE_W, SERVICE_H, 'Service way');
    door(cargo, a, 'x', X, S + 8 + SERVICE_W / 2, 1.8, SERVICE_DOOR_H).word = 'SERVICE';
    door(a, b, 'z', a.z1, (ex + e1) / 2, SERVICE_W - 0.4, 2.6);
    door(b, c, 'z', H, (ex + e1) / 2, SERVICE_W - 0.4, 2.6);
    (aside ? door(at.out, c, 'x', at.out.x1, H + SERVICE_W / 2, 1.8, SERVICE_DOOR_H) : door(conc, c, 'z', H, ox + 0.4, 1.6, SERVICE_DOOR_H)).word = 'SERVICE';
    /* The reactor hall: the core in a flooded well in the middle of the floor. The
     * well is on the floor's own 2 m tiles (roomQuads leaves them out). */
    var rx = room('reactorhall', 'reactorhall', ox + 4, ox + 22, c.z1, c.z1 + 16, 10, 'Reactor hall',
                  { pit: [ox + 8, c.z1 + 4, ox + 16, c.z1 + 12] });
    door(c, rx, 'z', c.z1, Math.max(ox + 7, c.x0 + 1.5), 2.4, 2.5);
    /* The data center, off the long leg. */
    var dz = H - 16;
    var dc = room('datacenter', 'datacenter', e1, e1 + 12, dz, dz + 14, 4.4, 'Data center');
    door(b, dc, 'x', e1, dz + 3.6, 1.8, 2.2);
    /* The cable crawl between them. */
    var cx = e1 + 2.4, cz = c.z1 + 4.2;
    var d1 = room('crawl-n', 'crawl', cx, cx + CRAWL_W, dc.z1, cz + CRAWL_W, CRAWL_H, 'Cable crawl', { low: true });
    var d2 = room('crawl-w', 'crawl', rx.x1, cx, cz, cz + CRAWL_W, CRAWL_H, 'Cable crawl', { low: true });
    door(dc, d1, 'z', dc.z1, cx + CRAWL_W / 2, 1.1, CRAWL_HATCH_H, true);
    door(d2, d1, 'x', cx, cz + CRAWL_W / 2, CRAWL_W, CRAWL_H, true);
    door(rx, d2, 'x', rx.x1, cz + CRAWL_W / 2, 1.1, CRAWL_HATCH_H, true);
    /* The two consoles, each with its back to what it runs. */
    item('reactorctl', ox + 12, rx.z0 + 2.3, 'Reactor control console', [ox + 10.4, rx.z0 + 2.7, ox + 13.6, rx.z0 + 3.5]);
    item('admin', e1 + 6, dz + 5.8, 'Station administration console', [e1 + 4.2, dz + 6.2, e1 + 7.8, dz + 7.0]);
    /* The traffic control board: the concourse's timetable again, where the
     * people who keep it read it (dressing.js infoBoards, main.js
     * drawInfoBoards write whatever board the plan hangs). */
    (plan.boards = plan.boards || []).push({ id: 'traffic', room: dc.id, x0: e1 + 2, x1: e1 + 10.4, y0: 1.5, y1: 3.8, z: dz + 0.16 });
    if (global.Dressing && global.Dressing.applyBack) global.Dressing.applyBack(plan, seed, added);
  }

  /* ---- A SEA PLATFORM'S DECK (2026-11-02) ----------------------------------
   *
   * Astra: "pads that have protected domes ... and a central bar, connected
   * by covered tubes." So the walk is: down her ramp onto the pad under
   * the dome (the hangar), out of the dome's door into the covered tube,
   * along the tube - its real length, opts.sea.tube metres - into the hub,
   * and the hub is the bar, the concourse with the market desk and the
   * crew hall, and the freight office. Then back the same way.
   *
   * `opts.sea`: { tube: m, dome: m (your dome's radius), pads: [{ k,
   * large, mine }] }. Your pad's tube runs along x into the hub's west
   * wall, so placeShip's hangar (which opens on x) is the dome room.
   *
   * WHAT IS NOT LITERAL, said plainly: the deck plan is axis-aligned
   * boxes (the walker's collision is exact for nothing else), so the other
   * pads' tubes leave the hub as stubs on its walls, each ending in the
   * hatch at the far end of that tube - a ship moored on that pad is
   * boarded there - rather than running out at forty-five degrees for
   * 120 m to a dome of their own. Your own tube and dome are the real
   * length and size.
   *
   * No draws from any stream another plan uses: its own stream, keyed
   * apart from the station layout's. */
  var SEA_TUBE_W = 4;          // m: the walkway inside a 9 m tube, floor to the curve
  function seaLayout(portId, opts) {
    var sea = opts.sea, rooms = [], doors = [], items = [];
    function room(id, kind, x0, x1, z0, z1, h, label) {
      var r = { id: id, kind: kind, x0: x0, x1: x1, z0: z0, z1: z1, y0: 0, y1: h, label: label || '' };
      rooms.push(r);
      return r;
    }
    function door(a, b, axis, at, along, w, h) {
      var d = { a: a.id, b: b.id, axis: axis, w: w || DOOR_W, h: h || DOOR_H };
      if (axis === 'z') { d.x0 = along - d.w / 2; d.x1 = along + d.w / 2; d.z0 = at - 0.8; d.z1 = at + 0.8; d.at = at; }
      else { d.z0 = along - d.w / 2; d.z1 = along + d.w / 2; d.x0 = at - 0.8; d.x1 = at + 0.8; d.at = at; }
      doors.push(d);
      return d;
    }
    function item(kind, x, zz, label, extra) {
      var it = { kind: kind, x: x, z: zz, label: label };
      for (var k in (extra || {})) it[k] = extra[k];
      items.push(it);
      return it;
    }
    var TUBE_W = SEA_TUBE_W, TUBE_H = 3.2, tubeLen = Math.max(20, sea.tube || 120);
    /* THE HUB: the concourse in the middle, the bar off its north wall,
     * the crew hall beside it. */
    var cw = 28, cd = 22;
    var conc = room('concourse', 'concourse', -cw / 2, cw / 2, 0, cd, 6, 'Concourse  ·  hub');
    var bar = room('bar', 'bar', -cw / 2 + 1, 0, cd, cd + 12, 3.6, 'The bar');
    door(conc, bar, 'z', cd, -cw / 4, 2.4, DOOR_H);
    var hall = room('crewhall', 'crewhall', 2, cw / 2 - 1, cd, cd + 10, 3.4, 'Crew hall');
    door(conc, hall, 'z', cd, cw / 4, 2.0, DOOR_H);
    item('bar', -cw / 4, cd + 9.4, 'The bar', { counter: [-cw / 4 - 4, cd + 10, -cw / 4 + 4, cd + 10.7],
                                                post: { x: -cw / 4, z: cd + 11.3, yaw: 0 } });
    item('crew', cw / 4 + 1, cd + 8.8, 'Crew hall board', { counter: [cw / 4 - 2, cd + 9.4, cw / 4 + 4, cd + 10] });
    item('market', 6, 1.2, 'Market desk', { counter: [3, 0, 9, 1.4] });
    if (opts.yard) item('yard', -6, 1.2, 'Shipyard counter', { counter: [-9, 0, -3, 1.4] });
    item('freight', cw / 2 - 1.6, cd / 2, 'Freight office', { counter: [cw / 2 - 1.0, cd / 2 - 2, cw / 2, cd / 2 + 2] });

    /* YOUR TUBE, west out of the hub, and your dome at the end of it. */
    var tz = cd / 2;
    var tube = room('tube', 'tube', -cw / 2 - tubeLen, -cw / 2, tz - TUBE_W / 2, tz + TUBE_W / 2, TUBE_H,
                    'Covered tube  ·  to your pad');
    door(tube, conc, 'x', -cw / 2, tz, TUBE_W - 0.4, TUBE_H - 0.2);
    var hs = null;
    (opts.ships || []).forEach(function (s) { if (s.current) hs = s; });
    var domeR = sea.dome || 50;
    var dim = (hs && hs.hangar) ? hangarDims(hs.hangar) : { w: 30, d: 30, h: 14 };
    /* The dome's floor is a circle; the room is the square inside it, at
     * least as big as her hangar wants and no bigger than the dome. */
    var inside = domeR * 1.41;
    dim = { w: Math.min(inside, Math.max(dim.w, 24)), d: Math.min(inside, Math.max(dim.d, 24)), h: Math.max(dim.h, 12) };
    /* THE DECK PLAN STANDS WHERE THE RIG IS (2026-11-02, the see-through
     * tube). Astra: "the walking view can show it through windows though"
     * - and through a window the world has to be the right world: the sea,
     * the other domes, the hub, from where the pane really is. So the plan
     * is laid on the rig, not merely the right size for it. The pad's
     * centre is where she stands (Gen.tableBerthOffset), and the tube runs
     * from the drum, 0.98 of the dome's radius out from it, to the hub
     * (render.js seaPlatformMesh draws it there). So the tube ends at the
     * drum; the pad room is still the square inside the dome, centred on
     * her (by her own origin, not her hull box: `origin`, main.js
     * hangarSpec), and a short passage through the drum's doorway joins
     * the two - 0.98 R from her centre to the tube, less the square's half.
     * She faces the door, nose to the hub, the way the berth faces her
     * (`noseIn`). */
    var gap = Math.max(1, domeR * 0.98 - dim.w / 2);
    var vest = room('domedoor', 'corridor', tube.x0 - gap, tube.x0, tz - 1.6, tz + 1.6, TUBE_H,
                    'Through the drum  ·  to the pad');
    door(tube, vest, 'x', tube.x0, tz, 3.2, TUBE_H - 0.2);
    var x1 = vest.x0, br = room('berth0', 'berth', x1 - dim.w, x1, tz - dim.d / 2, tz + dim.d / 2, dim.h,
                                'Pad ' + ((sea.mine || 0) + 1) + (sea.open ? '  ·  under the open dome' : '  ·  under the dome'));
    br.size = hs ? sizeClass(hs.size) : 'M'; br.side = -1; br.index = 0; br.dome = true; br.noseIn = true;
    door(vest, br, 'x', x1, tz, 3.2, TUBE_H - 0.2);
    /* Only your own tube is glazed. The stubs stand for tubes the rig runs
     * out at forty-five degrees (see above); where they are drawn they are
     * inside the hub's block, so glass in them would look out at the inside
     * of a wall. */
    tube.glazed = true;
    var hangar = null, spawn = null;
    if (hs && hs.hangar) {
      hangar = placeShip(br, hs.hangar);
      br.ship = hs;
      var ft = hangar.foot;
      item('mine', ft.x, ft.z, 'Your ship  -  ' + (hs.name || 'ship'), { ship: hs, berth: br.id, silent: true });
      spawn = { x: ft.x + 1.6, z: ft.z, yaw: Math.PI / 2 };
    } else if (hs) {
      var hx = br.x0 + 0.9;
      br.ship = hs;
      item('mine', hx, tz, 'Your ship  ·  ' + (hs.name || 'ship'), { ship: hs, berth: br.id });
      spawn = { x: hx + 1.4, z: tz, yaw: Math.PI / 2 };
    }

    /* THE PAD SHUTTLE (2026-12-29). Astra: "give all seaport terminals a
     * transit system that can drop the player back off at their ship."
     * A stop in the concourse beside your tube's door, and one inside your
     * dome beside its door: E at either and the car runs the tube with
     * you in it - out by your ramp, where you stepped off her (`spawn`,
     * which seaplatform.test holds standable for every hull), or in the
     * concourse. Both ways, because a ride that only goes one way is a
     * door that only opens from one side.
     *
     * It is the station's berth lift over again (kind `padshuttle`, drawn
     * by liftQuads, ridden by main.js startPadShuttle in the dark the
     * same way), so there is nothing new to learn and no new key. It rides
     * to YOUR pad whichever that is, the far large ones included: the
     * plan is laid from your pad (sea.mine), so the stop cannot send you
     * to somebody else's. `run` is how far the car goes, in metres, for
     * the ride's length. Only where you have a ship here to ride to. */
    if (spawn && hs) {
      var run = tubeLen + gap + dim.w / 2, padNo = (sea.mine || 0) + 1;
      var hubAt = { x: -cw / 2 + 2.2, z: tz + 3.6, yaw: Math.PI / 2 };
      var padAt = { x: spawn.x, z: spawn.z, yaw: spawn.yaw };
      item('padshuttle', -cw / 2 + 0.7, tz + 3.6, '\u25BC  Pad shuttle  \u00B7  to your ship, pad ' + padNo,
           { lift: 'pad', wall: 'x0', run: run, arrive: padAt });
      item('padshuttle', br.x1 - 0.7, tz + 3.6, '\u25B2  Pad shuttle  \u00B7  to the hub',
           { lift: 'hub', wall: 'x1', run: run, arrive: hubAt });
    }

    /* THE OTHER PADS' TUBES, as stubs on the hub's walls with the hatch at
     * the far end - see above. Ships moored here are put at them in order. */
    var others = (sea.pads || []).filter(function (p) { return !p.mine; });
    var slots = [];
    [-cw / 2 + 4, 0, cw / 2 - 4].forEach(function (x) { slots.push({ wall: 'S', at: x }); });
    [cd * 0.25, cd * 0.75].forEach(function (z) { slots.push({ wall: 'E', at: z }); });
    [cd * 0.12, cd * 0.88].forEach(function (z) { slots.push({ wall: 'W', at: z }); });
    var STUB = 10, oth = (opts.others || []).slice();
    others.slice(0, slots.length).forEach(function (p, i) {
      var sl = slots[i], r, hxS, hzS, faceIn;
      var label = 'Tube to pad ' + (p.k + 1) + (p.large ? '  ·  large' : '');
      if (sl.wall === 'S') {
        r = room('tube' + p.k, 'tube', sl.at - TUBE_W / 2, sl.at + TUBE_W / 2, -STUB, 0, TUBE_H, label);
        door(r, conc, 'z', 0, sl.at, TUBE_W - 0.4, TUBE_H - 0.2);
        hxS = sl.at; hzS = -STUB + 0.9; faceIn = Math.PI;
      } else if (sl.wall === 'E') {
        r = room('tube' + p.k, 'tube', cw / 2, cw / 2 + STUB, sl.at - TUBE_W / 2, sl.at + TUBE_W / 2, TUBE_H, label);
        door(conc, r, 'x', cw / 2, sl.at, TUBE_W - 0.4, TUBE_H - 0.2);
        hxS = cw / 2 + STUB - 0.9; hzS = sl.at; faceIn = Math.PI / 2;
      } else {
        r = room('tube' + p.k, 'tube', -cw / 2 - STUB, -cw / 2, sl.at - TUBE_W / 2, sl.at + TUBE_W / 2, TUBE_H, label);
        door(r, conc, 'x', -cw / 2, sl.at, TUBE_W - 0.4, TUBE_H - 0.2);
        hxS = -cw / 2 - STUB + 0.9; hzS = sl.at; faceIn = -Math.PI / 2;
      }
      r.side = sl.wall === 'E' ? 1 : -1; r.pad = p.k;
      /* Somebody's ship on that pad, if the timetable has one there. */
      var o = null;
      for (var j = 0; j < oth.length; j++) if (oth[j].pad === p.k) { o = oth.splice(j, 1)[0]; break; }
      if (o) item('other', hxS, hzS, 'Board  ·  ' + (o.name || 'ship') + '  (pad ' + (p.k + 1) + ')', { other: o, berth: r.id });
      else item('padhatch', hxS, hzS, 'Pad ' + (p.k + 1) + '  ·  nobody berthed', { silent: true, faceIn: faceIn });
    });
    if (!spawn) spawn = { x: -cw / 2 - 4, z: tz, yaw: Math.PI / 2 };

    var plan = { portId: portId, rooms: rooms, doors: doors, items: items, spawn: spawn, sea: true };
    if (hangar) plan.hangar = hangar;
    plan.livery = opts.livery || 'civ';
    if (global.Dressing && global.Dressing.apply) global.Dressing.apply(plan, opts.seed || '', { livery: plan.livery, outfitter: opts.outfitter || null });
    placeTradeTerminal(plan, opts.seed || '');
    return plan;
  }

  /* ---- THE QUARTERS UNDER A ROCK'S PAD (2026-12-13) -----------------------
   *
   * Astra: the port on a rock is "mostly for just mining crew to habitate in
   * out of the radiation of deep space". So it is not a station with the
   * shops shut: five small rooms cut in rock, off one common room, with a
   * bunk for everybody who lives there. No concourse, no berths (the ship is
   * up top on the pad), nothing for sale.
   *
   * The elevator is the way in and out, where a station has its hatch.
   * `opts.people` is how many live here; the bunk room is as long as it has
   * to be. No draws: a place this size is laid out, not rolled.
   *
   * Furnished here and not in dressing.js, whose rooms are public ones -
   * adverts, hiring boards, a barman's bottles. */
  function rockLayout(portId, opts) {
    opts = opts || {};
    var rooms = [], doors = [], items = [], posts = [], q = {};
    function room(id, x0, x1, z0, z1, h, label) {
      var r = { id: id, kind: id === 'lift' ? 'rocklift' : 'quarters', x0: x0, x1: x1, z0: z0, z1: z1, y0: 0, y1: h, label: label };
      rooms.push(r); q[id] = [];
      return r;
    }
    function door(a, b, axis, at, along, w, h) {
      var d = { a: a.id, b: b.id, axis: axis, w: w, h: h || 2.2 };
      if (axis === 'z') { d.x0 = along - w / 2; d.x1 = along + w / 2; d.z0 = at - 0.8; d.z1 = at + 0.8; d.at = at; }
      else { d.z0 = along - w / 2; d.z1 = along + w / 2; d.x0 = at - 0.8; d.x1 = at + 0.8; d.at = at; }
      doors.push(d);
    }
    function use(kind, x, z, label) { items.push({ kind: kind, x: x, z: z, label: label }); }
    /* Something standing in the room: a box you walk round. */
    function thing(r, b, y0, y1, col, walkable) {
      boxQuads(b, y0, y1, col, q[r.id]);
      if (!walkable) items.push({ kind: 'prop', prop: true, silent: true, counter: b, x: (b[0] + b[2]) / 2, z: (b[1] + b[3]) / 2, label: '' });
    }
    function lamp(r, x, y, z, w, d, col) { q[r.id].push({ pts: [[x - w, y, z - d], [x + w, y, z - d], [x + w, y, z + d], [x - w, y, z + d]], col: col, lit: true }); }

    var people = Math.max(0, opts.people || 0), bunks = Math.max(4, people + people % 2), stacks = bunks / 2;
    var lift = room('lift', -2, 2, 0, 4, 2.9, 'Elevator');
    var com = room('commons', -5, 5, 4, 14, 3.2, 'Commons');
    var bk = room('bunks', -12, -5, 5, 5 + Math.max(7, 1.4 + Math.ceil(stacks / 2) * 2.5), 2.7, 'Bunks');
    var st = room('stores', 5, 12, 4.5, 9, 2.9, 'Stores');
    var ws = room('workshop', 5, 13, 9, 14, 3.2, 'Workshop');
    door(lift, com, 'z', 4, 0, 2.4);
    door(bk, com, 'x', -5, 7, 1.6);
    door(com, st, 'x', 5, 6.8, 1.6);
    door(com, ws, 'x', 5, 11.6, 1.8);

    /* The car: yellow sills, and its control by the door. */
    thing(lift, [-1.95, 0.05, -1.75, 3.2], 0, 1.0, '#5a6068');
    thing(lift, [1.75, 0.05, 1.95, 3.2], 0, 1.0, '#5a6068');
    lamp(lift, 0, 0.012, 3.75, 1.2, 0.12, '#d9a521');
    use('rocklift', 0, 0.5, '\u25B2  Elevator  -  up to the pad');

    /* The commons: a long table and its benches, a galley along the far
     * wall, and the one warm light in the place. */
    /* A top and its legs, drawn; the box you walk round is the whole of it. */
    function table(r, b, y, col, leg) {
      items.push({ kind: 'prop', prop: true, silent: true, counter: b, x: (b[0] + b[2]) / 2, z: (b[1] + b[3]) / 2, label: '' });
      boxQuads(b, y - 0.06, y, col, q[r.id]);
      [[b[0] + 0.06, b[1] + 0.1], [b[2] - 0.14, b[1] + 0.1], [b[0] + 0.06, b[3] - 0.18], [b[2] - 0.14, b[3] - 0.18]].forEach(function (c) {
        boxQuads([c[0], c[1], c[0] + 0.08, c[1] + 0.08], 0, y - 0.06, leg, q[r.id]);
      });
    }
    com.noStrip = true;                                  // lit by its own lamps, not a strip down the middle of them
    table(com, [-1.0, 7.4, 1.0, 10.6], 0.76, '#b98a58', '#59616a');
    table(com, [-1.75, 7.6, -1.35, 10.4], 0.45, '#9a7248', '#59616a');
    table(com, [1.35, 7.6, 1.75, 10.4], 0.45, '#9a7248', '#59616a');
    [[-0.5, 8.1, '#d9d2c4'], [0.45, 8.7, '#7fb0a6'], [-0.35, 9.6, '#c9693f'], [0.5, 10.0, '#d9d2c4']].forEach(function (c) {   // four mugs left out
      boxQuads([c[0] - 0.05, c[1] - 0.05, c[0] + 0.05, c[1] + 0.05], 0.76, 0.87, c[2], q.commons);
    });
    thing(com, [-4.2, 13.2, 1.6, 13.95], 0, 0.92, '#c9cdd0');
    thing(com, [-4.25, 13.15, 1.65, 13.95], 0.92, 0.96, '#6c747c', true);
    thing(com, [-4.2, 13.55, 1.6, 13.95], 1.6, 2.3, '#d8a53a', true);
    thing(com, [-3.6, 13.35, -2.9, 13.8], 0.96, 1.3, '#3b434b', true);                        // the kettle's end of it
    q.commons.push({ pts: [[-3.5, 1.05, 13.34], [-3.0, 1.05, 13.34], [-3.0, 1.2, 13.34], [-3.5, 1.2, 13.34]], col: '#ff9f5a', lit: true });
    thing(com, [2.4, 13.1, 4.2, 13.95], 0, 2.0, '#8b929a');
    [7.0, 9.0, 11.0].forEach(function (z) {
      boxQuads([-0.45, z - 0.45, 0.45, z + 0.45], 2.55, 2.75, '#d8a53a', q.commons);
      boxQuads([-0.02, z - 0.02, 0.02, z + 0.02], 2.75, 3.2, '#3b434b', q.commons);
      lamp(com, 0, 2.545, z, 0.4, 0.4, '#ffe9c0');
    });
    use('rockcrew', -4.3, 9.6, 'Who lives here');
    thing(com, [-4.95, 8.9, -4.86, 10.3], 1.05, 2.05, '#59616a', true);
    thing(com, [-4.87, 9.0, -4.84, 10.2], 1.15, 1.95, '#3f7a6c', true);
    /* A card for everybody who lives here, pinned in rows. */
    for (var pc = 0; pc < Math.min(8, people); pc++) {
      var cz = 9.12 + (pc % 4) * 0.27, cy = pc < 4 ? 1.6 : 1.22;
      q.commons.push({ pts: [[-4.83, cy, cz], [-4.83, cy, cz + 0.2], [-4.83, cy + 0.28, cz + 0.2], [-4.83, cy + 0.28, cz]], col: '#efe7d4' });
    }
    posts.push({ x: -2.4, z: 8.4, yaw: Math.PI / 2 }, { x: 2.4, z: 9.8, yaw: -Math.PI / 2 }, { x: -1.4, z: 12.5, yaw: 0, working: true }, { x: 3.4, z: 6.0, yaw: Math.PI });

    /* Bunks, two high, down both sides of the room. */
    for (var i = 0; i < stacks; i++) {
      var west = i % 2 === 0, z0 = bk.z0 + 0.7 + Math.floor(i / 2) * 2.5, b = west ? [bk.x0 + 0.1, z0, bk.x0 + 1.15, z0 + 2.1] : [bk.x1 - 1.15, z0 + 2.2, bk.x1 - 0.1, z0 + 4.3];
      if (!west && b[3] > bk.z1 - 0.1) { b[1] = bk.z1 - 2.2; b[3] = bk.z1 - 0.1; }
      thing(bk, b, 0.3, 0.5, '#4b5560');
      boxQuads([b[0] + 0.05, b[1] + 0.05, b[2] - 0.05, b[3] - 0.05], 0.5, 0.62, '#7d8b6a', q.bunks);
      boxQuads(b, 1.5, 1.58, '#4b5560', q.bunks);
      boxQuads([b[0] + 0.05, b[1] + 0.05, b[2] - 0.05, b[3] - 0.05], 1.58, 1.7, '#6a7b8d', q.bunks);
      [[b[0], b[1]], [b[2] - 0.07, b[1]], [b[0], b[3] - 0.07], [b[2] - 0.07, b[3] - 0.07]].forEach(function (c) { boxQuads([c[0], c[1], c[0] + 0.07, c[1] + 0.07], 0, 2.1, '#3b434b', q.bunks); });
    }
    posts.push({ x: -8.5, z: 8.6, yaw: 0.4 }, { x: -9.3, z: 6.4, yaw: 2.2 });

    /* Stores: racks with the crates on them, and the book. */
    thing(st, [6.4, 8.2, 11.6, 8.9], 0, 0.12, '#5a6068');
    [6.5, 7.9, 9.3, 10.6].forEach(function (x, k) { thing(st, [x, 8.25, x + 1.0, 8.9], 0.12, 1.0 + (k % 2) * 0.45, ['#b07b35', '#6d7f52', '#8a8f95', '#b07b35'][k]); });
    thing(st, [11.2, 4.7, 11.9, 7.6], 0, 1.7, '#6d7f52');
    use('rockstores', 8.6, 4.9, 'The outpost\'s books');
    thing(st, [7.9, 4.55, 9.3, 4.95], 0, 1.05, '#59616a');
    posts.push({ x: 7.2, z: 6.4, yaw: 0.9 });

    /* The workshop: a bench with a lit board over it, and a drill head on
     * the floor somebody is always mending. */
    table(ws, [7.4, 13.2, 12.6, 13.95], 0.95, '#a8835a', '#59616a');
    thing(ws, [7.6, 13.85, 12.4, 13.95], 1.2, 2.3, '#59616a', true);
    /* Tools hung on it, and one small screen. */
    [[7.9, 1.45, 0.12, 0.6], [8.25, 1.6, 0.3, 0.16], [8.8, 1.4, 0.1, 0.7], [9.15, 1.5, 0.24, 0.3], [9.65, 1.4, 0.08, 0.66], [9.95, 1.7, 0.36, 0.12]].forEach(function (t, k) {
      boxQuads([t[0], 13.8, t[0] + t[2], 13.85], t[1], t[1] + t[3], ['#d8a53a', '#c9cdd0', '#b5543a', '#c9cdd0', '#d8a53a', '#3b434b'][k], q.workshop);
    });
    boxQuads([11.0, 13.7, 12.1, 13.85], 1.35, 2.05, '#2b3138', q.workshop);
    q.workshop.push({ pts: [[11.08, 1.43, 13.69], [12.02, 1.43, 13.69], [12.02, 1.97, 13.69], [11.08, 1.97, 13.69]], col: '#2f6f64' });
    [0.1, 0.22, 0.34].forEach(function (d, k) { q.workshop.push({ pts: [[11.16, 1.5 + d, 13.68], [11.6 + k * 0.12, 1.5 + d, 13.68], [11.6 + k * 0.12, 1.54 + d, 13.68], [11.16, 1.54 + d, 13.68]], col: '#7fffd8', lit: true }); });
    thing(ws, [10.6, 9.8, 12.2, 11.2], 0, 0.8, '#d8a53a');
    thing(ws, [11.0, 10.1, 11.8, 10.9], 0.8, 1.3, '#8a9198', true);
    posts.push({ x: 8.6, z: 12.6, yaw: 0, working: true }, { x: 11.2, z: 12.4, yaw: 0, working: true }, { x: 9.9, z: 10.6, yaw: Math.PI / 2, working: true });

    return { portId: portId, rooms: rooms, doors: doors, items: items, spawn: { x: 0, z: 1.6, yaw: 0 }, habitat: true,
             livery: 'civ', dress: q, seats: [], posts: posts, bunks: bunks };
  }

  /* ---- THE PUBLIC TRADE TERMINAL (2026-11-03) ------------------------------
   * Astra: "This screen will also be reachable by walking out of your ship
   * and onto a station in order to read it off a public computer terminal."
   *
   * A pedestal on the concourse floor with a screen on it. Walk up, E, and
   * it opens the trade analyser's screen for THIS port (tradeanalyser.js,
   * via 'terminal') with no fitting needed.
   *
   * PLACED LAST, after the dressing, and on purpose. Put in the plan before
   * Dressing.apply, it would have been one more item for blockedNear to
   * steer round, the concourse dresser would have dropped a bench or a
   * crate stack near it, and every later draw from that room's stream would
   * have landed somewhere else — every concourse in the galaxy re-dressed
   * for one pedestal. Afterwards, the dressing is exactly what it was and
   * the terminal takes a spot the dressing left clear.
   *
   * THE SPOT: every point of a half-metre grid on the concourse floor that
   * is two metres off the walls, clear of every counter and prop by a body
   * and a bit, clear of the doorways by enough to walk past, and has a
   * three metres of open floor in front of it to read from. Then one of
   * those, picked by its OWN stream (`tradeterm|seed|port`), so no other
   * draw anywhere moves. The screen faces the door you come in by. A concourse with nowhere clear gets no terminal (none has
   * so far: see tradeanalyser.test.js, which walks to it on every layout
   * it builds). */
  var TERM_HALF = [0.35, 0.3];   // m, the pedestal's half-footprint (along its face, deep)
  function placeTradeTerminal(plan, seed) {
    var room = null;
    for (var r = 0; r < plan.rooms.length; r++) if (plan.rooms[r].kind === 'concourse') { room = plan.rooms[r]; break; }
    if (!room) return null;
    var cx = (room.x0 + room.x1) / 2, cz = (room.z0 + room.z1) / 2;
    /* The way in from your berth: the cargo hall's door on a station, your
     * tube's at a sea platform. */
    var kindOf = {};
    plan.rooms.forEach(function (rm) { kindOf[rm.id] = rm; });
    var entry = null;
    plan.doors.forEach(function (d) {
      if (entry || (d.a !== room.id && d.b !== room.id)) return;
      var other = kindOf[d.a === room.id ? d.b : d.a];
      if (other && (other.kind === 'cargohall' || (other.kind === 'tube' && other.id === 'tube'))) entry = d;
    });
    var cands = [];
    for (var x = room.x0 + 2; x <= room.x1 - 2 + 1e-9; x += 0.5) {
      for (var z = room.z0 + 2; z <= room.z1 - 2 + 1e-9; z += 0.5) {
        var clear = plan.items.every(function (it) {
          if (Math.hypot(it.x - x, it.z - z) < 1.8) return false;
          var c = it.counter;
          return !c || !(x > c[0] - 1.4 && x < c[2] + 1.4 && z > c[1] - 1.4 && z < c[3] + 1.4);
        }) && plan.doors.every(function (d) {
          return !(x > d.x0 - 2.5 && x < d.x1 + 2.5 && z > d.z0 - 2.5 && z < d.z1 + 2.5);
        }) && (plan.seats || []).every(function (st) { return Math.hypot(st.x - x, st.z - z) > 1.4; });
        if (!clear) continue;
        /* Facing the door you come in by, square to the walls, with three
         * metres of open floor in front of it — the first placement faced
         * the middle of the room and put the concourse kiosk squarely in
         * front of the screen, so from the doorway it could not be seen. */
        var fx = 0, fz = 0;
        if (entry) {
          if (entry.axis === 'z') fz = entry.at > z ? 1 : -1; else fx = entry.at > x ? 1 : -1;
        } else if (Math.abs(cx - x) > Math.abs(cz - z)) fx = cx > x ? 1 : -1; else fz = cz > z ? 1 : -1;
        if (!fx && !fz) fz = -1;
        var open = true;
        for (var ahead = 1.0; ahead <= 3.0 + 1e-9; ahead += 0.5) {
          if (!standable(plan, x + fx * ahead, z + fz * ahead)) { open = false; break; }
        }
        if (!open) continue;
        cands.push({ x: x, z: z, fx: fx, fz: fz });
      }
    }
    if (!cands.length) return null;
    var trng = stream('tradeterm|' + seed + '|' + plan.portId);
    var pick = trng.pick(cands);
    /* What its screen shows: two traces, an ask over a bid, seven points
     * each. Drawn from the same stream AFTER the pick, so the spot does not
     * depend on them, and nothing else does either. */
    var ask = [], bid = [], lvl = 0.55 + trng.next() * 0.2;
    for (var k = 0; k < 7; k++) {
      lvl = Math.max(0.35, Math.min(0.85, lvl + (trng.next() - 0.5) * 0.22));
      ask.push(lvl);
      bid.push(Math.max(0.08, lvl - 0.18 - trng.next() * 0.1));
    }
    var hw = pick.fx ? TERM_HALF[1] : TERM_HALF[0], hd = pick.fx ? TERM_HALF[0] : TERM_HALF[1];
    var it = { kind: 'tradeterm', term: true, x: pick.x, z: pick.z, label: 'Trade terminal',
               face: { x: pick.fx, z: pick.fz }, trace: { ask: ask, bid: bid },
               counter: [pick.x - hw, pick.z - hd, pick.x + hw, pick.z + hd] };
    plan.items.push(it);
    return it;
  }

  /* The pedestal, its screen tilted back toward whoever reads it, and a
   * lit header over it so it can be found from across the concourse —
   * the same cyan the market's own screen uses for "this is information". */
  function termQuads(it, out) {
    var c = it.counter, f = it.face;
    boxQuads(c, 0, 0.95, '#2b3138', out);
    /* Corners of the face: across is perpendicular to the facing. */
    var ax = f.z ? 1 : 0, az = f.x ? 1 : 0;
    var half = f.x ? (c[3] - c[1]) / 2 : (c[2] - c[0]) / 2;
    var fx = it.x + f.x * 0.12, fz = it.z + f.z * 0.12;
    var bx = it.x - f.x * 0.18, bz = it.z - f.z * 0.18;
    var P = function (ox, oz, s, y) { return [ox + ax * s, y, oz + az * s]; };
    /* The screen: low at the front, high at the back, dark glass lit from
     * inside — with what the analyser would show on it: a header strip and
     * two traces, the ask over the bid, in the screen's own two colours.
     * Everything on the glass stands a centimetre off it, along its normal
     * (the screen leans back 0.30 m over 0.42 m of rise), so nothing is
     * coplanar with anything else. */
    var nH = 0.814, nY = 0.581;
    var S = function (u, v, off) {
      return [fx + (bx - fx) * v + ax * u + f.x * nH * off, 1.0 + 0.42 * v + nY * off,
              fz + (bz - fz) * v + az * u + f.z * nH * off];
    };
    var rect = function (u0, v0, u1, v1, off, col, bias) {
      out.push({ pts: [S(u0, v0, off), S(u1, v0, off), S(u1, v1, off), S(u0, v1, off)], col: col, lit: true, bias: bias });
    };
    /* Its bezel a centimetre BEHIND the glass along that normal. It used
     * to lie in the glass's own plane, a little bigger, and on the GPU the
     * two fought: the bezel won the upper half of the screen. */
    out.push({ pts: [S(-half - 0.04, -0.12, -0.01), S(half + 0.04, -0.12, -0.01), S(half + 0.04, 1.12, -0.01), S(-half - 0.04, 1.12, -0.01)],
               col: '#1b2026', bias: 0.01 });
    rect(-half, 0, half, 1, 0, '#0b2a33', -0.02);
    rect(-half + 0.03, 0.82, half - 0.03, 0.93, 0.01, '#7dfaff', -0.03);
    /* A trace as thin strips between its points. */
    var tr = it.trace || { ask: [0.6, 0.62, 0.58, 0.64, 0.6, 0.66, 0.63], bid: [0.4, 0.42, 0.38, 0.44, 0.4, 0.46, 0.43] };
    var u0 = -half + 0.05, u1 = half - 0.05, vlo = 0.1, vhi = 0.74, th = 0.025;
    [[tr.ask, '#7dc8ff'], [tr.bid, '#ffc46b']].forEach(function (line) {
      var pts = line[0];
      for (var k = 0; k + 1 < pts.length; k++) {
        var ua = u0 + (u1 - u0) * k / (pts.length - 1), ub = u0 + (u1 - u0) * (k + 1) / (pts.length - 1);
        var va = vlo + (vhi - vlo) * pts[k], vb = vlo + (vhi - vlo) * pts[k + 1];
        out.push({ pts: [S(ua, va - th, 0.01), S(ub, vb - th, 0.01), S(ub, vb + th, 0.01), S(ua, va + th, 0.01)],
                   col: line[1], lit: true, bias: -0.03 });
      }
    });
    /* The post and the header. */
    boxQuads([it.x - f.x * 0.3 - 0.04 - ax * 0.04, it.z - f.z * 0.3 - 0.04 - az * 0.04,
              it.x - f.x * 0.3 + 0.04 + ax * 0.04, it.z - f.z * 0.3 + 0.04 + az * 0.04], 0.95, 2.2, '#3a4048', out);
    /* A centimetre proud of the post's front face, not on it: two faces
     * in one plane fight on the GPU (walk.test.js, the bar door). */
    var hx = it.x - f.x * 0.25, hz = it.z - f.z * 0.25;
    out.push({ pts: [P(hx, hz, -half - 0.1, 2.0), P(hx, hz, half + 0.1, 2.0), P(hx, hz, half + 0.1, 2.35), P(hx, hz, -half - 0.1, 2.35)],
               col: '#ffd36b', lit: true, bias: -0.02 });
    /* Three dark marks on the sign, a centimetre proud of it again, for
     * lettering at a distance. */
    var gx = it.x - f.x * 0.24, gz = it.z - f.z * 0.24;
    for (var g = 0; g < 3; g++) {
      var s0 = -half + 0.02 + g * (2 * half - 0.04) / 3, s1 = s0 + (2 * half - 0.04) / 3 - 0.06;
      out.push({ pts: [P(gx, gz, s0, 2.09), P(gx, gz, s1, 2.09), P(gx, gz, s1, 2.26), P(gx, gz, s0, 2.26)],
                 col: '#2a2410', bias: -0.03 });
    }
  }

  /* ---- where you may stand ---------------------------------------------
   * Inside a room, a wall's width (RADIUS) back from its walls; or inside a
   * doorway, a wall's width in from its jambs. Counters are furniture: you
   * stand against them, not in them. `crouched` (2026-11-09): whether the
   * walker is down, which a `low` room or door needs (LOW PLACES above);
   * left out, as by everything that only asks about floor (NPCs, tests of
   * a station's halls), a low place is not ground. */
  function standable(plan, x, z, crouched) {
    /* A plan may veto ground of its own (2026-10-26): outside your ship,
     * where her belly comes down too low to walk under; inside, the ramp's
     * well while the ramp is moving. */
    if (plan.blocked && plan.blocked(x, z)) return false;
    for (var i = 0; i < plan.items.length; i++) {
      var c = plan.items[i].counter;
      if (c && x > c[0] - RADIUS && x < c[2] + RADIUS && z > c[1] - RADIUS && z < c[3] + RADIUS) return false;
    }
    var R0;
    for (i = 0; i < plan.rooms.length; i++) {
      var r = plan.rooms[i];
      if (r.low && !crouched) continue;
      R0 = r.low ? LOW_RADIUS : RADIUS;
      if (x > r.x0 + R0 && x < r.x1 - R0 && z > r.z0 + R0 && z < r.z1 - R0) return true;
    }
    for (i = 0; i < plan.doors.length; i++) {
      var d = plan.doors[i];
      /* A sliding door (shipdeck.js) is only a way through while it is
       * open; shut, it is wall like the rest. */
      if (d.shut) continue;
      if (d.low && !crouched) continue;
      R0 = d.low ? LOW_RADIUS : RADIUS;
      if (d.axis === 'z') {
        if (x > d.x0 + R0 && x < d.x1 - R0 && z > d.z0 && z < d.z1) return true;
      } else {
        if (z > d.z0 + R0 && z < d.z1 - R0 && x > d.x0 && x < d.x1) return true;
      }
    }
    return false;
  }
  /* Is (x, z) under a low deckhead: inside a `low` room, or in the
   * thickness of the wall a low door goes through (under its head)? Not
   * the floor in front of a low hatch, which is the room you came from -
   * walking past a crawlspace's hatch does not duck you. */
  function lowAt(plan, x, z) {
    if (!plan) return false;
    for (var i = 0; i < plan.rooms.length; i++) {
      var r = plan.rooms[i];
      if (r.low && x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return true;
    }
    for (i = 0; i < plan.doors.length; i++) {
      var d = plan.doors[i];
      if (!d.low || !d.wall) continue;
      var w0 = Math.min(d.wall[0], d.wall[1]), w1 = Math.max(d.wall[0], d.wall[1]);
      if (d.axis === 'x' ? (x >= w0 && x <= w1 && z >= d.z0 && z <= d.z1) : (z >= w0 && z <= w1 && x >= d.x0 && x <= d.x1)) return true;
    }
    return false;
  }

  /* The room a walker is in. On a floor with rooms over one another
   * (fabfloor.js) that takes their height as well. */
  function roomOf(w) {
    return w.plan.float ? global.FabFloor.cellAt(w.plan, w.x, w.y, w.z) : roomAt(w.plan, w.x, w.z);
  }
  /* And the room a thing to use is in. */
  function itemRoom(plan, it) { return plan.float ? plan.byId[it.cell] || null : roomAt(plan, it.x, it.z); }
  function roomAt(plan, x, z) {
    for (var i = 0; i < plan.rooms.length; i++) {
      var r = plan.rooms[i];
      if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return r;
    }
    return null;
  }

  /* ---- the hangar's geometry ----------------------------------------------
   * `hg` is main.js's measure of her: { box: [x0, z0, x1, z1] (her hull
   * and the ramp's foot, in her cockpit's metres), height (her top above
   * the floor), foot: { x, z } (the ramp's foot), gy (that floor, in her
   * cockpit's metres) }. The room is her box with HANGAR_MARGIN round it,
   * her length running out from the spine. */
  /* 7 m round her and 5 m over her (was 4 and 2, 2026-10-31): enough for
   * the chase camera to swing round her inside the hangar without riding
   * on her hull - main.js clampCameraToDeckHangar keeps the eye in here. */
  var HANGAR_MARGIN = 7;       // m of floor round her
  /* THE STATION'S OWN BERTH, when main.js measured one (hg.bay, 2026-11-18):
   * the room is that berth's floor, wall to wall, and as tall as it is -
   * not her hull plus a margin, which put an S-size room inside an L bay.
   * Same axes as hg.box (her x across, her z along), so the same rotation
   * lays it out. */
  function hangarDims(hg) {
    if (hg.bay && hg.bay.box) {
      var y = hg.bay.box;
      return { w: y[3] - y[1], d: y[2] - y[0], h: Math.max(4, hg.bay.h || 8) };
    }
    var b = hg.box;
    return { w: (b[3] - b[1]) + 2 * HANGAR_MARGIN, d: Math.max(9, (b[2] - b[0]) + 2 * HANGAR_MARGIN),
             h: Math.max(8, (hg.height || 4) + 5) };
  }
  /* Where she stands in the room: her box centred in it, her nose (+z in
   * her frame) pointing away from the spine. A deck point (X, Z) and a
   * point of hers (sx, sz) are a rotation by theta and a shift apart:
   *   X = sx cos + sz sin + X0,   Z = -sx sin + sz cos + Z0,
   * and a heading turns by theta (yaw on the deck = her yaw + theta). */
  /* `br.noseIn` (a sea pad): her nose toward the room's door instead, and
   * centred on her own origin (`hg.origin`, where her position is) rather
   * than her box - see seaLayout, where the plan has to stand on the rig. */
  function placeShip(br, hg) {
    var out = br.side < 0 ? -Math.PI / 2 : Math.PI / 2;
    var th = br.noseIn ? -out : out;
    /* In a station's own bay she is turned as the bay is (placeBay). */
    if (br.bay) th += br.bay.turn || 0;
    var c = Math.cos(th), s = Math.sin(th);
    var b = hg.box, hcx = (b[0] + b[2]) / 2, hcz = (b[1] + b[3]) / 2;
    if (br.noseIn && hg.origin) { hcx = hg.origin.x; hcz = hg.origin.z; }
    /* In a real berth the room's middle is the BERTH's middle, so she
     * stands wherever in it she was parked, not centred. */
    else if (hg.bay && hg.bay.box) {
      var yb = hg.bay.box;
      hcx = (yb[0] + yb[2]) / 2; hcz = (yb[1] + yb[3]) / 2;
    }
    var RX = (br.x0 + br.x1) / 2, RZ = (br.z0 + br.z1) / 2;
    var H = { room: br.id, theta: th, cos: c, sin: s, gy: hg.gy || 0,
              X0: RX - (hcx * c + hcz * s), Z0: RZ - (-hcx * s + hcz * c) };
    var f = toStation(H, hg.foot.x, hg.foot.z);
    H.foot = { x: f.x, z: f.z };
    /* Her hull's footprint on this floor, for the dressing to keep clear. */
    var hb = hg.hull || b, cs = [[hb[0], hb[1]], [hb[2], hb[1]], [hb[2], hb[3]], [hb[0], hb[3]]].map(function (q) { return toStation(H, q[0], q[1]); });
    br.hangar = true;
    /* A station's own berth keeps its name and its painted stand: the
     * room is not hers, she is only in it (placeBay). */
    if (br.bay) return H;
    br.hullBox = [Math.min.apply(null, cs.map(function (q) { return q.x; })), Math.min.apply(null, cs.map(function (q) { return q.z; })),
                  Math.max.apply(null, cs.map(function (q) { return q.x; })), Math.max.apply(null, cs.map(function (q) { return q.z; }))];
    br.rampFoot = H.foot;
    br.label = br.label.replace(/^Berth/, 'Hangar');
    return H;
  }

  /* ---- A STATION'S OWN BERTH (2026-12-21) ----------------------------------
   * `bay` is main.js's measure of one berth of the port (walkBerths), in
   * the PARK FRAME: metres from the point a berthed hull's own position
   * comes to rest at, x to her starboard and z out along her nose - the
   * frame every hull parks in, whichever hull it is.
   *   floor  { box: [x0, z0, x1, z1], h }   the walkable floor, wall to wall
   *   stand  { box: [x0, z0, x1, z1], h }   the box every hull the berth
   *                                         takes stands inside
   * The room is the floor; a hull in it stands on the park point, nose
   * away from the spine, exactly as placeShip stands yours (the same
   * rotation and shift, kept on the room as `park`) - which is what lets
   * main.js draw a stranger's hull in her berth and yours in yours by the
   * one rule. */
  function bayDims(floor, turn) {
    var y = floor.box, q = Math.abs(Math.sin(turn || 0)) > 0.5;
    return q ? { w: y[2] - y[0], d: y[3] - y[1], h: Math.max(4, floor.h || 8) }
             : { w: y[3] - y[1], d: y[2] - y[0], h: Math.max(4, floor.h || 8) };
  }
  function boxTo(T, b) {
    var cs = [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]].map(function (q) { return toStation(T, q[0], q[1]); });
    return [Math.min.apply(null, cs.map(function (q) { return q.x; })), Math.min.apply(null, cs.map(function (q) { return q.z; })),
            Math.max.apply(null, cs.map(function (q) { return q.x; })), Math.max.apply(null, cs.map(function (q) { return q.z; }))];
  }
  /* Where along its wall a berth's door is: on the line of the stand, or of
   * the walkway off it. */
  function bayDoorZ(br, bay) {
    return Math.max(br.z0 + 2.2, Math.min(br.z1 - 2.2, bay.way ? toStation(br.park, 0, bay.gateAt).z : br.park.Z0));
  }
  function placeBay(br, bay) {
    /* `bay.turn` (2026-12-21): which side of the stand the station's lock
     * is on - 0 astern of her, a quarter turn either way for a lock on her
     * beam, a half for one ahead of her nose. The door is always on the
     * spine's side of the room; it is the hull that is turned. */
    var th = (br.side < 0 ? -Math.PI / 2 : Math.PI / 2) + (bay.turn || 0), c = Math.round(Math.cos(th)), s = Math.round(Math.sin(th));
    var fb = bay.floor.box, hcx = (fb[0] + fb[2]) / 2, hcz = (fb[1] + fb[3]) / 2;
    var RX = (br.x0 + br.x1) / 2, RZ = (br.z0 + br.z1) / 2;
    br.bay = bay;
    br.park = { theta: th, cos: c, sin: s, X0: RX - (hcx * c + hcz * s), Z0: RZ - (-hcx * s + hcz * c) };
    br.stand = boxTo(br.park, bay.stand.box);
    /* What the dressing keeps clear (dressing.js reads hullBox): the whole
     * stand, whoever is or is not on it. */
    br.hullBox = br.stand;
    /* The gangways (main.js walkBerths), on this floor. */
    br.gangway = (bay.gangway || []).map(function (g) { return boxTo(br.park, g); });
  }
  /* Your hull's measure with this berth's floor in it, in the frame the
   * measure is in (her cockpit's metres, `origin` being where her own
   * position is): placeShip then centres the room on the BERTH's floor,
   * and she stands on the park point like anyone. */
  function bayHangar(hg, bay) {
    var o = hg.origin || { x: 0, z: 0 }, fb = bay.floor.box, out = {};
    for (var k in hg) out[k] = hg[k];
    out.bay = { box: [fb[0] + o.x, fb[1] + o.z, fb[2] + o.x, fb[3] + o.z], h: bay.floor.h };
    return out;
  }

  /* WHO IS IN A BERTH - the one thing about it that changes. `occ` is null
   * (empty) or { kind: 'mine' | 'fleet' | 'other', name, reg, captain,
   * ship | other, park: { hull: [x0, z0, x1, z1], foot: { x, z } } (her
   * footprint and her ramp's foot in the park frame) }. Writes what the
   * deck says about her and nothing else: the room's title, the sign over
   * its door (signQuads), the lift panels that name her, where her hull
   * stops you, and the one item at her stern you board her by. Called by
   * layout for everyone in when the plan is built, and by main.js after,
   * as ships come and go (the roster is the port's timetable; the plan is
   * not rebuilt for it). */
  function fontOnly(str) { return String(str || '').toUpperCase().replace(/[^A-Z0-9' -]/g, ' ').replace(/\s+/g, ' ').trim(); }
  function setBerth(plan, n, occ) {
    var br = plan.bays && plan.bays[n];
    if (!br) return;
    var it = br.hatchItem;
    if (!it) {
      it = br.hatchItem = { kind: 'berthhatch', x: (br.stand[0] + br.stand[2]) / 2, z: (br.stand[1] + br.stand[3]) / 2, label: '', silent: true, berth: br.id, bay: true };
      plan.items.push(it);
    }
    var num = 'Berth ' + (n + 1);
    br.occ = occ || null; br.ship = null; br.other = null; br.block = null;
    /* Six panels a pace and a half apart: what floats over each is its
     * number, and the whole of it is said when you are at it. */
    br.callItem.tag = '\u25BC  ' + (n + 1);
    it.kind = 'berthhatch'; it.silent = true; it.label = ''; it.ship = null; it.other = null;
    if (!occ) {
      br.label = num + '  \u00B7  empty';
      br.sign = { lines: ['BERTH ' + (n + 1), 'EMPTY'], col: '#5aff9c' };
      br.callItem.label = '\u25BC  ' + num + '  \u00B7  empty';
    } else {
      var cap = occ.captain || 'master not listed', id = occ.reg || 'no ID shown';
      br.label = num + '  \u00B7  ' + id + '  \u00B7  ' + cap;
      br.sign = { lines: ['BERTH ' + (n + 1), fontOnly(id), fontOnly(occ.name).slice(0, 22), fontOnly(cap).slice(0, 24)].filter(Boolean),
                  col: occ.kind === 'other' ? '#ffb43f' : '#3ff0ff' };
      br.callItem.label = '\u25BC  ' + num + '  \u00B7  ' + (occ.kind === 'mine' ? 'your ship' : (occ.name || 'ship')) + '  \u00B7  ' + id;
      if (occ.kind === 'other') br.other = occ.other; else br.ship = occ.ship;
      var H = occ.kind === 'mine' && plan.hangar && plan.hangar.room === br.id ? plan.hangar : null;
      if (H) {
        /* Yours, with her ramp down: the ramp is the way aboard, walked,
         * and her own clearance is what stops you (armHangar). */
        it.kind = 'mine'; it.x = H.foot.x; it.z = H.foot.z; it.ship = occ.ship;
        it.label = 'Your ship  -  ' + (occ.name || 'ship');
      } else if (occ.park) {
        var hb = occ.park.hull, ft = occ.park.foot || { x: (hb[0] + hb[2]) / 2, z: hb[1] };
        br.block = boxTo(br.park, hb);
        /* Astern of her, a pace clear of the plating, in line with her
         * ramp: the stern is the end toward the spine door. */
        var at = toStation(br.park, Math.max(hb[0] + 0.5, Math.min(hb[2] - 0.5, ft.x)), hb[1] - 1.1);
        it.x = at.x; it.z = at.z; it.silent = false;
        it.kind = occ.kind; it.ship = occ.kind === 'other' ? null : occ.ship; it.other = occ.kind === 'other' ? occ.other : null;
        it.label = (occ.kind === 'mine' ? 'Your ship' : 'Board') + '  \u00B7  ' + (occ.name || 'ship');
      }
    }
    /* NO AIR IN HERE (2026-12-25). Astra's design: an L berth is open to
     * space, and is crossed the way one ship is boarded from another, by a
     * tube. The station's end of it is this side of the shut door, so that is
     * where her hatch is. */
    if (br.bay.airless && br.door) {
      var at0 = lockSide(br, 1.0);
      it.x = at0.x; it.z = at0.z; it.silent = false;
      if (occ) it.label = 'Boarding tube  \u00B7  ' + (occ.kind === 'mine' ? 'your ship' : occ.name || 'ship');
      if (occ && it.kind === 'berthhatch') { it.kind = occ.kind; it.ship = occ.kind === 'other' ? null : occ.ship; it.other = occ.kind === 'other' ? occ.other : null; }
      if (!occ) { it.kind = 'airless'; it.label = 'Sealed  \u00B7  no ship, and no air in there'; }
    }
    plan._live = null;
  }
  /* A place `m` metres back from a berth's door, on the spine's side of it. */
  function lockSide(br, m) {
    var d = br.door, into = br.side < 0 ? -1 : 1;
    return { x: d.at - into * m, z: (d.z0 + d.z1) / 2 };
  }
  /* Everyone in when the plan is built: yours in the berth the port gave
   * her, the rest of your fleet and the port's own traffic in the berths
   * main.js found them (each carries `berth`). First come keeps a berth;
   * a ship with none (more moored than there are berths - a timetable does
   * not queue) is in port and not on this deck, as before. */
  function occupyBays(plan, opts) {
    for (var n = 0; n < plan.bays.length; n++) setBerth(plan, n, null);
    (opts.ships || []).forEach(function (sh) {
      var n = sh.current ? plan.mineAt : sh.berth;
      if (typeof n !== 'number' || !plan.bays[n] || plan.bays[n].occ) return;
      setBerth(plan, n, { kind: sh.current ? 'mine' : 'fleet', ship: sh, name: sh.name, reg: sh.reg, captain: sh.captain, park: sh.park, stub: sh.stub });
    });
    (opts.others || []).forEach(function (o) {
      if (typeof o.berth !== 'number' || !plan.bays[o.berth] || plan.bays[o.berth].occ) return;
      setBerth(plan, o.berth, { kind: 'other', other: o, name: o.name, reg: o.reg, captain: o.captain, park: o.park, stub: o.stub });
    });
    /* A hull that is not yours is solid where it stands. */
    plan.blocked = function (X, Z) {
      for (var i = 0; i < plan.bays.length; i++) {
        var b = plan.bays[i].block;
        if (b && X > b[0] - RADIUS && X < b[2] + RADIUS && Z > b[1] - RADIUS && Z < b[3] + RADIUS) return true;
      }
      return false;
    };
    /* Where you step out: the foot of your own ramp, as ever; the stern
     * of a ship of yours with no ramp to walk; the lift lobby if you have
     * no ship on this deck at all. */
    var mine = plan.bays[plan.mineAt], mi = mine && mine.occ && mine.occ.kind === 'mine' ? mine.hatchItem : null;
    /* A pace and a half astern of it, facing aft, whichever way the bay
     * has her turned (placeBay's `turn`): on the gangway under her keel. */
    var T = mine && mine.park;
    if (mi && mine.bay && mine.bay.airless && mine.door) {
      /* Out of the tube, with the door behind you. */
      var st = lockSide(mine, 1.8);
      plan.spawn = { x: st.x, z: st.z, yaw: mine.side < 0 ? Math.PI / 2 : -Math.PI / 2 };
    } else if (mi && T) plan.spawn = { x: mi.x - T.sin * 1.6, z: mi.z - T.cos * 1.6, yaw: Math.PI + T.theta };
    else if (plan.lobby) plan.spawn = { x: plan.lobby.x1 - 1.5, z: (plan.lobby.z0 + plan.lobby.z1) / 2, yaw: Math.PI / 2 };
  }

  /* THE SLIDING DOORS, every frame (a station's; a ship's are shipdeck.js
   * updateDoors, and this keeps its rules): open while a walker is within
   * reach, or while somebody on the deck is holding it (`hold`, by door
   * id: npc.js asks for the door it is walking at), shut otherwise; eased
   * on the wall clock, and a way through only once most of the way open.
   * Toward what is wanted and held there, so an open door does not shiver. */
  function updateDoors(plan, w, dt, hold) {
    var moved = false, step = Math.max(0, dt || 0) / DOOR_TIME_S;
    /* ONE BERTH'S DOOR AT A TIME, for the walker (2026-12-21): through an
     * open one you see that berth's bay as the station really has it
     * (main.js bayWalkWorld), and the view can be stood in only one bay's
     * place. Two doors that face each other across the spine both used to
     * open as you passed between them; now it is the nearer. */
    var only = null, od = Infinity, i, d, cx, cz;
    for (i = 0; w && i < plan.doors.length; i++) {
      d = plan.doors[i];
      if (!d.slide || d.berth === undefined) continue;
      cx = d.axis === 'x' ? d.at : (d.x0 + d.x1) / 2; cz = d.axis === 'x' ? (d.z0 + d.z1) / 2 : d.at;
      var dd = Math.hypot(w.x - cx, w.z - cz);
      if (dd < DOOR_REACH_M && dd < od) { od = dd; only = d; }
    }
    for (i = 0; i < plan.doors.length; i++) {
      d = plan.doors[i];
      if (!d.slide) continue;
      cx = d.axis === 'x' ? d.at : (d.x0 + d.x1) / 2; cz = d.axis === 'x' ? (d.z0 + d.z1) / 2 : d.at;
      var near = w ? (d.berth !== undefined ? d === only : Math.hypot(w.x - cx, w.z - cz) < DOOR_REACH_M) : false;
      /* The door on a berth with no air in it is the lock's, and is for the
       * tube: it never slides open for a body or for the crew. */
      var vac = d.berth !== undefined && plan.bays && plan.bays[d.berth] && plan.bays[d.berth].bay && plan.bays[d.berth].bay.airless;
      var want = !vac && (near || (hold && hold[d.id])) ? 1 : 0;
      var o = want ? Math.min(1, d.open + step) : Math.max(0, d.open - step);
      if (o !== d.open) moved = true;
      d.open = o; d.shut = o < 0.85;
    }
    if (moved) plan._live = null;
    return moved;
  }
  /* HER HULL IS SOLID ON THE HANGAR FLOOR (2026-10-31; moved here from
   * main.js 2026-11-03 so walk.test.js arms the same plan the game does).
   * `opOf()` is her outside plan (render.js outsidePlan: her clearance
   * field, her ramp, the rails), asked in her own metres: where she will
   * not let you, the deck will not either. Only inside her hangar. */
  function armHangar(plan, opOf) {
    var H = plan.hangar;
    if (!H || plan._hangarArmed) return;
    var room = plan.rooms.filter(function (r) { return r.id === H.room; })[0];
    /* Over whatever the plan already refuses (the other hulls on a
     * station's own berths, occupyBays), not instead of it. */
    var before = plan.blocked;
    plan.blocked = function (X, Z) {
      if (before && before(X, Z)) return true;
      if (!room || X < room.x0 || X > room.x1 || Z < room.z0 || Z > room.z1) return false;
      var op = opOf();
      if (!op) return false;
      var q = toShip(H, X, Z);
      return op.blocked(q.x, q.z);
    };
    plan._hangarArmed = true;
    if (plan.sea) stepOutClear(plan, opOf());
  }
  /* WHERE YOU STEP OUT ON A SEA PAD (2026-12-23, Astra's playtest). The
   * spawn was 1.6 m from her ramp's foot toward the way out, which on a
   * station is open floor; on a pad she stands NOSE TO THE HUB, so the way
   * out is under her. Once her hull was made solid here, every one of the 23
   * hulls had you starting inside it, or on her own lift, on a spot
   * `standable` refuses, where no key moves you. The mirror of it, 1.6 m
   * the other way, is no good either: the Bollard's and the Lance's sterns
   * reach over that. So it is looked for, now that there is a hull to ask:
   * the nearest place to the foot of her ramp where you can stand up
   * straight, off the ramp, with three metres to walk, and FROM WHICH THERE
   * IS A WAY TO THE TUBE, looked for half a metre a step. The first draft
   * only looked for open floor, and put you behind the Crawler's lift, in
   * the pit her skirts close on every side but forward. Of two places about as near, the one on the side away from the
   * hub, which is the side she is open on. Facing as near toward the hub as
   * the three metres allow. */
  var STEP_OUT_MIN_M = 1.6, STEP_OUT_MAX_M = 20, STEP_OUT_RUN_M = 3, STEP_OUT_GRID_M = 0.5;
  function stepOutClear(plan, op) {
    var H = plan.hangar, foot = H && H.foot, rp = op && op.ramp, g = STEP_OUT_GRID_M;
    var room = plan.rooms.filter(function (r) { return H && r.id === H.room; })[0];
    var way = plan.doors.filter(function (d) { return room && d.axis === 'x' && Math.abs((d.x0 + d.x1) / 2 - room.x1) < 0.5; })[0];
    if (!foot || !rp || !way || !op.headroom) return;
    /* Off her ramp: it is floor only while it is down, and a lift takes
     * whoever stands on it back up (main.js hangarWalk). */
    function floor(X, Z) {
      if (!standable(plan, X, Z)) return false;
      var q = toShip(H, X, Z);
      return !(q.x > rp.x0 - 0.5 && q.x < rp.x1 + 0.5 && q.z > op.footZ - 0.5 && q.z < rp.hinge + 0.5);
    }
    function clear(X, Z) {
      var q = toShip(H, X, Z);
      return floor(X, Z) && op.headroom(q.x, q.z) >= op.STAND_CLEAR;
    }
    function heading(X, Z) {
      for (var i = 0; i <= 8; i++) for (var sg = 1; sg >= -1; sg -= 2) {
        var y = Math.PI / 2 + sg * i * Math.PI / 8, ok = true;
        for (var d = 0.25; ok && d <= STEP_OUT_RUN_M; d += 0.25) ok = clear(X + Math.sin(y) * d, Z + Math.cos(y) * d);
        if (ok) return y;
      }
      return null;
    }
    /* The way to the tube is walked from the place, not the whole pad from
     * the tube: nearest the door first, a few hundred steps find it,
     * where flooding the big pads was up to half a second in the frame she
     * docks. What a search has been over without finding the door is
     * `seen`, and no place in there is asked again. */
    var ox = room.x1, oz = (way.z0 + way.z1) / 2, seen = {}, near = [];
    function toTube(i0, j0) {
      /* Cells waiting, by how many steps off the door each would be with
       * nothing in the way; always on from the nearest. */
      var wait = [], low = Infinity;
      function ask(i, j) {
        var key = i + ',' + j, d = Math.abs(i) + Math.abs(j);
        if (i > 2 || seen[key]) return;
        seen[key] = 1;
        if (d && !floor(ox + i * g, oz + j * g)) return;
        (wait[d] = wait[d] || []).push([i, j]);
        low = Math.min(low, d);
      }
      ask(i0, j0);
      while (low < wait.length) {
        if (!wait[low] || !wait[low].length) { low++; continue; }
        if (!low) return true;
        var at = wait[low].pop();
        ask(at[0] + 1, at[1]); ask(at[0] - 1, at[1]); ask(at[0], at[1] + 1); ask(at[0], at[1] - 1);
      }
      return false;
    }
    var ci = Math.round((foot.x - ox) / g), cj = Math.round((foot.z - oz) / g), rn = Math.ceil(STEP_OUT_MAX_M / g) + 1;
    for (var i1 = ci - rn; i1 <= Math.min(2, ci + rn); i1++) for (var j1 = cj - rn; j1 <= cj + rn; j1++) {
      var dx = ox + i1 * g - foot.x, dz = oz + j1 * g - foot.z, far = Math.sqrt(dx * dx + dz * dz);
      if (far >= STEP_OUT_MIN_M && far <= STEP_OUT_MAX_M) near.push([far + 0.5 * dx / far, foot.x + dx, foot.z + dz, i1, j1]);
    }
    near.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1] || a[2] - b[2]; });
    for (var c = 0; c < near.length; c++) {
      if (!clear(near[c][1], near[c][2])) continue;
      var yaw = heading(near[c][1], near[c][2]);
      if (yaw === null || seen[near[c][3] + ',' + near[c][4]] || !toTube(near[c][3], near[c][4])) continue;
      plan.spawn = { x: near[c][1], z: near[c][2], yaw: yaw };
      /* The pad shuttle lets you out where you step off her, and that
       * has just moved (seaLayout laid the stop before her hull was armed). */
      plan.items.forEach(function (it) { if (it.kind === 'padshuttle' && it.lift === 'pad') it.arrive = { x: plan.spawn.x, z: plan.spawn.z, yaw: plan.spawn.yaw }; });
      return;
    }
  }
  function toStation(H, sx, sz) { return { x: sx * H.cos + sz * H.sin + H.X0, z: -sx * H.sin + sz * H.cos + H.Z0 }; }
  function toShip(H, X, Z) {
    var dx = X - H.X0, dz = Z - H.Z0;
    return { x: dx * H.cos - dz * H.sin, z: dx * H.sin + dz * H.cos };
  }

  /* ---- the walker -------------------------------------------------------- */
  function start(plan) {
    return { plan: plan, x: plan.spawn.x, z: plan.spawn.z, yaw: plan.spawn.yaw, pitch: 0, near: null,
             crouch: 0, gait: 0, phase: 0 };
  }

  /* ---- THE SUIT'S JETS, ON FOOT (2026-12-27) -------------------------------
   *
   * The key that lifts the ship fires them (R, main.js shipFrameThrust): out
   * of the seat the thrust you ask for is the suit's, not hers. There is no
   * jump in the game, and this is not one: it is the spacewalk's pack
   * (eva.js), the same 30 m/s of gas, opened up far enough to lift you.
   *
   * WHAT IT COSTS IS WHAT YOU WEIGH. Holding you up takes your weight in
   * thrust, so a full pack is about three seconds at 1 g, twelve on a moon at
   * a quarter of it, and all but endless near a fab's hub (fabfloor.js),
   * where the same key only has to get you moving. It fills again from the
   * deck you stand on, a few seconds from dry.
   *
   * `w.hop` is how far your boots are off the floor, over whatever the floor
   * is doing (a ramp, a lift). Nothing else about walking knows of it: a
   * counter or a rail is as much in the way from above as from in front, and
   * what stops you going up is the ceiling, and a door's head on the way
   * through (hopTop). */
  var JET_DV = 30;             // m/s in a full pack: eva.js THRUST x GAS_S
  var JET_UP = 2;              // m/s^2 over your weight, lifting
  var JET_CATCH = 6;           // ...and catching you as you come down
  var JET_TOP = 2.5;           // m/s: as fast as it will take you up
  var JET_FILL = 6;            // s: dry to full, standing
  var JET_FLOAT = 0.6;         // m/s^2 with no weight: eva.js THRUST
  var DECK_G = 9.81;           // m/s^2, where nobody says otherwise (w.g)
  var CROWN = 1.95;            // m: a standing head, and a hand's breadth
  function gasOf(w) { return typeof w.gas === 'number' ? w.gas : JET_DV; }
  /* The thrust it gives this step, m/s^2, and the gas it takes. */
  function burn(w, want, dt) {
    var had = gasOf(w);
    if (!(want > 0) || !(dt > 0) || !(had > 0)) return 0;
    var got = Math.min(want, had / dt);
    w.gas = Math.max(0, had - got * dt);
    w.jetting = true;
    return got;
  }
  function refill(w, dt) { w.gas = Math.min(JET_DV, gasOf(w) + JET_DV / JET_FILL * dt); }
  /* How far up you can go from the floor here before your head finds
   * something. No room and no door over you is the open air. */
  function hopTop(plan, x, z, dy) {
    var top = Infinity, r = roomAt(plan, x, z);
    if (r && r.kind === 'stair') top = global.StationWalks.stairHead(Math.abs(x - (r.side < 0 ? r.x0 : r.x1))) - CROWN;
    else if (r) top = r.low ? 0 : typeof r.y1 === 'number' && r.y1 > 0 ? r.y1 - CROWN : Infinity;
    for (var i = 0; i < plan.doors.length; i++) {
      var d = plan.doors[i];
      if (x < d.x0 || x > d.x1 || z < d.z0 || z > d.z1 || Math.abs((d.axis === 'z' ? z : x) - d.at) > 0.35) continue;
      top = Math.min(top, d.low ? 0 : (d.h || DOOR_H) - CROWN);
    }
    return Math.max(0, top - Math.max(0, dy || 0));       // stood on a ramp or a step, that much nearer
  }
  /* One step of going up and coming down. `g` is your weight, m/s^2, and
   * `top` the most hop there is room for. `w.jetWhy` is why nothing
   * happened, for the caller to say. */
  function jet(w, up, g, dt, top) {
    var hop = w.hop || 0, v = w.hopV || 0;
    dt = Math.max(0, Math.min(0.1, dt || 0));
    w.jetting = false; w.jetWhy = '';
    if (up && !(gasOf(w) > 0)) w.jetWhy = 'dry';
    else if (up && !hop && top < 0.05) w.jetWhy = 'low';
    else if (up && dt) {
      /* Against the ceiling it only holds you there. */
      var room = hop >= top - 1e-6 ? 0 : JET_TOP;
      v += burn(w, Math.max(0, Math.min(g + (v < 0 ? JET_CATCH : JET_UP), g + (room - v) / dt)), dt) * dt;
    }
    if (hop > 0 || w.jetting) {
      v -= g * dt;
      hop += v * dt;
      if (hop >= top) { hop = top; v = Math.min(0, v); }
      if (hop <= 0) { hop = 0; v = 0; }
    } else v = 0;
    if (!hop && !up) refill(w, dt);
    w.hop = hop; w.hopV = v;
    return w;
  }

  /* One step. `keys` is the game's held-key map. Moves are tried one axis
   * at a time, so walking into a wall at an angle slides along it. */
  function step(w, keys, dt) {
    /* A deck with no weight has its own way of moving (fabfloor.js). */
    if (w.plan.float) return global.FabFloor.step(w, keys, dt);
    keys = keys || {};
    /* `w.over` is a ship's belly over your head, less what you stand on
     * (main.js bellyHead): lower than the room's own ceiling. */
    var over = typeof w.over === 'number' ? Math.max(0, w.over - CROWN) : Infinity;
    jet(w, !!keys.r, w.g > 0 ? w.g : DECK_G, dt, Math.min(over, hopTop(w.plan, w.x, w.z, w.dy)));
    if (keys.arrowleft) w.yaw -= TURN * dt;
    if (keys.arrowright) w.yaw += TURN * dt;
    if (keys.arrowup) w.pitch = Math.min(1.2, w.pitch + TURN * 0.6 * dt);
    if (keys.arrowdown) w.pitch = Math.max(-LOOK_DOWN, w.pitch - TURN * 0.6 * dt);
    /* Left Ctrl, held: down; let go: up. Eased, not snapped. */
    /* ...or held down for you, where her belly is too low to stand under
     * (main.js hangarWalk sets w.mustCrouch). */
    /* ...or under a low deckhead (2026-11-09, LOW PLACES): you stay down
     * in a crawlspace whether the key is held or not. */
    var low = lowAt(w.plan, w.x, w.z);
    w.low = low;
    var cw = (keys.crouch || w.mustCrouch || low) ? 1 : 0, c0 = w.crouch || 0;
    w.crouch = cw > c0 ? Math.min(cw, c0 + CROUCH_RATE * dt) : Math.max(cw, c0 - CROUCH_RATE * dt);
    var f = (keys.w ? 1 : 0) - (keys.s ? 1 : 0);
    var r = (keys.d ? 1 : 0) - (keys.a ? 1 : 0);
    var x0 = w.x, z0 = w.z;
    /* Refused only for standing up (a low hatch walked into upright): the
     * reason, for the caller to say - "crouch to get in" - rather than a
     * wall that is not there. */
    w.needCrouch = false;
    if (f || r) {
      var pace = keys.shift && w.crouch < 0.5 ? RUN : WALK;
      pace += (CROUCH - pace) * w.crouch;
      var sp = pace * dt / (f && r ? Math.SQRT2 : 1);
      var sy = Math.sin(w.yaw), cy = Math.cos(w.yaw);
      var dx = (sy * f + cy * r) * sp, dz = (cy * f - sy * r) * sp;
      var down = w.crouch >= CROUCH_PASS;
      /* In pieces no longer than half your own width: the test is of where
       * you land, and at a run a slow frame's one stride landed on the far
       * side of a wall. */
      var bits = Math.max(1, Math.ceil(sp / (RADIUS * 0.5)));
      dx /= bits; dz /= bits;
      for (var bit = 0; bit < bits; bit++) {
        if (w.hop && hopTop(w.plan, w.x + dx, w.z, w.dy) < w.hop) { /* a door's head, or a lower ceiling */ }
        else if (standable(w.plan, w.x + dx, w.z, down)) w.x += dx;
        else if (!down && standable(w.plan, w.x + dx, w.z, true)) w.needCrouch = true;
        if (w.hop && hopTop(w.plan, w.x, w.z + dz, w.dy) < w.hop) { /* the same */ }
        else if (standable(w.plan, w.x, w.z + dz, down)) w.z += dz;
        else if (!down && standable(w.plan, w.x, w.z + dz, true)) w.needCrouch = true;
      }
    }
    /* The legs' clock: one stride per 1.4 m actually covered (a wall you
     * are pushing into does not walk you on the spot), and the gait eased
     * in and out so a stop is not a freeze mid-step. A faster pace is a
     * longer stride as well as a quicker one, or a run is a blur of feet. */
    var moved = Math.hypot(w.x - x0, w.z - z0);
    var stride = 1.4 + 0.3 * Math.max(0, moved / Math.max(dt, 1e-6) - 1.7);
    w.phase = ((w.phase || 0) + moved * Math.PI * 2 / stride) % (Math.PI * 2);
    var gw = moved > 1e-5 && !w.hop ? Math.min(1, moved / Math.max(dt, 1e-6) / WALK) : 0;
    w.gait = (w.gait || 0) + (gw - (w.gait || 0)) * Math.min(1, dt * 8);
    w.near = facing(w);
    return w;
  }

  function look(w, dyaw, dpitch) {
    if (w.plan && w.plan.float) { global.FabFloor.look(w, dyaw, dpitch); return; }
    w.yaw += dyaw;
    w.pitch = Math.max(-LOOK_DOWN, Math.min(1.2, w.pitch + dpitch));
  }

  /* What E would act on: the nearest thing within reach that is in front of
   * you, so the label on screen is always the thing you are looking at. */
  function facing(w) {
    var best = null, bd = Infinity;
    var fx = Math.sin(w.yaw), fz = Math.cos(w.yaw);
    /* Only in the room you are standing in: in a ship the seat is two
     * metres from the passage, through a doorway, and E there should not
     * sit you down in it. */
    var here = roomAt(w.plan, w.x, w.z);
    for (var i = 0; i < w.plan.items.length; i++) {
      var it = w.plan.items[i];
      /* Furniture with nothing to use on it (a ship's dash and consoles)
       * is in the plan only to be walked round. */
      if (it.silent) continue;
      if (here && roomAt(w.plan, it.x, it.z) !== here) continue;
      var dx = it.x - w.x, dz = it.z - w.z, d = Math.sqrt(dx * dx + dz * dz);
      if (d > REACH + 0.6) continue;
      var cos = d > 1e-6 ? (dx * fx + dz * fz) / d : 1;
      if (d > 0.2 && cos < 0.35) continue;
      /* An `aim` item (a lift's buttons, 2026-10-25: a row of them a hand
       * apart) is picked by where you are looking, not by which is nearest
       * — or the nearest would always win. */
      var score = it.aim ? (1 - cos) * 8 + d * 0.1 : d;
      if (score < bd) { bd = score; best = it; }
    }
    return best;
  }

  /* ---- drawing ------------------------------------------------------------ */
  var PAL = {
    lport:     { floor: '#2b3038', wall: '#3d444e', ceil: '#1f242b', trim: '#d9a521' },
    corridor:  { floor: '#2e333a', wall: '#48505b', ceil: '#23282f', trim: '#5fb8c9' },
    berth:     { floor: '#30343a', wall: '#434a53', ceil: '#22262c', trim: '#d9a521' },
    concourse: { floor: '#3a3631', wall: '#5a5248', ceil: '#2a2622', trim: '#7fd6c0' },
    place:     { floor: '#7b8189', wall: '#c2cad2', ceil: '#767e87', trim: '#7fd6c0' },
    bar:       { floor: '#2f2620', wall: '#4b3a30', ceil: '#211a16', trim: '#ff9f5a' },
    crewhall:  { floor: '#2e3330', wall: '#46504a', ceil: '#222724', trim: '#9fc7d2' },
    cargohall: { floor: '#2c3034', wall: '#3e444b', ceil: '#1c2024', trim: '#d9a521' },
    /* A sea platform's covered tube: pale, with the sea-blue trim of its
     * window strips (render.js seaPlatformMesh). */
    tube:      { floor: '#4a5158', wall: '#9aa6ae', ceil: '#7a868e', trim: '#9fe3ff' },
    /* Cut in rock and lived in (rockLayout): sprayed walls the colour of
     * the stone behind them, and a warm floor somebody chose. */
    quarters:  { floor: '#8a6f55', wall: '#b9ad9a', ceil: '#8d867b', trim: '#d8a53a' },
    rocklift:  { floor: '#565e66', wall: '#8b949d', ceil: '#59616a', trim: '#d9a521' },
    /* The berth lifts' lobby (layout, `opts.berths`): a lit, plain place. */
    liftlobby: { floor: '#343a42', wall: '#55606c', ceil: '#262b32', trim: '#4dff7a' },
    /* Behind the shops (backRooms): bare plate nobody painted for you. */
    service:     { floor: '#33363a', wall: '#4b4d4c', ceil: '#1d2023', trim: '#b5541f' },
    reactorhall: { floor: '#2f3439', wall: '#3f474f', ceil: '#171b20', trim: '#d9a521' },
    datacenter:  { floor: '#262b33', wall: '#39434f', ceil: '#1a1f26', trim: '#3ff0ff' },
    crawl:       { floor: '#26282a', wall: '#34383b', ceil: '#1b1e20', trim: '#6e3b24' }
  };
  /* WHOSE PORT IT IS (2026-10-31, Astra: "stations should vary by
   * faction"). The Navy keeps its ports clean, light and bright; the
   * Syndicate's are near-black with one gold accent (the same language as
   * its people, npcmodel.js); a pirate hole is rust. The bar keeps a
   * darker version of each, being a bar. A civilian port is as it was. */
  var FACTION_PAL = {
    navy: { floor: '#59636f', wall: '#8994a1', ceil: '#4b5561', trim: '#7fc8ff',
            bar: { floor: '#3a424c', wall: '#56616e', ceil: '#2c333b', trim: '#7fc8ff' } },
    syn:  { floor: '#17171b', wall: '#222226', ceil: '#0e0e10', trim: '#c9a227',
            bar: { floor: '#140d0a', wall: '#22150f', ceil: '#0c0807', trim: '#c9a227' } },
    pir:  { floor: '#2b2420', wall: '#3d3027', ceil: '#1a1410', trim: '#ff5a3c',
            bar: { floor: '#231a14', wall: '#33251c', ceil: '#140e0a', trim: '#ff5a3c' } }
  };
  /* A long walk in the colours of the kind of station it is in
   * (stationwalks.js): a ring's is where the passengers are, a cradle's is
   * where the work is. */
  var WALK_PAL = {
    ring:   { floor: '#7a8088', wall: '#d2d8de', ceil: '#858e97', trim: '#8fd8ff' },
    cradle: { floor: '#4c544d', wall: '#8b957f', ceil: '#485048', trim: '#e08a2c' },
    refinery: { floor: '#5a5650', wall: '#9a8f80', ceil: '#4c4842', trim: '#c8642c' },
    yard: { floor: '#565c62', wall: '#98a4ae', ceil: '#4b525a', trim: '#d9a521' },
    fab: { floor: '#a4abb1', wall: '#e6eaed', ceil: '#b4bbc1', trim: '#3ff0ff' },
    skimmer: { floor: '#566268', wall: '#9db6bd', ceil: '#4f5f66', trim: '#5aff9c' },
    ground: { floor: '#857c70', wall: '#cfc5b4', ceil: '#8c857a', trim: '#5fb8c9' }
  };
  function palFor(plan, room) {
    var base = (room.kind === 'corridor' || room.kind === 'stair') && plan && WALK_PAL[plan.shape] || PAL[room.kind] || PAL.corridor, f = FACTION_PAL[plan && plan.livery];
    if (!f) return base;
    var o = room.kind === 'bar' ? f.bar : f;
    return { floor: o.floor, wall: o.wall, ceil: o.ceil, trim: o.trim || base.trim };
  }
  var TILE = 2;

  /* How high your eye is now, over the floor: the body's eyes when there is a body
   * (selfFigure sets w.bodyEye each frame it poses you), otherwise eased
   * between standing and CROUCH_EYE. */
  function eyeOf(w) {
    var hop = (w && w.hop) || 0;                  // off the floor, on the suit's jets
    if (w && typeof w.bodyEye === 'number') return w.bodyEye + hop;
    var c = (w && w.crouch) || 0;
    c = c * c * (3 - 2 * c);
    return EYE + (CROUCH_EYE - EYE) * c + hop;
  }

  function camera(w, W, H) {
    var cp = Math.cos(w.pitch), sp = Math.sin(w.pitch);
    var f = [Math.sin(w.yaw) * cp, sp, Math.cos(w.yaw) * cp];
    var r = [Math.cos(w.yaw), 0, -Math.sin(w.yaw)];
    var u = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]];
    return { eye: [w.x, eyeOf(w) + (w.plan && w.plan.float ? w.dy : 0), w.z], f: f, r: r, u: u, cx: W / 2, cy: H / 2, flen: H * 0.85 };
  }
  function toCam(c, p) {
    var v = [p[0] - c.eye[0], p[1] - c.eye[1], p[2] - c.eye[2]];
    return { d: v[0] * c.f[0] + v[1] * c.f[1] + v[2] * c.f[2],
             x: v[0] * c.r[0] + v[1] * c.r[1] + v[2] * c.r[2],
             y: v[0] * c.u[0] + v[1] * c.u[1] + v[2] * c.u[2] };
  }
  var NEAR = 0.05;
  function project(c, pts) {
    var cs = pts.map(function (p) { return toCam(c, p); }), kept = [];
    for (var i = 0; i < cs.length; i++) {
      var a = cs[i], b = cs[(i + 1) % cs.length];
      if (a.d > NEAR) kept.push(a);
      if ((a.d > NEAR) !== (b.d > NEAR)) {
        var t = (NEAR - a.d) / (b.d - a.d);
        kept.push({ d: NEAR, x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
    }
    if (kept.length < 3) return null;
    return kept.map(function (k) { return { x: c.cx + k.x * c.flen / k.d, y: c.cy - k.y * c.flen / k.d }; });
  }

  function shade(hex, f) {
    var n = parseInt(hex.slice(1), 16);
    var r = Math.min(255, Math.round(((n >> 16) & 255) * f)), g = Math.min(255, Math.round(((n >> 8) & 255) * f)),
        b = Math.min(255, Math.round((n & 255) * f));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  /* A wall of a room, minus the doors through it, cut into tiles. */
  function wallQuads(plan, room, side, out, pal) {
    var fixed, a0, a1, axis;
    if (side === 'x0') { fixed = room.x0; axis = 'x'; a0 = room.z0; a1 = room.z1; }
    if (side === 'x1') { fixed = room.x1; axis = 'x'; a0 = room.z0; a1 = room.z1; }
    if (side === 'z0') { fixed = room.z0; axis = 'z'; a0 = room.x0; a1 = room.x1; }
    if (side === 'z1') { fixed = room.z1; axis = 'z'; a0 = room.x0; a1 = room.x1; }
    var gaps = [];
    plan.doors.forEach(function (d) {
      if (d.axis !== axis || Math.abs(d.at - fixed) > 0.01) return;
      if (d.a !== room.id && d.b !== room.id) return;
      var g0 = axis === 'x' ? d.z0 : d.x0, g1 = axis === 'x' ? d.z1 : d.x1;
      gaps.push([g0, g1, d.h]);
    });
    gaps.sort(function (p, q) { return p[0] - q[0]; });
    var h = room.y1;
    /* Solid stretches between the gaps, and a lintel over each. */
    var spans = [], at = a0;
    gaps.forEach(function (g) {
      if (g[0] > at) spans.push([at, g[0], 0, h]);
      spans.push([g[0], g[1], g[2], h]);
      at = g[1];
    });
    if (at < a1) spans.push([at, a1, 0, h]);
    var lit = side === 'x0' || side === 'z1' ? 0.92 : 0.78;
    /* A station's own bay is plated in bigger plates (BAY_TILE): a floor
     * 150 m square in 2 m tiles is 5,600 quads a berth, and a yard has
     * ten. Up a wall the first band is still a room's, so the scuffed
     * foot of it (v < 0.3) reads as it does everywhere else. */
    var T = room.bay ? BAY_TILE : TILE;
    spans.forEach(function (s) {
      if (s[3] - s[2] < 0.01) return;
      for (var u = s[0]; u < s[1] - 1e-6; u += T) {
        var u1 = Math.min(s[1], u + T);
        for (var v = s[2]; v < s[3] - 1e-6; v += (v < TILE - 1e-6 ? TILE : T)) {
          var v1 = Math.min(s[3], v + (v < TILE - 1e-6 ? TILE : T));
          var q = axis === 'x'
            ? [[fixed, v, u], [fixed, v, u1], [fixed, v1, u1], [fixed, v1, u]]
            : [[u, v, fixed], [u1, v, fixed], [u1, v1, fixed], [u, v1, fixed]];
          out.push({ pts: q, col: shade(pal.wall, lit * (v < 0.3 ? 0.8 : 1)) });
        }
      }
      /* A trim stripe at waist height along the solid stretches. */
      if (s[2] === 0) {
        var q2 = axis === 'x'
          ? [[fixed, 1.0, s[0]], [fixed, 1.0, s[1]], [fixed, 1.12, s[1]], [fixed, 1.12, s[0]]]
          : [[s[0], 1.0, fixed], [s[1], 1.0, fixed], [s[1], 1.12, fixed], [s[0], 1.12, fixed]];
        out.push({ pts: q2, col: pal.trim, bias: -0.02 });
      }
    });
  }

  /* ---- THE BAR'S WINDOW ONTO THE PLANET (2026-12-22) ------------------------
   * Astra: "what would it take to be able to view out a window at the bar
   * into open space, maybe set up so the bar has a good view of the nearby
   * planet below it". And, asked whether a glass floor or an angled bay:
   * "Angled bay".
   *
   * WHY ANGLED, AND WHY ITS FOOT IS ON THE FLOOR. This was written taking
   * a station's frame to be radial, up away from the planet, so that the
   * planet was straight under the floor. It is not (sim.js stationBasis:
   * up is the orbit normal), and the sky behind the glass is now turned so
   * the planet sits out of the window and below it whatever way the deck
   * faces (viewSky, 2026-12-23); the angled glass is what lets that view
   * reach low. The figures that follow are from the first reading. Measured over 268 stations in 30 seeds it is 5 to 95 degrees
   * across, 26 typically, so its top edge is 42 to 87 degrees below level,
   * 77 typically. A window in a wall cannot show that: through glass you
   * see no lower than the glass's lowest edge, and from a standing eye a
   * pane down to a sill at 0.55 m tops out near 69 degrees (the first cut
   * of this, measured from the walker's closest stand). So the glass leans
   * out over the floor from the wall at 2.7 m and comes down to the floor
   * itself, 0.75 m into the room: walk up to it and look down past your
   * feet, and the deepest view is about 80 degrees - the planet's limb for
   * any planet over about 20 degrees across, with the stars over it.
   * 0.75 m because the bar's tables (dressing.js) put no chair nearer the
   * far wall than 0.8 m: nothing of the bar stands behind the glass.
   *
   * HOW IT IS A WINDOW. As the sea platform's tube is (tubeQuads, panesFor,
   * GLWorld.queueWindows): the pane is left out of the deck's mesh and
   * handed to main.js on its own, drawn depth-only over a world drawn from
   * the walker's eye, and the wall and sill behind it are further than the
   * glass, so they are not drawn there and the world shows. A sloped pane
   * sitting INSIDE the room is what makes that work without cutting a hole:
   * everything behind it is room, and nobody may stand there.
   *
   * On the wall the booth and the counter leave free (dressing.js dressBar:
   * the counter's front, the booth at the far end of the same wall), and
   * only where at least two metres are free. No draws: placed, not rolled,
   * so no seed's bar changes but by the window itself. dressing.js dressBar
   * makes the floor under the glass solid and keeps its wall ribs out from
   * behind it. */
  var VIEW_TOP = 2.7, VIEW_FOOT = 0.04, VIEW_OUT = 0.75;
  function barView(room, counterFront) {
    var bLen = Math.min(4, (room.x1 - room.x0) - 5.5);
    var ua = counterFront + 1.2, ub = (bLen > 2 ? room.x1 - 1.0 - bLen : room.x1 - 1.5) - 0.5;
    if (!(ub - ua >= 2)) return null;
    return { side: 'z1', x0: ua, x1: ub, z: room.z1, top: VIEW_TOP, foot: VIEW_FOOT, out: VIEW_OUT };
  }
  /* The bay itself: the sloped pane (marked `pane`, so meshFor leaves it
   * out and panesFor hands it over), a frame round it with a kick plate at
   * its foot, and the two cheeks that close its ends against the wall. */
  function viewQuads(room, out, pal) {
    var v = room.view;
    if (!v) return;
    if (v.flat) { flatView(room, v, out, pal); return; }
    var zW = v.z - 0.02, zF = v.z - v.out, a = v.x0, b = v.x1, yT = v.top, yB = v.foot;
    var frameC = shade(pal.wall, 0.45);
    /* At height y, where the glass is across the room. */
    function zAt(y) { return zF + (zW - zF) * (y - yB) / (yT - yB); }
    var g = 0.06;                                    // the frame's width
    out.push({ pts: [[a + g, yB + g, zAt(yB + g)], [b - g, yB + g, zAt(yB + g)], [b - g, yT - g, zAt(yT - g)], [a + g, yT - g, zAt(yT - g)]],
               col: PANE_GLASS_2D, pane: true });
    /* The frame, a centimetre into the room off the glass: the foot rail,
     * the head rail, the two stiles, and a mullion every metre or so. */
    function rail(x0, x1, y0, y1) {
      var n = 0.012;
      out.push({ pts: [[x0, y0, zAt(y0) - n], [x1, y0, zAt(y0) - n], [x1, y1, zAt(y1) - n], [x0, y1, zAt(y1) - n]], col: frameC });
    }
    rail(a, b, yB, yB + g); rail(a, b, yT - g, yT);
    rail(a, a + g, yB, yT); rail(b - g, b, yB, yT);
    var bays = Math.max(1, Math.round((b - a) / 1.1));
    for (var k = 1; k < bays; k++) { var mx = a + (b - a) * k / bays; rail(mx - 0.025, mx + 0.025, yB, yT); }
    /* A kick plate along the foot, where boots meet the frame. */
    out.push({ pts: [[a, 0.002, zF - 0.1], [b, 0.002, zF - 0.1], [b, yB + 0.1, zF - 0.01], [a, yB + 0.1, zF - 0.01]], col: '#2b2f33' });
    /* The cheeks: a triangle at each end, wall to glass, in the wall's
     * colour, closing the bay along its length. */
    [a, b].forEach(function (x) {
      out.push({ pts: [[x, yB, zF], [x, yB, zW], [x, yT, zW]], col: shade(pal.wall, 0.8) });
    });
  }

  /* A WINDOW FLAT IN A WALL (2027-01-02, stationwalks.js): the lounges off a
   * long walk, and the ring's own walk. `spans` along the wall, `y0` to `y1`
   * up it. The pane stands a hand off the wall in the room, so that the
   * wall behind it is further than it is (as the bar's); and what is there
   * when the sky is not being drawn is dark glass, not wall. */
  function flatView(room, v, out, pal) {
    var ax = v.side[0] === 'x', s = v.side[1] === '0' ? 1 : -1, at = room[v.side], frameC = shade(pal.wall, 0.45);
    function q(d, a, b, y0, y1, o) {
      o.pts = [[a, y0], [b, y0], [b, y1], [a, y1]].map(function (p) { return ax ? [at + s * d, p[1], p[0]] : [p[0], p[1], at + s * d]; });
      out.push(o);
    }
    v.spans.forEach(function (sp) {
      var a = sp[0], b = sp[1], g = 0.09, n = Math.max(1, Math.round((b - a) / 2.2));
      q(0.03, a, b, v.y0, v.y1, { col: '#05080d' });
      q(0.06, a, b, v.y0, v.y1, { col: PANE_GLASS_2D, pane: true });
      q(0.075, a, b, v.y0 - g, v.y0, { col: frameC }); q(0.075, a, b, v.y1, v.y1 + g, { col: frameC });
      for (var k = 0; k <= n; k++) { var m = a + (b - a) * k / n; q(0.075, m - g / 2, m + g / 2, v.y0 - g, v.y1 + g, { col: frameC }); }
    });
  }
  /* The room whose window the sky is drawn for, from here: your own, or on a
   * long walk the nearest lounge you can see into. */
  function viewRoom(plan, x, z) {
    var here = roomAt(plan, x, z), best = null, bd = 16;
    if (!here || here.view) return here && here.view ? here : null;
    if (!here.walk) return null;
    plan.doors.forEach(function (d) {
      var id = d.a === here.id ? d.b : d.b === here.id ? d.a : null, r = id && plan.rooms.filter(function (q) { return q.id === id; })[0];
      if (!r || !r.view || !r.view.flat) return;
      var n = Math.hypot((d.x0 + d.x1) / 2 - x, (d.z0 + d.z1) / 2 - z);
      if (n < bd) { bd = n; best = r; }
    });
    return best;
  }

  function roomQuads(plan, room, out) {
    var pal = palFor(plan, room), FT = room.bay ? BAY_TILE : TILE;
    if (room.view) viewQuads(room, out, pal);
    for (var x = room.x0; x < room.x1 - 1e-6; x += FT) {
      var x1 = Math.min(room.x1, x + FT);
      for (var z = room.z0; z < room.z1 - 1e-6; z += FT) {
        var z1 = Math.min(room.z1, z + FT);
        var chk = (Math.floor(x / FT) + Math.floor(z / FT)) % 2 ? 1 : 0.9;
        /* No floor over a well (backRooms: the reactor's); dressing.js
         * draws what is down it. */
        var pit = room.pit && x > room.pit[0] - 0.01 && x1 < room.pit[2] + 0.01 && z > room.pit[1] - 0.01 && z1 < room.pit[3] + 0.01;
        if (!pit) out.push({ pts: [[x, 0, z], [x1, 0, z], [x1, 0, z1], [x, 0, z1]], col: shade(pal.floor, chk) });
        out.push({ pts: [[x, room.y1, z], [x, room.y1, z1], [x1, room.y1, z1], [x1, room.y1, z]], col: pal.ceil });
      }
    }
    ['x0', 'x1', 'z0', 'z1'].forEach(function (s) { wallQuads(plan, room, s, out, pal); });
    if (room.kind === 'tube') { tubeQuads(room, out, pal); tubeLights(room, out, pal); return; }
    /* Ceiling light strips down the long axis - not in a room lit by its
     * own lamps (dressing.js noStrip: the bar). */
    if (room.noStrip) return;
    var long = (room.x1 - room.x0) > (room.z1 - room.z0);
    var cx = (room.x0 + room.x1) / 2, cz = (room.z0 + room.z1) / 2, y = room.y1 - 0.02;
    var strip = long
      ? [[room.x0 + 1, y, cz - 0.25], [room.x0 + 1, y, cz + 0.25], [room.x1 - 1, y, cz + 0.25], [room.x1 - 1, y, cz - 0.25]]
      : [[cx - 0.25, y, room.z0 + 1], [cx - 0.25, y, room.z1 - 1], [cx + 0.25, y, room.z1 - 1], [cx + 0.25, y, room.z0 + 1]];
    out.push({ pts: strip, col: '#e8f4ff', bias: -0.05 });
  }

  /* A SEA PLATFORM'S COVERED TUBE (2026-11-02): the room is a box (the
   * walker's collision is boxes), and this dresses it as the tube it is.
   * Chamfer panels across all four long edges make the section an
   * octagon; down both flanks runs a glazed strip, pane by pane between
   * mullions.
   *
   * THE PANES ARE WINDOWS, NOT PICTURES (second round, the same day). The
   * first round painted each pane sea below and sky above, on the belief
   * that the deck view could not draw the world through a wall. Astra:
   * "the walking view can show it through windows though" - and it can:
   * it is how the seat view has always seen out of a cockpit (gl.js
   * queueCockpit). The panes are marked `pane` and left out of the deck's
   * mesh (meshFor); panesFor gives them as their own mesh, which main.js
   * draws depth-only before the deck, so the wall behind each fails the
   * depth test and the world - drawn first, from the walker's eye - is
   * what shows: the swell, the sky, the other domes, the hub.
   *
   * Without a GPU there is no world to see (Walk.draw is the whole
   * picture), so the 2D path fills them with one flat glass colour -
   * not a painted horizon pretending to be the sea. */
  var TUBE_CHAMFER = 0.9;      // m, across each long edge
  var PANE_GLASS_2D = '#2a3b48';
  function tubeQuads(room, out, pal) {
    var alongX = (room.x1 - room.x0) >= (room.z1 - room.z0);
    var a0 = alongX ? room.x0 : room.z0, a1 = alongX ? room.x1 : room.z1;
    var w0 = alongX ? room.z0 : room.x0, w1 = alongX ? room.z1 : room.x1;
    var h = room.y1, c = TUBE_CHAMFER, IN = 0.02;
    /* [along, height, across] to [x, y, z]. */
    function P(al, y, ac) { return alongX ? [al, y, ac] : [ac, y, al]; }
    function quad(pts, col, lit) { out.push({ pts: pts, col: col, lit: !!lit, bias: lit ? 0 : undefined }); }
    var ceilC = shade(pal.ceil, 1.1), floorC = shade(pal.floor, 0.85);
    [[w0, 1], [w1, -1]].forEach(function (wall) {
      var w = wall[0], sd = wall[1];
      /* The chamfers: the wall's top meets the ceiling on a slant, the
       * floor's edge meets the wall on another. */
      quad([P(a0, h - c, w + sd * IN), P(a1, h - c, w + sd * IN), P(a1, h - IN, w + sd * c), P(a0, h - IN, w + sd * c)], ceilC);
      quad([P(a0, c * 0.5, w + sd * IN), P(a1, c * 0.5, w + sd * IN), P(a1, IN, w + sd * c * 0.5), P(a0, IN, w + sd * c * 0.5)], floorC);
      /* The glazing: panes 2.6 m long, 0.35 m mullions, from 1.0 m to
       * 2.25 m up, each in a thin dark frame. Only a glazed tube (your
       * own; seaLayout says why the stubs are not). */
      if (!room.glazed) return;
      var y0 = 1.0, y1 = Math.min(h - c - 0.1, 2.25), off = w + sd * IN * 2, fr = 0.05;
      var frameC = shade(pal.wall, 0.45);
      for (var x = a0 + 1.0; x + 2.6 <= a1 - 1.0; x += 2.95) {
        out.push({ pts: [P(x, y0, off), P(x + 2.6, y0, off), P(x + 2.6, y1, off), P(x, y1, off)],
                   col: PANE_GLASS_2D, pane: true });
        /* The frame: four strips just proud of the wall round the pane, so
         * the edge of the view is a window's edge and not a hole's. */
        var fo = w + sd * IN * 1.5;
        [[x - fr, y0 - fr, x + 2.6 + fr, y0], [x - fr, y1, x + 2.6 + fr, y1 + fr],
         [x - fr, y0, x, y1], [x + 2.6, y0, x + 2.6 + fr, y1]].forEach(function (s) {
          quad([P(s[0], s[1], fo), P(s[2], s[1], fo), P(s[2], s[3], fo), P(s[0], s[3], fo)], frameC);
        });
      }
    });
  }
  /* THE TUBE'S LIGHTS (2026-11-02, second round). It had the generic
   * room's ceiling strip: one self-lit plate half a metre wide and the
   * whole 120 m long, which from one end of the tube is a hard white
   * wedge converging on the far door - Astra's frames read it as a solid
   * triangle, not a light. A tube is lit the way a real walkway is: a
   * fitting every bay (one per pane, so the lights and the glazing keep
   * the same rhythm), each a bright lens in two soft rings that step down
   * to the ceiling's own colour, and a pool on the floor under it, lighter
   * in the middle. A run of separate lamps reads as lamps at any distance
   * and has no edge long enough to become a wedge. Flat-coloured faces
   * only, so the 2D path draws the same thing. */
  function tubeLights(room, out, pal) {
    var alongX = (room.x1 - room.x0) >= (room.z1 - room.z0);
    var a0 = alongX ? room.x0 : room.z0, a1 = alongX ? room.x1 : room.z1;
    var mid = alongX ? (room.z0 + room.z1) / 2 : (room.x0 + room.x1) / 2, h = room.y1;
    function P(al, y, ac) { return alongX ? [al, y, ac] : [ac, y, al]; }
    function rect(cA, cW, hA, hW, y, col, lit) {
      out.push({ pts: [P(cA - hA, y, cW - hW), P(cA + hA, y, cW - hW), P(cA + hA, y, cW + hW), P(cA - hA, y, cW + hW)],
                 col: col, lit: !!lit, bias: lit ? -0.05 : -0.01 });
    }
    var outer = shade(pal.ceil, 1.28), inner = shade(pal.ceil, 1.75), lens = '#fff4e2';
    var pool1 = shade(pal.floor, 1.12), pool2 = shade(pal.floor, 1.24);
    /* On the pane rhythm of tubeQuads (2.95 m from 1 m in), at each
     * pane's middle; a short stub gets one every bay the same way. */
    for (var x = a0 + 1.0; x + 2.6 <= a1 - 1.0; x += 2.95) {
      var cA = x + 1.3;
      rect(cA, mid, 0.95, 0.42, h - 0.012, outer, true);
      rect(cA, mid, 0.80, 0.22, h - 0.020, inner, true);
      rect(cA, mid, 0.65, 0.09, h - 0.030, lens, true);
      rect(cA, mid, 1.30, 1.30, 0.004, pool1, false);
      rect(cA, mid, 0.80, 0.80, 0.008, pool2, false);
    }
  }

  /* The panes of every glazed room, as one mesh in the plan's metres (the
   * same { v, f, c } as meshFor), for main.js to draw depth-only: the
   * windows the world is seen through. Null when there are none. */
  function panesFor(plan) {
    if (plan._panes !== undefined) return plan._panes;
    var m = { v: [], f: [], c: [] };
    plan.rooms.forEach(function (r) {
      if (!r.view && (r.kind !== 'tube' || !r.glazed)) return;
      var qs = [];
      if (r.view) viewQuads(r, qs, palFor(plan, r));
      else tubeQuads(r, qs, palFor(plan, r));
      qs.forEach(function (q) {
        if (!q.pane) return;
        var n = m.v.length;
        q.pts.forEach(function (p) { m.v.push([p[0], p[1], p[2]]); });
        for (var i = 1; i + 1 < q.pts.length; i++) { m.f.push([n, n + i, n + i + 1]); m.c.push('#000000'); }
      });
    });
    plan._panes = m.f.length ? m : null;
    return plan._panes;
  }

  /* ---- THE SKY THROUGH THE BAR'S GLASS, TURNED TO THE PLANET (2026-12-23) ----
   * Filming 1.9.0-a found the planet in the bar's window at about 15 of 139
   * stations. The reason is in sim.js stationBasis: a station's up is its
   * ORBIT NORMAL, not the way out from the planet (the note on barView
   * above had that wrong), so the planet lies on the deck's horizon, and
   * which way round the horizon depends on how the berth's deck is turned.
   * At most stations the window looked the other way.
   *
   * The deck plan is not laid inside the station model (main.js
   * barViewWorld leaves the model out of the world behind the glass for
   * exactly that reason), so where the bar is on the hull is ours to say:
   * it is on the side that faces the planet. That is done by turning the
   * world drawn behind the glass, not the deck: the frame handed back here
   * is the deck's frame turned so that the planet's centre is straight out
   * of the window and below it, its top edge VIEW_LIMB under level, stars
   * above. Nothing else on the deck moves - not the ship, the lifts, the
   * berths or the doors - and only the world seen through this pane uses
   * it. The turn is the smallest one that does it, so the rest of the sky
   * is moved as little as it can be, and it holds as the station orbits
   * (the planet keeps its place in the station's frame).
   *
   * `F` is the deck's frame ({ pos, right, up, fwd }, deck x, y, z), `room`
   * the bar (room.view, barView), `toPlanet` the direction from the station
   * to the planet's centre in world axes, `angR` the planet's angular
   * radius from there. Pure arithmetic, so it is tested without a screen. */
  var VIEW_LIMB = 10 * Math.PI / 180;
  function viewOut(v) {
    if (v.planet) v = { side: v.planet };            // a flat window has the planet on the deck's own planet side
    return v.side === 'z0' ? [0, 0, -1] : v.side === 'x1' ? [1, 0, 0] : v.side === 'x0' ? [-1, 0, 0] : [0, 0, 1];
  }
  function viewSky(F, room, toPlanet, angR) {
    var v = room && room.view;
    if (!v || !F || !toPlanet) return null;
    function vec(o) { return [o.x, o.y, o.z]; }
    function obj(a) { return { x: a[0], y: a[1], z: a[2] }; }
    function norm(a) { var l = Math.hypot(a[0], a[1], a[2]); return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : null; }
    function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
    function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
    var R = vec(F.right), U = vec(F.up), Fw = vec(F.fwd);
    function world(d) { return [R[0] * d[0] + U[0] * d[1] + Fw[0] * d[2], R[1] * d[0] + U[1] * d[1] + Fw[1] * d[2], R[2] * d[0] + U[2] * d[1] + Fw[2] * d[2]]; }
    /* Out of the window and down: the planet's centre this far below level
     * puts its top edge VIEW_LIMB below it; straight down at the most. */
    var o = viewOut(v), dip = Math.min(Math.PI / 2, Math.max(0, angR || 0) + VIEW_LIMB);
    var t = norm(world([o[0] * Math.cos(dip), -Math.sin(dip), o[2] * Math.cos(dip)]));
    var p = norm(vec(toPlanet));
    if (!t || !p) return null;
    var k = cross(t, p), s = Math.hypot(k[0], k[1], k[2]), c = dot(t, p);
    var ang;
    if (s < 1e-9) {
      if (c > 0) return { pos: F.pos, right: F.right, up: F.up, fwd: F.fwd };
      k = R; ang = Math.PI;                          // straight behind: any axis across it
    } else { k = [k[0] / s, k[1] / s, k[2] / s]; ang = Math.atan2(s, c); }
    var cs = Math.cos(ang), sn = Math.sin(ang);
    function turn(a) {                               // Rodrigues, about k
      var kx = cross(k, a), kd = dot(k, a) * (1 - cs);
      return [a[0] * cs + kx[0] * sn + k[0] * kd, a[1] * cs + kx[1] * sn + k[1] * kd, a[2] * cs + kx[2] * sn + k[2] * kd];
    }
    return { pos: F.pos, right: obj(turn(R)), up: obj(turn(U)), fwd: obj(turn(Fw)) };
  }

  function boxQuads(b, y0, y1, col, out) {
    var x0 = b[0], z0 = b[1], x1 = b[2], z1 = b[3];
    out.push({ pts: [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], col: shade(col, 1.15) });
    out.push({ pts: [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], col: shade(col, 0.8) });
    out.push({ pts: [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], col: shade(col, 0.8) });
    out.push({ pts: [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], col: shade(col, 0.9) });
    out.push({ pts: [[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], col: shade(col, 0.9) });
  }

  /* A hatch: a door-shaped panel on the berth's outer wall, lit when it is
   * one of yours. */
  function hatchQuads(it, room, out) {
    var x = it.x < (room.x0 + room.x1) / 2 ? room.x0 + 0.02 : room.x1 - 0.02;
    var z = it.z, col = it.kind === 'mine' ? '#7fd6c0' : it.kind === 'fleet' ? '#d9a521' : it.kind === 'other' ? '#9aa6b4' : '#556';
    out.push({ pts: [[x, 0, z - 1.1], [x, 0, z + 1.1], [x, 2.6, z + 1.1], [x, 2.6, z - 1.1]], col: '#1a1e24', bias: -0.03 });
    out.push({ pts: [[x, 2.62, z - 1.2], [x, 2.62, z + 1.2], [x, 2.8, z + 1.2], [x, 2.8, z - 1.2]], col: col, bias: -0.04 });
  }

  /* `extra`: more polygons for the painter's sort, in the plan's metres —
   * the people on the deck when there is no GPU to draw them (npc.js,
   * 2026-10-25). Each is { pts: [[x,y,z] …], col }. */
  function draw(ctx, w, W, H, extra) {
    var plan = w.plan, c = camera(w, W, H);
    ctx.fillStyle = '#05070a';
    ctx.fillRect(0, 0, W, H);
    /* The room you are in, the rooms its doors open on, and the rooms
     * theirs open on — two doors deep, so a berth seen across the spine
     * through two open doors is a room and not a black hole. Further than
     * that is behind a wall from anywhere in this plan. */
    var here = roomOf(w);
    var show = {};
    function open(id) {
      plan.doors.forEach(function (d) {
        /* A sliding door that is shut is a wall: nothing shows through
         * it (and a bay behind one is a great many plates to sort). */
        if (d.slide && d.open < 0.02) return;
        if (d.a === id) show[d.b] = true;
        if (d.b === id) show[d.a] = true;
      });
    }
    /* The fab floor says which of its own rooms are in view (fabfloor.js). */
    if (plan.float) show = {};
    else if (here) {
      show[here.id] = true;
      open(here.id);
      Object.keys(show).forEach(open);
    } else plan.rooms.forEach(function (r) { show[r.id] = true; });
    var quads = plan.float ? global.FabFloor.quadsNear(plan, w) : [];
    plan.rooms.forEach(function (r) { if (show[r.id]) roomQuads(plan, r, quads); });
    plan.items.forEach(function (it) {
      var r = roomAt(plan, it.x, it.z);
      if (!r || !show[r.id]) return;
      if (it.term) termQuads(it, quads);
      else if (it.counter && !it.prop) boxQuads(it.counter, 0, 1.05, it.kind === 'bar' ? '#6b4a33' : '#3f5560', quads);
      if ((it.ship || it.other) && !it.bay) hatchQuads(it, r, quads);
      if (it.kind === 'berthlift' || it.kind === 'fablift' || it.kind === 'padshuttle') liftQuads(it, quads);
      if (it.kind === 'deckway') deckwayQuads(it, r, quads);
      /* A fault aboard (faults.js, 2026-12-30): the flat view has no wall
       * mark (shipdeck.js faultMark is the card's), so a small box at the
       * same spot, hot until hands have patched it and grey after. */
      if (it.kind === 'fault') boxQuads([it.x - 0.09, it.z - 0.09, it.x + 0.09, it.z + 0.09], 0.92, 1.1, it.tag === 'Patched' ? '#7d8792' : '#ff7a2e', quads);
    });
    if (plan.dress) Object.keys(show).forEach(function (id) {
      var dq = plan.dress[id];
      if (dq) for (var di = 0; di < dq.length; di++) quads.push(dq[di]);
    });
    /* The door leaves and the berth signs (liveQuads), room by room. */
    if (plan.bays) liveQuads(plan).forEach(function (q) { if (show[q.room]) quads.push(q); });
    if (extra) for (var e = 0; e < extra.length; e++) quads.push(extra[e]);
    /* Far to near. */
    quads.forEach(function (q) {
      var m = [0, 0, 0];
      q.pts.forEach(function (p) { m[0] += p[0]; m[1] += p[1]; m[2] += p[2]; });
      var n = q.pts.length;
      var dx = m[0] / n - c.eye[0], dy = m[1] / n - c.eye[1], dz = m[2] / n - c.eye[2];
      q.d = Math.sqrt(dx * dx + dy * dy + dz * dz) + (q.bias || 0);
    });
    quads.sort(function (a, b) { return b.d - a.d; });
    for (var i = 0; i < quads.length; i++) {
      var s = project(c, quads[i].pts);
      if (!s) continue;
      /* Distance haze: far plates darker, so depth reads. */
      var fog = Math.max(0.35, 1 - quads[i].d / 60);
      ctx.fillStyle = quads[i].col;
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.moveTo(s[0].x, s[0].y);
      for (var k = 1; k < s.length; k++) ctx.lineTo(s[k].x, s[k].y);
      ctx.closePath();
      ctx.fill();
      if (fog < 1) { ctx.fillStyle = 'rgba(5,7,10,' + (1 - fog).toFixed(3) + ')'; ctx.fill(); }
      ctx.strokeStyle = 'rgba(0,0,0,0.18)';
      ctx.lineWidth = 0.6;
      ctx.stroke();
    }
    /* Labels over the things you can use in the room you are in — a label
     * from the next room would float through the wall between. */
    ctx.font = 'bold 11px ui-monospace, monospace';
    ctx.textAlign = 'center';
    plan.items.forEach(function (it) {
      var r = itemRoom(plan, it), ty = plan.float ? it.labelY : 2.4;
      if (it.silent || !r || (here && r !== here)) return;
      var p = project(c, [[it.x, ty, it.z], [it.x, ty, it.z], [it.x, ty, it.z]]);
      var cs = toCam(c, [it.x, ty, it.z]);
      if (!p || cs.d < 0.3 || cs.d > 30) return;
      ctx.fillStyle = it === w.near ? '#ffe9a8' : 'rgba(180,240,255,0.75)';
      /* Clear of the title band and the use-prompt (labelClear). */
      var ly = labelClear(p[0].x, p[0].y, ctx.measureText((it !== w.near && it.tag || it.label)).width, walkReserved(W, H, w.near));
      ctx.strokeStyle = 'rgba(4,10,14,0.85)'; ctx.lineWidth = 3; ctx.lineJoin = 'round';
      ctx.strokeText((it !== w.near && it.tag || it.label), p[0].x, ly);
      ctx.fillText((it !== w.near && it.tag || it.label), p[0].x, ly);
    });
    ctx.textAlign = 'left';
    /* A dot where you are looking. */
    ctx.fillStyle = 'rgba(220,240,255,0.7)';
    ctx.beginPath(); ctx.arc(W / 2, H / 2, 2, 0, Math.PI * 2); ctx.fill();
    return { room: here };
  }

  /* ---- the station deck as one mesh, for the GPU (2026-10-25) ------------
   * The same plates draw() paints — floors, ceilings, the walls cut for
   * their doors, the trim, the light strips, the counters and the hatches —
   * in the renderer's mesh format ({ v, f, c }, '!' for a self-lit face),
   * so a station deck can be drawn on the world layer the way your own
   * ship's rooms are, and the people standing in it (npcgl.js) can be
   * depth-tested against its walls. Every room, not just the ones near you:
   * the GPU does not mind, and a closed building is what keeps the world
   * outside from showing through a far doorway. Built once per plan. */
  function hexOf(col) {
    if (col.charAt(0) === '#') return col;
    var m = /rgb\((\d+),(\d+),(\d+)\)/.exec(col);
    if (!m) return '#808080';
    return '#' + [m[1], m[2], m[3]].map(function (n) { return ('0' + (+n).toString(16)).slice(-2); }).join('');
  }
  /* MATERIAL CODES for gl.js surfMat (its comment lists what each looks
   * like). A quad's `mat` is one of these names: dressing.js sets it from
   * the palette a prop is built from, and meshFor sets a room's floor. */
  var SURF_MAT = { tile: 1, wood: 2, woodfloor: 3, vinyl: 4, paint: 5, rust: 6, pipe: 7,
                   brass: 8, board: 9, cloth: 10, plain: 11, laminate: 12 };
  var FLOOR_MAT = { concourse: 'tile', crewhall: 'tile', bar: 'woodfloor', datacenter: 'tile' };
  /* A quad's own metres: u along pts[0]->pts[1], v square to it in the
   * quad's plane, shifted so both start at 0; and its width and height. */
  function quadUV(pts) {
    var o = pts[0], a = [pts[1][0] - o[0], pts[1][1] - o[1], pts[1][2] - o[2]];
    var la = Math.hypot(a[0], a[1], a[2]) || 1, u = [a[0] / la, a[1] / la, a[2] / la];
    var e = pts[pts.length - 1], b = [e[0] - o[0], e[1] - o[1], e[2] - o[2]];
    var bu = b[0] * u[0] + b[1] * u[1] + b[2] * u[2];
    var w = [b[0] - u[0] * bu, b[1] - u[1] * bu, b[2] - u[2] * bu];
    var lw = Math.hypot(w[0], w[1], w[2]) || 1, v = [w[0] / lw, w[1] / lw, w[2] / lw];
    var uv = pts.map(function (p) {
      var d = [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
      return [d[0] * u[0] + d[1] * u[1] + d[2] * u[2], d[0] * v[0] + d[1] * v[1] + d[2] * v[2]];
    });
    var u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    uv.forEach(function (t) { u0 = Math.min(u0, t[0]); u1 = Math.max(u1, t[0]); v0 = Math.min(v0, t[1]); v1 = Math.max(v1, t[1]); });
    return uv.map(function (t) { return [t[0] - u0, t[1] - v0, u1 - u0, v1 - v0]; });
  }
  /* `part` 'interior' (2026-12-21): everything but the station's own bays
   * - their floors, walls, panels and dressing. With the GPU a bay is the
   * station model's own (main.js bayWalkWorld) and only its fittings are
   * the deck's (bayMesh); the 2D painter still draws the box. */
  function meshFor(plan, part) {
    var inner = part === 'interior' && plan.bays;
    if (inner && plan._meshIn) return plan._meshIn;
    if (!inner && plan._mesh) return plan._mesh;
    var quads = [];
    /* The trim stripe lies ON its wall. The painter's sort kept it in front
     * with a bias; a depth buffer needs it actually in front, so it is
     * stood a centimetre off the wall into the room, or the two flicker. */
    /* AND EVERY WALL STANDS A FEW MILLIMETRES INTO ITS OWN ROOM (2026-11-02).
     * Astra, at the bar on Downwell Bunker's concourse: "the door is
     * glitchy". Two rooms that share a wall each build that wall at the
     * same plane — the concourse's x0 and the bar's x1 are both x = -13 —
     * and the GPU culls nothing, so the two faces were drawn at one depth
     * and fought for every pixel round the doorway, the light concourse
     * wall and the dark bar wall flickering through each other as you
     * moved. Stood WALL_INSET into its own room, each room's wall is the
     * nearer one from inside that room, and the fight is over. The trim
     * stays a centimetre further in still, in front of its own wall. */
    var WALL_INSET = 0.006;
    var onPlane = function (q, r) {
      var axes = [['x', 0, r.x0, 1], ['x', 0, r.x1, -1], ['z', 2, r.z0, 1], ['z', 2, r.z1, -1]];
      for (var a = 0; a < axes.length; a++) {
        var k = axes[a][1], at = axes[a][2];
        if (q.pts.every(function (p) { return Math.abs(p[k] - at) < 1e-6; })) return axes[a];
      }
      return null;
    };
    plan.rooms.forEach(function (r) {
      if (inner && r.bay) return;
      var from = quads.length;
      if (inner && r.kind === 'stair') { stairQuads(plan, r, 0, quads); return; }
      roomQuads(plan, r, quads);
      /* The room's own floor, in its own material (gl.js surfMat): tiles
       * in the concourse and the crew hall, boards in the bar. The rest
       * are decks, plated (and laid in hexes on the Syndicate's). The
       * Syndicate's concourse is deck too: hex plate, not tile. */
      var fm = FLOOR_MAT[r.kind];
      if (fm === 'tile' && plan.livery === 'syn') fm = null;
      if (fm) for (var fq = from; fq < quads.length; fq++) {
        var Q = quads[fq];
        if (!Q.mat && !Q.lit && !Q.bias && Q.pts.every(function (p) { return Math.abs(p[1]) < 0.02; })) Q.mat = fm;
      }
      for (var w0 = from; w0 < quads.length; w0++) {
        if (quads[w0].bias) continue;            // the trim: its own centimetre, below
        var ax = onPlane(quads[w0], r);
        if (!ax) continue;
        quads[w0].pts = quads[w0].pts.map(function (p) { var q = p.slice(); q[ax[1]] += ax[3] * WALL_INSET; return q; });
      }
      for (var i = from; i < quads.length; i++) {
        if (!quads[i].bias || quads[i].bias > -0.01 || quads[i].bias < -0.03) continue;
        quads[i].pts = quads[i].pts.map(function (p) {
          var q = p.slice();
          if (Math.abs(q[0] - r.x0) < 1e-6) q[0] += 0.012; else if (Math.abs(q[0] - r.x1) < 1e-6) q[0] -= 0.012;
          if (Math.abs(q[2] - r.z0) < 1e-6) q[2] += 0.012; else if (Math.abs(q[2] - r.z1) < 1e-6) q[2] -= 0.012;
          return q;
        });
      }
    });
    plan.items.forEach(function (it) {
      var r = roomAt(plan, it.x, it.z);
      if (!r || (inner && r.bay)) return;
      if (it.term) termQuads(it, quads);
      else if (it.counter && !it.prop) boxQuads(it.counter, 0, 1.05, it.kind === 'bar' ? '#6b4a33' : '#3f5560', quads);
      /* A station's own berth has no hatch in its wall: the ship is in
       * the room (and who that is changes; this mesh is built once). */
      if ((it.ship || it.other) && !it.bay) hatchQuads(it, r, quads);
      if (it.kind === 'berthlift' || it.kind === 'fablift' || it.kind === 'padshuttle') liftQuads(it, quads);
      if (it.kind === 'deckway') deckwayQuads(it, r, quads);
    });
    var bayIds = {};
    /* From the spine, a lift's door opens on its car. */
    if (inner) plan.bays.forEach(function (b) { bayIds[b.id] = true; if (b.door && !b.stair && b.bay.link === 'lift' && !b.bay.airless) carQuads(b.door, b.side < 0 ? -1 : 1, quads); });
    if (plan.dress) Object.keys(plan.dress).forEach(function (id) {
      if (bayIds[id]) return;
      plan.dress[id].forEach(function (q) { quads.push(q); });
    });
    /* Each face's material (gl.js surfMat) and, per vertex, where on its
     * own quad it is in metres - u along the quad's first edge, v across
     * it, and the quad's width and height - so the shader lays a plank,
     * a tile or a booth's buttons on the quad itself. */
    if (inner) { plan._meshIn = quadsToMesh(quads); return plan._meshIn; }
    plan._mesh = quadsToMesh(quads);
    return plan._mesh;
  }
  function quadsToMesh(quads) {
    var m = { v: [], f: [], c: [], mat: [], uvq: [] };
    quads.forEach(function (q) {
      /* A pane is a window, not a plate: see tubeQuads and panesFor. */
      if (q.pane) return;
      var col = hexOf(q.col), lit = q.lit || col.toLowerCase() === '#e8f4ff' || (q.bias || 0) <= -0.04;
      var n = m.v.length, mc = SURF_MAT[q.mat] || 0;
      q.pts.forEach(function (p) { m.v.push([p[0], p[1], p[2]]); });
      /* A floor is laid in many quads, so its tiles and boards are set out
       * in the deck's own metres (x along, z across) and run on unbroken
       * from quad to quad; everything else on its own quad. */
      if (q.mat === 'tile' || q.mat === 'woodfloor') q.pts.forEach(function (p) { m.uvq.push([p[0], p[2], 1000, 999]); });
      else quadUV(q.pts).forEach(function (t) { m.uvq.push(t); });
      for (var i = 1; i + 1 < q.pts.length; i++) { m.f.push([n, n + i, n + i + 1]); m.c.push((lit ? '!' : '') + col); m.mat.push(mc); }
    });
    return m;
  }

  /* ---- WHAT CHANGES ON A STATION'S OWN BERTHS (2026-12-21) ------------------
   * The deck's mesh is built once per plan and is the building. Three
   * things on it move, and they are kept out of it: the leaves of the
   * sliding doors, the sign over each berth's door, and nothing else.
   * liveQuads builds them (each tagged with the room it is seen from, for
   * the 2D painter), liveMesh hands them to the GPU; both are cached until
   * a door moves or a berth changes hands (plan._live = null).
   *
   * THE SIGN. Astra: "Berths should be labeled with whose ship is docked
   * there, or if it is empty, when on foot. Ship ID number, and the name
   * of the captain." Written on the wall in the deck's own stroke letters
   * (dressing.js FONT), not as words floated over the view: a sign on a
   * wall is hidden by what stands in front of it and is still there from
   * the seat and the chase camera, which words on the 2D canvas are not.
   * Twice a berth: over its door on the spine, where you choose a door,
   * and over the same door inside, large enough to read from the stand. */
  function strokeText(out, P, str, u, v, h, d, col, room) {
    var F = global.Dressing && global.Dressing.FONT;
    if (!F) return;
    var cw = h * 0.95, k = h / 6, wd = h * 0.11, x = u - (str.length * cw - h * 0.28) / 2;
    for (var i = 0; i < str.length; i++, x += cw) {
      var g = F[str.charAt(i)];
      if (!g) continue;
      g.split('|').forEach(function (line) {
        var pts = line.split(' ').map(function (p) { var xy = p.split(','); return [x + xy[0] * k * 0.68, v + xy[1] * k]; });
        for (var j = 0; j + 1 < pts.length; j++) {
          var a = pts[j], b = pts[j + 1], du = b[0] - a[0], dv = b[1] - a[1], L = Math.hypot(du, dv) || 1;
          /* Square ends, a half-width past each point, so a corner closes. */
          var eu = du / L * wd / 2, ev = dv / L * wd / 2, nu = -dv / L * wd / 2, nv = du / L * wd / 2;
          out.push({ pts: [P(a[0] - eu + nu, a[1] - ev + nv, d), P(b[0] + eu + nu, b[1] + ev + nv, d),
                           P(b[0] + eu - nu, b[1] + ev - nv, d), P(a[0] - eu - nu, a[1] - ev - nv, d)],
                     col: col, lit: true, bias: -0.05, room: room });
        }
      });
    }
  }
  /* A wall seen from the room it faces, as dressing.js wallPoint has it:
   * u along it left to right, v up, d out into the room. */
  function wallP(wallX, into, z0) {
    return into > 0 ? function (u, v, d) { return [wallX + d, v, z0 + u]; }
                    : function (u, v, d) { return [wallX - d, v, z0 - u]; };
  }
  function signTall(lines, h) { return h * 1.25 + (lines.length - 1) * (h + h * 0.55) + h * 0.55 * 2; }
  function signOn(out, P, lines, col, top, h, room) {
    var gap = h * 0.55, wide = 0;
    lines.forEach(function (ln, i) { wide = Math.max(wide, ln.length * (i ? h : h * 1.25) * 0.95); });
    var tall = h * 1.25 + (lines.length - 1) * (h + gap) + gap * 2;
    out.push({ pts: [P(-wide / 2 - h, top - tall, 0.05), P(wide / 2 + h, top - tall, 0.05), P(wide / 2 + h, top, 0.05), P(-wide / 2 - h, top, 0.05)],
               col: '#0b0d10', bias: -0.02, room: room });
    /* A rule of the sign's own colour along its foot: lit, so an empty
     * berth's green and a stranger's amber read from further off than
     * their letters do. */
    out.push({ pts: [P(-wide / 2 - h, top - tall, 0.06), P(wide / 2 + h, top - tall, 0.06), P(wide / 2 + h, top - tall + h * 0.14, 0.06), P(-wide / 2 - h, top - tall + h * 0.14, 0.06)],
               col: col, lit: true, bias: -0.05, room: room });
    var y = top - gap;
    lines.forEach(function (ln, i) {
      var lh = i ? h : h * 1.25;
      y -= lh;
      strokeText(out, P, ln, 0, y, lh, 0.07, i ? col : '#f2f6fa', room);
      y -= gap;
    });
  }
  function liveQuads(plan) {
    if (plan._live) return plan._live;
    var out = [];
    (plan.bays || []).forEach(function (br) {
      var d = br.door;
      if (!d) return;
      var into = br.side < 0 ? -1 : 1, zc = (d.z0 + d.z1) / 2;
      if (br.sign) {
        /* Over the door on the spine (the spine is on the side the bay is
         * not), and over it inside, where a bay has the height. */
        if (br.hall) signOn(out, wallP(br.hall.at, -into, zc), br.sign.lines, br.sign.col, BAY_SPINE_H - 0.12, 0.2, br.hall.a);
        else signOn(out, wallP(d.at, -into, zc), br.sign.lines, br.sign.col, BAY_SPINE_H - 0.12, 0.2, d.a === br.id ? d.b : d.a);
        /* The one in the bay stands on the roof of the berth's lock
         * (bayFitQuads; GATE_SIGN_UP over it, on two posts), its foot at
         * one height whatever it says: letters 0.7 m tall, the size that
         * was read across Threshold Dock's bay from the next berth's
         * stand. It used to hang as high as the bay's box was tall; the
         * box is not drawn any more and the lock is what it is fixed to. */
        var big = 0.7, from = out.length;
        signOn(out, wallP(d.at, into, zc), br.sign.lines, br.sign.col, BAY_SPINE_H + GATE_WALL + GATE_SIGN_UP + signTall(br.sign.lines, big), big, br.id);
        for (var q = from; q < out.length; q++) out[q].bay = br.index;
      }
      var lf = out.length;
      doorLeaves(out, d);
      for (var q2 = lf; q2 < out.length; q2++) out[q2].leaf = br.index;
      /* At the head of a stair the door is over the deck it is reached from:
       * the leaves as the bay has them, and again as the stair does. */
      if (br.stair) {
        var up = [];
        doorLeaves(up, d);
        for (q2 = lf; q2 < out.length; q2++) out[q2].bay = br.index;
        up.forEach(function (q) { q.pts = q.pts.map(function (p) { return [p[0], p[1] + br.level, p[2]]; }); q.dup = q.dup || false; q.stair = true; out.push(q); });
      }
    });
    plan._live = out;
    plan._liveMesh = null;
    plan._liveSel = {};
    return out;
  }
  /* Two leaves that part from the middle into the wall, a hazard band
   * across each and a lamp strip down its meeting edge: red shut, green
   * once it is a way through. Drawn as thin slabs proud of both walls,
   * tagged for both rooms. */
  function doorLeaves(out, d) {
    if (d.open >= 0.999) return;
    var g0 = d.axis === 'x' ? d.z0 : d.x0, g1 = d.axis === 'x' ? d.z1 : d.x1, half = (g1 - g0) / 2, vis = half * (1 - d.open);
    var T = 0.09, lamp = d.shut ? '#ff5a4a' : '#4dff7a';
    function Q(al, y, off) { return d.axis === 'x' ? [d.at + off, y, al] : [al, y, d.at + off]; }
    [[g0, g0 + vis, 1], [g1 - vis, g1, -1]].forEach(function (lf) {
      [[T, d.a], [-T, d.b], [-T, d.a], [T, d.b]].forEach(function (f, k) {
        /* Each face twice, once for each room's list: the painter shows a
         * quad only with its room, and both rooms see both leaves. The GPU
         * takes the first pair (liveMesh). */
        var dup = k > 1, off = f[0];
        out.push({ pts: [Q(lf[0], 0, off), Q(lf[1], 0, off), Q(lf[1], d.h, off), Q(lf[0], d.h, off)], col: '#3a4048', room: f[1], dup: dup });
        out.push({ pts: [Q(lf[0], 1.0, off * 1.1), Q(lf[1], 1.0, off * 1.1), Q(lf[1], 1.25, off * 1.1), Q(lf[0], 1.25, off * 1.1)],
                   col: '#d9a521', bias: -0.02, room: f[1], dup: dup });
        var e = lf[2] > 0 ? lf[1] : lf[0];
        out.push({ pts: [Q(e - lf[2] * 0.12, 0.2, off * 1.15), Q(e, 0.2, off * 1.15), Q(e, d.h - 0.2, off * 1.15), Q(e - lf[2] * 0.12, d.h - 0.2, off * 1.15)],
                   col: lamp, lit: true, bias: -0.05, room: f[1], dup: dup });
      });
      /* The meeting edge, seen once the leaves have parted. */
      var ed = lf[2] > 0 ? lf[1] : lf[0];
      out.push({ pts: [Q(ed, 0, -T), Q(ed, 0, T), Q(ed, d.h, T), Q(ed, d.h, -T)], col: '#262b31', room: d.a });
    });
  }
  /* `sel`: nothing for all of it (the old deck); 'interior' for what is
   * seen from the spine (its signs, every door's leaves); a berth's index
   * for what is seen from in that bay (its sign, its door's leaves). */
  function liveMesh(plan, sel) {
    if (!plan.bays) return null;
    var q = liveQuads(plan), m;
    if (sel === undefined) {
      if (!plan._liveMesh) plan._liveMesh = quadsToMesh(q.filter(function (x) { return !x.dup; }));
      m = plan._liveMesh;
    } else {
      m = plan._liveSel[sel];
      if (!m) m = plan._liveSel[sel] = quadsToMesh(q.filter(function (x) {
        if (x.dup) return false;
        return sel === 'interior' ? x.bay === undefined : (x.bay === sel || x.leaf === sel);
      }));
    }
    return m.f.length ? m : null;
  }
  /* ---- A BERTH'S FITTINGS IN THE STATION'S OWN BAY (2026-12-21) ----------
   * Astra, the day the permanent bays went in: "These berths spawn in
   * around the ship once it is moved on rail to its destination. The
   * interiors of stations have no actual geometry which is walkable.
   * Perhaps once the ship is in its berthed area, you can have a door OPEN
   * to the market/rest of station."
   *
   * The bay was permanent but it was still a box of the deck's, drawn in
   * place of the station model's berth the moment she docked. So with the
   * GPU the box is not drawn at all (meshFor 'interior'): the berth is the
   * model's, the one the rail carried her into. What the deck adds to it
   * is what a station would bolt to a berth, the same at every berth
   * whoever is in it:
   *   the lock     the 12 m of spine behind the berth's door, as a module
   *                standing at the edge of the stand, the sliding door in
   *                its face, the berth's sign on its roof, the lift panel
   *                beside the door;
   *   the gangway  a deck from that door to the park point and along the
   *                stand's keel line, because the model's own floor is a
   *                pad some 20 m across at most berths and nothing at all
   *                at others (measured: main.js walkBerths);
   *   the arm      the lock's trunk back to the station's structure.
   * MEASURED FIRST (doctrine 6): cast astern of every berth of kawartha's
   * nine station models, most have NO wall within 300 m - a bay is an open
   * volume with a pad in it - so "a door in the bay's wall" does not exist
   * to be opened; and where there is a wall (a ground pad site's, 10 m
   * astern) it is nearer than a hull is long. Hence a module of its own,
   * on whichever side of the stand has the room (bay.turn).
   * AND SINCE 2026-12-31 THE MODULE IS THE END OF SOMETHING. It stood alone
   * with the spine behind its door, a room bigger than itself. "No wall"
   * is only true astern: where there is a flat one in reach on the beam the
   * module stands against it, at the end of a covered walkway (wayQuads);
   * anywhere else it is the head of a lift (carQuads).
   * One mesh per berth, in the plan's metres; main.js draws each in the
   * frame that stands its bay on the real berth (bayFrame). */
  function bayFitQuads(plan, br, out, shut) {
    var d = br.door;
    if (!d) return;
    var into = br.side < 0 ? -1 : 1, wx = d.at, zc = (d.z0 + d.z1) / 2, hw = (d.z1 - d.z0) / 2;
    var lift = !!(br.bay && br.bay.link === 'lift' && !br.bay.airless), way = br.bay && br.bay.way, stair = br.stair || null, len = lift ? LIFT_LEN : GATE_LEN;
    var z0 = zc - len / 2, z1 = zc + len / 2, H = BAY_SPINE_H + GATE_WALL, lo = -0.45;
    /* Against an uneven wall its back goes on to the wall's furthest. */
    var far = wx - into * SPINE_W, back = far - into * (GATE_WALL + (way ? way.deep + 0.3 : 0));
    var spine = plan.rooms.filter(function (r) { return r.id === d.a || r.id === d.b; }).filter(function (r) { return r !== br; })[0];
    var pal = palFor(plan, spine || br), shell = '#4d565f', dark = '#2c3238';
    function X(x, y, za, zb, yb) { return [[x, y, za], [x, y, zb], [x, yb, zb], [x, yb, za]]; }
    function Zq(z, xa, xb, y, yb) { return [[xa, y, z], [xb, y, z], [xb, yb, z], [xa, yb, z]]; }
    function Yq(y, xa, xb, za, zb) { return [[xa, y, za], [xb, y, za], [xb, y, zb], [xa, y, zb]]; }
    /* The shell: its face to the bay with the doorway in it, the ends, the
     * back, the roof and the skirt under it. */
    out.push({ pts: X(wx, lo, z0, zc - hw, H), col: shell });
    out.push({ pts: X(wx, lo, zc + hw, z1, H), col: shell });
    out.push({ pts: X(wx, d.h, zc - hw, zc + hw, H), col: shell });
    out.push({ pts: X(wx, lo, zc - hw, zc + hw, 0), col: dark });
    /* Over a stair the back wall stops where the flight's own ceiling is, and
     * there is no floor in the middle: the flight goes down through it. */
    var sh = stair ? global.StationWalks.STAIR.half : 0;
    if (stair) {
      out.push({ pts: X(back, lo, z0, zc - sh, H), col: shade(shell, 0.8) }, { pts: X(back, lo, zc + sh, z1, H), col: shade(shell, 0.8) },
               { pts: X(back, 0.25, zc - sh, zc + sh, H), col: shade(shell, 0.8) });
    } else out.push({ pts: X(back, lo, z0, z1, H), col: shade(shell, 0.8) });
    out.push({ pts: Zq(z0, wx, back, lo, H), col: shade(shell, 0.9) });
    out.push({ pts: Zq(z1, wx, back, lo, H), col: shade(shell, 0.9) });
    out.push({ pts: Yq(H, wx, back, z0, z1), col: shade(shell, 1.1) });
    if (stair) out.push({ pts: Yq(lo, wx, back, z0, zc - sh), col: dark }, { pts: Yq(lo, wx, back, zc + sh, z1), col: dark });
    else out.push({ pts: Yq(lo, wx, back, z0, z1), col: dark });
    /* A hazard frame round the doorway and a lit strip over it, a
     * centimetre and a half proud of the face. */
    var pf = wx + into * 0.015;
    [[zc - hw - 0.22, zc - hw, 0, d.h + 0.22], [zc + hw, zc + hw + 0.22, 0, d.h + 0.22], [zc - hw, zc + hw, d.h, d.h + 0.22]].forEach(function (f) {
      out.push({ pts: X(pf, f[2], f[0], f[1], f[3]), col: '#d9a521', bias: -0.02 });
    });
    out.push({ pts: X(pf, d.h + 0.34, zc - hw, zc + hw, d.h + 0.46), col: '#e8f4ff', lit: true, bias: -0.05 });
    /* Inside it, what the open door shows: the spine's own floor, far
     * wall and deckhead in the spine's colours, its light, and the
     * corridor going on dark either way. */
    var e = 0.02;
    if (stair && shut) {
      strokeText(out, function (u, v, dd) { return [wx + into * dd, v, zc + 2.9 + into * u]; }, 'LIFT', 0, 1.7, 0.5, 0.03, '#4dff7a', br.id);
    } else if (stair) {
      /* The flight, and across the foot of it the walk it goes down to. */
      stairQuads(plan, stair, -br.level, out);
      var hx = br.hall.at, fx = hx - into * (br.walkW || global.StationWalks.W), y0 = -br.level, yh = y0 + (br.walkH || BAY_SPINE_H);
      out.push({ pts: Yq(y0 + e, hx, fx, zc - 7, zc + 7), col: pal.floor }, { pts: Yq(yh, hx, fx, zc - 7, zc + 7), col: pal.ceil });
      out.push({ pts: X(fx, y0, zc - 7, zc + 7, yh), col: shade(pal.wall, 0.85) }, { pts: X(fx + into * 0.01, y0 + 1, zc - 7, zc + 7, y0 + 1.12), col: pal.trim });
      out.push({ pts: Zq(zc - 7, hx, fx, y0, yh), col: shade(pal.wall, 0.35) }, { pts: Zq(zc + 7, hx, fx, y0, yh), col: shade(pal.wall, 0.35) });
      strokeText(out, function (u, v, dd) { return [wx + into * dd, v, zc + 2.9 + into * u]; }, 'LIFT', 0, 1.7, 0.5, 0.03, '#4dff7a', br.id);
    } else if (lift) {
      carQuads(d, -into, out);
      strokeText(out, function (u, v, dd) { return [wx + into * dd, v, zc + 2.9 + into * u]; }, 'LIFT', 0, 1.7, 0.5, 0.03, '#4dff7a', br.id);
    } else {
    out.push({ pts: Yq(e, wx, far, z0 + e, z1 - e), col: pal.floor });
    out.push({ pts: Yq(BAY_SPINE_H, wx, far, z0 + e, z1 - e), col: pal.ceil });
    out.push({ pts: X(far + into * e, 0, z0 + e, z1 - e, BAY_SPINE_H), col: shade(pal.wall, 0.85) });
    out.push({ pts: Zq(z0 + e, wx, far, 0, BAY_SPINE_H), col: shade(pal.wall, 0.35) });
    out.push({ pts: Zq(z1 - e, wx, far, 0, BAY_SPINE_H), col: shade(pal.wall, 0.35) });
    var mx = wx - into * SPINE_W / 2;
    out.push({ pts: Yq(BAY_SPINE_H - 0.02, mx - 0.25, mx + 0.25, z0 + 1, z1 - 1), col: '#e8f4ff', lit: true, bias: -0.05 });
    }
    if (way) wayQuads(br, wx, into, zc, out);
    /* The sign's two posts, roof to the sign's foot. */
    [zc - 1.6, zc + 1.6].forEach(function (pz) {
      boxQuads([Math.min(wx, wx - into * 0.16), pz - 0.08, Math.max(wx, wx - into * 0.16), pz + 0.08], H, H + GATE_SIGN_UP + 0.1, dark, out);
    });
    /* The lift's panel, on the face beside the door. */
    if (br.liftItem && !(br.bay && br.bay.airless)) liftQuads(br.liftItem, out);
    /* The gangways: a deck 3 cm over the pad's level (the model's own pad
     * is at 0 where it has one, and two faces at one height fight), each
     * a hair over the last where two cross, a kerb light down each side. */
    (br.gangway || []).forEach(function (g, i) {
      var y = 0.03 + i * 0.004, wide = (g[2] - g[0]) < (g[3] - g[1]);
      out.push({ pts: Yq(y, g[0], g[2], g[1], g[3]), col: '#59626b' });
      out.push({ pts: Yq(lo + 0.1, g[0], g[2], g[1], g[3]), col: dark });
      out.push({ pts: X(g[0], lo + 0.1, g[1], g[3], y), col: shade('#59626b', 0.7) });
      out.push({ pts: X(g[2], lo + 0.1, g[1], g[3], y), col: shade('#59626b', 0.7) });
      out.push({ pts: Zq(g[1], g[0], g[2], lo + 0.1, y), col: shade('#59626b', 0.7) });
      out.push({ pts: Zq(g[3], g[0], g[2], lo + 0.1, y), col: shade('#59626b', 0.7) });
      var k = 0.14, ky = y + 0.004;
      if (wide) {
        out.push({ pts: Yq(ky, g[0] + 0.1, g[0] + 0.1 + k, g[1], g[3]), col: '#d9a521', lit: true, bias: -0.05 });
        out.push({ pts: Yq(ky, g[2] - 0.1 - k, g[2] - 0.1, g[1], g[3]), col: '#d9a521', lit: true, bias: -0.05 });
      } else {
        out.push({ pts: Yq(ky, g[0], g[2], g[1] + 0.1, g[1] + 0.1 + k), col: '#d9a521', lit: true, bias: -0.05 });
        out.push({ pts: Yq(ky, g[0], g[2], g[3] - 0.1 - k, g[3] - 0.1), col: '#d9a521', lit: true, bias: -0.05 });
      }
    });
    /* The arm: a square trunk from the lock's back to where the station's
     * own structure is (bay.arm: a direction in the park frame, y up, and
     * a length; main.js casts for it). Not over a stair: the trunk leaves from
     * the middle of the lock, which is where the flight goes down, and it
     * stood across it like a wall (every ground port's has one). */
    var arm = !stair && br.bay && br.bay.arm;
    if (arm && arm.len > 1) {
      var T = br.park, a = [arm.dir[0] * T.cos + arm.dir[2] * T.sin, arm.dir[1], -arm.dir[0] * T.sin + arm.dir[2] * T.cos];
      var u = Math.abs(a[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
      var v = [a[1] * u[2] - a[2] * u[1], a[2] * u[0] - a[0] * u[2], a[0] * u[1] - a[1] * u[0]];
      var vl = Math.hypot(v[0], v[1], v[2]) || 1; v = [v[0] / vl, v[1] / vl, v[2] / vl];
      u = [v[1] * a[2] - v[2] * a[1], v[2] * a[0] - v[0] * a[2], v[0] * a[1] - v[1] * a[0]];
      var o = [(wx + back) / 2, H / 2 - 0.2, zc], hs = 1.5;
      var at = function (su, sv, t) { return [o[0] + u[0] * su + v[0] * sv + a[0] * t, o[1] + u[1] * su + v[1] * sv + a[1] * t, o[2] + u[2] * su + v[2] * sv + a[2] * t]; };
      [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]].forEach(function (f, n) {
        out.push({ pts: [at(f[0] * hs, f[1] * hs, 0), at(f[2] * hs, f[3] * hs, 0), at(f[2] * hs, f[3] * hs, arm.len), at(f[0] * hs, f[1] * hs, arm.len)],
                   col: shade('#3f474f', n % 2 ? 0.8 : 1) });
      });
    }
  }
  /* THE STAIR DOWN FROM A BERTH'S DOOR TO THE DECK (stationwalks.js STAIR),
   * `up` added to every height: 0 as the deck has it, less the stair's rise
   * as the bay does. Seen from both ends of it. */
  function stairQuads(plan, st, up, out) {
    var ST = global.StationWalks.STAIR, FL = global.StationWalks.stairFloor, HD = global.StationWalks.stairHead, pal = palFor(plan, st);
    var s = st.side < 0 ? 1 : -1, x0 = st.side < 0 ? st.x0 : st.x1, za = st.z0, zb = st.z1, N = 16, tread = ST.run / N, i;
    function q(pts, col, lit, bias) { out.push({ pts: pts.map(function (p) { return [x0 + s * p[0], p[1] + up, p[2]]; }), col: col, lit: !!lit, bias: bias }); }
    function floor(a, b, y, col) { q([[a, y, za], [b, y, za], [b, y, zb], [a, y, zb]], col); }
    floor(0, ST.top, ST.rise, shade(pal.floor, 1.1));
    for (i = 0; i < N; i++) {
      var t = ST.top + i * tread, y = ST.rise * (1 - (i + 1) / N), yu = ST.rise * (1 - i / N);
      q([[t, y, za], [t, y, zb], [t, yu, zb], [t, yu, za]], shade(pal.floor, 0.7));
      floor(t, t + tread, y, shade(pal.floor, i % 2 ? 1.05 : 1.2));
      q([[t + tread - 0.05, y + 0.006, za + 0.06], [t + tread, y + 0.006, za + 0.06], [t + tread, y + 0.006, zb - 0.06], [t + tread - 0.05, y + 0.006, zb - 0.06]], '#d9a521', false, -0.02);
    }
    floor(ST.top + ST.run, ST.len, 0, pal.floor);
    /* Walls and ceiling, in lengths short enough to follow the slope. */
    var cut = [0, ST.top, ST.top + ST.run / 2, ST.top + ST.run, ST.headRun, ST.len].sort(function (a, b) { return a - b; });
    for (i = 0; i + 1 < cut.length; i++) {
      var a = cut[i], b = cut[i + 1];
      if (b - a < 0.01) continue;
      [za, zb].forEach(function (z, k) {
        var m = k ? -1 : 1, lit = k ? 0.92 : 0.78;
        q([[a, FL(a) - 0.2, z], [b, FL(b) - 0.2, z], [b, HD(b), z], [a, HD(a), z]], shade(pal.wall, lit));
        q([[a, FL(a) + 0.02, z + m * 0.02], [b, FL(b) + 0.02, z + m * 0.02], [b, FL(b) + 0.1, z + m * 0.02], [a, FL(a) + 0.1, z + m * 0.02]], '#ffe2b0', true, -0.05);
        /* The handrail, and its face. */
        q([[a, FL(a) + 0.95, z + m * 0.02], [b, FL(b) + 0.95, z + m * 0.02], [b, FL(b) + 0.95, z + m * 0.12], [a, FL(a) + 0.95, z + m * 0.12]], pal.trim);
        q([[a, FL(a) + 0.88, z + m * 0.12], [b, FL(b) + 0.88, z + m * 0.12], [b, FL(b) + 0.95, z + m * 0.12], [a, FL(a) + 0.95, z + m * 0.12]], shade(pal.trim, 0.7));
      });
      q([[a, HD(a), za], [b, HD(b), za], [b, HD(b), zb], [a, HD(a), zb]], pal.ceil);
      var zm = (za + zb) / 2;
      q([[a + 0.1, HD(a + 0.1) - 0.02, zm - 0.18], [b - 0.1, HD(b - 0.1) - 0.02, zm - 0.18], [b - 0.1, HD(b - 0.1) - 0.02, zm + 0.18], [a + 0.1, HD(a + 0.1) - 0.02, zm + 0.18]], '#e8f4ff', true, -0.05);
    }
    /* Round the door at the head of it. */
    var dz = (zb - za) / 2 - (ST.half - 0.05), top = ST.rise + DOOR_H + 0.3;
    q([[0.01, top, za], [0.01, top, zb], [0.01, HD(0), zb], [0.01, HD(0), za]], shade(pal.wall, 0.85));
    if (dz > 0.01) [[za, za + dz], [zb - dz, zb]].forEach(function (w) { q([[0.01, ST.rise, w[0]], [0.01, ST.rise, w[1]], [0.01, top, w[1]], [0.01, top, w[0]]], '#d9a521'); });
  }
  /* THE LIFT BEHIND A BERTH'S DOOR (2026-12-31). A berth's door should not
   * open on a corridor its shed could not hold: where there is no
   * wall to walk to, the shed is the head of a lift, and behind its doors is
   * the car. Drawn on both sides of the door, `into` being the side the car
   * is on; stepping in is the ride (main.js walkIntoLift). */
  function carQuads(d, into, out) {
    var g = d.at + into * 0.1, b = d.at + into * CAR_D, z0 = d.z0 - 0.1, z1 = d.z1 + 0.1, h = d.h + 0.15, wall = '#5b6670';
    function X(x, y, za, zb, yb, c, lit, bias) { out.push({ pts: [[x, y, za], [x, y, zb], [x, yb, zb], [x, yb, za]], col: c, lit: !!lit, bias: bias }); }
    function Z(z, y, yb, c) { out.push({ pts: [[g, y, z], [b, y, z], [b, yb, z], [g, yb, z]], col: c }); }
    function Y(y, xa, xb, za, zb, c, lit, bias) { out.push({ pts: [[xa, y, za], [xb, y, za], [xb, y, zb], [xa, y, zb]], col: c, lit: !!lit, bias: bias }); }
    Y(0.03, g, b, z0, z1, '#3b434b');
    Y(h, g, b, z0, z1, '#444d56');
    X(b, 0, z0, z1, h, wall);
    Z(z0, 0, h, shade(wall, 0.8)); Z(z1, 0, h, shade(wall, 0.8));
    var zm = (z0 + z1) / 2, f = b - into * 0.02, xm = (g + b) / 2;
    X(f, 1.0, z0 + 0.15, z1 - 0.15, 1.1, '#9aa5b0', false, -0.02);
    [0, 1, 2, 3].forEach(function (i) { X(f, 1.35 + i * 0.22, zm - 0.09, zm + 0.09, 1.49 + i * 0.22, i ? '#8fd8ff' : '#4dff7a', true, -0.05); });
    Y(h - 0.03, xm - 0.45, xm + 0.45, zm - 0.9, zm + 0.9, '#e8f4ff', true, -0.05);
  }
  /* THE COVERED WALKWAY from the stand to the lock against the station's wall
   * (main.js standFit). Waist-high sides, posts and a lit roof, open between,
   * so the bay and the ship are in view all the way along; and a wider end at
   * the lock, for its door and the lift's panel beside it. */
  function wayQuads(br, wx, into, zc, out) {
    var wy = br.bay.way, mouth = wx + into * (br.bay.gate - wy.x), porch = wx + into * wy.porchLen, H = 3.1, T = 0.12, side = '#4d565f', post = '#3a424a';
    function box(xa, xb, za, zb, y0, y1, c) { boxQuads([Math.min(xa, xb), Math.min(za, zb), Math.max(xa, xb), Math.max(za, zb)], y0, y1, c, out); }
    function flat(xa, xb, za, zb, y, c, lit) { out.push({ pts: [[xa, y, za], [xb, y, za], [xb, y, zb], [xa, y, zb]], col: c, lit: !!lit, bias: lit ? -0.05 : undefined }); }
    [[mouth, porch, wy.half], [porch, wx, wy.porch]].forEach(function (s, n) {
      var a = s[0], b = s[1], h = s[2];
      box(a, b, zc - h, zc + h, -0.4, 0.03, '#59626b');
      flat(a, b, zc - h, zc + h, 0.034, '#59626b');
      box(a, b, zc - h, zc + h, H, H + 0.14, '#48515a');
      flat(a, b, zc - 0.14, zc + 0.14, H - 0.02, '#e8f4ff', true);
      [-1, 1].forEach(function (q) {
        box(a, b, zc + q * h, zc + q * (h - T), 0, 1.05, side);
        flat(a, b, zc + q * (h - T - 0.02), zc + q * (h - T - 0.14), 0.045, '#d9a521', true);
        var n2 = Math.max(1, Math.round(Math.abs(b - a) / 4));
        for (var i = 0; i <= n2; i++) {
          var x = a + (b - a) * i / n2, w = (b > a ? 1 : -1) * 0.14;
          box(i === n2 ? x - w : x, i === n2 ? x : x + w, zc + q * h, zc + q * (h - T), 1.05, H, post);
        }
        if (n) box(a, a + (b > a ? 1 : -1) * T, zc + q * wy.half, zc + q * h, 0, 1.05, side);
      });
    });
  }
  /* The end of a berth's walkway on its stand, a pace in from the kerb: where
   * the crew turn (npc.js route). */
  function wayMouth(br) {
    var into = br.side < 0 ? -1 : 1;
    return { x: br.door.at + into * (br.bay.gate - br.bay.way.x + 1.2), z: (br.door.z0 + br.door.z1) / 2 };
  }
  /* `shut`: without the flight behind its door. Berths can stand back to back
   * (a city pad's do), and one's stairs go down through the next one's, so
   * only the berth whose door is being looked through has its own drawn. */
  function bayMesh(plan, k, shut) {
    var br = plan.bays && plan.bays[k];
    if (!br) return null;
    var key = shut && br.stair ? k + 'shut' : k;
    plan._bayMesh = plan._bayMesh || {};
    if (!plan._bayMesh[key]) { var q = []; bayFitQuads(plan, br, q, shut); plan._bayMesh[key] = quadsToMesh(q); }
    return plan._bayMesh[key].f.length ? plan._bayMesh[key] : null;
  }
  /* The open part of every berth's doorway, as panes (the mesh panesFor
   * gives for a sea tube's glazing): from the spine, the bay is the world
   * drawn first and seen through them (main.js, GLWorld.queueWindows).
   * Null while every one is shut. */
  function doorPanes(plan) {
    var m = { v: [], f: [], c: [] };
    (plan.bays || []).forEach(function (br) {
      var d = br.door;
      if (!d || !(d.open > 0.02) || (br.bay.link === 'lift' && !br.stair)) return;
      var half = (d.z1 - d.z0) / 2, vis = half * (1 - d.open), n = m.v.length;
      var y = br.level || 0;
      m.v.push([d.at, y, d.z0 + vis], [d.at, y, d.z1 - vis], [d.at, y + d.h, d.z1 - vis], [d.at, y + d.h, d.z0 + vis]);
      m.f.push([n, n + 1, n + 2], [n, n + 2, n + 3]); m.c.push('#000000', '#000000');
    });
    return m.f.length ? m : null;
  }
  /* A lift's doorway on the wall behind its panel: a dark recess in a lit
   * frame, the colour of the way it goes (green up to the hub, red down
   * to a berth - the deck lifts' own rule). Not a way through; E at the
   * panel is the ride (main.js berthLift). */
  /* A design's way to another deck (stationplans.js walkAll): a ladder's
   * rails and rungs going up, the hatch it comes out of going down, and in
   * a lift or a stair a lit button on the wall for each way. */
  function deckwayQuads(it, room, out) {
    var x = it.x, z = it.z, col = it.up ? '#4dff7a' : '#ffb24a';
    if (it.via === 'ladder' && !it.wall) {
      if (it.up) {
        boxQuads([x - 0.3, z - 0.03, x - 0.24, z + 0.03], 0, room.y1, '#8a94a0', out);
        boxQuads([x + 0.24, z - 0.03, x + 0.3, z + 0.03], 0, room.y1, '#8a94a0', out);
        for (var y = 0.3; y < room.y1 - 0.1; y += 0.3) boxQuads([x - 0.24, z - 0.02, x + 0.24, z + 0.02], y, y + 0.03, '#8a94a0', out);
      } else {
        out.push({ pts: [[x - 0.45, 0.02, z - 0.45], [x + 0.45, 0.02, z - 0.45], [x + 0.45, 0.02, z + 0.45], [x - 0.45, 0.02, z + 0.45]], col: col, lit: true, bias: -0.02 });
        out.push({ pts: [[x - 0.38, 0.03, z - 0.38], [x + 0.38, 0.03, z - 0.38], [x + 0.38, 0.03, z + 0.38], [x - 0.38, 0.03, z + 0.38]], col: '#0b0e12', bias: -0.03 });
      }
      return;
    }
    var ax = it.wall.charAt(0), into = it.wall.charAt(1) === '0' ? 1 : -1, at = room[it.wall] + into * 0.03;
    function P(u, v) { return ax === 'x' ? [at, v, z + u] : [x + u, v, at]; }
    out.push({ pts: [P(-0.13, 1.05), P(0.13, 1.05), P(0.13, 1.5), P(-0.13, 1.5)], col: '#14181d', bias: -0.04 });
    at += into * 0.02;                                 // proud of its plate, or the two flicker
    var tip = it.up ? 1.4 : 1.15, base = it.up ? 1.18 : 1.37;
    out.push({ pts: [P(-0.08, base), P(0.08, base), P(0.01, tip), P(-0.01, tip)], col: col, lit: true, bias: -0.06 });
  }
  function liftQuads(it, out) {
    var up = it.lift === 'hub', col = up ? '#4dff7a' : '#ff5a4a';
    var P = it.wall === 'z1' ? function (u, v, d) { return [it.x + u, v, it.z + 0.7 - d]; }
                             : it.wall === 'x0' ? function (u, v, d) { return [it.x - 0.7 + d, v, it.z + u]; }
                             : function (u, v, d) { return [it.x + 0.7 - d, v, it.z - u]; };
    function plate(u0, v0, u1, v1, d, c, lit, bias) {
      out.push({ pts: [P(u0, v0, d), P(u1, v0, d), P(u1, v1, d), P(u0, v1, d)], col: c, lit: !!lit, bias: bias });
    }
    plate(-0.62, 0, 0.62, 2.3, 0.02, '#14181d', false, -0.02);
    plate(-0.02, 0, 0.02, 2.3, 0.03, '#2b3138', false, -0.03);
    plate(-0.74, 0, -0.62, 2.42, 0.03, col, true, -0.05);
    plate(0.62, 0, 0.74, 2.42, 0.03, col, true, -0.05);
    plate(-0.74, 2.3, 0.74, 2.42, 0.03, col, true, -0.05);
  }

  /* ---- your own body (2026-10-31) -------------------------------------
   * Astra: "Can we give the player first person view a body when we look
   * down?" The same generator the crew are built by (npcmodel.js), in a
   * pilot's pressure suit, posed every frame from what walk.js already
   * knows: the stride clock, the gait, the crouch.
   *
   * THE HEAD IS NOT DRAWN. The camera is where the eyes are, so the head
   * would be the inside of a helmet an inch from the lens. The body is cut
   * off at the collar; what you see is what you would see of yourself:
   * chest, arms, legs, boots.
   *
   * THE BODY IS FITTED TO THE EYE, not the eye to the body. A body comes in
   * a few centimetres either side of 1.65 m at the eyes, so it is scaled
   * about the feet until its eyes are at EYE. Crouched, the feet are put on
   * the floor (the lowest boot vertex, measured each frame) and the camera
   * goes where the crouched body's eyes then are - w.bodyEye - so the two
   * can never disagree about how low you are. */
  var SELF = { key: null, model: null, feet: null, eye: null, fit: 1 };
  var CHIN = 1.50;             // rest-pose metres per unit height: the cut

  function selfModel(name, liv) {
    var NM = global.NpcModel;
    if (!NM || !NM.build) return null;
    var key = name + '|' + liv;
    if (SELF.key === key) return SELF.model;
    var m = NM.build('pilot', name, liv);
    if (!m) return null;
    var h = (m.look && m.look.h) || 1, cut = CHIN * h;
    var keep = [];
    for (var t = 0; t < m.tris; t++) {
      var hi = Math.max(m.pos[t * 9 + 1], m.pos[t * 9 + 4], m.pos[t * 9 + 7]);
      if (hi <= cut) keep.push(t);
    }
    var out = {};
    for (var k in m) if (Object.prototype.hasOwnProperty.call(m, k) && k.charAt(0) !== '_') out[k] = m[k];
    out.pos = new m.pos.constructor(keep.length * 9);
    out.uv = new m.uv.constructor(keep.length * 6);
    out.bone = new m.bone.constructor(keep.length * 3);
    out.emis = new m.emis.constructor(keep.length * 3);
    keep.forEach(function (t, j) {
      for (var i = 0; i < 9; i++) out.pos[j * 9 + i] = m.pos[t * 9 + i];
      for (var i2 = 0; i2 < 6; i2++) out.uv[j * 6 + i2] = m.uv[t * 6 + i2];
      for (var i3 = 0; i3 < 3; i3++) { out.bone[j * 3 + i3] = m.bone[t * 3 + i3]; out.emis[j * 3 + i3] = m.emis[t * 3 + i3]; }
    });
    out.tris = keep.length; out.count = keep.length * 3; out.self = true;
    /* The boot vertices, for putting the feet on the floor. */
    var ankles = [m.bones.names.indexOf('ankleL'), m.bones.names.indexOf('ankleR')];
    var feet = [];
    for (var v = 0; v < out.count; v++) if (ankles.indexOf(out.bone[v]) >= 0) feet.push(v);
    var F = (NM.HEAD_FIT && (NM.HEAD_FIT.pilot || NM.HEAD_FIT._)) || { eye: 1.644, front: 0.168 };
    SELF.key = key; SELF.model = out; SELF.feet = feet;
    /* Where the camera goes, in the rest pose, riding the torso (bone 0):
     * at the eyes' height and a few centimetres IN FRONT of the visor. A
     * real eye is ahead of the chest, so looking down you see the outside
     * of it; put the camera where the model's eyes are and it sits just
     * behind the chest line, and looking down looks into the collar
     * (2026-10-31, the first probe: a yellow ring filling the view). */
    SELF.eye = [0, F.eye * h, (F.front + 0.04) * h];
    SELF.fit = EYE / (F.eye * h);
    return out;
  }

  /* Left-multiply every bone matrix by "scale s about point p". */
  function scaleAbout(mats, n, s, px, py, pz) {
    for (var b = 0; b < n; b++) {
      var o = b * 16;
      for (var c = 0; c < 4; c++) {
        var i = o + c * 4, w = mats[i + 3];
        mats[i] = px * w + s * (mats[i] - px * w);
        mats[i + 1] = py * w + s * (mats[i + 1] - py * w);
        mats[i + 2] = pz * w + s * (mats[i + 2] - pz * w);
      }
    }
  }
  function apply(mats, b, p) {
    var o = b * 16;
    return [mats[o] * p[0] + mats[o + 4] * p[1] + mats[o + 8] * p[2] + mats[o + 12],
            mats[o + 1] * p[0] + mats[o + 5] * p[1] + mats[o + 9] * p[2] + mats[o + 13],
            mats[o + 2] * p[0] + mats[o + 6] * p[1] + mats[o + 10] * p[2] + mats[o + 14]];
  }

  /* The pose: npc.js's walk cycle, blended into a squat by the crouch. */
  function selfPose(w) {
    var g = w.gait || 0, ph = w.phase || 0, c = w.crouch || 0;
    c = c * c * (3 - 2 * c);
    var sw = Math.sin(ph), sw2 = Math.sin(ph + Math.PI), st = 1 - c * 0.6;
    var o = { x: 0, y: 0, z: 0, yaw: w.yaw, sink: 0, lean: 0.32 * c };
    o.hipL = g * 0.42 * sw * st + c * 1.45; o.hipR = g * 0.42 * sw2 * st + c * 1.45;
    o.kneeL = g * 0.55 * Math.max(0, Math.sin(ph - 0.9)) * st + c * 2.15;
    o.kneeR = g * 0.55 * Math.max(0, Math.sin(ph + Math.PI - 0.9)) * st + c * 2.15;
    o.ankleL = c * 0.7; o.ankleR = c * 0.7;
    o.shL = g * 0.35 * sw2 * st + c * 0.35; o.shR = g * 0.35 * sw * st + c * 0.35;
    o.elbowL = 0.15 + g * 0.2 + c * 0.5; o.elbowR = 0.15 + g * 0.2 + c * 0.5;
    return o;
  }

  /* This frame's figure for npcgl.js / the 2D painter: { model, mats,
   * person }, in the same metres as the deck, the feet on floorY. Sets
   * w.bodyEye (relative to floorY's deck, like EYE) for the camera. */
  function selfFigure(w, floorY, name, liv) {
    var NM = global.NpcModel;
    var m = selfModel(name || 'Commander', liv || 'civ');
    if (!m || !NM || !NM.skin) { delete w.bodyEye; return null; }
    var n = m.bones.names.length;
    w._selfMats = NM.skin(m, selfPose(w), w._selfMats);
    var mats = w._selfMats;
    scaleAbout(mats, n, SELF.fit, 0, 0, 0);
    /* Feet on the floor. */
    var lo = Infinity;
    for (var i = 0; i < SELF.feet.length; i++) {
      var v = SELF.feet[i], q = apply(mats, m.bone[v], [m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]]);
      if (q[1] < lo) lo = q[1];
    }
    if (!isFinite(lo)) lo = 0;
    var e = apply(mats, 0, SELF.eye);
    /* Eyes over the walker's position, boots on the deck. */
    var tx = w.x - e[0], ty = floorY + (w.hop || 0) - lo, tz = w.z - e[2];
    for (var b = 0; b < n; b++) { mats[b * 16 + 12] += tx; mats[b * 16 + 13] += ty; mats[b * 16 + 14] += tz; }
    w.bodyEye = e[1] - lo;
    return { model: m, mats: mats, person: { id: 'self', x: w.x, z: w.z, self: true } };
  }

  /* ---- the screen furniture a label must keep off (2026-11-03) ---------
   * Seen at Waypoint Dock: on foot right at the trade terminal, looking
   * down at it, its label — pinned 2.4 m up over the thing — projected to
   * the top of the screen and printed through the room title. The title
   * band and the use-prompt under the dot are fixed places on the screen,
   * so they are reserved here, and a label that would land on one moves
   * clear of it rather than being dropped: a label you cannot read is
   * worse than one a little off its spot, and one that vanishes when you
   * look down at the thing is a thing that seems to have stopped working.
   * Pure, so walk.test.js can hold the boxes apart. */
  var TITLE_BAND = { y0: 6, y1: 31 };        // drawWalkOverlay's plate, px from the top
  function walkReserved(w, h, near) {
    var out = [{ x0: 0, x1: w, y0: TITLE_BAND.y0, y1: TITLE_BAND.y1 + 4 }];
    /* The "E — use it" plate under the dot, when there is one. */
    if (near) out.push({ x0: w / 2 - 160, x1: w / 2 + 160, y0: h / 2 + 24, y1: h / 2 + 52 });
    return out;
  }
  /* A label's box: centred on sx, its baseline at sy, `tw` wide and 11 px
   * type. Returns the baseline to draw at. Pushed DOWN out of the title
   * band (it is the top of the screen; there is nowhere above), and
   * otherwise to whichever side of a reserved box is nearer. */
  function labelClear(sx, sy, tw, reserved) {
    var asc = 10, desc = 3;
    for (var pass = 0; pass < 3; pass++) {
      var moved = false;
      for (var i = 0; i < reserved.length; i++) {
        var r = reserved[i];
        if (sx + tw / 2 <= r.x0 || sx - tw / 2 >= r.x1 || sy + desc <= r.y0 || sy - asc >= r.y1) continue;
        var down = r.y1 + asc + 2, up = r.y0 - desc - 2;
        sy = (i === 0 || up - asc < 0 || Math.abs(down - sy) <= Math.abs(sy - up)) ? down : up;
        moved = true;
      }
      if (!moved) break;
    }
    return sy;
  }

  var Walk = {
    TITLE_BAND: TITLE_BAND, walkReserved: walkReserved, labelClear: labelClear,
    rockLayout: rockLayout,
    EYE: EYE, RADIUS: RADIUS, WALK: WALK, RUN: RUN, REACH: REACH,
    JET_DV: JET_DV, JET_TOP: JET_TOP, JET_FLOAT: JET_FLOAT, JET_UP: JET_UP, CROWN: CROWN,
    jet: jet, burn: burn, refill: refill, gasOf: gasOf, hopTop: hopTop,
    CROUCH_EYE: CROUCH_EYE, CROUCH: CROUCH, eyeOf: eyeOf, selfFigure: selfFigure, selfPose: selfPose,
    CROUCH_PASS: CROUCH_PASS, LOW_RADIUS: LOW_RADIUS, lowAt: lowAt,
    hangarToShip: toShip, hangarToStation: toStation, HANGAR_MARGIN: HANGAR_MARGIN, armHangar: armHangar,
    layout: layout, standable: standable, roomAt: roomAt, roomOf: roomOf, itemRoom: itemRoom, quadsToMesh: quadsToMesh, FACTION_PAL: FACTION_PAL,
    setBerth: setBerth, updateDoors: updateDoors, liveMesh: liveMesh, liveQuads: liveQuads,
    bayMesh: bayMesh, viewRoom: viewRoom, wayMouth: wayMouth, doorPanes: doorPanes, GATE_D: SPINE_W + GATE_WALL,
    BAY_SPINE_H: BAY_SPINE_H, DOOR_REACH_M: DOOR_REACH_M,
    start: start, step: step, look: look, facing: facing, draw: draw,
    sizeClass: sizeClass, meshFor: meshFor, panesFor: panesFor, viewSky: viewSky, VIEW_LIMB: VIEW_LIMB,
    placeTradeTerminal: placeTradeTerminal, SURF_MAT: SURF_MAT, quadUV: quadUV
  };

  global.Walk = Walk;
  if (typeof module !== 'undefined' && module.exports) module.exports = Walk;
})(typeof window !== 'undefined' ? window : globalThis);
