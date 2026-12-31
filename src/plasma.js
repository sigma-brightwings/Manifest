/* plasma.js - the glow round a ship meeting air at speed, and the trail she
 * leaves in the sky (2026-12-29).
 *
 * It was a campfire on the hull: a round glow, a white cap and a tail of
 * soft blobs that stopped 2.6 ship lengths back, one colour scale for every
 * world, and nothing left behind. What a re-entry looks like, from footage
 * and from what observers on the ground wrote down (the Shuttle's passes,
 * the sample capsules' spectra):
 *
 *   SHOCK   a thin bright skin of gas standing just off whatever side of
 *           her meets the air. Brightest where it is met square on, and at
 *           the limb, where the eye looks along the layer.
 *   WAKE    the gas slides off her widest point, closes to a neck about a
 *           body's width behind her, and only then spreads, slowly (the
 *           cube root of the distance, as turbulent wakes do).
 *   TRAIL   it stays where it was made. It dims as the gas cools, comes up
 *           again a second or two after she has gone by, and fades over the
 *           better part of a minute, wider and more bent by the winds.
 *   COLOUR  is what the air is made of and how fast she is going: orange
 *           whitening with speed in nitrogen and oxygen, with a pale green
 *           trail, blue-violet in carbon dioxide (cyanogen and carbon),
 *           magenta in hydrogen (its red and blue lines).
 *   SPARKS  burning crumbs of the hull or its shield, once she is taking
 *           heat faster than she can shed it.
 *
 * Air has to be torn apart to shine, so none of it shows below about a
 * kilometre a second however thick the air: the hull's own heat (gl.js,
 * uGlow) is a different light and is untouched. Nothing here feeds back
 * into the flight, the heat or the damage. It reads Sim and draws.
 *
 * TWO PAINTERS, ONE SHAPE. `samples` works out the trail as a string of
 * points with a width, a colour and a brightness, in doubles, relative to
 * the eye. With the GPU they become ribbons that turn to face the eye, in
 * one buffer and one draw call for every ship in view, depth-tested so a
 * trail goes behind a hull or a world. Without it `paint2D` strokes the
 * same points on the canvas.
 *
 * No random numbers: the ragged edges, the bends and the sparks are hashes
 * of the ship and of when each piece was laid.
 */
(function (global) {
  'use strict';
  var V = global.V;

  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function smooth(a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function hash(n) { var s = Math.sin(n * 12.9898 + 4.1414) * 43758.5453; return s - Math.floor(s); }
  function hashKey(s) { var h = 2166136261; s = String(s); for (var i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return ((h >>> 0) % 9973) / 9.973; }

  /* ---- what each air burns like ------------------------------------------
   * slow / fast: the shock layer and the wake just behind her, at the speed
   * it first shows and at the speed the gas is fully torn apart. trail: what
   * is left glowing in the sky. All of it linear light, before the exposure
   * in `tone` (so a colour whitens as it gets brighter, as it does on film). */
  var AIRS = {
    nitrogen: { slow: [1.00, 0.30, 0.06], fast: [1.00, 0.40, 0.21], trail: [0.50, 0.62, 0.34] },
    carbon:   { slow: [0.95, 0.42, 0.26], fast: [0.52, 0.50, 1.00], trail: [0.26, 0.42, 0.74] },
    hydrogen: { slow: [1.00, 0.26, 0.24], fast: [1.00, 0.28, 0.52], trail: [0.72, 0.15, 0.30] },
    sulphur:  { slow: [1.00, 0.46, 0.14], fast: [0.66, 0.58, 0.96], trail: [0.36, 0.42, 0.78] },
    methane:  { slow: [0.98, 0.38, 0.22], fast: [0.70, 0.42, 1.00], trail: [0.42, 0.34, 0.74] }
  };
  /* From the words the spectrograph gives (generate.js composition). The
   * first gas named is the one there is most of; a moon's air has no words
   * and is taken as nitrogen, like the one moon with thick air we know. */
  function airOf(body) {
    var c = String((body && body.composition) || '').toLowerCase();
    if (/^hydrogen/.test(c)) return 'hydrogen';
    if (/sul(f|ph)ur/.test(c)) return 'sulphur';
    if (/methane/.test(c)) return 'methane';
    if (/^(a )?thin (carbon dioxide|co2)/.test(c)) return 'carbon';
    return 'nitrogen';
  }

  /* ---- how hard she is burning -------------------------------------------
   * glow is the hull's own 0..1 (sim.js reentryGlow, from the air alone);
   * show is how much of the gas is lit, ion how far it has been torn apart. */
  var FIRST_LIGHT = 0.9, FULL_LIGHT = 2.4;     // km/s through the air
  var TORN = 7;                                // km/s: colours are all the gas's own by here
  function vis(glow) { return smooth(0.04, 0.34, glow); }     // the first wisp of air is a wisp of light
  function burning(glow, speed) {
    var show = vis(glow) * smooth(FIRST_LIGHT, FULL_LIGHT, speed);
    return { glow: glow, speed: speed, show: show, ion: smooth(1.5, TORN, speed), power: show * (0.04 + 0.96 * Math.pow(glow, 1.6)) };
  }
  function glowOf(body, rho, speed) {
    var S = global.Sim, k = S.HEAT_K || 4;
    if (S.heatK) k = S.heatK(body);
    return clamp(Math.sqrt(k * Math.sqrt(rho) * speed * speed * speed / (S.GLOW_REFERENCE || 220)), 0, 1);
  }

  /* ---- her shape in the flow ----------------------------------------------
   * The ellipsoid inside her box: how far she reaches along any direction.
   * One formula covers nose-first, belly-first and everything between. */
  function reach(ship, box, n) {
    var a = V.dot(ship.right, n) * box[0] / 2, b = V.dot(ship.up, n) * box[1] / 2, c = V.dot(ship.fwd, n) * box[2] / 2;
    return Math.sqrt(a * a + b * b + c * c);
  }
  function across(ship, w) {
    var a = V.addScaled(ship.right, w, -V.dot(ship.right, w));
    if (V.len(a) < 0.3) a = V.addScaled(ship.up, w, -V.dot(ship.up, w));
    a = V.norm(a);
    return { a: a, b: V.cross(w, a) };
  }

  /* ---- the trails, laid down ----------------------------------------------
   * Like the contrails (main.js layPoint): points at places in the air, each
   * carried by the air it was laid in. One every STEP of game time, so the
   * frame rate and the time warp do not change what is left. */
  var STEP = 0.5;                  // s between points
  var LIFE_MAX = 46;               // s, the biggest ship at her hottest
  var MAX_PTS = 110, MAX_TRAILS = 12;

  function store(G) {
    if (!G.plasma || G.plasma.sys !== G.sys) G.plasma = { sys: G.sys, by: {}, order: [], clock: 0 };
    return G.plasma;
  }
  function lifeOf(b, half) {
    return clamp((5 + 27 * b.ion) * (0.45 + 0.55 * b.glow) * clamp(Math.pow(half / 0.008, 0.3), 0.8, 1.45), 3, LIFE_MAX);
  }
  /* One ship, this frame. `f`: { key, ship (pos, right, up, fwd), box, body,
   * flow (unit, the way she goes through the air), speed, glow, drift } */
  function lay(G, f) {
    var st = store(G), tr = st.by[f.key], b = burning(f.glow, f.speed);
    if (!tr && !(b.power > 0.004)) return null;
    var ax = across(f.ship, f.flow), half = Math.sqrt(reach(f.ship, f.box, ax.a) * reach(f.ship, f.box, ax.b));
    if (tr && tr.pts.length) {
      /* A rail recomputed, a jump, a load: she is somewhere she cannot have
       * flown to, and a trail there would be a line across the sky. */
      var q = tr.pts[tr.pts.length - 1], dt = G.t - q.t;
      var been = V.dist(f.ship.pos, V.addScaled(q.p, q.v, dt));
      if (dt < -1e-6 || been > 0.5 + dt * 1.6 * Math.max(f.speed, q.speed)) { drop(st, f.key); tr = null; }
    }
    if (!tr) {
      if (!(b.power > 0.004)) return null;
      tr = st.by[f.key] = { pts: [], last: -1e9, seed: hashKey(f.key), run: 0, n: 0 };
      st.order.push(f.key);
      while (st.order.length > MAX_TRAILS) drop(st, st.order[0] === 'player' ? st.order[1] : st.order[0]);
    }
    tr.live = { t: G.t, b: b, half: half, flow: f.flow, body: f.body, air: airOf(f.body), ship: f.ship, box: f.box, sparks: f.sparks || 0 };
    if (G.t - tr.last >= STEP) {
      var p = tr.pts[tr.pts.length - 1];
      if (p) tr.run += V.dist(f.ship.pos, V.addScaled(p.p, p.v, G.t - p.t));
      tr.pts.push({ p: V.clone(f.ship.pos), v: V.clone(f.drift), t: G.t, power: b.power, ion: b.ion, glow: b.glow,
                    speed: f.speed, half: half, life: lifeOf(b, half), air: tr.live.air, run: tr.run, k: tr.n++ });
      tr.last = G.t;
      if (tr.pts.length > MAX_PTS) tr.pts.shift();
    }
    return tr;
  }
  function drop(st, key) { delete st.by[key]; var i = st.order.indexOf(key); if (i >= 0) st.order.splice(i, 1); }
  function age(G) {
    var st = G.plasma;
    if (!st) return;
    for (var i = st.order.length - 1; i >= 0; i--) {
      var key = st.order[i], tr = st.by[key];
      /* The clock can go back: an older save of the same system. */
      if (tr.pts.length && tr.pts[tr.pts.length - 1].t > G.t + 1e-6) tr.pts = [];
      while (tr.pts.length && !(G.t - tr.pts[0].t < tr.pts[0].life)) tr.pts.shift();
      if (tr.live && tr.live.t !== G.t) tr.live = null;
      if (!tr.pts.length && !tr.live) drop(st, key);
    }
  }

  /* ---- the light at a place in the trail ----------------------------------
   * `d` km behind her and `a` seconds since she passed, for gas laid by `q`.
   * Fills out: half width (km) and linear light. */
  var NECK = 0.44;                 // of her half width, where the wake closes
  function widthAt(half, d, a) {
    var x = d / (2 * half);        // body widths behind her middle
    var w = x < 1.3 ? 1.08 + (NECK - 1.08) * smooth(0.1, 1.3, x) : NECK * Math.min(9, Math.pow(1 + (x - 1.3) * 0.9, 1 / 3));
    return half * w + 0.02 * Math.pow(Math.max(0, a - 0.1), 0.85);
  }
  function lightAt(q, d, a, out) {
    var A = AIRS[q.air] || AIRS.nitrogen, D = 2 * q.half;
    var x = d / D;
    var hot = q.power * (3.8 * Math.exp(-x / 7) + 1.5 * Math.exp(-x / 90) + 0.5 * Math.exp(-x / 600));
    var u = a / q.life;
    /* Up again a moment after she has passed, then down for as long as it
     * lasts: the train the capsule films show, and the Shuttle's. */
    var tail = u >= 1 ? 0 : 0.8 * Math.sqrt(q.power) * (0.25 + 0.75 * q.ion) * (0.4 + 2.6 * (1 - Math.exp(-a / 0.8))) * Math.exp(-3.1 * u) * (1 - u);
    var c = mix(A.slow, A.fast, q.ion), cool = smooth(4, 60, x);
    c = mix(c, A.slow, 0.55 * cool * (1 - 0.6 * q.ion));       // the wake cools to embers first
    out[0] = c[0] * hot + A.trail[0] * tail;
    out[1] = c[1] * hot + A.trail[1] * tail;
    out[2] = c[2] * hot + A.trail[2] * tail;
    return out;
  }

  /* Where the samples go close behind her, in body widths: packed where the
   * shape changes, thin where it does not. */
  var NEAR = [-0.18, 0, 0.14, 0.3, 0.5, 0.75, 1.0, 1.3, 1.7, 2.3, 3.2, 4.6, 7, 11, 18, 30, 50, 85, 140];

  /* The trail as points relative to the eye, front to back:
   * { p, w (half width km), c [r,g,b], hollow, s (noise along), near } */
  function samples(G, tr, eye, seat) {
    var out = [], L = tr.live, pts = tr.pts, i, last = pts[pts.length - 1];
    function add(pos, half, q, d, a, near, run) {
      var w = widthAt(half, d, a), c = lightAt(q, d, a, [0, 0, 0]);
      out.push({ p: { x: pos.x - eye.x, y: pos.y - eye.y, z: pos.z - eye.z }, w: w, c: c,
                 hollow: 1 - smooth(0.5, 1.35, d / (2 * half)), run: run, d: d, D: 2 * half, near: near });
    }
    function placed(q) {
      var a = G.t - q.t, p = V.addScaled(q.p, q.v, a);
      /* The winds up there pull it out of line: a few metres a second, a
       * different way every few kilometres. */
      if (a > 0.5) {
        var k = q.k * 0.55 + tr.seed, m = 0.0065 * (a - 0.5);
        p = { x: p.x + m * (Math.sin(k) + 0.6 * Math.sin(k * 2.7 + 1)), y: p.y + m * (Math.sin(k * 1.3 + 2) + 0.6 * Math.sin(k * 2.3 + 5)),
              z: p.z + m * (Math.sin(k * 0.9 + 4) + 0.6 * Math.sin(k * 3.1 + 3)) };
      }
      return p;
    }
    var head = null, reachD = 0;
    if (L) {
      var q0 = { air: L.air, power: L.b.power, ion: L.b.ion, glow: L.b.glow, half: L.half, life: lifeOf(L.b, L.half) };
      head = L.ship.pos;
      /* Back along the flow as far as the last point laid, which she may
       * have only just left. */
      var back = null;
      for (i = pts.length - 1; i >= 0 && !back; i--) if (G.t - pts[i].t > 0.02) back = pts[i];
      var to = back ? placed(back) : V.addScaled(head, L.flow, -L.b.speed * STEP), v = V.sub(to, head);
      reachD = V.len(v);
      var dir = reachD > 1e-6 && back ? V.scale(v, 1 / reachD) : V.scale(L.flow, -1);
      var headRun = (last ? last.run + V.dist(head, V.addScaled(last.p, last.v, G.t - last.t)) : 0);
      for (i = 0; i < NEAR.length; i++) {
        var d = NEAR[i] * 2 * L.half;
        if (d > reachD * 0.9 && back) break;
        if (seat && d < 6 * L.half) continue;
        /* Round the hull it hugs the flow; further back, where it was laid. */
        var k = smooth(0, 0.2, d / Math.max(1e-9, reachD)), u = V.norm(V.add(V.scale(L.flow, -(1 - k)), V.scale(dir, k)));
        add(V.addScaled(head, u, d), L.half, q0, Math.max(0, d), Math.max(0, d) / Math.max(0.1, L.b.speed), 1 - smooth(20, 120, NEAR[i]), headRun - d);
      }
      /* It starts from nothing under the shock, not from a cut edge. */
      if (!seat && out.length > 2) { out[0].c = [0, 0, 0]; out[1].c = out[1].c.map(function (x) { return x * 0.35; }); }
    }
    for (i = pts.length - 1; i >= 0; i--) {
      var q = pts[i], a = G.t - q.t;
      if (a <= 0.02 && L) continue;
      add(placed(q), q.half, q, a * q.speed, a, 0, q.run);
    }
    return out;
  }

  /* ---- vertices ------------------------------------------------------------
   * pos (3, relative to the eye) | uv (2) | light (3) | k: kind, hollow,
   * near, along (4) | width (1). Kinds: 0 ribbon, 1 shock, 2 a round glow.
   *
   * THE WIDTH TRAVELS WITH THE PLACE ACROSS. Where the wake closes, a piece of
   * ribbon is a wedge, two triangles, and a place across it handed over as
   * -1..1 bends at the diagonal between them: the wake came out in
   * herringbone. Distance and width are both straight over the whole wedge,
   * so the shader divides one by the other and the bend is gone. */
  var F = 13, CAP = 12000;          // twelve ships burning at once, close to, is 10,500
  var buf = null, n = 0;
  function vert(x, y, z, u, v, r, g, b, k, h, m, s, w) {
    if (n >= CAP) return;
    var o = n * F;
    buf[o] = x; buf[o + 1] = y; buf[o + 2] = z; buf[o + 3] = u; buf[o + 4] = v; buf[o + 5] = r; buf[o + 6] = g; buf[o + 7] = b;
    buf[o + 8] = k; buf[o + 9] = h; buf[o + 10] = m; buf[o + 11] = s; buf[o + 12] = w || 1; n++;
  }

  /* A ribbon through the samples, turned to face the eye at each one. */
  function ribbon(ss, cam, clock) {
    if (ss.length < 2) return;
    var i, m = ss.length, base = Math.floor(ss[m - 1].run / 256) * 256, e = [];
    for (i = 0; i < m; i++) {
      var s = ss[i], a = ss[Math.max(0, i - 1)].p, b = ss[Math.min(m - 1, i + 1)].p;
      var t = V.sub(b, a), tl = V.len(t);
      t = tl > 1e-12 ? V.scale(t, 1 / tl) : cam.f;
      e.push(edge(s.p, t, s.w, s.c, s.hollow, s.near, s.near > 0 ? s.d / s.D : 0, s.run - base, cam));
    }
    for (i = 0; i < m - 1; i++) span(e[i], e[i + 1], cam, 0);
  }
  function edge(p, t, w, c, hollow, near, x, run, cam) {
    var r = V.len(p), side = V.cross(t, p), sl = V.len(side);     // sl: how far the eye is off the line
    var nrm = sl > r * 0.004 && sl > 1e-9 ? V.scale(side, 1 / sl) : cam.r;
    var sin = r > 1e-9 ? sl / r : 1;
    /* Along the line of sight there is more gas to see through; from inside
     * the wake there is only haze, or the ship would be lost in it. */
    var k = Math.min(1.8, 1 / Math.sqrt(Math.max(0.05, sin)));
    k *= smooth(0.006, 0.03, sin);              // end on it has no sides to draw: the round light at her does it
    k *= 0.16 + 0.84 * smooth(0.5, 2.2, Math.max(sl / w, r / (w * 26)));
    /* Never thinner than a pixel: dimmer instead. */
    var px = w * cam.flen / Math.max(r, 1e-6);
    if (px < 1.6) { k *= Math.pow(Math.max(0.004, px / 1.6), 0.25); w *= 1.6 / px; }
    return { p: p, t: t, w: w, n: nrm, c: c, k: k, h: hollow, near: near, x: x, run: run, r: r };
  }
  function span(a, b, cam, depth) {
    var len = V.dist(a.p, b.p), da = V.dot(a.p, cam.f), db = V.dot(b.p, cam.f);
    if (da < -a.w && db < -b.w) return;
    /* A long piece passing close to the eye turns too far from end to end
     * for one quad. */
    if (depth < 5 && len > 0.7 * Math.min(a.r, b.r)) {
      var mid = V.scale(V.add(a.p, b.p), 0.5), lo = Math.min(V.len(mid), a.r, b.r);
      if (len > 0.7 * lo) {
        var c = [(a.c[0] + b.c[0]) / 2, (a.c[1] + b.c[1]) / 2, (a.c[2] + b.c[2]) / 2];
        var m = edge(mid, V.norm(V.sub(b.p, a.p)), (a.w + b.w) / 2, c, (a.h + b.h) / 2, (a.near + b.near) / 2, (a.x + b.x) / 2, (a.run + b.run) / 2, cam);
        span(a, m, cam, depth + 1); span(m, b, cam, depth + 1);
        return;
      }
    }
    if (V.dot(a.n, b.n) < 0) b = { p: b.p, w: b.w, n: V.scale(b.n, -1), c: b.c, k: b.k, h: b.h, near: b.near, x: b.x, run: b.run, r: b.r };
    corner(a, 1); corner(a, -1); corner(b, 1); corner(b, 1); corner(a, -1); corner(b, -1);
  }
  function corner(e, s) {
    var w = e.w * 1.5 * s;       // the ribbon's soft edge runs past the gas's own
    vert(e.p.x + e.n.x * w, e.p.y + e.n.y * w, e.p.z + e.n.z * w, w, e.x, e.c[0] * e.k, e.c[1] * e.k, e.c[2] * e.k, 0, e.h, e.near, e.run, e.w);
  }

  /* The shock layer: a skin standing off her windward side, closest where
   * she is blunt to the flow, swept back round her. */
  var RINGS = [0, 0.22, 0.44, 0.66, 0.86, 1.04, 1.22], SPOKES = 18;
  function shockShape(L) {
    var w = L.flow, f = reach(L.ship, L.box, w), off = L.half * (0.10 + 0.10 * (1 - L.b.glow));
    return { f: f, x0: f + off, bend: Math.max(1.05 * f, 0.5 * L.half) + off };
  }
  function shock(L, cam) {
    var w = L.flow, ax = across(L.ship, w), sh = shockShape(L), A = AIRS[L.air] || AIRS.nitrogen;
    var c = mix(A.slow, A.fast, L.b.ion), P = L.b.power * 5.5, grid = [], i, j;
    var o = V.sub(L.ship.pos, cam.eye);
    for (j = 0; j < RINGS.length; j++) {
      var r = RINGS[j], row = [];
      for (i = 0; i <= SPOKES; i++) {
        var a = i / SPOKES * Math.PI * 2, nn = V.add(V.scale(ax.a, Math.cos(a)), V.scale(ax.b, Math.sin(a)));
        var h = reach(L.ship, L.box, nn) + L.half * 0.06, x = sh.x0 - sh.bend * r * r;
        var p = V.add(o, V.add(V.scale(w, x), V.scale(nn, r * h)));
        var nr = V.norm(V.add(w, V.scale(nn, 2 * sh.bend * r / h))), to = V.len(p);
        var face = Math.abs(V.dot(nr, p)) / Math.max(1e-9, to);
        row.push({ p: p, limb: 1 - face, a: i });
      }
      grid.push(row);
    }
    for (j = 0; j < RINGS.length - 1; j++) for (i = 0; i < SPOKES; i++) {
      var A0 = grid[j][i], A1 = grid[j][i + 1], B0 = grid[j + 1][i], B1 = grid[j + 1][i + 1];
      put(A0, j); put(A1, j); put(B0, j + 1); put(B0, j + 1); put(A1, j); put(B1, j + 1);
    }
    function put(v, j) {
      var r = RINGS[j], k = P * (0.25 + 0.75 * Math.exp(-1.7 * r * r)) * (1 - smooth(0.5, 1.2, r));
      vert(v.p.x, v.p.y, v.p.z, v.limb, r, c[0] * k, c[1] * k, c[2] * k, 1, v.a, 0, 0);
    }
  }
  /* A round light: her from far off, and the bloom round the nose near to. */
  function glare(p, r, c, k, cam) {
    var a = V.scale(cam.r, r), b = V.scale(cam.u, r), Q = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
    for (var i = 0; i < 6; i++) {
      var q = Q[i];
      vert(p.x + a.x * q[0] + b.x * q[1], p.y + a.y * q[0] + b.y * q[1], p.z + a.z * q[0] + b.z * q[1], q[0], q[1], c[0] * k, c[1] * k, c[2] * k, 2, 0, 0, 0);
    }
  }

  /* ---- sparks ---------------------------------------------------------------
   * Crumbs coming off her: each leaves her edge, is stopped by the air it
   * has just met, and is gone down the wake inside a second. No state: which
   * ones are alive is a question of what time it is. `rate` 0..1. */
  var SPARKS = 26, SPARK_LIFE = 0.9;
  function sparks(L, seed, clock, cam, each) {
    if (!(L.sparks > 0)) return;
    var ax = across(L.ship, L.flow), o = V.sub(L.ship.pos, cam.eye), N = Math.round(SPARKS * L.sparks), sh = shockShape(L);
    for (var i = 0; i < N; i++) {
      var ph = clock / SPARK_LIFE * (0.7 + 0.6 * hash(i * 3.1 + seed)) + hash(i * 7.7 + seed), gen = Math.floor(ph), u = ph - gen;
      var g = i * 17.3 + gen * 5.71 + seed, ang = hash(g) * Math.PI * 2, lat = 0.7 + 0.5 * hash(g + 1);
      var nn = V.add(V.scale(ax.a, Math.cos(ang)), V.scale(ax.b, Math.sin(ang))), h = reach(L.ship, L.box, nn);
      var far = L.half * (14 + 60 * hash(g + 2)), x0 = sh.f * (0.4 - hash(g + 3)), d = far * u * u, w = L.half * (0.018 + 0.03 * hash(g + 4));
      var side = h * (lat + 1.4 * u * (hash(g + 5) - 0.35));
      var p = V.add(o, V.add(V.scale(L.flow, x0 - d), V.scale(nn, side)));
      var tail = L.half * 0.12 + far * u * 0.12;
      each(p, V.addScaled(p, L.flow, tail), w, (1 - u) * (1 - u) * (0.5 + 0.5 * hash(g + 6)));
    }
  }
  var EMBER = [1.0, 0.52, 0.16];

  /* ---- the frame ------------------------------------------------------------
   * Works out everything in view. opts.seat: you are in her, so no skin of
   * light round your own head (main.js drawCanopyPlasma is that view). */
  var FAR_KM = 4000;
  function eachTrail(G, cam, fn) {
    var st = G.plasma;
    if (!st || st.sys !== G.sys) return;
    for (var i = 0; i < st.order.length; i++) {
      var tr = st.by[st.order[i]], q = tr.live ? tr.live.ship.pos : tr.pts.length ? tr.pts[tr.pts.length - 1].p : null;
      if (q && V.dist(q, cam.eye) < FAR_KM) fn(tr, st.order[i]);
    }
  }
  function flicker(clock, seed) { return 0.93 + 0.05 * Math.sin(clock * 23.1 + seed) + 0.04 * Math.sin(clock * 9.7 + seed * 2.3); }
  function build(G, cam, opts) {
    if (!buf) buf = new Float32Array(F * CAP);
    n = 0;
    var clock = G.plasma ? G.plasma.clock : 0;
    eachTrail(G, cam, function (tr, key) {
      var mine = key === 'player' && opts && opts.seat, ss = samples(G, tr, cam.eye, mine), L = tr.live;
      ribbon(ss, cam, clock);
      if (!L || mine || !(L.b.power > 0.004)) return;
      var o = V.sub(L.ship.pos, cam.eye), dist = V.len(o), px = L.half * cam.flen / Math.max(dist, 1e-6), fl = flicker(clock, tr.seed);
      var A = AIRS[L.air] || AIRS.nitrogen, c = mix(A.slow, A.fast, L.b.ion), sh = shockShape(L);
      if (px > 2.5) shock(L, cam);
      /* From far off she is a star at the head of it, never under 3 px. */
      var nose = V.addScaled(o, L.flow, sh.x0 * 0.75), gr = Math.max(L.half * 2.1, 3.2 * dist / cam.flen);
      glare(nose, gr, c, L.b.power * fl * (0.34 + 0.9 * (1 - smooth(1.5, 12, px))), cam);
      if (px > 2) sparks(L, tr.seed, clock, cam, function (p, q, w, k) {
        var t = L.flow, C = [EMBER[0] * 2.4 * k, EMBER[1] * 2.4 * k, EMBER[2] * 2.4 * k];
        span(edge(p, t, w, C, 0, 0, 0, 0, cam), edge(q, t, w, [0, 0, 0], 0, 0, 0, 0, cam), cam, 5);
      });
    });
    return n;
  }

  /* ---- the shader ------------------------------------------------------------ */
  var VERT = [
    '#version 300 es',
    'in vec3 aPos; in vec2 aUV; in vec3 aCol; in vec4 aK; in float aW;',
    'uniform vec3 uRight, uUp, uFwd;',
    'uniform float uFlen, uNear;',
    'uniform vec2 uCenterPx, uViewportPx;',
    'out vec2 vUV; out vec3 vCol; out vec4 vK; out float vDepth; out float vW;',
    'void main() {',
    '  vUV = aUV; vCol = aCol; vK = aK; vW = aW;',
    /* The mesh pass's projection and depth (gl.js VERT_MESH), so a trail is
     * hidden by exactly what it is behind. */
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
    'in vec2 vUV; in vec3 vCol; in vec4 vK; in float vDepth; in float vW;',
    'uniform float uNear, uInvLogRange, uT;',
    'out vec4 frag;',
    'float h2(vec2 p) { p = vec2(mod(p.x, 256.0), p.y); return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }',
    'float noise(vec2 p) {',
    '  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);',
    '  return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y);',
    '}',
    'void main() {',
    '  gl_FragDepth = clamp(log2(max(uNear, vDepth) / uNear) * uInvLogRange, 0.0, 1.0);',
    '  float I;',
    '  if (vK.x < 0.5) {',
    /* THE RIBBON. Near her the grain is long streaks in the flow, moving
     * slowly: the gas really goes by at kilometres a second, which on a
     * screen is only flicker. Further back it is knots fixed in the air. */
    '    float y = vUV.x / vW, across = abs(y);',
    '    float g = vK.z > 0.01 ? noise(vec2(log2(1.0 + max(vUV.y, 0.0)) * 1.15 - uT * 1.9, y * 2.6 + 20.0)) : 0.5;',
    '    float a = vK.z < 0.99 ? noise(vec2(vK.w * 1.0, y * 1.6 + 7.0)) : 0.5;',
    '    float n = vK.z > 0.3 ? noise(vec2(vUV.y * 0.8 - uT * 3.1, y * 8.0 + 40.0)) : 0.5;',
    '    float m = mix(a, g * 0.6 + n * 0.4, vK.z);',
    '    y += (m - 0.5) * 0.26 * sign(y) * abs(y);',
    '    float core = 0.55 * exp(-2.6 * y * y) + 0.75 * exp(-16.0 * y * y);',
    /* Just behind her it is hollow: two bright edges where the gas leaves
     * her sides, closing to one at the neck. */
    '    float rim = exp(-26.0 * (abs(y) - 0.84) * (abs(y) - 0.84));',
    '    I = mix(core, rim * 0.8 + core * 0.26, vK.y);',
    '    I *= mix(0.62 + 0.76 * m, 0.72 + 0.56 * m, vK.z) * (1.0 - smoothstep(1.05, 1.5, across));',
    '  } else if (vK.x < 1.5) {',
    /* THE SHOCK. Thin gas: bright where the eye looks along it. */
    '    float l = clamp(vUV.x, 0.0, 1.0);',
    '    float f = noise(vec2(vK.y * 1.4 + 3.0, vUV.y * 3.0 - uT * 5.0));',
    '    I = (0.16 + 1.25 * l * l * l) * (0.8 + 0.4 * f);',
    '  } else {',
    '    float r2 = dot(vUV, vUV);',
    '    I = (exp(-5.0 * r2) - 0.0067) * step(r2, 1.0);',
    '  }',
    /* Exposure, not a clip: what is brightest goes toward white. And the
     * blend is a screen (plasma.js draw), so a day sky swallows it. */
    '  frag = vec4(1.0 - exp(-max(vec3(0.0), vCol * I) * 1.7), 0.0);',
    '}'
  ].join('\n');

  var gl = null, prog = null, uni = null, vao = null, vbo = null, failed = false, registered = false, queued = null;
  function setup(g, env) {
    if (gl === g && prog) return true;
    if (failed) return false;
    try {
      gl = g;
      prog = env.link(gl, VERT, FRAG, 're-entry plasma');
      uni = env.uniforms(gl, prog, ['uRight', 'uUp', 'uFwd', 'uFlen', 'uNear', 'uInvLogRange', 'uCenterPx', 'uViewportPx', 'uT']);
      vao = gl.createVertexArray(); vbo = gl.createBuffer();
      gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, F * CAP * 4, gl.DYNAMIC_DRAW);
      [['aPos', 3, 0], ['aUV', 2, 3], ['aCol', 3, 5], ['aK', 4, 8], ['aW', 1, 12]].forEach(function (a) {
        var l = gl.getAttribLocation(prog, a[0]);
        if (l < 0) return;
        gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, a[1], gl.FLOAT, false, F * 4, a[2] * 4);
      });
      gl.bindVertexArray(null);
      return true;
    } catch (e) {
      failed = true; prog = null;
      if (global.console) console.error(e.message + '\n(re-entry is drawn on the canvas instead)');
      return false;
    }
  }
  function draw(g, env) {
    var q = queued; queued = null;
    if (!q || !q.n || !setup(g, env)) return;
    var cam = q.cam;
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
    gl.colorMask(true, true, true, false);            // a light of its own, kept out of the glow mask like the tears
    gl.useProgram(prog);
    gl.uniform3f(uni.uRight, cam.r.x, cam.r.y, cam.r.z);
    gl.uniform3f(uni.uUp, cam.u.x, cam.u.y, cam.u.z);
    gl.uniform3f(uni.uFwd, cam.f.x, cam.f.y, cam.f.z);
    gl.uniform1f(uni.uFlen, cam.flen);
    gl.uniform2f(uni.uCenterPx, cam.cx, cam.cy);
    gl.uniform2f(uni.uViewportPx, env.vw, env.vh);
    gl.uniform1f(uni.uNear, env.near); gl.uniform1f(uni.uInvLogRange, env.invLogRange);
    gl.uniform1f(uni.uT, q.clock % 256);
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, buf.subarray(0, q.n * F));
    gl.drawArrays(gl.TRIANGLES, 0, q.n);
    gl.bindVertexArray(null);
    gl.colorMask(true, true, true, true); gl.depthMask(true);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }
  /* Queue the frame's trails for the GPU. False if it cannot take them. */
  function queue(G, cam, opts) {
    var W = global.GLWorld;
    if (failed || !W || !W.available || !W.addPass) return false;
    if (!registered) { W.addPass(draw, 'world'); registered = true; }
    var c = build(G, cam, opts);
    queued = c ? { n: c, clock: G.plasma.clock, cam: { r: cam.r, u: cam.u, f: cam.f, flen: cam.flen, cx: cam.cx, cy: cam.cy } } : null;
    return true;
  }

  /* ---- on the canvas ------------------------------------------------------- */
  function tone(c, k) { return c.map(function (x) { return 1 - Math.exp(-x * k * 1.7); }); }
  function css(t, a) {
    var m = Math.max(t[0], t[1], t[2], 1e-4);
    return 'rgba(' + Math.round(255 * t[0] / m) + ',' + Math.round(255 * t[1] / m) + ',' + Math.round(255 * t[2] / m) + ',' + (m * a).toFixed(3) + ')';
  }
  /* Before the ships: the trails. `after` draws what is in front of her. */
  function paint2D(ctx, G, cam, opts) {
    var drew = 0;
    ctx.save();
    /* Over, not added: on the canvas a world is flat colour, and light added
     * to a green one is yellow. */
    ctx.globalCompositeOperation = 'source-over';
    function light(e) { return tone(e.c, 0.42 * e.k); }
    function piece(a, b, t) {
      var dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy);
      if (!(L > 0.3)) return;
      var nx = -dy / L, ny = dx / L, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, mw = (a.w + b.w) / 2 * 1.4;
      var g = ctx.createLinearGradient(mx - nx * mw, my - ny * mw, mx + nx * mw, my + ny * mw);
      g.addColorStop(0, css(t, 0)); g.addColorStop(0.3, css(t, 0.4)); g.addColorStop(0.5, css(t, 0.95)); g.addColorStop(0.7, css(t, 0.4)); g.addColorStop(1, css(t, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(a.x + nx * a.w * 1.4, a.y + ny * a.w * 1.4); ctx.lineTo(b.x + nx * b.w * 1.4, b.y + ny * b.w * 1.4);
      ctx.lineTo(b.x - nx * b.w * 1.4, b.y - ny * b.w * 1.4); ctx.lineTo(a.x - nx * a.w * 1.4, a.y - ny * a.w * 1.4);
      ctx.closePath(); ctx.fill();
      drew++;
    }
    function between(a, b, u) { return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, w: a.w + (b.w - a.w) * u }; }
    eachTrail(G, cam, function (tr, key) {
      var ss = samples(G, tr, cam.eye, key === 'player' && opts && opts.seat), prev = null;
      for (var i = 0; i < ss.length; i++) {
        var s = ss[i], q = cam.project(V.add(s.p, cam.eye));
        if (!q) { prev = null; continue; }
        var px = s.w * q.scale, e = { x: q.x, y: q.y, w: Math.max(0.8, px), k: Math.min(1, Math.pow(px / 0.8, 0.25)), c: s.c };
        e.t = light(e);
        if (prev && e.w < cam.w && prev.w < cam.w && Math.hypot(e.x - prev.x, e.y - prev.y) < 20000) {
          var m = Math.max(e.t[0], e.t[1], e.t[2]), pm = Math.max(prev.t[0], prev.t[1], prev.t[2]);
          /* One colour to a piece, so as many pieces as keep the step small. */
          var N = Math.max(m, pm) > 0.012 ? Math.min(6, 1 + Math.floor(Math.abs(m - pm) / 0.07 + Math.abs(e.w - prev.w) / 12)) : 0;
          for (var j = 0; j < N; j++) piece(between(prev, e, j / N), between(prev, e, (j + 1) / N), mix(prev.t, e.t, (j + 0.5) / N));
        }
        prev = e;
      }
    });
    ctx.restore();
    return drew;
  }
  /* The shock over one hull just painted: a glow flattened against the side
   * that meets the air. */
  function shock2D(ctx, G, cam, key) {
    var tr = G.plasma && G.plasma.sys === G.sys && G.plasma.by[key], L = tr && tr.live;
    if (!L || !(L.b.power > 0.004)) return false;
    var sh = shockShape(L), p = cam.project(V.addScaled(L.ship.pos, L.flow, sh.x0 * 0.8)), c = cam.project(L.ship.pos);
    if (!p || !c) return false;
    var A = AIRS[L.air] || AIRS.nitrogen, t = tone(mix(A.slow, A.fast, L.b.ion), L.b.power * 2.2 * flicker(G.plasma.clock, tr.seed));
    var dx = p.x - c.x, dy = p.y - c.y, d = Math.hypot(dx, dy), R = Math.max(4, L.half * 1.35 * c.scale);
    if (R > 2400) return false;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.atan2(dy, dx));
    ctx.scale(clamp(1 - 0.55 * d / Math.max(1e-6, sh.x0 * c.scale), 0.35, 1), 1);
    var g = ctx.createRadialGradient(0, 0, 0, 0, 0, R);
    g.addColorStop(0, css(t, 1)); g.addColorStop(0.35, css(t, 0.55)); g.addColorStop(1, css(t, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    return true;
  }

  var Plasma = {
    AIRS: AIRS, STEP: STEP, MAX_PTS: MAX_PTS, MAX_TRAILS: MAX_TRAILS, LIFE_MAX: LIFE_MAX, CAP: CAP,
    airOf: airOf, vis: vis, burning: burning, glowOf: glowOf, reach: reach, lifeOf: lifeOf,
    lay: lay, age: age, clear: function () { queued = null; }, store: store, samples: samples, widthAt: widthAt, lightAt: lightAt,
    build: build, queue: queue, paint2D: paint2D, shock2D: shock2D, tone: tone,
    /* The gas's own colour at her, 0..255, `white` of the way to white: for
     * the canopy (main.js), which lights glass rather than film. */
    colour: function (body, speed, white) {
      var A = AIRS[airOf(body)], c = mix(mix(A.slow, A.fast, smooth(1.5, TORN, speed)), [1, 1, 1], white || 0);
      c[1] *= 0.93;                // the glass is green already
      return c.map(function (x) { return Math.round(255 * x); }).join(',');
    }
  };
  global.Plasma = Plasma;
  if (typeof module !== 'undefined' && module.exports) module.exports = Plasma;
})(typeof window !== 'undefined' ? window : globalThis);
