/* crawlerdecks.test.js — the engineering flat's way through, and its
 * escape trunks you can see (2026-12-11).
 *
 *     node test/crawlerdecks.test.js
 *
 * From Astra's playtest of the Crawler:
 *   - "no way to get through the door - there's an invisible wall here":
 *     reactor control's panel stood its footprint across the reactor door
 *     on her flat (shipdeck.js flatten, BY THE GLASS, NOT IN THE DOOR);
 *   - a prompt said "escape trunk down to engineering flat" and nothing
 *     showed it: no trunk, no rungs, nothing at the top (shipdeck.js
 *     trunkMesh).
 *
 * What it holds:
 *   - on every hull with naval decks or a reactor block, both block
 *     layouts, no reactor-control panel's footprint (a walker's width round
 *     it) reaches into any door's way through;
 *   - on the Crawler's flat a walker goes from the reactor room through
 *     its door into reactor control;
 *   - every escape trunk is drawn: a cage from its lower floor to the floor
 *     above, with a hatch at both ends, in the deck's own mesh.
 */
global.window = global.window || global;
['vec3', 'rng', 'kepler', 'economy', 'generate', 'sim'].forEach(function (m) { require('../src/' + m + '.js'); });
var Combat = require('../src/combat.js');
require('../src/crew.js');
require('../src/hulls.js');
var Walk = require('../src/walk.js');
var SD = require('../src/shipdeck.js');
require('../src/airlock.js');
require('../src/render.js');
var R = global.Render;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function ship(id, over) {
  var h = Combat.HULLS[id];
  var s = { hullId: id, bornId: id + '-1', dryMass: h.dryMass, cargo: {} };
  for (var k in (over || {})) s[k] = over[k];
  return s;
}
var RAD = Walk.RADIUS;

console.log('--- reactor control\'s panel keeps out of the doorways ---');
var panelBad = [], panels = 0, hulls = 0;
Object.keys(Combat.HULLS).forEach(function (id) {
  /* Both reactor-block layouts where she has one; one plan otherwise. */
  ['A', 'B'].forEach(function (v) {
    var p = R.shipInterior(ship(id, { blockVariant: v })).plan;
    if (!p.naval && !p.block) return;
    if (v === 'B' && !p.block) return;
    hulls++;
    var ctls = p.items.filter(function (it) { return it.kind === 'reactorctl' && it.counter; });
    ctls.forEach(function (it) {
      panels++;
      var c = it.counter;
      p.doors.forEach(function (d) {
        if (d.deck !== undefined && it.deck !== undefined && d.deck !== it.deck) return;
        if (d.x0 === undefined || d.z0 === undefined) return;
        /* The strip of the doorway a walker's centre crosses (walk.js
         * standable), against the panel grown by a walker's width. */
        var wx0 = d.axis === 'z' ? d.x0 + RAD : d.x0, wx1 = d.axis === 'z' ? d.x1 - RAD : d.x1;
        var wz0 = d.axis === 'z' ? d.z0 : d.z0 + RAD, wz1 = d.axis === 'z' ? d.z1 : d.z1 - RAD;
        if (wx1 > c[0] - RAD && wx0 < c[2] + RAD && wz1 > c[1] - RAD && wz0 < c[3] + RAD)
          panelBad.push(id + (p.block ? '/' + p.block : '') + ' ' + d.id);
      });
    });
  });
});
check('no reactor-control panel stands in a doorway', !panelBad.length && panels > 0,
      panels + ' panels on ' + hulls + ' plans' + (panelBad.length ? ': ' + panelBad.join(', ') : ''));

(function () {
  var p = R.shipInterior(ship('crawler', { livery: 'syn' })).plan, f = p.decks && p.decks.flat;
  check('the Crawler has an engineering flat', !!f);
  if (!f) return;
  var rx = f.rooms.filter(function (r) { return r.sub === 'reactor'; })[0];
  var ctl = f.rooms.filter(function (r) { return r.sub === 'reactorctl'; })[0];
  var door = f.doors.filter(function (d) { return (d.a === rx.id && d.b === ctl.id) || (d.a === ctl.id && d.b === rx.id); })[0];
  check('a door between her reactor and its control room', !!(rx && ctl && door));
  if (!door) return;
  /* Where Astra stood: the reactor trunk's foot, then straight for the
   * door, the doors worked as main.js works them. */
  var w = Walk.start(f);
  w.x = door.xc; w.z = (rx.z0 + rx.z1) / 2; w.ship = true;
  w.yaw = ctl.z0 > rx.z0 ? 0 : Math.PI;
  for (var i = 0; i < 240; i++) { Walk.step(w, { w: true }, 1 / 30); SD.updateDoors(f, w, 1 / 30, {}); }
  var at = Walk.roomAt(f, w.x, w.z);
  check('on her flat you walk from the reactor through its door into control', at === ctl,
        'ended in ' + (at ? at.id : 'nowhere') + ' at ' + w.x.toFixed(2) + ', ' + w.z.toFixed(2));
})();

console.log('--- one stair to the flat, and it is in nobody\'s way ---');
/* Astra's ruling (2026-12-11): "only one staircase between the
 * engineering tram deck and the engineering flat, and it must not block
 * access to any other part of engineering". Her flat had a pair of them in
 * reactor control, their feet in the strip by the reactor wall where the
 * glass, its panel and both doors are. */
var N = global.NavalDeck;
var pairBad = [];
Object.keys(N.FLATS).forEach(function (h) {
  var L = N.layout(h, {});
  var stairs = L.links.filter(function (l) {
    if (l.type !== 'stair' && l.type !== 'ladder') return false;
    var a = L.rooms.filter(function (r) { return r.id === l.a; })[0], b = L.rooms.filter(function (r) { return r.id === l.b; })[0];
    return a && b && ((a.deck === 'flat') !== (b.deck === 'flat'));
  });
  if (stairs.length !== 1) pairBad.push(h + ' ' + stairs.length);
});
check('exactly one stair between the flat and the deck over it, on every hull with a flat', !pairBad.length,
      Object.keys(N.FLATS).join(', ') + (pairBad.length ? ': ' + pairBad.join(', ') : ''));
/* 2026-12-23: her flat is deck 1 under the cockpit now, on the lift
 * (shipdeck.js STACK, Astra's "three decks, one of which is the reactor
 * room"), and nothing climbs to it: the lift is the way in, and every
 * livery's flat has the lift's landing. Any stair, ladder or trunk put back
 * one day is held to the same rules as before. */
var landBad = [], landings = 0, stacked = !!SD.STACK.crawler;
['civ', 'syn', 'navy'].forEach(function (liv) {
  var p = R.shipInterior(ship('crawler', { livery: liv })).plan;
  if (!p.decks || !p.decks.flat) { landBad.push(liv + ' no flat'); return; }
  if (stacked && !p.decks.flat.doors.some(function (d) { return d.id === 'lift-flat' && d.lift; })) landBad.push(liv + ' no lift landing on the flat');
  p.items.filter(function (it) { return it.kind === 'climb'; }).forEach(function (it) {
    var dp = p.decks[it.deck];
    landings++;
    var here = Walk.roomAt(dp, it.x, it.z);
    var tag = liv + ' ' + it.via + ' ' + it.deck + ' (' + it.x.toFixed(2) + ', ' + it.z.toFixed(2) + ')';
    if (!Walk.standable(dp, it.x, it.z)) landBad.push(tag + ' not standable');
    dp.doors.forEach(function (d) {
      if (d.x0 === undefined || d.arch) return;
      var wx0 = d.axis === 'z' ? d.x0 + RAD : d.x0, wx1 = d.axis === 'z' ? d.x1 - RAD : d.x1;
      var wz0 = d.axis === 'z' ? d.z0 : d.z0 + RAD, wz1 = d.axis === 'z' ? d.z1 : d.z1 - RAD;
      if (it.x > wx0 - RAD && it.x < wx1 + RAD && it.z > wz0 - RAD && it.z < wz1 + RAD) landBad.push(tag + ' in door ' + d.id);
    });
    dp.items.forEach(function (o) {
      if (o === it || o.kind === 'climb') return;
      var c = o.counter;
      if (c && it.x > c[0] - RAD && it.x < c[2] + RAD && it.z > c[1] - RAD && it.z < c[3] + RAD) landBad.push(tag + ' on ' + (o.label || o.kind));
      /* The glass is worked from in front of it: no landing within reach
       * of it in its own room. */
      if (o.kind === 'reactorctl' && it.via !== 'trunk' && Walk.roomAt(dp, o.x, o.z) === here && Math.hypot(o.x - it.x, o.z - it.z) < Walk.REACH)
        landBad.push(tag + ' within reach of the glass');
    });
  });
});
check('no landing of the Crawler\'s stairs, ladders, scuttles or trunks stands in a doorway, on furniture, or at the glass (her flat on the lift)',
      (stacked || landings > 0) && !landBad.length, landings + ' landings' + (landBad.length ? ': ' + landBad.slice(0, 6).join('; ') : ''));
/* Every room of the flat still reached with one stair and the trunks, at
 * sea, at GQ, and at GQ with the tram out (devharness checkDecks). */
var reachBad = [];
Object.keys(N.FLATS).forEach(function (h) {
  ['crawler_civilian', 'crawler_syndicate'].forEach(function (lib) {
    if (h !== 'crawler' && lib !== 'crawler_civilian') return;
    var L = N.layout(h, { libId: lib }), from = L.airlock || L.bridge;
    [['normal', 1], ['zebra', 1], ['normal', 0.3]].forEach(function (c) {
      var seen = N.reachable(L, from, c[0], null, c[1]);
      var miss = L.rooms.filter(function (r) { return r.walk !== false && !seen[r.id]; });
      if (miss.length) reachBad.push(h + (h === 'crawler' ? '/' + lib : '') + ' ' + c[0] + ' ' + c[1] + ': ' + miss.map(function (r) { return r.id; }).join(','));
    });
    /* And with the stair itself cut: the trunks are the way down. */
    var st = L.links.filter(function (l) { return l.type === 'stair' || l.type === 'ladder' || l.type === 'scuttle'; }).map(function (l) { return l.id; });
    var cut = { links: L.links.filter(function (l) { return st.indexOf(l.id) < 0; }) };
    for (var k in L) if (k !== 'links') cut[k] = L[k];
    var seen2 = N.reachable(cut, from, 'normal', null, 1);
    var miss2 = L.rooms.filter(function (r) { return r.walk !== false && !seen2[r.id]; });
    if (miss2.length) reachBad.push(h + ' stair cut: ' + miss2.map(function (r) { return r.id; }).join(','));
  });
});
check('every room of every flat reachable at sea, at GQ, with the tram out, and with the stair cut', !reachBad.length, reachBad.join('; '));

console.log('--- escape trunks are drawn ---');
var trunkBad = [], trunks = 0;
Object.keys(Combat.HULLS).forEach(function (id) {
  var d = R.shipInterior(ship(id));
  var p = d.plan;
  if (!p.naval) return;
  var room = d.meshes && d.meshes.room;
  p.items.filter(function (it) { return it.kind === 'climb' && it.via === 'trunk' && it.up; }).forEach(function (it) {
    trunks++;
    var fy = p.deckY[it.deck], top = p.deckY[it.to];
    /* The trunk on its own: what it spans, and that it reaches both ends. */
    var m = { v: [], f: [], c: [] };
    SD.trunkMesh(m, SD.PALETTES[Object.keys(SD.PALETTES)[0]], it, fy, top - 0.3, top);
    var lo = Infinity, hi = -Infinity, nearLo = false, nearHi = false, hw = SD.TRUNK_HW + 0.2;
    m.v.forEach(function (v) {
      lo = Math.min(lo, v[1]); hi = Math.max(hi, v[1]);
      if (Math.abs(v[0] - it.x) < hw && Math.abs(v[2] - it.z) < hw && v[1] < fy + 0.1) nearLo = true;
      if (Math.abs(v[0] - it.tx) < hw && Math.abs(v[2] - it.tz) < hw && v[1] > top + 0.1) nearHi = true;
    });
    if (!(lo <= fy + 1e-6 && hi >= top - 1e-6)) trunkBad.push(id + ' ' + it.link + ' spans ' + lo.toFixed(2) + '..' + hi.toFixed(2));
    if (!nearLo || !nearHi) trunkBad.push(id + ' ' + it.link + (nearLo ? '' : ' no foot') + (nearHi ? '' : ' no hatch at the top'));
    /* And it is in her deck's own mesh: a vertex at its upper hatch. */
    var inRoom = room && room.v.some(function (v) {
      return Math.abs(v[0] - it.tx) < hw && Math.abs(v[2] - it.tz) < hw && v[1] > top + 0.1 && v[1] < top + 1.2;
    });
    if (!inRoom) trunkBad.push(id + ' ' + it.link + ' not in the deck mesh');
  });
});
check('every escape trunk is a cage from its floor to the floor above, a hatch at each end, in the deck mesh',
      trunks > 0 && !trunkBad.length, trunks + ' trunks' + (trunkBad.length ? ': ' + trunkBad.slice(0, 6).join('; ') : ''));

console.log('--- the tram runs clear of the lift\'s well (2026-12-16) ---');
/* The Crawler's tram car, 2.6 m wide down the centreline, ran 0.29 m
 * through her lift's well (shipdeck.js TRAM_X); Astra chose to move the
 * tramway to starboard. On every hull with a tram, as built:
 *   - at no point of its run does the car stand in a lift's well;
 *   - its gates are centred on the tramway it runs in, and inside it, at
 *     the platforms' edges;
 *   - each platform's end wall opens exactly onto the tramway;
 *   - the control and the sign at each platform say where it goes (the
 *     forward one aft to engineering, the aft one forward), and standing at
 *     the edge facing the tramway, that control is the one under your hand;
 *   - you step off where you can stand. */
(function () {
  var inWell = [], gateBad = [], mouthBad = [], wordBad = [], handBad = [], offBad = [], hulls = [];
  Object.keys(Combat.HULLS).forEach(function (id) {
    var d = R.shipInterior(ship(id)), p = d && d.plan, t = p && p.tram;
    if (!t || !d.meshes.tram) return;
    hulls.push(id);
    var tx = t.x || 0, rp = p.ramp, dk = t.deck || 'junction';
    var bx = [Infinity, -Infinity, Infinity, -Infinity];
    d.meshes.tram.v.forEach(function (v) { bx[0] = Math.min(bx[0], v[0]); bx[1] = Math.max(bx[1], v[0]); bx[2] = Math.min(bx[2], v[2]); bx[3] = Math.max(bx[3], v[2]); });
    if (rp && rp.mode === 'lift') {
      var zs = Math.min(rp.foot, rp.hinge), ze = Math.max(rp.foot, rp.hinge);
      for (var z = Math.min(t.a, t.b); z <= Math.max(t.a, t.b); z += 0.1) {
        if (z + bx[3] > zs && z + bx[2] < ze && tx + bx[0] < rp.x1 && tx + bx[1] > rp.x0) { inWell.push(id + ' at z ' + z.toFixed(1)); break; }
      }
    }
    var isWay = function (q) { return q.kind === 'tramway' || q.sub === 'tramway'; };
    var isPlat = function (q) { return q.kind === 'platform' || q.sub === 'platform'; };
    var way = p.rooms.filter(function (q) { return isWay(q) && (q.deck || dk) === dk; })[0];
    (p.gates || []).filter(function (g) { return g.gate === 'tram'; }).forEach(function (g) {
      if (Math.abs(g.xc - tx) > 1e-6 || (way && (g.x0 < way.x0 - 1e-6 || g.x1 > way.x1 + 1e-6))) gateBad.push(id + ' ' + g.id);
    });
    /* The platforms at each end of the tramway, either layout's: the naval
     * decks walled every room shut but for doors, and the tramway has none,
     * so both its ends were blank walls until 2026-12-16. */
    var plats = way ? p.rooms.filter(function (q) {
      return isPlat(q) && (q.deck || dk) === dk && (Math.abs(q.z0 - way.z1) < 0.5 || Math.abs(q.z1 - way.z0) < 0.5);
    }) : [];
    var pa = plats.filter(function (q) { return Math.abs(q.z0 - way.z1) < 0.5; })[0], pb = plats.filter(function (q) { return Math.abs(q.z1 - way.z0) < 0.5; })[0];
    if (way && (!pa || !pb)) mouthBad.push(id + ' a tramway end with no platform');
    if (way && pa && pb) {
      if (Math.abs(way.x0 - (tx - SD.TRAM_HW)) > 0.01 || Math.abs(way.x1 - (tx + SD.TRAM_HW)) > 0.01) mouthBad.push(id + ' tramway not on its line');
      if (way.x0 < pa.x0 - 1e-6 || way.x1 > pa.x1 + 1e-6 || way.x0 < pb.x0 - 1e-6 || way.x1 > pb.x1 + 1e-6) mouthBad.push(id + ' tramway wider than its platforms');
      /* The end walls' faces at each mouth, the platform's and the
       * tramway's own: none of them in the opening. */
      var room = d.meshes.room;
      [pa.z0, way.z1, pb.z1, way.z0].forEach(function (zm) {
        room.f.forEach(function (f, i) {
          var vs = f.map(function (k) { return room.v[k]; });
          if (!vs.every(function (v) { return Math.abs(v[2] - zm) < 1e-4; })) return;
          /* Standing up off the floor: a wall, not a floor's edge. */
          if (Math.max.apply(null, vs.map(function (v) { return v[1]; })) > p.deckY[dk] + 1.0) {
            var xs = vs.map(function (v) { return v[0]; }), lo = Math.min.apply(null, xs), hi = Math.max.apply(null, xs);
            if (hi > way.x0 + 0.01 && lo < way.x1 - 0.01 && hi - lo > 0.2) mouthBad.push(id + ' a wall across the mouth at z ' + zm.toFixed(2) + ' x ' + lo.toFixed(2) + '..' + hi.toFixed(2));
          }
        });
      });
    }
    var deckPlan = p.decks ? p.decks[dk] : p;
    p.items.filter(function (it) { return it.kind === 'tram' && (it.deck || dk) === dk; }).forEach(function (it) {
      var fwdEnd = it.z > (t.a + t.b) / 2;
      if (fwdEnd !== (it.to === 'b') || !(fwdEnd ? /aft/i : /forward/i).test(it.label)) wordBad.push(id + ' "' + it.label + '"');
      var w = { plan: deckPlan, x: it.x, z: it.z + (fwdEnd ? 0.6 : -0.6), yaw: fwdEnd ? Math.PI : 0 };
      var n = Walk.facing(w);
      if (!Walk.standable(deckPlan, w.x, w.z) || n !== it) handBad.push(id + ' at the ' + (fwdEnd ? 'forward' : 'aft') + ' platform: ' + (n ? n.label : 'nothing'));
    });
    (p.cues || []).filter(function (c) { return c.kind === 'tram'; }).forEach(function (c) {
      if (Math.abs(c.x - tx) > 1e-6 || !(c.end === 'a' ? /aft/i : /forward/i).test(c.sign)) wordBad.push(id + ' sign ' + c.end + ' "' + c.sign + '"');
      /* And the sign says what the platform's control says (the naval aft
       * sign promised a lift its control did not). */
      var ctl = p.items.filter(function (it) { return it.kind === 'tram' && (it.deck || dk) === dk && (it.to === 'b') === (c.end === 'a'); })[0];
      var said = ctl && String(ctl.label).replace(/^\s*tram\s*[—-]+\s*/i, '').toLowerCase();
      var shown = String(c.sign).replace(/^\s*tram\s*[—-]+\s*/i, '').toLowerCase();
      if (!ctl || shown !== said) wordBad.push(id + ' sign ' + c.end + ' "' + c.sign + '" vs control "' + (ctl && ctl.label) + '"');
    });
    if (!Walk.standable(deckPlan, tx, t.offA) || !Walk.standable(deckPlan, tx, t.offB)) offBad.push(id);
  });
  /* Not the Crawler's since 2026-12-23: nothing of hers is far enough aft
   * to ride to (shipdeck.js STACK). */
  check('there are trams to look at', hulls.length > 0 && (SD.STACK.crawler ? hulls.indexOf('crawler') < 0 : hulls.indexOf('crawler') >= 0), hulls.join(', '));
  check('at no point of its run is a tram car in a lift\'s well', !inWell.length, inWell.join('; '));
  check('every tram gate is centred on its tramway and inside it', !gateBad.length, gateBad.join('; '));
  check('each platform\'s end wall opens exactly onto the tramway', !mouthBad.length, mouthBad.slice(0, 6).join('; '));
  check('every tram control and sign says where it goes', !wordBad.length, wordBad.join('; '));
  check('at each platform\'s edge, facing the tramway, its control is under your hand', !handBad.length, handBad.join('; '));
  check('you step off the tram where you can stand', !offBad.length, offBad.join(', '));
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
