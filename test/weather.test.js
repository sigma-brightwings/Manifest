/* weather.test.js — the sky a port reports, and the sky it is drawn with.
 *
 *     node test/weather.test.js
 *
 * gl.js paints a world's weather in a fragment shader and weather.js
 * evaluates the same field on the CPU so a port can say what it is like
 * down there. The functions have to exist twice, in two languages; the
 * NUMBERS must not. Most of this file is about that.
 */
global.window = global;
var Eco = require('../src/economy.js');
var Gen = require('../src/generate.js');
var Sim = require('../src/sim.js');
var W = require('../src/weather.js');
var GL = require('../src/gl.js');

var pass = 0, fail = 0;
function check(n, c, d) { if (c) pass++; else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); } }

console.log('--- one copy of every number ---');
(function () {
  var src = GL.planetShaderSource();
  check('the planet shader was built', src.length > 2000, src.length + ' chars');
  check('and no placeholder survived it', !/@[A-Z0-9_]+@/.test(src),
        (src.match(/@[A-Z0-9_]+@/g) || []).join(','));
  /* Every tunable weather.js owns has to be the number the picture uses.
   * Hand-edit one in the shader and the literal stops matching. */
  /* Two of them are consumed as JAVASCRIPT rather than interpolated —
   * gl.js reads FLASH_BUCKET to index the storm clock, and the clock's own
   * arithmetic lives in weather.js. Exempted by name instead of by luck:
   * FLASH_BUCKET is 0.9 and so is W1, so a string search finds it either
   * way and would have gone on passing after the reason stopped being
   * true. */
  var JS_ONLY = { FLASH_BUCKET: 1 };
  /* The cyclones (2026-11-22) are worked out in JS (Weather.cyclones, via
   * spinOf) and reach the shader as uniforms; only the eye is a constant
   * there. CY_MAX is the uniform array's length, checked below. */
  var CY_SHADER = { CY_EYE: 1, CY_ARMS: 1, CY_SPIRAL: 1, CY_ARM_DRY: 1 };
  Object.keys(W.K).forEach(function (k) { if (/^CY_/.test(k) && !CY_SHADER[k]) JS_ONLY[k] = 1; });
  var missing = [];
  Object.keys(W.K).forEach(function (k) {
    if (JS_ONLY[k]) return;
    if (src.indexOf(W.K[k].toFixed(5)) < 0) missing.push(k + '=' + W.K[k]);
  });
  check('every weather constant in the picture came from weather.js',
        missing.length === 0, missing.join(', '));
})();

console.log('--- the field, ported faithfully ---');
(function () {
  /* The thresholds were chosen against this distribution, measured on the
   * shader's arithmetic. If the JS port drifts from it the numbers stop
   * meaning what they were picked to mean — so the distribution is the
   * thing to pin, not the implementation. */
  var vals = [];
  for (var s = 0; s < 30; s++) {
    var seed = s * 1.7 * 37.13;
    for (var i = 0; i < 4000; i++) {
      var u = (i * 2654435761 % 100000) / 50000 - 1;
      var th = (i * 40503 % 100000) / 100000 * Math.PI * 2;
      var r = Math.sqrt(Math.max(0, 1 - u * u));
      vals.push(W.fbm(r * Math.cos(th) * 2.4 + seed,
                      r * Math.sin(th) * 2.4 + seed, u * 2.4 + seed));
    }
  }
  var mean = vals.reduce(function (a, b) { return a + b; }, 0) / vals.length;
  var sd = Math.sqrt(vals.reduce(function (a, b) {
    return a + (b - mean) * (b - mean); }, 0) / vals.length);
  var max = Math.max.apply(null, vals.slice(0, 60000));
  console.log('  mean ' + mean.toFixed(4) + '  sd ' + sd.toFixed(4) +
              '  max ' + max.toFixed(3) + '  (' + vals.length + ' samples)');
  check('the field still averages what the thresholds were picked against',
        Math.abs(mean - 0.470) < 0.012, mean.toFixed(4));
  check('and still has the spread they were picked against',
        Math.abs(sd - 0.105) < 0.012, sd.toFixed(4));
  /* THE TRAP THE OLD MAPPING FELL INTO. Thresholds above this are
   * thresholds nothing ever clears, and a world with no weather. */
  check('and never reaches the thresholds the old mapping asked for',
        max < 0.86 && W.K.THRESH_HI < max, max.toFixed(3) + ' vs ' + W.K.THRESH_HI);
})();

console.log('--- what a port says about its own sky ---');
(function () {
  var seeds = ['kawartha', 'elsewhere', 'holton', 'seed-9',
               'mirven', 'thalisa', 'zueth', 'seed-22', 'seed-31'];
  var ports = [];
  seeds.forEach(function (sd) {
    var sys = Gen.generateSystem(sd);
    sys.ports.forEach(function (p) { if (W.hasWeather(p)) ports.push({ p: p, sys: sys }); });
  });
  check('there are ports with air over them', ports.length > 8, ports.length + ' ports');
  if (!ports.length) return;

  /* PURE, like everything else that moves here: the sky at an hour is a
   * fact about the hour. */
  var a = W.report(ports[0].p, ports[0].sys, 12345);
  var b = W.report(ports[0].p, ports[0].sys, 12345);
  check('a given hour gives a given forecast',
        a.cloud === b.cloud && a.wind === b.wind && a.from === b.from);
  /* And it MOVES. Asking one later hour is not enough — a pad under clear
   * sky reads zero at both ends and the check passes on a frozen field. */
  var seenCloud = {}, seenWind = {};
  for (var q = 0; q < 24; q++) {
    var rq = W.report(ports[0].p, ports[0].sys, q * 2700);
    seenCloud[rq.cloud.toFixed(5)] = 1;
    seenWind[rq.wind.toFixed(4)] = 1;
  }
  check('and the air over a pad is never still for a day',
        Object.keys(seenWind).length > 8,
        Object.keys(seenWind).length + ' distinct winds in 24 readings');
  /* Cloud is a threshold, so a pad under permanently clear sky honestly
   * reads zero all day — asking ONE pad to see cloud move is asking the
   * weather to be somewhere in particular. Ask the cloudiest pad in the
   * sample instead, which is the one the question is about. */
  var wettest = null, wettestC = -1;
  ports.forEach(function (e) {
    var c = e.p.parentBody.atmosphere.cloud;
    if (c > wettestC) { wettestC = c; wettest = e; }
  });
  var skies = {};
  for (var q2 = 0; q2 < 40; q2++) {
    skies[W.report(wettest.p, wettest.sys, q2 * 2700).cloud.toFixed(4)] = 1;
  }
  check('and the cloud over the wettest world moves',
        Object.keys(skies).length > 6,
        Object.keys(skies).length + ' skies over 30 h at cloud ' + wettestC.toFixed(2));

  var cloudy = 0, stormy = 0, windLo = 1e9, windHi = 0, bad = 0, n = 0;
  var byWorld = {};
  ports.forEach(function (e) {
    for (var k = 0; k < 24; k++) {
      var r = W.report(e.p, e.sys, k * 3600);
      if (!r || r.airless) continue;
      n++;
      if (r.cloud > 0.5) cloudy++;
      if (r.storm > 0.3) stormy++;
      if (r.wind < windLo) windLo = r.wind;
      if (r.wind > windHi) windHi = r.wind;
      if (!(r.from >= 0 && r.from < 360)) bad++;
      if (!(r.vis >= 0 && r.vis <= 1)) bad++;
      var cv = e.p.parentBody.atmosphere.cloud;
      var g = byWorld[cv > 0.5 ? 'wet' : 'dry'] || (byWorld[cv > 0.5 ? 'wet' : 'dry'] = [0, 0]);
      g[0] += r.cloud; g[1]++;
    }
  });
  check('every reading is a real reading', bad === 0, bad + ' out of range');
  console.log('  ' + n + ' readings: ' + (100 * cloudy / n).toFixed(0) + '% over half cloud, ' +
              (100 * stormy / n).toFixed(0) + '% under a storm, wind ' +
              windLo.toFixed(1) + '-' + windHi.toFixed(1) + ' m/s');
  check('some skies are cloudy and some are not',
        cloudy > n * 0.04 && cloudy < n * 0.85, cloudy + ' of ' + n);
  check('storms are rarer than cloud', stormy < cloudy);
  check('the wind is a wind, not a hurricane everywhere',
        windLo >= 0 && windHi < 120, windLo.toFixed(1) + ' to ' + windHi.toFixed(1));
  /* The world's own cloudiness has to reach the forecast, or the column in
   * the generator is inert again — which is exactly the bug that made
   * every planet cloudless. */
  if (byWorld.wet && byWorld.dry) {
    var wet = byWorld.wet[0] / byWorld.wet[1], dry = byWorld.dry[0] / byWorld.dry[1];
    check('a wet world reports more cloud than a dry one', wet > dry * 1.4,
          wet.toFixed(3) + ' vs ' + dry.toFixed(3));
  }

  /* AND IT NEVER CALLS A VACUUM CLEAR. */
  var airless = null, sys0 = Gen.generateSystem('kawartha');
  sys0.ports.forEach(function (p) {
    if (!airless && p.parentBody && !p.parentBody.atmosphere &&
        (p.surface || p.underground)) airless = p;
  });
  if (airless) {
    var r = W.report(airless, sys0, 1000);
    check('a port with no air says so', r && r.airless);
    check('and is never described as clear', W.describe(r).indexOf('clear') < 0,
          W.describe(r));
  }
  check('a forecast reads as a sentence', /wind \d+ m\/s from \d{3}/.test(W.describe(a)),
        W.describe(a));
})();

console.log('--- flying into it ---');
(function () {
  /* The deck is a PLACE: above it you look down on the top, inside it the
   * window fills, below it the rain falls on you. Getting the third of
   * those backwards is what the first version did — it faded the weather
   * out as you descended, so five kilometres up under a solid overcast
   * reported rain 0.03 and gloom 0.04: a sunny afternoon beneath a black
   * sky. */
  var sys = null, body = null;
  ['kawartha', 'elsewhere', 'holton', 'seed-9', 'mirven'].forEach(function (sd) {
    if (body) return;
    var s2 = Gen.generateSystem(sd);
    var b2 = s2.bodies.filter(function (x) {
      return x.kind === 'planet' && x.atmosphere && x.atmosphere.cloud > 0.5; })[0];
    if (b2) { sys = s2; body = b2; }
  });
  check('there is a cloudy world to fly into', !!body, body && body.name);
  if (!body) return;

  var air = body.atmosphere, t = 4000;
  var st = Sim.bodyState(body, sys, t);
  /* Stand over the thickest cloud we can find, so the readings are about
   * the deck and not about a gap in it. */
  var best = null;
  for (var i = 0; i < 500; i++) {
    var th = i * 0.61, ph = Math.acos(1 - 2 * ((i * 0.37) % 1));
    var d = { x: Math.sin(ph) * Math.cos(th), y: Math.sin(ph) * Math.sin(th), z: Math.cos(ph) };
    var probe = { pos: { x: st.pos.x + d.x * (body.radius + air.top * 0.18),
                         y: st.pos.y + d.y * (body.radius + air.top * 0.18),
                         z: st.pos.z + d.z * (body.radius + air.top * 0.18) } };
    var r0 = W.aloft(probe, sys, t);
    /* ... and with no stratus under it (2026-11-22): this is about the
     * DECK. Low cloud under a deck is real weather - the wind belts moved
     * the field and put some here, over an ocean at four in the morning -
     * and the low layer has its own checks above. */
    if (r0 && r0.low < 0.2 && (!best || r0.cloud + r0.storm > best.c + best.s)) best = { d: d, c: r0.cloud, s: r0.storm };
  }
  check('and somewhere thick to fly into', best && best.c > 0.6,
        best ? best.c.toFixed(2) : 'none');
  if (!best) return;

  function at(alt) {
    return W.aloft({ pos: { x: st.pos.x + best.d.x * (body.radius + alt),
                            y: st.pos.y + best.d.y * (body.radius + alt),
                            z: st.pos.z + best.d.z * (body.radius + alt) } }, sys, t);
  }
  /* The deck as THIS place has it (2026-11-22): a storm's base sinks and
   * its top climbs (deckSpan), so "under it" is under this deck, not
   * under an ordinary one - over a storm, the ordinary deck's base is
   * inside the tower. */
  var here0 = at(air.top * 0.18);
  var lo = here0.deckLo, hi = here0.deckHi;
  var above = at(hi * 1.25), inside = at((lo + hi) / 2), under = at(lo * 0.4), ground = at(0.2);
  console.log('  deck ' + lo.toFixed(0) + '-' + hi.toFixed(0) + ' km   ' +
              'above rain ' + above.rain.toFixed(2) + '  in ' + inside.inCloud.toFixed(2) +
              '  under ' + under.rain.toFixed(2) + '  ground ' + ground.rain.toFixed(2));

  check('above the deck there is no weather on you', above.rain < 0.02 && above.gloom < 0.02,
        'rain ' + above.rain.toFixed(3) + ' gloom ' + above.gloom.toFixed(3));
  check('inside it the window fills', inside.inCloud > 0.5, inside.inCloud.toFixed(2));
  check('under it, it is raining', under.rain > 0.2, under.rain.toFixed(2));
  /* THE ONE THE FIRST VERSION FAILED. Descending must not clear the sky. */
  check('and it is still raining at the ground', ground.rain >= under.rain * 0.95,
        under.rain.toFixed(3) + ' at ' + (lo * 0.4).toFixed(1) + ' km -> ' +
        ground.rain.toFixed(3) + ' at 0.2 km');
  check('and still dark under it', ground.gloom > 0.2, ground.gloom.toFixed(2));
  check('you are not in cloud once you are under it', under.inCloud < 0.1,
        under.inCloud.toFixed(2));

  /* Pure, like the rest. */
  var a1 = at(lo * 0.5), a2 = at(lo * 0.5);
  check('and the sky you fly into is a fact about the hour',
        a1.rain === a2.rain && a1.gloom === a2.gloom);

  /* Out in space there is no weather to be in, and asking must not throw. */
  check('there is no weather in orbit',
        W.aloft({ pos: { x: st.pos.x + 1e6, y: st.pos.y, z: st.pos.z } }, sys, t) === null);
})();

console.log('--- the pace of a storm ---');
(function () {
  var K = W.K, TAU = Math.PI * 2;

  /* Stateless and deterministic, like the rest of the file: the sky at a
   * time is a fact about that time, so flying away and coming back finds
   * the same storm mid-flash. */
  check('the clock is a pure function of t',
        JSON.stringify(W.stormClock(9999.25)) === JSON.stringify(W.stormClock(9999.25)));
  var c0 = W.stormClock(0);
  check('the phase is a proper fraction of a slot',
        c0.phase >= 0 && c0.phase < 1);
  check('and it sweeps the slot', Math.abs(W.stormClock(K.FLASH_BUCKET * 0.5).phase - 0.5) < 1e-9);

  /* THE IMUL FIX. The old salt multiplied the slot index by 374761393 in a
   * double and claimed to be exact for any career; it left 2^53 after about
   * eight months of sim time and began dropping low bits, which would have
   * shown up as the storms going quietly periodic. */
  var far = W.stormClock(3600 * 24 * 365 * 40);
  check('a slot forty years in still salts inside the unit interval',
        far.salt.every(function (v) { return v >= 0 && v < 1; }),
        far.salt.map(function (v) { return v.toFixed(4); }).join(', '));
  check('and distinct slots get distinct salts out there',
        JSON.stringify(far.salt) !==
        JSON.stringify(W.stormClock(3600 * 24 * 365 * 40 + K.FLASH_BUCKET).salt));
  check('the previous slot is the previous slot',
        JSON.stringify(W.stormClock(1000).saltPrev) ===
        JSON.stringify(W.stormClock(1000 - K.FLASH_BUCKET).salt));

  /* The cycle is the product of the rhythms, which requires them to be
   * pairwise co-prime — that is the only reason the product is also the
   * least common multiple. */
  function gcd(a, b) { return b ? gcd(b, a % b) : a; }
  var coprime = true;
  for (var i = 0; i < W.FLASH_RHYTHMS.length; i++) {
    for (var j = i + 1; j < W.FLASH_RHYTHMS.length; j++) {
      if (gcd(W.FLASH_RHYTHMS[i], W.FLASH_RHYTHMS[j]) !== 1) coprime = false;
    }
  }
  check('the four rhythms are pairwise co-prime', coprime, W.FLASH_RHYTHMS.join(','));
  var product = W.FLASH_RHYTHMS.reduce(function (a, b) { return a * b; }, 1);
  check('so the cycle is their product', W.FLASH_CYCLE === product);
  var years = W.FLASH_CYCLE * K.FLASH_BUCKET / (3600 * 24 * 365.25);
  check('which is long enough that nobody will catch it repeating',
        years > 1000, Math.round(years) + ' years of sim time');
  check('and it is exact in doubles', W.FLASH_CYCLE < Math.pow(2, 53));

  /* ---- and now the thing Astra actually asked for -------------------
   * The old schedule fired every stroke at the top of its slot, so the
   * sky kept a 0.9 s beat. These two checks are the beat being gone and
   * the gaps looking like weather instead of like a clock. The shader's
   * per-cell decision is reproduced here, which is what putting the clock
   * in weather.js bought. */
  function fract(x) { return x - Math.floor(x); }
  function h13(x, y, z) {
    x = fract(x * 0.3183099 + 0.71);
    y = fract(y * 0.3183099 + 0.113);
    z = fract(z * 0.3183099 + 0.419);
    var d = x * (y + 19.19) + y * (z + 19.19) + z * (x + 19.19);
    x += d; y += d; z += d;
    return fract((x + y) * z);
  }
  function gapsOf(cid, seconds) {
    var cph = [[1.3, 0], [2.1, 7], [3.7, 13], [5.3, 19]].map(function (m) {
      return h13(cid[0] * m[0] + m[1], cid[1] * m[0] + m[1], cid[2] * m[0] + m[1]) * TAU;
    });
    var times = [], rising = false;
    for (var t = 0; t < seconds; t += 0.02) {
      var c = W.stormClock(t);
      var act = 0.25 * (Math.sin(c.slow[0] + cph[0]) + Math.sin(c.slow[1] + cph[1]) +
                        Math.sin(c.slow[2] + cph[2]) + Math.sin(c.slow[3] + cph[3]));
      var thr = K.FLASH_QUIET + (K.FLASH_DUTY - K.FLASH_QUIET) * (0.5 + 0.5 * act);
      var lit = 0;
      for (var k = 0; k < 2; k++) {
        var sl = k === 0 ? c.salt : c.saltPrev;
        if (h13(cid[0] + sl[0] * 37, cid[1] + sl[1] * 37, cid[2] + sl[2] * 37) < thr) continue;
        var tt = c.phase + k - h13(cid[0] * 3.1 + sl[1] * 29, cid[1] * 3.1 + sl[2] * 29,
                                   cid[2] * 3.1 + sl[0] * 29) * K.FLASH_JITTER;
        if (tt <= 0) continue;
        var g1 = 0.04 + 0.16 * h13(cid[0] * 4.3 + sl[0] * 11, cid[1] * 4.3 + sl[1] * 11,
                                   cid[2] * 4.3 + sl[2] * 11);
        lit = Math.max(lit, Math.exp(-tt * 7) + 0.75 * Math.exp(-Math.abs(tt - g1) * 24));
      }
      if (!rising && lit > 0.25) { rising = true; times.push(t); }
      else if (rising && lit < 0.15) rising = false;
    }
    var g = [];
    for (var i2 = 1; i2 < times.length; i2++) g.push(times[i2] - times[i2 - 1]);
    return g;
  }

  var gaps = [];
  for (var cc = 0; cc < 4; cc++) {
    gaps = gaps.concat(gapsOf([cc * 3 + 1, cc * 5 + 2, cc * 7 + 3], 900));
  }
  check('(fixture) the cells flash often enough to measure', gaps.length > 300,
        gaps.length + ' gaps');

  var mean = gaps.reduce(function (a, b) { return a + b; }, 0) / gaps.length;
  var sd = Math.sqrt(gaps.reduce(function (a, b) {
    return a + (b - mean) * (b - mean);
  }, 0) / gaps.length);
  var cv = sd / mean;
  /* A metronome has cv 0; a Poisson process has cv 1, which is what real
   * inter-flash intervals look like. Measured at 1.01 when this landed. */
  check('the gaps are spread like a Poisson process, not like a clock',
        cv > 0.7, 'cv ' + cv.toFixed(2) + ' (0 = metronome, 1 = exponential)');

  /* THE BEAT IS GONE. If strokes still began at slot tops, every gap would
   * be a whole number of slots and this would be ~100%. Chance is about
   * 11% for a 50 ms window in a 0.9 s slot. */
  var onGrid = gaps.filter(function (g2) {
    var m = g2 % K.FLASH_BUCKET;
    return m < 0.05 || m > K.FLASH_BUCKET - 0.05;
  }).length;
  var pctGrid = 100 * onGrid / gaps.length;
  check('and the flashes no longer land on the slot grid',
        pctGrid < 25, pctGrid.toFixed(1) + '% within 50 ms of a whole slot, 11% is chance');
})();

/* ---- an overcast from underneath (2026-11-03) ------------------------------
 * The sea polish kept the painted deck off the ground below 3 km of eye
 * height, and the ground sky had no weather, so an overcast day looked
 * clear from the street. Weather.overhead is the cover at a place and hour;
 * GLWorld.overcastFor turns it into the ground sky's shading inputs. These
 * read the INPUTS (GLWorld.groundSkyInputs), not pixels. */
console.log('--- an overcast from underneath ---');
(function () {
  var seeds = ['kawartha', 'elsewhere', 'holton', 'seed-9', 'mirven', 'thalisa', 'zueth', 'seed-22', 'seed-31'];
  var ports = [];
  seeds.forEach(function (sd) {
    var sys = Gen.generateSystem(sd);
    sys.ports.forEach(function (p) {
      if (W.hasWeather(p) && p.surface && p.parentBody.atmosphere.cloud > 0) ports.push({ p: p, sys: sys });
    });
  });
  check('ports with weather over them, to stand under', ports.length > 8, ports.length + ' ports');
  /* An hour of each kind at the same port: clear, broken, overcast. */
  var found = null;
  ports.some(function (e) {
    var gb = Sim.groundBasis(e.p, e.sys, 0);
    var kinds = {};
    for (var q = 0; q < 600 && !(kinds.clear && kinds.broken && kinds.over); q++) {
      var t = q * 3600, g = Sim.groundBasis(e.p, e.sys, t);
      var wx = W.overhead(e.p.parentBody, g.up, t);
      if (!wx) break;
      if (wx.cloud < 0.02 && !kinds.clear) kinds.clear = { t: t, wx: wx, up: g.up };
      else if (wx.cloud > 0.35 && wx.cloud < 0.65 && !kinds.broken) kinds.broken = { t: t, wx: wx, up: g.up };
      else if (wx.cloud > 0.9 && !kinds.over) kinds.over = { t: t, wx: wx, up: g.up };
    }
    if (kinds.clear && kinds.broken && kinds.over) { found = { e: e, k: kinds }; return true; }
    return false;
  });
  check('one port has a clear, a broken and an overcast hour in 600', !!found, found && found.e.p.name);
  if (!found) return;
  var host = found.e.p.parentBody, k = found.k;

  /* The same field the forecast reads, at the same point. */
  var rep = W.report(found.e.p, found.e.sys, k.over.t);
  check('overhead is the cover the port\'s own forecast gives', Math.abs(rep.cloud - k.over.wx.cloud) < 1e-6,
        rep.cloud.toFixed(4) + ' vs ' + k.over.wx.cloud.toFixed(4));

  function inputs(kind, sunUp) {
    var up = k[kind].up;
    /* A sun at the given height, in the plane of up and any horizontal. */
    var h = Math.abs(up.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 };
    var hz = { x: up.y * h.z - up.z * h.y, y: up.z * h.x - up.x * h.z, z: up.x * h.y - up.y * h.x };
    var hl = Math.sqrt(hz.x * hz.x + hz.y * hz.y + hz.z * hz.z);
    var c = Math.sqrt(1 - sunUp * sunUp);
    var sun = { x: up.x * sunUp + hz.x / hl * c, y: up.y * sunUp + hz.y / hl * c, z: up.z * sunUp + hz.z / hl * c };
    GL.setGroundSky(host, up, sun, k[kind].wx);
    var got = GL.groundSkyInputs();
    return { over: got.over, fill: got.fill, sky: GL.skyOver(host, up, sun, k[kind].wx),
             clearSky: GL.skyOver(host, up, sun), up: up, sun: sun };
  }
  var noon = { clear: inputs('clear', 0.85), broken: inputs('broken', 0.85), over: inputs('over', 0.85) };
  ['clear', 'broken', 'over'].forEach(function (kind) {
    var o = noon[kind].over, wx = k[kind].wx;
    check(kind + ': the sky\'s cover is Weather\'s, unchanged', o.cover === wx.cloud && o.storm === wx.storm,
          o.cover.toFixed(4));
    check(kind + ': its brightness is Weather\'s gloom (the canopy wash\'s number)', Math.abs(o.skyK - (1 - 0.45 * wx.gloom)) < 1e-12 &&
          Math.abs(wx.gloom - W.gloomOf(wx)) < 1e-12);
  });
  var c = noon.clear.over, b = noon.broken.over, o = noon.over.over;
  check('clear: full sun, no deck light, nothing hidden', c.sunK > 0.98 && c.diffuse < 0.005 && c.veil < 0.02,
        'sun ' + c.sunK.toFixed(3));
  check('broken cloud sits between clear and overcast - it scales with the cover',
        c.sunK > b.sunK && b.sunK > o.sunK && c.diffuse < b.diffuse && b.diffuse < o.diffuse && c.veil < b.veil && b.veil < o.veil,
        'sun ' + [c.sunK, b.sunK, o.sunK].map(function (x) { return x.toFixed(2); }).join(' > '));
  /* The mesh shader's own terms: sun side 0.26 + 0.70 sunK + fill, shade
   * side 0.26 + fill. Flatter is the point. */
  function contrast(n) { var f = n.fill[1]; return (0.26 + 0.70 * n.over.sunK + f) / (0.26 + f); }
  check('overcast: the direct sun is mostly gone, and sun side and shade side nearly meet',
        o.sunK < 0.2 && o.diffuse > 0.12 && contrast(noon.over) < 1.25 && contrast(noon.clear) > 2.0,
        'sun ' + o.sunK.toFixed(2) + ', diffuse ' + o.diffuse.toFixed(2) + ', lit:shade ' +
        contrast(noon.clear).toFixed(2) + ' -> ' + contrast(noon.broken).toFixed(2) + ' -> ' + contrast(noon.over).toFixed(2));
  check('overcast: the sun itself is behind it', o.veil > 0.85, o.veil.toFixed(2));
  function sat(rgb) { var mx = Math.max(rgb[0], rgb[1], rgb[2]), mn = Math.min(rgb[0], rgb[1], rgb[2]); return mx > 0 ? (mx - mn) / mx : 0; }
  function lum(rgb) { return 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]; }
  var so = noon.over.sky, sc0 = noon.over.clearSky;
  check('overcast: the sky is dimmer and greyer than a clear one at the same sun',
        lum(so) < lum(sc0) && sat(so) < sat(sc0) * 0.6,
        'lum ' + lum(sc0).toFixed(2) + ' -> ' + lum(so).toFixed(2) + ', sat ' + sat(sc0).toFixed(2) + ' -> ' + sat(so).toFixed(2));
  check('clear weather leaves the sky exactly as it was', noon.clear.sky.every(function (x, i) {
    return Math.abs(x - noon.clear.clearSky[i]) < 0.02; }));
  /* No weather handed over is a clear sky: the shaders get their old values. */
  GL.setGroundSky(host, noon.over.up, noon.over.sun);
  var none = GL.groundSkyInputs().over;
  check('no weather given: every shading input at its clear value', none.cover === 0 && none.sunK === 1 && none.diffuse === 0 && none.skyK === 1 && none.veil === 0);
  /* Dusk and night: the deck light is daylight, and the stars go. */
  var dusk = inputs('over', 0.03), night = inputs('over', -0.5);
  check('overcast dusk: less deck light than noon, and none at night',
        dusk.over.diffuse < o.diffuse && night.over.diffuse === 0, dusk.over.diffuse.toFixed(3) + ' / ' + night.over.diffuse);
  check('overcast night: no stars through it', night.sky.lit >= o.cover && night.clearSky.lit < 0.1,
        'lit ' + night.sky.lit.toFixed(2) + ' vs clear ' + night.clearSky.lit.toFixed(2));
  /* Airless: nothing to be overcast. */
  var bare = null;
  seeds.some(function (sd) { var sy = Gen.generateSystem(sd); return sy.bodies.some(function (bb) { if (bb.kind === 'planet' && !bb.atmosphere) { bare = bb; return true; } return false; }); });
  check('no air, no deck', !!bare && W.overhead(bare, { x: 0, y: 0, z: 1 }, 0) === null);
  /* The shader text: the deck is read from these, the film stays off the
   * ground (the edge-on shell the fade hides), and the ceiling fades into
   * its own mean toward the horizon rather than being drawn edge-on. */
  var src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'gl.js'), 'utf8');
  check('the painted deck stays off the ground below 3 km', /float offG = uSkyA\.w > 0\.0 \? smoothstep\(3\.0, 10\.0, sqrt\(dot\(oc, oc\)\) - uWorldRadius\) : 1\.0;/.test(src) &&
        /mask \*= offG;/.test(src) && /lowM = smoothstep\(cutL, cutL \+ [@A-Z0-9_.]+, lowF\) \* offG/.test(src));
  check('the ceiling goes to its mean toward the horizon', /float hz = smoothstep\(0\.10, 0\.40, e\);/.test(src) && /float op = mix\(cov, m, hz\)/.test(src));
  check('the ground, the sea, the meshes and the sun all read it',
        /if \(uSkyA\.w > 0\.0\) lam = lam \* uSkyC\.z \+ uSkyC\.w;/.test(src) &&
        /if \(uSkyA\.w > 0\.0\) l2 = l2 \* uSkyC\.z \+ uSkyC\.w;/.test(src) &&
        /* Above the street, since 2027-01-01: under it a ground port's bay is
         * lit by its lamps (GL.setBayLit), and there is no weather there. */
        /0\.70 \* lam \* \(bay \? uBay\.z : uSunK\)/.test(src) && /bool bay = vLoc\.z < uBay\.x;/.test(src) && /frag = vec4\(c, 1\.0 - uSkyVeil\)/.test(src));
  var msrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'main.js'), 'utf8');
  check('main.js hands the ground sky Weather.overhead',
        /setGroundSky\(skyPort\.parentBody, skyGb\.up,\s*sunDirAt\(skyGb\.entrance\.pos\), overheadAt\(skyPort, skyGb\)\)/.test(msrc) &&
        /* With the system since 2026-11-22: the climate needs the season,
         * and the season needs where the star is. */
        /Weather\.overhead\(port\.parentBody, gb\.up, G\.t, G\.sys\)/.test(msrc));
})();

/* ---- down through a storm (2026-11-22) -----------------------------------
 * Astra: "if you go down through a storm, that should be obvious in the
 * weather changing and the view going from clear to reduced visibility as
 * the density of the cloud increases." The column's own profile first,
 * pure numbers; then a real descent through Weather.aloft. */
console.log('--- down through a storm ---');
(function () {
  var storm = { cloud: 1, thick: 1, storm: 1, low: 0 };
  var span = W.deckSpan(storm);
  var ladder = [];
  for (var a = span.hi + 0.04; a >= 0; a -= 0.005) ladder.push({ a: a, c: W.column(storm, a) });
  var peak = ladder.reduce(function (m, r) { return r.c.density > m.c.density ? r : m; });
  var u = (peak.a - span.lo) / (span.hi - span.lo);
  check('clear air above the anvil', ladder[0].c.density < 0.01, ladder[0].c.density.toFixed(3));
  check('the heart of a storm is a wall', peak.c.density > 0.9 && peak.c.vis < 0.06,
        'density ' + peak.c.density.toFixed(2) + ' vis ' + peak.c.vis.toFixed(3));
  check('and it is low in the cloud, not at the top', u > 0.25 && u < 0.55, u.toFixed(2) + ' of the way up');
  /* THE ONE THE FIRST CUT FAILED: it clipped a storm at 1 the whole way
   * down, so 38 km and 7 km were the same grey. Graded means more than a
   * handful of different values between top and heart. */
  var topHalf = ladder.filter(function (r) { return r.a > peak.a && r.a < span.hi; });
  var rising = topHalf.every(function (r, i) { return i === 0 || r.c.density >= topHalf[i - 1].c.density - 1e-9; });
  var spread = topHalf.length ? topHalf[0].c.density : 1;
  check('going down from the top it only thickens', rising);
  check('and it starts thin', spread < 0.45, 'density near the top ' + spread.toFixed(2));
  check('thinner again toward the base',
        W.column(storm, span.lo + 0.1 * (span.hi - span.lo)).density < peak.c.density * 0.8);
  check('out under the base it is clear to see', W.column(storm, span.lo * 0.5).density < 0.01);
  var tauRise = ladder.every(function (r, i) { return i === 0 || r.c.tau >= ladder[i - 1].c.tau - 1e-9; });
  check('and the cloud over you only grows as you descend', tauRise);
  /* An ordinary deck is thinner than a storm at every height. */
  var deck = { cloud: 1, thick: 1, storm: 0, low: 0 }, ds = W.deckSpan(deck);
  var mid = (ds.lo + ds.hi) / 2;
  check('an ordinary deck is less than a storm', W.column(deck, mid).density < W.column(storm, mid).density);
  /* The low layer lives near the sea and nowhere else. */
  var fog = { cloud: 0, thick: 0, storm: 0, low: 1 };
  check('fog at the sea', W.column(fog, (W.LOW_BASE + W.LOW_TOP) / 2).density > 0.5);
  check('and not up in the deck', W.column(fog, mid).density < 0.01);
})();

/* The same through aloft, on a real world: the stormiest daylit place. */
(function () {
  var sys = null, body = null;
  [1, 2, 3, 4, 5, 6, 7, 8].some(function (sd) {
    var s = Gen.generateSystem(sd);
    var b = s.bodies.filter(function (x) { return x.type === 'terran' && x.atmosphere && x.atmosphere.cloud > 0.3; })[0];
    if (b) { sys = s; body = b; return true; }
    return false;
  });
  check('a terran world to storm on', !!body);
  if (!body) return;
  var t = 4000, st = Sim.bodyState(body, sys, t), air = body.atmosphere;
  function pos(d, alt) {
    return { pos: { x: st.pos.x + d.x * (body.radius + alt), y: st.pos.y + d.y * (body.radius + alt),
                    z: st.pos.z + d.z * (body.radius + alt) } };
  }
  var dayBest = null, nightBest = null;
  for (var i = 0; i < 3000; i++) {
    var z = 1 - 2 * (i + 0.5) / 3000, r = Math.sqrt(1 - z * z), th = i * 2.39996;
    var d = { x: r * Math.cos(th), y: r * Math.sin(th), z: z };
    var w0 = W.aloft(pos(d, 1), sys, t);
    if (!w0) continue;
    var sc = w0.storm * w0.cloud;
    if (w0.day > 0.9 && (!dayBest || sc > dayBest.s)) dayBest = { d: d, s: sc };
    if (w0.day < 0.02 && (!nightBest || sc > nightBest.s)) nightBest = { d: d, s: sc };
  }
  check('a storm by day and a place by night', dayBest && dayBest.s > 0.5 && !!nightBest,
        dayBest ? dayBest.s.toFixed(2) : 'none');
  if (!dayBest) return;
  var top = W.aloft(pos(dayBest.d, 1), sys, t).deckHi;
  var seen = [], gl = [];
  for (var f = 1.15; f >= 0.02; f -= 0.05) {
    var w = W.aloft(pos(dayBest.d, top * f), sys, t);
    seen.push(w.vis); gl.push(w.gloom);
  }
  var minVis = Math.min.apply(null, seen);
  var levels = {};
  seen.forEach(function (v) { levels[v.toFixed(2)] = 1; });
  check('a descent starts and ends able to see', seen[0] > 0.95 && seen[seen.length - 1] > 0.95,
        seen[0].toFixed(2) + ' ... ' + seen[seen.length - 1].toFixed(2));
  check('and goes nearly blind in between', minVis < 0.12, minVis.toFixed(3));
  check('through many shades, not a switch', Object.keys(levels).length >= 8, Object.keys(levels).length + ' distinct');
  check('the light goes as you descend',
        gl.every(function (g, i) { return i === 0 || g >= gl[i - 1] - 1e-9; }));
  var above = W.aloft(pos(dayBest.d, top * 1.1), sys, t);
  check('no rain above the anvil', above.rain < 0.01, above.rain.toFixed(3));
  check('daylight by day', W.aloft(pos(dayBest.d, top * 0.5), sys, t).day > 0.9);
  if (nightBest) check('and dark by night', W.aloft(pos(nightBest.d, top * 0.5), sys, t).day < 0.05);
})();

/* What the canopy and the picture are told to do with it. */
(function () {
  var msrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'main.js'), 'utf8');
  var wf = msrc.slice(msrc.indexOf('function weatherFall('), msrc.indexOf('function weatherFall(') + 4000);
  /* The glass leaves the context in 'lighter'; the wash and the murk must
   * paint over the view, or they add to it and a storm goes white. */
  check('the dark wash and the murk paint over, not add',
        (wf.match(/globalCompositeOperation = 'source-over'/g) || []).length >= 2);
  check('the murk is dark at night', /dayC = wx\.day !== undefined/.test(wf));
  check('a paused strike does not hold the flash', /if \(G\.paused\) lit = 0;/.test(msrc));
  /* The weather is outside the glass and the HUD on it: weather first. */
  var gb = msrc.indexOf('Render.glassBegin(ctx, aperture);\n    /* THE WEATHER FIRST');
  var gb2 = msrc.indexOf('Render.glassBegin(ctx, aperture);\r\n    /* THE WEATHER FIRST');
  var at = gb >= 0 ? gb : gb2;
  check('the weather goes on the glass before the instruments',
        at >= 0 && msrc.indexOf('drawCanopyWeather(ctx, cam, w, h);', at) < msrc.indexOf('Render.drawAttitudeLadder(ctx, cam, G.ship', at));
  var src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'gl.js'), 'utf8');
  /* Per wind-belt layer since 2026-11-22: each layer looks sunward along
   * its own turned frame, and the two are blended like the field is. */
  check('the tops are lit by a look sunward',
        /sClS \+= w \* \(fbm2\(cpL \+ spinAbout\(sT, uSpinAxis, -fRate \* tL\) \* \(@SUN_EPS@ \* @CLOUD_SCALE@\)\) \+ \(v\.x - v\.y\) - @MEAN4@\);/.test(src) &&
        /float clS = @MEAN4@ \+ sClS \* vNorm;/.test(src) &&
        /float topLit = clamp\(1\.0 \+ \(cl - clS\) \* @TOP_SHADE@/.test(src));
  check('the clouds cast shadows', /base \*= 1\.0 - 0\.38 \* maskS \* \(1\.0 - mask\)/.test(src));
  check('thin edges let the ground through', /mask \* \(0\.55 \+ 0\.45 \* thick\)/.test(src));
  check('the low layer is the same field the forecast reads',
        /sLow \+= w \* \(fbm2\(cpL \* @LOW_SCALE@ \+ vec3\(@LOW_OFF@\)\) \* 1\.25 - @MEAN2@ \* 1\.25\);/.test(src) &&
        /fbm2\(c\.x \* ls \+ lo, c\.y \* ls \+ lo, c\.z \* ls \+ lo\) \* 1\.25/.test(
          require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'weather.js'), 'utf8')));
})();

/* ---- vapour off a hull (2026-11-22) --------------------------------------
 * Astra: "contrails on ship leading tips / edges for control surfaces in
 * atmosphere". Lift condenses wet air: it follows the PULL and the WET. */
console.log('--- vapour off a hull ---');
(function () {
  var fast = 0.25, thick = 0.8, wet = 0.9, dry = 0.3;
  var coast = W.vapourOf(0, wet, fast, thick);
  check('coasting (free fall, no lift) lays nothing, however wet', coast.tip === 0 && coast.sheet === 0);
  var wetPull = W.vapourOf(2.7, wet, fast, thick), dryPull = W.vapourOf(2.7, dry, fast, thick);
  check('a hard pull in wet air streams the tips', wetPull.tip > 0.4, wetPull.tip.toFixed(2));
  check('the same pull in dry air does not', dryPull.tip < 0.08, dryPull.tip.toFixed(3));
  check('a gentle 1 g in wet air shows a little', W.vapourOf(1, wet, fast, thick).tip > 0.08);
  check('the sheet over the hull wants a hard pull', W.vapourOf(1.5, wet, fast, thick).sheet === 0 &&
        W.vapourOf(4, wet, fast, thick).sheet > 0.3);
  check('more pull, more vapour', W.vapourOf(4, wet, fast, thick).tip > wetPull.tip);
  check('none standing still in the air', W.vapourOf(4, wet, 0.01, thick).tip === 0);
  check('none at the thin top of the air', W.vapourOf(4, wet, fast, 0.01).tip === 0);
  check('capped at 1', W.vapourOf(20, 1, 2, 5).tip <= 1 && W.vapourOf(20, 1, 2, 5).sheet <= 1);
  /* Humidity is the column's: dry air where a world has no cloud. */
  check('dry air where there is no cloud to be near', W.humidity({ pos: { x: 1e9, y: 0, z: 0 } }, Gen.generateSystem(1), 0) === 0.25);

  var msrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'main.js'), 'utf8');
  check('the tips are laid from her true span', /Sim\.hullBox\(f\.spec \|\| f\.ship\)/.test(msrc) &&
        /layPoint\(f\.key \+ ':tl'/.test(msrc) && /layPoint\(f\.key \+ ':tr'/.test(msrc));
  check('an NPC\'s pull is her velocity change less gravity, smoothed',
        /V\.sub\(acc, Sim\.acceleration\(pos, G\.sys, G\.t\)\)/.test(msrc) && /Math\.min\(1, dt \/ 0\.3\)/.test(msrc));
  check('the pull is what is felt ACROSS the airflow',
        /V\.addScaled\(felt, flow, -V\.dot\(felt, flow\)\)/.test(msrc));
  check('the air\'s wet is looked up twice a second, not every frame', /Math\.abs\(G\.t - hc\.t\) > 0\.5/.test(msrc));
  check('the per-hull caches go with the hull',
        /for \(vk in npcVel\) if \(!alive\[vk\]\) delete npcVel\[vk\];/.test(msrc) &&
        /for \(vk in humCache\) if \(!alive\[vk\]\) delete humCache\[vk\];/.test(msrc));
  var cv = msrc.slice(msrc.indexOf('function drawCanopyVapour('), msrc.indexOf('function drawCanopyVapour(') + 3000);
  check('from the seat it is on the glass, without the glow blur', /ctx\.shadowBlur = 0;/.test(cv));
  check('and under the instruments, with the weather',
        msrc.indexOf('drawCanopyVapour(ctx, cam, w, h);') > 0 &&
        msrc.indexOf('drawCanopyVapour(ctx, cam, w, h);') < msrc.indexOf('Render.drawAttitudeLadder(ctx, cam, G.ship, upRef'));
  check('the sheet is drawn on her hull from outside', /Render\.drawVapourSheet\(ctx, cam, G\.ship, Sim\.hullBox\(G\.ship\)/.test(msrc));
})();

/* ---- a sky in flight (2026-11-22) ---------------------------------------
 * The sky over a port only came on at a port: flying in air anywhere else
 * the screen above the horizon was space - black at noon. */
console.log('--- a sky in flight ---');
(function () {
  var sys = Gen.generateSystem(1), body = null;
  [1, 2, 3, 4, 5, 6].some(function (sd) {
    var s = Gen.generateSystem(sd);
    body = s.bodies.filter(function (x) { return x.type === 'terran' && x.atmosphere; })[0];
    if (body) { sys = s; return true; } return false;
  });
  check('a world with air to fly in', !!body);
  if (!body || !GL.skyOver) return;
  var up = { x: 0, y: 0, z: 1 }, sun = { x: 0, y: 0.5, z: 0.866 };
  var ground = GL.skyOver(body, up, sun), same = GL.skyOver(body, up, sun, null, 1);
  check('thin 1 is the ground\'s own sky', ground[0] === same[0] && ground[2] === same[2]);
  var mid = GL.skyOver(body, up, sun, null, 0.2), high = GL.skyOver(body, up, sun, null, 0.02);
  var lum = function (c) { return c[0] + c[1] + c[2]; };
  check('the sky darkens as the air thins', lum(ground) > lum(mid) && lum(mid) > lum(high),
        lum(ground).toFixed(2) + ' > ' + lum(mid).toFixed(2) + ' > ' + lum(high).toFixed(2));
  check('and lets the stars through near the top', high.lit < 0.25, high.lit.toFixed(2));

  var msrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'main.js'), 'utf8');
  check('the flight sky is thinned by the air left at the eye',
        /Math\.sqrt\(Math\.max\(0, Sim\.airDensity\(atmo\.body, alt\)\) \/ atmo\.body\.atmosphere\.rho0\)/.test(msrc));
  check('a port\'s own sky wins at a port, and none in the map or underground',
        /var flySky = \(!skyPortNow && !mapMode\(\) && !buried/.test(msrc));
  check('no flight sky through a shed roof', /if \(flySky && rock\) \{ flySky = null; groundSkyNow = null; \}/.test(msrc));
  check('the dark wash is light under plain overcast, heavy in a storm',
        /wx\.gloom \* \(0\.30 \+ 0\.45 \* Math\.min\(1, wx\.storm \/ 0\.8\)\)/.test(msrc));
  /* 2026-12-21: the murk was laid over the F2 chart while the hull sat in
   * a cloud deck ("launching from a foggy planet causes this"). */
  var body = function (name) { var i = msrc.indexOf('function ' + name + '('); return msrc.slice(i, msrc.indexOf('\n  }', i)); };
  check('no weather over the orbit map, from outside', /mapMode\(\)\) return;/.test(body('drawOutsideWeather')));
  check('nor through the canopy in the map', /mapMode\(\)\) return;/.test(body('drawCanopyWeather')));
})();

/* ---- whose sun (2026-12-16) ----------------------------------------------
 * Every sun direction in weather.js was taken from sys.root. Round a
 * distant companion that is the OTHER star: a moon of Veis B had its
 * season, its noon and its daylight worked out from Veis A, hundreds of AU
 * off. 112 such worlds with air across kawartha, beaverton and driftwood.
 * Single-star systems must not move by a bit (stars.test.js holds them). */
(function () {
  var Galaxy = require('../src/galaxy.js');
  var V = global.V, g = Galaxy.build('kawartha'), moon = null, msys = null, single = null, ssys = null;
  for (var i = 0; i < g.stars.length && !(moon && single); i++) {
    var sys = Gen.generateSystem(g.stars[i].seed, Galaxy.systemOpts(g, g.stars[i]));
    sys.bodies.forEach(function (b) {
      if (!b.atmosphere || b.type === 'gasGiant' || b.type === 'iceGiant') return;
      var h = b, n = 0;
      while (h.parentBody && h.parentBody.kind !== 'star' && h.parentBody.kind !== 'barycentre' && n++ < 6) h = h.parentBody;
      if (!moon && b.kind === 'moon' && h.parentBody && h.parentBody !== sys.root && h.parentBody.kind === 'star') { moon = b; msys = sys; }
      if (!single && (sys.stars || []).length <= 1 && b.kind === 'planet') { single = b; ssys = sys; }
    });
  }
  check('kawartha has a moon of a companion star, with air', !!moon);
  check('and a single-star world to hold still', !!single);
  if (!moon || !single) return;
  var sun = W.sunOf(moon, msys);
  check('sunOf a companion\'s moon is the companion, not the root', sun.sun !== msys.root && sun.sun.kind === 'star', sun.sun.name + ' (root ' + msys.root.name + ')');
  var t = 1.3e6, bp = Sim.bodyPosition(moon, msys, t), sp = Sim.bodyPosition(sun.sun, msys, t);
  var d = V.sub(sp, bp), l = V.len(d), k = W.spinAxis ? W.spinAxis(moon) : null;
  if (k) check('its subsolar latitude is measured toward its own star',
               Math.abs(W.subsolarLat(moon, msys, t) - Math.asin((d.x * k.x + d.y * k.y + d.z * k.z) / l)) < 1e-12);
  var up = V.norm(d), pos = V.add(bp, V.scale(up, moon.radius));
  check('noon under its own star is daylight', W.dayAt(up, pos, msys, t) > 0.99, W.dayAt(up, pos, msys, t).toFixed(3));
  check('and midnight under it is night', W.dayAt(V.scale(up, -1), V.add(bp, V.scale(up, -moon.radius)), msys, t) < 0.01);
  var sq = W.sunOf(single, ssys);
  check('a single star\'s world: sunOf is the root, as it always was', sq.sun === ssys.root && sq.host === single);
})();

console.log('');
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
