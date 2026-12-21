/* collide.js — "moving surfaces with collision on" (2026-12-19).
 *
 * When collision is on, a part being moved or resized stops at the first
 * NEW contact with another part, instead of passing through it, and says
 * which part stopped it. Three words in that carry the design.
 *
 * CONTACT, NOT TOUCHING. Station parts are built flush: a wall stands on a
 * floor, a jamb meets a lintel, a caution stripe lies on a deck. If touching
 * counted, nothing could slide along anything. So the test is PENETRATION
 * deeper than a tolerance (`eps`, a hair over float noise at the model's
 * size). A wall resting on a floor slides along it; pushed a centimetre
 * down, it stops.
 *
 * NEW, AND NO DEEPER. The art is not clean. Measured on spine-m, the hub's
 * long wall already sinks into 118 other parts — its keel plate, its crown,
 * the vents set into it. If a part already in something could never move,
 * nothing could; if it were simply excused from everything it started in,
 * a wall sunk a centimetre into its floor could then be driven straight
 * down through it (the first version did exactly that). So each PAIR keeps
 * the depth it started at: a box pair may slide at that depth or come
 * apart, never go deeper. For pairs that are not both boxes the depth is
 * not measured, and a pair already penetrating at the start of the drag is
 * excused for that drag, by name, in the status line.
 *
 * FIRST. The move is swept, not teleported: sampled along its path in steps
 * no longer than the moving part's own depth along that path, so the
 * samples overlap and a thin plate cannot be stepped over, then bisected
 * down to the tolerance between the last clear sample and the first blocked
 * one. A part slid toward a wall ends up touching it.
 *
 * Two tests, because a station is mostly boxes (80-90% of every model's
 * parts — see WorkshopGlb.meshTris isBox):
 *   - box against box: the separating-axis test, which also says how deep
 *     two boxes overlap (the least overlap over the 15 axes);
 *   - anything else: every edge of each part against every face of the
 *     other, an edge counting only when both ends are strictly either side
 *     of the face and it crosses strictly inside it. Strictly inside, not
 *     inclusive: a wall flush against the side of a lower slab has its
 *     corner edge run exactly along the slab's top edge, and an inclusive
 *     test would pin it there.
 *
 * Shared by the page and by test/workshop.test.js.
 */
(function (global) {
  'use strict';
  var G = global.WorkshopGlb || (typeof require === 'function' ? require('./glb.js') : null);

  /* ---- box against box --------------------------------------------------
   * A box is { c, u: [3 unit axes], h: [3 half-extents] } in world space,
   * from its part's world matrix and its mesh's own bounds. */
  function obbOf(W, lo, hi) {
    var c = G.apply(W, [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2]), u = [], h = [];
    for (var a = 0; a < 3; a++) {
      var col = [W[a * 4], W[a * 4 + 1], W[a * 4 + 2]], len = Math.hypot(col[0], col[1], col[2]);
      if (!(len > 1e-12)) return null;
      u.push([col[0] / len, col[1] / len, col[2] / len]);
      h.push((hi[a] - lo[a]) / 2 * len);
    }
    return { c: c, u: u, h: h };
  }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function crossV(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  /* How deep two boxes overlap: the least overlap of their shadows over the
   * 15 separating axes. Negative is a gap (on that axis), so <= 0 is apart
   * or touching. */
  function obbDepth(A, B) {
    var d = [B.c[0] - A.c[0], B.c[1] - A.c[1], B.c[2] - A.c[2]], best = Infinity;
    function axis(L) {
      var len = Math.hypot(L[0], L[1], L[2]);
      if (!(len > 1e-9)) return true;            // parallel edges: the face axes already cover it
      L = [L[0] / len, L[1] / len, L[2] / len];
      var ra = A.h[0] * Math.abs(dot(A.u[0], L)) + A.h[1] * Math.abs(dot(A.u[1], L)) + A.h[2] * Math.abs(dot(A.u[2], L));
      var rb = B.h[0] * Math.abs(dot(B.u[0], L)) + B.h[1] * Math.abs(dot(B.u[1], L)) + B.h[2] * Math.abs(dot(B.u[2], L));
      var o = ra + rb - Math.abs(dot(d, L));
      if (o < best) best = o;
      return o > 0;
    }
    for (var i = 0; i < 3; i++) if (!axis(A.u[i])) return best;
    for (i = 0; i < 3; i++) if (!axis(B.u[i])) return best;
    for (i = 0; i < 3; i++) for (var j = 0; j < 3; j++) if (!axis(crossV(A.u[i], B.u[j]))) return best;
    return best;
  }

  /* ---- one edge against one triangle ------------------------------------ */
  function crosses(P, pi, qi, T, ti, eps) {
    var ax = T[ti], ay = T[ti + 1], az = T[ti + 2];
    var e1x = T[ti + 3] - ax, e1y = T[ti + 4] - ay, e1z = T[ti + 5] - az;
    var e2x = T[ti + 6] - ax, e2y = T[ti + 7] - ay, e2z = T[ti + 8] - az;
    var nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    var nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (!(nl > 1e-12)) return false;              // a sliver has no inside to cross
    nx /= nl; ny /= nl; nz /= nl;
    var px = P[pi], py = P[pi + 1], pz = P[pi + 2], qx = P[qi], qy = P[qi + 1], qz = P[qi + 2];
    var dp = (px - ax) * nx + (py - ay) * ny + (pz - az) * nz;
    var dq = (qx - ax) * nx + (qy - ay) * ny + (qz - az) * nz;
    if (!((dp > eps && dq < -eps) || (dp < -eps && dq > eps))) return false;
    var t = dp / (dp - dq);
    var x = px + (qx - px) * t, y = py + (qy - py) * t, z = pz + (qz - pz) * t;
    /* Inside each edge by eps: the in-plane distance from the edge's line,
     * signed so inside is positive for this winding. */
    for (var k = 0; k < 3; k++) {
      var i0 = ti + k * 3, i1 = ti + ((k + 1) % 3) * 3;
      var ex = T[i1] - T[i0], ey = T[i1 + 1] - T[i0 + 1], ez = T[i1 + 2] - T[i0 + 2];
      var wx = x - T[i0], wy = y - T[i0 + 1], wz = z - T[i0 + 2];
      var cx = ey * wz - ez * wy, cy = ez * wx - ex * wz, cz = ex * wy - ey * wx;
      var el = Math.sqrt(ex * ex + ey * ey + ez * ez);
      if (!(el > 1e-12) || (cx * nx + cy * ny + cz * nz) / el <= eps) return false;
    }
    return true;
  }
  function triBox(T, i) {
    return [Math.min(T[i], T[i + 3], T[i + 6]), Math.min(T[i + 1], T[i + 4], T[i + 7]), Math.min(T[i + 2], T[i + 5], T[i + 8]),
            Math.max(T[i], T[i + 3], T[i + 6]), Math.max(T[i + 1], T[i + 4], T[i + 7]), Math.max(T[i + 2], T[i + 5], T[i + 8])];
  }
  function boxesMeet(a, b, eps) {
    return a[0] <= b[3] + eps && b[0] <= a[3] + eps && a[1] <= b[4] + eps && b[1] <= a[4] + eps &&
           a[2] <= b[5] + eps && b[2] <= a[5] + eps;
  }
  function soupsPenetrate(A, B, eps) {
    var na = A.length / 9, nb = B.length / 9, bb = new Array(nb), i, j;
    for (j = 0; j < nb; j++) bb[j] = triBox(B, j * 9);
    for (i = 0; i < na; i++) {
      var ab = triBox(A, i * 9);
      for (j = 0; j < nb; j++) {
        if (!boxesMeet(ab, bb[j], eps)) continue;
        var ai = i * 9, bi = j * 9;
        for (var e = 0; e < 3; e++) {
          var p = e * 3, q = ((e + 1) % 3) * 3;
          if (crosses(A, ai + p, ai + q, B, bi, eps)) return true;
          if (crosses(B, bi + p, bi + q, A, ai, eps)) return true;
        }
      }
    }
    return false;
  }
  /* A closed box swallowing a small part whole crosses no edge, so for a
   * box against a non-box the box is also asked whether it contains one of
   * the other's vertices: a lamp inside a slab being moved over it. */
  function obbContains(B, p, eps) {
    var d = [p[0] - B.c[0], p[1] - B.c[1], p[2] - B.c[2]];
    for (var a = 0; a < 3; a++) if (!(Math.abs(dot(d, B.u[a])) < B.h[a] - eps)) return false;
    return true;
  }

  /* ---- the scene ---------------------------------------------------------
   * Every part with a mesh: its world triangles, world bounds, and its box
   * when it is one. Refreshed for the parts that moved. */
  function entryFor(doc, k, D) {
    var n = doc.json.nodes[k];
    if (n.mesh === undefined) return null;
    var mt = G.meshTris(doc, n.mesh);
    if (!mt.n) return null;
    var W = D ? G.mul(D, doc.world[k]) : doc.world[k], T = new Float64Array(mt.pos.length);
    var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (var i = 0; i < mt.pos.length; i += 3) {
      var p = G.apply(W, [mt.pos[i], mt.pos[i + 1], mt.pos[i + 2]]);
      for (var a = 0; a < 3; a++) {
        T[i + a] = p[a];
        if (p[a] < lo[a]) lo[a] = p[a];
        if (p[a] > hi[a]) hi[a] = p[a];
      }
    }
    return { k: k, tris: T, lo: lo, hi: hi, obb: mt.isBox ? obbOf(W, mt.lo, mt.hi) : null };
  }
  function build(doc) {
    var S = { doc: doc, entries: {}, list: [] };
    doc.json.nodes.forEach(function (_, k) {
      var e = entryFor(doc, k);
      if (e) { S.entries[k] = e; S.list.push(k); }
    });
    var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    S.list.forEach(function (k) {
      var e = S.entries[k];
      for (var a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], e.lo[a]); hi[a] = Math.max(hi[a], e.hi[a]); }
    });
    S.lo = lo; S.hi = hi;
    /* The tolerance: a hair over float noise at this model's size. Models
     * run from a pad site tens of metres across to a 400 m station; float32
     * vertices are good to ~1e-7 of their distance from the origin. */
    var span = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1);
    S.eps = Math.max(1e-4, span * 2e-6);
    return S;
  }
  /* After a part's matrix changes. A structural edit (duplicate, delete)
   * renumbers parts: build again instead. */
  function refresh(S, keys) {
    keys.forEach(function (k) {
      var e = entryFor(S.doc, k);
      if (e) { if (!S.entries[k]) S.list.push(k); S.entries[k] = e; }
      else if (S.entries[k]) { delete S.entries[k]; S.list = S.list.filter(function (x) { return x !== k; }); }
    });
  }

  /* One pair: how it stands, as { pen, depth }. `pen` is whether it
   * penetrates past `allow` (the depth it is permitted, for a box pair). */
  function pair(m, o, eps, allow) {
    if (m.obb && o.obb) {
      var dep = obbDepth(m.obb, o.obb);
      return { pen: dep > (allow || 0) + eps, depth: dep, boxes: true };
    }
    var hit = soupsPenetrate(m.tris, o.tris, eps) ||
              (m.obb && obbContains(m.obb, [o.tris[0], o.tris[1], o.tris[2]], eps)) ||
              (o.obb && obbContains(o.obb, [m.tris[0], m.tris[1], m.tris[2]], eps));
    return { pen: !!hit, depth: null, boxes: false };
  }

  /* The moving parts, changed by D, against everything else. `ctx` is what
   * the drag started with (start()); returns the first part they newly
   * penetrate, or all of them if `all`. */
  function hits(S, moving, D, ctx, all) {
    var mine = {}, found = [], eps = S.eps;
    moving.forEach(function (k) { mine[k] = true; });
    var ms = moving.filter(function (k) { return S.entries[k]; }).map(function (k) { return entryFor(S.doc, k, D); });
    if (!ms.length) return found;
    var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    ms.forEach(function (m) { for (var a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], m.lo[a]); hi[a] = Math.max(hi[a], m.hi[a]); } });
    var whole = [lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]];
    for (var q = 0; q < S.list.length; q++) {
      var k = S.list[q];
      if (mine[k]) continue;
      var o = S.entries[k], ob = [o.lo[0], o.lo[1], o.lo[2], o.hi[0], o.hi[1], o.hi[2]];
      if (!boxesMeet(whole, ob, -eps)) continue;
      for (var i = 0; i < ms.length; i++) {
        var m = ms[i];
        if (!boxesMeet([m.lo[0], m.lo[1], m.lo[2], m.hi[0], m.hi[1], m.hi[2]], ob, -eps)) continue;
        var key = m.k + '|' + k;
        if (ctx && ctx.excused[key]) continue;
        if (pair(m, o, eps, ctx ? ctx.depth[key] : 0).pen) { found.push(k); break; }
      }
      if (found.length && !all) return found;
    }
    return found;
  }

  /* What the drag starts with: for every pair already in each other, the
   * depth a box pair may keep, or the excuse for a pair that is not. */
  function start(S, moving) {
    var ctx = { depth: {}, excused: {}, names: [] }, eps = S.eps, mine = {};
    moving.forEach(function (k) { mine[k] = true; });
    moving.forEach(function (mk) {
      var m = S.entries[mk];
      if (!m) return;
      S.list.forEach(function (k) {
        if (mine[k]) return;
        var o = S.entries[k];
        if (!boxesMeet([m.lo[0], m.lo[1], m.lo[2], m.hi[0], m.hi[1], m.hi[2]], [o.lo[0], o.lo[1], o.lo[2], o.hi[0], o.hi[1], o.hi[2]], -eps)) return;
        var p = pair(m, o, eps, 0);
        if (!p.pen) return;
        if (p.boxes) ctx.depth[mk + '|' + k] = p.depth;
        else { ctx.excused[mk + '|' + k] = true; ctx.names.push(k); }
      });
    });
    return ctx;
  }

  /* ---- the sweep ----------------------------------------------------------
   * Dof(t) is the moving parts' world change at fraction t of the move
   * (identity at 0). `travel` is the farthest any of their points goes at
   * t = 1, and `depth` their extent along the path: steps no longer than
   * that overlap, so nothing is jumped. */
  function sweep(S, moving, Dof, opts) {
    opts = opts || {};
    var ctx = opts.ctx || start(S, moving);
    var travel = Math.max(opts.travel || 0, 0), depth = Math.max(opts.depth || 0, S.eps * 50);
    var n = Math.max(1, Math.ceil(travel / (depth * 0.9)));
    if (n > 600) n = 600;              // ~1 s of sampling already; past it, accept coarser steps
    var clear = 0, blockedAt = -1, blocker = -1;
    for (var s = 1; s <= n; s++) {
      var t = s / n, h = hits(S, moving, Dof(t), ctx, false);
      if (h.length) { blockedAt = t; blocker = h[0]; break; }
      clear = t;
    }
    if (blockedAt < 0) return { t: 1, blocker: -1, ctx: ctx };
    var lo = clear, hi = blockedAt;
    for (var it = 0; it < 40 && (hi - lo) * travel > S.eps * 0.5; it++) {
      var mid = (lo + hi) / 2, hh = hits(S, moving, Dof(mid), ctx, false);
      if (hh.length) { hi = mid; blocker = hh[0]; } else lo = mid;
    }
    return { t: lo, blocker: blocker, ctx: ctx };
  }

  var C = { build: build, refresh: refresh, hits: hits, start: start, sweep: sweep,
            obbOf: obbOf, obbDepth: obbDepth, soupsPenetrate: soupsPenetrate, crosses: crosses };
  global.WorkshopCollide = C;
  if (typeof module !== 'undefined' && module.exports) module.exports = C;
})(typeof window !== 'undefined' ? window : globalThis);
