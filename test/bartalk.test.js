/* bartalk.test.js - an argument and a story, overheard on the real game
 * loop (2026-12-16).
 *
 *     node test/bartalk.test.js
 *
 * legends.test.js asks concourse.js what people would say. This walks a
 * station deck and waits to hear it: main.js's updateConcourse is what
 * spaces the lines, names the speakers and files them in the encyclopedia. */
var H = require('./headless-boot.js');
H.lazy = true;   // frames nobody reads are not drawn: measured for this file, see headless-boot.js (2026-12-29)
var pass = 0, fail = 0;
function check(n, c, d) { if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); } else { fail++; console.log('  FAIL ' + n + (d ? '   ' + d : '')); } }
H.start();
var G = H.G, Leg = global.Legends, C = global.Concourse, Sim = global.Sim;
var bars = Leg.all('bar');

/* Everything said on the comms line, with when. */
var said = [], lastMsg = null, lastUntil = 0;
function watch() {
  if (G.message && (G.message !== lastMsg || G.messageUntil !== lastUntil)) said.push({ t: H.clock, text: G.message });
  lastMsg = G.message; lastUntil = G.messageUntil;
}
function frame() { H.frame(50); watch(); }
function standBy(p, secs, until) {
  for (var i = 0; i < secs * 20; i++) {
    if (!G.walk) return false;
    G.walk.x = p.x + 0.5; G.walk.z = p.z + 0.3;
    frame();
    if (until && until()) return true;
  }
  return false;
}
function crowd(ppl, p) {
  return ppl.filter(function (q) { return !q.staff && !q.away && Math.hypot(q.x - p.x, q.z - p.z) <= 10; }).length;
}

var ports = G.sys.bodies.concat(G.sys.ports || []).filter(function (b, i, a) {
  return b && b.market && !b.surface && a.indexOf(b) === i && G.sys.byId[b.id];
});
var arg = null, tale = null, visited = 0;
for (var pi = 0; pi < ports.length && !(arg && tale); pi++) {
  var port = ports[pi];
  G.walk = null; G.bounties = {}; G.bounty = 0;
  Sim.dockShip(G.ship, port, G.sys, G.t);
  G.startWalk();
  frame(); frame();
  var sc = G.npcSceneNow();
  if (!G.walk || !sc || C.bountyHere(G, port)) continue;
  visited++;
  var ppl = sc.people;
  if (!arg) ppl.some(function (p) {
    return ppl.some(function (q) {
      if (p === q || q.away || p.away || Math.hypot(p.x - q.x, p.z - q.z) > 1.8) return false;
      if (!C.argue(G, port, G.sys, p, q, G.t, crowd(ppl, p))) return false;
      var from = said.length;
      var done = function () {
        var by = said.slice(from).filter(function (s) { return s.text.indexOf(p.name + ':') === 0 || s.text.indexOf(q.name + ':') === 0; });
        if (by.length < 2 || by[0].text.split(':')[0] === by[1].text.split(':')[0]) return false;
        arg = { lines: by, p: p, q: q }; return true;
      };
      return standBy(p, 40, done);
    });
  });
  if (!tale) ppl.some(function (p) {
    var s = C.overheard(G, port, G.sys, p, G.t, crowd(ppl, p));
    if (!s || bars.indexOf(s) < 0) return false;
    var from = said.length;
    return standBy(p, 40, function () {
      var hit = said.slice(from).filter(function (m) { return m.text.indexOf(p.name + ':') === 0; })[0];
      if (!hit || !bars.some(function (b) { return hit.text.indexOf(b) >= 0; })) return false;
      tale = { text: hit.text }; return true;
    });
  });
}
check('a patron tells one of the stories as you pass', !!tale, tale ? tale.text : visited + ' ports walked');
check('and it is written in the encyclopedia', tale && Object.keys(G.heardLore || {}).some(function (k) {
  return /\.bar\./.test(k) && Object.keys(Leg.KEY_OF).some(function (t) { return Leg.KEY_OF[t] === k && tale.text.indexOf(t) >= 0; }); }));
check('two patrons argue, one and then the other', !!arg, arg ? arg.lines.map(function (l) { return l.text; }).join('  /  ') : visited + ' ports walked');
check('with time to read the first before the answer', arg && arg.lines[1].t - arg.lines[0].t >= 4000,
      arg ? ((arg.lines[1].t - arg.lines[0].t) / 1000).toFixed(1) + ' s' : '');
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
