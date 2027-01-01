/* wreck.js - a ship coming apart (2026-12-31).
 *
 * A kill used to be a 0.9 second glow with two rings round it and a handful
 * of generic plates: the hull was deleted and something else was drawn where
 * it had been. Two things are here instead, and both are made from the ship
 * that died:
 *
 *   PIECES  her own mesh, cut into about a dozen parts along ragged seams
 *           and thrown outward from her middle, each tumbling about its own.
 *           At the first instant the pieces ARE the ship, so she is seen to
 *           break rather than to be swapped for debris. The torn edges have
 *           a wall behind them, scorched, with a rim that glows and cools.
 *   FIRE    a flash, a ball of burning gas that boils and cools from white
 *           through orange to soot, a thin shell of light running ahead of
 *           it, embers, and two to five late pops as something else aboard
 *           lets go.
 *
 * WHAT THIS IS NOT is the debris field. Sim.spawnDebris still throws its
 * plates, in sys.canisters, with their salvage and their scanner returns and
 * their scoop. These pieces are a picture: nothing collides with one, nothing
 * reads one, and none is ever saved.
 *
 * ONE GRAVITY EVALUATION A WRECK, not one a piece. The wreck has a centre
 * that falls as a shard does (Sim.stepDebris) and every piece is a straight
 * line and a spin away from it, in closed form. Over the ninety seconds a
 * wreck lasts, the difference in gravity between two pieces a kilometre apart
 * is centimetres. On the ground it is the other way about: the centre is
 * nailed to where she hit and each piece flies its own arc and lies where it
 * lands, also in closed form.
 *
 * ONE CUT PER MODEL, kept on a WeakMap against the mesh. gl.js caches its GPU
 * buffers on the mesh object, so a cut made per kill would upload a dozen new
 * buffers for every ship you ever shot down. The seams of a given hull are
 * therefore always the same; which way the pieces go is hashed off the ship,
 * so a replayed kill throws them the same way (doctrine 1) and no two wrecks
 * match. No random numbers anywhere in the file.
 *
 * TWO PAINTERS, ONE LIST. `lights` works out the fire as a list of billboards
 * relative to the eye; the GPU pass draws them with noise, depth-tested, and
 * paint2D puts the same list on the canvas as gradients.
 */
(function (global) {
  'use strict';
  var V = global.V || (typeof require !== 'undefined' ? require('./vec3.js') : null);
  var RNG = global.RNG || (typeof require !== 'undefined' ? require('./rng.js') : null);

  var PIECES = 13;                 // what a hull is cut into
  var LIFE = 90;                   // seconds of game time: the debris field's own (Sim.DEBRIS_LIFE)
  var MAX_WRECKS = 8;              // drawn at once; the oldest goes first
  var EDGE_MAX = 0.16;             // of her length: longer edges are split before the cut
  var TAU = Math.PI * 2;

  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function smooth(a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  /* Salt first and avalanche after, for the reason sim.js shardHash gives. */
  function hash(id, i) {
    var h = RNG.hashString('wreck|' + i + '|' + id);
    h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995) >>> 0; h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
  }
  /* A direction off two draws, even over the sphere. */
  function dirOf(id, i) {
    var u = hash(id, i + 'u') * 2 - 1, az = hash(id, i + 'a') * TAU, r = Math.sqrt(Math.max(0, 1 - u * u));
    return { x: r * Math.cos(az), y: r * Math.sin(az), z: u };
  }

  /* ---- cutting a hull -----------------------------------------------------
   * Every edge over EDGE_MAX is halved until none is, because a hull's flank
   * can be two triangles as long as she is, and a piece that owned one would
   * be the whole side of her. The midpoint of an edge is the same whichever
   * of its two triangles asks, so the skin stays closed. */
  function split(mesh) {
    var out = [], stack = [], lim2 = 0, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], i, k;
    for (i = 0; i < mesh.f.length; i++) for (k = 0; k < 9; k++) {
      var q = mesh.v[mesh.f[i][k % 3]], ax = (k / 3) | 0;
      if (q[ax] < lo[ax]) lo[ax] = q[ax];
      if (q[ax] > hi[ax]) hi[ax] = q[ax];
    }
    var size = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1e-6);
    lim2 = EDGE_MAX * size; lim2 *= lim2;
    for (i = 0; i < mesh.f.length; i++) {
      var f = mesh.f[i];
      stack.push([mesh.v[f[0]], mesh.v[f[1]], mesh.v[f[2]], (mesh.c && mesh.c[i]) || '#b8c6d8']);
    }
    function d2(a, b) { var x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2]; return x * x + y * y + z * z; }
    function mid(a, b) { return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]; }
    while (stack.length) {
      var t = stack.pop(), a = t[0], b = t[1], c = t[2], ab = d2(a, b), bc = d2(b, c), ca = d2(c, a), m;
      if (Math.max(ab, bc, ca) <= lim2 || out.length > 60000) { out.push(t); continue; }
      if (ab >= bc && ab >= ca) { m = mid(a, b); stack.push([a, m, c, t[3]], [m, b, c, t[3]]); }
      else if (bc >= ca) { m = mid(b, c); stack.push([a, b, m, t[3]], [a, m, c, t[3]]); }
      else { m = mid(c, a); stack.push([a, b, m, t[3]], [m, b, c, t[3]]); }
    }
    return { tris: out, size: size, mid: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2] };
  }

  var CUTS = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  /* { size, pieces: [{ at: [x,y,z], r, mesh, rim }] } in the mesh's own units:
   * `mesh` her plating and the scorched wall behind the tear, `rim` the hot
   * edge alone, which is drawn as long as it is hot. Both about the piece's
   * own middle, so it tumbles about itself. */
  function cut(mesh) {
    if (!mesh || !mesh.f || !mesh.f.length) return null;
    var got = CUTS && CUTS.get(mesh);
    if (got) return got;
    var s = split(mesh), T = s.tris, n = Math.min(PIECES, Math.max(2, T.length >> 2)), seeds = [], i, j, k;
    var id = 'cut|' + (mesh.libId || '') + '|' + mesh.f.length;
    var cen = T.map(function (t) {
      return [(t[0][0] + t[1][0] + t[2][0]) / 3, (t[0][1] + t[1][1] + t[2][1]) / 3, (t[0][2] + t[1][2] + t[2][2]) / 3];
    });
    /* Seeds: each new one is the furthest from those before it of a dozen
     * drawn, which spreads them over her without lining them up. */
    for (i = 0; i < n; i++) {
      var best = null, bd = -1;
      for (j = 0; j < 12; j++) {
        var p = cen[Math.floor(hash(id, i * 12 + j) * cen.length)], near = 1e9;
        for (k = 0; k < seeds.length; k++) near = Math.min(near, Math.hypot(p[0] - seeds[k][0], p[1] - seeds[k][1], p[2] - seeds[k][2]));
        if (near > bd) { bd = near; best = p; }
      }
      seeds.push(best);
    }
    /* The seam is where two seeds are equally near, roughened by a wobble in
     * space so it runs like a tear and not like a saw. */
    var w = s.size * 0.05, fq = 19 / s.size;
    /* And not all alike: two of them hold on to more of her than their share,
     * so what comes out of the fire is a broken back and a scatter of parts
     * rather than a dozen equal lumps. */
    var keep = seeds.map(function (x, q) { return q < 2 ? (0.13 - 0.05 * q) * s.size : 0; });
    var own = cen.map(function (p) {
      var bi = 0, b = 1e9;
      for (var q = 0; q < n; q++) {
        var d = Math.hypot(p[0] - seeds[q][0], p[1] - seeds[q][1], p[2] - seeds[q][2]) +
                w * Math.sin(p[0] * fq + q * 2.4) * Math.cos(p[1] * fq * 1.3 + p[2] * fq * 0.8 + q) - keep[q];
        if (d < b) { b = d; bi = q; }
      }
      return bi;
    });
    var pieces = [];
    for (i = 0; i < n; i++) pieces.push({ sum: [0, 0, 0], count: 0, tris: [], torn: [] });
    var edges = {};
    function key(a) { return Math.round(a[0] * 2e4 / s.size) + ',' + Math.round(a[1] * 2e4 / s.size) + ',' + Math.round(a[2] * 2e4 / s.size); }
    T.forEach(function (t, ti) {
      var P = pieces[own[ti]], c = cen[ti];
      P.tris.push(t); P.count++;
      for (var q = 0; q < 3; q++) P.sum[q] += c[q];
      var ks = [key(t[0]), key(t[1]), key(t[2])];
      for (var e = 0; e < 3; e++) {
        var a = ks[e], b = ks[(e + 1) % 3], ek = a < b ? a + '|' + b : b + '|' + a;
        (edges[ek] = edges[ek] || []).push([own[ti], t[e], t[(e + 1) % 3]]);
      }
    });
    Object.keys(edges).forEach(function (ek) {
      var E = edges[ek], first = E[0][0], cutHere = false;
      for (var q = 1; q < E.length; q++) if (E[q][0] !== first) cutHere = true;
      if (!cutHere) return;
      var done = {};
      E.forEach(function (x) { if (!done[x[0]]) { done[x[0]] = 1; pieces[x[0]].torn.push([x[1], x[2]]); } });
    });
    var made = [];
    pieces.forEach(function (P, pi) {
      if (!P.count) return;
      var at = [P.sum[0] / P.count, P.sum[1] / P.count, P.sum[2] / P.count], r = 0;
      var body = { v: [], f: [], c: [] }, rim = { v: [], f: [], c: [] };
      function put(m, a, b, c, col) {
        var o = m.v.length;
        m.v.push([a[0] - at[0], a[1] - at[1], a[2] - at[2]], [b[0] - at[0], b[1] - at[1], b[2] - at[2]], [c[0] - at[0], c[1] - at[1], c[2] - at[2]]);
        m.f.push([o, o + 1, o + 2]); m.c.push(col);
      }
      P.tris.forEach(function (t) {
        /* Her lamps are out: a lit window on a torn-off tail is a lamp with
         * no ship behind it. */
        put(body, t[0], t[1], t[2], t[3].charAt(0) === '!' ? '#2b2d31' : t[3]);
        for (var q = 0; q < 3; q++) r = Math.max(r, Math.hypot(t[q][0] - at[0], t[q][1] - at[1], t[q][2] - at[2]));
      });
      /* The wall behind the tear: from the torn edge in toward the middle,
       * how far wobbling along it, so the hull has a thickness and the break
       * has a depth. The outer lip of it is the part that glows. */
      function inward(a, f) { return [a[0] + (at[0] - a[0]) * f, a[1] + (at[1] - a[1]) * f, a[2] + (at[2] - a[2]) * f]; }
      P.torn.forEach(function (e) {
        var a = e[0], b = e[1];
        function deep(p) { return 0.22 + 0.34 * hash('deep' + pi, key(p)); }
        var a1 = inward(a, 0.07), b1 = inward(b, 0.07), a2 = inward(a, deep(a)), b2 = inward(b, deep(b));
        put(body, a1, b1, b2, '#221d1a'); put(body, a1, b2, a2, '#2c2521');
        put(rim, a, b, b1, '!#ff8a2e'); put(rim, a, b1, a1, '!#ff6a1c');
      });
      made.push({ at: at, r: r, mesh: body, rim: rim.f.length ? rim : null });
    });
    var out = { size: s.size, mid: s.mid, pieces: made };
    if (CUTS) CUTS.set(mesh, out);
    return out;
  }

  /* ---- a wreck --------------------------------------------------------------
   * `ship` is a traffic spec (with its `live` place) or the player's own ship.
   * `blast` is the entry its killer has already pushed on G.explosions: it is
   * given the fire's longer life and this wreck to follow, so everything that
   * walks that list goes on working. `opts.ground` for one that hit a world. */
  function from(G, sys, ship, blast, t, opts) {
    if (!G || !ship) return null;
    opts = opts || {};
    var L = ship.live || ship;
    if (!L.pos) return null;
    var R = global.Render, own = !!opts.own;
    var fwd = V.norm(L.fwd || { x: 0, y: 0, z: 1 }), up = L.up || { x: 0, y: 1, z: 0 };
    if (Math.abs(V.dot(fwd, V.norm(up))) > 0.999) up = Math.abs(fwd.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
    var right = L.right ? V.norm(L.right) : V.norm(V.cross(fwd, up));
    up = V.norm(V.sub(up, V.scale(fwd, V.dot(up, fwd))));
    var len = Math.max(0.004, own ? (R && R.hullLength ? R.hullLength(ship) : 0.025) : (ship.size || 0.06));
    var w = {
      id: String(ship.id || ship.name || ship.reg || 'wreck') + (own ? '|' + Math.floor(t) : ''), sys: sys, len: len,
      /* What Render.wreckMesh needs to find the model she was drawn with. */
      own: own, kind: ship.hullClass || ship.cls || 'courier', sizeLetter: L.sizeLetter || ship.sizeLetter || null, ship: ship,
      fwd: V.clone(fwd), up: V.clone(up), right: V.clone(right),
      pos: V.clone(L.pos), vel: V.clone(L.vel || { x: 0, y: 0, z: 0 }),
      t: t, at: blast ? blast.at : null, expires: t + LIFE, domId: null, ground: null
    };
    var S = global.Sim;
    if (opts.ground) w.ground = opts.ground;      // { up, g (km/s^2), ship, h }
    else if (S && S.dominantBody) { var d = S.dominantBody(w.pos, sys, t); w.domId = d ? d.id : null; }
    /* How hard. A big ship holds more and has further to go to look apart:
     * about 20 m/s for a 40 m hull and 60 for a 350 m one. */
    w.kick = 0.020 * Math.sqrt(clamp(len / 0.04, 0.2, 40));
    G.wrecks = (G.wrecks || []).filter(function (x) { return x.sys === sys; });
    G.wrecks.push(w);
    while (G.wrecks.length > MAX_WRECKS) G.wrecks.shift();
    if (blast) { blast.wreck = w; blast.life = fireLife(len) * 1000; }
    return w;
  }
  function fireLife(len) { return 4.2 + 2.6 * clamp(len / 0.35, 0, 1); }

  function step(G, sys, t, dt) {
    var list = G.wrecks;
    if (!list || !list.length) return;
    G.wrecks = list.filter(function (w) {
      if (w.sys !== sys) return false;
      /* A crash lies where it is until its pilot is given another ship. */
      if (w.ground) {
        var s = w.ground.ship;
        if (G.ship !== s || !s.landed || !s.crashed) return false;
        /* The ground turns, and she lies on it. */
        w.pos = s.pos; w.vel = s.vel; w.fwd = s.fwd; w.up = s.up; w.right = s.right || V.norm(V.cross(s.fwd, s.up));
        if (w.ground.of) w.ground.up = V.norm(V.sub(s.pos, w.ground.of(t)));
        return true;
      }
      if (t >= w.expires || t < w.t) return false;
      if (dt > 0 && global.Sim) global.Sim.stepDebris(w, sys, t, dt);
      return true;
    });
  }
  /* The wreck your own crashed ship has become, if there is one. */
  function ofCrash(G, ship) {
    var l = G.wrecks || [];
    for (var i = 0; i < l.length; i++) if (l[i].ground && l[i].ground.ship === ship) return l[i];
    return null;
  }

  function turn(v, ax, c, s) {      // v about the unit axis ax
    var d = V.dot(v, ax) * (1 - c), x = V.cross(ax, v);
    return { x: v.x * c + x.x * s + ax.x * d, y: v.y * c + x.y * s + ax.y * d, z: v.z * c + x.z * s + ax.z * d };
  }
  /* Where piece `i` is and how it lies, `t` in game time. */
  function pieceAt(w, C, i, t) {
    var P = C.pieces[i], k = w.len, age = Math.max(0, t - w.t), id = w.id;
    var a = [P.at[0] - C.mid[0], P.at[1] - C.mid[1], P.at[2] - C.mid[2]];
    var l = Math.hypot(a[0], a[1], a[2]) || 1, j = dirOf(id, i);
    /* Outward from her middle, knocked off that line a little. */
    var d = V.norm({ x: a[0] / l + j.x * 0.45, y: a[1] / l + j.y * 0.45, z: a[2] / l + j.z * 0.45 });
    var out = V.add(V.add(V.scale(w.right, d.x), V.scale(w.up, d.y)), V.scale(w.fwd, d.z));
    /* Small pieces go faster, and nothing goes at quite the same speed: a
     * field that stretches is an explosion, a shell that grows is a balloon. */
    var v = w.kick * (0.35 + 1.1 * hash(id, i + 'v')) * clamp(0.32 * C.size / Math.max(P.r, 1e-6), 0.6, 1.6);
    var home = V.add(V.add(V.scale(w.right, P.at[0] * k), V.scale(w.up, P.at[1] * k)), V.scale(w.fwd, P.at[2] * k));
    var spinT = age, off;
    if (w.ground) {
      var g = w.ground, u = g.up, h = V.dot(home, u), flat = V.sub(out, V.scale(u, V.dot(out, u)));
      var vu = v * (0.35 + 0.9 * hash(id, i + 'h')), rest = -(g.h || 0) + P.r * k * 0.35;
      /* Up, over and down, and lying where it lands: h + vu t - g t^2/2 = rest. */
      var land = (vu + Math.sqrt(vu * vu + 2 * g.g * Math.max(0, h - rest))) / Math.max(g.g, 1e-6);
      var s = Math.min(age, land), hs = s < land ? h + vu * s - 0.5 * g.g * s * s : Math.min(h, rest);
      off = V.add(V.addScaled(home, flat, v * 0.8 * s), V.scale(u, hs - h));
      spinT = s;
    } else off = V.addScaled(home, out, v * age);
    var ax = dirOf(id, i + 's'), rate = (0.25 + 1.5 * hash(id, i + 'r')) * clamp(Math.sqrt(0.05 / k), 0.25, 1.3);
    var c = Math.cos(rate * spinT), sn = Math.sin(rate * spinT);
    return { pos: V.add(w.pos, off), right: turn(w.right, ax, c, sn), up: turn(w.up, ax, c, sn), fwd: turn(w.fwd, ax, c, sn) };
  }
  /* The time a wreck's pieces run on. The game's, except on the ground: a
   * crashed ship stops the game's clock (main.js, until you respawn), and on
   * that one the pieces hung where they started for ever. */
  function timeOf(w, t, nowMs) { return w.ground && w.at !== null ? w.t + Math.max(0, nowMs - w.at) / 1000 : t; }
  /* How hot a torn edge still is, 1 to 0. */
  function heatAt(age) { return age < 0 ? 0 : Math.exp(-age / 7); }

  /* ---- the fire -------------------------------------------------------------
   * A list of lights, each { p (km from the eye), r (km), kind, heat, a, seed,
   * grow } and embers with a tail `q`. Ages run on the wall clock, as every
   * other flash in the game does; where it is runs on the game's. */
  var GAS = 0, GLOW = 1, SHELL = 2, EMBER = 3;
  function lights(ex, eye, t, nowMs, out) {
    var w = ex.wreck, L = w.len, id = w.id, sec = (nowMs - ex.at) / 1000, life = ex.life / 1000;
    if (!(sec >= 0) || sec >= life) return out;
    var o = V.sub(w.pos, eye), u = w.ground ? w.ground.up : null, i, h, d;
    var slow = Math.sqrt(clamp(L / 0.05, 0.5, 12));       // a big fire boils slower
    var s = sec / slow, R = L * 2.6;
    function lift(dir) {                                  // nothing burns down into the ground
      if (!u) return dir;
      var k = V.dot(dir, u);
      return k < 0 ? V.addScaled(dir, u, -1.6 * k) : dir;
    }
    /* THE FLASH, out to twenty times her length for a fifth of a second:
     * this, not the ball, is what a kill looks like from ten kilometres. */
    var fl = Math.exp(-sec * 5.5);
    if (fl > 0.01) out.push({ p: o, r: L * (6 + 14 * fl), kind: GLOW, heat: 1, a: 0.85 * fl, seed: 0, min: 26 * fl });
    /* THE LIGHT OF THE BALL on the gas round it, dying with it. */
    var warm = Math.exp(-s * 1.5);
    if (warm > 0.02) out.push({ p: o, r: R * (1.5 + 0.9 * smooth(0, 1, s)), kind: GLOW, heat: 0.42, a: 0.55 * warm, seed: 0, min: 5 * warm });
    /* THE BALL: gas thrown out fast and stopping, hot in the middle longest. */
    var reach = 1 - Math.exp(-s * 2.6);
    for (i = 0; i < 13; i++) {
      h = hash(id, 'g' + i); d = lift(dirOf(id, 'g' + i));
      var far = i < 3 ? 0.12 : 0.35 + 0.65 * h;
      var T = 1.12 * Math.exp(-s * (0.75 + 0.95 * far)), a = smooth(0, 0.05, sec) * smooth(0.02, 0.34, T) * (1 - smooth(0.72, 1, sec / life));
      if (a < 0.01) continue;
      out.push({ p: V.addScaled(o, d, R * far * reach), r: R * (0.24 + 0.52 * reach) * (0.75 + 0.5 * hash(id, 'q' + i)), kind: GAS,
                 heat: clamp(T, 0, 1), a: a * 0.9, seed: h * 40 + i, grow: s });
    }
    /* THE SHELL, thin, outrunning everything and gone in a second. */
    var sh = sec / (0.85 * Math.sqrt(slow));
    if (sh < 1) out.push({ p: o, r: L * (1.5 + 17 * (1 - Math.pow(1 - sh, 2.2))), kind: SHELL, heat: 0.8, a: 0.85 * Math.pow(1 - sh, 1.7), seed: 0 });
    /* LATE POPS: a tank, a magazine, whatever was still holding. */
    var pops = 2 + Math.floor(hash(id, 'pops') * 4);
    for (i = 0; i < pops; i++) {
      var at0 = slow * (0.28 + 1.7 * hash(id, 'pt' + i)), ps = sec - at0;
      if (ps < 0 || ps > 0.9) continue;
      d = lift(dirOf(id, 'p' + i));
      var pp = V.addScaled(o, d, L * (0.4 + 1.5 * hash(id, 'pr' + i)) * (0.5 + reach)), pk = Math.exp(-ps * 5);
      out.push({ p: pp, r: L * (0.8 + 2.6 * pk), kind: GLOW, heat: 0.75, a: 0.9 * pk, seed: 0, min: 5 * pk });
      out.push({ p: pp, r: L * (0.25 + 0.75 * (1 - pk)), kind: GAS, heat: clamp(1.1 * pk + 0.12, 0, 1), a: smooth(0.9, 0.5, ps) * 0.9, seed: 60 + i * 7, grow: ps });
    }
    /* EMBERS, each a streak as long as it goes in a twelfth of a second. */
    for (i = 0; i < 46; i++) {
      h = hash(id, 'e' + i);
      var el = slow * (0.7 + 1.9 * hash(id, 'l' + i));
      if (sec > el) continue;
      d = lift(dirOf(id, 'e' + i));
      var ev = L * (2.0 + 6.5 * h * h) / slow, x = ev * sec, tail = Math.min(x, ev * 0.085 * slow), k = 1 - sec / el;
      var P1 = V.addScaled(o, d, x);
      if (u) P1 = V.addScaled(P1, u, -Math.min(0.5 * w.ground.g * sec * sec, Math.max(0, V.dot(V.sub(P1, o), u))));
      out.push({ p: P1, q: V.addScaled(P1, d, -tail), r: L * (0.012 + 0.02 * hash(id, 'w' + i)), kind: EMBER, heat: 0.35 + 0.6 * k, a: Math.min(1, k * 1.6), seed: 0 });
    }
    return out;
  }
  /* Black to white by way of red and orange; `h` from 0 to 1. */
  function fireColour(h) {
    return [clamp(h * 2.6 - 0.16, 0, 1), clamp(h * 1.75 - 0.42, 0, 1), clamp(h * 2.1 - 1.12, 0, 1)];
  }

  /* ---- on the GPU ------------------------------------------------------------ */
  var F = 9, CAP = 6 * 90 * MAX_WRECKS, buf = null, n = 0;
  var VERT = [
    '#version 300 es',
    'in vec3 aPos; in vec2 aUV; in vec4 aK;',
    'uniform vec3 uRight, uUp, uFwd;',
    'uniform float uFlen, uNear;',
    'uniform vec2 uCenterPx, uViewportPx;',
    /* Flat: the kind and the seed ride in one number, and interpolated it came
     * back a hair under itself, which made triangles of the gas into ember. */
    'out vec2 vUV; flat out vec4 vK; out float vDepth;',
    'void main() {',
    '  vUV = aUV; vK = aK;',
    /* The mesh pass's own projection and depth, as plasma.js has it. */
    '  float depth = dot(aPos, uFwd);',
    '  vDepth = depth;',
    '  vec2 c2 = uCenterPx * 2.0 / uViewportPx;',
    '  vec2 s = vec2(dot(aPos, uRight), dot(aPos, uUp)) * (2.0 * uFlen) / uViewportPx;',
    '  gl_Position = vec4((c2.x - 1.0) * depth + s.x, (1.0 - c2.y) * depth + s.y, depth - 2.0 * uNear, depth);',
    '}'
  ].join('\n');
  var FRAG = [
    '#version 300 es',
    'precision highp float;',
    'in vec2 vUV; flat in vec4 vK; in float vDepth;',   // vK: kind + seed*8, heat, alpha, growth
    'uniform float uNear, uInvLogRange;',
    'out vec4 frag;',
    'float h2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }',
    'float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);',
    '  return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y); }',
    'vec3 fire(float h) { return clamp(vec3(h * 2.6 - 0.16, h * 1.75 - 0.42, h * 2.1 - 1.12), 0.0, 1.0); }',
    'void main() {',
    '  gl_FragDepth = clamp(log2(max(uNear, vDepth) / uNear) * uInvLogRange, 0.0, 1.0);',
    '  float kind = mod(vK.x, 8.0), seed = floor(vK.x / 8.0), r = length(vUV);',
    '  if (kind < 0.5) {',
    /* BURNING GAS. The edge is eaten into by the same noise that carries the
     * heat, so the cool parts are the thin parts and it boils rather than
     * wobbles. Soot covers what is behind it; light is added to it. */
    '    if (r > 1.0) discard;',
    '    vec2 q = vUV * 2.1 + vec2(seed * 3.7, seed * 1.9);',
    '    vec2 wv = vec2(vn(q + vK.w * 0.5), vn(q + 9.2 - vK.w * 0.4)) - 0.5;',
    '    q += wv * 1.5;',
    '    float m = vn(q * 1.3 - normalize(vUV + 1e-4) * vK.w * 0.35) * 0.52 + vn(q * 2.9 + 4.0) * 0.30 + vn(q * 6.3 + 8.0) * 0.18;',
    '    float body = smoothstep(0.0, 0.42, (1.0 - r) + (m - 0.5) * 1.05 - 0.10) * smoothstep(1.0, 0.86, r);',
    '    float heat = vK.y * (0.42 + 1.15 * m) * (0.62 + 0.38 * body);',
    '    vec3 c = fire(heat) * (0.55 + 1.1 * heat);',
    '    float a = body * vK.z;',
    '    frag = vec4((c + vec3(0.012, 0.010, 0.009)) * a, a * mix(0.75, 0.35, clamp(heat, 0.0, 1.0)));',
    '  } else if (kind < 1.5) {',
    '    float g = max(0.0, exp(-4.5 * r * r) - 0.0111) + 0.9 * exp(-38.0 * r * r);',
    '    frag = vec4(mix(fire(vK.y), vec3(1.0, 0.93, 0.82), smoothstep(0.7, 1.0, vK.y)) * g * vK.z, 0.0);',
    '  } else if (kind < 2.5) {',
    /* A thin sphere of gas: bright where the eye looks along it. */
    '    float e = r < 1.0 ? pow(r, 14.0) * smoothstep(1.0, 0.985, r) : 0.0;',
    '    frag = vec4(vec3(1.0, 0.74, 0.46) * (e * 0.75 + 0.035 * step(r, 1.0)) * vK.z, 0.0);',
    '  } else {',
    '    float x = 1.0 - vUV.x * vUV.x, l = clamp(vUV.y, 0.0, 1.0);',
    '    frag = vec4(fire(vK.y) * 1.3 * x * l * vK.z, 0.0);',
    '  }',
    '}'
  ].join('\n');

  function corner(p, u, v, k0, L, bias) {
    var o = n * F, s = bias;
    buf[o] = p.x * s; buf[o + 1] = p.y * s; buf[o + 2] = p.z * s; buf[o + 3] = u; buf[o + 4] = v;
    buf[o + 5] = k0; buf[o + 6] = L.heat; buf[o + 7] = L.a; buf[o + 8] = L.grow || 0;
    n++;
  }
  function put(L, cam) {
    if (n + 6 > CAP) return;
    var dist = V.len(L.p) || 1e-6, k0 = L.kind + 8 * Math.floor(L.seed || 0), A, B, C, D;
    var px = dist / cam.flen;                              // km to a pixel there
    if (L.kind === EMBER) {
      var ax = V.sub(L.p, L.q), side = V.cross(ax, L.p), sl = V.len(side);
      if (!(sl > 1e-12)) return;
      var hw = Math.max(L.r, 0.75 * px); side = V.scale(side, hw / sl);
      A = V.add(L.q, side); B = V.sub(L.q, side); C = V.sub(L.p, side); D = V.add(L.p, side);
      corner(A, 1, 0, k0, L, 1); corner(B, -1, 0, k0, L, 1); corner(C, -1, 1, k0, L, 1);
      corner(A, 1, 0, k0, L, 1); corner(C, -1, 1, k0, L, 1); corner(D, 1, 1, k0, L, 1);
      return;
    }
    var r = Math.max(L.r, (L.min || 0) * px);
    var X = V.scale(cam.r, r), Y = V.scale(cam.u, r);
    /* Gas stands a little toward the eye from where it is (scaled along the
     * line of sight, so its picture does not move): a flat card through the
     * middle of a tumbling hull shows as a straight line across it. */
    var bias = L.kind === GAS ? Math.max(0.5, 1 - 0.6 * r / dist) : L.kind === GLOW ? Math.max(0.5, 1 - 0.3 * r / dist) : 1;
    A = V.sub(V.sub(L.p, X), Y); B = V.sub(V.add(L.p, X), Y); C = V.add(V.add(L.p, X), Y); D = V.add(V.sub(L.p, X), Y);
    corner(A, -1, -1, k0, L, bias); corner(B, 1, -1, k0, L, bias); corner(C, 1, 1, k0, L, bias);
    corner(A, -1, -1, k0, L, bias); corner(C, 1, 1, k0, L, bias); corner(D, -1, 1, k0, L, bias);
  }
  /* Every ship's fire this frame, furthest first inside each. */
  function gather(G, cam, t, nowMs) {
    var all = [];
    (G.explosions || []).forEach(function (ex) { if (ex.wreck && ex.wreck.sys === G.sys) lights(ex, cam.eye, t, nowMs, all); });
    all.forEach(function (l) { l.z = V.dot(l.p, cam.f); });
    /* Gas covers what is behind it, so back to front; light adds, any order. */
    return all.filter(function (l) { return l.z > -l.r; }).sort(function (a, b) { return b.z - a.z; });
  }

  var gl = null, prog = null, uni = null, vao = null, vbo = null, failed = false, registered = false, queued = null;
  function setup(g, env) {
    if (gl === g && prog) return true;
    if (failed) return false;
    try {
      gl = g;
      prog = env.link(gl, VERT, FRAG, 'ship fire');
      uni = env.uniforms(gl, prog, ['uRight', 'uUp', 'uFwd', 'uFlen', 'uNear', 'uInvLogRange', 'uCenterPx', 'uViewportPx']);
      vao = gl.createVertexArray(); vbo = gl.createBuffer();
      gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, F * CAP * 4, gl.DYNAMIC_DRAW);
      [['aPos', 3, 0], ['aUV', 2, 3], ['aK', 4, 5]].forEach(function (a) {
        var l = gl.getAttribLocation(prog, a[0]);
        if (l < 0) return;
        gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, a[1], gl.FLOAT, false, F * 4, a[2] * 4);
      });
      gl.bindVertexArray(null);
      return true;
    } catch (e) {
      failed = true; prog = null;
      if (global.console) console.error(e.message + '\n(a ship\'s fire is drawn on the canvas instead)');
      return false;
    }
  }
  function draw(g, env) {
    var q = queued; queued = null;
    if (!q || !q.n || !setup(g, env)) return;
    var cam = q.cam;
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.colorMask(true, true, true, false);                // its halo is its own, kept out of the glow mask
    gl.useProgram(prog);
    gl.uniform3f(uni.uRight, cam.r.x, cam.r.y, cam.r.z);
    gl.uniform3f(uni.uUp, cam.u.x, cam.u.y, cam.u.z);
    gl.uniform3f(uni.uFwd, cam.f.x, cam.f.y, cam.f.z);
    gl.uniform1f(uni.uFlen, cam.flen);
    gl.uniform2f(uni.uCenterPx, cam.cx, cam.cy);
    gl.uniform2f(uni.uViewportPx, env.vw, env.vh);
    gl.uniform1f(uni.uNear, env.near); gl.uniform1f(uni.uInvLogRange, env.invLogRange);
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, buf.subarray(0, q.n * F));
    gl.drawArrays(gl.TRIANGLES, 0, q.n);
    gl.bindVertexArray(null);
    gl.colorMask(true, true, true, true); gl.depthMask(true);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }
  /* Queue the frame's fires for the GPU. False if it cannot take them. */
  function queue(G, cam, t, nowMs) {
    var W = global.GLWorld;
    if (failed || !W || !W.available || !W.addPass) return false;
    if (!registered) { W.addPass(draw, 'world'); registered = true; }
    n = 0; queued = null;
    var all = gather(G, cam, t, nowMs);
    if (!all.length) return true;
    if (!buf) buf = new Float32Array(F * CAP);
    for (var i = 0; i < all.length; i++) put(all[i], cam);
    queued = { n: n, cam: { r: cam.r, u: cam.u, f: cam.f, flen: cam.flen, cx: cam.cx, cy: cam.cy } };
    return true;
  }

  /* ---- on the canvas --------------------------------------------------------- */
  function css(c, a) { return 'rgba(' + Math.round(255 * c[0]) + ',' + Math.round(255 * c[1]) + ',' + Math.round(255 * c[2]) + ',' + clamp(a, 0, 1).toFixed(3) + ')'; }
  function paint2D(ctx, G, cam, t, nowMs) {
    var all = gather(G, cam, t, nowMs), drew = 0;
    if (!all.length) return 0;
    ctx.save();
    all.forEach(function (l) {
      var p = cam.project(V.add(l.p, cam.eye));
      if (!p) return;
      var c = fireColour(l.heat), r = Math.max(l.r * p.scale, l.min || 0);
      if (p.x < -r || p.y < -r || p.x > cam.w + r || p.y > cam.h + r) return;
      ctx.globalCompositeOperation = l.kind === GAS ? 'source-over' : 'lighter';
      if (l.kind === EMBER) {
        var q = cam.project(V.add(l.q, cam.eye));
        if (!q) return;
        ctx.strokeStyle = css(c, l.a); ctx.lineWidth = Math.max(1, r);
        ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(p.x, p.y); ctx.stroke();
      } else if (l.kind === SHELL) {
        if (r > 4000) return;
        ctx.strokeStyle = css([1, 0.74, 0.46], l.a * 0.6); ctx.lineWidth = Math.max(1, Math.min(10, r * 0.02));
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.stroke();
      } else {
        if (!(r > 0.5)) return;
        r = Math.min(r, 4000);
        var g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r), core = fireColour(Math.min(1, l.heat * 1.35));
        g.addColorStop(0, css(core, l.a)); g.addColorStop(0.45, css(c, l.a * (l.kind === GAS ? 0.7 : 0.3))); g.addColorStop(1, css(c, 0));
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill();
      }
      drew++;
    });
    ctx.restore();
    return drew;
  }

  var Wreck = {
    PIECES: PIECES, LIFE: LIFE, MAX_WRECKS: MAX_WRECKS,
    cut: cut, from: from, step: step, ofCrash: ofCrash, pieceAt: pieceAt, timeOf: timeOf, heatAt: heatAt, fireLife: fireLife,
    lights: lights, fireColour: fireColour, queue: queue, paint2D: paint2D,
    KIND: { GAS: GAS, GLOW: GLOW, SHELL: SHELL, EMBER: EMBER }
  };
  global.Wreck = Wreck;
  if (typeof module !== 'undefined' && module.exports) module.exports = Wreck;
})(typeof window !== 'undefined' ? window : globalThis);
