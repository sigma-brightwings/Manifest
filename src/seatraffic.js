/* seatraffic.js — the boats and aircraft that work round a sea platform
 * (2026-12-29).
 *
 * Astra: "surrounding the seaport terminals, there should be surface
 * traffic in the form of aircraft/shuttles and sea surface traffic." A rig
 * standing alone on an empty ocean read as a model on a stand, which is
 * exactly what the small craft round an orbital dock were added to cure
 * (render.js, BUSY SPACE). This is the same idea at sea level, on the same
 * terms:
 *
 * ON RAILS, BY CONSTRUCTION (doctrine 3). Every craft rides a closed
 * circuit — a racetrack, or a circle, which is a racetrack with no
 * straights — at a constant speed, so where it is is a closed function of
 * sim time. Nothing is integrated, nothing is stored and nothing is saved:
 * a platform you come back to after a day has its ferry where a day of
 * sailing would have put it, and a time warp carries them all round with
 * everything else.
 *
 * SEEDED FROM THE PORT'S OWN IDENTITY, in a stream of its own
 * ('seatraffic|...'), so it takes no draw anything else relies on (doctrine
 * 2) and the same platform has the same craft every visit. No Math.random.
 *
 * VISUAL ONLY. They are not contacts: they are not in sys.traffic, so they
 * are not on the scanner, cannot be targeted, hailed or hit, take no pad,
 * owe nobody a fine and draw no patrol's attention. That is the tenders'
 * bargain and it is kept here for the same reason — the moment one of these
 * is solid it needs right of way, a collision rule and a place in every
 * list that walks the traffic.
 *
 * KEPT OFF THE RIG AND OUT OF ITS AIR. Nothing here comes inside
 * `launchRing` of the rig's centre, and nothing but a launch inside
 * `clearRing`. Those are measured off the rig itself (Gen.seaLayout().reach,
 * whatever the pads' tubes are this week) plus where Sim.waitingSpot stands
 * the ships holding for a pad: 0.1 km off the edge, and a second ring 0.3 km
 * past that. Aircraft keep AIR_FLOOR_KM of height as well, above a waiting
 * hull's tail and above the hold over an open dome (Sim SEA_HOLD_KM, 90 m).
 * The one place they go under it is a town's own pad: a shuttle on a run
 * comes down onto that deck, kilometres from the rig.
 * The column over the pads, where you and every trader come down, has
 * nothing of this in it.
 *
 * IN THE RIG'S OWN FRAME, ON THE GLOBE. A circuit is laid out in
 * kilometres east and north of the platform in the frame the rig itself is
 * drawn in (Sim.groundBasis; the frame of Gen.seaPad and of the city a
 * platform stands off), so a lane that points at the city goes on pointing
 * at it. That frame takes its east from the system's z axis, and on a
 * tilted world it swings against the ground under it through the day -
 * which is why nothing here depends on a bearing over the ground (see the
 * water, below). Each point is then stood on the world's sphere rather than
 * on the flat of the frame: 5 km out on a 400 km moon the sea has dropped
 * 31 m, and a ferry on the tangent plane would be flying.
 *
 * BOATS NEED WATER, ON EVERY BEARING. Because the frame swings, a boat's
 * water is not checked along its own line but all the way round: `wetKm`
 * is how far from the platform the world's own terrain (Weather.terrainAt,
 * the field the planet shader paints) is open sea, free of ice, on sixteen
 * bearings, and no boat's circuit reaches past it. Measured over the 233
 * platforms of kawartha's 512 systems on 2026-12-29: 232 have open sea to
 * 12 km on every bearing (the terrain's finest feature is some hundreds of
 * km across), 4 stand in more than 30% ice. So today the check drops the
 * boats at a handful of iced-in rigs and otherwise never bites; it is here
 * for the day a platform is moved in sight of a coast.
 *
 * TOWARD THE CITY, WHEN THERE IS ONE. `cityOf` is the one place that
 * answers "which town does this platform serve" (Gen.seaCity, built beside
 * this). Given one, the ferries run to its quay and the shuttles to its
 * pad and stand there (THE RUN, below; a town with neither has lanes that
 * turn short of it), and nothing else is routed through it; given none
 * they pick a bearing of their own from the seed.
 *
 *   plan(port)                 -> { craft: [...], wetKm, city, launchRing, clearRing }
 *   localAt(craft, t)          -> { e, n, alt, he, hn, bank }  km east/north of the port
 *   lapSeconds(craft)          -> how long before she is back where she is now
 *   stateAt(port, sys, c, t)   -> { pos, fwd, up, right } in the world, or null
 *   cityOf(port)               -> { x, y, r, km, bearing } or null
 */
(function (global) {
  'use strict';

  var TAU = Math.PI * 2;

  /* Off the rig's outermost steel. A launch works close in; everything
   * else stays outside both rings of waiting ships (Sim.waitingSpot:
   * PAD_WAIT_KM 0.1 and PAD_RING_KM 0.3, plus half a hull). */
  var LAUNCH_OFF_KM = 0.22;
  var CLEAR_OFF_KM = 0.75;
  /* The lowest anything flies. A waiting hull's top is under 0.1 km and
   * the hold over an open dome is 0.09 km above its stand. */
  var AIR_FLOOR_KM = 0.15;
  /* How far a boat's water is checked either side of its line, and how
   * closely along it. The terrain cannot change faster than 5.4e-4 of its
   * range per km (weather.js, measured), so 0.25 km misses nothing. */
  var WET_STEP_KM = 0.25;
  var WET_BEARINGS = 16;
  var WET_MOST_KM = 12;
  /* THE RUNS to a town's landings (runAt, below). A ferry stands a
   * minute and a half at each end and keeps 50 m to her right of the line
   * at mid-passage; a shuttle sits 40 s on the deck, hovers 12 s off the
   * rig, keeps 80 m right and climbs 0.25 km over the straight line
   * between her two heights - over the town's harbour side, where
   * nothing stands tall (its 230 m tower is on the far side). */
  var RUN_STAND_BOAT_S = 90, RUN_SIDE_BOAT_KM = 0.05, RUN_BERTH_KM = 0.010;
  var RUN_STAND_AIR_S = 40, RUN_HOVER_S = 12, RUN_SIDE_AIR_KM = 0.08, RUN_HUMP_KM = 0.25;
  /* Off a city's edge: boats and low aircraft turn this far short of it. */
  var CITY_OFF_KM = 0.3;
  /* Under this much of the picture's ice a boat is plausible. */
  var ICE_MAX = 0.3;

  function deps() {
    return { Gen: global.Gen, Sim: global.Sim, W: global.Weather, RNG: global.RNG, V: global.V };
  }

  /* ---- the circuit ------------------------------------------------------
   * A racetrack: two straights of length 2a, `b` either side of the centre
   * line, joined by half circles of radius b. Centre (ce, cn) km east and
   * north of the port, long axis along `bearing` (radians anticlockwise
   * from east). Run anticlockwise for dir +1. a = 0 is a circle. */
  function circuitLength(c) { return 4 * c.a + TAU * c.b; }

  /* Point and heading at arc length s, in the circuit's own (u, v). */
  function trackAt(c, s) {
    var a = c.a, b = c.b, L = circuitLength(c);
    s = ((s % L) + L) % L;
    var th, turn = 0;
    if (s < 2 * a) return { u: -a + s, v: -b, hu: 1, hv: 0, turn: 0, arc: 0 };
    s -= 2 * a;
    if (s < Math.PI * b) {
      th = -Math.PI / 2 + s / b; turn = s / (Math.PI * b);
      return { u: a + b * Math.cos(th), v: b * Math.sin(th), hu: -Math.sin(th), hv: Math.cos(th), turn: turn, arc: 1 };
    }
    s -= Math.PI * b;
    if (s < 2 * a) return { u: a - s, v: b, hu: -1, hv: 0, turn: 0, arc: 0 };
    s -= 2 * a;
    th = Math.PI / 2 + s / b; turn = s / (Math.PI * b);
    return { u: -a + b * Math.cos(th), v: b * Math.sin(th), hu: -Math.sin(th), hv: Math.cos(th), turn: turn, arc: 1 };
  }

  function smooth(x) { x = x < 0 ? 0 : x > 1 ? 1 : x; return x * x * (3 - 2 * x); }

  /* Where a craft is at sim time t: km east and north of the port, km
   * above the sea, its heading as a unit vector in the same plane, and its
   * bank (radians, positive leaning into a left turn). */
  function localAt(c, t) {
    if (c.run) return runAt(c, t);
    var L = circuitLength(c);
    var s = c.speed * t + c.phase * L;
    var k = trackAt(c, c.dir > 0 ? s : -s);
    var hu = k.hu * c.dir, hv = k.hv * c.dir;
    var cb = Math.cos(c.bearing), sb = Math.sin(c.bearing);
    var e = c.ce + k.u * cb - k.v * sb, n = c.cn + k.u * sb + k.v * cb;
    var he = hu * cb - hv * sb, hn = hu * sb + hv * cb;
    /* Height: level, or (a lane) low at the port's end and high at the
     * far one, eased so the climb starts and ends gently. With `hump` it
     * is low at BOTH ends — a lane that ends over a town. */
    var alt = c.alt || 0;
    if (c.altFar !== undefined && c.a > 0) {
      var f = (k.u + c.a + c.b) / (2 * (c.a + c.b));          // 0 at the near end
      alt = c.hump ? c.alt + (c.altFar - c.alt) * Math.sin(Math.PI * smooth(f))
                   : c.alt + (c.altFar - c.alt) * smooth(f);
    }
    /* Banked into the turn, rolled in and out over the first and last
     * fifth of it. An aircraft only: a boat stays upright. */
    var bank = 0;
    if (c.air && k.arc) {
      var g = 0.00981, want = Math.atan(c.speed * c.speed / (c.b * g));
      var lim = Math.min(want, c.bankMax || 0.8);
      bank = c.dir * lim * smooth(Math.min(k.turn, 1 - k.turn) / 0.2);
    }
    return { e: e, n: n, alt: alt, he: he, hn: hn, bank: bank };
  }

  /* ---- the run: out to a landing and back (2026-12-31) -------------------
   *
   * Astra said yes to "ferries landing at the floating town's quay and
   * shuttles at its pad". A racetrack cannot land: it never stops. So a
   * craft with somewhere to go rides a RUN instead - still a closed
   * function of sim time, still nothing stored:
   *
   *   stand at A - go - stand at B - come back,   every `period` seconds.
   *
   * A is the platform's end, out at the ring where a lane always turned
   * (the rig has no jetty and no shuttle deck of its own, and its air and
   * water are kept clear as before); B is the landing. On the way she
   * gathers speed, holds it and sheds it (the first and last RUN_EASE of
   * the time), and KEEPS TO THE RIGHT of the straight line by up to
   * `side` km, most at the middle and nothing at either end - so two
   * ferries on one line, half a period apart, pass port to port instead
   * of through each other. Standing, she turns about on the spot to face
   * the way back: a ferry on her thrusters off the quay, a shuttle on her
   * lift cells over the deck.
   *
   * ONE LANDING, ONE CRAFT. Every craft that shares a landing shares a
   * period and is spaced evenly through it, and the stand at B is shorter
   * than that spacing - so the pad never has two shuttles on it (the
   * plan checks, and the test holds it).
   *
   * Height is A's at A and B's at B with `hump` more between, so a
   * shuttle climbs away, cruises and comes down onto the deck. `pitch`
   * is how much of that slope her nose follows: a craft on lift cells
   * flies flatter than her path. */
  var RUN_EASE = 0.18;
  function runShape(u) {
    var a = RUN_EASE;
    if (u <= 0) return 0;
    if (u >= 1) return 1;
    if (u < a) return u * u / (2 * a * (1 - a));
    if (u > 1 - a) return 1 - (1 - u) * (1 - u) / (2 * a * (1 - a));
    return (u - a / 2) / (1 - a);
  }
  function runPeriod(r) { return r.standA + r.standB + 2 * r.travel; }
  /* The fastest she goes, km/s: what the test holds every step under. */
  function runTopSpeed(r) {
    var L = Math.hypot(r.bx - r.ax, r.by - r.ay);
    return Math.hypot(L, r.side * Math.PI) / (r.travel * (1 - RUN_EASE));
  }
  function runAt(c, t) {
    var r = c.run, T = runPeriod(r);
    var tau = (((t / T + c.phase) % 1) + 1) % 1 * T;
    var dx = r.bx - r.ax, dy = r.by - r.ay, L = Math.hypot(dx, dy) || 1;
    var ux = dx / L, uy = dy / L, rx = uy, ry = -ux;          // along, and to her right going out
    /* Heading at fraction f going out (s = 1) or coming back (s = -1). */
    function heading(f, s) {
      var hx = ux * L + s * r.side * Math.PI * Math.cos(Math.PI * f) * rx;
      var hy = uy * L + s * r.side * Math.PI * Math.cos(Math.PI * f) * ry;
      var hl = Math.hypot(hx, hy);
      return Math.atan2(s * hy / hl, s * hx / hl);
    }
    function height(f) { return r.altA + (r.altB - r.altA) * f + (r.hump || 0) * Math.sin(Math.PI * f); }
    var f, s = 1, ang, moving = true;
    if (tau < r.standA) {
      /* Standing at A: about, in the middle half of the stand. */
      var a0 = heading(0, -1), a1 = heading(0, 1);
      f = 0; moving = false;
      ang = a0 + (((a1 - a0) % TAU + TAU) % TAU) * smooth((tau / r.standA - 0.25) / 0.5);
    } else if (tau < r.standA + r.travel) {
      f = runShape((tau - r.standA) / r.travel); ang = heading(f, 1);
    } else if (tau < r.standA + r.travel + r.standB) {
      var b0 = heading(1, 1), b1 = heading(1, -1);
      f = 1; moving = false;
      ang = b0 + (((b1 - b0) % TAU + TAU) % TAU) * smooth(((tau - r.standA - r.travel) / r.standB - 0.25) / 0.5);
    } else {
      f = 1 - runShape((tau - r.standA - r.travel - r.standB) / r.travel); s = -1; ang = heading(f, -1);
    }
    var off = s * r.side * Math.sin(Math.PI * f);
    /* The slope of her path, as a climb per km flown, for her nose. */
    var climb = 0;
    if (moving && (r.pitch || 0) > 0) {
      var slope = ((r.altB - r.altA) + (r.hump || 0) * Math.PI * Math.cos(Math.PI * f)) / L;
      climb = s * slope * r.pitch;
    }
    return { e: r.ax + ux * L * f + rx * off, n: r.ay + uy * L * f + ry * off, alt: height(f),
             he: Math.cos(ang), hn: Math.sin(ang), bank: 0, climb: climb, f: f, standing: !moving };
  }
  /* How long one lap takes, seconds, whichever kind of circuit it is. */
  function lapSeconds(c) { return c.run ? runPeriod(c.run) : circuitLength(c) / c.speed; }

  /* ---- the water --------------------------------------------------------- */

  /* Latitude and longitude of the point `km` from the port on a bearing
   * over the ground (anticlockwise from true east). */
  function latLonAt(port, km, bearing) {
    var R = port.parentBody.radius, e = km * Math.cos(bearing), n = km * Math.sin(bearing);
    var cl = Math.cos(port.lat), sl = Math.sin(port.lat), co = Math.cos(port.lon), so = Math.sin(port.lon);
    /* up, east, north at the port, in the world's equatorial frame. */
    var x = R * cl * co - e * so - n * sl * co;
    var y = R * cl * so + e * co - n * sl * so;
    var z = R * sl + n * cl;
    var l = Math.sqrt(x * x + y * y + z * z);
    return { lat: Math.asin(z / l), lon: Math.atan2(y, x) };
  }
  function wetAt(port, km, bearing) {
    var d = deps(), w = port.parentBody;
    if (!d.W || !d.W.terrainAt || !d.W.padDir || !w) return false;
    var ll = latLonAt(port, km, bearing);
    var ta = d.W.terrainAt(w, d.W.padDir(w, ll.lat, ll.lon), null);
    return ta.sea > 0.5 && ta.ice < ICE_MAX && !ta.lava;
  }
  /* How far out the sea is open on every bearing, km, up to `most`. */
  function wetKm(port, most) {
    if (!wetAt(port, 0, 0)) return 0;
    for (var r = WET_STEP_KM; r <= most; r += WET_STEP_KM) {
      for (var i = 0; i < WET_BEARINGS; i++) if (!wetAt(port, r, i / WET_BEARINGS * TAU)) return r - WET_STEP_KM;
    }
    return most;
  }
  /* The farthest a circuit's line gets from the port, km. */
  function farthestKm(c) {
    if (c.run) return Math.max(Math.hypot(c.run.ax, c.run.ay), Math.hypot(c.run.bx, c.run.by)) + c.run.side;
    var cb = Math.cos(c.bearing), sb = Math.sin(c.bearing), far = 0;
    [-c.a, c.a].forEach(function (u) {
      var e = c.ce + u * cb, n = c.cn + u * sb;
      far = Math.max(far, Math.sqrt(e * e + n * n) + c.b);
    });
    return far;
  }
  /* The closest a circuit's line comes to a point (x, y), km, plan view. */
  function nearestTo(c, x, y) {
    if (c.run) {
      /* To the straight line of the run; her keeping right is inside `side`. */
      var r = c.run, dx = r.bx - r.ax, dy = r.by - r.ay, L2 = dx * dx + dy * dy || 1;
      var k = Math.max(0, Math.min(1, ((x - r.ax) * dx + (y - r.ay) * dy) / L2));
      return Math.max(0, Math.hypot(x - r.ax - dx * k, y - r.ay - dy * k) - r.side);
    }
    var cb = Math.cos(c.bearing), sb = Math.sin(c.bearing);
    var pu = (x - c.ce) * cb + (y - c.cn) * sb, pv = -(x - c.ce) * sb + (y - c.cn) * cb;
    var qu = Math.max(-c.a, Math.min(c.a, pu));
    var d = Math.sqrt((pu - qu) * (pu - qu) + pv * pv);
    /* Inside the racetrack the nearest line is b - d away; outside, d - b. */
    return Math.abs(d - c.b);
  }
  function nearestKm(c) { return nearestTo(c, 0, 0); }

  /* The city this platform stands off, if it has one: its centre in km in
   * the port's frame, its radius, how far and on what bearing. THE ONE
   * PLACE THAT KNOWS HOW A PLATFORM RECORDS ITS CITY: Gen.seaCity(port)
   * -> { x, y, r, quay, pad, padZ } or null. A platform with none answers
   * null, and its lanes take a bearing from the seed. */
  function cityOf(port) {
    var Gen = global.Gen;
    var c = port && Gen && Gen.seaCity ? Gen.seaCity(port) : null;
    if (!c || typeof c.x !== 'number' || typeof c.y !== 'number') return null;
    var km = Math.sqrt(c.x * c.x + c.y * c.y);
    if (!(km > 0)) return null;
    var pt = function (q) { return q && typeof q.x === 'number' && typeof q.y === 'number' ? { x: q.x, y: q.y } : null; };
    return { x: c.x, y: c.y, r: Math.max(0, c.r || 0), km: km, bearing: Math.atan2(c.y, c.x),
             /* The two places traffic lands, when the town has them. */
             quay: pt(c.quay), pad: pt(c.pad), padZ: typeof c.padZ === 'number' ? c.padZ : 0 };
  }

  /* ---- the plan ---------------------------------------------------------
   * Sizes are a craft's length in km. Speeds are km/s: a launch 6 to 9
   * m/s, a ferry 9 to 13, a freighter 5 to 8; a flyer 35 to 50 and a
   * shuttle 55 to 90, which on a quarter-kilometre turn is a bank of about
   * fifty degrees and is capped there. */
  var PLANS = {};

  /* A lane out from the port along `bearing`: its near end touches
   * `inner` km from the centre. */
  function lane(bearing, inner, a, b) {
    var d = inner + b + a;
    return { ce: Math.cos(bearing) * d, cn: Math.sin(bearing) * d, bearing: bearing, a: a, b: b };
  }

  function plan(port) {
    var d = deps();
    if (!port || !port.seaPlatform || !port.parentBody || !d.Gen || !d.Gen.seaLayout || !d.RNG) return null;
    var city = cityOf(port);
    var reach = d.Gen.seaLayout().reach;
    var key = port.id + '|' + port.lat + '|' + port.lon + '|' + reach + '|' +
              (city ? [city.x, city.y, city.r, city.quay ? city.quay.x + ':' + city.quay.y : '',
                       city.pad ? city.pad.x + ':' + city.pad.y + ':' + city.padZ : ''].join(',') : '');
    if (PLANS[key]) return PLANS[key];
    var rng = new d.RNG('seatraffic|' + port.name + '|' + port.id);
    var launchRing = reach + LAUNCH_OFF_KM, clearRing = reach + CLEAR_OFF_KM;
    var craft = [], i, c, tries;
    var wet = wetKm(port, WET_MOST_KM);
    /* May a boat sail this? Water all round to its farthest point, and
     * not through the city. */
    function sails(c) {
      if (farthestKm(c) > wet) return false;
      return !city || nearestTo(c, city.x, city.y) >= city.r + CITY_OFF_KM;
    }
    /* A lane's bearing: at the city, spread a little so two craft do not
     * run one line, or anywhere at all. */
    function toward(spread) { return city ? city.bearing + rng.range(-spread, spread) : rng.angle(); }
    /* Half a lane's length: the seed's, or what fits short of the city. */
    function laneHalf(lo, hi, inner, b) {
      var a = rng.range(lo, hi);
      if (!city) return a;
      var room = (city.km - city.r - CITY_OFF_KM - inner - 2 * b) / 2;
      return Math.max(0, Math.min(a, room));
    }

    /* EVERY DRAW IS TAKEN WHETHER OR NOT THE CRAFT IS KEPT, so a boat
     * dropped for want of water does not change which aircraft the
     * platform has, nor where they are. */
    var nLaunch = rng.int(1, 2), nFerry = rng.int(1, 2), nFreight = rng.int(1, 2);
    var nShuttle = rng.int(2, 3), nFlyer = rng.int(1, 2);
    function put(kind, air, c, size, speed, more) {
      var o = { kind: kind, air: air, size: size, speed: speed, phase: rng.next(),
                dir: rng.chance(0.5) ? 1 : -1,
                ce: c.ce, cn: c.cn, bearing: c.bearing, a: c.a, b: c.b, alt: 0 };
      for (var m in (more || {})) o[m] = more[m];
      if (c.keep) craft.push(o);
      return o;
    }
    /* THE RUNS (above). The craft a landing serves are made as they
     * always were - every draw taken, in the same order, so a platform
     * with no town plans exactly what it did - and then, where the town
     * has the landing, put on a run to it in place of the lane. */
    var ferries = [], shuttles = [];
    function runsTo(list, bx, by, make) {
      if (!list.length) return;
      /* A point `clearRing` out from the rig on the way to the landing. */
      var d = Math.hypot(bx, by) || 1, ux = bx / d, uy = by / d;
      var runs = list.map(function (o) { return make(o, ux, uy, d); });
      /* One period for all of them: the longest any needs. */
      var T = 0;
      runs.forEach(function (r) { T = Math.max(T, runPeriod(r)); });
      var base = list[0].phase;                          // read before the loop writes over it
      list.forEach(function (o, i) {
        var r = runs[i];
        r.standA += T - runPeriod(r);                    // the slack is spent standing off the rig
        /* Never longer at the landing than most of the gap to the next
         * one in; what is cut is spent standing off the rig instead. */
        var most = T / list.length * 0.7;
        r.standA += Math.max(0, r.standB - most);
        r.standB = Math.min(r.standB, most);
        o.run = r;
        /* SPACED BY WHEN THEY REACH THE LANDING, not by when they leave
         * the rig: they sail at their own speeds, so evenly spaced
         * departures arrive bunched (the first cut of this had two
         * shuttles on the pad at once). */
        o.phase = (((r.standA + r.travel) / T - base - i / list.length) % 1 + 1) % 1;
        o.ce = o.cn = o.bearing = o.a = o.b = 0; o.dir = 1;
        o.speed = runTopSpeed(r);
        delete o.altFar; delete o.hump;
      });
    }
    /* Launches: round the rig, close in. */
    for (i = 0; i < nLaunch; i++) {
      c = { ce: 0, cn: 0, bearing: 0, a: 0, b: launchRing + rng.range(0.03, 0.2) };
      c.keep = sails(c);
      put('launch', false, c, rng.range(0.012, 0.016), rng.range(0.006, 0.009));
    }
    /* Ferries: out toward the city and back. */
    for (i = 0; i < nFerry; i++) {
      var fb = rng.range(0.10, 0.18), fa = laneHalf(1.2, 2.6, clearRing, fb);
      c = lane(toward(0.10), clearRing, fa, fb);
      /* Bound for the quay she needs only the open water to it. */
      c.keep = (city && city.quay) ? wet >= Math.hypot(city.quay.x, city.quay.y) : sails(c);
      var fo = put('ferry', false, c, rng.range(0.040, 0.055), rng.range(0.009, 0.013));
      if (city && city.quay) ferries.push(fo);
    }
    /* Freighters: a long beat PAST the platform, never up to it - the
     * shipping lane a rig is built beside. Four lines tried, each its own
     * draws, the first that has its water and misses the city kept. */
    for (i = 0; i < nFreight; i++) {
      var fr = null;
      for (tries = 0; tries < 4; tries++) {
        var gb = rng.angle(), ga = rng.range(3.0, 5.0), gw = rng.range(0.3, 0.5);
        var pass = clearRing + rng.range(0.4, 1.4) + gw;      // the centre line's offset
        c = { ce: -Math.sin(gb) * pass, cn: Math.cos(gb) * pass, bearing: gb, a: ga, b: gw };
        if (!fr && sails(c)) fr = c;
      }
      c = fr || c; c.keep = !!fr;
      put('freighter', false, c, rng.range(0.09, 0.14), rng.range(0.005, 0.008));
    }
    /* Shuttles: a lane toward the city, low at the platform's end and
     * high at the far one (low at both when the far end is a town). */
    for (i = 0; i < nShuttle; i++) {
      var sb2 = rng.range(0.25, 0.40), sa = laneHalf(2.5, 5.0, clearRing, sb2);
      c = lane(toward(0.30), clearRing, sa, sb2);
      c.keep = true;
      var so = put('shuttle', true, c, rng.range(0.020, 0.028), rng.range(0.055, 0.090),
                   { alt: rng.range(AIR_FLOOR_KM, 0.25), altFar: rng.range(0.8, 1.5), hump: !!city, bankMax: 0.87 });
      if (city && city.pad) shuttles.push(so);
    }
    /* Flyers: wide level circles, the pattern. Over a city they would be
     * among its towers, so they stay inside its near edge or go round
     * outside its far one, whichever the seed's circle is nearer. */
    for (i = 0; i < nFlyer; i++) {
      var rad = clearRing + rng.range(0.5, 2.1);
      if (city && Math.abs(rad - city.km) < city.r + CITY_OFF_KM) {
        var inside = city.km - city.r - CITY_OFF_KM;
        rad = inside >= clearRing ? inside : city.km + city.r + CITY_OFF_KM;
      }
      c = { ce: 0, cn: 0, bearing: 0, a: 0, b: rad, keep: true };
      put('flyer', true, c, rng.range(0.014, 0.018), rng.range(0.035, 0.050),
          { alt: rng.range(0.35, 0.9), bankMax: 0.6 });
    }
    /* To the quay: bows in, stopped a boat's half length and ten metres
     * short of it, with the sea open all the way (or she was not kept,
     * above). Her speed is the one she drew. */
    if (city && city.quay) {
      ferries = ferries.filter(function (o) { return craft.indexOf(o) >= 0; });
      runsTo(ferries, city.quay.x, city.quay.y, function (o, ux, uy, d) {
        var a = clearRing + o.size / 2, b = d - o.size / 2 - RUN_BERTH_KM, L = b - a;
        return { ax: ux * a, ay: uy * a, bx: ux * b, by: uy * b, side: RUN_SIDE_BOAT_KM,
                 altA: 0, altB: 0, hump: 0, pitch: 0,
                 travel: L / (o.speed * (1 - RUN_EASE)), standA: RUN_STAND_BOAT_S, standB: RUN_STAND_BOAT_S };
      });
    }
    /* To the pad: down onto the deck, her belly a metre off it (a
     * shuttle's hull is 0.14 of her length below her middle), from a hover
     * at the ring at the height she drew. */
    if (city && city.pad) {
      runsTo(shuttles, city.pad.x, city.pad.y, function (o, ux, uy, d) {
        var a = clearRing + o.size / 2;
        return { ax: ux * a, ay: uy * a, bx: city.pad.x, by: city.pad.y, side: RUN_SIDE_AIR_KM,
                 altA: o.alt, altB: city.padZ + o.size * 0.14 + 0.001, hump: RUN_HUMP_KM, pitch: 0.4,
                 travel: (d - a) / (o.speed * (1 - RUN_EASE)), standA: RUN_HOVER_S, standB: RUN_STAND_AIR_S };
      });
    }
    return (PLANS[key] = { craft: craft, wetKm: wet, city: city, launchRing: launchRing, clearRing: clearRing });
  }

  /* ---- in the world -----------------------------------------------------
   * Position and attitude at sim time t. The point (e, n) of the port's
   * frame is stood on the world's own sphere: along R up + e east + n
   * north from the world's centre, at the sea's radius plus the height.
   * `fwd` follows the track, climb and all (two points on it a metre of
   * travel apart, in the SAME frame, so it is the track's heading and not
   * the planet's spin); `up` is the sea's vertical there, leaned by the
   * bank. */
  function stateAt(port, sys, c, t) {
    var d = deps(), V = d.V, host = port && port.parentBody;
    if (!host || !d.Sim || !d.Sim.groundBasis || !d.Sim.bodyState || !V) return null;
    var gb = d.Sim.groundBasis(port, sys, t);
    if (!gb) return null;
    var centre = d.Sim.bodyState(host, sys, t).pos;
    var R = V.dist(gb.entrance.pos, centre);
    function at(q) {
      var dir = V.norm(V.add(V.add(V.scale(gb.up, R), V.scale(gb.east, q.e)), V.scale(gb.north, q.n)));
      return V.scale(dir, R + q.alt);
    }
    var q0 = localAt(c, t), p0 = at(q0);
    /* A craft on a run may be standing still, so her nose is her heading
     * (and the share of her climb she pitches to), not where she is a
     * metre on. */
    var p1 = c.run ? at({ e: q0.e + 0.001 * q0.he, n: q0.n + 0.001 * q0.hn, alt: q0.alt + 0.001 * q0.climb })
                   : at(localAt(c, t + 0.001 / c.speed));
    var fwd = V.norm(V.sub(p1, p0));
    var right = V.norm(V.cross(V.norm(p0), fwd));
    var up = V.cross(fwd, right);
    if (q0.bank) {
      var cbk = Math.cos(q0.bank), sbk = Math.sin(q0.bank);
      var u2 = V.add(V.scale(up, cbk), V.scale(right, sbk));
      right = V.sub(V.scale(right, cbk), V.scale(up, sbk));
      up = u2;
    }
    return { pos: V.add(centre, p0), fwd: fwd, up: up, right: right, local: q0 };
  }

  /* For the tests: a platform planned again from nothing. */
  function forget() { PLANS = {}; }

  var SeaTraffic = {
    forget: forget, plan: plan, lapSeconds: lapSeconds, runPeriod: runPeriod, runTopSpeed: runTopSpeed, localAt: localAt, stateAt: stateAt, cityOf: cityOf,
    nearestKm: nearestKm, nearestTo: nearestTo, farthestKm: farthestKm, circuitLength: circuitLength, trackAt: trackAt,
    latLonAt: latLonAt, wetAt: wetAt, wetKm: wetKm, CITY_OFF_KM: CITY_OFF_KM,
    LAUNCH_OFF_KM: LAUNCH_OFF_KM, CLEAR_OFF_KM: CLEAR_OFF_KM, AIR_FLOOR_KM: AIR_FLOOR_KM
  };
  global.SeaTraffic = SeaTraffic;
  if (typeof module !== 'undefined' && module.exports) module.exports = SeaTraffic;
})(typeof window !== 'undefined' ? window : globalThis);
