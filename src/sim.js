/* sim.js — where the clockwork meets the chaos.
 *
 * Two different kinds of motion live in this file, on purpose:
 *
 *   Bodies (planets, moons, stations) are ON RAILS. Their position is
 *   evaluated analytically from orbital elements at time t. No integration,
 *   no error accumulation, no possibility of decay or ejection. You can warp
 *   a thousand years ahead, or come back from hyperspace, and the system is
 *   exactly where the maths says it should be.
 *
 *   The ship is FREE. It feels the summed Newtonian pull of every massive
 *   body at once — no sphere-of-influence switching, no fudging — integrated
 *   with RK4. That is where the interesting gameplay lives: slingshots,
 *   transfer burns, and the fact that a badly planned orbit really will put
 *   you into a mountain.
 */
(function (global) {
  'use strict';

  var V = global.V || require('./vec3.js');
  var K = global.Kepler || require('./kepler.js');
  /* Bound the same way, and needed for the same reason vec3 is: wreckage is
   * hashed off the victim's id rather than rolled. Bound at the top rather
   * than reached for through `global` at the call site — regCode below does
   * that and falls back to a hash of ZERO when it is missing, which for a
   * registration is a cosmetic wrong answer and for a debris field would be
   * every shard thrown in exactly the same direction. Under a browser-shaped
   * harness the globals hang off `window`, not off node's global, so the
   * bare name does not resolve; this is what the require fallback is for. */
  var RNG = global.RNG || require('./rng.js');
  /* The reference hull is defined in generate.js, because the generator has
   * to know what a ship can do before it can decide where ports may be. */
  var Gen = global.Gen || (typeof require !== 'undefined' ? require('./generate.js') : null);
  var SPEC = (Gen && Gen.SHIP_SPEC) || {};

  /* Gravitational parameter governing a body's orbit about its parent.
   * Using (parent + self) keeps finalize() and the evaluator in agreement.
   *
   * `orbit.mu`, when present, overrides it (2026-11-03, stars plan stage 1,
   * claude/stars-and-systems-plan.md §2). A star in a binary rides an
   * ellipse about the pair's BARYCENTRE, which is a point and not a mass:
   * the pull that bends star A round it is the other star's, G·M_B/r², with
   * r the separation, not A's distance from the centre. Written in A's own
   * distance r_A = r·M_B/M that is mu = G·M_B³/M² — which no (parent +
   * self) sum can produce, so the orbit carries it. finalize() reads the
   * same field for the period, so the two still cannot disagree. Nothing
   * sets it yet; every orbit in every generated system takes the old path. */
  function orbitMu(body, sys) {
    if (body.orbit.mu != null) return body.orbit.mu;
    var parent = sys.byId[body.orbit.parent];
    return parent.mu + body.mu;
  }

  /* ---- rails ---------------------------------------------------------- */

  /* Absolute world position of a body at time t.
   * Cached per time value: a single frame asks for the same positions many
   * times (render, gravity substeps, HUD), and a moon's position requires
   * walking up to its planet and then to the star. */
  /* ---- bolted to the ground --------------------------------------------
   * A surface port has no orbit. It sits at a latitude and longitude on a
   * spinning world, which makes its position a pure function of t exactly
   * like everything else here — just driven by the world's rotation rather
   * than by Kepler's equation. Same guarantee: exact a thousand years out,
   * no integration, no drift.
   *
   * Worth noticing that this gives a pad a real velocity. A world turning
   * once a day carries its ports round at a few hundred metres a second,
   * so landing means matching that, and taking off hands it back to you. */
  /* ---- A ROCK AS A BODY (2026-12-12) --------------------------------------
   * Belt and Trojan rocks are hashed members of a field (rings.js
   * fieldMember): a rail, a size, a shape and a spin, and until now nothing
   * a ship could stand on. Astra: "make drones work on asteroids as well as
   * planets", with a grav-drive to set down on them. Rather than write the
   * landing, the landed pose, the save and the drone's ground point a second
   * time for rocks - and have the two drift apart, which is what
   * landingDamage was unified to stop - a rock that something stands on gets
   * a STAND-IN BODY, and the code that already lands on worlds runs on it.
   *
   * IT IS IN sys.byId AND NEVER IN sys.bodies. byId is only ever looked up
   * by id; bodies is walked by gravity, the impact loop, the charts, the
   * traffic and the generator's own tests. A rock in that list would pull
   * on things, be crashed into, and change what a seed "contains". So a
   * stand-in is made on demand, cached on the system, and found by id.
   *
   * ITS FRAME IS THE ONE THE RENDERER DRAWS. A world's rotation is a period,
   * a tilt and a phase; a rock's is Rings.rockBasis, an arbitrary axis and
   * a rate hashed from its spin. A spot kept as lat/lon in THAT basis
   * (x right, y up, z the spin axis) stays on the same face of the drawn
   * rock, which a spot in any other frame would slide across. */
  function rockMember(body, sys, t) {
    var R = global.Rings, rr = body.rockRef;
    return R.fieldMember(rr.field, rr.i, sys, t);
  }
  function rockRate(spin) { return 0.0007 + 0.0098 * ((spin * 7.13) % 1); }   // rad/s: rings.js rockBasis's own
  function rockBody(sys, rockId) {
    if (!sys || typeof rockId !== 'string') return null;
    var have = sys.byId && sys.byId[rockId];
    if (have) return have.kind === 'rock' ? have : null;
    var R = global.Rings, cut = rockId.lastIndexOf(':');
    if (!R || !R.fieldMember || cut < 1) return null;
    var fid = rockId.slice(0, cut), i = +rockId.slice(cut + 1), field = null, belt = null;
    if (!(i >= 0) || i !== Math.floor(i)) return null;
    (sys.belts || []).forEach(function (b) {
      (b.fields || []).forEach(function (f) { if (f.id === fid) { field = f; belt = b; } });
    });
    if (!field || i >= field.count) return null;
    var m = R.fieldMember(field, i, sys, 0);
    var kind = R.memberKind ? R.memberKind(field, m) : 'stone';
    /* Mining's own figure where it is loaded, so the two cannot disagree
     * about what a rock weighs; a plain stony sphere where it is not. */
    var tonnes = global.Mining && global.Mining.rockMass0
      ? global.Mining.rockMass0({ size: m.size, kind: kind })
      : 2.5 * (4 / 3) * Math.PI * Math.pow(m.size * 1000, 3) * 0.5;
    var body = {
      id: rockId, kind: 'rock', name: (field.name || 'Field') + ' rock ' + i,
      radius: m.size, mass: tonnes * 1000, atmosphere: null,
      rockRef: { beltId: belt.id, fieldId: fid, field: field, i: i, spin: m.spin, shape: m.shape, kind: kind }
    };
    sys.byId[rockId] = body;
    return body;
  }
  function isRock(body) { return !!(body && body.kind === 'rock'); }
  /* lat/lon in the rock's own basis -> a world offset and its velocity. */
  /* THE GROUND ON A ROCK IS ITS DRAWN SURFACE, NOT ITS SIZE (2026-12-12;
   * rings.js rockSurfaceR has the why). `radius` stays the mesh's scale -
   * reach, mass and the rail all want that - and everything that puts a
   * thing ON the rock asks here for how far out the ground is that way. */
  function rockGroundDir(body, ex, ey, ez) { return body.radius * rockFace(body, ex, ey, ez).r; }
  /* { r, n } in unit radii: the shape's own face, or the level floor a drone
   * has cut into THIS rock there (rockshelf.js, 2026-12-13). The cut is kept
   * on the stand-in and joined here, not in Rings.rockSurface, because that
   * answer is shared by every rock of the same shape. */
  function rockFace(body, ex, ey, ez) {
    var R = global.Rings, sf = R.rockSurface ? R.rockSurface(body.rockRef.shape, ex, ey, ez) : { r: 1, n: [ex, ey, ez] };
    return body.shelf && global.RockShelf ? global.RockShelf.ground(body.shelf.spec, body.shelf.p, ex, ey, ez, sf) : sf;
  }
  /* The same, for a point in space: the ground's distance from the rock's
   * centre along the line out to `pos`. */
  function rockGround(body, sys, t, pos) {
    var c = bodyState(body, sys, t).pos, rel = V.sub(pos, c), l = V.len(rel);
    if (!(l > 1e-12)) return body.radius;
    var bs = global.Rings.rockBasis({ spin: body.rockRef.spin }, t);
    return rockGroundDir(body, V.dot(rel, bs.right) / l, V.dot(rel, bs.up) / l, V.dot(rel, bs.fwd) / l);
  }
  function rockOffset(body, at, t) {
    var bs = global.Rings.rockBasis({ spin: body.rockRef.spin }, t);
    var cl = Math.cos(at.lat);
    var ex = cl * Math.cos(at.lon), ey = cl * Math.sin(at.lon), ez = Math.sin(at.lat);
    /* The point on the face, then `elevation` off it ALONG THE FACE'S
     * NORMAL - a thing stands square to the ground it is on, and on a rock
     * that is not the line to the centre. `up` is that normal, for
     * updateLandedShip. */
    var sf = rockFace(body, ex, ey, ez);
    var foot = V.scale(V.add(V.add(V.scale(bs.right, ex), V.scale(bs.up, ey)), V.scale(bs.fwd, ez)), body.radius * sf.r);
    var up = V.add(V.add(V.scale(bs.right, sf.n[0]), V.scale(bs.up, sf.n[1])), V.scale(bs.fwd, sf.n[2]));
    var pos = V.add(foot, V.scale(up, at.elevation || 0));
    return { pos: pos, vel: V.cross(V.scale(bs.fwd, rockRate(body.rockRef.spin)), pos), up: up };
  }

  function surfaceOffset(host, port, t) {
    if (host.rockRef) return rockOffset(host, port, t);
    var rot = host.rotation || { period: 86400, tilt: 0, phase: 0 };
    var w = K.TAU / rot.period;                  // rad/s, signed
    var lon = port.lon + rot.phase + w * t;
    var clat = Math.cos(port.lat), slat = Math.sin(port.lat);
    // Body-fixed equatorial frame, then tipped by the axial tilt about x.
    var ex = clat * Math.cos(lon), ey = clat * Math.sin(lon), ez = slat;
    var ct = Math.cos(rot.tilt), st = Math.sin(rot.tilt);
    var r = host.radius + (port.elevation || 0);
    var px = ex * r, py = (ey * ct - ez * st) * r, pz = (ey * st + ez * ct) * r;

    // v = omega x r, with omega = (0,0,w) tipped by the same rotation.
    var oy = -st * w, oz = ct * w;
    var vx = oy * pz - oz * py, vy = oz * px, vz = -oy * px;
    /* `az` turns the whole tipped frame about system z, which is what lets
     * a pole lean in any direction rather than only toward -y. Only the
     * tidally locked worlds use it (their pole stands on their own orbit's
     * normal, so `az` is the orbit's node); everything else leaves it
     * undefined and takes exactly the old path. */
    if (rot.az) {
      var ca = Math.cos(rot.az), sa = Math.sin(rot.az);
      return {
        pos: { x: ca * px - sa * py, y: sa * px + ca * py, z: pz },
        vel: { x: ca * vx - sa * vy, y: sa * vx + ca * vy, z: vz }
      };
    }
    return {
      pos: { x: px, y: py, z: pz },
      vel: { x: vx, y: vy, z: vz }
    };
  }

  function bodyState(body, sys, t) {
    var cache = sys._cache;
    if (cache.t !== t) { cache.t = t; cache.pos = {}; cache.vel = {}; }
    var hit = cache.pos[body.id];
    if (hit) return { pos: hit, vel: cache.vel[body.id] };

    var pos, vel;
    if (body.fieldRef || body.rockRef) {
      var fst = bodyStateAt(body, sys, t);
      pos = fst.pos; vel = fst.vel;
    } else if (body.surface) {
      var hostState = bodyState(body.parentBody, sys, t);
      var off = surfaceOffset(body.parentBody, body, t);
      pos = V.add(hostState.pos, off.pos);
      vel = V.add(hostState.vel, off.vel);
    } else if (!body.orbit) {
      pos = V.zero();
      vel = V.zero();
    } else {
      var rel = K.state(body.orbit, orbitMu(body, sys), t);
      var parent = bodyState(sys.byId[body.orbit.parent], sys, t);
      pos = V.add(parent.pos, rel.pos);
      vel = V.add(parent.vel, rel.vel);
    }
    cache.pos[body.id] = pos;
    cache.vel[body.id] = vel;
    return { pos: pos, vel: vel };
  }

  function bodyPosition(body, sys, t) { return bodyState(body, sys, t).pos; }
  function bodyVelocity(body, sys, t) { return bodyState(body, sys, t).vel; }

  /* Where a surface port's mouth is, regardless of how far underground the
   * port itself sits. For an open pad this is just bodyState(port, ...) —
   * elevation is already 0. For an underground bay it is the point on the
   * actual surface directly above the bay: same lat/lon, same rotation,
   * elevation 0. Docking, distances and the rest of the sim only ever care
   * where the port TRULY is (bodyState); this is purely for the entrance a
   * pilot can see from outside — the visual anchor render.js hangs the
   * shaft mesh from, and nothing else. */
  /* The ground frame at a surface port: local vertical plus two axes lying
   * flat on the ground. Derived exactly the way the renderer derives the
   * frame it draws the bay's mesh in — same cross products, same order —
   * because a berth computed in a different basis than the one the hangar
   * was drawn in is a ship parked in the wall. */
  function groundBasis(port, sys, t) {
    var host = port.parentBody;
    if (!host) return null;
    var ent = portEntrance(port, sys, t);
    var hs = bodyState(host, sys, t);
    var up = V.norm(V.sub(ent.pos, hs.pos));
    if (V.len(up) < 1e-9) return null;
    var east = V.norm(V.cross({ x: 0, y: 0, z: 1 }, up));
    if (V.len(east) < 1e-6) east = V.norm(V.cross({ x: 0, y: 1, z: 0 }, up));
    return { up: up, east: east, north: V.cross(east, up), entrance: ent };
  }

  /* ---- WHERE A SEAPORT'S TOWN IS (2026-12-29) ----------------------------
   * The floating town a sea platform stands off (generate.js seaCitySite),
   * in the world. ONE DERIVATION: main.js draws the town on this frame and
   * anything that goes there - a shuttle, a boat - steers for it, so the
   * two cannot disagree about where the quay is.
   *
   * ON THE SEA, NOT ON THE PORT'S TANGENT PLANE. Four kilometres out the
   * world has curved away under a flat frame by d*d/2R: 3.2 m on the
   * smallest world that has a platform (2,512 km), which is the town
   * hanging off the water on its columns with daylight under the pontoons.
   * So the centre is carried round the sphere, and `up` is the vertical
   * THERE.
   *
   * RIGID WITH THE RIG, NOT WITH THE SEABED. groundBasis's east is the
   * system's z crossed with up, which on a tilted world is not the
   * planet's own east: through a day the frame turns a little about the
   * vertical against the geography under it (found by the traffic work,
   * 2026-12-29). The rig is drawn on that frame and so is the town, so the
   * two keep their bearing to each other exactly - which is what a pad's
   * view and a ferry's lane need - and the pair turns together over open
   * water with nothing fixed to show it. A town anchored by latitude and
   * longitude instead would swing round the rig through the day.
   *
   * { pos, vel, up, toPort, left, r, quay, pad } - `pos` the town's centre
   * at sea level; `toPort` level and toward the rig, which is the mesh's
   * +x (Render.seaCityMesh) and the side its harbour is on; `left` its +y;
   * `quay` the boat landing at the water and `pad` the shuttle deck's
   * middle, both world positions. Null when the port has no town. */
  function seaCityBasis(port, sys, t) {
    var Gen = global.Gen;
    var c = Gen && Gen.seaCity ? Gen.seaCity(port) : null;
    /* A SEA TERMINAL's city is a port ashore (generate.js
     * attachSeaTerminals), tens to hundreds of kilometres off and over the
     * horizon: the same table, at the city, from where the city truly is
     * now - a bearing in the terminal's own frame would not hold through a
     * day (below). `far` says it is not in sight, `port` which it is; the
     * quay and the pad are the city itself. */
    var land = Gen && Gen.seaCityPort ? Gen.seaCityPort(sys, port) : null;
    if (!c && land && port.seaPlatform && port.parentBody) {
      var cb = groundBasis(land, sys, t), tb = groundBasis(port, sys, t);
      if (!cb || !tb) return null;
      var back = V.sub(tb.entrance.pos, cb.entrance.pos);
      var lvl = V.norm(V.addScaled(back, cb.up, -V.dot(back, cb.up)));
      return { pos: cb.entrance.pos, vel: V.clone(cb.entrance.vel), up: cb.up, toPort: lvl, left: V.cross(cb.up, lvl),
               r: (land.radius || 0.2) * 3, quay: cb.entrance.pos, pad: cb.entrance.pos, far: true, port: land };
    }
    if (!c || !port.parentBody) return null;
    var gb = groundBasis(port, sys, t);
    if (!gb) return null;
    var R = port.parentBody.radius;
    var centre = V.addScaled(gb.entrance.pos, gb.up, -R);
    function onSea(x, y, z) {
      var d = V.norm(V.add(V.scale(gb.up, R), V.add(V.scale(gb.east, x), V.scale(gb.north, y))));
      return { up: d, pos: V.addScaled(centre, d, R + (z || 0)) };
    }
    var at = onSea(c.x, c.y, 0);
    var flat = V.add(V.scale(gb.east, -Math.cos(c.bearing)), V.scale(gb.north, -Math.sin(c.bearing)));
    var toPort = V.norm(V.addScaled(flat, at.up, -V.dot(flat, at.up)));
    return { pos: at.pos, vel: V.clone(gb.entrance.vel), up: at.up, toPort: toPort, left: V.cross(at.up, toPort),
             r: c.r, quay: onSea(c.quay.x, c.quay.y, 0).pos, pad: onSea(c.pad.x, c.pad.y, c.padZ).pos };
  }

  /* ---- the same thing for something in orbit -----------------------------
   * groundBasis stands on a planet. An orbital station has no ground, so its
   * local frame is built from its own orbit: the model's +z along the orbit
   * normal, and its x/y spinning in the orbital plane.
   *
   * SAME SHAPE AS groundBasis ON PURPOSE — `up` is the model's +z, `east`
   * its +x, `north` its +y — because berthState is written against that
   * shape and a berth is a berth whether the shed is bolted to a rock or
   * flying round one. That is the whole of what was missing: the berth
   * arithmetic was already general, and only the frame was surface-only.
   *
   * IT MUST MATCH WHAT IS DRAWN, or ships park where the station is not.
   * The numbers below are main.js's `stationFrame`, moved here so there is
   * one derivation rather than two that have to be kept in agreement — the
   * rule the file already states about portModelFor, applied to the other
   * thing a port has to agree with itself about.
   *
   * THE SPIN, and which half of the model it belongs to. A model that
   * declares a `spin` bucket is drawn as a still shell with a turning ring
   * on top, and the bays are part of the SHELL: you dock to the hub, which
   * is precisely why the hub does not turn. Anything else holds still — see
   * the note on `frozen` below for why that default was inverted, and where
   * the question "does this model have a ring" now lives (Render.portSpins,
   * one copy, asked by the renderer that needs it). */
  function stationBasis(port, sys, t, still) {
    var host = port && port.parentBody;
    if (!host) return null;
    var ss = bodyState(port, sys, t);
    var hs = bodyState(host, sys, t);
    var up = V.norm(V.sub(ss.pos, hs.pos));
    if (V.len(up) < 1e-9) return null;
    var prograde = V.norm(V.sub(ss.vel, hs.vel));
    var normal = V.cross(up, prograde);
    if (V.len(normal) < 1e-9) return null;
    normal = V.norm(normal);
    /* SQUARE (2026-12-25). `prograde` was the direction of travel, and an
     * orbit that is not a circle does not travel quite square to the way up:
     * the frame leaned by the eccentricity, up to 0.0039, which at the rim of
     * a large station is 21 m. What is placed along the axes (the hull on the
     * rail, the model) leaned with it; what is measured against them (the
     * collision test, the docking tests) did not, so a wall was not quite
     * where it was hit. The third side of the square is the other two's. */
    prograde = V.cross(normal, up);
    /* One turn every couple of minutes, slower for bigger rings — as it
     * must be, or the rim runs at an absurd speed. */
    var rate = 0.06 / Math.max(0.4, port.radius || 1);
    /* STILL BY DEFAULT, and that is the opposite of what it used to be.
     *
     * The old default spun anything whose model declared no `stationSpin`
     * bucket — which is every model in the shipped library, so every
     * station in the game turned as one piece, docking throats and all.
     * That is precisely the case PORT-MODELS.md warns against: "a hub that
     * rotates with its own ring is not something a pilot can aim an
     * approach at." It is also the wrong read for the art, which is towers,
     * spines and cradles with flat decks and gantries rather than
     * centrifuges.
     *
     * So spin is opt-in now: a model turns only the geometry it puts in
     * `stationSpin`, and the renderer asks for that pass explicitly with
     * still=false. Everything else holds still, which is what the arrival
     * sequence needs to have something to aim at. Adding a real ring to a
     * model later is then purely additive. */
    var frozen = (still === undefined) ? true : !!still;
    var ang = frozen ? 0 : t * rate;
    return {
      up: normal,
      east: V.rotateAroundAxis(up, normal, ang),
      north: V.rotateAroundAxis(prograde, normal, ang),
      entrance: { pos: V.clone(ss.pos), vel: V.clone(ss.vel) }
    };
  }

  /* Either kind of port, one call. Everything that wants "where is this
   * port's local frame" should come through here rather than choosing. */
  function portBasis(port, sys, t) {
    if (!port) return null;
    return port.surface ? groundBasis(port, sys, t) : stationBasis(port, sys, t);
  }

  /* Which berth a ship gets. Stable per port and per hull size, so you are
   * put back in the same bay when you reload — a starport that reshuffles
   * its parking every time you look away is a starport you cannot learn.
   * Berth 0 is the large bay and is reserved for hulls that need it; the
   * rest take a small or a medium interchangeably. */
  function portHash(port) {
    var k = String((port && port.id) || 'x');
    var h = 0;
    for (var i = 0; i < k.length; i++) h = (h * 31 + k.charCodeAt(i)) >>> 0;
    return h;
  }

  /* A modelled port's berths as BOXES IN KILOMETRES, indexed exactly as
   * Gen.berthOffset indexes them. The shared sort is the whole point: if
   * this ordered them differently, berth 3 here and berth 3 there would be
   * two different alcoves and a ship would be measured against one and
   * parked in the other. */
  /* A model's berths IN ONE ORDER, and everything that indexes them goes
   * through here. The shared sort is the whole point: berthOffset places
   * the hull, berthBoxes measures whether it fits and berthRoom clamps the
   * camera inside it — three readers of "berth 3", and if any two of them
   * ordered the list differently they would be talking about different
   * alcoves. (generate.js's berthOffset carries the matching sort across
   * the module boundary; berths.test.js pins that the two agree.) */
  function sortedBerths(port) {
    var Gen = global.Gen;
    var mb = Gen && Gen.modelledBerths && Gen.modelledBerths(port);
    if (!mb || !mb.length) return null;
    return mb.slice().sort(function (a, b) {
      return a.mid[0] - b.mid[0] || a.mid[1] - b.mid[1] || a.mid[2] - b.mid[2];
    });
  }

  /* A CURTAIN IS A PLANE, NOT A ROOM (2026-11-03). Astra's spine-m refused
   * a clean seat in its own berth at its two small stations (Marrow
   * Platform 2.30 km, Waypoint Array 2.18 km, seed landing-sweep), and had
   * since af2b08b. A curtained bay's anchor is its force-field curtain - the
   * group's box is the curtain's sheet, 0.002 radii through along the
   * berth's normal - so berthBoxes measured the bay as 4.4 m deep at 2.18 km
   * and a courier (8.6 m in her smallest dimension) "did not fit". The
   * capture then looked for the nearest bay that did, found the heavy bay
   * more than BERTH_CAPTURE_KM away, and closed no clamps. Every curtain
   * berth in the library is a sheet like that (spine 0.002, the rest
   * 0.003-0.005); the larger stations only got away with it because the
   * sheet scales with the radius. The room behind the curtain is the art's
   * own `hangar` depth (model units, per bay group), the same number the
   * builder laid the bay out with; measured against the triangles it is
   * about half of what a ray straight in from the curtain travels before it
   * meets the back wall, so it errs short, which is the safe direction for
   * a fit. Only the axis the curtain faces along is replaced, and only when
   * the box is thinner than that. */
  var curtainDepthCache = {};
  function curtainDepth(port, b) {
    var R = global.Render, lib = global.PortLib;
    var id = (R && R.portModelFor) ? R.portModelFor(port) : null;
    var e = id && lib ? lib[id] : null;
    if (!e || !e.extras || !e.metresPerUnit || !b.node) return 0;
    var c = curtainDepthCache[id];
    if (!c) {
      c = curtainDepthCache[id] = {};
      e.extras.forEach(function (x) {
        if (x && x.data && typeof x.data.hangar === 'number' && x.data.berthKind) c[x.name] = x.data.hangar / e.metresPerUnit;
      });
    }
    return c[b.node] || 0;
  }

  function berthBoxes(port) {
    var sorted = sortedBerths(port);
    if (!sorted) return null;
    var r = (port && port.radius) || 1;
    return sorted.map(function (b) {
      if (!b.min || !b.max) return null;        // a berth with no extent
      var ext = [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];
      var n = b.normal;
      if (n) {
        var ax = Math.abs(n[0]) >= Math.abs(n[1]) ? (Math.abs(n[0]) >= Math.abs(n[2]) ? 0 : 2)
                                                  : (Math.abs(n[1]) >= Math.abs(n[2]) ? 1 : 2);
        var deep = curtainDepth(port, b);
        if (deep > ext[ax]) ext[ax] = deep;
      }
      return [ext[0] * r, ext[1] * r, ext[2] * r];
    });
  }

  /* THE ROOM A BERTHED SHIP IS ACTUALLY IN, in the port's own normalised
   * units, or null when the port has no model to ask.
   *
   * The camera clamp used to measure against bayGeometry's chamber for
   * everything, which is right for a shed built from the constant table and
   * wrong for a modelled station: the ring parks you in an alcove out on
   * the rim at 0.65 radii while the chamber table describes a hall at the
   * hub. Clamping to the hall would have hauled the eye across the station
   * and through several walls to get there. The alcove IS the room. */
  /* THE FLOOR AND THE CEILING ARE NOT THE BOX'S, and that is the same
   * lesson berthDeck already learned the hard way.
   *
   * The artist hung these anchors with their TOP at the deck and let them
   * extend DOWN through it, so `min[2]` is a hundred-odd metres inside the
   * plating and `max[2]` is barely above it. Handed to the camera clamp as
   * a room, that says there is most of a kilometre of headroom BELOW the
   * ship and none above — so the boom, pitched down, dropped straight
   * through the deck and the exterior view came up looking at the
   * underside of the plating. Astra: "we're under the deck."
   *
   * It was always saying that. What changed is that there is now something
   * down there to see: the hull used to float eighty metres up on a
   * standoff that scaled with the station, so the same boom spent its
   * length in open air, and the bay it ended up in was an unlit box either
   * way. Park the ship on the deck and dress the deck, and the bug has a
   * picture.
   *
   * So the floor is the MEASURED deck — the same plate berthDeck casts for
   * and the same one berthOffset stands the ship on, so the camera and the
   * hull cannot disagree about where the ground is — and the ceiling is a
   * bay's headroom above it rather than whatever the box happened to
   * reach. x and y are the box's own; those the artist did mean. */
  function berthRoom(port, i) {
    /* A SEA PLATFORM'S ROOM IS THE DOME over the pad (2026-11-02): the
     * square that fits inside it at the height a hull stands, from the deck
     * to most of the way up its crown - the box the camera can swing round
     * a berthed ship in without its eye going through the shell. */
    var GenS = global.Gen;
    if (port && port.seaPlatform && GenS && GenS.seaPad) {
      var sp = GenS.seaPad(i || 0), rS = port.radius || 1;
      var half = sp.dome * 0.70, deckZ = sp.deck;
      return { x0: (sp.x - half) / rS, x1: (sp.x + half) / rS,
               y0: (sp.y - half) / rS, y1: (sp.y + half) / rS,
               z0: deckZ / rS, z1: (deckZ + sp.rise * 0.85) / rS };
    }
    var sorted = sortedBerths(port);
    if (!sorted) return null;
    var k = ((i % sorted.length) + sorted.length) % sorted.length;
    var b = sorted[k];
    if (!b || !b.min || !b.max) return null;
    var R = global.Render, Gen = global.Gen;
    var deck = (R && R.berthDeck && R.portModelFor)
      ? R.berthDeck(R.portModelFor(port), k) : null;
    if (deck === null || deck === undefined) deck = b.min[2];
    /* The headroom the bay tables already carry, in the same units. A
     * modelled bay overrides it field by field, so this is the art's
     * answer wherever the art has one. */
    var g = (Gen && Gen.bayGeometry) ? Gen.bayGeometry(port) : null;
    var head = (g && g.ceilZ > g.floorZ) ? (g.ceilZ - g.floorZ) : (b.max[2] - b.min[2]);
    /* A curtain's box is its doorway, and she stands in the room behind it,
     * with as much open round her as Render.berthDeck measured (CURTAIN_BY). */
    var inBy = b.kind === 'curtain' ? standInOf(port, k) : null;
    if (inBy && inBy.length > 3) {
      var half = inBy[3];
      return { x0: b.mid[0] + inBy[0] - half, x1: b.mid[0] + inBy[0] + half,
               y0: b.mid[1] + inBy[1] - half, y1: b.mid[1] + inBy[1] + half,
               z0: deck, z1: deck + head };
    }
    return { x0: b.min[0], x1: b.max[0],
             y0: b.min[1], y1: b.max[1],
             z0: deck, z1: deck + head };
  }

  /* What this ship needs a berth to be. Read off the model it wears, via
   * the one function that knows which model that is. */
  function hullBox(ship) {
    var R = global.Render;
    /* YOUR HULL AT ITS TRUE SIZE (2026-10-25): a Capital is 250 m and a
     * Carrier 300 m (Render.hullLength), so the bay is measured against her
     * own model at that length. Every other player hull is still measured
     * as before — at 25 m they all fit everywhere, and nothing about where
     * they berth moves. */
    var C = global.Combat;
    if (ship && ship.hullId && !ship.cls && R && R.TRUE_LEN && R.TRUE_LEN[ship.hullId] && C && C.HULLS) {
      var h = C.HULLS[ship.hullId], spH = h && R.hullSpan ? R.hullSpan(h.mesh) : null;
      if (spH) {
        var k = R.hullLength(ship) / spH.l;
        return [spH.w * k, spH.h * k, spH.l * k];
      }
    }
    var kind = (ship && (ship.meshKind || ship.cls)) || 'courier';
    var sp = R && R.hullSpan ? R.hullSpan(kind) : null;
    return sp ? [sp.w, sp.h, sp.l] : [0.005, 0.005, 0.010];
  }

  /* CAN SHE USE THIS BAY AT ALL, before its size is asked: can it be flown to
   * from outside, and is there room round the hull where it parks.
   *
   * A bay you cannot fly to from outside is not on offer — the
   * refinery's small bays are reached through its heavy bay and a lift,
   * which this game does not carry a hull along yet.
   *
   * AND ROOM ROUND THE HULL WHERE IT PARKS. The fit check measures the
   * bay's box; this measures what is actually standing in it. One bay of
   * the large cylinder carries its lift chute through the alcove, and the
   * park point sits 0.0032 station radii from it — about four metres at
   * the smallest station, where the widest hull needs twelve. Measured
   * off the same boom table the camera uses, so the two agree. */
  function bayOnOffer(port, i, need) {
    var Gen = global.Gen, R = global.Render;
    var apR = Gen && Gen.berthApertures ? Gen.berthApertures(port, i) : null;
    /* A bay with a route in through a heavy bay is reachable whatever its
     * own doors face (2026-09-24, see Gen.berthRoute). */
    var viaR = Gen && Gen.berthRoute ? Gen.berthRoute(port, i) : null;
    /* ...provided that heavy bay can itself be reached from outside. */
    var apE = viaR && Gen.berthApertures ? Gen.berthApertures(port, viaR.entry) : null;
    if (apR && apR.reachable === false && !(viaR && (!apE || apE.reachable !== false))) return false;
    var role = (R && R.portModelFor) ? R.portModelFor(port) : null;
    if (!role || !R.boomLimit) return true;
    /* SIDEWAYS only — down is the deck, which the standoff already
     * owns, and the table's lift under the hull is nominal. */
    var near = Infinity;
    for (var q = 0; q < 24; q++) {
      var aq = q / 24 * Math.PI * 2;
      var lim = R.boomLimit(role, i, [Math.cos(aq), Math.sin(aq), 0]);
      if (lim < near) near = lim;
    }
    return !(isFinite(near) && near * (port.radius || 1) < Math.max(need[0], need[1]) / 2);
  }

  /* Does any bay at this port take this ship? A port with no modelled bays
   * has nothing to measure and takes her, as before.
   *
   * THE SAME QUESTION assignBerth ASKS (2026-12-24), because a port that
   * says yes has to have a bay to put her in. This used to ask about the box
   * and nothing else. At a Syndicate large yard under 1.263 km in
   * radius both big bays are boxes a Carrier goes in, and neither has room
   * round her, so she was let in here and given a small bay there, a third
   * of her length. Now such a yard turns her away, in words, like any other
   * too small for her.
   *
   * The box is asked first, being arithmetic. The room reads the model's
   * triangles, a third to half a second the first time at each station, so it
   * is asked only for a hull big enough to run short of it: a rescue lists
   * every port in the system at once, and a Talon should not wait on eight of
   * them for an answer that is always yes. The three hulls it has ever caught
   * are the Capital, the Crawler and the Carrier, 69 m and up across;
   * berthrefusal.test.js holds the smaller ones to the same answer. */
  var ROOM_ASKED_KM = 0.06;
  function berthFitsHull(ship, port) {
    var boxes = berthBoxes(port);
    if (!boxes || !boxes.length) return true;
    var need = hullBox(ship), any = false, i;
    var small = Math.max(need[0], need[1]) < ROOM_ASKED_KM;
    for (i = 0; i < boxes.length; i++) {
      if (!boxes[i] || !boxFits(need, boxes[i])) continue;
      if (small || bayOnOffer(port, i, need)) return true;
      any = true;
    }
    if (!any) return false;
    /* No bay on offer at all, and assignBerth waives the rule: the box is all
     * there is to go by, and a box takes her. */
    for (i = 0; i < boxes.length; i++) if (bayOnOffer(port, i, need)) return false;
    return true;
  }

  /* Does this hull go in this alcove? Both boxes are sorted longest-first
   * before comparing, which allows the hull to lie along whichever of the
   * berth's axes is the long one — berths in the library open along +x,
   * -x and -y, and requiring a particular correspondence would condemn a
   * bay for being modelled sideways. */
  function boxFits(need, box) {
    if (!box) return false;
    var a = need.slice().sort(function (x, y) { return y - x; });
    var b = box.slice().sort(function (x, y) { return y - x; });
    return a[0] <= b[0] && a[1] <= b[1] && a[2] <= b[2];
  }

  function boxVol(box) { return box ? box[0] * box[1] * box[2] : 0; }

  /* Which berth a ship gets, and where a port has a model it is decided by
   * MEASUREMENT rather than by a table.
   *
   * The old rule was "dryMass over 260 tonnes takes berth 0, everything
   * else takes a hash", and both halves were wrong once real station art
   * arrived. Mass is not size. And berth 0 is not the large bay: berthOffset
   * sorts a model's berths across the shed and marks the BIGGEST `large`,
   * which is index 2 on the ring, 3 on the spine and 1 on the cradle — so
   * every heavy hull was being sent to a rim alcove.
   *
   * It never showed, because the stations are drawn far larger than the
   * fleet they were modelled around: the smallest berth in the library is
   * about twenty-five times the length of the biggest hull, so nothing
   * could fail to fit and nothing checked. Both halves of that are fixed
   * here — the fit is measured, and ships.test.js now sweeps the whole
   * fleet against every station model, so a hull added later cannot quietly
   * stop fitting somewhere.
   *
   * An UNMODELLED port has no boxes to measure and keeps the old rule,
   * which is the right answer for a shed built from a constant table. */
  function assignBerth(ship, port) {
    var Gen = global.Gen;
    var boxes = berthBoxes(port);
    /* A sea platform: a large pad for a large hull, otherwise the port's
     * own ordinary pad - hashed, as the shed's is, so it is the same pad
     * every visit.
     *
     * AND THE ORDINARY PAD IS A CLOSE ONE (2026-12-29, seaPlayerPad): the
     * pads are no longer all one walk from the hub, and yours is one of
     * the four on the short tubes. A large hull goes further out because
     * a large dome has to stand further out (Gen.SEA_TUBE_KM).
     *
     * STILL BY MASS, and deliberately not by the size she is sold as
     * (needsLargeBerth's isBigHull, which is a station's rule: no way
     * through to the deeper berths for an L). A pad has no way through to
     * be too big for, and measured, every L hull is 34 to 51 m long under
     * a dome 100 m across - so sending a Peregrine to a large pad would
     * have taken her walk from 183 m to 212 on the day the complaint was
     * that it was too long. */
    if (port && port.seaPlatform && Gen && Gen.seaLarge) {
      var larges = seaLargePads();
      if ((ship && ship.dryMass || 0) > 260) return larges[portHash(port) % larges.length];
      return seaPlayerPad(port);
    }
    if (!boxes || !boxes.length) {
      var n0 = (Gen && Gen.BERTH_COUNT) || 6;
      var big = (ship && ship.dryMass || 0) > 260;   // t; freighters and up
      if (big || n0 < 2 || (ship && port && ship.lentBay === port.id)) return 0;
      return 1 + (portHash(port) % (n0 - 1));
    }

    var need = hullBox(ship);
    var fits = [], i;
    /* Only the bays on offer to her (bayOnOffer, the same question
     * berthFitsHull lets her in on). Only when a model declares NO such bay
     * at all is the rule waived, so a station is never left with nowhere to
     * put anybody. */
    var reach = [], anyReach = false;
    for (i = 0; i < boxes.length; i++) {
      reach[i] = bayOnOffer(port, i, need);
      if (reach[i]) anyReach = true;
    }
    for (i = 0; i < boxes.length; i++) {
      if (anyReach && !reach[i]) continue;
      if (boxFits(need, boxes[i])) fits.push(i);
    }
    /* NOTHING FITS is still an answer. A hull wedged into the largest bay
     * the port has is a wrong thing you can see and report; a ship with no
     * berth at all is a throw from inside the docking code. The test is
     * what turns the first into a build failure. */
    if (!fits.length) {
      var best = -1;
      for (i = 0; i < boxes.length; i++) {
        if (anyReach && !reach[i]) continue;
        if (best < 0 || boxVol(boxes[i]) > boxVol(boxes[best])) best = i;
      }
      return best < 0 ? 0 : best;
    }

    /* An L or XL hull: the L berths, wherever one takes her. One that has her
     * in the metal does not: a civil yard of 2.2 to 2.7 km has room to one
     * side of its heavy bay for a Capital and not for a Carrier, and she goes
     * down on the yard's lift there, as she did (measured 2026-12-25). */
    if (isBigHull(ship) && port && !port.surface) {
      var front = fits.filter(function (j) { return frontBay(port, j); }), hullF = front.length && front.length < fits.length ? railHull(ship, port) : null;
      if (front.length && (!hullF || front.some(function (j) { return railClears(port, j, hullF); }) ||
                           !fits.some(function (j) { return front.indexOf(j) < 0 && railClears(port, j, hullF); }))) fits = front;
    }

    /* UNLESS THE PORT LENT HER THE HEAVY BAY (2026-11-03): its small
     * berths were full and the heavy one free when it cleared her
     * (Combat.grantClearance, from berthStatus `lend`). Then the largest bay
     * that takes her — the heavy bay, wherever the model put it. */
    if (ship && port && ship.lentBay === port.id) {
      var big2 = fits[0];
      for (i = 1; i < fits.length; i++) if (boxVol(boxes[fits[i]]) > boxVol(boxes[big2])) big2 = fits[i];
      return big2;
    }
    /* The SMALLEST bay that takes it, so a courier does not park in the
     * heavy berth and leave a freighter circling. Ties broken by the port's
     * own hash, so the choice is still stable across a save and a reload. */
    fits.sort(function (a, b) { return boxVol(boxes[a]) - boxVol(boxes[b]) || a - b; });
    var floor = boxVol(boxes[fits[0]]) * 1.05;
    var band = fits.filter(function (j) { return boxVol(boxes[j]) <= floor; });
    /* AND THE WAY THERE HAS TO TAKE HER (2026-12-24, railClears). The berth
     * the hash gives, or if her rail to it goes through metal the next one
     * round that is clear, then the bigger bays in order; and if none is, the
     * biggest, which has a door of its own and the shortest way in. Asked one
     * at a time, since each asking walks a rail: a hull that fits her berth's
     * lift, which is nearly every hull at nearly every station, is asked
     * once, and berths where she always did. */
    var pick = portHash(port) % band.length, hullR = railHull(ship, port);
    for (i = 0; i < band.length; i++) {
      var j1 = band[(pick + i) % band.length];
      if (railClears(port, j1, hullR)) return j1;
    }
    for (i = band.length; i < fits.length; i++) if (railClears(port, fits[i], hullR)) return fits[i];
    return fits[fits.length - 1];
  }

  /* WHICH WAY A BERTHED HULL POINTS, in world space, and there is one of
   * these rather than three.
   *
   * A berth's outward direction used to be a scalar — ±1 along the port
   * frame's north — which can only express two of the six directions a bay
   * can open. That was survivable while every modelled shed was the same
   * shed, and stopped being survivable the moment real station art arrived:
   * a ring opens its side bays along ±x and a spine opens two opposed rows,
   * none of which is ±north.
   *
   * So when the model declares a normal, use it whole; otherwise fall back
   * to the scalar, which is still what an unmodelled port returns. Three
   * call sites needed this answer (the surface dock, the orbital dock and
   * the arrival rail's final leg) and three copies of it would have been
   * three chances to disagree about which way a ship is parked. */
  function berthFacing(basis, off) {
    if (off && off.normal) {
      var n = off.normal;
      /* Level on a level pad (Gen.berthOffset `level`): the normal's level
       * part. A tilted bay's normal points 10-60 degrees off the level, and
       * the hull was pitched nose-down into a cylinder pod's slope with it -
       * on a pad as flat as any other, she stands as level as any other. */
      if (off.level && Math.abs(n[0]) + Math.abs(n[1]) > 1e-6) n = [n[0], n[1], 0];
      /* LANDING GEAR DOWN IN A BAY THAT OPENS UP OR DOWN (2026-12-16,
       * Gen.berthOffset `vertical`). Astra: "the ship should also yaw and
       * or roll such that its landing legs will be in contact with the
       * surface of the launch gate when arriving there." Nose out along
       * the normal is nose straight up in the ring's launch bay - measured
       * on the stand, stood on her tail (the floor 16 m behind her middle)
       * with her belly 450 m from the far wall - and nose down into the
       * shut doors of the Syndicate yard's floor throats. So she is level
       * there: nose along the
       * normal's level part where it has one (the yard's throats lean ten
       * degrees, which is along their long side), and north where it has
       * none (the ring's; north is also the bay node's own up in every one
       * of them). Up is then the frame's up, and her belly is on the deck. */
      else if (off.vertical) {
        if (Math.abs(n[0]) + Math.abs(n[1]) > 0.05) n = [n[0], n[1], 0];
        else return V.clone(basis.north);
      }
      var v = V.addScaled(V.scale(basis.east, n[0]), basis.north, n[1]);
      v = V.addScaled(v, basis.up, n[2]);
      if (V.len(v) > 1e-9) return V.norm(v);
    }
    return V.norm(V.scale(basis.north, (off && off.facing) || 1));
  }

  /* ---- A STATION IS A SOLID OBJECT -------------------------------------
   *
   * Render.portSolidity voxelises a model once and answers "wall / open
   * space / room" for a point in its normalised frame. This is the half
   * that knows about PORTS rather than meshes: which role a port wears,
   * where its doors are, and how to get from a world position into the
   * model's own frame.
   *
   * The doors are cut here, on first use, because where a berth's throat
   * runs is something Gen.berthApertures answers off the art and render.js
   * has no business asking a second time. The bare grid is cached per ROLE;
   * the carved one per role AND radius, because the cut's lead is capped in
   * kilometres and so is a different length in radii at each size (see
   * CARVED below — this note used to say the opposite, which was the bug).
   *
   * A station with no modelled berths gets the hall's hatch cut instead,
   * straight down the hub axis, which is the route its arrival flies. */
  /* HOW FAR ALONG THE BERTH'S NORMAL THE STAND IS FROM THE BOX'S MIDDLE,
   * negated: add it to an aperture distance (gate, inner) to measure that
   * aperture from the stand instead.
   *
   * Gen.berthApertures measures the doors from the berth box's `mid` — the
   * renderer opens them there (berthMid) — while the arrival and the carve
   * walk out from the stand the hull parks on. For every side bay the two
   * points differ only across the normal, so this is zero and nothing
   * moved. For a bay that opens UPWARD (the ring's heavy bay) the stand is
   * on the floor and the middle is half a hall above it, and reading
   * `gate` from the stand put the doors 0.17 radii below the hatch they
   * belong to (2026-11-03, found with the deck fix in Render.berthDeck:
   * before that the stand was on the roof, and the doors read 0.19 radii
   * ABOVE the hatch, in open space). */
  function doorFromStand(ap, sx, sy, sz) {
    if (!ap || !ap.mid || !ap.normal) return 0;
    var n = ap.normal;
    return (ap.mid[0] - sx) * n[0] + (ap.mid[1] - sy) * n[1] + (ap.mid[2] - sz) * n[2];
  }

  /* THE DOOR OF A MODELLED ORBITAL BERTH, AND THE LINE IN TO IT, in the
   * model's normalised frame: `door`, the centre of the aperture (the box's
   * middle carried out to the outer leaves, which is where Gen.berthApertures
   * measures `gate` from); `entry`, the unit way out to open space; `bent`
   * when that is not the normal. The arrival rail (orbitalPath), the approach
   * lamps (Render.stationLightKit) and the carve that opens the occupancy grid
   * all read this, so the lights show the line that is flown and the line
   * that is flown is the one that is open. Null for a berth with no door. */
  function berthDoor(port, i) {
    var Gen = global.Gen;
    var ap = Gen && Gen.berthApertures ? Gen.berthApertures(port, i) : null;
    if (!ap || !ap.normal || !ap.mid || typeof ap.gate !== 'number') return null;
    var n = ap.normal, g = ap.gate;
    var e = ap.entry || n;
    var door = [ap.mid[0] + n[0] * g, ap.mid[1] + n[1] * g, ap.mid[2] + n[2] * g];
    /* AT THE HULL'S OWN HEIGHT in a door in a wall: centred across the
     * opening, level with the stand it rolls on to. The box's middle is
     * half a bay up in a tall throat (157 m at Threshold Dock's), and a run
     * in from there to the floor cuts the corner through whatever stands in
     * the throat — every civil yard's cradle frame, measured. A hatch in a
     * roof or a floor keeps its centre: the hull rises through its middle. */
    if (Math.abs(n[2]) < 0.5 && Gen.berthOffset && Gen.bayGeometry) {
      var off = Gen.berthOffset(port, i, true);
      door[2] = off.z + (Gen.bayGeometry(port).lift || 0);
      /* Unless her stand is inside, on a floor below the door (a high wall
       * door, Render.berthStandIn, 2026-11-04): then the line in is through
       * the middle of the doorway, and the stand's height would put it in
       * the wall under the sill. */
      if (standInOf(port, i)) door[2] = ap.mid[2];
      /* ...AND STILL ON THE DOOR'S OWN PLANE (2026-11-04). Moved straight
       * down a door tilted off the vertical (the Syndicate yards' throats,
       * 10 degrees), the point leaves its plane by the drop times the
       * normal's z: 0.005 radii, 21 m, at yard-syn-l once its S/M stands
       * came off their slots' roofs onto their floors (86 m down), and the
       * threshold, measured from it, stood the hull in the shut leaves. So
       * it is slid back onto the plane level, along the normal's level part. */
      var dz0 = door[2] - (ap.mid[2] + n[2] * g), h2 = 1 - n[2] * n[2];
      if (h2 > 1e-6 && Math.abs(n[2]) > 1e-6) {
        door[0] -= n[0] * dz0 * n[2] / h2;
        door[1] -= n[1] * dz0 * n[2] / h2;
      }
    }
    return {
      door: door,
      normal: n.slice(), entry: e.slice(),
      bent: (e[0] * n[0] + e[1] * n[1] + e[2] * n[2]) < 0.999
    };
  }

  /* ONTO A LEVEL PAD FROM ITS SIDE (2026-11-04). A tilted bay's pad
   * (Render.berthPad) is a slab with open space under it, and a hull carried
   * up to it from below - the cylinders' arm B and C pods, whose bore car
   * stops 0.09 radii under the pod - rode up through it to her stand: the
   * route search found no way round (cylinder-m b1, every corner it tried
   * was in the slab or the pod's floor). So the last corner before the stand
   * is put off the pad's edge, at the stand's height, on the side she comes
   * from: she comes up beside the pad and slides level onto it, the way she
   * comes in through a wall door. From above or level there is nothing to
   * go round, and nothing is added. */
  function padLanding(port, i, through, from, stand) {
    var R = global.Render;
    if (!R || !R.berthPad || !R.portModelFor) return;
    var pd = R.berthPad(R.portModelFor(port), i);
    if (!pd) return;
    var prev = through.length ? through[through.length - 1] : from;
    if (!prev || prev.z >= stand.z - 1e-4) return;
    var role = R.portModelFor(port);
    var hx = prev.x - stand.x, hy = prev.y - stand.y, hl = Math.sqrt(hx * hx + hy * hy);
    var a0 = hl > 1e-6 ? Math.atan2(hy, hx) : Math.atan2(pd.f[1], pd.f[0]);
    /* Off the pad by half the longest hull and her doorway margin (doorClear),
     * measured along the way she comes - out past the edge of a square pad
     * whichever way that is. The side she comes from first; where the climb
     * to it is through structure (the pod's own walls round its floor
     * opening, at cylinder-m b1), the other seven points of the compass, in
     * order of how far round they are. Each one is the corner only if the
     * climb to it and the slide off it onto the pad are both in the open. */
    var P = [prev.x, prev.y, prev.z], S = [stand.x, stand.y, stand.z];
    var doors = { open: 1, inner: 1, innerTo: 1 };
    /* Where she always came up, when the pad was put beside it (a routed
     * bay's, levelPads `from`): up there, then across. */
    if (pd.from) {
      through.push({ x: pd.from[0], y: pd.from[1], z: stand.z });
      return;
    }
    var first = null;
    for (var k = 0; k < 8; k++) {
      var ang = a0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * Math.PI / 4;
      var cx = Math.cos(ang), cy = Math.sin(ang);
      var d = pd.half * (Math.abs(cx * pd.f[0] + cy * pd.f[1]) + Math.abs(cx * pd.r[0] + cy * pd.r[1])) + doorClear(port);
      var C = [stand.x + cx * d, stand.y + cy * d, stand.z];
      if (!first) first = C;
      if (R.portSegmentHit && (R.portSegmentHit(role, P, C, doors) || R.portSegmentHit(role, C, S, doors))) continue;
      through.push({ x: C[0], y: C[1], z: C[2] });
      return;
    }
    /* Nowhere clear: the side she comes from, and the route search
     * (clearTransfer) is left to find its way round. */
    through.push({ x: first[0], y: first[1], z: first[2] });
  }

  /* The stand of a high wall door, moved in off its box (Render.berthStandIn),
   * or null. */
  /* Radii down from a curtained bay's sill to its floor, past which the door
   * is up a wall and not a step: the steps are 0.001 to 0.004, the walls
   * 0.12 to 0.27. */
  var SILL_DROP = 0.03;
  function standInOf(port, i) {
    var R = global.Render;
    if (!R || !R.berthStandIn || !R.portModelFor || !port || port.surface) return null;
    return R.berthStandIn(R.portModelFor(port), i || 0);
  }

  /* HOW FAR OUTSIDE THE LEAVES THE HULL WAITS for them to open, in station
   * radii: half the longest hull in the fleet, a quarter again for the
   * nose's turn and the leaves' own thickness, and 5 m. A threshold AT the
   * door plane put the front half of every hull through the shut doors for
   * the two and a half seconds they take to run back. */
  var DOOR_CLEAR_EXTRA_KM = 0.005;
  var longestHull = null;
  function doorClear(port) {
    var R = global.Render;
    if (longestHull === null) {
      longestHull = 0;
      var kinds = (R && R.HULL_ASSIGN) ? Object.keys(R.HULL_ASSIGN) : [];
      for (var i = 0; i < kinds.length; i++) {
        var sp = R.hullSpan(kinds[i]);
        if (sp && sp.l > longestHull) longestHull = sp.l;
      }
      if (!(longestHull > 0)) longestHull = (R && R.SHIP_LEN) || 0.025;
    }
    return (longestHull * 0.5 * 1.25 + DOOR_CLEAR_EXTRA_KM) / ((port && port.radius) || 1);
  }

  /* THE CARVE IS PER MODEL AND SIZE, not per model (2026-11-03). The grid
   * was carved in place, once per role, by whichever port asked first — but
   * the cut's lead (holdLead), its second corridor's (doorClear) and so its
   * length are in station radii worked from that port's OWN radius: a lead
   * capped in kilometres is a longer cut in radii at a small station than at
   * a big one. So a big station that happened to be asked first left every
   * smaller one wearing its model with a throat cut too short at the mouth,
   * and the hull holding off the doors came out in a wall. The bare grid is
   * still Render's, shared and never written; each (model, radius) gets its
   * own carved copy, which is 110 KB at SOLID_N 48. */
  var CARVED = {};
  function stationSolidity(port) {
    var R = global.Render, Gen = global.Gen;
    if (!R || !R.portSolidity || !Gen || !port || port.surface) return null;
    var role = R.portModelFor ? R.portModelFor(port) : null;
    if (!role) return null;
    var base = R.portSolidity(role);
    if (!base) return base;
    var ck = role + '@' + (+(port.radius || 1)).toPrecision(9);
    if (CARVED[ck] && CARVED[ck].base === base) return CARVED[ck];
    var sol = CARVED[ck] = { n: base.n, lo: base.lo, inv: base.inv, size: base.size,
                             grid: base.grid.slice(), carved: false, base: base };

    var g = Gen.bayGeometry(port);
    var n = Math.max(1, g.berths), cut = 0;
    for (var i = 0; i < n; i++) {
      var ap = Gen.berthApertures ? Gen.berthApertures(port, i) : null;
      if (!ap || !ap.normal || typeof ap.gate !== 'number') continue;
      var off = Gen.berthOffset(port, i, true);
      /* The doors are measured from the BOX'S middle (berthApertures), and
       * everything here walks from the STAND — see doorFromStand. */
      var shift = doorFromStand(ap, off.x, off.y, off.z);
      var gate = ap.gate + shift;
      /* From well outside the doors, in past the berth to the inner gate.
       * The lead matters: a corridor that starts AT the door plane leaves a
       * ship on final approach outside the cut and therefore inside a wall. */
      var lead = gate + holdLead(port) + 0.2;
      var deep = (typeof ap.inner === 'number') ? Math.max(0, -(ap.inner + shift)) : 0.2;
      var e0 = ap.entry;
      var bent = e0 && (e0[0] * ap.normal[0] + e0[1] * ap.normal[1] + e0[2] * ap.normal[2]) < 0.999;
      if (bent) {
        /* A way in that is not the normal: carve the line from open space
         * down to the door, then the throat itself — and never the straight
         * lead along the normal, which for a bay across a bore would carve
         * a corridor into the bay opposite. */
        var gx = off.x + ap.normal[0] * gate, gy = off.y + ap.normal[1] * gate,
            gz = off.z + ap.normal[2] * gate;
        var run = (ap.exit || 1) + holdLead(port) + 0.2;
        R.carveThroat(sol, [gx + e0[0] * run, gy + e0[1] * run, gz + e0[2] * run],
                      [-e0[0], -e0[1], -e0[2]], run, g.mouthR);
        R.carveThroat(sol, [gx, gy, gz],
                      [-ap.normal[0], -ap.normal[1], -ap.normal[2]], gate + deep, g.mouthR);
      } else {
        R.carveThroat(sol,
                      [off.x + ap.normal[0] * lead,
                       off.y + ap.normal[1] * lead,
                       off.z + ap.normal[2] * lead],
                      [-ap.normal[0], -ap.normal[1], -ap.normal[2]],
                      lead + deep, g.mouthR);
        /* And down the lamps' line from the door's centre, which is the
         * line the rail now flies outside the doors (berthDoor). The same
         * corridor wherever the stand is level with the door's middle; a
         * second, higher one in a bay taller than a hull. */
        var bd = berthDoor(port, i);
        if (bd) {
          var lead2 = holdLead(port) + 0.2 + doorClear(port);
          R.carveThroat(sol, [bd.door[0] + bd.normal[0] * lead2, bd.door[1] + bd.normal[1] * lead2,
                              bd.door[2] + bd.normal[2] * lead2],
                        [-bd.normal[0], -bd.normal[1], -bd.normal[2]], lead2 + Math.max(0, ap.gate), g.mouthR);
        }
      }
      cut++;
    }
    if (!cut && g.mouthZ > 0) {
      R.carveThroat(sol, [0, 0, g.mouthZ + holdLead(port) + 0.2], [0, 0, -1],
                    holdLead(port) + 0.2 + (g.mouthZ - g.floorZ), g.mouthR);
    }
    sol.carved = true;
    return sol;
  }

  /* What is at this world point, as far as this station is concerned:
   * Render.SOLID_WALL, SOLID_IN (a room) or SOLID_OUT (open space).
   *
   * portBasis, on the STILL frame, because that is the frame the shell is
   * drawn on and the frame the berths are placed in. A collision hull that
   * turned while the hull it represents did not would be a wall in a place
   * with no wall in it. */
  function stationSolidAt(port, pos, sys, t) {
    var R = global.Render;
    if (!R) return 2;
    var basis = portBasis(port, sys, t);
    if (!basis) return R.SOLID_OUT;
    var r = port.radius || 1;
    var rel = V.sub(pos, basis.entrance.pos);
    var x = V.dot(rel, basis.east) / r,
        y = V.dot(rel, basis.north) / r,
        z = V.dot(rel, basis.up) / r;

    var sol = stationSolidity(port);
    if (sol && R.solidityAt) {
      var cell = R.solidityAt(sol, x, y, z);
      return cell === R.SOLID_WALL && (inLayBy(port, x, y, z) || onCurtainStand(port, x, y, z)) ? R.SOLID_IN : cell;
    }

    /* NO MODEL TO VOXELISE — ports.js absent, or a station wearing nothing.
     * The constant table's hall is then the only room there is, and it is
     * the room the procedural mesh draws and the arrival flies into, so it
     * is the room that has to answer here. Nothing is WALL in this case:
     * without geometry there is no honest way to say where the metal is,
     * and inventing a box to bounce off would be worse than letting a ship
     * through a station that has no model. */
    var Gen = global.Gen;
    var g = (Gen && Gen.bayGeometry) ? Gen.bayGeometry(port) : null;
    if (!g) return R.SOLID_OUT;
    /* Up to the MOUTH rather than the ceiling: the throat above the hall is
     * inside the station too, and it is the half of the route where the sky
     * coming back is most obviously wrong. */
    if (Math.abs(x) <= g.chamberX && Math.abs(y) <= g.chamberY &&
        z >= g.floorZ && z <= g.mouthZ) return R.SOLID_IN;
    return R.SOLID_OUT;
  }

  /* IS THIS POINT INSIDE A STATION — in a room of one, rather than merely
   * near it? The orbital twin of insideShaft, and it exists for the same
   * reason: undocking used to drop the sky, the planets and the orbit lines
   * back on you while the hull was still in the throat, drawn straight
   * through the station around it. Being docked was never the question; the
   * question is whether something is over your head.
   *
   * Returns the port, so the caller can use it as the enclosure. */
  function insideStation(pos, sys, t) {
    var R = global.Render;
    if (!R || !sys || !sys.ports) return null;
    for (var i = 0; i < sys.ports.length; i++) {
      var p = sys.ports[i];
      if (!p || p.surface || !p.docking) continue;
      /* Cheap reject first: a point further off than the model can reach is
       * not in any room of it, and this is what keeps the sweep from asking
       * every port in the system for a grid it will never use. */
      var r = p.radius || 1;
      if (V.dist(pos, bodyPosition(p, sys, t)) > r * 1.8) continue;
      /* A ROOM, OR A DOORWAY. Both are inside the hull, and the doorway
       * half matters: a cut throat is made of cells that were METAL before
       * the doors were opened, so it never became a room and a ship halfway
       * through one would otherwise have the sky handed back to it in the
       * middle of the wall. What is NOT inside is the corridor's lead-in,
       * which was open space before the carve and still is — which is how
       * holding off the doors stays outdoors. */
      var at = stationSolidAt(p, pos, sys, t);
      if (at === R.SOLID_IN || at === R.SOLID_DOOR) return p;
    }
    return null;
  }

  /* IS THIS POINT IN OPEN SPACE, as far as this station is concerned — not
   * in a room of it, not in a doorway, and NOT IN ITS METAL (2026-11-03).
   *
   * insideStation answers "is something over your head" and so says null for
   * a point buried in a wall: a wall is not a room. That was the right
   * answer for the sky and the wrong one for the camera. main.js asked
   * `insideStation(eye) !== port` to decide that the cut-off view had
   * reached the outside, so a boom whose eye had only got as far as the
   * hull plating counted as out, and the view handed over to "the station
   * from space" with the eye inside a bulkhead — a screen of dark slab.
   * Measured by the sweep in berths.test.js: along the boom out of a berth
   * the eye passes through metal before it reaches space at most bays.
   * Outside means SOLID_OUT. */
  function outsideStation(port, pos, sys, t) {
    var R = global.Render;
    if (!R || !port) return true;
    return stationSolidAt(port, pos, sys, t) === R.SOLID_OUT;
  }

  /* Where in the world berth `i` of this port is, and which way the ship
   * parked in it faces. */
  function berthState(port, sys, t, i) {
    var Gen = global.Gen;
    /* portBasis, not groundBasis. This function was always general — the
     * berth offsets come out of bayGeometry, which reads a modelled bay
     * whether that model is a starport or a station — and the only thing
     * keeping it on the ground was this line. An orbital dock used to leave
     * the hull frozen wherever it happened to be when clearance came
     * through, which from the seat is a ship parked in open space a few
     * hundred metres off a station it is supposedly inside. */
    var basis = portBasis(port, sys, t);
    if (!basis || !Gen || !Gen.berthOffset) return null;
    var g = Gen.bayGeometry(port);
    var off = Gen.berthOffset(port, i || 0);
    var r = port.radius || 1;
    var p = V.addScaled(basis.entrance.pos, basis.up, (off.z + g.lift) * r);
    p = V.addScaled(p, basis.east, off.x * r);
    p = V.addScaled(p, basis.north, off.y * r);
    return { pos: p, vel: V.clone(basis.entrance.vel), basis: basis, off: off };
  }

  /* Where the port's control cabinet is standing right now, and how far the
   * ship is from it.
   *
   * Placed through `groundBasis` exactly as `berthState` places a berth —
   * the cabinet's offset is in the same mouth-relative pad-radii frame, so
   * this is one more consumer of that basis rather than a second derivation
   * of where the ground is. House rule 6.
   *
   * Returns null when the port has no cabinet (an orbital clamp), which is
   * the answer the caller needs in order to say why. */
  function controlState(port, sys, t) {
    var Gen = global.Gen;
    if (!Gen || !Gen.controlFor) return null;
    var c = Gen.controlFor(port, sys);
    if (!c) return null;
    var basis = groundBasis(port, sys, t);
    if (!basis) return null;
    var r = port.radius || 1;
    var p = V.addScaled(basis.entrance.pos, basis.up, c.at.z * r);
    p = V.addScaled(p, basis.east, c.at.x * r);
    p = V.addScaled(p, basis.north, c.at.y * r);
    return { control: c, pos: p, vel: V.clone(basis.entrance.vel),
             range: c.commsRange * r, basis: basis };
  }

  /* In range of the cabinet? Distance in world km against a range expressed
   * in pad radii, converted once here so no caller has to know the unit. */
  function controlInRange(ship, port, sys, t) {
    var cs = controlState(port, sys, t);
    if (!cs || !ship || !ship.pos) return false;
    return V.dist(ship.pos, cs.pos) <= cs.range;
  }

  function portEntrance(port, sys, t) {
    var host = port.parentBody;
    var hostState = bodyState(host, sys, t);
    var off = surfaceOffset(host, { lat: port.lat, lon: port.lon, elevation: 0 }, t);
    return { pos: V.add(hostState.pos, off.pos), vel: V.add(hostState.vel, off.vel) };
  }

  /* ---- gravity -------------------------------------------------------- */

  /* Summed gravitational acceleration at a point, in km/s^2.
   * Softened at 0.35 radii so a trajectory that clips a body's centre
   * produces a large-but-finite force rather than NaN; impacts are detected
   * separately and honestly. */
  /* WHAT THE SHIP FEELS IS WHAT THE RAILS ASSUME (stars stage 3, 2026-11-20;
   * claude/stars-and-systems-plan.md 2.3 - doctrine 3 applied to the stars).
   *
   * Every planet of a close pair rides a Kepler rail about a POINT MASS at
   * the barycentre. A ship that summed both stars where they really are
   * would feel the pair's quadrupole - about 1% of the stellar pull at a
   * planet's distance - and the planet would not: a ship parked round a
   * circumbinary world would drift off it by hundreds of km a day. So past
   * MONO_IN binary separations from the pair the two stars blend into one
   * point at their barycentre, completely by MONO_OUT. No planet sits inside
   * 2.8 separations (the circumbinary cut), so near any world the ship
   * feels exactly the mass its rail circles; close to the pair it feels the
   * stars where they are.
   *
   * A DISTANT companion is the same idea from the other side: the planets'
   * rails ignore her (she is hundreds of AU off and the whole inner system
   * falls toward her together), so until a ship is COMP_IN of the way from
   * the root to her she ignores her too, and feels her fully past COMP_OUT,
   * out where her own well and her own worlds are.
   *
   * With one star neither applies: k is exactly 1 and every float is the
   * float it was. */
  var MONO_IN = 1.5, MONO_OUT = 2.5, COMP_IN = 0.4, COMP_OUT = 0.6;
  function smooth01(lo, hi, x) {
    if (x <= lo) return 0;
    if (x >= hi) return 1;
    var u = (x - lo) / (hi - lo);
    return u * u * (3 - 2 * u);
  }
  function acceleration(pos, sys, t, out) {
    var ax = 0, ay = 0, az = 0;
    var list = sys.gravBodies;
    var pair = sys.pairBary || null, comp = sys.companion || null;
    var wMono = 0, wComp = 1, pp = null;
    if (pair && pair.separation > 0) {
      pp = bodyPosition(pair, sys, t);
      wMono = smooth01(MONO_IN * pair.separation, MONO_OUT * pair.separation, V.dist(pos, pp));
    }
    if (comp && comp.orbit) {
      /* Measured as a share of the way from the root to her, not in AU: her
       * orbit can be eccentric, and the stable zones of both ends (each
       * under 0.37 of the separation, Holman & Wiegert) must stay outside
       * the blend wherever she is. */
      var rootP = bodyPosition(sys.root, sys, t), compP = bodyPosition(comp, sys, t);
      var rr = V.dist(pos, rootP), rc = V.dist(pos, compP);
      wComp = smooth01(COMP_IN, COMP_OUT, rr / Math.max(1e-9, rr + rc));
      /* And out by her, the frame's own fall. Her rail is the RELATIVE orbit
       * (mu = root + her), so she and her worlds fall toward the root as if
       * it weighed both; a ship out there must too, or she parks beside a
       * world of hers and drifts off it. */
      if (wComp > 0) {
        var cx = rootP.x - pos.x, cy = rootP.y - pos.y, cz = rootP.z - pos.z;
        var c2 = cx * cx + cy * cy + cz * cz, cd = Math.sqrt(c2);
        var cf = comp.mu / (c2 * cd) * wComp;
        ax += cx * cf; ay += cy * cf; az += cz * cf;
      }
    }
    for (var i = 0; i < list.length; i++) {
      var b = list[i];
      var k = b.inPair ? 1 - wMono : b.distant ? wComp : 1;
      if (k <= 0) continue;
      var bp = bodyPosition(b, sys, t);
      var dx = bp.x - pos.x, dy = bp.y - pos.y, dz = bp.z - pos.z;
      var d2 = dx * dx + dy * dy + dz * dz;
      var soft = b.radius * 0.35;
      if (d2 < soft * soft) d2 = soft * soft;
      var d = Math.sqrt(d2);
      var f = b.mu / (d2 * d) * k; // mu / d^3, ready to multiply by the vector
      ax += dx * f; ay += dy * f; az += dz * f;
    }
    if (wMono > 0) {
      var mx = pp.x - pos.x, my = pp.y - pos.y, mz = pp.z - pos.z;
      var m2 = mx * mx + my * my + mz * mz, md = Math.sqrt(m2);
      var mf = pair.mu / (m2 * md) * wMono;
      ax += mx * mf; ay += my * mf; az += mz * mf;
    }
    if (out) { out.x = ax; out.y = ay; out.z = az; return out; }
    return { x: ax, y: ay, z: az };
  }

  /* Which body is currently in charge of this point. Drives the HUD
   * readout and the reference frame the player's apoapsis/periapsis are
   * quoted in - and the predictor, the comsats, the save's "near" line.
   *
   * BY SPHERE OF INFLUENCE, NOT BY PULL (2026-12-16). It used to be the body
   * exerting the strongest pull, and that is the wrong question: a planet
   * out-pulls its star only within a*sqrt(m/M) of it, while an orbit about
   * the planet is the right description out to its sphere of influence,
   * a*(m/M)^0.4 (Laplace), which for anything lighter than its parent is
   * much wider. A station in a high orbit round a light planet sat between
   * the two, and the game said it was orbiting the star: 85 of 708 such
   * stations across three seeds, 12% - "about one in eight", as it was
   * found. Close to a moon the planet often out-pulls the moon too.
   *
   * So: the deepest planet or moon whose sphere of influence holds the
   * point; and where none does, the strongest pull among what is left,
   * which is the old answer exactly - stars, barycentres and a distant
   * companion keep the rules frameBody below was written against. A sphere
   * is measured from the body's semi-major axis, so it does not breathe
   * with an eccentric orbit, and is cached on the body: it is a pure
   * function of the generated system. */
  /* Never inside the body's own skin. Six moons in 1,022 (kawartha and
   * beaverton, 40 stars each) come out of the generator light enough that
   * a*(m/M)^0.4 is under their own radius, and standing on one would then
   * be "orbiting" the planet. Whatever the conic says, a ship on or skimming
   * a world is at that world. */
  var SOI_FLOOR = 1.1;
  function soiRadius(b) {
    if (b._soi !== undefined) return b._soi;
    var par = b.parentBody, a = b.orbit && b.orbit.a;
    b._soi = (b.kind !== 'star' && b.kind !== 'barycentre' && par && par.mu > 0 && a > 0 && b.mu > 0)
      ? Math.max(a * Math.pow(b.mu / par.mu, 0.4), SOI_FLOOR * b.radius) : 0;
    return b._soi;
  }
  /* One pass, not two: this runs per step inside the trajectory predictor
   * (suggestedStep), the ~25 ms part of the frame, so each body's position
   * is worked out once and asked both questions. */
  function dominantBody(pos, sys, t) {
    var soiBest = null, soiR = Infinity, best = null, bestPull = -Infinity;
    var list = sys.gravBodies;
    for (var j = 0; j < list.length; j++) {
      var c = list[j], d = V.dist(bodyPosition(c, sys, t), pos), r = soiRadius(c);
      if (r > 0 && r < soiR && d <= r) { soiBest = c; soiR = r; }
      if (d < 1e-6) d = 1e-6;
      var pull = c.mu / (d * d);
      if (pull > bestPull) { bestPull = pull; best = c; }
    }
    return soiBest || best;
  }
  /* The old answer, kept for what it is: who pulls hardest here. */
  function strongestPull(pos, sys, t) {
    var best = null, bestPull = -Infinity;
    for (var i = 0; i < sys.gravBodies.length; i++) {
      var b = sys.gravBodies[i];
      var d = V.dist(bodyPosition(b, sys, t), pos);
      if (d < 1e-6) d = 1e-6;
      var pull = b.mu / (d * d);
      if (pull > bestPull) { bestPull = pull; best = b; }
    }
    return best;
  }

  /* ---- which body a FRAME is measured against (2026-11-03) ------------
   * dominantBody answers "who pulls hardest here", and for a single star
   * that is also the right answer to "what is my orbit about". Round a
   * close binary it is not: out in circumbinary space the two stars trade
   * the strongest pull back and forth every half binary period, and a
   * trajectory plot, an apoapsis readout or an attitude ladder measured
   * against "the dominant body" would flip between them with it — the
   * orbit you are actually on is about the PAIR. So beyond FRAME_BARY
   * binary separations from a barycentre, a star of it hands the frame up
   * to the barycentre itself (whose mu is the pair's summed mass, so the
   * conics come out right). Close in to either star you are in its own
   * well, and the star answers.
   *
   * Only a STAR climbs. A planet or moon that dominates is the frame
   * whatever it orbits — a circumbinary world is a world.
   *
   * 3 is the plan's figure (claude/stars-and-systems-plan.md §2): inside
   * ~2-3 a_bin no orbit is stable anyway, and outside it the pair is very
   * nearly a point mass. To be re-measured, per doctrine 6, once stage 2
   * generates real binaries.
   *
   * For a system whose dominant body has no barycentre over it — every
   * system the generator makes today — this is dominantBody exactly. */
  var FRAME_BARY = 3;
  function frameBody(pos, sys, t) {
    var dom = dominantBody(pos, sys, t);
    var b = dom;
    /* A DISTANT companion (stage 3) circles the whole system from hundreds
     * of AU: near her you are in her well, never the pair's. */
    while (b && (b.kind === 'star' || b.kind === 'barycentre') && !b.distant &&
           b.parentBody && b.parentBody.kind === 'barycentre') {
      var bc = b.parentBody;
      if (!(bc.separation > 0) ||
          V.dist(pos, bodyPosition(bc, sys, t)) <= FRAME_BARY * bc.separation) break;
      b = bc;
    }
    return b;
  }

  /* ---- where the light comes from (2026-11-03) ------------------------
   * Every lighting site used to take its sun direction off sys.root, which
   * is the star — until a binary's root is a barycentre, a point of empty
   * space with no light in it. This is the one place that answers instead:
   * up to three lights from sys.stars, each with its direction from `pos`,
   * its flux in the units `insolation` uses (L☉ / AU², so Earth = 1), and
   * its colour, plus `dir`, the flux-weighted direction a single-light
   * renderer should use until the shaders take several (stage 4 of
   * claude/stars-and-systems-plan.md).
   *
   * With ONE star, `dir` is that light's own dir, computed exactly as every
   * caller used to — V.norm(V.sub(bodyPosition(root), pos)) — and not run
   * through the weighting, so the floats are the old floats to the last
   * bit (test/stars.test.js holds it to that). Each light also carries its
   * star's `pos`, for the few sites that normalise by 1/len rather than
   * through V.norm and must keep doing so to stay bit-identical.
   *
   * `primary` is the brightest light here: the one a lens flare or a 2D
   * terminator, which can only have one, should be drawn toward. */
  var AU_KM = (Gen && Gen.AU) || 1.495978707e8;
  var MAX_LIGHTS = 3;
  function lightsAt(pos, sys, t) {
    var stars = (sys && sys.stars) || (sys && sys.root ? [sys.root] : []);
    var lights = [];
    for (var i = 0; i < stars.length; i++) {
      var s = stars[i];
      var sp = bodyPosition(s, sys, t);
      var to = V.sub(sp, pos);
      var dAU = V.len(to) / AU_KM;
      lights.push({ body: s, pos: sp, dir: V.norm(to),
                    flux: (s.luminosity || 0) / (dAU * dAU), color: s.color });
    }
    if (lights.length === 1) return { lights: lights, dir: lights[0].dir, primary: lights[0] };
    if (lights.length > MAX_LIGHTS) {
      lights.sort(function (a, b) { return b.flux - a.flux; });
      lights.length = MAX_LIGHTS;
    }
    var sx = 0, sy = 0, sz = 0, primary = lights[0] || null;
    for (var j = 0; j < lights.length; j++) {
      var L = lights[j];
      if (L.flux > primary.flux) primary = L;
      /* Sitting on a star's centre gives it infinite flux and no direction;
       * it is left out of the blend rather than turning it into NaN. */
      if (!isFinite(L.flux)) continue;
      sx += L.dir.x * L.flux; sy += L.dir.y * L.flux; sz += L.dir.z * L.flux;
    }
    return { lights: lights, dir: V.norm({ x: sx, y: sy, z: sz }), primary: primary };
  }

  /* What the HUD's "star" rows print. A single star prints exactly what
   * they always printed — its type, its luminosity — and a barycentre root
   * prints its stars' types joined ("G2+K5") and their summed light, rather
   * than throwing on a body that has neither. */
  function starLabel(sys) {
    var r = sys.root;
    if (r && r.kind === 'star') return r.type;
    return (sys.stars || []).map(function (s) { return s.type; }).join('+');
  }
  function starLuminosity(sys) {
    var r = sys.root;
    if (r && r.kind === 'star') return r.luminosity;
    return (sys.stars || []).reduce(function (a, s) { return a + (s.luminosity || 0); }, 0);
  }

  /* ---- the ship ------------------------------------------------------- */

  /* Any unit vector not parallel to v, for building a starting basis. */
  function anyPerpendicular(v) {
    var ref = Math.abs(v.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 0, y: 1, z: 0 };
    return V.norm(V.cross(ref, v));
  }

  /* "Up," locally: the direction away from whatever body currently
   * dominates this point. This is the reference the attitude ladder banks
   * and pitches against — the same local-vertical convention every
   * spacecraft navball and HUD in real use is built on. Between planets it
   * still resolves (toward whatever has the most pull, however faint),
   * so the ladder is always well-defined, just not always meaningful to
   * "level" against. */
  function localVertical(pos, sys, t) {
    var dom = frameBody(pos, sys, t);
    var toBody = V.sub(bodyPosition(dom, sys, t), pos);
    var d = V.len(toBody);
    return { up: d > 1e-9 ? V.scale(toBody, -1 / d) : { x: 0, y: 0, z: 1 }, body: dom };
  }

  /* Where does a point sit relative to the ship's own body-frame axes?
   * The pure math behind the radar/compass HUD: a "plan view" through
   * ship-body-fixed fwd/right (fwd = 12 o'clock, right = 3 o'clock), with
   * "up" giving how far above (+) or below (-) that plane the point sits.
   * Deliberately tied to attitude, not to whatever camera happens to be
   * active, so the instrument reads the same in cockpit and orbit view —
   * exactly like a real aircraft's heading-up radar/HSI. */
  function relativeToShipFrame(ship, targetPos) {
    var rel = V.sub(targetPos, ship.pos);
    var range = V.len(rel);
    if (range < 1e-9) {
      return { range: 0, azimuth: 0, elevation: 0, fwd: 0, right: 0, up: 0 };
    }
    var fwd = V.dot(rel, ship.fwd);
    var right = V.dot(rel, ship.right);
    var up = V.dot(rel, ship.up);
    var planarRange = Math.hypot(fwd, right);
    return {
      range: range,
      azimuth: Math.atan2(right, fwd),           // 0 = dead ahead, +pi/2 = right, radians
      elevation: Math.atan2(up, planarRange || 1e-9),
      fwd: fwd, right: right, up: up              // raw ship-frame components, km
    };
  }

  /* Pitch and roll of a ship's attitude relative to a local-vertical
   * reference, i.e. the pure math behind the cockpit attitude ladder,
   * separated from drawing so it can be tested and reasoned about on its
   * own. "Pitch" is the angle of the nose above/below the local horizontal
   * plane; "roll" is how far the ship's own up has been rotated away from
   * local vertical, measured about the nose. Degenerate exactly when the
   * nose points along local vertical (looking straight at the zenith or
   * nadir), where "horizontal heading" stops being a meaningful concept —
   * every real ADI has this same pole. */
  function attitudeAngles(ship, upRef) {
    var fwd = ship.fwd;
    var vComp = V.dot(fwd, upRef);
    var horizFwd = V.sub(fwd, V.scale(upRef, vComp));
    var hLen = V.len(horizFwd);
    if (hLen < 1e-4) {
      return { pitchDeg: vComp > 0 ? 90 : -90, rollDeg: 0, horizFwd: null, degenerate: true };
    }
    horizFwd = V.scale(horizFwd, 1 / hLen);
    var pitchDeg = Math.asin(Math.max(-1, Math.min(1, vComp))) / (Math.PI / 180);

    var upRefPerp = V.sub(upRef, V.scale(fwd, V.dot(upRef, fwd)));
    var uLen = V.len(upRefPerp);
    var rollDeg = 0;
    if (uLen > 1e-6) {
      upRefPerp = V.scale(upRefPerp, 1 / uLen);
      rollDeg = Math.atan2(V.dot(V.cross(upRefPerp, ship.up), fwd), V.dot(upRefPerp, ship.up)) / (Math.PI / 180);
    }
    return { pitchDeg: pitchDeg, rollDeg: rollDeg, horizFwd: horizFwd, degenerate: false };
  }

  /* ---- heading, against the world you are on ---------------------------
   *
   * A body's north pole is its spin axis: body-fixed +z tipped about x by
   * the axial tilt, the same construction surfaceOffset uses to put a pad
   * on the ground and GLWorld.spinOf uses to paint the ice caps. One axis,
   * so the N on the tape points at the cap you can see.
   *
   * It is the right-hand pole (the one the world turns anticlockwise
   * about), which is the IAU convention, so on a world spinning the usual
   * way the sun rises in the E. A star with no rotation entry gets tilt 0,
   * so deep in a system north is simply system north. */
  function bodyPole(body) {
    var tilt = (body && body.rotation) ? body.rotation.tilt || 0 : 0;
    var az = (body && body.rotation) ? body.rotation.az || 0 : 0;   // see surfaceOffset
    return { x: Math.sin(tilt) * Math.sin(az), y: -Math.sin(tilt) * Math.cos(az), z: Math.cos(tilt) };
  }

  /* Compass heading of the nose: north is the pole projected onto the
   * local horizon (the plane normal to upRef), east is N x U, and the
   * heading is measured clockwise from N, 0..360, exactly as on a chart.
   *
   * Two places it stops being an answer, and they are reported rather than
   * jittered through: standing on a pole, where every direction is south
   * (noNorth), and pointing straight up or down, where the nose has no
   * horizontal component to take a bearing of (attitudeAngles' own pole).
   *
   * `targetDir`, if given, is a unit vector to something; its bearing comes
   * back too so the tape can carry a bug for it. */
  function headingAngles(ship, upRef, pole, targetDir) {
    var pUp = V.dot(pole, upRef);
    var north = V.sub(pole, V.scale(upRef, pUp));
    var nLen = V.len(north);
    if (nLen < 0.02) {
      return { hdgDeg: 0, bugDeg: null, noNorth: true, degenerate: false,
               atPole: pUp > 0 ? 'N' : 'S' };
    }
    north = V.scale(north, 1 / nLen);
    var east = V.cross(north, upRef);
    function bearing(d) {
      var h = V.sub(d, V.scale(upRef, V.dot(d, upRef)));
      if (V.len(h) < 1e-4) return null;
      var deg = Math.atan2(V.dot(h, east), V.dot(h, north)) / (Math.PI / 180);
      return deg < 0 ? deg + 360 : deg;
    }
    var hdg = bearing(ship.fwd);
    return {
      hdgDeg: hdg === null ? 0 : hdg,
      bugDeg: targetDir ? bearing(targetDir) : null,
      noNorth: false,
      degenerate: hdg === null,
      north: north, east: east
    };
  }

  /* ---- the ship's mass budget ------------------------------------------
   * Once there is cargo, "how hard can I push" stops being a constant. The
   * drive produces a fixed FORCE, so acceleration is force over mass, and
   * mass is hull plus fuel plus whatever is in the hold. A full hold is
   * therefore genuinely slower to manoeuvre than an empty one, which is the
   * whole reason a trade route is a decision rather than a price lookup.
   *
   * Units: thrust in kN, masses in tonnes. kN/t is exactly m/s^2, so the
   * only conversion in here is the /1000 into the km/s^2 the rest of the
   * simulation speaks. */
  var G0 = 9.80665e-3;      // km/s^2, for Tsiolkovsky

  /* ---- two tanks, and only one of them is a decision -------------------
   *
   * The ship carries hydrogen for JUMPS and reaction mass for THRUSTERS,
   * and they are deliberately different problems.
   *
   * Jump fuel is the resource the game is about. It is scarce, it scales
   * with how much you are hauling, and running out of it strands you.
   *
   * Thruster propellant is not, and an earlier version was wrong to make it
   * so. The manoeuvring drive is a fusion torch with an exhaust velocity
   * north of a thousand km/s — the same performance the freighters must
   * have to fly the constant-acceleration transfers they fly — which means
   * nine tonnes of reaction mass is about nine hours of continuous
   * full-throttle burn. You will not spend that on an orbital insertion,
   * and stations top the tank off as part of docking. It is modelled, it is
   * displayed, and it will bite you if you hold the throttle down for half
   * a day in deep space; the rest of the time it is correctly beneath
   * notice. Flying should be about where to go, not about whether you can
   * afford to turn. */
  function cargoMass(ship) {
    var m = 0;
    for (var k in ship.cargo) m += ship.cargo[k];
    return m;
  }

  function shipMass(ship) {
    /* + whatever a tug has on her arms (arms.js): a freighter on the end of
     * them is mass you push. */
    return ship.dryMass + ship.fuel + (ship.milFuel || 0) + (ship.thrusterFuel || 0) + cargoMass(ship) + (ship.armLoad || 0);
  }

  /* Exhaust velocity, km/s. Isp is quoted in seconds as everyone quotes it. */
  function exhaustVelocity(ship) { return (ship.thrusterIsp || ship.isp) * G0; }

  /* Tsiolkovsky on the thruster tank. With a torch drive this is a very
   * large number — that is the honest consequence of the exhaust velocity,
   * and it is why endurance rather than delta-v is the figure worth putting
   * in front of a pilot. */
  function deltaV(ship) {
    var m0 = shipMass(ship);
    var m1 = m0 - (ship.thrusterFuel || 0);
    if (m1 <= 0 || !(ship.thrusterFuel > 0)) return 0;
    return exhaustVelocity(ship) * Math.log(m0 / m1);
  }

  /* Seconds of continuous full-throttle burn left in the thruster tank.
   * The number a pilot can actually use. */
  function thrusterEndurance(ship) {
    // Tonnes per second, the same expression fuelBurn uses. (Reading this
    // as kg/s and then converting is exactly how the first version came out
    // a thousand times too long — nine thousand hours of endurance is a
    // number you notice, which is why there is a test for it.)
    var mdot = ship.thrustKN / (ship.thrusterIsp * 9.80665);
    if (!(mdot > 0)) return Infinity;
    return ship.thrusterFuel / mdot;
  }

  /* Recompute derived performance after anything changes the mass — a
   * trade, a refuel, a jettison. Cheap, so callers can just call it. */
  function refreshShip(ship) {
    ship.mass = shipMass(ship);
    ship.maxAccel = (ship.thrustKN / ship.mass) / 1000;   // km/s^2
    /* Drive pips and drive damage (systems.js). Exactly 1 for a whole
     * drive on balanced pips, and never under THRUST_FLOOR, which keeps
     * the MAX_SURFACE_G liftoff promise whatever the pilot does. */
    if (global.ShipSystems) ship.maxAccel *= global.ShipSystems.thrustMul(ship);
    ship.deltaV = deltaV(ship);
    /* Frontal area for drag, derived rather than tabulated: area goes as
     * the two-thirds power of mass for anything built to roughly the same
     * proportions, so one expression covers every hull in the catalogue and
     * stays right for hulls nobody has written yet. Uses DRY mass, because
     * loading cargo makes a ship heavier without making it any wider —
     * which is exactly why a laden ship falls through an atmosphere faster
     * than an empty one, and it should. */
    ship.dragArea = 0.9 * Math.pow(Math.max(ship.dryMass || 1, 1), 2 / 3);
    /* Gear down is a third again as much to push through the air. Small
     * enough to ignore in vacuum, where it costs nothing at all, and large
     * enough that dropping it early on an entry is a decision rather than a
     * free habit — which is the only thing that makes remembering to raise
     * it worth anything. */
    if (ship.gear) ship.dragArea *= GEAR_DRAG_FACTOR;
    return ship;
  }

  var GEAR_DRAG_FACTOR = 1.34;

  /* Propellant burned in dt seconds at the ship's current thrust setting.
   *   mdot [kg/s] = F [N] / (Isp [s] * g0 [m/s^2])
   * with F = thrustKN * 1000, and the result divided by 1000 again to land
   * in tonnes — so the two conversions cancel and the expression below is
   * simply thrustKN * throttle * dt / (Isp * g0). Worth spelling out: the
   * first version of this dropped the newton conversion and burned fuel a
   * thousand times too slowly, which made the tank effectively infinite and
   * quietly removed the entire point of having range as a constraint. */
  function fuelBurn(ship, dt) {
    var throttle = ship.maxAccel > 0 ? V.len(ship.thrust) / ship.maxAccel : 0;
    if (throttle <= 0) return 0;
    return (ship.thrustKN * throttle * dt) / (ship.thrusterIsp * 9.80665);   // tonnes
  }

  function makeShip(pos, vel) {
    // Face prograde by default — the direction you are actually going is
    // the only sane default when nothing else has been chosen yet.
    var fwd = V.len(vel) > 1e-9 ? V.norm(vel) : { x: 1, y: 0, z: 0 };
    var right = anyPerpendicular(fwd);
    var up = V.cross(right, fwd);
    var ship = {
      pos: V.clone(pos),
      vel: V.clone(vel),
      thrust: V.zero(),      // commanded acceleration, km/s^2
      throttle: 0,
      maxAccel: 2.0e-5,      // recomputed from thrust/mass by refreshShip

      /* Mass budget. A fusion torch: high exhaust velocity, so the tank is
       * small relative to the delta-v it buys, but not free — a full hold
       * roughly halves both acceleration and range. */
      /* The hull's numbers live in generate.js, not here. The world is
       * built around them — whether a world may have a surface port at all
       * is decided by whether this ship can lift off it — so there has to
       * be exactly one copy, and the generator is the thing that needs it
       * first. The fallbacks below are only for loading sim.js alone. */
      dryMass: SPEC.dryMass || 42,
      thrustKN: SPEC.thrustKN || 1800,
      isp: 4200,                                  // legacy field
      thrusterIsp: SPEC.thrusterIsp || 450000,
      thrusterFuel: SPEC.thrusterFuel || 12,      // reaction mass; free on docking
      thrusterCap: SPEC.thrusterCap || 12,
      fuel: SPEC.fuel || 28,                      // hydrogen — JUMP fuel, the scarce one
      fuelCap: SPEC.fuelCap || 28,
      gear: false,                                // landing gear, Shift+G
      cargo: {},                                  // commodity id -> tonnes
      cargoCap: SPEC.cargoCap || 64,
      credits: SPEC.credits || 7000,              // generate.js SHIP_SPEC is the source
      fuelOut: false,

      landed: false,
      crashed: false,
      landedOn: null,
      docked: null,           // body this ship is docked to, or null

      /* Attitude: an orthonormal basis, NOT tied to the velocity vector.
       * A spacecraft can point anywhere regardless of where it's going —
       * that's the whole reason attitude and translation are separate
       * systems here, just as they are on a real vehicle. */
      fwd: fwd, up: up, right: right,
      angRate: { pitch: 0, yaw: 0, roll: 0 }   // rad/s, body-frame
    };
    return refreshShip(ship);
  }

  /* Simplification, noted honestly: real rigid-body rotation is
   * frictionless and would spin forever once started, same as translation.
   * We add damping here so the ship "coasts to a stop" when the player lets
   * go, the way almost every playable space sim models RCS with assumed
   * damping thrusters rather than making the player fight momentum on every
   * axis. A true free-rotation mode (no damping) would be a fine option to
   * add later, not a fix — this is a deliberate playability choice. */
  var ANG_ACCEL = 0.6;     // rad/s^2 while a rotation key is held
  var ANG_DAMPING = 1.8;   // 1/s
  var ANG_RATE_MAX = 0.8;  // rad/s

  function integrateAttitude(ship, dt, cmd) {
    var r = ship.angRate;
    r.pitch = clampRate(r.pitch + ((cmd.pitch || 0) * ANG_ACCEL - r.pitch * ANG_DAMPING) * dt);
    r.yaw   = clampRate(r.yaw   + ((cmd.yaw   || 0) * ANG_ACCEL - r.yaw   * ANG_DAMPING) * dt);
    r.roll  = clampRate(r.roll  + ((cmd.roll  || 0) * ANG_ACCEL - r.roll  * ANG_DAMPING) * dt);

    // Body rates -> one world-frame angular velocity vector, applied as a
    // single Rodrigues rotation this step (first-order but accurate for the
    // small angles a frame covers).
    var wx = ship.right.x * r.pitch + ship.up.x * r.yaw + ship.fwd.x * r.roll;
    var wy = ship.right.y * r.pitch + ship.up.y * r.yaw + ship.fwd.y * r.roll;
    var wz = ship.right.z * r.pitch + ship.up.z * r.yaw + ship.fwd.z * r.roll;
    var wLen = Math.sqrt(wx * wx + wy * wy + wz * wz);
    if (wLen > 1e-10) {
      var axis = { x: wx / wLen, y: wy / wLen, z: wz / wLen };
      var ang = wLen * dt;
      ship.fwd = V.rotateAroundAxis(ship.fwd, axis, ang);
      ship.up = V.rotateAroundAxis(ship.up, axis, ang);
    }
    orthonormalize(ship);
  }

  function clampRate(r) { return Math.max(-ANG_RATE_MAX, Math.min(ANG_RATE_MAX, r)); }

  /* Floating-point drift and the first-order rotation above both nudge the
   * basis away from orthonormal over many frames. Fix it every step — cheap,
   * and it means the ship model and cockpit view never visibly skew. */
  function orthonormalize(ship) {
    ship.fwd = V.norm(ship.fwd);
    ship.right = V.norm(V.cross(ship.fwd, ship.up));
    ship.up = V.cross(ship.right, ship.fwd);
  }

  /* One RK4 step of dt seconds starting at absolute time t.
   * The acceleration field is time-dependent (the bodies move underneath us),
   * so each stage samples the field at its own time offset. */
  /* ---- atmosphere -------------------------------------------------------
   * Density at an altitude, as a plain exponential. Below the surface it
   * clamps rather than running away to infinity, because the integrator can
   * and does step a ghost briefly underground before checkImpact catches
   * it, and an exponential evaluated at negative altitude would hand back a
   * drag force large enough to fling that ghost across the system. */
  function airDensity(body, altitudeKm) {
    var at = body && body.atmosphere;
    if (!at) return 0;
    if (altitudeKm >= at.top) return 0;
    if (altitudeKm < 0) altitudeKm = 0;
    return at.rho0 * Math.exp(-altitudeKm / at.scaleHeight);
  }

  /* Is the ship inside anything's air, and if so whose?
   *
   * Resolved ONCE per integration step rather than per RK4 stage: the four
   * stages span at most a few seconds of a body's orbit, so which body owns
   * the air cannot change between them, and doing the lookup four times
   * would put dominantBody back in the hot path that the trajectory work
   * just got it out of. */
  function anyAtmosphere(sys) {
    if (sys._anyAtmosphere === undefined) {
      var any = false;
      for (var i = 0; i < sys.bodies.length; i++) {
        if (sys.bodies[i].atmosphere) { any = true; break; }
      }
      sys._anyAtmosphere = any;
    }
    return sys._anyAtmosphere;
  }

  function atmosphereContext(pos, sys, t) {
    if (!anyAtmosphere(sys)) return null;
    var dom = dominantBody(pos, sys, t);
    if (!dom || !dom.atmosphere) return null;
    var st = bodyState(dom, sys, t);
    var alt = V.dist(pos, st.pos) - dom.radius;
    if (alt >= dom.atmosphere.top) return null;
    /* `vel` stays the world's CENTRE velocity (mining, the contrails and
     * the vector assist's body all read it as that); `omega` is how fast the
     * air turns with the ground, so airVelocity can give the wind a point in
     * it actually feels. See the note on dragAccel for why that matters. */
    return { body: dom, pos: st.pos, vel: st.vel, omega: spinOmega(dom) };
  }

  /* A world's spin as a vector, rad/s - omega built exactly as surfaceOffset
   * builds it (the same period, tilt and az; the same default day for a
   * world with no rotation given), so omega x r at a port's ground is the
   * port's own velocity about the centre to the last digit. One copy: the
   * ground speed on the HUD, the drag, the heat and the landing check all
   * have to agree about how fast the ground under them is going. */
  function spinOmega(body) {
    /* A rock turns about rockBasis's axis, which is fixed in space. */
    if (body.rockRef) {
      return V.scale(global.Rings.rockBasis({ spin: body.rockRef.spin }, 0).fwd, rockRate(body.rockRef.spin));
    }
    var rot = body.rotation || { period: 86400, tilt: 0, phase: 0 };
    var w = K.TAU / rot.period, ct = Math.cos(rot.tilt || 0), s = Math.sin(rot.tilt || 0);
    var om = { x: 0, y: -s * w, z: ct * w };
    if (rot.az) {
      var ca = Math.cos(rot.az), sa = Math.sin(rot.az);
      om = { x: ca * om.x - sa * om.y, y: sa * om.x + ca * om.y, z: om.z };
    }
    return om;
  }

  /* The air's own velocity at `pos`, from an atmosphereContext: the world's
   * centre plus omega x r. A context with no omega (built by hand, or from
   * an older caller) is treated as still air, the old behaviour. */
  function airVelocity(atmo, pos) {
    var om = atmo.omega;
    if (!om) return atmo.vel;
    var rx = pos.x - atmo.pos.x, ry = pos.y - atmo.pos.y, rz = pos.z - atmo.pos.z;
    return { x: atmo.vel.x + om.y * rz - om.z * ry,
             y: atmo.vel.y + om.z * rx - om.x * rz,
             z: atmo.vel.z + om.x * ry - om.y * rx };
  }

  /* Drag acceleration, km/s^2.
   *
   *   a = ½ ρ v² (Cd·A) / m
   *
   * with ρ in kg/m³, v in km/s and m in tonnes, the unit conversions cancel
   * to exactly one half — the metres in v² cancel the tonnes in m. Worth
   * stating because it looks like a missing constant and is not.
   *
   * Velocity is measured RELATIVE TO THE BODY, not absolutely: a ship
   * parked in a planet's atmosphere is still doing 30 km/s around the star,
   * and charging it drag for the planet's own orbital motion would burn it
   * up while sitting on the pad.
   *
   * AND RELATIVE TO THE AIR, WHICH TURNS WITH ITS WORLD (2026-11-03). This
   * used to say rotation of the atmosphere was ignored, "a few hundred m/s
   * against entry speeds in the thousands". Measured over 40 kawartha
   * systems it is not a few hundred: rocky worlds with air turn their
   * equators at up to 2,040 m/s (median 118), and the giants at up to
   * 20 km/s (median 7,030). And entry speed is not the case that bit - a
   * ship HOVERING still over the ground at a fast equator was charged drag
   * for the world's whole spin, so the hover assist fought a gale that was
   * not there, and the HUD (which since 2026-11-02 reads speed against the
   * turning ground) said she was still while the air said she was flying.
   * So: the wind at each RK4 stage's own point, the centre's velocity plus
   * omega x r (airVelocity). What it changes in play is real and wanted: a
   * prograde entry or skim meets the air slower than its orbital speed by
   * the ground's spin, a retrograde one faster - and heat goes as the cube. */
  function dragAccel(pos, vel, atmo, ship) {
    if (!atmo) return ZERO_ACC;
    var alt = V.dist(pos, atmo.pos) - atmo.body.radius;
    var rho = airDensity(atmo.body, alt);
    if (rho <= 0) return ZERO_ACC;
    var rel = V.sub(vel, airVelocity(atmo, pos));
    var speed = V.len(rel);
    if (speed < 1e-9) return ZERO_ACC;
    var k = 0.5 * rho * speed * (ship.dragArea || DEFAULT_DRAG_AREA) * DRAG_SCALE /
            Math.max(ship.mass || 1, 1e-6);
    return { x: -rel.x * k, y: -rel.y * k, z: -rel.z * k };
  }

  var ZERO_ACC = { x: 0, y: 0, z: 0 };
  var DEFAULT_DRAG_AREA = 14;      // Cd*A, m^2 — a small ship, blunt side on
  /* THE ONE KNOB ON HOW HARD AIR BITES (2026-10-19). Astra, after the G
   * meter showed a coast through thick air at 2 km/s pulling 17 G: "make
   * the air drag less brutal on the ship". dragArea is Cd·A with Cd taken
   * as 1 — a brick. A quarter of that is a hull with a drag coefficient a
   * streamlined body actually has, so this is the honest place to turn it
   * rather than the area (which the gear factor and the laden/empty test
   * lean on) or the density (which the heat model and the HUD read).
   * Every drag relationship the tests pin is a ratio, and survives it.
   *
   * What it changes in play: air bleeds speed a quarter as fast, so a
   * scoop pass is survivable at depth, and an aerobrake takes longer or
   * goes deeper. Heat is untouched — it reads density and speed, not drag. */
  var DRAG_SCALE = 0.25;

  /* ---- felt acceleration (the G meter) ---------------------------------
   *
   * What the crew feels, which is what a fighter's G meter shows: every
   * force on the hull EXCEPT gravity, because gravity pulls the pilot and
   * the seat equally and so cannot be felt. Coasting in orbit is 0 G however
   * hard the planet is pulling; a burn is the burn; air is the drag.
   * Returned in km/s^2; divide by G0 for G.
   *
   * Docked, the deck holds you at one standard G, everywhere. Astra,
   * 2026-10-19: pads and common areas have "clarke-tech artificial gravity
   * generators ... just to make design easier." So a berth on a spinning
   * ring, a clamp on a station that does not spin, and a pad on a moon you
   * could jump off all read 1.0, pressing up off the deck you are sitting
   * on. What the world's own gravity does under that is the generator's
   * problem, not the pilot's.
   *
   * (An earlier version derived the real thing — the berth's acceleration
   * against free fall — and it was right to five places: a small moon's pad
   * read 0.036 G and a non-spinning station 0. Right and not the game.) */
  var DECK_G = 1;
  /* ...with one station where it is not the same all over (2026-12-26). A
   * microchip fab has its berths at one end and its hub, where the chips
   * are made and must weigh nothing, at the other, and a ship rides the
   * shaft between them. Its decks' weight thins from a whole g at the
   * berths to none at the hub, in step with the distance, as a turning
   * station's would; it does not turn, so nothing pushes anybody sideways
   * (fabfloor.js has the sums). In g, at a place in the world; 1 at every
   * other port. The two ends are the port's own lowest and highest berths,
   * so there is no second idea of where either is. */
  function stationWeight(port, sys, t, pos) {
    var Gen = global.Gen;
    if (!port || !port.market || port.market.role !== 'fab' || !Gen || !Gen.berthOffset || !pos) return DECK_G;
    var n = Math.max(1, Gen.bayGeometry(port).berths || 1), hub = -Infinity, foot = Infinity;
    for (var i = 0; i < n; i++) { var z = Gen.berthOffset(port, i).z; hub = Math.max(hub, z); foot = Math.min(foot, z); }
    var basis = hub - foot > 0.1 ? portBasis(port, sys, t) : null;
    if (!basis) return DECK_G;
    var h = V.dot(V.sub(pos, basis.entrance.pos), basis.up) / (port.radius || 1) - (Gen.bayGeometry(port).lift || 0);
    return DECK_G * Math.max(0, Math.min(1, (hub - h) / (hub - foot)));
  }
  function feltAccel(ship, sys, t) {
    /* On the arrival rail too, once past its lead-in: the lift and the
     * traverser run through the same pressurised bays as the berth. The
     * lead-in is the hull still being drawn in from outside, where there
     * is no deck under it and nothing to feel. */
    var arr = ship.arrival;
    var onDeck = !!ship.docked ||
                 !!(arr && t - arr.at >= (arr.lead || 0));
    if (onDeck) {
      var target = sys.byId[ship.docked || arr.port];
      if (!target) return ZERO_ACC;
      var up = null;
      var off = ship.dockOffset;
      var bs = berthState(target, sys, t, ship.docked ? off && off.berth : arr.berth);
      if (bs && bs.basis && bs.basis.up) up = bs.basis.up;
      else {
        var host = target.surface && target.parentBody ? target.parentBody : null;
        var away = host ? V.sub(ship.pos, bodyPosition(host, sys, t)) : null;
        up = away && V.len(away) > 1e-9 ? V.norm(away) : localVertical(ship.pos, sys, t).up;
      }
      return V.scale(up, stationWeight(target, sys, t, ship.pos) * G0);
    }
    var th = ship.thrust || ZERO_ACC;
    var atmo = ship.noDrag ? null : atmosphereContext(ship.pos, sys, t);
    var dr = dragAccel(ship.pos, ship.vel, atmo, ship);
    return { x: th.x + dr.x, y: th.y + dr.y, z: th.z + dr.z };
  }

  /* THE AIR GOES WITH ITS WORLD THROUGH THE STEP (2026-12-29). The context
   * is looked up once, at the start; its place was held there too, while the
   * ship's own position went on a whole step through space alongside a
   * planet doing tens of km/s. A step of a second and a half read her height
   * forty kilometres wrong. A frame at 1x is far too short to show it, but
   * every predicted path is flown in steps of seconds, and so is a descent
   * under warp: where they said she would come down through air was
   * hundreds of kilometres out. The world's own velocity is constant
   * enough over a step. */
  function airLater(atmo, dt) {
    if (!atmo) return null;
    return { body: atmo.body, pos: V.addScaled(atmo.pos, atmo.vel, dt), vel: atmo.vel, omega: atmo.omega };
  }

  function stepShip(ship, sys, t, dt) {
    var p0 = ship.pos, v0 = ship.vel, th = ship.thrust;
    var atmo = ship.noDrag ? null : atmosphereContext(p0, sys, t);
    var atmoMid = airLater(atmo, dt / 2), atmoEnd = airLater(atmo, dt);

    var a1 = acceleration(p0, sys, t);
    var p1 = p0, v1 = v0;
    var d1 = dragAccel(p0, v1, atmo, ship);
    var A1 = { x: a1.x + th.x + d1.x, y: a1.y + th.y + d1.y, z: a1.z + th.z + d1.z };

    var p2 = V.addScaled(p0, v1, dt / 2);
    var v2 = V.addScaled(v0, A1, dt / 2);
    var a2 = acceleration(p2, sys, t + dt / 2);
    var d2 = dragAccel(p2, v2, atmoMid, ship);
    var A2 = { x: a2.x + th.x + d2.x, y: a2.y + th.y + d2.y, z: a2.z + th.z + d2.z };

    var p3 = V.addScaled(p0, v2, dt / 2);
    var v3 = V.addScaled(v0, A2, dt / 2);
    var a3 = acceleration(p3, sys, t + dt / 2);
    var d3 = dragAccel(p3, v3, atmoMid, ship);
    var A3 = { x: a3.x + th.x + d3.x, y: a3.y + th.y + d3.y, z: a3.z + th.z + d3.z };

    var p4 = V.addScaled(p0, v3, dt);
    var v4 = V.addScaled(v0, A3, dt);
    var a4 = acceleration(p4, sys, t + dt);
    var d4 = dragAccel(p4, v4, atmoEnd, ship);
    var A4 = { x: a4.x + th.x + d4.x, y: a4.y + th.y + d4.y, z: a4.z + th.z + d4.z };

    var sixth = dt / 6;
    ship.pos = {
      x: p0.x + sixth * (v1.x + 2 * v2.x + 2 * v3.x + v4.x),
      y: p0.y + sixth * (v1.y + 2 * v2.y + 2 * v3.y + v4.y),
      z: p0.z + sixth * (v1.z + 2 * v2.z + 2 * v3.z + v4.z)
    };
    ship.vel = {
      x: v0.x + sixth * (A1.x + 2 * A2.x + 2 * A3.x + A4.x),
      y: v0.y + sixth * (A1.y + 2 * A2.y + 2 * A3.y + A4.y),
      z: v0.z + sixth * (A1.z + 2 * A2.z + 2 * A3.z + A4.z)
    };
    return ship;
  }

  /* ---- re-entry heating -------------------------------------------------
   * Compression heating, as a Sutton-Graves proxy: flux goes as the square
   * root of density times the CUBE of speed. No fluid dynamics, and none
   * needed — the cube is the whole story a player has to feel. It says that
   * halving your entry speed cuts the heating eightfold, which is precisely
   * the lesson a shallow approach is supposed to teach, and no amount of
   * real CFD would teach it better.
   *
   * Deliberately NOT part of stepShip. The integrator is run on throwaway
   * ghosts hundreds of times a second by the trajectory predictor and the
   * impact scanner, and a ghost that banked heat would either corrupt the
   * player's hull from a prediction or need the state carefully stripped
   * out afterwards. Heat belongs to the one real ship, so it is applied
   * from the live update and nowhere else. */
  var HEAT_K = 4.0;             // tunes sqrt(rho) * v^3 into heat units/s
  /* A GIANT'S AIR BITES HARDER, BY WHAT ITS TURNING TOOK OFF (2026-11-03).
   * Once the air co-rotated (airVelocity), a skim flown WITH a giant's spin
   * met the air slower by the equator's speed - up to 20 km/s - and the
   * cube law turned that into far less heat. Measured over 40 kawartha
   * giants, an equatorial pass (apoapsis 3 radii, periapsis at 0.85 and
   * 0.7 of the air's top, nose into the wind, flown with drag) against the
   * same pass with the air held still, which reproduces 274be91^ to the
   * digit: prograde heat x0.53 (q10 0.41, q90 0.62), retrograde x1.70.
   * Every giant's skim got roughly twice as easy the right way round, which
   * is the whole of what made a gas giant "a short plunge whatever you
   * fit". Astra, 2026-11-03: retune so a typical prograde pass costs what
   * it did, and keep against-the-spin harder. 1 / 0.53 = 1.9, giants only:
   * a rocky world's spin is a few hundred m/s against entry speeds of
   * kilometres, and its re-entry was never what moved. Retrograde now pays
   * ~3.2x the old figure. heatLineAlt reads the same gain, so the panel's
   * line is the line the hull meets. */
  var GIANT_HEAT_GAIN = 1.9;
  function heatK(body) {
    return (body && (body.type === 'gasGiant' || body.type === 'iceGiant')) ? HEAT_K * GIANT_HEAT_GAIN : HEAT_K;
  }
  var HEAT_LIMIT = 100;         // hull starts cooking above this
  /* Stored heat is capped rather than left to accumulate. Uncapped, a steep
   * entry ran the figure to twelve times the limit within seconds, which
   * had two bad consequences: the damage rate became effectively unbounded,
   * and the heat shield's 42-a-second stopped mattering at all, since
   * nothing it sheds makes a dent in a number that large. Capping it means
   * the shield is always doing something you can feel, and the worst case
   * is a survivable ten hull points a second rather than an instant kill. */
  var HEAT_MAX = 300;
  var HEAT_DAMAGE = 0.025;      // hull points/s per unit of overshoot
  /* Tuned against the measured flux envelope rather than guessed. Across a
   * thick world, flux runs from 0.1 units/s high and slow to 10,000 deep
   * and fast — the cube law means SPEED is almost the whole story, and
   * dropping from orbital to a third of it cuts heating roughly fortyfold.
   *
   * Bare hull sheds 18, which covers a properly flown descent: slow first,
   * then down. It does not cover arriving at orbital speed, and should not.
   * The shield's 130 covers a fast entry at sensible altitude and still
   * fails if you take it deep at speed — there is meant to be a way to die
   * with one fitted, or it is not a decision, just a tax. */
  var BASE_HEAT_SHED = 18;      // what bare hull radiates away, units/s
  /* PAST THE HEAT SHIELD, THE BATTLE SHIELD. Astra, 2026-10-18: "there is
   * a depth beyond which your atmospheric shields can['t] take the heat of
   * friction with the atmosphere, and then battle shields very quickly
   * wear down, but slow enough to change your attitude and orbit." So
   * heat over the limit burns the energy shield before it touches the
   * hull: points/s per unit of overshoot. At the worst overshoot (200) a
   * full 40-point shield lasts about fifteen seconds - time to pull the
   * nose up and raise the periapsis, not time to keep scooping. */
  var SHIELD_HEAT_DRAIN = 0.0133;
  /* Where the heat shield stops coping, at a given speed through the air:
   * HEAT_K sqrt(rho) v^3 = shed  ->  rho = (shed / (HEAT_K v^3))^2, and the
   * air is exponential, so that is an altitude. 0 when even the bottom of
   * the air is survivable at this speed; the top when none of it is. */
  function heatLineAlt(body, v, shed) {
    var at = body && body.atmosphere;
    if (!at || !(v > 0)) return 0;
    var rhoMax = Math.pow(shed / (heatK(body) * v * v * v), 2);
    if (rhoMax >= at.rho0) return 0;
    return Math.min(at.top, at.scaleHeight * Math.log(at.rho0 / rhoMax));
  }

  /* ---- surface-pad landing ---------------------------------------------
   * A pad no longer silently refuses a fast approach — you always touch
   * down, but touching down HARD costs hull, the same way heat does. These
   * are first-pass numbers meant to be tuned by flying it, not derived.
   * Speeds are km/s (the sim's native unit): dockMaxSpeed on a pad is
   * 0.03 = 30 m/s, so LAND_SAFE sits just under a comfortable manual
   * approach and LAND_FATAL is a genuine smack. */
  var LAND_SAFE_SPEED  = 0.02;   // km/s — at or below this, a clean seat, no damage
  var LAND_FATAL_SPEED = 0.09;   // km/s — at or above this, the hull does not survive
  var LAND_DAMAGE_MAX  = 140;    // hull points dealt at the fatal speed (> any hull's HP)
  var LAND_GEAR_UP_MULT = 3.0;   // a belly landing (no gear) multiplies the hit
  /* Contact damage: 0 below safe, ramping to LAND_DAMAGE_MAX at fatal,
   * squared so a small overspeed is cheap and the top of the range bites.
   * gearDown false triples it, so setting down on the hull hurts even slow. */
  function landingDamage(contactSpeed, gearDown) {
    if (contactSpeed <= LAND_SAFE_SPEED) return 0;
    var f = (contactSpeed - LAND_SAFE_SPEED) / (LAND_FATAL_SPEED - LAND_SAFE_SPEED);
    if (f > 1) f = 1;
    var dmg = f * f * LAND_DAMAGE_MAX;
    return gearDown ? dmg : dmg * LAND_GEAR_UP_MULT;
  }
  /* The flux that reads as a fully lit shock layer. Set at 60 to begin
   * with, which was far too low: a survivable entry already runs well past
   * it, so the glow pinned at maximum the moment air was touched and the
   * whole orange-to-white progression the shader draws was never once
   * visible in play. Only looking at it showed that up.
   *
   * 220 puts the interesting part of the curve where the interesting part
   * of the flight is — faint at speeds you can survive, fierce when you are
   * in trouble — and the square root spreads the low end out, because
   * apparent brightness is not linear in flux and the difference between
   * "warm" and "worryingly warm" is the one worth seeing. */
  var GLOW_REFERENCE = 220;

  /* ---- a star's corona (2026-10-24) -------------------------------------
   * Astra: an empty system has "hydrogen for fuel to keep moving at the
   * star or one of the planets". Not every system has a giant, so every
   * star can be skimmed: the CORONA is the thin plasma out to CORONA_TOP
   * star radii from its centre. Kept OUT of the air model on purpose - no
   * drag (an orbit through it is the orbit it always was), and its heat is
   * RADIANT, not compression: the cube law at the hundreds of km/s a ship
   * does that close to a star would cook anything at once. Radiant heat
   * goes as the inverse square of the distance and the fourth power of the
   * star's temperature, so a red dwarf can be skimmed on a bare hull, a
   * sun-like star wants a heat shield to go deep, and a hot blue one is
   * dangerous even at the edge. STAR_HEAT is the flux at the photosphere
   * of a 5,778 K star: bare hull (18) copes at the very top of a sun-like
   * corona, a heat shield (+130) almost all the way down. */
  var CORONA_TOP = 3;            // x the star's radius, from its centre
  var STAR_HEAT = 160;           // heat units/s at a sun-like photosphere
  var CORONA_RHO = 3.6e-6;       // kg/m^3 at the photosphere, falling as (R/r)^4
  function starTempFactor(star) { var k = (star.temp || 5778) / 5778; return k * k * k * k; }
  /* Every STAR has a corona, not just the root (2026-11-03, stars plan
   * stage 1): with a binary the root is a barycentre, and a test that
   * demanded `sys.root.kind === 'star'` would have quietly switched off
   * the heat and the scoop at both stars. The loop answers the star whose
   * corona you are deepest in (smallest r / R), which with one star is the
   * one star — the same body, the same state, the same r as before. */
  function coronaContext(pos, sys, t) {
    var stars = sys && (sys.stars || (sys.root ? [sys.root] : null));
    if (!stars) return null;
    var best = null;
    for (var i = 0; i < stars.length; i++) {
      var star = stars[i];
      if (!star || star.kind !== 'star' || !(star.radius > 0)) continue;
      var st = bodyState(star, sys, t);
      var r = V.dist(pos, st.pos);
      if (r >= CORONA_TOP * star.radius || r <= star.radius) continue;
      if (!best || r / star.radius < best.r / best.body.radius) {
        best = { body: star, pos: st.pos, vel: st.vel, r: r };
      }
    }
    return best;
  }
  function starFlux(star, r) {
    return STAR_HEAT * starTempFactor(star) * (star.radius / r) * (star.radius / r);
  }
  function coronaDensity(star, r) {
    var q = star.radius / r;
    return CORONA_RHO * q * q * q * q;
  }
  /* Where radiant heat matches what the hull sheds: the deepest a pilot can
   * hold without heat building. Distance from the photosphere, km. */
  function coronaLineAlt(star, shed) {
    var r = star.radius * Math.sqrt(STAR_HEAT * starTempFactor(star) / Math.max(1e-6, shed));
    return Math.max(0, Math.min((CORONA_TOP - 1) * star.radius, r - star.radius));
  }

  /* ---- A PULSAR'S WIND (2026-12-17; generate.js EXOTIC_KINDS 'ns') -----
   * A neutron star is twelve kilometres across, so its corona, three radii
   * out, is a place nobody flies. What reaches a ship is the wind and the
   * hard light off it, which fall as the inverse square across the whole
   * inner system. There is no radiation model in the game; this rides the
   * heat model, the one hazard a hull already feels at range, and it is
   * the same arithmetic as starFlux with its own reference: a bare hull
   * sheds what the wind delivers at PULSAR_SAFE_AU, so the innermost worlds
   * want a heat shield to visit and nothing gets close to the star.
   * Measured against tools/diag-exotics.js: a pulsar's innermost world sits
   * at a few hundredths of an AU. */
  var PULSAR_SAFE_AU = 0.08, PULSAR_BARE = BASE_HEAT_SHED;
  function pulsarFlux(pos, sys, t) {
    var stars = sys && (sys.stars || (sys.root ? [sys.root] : null));
    if (!stars) return 0;
    var f = 0, ref = PULSAR_SAFE_AU * 1.495978707e8;
    for (var i = 0; i < stars.length; i++) {
      var star = stars[i];
      if (!star || star.exotic !== 'ns') continue;
      var r = Math.max(star.radius || 12, V.dist(pos, bodyState(star, sys, t).pos));
      f += PULSAR_BARE * (ref / r) * (ref / r);
    }
    return f;
  }
  function heatFlux(ship, sys, t) {
    var f = airFlux(ship, sys, t);
    var c = coronaContext(ship.pos, sys, t);
    if (c) f += starFlux(c.body, c.r);
    if (sys && sys.exotic === 'ns') f += pulsarFlux(ship.pos, sys, t);
    return f;
  }

  function airFlux(ship, sys, t) {
    var atmo = atmosphereContext(ship.pos, sys, t);
    if (!atmo) { ship.windDir = null; return 0; }
    var alt = V.dist(ship.pos, atmo.pos) - atmo.body.radius;
    var rho = airDensity(atmo.body, alt);
    if (rho <= 0) { ship.windDir = null; return 0; }
    /* Through the air that is THERE - turning with its world, the same wind
     * dragAccel charges (2026-11-03). */
    var rel = V.sub(ship.vel, airVelocity(atmo, ship.pos));
    var v = V.len(rel);
    /* Which way the air is arriving from, in world space. Stored rather
     * than recomputed by the renderer: it falls out of the flux
     * calculation for free, and it is the only thing the plasma shader
     * needs to know WHERE on the hull to burn — the windward faces, not
     * the whole ship. A hull that glows uniformly looks like it is on
     * fire; one that glows only where it is hitting the air looks like it
     * is going too fast, which is the thing being communicated. */
    ship.windDir = v > 1e-9 ? { x: rel.x / v, y: rel.y / v, z: rel.z / v } : null;
    return heatK(atmo.body) * Math.sqrt(rho) * v * v * v;
  }

  /* Returns hull damage dealt this step, so the caller can react to it
   * (warn, make a noise, kill the player) without sim.js having to know
   * what any of those mean. */
  function updateHeating(ship, sys, t, dt) {
    if (!(dt > 0)) return 0;
    var flux = heatFlux(ship, sys, t);
    ship.heatFlux = flux;

    /* Shedding is THROUGHPUT, and it is the whole distinction between the
     * two shields on sale. An energy shield is a bucket: large capacity,
     * refilled slowly, perfect against one hard hit and useless against a
     * sustained load. A heat shield is a pipe: no capacity at all, but it
     * moves heat away continuously for as long as the load lasts. Buying
     * the wrong one for the job is a real mistake, and it should be. */
    /* Running silent the radiators are shut: nothing is shed, and the
     * suite itself runs warm. */
    var shed = ship.silent ? 0 : BASE_HEAT_SHED + (ship.heatShed || 0);
    var made = ship.silent ? SILENT_HEAT : 0;
    ship.heat = Math.max(0, Math.min(HEAT_MAX,
                (ship.heat || 0) + (flux + made - shed) * dt));
    ship.reentryGlow = Math.max(0, Math.min(1, Math.sqrt(flux / GLOW_REFERENCE)));

    if (ship.heat <= HEAT_LIMIT) { ship.shieldBurn = 0; return 0; }
    var over = ship.heat - HEAT_LIMIT;
    /* The battle shield takes it first (see SHIELD_HEAT_DRAIN); only what
     * it cannot cover this step reaches the hull. Burning counts as being
     * hit, so it does not regenerate while it is going. */
    ship.shieldBurn = 0;
    if (ship.shield && ship.shieldHp > 0) {
      var burn = over * SHIELD_HEAT_DRAIN * dt;
      var took = Math.min(ship.shieldHp, burn);
      ship.shieldHp -= took;
      ship.shieldBurn = burn / dt;
      ship.lastHitAt = (typeof performance !== 'undefined' ? performance.now() : 0);
      if (took >= burn - 1e-12) return 0;
      dt *= 1 - took / burn;
    }
    var dmg = over * HEAT_DAMAGE * dt;
    if (ship.hullHp !== undefined) ship.hullHp = Math.max(0, ship.hullHp - dmg);
    return dmg;
  }

  /* ---- landing gear, as a thing with travel ------------------------------
   * `ship.gear` is the SWITCH — what the pilot asked for — and every rule
   * that depends on the gear reads it: the drag area, whether a pad will
   * catch you, whether open ground is a landing or a wreck. None of that
   * changes here, deliberately, because a mechanism that is legally down
   * only when it has finished moving is a new way to bounce off a pad.
   *
   * `ship.gearTravel` is where it actually IS, 0 stowed to 1 locked, and it
   * exists purely so the renderer has something to interpolate. The two are
   * allowed to disagree for a couple of seconds and nothing but the picture
   * cares.
   *
   * ON SIM TIME, like the weapon cooldowns and for the same stated reason:
   * the mechanism belongs to the world it is moving in. Under compression
   * that means it completes almost instantly, which is correct — time
   * really is passing — and never visible, because warp is pinned to 1x
   * anywhere you would be lowering the gear.
   *
   * ON THE GROUND IT IS DOWN, whatever the switch says. A berthed or landed
   * ship is standing on its legs; drawing it belly-down on a pad because a
   * flag was never set would be the same class of lie the baked-in legs
   * were. */
  var GEAR_TRAVEL_TIME = 2.4;   // seconds, hinge to lock

  function updateGear(ship, dt) {
    if (!ship) return 0;
    var want = (ship.gear || ship.landed || ship.docked) ? 1 : 0;
    var cur = typeof ship.gearTravel === 'number' ? ship.gearTravel : want;
    if (dt > 0) {
      var step = dt / GEAR_TRAVEL_TIME;
      cur = cur < want ? Math.min(want, cur + step) : Math.max(want, cur - step);
    }
    ship.gearTravel = cur;
    return cur;
  }

  /* ---- wings that fold (2026-12-24) ---------------------------------------
   * Astra: "Features like opening and closing the wings are things that the
   * player should be able to control." The four wide M hulls that fold for a
   * Carrier's berths (shipdeck.js STOW) fold for their pilot too. The same
   * shape as the gear above: `ship.wingsFolded` is the SWITCH,
   * `ship.wingTravel` where they are, 0 open to 1 folded, on sim time.
   *
   * Neither is a permission. They fold in flight, docked and landed, at any
   * speed, and for the gear's own reason there is no interlock: today
   * nothing but her shape reads them - not her drag, her guns (every mount
   * on all four is inboard of the fold, test/wingfold.test.js) or the berth
   * she is given. A hull that cannot fold has no travel at all, whatever a
   * save says. */
  var WING_TRAVEL_TIME = 6;     // seconds, open to folded

  function wingHow(ship) {
    var SD = global.ShipDeck;
    return (ship && SD && SD.wingHow && SD.wingHow(ship.hullId)) || null;
  }
  function toggleWings(ship) {
    if (!wingHow(ship)) return { ok: false, why: 'Her wings are fixed  \u2014  the Heron Heavy Shuttle, Enforcer, Syndicate Heavy and Corsair Runner fold theirs' };
    ship.wingsFolded = !ship.wingsFolded;
    return { ok: true, folded: ship.wingsFolded };
  }
  /* STOWED WHEN PARKED, OR AS SHE WAS LEFT (2026-12-25). A hull that folds
   * her wings stows them when she is laid up, unless her pilot has switched
   * that off for her (F5, beside the fold button). It is hers, kept on her
   * and on her record when parked: `wingStow` false is OFF, and anything
   * else, an older save's absent field included, is ON. Off, she is parked
   * as she was left, except on a Carrier's berth too narrow for her wings
   * open, where she folds them to fit (render.js berthCraft). Not the ship being flown:
   * docking never folds her, only Shift+Y does. */
  function wingStowOn(ship) { return !!ship && ship.wingStow !== false; }
  function toggleWingStow(ship) {
    if (!wingHow(ship)) return { ok: false, why: 'Her wings are fixed  \u2014  nothing to stow' };
    ship.wingStow = !wingStowOn(ship);
    return { ok: true, stow: ship.wingStow };
  }
  function updateWings(ship, dt) {
    if (!ship) return 0;
    var want = ship.wingsFolded && wingHow(ship) ? 1 : 0;
    var cur = typeof ship.wingTravel === 'number' ? ship.wingTravel : want;
    if (!wingHow(ship)) cur = 0;
    else if (dt > 0) {
      var step = dt / WING_TRAVEL_TIME;
      cur = cur < want ? Math.min(want, cur + step) : Math.max(want, cur - step);
    }
    ship.wingTravel = cur;
    return cur;
  }

  /* A sensible integration step: a fixed small fraction of the orbital period
   * at the current distance from whatever body dominates. Close to a moon
   * that means seconds; out between planets it means many minutes. */
  function suggestedStep(ship, sys, t) {
    var dom = dominantBody(ship.pos, sys, t);
    var r = V.dist(bodyPosition(dom, sys, t), ship.pos);
    if (r < dom.radius) r = dom.radius;
    var localPeriod = K.TAU * Math.sqrt((r * r * r) / dom.mu);
    return Math.max(0.05, Math.min(localPeriod / 900, 7200));
  }

  /* Would advancing dtSim seconds fly straight through something?
   * A big warp jump takes one giant physical step; if the ship's current
   * trajectory intersects a body anywhere inside that span, the substepped
   * integration will find the impact correctly, but the PLAYER never saw it
   * coming — the periapsis was eaten between one rendered frame and the
   * next. This runs the same forward integration the trajectory line uses,
   * cheaply (it reuses suggestedStep's adaptive sizing, not a fixed fine
   * grid), and reports the first impact so callers can warn or cap warp
   * before committing to the jump rather than after. */
  function scanForImpact(ship, sys, t, dtSim, maxSteps) {
    maxSteps = maxSteps || 2000;
    var ghost = makeShip(ship.pos, ship.vel);
    var tt = t, remaining = dtSim;
    for (var i = 0; i < maxSteps && remaining > 1e-6; i++) {
      var h = Math.min(suggestedStep(ghost, sys, tt), remaining);
      stepShip(ghost, sys, tt, h);
      tt += h; remaining -= h;
      var hit = checkImpact(ghost, sys, tt);
      if (hit) return { body: hit, t: tt, inSeconds: tt - t, speed: ghost.impactSpeed };
    }
    return null;
  }

  /* Advance the ship by dtSim seconds of game time, substepping for accuracy.
   * If honest accuracy would need more substeps than we can afford in a
   * frame, we say so (physicsLimited) rather than quietly integrating
   * garbage — a lie in the physics is worse than a lower time warp. */
  function advanceShip(ship, sys, t, dtSim, maxSteps) {
    maxSteps = maxSteps || 3000;
    if (ship.landed || ship.crashed) return { t: t + dtSim, steps: 0, physicsLimited: false };

    var h = suggestedStep(ship, sys, t);
    var steps = Math.ceil(Math.abs(dtSim) / h);
    var limited = false;
    if (steps > maxSteps) { steps = maxSteps; limited = true; }
    if (steps < 1) steps = 1;
    h = dtSim / steps;

    /* Propellant is spent in SIMULATION seconds, not real ones. This is the
     * one place that distinction really bites: holding W at 10,000x burns
     * ten thousand times the fuel, because it is ten thousand times the
     * burn. Anything else would make time warp a free delta-v cheat. */
    ship.fuelOut = false;
    for (var i = 0; i < steps; i++) {
      if (ship.thrusterFuel <= 0 && V.len(ship.thrust) > 0) {
        ship.thrust = V.zero();
        ship.throttle = 0;
        ship.fuelOut = true;
      }
      var burn = fuelBurn(ship, Math.abs(h));
      if (burn > 0) {
        if (burn >= ship.thrusterFuel) {
          /* Ran dry inside this substep. Rather than pretend the whole step
           * was powered, scale the thrust down to what the remaining
           * reaction mass could actually deliver and then shut the drive
           * off. Note this is the THRUSTER tank; the jump tank is never
           * touched by manoeuvring. */
          var frac = ship.thrusterFuel / burn;
          ship.thrust = V.scale(ship.thrust, frac);
          ship.thrusterFuel = 0;
          ship.fuelOut = true;
        } else {
          ship.thrusterFuel -= burn;
        }
        refreshShip(ship);
      }
      /* WHERE THE HULL WAS, so the collision check can test the PATH
       * rather than the endpoint. Without it a fast ship steps straight
       * through a plate and nothing ever notices. */
      var was = V.clone(ship.pos), wasT = t;
      stepShip(ship, sys, t, h);
      t += h;
      var hit = checkImpact(ship, sys, t, true, was, wasT);
      if (hit) break;
    }
    if (ship.fuelOut) ship.thrust = V.zero();
    return { t: t, steps: steps, physicsLimited: limited, fuelOut: ship.fuelOut };
  }

  /* ---- other ships -----------------------------------------------------
   * Traffic is ON RAILS, in exactly the sense the planets are. A route is a
   * timetable — depart A, cross, sit at B, cross back — and this function
   * evaluates where that puts a ship at time t. Nothing is integrated, so
   * a freighter cannot drift, cannot need catching up after a warp jump,
   * and is in precisely the same place every time you visit that instant.
   *
   * The one thing worth being careful about is the reference frame, because
   * it is the same trap that bit the trajectory display and the ship's
   * spawn attitude. Interpolating between two ports in ABSOLUTE coordinates
   * would drag every local shuttle hop sideways through the planet's own
   * ~48 km/s solar orbit, and the result looks like the ship is being flung
   * across the system. So the crossing is computed relative to the two
   * ports' COMMON PARENT — the planet for a local hop, the star for an
   * interplanetary run — and only then placed back into world coordinates.
   *
   * The path itself is a spiral rather than a straight line: rotate the
   * departure direction toward the arrival direction while easing the
   * radius from one orbit to the other. That costs nothing extra, reads as
   * a transfer rather than a ruler line, and — the actual reason — it can
   * never pass through the body both ports are orbiting, which a straight
   * lerp between opposite sides of a star very much would. */
  function smootherstep(u) {
    return u * u * u * (u * (u * 6 - 15) + 10);
  }
  function smootherstepPrime(u) {
    return 30 * u * u * (u - 1) * (u - 1);
  }

  /* Body position/velocity WITHOUT touching the per-frame memo.
   *
   * Needed because a leg's geometry is defined at its scheduled departure
   * and arrival times, not at the current instant, and the normal
   * bodyState() cache holds exactly one time value — asking it for t+cruise
   * would flush every position the rest of the frame is about to reuse.
   * A station is three links from the root, so this is a handful of Kepler
   * solves and it is called once per leg, not once per frame. */
  function bodyStateAt(body, sys, t) {
    /* A rock something stands on (rockBody, above): it is where its rail is. */
    if (body.rockRef) {
      var rm = rockMember(body, sys, t);
      return { pos: rm.pos, vel: rm.vel };
    }
    /* A worker's site in a belt's field (generate.js buildWorkers): it is
     * where the field is. */
    if (body.fieldRef && global.Rings && global.Rings.fieldCenter) {
      var fc = global.Rings.fieldCenter(body.fieldRef, sys, t);
      return { pos: fc.pos, vel: fc.vel };
    }
    if (body.surface) {
      var hostAt = bodyStateAt(body.parentBody, sys, t);
      var off = surfaceOffset(body.parentBody, body, t);
      return { pos: V.add(hostAt.pos, off.pos), vel: V.add(hostAt.vel, off.vel) };
    }
    if (!body.orbit) return { pos: V.zero(), vel: V.zero() };
    var rel = K.state(body.orbit, orbitMu(body, sys), t);
    var parent = bodyStateAt(sys.byId[body.orbit.parent], sys, t);
    return { pos: V.add(parent.pos, rel.pos), vel: V.add(parent.vel, rel.vel) };
  }

  /* Where a ship parks when it is alongside a port rather than inside it.
   *
   * It used to be straight "up" from the port along its own radial, the
   * same direction for every ship — so a port with nine ships alongside
   * drew nine ships at one point, and a busy dock looked exactly like an
   * empty one. That is most of why Astra's "there are not enough big ships
   * floating near space ports" was true even at ports that had them: the
   * others were inside the first.
   *
   * Each ROUTE gets its own spot on the apron, hashed from its id, so the
   * spot is stable across a save, a reload and a time warp — the same
   * doctrine every other placement in this game follows. The direction is
   * tilted off the radial rather than added to it, which keeps the ship on
   * the same sphere the old offset put it on and therefore still inside the
   * envelope it would dock in.
   *
   * ONE function for the parking spot, deliberately: the cruise arc blends
   * into this vector at both ends and dockPose puts the moored ship at it,
   * so two versions of "alongside" would be a jump at every arrival. The
   * first attempt at the spread had exactly that bug — the moored pose
   * moved and the arc still aimed at the old point.
   *
   * The lateral basis comes from the port's own orbit (radial crossed with
   * its velocity about its host) rather than from anyPerpendicular, which
   * swaps reference axis at |z| = 0.9 and would teleport the parking spot
   * of anything in a steep enough orbit as it crossed that line. */
  function parkOffset(port, sys, t, parentFallback, route) {
    var host = port.parentBody || parentFallback;
    var ps = bodyStateAt(port, sys, t);
    var hs = bodyStateAt(host, sys, t);
    var radial = V.norm(V.sub(ps.pos, hs.pos));
    if (V.len(radial) < 1e-9) radial = { x: 0, y: 0, z: 1 };
    var park = (port.dockCaptureRadius || port.radius * 4) * 0.85;
    var dir = radial;

    /* A SKIMMER'S FAR END IS THE TOP OF THE AIR (mining rung 4: your own
     * ships working a giant under a work order, Fleet.workRouteFor). Not an
     * apron at four radii: just inside the top of the atmosphere, on the
     * day side, spread round the limb by the same route hash so two of
     * your skimmers on one giant are not drawn as one. */
    /* A LASER SHIP'S FAR END IS IN THE RING (2026-10-18): in the ring's own
     * plane at its middle radius, at an angle hashed from the route, so she
     * is drawn among the rock she is cutting. */
    if (route && route.siteId === port.id && route.siteKind === 'ring' && port.ring && global.Rings) {
      var rfr = global.Rings.ringFrame(port);
      var rh = portHash({ id: String(route.id) + '@ring@' + port.id });
      var ra = ((rh % 4096) / 4096) * Math.PI * 2;
      var rd = V.add(V.scale(rfr.e1, Math.cos(ra)), V.scale(rfr.e2, Math.sin(ra)));
      return { dir: rd, vec: V.scale(rd, (port.ring.inner + port.ring.outer) / 2) };
    }
    if (route && route.siteId === port.id && route.siteKind === 'skim') {
      var sun = V.scale(radial, -1);
      var al2 = V.sub(ps.vel, hs.vel);
      var e2 = V.cross(sun, al2);
      if (V.len(e2) < 1e-9) e2 = anyPerpendicular(sun);
      e2 = V.norm(e2);
      var n2 = V.norm(V.cross(e2, sun));
      var h2 = portHash({ id: String(route.id) + '@skim@' + port.id });
      var a2 = ((h2 % 4096) / 4096) * Math.PI * 2;
      var sp2 = 0.25 + ((h2 >>> 12) % 1000) / 1000 * 0.9;
      var d2 = V.norm(V.addScaled(V.addScaled(sun, e2, Math.cos(a2) * sp2), n2, Math.sin(a2) * sp2));
      return { dir: d2, vec: V.scale(d2, port.radius * 1.015) };
    }

    /* A PROSPECTOR'S FAR END IS AMONG THE ROCKS (generate.js buildWorkers):
     * a hashed point inside the field, not an apron outside it. */
    if (route && route.siteId === port.id && port.fieldRef) {
      var fh = portHash({ id: String(route.id) + '@field@' + port.id });
      var fd = V.norm({ x: ((fh & 1023) / 1023) - 0.5, y: (((fh >>> 10) & 1023) / 1023) - 0.5,
                        z: (((fh >>> 20) & 1023) / 1023 - 0.5) * 0.3 });
      if (V.len(fd) < 1e-9) fd = radial;
      return { dir: fd, vec: V.scale(fd, (port.radius || 50) * (0.2 + ((fh >>> 5) % 100) / 100 * 0.5)) };
    }
    if (route && route.id && !port.surface && !port.underground) {
      var along = V.sub(ps.vel, hs.vel);
      var east = V.cross(radial, along);
      if (V.len(east) < 1e-9) east = anyPerpendicular(radial);
      east = V.norm(east);
      var north = V.norm(V.cross(east, radial));
      var h = portHash({ id: String(route.id) + '@' + port.id });
      var ang = ((h % 4096) / 4096) * Math.PI * 2;
      /* How far off the radial. Never zero — two ships that both drew a
       * small spread would be on top of each other again — and never past
       * about 50 degrees, which keeps the apron on the side of the station
       * a ship would actually approach from. */
      var spread = 0.30 + ((h >>> 12) % 1000) / 1000 * 0.85;
      dir = V.norm(V.addScaled(V.addScaled(radial, east, Math.cos(ang) * spread),
                               north, Math.sin(ang) * spread));
    }
    return { dir: dir, vec: V.scale(dir, park) };
  }

  /* A single leg's geometry, frozen.
   *
   * This is the fix for a bug worth recording. The first version built the
   * transfer arc from where the two ports are RIGHT NOW and rotated the
   * departure bearing toward the arrival bearing along the shorter way
   * round. But the ports keep orbiting during the crossing, so the angle
   * between them sweeps — and the instant it passes 180 degrees, "the
   * shorter way round" flips to the other side and the ship jumped bodily
   * across the sky mid-flight.
   *
   * A leg is therefore pinned to its own two moments in time: where port A
   * is when it departs, and where port B will be when it arrives. Those are
   * constants for the whole crossing, so the arc cannot flip, and the ship
   * still leaves exactly from A and still arrives exactly at B, because
   * those are the very points the arc was built from. It also makes the
   * "on rails" claim literally true: a leg is a fixed arc between two fixed
   * events, not a curve recomputed from live inputs every frame. */
  /* COME TO ME (2026-12-24, fleet.js): the end of one of your ships' runs is
   * YOUR orbit as it stood when you sent for her, a few km behind you on it.
   * A Kepler orbit, so she goes on moving with you for as long as you coast,
   * at any warp and across a save, with nothing integrated (the rails
   * doctrine: "a frozen object in absolute space drifts away").
   *
   * Out of slipspace (`closeAt`, the instant she drops) she starts further
   * back and closes up over a few minutes, rather than being beside you
   * between one frame and the next. */
  function meetPark(meet, sys, t) {
    var host = sys.byId[meet.host], F = global.Fleet || {};
    var st = K.state(meet.el, host.mu, t);
    var lag = meet.lagKm || 5, closing = 0;
    if (meet.closeAt !== null && meet.closeAt !== undefined) {
      var u = Math.max(0, Math.min(1, (t - meet.closeAt) / (F.CLOSE_UP_S || 300)));
      closing = 1 - smootherstep(u);
      lag += (F.CLOSE_UP_KM || 250) * closing;
    }
    /* Behind you by a distance is behind you by a time, on one orbit. */
    var sp = V.len(st.vel);
    var at = K.state(meet.el, host.mu, t - (sp > 1e-9 ? lag / sp : 0));
    return { dir: V.norm(at.pos), vec: at.pos, vel: at.vel, closing: closing };
  }

  function legGeometry(route, sys, key, src, dst, parent, tDep, tArr) {
    if (route._leg && route._leg.key === key) return route._leg;

    var pDep = bodyStateAt(parent, sys, tDep), pArr = bodyStateAt(parent, sys, tArr);
    var sState = bodyStateAt(src, sys, tDep), dState = bodyStateAt(dst, sys, tArr);
    var s = V.sub(sState.pos, pDep.pos);
    var d = V.sub(dState.pos, pArr.pos);
    var srcPark = route.meetFrom ? meetPark(route.meetFrom, sys, tDep) : parkOffset(src, sys, tDep, parent, route);
    var dstPark = route.meet ? meetPark(route.meet, sys, tArr) : parkOffset(dst, sys, tArr, parent, route);
    /* A skim leg whose parent IS the giant (a port in orbit round it): the
     * giant's own position about itself is zero, so the arc would aim at
     * the centre. The end is the skim point instead, and its park blend is
     * folded into the end so it is not added twice. */
    var ZERO_PARK = { dir: { x: 0, y: 0, z: 1 }, vec: { x: 0, y: 0, z: 0 } };
    if (route.meet && dst === parent) { d = dstPark.vec; dstPark = ZERO_PARK; }
    if (route.meetFrom && src === parent) { s = srcPark.vec; srcPark = ZERO_PARK; }
    if (route.siteId && dst === parent && dst.id === route.siteId) { d = dstPark.vec; dstPark = ZERO_PARK; }
    if (route.siteId && src === parent && src.id === route.siteId) { s = srcPark.vec; srcPark = ZERO_PARK; }
    var rs = V.len(s), rd = V.len(d);
    var sh = rs > 1e-9 ? V.scale(s, 1 / rs) : { x: 1, y: 0, z: 0 };
    var dh = rd > 1e-9 ? V.scale(d, 1 / rd) : { x: 0, y: 1, z: 0 };

    var cosA = Math.max(-1, Math.min(1, V.dot(sh, dh)));
    var ang = Math.acos(cosA);
    var axis = V.cross(sh, dh);
    var al = V.len(axis);
    if (al < 1e-9) axis = anyPerpendicular(sh);
    else axis = V.scale(axis, 1 / al);

    route._leg = {
      key: key, sh: sh, dh: dh, rs: rs, rd: rd, ang: ang, axis: axis,
      chord: V.sub(d, s),
      vs: V.sub(sState.vel, pDep.vel), vd: V.sub(dState.vel, pArr.vel),
      srcPark: srcPark,
      dstPark: dstPark
    };
    return route._leg;
  }

  /* ---- where a moored ship actually is ----------------------------------
   * Traffic used to park alongside every port the same way, which is right
   * for a station in orbit and wrong for the two kinds of port that are
   * holes in a planet: a freighter "moored" at a surface pad hovered a few
   * kilometres over it for hours, and one at an underground bay hung above
   * the mouth it was supposed to be inside. Ports read as places when the
   * traffic uses them the way you do.
   *
   * Still a pure function of t — the pose is derived from the port, not
   * integrated — so nothing here breaks the rails. */
  function dockPose(dst, sys, t, parent, route) {
    if (route && route.meet && dst.id === route.meet.host) {
      /* Holding station on your orbit (meetPark): nose along it. */
      var ms = bodyState(dst, sys, t), mp = meetPark(route.meet, sys, t);
      return { pos: V.add(ms.pos, mp.vec), vel: V.add(ms.vel, mp.vel), up: mp.dir, fwd: V.norm(mp.vel), station: true, closing: mp.closing };
    }
    var host = dst.parentBody || parent;
    var hs = bodyState(host, sys, t);
    var ds = bodyState(dst, sys, t);
    var up = V.norm(V.sub(ds.pos, hs.pos));
    if (V.len(up) < 1e-9) up = { x: 0, y: 0, z: 1 };

    if (dst.seaPlatform) {
      /* ON A PAD, UNDER ITS DOME (2026-11-02): the pad the timetable gives
       * her (seaTrafficPad), standing on the deck where a hull of yours
       * would, nose to the hub. */
      var padK = seaTrafficPad(dst, sys, t, route);
      /* EVERY PAD SHE COULD USE WAS TAKEN when she came in (the deck holds
       * eight; see SEA_PADS): she holds off the rig, low over the water on
       * station-keeping, until her slot in the timetable is over - in plain
       * sight, waiting, rather than parked inside another ship's dome. */
      /* AND SO DOES A SHIP THE PADS NEVER TAKE (2026-11-03). A heavy
       * (`outboard`: lies off with lighters working her, never takes a
       * berth — seaStay gives her no stay), or a boat that lives at the
       * port with no route at all (railState's 'port' rail), had no pad and
       * fell through to the open-pad branch below: stood on her tail at
       * four tenths of the rig's radius, in the middle of it. Seen as the
       * "Ironwake Packet" nose-up beside a rig. She holds off the rig as a
       * ship turned away from a full deck does, on her own hashed spot.
       *
       * `rest` is her level heading, as the pad pose has: the touchdown
       * blend in trafficCore and the final descent flare the nose toward
       * `rest || up`, and without it a ship coming in to hold off the rig
       * was stood on her tail for the last few pad-widths of her crossing. */
      if (padK === SEA_OFF || padK === null) {
        var gbO = groundBasis(dst, sys, t);
        if (gbO) {
          var hO = portHash({ id: String(route ? route.id : 'home') + '@off@' + dst.id });
          var aO = ((hO % 4096) / 4096) * Math.PI * 2;
          var LO = global.Gen.seaLayout(), rO = LO.reach + 0.25 + ((hO >>> 12) % 200) / 1000;
          var pO = V.addScaled(V.addScaled(V.addScaled(gbO.entrance.pos, gbO.east, Math.cos(aO) * rO),
                                           gbO.north, Math.sin(aO) * rO), gbO.up, 0.06 + ((hO >>> 20) % 60) / 1000);
          var fO = V.norm(V.add(V.scale(gbO.east, -Math.sin(aO)), V.scale(gbO.north, Math.cos(aO))));
          return { pos: pO, vel: V.clone(gbO.entrance.vel), up: gbO.up, fwd: fO, rest: fO, holding: true };
        }
      }
      var bsS = (padK === null || padK === SEA_OFF) ? null : berthState(dst, sys, t, padK);
      if (bsS) {
        /* `rest`: the attitude she comes to rest in, level, which the
         * descent flares to instead of to nose-up - a hull stood on her tail
         * would be taller than the dome over her. */
        var restS = berthFacing(bsS.basis, bsS.off);
        /* ON HER OWN GEAR, AS YOURS STANDS (2026-12-23): berthState is
         * where the berth is, and standLiftKm where this hull stands on it.
         * Without it a tanker beside you was in the deck to her windows.
         * Her descent and her lift-off run to this same point. */
        var liftS = standLiftKm(trafficHull(route), dst);
        return { pos: liftS ? V.addScaled(bsS.pos, bsS.basis.up, liftS) : bsS.pos, vel: bsS.vel, up: bsS.basis.up,
                 fwd: restS, rest: restS, landed: true, pad: padK };
      }
    }
    if (dst.underground) {
      /* Down the shaft and out of sight. Parked a little below the collar,
       * so from orbit the bay reads as occupied rather than as a ship
       * sitting on a hole. */
      var mouth = portEntrance(dst, sys, t);
      var mup = V.norm(V.sub(mouth.pos, hs.pos));
      return {
        pos: V.addScaled(mouth.pos, mup, -(dst.tunnelRadius || dst.radius) * 1.6),
        vel: mouth.vel, up: mup, fwd: mup, inside: true
      };
    }
    if (dst.surface) {
      // Sitting on the pad, nose up, the way it would have landed.
      return {
        pos: V.addScaled(ds.pos, up, dst.radius * 0.4),
        vel: ds.vel, up: up, fwd: up, landed: true
      };
    }
    /* An orbital station: alongside, not inside. A freighter drawn exactly
     * on top of the port's own marker just looks like the marker got
     * brighter.
     *
     * AND EACH SHIP GETS ITS OWN SPOT ON THE APRON. Every moored ship used
     * to be parked at the identical point — one standoff along the local
     * up — so a port with nine ships alongside drew one ship nine times in
     * the same place. That is most of why Astra's "there are not enough big
     * ships floating near space ports" was true even where there were:
     * eight of them were inside the ninth.
     *
     * The spot is hashed from the route id, so it is stable across a save,
     * a reload and a time warp — the same doctrine every other placement in
     * this game follows. Ring radius and height vary with the same hash, so
     * the apron reads as ships holding station rather than as a wheel of
     * them at one radius. */
    var along = V.sub(ds.vel, hs.vel);
    var fwd = V.len(along) > 1e-9 ? V.norm(along) : up;
    var spot = parkOffset(dst, sys, t, parent, route);
    return { pos: V.add(ds.pos, spot.vec), vel: ds.vel, up: up, fwd: fwd };
  }

  /* ---- YOUR PAD IS YOURS UNTIL YOU HAVE CLEARED IT (2026-12-25) ----------
   *
   * Astra's design: ships that want the pad you are using wait 100 m off its
   * edge, so that you have room to clear it. The timetable knows nothing of
   * the player, and it lands and lifts a ground port's traffic on the one
   * line down the middle of the port - over, or through, the hull standing
   * there. (Measured over 1,640 pad-times in kawartha: a freighter on her
   * way down or up it in one in fifteen, and the longest ones, moored,
   * stand up through the deck.)
   *
   * So while you are coming in to a pad, on it, or climbing off it, it is
   * CLAIMED (holdPads, called once a frame by the game):
   *
   *   - a ship that would come down on it, or stands up through it, waits on
   *     her drive, nose up as she lands, her nearest plate PAD_WAIT_KM off
   *     the pad's edge or more, each at a place of her own round it;
   *   - a ship already below, in the port, stays below. If her time to leave
   *     comes she waits for the way out, and joins her crossing after.
   *
   * When you are PAD_FREE_KM away, or down in your berth, the claim eases
   * off over PAD_EASE_S and they come in. Nothing moves in one frame.
   *
   * AN OVERLAY ON THE RAILS, not a change to them. With no claim every pose
   * is the one the timetable gives, to the bit; the timetable, the berth
   * counts and the save never hear of it. A claim belongs to the loaded
   * system and is built again from where you are. */
  var PAD_WAIT_KM = 0.1;           // Astra's number: off the edge of the pad
  var PAD_TAIL_KM = 0.03;          // how high her tail hangs, waiting
  var PAD_NEAR_KM = 3, PAD_CLEARED_KM = 10;   // claimed from: anywhere near, or cleared to land
  var PAD_FREE_KM = 3.3;           // ... until you are this far off
  var PAD_EASE_S = 18;             // under the shortest ride out to a pad (15 s) and a drive's spooling
  var PAD_SLOTS = 8;               // places round the pad, before a second ring
  var PAD_RING_KM = 0.3;           // ... this much farther out
  var PAD_BELOW_KM = 0.005;        // her whole length this far under the ground is "below"
  var SIDE_KM = 6, PAD_FADE_KM = 16;          // she is moved over whole inside the first, not at all past the second
  var PAD_COLUMN_KM = 2;           // her last of the way down, and first of the way up, is straight
  var PAD_GONE_KM = 50;            // a departure still held when she is due this far off is simply gone

  /* How much of the way out to her waiting place, 0 to 1, at t. */
  function claimAt(c, t) {
    return Math.max(0, Math.min(1, c.w0 + (c.on ? 1 : -1) * (t - c.t0) / PAD_EASE_S));
  }
  /* Which visit to `port` this is, counted so that her arrival, her stay and
   * her departure are one visit; null when her timetable has her elsewhere
   * bound. */
  function padVisit(route, port, t) {
    if (!(route.period > 0)) return 'home';
    var c = Math.floor((t - route.t0) / route.period), ph = t - route.t0 - c * route.period;
    if (route.oneWay) return port.id === route.to ? 'b0' : 'a0';
    if (port.id === route.to && ph < 2 * route.cruise + route.layover) return 'b' + c;
    return 'a' + (ph < route.cruise ? c : c + 1);
  }
  function padWho(c, port, sys, t, route) {
    var who = c.who[route.id];
    if (who) return who;
    who = c.who[route.id] = { visit: null, below: false, slot: -1 };
    /* Where she was when you claimed it, by the timetable alone. */
    var claims = sys._padClaims, was = null, sz = (route.size || 0.03) / 2;
    sys._padClaims = null;
    try {
      was = route.period > 0 ? trafficState(route, sys, c.born) : { pos: dockPose(port, sys, c.born, port.parentBody, route).pos, phase: 'moored', to: port };
    } finally { sys._padClaims = claims; }
    var gb = groundBasis(port, sys, c.born);
    if (was && gb && ((was.phase === 'liftoff' ? was.from : was.to) || {}).id === port.id &&
        (was.phase === 'moored' || was.phase === 'descent' || was.phase === 'liftoff')) {
      var at = V.sub(was.pos, gb.entrance.pos);
      who.below = !port.seaPlatform && V.dot(at, gb.up) + sz < -PAD_BELOW_KM && V.len(at) < 5;
      who.visit = padVisit(route, port, c.born);
    }
    return who;
  }
  function staysBelow(c, port, sys, t, route) {
    var who = padWho(c, port, sys, t, route);
    return who.below && who.visit === padVisit(route, port, t);
  }
  /* Which side of the pad she comes in from, or will leave by, as a part of
   * a turn from east. Looked for along her own way until it is clear of the
   * pad, because the first and last few hundred metres of it wander over the
   * middle. */
  function padSide(port, sys, t, route) {
    if (!(route.period > 0)) return 0;
    var claims = sys._padClaims, side = 0, ph = ((t - route.t0) % route.period + route.period) % route.period;
    var lay = route.layover, cr = route.cruise, back = false, tq = t;
    if (ph >= cr && ph < cr + lay) tq = t + cr + lay - ph;              // lying there: the way she leaves
    else if (ph >= 2 * cr + lay) tq = t + route.period - ph;
    sys._padClaims = null;
    try {
      var st = trafficState(route, sys, t);
      if (st.phase === 'descent' || st.phase === 'approach' || st.phase === 'cruise') { back = st.from.id !== port.id; tq = t; }
      for (var i = 0, dt = 8; i < 22; i++, dt *= 1.6) {
        var gb = groundBasis(port, sys, tq), r = V.sub(trafficState(route, sys, tq).pos, gb.entrance.pos);
        var e = V.dot(r, gb.east), n = V.dot(r, gb.north);
        side = Math.atan2(n, e) / (Math.PI * 2);
        if (V.len(r) > SIDE_KM) break;
        tq += back ? -dt : dt;
      }
    } finally { sys._padClaims = claims; }
    return side;
  }
  /* Her place round the pad: one each, so no two share. */
  function waitingSpot(c, port, sys, t, route) {
    var gb = groundBasis(port, sys, t);
    if (!gb) return null;
    var who = padWho(c, port, sys, t, route), half = (route.size || 0.03) / 2, base = (portHash(port) % 360) / 360;
    if (who.slot < 0) {
      /* On the side she comes in from, or will leave by, so that she does
       * not cross over you to get there: the free place nearest it. */
      var from = padSide(port, sys, t, route), best = -1, bestTurn = 9;
      for (var tier = 0; best < 0; tier++) for (var k = 0; k < PAD_SLOTS; k++) {
        if (c.taken[tier * PAD_SLOTS + k]) continue;
        var turn = Math.abs(((base + (k + tier / 2) / PAD_SLOTS - from) % 1 + 1.5) % 1 - 0.5);
        if (turn < bestTurn) { bestTurn = turn; best = tier * PAD_SLOTS + k; }
      }
      c.taken[best] = true; who.slot = best;
    }
    var ring = Math.floor(who.slot / PAD_SLOTS);
    var ang = (base + (who.slot % PAD_SLOTS + ring / 2) / PAD_SLOTS) * Math.PI * 2;
    var out = (port.seaPlatform ? global.Gen.seaLayout().reach : (port.radius || 0.2)) + PAD_WAIT_KM + half, edge = out;
    out += ring * PAD_RING_KM;
    var p = V.addScaled(V.addScaled(gb.entrance.pos, gb.east, Math.cos(ang) * out), gb.north, Math.sin(ang) * out);
    return { pos: V.addScaled(p, gb.up, half + PAD_TAIL_KM), vel: V.clone(gb.entrance.vel), up: gb.up, edge: edge };
  }
  /* The ship the timetable puts at `st`, given a claim on a pad at either end
   * of her way. */
  function giveWay(st, route, sys, t) {
    var claims = sys._padClaims, port = null, c = null;
    if (st.phase !== 'liftoff' && st.to && claims[st.to.id]) { port = st.to; c = claims[port.id]; }
    if (!c && st.phase !== 'moored' && st.phase !== 'descent' && st.from && claims[st.from.id]) { port = st.from; c = claims[port.id]; }
    if (!c || st.adrift) return st;
    var w = claimAt(c, t);
    if (!(w > 0)) return st;
    var pose = dockPose(port, sys, t, port.parentBody, route), dist = V.dist(st.pos, pose.pos);
    /* A sea platform shares its pads out already (seaTrafficPad): only the
     * ship on, or bound for, the pad you are using gives way. */
    if (port.seaPlatform && (pose.holding || pose.pad !== c.pad)) return st;
    if (staysBelow(c, port, sys, t, route)) {
      /* Below when you claimed it: she stays there, and if her time to leave
       * has come she waits for you to clear the way out, then climbs it to
       * where the timetable has her by then. */
      if (st.phase !== 'liftoff' && st.phase !== 'cruise') return st;
      var who = c.who[route.id], k = smootherstep(w);
      if (w >= 1 && dist > PAD_GONE_KM) who.gone = true;
      if (who.gone) return st;
      st.pos = V.add(st.pos, V.scale(V.sub(pose.pos, st.pos), k));
      st.vel = V.add(st.vel, V.scale(V.sub(pose.vel, st.vel), k));
      if (k > 0.99) { st.inside = !!pose.inside; st.throttle = 0; }
      return st;
    }
    /* Everyone else flies her own way in or out, moved over bodily by the
     * step from the pad to her waiting place; farther out it fades to
     * nothing. Up first and then across, and back the same way: never
     * through the ground beside the pad. */
    if (dist > PAD_FADE_KM) return st;
    var spot = waitingSpot(c, port, sys, t, route);
    if (!spot) return st;
    var f = 1 - smootherstep(Math.max(0, (dist - SIDE_KM) / (PAD_FADE_KM - SIDE_KM)));
    var rise = smootherstep(Math.min(1, w * 2)) * f, over = smootherstep(Math.max(0, w * 2 - 1)) * f;
    var way = V.sub(spot.pos, pose.pos), h = V.dot(way, spot.up);
    /* The first and last two kilometres straight up and down where she waits: a
     * ship that came in on one side and leaves by the other would cross low
     * over you. */
    var from = V.sub(st.pos, pose.pos), side = V.addScaled(from, spot.up, -V.dot(from, spot.up));
    var drift = 1 - smootherstep(Math.max(0, Math.min(1, (dist - PAD_COLUMN_KM) / (2 * PAD_COLUMN_KM))));
    st.pos = V.addScaled(V.addScaled(st.pos, spot.up, h * rise), V.addScaled(way, spot.up, -h), over);
    st.pos = V.addScaled(st.pos, side, -drift * over);
    /* And if her way still cuts the corner low down, it goes round. */
    var gb = groundBasis(port, sys, t), rel = V.sub(st.pos, gb.entrance.pos), high = V.dot(rel, gb.up);
    var out = V.addScaled(rel, gb.up, -high), lat = V.len(out), edge = spot.edge;
    if (lat < edge && lat > 1e-6) {
      st.pos = V.addScaled(st.pos, out, (edge / lat - 1) * over * (1 - smootherstep(Math.max(0, Math.min(1, high - 1)))));
    }
    if (st.phase === 'moored') { st.landed = false; st.inside = false; st.throttle = 0.35; st.waiting = true; }   // on her drive
    return st;
  }
  /* Whose pads are claimed, from where the player is. Once a frame, before
   * anything moves. */
  function holdPads(ship, sys, t) {
    if (!ship || !sys || !sys.pads) return;
    var claims = sys._padClaims || (sys._padClaims = {}), pads = sys.pads;
    for (var i = 0; i < pads.length; i++) {
      var p = pads[i], c = claims[p.id];
      if (!p.docking || !p.parentBody) continue;
      var at = ship.landed && ship.landedAt && ship.landedAt.pad === p.id;
      var riding = !!(ship.arrival && ship.arrival.port === p.id) || !!(ship.padHold && ship.padHold.port === p.id);
      var want = at || riding;
      if (!want && !ship.docked && !ship.landed && !ship.crashed) {
        var d = V.dist(bodyPosition(p, sys, t), ship.pos);
        want = d < (c && c.on ? PAD_FREE_KM : PAD_NEAR_KM) || (!!(ship.cleared && ship.cleared[p.id]) && d < PAD_CLEARED_KM);
      }
      if (want && !c) {
        /* Already standing there when first asked, which is a save just
         * loaded: they have been waiting all along. */
        c = claims[p.id] = { on: true, w0: at ? 1 : 0, t0: t, born: t, who: {}, taken: {}, pad: null };
        sys._traffic = null; sys._ships = null;
      } else if (c && c.on !== !!want) {
        c.w0 = claimAt(c, t); c.t0 = t; c.on = !!want;
      }
      if (!c) continue;
      if (want && p.seaPlatform) {
        var b = ship.arrival && ship.arrival.port === p.id ? ship.arrival.berth
              : ship.departed && ship.departed.port === p.id ? ship.departed.berth : assignBerth(ship, p);
        if (c.pad === null) c.pad = b;
      }
      if (!c.on && claimAt(c, t) <= 0) delete claims[p.id];
    }
  }

  /* ---- WHO IS ON WHICH PAD, AND WHEN EACH DOME OPENS (2026-11-02) --------
   *
   * A sea platform's traffic stands on its pads, under its domes, so a
   * moored ship needs a pad and the pad's dome needs to know when she is
   * coming and going. Both CLOSED FORM off the timetable, like berth
   * occupancy itself (berthOccupants): nothing to save, the same answer
   * after a warp or a reload.
   *
   * WHICH PAD. A ship's stay is one moored window of her route: arrival
   * at its start (after her hold in the roads and final descent, when she
   * has one), departure at its end. She takes a pad when she ARRIVES and
   * keeps it until she leaves - the large pad for a route that needs it,
   * otherwise her own home pad (hashed off the route, so the deck is not
   * always filled from one side) or the next free one round the ring.
   * "Free" is judged against the ships already standing there when she
   * came in, each at the pad THEY chose the same way (stayPad, to a
   * bounded depth). seaplatform.test counts the ships that end up two to
   * a pad over the kawartha platforms. */
  var SEA_SETTLE_S = 20;        // on the stand, before her dome starts to shut
  var SEA_DEPART_LEAD_S = 30;   // her dome opens this long before she lifts
  var SEA_CLEAR_KM = 1.5;       // ... and stays open until she is this far off
  var SEA_ARRIVE_KM = 3.0;      // ... and opens as she comes inside this
  var SEA_ARRIVE_LEAD_S = 60;   // ... or this long before she is due down, whichever first

  /* The moored window of `route` at `port` that contains t (or the next
   * one to begin, or null): { a: arrival on the pad, d: departure }. */
  var SEA_STAY_TAIL_S = 600;    // a departure's dome window, at most
  var SEA_ASK_LEAD_S = 900;     // how far ahead of her arrival her distance is asked
  /* A TOWED SHIP IS ON THE DECK EARLY (2026-11-03). A run that broke down
   * (upkeep.js) is towed in at bd.towAt and stands on her pad from then
   * until the timetable's arrival and on through her layover - trafficState
   * says 'moored' the whole time - but the sweep only knew the timetable,
   * so it handed her pad to someone else while she sat on it: 4 shared
   * samples in 15,392 at the first 24 kawartha platforms once stars stage 2
   * put a broken-down freighter on one. With `sys`, her stay starts at the
   * tow. `leg` is upkeep's numbering: 2c arrives at the route's `to`, 2c+1
   * at its `from`. Closed form (Upkeep.breakOn), no draws. */
  function towedArrival(route, sys, leg) {
    var U = sys ? upkeepMod() : null;
    var bd = U && U.breakOn ? U.breakOn(route, sys, leg) : null;
    return bd ? bd.towAt : null;
  }
  function seaStay(route, port, t, sys) {
    if (!route || route.outboard) return null;
    var atB = route.to === port.id, atA = route.from === port.id;
    if (!atB && !atA) return null;
    var cycle = Math.floor((t - route.t0) / route.period);
    var best = null;
    for (var c = cycle - 1; c <= cycle + 1; c++) {
      var cs = route.t0 + c * route.period;
      var starts = [];
      if (atB) starts.push({ s: cs + route.cruise, e: cs + route.cruise + route.layover, leg: 2 * c });
      if (atA) starts.push({ s: cs + 2 * route.cruise + route.layover, e: cs + route.period + route.cruise * 0, leg: 2 * c + 1 });
      for (var k = 0; k < starts.length; k++) {
        var w = starts[k];
        if (route.oneWay && (c !== 0 || w.s !== route.t0 + route.cruise)) continue;
        var hold = arrivalHold(route, port);
        var arr = w.s + (hold > 0 ? hold + FINAL_DESCENT_S : 0);
        var towed = towedArrival(route, sys, w.leg);
        if (towed !== null && towed < arr) arr = towed;
        var dep = route.oneWay ? Infinity : w.e;
        /* The stay she is in, or the next one: a stay that ended more than
         * SEA_STAY_TAIL_S ago is over, whatever its arrival time. */
        if (t <= dep + SEA_STAY_TAIL_S && (!best || arr < best.a)) best = { a: arr, d: dep, cycle: c };
      }
    }
    return best;
  }

  /* The pads in the order a route tries them: the large pads for a large
   * route, else the ordinary ones from its own home pad (hashed off the
   * route, so the deck is not always filled from one side) on round, then
   * the large ones; the player's own pad (assignBerth's) left to last, so a
   * ship of yours coming in finds it free whenever the deck has room. */
  function padOrder(port, route) {
    var smalls = seaSmallPads(), larges = seaLargePads();
    var playerPad = seaPlayerPad(port);
    var h = portHash({ id: String(route.id) + '@pad@' + port.id });
    function rot(list) {
      var o = [];
      for (var i = 0; i < list.length; i++) o.push(list[(h + i) % list.length]);
      return o;
    }
    var mine = routeNeedsLargeBerth(route) ? rot(larges) : rot(smalls).filter(function (k) { return k !== playerPad; });
    /* A small hull takes a free LARGE pad before your own, and before
     * holding off: the deck is busier than eight, and a large pad is free
     * most of the time (one or more large hulls in 20% of samples). */
    if (!routeNeedsLargeBerth(route)) mine = mine.concat(rot(larges), [playerPad]);
    return mine;
  }

  /* Which pad `route` stands on at `port` for the stay containing t (or
   * about to begin), or null when she is not due here, or SEA_OFF when
   * every pad she could use was taken when she came in.
   *
   * A SWEEP, NOT A GUESS. She takes the first pad of her order that no
   * ship standing on the deck when she arrived is on - and those ships were
   * placed the same way. That is a chain back through the timetable: two
   * earlier attempts that cut it short (one step back, then a bounded
   * recursion) put ships two to a dome a third of the time, because an
   * earlier ship's pad as the cut chain saw it was not the pad she was
   * actually drawn on. So the deck is swept forward from a fixed epoch
   * (SEA_EPOCH_S before t = 0), every stay of every route that calls here
   * in arrival order, each given a pad against the ships still standing;
   * the result is kept on the port and the sweep only ever moves on from
   * where it stopped. Pure in the only sense that matters: the answer for
   * a stay is a function of the timetable alone, whatever order anything
   * asked in. A query before the sweep's position for a stay it has
   * already forgotten (a save loaded earlier than the last one) starts the
   * sweep again from the epoch, which costs a few milliseconds.
   *
   * Measured with the sweep: no ship shares a pad (seaplatform.test). */
  /* IN BLOCKS. One sweep from a single epoch cost 1.9 s the first time a
   * platform was asked about a year into a career (measured, 46 routes),
   * which is a hitch on entering the system. So time is cut into blocks of
   * SEA_BLOCK_S and each block is swept on its own, starting SEA_PREROLL_S
   * before it: a day of the timetable is long enough for the deck to turn
   * over, so the pre-roll mostly arrives at the pads the previous block's
   * sweep did (see seaTrafficPad for what happens when it does not). A
   * cold block costs tens of milliseconds. */
  var SEA_BLOCK_S = 8 * 86400;
  var SEA_PREROLL_S = 1 * 86400;
  var SEA_FORGET_S = 2 * 86400;    // keep a stay's pad this long after she leaves
  var SEA_OFF = -1;
  function routeStaysFrom(route, port, from, sys) {
    /* The arrival-ordered stays of one route here, starting at the cycle
     * before `from`; a cursor yields them one at a time. */
    var atB = route.to === port.id, atA = route.from === port.id;
    var hold = arrivalHold(route, port);
    var c = Math.floor((from - route.t0) / route.period) - 1, slot = 0, done = false;
    function stayAt(cc, sl) {
      var cs = route.t0 + cc * route.period, w;
      if (sl === 0) { if (!atB) return null; w = { s: cs + route.cruise, e: cs + route.cruise + route.layover }; }
      else { if (!atA) return null; w = { s: cs + 2 * route.cruise + route.layover, e: cs + route.period }; }
      if (route.oneWay && !(cc === 0 && sl === 0)) return null;
      var a = w.s + (hold > 0 ? hold + FINAL_DESCENT_S : 0);
      var towed = towedArrival(route, sys, 2 * cc + sl);
      if (towed !== null && towed < a) a = towed;
      return { a: a, d: route.oneWay ? Infinity : w.e };
    }
    return {
      next: function () {
        for (var guard = 0; guard < 8 && !done; guard++) {
          var st = stayAt(c, slot);
          if (slot === 1) { slot = 0; c++; } else slot = 1;
          if (route.oneWay && c > 1) done = true;
          if (st) return st;
        }
        return null;
      }
    };
  }
  function seaSweep(port, sys, T, block) {
    var cache = port._sweeps || (port._sweeps = {});
    var sw = cache[block];
    var SEA_EPOCH_S = block * SEA_BLOCK_S - SEA_PREROLL_S;
    /* Only a missing sweep is rebuilt here; one that has moved past T
     * still holds every stay that has not long since left (seaTrafficPad
     * rebuilds it when a stay it needs has been forgotten). */
    if (!sw || sw.sys !== sys) {
      /* Three blocks kept, the farthest from this one dropped first. */
      var ks = Object.keys(cache).sort(function (a, b) { return Math.abs(+b - block) - Math.abs(+a - block); });
      while (ks.length >= 3) delete cache[ks.shift()];
      sw = cache[block] = { sys: sys, t: SEA_EPOCH_S, from: SEA_EPOCH_S, present: [], assign: {}, heads: [] };
      /* The ships already standing at the epoch go on first, in the order
       * they came in; then the sweep proper, from the epoch on. */
      var early = [];
      (sys.traffic || []).forEach(function (route) {
        if (route.outboard || (route.from !== port.id && route.to !== port.id)) return;
        var cur = routeStaysFrom(route, port, SEA_EPOCH_S, sys), st = cur.next();
        while (st && st.a < SEA_EPOCH_S) {
          if (st.d > SEA_EPOCH_S) early.push({ route: route, st: st });
          st = cur.next();
        }
        if (st) sw.heads.push({ route: route, cur: cur, st: st });
      });
      early.sort(function (x, y) { return x.st.a - y.st.a || (String(x.route.id) < String(y.route.id) ? -1 : 1); });
      early.forEach(function (e) { seatStay(sw, port, e.route, e.st); });
    }
    for (var guard = 0; guard < 200000; guard++) {
      var bi = -1;
      for (var i = 0; i < sw.heads.length; i++) {
        var h = sw.heads[i];
        if (!h.st) continue;
        if (bi < 0 || h.st.a < sw.heads[bi].st.a ||
            (h.st.a === sw.heads[bi].st.a && String(h.route.id) < String(sw.heads[bi].route.id))) bi = i;
      }
      if (bi < 0 || sw.heads[bi].st.a > T) break;
      var hd = sw.heads[bi];
      seatStay(sw, port, hd.route, hd.st);
      sw.t = hd.st.a;
      hd.st = hd.cur.next();
    }
    /* Forget stays long gone, so the record does not grow for ever. */
    if (sw.t - (sw.pruned || sw.from) > SEA_FORGET_S) {
      var keep = {}, cut = sw.t - SEA_FORGET_S;
      Object.keys(sw.assign).forEach(function (k) { if (sw.assign[k].d > cut) keep[k] = sw.assign[k]; });
      sw.assign = keep; sw.pruned = sw.t; sw.from = cut;
    }
    return sw;
  }
  /* One ship onto the deck: off goes everyone who has left, and she takes
   * the first pad of her order nobody still standing is on. */
  function seatStay(sw, port, route, me) {
    sw.present = sw.present.filter(function (x) { return x.d > me.a; });
    var taken = {};
    sw.present.forEach(function (x) { if (x.pad !== SEA_OFF) taken[x.pad] = true; });
    var order = padOrder(port, route), got = SEA_OFF;
    for (var j = 0; j < order.length; j++) if (!taken[order[j]]) { got = order[j]; break; }
    sw.assign[route.id + '@' + me.a] = { pad: got, d: me.d };
    sw.present.push({ d: me.d, pad: got });
  }
  function seaTrafficPad(port, sys, t, route) {
    if (!port || !port.seaPlatform || !route || !sys || !sys.traffic) return null;
    var me = seaStay(route, port, t, sys);
    if (!me) return null;
    /* The block of the TIME ASKED, not of her arrival: every ship on the
     * deck at t is then read off one sweep, which never puts two on a pad.
     * Keyed by her arrival, a ship that came in before the block began was
     * read off the last block's sweep while the ships round her were read
     * off this one's pre-roll, and the two disagreed for as long as she
     * stayed (2% of moored samples, measured). The price is the other way
     * round: at a block's first instant a ship that has been standing since
     * before it can find herself on another pad - once every eight days, and
     * under a shut dome. */
    var block = Math.floor(t / SEA_BLOCK_S);
    var sw = seaSweep(port, sys, Math.max(me.a, block * SEA_BLOCK_S - SEA_PREROLL_S), block);
    var got = sw.assign[route.id + '@' + me.a];
    if (!got) {
      /* Swept past and forgotten: sweep this block again. */
      if (port._sweeps) delete port._sweeps[block];
      sw = seaSweep(port, sys, Math.max(me.a, block * SEA_BLOCK_S - SEA_PREROLL_S), block);
      got = sw.assign[route.id + '@' + me.a];
    }
    return got ? got.pad : padOrder(port, route)[0];
  }

  /* THE HULL A SHIP IN THE TRAFFIC IS STOOD, WALKED AND DRAWN CLOSE TO AS
   * (main.js hullForClass: the player hull of her class, at her route's own
   * length), as standLiftKm and seaDomeFits want a ship. Null for a class no
   * hull wears. Kept per class and length, not on the route: a route is
   * compared and saved. (2026-12-23) */
  var TRAFFIC_HULLS = {}, trafficHullN = 0;
  function trafficHull(route) {
    var H = global.Combat && global.Combat.HULLS, cls = route && (route.cls || route.className);
    if (!H || !cls) return null;
    var key = cls + '|' + (route.size || 0);
    if (TRAFFIC_HULLS[key]) return TRAFFIC_HULLS[key];
    for (var id in H) {
      if (H[id].mesh !== cls) continue;
      if (++trafficHullN > 4000) { TRAFFIC_HULLS = {}; trafficHullN = 1; }
      var h = { hullId: id };
      if (route.size > 0) h.lengthKm = route.size;
      return (TRAFFIC_HULLS[key] = h);
    }
    return null;
  }

  /* WILL THE DOME OVER PAD k SHUT OVER THIS SHIP? (2026-12-23, Astra's
   * playtest.) Until every hull was stood on the deck (standLiftKm) the big
   * ones were sunk in it, up to thirty metres, and so happened to be under
   * their domes. Standing up, the Capital, the Crawler and the Carrier come
   * through the petals, and so do the longer ships in the traffic. Measured
   * from the drawn hull at her own length and the dome's own two radii
   * (Render.seaDomeUse), so a hull added or resized answers for herself.
   * With nothing to measure (no models loaded) the dome shuts, as it did. */
  function seaDomeFits(ship, k) {
    var R = global.Render, Gen = global.Gen;
    if (!ship || !R || !R.seaDomeUse || !Gen || !Gen.seaPad) return true;
    var u = R.seaDomeUse(ship, Gen.seaPad(k));
    return u === null || u <= R.SEA_DOME_FULL;
  }

  /* WHICH DOMES SHOULD BE OPEN, now: an array of targets, 1 open and 0
   * shut, one per pad, each with the reason. Pure; main.js eases the
   * petals toward it on the wall clock (as it does the shed's doors).
   *
   *   - TRAFFIC: open from when she comes within SEA_ARRIVE_KM until
   *     SEA_SETTLE_S after she is on the stand; shut while she is berthed;
   *     open SEA_DEPART_LEAD_S before she lifts until she is SEA_CLEAR_KM
   *     off. Distances from trafficState, the same pose that is drawn.
   *   - YOU: open while you are cleared to land here and inside the
   *     envelope (the pad you will be given, assignBerth's); open while a
   *     hull of yours is inside the dome's own volume and not berthed -
   *     the guard that means a dome never shuts on a ship in the air,
   *     however it got there; on the rail, whatever the rail says (it is
   *     returned as `rail` so the caller can use the continuous value).
   *   - Otherwise shut: berthed ships are what the domes are FOR.
   *   - EXCEPT OVER A HULL THAT DOES NOT FIT (2026-12-23): it stays open for
   *     as long as she is on the pad, yours or the traffic's (seaDomeFits,
   *     measured). Nobody is turned away for it: the pad is hers as it was. */
  function seaDomeTargets(port, sys, t, ship, opts) {
    opts = opts || {};
    /* The words for a dome held open over somebody (seaDomeFits). */
    var TOO_BIG = ', too big for the dome to shut over';
    var Gen = global.Gen;
    if (!port || !port.seaPlatform || !Gen || !Gen.seaPad) return null;
    var n = Gen.SEA_PADS || 6, out = [], k;
    for (k = 0; k < n; k++) out.push({ open: 0, why: 'shut' });
    var basis = groundBasis(port, sys, t);
    if (!basis) return out;
    var r = port.radius || 1;
    function padWorld(kk) {
      var sp = Gen.seaPad(kk);
      var p = V.addScaled(basis.entrance.pos, basis.east, sp.x);
      p = V.addScaled(p, basis.north, sp.y);
      return V.addScaled(p, basis.up, sp.deck);
    }
    function set(kk, why) { if (kk !== null && kk >= 0 && kk < n && !out[kk].open) out[kk] = { open: 1, why: why }; }

    var routes = sys.traffic || [];
    for (var i = 0; i < routes.length; i++) {
      var route = routes[i];
      if (route.from !== port.id && route.to !== port.id) continue;
      var stay = seaStay(route, port, t, sys);
      /* Not due for a while: nothing of hers to open for, and no pad to
       * look up (a stay a month off would sweep a block of its own). */
      if (!stay || t < stay.a - SEA_ASK_LEAD_S) continue;
      var pad = seaTrafficPad(port, sys, t, route);
      if (pad === null || pad === SEA_OFF) continue;
      if (t >= stay.a + SEA_SETTLE_S && t <= stay.d - SEA_DEPART_LEAD_S) {   // berthed: shut, if it will go over her
        if (!seaDomeFits(trafficHull(route), pad)) set(pad, (route.name || route.id) + TOO_BIG);
        continue;
      }
      if (t >= stay.d - SEA_DEPART_LEAD_S && t <= stay.d) { set(pad, 'departing ' + (route.name || route.id)); continue; }
      /* Open ahead of her by the clock as well as by distance: on a short
       * hop the last three kilometres of her descent are seconds long. */
      if (t >= stay.a - SEA_ARRIVE_LEAD_S && t <= stay.a + SEA_SETTLE_S) { set(pad, (t < stay.a ? 'arriving ' : 'settling ') + (route.name || route.id)); continue; }
      var near = t < stay.a ? SEA_ARRIVE_KM : SEA_CLEAR_KM;
      if (t > stay.a + SEA_SETTLE_S && t < stay.d) continue;
      /* Only near her own comings and goings is her position worth asking
       * for: trafficState solves her leg, and asking it of every ship on
       * the timetable every frame cost 21 ms (measured, 46 routes). */
      if (!(t >= stay.a - SEA_ASK_LEAD_S && t <= stay.a) && !(t >= stay.d && t <= stay.d + SEA_STAY_TAIL_S)) continue;
      var ts = trafficState(route, sys, t);
      if (!ts || !ts.pos) continue;
      if (V.dist(ts.pos, padWorld(pad)) < near) set(pad, (t < stay.a ? 'arriving ' : t <= stay.a + SEA_SETTLE_S ? 'settling ' : 'leaving ') + (route.name || route.id));
    }

    if (ship) {
      var mine = assignBerth(ship, port);
      if (ship.arrival && ship.arrival.port === port.id && typeof ship.arrival.berth === 'number') {
        var el = t - ship.arrival.at - (ship.arrival.reverse ? 0 : (ship.arrival.lead || 0));
        if (ship.arrival.reverse) el = (ship.arrival.dur || 0) - (t - ship.arrival.at);
        var pose = arrivalPose(port, sys, t, ship.arrival.berth, Math.max(0, el));
        var dv = pose && pose.gates && typeof pose.gates.dome === 'number' ? pose.gates.dome : 1;
        /* The rail shuts the dome once she is down and opens it before she
         * lifts; over a hull it would come down on, it never moves. */
        if (!seaDomeFits(ship, ship.arrival.berth)) dv = 1;
        out[ship.arrival.berth] = { open: dv > 0.5 ? 1 : 0, rail: dv, leaving: !!ship.arrival.reverse, why: ship.arrival.reverse ? 'you, lifting off' : 'you, landing' };
      } else if (ship.docked === port.id) {
        var b = ship.dockOffset && typeof ship.dockOffset.berth === 'number' ? ship.dockOffset.berth : mine;
        if (opts.launch) set(b, 'you, cleared to lift');
        else if (!seaDomeFits(ship, b)) set(b, 'you' + TOO_BIG);
      } else if (ship.pos) {
        if (opts.cleared && V.dist(ship.pos, padWorld(mine)) < Math.max(port.dockCaptureRadius || 2.5, SEA_ARRIVE_KM)) {
          set(mine, 'you, cleared to land');
        }
        for (k = 0; k < n; k++) {
          var sp = Gen.seaPad(k), rel = V.sub(ship.pos, padWorld(k));
          var hz = V.dot(rel, basis.up);
          var hx = Math.hypot(V.dot(rel, basis.east), V.dot(rel, basis.north));
          if (hz > -0.002 && hz < sp.rise + SEA_CLEAR_KM * 0.1 && hx < sp.dome * 1.4) set(k, 'you, inside the dome');
        }
      }
    }
    return out;
  }

  /* THE PETALS, ONE FRAME ON: `at` (each pad's openness, 0 to 1) moved
   * toward `targets` (seaDomeTargets) by no more than `step`, in place.
   *
   * A ship of yours on the rail has the rail's own value, because her hull
   * is choreographed against it. But the rail's clock starts a departure at
   * shut, and launch clearance has usually opened the dome by then: taken as
   * it stood, the open dome snapped shut in one frame and opened again
   * (2026-12-29). So the rail may open a dome and never shuts one over a
   * ship that is leaving; and over one coming in it shuts no faster than
   * the petals run. */
  function easeSeaDomes(at, targets, step) {
    for (var k = 0; k < targets.length; k++) {
      var tg = targets[k], rail = typeof tg.rail === 'number', want = rail ? tg.rail : tg.open;
      if (at[k] < want) at[k] = rail ? want : Math.min(want, at[k] + step);
      else if (at[k] > want && !(rail && tg.leaving)) at[k] = Math.max(want, at[k] - step);
    }
    return at;
  }

  /* Where a ship holds over a ground port, waiting to go down: a few
   * hundred km above the field, spread round it by the same route hash the
   * apron uses so a dozen of them read as a holding stack and not as one
   * ship drawn twelve times. Pure function of t, like the rest. */
  var ANCHOR_FRAC = 0.5;              // of her layover, at the start of it
  var ANCHOR_MAX_S = 8 * 3600;        // and never more than eight hours of it
  var FINAL_DESCENT_S = 600;          // the stack to the pad
  /* How long a ship arriving at `dst` on `route` holds in the roads before
   * her final descent, or 0 for one that goes straight in: a ship of yours
   * (oneWay), a heavy (already lying off), one bound for a station you
   * founded, and anything bound for an orbital port, which she lies
   * alongside anyway. Swept with tools/measure-encounters.cjs: lonely
   * ground ports empty 69-73% of samples with no hold; 0.3 capped at 4 h
   * 51%; 0.5 capped at 8 h 46%; 0.6 capped at 24 h 42%. */
  function arrivalHold(route, dst) {
    if (!route || !dst || !(dst.surface || dst.underground)) return 0;
    if (route.oneWay || route.outboard || route.playerPort) return 0;
    var lay = route.layover || 0;
    var hold = Math.min(lay * ANCHOR_FRAC, ANCHOR_MAX_S);
    /* Room for the final descent and some time in the berth. */
    if (hold + FINAL_DESCENT_S > lay * 0.8) hold = Math.max(0, lay * 0.8 - FINAL_DESCENT_S);
    return hold;
  }
  function anchorPose(dst, sys, t, parent, route) {
    var host = dst.parentBody || parent;
    var hs = bodyState(host, sys, t);
    var ds = bodyState(dst, sys, t);
    var up = V.norm(V.sub(ds.pos, hs.pos));
    if (V.len(up) < 1e-9) up = { x: 0, y: 0, z: 1 };
    var side = anyPerpendicular(up), side2 = V.norm(V.cross(up, side));
    var h = portHash({ id: String(route && route.id) + '@roads@' + dst.id });
    var ang = ((h % 4096) / 4096) * Math.PI * 2;
    var spread = 40 + ((h >>> 12) % 160);         // km round the stack (>>> : h is unsigned)
    var alt = 250 + ((h >>> 20) % 400);           // km above the field
    var vec = V.add(V.scale(up, alt), V.add(V.scale(side, Math.cos(ang) * spread), V.scale(side2, Math.sin(ang) * spread)));
    var fwd = V.norm(V.add(side, V.scale(side2, 0.3)));
    return { pos: V.add(ds.pos, vec), vel: ds.vel, up: up, fwd: fwd };
  }

  /* The last of an approach and the first of a departure are flown as a
   * descent and a climb rather than as more of the crossing. This is the
   * fraction of a leg each of those takes. */
  var TRAFFIC_TOUCHDOWN = 0.05;

  /* THE TIMETABLE, AND THE ODD LEG THAT GOES WRONG (upkeep.js). A ship
   * whose reaction-mass tank let go on this leg is not where her timetable
   * says: she is coasting from where it happened, then — once a tug has
   * reached her — in the berth she was bound for, until the timetable has
   * her there anyway. Both are pure functions of t, like everything else
   * here. trafficCore is the timetable alone, for upkeep.js to ask where
   * the leak caught her. */
  var _upkeep = null;
  function upkeepMod() {
    if (_upkeep) return _upkeep;
    if (global.Upkeep) return (_upkeep = global.Upkeep);
    if (typeof require !== 'undefined') {
      try { _upkeep = require('./upkeep.js'); } catch (e) { _upkeep = null; }
    }
    return _upkeep;
  }

  function trafficState(route, sys, t) {
    /* Lane hulls and the outer system's workers (2026-11-22) keep to their
     * timetable: a leak would tow one into a berth she does not take. */
    if (!route.feeder && !route.heavy && !route.oneWay && !route.stream && route.kind !== 'work') {
      var U = upkeepMod();
      var sd = U ? U.stranded(route, sys, t) : null;
      if (sd) {
        if (sd.adrift) return sd.state;
        /* Towed in: moored where she was bound, drives cold. */
        var A0 = sys.byId[route.from], B0 = sys.byId[route.to];
        var src0 = sd.outbound ? A0 : B0, dst0 = sd.outbound ? B0 : A0;
        var pose0 = dockPose(dst0, sys, t, sys.byId[route.parentId], route);
        var tow = finishTraffic(route, pose0.pos, pose0.vel, pose0.fwd, pose0.up,
                                'moored', 1, src0, dst0, sd.outbound);
        tow.throttle = 0;
        tow.landed = !!pose0.landed;
        if (seaLegsOut(pose0, tow.pos)) tow.gear = true;
        tow.inside = !!pose0.inside;
        tow.towed = true;
        return sys._padClaims ? giveWay(tow, route, sys, t) : tow;
      }
    }
    var st = trafficCore(route, sys, t);
    return sys._padClaims ? giveWay(st, route, sys, t) : st;
  }

  function trafficCore(route, sys, t) {
    var A = sys.byId[route.from], B = sys.byId[route.to];
    var parent = sys.byId[route.parentId];
    var period = route.period, cruise = route.cruise, lay = route.layover;

    var cycle = Math.floor((t - route.t0) / period);
    var cycleStart = route.t0 + cycle * period;
    var ph = t - cycleStart;

    /* A LEG, NOT A LOOP. A ship of yours under a standing order (see
     * Fleet.routeFor) flies the outbound half of an ordinary route and
     * then stays: the phase is pinned inside the moored window at B rather
     * than rolling on into the return crossing. Pinned to the middle of
     * the layover, not its end, so it can never tip over into the return
     * branch by a rounding error. Before t0 she is at A, not yet gone. */
    if (route.oneWay) {
      cycle = 0; cycleStart = route.t0;
      ph = Math.max(0, Math.min(t - route.t0, cruise + lay * 0.5));
    }

    var outbound, u, moored, tDep;
    if (ph < cruise) {
      outbound = true; moored = false; u = ph / cruise; tDep = cycleStart;
    } else if (ph < cruise + lay) {
      outbound = true; moored = true; u = 1; tDep = cycleStart;
    } else if (ph < 2 * cruise + lay) {
      outbound = false; moored = false;
      u = (ph - cruise - lay) / cruise; tDep = cycleStart + cruise + lay;
    } else {
      outbound = false; moored = true; u = 1; tDep = cycleStart + cruise + lay;
    }

    var src = outbound ? A : B, dst = outbound ? B : A;

    /* IN THE ROADS (2026-11-01). Astra asked for more peaceful ships to
     * come across. Measured (tools/measure-encounters.cjs): a port on the
     * ground or down a shaft, alone over her world, had nothing within
     * 3,000 km two times in three, because her ships are inside the shaft
     * (see economy.test, "down inside it") and her approaches are minutes
     * long. Now an arriving ship's crossing ends in a holding stack over
     * the field; she holds there for the first part of her layover
     * (arrivalHold), flies a short final descent, and only then is she in
     * her berth.
     *
     * Holding or descending she is NOT in a berth: her phase is 'anchored'
     * or 'descent', and Sim.berthOccupants counts only 'moored', so the
     * berth model needs no change of its own and cannot count a ship that
     * is visibly outside. rumours.js berthTime reads the same hold. */
    var hold = moored ? arrivalHold(route, dst) : 0;
    /* A BERTH OR THE ROADS (2026-11-03). A booked visit holds until its
     * booking starts (bookVisit), not only for the roads' own fraction of
     * the layover; an unbooked one holds its whole layover in the roads and
     * flies its final descent in the last minutes, touching the port only
     * to leave on time (see bookVisit for why it never shifts the
     * timetable). Below, `hold` is simply "how long before the descent". */
    var book = (moored && bookable(route, dst)) ? bookVisit(sys, dst, route, cycle, outbound) : null;
    var arrT = outbound ? cycleStart + cruise : cycleStart + 2 * cruise + lay;
    /* With no roads to hold in (an orbital port: the crossing ends parked
     * alongside, where every ship there is drawn), she waits right there,
     * station-keeping — 'anchored', in no berth — and the descent below is
     * not flown. A jump out to a stack 250 km off and back would be a
     * teleport at both ends. */
    var alongside = !!(book && !(hold > 0));
    var inBerth = !!(book && book.pool && t >= book.b);
    if (book && !alongside) {
      if (book.pool) hold = book.b - arrT;
      else hold = Math.max(0, lay - FINAL_DESCENT_S);
    }
    if (hold > 0) {
      var since = outbound ? ph - cruise : ph - (2 * cruise + lay);
      if (since >= 0 && since < hold + FINAL_DESCENT_S) {
        var ap = anchorPose(dst, sys, t, parent, route);
        if (since < hold) {
          var anch = finishTraffic(route, ap.pos, ap.vel, ap.fwd, ap.up, 'anchored', u, src, dst, outbound);
          anch.throttle = 0.05;           // station-keeping, not parked
          anch.anchoredUntil = t - since + hold;
          return anch;
        }
        /* The final descent: the stack to the pad, nose coming up as she
         * gets close, the same flare the crossing's own touchdown uses. */
        var dp = dockPose(dst, sys, t, parent, route);
        var fe = smootherstep((since - hold) / FINAL_DESCENT_S);
        var fpos = V.add(ap.pos, V.scale(V.sub(dp.pos, ap.pos), fe));
        var fvel = V.add(ap.vel, V.scale(V.sub(dp.vel, ap.vel), fe));
        var flare = V.dist(fpos, dp.pos);
        var up0 = dp.rest || dp.up || ap.up;
        var faceUp = 1 - Math.min(1, flare / Math.max((dst.radius || 0.05) * 60, 8));
        var down = V.norm(V.sub(dp.pos, ap.pos));
        var ffwd = V.norm(V.add(V.scale(down, 1 - faceUp), V.scale(up0, faceUp)));
        if (V.len(ffwd) < 1e-9) ffwd = up0;
        var fin = finishTraffic(route, fpos, fvel, ffwd, dp.rest ? dp.up : ap.fwd, 'descent', u, src, dst, outbound);
        fin.throttle = Math.max(0.25, 1 - fe * 0.75);
        fin.braking = true;
        fin.landing = fe;
        if (seaLegsOut(dp, fpos)) fin.gear = true;
        /* Coming down to a berth that is hers: it is booked from here. */
        if (book && book.pool) fin.berthPool = book.pool;
        return fin;
      }
    }

    if (moored) {
      var pose = dockPose(dst, sys, t, parent, route);
      var waiting = (alongside && !inBerth) || !!pose.station;
      var moor = finishTraffic(route, pose.pos, pose.vel, pose.fwd, pose.up,
                               waiting ? 'anchored' : 'moored', u, src, dst, outbound);
      moor.throttle = waiting ? 0.05 : 0;   // parked, drives cold; or station-keeping
      if (pose.station && pose.closing > 0) moor.throttle = 0.6;   // coming up on you
      if (waiting && book) moor.anchoredUntil = book.pool ? book.b : arrT + lay;
      moor.landed = !!pose.landed;
      if (seaLegsOut(pose, moor.pos)) moor.gear = true;
      moor.inside = !!pose.inside;
      /* Which berth pool she is taking. A route the queue does not book (a
       * standing-order ship of yours, a sea pad) counts as it always did,
       * by its size. */
      moor.berthPool = book ? (waiting ? null : book.pool) : pose.station ? null : (routeNeedsLargeBerth(route) ? 'large' : 'small');
      return moor;
    }

    var leg = legGeometry(route, sys, cycle * 2 + (outbound ? 0 : 1),
                          src, dst, parent, tDep, tDep + cruise);
    var ps = bodyState(parent, sys, t);

    var e = smootherstep(u);
    var dir = V.rotateAroundAxis(leg.sh, leg.axis, leg.ang * e);
    var r = leg.rs + (leg.rd - leg.rs) * e;
    // A small outward bow, so the arc reads as a transfer with an apoapsis
    // rather than as a radius sweep at constant altitude.
    r *= 1 + 0.055 * Math.sin(Math.PI * e);

    /* Blend from parked-alongside-A to parked-alongside-B across the
     * crossing, so the cruise meets the moored phase at both ends with no
     * step. Without this the ship jumped by the parking offset — small, but
     * exactly the kind of small jump that reads as a glitch. */
    var wpos = {
      x: ps.pos.x + dir.x * r + leg.srcPark.vec.x * (1 - e) + leg.dstPark.vec.x * e,
      y: ps.pos.y + dir.y * r + leg.srcPark.vec.y * (1 - e) + leg.dstPark.vec.y * e,
      z: ps.pos.z + dir.z * r + leg.srcPark.vec.z * (1 - e) + leg.dstPark.vec.z * e
    };

    /* Velocity, from the analytic derivative of the straight-chord form of
     * the same motion. It differs from the spiral's true derivative by a
     * few percent mid-crossing — invisible on a heading arrow — and is
     * right at both ends, where it is the difference between a ship that
     * arrives station-keeping and one that arrives sideways. */
    var ep = smootherstepPrime(u) / cruise;
    var velRel = {
      x: leg.vs.x + (leg.vd.x - leg.vs.x) * e + leg.chord.x * ep,
      y: leg.vs.y + (leg.vd.y - leg.vs.y) * e + leg.chord.y * ep,
      z: leg.vs.z + (leg.vd.z - leg.vs.z) * e + leg.chord.z * ep
    };
    var wvel = V.add(ps.vel, velRel);
    var heading = V.len(velRel) > 1e-9 ? V.norm(velRel) : dir;

    /* Past the midpoint the ship has flipped to brake — that is what a
     * constant-acceleration transfer IS, and it is the single detail that
     * makes watching traffic legible: a freighter coming toward you is
     * pointing at you, and one that has already turned over is showing you
     * its drive. The velocity is unchanged; only which way it faces. */
    var facing = u > 0.5 ? V.scale(heading, -1) : heading;

    /* Touchdown and lift-off. The crossing above ends alongside the port;
     * these last and first moments take the ship the rest of the way in —
     * down onto a pad, or down the shaft of a bay — and back out again. It
     * is an interpolation rather than a landing simulation, but it is the
     * difference between traffic that visits ports and traffic that stops
     * near them, and it costs one blend.
     *
     * Only surface pads and underground bays get this. A station in orbit
     * is already where a moored ship should be. */
    var phase = 'cruise', landing = 0, pose = null, toRoads = false;
    if (u > 1 - TRAFFIC_TOUCHDOWN && (dst.surface || dst.underground)) {
      /* Bound for the roads (arrivalHold): the crossing ends in the
       * holding stack, nose along her way rather than up, and the landing
       * proper is flown after the hold. */
      toRoads = arrivalHold(route, dst) > 0;
      /* `route` for a sea platform, whose pose is the pad the timetable
       * gives this ship (seaTrafficPad); every other ground port ignores it. */
      pose = toRoads ? anchorPose(dst, sys, t, parent, route) : dockPose(dst, sys, t, parent, route);
      landing = smootherstep((u - (1 - TRAFFIC_TOUCHDOWN)) / TRAFFIC_TOUCHDOWN);
      phase = toRoads ? 'approach' : 'descent';
    } else if (u < TRAFFIC_TOUCHDOWN && (src.surface || src.underground)) {
      pose = dockPose(src, sys, t, parent, route);
      landing = smootherstep(1 - u / TRAFFIC_TOUCHDOWN);
      phase = 'liftoff';
    }
    if (pose) {
      wpos = {
        x: wpos.x + (pose.pos.x - wpos.x) * landing,
        y: wpos.y + (pose.pos.y - wpos.y) * landing,
        z: wpos.z + (pose.pos.z - wpos.z) * landing
      };
      wvel = {
        x: wvel.x + (pose.vel.x - wvel.x) * landing,
        y: wvel.y + (pose.vel.y - wvel.y) * landing,
        z: wvel.z + (pose.vel.z - wvel.z) * landing
      };
      /* The nose comes up to vertical when the ship is CLOSE, not when the
       * clock says it is nearly there. Blending on the phase fraction had a
       * freighter standing on its tail thirteen thousand kilometres out,
       * because five percent of an interplanetary crossing is still a long
       * way — the manoeuvre belongs to the last few pad-widths, so it is
       * driven by the distance that is actually left. */
      var flare = V.dist(wpos, pose.pos);
      var faceUp = toRoads ? 0 : 1 - Math.min(1, flare / Math.max((dst.radius || 0.05) * 60, 8));
      var restF = pose.rest || pose.up;
      facing = V.norm({
        x: facing.x + (restF.x - facing.x) * faceUp,
        y: facing.y + (restF.y - facing.y) * faceUp,
        z: facing.z + (restF.z - facing.z) * faceUp
      });
      if (V.len(facing) < 1e-9) facing = restF;
    }

    var st = finishTraffic(route, wpos, wvel, facing, dir, phase, u, src, dst, outbound);
    st.throttle = phase === 'cruise' ? 1 : Math.max(0.25, 1 - landing * 0.75);
    st.braking = u > 0.5 && phase !== 'liftoff';
    st.landing = landing;
    if (pose && seaLegsOut(pose, wpos)) st.gear = true;
    return st;
  }

  /* Her legs are out when she is on, or within a kilometre of, a sea pad:
   * she stands on them there (dockPose), and a hull stood at her gear's
   * height with the gear drawn stowed hangs over the deck (2026-12-23). A
   * kilometre off, so they are not seen to appear. */
  function seaLegsOut(pose, pos) {
    return !!pose && typeof pose.pad === 'number' && V.dist(pos, pose.pos) < 1;
  }

  /* ---- ships that are not carrying anything ---------------------------
   * Police, escorts and pirates. Two kinds of rail: a police patrol or an
   * escort flies a timetable, which is exactly a trade route with an empty
   * manifest, so it goes straight through trafficState. A pirate instead
   * sits on a real Kepler orbit — nobody is expecting a pirate, so a
   * timetable would be the wrong shape for it, and an eccentric loiter
   * above a busy port is both cheaper and more honest.
   *
   * Either way it stays a pure function of t right up until the player is
   * close enough for it to matter. */
  function patrolState(spec, sys, t) {
    if (spec.live) return spec.live;

    /* A lifted trader has no rail of its own — its rail is the traffic
     * route it came off, and combat.js reaps it the moment it sleeps. If
     * anything asks in the one frame between those two events, the honest
     * answer is nothing. */
    if (spec.rail.type === 'lifted') return null;

    /* ON ITS WAY TO YOU. A responder answering a mayday used to sit on its
     * timetable until the player happened to be within WAKE_RANGE of it —
     * which, for a tender thirty million kilometres away, was never. The
     * rescue rail below is the leg it flies instead, and it is still a
     * rail: a pure function of the clock and of where the stranded ship is
     * now. See Combat.startRescue for the timestamps. */
    if (spec.rescue) {
      var rs = rescueRailState(spec, sys, t);
      if (rs) return rs;
    }

    return railState(spec, sys, t);
  }

  var ESCORT_OFF_KM = 6, ESCORT_SIDE_KM = 2.5;
  function escortHost(spec, sys) {
    if (spec._host !== undefined && spec._hostOf === sys) return spec._host;
    var h = null, tr = sys.traffic || [];
    for (var i = 0; i < tr.length; i++) if (tr[i].id === spec.escorting) { h = tr[i]; break; }
    spec._host = h; spec._hostOf = sys;
    return h;
  }
  function escortState(spec, sys, t, own) {
    var host = escortHost(spec, sys);
    if (!host || host.dead) return own;
    var hs = trafficState(host, sys, t);
    if (!hs || !hs.pos) return own;
    var fwd = hs.fwd || { x: 1, y: 0, z: 0 }, right = hs.right || { x: 0, y: 1, z: 0 };
    /* Which side she keeps: a seeded half, so two escorts on one charge
     * (a merc and a cutter) do not sit on top of each other. */
    var side = (spec.id.charCodeAt(spec.id.length - 1) % 2) ? 1 : -1;
    var out = {};
    for (var k in own) out[k] = own[k];
    out.pos = V.add(hs.pos, V.add(V.scale(fwd, -ESCORT_OFF_KM), V.scale(right, side * ESCORT_SIDE_KM)));
    out.vel = V.clone(hs.vel);
    out.fwd = V.clone(fwd); out.up = V.clone(hs.up || { x: 0, y: 0, z: 1 }); out.right = V.clone(right);
    out.phase = hs.phase; out.from = hs.from; out.to = hs.to;
    if (hs.throttle !== undefined) out.throttle = hs.throttle;
    return out;
  }

  /* Where the responder's own timetable puts it — the ordinary rail,
   * split out so the rescue leg can read its starting point off it. */
  function railState(spec, sys, t) {
    var st;
    if (spec.rail.type === 'route') {
      st = trafficState(spec.rail.route, sys, t);
      /* AN ESCORT KEEPS STATION ON HER CHARGE (ship AI slice 5). She used
       * to fly her own copy of the charge's timetable, a minute behind on
       * a rail shaped by her own drive - which measured a median 16,500 km
       * off her charge and up to 200,000 (mercenaries the same, 18,700).
       * Now her place IS the charge's place, ESCORT_OFF_KM astern and a
       * little to one side in the charge's own frame: alongside by
       * construction, and still a pure function of the clock. */
      if (spec.escorting && st) st = escortState(spec, sys, t, st);
    } else if (spec.rail.type === 'port') {
      /* A boat that lives at a port, and is nowhere else: the temporary
       * tender a system without one launches from its nearest dock. */
      var home = sys.byId[spec.rail.port];
      var pose = home ? dockPose(home, sys, t, home.parentBody || sys.root) : null;
      if (!pose) return null;
      st = finishTraffic({ id: spec.id, name: spec.name }, pose.pos, pose.vel,
                         pose.fwd, pose.up, 'moored', 1, home, home, true);
      st.throttle = 0;
      if (sys._padClaims) st = giveWay(st, { id: spec.id, size: spec.size }, sys, t);
    } else {
      var parent = sys.byId[spec.rail.parent];
      var ps = bodyState(parent, sys, t);
      var rel = K.state(spec.rail.el, parent.mu, t);
      var pos = V.add(ps.pos, rel.pos);
      var vel = V.add(ps.vel, rel.vel);
      var fwd = V.norm(rel.vel);
      if (V.len(fwd) < 1e-9) fwd = { x: 1, y: 0, z: 0 };
      st = finishTraffic(spec.rail.route || { id: spec.id, name: spec.name },
                         pos, vel, fwd, V.norm(rel.pos), 'loiter', 0,
                         parent, parent, true);
      // Loitering on a Kepler orbit is coasting: no thrust, just the idle
      // glow of a drive that is lit but not pushing.
      st.throttle = 0.12;
    }
    decorate(st, spec);
    return st;
  }

  /* ---- the rescue leg ------------------------------------------------------
   * Three phases off four timestamps, all set once when the call is made:
   *
   *   SCRAMBLE   t0 .. scrambleUntil     she is still where her own rail
   *                                      puts her — crew boarding, drive
   *                                      spooling — and the leg's origin is
   *                                      wherever that turns out to be at
   *                                      the moment she casts off
   *   TRANSIT    scrambleUntil .. handoffAt   a flip-and-burn toward the
   *                                      STRANDED SHIP'S CURRENT POSITION,
   *                                      re-read every frame, because a
   *                                      ship out of reaction mass is still
   *                                      falling round whatever it was
   *                                      orbiting and a leg aimed at where
   *                                      it was at t0 arrives at empty sky
   *   HANDOFF    handoffAt                the leg ends RESCUE_HANDOFF short
   *                                      of the target with velocity
   *                                      matched, and Combat lifts her into
   *                                      the live steering for the last
   *                                      two thousand kilometres
   *
   * The transit is the traffic arc's straight-chord cousin: smootherstep
   * on a chord, so she leaves at rest relative to her origin and arrives
   * at rest relative to the target — which is what lets the handoff be a
   * copy of two vectors rather than a discontinuity. Not a spiral, because
   * there is no common parent to spiral about: a tender crossing from a
   * capital's beat to a drifting hull is crossing open space. */
  var RESCUE_HANDOFF = 2000;      // km short of the target where the rail ends

  function rescueRailState(spec, sys, t) {
    var r = spec.rescue;
    if (!r || !r.target) return null;
    if (t < r.scrambleUntil) {
      var idle = railState(spec, sys, t);
      if (idle) idle.rescuing = 'scramble';
      return idle;
    }
    if (!r.origin) {
      /* Cast off from wherever the timetable had her at that instant —
       * frozen the first time anybody asks, the same way legGeometry pins
       * a leg to its own departure. */
      var at = railState(spec, sys, r.scrambleUntil);
      if (!at) return null;
      r.origin = V.clone(at.pos);
      r.originVel = V.clone(at.vel);
    }
    var T = Math.max(1, r.handoffAt - r.scrambleUntil);
    var u = Math.max(0, Math.min(1, (t - r.scrambleUntil) / T));
    var e = smootherstep(u), ep = smootherstepPrime(u) / T;
    /* The end of the leg is HANDOFF short of the target, on the line in. */
    /* THE ORIGIN IS CARRIED (2026-12-12 frozen-point hunt). The target end
     * is re-read every frame; the origin stood still in the star's frame
     * while everything else went on at tens of km/s, so the boat you were
     * waiting for OPENED the range for the first half of her leg - 4,606
     * km at cast-off to 12,782 km in Oruun. Carried at the velocity she
     * cast off with, which is what the velocity blend below has always
     * assumed. */
    var origin = V.addScaled(r.origin, r.originVel, t - r.scrambleUntil);
    var chord = V.sub(r.target, origin);
    var L = V.len(chord);
    var dir = L > 1e-9 ? V.scale(chord, 1 / L) : { x: 1, y: 0, z: 0 };
    var end = V.addScaled(r.target, dir, -Math.min(RESCUE_HANDOFF, L * 0.5));
    var run = V.sub(end, origin);
    var pos = V.addScaled(origin, run, e);
    var vel = {
      x: r.originVel.x + (r.targetVel.x - r.originVel.x) * e + run.x * ep,
      y: r.originVel.y + (r.targetVel.y - r.originVel.y) * e + run.y * ep,
      z: r.originVel.z + (r.targetVel.z - r.originVel.z) * e + run.z * ep
    };
    var heading = V.len(run) > 1e-9 ? V.norm(run) : dir;
    var facing = u > 0.5 ? V.scale(heading, -1) : heading;     // turned over to brake
    var st = finishTraffic({ id: spec.id, name: spec.name }, pos, vel, facing,
                           V.norm(pos), 'cruise', u, null, null, true);
    st.throttle = 1;
    st.braking = u > 0.5;
    st.rescuing = 'transit';
    decorate(st, spec);
    return st;
  }

  function decorate(st, spec) {
    st.spec = spec;
    st.kind = spec.kind;
    st.faction = spec.faction;
    st.reg = spec.reg || (spec.reg = regCode(spec.id));
    st.name = spec.name;
    st.className = spec.className;
    st.color = spec.color;
    st.size = spec.size;
    st.hostile = spec.kind === 'pirate';
    st.mode = spec.mode || null;
    /* `cls` is the hull key the renderer looks a mesh up by. Trade ships
     * carry theirs from the route; patrols take it from their kind, so
     * every ship state has one and the renderer never has to work out which
     * sort of thing it is holding. */
    st.cls = spec.kind;
    /* A ship that carries its own size letter rather than its class's.
     * Only a capital and the tender it launches do this today — the tender
     * is sized to the warship that launched it — but the renderer reads it
     * off the live state, so it has to survive the copy or a capital's big
     * tender arrives on screen wearing the middle hull like everyone
     * else. */
    if (spec.sizeLetter) st.sizeLetter = spec.sizeLetter;
    /* And a ship that wears a hull other than its class's. `cls` stays the
     * kind, because combat reads it (hull points, shields, heat shed) and a
     * Syndicate enforcer is a police patrol in every rule that matters;
     * `hullClass` is read by the renderer and nothing else. */
    if (spec.hullClass) st.hullClass = spec.hullClass;
    return st;
  }

  /* Everything flying in the system at time t: freighters and patrols
   * together, because every consumer (renderer, radar, contact readout)
   * wants the same list and should not have to know which rail a given
   * ship happens to be on. */
  function shipsAll(sys, t) {
    if (sys._ships && sys._ships.t === t) return sys._ships.list;
    var list = trafficAll(sys, t).slice();
    var patrols = sys.patrols || [];
    for (var i = 0; i < patrols.length; i++) {
      if (patrols[i].dead) continue;
      var st = patrolState(patrols[i], sys, t);
      if (st) list.push(st);
    }
    sys._ships = { t: t, list: list };
    return list;
  }

  function nearestShip(sys, t, pos, maxRange) {
    var list = shipsAll(sys, t);
    var best = null, bestD = maxRange || Infinity;
    for (var i = 0; i < list.length; i++) {
      var d = V.dist(list[i].pos, pos);
      if (d < bestD) { bestD = d; best = list[i]; }
    }
    if (best) best.range = bestD;
    return best;
  }

  /* ---- encounters -------------------------------------------------------
   * The one place where determinism is deliberately given up, and only
   * where it buys something a rail cannot: a ship reacting to the player.
   *
   * An NPC on a rail is free and exact. Inside WAKE_RANGE it is lifted off
   * the rail into a small steered agent that feels the same gravity field
   * the player does; outside SLEEP_RANGE it is put back. The hysteresis gap
   * matters — a single threshold would flicker a ship between two different
   * positions every frame at exactly the range where you are most likely to
   * be looking at it. Waking and sleeping both happen thousands of km away,
   * where the discontinuity is sub-pixel.
   *
   * Steering is a saturated PD controller toward a standoff point beside
   * the player. Saturation is what makes it read as a ship rather than a
   * spring: far away it is a flat-out burn, and it only becomes a
   * proportional hold in the last few km.
   *
   * Time is the awkward part. Space is big enough that closing even 3000 km
   * at a few g takes minutes of real time, so NPCs integrate in SIMULATION
   * seconds — an intercept resolves in seconds of real time while you are
   * warping. Once anyone is genuinely close, warp is pinned back down (the
   * caller enforces `warpCap`), because that is the moment the player needs
   * their own reaction time back. */
  var WAKE_RANGE = 3000;        // km — lift off the rail
  var SLEEP_RANGE = 5200;       // km — put back on it
  var CLOSE_RANGE = 250;        // km — warp is pinned to 1x inside this
  var PIRATE_STANDOFF = 18;     // km
  var POLICE_STANDOFF = 45;     // km
  var RESCUE_STANDOFF = 1.5;    // km — a hose length, for the transfer
  var POLICE_DETERRENT = 30000; // km — a pirate will not work this close to the law
  /* JAMMING IS LOUD (Astra, 2026-10-18): "ECM would light you up like a
   * christmas tree, just not with an ID code, which is sus enough." With
   * the jammer on (ship.ecmLoud, set by Combat), every ship in the system
   * notices you from ECM_REACH times as far, a cop that has already
   * inspected you comes back to look again, and a lawful cop that watches
   * an unidentified jammer for ECM_CITE_S within ECM_CITE_KM writes it up. */
  var ECM_REACH = 3;
  /* SILENT RUNNING (the shroud suite, Combat): only a ship this close
   * notices you at all. */
  var SILENT_WAKE_KM = 200;
  var SILENT_HEAT = 0.8;          // units/s the suite makes with the radiators shut
  var ECM_CITE_KM = 1000, ECM_CITE_S = 20;

  function wakeNpc(spec, railState, sys) {
    /* HER ID COMES WITH HER (2026-12-26). The rail state has it and this
     * copy did not, and a lock (G.navTarget) is kept by id: it fell off her
     * the frame she woke, and one put on her afterwards matched every woken
     * ship at once. hunters.js and combat.js already copy it. */
    spec.live = {
      id: spec.id,
      pos: V.clone(railState.pos), vel: V.clone(railState.vel),
      fwd: V.clone(railState.fwd), up: V.clone(railState.up), right: V.clone(railState.right),
      phase: 'live', progress: 0, from: railState.from, to: railState.to,
      route: railState.route, manifest: []
    };
    /* A responder on a rescue leg wakes INTO the rescue, not into the
     * shadowing every other tender does — otherwise the handoff would turn
     * an ambulance into a bystander two thousand kilometres out. */
    /* An escort (generate.js buildEscorts, ship AI slice 5) is on duty: a
     * heavy riding with a runner, a cutter riding with a liner. She keeps
     * an eye on you, like the mercenaries do, rather than leaving her
     * charge to scan you - and a Syndicate heavy in lawful space keeps her
     * head down. */
    /* And a warship answering a platform's alarm (milsats.js) wakes still
     * on that job: flying to the scene, or to you if she has ordered you
     * to heave to. */
    spec.mode = spec.rescue ? 'rescue'
              : spec.questioning ? (spec.mode || 'respond')
              : spec.kind === 'pirate' ? 'intercept'
              : spec.escorting ? 'shadow'
              : spec.kind === 'police' ? 'inspect' : 'shadow';
    /* THE OVERBOSS'S MARK (tithe.js). In a hold you have paid for, his
     * pirates and his own patrols wake, look, and leave you be. */
    if (sys && sys.tithe === 'paid' && !spec.rescue && titheSpares(spec)) spec.mode = 'shadow';
    /* Given up, or shot dead in space, before you went out of range or into
     * port: she is still that, and does not come at you to rob you. */
    if (spec.disabled) { spec.mode = 'disabled'; spec.live.disabled = spec.disabled; }
    spec.modeSince = 0;
    spec.hailed = false;
    decorate(spec.live, spec);
    return spec.live;
  }

  /* Who the overboss's tithe buys off: his pirates, and his own patrols. */
  function titheSpares(spec) {
    return spec.kind === 'pirate' || (spec.kind === 'police' && spec.faction === 'outlaw');
  }

  /* Turn a hull's nose a fraction `k` (0..1) of the way to `fwd`, keeping
   * her up as near `up` as the new nose allows. A lerp of the nose rather
   * than a true slerp, nudged sideways when the two are nearly opposite so
   * it never passes through zero. */
  function turnTo(live, fwd, up, k) {
    var f0 = live.fwd || fwd;
    var mix = V.add(V.scale(f0, 1 - k), V.scale(fwd, k));
    if (V.len(mix) < 1e-3) mix = V.add(mix, V.scale(anyPerpendicular(f0), 0.05));
    var f = V.norm(mix);
    var r = V.cross(f, up || live.up || { x: 0, y: 0, z: 1 });
    if (V.len(r) < 1e-6) r = anyPerpendicular(f);
    live.right = V.norm(r);
    live.fwd = f;
    live.up = V.cross(live.right, live.fwd);
  }
  /* Her attitude in a slot alongside you: your nose, and your up or (lying
   * beneath you belly to belly) its opposite. */
  function slotAttitude(live, ship, slot, k) {
    var up = slot.flip ? V.scale(ship.up, -1) : ship.up;
    if (k >= 1) {
      live.fwd = V.clone(ship.fwd);
      live.up = V.clone(up);
      live.right = V.cross(live.fwd, live.up);
      return;
    }
    turnTo(live, ship.fwd, V.add(V.scale(live.up || up, 1 - k), V.scale(up, k)), k);
  }

  /* THE INTERCEPTOR'S BURN (Astra, 2026-10-31: "give police extra thrust
   * for their interceptors"). A lawful interceptor running somebody down -
   * a fugitive (aggression.js chase) or you, hunted - pours it on at
   * POLICE_BURN times her cruising acceleration. Measured before it: a
   * cutter only 23% quicker than a pirate took ~75 s to close 30 km to
   * gun range. Not the Syndicate's enforcers (they have better guns), not
   * the Navy (it does not chase, it ARRIVES), and not while she is only
   * shadowing or inspecting. */
  var POLICE_BURN = 1.5;
  function pursuing(spec) {
    return spec.hostileToPlayer || (spec.mode === 'chase' && !!spec.target);
  }
  /* A hunter flies the intercept down to inside her own gun range (16 km,
   * POLICE_GUN): handed over at 200 km, the attack law parked her 47 km off
   * near a world, the spring too weak against the difference in gravity
   * between her and you. */
  /* THE LONGEST STEP A SHIP IN FORMATION IS FLOWN OVER, seconds of
   * simulated time in one frame (2026-12-23, tools/measure-wing.js table
   * b: a Talon behind a Talon at 2.0 km, steady flight 5 AU out, 600
   * frames at each warp step, 20 frames a second):
   *
   *        warp     step    worst error
   *          1x   0.05 s        0 m
   *          5x   0.25 s        1 m
   *         25x   1.25 s       17 m
   *        100x      5 s      271 m
   *        500x     25 s      6.8 km
   *       2500x    125 s      169 km
   *      10000x    500 s    2,707 km
   *
   * The rule was set before the table was run: the largest measured step
   * at which the error stays under 1 km (half the default keep-off).
   * That is 5 s. Above it she is held in her slot (steerNpc). At 60
   * frames a second 100x is a 1.7 s step and flown; 500x is 8.3 s and
   * held. */
  var FORMATION_SNAP_DT = 5;
  var HUNTER_NEAR_KM = 12;
  var ERRAND_KMS = 5;             // km/s: how fast a patrol heads back to her beat, at most

  /* ---- WHAT IS AHEAD (2026-11-01) ----------------------------------------
   * Astra: "we need a faster way to target ships and stations in front of
   * our ship from the cockpit." `[` and `]` step through every body and
   * ship in the system in range order, so the freighter dead ahead could be
   * a dozen presses away. This is the list `\` walks instead: what lies
   * within AHEAD_CONE of the nose, nearest the line of it first. Pure, so
   * the suite can ask it without a frame. Entries are { pos, ... }; the
   * angle off the nose is added as `off` (radians). */
  var AHEAD_CONE = 25 * Math.PI / 180;
  function aheadOf(list, pos, fwd, cone) {
    var c = cone || AHEAD_CONE, out = [];
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      var d = V.sub(e.pos, pos), r = V.len(d);
      if (!(r > 1e-6)) continue;
      var cosA = V.dot(d, fwd) / r;
      if (cosA <= Math.cos(c)) continue;
      e.off = Math.acos(Math.max(-1, Math.min(1, cosA)));
      e.range = r;
      out.push(e);
    }
    out.sort(function (a, b) { return a.off - b.off || a.range - b.range; });
    return out;
  }
  function accelOf(spec) {
    var a = spec.accel || 0;
    if (spec.kind === 'police' && spec.faction !== 'outlaw' && spec.className !== 'enforcer' && pursuing(spec)) a *= POLICE_BURN;
    return a;
  }

  function steerNpc(spec, sys, t, dtSim, ship) {
    var live = spec.live;
    /* ONE TICK BEHIND (found 2026-11-01, Astra's guess, and right). You
     * are moved to t before updateEncounters runs; she is still where she
     * was at t - dt until she steps below. Measuring her standoff against
     * where you are NOW, she held it against a place you would only reach
     * a tick later, and settled one tick of your velocity off: about 1 km
     * at 60 fps (the "hovering about 1 km out" in the alongside notes), 49
     * km in a one-second step, and more under time warp, which kept a
     * pursuer out of gun range. So the target is taken at HER time: back
     * by one step if it has already moved (you always have; another ship
     * has if updateEncounters reached her first, `_stepT`). The chase and
     * alongside laws step her first instead, and keep their own aim. */
    var stepped = ship._stepT === undefined || ship._stepT === t;
    var shipThen = stepped && ship.vel && dtSim > 0 ? V.addScaled(ship.pos, ship.vel, -dtSim) : ship.pos;
    var toShip = V.sub(shipThen, live.pos);
    var range = V.len(toShip);
    /* Attackers close to knife range; everyone else holds a polite
     * distance. 6 km against 12 km guns means a fight is a fight, not an
     * exchange of letters. */
    var standoff = spec.mode === 'attack' ? 6
                 : spec.mode === 'rescue' ? RESCUE_STANDOFF
                 /* A ship you asked aboard (boarding.js), coming to a tube's
                  * length off your hull. */
                 : spec.mode === 'alongside' || spec.ordered ? (spec.standoffKm || 0.03)
                 /* A chase holds what aggression.js asked for (CHASE_KM). */
                 : spec.mode === 'chase' ? (spec.standoffKm || 4)
                 : spec.mode === 'errand' ? (spec.standoffKm || 0)
                 : spec.kind === 'pirate' ? PIRATE_STANDOFF : POLICE_STANDOFF;

    /* A DEAD TANK (upkeep.js, 2026-10-30). A trader lifted off her rail
     * while she was adrift — robbed, hailed, fired on — has no reaction
     * mass to flee, fight or come alongside with, whatever her mode says.
     * She coasts under gravity and keeps her slow tumble, as she did on
     * her rail, until somebody passes her mass (Upkeep.transfer clears
     * this) or she is reaped back onto her timetable. */
    /* And a ship whose drive you knocked out, or who cut it to surrender
     * (combat.js disableNpc, boarding part 3): the same coast, whatever her
     * mode says, but a little slower in the tumble (she was not drifting
     * long before you got to her). */
    /* A ship that SURRENDERED cut her drive and can light it again: ordered
     * alongside (boarding.js) she flies the approach below. Let go, she
     * stands off a little way, not turning, and then coasts like the rest. */
    var ordered = !!spec.ordered && spec.disabled === 'surrender' && !spec.adrift;
    if (spec.adrift || (spec.disabled && !ordered)) {
      var dtD = Math.max(0, dtSim), easing = spec.ease;
      if (easing) {
        easing.left -= dtD;
        if (!(easing.left > 0)) { live.vel = V.sub(live.vel, easing.v); spec.ease = null; }
      }
      var gD = acceleration(live.pos, sys, t);
      live.vel = V.addScaled(live.vel, gD, dtD);
      live.pos = V.addScaled(live.pos, live.vel, dtD);
      var aD = easing ? 0 : dtD * (spec.adrift ? 0.0035 : 0.0012), cD = Math.cos(aD), sD = Math.sin(aD), f0 = live.fwd, u0 = live.up;
      if (f0 && u0) {
        live.fwd = V.norm(V.add(V.scale(f0, cD), V.scale(u0, sD)));
        live.up = V.norm(V.sub(V.scale(u0, cD), V.scale(f0, sD)));
        live.right = V.cross(live.fwd, live.up);
      }
      live.throttle = 0;
      live.mode = spec.mode;
      live.adrift = !!spec.adrift;
      if (spec.disabled) live.disabled = spec.disabled;
      return V.dist(ship.pos, live.pos);
    }

    /* COMING ALONGSIDE (boarding.js, 2026-10-29) is flown, not chased. The
     * station-keeping loop below took three minutes to bring a hauler from
     * 8 km to within a kilometre and was still oscillating there (measured,
     * probe-tube.js) — fine for a patrol that only wants to be near you,
     * useless for a ship that has to stop a tube's length off your hatch.
     * So: a straight approach at what her drive can stop from (v² = 2ad,
     * capped), on top of your own velocity, the change limited to her
     * acceleration per step. Gravity pulls you both the same way, and she
     * matches whatever you are doing, so it needs no term of its own. */
    /* CHASE (2026-10-31, aggression.js) is the same flown approach, held at
     * spec.standoffKm off a ship that is running. The spring below trails a
     * target that keeps accelerating by accel/w^2 - about 250 km for a
     * pirate's drive - so a cutter on it never came within gun range;
     * flying the approach, a faster drive closes. */
    /* FORMATION (2026-12-23, wing.js): a ship of yours holding a place in
     * your frame, kept however you manoeuvre (Astra's request). The same
     * flown approach,
     * since holding a slot is coming alongside one that keeps moving, with
     * three differences, each marked below: she falls as a chase does
     * (her slot may be tens of km from you, and over a world that is a
     * different pull); her thrust is her own with no floor under it, so a
     * heavy hull is left behind by a light one's burn; and her closing
     * speed is whatever she can still brake from, with no docking cap,
     * because she may have a thousand km to make up. */
    /* ERRAND (2027-01-01, shiplife.js): a patrol done with you flying to
     * another ship, or back to her own rail. The same approach once more,
     * with two differences marked below: what she flies at is on a rail,
     * not falling, so what the rail does is given to her and her drive is
     * spent on the closing alone; and her rail may be thousands of km off,
     * so she closes at what she can brake from, up to ERRAND_KMS. */
    var errand = spec.mode === 'errand' && ship.route !== undefined && ship !== live;
    if (ordered || errand || spec.mode === 'alongside' || spec.mode === 'chase' || spec.mode === 'formation') {
      var formation = spec.mode === 'formation';
      /* HER CLOCK FIRST (2026-10-29). This runs after your ship has taken
       * this frame's step, so her position is a frame older than yours.
       * Steering from that and stepping afterwards settled her exactly one
       * frame of travel AHEAD of the aim point: at 55 km/s and 60 fps,
       * 0.92 km, which is the "hovering about 1 km out" Astra saw. So she
       * moves up to the same instant first, then steers from there. */
      var dtA = Math.max(0, dtSim);
      /* JOINED BY HER TUBE she is the one flying the pair: no more steering
       * toward you (you are pinned to her, after this, by main.js), just
       * her own coast under gravity with her drives cold. Steering here
       * chased your pinned position from a frame back and burned flat out
       * every frame to do it, slowing her off her orbit. */
      var slot = spec.slot;
      if (spec.tubeJoined) {
        var gJ = acceleration(live.pos, sys, t);
        live.vel = V.addScaled(live.vel, gJ, dtA);
        live.pos = V.addScaled(live.pos, live.vel, dtA);
        if (slot) slotAttitude(live, ship, slot, 1);
        live.throttle = 0;
        live.mode = spec.mode;
        return V.dist(ship.pos, live.pos);
      }
      /* A chase falls as well: near a world, the ship she is after is
       * pulled faster than her drive could make up per step. */
      /* HELD IN HER SLOT AT HIGH WARP (FORMATION_SNAP_DT, measured). One
       * step of this law is one coast and one burn; over a long step that
       * is no longer flying, so above the measured step she is put in her
       * place at your velocity and attitude, and flown again below it. */
      if (formation && slot && dtSim > FORMATION_SNAP_DT) {
        live.pos = V.add(ship.pos, V.add(V.add(V.scale(ship.right, slot.off[0]), V.scale(ship.up, slot.off[1])),
                                         V.scale(ship.fwd, slot.off[2])));
        live.vel = V.clone(ship.vel);
        slotAttitude(live, ship, slot, 1);
        live.mode = spec.mode; live.throttle = 0;
        spec.slotErr = 0;
        return V.dist(ship.pos, live.pos);
      }
      if (spec.mode === 'chase' || formation) live.vel = V.addScaled(live.vel, acceleration(live.pos, sys, t), dtA);
      live.pos = V.addScaled(live.pos, live.vel, dtA);
      /* And a ship she is chasing may not have taken this step yet (she
       * comes later in the list): aim where she will be, not where she
       * was - at orbital speed a step is hundreds of km. `_stepT` is set by
       * updateEncounters once a live ship has moved to t. */
      var tgtPos = spec.mode === 'chase' && ship._stepT !== t ? V.addScaled(ship.pos, ship.vel, dtA) : ship.pos;
      toShip = V.sub(tgtPos, live.pos);
      range = V.len(toShip);
      /* HER SLOT (2026-10-29). Astra: "why are the ships coming together
       * nose to nose?" — they were aimed centre to centre, 30 m apart, with
       * her nose left wherever her approach pointed it. Now main.js gives
       * her a place in YOUR frame (spec.slot: beneath you upside down,
       * bellies together, or level beside you, by the two hulls' sizes),
       * and the aim is that place wherever your ship is pointing. Without a
       * slot (a hull with no ramp) she keeps the old tube's length off. */
      var aimA;
      if (slot) {
        aimA = V.add(ship.pos, V.add(V.add(V.scale(ship.right, slot.off[0]), V.scale(ship.up, slot.off[1])),
                                     V.scale(ship.fwd, slot.off[2])));
      } else {
        var brg = range > 1e-6 ? V.scale(toShip, -1 / range) : { x: 1, y: 0, z: 0 };
        aimA = V.addScaled(tgtPos, brg, standoff);
      }
      var offA = V.sub(aimA, live.pos), dA = V.len(offA);
      /* How far out of her place she is, with both of you at this instant:
       * wing.js reads it to say "falling behind". */
      if (formation) spec.slotErr = dA;
      /* The 0.03 floor is for a hauler asked alongside, who must be able to
       * get there; a follower flies on what her hull gives her. */
      var aMax = formation ? Math.max(accelOf(spec) || 0, 1e-4) : Math.max(accelOf(spec) || 0, 0.03);
      /* 0.4 km/s is a docking approach; a chase closes at up to 1.5. In
       * formation, the speed she can stop from, with the hunter law's 0.8
       * in hand for the size of a step (see HUNTER_NEAR_KM's law below). */
      if (errand) aMax = (accelOf(spec) || 0.002);
      var vClose = formation ? Math.sqrt(2 * aMax * dA * 0.8)
                 : errand ? Math.min(ERRAND_KMS, Math.sqrt(2 * aMax * dA * 0.5), dA / Math.max(dtA, 1e-3))
                 : Math.min(spec.mode === 'chase' ? 1.5 : 0.4, Math.sqrt(2 * aMax * dA));
      var wantV = dA > 1e-9 ? V.addScaled(ship.vel, offA, vClose / dA) : V.clone(ship.vel);
      var dvA = V.sub(wantV, live.vel), dvL = V.len(dvA), lim = aMax * Math.max(dtSim, 1e-6);
      /* The pull her rail is bent by comes free with it. */
      if (errand) lim += V.len(acceleration(live.pos, sys, t)) * 1.5 * Math.max(dtSim, 1e-6);
      if (dvL > lim) dvA = V.scale(dvA, lim / dvL);
      live.vel = V.add(live.vel, dvA);
      /* Her nose. Burning hard, it points the way her drive is pushing —
       * toward you on the way in, and away from you, engines first, while
       * she brakes; the last few hundred metres she comes round to the
       * attitude of her slot, so she settles lying the way you lie. */
      if (slot && dA < 0.3) slotAttitude(live, ship, slot, Math.min(1, dtA * 0.9));
      else if (dvL > lim * 0.5) turnTo(live, V.norm(dvA), live.up, Math.min(1, dtA * 0.9));
      /* There: looking at the ship she came to look at, or along her rail. */
      else if (errand) turnTo(live, standoff > 0 && range > 1e-6 ? V.scale(toShip, 1 / range) : ship.fwd, live.up, Math.min(1, dtA * 0.5));
      live.mode = spec.mode;
      live.throttle = Math.min(1, dvL / Math.max(lim, 1e-9));
      return V.dist(ship.pos, live.pos);
    }

    /* A NAVAL HUNTER FAR OFF (hunters.js) flies an intercept, not a
     * station-keep. The law below is a spring: fine over the few thousand
     * km anything else is woken at, but from a port a million km away it
     * saturated, passed you at 300 km/s, swung a million km out the other
     * side and came back, for ever (measured 2026-11-01). Closing at the
     * speed she can still brake from, sqrt(2 a d), matched to your
     * velocity, she arrives; inside HUNTER_NEAR_KM the ordinary attack
     * law takes over and she fights like anyone else. */
    if (spec.hunter && range > HUNTER_NEAR_KM) {
      var aH = Math.max(accelOf(spec) || 0, 1e-4);
      var dirH = V.scale(toShip, 1 / range);
      var vH = Math.sqrt(2 * aH * Math.max(0, range - HUNTER_NEAR_KM * 0.5) * 0.8);
      var wantH = V.addScaled(ship.vel, dirH, vH);
      var stepH = Math.max(0, dtSim), leftH = stepH;
      for (var ih = 0; ih < 80 && leftH > 1e-6; ih++) {
        var hh = Math.min(leftH, 5);
        var dvH = V.sub(wantH, live.vel), dvLH = V.len(dvH), limH = aH * hh;
        if (dvLH > limH) dvH = V.scale(dvH, limH / dvLH);
        var gH = acceleration(live.pos, sys, t);
        live.vel = V.add(V.addScaled(live.vel, gH, hh), dvH);
        live.pos = V.addScaled(live.pos, live.vel, hh);
        leftH -= hh;
      }
      var fH = V.sub(wantH, live.vel);
      turnTo(live, V.len(fH) > 1e-6 ? V.norm(fH) : dirH, live.up, Math.min(1, stepH * 0.9));
      live.mode = spec.mode;
      live.throttle = 1;
      return V.dist(ship.pos, live.pos);
    }

    var aim;
    var matchVel = ship.vel;
    if (spec.mode === 'breakoff') {
      // Run for it: aim well past the player's far side.
      aim = V.addScaled(live.pos, V.norm(V.sub(live.pos, ship.pos)), SLEEP_RANGE);
      /* Running from a SHIP (aggression.js: `ship` here is her threat):
       * away from it, in its frame, not braking against the star's. */
      matchVel = spec.threat ? ship.vel : V.zero();
    } else if (spec.mode === 'respond' && spec.respondPos) {
      /* ANSWERING A CALL. Every other mode in this function steers relative
       * to the player, which was true of everything an NPC had ever been
       * asked to do — and is exactly the assumption that stops a cutter
       * flying to a robbery happening somewhere else.
       *
       * A responder is given a POSITION. Today that position is always near
       * the player, because the player is the only thing in this build that
       * can be in trouble or cause it, so nothing about the behaviour looks
       * different yet. What is different is that the aim point is no longer
       * a synonym for `ship`, which is the whole of what a Phase 9 pirate
       * holding up a freighter two moons away will need.
       *
       * Station-keeping velocity is zero rather than the player's: the
       * scene is a place, and a place is not moving. */
      aim = V.clone(spec.respondPos);
      /* ...BUT IN THE STAR'S FRAME EVERY PLACE IS MOVING (2026-12-12
       * frozen-point hunt). The scene of a mayday in orbit of Aelost III,
       * held as a point with zero velocity, was inside the planet five
       * minutes later and 187,817 km from the ship that called by the
       * quoted ETA; a cutter 1,000 km off flew past at 9 km/s. Whoever owns
       * the scene keeps `respondPos` current and says how fast it is going
       * (combat.js updateDistress, milsats.js updateResponse); with nobody
       * saying, it is the old still point. */
      matchVel = spec.respondVel || V.zero();
    } else {
      // Hold station beside the player, on whatever bearing we came in from.
      // A RESCUE holds a hose-length off and matches the drifting hull's
      // velocity — the stranded ship is falling, and a place is not.
      var bearing = range > 1e-6 ? V.scale(toShip, -1 / range) : { x: 1, y: 0, z: 0 };
      aim = V.addScaled(shipThen, bearing, standoff);
      /* ROUND YOU, NOT AT YOU (2027-01-01, shiplife.js). An attacker flew to
       * 6 km and stopped there, which is a target and not a fight. Inside
       * twice her standoff she circles, one way and then the other, and how
       * briskly is her nerve; the bearing above still keeps the range. Kept
       * under 60 m/s on purpose: both sides' gunnery reads the crossing
       * speed (Combat.updateNpcFire), and at that it costs her eight points
       * in a hundred at worst. */
      if (spec.mode === 'attack' && range < standoff * 2 && global.ShipLife) {
        matchVel = V.add(matchVel, global.ShipLife.weave(spec, bearing, ship, t));
      }
    }

    var offset = V.sub(aim, live.pos);
    var vErr = V.sub(matchVel, live.vel);
    var w = 0.010;                              // rad/s, closes in ~100 s
    var cmd = {
      x: offset.x * w * w + vErr.x * 2 * w,
      y: offset.y * w * w + vErr.y * 2 * w,
      z: offset.z * w * w + vErr.z * 2 * w
    };
    var mag = V.len(cmd);
    var acc = accelOf(spec);
    if (mag > acc) cmd = V.scale(cmd, acc / mag);

    /* Integrate in sim seconds, substepped. Capped rather than unbounded:
     * beyond this the caller has already pinned warp down, so a slight lag
     * costs nothing and an unbounded loop would cost a frame. */
    var remaining = Math.max(0, dtSim);
    for (var i = 0; i < 80 && remaining > 1e-6; i++) {
      var h = Math.min(remaining, 5);
      var g = acceleration(live.pos, sys, t);
      live.vel = {
        x: live.vel.x + (g.x + cmd.x) * h,
        y: live.vel.y + (g.y + cmd.y) * h,
        z: live.vel.z + (g.z + cmd.z) * h
      };
      live.pos = V.addScaled(live.pos, live.vel, h);
      remaining -= h;
    }

    // Point where it is going; that is what a pilot would do and it makes
    // the hull silhouette readable.
    var fwd = V.len(live.vel) > 1e-9 ? V.norm(V.sub(live.vel, ship.vel)) : live.fwd;
    if (V.len(fwd) < 1e-6) fwd = live.fwd;
    /* Circling, her guns stay on you and not on the way she is going. */
    if (spec.mode === 'attack' && range < standoff * 2.5 && range > 1e-6) fwd = V.scale(toShip, 1 / range);
    live.fwd = fwd;
    live.right = V.norm(V.cross(live.fwd, V.norm(live.pos)));
    if (V.len(live.right) < 1e-9) live.right = anyPerpendicular(live.fwd);
    live.up = V.cross(live.right, live.fwd);
    live.mode = spec.mode;
    // A woken NPC is manoeuvring hard, and the plume should say so.
    live.throttle = Math.min(1, mag / acc);
    return range;
  }

  /* Is the law close enough to spoil a robbery? Checked against rail
   * positions as well as woken ones, so flying inside a patrol lane
   * genuinely protects you without anything needing to be simulated. */
  function policeNearby(sys, t, pos) {
    var patrols = sys.patrols || [];
    for (var i = 0; i < patrols.length; i++) {
      /* A warship counts. It is not the law in the sense a cutter is, but
       * no pirate is going to hold somebody up in front of one. */
      if (patrols[i].kind !== 'police' && patrols[i].kind !== 'navy') continue;
      var st = patrolState(patrols[i], sys, t);
      if (V.dist(st.pos, pos) < POLICE_DETERRENT) return patrols[i];
      }
    return null;
  }

  function updateEncounters(sys, t, dtSim, ship) {
    var result = { active: [], demand: null, closest: Infinity,
                    dangerClosest: Infinity, warpCap: Infinity };
    /* The lane hulls near you (updateLanes), before anything asks who is
     * about. Cheap when nothing has moved far. */
    updateLanes(sys, t, ship && ship.pos);
    var patrols = sys.patrols || [];
    if (!patrols.length) return result;

    // Docked is safe. Nobody boards a ship sitting on a station's clamps.
    var safe = !!ship.docked || !!ship.landed;

    for (var i = 0; i < patrols.length; i++) {
      var spec = patrols[i];
      /* A SHIP OF YOURS ON YOUR WING (wing.js, 2026-12-23) is steered to
       * her slot and is nothing else to this loop: not woken or slept by
       * range or by your docking (wing.js puts her away), not an
       * encounter, not the "closest" anything. Astra's design: "A follower
       * does not count toward the 500x cap." */
      if (spec.follower) {
        /* Put in the sky this frame, she is already at this instant
         * (wing.js lift): her first step is no step. */
        if (spec.fresh) { delete spec.fresh; if (spec.live) spec.live._stepT = t; continue; }
        if (spec.live) { steerNpc(spec, sys, t, dtSim, ship); spec.live._stepT = t; spec.modeSince += dtSim; }
        continue;
      }
      /* THE POD OF A SHIP OF YOURS THAT WAS LOST (shippod.js, 2026-12-28)
       * is nothing to this loop at all: it rides an orbit in closed form
       * and shippod.js puts it there each frame, so it is not steered; it
       * is not woken or slept by range or by your docking; and it is not
       * an encounter, the closest anything, or a hold on time warp. */
      if (spec.pod) continue;
      var state = patrolState(spec, sys, t);
      if (!state) continue;              // a lifted trader between sleep and reap
      var range = V.dist(state.pos, ship.pos);

      /* A responder on its rescue leg is lifted by Combat at the handoff,
       * not by proximity: its rail passing within WAKE_RANGE of you halfway
       * through a system crossing would otherwise wake it into shadowing. */
      var loud = !!ship.ecmLoud && !safe;
      var wakeAt = loud ? WAKE_RANGE * ECM_REACH : ship.silent ? SILENT_WAKE_KM : WAKE_RANGE;
      if (!spec.live && !safe && range < wakeAt && !spec.rescue) { wakeNpc(spec, state, sys); }

      /* A naval hunter (hunters.js) has no rail to go back to: she is not
       * put to sleep by range, and she waits out a dock rather than going
       * home. Nothing fires on a docked ship (Combat.updateNpcFire). */
      var keep = !!(global.Hunters && global.Hunters.keepAwake && global.Hunters.keepAwake(spec));
      if (spec.live) {
        if (safe && !keep) { sleepNpc(spec); continue; }

        /* Paid up, mid-encounter: they see the mark and go. A pirate already
         * shooting (`hostileToPlayer`) is past caring. */
        if (sys.tithe === 'paid' && titheSpares(spec) && !spec.hostileToPlayer) {
          if (spec.kind === 'pirate' && (spec.mode === 'intercept' || spec.mode === 'demand')) {
            spec.mode = 'breakoff'; spec.demanding = false; spec.brokeOffBecause = 'tithe';
          } else if (spec.kind === 'police' && spec.mode === 'inspect') {
            spec.mode = 'shadow';
          }
        }

        /* A ship that refused the tithe is fair game: the overboss's
         * pirates do not back off for a patrol over it. A pirate working
         * somebody else (aggression.js) weighed the law when she chose. */
        if (spec.kind === 'pirate' && spec.mode !== 'breakoff' && sys.tithe !== 'suspected' &&
            !spec.disabled && !spec.target && policeNearby(sys, t, ship.pos)) {
          spec.mode = 'breakoff';
          spec.brokeOffBecause = 'police';
        }

        /* And his patrols look again, every ten minutes they hold on you. */
        if (sys.tithe === 'suspected' && spec.kind === 'police' && spec.faction === 'outlaw' &&
            spec.scanned && spec.modeSince > 600) {
          spec.scanned = false; spec.scanHoldTime = 0; spec.modeSince = 0;
        }

        /* WHO SHE IS FLYING AT (2026-10-31, Phase 9's one structural
         * change). You, unless aggression.js has given her somebody else:
         * a target to close on, or a threat to run from. The range that
         * wakes and sleeps her is still the range to YOU. */
        var errand = spec.mode === 'errand' && global.ShipLife ? global.ShipLife.focus(spec, sys, t) : null;
        var focus = errand ? errand : !spec.ordered && global.Aggression && global.Aggression.focusOf ? global.Aggression.focusOf(spec, ship) : ship;
        range = steerNpc(spec, sys, t, dtSim, focus);
        if (spec.live) spec.live._stepT = t;
        if (focus !== ship) range = V.dist(spec.live.pos, ship.pos);
        var busy = focus !== ship;
        spec.modeSince += dtSim;

        if (!keep && range > (loud ? SLEEP_RANGE * ECM_REACH : SLEEP_RANGE)) { sleepNpc(spec); continue; }
        /* An unidentified jammer: the law comes back for another look, and
         * one that keeps watching writes it up. */
        if (loud && spec.kind === 'police' && spec.faction !== 'outlaw') {
          if (spec.mode === 'inspect' && spec.scanned) { spec.scanned = false; spec.scanHoldTime = 0; }
          if (range < ECM_CITE_KM && !spec.jamCited) {
            spec.jamSeen = (spec.jamSeen || 0) + dtSim;
            if (spec.jamSeen >= ECM_CITE_S) { spec.jamCited = true; result.jamReport = spec; }
          }
        }

        /* A pirate that has actually matched course and closed is in a
         * position to demand something. Requiring BOTH proximity and a low
         * relative speed is what stops a fly-past at 40 km/s counting as a
         * hold-up. */
        if (spec.kind === 'pirate' && spec.mode === 'intercept' && !busy) {
          var relSpeed = V.dist(spec.live.vel, ship.vel);
          if (range < CLOSE_RANGE && relSpeed < 0.9) {
            spec.holdTime = (spec.holdTime || 0) + dtSim;
            if (spec.holdTime > 4) { spec.mode = 'demand'; spec.demanding = true; }
          } else {
            spec.holdTime = 0;
          }
        }

        /* A police scan needs no player input, unlike a pirate's demand —
         * it just HAPPENS once the patrol has held alongside long enough,
         * which is why this is a one-shot `scanNow` flag rather than a
         * mode the caller has to keep noticing. `spec.scanned` stops the
         * same patrol re-rolling every frame for the rest of the hold. */
        if (spec.kind === 'police' && spec.mode === 'inspect' && !spec.scanned && !busy) {
          var relSpeedP = V.dist(spec.live.vel, ship.vel);
          if (range < CLOSE_RANGE && relSpeedP < 0.9) {
            spec.scanHoldTime = (spec.scanHoldTime || 0) + dtSim;
            if (spec.scanHoldTime > 3) { spec.scanned = true; result.scanNow = spec; }
          } else {
            spec.scanHoldTime = 0;
          }
        }

        if (spec.demanding && spec.mode === 'demand') result.demand = spec;
        result.active.push(spec);
        result.closest = Math.min(result.closest, range);
        /* DANGEROUS is not the same question as CLOSE. A pirate closing to
         * rob you, or anything already shooting (`hostileToPlayer` — set
         * the instant a demand times out, a pirate is fired on, or a
         * wanted player draws a warrant into a fight; see combat.js), is
         * what actually needs the player's real-time reflexes. A `police`
         * patrol merely holding you for `mode: 'inspect'` is neither — the
         * scan "resolves itself the instant it happens... there is no
         * player choice the way a pirate's demand has one" (resolveScan's
         * own comment), so there is nothing here to react to and no reason
         * to make leaving afterward crawl at 1×. */
        var dangerous = spec.hostileToPlayer ||
          (spec.kind === 'pirate' && !busy && (spec.mode === 'intercept' || spec.mode === 'demand'));
        if (dangerous) result.dangerClosest = Math.min(result.dangerClosest, range);
      }
    }

    /* Warp policy. Anything awake keeps the clock sane — good enough for a
     * routine police scan, or a patrol just sharing your neighbourhood —
     * and a genuine threat pins it at 1×, because that is exactly when the
     * player needs to be able to react in real time. Once a scan finishes
     * (or a pirate breaks off) there is nothing dangerous left nearby and
     * the cap lifts back to 500 on its own, which is what lets you actually
     * leave rather than crawling away from an inspector who is done with
     * you. */
    if (result.active.length) result.warpCap = 500;
    if (result.dangerClosest < CLOSE_RANGE * 4) result.warpCap = 1;
    sys._ships = null;   // the live states just moved; drop the per-frame memo
    return result;
  }

  function sleepNpc(spec) {
    spec.live = null;
    spec.mode = null;
    /* Whatever fight she was in ends when you are not there to see it. */
    spec.target = null; spec.threat = null; spec.defendTarget = null;
    spec.ordered = false; spec.tubeJoined = false; spec.ease = null;
    spec.demanding = false;
    spec.holdTime = 0;
    spec.scanned = false;
    spec.scanHoldTime = 0;
  }

  /* Put every NPC in a system back on its rail. Called when the player
   * leaves the system entirely: a live agent's position is only meaningful
   * relative to a player who is no longer there, and leaving one frozen
   * mid-intercept would mean returning years later to find it still hanging
   * exactly where you left it. Back on the rail, it is wherever the
   * timetable says — which is the whole point of the rail. */
  function sleepAll(sys) {
    var patrols = sys.patrols || [];
    for (var i = 0; i < patrols.length; i++) {
      sleepNpc(patrols[i]);
      patrols[i]._demand = null;
    }
    sys._ships = null;
  }

  /* What a pirate wants, quoted in the player's own cargo. It asks for the
   * most valuable thing aboard; an empty hold is shaken down for credits
   * instead, because "you have nothing I want, carry on" would make running
   * empty strictly safer than the alternative and that is a boring rule. */
  function pirateDemand(spec, ship, Economy) {
    if (spec._demand) return spec._demand;
    var bestId = null, bestValue = -Infinity;
    for (var cid in ship.cargo) {
      if (ship.cargo[cid] <= 0) continue;
      var com = Economy.BY_ID[cid];
      if (!com || com.waste) continue;      // nobody robs you of your rubbish
      if (com.base > bestValue) { bestValue = com.base; bestId = cid; }
    }
    if (bestId) {
      spec._demand = {
        type: 'cargo', cid: bestId, name: Economy.BY_ID[bestId].name,
        tonnes: Math.max(1, Math.ceil(ship.cargo[bestId] * 0.6))
      };
    } else {
      spec._demand = {
        type: 'credits',
        credits: Math.max(200, Math.round(ship.credits * 0.25))
      };
    }
    return spec._demand;
  }

  function payPirate(spec, ship, Economy) {
    var d = pirateDemand(spec, ship, Economy);
    var paid;
    if (d.type === 'cargo') {
      var take = Math.min(d.tonnes, ship.cargo[d.cid] || 0);
      ship.cargo[d.cid] -= take;
      if (ship.cargo[d.cid] <= 1e-9) delete ship.cargo[d.cid];
      paid = take + 't of ' + d.name;
    } else {
      var cash = Math.min(d.credits, ship.credits);
      ship.credits -= cash;
      paid = Math.round(cash) + ' credits';
    }
    refreshShip(ship);
    spec.mode = 'breakoff';
    spec.demanding = false;
    spec._demand = null;
    spec.brokeOffBecause = 'paid';
    return paid;
  }

  /* Every hull that flies carries a registration — deterministic from its
   * id, so the same ship reads the same code forever without a byte of
   * stored state. Two letters, a dash, four digits: enough to quote over
   * comms, short enough for a scanner readout. */
  function regCode(id) {
    var h = global.RNG ? global.RNG.hashString('reg|' + id) : 0;
    var letters = 'ABCDEFGHJKLMNPRSTUVWXYZ';           // no I/O/Q: they read as digits
    return letters[h % letters.length] +
           letters[Math.floor(h / 23) % letters.length] + '-' +
           ('000' + (h % 10000)).slice(-4);
  }

  /* ---- WHAT THE TRAFFIC IS SAYING ----------------------------------------
   * Astra's ask, from the same conversation that reworked the flight
   * controls: "every ship has an ID; show ID, message and destination for
   * traffic within 0.75 AU."
   *
   * The ID already existed — regCode above has been stamping one on every
   * route since the radar needed something to call them. What was missing
   * was the message, and the rule for it is the same rule everything else
   * about traffic follows: it is a PURE FUNCTION OF THE TIMETABLE AND THE
   * CLOCK. Nothing is stored, nothing is queued, nothing drifts, and a
   * channel you tune into after skipping six months of game time says what
   * that ship would have been saying at that moment.
   *
   * WHAT A SHIP SAYS IS WHAT IT IS DOING, first and foremost: the phase it
   * is in, where it is going, and what is in the hold. That makes the panel
   * a genuine instrument rather than a flavour generator — a hauler
   * announcing drums is telling you there is waste in this system to be
   * paid for taking away, and a heavy calling the marker is telling you the
   * apron is busy.
   *
   * The variety on top is bucketed rather than continuous: the line changes
   * every SAY_WINDOW seconds rather than every frame, because a panel whose
   * text flickers is a panel nobody reads. Same window for everybody, so
   * the whole channel turns over together the way a real one does.
   */
  var SAY_WINDOW = 900;                  // s of sim time before a ship speaks again

  var SAY_CRUISE = [
    'steady on the transfer', 'running quiet', 'nothing to report',
    'burn complete, coasting', 'holding the line'
  ];
  var SAY_MOORED = [
    'on the clamps', 'unloading', 'turning her round', 'crew ashore',
    'waiting on the gang'
  ];
  var SAY_HEAVY = [
    'holding at the marker', 'lighters working us', 'we are not moving for anybody',
    'wide load, give us room'
  ];

  /* ---- AT THE DOOR: asking for a berth, and the line (2026-12-22) -------
   * Astra: "I haven't actually seen one waiting in line for docking
   * permission." The line has existed since 2026-11-03 - bookVisit books
   * every visit a berth by priority, and a ship with none free yet holds
   * in the roads or alongside, 'anchored', until hers starts - but nothing
   * on the channel ever said so. A ship called "waiting on a slot" whether
   * she was next in or would never get one.
   *
   * So the channel now carries the exchange, read straight off the
   * bookings and nothing else:
   *
   *   CALLING   the last CLEAR_CALL_U of her crossing, she asks the port;
   *   ANSWERED  from CLEAR_ANSWER_U, she has her answer - straight in, hold
   *             for so long, or no berth this visit (the lighters work her);
   *   HOLDING   anchored, she says her place in the line: ships holding for
   *             the same port, in the order their berths come free;
   *   CONTROL   the port answers too, one line per port in range: who it
   *             has just cleared, who it is holding, who is next in.
   *
   * Pure function of the timetable and the clock, like every other line
   * here. The place in the line is the order of `anchoredUntil`, which IS
   * the order the bookings let them in, so "number three" is true. */
  var CLEAR_CALL_U = 0.9;               // of the crossing: she calls the port
  var CLEAR_ANSWER_U = 0.95;            // ...and has her answer

  function isPortBody(sys, b) {
    if (!b || !sys) return false;
    var ps = sys.ports || [];
    for (var i = 0; i < ps.length; i++) if (ps[i] === b) return true;
    return false;
  }

  /* Who is holding for each port at t, in the order they go in. Built once
   * per t from the same memoised trafficAll the radar uses. */
  function queueAt(sys, t) {
    if (sys._queue && sys._queue.t === t) return sys._queue.byPort;
    var byPort = {}, list = trafficAll(sys, t);
    for (var i = 0; i < list.length; i++) {
      var st = list[i];
      if (!st || st.phase !== 'anchored' || !st.to || !(st.anchoredUntil > -Infinity)) continue;
      /* A ship with no berth this visit is not in the line: she is lying
       * off until she is due out, and "next in" must never name her. */
      var vh = visitOf(sys, st, t);
      if (vh && !vh.berth) continue;
      (byPort[st.to.id] = byPort[st.to.id] || []).push(st);
    }
    for (var k in byPort) byPort[k].sort(function (a, b) { return a.anchoredUntil - b.anchoredUntil; });
    sys._queue = { t: t, byPort: byPort };
    return byPort;
  }
  /* Her place in that line, counted rather than looked up, so a state made
   * outside trafficAll (a test, the legends sampler) still has one. */
  function queuePlace(sys, t, st) {
    var q = (st.to && queueAt(sys, t)[st.to.id]) || [], n = 1;
    for (var i = 0; i < q.length; i++) {
      if (q[i].route !== st.route && q[i].anchoredUntil < st.anchoredUntil) n++;
    }
    return { place: n, of: Math.max(q.length, n) };
  }
  /* The booking of the visit she is on, if the queue books it. */
  function visitOf(sys, st, t) {
    var r = st.route, dst = st.to;
    if (!r || !dst || !bookable(r, dst) || !(r.period > 0)) return null;
    var k = Math.floor((t - r.t0) / r.period);
    try { return visitHold(sys, r, k, !!st.outbound); } catch (e) { return null; }
  }
  function waitWords(s) {
    if (s < 90) return 'a minute';
    if (s < 5400) return Math.round(s / 60) + ' min';
    return (s / 3600).toFixed(s < 36000 ? 1 : 0) + ' h';
  }
  function clearanceText(sys, st, t) {
    var dst = st.to, name = dst ? dst.name : 'the port';
    var u = st.progress || 0;
    var ground = !!(dst && (dst.surface || dst.underground));
    if (st.phase === 'anchored') {
      if (st.route.meet) return 'on station, waiting for orders';
      var vh0 = visitOf(sys, st, t);
      if (vh0 && !vh0.berth) {
        return ground ? 'holding over ' + name + ', no pad till we are due out'
                      : 'lying off ' + name + ', no berth this visit, lighters working us';
      }
      var qp = queuePlace(sys, t, st);
      if (qp.place <= 1) return ground ? 'holding over ' + name + ', next down' : 'holding off ' + name + ', next in';
      return 'number ' + qp.place + ' for ' + name + ', holding' + (ground ? ' in the roads' : '');
    }
    if ((st.phase === 'cruise' || st.phase === 'approach') && u >= CLEAR_CALL_U && isPortBody(sys, dst) &&
        !st.route.oneWay && !st.route.outboard) {
      if (u < CLEAR_ANSWER_U) return name + ', ' + st.reg + ' inbound, requesting clearance';
      var vh = visitOf(sys, st, t);
      if (!vh) return ground ? 'cleared down to ' + name : 'cleared in to ' + name;
      if (!vh.berth) return 'no berth at ' + name + ' this visit, we will lie off';
      if (vh.inAt <= 60 || (ground && vh.inAt <= FINAL_DESCENT_S + 60)) {
        return ground ? 'cleared down to ' + name : 'cleared in to ' + name + ', berth assigned';
      }
      var wait = vh.inAt - (ground ? FINAL_DESCENT_S : 0);
      return 'told to hold for ' + name + ', about ' + waitWords(wait);
    }
    return null;
  }

  /* What the port says: one line for its whole door. */
  function controlLine(sys, t, port, list) {
    var holding = queueAt(sys, t)[port.id] || [];
    var caller = null, cleared = null, called = 0;
    for (var i = 0; i < list.length; i++) {
      var st = list[i];
      if (!st || st.to !== port) continue;
      var u = st.progress || 0;
      if ((st.phase === 'cruise' || st.phase === 'approach') && u >= CLEAR_CALL_U &&
          !st.route.oneWay && !st.route.outboard) {
        called++;
        if (!caller || u > (caller.progress || 0)) caller = st;
      }
      if (st.phase === 'descent' && (!cleared || (st.landing || 0) < (cleared.landing || 0))) cleared = st;
    }
    var text = null;
    if (caller && (caller.progress || 0) >= CLEAR_ANSWER_U) {
      var vh = visitOf(sys, caller, t);
      if (vh && !vh.berth) text = caller.reg + ', no berth this visit, lie off for the lighters';
      else if (vh && vh.inAt > 60 + ((port.surface || port.underground) ? FINAL_DESCENT_S : 0)) {
        text = caller.reg + ', hold, ' + (holding.length ? 'you are number ' + (holding.length + 1) : 'you are next in');
      } else text = caller.reg + ', cleared in';
    } else if (caller) {
      text = caller.reg + ', stand by';
    } else if (cleared) {
      text = cleared.reg + ', cleared to land, ' + (port.surface || port.underground ? 'pad' : 'berth') + ' is yours';
    }
    if (holding.length) {
      text = (text ? text + '. ' : '') + holding.length + ' holding, next in ' + holding[0].reg;
    }
    if (!text) return null;
    return { id: 'CTRL', name: port.name + ' control', cls: 'control', text: text, souls: 0,
             dest: port.name, phase: 'control', control: true, port: port, calling: called };
  }

  /* ---- WHO IS SHOOTING AT WHOM (2026-12-22) ------------------------------
   * aggression.js has narrated fights through the message line since
   * October; the channel - the thing you look at to see what the system is
   * doing - never heard them, because it listed the timetable and a ship in
   * a fight is off it. These are the woken ships in a fight, in the words
   * they would use on an open channel. */
  function liveAlive(sp) { return !!(sp && !sp.dead && sp.live && sp.live.pos); }
  function fightLine(sp) {
    if (!liveAlive(sp) || sp.hostileToPlayer) return null;
    var tg = liveAlive(sp.target) ? sp.target : null;
    var th = liveAlive(sp.threat) ? sp.threat : null;
    var nm = function (x) { return (x && x.name) || 'that ship'; };
    var text = null;
    if (sp.kind === 'pirate' || sp.raider) {
      if (liveAlive(sp.fugitive)) text = 'running, ' + nm(sp.fugitive) + ' on us';
      else if (tg && tg.disabled) text = 'alongside the ' + nm(tg).replace(/^the /i, '') + ', taking what she has';
      else if (tg && (tg.refused || sp.raider)) text = 'weapons free on ' + nm(tg);
      else if (tg) text = nm(tg) + ', heave to and cut your drive';
      else if (sp.loot && th) text = 'breaking off, we have what we came for';
    } else if ((sp.kind === 'police' || sp.kind === 'navy') && tg) {
      if (sp.skirmish) text = 'engaging ' + nm(tg);
      else if (sp.pursuing && (tg.disabled || tg.surrendered)) text = 'alongside ' + nm(tg) + ', boarding';
      else if (sp.pursuing) text = nm(tg) + ', cut your drive and stand by to be boarded';
    } else if (th) {
      if (sp.robbed) text = 'robbed by ' + nm(th) + ', limping in';
      else if (sp.disabled) text = 'mayday, drive out, ' + nm(th) + ' alongside';
      else if (sp.fugitive === th) text = null;
      else if (sp.target === th) text = 'turning on ' + nm(th) + ', we will not be taken';
      else if (sp.defendTarget === th) text = 'mayday, returning fire on ' + nm(th);
      else text = 'mayday, ' + nm(th) + ' on us, running for it';
    }
    if (!text) return null;
    return { id: sp.reg || sp.live.reg || regCode(sp.id), name: sp.name, cls: sp.className || sp.cls,
             text: text, souls: 0, dest: '—', phase: 'fight', fight: true, pos: sp.live.pos };
  }

  function chatterFor(st, sys, t) {
    if (!st || !st.route) return null;
    var dst = st.to, src = st.from;
    var h = global.RNG
      ? global.RNG.hashString('say|' + st.route.id + '|' + Math.floor(t / SAY_WINDOW))
      : 0;
    function pick(list) { return list[h % list.length]; }

    var carrying = null;
    var man = st.manifest || [];
    for (var i = 0; i < man.length; i++) {
      var q = man[i].qty || man[i].tonnes || 0;
      if (q > 0) {
        var com = global.Economy && global.Economy.BY_ID[man[i].cid];
        carrying = { cid: man[i].cid, qty: q, name: com ? com.name.toLowerCase() : man[i].cid };
        break;
      }
    }

    /* A LINER SAYS WHO IS ABOARD, not what. People are a count on the route
     * rather than a commodity — see fillLinerSeats — and this is where the
     * distinction becomes something the player can hear: a hull announcing
     * four hundred aboard is a different object on the scope from one
     * announcing four hundred tonnes, and it should be. */
    var souls = st.route.souls || 0;

    var text;
    /* Being robbed right now, off stage (raids.js): it is all she says. */
    var Rd = global.Raids;
    var raid = Rd && Rd.onRoute ? Rd.onRoute(sys, t, st.route.id) : null;
    var door = (st.phase === 'anchored' || st.phase === 'cruise' || st.phase === 'approach')
      ? clearanceText(sys, st, t) : null;
    if (raid && st.phase === 'cruise') {
      text = 'mayday, ' + (raid.pirate ? raid.pirate : 'pirates') + ' on us, ' +
             ((h >>> 4) % 2 ? 'cutting our drive' : 'anyone near');
    } else if (st.phase === 'adrift') {
      /* A dead tank (upkeep.js) is the only thing she has to say. */
      text = 'adrift, tank gone — anyone with mass to spare';
    } else if (door) {
      /* At the door: calling, answered, or her place in the line. */
      text = door;
    } else if (souls > 0 && st.phase !== 'moored' && (h >>> 5) % 2 === 0) {
      text = souls + ' aboard for ' + (dst ? dst.name : 'onward');
    } else if (st.phase === 'anchored') {
      /* In the roads over a ground port (arrivalHold), waiting her turn. */
      text = 'holding over ' + (dst ? dst.name : 'the field') + ', waiting on a slot';
    } else if (st.phase === 'descent') {
      text = 'on final into ' + (dst ? dst.name : 'the port');
    } else if (st.phase === 'liftoff') {
      text = 'clear of ' + (src ? src.name : 'the pad') + ', climbing';
    } else if (st.waiting) {
      text = 'holding off the pad until you are clear';
    } else if (st.phase === 'moored') {
      /* A ship at anchor and a ship in a berth are doing different things,
       * and the heavies are the ones you can see from a long way off. */
      text = st.route.outboard ? pick(SAY_HEAVY) : pick(SAY_MOORED);
      if (souls > 0) text = 'disembarking ' + souls;
      else if (carrying && !st.route.outboard && (h >>> 3) % 2) {
        text = 'discharging ' + Math.round(carrying.qty) + ' t of ' + carrying.name;
      }
    } else if (carrying && (h >>> 5) % 3 === 0) {
      /* WASTE ANNOUNCES ITSELF. It is the one cargo with a rule attached —
       * a system that bans it fines you on arrival — so a hauler saying so
       * out loud is doing the player a favour rather than making noise. */
      text = carrying.cid === 'waste'
        ? 'drums aboard, keep your distance'
        : Math.round(carrying.qty) + ' t of ' + carrying.name + ' for ' +
          (dst ? dst.name : 'onward');
    } else {
      text = pick(SAY_CRUISE);
      /* Ships passing rumours on the band (legends.js, 2026-12-14). Only a
       * ship with nothing operational to say, so the lore never hides a
       * phase or a cargo call. Keyed on the route and the window, so the
       * whole channel still turns over together. */
      var F = global.Legends;
      var lore = F && F.bandLine
        ? F.bandLine(st.route.id + '|' + Math.floor(t / SAY_WINDOW)) : null;
      if (lore) text = lore;
    }

    return {
      id: st.reg, name: st.name, cls: st.className || st.cls,
      text: text, souls: souls,
      dest: dst ? dst.name : '—',
      phase: st.phase,
      pos: st.pos
    };
  }

  /* Everything in transmitter range, nearest first, as lines a panel can
   * print. Range is the caller's because the panel and the radar quote the
   * same number and it belongs to the ship's transmitter, not to here. */
  function chatterNear(sys, t, pos, maxRange) {
    var list = trafficAll(sys, t), out = [];
    for (var i = 0; i < list.length; i++) {
      var d = V.dist(list[i].pos, pos);
      if (d > maxRange) continue;
      var line = chatterFor(list[i], sys, t);
      if (!line) continue;
      line.range = d;
      out.push(line);
    }
    /* The ports' own controllers, for the ports in range. */
    var ports = sys.ports || [];
    for (var p = 0; p < ports.length; p++) {
      var pp = bodyPosition(ports[p], sys, t);
      if (!pp) continue;
      var dp = V.dist(pp, pos);
      if (dp > maxRange) continue;
      var cl = controlLine(sys, t, ports[p], list);
      if (!cl) continue;
      cl.pos = pp; cl.range = dp;
      out.push(cl);
    }
    /* And the ships in a fight, which are off the timetable. */
    var pat = sys.patrols || [];
    for (var j = 0; j < pat.length; j++) {
      var fl = fightLine(pat[j]);
      if (!fl) continue;
      var df = V.dist(fl.pos, pos);
      if (df > maxRange) continue;
      fl.range = df;
      out.push(fl);
    }
    out.sort(function (a, b) { return a.range - b.range; });
    return out;
  }

  function finishTraffic(route, pos, vel, fwd, upRef, phase, u, src, dst, outbound) {
    var right = V.cross(fwd, upRef);
    if (V.len(right) < 1e-9) right = anyPerpendicular(fwd);
    right = V.norm(right);
    var up = V.cross(right, fwd);
    return {
      route: route, id: route.id, name: route.name,
      reg: route.reg || (route.reg = regCode(route.id)),
      kind: route.kind || 'trade',
      cls: route.cls, className: route.className,
      size: route.size, color: route.color,
      pos: pos, vel: vel, fwd: fwd, up: up, right: right,
      phase: phase, progress: u, from: src, to: dst, outbound: outbound,
      manifest: outbound ? route.out : route.back
    };
  }

  /* Every traffic ship at time t, memoised per time value the same way body
   * positions are — the renderer, the radar and the HUD all ask for this
   * list within a single frame. */
  /* ---- berth occupancy ---------------------------------------------------
   * How many of a port's berths are taken, right now, and when the next one
   * comes free.
   *
   * CLOSED FORM, from the same timetable the ships fly. Every route already
   * knows its own period, cruise and layover, so "is route r moored at port P
   * at time t" is arithmetic — no counter to keep, nothing to save, nothing to
   * drift, and the answer is identical after a time warp, a reload, or a jump
   * out and back. A stateful occupancy count would have been the easier thing
   * to write and the wrong shape: it is the rails-versus-integration split
   * applied to a number instead of to a position.
   *
   * Capacity comes off the MODEL — bayGeometry reads a modelled bay's own
   * berth count — so a port with a bigger hangar really does hold more ships,
   * and re-exporting the model changes the game rather than just the picture.
   */
  var DEFAULT_BERTHS = 4;

  /* Does this hull need the large bay? The rule already exists — assignBerth
   * reserves berth 0 for hulls over 260t and hands out the rest
   * interchangeably — and the queue has to ask the SAME question, or a ship
   * would be told to wait for a berth it was not going to be given, or waved
   * into one it does not fit. One rule, two callers. */
  function needsLargeBerth(ship) {
    return ((ship && ship.dryMass) || 0) > 260 || isBigHull(ship);
  }
  /* AN L OR AN XL DOCKS IN THE L BERTH (2026-12-25). Astra's design: the way
   * through a station to its deeper berths is for small and medium ships; the
   * L and XL ones fly straight into the L berth and stay there. By the size
   * she is sold as (Combat.HULLS), which is the size painted on the doors. A
   * Long Haul, a Tanker and a Cutter used to ask for a small berth, being
   * under 260 t, and a Crawler was sent 13 km down a large cylinder. */
  function isBigHull(ship) {
    var C = global.Combat, h = ship && ship.hullId && !ship.cls && C && C.HULLS ? C.HULLS[ship.hullId] : null;
    return !!h && (h.size === 'L' || h.size === 'XL');
  }
  /* A bay marked L that opens straight on to space: no way through the
   * station to it, and doors of its own that can be flown to. */
  function frontBay(port, i) {
    var Gen = global.Gen, off = Gen && Gen.berthOffset ? Gen.berthOffset(port, i) : null;
    if (!off || !(off.cls ? off.cls === 'L' : off.large)) return false;
    if (Gen.berthRoute && Gen.berthRoute(port, i)) return false;
    var ap = Gen.berthApertures ? Gen.berthApertures(port, i) : null;
    return !(ap && ap.reachable === false);
  }

  /* IS THERE AIR IN THIS BERTH (2026-12-25)? None in an L berth that opens on
   * to space: ships fly straight into it, and its doors are the station's outer
   * ones. A berth behind it is reached through a lock, and has. Asked by the
   * decks (main.js dockTube): where there is none, crews cross by a tube. */
  function airlessBerth(port, i) {
    var L = global.PortLib, R = global.Render;
    if (!port || port.surface || port.seaPlatform || !L || !R || !R.portModelFor || !L[R.portModelFor(port)]) return false;
    return frontBay(port, i);
  }

  /* The same question asked of a traffic route, which carries a class rather
   * than a mass. The split falls on the gap that already exists in
   * SHIP_CLASSES — hauler 0.090, freighter 0.120 — so this is not a tuned
   * threshold, it is the seam in the table. Measured across 25 systems and
   * 57,400 samples: the large bay is occupied 31% of the time and the five
   * small ones never once filled, which is what makes waiting a thing that
   * happens to big ships and not to couriers. */
  var LARGE_ROUTE_SIZE = 0.10;
  function routeNeedsLargeBerth(route) {
    return ((route && route.size) || 0) >= LARGE_ROUTE_SIZE;
  }

  function seaLargePads() {
    var Gen = global.Gen, n = (Gen && Gen.SEA_PADS) || 8, out = [];
    for (var k = 0; k < n; k++) if (Gen.seaLarge(k)) out.push(k);
    return out;
  }
  function seaSmallPads() {
    var Gen = global.Gen, n = (Gen && Gen.SEA_PADS) || 8, out = [];
    for (var k = 0; k < n; k++) if (!Gen.seaLarge(k)) out.push(k);
    return out;
  }
  /* YOUR ORDINARY PAD AT THIS PLATFORM: one of the pads nearest the hub.
   *
   * Astra, 2026-12-29: "get the player as close to the hub as possible in
   * terms of berth number, as allowed by hull size". The ordinary pads
   * stand at two distances now (Gen.seaPad `tube`), so the hash that used
   * to pick among all six picks among the ones on the shortest tube - the
   * same pad every visit, as before, and a different one port to port.
   * ONE function, because two things have to agree on it: assignBerth,
   * which sends you there, and padOrder, which keeps the timetable's ships
   * off it until the deck has nowhere else. */
  function seaPlayerPad(port) {
    var Gen = global.Gen, smalls = seaSmallPads(), best = Infinity, near = [], i;
    for (i = 0; i < smalls.length; i++) best = Math.min(best, Gen.seaPad(smalls[i]).tube);
    for (i = 0; i < smalls.length; i++) if (Gen.seaPad(smalls[i]).tube <= best + 1e-9) near.push(smalls[i]);
    return near[portHash(port) % near.length];
  }

  function berthCapacity(port) {
    if (!port) return 0;
    if (typeof port.berths === 'number') return port.berths;
    if (Gen && Gen.bayGeometry) {
      var g = Gen.bayGeometry(port);
      if (g && typeof g.berths === 'number' && g.berths > 0) return g.berths;
    }
    return DEFAULT_BERTHS;
  }

  /* Which traffic routes are sitting at this port at time t, and when each of
   * them leaves. Sorted by departure so the caller can say how LONG a wait is
   * rather than only that there is one. */
  function berthOccupants(port, sys, t) {
    var out = [];
    if (!port || !sys || !sys.traffic) return out;
    for (var i = 0; i < sys.traffic.length; i++) {
      var route = sys.traffic[i];
      if (route.from !== port.id && route.to !== port.id) continue;
      /* A SHIP AT ANCHOR IS NOT IN THE SHED. Heavies lie off the station
       * with lighters working them rather than taking a bay — which is what
       * the art shows, and the only version of them that does not make
       * every large berth in the galaxy permanently occupied the day they
       * were added. */
      if (route.outboard) continue;
      var st = trafficState(route, sys, t);
      if (!st || !st.to || st.to.id !== port.id) continue;
      /* IN A BERTH IS WHAT THE BOOKING SAYS (2026-11-03): moored on one, or
       * on her final descent to one. Holding in the roads is not. A ship
       * towed in is moored where the tow left her, by her size. */
      var pool = st.berthPool || (st.towed && st.phase === 'moored'
        ? (routeNeedsLargeBerth(route) ? 'large' : 'small') : null);
      if (!pool) continue;
      /* When this one goes. The moored window runs from the end of a cruise
         to the end of the layover, so the departure is the start of the
         moored phase plus the layover — derived from the route's own cycle
         rather than measured, for the same reason the occupancy is. */
      var cycle = Math.floor((t - route.t0) / route.period);
      var cycleStart = route.t0 + cycle * route.period;
      var ph = t - cycleStart;
      var leaves = (ph < route.cruise + route.layover)
        ? cycleStart + route.cruise + route.layover
        : cycleStart + route.period;
      out.push({ route: route, name: route.name, leavesAt: leaves,
                 large: pool === 'large' });
    }
    out.sort(function (a, b) { return a.leavesAt - b.leavesAt; });
    return out;
  }

  /* Whether THIS ship can have a berth here, now, and if not how long until
   * one it can use comes free.
   *
   * Full is not a property of the port alone — it is a property of the port
   * and the hull asking. A courier is essentially never turned away; a
   * freighter is, because there is one large bay and something is in it about
   * a third of the time. That asymmetry is the whole feature: it makes what
   * you fly matter at the door.
   */
  /* WHEN A BERTH OF THIS KIND ACTUALLY FREES — not when the next ship of
   * that kind leaves (2026-11-03).
   *
   * Traffic is a timetable, and a timetable does not queue: a busy port
   * carries more ships than berths (seven moored in five small berths at
   * kawartha's Threshold Dock). So the first departure does not free a
   * berth, it takes the count from seven to six. The wait used to be read
   * off that first departure anyway, which made it a lie a pilot acts on:
   * render.test.js's mid-range auto-dock was told 13 minutes, asked again,
   * was told 7, then 23, then 25 — 68.5 minutes of holding announced as a
   * quarter of an hour, four times over. "Telling a freighter it can go in
   * four minutes because a shuttle is leaving would be a lie it could act
   * on" was always the rule here; it was only kept for the KIND of berth.
   *
   * Occupancy is closed-form, so this walks it forward: the next departure
   * of the right kind, then the occupancy just after it — arrivals in the
   * meantime included — until the count drops under the berths there are.
   * Occupancy only falls at a departure, so no free moment is stepped over.
   * Bounded; past the bound the last departure found is the honest floor,
   * and it is still later than the old answer. Asked once per hail, not
   * per frame (the autopilot re-asks when this says to). */
  var BERTH_WALK_MAX = 24;
  function berthFreesAt(port, sys, t, occ, wantsLarge, smallCap, largeCap) {
    var tq = t, last = 0;
    for (var guard = 0; guard < BERTH_WALK_MAX; guard++) {
      var dep = Infinity;
      for (var i = 0; i < occ.length; i++) {
        var o = occ[i];
        /* A small hull can use either kind (the heavy bay lent), a heavy
         * one only its own. */
        if ((!wantsLarge || o.large) && o.leavesAt > tq && o.leavesAt < dep) dep = o.leavesAt;
      }
      if (!isFinite(dep)) break;
      last = dep;
      /* A second past it: at the instant itself the route is still moored. */
      occ = berthOccupants(port, sys, dep + 1);
      var nl = 0, ns = 0;
      for (var j = 0; j < occ.length; j++) { if (occ[j].large) nl++; else ns++; }
      if (wantsLarge ? nl < largeCap : (ns < smallCap || nl < largeCap)) return dep;
      tq = dep + 1;
    }
    return last;
  }

  /* ---- the queue: traffic books a berth or holds in the roads ------------
   * (Astra, 2026-11-03: "timetabled traffic holds off a full port instead
   * of mooring over capacity".)
   *
   * The timetable used to moor every ship that arrived, so a busy port held
   * more ships than berths — seven in five at kawartha's Threshold Dock — and
   * a pilot was told to wait for the third departure, or the tenth. Now a
   * visit BOOKS a berth for the rest of its layover, or holds in the roads
   * (anchorPose, the same stack ground ports already use) and does not take
   * one at all.
   *
   * CLOSED FORM, BY PRIORITY, NOT BY ARRIVAL. A first-come queue is a
   * recursion over the whole history of the port — who got in depends on
   * who got in before them, back to the epoch — and that is integration,
   * not rails (doctrine 3). So the order is fixed instead: a route's place
   * in sys.traffic, which puts the scheduled lines ahead of the feeders that
   * were built after them (generate.js buildFeeders, its own fork). A visit
   * is booked from the earliest moment in its layover from which the berths
   * booked by HIGHER-priority visits leave one free until it leaves. That
   * depends only on higher-priority bookings, so the recursion bottoms out
   * at the first route, and at any instant the count is at most the
   * capacity: take the lowest-priority ship present — every other is above
   * it, and it was only booked where those left a berth.
   *
   * THE TIMETABLE DOES NOT SHIFT. A held ship leaves when it always would
   * have; her cargo moves as before (the same as the heavies, which lie off
   * the station with lighters working them), so no price or manifest moves.
   * Delaying her departures would make every later leg depend on the queue,
   * which is the history recursion again by another door. So "until a berth
   * frees" is the hold within her stay, and a stay with no berth in it is
   * spent in the roads, coming in only to leave on time.
   *
   * THE HEAVY BAY IS LENT TO A PILOT, NOT TO THE TIMETABLE. A small hull
   * you fly may take a free heavy bay when the small berths are full
   * (berthStatus `lend`); timetabled small ships do not, except at a port
   * with no small berth at all. Measured both ways (40 seeds x 20 times,
   * 6,240 samples): letting traffic spill took a heavy pilot from 21% of
   * ports full to 67%, because shuttles sat in the bay — the freighter left
   * circling that assignBerth's smallest-bay rule exists to prevent. A
   * timetabled ship has the roads and lighters to wait in; a pilot does
   * not. Kept to itself, heavies are 19% full, much as before.
   *
   * Memoised per visit on the system (the answer is a pure function of the
   * timetable, so a cache can only be right or absent), and cleared when it
   * grows. Routes the queue does not book: the heavies (outboard), your own
   * standing-order ships (oneWay: pinned in a berth, counted first), and sea
   * platforms, whose pads have their own sweep. */
  var BOOK_MIN_STAY = 2 * FINAL_DESCENT_S;   // s: a booking leaves room to come down and stop
  var BOOK_CACHE_MAX = 200000;
  function bookable(route, port) {
    return !!(route && port && !route.outboard && !route.oneWay && !port.seaPlatform);
  }
  function poolCaps(port) {
    var cap = berthCapacity(port);
    var largeCap = cap >= 2 ? 1 : cap;        // berth 0, as assignBerth has it
    return { large: largeCap, small: Math.max(0, cap - largeCap) };
  }
  /* The routes that call at a port, in priority order. */
  function portRoutes(sys, port) {
    var c = sys._portRoutes || (sys._portRoutes = {});
    if (c[port.id] && c[port.id].n === sys.traffic.length) return c[port.id].list;
    var list = [];
    for (var i = 0; i < sys.traffic.length; i++) {
      var r = sys.traffic[i];
      if (r.from === port.id || r.to === port.id) list.push({ r: r, i: i });
    }
    c[port.id] = { n: sys.traffic.length, list: list };
    return list;
  }
  /* Visit k of a route at one end: atB is the outbound arrival at `to`. */
  function visitWindow(route, k, atB) {
    var base = route.t0 + k * route.period;
    var arr = atB ? base + route.cruise : base + 2 * route.cruise + route.layover;
    return { arr: arr, dep: arr + route.layover };
  }
  /* How long after arriving a visit is in the roads before its final
   * descent (0: no roads, or straight in), and whether she gets a berth at
   * all — what trafficCore flies, for callers that check the seams. */
  /* `inAt`: seconds from her arrival to being moored in the berth. */
  function visitHold(sys, route, k, atB) {
    var port = sys.byId[atB ? route.to : route.from];
    var hold0 = arrivalHold(route, port);
    var book = bookable(route, port) ? bookVisit(sys, port, route, k, atB) : null;
    if (!book) return { hold: hold0, berth: true, inAt: hold0 > 0 ? hold0 + FINAL_DESCENT_S : 0 };
    if (!(hold0 > 0)) return { hold: 0, berth: !!book.pool, inAt: book.pool ? book.b - book.arr : Infinity };
    var h = book.pool ? book.b - book.arr : Math.max(0, route.layover - FINAL_DESCENT_S);
    return { hold: h, berth: !!book.pool, inAt: book.pool ? h + FINAL_DESCENT_S : Infinity };
  }
  function bookVisit(sys, port, route, k, atB) {
    var list = portRoutes(sys, port), me = -1, i;
    for (i = 0; i < list.length; i++) if (list[i].r === route) { me = i; break; }
    if (me < 0) return null;
    return bookAt(sys, port, list, me, k, atB);
  }
  function bookAt(sys, port, list, me, k, atB) {
    var cache = sys._book || (sys._book = { n: 0 });
    var key = port.id + '|' + list[me].i + '|' + k + '|' + (atB ? 1 : 0);
    if (cache[key]) return cache[key];
    var route = list[me].r;
    var w = visitWindow(route, k, atB);
    var e0 = w.arr + arrivalHold(route, port), e1 = w.dep;
    var iv = { small: [], large: [] };
    for (var j = 0; j < list.length; j++) {
      var o = list[j].r;
      if (o.outboard) continue;
      /* Your own ships, pinned in a berth from their arrival on: above
       * everyone, and not booked (they are already there). */
      if (o.oneWay) {
        if (o.to === port.id) iv[routeNeedsLargeBerth(o) ? 'large' : 'small'].push([o.t0 + o.cruise, Infinity]);
        continue;
      }
      if (j >= me) continue;
      var ends = [];
      if (o.to === port.id) ends.push(true);
      if (o.from === port.id) ends.push(false);
      for (var q = 0; q < ends.length; q++) {
        var k0 = Math.floor((e0 - o.t0) / o.period) - 1, k1 = Math.floor((e1 - o.t0) / o.period) + 1;
        for (var kk = k0; kk <= k1; kk++) {
          var ow = visitWindow(o, kk, ends[q]);
          if (ow.dep <= e0 || ow.arr >= e1) continue;
          var ob = bookAt(sys, port, list, j, kk, ends[q]);
          if (ob.pool && ob.b < e1 && ob.dep > e0) iv[ob.pool].push([ob.b, ob.dep]);
        }
      }
    }
    var caps = poolCaps(port);
    /* Small traffic keeps to the small berths, except at a port that has
     * none (see the note above bookable). */
    var pools = routeNeedsLargeBerth(route) ? ['large'] : (caps.small > 0 ? ['small'] : ['large']);
    var best = null;
    for (var pi = 0; pi < pools.length; pi++) {
      var b = earliestFit(iv[pools[pi]], e0, e1 - BOOK_MIN_STAY, e1, caps[pools[pi]]);
      if (b !== null && (!best || b < best.b)) best = { pool: pools[pi], b: b };
    }
    var res = { arr: w.arr, dep: w.dep, b: best ? best.b : null, pool: best ? best.pool : null };
    if (cache.n > BOOK_CACHE_MAX) { sys._book = cache = { n: 0 }; }
    cache[key] = res; cache.n++;
    return res;
  }
  /* The earliest start in [lo, hiStart] from which fewer than `cap` of the
   * intervals [s, d) are ever present before `end`, or null. The count
   * only rises at a start, so it is enough to try lo and each end. */
  function earliestFit(list, lo, hiStart, end, cap) {
    if (!(cap > 0) || hiStart < lo) return null;
    var cands = [lo];
    for (var i = 0; i < list.length; i++) if (list[i][1] > lo && list[i][1] <= hiStart) cands.push(list[i][1]);
    cands.sort(function (a, b) { return a - b; });
    for (var c = 0; c < cands.length; c++) {
      var t0 = cands[c], worst = 0;
      /* The count at t0 and at every start inside [t0, end). */
      var probes = [t0];
      for (var p = 0; p < list.length; p++) if (list[p][0] > t0 && list[p][0] < end) probes.push(list[p][0]);
      for (var pr = 0; pr < probes.length && worst < cap; pr++) {
        var n = 0, at = probes[pr];
        for (var m = 0; m < list.length; m++) if (list[m][0] <= at && list[m][1] > at) n++;
        if (n > worst) worst = n;
      }
      if (worst < cap) return t0;
    }
    return null;
  }

  function berthStatus(port, sys, t, ship) {
    var cap = berthCapacity(port);
    var occ = berthOccupants(port, sys, t);
    var large = 0, small = 0, i;
    for (i = 0; i < occ.length; i++) { if (occ[i].large) large++; else small++; }

    var largeCap = cap >= 2 ? 1 : cap;          // berth 0, as assignBerth has it
    /* A sea platform has two large pads (Gen.SEA_PADS). */
    if (port && port.seaPlatform && global.Gen && global.Gen.seaLarge) largeCap = seaLargePads().length;
    var smallCap = Math.max(0, cap - largeCap);

    var wantsLarge = needsLargeBerth(ship);
    /* A SMALL HULL MAY TAKE A FREE HEAVY BAY (Astra, 2026-11-03) when every
     * small berth is taken — the same rule the timetable's own small ships
     * book by (bookVisit). Free means free now, counted from the same
     * occupancy as everything else here. `lend` says the berth on offer is
     * the heavy one, so the clearance and the arrival send her there. */
    var smallFull = small >= smallCap, largeFull = large >= largeCap;
    var full = wantsLarge ? largeFull : (smallFull && largeFull);
    var lend = !wantsLarge && smallFull && !largeFull;
    var mine = wantsLarge ? largeCap : smallCap + largeCap;
    var used = wantsLarge ? large : small + large;

    /* The wait is until a berth OF THE RIGHT KIND frees, not until anything
       moves: telling a freighter it can go in four minutes because a shuttle
       is leaving would be a lie it could act on. */
    var next = 0;
    if (full) next = berthFreesAt(port, sys, t, occ, wantsLarge, smallCap, largeCap);
    return {
      capacity: cap, largeCapacity: largeCap, smallCapacity: smallCap,
      occupied: occ.length, large: large, small: small,
      wantsLarge: wantsLarge,
      lend: lend,
      free: Math.max(0, mine - used),
      full: full,
      nextFreeAt: next || t,
      waitFor: full && next ? Math.max(0, next - t) : 0,
      occupants: occ
    };
  }

  function trafficAll(sys, t) {
    if (!sys.traffic || !sys.traffic.length) return [];
    if (sys._traffic && sys._traffic.t === t) return sys._traffic.list;
    var list = [];
    for (var i = 0; i < sys.traffic.length; i++) {
      /* A dead route stays dead — combat killed the ship that flew it. A
       * suppressed one is temporarily off the timetable because its ship
       * has been lifted into the encounter system (being robbed, usually)
       * and is being drawn from there instead. */
      var r = sys.traffic[i];
      if (r.dead || r.suppressed) continue;
      list.push(trafficState(r, sys, t));
    }
    /* The outer system's working ships, and the lane hulls near you
     * (generate.js buildWorkers / buildLanes, updateLanes below). Neither
     * list is in sys.traffic, so no berth, market or board counts them. */
    var extra = (sys.workers || []).concat(sys._laneShown || []);
    for (var j = 0; j < extra.length; j++) {
      var x = extra[j];
      if (x.dead || x.suppressed) continue;
      list.push(trafficState(x, sys, t));
    }
    /* What they are doing of their own accord (shiplife.js, 2027-01-01):
     * laid over the timetable here, for whoever looks at a ship, and not
     * in trafficState, which berths, markets and clocks are read off. */
    if (sys._life && global.ShipLife) global.ShipLife.overlay(sys, t, list);
    sys._traffic = { t: t, list: list };
    return list;
  }

  /* ---- THE LANES (2026-11-22) ---------------------------------------------
   * generate.js buildLanes gives each pair of worlds a lane: its busiest
   * route, flown again by `n` hulls at a fixed headway along the same
   * timetable. All of them exist - any one is a pure function of t - but
   * only the ones near you are worked out, here, and shown through
   * trafficAll. Each is a real route object (laneRoute), cached while she
   * matters, so a lifted, robbed or killed lane hull stays herself.
   *
   * Finding them cheaply. Hull k's phase on her loop is arithmetic, so
   * whether she is under way, which way, and how far along (u) costs
   * nothing. Where she is takes her own leg's geometry, which is the
   * expensive part - so she is first placed on a reference arc for her
   * slice of departures (LANE_BINS per crossing), and only the hulls that
   * land within LANE_GATE_KM of you are placed exactly. A lane whose
   * radii do not come near yours is skipped whole.
   *
   * Only the open middle of a crossing (u inside LANE_EDGE of either end):
   * near a port the real timetable is the traffic, and a stream hull
   * appearing or going at eight percent of an interplanetary crossing does
   * so millions of km from anything. */
  /* Shown out to 20 million km, the nearest 30: the scope's own range is
   * 0.75 AU (main.js RADAR_RANGE), and a busy lane's hulls 2.5 million km
   * apart fill that slice of it with a few dozen dots ahead and behind. */
  var LANE_SHOW_KM = 2e7, LANE_GATE_KM = 3e7, LANE_BINS = 10, LANE_EDGE = 0.08, LANE_MAX_SHOWN = 30;
  var LANE_REFRESH_S = 30, LANE_REFRESH_KM = 3e5;
  function laneTemplate(sys, lane) {
    if (lane._tpl !== undefined) return lane._tpl;
    var tr = sys.traffic || [];
    lane._tpl = null;
    for (var i = 0; i < tr.length; i++) if (tr[i].id === lane.template) { lane._tpl = tr[i]; break; }
    return lane._tpl;
  }
  function laneRoute(sys, lane, k) {
    var cache = sys._laneRoutes || (sys._laneRoutes = {});
    var key = lane.id + '.' + k;
    if (cache[key]) return cache[key];
    var tpl = laneTemplate(sys, lane);
    if (!tpl) return null;
    var Gx = global.Gen, CL = (Gx && Gx.SHIP_CLASSES) || {};
    var h = portHash({ id: 'lane|' + (sys.seed || '') + '|' + key });
    /* Her line's sister ship: the template's hull class half the time,
     * else a freighter or a tanker. Never a liner (no souls aboard) or a
     * waste hauler (she carries the lane's trade, not its waste). */
    var pool = ['freighter', 'freighter', 'tanker'];
    var keep = tpl.cls !== 'liner' && tpl.cls !== 'shuttle' && tpl.cls !== 'hauler' && CL[tpl.cls];
    var cls = (h % 10) < 5 && keep ? tpl.cls : pool[(h >>> 4) % pool.length];
    var cl = CL[cls] || { size: 0.1, color: '#d8c79a', label: cls };
    /* Named as the line's fleet: the template's line name, a hull word,
     * and her number in the line - unique on the lane. */
    var line = String(tpl.name || 'Lane').split(' ')[0];
    var HN = (Gx && Gx.HULL_NAMES) || ['Hauler'];
    var scale = 0.4 + ((h >>> 8) % 70) / 100;
    var cut = function (list) {
      return (list || []).map(function (m) { return { cid: m.cid, qty: Math.max(1, Math.round((m.qty || 0) * scale)) }; });
    };
    var route = {
      id: 'lane:' + key, name: line + ' ' + HN[(h >>> 18) % HN.length] + ' ' + (k + 1),
      cls: cls, className: cl.label, size: cl.size * (0.8 + ((h >>> 22) % 50) / 100), color: cl.color,
      from: tpl.from, to: tpl.to, parentId: tpl.parentId, local: false,
      cruise: tpl.cruise, layover: tpl.layover, period: tpl.period,
      t0: tpl.t0 + k * lane.headway,
      out: cut(tpl.out), back: cut(tpl.back), distance: tpl.distance,
      faction: tpl.faction, outboard: true, stream: true, lane: lane.id
    };
    cache[key] = route;
    return route;
  }
  /* Where a hull on this crossing is at fraction u, on a reference leg:
   * the arc trafficCore flies, without the parking blend (a few hundred
   * km against a gate of millions). */
  function arcPoint(leg, ps, u) {
    var e = smootherstep(u);
    var dir = V.rotateAroundAxis(leg.sh, leg.axis, leg.ang * e);
    var r = (leg.rs + (leg.rd - leg.rs) * e) * (1 + 0.055 * Math.sin(Math.PI * e));
    return { x: ps.pos.x + dir.x * r, y: ps.pos.y + dir.y * r, z: ps.pos.z + dir.z * r };
  }
  function updateLanes(sys, t, pos, force) {
    if (!sys || !sys.lanes || !sys.lanes.length || !pos) { if (sys) sys._laneShown = null; return null; }
    var L = sys._laneScan;
    if (!force && L && Math.abs(t - L.t) < LANE_REFRESH_S && V.dist(pos, L.pos) < LANE_REFRESH_KM) return sys._laneShown;
    var found = [];
    for (var li = 0; li < sys.lanes.length; li++) {
      var lane = sys.lanes[li], tpl = laneTemplate(sys, lane);
      if (!tpl || tpl.dead) continue;
      var A = sys.byId[tpl.from], B = sys.byId[tpl.to], parent = sys.byId[tpl.parentId];
      if (!A || !B || !parent) continue;
      var ps = bodyState(parent, sys, t);
      /* The whole lane, at a glance: is your distance from its parent
       * anywhere between its two ends' (with the bow and the gate)? */
      var rA = V.dist(bodyState(A, sys, t).pos, ps.pos), rB = V.dist(bodyState(B, sys, t).pos, ps.pos);
      var rMe = V.dist(pos, ps.pos);
      if (rMe < Math.min(rA, rB) - LANE_GATE_KM || rMe > Math.max(rA, rB) * 1.06 + LANE_GATE_KM) continue;
      var arcs = {};
      var P = tpl.period, cr = tpl.cruise, lay = tpl.layover;
      for (var k = 1; k <= lane.n; k++) {
        var ph = ((t - (tpl.t0 + k * lane.headway)) % P + P) % P;
        var out, u;
        if (ph < cr) { out = true; u = ph / cr; }
        else if (ph >= cr + lay && ph < 2 * cr + lay) { out = false; u = (ph - cr - lay) / cr; }
        else continue;
        if (u < LANE_EDGE || u > 1 - LANE_EDGE) continue;
        var bin = Math.min(LANE_BINS - 1, Math.floor(u * LANE_BINS));
        var ak = (out ? 'o' : 'b') + bin;
        var leg = arcs[ak];
        if (!leg) {
          var src = out ? A : B, dst = out ? B : A;
          var tDep = t - ((bin + 0.5) / LANE_BINS) * cr;
          leg = arcs[ak] = legGeometry({ id: tpl.id + '#ref' }, sys, 'ref', src, dst, parent, tDep, tDep + cr);
        }
        if (V.dist(arcPoint(leg, ps, u), pos) > LANE_GATE_KM) continue;
        var route = laneRoute(sys, lane, k);
        if (!route || route.dead || route.suppressed) continue;
        var st = trafficCore(route, sys, t);
        var d = V.dist(st.pos, pos);
        if (d < LANE_SHOW_KM) found.push({ route: route, d: d });
      }
    }
    found.sort(function (a, b) { return a.d - b.d; });
    sys._laneShown = found.slice(0, LANE_MAX_SHOWN).map(function (f) { return f.route; });
    sys._laneScan = { t: t, pos: V.clone(pos) };
    sys._traffic = null; sys._ships = null;
    return sys._laneShown;
  }

  /* The nearest traffic ship to a point, for the cockpit's contact readout.
   * Range-limited so a scan does not report a freighter four AU away as
   * "nearest contact", which is technically true and practically useless. */
  function nearestTraffic(sys, t, pos, maxRange) {
    var list = trafficAll(sys, t);
    var best = null, bestD = maxRange || Infinity;
    for (var i = 0; i < list.length; i++) {
      var d = V.dist(list[i].pos, pos);
      if (d < bestD) { bestD = d; best = list[i]; }
    }
    if (best) best.range = bestD;
    return best;
  }

  /* Is the ship inside a landing pad's envelope, arriving gently enough to
   * use it?
   *
   * This is checked against the PADS, not against the ground. The first
   * version only looked once the ship had already crossed the planet's
   * radius — that is, once it was underground — so a perfect approach to a
   * hovering stop three hundred metres over the pad did nothing at all, and
   * the only way to land was to fly into the dirt and hope. A pad catches
   * you where a pad is, which is above the surface. */
  function padCapture(ship, sys, t) {
    var pads = sys.pads || [];
    for (var i = 0; i < pads.length; i++) {
      var pad = pads[i];
      var ps = bodyState(pad, sys, t);
      var dPad = V.dist(ps.pos, ship.pos);
      /* NOT THE PAD YOU HAVE JUST LEFT. Astra, 24-09: "that bug where
       * you're re-docked immediately after the ship doesn't launch." A
       * launch hands the hull over inside this very envelope, a few m/s
       * off the deck, and a pad catches anything inside its envelope — so
       * unless the pilot was already on full thrust, the next frame put
       * them straight back in the hangar. `departed` is the same flag the
       * orbital doors use, and it expires the same way, by geometry: once
       * the hull has been outside the envelope the pad is a pad again.
       * Asking for landing clearance re-arms it at once, which is the
       * other of the two ways back in the orbital berths already honour. */
      /* "Left" means FLOWN AWAY, not a metre past the rim: the exit pad's
       * hold is itself outside the envelope, and a hull that coasts up from
       * there and sinks back has not gone anywhere. */
      if (ship.departed && ship.departed.port === pad.id) {
        var gone = Math.max(pad.dockCaptureRadius * 3, pad.radius || 0);
        if (dPad > gone) { ship.departed = null; }
        else if (!(ship.cleared && ship.cleared[pad.id])) continue;
      }
      if (dPad > pad.dockCaptureRadius) continue;
      /* Speed relative to the PAD, which is itself being carried round by
       * the world underneath it. Hovering motionless above a spinning
       * planet is not hovering over the pad. */
      var contact = V.dist(ship.vel, ps.vel);
      /* A pad no longer REFUSES a fast or gear-up approach. The old model
       * returned null on either — you never landed and got no reason why,
       * indistinguishable from a broken pad. Now you always touch down when
       * you are over the pad; how hard you hit and whether the gear was
       * down is REPORTED, and the caller (checkImpact) turns that into hull
       * damage via landingDamage. This is the FE2 model: the game lets you
       * make the mistake and charges you for it, rather than quietly
       * declining to let you make it. */
      return { pad: pad, speed: contact, gearDown: !!ship.gear };
    }
    return null;
  }

  /* ---- LANDING IN A BERTH ----------------------------------------------
   *
   * Astra: "make stations consider you docked if you are gear down, moving
   * slowly and colliding with your berth's floor." Which turns docking from
   * a capture radius into a piece of FLYING — the same thing a pad already
   * is, and for the same reason.
   *
   * So this is padCapture's twin, deliberately, down to what it does NOT
   * check. A pad no longer refuses a fast or gear-up approach: you always
   * touch down, and how hard you hit and whether the gear was down is
   * REPORTED so the caller can charge you for it. Refusing would mean
   * bouncing off your own berth with no explanation, which is the failure
   * that model was written to avoid. A clean seat is free; a smack costs
   * hull; a belly landing costs three times as much.
   *
   * IN METRES, NOT IN RADII. Every other measurement around a port scales
   * with the port, and this one must not: the thing being caught is a
   * hull, and a hull is the same size at a two-hundred-metre station and a
   * one-kilometre one. Forty metres is a hull and a half — close enough
   * that you are unambiguously in the bay, loose enough to be flyable by
   * hand without instruments made for it.
   *
   * AND DOWN, IN THE OUTLINE (2026-12-26). Astra's design: the clamps wait
   * until the ship has set down inside the highlighted area, and that holds for
   * a pilot who has interrupted the auto-dock as much as for one who flew the
   * whole way in. They used to close on any ship whose middle came within 40 m
   * of where it would stand, so nobody ever landed: of 144 approaches flown to
   * the outline every one was taken out of the air, most of them 18 to 38 m up.
   *
   * So: her lowest corner on the deck, her middle inside the green outline
   * (landingMark, with the margin it is drawn with) and near enough level to be
   * on her feet. Which way her nose points does not matter; the lift, or the
   * stand, turns her. How hard she came down and whether the gear was down
   * are still reported and charged, never refused. An autopilot is carried in
   * by the ride (beginArrival) and never comes here. */
  var DECK_TOUCH_KM = 0.0005;            // lowest corner this near the deck is on it
  var FEET_TILT = Math.cos(20 * Math.PI / 180);
  /* FROM ABOVE. A ship with no clearance has no deck to stand on there, and
   * most lifts leave their shaft open under the outline: a pilot who has just
   * launched can sink down it, 50 to 600 m, be cleared again and come back up.
   * She was taken as soon as her middle was over the deck, with the rest of her
   * still through it. So a ship whose feet, were she level, are farther under
   * it than this has not landed, unless this very step brought her down there. */
  var FEET_UNDER_KM = 0.002;
  var BERTH_CAPTURE_KM = 0.04;           // a bay with no outline: how far off its stand, sideways
  var DECK_NEAR_KM = 0.3;                // round the outline: where her feet are held up by the deck

  /* HOW SHE STANDS TO THE OUTLINE she is cleared for: null when there is none.
   * Everything the clamps go by, for them and for whoever shows it to a pilot.
   * Km, in the deck's own frame: `along` the way the outline points, `side`
   * square to that, `up` her middle over the deck, `low` her lowest corner.
   *   inside   her middle is in the outline       level   she is on her feet
   *   down     her lowest corner is on the deck   takes   the clamps close
   *   under    her feet are below it
   *   why      what they are waiting for: 'high', 'under', 'outside', 'tilt'
   * `drop` is from her middle to that corner and `rest` the same if she were
   * level. */
  function clampState(ship, port, sys, t, pos) {
    var mark = landingMark(ship, port), basis = mark ? portBasis(port, sys, t) : null;
    if (!basis) return null;
    var Gen = global.Gen, g = Gen.bayGeometry(port), r = port.radius || 1, D = mark.deck, hull = railHull(ship, port);
    var d = V.sub(pos || ship.pos, basis.entrance.pos), c = Math.cos(mark.a), n = Math.sin(mark.a);
    var e = V.dot(d, basis.east) - D.x * r, o = V.dot(d, basis.north) - D.y * r, up = V.dot(d, basis.up) - D.z * r;
    var rest = ((g && g.standoff) || 0) * r + (hull.rise || 0), lean = V.dot(ship.up, basis.up);
    var drop = rest + Math.abs(V.dot(ship.fwd, basis.up)) * hull.l / 2 + Math.abs(V.dot(ship.right, basis.up)) * hull.w / 2;
    var q = { port: port.id, mark: mark, along: c * e + n * o, side: n * e - c * o, up: up, drop: drop, rest: rest, low: up - drop };
    q.inside = Math.abs(q.along) <= mark.l / 2 + mark.margin && Math.abs(q.side) <= mark.w / 2 + mark.margin;
    q.level = lean >= FEET_TILT;
    q.under = up < rest - FEET_UNDER_KM;
    q.down = !q.under && q.low <= DECK_TOUCH_KM;
    q.takes = q.down && q.inside && q.level;
    q.why = q.takes ? null : q.under ? 'under' : !q.inside ? 'outside' : !q.level ? 'tilt' : 'high';
    return q;
  }
  /* The same, for a step: a ship fast enough to go from over the deck to under
   * it in one is down where she crossed it. */
  function clampStep(ship, port, sys, t, from, fromT) {
    var q = clampState(ship, port, sys, t);
    if (!q || !(q.under || q.down) || !from || typeof fromT !== 'number') return q;
    var was = clampState(ship, port, sys, fromT, from);
    if (!was) return q;
    /* Coming up out of it is not coming down on it, whatever is left to go. */
    if (q.down && q.up - was.up > 1e-4 * (t - fromT)) { q.down = q.takes = false; q.why = q.low < 0 ? 'under' : 'high'; }
    if (!q.under || was.under) return q;
    var k = Math.min(1, Math.max(0, (was.up - q.rest) / (was.up - q.up)));
    q.along = was.along + (q.along - was.along) * k; q.side = was.side + (q.side - was.side) * k;
    q.inside = Math.abs(q.along) <= q.mark.l / 2 + q.mark.margin && Math.abs(q.side) <= q.mark.w / 2 + q.mark.margin;
    q.through = q.down = true;
    q.takes = q.inside && q.level;
    q.why = q.takes ? null : !q.inside ? 'outside' : 'tilt';
    return q;
  }

  function berthCapture(ship, sys, t, from, fromT) {
    var ports = sys.ports || [];
    for (var i = 0; i < ports.length; i++) {
      var p = ports[i];
      if (!p || p.surface || !p.docking) continue;
      var r = p.radius || 1;
      /* Cheap reject on the station before asking it anything expensive. */
      if (V.dist(bodyPosition(p, sys, t), ship.pos) > r * 2) continue;
      /* CLEARED, OR THE CLAMPS DO NOT CLOSE.
       *
       * Astra: "create a subsystem to ensure you aren't docked again unless
       * you leave and then come back or re-request landing permission."
       * There already is one. Clearance is granted on approach and SPENT
       * the moment you arrive, so a ship that has just launched holds none
       * — and the catch simply does not fire. Come back and the ten
       * kilometre sweep grants you another, or hail and ask; both re-arm
       * it, which is exactly the two ways out she described.
       *
       * It reads `ship.cleared` rather than calling Combat.isCleared
       * because that wants the whole game object and this has a ship. It is
       * the same flag, in the same place, keyed the same way.
       *
       * This does make an orbital berth a HARD gate where the soft one
       * fines you — but only for the three cases that were already being
       * refused out loud: wanted here, hostile, or full. A pilot who is
       * none of those is cleared automatically before they are within four
       * kilometres of the thing. */
      if (!(ship.cleared && ship.cleared[p.id])) continue;
      /* THE OUTLINE'S BAY, where there is one. For a while any berth that
       * fitted her would do, because putting a hull down perfectly in the bay
       * next door did nothing and said nothing. The outline says which bay
       * now, its doors are the ones that open, and a ship set down anywhere
       * else is told so (deckRest). */
      var q = clampStep(ship, p, sys, t, from, fromT), berth = -1, vel = null;
      if (q) {
        if (!q.takes) continue;
        berth = q.mark.at; vel = portBasis(p, sys, t).entrance.vel;
      } else {
        var hit = bareBerth(ship, p, sys, t);
        if (!hit) continue;
        berth = hit.berth; vel = hit.vel;
      }
      /* Speed relative to the STATION, which is itself in orbit at some
       * kilometres a second. Holding still against the stars a few metres
       * off a berth is not holding still against the berth. */
      return { port: p, berth: berth, speed: V.dist(ship.vel, vel),
               gearDown: !!ship.gear };
    }
    return null;
  }
  /* A dock with no modelled bay has no outline to land on: the nearest berth
   * that fits her, once she is down at the height she would stand at. */
  function bareBerth(ship, p, sys, t) {
    var Gen2 = global.Gen;
    var count = Math.max(1, (Gen2 && Gen2.bayGeometry) ? Gen2.bayGeometry(p).berths : 1);
    var boxes = berthBoxes(p), need = hullBox(ship), stands = standLiftKm(ship, p), best = null, bd = BERTH_CAPTURE_KM;
    for (var bi = 0; bi < count; bi++) {
      if (boxes && boxes[bi] && !boxFits(need, boxes[bi])) continue;
      var cand = berthState(p, sys, t, bi);
      if (!cand) continue;
      var d = V.sub(ship.pos, V.addScaled(cand.pos, cand.basis.up, stands)), h = V.dot(d, cand.basis.up);
      if (Math.abs(h) > BERTH_CAPTURE_KM || h > DECK_TOUCH_KM) continue;
      var off = V.len(V.addScaled(d, cand.basis.up, -h));
      if (off > bd) continue;
      bd = off; best = { berth: bi, vel: cand.vel };
    }
    return best;
  }

  /* HER FEET ARE HELD UP BY THE DECK (2026-12-26). The clamps used to have her
   * before anything asked what she was standing on. Now they wait, and the
   * station's walls are felt by her middle and by four lines half her width
   * out from it: come straight down beside the outline, she sank until her
   * middle met the plate, up to 36 m of a Carrier into the deck, and coming
   * down at a slant she was stopped that far over it.
   *
   * So round the outline she is stood on what is under her: the outline's own
   * deck where she is inside it (a lift's car is not in the station's walls),
   * the floor under her middle where she is not (deckBeside). Held in the deck's
   * own motion, since it goes round with the orbit at up to 4 m/s, and what
   * way she had along it scrubbed off. Returns { port, speed } the first time
   * she comes down on it, like a wall; and leaves why the clamps are still
   * open on `ship.deckRest`, for main.js to tell the pilot. */
  /* What is under her middle beside the outline, as how far she has to be
   * raised to stand on it, or null: the station's plates, the floors laid in
   * its rooms (most bays' decks are one of those, and the walls leave them
   * out) and a yard's own stand. Only one her feet have just come down
   * through. A plate further up her is a ledge she has moved against, and she
   * is not lifted on to that. */
  function deckBeside(ship, p, sys, t, q, basis, from, fromT) {
    var R = global.Render, r = p.radius || 1, D = q.mark.deck, best = null, tops = [];
    if (!R || !R.portModelFor || !R.portSegmentHit) return null;
    var role = R.portModelFor(p), rel = V.sub(ship.pos, basis.entrance.pos);
    var x = V.dot(rel, basis.east) / r, y = V.dot(rel, basis.north) / r, z = V.dot(rel, basis.up) / r;
    var was = from && typeof fromT === 'number' ? clampState(ship, p, sys, fromT, from) : null;
    var most = 0.002 + (was ? Math.max(0, was.low - q.low) : 0);
    var hit = R.portSegmentHit(role, [x, y, z], [x, y, z - (q.drop + DECK_TOUCH_KM) / r], stationDoorState(p, sys, t, ship, ship.cleared[p.id]));
    if (hit && hit.normal[2] > 0.7) tops.push(z - hit.t * (q.drop + DECK_TOUCH_KM) / r);
    if (R.floorsAt) tops = tops.concat(R.floorsAt(role, D, (DECK_NEAR_KM + q.mark.l / 2) / r, x, y));
    var dress = R.berthDressing ? R.berthDressing(role, q.mark.at, r) : null, S = dress && dress.stand;
    if (S && !q.mark.lift && Math.abs((x - S.o[0]) * S.f[0] + (y - S.o[1]) * S.f[1]) < S.a && Math.abs((x - S.o[0]) * S.r[0] + (y - S.o[1]) * S.r[1]) < S.b) tops.push(S.o[2]);
    for (var i = 0; i < tops.length; i++) {
      var lift = (tops[i] - z) * r + q.drop;
      if (lift >= -DECK_TOUCH_KM && lift <= most && (best === null || lift > best)) best = lift;
    }
    return best;
  }
  function deckRest(ship, sys, t, from, fromT) {
    var ports = sys.ports || [], dt = typeof fromT === 'number' ? t - fromT : 0;
    for (var i = 0; i < ports.length; i++) {
      var p = ports[i];
      if (!p || p.surface || !p.docking || !(ship.cleared && ship.cleared[p.id])) continue;
      if (V.dist(bodyPosition(p, sys, t), ship.pos) > (p.radius || 1) * 2) continue;
      var q = clampStep(ship, p, sys, t, from, fromT);
      if (!q || Math.hypot(q.along, q.side) > DECK_NEAR_KM + q.mark.l / 2) continue;
      var floor = null, basis = portBasis(p, sys, t);
      if (q.inside && q.down) floor = q.through ? -q.up + q.drop : -q.low;
      else if (!q.inside && Math.abs(q.up) < DECK_NEAR_KM) floor = deckBeside(ship, p, sys, t, q, basis, from, fromT);
      if (floor === null) continue;
      if (floor > 0) ship.pos = V.addScaled(ship.pos, basis.up, floor);
      /* How this bit of the deck is moving. */
      var H = 0.5, b1 = portBasis(p, sys, t + H), b0 = portBasis(p, sys, t - H), x = V.sub(ship.pos, basis.entrance.pos);
      var on = function (b) {
        return V.addScaled(V.addScaled(V.addScaled(b.entrance.pos, b.east, V.dot(x, basis.east)), b.north, V.dot(x, basis.north)), b.up, V.dot(x, basis.up));
      };
      var deck = V.scale(V.sub(on(b1), on(b0)), 1 / (2 * H)), v = V.sub(ship.vel, deck), into = -V.dot(v, basis.up);
      var speed = into > 0 ? V.len(v) : 0;
      if (into > 0) v = V.addScaled(v, basis.up, into);
      if (into > -5e-5) v = V.scale(v, Math.exp(-Math.max(0, dt) * 2));      // her feet drag
      ship.vel = V.add(deck, v);
      ship.deckRest = { port: p.id, t: t, why: q.why === 'high' || q.why === 'under' ? 'outside' : q.why };
      return { port: p, speed: speed, deck: true };
    }
    return null;
  }

  /* ---- AND THE REST OF THE STATION IS SOLID ------------------------------
   *
   * "No collision detection enabled on the interiors or exteriors of
   * stations", and her call on it: solid hull, open door. Sim.stationSolidAt
   * answers wall / doorway / room / open space off the voxel grid, so this
   * is only the response.
   *
   * WHICH IS A STOP, NOT A CRASH. A station is a structure you are flying
   * INSIDE; clipping a doorframe on the way into a bay should cost you paint
   * and momentum, not the ship. So the hull takes landingDamage on the speed
   * it arrived at — the same curve a pad charges, so a gentle graze is free
   * and a fast one is not — and the ship is pushed back out of the wall with
   * its inbound motion killed.
   *
   * PUSHED OUT ALONG THE WAY OUT, found by asking the grid. A voxel has no
   * surface normal, but the directions that are NOT wall point away from
   * one, and their sum is a good enough normal for a hull that should not
   * have been there in the first place. Sampling a cell out rather than a
   * neighbour cell matters: at a big station a cell is forty metres, and
   * nudging by less than that leaves the hull still inside the wall and
   * colliding again on the next frame, which reads as being stuck. */
  var WALL_PUSH_CELLS = 1.35;

  function stationEscape(port, pos, sys, t) {
    var R = global.Render;
    var sol = stationSolidity(port);
    var basis = portBasis(port, sys, t);
    if (!sol || !basis || !R) return null;
    var r = port.radius || 1;
    var rel = V.sub(pos, basis.entrance.pos);
    var lx = V.dot(rel, basis.east) / r,
        ly = V.dot(rel, basis.north) / r,
        lz = V.dot(rel, basis.up) / r;
    var cell = [1 / sol.inv[0], 1 / sol.inv[1], 1 / sol.inv[2]];
    var dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    /* REACH FURTHER UNTIL SOMETHING IS NOT WALL. One cell out finds the
     * face you clipped; deep inside a thick structure — which is where a
     * hull ends up if it was put there rather than flown there — every
     * neighbour is wall too, and giving up leaves the ship buried and
     * colliding again on every frame forever. A cylinder's end cap is
     * exactly that thick. */
    for (var reach = WALL_PUSH_CELLS; reach <= 12; reach *= 2) {
      var n = { x: 0, y: 0, z: 0 }, found = 0;
      for (var i = 0; i < dirs.length; i++) {
        var d = dirs[i];
        var at = R.solidityAt(sol, lx + d[0] * cell[0] * reach,
                                   ly + d[1] * cell[1] * reach,
                                   lz + d[2] * cell[2] * reach);
        if (at === R.SOLID_WALL) continue;
        found++;
        /* Model axes onto world: x is east, y is north, z is up. */
        n = V.add(n, V.scale(basis.east, d[0]));
        n = V.add(n, V.scale(basis.north, d[1]));
        n = V.add(n, V.scale(basis.up, d[2]));
      }
      if (found && V.len(n) > 1e-9) {
        return { normal: V.norm(n),
                 step: Math.max(cell[0], cell[1], cell[2]) * reach * r * 1.1 };
      }
    }
    return null;                       // nowhere in this model is not wall
  }

  /* Did the hull just put itself through a station wall? Returns the port
   * it hit, having moved the ship out of it, or null. */
  /* ---- the airlock ------------------------------------------------------
   *
   * ASTRA'S DESIGN, AND THE ART SPECIFIES IT. Every berth in these models
   * carries an `extras` entry like
   *
   *     airlock: { outerGate: "slidingDoors", innerGate: "InnerGate",
   *                controlsLockedUntil: "outerGateOpen",
   *                outerCyclesOnlyWhenOccupied: true }
   *
   * so a compartment is not a hole in a wall, it is a chamber with a door
   * at each end. This is the state of those doors, and it is deliberately
   * the ONE place that answers: the renderer draws what it says, the
   * collision test makes solid what it says, and the two therefore cannot
   * disagree about whether you can fly through something you can see
   * through.
   *
   * THE INTERLOCK IS MUTUAL EXCLUSION, which is what a blast door is for
   * and is stricter than the single `controlsLockedUntil` field spells out.
   * Both ends open at once is not an airlock, it is a corridor: the outer
   * doors cannot begin to open while the inner gate is off its seat, and
   * the inner gate cannot begin to open while the outer doors are off
   * theirs. That one rule is what makes "cycle the lock" a thing you do
   * rather than a thing that happens.
   *
   * Advanced on read, off sim time, the way the surface ports' doorPhase
   * already is — no new update hook, and a port nobody is near costs
   * nothing because nobody asks. */
  var AIRLOCK_SECONDS = 2.5;        // end to end, either gate
  var GATE_SEATED = 0.02;           // closed enough to let the other one move

  function airlockState(port, berth, t, wantOuter, wantInner, across) {
    if (!port) return { outer: 0, inner: 0 };
    var all = port._air || (port._air = {});
    var k = String(berth);
    var st = all[k];
    if (!st) { st = all[k] = { outer: 0, inner: 0, t: t }; }

    /* A CLOCK THAT CAN GO BACKWARDS is a career reload, not a paradox —
     * same guard the clearance sweep keeps for the same reason. */
    var dt = t - st.t;
    if (!(dt >= 0)) dt = 0;
    if (dt > 5) dt = 5;
    st.t = t;
    var step = dt / AIRLOCK_SECONDS;

    /* The interlock, applied to the TARGETS rather than to the motion, so a
     * gate that is already moving is never frozen half-open. */
    var oTarget = wantOuter ? 1 : 0, iTarget = wantInner ? 1 : 0;
    /* FROM REST, THE OUTER GOES FIRST. Testing only "is the other one off
     * its seat" is not an interlock: with both gates shut and both asked
     * for, both pass that test on the same frame and the chamber opens at
     * each end at once. Measured, that is exactly what happened — twenty of
     * forty steps with both ends open. Something has to break the tie, and
     * outer-first is the honest one: you arrive from outside. */
    if (oTarget > 0 && iTarget > 0) iTarget = 0;
    if (oTarget > 0 && st.inner > GATE_SEATED) oTarget = 0;
    if (iTarget > 0 && st.outer > GATE_SEATED) iTarget = 0;
    /* BUT NOT ON HER (2026-12-25, doorsAcross). A hull longer than the lock
     * stands in both gates at once, and neither shuts while she does. */
    if (across && across.outer) oTarget = 1;
    if (across && across.inner) iTarget = 1;

    if (st.outer < oTarget) st.outer = Math.min(oTarget, st.outer + step);
    else if (st.outer > oTarget) st.outer = Math.max(oTarget, st.outer - step);
    if (st.inner < iTarget) st.inner = Math.min(iTarget, st.inner + step);
    else if (st.inner > iTarget) st.inner = Math.max(iTarget, st.inner - step);
    return st;
  }

  /* The same two gates, set to where the rail has them (its pose's `gates`),
   * so that whoever asks next - the pad waiting for her doors, or the pilot
   * the rail has just let go of - goes on from the doors she can see. They
   * used to start again from shut, and a transfer to the pad waited 2.5 s
   * more in front of doors that were drawn open. */
  function airlockFrom(port, berth, t, outer, inner) {
    if (!port) return;
    var all = port._air || (port._air = {});
    all[String(berth)] = { outer: Math.max(0, Math.min(1, outer)), inner: Math.max(0, Math.min(1, inner)), t: t };
  }

  /* What the doors of THIS port are doing, in the shape the renderer and
   * the collision test both take. Null for a port with no berth in play,
   * which is every station you are not at. */
  function stationDoorState(port, sys, t, ship, cleared) {
    if (!port || port.surface) return null;
    var Gen2 = global.Gen;
    if (!Gen2 || !Gen2.berthApertures) return null;
    var s = ship;
    var berth = null, arriving = false, leaving = false;

    if (s && s.arrival && s.arrival.port === port.id) {
      /* Through a heavy bay, the doors that open are the heavy bay's. */
      berth = (typeof s.arrival.entry === 'number') ? s.arrival.entry : s.arrival.berth;
      arriving = true;
    } else if (s && s.docked === port.id) {
      /* THE BERTH SHE IS IN (2026-11-03). This read `s.dockBerth`, which
       * nothing has ever set, so a ship docked anywhere ran berth 0's
       * airlock: berth 0's inner gate opened for her, hers stayed shut, and
       * on undock her own doors started from cold. */
      berth = (s.dockOffset && typeof s.dockOffset.berth === 'number') ? s.dockOffset.berth
            : (typeof s.dockBerth === 'number') ? s.dockBerth : 0;
    } else if (s && s.departed && s.departed.port === port.id &&
               insideStation(s.pos, sys, t) === port) {
      /* On the way out, and still in the passage. See undockShip: this is
       * the half of "business at this berth" that is not arriving, and the
       * position test is what makes it expire on its own. */
      berth = s.departed.berth || 0; leaving = true;
    } else if (cleared) {
      /* THE DOORS OF THE BAY SHE IS CLEARED FOR (2026-12-24). A clearance is
       * a yes, not a number, and a yes ran berth 0's airlock: at a ring that
       * is a small bay on the rim with no doors of its own, so a pilot coming
       * in by hand found the heavy bay's shut over the mark. */
      var mk = (typeof cleared === 'number' || !s || !s.pos) ? null : landingMark(s, port);
      berth = (typeof cleared === 'number') ? cleared : mk ? mk.at : 0;
    }
    if (berth === null) return null;

    /* THE OUTER DOORS ANSWER TO THE APPROACH, the inner to being parked.
     * `outerCyclesOnlyWhenOccupied` in the art is why the second clause is
     * about this ship rather than about the station: a berth with nobody in
     * it and nobody coming keeps its doors shut. */
    var wantOuter = arriving || leaving || (s && s.docked !== port.id && !!cleared);
    var wantInner = !!(s && s.docked === port.id);
    var st = airlockState(port, berth, t, wantOuter, wantInner, doorsAcross(port, berth, s, sys, t));
    var ap = Gen2.berthApertures(port, berth);
    return { open: st.outer, inner: st.inner, berth: berth,
             berthMid: ap && ap.mid };
  }

  /* HOW FAR BACK OFF A SURFACE A STOPPED HULL IS PLACED, as a fraction of
   * the step that hit it, plus an absolute floor. Purely so the next frame
   * does not start exactly on the face and re-collide against the same
   * triangle forever, which reads as being stuck. */
  /* The nearest hit of the hull's cross-section: the centreline plus four
   * segments offset by `rad` square to the direction of travel. `rad` is in
   * the same normalised units as the points. Returns the same shape
   * portSegmentHit does, so the caller resolves against it unchanged. `feet`:
   * a floor is felt by her feet (deckRest), not by a line half her width down,
   * which stopped a ship coming in at a slant metres over it. How far down
   * they are, and 0 for a hull with no deck to stand on. */
  function bundleHit(R, role, a, b, rad, doors, feet) {
    var best = R.portSegmentHit(role, a, b, doors);
    if (!(rad > 0)) return best;
    var dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    var L = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (!(L > 1e-12)) return best;
    dx /= L; dy /= L; dz /= L;
    /* Any vector not parallel to the travel, made perpendicular. */
    var ux = 0, uy = 0, uz = 1;
    if (Math.abs(dz) > 0.9) { ux = 1; uy = 0; uz = 0; }
    var d1 = ux * dx + uy * dy + uz * dz;
    ux -= dx * d1; uy -= dy * d1; uz -= dz * d1;
    var ul = Math.sqrt(ux * ux + uy * uy + uz * uz) || 1;
    ux /= ul; uy /= ul; uz /= ul;
    var vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
    var offs = [[ux, uy, uz], [-ux, -uy, -uz], [vx, vy, vz], [-vx, -vy, -vz]];
    for (var i = 0; i < offs.length; i++) {
      var o = offs[i];
      var h = R.portSegmentHit(role,
        [a[0] + o[0] * rad, a[1] + o[1] * rad, a[2] + o[2] * rad],
        [b[0] + o[0] * rad, b[1] + o[1] * rad, b[2] + o[2] * rad], doors);
      if (h && feet && h.normal[2] > 0.7 && -o[2] * rad > feet) continue;
      if (h && (!best || h.t < best.t)) best = h;
    }
    return best;
  }

  /* Is this point walled in on every side within a hull's length, and if so
   * which way is out? Returns [nx, ny, nz, dist] in the model's own frame,
   * or null when any direction is clear — the test that keeps this from
   * firing on a ship flying past a station in open space, which is exactly
   * what the voxel grid's escape could not do once a cell grew to 300 m.
   * The way out is the direction with the most room, and the distance is
   * far enough to clear the surface it found. */
  function triangleEscape(R, role, at, r, ship) {
    if (!R.hullSpan || !ship || !ship.cls || !(r > 0)) return null;
    var sp = R.hullSpan(ship.cls);
    if (!sp) return null;
    /* A hull's longest dimension, in the model's normalised units. */
    var step = Math.max(sp.w, sp.h, sp.l) / r;
    if (!(step > 0)) return null;
    var dirs = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
    var ranked = [];
    for (var i = 0; i < dirs.length; i++) {
      var d = dirs[i];
      var to = [at[0] + d[0] * step, at[1] + d[1] * step, at[2] + d[2] * step];
      var h = R.portSegmentHit(role, at, to);
      /* One clear direction and the hull is not buried — it is beside the
       * station, not inside it. */
      if (!h) return null;
      ranked.push({ d: d, t: h.t });
    }
    /* ROOMIEST FIRST, BUT NOT ROOMIEST ONLY. Taking the single best axis and
     * accepting wherever it landed left a hull in cradle-l still boxed in:
     * the most room in one direction is not the same as a way out. So the
     * candidates are tried in order and the first that actually reaches
     * open air wins. */
    ranked.sort(function (a, b) { return b.t - a.t; });
    var best = null, bestT = -1;
    for (var r2 = 0; r2 < ranked.length; r2++) {
      var cd = ranked[r2].d, dist = step * (ranked[r2].t + 1.0);
      var landed = [at[0] + cd[0] * dist, at[1] + cd[1] * dist, at[2] + cd[2] * dist];
      var stuck = 0;
      for (var q = 0; q < dirs.length; q++) {
        var dq = dirs[q];
        if (R.portSegmentHit(role, landed,
              [landed[0] + dq[0] * step, landed[1] + dq[1] * step,
               landed[2] + dq[2] * step])) stuck++;
      }
      if (stuck < dirs.length) { best = cd; bestT = ranked[r2].t; break; }
    }
    /* Nowhere is clear within a hull's length — take the roomiest and let
     * the next frame try again from somewhere slightly better. */
    if (!best) { best = ranked[0].d; bestT = ranked[0].t; }
    /* Out along the roomiest axis, far enough to be past what it found —
     * and then a hull's length again on top, because "just past the
     * surface" leaves the nose of a 25 m ship still inside it. The margin
     * was a quarter of a hull and cradle-l could stay stuck through it. */
    return [best[0], best[1], best[2], step * (bestT + 1.0)];
  }

  var WALL_BACKOFF_KM = 0.002;          // 2 m
  /* And a metre of daylight off the face itself, so the next step does not
   * begin coplanar with the plate it just stopped against. */
  var WALL_SKIN_KM = 0.001;             // 1 m
  /* How much of the motion ALONG a surface survives a real impact. A fifth
   * — enough that a hull still settles rather than freezing mid-air, little
   * enough that hitting a station reads as hitting a station. */
  var WALL_SLIDE_KEEP = 0.2;

  /* ---- OTHER SHIPS ARE SOLID (2026-10-31) ---------------------------------
   * Astra: "collision detection with ships and station walls". The step's
   * path RELATIVE TO HER — where she was at the start of it taken off
   * where you were, so two ships coasting together at 55 km/s are two
   * ships sitting still — against her drawn hull (Render.hullSegmentHit),
   * as a bundle at your own half-width. Resolved as checkStationImpact
   * resolves a wall: back down the path, a metre off her plate, the motion
   * into her killed, and above LAND_SAFE_SPEED most of the rest too.
   *
   * Only for a real step of a second or less: at high warp a hull's step
   * is kilometres, the traffic list would be re-evaluated every substep,
   * and nobody is flying close enough to anyone to hit them. `skip` is
   * a ship you are deliberately joined to (her tube). */
  var HULL_STEP_MAX_S = 1;
  function checkHullImpact(ship, sys, t, from, fromT, skip) {
    var R = global.Render;
    if (!R || !R.hullSegmentHit || !from || fromT === undefined || !(t - fromT > 0) || t - fromT > HULL_STEP_MAX_S) return null;
    var dt = t - fromT, list = shipsAll(sys, t);
    var myL = R.hullLength ? R.hullLength(ship) : 0.03;
    var rad = myL * 0.12;
    var reach = V.dist(from, ship.pos) + myL;
    var tether = ship.tether && (ship.tether.key || ship.tether.name);
    for (var i = 0; i < list.length; i++) {
      var o = list[i];
      if (!o || o.dead || !o.pos || !o.fwd || o.phase === 'jump') continue;
      var size = o.size || 0.03;
      if (V.dist(o.pos, ship.pos) > size + reach) continue;
      if (skip && (o === skip || o.spec === skip)) continue;
      if (tether && ((o.route && o.route.id === tether) || o.name === tether || (o.spec && o.spec.id === tether))) continue;
      /* The ship on your arms is meant to be touching you. */
      if (ship.arms && ship.arms.held && ship.arms.held.spec && o.spec === ship.arms.held.spec) continue;
      /* Where she was when the step began: a live ship by her own
       * velocity (she is integrated with it), a rail ship off her rail —
       * a rail's `vel` does not even agree with how she moves. */
      var prev = null;
      if (o.route && !o.spec && typeof trafficState === 'function') {
        try { prev = trafficState(o.route, sys, fromT).pos; } catch (e) { prev = null; }
      }
      if (!prev) prev = V.addScaled(o.pos, o.vel || V.zero(), -dt);
      var a = V.add(from, V.sub(o.pos, prev));
      var hit = R.hullSegmentHit(o, a, ship.pos, rad);
      if (!hit) continue;
      var seg = V.sub(ship.pos, a), segLen = V.len(seg);
      var back = segLen > 1e-9 ? Math.min(1, WALL_BACKOFF_KM / segLen + 1e-4) : 0;
      ship.pos = V.addScaled(V.addScaled(a, seg, Math.max(0, hit.t - back)), hit.normal, WALL_SKIN_KM);
      var ov = segLen >= 0 && dt > 0 ? V.scale(V.sub(o.pos, prev), 1 / dt) : (o.vel || V.zero());
      var rel = V.sub(ship.vel, ov), into = -V.dot(rel, hit.normal), relLen = V.len(rel);
      if (into < 0) into = 0;
      ship.vel = V.addScaled(ship.vel, hit.normal, into);
      var bite = into;
      if (relLen > LAND_SAFE_SPEED) {
        ship.vel = V.add(ov, V.scale(V.sub(ship.vel, ov), WALL_SLIDE_KEEP));
        bite = relLen;
      }
      return { port: null, ship: o, speed: bite };
    }
    return null;
  }

  function checkStationImpact(ship, sys, t, from, fromT) {
    var R = global.Render;
    if (!R || !R.SOLID_WALL) return null;
    var ports = sys.ports || [];
    for (var i = 0; i < ports.length; i++) {
      var p = ports[i];
      if (!p || p.surface || !p.docking) continue;
      var r = p.radius || 1;
      if (V.dist(bodyPosition(p, sys, t), ship.pos) > r * 2) continue;

      /* ---- THE PATH, AGAINST THE ART ----------------------------------
       *
       * This used to be a point test against the voxel grid, and it was a
       * fair one while a cell was about the size of a hull. At
       * STATION_SCALE 3.5 a cell is 88-466 m against a 25 m ship, so the
       * grid cannot represent a wall at all and collision quietly stopped
       * working — which is exactly what Astra reported after the stations
       * grew. Render.portSegmentHit asks the triangles instead: no
       * resolution to outgrow, no watertightness required (these meshes
       * have four times as many unshared edges as shared ones), and it
       * tests the whole STEP rather than its endpoint, so a fast hull
       * cannot tunnel through a plate between two frames.
       *
       * The grid is still right for enclosure — "am I in a room" — which
       * is what stationSolidAt keeps answering. It was only ever wrong as
       * a surface. */
      var basis = portBasis(p, sys, t);
      var role = R.portModelFor ? R.portModelFor(p) : null;
      if (basis && role && R.portSegmentHit) {
        var toModel = function (b, w) {
          var rel = V.sub(w, b.entrance.pos);
          return [V.dot(rel, b.east) / r,
                  V.dot(rel, b.north) / r,
                  V.dot(rel, b.up) / r];
        };
        /* EACH END IN THE FRAME IT WAS MEASURED IN, and this is the whole
         * difference between a collision check and noise.
         *
         * A station's frame is not still: it rides an orbit at tens of
         * kilometres a second and spins on top of that. Measured here, one
         * 0.05 s step moves the frame 1521 m. Converting the START of the
         * step with the frame as it stands at the END therefore produced a
         * model-space segment a kilometre and a half long, pointing down
         * the orbit — a path the ship never flew, sweeping through whatever
         * geometry happened to lie along it. Real crossings were missed and
         * imaginary ones were available; collision read as simply absent,
         * which is what Astra kept reporting.
         *
         * Converting each end with its own basis gives the hull's path
         * RELATIVE TO THE STATION, which is the only frame in which "did I
         * hit that wall" is a meaningful question — and it keeps the spin
         * honestly, so a ring turning into a stationary ship still hits it. */
        var fb = (fromT === undefined || fromT === t)
          ? basis : (portBasis(p, sys, fromT) || basis);
        var b0 = from ? toModel(fb, from) : null;

        /* ---- THE HULL HAS A WIDTH, AND THAT IS NOT A REFINEMENT ---------
         *
         * A single segment tests where the ship's CENTRE went, and a
         * station is not a solid block — it is an open FRAME. The models
         * are watertight (welded by position, spine, ring and cradle have
         * no boundary edges at all), but watertight is not the same as
         * gapless: each girder is a closed solid with hundreds of metres of
         * daylight around it. Measured on spine-l, a 600 m line five metres
         * to the side of a face crosses the entire station without touching
         * anything. A point-sized ship threads between the members.
         *
         * Some of that is architecture and should stay flyable. What should
         * not is a 25 m hull fitting through a 10 m gap, which a point test
         * happily allows.
         *
         * So the ship stops being a point. A bundle of parallel segments —
         * the centreline plus four at the hull's own half-width, square to
         * the direction of travel — is the hull's cross-section, near
         * enough. A 25 m ship then cannot fit through a 10 m gap, which is
         * the correct answer whatever the mesh does, and the nearest hit of
         * the five is the one that stops it.
         *
         * Five queries rather than one, at about two microseconds each, and
         * only for a ship already within two radii of a station. */
        /* WHERE THE DOORS ARE THIS INSTANT, so a shut blast door stops the
         * hull and an open one does not. Same call the renderer makes. */
        var doorNow = stationDoorState(p, sys, t, ship,
                                       ship.cleared && ship.cleared[p.id]);
        var hb = (R.hullSpan && ship.cls) ? R.hullSpan(ship.cls) : null;
        var rad = hb ? Math.max(hb.w, hb.h) * 0.5 / r : 0;
        var worst = 0, touched = false;
        var over = ship.cleared && ship.cleared[p.id] ? clampState(ship, p, sys, t) : null;
        var feet = over && over.level && Math.hypot(over.along, over.side) <= DECK_NEAR_KM + over.mark.l / 2 ? (over.drop - 0.002) / r : 0;
        /* RESOLVED UNTIL IT IS RESOLVED, not once.
         *
         * One pass is enough for a hull meeting one plate square on, and
         * that is the rare case. A station is a box of plates: kill the
         * motion into the first face and the hull slides along it straight
         * into the next one, in the same step. Resolving once and moving on
         * let it work its way between two surfaces and out the far side —
         * measured at 29 of 50 head-on shots ending up THROUGH the face
         * they were aimed at, while collisions were firing the whole time.
         * That is the shape of Astra's report: it hits something, and then
         * it keeps going.
         *
         * Four passes, because that is a corner in three dimensions plus
         * one, and a hull that still has somewhere to go after four has
         * found a crack rather than a wall. */
        /* OUTSIDE THE LOOP because the buried check below needs it even when
         * there is no previous position to sweep from — a caller with no
         * `from` (the chart's ghosts, a direct checkImpact) gets no path
         * test at all, and `b1` declared inside the loop would be undefined
         * for it. */
        var b1 = toModel(basis, ship.pos);
        for (var pass = 0; b0 && pass < 4; pass++) {
          b1 = toModel(basis, ship.pos);
          var sweep = bundleHit(R, role, b0, b1, rad, doorNow, feet);
          if (!sweep) break;
          touched = true;

          /* Back down the way we came — the start of the segment is a place
           * we know was clear — and then OFF the face along its own normal.
           * The retreat alone leaves the hull sitting exactly on the plate,
           * where the next step begins coplanar with it and the crossing
           * test cannot see the surface it is already touching. A metre of
           * daylight is what stops that.
           *
           * ALONG THE PATH THE HIT WAS FOUND ON, which is the one she flew
           * past the station (2026-12-27). It was taken as a share of the
           * step through space, and in a step the station itself goes 600 m:
           * a hull drifting into a wall at 5 m/s was set down where the
           * station had been, up to 610 m off at sixty frames a second and
           * three kilometres at twelve (test/walltouch.test.js). */
          var segLen = Math.hypot(b1[0] - b0[0], b1[1] - b0[1], b1[2] - b0[2]) * r;
          var back = segLen > 1e-9
            ? Math.min(1, (WALL_BACKOFF_KM / segLen) + 1e-4) : 0;
          var u = Math.max(0, sweep.t - back);

          /* The face normal, turned from model axes back into the world. */
          var nrm = V.norm(V.add(V.add(
            V.scale(basis.east,  sweep.normal[0]),
            V.scale(basis.north, sweep.normal[1])),
            V.scale(basis.up,    sweep.normal[2])));

          var met = [b0[0] + (b1[0] - b0[0]) * u, b0[1] + (b1[1] - b0[1]) * u, b0[2] + (b1[2] - b0[2]) * u];
          ship.pos = V.addScaled(V.addScaled(V.addScaled(V.addScaled(basis.entrance.pos, basis.east, met[0] * r),
                                                         basis.north, met[1] * r), basis.up, met[2] * r), nrm, WALL_SKIN_KM);

          var bv2 = bodyVelocity(p, sys, t);
          var rel2 = V.sub(ship.vel, bv2);
          var into2 = -V.dot(rel2, nrm);
          if (into2 < 0) into2 = 0;

          /* A TOUCH SLIDES. AN IMPACT STOPS. And the line between them is
           * not a number invented here — it is LAND_SAFE_SPEED, the speed
           * at which putting a hull on a deck starts costing you hull. If
           * it would hurt as a landing it should stop you as a wall.
           *
           * WHY THIS HAD TO CHANGE. Killing only the component INTO the
           * surface is right for a hull nudging into its berth and wrong
           * for one arriving at sixty metres a second: a shallow clip
           * removes almost nothing, so the ship skates along the structure
           * and sails out the far side with its paint intact. Measured in
           * the running game — 24 runs straight at a 7 km station — 13 of
           * them touched something and exactly ONE was brought to rest.
           * From the cockpit that is a station you fly through, which is
           * what Astra has been reporting.
           *
           * Above the line the tangential motion goes too, all but a
           * fifth of it, and the hit is charged on the speed the hull
           * actually arrived at rather than on the fraction of it that
           * happened to be square to the plate. Clipping a girder at sixty
           * metres a second is a crash whatever the angle. */
          var relLen = V.len(rel2);
          ship.vel = V.addScaled(ship.vel, nrm, into2);
          var bite = into2;
          if (relLen > LAND_SAFE_SPEED) {
            var tang = V.sub(V.sub(ship.vel, bv2), V.scale(nrm, 0));
            ship.vel = V.add(bv2, V.scale(tang, WALL_SLIDE_KEEP));
            bite = relLen;
          }
          if (bite > worst) worst = bite;
        }
        if (touched) return { port: p, speed: worst };
        /* NO CROSSING, NO COLLISION — AND THE GRID DOES NOT GET A SECOND
         * VOTE, which is the single worst bug in this file's history.
         *
         * The fallback below asks the voxel grid whether the hull is inside
         * a wall and, if it says yes, shoves it out by 1.35 CELLS. That was
         * a sane recovery when a cell was nine metres. At STATION_SCALE 3.5
         * a cell is 183-315 m, so the push is 248 to 425 m — and because
         * the grid at that resolution calls most of the space around a
         * station "wall", it fired on a hull merely flying NEAR one.
         *
         * Measured: a ship holding station thirty metres off a plate was
         * teleported 294 m sideways on its first step and every step after.
         * That is both of the things Astra has been reporting at once. You
         * cannot collide with a wall you are being flung away from, so
         * "collision is still not working"; and the camera's own target
         * jumps a quarter of a kilometre every frame, so it "keeps doing
         * that thing". One cause, two symptoms, and it was mine — the grid
         * was fine until I made the stations ten times bigger.
         *
         * Where there are triangles, they are the answer, and silence from
         * them means open space. The grid keeps the job it is good at:
         * enclosure, via insideStation — "am I in a room" is a question
         * about volume, where a coarse cell is a fair approximation, not a
         * question about surfaces, where it is not. */
        /* EXCEPT FOR A HULL THAT IS ALREADY BURIED, which is a different
         * question and needs a different test. A path test sees crossings;
         * a ship that was PUT inside solid — a save loaded into a station
         * that has since changed, an undock gone wrong — never crossed
         * anything and would simply be left there. So: cast a hull's length
         * along six axes, and if EVERY one of them hits, the ship is inside
         * something smaller than itself. That cannot fire in open space,
         * which is precisely what the grid's version could not promise. */
        var esc2 = triangleEscape(R, role, b1, r, ship);
        if (esc2) {
          var en = V.norm(V.add(V.add(
            V.scale(basis.east,  esc2[0]),
            V.scale(basis.north, esc2[1])),
            V.scale(basis.up,    esc2[2])));
          ship.pos = V.addScaled(ship.pos, en, esc2[3] * r);
          var bv3 = bodyVelocity(p, sys, t);
          var into3 = -V.dot(V.sub(ship.vel, bv3), en);
          if (into3 < 0) into3 = 0;
          ship.vel = V.addScaled(ship.vel, en, into3);
          return { port: p, speed: into3 };
        }
        continue;
      }

      /* ONLY WHERE THERE IS NO MODEL TO ASK. A procedural station has no
       * triangles, so the grid is the only thing that knows where its metal
       * is, and its escape is better than nothing. */
      if (stationSolidAt(p, ship.pos, sys, t) !== R.SOLID_WALL) continue;

      var esc = stationEscape(p, ship.pos, sys, t);
      var bv = bodyVelocity(p, sys, t);
      var rel = V.sub(ship.vel, bv);
      var into = esc ? -V.dot(rel, esc.normal) : V.len(rel);
      if (into < 0) into = 0;

      if (esc) {
        ship.pos = V.addScaled(ship.pos, esc.normal, esc.step);
        /* Kill the motion INTO the wall and keep the rest: a hull sliding
         * along a doorframe should slide, not stop dead. */
        ship.vel = V.addScaled(ship.vel, esc.normal, into);
      } else {
        /* NOWHERE TO PUSH IT. Deliberately nothing: matching the station's
         * velocity here pinned the hull in place and re-ran every frame,
         * which is a ship that cannot be flown out of the wall it is stuck
         * in. Being buried with no way out is already a bug state; freezing
         * the ship in it is the worst available answer to one. */
        return null;
      }
      return { port: p, speed: into };
    }
    return null;
  }

  /* Is the ship inside a starport's shaft or hangar on this body?
   *
   * The volume is the union of two boxes in the port's own ground frame:
   * the duct from the mouth down to the floor, and the shed at the bottom.
   * Generous by a margin, because the cost of saying no when the answer is
   * yes is a crash into the ground you are supposed to be flying through,
   * and the cost of saying yes when the answer is no is a few metres of
   * rock you can briefly clip.
   *
   * Only surface ports on `host` are checked, and only ones the ship is
   * genuinely near — this runs inside the collision loop. */
  var SHAFT_SLACK = 0.10;        // pad radii

  function insideShaft(ship, sys, t, host) {
    var Gen = global.Gen;
    var pads = sys.pads;
    if (!pads || !pads.length || !Gen || !Gen.bayGeometry) return null;
    for (var i = 0; i < pads.length; i++) {
      var p = pads[i];
      if (!p.surface || p.parentBody !== host) continue;
      /* A platform stands on the sea: nothing of it is below the surface
       * a ship could fly through, so under it is under the water. */
      if (p.seaPlatform) continue;
      var r = p.radius || 1;
      var basis = groundBasis(p, sys, t);
      if (!basis) continue;
      var rel = V.sub(ship.pos, basis.entrance.pos);
      var z = V.dot(rel, basis.up) / r;
      var g = Gen.bayGeometry(p);
      if (z > g.lift + SHAFT_SLACK || z < g.floorZ - 0.2) continue;
      var e = Math.abs(V.dot(rel, basis.east)) / r;
      var n = Math.abs(V.dot(rel, basis.north)) / r;
      // In the duct...
      if (z > g.floorZ && e < g.mouthR + SHAFT_SLACK && n < g.mouthR + SHAFT_SLACK) return p;
      // ...or in the shed under it.
      if (e < g.chamberX + SHAFT_SLACK && n < g.chamberY + SHAFT_SLACK) return p;
    }
    return null;
  }

  /* Did we hit something? Returns the body if so.
   *
   * `allowDock` is passed only by advanceShip, i.e. by the authoritative
   * ship. Trajectory prediction and the collision scanner run throwaway
   * copies of the ship through here too, and a ghost latching onto a
   * landing pad would end the prediction with a phantom dock rather than
   * telling the player what they wanted to know. */
  /* EVERY TOUCHDOWN, hurt or not, and where (2026-11-03). lastLandingHit
   * only exists when the hull paid, which is the wrong population for the
   * question "how hard does the autopilot set her down" - a clean seat is
   * the answer that matters and it left no trace. Runtime only: save.js
   * lists ship fields by name, so this is never written. */
  /* THE OPEN-GROUND TOUCHDOWN, ONE RULE (lifted out 2026-12-12). This was
   * the body of checkImpact's loop over sys.bodies. A rock held by the
   * grav-drive is not in sys.bodies (rockBody, above) and is touched from
   * stepGravDrive, and it must be charged by exactly this - a second copy
   * for rocks is how the dirt and the pad came to disagree once already. */
  function groundContact(ship, b, sys, t, bp) {
    // Sit on the surface rather than inside it.
    var n = V.norm(V.sub(ship.pos, bp));
    /* On a rock, the ground along that line - not the round size. */
    var contactPt = V.add(bp, V.scale(n, b.rockRef ? rockGround(b, sys, t, ship.pos) : b.radius));
    /* AGAINST THE GROUND SHE TOUCHES, NOT THE WORLD'S CENTRE (2026-11-03).
     * This was V.dist(ship.vel, bodyVelocity(b)): the centre's velocity,
     * which on a turning world is not the velocity of any ground there is.
     * At a fast equator (1.8 km/s on an airful world with a port, 476 m/s
     * on an airless one - measured over 60 systems) a hull sitting dead
     * still on the dirt was "arriving" at the ground's own spin and
     * crashed, and one sliding in at that spin against the ground set
     * down clean, because against the centre she was standing still. The
     * ground under the contact point moves at surfaceVelocity there. */
    var gv = surfaceVelocity(b, contactPt, sys, t);
    var relSpeed = V.dist(ship.vel, gv);

    ship.landed = true;
    ship.landedOn = b;
    /* OPEN GROUND CHARGES WHAT A PAD CHARGES (2026-11-03, Astra: "I
     * agree with you on all of that"). This was `crashed = relSpeed >
     * 0.1`: anything up to 100 m/s set down free, anything over was a
     * wreck, with nothing between - five times more forgiving than a pad,
     * where landingDamage starts charging at 20 m/s and kills at 90. While
     * the check measured against the world's centre that looseness hid
     * behind the frame error; once it measured the ground she touches
     * (above) it was simply a second, gentler rule for the same act. Now
     * it is the SAME function, so the dirt and the pad can never drift
     * apart again: tune landingDamage and both follow.
     *
     * Gear up is still a wreck outright - on the hull the number that
     * matters is not your speed - which is stricter than a pad, where a
     * belly seat is caught and charged triple. That difference is kept on
     * purpose: a pad is a prepared surface and a cradle; open ground is
     * rock.
     *
     * Damage needs a numeric hull. The predictor's ghosts and canisters
     * have none (makeShip does not set one), so they take nothing - the
     * same guard the pad branch gets from allowDock - and are judged by
     * the one speed that kills every hull there is, LAND_FATAL_SPEED. */
    noteTouchdown(ship, 'ground', relSpeed, !!ship.gear, t);
    var gdmg = ship.gear ? landingDamage(relSpeed, true) : 0;
    if (!ship.gear) {
      ship.crashed = true;
    } else if (typeof ship.hullHp === 'number') {
      ship.crashed = false;
      if (gdmg > 0) {
        ship.hullHp -= gdmg;
        ship.lastLandingHit = { dmg: gdmg, speed: relSpeed, gearDown: true,
                                t: t, ground: true };
        if (ship.hullHp <= 0) { ship.hullHp = 0; ship.crashed = true; }
      }
    } else {
      ship.crashed = relSpeed >= LAND_FATAL_SPEED;
    }
    ship.impactSpeed = relSpeed;
    ship.pos = contactPt;
    ship.vel = gv;
    /* A clean landing is a place on the world, not a frozen frame:
     * see landSpot / updateLandedShip. A crash stays a crash. */
    ship.landedAt = ship.crashed ? null : landSpot(b, sys, t, ship.pos);
    return b;
  }

  function noteTouchdown(ship, where, speed, gearDown, t) {
    ship.touchdown = { where: where, speed: speed, gearDown: gearDown, t: t };
  }

  function checkImpact(ship, sys, t, allowDock, from, fromT) {
    /* THE STATION'S OWN HULL — and ONLY on the authoritative pass.
     *
     * The honest version of this would run for predicted ghosts too, since
     * a trajectory drawn straight through a station is a lie. It is gated
     * anyway, and the reason is the machine this game is for: the predictor
     * is where the frame time goes, it runs this hundreds of times per
     * frame at times that defeat the body-position cache, and the cheap
     * reject here is a distance to every station in the system — which is a
     * Kepler solve apiece. Paying that on every ghost step to make a line
     * on a chart slightly more truthful is the wrong trade on a Latitude.
     *
     * So: a real hull collides; a drawn prediction does not. If the chart
     * ever needs to know, the place to fix it is a cheaper broad phase, not
     * this line. */
    /* THE BERTH GETS ASKED FIRST, and that ordering is the whole of why a
     * manual landing did not take. A hull settling onto its own deck IS
     * touching station geometry, so the wall test fired, pushed it back off
     * the floor and killed the descent — every frame, forever, and the
     * capture below never got a hull that was still on the deck to catch.
     * berthCapture is pure and far more specific (cleared, gear down, slow,
     * inside a berth that fits), so when it answers, that is the answer.
     * Ramming a station at speed meets none of those and still hits a
     * wall. */
    var landing = allowDock ? berthCapture(ship, sys, t, from, fromT) : null;
    var wall = (allowDock && !landing) ? deckRest(ship, sys, t, from, fromT) || checkStationImpact(ship, sys, t, from, fromT) : null;
    /* And other ships' hulls (2026-10-31), the same way and at the same
     * price: a touch slides, a ram is a crash. */
    if (!wall && allowDock && !landing) wall = checkHullImpact(ship, sys, t, from, fromT);
    if (wall) {
      var wdmg = landingDamage(wall.speed, !!ship.gear);
      if (wdmg > 0) {
        ship.hullHp -= wdmg;
        ship.lastLandingHit = { dmg: wdmg, speed: wall.speed,
                                gearDown: !!ship.gear, t: t, wall: true };
        if (ship.hullHp <= 0) {
          ship.hullHp = 0;
          ship.crashed = true;
          ship.crashedOn = wall.port;
          return wall.port;
        }
      }
    }

    /* Pads first, and independently of the ground. Coming to rest over a
     * starport is a landing; it should not have to become a collision with
     * the planet before anyone notices. */
    if (allowDock) {
      /* AND A BERTH IS A PAD IN ORBIT. Same shape, same consequences: you
       * touch down when you are in the bay, and how hard you hit and
       * whether the gear was down is what it costs. This is the manual way
       * in — it needs no clamp assigned, no autopilot and no capture
       * envelope, which is the whole point of it. The arrival rail still
       * exists for anyone who assigns a dock target and lets it fly. */
      var bcap = landing;
      if (bcap) {
        noteTouchdown(ship, 'berth', bcap.speed, bcap.gearDown, t);
        var bdmg = landingDamage(bcap.speed, bcap.gearDown);
        if (bdmg > 0) {
          ship.hullHp -= bdmg;
          ship.lastLandingHit = { dmg: bdmg, speed: bcap.speed,
                                  gearDown: bcap.gearDown, t: t };
          if (ship.hullHp <= 0) {
            ship.hullHp = 0;
            ship.crashed = true;
            ship.crashedOn = bcap.port;
            return bcap.port;
          }
        }
        /* On the mark at a heavy bay, with a berth further in: the lift has
         * her (liftFromMark). Anywhere else that is her berth. */
        if (!liftFromMark(ship, bcap.port, sys, t, bcap.berth)) dockShip(ship, bcap.port, sys, t, bcap.berth);
        ship.landed = false;
        ship.crashed = false;
        ship.landedOn = null;
        return bcap.port;
      }

      var cap = padCapture(ship, sys, t);
      if (cap) {
        var pad = cap.pad;
        noteTouchdown(ship, 'pad', cap.speed, cap.gearDown, t);
        /* The landing consequence, FE2-style: how hard you hit costs hull.
         * A clean seat (<= LAND_SAFE_SPEED) is free; a smack ramps to
         * fatal; gear-up multiplies it. This runs ONLY here, inside the
         * authoritative allowDock path, so the predictor's throwaway ghosts
         * never take real damage — the same guard the dock itself relies
         * on. Heat damage uses the identical `hullHp -= dmg` shape. */
        var ldmg = landingDamage(cap.speed, cap.gearDown);
        if (ldmg > 0) {
          ship.hullHp -= ldmg;
          ship.lastLandingHit = { dmg: ldmg, speed: cap.speed, gearDown: cap.gearDown, t: t };
          if (ship.hullHp <= 0) {
            /* You wrecked it on touchdown. Mark it; main.js reads `crashed`
             * and runs the loss the same way a hull-zero in combat does. */
            ship.hullHp = 0;
            ship.crashed = true;
            ship.crashedOn = pad;
            return pad;
          }
        }
        /* THIS is where a surface arrival actually begins. beginArrival
         * refuses when there is no bay geometry to be carried through, so a
         * bare pad still docks in one frame as it always did. */
        if (!beginArrival(ship, pad, sys, t)) dockShip(ship, pad, sys, t);
        ship.landed = false;
        ship.crashed = false;
        ship.landedOn = null;
        return pad;
      }
    }

    /* THE PAD SHE HAS JUST LEFT IS STILL A PAD (2026-12-21). Over it she is
     * in the air, even where it stands under the datum; down on it she is
     * landed on it again, at its own height. */
    /* (Asked for a ghost only once it is under a world's radius, below:
     * the port's frame is a Kepler solve, and the predictor runs this
     * hundreds of times a frame.) */
    var well = allowDock ? padWell(ship, sys, t) : undefined;
    if (well && well.rel.u <= well.spot.u && padReturn(ship, sys, t, well.host, well)) return well.host;
    for (var i = 0; i < sys.bodies.length; i++) {
      var b = sys.bodies[i];
      if (b.kind === 'station') continue; // docking, not impact — handled elsewhere
      var bp = bodyPosition(b, sys, t);
      if (V.dist(bp, ship.pos) < b.radius) {
        /* Below the surface is not always underground. A starport is a
         * shaft cut through this exact ground, and a ship in the shaft —
         * descending, berthed, or climbing back out — is inside the body's
         * radius on purpose. Without this the first metre of a launch is
         * a crash into the planet you are standing in a hangar inside. */
        /* The air over a pad that stands under the datum (a mountain
         * door's apron) is air: see padWell. */
        if (well === undefined) well = padWell(ship, sys, t);
        if (well && well.host === b && well.rel.u > well.spot.u) continue;
        if (allowDock && padReturn(ship, sys, t, b)) return b;
        if (insideShaft(ship, sys, t, b)) continue;
        return groundContact(ship, b, sys, t, bp);
      }
    }
    return null;
  }

  /* ---- docking ---------------------------------------------------------
   * A station has no attitude of its own in this model — it doesn't spin or
   * bank — so a docked ship's offset from it only needs to be expressed in
   * the station's ORBITAL frame (radial / prograde / normal), not a full
   * attitude. Recomputing that frame from the station's live position and
   * velocity every frame is enough to keep the ship sitting still relative
   * to the station as it swings around its own orbit, with no extra state
   * to track on the station's side. */
  function orbitalBasis(pos, vel) {
    var radial = V.norm(pos);
    var prograde = V.norm(vel);
    var normal = V.norm(V.cross(radial, prograde));
    if (V.len(normal) < 1e-12) normal = { x: 0, y: 0, z: 1 };
    // Re-orthogonalize prograde against radial so small numerical wobble in
    // a near-circular station orbit can't tilt the docked ship over time.
    prograde = V.norm(V.cross(normal, radial));
    return { radial: radial, prograde: prograde, normal: normal };
  }

  /* ---- ON THE GROUND, away from any port (2026-10-16) ---------------------
   * Mining rung 2 needs it: "placing a drone means landing". Until now a
   * gentle touchdown on open ground set `landed` and stopped the clock -
   * the only way off was respawn. Now a clean landing holds the ship at a
   * latitude and longitude on the world, riding its spin with the same
   * arithmetic a surface port uses (surfaceOffset), with time running; and
   * it can lift off again when its thrust beats the world's gravity - the
   * liftoff rule, which is what makes a heavy world hard to claim. */
  function landSpot(body, sys, t, pos) {
    var hs = bodyState(body, sys, t);
    var rel = V.sub(pos, hs.pos), r = V.len(rel);
    /* On a rock the spot is kept in the basis the rock is drawn in. */
    if (body.rockRef) {
      var rb = global.Rings.rockBasis({ spin: body.rockRef.spin }, t), rn = Math.max(r, 1e-9);
      return { body: body.id, lat: Math.asin(Math.max(-1, Math.min(1, V.dot(rel, rb.fwd) / rn))),
               lon: Math.atan2(V.dot(rel, rb.up), V.dot(rel, rb.right)), elevation: 0.004 };
    }
    var rot = body.rotation || { period: 86400, tilt: 0, phase: 0 };
    /* Undo `az` first (2026-10-25): surfaceOffset turns a locked world's
     * whole tipped frame about z by it, and this was the one reader that
     * did not, so a ship set down on a twilight world was put back on the
     * ground somewhere else the next frame. */
    if (rot.az) {
      var caz = Math.cos(rot.az), saz = Math.sin(rot.az);
      rel = { x: caz * rel.x + saz * rel.y, y: -saz * rel.x + caz * rel.y, z: rel.z };
    }
    var ct = Math.cos(rot.tilt), st = Math.sin(rot.tilt);
    /* Undo the tilt about x, then the spin about the axis. */
    var x = rel.x, y = rel.y * ct + rel.z * st, z = -rel.y * st + rel.z * ct;
    var lat = Math.asin(Math.max(-1, Math.min(1, z / Math.max(r, 1e-9))));
    var lonW = Math.atan2(y, x);
    var w = K.TAU / rot.period;
    var lon = (lonW - rot.phase - w * t) % K.TAU;
    if (lon > Math.PI) lon -= K.TAU; else if (lon < -Math.PI) lon += K.TAU;
    return { body: body.id, lat: lat, lon: lon, elevation: 0.004 };
  }

  /* A direction between the world's frame and the body's own turning one -
   * the same spin, tilt and az, in the same order, as surfaceOffset puts a
   * point on the ground. `toBody` true goes world -> body. */
  function bodyFixedDir(body, t, v, toBody) {
    if (body.rockRef) {
      var rb = global.Rings.rockBasis({ spin: body.rockRef.spin }, t);
      if (toBody) return { x: V.dot(v, rb.right), y: V.dot(v, rb.up), z: V.dot(v, rb.fwd) };
      return V.add(V.add(V.scale(rb.right, v.x), V.scale(rb.up, v.y)), V.scale(rb.fwd, v.z));
    }
    var rot = body.rotation || { period: 86400, tilt: 0, phase: 0 };
    var th = (rot.phase || 0) + (K.TAU / rot.period) * t;
    var ct = Math.cos(rot.tilt || 0), st = Math.sin(rot.tilt || 0);
    var ca = Math.cos(rot.az || 0), sa = Math.sin(rot.az || 0);
    var c = Math.cos(th), s = Math.sin(th), x, y, z;
    if (toBody) {
      x = ca * v.x + sa * v.y; y = -sa * v.x + ca * v.y; z = v.z;            // undo az
      var y1 = y * ct + z * st; z = -y * st + z * ct; y = y1;                 // undo tilt
      return { x: c * x + s * y, y: -s * x + c * y, z: z };                   // undo spin
    }
    x = c * v.x - s * v.y; y = s * v.x + c * v.y; z = v.z;                    // spin
    var y2 = y * ct - z * st; z = y * st + z * ct; y = y2;                    // tilt
    return { x: ca * x - sa * y, y: sa * x + ca * y, z: z };                  // az
  }

  function updateLandedShip(ship, sys, t) {
    var at = ship.landedAt;
    var body = at && sys.byId[at.body];
    if (!body) return false;
    var hs = bodyState(body, sys, t);
    var off = surfaceOffset(body, at, t);
    ship.pos = V.add(hs.pos, off.pos);
    /* off.vel is omega x r at her spot: hs.vel + off.vel is surfaceVelocity
     * there, which is what a hull standing on the ground is doing. */
    ship.vel = V.add(hs.vel, off.vel);
    /* Sitting on its gear: up is the local vertical, the nose kept level.
     *
     * AND THE NOSE TURNS WITH THE GROUND (2026-11-03). Position rode the
     * spin from the first day (surfaceOffset), but the nose was taken from
     * ship.fwd and only levelled - a direction fixed in absolute space - so
     * over a day a ship standing still on the dirt swung once round her own
     * gear, against the ground, while nothing pushed her. `fwdB` is her nose
     * in the body's own turning frame, kept on landedAt so it saves with the
     * spot. A spot without one (a fresh touchdown, a save from before this)
     * takes it from the nose she has now, which is exactly the migration. */
    var up = off.up || V.norm(off.pos);       // a rock's face normal (rockOffset)
    var have = at.fwdB ? bodyFixedDir(body, t, at.fwdB, false) : (ship.fwd || up);
    var fwd = V.sub(have, V.scale(up, V.dot(have, up)));
    if (V.len(fwd) < 1e-6) fwd = anyPerpendicular(up);
    ship.fwd = V.norm(fwd); ship.up = up; ship.right = V.cross(ship.fwd, ship.up);
    if (!at.fwdB) at.fwdB = bodyFixedDir(body, t, ship.fwd, true);
    return true;
  }
  /* ---- THE GRAV-DRIVE (2026-12-12) ----------------------------------------
   * combat.js has the module and why it exists. This is what it does, once
   * a frame, to the player's ship only and never to a predictor's ghost.
   *
   * IT HOLDS ONE THING: the nearest surface within GRAV_REACH that is a
   * belt or Trojan rock big enough to stand a hull on, or a moon whose own
   * pull is weaker than the drive's. On that one thing it does two jobs.
   *
   * IT PULLS at GRAV_PULL, and IT BRAKES. A pull alone would be a trap: a
   * free fall from half a kilometre at 2 m/s2 arrives at about 45 m/s, and
   * landingDamage charges from 20. Astra asked for this the same day as a
   * landing computer, "so we don't have people getting mad when they don't
   * slow down" - so the drive brings her closing speed to GRAV_SETTLE and
   * bleeds off the sideways slide, at up to GRAV_BRAKE. Hands off, she
   * settles free. It is not a free stop from any speed: at 1 g it cannot
   * save an arrival much over a hundred metres a second from that reach,
   * and what it cannot shed the touchdown charges for.
   *
   * ONLY THE HELD ROCK IS SOLID. Ships have always flown through rocks -
   * the impact loop walks sys.bodies and rocks are not in it. This does
   * not change that for any rock but the one the drive has hold of, and
   * for that one only while it is on: flying a field with the drive
   * running does not become a minefield, and a miner who never fits one
   * sees no difference at all.
   *
   * GEAR UP, IT HOLDS BUT WILL NOT PULL. Open ground wrecks a hull that
   * arrives on its belly, whatever the speed. A drive that pulled her down
   * onto it would be the game killing the player with a switch. */
  var GRAV_REACH = 0.5;        // km above the surface
  var GRAV_PULL = 0.002;       // km/s2
  var GRAV_SETTLE = 0.003;     // km/s closing, inside the reach
  /* FASTER WHILE SHE IS HIGH (2026-12-13). At the settling pace all the way
   * the mining start took five minutes to come down on its own rock, 900 m of
   * ground-to-ship under a rock's lumps. So the pace rises with the height,
   * four metres a second for every hundred metres, to GRAV_FALL at most - a
   * speed landingDamage does not charge for even if nothing slowed her - and
   * is the settling pace again over the last twenty. */
  var GRAV_FALL = 0.015;
  function settlePace(alt) { return Math.min(GRAV_FALL, GRAV_SETTLE + Math.max(0, alt - 0.02) * 0.04); }
  var GRAV_BRAKE = 0.010;      // km/s2 - what it can take off her
  var ROCK_LAND_MIN = 0.05;    // km radius: a hull has to fit on it
  var GRAV_QUIET = 3;          // s after a lift before it takes hold again
  function hasGravDrive(ship) {
    var C = global.Combat, fit = ship && ship.fit;
    if (!fit) return false;
    for (var k in fit) if (fit[k] === 'gravdrive') return true;
    return !!(C && C.fittedList && C.fittedList(ship).some(function (x) { return x.item && x.item.kind === 'gravdrive'; }));
  }
  function toggleGravDrive(ship, G, sys, t) {
    if (!hasGravDrive(ship)) { ship.gravOn = false; return { ok: false, on: false, why: 'no grav-drive fitted' }; }
    ship.gravOn = !ship.gravOn;
    ship.padLeft = null;                       // asked for, so a pad just left may have her again
    if (!ship.gravOn) ship.gravHold = null;
    return { ok: true, on: ship.gravOn,
             text: ship.gravOn ? 'Grav-drive ON  \u2014  it takes hold inside ' + Math.round(GRAV_REACH * 1000) + ' m of a rock. Gear down and let her settle.'
                               : 'Grav-drive off.' };
  }
  /* What is under her that the drive might hold: { body, rock?, dist, alt },
   * or a reason. Rocks first, by surface distance; then the bodies. */
  var ROCK_STAND = 0.004;           // km: where the gear meets it, as landSpot puts her
  function gravCandidate(ship, G, sys, t) {
    var Mn = global.Mining, best = null, ring = false, heavy = false;
    if (Mn && Mn.rocksNear) {
      var rocks = Mn.rocksNear(G, sys, ship.pos, t, GRAV_REACH);
      for (var i = 0; i < rocks.length; i++) {
        var rk = rocks[i], d = V.dist(rk.pos, ship.pos), alt = d - rk.size;
        if (alt > GRAV_REACH) continue;
        var belt = rk.source && (rk.source.kind === 'belt' || rk.source.kind === 'trojan');
        if (!belt) { ring = true; continue; }
        if (rk.size < ROCK_LAND_MIN) continue;
        if (!best || alt < best.alt) best = { rock: rk, alt: alt };
      }
    }
    for (var j = 0; j < sys.bodies.length; j++) {
      var b = sys.bodies[j];
      if (b.kind === 'station' || b.kind === 'star' || !(b.radius > 0) || !(b.mass > 0)) continue;
      var altB = V.dist(bodyPosition(b, sys, t), ship.pos) - b.radius;
      if (altB > GRAV_REACH) continue;
      if (surfaceG(b) >= GRAV_PULL) { heavy = true; continue; }
      if (!best || altB < best.alt) best = { body: b, alt: altB };
    }
    if (best && best.rock) {
      best.body = rockBody(sys, best.rock.id);
      /* A rock that has been cut is the size that is left of it. */
      if (best.body) best.body.radius = best.rock.size; else best = null;
    }
    if (best) return best;
    return { why: heavy ? 'too heavy to need it' : ring ? 'ring ice will not hold a ship' : 'nothing close enough to hold' };
  }
  /* ==== A PAD ON A ROCK HOLDS HER ITSELF (2026-12-13) =====================
   * The port a crew has dug under a rock (outposts.js portBody) has a drive
   * of its own in the pad, so a ship that comes there wants none. The same
   * pull, the same brake and the same settle as the grav-drive, and one more
   * thing: with no drive of her own she cannot choose where she sits on the
   * rock, so the pad carries her round to itself first, at the settling pace
   * and forty metres off the ground. A ship with her drive on still lands
   * where she likes, unless she is already over the pad's end of the rock.
   *
   * SHE IS LANDED ON IT, NOT DOCKED AT IT. Docked means clearance, a berth,
   * a hangar, a desk; a pad on a rock is ground that has been made level,
   * and everything that already knows how to stand on a rock - the spot that
   * turns with it, the walk, the save - is what is wanted here. */
  var PAD_CARRY = 0.04, PAD_NEAR = 0.06;
  var PAD_MAX = 0.055;              // km of hull: the longest whose feet are all on the floor (rockshelf.js SHELF_R)
  /* How a thing stands on a rock: square to the face at `at`, its sides the
   * rock's own, so it turns with it. What the pad is drawn in and what she
   * is turned to face are this one frame. */
  function standFrame(body, at, t) {
    var off = surfaceOffset(body, { lat: at.lat, lon: at.lon, elevation: 0 }, t), bs = global.Rings.rockBasis({ spin: body.rockRef.spin }, t);
    var side = V.sub(bs.right, V.scale(off.up, V.dot(bs.right, off.up)));
    if (V.len(side) < 0.1) side = V.sub(bs.up, V.scale(off.up, V.dot(bs.up, off.up)));
    side = V.norm(side);
    return { pos: off.pos, up: off.up, right: side, north: V.cross(off.up, side) };
  }
  function padFits(ship) {
    var R = global.Render, L = R && R.hullLength ? R.hullLength(ship) : 0;
    return !(L > PAD_MAX);
  }
  /* Turned square to the pad as she comes down on it, nose whichever way is
   * nearer: the elevator stands at its side, and a hull lying across the
   * pad would have its tail in it. */
  function squareUp(ship, pad, sys, t, dt) {
    var fr = standFrame(pad.parentBody, pad, t), f = V.dot(ship.fwd, fr.north) >= 0 ? fr.north : V.scale(fr.north, -1);
    var k = Math.min(1, dt * 0.5), nf = V.add(ship.fwd, V.scale(V.sub(f, ship.fwd), k)), nu = V.add(ship.up, V.scale(V.sub(fr.up, ship.up), k));
    if (V.len(nf) < 1e-3) nf = fr.right;
    ship.fwd = V.norm(nf);
    nu = V.sub(nu, V.scale(ship.fwd, V.dot(nu, ship.fwd)));
    ship.up = V.len(nu) > 1e-3 ? V.norm(nu) : anyPerpendicular(ship.fwd);
    ship.right = V.cross(ship.fwd, ship.up);
    ship.angRate = { pitch: 0, yaw: 0, roll: 0 };
    return f;
  }
  function padHere(sys, body) {
    var l = (sys && sys.rockPads) || [];
    for (var i = 0; i < l.length; i++) if (body && l[i].parentBody === body) return l[i];
    return null;
  }
  function padNear(ship, G, sys, t) {
    var l = sys.rockPads, best = null, bd = GRAV_REACH, Mn = global.Mining;
    if (!l) return null;
    for (var i = 0; i < l.length; i++) {
      var b = l[i].parentBody;
      if (!b || (Mn && Mn.isGone && Mn.isGone(G, { id: b.id }))) continue;
      var alt = V.dist(bodyPosition(b, sys, t), ship.pos) - b.radius;
      if (alt <= bd) { bd = alt; best = l[i]; }
    }
    return best;
  }
  /* Where she is against the pad: `h` up off its floor, `out` along it. */
  function padOffset(pos, pad, sys, t) {
    var up = surfaceOffset(pad.parentBody, pad, t).up, rel = V.sub(pos, bodyPosition(pad, sys, t)), h = V.dot(rel, up);
    var flat = V.sub(rel, V.scale(up, h));
    return { up: up, h: h, flat: flat, out: V.len(flat) };
  }
  /* The pad she is standing on, or null. */
  function onPad(ship, sys, t) {
    var p = ship && ship.landed && !ship.crashed && isRock(ship.landedOn) ? padHere(sys, ship.landedOn) : null;
    return p && padOffset(ship.pos, p, sys, t).out < p.radius ? p : null;
  }
  function stepPad(ship, pad, sys, t, dt) {
    var b = pad.parentBody, bp = bodyPosition(b, sys, t), rel = V.sub(ship.pos, bp), r = V.len(rel), nrm = V.scale(rel, 1 / Math.max(r, 1e-9));
    var o = padOffset(ship.pos, pad, sys, t), alt = r - rockGround(b, sys, t, ship.pos), want;
    var nose = o.out < 0.2 && o.h > 0 ? squareUp(ship, pad, sys, t, dt) : null;
    if (o.out < pad.radius * 0.9 && o.h > -0.005) {
      /* Over it: down its own line, drawn in to the middle. */
      want = V.scale(o.up, -settlePace(o.h));
      if (o.out > 1e-6) want = V.addScaled(want, o.flat, -Math.min(GRAV_SETTLE, o.out * 0.3) / o.out);
    } else if (o.h > 0.015 && o.out < 0.2) {
      /* On its side of the rock and not yet over it: across, at forty metres
       * off ITS floor. A floor can lie forty-five degrees off the line to
       * the rock's middle (measured on the first one tried), so "above the
       * pad" has to mean along the pad's own up; taken from the middle she
       * hung 28 m to one side of it and never came down. */
      var room = Math.max(0, Math.min(1, (alt - 0.01) / 0.02));
      want = V.scale(o.flat, -Math.min(settlePace(o.out), o.out * 0.3) * room / o.out);
      want = V.addScaled(want, o.up, Math.max(-settlePace(o.h), Math.min(GRAV_SETTLE, (PAD_CARRY - o.h) * 0.2)));
      if (alt < 0.03) want = V.addScaled(V.scale(want, room), nrm, Math.min(GRAV_FALL, (0.03 - alt) * 0.6 + 0.002));      // a hump between here and there: over it first
    } else {
      /* Round to it, staying off the ground between. */
      var to = V.norm(V.sub(bodyPosition(pad, sys, t), bp)), side = V.sub(to, V.scale(nrm, V.dot(to, nrm))), sl = V.len(side);
      if (sl < 1e-4) { side = anyPerpendicular(nrm); sl = 1; }       // dead opposite: any way round is the short one
      /* Up as hard as she needs to be over a ridge, and not along until she
       * is clear of it: carried at a flat pace she was flown into the side
       * of a lump steeper than she could climb. */
      want = V.addScaled(V.scale(side, settlePace(0.15) * Math.max(0, Math.min(1, (alt - 0.015) / 0.02)) / sl), nrm,
                         Math.max(-settlePace(alt), Math.min(GRAV_FALL, (PAD_CARRY - alt) * 0.4)));
    }
    var gv = surfaceVelocity(b, ship.pos, sys, t), miss = V.sub(want, V.sub(ship.vel, gv)), ml = V.len(miss), most = GRAV_BRAKE * dt;
    ship.vel = V.add(ship.vel, ml > most ? V.scale(miss, most / ml) : miss);
    /* `h` from below too: dead opposite, with the whole rock between, she is
     * over the pad by every measure but that one. */
    if (o.out < pad.radius && o.h < ROCK_STAND && o.h > -0.01) { if (nose) ship.fwd = V.clone(nose); groundContact(ship, b, sys, t, bp); return { held: b, pad: pad, landed: true }; }
    if (alt < 0) { groundContact(ship, b, sys, t, bp); return { held: b, pad: pad, landed: true }; }   // arrived too fast to be turned: the rock is there
    return { held: b, pad: pad, alt: o.h };
  }
  /* Off it: up its own line at a walking pace (LIFT_GAP, below). The pad
   * lets go of her until she has been clear away (or drops and raises her
   * gear, or asks for the drive): without that it took her straight back. */
  function leavePad(ship, sys, t) {
    var p = onPad(ship, sys, t);
    if (!p) return null;
    updateLandedShip(ship, sys, t);
    ship.pos = V.addScaled(ship.pos, ship.up, LIFT_GAP);
    ship.vel = V.addScaled(ship.vel, ship.up, LIFT_CLIMB);
    ship.landed = false; ship.landedOn = null; ship.landedAt = null;
    ship.padLeft = p.id; ship.gravHold = null; ship.gravQuietUntil = t + GRAV_QUIET;
    return p;
  }

  var SHELF_HOLD = 0.06;            // km: how far off a site being levelled she is held
  function overShelf(b, nrm, t) {
    var bs = global.Rings.rockBasis({ spin: b.rockRef.spin }, t), c = b.shelf.spec.c;
    var x = V.dot(nrm, bs.right), y = V.dot(nrm, bs.up), z = V.dot(nrm, bs.fwd);
    return x * c[0] + y * c[1] + z * c[2] > 0 && global.RockShelf.within(b.shelf.spec, x, y, z);
  }
  function stepGravDrive(ship, G, sys, t, dt) {
    /* The rock under a landed ship can be cut away or torpedoed. She is
     * not left standing on a place that is no longer there, and this runs
     * whether or not the drive is on - she stays down with it off. */
    if (ship.landed && isRock(ship.landedOn)) {
      var Mn = global.Mining;
      if (Mn && Mn.isGone && Mn.isGone(G, { id: ship.landedOn.id })) {
        var rs = bodyState(ship.landedOn, sys, t);
        ship.vel = V.clone(rs.vel);
        ship.landed = false; ship.landedOn = null; ship.landedAt = null; ship.crashed = false;
        ship.gravHold = null;
        return { held: null, lost: true, why: 'the rock is gone from under you' };
      }
      return { held: null };
    }
    if (ship.landed || ship.crashed || ship.docked || !(dt > 0)) { ship.gravHold = null; return { held: null }; }
    if (ship.gravOn && !hasGravDrive(ship)) { ship.gravOn = false; ship.gravHold = null; return { held: null, why: 'no grav-drive fitted' }; }
    var pad = padNear(ship, G, sys, t);
    if (ship.padLeft && (!pad || pad.id !== ship.padLeft || !ship.gear)) ship.padLeft = null;
    if (!ship.gravOn && !pad) { ship.gravHold = null; return { held: null }; }
    if (pad && pad.id === ship.padLeft) { ship.gravHold = null; return { held: null }; }
    var c = ship.gravOn ? gravCandidate(ship, G, sys, t) : { body: pad.parentBody };
    if (!c.body) { ship.gravHold = null; return { held: null, why: c.why }; }
    if (pad && c.body === pad.parentBody && (!ship.gravOn || padOffset(ship.pos, pad, sys, t).out < PAD_NEAR)) {
      ship.gravHold = { id: c.body.id, pad: pad.id };
      if (!padFits(ship)) {
        ship.gravHold = null;
        return { held: null, pad: pad, why: 'too long' };
      }
      if (!ship.gear) return { held: c.body, pad: pad, why: 'gear down first' };
      if (t < (ship.gravQuietUntil || 0)) return { held: c.body, pad: pad };
      return stepPad(ship, pad, sys, t, dt);
    }
    var b = c.body;
    ship.gravHold = { id: b.id };
    if (!ship.gear) return { held: b, why: 'gear down first' };
    if (t < (ship.gravQuietUntil || 0)) return { held: b };
    var bp = bodyPosition(b, sys, t), rel = V.sub(ship.pos, bp), r = V.len(rel);
    var nrm = r > 1e-9 ? V.scale(rel, 1 / r) : { x: 1, y: 0, z: 0 };
    /* Against the ground she is coming down on, which on a spinning rock
     * is not the rock's centre: the same frame the touchdown is judged in. */
    /* How far out the ground is under her: a rock's drawn surface. */
    var ground = isRock(b) ? rockGround(b, sys, t, ship.pos) : b.radius;
    /* AT HER OWN HEIGHT (2026-12-13): the speed that keeps her over the same
     * spot. It was the ground's own, and 200 m up over a rock that turns in
     * a quarter of an hour that is half a metre a second short - hands off,
     * she came down twenty metres from where she was hanging, which is off
     * the edge of a pad. The same number at the touchdown itself. */
    var gv = surfaceVelocity(b, ship.pos, sys, t);
    var vr = V.sub(ship.vel, gv), vrad = V.dot(vr, nrm), vt = V.sub(vr, V.scale(nrm, vrad));
    /* GROUND A DRONE IS LEVELLING (2026-12-13): she is held off it, sixty
     * metres up, until the cut is done. Set down on it half dug she would
     * be standing in the hole the next twentieth comes out of. */
    var busy = isRock(b) && b.shelf && b.shelf.p > 0 && b.shelf.p < 1 && global.RockShelf && overShelf(b, nrm, t);
    if (busy && r - ground < SHELF_HOLD + 0.03) {
      var want = Math.max(-GRAV_SETTLE, Math.min(GRAV_SETTLE, (SHELF_HOLD - (r - ground)) * 0.2));
      vrad += Math.max(-GRAV_BRAKE * dt, Math.min(GRAV_BRAKE * dt, want - vrad));
      var vtb = V.len(vt);
      if (vtb > 0) vt = V.scale(vt, Math.max(0, vtb - GRAV_BRAKE * dt) / vtb);
      ship.vel = V.add(gv, V.add(V.scale(nrm, vrad), vt));
      return { held: b, alt: r - ground, why: 'the drone is levelling that ground - come down clear of it' };
    }
    var pace = settlePace(r - ground);
    if (vrad > -pace) vrad = Math.max(-pace, vrad - GRAV_PULL * dt);
    else vrad = Math.min(-pace, vrad + GRAV_BRAKE * dt);
    var vtl = V.len(vt);
    if (vtl > 0) vt = V.scale(vt, Math.max(0, vtl - GRAV_BRAKE * dt) / vtl);
    ship.vel = V.add(gv, V.add(V.scale(nrm, vrad), vt));
    /* A moon is in sys.bodies and checkImpact lands her on it as it always
     * has. A rock is solid only here, while it is held. */
    if (isRock(b) && r < ground + ROCK_STAND) { groundContact(ship, b, sys, t, bp); return { held: b, landed: true }; }
    return { held: b, alt: r - ground };
  }

  function surfaceG(body) {
    return 6.6743e-20 * body.mass / (body.radius * body.radius);     // km/s^2
  }
  /* SHE LEAVES THE GROUND FROM WHERE SHE STANDS (2026-12-24). Both ways off
   * a pad (liftOff below, leavePad above) used to put her thirty metres up
   * in the frame she lifted: seen filming the 1.9.0-a video, and measured
   * at every kind of ground and sea port, in every hull tried, as exactly
   * 30.00 m in 16 ms. The thirty dates from when nothing else kept a
   * lifting hull out of the ground she had just left. Since then `departed`
   * holds the pad's catch off, padWell keeps the air over a sunk apron air,
   * and padReturn sets a hop back down - so all she needs is to be clear of
   * the height she stood at, by more than the rounding of a position in a
   * wide system (2 mm at 100 AU). The rest of the climb is flown.
   *
   * LIFT_CLIMB is the walking pace she always left with: 6 cm in a frame. */
  var LIFT_GAP = 0.00002;          // km: 2 cm
  var LIFT_CLIMB = 0.004;          // km/s
  /* Up, if the drive can do it: { ok, accel, g } in km/s^2. */
  function liftOff(ship, sys, t) {
    var at = ship.landedAt, body = at && sys.byId[at.body];
    if (!body) return { ok: false };
    var g = surfaceG(body), accel = (ship.maxAccel || 0) * Math.max(0, ship.throttle || 0);
    if (!(accel > g * 1.02)) return { ok: false, accel: accel, g: g, max: ship.maxAccel || 0 };
    updateLandedShip(ship, sys, t);
    /* Off any part of a rock that has a pad, not only off the pad. */
    var up = ship.up, offPad = isRock(body) ? padHere(sys, body) : null;
    ship.padLeft = offPad ? offPad.id : null;
    /* Off a port's launch pad: the pad is left behind, not landed on
     * again the moment she clears it (setDownOnPad, 2026-12-18). */
    if (at.pad && sys.byId[at.pad]) {
      ship.departed = { port: at.pad, berth: 0, surface: true };
      /* And where the pad is, so the air over it is air (padWell). */
      if (at.padAt) ship.departed.pad = { e: at.padAt.e, n: at.padAt.n, u: at.padAt.u };
    }
    ship.pos = V.add(ship.pos, V.scale(up, LIFT_GAP));
    ship.vel = V.add(ship.vel, V.scale(up, LIFT_CLIMB));
    ship.landed = false; ship.landedOn = null; ship.landedAt = null;
    /* A grav-drive left on would take her straight back down. */
    ship.gravQuietUntil = t + GRAV_QUIET;
    return { ok: true, accel: accel, g: g };
  }

  /* Is the ship inside the target's capture envelope right now? Read-only —
   * callers decide whether to actually latch on. */
  function dockingStatus(ship, target, sys, t) {
    var ts = bodyState(target, sys, t);
    var rel = V.sub(ship.pos, ts.pos);
    var vrel = V.sub(ship.vel, ts.vel);
    var range = V.len(rel);
    var closingSpeed = range > 1e-9 ? -V.dot(rel, vrel) / range : 0; // + = approaching
    return {
      target: target, range: range, relSpeed: V.len(vrel), closingSpeed: closingSpeed,
      inRange: range <= (target.dockCaptureRadius || target.radius * 4),
      slowEnough: V.len(vrel) <= (target.dockMaxSpeed || 0.006)
    };
  }

  /* Latch the ship to the target. Captures the current offset in the
   * station's orbital frame so the relative position is preserved as the
   * station moves. */
  function dockShip(ship, target, sys, t, wantBerth) {
    var ts = bodyState(target, sys, t);
    /* Docking instantly ENDS any arrival, and this is the one place that
     * can be guaranteed to run for all of them: the rail's own last act is
     * to call this, but so is a save being loaded on top of a running
     * arrival, and so is anything that decides to skip the show. Left set,
     * `arrival` would have stepArrival dragging the hull back onto the rail
     * on the next frame, one frame after dockShip parked it. */
    if (ship) ship.arrival = null;
    if (ship) ship.padHold = null;
    /* Docked is the end of any departure, whatever the geometry says. */
    if (ship) ship.departed = null;

    /* A pad is not an orbital clamp. There is no orbital frame to express
     * an offset in — the thing is bolted to a planet — so the ship simply
     * sits on it, a few metres up, and rides round with the world. */
    if (target.surface) {
      ship.docked = target.id;
      /* Berthed, not parked on the roof. `height` survives as the fallback
       * for anything that has no bay geometry to place a berth in. */
      ship.dockOffset = { surface: true,
                          berth: (typeof wantBerth === 'number' && wantBerth >= 0) ? wantBerth : assignBerth(ship, target),
                          height: Math.max(0.006, target.radius * 0.05) };
      ship.thrust = V.zero();
      ship.throttle = 0;
      ship.angRate = { pitch: 0, yaw: 0, roll: 0 };
      ship.thrusterFuel = ship.thrusterCap;
      ship.fuelOut = false;
      refreshShip(ship);
      updateDockedShip(ship, sys, t);
      /* Parked, not stood on its tail. A berthed ship sits level with its
       * nose out toward the middle of the shed, which is how a thing that
       * has to be pushed back out is left. The old nose-up attitude was
       * from when a surface port was an open pad you took off vertically
       * from; leaving is a script now (see the launch clearance), and it
       * can stand the ship up itself. */
      var bs2 = berthState(target, sys, t, ship.dockOffset.berth);
      if (bs2) {
        ship.fwd = berthFacing(bs2.basis, bs2.off);
        ship.up = V.clone(bs2.basis.up);
        ship.right = V.cross(ship.fwd, ship.up);
      } else {
        var up = V.norm(V.sub(ship.pos, bodyPosition(target.parentBody, sys, t)));
        ship.fwd = V.clone(up);
        ship.right = anyPerpendicular(ship.fwd);
        ship.up = V.cross(ship.right, ship.fwd);
      }
      return;
    }

    /* IN A BERTH, not wherever the approach happened to end.
     *
     * This used to capture `ship.pos - station.pos` in the orbital frame and
     * freeze it, which is a perfectly good way to hold a ship still relative
     * to a moving station and a terrible description of being docked: the
     * hull stayed hanging in open space a few hundred metres off the hull it
     * was supposedly inside, while the market, the comms and the refuelling
     * all behaved as though it were parked on a deck. Astra, looking at it,
     * asked why a docked ship was floating in empty space and not parked in
     * the docking bay.
     *
     * The berth arithmetic needed nothing new — see berthState — so this is
     * now the same two lines the surface branch above runs, and a station
     * and a starport park a ship the same way for the same reasons.
     *
     * The captured offset is KEPT as the fallback. A station with no
     * modelled bay has no berth to put anything in, and holding position
     * off its side is the right answer there; it is only wrong when there
     * is a deck to stand on. */
    ship.docked = target.id;
    /* THE BERTH, IF THE CALLER KNOWS ONE. A ship that has just landed in a
     * bay is already in a bay, and re-deriving the answer from assignBerth
     * would pick it up and put it in a different one — a clean landing
     * ending in a teleport. Everything that does not know keeps the old
     * behaviour by passing nothing. */
    var oBerth = (typeof wantBerth === 'number' && wantBerth >= 0)
      ? wantBerth : assignBerth(ship, target);
    var obs = berthState(target, sys, t, oBerth);
    var basis = orbitalBasis(ts.pos, ts.vel);
    var rel = V.sub(ship.pos, ts.pos);
    var berthOut = null;
    if (obs) {
      ship.dockOffset = { station: true, berth: oBerth };
    } else {
      ship.dockOffset = {
        radial: V.dot(rel, basis.radial),
        prograde: V.dot(rel, basis.prograde),
        normal: V.dot(rel, basis.normal)
      };
    }
    ship.thrust = V.zero();
    ship.angRate = { pitch: 0, yaw: 0, roll: 0 };
    /* Reaction mass is topped up on the clamps, free. It is a bulk
     * commodity a station has in tanks and no reason to meter; the fuel
     * worth charging for, and worth the player thinking about, is the
     * hydrogen that crosses light years. */
    ship.thrusterFuel = ship.thrusterCap;
    ship.fuelOut = false;
    refreshShip(ship);

    /* BERTHED: move the hull into the bay FIRST, then work out which way it
     * is pointing from where it now is. `rel` is recomputed for the same
     * reason — it was measured from the approach position, and the ship is
     * no longer there.
     *
     * THE POSITION COMES FROM THE BERTH; THE ATTITUDE DOES NOT, and that
     * split is deliberate. The obvious thing is to take the pose wholesale
     * from the bay — nose along the berth's facing, up off the bay floor —
     * which is what a pad does and what this first tried. Three checks said
     * no, at ninety degrees each: a station's model +z is its ORBIT NORMAL,
     * so the bay floor is edge-on to the local vertical, and a ship stood on
     * it reads as lying on its side on every instrument in the cockpit.
     *
     * Those checks exist because of a real complaint — quit docked, come
     * back, and the attitude ladder reads ninety degrees of bank before you
     * have touched anything — and being level is the settled answer to it.
     * So level wins, and the nose gets the berth's facing flattened into
     * the horizontal plane: as much of the bay's own orientation as being
     * level leaves room for.
     *
     * WORTH A LOOK IN THE GAME. If the modelled bays turn out to have their
     * floors across the orbit normal rather than along it, the honest fix is
     * in the station models or in what the attitude indicator reads while
     * docked — not here. This is the conservative version: it puts the ship
     * in the bay, which is what was actually wrong, and changes nothing
     * about which way up a docked ship has read for the whole project. */
    if (obs) {
      updateDockedShip(ship, sys, t);
      rel = V.sub(ship.pos, ts.pos);
      berthOut = berthFacing(obs.basis, obs.off);
    }

    // Face the station on capture — cosmetic, but arriving nose-first and
    // ending up staring out into space would look wrong.
    /* Face the station on capture. The guard matters more than it looks:
     * if the ship is sitting exactly on the station's centre — which auto
     * -dock will not do but a script or a lucky approach can — then rel is
     * the zero vector, norm() of it is also zero, and the ship ends up with
     * a zero-length "forward". Nothing complains. Attitude integration
     * keeps it zero, the hull renders as a point, and anything that flies
     * along the nose (cruise, most obviously) silently stops moving the
     * ship at all. Fall back to the station's own prograde instead. */
    /* LEVEL FIRST, POINTING SECOND. The obvious construction — face the
     * station, then roll so up is as near the radial as it can be — is not
     * good enough, because it is only level when the nose happens to be
     * perpendicular to the radial. Approach a station from directly below it
     * and the nose IS the radial, at which point "as near as it can be" is
     * forty degrees off and the ship sits on the clamps cocked over.
     *
     * A berthed ship should be level whatever it flew in along, so up is the
     * radial outright and the nose gets whatever is left: the direction of
     * the station flattened into the horizontal plane. Being parked straight
     * matters more than aiming the nose exactly at the port. */
    /* THE UP REFERENCE IS NOT basis.radial. `orbitalBasis` takes absolute
     * position and normalises it, so its radial points away from the SYSTEM
     * ORIGIN — the star — not away from the planet the station is orbiting.
     * That is harmless for the dockOffset above, which only needs a
     * consistent frame that turns with the station, and it is quite wrong as
     * a local vertical: it left a berthed ship fifty-eight degrees off level
     * and reading three degrees of roll.
     *
     * orbitalBasisAt already answers this properly, against whatever body
     * actually dominates where the station is. */
    /* In a berth, the direction that means something is the berth's own —
     * out across the open floor of the bay. Off the side of a station with
     * no bay, it is back toward the thing holding you. Either way it is
     * flattened against the local vertical below, so the ship is level. */
    /* THE BAY WINS. Astra's call, 2026-09-14, after looking at it in the
     * game — which is exactly what the note above asked for.
     *
     * Everything below this was built to keep a berthed ship LEVEL against
     * the planet, because a station's model +z is its orbit normal and a
     * ship stood on a bay floor therefore reads as banked on the attitude
     * ladder. That is true, and the conclusion was backwards: the ladder was
     * answering a question you stopped asking the moment you docked. Keeping
     * the instrument happy cost the thing you can actually SEE, which is a
     * hull lying on its side in its own berth — measured at up = model +x,
     * ninety degrees out, at every station in the game.
     *
     * So a modelled berth gets the bay's own pose, the same three lines the
     * surface branch above runs and the same three arrivalPose ends on —
     * which also means the rail no longer snaps the hull to a different
     * attitude on its last frame. main.js reads the bay's up for the ladder
     * while you are berthed, so being level has moved to where it belongs:
     * the instrument, not the hull. */
    if (obs && berthOut) {
      ship.fwd = berthOut;
      ship.right = V.cross(ship.fwd, obs.basis.up);
      if (V.len(ship.right) < 1e-9) ship.right = anyPerpendicular(ship.fwd);
      ship.right = V.norm(ship.right);
      ship.up = V.norm(V.cross(ship.right, ship.fwd));
      updateDockedShip(ship, sys, t);
      return;
    }

    /* AND OFF THE SIDE OF A STATION WITH NO BAY, level still wins, because
     * there is no deck to be square to and the planet is the only reference
     * left. Everything from here down is that case. */
    var facing = berthOut || V.scale(rel, -1);
    var upRef = orbitalBasisAt(ts.pos, ts.vel, sys, t).radial;
    var flat = V.sub(facing, V.scale(upRef, V.dot(facing, upRef)));
    ship.fwd = V.len(flat) > 1e-9 ? V.norm(flat) : V.clone(basis.prograde);
    /* LEVEL, NOT ARBITRARY, and this line was a real bug for as long as
     * saves have existed.
     *
     * `anyPerpendicular` picks any vector at right angles to the nose. That
     * is fine for making a basis and terrible for making an ATTITUDE: the
     * roll it produces is whatever falls out of the arithmetic, so a ship on
     * the clamps sat at some random bank angle.
     *
     * Which nobody would mind, except that save.js re-docks on load —
     * restore() sets the saved fwd/up/right and then calls dockShip, which
     * lands here and throws the restored attitude away. Its own comment says
     * saves are made on a station's clamps "given when saves happen", and
     * main.js restores the autosave at boot. So the common path was: quit
     * docked, come back, and be lying on your side, with the attitude ladder
     * reading ninety degrees of bank before you had touched anything.
     *
     * circularOrbit already solved this for the spawn and its comment
     * describes the identical symptom. Same construction here: right from
     * fwd x radial puts UP along the local vertical, so a berthed ship is
     * level and its gear points at the planet. The fallback is only reachable
     * with the nose exactly along the radial, where "level" has no meaning. */
    ship.right = V.cross(ship.fwd, upRef);
    ship.right = V.len(ship.right) > 1e-9
      ? V.norm(ship.right) : anyPerpendicular(ship.fwd);
    ship.up = V.cross(ship.right, ship.fwd);
  }

  /* HER OWN HEIGHT ON HER GEAR, on top of whatever deck the berth reports
   * (2026-11-03). Astra: "the ship should sit about one half meter higher
   * on the landing gear". render.js hullFit stands a GEARED hull GEAR_LIFT
   * higher in her own frame (`gearLift`, metres) - the ground beside her,
   * her hangar's floor, her ramp's drop, her legs drawn telescoped to meet
   * it - so the berth has to carry her that much higher too, or the
   * renderer's legs push half a metre into a deck the sim never moved.
   *
   * It is a HULL term, not a port one. An earlier pass added it to
   * generate.js cappedStandoff, which lifted every hull at every berth -
   * the gearless ones (Mule, Long Haul, Cutter...) as well, which sit on
   * their bellies and would have hung half a metre over the deck - and
   * moved the number the deck work on the camera/cutaway branch reads as
   * "the berth's own deck". So berthState still says where the berth is,
   * and this says where THIS hull stands on it. Km, along the deck's up. */
  /* ON HER OWN GEAR, NOT THE FLEET'S (2026-11-03). Given the PORT, this is
   * no longer only the half metre: it is how far her centre stands over the
   * deck on her own gear (hullFit's `ground`, which carries the half metre
   * already), less the berth's `standoff`, which is where berthState puts a
   * centre. The standoff is one number for every hull — the fleet's
   * tallest half-height and a metre, capped at 0.012 of a port radius — so
   * at a 0.3 km station it is 3.6 m, and a Talon's feet are 4.8 m under her
   * centre: her gear stood 1.2 m into the deck. At a big station it is
   * 6.65 m, and she stood 2 m clear of it; the Tanker, drawn at 51 m on gear
   * 11.6 m tall, stood in it by five. Now each hull's feet are on the deck,
   * half a metre higher on her gear as before. Without a port (a caller
   * that does not know one) it is the half metre it always was. */
  function standLiftKm(ship, port) {
    var R = global.Render;
    if (!ship || !ship.hullId || !R || !R.hullFit) return 0;
    var f = R.hullFit(ship);
    var lift = f && f.gearLift > 0 ? f.gearLift / 1000 : 0;
    var Gen = global.Gen;
    if (!port || !f || typeof f.ground !== 'number' || !(f.ground < 0) || !Gen || !Gen.bayGeometry) return lift;
    /* GROUND PORTS TOO (2026-11-03). They kept the half metre while the
     * walkable hangar was thought to be fitted round her as she stood:
     * render.test's "surface, cut on at Harrow Deep: she starts in her
     * hangar" went red with her own stance there. Measured, the hangar was
     * never the cause - it is built in her own frame on her lifted gear
     * (Render.hangarSpec: floor at outsidePlan's floorY), so it moves with
     * her and its floor is where her feet are, which with this stance is
     * the bay's own deck. What went red was the test's camera: its yaw and
     * pitch are the world's until the first frame hands the boom to the
     * port's ground frame, and converted at that moment they pointed the
     * 5 m boom 70 degrees down, through the floor 2.3 m away. The test now
     * sets its shot in the ground's frame.
     *
     * AND SEA PADS (2026-12-23, Astra's playtest). They kept the half metre
     * for longer still - "nobody has measured her feet against its deck".
     * Astra rode the Sump's lift down at Farside Basin and saw the deck's
     * steel where the hangar floor should be, and the rig's own floor inside
     * the covered tube. Measured: the pad's stand IS bayGeometry's standoff
     * over the deck, as at any port, and every hull stood in the deck by the
     * difference, the Talon 3 m, the Sump 4.4, the Capital 29. The drawn
     * walk is laid from her feet, so it was under the rig's deck with her.
     * What stood on the old error moved with it: the painted cross and the
     * tube's girder deck (Render.seaPlatformMesh), the box the tube is cut
     * from (main.js seaWalkTubeCut), and the domes (seaDomeFits). */
    var g = Gen.bayGeometry(port);
    if (!g || !(g.standoff > 0)) return lift;
    return -f.ground / 1000 - g.standoff * (port.radius || 1);
  }
  /* A LONG HULL HOLDS FURTHER OFF THE SHUT DOORS (2026-12-24). The hold and
   * the threshold are set for the fleet's 25 m (doorClear), and a Capital
   * waiting there had her bow 60 m through the leaves. She stands back by
   * what is over, and the run in through the throat takes it up. In km, in
   * the port's own frame; null where there is nothing to stand back by. */
  function holdBack(port, berth, hull, leg, u, lev) {
    if (leg > 2) return null;
    var back = hull.l / 2 + DOOR_CLEAR_EXTRA_KM - doorClear(port) * (port.radius || 1);
    var path = back > 0.004 ? arrivalPath(port, berth) : null;
    if (!path || path.length < 2) return null;
    var ox = path[0].x - path[1].x, oy = path[0].y - path[1].y, oz = path[0].z - path[1].z;
    var ol = Math.sqrt(ox * ox + oy * oy + oz * oz);
    if (!(ol > 1e-9)) return null;
    /* Through a high wall door she goes in level and then down (`lev`, how
     * much of the level is behind her), and is all the way in before she
     * starts down: made up over the whole leg, a Carrier was still 60 m short
     * at the corner and her bow came down on the sill (2026-12-25). */
    var k = back * (leg < 2 ? 1 : 1 - (typeof lev === 'number' ? lev : u)) / ol;
    var hb = { x: ox * k, y: oy * k, z: oz * k };
    /* LEVEL THROUGH A DOOR IN A TILTED WALL (2026-12-25). The Syndicate yards'
     * throats lean, and the way in to them comes down at 22 degrees to the
     * stand. A long hull lies level on it, so her bow was in the doorway while
     * the rest of her was still high, and it took the top of the frame with
     * it: the Carrier for up to 3 s at yards of 1.8 to 3 km, which have the
     * room (measured, every 100 m of radius). She is down at her stand's
     * height by the threshold and goes in along the floor. */
    if (typeof lev !== 'number' && Math.abs(oz) > 1e-6 * ol && Math.abs(Math.asin(oz / ol)) < DIVE_MIN && path[3]) {
      var a = path[leg], b = path[leg + 1], r = port.radius || 1;
      var over = (path[3].z - (a.z + (b.z - a.z) * u)) * r - hb.z;
      hb.z += over * (leg < 1 ? u : 1);
    }
    return hb;
  }
  /* arrivalPose for THIS ship: the same rail, carried her stand height up
   * off it the whole way, so the hand-over to the berth (dockShip, then
   * updateDockedShip) does not pop her half a metre at the end of the ride
   * and the pull-in measures from where she is actually drawn. */
  function shipArrivalPose(ship, port, sys, t, berth, el, out, placeOnly) {
    var hull = railHull(ship, port);
    var pose = arrivalPose(port, sys, t, berth, el, out, hull);
    if (!pose) return pose;
    var b = null, lift = hull.rise || 0;
    if (lift) {
      b = portBasis(port, sys, t);
      if (b && b.up) pose.pos = V.addScaled(pose.pos, b.up, lift);
    }
    var orbit = !port.surface && !port.seaPlatform;
    var hb = orbit ? holdBack(port, berth, hull, pose.leg, pose.u, pose.lev) : null;
    if (hb) {
      b = b || portBasis(port, sys, t);
      pose.pos = V.addScaled(V.addScaled(V.addScaled(pose.pos, b.east, hb.x), b.north, hb.y), b.up, hb.z);
    }
    if (orbit && !placeOnly) {
      holdDoors(pose.gates, port, berth, hull, el, !!out);
      pose.push = flyPush(port, berth, el, !!out, pose, b || portBasis(port, sys, t));
    }
    return pose;
  }

  /* How hard her thrusters are at it along her nose, -1 to 1: what she is
   * gaining or losing in way, off the way itself. Nothing on a lift, which
   * carries her. Backwards in time is the same change of speed, so `out`
   * needs no turning round. */
  var PUSH_DT = 0.2;
  function flyPush(port, berth, el, out, pose, b) {
    if (!b || pose.ride === 'ride' || pose.ride === 'board' || pose.ride === 'alight' || pose.legId === 'lift' || pose.legId === 'pad') return 0;
    var path = arrivalPath(port, berth), LEGS = legsFor(port, berth), tot = arrivalTotal(port, berth);
    if (!path || path.length < LEGS.length || el < PUSH_DT || el > tot - PUSH_DT) return 0;
    var p = railPoint(port, path, LEGS, el - PUSH_DT).loc, q = railPoint(port, path, LEGS, el).loc, n = railPoint(port, path, LEGS, el + PUSH_DT).loc;
    var k = (port.radius || 1) / (PUSH_DT * PUSH_DT * FLY_ACC);
    var a = (p.x - 2 * q.x + n.x) * k * V.dot(pose.fwd, b.east) + (p.y - 2 * q.y + n.y) * k * V.dot(pose.fwd, b.north) +
            (p.z - 2 * q.z + n.z) * k * V.dot(pose.fwd, b.up);
    return Math.max(-1, Math.min(1, a));
  }

  /* Recompute a docked ship's world position/velocity from wherever its
   * target is right now. Call this every frame instead of advanceShip while
   * ship.docked is set. */
  function updateDockedShip(ship, sys, t) {
    var target = sys.byId[ship.docked];
    /* A NO-OP FOR A SHIP THAT IS NOT DOCKED, rather than a TypeError.
     * `bodyState` dereferences `body.id` on its first line, so calling this
     * on a ship whose `docked` is null threw from two frames deep with a
     * stack that named neither the caller nor the reason. There is now one
     * more way to be not-docked than there used to be — being carried in on
     * the arrival rail — and any caller that gets the state wrong deserves
     * to do nothing, not to crash. */
    if (!target) return;
    var ts = bodyState(target, sys, t);

    if (target.surface) {
      /* In a berth in the hangar at the bottom of the shaft, riding round
       * with the world. The berth is derived from the SAME table the mesh
       * is built from (Gen.bayGeometry / Gen.berthOffset), so the ship
       * stands on the floor that is drawn rather than near it. */
      var bs = berthState(target, sys, t, ship.dockOffset && ship.dockOffset.berth);
      if (bs) {
        /* Her stand height over the berth (standLiftKm): every frame, so a
         * save made docked before the lift loads at the new height on its
         * first frame - nothing about it is stored. */
        ship.pos = bs.basis && bs.basis.up ? V.addScaled(bs.pos, bs.basis.up, standLiftKm(ship, target)) : bs.pos;
        ship.vel = bs.vel;
        /* ON A SEA PAD SHE TURNS WITH THE WORLD TOO (2026-11-02). Her
         * attitude was set once, at dockShip, and held in absolute space
         * while the berth went round with the world: a day later she stood
         * on her tail on the pad. At a platform that also turns the deck
         * she walks out onto - the walk's plan is drawn in her frame and
         * stands on the rig only while she faces the hub (walk.js
         * seaLayout) - so here she is re-faced every frame, the same way
         * dockShip faces her. (Every other surface port has the same drift;
         * left as it is, and said so in the CHANGELOG.)
         *
         * EVERY SURFACE PORT NOW (2026-11-03). The drift the note above
         * left alone is the same bug at a shaft hangar: a hull berthed at
         * dusk was lying across her own berth by midnight and nose-down
         * into the floor by dawn, because the hangar turned with the world
         * and she did not. dockShip already faces every surface berth with
         * berthFacing, so re-facing every frame is the same pose held, not a
         * new one. */
        if (bs.basis) {
          ship.fwd = berthFacing(bs.basis, bs.off);
          ship.up = V.clone(bs.basis.up);
          ship.right = V.cross(ship.fwd, ship.up);
        }
        return target;
      }
      // Fallback: no bay geometry available, so sit on the pad itself.
      var host = bodyState(target.parentBody, sys, t);
      var up = V.norm(V.sub(ts.pos, host.pos));
      ship.pos = V.addScaled(ts.pos, up, ship.dockOffset.height);
      ship.vel = V.clone(ts.vel);
      /* Nose up, as dockShip stood her - and kept up as the world turns
       * (2026-11-03), rather than left pointing where up was at docking. */
      if (ship.fwd && V.dot(ship.fwd, up) < 0.999999) {
        var keepR = V.sub(ship.right || anyPerpendicular(up), V.scale(up, V.dot(ship.right || up, up)));
        ship.fwd = V.clone(up);
        ship.right = V.len(keepR) > 1e-6 ? V.norm(keepR) : anyPerpendicular(up);
        ship.up = V.cross(ship.right, ship.fwd);
      }
      return target;
    }

    var off = ship.dockOffset;

    /* Berthed inside the station, which is now the ordinary case. Recomputed
     * from `t` every frame exactly like the surface branch above, so a hull
     * parked in a bay that turns goes round with it rather than being left
     * behind by its own station. */
    if (off && off.station) {
      var sbs = berthState(target, sys, t, off.berth);
      if (sbs) {
        ship.pos = sbs.basis && sbs.basis.up ? V.addScaled(sbs.pos, sbs.basis.up, standLiftKm(ship, target)) : sbs.pos;
        ship.vel = sbs.vel;
        return target;
      }
      /* The model went away under us — a library swapped in the hull viewer,
       * or a save made against a build that had one. Sit on the station's
       * centre-line rather than at the origin of the universe, and let the
       * next dock re-derive a real offset. */
      ship.pos = V.clone(ts.pos);
      ship.vel = V.clone(ts.vel);
      return target;
    }

    var basis = orbitalBasis(ts.pos, ts.vel);
    var offset = V.add(V.add(V.scale(basis.radial, off.radial), V.scale(basis.prograde, off.prograde)),
                       V.scale(basis.normal, off.normal));
    ship.pos = V.add(ts.pos, offset);
    ship.vel = V.clone(ts.vel);
    return target;
  }

  /* Push away with a small separation velocity along the current offset
   * (i.e., straight out from the station) so undocking never immediately
   * re-triggers capture. */
  /* ---- THE ARRIVAL, ANIMATED ---------------------------------------------
   * `dockShip` and `undockShip` have always been scripts — one runs a hull
   * into a berth off the side of the shed, the other runs it back to the
   * foot of the shaft and stands it on its tail. Both executed in a single
   * frame, so the script was something you could read in the source and
   * never see. This plays it.
   *
   * IT IS A RAIL, in the sense doctrine 3 means: a closed-form path
   * parameterised by elapsed time, not an integration. The ship is not
   * flying here and nothing is pushing it — a cargo lift and a traverser
   * are moving it, and those move at a known rate along a known line. The
   * only correct model of a hull on a traverser is a scripted one.
   *
   * The instant versions are DELIBERATELY LEFT INTACT as the rail's
   * endpoint, and that is what keeps this additive. `save.js` re-docks on
   * load, and three tests dock directly; if docking had become a
   * multi-second animation, loading a save would have dropped the player
   * into the middle of a lift ride and those tests would have run their
   * guard loops to exhaustion waiting for a state that arrives eighteen
   * seconds later. So: `beginArrival` starts the show, `stepArrival` runs
   * it, and the last thing it does is call the same `dockShip` everything
   * else already calls. Nothing that docks today behaves differently
   * unless it opts in.
   *
   * The frame is the one `berthOffset` and `berthState` already use:
   * mouth-relative, in pad radii, x along east, y along north, z along up.
   * Reusing it rather than inventing a second one is house rule 6 — the
   * lining and the void came apart last time a dimension was derived
   * twice. */

  /* Seconds per leg, at 1x. These are sim seconds because doors and lifts
   * are world events, not presentation — but see the warp clamp in main.js:
   * at 500x the whole arrival would resolve inside one frame, which is the
   * same bug the weapon cooldowns had. */
  var ARRIVAL_LEGS = [
    /* Handover. The autopilot's last metres, nose still where flight left
     * it, so the cut from flying to being carried is not a snap. */
    { id: 'approach', dur: 3.0, apron: 1, inner: 1, lift: 0, bay: 1 },
    /* On the apron with the doors coming open under the hull. The car is
     * already staged 1.4 below flush — it cannot BE flush while the leaves
     * are shut, because at flush its deck occupies their slot. That
     * interlock is mechanical and it is the model's, not mine. */
    { id: 'pad', dur: 2.5, apron: 0, inner: 1, lift: 0, bay: 1 },
    /* Down the shaft. The car stays level; the shaft is what is inclined. */
    { id: 'descend', dur: 6.0, apron: 1, inner: 1, lift: 1, bay: 1 },
    /* Off the car, through the inboard gate, onto the traverser. */
    { id: 'traverse', dur: 4.0, apron: 1, inner: 0, lift: 1, bay: 1 },
    /* Across to the assigned bay and onto the stand. */
    { id: 'berth', dur: 3.0, apron: 1, inner: 1, lift: 1, bay: 0 }
  ];

  /* From `descend` onward the hull is under the doors, so this is the leg
   * at which the sky stops being a thing that exists. main.js reads it
   * rather than hardcoding an index. */
  var ARRIVAL_ENCLOSED_FROM = 2;

  /* ---- AND AT A SEA PLATFORM (2026-11-02) ---------------------------------
   *
   * No shaft and no traverser: a pad under a dome. Five slots like the
   * shed's (see seaPath): held over the dome, at its open crown, a few
   * metres over the stand, on the stand, on the stand. `dome` is the dome
   * over THIS pad, 1 open and 0 shut, posed exactly as the shed's gates
   * are (mixGate: it moves at the start of the leg that wants it moved).
   *
   * THE DOME IS OPEN FOR THE WHOLE OF THE WAY DOWN and only starts to shut
   * on `seal`, when the hull is already standing on the deck. It is open
   * on `approach` too, because a ship is only put on this rail by the pad
   * capturing it, and the capture is inside the envelope where traffic
   * control has already opened it (Sim.seaDomeTargets) - so the dome is
   * never asked to open with a hull on top of it, nor to close over one
   * that is still in the air.
   *
   * Run backwards it is the departure (undockShip): sat on the stand
   * while the petals swing open (`seal`, reversed), lifted off, up through
   * the crown, and handed over held above it. */
  var SEA_LEGS = [
    { id: 'approach', dur: 3.0, apron: 1, inner: 1, lift: 0, bay: 1, dome: 1 },
    { id: 'descend', dur: 5.0, apron: 1, inner: 1, lift: 0, bay: 1, dome: 1 },
    { id: 'settle', dur: 2.0, apron: 1, inner: 1, lift: 0, bay: 1, dome: 1 },
    { id: 'seal', dur: 4.0, apron: 1, inner: 1, lift: 0, bay: 1, dome: 0 },
    { id: 'berth', dur: 1.0, apron: 1, inner: 1, lift: 0, bay: 0, dome: 0 }
  ];
  /* The hold over the crown, and how far above the stand the descent leg
   * ends before the hull is set down: km. */
  var SEA_HOLD_KM = 0.090;
  var SEA_FLARE_KM = 0.012;

  /* ---- and the same show in orbit ---------------------------------------
   *
   * A station has no shaft and no lift, so the legs above do not describe
   * it — but the SHAPE is the same and so is every piece of machinery
   * underneath: waypoints in the port's own mouth-relative frame, eased
   * per leg, gates posed as numbers, one flag saying when the sky stops.
   * Only the table and the waypoints differ.
   *
   * THE ROUTE IS THE ART'S. Every orbital model declares, per berth, a
   * throat floor with a `normal`, a set of outer doors outboard of it and
   * an inner gate inboard (see Gen.berthApertures). So the arrival is a
   * straight line along that normal: hold off the doors, they run back,
   * you are drawn in through the throat, they close behind you, and the
   * inner gate opens onto the concourse. Nothing here decides where a
   * station's door is — it is measured off the model every time.
   *
   * A station whose model declares no berths (the city ports) has no
   * throat to be drawn down, and gets the hall instead: in through the
   * hatch on the hub axis and across to a stand. Same table, different
   * waypoints, which is the whole point of keeping the two apart. */
  /* THE PAUSES ARE AS LONG AS WHAT SHE WAITS FOR (2026-12-27). Astra's
   * decision: shorter pauses in the ride through a station, and the lifts at
   * the speed they had. Measured at 20 designs, a small ship stood still for
   * 10 s of an 85 s ride and at worst for 20, and most of that was in front
   * of a gate that had finished moving: a gate runs in about a second
   * (GATE_RUN_S) and its leg was 2.5 or 3. The legs she stands still for are
   * now the gate's run and a beat, and the gate runs as fast as it did. The
   * lock is still a lock: the outer doors are shut before the inner gate
   * starts. */
  var GATE_RUN_S = 1.0;            // s a gate takes, as holdDoors has it (DOOR_RUN)
  var GATE_LEG_S = 1.2;            // ... and the leg she stands still in for it
  var ORBITAL_LEGS = [
    /* Lined up on the berth, station-keeping, doors shut in front of you. */
    { id: 'lineup', dur: 3.0, apron: 1, inner: 1, lift: 1, bay: 1 },
    /* The outer doors run back. The hull holds at the threshold — it does
     * not move into a hole that is not open yet, which is the same
     * mechanical interlock the surface apron has. */
    { id: 'open', dur: GATE_LEG_S, apron: 0, inner: 1, lift: 1, bay: 0 },
    /* Drawn in through the throat. Past the door plane the station is
     * over you and the sky is gone. */
    { id: 'enter', dur: 5.0, apron: 0, inner: 1, lift: 1, bay: 0 },
    /* Onto the stand, and the outer doors close behind. */
    { id: 'settle', dur: GATE_LEG_S, apron: 1, inner: 1, lift: 1, bay: 0 },
    /* The inner gate opens. Nothing moves; this leg exists so the last
     * thing the arrival does is show you what you have arrived INSIDE of,
     * down the corridor, rather than ending on a shut door. */
    { id: 'admit', dur: GATE_LEG_S, apron: 1, inner: 0, lift: 1, bay: 0 }
  ];

  /* THROUGH A HEAVY BAY TO A SMALL ONE (2026-10-17). Astra: "passing
   * internal elevator shafts in ring station; the ship passes thru the wall
   * instead of waiting for doors to open and then sitting on the elevator
   * pad."
   *
   * The five-leg table above ran the whole route through the hull in its
   * `enter` leg, so the hull crossed the heavy bay's INNER gate before
   * `admit` had opened it — and the converter's route, string-pulled to
   * one corner, ran diagonally from the L stand to the bottom of the ring's
   * lift, through the shaft wall rather than down the shaft.
   *
   * So a routed arrival is an airlock cycle followed by a ride: in to the
   * heavy bay's stand, the outer doors close behind, THEN the inner gate
   * opens, then straight down the lift onto its pad (where there is one —
   * see liftRide), a beat at rest on the pad, then across to the bay. The
   * inner gate shuts overhead as the transfer starts. A departure is this
   * table run backwards, so the gate opens before the hull rises into it.
   *
   * The first three legs are the five-leg table's, unchanged, so the door
   * choreography and ORBITAL_ENCLOSED_FROM mean the same thing in both. */
  /* THE CAR RIDES WITH THE SHIP (2026-10-17). Astra: "we need the car to
   * ride with the ship." The ring's heavy bay is a vertical well: the stand
   * is just inside the outer doors, and the lift platform waits at the
   * bottom of the well, flush in the floor hatch. So after the airlock the
   * hull sinks down the well onto the platform (`board`), and the platform
   * carries it down the shaft (`lift`) — the two offsets come from the same
   * eased number, so the hull cannot drift off the pad. Where a model has
   * no car under its heavy bay, board/lift/pad are zero-length.
   * See liftRide and carAt. */
  var ORBITAL_ROUTED_LEGS = [
    { id: 'lineup',   dur: 3.0, apron: 1, inner: 1, lift: 1, bay: 1 },
    { id: 'open',     dur: GATE_LEG_S, apron: 0, inner: 1, lift: 1, bay: 0 },
    { id: 'enter',    dur: 5.0, apron: 0, inner: 1, lift: 1, bay: 0 },
    { id: 'settle',   dur: GATE_LEG_S, apron: 1, inner: 1, lift: 1, bay: 0 },
    { id: 'admit',    dur: GATE_LEG_S, apron: 1, inner: 0, lift: 1, bay: 0 },
    { id: 'board',    dur: 6.0, apron: 1, inner: 0, lift: 1, bay: 0 },
    { id: 'lift',     dur: 6.0, apron: 1, inner: 0, lift: 1, bay: 0 },
    { id: 'pad',      dur: 0.6, apron: 1, inner: 0, lift: 1, bay: 0 },
    { id: 'transfer', dur: 8.0, apron: 1, inner: 1, lift: 1, bay: 0 }
  ];
  /* Leg indices the rest of the rail reads by number. Slot k is where leg k
   * starts, so the path has one more slot than the table has legs. */
  var ROUTED_BOARD_LEG = 5, ROUTED_LIFT_LEG = 6, ROUTED_TRANSFER_LEG = 8;

  /* Where the car is, 0 at the top of its travel (where it was modelled)
   * and 1 at the bottom, at this point in a routed arrival. It waits at the
   * top until the hull has boarded, rides down WITH it, and once the hull
   * is halfway along the spoke — clear of the shaft — goes back up empty,
   * so it is home when the rail ends. A departure is this run backwards:
   * the empty car comes down to meet the hull, and carries it up. */
  function carAt(leg, u) {
    if (leg < ROUTED_LIFT_LEG) return 0;
    if (leg === ROUTED_LIFT_LEG) return u;
    if (leg < ROUTED_TRANSFER_LEG) return 1;
    return u < 0.5 ? 1 : 1 - ease((u - 0.5) * 2);
  }

  /* WHERE A YARD CARRIAGE IS, 0 home in its storage level and 1 down in the
   * hall: it comes down to the hall while she drives across it to the
   * foot of its incline (the transfer's first phase, so it arrives as she
   * does and its leaves stay shut until it moves), and carries her home on
   * the ride phase - the same eased fraction ridePoint moves her by, so the
   * deck and the hull cannot part. */
  function carriageAt(phs, leg, u, t) {
    if (leg !== ROUTED_TRANSFER_LEG || !phs) return 0;
    /* Down by the time she is two thirds of the way across, not as she
     * arrives: measured on yard-m, a carriage still settling (f 0.93-0.97)
     * met her at its own doorway. */
    if (t < phs.d1) return ease(Math.min(1, t / (phs.d1 * 0.65)));
    var t0 = phs.d1 + RIDE_SETTLE;
    if (t < t0) return 1;
    if (t < t0 + phs.run) return 1 - ease((t - t0) / phs.run);
    return 0;
  }

  /* `enter` is the leg that crosses the door plane. */
  var ORBITAL_ENCLOSED_FROM = 2;

  /* WHERE THE ARRIVAL STARTS, and why it stopped being a plain constant.
   *
   * ORBITAL_HOLD_LEAD is in station radii, which was right when every
   * station was about a kilometre across. At STATION_SCALE 3.5 the largest
   * are 11 km in radius, so 0.45 radii put the hold point FIVE KILOMETRES
   * off the doors — and the run-in leg, clamped to twelve seconds, crossed
   * it at a peak of 761 m/s. A hull does not approach a berth at Mach two.
   *
   * The hold point is a station-keeping position a few hundred metres off
   * the doors; that is a real distance, and it should read the same at
   * every station rather than growing with the hull behind it. So the
   * fraction is capped in kilometres. Small stations are unaffected — at
   * 2.1 km radius the cap is looser than the fraction — and the largest
   * hold at 1.5 km instead of 5.
   *
   * BOTH CALLERS GO THROUGH HERE, and that is the point. The other one
   * carves the approach corridor through the occupancy grid, and a corridor
   * carved shorter than the hold point leaves a ship on final approach
   * outside the cut and therefore inside a wall — which the note over that
   * carve has warned about since it was written. One function, one answer. */
  var HOLD_LEAD_MAX = 1.5;        // km

  function holdLead(port) {
    var r = (port && port.radius) || 1;
    return Math.min(ORBITAL_HOLD_LEAD, HOLD_LEAD_MAX / r);
  }

  /* How far outside the doors the rail picks you up, in station radii.
   * About 95 m at the smallest station and 500 m at the largest — far
   * enough that the handover is an approach rather than a jump cut, close
   * enough to be well inside the docking envelope, which is four radii. */
  var ORBITAL_HOLD_LEAD = 0.45;

  /* WHICH TABLE. Decided here and nowhere else, for the same reason
   * bayGeometry decides which geometry table applies: a caller that
   * answered this question itself would be the second opinion that puts
   * the doors on one schedule and the hull on another. */
  /* HOW LONG EACH LEG TAKES, WHICH IS NOT A CONSTANT ONCE STATIONS DIFFER
   * IN SIZE BY A FACTOR OF FIVE.
   *
   * The waypoints are in station radii, so raising STATION_SCALE to 3.5
   * multiplied every distance the arrival covers without touching the clock
   * it covers them on. Measured straight after that change: the run-in leg
   * crossed 4.5 km in three seconds at the largest station — fifteen
   * hundred metres a second, threading a hangar. The whole arrival averaged
   * 125-394 m/s where it used to average 8-45.
   *
   * So the two legs that TRAVEL get their duration from the distance they
   * have to cover, at a speed that reads right, and the ones that do not —
   * the doors running back, the hull settling, the inner gate opening — keep
   * the times they had. Those are ceremony, and ceremony does not take
   * longer because the building is bigger.
   *
   * THE CLAMPS ARE WHAT MAKE IT A GAME RATHER THAN A COMMUTE. Without a
   * ceiling the largest station would open with a hundred-second cutscene;
   * without a floor the smallest would snap. Inside the clamps the speed is
   * honest, and at the ceiling it rises — which is the right way round,
   * because a ship closing on a structure twenty-two kilometres across
   * SHOULD be moving.
   *
   * Cached per port: arrivalPose asks for this every frame of the sequence,
   * and orbitalPath costs a berth lookup and a bay solve. */
  var RUN_IN_SPEED = 0.10;        // km/s, the leg from the hold to the gate
  var THREAD_SPEED = 0.04;        // km/s, the leg from the gate to the stand

  /* ---- SHE FLIES THE WAY, AND SLOWS FOR ITS JUNCTIONS (2026-12-25) --------
   * Astra's design: a ship going through a station flies herself, on her own
   * autopilot, facing the way she is moving, with room to turn at every
   * junction, up and down as well as to either side.
   *
   * A drive between two stops was one ease over its whole length, so she was
   * at her fastest in the middle of it whatever was there: 90 to 200 m/s
   * round a corner that takes her 2.7 s to turn for. She crabbed out of every
   * one, up to 616 m of a ride side on (measured, 20 designs, 23 hulls).
   *
   * So a drive has a speed at every place on it. On the straight she gathers
   * way and sheds it at FLY_ACC; round a curve she goes no faster than her
   * nose can come round with it; at a corner with no room for a curve she
   * stops, turns on the spot and goes on. A stretch shorter than FLY_SLIDE is
   * a step aside and she takes it on her thrusters without turning for it.
   * The last FLY_LAND of a drop on to a deck, and the first of a climb off
   * one, is a landing: level, on her gear.
   *
   * `flyTime` is asked before the corners are rounded (that reads the
   * station's walls, and a timetable should not), so it takes every corner as
   * a stop and books FLY_BOOK of that: the ways as flown come out between 0.64
   * and 0.95 of it over seven designs. What is flown is fitted to what was
   * booked. */
  var FLY_ACC = 0.08, FLY_MAX = 0.25;          // km/s2 and km/s
  var FLY_SLIDE = 0.03, FLY_LAND = 0.15;                      // km
  var FLY_LEAD = 1.7;                         // she looks into a turn before it and is out of it after: how much quicker than her nose the way may bend
  var FLY_KEEP = 0.36;                        // of a stretch she faces, how much a curve may take from either end: the rest is straight, and long enough to be faced
  var FLY_BOOK = 0.82;
  var FLY_STEP = 0.010;                       // km between looks on a straight
  var FLY_STEEP = 1.0;                        // rad: a stretch this steep at either end of a drive is a landing
  var FLY_MEMO = {}, flyCount = 0;
  var ASIDE = 0, FACED = 1, LANDING = 2;
  function flyWay(pl, r, lands, corners) {
    var key = r + '|' + (lands || 0) + (corners ? 'c' : ''), i, k;
    for (i = 0; i < pl.length; i++) key += '|' + pl[i].x + ',' + pl[i].y + ',' + pl[i].z + (corners ? ',' + pl[i].c : '');
    if (FLY_MEMO[key]) return FLY_MEMO[key];
    if (++flyCount > 400) { FLY_MEMO = {}; flyCount = 1; }
    var P = pl.filter(function (p, j) { return !(corners && p.c < 0) || !j || j === pl.length - 1; });
    function dir(a, b) {
      var x = b.x - a.x, y = b.y - a.y, z = b.z - a.z, l = Math.sqrt(x * x + y * y + z * z);
      return { x: x / (l || 1), y: y / (l || 1), z: z / (l || 1), l: l * r };
    }
    function between(a, b) { return Math.acos(Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z))); }
    var S = [];
    for (i = 1; i < P.length; i++) { var d = dir(P[i - 1], P[i]); d.a = P[i - 1]; d.b = P[i]; if (d.l > 1e-7) S.push(d); }
    S.forEach(function (q, j) {
      var steep = Math.abs(Math.asin(Math.max(-1, Math.min(1, q.z)))) > FLY_STEEP;
      q.face = q.l >= FLY_SLIDE;
      if (steep && lands & 1 && !j) q.up = FLY_LAND;
      if (steep && lands & 2 && j === S.length - 1) q.down = FLY_LAND;
      if ((q.up || q.down) && q.l < FLY_LAND + FLY_SLIDE) q.face = false;
    });
    /* What a place on it is to her nose: a step aside, a way to face, or part
     * of a landing. */
    function kind(q, km) { return (q.up && km < q.up) || (q.down && q.l - km < q.down) ? LANDING : q.face ? FACED : ASIDE; }
    /* What she looks at along the way: { x, y, z, v: no faster than, wait }. */
    var W = [], faced = null;
    function put(p, face, v, wait) { W.push({ x: p.x, y: p.y, z: p.z, face: face, v: v === undefined ? FLY_MAX : v, wait: wait || 0 }); }
    if (S.length) put(S[0].a, kind(S[0], 0), 0);
    S.forEach(function (q, j) {
      var next = S[j + 1], c0 = q.cut || 0, c1 = 0;
      var turn = next ? between(q, next) : 0;
      if (corners && next && q.b.c > 0) c1 = Math.min(q.b.c * r, q.l * (q.face ? FLY_KEEP : 0.5), next.l * (next.face ? FLY_KEEP : 0.5));
      var go = q.l - c0 - c1, n = Math.max(1, Math.min(400, Math.ceil(go / FLY_STEP)));
      if (q.face) faced = q;
      for (k = 1; k <= n; k++) {
        var f = (c0 + go * k / n) / q.l;
        put({ x: q.a.x + (q.b.x - q.a.x) * f, y: q.a.y + (q.b.y - q.a.y) * f, z: q.a.z + (q.b.z - q.a.z) * f }, kind(q, f * q.l));
      }
      if (!next) { W[W.length - 1].v = 0; return; }
      if (c1 > 1e-6) {
        next.cut = c1;
        var A = { e: q.a.x, n: q.a.y, u: q.a.z }, B = { e: q.b.x, n: q.b.y, u: q.b.z }, C = { e: next.b.x, n: next.b.y, u: next.b.z };
        var was = q, last = W[W.length - 1];
        for (k = 1; k <= 12; k++) {
          var g = cutCorner(A, B, C, q.l, next.l, c1, k / 12), p = { x: g.e, y: g.n, z: g.u };
          var now = dir(last, p), by = Math.max(1e-4, between(was, now)), R = now.l / by;
          var v = Math.min(FLY_MAX, FLY_LEAD * TURN_RATE / 1.5 * R, Math.sqrt(FLY_ACC * R));
          if (W[W.length - 1].v > v) W[W.length - 1].v = v;
          put(p, ASIDE, v);
          last = p; was = now;
        }
        if (next.face) faced = next;
      } else {
        /* On the spot. Her nose comes round here if the stretch ahead is one
         * she faces, from whichever she faced last. */
        var spin = next.face && faced ? between(faced, next) : 0;
        W[W.length - 1].v = turn > 0.35 || spin > 0.35 ? 0 : 0.01 + 0.19 * (1 - turn / 0.35);
        if (spin > 0.035) W[W.length - 1].wait = turnTime(spin, PLAIN_HULL) / FLY_LEAD;
      }
    });
    for (i = 1; i < W.length; i++) {
      W[i].d = dir(W[i - 1], W[i]).l;
      W[i].v = Math.min(W[i].v, Math.sqrt(W[i - 1].v * W[i - 1].v + 2 * FLY_ACC * W[i].d));
    }
    for (i = W.length - 2; i >= 0; i--) W[i].v = Math.min(W[i].v, Math.sqrt(W[i + 1].v * W[i + 1].v + 2 * FLY_ACC * W[i + 1].d));
    /* `in`: the moment she reaches a place; `t`: when she goes on from it. */
    var t = 0;
    for (i = 0; i < W.length; i++) {
      if (i) { var vv = W[i - 1].v + W[i].v; t += vv > 1e-6 ? 2 * W[i].d / vv : 2 * Math.sqrt(W[i].d / FLY_ACC); }
      W[i].in = t; t += W[i].wait; W[i].t = t;
    }
    return (FLY_MEMO[key] = { w: W, t: t });
  }
  function flyTime(pl, r, lands) { return FLY_BOOK * flyWay(pl, r, lands, false).t; }
  /* Where she is `x` (0..1) of the time through a drive, and what the place is
   * to her nose (ASIDE, FACED or LANDING). */
  function flyAt(pl, r, lands, x) {
    var W = flyWay(pl, r, lands, true), w = W.w, t = Math.max(0, Math.min(1, x)) * W.t, lo = 0, hi = w.length - 1;
    if (!w.length) return { loc: pl[0], face: ASIDE };
    while (lo < hi) { var m = (lo + hi) >> 1; if (w[m].t < t) lo = m + 1; else hi = m; }
    var b = w[lo], a = w[lo - 1];
    if (!a || t >= b.in) return { loc: { x: b.x, y: b.y, z: b.z }, face: b.face };
    /* Between two looks her speed changes evenly. */
    var dt = b.in - a.t, s = t - a.t, f = dt > 1e-9 ? s / dt : 1, vv = a.v + b.v;
    if (vv > 1e-6) f = (2 * a.v * f + (b.v - a.v) * f * f) / vv; else f = ease(f);
    return { loc: { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f }, face: b.face };
  }
  var RUN_IN_DUR = [3.0, 12.0];   // seconds, floor and ceiling
  var THREAD_DUR = [5.0, 20.0];
  var LEGS_CACHE = {};
  function legsKey(port, berth, role) { return port.id + '#' + berth + '@' + role + '|' + port.radius; }

  /* The lift is slower than a hull threading a throat — it is a platform
   * with a ship on it — and the transfer across the spoke deck is a
   * journey but no longer the whole route through the hull. */
  var LIFT_SPEED = 0.025;          // km/s
  var LIFT_DUR = [4.0, 20.0];
  var TRANSFER_DUR = [5.0, 40.0];

  function scaledLegs(port, berth) {
    var path = orbitalPath(port, berth || 0);
    if (!path || path.length < 5) return ORBITAL_LEGS;
    var routed = path.length === ORBITAL_ROUTED_LEGS.length + 1;
    var TABLE = routed ? ORBITAL_ROUTED_LEGS : ORBITAL_LEGS;
    var r = port.radius || 1;
    var span = function (a, b) {
      /* The transfer leg of a route through a heavy bay is its corners,
       * not the chord from the lift's foot to a stand across the hull. */
      var pts = (path.through && ((routed && a === ROUTED_TRANSFER_LEG) || (!routed && a === 2)))
        ? [path[a]].concat(path.through, [path[b]]) : [path[a], path[b]];
      var s = 0;
      for (var q = 1; q < pts.length; q++) {
        var dx = pts[q].x - pts[q - 1].x, dy = pts[q].y - pts[q - 1].y,
            dz = pts[q].z - pts[q - 1].z;
        s += Math.sqrt(dx * dx + dy * dy + dz * dz);
      }
      return s * r;
    };
    var fit = function (km, speed, lim) {
      return Math.max(lim[0], Math.min(lim[1], km / speed));
    };
    var out = [];
    /* A heavy bay with no car under it (every routed model but the ring)
     * has nothing to board, ride or sit on: those legs take no time at
     * all, rather than idling a hull at the L stand. */
    var B = ROUTED_BOARD_LEG, LL = ROUTED_LIFT_LEG, T = ROUTED_TRANSFER_LEG;
    var boardKm = routed ? span(B, B + 1) : 0;
    var liftKm = routed ? span(LL, LL + 1) : 0;
    /* A lift the route rides THROUGH the hull, rather than the car under
     * the heavy bay: the transfer leg stops on it, rides it, gets off. */
    var phases = routed ? routePhases(path, r) : null;
    for (var i = 0; i < TABLE.length; i++) {
      var L = TABLE[i], dur = L.dur;
      if (L.id === 'lineup') dur = fit(span(0, 1), RUN_IN_SPEED, RUN_IN_DUR);
      /* DOWN ON TO A STAND JUST INSIDE ITS DOORS (the Syndicate yards' throats:
       * 34 m), she comes level in front of them, and that takes what it took. */
      else if (L.id === 'open' && !routed && span(2, 3) < 0.05 &&
               Math.abs(path[3].z - path[1].z) > 0.8 * span(1, 3) / r) dur = 2.5;
      else if (L.id === 'enter') {
        dur = fit(span(2, 3), THREAD_SPEED, THREAD_DUR);
        if (!routed && path.through) dur = Math.max(dur, flyTime([path[2]].concat(path.through, [path[3]]), r, 2));
      }
      else if (L.id === 'board') dur = boardKm > 1e-6 ? fit(boardKm, THREAD_SPEED, THREAD_DUR) : 0;
      else if (L.id === 'lift') dur = liftKm > 1e-6 ? fit(liftKm, LIFT_SPEED, LIFT_DUR) : 0;
      else if (L.id === 'pad') dur = liftKm > 1e-6 ? L.dur : 0;
      else if (L.id === 'transfer' && phases) dur = phases.total;
      else if (L.id === 'transfer') {
        dur = fit(span(T, T + 1), THREAD_SPEED, TRANSFER_DUR);
        if (path.through) dur = Math.max(dur, flyTime([path[T]].concat(path.through, [path[T + 1]]), r, 3));
      }
      if (dur === L.dur) { out.push(L); continue; }
      /* A COPY, never a mutation of the table — ORBITAL_LEGS is shared by
       * every station in the galaxy, and editing it in place would give the
       * last port asked the timings of every other one. */
      out.push({ id: L.id, dur: dur, apron: L.apron, inner: L.inner,
                 lift: L.lift, bay: L.bay });
    }
    return out;
  }

  /* THE RIDE (2026-10-16). Astra: "the ship should wait for elevators to
   * traverse their paths before continuing. The most efficient path is not
   * the one we want to see here."
   *
   * A route that takes a lift inside the hull (the converter's route.ride:
   * a cargo elevator between decks, not the ring's car under its heavy bay,
   * which has legs of its own) is walked in three phases on the transfer
   * leg rather than one glide: DRIVE to the car, RIDE - settle, the car
   * runs its whole shaft with the hull on it, settle - and DRIVE off to the
   * stand. Each phase starts and ends at rest. Null for a route with no
   * ride, which keeps the single glide.
   *
   * Carried across the 2026-10-25 merge onto the restored car legs: the
   * walked polyline is the transfer leg's, [path[T]].concat(through,
   * [path[T + 1]]), and path.rideAt indexes it.
   *
   * The car's own speed is a lift's, not a hull's: the run is timed to
   * take RIDE_DUR seconds clamped, because a two-kilometre shaft at
   * hull-threading speed would be a minute and a half of nothing. */
  var RIDE_SPEED = 0.08;           // km/s
  var RIDE_DUR = [6.0, 24.0];      // s, the run itself
  var RIDE_SETTLE = 0.8;           // s at each end: latch, then release (2.0 until 2026-12-27)
  var DRIVE_DUR = [2.0, 30.0];     // s, each drive phase
  function routePhases(path, r) {
    if (!path || !path.through || !(path.rideAt >= 1) || path.car) return null;
    var T = ROUTED_TRANSFER_LEG;
    if (path.length !== ORBITAL_ROUTED_LEGS.length + 1) return null;
    var pl = [path[T]].concat(path.through, [path[T + 1]]);
    /* EVERY LIFT ON THE WAY (2026-12-21, see extraRides): the route's own
     * ride, and any other lift the routed way goes up or down. */
    var rides = [{ k: path.rideAt, S: path.rideS, home: path.rideHome || 0, node: path.rideMover || null,
                   slab: path.rideSlab || 0, run: path.rideRun || null }];
    (path.rides || []).forEach(function (e) {
      rides.push({ k: e.at, S: e.S, home: e.home || 0, node: e.node, slab: e.slab || 0, run: e.run || null });
    });
    return phasesFor(pl, rides, 0, r, false);
  }
  /* The phases round ride `pv` of `rides` on polyline `pl`. A ride before
   * it is the whole of its drive up to the door (`pre`), walked the same
   * way: to that lift's door, a hold if its car is still coming, on, the
   * run, off. A ride after it is the whole of its drive away (`post`). So
   * however many lifts a way takes, she stops on each, each runs its whole
   * travel with her at rest on it, and each is sent ahead to meet her.
   * With one ride this is what it always was, to the number. */
  function phasesFor(pl, rides, pv, r, isPre) {
    var rd = rides[pv], k = rd.k;
    if (k + 1 >= pl.length) return null;
    function len(i0, i1) {
      var s = 0;
      for (var q = i0 + 1; q <= i1; q++) {
        var dx = pl[q].x - pl[q - 1].x, dy = pl[q].y - pl[q - 1].y, dz = pl[q].z - pl[q - 1].z;
        s += Math.sqrt(dx * dx + dy * dy + dz * dz);
      }
      return s * r;
    }
    function clamp(x, lim) { return Math.max(lim[0], Math.min(lim[1], x)); }
    var run = clamp(len(k, k + 1) / RIDE_SPEED, RIDE_DUR);
    /* THE CAR IS SENT FOR HER (2026-11-09). Astra: "The elevator pad on
     * the cargo lifts must be waiting for the ship by the time it gets
     * there." Each drive is split at the lift's door - the last corner
     * before the car, and the first after it - and the car is timed
     * against those: it leaves home so as to be at her end CAR_EARLY
     * seconds before she reaches the door, and if it cannot be (a long
     * shaft, a short drive) she HOLDS at the door until it is. After the
     * ride the car stays where she got off it, and is there when she
     * leaves: a departure is this run backwards, and nobody else rides it.
     * It is drawn there for as long as she is in the berth (carsLeft).
     *
     * Until 2026-12-27 it went home empty, and where that took longer than
     * her drive to the stand she was held on the stand for it, in and out:
     * up to 11 s at a medium cylinder. */
    var dA = k >= 1 ? k - 1 : 0, dB = Math.min(pl.length - 1, k + 2);
    /* The other rides, either side. One that ends on this car's boarding
     * corner, or starts on its alighting one, leaves no drive between: she
     * steps from deck to deck. */
    var before = [], after = [];
    rides.forEach(function (q, qi) {
      if (qi === pv) return;
      if (q.k < k) { before.push(q); if (q.k + 1 > dA) dA = k; }
      else { after.push(q); if (q.k < dB) dB = k + 1; }
    });
    var pre = before.length ? phasesFor(pl.slice(0, dA + 1), before, before.length - 1, r, true) : null;
    var post = after.length ? phasesFor(pl.slice(dB), after.map(function (q) {
      return { k: q.k - dB, S: q.S, home: q.home, node: q.node, slab: q.slab, run: q.run };
    }), 0, r, false) : null;
    /* Never less than she needs to slow for its junctions (flyTime). */
    function drive(i0, i1, lim, lands) {
      return Math.max(clamp(len(i0, i1) / THREAD_SPEED, lim), i1 - i0 > 1 ? flyTime(pl.slice(i0, i1 + 1), r, lands) : 0);
    }
    var d1a = k >= 1 ? drive(0, dA, DRIVE_DUR, 1) : 0;
    var d1b = dA < k || !before.length ? drive(dA, k, [1.0, DRIVE_DUR[1]], 2) : 0;
    var d2a = dB > k + 1 ? drive(k + 1, dB, [1.0, DRIVE_DUR[1]], 1) : 0;
    var d2b = dB < pl.length - 1 ? drive(dB, pl.length - 1, DRIVE_DUR, 2) : 0;
    if (dA === 0) d1a = 0;
    if (pre) d1a = pre.total;
    if (post) d2b = post.total;
    var S = rd.S, home = rd.home || 0, carGo = 0;
    if (S) {
      carGo = Math.abs(S[0] - home) > 1e-9 ? clamp(Math.abs(S[0] - home) * r / RIDE_SPEED, RIDE_DUR) : 0;
    }
    /* A car that is at her end already is nothing to wait for. */
    var wait = carGo > 0 ? Math.max(0, carGo + CAR_EARLY - d1a) : 0;
    var d1 = d1a + wait + d1b;
    var tPost = d1 + RIDE_SETTLE + run + RIDE_SETTLE + d2a;
    var d2 = d2a + d2b;
    return { pl: pl, r: r, k: k, dA: dA, dB: dB, d1a: d1a, wait: wait, d1b: d1b, d1: d1,
             run: run, d2a: d2a, d2b: d2b, d2: d2,
             carGo: carGo, S: S, home: home,
             node: rd.node, slab: rd.slab, runDir: rd.run, pre: pre, post: post, tPost: tPost,
             total: d1 + RIDE_SETTLE + run + RIDE_SETTLE + d2 };
  }
  var CAR_EARLY = 1.5;             // s the car is at her end before she reaches its door

  /* Where the ridden car is along its axis, `t` seconds into the transfer
   * leg of a riding route, or null when the route says nothing about it.
   * Pure, like ridePoint, so it runs backwards for a departure. */
  function moverAt(ph, t) {
    if (!ph || !ph.S) return null;
    var S = ph.S, home = ph.home;
    var tDoor = ph.d1a + ph.wait;                       // she leaves the door for the car
    var t0 = tDoor - CAR_EARLY - ph.carGo;              // the car leaves home
    if (t < tDoor - CAR_EARLY) {
      if (t <= t0 || !(ph.carGo > 0)) return t <= t0 ? home : S[0];
      return home + (S[0] - home) * ease((t - t0) / ph.carGo);
    }
    var tRide = ph.d1 + RIDE_SETTLE;
    if (t < tRide) return S[0];
    if (t < tRide + ph.run) return S[0] + (S[1] - S[0]) * ease((t - tRide) / ph.run);
    return S[1];
  }

  /* Every car this leg has called, and where each is: [{ node, s, slab }],
   * `slab` its whole travel when the renderer keeps it as a car (drawn by
   * a fraction of that) and 0 for a hoist (drawn by `s`). */
  function carsAt(ph, t, out) {
    if (!ph) return out;
    if (ph.pre) carsAt(ph.pre, t, out);
    var s = moverAt(ph, t);
    if (ph.node && s !== null) out.push({ node: ph.node, s: s, slab: ph.slab || 0 });
    if (ph.post) carsAt(ph.post, t - ph.tPost, out);
    return out;
  }

  /* The same, as the renderer takes them: { car: { node, f } | null, movers:
   * [{ node, s }] }, a slab drawn by the fraction of its travel and a hoist
   * by where it is. Without phases, every car this way uses at rest. */
  function carsCalled(path, ph, t) {
    var called = [], got = { car: null, movers: [] };
    if (!path.rideMover || !path.rideS || path.car || path.carriage) return got;
    if (ph) carsAt(ph, Math.max(0, t), called);
    else {
      called.push({ node: path.rideMover, s: path.rideHome || 0, slab: path.rideSlab || 0 });
      (path.rides || []).forEach(function (e) { called.push({ node: e.node, s: e.home || 0, slab: e.slab || 0 }); });
    }
    called.forEach(function (cq) {
      if (cq.slab > 0) { if (!got.car) got.car = { node: cq.node, f: Math.max(0, Math.min(1, cq.s / cq.slab)) }; }
      else got.movers.push({ node: cq.node, s: cq.s });
    });
    return got;
  }
  /* WHERE HER LIFTS WAIT WHILE SHE IS IN THE BERTH (2026-12-27): where she got
   * off them, which is where the ride in leaves them and the ride out finds
   * them. Null for a berth no lift goes to. */
  function carsLeft(port, berth) {
    if (!port || port.surface || port.seaPlatform) return null;
    var path = arrivalPath(port, berth), ph = path ? routePhases(path, port.radius || 1) : null;
    if (!ph) return null;
    var got = carsCalled(path, ph, ph.total);
    return got.car || got.movers.length ? got : null;
  }

  /* Where along the walked polyline the hull is, `t` seconds into the
   * transfer leg of a riding route. */
  function ridePoint(ph, t) {
    var g = ridePointOf(ph, t);
    /* WHOSE PHASE IT IS (2026-12-21). With more than one lift on the way,
     * 'board' may be her getting onto the hub slab while the hoist beyond
     * it is still running up to meet her - which is what sending a car
     * ahead means. `node` is the car the phase belongs to, so nothing
     * reads another lift's travel as this one moving under her
     * (lanes.test did, the day the second lift was first ridden). */
    if (g && g.node === undefined) g.node = ph.node || null;
    return g;
  }
  function ridePointOf(ph, t) {
    var pl = ph.pl, k = ph.k;
    /* The ride itself is the car's, and eased; a drive is hers to fly. */
    function walk(i0, i1, u) {
      var a = pl[i0], b = pl[i1];
      return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, z: a.z + (b.z - a.z) * u };
    }
    function drive(i0, i1, x, lands) {
      var g = flyAt(pl.slice(i0, i1 + 1), ph.r, lands, x);
      return { loc: g.loc, phase: 'drive', face: g.face };
    }
    /* Up to the lift's door, a hold there while the car comes (if it has
     * to), onto the car; the ride; off it and through the far door, on to
     * the stand. Each drive starts and ends at rest. */
    if (t < ph.d1a) return ph.pre ? ridePoint(ph.pre, t) : drive(0, ph.dA, t / ph.d1a, 1);
    t -= ph.d1a;
    if (t < ph.wait) return { loc: pl[ph.dA], phase: 'wait' };
    t -= ph.wait;
    if (t < ph.d1b) return drive(ph.dA, k, t / ph.d1b, 2);
    t -= ph.d1b;
    if (t < RIDE_SETTLE) return { loc: pl[k], phase: 'board' };
    t -= RIDE_SETTLE;
    if (t < ph.run) return { loc: walk(k, k + 1, ease(t / ph.run)), phase: 'ride' };
    t -= ph.run;
    if (t < RIDE_SETTLE) return { loc: pl[k + 1], phase: 'alight' };
    t -= RIDE_SETTLE;
    if (t < ph.d2a) return drive(k + 1, ph.dB, t / ph.d2a, 1);
    t -= ph.d2a;
    if (ph.d2b > 0 && t < ph.d2b) return ph.post ? ridePoint(ph.post, t) : drive(ph.dB, pl.length - 1, t / ph.d2b, 2);
    return { loc: pl[pl.length - 1], phase: 'drive' };
  }

  /* ---- NOSE FIRST ON THE RAIL (2026-12-24) --------------------------------
   *
   * Astra's design: on the rail inside a station her nose points the way she
   * is travelling, her thrusters turn her, and no part of her passes through
   * the elevator's walls.
   *
   * THE PLAN IS A LIST OF TURNS. The rail is walked once at a tenth of a
   * second and cut into runs, each a stretch in one level direction; between
   * two runs there is a turn, and at the berth's end one more, onto or off
   * the berth's own facing. A turn has a middle and a length, and is eased, so
   * her heading at any moment is the first one plus every turn's share so
   * far. Two turns that overlap simply add, which is what a zigzag through a
   * lock should look like. Straight up or down a shaft there is no level
   * direction and nothing to turn for: she keeps the heading she came with,
   * or, if the ways in and out of the lift differ, turns on it.
   *
   * ON AN INCLINED CAR the run is the shaft's own level line (2026-12-12:
   * laid across it she put her length through the side walls), and now it is
   * always the end of it she is travelling toward.
   *
   * WHERE SHE TURNS IS WHERE SHE FITS. A turn is centred on its corner, or in
   * the middle of the time she is stopped for; if her outline, swung through
   * it there, touches the station's own metal, it is tried earlier and later
   * and the first place that is clear is taken. "It'd turn just before it
   * goes in, or right after it comes out."
   *
   * AND AT HER STAND she comes round to face the way she will leave. That
   * turn starts as she coasts the last of the way and ends when the rail
   * does. A hull too long to swing on the stand turns outside, off the doors,
   * and backs in, which is what every hull used to do.
   *
   * Pure: a function of the port, the berth, the way she is going and her
   * size. Kept per station, because it is asked for every frame. */
  var TURN_RATE = 1.2;             // rad/s at the middle of a turn: a pilot's own 70 deg/s (50 until 2026-12-25, when she was carried)
  var TURN_TIP = 0.030;            // km/s, the fastest a long hull's nose may swing
  var TURN_MIN = 1.2;              // s, the shortest turn
  var TURN_COAST = 1.5;            // s, the most of the last turn made while still rolling
  var RUN_MIN_KM = 0.008;          // a run shorter than this is a step aside, not a way to face
  var PLAN_DT = 0.1;
  var RAIL_PLANS = {}, railPlanCount = 0;
  var PLAIN_HULL = { w: 0.025, h: 0.010, l: 0.038, rise: 0 };   // the Long Haul: the longest of the ordinary hulls
  var LEVEL_BASIS = { east: { x: 1, y: 0, z: 0 }, north: { x: 0, y: 1, z: 0 }, up: { x: 0, y: 0, z: 1 } };

  function railHull(ship, port) {
    var b = ship ? hullBox(ship) : null;
    return b ? { w: b[0], h: b[1], l: b[2], rise: standLiftKm(ship, port) } : PLAIN_HULL;
  }
  function wrapAngle(a) {
    a = a % (Math.PI * 2);
    return a > Math.PI ? a - Math.PI * 2 : a <= -Math.PI ? a + Math.PI * 2 : a;
  }
  /* How long a turn of `a` radians takes her: eased, so its middle goes half
   * as fast again as its average. */
  function turnTime(a, hull) {
    var rate = Math.min(TURN_RATE, TURN_TIP / Math.max(hull.l / 2, 1e-6));
    return Math.max(TURN_MIN, 1.5 * Math.abs(a) / rate);
  }

  /* The turns' shares, at `t` on the plan's own clock: the angle, how fast it
   * is changing and how hard her thrusters are changing that. */
  function planHeading(plan, t) {
    var a = plan.a0, rate = 0, acc = 0, most = 0, p = plan.p0 || 0, prate = 0, pacc = 0, pmost = 0;
    for (var i = 0; i < plan.turns.length; i++) {
      var q = plan.turns[i], x = (t - (q.at - q.dur / 2)) / q.dur, up = q.up || 0;
      if (x <= 0) continue;
      if (x >= 1) { a += q.by; p += up; continue; }
      var e = ease(x), v = 6 * x * (1 - x) / q.dur, k = (6 - 12 * x) / (q.dur * q.dur), m = 6 / (q.dur * q.dur);
      a += q.by * e; rate += q.by * v; acc += q.by * k; most += Math.abs(q.by) * m;
      p += up * e; prate += up * v; pacc += up * k; pmost += Math.abs(up) * m;
    }
    /* `p`: her nose up (or down) off the level, and what is turning that. */
    return { a: a, rate: rate, acc: acc, jet: most > 0 ? acc / most : 0,
             p: Math.abs(p) < 1e-9 ? 0 : p, prate: prate, pacc: pacc, pjet: pmost > 0 ? pacc / pmost : 0 };
  }

  /* HER OUTLINE AGAINST THE STATION, from above: the sides, the bow drawn in
   * the way every hull here is, and the cross-braces, at the height of her
   * middle and at her shoulders. Not her keel, which is standing on the deck.
   * `at` in radii, `a` her heading, `p` her nose up off the level (0 if not
   * said). True where any of it touches metal. */
  var OUTLINE = [[0.08, 0.5], [0.5, 0.1], [0.5, -0.5], [-0.5, -0.5], [-0.5, 0.1], [-0.08, 0.5]];
  var OUTLINE_EDGES = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [0, 2], [1, 4], [5, 3]];
  function outlineHits(role, at, a, hull, r, doors, p) {
    var R = global.Render, c = Math.cos(a), s = Math.sin(a), cp = p ? Math.cos(p) : 1, sp = p ? Math.sin(p) : 0;
    for (var h = 0; h < 2; h++) {
      var over = h * 0.35 * hull.h / r, z = at.z + (hull.rise || 0) / r, P = [];
      for (var i = 0; i < OUTLINE.length; i++) {
        var side = OUTLINE[i][0] * hull.w / r, along = OUTLINE[i][1] * hull.l / r, lv = cp * along - sp * over;
        P.push([at.x + c * lv + s * side, at.y + s * lv - c * side, z + sp * along + cp * over]);
      }
      for (var e = 0; e < OUTLINE_EDGES.length; e++) {
        if (R.portSegmentHit(role, P[OUTLINE_EDGES[e][0]], P[OUTLINE_EDGES[e][1]], doors)) return true;
      }
    }
    return false;
  }

  /* The rail walked: where she is every PLAN_DT, on the arrival's clock. */
  function railWalk(port, berth, hull) {
    var path = arrivalPath(port, berth), LEGS = legsFor(port, berth);
    if (!path || path.length < LEGS.length) return null;
    var tot = arrivalTotal(port, berth), n = Math.ceil(tot / PLAN_DT), pts = [];
    for (var i = 0; i <= n; i++) {
      var q = railPoint(port, path, LEGS, Math.min(tot, i * PLAN_DT));
      /* Where a long hull is, which outside the doors is not on the rail itself. */
      var hb = hull ? holdBack(port, berth, hull, q.leg, q.u, q.lev) : null, R0 = port.radius || 1;
      if (hb) q.loc = { x: q.loc.x + hb.x / R0, y: q.loc.y + hb.y / R0, z: q.loc.z + hb.z / R0 };
      pts.push({ p: q.loc, car: q.ride === 'ride' && !path.carriage, on: !!q.ride && q.ride !== 'drive' && q.ride !== 'wait' && !path.carriage, face: q.face });
    }
    return { pts: pts, tot: tot, path: path, LEGS: LEGS };
  }
  /* ...and cut into runs, on the clock of whoever is riding: `pts` forward. */
  /* Up and down count on a stretch she flies (railPoint's `face`), and one she
   * does not turn for is no run at all. `level`: the climbs there is no room to
   * pitch in, by the sample each starts at (makeRailPlan). */
  var PITCH_MIN = 0.2, PITCH_UP = 1.3;     // rad: flatter than this is level; steeper has no heading of its own
  function railRuns(pts, r, level) {
    var raw = [], cur = null;
    for (var i = 1; i < pts.length; i++) {
      var dx = (pts[i].p.x - pts[i - 1].p.x) * r, dy = (pts[i].p.y - pts[i - 1].p.y) * r, dz = (pts[i].p.z - pts[i - 1].p.z) * r;
      var d = Math.sqrt(dx * dx + dy * dy), fly = pts[i].face === FACED && pts[i - 1].face === FACED, p = 0;
      if (fly) { p = Math.atan2(dz, d); d = Math.sqrt(d * d + dz * dz); }
      if (d < 1e-5 || pts[i].face === ASIDE || pts[i].face === LANDING) { cur = null; continue; }
      if (Math.abs(p) < PITCH_MIN) p = 0;
      var a = Math.abs(p) > PITCH_UP ? null : Math.atan2(dy, dx);
      if (a === null) p = p > 0 ? Math.PI / 2 : -Math.PI / 2;
      if (cur && Math.abs(p - cur.p) < 0.05 && (a === null ? cur.a === null : cur.a !== null && Math.abs(wrapAngle(a - cur.a)) < 0.05)) { cur.i1 = i; cur.d += d; cur.n++; continue; }
      cur = { a: a, p: p, i0: i - 1, i1: i, d: d, n: 1, car: !!pts[i].car };
      raw.push(cur);
    }
    var out = [];
    raw.forEach(function (q) {
      if (q.d < RUN_MIN_KM || q.n < 2) return;
      if (q.p && level && level[Math.min(q.i0, q.i1)]) { if (q.a === null) return; q.p = 0; }
      var last = out[out.length - 1];
      if (last && Math.abs(q.p - last.p) < 0.05 && (q.a === null ? last.a === null : last.a !== null && Math.abs(wrapAngle(q.a - last.a)) < 0.05)) { last.i1 = q.i1; last.d += q.d; return; }
      out.push(q);
    });
    /* Between a dive and a deck, or a deck and a climb, she is level. */
    out.forEach(function (q, k) {
      for (var j = q.i1; j < (out[k + 1] ? out[k + 1].i0 : pts.length); j++) if (pts[j].face === LANDING) { q.lands = true; break; }
      for (j = q.i0; j >= (k ? out[k - 1].i1 : 0); j--) if (pts[j].face === LANDING) { q.lifts = true; break; }
    });
    /* Straight up has no heading: she keeps the one she came with. */
    out.forEach(function (q, k) {
      if (q.a !== null) return;
      q.steep = true;
      for (var j = k - 1; j >= 0 && q.a === null; j--) q.a = out[j].a;
      for (j = k + 1; j < out.length && q.a === null; j++) q.a = out[j].a;
      if (q.a === null) q.a = 0;
    });
    return out;
  }

  function railPlan(port, berth, out, hull) {
    if (!port || port.surface || port.seaPlatform) return null;
    hull = hull || PLAIN_HULL;
    var R = global.Render, Gen = global.Gen;
    var role = (R && R.portModelFor) ? R.portModelFor(port) : null;
    var key = [port.id, role, port.radius, berth, out ? 'out' : 'in',
               Math.round(hull.l * 1000), Math.round(hull.w * 1000)].join('|');
    if (RAIL_PLANS[key] !== undefined) return RAIL_PLANS[key];
    if (++railPlanCount > 200) { RAIL_PLANS = {}; railPlanCount = 1; }
    return (RAIL_PLANS[key] = makeRailPlan(port, berth, out, hull, role));
  }
  function makeRailPlan(port, berth, out, hull, role) {
    var Gen = global.Gen, R = global.Render, r = port.radius || 1;
    var walk = railWalk(port, berth, hull);
    if (!walk) return null;
    var f = berthFacing(LEVEL_BASIS, Gen.berthOffset(port, berth));
    /* A berth with no level facing (a fixture's) has nothing to turn to. */
    if (Math.abs(f.x) + Math.abs(f.y) < 0.05) return null;
    var facing = Math.atan2(f.y, f.x), pts = walk.pts, tot = walk.tot;
    if (out) pts = pts.slice().reverse();
    var level = {}, runs = railRuns(pts, r);
    if (!runs.length) return { a0: facing, turns: [], tot: tot, hits: 0 };
    var doors = railDoors(port, berth, walk.path);
    var solid = role && R && R.portSegmentHit;
    var T = function (i) { return i * PLAN_DT; };
    var look = function (t) { return Math.max(0, Math.min(pts.length - 1, Math.round(t / PLAN_DT))); };
    /* On a car running up an incline she lies along the bore, whatever room
     * the metal seems to leave: across it is how she used to go through the
     * side (2026-12-12, stationlift.test). True where `a` is not along it. */
    function acrossBore(i, a) {
      if (!pts[i].car || !i || !pts[i - 1].car) return false;
      var dx = pts[i].p.x - pts[i - 1].p.x, dy = pts[i].p.y - pts[i - 1].p.y;
      var d = Math.sqrt(dx * dx + dy * dy);
      return d * r > 1e-5 && Math.abs(dx * Math.sin(a) - dy * Math.cos(a)) > 0.05 * d;
    }

    /* `flip`: tail first, all the way: her heading is every run's, reversed. */
    function build(flip) {
      var way = function (q) { return flip ? wrapAngle(q.a + Math.PI) : q.a; };
      var tilt = function (q) { return flip ? -q.p : q.p; };
      var plan = { a0: facing, turns: [], tot: tot, hits: 0 };
      if (flip) plan.backsIn = true;
      /* How many of nine looks through turn `q` have her in the metal. A
       * Carrier is 20 s coming about, and nine looks at that stepped over a
       * second and a half of her bow in a wall (2026-12-25). So a place that
       * passes is looked at again between them, a quarter second apart (it was a
       * half until 2026-12-26: at a medium cylinder of 2.05 km the corner of her
       * wing went through a wall between two of them), and those
       * count for what they are. `most`: no worse than this is of interest. */
      function touches(q, most) {
        if (!solid) return 0;
        var n = 0, fine = Math.ceil(q.dur / 8 / 0.25);
        function look1(t) {
          var i = look(t), hd = planHeading(plan, t);
          return acrossBore(i, hd.a) || outlineHits(role, pts[i].p, hd.a, hull, r, doors, hd.p);
        }
        for (var k = 0; k <= 8 && n <= most; k++) if (look1(q.at + (k / 8 - 0.5) * q.dur)) n++;
        if (n) return n;
        for (k = 1; k < 8 * fine && n <= most; k++) if (k % fine && look1(q.at + (k / (8 * fine) - 0.5) * q.dur)) n += 1 / fine;
        return n;
      }
      /* Put a turn in the plan at the first of `places` where it is clear,
       * or at the one that touches least. */
      function place(by, up, dur, places, end) {
        var q = { by: by, up: up, dur: dur, at: places[0] }, best = Infinity, bestAt = places[0];
        plan.turns.push(q);
        for (var i = 0; i < places.length; i++) {
          q.at = Math.max(dur / 2, Math.min((end || tot) - dur / 2, places[i]));
          var n = touches(q, best);
          if (!n) { best = 0; bestAt = q.at; q.hits = 0; break; }
          /* None of them clear: rather off a lift's car than on it. */
          var onCar = 0;
          for (var c = 0; c <= 8; c++) if (pts[look(q.at + (c / 8 - 0.5) * dur)].on) onCar++;
          if (n + onCar < best) { best = n + onCar; bestAt = q.at; q.hits = n; }
        }
        q.at = bestAt;
        plan.hits += q.hits;
        plan.tot = Math.max(plan.tot, q.at + dur / 2);
      }

      var first = runs[0], last = runs[runs.length - 1], i;
      if (out) {
        /* Off the stand: round to the first run's way, from the moment she
         * goes. (Nearly every berth faces it already.) */
        var by0 = wrapAngle(way(first) - facing), up0 = tilt(first);
        if (Math.abs(by0) > 0.035 || up0) {
          var d0 = turnTime(Math.max(Math.abs(by0), Math.abs(up0)), hull), s0 = T(first.i0);
          place(by0, up0, d0, [s0 - d0 / 2, s0, s0 + d0 / 2, s0 + d0, s0 + 2 * d0]);
        }
      } else {
        plan.a0 = way(first);
        /* Down into a bay that opens upward she is nose down from the hold: the
         * pull-in has brought her to it. */
        plan.p0 = tilt(first);
      }

      for (i = 1; i < runs.length; i++) {
        var by = wrapAngle(way(runs[i]) - way(runs[i - 1])), up = tilt(runs[i]) - tilt(runs[i - 1]);
        /* Levelled off for the deck she is coming down on, and up again off it. */
        if (runs[i - 1].p && runs[i - 1].lands) {
          place(0, -tilt(runs[i - 1]), turnTime(tilt(runs[i - 1]), hull), [T(runs[i - 1].i1)]);
          up += tilt(runs[i - 1]);
        }
        if (runs[i].p && runs[i].lifts) {
          place(0, tilt(runs[i]), turnTime(tilt(runs[i]), hull), [T(runs[i].i0)]);
          up -= tilt(runs[i]);
        }
        if (Math.abs(by) < 0.035 && Math.abs(up) < 0.035) continue;
        /* Out of a climb on to another heading: she rolls to it on the way up,
         * where there is time to, so that all that is left at the top is to
         * bring her nose down the way she goes next. */
        if (runs[i - 1].steep && Math.abs(by) > 0.035) {
          var c0 = T(runs[i - 1].i0), c1 = T(runs[i - 1].i1), dR = turnTime(by, PLAIN_HULL);
          if (c1 - c0 >= dR) { plan.turns.push({ by: by, up: 0, dur: dR, at: (c0 + c1) / 2, hits: 0, roll: true }); by = 0; }
          if (!by && Math.abs(up) < 0.035) continue;
        }
        var d = turnTime(Math.max(Math.abs(by), Math.abs(up)), hull), g0 = T(runs[i - 1].i1), g1 = T(runs[i].i0), mid = (g0 + g1) / 2;
        /* Round a curve, she turns for as long as it bends. */
        var bend = g1 > g0;
        for (var gi = runs[i - 1].i1 + 1; gi <= runs[i].i0 && bend; gi++) {
          var ga = pts[gi - 1].p, gb = pts[gi].p;
          if (Math.abs(gb.x - ga.x) + Math.abs(gb.y - ga.y) + Math.abs(gb.z - ga.z) < 1e-7) bend = false;
        }
        if (bend) d = Math.max(d, Math.min(2.5 * d, g1 - g0));
        /* On to a car up an incline before it runs, and off it after. */
        /* Leaving, a long stop is the lock: round to the doors as soon as she
         * is in it, so that she can be let go there (railFreeAt). */
        if (out && g1 - g0 > d) mid = g0 + d / 2;
        if (runs[i].car) mid = Math.min(mid, g1 - d / 2);
        if (runs[i - 1].car) mid = Math.max(mid, g0 + d / 2);
        place(by, up, d, runs[i].car || runs[i - 1].car ? [mid, runs[i].car ? mid - d / 2 : mid + d / 2] : [mid, g0, g1, g0 - d / 2, g1 + d / 2, g0 - d, g1 + d, g0 - 1.5 * d, g1 + 1.5 * d]);
      }

      if (!out) {
        var byE = wrapAngle(facing - way(last)), upE = -tilt(last);
        if (Math.abs(byE) > 0.035 || upE) {
          /* Begun as she coasts to a stop, finished stopped: while the lock
           * cycles behind her, where the berth has its own, and otherwise a
           * few seconds past the rail's own end. The less time there is to
           * stand in, the more of it is made while still rolling. */
          var dE = turnTime(Math.max(Math.abs(byE), Math.abs(upE)), hull), stop = T(last.i1);
          if (upE) stop += dE / 4;
          var roll = Math.min(TURN_COAST, dE * Math.max(0.15, Math.min(0.45, 1 - (tot - stop) / dE)));
          var mE = stop - roll + dE / 2, spots = [mE, mE + dE / 4];
          for (i = 1; i <= 16; i++) spots.push(mE - dE * i / 16);
          place(byE, upE, dE, spots, Math.max(tot, stop - roll + dE));
          plan.endHits = plan.turns[plan.turns.length - 1].hits;
          plan.standTurn = dE;
        }
      }
      return plan;
    }

    var nose = build(false);
    /* IS THERE ROOM TO POINT UP IT? A shaft is as wide as it has to be for a
     * hull lying level in it, and the turn into it wants her length up and down
     * as well. Each climb is looked at with her outline as she would be, from
     * the start of the turn in to the end of the turn out, and one that would
     * put her in the metal is taken lying level, as every climb used to be. */
    if (solid && runs.some(function (q) { return q.p; })) {
      for (var again = 0; again < 3; again++) {
        var tight = false;
        runs.forEach(function (q, k) {
          if (!q.p) return;
          var n = 0;
          /* Nor is it worth starting where she would have to stop half way: a
           * Carrier takes 11 s to put her nose down. What she has is from the
           * middle of the bend in to the middle of the bend out, since she
           * comes round as the way does. */
          var from = k ? (runs[k - 1].i1 + q.i0) / 2 : q.i0, to = runs[k + 1] ? (q.i1 + runs[k + 1].i0) / 2 : q.i1;
          if (T(to) - T(from) < turnTime(q.p, hull)) n = 2;
          for (var t = T(q.i0) - 1.5; t <= T(q.i1) + 1.5; t += 0.25) {
            var i = look(t), hd = planHeading(nose, t);
            if (hd.p && outlineHits(role, pts[i].p, hd.a, hull, r, doors, hd.p) && !outlineHits(role, pts[i].p, hd.a, hull, r, doors)) n++;
          }
          if (n > 1) { level[q.i0] = true; tight = true; }
        });
        if (!tight) break;
        runs = railRuns(pts, r, level);
        /* A climb was all there was of it: level, then, the whole way. */
        if (!runs.length) return { a0: facing, turns: [], tot: tot, hits: 0, flat: Object.keys(level).length };
        nose = build(false);
      }
      nose.flat = Object.keys(level).length;
    }
    /* No room to come round on the stand: she turns outside, off the doors, and
     * backs in, as every hull used to. Not for being long. The Carrier wants 22
     * s to come about, and she was sent in backwards for that at 14 designs of
     * 20, every one of which has the room (2026-12-25). */
    if (!out && nose.endHits > 2) {
      var tail = build(true);
      if (tail.hits < nose.hits - 2) return tail;
    }
    return nose;
  }

  /* DOES SHE FIT DOWN THE WAY THERE (2026-12-24), not only in the bay at the
   * end of it. A small berth reached through a heavy bay is reached by that
   * station's lifts and corridors, and those were cut for the hulls the small
   * berths are for. Measured over nineteen designs: the Talon, 10 m wide,
   * rides all of them clear; one of the medium cylinder's hoists has a bore
   * that anything over 20 m wide goes through the side of; the Tanker, 41 m
   * across the tanks, is too wide for four of the cylinders' shafts; and the
   * 80 m hulls and up (Meridian, Leviathan, Capital, Crawler, Carrier) went
   * through the walls of nearly every shaft they were sent down, because
   * assignBerth asked the bay's box and nobody asked the shaft.
   *
   * So the rail is walked with her outline, as planned both ways, and a
   * berth whose way there is through metal is not hers. A second of it is
   * forgiven: that is a corner of a wing past the lip of a deck. Leaves are
   * not counted (she waits for those), and the answer is kept. */
  var CLEAR_LEN_KM = 0.026, CLEAR_WIDE_KM = 0.012;   // a hull under both (the Talon) fits every way there is
  var CLEAR_DT = 0.4, CLEAR_GRACE = 1;
  var RAIL_CLEAR = {}, railClearCount = 0;
  function railClears(port, berth, hull) {
    if (!port || port.surface || port.seaPlatform || !hull || (hull.l < CLEAR_LEN_KM && hull.w < CLEAR_WIDE_KM)) return true;
    var R = global.Render, Gen = global.Gen;
    var role = (R && R.portModelFor) ? R.portModelFor(port) : null;
    if (!role || !R.portSegmentHit) return true;
    var key = [port.id, role, port.radius, berth, Math.round(hull.l * 1000), Math.round(hull.w * 1000)].join('|');
    if (RAIL_CLEAR[key] !== undefined) return RAIL_CLEAR[key];
    if (++railClearCount > 400) { RAIL_CLEAR = {}; railClearCount = 1; }
    var walk = railWalk(port, berth, hull), ok = true;
    if (walk) {
      var doors = railDoors(port, berth, walk.path), from = 0;
      /* From the threshold in: outside it she is in open space. */
      for (var k = 0; k < 2 && k < walk.LEGS.length; k++) from += walk.LEGS[k].dur;
      for (var way = 0; way < 2 && ok; way++) {
        var plan = railPlan(port, berth, !!way, hull), n = 0;
        if (!plan) continue;
        for (var t = from; t <= walk.tot; t += CLEAR_DT) {
          var i = Math.min(walk.pts.length - 1, Math.round(t / PLAN_DT));
          var hd = planHeading(plan, way ? plan.tot - t : t);
          if (outlineHits(role, walk.pts[i].p, hd.a, hull, port.radius || 1, doors, hd.p) && ++n > CLEAR_GRACE) { ok = false; break; }
        }
      }
    }
    return (RAIL_CLEAR[key] = ok);
  }

  /* A DOOR DOES NOT SHUT ON HER (2026-12-25). Astra's rule: a rail that takes
   * hold of the ship and moves her has to know what she can hit, and nothing
   * of her goes through anything.
   *
   * The walls were answered by railClears and railPlan. The doors were not:
   * they ran on the leg table's clock whatever was between them. Measured
   * over 27 station designs and every hull over 24 m, 161 of 874 rides had a
   * leaf in her: a second of the outer doors at her bow for the ordinary
   * hulls, and up to six for the Capital, the Crawler and the Carrier, which
   * are longer than some locks and had both gates close across them.
   *
   * So a gate is open while she is in it. Where a shut one would touch her
   * outline is asked a quarter second at a time along the ride, and the gate
   * is run back before that and not run home until after. Nothing about the
   * ride itself moves: no leg is longer and she stops where she did.
   *
   * Asked as the ride reaches it, one step a quarter second, and kept, so no
   * frame pays for more than the step it is on. */
  var DOOR_DT = 0.25, DOOR_RUN = 1.0;      // s between looks; s a gate takes, end to end
  var DOOR_ASK = {}, doorAskCount = 0;
  function gatesAcross(role, at, a, hull, r, mids, across, p) {
    function hits(o, i, d) {
      return outlineHits(role, at, a, hull, r, { open: o, inner: i, berthMid: mids.at, innerTo: mids.to ? d : 0, innerToMid: mids.to }, p);
    }
    if (!hits(0, 0, 0)) return null;
    /* Where she is touching the wall as well (the Carrier at the smallest navy
     * yard) there is no telling them apart, and all of them stay open. */
    var o = hits(0, 1, 1), i = hits(1, 0, 1), d = !!mids.to && hits(0, 1, 0);
    /* A door that belongs to no berth runs back with the outer gate or with
     * the far bay's (hallLeafOpen in render.js), so shutting either one alone
     * leaves it open: the outer gate's until she is on her way across. */
    if (d && !o && !across) { d = false; o = true; }
    if (!o && !i && !d) o = true;
    return { outer: o, inner: i, dest: d };
  }
  function doorMids(port, berth, entry) {
    var Gen = global.Gen, via = typeof entry === 'number';
    if (!Gen || !Gen.berthApertures) return null;
    var ap = Gen.berthApertures(port, via ? entry : berth), to = via ? Gen.berthApertures(port, berth) : null;
    return ap && ap.mid ? { at: ap.mid, to: to && to.mid } : null;
  }
  function holdDoors(gates, port, berth, hull, el, out) {
    var R = global.Render, role = R && R.portModelFor && R.portSegmentHit ? R.portModelFor(port) : null;
    if (!gates || !role) return;
    var key = [port.id, role, port.radius, berth, Math.round(hull.l * 1000), Math.round(hull.w * 1000), out ? 1 : 0].join('|');
    var m = DOOR_ASK[key];
    if (!m) {
      if (++doorAskCount > 60) { DOOR_ASK = {}; doorAskCount = 1; }
      var path = arrivalPath(port, berth), LEGS = legsFor(port, berth);
      if (!path || path.length < LEGS.length) return;
      m = DOOR_ASK[key] = { path: path, LEGS: LEGS, tot: arrivalTotal(port, berth), plan: railPlan(port, berth, out, hull),
                            face: null, mids: doorMids(port, berth, path.entry), saw: [] };
      var f = berthFacing(LEVEL_BASIS, global.Gen.berthOffset(port, berth));
      m.face = Math.abs(f.z) > 0.5 ? null : Math.atan2(f.y, f.x);
    }
    if (!m.mids) return;
    var need = { outer: 0, inner: 0, dest: 0 }, r = port.radius || 1;
    var k0 = Math.ceil((el - DOOR_RUN) / DOOR_DT) - 1, k1 = Math.floor((el + DOOR_RUN) / DOOR_DT) + 1;
    /* A long hull is still coming round on her stand when the rail has
     * stopped (railPlan), and is still across the gates while she does: at
     * 275 m the Carrier turns for five seconds more at the medium spine, with
     * the outer gate shutting on her all through it. */
    var last = Math.max(m.tot, m.plan ? m.plan.tot : 0) + DOOR_DT;
    for (var k = Math.max(0, k0); k <= k1 && k * DOOR_DT < last; k++) {
      if (m.saw[k] === undefined) {
        var q = railPoint(port, m.path, m.LEGS, Math.min(m.tot, k * DOOR_DT));
        var hd = m.plan ? planHeading(m.plan, out ? m.plan.tot - k * DOOR_DT : k * DOOR_DT) : null, a = hd ? hd.a : m.face;
        var hb = holdBack(port, berth, hull, q.leg, q.u, q.lev);
        m.saw[k] = a === null ? null
          : gatesAcross(role, hb ? { x: q.loc.x + hb.x / r, y: q.loc.y + hb.y / r, z: q.loc.z + hb.z / r } : q.loc, a, hull, r, m.mids,
                        q.leg >= ROUTED_TRANSFER_LEG, hd ? hd.p : 0);
      }
      if (!m.saw[k]) continue;
      var open = Math.max(0, Math.min(1, 1 - (Math.abs(el - k * DOOR_DT) - DOOR_DT) / DOOR_RUN));
      for (var g in need) if (m.saw[k][g] && open > need[g]) need[g] = open;
    }
    gates.apron = Math.min(gates.apron, 1 - need.outer);
    gates.inner = Math.min(gates.inner, 1 - need.inner);
    if (typeof gates.dest === 'number') gates.dest = Math.min(gates.dest, 1 - need.dest);
  }
  /* The same question of a hull that is not on the rail: docked across the
   * gates of a lock shorter than she is, or let go of in it. Only a long one
   * can be, and a parked one is asked about once. */
  var DOOR_LONG_KM = 0.06;
  function doorsAcross(port, berth, ship, sys, t) {
    var R = global.Render, hull = ship && ship.pos && ship.fwd ? railHull(ship, port) : null;
    if (!hull || hull.l < DOOR_LONG_KM || !R || !R.portSegmentHit || !R.portModelFor) return null;
    var b = portBasis(port, sys, t), mids = doorMids(port, berth, null), r = port.radius || 1;
    if (!b || !mids) return null;
    var d = V.sub(ship.pos, b.entrance.pos), e = V.dot(d, b.east), n = V.dot(d, b.north), u = V.dot(d, b.up);
    if (Math.sqrt(e * e + n * n + u * u) > r * 2 + hull.l || Math.abs(V.dot(ship.fwd, b.up)) > 0.5) return null;
    var a = Math.atan2(V.dot(ship.fwd, b.north), V.dot(ship.fwd, b.east)), role = R.portModelFor(port);
    var key = [role, berth, Math.round(e * 2000), Math.round(n * 2000), Math.round(u * 2000), Math.round(a * 100), Math.round(hull.l * 1000)].join('|');
    if (!port._across || port._across.key !== key) {
      /* Her place already has her stand height in it. */
      port._across = { key: key, is: gatesAcross(role, { x: e / r, y: n / r, z: u / r }, a,
                                                 { w: hull.w, h: hull.h, l: hull.l, rise: 0 }, r, mids) };
    }
    return port._across.is;
  }

  /* PAST A DOCKED L SHIP (2026-12-24). Astra's rule: ships using a
   * station's L-size bay entrance can always get past an L-size ship that is
   * docked in it.
   *
   * Most stations have one heavy bay, and it is the way in to every small
   * berth behind it. A heavy hull was stood in the middle of it: on the lift
   * at every ring, across the mouth of the corridor everywhere else, with the
   * rail to the other berths going through her. So the bay's berth is moved
   * to one side of the way through, and the way through is kept: a ship bound
   * for a small berth still stops in the middle, for the lock and the lift,
   * and the berth itself (hull, stand, number board, the outline to land on)
   * is where nobody else goes.
   *
   * Measured, not chosen: the nearest place to the middle where a hull of
   * LAY_HULLS' size is clear of the way through, stands clear of the walls
   * with room to turn, and has a clear way in from the bay's own doors
   * (railClears). The big one first, which is the Capital and the Crawler;
   * where the bay is too tight for her, the ordinary heavy hull (Meridian,
   * Leviathan). Null where neither has room, and the berth stays where it was.
   * A function of the model and the station's size alone, so nothing is saved
   * and a docked ship is stood aside the next time she is looked at. */
  /* `rise`: the middle of her over her stand. Asked at 0, a place under the
   * overhang of a wall looked clear, and at a large spine of 2 km every heavy
   * hull was parked with her nose in one (2026-12-25). */
  var LAY_HULLS = [{ w: 0.072, h: 0.069, l: 0.164, rise: 0.028 }, { w: 0.054, h: 0.025, l: 0.080, rise: 0.006 }];
  var LAY_LANE = 0.0305;           // km each side of the way through: the Tanker's 41 m and 10 m clear
  var LAY_STOP = 0.042;            // and round the stop in the middle, where a ship may turn: her corners and 10 m
  var LAY_MAX = 0.34, LAY_STEP = 0.01;   // km from the middle
  var LAY_LONGEST = { w: 0.098, h: 0.100, l: 0.300, rise: 0.04 };   // the Carrier: too long to be planned for, not to be shut out
  var LAY_TRIES = 8;
  var LAY_STEP_DOWN = 0.012;       // km up or down from the middle's deck: a step, not another floor
  var LAY = {}, layCount = 0;
  function layKey(port, i) {
    var R = global.Render, Gen = global.Gen;
    if (!port || port.surface || port.seaPlatform || !R || !R.portModelFor || !R.portSegmentHit || !Gen.berthRoute) return null;
    var role = R.portModelFor(port);
    if (!role || !global.PortLib || !global.PortLib[role]) return null;
    return role + '#' + i + '#' + (port.radius || 1).toFixed(4);
  }
  /* WHERE A SHIP PASSING THROUGH IS PUT DOWN, in the middle of a heavy bay
   * whose own berth stands to one side (2026-12-25). `at` is the middle as it
   * was, with a stand's height under it, and the stand is not there any more:
   * the green outline and a ship landed on it hung 6.4 m over the floor in most
   * bays, and 12.8 to 18.9 over the lift at a ring (measured, 20 designs). So
   * she is put down on what is drawn there: the lift's platform where the bay
   * is the head of one, and the floor otherwise. As it was where the berth has
   * not moved, where that is not known yet (layByReady), or where there is no
   * floor in reach. */
  var MID_REACH = 0.06, MID = {}, midCount = 0;
  function midBay(port, entry, at) {
    var R = global.Render, key = layKey(port, entry);
    if (!key || !LAY[key] || LAY_TRYING[key]) return at;
    if (MID[key] === undefined) {
      if (++midCount > 400) { MID = {}; midCount = 1; }
      var ride = liftRide(port, at), r = port.radius || 1, g = global.Gen.bayGeometry(port), over = (g && g.standoff) || 0;
      var down = !ride && R.floorUnder ? R.floorUnder(R.portModelFor(port), at.x, at.y, at.z) : null;
      MID[key] = ride ? ride.top.z : down !== null && (down - over) * r < MID_REACH ? at.z - down + over : at.z;
    }
    return { x: at.x, y: at.y, z: MID[key] };
  }
  var LAY_TRYING = {};
  function layBy(port, i) {
    var key = layKey(port, i);
    if (!key) return null;
    if (LAY[key] !== undefined) return LAY[key];
    var job = layByJob(port, i, key), s = job.next();
    while (!s.done) s = job.next();
    return s.value;
  }
  /* Known already, so asking costs nothing (warmTransfers works them out). */
  function layByReady(port, i) {
    var key = layKey(port, i);
    return !key || LAY[key] !== undefined;
  }
  /* IS THIS THE FLOOR A HEAVY HULL IS STOOD ASIDE ON (2026-12-25), or the way
   * across to it from the middle of the bay. The cells the rooms are drawn in
   * (stationSolidAt) are as big as a hull, and one with the deck passing
   * through it is metal from top to bottom: at a small ring she stood 24 m
   * over the deck in what read as a wall, so the sky came back over her in
   * the bay. The place was found by asking the art itself, which is finer. */
  var LAY_ROOM_KM = 0.04;
  function inLayBy(port, x, y, z) {
    var Gen = global.Gen, r = port.radius || 1;
    if (!Gen || !Gen.bayGeometry || !Gen.berthOffset) return false;
    var g = Gen.bayGeometry(port), n = g ? g.berths : 0;
    for (var i = 0; i < n; i++) {
      var key = layKey(port, i), by = key ? LAY[key] : null;
      if (!by) continue;
      var m = Gen.berthOffset(port, i, true), L2 = by.x * by.x + by.y * by.y;
      var up = z - (m.z + by.z + (g.lift || 0));
      if (Math.abs(up) * r > LAY_ROOM_KM || !(L2 > 0)) continue;
      var u = Math.max(0, Math.min(1, ((x - m.x) * by.x + (y - m.y) * by.y) / L2));
      if (Math.hypot(x - m.x - by.x * u, y - m.y - by.y * u) * r < LAY_ROOM_KM) return true;
    }
    return false;
  }
  /* ...AND THE SAME FOR A STAND IN FROM A CURTAIN (2027-01-01; Render.berthDeck,
   * CURTAIN_BY), which was found by asking the art too: at a small cylinder
   * her cell has the bay's floor in it, and the sky came back over her on
   * her own stand. Over its floor, and the last three quarters of the way
   * to it from the door: under a high door the first of it is the wall. */
  function onCurtainStand(port, x, y, z) {
    var Gen = global.Gen, r = port.radius || 1;
    if (!Gen || !Gen.bayGeometry || !Gen.berthOffset) return false;
    var g = Gen.bayGeometry(port), n = g ? g.berths : 0;
    for (var i = 0; i < n; i++) {
      var sIn = standInOf(port, i);
      /* A level pad's stand too (levelPads): its slab is in her cell. */
      if (!sIn || (sIn.length < 4 && !global.Render.berthPad(global.Render.portModelFor(port), i))) continue;
      var m = Gen.berthOffset(port, i, true), up = (z - m.z - (g.lift || 0)) * r;
      if (up < -0.01 || up > LAY_ROOM_KM) continue;
      var dx = x - m.x, dy = y - m.y, L2 = sIn[0] * sIn[0] + sIn[1] * sIn[1];
      var u = Math.max(0, Math.min(0.75, -(dx * sIn[0] + dy * sIn[1]) / L2));
      if (Math.hypot(dx + sIn[0] * u, dy + sIn[1] * u) * r < LAY_ROOM_KM) return true;
    }
    return false;
  }
  /* What was planned for this berth while a place was being tried in it. */
  function forgetRail(port, i, role) {
    var mine = port.id + '|' + role + '|' + port.radius + '|' + i + '|';
    [RAIL_PLANS, RAIL_CLEAR].forEach(function (C) { for (var k in C) if (k.indexOf(mine) === 0) delete C[k]; });
    delete LEGS_CACHE[legsKey(port, i, role)];
  }
  /* A slice at a time, for warmTransfers: a place tried, and a pause. LAY
   * holds a place being tried only inside a slice, so nobody else sees one. */
  function* layByJob(port, i, key) {
    var Gen = global.Gen, small = [], n = Math.max(1, Gen.bayGeometry(port).berths);
    for (var b = 0; b < n; b++) {
      var rt = b === i ? null : Gen.berthRoute(port, b);
      if (rt && rt.entry === i) small.push(b);
    }
    var got = null;
    if (small.length && !Gen.berthRoute(port, i) && !standInOf(port, i)) {
      LAY_TRYING[key] = true;
      got = yield* findLayBy(port, i, key, small);
      delete LAY_TRYING[key];
    }
    if (++layCount > 400) { LAY = {}; layCount = 1; }
    LAY[key] = got;
    /* The ways in through the middle of it now start lower (midBay). */
    if (got) small.forEach(function (q) { forgetRail(port, q, global.Render.portModelFor(port)); });
    return got;
  }
  function* findLayBy(port, i, key, small) {
    var R = global.Render, Gen = global.Gen, r = port.radius || 1, role = R.portModelFor(port);
    var off = Gen.berthOffset(port, i, true), path = orbitalPath(port, i, true);
    if (!off || !path || path.length !== 5) return null;
    var st = path[3], thr = path[2], f = berthFacing(LEVEL_BASIS, off), fl = Math.sqrt(f.x * f.x + f.y * f.y);
    if (!(fl > 0.05)) return null;
    var c = f.x / fl, s = f.y / fl, a0 = Math.atan2(s, c), shut = { open: 0, inner: 0 };
    /* The way through, in km from the middle, every few metres of it: in from
     * the doors, and on to each berth as the rail goes, round what stands in
     * the way (clearTransfer) and not as the art drew it. */
    var lane = [], legs = [[thr]];
    for (var b = 0; b < small.length; b++) {
      var p10 = arrivalPath(port, small[b]);
      if (p10 && p10.length === 10) legs.push([p10[6], p10[7]].concat(p10.through || [], [p10[9]]));
      yield 0;
    }
    legs.forEach(function (v) {
      var p = st;
      v.forEach(function (q) {
        var d = [(q.x - p.x) * r, (q.y - p.y) * r, (q.z - p.z) * r];
        var m = Math.ceil(Math.sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]) / 0.006) || 1;
        for (var k = 0; k <= m; k++) {
          var e = [(p.x - st.x) * r + d[0] * k / m, (p.y - st.y) * r + d[1] * k / m, (p.z - st.z) * r + d[2] * k / m];
          if (Math.abs(e[0]) < 0.8 && Math.abs(e[1]) < 0.8 && Math.abs(e[2]) < 0.1) lane.push(e);
        }
        p = q;
      });
    });
    /* OFF THE LIFT, all of her. A ring's platform is 340 to 840 m across and
     * goes down with whatever is standing on it. */
    var ride = liftRide(port, st), box = null;
    ((ride && global.PortLib[role].cars) || []).forEach(function (q) { if (q.node === ride.node) box = q; });
    var onCar = function (at, H) {
      if (!box) return false;
      var g = 0.008 / r;
      return [[0, 0], [0.5, 0.5], [0.5, -0.5], [-0.5, 0.5], [-0.5, -0.5]].some(function (u) {
        var x = at.x + (c * u[0] * H.l - s * u[1] * H.w) / r, y = at.y + (s * u[0] * H.l + c * u[1] * H.w) / r;
        return x > box.min[0] - g && x < box.max[0] + g && y > box.min[1] - g && y < box.max[1] + g;
      });
    };
    /* How far down the floor is that is DRAWN there, straight under a point:
     * the highest of what is under her middle and her ends, so a stand is
     * never sunk in it. Not portSegmentHit: that asks the solid hull, and a
     * bay's laid floor is its interior's, 6 to 18 m over the hull's own. */
    var DROP = 0.12;
    var deckUnder = function (at, half) {
      var best = null;
      [0, half, -half].forEach(function (u) {
        var q = R.floorUnder(role, at.x + c * u / r, at.y + s * u / r, at.z);
        if (q !== null && q * r < DROP && (best === null || q * r < best)) best = q * r;
      });
      return best;
    };
    /* In the middle the stand's own deck (berthDeck), which at a ring is the
     * top of the lift. */
    var dk0 = R.berthDeck ? R.berthDeck(role, i) : null, down0 = typeof dk0 === 'number' ? (st.z - dk0) * r : null;
    /* Could the longest hull ride in to the middle? (LAY is empty here, so
     * this asks about the berth where it always was.) */
    LAY[key] = null;
    var longFits = railClears(port, i, LAY_LONGEST), bigFits = railClears(port, i, LAY_HULLS[0]), second = null, tries = 0;
    delete LAY[key];
    forgetRail(port, i, role);
    yield 0;
    var ways = off.vertical ? [[-s, c], [s, -c], [c, s], [-c, -s]] : [[-s, c], [s, -c]];
    for (var hi = 0; hi < LAY_HULLS.length; hi++) {
      var H = LAY_HULLS[hi], most = LAY_MAX, from = LAY_STEP * 4;
      if (box) { from = Math.max(box.max[0] - box.min[0], box.max[1] - box.min[1]) * r / 2; most += from; }
      for (var d = from; d <= most + 1e-9; d += LAY_STEP) for (var w = 0; w < ways.length; w++) {
        var dx = ways[w][0] * d, dy = ways[w][1] * d, clear = true;
        for (var q = 0; q < lane.length && clear; q++) {
          var x = lane[q][0] - dx, y = lane[q][1] - dy;
          var al = Math.max(0, Math.abs(x * c + y * s) - H.l / 2), ac = Math.max(0, Math.abs(x * s - y * c) - H.w / 2);
          var stop = lane[q][0] * lane[q][0] + lane[q][1] * lane[q][1] < 1e-8;
          if (Math.sqrt(al * al + ac * ac) < (stop ? LAY_STOP : LAY_LANE)) clear = false;
        }
        if (!clear) continue;
        var at = { x: st.x + dx / r, y: st.y + dy / r, z: st.z };
        if (onCar(at, H) || R.portSegmentHit(role, [st.x, st.y, st.z], [at.x, at.y, at.z], shut)) continue;
        /* All the way round: her bow is narrower than her stern, so a heading and
         * its opposite are two questions. */
        for (var k2 = 0; k2 < 12 && clear; k2++) if (outlineHits(role, at, a0 + k2 * Math.PI / 6, H, r, shut)) clear = false;
        if (!clear) continue;
        /* On the floor, which may be a step up or down from the middle's;
         * a floor a long way down is a hole beside the bay, not a berth. */
        var down = down0 !== null ? deckUnder(at, H.l / 2) : null;
        if (down !== null) {
          if (Math.abs(down - down0) > LAY_STEP_DOWN) continue;
          at.z -= (down - down0) / r;
        }
        yield 0;
        var place = { x: at.x - st.x, y: at.y - st.y, z: at.z - st.z, km: d, hull: hi };
        forgetRail(port, i, role);
        LAY[key] = place;
        /* Too tight for the big ones to turn about in is one thing, and they
         * may stand there; with their noses in its wall they may not, where
         * they could have stood in the middle. */
        var ok = railClears(port, i, H) && (!hi || !bigFits || railClears(port, i, LAY_HULLS[0])), longToo = ok && (!longFits || railClears(port, i, LAY_LONGEST));
        delete LAY[key];
        forgetRail(port, i, role);
        if (longToo) return place;
        /* Room to stand, but the Carrier could get to the middle and could
         * not get here: look a little further for a place that takes both. */
        if (ok && !second) second = place;
        /* And then nearer in, where the big one can stand and leave but not
         * turn about (2026-12-26). At a small spine of 2.21 to 2.28 km and a
         * medium one of 2.83 to 2.95 there was turning room for her out by the
         * wall, where the Carrier's nose was in it for six seconds; a little
         * smaller, with no such room, all of them stood clear nearer in. */
        if ((ok || (hi && second && !second.hull)) && ++tries >= LAY_TRIES) { d = most + 1; break; }
      }
      tries = 0;
    }
    return second;
  }
  /* Her own doors stand open for her; every other one is shut. */
  function railDoors(port, berth, path) {
    var Gen = global.Gen, ent = path.entry, through = typeof ent === 'number' && Gen.berthApertures;
    var ap = Gen.berthApertures ? Gen.berthApertures(port, through ? ent : berth) : null;
    var apT = through ? Gen.berthApertures(port, berth) : null;
    return { open: 1, inner: 1, berthMid: ap && ap.mid, innerTo: apT ? 1 : 0, innerToMid: apT && apT.mid };
  }

  /* The leg table for this berth, with its timings fitted to the berth's
   * own path. */
  function legsFor(port, berth) {
    if (port && port.seaPlatform) return SEA_LEGS;
    if (!port || port.surface) return ARRIVAL_LEGS;
    /* PER BERTH, ALWAYS (2026-10-17). This used to key every unrouted
     * berth on berth 0's path — harmless while every orbital table had
     * five legs, and a crash once a routed one had eight: on a ring, berth
     * 0 IS a routed small bay, so the heavy bay was handed the eight-leg
     * table with its own five-slot path and read off the end of it. The
     * model id is in the key too, because a port's model can be swapped
     * under it (the hull viewer, and every test that sweeps the models). */
    var b = berth || 0;
    var key = port.id;
    if (key === undefined || key === null) return scaledLegs(port, b);
    var R = global.Render;
    /* AND THE STATION'S SIZE (2026-12-28), which is what tells one system's
     * 'b27' from the next one's. Port ids are only unique inside a system, so
     * without it the first ring she docked at kept its timetable for the ring
     * of that id and design in every system after it: legs cut for another
     * station's distances, crawling (51 s for a drive of 10 at a small ring)
     * or hurried, on one ride in ten of a trip through a dozen systems. The
     * rail's own plans have had the size in their key all along. */
    key = legsKey(port, b, (R && R.portModelFor) ? R.portModelFor(port) : '');
    if (LEGS_CACHE[key]) return LEGS_CACHE[key];
    LEGS_CACHE[key] = scaledLegs(port, b);
    return LEGS_CACHE[key];
  }

  function enclosedFrom(port) {
    /* A dome is not a shaft: the sky never goes, and the eye is not in
     * rock. A berthed hull is still in a room (dockedPort answers that),
     * but nothing on the rail is "underground". */
    if (port && port.seaPlatform) return SEA_LEGS.length + 1;
    return (port && !port.surface) ? ORBITAL_ENCLOSED_FROM : ARRIVAL_ENCLOSED_FROM;
  }

  /* How long the way in takes THIS ship: the rail, and what is left of her
   * turn on the stand when it stops (railPlan). A departure is the rail and
   * nothing more. */
  function arrivalRideTime(ship, port, berth) {
    var plan = port && !port.surface && !port.seaPlatform ? railPlan(port, berth || 0, false, railHull(ship, port)) : null;
    return Math.max(arrivalTotal(port, berth), plan ? plan.tot : 0);
  }

  /* Defaults to the surface table when asked without a port, because that
   * is what it has always answered and three callers rely on it. */
  function arrivalTotal(port, berth) {
    var L = legsFor(port, berth);
    var s = 0;
    for (var i = 0; i < L.length; i++) s += L[i].dur;
    return s;
  }

  /* Smoothstep. Every leg starts and ends at rest: a traverser that begins
   * at full speed reads as a hull being thrown across a room. */
  function ease(u) { return u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u); }

  /* The waypoints, in the mouth-relative pad-radii frame.
   *
   * The descent is the interesting one. A 45-degree shaft moves the hull
   * along the ground by as much as it drops, so the foot of the shaft is
   * NOT under the pad — it is one drop-length inboard of it. A port that
   * declares a vertical lift instead gets run = 0 and the same code walks
   * it straight down. That is the whole of "some traversers are also
   * elevators": the leg is a line in three dimensions and the angle is
   * data, not a branch. */
  /* How far off a ground site's entrance the rail holds, in the port's own
   * units: outside the door, clear of its leaves, the same few hundred
   * metres the procedural shed's approach sits above its apron. */
  var SURFACE_HOLD_LEAD = 0.35;

  function arrivalPath(port, berth) {
    var Gen = global.Gen;
    if (!Gen || !Gen.bayGeometry || !Gen.berthOffset) return null;
    if (port && !port.surface) return orbitalPath(port, berth);
    if (port && port.seaPlatform) return seaPath(port, berth);
    var g = Gen.bayGeometry(port);
    var off = Gen.berthOffset(port, berth || 0);

    /* THE GROUND SITE'S OWN WAY DOWN (2026-09-24), where the art has one.
     * Astra: the ground stations' bays "live underground", reached by the
     * site's own entrances — the surface pad door and its 45-degree cargo
     * lift, the hangar door, a portal in a mountain face. glb2hulls found
     * the route from the entrance to each berth (Gen.berthDoorRoute), so
     * the rail is: held off the entrance, the doors open, then down and
     * across by the route's corners (walked over the descend and traverse
     * legs, see arrivalPose), and onto the stand. Same five slots and the
     * same leg table as the procedural shed, so every reader is unchanged. */
    var dr = Gen.berthDoorRoute ? Gen.berthDoorRoute(port, berth || 0) : null;
    if (dr) {
      var lz = g.lift || 0, n = dr.normal;
      var E = { x: dr.mid[0], y: dr.mid[1], z: dr.mid[2] + lz };
      var hold = { x: E.x + n[0] * SURFACE_HOLD_LEAD, y: E.y + n[1] * SURFACE_HOLD_LEAD,
                   z: E.z + n[2] * SURFACE_HOLD_LEAD };
      var standD = { x: off.x, y: off.y, z: off.z + g.lift + g.standoff };
      var thruD = [E];
      for (var di = 0; di < dr.via.length; di++) {
        thruD.push({ x: dr.via[di][0], y: dr.via[di][1], z: dr.via[di][2] + lz });
      }
      thruD.push(standD);
      var pD = [hold, E, E, standD, standD];
      pD.through = thruD;
      pD.door = dr.door;
      return pD;
    }

    var stand = g.floorZ + g.lift + g.standoff;
    var deck = g.lift + g.standoff;
    /* How far inboard the shaft foot sits. `incline` is the modelled
     * angle when there is a model.
     *
     * It used to default to 45 degrees, "because that is what the cargo
     * lifts are" — and nothing has ever set `incline`, so every procedural
     * shed took it. But the shed render.js draws is a VERTICAL duct centred
     * on the pad, over a hall whose walls stand at y = ±chamberY (0.42 pad
     * radii). At 45 degrees run == drop == 4, so the shaft foot sat four
     * pad radii outside the hall and the hull spent the whole descent and
     * most of the traverse inside solid rock. Astra, 2026-11-02, on the
     * transfer out: "the ship just clipped through walls instead of
     * following the internal geometry of the station". The 45-degree lifts
     * belong to the modelled sites, and those ride Gen.berthDoorRoute
     * above; the shed is a lift straight down its own duct. */
    var ang = (port.incline && port.incline.angle) || 90;
    var run = ang >= 89.5 ? 0
            : Math.abs(g.floorZ) / Math.tan(ang * Math.PI / 180);
    return [
      { x: 0, y: 0, z: deck + 0.9 },       // approach, above the apron
      { x: 0, y: 0, z: deck },             // pad
      { x: 0, y: -run, z: stand },         // shaft foot
      { x: off.x, y: -run, z: stand },     // across the hall on the traverser
      { x: off.x, y: off.y, z: off.z + g.lift + g.standoff }  // the stand
    ];
  }

  /* A sea platform's five slots, in the port frame and pad radii: over the
   * pad's dome, at its crown, a flare's height over the stand, the stand,
   * the stand. Straight down the pad's own axis, so the hull never passes
   * over a neighbouring dome or the tube. */
  function seaPath(port, berth) {
    var Gen = global.Gen;
    var g = Gen.bayGeometry(port);
    var off = Gen.berthOffset(port, berth || 0);
    var sp = Gen.seaPad(berth || 0), r = port.radius || 1;
    var crown = (sp.deck + sp.rise) / r + 0.006 / r;
    var stand = off.z + g.lift;
    return [
      { x: off.x, y: off.y, z: crown + SEA_HOLD_KM / r },
      { x: off.x, y: off.y, z: crown },
      { x: off.x, y: off.y, z: stand + SEA_FLARE_KM / r },
      { x: off.x, y: off.y, z: stand },
      { x: off.x, y: off.y, z: stand }
    ];
  }

  /* THE CAR UNDER A HEAVY BAY, and where a hull stands on it at either end
   * of its travel — or null when the bay has none.
   *
   * The converter writes every node the art declares as a moving lift
   * (`extras.motion`, kind 'lift') as a `car`: its box at the position it
   * was modelled, and `d`, the run to the far end of its travel, both in
   * the model's normalised frame — the same frame the berths and route
   * corners are in. The ring's `ringLiftPlatform` sits at the bottom of the
   * heavy bay's well, flush in the floor hatch, and runs down to the spoke
   * decks. A car is THIS bay's when its footprint holds the L stand and its
   * travel is downward.
   *
   * A hull stands on it the way it stands on any deck: `standoff` above
   * the surface, which is how every stand in the game is set. So `top` is
   * where the hull boards and `foot` where it rolls off, exactly `d` apart,
   * which is what lets the renderer move the car by `d * f` and the hull
   * by the same f and have them stay together.
   *
   * Read from the PortLib index entry, not libPort: cars are metadata, and
   * asking for them must not fetch a model's triangles. */
  function liftRide(port, Ls) {
    var R = global.Render, Gen = global.Gen;
    var id = (R && R.portModelFor) ? R.portModelFor(port) : null;
    var lib = id && global.PortLib ? global.PortLib[id] : null;
    var cs = lib && lib.cars;
    if (!cs || !Ls) return null;
    var TOL = 0.01;
    var g = Gen && Gen.bayGeometry ? Gen.bayGeometry(port) : null;
    var ride = (g && g.standoff) || 0;
    for (var i = 0; i < cs.length; i++) {
      var c = cs[i];
      if (!c || !c.min || !c.max || !c.d || !(c.d[2] < 0)) continue;
      if (Ls.x < c.min[0] - TOL || Ls.x > c.max[0] + TOL ||
          Ls.y < c.min[1] - TOL || Ls.y > c.max[1] + TOL) continue;
      if (!(Ls.z > c.max[2])) continue;            // the stand is above it
      /* On the platform as it is drawn. Its box's top is a lamp or a kerb: she
       * rode 2.5 m over the plate at one ring and 2.1 in it at another. */
      var plate = R.carTop ? R.carTop(id, c.node, Ls.x, Ls.y) : null;
      var top = { x: Ls.x, y: Ls.y, z: (plate === null ? c.max[2] : plate) + ride };
      return {
        node: c.node,
        top: top,
        foot: { x: top.x + c.d[0], y: top.y + c.d[1], z: top.z + c.d[2] }
      };
    }
    return null;
  }

  /* ON THE CAR, NOT UNDER IT (2026-11-02). Astra, with a screenshot of a
   * hull hanging in a bore below the yellow platform that was meant to be
   * carrying it: "no elevators in internal elevator shafts ... this needs
   * fixed".
   *
   * A route that rides a lift on its way across (routePhases) boards and
   * alights at two of the converter's corners. Those corners are the
   * shaft's AIR — the converter walks voxels, it does not know a car is
   * there — while the car the renderer draws (drawMovers) can only go
   * where the art's travel lets it. Measured across every model with a
   * ridden lift: the cylinder's bores boarded 0.03 radii BELOW the car's
   * lowest pose, the cradle's hoist 0.01, the spine's hoists 0.002–0.01;
   * at station sizes that is tens of metres of hull hanging under a floor
   * that has stopped. moverPose clamps to the travel, so no amount of
   * renderer could put the car under that hull.
   *
   * So the two ride corners are seated on the car instead: the mover whose
   * axis is the ride's own direction and whose line runs through it, each
   * corner moved to the car's top at that point of its travel (clamped to
   * the travel the art allows), standoff above it — the same height every
   * stand in the game holds a hull at, and the one liftRide uses for the
   * ring's car. The car is then wherever the hull is, by construction. */
  /* The fitted yard carriage berth `i` is, or null (Render.carriageFor). */
  function carriageOf(port, i) {
    var R = global.Render;
    if (!R || !R.carriageFor || !R.portModelFor) return null;
    var sorted = sortedBerths(port);
    if (!sorted || !sorted.length) return null;
    var b = sorted[((i % sorted.length) + sorted.length) % sorted.length];
    return b && b.node ? R.carriageFor(R.portModelFor(port), b.node) : null;
  }

  /* THE SLAB LIFTS ARE LIFTS (2026-12-21). Astra, from her berth at
   * Threshold Dock: "cargo elevators still have the ship fly down through
   * them once the ship could technically reach the exit of the station -
   * the elevator's travel must complete before the ship can move off it,
   * and the slab cargo lifts need to sit flush with the floor plate at the
   * top or bottom of the shaft."
   *
   * Measured on every spine: the way from the heavy bay to the lower bays
   * goes UP the hub lift off the hall floor and then DOWN hoist D, and a
   * route rode one lift, the one Gen.berthRoute names. The other was a
   * corner of the drive: at spine-m 85 m straight up the hub shaft at
   * drive speed, and on the way out the same 85 m down it, with the slab
   * lying on the hall floor the whole time. Two things were missing, and
   * neither was the art's:
   *   - the slab had no pose to be drawn at. Render keeps the art's
   *     upright cars as `cars` (the ring's platform, the spines' hub lift,
   *     the skimmers' sort lift), fits each one's run to the decks at its
   *     two ends (fitCarRuns: at rest its top is flush with the floor it
   *     lies in) and draws it by the pose's `car` - which only the ring's
   *     platform ever was. Even where the hub lift WAS the route's ride
   *     (spine-l's two near bays) she rose and the slab stayed down;
   *   - and nothing knew the routed way climbed a second lift.
   * So: a slab is seated on the renderer's fitted run, not the art's
   * (slabLift, slabSeat); every lift the routed way goes up or down is
   * found and ridden (extraRides, phasesFor); and the pose carries every
   * car it has called (arrivalPose `car`, `movers`).
   *
   * The fitted car definitions are Render's (portDoors().cars); with no
   * renderer, the art's. Null for anything that is not an upright car. */
  function slabLift(port, node) {
    var R = global.Render;
    var id = (R && R.portModelFor) ? R.portModelFor(port) : null;
    if (!id || !node) return null;
    var doors = R.portDoors ? R.portDoors(id) : null;
    var list = (doors && doors.cars) || (global.PortLib && global.PortLib[id] && global.PortLib[id].cars) || [];
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (!c || c.node !== node || !c.min || !c.max || !c.d || c.carriage) continue;
      if (Math.abs(c.d[0]) + Math.abs(c.d[1]) > 1e-9 || !c.d[2]) continue;
      /* Its plate as it is drawn, and not its box's top: 2.3 m of kerb at a
       * large spine (2026-12-25, as liftRide). */
      var plate = R.carTop ? R.carTop(id, node, (c.min[0] + c.max[0]) / 2, (c.min[1] + c.max[1]) / 2) : null;
      return plate === null ? c : { node: c.node, min: c.min, max: [c.max[0], c.max[1], plate], mid: c.mid, d: c.d };
    }
    return null;
  }
  /* Where a slab stops to carry a hull that the route has at `P`: its deck
   * under her keel, `lift` (the standoff every stand holds a hull at)
   * below her. AT AN END OF ITS RUN IT STOPS ON THE END: a route crosses a
   * hall at the height the heavy bay's stand holds her, measured 0.0081,
   * 0.0086 and 0.0099 radii over the three hubs' slabs at rest (8 to 13 m
   * at their sizes), and a slab that came up that far to meet her would
   * stand that far proud of its floor. So within SLAB_SNAP of either end
   * the stop IS the end, flush with the deck there, and she sets down on
   * it (or lifts off it) by that much. Anywhere else along the run it
   * stops where she is - level with whatever she is stepping to, which is
   * where the route got that height from. */
  var SLAB_SNAP = 0.015;           // radii
  function slabSeat(slab, P, lift) {
    var sg = slab.d[2] > 0 ? 1 : -1, trav = Math.abs(slab.d[2]);
    var s = Math.max(0, Math.min(trav, (P.z - lift - slab.max[2]) * sg));
    if (s < SLAB_SNAP) s = 0;
    else if (trav - s < SLAB_SNAP) s = trav;
    return { s: s, at: { x: P.x, y: P.y, z: slab.max[2] + sg * s + lift } };
  }

  /* EVERY OTHER LIFT THE ROUTED WAY TAKES (2026-12-21). The route's own
   * ride is seated before the way is routed (seatRide); this reads the
   * routed way afterwards. A leg of it that runs along a slab's travel,
   * inside its footprint, on its run, is a ride on that slab: its two ends
   * are seated on the slab's stops (slabSeat), a corner added where the
   * stop is not where the route had her - she comes to the lift at the
   * hall's height, stops over it, and sets down - and it is recorded in
   * `rides` for phasesFor to walk as a ride. Slabs only: a hoist flown
   * part-way is not made right by riding it part-way (see liftcarry.test's
   * sweep for where that still happens). */
  var EXTRA_RIDE_MIN = 0.02;       // radii of travel: less is a step, not a ride
  var ON_LINE = 0.004;             // radii off the line to a corner that is still on it (spine-l: 0.001)
  var SLAB_NEAR = 0.02;            // radii round a slab that are still its shaft (measured, see below)
  function extraRides(port, p10) {
    p10.rides = null;
    if (!p10 || !p10.through || p10.car || p10.carriage) return;
    var R = global.Render, Gen = global.Gen;
    var id = (R && R.portModelFor) ? R.portModelFor(port) : null;
    var doors = id && R.portDoors ? R.portDoors(id) : null;
    var cars = doors && doors.cars;
    if (!cars || !cars.length) return;
    var g = Gen && Gen.bayGeometry ? Gen.bayGeometry(port) : null;
    var lift = (g && g.standoff) || 0;
    var T = ROUTED_TRANSFER_LEG;
    var pl = [p10[T]].concat(p10.through, [p10[T + 1]]);
    var found = [];
    for (var i = 1; i + 2 < pl.length; i++) {
      if (i === p10.rideAt) continue;
      var A = pl[i], B = pl[i + 1];
      var dz = B.z - A.z;
      if (Math.abs(dz) < EXTRA_RIDE_MIN || Math.abs(B.x - A.x) + Math.abs(B.y - A.y) > 1e-4) continue;
      for (var c = 0; c < cars.length; c++) {
        var slab = slabLift(port, cars[c] && cars[c].node);
        if (!slab || slab.node === p10.rideMover) continue;
        /* IN ITS SHAFT, WHICH IS WIDER THAN THE SLAB (2026-12-21, the same
         * day). The first cut asked for the leg inside the slab's own
         * footprint, and was measured at 1.32 km, Threshold Dock's size,
         * where the way up stands 0.011 to 0.031 radii inside the edge. The
         * router keeps a hull's clearance in metres, so in a bigger station
         * it hugs the corner it is going round: at 3.5 km and up the climb
         * stands 0.004 to 0.008 radii OUTSIDE the slab, in the gap between
         * it and the hoist's head (spine-s from 3.5 km, spine-m at 6.7),
         * and she flew 455 m of shaft beside the lift. Nothing else plumb
         * on any spine's way, at five sizes from 1.32 to 6.7 km, is nearer
         * a slab than 0.087. */
        if (A.x < slab.min[0] - SLAB_NEAR || A.x > slab.max[0] + SLAB_NEAR || A.y < slab.min[1] - SLAB_NEAR || A.y > slab.max[1] + SLAB_NEAR) continue;
        var sg = slab.d[2] > 0 ? 1 : -1, trav = Math.abs(slab.d[2]);
        var sA = (A.z - lift - slab.max[2]) * sg, sB = (B.z - lift - slab.max[2]) * sg;
        if (Math.min(sA, sB) < -SLAB_SNAP || Math.max(sA, sB) > trav + SLAB_SNAP) continue;
        /* ONE OF ITS STOPS IS AN END OF ITS RUN (2026-12-21, the same day).
         * The first cut took any climb over a slab for a ride, and at
         * skimmer-l bay 5 that was wrong: the sort lift stands in the floor
         * of an open hall 436 m high that the ways to the shelf bays fly
         * (measured: nothing between z 0.32 and 0.635 round the slab, no
         * shaft, no deck), and the slab came 183 m up off the floor to
         * meet her in mid-air and let her go in mid-air 132 m higher. A
         * lift picks up or sets down at a deck. A climb that touches
         * neither end of the run is flight in a room, and is left as the
         * route had it. (The hub lift's ride starts on the hall floor, its
         * rest.) */
        if (Math.min(sA, sB) > SLAB_SNAP && Math.max(sA, sB) < trav - SLAB_SNAP) continue;
        found.push({ i: i, slab: slab });
        break;
      }
    }
    if (!found.length) return;
    var rides = [];
    /* From the far end back, so a corner added does not move one not yet
     * looked at. `i` indexes the polyline; through[i - 1] is the same corner. */
    for (var f = found.length - 1; f >= 0; f--) {
      var fi = found[f].i, sl = found[f].slab;
      var th = p10.through;
      var PA = th[fi - 1], PB = th[fi];
      var seA = slabSeat(sl, PA, lift), seB = slabSeat(sl, PB, lift);
      /* IN THE MIDDLE OF THE SLAB. The routed way climbs the shaft by the
       * side nearest where it is going next (measured 0.011 radii in from
       * the edge at spine-m and 0.012 at spine-l, on slabs 0.069 and 0.057
       * long): a hull as wide as the fleet's widest riding with one side
       * over the edge. She crosses to the slab's middle at the height she
       * came in at, is set down, rides, and crosses to where the way goes
       * on at the height it goes on at. Both crossings are inside the
       * slab's own footprint, over its own run - the one column of the
       * station that is clear by construction. */
      var cx = (sl.min[0] + sl.max[0]) / 2, cy = (sl.min[1] + sl.max[1]) / 2;
      /* NOT PAST IT AND BACK (2027-01-01). Where the way climbs the shaft by
       * its far side, the corner it was routed round is beyond the slab's
       * middle: at the spines she rolled 95 to 150 m past the lift, stopped
       * and backed up on to it, and off it the other way about. The line to
       * that corner runs over the middle already, so she stops there. */
      function over(P, from) {
        var ax = P.x - from.x, ay = P.y - from.y, l = Math.sqrt(ax * ax + ay * ay);
        if (l < 1e-6) return false;
        ax /= l; ay /= l;
        var t = (cx - from.x) * ax + (cy - from.y) * ay;
        return t > 0 && t < l && Math.abs((cx - from.x) * ay - (cy - from.y) * ax) < ON_LINE && Math.abs(P.z - from.z) < 1e-4;
      }
      var line = [p10[T]].concat(th, [p10[T + 1]]);
      var skipA = over(PA, line[fi - 1]), skipB = line[fi + 2] ? over(PB, line[fi + 2]) : false;
      var seq = [skipA ? { x: cx, y: cy, z: PA.z } : PA];
      function add(P) {
        var L0 = seq[seq.length - 1];
        if (Math.abs(L0.x - P.x) + Math.abs(L0.y - P.y) + Math.abs(L0.z - P.z) > 1e-5) seq.push(P);
      }
      add({ x: cx, y: cy, z: PA.z });
      add({ x: cx, y: cy, z: seA.at.z });
      var board = seq.length - 1;                  // of seq: the boarding corner
      seq.push({ x: cx, y: cy, z: seB.at.z });
      add({ x: cx, y: cy, z: PB.z });
      if (!skipB) add(PB);
      var added = seq.length - 2;
      th.splice.apply(th, [fi - 1, 2].concat(seq));
      rides.forEach(function (q) { q.at += added; });
      if (p10.rideAt > fi) p10.rideAt += added;
      rides.unshift({ at: fi + board, node: sl.node, S: [seA.s, seB.s], home: 0, slab: Math.abs(sl.d[2]), run: null });
    }
    /* A way with no ride of its own takes the first as its own. */
    if (!(p10.rideAt >= 1) || !p10.rideS) {
      var first = rides.shift();
      p10.rideAt = first.at; p10.rideMover = first.node; p10.rideS = first.S; p10.rideHome = 0;
      p10.rideSlab = first.slab; p10.rideRun = null; p10.rideFoot = -1;
    }
    p10.rides = rides.length ? rides : null;
  }

  /* THE PLATFORM UNDER HER BAY'S DOOR (2027-01-01, Render.bayHoists), the
   * last ride of a way that has one: the leg of the routed way that runs
   * down its column, found again because the router and the other lifts add
   * corners before it. She sets down on the deck for the ride and lifts off
   * it at the foot, by the stops put in here: after the routing, as
   * extraRides' are, because the router takes a stop part way down a plumb
   * leg for a corner it can do without. The platform waits at the sill (home
   * 0), so she is never held for it, and its run is `travel` down. */
  function bayHoist(port, p10, ho) {
    var th = p10.through, pl = [p10[ROUTED_TRANSFER_LEG]].concat(th, [p10[ROUTED_TRANSFER_LEG + 1]]);
    for (var i = pl.length - 3; i >= 1; i--) {
      var A = pl[i], B = pl[i + 1], on = ho.sill + global.Gen.bayGeometry(port).standoff;
      if (A.z - B.z < ho.travel * 0.9 || Math.abs(A.x - ho.mid[0]) + Math.abs(A.y - ho.mid[1]) > 1e-6 ||
          Math.abs(A.x - B.x) + Math.abs(A.y - B.y) > 1e-6) continue;
      var S = [0, -ho.travel], x = ho.mid[0], y = ho.mid[1];
      th.splice(i, 0, { x: x, y: y, z: on }, { x: x, y: y, z: on - ho.travel });   // after A, which is th[i - 1]
      if (!(p10.rideAt >= 1) || !p10.rideS) {
        p10.rideAt = i + 1; p10.rideMover = ho.node; p10.rideS = S; p10.rideHome = 0;
        p10.rideSlab = 0; p10.rideRun = null; p10.rideFoot = -1;
      } else (p10.rides = p10.rides || []).push({ at: i + 1, node: ho.node, S: S, home: 0, slab: 0, run: null });
      return true;
    }
    return false;
  }

  /* THE HOIST IS THE RIDE THAT IS SEATED (2026-12-21). A route names one
   * ride. Where the way takes a slab and then a hoist, the converter named
   * the hoist at most bays (the spines' far ones: the routed way then finds
   * the slab's shaft by itself, and extraRides rides it) and the slab at
   * spine-l's two near ones - and there the hoist's leg was a corner of the
   * drive like any other: she rode the hub lift 30 m past the hoist's
   * head, flew down the hoist's bore over its car to two thirds of the way
   * (measured 24 to 155 m of air under her keel), stepped off sideways in
   * mid-bore and dropped 21 m to the bay floor. The same fault Astra saw at
   * the hub lift, the other way round.
   *
   * A hoist wants what seatRide does for it and a slab does not: its foot
   * in its recess, the level approaches at each end, the shaft's heading.
   * So where the named ride is a slab's and another leg of the route lies
   * along a hoist's run, the hoist's leg becomes the ride, the slab's two
   * corners go (they were the art's stops for it, 30 m off the hoist's
   * head; the routed way puts them where they are wanted) and so does any
   * corner after the hoist that is still over its run, which was the
   * converter's way down the bore past where the art's travel stopped. */
  function preferHoist(port, p10, stand) {
    var R = global.Render;
    var id = (R && R.portModelFor) ? R.portModelFor(port) : null;
    var lib = id && global.PortLib ? global.PortLib[id] : null;
    var mvs = lib && lib.movers;
    if (!mvs || !mvs.length) return;
    var th = p10.through, k = p10.rideAt;
    var pl = [p10[ROUTED_TRANSFER_LEG]].concat(th, [stand]);
    if (k + 1 >= pl.length - 1) return;
    var A = pl[k], B = pl[k + 1];
    if (Math.abs(B.x - A.x) + Math.abs(B.y - A.y) > 1e-4) return;
    var slab = null;
    (lib.cars || []).forEach(function (c) {
      var sl = slab ? null : slabLift(port, c && c.node);
      if (sl && A.x > sl.min[0] - 0.01 && A.x < sl.max[0] + 0.01 && A.y > sl.min[1] - 0.01 && A.y < sl.max[1] + 0.01) slab = sl;
    });
    if (!slab) return;
    var lm = R.libPort ? R.libPort(id) : null;
    var best = null;
    for (var j = 1; j + 1 < pl.length; j++) {
      if (j === k) continue;
      var P = pl[j], Q = pl[j + 1];
      var dx = Q.x - P.x, dy = Q.y - P.y, dz = Q.z - P.z, dl = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (dl < EXTRA_RIDE_MIN) continue;
      for (var i = 0; i < mvs.length; i++) {
        var mv = mvs[i], ax = mv && mv.axis;
        if (!ax || !mv.mid || !mv.range || mv.node === slab.node || Math.abs(ax[2]) > 0.95) continue;
        if (Math.abs((dx * ax[0] + dy * ax[1] + dz * ax[2]) / dl) < 0.9) continue;
        var rng = mv.range;
        (lm && lm.movers || []).forEach(function (m2) { if (m2.node === mv.node && m2.range) rng = m2.range; });
        var mx = (P.x + Q.x) / 2 - mv.mid[0], my = (P.y + Q.y) / 2 - mv.mid[1], mz = (P.z + Q.z) / 2 - mv.mid[2];
        var al = mx * ax[0] + my * ax[1] + mz * ax[2];
        var ox = mx - ax[0] * al, oy = my - ax[1] * al, oz = mz - ax[2] * al;
        var span = Math.max(mv.max[0] - mv.min[0], mv.max[1] - mv.min[1], mv.max[2] - mv.min[2]);
        if (Math.sqrt(ox * ox + oy * oy + oz * oz) > span * 2 || al < rng[0] || al > rng[1]) continue;
        if (!best || dl > best.dl) best = { j: j, dl: dl, mv: mv, rng: rng };
      }
    }
    if (!best) return;
    /* Corners of `th` to keep: all but the slab's two, and those after the
     * hoist's leg that stand over its run (the stand is not in `th`). */
    var mvB = best.mv, axB = mvB.axis, keep = [], newAt = -1;
    function overRun(C) {
      var s0 = (C.x - mvB.mid[0]) * axB[0] + (C.y - mvB.mid[1]) * axB[1] + (C.z - mvB.mid[2]) * axB[2];
      var sc = Math.max(best.rng[0], Math.min(best.rng[1], s0));
      return C.x > mvB.min[0] + axB[0] * sc && C.x < mvB.max[0] + axB[0] * sc &&
             C.y > mvB.min[1] + axB[1] * sc && C.y < mvB.max[1] + axB[1] * sc;
    }
    var past = true;
    for (var q = 0; q < th.length; q++) {
      var pi = q + 1;                               // its index in pl
      if (pi === k || pi === k + 1) continue;
      if (pi > best.j + 1 && past && overRun(th[q])) continue;
      if (pi > best.j + 1) past = false;
      if (pi === best.j) newAt = keep.length + 1;
      keep.push(th[q]);
    }
    if (newAt < 1) return;
    p10.through = keep;
    p10.rideAt = newAt;
  }

  function seatRide(port, p10, stand, berth) {
    var R = global.Render, Gen = global.Gen;
    var id = (R && R.portModelFor) ? R.portModelFor(port) : null;
    var lib = id && global.PortLib ? global.PortLib[id] : null;
    var mvs = lib && lib.movers;
    if (!mvs || !mvs.length) return;
    var pl = [p10[ROUTED_TRANSFER_LEG]].concat(p10.through, [stand]);
    var k = p10.rideAt;
    if (k + 1 >= pl.length) return;
    var A = pl[k], B = pl[k + 1];
    var dx = B.x - A.x, dy = B.y - A.y, dz = B.z - A.z;
    var dl = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (dl < 1e-9) return;
    var g = Gen && Gen.bayGeometry ? Gen.bayGeometry(port) : null;
    var lift = (g && g.standoff) || 0;
    var best = null, bestOff = Infinity;
    for (var i = 0; i < mvs.length; i++) {
      var mv = mvs[i], ax = mv && mv.axis;
      if (!ax || !mv.mid || !mv.range || !mv.max || !mv.min || mv.freight) continue;   // no ship rides the goods lift
      if (Math.abs((dx * ax[0] + dy * ax[1] + dz * ax[2]) / dl) < 0.9) continue;
      /* How far the ride's midpoint is off the car's line of travel. */
      var mx = (A.x + B.x) / 2 - mv.mid[0], my = (A.y + B.y) / 2 - mv.mid[1], mz = (A.z + B.z) / 2 - mv.mid[2];
      var al = mx * ax[0] + my * ax[1] + mz * ax[2];
      var ox = mx - ax[0] * al, oy = my - ax[1] * al, oz = mz - ax[2] * al;
      var off = Math.sqrt(ox * ox + oy * oy + oz * oz);
      var span = Math.max(mv.max[0] - mv.min[0], mv.max[1] - mv.min[1], mv.max[2] - mv.min[2]);
      if (off > span * 2 || off >= bestOff) continue;
      best = mv; bestOff = off;
    }
    if (!best) return;
    /* A SLAB (2026-12-21): see slabLift. Its stops are its own. */
    var slab = slabLift(port, best.node);
    if (slab) {
      var seA = slabSeat(slab, A, lift), seB = slabSeat(slab, B, lift);
      if (k >= 1 && k - 1 < p10.through.length) p10.through[k - 1] = seA.at;
      if (k < p10.through.length) p10.through[k] = seB.at;
      p10.rideFoot = -1;
      p10.rideMover = best.node;
      p10.rideRun = null;
      p10.rideS = [seA.s, seB.s];
      p10.rideHome = 0;
      p10.rideSlab = Math.abs(slab.d[2]);
      return;
    }
    var ax2 = best.axis;
    /* On the car's DECK (Render.libPort's movers carry it, 2026-11-03), not
     * the top of its box: an inclined car's box stands far above its deck,
     * and the hull rode out through the crown of the bore. */
    var deck = best.max[2], lmv = null;
    var lm = R && R.libPort ? R.libPort(id) : null;
    (lm && lm.movers || []).forEach(function (m2) {
      if (m2.node !== best.node) return;
      lmv = m2;
      if (typeof m2.deck === 'number') deck = m2.deck;
    });
    /* DOWN INTO ITS RECESS (2026-12-16, Render liftRecesses). A car whose
     * foot the renderer has sunk into its floor runs further than the art's
     * travel, and its lower stop is that floor: the deck flush with it, and
     * she drives straight forward off it (or on to it). Only when the ride
     * goes down to that end of the shaft - its lower stop within half the
     * art's travel of the art's own foot - not a stop part-way up. */
    var rng = (lmv && lmv.range) || best.range;
    function along(P) {
      var s0 = (P.x - best.mid[0]) * ax2[0] + (P.y - best.mid[1]) * ax2[1] + (P.z - best.mid[2]) * ax2[2];
      return Math.max(rng[0], Math.min(rng[1], s0));
    }
    /* ...OR ON TO ITS LANDING (2026-12-19, Render liftLandings): a car
     * whose foot could not be sunk stops instead with its downhill end out
     * of its foot door, its deck flush with a platform built out from the
     * bore, and she sets down on that and drives on the same way. */
    var sA0 = along(A), sB0 = along(B), footAt = -1;
    var low = lmv && (lmv.foot || lmv.landing);
    if (low) {
      var lowerB = ax2[2] * sB0 < ax2[2] * sA0;
      var sLow = lowerB ? sB0 : sA0, artSpan = Math.abs(best.range[1] - best.range[0]);
      if (Math.abs(sLow - low.art) <= artSpan * 0.5) footAt = lowerB ? 1 : 0;
    }
    /* ...AND OFF ITS HEAD FLUSH WITH THE FLOOR OVER IT (2026-12-22, Render
     * liftHeads): a car brought up into the floor opening at its top -
     * the cylinders' arm A - stops with its deck at the floor's height,
     * and she drives straight off it there. Only when the ride goes up to
     * that end, as for the foot. */
    var high = lmv && lmv.head, headAt = -1;
    if (high) {
      var upperB = ax2[2] * sB0 > ax2[2] * sA0;
      var sHigh = upperB ? sB0 : sA0, spanH = Math.abs(best.range[1] - best.range[0]);
      if (Math.abs(sHigh - high.art) <= spanH * 0.5) headAt = upperB ? 1 : 0;
    }
    function seatS(P, which) { return which === footAt ? low.s : which === headAt ? high.s : along(P); }
    function seat(P, which) {
      var s = seatS(P, which);
      return { x: best.mid[0] + ax2[0] * s, y: best.mid[1] + ax2[1] * s,
               z: deck + ax2[2] * s + lift };
    }
    /* `through` holds corners 1..n of the polyline; the last corner may be
     * the stand itself, which is not ours to move. */
    if (k >= 1 && k - 1 < p10.through.length) p10.through[k - 1] = seat(A, 0);
    if (k < p10.through.length) p10.through[k] = seat(B, 1);
    p10.rideFoot = footAt;
    p10.rideMover = best.node;
    /* THE SHAFT'S LONG AXIS, ON THE LEVEL (2026-12-12), for arrivalPose to
     * lay the hull along while she is on the car (see railPlan). Null for
     * a car that runs plumb: a vertical shaft has no long axis to lie on. */
    var rl0 = Math.sqrt(ax2[0] * ax2[0] + ax2[1] * ax2[1]);
    p10.rideRun = rl0 > 1e-6 ? [ax2[0] / rl0, ax2[1] / rl0] : null;
    /* WHERE THE CAR STOPS AT EACH END, along its own axis (2026-11-09), so
     * the car can be SENT there ahead of the hull rather than following
     * her (Render.moverPose used to snap the car under whoever was nearest
     * and otherwise leave it where the art put it — the pad at the top of
     * the shaft while she drove up to its foot). See moverAt. */
    p10.rideS = [seatS(A, 0), seatS(B, 1)];
    /* HOME IS THE FOOT (2026-12-20). Home was where the art left the car,
     * `0` along its run, and for an inclined hoist that is part-way up:
     * measured on the library, deck 72 to 240 m over the floor of its foot
     * room, the wedge under the deck standing in the room like a wall, and
     * on the spine and the cradle one of the shaft's blast doors held open
     * around it. Astra, with a picture of Anchor Yard's: "this thing
     * should not block the entry to the elevator shaft itself, it needs to
     * continue past the middle of the room and embed flush with the deck
     * plate". So a car with a recess, or a landing where it could not be
     * sunk, is called from that stop and goes back to it (Render.moverPose
     * rests it there too, when no one has called it). A car with neither
     * keeps the art's pose. A ride that starts at the head now waits for
     * the car to come the whole run rather than half of it; the hold at
     * the door (`wait` in routePhases) is already sized from the distance. */
    /* A car brought up flush into the floor at its head (Render liftHeads)
     * rests there instead, so the floor it fills is whole while no one
     * rides: at the cylinders' arm A the foot is a landing in a room of
     * its own, and an empty car slot is in the hall floor. The cradles'
     * hoist, which got its head on 2026-12-23, rests at its foot recess
     * behind its doors (Astra, 2026-12-24: "Wait at the bottom"). The choice is
     * Render's (moverHome, and REST_AT_HEAD beside it to turn it round),
     * so a car is called from the stop it was drawn at. */
    var home = lmv && R.moverHome ? R.moverHome(lmv) : null;
    p10.rideHome = home ? home.s : Math.max(rng[0], Math.min(rng[1], 0));

    /* ON AND OFF AN INCLINED CAR ALONG ITS RAILS (2026-11-04). A car in a
     * 45-degree bore (the cylinders' arms) stops at the bore's mouth, inside
     * the tube: the tube's walls run past it on every side but the end. The
     * route to the boarding stop was handed to clearRoute as one straight
     * leg from wherever the hull last was, which comes in through the tube's
     * side wall, and the route search had to find the mouth on a grid as
     * coarse as the bore is narrow (12 thousandths of a radius a cell at
     * cylinder-s, the bore 54 across): at arm B's hub end it never did.
     * Measured at Waypoint Dock's radius, every cylinder bay on arm B and
     * every arm-A bay before its bore was turned keel-down. So she drives
     * onto the car the way the car runs: a corner out along its axis past
     * the end of its run, by the car's own half-length and a hull's span,
     * and straight in from there; and off it the same way at the far end.
     * Not for an upright lift, which is boarded from the side. */
    if (!(Math.abs(ax2[2]) > 0.2 && Math.abs(ax2[2]) < 0.95) || !(k >= 1) || k >= p10.through.length) return;
    var hx = (best.max[0] - best.min[0]) / 2, hy = (best.max[1] - best.min[1]) / 2, hz = (best.max[2] - best.min[2]) / 2;
    var carHalf = Math.abs(hx * ax2[0]) + Math.abs(hy * ax2[1]) + Math.abs(hz * ax2[2]);
    /* The car's box is boxed round its tilted length, so the sum above is
     * its whole half-length along the run or more; a hull's span beyond. */
    var fh = fleetHalf(), r = port.radius || 1;
    var out = carHalf * 0.5 + (fh.w * 2) / r;
    var sOn = p10.through[k - 1], sOff = p10.through[k];
    var sa = (sOn.x - best.mid[0]) * ax2[0] + (sOn.y - best.mid[1]) * ax2[1] + (sOn.z - best.mid[2]) * ax2[2];
    var sb = (sOff.x - best.mid[0]) * ax2[0] + (sOff.y - best.mid[1]) * ax2[1] + (sOff.z - best.mid[2]) * ax2[2];
    var sg = sa < sb ? -1 : 1;
    /* LEVEL ON AND LEVEL OFF (2026-11-09). Astra's drawing of the inclined
     * cargo elevator: the pad sits flush in a recess at the foot and stops
     * flush with the floor at the head, level the whole way, and the ship
     * drives straight on at the bottom and straight off at the top. So the
     * corners either side of the ride are out along the incline's HEADING
     * (its level part), at the pad's own height at that end — not out along
     * the 45-degree rails, which had her climbing onto the pad from below
     * and off it into the air. */
    var hx2 = ax2[0], hy2 = ax2[1], hl2 = Math.sqrt(hx2 * hx2 + hy2 * hy2) || 1;
    hx2 /= hl2; hy2 /= hl2;
    function rails(P, s) { return { x: P.x + ax2[0] * s, y: P.y + ax2[1] * s, z: P.z + ax2[2] * s }; }
    function level(P, s) { return { x: P.x + hx2 * s, y: P.y + hy2 * s, z: P.z }; }
    /* ONLY WHERE THE ART HAS ROOM FOR IT (2026-11-10). Level off the head
     * of a cradle's incline runs out of the station (no upper floor at the
     * pad's height there), and level onto the foot of a cylinder's arm runs
     * into the shaft's own floor (no recess yet), which the router then
     * went round from above and dropped her onto the pad. So each end's
     * level corner has to be inside the station, and the leg to it clear
     * for the widest hull in the fleet; a shorter one is tried, and failing
     * those the end is boarded along the rails as before. `rideLevel`
     * records which ends are level, so the tests can say which still want
     * the recess or the landing. */
    var solid = stationSolidity(port), halfM = { w: fh.w / r, h: fh.h / r };
    function inside(P) {
      return !solid || !R.solidityAt || R.solidityAt(solid, P.x, P.y, P.z) !== R.SOLID_OUT;
    }
    function legOK(A, C, offSeat) {
      for (var f = 1; f <= 8; f++) {
        var u = f / 8;
        if (!inside({ x: A.x + (C.x - A.x) * u, y: A.y + (C.y - A.y) * u, z: A.z + (C.z - A.z) * u })) return false;
      }
      /* Off the seat on to a landing, a side she already rides in (the
       * rolled arm bores' low wall: Render routeLegClearOffSeat) is judged
       * from where she comes clear of it. */
      if (offSeat && R.routeLegClearOffSeat) return R.routeLegClearOffSeat(id, [A.x, A.y, A.z], [C.x, C.y, C.z], halfM);
      return !R.routeLegClear || R.routeLegClear(id, [A.x, A.y, A.z], [C.x, C.y, C.z], halfM);
    }
    /* The longest clear level stub, from the full run-out down to just
     * over a hull's half-width: at the head of the cylinders' and cradles'
     * inclines the upper floor stands a step above the pad 30-40 m out
     * (the flush landing is still to be modelled), and a 20 m stub is
     * clear there where the full run-out is not. */
    var minOut = (fh.w * 1.2) / r;
    /* ROOM FOR HER AT THE CORNER, OFF A RECESSED FOOT (2026-12-16). The
     * leg is cast from the pad to the corner, which proves the corner's
     * centre clear and nothing past it. Off the foot of an incline that
     * now comes all the way down into its recess (Render liftRecesses) the
     * full run-out reaches the foot room's far wall: spine-m's hoist D,
     * corner 36 m out and the wall 36 m out, a hull standing half in it.
     * So off a recessed foot the leg is proved a hull's half-span past the
     * corner as well. The other ends keep the old test - their stubs were
     * measured against it, and the heads still want their landings. */
    /* And there the stub may be as short as a third of a half-width: the
     * foot room of spine-l's hoist D has its wall 27 m out, which leaves
     * 14 m of floor before her nose is in it - under the 15 m the other
     * ends start from - and the fallback, on down the rails, ran her into
     * her own pit. A short level step off the pad is still straight off. */
    /* ON THE LANDING, all of her: off the car's downhill end by a hull's
     * half-length at the least, and that far short of the landing's outer
     * edge at the most - the stub from the seat, at the car's middle, is
     * the car's downhill half and that much of the landing. */
    var landing = footAt >= 0 && lmv && !lmv.foot && lmv.landing && lmv.level ? lmv.landing : null;
    function corner(P, s, room, onLanding) {
      var full = Math.abs(s), sgn = s < 0 ? -1 : 1, least = room ? Math.min(minOut, (fh.w * 0.35) / r) : minOut;
      if (onLanding) {
        least = lmv.level.hlDn + fh.w / r;
        full = Math.max(least, Math.min(full, lmv.level.hlDn + landing.len - fh.w / r));
      }
      for (var ti = 0; ti <= 12; ti++) {
        var len = full - (full - least) * ti / 12;
        if (!(len >= least - 1e-12)) break;
        var C = level(P, sgn * len);
        if (legOK(P, room ? level(P, sgn * (len + room)) : C, onLanding)) return { c: C, level: true };
      }
      return { c: rails(P, s), level: false };
    }
    var roomOn = footAt === 0 ? fh.w / r : 0, roomOff = footAt === 1 ? fh.w / r : 0;
    var cOn = corner(sOn, sg * out, roomOn, landing && footAt === 0),
        cOff = corner(sOff, -sg * out, roomOff, landing && footAt === 1);
    var onC = cOn.c, offC = cOff.c;
    p10.rideLevel = [cOn.level, cOff.level];
    var t = p10.through, pre = t.slice(0, k - 1), post = t.slice(k + 1);
    /* THE ART'S CORNER FOR THE OLD STOP (2026-12-16). The art's route
     * comes round to where its car used to stop, up in the air at the
     * bore's mouth, and turns there. With the car down in its recess that
     * corner is behind her and above her: off cradle-m's foot she drove
     * 55 m out across the floor, climbed 85 m and went 112 m back over the
     * pit to reach it before she could leave (spine-s's hoist U and
     * skimmer-s the same on the way in). Such a corner - more than half
     * the stub back towards the car, and higher than the hull stands - is
     * dropped, and so is the next if it is the same (cradle-m's turn for
     * the door, 46 m back and 64 m up), and the leg goes from the stub to
     * the first corner ahead. The transfer stand and the transfer leg's own
     * foot are never dropped. */
    function stale(C, S, N) {
      var ux = C.x - S.x, uy = C.y - S.y, ul = Math.sqrt(ux * ux + uy * uy);
      if (!(ul > 1e-9)) return false;
      var back = ((N.x - C.x) * ux + (N.y - C.y) * uy) / ul;
      return back < -ul / 2 && N.z - C.z > (fh.h * 2) / r;
    }
    /* UNDER THE LANDING. The art's route came up to the car's old stop
     * from underneath, through its wedge (the Syndicate hoist's climbed
     * 200 m straight up under it): a corner under the landing or the car
     * at its stop, lower than she stands on it, is dropped, and the route
     * is found again from the corner before it to the landing's stub. */
    function under(C) {
      if (!landing) return false;
      var L2 = lmv.level, ux2 = L2.uphill[0], uy2 = L2.uphill[1];
      var dx2 = C.x - lmv.mid[0], dy2 = C.y - lmv.mid[1];
      var a2 = dx2 * ux2 + dy2 * uy2, c2 = Math.abs(-dx2 * uy2 + dy2 * ux2);
      var hw2 = Math.max(landing.hw, L2.hw) + fh.w / r;
      return a2 > landing.a0 - fh.w / r && a2 < landing.a1 + L2.hlDn + L2.hlUp && c2 < hw2 &&
             C.z < landing.deck + lift - (fh.h * 0.5) / r;
    }
    while (footAt === 1 && cOff.level && post.length && (stale(offC, t[k], post[0]) || under(post[0]))) post = post.slice(1);
    while (footAt === 0 && cOn.level && pre.length && (stale(onC, t[k - 1], pre[pre.length - 1]) || under(pre[pre.length - 1]))) pre = pre.slice(0, -1);
    /* IN OVER THE LANDING'S END (2026-12-19). With the art's climb up
     * under the car dropped, the corner before the stub was the transfer
     * stand itself - cylinder-m's 3.2 km off and 177 m under the deck at
     * the test radius - and the router, asked for that whole leg in one,
     * found no open route for any of the eight cylinder berths riding
     * arm B or C (interiors.test), and bridged it straight. So she lines
     * up out past the landing's outer end, at the stub's height, and
     * comes in along it: the router's leg ends in the open room, and the
     * last one, along the landing to the stub, is proved here. Leaving,
     * the same corner after the stub. Of the run-outs that are clear, the
     * first with a straight leg from the corner beyond it is taken, so the
     * router has nothing left to find; failing that, one with a straight
     * drop under it (towards the far corner's height) and a straight leg
     * from there. cylinder-l's arm C, from its stand 4.6 km off and 218 m
     * under the deck, has neither straight in to 50 m past its landing's
     * end, and the router found no way there on its grid; 200 m past it
     * and 170 m down is straight in. Failing every one, the nearest clear
     * run-out, and the router is asked as before. */
    var LEAD_RUN = [4, 8, 12, 16, 24], LEAD_DROP = [0, 0.25, 0.5, 0.75, 1];
    function lead(C, far) {
      if (!landing) return null;
      var L2 = lmv.level, ux2 = L2.uphill[0], uy2 = L2.uphill[1];
      var aC = (C.x - lmv.mid[0]) * ux2 + (C.y - lmv.mid[1]) * uy2;
      var first = null, F = far ? [far.x, far.y, far.z] : null;
      for (var li = 0; li < LEAD_RUN.length; li++) {
        var d = aC - landing.a0 + (LEAD_RUN[li] * fh.w) / r;
        var A = { x: C.x - ux2 * d, y: C.y - uy2 * d, z: C.z };
        if (!inside(A) || !legOK(C, A)) continue;
        if (!first) first = [A];
        if (!F || !R.routeLegClear) return [A];
        for (var di = 0; di < LEAD_DROP.length; di++) {
          var lo = { x: A.x, y: A.y, z: C.z + (far.z - C.z) * LEAD_DROP[di] };
          if (di > 0 && (!inside(lo) || !legOK(A, lo))) break;
          if (R.routeLegClear(id, F, [lo.x, lo.y, lo.z], halfM, farDoors)) return di > 0 ? [lo, A] : [A];
        }
      }
      return first;
    }
    /* The leg in from the corner before is judged with the doors the
     * transfer is routed with (Sim transferJob): the two bays' blast doors
     * open. With every bay's shut, the stand's own door is in the way. */
    var apE2 = Gen && Gen.berthApertures && typeof p10.entry === 'number' ? Gen.berthApertures(port, p10.entry) : null;
    var apD2 = Gen && Gen.berthApertures && typeof berth === 'number' ? Gen.berthApertures(port, berth) : null;
    var farDoors = R.routeDoors ? R.routeDoors(apE2 && apE2.mid, apD2 && apD2.mid) : null;
    var leadOn = footAt === 0 && cOn.level ? lead(onC, pre.length ? pre[pre.length - 1] : p10[ROUTED_TRANSFER_LEG]) : null,
        leadOff = footAt === 1 && cOff.level ? lead(offC, post.length ? post[0] : stand) : null;
    if (leadOn) pre = pre.concat(leadOn);
    if (leadOff) post = leadOff.slice().reverse().concat(post);
    p10.through = pre.concat([onC, t[k - 1], t[k], offC], post);
    /* The boarding stop is the corner after the stub: polyline index
     * pre.length + 2 (k + 1 when nothing was dropped). */
    p10.rideAt = pre.length + 2;
  }

  /* THE TRANSFER THROUGH OPEN SPACE ONLY (2026-11-03). The route's corners
   * are the converter's, pulled taut on a grid that let a line cross a
   * carrier "deck plating and all" (Render.clearRoute has the measurement:
   * 85 of 131 routed berths had the transfer or the lift through a surface).
   * The transfer leg's polyline is handed to Render.clearRoute in pieces
   * between its FIXED points — the car's foot or the L stand, the two stops
   * of a ridden lift, the stand — so a ride stays a ride and a stand stays
   * where the hull is parked, and only the legs that cross a surface are
   * routed again.
   *
   * Her cross-section is the fleet's widest: every hull is drawn to the
   * same 25 m span, and the widest of them (the runner, the heavy enforcer)
   * fill all of it across, so a route clear for the fleet's half-width and
   * half-height is clear for whichever hull is riding it. Cached per port,
   * berth and model: the routing is a grid search, done once. */
  var TRANSFER_CACHE = {};
  var fleetHalfKm = null;
  function fleetHalf() {
    if (fleetHalfKm) return fleetHalfKm;
    var R = global.Render, w = 0, h = 0;
    var kinds = (R && R.HULL_ASSIGN) ? Object.keys(R.HULL_ASSIGN) : [];
    for (var i = 0; i < kinds.length; i++) {
      var sp = R.hullSpan(kinds[i]);
      if (!sp) continue;
      if (sp.w / 2 > w) w = sp.w / 2;
      if (sp.h / 2 > h) h = sp.h / 2;
    }
    if (!(w > 0)) w = h = ((R && R.SHIP_LEN) || 0.025) / 2;
    fleetHalfKm = { w: w, h: h };
    return fleetHalfKm;
  }
  function transferKey(port, berth, role) {
    return port.id + '#' + berth + '@' + role + '/' + (port.radius || 1);
  }
  /* The routing itself, as a generator (Render.clearRouteJob): run to the
   * end at once by clearTransfer, or a slice a frame by warmTransfers. */
  function* transferJob(port, berth, p10) {
    var R = global.Render;
    var role = R.portModelFor(port), r = port.radius || 1;
    var T = ROUTED_TRANSFER_LEG;
    var pl = [p10[T]].concat(p10.through, [p10[T + 1]]);
    var arr = pl.map(function (p) { return [p.x, p.y, p.z]; });
    var fh = fleetHalf(), half = { w: fh.w / r, h: fh.h / r };
    var k = p10.rideAt;
    /* The pieces routed, either side of the ride. A LEVEL APPROACH (seatRide,
     * `rideLevel`) is kept exactly as built and not handed to the router:
     * it was proved clear and inside when it was made, and routing it again
     * found its way round the recess-less foot from above and dropped her
     * onto the pad (lanes.test, 2026-11-10). */
    var segs = [];
    if (k >= 1 && k + 1 < arr.length) {
      var lv = p10.rideLevel || [false, false];
      var a0 = (lv[0] && k >= 2) ? k - 1 : k;
      var b0 = (lv[1] && k + 2 < arr.length - 1) ? k + 2 : k + 1;
      segs.push({ pts: arr.slice(0, a0 + 1), route: true });
      if (a0 < k) segs.push({ pts: arr.slice(a0, k + 1), route: false, join: true });
      segs.push({ board: true });
      if (b0 > k + 1) {
        segs.push({ pts: arr.slice(k + 1, b0 + 1), route: false });
        segs.push({ pts: arr.slice(b0), route: true, join: true });
      } else segs.push({ pts: arr.slice(k + 1), route: true });
    } else segs.push({ pts: arr, route: true });
    var outA = [], rideAt = -1, blocked = 0;
    /* The two bays' blast doors open, every other bay's shut (routeDoors). */
    var Gn = global.Gen;
    var apE = Gn && Gn.berthApertures && typeof p10.entry === 'number' ? Gn.berthApertures(port, p10.entry) : null;
    var apD = Gn && Gn.berthApertures ? Gn.berthApertures(port, berth) : null;
    var rdoors = R.routeDoors ? R.routeDoors(apE && apE.mid, apD && apD.mid) : null;
    var tj = R.trianglesJob ? R.trianglesJob(role) : null;
    if (tj) yield* tj;
    /* THE PAPER (2026-11-09, Render.axialRouteJob): the model's own axes,
     * each bay's frame, and a ridden lift's level heading. */
    var frames = [];
    function bayFrame(ap) {
      if (!ap || !ap.normal) return;
      var n = ap.normal, up = ap.up || [0, 0, 1];
      var dn = n[0] * up[0] + n[1] * up[1] + n[2] * up[2];
      var w = [up[0] - n[0] * dn, up[1] - n[1] * dn, up[2] - n[2] * dn], wl = Math.sqrt(w[0] * w[0] + w[1] * w[1] + w[2] * w[2]);
      if (!(wl > 1e-6)) return;
      w = [w[0] / wl, w[1] / wl, w[2] / wl];
      frames.push({ u: n.slice(), w: w, v: [w[1] * n[2] - w[2] * n[1], w[2] * n[0] - w[0] * n[2], w[0] * n[1] - w[1] * n[0]] });
    }
    bayFrame(apE); bayFrame(apD);
    var lib0 = global.PortLib && global.PortLib[role];
    (lib0 && lib0.movers || []).forEach(function (mv) {
      if (mv.node !== p10.rideMover || !mv.axis) return;
      var hl = Math.sqrt(mv.axis[0] * mv.axis[0] + mv.axis[1] * mv.axis[1]);
      if (hl < 1e-6) return;
      var h = [mv.axis[0] / hl, mv.axis[1] / hl, 0];
      frames.push({ u: h, v: [-h[1], h[0], 0], w: [0, 0, 1] });
    });
    var offAxis = 0;
    for (var pi = 0; pi < segs.length; pi++) {
      var sg0 = segs[pi];
      if (sg0.board) { rideAt = outA.length - 1; continue; }   // the boarding stop
      var got = sg0.pts;
      if (sg0.route && got.length >= 2) {
        got = (R.clearRouteJob ? (yield* R.clearRouteJob(role, sg0.pts, half, rdoors))
                               : R.clearRoute(role, sg0.pts, half, rdoors)) || sg0.pts;
        if (got.blocked && R.routeLegClear) {
          /* Next to the boarding stop, or to the fixed level stub beside it. */
          var nx1 = segs[pi + 1], nx2 = segs[pi + 2], pv1 = segs[pi - 1], pv2 = segs[pi - 2];
          var seatSide = (nx1 && (nx1.board || (!nx1.route && nx2 && nx2.board))) ? 1
                       : (pv1 && (pv1.board || (!pv1.route && pv2 && pv2.board))) ? -1 : 0;
          if (seatSide) {
            var alt = yield* lineUpJob(role, sg0.pts, seatSide, seatSide > 0 ? arr[k] : arr[k + 1], half, rdoors, R);
            if (alt) got = alt;
          }
        }
        blocked += got.blocked || 0;
        if (R.axialRouteJob && got.length >= 2) {
          var ax2 = yield* R.axialRouteJob(role, got, half, rdoors, frames);
          if (ax2) { offAxis += ax2.offAxis || 0; got = ax2; }
        }
      }
      for (var q = sg0.join ? 1 : 0; q < got.length; q++) outA.push(got[q]);
    }
    return { pts: outA, rideAt: rideAt, blocked: blocked, offAxis: offAxis };
  }
  /* LINED UP BEFORE THE STUB (2026-12-23). Since the feet of the
   * cylinders' arms B and C are recessed flush with their plated floors
   * (Render floorOpening, 1.9.0), the level stub she drives onto the car
   * from is down on that floor, and the leg to it from the next bay along
   * grazes the hall's wall: cylinder-l b7 and cylinder-m b5, entering by
   * bays 6 and 4 and riding arm C, "no open route found". clearRoute's
   * dog-legs are along the model's axes and its grid is coarser than the
   * gap, but a clear way in was there all along: come up behind the stub,
   * out along the line from the car through it, a little to one side, and
   * then straight on to it - as she drives onto the car itself. So only
   * where the routing found no open route, the stub's end of the segment
   * (its last point before boarding, or its first after) is approached
   * from such a point: out 3 to 60 hull half-widths behind the stub, at
   * most 5 to a side, nearest first, each leg judged as clearRoute judges
   * one; and the segment routed again with it in, kept only if that is
   * clear. A route that was clear never comes here, so none moved. */
  var LINEUP_TRIES = 8;
  function* lineUpJob(role, pts, side, seat, half, rdoors, R) {
    var n = pts.length;
    var flip = side < 0, P = flip ? pts.slice().reverse() : pts;
    var stub = P[n - 1];
    if (!seat || !stub) return null;
    var dx = stub[0] - seat[0], dy = stub[1] - seat[1], dl = Math.sqrt(dx * dx + dy * dy);
    if (!(dl > 1e-9)) return null;
    dx /= dl; dy /= dl;
    var w = half.w, from = P[n - 2], tries = 0;
    var outs = [], sides = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5];
    for (var t = 3; t <= 60; t += 1.5) outs.push(t);
    for (var si = 0; si < sides.length; si++) {
      for (var ti = 0; ti < outs.length; ti++) {
        yield 0;
        var o = sides[si] * w, tt = outs[ti] * w;
        var Q = [stub[0] + dx * tt - dy * o, stub[1] + dy * tt + dx * o, stub[2]];
        if (!R.routeLegClear(role, Q, stub, half, rdoors)) continue;
        if (!R.routeLegClear(role, from, Q, half, rdoors)) continue;
        /* A budget: the search runs only where routing already failed, and
         * where nothing lines up (a route blocked for another reason) a
         * full re-route per candidate is minutes of grid search. */
        if (++tries > LINEUP_TRIES) return null;
        var tryP = P.slice(0, n - 1).concat([Q, stub]);
        var routed = (R.clearRouteJob ? (yield* R.clearRouteJob(role, tryP, half, rdoors)) : R.clearRoute(role, tryP, half, rdoors)) || tryP;
        if (routed.blocked) continue;
        var outPts = flip ? routed.slice().reverse() : routed;
        outPts.blocked = 0;
        return outPts;
      }
    }
    return null;
  }
  /* While warmTransfers is building a job it wants orbitalPath's polyline
   * and not the routing: set, clearTransfer hands p10 back here instead. */
  var deferTransfer = null;
  function clearTransfer(port, berth, p10) {
    var R = global.Render;
    if (!R || !R.clearRoute || !R.portModelFor) return;
    var role = R.portModelFor(port);
    var key = transferKey(port, berth, role);
    var hit = TRANSFER_CACHE[key];
    if (!hit && deferTransfer) { deferTransfer.p10 = p10; deferTransfer.key = key; return; }
    if (!hit) {
      var t0 = nowMs();
      var job = transferJob(port, berth, p10), r;
      do { r = job.next(); } while (!r.done);
      hit = TRANSFER_CACHE[key] = r.value;
      transferStats.cold++;
      transferStats.coldMs += nowMs() - t0;
    }
    var pts = hit.pts;
    p10.through = pts.slice(1, -1).map(function (p) { return { x: p[0], y: p[1], z: p[2] }; });
    if (p10.rideAt >= 1) p10.rideAt = hit.rideAt;
    p10.blocked = hit.blocked;
    p10.offAxis = hit.offAxis || 0;
    return true;
  }
  function nowMs() {
    return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  }

  /* ROUTED BEFORE SHE ASKS (2026-11-03). The first arrival at a routed berth
   * paid its route search in the frame the rail first asked for the path:
   * measured on cut-sweep's stations in node, 0.1-1.1 s for one berth and
   * 10.7 s across a system's 58 (a frame-long stall at the docking clamp,
   * the worst place for one). So after system entry the berths of every
   * station in it are routed here, a few milliseconds a frame, nearest port
   * first, into the same cache clearTransfer reads. A job is built from the
   * same polyline the rail would build (orbitalPath, with the routing
   * deferred) and runs the same generator, so the cached answer is the one
   * the cold path would have found. A cache miss at arrival is then rare,
   * and when it happens it costs what it always did.
   *
   * Only stations whose model the renderer has already built (portReady):
   * building a model's library and doors is its own half-second, and the
   * renderer pays that the first time it draws the station anyway. Nothing
   * here is stored in a save. */
  var warm = { sys: null, queue: null, job: null, done: 0 };
  var transferStats = { cold: 0, coldMs: 0, warmed: 0, warmMs: 0, slices: 0, worstSliceMs: 0, worstPrepMs: 0 };
  /* Still being worked out for this station. */
  function warmingTransfers(port) {
    return !!(warm.job && warm.job.port === port) || (warm.queue || []).some(function (w) { return w.port === port; });
  }
  function warmTransfers(sys, budgetMs, near) {   // near: a port to route first
    var R = global.Render, Gen = global.Gen;
    if (!sys || !R || !R.clearRouteJob || !R.portModelFor || !Gen || !Gen.berthRoute) return 0;
    if (warm.sys !== sys) {
      warm.sys = sys; warm.job = null; warm.done = 0;
      var ports = (sys.ports || []).filter(function (p) { return p && !p.surface && p.docking; });
      /* The port she is flying to first, if she is flying to one. */
      if (near) ports.sort(function (a, b) { return (b === near) - (a === near); });
      warm.queue = [];
      ports.forEach(function (p) {
        /* Only a modelled station has routed berths (a carrier, a hall
         * station with no model, has nothing to warm). */
        var role0 = R.portModelFor(p);
        if (!role0 || !global.PortLib || !global.PortLib[role0]) return;
        var nb = Math.max(1, Gen.bayGeometry(p).berths || 1);
        /* A direct berth needs only its deck found; a routed one, the
         * decks and then the route. */
        var entries = {};
        for (var i = 0; i < nb; i++) {
          var rt0 = Gen.berthRoute(p, i);
          warm.queue.push({ port: p, berth: i, routed: !!rt0 });
          if (rt0) entries[rt0.entry] = true;
        }
        /* And, knowing the ways through a heavy bay, where in it its own
         * berth is (layBy). */
        for (var ent in entries) warm.queue.push({ port: p, berth: +ent, lay: true });
      });
    }
    var t0 = nowMs(), budget = budgetMs > 0 ? budgetMs : 3, did = 0;
    while (nowMs() - t0 < budget) {
      if (!warm.job) {
        if (!warm.queue.length) break;
        var w = warm.queue[0], s1 = nowMs();
        var role = R.portModelFor(w.port);
        if (!role || (R.portReady && !R.portReady(role))) {
          /* Not drawn yet: to the back, and stop if every one waiting is. */
          warm.queue.push(warm.queue.shift());
          if (++did > warm.queue.length) break;
          continue;
        }
        /* The model's triangle index first, in slices: the decks, the doors'
         * entry lines and the routing all ask it. */
        var tjw = R.trianglesJob ? R.trianglesJob(role) : null;
        if (tjw) { warm.job = { key: null, kind: 'triangles ' + role, gen: tjw, ms: 0 }; break; }
        var key0 = transferKey(w.port, w.berth, role);
        if (w.routed && TRANSFER_CACHE[key0]) { warm.queue.shift(); continue; }
        /* The decks the rail stands on first (Render.berthDeckJob), each a
         * job of its own: the rail's polyline asks for them, and finding
         * one is a few dozen casts through the whole model. */
        var rtw = Gen.berthRoute(w.port, w.berth), need = -1;
        [w.berth, rtw ? rtw.entry : w.berth].forEach(function (j) {
          if (need < 0 && R.berthDeckReady && !R.berthDeckReady(role, j)) need = j;
        });
        if (need >= 0) { warm.job = { key: null, kind: 'deck ' + role + ' b' + need, gen: R.berthDeckJob(role, need), ms: 0 }; break; }
        warm.queue.shift();
        if (w.lay && !layByReady(w.port, w.berth)) {
          warm.job = { key: null, kind: 'lay-by ' + role + ' b' + w.berth, gen: layByJob(w.port, w.berth, layKey(w.port, w.berth)), port: w.port, ms: 0 };
          break;
        }
        if (!w.routed) continue;
        deferTransfer = {};
        try { orbitalPath(w.port, w.berth); } finally { var d = deferTransfer; deferTransfer = null; }
        if (!d.p10 || TRANSFER_CACHE[d.key]) continue;
        warm.job = { key: d.key, kind: 'route ' + d.key, gen: transferJob(w.port, w.berth, d.p10), ms: 0 };
        var pm = nowMs() - s1;
        if (pm > transferStats.worstPrepMs) transferStats.worstPrepMs = pm;
        /* A job's set-up (the rail's own polyline) is a slice of its own. */
        break;
      }
      var s0 = nowMs(), r = warm.job.gen.next(), sl = nowMs() - s0;
      warm.job.ms += sl;
      transferStats.slices++;
      if (sl > transferStats.worstSliceMs) { transferStats.worstSliceMs = sl; transferStats.worstSlice = warm.job.kind; }
      if (r.done && !warm.job.key) { warm.job = null; continue; }    // a deck, found
      if (r.done) {
        TRANSFER_CACHE[warm.job.key] = r.value;
        transferStats.warmed++;
        transferStats.warmMs += warm.job.ms;
        warm.done++;
        warm.job = null;
      }
    }
    /* How many berths are still to route (0: this system is done). */
    return warm.queue.length + (warm.job ? 1 : 0);
  }

  /* The station's, in the same frame and the same five slots.
   *
   * THE MODELLED ROUTE is a straight line along the berth's own normal:
   * hold, the door plane, the door plane again while the leaves run back,
   * the throat floor, the throat floor again while the inner gate opens.
   * The waypoints repeat because two of the five legs are things happening
   * TO the hull rather than moves by it — the same reason the surface
   * table's last leg goes nowhere.
   *
   * THE HALL is the fallback, for a station whose model declares no berths
   * at all. There is no throat to be drawn along, so the route is the one
   * the hatch describes: hold off the hub face, then in and across to a
   * stand in a single move. Gen.stationBay owns that geometry and this
   * reads it rather than repeating any of it. */
  /* `lane`: to the middle of a heavy bay, for a ship going on through it to
   * another berth, and not to the bay's own (layBy). */
  function orbitalPath(port, berth, lane) {
    var Gen = global.Gen;
    var g = Gen.bayGeometry(port);
    var off = Gen.berthOffset(port, berth || 0, !!lane);
    var z = off.z + g.lift;
    var ap = Gen.berthApertures ? Gen.berthApertures(port, berth || 0) : null;

    /* IN THROUGH THE HEAVY BAY (2026-09-24). Astra: an S/M ship "is able
     * to path all the way through to the S or M bay from the L bay
     * entrances". Where the art has that route (Gen.berthRoute), the hold,
     * the doors and the run-in are the L berth's. Since 2026-10-17 the
     * hull then STOPS at the L stand for the airlock to cycle, and rides on
     * from there (ORBITAL_ROUTED_LEGS) — it used to carry straight on
     * through a gate that had not opened yet. */
    var route = Gen.berthRoute ? Gen.berthRoute(port, berth || 0) : null;
    if (route) {
      var outer = orbitalPath(port, route.entry, true);
      if (outer && outer.length === 5) {
        /* Ten slots for ORBITAL_ROUTED_LEGS' nine legs (leg k runs slot k
         * to slot k+1): hold, gate, gate; the L stand three times (arrive,
         * outer doors shut, hatch open); onto the car; the car's foot
         * twice (ridden down, sat on); and this berth's stand. The route's
         * corners ride along as `through` for the transfer leg. */
        var stand = { x: off.x, y: off.y, z: z };
        var Ls = midBay(port, route.entry, outer[3]);
        var thru = [];
        for (var vi = 0; vi < route.via.length; vi++) {
          thru.push({ x: route.via[vi][0], y: route.via[vi][1], z: route.via[vi][2] });
        }
        var ride = liftRide(port, Ls);
        var top = ride ? ride.top : Ls, foot = ride ? ride.foot : Ls;
        /* Off the car the hull ROLLS along the spoke deck, so the route's
         * corners are levelled onto the line from the car's foot to the
         * stand. The converter's corner rides about 0.03 radii up in the
         * spoke's air — a hundred-odd metres at the ring's size — which
         * reads as the hull hopping off the platform and back down. */
        if (ride && thru.length) {
          var tot = 0, seg = [], prev = foot;
          for (var ti = 0; ti <= thru.length; ti++) {
            var nx = ti < thru.length ? thru[ti] : stand;
            var l = Math.sqrt((nx.x - prev.x) * (nx.x - prev.x) + (nx.y - prev.y) * (nx.y - prev.y));
            seg.push(l); tot += l; prev = nx;
          }
          var run = 0;
          for (var tj = 0; tj < thru.length; tj++) {
            run += seg[tj];
            var k = tot > 1e-9 ? run / tot : 0;
            thru[tj] = { x: thru[tj].x, y: thru[tj].y, z: foot.z + (stand.z - foot.z) * k };
          }
        }
        var p10 = [outer[0], outer[1], outer[2], Ls, Ls, Ls, top, foot, foot, stand];
        p10.through = thru;
        p10.entry = route.entry;
        if (ride) p10.car = ride.node;
        /* A lift ridden on the way across (see routePhases): its boarding
         * corner as an index into the transfer leg's polyline
         * [foot].concat(through, [stand]), so via index i is polyline i + 1. */
        p10.rideAt = (!ride && route.ride && typeof route.ride[0] === 'number') ? route.ride[0] + 1 : -1;
        if (p10.rideAt >= 1) preferHoist(port, p10, stand);
        if (p10.rideAt >= 1) seatRide(port, p10, stand, berth);
        /* A YARD CARRIAGE (2026-11-03): the bay IS the car. Its run, fitted
         * to the hall floor (Render.carriageFor), ends at the stand on its
         * deck at home; the other end, stand + d, is where the hull drives
         * on in the hall. The art's dockPath ends near there (its foot of
         * the incline, 0.016 radii off on yard-m); that corner is put on the
         * fitted foot, and the last leg - foot to stand - is ridden
         * (routePhases), not driven, with the carriage under her the whole
         * way (arrivalPose `car`). */
        var cg = !ride ? carriageOf(port, berth || 0) : null;
        if (cg) {
          var cFoot = { x: stand.x + cg.d[0], y: stand.y + cg.d[1], z: stand.z + cg.d[2] };
          var lastT = p10.through.length ? p10.through[p10.through.length - 1] : null;
          if (lastT && Math.sqrt(Math.pow(lastT.x - cFoot.x, 2) + Math.pow(lastT.y - cFoot.y, 2) +
                                 Math.pow(lastT.z - cFoot.z, 2)) < 0.08) p10.through[p10.through.length - 1] = cFoot;
          else p10.through.push(cFoot);
          /* ACROSS THE HALL ON ITS FLOOR. The art's dockPath crosses the
           * hall at the height its carriage's deck stopped at (0.024 radii
           * over the floor at yard-m, 130 m at Halden Yard), so the hull
           * drove in at that height and down into the carriage through its
           * lintel (the door is 0.02 radii tall). Every corner before the
           * foot that is within a hall's height of it is levelled to it. */
          for (var lv = p10.through.length - 2; lv >= 0; lv--) {
            var cz = p10.through[lv];
            if (Math.abs(cz.z - cFoot.z) > 0.04) break;
            p10.through[lv] = { x: cz.x, y: cz.y, z: cFoot.z };
          }
          /* AND STRAIGHT IN THROUGH ITS DOOR. The carriage's doorway is 0.025
           * radii wide; the corner in front of it was the art's, on the art's
           * run, and with the run fitted the foot moved 0.016 sideways - the
           * hull came in at a slant and through a jamb. That corner is put
           * on the line out of the door along the bay's own normal. */
          var cn = Gen.berthApertures ? Gen.berthApertures(port, berth || 0) : null;
          var nrm = cn && cn.normal;
          var pc = p10.through.length >= 2 ? p10.through[p10.through.length - 2] : null;
          if (nrm && pc) {
            var al = (pc.x - cFoot.x) * nrm[0] + (pc.y - cFoot.y) * nrm[1] + (pc.z - cFoot.z) * nrm[2];
            var nq = { x: cFoot.x + nrm[0] * al, y: cFoot.y + nrm[1] * al, z: cFoot.z + nrm[2] * al };
            if (Math.sqrt(Math.pow(nq.x - pc.x, 2) + Math.pow(nq.y - pc.y, 2) + Math.pow(nq.z - pc.z, 2)) < 0.04) {
              p10.through[p10.through.length - 2] = nq;
            }
          }
          p10.rideAt = p10.through.length;
          p10.carriage = cg.node;
        }
        if (!cg) padLanding(port, berth || 0, p10.through, Ls, stand);
        /* IN BY THE MIDDLE OF ITS DOORWAY (2027-01-01), now that the stand
         * of a curtained bay is in the room behind it (Render.berthDeck,
         * CURTAIN_IN) and not on its threshold: over the sill at the height
         * she rolls at, and on to her stand. Where the floor is down a wall
         * from the door she goes on level until she is over it and then
         * down, as the high wall doors are flown below. */
        var inBy = !cg ? standInOf(port, berth || 0) : null;
        if (inBy && inBy.length > 2 && ap && ap.mid) {
          var overSill = Math.max(stand.z, inBy[2] + stand.z - global.Render.berthDeck(global.Render.portModelFor(port), berth || 0));
          p10.through.push({ x: ap.mid[0], y: ap.mid[1], z: overSill });
          /* ...and where the floor is a storey or ten below the sill she
           * goes down to it on the door's own platform (Render.bayHoists):
           * out over it, set down on its deck (she comes through the door at
           * the height her stand holds her, 6.4 m over that at the medium
           * spine), down, up to that height again and across to her stand,
           * as she takes every other lift. Flown
           * down through the air over her stand only where a model has no
           * room for one, and none of them is short of it. */
          if (overSill - stand.z > SILL_DROP) {
            var ho = global.Render.berthHoist ? global.Render.berthHoist(global.Render.portModelFor(port), berth || 0) : null;
            if (ho) {
              p10.through.push({ x: ho.mid[0], y: ho.mid[1], z: overSill });
              p10.through.push({ x: ho.mid[0], y: ho.mid[1], z: stand.z });
            } else p10.through.push({ x: stand.x, y: stand.y, z: overSill });
          }
        }
        if (clearTransfer(port, berth || 0, p10)) {
          extraRides(port, p10);
          if (ho) bayHoist(port, p10, ho);
        }
        return p10;
      }
    }

    if (ap && ap.normal && typeof ap.gate === 'number') {
      /* ONE ENTRY LINE, THE LAMPS' (2026-11-03). Astra at Waypoint Dock:
       * "ship is not aligned with the navigation landing lights", and on the
       * way out "we phased through the wall just above it". This rail ran
       * along the normal at the STAND's height, out from the stand, and the
       * approach strings (Render.stationLightKit) run along `entry` from the
       * DOOR's centre — the middle of the aperture. In a bay taller than a
       * hull those are two lines tens of metres apart, and where `entry` is
       * not the normal they diverge outright. And its threshold — the slot
       * the hull waits at while the doors open — was the door plane itself,
       * so half the hull stood through the shut leaves (berths.test.js
       * measured it at every berth of every model).
       *
       * So the outside of the rail is the lamp line, from Sim.berthDoor:
       * the hold out along `entry` from the door's centre, the threshold a
       * hull's half-length (DOOR_CLEAR) outboard of the leaves on that same
       * line, and the run in from there to the stand, which crosses the
       * door plane in its middle. The lamps read the same function. */
      var outside = railOutside(port, berth || 0, ap, g);
      var dp = outside.dp, thr = outside.thr, hold = outside.hold;
      var standO = { x: off.x, y: off.y, z: z };
      var p5 = [hold, thr, thr, standO, standO];
      /* LEVEL THROUGH THE DOOR, THEN DOWN (2026-11-04). A high wall door's
       * stand is on the hall floor inside (standInOf): one straight leg from
       * the threshold down to it would cut under the sill. So the enter leg
       * has a corner: in at the doorway's height until she is over her
       * stand, and down from there. `through` on a five-slot path is the
       * enter leg's corners (arrivalPose, scaledLegs). */
      if (standInOf(port, berth || 0) && dp.door[2] > z) {
        p5.through = [{ x: off.x, y: off.y, z: dp.door[2] }];
      }
      return p5;
    }

    /* No modelled berth: in through the hatch. */
    var hatch = railOutside(port, berth || 0, ap, g);
    if (!hatch) return null;
    var mouth = hatch.thr;
    var lead = hatch.hold;
    var stand = { x: off.x, y: off.y, z: z };
    return [lead, mouth, mouth, stand, stand];
  }

  /* THE OUTSIDE OF THE RAIL, on its own (lifted out of orbitalPath
   * 2026-12-20, unchanged): the hold, and the threshold the hull waits at
   * while the doors open - the first two slots of every station path, and
   * for a berth reached through a heavy bay, of that bay's. Out here so
   * that Sim.approachGate can ask where a berth's lamp line is without
   * asking for the whole route in behind it, which for a routed berth is a
   * carrier search and the triangle index with it. One function, so the
   * autopilot's gate and the rail's first leg cannot come to disagree
   * about which line that is.
   *
   * `ap` and `g` are the caller's own berthApertures and bayGeometry when
   * it already has them. Null: no modelled berth and no hatch either. */
  function railOutside(port, berth, ap, g) {
    var Gen = global.Gen;
    if (ap === undefined) ap = Gen.berthApertures ? Gen.berthApertures(port, berth || 0) : null;
    if (ap && ap.normal && typeof ap.gate === 'number') {
      var dp = berthDoor(port, berth || 0);
      var along = function (d) {
        return { x: dp.door[0] + dp.entry[0] * d, y: dp.door[1] + dp.entry[1] * d,
                 z: dp.door[2] + dp.entry[2] * d };
      };
      var thr = along(doorClear(port));
      var bentE = dp.bent ? (ap.exit || 1) : 0;
      var hold = along(Math.max(doorClear(port) * 2, bentE + holdLead(port)));
      return { dp: dp, thr: thr, hold: hold };
    }
    g = g || Gen.bayGeometry(port);
    if (!(g.mouthZ > 0)) return null;
    return { dp: null, thr: { x: 0, y: 0, z: g.mouthZ }, hold: { x: 0, y: 0, z: g.mouthZ + holdLead(port) } };
  }

  /* WHERE ON THE RAIL, on its own: which leg, how far along it, and the
   * place in the port's frame (radii). No attitude and no world position, so
   * the heading plan (railPlan) can walk the whole rail for the price of the
   * arithmetic, and is walking the same rail the hull is. */
  var DIVE_MIN = 0.6;              // rad: a way in steeper than this is a dive
  function railPoint(port, path, LEGS, el) {
    var orbital = !!(port && !port.surface);
    var leg = 0, acc = 0;
    while (leg < LEGS.length - 1 && el >= acc + LEGS[leg].dur) {
      acc += LEGS[leg].dur; leg++;
    }
    var L = LEGS[leg];
    var u = ease(L.dur > 0 ? (el - acc) / L.dur : 1);

    var a = path[leg], b = path[Math.min(leg + 1, path.length - 1)];
    var loc = { x: a.x + (b.x - a.x) * u,
                y: a.y + (b.y - a.y) * u,
                z: a.z + (b.z - a.z) * u };
    /* On through the hull, when the berth is reached by way of a heavy bay:
     * the enter leg walks the route's corners, by length. */
    var ridePhase = null, face = null, lev, x = L.dur > 0 ? (el - acc) / L.dur : 1;
    var phs = (leg === ROUTED_TRANSFER_LEG && orbital) ? routePhases(path, port.radius || 1) : null;
    if (phs) {
      markCorners(port, phs.pl);
      /* Stop on the car, let it run, get off: see routePhases. */
      var rp = ridePoint(phs, Math.max(0, el - acc));
      loc = rp.loc; ridePhase = rp.phase; face = rp.face === undefined ? null : rp.face;
    } else if (leg === 2 && path.through && orbital && path.length === ORBITAL_LEGS.length) {
      /* The enter leg of a high wall door: level in, then down. */
      var plE = [a].concat(path.through, [b]);
      markCorners(port, plE);
      var gotE = flyAt(plE, port.radius || 1, 2, x);
      loc = gotE.loc; face = gotE.face;
      var kx = plE[1].x - a.x, ky = plE[1].y - a.y, k2 = kx * kx + ky * ky;
      lev = k2 > 1e-18 ? Math.max(0, Math.min(1, ((loc.x - a.x) * kx + (loc.y - a.y) * ky) / k2)) : 1;
    } else if (leg === ROUTED_TRANSFER_LEG && path.through && orbital &&
        path.length === ORBITAL_ROUTED_LEGS.length + 1) {
      var pl = [a].concat(path.through, [b]);
      markCorners(port, pl);
      var got = flyAt(pl, port.radius || 1, 3, x);
      loc = got.loc; face = got.face;
    }
    /* DOWN INTO A BAY THAT OPENS UPWARD (every ring): nose down it as well,
     * from the hold, and levelled off for the last of it. */
    if (face === null && orbital && leg <= 2 && !path.through === (path.length === ORBITAL_LEGS.length)) {
      var D = path[3], hx = D.x - path[0].x, hy = D.y - path[0].y, hz = D.z - path[0].z, R0 = port.radius || 1;
      if (Math.abs(Math.atan2(hz, Math.sqrt(hx * hx + hy * hy))) > DIVE_MIN) {
        var toGo = Math.sqrt((D.x - loc.x) * (D.x - loc.x) + (D.y - loc.y) * (D.y - loc.y) + (D.z - loc.z) * (D.z - loc.z)) * R0;
        face = toGo > FLY_LAND ? FACED : LANDING;
      }
    }
    /* `face`: ASIDE, FACED or LANDING where she flies herself; null where there
     * is no such question. */
    return { leg: leg, acc: acc, L: L, u: u, a: a, b: b, loc: loc, phs: phs, ride: ridePhase, face: face, lev: lev };
  }

  /* Where the hull is, and which way it is pointing, `el` seconds in.
   * Pure: same port, same berth, same elapsed gives the same pose, which
   * is what lets the renderer ask for it without owning any state.
   *
   * `out`: she is riding it backwards, a departure. The place is the same
   * and the way she faces is not: her nose goes first either way (railPlan).
   * `hull` is her box, { w, h, l } in km, for how fast she turns and where
   * she has the room to; without one, an ordinary small hull's. */
  function arrivalPose(port, sys, t, berth, el, out, hull) {
    /* portBasis, not groundBasis, and that one word is the whole of what
     * lets this run in orbit — the arithmetic below was always general,
     * because the waypoints are in the port's own frame and a frame is a
     * frame. Same move that widened berthState and the camera clamp. */
    var basis = portBasis(port, sys, t);
    var path = arrivalPath(port, berth);
    if (!basis || !path) return null;
    var Gen = global.Gen;
    var orbital = !!(port && !port.surface);
    var LEGS = legsFor(port, berth);
    /* Every leg starts at its own slot. A table longer than the path is a
     * stale cache or a mismatched model, and riding it would read off the
     * end of the path — return no pose, which every caller already treats
     * as "dock now" rather than as a crash. */
    if (orbital && path.length < LEGS.length) return null;

    var at = railPoint(port, path, LEGS, el);
    var leg = at.leg, acc = at.acc, L = at.L, u = at.u, a = at.a, b = at.b, loc = at.loc;
    var phs = at.phs, ridePhase = at.ride, surfTan = null;
    /* A ground site's route runs over TWO legs — down the lift (descend),
     * then across to the bay (traverse) — split by length, half each. */
    if ((leg === 2 || leg === 3) && path.through && !orbital) {
      var plS = path.through.map(function (p) { return { e: p.x, n: p.y, u: p.z }; });
      var uu = leg === 2 ? u * 0.5 : 0.5 + u * 0.5;
      var gS = alongRoute(plS, uu), gN = alongRoute(plS, Math.min(1, uu + 0.02));
      loc = { x: gS.e, y: gS.n, z: gS.u };
      surfTan = { x: gN.e - gS.e, y: gN.n - gS.n };
    }

    var r = port.radius || 1;
    var pos = V.addScaled(basis.entrance.pos, basis.up, loc.z * r);
    pos = V.addScaled(pos, basis.east, loc.x * r);
    pos = V.addScaled(pos, basis.north, loc.y * r);

    /* ATTITUDE: level, nose along the way it is going. A hull being
     * carried does not bank and does not turn on the spot — the entire
     * reason the sorting floor is a corridor with a traverser in it rather
     * than a roundabout is that a hull never rotates. So the nose follows
     * the leg, and on the final leg it blends to the berth's own facing,
     * which is the pose `dockShip` will set when the rail ends. */
    var dx = b.x - a.x, dy = b.y - a.y;
    /* Along a ground route the nose follows the route's own heading; on
     * a straight drop down a shaft (no heading) it keeps the heading it
     * will next have, toward the stand. */
    if (surfTan) {
      if (Math.abs(surfTan.x) + Math.abs(surfTan.y) > 1e-5) { dx = surfTan.x; dy = surfTan.y; }
      else { dx = b.x - loc.x; dy = b.y - loc.y; }
    }
    var fwd, turning = null, pitched = 0;
    if (orbital) {
      /* NOSE FIRST (2026-12-24). Astra's design: inside a station
       * she faces the way she is travelling, so the view ahead is the view of
       * where she is going.
       *
       * Until now she was drawn in stern-first and never turned at all, "the
       * way a truck backs onto a loading dock", because a berthed hull faces
       * the way it leaves. That is a straight berth. Through a heavy bay the
       * way in has corners and lifts in it, and measured over seventeen
       * designs she went the whole of it backwards or sideways: 650 m stern
       * first down a ring's spoke, kilometres broadside along a spine.
       *
       * So the nose follows the rail, turned at its corners by her own
       * thrusters (`turning`, for the puffs), and comes round to the berth's
       * facing - the pose dockShip sets - as she stops on her stand. Where,
       * and which way round, is railPlan's. */
      fwd = berthFacing(basis, Gen.berthOffset(port, berth || 0));
      var plan = railPlan(port, berth || 0, !!out, hull);
      if (plan) {
        var hd = planHeading(plan, out ? plan.tot - el : el);
        fwd = V.norm(V.addScaled(V.scale(basis.east, Math.cos(hd.a)), basis.north, Math.sin(hd.a)));
        pitched = hd.p;
        if (Math.abs(hd.acc) > 1e-4 || Math.abs(hd.rate) > 1e-4 || Math.abs(hd.pacc) > 1e-4 || Math.abs(hd.prate) > 1e-4) {
          turning = { rate: hd.rate, acc: hd.acc, jet: hd.jet, prate: hd.prate, pacc: hd.pacc, pjet: hd.pjet };
        }
      }
    } else if (Math.abs(dx) + Math.abs(dy) > 1e-6) {
      fwd = V.norm(V.addScaled(V.scale(basis.east, dx), basis.north, dy));
    } else {
      fwd = V.clone(basis.north);          // straight down the shaft: keep facing
    }
    if (!orbital && leg === LEGS.length - 1) {
      /* Blend to the pose dockShip will set when the rail ends, and read it
       * the same way dockShip does — through berthFacing — so the hull is
       * not turned to one heading by the animation and snapped to another
       * the instant it finishes. */
      var want = berthFacing(basis, Gen.berthOffset(port, berth || 0));
      var blend = V.add(V.scale(fwd, 1 - u), V.scale(want, u));
      /* Turning half round through zero: take the side that is on the way. */
      if (V.len(blend) < 1e-6) blend = V.add(blend, V.scale(V.cross(basis.up, fwd), 0.1));
      fwd = V.len(blend) > 1e-9 ? V.norm(blend) : want;
    }
    var up = V.clone(basis.up);
    var right = V.cross(fwd, up);
    /* A bay that opens straight up the frame's axis (a pad on a skimmer's
     * back) has no level to fly by; take north as up instead of refusing. */
    /* And a bay that opens along it with no heavy bay in between: the
     * ring's and the cylinder's heavy bays (24-09), whose arrivals were
     * refused outright for want of a level. */
    if (V.len(right) < 1e-9 && (orbital || typeof path.entry === 'number')) {
      up = V.clone(basis.north);
      right = V.cross(fwd, up);
    }
    if (V.len(right) < 1e-9) return null;
    right = V.norm(right);
    /* Nose up or down a shaft: tipped about her own beam, so that straight up
     * is as good an attitude as any other. */
    if (pitched) fwd = V.norm(V.addScaled(V.scale(fwd, Math.cos(pitched)), basis.up, Math.sin(pitched)));

    /* The cars this way has called, and where each is: at home on every
     * leg but the transfer, on their schedules on that (carsAt). */
    var cars = carsCalled(path, phs && leg === ROUTED_TRANSFER_LEG ? phs : null, el - acc);
    var slabCar = cars.car, hoists = cars.movers;

    return {
      pos: pos, vel: V.clone(basis.entrance.vel),
      fwd: fwd, up: V.norm(V.cross(right, fwd)), right: right,
      leg: leg, legId: L.id, u: u, lev: at.lev,
      /* 'drive' | 'board' | 'ride' | 'alight' on a route that rides a lift
       * on its way across (routePhases); null otherwise. */
      ride: ridePhase,
      /* Her thrusters bringing the nose round, or null: rad/s and rad/s2,
       * positive from the frame's east toward its north - which with her up
       * along the frame's is her nose going to her own port side - and `jet`,
       * how hard they are firing of the most this turn asks, -1 to 1
       * (Render.drawTurnJets). */
      turning: turning,
      /* The heavy bay this arrival comes in by, when it is not the berth's
       * own doors — the doors to run are that bay's (see stationDoors). */
      entry: typeof path.entry === 'number' ? path.entry : null,
      /* The lift car this arrival rides, and where along its travel it is
       * (0 top, 1 bottom) — the renderer draws the car there. Same leg and
       * same eased u as the hull, so the two cannot part company. */
      car: path.car ? { node: path.car, f: carAt(leg, u) }
         : (path.carriage ? { node: path.carriage, f: carriageAt(phs, leg, u, el - acc) } : slabCar),
      /* The lift ridden on the way across, and where along its own axis
       * (model units) it is: sent ahead to meet her, never following her
       * (moverAt). Render.setMoverStates draws it there. */
      mover: (path.rideMover && path.rideS)
        ? { node: path.rideMover,
            s: (phs && leg === ROUTED_TRANSFER_LEG) ? moverAt(phs, Math.max(0, el - acc)) : (path.rideHome || 0) }
        : null,
      /* Every hoist this way has called (2026-12-21): `mover` is the
       * route's own ride and stays for whoever reads one; this is the list
       * the renderer is handed. A slab is not in it - it is `car` above. */
      movers: hoists,
      enclosed: leg >= enclosedFrom(port),
      /* The mechanism poses, 0 open and 1 sealed, matching the model's own
       * setApronDoors/setInnerGate/setLift/setBayGates. Interpolated within
       * the leg so a door is caught half open rather than popping. */
      gates: {
        apron: mixGate(L.apron, LEGS[Math.max(0, leg - 1)].apron, u, orbital ? el - acc : null),
        /* On a route through a heavy bay the transfer leg starts at the L
         * stand and drives out through that bay's inner gate, so the gate
         * shuts behind her over the LAST part of the leg, not the first
         * (2026-11-03: it has leaves now, and shut over the first 35% they
         * closed on the hull before it reached them). */
        inner: (leg === ROUTED_TRANSFER_LEG && typeof path.entry === 'number')
          ? LEGS[leg - 1].inner + (L.inner - LEGS[leg - 1].inner) * Math.max(0, Math.min(1, (u - 0.65) / 0.35))
          : mixGate(L.inner, LEGS[Math.max(0, leg - 1)].inner, u, orbital ? el - acc : null),
        lift: L.id === 'descend' ? u : L.lift,
        bay: mixGate(L.bay, LEGS[Math.max(0, leg - 1)].bay, u, orbital ? el - acc : null),
        /* THE FAR BERTH'S INNER GATE (2026-11-03), 0 open and 1 sealed like
         * the rest: on a route through a heavy bay the hull goes on into its
         * own bay from INSIDE the station, through that bay's inner gate,
         * which now has leaves in it (Render.innerGateLeaves). Shut until
         * the hull is on its way down (the lift leg runs it back), open for
         * the transfer. Null on a berth's own doors. */
        dest: typeof path.entry === 'number'
          ? (leg < ROUTED_LIFT_LEG ? 1 : leg === ROUTED_LIFT_LEG ? 1 - u : 0) : null,
        /* The dome over this pad at a sea platform (SEA_LEGS), 1 open.
         * Its own easing: a petal is slow, so it takes the whole leg. */
        dome: (typeof L.dome === 'number')
          ? (L.dome === LEGS[Math.max(0, leg - 1)].dome ? L.dome
             : LEGS[Math.max(0, leg - 1)].dome + (L.dome - LEGS[Math.max(0, leg - 1)].dome) * u)
          : null
      }
    };
  }

  /* A gate moves at the START of the leg that wants it moved, so it is
   * open by the time the hull needs the hole. At a station (`s`, the seconds
   * into the leg) it runs on the clock, because the leg is cut to fit it: in
   * the middle of it, so that it is done in time whichever way she rides. */
  function mixGate(want, prev, u, s) {
    if (want === prev) return want;
    var k = Math.max(0, Math.min(1, typeof s === 'number' ? (s - (GATE_LEG_S - GATE_RUN_S) / 2) / GATE_RUN_S : u / 0.35));
    return prev + (want - prev) * k;
  }

  function arrivalActive(ship) {
    return !!(ship && ship.arrival);
  }

  /* Opt in. Returns false when this port cannot be arrived at slowly, and
   * the caller then does what it has always done and docks instantly.
   *
   * It used to refuse every orbital station outright — "no shaft, no
   * traverser" — which was true of the SHAFT legs and not of the idea. A
   * station is refused now only when it genuinely has no route in: no
   * modelled berth to be drawn down and no hatch either, or a berth whose
   * normal lies along the frame's own up, which leaves no way to build an
   * attitude from it. Both come back as a null path or a null pose, so the
   * refusal is something measured rather than a class of port. */
  var ARRIVAL_PULL_SPEED = 0.3;      // km/s, average, for the pull-in
  var ARRIVAL_PULL_DUR = [2.0, 30.0]; // seconds, floor and ceiling
  var ARRIVAL_PULL_MIN = 0.02;        // km — closer than this, no pull-in

  function toPortFrame(basis, v) {
    return { e: V.dot(v, basis.east), n: V.dot(v, basis.north), u: V.dot(v, basis.up) };
  }
  function fromPortFrame(basis, l) {
    var w = V.scale(basis.east, l.e);
    w = V.addScaled(w, basis.north, l.n);
    return V.addScaled(w, basis.up, l.u);
  }

  /* The pull-in's path, in the port frame relative to the hold point: from
   * `start` to the origin, never inside a sphere of the station's own
   * radius about `centre`. Returns the corner list, start first. */
  function pullRoute(start, centre, radius) {
    function sub(a, b) { return { e: a.e - b.e, n: a.n - b.n, u: a.u - b.u }; }
    function dotp(a, b) { return a.e * b.e + a.n * b.n + a.u * b.u; }
    function len(a) { return Math.sqrt(dotp(a, a)); }
    function sc(a, k) { return { e: a.e * k, n: a.n * k, u: a.u * k }; }
    function add(a, b) { return { e: a.e + b.e, n: a.n + b.n, u: a.u + b.u }; }
    var end = { e: 0, n: 0, u: 0 };
    var holdR = len(sub(end, centre));
    var keep = Math.min(radius * 1.1, holdR * 0.97);
    function clear(a, b) {
      var d = sub(b, a), l2 = dotp(d, d);
      var tq = l2 > 1e-18 ? Math.max(0, Math.min(1, dotp(sub(centre, a), d) / l2)) : 0;
      return len(sub(add(a, sc(d, tq)), centre)) >= keep;
    }
    var pts = [start], cur = start;
    for (var it = 0; it < 8 && !clear(cur, end); it++) {
      var rel = sub(cur, centre), r1 = len(rel);
      if (!(r1 > 1e-9)) break;
      var up1 = sc(rel, 1 / r1);
      var rh = sub(end, centre), up2 = sc(rh, 1 / len(rh));
      var r = Math.max(r1, keep * 1.05);
      var toGo = Math.acos(Math.max(-1, Math.min(1, dotp(up1, up2))));
      var step = Math.min(toGo, 0.9 * (Math.acos(Math.min(0.9999, keep / Math.max(r1, keep * 1.0001))) +
                                      Math.acos(Math.min(0.9999, keep / r))));
      var tang = sub(up2, sc(up1, dotp(up2, up1)));
      if (len(tang) < 1e-9) {
        tang = Math.abs(up1.u) < 0.9 ? { e: -up1.n, n: up1.e, u: 0 } : { e: 1, n: 0, u: 0 };
      }
      tang = sc(tang, 1 / len(tang));
      var dir = add(sc(up1, Math.cos(step)), sc(tang, Math.sin(step)));
      cur = add(centre, sc(dir, r));
      pts.push(cur);
    }
    pts.push(end);
    return pts.length > 2 ? pts : null;         // null: the straight line was clear
  }

  /* THE PULL-IN AGAINST THE STATION'S OWN WALLS (2027-01-02, Astra's
   * playtest: a wall the ship goes through on docking at a ring).
   *
   * pullRoute keeps outside a sphere no wider than the hold is far out, and a
   * ring's hold is 0.6 to 0.8 radii from its middle with the rim at 1. Flown
   * in by hand and taken from behind, she was drawn through the rim: from up
   * to 21 of 200 sides at the rings, and a few at cradles, yards and
   * refineries. (The autopilot is taken only from in front of the doors, and
   * never was.)
   *
   * So the way is asked of the triangles, as wide as she is. Where it is
   * clear it is left as it was. Where it is not she goes round outside
   * everything solid to the autopilot's own gate, and in down the line of the
   * lamps; from in among the spokes, straight out first. Null: as it was. */
  var PULL_LOOKS = 60;             // pieces the way is asked about in
  function pullClear(ship, port, berth, from, via) {
    var R = global.Render, role = R && R.portModelFor && R.portSegmentHit ? R.portModelFor(port) : null;
    var g = role ? approachGate(port, berth) : null;
    if (!g) return null;
    var r = port.radius || 1, H = arrivalPath(port, berth)[0], hull = railHull(ship, port);
    var hb = holdBack(port, berth, hull, 0, 0), wide = (Math.max(hull.w, hull.h) / 2 + 0.005) / r;
    /* The end of the way, which every point of it is measured from. */
    var at = { e: H.x * r + (hb ? hb.x : 0), n: H.y * r + (hb ? hb.y : 0), u: H.z * r + (hb ? hb.z : 0) + (hull.rise || 0) };
    function loc(p) { return [(at.e + p.e) / r, (at.n + p.n) / r, (at.u + p.u) / r]; }
    function hits(pts) {
      var n = 0, i;
      if (pts.length > 2) {
        /* As it is flown, the corners cut. */
        var way = pts.map(function (p, j) { return { e: p.e, n: p.n, u: p.u, c: j && j < pts.length - 1 ? PULL_CORNER_KM : 0 }; });
        for (pts = [], i = 0; i <= PULL_LOOKS; i++) pts.push(alongRoute(way, i / PULL_LOOKS));
      }
      for (i = 1; i < pts.length; i++) {
        var a = loc(pts[i - 1]), b = loc(pts[i]), d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(d[0], d[1], d[2]);
        if (!(l > 1e-9)) continue;
        var k = Math.abs(d[2]) < 0.9 * l ? [0, 0, 1] : [1, 0, 0];
        var s = [d[1] * k[2] - d[2] * k[1], d[2] * k[0] - d[0] * k[2], d[0] * k[1] - d[1] * k[0]], sl = Math.hypot(s[0], s[1], s[2]);
        s = s.map(function (x) { return x / sl * wide; });
        var q = [(d[1] * s[2] - d[2] * s[1]) / l, (d[2] * s[0] - d[0] * s[2]) / l, (d[0] * s[1] - d[1] * s[0]) / l];
        [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (o) {
          var off = [0, 1, 2].map(function (j) { return s[j] * o[0] + q[j] * o[1]; });
          if (R.portSegmentHit(role, [a[0] + off[0], a[1] + off[1], a[2] + off[2]],
                               [b[0] + off[0], b[1] + off[1], b[2] + off[2]], { open: 0, inner: 0 })) n++;
        });
      }
      return n;
    }
    var end = { e: 0, n: 0, u: 0 }, was = hits(via || [from, end]);
    if (!was) return null;
    var G = { e: g.gate.x * r - at.e, n: g.gate.y * r - at.n, u: g.gate.z * r - at.u }, keep = g.keepR * r;
    /* From a point, round to the gate and in. */
    function round(p) {
      var w = pullRoute({ e: p.e - G.e, n: p.n - G.n, u: p.u - G.u }, { e: -at.e - G.e, n: -at.n - G.n, u: -at.u - G.u }, keep);
      var out = w ? w.map(function (x) { return { e: x.e + G.e, n: x.n + G.n, u: x.u + G.u }; }) : [p, G];
      out[0] = p;
      return out.concat([end]);
    }
    /* Out of the keep sphere the way `d` points, then round. */
    function outThen(d) {
      var c = { e: at.e + from.e, n: at.n + from.n, u: at.u + from.u }, b = c.e * d.e + c.n * d.n + c.u * d.u;
      var c2 = c.e * c.e + c.n * c.n + c.u * c.u, k = keep * 1.05;
      if (c2 >= k * k) return null;
      var t = -b + Math.sqrt(b * b + k * k - c2);
      return [from].concat(round({ e: from.e + d.e * t, n: from.n + d.n * t, u: from.u + d.u * t }));
    }
    var me = { e: at.e + from.e, n: at.n + from.n, u: at.u + from.u }, ml = Math.sqrt(me.e * me.e + me.n * me.n + me.u * me.u);
    var ways = [round(from)], best = null, least = was;
    if (ml > 1e-6) ways.push(outThen({ e: me.e / ml, n: me.n / ml, u: me.u / ml }));
    ways.push(outThen({ e: g.out.x, n: g.out.y, u: g.out.z }), outThen({ e: -g.out.x, n: -g.out.y, u: -g.out.z }));
    for (var i = 0; i < ways.length && least; i++) {
      var h = ways[i] ? hits(ways[i]) : Infinity;
      if (h < least) { least = h; best = ways[i]; }
    }
    if (!best) return null;
    for (var j = 1, len = 0; j < best.length; j++) {
      len += Math.sqrt(Math.pow(best[j].e - best[j - 1].e, 2) + Math.pow(best[j].n - best[j - 1].n, 2) + Math.pow(best[j].u - best[j - 1].u, 2));
    }
    return { via: best, len: len };
  }

  /* A point `u` (0..1) of the way along a corner list, by length. */
  /* A CORNER TAKES HER A MOMENT (2026-12-25). A way through a station is
   * straight lines, and she went round where two of them meet in one frame:
   * the whole of her speed, up to 200 m/s, swung from one line to the other
   * between two pictures, which reads as a jolt however smoothly her nose
   * comes round. A point's `c` is how far before it she starts to leave the
   * one line, and how far after it she is on the other; what is between is a
   * curve that runs along each where it meets it. Never past the middle of a
   * line. The length, the ends and so the times are the lines' own.
   *
   * HOW FAR IS ASKED OF THE STATION, because a corner is there to go round
   * something and cutting it cuts toward that: the widest of CORNERS whose
   * curve touches nothing the lines did not. A sidestep of a few metres is no
   * corner at all, and where the straight way past it is clear she takes that
   * (`c` -1: not a point she goes to). Worked out once for a way. */
  var PULL_CORNER_KM = 0.15;       // round the station, in open space
  var CORNERS = [0.09, 0.06, 0.03, 0.02, 0.012, 0.006, 0.003], JOG_KM = 0.006;
  var CORNER_HULL = { w: 0.026, h: 0.01, l: 0.032, rise: 0 };
  var CORNER_MEMO = {}, cornerCount = 0;
  function markCorners(port, pl) {
    if (pl.length < 3 || pl[1].c !== undefined) return;
    var R = global.Render, role = R && R.portModelFor && R.portSegmentHit ? R.portModelFor(port) : null, r = port.radius || 1;
    var key = role + '|' + r, i;
    for (i = 0; i < pl.length; i++) key += '|' + pl[i].x + ',' + pl[i].y + ',' + pl[i].z;
    var m = CORNER_MEMO[key];
    if (!m) {
      if (++cornerCount > 200) { CORNER_MEMO = {}; cornerCount = 1; }
      m = CORNER_MEMO[key] = roundCorners(role, r, pl);
    }
    for (i = 1; i < pl.length - 1; i++) pl[i].c = m[i];
  }
  function roundCorners(role, r, pl) {
    var out = [], was = pl[0], open = { open: 1, inner: 1, innerTo: 1 };
    function off(a, b, f) { return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f }; }
    function far(a, b) { return Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y) + (a.z - b.z) * (a.z - b.z)) * r; }
    function level(a, b) { return Math.hypot(b.x - a.x, b.y - a.y) * r > 0.3 * far(a, b) ? Math.atan2(b.y - a.y, b.x - a.x) : null; }
    function hits(at, ways) { return !!role && ways.some(function (h) { return outlineHits(role, at, h, CORNER_HULL, r, open); }); }
    for (var i = 1; i < pl.length - 1; i++) {
      var p = pl[i], b = pl[i + 1], la = far(was, p), lb = far(p, b), ways = [level(was, p), level(p, b)].filter(function (h) { return h !== null; });
      out[i] = 0;
      if (la < 1e-6 || lb < 1e-6) { if (lb < 1e-6) out[i] = -1; else was = p; continue; }
      if (!ways.length) ways = [0];
      if (lb < JOG_KM && i + 1 < pl.length - 1 && la > lb) {
        var clear = true;
        for (var k = 1; k <= 5 && clear; k++) {
          var f = 1 - Math.min(la, 0.05) / la * (k - 1) / 5;
          if (hits(off(was, b, f), ways) && !hits(off(was, p, f), ways)) clear = false;
        }
        if (clear) { out[i] = -1; continue; }
      }
      for (var c = 0; c < CORNERS.length && !out[i]; c++) {
        var d = Math.min(CORNERS[c], la / 2, lb / 2), ok = true;
        for (var v = 0.2; v < 0.9 && ok; v += 0.15) {
          var q = cutCorner({ e: was.x, n: was.y, u: was.z }, { e: p.x, n: p.y, u: p.z }, { e: b.x, n: b.y, u: b.z }, la, lb, d, v);
          var on = v < 0.5 ? off(p, was, d * (1 - 2 * v) / la) : off(p, b, d * (2 * v - 1) / lb);
          if (hits({ x: q.e, y: q.n, z: q.u }, ways) && !hits(on, ways)) ok = false;
        }
        if (ok) out[i] = d / r;
      }
      was = p;
    }
    return out;
  }
  function alongRoute(pts, u) {
    var L = [], tot = 0, i;
    pts = pts.filter(function (p, k) { return !(p.c < 0) || !k || k === pts.length - 1; });
    for (i = 1; i < pts.length; i++) {
      var a = pts[i - 1], b = pts[i];
      var l = Math.sqrt((b.e - a.e) * (b.e - a.e) + (b.n - a.n) * (b.n - a.n) + (b.u - a.u) * (b.u - a.u));
      L.push(l); tot += l;
    }
    var want = Math.max(0, Math.min(1, u)) * tot;
    for (i = 0; i < L.length; i++) {
      if (want <= L[i] || i === L.length - 1) {
        var f = L[i] > 1e-12 ? Math.min(1, want / L[i]) : 1;
        var p0 = pts[i], p1 = pts[i + 1];
        if (want < L[i] / 2 && i > 0 && p0.c > 0) {
          var d0 = Math.min(p0.c, L[i] / 2, L[i - 1] / 2);
          if (want < d0) return cutCorner(pts[i - 1], p0, p1, L[i - 1], L[i], d0, 0.5 + want / d0 / 2);
        } else if (want >= L[i] / 2 && i < L.length - 1 && p1.c > 0) {
          var d1 = Math.min(p1.c, L[i] / 2, L[i + 1] / 2), left = L[i] - want;
          if (left < d1) return cutCorner(p0, p1, pts[i + 2], L[i], L[i + 1], d1, 0.5 - left / d1 / 2);
        }
        return { e: p0.e + (p1.e - p0.e) * f, n: p0.n + (p1.n - p0.n) * f, u: p0.u + (p1.u - p0.u) * f };
      }
      want -= L[i];
    }
    return pts[pts.length - 1];
  }

  function cutCorner(a, p, b, la, lb, d, v) {
    var ka = d / la, kb = d / lb, wa = (1 - v) * (1 - v) * ka, wb = v * v * kb;
    return { e: p.e + (a.e - p.e) * wa + (b.e - p.e) * wb,
             n: p.n + (a.n - p.n) * wa + (b.n - p.n) * wb,
             u: p.u + (a.u - p.u) * wa + (b.u - p.u) * wb };
  }

  /* ---- THE GATE: WHERE AN AUTOPILOT STOPS FOR THE PORT (2026-12-20) --------
   *
   * Astra: "in some auto-dock configurations, the ship lines itself up with
   * one side of the station, only to then fly to the other side of it and
   * enter doors which are mirrored there. This is a bug. The ship should
   * not need to stop in front of doors that don't open."
   *
   * The autopilot aimed at the station's MIDDLE, from whichever side it
   * happened to be on, and stopped 0.35 capture radii out. Nothing in it
   * knew which berth the port would give her, so where she stopped had
   * nothing to do with where she was going - and cruise drops her ahead of
   * the station on its orbit, the +north face, every time, while a spine
   * opens two opposed rows. Measured at Threshold Dock (kawartha, spine-m)
   * out of cruise: at rest at (0.59, 1.22, 0) radii, 157 degrees round the
   * station from her hold at (-0.07, -1.43, -0.07), in front of the row
   * that stays shut; the pull-in then carried her 4.7 km round the hull in
   * twelve seconds, through four corners. Nothing collided - the pull-in is
   * a rail - which is why no test minded.
   *
   * So the stop is a GATE: a point on her own door's approach line - the
   * line the lamps mark and the rail's first leg flies (berthDoor) - run
   * outward from the hold until it is as far from the middle as she used to
   * stop. The port takes hold of her THERE, and the pull-in is one straight
   * run down the lamps.
   *
   * HOW FAR OUT is measured, not chosen (doctrine 6). Over the 63 orbital
   * designs at 1.3, 3, 6 and 11 km: the collision mesh reaches 1.01 (the
   * large spine) to 1.48 radii (the small cylinder) from the middle, so the
   * old stop at 1.4 was INSIDE the reach of two designs and within a tenth
   * of a radius of fourteen more; the holds sit 0.46 to 1.56 radii out; and
   * every one of 496 entry lines points outward (its radial part is 0.62 or
   * better), so the line always leaves any sphere, the run back down it to
   * the hold only ever closes on the middle, and none of those runs touches
   * the mesh. Hence: the gate is no nearer than the old stop, and no nearer
   * than the mesh's own reach plus room for a hull and for the guidance to
   * be a little wide (every hull is 25 m; GATE_PAD is four of them).
   *
   * Everything here is in the port's frame, in station radii, origin at the
   * station's middle - the frame arrivalPath speaks. It is static per
   * (design, size, berth). Finding the BERTH is not cheap - assignBerth
   * costs 0.3-10 ms, measured - so the caller keeps what it is given and
   * only approachAim below runs every frame. */
  var APPROACH_STOP = 0.35;       // of the capture radius: where the old law stopped
  var GATE_PAD_KM = 0.1;          // clear of the mesh by this much...
  var GATE_PAD_R = 0.06;          // ...or this many radii, whichever is more
  var GATE_ROUND = 1.2;           // gate radii: how far out she goes round
  var GATE_LOOK = 0.61;           // rad, ~35 deg: how far ahead round the hull she aims
  var GATE_TOL_R = 0.05;          // of the gate's radius: "on the line" is within 3 deg of it...
  var GATE_TOL_KM = 0.05;         // ...and never tighter than two hull lengths
  var GATE_REACH_UNBUILT = 1.5;   // radii: a mesh that is loaded but not yet measured

  /* How far from its own middle a design's collision mesh reaches, in
   * radii: Render.portReach, which the triangle index measures as it is
   * built.
   *
   * THREE ANSWERS, because there are three states. Indexed: the measured
   * reach. No art at all - ports.js absent, a fetch that failed, geometry
   * still on its way - and the procedural hall is what is drawn and
   * nothing is solid: its nominal radius, 1, which leaves the gate where
   * the autopilot always stopped. And art that is loaded but NOT indexed,
   * which will be solid the moment anything flies near it: further out
   * than any design in the library reaches (1.48, measured;
   * approachgate.test.js holds every design under this). That third state
   * is a guard and not a path anything takes today - approachGate asks
   * where the doors are first (Gen.berthApertures), and on a cold design
   * that is what builds the index, as it always was for the arrival; the
   * warm-up (warmTransfers) exists to have paid it already. gateSource is
   * how the caller knows any of this has changed since. */
  function meshReach(role) {
    var R = global.Render;
    var got = (role && R && R.portReach) ? R.portReach(role) : null;
    if (typeof got === 'number' && got > 0) return got;
    var PG = global.PortGeo;
    if (got === undefined && role && PG && PG.loaded && PG.loaded(role)) return GATE_REACH_UNBUILT;
    return 1;
  }

  /* What a gate was worked out FROM, as one comparable word: the design the
   * port wears, whether its art has arrived, whether its mesh has been
   * measured. Station art is fetched after the system is entered and
   * indexed a slice a frame after that, so a gate asked for early is the
   * unmodelled hall's - one mouth on the orbit's axis - at a station that
   * turns out to be a spine; the autopilot compares this every couple of
   * seconds and asks again when it differs. */
  function gateSource(port) {
    var R = global.Render, PG = global.PortGeo;
    var role = (R && R.portModelFor) ? R.portModelFor(port) : null;
    if (!role) return '-';
    return role + '|' + ((PG && PG.loaded && PG.loaded(role)) ? 1 : 0) + '|' +
           ((R.portReach && typeof R.portReach(role) === 'number') ? 1 : 0);
  }

  /* Null wherever there is no door to line up on: a port on a world (the
   * ground plan owns that), a sea platform, a port with no rail. The caller
   * then flies the old law, which is still right for those. */
  function approachGate(port, berth) {
    var Gen = global.Gen;
    if (!port || port.surface || port.underground || port.seaPlatform || !Gen || !Gen.bayGeometry) return null;
    /* The outside of the rail and no more of it (railOutside): the hold
     * and the threshold are the entry bay's, for a berth reached through
     * one, exactly as orbitalPath has them. */
    var rt = Gen.berthRoute ? Gen.berthRoute(port, berth || 0) : null;
    var outside = railOutside(port, rt ? rt.entry : (berth || 0));
    if (!outside) return null;
    var r = port.radius || 1;
    var H = outside.hold, T = outside.thr;
    var ox = H.x - T.x, oy = H.y - T.y, oz = H.z - T.z, ol = Math.sqrt(ox * ox + oy * oy + oz * oz);
    var hr = Math.sqrt(H.x * H.x + H.y * H.y + H.z * H.z);
    /* A hold with no line through it (a fixture, a hatch): straight out
     * from the middle through the hold is the only direction it has. */
    if (!(ol > 1e-9)) {
      if (!(hr > 1e-9)) return null;
      ox = H.x; oy = H.y; oz = H.z; ol = hr;
    }
    ox /= ol; oy /= ol; oz /= ol;

    var R = global.Render;
    var role = (R && R.portModelFor) ? R.portModelFor(port) : null;
    var reach = meshReach(role);
    var solidR = reach + Math.max(GATE_PAD_R, GATE_PAD_KM / r);
    var stopR = ((port.dockCaptureRadius || 0) * APPROACH_STOP) / r;
    var gateR = Math.max(stopR, solidR * 1.06);
    /* A gate the port could not catch her at is no gate. */
    if (port.dockCaptureRadius && gateR * r > port.dockCaptureRadius * 0.95) return null;

    /* Out along the entry line from the hold to that sphere; a hold already
     * beyond it is its own gate. */
    var gx = H.x, gy = H.y, gz = H.z;
    if (hr < gateR) {
      var b = H.x * ox + H.y * oy + H.z * oz;
      var s = -b + Math.sqrt(Math.max(0, b * b - (hr * hr - gateR * gateR)));
      gx += ox * s; gy += oy * s; gz += oz * s;
    }
    return {
      berth: berth || 0, source: gateSource(port),
      hold: { x: H.x, y: H.y, z: H.z },
      out: { x: ox, y: oy, z: oz },
      gate: { x: gx, y: gy, z: gz },
      reach: reach, solidR: solidR, gateR: Math.max(gateR, hr),
      /* The sphere no leg of hers may enter. A little inside the gate's
       * own, so the last leg can arrive at the gate from one side of it,
       * and still outside everything solid. */
      keepR: gateR * 0.97,
      roundR: gateR * GATE_ROUND,
      shellR: gateR * GATE_ROUND / Math.cos(GATE_LOOK),
      tol: Math.max(GATE_TOL_R * gateR, GATE_TOL_KM / r)
    };
  }

  /* IS SHE WHERE THE PORT MAY TAKE HER: on her own door's line, anywhere
   * from the hold out to the gate, within the tolerance. Not only AT the
   * gate - a hull that has just been set down at the hold by the exit
   * transfer and asks to come straight back in is already in front of the
   * right doors, and sending her out to the gate to be drawn back down the
   * same line would be the autopilot stopping at a place for no reason,
   * which is the bug this exists to end. */
  function atGate(g, p) {
    var H = g.hold, o = g.out, G = g.gate;
    var rx = p.x - H.x, ry = p.y - H.y, rz = p.z - H.z;
    var s = rx * o.x + ry * o.y + rz * o.z;
    var run = Math.sqrt((G.x - H.x) * (G.x - H.x) + (G.y - H.y) * (G.y - H.y) + (G.z - H.z) * (G.z - H.z));
    if (s < -g.tol || s > run + g.tol) return false;
    var px = rx - o.x * s, py = ry - o.y * s, pz = rz - o.z * s;
    return px * px + py * py + pz * pz <= g.tol * g.tol;
  }

  /* WHERE TO POINT, from where she is: `p` and the answer in the gate's own
   * frame and units. Pure arithmetic - this is the half that runs every
   * frame.
   *
   * The straight line to the gate when it stays outside the keep sphere,
   * and `direct` says so. Otherwise ROUND, not through: a point on a wider
   * shell, GATE_LOOK radians on from where she is toward the gate's side.
   * Re-asked every frame that point keeps moving ahead of her, so she flies
   * an arc rather than a polygon, and the arc settles at shellR*cos(LOOK) =
   * roundR - where the chord to the point ahead is square to her own
   * radius. Further out than that the chord leans in, nearer it leans out,
   * and at no radius does it pass inside the smaller of where she is and
   * roundR. (pullRoute's secants, re-planned every frame, do not have that
   * property: they converge on the keep sphere itself, with no margin.)
   *
   * Inside the keep sphere - engaged hard against the hull - straight out
   * first, which is what the old law did from anywhere. */
  function approachAim(g, p) {
    var G = g.gate, keep = g.keepR;
    var pr = Math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z);
    var gr = Math.sqrt(G.x * G.x + G.y * G.y + G.z * G.z);
    if (!(pr > 1e-9) || !(gr > 1e-9)) return { aim: { x: G.x, y: G.y, z: G.z }, direct: true, round: 0 };
    var ux = p.x / pr, uy = p.y / pr, uz = p.z / pr;
    var dx = G.x - p.x, dy = G.y - p.y, dz = G.z - p.z, l2 = dx * dx + dy * dy + dz * dz;
    if (pr >= keep) {
      var tq = l2 > 1e-18 ? Math.max(0, Math.min(1, -(p.x * dx + p.y * dy + p.z * dz) / l2)) : 0;
      var cx = p.x + dx * tq, cy = p.y + dy * tq, cz = p.z + dz * tq;
      if (cx * cx + cy * cy + cz * cz >= keep * keep) {
        return { aim: { x: G.x, y: G.y, z: G.z }, direct: true, round: 0 };
      }
    } else if (l2 < Math.pow(g.gateR * 0.05, 2)) {
      /* All but on the gate, a hair inside its sphere: an overshoot of a
       * metre is not a reason to climb out and come back. */
      return { aim: { x: G.x, y: G.y, z: G.z }, direct: true, round: 0 };
    } else {
      return { aim: { x: ux * g.gateR, y: uy * g.gateR, z: uz * g.gateR }, direct: false, round: 0, climb: true };
    }
    var vx = G.x / gr, vy = G.y / gr, vz = G.z / gr;
    var c = Math.max(-1, Math.min(1, ux * vx + uy * vy + uz * vz));
    var togo = Math.acos(c);
    var tx = vx - ux * c, ty = vy - uy * c, tz = vz - uz * c, tl = Math.sqrt(tx * tx + ty * ty + tz * tz);
    if (tl < 1e-6) {
      /* Dead opposite the gate, where every way round is as long as every
       * other: any one of them, but the same one every frame. */
      if (Math.abs(uz) < 0.9) { tx = -uy; ty = ux; tz = 0; } else { tx = 1; ty = 0; tz = 0; }
      var td = tx * ux + ty * uy + tz * uz;
      tx -= ux * td; ty -= uy * td; tz -= uz * td;
      tl = Math.sqrt(tx * tx + ty * ty + tz * tz);
    }
    tx /= tl; ty /= tl; tz /= tl;
    var step = Math.min(GATE_LOOK, togo), cs = Math.cos(step), sn = Math.sin(step), sr = g.shellR;
    return { aim: { x: (ux * cs + tx * sn) * sr, y: (uy * cs + ty * sn) * sr, z: (uz * cs + tz * sn) * sr },
             direct: false, round: togo };
  }

  /* THE BERTH SHE WILL BE GIVEN, before she has been given it. Cleared, it
   * is assignBerth's answer and that is the end of it. Not yet hailed, the
   * port's answer depends on who is in its bays at the time - a full row of
   * small berths and the heavy one free is the heavy bay, lent
   * (berthStatus) - so ask the way the hail will, and the autopilot can
   * pick its side of the station on the way in rather than after. A guess
   * that the traffic then overturns costs her a trip round the hull under
   * her own power, which is what a pilot would do too. */
  function berthOnOffer(ship, port, sys, t) {
    if (!ship || !port) return 0;
    if (ship.cleared && ship.cleared[port.id]) return assignBerth(ship, port);
    var bs = berthStatus(port, sys, t, ship);
    var asked = Object.create(ship);
    asked.lentBay = (bs && bs.lend) ? port.id : null;
    return assignBerth(asked, port);
  }

  /* ---- the tow ------------------------------------------------------------
   *
   * A tug has you on a cable and is taking you somewhere. The player keeps
   * the seat for it — this is the plan's "time-compressed like a long burn,
   * not a cutscene", and it matters for a reason beyond taste: because you
   * are still sitting there, you can be interdicted on the way, which is
   * what makes a tow through bad space a decision instead of a fast-travel
   * button.
   *
   * IT IS A RAIL, NOT AN INTEGRATION, and that is doctrine 3 rather than
   * laziness. Nothing about being dragged on a cable is interesting to
   * integrate: the tug's thrust is not the player's, the trajectory is the
   * tug's problem, and a two-hundred-hour tow integrated at a step small
   * enough to be accurate is tens of millions of frames. So the hull is
   * placed, each frame, where a tug flying a brachistochrone would have put
   * it — and `vel` is set from the same curve rather than left stale,
   * because the HUD reads it and a speed tape frozen at zero while the
   * stars move is a bug the player cannot unsee.
   *
   * IT ENDS BY HANDING OFF TO THE ARRIVAL RAIL. The tug delivers you to the
   * apron and the port draws you in — `beginArrival` already does all of
   * that, is already tested, and already knows about gates and berths and
   * pulling a hull round a station rather than through it. A tow that
   * re-implemented docking would be a second copy of the hardest geometry
   * in the project. */
  var TOW_EASE = 0.5;            // fraction of the trip spent accelerating

  function beginTow(ship, port, sys, t, seconds) {
    if (!ship || !port) return false;
    var st = bodyState(port, sys, t);
    if (!st || !st.pos) return false;
    ship.tow = {
      port: port.id, at: t, dur: Math.max(1, seconds || 1),
      from: V.clone(ship.pos),
      /* The destination MOVES — it is a port in orbit, not a point in
       * absolute space. Stored as the body's id and re-read every frame.
       *
       * AND SO DOES WHERE SHE STARTED (2026-12-12 frozen-point hunt). The
       * launch position was kept as "the only thing frozen, because that
       * one is genuinely historical" - but frozen in the STAR's frame, so
       * a tow begun in a 476 km orbit of Aelost III (39.8 km/s round its
       * star) put her 724 km under the ground thirty seconds in, and the
       * tape read 2.4 km/s while she did 40 against the planet. The start
       * is carried at the velocity she was cast off with (stepTow). */
      fromVel: V.clone(ship.vel),
      handedOff: false
    };
    ship.thrust = V.zero();
    ship.throttle = 0;
    ship.angRate = { pitch: 0, yaw: 0, roll: 0 };
    return true;
  }

  function towActive(ship) { return !!(ship && ship.tow && !ship.tow.handedOff); }

  /* Smoothstep, which is the cheapest curve that starts and ends at rest.
   * A linear tow would snap to full speed in one frame and stop dead at the
   * far end, and both ends of that are visible on the speed tape. */
  function towEase(u) { return u * u * (3 - 2 * u); }

  function stepTow(ship, sys, t) {
    if (!ship || !ship.tow) return null;
    var tow = ship.tow;
    var port = sys.byId[tow.port];
    /* The destination stopped existing — a system change under a running
     * tow. Dropped rather than ridden to nowhere, same as the arrival. */
    if (!port) { ship.tow = null; return null; }

    var st = bodyState(port, sys, t);
    if (!st || !st.pos) { ship.tow = null; return null; }

    var u = Math.max(0, Math.min(1, (t - tow.at) / tow.dur));
    var e = towEase(u);

    /* HANDED OFF just short of the berth, so the arrival rail's own pull-in
     * does the last few kilometres. Its `lead` leg exists for exactly this
     * case: a hull that arrives somewhere inside the envelope rather than
     * on the hold point. */
    if (u >= 1) {
      ship.pos = V.clone(st.pos);
      ship.vel = V.clone(st.vel);
      tow.handedOff = true;
      /* IN FRONT OF THE DOORS at a station (2027-01-02): its middle is inside
       * it, and the pull-in from there went out through the walls. */
      var tg = approachGate(port, assignBerth(ship, port)), tb = tg ? portBasis(port, sys, t) : null;
      if (tb) {
        var tr = port.radius || 1;
        ship.pos = V.add(st.pos, fromPortFrame(tb, { e: tg.gate.x * tr, n: tg.gate.y * tr, u: tg.gate.z * tr }));
      }
      if (!beginArrival(ship, port, sys, t)) {
        /* No modelled approach at this port — dock directly rather than
         * leave the hull parked on top of a station with no way in. */
        dockShip(ship, port, sys, t);
      }
      ship.tow = null;
      return { done: true, port: port.id };
    }

    var to = st.pos;
    /* Where she started, carried along (beginTow). A tow saved before
     * 2026-12-12 has no fromVel and keeps its frozen start. */
    var fv = tow.fromVel || V.zero();
    var from = V.addScaled(tow.from, fv, t - tow.at);
    ship.pos = V.add(from, V.scale(V.sub(to, from), e));
    /* The derivative of that position: both ends' own motion, blended as
     * the position is, plus the run along the cable - d(ease)/du *
     * (span/dur), which reaches zero at both ends. */
    var span = V.len(V.sub(to, from));
    var dEdu = 6 * u * (1 - u);
    var dir = span > 1e-9 ? V.norm(V.sub(to, from)) : V.zero();
    var carried = V.add(V.scale(fv, 1 - e), V.scale(st.vel, e));
    ship.vel = V.addScaled(tow.fromVel ? carried : st.vel, dir, span * dEdu / tow.dur);
    return { done: false, port: port.id, progress: u };
  }

  function cancelTow(ship) {
    if (ship && ship.tow) ship.tow = null;
  }

  function beginArrival(ship, port, sys, t) {
    if (!ship || !port) return false;
    if (!arrivalPath(port, 0)) return false;
    var berth = assignBerth(ship, port), inBy = global.Gen && global.Gen.berthRoute ? global.Gen.berthRoute(port, berth) : null;
    if (inBy) layBy(port, inBy.entry);        // what the middle of that bay is standing on (midBay), before the way is walked
    var pose0 = shipArrivalPose(ship, port, sys, t, berth, 0);
    if (!pose0) return false;

    /* DRAWN IN, NOT TELEPORTED. The capture envelope is kilometres across
     * — seven to twenty-five of them at an orbital station — and the rail
     * starts at the hold point a few hundred metres off the berth. Put the
     * hull on the rail's first pose and it jumps however far it happened
     * to be inside the envelope, in one frame: three to eight km was the
     * measured case. So the rail is preceded by a pull-in from wherever
     * the ship actually is, in the port's own frame so it rides round
     * with the station, and the rail proper starts where the pull ends. */
    var basis = portBasis(port, sys, t);
    var lead = 0, from = null, fromFwd = null;
    if (basis) {
      var off = V.sub(ship.pos, pose0.pos), dist = V.len(off);
      if (dist > ARRIVAL_PULL_MIN) {
        lead = Math.max(ARRIVAL_PULL_DUR[0], Math.min(ARRIVAL_PULL_DUR[1], dist / ARRIVAL_PULL_SPEED));
        from = toPortFrame(basis, off);
        fromFwd = toPortFrame(basis, ship.fwd || pose0.fwd);
      }
    }
    /* AND ROUND THE STATION, NOT THROUGH IT. The pull-in was one straight
     * line from wherever the ship was to the hold point, which is fine
     * while the hold is on your side of the hull and a flight through the
     * plating when it is not — and the 2026-09-21 cylinder puts every hold
     * at one end of its bore, so from the other end the line ran the
     * length of the station. So the pull-in is a path: straight when the
     * straight line clears the station, otherwise a few secants round it
     * (the same geometry the autopilot's routeAround walks planets with). */
    var via = null;
    if (from && !port.surface) {
      var holdLoc = arrivalPath(port, berth)[0];
      var rr = port.radius || 1;
      via = pullRoute(from, { e: -holdLoc.x * rr, n: -holdLoc.y * rr, u: -holdLoc.z * rr }, rr);
      var clearWay = pullClear(ship, port, berth, from, via);
      if (clearWay) {
        via = clearWay.via;
        lead = Math.max(ARRIVAL_PULL_DUR[0], Math.min(ARRIVAL_PULL_DUR[1], clearWay.len / ARRIVAL_PULL_SPEED));
      }
      if (via) for (var vc = 1; vc < via.length - 1; vc++) via[vc].c = PULL_CORNER_KM;
    } else if (from && port.seaPlatform && global.Gen && global.Gen.seaLayout) {
      /* Round the rig, not through the hub's derrick or a neighbour's
       * dome: the same secants, about the deck's centre. */
      var holdS = arrivalPath(port, berth)[0], rS = port.radius || 1, LS = global.Gen.seaLayout();
      via = pullRoute(from, { e: -holdS.x * rS, n: -holdS.y * rS, u: LS.deck - holdS.z * rS }, LS.reach);
    }
    var rt = (global.Gen && global.Gen.berthRoute) ? global.Gen.berthRoute(port, berth) : null;
    ship.arrival = { port: port.id, berth: berth, at: t, lead: lead,
                     from: from, fromFwd: fromFwd, via: via,
                     entry: rt ? rt.entry : null,
                     dur: lead + arrivalRideTime(ship, port, berth) };
    ship.thrust = V.zero();
    ship.throttle = 0;
    ship.angRate = { pitch: 0, yaw: 0, roll: 0 };
    return true;
  }

  /* LAND HERE (2026-12-24). Astra's design: a glowing green outline marks
   * where to land, and the elevator takes her to her berth from there.
   *
   * Where a cleared pilot flying in by hand is to put her down: the stand of
   * the bay whose doors are hers, and whether it is her berth or the lift to
   * it. Main.js draws the outline there (Render.drawLandingMark), and
   * liftFromMark is the lift. Null where there is no clearance or no modelled
   * bay. Asked every frame, so the berth is worked out once and kept until
   * something it depends on changes. */
  var MARK_MARGIN_KM = 0.005;            // the outline's own room round her
  var MARK_MEMO = { key: null, berth: null, mark: null };
  function clearedBerth(ship, port) {
    var key = [port.id, port.radius, ship.hullId, ship.cls, ship.lentBay, Math.round(ship.dryMass || 0),
               global.Render && global.Render.portModelFor ? global.Render.portModelFor(port) : ''].join('|');
    if (MARK_MEMO.key !== key) MARK_MEMO = { key: key, berth: assignBerth(ship, port), mark: null };
    return MARK_MEMO.berth;
  }
  function landingMark(ship, port) {
    var Gen = global.Gen;
    if (!ship || !port || port.surface || port.seaPlatform || !Gen || !Gen.modelledBerths) return null;
    if (!(ship.cleared && ship.cleared[port.id])) return null;
    var berths = Gen.modelledBerths(port);
    if (!berths || !berths.length) return null;
    var mine = clearedBerth(ship, port);
    if (MARK_MEMO.mark) return MARK_MEMO.mark;
    var via = Gen.berthRoute ? Gen.berthRoute(port, mine) : null, at = via ? via.entry : mine;
    var off = Gen.berthOffset(port, at, !!via), g = Gen.bayGeometry(port), hull = railHull(ship, port);
    if (!off || !g) return null;
    if (via) layBy(port, at);
    var down = via ? midBay(port, at, { x: off.x, y: off.y, z: off.z + (g.lift || 0) }) : null;
    /* Nose the way she goes next: along the rail from there, or the way she
     * will be parked. */
    var f = berthFacing(LEVEL_BASIS, off), a = Math.atan2(f.y, f.x);
    var plan = via ? railPlan(port, mine, false, hull) : null;
    if (plan) {
      a = planHeading(plan, padReleaseAt(port, mine)).a;
      /* Where the next thing the rail does is turn her, already turned. */
      var stay = padReleaseAt(port, mine), L = legsFor(port, mine);
      for (var i = 3; i < ROUTED_TRANSFER_LEG; i++) stay += L[i].dur;
      a = planHeading(plan, stay + 0.5).a;
    }
    return (MARK_MEMO.mark = {
      port: port.id, berth: mine, at: at, lift: !!via,
      /* The deck under the stand, in the station's own frame and radii, the
       * heading in that frame, and her size in km. */
      deck: { x: off.x, y: off.y, z: (down ? down.z : off.z + (g.lift || 0)) - (g.standoff || 0) }, a: a, w: hull.w, l: hull.l, margin: MARK_MARGIN_KM
    });
  }
  /* She has been put down on the mark at a bay whose lift goes to her berth:
   * the rail takes her from there, from the moment the outer doors start to
   * shut behind her, and does what it does for any arrival. False when this
   * is not such a landing, and she docks where she stands. */
  function liftFromMark(ship, port, sys, t, berth) {
    var mark = landingMark(ship, port);
    if (!mark || !mark.lift || mark.at !== berth) return false;
    var skip = padReleaseAt(port, mark.berth), basis = portBasis(port, sys, t);
    var pose = skip !== null && basis ? shipArrivalPose(ship, port, sys, t, mark.berth, skip) : null;
    if (!pose) return false;
    /* Which way round is settled here, once. Landed exactly backwards it is
     * as far one way as the other, and asked again every frame she shook
     * between the two. */
    var by = wrapAngle(Math.atan2(V.dot(pose.fwd, basis.north), V.dot(pose.fwd, basis.east)) -
                       Math.atan2(V.dot(ship.fwd, basis.north), V.dot(ship.fwd, basis.east))), turn = Math.abs(by);
    var lead = Math.max(1, turn > 0.035 ? turnTime(turn, railHull(ship, port)) : 0);
    ship.arrival = { port: port.id, berth: mark.berth, at: t, lead: lead, skip: skip, by: by,
                     from: toPortFrame(basis, V.sub(ship.pos, pose.pos)), fromFwd: toPortFrame(basis, ship.fwd), via: null,
                     entry: mark.at, dur: lead + arrivalRideTime(ship, port, mark.berth) - skip };
    ship.thrust = V.zero();
    ship.throttle = 0;
    ship.angRate = { pitch: 0, yaw: 0, roll: 0 };
    return true;
  }

  /* One frame of it. Returns the pose so the caller can read `enclosed`
   * and the gate poses without recomputing them. */
  /* How far into an ARRIVAL at this berth the outer doors start to close
   * behind her: the start of `settle`. A departure is the arrival run
   * backwards, so this is where its outer doors have just finished
   * opening (stepArrival's release on the pad). Null where the table has
   * no such leg. */
  var PAD_RELEASE_WAIT = 30;       // s held on the pad for a door before the rail runs on
  function padReleaseAt(port, berth) {
    var L = legsFor(port, berth), acc = 0;
    for (var i = 0; i < L.length; i++) {
      if (L[i].id === 'settle') return acc;
      acc += L[i].dur;
    }
    return null;
  }

  /* LET GO ONCE THE LIFT IS UP (2026-12-24). Astra's design: the player can
   * release the ship from the rail once the elevator has carried her up, to
   * cut the waiting without losing the ride.
   *
   * The moment on the arrival's clock from which a departure is safely the
   * pilot's: she is on the heavy bay's stand, in the lock, over or outside
   * its inner gate, with nothing but the outer doors between her and space.
   * At a ring that is the top of the lift; where the lift is part of the way
   * across it is the end of the drive; at a berth with doors of its own it is
   * from the start. Null where there is no such place: a stand on the floor
   * inside a high door, which the rail has to lift her off. Measured from the
   * berth at a medium ring: 37 s, against 44 to the open doors and 77 to the
   * end of the rail. */
  function railFreeAt(port, berth, ship) {
    var free = railClearOfLift(port, berth);
    if (free === null || !ship) return free;
    /* ...and round to face the way out, which for her size is a second or so
     * more: a turn that is under way, or just about to be, is finished. */
    var plan = railPlan(port, berth, true, railHull(ship, port)), tot = arrivalTotal(port, berth), at = tot - free;
    (plan ? plan.turns : []).forEach(function (q) {
      if (q.at - q.dur / 2 <= at + 0.6 && q.at + q.dur / 2 > at) at = q.at + q.dur / 2;
    });
    return Math.max(0, tot - at);
  }
  function railClearOfLift(port, berth) {
    if (!port || port.surface || port.seaPlatform) return null;
    var path = arrivalPath(port, berth), L = path ? legsFor(port, berth) : null;
    if (!L) return null;
    if (L.length <= ORBITAL_LEGS.length) return path.through ? null : arrivalTotal(port, berth);
    var acc = 0;
    for (var i = 0; i < L.length; i++) {
      if (i === ROUTED_LIFT_LEG) return L[i].dur > 0 ? acc : acc + L[i].dur + L[ROUTED_LIFT_LEG + 1].dur;
      acc += L[i].dur;
    }
    return null;
  }
  /* How long until a departing ship could be let go: 0 when it could be now,
   * null when she is not on a station's rail out or it never can. */
  function railFreeIn(ship, sys, t) {
    var a = ship && ship.arrival, port = a && a.reverse && sys && sys.byId[a.port];
    var free = port ? railFreeAt(port, a.berth, ship) : null;
    if (free === null) return null;
    return Math.max(0, a.dur - free - (t - a.at));
  }
  /* The rail lets go of her where she is, with what way she has on it. */
  function letGoOfRail(ship, port, sys, t, el) {
    var b = ship.arrival.berth, entry = ship.arrival.entry;
    var pose = shipArrivalPose(ship, port, sys, t, b, el, true);
    /* Not in the middle of a turn: a second or two later she is round, with
     * her nose the way she is going. */
    if (!pose || (pose.turning && el > 0)) return false;
    ship.pos = pose.pos; ship.vel = pose.vel;
    ship.fwd = pose.fwd; ship.up = pose.up; ship.right = pose.right;
    var was = shipArrivalPose(ship, port, sys, t, b, el + 0.1, true);
    if (was) {
      var go = V.scale(V.sub(pose.pos, was.pos), 10);
      if (V.len(go) > 1e-6) ship.vel = V.add(ship.vel, go);
    }
    var door = typeof entry === 'number' ? entry : (b || 0);
    ship.departed = { port: port.id, berth: door };
    /* The airlock goes on from where the rail had it, rather than from shut. */
    var g = pose.gates || {};
    airlockFrom(port, door, t, 1 - (g.apron || 0), 1 - (g.inner || 0));
    ship.padReleased = { port: port.id, at: t, way: wayOffRail(ship, port, sys, t, pose, el), early: true };
    ship.arrival = null;
    ship.thrust = V.zero();
    ship.throttle = 0;
    return true;
  }
  /* WHICH WAY IS OUT, for the port's words (main.js): 'ahead', 'overhead' or
   * null. Read off the rail itself: the next place it would have carried her. */
  function wayOffRail(ship, port, sys, t, pose, el) {
    for (var ahead = 1.5; ahead <= el + 1.5; ahead += 1.5) {
      var next = shipArrivalPose(ship, port, sys, t, ship.arrival.berth, Math.max(0, el - ahead), true);
      if (!next) return null;
      var go = V.sub(next.pos, pose.pos), l = V.len(go);
      if (l < 0.0005) continue;
      go = V.scale(go, 1 / l);
      return V.dot(pose.fwd, go) > 0.7 ? 'ahead' : V.dot(pose.up, go) > 0.7 ? 'overhead' : null;
    }
    return null;
  }

  /* AN AUTO-DOCK THAT CAN BE STOPPED (2026-12-26). Astra's design: a pilot
   * who has interrupted the auto-dock still has to set down in the
   * highlighted area for the clamps to take the ship. T could not interrupt
   * it: from the edge of the envelope the ride had her, and T said
   * "cancelled" while it flew her on to the berth.
   *
   * It brings her to a stop first, in the station's own frame, and hands her
   * over there: the pull-in averages 300 m/s and peaks half as much again,
   * and let go of at that she would meet the station faster than a hand could
   * brake. Her own path is what she stops along (its clock is run down, not
   * a new line drawn), so wherever she stops is somewhere the ride was
   * already clear of the walls.
   *
   * WHERE: anywhere until she is down on the green outline. From there the
   * clamps or the lift have her, and past it she is in a passage with no
   * outline in it and nowhere to set down. `why` when it will not:
   *   'ground'  a port on a world or at sea: the pad takes her as she lands
   *   'out'     a ride out; U is the key for that (railFreeAt)
   *   'mark'    no outline is lit for her there (she was never cleared)
   *   'down'    on the outline, and the clamps are closing
   *   'lift'    past it */
  var RIDE_STOP_ACC = 0.06;      // km/s^2, about what the pull-in itself brakes at
  var RIDE_STOP_MIN = 0.5;       // s
  function rideStopBy(port, berth) {
    if (!port || port.surface || port.seaPlatform || !arrivalPath(port, berth)) return null;
    var L = legsFor(port, berth);
    if (L.length <= ORBITAL_LEGS.length) return arrivalTotal(port, berth);
    for (var i = 0, acc = 0; i < ROUTED_BOARD_LEG; i++) acc += L[i].dur;
    return acc;
  }
  function stopArrival(ship, sys, t, asking) {      // asking: say if it would, and leave her be
    var a = ship && ship.arrival, port = a && sys && sys.byId[a.port];
    if (!port) return null;
    if (a.reverse) return { ok: false, why: 'out' };
    if (a.stop) return { ok: true, wait: Math.max(0, a.stop.at + a.stop.dur - t), already: true };
    var by = rideStopBy(port, a.berth);
    if (by === null) return { ok: false, why: 'ground' };
    var mark = landingMark(ship, port), at = typeof a.entry === 'number' ? a.entry : a.berth;
    if (!mark || mark.at !== at) return { ok: false, why: 'mark' };
    var lead = a.lead || 0, el = Math.max(0, t - a.at);
    var left = lead + by - el;
    if (a.skip) return { ok: false, why: 'down' };
    if (left < RIDE_STOP_MIN / 2) return { ok: false, why: mark.lift ? 'lift' : 'down' };
    /* How fast she is going, off the pose itself: the ride's pose carries
     * the station's velocity, not her own along the path. */
    var probe = {}, seen = [0, 0.1].map(function (dt) {
      if (!dt) for (var key in ship) probe[key] = ship[key];
      var p = stepArrival(probe, sys, t + dt), b = portBasis(port, sys, t + dt);
      return p && b ? toPortFrame(b, V.sub(p.pos, b.entrance.pos)) : null;
    });
    var v = seen[0] && seen[1] ? Math.hypot(seen[1].e - seen[0].e, seen[1].n - seen[0].n, seen[1].u - seen[0].u) * 10 : 0;
    var dur = Math.min(Math.max(RIDE_STOP_MIN, v / RIDE_STOP_ACC), 2 * left);
    /* Not once her feet are down on the outline where she would stop: that
     * is a landing, and the clamps would take her from it the next moment. */
    if (el + dur / 2 > lead) {
      var rest = shipArrivalPose(ship, port, sys, t, a.berth, el + dur / 2 - lead);
      if (rest) { probe.pos = rest.pos; probe.vel = rest.vel; probe.fwd = rest.fwd; probe.up = rest.up; probe.right = rest.right; }
      var set = rest && clampState(probe, port, sys, t, rest.pos);
      if (set && set.inside && set.level && set.low <= DECK_TOUCH_KM) return { ok: false, why: 'down' };
    }
    if (!asking) a.stop = { at: t, el: el, dur: dur };
    return { ok: true, wait: dur };
  }
  /* The ride's clock, run down to nothing over `dur`: `at` is moved, so
   * everything that reads how far along she is reads it as before. True when
   * she has stopped and is hers. */
  function stopClock(a, t) {
    var q = a.stop, s = Math.max(0, Math.min(q.dur, t - q.at));
    a.at = t - (q.el + s - s * s / (2 * q.dur));
    return t - q.at >= q.dur;
  }
  function handOverRide(ship, port, sys, t, pose) {
    var a = ship.arrival, g = pose && pose.gates;
    /* Still, where she is: six kilometres out the station's frame goes round
     * at 5 m/s, and the ride's velocity is that of its middle. */
    var b0 = portBasis(port, sys, t), b1 = portBasis(port, sys, t + 0.5);
    if (b0 && b1) {
      var there = V.add(b1.entrance.pos, fromPortFrame(b1, toPortFrame(b0, V.sub(ship.pos, b0.entrance.pos))));
      ship.vel = V.scale(V.sub(there, ship.pos), 2);
    }
    if (g) airlockFrom(port, typeof a.entry === 'number' ? a.entry : (a.berth || 0), t, 1 - (g.apron || 0), 1 - (g.inner || 0));
    ship.rideStopped = { port: port.id, at: t };
    ship.arrival = null;
    /* She is coming in, whenever she last left: the doors that answer her now
     * are the outline's (stationDoorState). */
    ship.departed = null;
    ship.thrust = V.zero();
    ship.throttle = 0;
    ship.angRate = { pitch: 0, yaw: 0, roll: 0 };
  }

  function stepArrival(ship, sys, t) {
    if (!ship || !ship.arrival) return null;
    var port = sys.byId[ship.arrival.port];
    /* The port stopped existing — a system change under a running
     * arrival. Abandon it rather than ride a rail to nowhere. */
    if (!port) { ship.arrival = null; return null; }

    var stopped = ship.arrival.stop && !ship.arrival.reverse ? stopClock(ship.arrival, t) : false;
    var el = t - ship.arrival.at;
    if (!(el >= 0)) el = 0;                 // clock went backwards; start over

    /* LEAVING THE WAY YOU CAME (2026-09-24). A small bay reached through a
     * heavy one has no door of its own onto space, so undocking from it
     * runs the arrival backwards: along the route, out through the heavy
     * bay's doors, to its hold, and only then lets go. See undockShip. */
    if (ship.arrival.reverse) {
      var dur = ship.arrival.dur;
      /* THE TRANSFER TO THE PAD ENDS ON THE PAD (2026-12-20). Astra: "'move
       * to launch pad' should also grant launch permission and release
       * control to the ship at the moment the doors have opened."
       *
       * At a station the transfer was the arrival run backwards to its
       * first frame: across to the stand inside the outer doors (the pad),
       * the doors run back, and then the rail went on - out through the
       * throat, the doors shut in front of her, three seconds' hold - and
       * only then let go. Measured in the home system, that was 15 to 34 s
       * after the doors had opened, outside, the launch flown for her.
       *
       * So a rail that was ASKED for as a transfer (undockShip's
       * opts.transfer; a plain undock still rides the whole way out) stops
       * where the `settle` leg begins, which run backwards is the moment
       * the outer doors are back: she is on the pad, at rest in the
       * station's frame, and from here it is hers. If the airlock is still
       * cycling when she gets there (a short rail from the heavy bay's own
       * stand) she is held on the pad until the doors really are open, the
       * same doors the collision test reads. `departed` keeps them open
       * over her for as long as she is inside, as for any leaving ship.
       * main.js says so and grants the launch (exitTransfer). */
      /* ...and one the pilot has asked for (`free`, the U key) lets go as
       * soon as there is somewhere to let go: railFreeAt. */
      if (ship.arrival.free && !port.surface && !port.seaPlatform) {
        var tFree = railFreeAt(port, ship.arrival.berth, ship);
        if (tFree !== null && dur - el <= tFree && letGoOfRail(ship, port, sys, t, Math.max(0, dur - el))) return null;
      }
      if (ship.arrival.toPad && !port.surface && !port.seaPlatform) {
        var tPad = padReleaseAt(port, ship.arrival.berth);
        /* The backstop: half a minute held on the pad and the rail runs on
         * as it always did, rather than hold her for ever on a door that
         * will not open. */
        if (tPad !== null && dur - el <= tPad && dur - el > tPad - PAD_RELEASE_WAIT) {
          var poseP = shipArrivalPose(ship, port, sys, t, ship.arrival.berth, tPad, true);
          if (poseP) {
            ship.pos = poseP.pos; ship.vel = poseP.vel;
            ship.fwd = poseP.fwd; ship.up = poseP.up; ship.right = poseP.right;
            var doorsP = stationDoorState(port, sys, t, ship);
            if (doorsP && doorsP.open < 0.999) return poseP;
            var entryP = ship.arrival.entry;
            ship.departed = { port: port.id, berth: typeof entryP === 'number' ? entryP : (ship.arrival.berth || 0) };
            /* WHICH WAY IS OUT, for the port's words (main.js). Most pads
           * leave her nose at the doors; a ring's is the floor of its hub
           * well and a carrier's is its deck, and there the doors are over
           * her head (measured 2026-12-20: nose on the way out at 1.00 on
           * eight of the home system's ten stations, 0.00 with her roof at
           * 1.00 on the two rings). Read off the rail itself: where it
           * would have carried her next. */
          var wayP = wayOffRail(ship, port, sys, t, poseP, tPad);
          ship.padReleased = { port: port.id, at: t, way: wayP };
            ship.arrival = null;
            ship.thrust = V.zero();
            ship.throttle = 0;
            return null;
          }
        }
      }
      if (el >= dur) {
        var endPose = shipArrivalPose(ship, port, sys, t, ship.arrival.berth, 0, true);
        var entry = ship.arrival.entry;
        var fromBerth = ship.arrival.berth;
        ship.arrival = null;
        if (endPose) { ship.pos = endPose.pos; ship.vel = endPose.vel; }
        if (port.surface) {
          /* ON THE EXIT PAD (2026-09-24): the transfer has brought the hull
           * back the way it came in — off the stand, along the traverser,
           * up the lift and out through the doors — and (since
           * 2026-12-18, below) sets it down on the pad. The pad does not
           * take it back: `departed` holds padCapture off until the ship
           * has left the pad's envelope (see padCapture). */
          var gb = groundBasis(port, sys, t) || portBasis(port, sys, t);
          ship.departed = { port: port.id, berth: fromBerth || 0, surface: true };
          ship.launchOk = null;               // spent: the doors close behind you
          /* SET DOWN ON THE LAUNCH PAD, NOT HANDED OVER IN THE AIR
           * (2026-12-18). Astra, user_bugs_found.txt: "you aren't able to
           * take off vertically, nor does the auto-docking thing place you
           * back on the launch pad", and her pick on 2026-12-16: "Set down
           * on the pad, R lifts". The 2026-11-02 hold below lifted the hull
           * 45 m and a hull's length over the pad and held her there NOSE TO
           * THE SKY. Nose up, her `up` lies flat on the ground, so R - the
           * key every ground message calls "lift straight up" - let go of
           * the hold and pushed her sideways: measured at Harrow Deep, she
           * met the ground at 125 m/s. Q, E, A, D and F let go and dropped
           * her too, and an empty cockpit was dropped after two minutes.
           *
           * So the car's last act is the pad: the hold carries her, level,
           * to it and then SETS HER DOWN on her gear like any landing
           * (setDownOnPad). (Until 2026-12-21 "the pad" was ground level,
           * and a hull handed over at a mountain door, 73 m down, was
           * carried up to it and left over the pit: see padSpotOf.) From
           * there it is the same
           * ground every other landing is: R starts the drive and lifts her
           * straight up (main.js's open-ground branch and Sim.liftOff), and
           * `departed` keeps the pad from taking her straight back in. */
          if (gb) {
            var offH = toPortFrame(gb, V.sub(ship.pos, gb.entrance.pos));
            var f0 = (endPose && endPose.fwd) || ship.fwd || gb.north;
            var lvl = V.sub(f0, V.scale(gb.up, V.dot(f0, gb.up)));
            if (V.len(lvl) < 1e-6) lvl = gb.north;
            ship.padHold = { port: port.id, at: t, e: offH.e, n: offH.n, h0: offH.u,
                             fwd: toPortFrame(gb, V.norm(lvl)) };
            /* ...AND THE PAD IS WHERE THE CAR HAD HER, NOT GROUND LEVEL AT
             * THE PORT'S MIDDLE (2026-12-21). See padSpotOf. */
            var onPad = padSpotOf(ship, port, sys, t, fromBerth, offH);
            if (onPad) { ship.padHold.e1 = onPad.e; ship.padHold.n1 = onPad.n; ship.padHold.u1 = onPad.u; }
            /* At a portal the hold has nowhere to take her, and stepped
             * here it would end inside this very call: the game's own step
             * of it (main.js padHoldStep) would never see it end, and that
             * is where "On the pad - R lifts her" is said. So a hold that is
             * already there is left for the next step to finish. */
            if (!onPad || Math.abs(onPad.u - offH.u) > 1e-6) stepPadHold(ship, sys, t, false);
          }
          return null;
        }
        var pb = portBasis(port, sys, t);
        var apE = (global.Gen && global.Gen.berthApertures && typeof entry === 'number')
          ? global.Gen.berthApertures(port, entry) : null;
        if (pb && apE && apE.normal) {
          var nw = V.addScaled(V.scale(pb.east, apE.normal[0]), pb.north, apE.normal[1]);
          nw = V.addScaled(nw, pb.up, apE.normal[2]);
          if (V.len(nw) > 1e-9) ship.vel = V.addScaled(ship.vel, V.norm(nw), 0.003);
        }
        ship.departed = { port: port.id, berth: typeof entry === 'number' ? entry : 0 };
        return null;
      }
      var poseR = shipArrivalPose(ship, port, sys, t, ship.arrival.berth, Math.max(0, dur - el), true);
      /* A pose that cannot be built this instant (a nose turning through
       * dead ahead of the frame's up) is skipped, not the ride abandoned:
       * abandoning it left the hull wherever it was, under the ground. */
      if (!poseR) return null;
      ship.pos = poseR.pos; ship.vel = poseR.vel;
      ship.fwd = poseR.fwd; ship.up = poseR.up; ship.right = poseR.right;
      if (!port.surface && !port.seaPlatform && poseR.gates) {
        airlockFrom(port, typeof ship.arrival.entry === 'number' ? ship.arrival.entry : (ship.arrival.berth || 0),
                    t, 1 - (poseR.gates.apron || 0), 1 - (poseR.gates.inner || 0));
      }
      return poseR;
    }

    if (el >= ship.arrival.dur && !stopped) {
      /* Into the berth the rail carried it to, not whichever one
       * assignBerth would pick now: the two agree when nothing changed
       * mid-ride, and when something did, re-picking is a teleport. */
      var railBerth = ship.arrival.berth;
      /* And her gates go on from where the ride left them (2026-12-25), as
       * they do for a departure: they started again from shut, so the inner
       * gate the ride had just opened for her was shut and opened twice. */
      if (!port.surface && !port.seaPlatform && typeof railBerth === 'number') {
        var last = shipArrivalPose(ship, port, sys, t, railBerth, arrivalTotal(port, railBerth));
        var lg = last && last.gates, viaTo = lg && typeof lg.dest === 'number';
        if (lg) airlockFrom(port, railBerth, t, viaTo ? 0 : 1 - lg.apron, 1 - (viaTo ? lg.dest : lg.inner));
      }
      ship.arrival = null;
      dockShip(ship, port, sys, t, typeof railBerth === 'number' ? railBerth : undefined);
      return null;
    }
    var lead = ship.arrival.lead || 0, skip = ship.arrival.skip || 0;
    var pose = shipArrivalPose(ship, port, sys, t, ship.arrival.berth, skip + Math.max(0, el - lead));
    if (!pose) { ship.arrival = null; dockShip(ship, port, sys, t); return null; }
    if (el < lead && ship.arrival.from) {
      /* The pull-in: the rail's first pose, plus whatever of the starting
       * offset is still left to close, eased at both ends. */
      var basis = portBasis(port, sys, t);
      if (basis) {
        var k = 1 - ease(el / lead);
        var offL = ship.arrival.via ? alongRoute(ship.arrival.via, 1 - k)
                                    : { e: ship.arrival.from.e * k, n: ship.arrival.from.n * k,
                                        u: ship.arrival.from.u * k };
        pose.pos = V.add(pose.pos, fromPortFrame(basis, offL));
        /* Taken up off the deck she was landed on: turned on the level, by
         * her own jets, the short way round (liftFromMark). */
        if (skip) {
          var h1 = Math.atan2(V.dot(pose.fwd, basis.north), V.dot(pose.fwd, basis.east));
          var by = ship.arrival.by || 0, x = el / lead, hNow = h1 - by * (1 - ease(x));
          pose.fwd = V.norm(V.addScaled(V.scale(basis.east, Math.cos(hNow)), basis.north, Math.sin(hNow)));
          pose.up = V.clone(basis.up);
          pose.right = V.norm(V.cross(pose.fwd, pose.up));
          pose.turning = Math.abs(by) > 0.035
            ? { rate: by * 6 * x * (1 - x) / lead, acc: by * (6 - 12 * x) / (lead * lead), jet: (by > 0 ? 1 : -1) * (1 - 2 * x) } : null;
          ship.pos = pose.pos; ship.vel = pose.vel;
          ship.fwd = pose.fwd; ship.up = pose.up; ship.right = pose.right;
          if (stopped) handOverRide(ship, port, sys, t, pose);
          return pose;
        }
        var f0 = fromPortFrame(basis, ship.arrival.fromFwd);
        var f = V.add(V.scale(f0, k), V.scale(pose.fwd, 1 - k));
        if (V.len(f) > 1e-6) {
          f = V.norm(f);
          var rt = V.cross(f, pose.up);
          if (V.len(rt) > 1e-6) {
            rt = V.norm(rt);
            pose.fwd = f; pose.right = rt; pose.up = V.norm(V.cross(rt, f));
          }
        }
      }
    }
    ship.pos = pose.pos;
    ship.vel = pose.vel;
    ship.fwd = pose.fwd; ship.up = pose.up; ship.right = pose.right;
    if (stopped) handOverRide(ship, port, sys, t, pose);
    return pose;
  }

  /* ---- THE HOLD AFTER THE EXIT PAD (2026-11-02) ---------------------------
   * See stepArrival's surface hand-off. The port's frame has its origin at
   * the entrance, which is ON the ground (elevation 0), so `u` in that frame
   * is height above the ground near the pad, curvature aside.
   *
   *   PAD_HOLD_CLEAR  no longer used by the hold (2026-12-18: it carries
   *                   her to her standing height on the pad and sets her
   *                   down); kept exported for anything that still reads it.
   *   PAD_HOLD_RISE   how fast the hold moves her - a cargo platform's pace.
   *   PAD_HOLD_MAX    a backstop: past it the hold sets her down where it
   *                   was taking her. It used to LET GO, into the air, which
   *                   dropped an empty cockpit back down the shaft.
   *
   * The 2026-11-02 reasoning still holds and is why this is a hold and not
   * a hand-off: a pilot handed a ship falling at 11 m/s² had two seconds.
   * The hold now finishes the job instead of handing her over at all. */
  var PAD_HOLD_CLEAR = 0.045;      // km above the ground
  var PAD_HOLD_RISE = 0.012;       // km/s
  var PAD_HOLD_MAX = 120;          // s

  /* Where the hold has the hull at t, and whether it is still holding.
   *
   * SINCE 2026-12-18 IT CARRIES HER TO THE PAD AND SETS HER DOWN. It used to
   * lift her to PAD_HOLD_CLEAR over the ground and let go when the pilot
   * thrust, or after PAD_HOLD_MAX with nobody at the stick - and both ways
   * out dropped her (see stepArrival's surface hand-off). Now it moves her
   * at PAD_HOLD_RISE, level, from wherever the car handed her over to her
   * own standing height over the pad, and there she is landed
   * (setDownOnPad). The pilot's keys do nothing while it holds: it is the
   * car's last few metres, not flight. `pilot` is kept for callers.
   * PAD_HOLD_MAX is now only a backstop that sets her down where the hold
   * should have, never a release into the air. Returns { holding,
   * released, height } and moves the ship. */
  function stepPadHold(ship, sys, t, pilot) {
    var ph = ship && ship.padHold;
    if (!ph) return { holding: false };
    var port = sys.byId[ph.port];
    var gb = port ? (groundBasis(port, sys, t) || portBasis(port, sys, t)) : null;
    if (!gb) { ship.padHold = null; return { holding: false, released: 'lost' }; }
    /* Where it ends: the pad the car had her on (u1, with e1 and n1; see
     * padSpotOf), or - a hold from a save made before 2026-12-21, which has
     * none - her gear's height over the ground, straight under her. */
    var has = typeof ph.u1 === 'number';
    var stand = has ? ph.u1 : padStandKm(ship);
    var e1 = has && typeof ph.e1 === 'number' ? ph.e1 : ph.e;
    var n1 = has && typeof ph.n1 === 'number' ? ph.n1 : ph.n;
    var el = Math.max(0, t - ph.at);
    var go = PAD_HOLD_RISE * el;
    var h = ph.h0 < stand ? Math.min(stand, ph.h0 + go) : Math.max(stand, ph.h0 - go);
    if (Math.abs(h - stand) < 1e-6 || el > PAD_HOLD_MAX) {
      ship.padHold = null;
      setDownOnPad(ship, port, sys, t, e1, n1, ph.fwd, has ? stand : undefined);
      return { holding: false, released: 'pad', height: stand, landed: !!ship.landed };
    }
    /* The few metres a lift's line leans between its head and the pad are
     * taken on the way, so she comes down ON the pad and is not slid there
     * at the end. */
    var span = Math.abs(stand - ph.h0), k = span > 1e-9 ? Math.abs(h - ph.h0) / span : 1;
    ship.pos = V.add(gb.entrance.pos, fromPortFrame(gb, { e: ph.e + (e1 - ph.e) * k, n: ph.n + (n1 - ph.n) * k, u: h }));
    ship.vel = V.addScaled(gb.entrance.vel, gb.up, ph.h0 < stand ? PAD_HOLD_RISE : -PAD_HOLD_RISE);
    padLevel(ship, gb, ph.fwd);
    ship.thrust = V.zero();
    return { holding: true, height: h };
  }

  /* WHERE THE PAD IS: WHERE THE CAR HAD HER (2026-12-21).
   *
   * The 2026-12-18 set-down stood her at her gear's height over GROUND
   * LEVEL, on the line she was handed over on. Ground level is the port's
   * datum, the sphere through its entrance - and no site's own pad is
   * there. Seen in a running build, Larkspur Resort wearing each model in
   * turn, and measured over 60 kawartha systems (a Talon, feet 4.8 m under
   * her centre):
   *
   *   a mountain door   the car hands her over on the apron at the foot of
   *                     the face, 34 to 67 m BELOW the datum. She was
   *                     raised 45 to 81 m out of the pit and left "ON THE
   *                     GROUND" in the air over it.
   *   a runway          handed over on the deck by the door, feet 6 to 14 m
   *                     over the datum; she was lowered through the deck
   *                     and stood under it, out of sight.
   *   a large pad       the pad is 5 to 9 m over the datum: under it again.
   *   a small pad       within a few metres, either way.
   *
   * The suites could not see it: they asked whether she was landed and
   * level, never where. The rail is the one thing that knows where the
   * site's pad is - it is the line the art's own anchors draw, and the car
   * was just standing her on it - so that is what is asked:
   *
   *   a PAD site (the rail's first leg comes straight down onto it)
   *       the rail's own pose at the foot of that leg. The hold still
   *       brings her down from the lift's head to it, at its own pace.
   *   a PORTAL (the last leg is level: a mountain door, a runway's end)
   *       where she is handed over. The car has her stood on the apron
   *       already, so the hold has nowhere to take her.
   *
   *   a SEA PLATFORM (2026-12-24)
   *       the deck, where her berth is. Its first leg comes down only as
   *       far as the open dome, so read as a pad site she was told she was
   *       "on the pad" hanging over it: 36 m above the deck on an ordinary
   *       pad and 57 m on a large one. The hold brings her down through
   *       the dome, which stays open while she is in it (seaDomeTargets).
   *
   * The collision triangles were tried first and are NOT the answer: a
   * runway's drawn deck is not in them at all (Render.portSegmentHit finds
   * the datum 10 m under her feet there).
   *
   * Returns { e, n, u } in the port's ground frame, u her centre's height. */
  function padSpotOf(ship, port, sys, t, berth, hand) {
    var spot = { e: hand.e, n: hand.n, u: hand.u };
    var path = arrivalPath(port, berth);
    var L = path ? legsFor(port, berth) : null;
    if (!path || path.length < 2 || !L || !L.length) return spot;
    if (port.seaPlatform) {
      var gbS = groundBasis(port, sys, t);
      var deck = gbS ? shipArrivalPose(ship, port, sys, t, berth, L.reduce(function (d, l) { return d + l.dur; }, 0)) : null;
      return deck ? toPortFrame(gbS, V.sub(deck.pos, gbS.entrance.pos)) : spot;
    }
    var dz = path[0].z - path[1].z;
    var dh = Math.sqrt(Math.pow(path[0].x - path[1].x, 2) + Math.pow(path[0].y - path[1].y, 2));
    if (!(dz > 0 && dz >= 2 * dh)) return spot;                  // a portal
    var gb = groundBasis(port, sys, t);
    var pose = gb ? shipArrivalPose(ship, port, sys, t, berth, L[0].dur) : null;
    if (!pose) return spot;
    var at = toPortFrame(gb, V.sub(pose.pos, gb.entrance.pos));
    /* A shaft with no pad over it (the procedural shed: the first leg runs
     * on down the duct) has its pad at its mouth, which is the datum. */
    var stand = padStandKm(ship);
    if (at.u < stand - PAD_SUNK) return { e: hand.e, n: hand.n, u: stand };
    return at;
  }
  /* How far under the datum a pad may be and still be a pad and not the
   * inside of a shaft. Measured 2026-12-21 over the site models in 60
   * systems: the lowest pad a vertical leg ends on has her feet 3.8 m
   * under (pad-site-s); a duct's first corner is tens of metres down. */
  var PAD_SUNK = 0.012;            // km

  /* How high her centre stands over the ground on her own gear - the same
   * number main.js settleLanded stands her at (hullFit's `ground`), so the
   * hold ends exactly where the landing would put her and nothing jumps. */
  function padStandKm(ship) {
    var R = global.Render;
    var fit = R && R.hullFit && ship && ship.hullId ? R.hullFit(ship) : null;
    if (fit && typeof fit.ground === 'number' && fit.ground < 0) return -fit.ground / 1000;
    return (R && R.hullLength ? (R.hullLength(ship) || 0.025) : 0.025) * 0.2;
  }

  /* Level on the pad: up the ground's up, the nose the level heading the
   * car brought her out on (`fwdL`, in the port's frame), or north. */
  function padLevel(ship, gb, fwdL) {
    var f = fwdL ? fromPortFrame(gb, fwdL) : gb.north;
    f = V.sub(f, V.scale(gb.up, V.dot(f, gb.up)));
    if (V.len(f) < 1e-6) f = gb.north;
    ship.fwd = V.norm(f);
    ship.up = V.clone(gb.up);
    ship.right = V.norm(V.cross(ship.fwd, ship.up));
  }

  /* ON THE LAUNCH PAD (2026-12-18). A ground port's pad is ground: she is
   * landed on the port's world at the pad's spot, level, gear down, drive
   * cold, exactly as a clean touchdown on open ground leaves her - so R
   * starts the drive and lifts her straight up, and nothing about the pad
   * is a special case of flying. `landedAt.pad` names the port, so leaving
   * it re-arms `departed` (liftOff) even after a save and a load, and the
   * pad does not swallow her the moment she is off it. */
  function setDownOnPad(ship, port, sys, t, e, n, fwdL, u) {
    var host = port && port.parentBody;
    var gb = port ? groundBasis(port, sys, t) : null;
    if (!host || !gb) return false;
    /* `u`: her centre's height on this site's pad (padSpotOf). Without
     * one, her gear's height over the datum, as it was before 2026-12-21. */
    var stand = typeof u === 'number' ? u : padStandKm(ship);
    ship.pos = V.add(gb.entrance.pos, fromPortFrame(gb, { e: e || 0, n: n || 0, u: stand }));
    padLevel(ship, gb, fwdL);
    ship.arrival = null; ship.padHold = null;
    ship.thrust = V.zero(); ship.throttle = 0;
    ship.angRate = { pitch: 0, yaw: 0, roll: 0 };
    ship.gear = true;
    ship.landed = true; ship.crashed = false; ship.landedOn = host;
    ship.drive = 'cold'; ship.spool = 0;
    ship.departed = { port: port.id, berth: (ship.departed && ship.departed.port === port.id) ? ship.departed.berth : 0, surface: true,
                      pad: { e: e || 0, n: n || 0, u: stand } };
    var spot = landSpot(host, sys, t, ship.pos);
    /* Her true height over the world's own radius, which is what
     * updateLandedShip holds her at: under a mountain's apron it is
     * negative. `padAt` keeps the spot in the port's frame, so a hop that
     * comes back down is put back on the same pad (padReturn) and a load
     * does not stand her at the datum again (main.js settleLanded). */
    spot.elevation = V.dist(ship.pos, bodyState(host, sys, t).pos) - host.radius;
    spot.pad = port.id;
    spot.padAt = { e: e || 0, n: n || 0, u: stand };
    spot.fwdB = bodyFixedDir(host, t, ship.fwd, true);
    ship.landedAt = spot;
    /* `settled` true: she is already stood on her gear at the height
     * settleLanded would give her; letting it run again would only re-take
     * the spot from a pose it has itself just computed. */
    ship.settled = true;
    updateLandedShip(ship, sys, t);
    return true;
  }

  /* THE AIR OVER THE PAD SHE STOOD ON (2026-12-21). A mountain door's
   * apron is 34 to 67 m under the port's datum, and to checkImpact anything
   * under the datum and outside the shaft is inside the planet: lifted off
   * the apron (Sim.liftOff put her 30 m up then) she was "landed" again at
   * once, in the air at ground level, or - where the shed happens to reach
   * under the apron - taken for a hull falling down the shaft. Measured on
   * master at every mountain site: caught at every height from the apron
   * up to the datum, free only above it.
   *
   * So while she is `departed` from a pad whose spot is known, the column
   * over that spot is open: not ground, not shaft. At or under the spot's
   * own height she is down on the pad again (checkImpact, padReturn).
   *
   * PAD_WELL_R is the column's reach, and it is MEASURED, not chosen: the
   * narrowest open sky over a hand-over spot at any mountain site, by the
   * art's own collision triangles in 60 kawartha systems, is 40 m (the
   * face behind her at mountain-site-s; 55 and 60 m at -l and -m, open
   * past 200 m on the other bearings). Runways have their tower 45 m off.
   *
   * AND A SEA PLATFORM'S DECK (2026-12-24). It was left out because a rig has
   * no shaft to be lost down - but its deck stands 28 m over the water and
   * is not ground to checkImpact either, so a hop that settled back went
   * through the deck and into the sea under it (Kestrel Groundport: R
   * tapped, 39 m/s into the water, ten points of hull). Its spot is known
   * the same way, and the same reach is inside its smallest dome (50 m).
   * Returns { port, host, rel, spot } or null. */
  var PAD_WELL_R = 0.04;           // km
  function padWell(ship, sys, t) {
    var d = ship && ship.departed;
    if (!d || !d.surface || !d.pad || ship.arrival || ship.docked || ship.landed) return null;
    var p = sys.byId[d.port];
    if (!p || !p.surface || !p.parentBody) return null;
    var gb = groundBasis(p, sys, t);
    if (!gb) return null;
    var rel = toPortFrame(gb, V.sub(ship.pos, gb.entrance.pos));
    if (Math.pow(rel.e - d.pad.e, 2) + Math.pow(rel.n - d.pad.n, 2) > PAD_WELL_R * PAD_WELL_R) return null;
    /* Far under the pad is not over it. */
    if (rel.u < d.pad.u - PAD_WELL_R) return null;
    return { port: p, host: p.parentBody, rel: rel, spot: d.pad };
  }

  /* BACK DOWN ON THE PAD, NOT DOWN THE SHAFT (2026-12-18). A hop off the
   * pad that settles back is still `departed` from it, so padCapture skips
   * it - and under the ground there, insideShaft says she is in the port's
   * own shaft on purpose, so nothing stopped her: she fell the length of
   * the shaft and was lost. Found by the 2026-12-16 takeoff work, rebuilt
   * here. A hull that comes down into the shaft of a port she has just left,
   * not riding its car, is set down on its pad and charged for the landing
   * as a pad charges. Returns the port, or null. */
  function padReturn(ship, sys, t, host, well) {
    var d = ship && ship.departed;
    if (!d || !d.surface || ship.arrival || ship.docked) return null;
    var p = well ? well.port : insideShaft(ship, sys, t, host);
    if (!p || p.id !== d.port || (p.seaPlatform && !well)) return null;
    var gb = groundBasis(p, sys, t);
    if (!gb) return null;
    var rel = toPortFrame(gb, V.sub(ship.pos, gb.entrance.pos));
    var speed = V.dist(ship.vel, gb.entrance.vel);
    noteTouchdown(ship, 'pad', speed, !!ship.gear, t);
    var dmg = typeof ship.hullHp === 'number' ? landingDamage(speed, !!ship.gear) : 0;
    var r = p.radius || 1, g = global.Gen && global.Gen.bayGeometry ? global.Gen.bayGeometry(p) : null;
    var lim = g ? g.mouthR * r : 0;
    var e = Math.max(-lim, Math.min(lim, rel.e)), n = Math.max(-lim, Math.min(lim, rel.n));
    var fl = toPortFrame(gb, ship.fwd || gb.north);
    /* ON THE PAD SHE LEFT, AT ITS OWN HEIGHT (2026-12-21). `d.pad` is where
     * the car stood her (padSpotOf). Down within the pad's reach of it she
     * stands where she came down; anywhere else in the shaft - under a
     * mountain's door the shed is a hundred metres from the apron - she is
     * put back on the spot itself, which is the one place there known to be
     * a pad. A departure from before this has no spot and is stood at the
     * mouth, at the datum, as it was. */
    var u;
    if (d.pad) {
      var off = Math.sqrt(Math.pow(rel.e - d.pad.e, 2) + Math.pow(rel.n - d.pad.n, 2));
      if (off <= PAD_WELL_R) { e = rel.e; n = rel.n; } else { e = d.pad.e; n = d.pad.n; }
      u = d.pad.u;
    }
    setDownOnPad(ship, p, sys, t, e, n, fl, u);
    if (dmg > 0) {
      ship.hullHp -= dmg;
      ship.lastLandingHit = { dmg: dmg, speed: speed, gearDown: !!ship.gear, t: t };
      if (ship.hullHp <= 0) { ship.hullHp = 0; ship.crashed = true; ship.landedAt = null; }
    }
    return p;
  }

  /* GEAR ABORTS THE LAUNCH (Astra, 2026-12-20: "requesting to be taken to
   * the launch bay also grants launch clearance, and allows for using the
   * landing gear to abort the launch"). Shift+G is the abort because the
   * gear is the one control that means "stay down": in flight it is how you
   * ask to be caught, and on the way out of a ground port it asks the car
   * to take you back in.
   *
   * Three places it can be asked, one answer each:
   *   - ON THE CAR, riding out (the exit transfer, `arrival.reverse` at a
   *     surface port): the same rail turns round where she is. A forward
   *     arrival is posed at `el - lead` and the reverse one at `dur - el`,
   *     so starting the forward ride `dur - el` seconds in the past puts
   *     her on the exact pose she already holds; nothing jumps.
   *   - IN THE PAD HOLD (the car's last metres) or STANDING ON THE PAD the
   *     transfer set her down on: the arrival runs from its start, the same
   *     pull-in a landing gets, down the lift to the berth she left.
   * Only at a ground port she has just left by its car (`departed`), not a
   * sea platform (its own dome-and-hold) and not an orbital berth, so this
   * is never a way into a port you never had a berth at. Returns the port,
   * or null with nothing changed. The caller settles the permissions. */
  function abortTransfer(ship, sys, t) {
    if (!ship || ship.docked || ship.crashed) return null;
    var a = ship.arrival;
    if (a && a.reverse) {
      var pr = sys.byId[a.port];
      if (!pr || !pr.surface || pr.seaPlatform) return null;
      var el = Math.max(0, Math.min(a.dur, t - a.at));
      ship.arrival = { port: pr.id, berth: a.berth, at: t - (a.dur - el), lead: 0,
                       entry: null, dur: a.dur };
      ship.thrust = V.zero(); ship.throttle = 0;
      ship.departed = null;
      return pr;
    }
    if (a) return null;
    var pid = ship.padHold ? ship.padHold.port
            : (ship.landed && ship.landedAt && ship.landedAt.pad) ? ship.landedAt.pad : null;
    var d = ship.departed;
    if (!pid || !d || d.port !== pid) return null;
    var p = sys.byId[pid];
    if (!p || !p.surface || p.seaPlatform || !arrivalPath(p, 0)) return null;
    /* Off the pad and back on the rail. beginArrival reads `pos`/`fwd`
     * for its pull-in, so the landed state is let go of first; if the rail
     * cannot be posed this instant, she is put back exactly as she was. */
    var keep = { padHold: ship.padHold, landed: ship.landed, landedOn: ship.landedOn,
                 landedAt: ship.landedAt, settled: ship.settled, departed: ship.departed };
    ship.padHold = null; ship.landed = false; ship.landedOn = null; ship.landedAt = null;
    ship.settled = false; ship.departed = null;
    if (!beginArrival(ship, p, sys, t)) {
      for (var k in keep) ship[k] = keep[k];
      return null;
    }
    ship.drive = 'cold'; ship.spool = 0;
    return p;
  }

  /* km/s up, handed to a hull the exit-pad transfer has just released: a
   * gentle climb, so a pilot who does nothing drifts up and clear of the
   * pad rather than settling straight back onto it. */
  var EXIT_PAD_CLIMB = 0.004;

  function undockShip(ship, sys, t, sepSpeed, opts) {
    var target = sys.byId[ship.docked];
    var ts = bodyState(target, sys, t);
    var away;

    /* LEAVING SPENDS THE DOCKING CLEARANCE, and this line is the one that
     * makes berthCapture's premise true instead of merely intended.
     *
     * That catch refuses to close the clamps on a ship holding no
     * clearance, and its note says a ship which has just launched holds
     * none because arriving spent it. Arriving usually does — but not on
     * the first frame of a new career, which grants the flag and parks the
     * hull on top of it, and not on a save restored while docked, which
     * deliberately suppresses the arrival so that loading a game is not an
     * offence. Either way the flag outlives the visit, and then U releases
     * the clamps and the very next frame closes them again: Astra, one
     * minute after the near-plane fix, "Can't undock, it re-docks me
     * immediately."
     *
     * Spending it HERE cannot be got round, because there is exactly one
     * way out of a berth and this is it. It is also the honest reading of
     * the permission: you were cleared to come in, you came in, you have
     * now left. Getting back in is the two ways it always was — close on
     * the port again and be hailed, or ask on F4. */
    if (ship.cleared && target) delete ship.cleared[target.id];

    /* AND THE DOORS HAVE TO KNOW YOU ARE LEAVING.
     *
     * Spending the clearance on the way out closes the recapture, and on
     * its own it also closes the OUTER DOORS on the ship it just let go:
     * stationDoorState ran them off `cleared`, which is a fact about
     * arriving. A ship that undocked then flew the length of its own
     * throat and stopped dead against a shut door -- measured at 30 m/s,
     * thirty-five seconds out, parked at 6.758 km inside a 6.97 km hull.
     * The two bugs had been hiding each other: the stale flag that
     * re-docked her was also what held the doors open.
     *
     * A berth's outer doors answer to a ship with business at that berth,
     * and that is arriving OR leaving. `departed` is the second half, and
     * it expires by GEOMETRY rather than by a timer or a tidy-up pass:
     * stationDoorState only honours it while the hull is still inside the
     * hull, so the doors shut behind you the moment you are out, and a
     * flag nobody clears cannot go stale. */
    if (target && !target.surface) {
      ship.departed = { port: target.id,
                        berth: (ship.dockOffset && typeof ship.dockOffset.berth === 'number')
                                 ? ship.dockOffset.berth : 0 };
    }

    /* OUT THROUGH THE HEAVY BAY, for a small bay reached through one
     * (2026-09-24): no push, which would drive the hull through the plating
     * its own bay is walled in by. The rail runs the way in backwards and
     * hands the ship over at the heavy bay's hold (stepArrival, reverse). */
    var GenR = global.Gen;
    var bR = (ship.dockOffset && typeof ship.dockOffset.berth === 'number') ? ship.dockOffset.berth : 0;
    var rtR = (!target.surface && GenR && GenR.berthRoute) ? GenR.berthRoute(target, bR) : null;
    if (rtR && arrivalPath(target, bR)) {
      ship.docked = null;
      ship.dockOffset = null;
      ship.departed = { port: target.id, berth: rtR.entry };
      ship.arrival = { port: target.id, berth: bR, at: t, lead: 0, reverse: true,
                       entry: rtR.entry, dur: arrivalTotal(target, bR),
                       toPad: !!(opts && opts.transfer) };
      ship.thrust = V.zero();
      ship.throttle = 0;
      return target;
    }

    /* THE TRANSFER TO THE EXIT PAD (Astra, 24-09: "a 'request transfer to
     * exit pad' which takes you back the way you came in"). The arrival
     * rail, run backwards: off the stand, back along the traverser, up the
     * cargo lift and out through the doors to the hold off the entrance,
     * where stepArrival hands the ship over pointed at the sky. Asked for
     * explicitly (opts.transfer) so a caller that wants the old instant
     * launch — a test, a save restore — still gets it. */
    /* OFF A SEA PLATFORM, ALWAYS BY THE RAIL (2026-11-02): sat on the
     * stand while the dome opens over you, lifted up through its crown and
     * handed over held above it - the arrival backwards. There is no
     * instant way out, because there is no instant way through a shut
     * dome. */
    /* OUT OF A HIGH WALL DOOR THE WAY SHE CAME IN (2026-11-04): up off the
     * hall floor, level out through the doorway, and away. The push below
     * runs along the bay's normal from where she stands, which from a stand
     * on the floor inside is through the wall under the sill. */
    /* AND TO THE PAD FROM A BERTH WITH ITS OWN DOOR AND NOTHING BETWEEN
     * (2026-12-20): most berths, and every one at the home station. Asked
     * for a transfer they fell through to the push below, which lets go at
     * once, 3 m/s at doors the airlock has not yet begun to open. The same
     * short rail now takes her off the stand while the lock cycles and
     * lets go when the outer doors are back (stepArrival's `toPad`). A
     * plain undock from such a berth is the push it always was. */
    var pathO = (!target.surface && !target.seaPlatform) ? arrivalPath(target, bR) : null;
    /* So does one stood to one side of a heavy bay (layBy): straight out from
     * there is not through the middle of its doors. */
    var asideO = pathO && global.Gen.berthOffset(target, bR).lane;
    if (pathO && (pathO.through || asideO || (opts && opts.transfer)) && pathO.length === ORBITAL_LEGS.length) {
      ship.docked = null;
      ship.dockOffset = null;
      ship.departed = { port: target.id, berth: bR };
      ship.arrival = { port: target.id, berth: bR, at: t, lead: 0, reverse: true,
                       entry: bR, dur: arrivalTotal(target, bR),
                       toPad: !!(opts && opts.transfer) };
      ship.thrust = V.zero();
      ship.throttle = 0;
      return target;
    }
    if (target.seaPlatform && arrivalPath(target, bR)) {
      ship.docked = null;
      ship.dockOffset = null;
      ship.departed = { port: target.id, berth: bR, surface: true };
      ship.arrival = { port: target.id, berth: bR, at: t, lead: 0, reverse: true,
                       entry: null, dur: arrivalTotal(target, bR) };
      ship.thrust = V.zero();
      ship.throttle = 0;
      return target;
    }
    if (target.surface && opts && opts.transfer && arrivalPath(target, bR)) {
      ship.docked = null;
      ship.dockOffset = null;
      ship.departed = { port: target.id, berth: bR, surface: true };
      ship.arrival = { port: target.id, berth: bR, at: t, lead: 0, reverse: true,
                       entry: null, dur: arrivalTotal(target, bR) };
      ship.thrust = V.zero();
      ship.throttle = 0;
      return target;
    }

    if (target.surface) {
      /* Leaving the ground is straight up, and the pad gives you nothing —
       * you climb on the drive alone. This is the moment the whole
       * MAX_SURFACE_G rule exists to protect: if the generator had put a
       * port on a world whose gravity beat the drive, this is where the
       * game would quietly stop. */
      /* THE LAUNCH SCRIPT. A berthed ship is parked in an alcove off the
       * side of the shed, nose pointed at the middle of the floor — it
       * cannot simply climb from where it stands, because what is directly
       * above it is the ceiling. So leaving runs the ship out of the berth
       * and back to the bottom of the shaft first, stands it on its tail,
       * and hands it over pointed at the open sky. That is the whole of
       * "a script to put the ship back at the bottom of the shaft".
       *
       * The doors are already open: main.js will not undock a surface port
       * without launch clearance, and clearance is what opens them. */
      var basis0 = groundBasis(target, sys, t);
      away = basis0 ? basis0.up
                    : V.norm(V.sub(ts.pos, bodyPosition(target.parentBody, sys, t)));
      var Gen0 = global.Gen;
      if (basis0 && Gen0 && Gen0.bayGeometry) {
        var g0 = Gen0.bayGeometry(target);
        var r0 = target.radius || 1;
        /* Her own stand height on top (standLiftKm), as in her berth, so
         * the hand-over is still a step UP from where she stood. */
        ship.pos = V.addScaled(basis0.entrance.pos, basis0.up,
                               (g0.floorZ + g0.lift + g0.standoff * 2) * r0 + standLiftKm(ship, target));
        ship.vel = V.clone(basis0.entrance.vel);
      } else {
        ship.pos = V.addScaled(ship.pos, away, target.radius * 0.5);
      }
      /* And the pad does not take you straight back (see padCapture). */
      ship.departed = { port: target.id,
                        berth: (ship.dockOffset && ship.dockOffset.berth) || 0, surface: true };
      ship.docked = null;
      ship.dockOffset = null;
      ship.vel = V.addScaled(ship.vel, away, sepSpeed || 0.002);
      ship.fwd = V.clone(away);
      ship.right = anyPerpendicular(ship.fwd);
      ship.up = V.cross(ship.right, ship.fwd);
      return target;
    }

    /* OUT OF THE MIDDLE, and it was worth checking rather than assuming.
     *
     * The way out of a throat is the way you came in, which is the berth
     * anchor's own normal -- the axis stationSolidity carved the corridor
     * along and the arrival rail flew down. Radial from the hub is a
     * different vector in principle, so this was rewritten to take the
     * normal and then measured: across the whole library the worst berth
     * normal sits at cos 0.998 of radial, under four degrees. Radial was
     * never what was wrong here, so it stays, and berths.test.js prints
     * that spread every run — the day a re-export puts a berth on the side
     * of a hull rather than the end of a spoke, the number moves and this
     * comment is what says what to do about it. */
    away = V.norm(V.sub(ship.pos, ts.pos));
    /* ...AND THEN A RE-EXPORT DID PUT A BERTH ON THE SIDE OF A HULL, which
     * is the day the note above said would come. The 2026-09-21 cylinder
     * rings its bore with bays that face the AXIS: radial from the hub
     * points straight back into the bay's own wall, and a ship pushed that
     * way parked itself in the plating. So the push is the berth's own
     * normal wherever the model declares one — the way out of the throat,
     * which is what radial always stood in for — and radial only for a
     * station with no modelled berth. */
    var Gen1 = global.Gen;
    var bIdx = (ship.dockOffset && typeof ship.dockOffset.berth === 'number') ? ship.dockOffset.berth : 0;
    var ap1 = (Gen1 && Gen1.berthApertures && target) ? Gen1.berthApertures(target, bIdx) : null;
    var pb1 = ap1 && ap1.normal ? portBasis(target, sys, t) : null;
    if (pb1) {
      var nw = V.addScaled(V.scale(pb1.east, ap1.normal[0]), pb1.north, ap1.normal[1]);
      nw = V.addScaled(nw, pb1.up, ap1.normal[2]);
      if (V.len(nw) > 1e-9) away = V.norm(nw);
    }
    if (V.len(away) < 1e-9) away = V.scale(ship.fwd, -1);
    // ... and if the nose was degenerate too, pick any direction rather
    // than pushing off along a zero vector and going nowhere.
    if (V.len(away) < 1e-9) away = anyPerpendicular(orbitalBasis(ts.pos, ts.vel).radial);
    if (V.len(ship.fwd) < 1e-9) {
      ship.fwd = V.clone(away);
      ship.right = anyPerpendicular(ship.fwd);
      ship.up = V.cross(ship.right, ship.fwd);
    }
    ship.docked = null;
    ship.dockOffset = null;
    ship.vel = V.addScaled(ship.vel, away, sepSpeed || 0.002);
    return target;
  }

  /* Forward trajectory prediction: integrate a throwaway copy of the ship and
   * hand back a polyline. This is the single most important thing on screen —
   * it turns invisible gravity into a shape the player can steer. */
  /* IMPORTANT: the points come back RELATIVE TO A REFERENCE BODY, not in
   * absolute world coordinates. This is not a detail — it is the difference
   * between a usable navigation display and a useless one. A ship in a
   * 10-hour orbit of a planet is, in absolute terms, also being carried
   * 2 million km around the star during those 10 hours, so an absolute
   * trajectory shoots off the screen in a straight smear and tells you
   * nothing. Drawn in the planet's frame, the same data is the clean closed
   * ellipse you actually want to steer. */
  /* ---- prediction as a resumable job ------------------------------------
   * The integration below is the most expensive thing in the game, and it
   * used to happen in one lump inside a single frame: 12-25 ms against a
   * 2.2 ms median, four to twelve times a second, producing a stall you
   * could feel exactly while burning — which is the one time the display is
   * worth having.
   *
   * Nothing here is faster than it was. It is the same arithmetic, split
   * into a job the caller can advance a few milliseconds at a time and
   * collect when it finishes. The cost is unchanged and the frame is no
   * longer where it lands: the path is a few frames old instead of the
   * frame being a few frames long, and a prediction of the next six hours
   * does not care about a hundred milliseconds.
   *
   * predictTrajectory is kept as the synchronous form — begin, run to
   * completion, hand back the result — because the tests and the node
   * planner want an answer now and are not inside a frame. */
  function beginPrediction(ship, sys, t, opts) {
    opts = opts || {};
    var maxPoints = opts.maxPoints || 900;
    var horizon = opts.horizon;         // seconds of look-ahead
    var includeThrust = !!opts.includeThrust;
    var ref = opts.reference || frameBody(ship.pos, sys, t);

    var ghost = makeShip(ship.pos, ship.vel);
    if (includeThrust) ghost.thrust = V.clone(ship.thrust);

    if (!horizon) {
      var oe0 = oscElements(ship, sys, t);
      horizon = (oe0 && oe0.closed && isFinite(oe0.period))
        ? Math.min(oe0.period * 1.05, 3.2e7)
        : 8.64e5;
    }

    return {
      ghost: ghost, ref: ref, maxPoints: maxPoints, horizon: horizon,
      t0: t, tt: t, h: Math.max(horizon / maxPoints, 0.5), i: 0,
      pts: [ V.sub(ghost.pos, bodyPosition(ref, sys, t)) ],
      impact: null, truncated: false, done: false, result: null
    };
  }

  /* Advance a job by at most `budgetMs` of wall clock (0 = run it out).
   * Returns true when the job is finished and job.result is ready. */
  function stepPrediction(job, sys, budgetMs) {
    if (job.done) return true;
    var clock = (budgetMs > 0 && typeof performance !== 'undefined') ? performance : null;
    var startedAt = clock ? clock.now() : 0;

    while (job.i < job.maxPoints) {
      // Refine the step near a body so predictions stay faithful where it
      // matters most — close approaches.
      var sub = Math.min(8, Math.max(1, Math.ceil(job.h / suggestedStep(job.ghost, sys, job.tt))));
      var hs = job.h / sub;
      for (var k = 0; k < sub; k++) { stepShip(job.ghost, sys, job.tt, hs); job.tt += hs; }
      job.pts.push(V.sub(job.ghost.pos, bodyPosition(job.ref, sys, job.tt)));
      job.i++;

      var hit = checkImpact(job.ghost, sys, job.tt);
      if (hit) {
        job.impact = {
          body: hit,
          rel: V.sub(job.ghost.pos, bodyPosition(job.ref, sys, job.tt)),
          t: job.tt, speed: job.ghost.impactSpeed
        };
        break;
      }
      /* Checked every 16 points, because performance.now() is not free and
       * the whole point of this is to stop paying for things per point. */
      if (clock && (job.i & 15) === 0 && clock.now() - startedAt > budgetMs) return false;
    }

    finishPrediction(job);
    return true;
  }

  function finishPrediction(job) {
    job.done = true;
    job.result = {
      points: job.pts, impact: job.impact, reference: job.ref,
      horizon: job.horizon, endTime: job.tt, truncated: job.truncated,
      startedAt: job.t0
    };
    return job.result;
  }

  function predictTrajectory(ship, sys, t, opts) {
    opts = opts || {};
    var maxPoints = opts.maxPoints || 900;
    var horizon = opts.horizon;         // seconds of look-ahead
    var includeThrust = !!opts.includeThrust;
    var ref = opts.reference || frameBody(ship.pos, sys, t);

    /* An optional wall-clock ceiling, in milliseconds. This is a SAFETY NET,
     * not the main cost control — the caller is expected to size maxPoints so
     * the whole path fits its budget, because a path cut short mid-flight is
     * a worse display than a complete one drawn coarsely. This exists so that
     * a pathological case (a near-parabolic orbit whose period explodes, a
     * hundred-body system) can never blow a single frame outright.
     * Checked every 32 points, because performance.now() is not free. */
    var budgetMs = opts.budgetMs || 0;
    var job = beginPrediction(ship, sys, t, {
      maxPoints: maxPoints, horizon: horizon,
      includeThrust: includeThrust, reference: ref
    });

    /* The budget keeps its old meaning here: a safety net that truncates
     * rather than a scheduler. Callers that want the work spread out use
     * beginPrediction/stepPrediction directly. */
    if (!stepPrediction(job, sys, budgetMs)) {
      job.truncated = true;
      finishPrediction(job);
    }
    return job.result;
  }

  /* The closed-form alternative to integrating, and the reason the predicted
   * path is affordable at all.
   *
   * predictTrajectory's cost is driven by the HORIZON, not by the point
   * count: drawing a full closed loop means integrating one whole orbital
   * period, and a 60-day period is 60 days of n-body stepping — measured at
   * 20-90 ms on the target laptop, four times a second. No amount of
   * budgeting or resolution-tuning fixes that, because the work is
   * proportional to the time span being covered.
   *
   * But a stable orbit does not need integrating. It is an ellipse, and the
   * game already propagates bodies and jettisoned canisters on exactly this
   * closed form — this is the same rails-versus-integration split applied to
   * the one thing that had been left out of it. Pure trigonometry, no
   * stepping, and the whole loop for well under a millisecond.
   *
   * The honest caveat: this is the OSCULATING two-body ellipse, so it
   * ignores perturbation from everything except the dominant body. Where
   * that matters — under thrust, or on a path heading for a surface — the
   * caller integrates instead, which is what predictTrajectory is for. */
  function ellipsePath(ship, sys, t, segments, reference) {
    var dom = reference || frameBody(ship.pos, sys, t);
    if (!dom || !(dom.mu > 0)) return null;
    var rel = V.sub(ship.pos, bodyPosition(dom, sys, t));
    var vrel = V.sub(ship.vel, bodyVelocity(dom, sys, t));
    var el = K.elementsFromState(rel, vrel, dom.mu);
    if (!el.closed || !isFinite(el.period)) return null;
    var halves = K.samplePathSplit(el, segments || 240, rel);
    return {
      points: K.samplePath(el, segments || 240),
      /* The same loop in two halves at the ship, for drawing: what you are
       * about to fly, solid, and what you have just flown, dotted. */
      ahead: halves.ahead,
      behind: halves.behind,
      impact: null,
      reference: dom,
      horizon: el.period,
      endTime: t + el.period,
      truncated: false,
      kepler: true          // callers can tell an ellipse from an integration
    };
  }

  /* The ship's current osculating orbit about its dominant body — the
   * ellipse it would follow from here if everything else vanished. */
  function oscElements(ship, sys, t) {
    var dom = frameBody(ship.pos, sys, t);
    if (!dom) return null;
    var rel = V.sub(ship.pos, bodyPosition(dom, sys, t));
    var vrel = V.sub(ship.vel, bodyVelocity(dom, sys, t));
    var oe = K.elementsFromState(rel, vrel, dom.mu);
    oe.body = dom;
    oe.altitude = V.len(rel) - dom.radius;
    oe.apoAlt = oe.closed ? oe.apoapsis - dom.radius : Infinity;
    oe.periAlt = oe.periapsis - dom.radius;
    oe.relSpeed = V.len(vrel);
    return oe;
  }

  /* ---- WHAT THE HUD'S SPEED IS MEASURED AGAINST (2026-11-02) -------------
   * Coming down slowly onto a sea platform the STATUS band read 178 m/s:
   * the speed was against the world's CENTRE, so a hull held still over a
   * pad was "doing" the world's own spin at that latitude - the same cause
   * as the contrail that streamed off a berthed ship (main.js
   * airTrailStrength). Near a world, a pilot wants the speed against what
   * they are about to touch.
   *
   * surfaceVelocity: the velocity of the ground (or the air turning with
   * it) under `pos` - the body's own velocity plus omega x r, with omega
   * built exactly as surfaceOffset builds it (the same period, tilt and
   * az; the same default day for a world with no rotation given), so a
   * point fixed to a port's ground has exactly the port's velocity.
   *
   * It was DISPLAY ONLY when it was written (2026-11-02) - and that was the
   * bug, found the next day: the HUD read against the turning ground while
   * everything that FLIES the ship still measured against the centre. A
   * ship at rest on a fast equator was a crash at the ground's own speed,
   * one arriving at that speed against the ground set down clean, a landed
   * ship's nose turned once a day against the dirt under her, and the air
   * stood still while the ground went round under it. Now the open-ground
   * landing check (checkImpact), the drag and heat (airVelocity, the same
   * omega), the vector assist's hover and the lift-off off open ground all
   * measure against this. The flight assist's lock and the autodock already
   * measured against the port, whose velocity carries the spin. */
  function surfaceVelocity(body, pos, sys, t) {
    var st = bodyState(body, sys, t);
    return V.add(st.vel, V.cross(spinOmega(body), V.sub(pos, st.pos)));
  }

  /* How near is near. Inside a world's air, always: there the speed that
   * matters is through the air (and every atmosphere top measured over 60
   * kawartha systems is 72-286 km up, well clear of any orbit you would
   * rather read as an orbit). On an airless world, below SURFACE_SPEED_KM:
   * the approach to a pad. Above that, the orbit - the number the ORBIT
   * page and the map are about. Measured the same 60 systems: the 282
   * airless worlds with a port turn their equators at 0 to 476 m/s
   * (median 23), the 151 with air at up to 1,815 m/s (median 93) - near
   * the ground the difference is real. 30 km is a pad approach; it is not
   * an orbit anyone flies on purpose over the smallest of them (81 km). */
  var SURFACE_SPEED_KM = 30;
  /* { kms, frame: 'air' | 'ground' | 'orbit', body, ref } - `ref` the
   * velocity it is against. `body` optional: the HUD's own reference body
   * (the ladder's); otherwise the dominant one. `orbital` forces the
   * orbital frame (the map). */
  function hudSpeed(ship, sys, t, body, orbital) {
    var dom = body || frameBody(ship.pos, sys, t);
    if (!dom) return null;
    var st = bodyState(dom, sys, t);
    var alt = V.dist(ship.pos, st.pos) - (dom.radius || 0);
    var world = dom.kind === 'planet' || dom.kind === 'moon';
    var air = world && !!dom.atmosphere && alt < dom.atmosphere.top;
    var near = world && (air || alt < SURFACE_SPEED_KM);
    if (orbital || !near) return { kms: V.len(V.sub(ship.vel, st.vel)), frame: 'orbit', body: dom, ref: st.vel };
    var ref = surfaceVelocity(dom, ship.pos, sys, t);
    return { kms: V.len(V.sub(ship.vel, ref)), frame: air ? 'air' : 'ground', body: dom, ref: ref };
  }

  /* Put a ship into a clean circular orbit at a given altitude above a body —
   * used to place the player at the start, and handy for testing. */
  function circularOrbit(body, sys, t, altitude, inclination, phase) {
    var r = body.radius + altitude;
    var speed = Math.sqrt(body.mu / r);
    inclination = inclination || 0;
    phase = phase || 0;
    var pos = K.perifocalToWorld(r * Math.cos(phase), r * Math.sin(phase), inclination, 0, 0);
    var vel = K.perifocalToWorld(-speed * Math.sin(phase), speed * Math.cos(phase), inclination, 0, 0);
    var bs = bodyState(body, sys, t);
    var ship = makeShip(V.add(bs.pos, pos), V.add(bs.vel, vel));

    /* makeShip's own default faces absolute velocity, which is dominated by
     * whatever body WE orbit is itself orbiting (a planet's ~50 km/s around
     * its star dwarfs the few km/s the ship actually has relative to that
     * planet). "Face prograde" only means something sensible measured
     * relative to the body you are spawning above, so re-face the ship
     * along the RELATIVE velocity we just computed — the same frame the
     * prograde arrow and the flight-path marker already use. */
    ship.fwd = V.norm(vel);

    /* ... and roll level while we are at it. anyPerpendicular() picks an
     * arbitrary vector at right angles to the nose, which is fine for a
     * basis and terrible for a first impression: it spawned the player at
     * ninety degrees of bank, so the attitude ladder came up as a set of
     * vertical stripes and the game looked broken before you touched
     * anything. It was not — the maths was right and the ship really was
     * on its side.
     *
     * Building right from fwd x radialOut makes up come out exactly along
     * the local vertical (the two are perpendicular on a circular orbit),
     * so the ladder reads zero roll on spawn, which is what a ship parked
     * in orbit ought to look like. */
    var radialOut = V.norm(pos);
    ship.right = V.cross(ship.fwd, radialOut);
    ship.right = V.len(ship.right) > 1e-9 ? V.norm(ship.right) : anyPerpendicular(ship.fwd);
    ship.up = V.cross(ship.right, ship.fwd);
    return ship;
  }

  /* A circular orbit over the POLES, pole measured against the body's own
   * spin axis (spinPole) rather than the world z that circularOrbit's
   * inclination is taken from — a world tilted 25° has its poles 25° off
   * that axis, and a "polar" orbit built from z would sweep a band and miss
   * both caps. Added for the showcase start (2026-12-12): it opens already
   * on the survey orbit polarPlan would have flown you onto. `phase` is
   * where round the equator the orbit's plane lies. */
  function polarOrbit(body, sys, t, altitude, phase) {
    var pole = spinPole(body);
    var e1 = anyPerpendicular(pole);
    var e2 = V.cross(pole, e1);
    var c = Math.cos(phase || 0), s = Math.sin(phase || 0);
    var out = V.add(V.scale(e1, c), V.scale(e2, s));           // on the equator
    var r = body.radius + altitude, speed = Math.sqrt(body.mu / r);
    var bs = bodyState(body, sys, t);
    var ship = makeShip(V.add(bs.pos, V.scale(out, r)), V.add(bs.vel, V.scale(pole, speed)));
    /* Nose along the RELATIVE velocity and level, as circularOrbit does,
     * for the same reasons it gives there. */
    ship.fwd = V.clone(pole);
    ship.right = V.norm(V.cross(ship.fwd, out));
    ship.up = V.cross(ship.right, ship.fwd);
    return ship;
  }

  /* ---- manoeuvre nodes ---------------------------------------------------
   * A node is a planned burn: a delta-v vector, expressed in the orbital
   * frame, at a specific moment in the future. Everything else here is
   * derived from those four numbers.
   *
   * THE BURN IS PLANNED IMPULSIVELY AND FLOWN FINITELY, and the split is
   * deliberate. Planning impulsively is what makes the node cheap enough to
   * re-evaluate while the player drags it around — one coast to the node,
   * one vector addition, one call to elementsFromState, and the resulting
   * orbit is exact rather than sampled. Flying it finitely is what stops it
   * being a cheat: a burn takes real minutes, spends real reaction mass at
   * the rocket equation's rate, and the ship moves while it happens. The
   * cost of the difference is handed to the player rather than hidden —
   * `burn.duration` and the T-minus-half-duration ignition lead are on the
   * instrument, so a burn long enough for the impulsive plan to be a poor
   * approximation is visibly a burn long enough for that to be true.
   *
   * The dv components are in the SAME frame the manual thrust keys use
   * (main.js orbitalFrame): prograde along relative velocity, radial out
   * along the position vector, normal along r x v. That is not a
   * convenience — it means "3 m/s prograde" on the node and "hold W" are
   * the same axis, so a plan can be flown by hand without a mental
   * transform. */

  /* The orbital basis at an ARBITRARY state, not just the ship's current
   * one. A node's frame has to be evaluated where and WHEN the node is, not
   * where the ship is now: prograde at apoapsis points somewhere quite
   * different from prograde at periapsis, and a node whose axes were baked
   * from the current frame would silently change meaning as the ship coasted
   * toward it. */
  /* NAME COLLISION, fixed here: this used to be called orbitalBasis, which
   * is also the name of the two-argument helper the docking code has used
   * since docking existed (see above, ~line 1150). Two function
   * declarations with the same name in one scope means the later one wins
   * silently, so every dockShip/updateDockedShip call was landing in this
   * function with sys and t undefined — docking threw the moment anything
   * touched a clamp. Renamed rather than merged because the two genuinely
   * answer different questions: that one takes a state already relative to
   * its primary, this one works out which primary applies. */
  function orbitalBasisAt(pos, vel, sys, t) {
    var dom = frameBody(pos, sys, t);
    var bs = bodyState(dom, sys, t);
    var rel = V.sub(pos, bs.pos);
    var vrel = V.sub(vel, bs.vel);
    var prograde = V.len(vrel) > 1e-12 ? V.norm(vrel) : { x: 1, y: 0, z: 0 };
    var radial = V.len(rel) > 1e-12 ? V.norm(rel) : { x: 0, y: 0, z: 1 };
    var normal = V.cross(rel, vrel);
    normal = V.len(normal) > 1e-12 ? V.norm(normal) : { x: 0, y: 0, z: 1 };
    return {
      body: dom, bodyState: bs, rel: rel, vrel: vrel,
      prograde: prograde, radial: radial, normal: normal
    };
  }

  function makeNode(tAt, dv) {
    dv = dv || {};
    return {
      t: tAt,
      dv: { pro: dv.pro || 0, nor: dv.nor || 0, rad: dv.rad || 0 }
    };
  }

  function nodeMagnitude(node) {
    var d = node.dv;
    return Math.sqrt(d.pro * d.pro + d.nor * d.nor + d.rad * d.rad);
  }

  /* Coast a throwaway copy forward to an absolute time, optionally recording
   * the path. Unpowered by construction — a node is planned against the
   * orbit you are ON, so a thruster the player happens to be holding down
   * must not leak into the plan. */
  function coastTo(ship, sys, tTarget, t, opts) {
    opts = opts || {};
    var maxSteps = opts.maxSteps || 4000;
    var ghost = makeShip(ship.pos, ship.vel);
    ghost.thrust = V.zero();
    var ref = opts.reference || null;
    var pts = opts.samples ? [] : null;
    var every = 1, steps = 0, tt = t;
    var remaining = tTarget - t;

    if (pts) pts.push(ref ? V.sub(ghost.pos, bodyPosition(ref, sys, tt)) : V.clone(ghost.pos));
    if (remaining <= 0) {
      return { pos: V.clone(ship.pos), vel: V.clone(ship.vel), t: t,
               steps: 0, truncated: false, points: pts };
    }
    /* Sample thinning: a node a full period out is ~900 integration steps,
     * and a polyline does not need 900 vertices to read as a curve. */
    if (pts && opts.samples) {
      var est = Math.max(1, Math.ceil(remaining / Math.max(suggestedStep(ghost, sys, tt), 1e-6)));
      every = Math.max(1, Math.ceil(est / opts.samples));
    }
    while (remaining > 1e-9 && steps < maxSteps) {
      var h = Math.min(suggestedStep(ghost, sys, tt), remaining);
      stepShip(ghost, sys, tt, h);
      tt += h; remaining -= h; steps++;
      if (pts && (steps % every === 0)) {
        pts.push(ref ? V.sub(ghost.pos, bodyPosition(ref, sys, tt)) : V.clone(ghost.pos));
      }
    }
    if (pts) pts.push(ref ? V.sub(ghost.pos, bodyPosition(ref, sys, tt)) : V.clone(ghost.pos));
    return {
      pos: ghost.pos, vel: ghost.vel, t: tt, steps: steps,
      truncated: remaining > 1e-6, points: pts
    };
  }

  /* What a delta-v of this size actually costs this ship, right now.
   * Tsiolkovsky for the propellant, mass flow for the clock. Both depend on
   * current mass, so a laden ship is quoted a longer burn for the same plan
   * — which is the mass model doing its job, not a penalty bolted on. */
  function nodeBurn(ship, dv) {
    var m0 = shipMass(ship);
    var ve = exhaustVelocity(ship);
    var mdot = ship.thrustKN / ((ship.thrusterIsp || ship.isp) * G0 * 1000);  // t/s
    if (!(dv > 0)) {
      return { dv: 0, fuel: 0, duration: 0, lead: 0, feasible: true, massAfter: m0 };
    }
    var mf = m0 * Math.exp(-dv / ve);
    var fuel = m0 - mf;
    var duration = mdot > 0 ? fuel / mdot : Infinity;
    return {
      dv: dv, fuel: fuel, duration: duration,
      /* Ignition lead. A finite burn centred on the node's instant is the
       * standard approximation to the impulse the plan assumed — half the
       * delta-v goes in early, half late, and the errors largely cancel.
       * Starting AT the node instead puts the entire burn late. */
      lead: duration / 2,
      feasible: fuel <= (ship.thrusterFuel || 0) + 1e-12,
      massAfter: mf
    };
  }

  /* Everything the instruments and the renderer need about a node, in one
   * object: where the ship will be, what the burn does to the orbit, what it
   * costs, and when to light the engine. */
  function nodePlan(ship, sys, t, node, opts) {
    opts = opts || {};
    if (!node) return null;
    var arrive = coastTo(ship, sys, node.t, t, {
      maxSteps: opts.maxSteps || 4000,
      samples: opts.samples || 0,
      reference: opts.reference || null
    });
    var basis = orbitalBasisAt(arrive.pos, arrive.vel, sys, arrive.t);

    var dvVec = V.zero();
    dvVec = V.addScaled(dvVec, basis.prograde, node.dv.pro);
    dvVec = V.addScaled(dvVec, basis.normal, node.dv.nor);
    dvVec = V.addScaled(dvVec, basis.radial, node.dv.rad);
    var magnitude = V.len(dvVec);
    var postVel = V.add(arrive.vel, dvVec);

    var mu = basis.body.mu;
    var before = K.elementsFromState(basis.rel, basis.vrel, mu);
    var after = K.elementsFromState(basis.rel, V.sub(postVel, basis.bodyState.vel), mu);
    before.periAlt = before.periapsis - basis.body.radius;
    before.apoAlt = before.closed ? before.apoapsis - basis.body.radius : Infinity;
    after.periAlt = after.periapsis - basis.body.radius;
    after.apoAlt = after.closed ? after.apoapsis - basis.body.radius : Infinity;

    var burn = nodeBurn(ship, magnitude);
    return {
      node: node,
      pos: arrive.pos, vel: arrive.vel, postVel: postVel,
      dvVec: dvVec, magnitude: magnitude,
      basis: basis, body: basis.body,
      /* The frame the path points are expressed in. The caller has to know
       * it to anchor them, exactly as it does for a live prediction. */
      reference: opts.reference || basis.body,
      before: before, after: after,
      burn: burn,
      eta: node.t - t,
      ignition: node.t - burn.lead,
      countdown: (node.t - burn.lead) - t,
      path: arrive.points,
      truncated: arrive.truncated
    };
  }

  /* The orbit the burn puts you on, as a polyline — the same forward
   * integration the live prediction uses, started from the post-burn state.
   * Integrated rather than drawn as a conic on purpose: the conic is only
   * the osculating approximation, and the whole reason this game integrates
   * the ship at all is that the approximation is where transfers go wrong. */
  /* ---- ONE LAP SOLID, ONE DOTTED, THEN CUT (2026-12-12) ------------------
   * Astra's playtest: a low orbit integrated over the six-hour horizon
   * (or the after-node path) wraps three to nine times and draws as a
   * noisy bundle of rings, every lap a little off the last. The whole
   * horizon is still COMPUTED - an impact or an atmosphere entry four laps
   * out must still be found and marked - but only two laps are DRAWN:
   * the first revolution about the reference body, and the second, which
   * the caller dots.
   *
   * A lap is counted by the angle swept about the reference body (the
   * points are relative to it), not by time or by point count: steps are
   * adaptive and an eccentric orbit spends most of its time at apoapsis.
   * The angle between successive radius vectors is unsigned, so a path
   * that falls straight in (no sweep) is all lap one, which is right.
   * The boundary point goes into both laps so the two lines meet.
   * Returns { first, second, laps } - laps is the swept angle / 2 pi. */
  function splitLaps(pts) {
    var first = [], second = [], swept = 0, TAU = 2 * Math.PI;
    if (!pts || !pts.length) return { first: first, second: second, laps: 0 };
    /* The cut is put exactly at the full turn, between the two samples
     * either side of it: a coarse step at apoapsis would otherwise end a
     * lap ten degrees long or short. */
    function at(a, b, f) {
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f };
    }
    first.push(pts[0]);
    for (var i = 1; i < pts.length; i++) {
      var a = pts[i - 1], b = pts[i];
      var cx = a.y * b.z - a.z * b.y, cy = a.z * b.x - a.x * b.z, cz = a.x * b.y - a.y * b.x;
      var d = a.x * b.x + a.y * b.y + a.z * b.z;
      var before = swept, dA = Math.atan2(Math.sqrt(cx * cx + cy * cy + cz * cz), d);
      swept += dA;
      if (before < TAU && swept >= TAU) {
        var cut = swept === TAU ? b : at(a, b, (TAU - before) / dA);
        first.push(cut); second.push(cut);
        if (cut !== b) { if (swept >= 2 * TAU) { second.push(at(a, b, (2 * TAU - before) / dA)); swept = 2 * TAU; break; } second.push(b); }
      } else if (before < TAU) {
        first.push(b);
      } else if (swept >= 2 * TAU) {
        second.push(swept === 2 * TAU ? b : at(a, b, (2 * TAU - before) / dA));
        swept = 2 * TAU;
        break;
      } else {
        second.push(b);
      }
    }
    return { first: first, second: second, laps: swept / TAU };
  }

  function predictAfterNode(plan, sys, opts) {
    opts = opts || {};
    if (!plan) return null;
    var ghost = makeShip(plan.pos, plan.postVel);
    return predictTrajectory(ghost, sys, plan.node.t, {
      maxPoints: opts.maxPoints || 420,
      horizon: opts.horizon,
      reference: opts.reference || plan.body,
      includeThrust: false
    });
  }

  /* Time to the next periapsis and apoapsis on the current osculating orbit.
   * This is what makes a node placeable rather than merely draggable: almost
   * every burn worth planning happens at an apsis, and hunting for one by
   * nudging a time cursor is miserable. Returns null on an open orbit (a
   * hyperbola has a periapsis but may already be past it) or a circle (where
   * no apsis is defined and snapping would be meaningless). */
  function apsisTimes(ship, sys, t) {
    var dom = frameBody(ship.pos, sys, t);
    if (!dom || !(dom.mu > 0)) return null;
    var bs = bodyState(dom, sys, t);
    var rel = V.sub(ship.pos, bs.pos);
    var vrel = V.sub(ship.vel, bs.vel);
    var oe = K.elementsFromState(rel, vrel, dom.mu);
    if (!oe.closed || !isFinite(oe.period)) return null;

    var r = V.len(rel);
    var mu = dom.mu;
    var v2 = V.dot(vrel, vrel);
    var eVec = V.sub(V.scale(rel, (v2 - mu / r) / mu),
                     V.scale(vrel, V.dot(rel, vrel) / mu));
    var e = V.len(eVec);
    if (e < 1e-6) return { body: dom, period: oe.period, circular: true, e: e,
                           toPeriapsis: 0, toApoapsis: oe.period / 2 };

    // True anomaly, then eccentric, then mean — the standard chain.
    var cosNu = V.dot(eVec, rel) / (e * r);
    var nu = Math.acos(Math.max(-1, Math.min(1, cosNu)));
    if (V.dot(rel, vrel) < 0) nu = K.TAU - nu;
    var E = 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(nu / 2),
                           Math.sqrt(1 + e) * Math.cos(nu / 2));
    var M = K.wrapAngle(E - e * Math.sin(E));
    var n = K.TAU / oe.period;
    return {
      body: dom, period: oe.period, circular: false, e: e,
      toPeriapsis: (K.TAU - M) / n,
      toApoapsis: K.wrapAngle(Math.PI - M) / n
    };
  }

  /* ---- A POLAR SURVEY ORBIT, PLANNED FOR YOU (2026-10-25) ---------------
   *
   * Astra: "we need easier controls to put the ship into a polar orbit for
   * mapping mineral deposits." A survey maps a band from an equatorial
   * orbit and the whole world from a polar one, and getting from the first
   * to the second by nudging node handles is a chore nobody needs to do by
   * hand twice.
   *
   * So this finds the next moment the ship crosses the world's EQUATOR
   * (its spin equator - the survey's frame, not the system plane), which is
   * the one place a plane change can swing the orbit over the poles, and
   * works out the single burn there that leaves the ship on a CIRCULAR
   * orbit at that height running pole to pole. Of the two ways round, the
   * one nearer the way you are already going (the cheaper burn). Returned
   * as an ordinary node - pro, nor, rad, and a time - so it goes on the
   * planner like any other: you see the orbit it gives, what it costs and
   * whether you can afford it, and fly it with the same key.
   *
   * Found by flying a copy of the ship forward on the real integrator, not
   * off the conic, so the node lands where nodePlan will put the ship.
   * Not every crossing will do: the burn has to have room to start half
   * its length before the node, so a crossing too soon for that is passed
   * over for the next. When there is no plan - no world to orbit, an open
   * orbit, nothing crossing within two orbits - the answer is { why }. */
  function spinPole(body) {
    var rot = body.rotation, tilt = rot ? rot.tilt : 0, az = (rot && rot.az) || 0;
    return { x: Math.sin(tilt) * Math.sin(az), y: -Math.sin(tilt) * Math.cos(az), z: Math.cos(tilt) };
  }
  /* A change of velocity, in the node's own axes. Prograde and radial are
   * not at right angles on an ellipse, so the in-plane part is solved for,
   * not projected. */
  function nodeAxesOf(b, dv) {
    var dvP = V.dot(dv, b.prograde), dvR = V.dot(dv, b.radial), kpr = V.dot(b.prograde, b.radial);
    var den = 1 - kpr * kpr;
    return { pro: den > 1e-9 ? (dvP - kpr * dvR) / den : dvP, nor: V.dot(dv, b.normal),
             rad: den > 1e-9 ? (dvR - kpr * dvP) / den : 0 };
  }
  function polarPlan(ship, sys, t, opts) {
    opts = opts || {};
    var dom = dominantBody(ship.pos, sys, t);
    if (!dom || !(dom.mu > 0) || (dom.kind !== 'planet' && dom.kind !== 'moon')) return { why: 'no world to orbit' };
    var bs0 = bodyState(dom, sys, t);
    var oe = K.elementsFromState(V.sub(ship.pos, bs0.pos), V.sub(ship.vel, bs0.vel), dom.mu);
    if (!oe.closed || !isFinite(oe.period)) return { why: 'not in orbit about ' + dom.name };
    var pole = spinPole(dom);
    var horizon = oe.period * 2.2;
    var minLead = opts.minLead || 20;

    /* The signed height above the equator's plane, along a flown copy. */
    var ghost = makeShip(ship.pos, ship.vel);
    ghost.thrust = V.zero();
    function side(s, tt) { return V.dot(V.sub(s.pos, bodyPosition(dom, sys, tt)), pole); }
    var tt = t, prev = side(ghost, tt), steps = 0, found = [];
    var hl = V.cross(V.sub(ship.pos, bs0.pos), V.sub(ship.vel, bs0.vel));
    var flat = Math.abs(V.dot(V.norm(hl), pole)) > 0.9995;      // already equatorial
    if (flat) {
      /* Every point of an equatorial orbit is on the equator: take the
       * soonest moment the burn has room for, a little way ahead. */
      found.push(null);
    } else {
      while (tt < t + horizon && steps < 20000 && found.length < 4) {
        var h = Math.min(suggestedStep(ghost, sys, tt), oe.period / 180);
        var before = { pos: V.clone(ghost.pos), vel: V.clone(ghost.vel), t: tt };
        stepShip(ghost, sys, tt, h);
        tt += h; steps++;
        var now = side(ghost, tt);
        if ((prev <= 0 && now > 0) || (prev >= 0 && now < 0)) {
          /* Bisect inside the step, re-flying it from its start. */
          var lo = 0, hi = h;
          for (var it = 0; it < 30; it++) {
            var mid = (lo + hi) / 2;
            var g2 = makeShip(before.pos, before.vel); g2.thrust = V.zero();
            stepShip(g2, sys, before.t, mid);
            var sm = side(g2, before.t + mid);
            if ((sm > 0) === (now > 0)) hi = mid; else lo = mid;
          }
          found.push(before.t + (lo + hi) / 2);
        }
        prev = now;
      }
    }
    if (!found.length) return { why: 'no equator crossing within two orbits' };

    for (var k = 0; k < found.length; k++) {
      var tc = found[k];
      if (tc === null) tc = t + Math.max(minLead, oe.period * 0.05);
      var at = nodePlan(ship, sys, t, makeNode(tc, {}), { maxSteps: 20000 });
      if (!at) continue;
      var b = at.basis, rel = b.rel, vrel = b.vrel, r = V.len(rel);
      /* Due north or due south along the ground, at circular speed. */
      var up = V.scale(rel, 1 / r);
      var north = V.sub(pole, V.scale(up, V.dot(pole, up)));
      var nl = V.len(north);
      if (nl < 1e-9) continue;
      north = V.scale(north, 1 / nl);
      var vc = Math.sqrt(dom.mu / r);
      var dir = V.dot(vrel, north) >= 0 ? 1 : -1;
      var want = V.scale(north, vc * dir);
      var dv = V.sub(want, vrel);
      var ax = nodeAxesOf(b, dv);
      var mag = V.len(dv);
      var burn = nodeBurn(ship, mag);
      if (tc - burn.lead - t < minLead) continue;      // no room to start it
      return {
        t: tc, dv: ax, magnitude: mag, burn: burn,
        body: dom, altitude: r - dom.radius, radiusR: r / dom.radius,
        heading: dir > 0 ? 'north' : 'south', period: 2 * Math.PI * Math.sqrt(r * r * r / dom.mu)
      };
    }
    return { why: 'no crossing leaves room to start the burn' };
  }

  /* ---- jettisoned cargo -------------------------------------------------
   * A canister is a ship with no engine: it inherits your state vector at
   * the moment you push it out, and from then on it is on the same physics
   * as everything else. That is the whole model, and it gets three things
   * right for free — dumping cargo in a low orbit means watching it burn in
   * later, dumping it on an escape trajectory means never seeing it again,
   * and anything with a cargo scanner can read the manifest off it.
   *
   * They are integrated only while the player is near enough to see them
   * (WAKE_RANGE, same as an NPC), and they are forgotten after a day of
   * game time, because a system littered with every tonne anyone ever
   * dropped is a memory leak with a story attached. */
  var CANISTER_LIFE = 86400;     // seconds of game time before it is gone
  var CANISTER_TUMBLE = 0.35;    // rad/s, so the scanner return flickers
  var ZERO = { x: 0, y: 0, z: 0 };

  /* Half this ship's length, km: how far from her centre is outside her. */
  function clearOfHull(ship) {
    var R = global.Render;
    return ((R && R.hullLength && ship && ship.hullId) ? (R.hullLength(ship) || 0.025) : 0.025) / 2;
  }
  function dropCanister(sys, ship, cid, tonnes, t) {
    if (!sys.canisters) sys.canisters = [];
    /* Push it gently out of the lock, away from the nose: a canister that
     * shares your velocity exactly is a canister you will re-collide with
     * the moment you decelerate. */
    var away = V.len(ship.fwd) > 1e-9 ? V.norm(ship.fwd) : { x: 1, y: 0, z: 0 };
    var can = {
      kind: 'canister',
      id: 'can' + (sys.canisterSeq = (sys.canisterSeq || 0) + 1),
      name: 'Cargo canister',
      cid: cid,
      tonnes: tonnes,
      /* 50 m behind - or clear of her stern, where she is longer than
       * that (2026-12-12 anchor audit: 50 m aft of a Carrier's centre is
       * 100 m inside her, of a Crawler's 32 m). */
      pos: V.addScaled(ship.pos, away, -Math.max(0.05, clearOfHull(ship) + 0.015)),
      vel: V.addScaled(ship.vel, away, -0.012),     // 12 m/s, a good shove
      born: t,
      expires: t + CANISTER_LIFE,
      spin: CANISTER_TUMBLE,
      radius: 0.004                                  // 4 m, for the scanner
    };
    sys.canisters.push(can);
    return can;
  }

  /* The same rails-versus-integration split everything else in this game
   * uses. Near the player a canister is integrated, because that is the
   * only time the difference between an ellipse and the real n-body path
   * is visible. Far away it is a Kepler orbit about whatever dominates
   * where it is, evaluated in closed form — which costs one Kepler solve
   * and, crucially, is still MOVING. The first version simply stopped
   * integrating out of range, which froze the canister in absolute space
   * while the planet it was orbiting flew off at 42 km/s. */
  function canisterRail(c, sys, t) {
    var dom = frameBody(c.pos, sys, t);
    if (!dom || !(dom.mu > 0)) return null;
    var bs = bodyState(dom, sys, t);
    var el = K.elementsFromState(V.sub(c.pos, bs.pos), V.sub(c.vel, bs.vel), dom.mu);
    // An escaping canister has no ellipse to sit on; it is simply gone.
    if (!el.closed) return null;
    el.m0 = el.m - K.meanMotion(el.a, dom.mu) * t;
    return { parent: dom.id, el: el };
  }

  function canisterAt(c, sys, t) {
    var parent = sys.byId[c.rail.parent];
    var ps = bodyState(parent, sys, t);
    var rel = K.state(c.rail.el, parent.mu, t);
    return { pos: V.add(ps.pos, rel.pos), vel: V.add(ps.vel, rel.vel) };
  }

  function updateCanisters(sys, shipPos, t, dtSim) {
    var list = sys.canisters;
    if (!list || !list.length) return;
    var keep = [];
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (t >= c.expires) continue;

      var near = V.dist(c.pos, shipPos) < WAKE_RANGE;

      /* Wreckage takes the cheap path and takes it first. Out of range it is
       * simply dropped rather than parked on an ellipse — the player asked
       * for despawn-on-leaving-the-area, and the wake radius is already this
       * game's definition of "the area". */
      if (c.kind === 'debris') {
        if (!near) continue;
        if (dtSim > 0) stepDebris(c, sys, t, dtSim);
        keep.push(c);
        continue;
      }

      if (near) {
        // Waking: pick up wherever the rail says it got to.
        if (c.rail) {
          var st = canisterAt(c, sys, t);
          c.pos = st.pos; c.vel = st.vel;
          c.rail = null;
        }
        if (dtSim > 0) {
          /* Sub-stepped the same way the ship is, so a canister dropped in
           * a low orbit does not tunnel through the planet at high warp. */
          var left = dtSim, guard = 0, tt = t;
          c.thrust = ZERO;
          while (left > 1e-9 && guard++ < 64) {
            var h = Math.min(left, suggestedStep(c, sys, tt));
            stepShip(c, sys, tt, h);
            left -= h; tt += h;
          }
          /* It falls like anything else falls. Hitting the ground is the
           * end of it — there is no crater to inspect. */
          if (checkImpact(c, sys, t)) continue;
        }
      } else {
        // Sleeping: freeze the ellipse once, then read it off every frame.
        if (!c.rail) {
          c.rail = canisterRail(c, sys, t);
          if (!c.rail) continue;          // escaping: nobody will see it again
        }
        var s2 = canisterAt(c, sys, t);
        c.pos = s2.pos; c.vel = s2.vel;
      }
      keep.push(c);
    }
    sys.canisters = keep;
  }

  function canistersAll(sys) { return sys.canisters || []; }

  /* ---- wreckage ---------------------------------------------------------
   * What is left of a ship, and the thing the explosion has been standing in
   * for since combat existed. Also, eventually, what comes off a rock under
   * a mining laser — same shards, same physics, same scoop, two sources.
   *
   * IN sys.canisters, NOT BESIDE IT. A shard shares almost everything with a
   * jettisoned crate: it drifts, it expires, it is a scanner return, it can
   * be flown into, and some of it is worth taking aboard. Giving it its own
   * list would mean a second collision test, a second scoop, a second
   * expiry sweep and a second thing to remember on every code path that
   * touches loose objects — four chances to forget one. So it goes in the
   * same array with `kind: 'debris'`, and the handful of places that care
   * branch once.
   *
   * WHAT IT DOES NOT SHARE IS THE PHYSICS, and that is deliberate. A canister
   * lives a DAY of game time and is put on a Kepler rail when it sleeps,
   * because it has to still be there — and still be moving correctly — when
   * you come back for it tomorrow. A shard lives ninety seconds. Solving an
   * ellipse for something that will not exist by the time it completes one
   * degree of it is work done for nobody, and the frame budget on the target
   * machine is not there to spend: the trajectory predictor already costs
   * ~25 ms and the renderer ~3 ms. So debris gets:
   *
   *   - no Kepler rail. Out of range is GONE, not asleep.
   *   - no stepShip, no substepping, no impact test against terrain. One
   *     gravity evaluation and a velocity-Verlet-ish half step.
   *   - ONE dominant body, resolved at spawn and never again. A shard covers
   *     a few kilometres in its whole life, so the body that dominates where
   *     it died still dominates where it dies. This is the single biggest
   *     saving here and it costs nothing in fidelity.
   *
   * MEASURED, because the rule is that anything on the per-frame path gets
   * costed against the budget explicitly rather than asserted to be cheap.
   * A FULL field — 96 shards, the cap — through updateCanisters:
   *
   *     updateCanisters, full field   0.0143 ms/frame
   *     spawnDebris, one whole wreck  0.0168 ms   (once per kill, not per frame)
   *     one Sim.acceleration call     0.0097 ms   <- the unit to compare against
   *
   * So the worst case the cap allows is about one and a half gravity
   * evaluations a frame, against a predictor that costs ~25 ms and a
   * renderer that costs ~3. It is the dominant-body shortcut that buys this:
   * resolving one per shard per frame would have made it 96 of them.
   */
  var DEBRIS_LIFE = 90;          // seconds of game time
  var DEBRIS_MAX = 96;           // shards alive at once, system-wide
  var DEBRIS_SALVAGE_FRAC = 0.3; // share of a wreck's hold that survives it

  /* Wreckage the cap is allowed to throw away. A spent heat sink is on the
   * debris path for its physics but is not litter, so it does not count
   * toward the cap and is never the piece the cap deletes. */
  function isCullable(c) { return c.kind === 'debris' && !c.sink && !c.ore; }

  /* Everything about a wreck is a pure function of the ship that made it, so
   * a replayed kill throws the same pieces the same way. Math.random() here
   * would have been invisible — nobody re-watches an explosion frame by
   * frame — which is exactly the kind of place the doctrine exists to cover.
   *
   * One hash, read in slices, the same way manifestFor does it: one call and
   * one place to look when a shard comes out wrong. */
  function shardHash(id, i) {
    /* Salt FIRST and avalanche after. `wakeHash` learned this the hard way:
     * appending the index to a shared prefix and reading the high bits does
     * not diffuse in FNV-1a, so every arc of a wake came out identical and
     * drew stacked on top of itself. */
    var h = RNG.hashString('shard|' + i + '|' + id);
    h ^= h >>> 13; h = (h * 0x5bd1e995) >>> 0; h ^= h >>> 15;
    return h >>> 0;
  }

  /* Blow a ship apart. `at`/`vel` are where and how fast it was going; the
   * shards inherit that and get a radial kick, because an explosion is a
   * thing that happens to a ship rather than a thing that stops it. */
  function spawnDebris(sys, id, at, vel, size, t, salvage) {
    if (!sys || !at) return [];
    if (!sys.canisters) sys.canisters = [];

    /* Count follows the hull. A shuttle coming apart should not litter the
     * sky the way a bulk freighter does. */
    var scale = Math.max(0.02, size || 0.06);
    var n = Math.max(6, Math.min(16, Math.round(8 + scale * 90)));

    /* Resolved once, for all of them — see the note above. */
    var dom = dominantBody(at, sys, t);
    var domId = dom ? dom.id : null;

    var made = [];
    for (var i = 0; i < n; i++) {
      var h = shardHash(id, i);

      /* A direction off the hash, not off Math.random. Spherical, and taken
       * from two independent slices so the shards do not band. */
      var u = ((h & 1023) / 1023) * 2 - 1;              // cos(polar)
      var az = (((h >>> 10) & 1023) / 1023) * K.TAU;
      var r = Math.sqrt(Math.max(0, 1 - u * u));
      var dir = { x: r * Math.cos(az), y: r * Math.sin(az), z: u };

      /* Kick, in km/s. Scaled to hull size — a big ship holds more energy —
       * and spread over a wide range so the field stretches instead of
       * expanding as a shell, which is what actually reads as an explosion. */
      var kick = (0.004 + ((h >>> 20) & 255) / 255 * 0.026) * (0.6 + scale * 6);

      var c = {
        kind: 'debris',
        id: 'dbr' + (sys.canisterSeq = (sys.canisterSeq || 0) + 1),
        name: 'Wreckage',
        shard: (h >>> 28) & 7,                          // which mesh
        /* Metres, roughly: a plate off a hull, not a whole deck. */
        /* And never more than a quarter of the ship it came off (2026-12-31):
         * a 26 m plate beside the pieces of a 25 m Talon (wreck.js) was
         * wreckage bigger than the wreck. */
        lengthKm: Math.min(0.006 + ((h >>> 5) & 31) / 31 * 0.020, 0.002 + scale * 0.25 * (0.5 + ((h >>> 5) & 31) / 62)),
        tint: null,
        pos: V.addScaled(at, dir, 0.004),
        vel: V.addScaled(vel || ZERO, dir, kick),
        /* Tumble: an axis and a rate. Anything torn off something that just
         * exploded is spinning, and a shard that does not is a floating
         * brick. */
        spinAxis: { x: ((h >>> 3) & 255) / 255 - 0.5,
                    y: ((h >>> 11) & 255) / 255 - 0.5,
                    z: ((h >>> 19) & 255) / 255 - 0.5 },
        spinRate: 0.4 + ((h >>> 26) & 15) / 15 * 2.6,   // rad/s
        phase: (h & 63) / 63 * K.TAU,
        born: t,
        expires: t + DEBRIS_LIFE,
        domId: domId,
        radius: 0.003
      };
      var sl = V.len(c.spinAxis);
      c.spinAxis = sl > 1e-6 ? V.scale(c.spinAxis, 1 / sl) : { x: 0, y: 0, z: 1 };
      sys.canisters.push(c);
      made.push(c);
    }

    /* SOME OF IT IS WORTH TAKING. Salvage rides on the shards rather than on
     * a parallel object, so the scoop, the hold accounting and the scanner
     * all work on it with no new code — a shard with a `cid` is a canister
     * that happens to be shaped like a piece of a ship. */
    if (salvage && salvage.length) {
      var slots = Math.min(made.length, Math.max(2, Math.min(4, salvage.length + 1)));
      var put = 0;
      for (var s = 0; s < salvage.length && put < slots; s++) {
        var amount = (salvage[s].qty || salvage[s].tonnes || 0) * DEBRIS_SALVAGE_FRAC;
        if (!(amount > 0)) continue;
        /* Spread over up to two shards so salvage is a small FIELD to fly
         * through rather than one lucky pixel. */
        var pieces = amount > 6 ? 2 : 1;
        for (var p = 0; p < pieces && put < slots; p++, put++) {
          var sh = made[put];
          sh.cid = salvage[s].cid;
          sh.tonnes = Math.max(0.1, Math.round((amount / pieces) * 10) / 10);
          sh.name = 'Salvage';
          sh.lengthKm = Math.max(sh.lengthKm, 0.014);   // worth spotting
        }
      }
    }

    /* Globally capped, oldest first. An uncapped field is a memory leak that
     * grows with the body count, and the oldest shards are the ones the
     * player has already stopped looking at. Only debris is culled — a
     * jettisoned canister is somebody's cargo and is not litter, and a spent
     * heat sink is a record of where you were, which is exactly the thing
     * the wreck of the ship you just killed must not be allowed to delete. */
    var live = 0, k;
    for (k = 0; k < sys.canisters.length; k++) {
      if (isCullable(sys.canisters[k])) live++;
    }
    while (live > DEBRIS_MAX) {
      for (k = 0; k < sys.canisters.length; k++) {
        if (isCullable(sys.canisters[k])) { sys.canisters.splice(k, 1); break; }
      }
      live--;
    }
    return made;
  }

  /* One shard, one frame. Deliberately not stepShip: see the note above. */
  function stepDebris(c, sys, t, dt) {
    var parent = c.domId && sys.byId ? sys.byId[c.domId] : null;
    if (parent && parent.mu > 0) {
      var bp = bodyPosition(parent, sys, t);
      var dx = bp.x - c.pos.x, dy = bp.y - c.pos.y, dz = bp.z - c.pos.z;
      var d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > 1e-9) {
        var d = Math.sqrt(d2), a = parent.mu / d2 / d;   // mu/d^2, then normalise
        c.vel.x += dx * a * dt;
        c.vel.y += dy * a * dt;
        c.vel.z += dz * a * dt;
      }
    }
    c.pos.x += c.vel.x * dt;
    c.pos.y += c.vel.y * dt;
    c.pos.z += c.vel.z * dt;
  }

  /* ---- the ejected heat sink --------------------------------------------
   * `G.sinkEjections` has been written and never read since heat sinks were
   * built, with a note saying the physical object was the debris system's
   * job. Phase 4 landed; this is that job.
   *
   * IT IS A SHARD, not a fourth kind of loose object. Everything a spent
   * sink needs — drift, expiry, a scanner return, a place in the one array
   * that already holds loose things — a shard already has, and the file's
   * own doctrine is that salvage rides on shards rather than beside them
   * ("a shard with a `cid` is a canister that happens to be shaped like a
   * piece of a ship"). So a shard with `sink` set is a shard that happens
   * to be glowing. Three places branch on it and nothing else changes.
   *
   * WHAT IT DOES NOT SHARE with wreckage is its lifetime and its cull. It
   * lives two and a half minutes rather than ninety seconds, because the
   * point of the thing is that it outlasts the fight that made it; and it
   * is exempt from DEBRIS_MAX, because being deleted by the sixteen shards
   * of the ship you just killed is precisely the case it exists for.
   *
   * THE HEAT IS CLOSED-FORM, not ticked. A half-life read off `born` costs
   * nothing per frame, cannot drift if a frame is long or a step is
   * skipped, and is the same idiom `corruptionShift` already uses. */
  var SINK_LIFE = 150;          // seconds of game time before it is gone
  var SINK_HALFLIFE = 34;       // seconds to shed half of what it carries
  var SINK_SHOVE = 0.025;       // km/s — a launcher throws harder than a hand

  /* What the block is carrying NOW. Anything reading a sink's heat asks
   * this rather than the stored figure, which is what it left with. */
  function sinkHeatAt(c, t) {
    if (!c || !c.sink) return 0;
    var age = Math.max(0, t - (c.born || 0));
    return (c.sinkHeat0 || 0) * Math.pow(0.5, age / SINK_HALFLIFE);
  }

  function spawnSink(sys, ship, heat, t) {
    if (!sys || !ship) return null;
    if (!sys.canisters) sys.canisters = [];

    /* Out of the launcher and clear of the hull, away from the nose. Same
     * reasoning as a jettisoned crate — a block that keeps your exact
     * velocity is a block you will meet again the moment you decelerate —
     * except thrown about twice as hard, because this one was fired rather
     * than pushed. */
    var away = V.len(ship.fwd) > 1e-9 ? V.norm(ship.fwd) : { x: 1, y: 0, z: 0 };
    var dom = dominantBody(ship.pos, sys, t);

    var c = {
      kind: 'debris',
      sink: true,
      id: 'snk' + (sys.canisterSeq = (sys.canisterSeq || 0) + 1),
      name: 'Spent heat sink',
      shard: 0,
      lengthKm: 0.005,                                 // 5 m of ablative block
      sinkHeat0: Math.max(0, heat || 0),
      pos: V.addScaled(ship.pos, away, -0.06),
      vel: V.addScaled(ship.vel, away, -SINK_SHOVE),
      /* It tumbles, but lazily — it was ejected, not blown off. */
      spinAxis: { x: 0.3, y: 0.9, z: 0.2 },
      spinRate: 0.7,
      phase: 0,
      born: t,
      expires: t + SINK_LIFE,
      life: SINK_LIFE,
      domId: dom ? dom.id : null,
      radius: 0.003
    };
    var sl = V.len(c.spinAxis);
    c.spinAxis = sl > 1e-6 ? V.scale(c.spinAxis, 1 / sl) : { x: 0, y: 0, z: 1 };
    sys.canisters.push(c);
    return c;
  }

  function debrisAll(sys) {
    var list = sys.canisters, out = [];
    if (!list) return out;
    for (var i = 0; i < list.length; i++) {
      if (list[i].kind === 'debris') out.push(list[i]);
    }
    return out;
  }

  var Sim = {
    orbitMu: orbitMu,
    bodyState: bodyState,
    bodyPosition: bodyPosition,
    bodyVelocity: bodyVelocity,
    acceleration: acceleration,
    dominantBody: dominantBody, strongestPull: strongestPull, soiRadius: soiRadius,
    frameBody: frameBody, FRAME_BARY: FRAME_BARY,
    lightsAt: lightsAt, starLabel: starLabel, starLuminosity: starLuminosity,
    localVertical: localVertical,
    relativeToShipFrame: relativeToShipFrame,
    attitudeAngles: attitudeAngles,
    bodyPole: bodyPole,
    headingAngles: headingAngles,
    feltAccel: feltAccel, stationWeight: stationWeight,
    DRAG_SCALE: DRAG_SCALE,
    airDensityAt: airDensity,
    G0: G0,
    makeShip: makeShip,
    integrateAttitude: integrateAttitude,
    stepShip: stepShip,
    suggestedStep: suggestedStep,
    advanceShip: advanceShip,
    checkImpact: checkImpact,
    scanForImpact: scanForImpact,
    dockingStatus: dockingStatus,
    dockShip: dockShip,
    rockBody: rockBody, rockGround: rockGround, rockGroundDir: rockGroundDir, rockFace: rockFace, isRock: isRock,
    standFrame: standFrame, PAD_MAX: PAD_MAX,
    padHere: padHere, onPad: onPad, padOffset: padOffset, leavePad: leavePad,
    toggleGravDrive: toggleGravDrive, stepGravDrive: stepGravDrive, hasGravDrive: hasGravDrive,
    GRAV_REACH: GRAV_REACH, GRAV_PULL: GRAV_PULL, GRAV_SETTLE: GRAV_SETTLE, GRAV_BRAKE: GRAV_BRAKE, ROCK_LAND_MIN: ROCK_LAND_MIN,
    landSpot: landSpot, bodyFixedDir: bodyFixedDir, updateLandedShip: updateLandedShip, liftOff: liftOff, surfaceG: surfaceG,
    updateDockedShip: updateDockedShip,
    controlState: controlState, controlInRange: controlInRange,
    beginArrival: beginArrival, stepArrival: stepArrival,
    approachGate: approachGate, approachAim: approachAim, atGate: atGate, gateSource: gateSource, berthOnOffer: berthOnOffer,
    APPROACH_STOP: APPROACH_STOP, GATE_REACH_UNBUILT: GATE_REACH_UNBUILT,
    arrivalActive: arrivalActive, arrivalPose: arrivalPose, shipArrivalPose: shipArrivalPose, standLiftKm: standLiftKm,
    stepPadHold: stepPadHold, PAD_HOLD_CLEAR: PAD_HOLD_CLEAR, PAD_HOLD_MAX: PAD_HOLD_MAX,
    setDownOnPad: setDownOnPad, holdPads: holdPads, PAD_WAIT_KM: PAD_WAIT_KM, padReturn: padReturn, padSpotOf: padSpotOf, padWell: padWell, PAD_WELL_R: PAD_WELL_R, abortTransfer: abortTransfer, padStandKm: padStandKm,
    beginTow: beginTow, stepTow: stepTow, towActive: towActive,
    cancelTow: cancelTow, TOW_EASE: TOW_EASE,
    arrivalPath: arrivalPath, arrivalTotal: arrivalTotal,
    /* The transfer leg's phases, the hull along them and the car they send
     * for (2026-11-09) — for the tests that hold the car to its promise. */
    routePhases: routePhases, ridePoint: ridePoint, moverAt: moverAt, carsCalled: carsCalled, carsLeft: carsLeft, CAR_EARLY: CAR_EARLY,
    RIDE_SETTLE: RIDE_SETTLE,
    ARRIVAL_LEGS: ARRIVAL_LEGS,
    ARRIVAL_ENCLOSED_FROM: ARRIVAL_ENCLOSED_FROM,
    ORBITAL_LEGS: ORBITAL_LEGS,
    ORBITAL_ENCLOSED_FROM: ORBITAL_ENCLOSED_FROM,
    flyWay: flyWay, flyTime: flyTime, flyAt: flyAt, legsFor: legsFor, railPlan: railPlan, planHeading: planHeading, railHull: railHull, railClears: railClears, arrivalRideTime: arrivalRideTime, railFreeAt: railFreeAt, railFreeIn: railFreeIn, stopArrival: stopArrival, rideStopBy: rideStopBy, landingMark: landingMark, outlineHits: outlineHits, railPoint: railPoint, doorsAcross: doorsAcross,
    undockShip: undockShip,
    seaDomeTargets: seaDomeTargets, easeSeaDomes: easeSeaDomes, seaDomeFits: seaDomeFits, seaPlayerPad: seaPlayerPad, trafficHull: trafficHull, seaTrafficPad: seaTrafficPad, seaStay: seaStay, SEA_OFF: SEA_OFF,
    SEA_LEGS: SEA_LEGS, SEA_SETTLE_S: SEA_SETTLE_S, SEA_DEPART_LEAD_S: SEA_DEPART_LEAD_S,
    SEA_ARRIVE_KM: SEA_ARRIVE_KM, SEA_CLEAR_KM: SEA_CLEAR_KM,
    GEAR_DRAG_FACTOR: GEAR_DRAG_FACTOR,
    airDensity: airDensity,
    atmosphereContext: atmosphereContext, airVelocity: airVelocity, spinOmega: spinOmega,
    dragAccel: dragAccel, airFlux: airFlux,
    heatFlux: heatFlux,
    updateHeating: updateHeating,
    coronaContext: coronaContext, starFlux: starFlux, coronaDensity: coronaDensity, coronaLineAlt: coronaLineAlt,
    CORONA_TOP: CORONA_TOP, STAR_HEAT: STAR_HEAT,
    pulsarFlux: pulsarFlux, PULSAR_SAFE_AU: PULSAR_SAFE_AU,
    updateGear: updateGear, GEAR_TRAVEL_TIME: GEAR_TRAVEL_TIME,
    wingHow: wingHow, toggleWings: toggleWings, updateWings: updateWings, wingStowOn: wingStowOn, toggleWingStow: toggleWingStow, WING_TRAVEL_TIME: WING_TRAVEL_TIME,
    HEAT_LIMIT: HEAT_LIMIT, ECM_REACH: ECM_REACH, SILENT_WAKE_KM: SILENT_WAKE_KM, SILENT_HEAT: SILENT_HEAT, ECM_CITE_KM: ECM_CITE_KM, ECM_CITE_S: ECM_CITE_S, BASE_HEAT_SHED: BASE_HEAT_SHED, SHIELD_HEAT_DRAIN: SHIELD_HEAT_DRAIN,
    heatLineAlt: heatLineAlt,
    heatK: heatK, GLOW_REFERENCE: GLOW_REFERENCE,     // the light of a re-entry (plasma.js)
    predictTrajectory: predictTrajectory,
    beginPrediction: beginPrediction,
    stepPrediction: stepPrediction,
    ellipsePath: ellipsePath,
    oscElements: oscElements, surfaceVelocity: surfaceVelocity, hudSpeed: hudSpeed, SURFACE_SPEED_KM: SURFACE_SPEED_KM,
    orbitalBasis: orbitalBasis,
    orbitalBasisAt: orbitalBasisAt,
    makeNode: makeNode,
    nodeMagnitude: nodeMagnitude,
    coastTo: coastTo,
    nodeBurn: nodeBurn,
    nodePlan: nodePlan,
    predictAfterNode: predictAfterNode, splitLaps: splitLaps,
    apsisTimes: apsisTimes, polarPlan: polarPlan, nodeAxesOf: nodeAxesOf,
    clearOfHull: clearOfHull, circularOrbit: circularOrbit, polarOrbit: polarOrbit, spinPole: spinPole,
    cargoMass: cargoMass,
    shipMass: shipMass,
    exhaustVelocity: exhaustVelocity,
    deltaV: deltaV,
    thrusterEndurance: thrusterEndurance,
    refreshShip: refreshShip,
    fuelBurn: fuelBurn,
    surfaceOffset: surfaceOffset,
    portEntrance: portEntrance,
    groundBasis: groundBasis,
    seaCityBasis: seaCityBasis,
    stationBasis: stationBasis,
    portBasis: portBasis,
    insideShaft: insideShaft,
    berthState: berthState,
    berthCapture: berthCapture, clampState: clampState, DECK_TOUCH_KM: DECK_TOUCH_KM,
    airlockState: airlockState,
    stationDoorState: stationDoorState,
    checkStationImpact: checkStationImpact, checkHullImpact: checkHullImpact,
    stationSolidity: stationSolidity,
    warmTransfers: warmTransfers, warmingTransfers: warmingTransfers, transferStats: transferStats,
    /* For a test that wants a berth routed cold and then warmed. */
    forgetTransfers: function (port) {
      Object.keys(TRANSFER_CACHE).forEach(function (k) { if (k.indexOf(port.id + '#') === 0) delete TRANSFER_CACHE[k]; });
    },
    stationSolidAt: stationSolidAt,
    berthDoor: berthDoor, doorClear: doorClear,
    outsideStation: outsideStation,
    insideStation: insideStation,
    /* Exported so a test can ask what the berth's own facing IS, rather than
     * re-deriving it and pinning its own arithmetic instead of the game's. */
    berthFacing: berthFacing,
    assignBerth: assignBerth,
    hullBox: hullBox, berthBoxes: berthBoxes, boxFits: boxFits, berthFitsHull: berthFitsHull,
    layBy: layBy, layByReady: layByReady,
    berthRoom: berthRoom,
    padCapture: padCapture,
    landingDamage: landingDamage,
    LAND_SAFE_SPEED: LAND_SAFE_SPEED, LAND_FATAL_SPEED: LAND_FATAL_SPEED,
    GIANT_HEAT_GAIN: GIANT_HEAT_GAIN,
    smootherstep: smootherstep,
    trafficState: trafficState,
    trafficCore: trafficCore,
    trafficAll: trafficAll,
    updateLanes: updateLanes, laneRoute: laneRoute, laneTemplate: laneTemplate,
    LANE_SHOW_KM: LANE_SHOW_KM, LANE_EDGE: LANE_EDGE,
    berthStatus: berthStatus,
    /* For the queue measurements in test/berths.test.js and tools; the same
     * booking trafficState flies. */
    _bookVisit: bookVisit, visitHold: visitHold,
    berthCapacity: berthCapacity,
    aheadOf: aheadOf, AHEAD_CONE: AHEAD_CONE,
    berthOccupants: berthOccupants, anchorPose: anchorPose, arrivalHold: arrivalHold,
    ANCHOR_FRAC: ANCHOR_FRAC, ANCHOR_MAX_S: ANCHOR_MAX_S, FINAL_DESCENT_S: FINAL_DESCENT_S,
    needsLargeBerth: needsLargeBerth,
    airlessBerth: airlessBerth,
    nearestTraffic: nearestTraffic,
    chatterFor: chatterFor, chatterNear: chatterNear, SAY_WINDOW: SAY_WINDOW,
    clearanceText: clearanceText, controlLine: controlLine, fightLine: fightLine, queueAt: queueAt,
    CLEAR_CALL_U: CLEAR_CALL_U, CLEAR_ANSWER_U: CLEAR_ANSWER_U,
    bodyStateAt: bodyStateAt,
    patrolState: patrolState, railState: railState, wakeNpc: wakeNpc, steerNpc: steerNpc,
    RESCUE_HANDOFF: RESCUE_HANDOFF, RESCUE_STANDOFF: RESCUE_STANDOFF,
    shipsAll: shipsAll, accelOf: accelOf, POLICE_BURN: POLICE_BURN,
    nearestShip: nearestShip,
    updateEncounters: updateEncounters,
    policeNearby: policeNearby,
    pirateDemand: pirateDemand,
    payPirate: payPirate,
    sleepAll: sleepAll,
    regCode: regCode,
    dropCanister: dropCanister,
    updateCanisters: updateCanisters,
    canistersAll: canistersAll,
    spawnDebris: spawnDebris, debrisAll: debrisAll, stepDebris: stepDebris,
    spawnSink: spawnSink, sinkHeatAt: sinkHeatAt,
    SINK_LIFE: SINK_LIFE, SINK_HALFLIFE: SINK_HALFLIFE,
    DEBRIS_LIFE: DEBRIS_LIFE, DEBRIS_MAX: DEBRIS_MAX,
    CANISTER_LIFE: CANISTER_LIFE,
    WAKE_RANGE: WAKE_RANGE, FORMATION_SNAP_DT: FORMATION_SNAP_DT,
    SLEEP_RANGE: SLEEP_RANGE,
    CLOSE_RANGE: CLOSE_RANGE
  };

  global.Sim = Sim;
  if (typeof module !== 'undefined' && module.exports) module.exports = Sim;
})(typeof window !== 'undefined' ? window : globalThis);
