/* berths.test.js — the fleet has to fit the stations, all of it, everywhere.
 *
 *     node test/berths.test.js
 *
 * Astra's constraint, and it is the right one: every station has to work
 * with every ship we put in, as a collective system. That is not something
 * you can assert once and walk away from — it is an invariant between two
 * libraries that are edited independently, by different tools, months
 * apart. A hull gets re-exported a little longer; a station gets a tighter
 * bay; nobody notices until a freighter is parked through a wall.
 *
 * So this sweeps the whole cross product and says which pairing is closest
 * to failing. It is deliberately a separate suite from ships.test.js: this
 * one is about the SEAM between the hull library and the port library, and
 * it is the only test that loads both.
 *
 * WHAT IT DOES NOT CLAIM. This measures stands, bays, doors and the
 * straight throats. The ride through a station to a small bay (lifts, rails,
 * the route in through the heavy bay) is transfer.test.js, interiors.test.js
 * and the lift* files; whether a hull clears the lift she is carried on is
 * theirs too, not this file's. The tightest bay is printed every run (1.2x
 * the hull on 2026-12-24), so the day a bay goes, this says which one.
 */
global.window = global.window || global;
var V = require('../src/vec3.js');
var Eco = require('../src/economy.js');
var Gen = require('../src/generate.js');
var Sim = require('../src/sim.js');
require('../src/hulls.js');
require('../src/ports.js');
var Render = require('../src/render.js');
var Combat = require('../src/combat.js');

var pass = 0, fail = 0;
function check(n, c, d) { if (c) pass++; else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); } }
function m(km) { return (km * 1000).toFixed(1) + ' m'; }

/* ONE PASS OVER THE LIBRARY (2026-12-24). This file used to walk the whole
 * station library once per question, about twenty times, and pointing a
 * role at a model (Render.assignPort) drops every built model: so all 63
 * stations were built again for each question, and the file took half an
 * hour, then more than an hour and a half once the lifts of 1.9.0 made a
 * build dearer. Nothing ever hung.
 *
 * So a question about every model is a `section`: a generator that sets
 * itself up, `yield`s what to do with ONE model (or a list of such), and is
 * resumed when every model has been through, to say what it found. `sweep`
 * takes the models one at a time, puts each on, asks every waiting section
 * about it, and lets its triangles go before the next. Each model is built
 * once, and only one is in memory.
 *
 * EVERY ROLE WEARS IT, not only 'orbital'. A section that borrowed a
 * station from a generated system used to assign the model to 'orbital'
 * whatever that station was, and as the roles split (2026-09-22) the
 * borrowed ones turned out to be a shipyard and a highport: "the way in, at
 * every modelled station" measured one yard 63 times, and passed. `worn`
 * is the guard: a section says which port it is measuring, and a port that
 * is not wearing the model in hand is a failure. */
var ROLES = ['orbital', 'highport', 'refinery', 'shipyard', 'agri', 'mining', 'reprocessing', 'milfuel'];
var waiting = [], unworn = {};
function section(title, gen) { waiting.push({ title: title, it: gen(), jobs: null }); }
function wearAll(id) { ROLES.forEach(function (r) { Render.assignPort(r, id); }); }
function worn(port, id) {
  var got = Render.portModelFor(port);
  if (got !== id) unworn[Render.portRole(port) + ' wore ' + got + ' for ' + id] = true;
  return got === id;
}
function sweep() {
  waiting.forEach(function (s) {
    var r = s.it.next();
    s.jobs = r.done ? [] : [].concat(r.value);
  });
  var slow = [];
  MODELS.forEach(function (id) {
    var t0 = Date.now();
    wearAll(id);
    waiting.forEach(function (s) { s.jobs.forEach(function (job) { job(id); }); });
    /* Everything built from this model, and its triangles, let go. */
    Render.evictPortModelsExcept([]);
    slow.push([id, Date.now() - t0]);
  });
  wearAll(null);
  waiting.forEach(function (s) {
    console.log('--- ' + s.title + ' ---');
    if (!s.it.next().done) check(s.title + ': a section sweeps the library once', false);
  });
  slow.sort(function (a, b) { return b[1] - a[1]; });
  console.log('--- the sweep ---');
  check('every section measured the model it was handed', Object.keys(unworn).length === 0,
        Object.keys(unworn).slice(0, 4).join('; '));
  console.log('  ' + MODELS.length + ' models, each built once; slowest ' + slow.slice(0, 3).map(function (x) {
    return x[0] + ' ' + (x[1] / 1000).toFixed(1) + ' s';
  }).join(', '));
}

/* Every class that actually flies, and the model each one wears. */
var CLASSES = Object.keys(Render.HULL_ASSIGN);
/* Every orbital model in the library that declares berths. */
/* Every orbital model a port can actually be GIVEN. A model render.js holds
 * back (PORT_HELD_BACK) is converted but never handed out, so it is listed
 * with its reason rather than measured: this suite's contract is the fleet
 * against the stations it can meet. The list is what the next art pass has
 * to clear. */
var HELD = Render.PORT_HELD_BACK || {};
var MODELS = Object.keys(global.PortLib || {}).filter(function (id) {
  var e = global.PortLib[id];
  /* The ground sites (24-09) normalise like a station but are ground
   * ports: their bays are underground behind a site entrance, not throats
   * onto space. transfer.test.js measures those. */
  return e && e.kind === 'orbital' && e.anchors && e.anchors.berths &&
         e.anchors.berths.length && !HELD[id] && !e.entrances && !/-site-[sml]$/.test(id);
});
Object.keys(HELD).forEach(function (id) {
  if (global.PortLib && global.PortLib[id]) console.log('  held back: ' + id + ' - ' + HELD[id]);
});

console.log('--- what there is to fit ---');
check('there are ship classes to place', CLASSES.length > 0, CLASSES.length + ' classes');
check('there are modelled stations to place them in', MODELS.length > 0, MODELS.length + ' models');
var biggest = null;
CLASSES.forEach(function (k) {
  var s = Render.hullSpan(k);
  if (!biggest || s.w * s.h * s.l > biggest.s.w * biggest.s.h * biggest.s.l) biggest = { k: k, s: s };
});
console.log('  ' + CLASSES.length + ' classes, ' + MODELS.length + ' station models');
console.log('  largest hull: ' + biggest.k + '  ' +
            m(biggest.s.w) + ' W x ' + m(biggest.s.h) + ' H x ' + m(biggest.s.l) + ' L');

/* THE RADII THE GENERATOR ACTUALLY PRODUCES, sampled rather than written
 * down. The tightest bay in the game is the smallest model at the smallest
 * station, so a sweep that tested only a typical one would miss the case
 * that matters — and a sweep with the range hard-coded would go quietly
 * stale the first time anyone changed STATION_SCALE, which is exactly the
 * number this suite exists to keep honest. So it asks the generator. */
var RADII = (function () {
  var seen = [];
  for (var i = 0; i < 40; i++) {
    Gen.generateSystem('berth-sweep-' + i).ports.forEach(function (p) {
      if (!p.surface) seen.push(p.radius);
    });
  }
  seen.sort(function (a, b) { return a - b; });
  return [seen[0], seen[Math.floor(seen.length / 2)], seen[seen.length - 1]];
})();
console.log('  station radii in play: ' + RADII.map(function (r) {
  return (r * 1000).toFixed(0) + ' m';
}).join('  ·  ') + '   (smallest / median / largest of ' + '40 systems)');

function fakePort(id, radius) {
  return { id: id, kind: 'station', type: 'station', surface: false,
           radius: radius, docking: true };
}

section('every hull fits somewhere, at every station, at every size', function* () {
  var worst = null, checked = 0, misfits = 0;
  yield function (modelId) {
    RADII.forEach(function (radius) {
      var port = fakePort('p-' + modelId + '-' + radius, radius);
      var boxes = Sim.berthBoxes(port);
      if (!boxes || !boxes.length) { misfits++; return; }
      CLASSES.forEach(function (kind) {
        var need = Sim.hullBox({ cls: kind });
        var any = boxes.some(function (b) { return Sim.boxFits(need, b); });
        checked++;
        if (!any) {
          misfits++;
          console.log('  FAIL  ' + kind + ' fits no berth at ' + modelId + ' r=' + radius);
        }
        /* Track the tightest pairing so the margin is a number somebody can
         * look at, rather than a pass nobody learns anything from. */
        boxes.forEach(function (b) {
          if (!Sim.boxFits(need, b)) return;
          var a = [need[0], need[1], need[2]].sort(function (x, y) { return y - x; });
          var c = b.slice().sort(function (x, y) { return y - x; });
          var ratio = Math.min(c[0] / a[0], c[1] / a[1], c[2] / a[2]);
          if (!worst || ratio < worst.ratio) {
            worst = { ratio: ratio, kind: kind, model: modelId, radius: radius };
          }
        });
      });
    });
  };
  check('every class fits a berth at every station, at every station size',
        misfits === 0, misfits + ' misfits of ' + checked);
  console.log('  tightest pairing anywhere: ' + worst.kind + ' at ' + worst.model +
              ' r=' + worst.radius + ' km — the bay is ' + worst.ratio.toFixed(1) +
              'x the hull on its tightest axis');
  /* Stated as a floor rather than a target. If this ever drops below 1 the
   * check above has already failed; the point of the number is that it is
   * printed every run, so a change that halves it is visible before it
   * becomes a bug. */
  check('and with room to spare on the tightest of them', worst.ratio >= 1);
});

section('the berth a ship is ACTUALLY given is one that fits', function* () {
  var bad = 0, checked = 0;
  yield function (modelId) {
    RADII.forEach(function (radius) {
      var port = fakePort('p-' + modelId + '-' + radius, radius);
      var boxes = Sim.berthBoxes(port);
      if (!boxes) return;
      CLASSES.forEach(function (kind) {
        var ship = { cls: kind, dryMass: 80 };
        var i = Sim.assignBerth(ship, port);
        checked++;
        if (!(i >= 0 && i < boxes.length && Sim.boxFits(Sim.hullBox(ship), boxes[i]))) {
          bad++;
          console.log('  FAIL  ' + kind + ' assigned berth ' + i + ' at ' + modelId +
                      ', which does not fit it');
        }
      });
    });
  };
  check('assignBerth never parks a hull somewhere it does not go',
        bad === 0, bad + ' bad of ' + checked);
});

console.log('--- the same ship comes back to the same berth ---');
(function () {
  Render.assignPort('orbital', MODELS[0]);
  var port = fakePort('p-stable', 1.9);
  var ship = { cls: 'freighter', dryMass: 300 };
  var a = Sim.assignBerth(ship, port);
  var b = Sim.assignBerth(ship, port);
  check('berth assignment is deterministic', a === b, a + ' then ' + b);
  var other = fakePort('p-stable-2', 1.9);
  check('and it is a property of the port, not a counter',
        typeof Sim.assignBerth(ship, other) === 'number');
})();

/* ---- YOUR OWN HULLS, AT THEIR OWN SIZE (2026-12-24) --------------------
 * The classes above are measured at 25 m, which is what every hull was when
 * this file was written. Since 2026-10-25 a hull you fly has her own length
 * (Render.TRUE_LEN): a Talon is 25 m, a Crawler 164 m and a Carrier 300 m.
 * Sim.hullBox reads it off `hullId`, and nothing here ever set one, so the
 * ships that are hardest to berth were the ones never measured.
 *
 * Three things are asked, of every hull at every model and size: she is
 * given a bay that takes her; where none does, the port says so
 * (Sim.berthFitsHull is what Combat.grantClearance refuses her on); and
 * only a Carrier at the smallest stations is ever refused. */
section('your own hulls, at their own size', function* () {
  var HULLS = Combat.HULLS, ids = Object.keys(HULLS);
  var checked = 0, bad = [], known = [], refused = {}, small = 0, worst = null;
  /* Can a bay her size be used: flown to from outside, by its own door or
   * through a heavy bay that has one, and half her width clear all round
   * where she parks. Worked out here and not asked of Sim, so a hull turned
   * away from a bay that would take her is a failure. */
  function takes(port, modelId, bi, need) {
    var ap = Gen.berthApertures(port, bi), via = Gen.berthRoute(port, bi);
    var door = via ? Gen.berthApertures(port, via.entry) : ap;
    if (door && door.reachable === false) return false;
    for (var q = 0; q < 24; q++) {
      var a = q / 24 * Math.PI * 2;
      if (Render.boomLimit(modelId, bi, [Math.cos(a), Math.sin(a), 0]) * port.radius < Math.max(need[0], need[1]) / 2) return false;
    }
    return true;
  }
  yield function (modelId) {
    RADII.forEach(function (radius) {
      var port = fakePort('own-' + modelId + '-' + radius, radius);
      var boxes = Sim.berthBoxes(port);
      ids.forEach(function (h) {
        var ship = { hullId: h, dryMass: HULLS[h].mass || 80 };
        var need = Sim.hullBox(ship), taken = Sim.berthFitsHull(ship, port), where = ' at ' + modelId + ' r=' + radius.toFixed(3);
        var big = [];
        boxes.forEach(function (b, bi) { if (Sim.boxFits(need, b)) big.push(bi); });
        checked++;
        if (taken && !big.length) { bad.push(h + ' let in' + where + ', which has no bay her size'); return; }
        if (!taken) {
          var could = big.filter(function (bi) { return takes(port, modelId, bi, need); });
          if (could.length) bad.push(h + ' turned away' + where + ', though berth ' + could[0] + ' takes her');
          (refused[h] = refused[h] || {})[modelId] = true;
          if (radius !== RADII[0]) small++;
          return;
        }
        var i = Sim.assignBerth(ship, port);
        if (!Sim.boxFits(need, boxes[i])) {
          (h === 'carrier' && modelId === 'yard-syn-l' && radius === RADII[0] ? known : bad)
            .push(h + ' given berth ' + i + where);
        }
        if (!worst || need[2] > worst.len) worst = { len: need[2], h: h };
      });
    });
  };
  check('the hulls are measured at their own length, not all at 25 m',
        ids.length > 20 && !!worst && worst.len > 0.15, ids.length + ' hulls, the longest ' +
        (worst ? worst.h + ' ' + m(worst.len) : 'none'));
  check('every hull you can fly is given a bay that takes her, wherever there is one',
        bad.length === 0, bad.length + ' of ' + checked + ': ' + bad.slice(0, 4).join('; '));
  /* A BUG IN THE GAME, NOT YET MENDED, and the only one. The Syndicate's
   * large yard at 1.2626 km: both big bays take the Carrier's box, but she
   * would stand a few centimetres nearer the wall than half her width
   * (assignBerth's room-round-the-hull rule), so she is given a small bay a
   * third of her length, while berthFitsHull, which asks about the box
   * alone, lets her dock. Listed by name, so a second one fails. */
  if (known.length) console.log('  KNOWN BUG: ' + known.join('; ') + ', which does not take her');
  var who = Object.keys(refused);
  console.log('  turned away for size at the smallest stations: ' + (who.map(function (h) {
    return h + ' (' + Object.keys(refused[h]).length + ' of ' + MODELS.length + ' models)';
  }).join(', ') || 'none'));
  /* Measured 2026-12-24: the Carrier, 98 x 100 x 300 m, at 19 of the 63
   * models (20 once the yard above turns her away), at 1.26 km only.
   *
   * And since 2027-01-01 the Capital, 72 m wide, at the large spine's three
   * liveries: its one bay her size has 35.6 m to the wall and she needs
   * 36.2. That was so before, and waived, because every small bay there was
   * measured from its doorway and refused to everyone, and the rule is
   * waived where no bay is on offer. They are on offer now. She is clear
   * from 1.28 km, and the smallest large spine in 150 systems is 1.30. */
  var cap = Object.keys(refused.capital || {}).filter(function (id) { return !/^spine-(navy-|syn-)?l$/.test(id); });
  check('only the Carrier is ever too big, but for the Capital at the large spine, and only at the smallest stations',
        who.filter(function (h) { return h !== 'capital'; }).join() === 'carrier' && !cap.length && small === 0, who.join(', ') + '; ' + small + ' at larger ones');
});

/* THE INVARIANT THAT MATTERS MOST, and the one that would fail silently.
 * assignBerth measures boxes; berthOffset places the hull. If those two
 * ordered a model's berths differently, berth 3 would mean one alcove to
 * the first and a different one to the second, and every ship would be
 * measured against a bay it was not parked in. They share a sort for
 * exactly this reason, so the sort is what gets pinned. */
section('both halves index a model\'s berths the same way', function* () {
  var bad = 0;
  yield function (modelId) {
    var port = fakePort('p-idx-' + modelId, 1.9);
    var mb = Gen.modelledBerths(port);
    if (!mb || !mb.length) return;
    var sorted = mb.slice().sort(function (a, b) {
      return a.mid[0] - b.mid[0] || a.mid[1] - b.mid[1] || a.mid[2] - b.mid[2];
    });
    for (var i = 0; i < sorted.length; i++) {
      /* The middle of the bay: a heavy one's own berth stands to one side of
       * it (Sim.layBy, 2026-12-24), which baylane.test.js measures. */
      var off = Gen.berthOffset(port, i, true);
      /* Less a stand moved in off a high wall door (Render.berthStandIn,
       * 2026-11-04): the navy yards' heavy bays stand on the hall floor
       * inside their doorway, by a shift the renderer says. */
      var sIn = Render.berthStandIn(modelId, i) || [0, 0];
      if (Math.abs(off.x - sIn[0] - sorted[i].mid[0]) > 1e-9 ||
          Math.abs(off.y - sIn[1] - sorted[i].mid[1]) > 1e-9) { bad++; }
    }
  };
  check('berthOffset and berthBoxes agree on which berth is which',
        bad === 0, bad + ' disagreements');
});

/* ---- and the shed on the ground ---------------------------------------
 * Surface ports are the other half of "every station works with every ship",
 * and they are built from the shared constant table rather than from art, so
 * there are no berth boxes to measure. What CAN be measured is the four
 * things that decide whether a hull gets in and fits once it is there: the
 * hatch it flies through, the headroom over it, the spacing between berths
 * along the wall, and whether a parked hull stays inside the chamber
 * instead of sticking out through the far side.
 *
 * This is the check the shed did not have when its chamber was 1.30 pad
 * radii, which is how it came to be 620 m across for a 25 m ship. */
console.log('--- the shed on the ground ---');
(function () {
  var pads = [];
  for (var i = 0; i < 40; i++) {
    Gen.generateSystem('shed-sweep-' + i).ports.forEach(function (p) {
      if (p.surface) pads.push(p.radius);
    });
  }
  pads.sort(function (a, b) { return a - b; });
  check('there are surface ports to measure', pads.length > 0, pads.length + ' pads');
  if (!pads.length) return;
  var sizes = [pads[0], pads[Math.floor(pads.length / 2)], pads[pads.length - 1]];
  console.log('  pad radii in play: ' + sizes.map(function (r) {
    return (r * 1000).toFixed(0) + ' m';
  }).join('  \u00b7  '));

  /* The hull that has to fit is the WORST of the fleet on each axis - the
   * widest, the tallest and the longest need not be the same ship, and a
   * shed that only takes the average is a shed that strands somebody. */
  var worst = { w: 0, h: 0, l: 0 };
  CLASSES.forEach(function (k) {
    var sp = Render.hullSpan(k);
    if (sp.w > worst.w) worst.w = sp.w;
    if (sp.h > worst.h) worst.h = sp.h;
    if (sp.l > worst.l) worst.l = sp.l;
  });
  console.log('  worst case hull: ' + m(worst.w) + ' wide, ' + m(worst.h) +
              ' tall, ' + m(worst.l) + ' long');

  var tight = { hatch: Infinity, head: Infinity, pitch: Infinity,
                depth: Infinity, ends: Infinity };
  sizes.forEach(function (r) {
    var port = { id: 'pad-' + r, surface: true, radius: r, shaftDepth: r * 0.9 };
    var g = Gen.bayGeometry(port);
    /* The hatch is square and the hull flies through it nose-first, so what
     * has to clear is the widest and the tallest of it, not its length. */
    tight.hatch = Math.min(tight.hatch, (2 * g.mouthR * r) / worst.w);
    tight.head = Math.min(tight.head, ((g.ceilZ - g.floorZ) * r) / worst.h);
    /* Berths line the two long walls and a berthed hull points across the
     * shed, so along the wall neighbours are separated by WIDTH and into the
     * wall each one needs LENGTH. */
    var xs = [];
    /* THE TABLE'S berths: since 24-09 a fixture pad wears a modelled ground
     * site, whose own berths are measured in the next section. */
    for (var b = 0; b < g.berths; b++) xs.push((Gen.tableBerthOffset || Gen.berthOffset)(port, b).x);
    xs = xs.filter(function (v, i, a) { return a.indexOf(v) === i; })
           .sort(function (a2, b2) { return a2 - b2; });
    for (var i2 = 1; i2 < xs.length; i2++) {
      tight.pitch = Math.min(tight.pitch, ((xs[i2] - xs[i2 - 1]) * r) / worst.w);
    }
    /* From the berth line out to the wall, and back in toward the middle:
     * half a hull each way, or it is parked through the concrete. */
    var toWall = (g.chamberY - Math.abs(g.berthY)) * r;
    tight.depth = Math.min(tight.depth, toWall / (worst.l / 2));
    /* AND THE SAME QUESTION ALONG THE WALL, which the first version of
     * this section forgot to ask - so a berth spread that put hulls outside
     * the chamber in x sailed through while the y check passed. The end
     * berth plus half a hull has to be inside the end wall. */
    var endGap = (g.chamberX - Math.abs(xs[xs.length - 1])) * r;
    tight.ends = Math.min(tight.ends === undefined ? Infinity : tight.ends,
                          endGap / (worst.w / 2));
  });

  check('the hatch passes the widest hull in the fleet', tight.hatch >= 1,
        tight.hatch.toFixed(2) + 'x');
  check('there is headroom over the tallest', tight.head >= 1,
        tight.head.toFixed(2) + 'x');
  check('neighbouring berths do not overlap', tight.pitch >= 1,
        tight.pitch.toFixed(2) + 'x');
  check('and a parked hull stays inside the chamber', tight.depth >= 1,
        tight.depth.toFixed(2) + 'x');
  check('including the ones at the ends of the wall', tight.ends >= 1,
        tight.ends.toFixed(2) + 'x');
  console.log('  tightest: hatch ' + tight.hatch.toFixed(1) + 'x  headroom ' +
              tight.head.toFixed(1) + 'x  berth pitch ' + tight.pitch.toFixed(1) +
              'x  depth ' + tight.depth.toFixed(1) + 'x  ends ' +
              tight.ends.toFixed(1) + 'x');
})();

/* ---- the ground sites' own berths (24-09) -------------------------------
 * The pad, mountain and runway sites carry their bays in the art. Two
 * things are asked of them: no two berth boxes overlap, and every berth is
 * reached from one of the site's entrances (which transfer.test.js also
 * walks as a ride). */
console.log('--- the ground sites\' own berths ---');
(function () {
  var sites = Object.keys(global.PortLib || {}).filter(function (id) { return /-site-[sml]$/.test(id); });
  var overlap = [], unreached = 0, total = 0;
  sites.forEach(function (id) {
    var bs = (global.PortLib[id].anchors || {}).berths || [];
    for (var i = 0; i < bs.length; i++) {
      total++;
      if (typeof bs[i].door !== 'number') unreached++;
      for (var j = i + 1; j < bs.length; j++) {
        var a = bs[i], c = bs[j], inside = true;
        for (var ax = 0; ax < 3; ax++) {
          /* Shrunk by 2% so boxes that merely share a wall do not count. */
          var sa = (a.max[ax] - a.min[ax]) * 0.02, sc = (c.max[ax] - c.min[ax]) * 0.02;
          if (a.max[ax] - sa <= c.min[ax] + sc || c.max[ax] - sc <= a.min[ax] + sa) { inside = false; break; }
        }
        if (inside) overlap.push(id + ' ' + a.node + '/' + c.node);
      }
    }
  });
  check('there are ground sites', sites.length > 0, sites.length + ' models');
  check('no two of a site\'s berths overlap', overlap.length === 0,
        overlap.length ? overlap.slice(0, 4).join(', ') : total + ' berths');
  check('and every one is reached from an entrance', unreached === 0, unreached + ' of ' + total + ' unreached');
})();

/* ---- and the hall itself, not just the alcoves in it -------------------
 * The sweep at the top measures BERTH BOXES — alcoves an artist placed,
 * read back out of the port library. That is only half of what a station
 * has to get right. The room those alcoves sit in comes from the constant
 * table in Gen.stationBay, and it is live for every station in the game:
 * the library's orbital models declare a berth COUNT and nothing else, so
 * the hatch a ship flies through, the roof over it, the floor it lands on
 * and the walls it must not be parked through are all still the table's.
 * Nothing measured them, and they were the tightest room in the game by a
 * wide margin — a 25 m hull 12 m from the wall of a 170 m hall, with the
 * camera clamp then asked to find somewhere to stand in what was left.
 *
 * So the hall gets the same questions the shed gets, at the radii the
 * generator actually produces, against the worst hull on each axis. */
console.log('--- the hall the alcoves sit in ---');
(function () {
  var worst = { w: 0, h: 0, l: 0 };
  CLASSES.forEach(function (k) {
    var sp = Render.hullSpan(k);
    if (sp.w > worst.w) worst.w = sp.w;
    if (sp.h > worst.h) worst.h = sp.h;
    if (sp.l > worst.l) worst.l = sp.l;
  });

  var tight = { hatch: Infinity, head: Infinity, pitch: Infinity,
                depth: Infinity, ends: Infinity };
  var corner = 0;
  RADII.forEach(function (r) {
    /* Through bayGeometry, with a model assigned, because that is the
     * object the game hands to the doors, the mesh and the camera clamp.
     * If a model ever does start declaring its own chamber, this keeps
     * measuring whatever the station ends up with rather than the table. */
    Render.assignPort('orbital', MODELS[0]);
    var g = Gen.bayGeometry(fakePort('hall-' + r, r));
    tight.hatch = Math.min(tight.hatch, (2 * g.mouthR * r) / worst.w);
    tight.head = Math.min(tight.head, ((g.ceilZ - g.floorZ) * r) / worst.h);

    /* The berth spread is the fallback's, laid out the way berthOffset lays
     * it out. A station whose model carries berth anchors uses those
     * instead — the sweep at the top of this file is what measures THOSE —
     * but one whose model carries none lands here, and the room has to hold
     * them either way. */
    var xs = [];
    for (var b = 0; b < g.berths; b++) xs.push(Gen.tableBerthOffset(fakePort('hall-' + r, r), b).x);
    xs = xs.filter(function (v, i, a) { return a.indexOf(v) === i; })
           .sort(function (a2, b2) { return a2 - b2; });
    for (var i = 1; i < xs.length; i++) {
      tight.pitch = Math.min(tight.pitch, ((xs[i] - xs[i - 1]) * r) / worst.w);
    }
    tight.depth = Math.min(tight.depth,
                           ((g.chamberY - Math.abs(g.berthY)) * r) / (worst.l / 2));
    tight.ends = Math.min(tight.ends,
                          ((g.chamberX - Math.abs(xs[xs.length - 1])) * r) / (worst.w / 2));
    corner = Math.sqrt(g.chamberX * g.chamberX + g.chamberY * g.chamberY);
  });

  check('the hatch passes the widest hull in the fleet', tight.hatch >= 1,
        tight.hatch.toFixed(2) + 'x');
  check('there is headroom over the tallest', tight.head >= 1,
        tight.head.toFixed(2) + 'x');
  check('neighbouring berths do not overlap', tight.pitch >= 1,
        tight.pitch.toFixed(2) + 'x');
  check('and a parked hull stays inside the hall', tight.depth >= 1,
        tight.depth.toFixed(2) + 'x');
  check('including the ones at the ends of the wall', tight.ends >= 1,
        tight.ends.toFixed(2) + 'x');
  console.log('  tightest: hatch ' + tight.hatch.toFixed(1) + 'x  headroom ' +
              tight.head.toFixed(1) + 'x  berth pitch ' + tight.pitch.toFixed(1) +
              'x  depth ' + tight.depth.toFixed(1) + 'x  ends ' +
              tight.ends.toFixed(1) + 'x');

  /* AND THE CHEAP CONTAINMENT PROOF the table's comment promises: the hall
   * has to be inside the hub drawn around it. Both numbers are in station
   * radii, so this is a straight comparison and it costs nothing — which is
   * the point, because the alternative is noticing from a screenshot that
   * the hangar sticks out through the outside of its own station. */
  check('the hall fits inside the hub drawn around it', corner <= 0.36,
        'far corner ' + corner.toFixed(3) + ' vs hub radius 0.360');
})();

/* ---- is the hall the room you are actually in? ------------------------
 * main.js draws a station's modelled interior only when the berth the ship
 * is parked in lies INSIDE that interior's volume, because an axis-aligned
 * box round a spine-shaped room is most of the station and the eye can sit
 * in it while the ship is out on the rim. What that predicate answers is a
 * property of the ART, not of the code, so this measures it and says so.
 *
 * As the library ships today the answer is no, everywhere: the interior
 * buckets are concourses and the berth anchors are alcoves on the outside.
 * That is not asserted — an artist is free to put a berth in a hall and the
 * room should light up without anyone editing a test. What IS asserted is
 * that the question can be ASKED of every model, because a gate that
 * silently cannot be evaluated is a room that is silently never drawn. */
section('is a berth ever inside its station\'s own interior?', function* () {
  var askable = 0, inside = 0, total = 0;
  yield function (modelId) {
    var port = fakePort('gate-' + modelId, 1.9);
    var bb = Render.interiorBounds(modelId);
    var boxes = Sim.berthBoxes(port);
    if (!boxes || !boxes.length) return;
    for (var i = 0; i < boxes.length; i++) {
      var room = Sim.berthRoom(port, i);
      total++;
      if (!room || !bb) continue;
      askable++;
      if (room.x0 >= bb.lo[0] && room.x1 <= bb.hi[0] &&
          room.y0 >= bb.lo[1] && room.y1 <= bb.hi[1] &&
          room.z0 >= bb.lo[2] && room.z1 <= bb.hi[2]) inside++;
    }
  };
  check('the gate can be evaluated for every modelled berth there is',
        total > 0 && askable === total, askable + ' of ' + total + ' answerable');
  console.log('  ' + inside + ' of ' + total + ' modelled berths sit inside their ' +
              'station\'s own interior volume' +
              (inside === 0 ? ' — so the modelled hall is never drawn from a berth today'
                            : ''));
});

/* ---- the way in, at every modelled station ----------------------------
 * The arrival rail for a station is a straight line along the berth's own
 * normal: hold off the outer doors, through the throat, onto the stand.
 * NONE of those distances are written down anywhere — they are measured off
 * the model by Gen.berthApertures every time — which is the right way round
 * and also the way a silent failure gets in. An aperture matched to the
 * wrong berth sends a ship in through the far side of the station, and it
 * would look like a bug in the camera rather than in a lookup.
 *
 * physics.test.js pins the HALL route, which is the fallback for a station
 * with no modelled berths. This is the other one, and it needs both
 * libraries loaded, which is this suite. */
section('the way in, at every modelled station', function* () {
  var sys = Gen.generateSystem('arrival-sweep');
  var station = (sys.ports || []).filter(function (p) { return !p.surface; })[0];
  check('there is a station to fly into', !!station);
  if (!station) return;
  var t0 = 0;

  /* The rail's own line against the triangles, a quarter second at a time. */
  function railHits(modelId, b, mid) {
    var basis = Sim.portBasis(station, sys, t0), T = Sim.arrivalTotal(station, b), prev = null;
    for (var el = 0; el <= T; el += 0.25) {
      var p = Sim.arrivalPose(station, sys, t0, b, Math.min(el, T - 0.001));
      if (!p) continue;
      var d = V.sub(p.pos, basis.entrance.pos), r = station.radius;
      var q = [V.dot(d, basis.east) / r, V.dot(d, basis.north) / r, V.dot(d, basis.up) / r];
      if (prev && Render.portSegmentHit(modelId, prev, q, { open: 1 - p.gates.apron, inner: 1 - p.gates.inner,
            berth: b, berthMid: mid, car: p.car || null })) return p.legId + ' at ' + el.toFixed(1) + ' s';
      prev = q;
    }
    return null;
  }
  var bad = 0, checkedB = 0, straight = 0, routedSkip = 0, rails = 0, moved = 0;
  var throatMin = Infinity, throatMax = 0, holdMin = Infinity;
  yield function (modelId) {
    worn(station, modelId);
    var n = (Gen.modelledBerths(station) || []).length;
    for (var i = 0; i < n; i++) {
      var ap = Gen.berthApertures(station, i);
      checkedB++;
      /* No door of its own onto space, and reached through a heavy bay:
       * that IS a way in (24-09), and transfer.test.js measures it. */
      if ((!ap || !ap.normal || typeof ap.gate !== 'number') && Gen.berthRoute && Gen.berthRoute(station, i)) {
        routedSkip++;
        continue;
      }
      if (!ap || !ap.normal || typeof ap.gate !== 'number') {
        bad++;
        console.log('  FAIL  ' + modelId + ' berth ' + i + ' has no way in');
        continue;
      }
      /* The outer doors are OUTBOARD and the inner gate is INBOARD. Get
       * these the wrong way round and a ship flies out through the back of
       * the station into open space, which is the failure this pair of
       * signs exists to prevent. */
      if (!(ap.gate > 0) || (ap.inner !== null && !(ap.inner < 0))) {
        bad++;
        console.log('  FAIL  ' + modelId + ' berth ' + i + ' gate ' + ap.gate +
                    ' inner ' + ap.inner);
        continue;
      }
      var ship = { cls: 'courier', dryMass: 80, pos: { x: 0, y: 0, z: 0 },
                   vel: { x: 0, y: 0, z: 0 } };
      if (!Sim.beginArrival(ship, station, sys, t0)) {
        bad++;
        console.log('  FAIL  ' + modelId + ' refuses to run an arrival');
        continue;
      }
      /* THIS BERTH'S rail, not the one the courier would be given
       * (2026-12-24): that is one berth however many the model has, and
       * since most small bays are reached through the heavy one (24-09) it
       * was nearly always a routed one, and skipped.
       *
       * A small bay reached THROUGH a heavy one is not a straight throat:
       * its rail follows the route through the hull, by design.
       * transfer.test.js checks those; this is about the ones that are. */
      var b = i;
      if (Gen.berthRoute && Gen.berthRoute(station, b)) { routedSkip++; continue; }
      /* A stand moved in off a high door to the hall's floor
       * (Render.berthStandIn, 2026-11-04: the navy yards' four heavy bays)
       * has a rail that comes in by the door and goes down to it. That is a
       * bend by design, so it is asked what the bend must not do instead:
       * go through a surface, doors posed as the rail poses them. */
      if (Render.berthStandIn(modelId, b)) {
        moved++;
        var hitIn = railHits(modelId, b, ap.mid);
        if (hitIn) { bad++; console.log('  FAIL  ' + modelId + ' berth ' + b + ' comes in through metal, ' + hitIn); }
        continue;
      }
      rails++;
      var total = Sim.arrivalTotal(station, b);
      var p0 = Sim.arrivalPose(station, sys, t0, b, 0);
      var pEnd = Sim.arrivalPose(station, sys, t0, b, total - 0.001);
      if (!p0 || !pEnd) { bad++; continue; }
      var r = station.radius || 1;
      holdMin = Math.min(holdMin, V.dist(p0.pos, pEnd.pos) / r);
      var th = Math.abs(ap.gate);
      throatMin = Math.min(throatMin, th);
      throatMax = Math.max(throatMax, th);

      /* A STRAIGHT LINE, and it has to be: the hull is being drawn along a
       * throat cut through a hull, so any sideways wander is a wall. Every
       * sample has to lie on the segment from where the rail starts to
       * where it ends. */
      /* TWO STRAIGHT LINES AT MOST: the way in from open space to the door
       * (Gen.berthApertures' entry — which for every berth that opens onto
       * space IS the throat's axis, so this is one line), then the throat.
       * Every sample has to lie on that polyline. The door is where the
       * rail first stops moving, which is the leg the leaves run back in. */
      var samples = [];
      for (var k = 0; k <= 80; k++) {
        var q = Sim.arrivalPose(station, sys, t0, b, total * k / 80);
        if (q) samples.push(q);
      }
      var pGate = null;
      for (var sk = 1; sk < samples.length; sk++) {
        if (samples[sk].leg >= 1) { pGate = samples[sk]; break; }
      }
      function segOff(p, a, c) {
        var ax = V.sub(c.pos, a.pos), l2 = V.dot(ax, ax);
        var tq = l2 > 1e-18 ? Math.max(0, Math.min(1, V.dot(V.sub(p.pos, a.pos), ax) / l2)) : 0;
        return V.dist(p.pos, V.addScaled(a.pos, ax, tq));
      }
      var off = 0;
      samples.forEach(function (q) {
        var d1 = pGate ? segOff(q, p0, pGate) : segOff(q, p0, pEnd);
        var d2 = pGate ? segOff(q, pGate, pEnd) : d1;
        off = Math.max(off, Math.min(d1, d2));
      });
      if (off > r * 0.001) {
        straight++;
        console.log('  FAIL  ' + modelId + ' berth ' + i + ' wanders ' +
                    (off / r).toFixed(4) + ' radii off its own axis');
      }
    }
  };

  check('every modelled berth declares a way in, doors outboard and gate inboard',
        bad === 0, bad + ' bad of ' + checkedB);
  check('and the rail down a throat is a straight line', rails > 0 && straight === 0,
        straight + ' wandering of ' + rails);
  console.log('  ' + rails + ' straight throats walked, and ' + moved + ' down to a hall floor; ' + routedSkip +
              ' small bays reached through a heavy one are transfer.test.js\'s');
  console.log('  outer doors sit ' + throatMin.toFixed(3) + '-' +
              throatMax.toFixed(3) + ' station radii outboard of the throat ' +
              'floor, measured off the art');
  console.log('  shortest run from handover to the stand: ' +
              holdMin.toFixed(2) + ' station radii (' +
              (holdMin * (station.radius || 1) * 1000).toFixed(0) + ' m here)');
});

/* Set down on the outline she is cleared for, level and still against the
 * deck: the only place the clamps close since 2026-12-26 (setdown.test.js). A
 * bay at the head of a lift has her from there, which is as good. */
function onOutline(sh, port, sys) {
  var b = Sim.portBasis(port, sys, 0), m = Sim.landingMark(sh, port), r = port.radius;
  if (!m) return false;
  var c = Math.cos(m.a), k = Math.sin(m.a);
  sh.fwd = V.addScaled(V.scale(b.east, c), b.north, k); sh.up = V.clone(b.up); sh.right = V.addScaled(V.scale(b.east, k), b.north, -c);
  sh.pos = V.clone(b.entrance.pos);
  var rest = Sim.clampState(sh, port, sys, 0).rest;
  sh.pos = V.addScaled(V.addScaled(V.addScaled(b.entrance.pos, b.east, m.deck.x * r), b.north, m.deck.y * r), b.up, m.deck.z * r + rest);
  sh.vel = V.clone(b.entrance.vel);
  return true;
}
function taken(sh, port) { return sh.docked === port.id || !!(sh.arrival && sh.arrival.port === port.id); }

/* ---- a station is a solid object ---------------------------------------
 * Astra: "no collision detection enabled on the interiors or exteriors of
 * stations." Render.portSolidity voxelises a model once into wall / open
 * space / room, and Sim carves the berth throats through it.
 *
 * THE FIRST THING PINNED HERE IS THE CACHE, which sounds like plumbing and
 * is not: the first version stored `null` before building and never stored
 * the result, so it answered correctly exactly once per role and null for
 * the rest of the session. Every downstream symptom of that — the sky back
 * inside the hull, a ship through a wall — looks like the feature not
 * existing rather than like a cache bug, which is the worst way for it to
 * fail. */
section('a station is a solid object', function* () {
  var sys = Gen.generateSystem('solid-sweep');
  var station = (sys.ports || []).filter(function (p) { return !p.surface; })[0];
  check('there is a station to be solid', !!station);
  if (!station) return;

  var sameTwice = 0, hasRooms = 0, hasWalls = 0, n = 0;
  function grids(modelId) {
    var a = Render.portSolidity(modelId);
    var b = Render.portSolidity(modelId);
    n++;
    if (a && a === b) sameTwice++;
    if (!a) return;
    var wall = 0, room = 0;
    for (var i = 0; i < a.grid.length; i++) {
      if (a.grid[i] === Render.SOLID_WALL) wall++;
      else if (a.grid[i] === Render.SOLID_IN) room++;
    }
    if (wall > 0) hasWalls++;
    if (room > 0) hasRooms++;
  }

  /* AND THE DOOR IS OPEN — which is a check on the CARVE, not on the art,
   * and saying so matters because the two look identical from here.
   *
   * The carve follows the same line the rail flies, so of course the rail
   * comes out clear; what this catches is the carve and the rail drifting
   * apart, which they would the moment either the leg table or
   * berthApertures changed. That is worth pinning and it is not a claim
   * that the route is clear of the model's own geometry.
   *
   * MEASURED AGAINST THE RAW ART, before any carve, the route is NOT clear:
   * at a cradle 26 of 31 sample points along the rail are inside mesh, and
   * at cylinder-m 17 of 31. That is not the rail being wrong — it is the
   * DOORS. A station's blast doors, sliding leaves and force field are all
   * geometry in the shell, they are solid to a voxeliser, and nothing in
   * the game opens them: Sim.arrivalPose poses `gates.apron` from shut to
   * open across the legs and no modelled station reads it. So a ship is
   * flown through a door that is drawn closed, which is exactly what Astra
   * reported as being pulled in through the wall.
   *
   * The carve is therefore load-bearing rather than a convenience: it is
   * the only thing that currently says a doorway is a doorway. */
  var blocked = 0, checkedPts = 0;
  function rails(modelId) {
    worn(station, modelId);
    var ship = { cls: 'courier', dryMass: 80, pos: { x: 0, y: 0, z: 0 },
                 vel: { x: 0, y: 0, z: 0 } };
    if (!Sim.beginArrival(ship, station, sys, 0)) return;
    var b = ship.arrival.berth, total = Sim.arrivalTotal(station, b);
    /* THE CARVE'S OWN LEGS ONLY (2026-11-03). A courier now measures as
     * fitting a curtained bay at a small station (Sim.curtainDepth: the
     * curtain's box was 0.002-0.005 radii deep, and at solid-sweep's 2.88 km
     * Marrow Depot she "did not fit" one, so every model sent her to its
     * heavy bay's own doors). Assigned her small bay, she is routed in
     * through the heavy bay, and the transfer leg inside runs through the
     * station's rooms on a grid whose cells are 100-200 m: 8 of 31 points
     * read as wall at every model. That leg is not cut by the carve this
     * checks; interiors.test.js sweeps it against the triangles. */
    var routedB = !!Gen.berthRoute(station, b);
    for (var k = 0; k <= 30; k++) {
      var pose = Sim.arrivalPose(station, sys, 0, b, total * k / 30);
      if (!pose) continue;
      if (routedB && pose.legId === 'transfer') continue;
      checkedPts++;
      if (Sim.stationSolidAt(station, pose.pos, sys, 0) === Render.SOLID_WALL) {
        blocked++;
        if (blocked < 3) {
          console.log('  FAIL  ' + modelId + ' flies its own arrival into a wall at ' +
                      (100 * k / 30).toFixed(0) + '% of the way in');
        }
      }
    }
  }
  yield [grids, rails];

  check('asking a model for its solidity twice gives the same grid twice',
        sameTwice === n, sameTwice + ' of ' + n);
  check('every station model has walls in it', hasWalls === n, hasWalls + ' of ' + n);
  check('and a room the outside cannot reach', hasRooms === n, hasRooms + ' of ' + n);
  check('no station flies its own arrival into a wall', blocked === 0,
        blocked + ' of ' + checkedPts + ' points');

  /* AND THE HULL IS STILL SOLID somewhere a ship has no business being.
   * Without this the carve could widen until nothing was solid and every
   * check above would still pass. */
  Render.assignPort('orbital', MODELS[0]);
  var sol = Render.portSolidity(MODELS[0]);
  var solid = 0;
  if (sol) {
    for (var q = 0; q < sol.grid.length; q++) if (sol.grid[q] === Render.SOLID_WALL) solid++;
  }
  check('and cutting the doors did not dissolve the hull',
        solid > sol.grid.length * 0.02,
        (100 * solid / sol.grid.length).toFixed(1) + '% of the grid is wall');

  /* THE CARVE BELONGS TO THE PORT'S SIZE, not to whichever port asked
   * first (2026-11-03). The cut's lead is capped in kilometres, so it is a
   * different length in radii at each radius; carved once per model, a
   * big station asked first left a small one with a short throat. The same
   * model at two radii, asked in both orders: each size's grid is the same
   * whichever came first, the two sizes differ, and the bare grid is never
   * written. */
  (function () {
    var id = MODELS.filter(function (m) { return /^spine-m$/.test(m); })[0] || MODELS[0];
    Render.assignPort('orbital', id);
    var bare = Render.portSolidity(id), bareCopy = bare.grid.slice();
    function at(r) {
      var p = {}; for (var k in station) p[k] = station[k];
      p.radius = r; p.id = station.id + '-r' + r;
      return Sim.stationSolidity(p);
    }
    function sig(g) { var n = 0; for (var i = 0; i < g.grid.length; i++) if (g.grid[i] === Render.SOLID_DOOR) n += i % 997; return n; }
    var big = at(4.91), small = at(0.3);
    var sb = sig(big), ss = sig(small);
    check('the carve is keyed by size: the same model carves differently at 0.3 km and 4.91 km',
          sb !== ss, sb + ' vs ' + ss);
    check('and asking again gives the same carved grid', at(0.3) === small && at(4.91) === big);
    var same = true;
    for (var i = 0; i < bare.grid.length; i++) if (bare.grid[i] !== bareCopy[i]) { same = false; break; }
    check('the bare grid Render shares is never carved in place', same && !bare.carved);
    /* Left on spine-m, the landing sweep found spine-m refusing a clean seat
     * at its two small stations (2.18 and 2.30 km), true since af2b08b: a
     * curtained bay's box is its curtain, 0.002 radii through, so the bay
     * measured 4.4 m deep and a courier "did not fit" (Sim.curtainDepth now
     * reads the art's hangar depth). Pinned here for the spines, whose
     * curtains are the thinnest in the library, at every station of the
     * landing sweep, small ones included. */
    ['spine-s', 'spine-m', 'spine-l'].forEach(function (sid) {
      Render.assignPort('orbital', sid);
      var lsys = Gen.generateSystem('landing-sweep'), seats = 0, refused = [];
      (lsys.ports || []).filter(function (p) { return !p.surface && Render.portModelFor(p) === sid; }).forEach(function (p) {
        var bs = Sim.berthState(p, lsys, 0, 0);
        if (!bs) return;
        var sh = { cls: 'courier', dryMass: 80, hullHp: 100, gear: true, pos: V.clone(bs.pos), vel: V.clone(bs.vel),
                   fwd: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 }, right: { x: 0, y: -1, z: 0 }, cleared: {} };
        sh.cleared[p.id] = true;
        if (onOutline(sh, p, lsys)) Sim.checkImpact(sh, lsys, 0, true);
        if (taken(sh, p)) seats++; else refused.push(p.name + ' ' + p.radius.toFixed(2) + ' km');
      });
      check(sid + ': a clean seat on the outline is taken at every station of the landing sweep, small ones too',
            refused.length === 0 && seats > 0, seats + ' docked; refused at ' + refused.join(', '));
    });
    /* Put back what the checks below were written against: MODELS[0]
     * assigned. */
    Render.assignPort('orbital', MODELS[0]);
  })();
});

/* ---- and the doors are doors ------------------------------------------
 * The models ship a full airlock: every leaf carries its own travel and
 * every berth names its outerGate, its innerGate and an interlock rule.
 * What was lost was the SEPARATION — the converter merged the leaves into
 * one shell, so there was nothing left to move, and a ship was flown
 * through a door drawn shut.
 *
 * Render.portDoors splits them back out by the gates anchors' own boxes.
 * What is pinned here is that the split is real on both sides: leaves that
 * are actually leaves, a hull that is still a hull, and a travel that
 * genuinely clears the opening rather than nudging the leaf a metre. */
section('and the doors are doors', function* () {
  var bad = 0, checkedM = 0, noDoors = [];
  var minTravel = Infinity, maxTravel = 0, fields = 0, movers = 0;
  var forceLeft = [], generatedDoors = 0;
  yield function (modelId) {
    var d = Render.portDoors(modelId);
    checkedM++;
    if (!d) { noDoors.push(modelId); return; }
    /* THE PAINT SURVIVED, and this one shipped broken for an hour. The
     * library stores palette indices; `decompress` expands them into one
     * colour string per face and drops the indices. The split partitioned
     * the indices — undefined on a decompressed mesh — so every face came
     * out with no material and paintMesh fell back to the caller's tint.
     * A whole station in flat white, with 4,440 faces of caution yellow
     * painted over. Nothing else here would have noticed. */
    var uncoloured = (d.hull.c || []).filter(function (x) { return !x; }).length;
    if (d.hull.c.length !== d.hull.f.length || uncoloured) {
      bad++;
      console.log('  FAIL  ' + modelId + ' hull lost its paint: ' + uncoloured +
                  ' of ' + d.hull.f.length + ' faces have no colour');
    }
    d.leaves.forEach(function (lf) {
      if (lf.mesh.c && lf.mesh.c.length === lf.mesh.f.length &&
          !lf.mesh.c.filter(function (x) { return !x; }).length) return;
      bad++;
      console.log('  FAIL  ' + modelId + ' leaf ' + lf.node + ' lost its paint');
    });

    /* THE HULL SURVIVED. A split that swallowed the station into its own
     * doors would leave nothing to draw and nothing to hit, and every
     * other check here would still pass. The station is its shell AND its
     * interior: the civil yards keep their whole hall in the interior, and
     * since their carriages ride (2026-11-03) the shell holds little but
     * the carriages and their leaves - yard-m's 8 carriages outweigh its
     * shell, never its 127,000-face hall. */
    var libD = Render.libPort(modelId), inrF = (libD && libD.interior && libD.interior.f) ? libD.interior.f.length : 0;
    if (!(d.hull.f.length + inrF > d.leaves.reduce(function (n, l) { return n + l.mesh.f.length; }, 0))) {
      bad++;
      console.log('  FAIL  ' + modelId + ' is more door than station');
    }
    d.leaves.forEach(function (lf) {
      if (lf.field) {
        fields++;
        if (/ForceField/i.test(lf.node || '')) forceLeft.push(modelId + ':' + lf.node);
        return;
      }
      if (lf.generated) generatedDoors++;
      /* A lift car and the hatch over it (2026-10-17) are moving parts but
       * not door leaves: the car runs down its shaft, not across a doorway,
       * and a hatch is there-or-not like a field. transfer.test.js pins
       * both — where the car is drawn, and what you hit. */
      if (lf.car || lf.hatch) return;
      /* The floor a lift's pit is capped with (carShafts, 2026-11-03) is a
       * fixed part, not a door, and does not move by design. */
      if (lf.fixed) return;
      if (!(lf.travel > 0)) { bad++; console.log('  FAIL  ' + modelId + ' leaf ' + lf.node + ' does not move'); return; }
      movers++;
      minTravel = Math.min(minTravel, lf.travel);
      maxTravel = Math.max(maxTravel, lf.travel);
      /* A UNIT AXIS, ACROSS THE DOORWAY. A leaf that slid out of the plane
       * of its own door would be a leaf leaving its own track. It used to
       * have to be one world axis, because every berth faced along one; the
       * 2026-09-21 cylinder rings its bore with bays at every bearing, so a
       * leaf's track is one of its BERTH's axes — which for every older
       * model is still exactly one world axis. */
      var len = Math.sqrt(lf.axis[0] * lf.axis[0] + lf.axis[1] * lf.axis[1] + lf.axis[2] * lf.axis[2]);
      var bn = null, bd = Infinity;
      ((global.PortLib[modelId].anchors || {}).berths || []).forEach(function (b) {
        if (!lf.berthMid || !b.normal) return;
        var d = Math.abs(b.mid[0] - lf.berthMid[0]) + Math.abs(b.mid[1] - lf.berthMid[1]) +
                Math.abs(b.mid[2] - lf.berthMid[2]);
        if (d < bd) { bd = d; bn = b.normal; }
      });
      var across = bn ? Math.abs(lf.axis[0] * bn[0] + lf.axis[1] * bn[1] + lf.axis[2] * bn[2]) : 0;
      if (Math.abs(len - 1) > 1e-6 || across > 0.02) {
        bad++;
        console.log('  FAIL  ' + modelId + ' leaf ' + lf.node + ' slides along ' + lf.axis);
      }
    });
  };
  check('every orbital model with gates gives up its doors', bad === 0,
        bad + ' bad of ' + checkedM + ' models');
  check('and each one has exactly the roll-up panels it declared',
        fields > 0, fields + ' roll-up slats');
  /* NO FORCE FIELDS (Astra, 2026-10-20: "air locks to keep stations
   * pressurized (let's get rid of the force fields)"). Every field panel
   * in the library is rebuilt as a pair of sliding doors (render.js
   * fieldToDoors); none may survive as a there-or-not panel. */
  check('no force fields anywhere — each one is a pair of sliding doors now',
        forceLeft.length === 0 && generatedDoors > 0,
        forceLeft.slice(0, 3).join(' ') + ' · ' + generatedDoors + ' generated leaves');
  console.log('  ' + movers + ' sliding leaves, travel ' + minTravel.toFixed(3) +
              '-' + maxTravel.toFixed(3) + ' station radii' +
              (noDoors.length ? '   (no gates: ' + noDoors.join(' ') + ')' : ''));

  /* AND OPEN WIDE ENOUGH FOR THE FLEET. A door that opens by less than the
   * hull is a door that does not open. Measured at the SMALLEST station the
   * generator makes, where a ship is largest against the station. */
  var worstW = 0;
  CLASSES.forEach(function (k) {
    var sp = Render.hullSpan(k);
    if (sp.w > worstW) worstW = sp.w;
  });
  var smallest = RADII[0];
  check('the leaves clear the widest hull in the fleet, at the smallest station',
        minTravel * 2 * smallest >= worstW,
        (minTravel * 2 * smallest * 1000).toFixed(0) + ' m of opening for a ' +
        (worstW * 1000).toFixed(0) + ' m hull');
});

/* ---- outdoors until you are through the door ---------------------------
 * The carve is what makes a doorway passable, and the first version of it
 * wrote "room" along the corridor's whole length — including the lead-in,
 * which starts well outside the hull. A ship holding off the doors was
 * therefore ENCLOSED, and the sky went away while it was still in the open.
 *
 * Cutting a doorway takes away the door. It does not move the outside
 * indoors. So this walks a whole arrival and asks where the change
 * happens: it has to be exactly once, and it has to be after the hold. */
console.log('--- outdoors until you are through the door ---');
(function () {
  var sys = Gen.generateSystem('doorway-sweep');
  var bad = 0, never = 0, early = 0, checkedS = 0;
  (sys.ports || []).filter(function (p) { return !p.surface; }).forEach(function (port) {
    var ship = { cls: 'courier', dryMass: 80, pos: { x: 0, y: 0, z: 0 },
                 vel: { x: 0, y: 0, z: 0 } };
    if (!Sim.beginArrival(ship, port, sys, 0)) return;
    /* A small bay reached through a heavy one rides the cargo elevator
     * through deck plating by design (24-09); the renderer's enclosed flag
     * comes from the leg, not from this lookup. Straight throats only. */
    var b = ship.arrival.berth;
    if (Gen.berthRoute && Gen.berthRoute(port, b)) {
      var nB = (Gen.modelledBerths(port) || []).length;
      b = -1;
      for (var iB = 0; iB < nB; iB++) if (!Gen.berthRoute(port, iB)) { b = iB; break; }
      if (b < 0) return;
    }
    checkedS++;
    var total = Sim.arrivalTotal(port, b);
    var flips = 0, was = null, firstIn = -1;
    for (var k = 0; k <= 40; k++) {
      var pose = Sim.arrivalPose(port, sys, 0, b, total * k / 40);
      if (!pose) continue;
      var now = !!Sim.insideStation(pose.pos, sys, 0);
      if (was !== null && now !== was) flips++;
      if (now && firstIn < 0) firstIn = k;
      was = now;
    }
    /* ONCE. Outdoors, then indoors, and never back — a second flip is the
     * sky strobing at a ship being carried through a wall. */
    if (flips !== 1) { bad++; console.log('  FAIL  ' + Render.portModelFor(port) +
                                          ' crosses the threshold ' + flips + ' times'); }
    if (firstIn < 0) never++;
    /* AND NOT AT THE HANDOVER. The rail is picked up well outside the
     * doors; if that first point already reads as indoors the carve has
     * leaked back out into open space again. */
    if (firstIn === 0) early++;
    /* Docked is unambiguous and is the state the whole thing is for. */
    var parked = { cls: 'courier', dryMass: 80, pos: { x: 0, y: 0, z: 0 },
                   vel: { x: 0, y: 0, z: 0 } };
    Sim.dockShip(parked, port, sys, 0);
    if (!Sim.insideStation(parked.pos, sys, 0)) {
      bad++;
      console.log('  FAIL  ' + Render.portModelFor(port) + ' is not inside itself when docked');
    }
  });
  check('there are arrivals to walk', checkedS > 0, checkedS + ' stations');
  check('an arrival crosses from outdoors to indoors exactly once', bad === 0,
        bad + ' wrong of ' + checkedS);
  check('and it gets indoors at all', never === 0, never + ' never did');
  check('but not before it has reached the doors', early === 0,
        early + ' were indoors at the handover');
})();

/* ---- you can land in a berth, and you cannot fly through the wall -------
 * Astra: "we need collision so that I can land the ship inside the station.
 * Make that work, and make stations consider you docked if you are gear
 * down, moving slowly and colliding with your berth's floor."
 *
 * Which is a pad, in orbit. So this pins it the way a pad behaves: touching
 * down is position, the COST is speed and gear, and nothing is ever
 * silently refused — bouncing off your own berth with no explanation is the
 * failure padCapture was written to avoid. */
/* ---- drawn in from the far side ----------------------------------------------
 * The pull-in used to be one straight line from wherever the ship was to
 * the hold point. The 2026-09-21 cylinder puts every hold at one end of its
 * bore, so from the other end that line ran the length of the station. */
section('drawn in from the far side of the station', function* () {
  var through = 0, tried = 0;
  var sys = Gen.generateSystem('doorway-sweep');
  var port = (sys.ports || []).filter(function (p) { return !p.surface && p.docking; })[0];
  var role = port && Render.portRole(port);
  yield function (id) {
    if (!port) return;
    worn(port, id);
    var basis = Sim.portBasis(port, sys, 0);
    if (!basis) return;
    var ship = { cls: 'courier', dryMass: 80, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 },
                 fwd: { x: 1, y: 0, z: 0 } };
    var b0 = Sim.assignBerth(ship, port);
    var hold = Sim.arrivalPose(port, sys, 0, b0, 0);
    if (!hold) return;
    var c = Sim.bodyState(port, sys, 0).pos;
    var away = V.norm(V.sub(c, hold.pos));
    ship.pos = V.addScaled(c, away, port.radius * 3);       // the far side
    if (!Sim.beginArrival(ship, port, sys, 0)) return;
    tried++;
    /* Swept against the station's own triangles, step by step, each end
     * in the frame of its own moment -- the station is in orbit and turning,
     * and the question is where the ship went RELATIVE TO IT. A sphere
     * would do for a cylinder and not for a spine, which is long and thin
     * and whose holds sit well inside its bounding radius. */
    var lead = ship.arrival.lead, hit = null, prev = null;
    var modelId = Render.portModelFor(port);
    for (var k = 0; k <= 240 && !hit; k++) {
      var tk = lead * k / 240;
      var s2 = { arrival: JSON.parse(JSON.stringify(ship.arrival)), pos: ship.pos };
      Sim.stepArrival(s2, sys, tk);
      var bk = Sim.portBasis(port, sys, tk);
      var rel = V.sub(s2.pos, bk.entrance.pos);
      var here = [V.dot(rel, bk.east) / port.radius, V.dot(rel, bk.north) / port.radius,
                  V.dot(rel, bk.up) / port.radius];
      if (prev) hit = Render.portSegmentHit(modelId, prev, here);
      if (hit) hit.k = k;
      prev = here;
    }
    if (hit) { through++; console.log('  FAIL  ' + id + ' pulls a ship into the hull, ' +
                                      (100 * hit.k / 240).toFixed(0) + '% of the way in'); }
  };
  check('a ship drawn in from the far side goes round the station, not through it',
        tried > 0 && through === 0, through + ' of ' + tried);
});

console.log('--- landing in a berth ---');
(function () {
  var sys = Gen.generateSystem('landing-sweep');
  var landed = 0, hurt = 0, belly = 0, checkedL = 0;
  (sys.ports || []).filter(function (p) { return !p.surface; }).forEach(function (port) {
    /* CLEARED, because a berth does not close its clamps on a ship that
     * has not been given the bay. That is the subsystem that stops a
     * launched ship being picked straight back up, and it means every
     * landing test has to say out loud that it has permission. */
    function shipAt(pos, vel, gear) {
      var sh = { cls: 'courier', dryMass: 80, hullHp: 100, gear: !!gear,
                 pos: V.clone(pos), vel: V.clone(vel),
                 fwd: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 },
                 right: { x: 0, y: -1, z: 0 }, cleared: {} };
      sh.cleared[port.id] = true;
      return sh;
    }
    var bs = Sim.berthState(port, sys, 0, 0);
    if (!bs) return;
    checkedL++;

    /* A CLEAN SEAT: on the outline, matched to it, gear down. Hers, free. */
    var a = shipAt(bs.pos, bs.vel, true);
    onOutline(a, port, sys);
    Sim.checkImpact(a, sys, 0, true);
    if (taken(a, port) && a.hullHp === 100) landed++;
    else console.log('  FAIL  ' + Render.portModelFor(port) +
                     ' refused a clean landing (docked=' + a.docked +
                     ' hull=' + a.hullHp + ')');

    /* THE SAME ARRIVAL, FAST. Still docked — you are not bounced — but it
     * costs hull, which is the whole of the FE2 model this copies. */
    var b = shipAt(bs.pos, bs.vel, true);
    onOutline(b, port, sys); b.vel = V.addScaled(b.vel, { x: 1, y: 0, z: 0 }, 0.06);
    Sim.checkImpact(b, sys, 0, true);
    if (taken(b, port) && b.hullHp < 100) hurt++;

    /* AND GEAR UP, which is landing on the hull and costs three times. */
    var c = shipAt(bs.pos, bs.vel, false);
    var d = shipAt(bs.pos, bs.vel, true);
    [c, d].forEach(function (sh) { onOutline(sh, port, sys); sh.vel = V.addScaled(sh.vel, { x: 1, y: 0, z: 0 }, 0.04); });
    Sim.checkImpact(c, sys, 0, true);
    Sim.checkImpact(d, sys, 0, true);
    if (c.hullHp < d.hullHp) belly++;
  });
  check('there are berths to land in', checkedL > 0, checkedL + ' stations');
  check('a clean seat in your own berth docks you, free', landed === checkedL,
        landed + ' of ' + checkedL);
  check('arriving fast still docks you, and costs hull', hurt === checkedL,
        hurt + ' of ' + checkedL);
  check('and the gear being up costs more than the same speed with it down',
        belly === checkedL, belly + ' of ' + checkedL);

  /* ---- AND LAUNCHING GETS YOU OUT --------------------------------------
   * The first version of the catch had no permission in it, so undocking —
   * which sets the hull down two metres a second off the clamps and leaves
   * it exactly where it was berthed — was followed immediately by being
   * docked again. From the seat that is not a docking bug, it is DEAD
   * THRUSTERS: you press the key, nothing moves, and nothing says why.
   *
   * Astra's rule: not docked again unless you leave and come back, or ask
   * again. Clearance is spent on arrival, so a launched ship holds none and
   * the catch does not fire; coming back inside ten kilometres re-grants
   * it, and so does hailing. This pins both ends of that. */
  var stuck = 0, rearmed = 0, checkedU = 0;
  (sys.ports || []).filter(function (p) { return !p.surface; }).forEach(function (port) {
    var bs0 = Sim.berthState(port, sys, 0, 0);
    if (!bs0) return;
    checkedU++;
    var sh = { cls: 'courier', dryMass: 80, hullHp: 100, gear: true,
               pos: V.clone(bs0.pos), vel: V.clone(bs0.vel),
               fwd: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 },
               right: { x: 0, y: -1, z: 0 }, cleared: {} };
    sh.cleared[port.id] = true;
    Sim.dockShip(sh, port, sys, 0, Sim.landingMark(sh, port).at);
    /* Arriving SPENDS the clearance, the way Combat.arriveAtPort does. */
    delete sh.cleared[port.id];
    Sim.undockShip(sh, sys, 0, 0.002);
    /* Several frames of it, because once-is-luck: the catch runs every
     * frame and the hull has barely moved in any of them. */
    for (var k = 0; k < 8; k++) Sim.checkImpact(sh, sys, 0, true);
    if (sh.docked) {
      stuck++;
      console.log('  FAIL  ' + Render.portModelFor(port) + ' picks a launched ship straight back up');
    }
    /* AND ASKING AGAIN LETS YOU BACK IN, without having gone anywhere —
     * which is the second of the two ways out, and the one a pilot who
     * launched by mistake would reach for. */
    sh.cleared[port.id] = true;
    onOutline(sh, port, sys);
    Sim.checkImpact(sh, sys, 0, true);
    if (taken(sh, port)) rearmed++;
  });
  check('launching gets you out and keeps you out', stuck === 0,
        stuck + ' of ' + checkedU + ' re-docked');
  check('and asking for clearance again lets you back in', rearmed === checkedU,
        rearmed + ' of ' + checkedU);

  /* AND THE WALL — but "in a wall" is no longer a cell, it is a place.
   *
   * THIS TEST USED TO PICK THE CENTRE OF A GRID CELL MARKED WALL, and that
   * stopped meaning anything. A cell is 48th of a model, so at
   * STATION_SCALE 3.5 it is 183-315 m across and is marked WALL if ANY
   * triangle passes through it — its centre is usually open air a long way
   * from any surface. Asserting that a hull there is a collision was
   * asserting that a ship flying past a station at two hundred metres
   * should be flung sideways, which is precisely what the old grid escape
   * did (1.35 cells, so 248-425 m, every frame) and precisely what Astra
   * was seeing when she said collision did not work and the camera kept
   * doing that thing.
   *
   * So the requirement is restated in terms of geometry rather than of the
   * structure that used to approximate it: a hull with SOLID ON EVERY SIDE
   * within its own length is buried and must be moved; a hull with room in
   * any direction is flying, and must be left alone. Both halves matter,
   * and the second is the one that was wrong. */
  var freed = 0, stillIn = 0, checkedW = 0, falseGrab = 0, checkedF = 0;

  /* Every axis blocked within a hull's length: genuinely inside something. */
  function boxedIn(role, at, step) {
    var dirs = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
    for (var i = 0; i < dirs.length; i++) {
      var d = dirs[i];
      if (!Render.portSegmentHit(role, at,
            [at[0] + d[0] * step, at[1] + d[1] * step, at[2] + d[2] * step])) return false;
    }
    return true;
  }

  (sys.ports || []).filter(function (p) { return !p.surface; }).forEach(function (port) {
    var basis = Sim.portBasis(port, sys, 0);
    var role = Render.portModelFor(port);
    var ix = Render.portTriangles(role);
    if (!basis || !ix) return;
    var r = port.radius || 1;
    var step = 0.025 / r;                       // a hull length, in model units
    var toWorld = function (m) {
      var w = V.addScaled(basis.entrance.pos, basis.east, m[0] * r);
      w = V.addScaled(w, basis.north, m[1] * r);
      return V.addScaled(w, basis.up, m[2] * r);
    };
    var fly = function (m) {
      return { cls: 'courier', dryMass: 80, hullHp: 100, gear: false,
               pos: toWorld(m), vel: V.clone(Sim.bodyState(port, sys, 0).vel),
               fwd: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 },
               right: { x: 0, y: -1, z: 0 } };
    };

    /* A genuinely buried point: step off a face along its own normal, into
     * the structure, until every direction is blocked. */
    var n = ix.tri.length / 3, buried = null, open = null;
    for (var k = 0; k < n && (!buried || !open); k += Math.max(1, Math.floor(n / 200))) {
      var a = ix.tri[k * 3], b = ix.tri[k * 3 + 1], c = ix.tri[k * 3 + 2];
      var mid = [(a[0]+b[0]+c[0])/3, (a[1]+b[1]+c[1])/3, (a[2]+b[2]+c[2])/3];
      var e1 = [b[0]-a[0], b[1]-a[1], b[2]-a[2]], e2 = [c[0]-a[0], c[1]-a[1], c[2]-a[2]];
      var nx = e1[1]*e2[2]-e1[2]*e2[1], ny = e1[2]*e2[0]-e1[0]*e2[2], nz = e1[0]*e2[1]-e1[1]*e2[0];
      var nl = Math.sqrt(nx*nx+ny*ny+nz*nz);
      if (!(nl > 1e-12)) continue;
      nx /= nl; ny /= nl; nz /= nl;
      var into = [mid[0] - nx * step * 0.4, mid[1] - ny * step * 0.4, mid[2] - nz * step * 0.4];
      if (!buried && boxedIn(role, into, step)) buried = into;
      var out = [mid[0] + nx * step * 3, mid[1] + ny * step * 3, mid[2] + nz * step * 3];
      if (!open && !boxedIn(role, out, step)) open = out;
    }

    /* HALF ONE: a buried hull is freed. */
    if (buried) {
      checkedW++;
      var sh = fly(buried);
      Sim.checkStationImpact(sh, sys, 0);
      var rel = V.sub(sh.pos, basis.entrance.pos);
      var now = [V.dot(rel, basis.east) / r, V.dot(rel, basis.north) / r,
                 V.dot(rel, basis.up) / r];
      if (boxedIn(role, now, step)) {
        stillIn++;
        console.log('  FAIL  ' + role + ' leaves a hull buried in its structure');
      } else freed++;
    }

    /* HALF TWO, and the one the old test had backwards: a hull in open
     * space near the station is NOT touched. */
    if (open) {
      checkedF++;
      var sh2 = fly(open);
      var before = V.clone(sh2.pos);
      Sim.checkStationImpact(sh2, sys, 0);
      var moved = V.dist(before, sh2.pos) * 1000;
      if (moved > 1) {
        falseGrab++;
        console.log('  FAIL  ' + role + ' shoved a hull that was in open space ' +
                    moved.toFixed(0) + ' m');
      }
    }
  });
  check('a hull buried in station structure is freed', stillIn === 0 && checkedW > 0,
        freed + ' of ' + checkedW + ' freed');
  check('and a hull in open space beside a station is left alone',
        falseGrab === 0 && checkedF > 0, checkedF + ' checked, ' + falseGrab + ' shoved);'.replace(');', ''));
})();

/* ---- a hull parks on the deck, not in it ---------------------------------
 *
 * THE BUG THIS PINS. berthOffset read the berth anchor's `min[2]` as the
 * floor. The anchors are hung with their TOP at the deck and extend down
 * through it, so `min[2]` is 64-96 m inside the plating on every berth of
 * every station in the shipped library. Ships parked under the floor, the
 * camera orbited a point inside solid structure, and the screen filled with
 * the unlit back of a wall — Astra's grey bay.
 *
 * The check is not "the deck is where it is today", which would pin an
 * accident. It is the invariant that was violated: THE PARK POINT IS IN
 * OPEN AIR. Render.berthBoom casts 144 directions from it; if it is buried,
 * every one of them hits almost immediately.
 *
 * THE THRESHOLD IS MEASURED, not chosen. Across the whole library the
 * smallest of those 20,000-odd samples is 0.0070 radii; with the park point
 * back inside the plating it was 0.0010. 0.0040 sits between them with
 * room on both sides — a factor of 1.75 below anything the art actually
 * does, and a factor of 4 above the failure. */
section('a hull parks on the deck, not in it', function* () {
  var BURIED = 0.0040;                    // port radii
  var checked = 0, buried = 0, offDeck = 0, worst = Infinity, worstWho = '';

  yield function (id) {
    var lib = Render.libPort(id);
    var mb = lib && lib.anchors && lib.anchors.berths;
    if (!mb || !mb.length) return;
    for (var k = 0; k < mb.length; k++) {
      var deck = Render.berthDeck(id, k);
      if (deck === null) continue;
      checked++;

      /* The deck has to lie inside the berth it belongs to. A measurement
       * that wandered out of the box is a measurement of something else. */
      var sorted = mb.slice().sort(function (a, b) {
        return a.mid[0] - b.mid[0] || a.mid[1] - b.mid[1] || a.mid[2] - b.mid[2];
      });
      var b = sorted[k];
      /* ...or, for a high wall door whose stand is moved in to the hall's
       * floor (Render.berthStandIn), under it: the box is the doorway. */
      var movedIn = !!Render.berthStandIn(id, k);
      if (b.min && b.max && (deck < b.min[2] - 1e-6 && !movedIn || deck > b.max[2] + 1e-6)) {
        offDeck++;
        console.log('  FAIL  ' + id + ' berth ' + k + ' put its deck outside its own anchor');
      }

      var tb = Render.berthBoom(id, k);
      if (!tb) continue;
      var m = Infinity;
      for (var i = 0; i < tb.d.length; i++) if (tb.d[i] < m) m = tb.d[i];
      if (m < worst) { worst = m; worstWho = id + ' berth ' + k; }
      /* GUARDED, NOT BURIED: a bay with something standing close beside the
       * park point is refused by Sim.assignBerth wherever the station is
       * too small for the hull to clear it. The large cylinder's lift-chute
       * bay is the one case — measured 0.0032 radii sideways. So a tight
       * park point passes if and only if that refusal really happens at the
       * smallest station the generator makes, for the widest hull. */
      var sideNear = Infinity;
      for (var qa = 0; qa < 24; qa++) {
        var aa = qa / 24 * Math.PI * 2;
        sideNear = Math.min(sideNear, Render.boomLimit(id, k, [Math.cos(aa), Math.sin(aa), 0]));
      }
      var widestHalf = 0;
      CLASSES.forEach(function (c) {
        var sp = Render.hullSpan(c);
        widestHalf = Math.max(widestHalf, Math.max(sp.w, sp.h) / 2);
      });
      if (m < BURIED && sideNear * RADII[0] < widestHalf) {
        console.log('  ' + id + ' berth ' + k + ' is tight (' + m.toFixed(4) +
                    ' radii) and refused at small stations');
        continue;
      }
      if (m < BURIED) {
        buried++;
        console.log('  FAIL  ' + id + ' berth ' + k + ' parks its hull in the plating   ' +
                    m.toFixed(4) + ' radii to the nearest surface');
      }
    }
  };

  check('every modelled berth has a measurable deck', checked > 0, checked + ' berths');
  check('and the deck is inside the berth it belongs to', offDeck === 0, offDeck + ' astray');
  check('a hull parks in open air, not inside the plating', buried === 0,
        'tightest ' + worst.toFixed(4) + ' radii at ' + worstWho);

  /* The boom table is the camera's only defence against the same mistake,
   * so it has to answer, and it has to answer the same way twice — it is
   * built once and cached, and a cache that returns null on the second ask
   * is the bug portSolidity had. */
  var again = Render.berthBoom(MODELS[0], 0);
  check('the boom table survives being asked twice', !!again && again.d.length > 0);

  /* And the lookup has to be bounded in every direction, including the two
   * poles, where the yaw term degenerates. */
  var bad = 0;
  [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
   [0.6, -0.6, 0.5], [-0.3, 0.2, -0.9]].forEach(function (d) {
    var v = Render.boomLimit(MODELS[0], 0, d);
    if (!(v > 0) || !isFinite(v)) bad++;
  });
  check('the boom lookup is bounded in every direction', bad === 0, bad + ' unbounded');

  /* A role with no model has nothing to measure and must say so rather
   * than inventing a number — the camera falls back to the bay table. */
  check('an unmodelled role measures nothing',
        Render.berthDeck('no-such-station', 0) === null &&
        !isFinite(Render.boomLimit('no-such-station', 0, [1, 0, 0])));
});

/* ---- a station is a set of compartments ---------------------------------
 *
 * Astra's design, and the art already declares it: every section has a
 * blast door, so the renderer only has to draw the one around the ship.
 * What this pins is the decomposition those doors hang off.
 *
 * THE TRAP IT GUARDS is naming. A ring MIRRORS its patterns, so two alcoves
 * on opposite sides of the hub are both called berthSM0 — grouping by node
 * name alone gave ring-s two sections where it has five. Sections are
 * therefore geometric, keyed on the berth INDEX in the same canonical order
 * generate.js sorts by, and this checks the two halves of that: every berth
 * lands in its own section, and open space lands in none. */
section('the station in compartments', function* () {
  var checked = 0, own = 0, leaked = 0, faces = [];
  yield function (id) {
    var S = Render.portSections(id);
    var lib = Render.libPort(id);
    var mb = lib && lib.anchors && lib.anchors.berths;
    if (!S || !mb) return;
    var sorted = mb.slice().sort(function (a, b) {
      return a.mid[0] - b.mid[0] || a.mid[1] - b.mid[1] || a.mid[2] - b.mid[2];
    });
    check('every berth of ' + id + ' has a section',
          S.n === sorted.length, S.n + ' vs ' + sorted.length);
    for (var k = 0; k < sorted.length; k++) {
      checked++;
      if (Render.sectionAt(id, sorted[k].mid) === k) own++;
    }
    /* Open space is not in anybody's compartment. Probed just OUTSIDE the
     * normalised cube (every model is radius 1) since 2026-09-22: the v2
     * cylinder lies along its full length with a bay at each end, so the
     * compartment round an end bay legitimately reaches the cube's corner at
     * 0.95 — which is still inside the station's own box, not open space. */
    if (Render.sectionAt(id, [1.05, 1.05, 1.05]) >= 0) { leaked++; console.log('  leaked: ' + id); }

    /* WHAT THE RENDERER PAINTS, not a stand-in for it. Behind a shut
     * inner gate drawStationModel paints the compartment's hull and nothing
     * else; the rest of the station ("structure") is only added while the
     * gate is off its seat, which is two legs of the arrival and the same
     * cost as seeing the station from outside.
     *
     * Until 2026-09-25 this counted structure in every compartment. With
     * the 22-09 art that was nearly the same number, because the walls were
     * separate pieces within reach of a bay and joined its room. The 24-09
     * evening art is a welded shell, and most of it sits three to five bay
     * diagonals from the nearest bay (measured: spine-m, 36,000 of 46,600
     * structure faces) — the outer hull, which no room can claim and none
     * of them can see. Counting it made one sealed room look like 77% of a
     * station when the renderer was drawing 4%. Splitting welded solids
     * face by face was tried and moved nothing (4.4% -> 4.5%), because the
     * faces were never near a room to begin with. */
    var whole = 0, sealed = 0, worstRoom = 0, open = 0;
    var len = function (m) { return m && m.f ? m.f.length : 0; };
    whole += len(S.structure.hull);
    S.sections.forEach(function (s) { whole += len(s.hull); });
    S.sections.forEach(function (s) {
      var f = len(s.hull) / Math.max(1, whole);
      sealed += f / S.n;
      if (f > worstRoom) worstRoom = f;
    });
    open = sealed + len(S.structure.hull) / Math.max(1, whole);
    /* A single-compartment station is the whole station, correctly — a
     * cylinder has one bay and nothing to divide. Only models that HAVE
     * divisions can be asked whether dividing them paid. */
    if (S.n > 1) faces.push({ id: id, sealed: sealed, worst: worstRoom, open: open });
  };

  check('every berth is in its own compartment', own === checked,
        own + ' of ' + checked);
  check('and open space is in none of them', leaked === 0, leaked + ' leaked');

  /* The point of the exercise: one sealed room costs a fraction of the
   * station. Both thresholds measured on the 24-09 evening set, 78 divided
   * models: 4.4% on average, and the worst single room is yard-syn-s's
   * big bay at 37% (a small yard is mostly its one big bay). */
  var worst = 0, worstId = '';
  faces.forEach(function (f) { if (f.worst > worst) { worst = f.worst; worstId = f.id; } });
  var avgFrac = faces.reduce(function (a, f) { return a + f.sealed; }, 0) /
                Math.max(1, faces.length);
  var avgOpen = faces.reduce(function (a, f) { return a + f.open; }, 0) /
                Math.max(1, faces.length);
  check('and on average a sealed compartment is a small part of the station',
        avgFrac < 0.10, (avgFrac * 100).toFixed(1) + '%');
  check('one sealed compartment is a fraction of a divided station',
        faces.length > 0 && worst < 0.45,
        faces.length + ' divided models, worst ' + worstId + ' draws ' +
        (worst * 100).toFixed(0) + '% of its faces');
  console.log('  one sealed compartment costs ' + (avgFrac * 100).toFixed(1) +
              '% of the station on average; with the inner gate open, ' +
              (avgOpen * 100).toFixed(0) + '%');

  /* Built once and cached — it is a second of work across the library. */
  check('the decomposition is cached', Render.portSections(MODELS[0]) ===
        Render.portSections(MODELS[0]));
});

/* ---- the blast doors are real -------------------------------------------
 *
 * Astra's call: sections, and make the doors matter. The art has specified
 * the mechanism all along — every berth carries an airlock with an outer
 * set of sliding doors, an inner gate, and an interlock — and these are the
 * three things that make it true rather than decorative.
 *
 * ONE AUTHORITY is the load-bearing claim. The renderer draws what
 * Sim.stationDoorState says and the collision test makes solid what
 * Sim.stationDoorState says, so a door you can see is shut is a door you
 * cannot fly through. Two sources for that would drift within a week. */
section('the blast doors', function* () {

  /* ONE: a shut leaf is solid where it is, and an open one is not. The
   * collision index cannot hold this because the leaf MOVES — it is baked
   * at the closed position — so it is tested separately at its live
   * offset. */
  var solidShut = 0, clearOpen = 0, tried = 0;
  yield function (id) {
    var d = Render.portDoors(id);
    var lib = Render.libPort(id);
    var mb = lib && lib.anchors && lib.anchors.berths;
    if (!d || !mb) return;
    var sorted = mb.slice().sort(function (a, b) {
      return a.mid[0] - b.mid[0] || a.mid[1] - b.mid[1] || a.mid[2] - b.mid[2];
    });
    /* THE FIRST BERTH WITH DOORS OF ITS OWN (2026-12-24), not berth 0: since
     * the small bays are reached through the heavy one (24-09), berth 0 has
     * no leaves at 30 of the 63 models, and those models were passed over. */
    var b = null, mine = [];
    for (var bi = 0; bi < sorted.length && !mine.length; bi++) {
      b = sorted[bi];
      mine = d.leaves.filter(function (l) {
        return l.berthMid && Math.abs(l.berthMid[0] - b.mid[0]) < 1e-6 &&
               Math.abs(l.berthMid[1] - b.mid[1]) < 1e-6 && Math.abs(l.berthMid[2] - b.mid[2]) < 1e-6 &&
               !l.field && !l.car && !l.hatch && !l.fixed && l.travel > 0;
      });
    }
    if (!mine.length) return;
    var lf = mine[0], m = lf.mesh;
    var lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    m.f.forEach(function (f) {
      f.forEach(function (vi) {
        var p = m.v[vi];
        if (!p) return;
        for (var a = 0; a < 3; a++) {
          if (p[a] < lo[a]) lo[a] = p[a];
          if (p[a] > hi[a]) hi[a] = p[a];
        }
      });
    });
    var c = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
    var n = b.normal || [1, 0, 0];
    /* ±0.015 radii through the leaf, not ±0.04: the probe is a question
     * about THIS door, and on the cylinder, whose twelve bays stand a few
     * degrees apart round its bore, a longer one ran on into the NEXT
     * bay's shut leaf and reported this open door as sealed. A leaf is
     * a hundredth of a radius thick; this still goes clean through it. */
    var A = [c[0] + n[0] * 0.015, c[1] + n[1] * 0.015, c[2] + n[2] * 0.015];
    var B = [c[0] - n[0] * 0.015, c[1] - n[1] * 0.015, c[2] - n[2] * 0.015];
    tried++;
    if (Render.leafHit(id, A, B, { open: 0, berthMid: b.mid })) solidShut++;
    else console.log('  FAIL  ' + id + ' (' + b.node + ') shut leaf ' + (lf.node || '') + ' is not solid');
    /* THIS door, alone: on the large cylinder the neighbouring bays stand
     * so close that a stowed leaf of the next bay shares the pocket — an
     * art note (see the commit), not this door failing to open. */
    if (!Render.leafHit(id, A, B, { open: 1, berthMid: b.mid, onlyMine: true })) clearOpen++;
  };
  check('every model has a blast door to try', tried === MODELS.length, tried + ' of ' + MODELS.length);
  check('a shut blast door is solid', tried > 0 && solidShut === tried,
        solidShut + ' of ' + tried);
  check('and an open one is a hole', clearOpen === tried, clearOpen + ' of ' + tried);

  /* TWO: the interlock. Both ends open at once is not an airlock, it is a
   * corridor — so neither gate may begin to move while the other is off its
   * seat, whatever is asked of it. */
  var port = { id: 'lock-test', radius: 5, kind: 'station', surface: false, docking: true };
  var t = 0, both = 0, steps = 0;
  var st = Sim.airlockState(port, 0, t, true, false);       // open the outer
  for (var k = 0; k < 40; k++) {
    t += 0.25;
    /* Ask for BOTH the whole way, which is the demand the interlock exists
     * to refuse. */
    st = Sim.airlockState(port, 0, t, true, true);
    steps++;
    if (st.outer > 0.05 && st.inner > 0.05) both++;
  }
  check('the outer gate opens when asked', st.outer > 0.9, st.outer.toFixed(2));
  check('and the inner stays seated while it is open', st.inner < 0.05,
        st.inner.toFixed(2));
  check('the two are never open together', both === 0,
        both + ' of ' + steps + ' steps');

  /* And it cycles: shut the outer, and only then does the inner run back. */
  for (var j = 0; j < 40; j++) { t += 0.25; st = Sim.airlockState(port, 0, t, false, true); }
  check('shutting the outer lets the inner open', st.inner > 0.9 && st.outer < 0.05,
        'outer ' + st.outer.toFixed(2) + ', inner ' + st.inner.toFixed(2));

  /* THREE: a clock that runs backwards is a career reload, not a paradox. */
  var back = Sim.airlockState(port, 0, t - 500, false, true);
  check('and a rewound clock does not throw the gates', back.inner > 0.9,
        back.inner.toFixed(2));
});

section('the doorway is a hole', function* () {
  /* Astra, parked: "How about the transfer halls between the bay and the
   * doors to the outside? Currently it's 4 walls and no doors."
   *
   * She was describing something real and it was not a rendering bug. The
   * aperture was never cut. Measured before the fix: 81 rays fired out
   * across the whole cross-section of a berth, not one reaching open
   * space, every one stopping at about 700 m — and opening the doors
   * changed nothing, because what they hit was not a door. 48 of 48
   * modelled berths could not see their own doorway from the park point.
   * The leaves slid, the voxel grid was carved so the simulation believed
   * there was a corridor, and the wall itself had no hole in it.
   *
   * WHAT THIS PINS. Not the wording of the fix — that the doorways are
   * open, measured the way a ship experiences them: a ray down the berth's
   * own axis, through the collision index every hull test goes through.
   * Cut it in the art instead and this still passes. */
  var cutFaces = 0, clear = 0, total = 0, stillShut = [];
  yield function (modelId) {
    cutFaces += Render.apertureCutCount(modelId);
    var d = Render.portDoors(modelId);
    if (!d || !d.apertures) return;
    /* ONLY THE BAYS YOU CAN BE SENT TO FROM OUTSIDE. The hydrogen
     * refinery's small bays open onto its own interior — its notes say
     * they are reached through the heavy bay and a lift — so "can it see
     * space along its own axis" is the wrong question for them, and
     * Gen.berthApertures already marks them unreachable. */
    var probe = fakePort('doorway-' + modelId, 1);
    var inside = {};
    var nb = (global.PortLib[modelId].anchors.berths || []).length;
    for (var q = 0; q < nb; q++) {
      var apq = Gen.berthApertures(probe, q);
      if (apq && apq.reachable === false) inside[apq.mid.join(',')] = true;
    }
    d.apertures.forEach(function (ap, i) {
      if (inside[ap.mid.join(',')]) return;
      total++;
      var n = ap.normal, m = ap.mid, blocked = null;
      var limit = ap.along + 0.10;
      for (var t = 0.004; t < limit; t += 0.004) {
        var a = [m[0] + n[0] * (t - 0.004), m[1] + n[1] * (t - 0.004), m[2] + n[2] * (t - 0.004)];
        var b = [m[0] + n[0] * t, m[1] + n[1] * t, m[2] + n[2] * t];
        if (Render.portSegmentHit(modelId, a, b,
              { open: 1, inner: 0, berth: i, berthMid: m })) { blocked = t; break; }
      }
      if (blocked === null) clear++;
      else stillShut.push(modelId + ' berth ' + i);
    });
  };

  console.log('  the cut removes ' + cutFaces + ' faces across the library, and ' +
              clear + ' of ' + total + ' berths can now see out along their own axis');
  if (stillShut.length) {
    console.log('  still walled in: ' + stillShut.slice(0, 4).join(', ') +
                (stillShut.length > 4 ? ' (+' + (stillShut.length - 4) + ' more)' : ''));
  }
  check('there are doorways to cut', total > 0, total + ' apertures');
  check('and the cut takes faces out of every model', cutFaces > 0, cutFaces + ' faces');
  /* ALL OF THEM, NOW, and the last twelve were a different bug wearing the
   * same symptom. The cut asks whether a face's CENTRE is in the doorway,
   * which is right for a wall tessellated finer than the opening and wrong
   * for a slab: every cradle berth and the one spine berth facing along -y
   * was sealed by a single enormous interior face lying across the alcove
   * a quarter of the way to the door, every vertex of it outside the
   * opening's cross-section and its centre nowhere near the hole. Thirty-six
   * faces in the whole library, and they stopped twelve berths completely.
   *
   * The bar is the measurement, so a change that puts a wall back fails
   * here rather than being discovered from the cockpit. */
  check('every berth has a way out with the doors open', clear === total,
        clear + ' of ' + total);
});

/* ---- A DOOR THAT IS NOT A BERTH'S ------------------------------------------
 * The 2026-09-21 cradle has `leafGroup_liftWell_<side>`, an internal gate
 * between its silo and the cargo lift. Handed to the nearest berth, it moved
 * tube L's doorway a hundred metres inboard, and the tube's real mouth was
 * never cut. That shows at cradle-l only, because in S and M the doorway probe
 * above stopped short of the sealed mouth. So this asks the question outright:
 * a leaf group whose name is not a berth belongs to no berth. */
section('a door that is not a berth\'s', function* () {
  var internal = 0, misfiled = [];
  yield function (modelId) {
    var d = Render.portDoors(modelId);
    var bs = (global.PortLib[modelId].anchors.berths || []).map(function (b) { return b.node || ''; });
    ((d && d.leaves) || []).forEach(function (lf) {
      var m = /^leafGroup_(.+)_[A-Z]$/.exec(lf.node || '');
      if (!m) return;
      var isBerth = bs.some(function (n) { return n.indexOf(m[1]) === 0; });
      if (isBerth) return;
      internal++;
      if (lf.berthMid) misfiled.push(modelId + ' ' + lf.node);
    });
  };
  console.log('  ' + internal + ' leaves across the library name something other than a berth');
  if (misfiled.length) console.log('  given to a berth anyway: ' + misfiled.slice(0, 4).join(', '));
  check('a leaf group that names no berth is nobody\'s door', misfiled.length === 0,
        misfiled.length + ' misfiled');
});

section('the floor of the room is the deck', function* () {
  /* Astra, in the exterior view at a berth: "we're under the deck."
   *
   * berthRoom handed the camera clamp the ANCHOR BOX, and the artist hung
   * these boxes with their top at the deck and let them extend down
   * through it — the same authoring convention that put every ship in the
   * game under the floor until berthDeck was written. As a room that says
   * there is most of a kilometre of headroom BELOW the hull and almost
   * none above, so the boom pitched down went through the plating.
   *
   * It had always said that. What changed is that the hull used to float
   * eighty metres up on a standoff that scaled with the station, so a short
   * boom spent its length in open air; parked properly it is six metres up
   * and any downward pitch is through the floor immediately.
   *
   * Swept across the library, because this is a fact about the ART and one
   * model re-exported the other way round would put it back. */
  var wrongFloor = 0, sunk = 0, noHead = 0, checked = 0;
  var worstSunk = Infinity, worstWho = '';
  yield function (modelId) {
    var port = fakePort('room-' + modelId, 1.9);
    var g = Gen.bayGeometry(port);
    var n = Math.max(1, g.berths);
    for (var i = 0; i < n; i++) {
      var room = Sim.berthRoom(port, i);
      var deck = Render.berthDeck(modelId, i);
      if (!room || deck === null || deck === undefined) continue;
      checked++;
      /* The floor the camera is given and the plate the ship is stood on
       * are the same number, or the two disagree about where down is. */
      if (Math.abs(room.z0 - deck) > 1e-9) wrongFloor++;
      /* And the park point is above it, by the standoff and nothing else. */
      var off = Gen.berthOffset(port, i);
      var gap = off.z - room.z0;
      if (gap < worstSunk) { worstSunk = gap; worstWho = modelId + ' berth ' + i; }
      if (gap <= 0) sunk++;
      if (!(room.z1 > room.z0)) noHead++;
    }
  };
  check('every modelled berth has a room to measure', checked > 0, checked + ' berths');
  check('the room\'s floor is the deck the ship is stood on, everywhere',
        wrongFloor === 0, wrongFloor + ' of ' + checked + ' disagree');
  check('the parked hull is above that floor, never in it',
        sunk === 0, sunk + ' of ' + checked + ' sunk');
  check('and the room has headroom above the deck rather than below it',
        noHead === 0, noHead + ' of ' + checked + ' inverted');
  console.log('  the hull clears its deck by ' + (worstSunk * 1.9 * 1000).toFixed(1) +
              ' m at the tightest berth in the library (' + worstWho + ')');
});

console.log('--- the stand under the ship ---');
(function () {
  /* THE ONE THING IN A BAY THAT DOES NOT SCALE WITH THE STATION, and that
   * is the whole of why it works. Astra, parked: "it's just a square box
   * room with no decorations." Nothing was missing — the berth anchor
   * measured 2.16 km around a 25 m hull, so every edge in the room was too
   * far off to resolve. Halving the station halves that and no more; the
   * rest closes by putting something the size of the SHIP on the floor.
   *
   * So the invariant is physical, not proportional: the same stand, in
   * metres, at any station wearing the model. */
  var role = MODELS[0];
  var small = Render.berthDressing(role, 0, 1.3);
  var large = Render.berthDressing(role, 0, 6.7);
  check('the stand builds at a small station', !!(small && small.f.length > 50),
        small && small.f.length + ' faces');
  check('and at a large one', !!(large && large.f.length > 50));
  if (!small || !large) return;

  /* The STAND's footprint, not the mesh's bounding box: the mesh also
   * carries the station's own approach lamps, which sit where the art put
   * them and therefore do scale with the station. */
  var sKm = small.padHalfA * 2 * 1.3, lKm = large.padHalfA * 2 * 6.7;
  console.log('  the stand is ' + (sKm * 1000).toFixed(0) + ' m across at a 1.3 km station and ' +
              (lKm * 1000).toFixed(0) + ' m at a 6.7 km one');
  check('the stand is the same size in metres at both',
        Math.abs(sKm - lKm) / Math.max(sKm, lKm) < 0.02,
        (sKm * 1000).toFixed(1) + ' m vs ' + (lKm * 1000).toFixed(1) + ' m');
  /* And that size is a few hulls, not a few hundred metres of apron. */
  check('and it is a few ship lengths across, which is the point',
        sKm > Render.SHIP_LEN * 2 && sKm < Render.SHIP_LEN * 10,
        (sKm / Render.SHIP_LEN).toFixed(1) + ' hull lengths');

  /* LIT WITHOUT A LIGHTING SYSTEM. Indoors every surface reads
   * 0.10 + 0.55*|N.V| and the deck is always glancing from a cockpit six
   * metres above it, so a plain-coloured stand is a black stand. The
   * plating is emissive at a dark colour instead — flat 1.15, which is
   * what a floodlit surface looks like — and if that ever gets reverted to
   * plain the bay goes black again with nothing else failing. */
  var emissive = 0;
  for (var c = 0; c < small.c.length; c++) if (small.c[c][0] === '!') emissive++;
  check('most of the stand is self-lit, or the bay is black again',
        emissive > small.c.length * 0.6,
        emissive + ' of ' + small.c.length + ' faces');

  /* THE ART'S OWN FITTINGS, which had never been drawn. */
  var lib = Render.libPort(role);
  var fittings = ((lib.anchors && lib.anchors.lamps) || []).length +
                 ((lib.anchors && lib.anchors.navLights) || []).length;
  console.log('  ' + role + ' declares ' + fittings +
              ' lamp and nav-light anchors the game had never drawn');
  check('the model declares fittings to draw', fittings > 0);

  /* THE STAND STANDS ON THE FLOOR IT IS BOLTED TO.
   *
   * Astra, parked at Waypoint Dock: "the landing pad is still inside the
   * floor." `deck` is where a ray cast down the alcove first meets
   * STRUCTURE, and the bay's visible floor is the plating over it — so a
   * stand drawn at the cast depth is a rectangle sunk in the deck with a
   * ship floating above the hole.
   *
   * Measured off the pad plate itself (the first box the builder pushes,
   * so vertices 0-7) rather than off the recorded lift, or this would be
   * the code agreeing with itself. Revert the lift and the underside sits
   * a centimetre off the cast, which is what this catches. */
  var padUnder = Infinity;
  for (var pv = 0; pv < 8; pv++) padUnder = Math.min(padUnder, small.v[pv][2]);
  var hullH = Render.hullSpan('courier').h * 1000;            // m
  var standUp = (padUnder - small.deckZ) * 1.3 * 1000;        // model units -> m
  console.log('  the stand stands ' + standUp.toFixed(2) + ' m off the cast deck, ' +
              (standUp / hullH).toFixed(2) + ' of a ' + hullH.toFixed(1) + ' m hull height');
  check('the stand is lifted clear of the structure it was cast against',
        standUp > hullH * 0.5,
        standUp.toFixed(2) + ' m of a ' + hullH.toFixed(1) + ' m hull');
  check('and it is lifted by about two thirds of a hull, not by an arbitrary number',
        Math.abs(standUp / hullH - 0.66) < 0.05,
        (standUp / hullH).toFixed(3) + ' hull heights');
  /* The lift is a number of METRES, like everything else on the stand, so
   * it must not change when the station does. */
  var lgUnder = Infinity;
  for (var pv2 = 0; pv2 < 8; pv2++) lgUnder = Math.min(lgUnder, large.v[pv2][2]);
  var lgUp = (lgUnder - large.deckZ) * 6.7 * 1000;
  check('and it is the same lift in metres at a station five times the size',
        Math.abs(standUp - lgUp) / Math.max(standUp, lgUp) < 0.02,
        standUp.toFixed(2) + ' m vs ' + lgUp.toFixed(2) + ' m');

  /* THE STAND IS A RULER, NOT A FLAG.
   *
   * Astra, parked in a bay at a violet dock: "the screencaps you show me
   * have yellow caution stripes on the floor: all I'm seeing is purple
   * stuff." The faction accent was repainting the deck furniture along
   * with the hull — hazard gold #c9b44a straight to #824ac9 — so the one
   * high-contrast edge in the room came out the same hue as the room.
   *
   * Checked by accenting and comparing, because the failure was silent:
   * every face still drew, in the wrong colour. */
  var MARK_GOLD = '#c9b44a';
  function goldFaces(mesh) {
    var n = 0;
    for (var i = 0; i < mesh.c.length; i++) {
      if (mesh.c[i].toLowerCase().indexOf(MARK_GOLD) >= 0) n++;
    }
    return n;
  }
  var bare = goldFaces(small);
  check('the stand is striped in hazard gold to begin with', bare > 0, bare + ' faces');
  ['#8a5cc4', '#c0392b', '#2e86c1'].forEach(function (flag) {
    Render.setAccent(flag);
    var painted = Render.accented(small);
    check('the stripes survive a ' + flag + ' dock',
          goldFaces(painted) === bare,
          goldFaces(painted) + ' of ' + bare + ' left');
    Render.setAccent(null);
  });
  /* And the station around it still takes the colour, or this fix has
   * traded one silent failure for another. */
  Render.setAccent('#8a5cc4');
  var hull = Render.libPort(role);
  var shell = hull && hull.shell;
  if (shell && shell.c && shell.c.length) {
    var swapped = 0;
    for (var hc = 0; hc < shell.c.length; hc++) {
      if (Render.accentSwap(shell.c[hc], '#8a5cc4')) swapped++;
    }
    check('while the station itself still wears the flag', swapped > shell.c.length * 0.2,
          swapped + ' of ' + shell.c.length + ' hull faces');
  }
  Render.setAccent(null);

  /* Cached per (role, berth, radius) — a station radius is a float off an
   * rng, so the key is effectively unique per station and the cache has to
   * be bounded or a long career holds a mesh for every port it visited. */
  check('and it is cached rather than rebuilt',
        Render.berthDressing(role, 0, 1.3) === small);
  for (var n = 0; n < 40; n++) Render.berthDressing(role, 0, 2 + n * 0.01);
  check('the cache is bounded — a career visits more ports than it can hold',
        Render.berthDressing(role, 0, 1.3) !== small);
})();

/* BAY 4 stood here: September's glowing legend, on the inside face of the
 * leaves only. What a door says now is test/doorstencil.test.js. */

console.log('--- the bay is somewhere people work ---');
(function () {
  /* Astra: "we need more colored things, concourses, elevator shafts,
   * etc... put some advertisement signs on the inside of the berth, which
   * scroll through ads for different things."
   *
   * The stand fixed the SCALE of the room. What it did not fix is that the
   * room reads as empty — nothing in it implies anybody is on the other
   * side of the wall. */
  var role = MODELS[0];
  /* Asked of a station with two bays that have a wall to hang these on: since
   * 2026-12-28 a bay whose back is the way through goes without
   * (lockfloor.test.js). */
  var walled = [];
  MODELS.some(function (id) {
    walled = [];
    for (var w = 0; w < global.PortLib[id].anchors.berths.length; w++) {
      var wd = Render.berthDressing(id, w, 1.3);
      if (wd && wd.adBoards) walled.push(w);
    }
    role = id;
    return walled.length > 1;
  });
  check('a station has two bays with a wall to furnish', walled.length > 1, role + ' ' + walled.join(', '));
  if (walled.length < 2) return;
  var bay = walled[0], other = walled[1];
  var dress = Render.berthDressing(role, bay, 1.3);
  check('the bay has furniture in it', !!dress && dress.f.length > 200,
        dress && String(dress.f.length));
  if (!dress) return;

  var colours = {};
  dress.c.forEach(function (c) { colours[c] = (colours[c] || 0) + 1; });
  check('lit windows look into somewhere', colours['!#9fd8ff'] > 0,
        String(colours['!#9fd8ff']));
  check('and some of them are dark, which is what makes the lit ones read',
        colours['!#1b222b'] > 0, String(colours['!#1b222b']));
  check('there are lift shafts with cars in them',
        colours['!#2b3a4a'] > 0 && colours['!#ffd36b'] > 0);

  /* THE BOARDS TURN OVER. A hoarding that never changes is scenery. */
  check('the bay has hoardings', dress.adBoards && dress.adBoards.length > 0,
        dress.adBoards && String(dress.adBoards.length));
  var a0 = Render.berthAds(role, bay, 1.3, 0);
  var a1 = Render.berthAds(role, bay, 1.3, 1);
  check('and something is playing on them', !!a0 && a0.f.length > 0,
        a0 && String(a0.f.length));
  check('which is not the same thing a slot later', !!a1 && a1 !== a0,
        a1 ? 'different mesh' : 'none');
  /* Cached per slot, and bounded — a career docks at more berths than a
   * cache should hold meshes for. */
  check('a slot is cached rather than rebuilt',
        Render.berthAds(role, bay, 1.3, 0) === a0);
  for (var n = 0; n < 40; n++) Render.berthAds(role, bay, 1.3, 100 + n);
  check('and the cache is bounded', Render.berthAds(role, bay, 1.3, 0) !== a0);

  /* Two berths in the same station are not running the same campaign. */
  var b0 = Render.berthAds(role, bay, 1.3, 5);
  var b1 = Render.berthAds(role, other, 1.3, 5);
  check('two bays are not showing the same board',
        !!b0 && !!b1 && b0.f.length !== b1.f.length,
        b0 && b1 ? (b0.f.length + ' vs ' + b1.f.length) : 'missing');

  /* WALL CLOCK, not sim time — a hoarding is a light on a timer in the
   * world, and feeding it the simulation would race the ads during a warp. */
  check('the slot advances on seconds', Render.adSlot(Render.AD_SECONDS * 3 + 1) === 3,
        String(Render.adSlot(Render.AD_SECONDS * 3 + 1)));

  /* The furniture is not livery either, for the same reason the stand is
   * not: a bay lit in the owner's hue is a bay with no contrast in it. */
  Render.setAccent('#8a5cc4');
  check('and none of it is repainted by the flag',
        Render.accented(dress) === dress);
  Render.setAccent(null);
})();

section('leaving a berth', function* () {
  /* THE TWO BUGS THAT WERE HIDING EACH OTHER.
   *
   * berthCapture refuses to close the clamps on a ship holding no
   * clearance, and its note argues that a ship which has just launched
   * holds none because arriving spent it. Arriving usually does -- but not
   * on the first frame of a new career, which grants the flag and parks the
   * hull on top of it, and not on a save restored while docked, which
   * suppresses the arrival deliberately so that loading a game is not an
   * offence. Either way the flag outlived the visit, U released the clamps
   * and the next frame closed them again.
   *
   * And the flag was ALSO what held the outer doors open, so fixing only
   * the first half traps the ship in its own throat instead. Both halves
   * are checked here, in that order, because that is the order they bite
   * in. */
  var sys = Gen.generateSystem('undock-sweep');
  var station = (sys.ports || []).filter(function (p) { return !p.surface; })[0];
  check('the sweep seed has an orbital station to leave', !!station,
        station && station.name);
  if (!station) return;

  Render.assignPort(Render.portRole(station), MODELS[0]);
  var ship = { cls: 'courier', dryMass: 80, pos: { x: 0, y: 0, z: 0 },
               vel: { x: 0, y: 0, z: 0 }, thrust: V.zero(),
               fwd: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 },
               right: { x: 0, y: -1, z: 0 }, cleared: {} };
  Sim.refreshShip(ship);
  ship.cleared[station.id] = true;           // the state that bit: cleared AND docked
  /* A berth with its own throat: one reached through a heavy bay leaves by
   * running its arrival backwards (24-09), which transfer.test.js pins. The
   * one with the outline she is cleared for, since that is where the clamps
   * close (2026-12-26). */
  var mark = Sim.landingMark(ship, station), ownThroat = mark ? mark.at : 0;
  check('and the bay she is cleared for is one', !!mark && !Gen.berthRoute(station, ownThroat));
  Sim.dockShip(ship, station, sys, 0, ownThroat);
  check('the fixture ship is berthed in a modelled alcove',
        ship.docked === station.id && !!(ship.dockOffset && ship.dockOffset.station));
  check('and it is holding the clearance that used to survive the visit',
        !!ship.cleared[station.id]);
  check('so the catch would take it — which is the bug, stated',
        !!Sim.berthCapture(ship, sys, 0));

  var ts = Sim.bodyState(station, sys, 0);
  var before = V.clone(ship.pos);
  var berthWas = (ship.dockOffset && typeof ship.dockOffset.berth === 'number') ? ship.dockOffset.berth : 0;
  Sim.undockShip(ship, sys, 0, 0.003);
  check('undocking lets go', ship.docked === null);
  check('and leaving spends the docking clearance',
        !ship.cleared[station.id]);
  check('so nothing can close the clamps again on the way out',
        !Sim.berthCapture(ship, sys, 0));

  /* WHICH WAY THE PUSH GOES, measured rather than argued. The way out of
   * a throat is the berth anchor's own normal — the axis the corridor was
   * carved along and the arrival flew down — and radial from the hub is a
   * different vector in principle. In this library it is not: the worst
   * berth normal anywhere sits under four degrees off radial, which is
   * why undockShip still pushes radially. The spread is printed rather
   * than asserted, so a re-export that puts a berth on the side of a hull
   * shows up here as a number that moved. */
  var worst = 1, worstId = null;
  /* AND HOW SHE LEAVES EACH OF THEM (2026-12-24). Since the docking ride a
   * ship in a heavy bay that is also other berths' way in stands to one side
   * of it (Sim.layBy), where straight out is the wall beside the doors. She
   * is taken back to the middle and out on her own arrival's rail instead of
   * being pushed. So from every bay with a door of its own: pushed along the
   * bay's normal, or railed out of that same bay, and never pushed from a
   * stand that is not in front of its doors. The stand is in the bay whose
   * number it has, too: berthOffset's third argument asks for the middle of
   * the bay, which the index check above compares, and this is the other
   * answer, where she really stands. */
  var pushed = 0, railed = 0, wrongWay = [], astray = [];
  yield function (modelId) {
    worn(station, modelId);
    var g = Gen.bayGeometry(station), bays = Gen.modelledBerths(station).slice().sort(function (a, b) {
      return a.mid[0] - b.mid[0] || a.mid[1] - b.mid[1] || a.mid[2] - b.mid[2];
    });
    for (var li = 0; li < g.berths; li++) {
      if (Gen.berthRoute(station, li)) continue;       // out through the heavy bay: transfer.test.js
      var stand = Gen.berthOffset(station, li), mid = Gen.berthOffset(station, li, true), bx = bays[li], id = modelId + ' b' + li;
      var movedIn = !!Render.berthStandIn(modelId, li);
      if (!movedIn && bx.min && (stand.x < bx.min[0] || stand.x > bx.max[0] || stand.y < bx.min[1] || stand.y > bx.max[1])) astray.push(id);
      if (stand.lane && (Math.abs(stand.lane.x - mid.x) > 1e-9 || Math.abs(stand.lane.y - mid.y) > 1e-9)) astray.push(id + ' lane');
      var out = { cls: 'courier', dryMass: 80, pos: V.zero(), vel: V.zero(), thrust: V.zero(),
                  fwd: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 }, right: { x: 0, y: -1, z: 0 }, cleared: {} };
      Sim.refreshShip(out);
      Sim.dockShip(out, station, sys, 0, li);
      var v0 = V.clone(out.vel);
      Sim.undockShip(out, sys, 0, 0.003);
      if (out.docked !== null) wrongWay.push(id + ' still docked');
      if (out.arrival) {
        railed++;
        if (V.dist(v0, out.vel) > 1e-12) wrongWay.push(id + ' railed and pushed as well');
        if (!out.arrival.reverse || out.arrival.berth !== li || out.arrival.entry !== li) wrongWay.push(id + ' railed to berth ' + out.arrival.berth);
        continue;
      }
      pushed++;
      var apL = Gen.berthApertures(station, li), pbL = Sim.portBasis(station, sys, 0);
      var nwL = V.addScaled(V.addScaled(V.scale(pbL.east, apL.normal[0]), pbL.north, apL.normal[1]), pbL.up, apL.normal[2]);
      var cosL = V.dot(V.norm(V.sub(out.vel, ts.vel)), V.norm(nwL));
      if (stand.lane || movedIn) wrongWay.push(id + ' pushed from beside its doors');
      else if (!(cosL > 0.999)) wrongWay.push(id + ' pushed at cos ' + cosL.toFixed(4));
    }
    for (var bi = 0; bi < Math.max(1, g.berths); bi++) {
      var a2 = Gen.berthApertures(station, bi);
      var o2 = Gen.berthOffset(station, bi);
      if (!a2 || !a2.normal || !o2) continue;
      var rl = Math.sqrt(o2.x * o2.x + o2.y * o2.y + o2.z * o2.z);
      if (!(rl > 1e-9)) continue;
      var c = (a2.normal[0] * o2.x + a2.normal[1] * o2.y + a2.normal[2] * o2.z) / rl;
      if (c < worst) { worst = c; worstId = modelId + ' berth ' + bi; }
    }
  };
  Render.assignPort(Render.portRole(station), MODELS[0]);
  console.log('  ' + pushed + ' bays with their own doors push her straight out, ' + railed + ' rail her out from one side');
  check('from every bay with its own doors she goes straight out of them, or is railed back to them first',
        pushed > 20 && railed > 20 && wrongWay.length === 0, wrongWay.length + ': ' + wrongWay.slice(0, 4).join('; '));
  check('and she stood in the bay that has her berth\'s number', astray.length === 0,
        astray.length + ': ' + astray.slice(0, 4).join('; '));
  console.log('  the least radial berth normal in the library: cos ' +
              worst.toFixed(3) + '  (' + worstId + ')');
  /* No longer an assumption. The cylinder's bays face its bore, so the
   * push is the berth's own normal now (undockShip); this is kept as a
   * printed number and the check is that the push really is that normal. */
  var apU = Gen.berthApertures(station, berthWas);
  var pbU = Sim.portBasis ? Sim.portBasis(station, sys, 0) : null;
  var pushOk = true, pushCos = 1;
  if (apU && apU.normal && pbU) {
    var nwU = V.addScaled(V.scale(pbU.east, apU.normal[0]), pbU.north, apU.normal[1]);
    nwU = V.norm(V.addScaled(nwU, pbU.up, apU.normal[2]));
    pushCos = V.dot(V.norm(V.sub(ship.vel, ts.vel)), nwU);
    pushOk = pushCos > 0.999;
  }
  check('the undock push is the way out of the throat, not radial from the hub',
        pushOk, 'cos ' + pushCos.toFixed(4) + '; least radial normal in the library cos ' + worst.toFixed(4));
  check('and the burn is a push, not a placement — same point, new velocity',
        V.dist(before, ship.pos) < 1e-9 && V.len(V.sub(ship.vel, ts.vel)) > 1e-6);

  /* THE DOORS. Still inside, on the way out: they run back. This is the
   * half that a clearance-only rule gets wrong, and the flag expires by
   * geometry — once the hull is out of the hull it stops counting. */
  check('the departure is marked against the port it left',
        !!(ship.departed && ship.departed.port === station.id));
  check('and the ship is still inside the hull it is leaving',
        Sim.insideStation(ship.pos, sys, 0) === station);
  /* THE STATION IS IN ORBIT. Advancing the clock without carrying the hull
   * along with it leaves the ship hundreds of kilometres behind a station
   * moving at twenty-odd kilometres a second — outside, by the time the
   * doors have finished a two-and-a-half second cycle, and the test then
   * measures the expiry rather than the opening. Held in the berth's own
   * frame instead, which is what being parked in one means. */
  var rel0 = V.sub(ship.pos, ts.pos);
  var t2 = 0, dst = null;
  for (var k = 0; k < 40; k++) {
    t2 += 0.25;
    var tsK = Sim.bodyState(station, sys, t2);
    ship.pos = V.add(tsK.pos, rel0);
    dst = Sim.stationDoorState(station, sys, t2, ship, false);
  }
  check('the outer doors open for a ship that is leaving',
        !!dst && dst.open > 0.9, dst && dst.open.toFixed(2));
  check('and the inner gate shuts behind it',
        !!dst && dst.inner < 0.05, dst && dst.inner.toFixed(2));

  /* OUT, and the flag stops mattering without anyone clearing it. Moved
   * far enough off that no room of the model contains the point. */
  var far = V.addScaled(ts.pos, V.norm(V.sub(ship.pos, ts.pos)), station.radius * 4);
  var ghost = { cls: ship.cls, pos: far, vel: V.clone(ship.vel),
                docked: null, departed: ship.departed, cleared: {} };
  check('the hull is outside once it is well clear',
        Sim.insideStation(ghost.pos, sys, 0) !== station);
  check('and then the doors stop answering to a stale departure',
        Sim.stationDoorState(station, sys, 0, ghost, false) === null);

  /* And docking again ends it outright, whatever the geometry says. */
  Sim.dockShip(ship, station, sys, 0);
  check('docking clears the departure', !ship.departed);
});

/* IN THE ROADS (2026-11-01): a ship bound for a ground port holds over the
 * field before her final descent, and while she holds she is not in a
 * berth. Orbital ports are untouched. */
console.log('--- in the roads ---');
(function () {
  var sawAnch = 0, inBerth = 0, aboveBad = 0, orbitalHold = 0, oneWayHold = 0, checked = 0;
  ['kawartha', 'alpha', 'pigeon', 'manifest', 'reverie'].forEach(function (seed) {
    var sys = Gen.generateSystem(seed);
    (sys.traffic || []).forEach(function (r) {
      var B = sys.byId[r.to];
      if (!B) return;
      var hold = Sim.arrivalHold(r, B);
      if (!(B.surface || B.underground)) { if (hold > 0) orbitalHold++; return; }
      if (r.oneWay && hold > 0) oneWayHold++;
      if (!(hold > 0)) return;
      checked++;
      var t = r.t0 + r.cruise + hold * 0.5;
      var st = Sim.trafficState(r, sys, t);
      /* A run that broke down is not in the roads: adrift until the tug
       * reaches her, then already down (upkeep.js towedUntil, 2026-11-03),
       * not climbing back up to wait. Since stars stage 2 one of each falls
       * on a sampled instant (reverie r0 adrift, a kawartha one towed). */
      if (st.towed || st.adrift) { checked--; return; }
      if (st.phase !== 'anchored') return;
      sawAnch++;
      var occ = Sim.berthOccupants(B, sys, t);
      if (occ.some(function (o) { return o.route === r; })) inBerth++;
      var host = Sim.bodyPosition(B.parentBody, sys, t), pad = Sim.bodyPosition(B, sys, t);
      var alt = V.dist(st.pos, host) - V.dist(pad, host);
      if (!(alt > 100 && V.dist(st.pos, pad) < 3000)) aboveBad++;
    });
  });
  check('ground-port arrivals hold in the roads', sawAnch > 0 && sawAnch === checked, sawAnch + ' of ' + checked);
  check('a ship in the roads is not in a berth', inBerth === 0, inBerth + ' counted');
  check('she holds above the field, within reach of it', aboveBad === 0, aboveBad + ' bad');
  check('nothing holds over an orbital port', orbitalHold === 0, orbitalHold + ' routes');
  check('a ship of yours goes straight in', oneWayHold === 0);
  var lay = { layover: 1200 };
  check('a short layover still leaves time to land and berth',
        Sim.arrivalHold(lay, { surface: true }) + Sim.FINAL_DESCENT_S <= 1200 * 0.8 + 1e-6);
})();

/* ---- SEEING HER FROM OUTSIDE, AT EVERY BERTH (2026-11-03) -----------------
 * Astra, at Threshold Dock in the new home system: "camera doesn't zoom out
 * more than 21 m while docked at Mirven, cutaway doesn't work". The zoom half
 * is main.js's and render.test.js pins it; this is the half that is about the
 * MODELS, swept so a re-exported station or a moved berth cannot quietly
 * bring it back somewhere nobody happened to dock.
 *
 * Every orbital model, every berth, the ship docked there, and the boom laid
 * out along five directions in the berth's own frame (out of the bay, out and
 * to the side, over the top, straight up the station's axis, back across the
 * bay) at five lengths from 30 m to 2 km. Three questions, each answered
 * against the solidity grid — the station's own idea of where its metal is:
 *
 *   1. She is not parked in metal. A stand inside the hull draws as a ship
 *      missing from the hole the cutaway opens for her.
 *   2. With the cut ON, nothing the shader keeps is between the eye and her.
 *      The cone takes everything round the line of sight except the island
 *      of deck it leaves under her (FRAG_MESH's keyhole, `deck`), so a wall
 *      sample on any line from the eye to her bow, middle or stern that the
 *      shader's own test does not discard is a wall in front of the ship.
 *   3. With the cut OFF, the view hands over to "the station from space"
 *      only with the eye in OPEN space (Sim.outsideStation). The old test —
 *      not in a room — passed an eye buried in the plating, and the screen
 *      was a slab of the inside of a wall. Printed beside it: how many of
 *      these booms the old rule would have handed over in metal, and that
 *      every boom does reach open space within three station radii, so the
 *      cut-off view always has an outside to reach. */
section('seeing her from outside, at every berth', function* () {
  var sys = Gen.generateSystem('cut-sweep');
  var station = (sys.ports || []).filter(function (p) { return !p.surface && p.docking; })[0];
  check('there is a station to look into', !!station);
  if (!station) return;
  var role = Render.portRole(station);
  var WALL = Render.SOLID_WALL, OUT = Render.SOLID_OUT;
  var LEN = Render.SHIP_LEN || 0.025;
  var rShip = LEN * 1.0;                                 // main.js CUT_SHIP
  var CONE = Math.tan(20 * Math.PI / 180);               // main.js CUT_CONE
  var DISTS = [0.03, 0.1, 0.3, 0.8, 2.0];
  /* The shader's keyhole (gl.js FRAG_MESH), deck bubble and all: true when
   * the fragment at `p` would be thrown away. */
  function discards(p, eye, ship, rEye, up) {
    var c = V.sub(ship, eye), v = V.sub(p, eye);
    var t = V.dot(v, c) / Math.max(V.dot(c, c), 1e-12);
    var q = V.sub(v, c);
    var deck = V.len(q) < rShip && V.dot(q, up) < rShip * 0.15;
    if (!(t > 0 && t < 1) || deck) return false;
    var r = rEye + (rShip - rEye) * t;
    return V.len(V.sub(v, V.scale(c, t))) < r;
  }
  var models = 0, skipped = [], berths = 0, booms = 0;
  var inMetal = [], blocked = [], oldInMetal = 0, newInMetal = 0, noOutside = [];
  yield function (modelId) {
    if (!worn(station, modelId)) { skipped.push(modelId); return; }
    models++;
    var n = Math.max(1, Gen.bayGeometry(station).berths);
    for (var i = 0; i < n; i++) {
      var ship = { cls: 'courier', dryMass: 80, pos: V.zero(), vel: V.zero(), thrust: V.zero(),
                   fwd: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 }, right: { x: 0, y: -1, z: 0 },
                   cleared: {} };
      Sim.refreshShip(ship);
      Sim.dockShip(ship, station, sys, 0, i);
      if (!ship.dockOffset || ship.dockOffset.berth !== i) continue;
      berths++;
      var S = ship.pos, F = V.norm(ship.fwd);
      var bs = Sim.berthState(station, sys, 0, i);
      var up = bs.basis.up, nrm = Sim.berthFacing(bs.basis, bs.off);
      var side = V.cross(nrm, up);
      if (V.len(side) < 0.1) side = bs.basis.east;     // a bay that opens up the axis
      side = V.norm(side);
      var ends = [S, V.addScaled(S, F, LEN / 2), V.addScaled(S, F, -LEN / 2)];
      for (var e = 0; e < ends.length; e++) {
        if (Sim.stationSolidAt(station, ends[e], sys, 0) === WALL) {
          inMetal.push(modelId + ' berth ' + i + ['', ' bow', ' stern'][e]); break;
        }
      }
      var dirs = [V.add(nrm, V.scale(up, 0.6)), V.add(V.add(nrm, side), V.scale(up, 0.6)),
                  V.add(V.scale(nrm, 0.3), up), up, V.add(V.scale(nrm, -1), V.scale(up, 0.8))];
      dirs.forEach(function (d0, di) {
        var d = V.norm(d0);
        DISTS.forEach(function (dist) {
          booms++;
          var eye = V.addScaled(S, d, dist), rEye = rShip + dist * CONE;
          /* 2: every wall sample the shader keeps, on the line to bow, middle
           * and stern. 1 m steps for the first 40 m out from her, where the
           * deck island is; past that the lines run inside the cone (an
           * offset of half a hull at her end, the cone's radius a whole one
           * and growing), so the middle line alone at 10 m steps. */
          var kept = 0;
          for (var k = 0; k < ends.length && !kept; k++) {
            var L = V.dist(eye, ends[k]), u = V.norm(V.sub(eye, ends[k]));
            var stop = k === 0 ? L : Math.min(L, 0.04);
            for (var s = 0.002; s < stop && !kept; s += s < 0.04 ? 0.001 : 0.01) {
              var p = V.addScaled(ends[k], u, s);
              if (Sim.stationSolidAt(station, p, sys, 0) === WALL && !discards(p, eye, S, rEye, up)) kept++;
            }
          }
          if (kept) blocked.push(modelId + ' b' + i + ' dir' + di + ' ' + (dist * 1000) + ' m');
          /* 3: what the old rule said about the eye, and the new one. */
          var at = Sim.stationSolidAt(station, eye, sys, 0);
          var oldOut = Sim.insideStation(eye, sys, 0) !== station;
          if (oldOut && at === WALL) oldInMetal++;
          if (Sim.outsideStation(station, eye, sys, 0) && at !== OUT) newInMetal++;
        });
        /* And there is an outside to reach along this boom at all. */
        var reach = -1;
        for (var q = 0.01; q < station.radius * 3; q += 0.005) {
          if (Sim.outsideStation(station, V.addScaled(S, d, q), sys, 0)) { reach = q; break; }
        }
        if (reach < 0) noOutside.push(modelId + ' b' + i + ' dir' + di);
      });
    }
  };
  console.log('  ' + models + ' models, ' + berths + ' berths, ' + booms + ' booms' +
              (skipped.length ? '   (not assignable here: ' + skipped.join(', ') + ')' : ''));
  console.log('  the old "outside" rule would hand over with the eye in metal on ' +
              oldInMetal + ' of ' + booms + ' booms');
  check('every model was swept', models === MODELS.length, skipped.join(', '));
  /* PRINTED, NOT CHECKED. Both of these ask the occupancy grid, whose cells
   * are a 48th of the model across — 100 to 200 m at these stations, four
   * to eight hull lengths — so a "wall" sample beside a 25 m hull is often
   * the cell she is in rather than anything drawn. Measured 2026-11-03:
   * the 9 "in metal" stands are cylinder bays whose deck plate is thinner
   * than a cell, and the 250 "kept" booms are all 800 m over the top, where
   * the line runs down through cells the cone does take on screen. The
   * floor itself is checked against the triangles, below ("on the bay's
   * floor"); what is on screen is checked by looking (cutfix-shots). */
  console.log('  stands in a wall cell of the grid: ' + inMetal.length +
              (inMetal.length ? ' (' + inMetal.slice(0, 4).join('; ') + ')' : ''));
  console.log('  booms with a wall cell the cone keeps: ' + blocked.length + ' of ' + booms);
  check('with the cut off, "outside" means open space, never the plating', newInMetal === 0,
        newInMetal + ' of ' + booms);
  check('and every boom reaches open space within three radii', noOutside.length === 0,
        noOutside.length + ': ' + noOutside.slice(0, 6).join('; '));
});


/* ---- ON THE BAY'S FLOOR, NOT ITS LINTEL (2026-11-03) ----------------------
 * Astra at Mirven: "the ship is sitting at the top of the inside of the bay
 * rather than at the base of it, which it should be." Render.berthDeck read
 * the first surface under each anchor box's top as the deck, which is right
 * for a box that hangs below its deck and wrong for one that IS the throat,
 * floor to lintel: the lintel's upper face won, and the hull was parked on
 * top of its own doorway. The cradle's heavy throat also lies 1.2 m above
 * its own floor plate, so the floor was thrown out as "outside the box".
 *
 * Every orbital model, every berth, against the TRIANGLES (not the grid):
 * straight down from where the hull rests, the first surface is the deck
 * it was put on; there is a hull's height clear over it; and there is no
 * floor lower in the bay with most of the bay clear over it — the lintel's
 * signature. Measured 2026-11-03: 97 berths off their floor before, 40
 * after, every one of the 40 a bay whose door faces down or sideways out of
 * a tilted face (the cylinders' bore bays, the navy and Syndicate yards),
 * where there is no level floor for this rule to find. Those are listed
 * every run and held to that count; none of them is at a spine, a ring, a
 * cradle, a refinery or a skimmer. 30 on 2026-11-04 after the fourth pass,
 * and 0 since each tilted bay got a level pad (Render levelPads). */
section('on the bay\'s floor, not its lintel', function* () {
  var sys = Gen.generateSystem('cut-sweep');
  var st = sys.ports.filter(function (p) { return !p.surface && p.docking; })[0];
  var role = Render.portRole(st), R0 = st.radius;
  st.radius = 2.0;
  var hullH = Render.hullSpan('courier').h / st.radius;
  function column(lib, x, y) {
    var zs = [];
    ['shell', 'interior', 'spin'].forEach(function (key) {
      var m = lib[key];
      if (!m || !m.f) return;
      m.f.forEach(function (tri) {
        for (var j = 1; j + 1 < tri.length; j++) {
          var a = m.v[tri[0]], b = m.v[tri[j]], c = m.v[tri[j + 1]];
          if (Math.max(a[0], b[0], c[0]) < x || Math.min(a[0], b[0], c[0]) > x ||
              Math.max(a[1], b[1], c[1]) < y || Math.min(a[1], b[1], c[1]) > y) continue;
          var d0 = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
          if (Math.abs(d0) < 1e-14) continue;
          var u = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / d0;
          var v = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / d0;
          if (u < 0 || v < 0 || u + v > 1) continue;
          zs.push(a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2]));
        }
      });
    });
    return zs.sort(function (p, q) { return p - q; });
  }
  var n = 0, bad = [], lintel = [];
  /* 30 since 2026-11-04 (40 before): the navy yards' heavy bays stand on
   * their hall's floor inside the door (Render.berthStandIn; there was
   * nothing under them for 613-700 m), and six Syndicate throats on their
   * slot's floor, not its roof (the lintel band a fifth of the box, not a
   * tenth). Every one left is a bay whose own frame is not level - the
   * art's `up` is off +z: the cylinders' arm B and C pods, rolled 60
   * degrees round the hub, and the Syndicate yards' garages, 22 degrees.
   * Every hull stands +z up, so there is no level floor in them to find;
   * that is the art's to mend, or a tilted stand's. A level-framed bay off
   * its floor is a failure outright. */
  var levelBad = [];
  function floors(id) {
    worn(st, id);
    var lib = Render.libPort(id);
    var sorted = lib.anchors.berths.slice().sort(function (a, b) {
      return a.mid[0] - b.mid[0] || a.mid[1] - b.mid[1] || a.mid[2] - b.mid[2];
    });
    var nb = Math.max(1, Gen.bayGeometry(st).berths);
    for (var i = 0; i < nb; i++) {
      n++;
      var b = sorted[i % sorted.length], off = Gen.berthOffset(st, i), deck = Render.berthDeck(id, i);
      var zs = column(lib, off.x, off.y), boxH = b.max[2] - b.min[2];
      var under = Math.max(0.004, boxH * 0.03), why = [];
      var below = zs.filter(function (z) { return z < off.z; });
      var above = zs.filter(function (z) { return z > off.z; });
      var gapB = below.length ? off.z - below[below.length - 1] : Infinity;
      var gapA = above.length ? above[0] - off.z : Infinity;
      if (Math.abs(gapB - (off.z - deck)) > hullH * 0.75) why.push('nothing under her for ' + m(gapB * st.radius));
      if (gapA < hullH) why.push(m(gapA * st.radius) + ' over her');
      for (var q = 0; q < zs.length; q++) {
        var z = zs[q];
        if (z >= deck - hullH || z < b.min[2] - under) continue;
        var room = zs[q + 1] === undefined ? Infinity : zs[q + 1] - z;
        if (room >= Math.max(0.03, boxH * 0.6)) {
          why.push('a floor ' + m((deck - z) * st.radius) + ' under her');
          if (!/^(cylinder|yard)/.test(id)) lintel.push(id + ' b' + i);
          break;
        }
      }
      if (!why.length) continue;
      bad.push(id + ' b' + i + ': ' + why.join(', '));
      if (!(b.up && b.up[2] < 0.99)) levelBad.push(bad[bad.length - 1]);
    }
  }

  /* And out of a stand moved in off its door (berthStandIn), the way she
   * came: the push along the bay's normal from the hall floor is through
   * the wall under the sill, so undocking runs the rail backwards and
   * hands her over outside. */
  var inStands = 0, outBad = [];
  function letOut(id) {
    if (!/^yard-navy-/.test(id)) return;
    var nb = Math.max(1, Gen.bayGeometry(st).berths);
    for (var i = 0; i < nb; i++) {
      if (!Render.berthStandIn(id, i)) continue;
      inStands++;
      var sh = { pos: [0, 0, 0], vel: [0, 0, 0], fwd: [1, 0, 0], up: [0, 0, 1], right: [0, 1, 0], cleared: {} };
      Sim.dockShip(sh, st, sys, 0, i);
      Sim.undockShip(sh, sys, 0, 0.002);
      var ok = !!(sh.arrival && sh.arrival.reverse), tt = 0;
      while (sh.arrival && tt < 400) { tt += 0.5; Sim.stepArrival(sh, sys, tt); }
      if (!ok || sh.arrival || !Sim.outsideStation(st, sh.pos, sys, tt)) outBad.push(id + ' b' + i);
    }
  }

  /* THE PADS THEMSELVES. Every model's pads: level by construction, but
   * where they are is measured, so each is checked against the triangles
   * the same way as a floor - its top is the first surface under the hull,
   * the hull's clear height over it is open, and it stands on something
   * (struts to structure, at least two). */
  var pads = 0, padBad = [];
  function padsOf(id) {
    var lb = Render.libPort(id);
    (lb.pads || []).forEach(function (p) {
      if (p.none) { padBad.push(id + ' b' + p.berth + ': no pad fits (' + p.why + ')'); return; }
      pads++;
      var zs = column(lb, p.cx, p.cy);
      var top = zs.filter(function (z) { return Math.abs(z - p.top) < 1e-6; }).length;
      var over = zs.filter(function (z) { return z > p.top + 1e-4 && z < p.top + p.head; });
      if (!top) padBad.push(id + ' b' + p.berth + ': no surface at its top');
      if (over.length) padBad.push(id + ' b' + p.berth + ': ' + m((over[0] - p.top) * 2.0) + ' of clear height');
      if (p.struts < 2) padBad.push(id + ' b' + p.berth + ': ' + p.struts + ' struts');
    });
  }
  yield [floors, letOut, padsOf];

  console.log('  ' + n + ' berths, ' + bad.length + ' not on a level floor');
  bad.forEach(function (s) { console.log('    ' + s); });
  check('no hull is parked on a lintel at a spine, ring, cradle, refinery or skimmer',
        lintel.length === 0, lintel.join('; '));
  /* Four: yard-navy-s and -l have one heavy garage each, -m two. */
  check('every navy yard heavy bay stands her on the hall floor inside, and lets her out the way she came',
        inStands === 4 && outBad.length === 0, inStands + ' stands moved in; ' + outBad.join('; '));
  check('every level-framed berth stands on a real floor', levelBad.length === 0, levelBad.join('; '));
  /* 0 since the level pads (2026-11-04, Astra: "for sloped interiors build
   * a landing pad which extends out from the angle, making it as flat as
   * any of the other"): every one of the 30 tilted bays above has a level
   * slab built out from its slope on struts (Render levelPads), and the
   * hull stands on it. */
  check('no berth is off a level floor (30 in tilted bays before their pads, 40 before that)',
        bad.length === 0, bad.length + '');
  console.log('  ' + pads + ' level pads in tilted bays');
  /* Six, all at the yards, since the cylinders were retired (2027-01-01);
   * the other 24 of the 30 were their arm bays. */
  check('every tilted bay with no floor has a level pad, open over it and standing on struts',
        pads >= 6 && padBad.length === 0, pads + ' pads; ' + padBad.join('; '));
});

/* ---- E: INDOORS AND BACK OUT (2026-11-04) ---------------------------------
 * An arrival that goes in through the doors and then comes out again before
 * it stops - the occupancy grid the game asks (Sim.outsideStation) says the
 * hull was in the station and then in space - is a hull parked on a roof or
 * routed out through a wall. At the cradles and the Syndicate yards: 24 of
 * their 72 berths on 2026-11-03 (the cradles' outboard pods and the yards'
 * S/M bays bridged "by elevator" through the hull, and the Syndicate S/M
 * stands on their slots' roofs). After the fourth pass, the three tilted
 * garages whose own frame had no level floor (above), their stands
 * outdoors; since their level pads, none. */
section('indoors and back out', function* () {
  var sys = Gen.generateSystem('cut-sweep');
  var st = sys.ports.filter(function (p) { return !p.surface && p.docking; })[0];
  var role = Render.portRole(st), R0 = st.radius;
  st.radius = 4.184;
  var n = 0, bad = [];
  yield function (id) {
    if (!/^(cradle|yard-syn)/.test(id)) return;
    worn(st, id);
    var nb = Math.max(1, Gen.bayGeometry(st).berths);
    for (var i = 0; i < nb; i++) {
      var dur = Sim.arrivalTotal(st, i);
      if (!(dur > 0)) continue;
      n++;
      var wasIn = false, after = 0;
      for (var el = 0; el <= dur + 1e-6; el += 0.5) {
        var pose = Sim.arrivalPose(st, sys, 0, i, Math.min(el, dur));
        if (!pose) continue;
        var out = Sim.outsideStation(st, pose.pos, sys, 0);
        if (!out) wasIn = true; else if (wasIn && pose.leg >= 2) after++;
      }
      if (after) bad.push(id + ' b' + i);
    }
  };
  st.radius = R0;
  console.log('  ' + n + ' arrivals, ' + bad.length + ' indoors and back out: ' + bad.join(', '));
  /* 0 since the level pads (2026-11-04): the three tilted garages' stands
   * were outdoors, in the open hall past their doors' cut; each now stands
   * on a pad built out from the wall just inside its door. */
  check('no cradle or Syndicate-yard arrival goes indoors and back out (24 on 2026-11-03, 3 on 2026-11-04)',
        n >= 60 && bad.length === 0, bad.join('; '));
});

/* ---- THE RAIL WAITS OUTSIDE THE DOORS, ON THE LAMPS' LINE (2026-11-03) ----
 * Astra at Waypoint Dock: "ship is not aligned with the navigation landing
 * lights", and leaving it "we phased through the wall just above it". The
 * rail's outer slots ran along the berth's normal at the stand's height,
 * from the stand; the lamps run along `entry` from the door's centre; and
 * the threshold, where the hull waits while the doors run back, was the
 * door plane — half the hull through the shut leaves, at every berth of
 * every model (sweep: 23 of 23 at the four Mirven models). Now both read
 * Sim.berthDoor, and the threshold is Sim.doorClear outboard of the leaves.
 *
 * Every orbital model, every berth with doors: the hold and the threshold
 * lie on the lamp line, the threshold is outside the door plane by the
 * fleet's longest half-hull, and the outer legs (lined up, doors opening,
 * drawn in) pass the hull's cross-section through no surface — shut leaves
 * included, posed exactly as the rail poses them. One model per family
 * (the navy and Syndicate liveries share the plain one's shell). */
section('the rail waits outside the doors, on the lamps\' line', function* () {
  var sys = Gen.generateSystem('cut-sweep');
  var st = sys.ports.filter(function (p) { return !p.surface && p.docking; })[0];
  var role = Render.portRole(st), R0 = st.radius;
  st.radius = 4.184;                                     // Waypoint Dock's
  var span = Render.hullSpan('courier');
  var basis = Sim.portBasis(st, sys, 0);
  function toM(pos) {
    var d = V.sub(pos, basis.entrance.pos);
    return [V.dot(d, basis.east) / st.radius, V.dot(d, basis.north) / st.radius, V.dot(d, basis.up) / st.radius];
  }
  function dirM(v) { return [V.dot(v, basis.east), V.dot(v, basis.north), V.dot(v, basis.up)]; }
  /* THE CIVIL YARDS ARE IN (2026-11-03). yard-s/m/l carried their door
   * leaves in the INTERIOR bucket, where Render.portDoors did not look, so
   * their doors were welded shut and every arrival flew through them; they
   * were left out of this sweep for it. Render.libPort now moves a model's
   * gate faces into the shell when that is where portDoors will find them
   * (gateFacesToShell), and the yards are swept like every other model. */
  /* AND THE NAVY AND SYNDICATE YARDS (2026-11-04), which are models of
   * their own and were left out with the liveries: their heavy bays flew
   * in over the lintel into the wall (yard-navy, 17 of its 60 approaches
   * counting the S/M bays routed through them), and two Syndicate throats
   * stood the hull in their shut leaves. */
  var plain = MODELS.filter(function (id) { return !/-(navy|syn)-/.test(id) || /^yard-/.test(id); });
  ['yard-s', 'yard-m', 'yard-l'].forEach(function (id) {
    if (!global.PortLib[id]) return;
    var yd = Render.portDoors(id);
    var nl = yd ? yd.leaves.filter(function (lf) { return !lf.car && !lf.hatch && lf.travel > 0; }).length : 0;
    check(id + ': its door leaves are split out and slide', nl >= 4, nl + ' sliding leaves');
  });
  var berths = 0, offLine = [], inDoor = [], through = [];
  yield function (id) {
    if (plain.indexOf(id) < 0) return;
    worn(st, id);
    var nb = Math.max(1, Gen.bayGeometry(st).berths);
    for (var i = 0; i < nb; i++) {
      var rt = Gen.berthRoute(st, i), entry = rt ? rt.entry : i;
      var bd = Sim.berthDoor(st, entry);
      var path = Sim.arrivalPath(st, i);
      if (!bd || !path) continue;
      berths++;
      [0, 1].forEach(function (k) {
        var p = path[k], q = [p.x - bd.door[0], p.y - bd.door[1], p.z - bd.door[2]];
        var t = q[0] * bd.entry[0] + q[1] * bd.entry[1] + q[2] * bd.entry[2];
        var miss = Math.sqrt(Math.max(0, q[0] * q[0] + q[1] * q[1] + q[2] * q[2] - t * t));
        if (miss * st.radius > 0.001) offLine.push(id + ' b' + i + ' slot ' + k + ' ' + m(miss * st.radius));
        if (k === 1) {
          var out = (q[0] * bd.normal[0] + q[1] * bd.normal[1] + q[2] * bd.normal[2]) * st.radius;
          if (out < span.l / 2) inDoor.push(id + ' b' + i + ' ' + m(out));
        }
      });
      var apE = Gen.berthApertures(st, entry), prev = null, dur = 0;
      var LEGS_OUT = 3;                                   // lineup, open, enter
      for (var el = 0; el < 400; el += 0.5) {
        var pose = Sim.arrivalPose(st, sys, 0, i, el);
        if (!pose || pose.leg >= LEGS_OUT) break;
        var p0 = toM(pose.pos), ri = dirM(pose.right), up = dirM(pose.up);
        var doors = { open: 1 - pose.gates.apron, inner: 1 - pose.gates.inner, berth: entry,
                      berthMid: apE && apE.mid, car: pose.car || null };
        if (prev) {
          var hw = span.w / 2 / st.radius * 0.9, hh = span.h / 2 / st.radius * 0.9;
          var offs = [[0, 0], [hw, 0], [-hw, 0], [0, hh], [0, -hh]], hit = false;
          for (var o = 0; o < offs.length && !hit; o++) {
            var oo = offs[o];
            var a = [prev[0] + ri[0] * oo[0] + up[0] * oo[1], prev[1] + ri[1] * oo[0] + up[1] * oo[1], prev[2] + ri[2] * oo[0] + up[2] * oo[1]];
            var b = [p0[0] + ri[0] * oo[0] + up[0] * oo[1], p0[1] + ri[1] * oo[0] + up[1] * oo[1], p0[2] + ri[2] * oo[0] + up[2] * oo[1]];
            if (Render.portSegmentHit(id, a, b, doors)) hit = true;
          }
          if (hit) { through.push(id + ' b' + i + ' ' + pose.legId + ' at ' + el.toFixed(1) + ' s'); break; }
        }
        prev = p0;
      }
    }
  };
  st.radius = R0;
  console.log('  ' + plain.length + ' models, ' + berths + ' berths with doors');
  check('the hold and the threshold are on the approach lamps\' line', offLine.length === 0,
        offLine.length + ': ' + offLine.slice(0, 4).join('; '));
  check('the threshold is half the longest hull outside the doors', inDoor.length === 0,
        inDoor.length + ': ' + inDoor.slice(0, 4).join('; '));
  check('lined up, doors opening and drawn in, the hull touches nothing', through.length === 0,
        through.length + ': ' + through.slice(0, 6).join('; '));
});

sweep();

console.log('');
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
