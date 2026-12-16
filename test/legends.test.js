/* legends.test.js - the founding story as rumour (legends.js, 2026-12-14).
 *
 *     node test/legends.test.js
 *
 * Pinned: the same speaker says the same thing (doctrine 1); lore comes up
 * at roughly the rate set, in bars and on the band; every topic is heard;
 * a ship with an operational call (moored, descending, carrying) still
 * makes it, and only a cruising ship talks lore; and a bar regular only
 * talks lore when he has no sailing of his own to talk about. */
var path = require('path');
var SRC = path.join(__dirname, '..', 'src');
['rng', 'economy', 'generate', 'galaxy', 'sim', 'crew', 'combat', 'rumours', 'legends'].forEach(function (m) {
  require(path.join(SRC, m + '.js'));
});
var C = require(path.join(SRC, 'concourse.js'));
var L = global.Legends, Sim = global.Sim, Galaxy = global.Galaxy, Gen = global.Gen;

var pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ok   ' + name + (detail ? '   ' + detail : '')); }
  else { fail++; console.log('  FAIL ' + name + (detail ? '   ' + detail : '')); }
}

console.log('--- lines ---');
var bars = L.all('bar'), bands = L.all('band');
check('every topic has bar and band lines', Object.keys(L.TOPICS).every(function (k) {
  return L.TOPICS[k].bar.length && L.TOPICS[k].band.length; }));
check('band lines are lower case, like the rest of the band', bands.every(function (s) { return s[0] === s[0].toLowerCase(); }));
check('no line names the player', bars.concat(bands).every(function (s) { return !/\byou did\b/.test(s); }));

console.log('\n--- the same speaker says the same thing ---');
var same = true;
for (var i = 0; i < 200; i++) if (L.barLine('p' + i) !== L.barLine('p' + i)) same = false;
check('barLine is a pure function of the speaker', same);

console.log('\n--- how often ---');
var nd = 0, heard = {};
for (var j = 0; j < 4000; j++) {
  var b = L.barLine('ovh|person' + j, 12); if (b) heard[b] = 1;
  if (L.bandLine('route' + j + '|' + (j % 7))) nd++;
}
check('band rate near ' + L.BAND_IN_8 + '/8', Math.abs(nd / 4000 - L.BAND_IN_8 / 8) < 0.04, (nd / 40).toFixed(1) + '%');
check('every bar line gets said by somebody', Object.keys(heard).length === bars.length,
      Object.keys(heard).length + '/' + bars.length);
check('a fuller bar tells more stories', L.loreChance(2) < L.loreChance(8) && L.loreChance(8) < L.loreChance(30));
check('nobody argues alone', L.argument('a', 'b', 1) === null && L.argueChance(0) === 0);
check('a pair argues the same way whichever one you reach first',
      JSON.stringify(L.argument('x1', 'y1', 20)) === JSON.stringify(L.argument('y1', 'x1', 20)));
console.log('\n--- the band in a real system ---');
var g = Galaxy.build('kawartha');
var star = g.stars.filter(function (s) { return s.name === 'Mirven'; })[0] || g.stars[0];
var sys = Gen.generateSystem(star.seed, { faction: g.factionById[star.factionId], allFactions: g.factions });
var loreSaid = 0, loreOff = 0, total = 0, said = {};
for (var k = 0; k < 40; k++) {
  var t = 86400 * 3 + k * Sim.SAY_WINDOW;
  (sys.traffic || []).forEach(function (r) {
    var st = Sim.trafficState ? Sim.trafficState(r, sys, t) : null;
    if (!st) return;
    var c = Sim.chatterFor(st, sys, t);
    if (!c) return;
    total++;
    if (bands.indexOf(c.text) >= 0) {
      loreSaid++; said[c.text] = 1;
      if (st.phase === 'moored' || st.phase === 'descent' || st.phase === 'liftoff' ||
          st.phase === 'anchored' || st.phase === 'adrift') loreOff++;
    }
  });
}
check('ships talk lore on the band', loreSaid > 0, loreSaid + ' of ' + total + ' lines, ' + Object.keys(said).length + ' different');
check('never instead of a phase call', loreOff === 0, loreOff + '');

console.log('\n--- the bar: Astra wants lore to be over 20% and under 50% of the talk ---');
var port = (sys.ports || []).filter(function (p) { return p.market; })[0] ||
           sys.bodies.filter(function (b) { return b.market; })[0];
var G = { rumours: [], ship: null };
function share(crowd) {
  var lore = 0, all = 0, ar = 0, pairs = 0;
  for (var m = 0; m < 1200; m++) {
    var s1 = C.overheard(G, port, sys, { id: 'bar' + crowd + '|' + m, role: 'patron' }, 86400 * 3, crowd);
    if (s1) { all++; if (bars.indexOf(s1) >= 0) lore++; }
    pairs++;
    if (C.argue(G, port, sys, { id: 'a' + m, name: 'A', role: 'patron' }, { id: 'b' + m, name: 'B', role: 'patron' }, 0, crowd)) ar++;
  }
  return { lore: lore / all, argue: ar / pairs };
}
[[2, 'nearly empty'], [8, 'half full'], [25, 'packed']].forEach(function (c) {
  var r = share(c[0]);
  check(c[1] + ' bar (' + c[0] + ' about): lore between 20% and 50% of what is overheard',
        r.lore > 0.2 && r.lore < 0.5, Math.round(r.lore * 100) + '% lore, ' + Math.round(r.argue * 100) + '% of pairs argue');
});
check('quiet bar argues less than a packed one', share(3).argue < share(25).argue);
check('staff stay quiet', C.overheard(G, port, sys, { id: 'bar1', role: 'bartender' }, 86400 * 3) === null);
check('staff keep out of arguments', C.argue(G, port, sys, { id: 'q', role: 'bartender' }, { id: 'r', role: 'patron' }, 0, 30) === null);
var crewLore = 0;
for (var m2 = 0; m2 < 300; m2++) {
  var route = (sys.traffic || []).filter(function (r) { return r.from === port.id || r.to === port.id; })[m2 % 3];
  if (!route) continue;
  var s2 = C.overheard(G, port, sys, { id: 'crew' + m2, role: 'crew', route: route }, 86400 * 3, 25);
  if (s2 && bars.indexOf(s2) >= 0 && C.schedule(port, sys, 86400 * 3, { hours: C.BOARD_HOURS })
        .departures.some(function (d) { return d.id === route.id; })) crewLore++;
}
check('a crew with a sailing talks about the sailing', crewLore === 0, crewLore + '');
var ex = null;
for (var e = 0; !ex && e < 500; e++) ex = C.argue(G, port, sys, { id: 'p' + e, name: 'Ilse', role: 'patron' }, { id: 'o' + e, name: 'Dov', role: 'patron' }, 0, 25);
check('an argument goes back and forth between the two', ex && ex[0].name === 'Ilse' && ex[1].name === 'Dov',
      ex ? ex.map(function (l) { return l.name + ': ' + l.text; }).join(' / ') : '');

console.log('\n--- the encyclopedia tells the same story ---');
require(path.join(SRC, 'lore.js'));
var W = global.Lore;
var hist = W.history();
var names = hist.map(function (e) { return e.name; }).join('|');
check('every figure has an entry', ['Marrow', 'Crane', 'Vashti', 'Wren', 'lanes', 'drive'].every(function (n) {
  return names.indexOf(n) >= 0; }), names);
check('history is open to a brand-new career (schoolbook, not charted)',
      W.groups({ charted: {}, visited: {} }, g).some(function (gr) { return gr.id === 'history' && gr.items.length === hist.length; }));
check('every history link resolves', hist.every(function (e) {
  return e.links.every(function (l) { return !!W.find(null, l.id, g); }); }));
check('every record page is short enough for a small window (under 320 characters)',
      hist.filter(function (e) { return !/-said$/.test(e.id); }).every(function (e) { return e.prose.length < 320; }),
      hist.map(function (e) { return e.prose.length; }).join(' '));
check('a new career has heard nothing, and the page says where to listen',
      /station bars/.test(W.find({}, 'hist-wren-said', g).prose) &&
      W.find({}, 'hist-wren-said', g).specs[0][1].indexOf('0 of') === 0);
var GH = {};
L.note(GH, L.TOPICS.wren.bar[2]);
L.note(GH, L.TOPICS.wren.band[0]);
L.note(GH, L.ARGUMENTS[0][0]);
L.note(GH, 'We are out for Halden at 09:00. Drink up.');
var wp = W.find(GH, 'hist-wren-said', g);
check('the page builds up with what you hear: bar, band and argument',
      wp.prose.split('\n').length === 3 && wp.specs[0][1].indexOf('3 of') === 0, wp.specs[0][1]);
check('ordinary talk is not filed as lore', Object.keys(GH.heardLore).length === 3);
check('the spacers\u2019 Marrow is not on the record page', !/drunk/i.test(W.find(null, 'hist-marrow', g).prose));
var full = {}; Object.keys(L.KEY_OF).forEach(function (t) { L.note(full, t); });
var worst = 0;
L.ORDER.forEach(function (t) { var hh = L.heard(full, t); worst = Math.max(worst, hh.lines.join(' ').length); });
check('a fully heard page still fits a small window (under ~1200 characters)', worst < 1200, worst + ' at most');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
