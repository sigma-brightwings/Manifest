/* music.test.js - the score (music.js, 2027-01-01). Nothing here can say it
 * is good; it can say every note is a note, that it is played at the right
 * time and stops, and that it stands aside when it should.
 * To hear it: node tools/render-music.js <folder>. */
var H = require('./headless-boot.js');
var pass = 0, fail = 0;
function ok(what, cond, saw) {
  if (cond) { pass++; console.log('  ok    ' + what); }
  else { fail++; console.log('  FAIL  ' + what + (saw === undefined ? '' : '  (' + saw + ')')); }
}
var M = global.Music;

console.log('--- the notes ---');
ok('there are a few tracks, each with its own name', M.TRACKS.length >= 3 && new Set(M.TRACKS.map(function (t) { return t.name; })).size === M.TRACKS.length);
ok('A4 is 440, and C#5 is above it', M.hz('A4') === 440 && Math.abs(M.hz('C#5') - 554.37) < 0.01);
M.TRACKS.forEach(function (t) {
  var bad = [], over = [];
  t.parts.forEach(function (p) {
    if (!M.VOICES[p[0]]) bad.push(p[0]);
    var end = p[1] + p[2];
    if (p[0] === 'line') {
      var ph = M.phrase(p[3]);
      ph.forEach(function (n) { if (!(n.f > 0) || !(n.len > 0)) bad.push(p[3]); });
      end = p[1] + ph.reduce(function (a, n) { return a + n.len; }, 0);
    } else if (p[3]) p[3].split(' ').forEach(function (n) { var f = M.hz(n); if (f !== null && !(f > 20 && f < 2000)) bad.push(n); });
    if (p[0] === 'glass' || p[0] === 'ping') end = p[1] + p[2] * p[3].split(' ').length;
    if (end > t.len) over.push(p[0] + ' at ' + p[1]);
    if (!(p[4] > 0 && p[4] <= 1)) bad.push('loudness ' + p[4]);
  });
  ok(t.name + ': every note is one', bad.length === 0, bad.join(', '));
  ok(t.name + ': nothing begins or is held past its end', over.length === 0, over.join(', '));
  ok(t.name + ': a couple of minutes, not a jingle', M.seconds(t) > 90 && M.seconds(t) < 240, M.seconds(t));
});
/* The point of the exercise: they are the trailer's tune. */
ok('the theme is the trailer\'s', M.TRACKS[0].parts.some(function (p) { return p[3].replace(/:\d+/g, '') === 'D5 C#5 B4 A4 F#4 A4 B4 C#5'; }));

console.log('--- with nothing to play on ---');
var threw = null; try { M.tick({}); M.tick({ title: true }); M.choose('coasting'); M.choose('shuffle'); } catch (e) { threw = e; }
ok('no AudioContext: silence, and no complaint', !threw && M.playing() === null && global.Sound.bus() === null, threw && threw.message);

/* A clock to play against. Every node is the same dumb object; what is kept
 * is which sources were started, and from when to when. */
var started = [], clock = { t: 0 };
function param() { var p = { value: 0, last: null }; ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'setTargetAtTime'].forEach(function (k) { p[k] = function (v) { if (!isFinite(v)) throw new Error(k + ' ' + v); p.last = v; return p; }; }); return p; }
function node() {
  var n = { gain: param(), frequency: param(), detune: param(), pan: param(), Q: param(), delayTime: param(), connect: function (d) { return d; }, disconnect: function () {} };
  n.start = function (t) { n.t0 = t; started.push(n); }; n.stop = function (t) { n.t1 = t; };
  return n;
}
var gains = [], ac = { sampleRate: 800, state: 'running', destination: {}, get currentTime() { return clock.t; },
  createBuffer: function (c, n) { return { getChannelData: function () { return new Float32Array(n); } }; } };
['Gain', 'Oscillator', 'BiquadFilter', 'Convolver', 'Delay', 'StereoPanner', 'BufferSource'].forEach(function (k) { ac['create' + k] = function () { var n = node(); if (k === 'Gain') gains.push(n); return n; }; });
var on = true, busWas = global.Sound.bus;
global.Sound.bus = function () { return on ? { ctx: ac, out: node() } : null; };
function run(secs, st, each) { for (var i = 0; i < secs * 10; i++) { clock.t += 0.1; M.tick(st || {}); if (each) each(); } }

console.log('--- on the clock ---');
run(5, {}); ok('a flight begins in quiet', M.playing() === null);
var late = [], early = [], n = 0, order = [];
run(900, {}, function () {
  for (; n < started.length; n++) { if (started[n].t0 < clock.t) late.push(started[n].t0 - clock.t); }
  var p = M.playing(); if (p !== order[order.length - 1]) order.push(p);
});
ok('no note is handed over after it should have begun', late.length === 0, late.slice(0, 3).join());
ok('and every one that starts is told when to stop', started.length > 200 && started.every(function (s) { return s.t1 > s.t0; }), started.length);
ok('the theme comes first', order.filter(Boolean)[0] === M.TRACKS[0].id, order.join());
ok('there is silence between two tracks, and they differ', order.filter(Boolean).length >= 3 &&
  order.every(function (p, i) { return i === 0 || (p === null) !== (order[i - 1] === null); }) &&
  order.filter(Boolean).every(function (p, i, a) { return i === 0 || p !== a[i - 1]; }), order.join());

console.log('--- a window that was hidden ---');
M.choose('farside'); run(3); n = started.length; clock.t += 60; M.tick({});
ok('a minute missed is not played all at once', started.length - n <= 16 && started.slice(n).every(function (s) { return s.t0 >= clock.t; }), started.length - n);

console.log('--- choosing, hushing, off ---');
M.choose('nobody'); run(1); ok('a track chosen in Options starts there and then', M.playing() === 'nobody', M.playing());
var duck = gains[0].gain;
M.tick({ hush: true }); ok('hushed, it goes quiet and plays on', duck.last === 0 && M.playing() === 'nobody', duck.last);
M.tick({}); ok('and comes back', duck.last > 0);
M.setLevel(0); M.tick({}); ok('at 0% it stops', M.playing() === null);
var sofar = started.length; run(300); ok('and starts nothing', started.length === sofar);
M.setLevel(0.5); M.choose('callsign'); run(40); ok('turned up again it plays', M.playing() === 'callsign', M.playing());
on = false; M.tick({}); ok('muted, it stops', M.playing() === null); on = true;
M.choose('no such thing'); M.choose('shuffle');

console.log('--- in the game ---');
H.start(); var G = H.G, seen = null, tickWas = M.tick; M.tick = function (st) { seen = st; tickWas(st); };
for (var i = 0; i < 60; i++) H.frame(16);
ok('flying, it has the floor', !!seen && !seen.hush && !seen.title);
seen = null; G.menu = { page: 'root', sel: 0 }; H.frame(16); ok('it goes on under the Esc menu', !!seen && !seen.hush); G.menu = null;
var was = { docked: G.ship.docked, landed: G.ship.landed, patrols: G.sys.patrols, shoots: global.Combat.shootsAtYou, tr: H.G.title };
G.ship.docked = null; G.ship.landed = null;
var foe = { live: { pos: { x: G.ship.pos.x + 5, y: G.ship.pos.y, z: G.ship.pos.z } } };
/* Drawn by nobody: only the score's own question is being put. */
function asks(list) { var r; G.sys.patrols = list; seen = null; global.Combat.shootsAtYou = function () { return true; }; G.menu = { page: 'root', sel: 0 }; H.clock += 600; H.G.skipDraw = true; H.frame(16); r = seen && seen.hush; G.menu = null; G.sys.patrols = was.patrols; global.Combat.shootsAtYou = was.shoots; return r; }
ok('somebody with guns on you: it stands aside', asks([foe]) === true);
ok('not the moment they are gone', asks([]) === true);
H.clock += 21000; ok('but twenty seconds later', asks([]) === false);
foe.live.pos.x += 1e6; ok('and not for one a million km off', asks([foe]) === false);
G.ship.docked = was.docked; G.ship.landed = was.landed;

console.log('--- kept ---');
/* Through the keys, as a player would: down to the row, then right. */
function rowTo(label) { for (var i = 0; i < 40; i++) { H.frame(16); var r = G.optionRows()[G.menu.sel]; if (r && r.label === label) return true; H.key('ArrowDown'); } return false; }
G.menu = { page: 'options', sel: 0 };
ok('Options has Music', rowTo('Music')); var volWas = G.musicVolume; H.key('ArrowLeft');
ok('and left turns it down', G.musicVolume < volWas, G.musicVolume);
ok('and Music track', rowTo('Music track')); H.key('ArrowRight');
var p = global.Save.loadPrefs();
ok('which picks the first of them', G.musicTrack === M.TRACKS[0].id, G.musicTrack);
ok('both are kept with the other preferences', !!p && p.musicVolume === G.musicVolume && p.musicTrack === G.musicTrack, JSON.stringify(p && [p.musicVolume, p.musicTrack]));
ok('and not in the career', global.Save.snapshot(G).musicTrack === undefined);
G.menu = null;
M.tick = tickWas; global.Sound.bus = busWas;

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
