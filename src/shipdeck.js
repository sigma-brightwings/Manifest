/* shipdeck.js — the inside of your own ship (2026-10-24).
 *
 * Astra: "We need to have a modeled interior for every ship that doesn't
 * have one, specifically the cockpit. There needs to be doors that slide
 * into the structure of the ship to open the way from the cockpit into the
 * rest of the ship, and the syndicate ships need to have the dark grey and
 * red motif on the interior too."
 *
 * Asked what kind of interior, she chose a real 3D room per hull on the
 * GPU, fitted to that hull's glass and size; a door you can walk through to
 * your airlock; and the Syndicate's colours on the Corsair Runner, the
 * Enforcer, the Syndicate Heavy and the Crawler in Syndicate livery.
 *
 * THIS FILE IS THE ONE SOURCE OF TRUTH for the inside of a ship. It takes
 * the cockpit's measurements (Render.cockpitGeometry, which is where the
 * glass already lives) and makes two things from them:
 *
 *   - a DECK PLAN in walk.js's own format — rooms, doors and things to use,
 *     axis-aligned boxes in metres — so Walk.step and Walk.standable walk
 *     it unchanged and Walk.draw is the fallback picture without WebGL;
 *   - the MESHES the GPU draws: the room, the window panes it is cut by,
 *     the door leaves, and the pilot's seat.
 *
 * Plan coordinates are the ship's own: x to starboard, z forward, metres.
 * The plan's deck is y = 0; in the ship that is `floorY`, below the seated
 * eye (which is the cockpit's origin, see Camera.buildCockpit). Meshes are
 * built in ship-local metres, y included, so they need no transform but the
 * ship's own frame and the metre-to-km scale.
 *
 * THE WINDOWS ARE NOT HOLES IN THE MESH. Every pane is drawn first as a
 * depth-only "portal", then the room: a wall behind a pane fails the depth
 * test and the world already in the buffer shows through. So each window
 * keeps exactly the tuned shape the seat view has always had, at any head
 * angle, and the walls only have to sit just outside the glass. They are
 * framed around the panes anyway (`frame` below) so that walking past a
 * window shows a window set in a wall rather than a pane floating in a box.
 *
 * Pure and headless: no canvas, no GL. render.js turns the meshes into
 * draw calls; main.js walks the plan.
 */
(function (global) {
  'use strict';
  /* The naval decks' layout (navaldeck.js): in the page a script tag before
   * this one; headless (the tests, the tools), a file beside it. */
  if (!global.NavalDeck && typeof require === 'function') {
    try { require('./navaldeck.js'); } catch (e) { /* without it, the decks are as they were */ }
  }
  /* Her hull-side windows (hullwindows.js, 2026-12-22), the same way. */
  if (!global.HullWindows && typeof require === 'function') {
    try { require('./hullwindows.js'); } catch (e) { /* without it, no hull-side glass */ }
  }

  /* ---- its own seeded stream, as walk.js has, so nothing else moves ---- */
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
      range: function (lo, hi) { return lo + (hi - lo) * next(); },
      pick: function (arr) { return arr[Math.floor(next() * arr.length)]; }
    };
  }

  /* ---- sizes, in metres ------------------------------------------------- */
  var DOOR_HW = 0.45, DOOR_H = 2.0;      // the opening: 0.9 m by 2 m
  var WALL_T = 0.16;                     // a bulkhead, thick enough to hide a leaf
  var LEAF_T = 0.04;
  var PASSAGE_HW = 0.65, PASSAGE_H = 2.25;
  var PASSAGE_LEN = { S: 2.4, M: 3.8, L: 5.6, XL: 8.0 };
  var LOCK_HW = 1.2, LOCK_D = 2.4, LOCK_H = 2.3;
  var HATCH_HW = 0.55, HATCH_H = 1.95;

  /* ---- the way out (2026-10-26) ------------------------------------------
   * Astra: "create a set of stairs/ramp which can be opened from both
   * inside and outside the ship and which allows travel from inside to
   * outside of the ship", then "ensure that all models have a pathway to
   * the exterior which will seal against vacuum", and on the shape: "climb
   * into them from the ramp, up and into a room which seals the ramp and
   * then perpendicular to the ramp is another airlock door which opens into
   * the main interior of the ship." Asked, she chose a BELLY RAMP on every
   * hull, the two doors NEVER open together (every trip is a cycle), and
   * a suit put on in the airlock wherever the air outside is not air.
   *
   * So the airlock is a room off the passage's port side. Its inner door is
   * in the passage wall — a side door, across the ship — and the ramp runs
   * fore and aft in its floor: perpendicular, as she drew it. The ramp is
   * hinged at the landing's aft edge; raised, it IS the floor aft of the
   * landing and the seal under it; lowered, its far end drops through her
   * belly to the ground. `rampDrop` (opts) is how far the deck is above the
   * ground with her gear down, from her fitted model (render.js HULL_FIT);
   * a ship too tall for any ramp a room can hold gets a lift platform that
   * lowers straight down instead. */
  var LOCK_W = 2.4;                        // across the ship
  var LOCK_LAND = 1.6;                     // the landing: inner door to the ramp's head
  var RAMP_HW = { S: 0.6, M: 0.75, L: 0.85, XL: 1.0 };
  /* A LONGER, GENTLER RAMP (2026-11-03). Astra: "the ramp should be
   * longer", asked the same day as her ship standing half a metre higher
   * on her gear (render.js GEAR_LIFT). It was cut at 30°: 5.5 m of ramp at
   * 28.5° on a Talon, which is a stair's pitch with no treads, and the
   * lift alone would have steepened it (6.5 m at 28.7° once the room was
   * re-sized for the higher deck). 22° is about 1 in 2.5 - still steeper
   * than a building's ramp (1 in 12) but the pitch of a loading ramp or a
   * ship's gangway, walkable upright without reaching for the rail; on a
   * Talon that is 8.7 m of ramp at 21.1°. A drop too tall for 22° inside
   * RAMP_MAX no longer jumps straight to a 40° stair: it takes the whole
   * RAMP_MAX at whatever pitch that gives, up to 33° (RAMP_STEEP: the old
   * cut was 30°, and the Bollard, whose ramp has to stop short of a gear
   * door at 8 m, needs 32.1° for her room's quarter-metre drop - 31.3° as
   * built - to stay a ramp rather than become a 41° stair), and only past
   * that is it a stair. Measured over every hull
   * with her lifted drop: every room stays inside her (airlock.test.js). */
  var RAMP_SLOPE = 22 * Math.PI / 180, RAMP_STEEP = 33 * Math.PI / 180, STAIR_SLOPE = 42 * Math.PI / 180;
  /* The old cut, kept as the yardstick render.js shipInterior plans against:
   * a longer ramp is never allowed to cost her a room that 30° left her. */
  var RAMP_CUT_SLOPE = 30 * Math.PI / 180;
  var RAMP_MAX = 10.0;                     // m of ramp a room is allowed to hold
  var LIFT_LEN = 2.6;                      // m, a lift platform, fore and aft
  /* `maxLen` (optional): the longest ramp her own hull leaves room for
   * under her - render.js shipInterior measures where her gear legs stand
   * in the ramp's path, so a lengthened ramp does not run through a leg
   * (the Peregrine's and the Bollard's did, measured 2026-11-03). */
  function rampShape(drop, size, maxLen) {
    drop = drop > 0 ? drop : 2.6;
    var hw = RAMP_HW[size] || 0.75, MAX = maxLen > 0 ? Math.min(RAMP_MAX, maxLen) : RAMP_MAX;
    var len = drop / Math.sin(RAMP_SLOPE);
    if (len <= MAX) return { mode: 'ramp', len: Math.max(1.6, len), angle: Math.asin(Math.min(1, drop / Math.max(1.6, len))), drop: drop, hw: hw };
    if (drop / MAX <= Math.sin(RAMP_STEEP) + 1e-9) return { mode: 'ramp', len: MAX, angle: Math.asin(drop / MAX), drop: drop, hw: hw };
    len = drop / Math.sin(STAIR_SLOPE);
    if (len <= MAX) return { mode: 'stair', len: len, angle: STAIR_SLOPE, drop: drop, hw: hw };
    return { mode: 'lift', len: LIFT_LEN, angle: 0, drop: drop, hw: Math.max(hw, 1.0) };
  }
  /* How near a sliding door has to be before it opens for you, and how long
   * it takes. Wall-clock seconds, like the station doors. */
  var DOOR_REACH = 1.7, DOOR_TIME = 0.7;
  /* The seat, where the plan has to keep you out of it. */
  var SEAT = [-0.30, -0.40, 0.30, 0.16];
  /* Where a body sitting in it is planted: on the pan, a hand's width in
   * front of the backrest (the pan runs -0.30 to 0.14, the back at -0.35).
   * Before 2026-10-25 a pilot at the helm was planted at the item's spot,
   * behind the backrest. */
  var SEAT_SIT_Z = -0.16;

  /* ---- A COCKPIT UP IN HER NOSE (2026-11-02) --------------------------------
   * Astra, of the Talon: "the cockpit on the starting ship is recessed into
   * the block that juts out with the cockpit glass on it ... it should be
   * cut into the nose block." Asked which block, she chose the jutting one:
   * the pilot sits up in it, right behind the glass, a step up from the
   * passage.
   *
   * Why it was recessed: tools/fit-hulls.js puts the eye at the lowest point
   * where every room fits, so the ramp is short, and never looks at the
   * glass. On the Talon that left the eye a metre aft of the canopy and
   * level with its bottom edge, the cockpit floor down in the wedge below
   * the nose block, and the wedge's own sloping skin running through the
   * room. Moving the whole deck up and forward to fix it does not fit: her
   * passage then comes out through the top of the block and her airlock
   * through her side (measured: 19 core samples out at the eye she wanted,
   * and lengthening her to 34 m does not cure it).
   *
   * So the cockpit alone goes up into the block, and the deck stays exactly
   * where fit-hulls put it. `rise` lifts the cockpit's floor above the
   * deck's (negative: the cockpit is DOWN a stair); `fwd` moves the eye
   * forward of where fit-hulls put it (render.js cockpitAt adds both); `run`
   * is the stair between them, `treads` of it, aft of the old bulkhead (aft
   * of the bridge deck, on a hull with one: it goes up with the helm), the
   * bridge door at its foot on the deck. Every room aft of the door is
   * planned `fwd - run` further aft in the cockpit's frame, which is where
   * it was in her hull. Only hulls listed here are changed; fit-hulls knows
   * nothing of this, and its `at` stays the deck's eye (the eye before).
   *
   * EVERY HULL WHOSE GLASS IS NOT THE FRONT OF HER COCKPIT (same day).
   * Astra: "the cockpit fix should apply to all ships IF the glass isn't
   * the forward-most part of the cockpit." Measured per hull by
   * tools/fit-raised.js — her model's canopy box against her planned
   * cockpit — and each raise below is what it found: the eye within half a
   * metre of the glass, the windscreen no further forward than it, every
   * room still inside her and none given up, and no wall of the cockpit
   * but its windscreen outside her skin. Rerun it when a model, a deck
   * plan or hullfit.js changes. Left alone, and why (the tool says so too):
   *   - at her glass already: Samaritan Tender, Heron Heavy Shuttle;
   *   - glass box not a canopy (off her centreline, or aft of her middle:
   *     a side window or a wing panel named as glass): Coldwater Tanker,
   *     Naval Cutter, Corsair Runner, Syndicate Heavy;
   *   - decked or towered, her cockpit a deck of its own reached by lift:
   *     Meridian, Leviathan, Crawler, Capital, Carrier;
   *   - the Mule qualifies (eye 8.3 m from her glass) but no raise fits:
   *     her bridge deck, raised with the helm, comes out through her skin
   *     at every eye the tool tried. */
  var RAISED = {
    /* Chosen by hand before the tool existed, and kept: eye 0.5 m up and
     * 1.2 m forward, [0, -0.05, 10.6] in her 25 m hull, 0.15 m aft of the
     * canopy, the windscreen across the glass's height, the cockpit floor
     * (-1.15) on the block's own underside, and not one sample of the
     * cockpit outside her (the tool's own pick has its windscreen row
     * grazing the glass). */
    talon: { rise: 0.5, fwd: 1.2, run: 0.6, treads: 2 },
    /* tools/fit-raised.js, 2026-11-02. */
    dart: { rise: -0.078, fwd: 3.587, run: 0.5, treads: 1 },
    peregrine: { rise: 0.611, fwd: 3.421, run: 1, treads: 3 },
    wren: { rise: 0.262, fwd: 2.016, run: 0.75, treads: 2 },
    /* Her windscreen stood 0.3 m ahead of her glass: moved aft, no stair. */
    bollard: { rise: 0, fwd: -0.45, run: 0, treads: 0 },
    /* The tugs' glass is a long way BELOW the eye: down six treads. */
    sump: { rise: -1.302, fwd: 1.25, run: 1.75, treads: 6 },
    heavytug: { rise: -1.306, fwd: 1.301, run: 1.75, treads: 6 },
    longhaul: { rise: 0.458, fwd: 2.616, run: 1, treads: 3 },
    trader: { rise: -0.27, fwd: 0.837, run: 0.75, treads: 2 },
    enforcer: { rise: 0.535, fwd: 5.119, run: 1, treads: 3 },
    fighter: { rise: -0.775, fwd: 4.287, run: 1.25, treads: 4 }
  };
  function raisedCockpit(hullId) { return (hullId && RAISED[hullId]) || null; }

  /* ---- the bridge and the crew (2026-10-24, second pass) -----------------
   * Astra: "All ship cockpits have to be sized to the type of ship they
   * operate - M and L size ships might have multiple crew stations on the
   * bridge", "create them so that they match the geometry of the ship, but
   * with multiple crew stations", and "All ships which have crew stations
   * require crew quarters."
   *
   * Asked what decides the stations, she said use crew models if we have
   * them; there are none (no GLB has anything but the pilot's seat, and the
   * game draws no people), so they are built here, one per hand the hull
   * needs with you at the helm (Crew.crewNeeded(hullId, true)): engineers
   * first, then gunners. Her NPCs sit in them later.
   *
   * The helm keeps the room it has, rear screens, greebles and all: the
   * bulkhead behind the seat becomes an open arch, and the BRIDGE DECK
   * behind it carries the stations along its side walls, each a console
   * against the wall and a seat facing it. The sliding bridge door moves to
   * the aft end of the deck. On a narrow hull the stations go down the port
   * side only, so the way aft stays clear. */
  var STATION_LEN = 1.15;                // m of wall each station takes
  var STATION_CON = 0.32, STATION_SEAT = 0.50;   // console depth, seat depth from it
  var STATION_MAX = 6;
  var ARCH_HW = DOOR_HW;                 // the helm arch is the old doorway, open
  var ROLE_NAME = { engineer: 'Engineering', gunner: 'Gunnery' };
  /* Quarters: a bunk for every hand and one for you, two to a stack, down
   * the outboard wall, and down the inboard one too when there are more
   * than two stacks; lockers and a galley, as the navy yards' crew rooms
   * have (yard-navy-*.glb bay*Crew*: bunks, lockers, galley, kit). */
  var BUNK_LEN = 2.1, BUNK_W = 0.85, QUARTERS_W = 2.5, QUARTERS_H = 2.25;

  /* ---- the rest of her (2026-10-25) ----------------------------------------
   * Astra: "S ships aren't all one seaters. Some have crew positions for a
   * second pilot or gunner. M ships should have a small medbay, while S
   * ships have medical supplies in the cockpit." Asked which, and whether
   * the seat is needed to fly: the Wren and the Bollard have a co-pilot's
   * seat beside yours, the Lance a gunner's console behind you, the Talon
   * stays one seat — and the second seat is OPTIONAL. Nobody has to sit in
   * it (Crew.crewNeeded is unchanged); whoever you sign on does.
   *
   * And from M up, the rooms the crew's jobs were waiting for: an engine
   * room for the engineers' rounds, a medbay (small on an M, two beds from
   * L), and a cargo bay aft of the airlock, which is how cargo comes aboard.
   * Medbay and engine room off the passage to starboard.
   *
   * THE TURRET is a position for the one gunner a fitted turret takes
   * (crew.js turretCrewing), aft of the quarters to port, and it is there
   * only when a turret is fitted. Astra (same day): gunners otherwise work
   * the FORWARD guns and the seekers from the bridge's gunnery consoles
   * (crew.js gunnery) — no stock hull carries a turret, so a dome per
   * gunner, as first built, put every gunner in the wrong room. */
  var SECOND_SEAT = { wren: 'copilot', bollard: 'copilot', fighter: 'gunner' };
  var SIDE_GAP = 0.3;                      // m of passage wall between side rooms
  var MED = { M: [2.2, 2.4, 1], L: [2.6, 4.6, 2], XL: [2.8, 4.8, 2] };    // width, length, beds
  var ENGINE = { M: [2.6, 3.0], L: [3.0, 4.0], XL: [3.4, 5.0] };          // width, length
  var ENGINE_H = 2.7, TURRET_W = 2.2, TURRET_SEAT = 1.2, TURRET_MAX = 3;
  var CARGO = { M: [3.4, 4.0], L: [4.2, 6.0], XL: [5.2, 8.0] };           // width, length
  var CARGO_H = 2.9;
  /* The containers (cargokit.js) are a metre cube give or take, drawn at
   * the sheet's own size (the secure case's handles take it to 1.08 m, in
   * a 1.1 m slot); two of them stand 2.1 m, and a third would be into the
   * lights at 2.9. So a stack is two high now, not three (the 0.7 m boxes
   * before them went three), and a full hold is two to a slot. */
  var CRATE_SCALE = 1, CRATE_GAP = 0.02, CRATE_STACK = 2;
  var DOME_R = 0.42;                       // the turret's glass, over the gunner's head

  /* ---- LIFE SUPPORT (2026-11-09) -------------------------------------------
   * Astra: "build ship's life support into the game, including adding a
   * life support room with a console which can be used to repair the
   * ship's systems, as well as displaying the health of each." This file
   * is the place and the object; what the systems are, their health and
   * the repairs, and the console's screen, are another file's (the
   * `lifesupport` item is what that one looks for: exactly one a ship).
   *
   * From M up it is a room off the passage to starboard like the medbay
   * and the engine room, aft of them both - the free end of that wall on
   * every hull measured that day, so on all but one it is added without
   * any room moving a centimetre (an M's is 2 m long so that the two tugs'
   * 2.1 m of free wall takes it); on the Coldwater Tanker, with 1 m free,
   * the passage runs on 1.8 m as it does for any side room, and her hold
   * with it. Two hulls have it narrowed to her skin (the Mule's to 2 m,
   * the Crawler's to 2.5). On a decked hull it is on the main deck with
   * the medbay, by the lift (the engine room is down at the junction).
   *
   * On an S hull there is no room for a room, and she chose "a small
   * crouch-height service crawlspace aft of the seat on every S hull,
   * holding the console": see CRAWL below. */
  var LS = { M: [2.2, 2.0], L: [2.6, 2.8], XL: [2.8, 3.2] };              // width, length
  var LS_H = 2.25;
  /* THE RADIO ROOM (2026-12-19). Astra: "FTL radio should be an instrument
   * you interact with on the top deck", and then: "make sure it is a
   * reachable room on all models and that the console opens its own window
   * which you can't really easily get to from the F 1-F12 menus." So it is
   * a place you walk to, on the deck you fly her from, on every hull - and
   * what it opens is main.js's and radio.js's.
   *
   * WHERE, measured before it was chosen (doctrine 6: a throwaway copy of
   * this planner run over all 23 hulls through Render.shipInterior and the
   * real fitter, that day):
   *   - the five lift hulls: on the bridge deck, off the PORT wall of the
   *     lift lobby, running aft beside the car. The lobby is the only room
   *     on that deck with a wall to spare, and port is the side its glass
   *     can lose without the helm losing its view aft to starboard;
   *   - the other 18: on the main deck (their only one), off the STARBOARD
   *     wall of the passage, aft of whatever is already there - the
   *     crawlspace on an S, life support on an M or L, the reactor block on
   *     the four block hulls. The airlock is last down the port wall on
   *     every hull, so starboard is where the free wall is.
   * 23 of 23 placed, inside her, reached upright from the seat, nothing
   * left out and nothing misfit. What gave way: the Crawler's own radio
   * room is narrowed to 1.9 m; the Sump and the Heavy Tug have no free wall
   * at all, so their passage grows by the room (8.51 to 10.68 m, 8.56 to
   * 10.73 m) and their hold's deckhead comes down from 2.9 to 2.7 to stay
   * inside her. On the other 20 nothing that was there moves.
   *
   * An S's is a booth, and it is 1.8 m long where the design said "about
   * 1.2": with the console across its aft wall and a body 0.3 m from every
   * wall (walk.js RADIUS), anything shorter cannot be stepped into through
   * its own door. It takes no draw at all: it is placed by the rooms
   * already there, so no seed's ship changes but by having it. */
  var RADIO = { S: [1.3, 1.8], M: [1.6, 1.8], L: [2.0, 2.0], XL: [2.2, 2.2] };   // width, length
  var RADIO_H = 2.25;
  /* THE SCIENCE STATION (2026-12-24). Astra: "There should be a dedicated
   * science station, for example, on a survey vessel", and of the field
   * sweep four days before: "That should be from a science station only, a
   * room on board the ship or a panel on the MFD." No hull is sold as a
   * survey vessel; what makes her one is the instrument bolted to her. So
   * the room goes by the instrument, the way the turret's goes by the
   * turret: fit a survey scanner, a gravimeter, a magnetometer or a weather
   * sounder to anything from M up (Combat.surveyFitted) and she has one,
   * sell it and the space is wall again.
   *
   * `opts.science` is the side of the passage to try, -1 port or 1
   * starboard, aft of whatever is already there. render.js shipInterior
   * tries both and keeps the first that costs her nothing: no other room
   * left out, moved outside her or made smaller. Where neither side will
   * take it, the console is a page of her engineering station instead
   * (main.js stationPages). An S hull has neither, and keeps the panel. It
   * takes no draw, so the same seed is the same ship round it. */
  var SCIENCE = { M: [2.2, 2.4], L: [2.6, 2.8], XL: [3.0, 3.2] };         // width, length
  var SCIENCE_H = 2.25, SCIENCE_D = 0.55;  // its height; how deep its console stands off the aft wall
  /* THE FLEET ROOM (2026-12-24). Astra: "there should be a room on board
   * any ship from which fleet management can be performed", and of the
   * hulls with no space for one: "Console on small ships". A desk with the
   * whole fleet on it (fleetdesk.js), down the passage with the rest.
   *
   * It goes in the way the science station does, `opts.fleet` being the
   * side to try and `opts.fleetSize` a smaller floor where the usual one
   * will not go; render.js shipInterior keeps the first that costs her
   * nothing. The science station is settled before it, so nothing a ship
   * had yesterday moves out for this. Where the two want the one space,
   * the seat in it does both jobs (main.js stationPages).
   *
   * And where there is no space at all it is a console in the cockpit's
   * side wall, `opts.fleetConsole`: every S hull, the Capital, whose
   * passage is nothing but the way into her decks, and any hull whose
   * fit fills her. The Carrier was on that list until her command section
   * was built (2026-12-24, commandSection): her fleet plot's table is a
   * { kind: 'station', role: 'fleet' } item, so she is in FLEET_OWN, which
   * is neither tried for a room nor given the cockpit's console. No draws:
   * same seed, same ship. */
  var FLEET = { M: [2.2, 2.4], L: [2.6, 2.8], XL: [3.0, 3.2] };           // width, length
  /* What is tried where that will not go: a Meridian with no turret takes
   * the first, half the Peregrines (the reactor block's longer layout, which
   * is her seed's) only the second. */
  var FLEET_SMALL = [[2.0, 2.0], [1.8, 1.8]];
  var FLEET_H = 2.25, FLEET_D = 0.55;
  var FLEET_COCKPIT = { capital: 1 };
  var FLEET_OWN = { carrier: 1 };           // her fleet plot (commandSection) is her fleet room
  /* The console in the wall: half its length, how far it stands out, and
   * its top, which is under the sill of the side glass (0.81 over the floor
   * in a cockpit of the Talon's size, measured in all three looks) and goes
   * down with it in the smaller cabins of the Wren and the Lance (fleetWallTop). */
  function fleetWallTop(g) { return FLEET_WALL.top * Math.min(1, (g && g.k) || 1); }
  var FLEET_WALL = { hl: 0.31, d: 0.26, top: 0.78, slim: 0.21 };           // slim: how far out in a cabin too narrow for the other
  /* THE CRAWLSPACE. Not through the bulkhead behind you: aft of it is the
   * passage and its wall, and the only part of an S cockpit's aft wall
   * that is not in front of one or the other is 0.3-0.6 m wide (a Wren's
   * 0.32) - no hatch a body goes through. So the hatch is low in the
   * cockpit's own side wall, aft of the seat, and the crawlspace runs aft
   * from it outboard of the cockpit and alongside the passage, on the
   * cockpit's floor, the deckhead CRAWL_H over it: under a standing eye
   * (walk.js EYE 1.65), over a crouched one (CROUCH_EYE 1.1) and the head
   * above it. The side with the clear wall: starboard, but the Lance's
   * gunner works the starboard wall aft of the seat, so hers is to port.
   * Fitted to her hull here (crawlPlan) rather than by planFitted, because
   * it is planned off the cockpit, not the passage: where her nose is too
   * narrow outboard of the cockpit for a crawlspace of any width (the
   * Talon's nose block), a THROAT as wide as it allows runs aft from the
   * hatch into a bay where her hull has widened. */
  var CRAWL_H = 1.4, CRAWL_W = 1.3, CRAWL_MIN_W = 0.8, CRAWL_L = 2.6, CRAWL_MIN_L = 1.8;
  /* The throat overlaps the bay THROAT_LAP fore and aft, so a crouched
   * body (walk.js LOW_RADIUS each side) has 0.3 m of floor to turn from
   * one into the other. */
  var THROAT_MIN_W = 0.55, THROAT_LAP = 0.7;
  var HATCH_HW = 0.4, HATCH_MIN_HW = 0.3, HATCH_H = 1.2;

  /* ---- decks, the lift and the tram (2026-10-25) ----------------------------
   * Astra (2026-10-24): "for the Capital and Carrier ships, there's a
   * conning tower, which means the Bridge is on the top of it, and an
   * elevator must be used to traverse from that to the flight deck or other
   * parts of the ship." The flight deck is the Carrier's hangar; the stops
   * are the bridge, the main deck and airlock, the hangar, and a junction
   * from which "the player can walk the rest of the way to engineering";
   * and the XL hulls with no tower (Meridian, Leviathan, Crawler) get decks
   * and a lift too. Asked on 2026-10-25: the lift is a REAL RIDE, the hangar
   * holds YOUR PARKED CRAFT, and the long way aft to engineering is a TRAM.
   *
   * ONE PLAN, SEVERAL DECKS. The plan still holds every room (the meshes and
   * the tests read it whole), and `decks` holds a walk.js plan per deck — a
   * view of the same rooms, doors and items, with its own floor height. The
   * walker only ever walks one of them, so the lift is the only way between
   * decks, and walls on another deck never get in the way.
   *
   * THE LAYOUT, in the ship's own x/z: the bridge deck runs forward of the
   * lift shaft, everything below runs aft of it. The car opens forward onto
   * the bridge deck's lobby and aft onto every other deck. So no two decks'
   * rooms are ever stacked where you could see one from the other. */
  var DECKED = { capital: true, carrier: true, meridian: true, leviathan: true, crawler: true };
  /* Bridge floor above the main deck, m (the brief's first guesses). */
  /* The Capital and the Carrier are drawn at their true length (render.js
   * TRUE_LEN, 2026-10-25) with the bridge up in the tower the models give
   * them, so their drops are measured off those: the Capital's observation
   * gallery stands ~41.5 m over a main deck at her waterline, the
   * Carrier's island cab ~35 m over one just under her flight deck. */
  var TOWER = { capital: 41.5, carrier: 35, leviathan: 8, crawler: 5, meridian: 4 };
  /* THE NAVAL DECKS (claude/naval-decks.md, stage 2, 2026-11-23). On these
   * four the decks under the bridge are navaldeck.js's: her own airlock deck
   * (this file's main deck, the rooms at the foot of her tower) becomes the
   * deck NAVAL_MERGE names, and the old junction and the Carrier's old
   * hangar give way to her engineering deck and her hangar bays. The
   * Carrier's airlock deck is her hangar deck, 43.6 m under her island cab
   * rather than 35 (the deck her island stood on). */
  var NAVAL_MERGE = { capital: '1', carrier: '1', meridian: 'B', leviathan: 'A' };
  /* HER OWN ROOMS IN HER DECKS (2026-12-21). At 150 m (render.js TRUE_LEN)
   * the Capital's hull steps in 19 m aft of her bridge, to port of the foot
   * of her tower, and the rooms this file hangs off the passage there ran
   * 30 m aft of it: her quarters, medbay, life support and hold stood out of
   * her side. Asked, Astra chose to move them into her decks. So on these
   * hulls the tower's foot keeps the lift, a passage as long as the
   * airlock, and the airlock; each room named here is built as usual and
   * then moved, its furniture and door with it, into a compartment of her
   * merged deck that navaldeck.js leaves empty (null) for it: `zone` the
   * compartment, `side` 1 starboard or -1 port (off that side passage, the
   * door at its forward end as off this file's passage), 0 the centre (the
   * hold, its door forward onto the next zone's cross-passage, as it opened
   * onto the passage's aft end). Rooms sharing a side go aft in order. */
  var HOSTED = { capital: { quarters: { zone: 2, side: -1 }, turret: { zone: 2, side: -1 }, medbay: { zone: 2, side: 1 },
                            lifesupport: { zone: 2, side: 1 }, cargo: { zone: 2, side: 0 } } };
  /* The passage's length aft of the airlock, for the way onto her decks
   * (navalize's join). 3.0 m since 2026-12-23: 1.8 held one door, and the
   * twin passageways master built for a long run need two side by side. */
  var HOST_JOIN = 3.0;
  /* THE CRAWLER'S STACK (2026-12-23). Astra: "The Crawler is a station
   * that has engines on it and ships whole station modules for assembly;
   * it should be large. There's only two or three decks though, and it
   * also has a pilot's seat and can be flown from the cockpit. Three decks,
   * one of which is the reactor room and below that, the crew quarters,
   * FTL-radio room, an OPS section for engineering." Asked how they stack,
   * she chose reactor, then crew, then the holds, with the cockpit a pod
   * over them all and not a deck; asked her size, "Keep 164 m".
   *
   * So under the cockpit and its lobby, on the lift: deck 1 her reactor
   * (the engineering flat, moved up from under a tram deck she no longer
   * has), deck 2 her crew (quarters, medbay, life support, the radio room
   * and OPS, where the drive is run), deck 3 her holds and the airlock.
   * Her hull is a spine about 5 m wide and solid 30 m down under the
   * cockpit (measured, render.js hullFitter), so the decks stack in it.
   * Each is how far its floor is under the bridge's: a deck's room height
   * and a slab apart, the reactor's 3 m flat the tallest. Deck 3 keeps the
   * id 'main' because everything about an airlock is the main deck's. */
  var STACK = { crawler: { flat: 3.6, crew: 6.8, main: 10.2 } };
  var STACK_NAME = { bridge: 'Cockpit', flat: 'Deck 1 · reactor', crew: 'Deck 2 · crew · OPS', main: 'Deck 3 · holds · airlock' };
  /* The rooms her crew deck takes from the main deck, where every other
   * hull has them off its one passage. */
  var STACK_CREW = { quarters: 1, medbay: 1, lifesupport: 1, radio: 1, turret: 1, science: 1, fleet: 1 };
  TOWER.carrier = 43.6;
  /* 0.6 of that (2026-12-21, render.js TRUE_LEN): both hulls shrank, and
   * the drops were re-measured to put her airlock deck under her plating
   * (navaldeck.js NAVAL): the Capital's main deck 25.3 m under her bridge,
   * the Carrier's hangar deck 25.4 m, now straight under her flight deck. */
  TOWER.capital = 25.3;
  /* The Carrier at 275 m (2026-12-24): her hangar deck 39.05 m under her
   * island cab, where her launch deck clears the Corsair Runner and the
   * stowage under it does too (navaldeck.js NAVAL.carrier). */
  TOWER.carrier = 39.05;
  var LOBBY_L = 1.8, LOBBY_HW = 1.0;
  /* A LONGER LOBBY WHERE THE SHAFT HAS TO GO FURTHER AFT (2026-11-02).
   * Astra: "fit the lift in the crawler to the hull". The car sits straight
   * aft of the lobby, and on the Crawler that put the shaft 7.3-9.2 m aft
   * of the bridge door, where her bridge deck is wide but the decks below
   * pass through a gap in her frame: the car on the main and junction decks
   * ran a metre outside her plating (the fit test carried an exemption for
   * it). Measured over every deck at once, a centred 2 x 1.9 m shaft is
   * inside her from 10 m aft to 20 m aft, so the lobby runs on 2.1 m and
   * the shaft lands at 9.4-11.3 m, a little more than a metre clear of
   * the gap. */
  var LOBBY_EXTRA = { crawler: 2.1 };
  var CAR_HW = 1.0, CAR_D = 1.9, CAR_H = 2.4;
  /* The buttons down the car's wall, as many as she has stops: 0.4 m apart,
   * closer when that would run them off the end of the car (a Carrier's
   * seven stops, 2026-11-23). */
  function btnStep(n) { return Math.min(0.4, (CAR_D - 0.7) / Math.max(1, n - 1)); }
  var LIFT_SPEED = 3.0;                    // m/s, the car between decks
  /* A fast car in the tall towers, or forty metres is a quarter-minute in
   * a box. */
  var LIFT_FAST = { capital: 8.0, carrier: 8.0 };
  /* The two whose bridge is up in a conning tower with glass all round:
   * their bridge deck and lobby are glazed (meshes, towerGlass). */
  var TOWER_GLASS = { capital: true, carrier: true };
  var GLASS_SILL = 0.85, GLASS_HEAD = 0.25;
  function liftSpeed(hullId) { return LIFT_FAST[hullId] || LIFT_SPEED; }
  /* THE LIFT'S STOPS, as its panel lists them (main.js drawLiftPanel,
   * 2026-12-22): every deck the car stops at, top to bottom, by the name
   * the deck readout uses, `here` on the one `at` names. A plan with
   * `liftSides` (a deck where the car opens on two berths, fore and aft)
   * lists that deck once a side, `side` +1 forward and -1 aft. */
  function liftStops(plan, at) {
    if (!plan || !plan.deckOrder || !plan.deckY) return [];
    var names = plan.deckName || {};
    var order = plan.deckOrder.slice().sort(function (a, b) { return plan.deckY[b] - plan.deckY[a]; });
    var out = [];
    order.forEach(function (dk) {
      var nm = names[dk] || DECK_NAME[dk] || dk, sides = plan.liftSides && plan.liftSides[dk];
      if (sides && sides.length) {
        sides.forEach(function (sd) {
          out.push({ to: dk, side: sd.side, name: nm + '  ·  ' + sd.name, y: plan.deckY[dk], here: dk === at && sd.side === (plan.liftAt || {})[dk] });
        });
      } else out.push({ to: dk, name: nm, y: plan.deckY[dk], here: dk === at });
    });
    /* At a two-sided deck, "here" is the side you walked in on; with none
     * known, the first. */
    if (at && !out.some(function (r) { return r.here; })) {
      for (var i = 0; i < out.length; i++) if (out[i].to === at) { out[i].here = true; break; }
    }
    return out;
  }
  var DECK_H = 3.2;                        // main deck to the junction below it
  var PLAT_L = 3.2, PLAT_HW = 1.8;         // tram platforms
  var TRAM_HW = 1.3, TRAM_L = 3.0, TRAM_SPEED = 8.0;
  /* THE TRAMWAY STANDS TO STARBOARD OF HER LIFT'S WELL (2026-12-16). The
   * decked layout ran it down the centreline, 2.6 m wide, and a lift hull's
   * well comes down to port of it from x -3.01 to -1.01: the tram car ran
   * 0.29 m through the well's lining (liftWellClear) for the well's length,
   * and the platform rode down through the tram when it was under it.
   * Astra chose to move the tramway rather than narrow the tram or move the
   * well. Its port wall is now 0.11 m clear of the well, and its starboard
   * wall 0.1 m inside the platforms' (PLAT_HW). The naval decks place their
   * own tram (navaldeck, tram.x); this is the decked layout's. */
  var TRAM_X = 0.4;
  var SPINE = { capital: 38, carrier: 38, meridian: 34, leviathan: 34, crawler: 30 };
  var JUNCTION_ENGINE = [6.0, 7.0];        // the engine room down there: width, length
  var HANGAR = [22, 40, 9];                // the Carrier's: width, length, height
  var DECK_NAME = { bridge: 'Bridge', main: 'Main deck · airlock', junction: 'Engineering · tram', hangar: 'Hangar' };

  /* More hands than the bridge has room for (a Carrier's nine) share the
   * stations it does have in proportion, so gunnery is never crowded out. */
  function stationRoles(crew) {
    var out = [], i;
    if (!crew) return out;
    var e = crew.engineer || 0, g = crew.gunner || 0;
    if (e + g > STATION_MAX) {
      var e2 = Math.max(g ? 1 : 0, Math.round(STATION_MAX * e / (e + g)));
      e2 = Math.min(e2, STATION_MAX - (g ? 1 : 0));
      g = STATION_MAX - e2; e = e2;
    }
    for (i = 0; i < e; i++) out.push('engineer');
    for (i = 0; i < g; i++) out.push('gunner');
    return out;
  }

  /* ---- THE CRAWLSPACE'S PLACE (2026-11-09) ---------------------------------
   * Which side wall of the cockpit the hatch goes in, where along it, and
   * the crawlspace behind it, fitted to her hull. Returns { side, zc, hw,
   * xIn, bay: [x0, x1, z0, z1], throat: [..] or null }, or null if no wall
   * of her cockpit has room for a hatch (none today).
   *
   * Along the wall, the hatch has from where the cockpit's own floor starts
   * (the top tread of a raised cockpit's stair: the hatch's sill is the
   * cockpit floor) to 8 cm short of the side window, and short of anything
   * standing against that wall aft of the seat (a co-pilot's seat, the
   * Lance's gunner's console). As far aft in that as it goes, so the
   * crawlspace runs aft of the seat, not beside it.
   *
   * `fit` (render.js hullFitter): her hull, sampled as planFitted samples
   * a room, but from the crawlspace's own floor (the cockpit's) to its
   * deckhead. A bay CRAWL_W by CRAWL_L at the hatch if one fits, narrower
   * and shorter down to CRAWL_MIN; else the hatch opens into a THROAT as
   * wide as fits, which runs aft THROAT_LAP into a bay further aft. */
  function crawlPlan(geom, fit, items, bridge, doorFront, rz, rise, lock) {
    var sideX = geom.sideX, xIn = sideX + WALL_T;
    var n = rz ? rz.treads || 0 : 0, run = rz ? rz.run : 0;
    var zLevel = n > 0 ? doorFront + run * n / (n + 1) : bridge.z0;
    var zLo = zLevel + 0.08;
    function wallSpan(s) {
      var win = geom.sides && geom.sides[s < 0 ? 0 : 1], zHi = geom.meetZ;
      if (win) win.forEach(function (q) { zHi = Math.min(zHi, q[2] - 0.08); });
      /* Whatever stands against this wall within a body's reach of it. */
      items.forEach(function (it) {
        var c = it.counter;
        if (!c) return;
        var near = s > 0 ? c[2] > sideX - 0.6 : c[0] < -sideX + 0.6;
        if (near && c[3] > zLo && c[1] < zHi + 0.05) zHi = Math.min(zHi, c[1] - 0.05);
      });
      return zHi - zLo;
    }
    var side = 1, span = wallSpan(1);
    if (span < 2 * HATCH_MIN_HW) { var sp2 = wallSpan(-1); if (sp2 > span) { side = -1; span = sp2; } }
    if (span < 2 * HATCH_MIN_HW) return null;
    var hw = Math.min(HATCH_HW, span / 2), zc = zLo + hw, z1 = zc + hw + 0.06;
    function xs(w) { return side > 0 ? [xIn, xIn + w] : [-xIn - w, -xIn]; }
    /* Clear of the airlock, the one room an S hull has outboard of her
     * passage. */
    function clear(x0, x1, z0, zz1) {
      if (!lock) return true;
      return x1 <= lock.x0 - WALL_T || x0 >= lock.x1 + WALL_T || zz1 <= lock.z0 - WALL_T || z0 >= lock.z1 + WALL_T;
    }
    function inHull(x0, x1, z0, zz1) {
      if (!fit || !fit.inside) return true;
      var ys = [geom.floorY + 0.1, geom.floorY + CRAWL_H - 0.1];
      var sx = Math.max(0.1, Math.min(0.5, x1 - x0 - 0.2));
      for (var x = x0 + 0.1; x <= x1 - 0.1 + 1e-9; x += sx) {
        for (var z = z0 + 0.1; z <= zz1 - 0.1 + 1e-9; z += 0.25) {
          for (var i = 0; i < ys.length; i++) if (!fit.inside(x, ys[i], z)) return false;
        }
        for (i = 0; i < ys.length; i++) if (!fit.inside(x, ys[i], zz1 - 0.1)) return false;
      }
      return true;
    }
    function ok(x, z0, zz1) { return clear(x[0], x[1], z0, zz1) && inHull(x[0], x[1], z0, zz1); }
    var w, l, x;
    for (w = CRAWL_W; w >= CRAWL_MIN_W - 1e-9; w -= 0.1) {
      for (l = CRAWL_L; l >= CRAWL_MIN_L - 1e-9; l -= 0.2) {
        x = xs(w);
        if (ok(x, z1 - l, z1)) return { side: side, zc: zc, hw: hw, xIn: xIn, bay: [x[0], x[1], z1 - l, z1], throat: null };
      }
    }
    /* A throat into a bay further aft. */
    for (var zb1 = z1 - THROAT_LAP; zb1 >= z1 - 4; zb1 -= 0.1) {
      for (w = CRAWL_W; w >= CRAWL_MIN_W - 1e-9; w -= 0.1) {
        for (l = CRAWL_L; l >= CRAWL_MIN_L - 1e-9; l -= 0.2) {
          x = xs(w);
          if (!ok(x, zb1 - l, zb1)) continue;
          for (var wt = Math.min(w, 0.9); wt >= THROAT_MIN_W - 1e-9; wt -= 0.05) {
            var xt = xs(wt);
            if (ok(xt, zb1 - THROAT_LAP, z1)) {
              return { side: side, zc: zc, hw: hw, xIn: xIn, bay: [x[0], x[1], zb1 - l, zb1],
                       throat: [xt[0], xt[1], zb1 - THROAT_LAP, z1] };
            }
          }
        }
      }
    }
    /* Nothing fits (no hull to ask, or none we know): the default bay. */
    x = xs(CRAWL_W);
    return { side: side, zc: zc, hw: hw, xIn: xIn, bay: [x[0], x[1], z1 - CRAWL_L, z1], throat: null, unfitted: !!(fit && fit.inside) };
  }

  /* ---- whose colours ----------------------------------------------------
   * Keyed off the HULL, not the paint: the yard's paints are a hull colour
   * and a trim, and no paint makes a Runner into something else inside.
   * A player's Crawler wears `crawler_civilian` (render.js HULL_ASSIGN), so
   * the Syndicate Crawler is the library id `crawler_syndicate` — the inside
   * of one is Syndicate whoever ends up flying it. */
  var SYNDICATE = { runner: true, enforcer: true, enforcerheavy: true, crawler_syndicate: true };
  var NAVY = { cutter: true, capital: true, carrier: true, crawler_navy: true };

  function paletteFor(hullId, libId) {
    if (SYNDICATE[hullId] || SYNDICATE[libId]) return 'syndicate';
    if (NAVY[hullId] || NAVY[libId]) return 'navy';
    return 'civil';
  }

  /* Base colours, which the indoor lamp-at-the-eye shading in gl.js takes
   * down to roughly 40–65 %. Chosen so the room seen from the seat comes
   * out where the old flat-filled cockpit was (#131a25 and thereabouts),
   * with the light now coming from the instruments and the strips.
   *
   * THE SYNDICATE'S are the hull art's own: `synHullPlating`, `syndicate_
   * hullDark`, `syndicate_truss` greys, and the reds from the Crawler's
   * containers and the enforcers' accent trim (#792220, #a72e29). Dark
   * grey everywhere you put a hand or a foot, red where something is
   * telling you something. */
  var PALETTES = {
    civil: {
      wall: '#2a3442', floor: '#222a35', ceil: '#1c232d', console: '#26303e', glare: '#10151c',
      overhead: '#1f2834', bulk: '#283240', jamb: '#1c242f', leaf: '#3b4656', leafEdge: '#e0a63a',
      trim: '!#7fe6c8', light: '!#d8ecff', rib: '#334050', passWall: '#2c3542', passFloor: '#20262f',
      lockWall: '#2e3640', hazard: '#d9a521', hazardDark: '#1d1f24', seat: '#5a6474', seatPad: '#8a7052', seatPipe: '!#3f8f7c',
      hatch: '#3d4652', hatchLit: '!#7dffb0', hatchShut: '!#ff6b5a', locker: '#28303b', blanket: '#5a6b80'
    },
    navy: {
      wall: '#2e3744', floor: '#232a33', ceil: '#1e242c', console: '#29323e', glare: '#11161d',
      overhead: '#222a35', bulk: '#2d3643', jamb: '#1e252e', leaf: '#45505e', leafEdge: '#c9ced4',
      trim: '!#9fc4ff', light: '!#e8f0ff', rib: '#3a4553', passWall: '#303946', passFloor: '#22282f',
      lockWall: '#313a45', hazard: '#c9ced4', hazardDark: '#22406e', seat: '#5a6576', seatPad: '#2f5a9e', seatPipe: '!#5f86c4',
      hatch: '#414b57', hatchLit: '!#8fd8ff', hatchShut: '!#ff6b5a', locker: '#2b333d', blanket: '#33528a'
    },
    syndicate: {
      wall: '#2b2c2e', floor: '#1c1c1d', ceil: '#18181a', console: '#2a2a2c', glare: '#0e0e0f',
      overhead: '#232325', bulk: '#2f3033', jamb: '#1a1a1b', leaf: '#393b3d', leafEdge: '#a72e29',
      trim: '!#c8362f', light: '!#ffe2da', rib: '#4b4d51', passWall: '#2d2e30', passFloor: '#1e1e1f',
      lockWall: '#303134', hazard: '#792220', hazardDark: '#1c1c1d', seat: '#4a4b4f', seatPad: '#8e2a24', seatPipe: '!#a72e29',
      hatch: '#3a3b3e', hatchLit: '!#ff8a7a', hatchShut: '!#ff3b30', locker: '#262628', blanket: '#7a2420'
    }
  };

  function sizeLetter(s) { return s === 'S' || s === 'M' || s === 'L' || s === 'XL' ? s : 'M'; }

  /* ---- the deck plan -----------------------------------------------------
   * `geom` is Render.cockpitGeometry(spec). `opts`: { hullId, libId, size,
   * key } — `key` is the cockpit's own seed (cockpitSeed: hull + bornId),
   * so the ship you learned is the ship you keep.
   *
   * Cockpit — sliding door — passage — sliding door — airlock, front to
   * back. The passage gets longer as the ship gets bigger; past that the
   * rest of a big ship's decks are for later. */
  function plan(geom, opts) {
    opts = opts || {};
    var rng = stream('shipdeck|' + (opts.key || opts.hullId || ''));
    var size = sizeLetter(opts.size);
    var k = geom.k;
    var rooms = [], doors = [], items = [];
    /* FITTED TO HER HULL (planFitted, 2026-10-31): rooms left out, and
     * rooms narrowed or shortened, so that every room is inside her skin.
     * Each is only ever made smaller than it would have been. */
    var omit = opts.omit || {};
    function W(kind, dflt) { var v = opts.roomW && opts.roomW[kind]; return v > 0 ? Math.min(dflt, v) : dflt; }
    function Ln(kind, dflt) { var v = opts.roomL && opts.roomL[kind]; return v > 0 ? Math.min(dflt, v) : dflt; }
    /* Which deck the next item is on (only decked hulls have more than one). */
    var itemDeck = 'bridge';
    var H = geom.ceilY - geom.floorY;

    function room(id, kind, x0, x1, z0, z1, h, label) {
      var r = { id: id, kind: kind, x0: x0, x1: x1, z0: z0, z1: z1, y0: 0, y1: h, label: label };
      rooms.push(r);
      return r;
    }
    /* A sliding door across a wall of constant z. The box reaches 0.8 m
     * into each room, as walk.js's doors do, so the step across the sill is
     * always inside something; `shut` is what makes it a door rather than a
     * gap (Walk.standable honours it). */
    function slider(id, a, b, at, label) {
      var d = { id: id, a: a.id, b: b.id, axis: 'z', at: at, w: DOOR_HW * 2, h: DOOR_H,
                x0: -DOOR_HW, x1: DOOR_HW, z0: at - 0.8, z1: at + 0.8,
                slide: true, open: 0, shut: true, label: label };
      doors.push(d);
      return d;
    }

    /* Who works her: a station per hand, and a bunk per hand plus yours. */
    var roles = size === 'S' ? [] : stationRoles(opts.crew);
    var crewed = (roles.length > 0 || (size !== 'S' && opts.crew && opts.crew.total > 0)) && !omit.quarters;
    var sides = geom.sideX >= 1.5 ? [-1, 1] : [-1];
    var perSide = Math.ceil(roles.length / sides.length);
    var deckLen = roles.length ? perSide * STATION_LEN + 1.0 : 0;
    var bunks = crewed ? (opts.crew.total || roles.length) + 1 : 0;
    var stacks = Math.ceil(bunks / 2);
    var twoWalls = stacks > 2;
    var perWall = twoWalls ? Math.ceil(stacks / 2) : stacks;
    var qLen = crewed ? Math.max(2.6, perWall * BUNK_LEN + 1.4) : 0;

    /* A cockpit up in the nose (RAISED): not on a hull with a bridge deck
     * or decks, whose door is not at the cockpit's own bulkhead. */
    /* A cockpit up in (or down into) her nose (RAISED). Not on a decked
     * hull, whose cockpit is a deck of its own reached by lift. */
    var rz = opts.raised && !DECKED[opts.hullId] ? opts.raised : null;
    var rise = rz ? rz.rise : 0, run = rz ? rz.run : 0, lead = rz ? rz.fwd - rz.run : 0;
    /* The reactor block (BLOCK_HULLS): a bridge deck always, and a raised
     * cockpit's stair at the helm's arch, so her bridge deck and all aft of
     * it are on the one deck and its side door is a door at deck level. */
    var block = !!(BLOCK_HULLS[opts.hullId] && opts.block !== false && !DECKED[opts.hullId]);
    var blockV = block ? blockVariant(opts) : null, stairFoot = null;
    /* Variant A's door is in the bridge's starboard wall at its forward end:
     * a landing clear of the stations there (BLOCK_LANDING), the stations
     * aft of it. */
    var stationTop = 0;
    /* A raised cockpit stands `fwd` forward of where it was; the old deck
     * ran its passage on forward under it (`lead`). Here the bridge deck
     * takes that length instead, so every room aft of it is where it was. */
    var blockLead = 0;
    if (block) { blockLead = lead; lead = 0; deckLen = Math.max(deckLen, 3.0); if (blockV === 'A') { deckLen += BLOCK_LANDING; stationTop = BLOCK_LANDING; } }
    var bridge = room('cockpit', 'cockpit', -geom.sideX, geom.sideX, geom.bulkZ - (deckLen ? 0 : run), geom.frontZ, H, 'Cockpit');
    /* Its floor `rise` over the deck's forward of `stepZ`, the stair aft
     * of that down (or up) to the deck: floorAt. */
    if (rz) { bridge.y0 = rise; bridge.y1 = rise + H; }
    /* The bridge door's wall: the cockpit's own bulkhead on a one-seat
     * ship, the aft end of the bridge deck on a crewed one — at the foot
     * of the stair, when she has one. The bridge deck goes up with the
     * helm: its stations are worked from the helm's own floor. */
    var doorFront = geom.bulkZ - run, deck = null, stepZ = geom.bulkZ;
    if (deckLen && block) {
      var bz1 = geom.bulkZ - WALL_T, bz0 = bz1 - deckLen - run - blockLead;
      deck = room('bridgedeck', 'bridgedeck', -geom.sideX, geom.sideX, bz0, bz1, H, 'Bridge');
      doorFront = bz0; stepZ = bz1; stairFoot = bz1 - run;
    } else if (deckLen) {
      var dz1 = geom.bulkZ - WALL_T, dz0 = dz1 - deckLen;
      deck = room('bridgedeck', 'bridgedeck', -geom.sideX, geom.sideX, dz0 - run, dz1, H, 'Bridge');
      if (rz) { deck.y0 = rise; deck.y1 = rise + H; }
      doorFront = dz0 - run; stepZ = dz0;
    }
    /* The rooms off the passage (2026-10-25), measured first because the
     * passage has to be long enough for both of its walls: the quarters
     * and the turret to port, the medbay and the engine room to starboard. */
    var big = size !== 'S';
    var decked = !!(DECKED[opts.hullId] && opts.decks !== false);
    var stack = decked && STACK[opts.hullId] && global.NavalDeck && opts.naval !== false ? STACK[opts.hullId] : null;
    var gunners = big && opts.turret && !omit.turret ? 1 : 0;
    var tLen = gunners ? 0.6 + gunners * TURRET_SEAT + 0.2 : 0;
    /* On a decked hull the engine room is far aft, down at the junction. */
    var med = big && !omit.medbay && !block ? MED[size].slice() : null, eng = big && !decked && !omit.engine && !block ? ENGINE[size].slice() : null;
    if (med) med[0] = W('medbay', med[0]);
    if (eng) eng[0] = W('engine', eng[0]);
    /* Life support (2026-11-09), aft of them both to starboard. Never
     * left out (it is not in FIT_DROP): a ship has one. */
    var lsd = big && !omit.lifesupport && !block ? LS[size].slice() : null;
    if (lsd) lsd[0] = W('lifesupport', lsd[0]);
    /* The airlock is the last room down the port side, on every hull. */
    var rs = rampShape(opts.rampDrop, size, opts.rampMax);
    /* Fitted (planFitted): a narrower ramp, where her hull will not take
     * an airlock as wide as the usual one round it. */
    if (opts.rampHW > 0) rs.hw = Math.min(rs.hw, opts.rampHW);
    /* The room is sized for `rampDrop` (hullfit's, rounded up a quarter
     * metre so the fit tool and the game build the same room); the ramp is
     * angled for her true height, `rampReach`, so its foot is on the ground
     * and not a hand's width under it. */
    if (opts.rampReach > 0 && rs.mode !== 'lift') {
      rs.angle = Math.asin(Math.min(1, opts.rampReach / rs.len));
      rs.drop = opts.rampReach;
    } else if (opts.rampReach > 0) rs.drop = opts.rampReach;
    var lockLen = LOCK_LAND + rs.len + 0.25;
    var portNeed = (crewed ? qLen : 0) + (tLen ? SIDE_GAP + WALL_T + tLen : 0) + SIDE_GAP + WALL_T + lockLen;
    var stbdNeed = big ? (med ? med[1] : 0) + (eng ? (med ? SIDE_GAP + WALL_T : 0) + eng[1] : 0) : 0;
    /* The reactor block owns the starboard side (2026-11-23), and life
     * support (2026-11-09) was drawn before it, aft of the medbay and engine
     * room it replaced. Where life support goes on a block hull is not
     * decided yet (integration 2026-12-08), so a block hull has no room for
     * it - see `lsd` above - rather than one built through the block. */
    if (block) stbdNeed = BLOCK_CTL + WALL_T + BLOCK_RL;
    else if (lsd) stbdNeed += (med || eng ? SIDE_GAP + WALL_T : 0) + lsd[1];
    /* The radio room (2026-12-19, RADIO), the last down the starboard wall
     * and never left out. On a lift hull it is off the lobby, a deck up,
     * and asks nothing of this passage; an S's passage is already longer
     * than its booth (measured). So this is the one line by which the room
     * can lengthen a passage, and it does so on two hulls (the Sump and
     * the Heavy Tug). */
    var rdo = RADIO[size].slice();
    rdo[0] = W('radio', rdo[0]);
    if (big && !decked) stbdNeed += SIDE_GAP + WALL_T + rdo[1];
    /* The science station (SCIENCE), where there is an instrument to work. */
    var sci = big && opts.science && !omit.science && !(decked && HOSTED[opts.hullId]) ? SCIENCE[size].slice() : null;
    if (sci) {
      sci[0] = W('science', sci[0]);
      if (opts.science < 0) portNeed += SIDE_GAP + WALL_T + sci[1];
      else stbdNeed += (stbdNeed ? SIDE_GAP + WALL_T : 0) + sci[1];
    }
    /* The fleet room (FLEET), the same way. */
    var flt = big && opts.fleet && !omit.fleet && !(decked && HOSTED[opts.hullId]) ? (opts.fleetSize || FLEET[size]).slice() : null;
    if (flt) {
      flt[0] = W('fleet', flt[0]);
      if (opts.fleet < 0) portNeed += SIDE_GAP + WALL_T + flt[1];
      else stbdNeed += (stbdNeed ? SIDE_GAP + WALL_T : 0) + flt[1];
    }
    var len = PASSAGE_LEN[size] * (0.9 + 0.2 * rng.next());
    if (crewed) len = Math.max(len, qLen + 0.6);
    len = Math.max(len, portNeed + 0.6);
    if (big) len = Math.max(len, stbdNeed + 0.6);
    /* Hosted in her decks (HOSTED): the passage at the foot of her tower
     * is only as long as her airlock needs. The draw above is still taken,
     * so nothing after it on any hull changes. */
    var hosted = decked && !!HOSTED[opts.hullId] && !!global.NavalDeck && opts.naval !== false;
    /* ...and 1.8 m on past it: the way into her decks is off the
     * passage's port wall aft of the airlock (navalize), not through it. */
    if (hosted) len = SIDE_GAP + WALL_T + lockLen + 0.6 + HOST_JOIN;
    /* A ship bigger than her hull's fitted length (render.js shipInterior,
     * 2026-10-29) is run on aft: her hold takes the extra, or with no hold
     * her passage does. No draw is taken for it. */
    var stretch = opts.stretch > 0 ? opts.stretch : 0;
    if (!big) len += stretch;
    /* Raised (RAISED): the passage runs on forward under the cockpit to the
     * foot of its stair, and everything off it stays where it was. */
    len += lead;
    /* The lift (decked hulls): a lobby aft of the bridge door, then the
     * car; the main deck's passage starts aft of the car, a deck down. */
    var lobby = null, cars = {}, carZ = null;
    var p1 = doorFront - WALL_T;
    /* The reactor block: the avionics bay (B) aft of the bridge, then the
     * cross passage, then the passage. */
    var crossZ1 = null;
    if (block) {
      crossZ1 = doorFront - WALL_T - (blockV === 'B' ? BLOCK_BAY + WALL_T : 0);
      p1 = crossZ1 - BLOCK_CROSS - WALL_T;
    }
    if (decked) {
      lobby = room('lobby', 'lobby', -LOBBY_HW, LOBBY_HW, p1 - LOBBY_L - (LOBBY_EXTRA[opts.hullId] || 0), p1, PASSAGE_H, 'Lift lobby');
      carZ = [lobby.z0 - WALL_T - CAR_D, lobby.z0 - WALL_T];
      p1 = carZ[0] - WALL_T;
    }
    var p0 = p1 - len;
    /* Where the rooms off the passage hang from: its forward end, less how
     * far it was run on forward under a raised cockpit. */
    var pTop = p1 - lead;
    var passage = room('passage', 'passage', -PASSAGE_HW, PASSAGE_HW, p0, p1, PASSAGE_H, 'Passage');
    /* The bulkhead has thickness, and the plan's rooms are boxes that must
     * meet at a shared wall for a door to join them. So each door's box is
     * stretched across the wall's thickness: from the cockpit's aft wall to
     * the passage's forward one. */
    if (!block) {
      var dBridge = slider('bridge', deck || bridge, lobby || passage, doorFront, 'Bridge door');
      var bAft = lobby ? lobby.z1 : p1;
      dBridge.z0 = bAft - 0.8; dBridge.z1 = doorFront + 0.8; dBridge.wall = [bAft, doorFront];
    }
    /* The helm's arch: the old doorway, always open. */
    if (deck) {
      doors.push({ id: 'helm', a: bridge.id, b: deck.id, axis: 'z', at: geom.bulkZ, w: ARCH_HW * 2, h: DOOR_H,
                   x0: -ARCH_HW, x1: ARCH_HW, z0: deck.z1 - 0.8, z1: geom.bulkZ + 0.8,
                   wall: [deck.z1, geom.bulkZ], arch: true, open: 1, shut: false, label: 'Bridge' });
    }
    /* The quarters, off the port side of the passage, the door at their
     * forward end. Its leaves slide fore and aft into the passage wall. */
    var quarters = null;
    function makeQuarters(qz1) {
      var qx1 = -PASSAGE_HW - WALL_T;
      quarters = room('quarters', 'quarters', qx1 - W('quarters', QUARTERS_W), qx1, qz1 - qLen, qz1, QUARTERS_H, block ? 'Bunks' : 'Crew quarters');
      quarters.side = -1;
      var zc = qz1 - 0.7;
      doors.push({ id: 'quarters', a: passage.id, b: quarters.id, axis: 'x', at: -PASSAGE_HW, w: DOOR_HW * 2, h: DOOR_H,
                   x0: qx1 - 0.8, x1: -PASSAGE_HW + 0.8, z0: zc - DOOR_HW, z1: zc + DOOR_HW, zc: zc,
                   wall: [qx1, -PASSAGE_HW], slide: true, open: 0, shut: true, label: block ? 'Bunks door' : 'Quarters door' });
    }
    if (crewed && !block) makeQuarters(pTop - 0.3);

    /* A room off the passage, its door at its forward end, as the
     * quarters' is. `side` -1 for port, 1 for starboard; `z1` its forward
     * wall. The door's box spans the wall's thickness, as every door's does.
     * `host`, `hostHW` (2026-12-19): the room it hangs off and that room's
     * half-width, for the one side room that is not off the passage - the
     * radio room off a lift hull's lobby. Left out, the passage. */
    function sideRoom(id, kind, side, z1, width, length, h, label, doorLabel, host, hostHW) {
      host = host || passage;
      hostHW = hostHW > 0 ? hostHW : PASSAGE_HW;
      var xin = side * (hostHW + WALL_T);
      var x0 = side < 0 ? xin - width : xin, x1 = side < 0 ? xin : xin + width;
      var r = room(id, kind, x0, x1, z1 - length, z1, h, label);
      var zc = z1 - 0.7;
      var wall = side < 0 ? [xin, -hostHW] : [hostHW, xin];
      doors.push({ id: id, a: host.id, b: r.id, axis: 'x', at: side * hostHW, w: DOOR_HW * 2, h: DOOR_H,
                   x0: wall[0] - 0.8, x1: wall[1] + 0.8, z0: zc - DOOR_HW, z1: zc + DOOR_HW, zc: zc,
                   wall: wall, side: side, slide: true, open: 0, shut: true, label: doorLabel });
      r.side = side;
      return r;
    }
    var turret = null, medbay = null, engine = null, cargo = null, lifeRoom = null;
    if (big) {
      var zTop = pTop - SIDE_GAP;
      if (gunners && !block) {
        var tz1 = quarters ? quarters.z0 - SIDE_GAP - WALL_T : zTop;
        turret = sideRoom('turret', 'turret', -1, tz1, W('turret', TURRET_W), tLen, QUARTERS_H, 'Turret', 'Turret door');
      }
      if (med) medbay = sideRoom('medbay', 'medbay', 1, zTop, med[0], med[1], QUARTERS_H, 'Medbay', 'Medbay door');
      if (eng) engine = sideRoom('engine', 'engine', 1, medbay ? medbay.z0 - SIDE_GAP - WALL_T : zTop, eng[0], eng[1], ENGINE_H,
                                 'Engine room', 'Engine room door');
      /* Life support, the last room down the starboard wall (LS). */
      if (lsd) {
        var lsz1 = engine ? engine.z0 - SIDE_GAP - WALL_T : medbay ? medbay.z0 - SIDE_GAP - WALL_T : zTop;
        lifeRoom = sideRoom('lifesupport', 'lifesupport', 1, lsz1, lsd[0], lsd[1], LS_H, 'Life support', 'Life support door');
      }
      /* The cargo bay, off the passage's aft end (2026-10-26: it was aft of
       * the airlock, which now stands beside the passage). */
      /* `cargoHW`: a hold widened to her own beam (render.js shipInterior,
       * a ship bigger than her hull's fitted length). */
      if (!omit.cargo) {
        /* Fitted: `roomW.cargo` is a half-width, `roomL.cargo` a length. */
        var cz1 = p0 - WALL_T, cw = W('cargo', Math.max(Math.max(CARGO[size][0], 2 * LOCK_HW) / 2, opts.cargoHW > 0 ? opts.cargoHW : 0));
        var ch = opts.roomH && opts.roomH.cargo > 0 ? Math.min(CARGO_H, opts.roomH.cargo) : CARGO_H;
        cargo = room('cargo', 'cargo', -cw, cw, cz1 - Ln('cargo', CARGO[size][1] + stretch), cz1, ch, 'Cargo bay');
        var dCargo = slider('cargo', passage, cargo, p0, 'Cargo door');
        dCargo.z0 = cz1 - 0.8; dCargo.z1 = p0 + 0.8; dCargo.wall = [cz1, p0];
      }
    }
    /* THE AIRLOCK, last down the port side: the inner door in the passage
     * wall at its forward end, the landing inside it, the ramp aft of that
     * in the floor. Its door is `lock` and it SEALS: airlock.js holds it
     * shut whenever the room is not at the ship's own pressure. */
    var portTop = turret && !hosted ? turret.z0 - SIDE_GAP - WALL_T
                : quarters && !hosted ? quarters.z0 - SIDE_GAP - WALL_T : pTop - SIDE_GAP;
    /* The reactor block: the airlock first, by the cross passage, as she
     * drew it; or (`blockLockAft`, render.js, where a gear leg would stand
     * in the ramp's way there) aft of the bunks, as the old deck had it. */
    var lockAft = block && !!opts.blockLockAft;
    if (block && lockAft && crewed) makeQuarters(pTop - 0.3);
    if (block) portTop = lockAft && quarters ? quarters.z0 - SIDE_GAP - WALL_T : pTop - SIDE_GAP;
    var lock = sideRoom('airlock', 'airlock', -1, portTop, Math.max(2 * rs.hw + 0.3, W('airlock', LOCK_W)), lockLen, LOCK_H, 'Airlock', 'Airlock door');
    var dLock = doors[doors.length - 1];
    var blockOut = null;
    if (block) {
      /* Her bunks aft of the airlock, then her turret, if she has one. */
      if (crewed && !lockAft) makeQuarters(lock.z0 - SIDE_GAP - WALL_T);
      if (gunners) {
        var lowest = quarters && quarters.z0 < lock.z0 ? quarters : lock;
        turret = sideRoom('turret', 'turret', -1, lowest.z0 - SIDE_GAP - WALL_T, W('turret', TURRET_W), tLen, QUARTERS_H,
                          'Turret', 'Turret door');
      }
      blockOut = buildBlock({ variant: blockV, geom: geom, deck: deck, passage: passage, crossZ1: crossZ1, p1: p1,
                              stairFoot: stairFoot, rooms: rooms, doors: doors, items: items, room: room, hullId: opts.hullId,
                              ctlW: W('engine', BLOCK_RW), sideW: W('blockSide', BLOCK_SIDE), bayW: opts.roomW && opts.roomW.blockBay,
                              floor: geom.floorY - rise });
    }
    dLock.id = 'lock'; dLock.seal = true;
    var hinge = lock.z1 - LOCK_LAND, rxc = (lock.x0 + lock.x1) / 2;
    var rampSpec = { room: lock.id, xc: rxc, hw: rs.hw, x0: rxc - rs.hw, x1: rxc + rs.hw,
                     hinge: hinge, len: rs.len, foot: hinge - rs.len, angle: rs.angle, mode: rs.mode, drop: rs.drop,
                     /* Where it lands with her gear down: run along the floor below. */
                     run: rs.mode === 'lift' ? 0 : rs.len * Math.cos(rs.angle) };

    /* Things to use. */
    function item(kind, x, z, label, extra) {
      var it = { kind: kind, x: x, z: z, label: label, deck: itemDeck };
      for (var key in (extra || {})) it[key] = extra[key];
      items.push(it);
      return it;
    }
    /* Furniture you cannot stand in: the seat, the dash and both side
     * consoles. Counters in walk.js's sense, [x0, z0, x1, z1]. */
    /* TWO ABREAST (2026-11-22). A cockpit fit that seats you to one side
     * (render.js cabinOf: the L/XL fit B, on the left of two) moves the
     * helm there, and the seat beside you is the co-pilot's, mirrored
     * across the centre line, airliner-style. `opts.seatX` is the cabin's
     * seat in this room's units; 0 is the old single centre seat. */
    var seatX = Math.abs(opts.seatX) > 0.05
      ? Math.max(-(geom.consoleX - 0.30), Math.min(geom.consoleX - 0.30, opts.seatX)) : 0;
    item('seat', seatX, SEAT[1] - 0.05, 'Take the seat',
         { counter: [SEAT[0] + seatX, SEAT[1], SEAT[2] + seatX, SEAT[3]], sitZ: SEAT_SIT_Z });
    item('dash', 0, geom.dashNearZ, '', { counter: [-geom.dashHW, geom.dashNearZ - 0.02, geom.dashHW, geom.frontZ], silent: true });
    item('console', -geom.consoleX, geom.consoleZ0, '', { counter: [-geom.sideX, geom.consoleZ0, -geom.consoleX, geom.frontZ], silent: true });
    item('console', geom.consoleX, geom.consoleZ0, '', { counter: [geom.consoleX, geom.consoleZ0, geom.sideX, geom.frontZ], silent: true });
    /* The airlock's controls on its outboard wall at the landing (kind
     * `hatch`, as the old outer hatch was: whatever asked for the way out
     * still finds it), and the ramp's head in the floor aft of them. */
    itemDeck = 'main';
    item('hatch', lock.x0 + 0.3, dLock.zc, 'Airlock controls', { wallX: lock.x0 });
    item('ramp', rxc, hinge - 0.35, 'Ramp', { floor: true });

    /* THE STATIONS, down the deck's walls from the arch aft. Each is a
     * console against the wall and a seat facing it; the label says whose
     * it is, and that nobody is on watch until there is somebody to be. */
    var stations = [];
    itemDeck = 'bridge';
    roles.forEach(function (role, i) {
      var side = sides[i % sides.length], row = Math.floor(i / sides.length);
      var zc = (stairFoot !== null ? stairFoot : deck.z1) - stationTop - 0.15 - STATION_LEN * (row + 0.5);
      var xw = side * geom.sideX, xc = side * (geom.sideX - STATION_CON);
      var xs = side * (geom.sideX - STATION_CON - STATION_SEAT);
      var st = { role: role, side: side, z: zc, n: i };
      stations.push(st);
      item('console', (xw + xc) / 2, zc, '', { silent: true,
           counter: [Math.min(xw, xc), zc - 0.45, Math.max(xw, xc), zc + 0.45] });
      item('station', (xc + xs) / 2, zc, (ROLE_NAME[role] || role) + ' station',
           { role: role, counter: [Math.min(xc, xs), zc - 0.25, Math.max(xc, xs), zc + 0.25] });
    });

    /* THE QUARTERS: bunk stacks down the outboard wall from forward of
     * the door's line aft (and down the inboard wall aft of the door when
     * there are more than two stacks), lockers on the inboard wall, the
     * galley across the aft end. */
    var bunkAt = [];
    itemDeck = 'main';
    if (quarters) {
      var q = quarters;
      for (var s = 0; s < stacks; s++) {
        var inboard = twoWalls && s >= perWall;
        var n = inboard ? s - perWall : s;
        var bz1 = q.z1 - (inboard ? 1.4 : 0.2) - n * BUNK_LEN, bz0 = bz1 - BUNK_LEN + 0.1;
        var bx0 = inboard ? q.x1 - BUNK_W : q.x0, bx1 = bx0 + BUNK_W;
        bunkAt.push({ x0: bx0, x1: bx1, z0: bz0, z1: bz1, inboard: inboard,
                      two: s * 2 + 1 < bunks });
        item('bunk', (bx0 + bx1) / 2, (bz0 + bz1) / 2, '', { silent: true, counter: [bx0, bz0, bx1, bz1] });
      }
      var galleyZ1 = q.z0 + 0.62;
      var gx0 = q.x0 + BUNK_W, gx1 = twoWalls ? q.x1 - BUNK_W : q.x1;
      item('galley', (gx0 + gx1) / 2, q.z0 + 0.3, 'Galley', { counter: [gx0, q.z0, gx1, galleyZ1] });
      if (!twoWalls) {
        item('lockers', q.x1 - 0.2, (galleyZ1 + q.z1 - 1.4) / 2, '', { silent: true,
             counter: [q.x1 - 0.4, galleyZ1, q.x1, q.z1 - 1.3] });
      }
    }

    /* The reactor block's bunks room keeps the medical cabinet the medbay
     * would have had: against its forward wall, outboard of the door's
     * way in. */
    if (block && quarters) {
      var mcx0 = quarters.x0 + BUNK_W + 0.1, mcx1 = Math.min(quarters.x1 - 0.9, mcx0 + 0.55);
      if (mcx1 > mcx0 + 0.3) item('medcab', (mcx0 + mcx1) / 2, quarters.z1 - 0.22, 'Medical cabinet',
                                  { counter: [mcx0, quarters.z1 - 0.45, mcx1, quarters.z1] });
    }
    /* Bunks too narrow for it (the fit narrowed them): a shallower one on
     * the cross passage's forward wall at its port end, by the airlock. */
    if (block && blockOut && !items.some(function (it) { return it.kind === 'medcab'; })) {
      var xr = blockOut.cross, mx0 = xr.x0 + 0.05, mx1 = Math.min(xr.x0 + 0.65, xr.x1 - 1.0);
      item('medcab', (mx0 + mx1) / 2, xr.z1 - 0.15, 'Medical cabinet', { counter: [mx0, xr.z1 - 0.3, mx1, xr.z1] });
    }
    /* THE NEW ROOMS' FURNITURE (2026-10-25). Its own seeded stream, so
     * adding it moved nothing the old stream already decided. */
    var rng2 = stream('shipdeck2|' + (opts.key || opts.hullId || ''));
    var turrets = [], beds = [], crates = [], drive = null;
    if (turret) {
      /* The seat (one: a ship carries one turret) on the outboard half,
       * under its dome, a sight on an arm in front of it; aft, so the door
       * at the forward end is clear. Written for several should a ship ever
       * carry more. */
      for (var ti = 0; ti < gunners; ti++) {
        var tzc = turret.z0 + 0.6 + ti * TURRET_SEAT, tx = turret.x0 + 0.75;
        var tu = item('turret', tx, tzc, 'Turret seat', { role: 'gunner', yaw: 0, n: ti,
                      counter: [tx - 0.3, tzc - 0.3, tx + 0.3, tzc + 0.62] });
        turrets.push(tu);
      }
    }
    if (medbay) {
      /* Beds along the outboard wall, a cabinet on the inboard one aft of
       * the door. */
      var mOut = medbay.x1, nb = med[2];
      for (var bi = 0; bi < nb; bi++) {
        var mbz0 = medbay.z0 + 0.2 + bi * 2.2, mb = { x0: mOut - 0.9, x1: mOut, z0: mbz0, z1: mbz0 + 2.0 };
        beds.push(mb);
        item('medbed', (mb.x0 + mb.x1) / 2, (mb.z0 + mb.z1) / 2, '', { silent: true, counter: [mb.x0, mb.z0, mb.x1, mb.z1] });
      }
      var cabZ1 = Math.min(medbay.z1 - 0.7 - DOOR_HW - 0.15, medbay.z0 + 1.3);
      item('medcab', medbay.x0 + 0.22, (medbay.z0 + 0.2 + cabZ1) / 2, 'Medical cabinet',
           { counter: [medbay.x0, medbay.z0 + 0.2, medbay.x0 + 0.45, cabZ1] });
    }
    if (engine) {
      /* The drive trunk down the outboard wall, the console on the aft
       * wall, inboard of it. */
      var dDep = size === 'M' ? 1.0 : 1.2;
      drive = { x0: engine.x1 - dDep, x1: engine.x1, z0: engine.z0 + 0.3, z1: engine.z1 - 0.3, bands: 2 + Math.floor(rng2.next() * 3) };
      item('drive', engine.x1 - dDep / 2, (engine.z0 + engine.z1) / 2, '', { silent: true,
           counter: [drive.x0, drive.z0, drive.x1, drive.z1] });
      var ecx0 = engine.x0 + 0.25, ecx1 = Math.min(drive.x0 - 0.5, ecx0 + 1.2);
      item('engine', (ecx0 + ecx1) / 2, engine.z0 + 0.3, 'Drive console', { yaw: Math.PI,
           counter: [ecx0, engine.z0, ecx1, engine.z0 + 0.55] });
    }
    /* LIFE SUPPORT'S FURNITURE (2026-11-09): the scrubber cabinets in the
     * aft outboard corner, the air bottles racked down the outboard wall
     * forward of them, and the console on the aft wall inboard of the
     * scrubbers, facing forward into the room so you work it facing aft,
     * as the drive console is worked. No draws: every hull's is laid out
     * by her room's size alone. */
    var life = null;
    if (lifeRoom) {
      var lr = lifeRoom, lw = lr.x1 - lr.x0, ll = lr.z1 - lr.z0;
      /* A cabinet per 0.6 m of wall, two on an M or an L, three on an XL. */
      var nScrub = ll >= 3.1 ? 3 : 2, sDep = 0.6;
      var scrub = { x0: lr.x1 - sDep, x1: lr.x1, z0: lr.z0, z1: lr.z0 + nScrub * 0.6, n: nScrub };
      item('scrubber', (scrub.x0 + scrub.x1) / 2, (scrub.z0 + scrub.z1) / 2, '', { silent: true,
           counter: [scrub.x0, scrub.z0, scrub.x1, scrub.z1] });
      /* Bottles 0.26 m across in a rack 0.45 deep, from just forward of
       * the cabinets to a hand's width off the forward wall (5 cm, not a
       * hand's width, from the cabinets: on an M that is two bottles, not
       * one, seen 2026-11-09). */
      var tz0 = scrub.z1 + 0.05, tz1 = lr.z1 - 0.1, tR = 0.13, tanks = [];
      for (var tzc = tz0 + tR + 0.02; tzc + tR + 0.02 <= tz1 + 1e-9; tzc += 2 * tR + 0.05) {
        /* Oxygen and nitrogen alternately: the breathing mix is made up
         * from both. */
        tanks.push({ x: lr.x1 - 0.22, z: tzc, r: tR, h: 1.45, gas: tanks.length % 2 ? 'n2' : 'o2' });
      }
      if (tanks.length) {
        item('airtanks', lr.x1 - 0.22, (tz0 + tz1) / 2, '', { silent: true,
             counter: [lr.x1 - 0.45, tanks[0].z - tR - 0.02, lr.x1, tanks[tanks.length - 1].z + tR + 0.02] });
      }
      var lcx0 = lr.x0 + 0.25, lcx1 = Math.min(scrub.x0 - 0.15, lcx0 + 1.2);
      var lcon = item('lifesupport', (lcx0 + lcx1) / 2, lr.z0 + 0.3, 'Life support console', { yaw: Math.PI,
                      counter: [lcx0, lr.z0, lcx1, lr.z0 + 0.55], desk: 0.84, top: 1.6, floorDy: 0 });
      life = { room: lr.id, crawl: false, scrub: scrub, tanks: tanks, console: lcon, w: lw, l: ll };
    }
    if (cargo) {
      /* Crates in stacks down both walls, one or two high (CRATE_STACK),
       * the aisle clear; the manifest terminal by the door. */
      /* THE WAY ON TO HER DECKS (2026-12-22): on a Navy hull the door from
       * the hold to the rest of her (navalize's join, two of them side by
       * side since the twin passageways) is in the middle of her hold's
       * wall on the side her decks are; with cargo aboard, the stacks down
       * that wall stood in front of it and the way was shut. No stack
       * there: the hold's load goes in the slots it has (opts.load below). */
      var NVd = decked && global.NavalDeck && global.NavalDeck.NAVAL && global.NavalDeck.NAVAL[opts.hullId];
      var gapSide = NVd && NVd.style !== 'merchant' ? (NVd.cx < 0 ? -1 : 1) : 0;
      var gz = (cargo.z0 + cargo.z1) / 2, JOIN_CLEAR = 1.6;
      for (var cz = cargo.z0 + 0.3; cz + 1.1 <= cargo.z1 - 1.3; cz += 1.3) {
        [-1, 1].forEach(function (sd) {
          /* Every draw is still taken, loaded hold or not, so the rest of
           * this stream decides what it always decided. */
          var skip = rng2.next() < 0.15;
          var x0c = sd < 0 ? cargo.x0 + 0.1 : cargo.x1 - 1.2, cr = { x0: x0c, x1: x0c + 1.1, z0: cz, z1: cz + 1.1,
               high: Math.min(CRATE_STACK, 1 + Math.floor(rng2.next() * 3)), tint: rng2.next() };
          if (sd === gapSide && cz < gz + JOIN_CLEAR && cz + 1.1 > gz - JOIN_CLEAR) return;
          if (!skip || opts.load) crates.push(cr);
        });
      }
      /* A WIDENED HOLD (2026-10-29) has room for more than two walls of
       * crates: further rows inboard of them, a 1.8 m aisle kept clear down
       * the middle. Their own stream, so a hold of the usual width draws
       * nothing new and is the hold it always was. */
      var aisle = 0.9, inner = [];
      for (var ix0 = cargo.x0 + 1.3; ix0 + 1.1 <= -aisle; ix0 += 1.3) inner.push(ix0);
      for (var ix1 = cargo.x1 - 1.2 - 1.3; ix1 >= aisle; ix1 -= 1.3) inner.push(ix1);
      if (inner.length && opts.cargoHW > 0) {
        var rng3 = stream('shipdeck3|' + (opts.key || opts.hullId || ''));
        for (var cz2 = cargo.z0 + 0.3; cz2 + 1.1 <= cargo.z1 - 1.3; cz2 += 1.3) {
          inner.forEach(function (xi) {
            var skip2 = rng3.next() < 0.15;
            var cr2 = { x0: xi, x1: xi + 1.1, z0: cz2, z1: cz2 + 1.1, high: Math.min(CRATE_STACK, 1 + Math.floor(rng3.next() * 3)), tint: rng3.next() };
            if (!skip2 || opts.load) crates.push(cr2);
          });
        }
      }
      /* WHAT IS IN THE HOLD, NOT A RANDOM PILE (2026-10-28). The crates were
       * a seeded scatter, the same whatever she carried — "cargo crates are
       * random, they don't reflect what's actually in your hold". With
       * `opts.load` ({ fill 0..1, lines: [{ cid, t }] }) every slot down
       * both walls is a stack of up to CRATE_STACK, filled from the door aft in
       * proportion to how full she is, and each crate is tinted by what is
       * in it, so a hold of one cargo reads as one colour and a mixed one as
       * bands of several. Without it (no ship to ask), the old scatter. */
      if (opts.load) {
        /* FROM THE DOOR (2026-10-29). The comment above always said so; the
         * slots were filled from the far end, which left a half-empty hold
         * reading as an empty corridor from its door. Nearest the door
         * first, the wall rows before the inboard ones. */
        crates.sort(function (a, b) {
          return (b.z1 - a.z1) || (Math.abs(b.x0 + b.x1) - Math.abs(a.x0 + a.x1));
        });
        var units = crates.length * CRATE_STACK, full = Math.round(units * Math.max(0, Math.min(1, opts.load.fill || 0)));
        var lines = (opts.load.lines || []).filter(function (l) { return l.t > 0; });
        var total = lines.reduce(function (a, l) { return a + l.t; }, 0) || 1;
        /* EVERY LINE OF HER MANIFEST GETS CRATES (2026-10-29: "make sure that
         * the boxes in the hold are representative of what is actually in
         * the hold"). Each line its share of the filled units, at least one
         * however small, and its own stacks: a stack holds one cargo, so a
         * crate of medicine is never painted the colour of the ore beside
         * it, and a few tonnes of it are never rounded away. */
        if (lines.length && full < lines.length) full = Math.min(units, lines.length);
        var want = lines.map(function (l) { return Math.max(1, Math.round(full * l.t / total)); });
        var over = want.reduce(function (a, u) { return a + u; }, 0) - full;
        for (var wi = 0; over > 0 && wi < want.length * 4; wi++) {
          var most = want.indexOf(Math.max.apply(null, want));
          if (want[most] > 1) { want[most]--; over--; } else break;
        }
        /* Every line starts its own stack, so a line's odd last unit costs a
         * whole slot. Near full, those can add up to more slots than the
         * hold has, and the last line would run out of crates and its label
         * short of its tonnes; take units off the biggest line until the
         * stacks fit (2026-10-30, when stacks went from three to two). */
        var slotsFor = function () {
          return want.reduce(function (a, u) { return a + Math.ceil(u / CRATE_STACK); }, 0);
        };
        for (var wj = 0; slotsFor() > crates.length && wj < units; wj++) {
          var most2 = want.indexOf(Math.max.apply(null, want));
          if (want[most2] > 1) want[most2]--; else break;
        }
        var ci = 0, unitT = opts.load.cap > 0 ? opts.load.cap / units : 0;
        crates.forEach(function (cr) { cr.high = 0; cr.levels = []; });
        if (lines.length <= crates.length) {
          lines.forEach(function (l, li) {
            var left = want[li];
            while (left > 0 && ci < crates.length) {
              var cr = crates[ci++], h = Math.min(CRATE_STACK, left);
              cr.high = h; left -= h;
              cr.cid = l.cid; cr.tint = (hash('crate|' + l.cid) % 997) / 997;
              /* What this stack holds, in the line's own tonnes. */
              cr.tonnes = l.t * h / want[li];
              for (var lv = 0; lv < h; lv++) cr.levels.push({ cid: l.cid, t: l.t / want[li] });
            }
          });
        } else {
          /* MORE CARGOES THAN STACKS (2026-10-30). A small hold — a Mule's
           * has two slots — with a manifest of nine lines could only ever
           * show two of them, one container each. Each container says what
           * is in it now, so a stack need not be one cargo: here every
           * container is its own line, the biggest lines first, as many as
           * the hold has room for, two to a stack. What does not fit is
           * still on the manifest terminal by the door. */
          var order = lines.map(function (l, i) { return i; })
            .sort(function (a, b) { return lines[b].t - lines[a].t; });
          var budget = Math.min(units, Math.max(full, lines.length));
          var per = order.map(function () { return 1; });
          var spare = budget - per.length;
          if (spare < 0) { order = order.slice(0, budget); per = per.slice(0, budget); spare = 0; }
          /* The rest of the budget to the biggest lines, by size. */
          var totT = order.reduce(function (a, i) { return a + lines[i].t; }, 0) || 1;
          order.forEach(function (i, k) {
            var extra = Math.min(spare, Math.floor(spare * lines[i].t / totT));
            per[k] += extra;
          });
          var used = per.reduce(function (a, u) { return a + u; }, 0);
          for (var k2 = 0; used < budget && k2 < per.length; k2++, used++) per[k2]++;
          var slot = 0;
          order.forEach(function (i, k) {
            for (var u = 0; u < per[k] && slot < units; u++, slot++) {
              var cr2 = crates[Math.floor(slot / CRATE_STACK)];
              cr2.levels.push({ cid: lines[i].cid, t: lines[i].t / per[k] });
              cr2.high = cr2.levels.length;
            }
          });
          crates.forEach(function (cr3) {
            if (!cr3.levels.length) return;
            cr3.cid = cr3.levels[0].cid; cr3.tint = (hash('crate|' + cr3.cid) % 997) / 997;
            cr3.tonnes = cr3.levels.reduce(function (a, v) { return a + v.t; }, 0);
            cr3.mixed = cr3.levels.some(function (v) { return v.cid !== cr3.cid; });
          });
        }
        crates = crates.filter(function (cr) { return cr.high > 0; });
        if (!unitT) crates.forEach(function (cr) { delete cr.tonnes; });
      }
      /* A crate with a known cargo says what it is when you face it. */
      var ECO = global.Economy, nameOf = function (cid) {
        var c = ECO && ECO.BY_ID ? ECO.BY_ID[cid] : null;
        return c ? c.name : cid;
      };
      crates.forEach(function (cr) {
        /* A tenth of a tonne under a hundred: with stacks of two there are
         * more of them, and whole tonnes each added up to five short of a
         * 300 t line. */
        var tFmt = function (t) { return (t >= 100 ? Math.round(t) : t.toFixed(1)) + ' t'; };
        var lbl = !cr.cid ? ''
          : cr.mixed ? cr.levels.map(function (v) { return nameOf(v.cid) + (unitT ? ' ' + tFmt(v.t) : ''); }).join('  /  ')
          : nameOf(cr.cid) + (cr.tonnes ? '  ·  ' + tFmt(cr.tonnes) : '');
        /* What is in it, for a boarder pointing at it (boarding part 3):
         * the containers' cargoes and the stack's tonnes. */
        item('crate', cr.x0 + 0.55, cr.z0 + 0.55, lbl, { silent: !lbl, counter: [cr.x0, cr.z0, cr.x1, cr.z1], cid: cr.cid || null,
                                                         levels: (cr.levels || []).map(function (v) { return { cid: v.cid, t: v.t }; }),
                                                         tonnes: cr.tonnes || 0 });
      });
      item('cargo', cargo.x1 - 0.35, cargo.z1 - 0.25, 'Cargo manifest', { counter: [cargo.x1 - 0.6, cargo.z1 - 0.4, cargo.x1, cargo.z1] });
    }
    itemDeck = 'bridge';
    /* S: the second seat, and the medical supplies. */
    var second = size === 'S' ? (SECOND_SEAT[opts.hullId] || null) : null, seat2 = null;
    if (seatX) {
      /* The other of the two abreast: the same chair, across the aisle. */
      var cxm = -seatX;
      seat2 = item('copilot', cxm, SEAT[1] - 0.05, 'Co-pilot\'s seat', { role: 'pilot', yaw: 0, dz: 0, abreast: true,
                   sitZ: SEAT_SIT_Z,
                   counter: [cxm + SEAT[0], SEAT[1], cxm + SEAT[2], SEAT[3]] });
    } else if (second === 'copilot') {
      var cx2 = Math.min(geom.sideX * 0.62, geom.consoleX - 0.02);
      /* Set back from the console where the cockpit is short in the nose. */
      var dz2 = Math.min(0, geom.consoleZ0 - 0.04 - 0.14);
      seat2 = item('copilot', cx2, SEAT[1] - 0.05, 'Co-pilot\'s seat', { role: 'pilot', yaw: 0, dz: dz2,
                   sitZ: SEAT_SIT_Z + dz2,
                   counter: [cx2 - 0.26, SEAT[1] + dz2, cx2 + 0.26, Math.min(SEAT[3], geom.consoleZ0 - 0.02)] });
    } else if (second === 'gunner') {
      /* Behind you, against the starboard wall aft of the console: a
       * station like the bridge's, in a one-seat cockpit's room. */
      var gz = geom.bulkZ + 0.62, gside = 1;
      var gxw = gside * geom.sideX, gxc = gside * (geom.sideX - STATION_CON), gxs = gside * (geom.sideX - STATION_CON - STATION_SEAT);
      seat2 = { role: 'gunner', side: gside, z: gz, n: 0, cockpit: true };
      stations.push(seat2);
      item('console', (gxw + gxc) / 2, gz, '', { silent: true,
           counter: [Math.min(gxw, gxc), gz - 0.45, Math.max(gxw, gxc), gz + 0.45] });
      item('station', (gxc + gxs) / 2, gz, 'Gunner\'s station',
           { role: 'gunner', counter: [Math.min(gxc, gxs), gz - 0.25, Math.max(gxc, gxs), gz + 0.25] });
    }
    var medkit = null;
    if (size === 'S') {
      /* Low on the bulkhead, to port of the door, where a hand finds it
       * from the seat's side and nothing covers the glass. */
      var mkx1 = -DOOR_HW - 0.12, mkx0 = Math.max(-geom.sideX + 0.06, mkx1 - 0.55);
      /* Raised: on the bulkhead at the foot of the stair, on the deck. */
      medkit = { x0: mkx0, x1: mkx1, z: doorFront, dy: -rise };
      item('medkit', (mkx0 + mkx1) / 2, doorFront + 0.3, 'Medical supplies',
           { counter: [mkx0, doorFront, mkx1, doorFront + 0.24] });
    }
    /* S: THE SERVICE CRAWLSPACE (2026-11-09, CRAWL above). */
    if (size === 'S' && !omit.lifesupport) {
      var cr = crawlPlan(geom, opts.fit, items, bridge, doorFront, rz, rise, lock);
      if (cr) {
        var bayR = room('lifesupport', 'lifesupport', cr.bay[0], cr.bay[1], cr.bay[2], cr.bay[3], rise + CRAWL_H, 'Service crawlspace');
        bayR.y0 = rise; bayR.low = true; bayR.crawl = true; bayR.crawlSide = cr.side;
        var thrR = null;
        if (cr.throat) {
          thrR = room('lifesupport-throat', 'lifesupport', cr.throat[0], cr.throat[1], cr.throat[2], cr.throat[3], rise + CRAWL_H, 'Service crawlspace');
          thrR.y0 = rise; thrR.low = true; thrR.crawl = true; thrR.crawlSide = cr.side; thrR.throat = true;
        }
        var hs = cr.side, hW = hs > 0 ? [geom.sideX, cr.xIn] : [-cr.xIn, -geom.sideX];
        /* A door's box reaches 0.8 m into each room; into a crawlspace
         * narrower than that it would reach through the far wall (the
         * Talon's 0.6 m throat: a walker went straight through it), so on
         * that side it stops a crouched body's width short of it. */
        var into = (thrR || bayR), reach = Math.min(0.8, (into.x1 - into.x0) - 0.2);
        /* The hatch: a door in the cockpit's side wall like a side room's
         * in the passage's, a crouched body's width and height, its leaves
         * sliding fore and aft into the wall. `low`: only a walker who is
         * down goes through it (walk.js). On the cockpit's floor, so its
         * leaves are not moved down to the deck (yOff, below). */
        doors.push({ id: 'lifesupport', a: bridge.id, b: (thrR || bayR).id, axis: 'x', at: hs * geom.sideX,
                     w: cr.hw * 2, h: HATCH_H, hw: cr.hw,
                     x0: hW[0] - (hs > 0 ? 0.8 : reach), x1: hW[1] + (hs > 0 ? reach : 0.8), z0: cr.zc - cr.hw, z1: cr.zc + cr.hw, zc: cr.zc,
                     wall: hW, side: hs, slide: true, open: 0, shut: true, low: true, hatch: true,
                     label: 'Service crawlspace' });
        /* The console across the aft wall, the scrubber built into its
         * outboard end; the bottles racked down the outboard wall forward
         * of it, under the duct; a crouched body's height, its screen
         * sloped up to a crouched eye. */
        var bx0 = cr.bay[0], bx1 = cr.bay[1], bz0 = cr.bay[2];
        var xOut = hs > 0 ? bx1 : bx0, xInB = hs > 0 ? bx0 : bx1;
        var sW = Math.min(0.36, (bx1 - bx0) * 0.32);
        var scrubS = { x0: hs > 0 ? xOut - sW : xOut, x1: hs > 0 ? xOut : xOut + sW, z0: bz0, z1: bz0 + 0.42, n: 1 };
        var ccx0 = hs > 0 ? xInB + 0.06 : scrubS.x1 + 0.04, ccx1 = hs > 0 ? scrubS.x0 - 0.04 : xInB - 0.06;
        var scon = item('lifesupport', (ccx0 + ccx1) / 2, bz0 + 0.25, 'Life support console', { yaw: Math.PI,
                        counter: [Math.min(ccx0, scrubS.x0), bz0, Math.max(ccx1, scrubS.x1), bz0 + 0.42],
                        desk: 0.45, top: 0.98, floorDy: rise, low: true, conX: [ccx0, ccx1] });
        /* Bottles lying fore and aft, two high, strapped to the outboard
         * wall: a crawlspace has no floor to spare for a standing rack. */
        var stanks = [], sz0 = bz0 + 0.55, sz1 = Math.min(cr.bay[3] - 0.15, sz0 + 1.4);
        if (sz1 - sz0 >= 0.6) {
          [0.2, 0.47].forEach(function (yc, k) {
            stanks.push({ x: xOut - hs * 0.14, y: yc, z0: sz0, z1: sz1, r: 0.12, gas: k ? 'n2' : 'o2', lying: true });
          });
          item('airtanks', xOut - hs * 0.13, (sz0 + sz1) / 2, '', { silent: true,
               counter: [Math.min(xOut, xOut - hs * 0.28), sz0, Math.max(xOut, xOut - hs * 0.28), sz1] });
        }
        life = { room: bayR.id, crawl: true, side: hs, scrub: scrubS, tanks: stanks, console: scon,
                 throat: thrR ? thrR.id : null, hatch: { zc: cr.zc, hw: cr.hw, h: HATCH_H, xIn: cr.xIn } };
      }
    }

    /* THE RADIO ROOM (2026-12-19, RADIO above). Made here and not with the
     * other side rooms because on an S hull it has to stand clear of a
     * crawlspace that is only fitted just above. */
    var radioRoom = null, radio = null;
    if (stack) {
      /* Her crew deck's, on the port side where the airlock is a deck
       * below: built off the passage like any side room, moved up with the
       * others (STACK). */
      radioRoom = sideRoom('radio', 'radio', -1, lock.z1, rdo[0], rdo[1], RADIO_H, 'Radio room', 'Radio room door');
      itemDeck = 'crew';
    } else if (decked && lobby) {
      radioRoom = sideRoom('radio', 'radio', -1, lobby.z1 - SIDE_GAP, rdo[0], rdo[1], RADIO_H,
                           'Radio room', 'Radio room door', lobby, LOBBY_HW);
      itemDeck = 'bridge';
    } else {
      /* Aft of everything that already stands to starboard beside the
       * passage, whatever it is: nothing is named, so a room added there
       * one day pushes this one aft and not through itself. */
      var rz1 = pTop - SIDE_GAP;
      rooms.forEach(function (q) {
        if (q.x0 >= PASSAGE_HW && q.z1 > p0) rz1 = Math.min(rz1, q.z0 - SIDE_GAP - WALL_T);
      });
      radioRoom = sideRoom('radio', 'radio', 1, rz1, rdo[0], rdo[1], RADIO_H, 'Radio room', 'Radio room door');
      itemDeck = 'main';
    }
    /* The set, across the aft wall, facing whoever came in by the door: a
     * desk and a raked face like life support's, so E finds it the same
     * way (walk.js facing). */
    var rcx = (radioRoom.x0 + radioRoom.x1) / 2;
    var rcon = item('radio', rcx, radioRoom.z0 + 0.25, 'FTL radio', { yaw: Math.PI,
                    counter: [rcx - 0.4, radioRoom.z0, rcx + 0.4, radioRoom.z0 + 0.45], desk: 0.84, top: 1.6 });
    radio = { room: radioRoom.id, console: rcon };

    /* THE SCIENCE STATION (SCIENCE above): aft of everything on its side of
     * the passage, placed the way the radio room is, by what is there and
     * not by name. Its console is across the aft wall and its seat faces
     * it, so E finds it as it finds the turret's (`yaw`). The fleet room
     * (FLEET) is the same room with another desk in it. */
    function deskRoom(id, side, dim, h, depth, label, doorLabel, seat) {
      var ss = side < 0 ? -1 : 1, sz1 = pTop - SIDE_GAP;
      rooms.forEach(function (q) {
        if (q.kind === 'platform' || q.kind === 'tramway' || q.kind === 'hangar') return;
        if ((ss > 0 ? q.x0 >= PASSAGE_HW : q.x1 <= -PASSAGE_HW) && q.z1 > p0) sz1 = Math.min(sz1, q.z0 - SIDE_GAP - WALL_T);
      });
      var sroom = sideRoom(id, id, ss, sz1, dim[0], dim[1], h, label, doorLabel);
      itemDeck = stack ? 'crew' : 'main';
      /* In the smallest room, 10 cm to the wall away from the door, so there
       * is somewhere to stand between the doorway and the chair. */
      var scx = (sroom.x0 + sroom.x1) / 2 + (dim[0] < 2 ? ss * 0.1 : 0), shw = Math.min(1.05, dim[0] / 2 - 0.12);
      item('console', scx, sroom.z0 + depth / 2, '', { silent: true, counter: [scx - shw, sroom.z0, scx + shw, sroom.z0 + depth] });
      var ssz = sroom.z0 + depth + 0.34;
      var scon2 = item('station', scx, ssz, seat || label,
                       { role: id, yaw: Math.PI, counter: [scx - 0.25, ssz - 0.25, scx + 0.25, ssz + 0.30] });
      return { room: sroom.id, console: scon2, hw: shw };
    }
    var science = sci ? deskRoom('science', opts.science, sci, SCIENCE_H, SCIENCE_D, 'Science station', 'Science station door') : null;
    var fleet = flt ? deskRoom('fleet', opts.fleet, flt, FLEET_H, FLEET_D, 'Fleet room', 'Fleet room door', 'Fleet desk') : null;
    if (!fleet && opts.fleetConsole) fleet = fleetWall();
    /* THE CONSOLE IN THE COCKPIT'S WALL (FLEET_WALL). To port if there is
     * room, within the pilot's reach: as far forward as it will go behind
     * the side console, clear of whatever else is there and of the
     * crawlspace's hatch, with somewhere for a body to stand at it, and on
     * the cockpit's own floor and not its stair. */
    function fleetWall() {
      var FW = FLEET_WALL, zLo = geom.bulkZ + 0.04, best = null, D = FW.d;
      var hatches = doors.filter(function (d) { return d.a === bridge.id && d.axis === 'x'; });
      /* The narrowest cabin (one look of the Lance's) leaves 5 cm too little
       * between the full one and the seat, so there it is a slimmer one. */
      [[-1, FW.d], [1, FW.d], [-1, FW.slim], [1, FW.slim]].some(function (q) {
        var s = q[0]; D = q[1];
        var wall = s * geom.sideX, face = s * (geom.sideX - D), at = s * (geom.sideX - D - 0.32);
        for (var zc = (geom.consoleZ0 || 0) - 0.05 - FW.hl; zc - FW.hl >= zLo - 1e-9; zc -= 0.05) {
          var bx = [Math.min(wall, face), zc - FW.hl, Math.max(wall, face), zc + FW.hl];
          if (hatches.some(function (d) { return d.side === s && bx[3] > d.z0 - 0.04 && bx[1] < d.z1 + 0.04; })) continue;
          if (items.some(function (it) {
            var c = it.counter;
            if (!c || c[3] < zLo - 1 || (it.deck && it.deck !== 'bridge')) return false;
            return (bx[2] > c[0] - 0.02 && bx[0] < c[2] + 0.02 && bx[3] > c[1] - 0.02 && bx[1] < c[3] + 0.02) ||
                   (at > c[0] - 0.28 && at < c[2] + 0.28 && zc > c[1] - 0.28 && zc < c[3] + 0.28);
          })) continue;
          best = { s: s, zc: zc, bx: bx, at: at };
          return true;
        }
        return false;
      });
      if (!best) return null;
      itemDeck = 'bridge';
      item('console', best.s * (geom.sideX - D / 2), best.zc, '', { silent: true, counter: best.bx });
      var it = item('station', best.at, best.zc, 'Fleet console', { role: 'fleet', cockpit: true, stand: true });
      return { room: bridge.id, console: it, cockpit: true, side: best.s, zc: best.zc, d: D };
    }

    /* ---- THE DECKS (2026-10-25) ---------------------------------------------
     * The car is a room on every deck at the same x/z; each deck's landing
     * door is on the side that deck lies (forward for the bridge, aft for the
     * rest). Junction: a tram platform aft of the car, the tramway (not
     * walkable: you ride it), the far platform, and the engine room. Hangar
     * (Carrier only): one big bay aft of the car, pads marked on the floor. */
    var deckY = null, deckOrder = null, tram = null, hangarPads = null;
    if (decked) {
      var mainY = geom.floorY - (stack ? stack.main : (TOWER[opts.hullId] || 6));
      deckOrder = stack ? ['bridge', 'flat', 'crew', 'main'] : ['bridge', 'main', 'junction'];
      deckY = stack ? { bridge: geom.floorY, flat: geom.floorY - stack.flat, crew: geom.floorY - stack.crew, main: mainY }
                    : { bridge: geom.floorY, main: mainY, junction: mainY - DECK_H };
      if (opts.hullId === 'carrier') {
        deckOrder.push('hangar');
        /* Below the junction by the bay's whole height, so its ceiling clears
         * the tramway that runs aft over the same ground. */
        deckY.hangar = deckY.junction - (HANGAR[2] + 0.6);
      }
      deckOrder.forEach(function (dk) {
        var c = room('lift-' + dk, 'lift', -CAR_HW, CAR_HW, carZ[0], carZ[1], CAR_H, 'Lift');
        c.deck = dk; cars[dk] = c;
      });
      /* The landing doors. The bridge's is forward of the car, into the
       * lobby; every other deck's is aft of it. */
      var dlb = slider('lift-bridge', lobby, cars.bridge, lobby.z0, 'Lift');
      dlb.z0 = carZ[1] - 0.8; dlb.z1 = lobby.z0 + 0.8; dlb.wall = [carZ[1], lobby.z0]; dlb.deck = 'bridge'; dlb.lift = true;
      var dlm = slider('lift-main', cars.main, passage, carZ[0], 'Lift');
      dlm.z0 = p1 - 0.8; dlm.z1 = carZ[0] + 0.8; dlm.wall = [p1, carZ[0]]; dlm.deck = 'main'; dlm.lift = true;
      if (stack) {
        /* HER CREW DECK (STACK): a passage over the main deck's, the same
         * length and in the same place, its landing door the same; the
         * side rooms the main deck would have are moved up onto it below
         * (roomDeck), and OPS is across its aft end, over her hold. */
        var crewPas = room('crew-passage', 'naval', passage.x0, passage.x1, passage.z0, passage.z1, PASSAGE_H, 'Passage');
        crewPas.sub = 'passage'; crewPas.deck = 'crew';
        var dlc = slider('lift-crew', cars.crew, crewPas, carZ[0], 'Lift');
        dlc.z0 = p1 - 0.8; dlc.z1 = carZ[0] + 0.8; dlc.wall = [p1, carZ[0]]; dlc.deck = 'crew'; dlc.lift = true; dlc.navalFrame = true;
        rooms.forEach(function (r) {
          if (!STACK_CREW[r.kind] || r.deck) return;
          r.deck = 'crew';
          doors.forEach(function (d) { if (d.b === r.id && d.a === passage.id) { d.a = crewPas.id; d.deck = 'crew'; } });
        });
        /* OPS: where her drive is run from, as an engine room is - the
         * trunks down both walls, the console on the aft wall. */
        var oz1 = passage.z0 - WALL_T;
        var ops = room('engine', 'engine', -JUNCTION_ENGINE[0] / 2, JUNCTION_ENGINE[0] / 2, oz1 - JUNCTION_ENGINE[1], oz1, ENGINE_H, 'OPS · engineering');
        ops.fwdDoor = true; ops.ops = true; ops.deck = 'crew';
        var dop = slider('engine', crewPas, ops, passage.z0, 'OPS door');
        dop.z0 = oz1 - 0.8; dop.z1 = passage.z0 + 0.8; dop.wall = [oz1, passage.z0]; dop.deck = 'crew';
        engine = ops;
        itemDeck = 'crew';
        var oDep = 1.2;
        drive = { x0: ops.x1 - oDep, x1: ops.x1, z0: ops.z0 + 0.3, z1: ops.z1 - 0.3, bands: 3 + Math.floor(rng2.next() * 3), both: true };
        item('drive', ops.x1 - oDep / 2, (ops.z0 + ops.z1) / 2, '', { silent: true, counter: [drive.x0, drive.z0, drive.x1, drive.z1] });
        item('drive', ops.x0 + oDep / 2, (ops.z0 + ops.z1) / 2, '', { silent: true, counter: [ops.x0, drive.z0, ops.x0 + oDep, drive.z1] });
        item('engine', 0, ops.z0 + 0.3, 'OPS  —  drive console', { yaw: Math.PI, counter: [-0.7, ops.z0, 0.7, ops.z0 + 0.55] });
        /* What was built on the main deck in a room that is now on hers
         * goes up with it. */
        /* By where it stands, and only where nothing of the main deck's is
         * under it: the radio room is over the airlock, and the airlock's
         * hatch and ramp controls went up into it (found by
         * test/airlock.test.js). */
        var upRooms = rooms.filter(function (r) { return r.deck === 'crew' && r !== crewPas && r !== ops; });
        var downRooms = rooms.filter(function (r) { return !r.deck && r.kind !== 'lift'; });
        var inR = function (it) { return function (r) { return it.x >= r.x0 - 1e-6 && it.x <= r.x1 + 1e-6 && it.z >= r.z0 - 1e-6 && it.z <= r.z1 + 1e-6; }; };
        items.forEach(function (it) {
          if (it.deck !== 'main') return;
          if (upRooms.some(inR(it)) && !downRooms.some(inR(it))) it.deck = 'crew';
        });
        bunkAt.forEach(function (b) { b.deck = 'crew'; });
        beds.forEach(function (b) { b.deck = 'crew'; });
      }
      /* The junction: platform, tramway, platform, engine room. */
      if (!stack) {
      var pa1 = carZ[0] - WALL_T;
      var platA = room('platform-fwd', 'platform', -PLAT_HW, PLAT_HW, pa1 - PLAT_L, pa1, CAR_H + 0.4, 'Tram platform');
      var dlj = slider('lift-junction', cars.junction, platA, carZ[0], 'Lift');
      dlj.z0 = pa1 - 0.8; dlj.z1 = carZ[0] + 0.8; dlj.wall = [pa1, carZ[0]]; dlj.deck = 'junction'; dlj.lift = true;
      var spine = Ln('spine', SPINE[opts.hullId] || 32);
      var way = room('tramway', 'tramway', TRAM_X - TRAM_HW, TRAM_X + TRAM_HW, platA.z0 - spine, platA.z0, CAR_H + 0.4, 'Tramway');
      way.walk = false;
      var platB = room('platform-aft', 'platform', -PLAT_HW, PLAT_HW, way.z0 - PLAT_L, way.z0, CAR_H + 0.4, 'Tram platform');
      var ej1 = platB.z0 - WALL_T;
      var engJ = room('engine', 'engine', -JUNCTION_ENGINE[0] / 2, JUNCTION_ENGINE[0] / 2, ej1 - JUNCTION_ENGINE[1], ej1, ENGINE_H, 'Engine room');
      engJ.fwdDoor = true;
      var dej = slider('engine', platB, engJ, platB.z0, 'Engine room door');
      dej.z0 = ej1 - 0.8; dej.z1 = platB.z0 + 0.8; dej.wall = [ej1, platB.z0];
      engine = engJ;
      /* Where the tram stands at each end, and where you step off. */
      tram = { a: platA.z0 - TRAM_L / 2, b: way.z0 + TRAM_L / 2, offA: platA.z0 + 0.8, offB: platB.z1 - 0.8,
               z0: way.z0, z1: way.z1, x: TRAM_X };
      itemDeck = 'junction';
      item('tram', TRAM_X, platA.z0 + 0.45, 'Tram  —  aft to engineering', { to: 'b', counter: [TRAM_X - TRAM_HW, platA.z0, TRAM_X + TRAM_HW, platA.z0 + 0.12] });
      item('tram', TRAM_X, platB.z1 - 0.45, 'Tram  —  forward to the lift', { to: 'a', counter: [TRAM_X - TRAM_HW, platB.z1 - 0.12, TRAM_X + TRAM_HW, platB.z1] });
      /* The engine room's furniture, as on a smaller hull's: the drive
       * trunk down both walls, the console on the aft wall. */
      var dDep = 1.2;
      drive = { x0: engJ.x1 - dDep, x1: engJ.x1, z0: engJ.z0 + 0.3, z1: engJ.z1 - 0.3, bands: 3 + Math.floor(rng2.next() * 3), both: true };
      item('drive', engJ.x1 - dDep / 2, (engJ.z0 + engJ.z1) / 2, '', { silent: true, counter: [drive.x0, drive.z0, drive.x1, drive.z1] });
      item('drive', engJ.x0 + dDep / 2, (engJ.z0 + engJ.z1) / 2, '', { silent: true, counter: [engJ.x0, drive.z0, engJ.x0 + dDep, drive.z1] });
      item('engine', 0, engJ.z0 + 0.3, 'Drive console', { yaw: Math.PI, counter: [-0.7, engJ.z0, 0.7, engJ.z0 + 0.55] });
      }
      if (deckY.hangar !== undefined) {
        var hz1 = carZ[0] - WALL_T;
        var bay = room('hangar', 'hangar', -HANGAR[0] / 2, HANGAR[0] / 2, hz1 - HANGAR[1], hz1, HANGAR[2], 'Hangar');
        var dlh = slider('lift-hangar', cars.hangar, bay, carZ[0], 'Lift');
        dlh.z0 = hz1 - 0.8; dlh.z1 = carZ[0] + 0.8; dlh.wall = [hz1, carZ[0]]; dlh.deck = 'hangar'; dlh.lift = true;
        /* Three pads down the bay; your craft stand on them (render.js). */
        hangarPads = [];
        itemDeck = 'hangar';
        for (var hp = 0; hp < 3; hp++) {
          var pz = bay.z1 - 9 - hp * 11, px = hp % 2 ? 4.5 : -4.5;
          hangarPads.push({ x: px, z: pz, r: 4.2 });
          item('pad', px, pz, '', { silent: true, counter: [px - 3.0, pz - 4.0, px + 3.0, pz + 4.0] });
        }
        item('hangardoor', 0, bay.z0 + 0.6, 'Hangar doors', {});
      }
      /* The buttons: one per other deck, on the car's starboard wall, ▲ up
       * and ▼ down from the deck you are on — arrows, not words, for which
       * way (Astra's rule for anything that points). Picked by looking at
       * one (`aim`), not by which is nearest. */
      deckOrder.forEach(function (here, hi) {
        itemDeck = here;
        var n = 0;
        deckOrder.forEach(function (to, ti) {
          if (to === here) return;
          var arrow = ti < hi ? '▲' : '▼';
          item('liftbtn', CAR_HW - 0.12, carZ[0] + 0.35 + n * btnStep(deckOrder.length - 1), arrow + '  ' + (stack ? STACK_NAME : DECK_NAME)[to], { to: to, aim: true });
          n++;
        });
      });
    }

    /* Where you stand when you get up: in the bay between the seat and the
     * bulkhead, facing aft at the door. And where you come aboard: inside
     * the hatch, facing forward up the passage. */
    var bay = (SEAT[1] - 0.30 + geom.bulkZ + 0.30) / 2;
    var spawn = { x: seatX, z: bay, yaw: Math.PI };   // behind your own seat
    /* Coming aboard you are on the airlock's landing, facing its inner
     * door across the ship. */
    var aboard = { x: rxc, z: hinge + 0.6, yaw: Math.PI / 2 };

    /* The first three rooms are always cockpit, passage, airlock (the old
     * plan's order, which callers index); the bridge deck and quarters
     * follow when she has them. */
    var ORDER = { cockpit: 0, passage: 1, airlock: 2, bridgedeck: 3, quarters: 4,
                  turret: 5, medbay: 6, engine: 7, cargo: 8, lobby: 9, lift: 10,
                  platform: 11, tramway: 12, hangar: 13, naval: 14, lifesupport: 15, radio: 16, science: 17, fleet: 18 };
    rooms.sort(function (a, b) { return ORDER[a.kind] - ORDER[b.kind]; });

    /* Every room, door and item knows its deck. */
    /* `radio` (2026-12-19) is here for the lift hulls, whose radio room is
     * off the lobby; with no lift there is one deck and this is not read. */
    var BRIDGE_KINDS = { cockpit: 1, bridgedeck: 1, lobby: 1, radio: 1 };
    var JUNCTION_KINDS = { platform: 1, tramway: 1 };
    rooms.forEach(function (r) {
      if (r.deck) return;
      r.deck = !decked ? 'main' : BRIDGE_KINDS[r.kind] ? 'bridge' : JUNCTION_KINDS[r.kind] || (r.kind === 'engine') ? 'junction'
             : r.kind === 'hangar' ? 'hangar' : 'main';
    });
    var roomDeck = {};
    rooms.forEach(function (r) { roomDeck[r.id] = r.deck; });
    doors.forEach(function (d) {
      if (!d.deck) d.deck = decked ? (d.id === 'helm' || d.id === 'bridge' ? 'bridge' : roomDeck[d.a] || 'main') : 'main';
      d.yOff = deckY ? deckY[d.deck] - geom.floorY : -rise;
      /* The crawlspace's hatch is in the cockpit's wall, on its floor. */
      if (d.hatch) d.yOff = 0;
    });
    if (!decked) items.forEach(function (it) { it.deck = 'main'; });

    var out = {
      kind: 'ship', hullId: opts.hullId || '', palette: paletteFor(opts.hullId, opts.libId),
      tower: !!(decked && TOWER_GLASS[opts.hullId]),
      rooms: rooms, doors: doors, items: items, spawn: spawn, aboard: aboard,
      /* The deck's floor. A raised cockpit's is `raised.rise` above it
       * (floorAt); every other hull's cockpit is on the deck. */
      floorY: geom.floorY - rise, k: k, bay: bay, size: size,
      raised: rz ? { rise: rise, run: run, fwd: rz.fwd, treads: rz.treads || 0, stepZ: stepZ,
                     doorZ: stairFoot !== null ? stairFoot : doorFront, block: block } : null,
      stations: stations, bunks: bunks, bunkAt: bunkAt, sides: sides,
      turrets: turrets, beds: beds, crates: crates, drive: drive, second: second, medkit: medkit,
      ramp: rampSpec,
      /* Life support (2026-11-09): its room's id, the console item, and
       * what meshes() dresses it with. */
      life: life,
      /* The radio room (2026-12-19): its room's id and the console item. */
      radio: radio,
      /* The science station (2026-12-24), or null: its room's id, the
       * console's item, and its half-width. */
      science: science,
      /* The fleet's (2026-12-24, FLEET): { room, console } and `hw` in a
       * room of its own, `shared` on the science station's seat, `cockpit`
       * (with its `side` and `zc`) in the cockpit's wall. */
      fleet: fleet
    };
    var deckAll = deckOrder;
    if (blockOut) {
      out.block = blockV;
      out.naval = { block: true, variant: blockV, style: BLOCK_MILITARY[opts.hullId] ? 'navy' : 'merchant', cx: 0,
                    reactors: blockOut.reactors, misfit: [], narrowed: [], dropped: [], lowered: [] };
    }
    if (decked && NAVAL_MERGE[opts.hullId] && global.NavalDeck && opts.naval !== false) {
      var nv = navalize({ out: out, geom: geom, opts: opts, carZ: carZ, deckY: deckY, rooms: rooms, doors: doors, items: items });
      if (nv) {
        deckY = nv.deckY; deckOrder = nv.deckOrder; deckAll = nv.deckAll; tram = nv.tram; hangarPads = nv.hangarPads;
        out.naval = nv.naval; out.deckName = nv.deckName; out.hangarY = nv.hangarY; out.drive = null;
      }
      /* The Carrier's launch deck and stowage (launchBay, 2026-12-22). */
      if (nv && LAUNCH[opts.hullId]) {
        var lbay = launchBay({ hullId: opts.hullId, deckY: deckY, rooms: rooms, doors: doors, items: items, fit: opts.fit });
        if (lbay && lbay.refused) out.launchRefused = lbay.refused;
        else if (lbay) {
          out.launch = lbay;
          out.deckName = out.deckName || {};
          for (var lk in lbay.deckName) out.deckName[lk] = lbay.deckName[lk];
          if (deckAll.indexOf('stowage') < 0) deckAll.push('stowage');
          if (lbay.command && deckAll.indexOf('flag') < 0) deckAll.push('flag');
          /* Her fleet room is the plot (FLEET, FLEET_OWN). */
          if (lbay.command) out.fleet = { room: 'cmd-plot', console: lbay.command.fleet, own: true };
          deckAll.sort(function (a, b) { return deckY[b] - deckY[a]; });
        }
      }
    }
    /* THE ENGINEERING FLAT (2026-11-23): the L hulls and the Crawler, a deck
     * under her own with her reactor. No lift goes there: ladders and
     * trunks do. */
    var flat = null;
    if (FLAT_HULLS[opts.hullId] && global.NavalDeck && opts.naval !== false) {
      flat = flatten({ out: out, geom: geom, opts: opts, decked: decked, deckY: deckY, rooms: rooms, doors: doors, items: items,
                       stack: stack, carZ: carZ });
      if (flat) {
        deckY = flat.deckY; deckAll = flat.deckAll; out.naval = flat.naval;
        out.deckName = flat.deckName;
        if (!decked) deckOrder = [];
      }
    }
    /* The tram's ends and every escape trunk's, each marked as a way into
     * another space: a sign, a gate or hatch, a pair of lamps (2026-12-12,
     * entranceCues). After navalize and flatten, which are where most of
     * them come from. */
    var cueSet = entranceCues(items, tram);
    out.cues = cueSet.cues; out.gates = cueSet.gates;
    if (decked || flat) {
      /* A walk.js plan per deck: the same objects, filtered, with that
       * deck's floor. `ship` points back at the whole. */
      out.deckY = deckY; out.deckOrder = deckOrder; out.deckAll = deckAll; out.tram = tram; out.hangarPads = hangarPads;
      out.carZ = carZ; out.decks = {};
      deckAll.forEach(function (dk) {
        var v = {};
        for (var key in out) v[key] = out[key];
        v.deck = dk; v.floorY = deckY[dk]; v.ship = out; v.decks = null;
        v.rooms = rooms.filter(function (r) { return r.deck === dk && r.walk !== false; });
        v.doors = doors.filter(function (d) { return d.deck === dk; });
        v.items = items.filter(function (it) { return it.deck === dk; });
        /* A bunk or a bed that says which deck it is on (STACK: her crew
         * deck's) is only that deck's; any other is every deck's, as before. */
        v.bunkAt = (out.bunkAt || []).filter(function (b) { return !b.deck || b.deck === dk; });
        v.beds = (out.beds || []).filter(function (b) { return !b.deck || b.deck === dk; });
        /* A trunk's hatch is one object shared by the deck views of both
         * its ends, so it opens to you from either and is still open when
         * you come out of the top. */
        v.gates = out.gates.filter(function (g) { return g.deck === dk || (g.ends && g.ends[dk]); });
        out.decks[dk] = v;
      });
      /* A hull with no lift has no bridge deck of her own: you get up from
       * the seat onto her one deck, which walks as it always did (no deck
       * name: the cockpit is seen through its door from it, shipWalkClip). */
      if (!decked) { out.decks.bridge = out.decks.main; out.decks.main.deck = undefined; }
      /* Her wells and her hoist's square are not floor (launchBlocked). */
      if (out.launch) ['main', 'stowage'].forEach(function (dk) {
        var v = out.decks[dk];
        if (!v) return;
        var prev = v.blocked, lbk = launchBlocked(out, dk);
        v.blocked = function (x, z) { return !!(prev && prev(x, z)) || lbk(x, z); };
      });
    }
    return out;
  }

  /* ---- A DECK THAT FITS HER (2026-10-31) -----------------------------------
   * Astra: "all ships should have interiors that exist as part of the ship
   * itself", "that follow the rules of making physical sense". Asked what
   * gives when a room will not fit, she chose shrink, then drop: a room is
   * narrowed or shortened to her hull, down to a size it can still do its
   * job in, and below that it is left out (its job goes to the consoles
   * that remain).
   *
   * `opts.fit.inside(x, y, z)` (render.js hullFitter) says whether a point,
   * in the plan's metres, is inside her hull. Each room is sampled a hand's
   * width in from its walls, at its floor and its ceiling; the first one
   * that is not wholly inside is dealt with — narrowed from its outboard
   * side, shortened from its aft end, or left out — and the deck is planned
   * again, until every room is inside or nothing more can be done. The
   * cockpit is not asked: its canopy stands proud of her skin by design. */
  /* ---- THE NAVAL DECKS IN HER (stage 2, 2026-11-23) --------------------
   * navaldeck.js's layout, made into this file's plan: its rooms (kind
   * 'naval', `sub` what they are), its doors as sliding doors through their
   * walls, every ladder, scuttle and trunk an item at each end you climb
   * from (main.js startRide 'climb'), a lift stop on each of its decks with
   * the car's own landing door, the tram in her trunk, and the Carrier's
   * craft on the pads of her middle bay. Her bridge, her lift and her own
   * airlock deck are this file's, as before; the old junction and the old
   * hangar are gone. */
  /* THE LADDER'S WELL (2026-12-12). Astra, on the Crawler, the Capital and
   * the Carrier: the stairs to the reactor hall - "can't climb / falls
   * through", "clips or floats". Every ladder and stair between her decks
   * ran up into a solid deckhead, met a solid slab of hatch coaming there,
   * and came out under a solid floor above: the climb carried you through
   * both, and from the deck above you walked across the opening on floor
   * that was not supposed to be there. Now each has a well: an opening
   * cut through the deckhead below and the floor above (CUR_WELLS, which
   * every floor and ceiling quad is cut round), lined through the deck's
   * thickness, a coaming frame round it below, a rail round three sides
   * above, open forward where you step off, and the opening walled off to
   * walkers on the deck above (wellCounters). An inclined ladder's well
   * reaches aft over its run, from 1 m aft of the head to 0.2 m forward of
   * it; a vertical one's is centred on it. Returns null for anything that
   * is not a ladder or stair with a drawn foot and head. */
  function ladderWell(it, via) {
    via = via || it.via;
    if ((via !== 'ladder' && via !== 'stair') || !it.foot || !it.head) return null;
    var hw = via === 'stair' ? 0.5 : 0.36, x = it.foot[0], z0 = it.foot[1], z1 = it.head[1];
    var vert = Math.abs(z1 - z0) < 1e-3;
    return { x0: x - hw - 0.1, x1: x + hw + 0.1, z0: vert ? z1 - 0.45 : z1 - 1.0, z1: vert ? z1 + 0.45 : z1 + 0.2,
             vert: vert, head: z1, hw: hw, x: x };
  }
  /* Where you step off at the top, clear of the well: 0.35 m forward of an
   * inclined ladder's head is (navaldeck keeps the head 0.7 m off the
   * wall for it); a vertical ladder comes up in the middle of its well,
   * so its landing is a body's width past the well's edge, forward if the
   * room has it, else aft. */
  function offTheWell(hi, base, via, pHi) {
    var w = ladderWell(base, via);
    if (!w || !w.vert) return pHi;
    var fwd = w.z1 + 0.35, aft = w.z0 - 0.35;
    if (fwd <= hi.z1 - 0.4) return [pHi[0], fwd];
    if (aft >= hi.z0 + 0.4) return [pHi[0], aft];
    return pHi;
  }
  /* The well, walled off to walkers on the deck above: all of a vertical
   * ladder's, and an inclined one's up to 0.15 m short of its head, so its
   * landing forward of it (offTheWell) is still floor. Silent, so it is
   * never a prompt. */
  /* OPEN ONLY WHERE THERE IS ROOM TO WALK ROUND IT. A well in one of her
   * 1.3 m passages, or by a door, would wall off everything beyond it
   * (the first try did: rooms on the Meridian, the Leviathan, the Capital
   * and the Carrier could no longer be walked to). There the hatch is
   * shut on the deck above, as a passageway's hatch is - a cover flush in
   * the floor you walk over - and only the deckhead below is open, up to
   * the underside of it. `it.wellOpen` says which, on both of the link's
   * items, for the meshes. */
  function wellCounters(items, rooms, doors) {
    var hiRoom = function (it) {
      return rooms.filter(function (r) { return r.deck === it.to && it.tx >= r.x0 && it.tx <= r.x1 && it.tz >= r.z0 && it.tz <= r.z1; })[0];
    };
    var nearDoor = function (deck, w) {
      return (doors || []).some(function (d) {
        if (d.deck !== deck || !d.wall) return false;
        var px = d.axis === 'x' ? (d.wall[0] + d.wall[1]) / 2 : (d.xc !== undefined ? d.xc : 0);
        var pz = d.axis === 'x' ? d.zc : (d.wall[0] + d.wall[1]) / 2;
        var dx = Math.max(w.x0 - px, 0, px - w.x1), dz = Math.max(w.z0 - pz, 0, pz - w.z1);
        return Math.sqrt(dx * dx + dz * dz) < 1.0;
      });
    };
    items.slice().forEach(function (it) {
      if (it.kind !== 'climb' || !it.up) return;
      var w = ladderWell(it);
      if (!w) return;
      var hr = hiRoom(it);
      var zb0 = w.vert ? w.z1 : w.head - 0.15;
      /* ...and where its landing stays floor: shipdeck moves a foot off a
       * counter (clear(), reactor control's panel) and the head with it,
       * which can bring the head up to its landing. */
      var landOk = it.tx < w.x0 - 0.31 || it.tx > w.x1 + 0.31 || it.tz < w.z0 - 0.31 || it.tz > zb0 + 0.31;
      /* Nor where something stands on the deck above (a hangar's pad, a
       * console): the cover stays shut under it. */
      var under = items.some(function (q) {
        var c = q.counter;
        return c && q.kind !== 'well' && q.deck === it.to && c[0] < w.x1 && c[2] > w.x0 && c[1] < w.z1 && c[3] > w.z0;
      });
      var open = !!hr && landOk && !under && (hr.x1 - hr.x0) - (w.x1 - w.x0) >= 1.4 && !nearDoor(it.to, w);
      items.forEach(function (q) { if (q.kind === 'climb' && q.link === it.link) q.wellOpen = open; });
      if (!open) return;
      var zb = w.vert ? w.z1 : w.head - 0.15;
      items.push({ kind: 'well', silent: true, label: '', deck: it.to, x: (w.x0 + w.x1) / 2, z: (w.z0 + zb) / 2,
                   counter: [w.x0, w.z0, w.x1, zb], link: it.link });
    });
    /* A navy ladder's scuttle is the small hatch in its big one (navaldeck
     * puts one beside every Z ladder), for when the big one is dogged
     * down. Where the big one now stands open, the scuttle's top came up
     * inside the well, walled off - a landing you could not walk off. The
     * open hatch is the way: its scuttle goes. */
    var wells = items.filter(function (q) { return q.kind === 'well'; });
    var gone = {};
    items.forEach(function (q) {
      if (q.kind !== 'climb' || q.via !== 'scuttle' || !q.up) return;
      if (wells.some(function (w) { var c = w.counter; return w.deck === q.to && q.tx > c[0] - 0.31 && q.tx < c[2] + 0.31 && q.tz > c[1] - 0.31 && q.tz < c[3] + 0.31; })) gone[q.link] = true;
    });
    for (var i = items.length - 1; i >= 0; i--) if (items[i].kind === 'climb' && gone[items[i].link]) items.splice(i, 1);
  }
  /* HOSTED: move her own rooms into the compartments left for them. */
  function hostRooms(host, nd, mineRoom, rooms, doors, items, merge, jo, out) {
    var byNd = function (kind, zone, side) {
      return nd.rooms.filter(function (r) { return r.kind === kind && r.deck === merge && r.zone === zone && (side === undefined || r.side === side); })[0];
    };
    /* Whose furniture is whose, decided before anything moves: built where
     * the usual deck puts them, the quarters stand on the spot the airlock
     * now has, so an item belongs to the smallest hosted room it stood in,
     * and the airlock's own controls and ramp to none of them. */
    var AIRLOCK_OWN = { hatch: 1, ramp: 1 };
    var moving = Object.keys(host).map(function (kind) {
      var r = rooms.filter(function (q) { return q.kind === kind && q.deck === 'main'; })[0];
      return r ? { kind: kind, h: host[kind], r: r, box: [r.x0, r.x1, r.z0, r.z1], its: [] } : null;
    }).filter(Boolean);
    /* And by kind first, where the kind says: the medbay and life support
     * are built over the hold's spot too, and the hold's manifest stood
     * inside them both. Anything else by where it stood. */
    var OWNER = { bunk: 'quarters', galley: 'quarters', lockers: 'quarters', medbed: 'medbay', medcab: 'medbay', turret: 'turret',
                  scrubber: 'lifesupport', airtanks: 'lifesupport', lifesupport: 'lifesupport', cargo: 'cargo', crate: 'cargo' };
    items.forEach(function (it) {
      if (it.deck !== 'main' || AIRLOCK_OWN[it.kind]) return;
      var own = OWNER[it.kind] && moving.filter(function (m) { return m.kind === OWNER[it.kind]; })[0];
      if (own) { own.its.push(it); return; }
      var best = null;
      moving.forEach(function (m) {
        var b = m.box;
        if (it.x < b[0] - 1e-6 || it.x > b[1] + 1e-6 || it.z < b[2] - 1e-6 || it.z > b[3] + 1e-6) return;
        if (!best || (b[1] - b[0]) * (b[3] - b[2]) < (best.box[1] - best.box[0]) * (best.box[3] - best.box[2])) best = m;
      });
      if (best) best.its.push(it);
    });
    var nextZ = {};                                    // per slot, where the next room's forward wall goes
    moving.forEach(function (m) {
      var h = m.h, r = m.r;
      var d = doors.filter(function (q) { return q.b === r.id; })[0];
      var dx, dz, a;
      if (h.side) {
        var pa = byNd('passage', h.zone, h.side);
        if (!pa) return;
        var key = h.zone + '/' + h.side;
        var z1 = nextZ[key] !== undefined ? nextZ[key] : pa.z1 - SIDE_GAP;
        /* Aft of the way in from her tower's foot, where it comes in on
         * this side of the band in this compartment. */
        var jside = jo && jo.axis === 'x' ? (jo.x > nd.cx ? 1 : -1) : 0;
        if (nextZ[key] === undefined && jside === h.side && jo.z > pa.z0 && jo.z < pa.z1)
          z1 = Math.min(z1, jo.z - 0.65 - WALL_T - SIDE_GAP);
        dx = h.side > 0 ? pa.x1 + WALL_T - r.x0 : pa.x0 - WALL_T - r.x1;
        dz = z1 - r.z1;
        nextZ[key] = r.z0 + dz - SIDE_GAP - WALL_T;
        a = mineRoom[pa.id];
      } else {
        var cr = byNd('cross', h.zone + 1);
        if (!cr) return;
        dx = (cr.x0 + cr.x1) / 2 - (r.x0 + r.x1) / 2;
        dz = cr.z0 - WALL_T - r.z1;
        a = mineRoom[cr.id];
      }
      if (!a) return;
      m.its.forEach(function (it) {
        it.x += dx; it.z += dz;
        if (it.counter) it.counter = [it.counter[0] + dx, it.counter[1] + dz, it.counter[2] + dx, it.counter[3] + dz];
        if (typeof it.wallX === 'number') it.wallX += dx;
      });
      /* AND THE BOXES THAT ARE NOT ITEMS (2026-12-23). The bunks people lie
       * in (bunkAt), the medbay's beds and the hold's crates are kept as
       * boxes of their own beside the items, for npc.js and meshes(), and
       * were left where the room was built: master's crowds test caught
       * two of her crew walking out of the hull to lie down on a bunk in
       * the air at the tower's foot. They go where their room goes. */
      var BOXES = { quarters: 'bunkAt', medbay: 'beds', cargo: 'crates' };
      if (out && BOXES[m.kind]) (out[BOXES[m.kind]] || []).forEach(function (bx) {
        bx.x0 += dx; bx.x1 += dx; bx.z0 += dz; bx.z1 += dz;
      });
      r.x0 += dx; r.x1 += dx; r.z0 += dz; r.z1 += dz; r.hosted = true;
      if (d) {
        d.a = a.id;
        d.x0 += dx; d.x1 += dx; d.z0 += dz; d.z1 += dz;
        if (d.axis === 'x') { d.at += dx; if (d.wall) d.wall = [d.wall[0] + dx, d.wall[1] + dx]; if (typeof d.zc === 'number') d.zc += dz; }
        /* An end door with no `xc` is on her centre line (every reader takes
         * 0 for it); moved off it, it has to say where it is now. */
        else { d.at += dz; if (d.wall) d.wall = [d.wall[0] + dz, d.wall[1] + dz]; d.xc = (typeof d.xc === 'number' ? d.xc : 0) + dx; }
      }
    });
  }
  /* ---- THE CARRIER'S LAUNCH DECK (2026-12-22) -------------------------------
   * Astra: "On the carrier, there is supposed to be an internal flight deck
   * with 2 berths which carry the ship down an elevator and into the ship
   * interior for storage. The idea is to be able to launch 2x M hulls at a
   * time. The internal lifts for walking around will need to be given a
   * panel that has you select which deck of the ship (and since that lift
   * can be on either side of the launch decks, which berth.)"
   *
   * Her decks fill a 28 m band down her middle (navaldeck.js, hw 14), and
   * her hangar deck is 7.6 m high: an M hull is 8-10 m on her gear and up
   * to 27 m across, so none stands in it. Measured with her hull fitter,
   * her plating runs on 28 m to port of that band, from her keel to her
   * deck, the whole of her length, and nothing is built there. So the
   * launch deck is there, on her hangar deck's level, and the stowage
   * under it:
   *
   *        bow
   *         ▲     ┌──────────────┐
   *               │   BERTH 1    │  a platform, 28 x 38 m, over its well
   *               ├──────────────┤
   *   hangar bay ═╪═  gallery  ▣ │  ▣ the hoist, between the berths
   *               ├──────────────┤
   *               │   BERTH 2    │
   *               └──────────────┘
   *     (port side, launch doors in her side wall)
   *
   * Each berth is an elevator: its platform is flush with the launch
   * deck's floor at the top of its travel and with the stowage floor at
   * the bottom, and carries what stands on it. You walk in from the hangar
   * bay through a doorway in its port wall onto the gallery between the
   * two wells; a console at each well's edge sends its platform down or
   * up; the HOIST in the middle of the gallery is the walking lift, its
   * gates fore and aft, so its panel (main.js openLiftPanel) lists each
   * deck once a side: which berth you step out facing. In stowage the
   * floor is one hall, and you walk among what is stowed.
   *
   * All of it in the plan's metres off her own airlock deck's floor
   * (`deckY.main`, which is the hangar deck's): `x0`..`x1` the bay's walls
   * (her plating is at x -72.4 at the keel, the band's port wall at
   * -43.4), so at 300 m a platform is 28 m across: every M hull but the
   * Corsair Runner (40 m over her wings) and the Syndicate Heavy (30 m)
   * stands on one. At 270 m (measured 2026-12-22, her length asked for)
   * it is 23.8 m and six do as they are; the other four fold for it
   * (STOW, 2026-12-23). `zMid` the gallery's middle, opposite her middle hangar bay;
   * `drop` from the launch deck's floor to the stowage floor (her keel is
   * 11.12 m under it: 0.3 m of floor between), `head` from the launch
   * deck's floor to its deckhead (her deck plating 13.1 m over it). */
  var LAUNCH = {
    carrier: { x0: -72.0, x1: -43.75, zMid: -52.5, gallery: 7.0, berthL: 38, gap: 0.4, edge: 0.15,
               drop: 10.82, head: 12.7, hoist: { x: -58.5, hw: 1.5 }, slab: 0.3,
               berths: 1, command: true }
  };
  /* ONE LIFT, A PARKED SHIP AND A COMMAND SECTION (2026-12-24). Astra
   * asked to try one lift. Shown that one lift saves her no length (her
   * depth sets 275 m either way), Astra decided she should be a command
   * vessel with useful rooms, not only a carrier, and on 2026-12-24 that
   * she keeps her second M hull, as the ship a fleet is run from. So at
   * 275 m she keeps ONE elevator (Berth 1, forward of the
   * gallery). Aft of the gallery the well is gone: down in stowage that
   * space is PARKING, where her second M hull stands, and over it, on the
   * launch deck's level, is her command section - fleet command (the
   * fleet plot and the briefing room) and, up a stair, the flag deck
   * (survey & signals, and the flag lounge on her port side, glazed).
   * `berths` 1 builds that; 2 (or none given) builds the two-lift bay. */
  var STOW_SPEED = 1.4;                    // m/s, a craft moved along stowage
  var CMD = { mainH: 4.6, flagUp: 5.0, flagH: 4.2, plotL: 21, signalsL: 19, wall: 0.2 };
  var BERTH_SPEED = 1.4;                   // m/s, a platform at full travel
  var HOIST_SPEED = 2.0;                   // m/s, the hoist
  var PLATFORM_T = 0.25;                   // a platform's thickness under its deck
  /* The two berths' names, forward first: what the consoles, the hoist's
   * panel and the placards call them. */
  var BERTH_NAME = ['Berth 1', 'Berth 2'];

  /* FOLDED FOR THE BERTHS (2026-12-23). At 270 m a berth is 23.8 m across
   * and four M hulls are wider: the Heron Heavy Shuttle (27.3 m), the
   * Enforcer (26.5), the Syndicate Heavy (30.3) and the Corsair Runner
   * (40). Astra: "split the M class into M light or M heavy, or make the
   * ones that don't fit like the F35C or FA18 navy variant with folding or
   * telescoping surfaces to fit into the space of the M class berths."
   * They fold: M stays one class, and only what stands on a berth changes.
   *
   * Per hull, in metres at her own length, steps taken in order, each on
   * both sides of her:
   *   { at: h, fold: deg }  everything outboard of |x| = h swings up `deg`
   *                         about the top of her at that line: a carrier
   *                         jet's wing fold. Thin wings that only stick out
   *                         a little (the Heron, the Enforcer, the Heavy).
   *   { at: h, slide: d }   everything outboard of |x| = h slides d inboard,
   *                         into the panel inside it: a telescoping wing.
   *                         The Runner's wings run 14 m out from her body,
   *                         and folded up they would stand 15 m tall, over
   *                         any deckhead: they telescope, in three sections
   *                         (the same line twice), and the pod on her
   *                         starboard wing moves in first.
   * Every triangle crossing a hinge is cut on it first, so the fold is at
   * the hinge and not a slope from her body to her tip. STOW_W is the
   * widest any M hull stands stowed, the Mule's beam (she needs no
   * folding), and the folded four come in under it: a berth narrower
   * than it leaves one out (at 270 m it is 23.8). */
  var STOW = {
    heavyshuttle:  [{ at: 10.5, fold: 90 }],
    enforcer:      [{ at: 9.0, fold: 90 }],
    enforcerheavy: [{ at: 10.5, fold: 96 }],
    runner:        [{ at: 7.5, slide: 1.3 }, { at: 11.25, slide: 3.7 }, { at: 11.25, slide: 3.7 }]
  };
  var STOW_W = 23.3;
  /* Cut every triangle of `m` ({ v, f, c }) on the plane x = s * h. New
   * vertices on an edge are shared by both sides' triangles. */
  function stowCut(m, s, h) {
    var v = m.v.slice(), f = [], c = [], edge = {};
    function side(i) { var d = s * v[i][0] - h; return d > 1e-6 ? 1 : d < -1e-6 ? -1 : 0; }
    function at(i, j) {
      var key = i < j ? i + ',' + j : j + ',' + i;
      if (edge[key] !== undefined) return edge[key];
      var a = v[i], b = v[j], t = (s * h - a[0]) / (b[0] - a[0]);
      v.push([s * h, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
      return (edge[key] = v.length - 1);
    }
    m.f.forEach(function (tri, k) {
      var sd = tri.map(side);
      if (Math.min.apply(null, sd) >= 0 || Math.max.apply(null, sd) <= 0) { f.push(tri); c.push(m.c[k]); return; }
      [1, -1].forEach(function (want) {
        var poly = [];
        for (var q = 0; q < 3; q++) {
          var i = tri[q], j = tri[(q + 1) % 3], si = sd[q], sj = sd[(q + 1) % 3];
          if (si === want || si === 0) poly.push(i);
          if (si * sj < 0) poly.push(at(i, j));
        }
        for (var r = 1; r + 1 < poly.length; r++) { f.push([poly[0], poly[r], poly[r + 1]]); c.push(m.c[k]); }
      });
    });
    return { v: v, f: f, c: c };
  }
  /* One step on one side: cut, then move what is outboard (by its
   * triangles: a vertex on the hinge is copied, the inboard side keeps it). */
  function stowStep(m, st, s) {
    var h = st.at;
    m = stowCut(m, s, h);
    var v = m.v, out = [], copy = {}, hy = -Infinity, near = -Infinity;
    m.f.forEach(function (tri) {
      var cx = (v[tri[0]][0] + v[tri[1]][0] + v[tri[2]][0]) / 3;
      out.push(s * cx > h);
    });
    m.f.forEach(function (tri, k) {
      if (!out[k]) return;
      tri.forEach(function (i) {
        if (Math.abs(s * v[i][0] - h) < 1e-6) hy = Math.max(hy, v[i][1]);
        else if (s * v[i][0] - h < 1) near = Math.max(near, v[i][1]);
      });
    });
    if (!isFinite(hy)) hy = near;
    var th = (st.fold || 0) * Math.PI / 180, co = Math.cos(th), si = Math.sin(th);
    function moved(p) {
      if (st.slide) return [p[0] - s * st.slide, p[1] + 0.04, p[2]];
      var a = s * p[0] - h, b = p[1] - hy;
      return [s * (h + a * co - b * si), hy + a * si + b * co, p[2]];
    }
    var nv = v.slice();
    var f = m.f.map(function (tri, k) {
      if (!out[k]) return tri;
      return tri.map(function (i) {
        if (copy[i] === undefined) { nv.push(moved(v[i])); copy[i] = nv.length - 1; }
        return copy[i];
      });
    });
    return { v: nv, f: f, c: m.c };
  }
  /* Her mesh as she stands on a berth: `m` in metres at her own length
   * ({ v, f, c }), returned folded (a new mesh; `m` is not touched), or `m`
   * itself when she needs no folding. */
  function stowMesh(m, hullId) {
    var steps = STOW[hullId];
    if (!steps) return m;
    steps.forEach(function (st) { m = stowStep(stowStep(m, st, 1), st, -1); });
    return usedOnly(m);
  }
  /* Only the vertices a triangle still uses: what was moved is left
   * behind where it was, and would count in her size. */
  function usedOnly(m) {
    var map = {}, v = [], out = {}, k;
    for (k in m) out[k] = m[k];
    out.f = m.f.map(function (tri) {
      return tri.map(function (i) {
        if (map[i] === undefined) { map[i] = v.length; v.push(m.v[i]); }
        return map[i];
      });
    });
    out.v = v;
    return out;
  }
  /* ---- AND FOLDED BY HER PILOT (2026-12-24) -------------------------------
   * Astra, of the four hulls above: "Features like opening and closing the
   * wings are things that the player should be able to control." So the same
   * fold, on her own ship, at the pilot's word (main.js toggleWings,
   * Shift+Y), and MOVING: a berth only ever wanted the two ends of it.
   *
   * stowMesh makes a new mesh, and a new mesh is a new upload to the card.
   * Fine once for a hull on a platform; every frame of a wing in motion it
   * is a hull's worth of triangles rebuilt and sent. So she is cut up ONCE,
   * at every line the steps fold or slide on, into her body and a section
   * per side per line, each a mesh that never changes again (wingRig). A
   * wing part-way is those same meshes drawn at another place and angle
   * (wingPose), the way her landing legs are.
   *
   * Every section stays in the HULL's axes rather than its hinge's, so the
   * plating the shader lays on it (render.js pushShipSurface, off the
   * mesh's own coordinates) runs across the cut unbroken with her wings
   * open, and does not jump as they start to move.
   *
   * At full travel this is stowMesh's shape exactly (test/wingfold.test.js),
   * so she looks the same flown folded as stood on a berth. */
  var WING_CAP = '#23282e';              // the rib you see in an open hinge
  function wingHow(hullId) {
    var st = STOW[hullId];
    return !st ? null : st[0].fold ? 'up' : 'in';
  }
  /* The lines she is cut on, in metres out from her middle AS SHE FLIES. A
   * step's `at` is where the line is once the steps before it have moved:
   * the Runner's second and third are both 11.25 m, with 1.3 and then 5.0 m
   * of wing already slid in past it. */
  function wingLines(hullId) {
    var slid = 0;
    return (STOW[hullId] || []).map(function (st) { var x = st.at + slid; slid += st.slide || 0; return x; });
  }
  function cutPoly(P, s, h) {
    var lo = [], hi = [], on = [];
    for (var i = 0; i < P.length; i++) {
      var A = P[i], B = P[(i + 1) % P.length], a = s * A[0] - h, b = s * B[0] - h;
      if (a <= 0) lo.push(A);
      if (a >= 0) hi.push(A);
      if ((a < 0 && b > 0) || (a > 0 && b < 0)) {
        var t = a / (a - b), X = [s * h, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t];
        lo.push(X); hi.push(X); on.push(X);
      }
    }
    return { lo: lo.length > 2 ? lo : null, hi: hi.length > 2 ? hi : null, on: on };
  }
  /* The rib across a cut: the edges the hinge line made, joined end to end
   * into outlines, each fanned from its middle (measured on all four hulls:
   * every outline is a closed, four-cornered box). Without it an open hinge
   * looks straight into a hollow wing. */
  function capCut(m, edges) {
    var left = edges.slice(), eps = 1e-6;
    function near(a, b) { return Math.abs(a[1] - b[1]) < eps && Math.abs(a[2] - b[2]) < eps; }
    while (left.length) {
      var e = left.pop(), ring = [e[0], e[1]], grew = true;
      while (grew && !near(ring[0], ring[ring.length - 1])) {
        grew = false;
        for (var i = 0; i < left.length; i++) {
          var end = ring[ring.length - 1], f = left[i];
          var nx = near(f[0], end) ? f[1] : near(f[1], end) ? f[0] : null;
          if (nx) { ring.push(nx); left.splice(i, 1); grew = true; break; }
        }
      }
      if (!near(ring[0], ring[ring.length - 1]) || ring.length < 4) continue;   // not an outline: leave it open
      ring.pop();
      var c = [ring[0][0], 0, 0], n = m.v.length;
      ring.forEach(function (p) { c[1] += p[1] / ring.length; c[2] += p[2] / ring.length; });
      m.v.push(c);
      ring.forEach(function (p) { m.v.push(p); });
      for (var k = 0; k < ring.length; k++) { m.f.push([n, n + 1 + k, n + 1 + (k + 1) % ring.length]); m.c.push(WING_CAP); }
    }
  }
  /* `m` is a mesh in her own axes, `mPer` how many metres one of its units
   * is (her length, for a model of unit length). Null for a hull whose
   * wings are fixed. { body, panels: [{ side, n, hinge, mesh }], lines }:
   * `n` how many of the steps move that section (its place out along the
   * wing), `hinge` how high the fold line is (the top of the wing there, as
   * stowStep has it), in metres. */
  function wingRig(m, hullId, mPer) {
    var lines = wingLines(hullId);
    if (!lines.length || !m || !m.f) return null;
    var body = { v: m.v.slice(), f: [], c: [] }, secs = {}, k;
    for (k in m) if (k.charAt(0) !== '_' && !(k in body)) body[k] = m[k];
    function sec(s, n) {
      var id = s + '|' + n;
      return secs[id] || (secs[id] = { side: s, n: n, hinge: null, mesh: { v: [], f: [], c: [] }, inner: [], outer: [] });
    }
    function put(to, P, col) {
      var n = to.v.length;
      P.forEach(function (p) { to.v.push(p); });
      for (var i = 1; i + 1 < P.length; i++) { to.f.push([n, n + i, n + i + 1]); to.c.push(col); }
    }
    var root = { '1': [], '-1': [] }, first = lines[0] / mPer;
    m.f.forEach(function (f, fi) {
      var col = m.c ? m.c[fi] : null, P = f.map(function (i) { return m.v[i]; });
      var far = 0;
      P.forEach(function (p) { far = Math.max(far, Math.abs(p[0])); });
      if (far <= first) { body.f.push(f); body.c.push(col); return; }
      /* What is outboard of her first line, a side at a time; what is left
       * is her body (a plate right across her is cut on both sides). */
      [1, -1].forEach(function (s) {
        if (!P) return;
        var r = cutPoly(P, s, first), Q = r.hi;
        P = r.lo;
        if (r.on.length === 2) { root[s].push(r.on); sec(s, 1).inner.push(r.on); }
        for (var n = 1; n < lines.length && Q; n++) {
          var q = cutPoly(Q, s, lines[n] / mPer);
          if (q.on.length === 2) { sec(s, n).outer.push(q.on); sec(s, n + 1).inner.push(q.on); }
          if (q.lo) put(sec(s, n).mesh, q.lo, col);
          Q = q.hi;
        }
        if (Q) put(sec(s, lines.length).mesh, Q, col);
      });
      if (P) put(body, P, col);
    });
    capCut(body, root[1]); capCut(body, root[-1]);
    var panels = Object.keys(secs).sort().map(function (id) {
      var q = secs[id], hy = -Infinity;
      q.inner.forEach(function (e) { hy = Math.max(hy, e[0][1], e[1][1]); });
      capCut(q.mesh, q.inner); capCut(q.mesh, q.outer);
      return { side: q.side, n: q.n, hinge: isFinite(hy) ? hy * mPer : 0, mesh: q.mesh };
    }).filter(function (q) { return q.mesh.f.length; });
    return { hullId: hullId, body: usedOnly(body), panels: panels, lines: lines, mPer: mPer };
  }
  /* How far each step has gone at `t` of the whole travel, 0 to 1. Tips
   * first: a telescoping wing draws its last section into the one inside
   * it, and that pair into the next. Each starts when the one outboard of
   * it is half way, and eases in and out, so nothing starts or stops dead. */
  function wingPhase(count, i, t) {
    var d = 2 / (count + 1), u = Math.max(0, Math.min(1, (t - (count - 1 - i) * d / 2) / d));
    return u * u * (3 - 2 * u);
  }
  /* Where a section is at `t`: a point of her at (x, y) is drawn at
   * (x cos - y sin + tx, x sin + y cos + ty), in metres. The steps in
   * stowStep's order and its arithmetic, each as far as it has gone. */
  function wingPose(hullId, side, n, hinge, t) {
    var steps = STOW[hullId] || [], th = 0, tx = 0, ty = 0;
    for (var i = 0; i < n && i < steps.length; i++) {
      var st = steps[i], u = wingPhase(steps.length, i, t);
      if (st.slide) { tx -= side * st.slide * u; ty += 0.04 * u; continue; }
      var a = side * st.fold * Math.PI / 180 * u, co = Math.cos(a), si = Math.sin(a);
      var px = side * st.at, dx = tx - px, dy = ty - hinge;
      tx = px + dx * co - dy * si; ty = hinge + dx * si + dy * co; th += a;
    }
    return { ang: th, cos: Math.cos(th), sin: Math.sin(th), tx: tx, ty: ty };
  }
  /* Her whole mesh with her wings at `t`, as one mesh: what a suit bumps
   * into and a walker ducks under. Never what is drawn. */
  function wingSolid(rig, t) {
    var out = { v: rig.body.v.slice(), f: rig.body.f.slice(), c: rig.body.c.slice() }, k;
    for (k in rig.body) if (!(k in out)) out[k] = rig.body[k];
    rig.panels.forEach(function (q) {
      var p = wingPose(rig.hullId, q.side, q.n, q.hinge, t), n = out.v.length, x = p.tx / rig.mPer, y = p.ty / rig.mPer;
      q.mesh.v.forEach(function (v) { out.v.push([v[0] * p.cos - v[1] * p.sin + x, v[0] * p.sin + v[1] * p.cos + y, v[2]]); });
      q.mesh.f.forEach(function (f, i) { out.f.push([f[0] + n, f[1] + n, f[2] + n]); out.c.push(q.mesh.c[i]); });
    });
    return out;
  }
  /* A thing bolted to her at `x` metres out (a landing leg's hinge): how
   * far it is carried sideways, in metres. The Runner's main legs hang
   * from the section of wing that slides, 10.5 m out, so they ride in with
   * it. Sideways only: the hand's breadth a section lifts to clear the
   * one it slides into would hang her feet off the ground. A fold carries
   * no legs, and says 0. */
  function wingCarry(hullId, x, t) {
    if (wingHow(hullId) !== 'in' || !(t > 0)) return 0;
    var n = wingLines(hullId).filter(function (h) { return Math.abs(x) > h; }).length;
    return n ? wingPose(hullId, x < 0 ? -1 : 1, n, 0, t).tx : 0;
  }
  /* Her extent, { w, h, l } in metres, of a mesh in metres. */
  function meshSize(m) {
    var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    m.v.forEach(function (p) { for (var k = 0; k < 3; k++) { if (p[k] < lo[k]) lo[k] = p[k]; if (p[k] > hi[k]) hi[k] = p[k]; } });
    return { w: hi[0] - lo[0], h: hi[1] - lo[1], l: hi[2] - lo[2] };
  }

  /* FITTED TO HER (2026-12-22). Astra, asked whether the Carrier keeps her
   * 300 m: "Do something in between." Her size may change again, so the
   * bay is not a set of numbers for one length: it is measured into her
   * hull (`fit`, render.js hullFitter) wherever she is drawn - her port
   * plating, her keel and her deck plating, sampled along the bay's
   * length - opposite her middle hangar bay, beside her deck band. The
   * numbers in LAUNCH are the fallback with no fitter (they are what this
   * measures at 300 m). Too small for an M hull, and there is no bay: the
   * plan says why (`launchRefused`). */
  var M_HULL_MIN = { width: 14.9, height: 8.7 };   // the narrowest and lowest M hull (Sump, Hawser)
  function launchFit(c, base) {
    var L = {}, k;
    for (k in base) L[k] = base[k];
    L.hoist = { x: base.hoist.x, hw: base.hoist.hw };
    var bay = c.rooms.filter(function (r) {
      return r.deck === 'main' && r.kind === 'naval' && r.sub === 'hangar';
    }).sort(function (a, b) { return a.z0 - b.z0; });
    var mid = bay[Math.floor(bay.length / 2)];
    if (!mid) return { why: 'no hangar bay to walk in from' };
    L.zMid = (mid.z0 + mid.z1) / 2;
    L.x1 = mid.x0 - 0.35;
    var fit = c.fit;
    if (fit && fit.inside) {
      var fy = c.deckY.main, half = L.gallery / 2 + L.gap + L.berthL + L.edge;
      var zs = [], xs = [L.x1 - 2, L.x1 - 8, L.x1 - 14];
      for (var z = L.zMid - half; z <= L.zMid + half + 1e-6; z += half / 4) zs.push(z);
      /* Her keel and deck plating over the bay: the highest bottom and the
       * lowest top found, a hand's width in. */
      var bot = -Infinity, top = Infinity, port = -Infinity;
      zs.forEach(function (zz) {
        xs.forEach(function (xx) {
          var lo = null, hi = null;
          for (var y = fy - 20; y <= fy + 20; y += 0.05) if (fit.inside(xx, y, zz)) { if (lo === null) lo = y; hi = y; }
          if (lo === null || lo > fy || hi < fy) { bot = Infinity; return; }
          bot = Math.max(bot, lo); top = Math.min(top, hi);
        });
        /* Her port plating, at the keel, the floor and the deckhead. */
        [fy - 8, fy, fy + 8].forEach(function (yy) {
          var xo = null;
          for (var x = L.x1; x > L.x1 - 60; x -= 0.05) { if (fit.inside(x, yy, zz)) xo = x; else if (xo !== null) break; }
          port = Math.max(port, xo === null ? Infinity : xo);
        });
      });
      if (!isFinite(bot) || !isFinite(top) || !isFinite(port)) return { why: 'her hull is not round the bay' };
      L.x0 = port + 0.4;
      L.drop = Math.round((fy - (bot + PLATFORM_T + 0.05)) * 100) / 100;
      L.head = Math.round((top - 0.4 - fy) * 100) / 100;
    }
    L.hoist.x = (L.x0 + L.x1) / 2;
    var w = L.x1 - L.x0 - 2 * L.edge, stow = L.drop - L.slab;
    if (w < M_HULL_MIN.width) return { why: 'her hull leaves ' + w.toFixed(1) + ' m beside her decks for a berth, and an M hull needs ' + M_HULL_MIN.width };
    if (stow < M_HULL_MIN.height || L.head < M_HULL_MIN.height) return { why: 'her hull leaves ' + Math.min(stow, L.head).toFixed(1) + ' m over a berth, and an M hull needs ' + M_HULL_MIN.height };
    return { L: L };
  }
  function launchBay(c) {
    var base = LAUNCH[c.hullId];
    if (!base) return null;
    var lf = launchFit(c, base);
    if (!lf.L) return { refused: lf.why };
    var L = lf.L;
    var rooms = c.rooms, doors = c.doors, items = c.items, deckY = c.deckY;
    var fy = deckY.main, sy = fy - L.drop;
    var gz0 = L.zMid - L.gallery / 2, gz1 = L.zMid + L.gallery / 2;
    var bx0 = L.x0 + L.edge, bx1 = L.x1 - L.edge;
    var fwd = { i: 0, side: 1, name: BERTH_NAME[0], x0: bx0, x1: bx1, z0: gz1 + L.gap, z1: gz1 + L.gap + L.berthL };
    var aft = { i: 1, side: -1, name: BERTH_NAME[1], x0: bx0, x1: bx1, z0: gz0 - L.gap - L.berthL, z1: gz0 - L.gap };
    var one = base.berths === 1;
    var berths = one ? [fwd] : [fwd, aft];
    berths.forEach(function (b) { b.yUp = fy; b.yDown = sy; });
    /* Where the aft well was: the second M hull's place in stowage. */
    var park = one ? { name: 'Parking', x0: bx0, x1: bx1, z0: aft.z0, z1: aft.z1, y: sy } : null;
    var hz0 = L.zMid - L.hoist.hw, hz1 = L.zMid + L.hoist.hw, hx0 = L.hoist.x - L.hoist.hw, hx1 = L.hoist.x + L.hoist.hw;
    var hoist = { x0: hx0, x1: hx1, z0: hz0, z1: hz1, x: L.hoist.x, z: L.zMid, stops: ['main', 'stowage'], y: { main: fy, stowage: sy } };
    /* The rooms you walk: the gallery on her hangar deck, the hall under it. */
    var gal = { id: 'launch-gallery', kind: 'launch', x0: L.x0, x1: L.x1, z0: gz0, z1: gz1, y0: 0, y1: L.head, label: 'Launch deck', deck: 'main' };
    var hall = { id: 'launch-stowage', kind: 'stowage', x0: L.x0, x1: L.x1, z0: aft.z0 - L.edge, z1: fwd.z1 + L.edge, y0: 0, y1: L.drop - L.slab,
                 label: 'Stowage', deck: 'stowage' };
    rooms.push(gal, hall);
    /* In from the middle hangar bay, through its port wall. */
    var bay = rooms.filter(function (r) {
      return r.deck === 'main' && r.kind === 'naval' && r.sub === 'hangar' && r.z0 < L.zMid && r.z1 > L.zMid;
    })[0];
    if (bay) {
      var zc = L.zMid;
      doors.push({ id: 'launch-door', a: gal.id, b: bay.id, axis: 'x', wall: [gal.x1, bay.x0], at: (gal.x1 + bay.x0) / 2, zc: zc,
                   x0: gal.x1 - 0.8, x1: bay.x0 + 0.8, z0: zc - DOOR_HW, z1: zc + DOOR_HW, w: DOOR_HW * 2, h: DOOR_H,
                   arch: true, open: 1, shut: false, deck: 'main', label: 'Launch deck', launch: true });
    }
    /* The hoist's posts: one at each gate, on both decks. */
    ['main', 'stowage'].forEach(function (dk) {
      [1, -1].forEach(function (side) {
        var pz = side > 0 ? hz1 + 0.35 : hz0 - 0.35, px = hx1 + 0.35;
        items.push({ kind: 'hoistbtn', x: px, z: pz, deck: dk, side: side, label: 'Hoist  —  pick a deck and a berth', aim: true,
                     counter: [px - 0.1, pz - 0.1, px + 0.1, pz + 0.1] });
      });
    });
    /* A console at each well's edge on the launch deck, and under it in
     * stowage: it sends that berth's platform down, or brings it up. */
    berths.forEach(function (b) {
      var ez = b.side > 0 ? gz1 - 0.35 : gz0 + 0.35, ex = L.x1 - 3.5;
      items.push({ kind: 'berthctl', x: ex, z: ez, deck: 'main', berth: b.i, yaw: b.side > 0 ? 0 : Math.PI,
                   label: b.name + '  —  its elevator', aim: true, counter: [ex - 0.5, ez - 0.2, ex + 0.5, ez + 0.2] });
      var sz = b.side > 0 ? gz1 - 0.35 : gz0 + 0.35;
      items.push({ kind: 'berthctl', x: L.x1 - 1.2, z: sz, deck: 'stowage', berth: b.i, yaw: b.side > 0 ? 0 : Math.PI,
                   label: b.name + '  —  its elevator', aim: true, counter: [L.x1 - 1.6, sz - 0.2, L.x1 - 0.8, sz + 0.2] });
    });
    deckY.stowage = sy;
    var out = { spec: L, berths: berths, hoist: hoist, gallery: gal, hall: hall, floorY: fy, stowY: sy, ceilY: fy + L.head,
                deckName: { stowage: 'Stowage  ·  under the launch deck' } };
    if (park) {
      out.park = park;
      /* The hoist's aft gate: on the launch deck it faces fleet command's
       * door, in stowage the parked ship. */
      out.sides = [{ side: 1, main: fwd.name, stowage: fwd.name }, { side: -1, main: 'Fleet command', stowage: park.name }];
      /* The stowage console, at the hoist's aft gate: it moves a craft
       * between Berth 1's platform (when it is down) and parking. */
      var kz = gz0 + 0.35;
      items.push({ kind: 'stowctl', x: L.x1 - 1.2, z: kz, deck: 'stowage', yaw: Math.PI,
                   label: 'Stowage  —  move a ship between Berth 1 and parking', aim: true, counter: [L.x1 - 1.6, kz - 0.2, L.x1 - 0.8, kz + 0.2] });
      if (base.command) {
        var cs = commandSection(L, out, rooms, doors, items, deckY);
        if (cs) { out.command = cs; out.deckName.flag = 'Flag deck  ·  over fleet command'; }
      }
    }
    return out;
  }

  /* HER COMMAND SECTION (2026-12-24, ONE LIFT above). Over the parking
   * place, aft of the gallery, the full width of the bay: on the launch
   * deck's level fleet command - the fleet plot forward, through a door in
   * the gallery's aft bulkhead, and the briefing room aft of it - and up a
   * stair from the plot, on its own deck ('flag'), survey & signals over
   * the plot and the flag lounge aft, against her port plating, where
   * hullwindows.js glazes it. Naval rooms, so navalMesh walls, floors and
   * doors them and walk.js walks them like any other. Returns the rooms
   * and the stair, or null if the bay's head is too low for two storeys. */
  function commandSection(L, lb, rooms, doors, items, deckY) {
    var fy = lb.floorY, cy = lb.ceilY, x0 = L.x0, x1 = L.x1;
    var za = lb.hall.z0, zb = lb.gallery.z0 - CMD.wall;
    var flagY = fy + CMD.flagUp, flagH = Math.min(CMD.flagH, cy - flagY - 0.4);
    if (flagH < 2.6 || zb - za < CMD.plotL + 8) return null;
    function nv(id, sub, deck, z0, z1, h, label) {
      var r = { id: id, kind: 'naval', sub: sub, x0: x0, x1: x1, z0: z0, z1: z1, y0: 0, y1: h, label: label, deck: deck, command: true };
      rooms.push(r);
      return r;
    }
    var zp = zb - CMD.plotL, zs = zb - CMD.signalsL;
    var plot = nv('cmd-plot', 'plot', 'main', zp, zb, CMD.mainH, 'Fleet plot');
    var brief = nv('cmd-brief', 'briefing', 'main', za, zp - CMD.wall, CMD.mainH, 'Briefing room');
    var sig = nv('cmd-signals', 'signals', 'flag', zs, zb, flagH, 'Survey & signals');
    var lounge = nv('cmd-lounge', 'lounge', 'flag', za, zs - CMD.wall, flagH, 'Flag lounge');
    deckY.flag = flagY;
    var xc = x1 - 5;
    function zDoor(id, A, F, label) {
      doors.push({ id: id, a: A.id, b: F.id, w: DOOR_HW * 2, h: DOOR_H, slide: true, open: 0, shut: true, deck: A.deck, naval: true,
                   axis: 'z', wall: [A.z1, F.z0], at: (A.z1 + F.z0) / 2, xc: xc,
                   x0: xc - DOOR_HW, x1: xc + DOOR_HW, z0: A.z1 - 0.8, z1: F.z0 + 0.8, label: label, command: true });
    }
    zDoor('cmd-door', plot, lb.gallery, 'Fleet command');
    zDoor('cmd-brief-door', brief, plot, '');
    zDoor('cmd-lounge-door', lounge, sig, '');
    /* The stair: up her port side of the plot, foot aft. */
    var sx = x0 + 1.6, f0 = zp + 1.2, h0 = f0 + 5.6, dy = flagY - fy;
    var base = { link: 'cmd-stair', via: 'stair', fit: null, rule: null, side: 0, aim: true, foot: [sx, f0], head: [sx, h0] };
    var up = { kind: 'climb', x: sx, z: f0 - 0.35, deck: 'main', to: 'flag', tx: sx, tz: h0 + 0.35, up: true, dy: dy,
               label: '▲  Stairs up to the flag deck' };
    var dn = { kind: 'climb', x: sx, z: h0 + 0.35, deck: 'flag', to: 'main', tx: sx, tz: f0 - 0.35, up: false, dy: -dy,
               label: '▼  Stairs down to fleet command' };
    [up, dn].forEach(function (it) { for (var k in base) it[k] = base[k]; });
    /* The consoles. The fleet plot's table is the one any ship's fleet
     * console will be (fleetConsole): it opens your FLEET screen. */
    var pc = [(x0 + x1) / 2 + 1, (zp + zb) / 2];
    var mine = [up, dn,
      fleetConsole(pc[0], pc[1], 'main', 'Fleet plot  —  your ships, where they are and their orders', [2.6, 1.6]),
      { kind: 'briefing', x: (x0 + x1) / 2, z: za + 0.7, deck: 'main', yaw: 0, aim: true, label: 'Briefing board  —  work on offer',
        counter: [(x0 + x1) / 2 - 2, za + 0.15, (x0 + x1) / 2 + 2, za + 0.45] },
      { kind: 'surveyconsole', x: (x0 + x1) / 2 + 2, z: zb - 0.7, deck: 'flag', yaw: Math.PI, aim: true, label: 'Survey  —  what she has found',
        counter: [(x0 + x1) / 2 + 0.8, zb - 0.6, (x0 + x1) / 2 + 3.2, zb - 0.15] },
      /* Her FTL radio stays in her radio room: one set a ship
       * (shipdeck.test.js), and the window is the master's. */
      ];
    mine.forEach(function (it) { if (it.kind !== 'climb') it.cmd = true; });
    wellCounters(mine, rooms, doors);
    mine.forEach(function (it) { items.push(it); });
    return { rooms: [plot, brief, sig, lounge], stair: [up, dn], flagY: flagY, flagH: flagH, plotZ: [zp, zb], fleet: mine[2] };
  }
  /* A FLEET TABLE (2026-12-24): a table you stand at to run your fleet
   * from. It is the fleet room's own kind of console, a { kind: 'station',
   * role: 'fleet' } (FLEET), so E at it opens the fleet desk (fleetdesk.js,
   * main.js stationKind), stood at, not sat at. (x, z) is the table's
   * middle, `half` its half width and depth; you stand at its aft side,
   * facing forward, which is where the item is. Drawn by fleetConsoleMesh. */
  function fleetConsole(x, z, deck, label, half) {
    var hw = (half && half[0]) || 0.6, hd = (half && half[1]) || 0.4;
    return { kind: 'station', role: 'fleet', stand: true, table: true, x: x, z: z - hd - 0.35, deck: deck, yaw: 0, aim: true,
             label: label || 'Fleet table  —  your ships and their orders', counter: [x - hw, z - hd, x + hw, z + hd] };
  }
  function fleetConsoleMesh(m, pal, it, y) {
    var c = it.counter;
    box(m, c[0], y, c[1], c[2], y + 0.9, c[3], pal.console);
    /* The plot itself: a dark glass top with her fleet's lights on it. */
    quad(m, [c[0] + 0.1, y + 0.905, c[1] + 0.1], [c[2] - 0.1, y + 0.905, c[1] + 0.1], [c[2] - 0.1, y + 0.905, c[3] - 0.1], [c[0] + 0.1, y + 0.905, c[3] - 0.1], pal.hazardDark || pal.trim);
    var w = c[2] - c[0], d = c[3] - c[1];
    [[0.3, 0.35], [0.55, 0.7], [0.75, 0.3], [0.4, 0.8]].forEach(function (q) {
      var px = c[0] + w * q[0], pz = c[1] + d * q[1];
      quad(m, [px - 0.05, y + 0.91, pz - 0.05], [px + 0.05, y + 0.91, pz - 0.05], [px + 0.05, y + 0.91, pz + 0.05], [px - 0.05, y + 0.91, pz + 0.05], pal.light || pal.trim);
    });
  }
  /* WHO IS WHERE IN STOWAGE (2026-12-24): the craft standing on Berth 1's
   * platform (`lift`) and in `park`, by fleet id, kept on `live`, and a
   * move between them under way (`move`: { id, to, t }). `ids` are the
   * craft aboard now (render.js berthCraft, in fleet order): one that has
   * gone (sent off on fleet orders) is taken off, one new to her stands
   * on the platform if it is free, else in parking. */
  function stowState(p, ids) {
    p = (p && p.ship) || p;
    var lv = p.live = p.live || {};
    var st = lv.stow || (lv.stow = { lift: null, park: null, move: null });
    if (ids) {
      var has = {};
      ids.forEach(function (id) { has[id] = true; });
      ['lift', 'park'].forEach(function (k) { if (st[k] !== null && !has[st[k]]) st[k] = null; });
      if (st.move && !has[st.move.id]) st.move = null;
      ids.forEach(function (id) {
        if (st.lift === id || st.park === id || (st.move && st.move.id === id)) return;
        if (st.lift === null && !(st.move && st.move.to === 'lift')) st.lift = id;
        else if (st.park === null && !(st.move && st.move.to === 'park')) st.park = id;
      });
    }
    return st;
  }
  /* The stowage console: moves whichever craft can go. Only with Berth 1's
   * platform down and still, and only into the empty place. */
  function stowSend(p) {
    p = (p && p.ship) || p;
    var lb = p.launch;
    if (!lb || !lb.park) return { ok: false, why: 'No parking in her stowage' };
    var st = stowState(p), b = lb.berths[0], bs = berthState(p, 0);
    if (st.move) return { ok: false, why: 'A ship is already moving along stowage  —  wait for it' };
    if (st.lift === null && st.park === null) return { ok: false, why: 'Nothing is stowed here' };
    if (bs.t !== 1 || bs.want !== 1) return { ok: false, why: 'Send ' + b.name + ' down to stowage first' };
    if (st.lift !== null && st.park !== null) return { ok: false, why: 'Both places are taken  —  ' + b.name + '\'s ship has to leave first (give her orders by radio or at the yard)' };
    if (st.park !== null) { st.move = { id: st.park, to: 'lift', t: 0 }; st.park = null; return { ok: true, say: 'Moving the parked ship onto ' + b.name }; }
    st.move = { id: st.lift, to: 'park', t: 0 }; st.lift = null;
    return { ok: true, say: 'Moving ' + b.name + '\'s ship to parking' };
  }
  function stowRun(lb) {
    var b = lb.berths[0], pk = lb.park;
    return Math.abs((b.z0 + b.z1) / 2 - (pk.z0 + pk.z1) / 2);
  }
  function stowSecs(p) {
    p = (p && p.ship) || p;
    return p.launch && p.launch.park ? stowRun(p.launch) / STOW_SPEED : 0;
  }
  function stowTick(p, dt) {
    p = (p && p.ship) || p;
    var lb = p.launch, st = lb && lb.park && p.live && p.live.stow;
    if (!st || !st.move) return false;
    st.move.t = Math.min(1, st.move.t + dt * STOW_SPEED / stowRun(lb));
    if (st.move.t >= 1) { st[st.move.to] = st.move.id; st.move = null; }
    return true;
  }
  /* Where craft `id` stands, { x, y, z, on } (on: 'lift', 'park' or
   * 'moving'), or null if she is not in stowage's books. On the platform
   * she rides it (berthTop). */
  function stowWhere(p, id) {
    p = (p && p.ship) || p;
    var lb = p.launch, st = lb && lb.park && stowState(p);
    if (!st) return null;
    var b = lb.berths[0], pk = lb.park, xm = (b.x0 + b.x1) / 2;
    var zb = (b.z0 + b.z1) / 2, zp = (pk.z0 + pk.z1) / 2;
    if (st.lift === id) return { x: xm, y: berthTop(p, 0), z: zb, on: 'lift' };
    if (st.park === id) return { x: xm, y: lb.stowY, z: zp, on: 'park' };
    if (st.move && st.move.id === id) {
      var u = st.move.t, e = u * u * (3 - 2 * u), from = st.move.to === 'lift' ? zp : zb, to = st.move.to === 'lift' ? zb : zp;
      return { x: xm, y: lb.stowY, z: from + (to - from) * e, on: 'moving' };
    }
    return null;
  }

  /* WHERE A PLATFORM IS: 0 at the top of its travel (flush with the launch
   * deck), 1 at the bottom (flush with the stowage floor). Kept on the
   * plan's `live`, eased at both ends. A berth starts stowed. */
  function berthState(p, i) {
    p = (p && p.ship) || p;
    var lv = p.live = p.live || {};
    lv.berths = lv.berths || [];
    return lv.berths[i] || (lv.berths[i] = { t: 1, want: 1 });
  }
  function berthTop(p, i) {
    p = (p && p.ship) || p;
    var lb = p.launch, b = lb && lb.berths[i];
    if (!b) return null;
    var s = berthState(p, i), u = s.t;
    var e = u * u * (3 - 2 * u);
    return b.yUp + (b.yDown - b.yUp) * e;
  }
  /* Send berth i up (want 0) or down (want 1); refused in words while it
   * is moving, or while you stand on it. Returns { ok, why|say }. */
  function berthSend(p, i, want) {
    p = (p && p.ship) || p;
    var lb = p.launch, b = lb && lb.berths[i];
    if (!b) return { ok: false, why: 'No such berth' };
    var s = berthState(p, i);
    if (s.t !== s.want) return { ok: false, why: b.name + ' is moving  —  wait for it to stop' };
    if (want === s.t) return { ok: false, why: b.name + ' is ' + (want ? 'down in stowage' : 'up on the launch deck') + ' already' };
    var stw = lb.park && p.live && p.live.stow;
    if (stw && stw.move) return { ok: false, why: 'A ship is moving along stowage  —  wait for it' };
    s.want = want;
    return { ok: true, say: b.name + (want ? '  —  going down to stowage' : '  —  coming up to the launch deck') };
  }
  function berthStep(p, dt) {
    p = (p && p.ship) || p;
    var lb = p.launch;
    if (!lb) return false;
    var any = false;
    lb.berths.forEach(function (b, i) {
      var s = berthState(p, i);
      if (s.t === s.want) return;
      var du = dt * BERTH_SPEED / Math.max(0.1, b.yUp - b.yDown);
      s.t = s.want > s.t ? Math.min(s.want, s.t + du) : Math.max(s.want, s.t - du);
      any = true;
    });
    if (stowTick(p, dt)) any = true;
    return any;
  }
  function berthSecs(p, i) {
    p = (p && p.ship) || p;
    var b = p.launch && p.launch.berths[i];
    return b ? (b.yUp - b.yDown) / BERTH_SPEED : 0;
  }
  /* The hoist's stops for its panel: each deck once a side, the side the
   * gate you step out of faces (+1 forward onto Berth 1, -1 aft onto
   * Berth 2). `at` the deck you are on, `atSide` the gate you came to. */
  function hoistStops(p, at, atSide) {
    p = (p && p.ship) || p;
    var lb = p.launch;
    if (!lb) return [];
    var out = [];
    var sides = lb.sides || lb.berths.map(function (b) { return { side: b.side, main: b.name, stowage: b.name }; });
    [['main', 'Launch deck'], ['stowage', 'Stowage']].forEach(function (d) {
      sides.forEach(function (b) {
        out.push({ to: d[0], side: b.side, name: d[1] + '  ·  ' + b[d[0]], y: lb.hoist.y[d[0]],
                   here: d[0] === at && b.side === (atSide || 1), lift: 'hoist' });
      });
    });
    return out;
  }
  /* Where the hoist is: its floor's y, kept on `live`, at the launch deck
   * to begin with. */
  function hoistY(p) {
    p = (p && p.ship) || p;
    var lb = p.launch, lv = p.live = p.live || {};
    if (!lb) return null;
    if (lv.hoistY === undefined) lv.hoistY = lb.hoist.y.main;
    return lv.hoistY;
  }
  /* What may not be walked on, by deck: the wells on the launch deck
   * (railed off: there is a platform with a ship on it, or a drop), and
   * the hoist's square on either deck while the hoist is not there. */
  function launchBlocked(p, dk) {
    p = (p && p.ship) || p;
    var lb = p.launch;
    if (!lb) return null;
    var h = lb.hoist;
    return function (x, z) {
      var hy = hoistY(p);
      if (x > h.x0 - 0.05 && x < h.x1 + 0.05 && z > h.z0 - 0.05 && z < h.z1 + 0.05 && Math.abs(hy - lb.hoist.y[dk]) > 0.01) return true;
      if (dk === 'main') {
        for (var i = 0; i < lb.berths.length; i++) {
          var b = lb.berths[i];
          if (x > b.x0 - 0.1 && x < b.x1 + 0.1 && z > b.z0 - 0.1 && z < b.z1 + 0.1) return true;
        }
      }
      return false;
    };
  }

  /* THE LAUNCH DECK DRAWN (static, in her room mesh): the bay's walls from
   * the stowage floor to the launch deck's deckhead, the gallery's slab
   * between the wells with a hole for the hoist, rails along the wells,
   * the launch doors in her side wall, the berths' placards and the
   * doorway in from the hangar bay. */
  function launchBayMesh(m, pal, p) {
    var lb = p.launch;
    if (!lb) return;
    var L = lb.spec, fy = lb.floorY, sy = lb.stowY, cy = lb.ceilY, hall = lb.hall, g = lb.gallery, h = lb.hoist;
    var x0 = L.x0, x1 = L.x1, z0 = hall.z0, z1 = hall.z1, wall = pal.lockWall;
    /* The box: stowage floor to deckhead, one void over both wells. The
     * starboard wall is cut where the doorway is (on the launch deck). */
    flatQuad(m, x0, x1, z0, z1, sy, pal.passFloor, 'floor');
    flatQuad(m, x0, x1, z0, z1, cy, pal.ceil, 'ceil');
    var dz = L.zMid, cmd = lb.command;
    if (!cmd) {
      quad(m, [x0, sy, z0], [x0, sy, z1], [x0, cy, z1], [x0, cy, z0], wall);
      [z0, z1].forEach(function (z) { quad(m, [x0, sy, z], [x1, sy, z], [x1, cy, z], [x0, cy, z], wall); });
      wallHoles(m, function (u, v) { return [x1, v, u]; }, z0, z1, sy, cy, [{ u0: dz - DOOR_HW, u1: dz + DOOR_HW, v0: fy, v1: fy + DOOR_H }], wall);
    } else {
      /* Over the launch deck's floor, aft of the gallery, her command
       * section's rooms are their own walls (navalMesh): the bay's walls
       * there stop at its floor, and the gallery's aft bulkhead closes
       * the bay off from them, with fleet command's door in it. */
      quad(m, [x0, sy, z0], [x0, sy, z1], [x0, fy, z1], [x0, fy, z0], wall);
      quad(m, [x0, fy, g.z0], [x0, fy, z1], [x0, cy, z1], [x0, cy, g.z0], wall);
      quad(m, [x0, sy, z0], [x1, sy, z0], [x1, fy, z0], [x0, fy, z0], wall);
      quad(m, [x0, sy, z1], [x1, sy, z1], [x1, cy, z1], [x0, cy, z1], wall);
      wallHoles(m, function (u, v) { return [x1, v, u]; }, z0, z1, sy, fy, [], wall);
      wallHoles(m, function (u, v) { return [x1, v, u]; }, g.z0, z1, fy, cy, [{ u0: dz - DOOR_HW, u1: dz + DOOR_HW, v0: fy, v1: fy + DOOR_H }], wall);
      var cd = doorById(p, 'cmd-door'), cxc = cd ? cd.xc : (x0 + x1) / 2;
      wallHoles(m, function (u, v) { return [u, v, g.z0]; }, x0, x1, fy, cy, [{ u0: cxc - DOOR_HW, u1: cxc + DOOR_HW, v0: fy, v1: fy + DOOR_H }], wall);
      plate(m, [cxc, fy + DOOR_H + 0.35, g.z0 + 0.012], [0, 0, 1], 'FLEET COMMAND', 0.016);
      /* The deck over parking: its underside is stowage's deckhead there,
       * lit as the gallery's is. */
      flatQuad(m, x0, x1, z0, g.z0, fy - L.slab, pal.ceil, 'ceil');
      flatQuad(m, x0, x1, g.z0 - CMD.wall, g.z0, fy, pal.passFloor, 'floor');
      var pk = lb.park;
      for (var pz = pk.z0 + 3; pz < pk.z1 - 2; pz += 7) {
        [-7, 0, 7].forEach(function (dx) {
          var lx = (x0 + x1) / 2 + dx, ly = fy - L.slab - 0.01;
          lightRun(m, [lx - 0.6, ly, pz - 0.12], [lx + 0.6, ly, pz - 0.12], [lx + 0.6, ly, pz + 0.12], [lx - 0.6, ly, pz + 0.12], pal.light, pal.ceil);
        });
      }
      /* Parking's markings on the stowage floor, and its name. */
      [[pk.x0, pk.x0 + 0.6, pk.z0, pk.z1], [pk.x1 - 0.6, pk.x1, pk.z0, pk.z1], [pk.x0, pk.x1, pk.z0, pk.z0 + 0.6]].forEach(function (q) {
        quad(m, [q[0], sy + 0.004, q[2]], [q[1], sy + 0.004, q[2]], [q[1], sy + 0.004, q[3]], [q[0], sy + 0.004, q[3]], pal.hazard);
      });
      plate(m, [(x0 + x1) / 2, sy + 3.2, z0 + 0.012], [0, 0, 1], 'PARKING', 0.05);
    }
    /* The doorway's reveal, through to the hangar bay's wall. */
    var dr = doorById(p, 'launch-door');
    if (dr) {
      var ra = dr.wall[0], rb = dr.wall[1];
      flatQuad(m, ra, rb, dz - DOOR_HW, dz + DOOR_HW, fy, pal.passFloor, 'floor');
      flatQuad(m, ra, rb, dz - DOOR_HW, dz + DOOR_HW, fy + DOOR_H, pal.ceil, 'ceil');
      [dz - DOOR_HW, dz + DOOR_HW].forEach(function (z) { quad(m, [ra, fy, z], [rb, fy, z], [rb, fy + DOOR_H, z], [ra, fy + DOOR_H, z], pal.jamb || wall); });
      plate(m, [rb + 0.012, fy + DOOR_H + 0.35, dz], [1, 0, 0], 'LAUNCH DECK', 0.014);
      plate(m, [ra - 0.012, fy + DOOR_H + 0.35, dz], [-1, 0, 0], 'HANGAR', 0.014);
    }
    /* The gallery's slab, its top the launch deck's floor round the
     * hoist's hole, its underside the stowage hall's deckhead. */
    var holes = [{ u0: h.x0, u1: h.x1, v0: h.z0, v1: h.z1 }];
    wallHoles(m, function (u, v) { return [u, fy, v]; }, x0, x1, g.z0, g.z1, holes, pal.passFloor);
    wallHoles(m, function (u, v) { return [u, fy - L.slab, v]; }, x0, x1, g.z0, g.z1, holes, pal.ceil);
    (lb.command ? [g.z1] : [g.z0, g.z1]).forEach(function (z) { quad(m, [x0, fy - L.slab, z], [x1, fy - L.slab, z], [x1, fy, z], [x0, fy, z], pal.hazardDark); });
    /* The hoist's hole lined through the slab, and its guide posts at the
     * corners, stowage floor to over the launch deck's head. */
    [[h.x0, 'x'], [h.x1, 'x']].forEach(function (s) { quad(m, [s[0], fy - L.slab, h.z0], [s[0], fy - L.slab, h.z1], [s[0], fy, h.z1], [s[0], fy, h.z0], pal.hazard); });
    [h.z0, h.z1].forEach(function (z) { quad(m, [h.x0, fy - L.slab, z], [h.x1, fy - L.slab, z], [h.x1, fy, z], [h.x0, fy, z], pal.hazard); });
    [[h.x0, h.z0], [h.x1, h.z0], [h.x0, h.z1], [h.x1, h.z1]].forEach(function (c) {
      var sx = c[0] < h.x + 0 ? -1 : 1, sz = c[1] < h.z ? -1 : 1;
      box(m, c[0] + sx * 0.02, sy + 0.003, c[1] + sz * 0.02, c[0] + sx * 0.14, fy + CAR_H + 0.4, c[1] + sz * 0.14, pal.rib);
    });
    /* A hazard edge round the wells and a rail along each, on the gallery. */
    lb.berths.forEach(function (b) {
      var ze = b.side > 0 ? g.z1 : g.z0, s = b.side;
      quad(m, [x0, fy + 0.004, ze - s * 0.35], [x1, fy + 0.004, ze - s * 0.35], [x1, fy + 0.004, ze], [x0, fy + 0.004, ze], pal.hazard);
      var zr = ze - s * 0.12;
      box(m, x0 + 0.1, fy + 1.0, zr - 0.03, x1 - 0.1, fy + 1.06, zr + 0.03, pal.rib);
      box(m, x0 + 0.1, fy + 0.5, zr - 0.02, x1 - 0.1, fy + 0.54, zr + 0.02, pal.rib);
      for (var x = x0 + 0.6; x < x1 - 0.3; x += 2.2) box(m, x - 0.03, fy, zr - 0.03, x + 0.03, fy + 1.06, zr + 0.03, pal.rib);
      /* Its launch doors, in her port side wall over the well, closed. */
      var dz0 = b.z0 + 1, dz1 = b.z1 - 1, dy0 = fy + 0.4, dy1 = cy - 1.2, xd = x0 + 0.01, mz = (dz0 + dz1) / 2;
      quad(m, [xd, dy0, dz0], [xd, dy0, mz - 0.05], [xd, dy1, mz - 0.05], [xd, dy1, dz0], pal.leaf);
      quad(m, [xd, dy0, mz + 0.05], [xd, dy0, dz1], [xd, dy1, dz1], [xd, dy1, mz + 0.05], pal.leaf);
      quad(m, [xd + 0.002, dy0, mz - 0.05], [xd + 0.002, dy0, mz + 0.05], [xd + 0.002, dy1, mz + 0.05], [xd + 0.002, dy1, mz - 0.05], pal.trim);
      quad(m, [xd + 0.002, dy1 - 0.1, dz0], [xd + 0.002, dy1 - 0.1, dz1], [xd + 0.002, dy1, dz1], [xd + 0.002, dy1, dz0], pal.leafEdge);
      plate(m, [x0 + 0.02, dy1 + 0.6, mz], [1, 0, 0], 'LAUNCH DOORS ' + (b.i + 1), 0.03);
      /* Its name over the well, on the wall that faces you from the
       * gallery, and down in stowage by its console. */
      var zEnd = b.side > 0 ? b.z1 + L.edge - 0.012 : b.z0 - L.edge + 0.012, nrm = [0, 0, -b.side];
      plate(m, [(x0 + x1) / 2, fy + 4, zEnd], nrm, b.name.toUpperCase(), 0.06);
      plate(m, [(x0 + x1) / 2, sy + 3.2, zEnd], nrm, b.name.toUpperCase(), 0.05);
      /* The well's walls between the two levels are the bay's own. Lights
       * down each well's deckhead. */
      for (var z = b.z0 + 3; z < b.z1 - 2; z += 7) {
        [-7, 0, 7].forEach(function (dx) {
          var lx = (x0 + x1) / 2 + dx;
          lightRun(m, [lx - 0.7, cy - 0.01, z - 0.15], [lx + 0.7, cy - 0.01, z - 0.15], [lx + 0.7, cy - 0.01, z + 0.15], [lx - 0.7, cy - 0.01, z + 0.15], pal.light, pal.ceil);
          lightRun(m, [lx - 0.6, fy - L.slab - 0.01 + 0, z - 0.12], [lx + 0.6, fy - L.slab - 0.01, z - 0.12], [lx + 0.6, fy - L.slab - 0.01, z + 0.12], [lx - 0.6, fy - L.slab - 0.01, z + 0.12], pal.light, pal.ceil);
        });
      }
    });
    /* The consoles and the hoist's posts. */
    p.items.forEach(function (it) {
      var y = it.deck === 'stowage' ? sy : it.deck === 'flag' && lb.command ? lb.command.flagY : fy;
      if (it.cmd) {
        if (it.kind === 'station' && it.role === 'fleet') { fleetConsoleMesh(m, pal, it, y); return; }
        var k = it.counter, top = it.kind === 'briefing' ? y + 2.2 : y + 1.0;
        box(m, k[0], it.kind === 'briefing' ? y + 0.9 : y, k[1], k[2], top, k[3], pal.console);
        var fz2 = it.yaw === 0 ? k[3] + 0.003 : k[1] - 0.003;
        quad(m, [k[0] + 0.08, top - 0.25, fz2], [k[2] - 0.08, top - 0.25, fz2], [k[2] - 0.08, top - 0.05, fz2], [k[0] + 0.08, top - 0.05, fz2], pal.trim);
        return;
      }
      if (it.kind !== 'berthctl' && it.kind !== 'hoistbtn' && it.kind !== 'stowctl') return;
      if (it.kind === 'berthctl' || it.kind === 'stowctl') {
        var c = it.counter;
        box(m, c[0], y, c[1], c[2], y + 1.0, c[3], pal.console);
        var fz = it.yaw === 0 ? c[3] + 0.003 : c[1] - 0.003;
        quad(m, [c[0] + 0.08, y + 0.75, fz], [c[2] - 0.08, y + 0.75, fz], [c[2] - 0.08, y + 0.95, fz], [c[0] + 0.08, y + 0.95, fz], pal.trim);
      } else {
        box(m, it.x - 0.08, y, it.z - 0.08, it.x + 0.08, y + 1.15, it.z + 0.08, pal.console);
        box(m, it.x - 0.1, y + 1.15, it.z - 0.1, it.x + 0.1, y + 1.3, it.z + 0.1, pal.trim);
      }
    });
    /* The hoist's sign over the gallery. */
    plate(m, [h.x1 + 0.6, fy + 2.9, h.z], [1, 0, 0], 'HOIST', 0.025);
  }
  /* A berth's platform, its deck at y 0 (render.js draws it where
   * berthTop says): the slab, a hazard edge, a centre line and tie-downs. */
  function berthPlatformMesh(pal, b) {
    var m = mesh(), t = PLATFORM_T, x0 = b.x0, x1 = b.x1, z0 = b.z0, z1 = b.z1;
    box(m, x0, -t, z0, x1, 0, z1, pal.hazardDark, pal.passFloor);
    var e = 0.6;
    [[x0, x0 + e, z0, z1], [x1 - e, x1, z0, z1], [x0, x1, z0, z0 + e], [x0, x1, z1 - e, z1]].forEach(function (s) {
      quad(m, [s[0], 0.004, s[2]], [s[1], 0.004, s[2]], [s[1], 0.004, s[3]], [s[0], 0.004, s[3]], pal.hazard);
    });
    var xm = (x0 + x1) / 2;
    quad(m, [xm - 0.08, 0.005, z0 + 1.5], [xm + 0.08, 0.005, z0 + 1.5], [xm + 0.08, 0.005, z1 - 1.5], [xm - 0.08, 0.005, z1 - 1.5], pal.trim);
    return m;
  }
  /* The hoist: an open platform with a rail on its two sides and gates
   * fore and aft, its floor at y 0. */
  function hoistMesh(pal, h) {
    var m = mesh();
    box(m, h.x0 + 0.02, -0.2, h.z0 + 0.02, h.x1 - 0.02, 0, h.z1 - 0.02, pal.hazardDark, pal.passFloor);
    [h.x0 + 0.06, h.x1 - 0.06].forEach(function (x) {
      box(m, x - 0.03, 1.0, h.z0 + 0.06, x + 0.03, 1.06, h.z1 - 0.06, pal.rib);
      [h.z0 + 0.06, h.z1 - 0.06].forEach(function (z) { box(m, x - 0.03, 0, z - 0.03, x + 0.03, 1.06, z + 0.03, pal.rib); });
    });
    quad(m, [h.x0 + 0.1, 0.004, h.z0 + 0.1], [h.x1 - 0.1, 0.004, h.z0 + 0.1], [h.x1 - 0.1, 0.004, h.z0 + 0.3], [h.x0 + 0.1, 0.004, h.z0 + 0.3], pal.hazard);
    quad(m, [h.x0 + 0.1, 0.004, h.z1 - 0.3], [h.x1 - 0.1, 0.004, h.z1 - 0.3], [h.x1 - 0.1, 0.004, h.z1 - 0.1], [h.x0 + 0.1, 0.004, h.z1 - 0.1], pal.hazard);
    return m;
  }

  function navalize(c) {
    var N = global.NavalDeck, out = c.out, geom = c.geom, opts = c.opts, carZ = c.carZ;
    var rooms = c.rooms, doors = c.doors, items = c.items;
    var hullId = opts.hullId, merge = NAVAL_MERGE[hullId];
    var host = HOSTED[hullId] || null;
    var main = c.deckY.main, cargo = host && host.cargo ? null : rooms.filter(function (r) { return r.kind === 'cargo' && r.deck === 'main'; })[0];
    var aftMost = cargo || rooms.filter(function (r) { return r.deck === 'main' && !(host && host[r.kind]); }).sort(function (a, b) { return a.z0 - b.z0; })[0];
    var naval = N.NAVAL[hullId];
    if (!naval || !aftMost) return null;
    var merchant = naval.style === 'merchant';
    /* `across`: how much of her own room's wall the join has, for twin
     * passageways (navaldeck.js passRun) to find their doors in. */
    var jo = merchant ? { x: 0, z: aftMost.z0, axis: 'z', across: aftMost.x1 - aftMost.x0 }
                      : { x: naval.cx < 0 ? aftMost.x0 : aftMost.x1, z: (aftMost.z0 + aftMost.z1) / 2, axis: 'x',
                          across: aftMost.z1 - aftMost.z0 };
    /* Hosted: off the passage, in the part of it aft of the airlock, whose
     * wall there is HOST_JOIN long - room for a twin's two doors (passRun
     * wants 2.46 m of it, and the pair stands 2.76 m wide) without either
     * landing in the lock. The run is 21 m: one passageway that long was
     * what master's twins were built to end (test/crowds.test.js). */
    if (host && !merchant) {
      var hp = rooms.filter(function (r) { return r.kind === 'passage' && r.deck === 'main'; })[0];
      if (hp) { aftMost = hp; jo = { x: naval.cx < 0 ? hp.x0 : hp.x1, z: hp.z0 + HOST_JOIN / 2, axis: 'x', across: HOST_JOIN }; }
    }
    var nd = N.layout(hullId, {
      bridgeY: geom.floorY, mainY: main, mergeDeck: merge, noAirlock: true,
      lift: { x: 0, z: carZ[0] - WALL_T - N.LANDING / 2 },
      z1: merchant ? aftMost.z0 - WALL_T - 1.6 : undefined, join: jo, key: opts.key
    });
    if (!nd) return null;

    /* Out with the old junction and hangar. */
    var gone = { junction: 1, hangar: 1 };
    function keep(o) { return !gone[o.deck]; }
    [rooms, doors, items].forEach(function (arr) {
      for (var i = arr.length - 1; i >= 0; i--) if (!keep(arr[i])) arr.splice(i, 1);
    });
    for (var i = items.length - 1; i >= 0; i--) if (items[i].kind === 'liftbtn') items.splice(i, 1);

    /* Her decks: the bridge, her own (merged) one, and the rest. */
    var id = {}, deckY = { bridge: c.deckY.bridge, main: main }, deckName = {};
    deckName.bridge = DECK_NAME.bridge;
    nd.decks.forEach(function (d) {
      var mine = d.id === 'bridge' ? 'bridge' : d.id === merge ? 'main' : 'n' + d.id;
      id[d.id] = mine;
      if (mine !== 'bridge' && mine !== 'main') deckY[mine] = d.y;
      var nm = merchant ? d.name : d.num + '  ' + d.name;
      if (mine === 'main') nm = (merchant ? d.name : d.num + '  ' + d.name) + ' · airlock';
      if (mine !== 'bridge') deckName[mine] = nm;
    });
    var ndRoom = {}, mineRoom = {};
    nd.rooms.forEach(function (r) { ndRoom[r.id] = r; });
    nd.rooms.forEach(function (r) {
      if (r.kind === 'stub' || r.deck === 'bridge') return;
      var m = { id: 'nv-' + r.id, kind: 'naval', sub: r.kind, x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1,
                y0: 0, y1: r.y1 - r.y0, label: r.label + (r.comp && !merchant ? '   ' + r.comp : ''), deck: id[r.deck],
                comp: r.comp };
      if (r.walk === false) m.walk = false;
      /* A twin passageway's one way (npc.js keeps to it). */
      if (r.flow) { m.flow = { axis: r.flow.axis, dir: r.flow.dir }; m.twin = true; }
      rooms.push(m);
      mineRoom[r.id] = m;
    });
    var dName = function (d) { return deckName[d] || DECK_NAME[d] || d; };
    if (host) hostRooms(host, nd, mineRoom, rooms, doors, items, merge, jo, out);

    /* FITTED TO HER (Astra, 2026-10-31: shrink, then drop). An outboard
     * room that leaves her skin is narrowed from its outboard side, down to
     * 2 m; one that still does not fit, and is a dead end (one door, so
     * nothing is reached through it), is left out. Passages, landings,
     * machinery and the reactors are never cut: a misfit there is reported
     * (out.naval.misfit) for the hull fit to answer. */
    var misfit = [], narrowed = [], dropped = [], lowered = [];
    if (opts.fit && opts.fit.inside) {
      var doorsOf = {};
      nd.links.forEach(function (l) { if (l.type === 'door' || l.type === 'wtdoor') { doorsOf[l.a] = (doorsOf[l.a] || 0) + 1; doorsOf[l.b] = (doorsOf[l.b] || 0) + 1; } });
      var frac = function (m) {
        var fy = deckY[m.deck], n2 = 0, k2 = 0;
        for (var x = m.x0 + 0.1; x <= m.x1 - 0.1 + 1e-9; x += Math.max(0.1, (m.x1 - m.x0 - 0.2) / 4)) {
          for (var z = m.z0 + 0.1; z <= m.z1 - 0.1 + 1e-9; z += Math.max(0.1, (m.z1 - m.z0 - 0.2) / 6)) {
            n2 += 2;
            if (opts.fit.inside(x, fy + 0.1, z)) k2++;
            if (opts.fit.inside(x, fy + m.y1 - 0.1, z)) k2++;
          }
        }
        return n2 ? k2 / n2 : 1;
      };
      var KEEP = { passage: 1, cross: 1, lobby: 1, landing: 1, engine: 1, aux: 1, reactor: 1, reactorctl: 1, hangar: 1,
                   platform: 1, tramway: 1, dccentral: 1, cic: 1, flagplot: 1 };
      /* Where she pinches in (a waist in her hull, 2026-11-23: three metres
       * of it on the Meridian at z −38, four on the Leviathan at z −34),
       * a room is cut to fit it: an outboard room from its outboard side,
       * anything else from both sides, down to a width it still works at;
       * then a lower deckhead, down to 2.1 m; and only then, for a dead-end
       * room, left out. */
      var NARROWEST = { passage: 0, cross: 0, lobby: 0, landing: 0, platform: 0, tramway: 0, hangar: 12, reactor: 3.6, reactorctl: 3.6 };
      Object.keys(mineRoom).forEach(function (nid) {
        var m = mineRoom[nid], src = ndRoom[nid];
        if (frac(m) >= 0.97) return;
        var w0 = m.x1 - m.x0, h0 = m.y1, min = NARROWEST[m.sub] !== undefined ? NARROWEST[m.sub] : 2.0;
        if (min > 0 && src.side) {
          var out0 = src.side > 0 ? 'x1' : 'x0';
          while ((m.x1 - m.x0) > min + 1e-6 && frac(m) < 0.97) m[out0] += src.side > 0 ? -0.25 : 0.25;
        } else if (min > 0) {
          while ((m.x1 - m.x0) > min + 0.5 - 1e-6 && frac(m) < 0.97) { m.x0 += 0.25; m.x1 -= 0.25; }
        }
        while (m.y1 > 2.1 + 1e-6 && frac(m) < 0.97) m.y1 = Math.round((m.y1 - 0.1) * 100) / 100;
        if (frac(m) >= 0.97) {
          if (m.x1 - m.x0 < w0 - 1e-6) narrowed.push(m.id);
          if (m.y1 < h0 - 1e-6) lowered.push(m.id);
          return;
        }
        /* A ship drawn bigger than her hull (render.js shipInterior,
         * `stretch`) keeps the rooms she has at her own size, as her own
         * deck does: her hold is what grows. */
        if (!KEEP[m.sub] && (doorsOf[nid] || 0) <= 1 && !(opts.stretch > 0)) {
          rooms.splice(rooms.indexOf(m), 1); delete mineRoom[nid]; dropped.push(m.id);
          return;
        }
        misfit.push(m.id + ' ' + Math.round(frac(m) * 100) + '%');
      });
    }

    /* Doors through her walls. */
    var nDoor = 0;
    function door(a, b, l) {
      var dd = { id: 'nv-' + l.id, a: a.id, b: b.id, w: DOOR_HW * 2, h: DOOR_H, slide: true, open: 0, shut: true,
                 deck: a.deck, naval: true, fit: l.fit || null };
      var G = 0.05;
      if (a.x1 <= b.x0 + 1e-6 || b.x1 <= a.x0 + 1e-6) {
        var L = a.x1 <= b.x0 + 1e-6 ? a : b, R = L === a ? b : a;
        var zlo = Math.max(a.z0, b.z0) + DOOR_HW + G, zhi = Math.min(a.z1, b.z1) - DOOR_HW - G;
        if (zhi < zlo) return null;
        var zc = Math.max(zlo, Math.min(zhi, l.z));
        dd.axis = 'x'; dd.wall = [L.x1, R.x0]; dd.at = (L.x1 + R.x0) / 2; dd.zc = zc;
        dd.x0 = L.x1 - 0.8; dd.x1 = R.x0 + 0.8; dd.z0 = zc - DOOR_HW; dd.z1 = zc + DOOR_HW;
      } else if (a.z1 <= b.z0 + 1e-6 || b.z1 <= a.z0 + 1e-6) {
        var A = a.z1 <= b.z0 + 1e-6 ? a : b, F = A === a ? b : a;
        var xlo = Math.max(a.x0, b.x0) + DOOR_HW + G, xhi = Math.min(a.x1, b.x1) - DOOR_HW - G;
        if (xhi < xlo) return null;
        var xc = Math.max(xlo, Math.min(xhi, l.x));
        dd.axis = 'z'; dd.wall = [A.z1, F.z0]; dd.at = (A.z1 + F.z0) / 2; dd.xc = xc;
        dd.x0 = xc - DOOR_HW; dd.x1 = xc + DOOR_HW; dd.z0 = A.z1 - 0.8; dd.z1 = F.z0 + 0.8;
      } else return null;                       // a platform in its compartment: no wall between
      dd.label = l.type === 'wtdoor' ? (l.fit === 'Z' ? 'Watertight door  (Z)' : l.fit === 'Y' ? 'Watertight door  (Y)' : 'Watertight door')
               : l.type === 'curtain' ? 'Fire curtain' : '';
      if (l.type === 'curtain') { dd.arch = true; dd.open = 1; dd.shut = false; }
      doors.push(dd); nDoor++;
      return dd;
    }
    /* Well inside a room, a body's width and more off its walls (walk.js
     * stands you only clear of them), and in the middle of a narrow one. */
    function inside(r, x, z) {
      var px = Math.min(0.5, (r.x1 - r.x0) / 2 - 0.01), pz = Math.min(0.5, (r.z1 - r.z0) / 2 - 0.01);
      return [Math.max(r.x0 + px, Math.min(r.x1 - px, x)), Math.max(r.z0 + pz, Math.min(r.z1 - pz, z))];
    }
    /* Each reactor's control panel, by the glass. */
    nd.reactors.forEach(function (rx) {
      var ctl = mineRoom[rx.control];
      if (!ctl) return;
      var cxm = rx.window ? (rx.window.x0 + rx.window.x1) / 2 : (ctl.x0 + ctl.x1) / 2;
      items.push({ kind: 'reactorctl', x: cxm, z: ctl.z0 + 0.6, deck: ctl.deck, label: 'Reactor control  —  the glass',
                   counter: [cxm - 1.0, ctl.z0, cxm + 1.0, ctl.z0 + 0.45] });
      /* Her tank: nobody walks into the water. */
      var rrm = mineRoom[rx.room];
      if (rrm && rx.window) {
        var tf = tankFoot(rrm, rx);
        items.push({ kind: 'core', x: (tf.x0 + tf.x1) / 2, z: (tf.z0 + tf.zb) / 2, deck: rrm.deck, label: '', silent: true,
                     counter: [tf.x0, tf.z0, tf.x1, tf.zb] });
      }
    });

    /* ...and off any counter in it (reactor control's panel by the glass):
     * a landing you cannot stand on is no landing. */
    function clear(r, pt) {
      items.forEach(function (it) {
        var cn = it.counter;
        if (!cn || it.deck !== r.deck) return;
        if (pt[0] > cn[0] - 0.5 && pt[0] < cn[2] + 0.5 && pt[1] > cn[1] - 0.5 && pt[1] < cn[3] + 0.5) {
          var up = cn[3] + 0.6, dn = cn[1] - 0.6;
          pt[1] = up < r.z1 - 0.4 ? up : Math.max(r.z0 + 0.4, dn);
        }
      });
      return pt;
    }
    var VERB = { ladder: 'Ladder', stair: 'Stairs', scuttle: 'Scuttle', trunk: 'Escape trunk' };
    nd.links.forEach(function (l) {
      var a = mineRoom[l.a], b = mineRoom[l.b];
      if (!a || !b) return;
      if (l.type === 'door' || l.type === 'wtdoor' || l.type === 'curtain') { door(a, b, l); return; }
      if (!VERB[l.type]) return;                 // the lift and the tram are built below
      var lo = ndRoom[l.a].y0 < ndRoom[l.b].y0 ? a : b, hi = lo === a ? b : a;
      var zLo = l.footZ !== undefined ? l.footZ - 0.35 : l.z, zHi = l.headZ !== undefined ? l.headZ + 0.35 : l.z;
      var pLo = clear(lo, inside(lo, l.x, zLo)), pHi = clear(hi, inside(hi, l.x, zHi));
      var dy = deckY[hi.deck] - deckY[lo.deck];
      /* Drawn where its foot was put (inside its room, off the counters):
       * the whole ladder moves with it. */
      var sx = pLo[0] - l.x, sz = pLo[1] - zLo;
      var base = { link: l.id, via: l.type, fit: l.fit || null, rule: l.rule || null, side: l.side || 0, aim: true,
                   foot: [l.x + sx, (l.footZ !== undefined ? l.footZ : l.z) + sz], head: [l.x + sx, (l.headZ !== undefined ? l.headZ : l.z) + sz] };
      pHi = offTheWell(hi, base, l.type, pHi);
      function climbItem(at, from, to, toAt, up) {
        var it = { kind: 'climb', x: at[0], z: at[1], deck: from.deck, to: to.deck, tx: toAt[0], tz: toAt[1], up: up, dy: up ? dy : -dy,
                   label: (up ? '▲  ' : '▼  ') + VERB[l.type] + (up ? ' up to ' : ' down to ') + dName(to.deck) };
        for (var k in base) it[k] = base[k];
        items.push(it);
      }
      climbItem(pLo, lo, hi, pHi, true);
      climbItem(pHi, hi, lo, pLo, false);
    });
    wellCounters(items, rooms, doors);

    /* Her lift: a car on every deck it stops at, its landing door aft. */
    var stops = ['bridge', 'main'];
    nd.rooms.forEach(function (r) {
      if (r.kind !== 'landing' || !mineRoom[r.id]) return;
      var dk = id[r.deck], land = mineRoom[r.id];
      var car = { id: 'lift-' + dk, kind: 'lift', x0: -CAR_HW, x1: CAR_HW, z0: carZ[0], z1: carZ[1], y0: 0, y1: CAR_H, label: 'Lift', deck: dk };
      rooms.push(car);
      var ld = { id: 'lift-' + dk, a: car.id, b: land.id, axis: 'z', at: carZ[0], w: DOOR_HW * 2, h: DOOR_H,
                 x0: -DOOR_HW, x1: DOOR_HW, z0: land.z1 - 0.8, z1: carZ[0] + 0.8, wall: [land.z1, carZ[0]],
                 slide: true, open: 0, shut: true, label: 'Lift', deck: dk, lift: true, navalFrame: true };
      doors.push(ld);
      stops.push(dk);
    });
    /* Her own airlock deck to the band: through her hold's wall. */
    /* Into each passageway of the join: two of them, side by side, where
     * the run is long enough to be built twin (navaldeck.js passRun). */
    if (nd.join) {
      var jr = (nd.join.rooms && nd.join.rooms.length ? nd.join.rooms : [nd.join.room]).filter(function (id) { return mineRoom[id]; });
      jr.forEach(function (id, i) {
        var m = mineRoom[id], jx = nd.join.axis === 'z' && jr.length > 1 ? (m.x0 + m.x1) / 2 : nd.join.x;
        var jz = nd.join.axis === 'x' && jr.length > 1 ? (m.z0 + m.z1) / 2 : nd.join.z;
        door(aftMost, m, { id: i ? 'join' + (i + 1) : 'join', x: jx, z: jz, type: 'door' });
      });
    }

    var deckAll = ['bridge', 'main'];
    nd.decks.forEach(function (d) { var m = id[d.id]; if (deckAll.indexOf(m) < 0) deckAll.push(m); });
    var byY = function (a, b) { return deckY[b] - deckY[a]; };
    deckAll.sort(byY);
    var deckOrder = stops.filter(function (v, i, a) { return a.indexOf(v) === i; }).sort(byY);
    /* The car's buttons, one per other stop: ▲ up, ▼ down. */
    deckOrder.forEach(function (here, hi) {
      var n = 0;
      deckOrder.forEach(function (to, ti) {
        if (to === here) return;
        items.push({ kind: 'liftbtn', x: CAR_HW - 0.12, z: carZ[0] + 0.35 + n * btnStep(deckOrder.length - 1), deck: here,
                     label: (ti < hi ? '▲' : '▼') + '  ' + dName(to), to: to, aim: true });
        n++;
      });
    });

    /* The tram, down her trunk. */
    var tram = null;
    if (nd.tram) {
      var pa = mineRoom[nd.tram.a], pb = mineRoom[nd.tram.b], way = mineRoom[nd.tram.way], tx = nd.tram.x;
      tram = { a: pa.z0 - TRAM_L / 2, b: way.z0 + TRAM_L / 2, offA: pa.z0 + 0.8, offB: pb.z1 - 0.8,
               z0: way.z0, z1: way.z1, x: tx, deck: id[nd.tram.deck],
               /* Her battery at GQ (navaldeck TRAM_BATTERY), for tramState. */
               battery: N.TRAM_BATTERY };
      items.push({ kind: 'tram', x: tx, z: pa.z0 + 0.45, deck: tram.deck, label: 'Tram  —  aft to engineering', to: 'b',
                   counter: [tx - TRAM_HW, pa.z0, tx + TRAM_HW, pa.z0 + 0.12] });
      items.push({ kind: 'tram', x: tx, z: pb.z1 - 0.45, deck: tram.deck, label: 'Tram  —  forward', to: 'a',
                   counter: [tx - TRAM_HW, pb.z1 - 0.12, tx + TRAM_HW, pb.z1] });
    }

    /* Her engine room's console, where the engineers' rounds go. */
    var eng = rooms.filter(function (r) { return r.kind === 'naval' && r.sub === 'engine'; })
                   .sort(function (a, b) { return a.z0 - b.z0; })[0];
    if (eng) {
      var ex = (eng.x0 + eng.x1) / 2;
      items.push({ kind: 'engine', x: ex, z: eng.z0 + 0.3, deck: eng.deck, label: 'Drive console', yaw: Math.PI,
                   counter: [ex - 0.7, eng.z0, ex + 0.7, eng.z0 + 0.55] });
    }
    /* The Carrier's craft: three pads across her middle bay. */
    var hangarPads = null, hangarY;
    var bays = rooms.filter(function (r) { return r.kind === 'naval' && r.sub === 'hangar'; }).sort(function (a, b) { return a.z0 - b.z0; });
    if (bays.length) {
      var mb = bays[Math.floor(bays.length / 2)], mzc = (mb.z0 + mb.z1) / 2, mxc = (mb.x0 + mb.x1) / 2;
      hangarPads = [-8, 0, 8].map(function (dx) { return { x: mxc + dx, z: mzc, r: 4.2 }; });
      hangarY = deckY[mb.deck];
      hangarPads.forEach(function (pd) {
        items.push({ kind: 'pad', x: pd.x, z: pd.z, deck: mb.deck, label: '', silent: true, counter: [pd.x - 3.0, pd.z - 4.0, pd.x + 3.0, pd.z + 4.0] });
      });
    }

    doors.forEach(function (d) { if (d.yOff === undefined || d.naval || d.lift) d.yOff = deckY[d.deck] - geom.floorY; });
    return {
      deckY: deckY, deckOrder: deckOrder, deckAll: deckAll, tram: tram, hangarPads: hangarPads, hangarY: hangarY, deckName: deckName,
      naval: { style: naval.style, cx: nd.cx, hw: nd.hw, reactors: nd.reactors.map(function (r) {
        var o = {}; for (var k in r) o[k] = r[k]; o.room = 'nv-' + r.room; o.control = 'nv-' + r.control;
        if (r.tunnel) o.tunnel = 'nv-' + r.tunnel;
        return o;
      }), links: nd.links.length, doors: nDoor, layout: nd, misfit: misfit, narrowed: narrowed, dropped: dropped, lowered: lowered }
    };
  }

  /* ---- THE ENGINEERING FLAT IN HER (2026-11-23) ---------------------------
   * navaldeck.js's flat, under her own deck: under the aft end of her
   * passage and her hold on an L hull (her own engine room stays where her
   * crew work it, off the passage; down here are the reactor, its control
   * room and the auxiliary machinery), under the far tram platform and the
   * engine room on the Crawler. Its ladders come up into the passage (the
   * platform), its trunks into the rooms over them. */
  /* The L hulls (peregrine, cutter, longhaul, tanker) are laid out
   * (navaldeck.js FLATS) but not aboard: at their length a 3 m flat does
   * not fit under their deck, and growing them (fit-hulls: Peregrine 34 to
   * 51 m, Longhaul 38 to 59) puts their glass 4-8 m ahead of the seat and
   * turns their ramps into lifts. Astra's call, 2026-11-23. */
  var FLAT_HULLS = { crawler: 1 };
  /* The reactor block's own rooms (BLOCK_HULLS, below): the side passage,
   * the cross passage, the avionics bay (variant B), reactor control and
   * the reactor; the bridge door; and the reactor's spec for navalMesh. Its
   * rooms are kind 'naval', so they are drawn as the naval decks' are, wall
   * by wall round whatever doors they have. */
  function buildBlock(c) {
    var g = c.geom, deck = c.deck, ps = c.passage, doors = c.doors, items = c.items, room = c.room;
    var sx = g.sideX, V = c.variant;
    function nroom(id, sub, x0, x1, z0, z1, h, label) {
      var r = room('bk-' + id, 'naval', x0, x1, z0, z1, h, label);
      r.sub = sub; r.blockRoom = true;
      return r;
    }
    /* A door through the wall `wall` = [low, high] (z for 'z', x for 'x'),
     * centred at `at` along it; its box reaches 0.8 m into each room. */
    function ndoor(id, a, b, axis, wall, at, opt) {
      var d = { id: id, a: a.id, b: b.id, axis: axis, w: DOOR_HW * 2, h: DOOR_H, wall: wall, at: (wall[0] + wall[1]) / 2,
                naval: true, slide: true, open: 0, shut: true, label: 'Door' };
      if (axis === 'z') { d.xc = at; d.x0 = at - DOOR_HW; d.x1 = at + DOOR_HW; d.z0 = wall[0] - 0.8; d.z1 = wall[1] + 0.8; }
      else { d.zc = at; d.z0 = at - DOOR_HW; d.z1 = at + DOOR_HW; d.x0 = wall[0] - 0.8; d.x1 = wall[1] + 0.8; }
      for (var k in (opt || {})) d[k] = opt[k];
      if (d.arch) { d.slide = false; d.open = 1; d.shut = false; }
      doors.push(d);
      return d;
    }
    var cz1 = c.crossZ1, cz0 = cz1 - BLOCK_CROSS, spX0, spX1, spZ0, spZ1, bay = null;
    if (V === 'A') {
      /* Down her side outboard of the bridge, its whole length. */
      spX0 = sx + WALL_T; spX1 = spX0 + c.sideW; spZ0 = deck.z0; spZ1 = deck.z1;
    } else {
      /* Inside the bridge's width, beside the avionics bay, up to the
       * bridge's aft door. */
      spX1 = sx; spX0 = sx - c.sideW; spZ1 = deck.z0 - WALL_T; spZ0 = cz1 + WALL_T;
      var bayX1 = spX0 - WALL_T, bayX0 = c.bayW > 0 ? Math.max(-sx, bayX1 - c.bayW) : -sx;
      bay = nroom('bay', 'aux', bayX0, bayX1, spZ0, spZ1, PASSAGE_H, 'Avionics bay');
    }
    var side = nroom('side', 'passage', spX0, spX1, spZ0, spZ1, PASSAGE_H, 'Passage');
    var ctlX0 = PASSAGE_HW + WALL_T, ctlX1 = ctlX0 + c.ctlW;
    var cross = nroom('cross', 'cross', ps.x0, Math.max(spX1, ctlX1), cz0, cz1, PASSAGE_H, 'Cross passage');
    var ctl = nroom('ctl', 'reactorctl', ctlX0, ctlX1, c.p1 - BLOCK_CTL, c.p1, ENGINE_H, 'Reactor control');
    var rxr = nroom('reactor', 'reactor', ctlX0, ctlX1, ctl.z0 - WALL_T - BLOCK_RL, ctl.z0 - WALL_T, ENGINE_H, 'Reactor');
    /* The bridge door: through the bridge's side at its forward end (A,
     * aft of a raised cockpit's stair), or through its aft wall (B). */
    if (V === 'A') {
      ndoor('bridge', deck, side, 'x', [sx, spX0], (c.stairFoot !== null ? c.stairFoot : deck.z1) - BLOCK_LANDING / 2, { label: 'Bridge door' });
    } else {
      ndoor('bridge', side, deck, 'z', [side.z1, deck.z0], (spX0 + spX1) / 2, { label: 'Bridge door' });
      ndoor('bk-bay', bay, side, 'x', [bay.x1, spX0], (spZ0 + spZ1) / 2, { label: 'Avionics bay door' });
    }
    ndoor('bk-side', cross, side, 'z', [cz1, spZ0], (spX0 + spX1) / 2, { arch: true, label: '' });
    ndoor('bk-aft', ps, cross, 'z', [ps.z1, cz0], 0, { arch: true, label: '' });
    ndoor('bk-ctl', ctl, cross, 'z', [ctl.z1, cz0], ctlX0 + 0.65, { label: 'Reactor control door' });
    var rdX = ctlX1 - 0.6;
    ndoor('bk-reactor', rxr, ctl, 'z', [rxr.z1, ctl.z0], rdX, { fit: 'X', reactorDoor: true, label: 'Reactor door  (X)' });
    /* The reactor: lying down on the Cutter, as the Navy's are, the rods in
     * from the front; standing on the rest, the rods from the top. The
     * glass inboard of the reactor door, the panel under it. */
    var military = !!BLOCK_MILITARY[c.hullId], axis = military ? 'h' : 'v';
    var wx0 = ctlX0 + 0.25, wx1 = rdX - DOOR_HW - 0.2;
    var cr = Math.min(0.4, BLOCK_RL * 0.08), clen = axis === 'h' ? Math.min(2.4, (wx1 - wx0) * 0.6) : Math.min(2.0, ENGINE_H * 0.6);
    var cxr = Math.max((wx0 + wx1) / 2, ctlX0 + (axis === 'h' ? clen / 2 : cr) + 0.55);
    var spec = {
      id: 'reactor-0', room: rxr.id, control: ctl.id, axis: axis, military: military,
      core: { x: cxr, y: c.floor + 1.2, z: (rxr.z0 + rxr.z1) / 2, r: cr, len: clen }, jacket: 1.2,
      rods: axis === 'h' ? { face: 'fwd', n: 5 } : { face: 'top', n: 5 },
      window: { z: (rxr.z1 + ctl.z0) / 2, x0: wx0, x1: wx1, y0: c.floor + 0.7, y1: c.floor + Math.min(ENGINE_H - 0.3, 2.3), faces: 'fwd' }
    };
    /* The tank is in the way: it stands against the bulkhead, across the
     * window and the core, back past the core by her jacket (reactorTank). */
    var hx = axis === 'h' ? clen / 2 : cr, hz = cr;
    var tkx0 = Math.max(rxr.x0 + 0.02, Math.min(wx0 - 0.15, cxr - hx - 0.45)), tkx1 = Math.min(rxr.x1 - 0.02, Math.max(wx1 + 0.15, cxr + hx + 0.45));
    var tkz0 = Math.max(rxr.z0 + 0.3, Math.min(spec.core.z - hz - spec.jacket, rxr.z1 - 1.2));
    items.push({ kind: 'core', x: cxr, z: spec.core.z, label: '', silent: true, counter: [tkx0, tkz0, tkx1, rxr.z1] });
    /* The panel under the glass: the reactor's controls and the drive's,
     * worked by whoever has the engineering watch. */
    items.push({ kind: 'engine', x: cxr, z: ctl.z0 + 0.3, yaw: Math.PI, label: 'Reactor and drive control  \u2014  the glass',
                 counter: [wx0, ctl.z0, wx1, ctl.z0 + 0.45] });
    return { reactors: [spec], side: side, cross: cross, bay: bay, ctl: ctl, reactor: rxr };
  }
  /* THE REACTOR BLOCK (Astra, 2026-11-23, her sketch): grow the hulls, put
   * the reactor in a space laid out as in the sketch, and split the reactor
   * room in two so the crew can operate panels in the room for controlling
   * the reactor. The L hulls'
   * one deck, laid out as she drew it: a side passage down the starboard
   * side to the bridge, a cross passage aft of the bridge's solid aft wall,
   * the passage on aft to the hold; the reactor's compartment off the cross
   * passage to starboard (control forward, the reactor aft of the glass),
   * the airlock and then the bunks to port. Asked whether the block by the
   * side passage is the bridge itself or a wall with the bridge forward of
   * it, she said "have both layouts available": variant A, the block IS the
   * bridge and you come into it through its side at the forward end;
   * variant B, the bridge is further forward, the block is an avionics bay,
   * and the side passage runs on to the bridge's aft door. Which one a ship
   * has is her own seed's (planned by `opts.key`), so a ship is always the
   * same ship. No engine room or medbay of their own: the reactor's control
   * room is where the drive is run from, and the medical cabinet is in the
   * bunks room. */
  var BLOCK_HULLS = { peregrine: 1, cutter: 1, longhaul: 1, tanker: 1 };
  var BLOCK_MILITARY = { cutter: 1 };
  var BLOCK_MIN_W = { engine: 2.4, blockSide: 1.0, blockBay: 1.0 };
  var BLOCK_LANDING = 1.3, BLOCK_SIDE = 1.3, BLOCK_CROSS = 1.3, BLOCK_BAY = 2.6, BLOCK_RW = 3.0, BLOCK_CTL = 2.8, BLOCK_RL = 3.6;
  function blockVariant(opts) {
    if (opts.blockVariant === 'A' || opts.blockVariant === 'B') return opts.blockVariant;
    return hash('block|' + (opts.key || opts.hullId || '')) % 2 ? 'A' : 'B';
  }
  function stackFlat(c) {
    var N = global.NavalDeck, out = c.out, opts = c.opts, rooms = c.rooms, doors = c.doors, items = c.items;
    var h = 3.0, flatY = c.deckY.flat, stubY = flatY + N.SLAB + h;
    var z1 = c.carZ[0] - WALL_T, z0 = z1 - 14, hw = 2.6;
    var nd = N.layout(opts.hullId, { libId: opts.libId, mainY: stubY, z0: z0, z1: z1, hw: hw, key: opts.key,
                                     trunkAt: { aux: [0.4, z0 + 2] } });
    if (!nd) return null;
    var deckY = {}, k;
    for (k in c.deckY) deckY[k] = c.deckY[k];
    deckY.flat = nd.decks.filter(function (d) { return d.id === 'flat'; })[0].y;
    var navy = nd.style === 'navy', mine = {};
    nd.rooms.forEach(function (r) {
      if (r.kind === 'stub') return;
      var m = { id: 'nv-' + r.id, kind: 'naval', sub: r.kind, x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1, y0: 0, y1: r.y1 - r.y0,
                label: r.label + (navy ? '   ' + r.comp : ''), deck: 'flat', comp: r.comp };
      rooms.push(m); mine[r.id] = m;
    });
    nd.links.forEach(function (l) {
      var a = mine[l.a], b = mine[l.b];
      if (!a || !b) return;
      var A = a.z1 <= b.z0 + 1e-6 ? a : b, F = A === a ? b : a;
      var xc = Math.max(Math.max(a.x0, b.x0) + DOOR_HW + 0.05, Math.min(Math.min(a.x1, b.x1) - DOOR_HW - 0.05, l.x));
      doors.push({ id: 'nv-' + l.id, a: a.id, b: b.id, axis: 'z', at: (A.z1 + F.z0) / 2, w: DOOR_HW * 2, h: DOOR_H, xc: xc,
                   x0: xc - DOOR_HW, x1: xc + DOOR_HW, z0: A.z1 - 0.8, z1: F.z0 + 0.8, wall: [A.z1, F.z0],
                   slide: true, open: 0, shut: true, deck: 'flat', naval: true, fit: l.fit || null,
                   label: l.reactorDoor ? 'Reactor door  (X)' : 'Watertight door' + (l.fit ? '  (' + l.fit + ')' : '') });
    });
    /* The lift's landing: into her forward room, reactor control. */
    var fwd = rooms.filter(function (r) { return r.deck === 'flat' && r.kind === 'naval'; })
                   .sort(function (p1, p2) { return p2.z1 - p1.z1; })[0];
    if (fwd) doors.push({ id: 'lift-flat', a: 'lift-flat', b: fwd.id, axis: 'z', at: c.carZ[0], w: DOOR_HW * 2, h: DOOR_H,
                          x0: -DOOR_HW, x1: DOOR_HW, z0: fwd.z1 - 0.8, z1: c.carZ[0] + 0.8, wall: [fwd.z1, c.carZ[0]],
                          slide: true, open: 0, shut: true, label: 'Lift', deck: 'flat', lift: true, navalFrame: true });
    nd.reactors.forEach(function (rx) {
      var ctl = mine[rx.control];
      if (!ctl) return;
      /* By the glass, not in the door (flatten, 2026-12-11). */
      var wc = rx.window ? (rx.window.x0 + rx.window.x1) / 2 : (ctl.x0 + ctl.x1) / 2;
      var cxm = Math.max(ctl.x0 + 0.9, Math.min(ctl.x1 - 0.9, wc));
      items.push({ kind: 'reactorctl', x: cxm, z: ctl.z0 + 0.6, deck: 'flat', label: 'Reactor control  —  the glass',
                   counter: [cxm - 0.9, ctl.z0, cxm + 0.9, ctl.z0 + 0.45] });
      var rrm = mine[rx.room];
      if (rrm && rx.window) {
        var tf = tankFoot(rrm, rx);
        items.push({ kind: 'core', x: (tf.x0 + tf.x1) / 2, z: (tf.z0 + tf.zb) / 2, deck: 'flat', label: '', silent: true,
                     counter: [tf.x0, tf.z0, tf.x1, tf.zb] });
      }
    });
    /* HER ESCAPE TRUNK (2026-12-23). Asked whether her reactor deck should
     * have a second way out than the lift, Astra: "Add escape trunk". Down,
     * not up: over the reactor deck is nothing but the cockpit pod, forward
     * of the car, and under its auxiliary machinery's aft end is OPS. So the
     * trunk drops from there into OPS, to starboard of OPS's walkway,
     * clear of its drive trunks and a body's length aft of its door; both
     * ends are its items, as the old trunk up to her tram deck's were, and
     * the hatch, signs and lamps come with them (cueGates). */
    var aux = rooms.filter(function (r) { return r.deck === 'flat' && r.sub === 'aux'; })[0];
    var ops = rooms.filter(function (r) { return r.kind === 'engine' && r.ops; })[0];
    if (aux && ops) {
      var za = Math.max(aux.z0, ops.z0) + 0.9, zb = Math.min(aux.z1, ops.z1) - 1.5;
      if (zb > za) {
        var tz = (za + zb) / 2, tx = Math.min(1.0, ops.x1 - 1.2 - TRUNK_HW - 0.1, aux.x1 - TRUNK_HW - 0.3);
        var tdy = deckY.flat - deckY.crew, tName = function (d) { return STACK_NAME[d]; };
        [['crew', 'flat', true], ['flat', 'crew', false]].forEach(function (e) {
          items.push({ kind: 'climb', x: tx, z: tz, deck: e[0], to: e[1], tx: tx, tz: tz, up: e[2], dy: e[2] ? tdy : -tdy,
                       link: 'escape', via: 'trunk', fit: navy ? 'Z' : null, rule: null, side: 0, aim: true,
                       label: (e[2] ? '▲  Escape trunk up to ' : '▼  Escape trunk down to ') + tName(e[1]) });
        });
      }
    }
    doors.forEach(function (d) { if (d.deck === 'flat') d.yOff = deckY.flat - c.geom.floorY; });
    var deckAll = Object.keys(deckY).sort(function (p1, p2) { return deckY[p2] - deckY[p1]; });
    var deckName = {};
    for (k in STACK_NAME) deckName[k] = STACK_NAME[k];
    return {
      deckY: deckY, deckAll: deckAll, deckName: deckName,
      naval: { style: nd.style, cx: 0, hw: hw, flat: true, layout: nd, misfit: [], narrowed: [], dropped: [], lowered: [],
               reactors: nd.reactors.map(function (r) { var o = {}; for (var q in r) o[q] = r[q]; o.room = 'nv-' + r.room; o.control = 'nv-' + r.control; return o; }) }
    };
  }
  function flatten(c) {
    var N = global.NavalDeck, out = c.out, opts = c.opts, rooms = c.rooms, doors = c.doors, items = c.items;
    var hullId = opts.hullId, under = c.decked ? 'junction' : 'main';
    var stubY = c.decked ? c.deckY.junction : out.floorY;
    /* HER REACTOR UNDER THE COCKPIT (STACK, 2026-12-23): not under a deck
     * of hers but at deck 1, on the lift - its forward room against the
     * car, at the height the stack gives it. No stair or trunk up to
     * anything: the lift is the way in, and her escape trunk down into OPS
     * the way out if the lift is lost (stackFlat). */
    if (c.stack) return stackFlat(c);
    if (stubY === undefined) return null;
    var up = rooms.filter(function (r) { return r.deck === under && r.walk !== false && r.kind !== 'cockpit'; });
    var pas = c.decked ? up.filter(function (r) { return r.id === 'platform-aft'; })[0] : up.filter(function (r) { return r.kind === 'passage'; })[0];
    var hold = c.decked ? up.filter(function (r) { return r.kind === 'engine'; })[0] : (up.filter(function (r) { return r.kind === 'cargo'; })[0] || pas);
    if (!pas || !hold) return null;
    var h = 3.0, flatY = stubY - N.SLAB - h;
    /* The ladders' heads in the passage's aft end (on the platform), one
     * a little forward of the other; their feet in reactor control. They
     * are gone (2026-12-11, navaldeck.js ONE STAIR, IN THE AUXILIARY ROOM:
     * they crowded the reactor glass and its doors), but where they stood
     * still sets the flat's forward end, so her rooms do not move. */
    var headA = Math.min(pas.z1 - 0.4, pas.z0 + (c.decked ? 2.0 : 4.6)), headB = Math.min(pas.z1 - 0.4, pas.z0 + (c.decked ? 2.0 : 3.4));
    var z1 = Math.max(headA, headB) + 0.6, FL = c.decked ? 14 : 12;
    var z0 = z1 - FL, zm = (z0 + z1) / 2;
    var hw = Math.max(2.4, Math.min(3.5, (hold.x1 - hold.x0) / 2 + 0.5));
    var hz = (hold.z0 + hold.z1) / 2;
    var nd = N.layout(hullId, {
      libId: opts.libId, mainY: stubY, z0: z0, z1: z1, hw: hw, key: opts.key,
      /* The reactor's trunk is navaldeck's to place, clear of her tank. */
      trunkAt: { aux: [(hold.x0 + hold.x1) / 2 + 0.4, Math.max(z0 + 0.8, Math.min(zm - 0.8, hz))] }
    });
    if (!nd) return null;
    var deckY = {}, k;
    if (c.deckY) for (k in c.deckY) deckY[k] = c.deckY[k];
    if (!c.decked) deckY.main = out.floorY;
    deckY.flat = nd.decks.filter(function (d) { return d.id === 'flat'; })[0].y;
    var deckName = {};
    if (out.deckName) for (k in out.deckName) deckName[k] = out.deckName[k];
    var navy = nd.style === 'navy';
    deckName.flat = (navy ? '2  ' : '') + 'Engineering flat';
    var ndRoom = {}, mine = {};
    nd.rooms.forEach(function (r) { ndRoom[r.id] = r; });
    nd.rooms.forEach(function (r) {
      if (r.kind === 'stub') return;
      var m = { id: 'nv-' + r.id, kind: 'naval', sub: r.kind, x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1, y0: 0, y1: r.y1 - r.y0,
                label: r.label + (navy ? '   ' + r.comp : ''), deck: 'flat', comp: r.comp };
      rooms.push(m); mine[r.id] = m;
    });
    function roomOver(x, z) {
      var hit = up.filter(function (r) { return x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1; })[0];
      if (hit) return hit;
      var best = null, bd = Infinity;
      up.forEach(function (r) {
        var dx = Math.max(r.x0 - x, 0, x - r.x1), dz = Math.max(r.z0 - z, 0, z - r.z1), d = Math.hypot(dx, dz);
        if (d < bd) { bd = d; best = r; }
      });
      return best;
    }
    function inside(r, x, z) {
      var px2 = Math.min(0.5, (r.x1 - r.x0) / 2 - 0.01), pz2 = Math.min(0.5, (r.z1 - r.z0) / 2 - 0.01);
      return [Math.max(r.x0 + px2, Math.min(r.x1 - px2, x)), Math.max(r.z0 + pz2, Math.min(r.z1 - pz2, z))];
    }
    var VERB = { ladder: 'Ladder', stair: 'Stairs', scuttle: 'Scuttle', trunk: 'Escape trunk' };
    var dName = function (d) { return deckName[d] || DECK_NAME[d] || (d === 'main' ? 'Main deck' : d); };
    nd.links.forEach(function (l) {
      var a = mine[l.a], b = mine[l.b];
      if (a && b) {
        /* The watertight door between her two compartments down here. */
        var A = a.z1 <= b.z0 + 1e-6 ? a : b, F = A === a ? b : a;
        var xc = Math.max(Math.max(a.x0, b.x0) + DOOR_HW + 0.05, Math.min(Math.min(a.x1, b.x1) - DOOR_HW - 0.05, l.x));
        doors.push({ id: 'nv-' + l.id, a: a.id, b: b.id, axis: 'z', at: (A.z1 + F.z0) / 2, w: DOOR_HW * 2, h: DOOR_H, xc: xc,
                     x0: xc - DOOR_HW, x1: xc + DOOR_HW, z0: A.z1 - 0.8, z1: F.z0 + 0.8, wall: [A.z1, F.z0],
                     slide: true, open: 0, shut: true, deck: 'flat', naval: true, fit: l.fit || null,
                     label: l.reactorDoor ? 'Reactor door  (X)' : 'Watertight door' + (l.fit ? '  (' + l.fit + ')' : '') });
        return;
      }
      if (!VERB[l.type]) return;
      var lo = a || b;
      if (!lo) return;
      var topX = l.x, topZ = l.headZ !== undefined ? l.headZ : l.z;
      var hi = roomOver(topX, topZ);
      if (!hi) return;
      var zLo = l.footZ !== undefined ? l.footZ - 0.35 : l.z;
      var pLo = inside(lo, l.x, zLo), pHi = inside(hi, topX, l.headZ !== undefined ? l.headZ + 0.35 : l.z);
      var sx = pLo[0] - l.x, sz = pLo[1] - zLo, dy = stubY - flatY;
      var base = { link: l.id, via: l.type, fit: l.fit || null, rule: l.rule || null, side: l.side || 0, aim: true,
                   foot: [l.x + sx, (l.footZ !== undefined ? l.footZ : l.z) + sz], head: [l.x + sx, (l.headZ !== undefined ? l.headZ : l.z) + sz] };
      pHi = offTheWell(hi, base, l.type, pHi);
      [[pLo, lo, hi, pHi, true], [pHi, hi, lo, pLo, false]].forEach(function (e) {
        var it = { kind: 'climb', x: e[0][0], z: e[0][1], deck: e[1].deck, to: e[2].deck, tx: e[3][0], tz: e[3][1], up: e[4], dy: e[4] ? dy : -dy,
                   label: (e[4] ? '▲  ' : '▼  ') + VERB[l.type] + (e[4] ? ' up to ' : ' down to ') + dName(e[2].deck) };
        for (var q in base) it[q] = base[q];
        items.push(it);
      });
    });
    wellCounters(items, rooms, doors);
    /* Reactor control's panel, by the glass. */
    nd.reactors.forEach(function (rx) {
      var ctl = mine[rx.control];
      if (!ctl) return;
      /* BY THE GLASS, NOT IN THE DOOR (2026-12-11). Astra on the Crawler's
       * flat: "no way to get through the door - there's an invisible wall
       * here". The panel was centred on the control room, x 0 +- 0.9, but
       * on a flat this narrow navaldeck lets the reactor door in just
       * inboard of the tunnel (x 0.54), so the panel's footprint stood
       * across the doorway - unseen, because the panel is drawn under the
       * window, not here. Centred on the window as navalize's rooms
       * already are (and as the reactor block's), kept inside the room,
       * which is the side navaldeck keeps clear of every door. */
      var wc = rx.window ? (rx.window.x0 + rx.window.x1) / 2 : (ctl.x0 + ctl.x1) / 2;
      var cxm = Math.max(ctl.x0 + 0.9, Math.min(ctl.x1 - 0.9, wc));
      items.push({ kind: 'reactorctl', x: cxm, z: ctl.z0 + 0.6, deck: 'flat', label: 'Reactor control  —  the glass',
                   counter: [cxm - 0.9, ctl.z0, cxm + 0.9, ctl.z0 + 0.45] });
      /* Her tank: nobody walks into the water. */
      var rrm = mine[rx.room];
      if (rrm && rx.window) {
        var tf = tankFoot(rrm, rx);
        items.push({ kind: 'core', x: (tf.x0 + tf.x1) / 2, z: (tf.z0 + tf.zb) / 2, deck: 'flat', label: '', silent: true,
                     counter: [tf.x0, tf.z0, tf.x1, tf.zb] });
      }
    });
    doors.forEach(function (d) { if (d.deck === 'flat') d.yOff = deckY.flat - c.geom.floorY; });
    var deckAll = c.decked ? (c.deckAll || []).slice() : ['main'];
    if (c.decked) deckAll = Object.keys(c.deckY);
    deckAll.push('flat');
    deckAll.sort(function (p1, p2) { return deckY[p2] - deckY[p1]; });
    return {
      deckY: deckY, deckAll: deckAll, deckName: deckName,
      naval: { style: nd.style, cx: 0, hw: hw, flat: true, layout: nd, misfit: [], narrowed: [], dropped: [], lowered: [],
               reactors: nd.reactors.map(function (r) { var o = {}; for (var q in r) o[q] = r[q]; o.room = 'nv-' + r.room; o.control = 'nv-' + r.control; return o; }) }
    };
  }

  /* Plain walls round the naval rooms, each cut for its doors, the jambs
   * through the wall's thickness, a light down the ceiling; ladders,
   * scuttles and trunk hatches where their items are; and the reactor's
   * core and its glass lit blue (stage 3 builds the real fittings). */
  var NAVAL_TINT = { engine: 'lockWall', aux: 'lockWall', reactor: 'lockWall', tunnel: 'lockWall', reactorctl: 'console', magazine: 'lockWall',
                     hangar: 'lockWall', platform: 'lockWall', tramway: 'lockWall', passage: 'passWall', cross: 'passWall', lobby: 'passWall', landing: 'passWall' };
  /* The reactor window's glass (gl.js '~h': opacity h/15) and the rod
   * drives' lamps. The glow itself is reactorGlowMesh's. */
  var ROD_LAMP = '!#7dff9a';
  /* Where naval room `r` opens onto the tram (A TRAM PLATFORM OPENS ONTO
   * ITS TRAMWAY), by side: for a platform, the end facing its tramway; for
   * the tramway, BOTH ends, one for each platform (the first cut found one
   * and left the aft end walled). Each { side, x0, x1, top, zFar }: the
   * shared span, its height, and where the other room's wall stands. */
  var MOUTH_GAP = 0.5;
  function tramMouth(p, r) {
    var found = {};
    if (!p.tram || (r.sub !== 'platform' && r.sub !== 'tramway')) return found;
    var others = p.rooms.filter(function (q) {
      return q.kind === 'naval' && q.deck === r.deck && q !== r && (r.sub === 'platform' ? q.sub === 'tramway' : q.sub === 'platform');
    });
    for (var i = 0; i < others.length; i++) {
      var q = others[i], x0 = Math.max(r.x0, q.x0), x1 = Math.min(r.x1, q.x1);
      if (!(x1 - x0 > 0.5)) continue;
      var top = deckFy(p, r.deck) + Math.min(r.y1, q.y1);
      if (Math.abs(r.z0 - q.z1) < MOUTH_GAP) found.z0 = { side: 'z0', x0: x0, x1: x1, top: top, zFar: q.z1 };
      if (Math.abs(r.z1 - q.z0) < MOUTH_GAP) found.z1 = { side: 'z1', x0: x0, x1: x1, top: top, zFar: q.z0 };
    }
    return found;
  }
  function deckFy(p, dk) { return p.deckY && p.deckY[dk] !== undefined ? p.deckY[dk] : p.floorY; }
  /* WHAT A DOOR OPENS ONTO, OVER IT (2026-12-21). Astra, on the Capital:
   * "there are no markings for rooms". A hundred and twenty compartments,
   * and the only way to learn which was which was to walk in and wait for
   * the deck readout. A Navy hull marks every one: so over each naval
   * doorway, on both faces of its bulkhead, a lit plate naming the room on
   * the OTHER side - the one you are about to walk into - and under it
   * that room's compartment number (navaldeck.js: deck-frame-position-use)
   * on a merchant's hull there is no number, only the name. A passageway is
   * not signed: you are never in doubt that you are walking into one, and
   * a plate over every cross-passage door would be a wall of them.
   * Nothing here draws from the rng. */
  var PLACARD_SKIP = { passage: true, cross: true, lobby: true };
  function navalPlacards(m, p) {
    var rooms = p.rooms.filter(function (r) { return r.kind === 'naval' || r.plain; });
    /* What was signed, room ids, for test/shipdeck.test.js. */
    var signed = p.naval ? (p.naval.placards = p.naval.placards || {}) : {};
    function nameOf(r) {
      return String(r.label || '').split(/\s{2,}/)[0].toUpperCase();
    }
    p.doors.forEach(function (d) {
      if (!(d.naval || d.navalFrame) || !d.wall) return;
      var fy = deckFy(p, d.deck), t0 = d.wall[0], t1 = d.wall[1];
      var alongX = d.axis !== 'x', c = alongX ? (d.xc !== undefined ? d.xc : 0) : d.zc;
      var lo = null, hi = null;                    // the room on the low side of the wall, and the high
      rooms.forEach(function (r) {
        if (r.deck !== d.deck) return;
        var a0 = alongX ? r.x0 : r.z0, a1 = alongX ? r.x1 : r.z1;
        if (!(c > a0 && c < a1)) return;
        var near = alongX ? [r.z1, r.z0] : [r.x1, r.x0];
        if (Math.abs(near[0] - t0) < 1e-3) lo = r;
        if (Math.abs(near[1] - t1) < 1e-3) hi = r;
      });
      /* Read from the low side (facing +), it names the high room; and the
       * other way round. */
      [[lo, hi, t0 - 0.012, -1], [hi, lo, t1 + 0.012, 1]].forEach(function (side) {
        var here = side[0], there = side[1];
        if (!here || !there || PLACARD_SKIP[there.sub]) return;
        var name = nameOf(there);
        if (!name) return;
        var ceil = fy + (here.y1 || 2.4), n = alongX ? [0, 0, side[3]] : [side[3], 0, 0];
        var yName = Math.min(ceil - 0.12, fy + DOOR_H + 0.3);
        if (yName - 0.09 < fy + DOOR_H + 0.02) return;   // no room over the door
        var px = Math.min(0.018, 1.6 / Math.max(1, name.length * 4));
        var at = function (y) { return alongX ? [c, y, side[2]] : [side[2], y, c]; };
        plate(m, at(yName), n, name, px);
        signed[there.id] = name;
        if (there.comp && yName - 0.2 > fy + DOOR_H + 0.03) placard(m, at(yName - 0.165), n, there.comp, 0.011, '#9fb4c2');
      });
    });
    /* A ROOM WITH NO DOOR TO SIGN: below her damage-control deck a main
     * bulkhead has no door (navaldeck.js), so her magazines, storerooms
     * and machinery are reached down a ladder or a trunk. Those are named
     * on their own bulkheads, inside, fore and aft, as a compartment is
     * stencilled: what you have climbed down into. Not on a wall the
     * reactor's window is cut in (its room's forward wall, its control's
     * aft one). */
    var winWall = {};
    ((p.naval && p.naval.reactors) || []).forEach(function (rx) {
      if (rx.window) { winWall[rx.room + '|z1'] = true; winWall[rx.control + '|z0'] = true; }
    });
    rooms.forEach(function (r) {
      if (signed[r.id] || PLACARD_SKIP[r.sub] || r.sub === 'tramway') return;
      var name = nameOf(r);
      if (!name) return;
      var fy = deckFy(p, r.deck), ceil = fy + (r.y1 || 2.4), y = Math.min(ceil - 0.35, fy + 2.2);
      var px = Math.min(0.024, (r.x1 - r.x0 - 1) / Math.max(1, name.length * 4));
      if (px < 0.008) return;
      var cx = (r.x0 + r.x1) / 2, any = false;
      [['z1', -1], ['z0', 1]].forEach(function (w) {
        if (winWall[r.id + '|' + w[0]]) return;
        var z = r[w[0]] + w[1] * 0.012, n = [0, 0, w[1]];
        plate(m, [cx, y, z], n, name, px);
        if (r.comp) placard(m, [cx, y - px * 9, z], n, r.comp, px * 0.6, '#9fb4c2');
        any = true;
      });
      if (any) signed[r.id] = name;
    });
  }
  function navalMesh(m, pal, p) {
    var rs = p.rooms.filter(function (r) { return r.kind === 'naval' || r.plain; });
    if (p.naval) p.naval.spill = [];
    rs.forEach(function (r) {
      var fy = deckFy(p, r.deck), h = r.y1, cy = fy + h;
      var wall = pal[NAVAL_TINT[r.sub] || 'wall'] || pal.wall;
      var floor = r.sub === 'passage' || r.sub === 'cross' || r.sub === 'lobby' || r.sub === 'tunnel' ? pal.passFloor : pal.floor;
      if (r.kind !== 'airlock') flatQuad(m, r.x0, r.x1, r.z0, r.z1, fy, floor, 'floor');   // a designed ship's is laid round its well (customdeck.js)
      flatQuad(m, r.x0, r.x1, r.z0, r.z1, cy, pal.ceil, 'ceil');
      /* Each wall, round its doorways. */
      var cuts = { x0: [], x1: [], z0: [], z1: [] };
      p.doors.forEach(function (d) {
        if (d.deck !== r.deck || !d.wall) return;
        if (d.axis === 'x') {
          if (Math.abs(d.wall[0] - r.x1) < 1e-4 && d.zc > r.z0 && d.zc < r.z1) cuts.x1.push({ c: d.zc, hw: d.hw || DOOR_HW });
          if (Math.abs(d.wall[1] - r.x0) < 1e-4 && d.zc > r.z0 && d.zc < r.z1) cuts.x0.push({ c: d.zc, hw: d.hw || DOOR_HW });
        } else {
          var xc = d.xc !== undefined ? d.xc : 0;
          if (Math.abs(d.wall[0] - r.z1) < 1e-4 && xc > r.x0 && xc < r.x1) cuts.z1.push({ c: xc, hw: d.hw || DOOR_HW });
          if (Math.abs(d.wall[1] - r.z0) < 1e-4 && xc > r.x0 && xc < r.x1) cuts.z0.push({ c: xc, hw: d.hw || DOOR_HW });
        }
      });
      /* The reactor's window through the bulkhead between reactor and
       * control: a hole in the reactor's forward wall and in control's aft
       * one (glowMesh is what is seen through it). */
      var windows = { x0: [], x1: [], z0: [], z1: [] };
      ((p.naval && p.naval.reactors) || []).forEach(function (rx) {
        var w = rx.window;
        if (!w) return;
        if (rx.room === r.id) windows.z1.push({ u0: w.x0, u1: w.x1, v0: w.y0, v1: w.y1 });
        if (rx.control === r.id) windows.z0.push({ u0: w.x0, u1: w.x1, v0: w.y0, v1: w.y1 });
        /* And the tunnel's port onto her tank's side. */
        var pt = rx.port;
        if (pt && rx.room === r.id) windows.x1.push({ u0: pt.z0, u1: pt.z1, v0: pt.y0, v1: pt.y1 });
        if (pt && rx.tunnel === r.id) windows.x0.push({ u0: pt.z0, u1: pt.z1, v0: pt.y0, v1: pt.y1 });
      });
      function wallRun(side) {
        var alongX = side === 'z0' || side === 'z1', fixed = r[side], a0 = alongX ? r.x0 : r.z0, a1 = alongX ? r.x1 : r.z1;
        var P = function (u, y) { return alongX ? [u, y, fixed] : [fixed, y, u]; };
        var holes = cuts[side].map(function (cc) { return { u0: cc.c - cc.hw, u1: cc.c + cc.hw, v0: fy, v1: fy + DOOR_H }; })
          .concat(windows[side]);
        wallHoles(m, P, a0, a1, fy, cy, holes, wall);
      }
      /* A TRAM PLATFORM OPENS ONTO ITS TRAMWAY (2026-12-16). Every naval
       * room was walled all round, cut only for doors, and nobody walks
       * from platform to tramway (you ride it), so there was no door: both
       * ends of the tramway were solid, the gate stood in front of a blank
       * wall and the tram waiting behind it could not be seen. Found in
       * Astra's models of the Carrier and the capital ship (tools/export-
       * interior.js). The wall between them is left out wherever the two
       * share it, and the wall's thickness between them is floored, roofed
       * and walled at the sides, as the decked layout's mouth is. */
      var mouths = tramMouth(p, r);
      ['x0', 'x1', 'z0', 'z1'].forEach(function (side) {
        var mouth = mouths[side];
        if (mouth) {
          /* Either side of the opening, where this room is wider than it. */
          var P = function (u, y) { return [u, y, r[side]]; };
          if (mouth.x0 > r.x0 + 1e-4) wallHoles(m, P, r.x0, mouth.x0, fy, cy, [], wall);
          if (mouth.x1 < r.x1 - 1e-4) wallHoles(m, P, mouth.x1, r.x1, fy, cy, [], wall);
          if (mouth.top < cy - 1e-4) wallHoles(m, P, mouth.x0, mouth.x1, mouth.top, cy, [], wall);
          /* The platform fills the gap to the tramway's own end. */
          if (r.sub === 'platform' && Math.abs(mouth.zFar - r[side]) > 1e-4) {
            var za = Math.min(mouth.zFar, r[side]), zb = Math.max(mouth.zFar, r[side]);
            flatQuad(m, mouth.x0, mouth.x1, za, zb, fy, floor, 'floor');
            flatQuad(m, mouth.x0, mouth.x1, za, zb, mouth.top, pal.ceil, 'ceil');
            quad(m, [mouth.x0, fy, za], [mouth.x0, fy, zb], [mouth.x0, mouth.top, zb], [mouth.x0, mouth.top, za], wall);
            quad(m, [mouth.x1, fy, za], [mouth.x1, fy, zb], [mouth.x1, mouth.top, zb], [mouth.x1, mouth.top, za], wall);
          }
          return;
        }
        wallRun(side);
      });
      /* The reactor's light spilling into this room through the window (or
       * a tunnel's port) in its wall (spillOnto). */
      ((p.naval && p.naval.reactors) || []).forEach(function (rx) {
        var viaWin = rx.control === r.id && rx.window, viaPort = rx.tunnel === r.id && rx.port;
        if (!viaWin && !viaPort) return;
        var T = reactorTank(p, rx);
        if (!T) return;
        var S = [T.core.x, T.core.y, T.core.z], e = 0.004, ap, N, skip;
        if (viaWin) {
          var w = rx.window;
          ap = [[w.x0, w.y0, r.z0], [w.x1, w.y0, r.z0], [w.x1, w.y1, r.z0], [w.x0, w.y1, r.z0]]; N = [0, 0, 1]; skip = 'z0';
        } else {
          var q = rx.port;
          ap = [[r.x0, q.y0, q.z0], [r.x0, q.y0, q.z1], [r.x0, q.y1, q.z1], [r.x0, q.y1, q.z0]]; N = [1, 0, 0]; skip = 'x0';
        }
        var surfs = [
          { poly: [[r.x0, fy + e, r.z0], [r.x1, fy + e, r.z0], [r.x1, fy + e, r.z1], [r.x0, fy + e, r.z1]], base: floor },
          { poly: [[r.x0, cy - e, r.z0], [r.x1, cy - e, r.z0], [r.x1, cy - e, r.z1], [r.x0, cy - e, r.z1]], base: pal.ceil }
        ];
        ['x0', 'x1', 'z0', 'z1'].forEach(function (side) {
          if (side === skip) return;
          var alongX = side === 'z0' || side === 'z1', inward = side === 'x0' || side === 'z0' ? e : -e, fixed = r[side] + inward;
          var holes = cuts[side].map(function (cc) { return { u0: cc.c - cc.hw, u1: cc.c + cc.hw, v0: fy, v1: fy + DOOR_H }; }).concat(windows[side]);
          holeRects(alongX ? r.x0 : r.z0, alongX ? r.x1 : r.z1, fy, cy, holes).forEach(function (h) {
            var P = function (u, y) { return alongX ? [u, y, fixed] : [fixed, y, u]; };
            surfs.push({ poly: [P(h.u0, h.v0), P(h.u1, h.v0), P(h.u1, h.v1), P(h.u0, h.v1)], base: wall });
          });
        });
        p.naval.spill = p.naval.spill.concat(spillOnto(S, ap, N, surfs));
      });
      /* A light down the middle, along the room's length. */
      var lx = (r.x0 + r.x1) / 2, lz = (r.z0 + r.z1) / 2, alongZ = (r.z1 - r.z0) >= (r.x1 - r.x0);
      var L2 = Math.max(0.3, (alongZ ? r.z1 - r.z0 : r.x1 - r.x0) / 2 - 0.4);
      if (r.sub !== 'tramway') {
        if (alongZ) lightRun(m, [lx - 0.06, cy - 0.01, lz - L2], [lx + 0.06, cy - 0.01, lz - L2], [lx + 0.06, cy - 0.01, lz + L2], [lx - 0.06, cy - 0.01, lz + L2], pal.light, pal.ceil);
        else lightRun(m, [lx - L2, cy - 0.01, lz - 0.06], [lx + L2, cy - 0.01, lz - 0.06], [lx + L2, cy - 0.01, lz + 0.06], [lx - L2, cy - 0.01, lz + 0.06], pal.light, pal.ceil);
      }
      if (r.sub === 'tramway') {
        /* The rail and its lights strung down the trunk. */
        box(m, lx - 0.08, fy, r.z0, lx + 0.08, fy + 0.12, r.z1, pal.rib);
        for (var tz = r.z0 + 2; tz < r.z1 - 1; tz += 6) quad(m, [lx - 0.3, cy - 0.01, tz - 0.3], [lx + 0.3, cy - 0.01, tz - 0.3], [lx + 0.3, cy - 0.01, tz + 0.3], [lx - 0.3, cy - 0.01, tz + 0.3], pal.light);
      }
    });
    /* The jambs, through the wall between a door's two rooms. */
    /* AND THE LIFT'S LANDINGS ON THESE DECKS (2026-12-18). Astra, riding
     * the deck lift: she could see out into open space. The shaft was
     * drawn round the car on 2026-12-12 and between floors it is shut, but
     * a landing on a naval deck (the Carrier's and the Capital's lower
     * decks, the Meridian's and the Leviathan's) is navalize's door, not a
     * bulkhead's: its landing wall was cut for it and nothing was drawn
     * through the 16 cm from that wall to the car - no sill, no jambs, no
     * head. Stopped there with the doors open, the floor of the doorway
     * was a slot down past the shaft, and its sides two slits, and a ray
     * cast from inside the car went through them into nothing
     * (test/liftshaft.test.js). They are framed here as any naval door
     * is (`navalFrame`); they keep no leaves of their own, as the
     * bulkheads' landings keep none. */
    p.doors.forEach(function (d) {
      if (!(d.naval || d.navalFrame) || !d.wall) return;
      var fy = deckFy(p, d.deck), t0 = d.wall[0], t1 = d.wall[1];
      if (t1 - t0 < 1e-4) return;
      var HW = d.hw || DOOR_HW;                 // a designed ship's can be narrower
      if (d.axis === 'x') {
        [d.zc - HW, d.zc + HW].forEach(function (z) { quad(m, [t0, fy, z], [t1, fy, z], [t1, fy + DOOR_H, z], [t0, fy + DOOR_H, z], pal.jamb); });
        quad(m, [t0, fy + DOOR_H, d.zc - HW], [t1, fy + DOOR_H, d.zc - HW], [t1, fy + DOOR_H, d.zc + HW], [t0, fy + DOOR_H, d.zc + HW], pal.jamb);
        quad(m, [t0, fy + 0.002, d.zc - HW], [t1, fy + 0.002, d.zc - HW], [t1, fy + 0.002, d.zc + HW], [t0, fy + 0.002, d.zc + HW], d.fit === 'Z' ? pal.hazard : pal.passFloor);
      } else {
        /* A lift's landing is on the centreline and carries no xc. */
        var xc = d.xc !== undefined ? d.xc : 0, sill = d.fit === 'Z' || d.navalFrame ? pal.hazard : pal.passFloor;
        [xc - HW, xc + HW].forEach(function (x) { quad(m, [x, fy, t0], [x, fy, t1], [x, fy + DOOR_H, t1], [x, fy + DOOR_H, t0], pal.jamb); });
        quad(m, [xc - HW, fy + DOOR_H, t0], [xc + HW, fy + DOOR_H, t0], [xc + HW, fy + DOOR_H, t1], [xc - HW, fy + DOOR_H, t1], pal.jamb);
        quad(m, [xc - HW, fy + 0.002, t0], [xc + HW, fy + 0.002, t0], [xc + HW, fy + 0.002, t1], [xc - HW, fy + 0.002, t1], sill);
      }
    });
    navalPlacards(m, p);
    /* Ladders, scuttles and trunk hatches, from their items' lower ends. */
    p.items.forEach(function (it) {
      if (it.kind !== 'climb' || !it.up) return;
      var fy = deckFy(p, it.deck), top = fy + (it.dy || 3);
      var r = p.rooms.filter(function (q) { return q.id && q.deck === it.deck && it.x >= q.x0 && it.x <= q.x1 && it.z >= q.z0 && it.z <= q.z1; })[0];
      var ceilY = r ? fy + r.y1 : top;
      if (it.via === 'ladder' || it.via === 'stair') {
        /* Two stringers on the incline, foot aft, head forward, and the
         * treads between them; the hatch's coaming round the head. */
        var x = it.foot[0], z0 = it.foot[1], z1 = it.head[1], hw = it.via === 'stair' ? 0.5 : 0.36;
        [-hw, hw].forEach(function (dx) {
          quad(m, [x + dx - 0.03, fy, z0], [x + dx + 0.03, fy, z0], [x + dx + 0.03, top, z1], [x + dx - 0.03, top, z1], pal.rib);
        });
        var nT = Math.max(4, Math.round((top - fy) / 0.24));
        for (var ti = 1; ti < nT; ti++) {
          var u = ti / nT, ty = fy + (top - fy) * u, tz2 = z0 + (z1 - z0) * u;
          quad(m, [x - hw, ty, tz2 - 0.11], [x + hw, ty, tz2 - 0.11], [x + hw, ty, tz2 + 0.11], [x - hw, ty, tz2 + 0.11], it.fit === 'Z' ? pal.hazard : pal.rib);
        }
        /* An inclined ladder comes up through a hatch reaching aft over its
         * run; a vertical one (navaldeck.js ladder, where no run fits)
         * through one centred on it. */
        /* Through its well (ladderWell): a coaming frame round the
         * opening under the deckhead (it was one solid slab across it, so
         * the ladder ran up into a lid), the opening lined through the
         * deck's thickness, and on the deck above a rail round three sides,
         * open forward - or, for a vertical ladder, on the side its
         * landing is - where you step off. */
        var wl = ladderWell(it), cc = it.fit === 'Z' ? pal.hazard : pal.jamb, F = 0.06;
        box(m, wl.x0 - F, ceilY - 0.06, wl.z0 - F, wl.x0, ceilY, wl.z1 + F, cc);
        box(m, wl.x1, ceilY - 0.06, wl.z0 - F, wl.x1 + F, ceilY, wl.z1 + F, cc);
        box(m, wl.x0, ceilY - 0.06, wl.z0 - F, wl.x1, ceilY, wl.z0, cc);
        box(m, wl.x0, ceilY - 0.06, wl.z1, wl.x1, ceilY, wl.z1 + F, cc);
        if (top - ceilY > 0.01) {
          quad(m, [wl.x0, ceilY, wl.z0], [wl.x0, ceilY, wl.z1], [wl.x0, top, wl.z1], [wl.x0, top, wl.z0], pal.jamb);
          quad(m, [wl.x1, ceilY, wl.z0], [wl.x1, ceilY, wl.z1], [wl.x1, top, wl.z1], [wl.x1, top, wl.z0], pal.jamb);
          quad(m, [wl.x0, ceilY, wl.z0], [wl.x1, ceilY, wl.z0], [wl.x1, top, wl.z0], [wl.x0, top, wl.z0], pal.jamb);
          quad(m, [wl.x0, ceilY, wl.z1], [wl.x1, ceilY, wl.z1], [wl.x1, top, wl.z1], [wl.x0, top, wl.z1], pal.jamb);
        }
        if (it.wellOpen === false) {
          /* Shut above: its cover, flush in the floor, hazard-edged, and
           * from below the cover's underside closing the lined opening. */
          quad(m, [wl.x0, top - 0.004, wl.z0], [wl.x1, top - 0.004, wl.z0], [wl.x1, top - 0.004, wl.z1], [wl.x0, top - 0.004, wl.z1], pal.jamb);
          box(m, wl.x0 - 0.05, top, wl.z0 - 0.05, wl.x1 + 0.05, top + 0.012, wl.z1 + 0.05, pal.hazardDark || pal.jamb);
          box(m, wl.x0 + 0.04, top + 0.012, wl.z0 + 0.04, wl.x1 - 0.04, top + 0.016, wl.z1 - 0.04, cc);
          return;
        }
        var openFwd = !wl.vert || it.tz > wl.head;
        var RH = 1.0, RT = 0.025, rc = pal.hazard;
        var rail = function (ax, az, bx, bz) {
          box(m, Math.min(ax, bx) - RT, top + RH - 0.05, Math.min(az, bz) - RT, Math.max(ax, bx) + RT, top + RH, Math.max(az, bz) + RT, rc);
          box(m, Math.min(ax, bx) - RT * 0.6, top + 0.5, Math.min(az, bz) - RT * 0.6, Math.max(ax, bx) + RT * 0.6, top + 0.53, Math.max(az, bz) + RT * 0.6, pal.rib);
          [[ax, az], [bx, bz]].forEach(function (q) { box(m, q[0] - RT, top, q[1] - RT, q[0] + RT, top + RH, q[1] + RT, pal.rib); });
        };
        rail(wl.x0, wl.z0, wl.x0, wl.z1); rail(wl.x1, wl.z0, wl.x1, wl.z1);
        if (openFwd) rail(wl.x0, wl.z0, wl.x1, wl.z0); else rail(wl.x0, wl.z1, wl.x1, wl.z1);
      } else if (it.via === 'scuttle') {
        var sx = it.x, sz = it.z;
        [-0.2, 0.2].forEach(function (dx) { box(m, sx + dx - 0.02, fy, sz - 0.02, sx + dx + 0.02, ceilY, sz + 0.02, pal.rib); });
        for (var ry = fy + 0.3; ry < ceilY - 0.1; ry += 0.3) box(m, sx - 0.2, ry, sz - 0.015, sx + 0.2, ry + 0.03, sz + 0.015, pal.rib);
        box(m, sx - 0.35, ceilY - 0.05, sz - 0.35, sx + 0.35, ceilY, sz + 0.35, pal.hazardDark);
      } else trunkMesh(m, pal, it, fy, ceilY, top);
    });
    /* THE REACTORS (2026-11-23, "finish the reactor glow"). The water
     * jacket's tank stands against the bulkhead, so the window in it looks
     * straight into the water: control's side sees the core through the
     * glass, lit by its own Cherenkov light (glowMesh, drawn at whatever
     * power she is making). Here, the parts that do not glow: the tank's
     * steel outside, seen in the reactor's room; the window's reveal
     * through the bulkhead and its bolted frame; the glass, faintly
     * tinted; the control rods in the water and their drives. */
    ((p.naval && p.naval.reactors) || []).forEach(function (rx) {
      var T = reactorTank(p, rx);
      if (!T) return;
      var w = rx.window, fy = T.fy, zb = T.zb, zc = T.zc;
      box(m, T.x0, T.y0, T.z0, T.x0 + 0.04, T.y1, zb, pal.bulk);
      if (!rx.port) box(m, T.x1 - 0.04, T.y0, T.z0, T.x1, T.y1, zb, pal.bulk);
      else {
        /* The tunnel's port: the reveal through her wall's thickness, and a
         * bolted frame on the tunnel's side. */
        var pt = rx.port, tr = p.rooms.filter(function (q) { return q.id === rx.tunnel; })[0];
        var xa = T.x1, xt = tr ? tr.x0 : xa + WALL_T, xf = xt + 0.02;
        quad(m, [xa, pt.y0, pt.z0], [xt, pt.y0, pt.z0], [xt, pt.y0, pt.z1], [xa, pt.y0, pt.z1], pal.jamb);
        quad(m, [xa, pt.y1, pt.z0], [xt, pt.y1, pt.z0], [xt, pt.y1, pt.z1], [xa, pt.y1, pt.z1], pal.jamb);
        quad(m, [xa, pt.y0, pt.z0], [xa, pt.y1, pt.z0], [xt, pt.y1, pt.z0], [xt, pt.y0, pt.z0], pal.jamb);
        quad(m, [xa, pt.y0, pt.z1], [xa, pt.y1, pt.z1], [xt, pt.y1, pt.z1], [xt, pt.y0, pt.z1], pal.jamb);
        box(m, xt, pt.y0 - 0.12, pt.z0 - 0.12, xf, pt.y0, pt.z1 + 0.12, pal.jamb);
        box(m, xt, pt.y1, pt.z0 - 0.12, xf, pt.y1 + 0.12, pt.z1 + 0.12, pal.jamb);
        box(m, xt, pt.y0, pt.z0 - 0.12, xf, pt.y1, pt.z0, pal.jamb);
        box(m, xt, pt.y0, pt.z1, xf, pt.y1, pt.z1 + 0.12, pal.jamb);
        for (var pb = 0; pb <= 4; pb++) {
          var bz = pt.z0 - 0.06 + (pt.z1 - pt.z0 + 0.12) * pb / 4;
          [pt.y0 - 0.06, pt.y1 + 0.06].forEach(function (by) { box(m, xf, by - 0.015, bz - 0.015, xf + 0.012, by + 0.015, bz + 0.015, pal.rib); });
        }
      }
      box(m, T.x0, T.y0, T.z0, T.x1, T.y1, T.z0 + 0.04, pal.bulk);
      box(m, T.x0, T.y1 - 0.04, T.z0, T.x1, T.y1, zb, pal.overhead);
      /* THE PIT, dressed (Astra: "the reactor room needs texture, the pit
       * there would have more than flat matte walls around it"). Outside:
       * the tank's stiffening ribs, a flange round her rim, a kick plate in
       * hazard stripes at her foot, and her coolant pipes aft to the
       * bulkhead. Inside, dark against the glow: a ladder down her back
       * wall, and a spent-fuel rack on her floor behind the core. */
      var rrm = p.rooms.filter(function (q) { return q.id === rx.room; })[0];
      var ribs = function (a0, a1, f) { for (var a = a0 + 0.3; a < a1 - 0.15; a += 0.6) f(a); };
      ribs(T.z0, zb, function (z) { box(m, T.x0 - 0.07, T.y0, z - 0.04, T.x0, T.y1 - 0.06, z + 0.04, pal.rib); });
      if (!rx.port) ribs(T.z0, zb, function (z) { box(m, T.x1, T.y0, z - 0.04, T.x1 + 0.07, T.y1 - 0.06, z + 0.04, pal.rib); });
      ribs(T.x0, T.x1, function (x) { box(m, x - 0.04, T.y0, T.z0 - 0.07, x + 0.04, T.y1 - 0.06, T.z0, pal.rib); });
      /* The rim flange. */
      box(m, T.x0 - 0.09, T.y1 - 0.1, T.z0 - 0.09, T.x0, T.y1, zb, pal.jamb);
      if (!rx.port) box(m, T.x1, T.y1 - 0.1, T.z0 - 0.09, T.x1 + 0.09, T.y1, zb, pal.jamb);
      box(m, T.x0 - 0.09, T.y1 - 0.1, T.z0 - 0.09, T.x1 + (rx.port ? 0 : 0.09), T.y1, T.z0, pal.jamb);
      /* The kick plate, striped. */
      var kick = function (a0, a1, P) {
        for (var a = a0, k = 0; a < a1 - 1e-3; a += 0.25, k++) P(a, Math.min(a1, a + 0.25), k % 2 ? pal.hazardDark : pal.hazard);
      };
      kick(T.z0 - 0.08, zb, function (a, b, col) { quad(m, [T.x0 - 0.08, T.y0, a], [T.x0 - 0.08, T.y0, b], [T.x0 - 0.08, T.y0 + 0.14, b], [T.x0 - 0.08, T.y0 + 0.14, a], col); });
      kick(T.x0 - 0.08, T.x1 + (rx.port ? 0 : 0.08), function (a, b, col) { quad(m, [b, T.y0, T.z0 - 0.08], [a, T.y0, T.z0 - 0.08], [a, T.y0 + 0.14, T.z0 - 0.08], [b, T.y0 + 0.14, T.z0 - 0.08], col); });
      if (!rx.port) kick(T.z0 - 0.08, zb, function (a, b, col) { quad(m, [T.x1 + 0.08, T.y0, b], [T.x1 + 0.08, T.y0, a], [T.x1 + 0.08, T.y0 + 0.14, a], [T.x1 + 0.08, T.y0 + 0.14, b], col); });
      /* Her coolant pipes: two, out of her back, aft to the bulkhead. */
      if (rrm && T.z0 - rrm.z0 > 0.2) {
        var pmx = (T.x0 + T.x1) / 2;
        [[pmx - 0.5, fy + 0.7], [pmx + 0.5, fy + 1.3]].forEach(function (pp) {
          box(m, pp[0] - 0.11, pp[1] - 0.11, rrm.z0, pp[0] + 0.11, pp[1] + 0.11, T.z0 - 0.07, pal.console);
          box(m, pp[0] - 0.15, pp[1] - 0.15, T.z0 - 0.12, pp[0] + 0.15, pp[1] + 0.15, T.z0 - 0.07, pal.jamb);
        });
      }
      /* Inside: the ladder, in her back wall's corner. */
      var lx0 = T.x0 + 0.3, lzb = T.z0 + 0.05;
      box(m, lx0, T.y0, lzb, lx0 + 0.04, T.y1 - 0.04, lzb + 0.12, pal.rib);
      box(m, lx0 + 0.42, T.y0, lzb, lx0 + 0.46, T.y1 - 0.04, lzb + 0.12, pal.rib);
      for (var ly = T.y0 + 0.3; ly < T.y1 - 0.1; ly += 0.3) box(m, lx0 + 0.04, ly - 0.015, lzb + 0.08, lx0 + 0.42, ly + 0.015, lzb + 0.11, pal.rib);
      /* And the rack: a grid of square cells on her floor, behind the core
       * (so the glass's view of her is clear), in the corner away from the
       * ladder. */
      var rkz1 = T.core.z - T.core.hz - 0.25, rkz0 = Math.max(T.z0 + 0.1, rkz1 - 0.75);
      var rkx1 = T.x1 - 0.15, rkx0 = Math.max(lx0 + 0.7, rkx1 - 1.0), rkh = Math.min(0.9, (T.y1 - T.y0) * 0.35);
      if (rkz1 - rkz0 > 0.3 && rkx1 - rkx0 > 0.3) {
        for (var gx = rkx0; gx <= rkx1 + 1e-3; gx += (rkx1 - rkx0) / 4) box(m, gx - 0.015, T.y0, rkz0, gx + 0.015, T.y0 + rkh, rkz1, pal.rib);
        for (var gz = rkz0; gz <= rkz1 + 1e-3; gz += (rkz1 - rkz0) / 3) box(m, rkx0, T.y0, gz - 0.015, rkx1, T.y0 + rkh, gz + 0.015, pal.rib);
      }
      /* The window's reveal, through the bulkhead's thickness. */
      if (zc - zb > 1e-4) {
        quad(m, [w.x0, w.y0, zb], [w.x1, w.y0, zb], [w.x1, w.y0, zc], [w.x0, w.y0, zc], pal.jamb);
        quad(m, [w.x0, w.y1, zb], [w.x1, w.y1, zb], [w.x1, w.y1, zc], [w.x0, w.y1, zc], pal.jamb);
        quad(m, [w.x0, w.y0, zb], [w.x0, w.y1, zb], [w.x0, w.y1, zc], [w.x0, w.y0, zc], pal.jamb);
        quad(m, [w.x1, w.y0, zb], [w.x1, w.y1, zb], [w.x1, w.y1, zc], [w.x1, w.y0, zc], pal.jamb);
      }
      /* The frame on control's face, bolted, and the glass a hand's width
       * in: thick, and only faintly blue of itself. */
      var fz = zc + 0.02;
      box(m, w.x0 - 0.14, w.y0 - 0.14, zc, w.x1 + 0.14, w.y0, fz, pal.jamb);
      box(m, w.x0 - 0.14, w.y1, zc, w.x1 + 0.14, w.y1 + 0.14, fz, pal.jamb);
      box(m, w.x0 - 0.14, w.y0, zc, w.x0, w.y1, fz, pal.jamb);
      box(m, w.x1, w.y0, zc, w.x1 + 0.14, w.y1, fz, pal.jamb);
      for (var bi = 0; bi <= 6; bi++) {
        var bx = w.x0 - 0.07 + (w.x1 - w.x0 + 0.14) * bi / 6;
        [w.y0 - 0.07, w.y1 + 0.07].forEach(function (by) { box(m, bx - 0.015, by - 0.015, fz, bx + 0.015, by + 0.015, fz + 0.012, pal.rib); });
      }
      /* No pane drawn: gl.js draws see-through faces by dithering, which
       * greyed the whole view of the water (2026-11-23 probe). The frame
       * and the reveal say it is thick glass. */
      /* The control rods, dark against the glow, in a lattice across the
       * whole face of the core (reactorRods): a row along one edge would
       * leave that side cold and the far side hot, the neutron field badly
       * tilted (Astra, 2026-11-23). Lying down, they come in from the
       * front, each from its drive on a frame hung in the water between
       * the core and the glass; standing, down from drives on the lid. A
       * rod-position panel over the window, a lamp per rod, laid out as
       * the rods are. */
      var R = reactorRods(p, rx, T), c = T.core;
      if (R.face === 'fwd') {
        var zF = c.z + c.hz, zf = zF + Math.min(0.3, (zb - zF) * 0.45), zh = Math.min(zb - 0.03, zf + 0.15);
        var xa = Infinity, xb = -Infinity, ys = {};
        R.at.forEach(function (r) {
          box(m, r.x - 0.025, r.y - 0.025, c.z + c.hz * 0.2, r.x + 0.025, r.y + 0.025, zf, pal.rib);
          box(m, r.x - 0.045, r.y - 0.045, zf, r.x + 0.045, r.y + 0.045, zh, pal.console);
          xa = Math.min(xa, r.x); xb = Math.max(xb, r.x); ys[r.y.toFixed(3)] = r.y;
        });
        /* The frame: a light bar behind each row of drives, and a hanger
         * down from the lid at each end. */
        Object.keys(ys).forEach(function (k) {
          var yy = ys[k] + 0.06;
          box(m, xa - 0.12, yy, zh - 0.04, xb + 0.12, yy + 0.025, zh, pal.rib);
        });
        var yLo = Math.min.apply(null, Object.keys(ys).map(function (k) { return ys[k]; })) + 0.06;
        [xa - 0.12, xb + 0.12].forEach(function (hx) { box(m, hx - 0.02, yLo, zh - 0.04, hx + 0.02, T.y1 - 0.04, zh, pal.rib); });
      } else {
        R.at.forEach(function (r) {
          box(m, r.x - 0.025, c.y + c.hy * 0.3, r.z - 0.025, r.x + 0.025, T.y1 - 0.04, r.z + 0.025, pal.rib);
          box(m, r.x - 0.05, T.y1, r.z - 0.05, r.x + 0.05, Math.min(fy + T.roomH - 0.05, T.y1 + 0.4), r.z + 0.05, pal.console);
        });
      }
      /* The rod-position panel over the window: the lattice in lamps. */
      var pw = R.cols * 0.08 + 0.08, ph = R.rows * 0.08 + 0.08, pcx = (w.x0 + w.x1) / 2, py0 = w.y1 + 0.2;
      /* Reactor control says so (2026-12-12, signage by every control):
       * beside the rod panel, clear of it and of the window's frame - over
       * the frame it was half behind both. */
      var tpx = 0.012, thw = (15 * 4 - 1) * tpx / 2 + tpx * 2;
      plate(m, [Math.min(w.x1 + 0.14 + thw, pcx + pw / 2 + 0.1 + thw), py0 + Math.min(ph, 0.3) / 2, fz + 0.01], [0, 0, 1], 'REACTOR CONTROL', tpx);
      if (py0 + ph < fy + T.roomH - 0.05) {
        box(m, pcx - pw / 2, py0, zc, pcx + pw / 2, py0 + ph, fz + 0.04, pal.console);
        R.at.forEach(function (r) {
          var lx = pcx - pw / 2 + 0.08 + r.i * 0.08, ly = py0 + 0.08 + r.j * 0.08, lz = fz + 0.042;
          quad(m, [lx - 0.025, ly - 0.025, lz], [lx + 0.025, ly - 0.025, lz], [lx + 0.025, ly + 0.025, lz], [lx - 0.025, ly + 0.025, lz], ROD_LAMP);
        });
      }
    });
  }
  /* A flat wall from a0 to a1 along it, y0 to y1 up it, with rectangular
   * holes ({u0, u1, v0, v1}: doors, windows) cut out. Split at every
   * hole's edges along the wall; each strip is walled wherever no hole
   * covers it. */
  /* AN ESCAPE TRUNK YOU CAN SEE (2026-12-11). Astra on the Crawler: a
   * prompt said "escape trunk down to engineering flat" and nothing showed
   * it happening - no trunk, no ladder, no transition. It was a single
   * yellow hatch quad at its lower end, standing loose in the room 0.6 m
   * off any wall (the trunk is placed in a room's free corner, not on a
   * wall), nothing at its top, and the climb (main.js startRide 'climb')
   * carried the eye straight up through bare deck. Now it is the trunk:
   * an open steel cage from the lower floor up through the deckhead to the
   * floor above, rungs up one face, a coaming round its mouth at the lower
   * deckhead and another on the upper deck's floor with its hatch lid
   * stood open. Open, not walled: you stand inside its footprint to use
   * it, and the walk has no collision for a wall here to agree with.
   * Static boxes built with the rest of the deck, nothing per frame.
   * `it` is the lower end's climb item; its other end is (tx, tz), `top`
   * the upper deck's floor, `ceilY` the lower room's deckhead. Where the
   * other end was nudged into a different room (`inside`, on the Meridian
   * and the Leviathan), the shaft still rises at the lower end and the
   * upper hatch is drawn where you come out. */
  var TRUNK_HW = 0.45;
  function trunkMesh(m, pal, it, fy, ceilY, top) {
    var x = it.x, z = it.z, hw = TRUNK_HW, t = 0.04;
    var hz = it.fit === 'Z' ? pal.hazard : pal.rib;
    /* The four corner posts, floor to the floor above. */
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (c) {
      box(m, x + c[0] * hw - t, fy, z + c[1] * hw - t, x + c[0] * hw + t, top, z + c[1] * hw + t, pal.rib);
    });
    /* Rungs across its aft face, every 0.3 m, the full height. */
    for (var ry = fy + 0.3; ry < top - 0.05; ry += 0.3) {
      box(m, x - hw + t, ry, z - hw - 0.02, x + hw - t, ry + 0.035, z - hw + 0.02, hz);
    }
    /* Its mouth in the lower deckhead, and a hazard band at its foot so
     * the cage reads as a way out and not as furniture. */
    function coaming(cx, cz, y, h, col) {
      box(m, cx - hw - 0.08, y, cz - hw - 0.08, cx + hw + 0.08, y + h, cz - hw, col);
      box(m, cx - hw - 0.08, y, cz + hw, cx + hw + 0.08, y + h, cz + hw + 0.08, col);
      box(m, cx - hw - 0.08, y, cz - hw, cx - hw, y + h, cz + hw, col);
      box(m, cx + hw, y, cz - hw, cx + hw + 0.08, y + h, cz + hw, col);
    }
    coaming(x, z, Math.min(ceilY, top) - 0.08, 0.08, pal.jamb);
    coaming(x, z, fy, 0.02, pal.hazard);
    /* The top: a coaming proud of the upper floor where you come out, and
     * its lid hinged up on the aft edge. */
    var ux = it.tx !== undefined ? it.tx : x, uz = it.tz !== undefined ? it.tz : z;
    coaming(ux, uz, top, 0.15, pal.hazard);
    box(m, ux - hw, top + 0.15, uz - hw - 0.08, ux + hw, top + 0.15 + 2 * hw, uz - hw - 0.03, pal.hatch);
  }

  function wallHoles(m, P, a0, a1, y0, y1, holes, col) {
    holeRects(a0, a1, y0, y1, holes).forEach(function (q) {
      quad(m, P(q.u0, q.v0), P(q.u1, q.v0), P(q.u1, q.v1), P(q.u0, q.v1), col);
    });
  }
  /* The solid rectangles of a wall with holes in it (wallHoles), as
   * {u0, u1, v0, v1}: the spill of reactor light lands on these and not
   * in a doorway. */
  function holeRects(a0, a1, y0, y1, holes) {
    var out = [];
    var hs = holes.map(function (h) {
      return { u0: Math.max(a0, h.u0), u1: Math.min(a1, h.u1), v0: Math.max(y0, h.v0), v1: Math.min(y1, h.v1) };
    }).filter(function (h) { return h.u1 > h.u0 + 1e-6 && h.v1 > h.v0 + 1e-6; });
    var cuts = [a0, a1];
    hs.forEach(function (h) { cuts.push(h.u0, h.u1); });
    cuts.sort(function (a, b) { return a - b; });
    for (var i = 0; i + 1 < cuts.length; i++) {
      var ua = cuts[i], ub = cuts[i + 1];
      if (ub - ua < 1e-6) continue;
      var over = hs.filter(function (h) { return h.u0 <= ua + 1e-6 && h.u1 >= ub - 1e-6; })
        .sort(function (a, b) { return a.v0 - b.v0; });
      var at = y0;
      over.forEach(function (h) {
        if (h.v0 > at + 1e-6) out.push({ u0: ua, u1: ub, v0: at, v1: h.v0 });
        at = Math.max(at, h.v1);
      });
      if (y1 > at + 1e-6) out.push({ u0: ua, u1: ub, v0: at, v1: y1 });
    }
    return out;
  }

  /* THE SPILL (2026-11-23). Astra: "the glow should spill out into the
   * hallway in straight lines from where it starts." The core's light goes
   * out through the window (and a tunnel's port) in straight lines, so what
   * it lights in the room beyond is the wedge from the core through the
   * opening's four edges: on the floor, the far and side walls and the
   * ceiling, a patch with straight edges, cut round the doorways. Each
   * patch is kept here as a polygon on its surface (navalMesh finds them,
   * with the surface's own colour); reactorGlowMesh tints it by the
   * reactor's power. Lit like the surface it lies on, not self-lit, so at
   * no power it is that surface exactly and never shows an edge. */
  function clipPoly(poly, n, d) {
    var out = [];
    for (var i = 0; i < poly.length; i++) {
      var a = poly[i], b = poly[(i + 1) % poly.length];
      var da = n[0] * a[0] + n[1] * a[1] + n[2] * a[2] + d, db = n[0] * b[0] + n[1] * b[1] + n[2] * b[2] + d;
      if (da >= 0) out.push(a);
      if ((da >= 0) !== (db >= 0)) {
        var t = da / (da - db);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
      }
    }
    return out;
  }
  function sub3(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function cross3(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function dot3(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  /* The light from S through the opening `ap` (four corners, in order
   * round it, and N, its normal into the room) landing on the room's
   * surfaces: [{ pts, base }]. `surfs`: [{ poly, base }], each a convex
   * polygon on a surface of the room, already off it by a few millimetres. */
  function spillOnto(S, ap, N, surfs) {
    var ac = [0, 1, 2].map(function (k) { return (ap[0][k] + ap[1][k] + ap[2][k] + ap[3][k]) / 4; });
    var planes = [];
    for (var i = 0; i < 4; i++) {
      var n = cross3(sub3(ap[i], S), sub3(ap[(i + 1) % 4], S));
      if (dot3(n, sub3(ac, S)) < 0) n = [-n[0], -n[1], -n[2]];
      planes.push([n, -dot3(n, S)]);
    }
    planes.push([N, -dot3(N, ac) - 0.01]);           // beyond the opening
    var out = [];
    surfs.forEach(function (s) {
      var poly = s.poly;
      for (var j = 0; j < planes.length && poly.length >= 3; j++) poly = clipPoly(poly, planes[j][0], planes[j][1]);
      if (poly.length >= 3) out.push({ pts: poly, base: s.base, ac: ac });
    });
    return out;
  }
  /* Where a reactor's tank, core and window are, in the plan's metres. The
   * tank stands on the reactor room's floor against its forward wall (the
   * bulkhead the window is in), across the window and the core, and back
   * past the core by her water jacket. */
  function reactorTank(p, rx) {
    var rr = p.rooms.filter(function (q) { return q.id === rx.room; })[0];
    if (!rr || !rx.window) return null;
    var ctl = p.rooms.filter(function (q) { return q.id === rx.control; })[0];
    var fy = deckFy(p, rr.deck), c = rx.core, w = rx.window;
    var hx = rx.axis === 'h' ? c.len / 2 : c.r, hy = rx.axis === 'h' ? c.r : c.len / 2, hz = c.r;
    /* Her core stands on a support plate, water under it as round it,
     * centred on the window so the whole of her is in sight over the
     * control panel; never closer than 30 cm to the floor, nor so high
     * her rods' drives would leave the lid no room. */
    var yc = Math.max(fy + hy + 0.3, Math.min((w.y0 + w.y1) / 2, fy + rr.y1 - 0.45 - hy));
    var F = tankFoot(rr, rx), x0 = F.x0, x1 = F.x1, zb = F.zb, z0 = F.z0;
    var y1 = Math.min(fy + rr.y1 - 0.1, Math.max(w.y1, yc + hy) + 0.35);
    return { fy: fy, roomH: rr.y1, x0: x0, x1: x1, y0: fy, y1: y1, z0: z0, zb: zb,
             zc: ctl ? ctl.z0 : w.z + (w.z - zb),
             core: { x: c.x, y: yc, z: Math.min(c.z, zb - hz - 0.5), hx: hx, hy: hy, hz: hz } };
  }

  /* A reactor tank's footprint in her room ({x0, x1, z0, zb}): against the
   * forward bulkhead (zb, the window's), across the window and the core,
   * back past the core by her jacket; to the tunnel's wall where a tunnel's
   * port is in her side. reactorTank draws it; the walk is kept out of it
   * (the 'core' items, navalize and the flat). */
  function tankFoot(rr, rx) {
    var c = rx.core, w = rx.window;
    var hx = rx.axis === 'h' ? c.len / 2 : c.r, hz = c.r;
    var x0 = Math.max(rr.x0 + 0.02, Math.min(w.x0 - 0.15, c.x - hx - 0.45));
    var x1 = rx.port ? rr.x1 : Math.min(rr.x1 - 0.02, Math.max(w.x1 + 0.15, c.x + hx + 0.45));
    var zb = rr.z1, z0 = Math.max(rr.z0 + 0.3, Math.min(c.z - hz - (rx.jacket || 1.2), zb - 1.2));
    return { x0: x0, x1: x1, z0: z0, zb: zb };
  }
  /* Where a reactor's control rods go in: a square lattice about 45 cm
   * apart across the whole face they enter by (lying down, her forward
   * face, x by y; standing, her head, x by z), centred on the core and
   * reaching to within an eighth of her edges, so the rods' pull on the
   * neutrons is even across her. At least 2 by 2, at most 7 by 7.
   * { face, cols, rows, at: [{ i, j, x, y, z }] }. */
  var ROD_PITCH = 0.45;
  function reactorRods(p, rx, T) {
    T = T || reactorTank(p, rx);
    var c = T.core, fwd = rx.rods && rx.rods.face === 'fwd';
    var hu = c.hx, hv = fwd ? c.hy : c.hz;
    var nOf = function (h) { return Math.max(2, Math.min(7, Math.ceil(2 * h * 0.75 / ROD_PITCH - 1e-9) + 1)); };
    var cols = nOf(hu), rows = nOf(hv), at = [];
    for (var j = 0; j < rows; j++) for (var i = 0; i < cols; i++) {
      var u = c.x + (i / (cols - 1) - 0.5) * 2 * hu * 0.75, v = (j / (rows - 1) - 0.5) * 2 * hv * 0.75;
      at.push(fwd ? { i: i, j: j, x: u, y: c.y + v, z: c.z + c.hz }
                  : { i: i, j: j, x: u, y: c.y + c.hy, z: c.z + v });
    }
    return { face: fwd ? 'fwd' : 'top', cols: cols, rows: rows, at: at };
  }

  /* THE GLOW (2026-11-23). The water in a reactor's tank and her core,
   * lit by the core's Cherenkov light at `level` (0 cold, 1 full power):
   * the faces seen through the glass, each split into a fine grid so the
   * light can fall off across it (per-vertex colour, `vcol`, which gl.js
   * draws; the 2D path takes each face's own colour). Brightest at the
   * core, a deep blue by the tank's walls, near black when she is cold.
   * Self-lit throughout: the water's light is its own. One mesh per level,
   * made when first wanted (render.js queueCockpitRoom). */
  var GLOW_COLD = [0.02, 0.05, 0.08], GLOW_BLUE = [0.16, 0.52, 1.0], GLOW_HOT = [0.80, 0.94, 1.0];
  /* How strongly the spill tints what it falls on (before the room's own
   * shading, which darkens it as it does the surface). */
  var SPILL_K = 1.6;
  /* By the square root of her power, as an eye takes light: an afterglow of
   * a few percent is a faint blue, not black. And spread far enough that a
   * Capital's three-metre window is lit water, not grey. */
  function glowColour(level, d) {
    var I = Math.sqrt(level) * (0.3 + 0.7 * Math.exp(-d / 1.4));
    var k = Math.min(1, I * 1.5), hot = Math.max(0, I - 0.55) / 0.45;
    return [0, 1, 2].map(function (i) {
      var c = GLOW_COLD[i] + (GLOW_BLUE[i] - GLOW_COLD[i]) * k;
      return Math.min(1, c + (GLOW_HOT[i] - c) * hot);
    });
  }
  function hex3(c) {
    return '#' + c.map(function (u) { var h = Math.round(Math.max(0, Math.min(1, u)) * 255).toString(16); return h.length < 2 ? '0' + h : h; }).join('');
  }
  function reactorGlowMesh(p, level) {
    var m = mesh();
    m.vcol = [];
    level = Math.max(0, Math.min(1, level || 0));
    ((p.naval && p.naval.reactors) || []).forEach(function (rx) {
      var T = reactorTank(p, rx);
      if (!T) return;
      var c = T.core;
      function dist(q) {
        var dx = Math.max(0, Math.abs(q[0] - c.x) - c.hx), dy = Math.max(0, Math.abs(q[1] - c.y) - c.hy), dz = Math.max(0, Math.abs(q[2] - c.z) - c.hz);
        return Math.sqrt(dx * dx + dy * dy + dz * dz);
      }
      /* A face of the water, a grid of cells about 20 cm across. */
      function sheet(o, U, V, nu, nv, skip) {
        for (var i = 0; i < nu; i++) for (var j = 0; j < nv; j++) {
          var P = function (a, b) { return [o[0] + U[0] * a + V[0] * b, o[1] + U[1] * a + V[1] * b, o[2] + U[2] * a + V[2] * b]; };
          if (skip && skip(P((i + 0.5) / nu, (j + 0.5) / nv))) continue;
          var q = [P(i / nu, j / nv), P((i + 1) / nu, j / nv), P((i + 1) / nu, (j + 1) / nv), P(i / nu, (j + 1) / nv)];
          var cols = q.map(function (v) { return glowColour(level, dist(v)); });
          var mid = [0, 1, 2].map(function (k) { return (cols[0][k] + cols[1][k] + cols[2][k] + cols[3][k]) / 4; });
          var n0 = m.v.length;
          q.forEach(function (v, k) { m.v.push(v); m.vcol.push(cols[k]); });
          m.f.push([n0, n0 + 1, n0 + 2], [n0, n0 + 2, n0 + 3]);
          m.c.push('!' + hex3(mid), '!' + hex3(mid));
        }
      }
      var e = 0.05, x0 = T.x0 + e, x1 = T.x1 - e, y0 = T.y0 + e, y1 = T.y1 - e, z0 = T.z0 + e, z1 = T.zb - 0.005;
      var nx = Math.max(2, Math.ceil((x1 - x0) / 0.2)), ny = Math.max(2, Math.ceil((y1 - y0) / 0.2)), nz = Math.max(2, Math.ceil((z1 - z0) / 0.2));
      sheet([x0, y0, z0], [x1 - x0, 0, 0], [0, y1 - y0, 0], nx, ny);          // the back of the tank
      sheet([x0, y0, z0], [0, 0, z1 - z0], [0, y1 - y0, 0], nz, ny);          // her sides
      /* A flat face of the water across x (ax 'z': a is x) or across z (ax
       * 'x': a is z), b up; with a hole (a window, a port) cut out on its
       * own edges, as up to four sheets round it. */
      function plane(ax, val, a0, a1, b0, b1) {
        if (a1 - a0 < 0.01 || b1 - b0 < 0.01) return;
        var o = ax === 'x' ? [val, b0, a0] : [a0, b0, val], U = ax === 'x' ? [0, 0, a1 - a0] : [a1 - a0, 0, 0];
        sheet(o, U, [0, b1 - b0, 0], Math.max(1, Math.ceil((a1 - a0) / 0.2)), Math.max(1, Math.ceil((b1 - b0) / 0.2)));
      }
      function holed(ax, val, a0, a1, b0, b1, h) {
        if (!h) return plane(ax, val, a0, a1, b0, b1);
        var ha0 = Math.max(a0, h.a0), ha1 = Math.min(a1, h.a1), hb0 = Math.max(b0, h.b0), hb1 = Math.min(b1, h.b1);
        plane(ax, val, a0, ha0, b0, b1); plane(ax, val, ha1, a1, b0, b1);
        plane(ax, val, ha0, ha1, b0, hb0); plane(ax, val, ha0, ha1, hb1, b1);
      }
      /* Her starboard side, open where the tunnel's port looks in; and her
       * front against the bulkhead, open where the window does (from the
       * port, the water reaches the glass, not a dark wall). */
      var pt = rx.port, wn = rx.window;
      holed('x', x1, z0, z1, y0, y1, pt && { a0: pt.z0, a1: pt.z1, b0: pt.y0, b1: pt.y1 });
      holed('z', T.zb - 0.01, x0, x1, y0, y1, { a0: wn.x0, a1: wn.x1, b0: wn.y0, b1: wn.y1 });
      sheet([x0, y0, z0], [x1 - x0, 0, 0], [0, 0, z1 - z0], nx, nz);          // the floor
      sheet([x0, y1, z0], [x1 - x0, 0, 0], [0, 0, z1 - z0], nx, nz);          // and the water's surface
      /* Her liner (Astra: "the pit there would have more than flat matte
       * walls"): stainless plates a metre square, their welds dark lines
       * on the lit steel, on her back, her sides and her floor; not across
       * the window or a port. */
      function seam(a, b, c, d) {
        var n0 = m.v.length, q = [a, b, c, d];
        var cols = q.map(function (v) { return glowColour(level, dist(v)).map(function (u) { return u * 0.45; }); });
        var mid = [0, 1, 2].map(function (k) { return (cols[0][k] + cols[1][k] + cols[2][k] + cols[3][k]) / 4; });
        q.forEach(function (v, k) { m.v.push(v); m.vcol.push(cols[k]); });
        m.f.push([n0, n0 + 1, n0 + 2], [n0, n0 + 2, n0 + 3]);
        m.c.push('!' + hex3(mid), '!' + hex3(mid));
      }
      /* Welds on a face: across it (ax 'x': a along z; 'z': a along x;
       * 'y': a along x, b along z) at whole metres, split round a hole. */
      function welds(ax, val, a0, a1, b0, b1, hole) {
        var W = 0.012, P = function (a, b) {
          return ax === 'x' ? [val, b, a] : ax === 'z' ? [a, b, val] : [a, val, b];
        };
        var runs = function (lo, hi, hlo, hhi, cutIt) {
          return cutIt && hhi > lo && hlo < hi ? [[lo, Math.max(lo, hlo)], [Math.min(hi, hhi), hi]] : [[lo, hi]];
        };
        for (var u = Math.ceil(a0 + 0.3); u < a1 - 0.3; u += 1.0) {
          var inA = hole && u > hole.a0 && u < hole.a1;
          runs(b0, b1, hole ? hole.b0 : 0, hole ? hole.b1 : 0, inA).forEach(function (r2) {
            if (r2[1] - r2[0] > 0.05) seam(P(u - W, r2[0]), P(u + W, r2[0]), P(u + W, r2[1]), P(u - W, r2[1]));
          });
        }
        for (var v = Math.ceil(b0 + 0.3); v < b1 - 0.3; v += 1.0) {
          var inB = hole && v > hole.b0 && v < hole.b1;
          runs(a0, a1, hole ? hole.a0 : 0, hole ? hole.a1 : 0, inB).forEach(function (r2) {
            if (r2[1] - r2[0] > 0.05) seam(P(r2[0], v - W), P(r2[1], v - W), P(r2[1], v + W), P(r2[0], v + W));
          });
        }
      }
      var so = 0.008;
      welds('z', z0 + so, x0, x1, y0, y1, null);                                   // her back
      welds('x', x0 + so, z0, z1, y0, y1, null);                                   // her sides
      welds('x', x1 - so, z0, z1, y0, y1, pt && { a0: pt.z0, a1: pt.z1, b0: pt.y0, b1: pt.y1 });
      welds('y', y0 + so, x0, x1, z0, z1, null);                                   // her floor
      /* The core: white-blue at power, a dull slate when she is cold. */
      var coreCol = '!' + hex3([0, 1, 2].map(function (k) { return 0.22 + (GLOW_HOT[k] + 0.12 - 0.22) * Math.sqrt(level); }));
      var b0 = m.f.length;
      box(m, c.x - c.hx, c.y - c.hy, c.z - c.hz, c.x + c.hx, c.y + c.hy, c.z + c.hz, coreCol);
      var rgbC = coreCol.slice(2).match(/../g).map(function (h) { return parseInt(h, 16) / 255; });
      while (m.vcol.length < m.v.length) m.vcol.push(rgbC);
    });
    /* The spill (spillOnto): each patch its surface's own colour, tinted
     * blue by the reactor's light, strongest by the opening and falling off
     * with the distance from it. Lit as the surface is (no '!'), so at no
     * power it is the surface. */
    (p.naval && p.naval.spill || []).forEach(function (s) {
      var bh = String(s.base).replace(/^[^#]*/, ''), base = [1, 3, 5].map(function (i) { return parseInt(bh.substr(i, 2), 16) / 255; });
      var n0 = m.v.length;
      s.pts.forEach(function (v) {
        var dx = v[0] - s.ac[0], dy = v[1] - s.ac[1], dz = v[2] - s.ac[2], d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        var I = Math.sqrt(level) * SPILL_K / (1 + (d / 2.5) * (d / 2.5));
        m.v.push(v);
        m.vcol.push([0, 1, 2].map(function (k) { return Math.min(1, base[k] + GLOW_BLUE[k] * I); }));
      });
      for (var i = 1; i + 1 < s.pts.length; i++) { m.f.push([n0, n0 + i, n0 + i + 1]); m.c.push(bh); }
    });
    return m;
  }
  /* The leaves of the naval doors, each at its own doorway. */
  function navalLeaves(pal, p, fy0) {
    var lv = {};
    p.doors.forEach(function (d) {
      if (!d.naval || d.arch || !d.wall) return;
      var HW = d.hw || DOOR_HW, mid = (d.wall[0] + d.wall[1]) / 2, out = [];
      [-1, 1].forEach(function (s) {
        var m = mesh();
        if (d.axis === 'x') {
          var z0 = s < 0 ? d.zc - HW : d.zc, z1 = s < 0 ? d.zc : d.zc + HW;
          box(m, mid - LEAF_T / 2, fy0 + 0.005, z0, mid + LEAF_T / 2, fy0 + DOOR_H - 0.01, z1, d.fit === 'Z' ? pal.hazardDark : pal.leaf);
        } else {
          var x0 = s < 0 ? d.xc - HW : d.xc, x1 = s < 0 ? d.xc : d.xc + HW;
          box(m, x0, fy0 + 0.005, mid - LEAF_T / 2, x1, fy0 + DOOR_H - 0.01, mid + LEAF_T / 2, d.fit === 'Z' ? pal.hazardDark : pal.leaf);
        }
        out.push(m);
      });
      lv[d.id] = out;
    });
    return lv;
  }

  /* ONE SPACE, TWO JOBS (FLEET). A ship with a survey instrument and no
   * second space free keeps her science station, and its seat is where the
   * fleet is run from too. Said on the door and on the deck map. The plan
   * itself does not change, so this is a note on it and not another plan. */
  function shareFleet(p) {
    if (!p || p.fleet || !p.science) return p;
    var f = { room: p.science.room, console: p.science.console, shared: true };
    p.science.console.label = 'Science and fleet station';
    var r = roomById(p, p.science.room);
    if (r) r.label = 'Science and fleet';
    p.fleet = f;
    if (p.decks) Object.keys(p.decks).forEach(function (k) { p.decks[k].fleet = f; });
    return p;
  }
  var FIT_MIN_W = { quarters: BUNK_W + 0.9, turret: 1.5, medbay: 2.0, engine: 2.4, airlock: 0 };
  var FIT_MIN_W = { quarters: BUNK_W + 0.9, turret: 1.5, medbay: 2.0, engine: 2.4, airlock: 0,
                    /* The scrubbers' 0.6 m and a 0.8 m console beside them. */
                    lifesupport: 1.7,
                    /* The radio's 0.8 m desk and a hand's width each side
                     * (2026-12-19). Not in FIT_DROP: a ship has one. */
                    radio: 1.1,
                    /* A 1.4 m console and a hand's width each side. */
                    science: 1.7, fleet: 1.7 };
  var FIT_MIN_CARGO_HW = 1.4, FIT_MIN_CARGO_L = 2.6, FIT_MIN_SPINE = 4;
  var FIT_DROP = { fleet: 1, science: 1, turret: 1, engine: 1, medbay: 1, quarters: 1, cargo: 1 };
  var FIT_MARGIN = 0.12;
  function roomInside(fit, r, fy, x0, x1, z0, z1) {
    /* A low room (the S crawlspace) is on the cockpit's floor, `y0` over
     * the deck's: sampled from there, not from a deck it is not on. Every
     * other room is sampled from the deck as it always was. */
    var h = r.y1 || 2.2, ys = [fy + (r.low ? r.y0 || 0 : 0) + 0.1, fy + h - 0.1];
    var sx = Math.max(0.1, Math.min(0.5, x1 - x0 - 0.2)), ok = true;
    for (var x = x0 + 0.1; ok && x <= x1 - 0.1 + 1e-9; x += sx) {
      for (var z = z0 + 0.1; ok && z <= z1 - 0.1 + 1e-9; z += 0.5) {
        for (var i = 0; i < ys.length; i++) if (!fit.inside(x, ys[i], z)) { ok = false; break; }
      }
    }
    return ok;
  }
  function fitRooms(p) {
    var out = [];
    (p.decks ? Object.keys(p.decks).map(function (k) { return p.decks[k]; }) : [p]).forEach(function (dp) {
      /* The naval decks fit themselves (navalize: shrink, then drop). */
      dp.rooms.forEach(function (r) { if (r.kind !== 'cockpit' && (r.kind !== 'naval' || r.blockRoom) && r.walk !== false) out.push({ r: r, fy: dp.floorY }); });
    });
    return out;
  }
  function planFitted(geom, opts) {
    var fit = opts && opts.fit;
    if (!fit || !fit.inside) return plan(geom, opts);
    var o = {};
    for (var k in opts) o[k] = opts[k];
    o.omit = {}; o.roomW = {}; o.roomL = {}; o.roomH = {};
    var p = null, misfit = [];
    for (var pass = 0; pass < 24; pass++) {
      p = plan(geom, o);
      var bad = null;
      fitRooms(p).some(function (e) {
        if (misfit.indexOf(e.r.blockRoom ? e.r.id : e.r.kind) >= 0) return false;
        if (roomInside(fit, e.r, e.fy, e.r.x0, e.r.x1, e.r.z0, e.r.z1)) return false;
        bad = e; return true;
      });
      if (!bad) break;
      var r = bad.r, kind = r.kind, done = false;
      /* THE REACTOR BLOCK (BLOCK_HULLS): its compartment narrower from her
       * outboard side, down to what the glass and the reactor door need;
       * the side passage the same, down to a body's width; the avionics
       * bay from its port side. They are never left out: what is still
       * outside her after that is reported (misfit). */
      if (r.blockRoom) {
        var bk = r.sub === 'reactorctl' || r.sub === 'reactor' ? 'engine' : r.id === 'bk-side' ? 'blockSide' : r.id === 'bk-bay' ? 'blockBay' : null;
        if (bk) {
          var fromX1 = bk !== 'blockBay', w2 = r.x1 - r.x0, bw = 0, minW = BLOCK_MIN_W[bk];
          for (var t2 = w2 - 0.1; t2 >= minW - 1e-9; t2 -= 0.1) {
            var a2 = fromX1 ? r.x0 : r.x1 - t2, b2 = fromX1 ? r.x0 + t2 : r.x1;
            if (roomInside(fit, r, bad.fy, a2 - (fromX1 ? 0 : FIT_MARGIN), b2 + (fromX1 ? FIT_MARGIN : 0), r.z0, r.z1)) { bw = t2; break; }
          }
          if (bw) { o.roomW[bk] = bw; done = true; }
        }
        if (!done) misfit.push(r.id);
        continue;
      }
      /* A side room: as wide as she allows from the passage wall out. */
      if (r.side && FIT_MIN_W[kind] !== undefined) {
        var inb = r.side < 0 ? r.x1 : r.x0, w = r.x1 - r.x0, best = 0;
        for (var tw = w - 0.1; tw >= 0.5; tw -= 0.1) {
          var a = r.side < 0 ? inb - tw : inb, b = r.side < 0 ? inb : inb + tw;
          if (roomInside(fit, r, bad.fy, a - (r.side < 0 ? FIT_MARGIN : 0), b + (r.side > 0 ? FIT_MARGIN : 0), r.z0, r.z1)) { best = tw; break; }
        }
        var need = kind === 'airlock' ? (p.ramp ? (p.ramp.x1 - p.ramp.x0) + 0.3 : 1.8) : FIT_MIN_W[kind];
        if (best >= need) { o.roomW[kind] = best; done = true; }
        /* The airlock cannot be left out: a narrower ramp in it instead,
         * down to one a body still walks down comfortably. */
        else if (kind === 'airlock' && best > 0 && (best - 0.3) / 2 >= 0.55 && !(o.rampHW > 0 && o.rampHW <= (best - 0.3) / 2)) {
          o.rampHW = (best - 0.3) / 2; o.roomW.airlock = best; done = true;
        }
      } else if (kind === 'cargo') {
        /* The hold: narrower both sides, then shorter from aft. */
        var hw = (r.x1 - r.x0) / 2, bh = 0;
        for (var th = hw - 0.1; th >= FIT_MIN_CARGO_HW; th -= 0.1) {
          if (roomInside(fit, r, bad.fy, -th - FIT_MARGIN, th + FIT_MARGIN, r.z0, r.z1)) { bh = th; break; }
        }
        if (bh) { o.roomW.cargo = bh; done = true; }
        /* A lower deckhead, down to what two containers stacked need. */
        if (!done) {
          for (var thh = (r.y1 || 2.9) - 0.1; thh >= 2.6 - 1e-9; thh -= 0.1) {
            if (roomInside(fit, { y1: thh }, bad.fy, r.x0, r.x1, r.z0, r.z1)) {
              o.roomH = o.roomH || {}; o.roomH.cargo = thh; done = true; break;
            }
          }
        }
        if (!done) {
          var bl = 0;
          for (var tl = (r.z1 - r.z0) - 0.5; tl >= FIT_MIN_CARGO_L; tl -= 0.5) {
            if (roomInside(fit, r, bad.fy, r.x0, r.x1, r.z1 - tl - FIT_MARGIN, r.z1)) { bl = tl; break; }
          }
          if (bl) { o.roomL.cargo = bl; done = true; }
        }
      } else if (kind === 'engine' || (kind === 'platform' && r.id === 'platform-aft')) {
        /* Down at the junction: the tramway shorter, so engineering comes
         * forward into her. */
        var cur = o.roomL.spine || 999, sp0 = p.tram ? (p.tram.z1 - p.tram.z0) : 0;
        var next = Math.min(cur, sp0) - 4;
        if (sp0 && next >= FIT_MIN_SPINE) { o.roomL.spine = next; done = true; }
      }
      if (!done && FIT_DROP[kind] && !o.omit[kind]) { o.omit[kind] = true; done = true; }
      if (!done) misfit.push(kind);
    }
    p.fitted = { omitted: Object.keys(o.omit), narrowed: o.roomW, shortened: o.roomL, lowered: o.roomH, misfit: misfit };
    /* The reactor block's layout B is longer by the avionics bay: where that
     * would cost her a room (or leave one outside her), she is laid out as
     * A. Never the other way: A is the shorter. */
    if (p.block === 'B' && !opts.noFallback && (p.fitted.omitted.length || p.fitted.misfit.length)) {
      var oa = {};
      for (var ka in opts) oa[ka] = opts[ka];
      oa.blockVariant = 'A'; oa.noFallback = true;
      var pa = planFitted(geom, oa);
      if (pa.fitted.omitted.length + pa.fitted.misfit.length < p.fitted.omitted.length + p.fitted.misfit.length) {
        pa.fitted.blockFrom = 'B';
        return pa;
      }
    }
    return p;
  }

  /* ---- the doors, every frame --------------------------------------------
   * Each sliding door opens while the walker is within reach of it and
   * shuts when they leave; `hold` keeps one open regardless (the bridge door
   * while you are standing up out of the seat, say). Eased on the wall
   * clock. The door is passable once it is most of the way open — a leaf
   * still across half the frame is still in the way. */
  function updateDoors(p, w, dt, hold) {
    hold = hold || {};
    for (var i = 0; i < p.doors.length; i++) {
      var d = p.doors[i];
      /* An arch has nothing to shut. */
      if (d.arch) { d.open = 1; d.shut = false; continue; }
      if (!d.slide) continue;
      /* The middle of the doorway: on a fore-and-aft wall, the middle of
       * its thickness at x = 0; on a side wall, the same across x at its zc. */
      var cx = d.axis === 'x' ? (d.wall[0] + d.wall[1]) / 2 : (d.xc !== undefined ? d.xc : 0);
      var cz = d.axis === 'x' ? d.zc : (d.wall ? (d.wall[0] + d.wall[1]) / 2 : d.at);
      var near = w ? Math.hypot(w.x - cx, w.z - cz) < DOOR_REACH : false;
      /* A sealing door (the airlock's inner one) held by airlock.js stays
       * shut whoever is at it: nobody opens it onto the outside. */
      var want = d.locked ? 0 : (near || hold[d.id]) ? 1 : 0;
      var step = Math.max(0, dt || 0) / DOOR_TIME;
      /* Toward what is wanted, and held there (2026-12-18), as the gates
       * below have been since 2026-12-12. `want > d.open` was false at
       * fully open, so an open door stepped back a notch and forward again
       * every other frame - 1, 0.98, 1, 0.98 on 14/19 ms frames, measured
       * at the Tallyman's inner door while her stair came down to the bay:
       * the leaves shivered in their frame for as long as you stood there,
       * one of the things in Astra's "choppy" ride. */
      d.open = want ? Math.min(1, d.open + step) : Math.max(0, d.open - step);
      d.shut = d.open < 0.85;
    }
    /* The platform gates and trunk hatches (entranceCues): the same slide,
     * the same reach and the same time, but kept out of `doors`, because
     * every reader of those (walk.js, npc.js's paths, navalMesh's wall
     * cuts) takes a door for a way between two rooms, and these are not. */
    var gs = p.gates || [];
    for (var j = 0; j < gs.length; j++) {
      var g = gs[j], at = gateAt(p, g);
      var nearG = w && at ? Math.hypot(w.x - at[0], w.z - at[1]) < DOOR_REACH : false;
      var wantG = (g.locked || gateHeld(p, g)) ? 0 : (nearG || hold[g.id]) ? 1 : 0;
      var stepG = Math.max(0, dt || 0) / DOOR_TIME;
      /* Toward what is wanted, and held there: not `want > open`, which
       * at fully open steps it back a notch every other frame. */
      g.open = wantG ? Math.min(1, g.open + stepG) : Math.max(0, g.open - stepG);
      g.shut = g.open < 0.85;
    }
  }

  /* ---- WAYS INTO ANOTHER SPACE (2026-12-12) --------------------------------
   * Astra, riding the engineering tram: it "needs better signage, little
   * gates that open, and flashing lights so the player can tell they are
   * about to transition from one space to another" - and the escape
   * trunks' ends the same. Each platform's edge was a bare 0.12 m block
   * across the trackway and each trunk a cage with a prompt; nothing said
   * "this is a way out of this room" until the prompt did.
   *
   * So each tram platform and each end of each escape trunk is a CUE: a
   * lettered sign, a gate (a platform's) or a hatch (a trunk's) on the door
   * machinery, opening as you come up to it, and a pair of amber lamps that
   * alternate while you are at it or the ride is under way and burn steady
   * otherwise, red when the tram is out (navaldeck's battery rule). The
   * plan holds what they are; cueMeshes draws them, cueParts says what is
   * showing this frame. The platform's block stays where it was, as the
   * gate's sill: what you stand against does not move.
   *
   * A gate is door-shaped ({ slide, open, shut }, eased by updateDoors) but
   * lives in `plan.gates`, not `plan.doors` - see updateDoors. A tram gate
   * belongs to one platform and stays shut while the tram is not at it. A
   * trunk's hatch is one object for both its ends (`ends`, by deck), so
   * climbing through it from below you come out of an open hatch above. */
  var GATE_HW = 0.6, GATE_H = 1.1;          // the opening's half-width; its height
  var GATE_SILL = 0.06;                     // the gate's line, off the platform's edge
  function entranceCues(items, tram) {
    var cues = [], gates = [];
    if (tram) {
      var tdk = tram.deck || 'junction', tx = tram.x || 0;
      items.forEach(function (it) {
        if (it.kind !== 'tram' || it.deck !== tdk || !it.counter) return;
        /* The item at platform A sends you to b. */
        var end = it.to === 'b' ? 'a' : 'b', c = it.counter, face = end === 'a' ? 1 : -1;
        var edge = end === 'a' ? c[1] : c[3], zg = edge + face * GATE_SILL;
        var g = { id: 'gate-tram-' + end, gate: 'tram', end: end, slide: true, open: 0, shut: true, axis: 'z', at: zg,
                  xc: tx, x0: tx - GATE_HW, x1: tx + GATE_HW, z0: zg - 0.05, z1: zg + 0.05, hw: GATE_HW, h: GATE_H,
                  deck: tdk, endZ: end === 'a' ? tram.a : tram.b, label: 'Platform gate' };
        gates.push(g);
        /* The sign says what the platform's control says (2026-12-16): the
         * naval decks' aft control reads "forward", with no lift at that
         * end, and the sign said "forward to the lift" all the same. */
        var where = String(it.label || '').replace(/^\s*tram\s*[—-]+\s*/i, '');
        cues.push({ id: 'tram-' + end, kind: 'tram', end: end, deck: tdk, x: tx, z: edge, face: face, gate: g.id,
                    sign: 'TRAM  —  ' + (where || (end === 'a' ? 'aft to engineering' : 'forward')) });
      });
    }
    items.forEach(function (it) {
      if (it.kind !== 'climb' || it.via !== 'trunk' || !it.up) return;
      var ends = {};
      ends[it.deck] = [it.x, it.z]; ends[it.to] = [it.tx, it.tz];
      var id = 'hatch-' + it.deck + '-' + it.link;
      var g = { id: id, gate: 'trunk', slide: true, open: 0, shut: true, ends: ends, deck: it.deck, hw: TRUNK_HW,
                link: it.link, label: 'Trunk hatch' };
      gates.push(g);
      cues.push({ id: 'trunk-' + it.deck + '-' + it.link + '-lo', kind: 'trunk', end: 'lo', deck: it.deck, x: it.x, z: it.z,
                  gate: id, link: it.link, sign: 'ESCAPE TRUNK  ▲' });
      cues.push({ id: 'trunk-' + it.deck + '-' + it.link + '-hi', kind: 'trunk', end: 'hi', deck: it.to, x: it.tx, z: it.tz,
                  gate: id, link: it.link, sign: 'ESCAPE TRUNK  ▼' });
    });
    return { cues: cues, gates: gates };
  }
  /* Where a gate is reached from, on the deck `p` is: a tram gate where it
   * stands, a trunk's hatch at whichever of its ends is on this deck. A
   * single-deck flat hull's own deck view carries no deck name (plan()),
   * and its items are 'main'. */
  function gateAt(p, g) {
    if (g.ends) return g.ends[p.deck || 'main'] || null;
    return [g.xc, g.at];
  }
  /* A tram gate is held shut while the tram is anywhere but its platform
   * (main.js sets plan.live.tramZ; before any ride it stands at a). */
  function gateHeld(p, g) {
    if (g.gate !== 'tram') return false;
    var whole = p.ship || p, live = whole.live || {}, t = whole.tram;
    if (!t) return false;
    var tz = live.tramZ !== undefined ? live.tramZ : t.a;
    return Math.abs(tz - g.endZ) > 0.05;
  }
  /* THE TRAM'S STATE, as a lamp reads it. `hull` is her hull as a fraction
   * (hullHp / hullMax), `cond` the ordered condition. Out (`ok` false, with
   * why) where navaldeck says the tram link is not passable: at GQ with
   * the hull under TRAM_BATTERY.outBelow - and under GQ_BELOW she is at GQ
   * whatever was ordered, so in practice a hull under 40 %. Only a tram
   * with a battery (the naval decks') goes out. `at` is the end she stands
   * at, null between them, when she is `moving`.
   * ENFORCED since 2026-12-16: main.js startRide rides what tramPlan
   * (below) says, and tramPlan asks this - so the lamps, the gate and the
   * tram itself all read the one rule. */
  function tramState(p, hull, cond) {
    var whole = (p && p.ship) || p, t = whole && whole.tram;
    if (!t) return null;
    var live = whole.live || {}, tz = live.tramZ !== undefined ? live.tramZ : t.a;
    var at = Math.abs(tz - t.a) <= 0.05 ? 'a' : Math.abs(tz - t.b) <= 0.05 ? 'b' : null;
    var ok = true, why = null, N = global.NavalDeck;
    if (t.battery && N && N.passable && hull !== undefined && hull !== null && isFinite(hull)) {
      ok = N.passable({ type: 'tram', battery: t.battery }, cond || 'normal', null, hull);
      if (!ok) why = 'The tram is out  —  her hull is under ' + Math.round(t.battery.outBelow * 100) + ' % and the battery feed is gone';
    }
    return { ok: ok, why: why, at: at, moving: at === null, z: tz };
  }

  /* WHAT A PRESS OF THE TRAM'S CONTROL DOES (2026-12-16). `to` is the end
   * you are riding to ('a' or 'b': the control at the other one). Returns
   * { ok: false, why } when she is out (tramState), or { ok: true, fetch,
   * ride, battery }: `fetch` is her empty run to your platform when she is
   * not standing at it - before, the ride began at your end wherever she
   * was, and you boarded a tram that was at the other platform - and
   * `ride` is the trip with you aboard. Both in deck z, with durations: on
   * battery (at GQ, which under GQ_BELOW she is by herself) she runs at
   * TRAM_BATTERY.speed, half, as Astra's rule has it; she never did. The
   * two seconds over are the doors and the easing, as before. */
  function tramPlan(p, to, hull, cond) {
    var whole = (p && p.ship) || p, t = whole && whole.tram;
    if (!t) return { ok: false, why: 'no tram here' };
    var st = tramState(p, hull, cond);
    if (!st.ok) return { ok: false, why: st.why };
    var N = global.NavalDeck, toB = to === 'b';
    var battery = !!(t.battery && N && N.condAt && N.condAt(cond, hull) === 'zebra');
    var speed = TRAM_SPEED * (battery ? t.battery.speed : 1);
    var mine = toB ? t.a : t.b, there = toB ? t.b : t.a;
    var fetch = Math.abs(st.z - mine) > 0.05 ? { z0: st.z, z1: mine, dur: Math.abs(st.z - mine) / speed + 1 } : null;
    return { ok: true, battery: battery, fetch: fetch,
             ride: { z0: mine, z1: there, dur: Math.abs(there - mine) / speed + 2 } };
  }

  /* How far a leaf has travelled, in metres, for a door's `open`. Eased,
   * so a leaf starts and stops rather than snapping. */
  function leafTravel(open) {
    var t = Math.max(0, Math.min(1, open || 0));
    return DOOR_HW * t * t * (3 - 2 * t);
  }

  /* ---- mesh building -----------------------------------------------------
   * The renderer's format: { v: [[x,y,z]], f: [[a,b,c]], c: ['#hex' per
   * face] }, '!' for a self-lit face. Faces are double-sided in the shader,
   * so winding does not matter. */
  function mesh() { return { v: [], f: [], c: [] }; }
  function tri(m, a, b, c, col) {
    var n = m.v.length;
    m.v.push(a, b, c);
    m.f.push([n, n + 1, n + 2]);
    m.c.push(col);
  }
  function quad(m, a, b, c, d, col) { tri(m, a, b, c, col); tri(m, a, c, d, col); }
  /* CEILING LIGHTS AS LAMPS, NOT STRIPS (2026-11-09). Astra, from the
   * Talon's airlock in 1.2.0 "Brian": a full-bright strip the length of a
   * room, drawn without shading, reads from one end as a white wedge
   * converging on the far door - the same glitch the station tubes had
   * (walk.js tubeLights) - and through a ramp opening it looked like a
   * slab hanging out of the ceiling. So a long light (over 1.4 m) is laid
   * as a run of separate fittings along the same line: each a lens with a
   * dimmer surround that steps down towards the ceiling's colour. Short
   * lights and anything not lying flat (a bunk's wall lamp) are drawn as
   * they were. */
  function hex6(c) { c = String(c).replace('!', ''); return c.length === 4 ? '#' + c[1] + c[1] + c[2] + c[2] + c[3] + c[3] : c; }
  function mixCol(a, b, t) {
    var A = hex6(a), B = hex6(b), out = '#';
    for (var i = 1; i < 7; i += 2) {
      var v = Math.round(parseInt(A.substr(i, 2), 16) * (1 - t) + parseInt(B.substr(i, 2), 16) * t);
      out += ('0' + Math.max(0, Math.min(255, v)).toString(16)).slice(-2);
    }
    return (String(a).charAt(0) === '!' ? '!' : '') + out;
  }
  function lightRun(m, a, b, c, d, col, ceil) {
    var flat = Math.abs(a[1] - b[1]) < 1e-6 && Math.abs(a[1] - c[1]) < 1e-6 && Math.abs(a[1] - d[1]) < 1e-6;
    var U = [b[0] - a[0], 0, b[2] - a[2]], V = [d[0] - a[0], 0, d[2] - a[2]];
    var lu = Math.hypot(U[0], U[2]), lv = Math.hypot(V[0], V[2]);
    var long = Math.max(lu, lv);
    if (!flat || long < 1.4 || !ceil) { quad(m, a, b, c, d, col); return; }
    var alongU = lu >= lv;
    function P(u, v, dy) { return [a[0] + U[0] * u + V[0] * v, a[1] + dy, a[2] + U[2] * u + V[2] * v]; }
    function rect(s0, s1, w0, w1, dy, cl) {
      // s = along the light, w = across it, both 0..1 of the original quad
      if (alongU) quad(m, P(s0, w0, dy), P(s1, w0, dy), P(s1, w1, dy), P(s0, w1, dy), cl);
      else quad(m, P(w0, s0, dy), P(w1, s0, dy), P(w1, s1, dy), P(w0, s1, dy), cl);
    }
    var n = Math.max(2, Math.round(long / 1.5)), step = 1 / n;
    var lens = Math.min(0.55, (long / n) * 0.45) / long;      // as a fraction of the run
    var rim = Math.min(0.1, (long / n) * 0.1) / long;
    var halo = mixCol(col, ceil, 0.55);
    for (var i = 0; i < n; i++) {
      var mid = step * (i + 0.5);
      rect(mid - lens / 2 - rim, mid + lens / 2 + rim, -0.35, 1.35, 0, halo);
      /* The lens a few millimetres nearer the room than its surround, so
       * the two never fight for the same depth. */
      rect(mid - lens / 2, mid + lens / 2, 0, 1, -0.004, col);
    }
  }
  function fan(m, pts, col) { for (var i = 1; i + 1 < pts.length; i++) tri(m, pts[0], pts[i], pts[i + 1], col); }
  /* An axis-aligned box, all six faces. */
  function box(m, x0, y0, z0, x1, y1, z1, col, top) {
    var p = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
             [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
    quad(m, p[0], p[1], p[2], p[3], col); quad(m, p[4], p[5], p[6], p[7], col);
    quad(m, p[0], p[1], p[5], p[4], col); quad(m, p[3], p[2], p[6], p[7], top || col);
    quad(m, p[0], p[3], p[7], p[4], col); quad(m, p[1], p[2], p[6], p[5], col);
  }

  /* A PILOT'S CHAIR (2026-11-22). Astra: "We want the seat to be
   * visible." It wasn't: the chair was darker than the walls behind it,
   * and in a docked cabin lit only by its instruments it was a hole. So
   * the shell is a lighter grey than any wall, the cushions are the
   * palette's own warm or bright colour (tan in a civil ship, navy blue,
   * the Syndicate's red), and the backrest and headrest are piped with a
   * dim strip of the palette's accent light, which the room's shading
   * leaves alone (`!`) - so its outline reads in the dark. Yours and the
   * co-pilot's twin are the same chair. */
  function pilotChair(m, pal, fy, x) {
    var pipe = pal.seatPipe || pal.trim;
    box(m, x - 0.26, fy, -0.30, x + 0.26, fy + 0.46, 0.14, pal.seat, pal.seatPad);           // the seat
    box(m, x - 0.26, fy + 0.46, -0.40, x + 0.26, fy + 1.26, -0.30, pal.seat);                  // the back
    quad(m, [x - 0.22, fy + 0.55, -0.296], [x + 0.22, fy + 0.55, -0.296], [x + 0.22, fy + 1.20, -0.296], [x - 0.22, fy + 1.20, -0.296], pal.seatPad);
    box(m, x - 0.15, fy + 1.30, -0.38, x + 0.15, fy + 1.52, -0.30, pal.seat, pal.seatPad);    // headrest
    quad(m, [x - 0.13, fy + 1.33, -0.296], [x + 0.13, fy + 1.33, -0.296], [x + 0.13, fy + 1.49, -0.296], [x - 0.13, fy + 1.49, -0.296], pal.seatPad);
    box(m, x - 0.05, fy, -0.10, x + 0.05, fy + 0.30, 0.05, pal.rib);                            // the pedestal
    /* The piping: up both edges of the back, across its top, and over the
     * headrest - on the face toward the dash and on the back, so the chair
     * reads from the seat beside it and from the deck behind it. */
    [-0.296, -0.404].forEach(function (z) {
      [-1, 1].forEach(function (s) {
        var x0 = x + s * 0.235, x1 = x + s * 0.250;
        quad(m, [x0, fy + 0.50, z], [x1, fy + 0.50, z], [x1, fy + 1.24, z], [x0, fy + 1.24, z], pipe);
      });
      quad(m, [x - 0.25, fy + 1.235, z], [x + 0.25, fy + 1.235, z], [x + 0.25, fy + 1.25, z], [x - 0.25, fy + 1.25, z], pipe);
      quad(m, [x - 0.14, fy + 1.505, z + (z < -0.35 ? 0.02 : 0)], [x + 0.14, fy + 1.505, z + (z < -0.35 ? 0.02 : 0)],
              [x + 0.14, fy + 1.515, z + (z < -0.35 ? 0.02 : 0)], [x - 0.14, fy + 1.515, z + (z < -0.35 ? 0.02 : 0)], pipe);
    });
    /* And down the front edge of the cushion, where a hand finds it. */
    quad(m, [x - 0.25, fy + 0.40, 0.144], [x + 0.25, fy + 0.40, 0.144], [x + 0.25, fy + 0.415, 0.144], [x - 0.25, fy + 0.415, 0.144], pipe);
  }

  /* A flat wall with a convex hole in it: the ring between `hole` and the
   * rectangle `rect`, both lying on one plane. `o`, `u`, `v` are the plane's
   * origin and two axes; points are given in that plane's own (s, t).
   *
   * Cut, not walked. For each edge of the hole, its share of the wall is the
   * part of the outline that lies between the two lines from the hole's
   * middle through that edge's ends, and on the far side of the edge. Each
   * share is the outline clipped by three straight lines, so it is convex
   * and fans cleanly; the shares meet along those lines and together are
   * exactly outline minus hole. (A first version walked the two rings round
   * by angle; with a big windscreen touching its own wall's edges it
   * overlapped itself and left gaps.) */
  function frame(m, o, u, v, hole, rect, col) {
    var cx = 0, cy = 0, i;
    for (i = 0; i < hole.length; i++) { cx += hole[i][0]; cy += hole[i][1]; }
    cx /= hole.length; cy /= hole.length;
    var H = ccw(hole), R = ccw(rect);
    function P(st) { return [o[0] + u[0] * st[0] + v[0] * st[1], o[1] + u[1] * st[0] + v[1] * st[1],
                              o[2] + u[2] * st[0] + v[2] * st[1]]; }
    for (i = 0; i < H.length; i++) {
      var a = H[i], b = H[(i + 1) % H.length];
      /* Keep the side where cross(dir, p - from) >= 0. */
      var piece = clip2(R, [cx, cy], [a[0] - cx, a[1] - cy]);                 // anticlockwise of c→a
      piece = clip2(piece, [cx, cy], [cx - b[0], cy - b[1]]);                // clockwise of c→b
      piece = clip2(piece, a, [a[0] - b[0], a[1] - b[1]]);                   // outside a→b
      for (var j = 1; j + 1 < piece.length; j++) tri(m, P(piece[0]), P(piece[j]), P(piece[j + 1]), col);
    }
  }
  function ccw(pts) {
    var s = 0;
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i], q = pts[(i + 1) % pts.length];
      s += p[0] * q[1] - q[0] * p[1];
    }
    return s >= 0 ? pts.slice() : pts.slice().reverse();
  }
  /* A 2D polygon cut by a line through `at` along `dir`, keeping the left. */
  function clip2(poly, at, dir) {
    var out = [];
    function side(p) { return dir[0] * (p[1] - at[1]) - dir[1] * (p[0] - at[0]); }
    for (var i = 0; i < poly.length; i++) {
      var a = poly[i], b = poly[(i + 1) % poly.length];
      var sa = side(a), sb = side(b);
      if (sa >= -1e-12) out.push(a);
      if ((sa >= -1e-12) !== (sb >= -1e-12)) {
        var t = sa / (sa - sb);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
    }
    return out;
  }

  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function add3(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function scl(a, k) { return [a[0] * k, a[1] * k, a[2] * k]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function unit(a) { var l = Math.sqrt(dot(a, a)) || 1; return scl(a, 1 / l); }
  /* A point list on a plane, in that plane's (s, t). */
  function toPlane(pts, o, u, v) {
    return pts.map(function (p) { var d = sub(p, o); return [dot(d, u), dot(d, v)]; });
  }

  /* ---- the meshes --------------------------------------------------------
   * Returns { room, portals, leaves: { bridge: [port, starboard], lock: […] },
   * seat, lampOk, lampNo }. Built once per cockpit key and cached by the
   * caller. */
  var EPS = 0.012;          // how far a wall stands behind the glass in it

  /* `spec` (optional, 2026-11-09): the cockpit spec render.js plans this
   * cockpit by (cockpitSpec), for the screens' mounts - without it, as in
   * a test that has only a plan, there are no screens to hold up. */
  /* The wells being cut while one plan's meshes are built (ladderWell):
   * every floor and ceiling quad laid by flatQuad is cut round them.
   * CUR_DY: what the mesh being built will be moved by to stand where it
   * is - the main deck is built at the cockpit's floor and moved down to
   * its own (dyMain), the decks below it are built in place. */
  var CUR_WELLS = null, CUR_DY = 0;
  function meshes(geom, p, spec) {
    CUR_WELLS = buildWells(p); CUR_DY = 0;
    try { return meshesIn(geom, p, spec); } finally { CUR_WELLS = null; CUR_DY = 0; }
  }
  function buildWells(p) {
    var out = [];
    (p.items || []).forEach(function (it) {
      if (it.kind !== 'climb' || !it.up) return;
      var w = ladderWell(it);
      if (!w) return;
      var fy = deckFy(p, it.deck), r = p.rooms.filter(function (q) { return q.id && q.deck === it.deck && it.x >= q.x0 && it.x <= q.x1 && it.z >= q.z0 && it.z <= q.z1; })[0];
      w.top = fy + (it.dy || 3); w.ceil = r ? fy + r.y1 : w.top; w.open = it.wellOpen !== false;
      out.push(w);
    });
    return out;
  }
  /* A floor (`which` 'floor') or ceiling ('ceil') at height `y`, x0..x1 by
   * z0..z1, cut round any well that opens through it. */
  function flatQuad(m, x0, x1, z0, z1, y, col, which) {
    var hs = [];
    (CUR_WELLS || []).forEach(function (w) {
      if (which === 'floor' && !w.open) return;      // shut above: the cover is floor
      if (Math.abs((which === 'floor' ? w.top : w.ceil) - (y + CUR_DY)) > 0.02) return;
      if (w.x1 <= x0 || w.x0 >= x1 || w.z1 <= z0 || w.z0 >= z1) return;
      hs.push({ u0: w.x0, u1: w.x1, v0: w.z0, v1: w.z1 });
    });
    if (!hs.length) { quad(m, [x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], col); return; }
    wallHoles(m, function (u, v) { return [u, y, v]; }, x0, x1, z0, z1, hs, col);
  }
  function meshesIn(geom, p, spec) {
    var pal = PALETTES[p.palette] || PALETTES.civil;
    var g = geom, k = g.k;
    var room = mesh(), portals = mesh(), seat = mesh();
    var fy = g.floorY, cy = g.ceilY;
    var i;

    /* THE PANES, depth-only. Exactly the polygons the seat view has always
     * cut its windows from. */
    g.windows.forEach(function (w) { fan(portals, w, '#000000'); });

    /* The windscreen's wall: the frame round the main pane, up to the
     * ceiling, and the panels either side of the footwell below the sill. */
    var zf = g.frontZ + EPS;
    frame(room, [0, 0, zf], [1, 0, 0], [0, 1, 0],
          g.main.map(function (q) { return [q[0], q[1]]; }),
          [[-g.hingeX, g.sillY], [g.hingeX, g.sillY], [g.hingeX, cy], [-g.hingeX, cy]], pal.wall);
    quad(room, [-g.hingeX, fy, zf], [-g.footHW, fy, zf], [-g.footHW, g.sillY, zf], [-g.hingeX, g.sillY, zf], pal.wall);
    quad(room, [g.footHW, fy, zf], [g.hingeX, fy, zf], [g.hingeX, g.sillY, zf], [g.footHW, g.sillY, zf], pal.wall);

    /* The quarter-lights' walls, hinge to outer edge, each framing its whole
     * pane; then from the outer edge Q a short wall straight back along the
     * line of sight to the side wall at R — edge-on from the seat, so it
     * hides no glass (see cockpitGeometry). */
    var QX = g.quarterOuter[0], QZ = g.quarterOuter[1];
    [1, -1].forEach(function (side, qi) {
      var hinge = [side * g.hingeX, 0, g.frontZ], outer = [side * QX, 0, QZ];
      var u = unit(sub(outer, hinge)), v = [0, 1, 0];
      var nrm = unit(cross(u, v));
      if (dot(nrm, hinge) < 0) nrm = scl(nrm, -1);
      var o = add3(hinge, scl(nrm, EPS));
      var L = Math.sqrt(dot(sub(outer, hinge), sub(outer, hinge)));
      /* A few centimetres past the pane's outer edge (2026-10-31): the
       * corner where this wall meets the one back to the side wall is a V
       * opening away from the seat, and sight lines just past the pane's
       * edge went out between the two. */
      frame(room, o, u, v, toPlane(g.quarters[qi], hinge, u, v),
            [[0, fy], [L + 0.05, fy], [L + 0.05, cy], [0, cy]], pal.wall);
      var R = [side * g.sideX, 0, g.meetZ];
      /* From the corner of the quarter-light's wall as built - EPS out from
       * the glass and a hair past its end - so the two walls close on each
       * other instead of leaving a crack down the corner (2026-10-31: the
       * taller side windows put a sight line right through it). */
      var Qs = add3(add3(outer, scl(nrm, EPS)), scl(u, EPS));
      /* ...and on out past it a little along its own line (which is the
       * line of sight, so the overlap is seen edge-on): a sight line that
       * lands exactly on the corner meets one wall or the other. */
      Qs = add3(Qs, scl(unit(sub(Qs, R)), 0.03));
      quad(room, [Qs[0], fy, Qs[2]], [R[0], fy, R[2]], [R[0], cy, R[2]], [Qs[0], cy, Qs[2]], pal.wall);
    });

    /* The side walls, each framing its side window — or the part of it aft
     * of R; on a short-nosed hull the side window reaches forward of where
     * the wall turns, and that part of the pane stands just inside the
     * room's edge instead. */
    /* The S crawlspace's hatch (2026-11-09) is low in one of them, aft of
     * its window: that wall is the window's frame from the hatch forward,
     * and plain wall round the hatch aft of that. */
    var dHatch = doorById(p, 'lifesupport');
    if (dHatch && !dHatch.hatch) dHatch = null;
    [-1, 1].forEach(function (side, si) {
      var o = [side * g.sideX, 0, 0], u = [0, 0, 1], v = [0, 1, 0];
      var hole = clipS(toPlane(g.sides[si], o, u, v), g.meetZ - 0.002);
      var zA = g.bulkZ, x = o[0];
      if (dHatch && dHatch.side === side) {
        var h0 = dHatch.z0, h1 = dHatch.z1, hy = fy + (dHatch.h || HATCH_H);
        if (h0 > zA) quad(room, [x, fy, zA], [x, fy, h0], [x, cy, h0], [x, cy, zA], pal.wall);
        quad(room, [x, hy, Math.max(zA, h0)], [x, hy, h1], [x, cy, h1], [x, cy, Math.max(zA, h0)], pal.wall);
        zA = h1;
      }
      var rect = [[zA, fy], [g.meetZ, fy], [g.meetZ, cy], [zA, cy]];
      if (hole.length >= 3) frame(room, o, u, v, hole, rect, pal.wall);
      else quad(room, [o[0], fy, zA], [o[0], fy, g.meetZ], [o[0], cy, g.meetZ], [o[0], cy, zA], pal.wall);
    });

    /* Floor and ceiling over the cockpit's footprint. It bulges out at the
     * quarter-lights, so it is not convex — but every edge of it can be seen
     * from the seat, so a fan from the seat covers it exactly. */
    var foot = [[-g.sideX, g.bulkZ], [g.sideX, g.bulkZ], [g.sideX, g.meetZ], [QX, QZ],
                [g.hingeX, g.frontZ], [-g.hingeX, g.frontZ], [-QX, QZ], [-g.sideX, g.meetZ]];
    for (var fi = 0; fi < foot.length; fi++) {
      var a2 = foot[fi], b2 = foot[(fi + 1) % foot.length];
      tri(room, [0, fy, 0], [a2[0], fy, a2[1]], [b2[0], fy, b2[1]], pal.floor);
    }
    /* THE CEILING, with the roof glass cut through it (2026-10-31): aft of
     * the glass a plain slab; across it, each half of the ship framed
     * round its pane; forward of it, the bulge out to the quarter-lights. */
    if (g.roofs && g.roofs.length === 2) {
      var zs0 = g.roofZ0 - 0.06, zs1 = g.meetZ, co = [0, cy, 0], cu = [1, 0, 0], cv = [0, 0, 1];
      if (zs0 > g.bulkZ + 1e-6) {
        quad(room, [-g.sideX, cy, g.bulkZ], [g.sideX, cy, g.bulkZ], [g.sideX, cy, zs0], [-g.sideX, cy, zs0], pal.ceil);
      } else zs0 = g.bulkZ;
      g.roofs.forEach(function (r) {
        var right = r[0][0] > 0;
        var rect = right ? [[0, zs0], [g.sideX, zs0], [g.sideX, zs1], [0, zs1]]
                         : [[-g.sideX, zs0], [0, zs0], [0, zs1], [-g.sideX, zs1]];
        frame(room, co, cu, cv, r.map(function (p) { return [p[0], p[2]]; }), rect, pal.ceil);
      });
      var fwdC = [[-g.sideX, zs1], [g.sideX, zs1], [QX, QZ], [g.hingeX, g.frontZ], [-g.hingeX, g.frontZ], [-QX, QZ]];
      var cxm = 0, czm = 0;
      fwdC.forEach(function (p) { cxm += p[0] / fwdC.length; czm += p[1] / fwdC.length; });
      for (fi = 0; fi < fwdC.length; fi++) {
        var c2 = fwdC[fi], d2 = fwdC[(fi + 1) % fwdC.length];
        tri(room, [cxm, cy, czm], [c2[0], cy, c2[1]], [d2[0], cy, d2[1]], pal.ceil);
      }
    } else {
      for (fi = 0; fi < foot.length; fi++) {
        var a3 = foot[fi], b3 = foot[(fi + 1) % foot.length];
        tri(room, [0, cy, 0], [a3[0], cy, a3[1]], [b3[0], cy, b3[1]], pal.ceil);
      }
    }
    /* Two light strips down the ceiling, aft of the overhead panel - and
     * aft of the roof glass, which they would otherwise be stuck across. */
    var stripEnd = Math.min(g.overheadZ0, g.roofs ? g.roofZ0 : Infinity) - 0.05;
    if (stripEnd > g.bulkZ + 0.35) {
      [-1, 1].forEach(function (s) {
        var x0 = s * 0.50 * k, x1 = s * 0.56 * k, y = cy - 0.006;
        lightRun(room, [x0, y, g.bulkZ + 0.25], [x1, y, g.bulkZ + 0.25], [x1, y, stripEnd],
             [x0, y, stripEnd], pal.light, pal.ceil);
      });
    }
    /* This ship's frame bars across its panes (cockpitGeometry `bars`), in
     * her livery when the caller says what it is (render.js barColour,
     * 2026-11-01), the room's jamb otherwise. */
    (g.bars || []).forEach(function (b) { quad(room, b[0], b[1], b[2], b[3], p.barColour || pal.jamb || pal.wall); });

    /* THE FOOTWELL under the dash slot, floored with the landing window. */
    var fw = g.floorWin, fo = fw[3], fu = [1, 0, 0];
    var fv = unit(sub(fw[0], fw[3]));                // aft edge to forward edge, along the slope
    fv = unit(sub(fv, scl(fu, dot(fv, fu))));
    var yAt = function (z) { return fo[1] + (z - fo[2]) * (fv[1] / fv[2]); };
    var fz0 = g.dashNearZ, fz1 = g.footZ;
    var fn = unit(cross(fu, fv)); if (fn[1] > 0) fn = scl(fn, -1);
    var fOrig = add3([0, yAt(0), 0], scl(fn, EPS));
    var fHole = toPlane(fw, [0, yAt(0), 0], fu, fv);
    var tOf = function (z) { return (z / fv[2]); };
    frame(room, fOrig, fu, fv, fHole,
          [[-g.footHW, tOf(fz0)], [g.footHW, tOf(fz0)], [g.footHW, tOf(fz1)], [-g.footHW, tOf(fz1)]], pal.floor);
    /* The channel's walls run up to the underside of the desk and then
     * along under the sill, so there is no gap between them and the dash
     * for the sky to show through. */
    [-1, 1].forEach(function (s) {
      var x = s * g.footHW, zm = Math.min(g.frontZ, fz1);
      quad(room, [x, yAt(fz0), fz0], [x, yAt(zm), zm], [x, g.sillY - 0.005, zm], [x, g.deskY(fz0) - 0.005, fz0], pal.console);
      if (fz1 > zm + 1e-6) {
        quad(room, [x, yAt(zm), zm], [x, yAt(fz1), fz1], [x, g.sillY - 0.005, fz1], [x, g.sillY - 0.005, zm], pal.console);
      }
    });
    quad(room, [-g.footHW, yAt(fz1), fz1], [g.footHW, yAt(fz1), fz1], [g.footHW, g.sillY, fz1], [-g.footHW, g.sillY, fz1], pal.console);
    quad(room, [-g.footHW, g.sillY - 0.01, g.frontZ], [g.footHW, g.sillY - 0.01, g.frontZ],
         [g.footHW, g.sillY - 0.01, fz1], [-g.footHW, g.sillY - 0.01, fz1], pal.console);

    /* THE DASH: glare shield and desk, both split round the slot, and the
     * console front below the desk with a knee gap into the footwell. */
    g.dashFaces.forEach(function (f) { quad(room, f.pts[0], f.pts[1], f.pts[2], f.pts[3], pal[f.tone] || pal.console); });
    var dn = g.dashNearZ, dy = g.deskY(dn);
    quad(room, [-g.consoleX, fy, dn], [-g.footHW, fy, dn], [-g.footHW, dy, dn], [-g.consoleX, dy, dn], pal.console);
    quad(room, [g.footHW, fy, dn], [g.consoleX, fy, dn], [g.consoleX, dy, dn], [g.footHW, dy, dn], pal.console);

    /* THE SIDE CONSOLES: the sloped top the greebles sit on, the face
     * toward the seat, and both ends. */
    g.consoles.forEach(function (c) {
      var q = c.top;
      quad(room, q[0], q[1], q[2], q[3], pal.console);
      var inA = c.inner[0], inB = c.inner[1];
      quad(room, inA, inB, [inB[0], fy, inB[2]], [inA[0], fy, inA[2]], pal.console);
      [c.end, c.front].forEach(function (en) {
        quad(room, en[0], en[1], [en[1][0], fy, en[1][2]], [en[0][0], fy, en[0][2]], pal.console);
      });
    });

    /* THE OVERHEAD, and its skirts up to the ceiling so it is a box hung
     * from the roof rather than a slab floating in the air. */
    var oh = g.overhead;
    quad(room, oh[0], oh[1], oh[2], oh[3], pal.overhead);
    for (i = 0; i < 4; i++) {
      var a = oh[i], b = oh[(i + 1) % 4];
      quad(room, a, b, [b[0], cy, b[2]], [a[0], cy, a[2]], pal.overhead);
    }

    /* THE BULKHEADS, both faces, each with a door through it and the
     * pockets its leaves slide into between the faces. The passage side is
     * only as wide as the passage; the pockets run behind its own walls. */
    var dB = doorById(p, 'bridge'), dL = doorById(p, 'lock');
    var dH = doorById(p, 'helm'), dQ = doorById(p, 'quarters');
    var deck = roomByKind(p, 'bridgedeck'), qr = roomByKind(p, 'quarters');
    /* Everything from the bridge door aft goes into a mesh of its own that
     * is moved down to its deck at the end: on a decked hull the main deck
     * (below), on a raised cockpit (RAISED) the deck the stair comes down
     * to. Built at the cockpit's floor height like every leaf is. */
    /* A SHIP SOMEBODY DESIGNED (2026-12-28, customdeck.js): the same glass
     * nose, and behind it her own rooms, each drawn where it is. */
    if (p.custom && global.CustomDeck) {
      var fitC = mesh(), helmC = p.items.filter(function (it) { return it.kind === 'seat'; })[0];
      bulkhead(room, pal, fy, dB.wall[1], g.sideX, cy, dB.wall[0], DOOR_HW, fy + DOOR_H, true);
      navalMesh(room, pal, p);
      var lampsC = global.CustomDeck.roomMesh({ mesh: mesh, quad: quad, tri: tri, box: box, plate: plate }, room, pal, p);
      var mountsC = screenMounts(fitC, pal, g, p, spec, dB.wall[1]);
      pilotChair(seat, pal, fy, helmC ? helmC.x : 0);
      return { cues: null, room: room, portals: portals, seat: seat, lampOk: lampsC.lampOk, lampNo: lampsC.lampNo, car: null, tram: null, lampDy: 0, launch: null,
               fittings: fitC.f.length ? fitC : null, kit: kitMesh(pal, p, g, fy, 0), mounts: mountsC, leaves: navalLeaves(pal, p, fy) };
    }
    var shipRoom = room, shipPortals = portals, dyMain = 0, rs = p.raised;
    var crewSeg = null;
    function deckSeg(r) { return crewSeg && r && r.deck === 'crew' ? crewSeg : room; }
    /* A wall of constant z from x0 to x1, a doorway through it at each xc. */
    function zWall(m2, x0, x1, z, y0, y1, xcs, col) {
      var at = x0, dh = y0 + DOOR_H;
      xcs.slice().sort(function (a, b) { return a - b; }).forEach(function (xc) {
        var a = xc - DOOR_HW, b = xc + DOOR_HW;
        if (a > at) quad(m2, [at, y0, z], [a, y0, z], [a, y1, z], [at, y1, z], col);
        if (y1 > dh) quad(m2, [a, dh, z], [b, dh, z], [b, y1, z], [a, y1, z], col);
        at = b;
      });
      if (x1 > at) quad(m2, [at, y0, z], [x1, y0, z], [x1, y1, z], [at, y1, z], col);
    }
    if (p.block && dH && deck) {
      /* THE REACTOR BLOCK'S BRIDGE (BLOCK_HULLS): the helm's bulkhead as
       * ever; a raised cockpit's stair just aft of it, down to the deck; the
       * bridge deck on the deck, its aft wall solid (A) or with the door
       * through it (B), its starboard wall with the door through it (A). */
      bulkhead(room, pal, fy, dH.wall[1], g.sideX, cy, dH.wall[0], g.sideX, cy, true, [pal.bulk, pal.wall]);
      if (rs) {
        stairMesh(room, pal, g, fy, cy, rs);
        if (rs.rise > 0) {
          var ySoff = fy - rs.rise + (cy - fy);
          quad(room, [-g.sideX, ySoff, rs.doorZ], [g.sideX, ySoff, rs.doorZ], [g.sideX, cy, rs.doorZ], [-g.sideX, cy, rs.doorZ], pal.wall);
        }
        dyMain = -rs.rise;
        room = mesh(); portals = mesh();
      }
      var bz1 = rs ? rs.doorZ : deck.z1;
      quad(room, [deck.x0, fy, deck.z0], [deck.x1, fy, deck.z0], [deck.x1, fy, bz1], [deck.x0, fy, bz1], pal.floor);
      quad(room, [deck.x0, cy, deck.z0], [deck.x1, cy, deck.z0], [deck.x1, cy, bz1], [deck.x0, cy, bz1], pal.ceil);
      quad(room, [deck.x0, fy, deck.z0], [deck.x0, fy, bz1], [deck.x0, cy, bz1], [deck.x0, cy, deck.z0], pal.wall);
      if (dB.axis === 'x') wallDoors(room, deck.x1, deck.z0, bz1, fy, cy, [dB.zc], pal.wall);
      else quad(room, [deck.x1, fy, deck.z0], [deck.x1, fy, bz1], [deck.x1, cy, bz1], [deck.x1, cy, deck.z0], pal.wall);
      zWall(room, deck.x0, deck.x1, deck.z0, fy, cy, dB.axis === 'z' ? [dB.xc] : [], pal.bulk);
      [-1, 1].forEach(function (s) {
        var x0 = s * 0.50 * k, x1 = s * 0.56 * k, y = cy - 0.006;
        lightRun(room, [x0, y, deck.z0 + 0.25], [x1, y, deck.z0 + 0.25], [x1, y, bz1 - 0.25], [x0, y, bz1 - 0.25], pal.light, pal.ceil);
      });
      p.stations.forEach(function (st) { if (!st.cockpit) station(room, pal, fy, g.sideX, st); });
    } else if (dH && deck) {
      /* The helm's bulkhead stays where the seat has always had it, rear
       * screens and all, with the doorway open as an arch; the bridge deck
       * is through it, and the sliding door at the deck's aft end. */
      bulkhead(room, pal, fy, dH.wall[1], g.sideX, cy, dH.wall[0], g.sideX, cy, true, [pal.bulk, pal.wall]);
      /* Raised (RAISED): the deck at the helm's height forward of its
       * stair, which runs down aft of it to the bridge door. */
      var dzs = rs ? rs.stepZ : deck.z0;
      boxRoom(room, deck.x0, fy, dzs, deck.x1, cy, deck.z1, pal.wall, pal.floor, pal.ceil, ['z0', 'z1']);
      [-1, 1].forEach(function (s) {
        var x0 = s * 0.50 * k, x1 = s * 0.56 * k, y = cy - 0.006;
        lightRun(room, [x0, y, dzs + 0.25], [x1, y, dzs + 0.25], [x1, y, deck.z1 - 0.25], [x0, y, deck.z1 - 0.25], pal.light, pal.ceil);
      });
      /* A hazard line down the middle of the deck: the way aft. */
      quad(room, [-0.03, fy + 0.004, dzs], [0.03, fy + 0.004, dzs], [0.03, fy + 0.004, deck.z1], [-0.03, fy + 0.004, deck.z1], pal.hazard);
      p.stations.forEach(function (st) { if (!st.cockpit) station(room, pal, fy, g.sideX, st); });
      if (p.tower) towerGlass(room, portals, pal, fy, cy, deck, dB, true, lobbyRadio(p));
      if (rs) {
        var cyS = stairMesh(room, pal, g, fy, cy, rs, dHatch);
        dyMain = -rs.rise;
        room = mesh(); portals = mesh();
        bulkhead(room, pal, fy, dB.wall[1], g.sideX, cyS + rs.rise, dB.wall[0], PASSAGE_HW, fy + PASSAGE_H, true, [pal.wall, pal.passWall]);
      } else {
        bulkhead(room, pal, fy, dB.wall[1], g.sideX, cy, dB.wall[0], p.decks ? LOBBY_HW : PASSAGE_HW, fy + PASSAGE_H, true, [pal.wall, pal.passWall]);
      }
    } else if (rs) {
      /* The stair, in the cockpit's own mesh at its true heights; then the
       * bulkhead at its foot, in the deck's, its cockpit face up to the
       * cockpit's ceiling once it is moved down. */
      var cyS2 = stairMesh(room, pal, g, fy, cy, rs, dHatch);
      dyMain = -rs.rise;
      room = mesh(); portals = mesh();
      bulkhead(room, pal, fy, dB.wall[1], g.sideX, cyS2 + rs.rise, dB.wall[0], PASSAGE_HW, fy + PASSAGE_H, true);
    } else {
      bulkhead(room, pal, fy, dB.wall[1], g.sideX, cy, dB.wall[0], p.decks ? LOBBY_HW : PASSAGE_HW, fy + PASSAGE_H, true);
    }

    /* A DECKED HULL (2026-10-25): the lobby aft of the bridge door and the
     * lift's landing at the bridge; then everything from the passage aft
     * is built as it always was, but into a mesh of its own that is moved
     * down to the main deck at the end. Door leaves are moved there by
     * their door's `yOff` (render.js), so they are built here at the
     * bridge's height like every other leaf. */
    if (p.decks && p.carZ) {
      var lob = roomByKind(p, 'lobby'), dLB = doorById(p, 'lift-bridge');
      /* THE RADIO ROOM (2026-12-19) is off the lobby's port wall: that
       * wall with its doorway through it, and the room behind, here with
       * the rest of the bridge deck and not below with the passage's side
       * rooms, which are all moved down a deck at the end. */
      var rdL = lobbyRadio(p), dRdL = rdL ? doorById(p, 'radio') : null;
      boxRoom(room, lob.x0, fy, lob.z0, lob.x1, fy + PASSAGE_H, lob.z1, pal.passWall, pal.passFloor, pal.ceil,
              rdL && dRdL ? ['z0', 'z1', 'x0'] : ['z0', 'z1']);
      if (rdL && dRdL) {
        wallDoors(room, -LOBBY_HW, lob.z0, lob.z1, fy, fy + PASSAGE_H, [dRdL.zc], pal.passWall);
        sideDoorFrame(room, pal, fy, dRdL.wall[0], dRdL.wall[1], dRdL.zc);
        radioRoomMesh(room, pal, fy, rdL, dRdL, p);
      }
      lightRun(room, [-0.06, fy + PASSAGE_H - 0.01, lob.z0 + 0.3], [0.06, fy + PASSAGE_H - 0.01, lob.z0 + 0.3],
           [0.06, fy + PASSAGE_H - 0.01, lob.z1 - 0.3], [-0.06, fy + PASSAGE_H - 0.01, lob.z1 - 0.3], pal.light, pal.ceil);
      bulkhead(room, pal, fy, dLB.wall[1], LOBBY_HW, fy + PASSAGE_H, dLB.wall[0], CAR_HW, fy + CAR_H, false, [pal.passWall, pal.lockWall]);
      liftSign(room, pal, fy, dLB.wall[1] + 0.006, 1, 'bridge', p);
      if (p.tower) towerGlass(room, portals, pal, fy, fy + PASSAGE_H, lob, null, false, rdL);
      dyMain = p.deckY.main - fy; CUR_DY = dyMain;
      room = mesh(); portals = mesh();
      /* Her crew deck's side rooms (STACK, 2026-12-23) are built with the
       * main deck's, at the bridge's height, into a mesh of their own that
       * goes down to deck 2 instead. */
      if (p.deckY.crew !== undefined) crewSeg = mesh();
      /* The main deck's landing: the passage's forward wall, the car's
       * door through it. */
      var dLM = doorById(p, 'lift-main');
      bulkhead(room, pal, fy, dLM.wall[1], CAR_HW, fy + CAR_H, dLM.wall[0], PASSAGE_HW, fy + PASSAGE_H, false, [pal.lockWall, pal.passWall]);
      liftSign(room, pal, fy, dLM.wall[0] - 0.006, -1, 'main', p);
    }
    /* The passage's aft wall: the cargo bay's door through it from M up,
     * a plain wall on a small hull (2026-10-26: the airlock used to be
     * through here; it is off the port side now). */
    var dC = doorById(p, 'cargo'), cg = roomByKind(p, 'cargo');
    /* A hold hosted in the Navy's decks (2026-12-23, hostRooms) is not aft
     * of this passage: its door is off a naval passageway 20 m away, and
     * the bulkhead below, drawn from this passage's end to the hold's side,
     * was a wall 24 m long standing across her airlock (lockroom.test.js).
     * The passage ends in a wall of its own, as on a hull with no hold. */
    if (cg && cg.hosted) dC = null;

    /* THE PASSAGE: ribs every metre and a bit, a light down the ceiling,
     * lockers along the starboard wall, a hazard edge to the floor. */
    var ps = p.rooms[1];
    /* Every door through the passage's side walls: the quarters' and the
     * turret's to port, the medbay's and the engine room's to starboard. */
    /* Her own deck's side doors (the naval decks' are navalMesh's), and
     * not the S crawlspace's hatch, which is through the cockpit's wall:
     * built with the crawlspace, below. */
    /* Nor (2026-12-19) a lift hull's radio room door, which is through the
     * LOBBY's wall a deck up: cut and framed there, above. Its leaves are
     * still made with the others' (the `leaves` map at the end). */
    /* AND BY WHERE ITS WALL IS (2026-12-23). On the Capital her quarters,
     * turret, medbay and life support are hosted in the Navy's decks
     * (hostRooms): their doors stay hers but open off a naval passageway,
     * nowhere near this one. And the way onto her decks is a naval door
     * through THIS wall, aft of the airlock (navalize's join, HOSTED), not
     * through her hold's as on every other Navy hull - and was a solid
     * wall, walked through (test/crowds.test.js's rays), as the hold's was
     * before cargoMesh cut its own. So: a door is cut here if, and only if,
     * its wall is one of the passage's side walls. */
    var onPass = function (d) { return d.wall && (Math.abs(d.wall[1] - ps.x0) < 1e-3 || Math.abs(d.wall[0] - ps.x1) < 1e-3) &&
                                       d.zc > ps.z0 - 1e-3 && d.zc < ps.z1 + 1e-3; };
    var sideDoors = p.doors.filter(function (d) {
      return d.axis === 'x' && !d.hatch && d.a !== 'lobby' && onPass(d) && (!d.naval || d.a === ps.id || d.b === ps.id) &&
             (!d.deck || d.deck === 'main');
    });
    var portZ = sideDoors.filter(function (d) { return d.wall[1] <= 0; }).map(function (d) { return d.zc; });
    var stbdZ = sideDoors.filter(function (d) { return d.wall[0] >= 0; }).map(function (d) { return d.zc; });
    var skipP = dC ? ['z0', 'z1'] : ['z1'];
    if (portZ.length) skipP.push('x0');
    if (stbdZ.length) skipP.push('x1');
    boxRoom(room, ps.x0, fy, ps.z0, ps.x1, fy + PASSAGE_H, ps.z1, pal.passWall, pal.passFloor, pal.ceil, skipP);
    if (p.block) zWall(room, ps.x0, ps.x1, ps.z1, fy, fy + PASSAGE_H, [0], pal.passWall);
    /* Each side wall with its doorways through it, into walls as thick as
     * a bulkhead; the rooms behind them are built below. */
    if (portZ.length) wallDoors(room, -PASSAGE_HW, ps.z0, ps.z1, fy, fy + PASSAGE_H, portZ, pal.passWall);
    if (stbdZ.length) wallDoors(room, PASSAGE_HW, ps.z0, ps.z1, fy, fy + PASSAGE_H, stbdZ, pal.passWall);
    sideDoors.forEach(function (d) { sideDoorFrame(room, pal, fy, d.wall[0], d.wall[1], d.zc); });
    /* Her crew deck's side doors (STACK): framed the same, a deck up. Its
     * passage is a naval room, so navalMesh cuts its walls for them. */
    var crewDoors = crewSeg ? p.doors.filter(function (d) { return d.deck === 'crew' && d.axis === 'x' && d.a === 'crew-passage'; }) : [];
    crewDoors.forEach(function (d) { sideDoorFrame(crewSeg, pal, fy, d.wall[0], d.wall[1], d.zc); });
    function nearDoor(zs, z, pad) { return zs.some(function (zc) { return Math.abs(z - zc) < DOOR_HW + pad; }); }
    var z;
    for (z = ps.z1 - 0.6; z > ps.z0 + 0.3; z -= 1.25) {
      [-1, 1].forEach(function (s) {
        if (nearDoor(s < 0 ? portZ : stbdZ, z, 0.15)) return;
        var x = s * (PASSAGE_HW - 0.005);
        quad(room, [x, fy, z - 0.06], [x, fy, z + 0.06], [x, fy + PASSAGE_H, z + 0.06], [x, fy + PASSAGE_H, z - 0.06], pal.rib);
      });
      quad(room, [-PASSAGE_HW, fy + PASSAGE_H - 0.005, z - 0.06], [PASSAGE_HW, fy + PASSAGE_H - 0.005, z - 0.06],
           [PASSAGE_HW, fy + PASSAGE_H - 0.005, z + 0.06], [-PASSAGE_HW, fy + PASSAGE_H - 0.005, z + 0.06], pal.rib);
    }
    lightRun(room, [-0.06, fy + PASSAGE_H - 0.01, ps.z0 + 0.3], [0.06, fy + PASSAGE_H - 0.01, ps.z0 + 0.3],
         [0.06, fy + PASSAGE_H - 0.01, ps.z1 - 0.3], [-0.06, fy + PASSAGE_H - 0.01, ps.z1 - 0.3], pal.light, pal.ceil);
    for (z = ps.z1 - 0.9; z > ps.z0 + 0.7; z -= 1.25) {
      /* No locker across a doorway. */
      if (nearDoor(stbdZ, z, 0.55)) continue;
      var xl = PASSAGE_HW - 0.01;
      quad(room, [xl, fy + 0.25, z - 0.5], [xl, fy + 0.25, z + 0.5], [xl, fy + 1.95, z + 0.5], [xl, fy + 1.95, z - 0.5], pal.locker);
      quad(room, [xl - 0.002, fy + 1.0, z - 0.42], [xl - 0.002, fy + 1.0, z - 0.38],
           [xl - 0.002, fy + 1.2, z - 0.38], [xl - 0.002, fy + 1.2, z - 0.42], pal.trim);
    }
    [-1, 1].forEach(function (s) {
      var x0 = s * (PASSAGE_HW - 0.12), x1 = s * (PASSAGE_HW - 0.04), y = fy + 0.004;
      quad(room, [x0, y, ps.z0], [x1, y, ps.z0], [x1, y, ps.z1], [x0, y, ps.z1], pal.hazard);
    });
    passageDetail(room, pal, fy, ps, portZ, stbdZ, p, !!(dC && cg));

    if (dC && cg) {
      bulkhead(room, pal, fy, dC.wall[1], PASSAGE_HW, fy + PASSAGE_H, dC.wall[0], cg.x1, fy + (cg.y1 || CARGO_H), false, [pal.passWall, pal.lockWall]);
    }

    /* THE AIRLOCK (2026-10-26): off the port side, its inner door in the
     * passage wall, the landing inside it and the ramp's well aft of that.
     * The floor is laid round the well; the ramp itself is a part of its own
     * (rampMesh), moved by how far it is down. */
    var lk = roomByKind(p, 'airlock'), rp = p.ramp;
    var lockMesh = airlockMesh(room, pal, fy, lk, dL, rp);
    var lampOk = lockMesh.lampOk, lampNo = lockMesh.lampNo;

    /* THE DOORS' LEAVES, each modelled where it sits shut; the caller moves
     * it along x by leafTravel(open). Inside the bulkhead's thickness, so
     * open it is between the two faces and out of sight. */
    function leaves(zWall0, zWall1) {
      var zc2 = (zWall0 + zWall1) / 2, out = [];
      [-1, 1].forEach(function (s) {
        var m = mesh();
        var x0 = s < 0 ? -DOOR_HW : 0, x1 = s < 0 ? 0 : DOOR_HW;
        box(m, x0, fy + 0.005, zc2 - LEAF_T / 2, x1, fy + DOOR_H - 0.01, zc2 + LEAF_T / 2, pal.leaf);
        /* A stripe down the meeting edge, and a rail across at hand height. */
        var xe0 = s < 0 ? -0.05 : 0.0, xe1 = s < 0 ? 0.0 : 0.05;
        [zc2 - LEAF_T / 2 - 0.002, zc2 + LEAF_T / 2 + 0.002].forEach(function (zf2) {
          quad(m, [xe0, fy + 0.05, zf2], [xe1, fy + 0.05, zf2], [xe1, fy + DOOR_H - 0.06, zf2], [xe0, fy + DOOR_H - 0.06, zf2], pal.leafEdge);
          quad(m, [x0 + 0.06, fy + 1.05, zf2], [x1 - 0.06, fy + 1.05, zf2], [x1 - 0.06, fy + 1.10, zf2], [x0 + 0.06, fy + 1.10, zf2], pal.rib);
        });
        out.push(m);
      });
      return out;
    }

    /* THE QUARTERS, and the leaves of their door, which slide fore and
     * aft into the passage wall. */
    if (dQ && qr) quartersMesh(deckSeg(qr), pal, fy, qr, dQ, p);
    if (p.block) p.items.forEach(function (it) {
      if (it.kind !== 'medcab') return;
      var c2 = it.counter;
      box(room, c2[0], fy, c2[1], c2[2], fy + 1.9, c2[3], MEDCOL.cab);
      quad(room, [c2[0] + 0.05, fy + 1.55, c2[1] - 0.004], [c2[2] - 0.05, fy + 1.55, c2[1] - 0.004],
           [c2[2] - 0.05, fy + 1.62, c2[1] - 0.004], [c2[0] + 0.05, fy + 1.62, c2[1] - 0.004], MEDCOL.lit);
    });
    /* Every side door's leaves, sliding fore and aft into the wall. */
    /* A hatch (`d.hw`, `d.h`: the S crawlspace's, 2026-11-09) has leaves
     * its own size; every other door's are DOOR_HW by DOOR_H. */
    function sideLeaves(d) {
      var xm = (d.wall[0] + d.wall[1]) / 2, HW = d.hw || DOOR_HW, DH = d.hatch ? d.h : DOOR_H;
      return [-1, 1].map(function (s) {
        var m = mesh();
        var z0 = s < 0 ? d.zc - HW : d.zc, z1 = s < 0 ? d.zc : d.zc + HW;
        box(m, xm - LEAF_T / 2, fy + 0.005, z0, xm + LEAF_T / 2, fy + DH - 0.01, z1, pal.leaf);
        var ze0 = s < 0 ? d.zc - 0.05 : d.zc, ze1 = s < 0 ? d.zc : d.zc + 0.05;
        [xm - LEAF_T / 2 - 0.002, xm + LEAF_T / 2 + 0.002].forEach(function (x) {
          quad(m, [x, fy + 0.05, ze0], [x, fy + 0.05, ze1], [x, fy + DH - 0.06, ze1], [x, fy + DH - 0.06, ze0], pal.leafEdge);
        });
        return m;
      });
    }

    /* THE NEW ROOMS (2026-10-25). */
    var tr = roomByKind(p, 'turret'), mr = roomByKind(p, 'medbay'), er = roomByKind(p, 'engine');
    if (tr) turretMesh(deckSeg(tr), portals, pal, fy, tr, doorById(p, 'turret'), p);
    if (mr) medbayMesh(deckSeg(mr), pal, fy, mr, doorById(p, 'medbay'), p);
    if (er && !er.fwdDoor) engineMesh(room, pal, fy, er, doorById(p, 'engine'), p);
    if (cg) cargoMesh(room, pal, fy, cg, p);
    /* LIFE SUPPORT (2026-11-09): from M up a room off the passage, in the
     * deck's mesh with the rest of them; on an S hull the crawlspace, on
     * the cockpit's floor, so in the cockpit's mesh (`shipRoom`), which is
     * not moved down to the deck. */
    var hatchLeaves = null;
    /* THE RADIO ROOM (2026-12-19), where it is off the passage (every hull
     * without a lift): in the deck's mesh like the other side rooms. */
    if (p.radio && !lobbyRadio(p)) {
      var rdR = roomById(p, p.radio.room), rdD = doorById(p, 'radio');
      if (rdR && rdD) radioRoomMesh(deckSeg(rdR), pal, fy, rdR, rdD, p);
    }
    if (p.science) {
      var scR = roomById(p, p.science.room), scD = doorById(p, 'science');
      if (scR && scD) deskRoomMesh(deckSeg(scR), pal, fy, scR, scD, p.science.hw, SCIENCE_H, SCIENCE_D);
    }
    if (p.fleet && p.fleet.hw) {
      var flR = roomById(p, p.fleet.room), flD = doorById(p, 'fleet');
      if (flR && flD) deskRoomMesh(deckSeg(flR), pal, fy, flR, flD, p.fleet.hw, FLEET_H, FLEET_D);
    }
    if (p.life && !p.life.crawl) {
      var lsR = roomById(p, p.life.room);
      if (lsR) lifeRoomMesh(deckSeg(lsR), pal, fy, lsR, doorById(p, 'lifesupport'), p);
    } else if (p.life && p.life.crawl && dHatch) {
      crawlMesh(shipRoom, pal, fy, g, p, dHatch);
      hatchLeaves = sideLeaves(dHatch);
    }
    /* And an S cockpit's fittings: the second seat and the medical
     * supplies. Their own mesh, drawn over the room as the pilot's seat is
     * — a co-pilot's seat stands between you and the starboard glass, as it
     * would, and the room's own walls still never do. */
    var fittings = mesh();
    var cop = p.items.filter(function (it) { return it.kind === 'copilot'; })[0];
    if (cop && cop.abreast) {
      /* Two abreast: the twin of your own chair, headrest and all. */
      pilotChair(fittings, pal, fy, cop.x);
    } else if (cop) {
      var dz = cop.dz || 0, cx = cop.x;
      box(fittings, cx - 0.24, fy, -0.30 + dz, cx + 0.24, fy + 0.46, 0.14 + dz, pal.seat, pal.seatPad);
      box(fittings, cx - 0.24, fy + 0.46, -0.40 + dz, cx + 0.24, fy + 1.20, -0.30 + dz, pal.seat);
      box(fittings, cx - 0.14, fy + 1.24, -0.38 + dz, cx + 0.14, fy + 1.44, -0.30 + dz, pal.seat, pal.seatPad);
      box(fittings, cx - 0.05, fy, -0.10 + dz, cx + 0.05, fy + 0.30, 0.05 + dz, pal.rib);
    }
    p.stations.forEach(function (st) { if (st.cockpit) station(fittings, pal, fy, g.sideX, st); });
    if (p.medkit) {
      var mk = p.medkit, mz = mk.z + 0.004, mfy = fy + (mk.dy || 0);
      /* Below the rear screens' panels, which come down to about knee
       * height on the bulkhead. */
      box(fittings, mk.x0, mfy + 0.06, mz, mk.x1, mfy + 0.50, mz + 0.2, MEDCOL.cab);
      /* Its green band and the clasp, so it reads as the kit and not a box. */
      quad(fittings, [mk.x0 + 0.03, mfy + 0.40, mz + 0.204], [mk.x1 - 0.03, mfy + 0.40, mz + 0.204],
           [mk.x1 - 0.03, mfy + 0.45, mz + 0.204], [mk.x0 + 0.03, mfy + 0.45, mz + 0.204], MEDCOL.lit);
      quad(fittings, [(mk.x0 + mk.x1) / 2 - 0.04, mfy + 0.20, mz + 0.204], [(mk.x0 + mk.x1) / 2 + 0.04, mfy + 0.20, mz + 0.204],
           [(mk.x0 + mk.x1) / 2 + 0.04, mfy + 0.30, mz + 0.204], [(mk.x0 + mk.x1) / 2 - 0.04, mfy + 0.30, mz + 0.204], pal.rib);
    }

    /* WHAT HOLDS THE SCREENS UP (2026-11-09). Astra, walking her cockpit:
     * "screen floating in mid air, there's nothing connecting this monitor
     * to the wall" - the overhead screen at the pilot's 3 o'clock, hung in
     * front of the side window with stars behind it. Each screen now has a
     * housing behind its glass and arms to structure, built from the same
     * Render.mfdCorners the screens themselves are drawn at (with the same
     * cockpit spec), so a mount and its screen cannot drift apart. In
     * `fittings`, drawn over the room like the seat, so the room's own walls
     * stay what deck tests measure the arms against. */
    var mounts = screenMounts(fittings, pal, g, p, spec, dH ? dH.wall[1] : dB.wall[1]);

    /* THE SEAT, drawn only while you are out of it — where the plan put
     * it (one side of two abreast, or the centre). */
    var helm = p.items.filter(function (it) { return it.kind === 'seat'; })[0];
    pilotChair(seat, pal, fy, helm ? helm.x : 0);

    /* The main deck goes down to where it is, and the decks below it are
     * built in place. */
    var car = null, tramCar = null;
    if (p.decks && p.carZ) {
      CUR_DY = 0;
      merge(shipRoom, room, dyMain);
      if (crewSeg) merge(shipRoom, crewSeg, p.deckY.crew - fy);
      merge(shipPortals, portals, dyMain);
      [lampOk, lampNo].forEach(function (lm) { lm.v = lm.v.map(function (v) { return [v[0], v[1] + dyMain, v[2]]; }); });
      room = shipRoom; portals = shipPortals;
      if (p.deckY.junction !== undefined) junctionMesh(room, pal, p);
      if (p.deckY.crew !== undefined) stackMesh(room, pal, p);
      if (p.deckY.hangar !== undefined) hangarMesh(room, pal, p);
      if (p.naval) navalMesh(room, pal, p);
      if (p.launch) launchBayMesh(room, pal, p);
      car = carMesh(pal, p);
      tramCar = tramMesh(pal);
      liftShaftMesh(room, pal, p);
    } else if (rs) {
      merge(shipRoom, room, dyMain);
      merge(shipPortals, portals, dyMain);
      [lampOk, lampNo].forEach(function (lm) { lm.v = lm.v.map(function (v) { return [v[0], v[1] + dyMain, v[2]]; }); });
      room = shipRoom; portals = shipPortals;
    }
    /* An engineering flat with no lift (the L hulls), built in place. */
    if (p.naval && !p.carZ) navalMesh(room, pal, p);
    /* The tram's platforms and the trunks' ends, marked (2026-12-12): in
     * place, with every deck built where it is. */
    var cues = (p.cues && p.cues.length) ? cueMeshes(room, pal, p) : null;
    /* Last, with every deck in place: nothing of hers stands in her lift's
     * well (liftWellClear). */
    liftWellClear(room, pal, p);
    /* HER HULL-SIDE WINDOWS (2026-12-22, hullwindows.js): the walls cut
     * round each pane on the finished mesh, a reveal out to her skin and
     * the glass there, depth-only like the windscreen's. */
    if (p.hullWindows && p.hullWindows.length && global.HullWindows) global.HullWindows.cut(room, portals, pal, p);

    return {
      cues: cues,
      room: room, portals: portals, seat: seat, lampOk: lampOk, lampNo: lampNo,
      car: car, tram: tramCar, lampDy: dyMain,
      launch: p.launch ? { platforms: p.launch.berths.map(function (b) { return berthPlatformMesh(pal, b); }), hoist: hoistMesh(pal, p.launch.hoist) } : null,
      fittings: fittings.f.length ? fittings : null,
      kit: kitMesh(pal, p, g, fy, dyMain),
      /* The screens' mounts: per screen, its arms' ends (`from` on its
       * housing, `to` on the wall or deckhead) and which surface. */
      mounts: mounts,
      leaves: (function () {
        var lv = dB.naval ? {} : { bridge: leaves(dB.wall[0], dB.wall[1]) };
        if (dC) lv.cargo = leaves(dC.wall[0], dC.wall[1]);
        sideDoors.concat(crewDoors).forEach(function (d) { lv[d.id] = sideLeaves(d); });
        /* The doors of rooms hosted in the Navy's decks (2026-12-23) are
         * not cut in this passage's walls any more (sideDoors, above), but
         * they are still hers, and still close: their leaves, where they
         * stand now. */
        p.doors.forEach(function (d) {
          if (lv[d.id] || !d.wall) return;
          var hr = p.rooms.filter(function (r) { return r.id === d.b && r.hosted; })[0];
          if (hr) lv[d.id] = d.axis === 'x' ? sideLeaves(d) : leaves(d.wall[0], d.wall[1]);
        });
        /* The lobby's radio room door was kept out of sideDoors. */
        var dRd = doorById(p, 'radio');
        if (dRd && !lv.radio) lv.radio = sideLeaves(dRd);
        if (p.naval) { var nl = navalLeaves(pal, p, fy); for (var nk in nl) lv[nk] = nl[nk]; }
        if (hatchLeaves) lv[dHatch.id] = hatchLeaves;
        return lv;
      })()
    };
  }

  /* ---- THE SCREENS' MOUNTS (2026-11-09) -----------------------------------
   * See "WHAT HOLDS THE SCREENS UP" in meshes(). The overhead screen leans
   * 45° down at the pilot, so its back faces up and outboard, at the
   * corner where the deckhead meets the side wall; its two arms run from
   * its housing straight back along that, to whichever of the side wall or
   * the deckhead they reach first that is not glass (the side window is
   * under that corner on most hulls, the roof glass inboard of it), and
   * failing both, to the strip of wall over the window. The rear screens
   * stand angled off the bulkhead behind the seat: a standoff straight aft
   * from each end of the housing to it. `zWall`: that bulkhead's face on
   * the cockpit side. Returns [{ id, arms: [{ from, to, surface }] }]. */
  function inPoly2(pt, poly) {
    var inside = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var a = poly[i], b = poly[j];
      if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
    return inside;
  }
  /* A square bar from a to b, half-width r. */
  function beam(m, a, b, r, col) {
    var d = unit(sub(b, a)), up = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    var u = unit(cross(d, up)), v = cross(d, u), c = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    var P = function (q, k) { return add3(q, add3(scl(u, c[k][0] * r), scl(v, c[k][1] * r))); };
    for (var i = 0; i < 4; i++) quad(m, P(a, i), P(a, (i + 1) % 4), P(b, (i + 1) % 4), P(b, i), col);
    quad(m, P(a, 0), P(a, 1), P(a, 2), P(a, 3), col);
    quad(m, P(b, 0), P(b, 1), P(b, 2), P(b, 3), col);
  }
  function screenMounts(m, pal, g, p, spec, zWall) {
    var RD = global.Render, out = [];
    if (!spec || !RD || !RD.mfdCorners || !RD.MFD_MOUNTS) return out;
    var cy = g.ceilY, fy = g.floorY;
    var hatch = doorById(p, 'lifesupport');
    if (hatch && !hatch.hatch) hatch = null;
    /* Is (x, y, z) on the side wall's solid part / the deckhead's? */
    function wallSolid(s, y, z) {
      if (z < g.bulkZ + 0.03 || z > g.meetZ - 0.03 || y < fy + 0.03 || y > cy - 0.03) return false;
      var win = g.sides && g.sides[s < 0 ? 0 : 1];
      if (win && inPoly2([z, y], win.map(function (q) { return [q[2], q[1]]; }))) return false;
      if (hatch && hatch.side === s && z > hatch.z0 - 0.05 && z < hatch.z1 + 0.05 && y < fy + hatch.h + 0.05) return false;
      return true;
    }
    function ceilSolid(x, z) {
      if (Math.abs(x) > g.sideX - 0.02 || z < g.bulkZ + 0.03 || z > g.meetZ - 0.03) return false;
      return !(g.roofs || []).some(function (r) { return inPoly2([x, z], r.map(function (q) { return [q[0], q[2]]; })); });
    }
    /* And no pane of any window between the housing and there (on the
     * Naval Cutter the arm to the wall over her side window grazed the
     * corner of a quarter-light on its way, 2026-11-09). */
    function clearOfGlass(B, A) {
      var d = sub(A, B), L = Math.sqrt(dot(d, d));
      if (L < 1e-6) return true;
      d = scl(d, 1 / L);
      return !g.windows.some(function (w) {
        for (var i = 1; i + 1 < w.length; i++) {
          var e1 = sub(w[i], w[0]), e2 = sub(w[i + 1], w[0]), pv = cross(d, e2), det = dot(e1, pv);
          if (Math.abs(det) < 1e-12) continue;
          var tv = sub(B, w[0]), u = dot(tv, pv) / det;
          if (u < 0 || u > 1) continue;
          var qv = cross(tv, e1), v = dot(d, qv) / det;
          if (v < 0 || u + v > 1) continue;
          var t = dot(e2, qv) / det;
          if (t > 1e-6 && t < L + 0.03) return true;
        }
        return false;
      });
    }
    RD.MFD_MOUNTS.forEach(function (mt) {
      var rear = mt.id === 'rear-left' || mt.id === 'rear-right';
      if (mt.id !== 'overhead' && !rear) return;
      var c = RD.mfdCorners(mt, 0.022, spec);
      var ctr = [0, 0, 0];
      c.forEach(function (q) { ctr = add3(ctr, scl(q, 0.25)); });
      /* Facing the seat: the eye is the cockpit's origin. */
      var n = unit(cross(sub(c[1], c[0]), sub(c[3], c[0])));
      if (dot(n, scl(ctr, -1)) < 0) n = scl(n, -1);
      var f = c.map(function (q) { return add3(q, scl(n, -0.008)); });
      var bk = c.map(function (q) { return add3(q, scl(n, -0.055)); });
      quad(m, f[0], f[1], f[2], f[3], pal.console);
      quad(m, bk[0], bk[1], bk[2], bk[3], pal.jamb);
      for (var i = 0; i < 4; i++) quad(m, f[i], f[(i + 1) % 4], bk[(i + 1) % 4], bk[i], pal.console);
      /* Two points on the back, a fifth of the width in from each end. */
      var mL = scl(add3(bk[0], bk[3]), 0.5), mR = scl(add3(bk[1], bk[2]), 0.5);
      var pts = [add3(mL, scl(sub(mR, mL), 0.2)), add3(mL, scl(sub(mR, mL), 0.8))];
      var arms = [];
      pts.forEach(function (B) {
        var A = null, surface = '';
        if (rear) {
          if (B[2] - zWall > 0.005 && Math.abs(B[0]) > DOOR_HW + 0.06) { A = [B[0], B[1], zWall]; surface = 'bulkhead'; }
        } else {
          var s = B[0] < 0 ? -1 : 1, d = scl(n, -1), tw = Infinity, tc = Infinity;
          if (d[0] * s > 1e-6) tw = (s * g.sideX - B[0]) / d[0];
          if (d[1] > 1e-6) tc = (cy - B[1]) / d[1];
          var Hw = tw < Infinity ? add3(B, scl(d, tw)) : null, Hc = tc < Infinity ? add3(B, scl(d, tc)) : null;
          var cands = [];
          if (Hw && wallSolid(s, Hw[1], Hw[2]) && clearOfGlass(B, Hw)) cands.push([tw, Hw, 'wall']);
          if (Hc && ceilSolid(Hc[0], Hc[2]) && clearOfGlass(B, Hc)) cands.push([tc, Hc, 'deckhead']);
          /* Neither: the wall over the window, level with the housing's
           * corner or as near it as is solid. */
          if (!cands.length) {
            var win = g.sides && g.sides[s < 0 ? 0 : 1], top = fy;
            if (win) win.forEach(function (q) { top = Math.max(top, q[1]); });
            var y2 = Math.min(cy - 0.05, Math.max(top + 0.07, B[1]));
            var Aw = [s * g.sideX, y2, B[2]], Ac = [s * (g.sideX - 0.05), cy, B[2]];
            if (wallSolid(s, y2, B[2]) && clearOfGlass(B, Aw)) cands.push([0, Aw, 'wall']);
            else if (ceilSolid(Ac[0], B[2]) && clearOfGlass(B, Ac)) cands.push([0, Ac, 'deckhead']);
          }
          cands.sort(function (a, b) { return a[0] - b[0]; });
          if (cands.length) { A = cands[0][1]; surface = cands[0][2]; }
        }
        if (!A) return;
        beam(m, B, A, 0.016, pal.rib);
        /* A foot plate where it meets the structure, a hair proud of it. */
        var pr = 0.045, t = 0.012;
        if (surface === 'deckhead') box(m, A[0] - pr, A[1] - t, A[2] - pr, A[0] + pr, A[1], A[2] + pr, pal.jamb);
        else if (surface === 'bulkhead') box(m, A[0] - pr, A[1] - pr, A[2], A[0] + pr, A[1] + pr, A[2] + t, pal.jamb);
        else {
          var xs = A[0] < 0 ? 1 : -1;
          box(m, Math.min(A[0], A[0] + xs * t), A[1] - pr, A[2] - pr, Math.max(A[0], A[0] + xs * t), A[1] + pr, A[2] + pr, pal.jamb);
        }
        arms.push({ from: B, to: A, surface: surface });
      });
      out.push({ id: mt.id, arms: arms, normal: n, back: bk });
    });
    return out;
  }

  /* Clip a quarter pane, in its strip's (s, t), to the part forward of the
   * side wall (s <= L). */
  function clipS(poly, L) {
    var out = [];
    for (var i = 0; i < poly.length; i++) {
      var a = poly[i], b = poly[(i + 1) % poly.length];
      var ain = a[0] <= L + 1e-9, bin = b[0] <= L + 1e-9;
      if (ain) out.push(a);
      if (ain !== bin) {
        var t = (L - a[0]) / (b[0] - a[0]);
        out.push([L, a[1] + (b[1] - a[1]) * t]);
      }
    }
    return out;
  }

  /* One bulkhead with a door through it: the face toward the front at z1
   * (half-width w1, up to y1), the face toward the back at z0 (w0, y0), and
   * the jambs and head of the opening between them. */
  /* A RAISED COCKPIT'S STAIR (RAISED, 2026-11-02): between the bridge door
   * at `doorZ` and the cockpit's old bulkhead line at `stepZ`, the width of
   * the cockpit, two treads up from the deck to the cockpit's floor `fy`.
   * Its side walls run from the deck to the cockpit's ceiling and it is
   * roofed at the cockpit's ceiling, so from the seat looking aft the room
   * simply goes on back and down to the door. */
  function stairMesh(m, pal, g, fy, cy, rs, hatch) {
    var x0 = -g.sideX, x1 = g.sideX, d0 = rs.doorZ, sz = rs.stepZ, y0 = fy - rs.rise;
    var n = rs.treads || 0;
    if (n > 0) {
      /* The landing at the door, then `n` treads of equal rise up to the
       * cockpit's floor at `stepZ`: each riser faces aft, each nosing a
       * hazard edge. */
      var tz = rs.run / (n + 1), dh = rs.rise / n;
      quad(m, [x0, y0, d0], [x1, y0, d0], [x1, y0, d0 + tz], [x0, y0, d0 + tz], pal.floor);
      for (var t = 1; t <= n; t++) {
        var za = d0 + tz * t, zb = t === n ? sz : za + tz, ya = y0 + dh * (t - 1), yb = y0 + dh * t;
        quad(m, [x0, ya, za], [x1, ya, za], [x1, yb, za], [x0, yb, za], pal.wall);
        quad(m, [x0, yb, za], [x1, yb, za], [x1, yb, zb], [x0, yb, zb], pal.floor);
        quad(m, [x0, yb + 0.003, za], [x1, yb + 0.003, za], [x1, yb + 0.003, za + 0.05], [x0, yb + 0.003, za + 0.05], pal.hazard);
      }
    } else {
      /* No rise: the cockpit only moved, and the room runs back flat. */
      quad(m, [x0, fy, d0], [x1, fy, d0], [x1, fy, sz], [x0, fy, sz], pal.floor);
    }
    /* Roofed at the cockpit's ceiling, or, where the cockpit is DOWN a
     * stair (a negative rise), at the passage's, so the bridge door at
     * the stair's head still fits under it; a soffit closes the step down
     * to the cockpit's lower ceiling. */
    var cs = Math.max(cy, y0 + PASSAGE_H);
    [x0, x1].forEach(function (x) {
      var yl = Math.min(y0, fy);
      /* The crawlspace's hatch (2026-11-09) reaches aft onto the stair's
       * top tread, where the floor is already the cockpit's: the wall is
       * cut round it there too, solid below its sill. */
      if (hatch && (x > 0) === (hatch.side > 0) && hatch.z0 < sz - 1e-6) {
        var a = Math.max(d0, hatch.z0), hy = fy + (hatch.h || HATCH_H);
        if (a > d0) quad(m, [x, yl, d0], [x, yl, a], [x, cs, a], [x, cs, d0], pal.wall);
        if (fy > yl + 1e-6) quad(m, [x, yl, a], [x, yl, sz], [x, fy, sz], [x, fy, a], pal.wall);
        quad(m, [x, hy, a], [x, hy, sz], [x, cs, sz], [x, cs, a], pal.wall);
        return;
      }
      quad(m, [x, yl, d0], [x, yl, sz], [x, cs, sz], [x, cs, d0], pal.wall);
    });
    quad(m, [x0, cs, d0], [x1, cs, d0], [x1, cs, sz], [x0, cs, sz], pal.ceil);
    /* NOT ON A STAIR WITH NO RUN (2026-12-16). Astra saw a z-fight on a
     * bulkhead just outside the Bollard's airlock. Hers is the one stair
     * that is all landing: no rise, stepZ on doorZ. Its soffit then stands
     * in the bridge bulkhead's own cockpit face, which the caller already
     * raises to this ceiling (cyS + rise), so the band from cy up to cs
     * was drawn twice in one plane in two colours. With no run there is no
     * step down to close. */
    if (cs > cy + 0.001 && sz - d0 > 0.01) quad(m, [x0, cy, sz], [x1, cy, sz], [x1, cs, sz], [x0, cs, sz], pal.wall);
    return cs;
  }
  /* How far above the deck's floor the floor is at (x, z) in plan `p`: a
   * raised cockpit's `rise` up in it, eased up its stair, 0 everywhere
   * else. The walker stands on it (main.js stepWalk) and her people do
   * (npc.js). Eased over the whole stair rather than stepped tread by
   * tread, so the eye climbs it instead of jumping. */
  function floorAt(p, x, z) {
    var rs = p && (p.raised || (p.ship && p.ship.raised));
    if (!rs || (p.deck && p.deck !== 'main')) return 0;
    var r = roomByKind(p, 'cockpit'), bd = roomByKind(p, 'bridgedeck');
    var inR = function (q) { return q && x >= q.x0 && x <= q.x1 && z >= q.z0 && z <= q.z1; };
    /* The helm's doorway, between the bridge deck's forward wall and the
     * cockpit's aft one, is at the cockpit's floor when the stair is aft of
     * it in the bridge deck (the reactor block's). */
    var inGap = rs.block && r && bd && x >= Math.max(r.x0, bd.x0) && x <= Math.min(r.x1, bd.x1) && z > bd.z1 && z < r.z0;
    if (inGap) return rs.rise;
    /* The S crawlspace (2026-11-09) is on the cockpit's floor, and so is
     * its hatch through the cockpit's wall. */
    for (var i = 0; i < p.rooms.length; i++) if (p.rooms[i].crawl && inR(p.rooms[i])) return rs.rise;
    var dh = doorById(p, 'lifesupport');
    if (dh && dh.hatch && x >= dh.wall[0] && x <= dh.wall[1] && z >= dh.z0 && z <= dh.z1) return rs.rise;
    if (z < rs.doorZ || !(inR(r) || inR(bd))) return 0;
    if (z >= rs.stepZ) return rs.rise;
    if (rs.stepZ - rs.doorZ < 0.2) return rs.rise;
    var u = (z - rs.doorZ - 0.1) / (rs.stepZ - rs.doorZ - 0.1);
    return rs.rise * Math.max(0, Math.min(1, u));
  }

  function bulkhead(m, pal, fy, z1, w1, y1, z0, w0, y0, bridge, cols) {
    var dh = fy + DOOR_H;
    var c1 = cols ? cols[0] : (bridge ? pal.bulk : pal.passWall);
    var c0 = cols ? cols[1] : (bridge ? pal.passWall : pal.lockWall);
    [[z1, w1, y1, c1], [z0, w0, y0, c0]].forEach(function (f) {
      var z = f[0], w = f[1], top = f[2];
      quad(m, [-w, fy, z], [-DOOR_HW, fy, z], [-DOOR_HW, top, z], [-w, top, z], f[3]);
      quad(m, [DOOR_HW, fy, z], [w, fy, z], [w, top, z], [DOOR_HW, top, z], f[3]);
      if (top > dh + 0.001) quad(m, [-DOOR_HW, dh, z], [DOOR_HW, dh, z], [DOOR_HW, top, z], [-DOOR_HW, top, z], f[3]);
    });
    /* Jambs and head. */
    quad(m, [-DOOR_HW, fy, z0], [-DOOR_HW, fy, z1], [-DOOR_HW, dh, z1], [-DOOR_HW, dh, z0], pal.jamb);
    quad(m, [DOOR_HW, fy, z0], [DOOR_HW, fy, z1], [DOOR_HW, dh, z1], [DOOR_HW, dh, z0], pal.jamb);
    quad(m, [-DOOR_HW, dh, z0], [DOOR_HW, dh, z0], [DOOR_HW, dh, z1], [-DOOR_HW, dh, z1], pal.jamb);
    quad(m, [-DOOR_HW, fy + 0.002, z0], [DOOR_HW, fy + 0.002, z0], [DOOR_HW, fy + 0.002, z1], [-DOOR_HW, fy + 0.002, z1], pal.hazard);
    /* A lit trim round the opening on both faces: the door is the one
     * thing in the room that should be found in the dark. */
    [z1 + 0.004, z0 - 0.004].forEach(function (z) {
      var t = 0.035;
      quad(m, [-DOOR_HW - t, fy, z], [-DOOR_HW, fy, z], [-DOOR_HW, dh, z], [-DOOR_HW - t, dh, z], pal.trim);
      quad(m, [DOOR_HW, fy, z], [DOOR_HW + t, fy, z], [DOOR_HW + t, dh, z], [DOOR_HW, dh, z], pal.trim);
      quad(m, [-DOOR_HW - t, dh, z], [DOOR_HW + t, dh, z], [DOOR_HW + t, dh + t, z], [-DOOR_HW - t, dh + t, z], pal.trim);
    });
  }

  function doorById(p, id) {
    for (var i = 0; i < p.doors.length; i++) if (p.doors[i].id === id) return p.doors[i];
    return null;
  }
  function roomByKind(p, kind) {
    for (var i = 0; i < p.rooms.length; i++) if (p.rooms[i].kind === kind) return p.rooms[i];
    return null;
  }

  /* A wall of constant x from z0 to z1, with a doorway centred at zc. */
  /* `hw`, `h` (optional, 2026-11-09): a hatch's half-width and height. */
  function sideDoorWall(m, x, z0, z1, y0, y1, zc, col, hw, h) {
    var a = zc - (hw || DOOR_HW), b = zc + (hw || DOOR_HW), dh = y0 + (h || DOOR_H);
    if (a > z0) quad(m, [x, y0, z0], [x, y0, a], [x, y1, a], [x, y1, z0], col);
    if (z1 > b) quad(m, [x, y0, b], [x, y0, z1], [x, y1, z1], [x, y1, b], col);
    if (y1 > dh) quad(m, [x, dh, a], [x, dh, b], [x, y1, b], [x, y1, a], col);
  }
  /* The jambs, head, sill and lit trim of a doorway through a side wall
   * that runs from x = xa to x = xb. */
  function sideDoorFrame(m, pal, fy, xa, xb, zc, hw, h) {
    var a = zc - (hw || DOOR_HW), b = zc + (hw || DOOR_HW), dh = fy + (h || DOOR_H);
    quad(m, [xa, fy, a], [xb, fy, a], [xb, dh, a], [xa, dh, a], pal.jamb);
    quad(m, [xa, fy, b], [xb, fy, b], [xb, dh, b], [xa, dh, b], pal.jamb);
    quad(m, [xa, dh, a], [xb, dh, a], [xb, dh, b], [xa, dh, b], pal.jamb);
    quad(m, [xa, fy + 0.002, a], [xb, fy + 0.002, a], [xb, fy + 0.002, b], [xa, fy + 0.002, b], pal.hazard);
    [xa - 0.004, xb + 0.004].forEach(function (x) {
      var t = 0.035;
      quad(m, [x, fy, a - t], [x, fy, a], [x, dh, a], [x, dh, a - t], pal.trim);
      quad(m, [x, fy, b], [x, fy, b + t], [x, dh, b + t], [x, dh, b], pal.trim);
      quad(m, [x, dh, a - t], [x, dh, b + t], [x, dh + t, b + t], [x, dh + t, a - t], pal.trim);
    });
  }

  /* A crew station against a side wall (x = side * sideX): a console with
   * a sloped face and its screens, a kick-plate, and a seat facing it. The
   * screens say what the station is for: engineering amber, gunnery red. */
  var ROLE_SCREEN = { engineer: ['!#b07a22', '!#6fbf8a'], gunner: ['!#c0392b', '!#e0a63a'] };
  /* A STATION'S SCREEN AS AN MFD (2026-10-25). Astra: "On that conning
   * tower bridge should be MFD panels which are configurable, as with the
   * smaller ships." On a tower bridge (plan.tower) each station's two lit
   * blocks are covered by one live screen across the face — the same pages
   * as the helm's, assigned on the COCKPIT PANELS page (Options). Its corners in the cockpit's
   * metres, a hair prouder than the blocks, in the order the GPU panel
   * wants them: top-left, top-right, bottom-right, bottom-left as seen by
   * whoever sits at it. Facing a starboard wall, forward is to your left;
   * facing a port one, to your right. */
  var STATION_SCREEN_PX = [460, 262];      // the helm's width, so every page lays out as it does there
  function stationScreen(st, sideX, fy) {
    var s = st.side, zc = st.z;
    var xc = s * (sideX - STATION_CON), deskY = fy + 0.76;
    var xTop = s * (sideX - 0.06), yTop = fy + 1.50;
    function onFace(u, v) {
      return [xc + (xTop - xc) * v - s * 0.012, deskY + (yTop - deskY) * v, zc - 0.43 + 0.86 * u];
    }
    var fwdU = 0.92, aftU = 0.08, top = 0.82, bot = 0.30;
    var lu = s > 0 ? fwdU : aftU, ru = s > 0 ? aftU : fwdU;
    return [onFace(lu, top), onFace(ru, top), onFace(ru, bot), onFace(lu, bot)];
  }
  function station(m, pal, fy, sideX, st) {
    /* consolekit.js draws them now (2026-12-24, kitMesh). This is what they
     * were, kept for a tool that loads this file on its own. */
    if (global.ConsoleKit) return;
    var s = st.side, zc = st.z;
    var xw = s * sideX, xc = s * (sideX - STATION_CON);
    var lo = Math.min(xw, xc), hi = Math.max(xw, xc);
    var deskY = fy + 0.76;
    box(m, lo, fy, zc - 0.45, hi, deskY, zc + 0.45, pal.console);
    /* The face: from the desk's inner edge up and back to the wall. */
    var xTop = s * (sideX - 0.06), yTop = fy + 1.50;
    var f0 = [xc, deskY, zc - 0.43], f1 = [xc, deskY, zc + 0.43], f2 = [xTop, yTop, zc + 0.43], f3 = [xTop, yTop, zc - 0.43];
    quad(m, f0, f1, f2, f3, pal.console);
    /* Cheeks either side, so the face is a housing and not a sheet. */
    [zc - 0.43, zc + 0.43].forEach(function (z) {
      tri(m, [xc, deskY, z], [xTop, yTop, z], [xw, deskY, z], pal.console);
      tri(m, [xw, deskY, z], [xTop, yTop, z], [xw, yTop, z], pal.console);
    });
    /* Two screens on the face, set a hair proud of it. */
    var scr = ROLE_SCREEN[st.role] || ['!#2f6f8f', '!#6fbf8a'];
    function onFace(u, v) {           // u along z (0..1), v up the face (0..1)
      return [xc + (xTop - xc) * v - s * 0.006, deskY + (yTop - deskY) * v, zc - 0.43 + 0.86 * u];
    }
    quad(m, onFace(0.08, 0.30), onFace(0.48, 0.30), onFace(0.48, 0.82), onFace(0.08, 0.82), scr[0]);
    quad(m, onFace(0.54, 0.30), onFace(0.92, 0.30), onFace(0.92, 0.82), onFace(0.54, 0.82), scr[1]);
    /* A strip of key lights along the desk's front edge. */
    quad(m, [xc - s * 0.002, deskY - 0.06, zc - 0.36], [xc - s * 0.002, deskY - 0.06, zc + 0.36],
         [xc - s * 0.002, deskY - 0.03, zc + 0.36], [xc - s * 0.002, deskY - 0.03, zc - 0.36], pal.trim);
    /* The seat, facing the console: pan, back on the aisle side, a post. */
    var xs = s * (sideX - STATION_CON - STATION_SEAT / 2);
    box(m, xs - 0.22, fy + 0.28, zc - 0.22, xs + 0.22, fy + 0.46, zc + 0.22, pal.seat, pal.seatPad);
    var xb = xs - s * 0.22, xb2 = xb - s * 0.08;
    box(m, Math.min(xb, xb2), fy + 0.46, zc - 0.22, Math.max(xb, xb2), fy + 1.12, zc + 0.22, pal.seat);
    box(m, xs - 0.04, fy, zc - 0.04, xs + 0.04, fy + 0.28, zc + 0.04, pal.rib);
  }

  /* THE SCIENCE STATION (SCIENCE) AND THE FLEET ROOM (FLEET): the shell and
   * the lights. What is in them is consolekit.js's; without that file, a
   * plain desk. */
  function deskRoomMesh(m, pal, fy, r, door, hw, h, depth) {
    var top = fy + h, cx = (r.x0 + r.x1) / 2;
    sideShell(m, pal, fy, r, door, top, pal.passWall, pal.passFloor);
    /* Forward of the console, so the light is on whoever sits at it and
     * not on the glass in front of them. */
    lightRun(m, [cx - 0.06, top - 0.006, r.z0 + 0.9], [cx + 0.06, top - 0.006, r.z0 + 0.9],
             [cx + 0.06, top - 0.006, r.z1 - 0.3], [cx - 0.06, top - 0.006, r.z1 - 0.3], pal.light, pal.ceil);
    if (!global.ConsoleKit) box(m, cx - hw, fy, r.z0, cx + hw, fy + 0.8, r.z0 + depth, pal.console);
  }

  /* WHAT THE CREW SIT AT (2026-12-24): the bridge stations, the turret's
   * seat and sight, the science station, and the linings of the rooms they
   * are in, all consolekit.js's, in one mesh for the ship. Its faces carry
   * a material each, which costs a mesh two more buffers, so they are kept
   * out of the big room mesh. A room built at the bridge's height and moved
   * down to its deck at the end has its furniture moved the same distance. */
  function kitMesh(pal, p, g, fy, dyMain) {
    var CK = global.ConsoleKit;
    if (!CK) return null;
    var m = CK.mesh();
    function dyOf(r) {
      if (p.decks && p.carZ) return r.deck === 'bridge' || p.deckY[r.deck] === undefined ? 0 : p.deckY[r.deck] - fy;
      return p.raised ? dyMain : 0;
    }
    function panes(r) { return (p.hullWindows || []).filter(function (w) { return !w.dropped && w.room === r.id; }); }
    var deck = roomByKind(p, 'bridgedeck');
    /* The floor the stations stand on is the one your feet are on there. On
     * a raised cockpit's hull that is the cockpit's (the Tallyman) or, with
     * a reactor block, the deck at the foot of the stair (the Longhaul):
     * taken for the cockpit's on both, her consoles stood 46 cm off the
     * floor. */
    var stF = p.raised && deck ? p.floorY + floorAt(p, 0, (deck.z0 + deck.z1) / 2) : fy;
    if (deck) CK.bridge(m, pal, { deck: deck, fy: stF, cy: g.ceilY + (stF - fy), sideX: g.sideX, stations: p.stations.filter(function (st) { return !st.cockpit; }), con: STATION_CON, tower: !!p.tower });
    p.stations.forEach(function (st) { CK.station(m, pal, { st: st, fy: st.cockpit ? fy : stF, sideX: g.sideX, con: STATION_CON, seat: STATION_SEAT, live: !!p.tower && !st.cockpit }); });
    var tr = roomByKind(p, 'turret'), tD = doorById(p, 'turret');
    if (tr && tD) {
      CK.lining(m, pal, { r: tr, fy: fy + dyOf(tr), top: fy + dyOf(tr) + QUARTERS_H, door: tD, style: 'gun', panes: panes(tr) });
      if (p.turrets[0]) CK.turretRoom(m, pal, { r: tr, fy: fy + dyOf(tr), top: fy + dyOf(tr) + QUARTERS_H, it: p.turrets[0] });
      p.turrets.forEach(function (it) { CK.turret(m, pal, { it: it, fy: fy + dyOf(tr) }); });
    }
    if (p.science) {
      var sr = roomById(p, p.science.room), sD = doorById(p, 'science'), sfy = fy + dyOf(sr);
      CK.lining(m, pal, { r: sr, fy: sfy, top: sfy + SCIENCE_H, door: sD, style: 'science', panes: panes(sr) });
      CK.science(m, pal, { r: sr, fy: sfy, top: sfy + SCIENCE_H, depth: SCIENCE_D, hw: p.science.hw, it: p.science.console, door: sD });
    }
    /* The fleet's desk in its room, or its console in the cockpit's wall,
     * which is on the cockpit's own floor whatever the deck is at. */
    if (p.fleet && p.fleet.hw) {
      var fr = roomById(p, p.fleet.room), fD = doorById(p, 'fleet'), ffy = fy + dyOf(fr);
      CK.lining(m, pal, { r: fr, fy: ffy, top: ffy + FLEET_H, door: fD, style: 'fleet', panes: panes(fr) });
      CK.fleet(m, pal, { r: fr, fy: ffy, top: ffy + FLEET_H, depth: FLEET_D, hw: p.fleet.hw, it: p.fleet.console, door: fD });
    } else if (p.fleet && p.fleet.cockpit) {
      CK.fleetWall(m, pal, { side: p.fleet.side, z: p.fleet.zc, fy: fy, sideX: g.sideX, hl: FLEET_WALL.hl, d: p.fleet.d, top: fleetWallTop(g) });
    }
    return m.f.length ? m : null;
  }

  /* The crew quarters: an inside-out room whose inboard wall has the door,
   * bunk stacks, lockers and the galley. */
  function quartersMesh(m, pal, fy, q, door, p) {
    var top = fy + QUARTERS_H;
    boxRoom(m, q.x0, fy, q.z0, q.x1, top, q.z1, pal.passWall, pal.passFloor, pal.ceil, ['x1']);
    sideDoorWall(m, q.x1, q.z0, q.z1, fy, top, door.zc, pal.passWall);
    /* Two lights down the ceiling over the aisle. */
    var ax = (q.x0 + BUNK_W + q.x1) / 2;
    lightRun(m, [ax - 0.05, top - 0.006, q.z0 + 0.4], [ax + 0.05, top - 0.006, q.z0 + 0.4],
         [ax + 0.05, top - 0.006, q.z1 - 0.4], [ax - 0.05, top - 0.006, q.z1 - 0.4], pal.light, pal.ceil);
    p.bunkAt.forEach(function (b) {
      var levels = b.two ? [0.28, 1.22] : [0.28];
      levels.forEach(function (y) {
        box(m, b.x0, fy + y, b.z0, b.x1, fy + y + 0.12, b.z1, pal.rib);
        box(m, b.x0 + 0.04, fy + y + 0.12, b.z0 + 0.04, b.x1 - 0.04, fy + y + 0.24, b.z1 - 0.04, pal.blanket || pal.seatPad);
        /* A reading lamp on the wall at the head of each bunk. */
        var xw = b.inboard ? b.x1 - 0.004 : b.x0 + 0.004;
        lightRun(m, [xw, fy + y + 0.55, b.z1 - 0.32], [xw, fy + y + 0.55, b.z1 - 0.18],
             [xw, fy + y + 0.62, b.z1 - 0.18], [xw, fy + y + 0.62, b.z1 - 0.32], pal.light, pal.ceil);
      });
      /* End boards, floor to the top of the stack, and the rail on the
       * upper bunk. */
      var yTop = fy + (b.two ? 1.85 : 0.9);
      [b.z0, b.z1].forEach(function (z) { box(m, b.x0, fy, z - 0.02, b.x1, yTop, z + 0.02, pal.locker); });
      if (b.two) {
        var xr = b.inboard ? b.x0 + 0.02 : b.x1 - 0.02;
        box(m, xr - 0.02, fy + 1.50, b.z0 + 0.3, xr + 0.02, fy + 1.54, b.z1 - 0.6, pal.rib);
      }
    });
    /* The galley across the aft end: a counter and a lit splashback. */
    var gx0 = q.x0 + BUNK_W, gx1 = p.bunkAt.some(function (b) { return b.inboard; }) ? q.x1 - BUNK_W : q.x1;
    box(m, gx0, fy, q.z0, gx1, fy + 0.92, q.z0 + 0.62, pal.console, pal.locker);
    quad(m, [gx0 + 0.05, fy + 1.05, q.z0 + 0.004], [gx1 - 0.05, fy + 1.05, q.z0 + 0.004],
         [gx1 - 0.05, fy + 1.12, q.z0 + 0.004], [gx0 + 0.05, fy + 1.12, q.z0 + 0.004], pal.trim);
    box(m, gx0 + 0.1, fy + 1.25, q.z0, gx1 - 0.1, fy + 1.85, q.z0 + 0.35, pal.locker);
    /* Lockers down the inboard wall aft of the door, when the bunks leave
     * it free. */
    if (!p.bunkAt.some(function (b) { return b.inboard; })) {
      var lz0 = q.z0 + 0.62, lz1 = door.zc - DOOR_HW - 0.15;
      for (var z = lz0; z + 0.55 <= lz1 + 1e-6; z += 0.6) {
        box(m, q.x1 - 0.4, fy, z, q.x1, fy + 1.95, z + 0.56, pal.locker);
        quad(m, [q.x1 - 0.404, fy + 1.0, z + 0.44], [q.x1 - 0.404, fy + 1.0, z + 0.48],
             [q.x1 - 0.404, fy + 1.2, z + 0.48], [q.x1 - 0.404, fy + 1.2, z + 0.44], pal.trim);
      }
    }
  }

  /* ---- the rooms added 2026-10-25 --------------------------------------- */
  /* The medbay's whites and its green: a cross is a protected emblem, so
   * the medbay says what it is with colour, as the medic's kit does. */
  var MEDCOL = { bed: '#7d868d', sheet: '#b4bdc3', cab: '#a3abb1', lit: '!#5fd08a', screen: '!#7fe0b0' };
  /* The drive's glow, by whose ship it is. */
  var DRIVE_GLOW = { civil: '!#ffb04a', navy: '!#7fb8ff', syndicate: '!#ff5a3c' };

  /* A wall of constant x from z0 to z1 with doorways centred at each of
   * `zcs`: the panels between them, and a lintel over each. */
  function wallDoors(m, x, z0, z1, y0, y1, zcs, col) {
    var cuts = zcs.slice().sort(function (a, b) { return a - b; });
    var dh = y0 + DOOR_H, at = z0;
    cuts.forEach(function (zc) {
      var a = zc - DOOR_HW, b = zc + DOOR_HW;
      if (a > at) quad(m, [x, y0, at], [x, y0, a], [x, y1, a], [x, y1, at], col);
      if (y1 > dh) quad(m, [x, dh, a], [x, dh, b], [x, y1, b], [x, y1, a], col);
      at = b;
    });
    if (z1 > at) quad(m, [x, y0, at], [x, y0, z1], [x, y1, z1], [x, y1, at], col);
  }

  /* A side room's shell: its walls with the door on the passage side,
   * and a light down the middle of the ceiling. */
  function sideShell(m, pal, fy, r, door, top, wall, floor, noCeil) {
    var inb = r.side < 0 ? 'x1' : 'x0', xIn = r.side < 0 ? r.x1 : r.x0;
    var skip = [inb];
    if (noCeil) skip.push('ceil');
    boxRoom(m, r.x0, fy, r.z0, r.x1, top, r.z1, wall, floor, pal.ceil, skip);
    sideDoorWall(m, xIn, r.z0, r.z1, fy, top, door.zc, wall);
  }

  /* THE TURRET: a seat per gunner, each under a glass dome let into the
   * ceiling, a sight on an arm in front of it. The dome is a pane like the
   * windows — drawn depth-only first, so the sky shows through it — and
   * the ceiling is cut round it, a tile per seat. */
  function turretMesh(m, portals, pal, fy, r, door, p) {
    var top = fy + QUARTERS_H;
    sideShell(m, pal, fy, r, door, top, pal.passWall, pal.passFloor, true);
    var seats = p.turrets.slice().sort(function (a, b) { return a.z - b.z; });
    var at = r.z0, N = 10;
    seats.forEach(function (st) {
      var a = st.z - TURRET_SEAT / 2, b = st.z + TURRET_SEAT / 2;
      if (a > at + 1e-6) quad(m, [r.x0, top, at], [r.x1, top, at], [r.x1, top, a], [r.x0, top, a], pal.ceil);
      var hole = [];
      for (var i = 0; i < N; i++) {
        var t = i / N * Math.PI * 2;
        hole.push([st.x + Math.cos(t) * DOME_R, st.z + Math.sin(t) * DOME_R]);
      }
      /* In the ceiling's plane: s along x, t along z. */
      frame(m, [0, top, 0], [1, 0, 0], [0, 0, 1], hole, [[r.x0, a], [r.x1, a], [r.x1, b], [r.x0, b]], pal.ceil);
      /* The glass: a low dome above the cut, depth-only. */
      var rings = [[1, 0], [0.82, 0.55], [0.42, 0.9]], H = DOME_R * 0.75;
      for (var k = 0; k + 1 < rings.length; k++) {
        for (var j = 0; j < N; j++) {
          var t0 = j / N * Math.PI * 2, t1 = (j + 1) / N * Math.PI * 2;
          var P = function (rr, t) { return [st.x + Math.cos(t) * DOME_R * rr[0], top + H * rr[1], st.z + Math.sin(t) * DOME_R * rr[0]]; };
          quad(portals, P(rings[k], t0), P(rings[k], t1), P(rings[k + 1], t1), P(rings[k + 1], t0), '#000000');
        }
      }
      var capR = rings[rings.length - 1];
      for (j = 0; j < N; j++) {
        var c0 = j / N * Math.PI * 2, c1 = (j + 1) / N * Math.PI * 2;
        tri(portals, [st.x, top + H, st.z],
            [st.x + Math.cos(c0) * DOME_R * capR[0], top + H * capR[1], st.z + Math.sin(c0) * DOME_R * capR[0]],
            [st.x + Math.cos(c1) * DOME_R * capR[0], top + H * capR[1], st.z + Math.sin(c1) * DOME_R * capR[0]], '#000000');
      }
      /* A lit ring round the cut, so the dome is found from the door. */
      for (j = 0; j < N; j++) {
        var u0 = j / N * Math.PI * 2, u1 = (j + 1) / N * Math.PI * 2, r0 = DOME_R + 0.01, r1 = DOME_R + 0.05;
        quad(m, [st.x + Math.cos(u0) * r0, top - 0.004, st.z + Math.sin(u0) * r0], [st.x + Math.cos(u1) * r0, top - 0.004, st.z + Math.sin(u1) * r0],
             [st.x + Math.cos(u1) * r1, top - 0.004, st.z + Math.sin(u1) * r1], [st.x + Math.cos(u0) * r1, top - 0.004, st.z + Math.sin(u0) * r1], pal.trim);
      }
      at = b;
      if (global.ConsoleKit) return;          // the seat and the sight are consolekit.js's (kitMesh)
      /* The seat on its post, facing forward. */
      var x = st.x, z = st.z;
      /* Seat height as the bridge stations', so a body sits in it the same. */
      box(m, x - 0.22, fy + 0.30, z - 0.24, x + 0.22, fy + 0.46, z + 0.20, pal.seat, pal.seatPad);
      box(m, x - 0.22, fy + 0.46, z - 0.32, x + 0.22, fy + 1.15, z - 0.24, pal.seat);
      box(m, x - 0.06, fy, z - 0.06, x + 0.06, fy + 0.30, z + 0.06, pal.rib);
      box(m, x - 0.30, fy, z - 0.30, x + 0.30, fy + 0.06, z + 0.30, pal.hazardDark);
      /* The sight on its arm, in front of the gunner's face, and its grips. */
      box(m, x - 0.04, fy, z + 0.50, x + 0.04, fy + 1.02, z + 0.58, pal.rib);
      box(m, x - 0.20, fy + 1.02, z + 0.38, x + 0.20, fy + 1.28, z + 0.60, pal.console);
      quad(m, [x - 0.15, fy + 1.06, z + 0.376], [x + 0.15, fy + 1.06, z + 0.376], [x + 0.15, fy + 1.24, z + 0.376], [x - 0.15, fy + 1.24, z + 0.376], '!#c0392b');
      box(m, x - 0.30, fy + 0.86, z + 0.36, x - 0.20, fy + 0.98, z + 0.46, pal.seatPad);
      box(m, x + 0.20, fy + 0.86, z + 0.36, x + 0.30, fy + 0.98, z + 0.46, pal.seatPad);
    });
    if (r.z1 > at + 1e-6) quad(m, [r.x0, top, at], [r.x1, top, at], [r.x1, top, r.z1], [r.x0, top, r.z1], pal.ceil);
    /* A strip of light along the inboard side, clear of the domes. */
    var lx = r.x1 - 0.35;
    lightRun(m, [lx - 0.04, top - 0.006, r.z0 + 0.3], [lx + 0.04, top - 0.006, r.z0 + 0.3],
         [lx + 0.04, top - 0.006, r.z1 - 0.3], [lx - 0.04, top - 0.006, r.z1 - 0.3], pal.light, pal.ceil);
  }

  /* THE MEDBAY: beds down the outboard wall with a screen over each, a
   * cabinet on the inboard wall, the room lit whiter than the rest. */
  /* ---- THE AIRLOCK AND ITS RAMP (2026-10-26) --------------------------------
   * The room: walls, ceiling, the inner door's wall, and a floor laid round
   * the ramp's well. The controls on the outboard wall at the landing, with
   * their lamp as two little meshes (green: the room is at the outside's
   * pressure and the way out is yours; red: sealed to the ship). */
  /* How far the hazard rim round the well stands off the floor, m. The
   * well's walls come up to it too (render.js rampExterior), or the rim's
   * edge shows under itself from down the ramp. */
  var WELL_RIM = 0.004;
  function airlockMesh(m, pal, fy, r, door, rp) {
    var top = fy + LOCK_H;
    boxRoom(m, r.x0, fy, r.z0, r.x1, top, r.z1, pal.lockWall, pal.passFloor, pal.ceil, ['x1', 'floor']);
    sideDoorWall(m, r.x1, r.z0, r.z1, fy, top, door.zc, pal.lockWall);
    var y = fy, F = pal.passFloor;
    /* Round the well: the landing forward of it, a strip aft, and the two
     * walkways down its sides. */
    quad(m, [r.x0, y, rp.hinge], [r.x1, y, rp.hinge], [r.x1, y, r.z1], [r.x0, y, r.z1], F);
    if (rp.foot > r.z0) quad(m, [r.x0, y, r.z0], [r.x1, y, r.z0], [r.x1, y, rp.foot], [r.x0, y, rp.foot], F);
    if (rp.x0 > r.x0) quad(m, [r.x0, y, rp.foot], [rp.x0, y, rp.foot], [rp.x0, y, rp.hinge], [r.x0, y, rp.hinge], F);
    if (r.x1 > rp.x1) quad(m, [rp.x1, y, rp.foot], [r.x1, y, rp.foot], [r.x1, y, rp.hinge], [rp.x1, y, rp.hinge], F);
    /* A hazard rim round the well, so its edge is the thing you see. It
     * starts a hair (`k`) back from the well's edge: sharing that edge with
     * the wall that hides it from below, single pixels of it leaked. */
    var e = 0.07, k = 0.003, yy = y + WELL_RIM;
    quad(m, [rp.x0 - e, yy, rp.hinge + k], [rp.x1 + e, yy, rp.hinge + k], [rp.x1 + e, yy, rp.hinge + e], [rp.x0 - e, yy, rp.hinge + e], pal.hazard);
    quad(m, [rp.x0 - e, yy, rp.foot - e], [rp.x1 + e, yy, rp.foot - e], [rp.x1 + e, yy, rp.foot - k], [rp.x0 - e, yy, rp.foot - k], pal.hazard);
    quad(m, [rp.x0 - e, yy, rp.foot - k], [rp.x0 - k, yy, rp.foot - k], [rp.x0 - k, yy, rp.hinge + k], [rp.x0 - e, yy, rp.hinge + k], pal.hazard);
    quad(m, [rp.x1 + k, yy, rp.foot - k], [rp.x1 + e, yy, rp.foot - k], [rp.x1 + e, yy, rp.hinge + k], [rp.x1 + k, yy, rp.hinge + k], pal.hazard);
    /* Chevrons across the landing. */
    for (var i = 0; i < 3; i++) {
      var zc = rp.hinge + 0.25 + i * 0.4;
      if (zc + 0.16 > r.z1 - 0.1) break;
      quad(m, [r.x0 + 0.2, yy, zc], [r.x1 - 0.2, yy, zc], [r.x1 - 0.2, yy, zc + 0.16], [r.x0 + 0.2, yy, zc + 0.16],
           i % 2 ? pal.hazardDark : pal.hazard);
    }
    /* Lights down the ceiling, over the landing and the well. */
    var xc = (r.x0 + r.x1) / 2;
    lightRun(m, [xc - 0.08, top - 0.01, r.z0 + 0.3], [xc + 0.08, top - 0.01, r.z0 + 0.3],
         [xc + 0.08, top - 0.01, r.z1 - 0.3], [xc - 0.08, top - 0.01, r.z1 - 0.3], pal.light, pal.ceil);
    /* The controls: a housing on the outboard wall, its screen, and the
     * lamp over it. */
    /* Its back a few millimetres off the wall (2026-12-12): flush, the
     * housing's hidden back face was the wall's own plane in another
     * colour, and its edges shimmered against it. */
    var hz = door.zc, hx = r.x0 + 0.005;
    box(m, r.x0 + 0.003, fy + 1.05, hz - 0.22, r.x0 + 0.08, fy + 1.55, hz + 0.22, pal.jamb);
    quad(m, [hx + 0.08, fy + 1.12, hz - 0.17], [hx + 0.08, fy + 1.12, hz + 0.17],
         [hx + 0.08, fy + 1.48, hz + 0.17], [hx + 0.08, fy + 1.48, hz - 0.17], pal.trim);
    /* Its placards (2026-12-12, Astra: small signage beside every
     * control): what it is over the housing, what it does under it. */
    plate(m, [hx + 0.006, fy + 1.625, hz], [1, 0, 0], 'AIRLOCK', 0.008);
    plate(m, [hx + 0.006, fy + 0.975, hz], [1, 0, 0], 'BOARD / DISEMBARK', 0.0065);
    var lampAt = [hx + 0.01, fy + 1.75, hz];
    var lampOk = mesh(), lampNo = mesh();
    [[lampOk, pal.hatchLit], [lampNo, pal.hatchShut]].forEach(function (pr) {
      quad(pr[0], [lampAt[0], lampAt[1] - 0.05, lampAt[2] - 0.12], [lampAt[0], lampAt[1] - 0.05, lampAt[2] + 0.12],
           [lampAt[0], lampAt[1] + 0.05, lampAt[2] + 0.12], [lampAt[0], lampAt[1] + 0.05, lampAt[2] - 0.12], pr[1]);
    });
    return { lampOk: lampOk, lampNo: lampNo };
  }

  /* The ramp at `t` (0 raised and sealed, 1 down on the ground), in the
   * room's metres. A ramp or a stair turns about its hinge, the landing's
   * aft edge, so its far end drops through the belly; a lift platform
   * comes straight down. Treads every step, a hazard edge, rails both
   * sides. Built for a handful of t a second while it moves; the caller
   * keeps the result while it does not. */
  function rampPoint(rp, fy, t, x, y, z) {
    if (rp.mode === 'lift') return [x, y - rp.drop * t, z];
    var a = rp.angle * t, dz = z - rp.hinge, dy = y - fy;
    return [x, fy + dy * Math.cos(a) + dz * Math.sin(a), rp.hinge + dz * Math.cos(a) - dy * Math.sin(a)];
  }
  /* CLEAR OF ITS WELL (2026-12-12, Astra's playtest of the Crawler's
   * airlock). The slab was cut to the well's exact size, so its sides and
   * its hazard-yellow foot lay in the very planes of the well's walls -
   * the bay's, drawn with her outside (render.js rampExterior) - and as a
   * lift's platform rode down past them the two fought for every pixel:
   * the black and yellow sawtooth she saw. It stands RAMP_GAP in from the
   * well on its sides and its foot now, a real clearance, so it never
   * shares a plane with a wall. The hinge end has no face of its own. */
  var RAMP_GAP = 0.015;
  function rampMesh(pal, rp, fy, t) {
    var m = mesh();
    var P = function (x, y, z) { return rampPoint(rp, fy, t, x, y, z); };
    var g = RAMP_GAP, dz = rp.hinge >= rp.foot ? g : -g;
    var x0 = rp.x0 + g, x1 = rp.x1 - g, z1 = rp.hinge, z0 = rp.foot + dz, th = 0.12;
    /* The slab: its walking face, its underside (the seal, seen from
     * outside), and the edges. */
    quad(m, P(x0, fy, z0), P(x1, fy, z0), P(x1, fy, z1), P(x0, fy, z1), pal.passFloor);
    quad(m, P(x0, fy - th, z0), P(x0, fy - th, z1), P(x1, fy - th, z1), P(x1, fy - th, z0), pal.hatch);
    quad(m, P(x0, fy - th, z0), P(x1, fy - th, z0), P(x1, fy, z0), P(x0, fy, z0), pal.hazard);
    quad(m, P(x0, fy - th, z0), P(x0, fy, z0), P(x0, fy, z1), P(x0, fy - th, z1), pal.hatch);
    quad(m, P(x1, fy - th, z0), P(x1, fy - th, z1), P(x1, fy, z1), P(x1, fy, z0), pal.hatch);
    /* Treads: a step's worth of grip every 0.3 m, so a slope reads as
     * something you climb. */
    var yy = fy + 0.006;
    for (var z = z1 - 0.15; z > z0 + 0.1; z -= 0.3) {
      quad(m, P(x0 + 0.06, yy, z - 0.05), P(x1 - 0.06, yy, z - 0.05), P(x1 - 0.06, yy, z), P(x0 + 0.06, yy, z), pal.rib);
    }
    quad(m, P(x0, yy, z0), P(x0 + 0.06, yy, z0), P(x0 + 0.06, yy, z1), P(x0, yy, z1), pal.hazard);
    quad(m, P(x1 - 0.06, yy, z0), P(x1, yy, z0), P(x1, yy, z1), P(x1 - 0.06, yy, z1), pal.hazard);
    /* The rails, which fold flat with it when it is up. SOLID (2026-10-31):
     * each post and each handrail was one flat quad, a plane with no
     * thickness, so from the ramp itself - looking along a rail - it was
     * seen edge-on and shimmered as a line of broken pixels (Astra: "ensure
     * that ramp structures aren't width 0"). Every one is a box now. */
    /* No face of a post in a face of the rail or the slab (2026-12-12):
     * the posts were the handrail's own width and ran up to its top, and
     * stood with their feet in the walking face - three planes each shared
     * by two colours, which shimmer. Now a post is a little slimmer than
     * the rail, stands a hair off the slab and ends inside the rail. And
     * no rails until there is a post's worth of them: the rail no taller
     * than itself hung down through the slab. */
    var rh = 0.9 * Math.min(1, t * 1.5);
    if (t > 0.02 && rh > 0.08) {
      [x0 + 0.04, x1 - 0.04].forEach(function (xr) {
        for (var zp = z1 - 0.2; zp > z0 + 0.1; zp -= 1.2) {
          rampBox(m, P, xr - 0.02, fy + 0.002, zp - 0.02, xr + 0.02, fy + rh - 0.025, zp + 0.02, pal.rib);
        }
        rampBox(m, P, xr - 0.025, fy + rh - 0.05, z0 + 0.1, xr + 0.025, fy + rh, z1 - 0.2, pal.trim);
      });
    }
    /* A lift's own control rides it (render.js outsidePlan puts its item
     * at the platform's middle, 0.4 m off the hinge): it had none drawn, a
     * prompt over bare deck. A post, lettered LIFT (2026-12-12). */
    if (rp.mode === 'lift') {
      var cp = mesh();
      controlPost(cp, pal, rp.xc !== undefined ? rp.xc : (rp.x0 + rp.x1) / 2, fy, rp.hinge - 0.4, 'LIFT');
      cp.v = cp.v.map(function (v) { return P(v[0], v[1], v[2]); });
      var nb = m.v.length;
      cp.v.forEach(function (v) { m.v.push(v); });
      cp.f.forEach(function (fc, i) { m.f.push(fc.map(function (ix) { return ix + nb; })); m.c.push(cp.c[i]); });
    }
    return m;
  }
  /* A CONTROL ON A POST (2026-12-12): the ramp's post on the ground and a
   * lift's on its platform were items with a prompt and nothing drawn, so
   * "Ramp controls" hung over empty ground. A slim post to waist height, a
   * head with a lit face, and its name lettered on all four sides of the
   * head so it reads from wherever you walk up to it. `y` is the floor or
   * ground it stands on, in whatever metres the caller builds in. */
  function controlPost(m, pal, x, y, z, text) {
    var col = pal.jamb || pal.console || '#3a424c';
    /* A hair off the floor and up inside the head, so no face of the post
     * lies in the floor's plane or the head's (lockroom.test: two colours
     * in one plane shimmer). */
    box(m, x - 0.045, y + 0.004, z - 0.045, x + 0.045, y + 0.97, z + 0.045, pal.rib || col);
    box(m, x - 0.15, y + 0.95, z - 0.15, x + 0.15, y + 1.25, z + 0.15, col);
    quad(m, [x - 0.11, y + 1.2505, z - 0.11], [x + 0.11, y + 1.2505, z - 0.11], [x + 0.11, y + 1.2505, z + 0.11], [x - 0.11, y + 1.2505, z + 0.11], pal.trim || '!#7fd0ff');
    var px = Math.min(0.012, 0.24 / (String(text).length * 4));
    [[0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0]].forEach(function (n) {
      plate(m, [x + n[0] * 0.152, y + 1.1, z + n[2] * 0.152], n, text, px);
    });
  }
  /* A box in the ramp's own frame: its eight corners through `P`, which
   * lays the ramp down at its angle. Six faces, so it has thickness from
   * every side. */
  function rampBox(m, P, x0, y0, z0, x1, y1, z1, col) {
    var a = P(x0, y0, z0), b = P(x1, y0, z0), c = P(x1, y0, z1), d = P(x0, y0, z1);
    var e = P(x0, y1, z0), f = P(x1, y1, z0), g = P(x1, y1, z1), h = P(x0, y1, z1);
    quad(m, e, f, g, h, col);      // top
    quad(m, a, d, c, b, col);      // bottom
    quad(m, a, b, f, e, col);      // foot end
    quad(m, d, h, g, c, col);      // hinge end
    quad(m, a, e, h, d, col);      // outboard
    quad(m, b, c, g, f, col);      // inboard
  }

  /* Where your feet are on the ramp, in the room's metres: the height of
   * its walking face under (x, z) at `t`, or null if (x, z) is not over it
   * as it lies now. */
  function rampFloor(rp, fy, t, x, z) {
    if (!rp || x < rp.x0 || x > rp.x1) return null;
    if (rp.mode === 'lift') return (z <= rp.hinge && z >= rp.foot) ? fy - rp.drop * t : null;
    var a = rp.angle * t, run = rp.len * Math.cos(a);
    if (z > rp.hinge || z < rp.hinge - run) return null;
    return fy + (z - rp.hinge) * Math.tan(a);
  }

  function medbayMesh(m, pal, fy, r, door, p) {
    var top = fy + QUARTERS_H;
    sideShell(m, pal, fy, r, door, top, pal.passWall, pal.passFloor);
    var cx = (r.x0 + r.x1) / 2;
    lightRun(m, [cx - 0.3, top - 0.006, r.z0 + 0.3], [cx + 0.3, top - 0.006, r.z0 + 0.3],
         [cx + 0.3, top - 0.006, r.z1 - 0.3], [cx - 0.3, top - 0.006, r.z1 - 0.3], pal.light, pal.ceil);
    p.beds.forEach(function (b) {
      box(m, b.x0, fy, b.z0, b.x1, fy + 0.62, b.z1, MEDCOL.bed);
      box(m, b.x0 + 0.05, fy + 0.62, b.z0 + 0.05, b.x1 - 0.05, fy + 0.72, b.z1 - 0.05, MEDCOL.sheet);
      box(m, b.x0 + 0.1, fy + 0.72, b.z1 - 0.45, b.x1 - 0.1, fy + 0.8, b.z1 - 0.1, MEDCOL.sheet);
      /* The vitals screen on the wall at the head of the bed. */
      var xw = b.x1 - 0.004;
      quad(m, [xw, fy + 1.2, b.z1 - 0.8], [xw, fy + 1.2, b.z1 - 0.2], [xw, fy + 1.6, b.z1 - 0.2], [xw, fy + 1.6, b.z1 - 0.8], MEDCOL.screen);
      /* And the lamp over it, hung from the ceiling on its rod. */
      box(m, (b.x0 + b.x1) / 2 - 0.15, top - 0.5, b.z1 - 0.9, (b.x0 + b.x1) / 2 + 0.15, top - 0.42, b.z1 - 0.6, pal.rib);
      box(m, (b.x0 + b.x1) / 2 - 0.02, top - 0.42, b.z1 - 0.77, (b.x0 + b.x1) / 2 + 0.02, top, b.z1 - 0.73, pal.rib);
      lightRun(m, [(b.x0 + b.x1) / 2 - 0.12, top - 0.504, b.z1 - 0.87], [(b.x0 + b.x1) / 2 + 0.12, top - 0.504, b.z1 - 0.87],
           [(b.x0 + b.x1) / 2 + 0.12, top - 0.504, b.z1 - 0.63], [(b.x0 + b.x1) / 2 - 0.12, top - 0.504, b.z1 - 0.63], pal.light, pal.ceil);
    });
    var cab = p.items.filter(function (it) { return it.kind === 'medcab'; })[0];
    if (cab) {
      var c = cab.counter;
      box(m, c[0], fy, c[1], c[2], fy + 1.9, c[3], MEDCOL.cab);
      quad(m, [c[2] + 0.004, fy + 1.55, c[1] + 0.05], [c[2] + 0.004, fy + 1.55, c[3] - 0.05],
           [c[2] + 0.004, fy + 1.62, c[3] - 0.05], [c[2] + 0.004, fy + 1.62, c[1] + 0.05], MEDCOL.lit);
      quad(m, [c[2] + 0.004, fy + 0.05, (c[1] + c[3]) / 2 - 0.004], [c[2] + 0.004, fy + 0.05, (c[1] + c[3]) / 2 + 0.004],
           [c[2] + 0.004, fy + 1.85, (c[1] + c[3]) / 2 + 0.004], [c[2] + 0.004, fy + 1.85, (c[1] + c[3]) / 2 - 0.004], pal.rib);
    }
  }

  /* THE ENGINE ROOM: the drive trunk down the outboard wall with its
   * glowing inspection bands, pipe runs overhead, the console on the aft
   * wall, grating stripes underfoot. Taller than the passage. */
  function engineMesh(m, pal, fy, r, door, p) {
    var top = fy + ENGINE_H, dr = p.drive;
    sideShell(m, pal, fy, r, door, top, pal.lockWall, pal.passFloor);
    var glow = DRIVE_GLOW[p.palette] || DRIVE_GLOW.civil;
    if (dr) {
      box(m, dr.x0, fy, dr.z0, dr.x1, top - 0.35, dr.z1, pal.bulk, pal.overhead);
      var span = dr.z1 - dr.z0;
      for (var i = 0; i < dr.bands; i++) {
        var zb = dr.z0 + span * (i + 1) / (dr.bands + 1), xf = dr.x0 - 0.004;
        quad(m, [xf, fy + 0.3, zb - 0.06], [xf, fy + 0.3, zb + 0.06], [xf, top - 0.6, zb + 0.06], [xf, top - 0.6, zb - 0.06], glow);
        box(m, dr.x0 - 0.04, fy + 0.25, zb - 0.14, dr.x0, top - 0.55, zb - 0.1, pal.rib);
        box(m, dr.x0 - 0.04, fy + 0.25, zb + 0.1, dr.x0, top - 0.55, zb + 0.14, pal.rib);
      }
      /* Two pipes from the trunk across the ceiling into the inboard wall. */
      [r.z0 + 0.6, r.z1 - 0.6].forEach(function (zp) {
        box(m, r.x0, top - 0.3, zp - 0.07, dr.x0, top - 0.16, zp + 0.07, pal.rib);
      });
    }
    var con = p.items.filter(function (it) { return it.kind === 'engine'; })[0];
    if (con) {
      var c = con.counter, dy = fy + 0.84;
      box(m, c[0], fy, c[1], c[2], dy, c[3], pal.console);
      quad(m, [c[0], dy, c[3]], [c[2], dy, c[3]], [c[2], fy + 1.6, c[1] + 0.06], [c[0], fy + 1.6, c[1] + 0.06], pal.console);
      var w = c[2] - c[0];
      function onFace(u, v) { return [c[0] + w * u, dy + (fy + 1.6 - dy) * v, c[3] + (c[1] + 0.06 - c[3]) * v + 0.006]; }
      quad(m, onFace(0.06, 0.25), onFace(0.48, 0.25), onFace(0.48, 0.8), onFace(0.06, 0.8), '!#b07a22');
      quad(m, onFace(0.54, 0.25), onFace(0.94, 0.25), onFace(0.94, 0.8), onFace(0.54, 0.8), glow);
    }
    for (var z = r.z0 + 0.4; z < r.z1 - 0.2; z += 0.5) {
      var xg1 = dr ? dr.x0 - 0.1 : r.x1 - 0.1;
      quad(m, [r.x0 + 0.1, fy + 0.003, z], [xg1, fy + 0.003, z], [xg1, fy + 0.003, z + 0.04], [r.x0 + 0.1, fy + 0.003, z + 0.04], pal.rib);
    }
    var lx = (r.x0 + (dr ? dr.x0 : r.x1)) / 2;
    lightRun(m, [lx - 0.05, top - 0.006, r.z0 + 0.3], [lx + 0.05, top - 0.006, r.z0 + 0.3],
         [lx + 0.05, top - 0.006, r.z1 - 0.3], [lx - 0.05, top - 0.006, r.z1 - 0.3], pal.light, pal.ceil);
  }

  /* ---- LIFE SUPPORT'S MESHES (2026-11-09) ----------------------------------
   * What it is at a glance: scrubber cabinets with their louvres and a lamp
   * each, their pipes up into a duct along the deckhead, oxygen and
   * nitrogen in a strapped rack, and the console with a lit screen. Every
   * part stands on the floor or hangs off a wall or the deckhead it
   * touches - nothing in the air. The bottles wear the gas colours a real
   * one does (oxygen's shoulder white-and-green, nitrogen's black), whose
   * ever the ship is: a safety colour is not livery. */
  var LSCOL = { o2: '#c9d0d4', o2band: '#2f9a5e', n2: '#5b6168', n2band: '#141518', valve: '#8a7a52',
                louvre: '#121519', lamp: '!#6fe0a0', duct: '#4a5561' };
  var LS_SCREEN = { civil: '!#3fb8a8', navy: '!#5fb0e8', syndicate: '!#d0463c' };
  function roomById(p, id) {
    for (var i = 0; i < p.rooms.length; i++) if (p.rooms[i].id === id) return p.rooms[i];
    return null;
  }
  /* THE CONSOLE'S SCREEN, for whoever draws on it (2026-11-09): its four
   * corners in the cockpit's metres, as stationScreen gives a station's -
   * top-left, top-right, bottom-right, bottom-left as seen by whoever
   * works it, a hair prouder of the face than the lit block meshes() puts
   * there, so a panel drawn on it is never under it. Every life support
   * console is on its room's aft wall and worked facing aft, so its left
   * is +x. `fy` is the floor it stands on: the deck's (plan.floorY, or
   * plan.deckY.main on a decked hull) plus the item's `floorDy` (an S
   * crawlspace's is the cockpit's floor, `rise` up). Pixels as a station's
   * (STATION_SCREEN_PX), so a page laid out for one lays out on it. */
  function lifeSupportScreen(it, fy, off) {
    var c = it.counter, x0 = it.conX ? it.conX[0] : c[0], x1 = it.conX ? it.conX[1] : c[2];
    var dy = fy + it.desk, ty = fy + it.top, zf = c[3], zb = c[1] + 0.06;
    var ny = zf - zb, nz = ty - dy, nl = Math.sqrt(ny * ny + nz * nz) || 1, o = off === undefined ? 0.012 : off;
    function onFace(u, v) {
      return [x0 + (x1 - x0) * u, dy + (ty - dy) * v + ny / nl * o, zf + (zb - zf) * v + nz / nl * o];
    }
    var mu = 0.07, top = 0.86, bot = 0.24;
    return [onFace(1 - mu, top), onFace(mu, top), onFace(mu, bot), onFace(1 - mu, bot)];
  }
  /* The console: a pedestal to the desk, a face sloping up and back to the
   * wall, cheeks either side so it is a housing and not a sheet, a lit
   * screen and a row of keys along the desk's edge. */
  function lsConsole(m, pal, fy, it, glow) {
    var c = it.counter, x0 = it.conX ? it.conX[0] : c[0], x1 = it.conX ? it.conX[1] : c[2];
    var dy = fy + it.desk, ty = fy + it.top, zf = c[3], zb = c[1] + 0.06;
    box(m, x0, fy, c[1], x1, dy, zf, pal.console);
    quad(m, [x0, dy, zf], [x1, dy, zf], [x1, ty, zb], [x0, ty, zb], pal.console);
    [x0, x1].forEach(function (x) {
      tri(m, [x, dy, zf], [x, ty, zb], [x, dy, c[1]], pal.console);
      tri(m, [x, dy, c[1]], [x, ty, zb], [x, ty, c[1]], pal.console);
    });
    /* Its top, back to the wall it stands against (no back face: that is
     * the wall's, and a second one there would only fight it). */
    quad(m, [x0, ty, c[1]], [x1, ty, c[1]], [x1, ty, zb], [x0, ty, zb], pal.console);
    /* The screen: dark glass with its readout as lit rows on it, not one
     * slab of the lit colour. Seen from the crawlspace a full-bright quad
     * filled the view (2026-11-09). Static rows: the live numbers are on
     * the console page E opens (main.js drawLsConsole). */
    var s = lifeSupportScreen(it, fy, 0.006);
    quad(m, s[0], s[1], s[2], s[3], '!#06161a');
    var lerp3 = function (a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; };
    var sr = lifeSupportScreen(it, fy, 0.009);
    var rows = [0.92, 0.55, 0.78, 0.66, 0.84, 0.4];          // a title bar and five systems, as fractions of the width
    for (var ri = 0; ri < rows.length; ri++) {
      var v0 = 0.10 + ri * 0.14, v1 = v0 + (ri === 0 ? 0.08 : 0.05);
      var L0 = lerp3(sr[0], sr[3], v0), R0 = lerp3(sr[1], sr[2], v0);
      var L1 = lerp3(sr[0], sr[3], v1), R1 = lerp3(sr[1], sr[2], v1);
      var f = rows[ri];
      quad(m, lerp3(L0, R0, 0.06), lerp3(L0, R0, 0.06 + 0.88 * f), lerp3(L1, R1, 0.06 + 0.88 * f), lerp3(L1, R1, 0.06), glow);
    }
    /* Keys along the desk's front edge, and a kick-plate. */
    quad(m, [x0 + 0.05, dy - 0.06, zf + 0.003], [x1 - 0.05, dy - 0.06, zf + 0.003], [x1 - 0.05, dy - 0.03, zf + 0.003], [x0 + 0.05, dy - 0.03, zf + 0.003], pal.trim);
    quad(m, [x0, fy + 0.002, zf + 0.002], [x1, fy + 0.002, zf + 0.002], [x1, fy + 0.08, zf + 0.002], [x0, fy + 0.08, zf + 0.002], pal.hazardDark);
  }
  /* A bottle standing on end: eight sides, a shoulder band, a neck and a
   * valve, on the floor at `y0`. */
  function bottleUp(m, cx, cz, r, y0, h, body, band) {
    var N = 8, y1 = y0 + h - 0.16, i;
    var ring = function (rr, y) { var a = []; for (i = 0; i < N; i++) { var t = i / N * Math.PI * 2; a.push([cx + Math.cos(t) * rr, y, cz + Math.sin(t) * rr]); } return a; };
    var lo = ring(r, y0), mid = ring(r, y1 - 0.12), hi = ring(r, y1), sh = ring(r * 0.45, y1 + 0.1);
    for (i = 0; i < N; i++) {
      var j = (i + 1) % N;
      quad(m, lo[i], lo[j], mid[j], mid[i], body);
      quad(m, mid[i], mid[j], hi[j], hi[i], band);
      quad(m, hi[i], hi[j], sh[j], sh[i], band);
    }
    fan(m, sh, band);
    box(m, cx - 0.025, y1 + 0.1, cz - 0.025, cx + 0.025, y0 + h - 0.03, cz + 0.025, LSCOL.valve);
    box(m, cx - 0.05, y0 + h - 0.03, cz - 0.012, cx + 0.05, y0 + h, cz + 0.012, LSCOL.valve);
  }
  /* A bottle lying fore and aft, its valve forward: eight sides and a cap. */
  function bottleFlat(m, cx, cy, z0, z1, r, body, band) {
    var N = 8, i, ring = function (rr, z) { var a = []; for (i = 0; i < N; i++) { var t = i / N * Math.PI * 2; a.push([cx + Math.cos(t) * rr, cy + Math.sin(t) * rr, z]); } return a; };
    var a = ring(r, z0), b = ring(r, z1 - 0.18), c = ring(r, z1 - 0.1), d = ring(r * 0.45, z1 - 0.02);
    for (i = 0; i < N; i++) {
      var j = (i + 1) % N;
      quad(m, a[i], a[j], b[j], b[i], body);
      quad(m, b[i], b[j], c[j], c[i], band);
      quad(m, c[i], c[j], d[j], d[i], band);
    }
    fan(m, a, body); fan(m, d, band);
    box(m, cx - 0.02, cy - 0.02, z1 - 0.02, cx + 0.02, cy + 0.02, z1 + 0.06, LSCOL.valve);
  }
  /* A scrubber cabinet's front, the face at `x` looking along -s·x: four
   * louvres, a lamp, and a label strip. */
  function scrubFace(m, pal, x, fy, z0, z1, yTop) {
    for (var k = 0; k < 4; k++) {
      var y = fy + 0.45 + k * 0.16;
      if (y + 0.09 > yTop - 0.35) break;
      quad(m, [x, y, z0 + 0.08], [x, y, z1 - 0.08], [x, y + 0.09, z1 - 0.08], [x, y + 0.09, z0 + 0.08], LSCOL.louvre);
    }
    var zl = (z0 + z1) / 2;
    quad(m, [x, yTop - 0.3, zl - 0.04], [x, yTop - 0.3, zl + 0.04], [x, yTop - 0.22, zl + 0.04], [x, yTop - 0.22, zl - 0.04], LSCOL.lamp);
    quad(m, [x, yTop - 0.16, z0 + 0.06], [x, yTop - 0.16, z1 - 0.06], [x, yTop - 0.12, z1 - 0.06], [x, yTop - 0.12, z0 + 0.06], pal.trim);
  }

  /* THE RADIO ROOM (2026-12-19). Astra: "an instrument you interact with
   * on the top deck ... basically an email inbox and live-chat between
   * your ship and a rival or other ships." So it should read from the
   * door as a place where a set lives and somebody sits: a desk across
   * the aft wall with the set standing on it (its screen a list, as an
   * inbox is, and a grille beside it for the voice), and on the wall
   * across from the door a rack of three sets with their lamps, a cable
   * trunk from it up through the deckhead to wherever the aerial is.
   *
   * The rack is furniture a walker can pass through (it is no `counter`:
   * in a booth 1.1 m wide a second obstacle would leave no floor), so it
   * is drawn SHALLOW where the room is narrow - 0.12 m under 1.5 m wide,
   * 0.3 m otherwise - and what a body walks through is a hand's depth of
   * panel and not a cabinet.
   *
   * A lift hull's is off the lobby and is built there, on the bridge
   * deck (`lobbyRadio`); every other hull's is off the passage. */
  function lobbyRadio(p) {
    if (!p.radio || !p.decks || !p.carZ) return null;
    var d = doorById(p, 'radio');
    return d && d.a === 'lobby' ? roomById(p, p.radio.room) : null;
  }
  var RADIO_AMBER = '!#ffb04a';
  function radioRoomMesh(m, pal, fy, r, door, p) {
    var top = fy + RADIO_H, it = p.radio.console, c = it.counter;
    var glow = LS_SCREEN[p.palette] || LS_SCREEN.civil;
    sideShell(m, pal, fy, r, door, top, pal.lockWall, pal.passFloor);
    var cx = (r.x0 + r.x1) / 2;
    lightRun(m, [cx - 0.06, top - 0.006, r.z0 + 0.3], [cx + 0.06, top - 0.006, r.z0 + 0.3],
             [cx + 0.06, top - 0.006, r.z1 - 0.3], [cx - 0.06, top - 0.006, r.z1 - 0.3], pal.light, pal.ceil);
    /* THE DESK: a top on two pedestals with a kneehole between, across the
     * aft wall at the item's `counter`. */
    var x0 = c[0], x1 = c[2], dy = fy + it.desk, zf = c[3], zw = c[1];
    box(m, x0, dy - 0.05, zw, x1, dy, zf, pal.console, pal.bulk);
    box(m, x0, fy, zw, x0 + 0.1, dy - 0.05, zf - 0.03, pal.console);
    box(m, x1 - 0.1, fy, zw, x1, dy - 0.05, zf - 0.03, pal.console);
    quad(m, [x0 + 0.1, fy, zw + 0.02], [x1 - 0.1, fy, zw + 0.02], [x1 - 0.1, dy - 0.05, zw + 0.02], [x0 + 0.1, dy - 0.05, zw + 0.02], pal.jamb);
    quad(m, [x0, fy + 0.002, zf + 0.002], [x0 + 0.1, fy + 0.002, zf + 0.002], [x0 + 0.1, fy + 0.08, zf + 0.002], [x0, fy + 0.08, zf + 0.002], pal.hazardDark);
    quad(m, [x1 - 0.1, fy + 0.002, zf + 0.002], [x1, fy + 0.002, zf + 0.002], [x1, fy + 0.08, zf + 0.002], [x1 - 0.1, fy + 0.08, zf + 0.002], pal.hazardDark);
    /* THE SET, standing on the desk against the wall: a housing with a
     * face raked back to it, cheeks either side. */
    var ty = fy + it.top, sf = zw + 0.24, sb = zw + 0.08;
    quad(m, [x0, dy, sf], [x1, dy, sf], [x1, ty, sb], [x0, ty, sb], pal.console);
    [x0, x1].forEach(function (x) {
      tri(m, [x, dy, sf], [x, ty, sb], [x, dy, zw], pal.console);
      tri(m, [x, dy, zw], [x, ty, sb], [x, ty, zw], pal.console);
    });
    quad(m, [x0, ty, zw], [x1, ty, zw], [x1, ty, sb], [x0, ty, sb], pal.bulk);
    /* A point on the set's face: u across it from your left as you face
     * it (+x), v up it; lifted `o` off the face so nothing shares its
     * plane. */
    var ny = sf - sb, nz = ty - dy, nl = Math.sqrt(ny * ny + nz * nz) || 1;
    function onFace(u, v, o) { return [x1 + (x0 - x1) * u, dy + (ty - dy) * v + ny / nl * o, sf + (sb - sf) * v + nz / nl * o]; }
    function facePatch(u0, u1, v0, v1, o, col) { quad(m, onFace(u0, v0, o), onFace(u1, v0, o), onFace(u1, v1, o), onFace(u0, v1, o), col); }
    /* Its screen: dark glass, and on it a list - a mark and a line per
     * letter - not one slab of the lit colour (lsConsole's lesson of
     * 2026-11-09). Static: the live list is the window E opens. */
    facePatch(0.05, 0.68, 0.2, 0.9, 0.006, '!#06161a');
    var lines = [0.86, 0.62, 0.74, 0.5, 0.68];
    for (var li = 0; li < lines.length; li++) {
      var v1 = 0.84 - li * 0.125, v0 = v1 - 0.055;
      facePatch(0.075, 0.1, v0, v1, 0.009, li < 2 ? RADIO_AMBER : glow);
      facePatch(0.12, 0.12 + 0.53 * lines[li], v0, v1, 0.009, glow);
    }
    /* The grille the voice comes out of, and under it a tuning strip. */
    for (var gi = 0; gi < 6; gi++) facePatch(0.74, 0.95, 0.5 + gi * 0.065, 0.53 + gi * 0.065, 0.006, pal.rib);
    facePatch(0.74, 0.95, 0.3, 0.38, 0.006, '!#06161a');
    facePatch(0.74 + 0.21 * 0.55, 0.74 + 0.21 * 0.6, 0.3, 0.38, 0.009, RADIO_AMBER);
    /* Keys along the desk's front edge, and a handset in its cradle. */
    quad(m, [x0 + 0.05, dy + 0.003, zf - 0.13], [x1 - 0.3, dy + 0.003, zf - 0.13], [x1 - 0.3, dy + 0.003, zf - 0.03], [x0 + 0.05, dy + 0.003, zf - 0.03], pal.jamb);
    quad(m, [x0 + 0.07, dy + 0.005, zf - 0.11], [x1 - 0.32, dy + 0.005, zf - 0.11], [x1 - 0.32, dy + 0.005, zf - 0.05], [x0 + 0.07, dy + 0.005, zf - 0.05], pal.trim);
    box(m, x1 - 0.24, dy, zf - 0.17, x1 - 0.06, dy + 0.035, zf - 0.03, pal.bulk);
    box(m, x1 - 0.21, dy + 0.035, zf - 0.16, x1 - 0.09, dy + 0.07, zf - 0.04, pal.leaf);
    /* THE RACK, on the wall across from the door, forward of the desk. */
    var s = r.side < 0 ? -1 : 1, xw = s > 0 ? r.x1 : r.x0;
    var dpt = (r.x1 - r.x0) < 1.5 ? 0.12 : 0.3, xf = xw - s * dpt;
    var rz0 = zf + 0.12, rz1 = r.z1 - 0.12;
    if (rz1 - rz0 >= 0.5) {
      var xa = Math.min(xw, xf), xb = Math.max(xw, xf);
      /* Its two posts, deck to deckhead, and the three sets between. */
      [rz0, rz1 - 0.04].forEach(function (z) { box(m, xa, fy, z, xb, top, z + 0.04, pal.rib); });
      var e = 0.004, xl = xf - s * e;
      for (var k = 0; k < 3; k++) {
        var ya = fy + 0.55 + k * 0.42, yb = ya + 0.36;
        box(m, xa, ya, rz0 + 0.04, xb, yb, rz1 - 0.04, pal.bulk, pal.overhead);
        /* Its face: a dark strip, a row of lamps on it (the first two of
         * each amber, the rest the ship's own colour), a vent under. */
        quad(m, [xl, yb - 0.12, rz0 + 0.08], [xl, yb - 0.12, rz1 - 0.08], [xl, yb - 0.04, rz1 - 0.08], [xl, yb - 0.04, rz0 + 0.08], '!#06161a');
        var n = Math.max(3, Math.min(8, Math.floor((rz1 - rz0 - 0.2) / 0.1))), xl2 = xf - s * 2 * e;
        for (var j = 0; j < n; j++) {
          var za = rz0 + 0.1 + j * ((rz1 - rz0 - 0.2) / n);
          quad(m, [xl2, yb - 0.1, za], [xl2, yb - 0.1, za + 0.04], [xl2, yb - 0.06, za + 0.04], [xl2, yb - 0.06, za], (j + k) % 4 < 1 ? RADIO_AMBER : glow);
        }
        for (var vz = 0; vz < 3; vz++) {
          quad(m, [xl, ya + 0.05 + vz * 0.05, rz0 + 0.08], [xl, ya + 0.05 + vz * 0.05, rz1 - 0.08],
               [xl, ya + 0.07 + vz * 0.05, rz1 - 0.08], [xl, ya + 0.07 + vz * 0.05, rz0 + 0.08], pal.jamb);
        }
      }
      /* The cable trunk, from the top set up through the deckhead. */
      var tz = (rz0 + rz1) / 2, td = Math.min(dpt, 0.1);
      box(m, Math.min(xw, xw - s * td), fy + 0.55 + 2 * 0.42 + 0.36, tz - 0.05, Math.max(xw, xw - s * td), top, tz + 0.05, pal.jamb);
    }
  }

  /* THE ROOM (M and up): off the passage to starboard, the door at its
   * forward end on the inboard wall. */
  function lifeRoomMesh(m, pal, fy, r, door, p) {
    var L = p.life, top = fy + LS_H, sc = L.scrub, i;
    sideShell(m, pal, fy, r, door, top, pal.lockWall, pal.passFloor);
    /* The light down the middle, inboard of the duct. */
    var lx = (r.x0 + r.x1 - 0.5) / 2;
    quad(m, [lx - 0.06, top - 0.006, r.z0 + 0.3], [lx + 0.06, top - 0.006, r.z0 + 0.3],
         [lx + 0.06, top - 0.006, r.z1 - 0.3], [lx - 0.06, top - 0.006, r.z1 - 0.3], pal.light);
    /* The scrubber cabinets, to just under the duct, against the outboard
     * wall; a pipe off each into the duct overhead. */
    var cabTop = top - 0.36;
    for (i = 0; i < sc.n; i++) {
      var za = sc.z0 + i * 0.6 + 0.01, zb = sc.z0 + (i + 1) * 0.6 - 0.01;
      box(m, sc.x0, fy, za, sc.x1, cabTop, zb, pal.bulk, pal.overhead);
      scrubFace(m, pal, sc.x0 - 0.004, fy, za, zb, cabTop);
      var pz = (za + zb) / 2;
      box(m, sc.x0 + 0.22, cabTop, pz - 0.06, sc.x0 + 0.34, top - 0.29, pz + 0.06, pal.rib);
    }
    /* The duct along the outboard wall under the deckhead, its flanges
     * every 0.7 m, and a branch across the deckhead over the console to
     * the inboard wall, a grille in its underside. */
    var dx0 = r.x1 - 0.5, dy0 = top - 0.3;
    box(m, dx0, dy0, r.z0, r.x1, top, r.z1, LSCOL.duct, LSCOL.duct);
    for (var zf = r.z0 + 0.35; zf < r.z1 - 0.2; zf += 0.7) box(m, dx0 - 0.02, dy0 - 0.02, zf - 0.025, r.x1, top, zf + 0.025, pal.jamb);
    var bz = r.z0 + 0.32;
    box(m, r.x0, top - 0.22, bz - 0.16, dx0, top, bz + 0.16, LSCOL.duct, LSCOL.duct);
    var gx0 = r.x0 + 0.3, gx1 = Math.min(dx0 - 0.15, gx0 + 0.6);
    if (gx1 > gx0 + 0.2) {
      quad(m, [gx0, top - 0.224, bz - 0.12], [gx1, top - 0.224, bz - 0.12], [gx1, top - 0.224, bz + 0.12], [gx0, top - 0.224, bz + 0.12], LSCOL.louvre);
      for (var gx = gx0 + 0.05; gx < gx1 - 0.02; gx += 0.08) {
        quad(m, [gx, top - 0.226, bz - 0.11], [gx + 0.02, top - 0.226, bz - 0.11], [gx + 0.02, top - 0.226, bz + 0.11], [gx, top - 0.226, bz + 0.11], pal.rib);
      }
    }
    /* The bottles: a plinth, the bottles on it, and two strap rails in
     * front of them on brackets back to the wall at each end. */
    if (L.tanks.length) {
      var t0 = L.tanks[0], tN = L.tanks[L.tanks.length - 1];
      var rz0 = t0.z - t0.r - 0.02, rz1 = tN.z + tN.r + 0.02, rx = r.x1 - 0.45;
      box(m, rx, fy, rz0, r.x1, fy + 0.06, rz1, pal.rib, pal.hazardDark);
      L.tanks.forEach(function (t) {
        bottleUp(m, t.x, t.z, t.r, fy + 0.06, t.h, t.gas === 'o2' ? LSCOL.o2 : LSCOL.n2, t.gas === 'o2' ? LSCOL.o2band : LSCOL.n2band);
      });
      [0.5, 1.15].forEach(function (yh) {
        box(m, rx, fy + yh, rz0, rx + 0.04, fy + yh + 0.05, rz1, pal.rib);
        [rz0, rz1 - 0.04].forEach(function (zb2) { box(m, rx, fy + yh, zb2, r.x1, fy + yh + 0.05, zb2 + 0.04, pal.rib); });
      });
    }
    /* The console, its screen this palette's colour. */
    lsConsole(m, pal, fy, L.console, LS_SCREEN[p.palette] || LS_SCREEN.civil);
    /* An air readout on the inboard wall between the console and the door. */
    var rz2 = door.zc - DOOR_HW - 0.15, rz1b = r.z0 + 0.7;
    if (rz2 > rz1b + 0.25) {
      var xw = r.x0 + 0.004;
      quad(m, [xw, fy + 1.3, rz1b], [xw, fy + 1.3, rz2], [xw, fy + 1.62, rz2], [xw, fy + 1.62, rz1b], pal.console);
      quad(m, [xw + 0.002, fy + 1.36, rz1b + 0.05], [xw + 0.002, fy + 1.36, rz2 - 0.05], [xw + 0.002, fy + 1.56, rz2 - 0.05], [xw + 0.002, fy + 1.56, rz1b + 0.05],
           LS_SCREEN[p.palette] || LS_SCREEN.civil);
    }
    /* A walkway down the floor from the door to the console. */
    quad(m, [r.x0 + 0.2, fy + 0.003, r.z0 + 0.6], [dx0 - 0.1, fy + 0.003, r.z0 + 0.6], [dx0 - 0.1, fy + 0.003, r.z0 + 0.64], [r.x0 + 0.2, fy + 0.003, r.z0 + 0.64], pal.hazard);
  }

  /* THE CRAWLSPACE (S): the bay, and its throat where she has one; the
   * hatch through the cockpit's wall; the console across the bay's aft
   * wall with the scrubber housing beside it, floor to deckhead; the duct
   * along the outboard top corner; the bottles strapped below it. Built at
   * the cockpit's floor `fy`, in the cockpit's mesh. */
  function crawlMesh(m, pal, fy, g, p, dh) {
    var L = p.life, s = L.side, bay = roomById(p, L.room), thr = L.throat ? roomById(p, L.throat) : null;
    if (!bay) return;
    var top = fy + CRAWL_H, xI = s * L.hatch.xIn, xO = s > 0 ? bay.x1 : bay.x0;
    var W = pal.lockWall, F = pal.passFloor;
    var zFwd = thr ? thr.z1 : bay.z1;
    /* The inboard wall, the whole run of it, the hatch cut through it. */
    sideDoorWall(m, xI, bay.z0, zFwd, fy, top, dh.zc, W, dh.hw, dh.h);
    /* The bay: floor, deckhead, outboard and aft walls; its forward wall
     * whole, or round the throat's mouth. */
    quad(m, [bay.x0, fy, bay.z0], [bay.x1, fy, bay.z0], [bay.x1, fy, bay.z1], [bay.x0, fy, bay.z1], F);
    quad(m, [bay.x0, top, bay.z0], [bay.x1, top, bay.z0], [bay.x1, top, bay.z1], [bay.x0, top, bay.z1], pal.ceil);
    quad(m, [xO, fy, bay.z0], [xO, fy, bay.z1], [xO, top, bay.z1], [xO, top, bay.z0], W);
    quad(m, [bay.x0, fy, bay.z0], [bay.x1, fy, bay.z0], [bay.x1, top, bay.z0], [bay.x0, top, bay.z0], W);
    if (thr) {
      var tO = s > 0 ? thr.x1 : thr.x0;
      quad(m, [tO, fy, bay.z1], [xO, fy, bay.z1], [xO, top, bay.z1], [tO, top, bay.z1], W);
      /* The throat forward of the bay: floor, deckhead, outboard wall and
       * its forward end. */
      quad(m, [thr.x0, fy, bay.z1], [thr.x1, fy, bay.z1], [thr.x1, fy, thr.z1], [thr.x0, fy, thr.z1], F);
      quad(m, [thr.x0, top, bay.z1], [thr.x1, top, bay.z1], [thr.x1, top, thr.z1], [thr.x0, top, thr.z1], pal.ceil);
      quad(m, [tO, fy, bay.z1], [tO, fy, thr.z1], [tO, top, thr.z1], [tO, top, bay.z1], W);
      quad(m, [thr.x0, fy, thr.z1], [thr.x1, fy, thr.z1], [thr.x1, top, thr.z1], [thr.x0, top, thr.z1], W);
      var txc = (thr.x0 + thr.x1) / 2;
      quad(m, [txc - 0.04, top - 0.006, bay.z1 - 0.2], [txc + 0.04, top - 0.006, bay.z1 - 0.2],
           [txc + 0.04, top - 0.006, thr.z1 - 0.15], [txc - 0.04, top - 0.006, thr.z1 - 0.15], pal.light);
    } else {
      quad(m, [bay.x0, fy, bay.z1], [bay.x1, fy, bay.z1], [bay.x1, top, bay.z1], [bay.x0, top, bay.z1], W);
    }
    /* The hatch's frame through the cockpit's wall, and chevrons at its
     * sill on the crawlspace side, so the way in reads as a way in. */
    var xa = Math.min(s * g.sideX, xI), xb = Math.max(s * g.sideX, xI);
    sideDoorFrame(m, pal, fy, xa, xb, dh.zc, dh.hw, dh.h);
    for (var ci = 0; ci < 3; ci++) {
      var xc0 = xI + s * (0.06 + ci * 0.12), xc1 = xc0 + s * 0.06;
      quad(m, [xc0, fy + 0.003, dh.zc - dh.hw + 0.05], [xc1, fy + 0.003, dh.zc - dh.hw + 0.05],
           [xc1, fy + 0.003, dh.zc + dh.hw - 0.05], [xc0, fy + 0.003, dh.zc + dh.hw - 0.05], ci % 2 ? pal.hazardDark : pal.hazard);
    }
    /* The light down the bay, inboard of the duct. */
    var bxc = (bay.x0 + bay.x1) / 2 - s * 0.12;
    quad(m, [bxc - 0.05, top - 0.006, bay.z0 + 0.5], [bxc + 0.05, top - 0.006, bay.z0 + 0.5],
         [bxc + 0.05, top - 0.006, bay.z1 - 0.25], [bxc - 0.05, top - 0.006, bay.z1 - 0.25], pal.light);
    /* The scrubber housing in the aft outboard corner, floor to deckhead,
     * its louvres facing forward. */
    var sc = L.scrub;
    box(m, sc.x0, fy, sc.z0, sc.x1, top, sc.z1, pal.bulk, pal.overhead);
    for (var k = 0; k < 4; k++) {
      var y = fy + 0.18 + k * 0.13;
      quad(m, [sc.x0 + 0.05, y, sc.z1 + 0.004], [sc.x1 - 0.05, y, sc.z1 + 0.004], [sc.x1 - 0.05, y + 0.07, sc.z1 + 0.004], [sc.x0 + 0.05, y + 0.07, sc.z1 + 0.004], LSCOL.louvre);
    }
    var sxm = (sc.x0 + sc.x1) / 2;
    quad(m, [sxm - 0.04, fy + 0.86, sc.z1 + 0.004], [sxm + 0.04, fy + 0.86, sc.z1 + 0.004], [sxm + 0.04, fy + 0.93, sc.z1 + 0.004], [sxm - 0.04, fy + 0.93, sc.z1 + 0.004], LSCOL.lamp);
    /* The duct from the top of the housing forward along the outboard
     * corner under the deckhead, flanged every 0.6 m. */
    var dIn = xO - s * 0.3, dLo = top - 0.22;
    var dxa = Math.min(dIn, xO), dxb = Math.max(dIn, xO);
    box(m, dxa, dLo, sc.z1, dxb, top, bay.z1, LSCOL.duct, LSCOL.duct);
    for (var zf = sc.z1 + 0.3; zf < bay.z1 - 0.15; zf += 0.6) {
      box(m, Math.min(dIn - s * 0.02, xO), dLo - 0.02, zf - 0.02, Math.max(dIn - s * 0.02, xO), top, zf + 0.02, pal.jamb);
    }
    /* The bottles, lying fore and aft against the outboard wall, two high,
     * on a rail along the floor with a bracket at each end. */
    if (L.tanks.length) {
      var t0 = L.tanks[0];
      var bxa = Math.min(xO, xO - s * 0.28), bxb = Math.max(xO, xO - s * 0.28);
      box(m, bxa, fy, t0.z0, bxb, fy + 0.06, t0.z1, pal.rib, pal.hazardDark);
      L.tanks.forEach(function (t) {
        bottleFlat(m, t.x, fy + t.y, t.z0 + 0.04, t.z1 - 0.08, t.r, t.gas === 'o2' ? LSCOL.o2 : LSCOL.n2, t.gas === 'o2' ? LSCOL.o2band : LSCOL.n2band);
      });
      [t0.z0 + 0.15, t0.z1 - 0.3].forEach(function (zb) {
        box(m, bxa, fy, zb, bxb, fy + 0.66, zb + 0.04, pal.rib);
      });
    }
    /* The console, its screen this palette's colour. */
    lsConsole(m, pal, fy, L.console, LS_SCREEN[p.palette] || LS_SCREEN.civil);
  }

  /* THE PASSAGE, DRESSED (2026-10-30). Astra: "add some more detail to the
   * walkway inside the ship." It was ribs, one light strip, lockers and two
   * hazard lines in a dark box. Now, everything inside 12 cm of a wall or
   * flat to the floor, so the 1.3 m you walk down is as wide as it was:
   *   - the floor in plates, with a tread runner down the middle;
   *   - kick plates along both walls, and low path lights set in them;
   *   - panel seams on the walls between the ribs;
   *   - a handrail at hip height down the port wall;
   *   - two pipe runs along the port wall under the ceiling, with coloured
   *     bands, and a cable tray along the starboard one;
   *   - vent grilles in the ceiling between the light and the walls;
   *   - a fire extinguisher by the aft door and a first-aid box by the fore;
   *   - lit signs, an arrow to each end and to the airlock. Astra wants
   *     direction shown as arrows rather than "left" and "right": the arrow
   *     on a sign points the way along the passage, worked out for the wall
   *     it hangs on, so it is right from either side.
   * Nothing here draws from the rng, so no deck lays out differently. */
  function passageDetail(m, pal, fy, ps, portZ, stbdZ, p, hasCargo) {
    var HW = PASSAGE_HW, top = fy + PASSAGE_H;
    var GAP = DOOR_HW + 0.12;              // keep this clear of a doorway's middle
    /* The stretches of a wall between its doorways. */
    function spans(zs) {
      var out = [], cuts = zs.slice().sort(function (a, b) { return a - b; }), z0 = ps.z0 + 0.05;
      cuts.forEach(function (zc) {
        if (zc - GAP > z0 + 0.05) out.push([z0, zc - GAP]);
        z0 = Math.max(z0, zc + GAP);
      });
      if (ps.z1 - 0.05 > z0 + 0.05) out.push([z0, ps.z1 - 0.05]);
      return out;
    }
    function clear(zs, z, pad) { return !zs.some(function (zc) { return Math.abs(z - zc) < DOOR_HW + pad; }); }
    var SEAM = pal.jamb, PIPE_A = pal.rib, PIPE_B = '#5c4a38', TRAY = pal.overhead, CABLE = '#15191f';

    /* The floor: plates 0.6 m long, a tread runner down the middle. */
    var fz = fy + 0.002;
    quad(m, [-0.22, fz, ps.z0], [0.22, fz, ps.z0], [0.22, fz, ps.z1], [-0.22, fz, ps.z1], pal.floor);
    for (var zp = ps.z0 + 0.6; zp < ps.z1 - 0.1; zp += 0.6) {
      quad(m, [-(HW - 0.12), fz + 0.001, zp - 0.008], [HW - 0.12, fz + 0.001, zp - 0.008],
           [HW - 0.12, fz + 0.001, zp + 0.008], [-(HW - 0.12), fz + 0.001, zp + 0.008], SEAM);
    }
    [-0.22, 0.22].forEach(function (x) {
      quad(m, [x - 0.006, fz + 0.001, ps.z0], [x + 0.006, fz + 0.001, ps.z0], [x + 0.006, fz + 0.001, ps.z1], [x - 0.006, fz + 0.001, ps.z1], SEAM);
    });

    [-1, 1].forEach(function (s) {
      var zs = s < 0 ? portZ : stbdZ, xw = s * HW;
      spans(zs).forEach(function (sp) {
        /* Kick plate, 14 cm, standing 2 cm off the wall. */
        box(m, Math.min(xw, s * (HW - 0.02)), fy, sp[0], Math.max(xw, s * (HW - 0.02)), fy + 0.14, sp[1], SEAM, pal.rib);
        /* Path lights in it, one a metre and a quarter. */
        for (var zl = sp[0] + 0.3; zl < sp[1] - 0.1; zl += 1.25) {
          var xf = s * (HW - 0.022);
          quad(m, [xf, fy + 0.06, zl - 0.05], [xf, fy + 0.06, zl + 0.05], [xf, fy + 0.085, zl + 0.05], [xf, fy + 0.085, zl - 0.05], pal.trim);
        }
        /* A horizontal panel seam at 1.2 m. */
        var xs = s * (HW - 0.006);
        quad(m, [xs, fy + 1.19, sp[0]], [xs, fy + 1.19, sp[1]], [xs, fy + 1.205, sp[1]], [xs, fy + 1.205, sp[0]], SEAM);
      });
      /* Vertical seams halfway between the ribs. */
      for (var zv = ps.z1 - 0.6 - 0.625; zv > ps.z0 + 0.2; zv -= 1.25) {
        if (!clear(zs, zv, 0.1)) continue;
        var xv = s * (HW - 0.006);
        quad(m, [xv, fy + 0.14, zv - 0.007], [xv, fy + 0.14, zv + 0.007], [xv, top - 0.25, zv + 0.007], [xv, top - 0.25, zv - 0.007], SEAM);
      }
    });

    /* The handrail, port side, at hip height, on brackets at the ribs. */
    spans(portZ).forEach(function (sp) {
      if (sp[1] - sp[0] < 0.6) return;
      box(m, -HW + 0.055, fy + 0.96, sp[0] + 0.1, -HW + 0.09, fy + 0.995, sp[1] - 0.1, pal.leaf, pal.leafEdge);
      for (var zb = sp[0] + 0.25; zb < sp[1] - 0.1; zb += 1.25) {
        box(m, -HW, fy + 0.965, zb - 0.015, -HW + 0.06, fy + 0.99, zb + 0.015, SEAM);
      }
    });

    /* Pipes along the port wall under the ceiling, banded every three
     * metres; a cable tray along the starboard wall, above the lockers. */
    function pipeZ(x, y, r, col) {
      var n = 6, ring = [];
      for (var i = 0; i < n; i++) {
        var a = i / n * Math.PI * 2;
        ring.push([x + Math.cos(a) * r, y + Math.sin(a) * r]);
      }
      for (i = 0; i < n; i++) {
        var a2 = ring[i], b2 = ring[(i + 1) % n];
        quad(m, [a2[0], a2[1], ps.z0], [b2[0], b2[1], ps.z0], [b2[0], b2[1], ps.z1], [a2[0], a2[1], ps.z1], col);
      }
      for (var zb2 = ps.z0 + 1.5; zb2 < ps.z1 - 0.5; zb2 += 3) {
        for (i = 0; i < n; i++) {
          var a3 = ring[i], b3 = ring[(i + 1) % n], k = 1.08;
          quad(m, [x + (a3[0] - x) * k, y + (a3[1] - y) * k, zb2 - 0.04], [x + (b3[0] - x) * k, y + (b3[1] - y) * k, zb2 - 0.04],
               [x + (b3[0] - x) * k, y + (b3[1] - y) * k, zb2 + 0.04], [x + (a3[0] - x) * k, y + (a3[1] - y) * k, zb2 + 0.04],
               col === PIPE_B ? pal.hazard : pal.leafEdge);
        }
      }
    }
    pipeZ(-HW + 0.05, top - 0.09, 0.035, PIPE_A);
    pipeZ(-HW + 0.05, top - 0.19, 0.028, PIPE_B);
    box(m, HW - 0.17, top - 0.21, ps.z0, HW - 0.01, top - 0.195, ps.z1, TRAY);
    box(m, HW - 0.15, top - 0.195, ps.z0, HW - 0.04, top - 0.16, ps.z1, CABLE);
    for (var zt = ps.z0 + 0.4; zt < ps.z1 - 0.2; zt += 1.25) {
      box(m, HW - 0.17, top - 0.21, zt - 0.01, HW - 0.01, top - 0.15, zt + 0.01, SEAM);   // a tie-down over the bundle
    }

    /* Vent grilles in the ceiling, either side of the light, every other bay. */
    var cy = top - 0.004;
    for (var zg = ps.z1 - 1.2, bay = 0; zg > ps.z0 + 0.6; zg -= 1.25, bay++) {
      if (bay % 2) continue;
      [-1, 1].forEach(function (s) {
        var x0 = s * 0.2, x1 = s * 0.46;
        quad(m, [x0, cy, zg - 0.22], [x1, cy, zg - 0.22], [x1, cy, zg + 0.22], [x0, cy, zg + 0.22], CABLE);
        for (var k = -2; k <= 2; k++) {
          var zk = zg + k * 0.08;
          quad(m, [x0 + s * 0.02, cy - 0.002, zk - 0.012], [x1 - s * 0.02, cy - 0.002, zk - 0.012],
               [x1 - s * 0.02, cy - 0.002, zk + 0.012], [x0 + s * 0.02, cy - 0.002, zk + 0.012], SEAM);
        }
      });
    }

    /* A fire extinguisher by the aft door, port side; a first-aid box by
     * the fore one. Only where the wall is clear. */
    /* The first clear spot from `z` stepping `dz` along the wall, up to
     * `n` steps; null if there is none. */
    function firstClear(zs, z, dz, n, pad) {
      for (var i3 = 0; i3 <= n; i3++, z += dz) {
        if (z < ps.z0 + 0.3 || z > ps.z1 - 0.3) return null;
        if (clear(zs, z, pad)) return z;
      }
      return null;
    }
    /* Below the handrail (0.96 m), so the two never cross. */
    var zx = firstClear(portZ, ps.z0 + 0.45, 0.4, 6, 0.2);
    if (zx !== null) {
      var xc = -HW + 0.085, r = 0.065, n2 = 8, ring2 = [];
      for (var i2 = 0; i2 < n2; i2++) {
        var a4 = i2 / n2 * Math.PI * 2;
        ring2.push([xc + Math.cos(a4) * r, zx + Math.sin(a4) * r]);
      }
      for (i2 = 0; i2 < n2; i2++) {
        var c1 = ring2[i2], c2 = ring2[(i2 + 1) % n2];
        quad(m, [c1[0], fy + 0.25, c1[1]], [c2[0], fy + 0.25, c2[1]], [c2[0], fy + 0.75, c2[1]], [c1[0], fy + 0.75, c1[1]], '#b8261f');
        tri(m, [xc, fy + 0.78, zx], [c1[0], fy + 0.75, c1[1]], [c2[0], fy + 0.75, c2[1]], '#b8261f');
      }
      box(m, xc - 0.02, fy + 0.75, zx - 0.02, xc + 0.02, fy + 0.83, zx + 0.02, '#1a1a1a');      // the valve
      box(m, -HW, fy + 0.5, zx - 0.09, -HW + 0.02, fy + 0.54, zx + 0.09, SEAM);                // the bracket
    }
    var za = firstClear(portZ, ps.z1 - 0.55, -0.4, 8, 0.2);
    if (za !== null) {
      box(m, -HW, fy + 1.35, za - 0.17, -HW + 0.09, fy + 1.6, za + 0.17, '#e6e9ec');
      var xa = -HW + 0.092;
      quad(m, [xa, fy + 1.455, za - 0.06], [xa, fy + 1.455, za + 0.06], [xa, fy + 1.495, za + 0.06], [xa, fy + 1.495, za - 0.06], '#1f9d55');
      quad(m, [xa, fy + 1.415, za - 0.02], [xa, fy + 1.415, za + 0.02], [xa, fy + 1.535, za + 0.02], [xa, fy + 1.535, za - 0.02], '#1f9d55');
    }

    /* SIGNS. Fore and aft name what is at each end; the airlock's points at
     * its door. Lit in the palette's trim, on a console-dark plate. */
    var CK = global.CargoKit;
    if (!CK || !CK.textRows) return;
    function arrowRows(right) {
      var a = ['   #   ', '    #  ', '     # ', '#######', '     # ', '    #  ', '   #   '];
      return right ? a : a.map(function (r) { return r.split('').reverse().join(''); });
    }
    /* A sign on the wall x = side·HW, centred at z, saying `word` with an
     * arrow pointing along +z (dir 1) or −z (dir −1). The reader faces the
     * wall; their right is n × up with n the wall's normal into the
     * passage (see cargokit.js faceFrame), which for x = side·HW is
     * (0, 0, −side): so +z is on their right on the port wall. */
    function sign(side, z, y, word, dir, off) {
      var nx = -side, rightZ = nx;                        // reader's right along z: sign of nx
      var pointsRight = dir * rightZ > 0;
      var txt = CK.textRows(word), arr = arrowRows(pointsRight), rows = [];
      for (var r = 0; r < 7; r++) rows.push(pointsRight ? txt[r] + '   ' + arr[r] : arr[r] + '   ' + txt[r]);
      var cols = rows[0].length, cell = 0.013, w = cols * cell + 0.06, h = 7 * cell + 0.05;
      var xw = side * (HW - 0.008 - (off || 0)), xs = side * (HW - 0.014 - (off || 0));
      /* The plate, then the lit cells, one quad a run. u runs along the
       * reader's right: +z·rightZ. */
      function at(uu, vv, x) { return [x, y + vv, z + rightZ * uu]; }
      quad(m, at(-w / 2, -h / 2, xw), at(w / 2, -h / 2, xw), at(w / 2, h / 2, xw), at(-w / 2, h / 2, xw), pal.console);
      for (var rr = 0; rr < 7; rr++) {
        var row = rows[rr], st = 0;
        for (var cc = 1; cc <= cols; cc++) {
          if (cc < cols && row.charAt(cc) === row.charAt(st)) continue;
          if (row.charAt(st) === '#') {
            var u0 = -cols * cell / 2 + st * cell, u1 = -cols * cell / 2 + cc * cell;
            var v1 = 3.5 * cell - rr * cell, v0 = v1 - cell;
            quad(m, at(u0, v0, xs), at(u1, v0, xs), at(u1, v1, xs), at(u0, v1, xs), pal.trim);
          }
          st = cc;
        }
      }
    }
    var foreWord = p.decks ? 'LIFT' : 'BRIDGE';
    /* Where things already hang on each wall, so no two signs (or a sign
     * and the first-aid box) overlap. */
    var taken = { '-1': za !== null ? [za] : [], '1': [] };
    function free(side, z) {
      return taken[side].every(function (t) { return Math.abs(t - z) > 0.75; });
    }
    /* The airlock's first: beside its door on the same wall (across from
     * it, an arrow at the door would be an arrow at the wall), pointing
     * along to it. */
    var dLk = doorById(p, 'lock');
    if (dLk && dLk.zc > ps.z0 && dLk.zc < ps.z1) {
      var zs2 = dLk.zc + (dLk.zc + 1.2 < ps.z1 ? 1.0 : -1.0);
      if (clear(portZ, zs2, 0.3) && free(-1, zs2)) {
        sign(-1, zs2, fy + 1.78, 'AIRLOCK', zs2 > dLk.zc ? -1 : 1);
        taken['-1'].push(zs2);
      }
    }
    /* Fore and aft signs near each end, at eye height, stepping in from
     * the end (`dz`) past doorways and other signs: on the port wall
     * (between the handrail and the pipes) where it is clear, else on the
     * starboard wall, stood off it far enough to hang in front of a locker. */
    function placeSign(z, word, dir, dz) {
      for (var i4 = 0; i4 <= 10; i4++, z += dz) {
        if (z < ps.z0 + 0.5 || z > ps.z1 - 0.5) return;
        var sides = [-1, 1];
        for (var j4 = 0; j4 < 2; j4++) {
          var sd = sides[j4], zs4 = sd < 0 ? portZ : stbdZ;
          if (clear(zs4, z, 0.45) && free(sd, z)) {
            sign(sd, z, fy + 1.78, word, dir, sd > 0 ? 0.012 : 0);
            taken[String(sd)].push(z);
            return;
          }
        }
      }
    }
    placeSign(ps.z0 + 1.1, foreWord, 1, 0.4);
    if (hasCargo) placeSign(ps.z1 - 1.1, 'CARGO', -1, -0.4);
  }

  /* THE CARGO BAY: crates stacked down both walls, hazard lines either side
   * of the aisle, lights in rows, the manifest terminal by the door. */
  function cargoMesh(m, pal, fy, r, p) {
    var top = fy + (r.y1 || CARGO_H);
    /* THE WAY ON TO HER DECKS (2026-12-22). On the Capital and the Carrier
     * the hold is where her own deck meets the Navy's (navalize, the
     * join), through a door in its side; and the hold was walled all round
     * but forward, so that door was a solid wall from both sides - you, and
     * her crew, walked through plating (found casting rays through every
     * naval doorway, test/navaldeck.test.js's twin passageways). Each wall
     * a naval door goes through is cut for it, as navalMesh cuts its own. */
    var cut = { x0: [], x1: [], z0: [], z1: [] };
    /* Hosted in the Navy's decks (2026-12-23, hostRooms), her forward wall
     * is not the passage's bulkhead any more - that is 20 m away - and her
     * own door is in it, onto a naval cross-passage: drawn here, cut. */
    if (r.hosted) (p.doors || []).forEach(function (d) {
      if (d.b === r.id && d.axis === 'z' && d.wall && Math.abs(d.wall[0] - r.z1) < 1e-3) cut.z1.push(d.xc !== undefined ? d.xc : 0);
    });
    (p.doors || []).forEach(function (d) {
      if (!d.naval || !d.wall || (d.a !== r.id && d.b !== r.id)) return;
      if (d.axis === 'x') {
        if (Math.abs(d.wall[1] - r.x0) < 1e-4) cut.x0.push(d.zc);
        else if (Math.abs(d.wall[0] - r.x1) < 1e-4) cut.x1.push(d.zc);
      } else if (Math.abs(d.wall[1] - r.z0) < 1e-4) cut.z0.push(d.xc !== undefined ? d.xc : 0);
    });
    var skipC = ['z1'];
    ['x0', 'x1', 'z0', 'z1'].forEach(function (side) {
      if (!cut[side].length) return;
      if (skipC.indexOf(side) < 0) skipC.push(side);
      var holes = cut[side].map(function (c) { return { u0: c - DOOR_HW, u1: c + DOOR_HW, v0: fy, v1: fy + DOOR_H }; });
      if (side === 'z0' || side === 'z1') wallHoles(m, function (u, v) { return [u, v, r[side]]; }, r.x0, r.x1, fy, top, holes, pal.lockWall);
      else wallHoles(m, function (u, v) { return [r[side], v, u]; }, r.z0, r.z1, fy, top, holes, pal.lockWall);
    });
    boxRoom(m, r.x0, fy, r.z0, r.x1, top, r.z1, pal.lockWall, pal.passFloor, pal.ceil, skipC);
    var CRATE = ['#4a5a4a', '#5a4e3a', '#3e4c5e', '#5e3e36'];
    /* THE CONTAINERS (2026-10-30): one kind per kind of cargo, from Claude
     * Design's sheet (cargokit.js) — a cryo tank of hydrogen, a hopper of
     * ore, a shielded cask of waste, each with its placard and its cargo's
     * name on the strip. Fronts to the aisle, two high. A stack with no
     * cargo named (no ship to ask) is a crate of some kind from its tint. */
    var CK = global.CargoKit, ECO = global.Economy;
    var kitH = CK ? CK.HEIGHT * CRATE_SCALE + CRATE_GAP : 0;
    p.crates.forEach(function (c) {
      if (CK) {
        var kinds = CK.kinds();
        var ccx = (c.x0 + c.x1) / 2, ccz = (c.z0 + c.z1) / 2;
        for (var k = 0; k < c.high; k++) {
          /* Each level its own cargo when the stack is mixed. */
          var cidK = c.levels && c.levels[k] ? c.levels[k].cid : c.cid;
          var kind = cidK ? CK.kindFor(cidK) : kinds[Math.floor(c.tint * kinds.length) % kinds.length];
          var cm = ECO && ECO.BY_ID && cidK ? ECO.BY_ID[cidK] : null;
          CK.build(m, kind, { x: ccx, y: fy + k * kitH, z: ccz, yaw: ccx < 0 ? Math.PI / 2 : -Math.PI / 2,
                              scale: CRATE_SCALE, label: cm ? cm.name : '' });
        }
        return;
      }
      var col = CRATE[Math.floor(c.tint * CRATE.length) % CRATE.length];
      for (var h = 0; h < c.high; h++) {
        var y0 = fy + h * 0.72, inset = h ? 0.04 : 0;
        box(m, c.x0 + inset, y0, c.z0 + inset, c.x1 - inset, y0 + 0.7, c.z1 - inset, col, pal.rib);
        /* A band round each, a stencil-strip of the hazard colour. */
        quad(m, [c.x0 + inset - 0.002, y0 + 0.3, c.z0 + inset], [c.x0 + inset - 0.002, y0 + 0.3, c.z1 - inset],
             [c.x0 + inset - 0.002, y0 + 0.36, c.z1 - inset], [c.x0 + inset - 0.002, y0 + 0.36, c.z0 + inset], pal.hazard);
        quad(m, [c.x1 - inset + 0.002, y0 + 0.3, c.z0 + inset], [c.x1 - inset + 0.002, y0 + 0.3, c.z1 - inset],
             [c.x1 - inset + 0.002, y0 + 0.36, c.z1 - inset], [c.x1 - inset + 0.002, y0 + 0.36, c.z0 + inset], pal.hazard);
      }
    });
    [-1, 1].forEach(function (s) {
      var x0 = s * 0.8, x1 = s * 0.86;
      quad(m, [x0, fy + 0.004, r.z0 + 0.2], [x1, fy + 0.004, r.z0 + 0.2], [x1, fy + 0.004, r.z1 - 0.2], [x0, fy + 0.004, r.z1 - 0.2], pal.hazard);
      lightRun(m, [s * 0.6 - 0.05, top - 0.006, r.z0 + 0.4], [s * 0.6 + 0.05, top - 0.006, r.z0 + 0.4],
           [s * 0.6 + 0.05, top - 0.006, r.z1 - 0.4], [s * 0.6 - 0.05, top - 0.006, r.z1 - 0.4], pal.light, pal.ceil);
    });
    var man = p.items.filter(function (it) { return it.kind === 'cargo'; })[0];
    if (man) {
      var c = man.counter;
      box(m, c[0], fy, c[1], c[2], fy + 1.1, c[3], pal.console);
      quad(m, [c[0] - 0.004, fy + 0.95, c[1] + 0.03], [c[0] - 0.004, fy + 0.95, c[3] - 0.03],
           [c[0] - 0.004, fy + 1.4, c[3] - 0.03], [c[0] - 0.004, fy + 1.4, c[1] + 0.03], pal.trim);
    }
  }

  /* ---- the decks' meshes (2026-10-25) -------------------------------------- */
  /* Append `src` to `dst`, moved `dy` up. */
  function merge(dst, src, dy) {
    var n = dst.v.length;
    for (var i = 0; i < src.v.length; i++) dst.v.push([src.v[i][0], src.v[i][1] + (dy || 0), src.v[i][2]]);
    for (i = 0; i < src.f.length; i++) dst.f.push([src.f[i][0] + n, src.f[i][1] + n, src.f[i][2] + n]);
    for (i = 0; i < src.c.length; i++) dst.c.push(src.c[i]);
  }

  /* Beside a lift's landing door, on the wall at `z` facing `dir` (+1 aft
   * into the room behind, -1 forward): a lit panel with the deck's mark, so
   * a landing is found from down the corridor. */
  function liftSign(m, pal, fy, z, dir, deck, p) {
    var x0 = DOOR_HW + 0.15, x1 = DOOR_HW + 0.45;
    quad(m, [x0, fy + 1.2, z], [x1, fy + 1.2, z], [x1, fy + 1.7, z], [x0, fy + 1.7, z], pal.console);
    /* One bar per deck from the top, this deck's lit. */
    var order = p.deckOrder || [];
    order.forEach(function (dk, i) {
      var y = fy + 1.62 - i * 0.1;
      quad(m, [x0 + 0.05, y - 0.05, z + dir * 0.002], [x1 - 0.05, y - 0.05, z + dir * 0.002],
           [x1 - 0.05, y, z + dir * 0.002], [x0 + 0.05, y, z + dir * 0.002], dk === deck ? pal.trim : pal.rib);
    });
  }

  /* THE JUNCTION: the lift's landing, the forward platform, the tramway
   * with its rail and the lights strung down it (which is what makes the
   * ride read as a ride), the aft platform, and the engine room. */
  /* HER CREW DECK'S AND DECK 1'S OWN (STACK, 2026-12-23), built in place:
   * the passage and the reactor block are naval rooms (navalMesh walls
   * them, cut for every door); here, the signs at their lift landings and
   * OPS - the engine room the junction's was, across the passage's aft end,
   * its door forward. */
  function stackMesh(m, pal, p) {
    ['flat', 'crew'].forEach(function (dk) {
      var d = doorById(p, 'lift-' + dk);
      if (d) liftSign(m, pal, deckFy(p, dk), d.wall[0] - 0.006, -1, dk, p);
    });
    var er = roomByKind(p, 'engine'), dE = doorById(p, 'engine');
    if (!er || !er.ops || !dE || !p.drive) return;
    var fy = deckFy(p, 'crew'), etop = fy + ENGINE_H;
    boxRoom(m, er.x0, fy, er.z0, er.x1, etop, er.z1, pal.lockWall, pal.passFloor, pal.ceil, ['z1']);
    wallHoles(m, function (u, v) { return [u, v, er.z1]; }, er.x0, er.x1, fy, etop,
              [{ u0: -DOOR_HW, u1: DOOR_HW, v0: fy, v1: fy + DOOR_H }], pal.lockWall);
    var glow = DRIVE_GLOW[p.palette] || DRIVE_GLOW.civil, dr = p.drive;
    [[dr.x0, dr.x1, -1], [er.x0, er.x0 + (dr.x1 - dr.x0), 1]].forEach(function (t) {
      box(m, t[0], fy, dr.z0, t[1], etop - 0.35, dr.z1, pal.bulk, pal.overhead);
      var face = t[2] < 0 ? t[0] - 0.004 : t[1] + 0.004, span = dr.z1 - dr.z0;
      for (var i = 0; i < dr.bands; i++) {
        var zb = dr.z0 + span * (i + 1) / (dr.bands + 1);
        quad(m, [face, fy + 0.3, zb - 0.06], [face, fy + 0.3, zb + 0.06], [face, etop - 0.6, zb + 0.06], [face, etop - 0.6, zb - 0.06], glow);
      }
    });
    var con = p.items.filter(function (it) { return it.kind === 'engine' && it.deck === 'crew'; })[0];
    if (con) {
      var c = con.counter, dy = fy + 0.84;
      box(m, c[0], fy, c[1], c[2], dy, c[3], pal.console);
      quad(m, [c[0], dy, c[3]], [c[2], dy, c[3]], [c[2], fy + 1.6, c[1] + 0.06], [c[0], fy + 1.6, c[1] + 0.06], pal.console);
      quad(m, [c[0] + 0.1, dy + 0.2, c[3] - 0.1], [c[2] - 0.1, dy + 0.2, c[3] - 0.1], [c[2] - 0.1, fy + 1.45, c[1] + 0.2], [c[0] + 0.1, fy + 1.45, c[1] + 0.2], glow);
    }
    lightRun(m, [-0.05, etop - 0.006, er.z0 + 0.4], [0.05, etop - 0.006, er.z0 + 0.4], [0.05, etop - 0.006, er.z1 - 0.4], [-0.05, etop - 0.006, er.z1 - 0.4], pal.light, pal.ceil);
  }
  function junctionMesh(m, pal, p) {
    var fy = p.deckY.junction;
    var pa = p.rooms.filter(function (r) { return r.id === 'platform-fwd'; })[0];
    var pb = p.rooms.filter(function (r) { return r.id === 'platform-aft'; })[0];
    var way = roomByKind(p, 'tramway'), er = roomByKind(p, 'engine');
    var dLJ = doorById(p, 'lift-junction'), dE = doorById(p, 'engine');
    var top = fy + pa.y1;
    /* Where the tramway runs (TRAM_X): its walls, not the centreline's. */
    var tx = (p.tram && p.tram.x) || 0, tw0 = tx - TRAM_HW, tw1 = tx + TRAM_HW;
    bulkhead(m, pal, fy, dLJ.wall[1], CAR_HW, fy + CAR_H, dLJ.wall[0], PLAT_HW, top, false, [pal.lockWall, pal.passWall]);
    liftSign(m, pal, fy, dLJ.wall[0] - 0.006, -1, 'junction', p);
    [pa, pb].forEach(function (pl) {
      boxRoom(m, pl.x0, fy, pl.z0, pl.x1, top, pl.z1, pal.passWall, pal.passFloor, pal.ceil, ['z0', 'z1']);
      /* Each platform's end wall round the tramway's mouth. */
      var zEnd = pl === pa ? pl.z0 : pl.z1;
      quad(m, [pl.x0, fy, zEnd], [tw0, fy, zEnd], [tw0, top, zEnd], [pl.x0, top, zEnd], pal.passWall);
      quad(m, [tw1, fy, zEnd], [pl.x1, fy, zEnd], [pl.x1, top, zEnd], [tw1, top, zEnd], pal.passWall);
      /* The edge: a hazard strip where the platform stops. */
      var ze = pl === pa ? pl.z0 + 0.12 : pl.z1 - 0.12;
      quad(m, [tw0, fy + 0.004, ze - 0.1], [tw1, fy + 0.004, ze - 0.1], [tw1, fy + 0.004, ze + 0.1], [tw0, fy + 0.004, ze + 0.1], pal.hazard);
      lightRun(m, [-0.06, top - 0.01, pl.z0 + 0.3], [0.06, top - 0.01, pl.z0 + 0.3], [0.06, top - 0.01, pl.z1 - 0.3], [-0.06, top - 0.01, pl.z1 - 0.3], pal.light, pal.ceil);
    });
    /* The tramway: a tube a little below the platforms, two rails, lights
     * every four metres down both walls. */
    var wy = fy - 0.35;
    boxRoom(m, way.x0, wy, way.z0, way.x1, top, way.z1, pal.lockWall, pal.hazardDark, pal.ceil, ['z0', 'z1']);
    [tx - 0.6, tx + 0.6].forEach(function (x) { box(m, x - 0.04, wy, way.z0, x + 0.04, wy + 0.12, way.z1, pal.rib); });
    for (var z = way.z1 - 2; z > way.z0 + 1; z -= 4) {
      [-1, 1].forEach(function (s) {
        var x = tx + s * (TRAM_HW - 0.004);
        lightRun(m, [x, top - 0.5, z - 0.4], [x, top - 0.5, z + 0.4], [x, top - 0.35, z + 0.4], [x, top - 0.35, z - 0.4], pal.light, pal.ceil);
      });
      quad(m, [tw0, wy + 0.004, z - 0.05], [tw1, wy + 0.004, z - 0.05], [tw1, wy + 0.004, z + 0.05], [tw0, wy + 0.004, z + 0.05], pal.rib);
    }
    /* The engine room, through its door at the aft platform. */
    bulkhead(m, pal, fy, dE.wall[1], PLAT_HW, top, dE.wall[0], (er.x1 - er.x0) / 2, fy + ENGINE_H, false, [pal.passWall, pal.lockWall]);
    var etop = fy + ENGINE_H;
    boxRoom(m, er.x0, fy, er.z0, er.x1, etop, er.z1, pal.lockWall, pal.passFloor, pal.ceil, ['z1']);
    var glow = DRIVE_GLOW[p.palette] || DRIVE_GLOW.civil, dr = p.drive;
    [[dr.x0, dr.x1, -1], [er.x0, er.x0 + (dr.x1 - dr.x0), 1]].forEach(function (t) {
      box(m, t[0], fy, dr.z0, t[1], etop - 0.35, dr.z1, pal.bulk, pal.overhead);
      var face = t[2] < 0 ? t[0] - 0.004 : t[1] + 0.004, span = dr.z1 - dr.z0;
      for (var i = 0; i < dr.bands; i++) {
        var zb = dr.z0 + span * (i + 1) / (dr.bands + 1);
        quad(m, [face, fy + 0.3, zb - 0.06], [face, fy + 0.3, zb + 0.06], [face, etop - 0.6, zb + 0.06], [face, etop - 0.6, zb - 0.06], glow);
      }
    });
    var con = p.items.filter(function (it) { return it.kind === 'engine' && it.deck === 'junction'; })[0];
    if (con) {
      var c = con.counter, dy = fy + 0.84;
      box(m, c[0], fy, c[1], c[2], dy, c[3], pal.console);
      quad(m, [c[0], dy, c[3]], [c[2], dy, c[3]], [c[2], fy + 1.6, c[1] + 0.06], [c[0], fy + 1.6, c[1] + 0.06], pal.console);
      quad(m, [c[0] + 0.1, dy + 0.2, c[3] - 0.1], [c[2] - 0.1, dy + 0.2, c[3] - 0.1], [c[2] - 0.1, fy + 1.45, c[1] + 0.2], [c[0] + 0.1, fy + 1.45, c[1] + 0.2], glow);
    }
    lightRun(m, [-0.05, etop - 0.006, er.z0 + 0.4], [0.05, etop - 0.006, er.z0 + 0.4], [0.05, etop - 0.006, er.z1 - 0.4], [-0.05, etop - 0.006, er.z1 - 0.4], pal.light, pal.ceil);
  }

  /* THE HANGAR (Carrier): the landing, one tall bay, the pads marked out,
   * the doors at the aft end lit along their seam. Your craft on the pads
   * are drawn by render.js from your fleet. */
  function hangarMesh(m, pal, p) {
    var fy = p.deckY.hangar, bay = roomByKind(p, 'hangar'), dLH = doorById(p, 'lift-hangar');
    var top = fy + HANGAR[2];
    bulkhead(m, pal, fy, dLH.wall[1], CAR_HW, fy + CAR_H, dLH.wall[0], bay.x1, top, false, [pal.lockWall, pal.lockWall]);
    liftSign(m, pal, fy, dLH.wall[0] - 0.006, -1, 'hangar', p);
    boxRoom(m, bay.x0, fy, bay.z0, bay.x1, top, bay.z1, pal.lockWall, pal.passFloor, pal.ceil, ['z1']);
    /* The doors: two leaves across the aft wall, a lit seam and edges. */
    var zd = bay.z0 + 0.01;
    quad(m, [bay.x0 + 1, fy, zd], [-0.05, fy, zd], [-0.05, top - 1, zd], [bay.x0 + 1, top - 1, zd], pal.leaf);
    quad(m, [0.05, fy, zd], [bay.x1 - 1, fy, zd], [bay.x1 - 1, top - 1, zd], [0.05, top - 1, zd], pal.leaf);
    quad(m, [-0.05, fy, zd + 0.002], [0.05, fy, zd + 0.002], [0.05, top - 1, zd + 0.002], [-0.05, top - 1, zd + 0.002], pal.trim);
    quad(m, [bay.x0 + 1, top - 1.1, zd + 0.002], [bay.x1 - 1, top - 1.1, zd + 0.002], [bay.x1 - 1, top - 1, zd + 0.002], [bay.x0 + 1, top - 1, zd + 0.002], pal.leafEdge);
    /* The doors' control (2026-12-12): the item stood in front of the
     * seam with nothing there to press. A panel on the leaves' seam, and
     * its placard. */
    box(m, -0.22, fy + 1.0, zd + 0.004, 0.22, fy + 1.45, zd + 0.09, pal.jamb || pal.console);
    quad(m, [-0.17, fy + 1.06, zd + 0.092], [0.17, fy + 1.06, zd + 0.092], [0.17, fy + 1.39, zd + 0.092], [-0.17, fy + 1.39, zd + 0.092], pal.trim);
    plate(m, [0, fy + 1.56, zd + 0.006], [0, 0, 1], 'HANGAR DOORS', 0.009);
    /* Pads: a hazard ring and a lit centre mark each. */
    (p.hangarPads || []).forEach(function (pd) {
      var N = 16;
      for (var i = 0; i < N; i++) {
        var a0 = i / N * Math.PI * 2, a1 = (i + 1) / N * Math.PI * 2, r0 = pd.r - 0.25, r1 = pd.r;
        quad(m, [pd.x + Math.cos(a0) * r0, fy + 0.004, pd.z + Math.sin(a0) * r0], [pd.x + Math.cos(a1) * r0, fy + 0.004, pd.z + Math.sin(a1) * r0],
             [pd.x + Math.cos(a1) * r1, fy + 0.004, pd.z + Math.sin(a1) * r1], [pd.x + Math.cos(a0) * r1, fy + 0.004, pd.z + Math.sin(a0) * r1],
             i % 2 ? pal.hazard : pal.hazardDark);
      }
      quad(m, [pd.x - 0.3, fy + 0.005, pd.z - 0.3], [pd.x + 0.3, fy + 0.005, pd.z - 0.3], [pd.x + 0.3, fy + 0.005, pd.z + 0.3], [pd.x - 0.3, fy + 0.005, pd.z + 0.3], pal.trim);
    });
    /* A walkway line from the lift to the doors, and the lights. */
    quad(m, [-0.06, fy + 0.004, bay.z0 + 1], [0.06, fy + 0.004, bay.z0 + 1], [0.06, fy + 0.004, bay.z1 - 0.5], [-0.06, fy + 0.004, bay.z1 - 0.5], pal.hazard);
    for (var z = bay.z1 - 3; z > bay.z0 + 2; z -= 6) {
      [-6, 0, 6].forEach(function (x) {
        lightRun(m, [x - 0.6, top - 0.01, z - 0.15], [x + 0.6, top - 0.01, z - 0.15], [x + 0.6, top - 0.01, z + 0.15], [x - 0.6, top - 0.01, z + 0.15], pal.light, pal.ceil);
      });
    }
  }

  /* THE CAR, built at floor y = 0 and drawn where it is (render.js moves
   * it): walls with a doorway fore and aft, a light, the button panel on
   * the starboard wall, a floor indicator over each door. `doors` is the
   * pair of inner leaves shown only while it moves, so the shaft is never
   * seen. */
  var LIFT_UP = '!#4dff7a', LIFT_DOWN = '!#ff4d3d';
  /* The arrow is the button and carries the colour; the words round it are
   * its placards, all in one plain white (2026-12-24): red lettering
   * is kept for a thing you cannot use. DOWN used to be lettered in a pale red. */
  var LIFT_TAG = '!#d8e2ea';
  function carMesh(pal, p) {
    var m = mesh(), z0 = p.carZ[0], z1 = p.carZ[1], h = CAR_H, dh = DOOR_H;
    quad(m, [-CAR_HW, 0, z0], [CAR_HW, 0, z0], [CAR_HW, 0, z1], [-CAR_HW, 0, z1], pal.passFloor);
    quad(m, [-CAR_HW, h, z0], [CAR_HW, h, z0], [CAR_HW, h, z1], [-CAR_HW, h, z1], pal.ceil);
    [-CAR_HW, CAR_HW].forEach(function (x) { quad(m, [x, 0, z0], [x, 0, z1], [x, h, z1], [x, h, z0], pal.lockWall); });
    [z0, z1].forEach(function (z) {
      quad(m, [-CAR_HW, 0, z], [-DOOR_HW, 0, z], [-DOOR_HW, h, z], [-CAR_HW, h, z], pal.lockWall);
      quad(m, [DOOR_HW, 0, z], [CAR_HW, 0, z], [CAR_HW, h, z], [DOOR_HW, h, z], pal.lockWall);
      quad(m, [-DOOR_HW, dh, z], [DOOR_HW, dh, z], [DOOR_HW, h, z], [-DOOR_HW, h, z], pal.lockWall);
      quad(m, [-0.15, dh + 0.08, z + (z === z0 ? 0.004 : -0.004)], [0.15, dh + 0.08, z + (z === z0 ? 0.004 : -0.004)],
           [0.15, dh + 0.22, z + (z === z0 ? 0.004 : -0.004)], [-0.15, dh + 0.22, z + (z === z0 ? 0.004 : -0.004)], pal.trim);
    });
    lightRun(m, [-0.4, h - 0.01, z0 + 0.4], [0.4, h - 0.01, z0 + 0.4], [0.4, h - 0.01, z1 - 0.4], [-0.4, h - 0.01, z1 - 0.4], pal.light, pal.ceil);
    /* The button panel, and a lit square per button (the buttons are the
     * `liftbtn` items; this is where they are). */
    var xp = CAR_HW - 0.004, n = (p.deckOrder || []).length - 1, bs = btnStep(n);
    quad(m, [xp, 1.0, z0 + 0.2], [xp, 1.0, z0 + 0.5 + (n - 1) * bs], [xp, 1.5, z0 + 0.5 + (n - 1) * bs], [xp, 1.5, z0 + 0.2], pal.console);
    /* THE BUTTONS ARE ARROWS (2026-12-12). Astra: "change the buttons on
     * the lift to an up arrow for up and a down arrow for down and make them
     * green for up and red for down." They were one lit square each, all the
     * palette's trim, so which went where was only in the words. Which way a
     * button goes depends on the deck the car is at - the buttons are the
     * OTHER decks, top first (the `liftbtn` items), so standing at stop `hi`
     * the first `hi` go up and the rest go down - and the car is one mesh
     * for every deck. So the arrows are their own meshes, one set per stop
     * (`btns[hi]`), and render.js draws the set for where the car is. */
    var btns = [], bx = xp - 0.002;
    /* AND THEY SAY WHERE (2026-12-12). Astra: every button gets small
     * signage beside it - "up", "down". An arrow said which way, not to
     * what: on the Capital's six stops the second ▼ could be any of four
     * decks. So over each arrow the deck it goes to, and under it UP or
     * DOWN, lettered on the panel (LIFT_TAG), sized to the
     * button pitch so a six-stop car's labels never run into each other. */
    var order = p.deckOrder || [], NIN = [-1, 0, 0];
    for (var hi = 0; hi <= n; hi++) {
      var bm = mesh(), others = order.filter(function (d, k) { return k !== hi; });
      for (var i = 0; i < n; i++) {
        var zb = z0 + 0.35 + i * bs, up = i < hi;
        if (up) tri(bm, [bx, 1.18, zb - 0.07], [bx, 1.18, zb + 0.07], [bx, 1.32, zb], LIFT_UP);
        else tri(bm, [bx, 1.18, zb], [bx, 1.32, zb + 0.07], [bx, 1.32, zb - 0.07], LIFT_DOWN);
        var tag = deckTag(others[i]);
        placard(bm, [bx - 0.001, 1.415, zb], NIN, tag, Math.min(0.012, bs * 0.85 / (tag.length * 4)), LIFT_TAG);
        placard(bm, [bx - 0.001, 1.105, zb], NIN, up ? 'UP' : 'DOWN', Math.min(0.011, bs * 0.85 / 16), LIFT_TAG);
      }
      btns.push(bm);
    }
    box(m, -CAR_HW + 0.02, 0.9, z0 + 0.2, -CAR_HW + 0.06, 0.95, z1 - 0.2, pal.rib);
    /* A vision panel in each (2026-12-12): with the shaft drawn round the
     * car (liftShaftMesh), what goes past it is each deck's bands, so you
     * see the floors go by instead of a blank leaf - or the stars. */
    /* The seam where the two leaves meet, a few millimetres proud of them
     * on both faces (2026-12-18): it was drawn in the leaves' own plane,
     * leafEdge over leaf, and the stripe down the middle of the doors you
     * face the whole ride shimmered (test/liftshaft.test.js). */
    var doors = mesh(), VX = 0.14, VY0 = 1.25, VY1 = 1.7, SEAM_OFF = 0.004;
    [z0 + 0.03, z1 - 0.03].forEach(function (z) {
      wallHoles(doors, function (u, v) { return [u, v, z]; }, -DOOR_HW, DOOR_HW, 0, dh, [{ u0: -VX, u1: VX, v0: VY0, v1: VY1 }], pal.leaf);
      [z - SEAM_OFF, z + SEAM_OFF].forEach(function (zs) {
        quad(doors, [-0.02, 0.05, zs], [0.02, 0.05, zs], [0.02, VY0 - 0.04, zs], [-0.02, VY0 - 0.04, zs], pal.leafEdge);
        quad(doors, [-0.02, VY1 + 0.04, zs], [0.02, VY1 + 0.04, zs], [0.02, dh - 0.05, zs], [-0.02, dh - 0.05, zs], pal.leafEdge);
      });
    });
    return { body: m, doors: doors, btns: btns };
  }
  /* Which set of arrows the car shows at height `carY`: the stop it is at,
   * or between floors the one it is nearer. */
  function liftBtnSet(p, carY) {
    var order = (p && p.deckOrder) || [], best = 0, bd = Infinity;
    for (var i = 0; i < order.length; i++) {
      var d = Math.abs(p.deckY[order[i]] - carY);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  /* THE TRAM, built round z = 0 at floor y = 0: an open car on the rails,
   * a bench each way, grab poles, a roof with a light. */
  function tramMesh(pal) {
    var m = mesh(), hw = TRAM_HW - 0.12, hl = TRAM_L / 2;
    box(m, -hw, -0.35, -hl, hw, 0, hl, pal.console, pal.passFloor);
    [-1, 1].forEach(function (s) {
      box(m, -hw + 0.1, 0, s * (hl - 0.45), hw - 0.1, 0.45, s * (hl - 0.05), pal.seat, pal.seatPad);
      box(m, -hw + 0.1, 0.45, s * (hl - 0.12), hw - 0.1, 1.0, s * (hl - 0.02), pal.seat);
      [-hw + 0.05, hw - 0.05].forEach(function (x) { box(m, x - 0.025, 0, s * 0.6 - 0.025, x + 0.025, 2.1, s * 0.6 + 0.025, pal.rib); });
    });
    box(m, -hw, 2.1, -hl, hw, 2.18, hl, pal.console);
    lightRun(m, [-0.3, 2.095, -hl + 0.3], [0.3, 2.095, -hl + 0.3], [0.3, 2.095, hl - 0.3], [-0.3, 2.095, hl - 0.3], pal.light, pal.ceil);
    [-hl, hl].forEach(function (z) {
      quad(m, [-hw, -0.3, z], [hw, -0.3, z], [hw, -0.05, z], [-hw, -0.05, z], pal.hazard);
    });
    return m;
  }

  /* THE LIFT SHAFT (2026-12-12). Astra, riding the deck lift: she could
   * see out into open space, and it should feel like being inside a
   * vessel. The car is a closed box but for its two doorways, and nothing
   * stood round its travel, so between floors - and at a landing, through
   * the car's other doorway, the one that only opens on the bridge - the
   * doorways looked through the hull at the stars. Now the shaft is drawn:
   * four walls from just under the lowest deck the car stops at to just
   * over the car at the highest, a hole in them only where a landing door
   * is (forward for the bridge's lobby, aft for every other deck), a guide
   * rail down each side, and at every deck a hazard band at its floor and
   * a lit band over its door, so floors go past the car's vision panels.
   * Just outside the car (SHAFT_GAP) and, fore and aft, inside the landing
   * bulkheads' thickness, so at a landing the bulkhead is still what you
   * see. Static, built once with the deck, nothing per frame. */
  /* THE WELL IS THE LIFT'S (2026-12-12). Astra, in the Crawler's airlock
   * in flight: "large slabs with hazard stripes cut through the airlock's
   * walls and ceiling at odd angles". Her lift-mode ramp drops its platform
   * 46 m through her, and every deck under the airlock is built in place
   * in the same mesh - but navaldeck lays her engineering deck out without
   * knowing where the well is, and the junction passage's port side ran
   * 0.29 m into it the whole 30 m of its length: a wall, its ceiling 0.4 m
   * under the airlock's floor, its floor and a light, all standing in the
   * column the platform rides down, and seen up and down the well from the
   * platform and the landing. So once every deck is built, whatever of the
   * room stands inside the well below the airlock's floor is cut away -
   * clipped exactly at the well's sides, the way render.js rampExterior
   * cuts her skin - and where anything was cut the well is lined from the
   * lowest cut up to the airlock's floor, WELL_LINE outside the well's own
   * planes (the bay's walls, drawn with her outside, are exactly on them),
   * so a room it passes shows a shaft and not a hole. Lift hulls only: a
   * ramp's or a stair's well is open to her belly, not to her decks. */
  var WELL_LINE = 0.01;
  function liftWellClear(m, pal, p) {
    var rp = p.ramp;
    if (!rp || rp.mode !== 'lift' || !m || !m.f) return 0;
    var fy = p.decks ? p.decks.main.floorY : p.floorY;
    var x0 = rp.x0, x1 = rp.x1, z0 = Math.min(rp.foot, rp.hinge), z1 = Math.max(rp.foot, rp.hinge), yTop = fy - 0.001;
    function split(P, ax, val) {
      var lo = [], hi = [];
      for (var s = 0; s < P.length; s++) {
        var A = P[s], B = P[(s + 1) % P.length], da = A[ax] - val, db = B[ax] - val;
        if (da <= 0) lo.push(A);
        if (da >= 0) hi.push(A);
        if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
          var tt = da / (da - db), X = [A[0] + (B[0] - A[0]) * tt, A[1] + (B[1] - A[1]) * tt, A[2] + (B[2] - A[2]) * tt];
          lo.push(X); hi.push(X);
        }
      }
      return { lo: lo.length >= 3 ? lo : null, hi: hi.length >= 3 ? hi : null };
    }
    var f2 = [], c2 = [], cut = 0, low = Infinity;
    function keep(P, col) {
      var n = m.v.length;
      P.forEach(function (q) { m.v.push(q); });
      for (var k = 1; k + 1 < P.length; k++) { f2.push([n, n + k, n + k + 1]); c2.push(col); }
    }
    for (var i = 0; i < m.f.length; i++) {
      var f = m.f[i], col = m.c[i], vs = f.map(function (ix) { return m.v[ix]; });
      var bx0 = Infinity, bx1 = -Infinity, by0 = Infinity, bz0 = Infinity, bz1 = -Infinity;
      vs.forEach(function (v) { bx0 = Math.min(bx0, v[0]); bx1 = Math.max(bx1, v[0]); by0 = Math.min(by0, v[1]); bz0 = Math.min(bz0, v[2]); bz1 = Math.max(bz1, v[2]); });
      if (bx1 <= x0 || bx0 >= x1 || bz1 <= z0 || bz0 >= z1 || by0 >= yTop) { f2.push(f); c2.push(col); continue; }
      var rest = vs, sp;
      sp = split(rest, 0, x0); if (sp.lo) keep(sp.lo, col); rest = sp.hi;
      if (rest) { sp = split(rest, 0, x1); if (sp.hi) keep(sp.hi, col); rest = sp.lo; }
      if (rest) { sp = split(rest, 2, z0); if (sp.lo) keep(sp.lo, col); rest = sp.hi; }
      if (rest) { sp = split(rest, 2, z1); if (sp.hi) keep(sp.hi, col); rest = sp.lo; }
      if (rest) { sp = split(rest, 1, yTop); if (sp.hi) keep(sp.hi, col); rest = sp.lo; }
      if (!rest) continue;
      cut++;
      rest.forEach(function (q) { low = Math.min(low, q[1]); });
    }
    m.f = f2; m.c = c2;
    if (!cut) return 0;
    var e = WELL_LINE, wc = pal.lockWall;
    var a0 = x0 - e, a1 = x1 + e, b0 = z0 - e, b1 = z1 + e, yb = low - 0.05;
    quad(m, [a0, yb, b0], [a1, yb, b0], [a1, fy, b0], [a0, fy, b0], wc);
    quad(m, [a0, yb, b1], [a1, yb, b1], [a1, fy, b1], [a0, fy, b1], wc);
    quad(m, [a0, yb, b0], [a0, yb, b1], [a0, fy, b1], [a0, fy, b0], wc);
    quad(m, [a1, yb, b0], [a1, yb, b1], [a1, fy, b1], [a1, fy, b0], wc);
    return cut;
  }

  var SHAFT_GAP = 0.1, SHAFT_ZGAP = 0.08;
  function liftShaft(p) {
    if (!p || !p.carZ || !p.deckY) return null;
    var stops = (p.deckOrder || []).filter(function (dk) { return p.deckY[dk] !== undefined; });
    if (!stops.length) return null;
    var ys = stops.map(function (dk) { return p.deckY[dk]; });
    var lo = Math.min.apply(null, ys), hi = Math.max.apply(null, ys);
    var holes = { z0: [], z1: [] };
    p.doors.forEach(function (d) {
      if (!d.lift || !d.wall || p.deckY[d.deck] === undefined) return;
      var fwd = Math.min(d.wall[0], d.wall[1]) >= p.carZ[1] - 1e-6;
      holes[fwd ? 'z1' : 'z0'].push({ u0: -DOOR_HW, u1: DOOR_HW, v0: p.deckY[d.deck], v1: p.deckY[d.deck] + DOOR_H, deck: d.deck });
    });
    /* Every deck the shaft passes, stop or not, gets its bands. */
    var bands = Object.keys(p.deckY).map(function (dk) { return p.deckY[dk]; })
      .filter(function (y, i, a) { return y >= lo - 1e-6 && y <= hi + 1e-6 && a.indexOf(y) === i; });
    return { x0: -CAR_HW - SHAFT_GAP, x1: CAR_HW + SHAFT_GAP, z0: p.carZ[0] - SHAFT_ZGAP, z1: p.carZ[1] + SHAFT_ZGAP,
             y0: lo - 0.05, y1: hi + CAR_H + 0.05, holes: holes, bands: bands, stops: stops };
  }
  function liftShaftMesh(m, pal, p) {
    var S = liftShaft(p);
    if (!S) return null;
    var wall = pal.lockWall;
    [S.x0, S.x1].forEach(function (x) { quad(m, [x, S.y0, S.z0], [x, S.y0, S.z1], [x, S.y1, S.z1], [x, S.y1, S.z0], wall); });
    [['z0', S.z0], ['z1', S.z1]].forEach(function (f) {
      var z = f[1];
      wallHoles(m, function (u, v) { return [u, v, z]; }, S.x0, S.x1, S.y0, S.y1, S.holes[f[0]], wall);
    });
    quad(m, [S.x0, S.y0, S.z0], [S.x1, S.y0, S.z0], [S.x1, S.y0, S.z1], [S.x0, S.y0, S.z1], pal.hazardDark);
    quad(m, [S.x0, S.y1, S.z0], [S.x1, S.y1, S.z0], [S.x1, S.y1, S.z1], [S.x0, S.y1, S.z1], pal.ceil);
    /* The guide rails, mid-side, in the gap between car and wall. Standing
     * a hair off the wall, the pit and the head (2026-12-18): the rail's
     * back face was the wall's own plane and its ends the caps', rib over
     * lockWall and over the caps' colours, and from either side of the
     * wall the rail's line shimmered the shaft's whole height
     * (test/liftshaft.test.js). */
    var zm = (S.z0 + S.z1) / 2, RAIL_OFF = 0.003;
    [-1, 1].forEach(function (s) {
      var xa = s * (CAR_HW + 0.03), xb = s * (CAR_HW + SHAFT_GAP - RAIL_OFF);
      box(m, Math.min(xa, xb), S.y0 + RAIL_OFF, zm - 0.04, Math.max(xa, xb), S.y1 - RAIL_OFF, zm + 0.04, pal.rib);
    });
    /* The bands, a few millimetres in off the walls so they never share a
     * plane with them; not across a landing's doorway. */
    var e = 0.004;
    S.bands.forEach(function (y) {
      [[y - 0.08, y, pal.hazard], [y + DOOR_H + 0.18, y + DOOR_H + 0.23, pal.light]].forEach(function (b) {
        [S.x0 + e, S.x1 - e].forEach(function (x) { quad(m, [x, b[0], S.z0], [x, b[0], S.z1], [x, b[1], S.z1], [x, b[1], S.z0], b[2]); });
        [['z0', S.z0 + e], ['z1', S.z1 - e]].forEach(function (f) {
          var z = f[1];
          wallHoles(m, function (u, v) { return [u, v, z]; }, S.x0, S.x1, b[0], b[1], S.holes[f[0]], b[2]);
        });
      });
    });
    return S;
  }

  /* ---- LETTERING (2026-12-12) ---------------------------------------------
   * walk.js's station signs are a lit panel with dark marks for lettering
   * at a distance. These say what they mean: a 3 by 5 block font, enough
   * letters for the signs it is given, each lit pixel a quad, merged along
   * each row. Anything it has no glyph for is a space. */
  var GLYPH = {
    A: ['010', '101', '111', '101', '101'], B: ['110', '101', '110', '101', '110'], C: ['011', '100', '100', '100', '011'],
    D: ['110', '101', '101', '101', '110'], E: ['111', '100', '110', '100', '111'], F: ['111', '100', '110', '100', '100'],
    G: ['011', '100', '101', '101', '011'], H: ['101', '101', '111', '101', '101'], I: ['111', '010', '010', '010', '111'],
    K: ['101', '101', '110', '101', '101'], L: ['100', '100', '100', '100', '111'], M: ['101', '111', '111', '101', '101'],
    N: ['110', '101', '101', '101', '101'], O: ['010', '101', '101', '101', '010'], P: ['110', '101', '110', '100', '100'],
    R: ['110', '101', '110', '101', '101'], S: ['011', '100', '010', '001', '110'], T: ['111', '010', '010', '010', '010'],
    U: ['101', '101', '101', '101', '111'], V: ['101', '101', '101', '101', '010'], W: ['101', '101', '111', '111', '101'],
    Y: ['101', '101', '010', '010', '010'], '-': ['000', '000', '111', '000', '000'], '—': ['000', '000', '111', '000', '000'],
    '▲': ['010', '111', '010', '010', '010'], '▼': ['010', '010', '010', '111', '010'],
    /* The rest of the alphabet and the digits (2026-12-12), for the
     * placards beside every control: deck numbers on the lift's buttons. */
    J: ['001', '001', '001', '101', '010'], Q: ['010', '101', '101', '110', '011'], X: ['101', '101', '010', '101', '101'],
    Z: ['111', '001', '010', '100', '111'],
    '0': ['111', '101', '101', '101', '111'], '1': ['010', '110', '010', '010', '111'], '2': ['110', '001', '010', '100', '111'],
    '3': ['110', '001', '010', '001', '110'], '4': ['101', '101', '111', '001', '001'], '5': ['111', '100', '110', '001', '110'],
    '6': ['011', '100', '110', '101', '010'], '7': ['111', '001', '010', '010', '010'], '8': ['010', '101', '010', '101', '010'],
    '9': ['010', '101', '011', '001', '110'], '·': ['000', '000', '010', '000', '000'], '/': ['001', '001', '010', '100', '100']
  };
  /* `text` centred at `o`, reading along `r` (the reader's right), up `y`,
   * `px` metres a pixel. Runs of spaces close up to one. */
  function letters(m, text, o, r, px, col) {
    var s = String(text).toUpperCase().replace(/\s+/g, ' ');
    var w = s.length * 4 - 1, u0 = -w * px / 2, v0 = -2.5 * px;
    for (var i = 0; i < s.length; i++) {
      var g = GLYPH[s[i]];
      if (!g) continue;
      for (var row = 0; row < 5; row++) {
        var bits = g[row], c = 0;
        while (c < 3) {
          if (bits[c] !== '1') { c++; continue; }
          var c1 = c;
          while (c1 < 3 && bits[c1] === '1') c1++;
          var ua = u0 + (i * 4 + c) * px, ub = u0 + (i * 4 + c1) * px;
          var vb = v0 + (5 - row) * px, va = vb - px;
          var P = function (u, v) { return [o[0] + r[0] * u, o[1] + v, o[2] + r[2] * u]; };
          quad(m, P(ua, va), P(ub, va), P(ub, vb), P(ua, vb), col);
          c = c1;
        }
      }
    }
  }
  /* A sign: a lit panel `hw` by `hh` (half sizes) centred at `o`, its face
   * toward `n` (a unit vector in x/z), the lettering on that face, a
   * dark back, and a lamp pair at its ends (returned: the lamps change).
   * One or two lines of text. */
  var SIGN_LIT = '!#ffd36b', SIGN_INK = '#2a2410', SIGN_BACK = '#1c2129';
  var LAMP_AMBER = '!#ffb02e', LAMP_DARK = '#4a3814', LAMP_RED = '!#ff3b30';
  /* A deck's name as short as a button's label has room for: the flats'
   * own words, a naval deck by its number ('n2' DECK 2, 'n03' DECK 03). */
  function deckTag(d) {
    var T = { bridge: 'BRIDGE', main: 'MAIN', junction: 'ENG', hangar: 'HANGAR', flat: 'FLAT', stub: 'ENG' };
    if (T[d]) return T[d];
    var num = /^n?(\d+)$/.exec(String(d || ''));
    return num ? 'DECK ' + num[1] : String(d || '').toUpperCase().slice(0, 7);
  }
  /* SMALL SIGNAGE BESIDE A CONTROL (2026-12-12): `text` lettered flat on
   * a surface at `o` whose face points along `n` (horizontal), read by
   * someone facing it, `px` metres a pixel. No plate: it goes on the
   * control's own panel. */
  function placard(m, o, n, text, px, col) {
    letters(m, text, [o[0] + n[0] * 0.002, o[1], o[2] + n[2] * 0.002], [-n[2], 0, n[0]], px, col);
  }
  /* The same with a lit plate behind it, for a bare wall or post. Returns
   * the plate's half-width. */
  function plate(m, o, n, text, px) {
    var hw = (String(text).length * 4 - 1) * px / 2 + px * 2, hh = px * 4.5, r = [-n[2], 0, n[0]];
    var P = function (u, v, d) { return [o[0] + r[0] * u + n[0] * d, o[1] + v, o[2] + r[2] * u + n[2] * d]; };
    quad(m, P(-hw - 0.012, -hh - 0.012, -0.004), P(hw + 0.012, -hh - 0.012, -0.004), P(hw + 0.012, hh + 0.012, -0.004), P(-hw - 0.012, hh + 0.012, -0.004), SIGN_BACK);
    quad(m, P(-hw, -hh, 0), P(hw, -hh, 0), P(hw, hh, 0), P(-hw, hh, 0), SIGN_LIT);
    placard(m, o, n, text, px, SIGN_INK);
    return hw;
  }
  function signMesh(m, o, n, hw, hh, lines) {
    /* The reader faces -n; this is their right. It was [n.z, 0, -n.x] -
     * the right of someone facing -n in a right-handed frame with -z
     * ahead - but her decks have +z forward, so every sign read mirrored
     * ("ESCAPE TRUNK ▲" backwards on the Crawler's flat, Astra's playtest
     * 2026-12-12, and the tram's platform signs with it). No culling on
     * these meshes, so the flipped winding costs nothing. */
    var r = [-n[2], 0, n[0]];
    var P = function (u, v, d) { return [o[0] + r[0] * u + n[0] * d, o[1] + v, o[2] + r[2] * u + n[2] * d]; };
    quad(m, P(-hw - 0.03, -hh - 0.03, -0.02), P(hw + 0.03, -hh - 0.03, -0.02), P(hw + 0.03, hh + 0.03, -0.02), P(-hw - 0.03, hh + 0.03, -0.02), SIGN_BACK);
    quad(m, P(-hw, -hh, 0), P(hw, -hh, 0), P(hw, hh, 0), P(-hw, hh, 0), SIGN_LIT);
    var lead = [o[0] + n[0] * 0.004, o[1], o[2] + n[2] * 0.004];
    if (lines.length === 1) {
      var px1 = Math.min(hh * 2 * 0.6 / 5, (hw * 2 * 0.92) / (lines[0].length * 4));
      letters(m, lines[0], lead, r, px1, SIGN_INK);
    } else {
      var px = Math.min(hh * 2 * 0.5 / 5, (hw * 2 * 0.92) / (lines[0].length * 4));
      var px2 = Math.min(px * 0.7, (hw * 2 * 0.92) / (lines[1].length * 4));
      letters(m, lines[0], [lead[0], lead[1] + hh * 0.4, lead[2]], r, px, SIGN_INK);
      letters(m, lines[1], [lead[0], lead[1] - hh * 0.45, lead[2]], r, px2, SIGN_INK);
    }
    /* The lamps: a small box at each end, proud of both faces. */
    var lamps = { on: mesh(), a: mesh(), b: mesh(), red: mesh() };
    [-1, 1].forEach(function (s) {
      var u = s * (hw + 0.1), q = 0.06;
      var c0 = P(u - q, -q, -0.05), c1 = P(u + q, q, 0.05);
      var bx = [Math.min(c0[0], c1[0]), c0[1], Math.min(c0[2], c1[2]), Math.max(c0[0], c1[0]), c1[1], Math.max(c0[2], c1[2])];
      box(lamps.on, bx[0], bx[1], bx[2], bx[3], bx[4], bx[5], LAMP_AMBER);
      box(lamps.a, bx[0], bx[1], bx[2], bx[3], bx[4], bx[5], s < 0 ? LAMP_AMBER : LAMP_DARK);
      box(lamps.b, bx[0], bx[1], bx[2], bx[3], bx[4], bx[5], s < 0 ? LAMP_DARK : LAMP_AMBER);
      box(lamps.red, bx[0], bx[1], bx[2], bx[3], bx[4], bx[5], LAMP_RED);
    });
    return lamps;
  }
  function splitSign(text) {
    var k = text.indexOf('—');
    return k < 0 ? [text.trim()] : [text.slice(0, k).trim(), text.slice(k + 1).trim()];
  }
  function roomOn(p, dk, x, z) {
    return p.rooms.filter(function (q) { return q.deck === dk && x >= q.x0 && x <= q.x1 && z >= q.z0 && z <= q.z1; })[0] || null;
  }

  /* THE CUES' MESHES: the static parts (signs, a gate's fixed panels, a
   * hatch's runners) into the deck's mesh `m`; for each cue its moving
   * leaves, which way each goes and how far, and its lamp states. */
  function cueMeshes(m, pal, p) {
    var out = [];
    (p.cues || []).forEach(function (cue) {
      var fy = deckFy(p, cue.deck), e = { cue: cue.id, gate: cue.gate, leaves: [], dirs: [], travel: 0 };
      if (cue.kind === 'tram') {
        var f = cue.face, zg = cue.z + f * GATE_SILL, x = cue.x, rr = roomOn(p, cue.deck, x, cue.z + f * 0.5);
        var ceil = fy + (rr ? rr.y1 : CAR_H + 0.4);
        /* The fixed panels either side of the opening, out to the trackway's
         * walls, a little nearer the platform than the leaves, which run
         * behind them. */
        var zp = zg + f * 0.03;
        [-1, 1].forEach(function (s) {
          var xa = x + s * GATE_HW, xb = x + s * TRAM_HW;
          box(m, Math.min(xa, xb), fy, zp - 0.02, Math.max(xa, xb), fy + GATE_H, zp + 0.02, pal.jamb);
          box(m, Math.min(xa, xb), fy + GATE_H - 0.06, zp - 0.025, Math.max(xa, xb), fy + GATE_H, zp + 0.025, pal.hazard);
          box(m, xa - 0.04, fy, zp - 0.04, xa + 0.04, fy + GATE_H + 0.05, zp + 0.04, pal.rib);
        });
        /* Its leaves: a frame, a mid rail and a hazard top, each the
         * opening's half, sliding out behind the panels. */
        [-1, 1].forEach(function (s) {
          var lm = mesh(), xa = x + s * 0.01, xb = x + s * GATE_HW, x0 = Math.min(xa, xb), x1 = Math.max(xa, xb);
          box(lm, x0, fy + 0.08, zg - 0.015, x1, fy + 0.14, zg + 0.015, pal.leaf);
          box(lm, x0, fy + 0.55, zg - 0.015, x1, fy + 0.61, zg + 0.015, pal.leaf);
          box(lm, x0, fy + GATE_H - 0.12, zg - 0.02, x1, fy + GATE_H - 0.04, zg + 0.02, pal.hazard);
          [x0, x1 - 0.04].forEach(function (xs) { box(lm, xs, fy + 0.02, zg - 0.015, xs + 0.04, fy + GATE_H - 0.04, zg + 0.015, pal.leafEdge); });
          e.leaves.push(lm); e.dirs.push([s, 0, 0]);
        });
        e.travel = GATE_HW - 0.02;
        /* The sign, hung from the deckhead over the gate, facing the
         * platform, on two rods. */
        var sy = Math.min(ceil - 0.35, fy + 2.45), sz = cue.z + f * 0.45, n = [0, 0, f];
        [-0.6, 0.6].forEach(function (dx) { box(m, x + dx - 0.012, sy + 0.2, sz - 0.012, x + dx + 0.012, ceil, sz + 0.012, pal.rib); });
        e.lamps = signMesh(m, [x, sy, sz], n, 0.95, 0.2, splitSign(cue.sign));
      } else {
        var hw = TRUNK_HW, cx = cue.x, cz = cue.z, rm = roomOn(p, cue.deck, cx, cz);
        var hi = cue.end === 'hi';
        /* The hatch: a cover on the upper coaming at the top; at the foot,
         * one under the lower deckhead's mouth. */
        var lowIt = p.items.filter(function (q) { return q.kind === 'climb' && q.via === 'trunk' && q.up && q.link === cue.link && (hi ? q.to === cue.deck : q.deck === cue.deck); })[0];
        var yC;
        if (hi) yC = fy + 0.15;
        else {
          var top = lowIt ? deckFy(p, lowIt.to) : fy + 3, ceilY = rm ? fy + rm.y1 : top;
          yC = Math.min(ceilY, top) - 0.12;
        }
        /* Which way it opens: two leaves parting along x or z, or one
         * whole cover drawn off one way - whichever this room has the most
         * floor for beside the trunk, so a leaf is never pushed through a
         * wall (the trunks stand in a room's corner, 0.5 m off its walls).
         * Never aft at the top, where its lid stands. As far as the room
         * lets it, if not all the way. */
        var L = hw + 0.04;
        var room0 = function (dx, dz) {
          if (!rm) return 0;
          return dx > 0 ? rm.x1 - cx : dx < 0 ? cx - rm.x0 : dz > 0 ? rm.z1 - cz : cz - rm.z0;
        };
        var room1 = function (dx, dz) { return room0(dx, dz) - L - 0.05; };
        var opts2 = [
          { dirs: [[-1, 0, 0], [1, 0, 0]], need: L, avail: Math.min(room1(-1, 0), room1(1, 0)) },
          { dirs: [[1, 0, 0]], need: 2 * L, avail: room1(1, 0) },
          { dirs: [[-1, 0, 0]], need: 2 * L, avail: room1(-1, 0) },
          { dirs: [[0, 0, 1]], need: 2 * L, avail: room1(0, 1) }
        ];
        if (!hi) opts2.push({ dirs: [[0, 0, -1], [0, 0, 1]], need: L, avail: Math.min(room1(0, -1), room1(0, 1)) },
                            { dirs: [[0, 0, -1]], need: 2 * L, avail: room1(0, -1) });
        var best = opts2.reduce(function (a, b) { return Math.min(1, b.avail / b.need) > Math.min(1, a.avail / a.need) + 1e-9 ? b : a; });
        e.travel = Math.max(0, Math.min(best.need, best.avail));
        best.dirs.forEach(function (dv) {
          var lm = mesh(), two = best.dirs.length === 2;
          /* The leaf's extent across its travel: half the mouth, or all of it. */
          var a0 = two ? (dv[0] + dv[2] < 0 ? -L : 0) : -L, a1 = two ? (dv[0] + dv[2] < 0 ? 0 : L) : L;
          var alongX = dv[0] !== 0;
          if (alongX) box(lm, cx + a0, yC, cz - L, cx + a1, yC + 0.03, cz + L, pal.hatch);
          else box(lm, cx - L, yC, cz + a0, cx + L, yC + 0.03, cz + a1, pal.hatch);
          /* A hazard edge along its leading side. */
          var lead = dv[0] + dv[2] < 0 ? a1 : a0, hy0 = yC + (hi ? 0.03 : -0.004), hy1 = yC + (hi ? 0.034 : 0);
          var h0 = Math.min(lead, lead - (dv[0] + dv[2]) * 0.05), h1 = Math.max(lead, lead - (dv[0] + dv[2]) * 0.05);
          if (alongX) box(lm, cx + h0, hy0, cz - L, cx + h1, hy1, cz + L, pal.hazard);
          else box(lm, cx - L, hy0, cz + h0, cx + L, hy1, cz + h1, pal.hazard);
          e.leaves.push(lm); e.dirs.push(dv);
        });
        /* The sign, facing aft (the rungs' face, and the side the top's lid
         * leans to): at the foot across the cage's top, at the head on the
         * standing lid. */
        var sOy = hi ? fy + 0.15 + 0.62 : Math.min(yC - 0.25, fy + 2.0);
        var sOz = hi ? cz - hw - 0.085 : cz - hw - 0.05;
        e.lamps = signMesh(m, [cx, sOy, sOz], [0, 0, -1], hw - 0.05, 0.1, [cue.sign]);
      }
      out.push(e);
    });
    return out;
  }

  /* WHAT THE CUES SHOW THIS FRAME, as render parts ({ mesh, off }). `hull`
   * her hull fraction, `t` a wall clock in seconds (the lamps blink on it;
   * time-warp has no business making them strobe). A gate is as open as
   * updateDoors has it - but a tram gate also closes as the tram pulls
   * away from its platform and opens as it pulls in, over the last
   * GATE_EASE metres, because updateDoors is not run while you ride and
   * the gate you left would otherwise stand open behind you; and stays
   * shut while the tram is out. Lamps: red while the tram is out;
   * alternating while you are at the gate (it is open) or the tram is
   * between its ends; steady amber otherwise. */
  var GATE_EASE = 1.5, BLINK_HZ = 1.25;
  function cueLamp(p, cue, g, ts, t) {
    if (cue.kind === 'tram' && ts && !ts.ok) return 'red';
    var active = (g && g.open > 0.05) || (cue.kind === 'tram' && ts && ts.moving);
    if (!active) return 'on';
    return Math.floor((t || 0) * BLINK_HZ * 2) % 2 ? 'b' : 'a';
  }
  function gateOpen(p, g, ts) {
    if (!g) return 0;
    var o = g.open || 0;
    if (g.gate === 'tram' && ts) {
      if (!ts.ok) return 0;
      o *= Math.max(0, Math.min(1, 1 - Math.abs(ts.z - g.endZ) / GATE_EASE));
    }
    return o;
  }
  function cueParts(p, cm, hull, t) {
    var parts = [];
    if (!p || !cm || !cm.length) return parts;
    var byId = {}, byCue = {};
    (p.gates || []).forEach(function (g) { byId[g.id] = g; });
    (p.cues || []).forEach(function (c) { byCue[c.id] = c; });
    var ts = p.tram ? tramState(p, hull) : null;
    cm.forEach(function (e) {
      var g = byId[e.gate], cue = byCue[e.cue];
      if (!cue) return;
      var o = gateOpen(p, g, ts), tr = e.travel * o * o * (3 - 2 * o);
      e.leaves.forEach(function (lm, i) { parts.push({ mesh: lm, off: [e.dirs[i][0] * tr, 0, e.dirs[i][2] * tr] }); });
      parts.push({ mesh: e.lamps[cueLamp(p, cue, g, ts, t)] });
    });
    return parts;
  }

  /* An inside-out box: the walls of a room. `skip` names the ends that are
   * bulkheads drawn elsewhere ('ceil' for a ceiling cut round something). */
  /* THE TOWER'S GLASS (2026-10-25). Astra: "the tower has a 360 degree
   * window view". A room's side walls become a run of panes between sill
   * and head, split by mullions; on the bridge deck the aft bulkhead does
   * too either side of its door, so the view goes all the way round to the
   * flight deck or the stern behind you. The panes are portals like the
   * windscreen's — depth-only, EPS inside the wall — so the wall behind
   * each is the frame round it, and a console against the wall still
   * stands in front of the glass. */
  /* `keepOut` (2026-12-19): the radio room, where it stands against this
   * glass - off the lobby's port wall, a hand's width aft of the bridge's
   * aft bulkhead. A pane there would look at the back of the room's wall
   * (and through it, since nothing draws a wall's outside), so the port
   * wall's panes that overlap its length and the aft bulkhead's port
   * panes that overlap its width are left as wall. Two windows fewer on
   * the Capital and the Carrier, both to port; the view to starboard and
   * all the way round forward is as it was. */
  function towerGlass(room, portals, pal, fy, cy, r, aftDoor, aft, keepOut) {
    var y0 = fy + GLASS_SILL, y1 = cy - GLASS_HEAD;
    if (y1 < y0 + 0.4) return;
    function kept(lo, hi, a, b) { return keepOut && lo < b && hi > a; }
    function run(a0, a1, put) {
      var L = a1 - a0;
      if (L < 0.4) return;
      var n = Math.max(1, Math.round(L / 1.6)), step = L / n, mw = 0.06;
      for (var i = 0; i < n; i++) {
        var s0 = a0 + i * step + (i ? mw : 0), s1 = a0 + (i + 1) * step - (i < n - 1 ? mw : 0);
        put(s0, s1);
      }
    }
    [r.x0 + EPS, r.x1 - EPS].forEach(function (x, side) {
      run(r.z0 + 0.3, r.z1 - 0.3, function (z0, z1) {
        /* The port wall, where the radio room is behind it. */
        if (side === 0 && keepOut && keepOut.x1 <= r.x0 + 1e-6 && kept(z0, z1, keepOut.z0, keepOut.z1)) return;
        quad(portals, [x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0], '#000000');
      });
    });
    if (aft && aftDoor) {
      /* Between the lobby's wall and the deck's: narrow on a bridge as
       * wide as these, but they are what you see the stern through. */
      var z = aftDoor.wall[1] + EPS, gap = LOBBY_HW + 0.12;
      run(gap, r.x1 - 0.12, function (a, b) {
        quad(portals, [a, y0, z], [b, y0, z], [b, y1, z], [a, y1, z], '#000000');
        /* To port: not where the radio room is just behind this wall. */
        if (kept(-b, -a, keepOut ? keepOut.x0 : 0, keepOut ? keepOut.x1 + WALL_T : 0)) return;
        quad(portals, [-a, y0, z], [-b, y0, z], [-b, y1, z], [-a, y1, z], '#000000');
      });
    }
  }

  function boxRoom(m, x0, y0, z0, x1, y1, z1, wall, floor, ceil, skip) {
    skip = skip || [];
    if (skip.indexOf('floor') < 0) flatQuad(m, x0, x1, z0, z1, y0, floor, 'floor');
    if (skip.indexOf('ceil') < 0) flatQuad(m, x0, x1, z0, z1, y1, ceil, 'ceil');
    if (skip.indexOf('x0') < 0) quad(m, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], wall);
    if (skip.indexOf('x1') < 0) quad(m, [x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], wall);
    if (skip.indexOf('z0') < 0) quad(m, [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], wall);
    if (skip.indexOf('z1') < 0) quad(m, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], wall);
  }

  /* THE REACTOR'S POWER (2026-11-23), 0..1, for the glow. Ticking over on
   * her hotel load at a berth; at sea, more with the drive's throttle; and
   * eased, rods moving at the speed rods move. A SCRAM drops her at once
   * to the afterglow of her decay heat, about 7 % and fading over minutes
   * to a faint 1.5 %, until she is restarted, when she comes back up slower
   * than she runs. Kept on the ship (`reactor`, `_rx`), worked out from
   * the game's clock `t` (s). */
  var RX_DOCKED = 0.2, RX_IDLE = 0.3, RX_AFTER = 0.06, RX_AFTER_TAU = 300, RX_FLOOR = 0.015;
  function reactorPower(ship, t) {
    if (!ship) return 0;
    var st = ship._rx || (ship._rx = { p: null, t: t, slow: false });
    var rs = ship.reactor;
    if (rs && rs.scramAt !== undefined && rs.scramAt !== null) {
      var age = Math.max(0, t - rs.scramAt);
      st.p = RX_FLOOR + RX_AFTER * Math.exp(-age / RX_AFTER_TAU);
      st.t = t; st.slow = true;
      return st.p;
    }
    var target = ship.docked ? RX_DOCKED : Math.min(1, RX_IDLE + (1 - RX_IDLE) * Math.max(0, ship.throttle || 0));
    if (st.p === null) { st.p = target; st.t = t; return st.p; }
    var dt = Math.max(0, Math.min(3600, t - st.t));
    st.t = t;
    var tau = target > st.p ? (st.slow ? 20 : 4) : 1.5;
    st.p += (target - st.p) * (1 - Math.exp(-dt / tau));
    if (st.slow && Math.abs(target - st.p) < 0.01) st.slow = false;
    return st.p;
  }
  function scramReactor(ship, t) { if (ship) ship.reactor = { scramAt: t }; }
  function restartReactor(ship, t) {
    if (!ship) return;
    ship.reactor = null;
    if (ship._rx) { ship._rx.t = t; ship._rx.slow = true; }
  }

  /* ---- a fault's mark on the wall (faults.js, 2026-12-30) -----------------
   * Damage with a place has to be seen at that place: the owner asked for
   * hallways worth walking and inspecting, and a floating label is not
   * something to inspect. Each kind of fault is a small piece of wrecked
   * wall, with one self-lit part so it shows from the doorway of a dim
   * room, and none of them is square, framed and lit like a control:
   *
   *   strike  a punched hole in a soot ring, an ember in it, cracks out
   *   hit     a wide scorch, the plating torn and bent out, a hot edge
   *   wear    an access panel burnt out and hanging, its looms showing
   *   breach  a split seam, frost along it (kept for the venting slice)
   *
   * and, once hands have done what they can, the same riveted patch plate
   * over any of them, with a hazard strip that says a yard is still owed.
   *
   * ONE MESH PER LOOK, NOT PER FAULT. A mark is built at the origin in its
   * wall's own frame and the room draw moves it (render.js faultParts), so
   * twenty holes in a carrier are a few small uploads and twenty offsets,
   * as her door leaves are. `size` shrinks it for a crawlway: the scout's
   * scrubber space is 0.62 m high. */
  var FAULT_MARKS = {}, FAULT_WALLS = { x0: 1, x1: 1, z0: 1, z1: 1 };
  var FAULT_N = 0.045;            // how far the proudest part stands off the wall, m
  function faultMark(kind, wall, size, patched) {
    if (!FAULT_WALLS[wall]) wall = 'x0';
    var sc = Math.max(0.25, Math.min(1, Math.round((size || 1) * 20) / 20));
    var look = patched ? 'patch' : ({ strike: 1, hit: 1, wear: 1, breach: 1 }[kind] ? kind : 'strike');
    var key = look + '|' + wall + '|' + sc;
    if (FAULT_MARKS[key]) return FAULT_MARKS[key];
    var m = mesh();
    /* (u along the wall, y up, n off the wall) into the ship's metres. */
    function P(u, y, n) {
      u *= sc; y *= sc; n = Math.min(FAULT_N, n);
      return wall === 'x0' ? [n, y, u] : wall === 'x1' ? [-n, y, -u] : wall === 'z0' ? [u, y, n] : [-u, y, -n];
    }
    function rect(u0, y0, u1, y1, n, col) { quad(m, P(u0, y0, n), P(u1, y0, n), P(u1, y1, n), P(u0, y1, n), col); }
    function fan(pts, n, col) { for (var i = 1; i + 1 < pts.length; i++) tri(m, P(pts[0][0], pts[0][1], n), P(pts[i][0], pts[i][1], n), P(pts[i + 1][0], pts[i + 1][1], n), col); }
    /* A lumpy ring of points, the same lumps every time (no dice: a mark
     * is the same mark on every load). */
    function blob(ru, ry, k, wob) {
      var pts = [];
      for (var i = 0; i < k; i++) {
        var a = i / k * Math.PI * 2, w = 1 + wob * Math.sin(i * 2.4 + k);
        pts.push([Math.cos(a) * ru * w, Math.sin(a) * ry * w]);
      }
      return pts;
    }
    function bar(u0, y0, u1, y1, t, n, col) {            // a thin strip from one point to another
      var du = u1 - u0, dy = y1 - y0, l = Math.sqrt(du * du + dy * dy) || 1, pu = -dy / l * t, py = du / l * t;
      quad(m, P(u0 - pu, y0 - py, n), P(u1 - pu, y1 - py, n), P(u1 + pu, y1 + py, n), P(u0 + pu, y0 + py, n), col);
    }
    var SOOT = '#231c18', HOLE = '#050608', BARE = '#69727d', BARE2 = '#4e555f';
    if (look === 'patch') {
      rect(-0.21, -0.19, 0.21, 0.19, 0.020, '#7d8792');
      rect(-0.21, 0.165, 0.21, 0.19, 0.026, '#4d5560'); rect(-0.21, -0.19, -0.185, 0.19, 0.026, '#4d5560');
      rect(0.185, -0.19, 0.21, 0.19, 0.026, '#4d5560');
      [[-0.165, 0.13], [0.165, 0.13], [-0.165, -0.085], [0.165, -0.085]].forEach(function (r) { rect(r[0] - 0.014, r[1] - 0.014, r[0] + 0.014, r[1] + 0.014, 0.032, '#262b32'); });
      for (var h = 0; h < 7; h++) rect(-0.21 + h * 0.06, -0.19, -0.21 + (h + 1) * 0.06, -0.135, 0.028, h % 2 ? '#1d1f24' : '#d9a521');
      bar(-0.12, 0.02, 0.12, 0.06, 0.006, 0.030, '#3a4048');   // the weld across it
    } else if (look === 'strike') {
      fan(blob(0.20, 0.19, 9, 0.16), 0.006, SOOT);
      bar(0.05, 0.04, 0.27, 0.16, 0.007, 0.010, HOLE); bar(-0.04, -0.05, -0.22, -0.20, 0.007, 0.010, HOLE); bar(-0.03, 0.06, -0.12, 0.26, 0.006, 0.010, HOLE);
      fan(blob(0.085, 0.08, 7, 0.22), 0.014, HOLE);
      fan(blob(0.105, 0.10, 7, 0.22).slice(0, 4), 0.012, BARE2);     // a lip of bright metal on one side
      fan(blob(0.032, 0.030, 5, 0.1), 0.020, '!#ff7a2e');
    } else if (look === 'hit') {
      fan(blob(0.33, 0.21, 10, 0.14), 0.006, SOOT);
      fan(blob(0.19, 0.085, 7, 0.25), 0.014, HOLE);
      /* The plating either side, torn along the gash and bent out at you. */
      quad(m, P(-0.24, -0.11, 0.010), P(-0.05, -0.09, 0.016), P(-0.03, 0.10, 0.045), P(-0.21, 0.07, 0.022), BARE);
      quad(m, P(0.25, 0.10, 0.010), P(0.07, 0.085, 0.016), P(0.04, -0.09, 0.045), P(0.22, -0.08, 0.024), BARE2);
      bar(-0.17, -0.02, 0.17, 0.02, 0.008, 0.030, '!#ff4a2a');
      bar(-0.10, 0.045, 0.04, 0.06, 0.004, 0.030, '!#ffb347');
    } else if (look === 'wear') {
      fan([[-0.10, 0.13], [0.0, 0.33], [0.11, 0.13]], 0.005, SOOT);                    // the smoke went up
      rect(-0.18, -0.13, 0.18, 0.13, 0.008, HOLE);
      rect(-0.20, 0.13, 0.20, 0.15, 0.014, BARE2); rect(-0.20, -0.15, 0.20, -0.13, 0.014, BARE2);
      rect(-0.20, -0.15, -0.18, 0.15, 0.014, BARE2); rect(0.18, -0.15, 0.20, 0.15, 0.014, BARE2);
      bar(-0.17, 0.07, 0.17, 0.05, 0.008, 0.016, '#a33a32'); bar(-0.17, 0.0, 0.17, 0.02, 0.008, 0.016, '#3a66a3');
      bar(-0.17, -0.07, 0.06, -0.05, 0.008, 0.016, '#c9c2b0');
      bar(0.06, -0.05, 0.13, -0.10, 0.008, 0.022, '!#ffd23c');                         // the end that is still live
      /* Its cover, hanging by one corner. */
      quad(m, P(-0.20, -0.15, 0.020), P(0.10, -0.34, 0.040), P(0.01, -0.50, 0.040), P(-0.29, -0.31, 0.024), BARE);
    } else {
      var zig = [[-0.02, 0.33], [0.03, 0.20], [-0.03, 0.08], [0.035, -0.05], [-0.02, -0.19], [0.02, -0.33]];
      for (var zi = 0; zi + 1 < zig.length; zi++) {
        bar(zig[zi][0], zig[zi][1], zig[zi + 1][0], zig[zi + 1][1], 0.030, 0.008, '#cfe6f2');   // frost, wider than the split
        bar(zig[zi][0], zig[zi][1], zig[zi + 1][0], zig[zi + 1][1], 0.016, 0.014, HOLE);
        bar(zig[zi][0], zig[zi][1], zig[zi + 1][0], zig[zi + 1][1], 0.004, 0.020, '!#9fe8ff');
      }
    }
    return (FAULT_MARKS[key] = m);
  }
  /* The mark for one fault of this plan: the mesh, where to put it, and
   * the floor it stands on. Null for a fault with no place, or a room this
   * hull has not got. Height on the wall is breast height, lower in a low
   * room; `size` keeps it inside a crawlway's 0.6 m and a cupboard's width. */
  function faultMarkAt(plan, f, patched) {
    if (!plan || !f || f.room === null || f.room === undefined || !FAULT_WALLS[f.wall]) return null;
    var room = null, i;
    for (i = 0; i < plan.rooms.length; i++) {
      if (plan.rooms[i].id === f.room && String(plan.rooms[i].deck) === String(f.deck)) { room = plan.rooms[i]; break; }
    }
    if (!room) return null;
    var view = plan.decks ? plan.decks[f.deck] : plan;
    if (!view) return null;
    /* The floor under that room, in the room mesh's own metres: the deck's
     * (a single deck's is its cockpit's, and the rest of her is a step off
     * it), then the step back up for a room on the cockpit's level. */
    var floorY = view.floorY - (!plan.decks && plan.raised ? plan.raised.rise : 0) + floorAt(view, f.x, f.z);
    var hgt = Math.max(0.3, (room.y1 - room.y0) || 2.2);
    var alongX = f.wall.charAt(0) === 'z';                 // a z wall runs along x
    var side = alongX ? Math.min(f.x - room.x0, room.x1 - f.x) : Math.min(f.z - room.z0, room.z1 - f.z);
    /* The widest look is 0.66 m and the tallest 0.83 m (the hanging cover). */
    var size = Math.max(0.25, Math.min(1, hgt / 2.0, Math.max(0.05, side - 0.01) / 0.34));
    /* Below the eye, not at it: the E prompt is drawn across the middle of
     * the view and sat on top of a mark at 1.25 m (looked at, 2026-12-30). */
    var cy = Math.min(1.05, hgt * 0.5);
    var off = alongX ? [f.x, floorY + cy, room[f.wall]] : [room[f.wall], floorY + cy, f.z];
    return { mesh: faultMark(f.kind, f.wall, size, patched), off: off, floorY: floorY };
  }

  var ShipDeck = {
    faultMark: faultMark, faultMarkAt: faultMarkAt,
    DOOR_HW: DOOR_HW, DOOR_H: DOOR_H, WALL_T: WALL_T, PASSAGE_LEN: PASSAGE_LEN,
    LOCK_HW: LOCK_HW, DOOR_REACH: DOOR_REACH, DOOR_TIME: DOOR_TIME, SEAT: SEAT,
    reactorGlowMesh: reactorGlowMesh, reactorPower: reactorPower, scramReactor: scramReactor, restartReactor: restartReactor,
    reactorTank: reactorTank,
    reactorRods: reactorRods, trunkMesh: trunkMesh, TRUNK_HW: TRUNK_HW,
    liftShaft: liftShaft, liftBtnSet: liftBtnSet, LIFT_UP: LIFT_UP, LIFT_DOWN: LIFT_DOWN, LIFT_TAG: LIFT_TAG, WELL_RIM: WELL_RIM, deckTag: deckTag, signMesh: signMesh, cueParts: cueParts, cueLamp: cueLamp, gateOpen: gateOpen, tramState: tramState,
    GATE_HW: GATE_HW, GATE_H: GATE_H, SHAFT_GAP: SHAFT_GAP, CAR_HW: CAR_HW, TRAM_HW: TRAM_HW,
    PALETTES: PALETTES, FLAT_HULLS: FLAT_HULLS, BLOCK_HULLS: BLOCK_HULLS, blockVariant: blockVariant, SYNDICATE: SYNDICATE, NAVY: NAVY,
    CRATE_STACK: CRATE_STACK, CRATE_SCALE: CRATE_SCALE,
    paletteFor: paletteFor, plan: plan, planFitted: planFitted, updateDoors: updateDoors, leafTravel: leafTravel,
    meshes: meshes, frame: frame,
    stationScreen: stationScreen, STATION_SCREEN_PX: STATION_SCREEN_PX,
    lifeSupportScreen: lifeSupportScreen, LS: LS, LS_H: LS_H, RADIO: RADIO, RADIO_H: RADIO_H, CRAWL_H: CRAWL_H, HATCH_H: HATCH_H, roomById: roomById,
    DECKED: DECKED, TOWER: TOWER, LIFT_SPEED: LIFT_SPEED, liftSpeed: liftSpeed, liftStops: liftStops, hoistStops: hoistStops, hoistY: hoistY, berthTop: berthTop, berthSend: berthSend, berthStep: berthStep, berthSecs: berthSecs, berthState: berthState, stowState: stowState, stowSend: stowSend, stowTick: stowTick, stowSecs: stowSecs, stowWhere: stowWhere, STOW_SPEED: STOW_SPEED, CMD: CMD, fleetConsole: fleetConsole, fleetConsoleMesh: fleetConsoleMesh, LAUNCH: LAUNCH, BERTH_NAME: BERTH_NAME, STOW: STOW, STOW_W: STOW_W, stowMesh: stowMesh, wingHow: wingHow, wingLines: wingLines, wingRig: wingRig, wingPhase: wingPhase, wingPose: wingPose, wingSolid: wingSolid, wingCarry: wingCarry, meshSize: meshSize, HOIST_SPEED: HOIST_SPEED, PLATFORM_T: PLATFORM_T, TRAM_SPEED: TRAM_SPEED, tramPlan: tramPlan, DECK_NAME: DECK_NAME, STACK: STACK, STACK_NAME: STACK_NAME,
    CAR_H: CAR_H, HANGAR: HANGAR,
    stationRoles: stationRoles, ROLE_NAME: ROLE_NAME, STATION_MAX: STATION_MAX,
    doorById: doorById, roomByKind: roomByKind,
    RAISED: RAISED, raisedCockpit: raisedCockpit, floorAt: floorAt,
    rampShape: rampShape, rampMesh: rampMesh, controlPost: controlPost, rampFloor: rampFloor, rampPoint: rampPoint,
    FLEET_SMALL: FLEET_SMALL, FLEET_COCKPIT: FLEET_COCKPIT, FLEET_OWN: FLEET_OWN, fleetWallTop: fleetWallTop, FLEET_WALL: FLEET_WALL, shareFleet: shareFleet,
    LOCK_W: LOCK_W, LOCK_LAND: LOCK_LAND, RAMP_MAX: RAMP_MAX, RAMP_SLOPE: RAMP_SLOPE, RAMP_CUT_SLOPE: RAMP_CUT_SLOPE
  };

  global.ShipDeck = ShipDeck;
  if (typeof module !== 'undefined' && module.exports) module.exports = ShipDeck;
})(typeof window !== 'undefined' ? window : globalThis);
