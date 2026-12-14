/* rockshelf.js - a flat site cut into a belt rock (2026-12-13).
 *
 * A pad wants level ground, and a rock's faces lie twenty to thirty degrees
 * off the line to its centre. Astra, 2026-12-12: "The mining drone will
 * FLATTEN it out on its own later for construction." This is the ground it
 * leaves behind.
 *
 * THE DRAWN GROUND AND THE GROUND YOU STAND ON ARE ONE SURFACE. That was
 * the lesson of the first rock landing (rings.js rockSurface), so the shelf
 * is not a decal and not a modelled plate laid over the lumps: it is one
 * plane, and both the ground query (ground) and the mesh (mesh) are the
 * rock cut by it.
 *
 * ITS SHAPE. A rim of 24 directions round a centre makes a pyramid from the
 * middle of the rock; inside that pyramid nothing stands higher than the
 * plane p . n = L. L comes down from the highest natural ground in there
 * (nothing cut yet) to the lowest (all of it flat) as the work goes on. Cut
 * only, never fill: there is nothing out there to fill with, and raised
 * ground would be drawn over whatever already stood on it.
 *
 * Why a pyramid and not a straight shaft: a rock's surface is a distance
 * along a ray from its centre (one hit a ray, everywhere), and a wall that
 * runs along the rays keeps that true, so every query that already asks
 * "how far out is the ground that way" goes on having one answer.
 *
 * In unit radii and in the mesh's own axes throughout (Rings.rockBasis:
 * right, up, fwd), plain numbers, so a spec can be put in a save as it is.
 * Pure: no Sim, no clock, no draws.
 */
(function (global) {
  'use strict';

  /* 20 m of floor all round the middle. MEASURED AGAINST THE FLEET AS IT IS
   * DRAWN (2026-12-13; the first figure, "the longest hull is 25 m", was a
   * normalised span and wrong): every hull up to the 51 m Tanker has all its
   * feet inside 18.7 m, and what hangs out past the floor clears it by 5.4 m
   * or more against a deepest cut of 4.5. The 80 m liners and the Crawler do
   * not fit, and a floor that took them would be dug 15 m into a 100 m rock
   * (sim.js PAD_MAX turns them away). */
  var SHELF_R = 0.020;
  var RIM = 24;
  /* The cut is drawn and stood on in twentieths. A mesh rebuilt every frame
   * for ten days of digging would be rebuilt for a change nobody can see. */
  var STEPS = 20;
  var WELD = 1e-7;                                   // a hundredth of a millimetre on a 100 m rock

  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function unit(a) { var l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  /* Two directions square to `n`, the same two every time. */
  function frame(n) {
    var ref = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    var a = unit(cross(ref, n));
    return { a: a, b: cross(n, a) };
  }
  function natural(shape, d) { return global.Rings.rockSurface(shape, d[0], d[1], d[2]); }

  /* The rim of a floor of radius `rad` round direction `c`, laid in the
   * plane p . n = L. Out by 1/cos so the straight edges, not just the
   * corners, are SHELF_R from the middle. */
  function rimAt(c, n, L, rad) {
    var fr = frame(n), h = L / dot(c, n), R = rad / Math.cos(Math.PI / RIM), out = [];
    for (var i = 0; i < RIM; i++) {
      var w = i / RIM * 2 * Math.PI, u = Math.cos(w) * R, v = Math.sin(w) * R;
      out.push([c[0] * h + fr.a[0] * u + fr.b[0] * v, c[1] * h + fr.a[1] * u + fr.b[1] * v, c[2] * h + fr.a[2] * u + fr.b[2] * v]);
    }
    return out;
  }
  /* Inward normals of the pyramid's faces, each through the centre of the rock. */
  function planesOf(spec) {
    return spec.rim.map(function (a, i) {
      var m = unit(cross(a, spec.rim[(i + 1) % spec.rim.length]));
      return dot(m, spec.c) < 0 ? [-m[0], -m[1], -m[2]] : m;
    });
  }
  /* Every spec's planes, worked out once: the walker asks 60 times a second. */
  var planeMemo = typeof WeakMap === 'function' ? new WeakMap() : null;
  function planes(spec) {
    var p = planeMemo && planeMemo.get(spec);
    if (!p) { p = planesOf(spec); if (planeMemo) planeMemo.set(spec, p); }
    return p;
  }

  /* Split a convex polygon by the plane p . m = k: what is on or above it,
   * and what is below. A corner lying on the plane belongs to both. */
  function split(poly, m, k) {
    var above = [], below = [], ds = poly.map(function (p) { var d = dot(p, m) - k; return Math.abs(d) < 1e-10 ? 0 : d; });
    for (var i = 0; i < poly.length; i++) {
      var j = (i + 1) % poly.length, a = poly[i], b = poly[j], da = ds[i], db = ds[j];
      if (da >= 0) above.push(a);
      if (da <= 0) below.push(a);
      if ((da > 0 && db < 0) || (da < 0 && db > 0)) {
        var f = da / (da - db), x = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
        above.push(x); below.push(x);
      }
    }
    if (!ds.some(function (d) { return d > 0; })) above = [];
    if (!ds.some(function (d) { return d < 0; })) below = [];
    return { above: above, below: below };
  }
  function inside(poly, pl) {
    for (var i = 0; i < pl.length && poly.length > 2; i++) poly = split(poly, pl[i], 0).above;
    return poly.length > 2 ? poly : null;
  }
  /* Outside one face entirely: the cheap answer for nearly every triangle. */
  function clear(a, b, c, pl) {
    for (var i = 0; i < pl.length; i++) if (dot(a, pl[i]) <= 0 && dot(b, pl[i]) <= 0 && dot(c, pl[i]) <= 0) return true;
    return false;
  }

  /* What stands inside a rim: the highest and lowest ground along `n`, and
   * the ground's mean normal. The rock is flat between its corners, so the
   * corners of the clipped faces are the whole answer. */
  function survey(shape, c, n, rim) {
    var mesh = global.Rings.rockMesh(shape, 'stone', 2), pl = planesOf({ c: c, rim: rim });
    var hi = -Infinity, lo = Infinity, sum = [0, 0, 0];
    for (var i = 0; i < mesh.f.length; i++) {
      var f = mesh.f[i], a = mesh.v[f[0]], b = mesh.v[f[1]], d = mesh.v[f[2]];
      if (clear(a, b, d, pl)) continue;
      var poly = inside([a, b, d], pl);
      if (!poly) continue;
      for (var k = 0; k < poly.length; k++) {
        var h = dot(poly[k], n);
        if (h > hi) hi = h;
        if (h < lo) lo = h;
        if (k > 1) {
          var e1 = poly[k - 1], o = poly[0], x = cross([e1[0] - o[0], e1[1] - o[1], e1[2] - o[2]], [poly[k][0] - o[0], poly[k][1] - o[1], poly[k][2] - o[2]]);
          if (dot(x, o) < 0) x = [-x[0], -x[1], -x[2]];
          sum[0] += x[0]; sum[1] += x[1]; sum[2] += x[2];
        }
      }
    }
    return hi > 0 ? { hi: hi, lo: lo, n: unit(sum) } : null;
  }

  /* A shelf centred on `dir`, or null where the ground will not take one:
   * a floor leaning so far off the radial that its far wall is a cliff, or
   * one that would be dug most of the way to the middle. */
  function plan(shape, radiusKm, dir) {
    var c = unit(dir), nat = natural(shape, c), rad = SHELF_R / radiusKm;
    var n = nat.n.slice(), L = nat.r * dot(c, n), got = null, i;
    /* The rim depends on the floor it is measured at and the floor on what
     * the rim takes in. First which way it faces, then, with that held
     * still, how low it goes. */
    for (i = 0; i < 4; i++) {
      if (!(dot(c, n) > 0.5) || !(L > 0.1)) return null;
      got = survey(shape, c, n, rimAt(c, n, L, rad));
      if (!got) return null;
      n = got.n; L = nat.r * dot(c, n);
    }
    for (i = 0; i < 12; i++) {
      if (!(dot(c, n) >= 0.7) || !(L >= 0.3)) return null;
      got = survey(shape, c, n, rimAt(c, n, L, rad));
      if (!got) return null;
      if (Math.abs(got.lo - L) < 1e-5 * L) break;
      L = got.lo;
    }
    if (got.lo < 0.3) return null;
    return { c: c, n: n, lo: got.lo, hi: got.hi, rim: rimAt(c, n, L, rad) };
  }

  /* The best ground for a shelf beside `dir`: 32 places round it, the one
   * that wants least dug. 32 m out is the rim and twelve metres of clear
   * ground for whatever stands at `dir`. `avoid` is a list of directions a
   * rim must not come near - the ship's own feet. */
  function site(shape, radiusKm, dir, avoid) {
    var d = unit(dir), r0 = natural(shape, d).r * radiusKm, fr = frame(d), best = null;
    [0.032, 0.045].forEach(function (out) {
      var ang = out / r0, ca = Math.cos(ang), sa = Math.sin(ang);
      for (var i = 0; i < 16; i++) {
        var w = i / 16 * 2 * Math.PI, cw = Math.cos(w) * sa, sw = Math.sin(w) * sa;
        var at = [d[0] * ca + fr.a[0] * cw + fr.b[0] * sw, d[1] * ca + fr.a[1] * cw + fr.b[1] * sw, d[2] * ca + fr.a[2] * cw + fr.b[2] * sw];
        var rk = natural(shape, at).r * radiusKm;
        var near = (avoid || []).some(function (v) {
          return Math.acos(Math.max(-1, Math.min(1, dot(at, unit(v))))) * rk < SHELF_R + 0.018;
        });
        if (near) continue;
        var s = plan(shape, radiusKm, at);
        if (s && (!best || s.hi - s.lo < best.hi - best.lo)) best = s;
      }
    });
    return best;
  }

  function quant(p) { return Math.max(0, Math.min(1, Math.floor((+p || 0) * STEPS + 1e-9) / STEPS)); }
  function level(spec, p) { return spec.hi - quant(p) * (spec.hi - spec.lo); }

  /* Is this direction inside the rim? */
  function within(spec, x, y, z) {
    var pl = planes(spec);
    for (var i = 0; i < pl.length; i++) if (pl[i][0] * x + pl[i][1] * y + pl[i][2] * z < 0) return false;
    return true;
  }
  /* The ground along (x, y, z) with the cut `p` of the way done, given what
   * it is naturally. `nat` comes back untouched where the cut is not. */
  function ground(spec, p, x, y, z, nat) {
    if (!spec || !(x * spec.c[0] + y * spec.c[1] + z * spec.c[2] > 0) || !within(spec, x, y, z)) return nat;
    var r = level(spec, p) / (x * spec.n[0] + y * spec.n[1] + z * spec.n[2]);
    return r > 0 && r < nat.r ? { r: r, n: spec.n } : nat;
  }

  /* The floor is PALER than the rock: new rock that has not seen the sun, as
   * a crater's is (mining.js wornMesh). Darkened, which it was first, a cut
   * under a metre deep could not be told from the next face along. */
  function shade(col, k, add) {
    var n = parseInt(col.slice(1), 16);
    function ch(v) { var s = Math.min(255, Math.round(v * k + (add || 0))).toString(16); return s.length < 2 ? '0' + s : s; }
    return '#' + ch((n >> 16) & 255) + ch((n >> 8) & 255) + ch(n & 255);
  }

  /* THE ROCK WITH THE CUT IN IT. Each face near the rim is sliced along the
   * pyramid: the slices outside stay, what is inside and below the floor
   * stays, what stands above the floor is slid down its own rays onto it,
   * and a wall is let in along the rim where the ground dropped. `base` is
   * whichever mesh the rock was going to be drawn with (a worn one too). */
  function mesh(base, spec, p) {
    var pl = planes(spec), n = spec.n, L = level(spec, p);
    var v = base.v.slice(), f = [], c = [], made = {};
    /* New corners are shared by place, so neighbouring faces meet with no
     * crack. Looked for in the cells round about as well: two faces work
     * the same corner out in a different order and differ in the last bit. */
    function key(a, b, d) { return a + ',' + b + ',' + d; }
    function put(q) {
      var x = Math.floor(q[0] / WELD), y = Math.floor(q[1] / WELD), z = Math.floor(q[2] / WELD);
      for (var i = -1; i < 2; i++) for (var j = -1; j < 2; j++) for (var k = -1; k < 2; k++) {
        var at = made[key(x + i, y + j, z + k)];
        if (at !== undefined && Math.hypot(v[at][0] - q[0], v[at][1] - q[1], v[at][2] - q[2]) < WELD) return at;
      }
      v.push(q);
      return (made[key(x, y, z)] = v.length - 1);
    }
    function tri(a, b, d, col) { if (a !== b && b !== d && d !== a) { f.push([a, b, d]); c.push(col); } }
    function seed(i) { var q = v[i]; made[key(Math.floor(q[0] / WELD), Math.floor(q[1] / WELD), Math.floor(q[2] / WELD))] = i; }
    /* A piece, as a fan about its own middle: its edges carry corners that
     * lie in a straight line, and a fan from one of those makes slivers. */
    function piece(ids, col) {
      var u = ids.filter(function (x, i) { return x !== ids[(i + 1) % ids.length]; });
      if (u.length < 3) return;
      if (u.length === 3) { tri(u[0], u[1], u[2], col); return; }
      var m = [0, 0, 0];
      u.forEach(function (x) { m[0] += v[x][0] / u.length; m[1] += v[x][1] / u.length; m[2] += v[x][2] / u.length; });
      v.push(m);
      var mi = v.length - 1;
      for (var i = 0; i < u.length; i++) tri(mi, u[i], u[(i + 1) % u.length], col);
    }
    /* Corners of the neighbouring slices that fall along this one's edges. */
    function threaded(ids, all) {
      var out = [];
      for (var i = 0; i < ids.length; i++) {
        var a = v[ids[i]], b = v[ids[(i + 1) % ids.length]], e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ll = dot(e, e), on = [];
        out.push(ids[i]);
        if (ll < WELD * WELD) continue;
        all.forEach(function (x) {
          if (x === ids[i] || x === ids[(i + 1) % ids.length]) return;
          var q = [v[x][0] - a[0], v[x][1] - a[1], v[x][2] - a[2]], s = dot(q, e) / ll;
          if (s <= 0 || s >= 1) return;
          if (Math.hypot(q[0] - e[0] * s, q[1] - e[1] * s, q[2] - e[2] * s) < WELD) on.push({ s: s, x: x });
        });
        on.sort(function (g, h) { return g.s - h.s; }).forEach(function (o) { if (out[out.length - 1] !== o.x) out.push(o.x); });
      }
      return out;
    }
    base.f.forEach(function (fc) { fc.forEach(seed); });
    /* Faces the rim does not reach are kept whole, but one may share an edge
     * with a face that was sliced: it takes the corners put on that edge, or
     * there is a hairline crack along it. So the slicing goes first. */
    var whole = [], onEdge = {};
    function edge(a, b) { return a < b ? a + '|' + b : b + '|' + a; }
    base.f.forEach(function (fc, fi) {
      var col = base.c[fi], A = base.v[fc[0]], B = base.v[fc[1]], D = base.v[fc[2]];
      if (clear(A, B, D, pl) || !inside([A, B, D], pl)) { whole.push(fi); return; }
      var left = [A, B, D], outer = [], all = {};
      for (var i = 0; i < pl.length && left.length > 2; i++) {
        var s = split(left, pl[i], 0);
        if (s.below.length > 2) outer.push(s.below);
        left = s.above;
      }
      function ids(poly) { return poly.map(function (q) { var x = put(q); all[x] = true; return x; }); }
      var high = [], low = [];
      if (left.length > 2) { var h = split(left, n, L); high = h.above; low = h.below; }
      var O = outer.map(ids), hi = ids(high), lo = ids(low);
      var set = Object.keys(all).map(Number);
      for (var e = 0; e < 3; e++) {
        var ea = fc[e], eb = fc[(e + 1) % 3], thr = threaded([ea, eb], set).filter(function (x) { return x !== ea && x !== eb; });
        if (thr.length) onEdge[edge(ea, eb)] = (onEdge[edge(ea, eb)] || []).concat(thr);
      }
      O.forEach(function (o) { piece(threaded(o, set), col); });
      if (lo.length > 2) piece(threaded(lo, set), col);
      if (hi.length < 3) return;
      hi = threaded(hi, set);
      var down = hi.map(function (x) {
        var q = v[x], k = L / dot(q, n);
        return put([q[0] * k, q[1] * k, q[2] * k]);
      });
      piece(down, shade(col, 1.35, 26));
      /* A wall wherever an edge of the high part runs along the rim. */
      hi.forEach(function (x, i) {
        var y = hi[(i + 1) % hi.length], dx = down[i], dy = down[(i + 1) % hi.length];
        if (x === y) return;
        var rim = pl.some(function (m) { return Math.abs(dot(v[x], m)) < WELD && Math.abs(dot(v[y], m)) < WELD; });
        if (!rim) return;
        tri(x, y, dy, shade(col, 0.65));
        tri(x, dy, dx, shade(col, 0.65));
      });
    });
    whole.forEach(function (fi) {
      var fc = base.f[fi], set = [];
      for (var e = 0; e < 3; e++) set = set.concat(onEdge[edge(fc[e], fc[(e + 1) % 3])] || []);
      if (!set.length) { f.push(fc); c.push(base.c[fi]); return; }
      piece(threaded(fc, set.filter(function (x, i) { return set.indexOf(x) === i; })), base.c[fi]);
    });
    return { v: v, f: f, c: c };
  }

  /* The mesh a stand-in is drawn with: `base` itself with no shelf on it,
   * the cut one otherwise, kept on the body and made again only when the
   * cut has moved a twentieth or the rock's own mesh is a new one (it was
   * mined). The old one's video memory is handed back. */
  function meshFor(body, base) {
    var sh = body && body.shelf, have = body && body.shelfMesh;
    if (!sh || !sh.spec) {
      if (have) { drop(have.mesh); body.shelfMesh = null; }
      return base;
    }
    var q = quant(sh.p);
    if (have && have.base === base && have.q === q && have.spec === sh.spec) return have.mesh;
    if (have) drop(have.mesh);
    body.shelfMesh = { base: base, q: q, spec: sh.spec, mesh: mesh(base, sh.spec, q) };
    return body.shelfMesh.mesh;
  }
  function drop(m) { if (global.GLWorld && global.GLWorld.releaseMesh) global.GLWorld.releaseMesh(m); }

  global.RockShelf = {
    SHELF_R: SHELF_R, STEPS: STEPS,
    plan: plan, site: site, quant: quant, within: within, ground: ground, mesh: mesh, meshFor: meshFor
  };
})(typeof window !== 'undefined' ? window : globalThis);
