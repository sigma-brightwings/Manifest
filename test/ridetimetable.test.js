/* ============================================================
 * EVERY STATION KEEPS ITS OWN TIMETABLE (2026-12-28)
 *
 * A port's id is only unique inside its system: 'b27' is a ring at one star
 * and another ring at the next. The ride's timetable (Sim legsFor) was kept by
 * id, berth and design, so the first of them she docked at set the pace for
 * every one after it. Her drive from the lift to the berth was then cut for
 * another station's distance: at a small ring 51 s for a drive of 10, crawling
 * round the corner under the lift the whole way, and elsewhere the other way
 * about, hurried.
 *
 * So: stations of real systems that share an id and a design, asked one after
 * another the way a pilot meets them, each against the same station asked with
 * no id, which is worked out afresh and never kept.
 * ============================================================ */
'use strict';
global.window = global;
['vec3', 'rng', 'slipspace', 'kepler', 'mining', 'economy', 'generate', 'galaxy', 'sim', 'combat', 'hulls']
  .forEach(function (m) { require('../src/' + m + '.js'); });
require('../src/ports.js');
require('../src/render.js');
const Sim = global.Sim, Gen = global.Gen, Galaxy = global.Galaxy, R = global.Render;

let pass = 0, fail = 0;
function check(msg, c, extra) {
  if (c) { pass++; console.log('  ok   ' + msg + (extra ? '   ' + extra : '')); }
  else { fail++; console.log('  FAIL ' + msg + (extra ? '   ' + extra : '')); }
}

/* The same station with no id: legsFor keeps nothing for it. Its design is
 * read off the id, so the stand-in carries the one it had. */
const model = R.portModelFor;
R.portModelFor = function (p) { return p && p.asDesign ? p.asDesign : model.apply(R, arguments); };
function afresh(port, b) {
  return Sim.legsFor(Object.assign({}, port, { id: undefined, asDesign: model(port) }), b);
}
function secs(L) { return L.reduce(function (a, q) { return a + q.dur; }, 0); }

/* Every tenth star, until there are enough pairs. */
const g = Galaxy.build('beaverton'), met = {}, bad = [];
let asked = 0, again = 0, differ = 0, worst = 0;
for (let i = 1; i < g.stars.length && again < 40; i += 10) {
  const sys = Gen.generateSystem(g.stars[i].seed, Galaxy.systemOpts(g, g.stars[i]));
  sys.ports.forEach(function (p) {
    if (p.surface || p.seaPlatform || !p.docking) return;
    const b = 0, key = p.id + '@' + model(p), want = afresh(p, b), got = Sim.legsFor(p, b);
    asked++;
    if (met[key] !== undefined) {
      again++;
      if (Math.abs(met[key] - secs(want)) > 1) differ++;
    } else met[key] = secs(want);
    const off = got.length !== want.length ? 99 : Math.max.apply(null, got.map(function (q, k) { return Math.abs(q.dur - want[k].dur); }));
    if (off > worst) worst = off;
    if (off > 1e-6) bad.push(p.name + ' [' + key + '] ' + secs(got).toFixed(1) + ' s for ' + secs(want).toFixed(1));
  });
}
check('stations that share an id and a design with one before them were met', again >= 20 && differ >= 5,
  again + ' of ' + asked + ', ' + differ + ' of them with a ride more than a second longer or shorter');
check('each has the timetable its own size gives', !bad.length, bad.length ? bad.length + ' do not, worst ' + worst.toFixed(1) + ' s: ' + bad.slice(0, 3).join('; ') : '');
/* Kept, all the same: asked every frame of a ride. */
const sys = Gen.generateSystem('kawartha'), one = sys.ports.filter(function (p) { return !p.surface && !p.seaPlatform && p.docking; })[0];
check('and it is worked out once', Sim.legsFor(one, 0) === Sim.legsFor(one, 0));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
