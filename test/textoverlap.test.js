/* textoverlap.test.js - no text is drawn over other text (2026-12-20).
 *
 *     node test/textoverlap.test.js
 *
 * Astra, with a picture of the ordnance page, its "No rock torpedoes
 * aboard." lines printed through the four lines of notes under them:
 * "text should never clip over itself. It should always sit in a frame
 * with a scroll bar if there's not enough space for all characters to be
 * readable without overlapping."
 *
 * So the rule is held for every page at once, not for the one she found.
 * headless-boot.js keeps each fillText as a rectangle (H.boxes): where it
 * landed after the page's own transforms and clips, less whatever was
 * painted over it afterwards. Every function-key page, every tab of the
 * ship's page, docked and flying, at three window sizes, is drawn and its
 * rectangles compared pair by pair. Two overlap when they share more than
 * 2 px across and more than a quarter of the smaller type's height - lines
 * set a little tighter than their type are not a fault, lines printed
 * through each other are. The same string twice within 3 px is one label
 * drawn twice (a glow), not two.
 *
 * Only what Screens.draw draws is held here; the labels in the 3D view
 * are placed by the camera and are another rule's business.
 */
'use strict';
var H = require('./headless-boot.js');
var G = H.G, Sc = global.Screens;
var pass = 0, fail = 0;
function ok(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}
H.boxes = true;
var draw0 = Sc.draw;
Sc.draw = function () { H.zone = 'screen'; try { return draw0.apply(this, arguments); } finally { H.zone = null; } };
H.start(); G.tutorial = null;
for (var i = 0; i < 8; i++) H.frame(200);

function overlaps() {
  var bs = (H.textBoxes || []).filter(function (b) { return b.zone === 'screen'; }), out = [];
  for (var i = 0; i < bs.length; i++) for (var j = i + 1; j < bs.length; j++) {
    var a = bs[i], b = bs[j];
    var ow = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), oh = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
    if (ow <= 2 || oh <= 0.25 * Math.min(a.px, b.px)) continue;
    if (a.s === b.s && Math.abs(a.x0 - b.x0) < 3 && Math.abs(a.y0 - b.y0) < 3) continue;
    out.push('"' + a.s.slice(0, 34) + '" over "' + b.s.slice(0, 34) + '" (' + Math.round(ow) + 'x' + Math.round(oh) + ' px)');
  }
  return { n: bs.length, hits: out };
}
var cv = global.document.getElementById('canvas');
function size(w, h) {
  cv.width = w; cv.height = h; global.innerWidth = w; global.innerHeight = h;
  (H.listeners.resize || []).forEach(function (f) { f({}); });
  H.frame(16);
}
var pages = 0, drawn = 0;
function page(tag) {
  for (var q = 0; q < 4; q++) H.frame(200);
  var o = overlaps();
  pages++; drawn += o.n;
  ok(tag + ': no text over text', o.n > 0 && o.hits.length === 0, o.n + ' pieces' + (o.hits.length ? ', ' + o.hits.length + ' overlapping: ' + o.hits.slice(0, 2).join('; ') : ''));
}

/* The recorder itself, on two lines it must tell apart. */
(function () {
  var c = cv.getContext('2d');
  H.textBoxes = []; H.zone = 'screen';
  c.save(); c.font = 'bold 12px ui-monospace, monospace';
  c.fillText('first line of two', 20, 100); c.fillText('second line, 18 px down', 20, 118);
  var apart = overlaps().hits.length;
  c.fillText('printed through the second', 20, 124);
  var through = overlaps().hits.length;
  c.fillStyle = '#000000'; c.fillRect(0, 80, 600, 80);
  var wiped = overlaps().n;
  c.restore(); H.zone = null;
  ok('the recorder: lines 18 px apart in 12 px type are apart', apart === 0);
  ok('the recorder: a line 6 px under another is through it', through === 1);
  ok('the recorder: paint over text takes it away', wiped === 0);
})();

/* The frame itself: eight lines in a box that holds three. */
(function () {
  var c = cv.getContext('2d'), items = [];
  for (var k = 1; k <= 8; k++) items.push({ s: 'line number ' + k + ' of eight', font: 'bold 11px ui-monospace, monospace', lh: 15 });
  function drawIt(h) {
    H.textBoxes = []; H.zone = 'screen';
    Sc.draw(c, 800, 600, 'none');           // a new frame: last frame's wheel regions go
    H.zone = 'screen';
    var foot = Sc.textFrame(c, 'test-frame', 40, 200, 300, h, items);
    H.zone = null;
    return { foot: foot, boxes: H.textBoxes.filter(function (b) { return /line number/.test(b.s); }) };
  }
  var roomy = drawIt(200);
  ok('a frame with room draws every line and takes no wheel', roomy.boxes.length === 8 && !Sc.wheelAt(60, 210, 1), roomy.boxes.length + ' lines');
  var tight = drawIt(45);
  var inside = tight.boxes.every(function (b) { return b.y0 >= 200 - 0.5 && b.y1 <= 245 + 0.5 && b.x1 <= 340 - 8; });
  ok('a frame too short keeps every drawn line inside itself, clear of its bar', tight.boxes.length >= 3 && tight.boxes.length < 8 && inside, tight.boxes.length + ' lines showing');
  ok('and reports its own foot, not the text\'s', tight.foot === 245, 'foot ' + tight.foot);
  var first = tight.boxes[0].s;
  ok('the wheel over it is taken', Sc.wheelAt(60, 210, 1) === true);
  var after = drawIt(45);
  ok('and turns the text', after.boxes.length && after.boxes[0].s !== first, '"' + first + '" then "' + (after.boxes[0] || {}).s + '"');
  for (var q = 0; q < 20; q++) { Sc.wheelAt(60, 210, 1); drawIt(45); }
  var end = drawIt(45);
  ok('it stops at the last line', /8 of eight/.test(end.boxes[end.boxes.length - 1].s) && end.boxes[end.boxes.length - 1].y1 <= 245.5);
  var cut = Sc.fitText(c, 'a label a good deal longer than the room it has', 120);
  c.font = 'bold 11px ui-monospace, monospace';
  ok('fitText cuts to the width and says so', c.measureText(cut).width <= 120 && /…$/.test(cut), '"' + cut + '"');
  ok('fitText leaves a line that fits alone', Sc.fitText(c, 'short', 120) === 'short');
})();

/* THE FLEET TAB WITH SHIPS ON IT (2026-12-23, wing.js). Bare, the tab is
 * two lines and proves nothing. Here it carries what it can carry: a ship
 * that is following (so the chosen row has her report and its action), one
 * at another star (the long "cannot follow" reason), and a big one, with
 * the FORMATIONS frame beside the list. Every size below walks it, docked
 * and flying; the narrow case, where the frame goes under the list, has
 * its own page after them. */
var WT = require('./wing-helpers.js');
var wKes = WT.park('talon', 'Kestrel'), wFar = WT.park('mule', 'Farthing of the Long Reach'), wLev = WT.park('leviathan', 'Leviathan');
wFar.star = 'another-star'; wFar.starName = 'Corvane';
global.Wing.follow(G, wKes, G.sys, G.t);
G.fleetSel = 1;

var SIZES = [[1600, 900], [1280, 720], [1100, 640]];
var TABS = ['status', 'guns', 'ordnance', 'panels', 'notes', 'survey', 'fleet', 'decks'];
var YARD = ['fit', 'buy', 'hull', 'crew', 'fleet', 'works'];
['docked', 'flying'].forEach(function (state) {
  if (state === 'flying') { G.ship.docked = null; G.ship.dockOffset = null; H.frame(16); }
  SIZES.forEach(function (dim) {
    size(dim[0], dim[1]);
    for (var n = 3; n <= 10; n++) {
      H.key('F' + n);
      var tag = state + ' ' + dim[0] + 'x' + dim[1] + ' F' + n;
      if (G.panel === 4) TABS.forEach(function (tab) {
        G.shipTab = tab;
        /* In a berth the status tab is the yard as well, and the yard has
         * tabs of its own. */
        if (tab === 'status' && state === 'docked') YARD.forEach(function (yt) { G.yardTab = yt; page(tag + ' ' + tab + ' yard-' + yt); });
        else page(tag + ' ' + tab);
        /* Writing in the notes puts three more buttons and a longer line of
         * keys on the page (2026-12-25). */
        if (tab === 'notes') {
          G.notes = 'one line\n\nand another'; Sc.beginNotes();
          Sc.editKey({ key: 'a', ctrlKey: true });
          page(tag + ' notes, writing');
          Sc.stopNotes(); G.notes = '';
        }
      });
      else page(tag);
    }
    /* The chart's readout is longer than the panel at every one of these
     * sizes for a star with worlds: it must be a frame that takes the wheel. */
    H.key('F6'); for (var g = 0; g < 3; g++) H.frame(200);
    var cp = Sc.chartPlot();
    if (cp) ok(state + ' ' + dim[0] + 'x' + dim[1] + ' F6: the wheel over the readout scrolls it, and over the plot does not',
               Sc.wheelAt(cp.x0 + cp.size + 120, cp.y0 + cp.size / 2, 1) === true && Sc.wheelAt(cp.cx, cp.cy, 1) === false);
    /* The two pages that are off the function keys (Shift+F2, the scanner). */
    [10, 11].forEach(function (idx) { G.panel = idx; page(state + ' ' + dim[0] + 'x' + dim[1] + ' page ' + idx); });
    /* THE JUMP PAGE WITH ITS LONGEST LINE (2026-12-21, the shield brake):
     * a course plotted, a shield fitted and four shield pips, so the
     * seventh row reads "8 s, costs 20 shield, rings 24 s". */
    if (state === 'flying') {
      var Cb = global.Combat, sh = G.ship;
      if (!sh.shield) Cb.fitItem(sh, 'shield', 'internal0');
      sh.shieldHp = Cb.MODULES.shield.cap; sh.shieldRing = 0;
      sh.pips = { wep: 2, eng: 1, shd: 4, sys: 1 };
      H.key('F6'); H.frame(200); H.key('F8'); H.frame(200);
      ok(state + ' ' + dim[0] + 'x' + dim[1] + ' F8 shows the shield brake at its longest',
         (H.texts || []).indexOf('8 s, costs 20 shield, rings 24 s') >= 0, (H.texts || []).filter(function (t) { return /shield|costs/.test(t); }).join(' | '));
      page(state + ' ' + dim[0] + 'x' + dim[1] + ' F8 with the shield brake quoted');
    }
  });
});
/* THE SURVEY POWER BOOST ON THE SCANNER (2027-01-01). The pages above draw
 * the scanner with nothing fitted and no world on it, which is two lines.
 * Here it carries what it can carry: a scanner and a magnetometer fitted,
 * switched on and spun up, the boost at ALL (its longest label, megawatts
 * sent of megawatts spare and the chance), and a world locked, so the map
 * page and the cutaway page both draw their bottom rows. Walked from the
 * window the game opens in (1440 x 900) down to 760 x 640, which is
 * narrower than the shell allows (900) and is the house's narrow case. At
 * each: no text over text, the boost's words are on the page, and its
 * button lies on no other button (as sweepkey.test.js asks of the sweep).
 * And the same with the switch off, where the label gives the reason. */
(function () {
  var Cb = global.Combat, sh = G.ship, fit0 = JSON.stringify(sh.fit), nav0 = G.navTarget, mk0 = global.document.createElement;
  var util = Object.keys(sh.fit).filter(function (k) { return /^utility/.test(k); });
  sh.fit[util[0]] = 'surveyscan'; if (util[1]) sh.fit[util[1]] = 'magnetometer';
  global.Sim.refreshShip(sh);
  var world = G.sys.bodies.filter(function (b) { return b.kind === 'planet'; })[0];
  G.navTarget = { kind: 'body', id: world.id };
  /* The map page paints into a canvas of its own (sweepkey.test.js has the
   * same stand-in and says why). */
  global.document.createElement = function () {
    function pixels(w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; }
    var c2 = new Proxy({}, {
      get: function (t, k) {
        if (k in t) return t[k];
        if (k === 'createImageData') return pixels;
        if (k === 'getImageData') return function (x, y, w, h) { return pixels(w, h); };
        if (k === 'measureText') return function (str) { return { width: String(str).length * 6.2 }; };
        return function () {};
      },
      set: function (t, k, v) { t[k] = v; return true; }
    });
    return { width: 1, height: 1, style: {}, getContext: function () { return c2; }, addEventListener: function () {} };
  };
  function boostButton() { return (G.hotspots || []).filter(function (h) { return /^BOOST/.test(h.hint || ''); })[0] || null; }
  function lies(a, b) { return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h; }
  function scannerAt(d, layer, tag, want) {
    size(d[0], d[1]);
    H.key('F3', true); H.key(layer); H.frame(16);
    /* A page is most of a second of flying: keep the instruments up. */
    page(tag);
    var b = boostButton(), label = (H.texts || []).filter(function (t) { return /^BOOST/.test(t); })[0] || '';
    var hit = !b ? ['no button'] : (G.hotspots || []).filter(function (h) {
      return h !== b && h.w < 400 && h.h < 60 && lies(b, h);
    }).map(function (h) { return String(h.hint); });
    ok(tag + ': the boost says ' + want.source.replace(/\\/g, ''), want.test(label), label);
    ok(tag + ': its button is on the screen and on no other button', !!b && !hit.length && b.x >= 0 && b.x + b.w <= d[0] && b.y > 0,
       b ? Math.round(b.x) + ',' + Math.round(b.y) + (hit.length ? '  lies on ' + hit.join(' | ') : '') : '');
    H.key('Escape'); H.frame(16);
  }
  var DIMS = [[1440, 900], [1280, 720], [1100, 640], [900, 640], [760, 640]];
  Cb.setSurvey(sh, true); Cb.spinSurvey(sh, Cb.SURVEY_SPIN_S + 1);
  var set = Cb.setSurveyBoost(sh, 2);
  ok('(the boost is at ALL, and sending)', set.ok && Cb.surveyBoost(sh).sent > 0, set.why);
  DIMS.forEach(function (d) {
    scannerAt(d, 'r', d.join('x') + ' scanner map, boost at ALL', /MW sent of [\d.]+ spare · \d+%/);
    scannerAt(d, 'g', d.join('x') + ' scanner cutaway, boost at ALL', /MW sent of [\d.]+ spare · \d+%/);
  });
  /* The SURVEY tab on F5 hosts the same screen under its own header. */
  [[1440, 900], [760, 640]].forEach(function (d) {
    size(d[0], d[1]); G.panel = 4; G.shipTab = 'survey';
    page(d.join('x') + ' F5 survey tab, boost at ALL');
    ok(d.join('x') + ' F5 survey tab carries the boost', !!boostButton());
    /* (At 760 the status list's own column cuts the row short, as it
     * does every long value; the figure is asked for where it fits.) */
    if (d[0] >= 1440) ok(d.join('x') + ' F5 status row says how much of the reactor is the boost', (function () {
      G.shipTab = 'status'; H.frame(16);
      return (H.texts || []).some(function (t) { return /MW \([\d.]+ boost\)$/.test(t); });
    })());
    G.panel = 0; H.frame(16);
  });
  Cb.setSurvey(sh, false);
  [[1440, 900], [760, 640]].forEach(function (d) {
    scannerAt(d, 'r', d.join('x') + ' scanner map, boost set and the switch off', /survey off, [\d.]+ MW spare/);
  });
  Cb.setSurveyBoost(sh, 0);
  scannerAt([1440, 900], 'r', '1440x900 scanner map, boost OFF', /BOOST OFF  ·  [\d.]+ MW spare  ·  Shift\+B/);
  /* Shift+B is its key on this screen, and B alone is still the layer. */
  size(1440, 900); H.key('F3', true); H.frame(16);
  H.key('b', true); H.keyup('b'); H.frame(16);
  ok('Shift+B on the scanner steps the boost', Cb.boostLevel(sh) === 1, 'level ' + Cb.boostLevel(sh));
  H.key('b'); H.keyup('b'); H.frame(16);
  ok('and B alone does not', Cb.boostLevel(sh) === 1);
  H.key('Escape'); H.frame(16);
  Cb.setSurveyBoost(sh, 0);
  sh.fit = JSON.parse(fit0); global.Sim.refreshShip(sh);
  G.navTarget = nav0; global.document.createElement = mk0;
  size(1280, 720);
})();
/* THE FLEET TAB IN A NARROW WINDOW: under 760 px of panel the FORMATIONS
 * frame goes below the list, and the list gives up the room for it. */
(function () {
  function box(re) { return (H.textBoxes || []).filter(function (b) { return b.zone === 'screen' && re.test(b.s); })[0]; }
  /* In a small ship the tab is the fleet desk (fleetdesk.js), with Follow
   * me, Hold and the formations on its list of orders (2026-12-25). */
  size(1280, 720); G.panel = 4; G.shipTab = 'fleet';
  if (global.Screens.fleetAtHand()) {
    global.FleetDesk.ui(G).col = 'orders';
    page('1280x720 fleet tab at the console, her orders');
    ok('at the console: Follow me is an order on the desk', !!box(/^(FOLLOW ME|HOLD)$/));
    size(760, 640); G.panel = 4; G.shipTab = 'fleet';
    page('760x640 fleet tab at the console, her orders');
  }
  /* The tab with the FORMATIONS frame is a big ship's, from her seat. */
  var hull0 = G.ship.hullId; G.ship.hullId = 'longhaul';
  size(1280, 720); G.panel = 4; G.shipTab = 'fleet'; G.fleetSel = 1;
  page('1280x720 fleet tab with three ships');
  var rowW = box(/^›$/), frW = box(/^FORMATIONS/);
  ok('wide: the frame stands beside the list', !!rowW && !!frW && frW.x0 > rowW.x0 + 300, frW && Math.round(frW.x0) + ' px');
  ok('wide: the chosen ship says why she cannot follow', !!box(/cannot follow: /));
  size(760, 640); G.panel = 4; G.shipTab = 'fleet'; G.fleetSel = 1;
  page('760x640 fleet tab with three ships');
  var rowN = box(/^›$/), frN = box(/^FORMATIONS/), lastRow = (H.textBoxes || []).filter(function (b) {
    return b.zone === 'screen' && /LEVIATHAN|KESTREL|FARTHING/.test(b.s);
  }).sort(function (a, b) { return b.y0 - a.y0; })[0];
  ok('narrow: the frame is under the list', !!rowN && !!frN && Math.abs(frN.x0 - rowN.x0) < 40 && frN.y0 > lastRow.y1,
     frN && Math.round(frN.y0) + ' under ' + Math.round(lastRow.y1));
  G.fleetSel = 0;
  page('760x640 fleet tab, the following ship chosen');
  ok('narrow: her action line is drawn', !!box(/BACKSPACE\s+Hold/));
  G.ship.hullId = hull0;
})();
/* THE FLEET TAB WITH A SHIP STANDING CLEAR (2026-12-28, Follow me stage
 * 2). Her reason is the longest thing the tab has to say of a ship, and
 * it is wrapped, so her row is a line taller. In the pages above Kestrel
 * was told to follow while you were docked, so she is on her clamp and
 * the tab never reaches the words of a ship that is flying: a fight
 * written onto her record there would draw nothing. These pages fly. She
 * is lifted as a loaded save lifts a ship that was on your wing, a
 * hostile ship with a long name is put 15 km ahead and made the ship that
 * last hit you, and its guns are made to out-gun hers. This test passes
 * on clipped text, so each page first checks the whole reason was drawn. */
(function () {
  var Cb = global.Combat, Vv = global.V, WF = global.WingFight, s = G.ship;
  var full = 'standing clear: out-gunned by the Navy cutter Indomitable of Orysh';
  G.ship.docked = null; G.ship.dockOffset = null; G.panel = 0; H.frame(16);
  wKes.fit = { hardpoint0: 'phpulse' };
  wKes.follow = { t0: G.t, live: true }; delete wKes.orbit;
  for (var k = 0; k < 10 && !(global.Wing.specOf(G.sys, wKes) && global.Wing.specOf(G.sys, wKes).live); k++) H.frame(16);
  ok('(Kestrel is flying on your wing)', !!global.Wing.specOf(G.sys, wKes));
  var big = { id: 'page-big', kind: 'pirate', faction: 'outlaw', cls: 'pirate', name: 'Navy cutter Indomitable of Orysh',
              className: 'Navy cutter', color: '#f55', size: 0.05, accel: 0.03, mode: 'attack', modeSince: 0, rail: { type: 'lifted' },
              hostileToPlayer: true,
              live: { pos: Vv.addScaled(s.pos, s.fwd, 15), vel: Vv.clone(s.vel), fwd: Vv.clone(s.fwd), up: Vv.clone(s.up), right: Vv.clone(s.right) } };
  big.live.spec = big; big.live.kind = 'pirate'; big.live.id = big.id; big.live.name = big.name; big.live.cls = 'pirate';
  big.live.className = big.className; big.live.size = big.size; big.live.color = big.color; big.live.faction = 'outlaw';
  Cb.npcHull(big);
  G.sys.patrols.push(big); G.sys._ships = null;
  /* Before each page: the attacker back where it was put (a page is most
   * of a second of flying), still the ship that last hit you, your hull
   * whole. */
  function again() {
    if (big.live) { big.live.pos = Vv.addScaled(G.ship.pos, G.ship.fwd, 15); big.live.vel = Vv.clone(G.ship.vel); }
    big.hostileToPlayer = true;
    G.hitBy = { id: big.id, star: G.here.id, t: G.t };
    G.ship.hullHp = G.ship.hullMax;
  }
  var arm0 = Cb.npcArmament, hull0 = G.ship.hullId;
  Cb.npcArmament = function (sp, y, z) { var r = arm0(sp, y, z); if (sp === big) r.dps = Cb.weaponDps(wKes) * 1.3; return r; };
  try {
    [[1280, 720], [760, 640]].forEach(function (d) {
      ['at the console', 'from her seat'].forEach(function (form) {
        G.ship.hullId = form === 'from her seat' ? 'longhaul' : hull0;
        again();
        size(d[0], d[1]); G.panel = 4; G.shipTab = 'fleet'; G.fleetSel = 0;
        if (global.Screens.fleetAtHand()) { global.FleetDesk.pick(G, wKes.id); global.FleetDesk.ui(G).col = 'ships'; }
        again(); H.frame(16);
        ok(d.join('x') + ' ' + form + ': it is that form of the tab', global.Screens.fleetAtHand() === (form === 'at the console'));
        ok(d.join('x') + ' ' + form + ': the reason is drawn in full', (H.texts || []).join(' ').replace(/\s+/g, ' ').indexOf(full) >= 0,
           (H.texts || []).filter(function (t) { return /standing clear|Orysh/.test(t); }).join(' / '));
        ok(d.join('x') + ' ' + form + ': and none of it is cut with an ellipsis', !(H.texts || []).some(function (t) { return /standing clear.*…$/.test(t); }));
        again();
        page(d.join('x') + ' fleet tab ' + form + ', a ship standing clear');
        ok(d.join('x') + ' ' + form + ': (she was still standing clear when the page was judged)', !!(wKes.follow && wKes.follow.fight && wKes.follow.fight.state === 'clear') && !!WF);
      });
    });
  } finally {
    Cb.npcArmament = arm0;
    G.sys.patrols = G.sys.patrols.filter(function (q) { return q !== big; }); G.sys._ships = null;
    G.hitBy = null; G.ship.hullId = hull0;
  }
})();
/* THE POD OF A LOST SHIP, ON THE COMMS PAGE (2026-12-28, Follow me stage
 * 2). Its channel says who is aboard and when the tender is due, or that
 * none will come and why, on the line under its name, which was one
 * unwrapped line and is now wrapped (screens.js). The longest it can say
 * is the no-tender wording, so the pod here is cast with every port dark.
 * You are flying, from the section above. Each page first checks the
 * whole wording was drawn, since this test passes on clipped text. */
(function () {
  var Pod = global.ShipPod, Vv = global.V, s = G.ship;
  var rec = WT.park('talon', 'Indomitable of Orysh', [global.Crew.make('Pod Pilot', 'pilot', 3), global.Crew.make('Pod Gunner', 'gunner', 3)], wKes.port);
  rec.id += '|pod-page'; rec.passengers = 11;
  var dark0 = (G.sys.ports || []).map(function (p) { return p.dark; });
  (G.sys.ports || []).forEach(function (p) { p.dark = true; });
  var pod = Pod.cast(G, G.sys, rec, { pos: Vv.addScaled(s.pos, s.fwd, 1.5), vel: Vv.clone(s.vel) }, null, G.t, { say: function () {} });
  (G.sys.ports || []).forEach(function (p, k) { p.dark = dark0[k]; });
  var full = pod && Pod.rowWords(pod, G.t);
  ok('(a pod with nobody coming for it)', full === '13 aboard  \u00b7  no tender: no port in this system', full);
  try {
    [[1280, 720], [760, 640]].forEach(function (d) {
      size(d[0], d[1]); G.panel = 0; H.frame(16); H.key('F4'); H.frame(16);
      var list = Sc.commsContacts(), at = -1;
      list.forEach(function (c, k) { if (c.obj && c.obj.spec && c.obj.spec.pod) at = k; });
      G.commsSel = at; H.frame(16);
      var all = (H.texts || []).join(' ').replace(/\s+/g, ' ');
      ok(d.join('x') + ': the pod is on the comms list and its channel is open', at >= 0 && /CHANNEL \u2014 Indomitable of Orysh pod/.test(all));
      ok(d.join('x') + ': who is aboard and why no tender, drawn in full', all.indexOf(full.replace(/\s+/g, ' ')) >= 0,
         (H.texts || []).filter(function (t) { return /aboard|tender/.test(t); }).join(' / '));
      ok(d.join('x') + ': none of it cut with an ellipsis', !(H.texts || []).some(function (t) { return /(aboard|tender|system).*\u2026$/.test(t) && /Escape pod|no tender/.test(t); }));
      ok(d.join('x') + ': its one row is to raise it, not to rob it', (H.texts || []).some(function (t) { return /Raise the pod/.test(t); }) &&
         !(H.texts || []).some(function (t) { return /cargo|board her|stand to/i.test(t) && !/aboard/.test(t); }));
      page(d.join('x') + ' comms, the pod of a lost ship');
    });
  } finally {
    Pod.remove(G, pod); global.Fleet.remove(G, rec.id); G.panel = 0;
  }
})();
/* THE FTL LINK BUOY, ON THE COMMS PAGE (2026-12-29, link buoy stage 1).
 * Every claimed system has one, and it has a row of its own on the comms
 * list, named for the star, whose line says whether it is lit, dark (and
 * the day its tender is due: the longest of the three) or destroyed. Each
 * is drawn at both sizes, and the sentence has to be there whole. The
 * DESTROYED state is set by hand: nothing in play writes it until stage 5
 * gives a buoy a hull, and the legacy mark the RELAY strip already reads
 * (G.relaysGone) is the only door to it. The buoy has one option, which
 * says there is no desk, and none of a stranger's hull. */
(function () {
  var Cs = global.Comsats, DAY = 86400, t0 = G.t, gone0 = G.relaysGone, ml = null;
  for (var j = 0; j < 60 && !ml; j++) ml = Cs.lapse(G.here.id, Cs.UPLINK, j);
  try {
    [[ml.from - DAY, 'FTL link buoy  \u00b7  LIT', 'lit'], [ml.from + DAY, 'FTL link buoy  \u00b7  DARK - on reserve, no desk; tender due day 565', 'dark'],
     [ml.from - DAY, 'FTL link buoy  \u00b7  DESTROYED', 'destroyed']].forEach(function (c) {
      G.t = c[0]; var want = c[1], state = c[2];
      /* Nothing in play writes this until stage 5: the legacy mark is set by hand. */
      if (state === 'destroyed') { G.relaysGone = {}; G.relaysGone[G.here.id] = true; } else G.relaysGone = gone0;
      [[1280, 720], [760, 640]].forEach(function (d) {
        var sz = d.join('x');
        size(d[0], d[1]); G.panel = 0; H.frame(16); H.key('F4'); H.frame(16);
        var list = Sc.commsContacts(), at = -1;
        list.forEach(function (k, n) { if (k.kind === 'buoy') at = n; });
        G.commsSel = at; H.frame(16);
        var all = (H.texts || []).join(' ').replace(/\s+/g, ' ');
        ok(sz + ': the buoy is on the comms list as Mirven link buoy', at >= 0 && list[at].name === 'Mirven link buoy');
        ok(sz + ': its line is drawn in full', all.indexOf(want.replace(/\s+/g, ' ')) >= 0, (H.texts || []).filter(function (t) { return /link buoy/i.test(t); }).join(' / '));
        ok(sz + ': not cut with an ellipsis', !(H.texts || []).some(function (t) { return /link buoy.*\u2026$/.test(t); }));
        ok(sz + ': one row, no desk, and none of a stranger\'s', (H.texts || []).some(function (t) { return /No desk on a link buoy/.test(t); }) && !(H.texts || []).some(function (t) { return /docking permission|Piracy|Request market/.test(t); }));
        ok(sz + ': no station row named Link buoy beside it', list.filter(function (k) { return k.obj && k.obj.buoy; }).length === 1);
        page(sz + ' comms, the link buoy ' + state);
      });
    });
  } finally { G.t = t0; G.relaysGone = gone0; G.panel = 0; }
})();
/* THE LINK BUOY'S OTHER TWO LINES, AS DRAWN (2026-12-31, the whole-branch
 * review of link buoy stage 1). Two sentences that stage changed were held
 * only as strings, never as what reached the page.
 *
 * The fuel contract. Its headline ends ' - the price chain is BROKEN here'
 * or ' - it fails in N days', and the board's row holds about 60
 * characters at 1280 wide and 19 at 760, so that clause was cut at both
 * and no page said it. The fact is now also a sentence of the contract's
 * long form, which wraps behind DETAILS: it has to be there whole at both
 * sizes, in both states. The row itself is still cut, as every long
 * headline is at 760, and this says so rather than pretending otherwise.
 *
 * Her own com-sat row. With the buoy dark it ends '  ·  link buoy here
 * DARK - price chain broken'. The channel pane wraps it (the change of
 * 2026-12-28), so it is whole at 760 on two lines; held here with a
 * com-sat in orbit and live, which is its longest form. */
(function () {
  var Cs = global.Comsats, DAY = 86400, t0 = G.t, desc0 = G.missionDesc, sats0 = G.ship.comsats, list0 = G.comsats, dock0 = G.ship.docked, off0 = G.ship.dockOffset, ml = null;
  for (var j = 0; j < 60 && !ml; j++) ml = Cs.lapse(G.here.id, Cs.UPLINK, j);
  function flat(x) { return String(x).replace(/\s+/g, ' '); }
  try {
    var port = global.Gen.mainPort(G.sys);
    global.Sim.dockShip(G.ship, port, G.sys, G.t); G.ship.docked = port.id;
    [[ml.from - 5 * DAY, 'The Mirven link buoy runs out of fuel in 5 days, and the price chain breaks here when it does.', 'failing'],
     [ml.from + DAY, 'The Mirven link buoy is DARK: the price chain is broken here until it is fuelled.', 'dark']].forEach(function (c) {
      G.t = c[0];
      var off = global.Missions.boardAt(port, G.sys, G.galaxy, G.here, G.t, G).filter(function (o) { return o.relayLapse && o.relayLapse.body === Cs.UPLINK; })[0];
      [[1280, 720], [760, 640]].forEach(function (d) {
        var sz = d.join('x');
        size(d[0], d[1]); G.panel = 0; H.frame(16); H.key('F7'); G.missionDesc = off ? off.id : null; H.frame(16);
        var all = flat((H.texts || []).join(' '));
        ok(sz + ': the buoy\'s fuel contract is on the board, ' + c[2], !!off && (H.texts || []).some(function (t) { return /^4t RTG fuel for the/.test(t); }), off && off.text);
        ok(sz + ': its long form says the state whole, ' + c[2], all.indexOf(c[1]) >= 0, (H.texts || []).filter(function (t) { return /link buoy|price chain/i.test(t); }).join(' / '));
        /* The whole page is judged at 1280. At 760 the standing column on the left prints a
         * bounty through a faction's standing, which is older than the buoy and not its
         * page's business; there the long form alone is judged, against everything. */
        if (d[0] === 1280) page(sz + ' contracts, the link buoy\'s fuel, ' + c[2]);
        else {
          for (var q = 0; q < 4; q++) H.frame(200);
          var words = off.desc.split(' ').slice(0, 3).join(' '), hits = overlaps().hits, mine = hits.filter(function (h) { return /link buoy|price chain|rtg fuel|until it is|when it does|Fee \d|hull to put/.test(h) || h.indexOf(words) >= 0; });
          ok(sz + ' contracts, the long form of the link buoy\'s fuel, ' + c[2] + ': no text over it', flat((H.texts || []).join(' ')).indexOf(c[1]) >= 0 && mine.length === 0, mine.slice(0, 2).join('; ') + ' (' + hits.length + ' elsewhere)');
        }
      });
    });
    G.missionDesc = desc0; G.ship.docked = null; G.ship.dockOffset = null; G.panel = 0; H.frame(16);
    G.t = ml.from + DAY; G.ship.comsats = 3;
    G.comsats = [{ star: G.here.id, body: G.sys.buoy.parentBody.id, at: ml.from - 3 * DAY, fuelTo: ml.to + 300 * DAY }];
    [[1280, 720], [760, 640]].forEach(function (d) {
      var sz = d.join('x');
      size(d[0], d[1]); G.panel = 0; H.frame(16); H.key('F4'); H.frame(16);
      var list = Sc.commsContacts(), at = -1;
      list.forEach(function (k, n) { if (k.kind === 'mysat') at = n; });
      G.commsSel = at; H.frame(16);
      var all = flat((H.texts || []).join(' ')), want = at >= 0 ? flat(list[at].who) : '';
      ok(sz + ': her com-sat row is LIVE and ends with the dark buoy', /LIVE, \d+ stars? \u00b7 link buoy here DARK - price chain broken$/.test(want), want);
      ok(sz + ': and it is drawn whole', !!want && all.indexOf(want) >= 0, (H.texts || []).filter(function (t) { return /aboard|chain broken/.test(t); }).join(' / '));
      ok(sz + ': not cut with an ellipsis', !(H.texts || []).some(function (t) { return /(aboard|link buoy).*\u2026$/.test(t); }));
      page(sz + ' comms, her com-sats with the buoy dark');
    });
  } finally { G.t = t0; G.missionDesc = desc0; G.ship.comsats = sats0; G.comsats = list0; G.ship.docked = dock0; G.ship.dockOffset = off0; G.panel = 0; }
})();
/* THE ROLL OF THE LOST, AND THE SHIP THAT DID IT (2026-12-28, Follow me
 * stage 2). The people killed when a pod of yours is destroyed are a roll
 * on the Fleet tab, under your ships, in both forms of the tab; one of
 * the names here is forty characters long, which at the narrowest desk
 * is a whole line of the column. The roll is career data and no frame
 * removes it, so it is set by hand. Then the comms page, flying, with a
 * pod beside you and the ship that did it in the sky: each of their rows
 * has words added. This test passes on clipped text, so each page first
 * checks the words were drawn in full. */
(function () {
  var Pod = global.ShipPod, Cb = global.Combat, Vv = global.V, s = G.ship, hull0 = G.ship.hullId;
  var long40 = 'Bartholomew Aurelius Vandersloot-Okonkwo';
  function entry(name, role) {
    return { name: name, role: role, rating: 3, ship: 'Kestrel', t: G.t, star: G.here.id, where: 'Mirven', served: '212 days aboard',
             signedAt: null, by: 'Black Wake', byId: 'squad-9-0', byKind: 'police' };
  }
  var three = [entry('Ada Lind', 'pilot'), entry(long40, 'engineer'), entry('Bo Marsh', 'gunner')], thirty = [];
  for (var k = 0; k < 30; k++) thirty.push(entry('Hand Number ' + (k + 1), 'deckhand'));
  var lost0 = G.lost, wake = null, pod = null, rec = null;
  function all() { return (H.texts || []).join(' ').replace(/\s+/g, ' '); }
  try {
    [[760, 640], [1280, 720]].forEach(function (d) {
      ['at the console', 'from her seat'].forEach(function (form) {
        [['three', three], ['thirty', thirty]].forEach(function (r) {
          G.ship.hullId = form === 'from her seat' ? 'longhaul' : hull0;
          G.lost = r[1].slice();
          size(d[0], d[1]); G.panel = 4; G.shipTab = 'fleet'; G.fleetSel = 0;
          if (global.Screens.fleetAtHand()) { global.FleetDesk.pick(G, wKes.id); global.FleetDesk.ui(G).col = 'ships'; }
          H.frame(16);
          var tag = d.join('x') + ' ' + form + ', a roll of ' + r[0] + ': ';
          ok(tag + 'it is that form of the tab', global.Screens.fleetAtHand() === (form === 'at the console'));
          ok(tag + 'the heading and the names are drawn in full', (H.texts || []).indexOf('THE LOST') >= 0 &&
             (r[0] === 'three' ? all().indexOf(long40 + ', engineer \u00b7 Kestrel \u00b7 Black Wake') >= 0 && all().indexOf('Ada Lind') >= 0
                               : all().indexOf('Hand Number 30, deckhand \u00b7 Kestrel \u00b7 Black Wake') >= 0 && (H.texts || []).some(function (t) { return /^and \d+ more$/.test(t); })),
             (H.texts || []).filter(function (t) { return /Okonkwo|more$|Number 30/.test(t); }).join(' / '));
          ok(tag + 'none of it cut with an ellipsis', !(H.texts || []).some(function (t) { return /(Wake|Okonkwo|Lind|Marsh|Number \d+|deckhand|engineer).*\u2026$/.test(t); }));
          page(d.join('x') + ' fleet tab ' + form + ' with a roll of the lost (' + r[0] + ')');
        });
      });
    });
    G.ship.hullId = hull0; G.lost = three.slice();
    wake = { id: 'squad-9-0', kind: 'police', faction: 'outlaw', cls: 'police', name: 'Black Wake', className: 'Syndicate enforcer',
             color: '#c86bff', size: 0.05, accel: 0.03, mode: 'patrol', modeSince: 0, rail: { type: 'lifted' },
             live: { pos: Vv.addScaled(s.pos, s.fwd, 12), vel: Vv.clone(s.vel), fwd: Vv.clone(s.fwd), up: Vv.clone(s.up), right: Vv.clone(s.right) } };
    wake.live.spec = wake; wake.live.kind = 'police'; wake.live.id = wake.id; wake.live.name = wake.name; wake.live.cls = 'police';
    wake.live.className = wake.className; wake.live.size = wake.size; wake.live.color = wake.color; wake.live.faction = 'outlaw';
    Cb.npcHull(wake);
    G.sys.patrols.push(wake); G.sys._ships = null;
    rec = WT.park('talon', 'Gannet', [global.Crew.make('Pod Pilot', 'pilot', 3), global.Crew.make('Pod Gunner', 'gunner', 3)], wKes.port);
    rec.id += '|roll-page'; rec.passengers = 11;
    pod = Pod.cast(G, G.sys, rec, { pos: Vv.addScaled(s.pos, s.right, 1.5), vel: Vv.clone(s.vel) }, null, G.t, { say: function () {} });
    function again() { if (wake.live) { wake.live.pos = Vv.addScaled(G.ship.pos, G.ship.fwd, 12); wake.live.vel = Vv.clone(G.ship.vel); } G.ship.hullHp = G.ship.hullMax; }
    size(1100, 640); G.panel = 0; again(); H.frame(16); H.key('F4'); again(); H.frame(16);
    function open(test) {
      var list = Sc.commsContacts(), at = -1;
      list.forEach(function (c, k) { if (c.obj && c.obj.spec && test(c.obj.spec)) at = k; });
      G.commsSel = at; again(); H.frame(16);
      return at;
    }
    ok('1100x640 comms: the ship that did it is on the list', open(function (sp) { return sp === wake; }) >= 0);
    ok('1100x640 comms: its row says whom it killed, in full', all().indexOf('Syndicate enforcer \u00b7 killed Bo Marsh of the Kestrel') >= 0,
       (H.texts || []).filter(function (t) { return /killed|enforcer/.test(t); }).join(' / '));
    again();
    page('1100x640 comms, the ship that destroyed a pod of yours');
    ok('1100x640 comms: the pod is on the list', open(function (sp) { return !!sp.pod; }) >= 0);
    var words = Pod.rowWords(pod, G.t).replace(/\s+/g, ' ');
    ok('1100x640 comms: its row says how many and when the tender is due, in full', /^13 aboard \u00b7 tender in /.test(words) && all().indexOf(words) >= 0,
       words + ' // ' + (H.texts || []).filter(function (t) { return /aboard|tender/.test(t); }).join(' / '));
    again();
    page('1100x640 comms, a pod beside you with the ship that did it in the sky');
  } finally {
    if (pod) Pod.remove(G, pod);
    if (rec) global.Fleet.remove(G, rec.id);
    G.sys.patrols = G.sys.patrols.filter(function (q) { return q !== wake; }); G.sys._ships = null;
    G.lost = lost0; G.ship.hullId = hull0; G.panel = 0;
  }
})();
/* THE TRADE ORDER'S ROWS (2026-12-29, fleettrade.js). Two more parked
 * ships: one with a Market survey array and no order, one given the order
 * and booked onto a leg. At the console the free one's orders carry a
 * TRADE ON row a stake step, each with the run she would start on; the
 * trading one has STAND HER DOWN and her row in the list says what she is
 * doing and what she has made. Those are wrapped, so each page first
 * checks the whole wording was drawn, since this test passes on clipped
 * text. Then the yard's FLEET tab, docked again where they lie (the
 * sections above left you flying): a yard row is one line and is clipped
 * where it runs out of row, so there the whole wording is checked at the
 * widths that have the room, and at the narrow one only that the rows are
 * there and nothing is printed over anything. The yard's list is longer
 * than its window with five ships on it, so each row is looked for by
 * scrolling to it. */
(function () {
  var FT = global.FleetTrade, FD = global.FleetDesk, TF = global.TradingFirm, Fl = global.Fleet, purse0 = G.ship.credits;
  var wTr = WT.park('talon', 'Tradewind', undefined, wKes.port); wTr.id += '|trade-free'; wTr.fit.utility1 = 'tradescan';
  var wRun = WT.park('talon', 'Alder Runner', undefined, wKes.port); wRun.id += '|trade-run'; wRun.fit.utility1 = 'tradescan';
  G.ship.credits = 250000;
  var least = FT.TUNE.leastStake, gave = FT.give(G, wRun, 20000 > least ? 20000 : least, G.t);
  TF.book(G, G.t);
  ok('(Alder Runner is on a leg, and Tradewind could take the order)', gave.ok && wRun.merchant && wRun.merchant.phase === 'leg' && FT.canTrade(G, wTr, least).ok, gave.why);
  function all() { return (H.texts || []).join(' ').replace(/\s+/g, ' '); }
  function flat(x) { return String(x).replace(/\s+/g, ' '); }
  function cut(re) { return (H.texts || []).filter(function (t) { return re.test(t) && /\u2026$/.test(t); }); }
  function desk(rec, id) {
    G.panel = 4; G.shipTab = 'fleet';
    FD.pick(G, rec.id); var u = FD.ui(G); u.col = 'orders'; u.note = null;
    var at = FD.current(G, G.t).map(function (o) { return o.id; }).indexOf(id);
    u.sel = Math.max(0, at);
    H.frame(16);
    return at;
  }
  try {
    [[1280, 720], [760, 640]].forEach(function (d) {
      var tag = d.join('x');
      size(d[0], d[1]);
      /* The free ship: every stake step's row, each picked in turn so the
       * list is turned to it. */
      var steps = FT.stakeSteps(G, wTr, G.t);
      ok(tag + ': the console is at hand', global.Screens.fleetAtHand());
      steps.forEach(function (st) {
        var at = desk(wTr, 'trade:' + st), o = FD.current(G, G.t)[at];
        ok(tag + ' TRADE ON ' + st + ': the row is on the desk and can be given', at >= 0 && !!o && o.ok && (H.texts || []).indexOf(o.label) >= 0, o && o.detail);
        ok(tag + ' TRADE ON ' + st + ': the whole of the run line is drawn, not clipped', !!o && all().indexOf(flat(o.detail)) >= 0 && all().indexOf('% of the stake a day') >= 0 &&
           !cut(/of the stake|TRADE ON|cr in /).length, cut(/of the stake|TRADE ON|cr in /).join(' / '));
      });
      desk(wTr, 'trade:' + steps[0]);
      page(tag + ' TRADE rows at the desk');
      ok(tag + ': the whole of the run line is drawn, not clipped', all().indexOf('% of the stake a day') >= 0 && !(H.texts || []).some(function (s) { return /of the stake|TRADE ON/.test(s) && /\u2026$/.test(s); }));
      /* Her answer when the order is given is the longest thing the desk
       * says back. Given and stood down in the same instant, so she is
       * free again for the pages after this one and the stake is home. */
      var before = G.ship.credits, row = FD.current(G, G.t).filter(function (o) { return o.id === 'trade:' + steps[steps.length - 1]; })[0];
      var said = row.go(G.t), back = Fl.recall(G, wTr, G.t);
      ok(tag + ': (the order was given and taken back, and the stake is home)', said.ok && back.ok && !wTr.merchant && G.ship.credits === before, said.why || back.why);
      desk(wTr, 'trade:' + steps[0]); FD.ui(G).note = { ok: true, text: said.text }; H.frame(16);
      ok(tag + ': her answer is drawn whole', /Trading on [\d,]+ cr\. First run: /.test(said.text) && all().indexOf(flat(said.text)) >= 0, said.text + ' // ' + (H.texts || []).filter(function (t) { return /Trading on|First run/.test(t); }).join(' / '));
      page(tag + ' the desk, her answer to TRADE');
      /* The trading ship. */
      var at2 = desk(wRun, 'standdown'), o2 = FD.current(G, G.t)[at2];
      page(tag + ' STAND HER DOWN at the desk');
      ok(tag + ': STAND HER DOWN and her detail are drawn whole', (H.texts || []).indexOf('STAND HER DOWN') >= 0 && !!o2 && /^she finishes the run she is on, sells, and berths at /.test(o2.detail) &&
         all().indexOf(flat(o2.detail)) >= 0 && !(H.texts || []).some(function (s) { return /she finishes the run/.test(s) && /\u2026$/.test(s); }), o2 && o2.detail);
      var doing = flat('trading on your account: ' + FT.phaseOf(wRun, G.t).replace(/^trading /, '') + '  \u00b7  ' + FT.madeWords(wRun, G.t));
      ok(tag + ': her row says what she is doing, whole', all().indexOf('trading on your account:') >= 0 && all().indexOf('stake ') >= 0 && all().indexOf(doing) >= 0 && !cut(/trading on your account|stake [\d,]+ cr|alongside in/).length,
         doing + ' // ' + (H.texts || []).filter(function (t) { return /trading on|stake|alongside/.test(t); }).join(' / '));
    });

    /* The yard. */
    var port = G.sys.byId[wKes.port];
    global.Sim.dockShip(G.ship, port, G.sys, G.t); G.ship.docked = port.id;
    G.panel = 4; G.shipTab = 'status'; G.yardTab = 'fleet';
    /* Scroll the yard's list until a row matching `re` is on it. */
    function yardTo(re) {
      for (var sc = 0; sc < 120; sc++) {
        G.yardScroll = sc; H.frame(16);
        if ((H.texts || []).some(function (t) { return re.test(t); })) return true;
        if (G.yardScroll < sc) break;
      }
      return false;
    }
    [[1280, 720], [1100, 640], [760, 640]].forEach(function (d) {
      var tag = d.join('x') + ' yard', roomy = d[0] >= 1100;
      size(d[0], d[1]); G.panel = 4; G.shipTab = 'status'; G.yardTab = 'fleet'; G.yardScroll = 0; H.frame(16);
      ok(tag + ': you are docked beside them, on its FLEET tab', G.ship.docked === wRun.port && (H.texts || []).some(function (t) { return /^UNDER YOUR HANDS/.test(t); }));
      /* She is the last ship of yours, so with the list at its end her
       * rows are its last: TRADING, HER RUNS, STAND HER DOWN and no more. */
      G.yardScroll = 1e6;
      page(tag + '\'s FLEET tab with a trading ship and a free one');
      var tx = H.texts || [], at = -1;
      tx.forEach(function (t, k) { if (/^ALDER RUNNER  \u00b7  TRADING/.test(t)) at = k; });
      ok(tag + ': TRADING, HER RUNS and STAND HER DOWN rows', tx.some(function (s) { return /\u00b7  TRADING/.test(s); }) && tx.some(function (s) { return /HER RUNS/.test(s); }) && tx.some(function (s) { return /STAND HER DOWN/.test(s); }));
      ok(tag + ': those three and no sell, take-command, load, trade or send row for her', at >= 0 && /^   HER RUNS/.test(tx[at + 1]) && /^   \u25a0 STAND HER DOWN/.test(tx[at + 2]) &&
         !/^\s|ALDER RUNNER/.test(tx[at + 3] || '') && tx.filter(function (t) { return /ALDER RUNNER/.test(t); }).length === 1, tx.slice(Math.max(0, at), at + 4).join(' | '));
      ok(tag + ': and none of her rows can be pressed for anything else', !G.hotspots.some(function (h) { return /SELL|TRADE HER IN|TAKE COMMAND|LOAD|SEND/.test(h.hint || '') && /Runner|RUNNER/.test(h.hint || ''); }), G.hotspots.filter(function (h) { return /Runner|RUNNER/.test(h.hint || ''); }).map(function (h) { return h.hint; }).join(' | '));
      /* Her first row is the design's wording and a yard row is one
       * clipped line: with a long good it runs out of row at 1100. What is
       * drawn is then the start of it, marked, and the click says the
       * whole. The other two are whole wherever there is the room. */
      var phase = FT.phaseOf(wRun, G.t), first = 'ALDER RUNNER  \u00b7  TRADING   \u00b7   ' + phase.replace(/^trading /, '');
      ok(tag + ': her first row is what she is doing, whole or cut with a mark and never reworded',
         at >= 0 && (tx[at] === first || (/\u2026$/.test(tx[at]) && first.indexOf(tx[at].slice(0, -1)) === 0)) && (d[0] < 1280 || tx[at] === first), tx[at]);
      var spot = function (re) { return G.hotspots.filter(function (h) { return re.test(h.hint || ''); })[0]; };
      WT.forget(); if (spot(/^ALDER RUNNER/)) spot(/^ALDER RUNNER/).fn();
      ok(tag + ': and a click on it says the whole of it', WT.said(new RegExp('^Alder Runner is ' + phase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' \u2014 you can hail her')), (G.msgLog || []).map(function (l) { return l.text; }).join(' | '));
      WT.forget(); if (spot(/^   HER RUNS/)) spot(/^   HER RUNS/).fn();
      ok(tag + ': a click on HER RUNS says her last runs, or that there are none yet', WT.said(/^Alder Runner has sold no load yet$/), (G.msgLog || []).map(function (l) { return l.text; }).join(' | '));
      if (roomy) {
        ok(tag + ': what she has made and what STAND HER DOWN will do are drawn whole',
           tx[at + 1] === '   HER RUNS   \u00b7   ' + FT.madeWords(wRun, G.t) &&
           tx[at + 2] === '   \u25a0 STAND HER DOWN   \u00b7   she finishes this run and berths at ' + wRun.merchant.leg.toName, tx.slice(Math.max(0, at), at + 3).join(' | '));
      }
      ok(tag + ': a TRADE ON row for the free ship', yardTo(/\u21c4 TRADE ON [\d,]+ cr/));
      page(tag + '\'s FLEET tab, the free ship\'s TRADE ON rows');
      var rowsT = (H.texts || []).filter(function (s) { return /\u21c4 TRADE ON [\d,]+ cr/.test(s); });
      ok(tag + ': a TRADE ON row for the free ship (still there when the page was judged)', rowsT.length >= 1);
      if (roomy) ok(tag + ': each says the run and its return a day, whole', rowsT.every(function (s) { return !/\u2026$/.test(s) && / % a day$/.test(s); }), rowsT.join(' | '));
    });
    /* THE YARD DRAWS EVERY FRAME, and a preview is the whole of her
     * choosing (about 3 ms each on the machine that measured it,
     * fleettrade.js TUNE): the free ship's rows are worked out once a
     * second, as the desk's are, and not sixty times. */
    yardTo(/\u21c4 TRADE ON [\d,]+ cr/); G.yardScroll += 3; H.frame(16);
    var pv0 = FT.preview, asked = 0;
    FT.preview = function () { asked++; return pv0.apply(this, arguments); };
    try { for (var fr = 0; fr < 6; fr++) H.frame(16); } finally { FT.preview = pv0; }
    ok('the yard: six frames ask for her previews once, not six times', asked <= FT.stakeSteps(G, wTr, G.t).length + 1, asked + ' previews in six frames');
    var seenBefore = (H.texts || []).filter(function (t) { return /\u21c4 TRADE ON /.test(t); }).length;
    G.ship.credits = FT.TUNE.leastStake - 1; H.frame(16);
    var short = (H.texts || []).filter(function (t) { return /\u21c4 TRADE ON /.test(t); });
    ok('the yard: but a purse that has just changed is not a second late', seenBefore > 1 && short.length === 1 && /you have [\d,]+ cr/.test(short[0]), short.join(' | '));
    G.ship.credits = 250000; H.frame(16);
    /* The yard's clicks, at the last size: TRADE ON gives the order, and
     * STAND HER DOWN is pressed once and then cannot be. */
    var hit = function (re) { var h = G.hotspots.filter(function (q) { return re.test(q.hint || ''); })[0]; if (h) h.fn(); return !!h; };
    var purse = G.ship.credits; WT.forget();
    ok('the yard: a click on TRADE ON gives the order and says so', hit(/\u21c4 TRADE ON /) && !!wTr.merchant && G.ship.credits === purse - wTr.merchant.stake &&
       WT.said(new RegExp('^Tradewind trades on ' + wTr.merchant.stake.toLocaleString('en-US') + ' cr$')), (G.msgLog || []).map(function (l) { return l.text; }).join(' | '));
    /* Tradewind is trading now as well and has the same three rows, above
     * Alder Runner's: hers is the last STAND HER DOWN on the list. */
    G.yardScroll = 1e6; H.frame(16); WT.forget();
    var downs = G.hotspots.filter(function (h) { return /\u25a0 STAND HER DOWN/.test(h.hint || ''); });
    if (downs.length) downs[downs.length - 1].fn();
    ok('the yard: a click on STAND HER DOWN stands her down after this run, and says where and when', downs.length === 2 && wRun.merchant && wRun.merchant.stop === true && !wTr.merchant.stop &&
       WT.said(new RegExp('^Alder Runner will stand down at ' + wRun.merchant.leg.toName + ' in ')), (G.msgLog || []).map(function (l) { return l.text; }).join(' | '));
    /* WHEN, AS HER ROW SAYS IT (2026-12-29). The click said it through the
     * log's age ("in 1d", whole days rounded down, or "15h") under a row
     * that said "alongside in 41 h": found by a look at the running game.
     * Both are FleetTrade.span now, so the same instant reads the same. */
    var whenRow = /alongside in ([\d.]+ (?:min|h|d))/.exec(FT.phaseOf(wRun, G.t));
    ok('the yard: and says when in the words her row uses', !!whenRow && whenRow[1] === FT.span(wRun.merchant.leg.arrive - G.t) &&
       WT.said(new RegExp('^Alder Runner will stand down at ' + wRun.merchant.leg.toName + ' in ' + whenRow[1].replace('.', '\\.') + '$')), (whenRow && whenRow[1]) + ' // ' + (G.msgLog || []).map(function (l) { return l.text; }).join(' | '));
    page('the yard\'s FLEET tab, a trading ship standing down');
    var rowsD = (H.texts || []).filter(function (t) { return /^   \u25a0 STAND HER DOWN/.test(t); });
    ok('the yard: then her row says so and cannot be pressed again', rowsD.length === 2 && /^   \u25a0 STAND HER DOWN   \u00b7   standing down after this run$/.test(rowsD[1]) &&
       G.hotspots.filter(function (h) { return /STAND HER DOWN/.test(h.hint || ''); }).length === 1, rowsD.join(' | '));
  } finally {
    if (wRun.merchant) FT.endFor(G, wRun, G.t, 'stood down');
    if (wTr.merchant) FT.endFor(G, wTr, G.t, 'stood down');
    Fl.remove(G, wTr.id); Fl.remove(G, wRun.id);
    G.ship.credits = purse0; G.ship.docked = null; G.ship.dockOffset = null; G.panel = 0;
  }
})();
console.log('  (' + pages + ' pages, ' + drawn + ' pieces of text)');
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
