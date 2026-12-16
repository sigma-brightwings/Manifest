/* weather.js — what the sky is doing at a place and a time.
 *
 * THE FIELD THE CLOUDS ARE DRAWN FROM, ON THE CPU. gl.js paints a world's
 * weather in a fragment shader; this evaluates the same field at a point,
 * so that when a port says "overcast" it is overcast in the picture too.
 * A game that draws one sky and reports another is worse than one that
 * reports nothing.
 *
 * TWO COPIES OF THE NOISE, ONE COPY OF EVERY NUMBER. The functions have to
 * exist twice — GLSL cannot be called from JavaScript and there is no
 * third language both of them speak — but every threshold, scale and rate
 * lives HERE and gl.js interpolates them into its shader source when it
 * builds it. So the two can differ in how they compute and cannot differ
 * in what they compute, which is the half of the duplication that would
 * actually have bitten.
 *
 * Nothing in here has state. Weather is a pure function of (body, place,
 * time) exactly as the renderer's is, so a forecast is a fact about an
 * hour rather than about when you asked.
 */
(function (global) {
  'use strict';

  var TAU = Math.PI * 2;

  /* ---- the numbers, which gl.js also uses -------------------------------
   * Changing one of these changes the picture and the forecast together,
   * which is the entire point of them being in one place. */
  var K = {
    CLOUD_SCALE: 2.4,        // lookup units across a sphere
    SEED_SCALE: 1.7,
    THRESH_HI: 0.655,        // threshold at cloud = 0 (measured; see gl.js)
    THRESH_LO: 0.405,        // ... and at cloud = 1
    EDGE: 0.055,             // softness of the cloud edge
    STORM_SCALE: 2.5,        // storm lookup, relative to the cloud's
    STORM_LO: 0.55,          // a cell starts here ...
    STORM_HI: 0.70,          // ... and is fully one here
    W1: 0.9000, W2: 0.3703,  // the two circuits the field travels
    DRIFT1: 0.42, DRIFT2: 0.28,
    /* ---- lightning, scheduled rather than ticking ----------------------
     * See `stormClock` below for the whole argument. These four are the
     * shape of a flash; the clock is the shape of the storm. */
    FLASH_BUCKET: 0.9,       // s — one slot of the schedule
    FLASH_DUTY: 0.52,        // slot threshold at the peak of an active spell
    FLASH_QUIET: 0.94,       // ... and in a lull. The gap is the clustering.
    FLASH_JITTER: 0.85,      // of a slot, how far a stroke may slide off grid
    /* ---- climate (2026-11-22) ------------------------------------------
     * See `climateWet` below. Latitudes in radians. */
    CL_ITCZ_A: 0.70,         // the rain belt under the sun: how much wetter
    CL_ITCZ_W: 0.15,         // ... and how wide (about 9 degrees)
    CL_ITCZ_FOLLOW: 0.65,    // how far it follows the sun's latitude
    CL_BAND_FOLLOW: 0.30,    // and the dry belts, storm tracks and polar edge (2026-11-22)
    CL_DRY_LAT: 0.52,        // the dry belts (30 degrees): the deserts
    CL_DRY_W: 0.14,
    CL_DRY_A: 0.62,
    CL_STORM_LAT: 1.00,      // the storm tracks (57 degrees)
    CL_STORM_W: 0.17,
    CL_STORM_A: 0.40,
    CL_POLAR_A: 0.45,        // cold air holds little water
    CL_SEA_A: 0.22,          // over open water, wetter
    CL_LAND_A: 0.28,         // over high, inland ground, drier
    CL_ORO_A: 9.0,           // per unit of upslope over the step: windward wet
    CL_ORO_STEP: 0.05,       // radians upwind, about 3 degrees
    CL_ORO_MAX: 0.45,        // the most one slope can add or take
    CL_MIN: 0.12, CL_MAX: 2.2,
    CL_STORM_SHIFT: 0.06,    // how far a wet belt lowers the storm threshold
    /* ---- the cloud's body (2026-11-22) ----------------------------------
     * See `column` below: a deck has a thickness, a low layer lies under
     * it, a storm stands taller. Shared with the shader. */
    THICK_SPAN: 0.09,        // field above the cut over which a cloud goes thin -> solid
    LOW_SCALE: 1.9,          // the low layer's own, finer lookup
    LOW_OFF: 5.3,
    LOW_CUT_HI: 0.72,        // the low layer's cut, dry ...
    LOW_CUT_LO: 0.50,        // ... and where it is wet and over water
    SUN_EPS: 0.045,          // lookup units sunward, for lit tops and shaded flanks
    TOP_SHADE: 6.0,          // how hard that slope lights or shades a top
    /* ---- the wind belts (2026-11-22) -----------------------------------
     * See `flowLayers` below. Speeds are fractions of the deck's own
     * rate (the world's day, or 30 h on a slow or locked world): signed,
     * east positive. About twenty times Earth's, so it shows. */
    WIND_TRADE: 0.35, WIND_TRADE_LAT: 0.20, WIND_TRADE_W: 0.30,   // the trades, from the east
    WIND_WEST: 0.90, WIND_WEST_LAT: 0.85, WIND_WEST_W: 0.28,      // the westerlies, peaking at 49 degrees
    WIND_POLAR: 0.25, WIND_POLAR_LAT: 1.30, WIND_POLAR_W: 0.20,   // polar easterlies
    FLOW_SPAN: 0.70,         // radians a layer travels at speed 1 before it resets
    FLOW_FADE: 0.25,         // of a cycle, how long the two layers blend
    FLOW_SPREAD: 0.5,        // how much of a cycle the phase varies over the globe
    FLOW_OX: 3.7, FLOW_OY: -2.1, FLOW_OZ: 5.3,                    // layer B's own place in the noise
    MEAN4: 0.470, MEAN2: 0.375, // the field's means (4 and 2 octaves): what a blend keeps
    /* ---- cyclones (2026-11-22) -----------------------------------------
     * See `cyclones` below. Lives in radians of travel at speed 1, like
     * the flow; radii in radians of arc; twists in radians at the centre. */
    CY_MID_SLOTS: 4,         // per hemisphere
    CY_MID_LIFE: 0.80,       // about 3.4 h on a day-long world, 40 degrees of travel
    CY_MID_GAP: 0.40,        // ... and at least this much of a life between, per slot
    CY_MID_R: 0.17, CY_MID_RJ: 0.10,   // radius, and how much more it may be
    CY_MID_TWIST: 2.4,       // how hard it winds the cloud at its heart, at its peak
    CY_MID_WET: 0.90, CY_MID_STORM: 0.60,
    CY_TROP_LIFE: 1.60, CY_TROP_GAP: 2.0,
    CY_TROP_R: 0.085, CY_TROP_TWIST: 4.5,
    CY_TROP_WET: 1.40, CY_TROP_STORM: 1.20,
    CY_EYE: 0.20,            // the eye, as a fraction of the radius
    CY_ARMS: 2.0,            // spiral arms
    CY_SPIRAL: 1.6,          // how tightly they wind (log-spiral pitch)
    CY_ARM_DRY: 0.35,        // how much drier between the arms than on them
    CY_MAX: 10,              // the shader's array
    /* ---- the day (2026-11-22) ------------------------------------------
     * See `dayCycle` below. Hours as angles from local noon (radians,
     * +pi/2 is six in the evening). */
    DAY_CONV_H: 0.90,        // afternoon storms peak about half past three
    DAY_CONV_W: 0.55,        // ... over about two hours either side
    DAY_CONV_WET: 0.45,      // how much cloudier they make wet land
    DAY_CONV_STORM: 1.00,    // ... and how much stormier
    DAY_FOG_H: -1.35,        // fog peaks just before seven in the morning
    DAY_FOG_W: 0.50,         // ... and is gone by about ten
    DAY_FOG_CUT: 0.12        // how far it lowers the low layer's cut over water
  };

  /* ---- the same noise, in the other language ---------------------------
   * Written to match the shader's arithmetic rather than to be good noise:
   * it has to agree with what is on screen, so every constant is the one
   * gl.js uses and the octave loop is the same four. */
  function fract(x) { return x - Math.floor(x); }
  function hash13(x, y, z) {
    x = fract(x * 0.3183099 + 0.71);
    y = fract(y * 0.3183099 + 0.113);
    z = fract(z * 0.3183099 + 0.419);
    var d = x * (y + 19.19) + y * (z + 19.19) + z * (x + 19.19);
    x += d; y += d; z += d;
    return fract((x + y) * z);
  }
  function vnoise(x, y, z) {
    var ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    var fx = x - ix, fy = y - iy, fz = z - iz;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
    function h(a, b, c) { return hash13(ix + a, iy + b, iz + c); }
    function mix(a, b, t) { return a + (b - a) * t; }
    return mix(mix(mix(h(0,0,0), h(1,0,0), fx), mix(h(0,1,0), h(1,1,0), fx), fy),
               mix(mix(h(0,0,1), h(1,0,1), fx), mix(h(0,1,1), h(1,1,1), fx), fy), fz);
  }
  function fbm(x, y, z) {
    var s = 0, a = 0.5;
    for (var i = 0; i < 4; i++) {
      s += a * vnoise(x, y, z);
      x *= 2.03; y *= 2.03; z *= 2.03; a *= 0.5;
    }
    return s;
  }
  /* Two octaves only, as gl.js's fbm2: the low layer is soft and does
   * not need the fine ones, and on the RX 540 they were not free. */
  function fbm2(x, y, z) {
    return 0.5 * vnoise(x, y, z) + 0.25 * vnoise(x * 2.03, y * 2.03, z * 2.03);
  }

  function smoothstep(e0, e1, x) {
    var t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  }

  /* A stable per-world number for the field. Lives here rather than in
   * gl.js because the forecast and the picture must seed identically. */
  function hashSeed(id) {
    var h = 2166136261, s = String(id || '');
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = (h * 16777619) >>> 0;
    }
    return (h % 10000) / 97.0;
  }

  function rotAbout(v, k, a) {
    var c = Math.cos(a), s = Math.sin(a);
    var kd = k.x * v.x + k.y * v.y + k.z * v.z;
    return {
      x: v.x * c + (k.y * v.z - k.z * v.y) * s + k.x * kd * (1 - c),
      y: v.y * c + (k.z * v.x - k.x * v.z) * s + k.y * kd * (1 - c),
      z: v.z * c + (k.x * v.y - k.y * v.x) * s + k.z * kd * (1 - c)
    };
  }

  /* Where in the noise this bit of sky is. `n` is the OUTWARD UNIT NORMAL
   * in world coordinates — the same thing the shader solves for at each
   * pixel — and `sp` is what gl.js's spinOf returned for this body and
   * hour. Two places now, one per layer, each with its weight. */
  /* THE WIND BELTS (2026-11-22). Astra: "cheaply simulate and animate
   * planetary weather more believably". The deck used to turn as one shell,
   * 2.6 times faster than the ground, with a shear between latitudes that
   * breathed back and forth: a turntable. Real air moves by latitude - the
   * trades blow from the east in the tropics, the westerlies from the west
   * in the middle latitudes, easterlies again round the poles - so cloud in
   * the tropics drifts west over the ground while cloud at 50 degrees runs
   * east past it.
   *
   * Moving each latitude at its own speed forever winds the field into
   * streaks (the reason the old shear only breathed). So this is the flow-
   * map trick water shaders use: TWO copies of the field, each carried by
   * the wind for one short cycle (FLOW_SPAN radians at speed 1) and then
   * reset, half a cycle apart, crossfaded so the one resetting is never the
   * one you see. Each copy is drawn alone for most of its cycle and the two
   * blend for FLOW_FADE of it, which is what keeps the cost down; and where
   * in its cycle a copy is varies across the globe, so the blending is never
   * every pixel at once. The blend keeps the field's mean and spread (a
   * plain average of two noises is flatter than either, and the cloud cover
   * would pulse with the cycle).
   *
   * The two copies sit at different places in the noise, so as one fades
   * and the other takes over the cloud there changes: that is weather
   * evolving, on the scale of half a cycle (about an hour and a half on a
   * day-long world), on top of the slow walk the whole field already makes.
   *
   * THE SPAN SETS HOW FAR WEATHER TRAVELS BEFORE IT CHANGES. At 0.28 rad
   * a westerly feature moved 14 degrees in its life, well under its own
   * size (about 25), so the time-lapse read as cloud changing shape in
   * place. At 0.70 it moves about 36, one and a half times its size, as
   * real systems do. The price is shear: at the belt edges (20-35 degrees)
   * cloud is tilted up to about 60 degrees by the time its layer fades -
   * which is also where real cloud is drawn out into streaks. The phase
   * spread is halved (FLOW_SPREAD) for the same reason: it stretches and
   * squeezes features along a latitude, now by 15% at most. */
  function windF(lat) {
    var a = Math.abs(lat);
    return -K.WIND_TRADE * band(a, K.WIND_TRADE_LAT, K.WIND_TRADE_W) +
            K.WIND_WEST * band(a, K.WIND_WEST_LAT, K.WIND_WEST_W) -
            K.WIND_POLAR * band(a, K.WIND_POLAR_LAT, K.WIND_POLAR_W);
  }
  function vblend(a, b, wa, wb, m) {
    if (!(wb > 0)) return a;
    if (!(wa > 0)) return b;
    return m + (wa * (a - m) + wb * (b - m)) / Math.sqrt(wa * wa + wb * wb);
  }
  /* The flow's own frame: a fixed direction across the axis, `e1`, and
   * `e2` = axis x e1, which is east of it. Longitude runs e1 -> e2. */
  function flowFrame(ax) {
    var r = Math.abs(ax.x) < 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
    var rd = r.x * ax.x + r.y * ax.y + r.z * ax.z;
    var e1 = { x: r.x - ax.x * rd, y: r.y - ax.y * rd, z: r.z - ax.z * rd };
    var el = Math.sqrt(e1.x * e1.x + e1.y * e1.y + e1.z * e1.z);
    e1 = { x: e1.x / el, y: e1.y / el, z: e1.z / el };
    return { e1: e1, e2: { x: ax.y * e1.z - ax.z * e1.y, y: ax.z * e1.x - ax.x * e1.z, z: ax.x * e1.y - ax.y * e1.x } };
  }

  /* ---- CYCLONES (2026-11-22) --------------------------------------------
   *
   * Astra wanted the weather believable as well as moving. What a satellite
   * loop of a real world shows that a noise field does not is the STORM:
   * a comma or a spiral, turning, carried along the storm track, born,
   * deepening, filling and gone. So each world has a few, as a pure
   * function of the world and the hour - no state, the same storm on the
   * same day forever, the forecast and the picture agreeing.
   *
   *   MIDDLE-LATITUDE CYCLONES: CY_MID_SLOTS per hemisphere, each slot on
   *     its own clock (a life, then a gap of its own length). Born at 40-57
   *     degrees, carried east by the westerlies and edging poleward, over
   *     about 40 degrees of travel in a life.
   *   TROPICAL CYCLONES: one slot a hemisphere, rarer, only on a world with
   *     real sea, and only born over water. Small, tight, wound much harder,
   *     with an eye. They run west on the trades and curve poleward.
   *
   * A cyclone does three things where it is: it WINDS the cloud lookup
   * about its centre, harder near the middle, so the field's own blobs are
   * drawn into spiral arms - turning anticlockwise seen from above in the
   * northern hemisphere and clockwise in the southern, as the Coriolis
   * force makes them (and the other way on a world that spins backward);
   * it makes the place WETTER, so the arms are cloud; and STORMIER. All
   * three follow its life: sin over the life, so it deepens and fills.
   *
   * Centres are in the flow's frame (body-fixed, as flowLayers and the
   * shader see it). Worked out once per frame in spinOf and handed to both
   * the CPU and the shader, so there is one copy of where the storms are. */
  function cyHash(seed, k, h, n, salt) {
    return hash13(seed * 0.731 + k * 7.13 + h * 3.17, n * 1.37 + salt * 5.31, salt * 0.917 + k * 1.91);
  }
  function cyCentre(F, ax, lat, lon) {
    var cl = Math.cos(lat), cx = Math.cos(lon), sx = Math.sin(lon), sn = Math.sin(lat);
    return { x: cl * (cx * F.e1.x + sx * F.e2.x) + sn * ax.x,
             y: cl * (cx * F.e1.y + sx * F.e2.y) + sn * ax.y,
             z: cl * (cx * F.e1.z + sx * F.e2.z) + sn * ax.z };
  }
  var CY_LAST = new WeakMap();      // spinOf asks several times a frame
  function cyclones(body, t, sp) {
    if (!sp || !sp.ax || !climateOn(body) || !(Math.abs(sp.windRate) > 0)) return [];
    var hit = CY_LAST.get(body);
    if (hit && hit.t === t) return hit.out;
    var res = cyclonesNow(body, t, sp);
    CY_LAST.set(body, { t: t, out: res });
    return res;
  }
  function cyclonesNow(body, t, sp) {
    var ax = sp.ax, F = flowFrame(ax), Om = Math.abs(sp.windRate), dir = sp.windDir || 1;
    var seed = hashSeed(body.id), out = [], T = terrainOf(body);
    for (var hi = 0; hi < 2; hi++) {
      var h = hi ? -1 : 1;
      for (var k = 0; k < K.CY_MID_SLOTS; k++) {
        var life = K.CY_MID_LIFE / Om;
        var per = life * (1 + K.CY_MID_GAP + 0.6 * cyHash(seed, k, h, 0, 1));
        var x = (t + cyHash(seed, k, h, 0, 2) * per) / per, n = Math.floor(x), age = (x - n) * per;
        if (age >= life) continue;
        var u = age / life, env = Math.sin(Math.PI * u);
        var lat0 = 0.70 + 0.30 * cyHash(seed, k, h, n, 3);
        var lat = h * (lat0 + 0.15 * u);
        var lon = 2 * Math.PI * cyHash(seed, k, h, n, 4) + windF(lat0) * sp.windRate * age;
        out.push({ c: cyCentre(F, ax, lat, lon), r: K.CY_MID_R + K.CY_MID_RJ * cyHash(seed, k, h, n, 5),
                   twist: h * dir * K.CY_MID_TWIST * env, wet: K.CY_MID_WET * env,
                   storm: K.CY_MID_STORM * env, eye: 0, kind: 'mid', life: u,
                   /* Which storm this is - slot and lifetime - so a map can
                    * join where it was to where it will be (the scanner's
                    * tracks). */
                   id: 'm' + hi + k + ':' + n });
      }
      /* The tropical one: real open water, born over it. */
      if (T.ocean > 0.3 && !T.lava && body.type !== 'desert') {
        var lifeT = K.CY_TROP_LIFE / Om, perT = lifeT * (1 + K.CY_TROP_GAP);
        var xT = (t + cyHash(seed, 9, h, 0, 2) * perT) / perT, nT = Math.floor(xT), ageT = (xT - nT) * perT;
        if (ageT < lifeT) {
          var uT = ageT / lifeT, envT = Math.sin(Math.PI * Math.pow(uT, 0.7));
          var lat0T = 0.14 + 0.12 * cyHash(seed, 9, h, nT, 3), lon0T = 2 * Math.PI * cyHash(seed, 9, h, nT, 4);
          /* Born over water, or not born: the flow frame turns with the
           * ground, so the birthplace is one fixed spot on the world. */
          if (seaAtFlow(body, cyCentre(F, ax, h * lat0T, lon0T))) {
            /* West on the trades, then recurving poleward and east. */
            var latT = h * (lat0T + 0.35 * uT * uT);
            var lonT = lon0T + sp.windRate * lifeT * (-0.60 * uT + 0.70 * uT * uT);
            out.push({ c: cyCentre(F, ax, latT, lonT), r: K.CY_TROP_R * (0.8 + 0.4 * cyHash(seed, 9, h, nT, 5)),
                       twist: h * dir * K.CY_TROP_TWIST * envT, wet: K.CY_TROP_WET * envT,
                       storm: K.CY_TROP_STORM * envT, eye: envT, kind: 'tropical', life: uT,
                       id: 't' + hi + ':' + nT });
          }
        }
      }
    }
    return out.slice(0, K.CY_MAX);
  }
  /* Is this flow-frame point over water? The flow frame is the world frame
   * turned back by the spin phase - which is exactly what bodyFixed does -
   * so it IS the terrain's frame, and the terrain can be read straight. */
  function seaAtFlow(body, p) {
    var T = terrainOf(body);
    if (!(T.ocean > 0.001)) return false;
    return elevationAt(body, p) < T.ocean;
  }
  /* What the cyclones do at one flow-frame point: the wound point, and how
   * much wetter and stormier it is. The shader's loop is this, line for
   * line. g = exp(-d^2/r^2), d^2 taken as 2(1 - cos d). */
  /* THE ARMS ARE DRAWN, NOT HOPED FOR (2026-11-22). Winding the noise
   * alone made a spiral only where the noise happened to have a gap to
   * wind: a time-lapse showed the storm's spiral come and go as the flow
   * layers swapped, and on a cloudy world (an ocean at 0.86) the extra
   * wetness filled the whole storm in white. So the wetness itself is laid
   * out as a logarithmic spiral - CY_ARMS arms, wetter on them, drier
   * (CY_ARM_DRY) between - turning the same way as the wind for the
   * hemisphere: inward anticlockwise from above in the north. phi is
   * measured round the centre from its local north toward its west, which
   * is anticlockwise seen from above. */
  function cycloneAt(nb, cys, ax) {
    var p = nb, wetMul = 1, stormAdd = 0;
    for (var i = 0; i < cys.length; i++) {
      var cy = cys[i], c = cy.c;
      var cd = p.x * c.x + p.y * c.y + p.z * c.z;
      var d2 = 2 * (1 - cd), r2 = cy.r * cy.r;
      if (d2 > 9 * r2) continue;
      var g = Math.exp(-d2 / r2);
      var kc = ax.x * c.x + ax.y * c.y + ax.z * c.z;
      var nx = ax.x - c.x * kc, ny = ax.y - c.y * kc, nz = ax.z - c.z * kc;
      var nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      var wx = c.y * nz - c.z * ny, wy = c.z * nx - c.x * nz, wz = c.x * ny - c.y * nx;
      var phi = Math.atan2(p.x * wx + p.y * wy + p.z * wz, p.x * nx + p.y * ny + p.z * nz);
      var u = Math.max(0.05, Math.sqrt(d2) / cy.r);
      var arm = 0.5 + 0.5 * Math.cos(K.CY_ARMS * (phi + (cy.twist < 0 ? -1 : 1) * K.CY_SPIRAL * Math.log(u)));
      p = rotAbout(p, c, -cy.twist * g);
      var eyeG = cy.eye > 0 ? cy.eye * Math.exp(-d2 / (r2 * K.CY_EYE * K.CY_EYE)) : 0;
      wetMul *= (1 + cy.wet * g * (arm - K.CY_ARM_DRY)) * (1 - 0.92 * eyeG);
      stormAdd += cy.storm * g * arm * (1 - eyeG);
    }
    return { p: p, wetMul: wetMul, stormAdd: stormAdd };
  }

  function flowLayers(n, sp, seed) {
    var ax = sp.ax;
    var nb = rotAbout(n, ax, -(sp.phase || 0));             // body-fixed
    var sl = Math.max(-1, Math.min(1, nb.x * ax.x + nb.y * ax.y + nb.z * ax.z));
    var Fr = flowFrame(ax), e1 = Fr.e1, el = 1;
    var ph = 0.5 + 0.5 * K.FLOW_SPREAD * (nb.x * e1.x + nb.y * e1.y + nb.z * e1.z) / el;
    /* The cyclones wind the point before the wind carries it. */
    var cyA = sp.cyclones && sp.cyclones.length ? cycloneAt(nb, sp.cyclones, ax) : null;
    if (cyA) nb = cyA.p;
    var tA = fract((sp.flow || 0) + ph), tB = fract(tA + 0.5);
    var wA = Math.max(0, Math.min(1, (1 - Math.abs(2 * tA - 1) - 0.5) / K.FLOW_FADE + 0.5)), wB = 1 - wA;
    var rate = windF(Math.asin(sl)) * K.FLOW_SPAN * (sp.windDir || 1);
    var w = sp.weather;
    var dx = Math.cos(w * K.W1) * K.DRIFT1,
        dy = Math.sin(w * K.W1) * K.DRIFT1 + Math.cos(w * K.W2) * K.DRIFT2,
        dz = Math.sin(w * K.W2) * K.DRIFT2;
    function layer(t, ox, oy, oz) {
      var p = rotAbout(nb, ax, -rate * t);
      return { x: p.x * K.CLOUD_SCALE + seed * K.SEED_SCALE + dx + ox,
               y: p.y * K.CLOUD_SCALE + seed * K.SEED_SCALE + dy + oy,
               z: p.z * K.CLOUD_SCALE + seed * K.SEED_SCALE + dz + oz };
    }
    return { wA: wA, wB: wB,
             a: wA > 0 ? layer(tA, 0, 0, 0) : null,
             b: wB > 0 ? layer(tB, K.FLOW_OX, K.FLOW_OY, K.FLOW_OZ) : null,
             wetMul: cyA ? cyA.wetMul : 1, stormAdd: cyA ? cyA.stormAdd : 0 };
  }

  /* Cover and storm at one point of one world. `cover` is the body's own
   * cloudiness from the generator — the same uCloud the shader is handed. */
  /* `clim` (optional): this place's climate, from climateAt - the world's
   * cloudiness times how wet this latitude, coast and slope are, and how
   * much readier the belt is to storm. Absent, the world's own number. */
  function sample(n, sp, seed, cover, clim) {
    var L = flowLayers(n, sp, seed), A = L.a, B = L.b;
    var s = K.STORM_SCALE, ls = K.LOW_SCALE, lo = K.LOW_OFF;
    function f4(c, k) { return c ? fbm(c.x * k, c.y * k, c.z * k) : K.MEAN4; }
    function lowOf(c) { return c ? fbm2(c.x * ls + lo, c.y * ls + lo, c.z * ls + lo) * 1.25 : K.MEAN2 * 1.25; }
    var cl = vblend(f4(A, 1), f4(B, 1), L.wA, L.wB, K.MEAN4);
    var wet = (clim ? clim.wet : 1) * L.wetMul;
    var thresh = K.THRESH_HI + (K.THRESH_LO - K.THRESH_HI) *
                 Math.max(0, Math.min(1, cover * wet));
    var mask = smoothstep(thresh, thresh + K.EDGE, cl);
    var sLo = K.STORM_LO - ((clim ? clim.stormy : 0) + L.stormAdd) * K.CL_STORM_SHIFT;
    var storm = smoothstep(sLo, sLo + (K.STORM_HI - K.STORM_LO),
                           vblend(f4(A, s), f4(B, s), L.wA, L.wB, K.MEAN4)) * mask;
    /* THE BODY OF IT (2026-11-22). `thick`: how far into the cloud this
     * point is - 0 at a ragged edge, which is thin and lets light through,
     * 1 well inside, which does not. `low`: the low layer - stratus and
     * fog - its own finer lookup, cut lower where the air is wet and over
     * water, which is where fog lives. */
    var thick = smoothstep(thresh, thresh + K.THICK_SPAN, cl) * mask;
    var wetSea = Math.max(0, Math.min(1, cover * wet * (0.35 + 0.65 * (clim && clim.sea ? clim.sea : 0))));
    var cutL = K.LOW_CUT_HI + (K.LOW_CUT_LO - K.LOW_CUT_HI) * wetSea - K.DAY_FOG_CUT * (clim && clim.fog ? clim.fog : 0);
    var low = smoothstep(cutL, cutL + K.EDGE, vblend(lowOf(A), lowOf(B), L.wA, L.wB, K.MEAN2 * 1.25));
    return { raw: cl, cloud: mask, storm: storm, thick: thick, low: low };
  }

  /* ---- CLIMATE (2026-11-22) ----------------------------------------------
   *
   * Astra: are weather patterns modelled, or faked? They were faked - a
   * noise field cut at one level per world, so a desert was as likely to be
   * overcast as an ocean - and she wants the data good enough to sell to
   * the planners of new stations. So the cut now depends on WHERE, the way
   * a planet's general circulation makes it depend:
   *
   *   THE RAIN BELT under the sun (the ITCZ): air heated at the subsolar
   *     latitude rises, cools and rains. It follows the sun north and south
   *     with the seasons, part of the way.
   *   THE DRY BELTS at about 30 degrees, where that air comes down again,
   *     dry: this is why Earth's great deserts sit where they do.
   *   THE STORM TRACKS at about 57 degrees, where cold and warm air meet.
   *   THE POLES, cold, holding little water.
   *   OPEN WATER feeds cloud; high inland ground starves it.
   *   SLOPES: the prevailing wind (trades from the east in the tropics,
   *     westerlies in the middle latitudes, easterlies again at the poles)
   *     is lifted up a windward slope and rains, and comes down the far
   *     side dry - the rain shadow.
   *
   * Still a pure function of (world, place, time), and the shader computes
   * the same arithmetic from the same numbers (gl.js), so a forecast, the
   * picture and the climate record a sounder builds all agree. A world
   * with no surface to speak of - a giant, or a twilight world zoned by its
   * star - keeps the world's own number: wet 1, stormy 0.
   *
   * `wet` multiplies the world's cloudiness; `stormy` is how much readier
   * the place is to storm (the wet belts are). Both from climateWet, which
   * takes only numbers so the suite and the shader can check it alone. */
  function band(x, c, w) { var d = (x - c) / w; return Math.exp(-d * d); }
  /* THE WHOLE PATTERN WALKS WITH THE SUN (2026-11-22, Astra: yes). The
   * rain belt follows the sun's latitude most of the way; the dry belts,
   * storm tracks and polar edge follow less of the way, as Earth's do (its
   * storm tracks move 5-10 degrees between summer and winter). So it is
   * measured from a shifted latitude: poleward in the summer hemisphere,
   * equatorward in the winter one. Before this the middle latitudes had no
   * seasons at all - and they are where ports sit. */
  function climateWet(lat, subsolar, sea, elev, elevUp, ocean, ice, wetSea) {
    var a = Math.abs(lat - subsolar * K.CL_BAND_FOLLOW);
    var itcz = band(lat, subsolar * K.CL_ITCZ_FOLLOW, K.CL_ITCZ_W);
    var dry = band(a, K.CL_DRY_LAT, K.CL_DRY_W);
    var stormT = band(a, K.CL_STORM_LAT, K.CL_STORM_W);
    var w = 1 + K.CL_ITCZ_A * itcz - K.CL_DRY_A * dry + K.CL_STORM_A * stormT;
    w -= K.CL_POLAR_A * smoothstep(1.15, 1.45, a);
    if (wetSea) {
      w += K.CL_SEA_A * sea;
      /* High inland ground: how far above the sea it stands. */
      w -= K.CL_LAND_A * (1 - sea) * smoothstep(0, 0.18, elev - ocean);
    }
    var oro = Math.max(-K.CL_ORO_MAX, Math.min(K.CL_ORO_MAX, K.CL_ORO_A * (elev - elevUp) * (1 - sea)));
    w += oro;
    w *= 1 - 0.4 * ice;
    w = Math.max(K.CL_MIN, Math.min(K.CL_MAX, w));
    var stormy = itcz + 0.7 * stormT - 0.6 * dry;
    return { wet: w, stormy: stormy };
  }
  /* The prevailing wind's direction, as the sign of its eastward part:
   * trades and polar easterlies blow FROM the east (-1, westward), the
   * westerlies from the west (+1). */
  function zonalSign(lat) {
    var a = Math.abs(lat);
    return (a < K.CL_DRY_LAT || a > K.CL_STORM_LAT + 0.17) ? -1 : 1;
  }
  /* WHOSE SUN (2026-12-16). Every sun direction in this file used to be
   * taken from sys.root. Round a single star that is the star; round a
   * distant companion it is the OTHER star, hundreds of AU away - a moon
   * of Veis B had its season, its noon and its daylight worked out from
   * Veis A. 112 worlds with air across kawartha, beaverton and driftwood.
   *
   * The sun is whatever the world's line of parents reaches first that is
   * a star or a barycentre: a moon climbs to its planet, the planet's
   * parent is its sun. A circumbinary world's is the pair's barycentre,
   * which is what it was before (the root) and is what its year is about.
   * `host` is the body whose orbit is the year - the world itself, or a
   * moon's planet. Round a single star this returns sys.root and the
   * planet, so every number there is the number it always was. */
  function parentOf(b, sys) {
    var pb = b && b.parentBody;
    return typeof pb === 'object' ? pb : (pb && sys && sys.byId ? sys.byId[pb] : null);
  }
  function sunOf(body, sys) {
    var host = body, guard = 0, pb = parentOf(host, sys);
    while (pb && pb.kind !== 'star' && pb.kind !== 'barycentre' && guard++ < 6) {
      host = pb; pb = parentOf(host, sys);
    }
    return { sun: pb || sys.root, host: pb ? host : body };
  }
  /* The light at a bare point, for the callers that have no body: the
   * brightest star there (sim.js lightsAt). One star is the root, exactly. */
  function sunAtPos(pos, sys, t) {
    var Sim = global.Sim;
    if (!(sys.stars && sys.stars.length > 1) || !Sim.lightsAt) return sys.root;
    var L = Sim.lightsAt(pos, sys, t);
    return (L && L.primary && L.primary.body) || sys.root;
  }

  /* The sun's latitude on this world at time t: the season. */
  function subsolarLat(body, sys, t) {
    var Sim = global.Sim;
    sys = sys || (global.Game && global.Game.sys);
    if (!Sim || !Sim.bodyPosition || !sys || !sys.root || !body) return 0;
    var sp = Sim.bodyPosition(sunOf(body, sys).sun, sys, t), bp = Sim.bodyPosition(body, sys, t);
    var d = { x: sp.x - bp.x, y: sp.y - bp.y, z: sp.z - bp.z };
    var l = Math.sqrt(d.x * d.x + d.y * d.y + d.z * d.z);
    if (!(l > 0)) return 0;
    var k = spinAxis(body);
    return Math.asin(Math.max(-1, Math.min(1, (d.x * k.x + d.y * k.y + d.z * k.z) / l)));
  }
  /* WHICH SEASON IT IS (2026-11-22, the sounder). A climate is not one
   * afternoon: the rain belt walks north and south with the sun, so a
   * record of a place is worth what it spans of the year. The year is cut
   * into four by where the world is round its star, measured from the
   * solstice: the spin axis laid into the orbit's plane points at the
   * summer solstice, so quarter 0 is centred on the northern summer, 2 on
   * the southern, 1 and 3 on the equinoxes between. A moon keeps its
   * planet's year. Returns 0..3, or -1 when there is no star to go round.
   * Named by SEASON_NAMES. */
  var SEASON_NAMES = ['northern summer', 'northern autumn', 'southern summer', 'northern spring'];
  function seasonOf(body, sys, t) {
    var Sim = global.Sim;
    sys = sys || (global.Game && global.Game.sys);
    if (!Sim || !Sim.bodyState || !sys || !sys.root || !body) return -1;
    /* A moon's year is its planet's (`parentBody`, an object or an id). */
    /* The year is the host's orbit about its own sun (sunOf), in the
     * sun's frame: velocity relative to it, which round a resting root is
     * the velocity it always used. */
    var so = sunOf(body, sys), host = so.host, ss = Sim.bodyState(so.sun, sys, t);
    var st = Sim.bodyState(host, sys, t), sp = ss.pos;
    var r = { x: st.pos.x - sp.x, y: st.pos.y - sp.y, z: st.pos.z - sp.z };
    var v = (ss.vel.x || ss.vel.y || ss.vel.z) ? { x: st.vel.x - ss.vel.x, y: st.vel.y - ss.vel.y, z: st.vel.z - ss.vel.z } : st.vel, h = { x: r.y * v.z - r.z * v.y, y: r.z * v.x - r.x * v.z, z: r.x * v.y - r.y * v.x };
    var hl = Math.sqrt(h.x * h.x + h.y * h.y + h.z * h.z);
    if (!(hl > 0)) return -1;
    h.x /= hl; h.y /= hl; h.z /= hl;
    var k = spinAxis(body), kd = k.x * h.x + k.y * h.y + k.z * h.z;
    var a = { x: k.x - h.x * kd, y: k.y - h.y * kd, z: k.z - h.z * kd };
    var al = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
    /* No tilt to speak of: any fixed line in the plane will do, so the
     * quarters are still the same quarters of the year every time. */
    if (!(al > 1e-6)) { a = Math.abs(h.x) < 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 }; var ad = a.x * h.x + a.y * h.y + a.z * h.z; a = { x: a.x - h.x * ad, y: a.y - h.y * ad, z: a.z - h.z * ad }; al = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z); }
    a.x /= al; a.y /= al; a.z /= al;
    var b = { x: h.y * a.z - h.z * a.y, y: h.z * a.x - h.x * a.z, z: h.x * a.y - h.y * a.x };
    /* The SUN's direction from the world, against the solstice line: the
     * northern summer is when the north pole leans toward it. */
    var sx = -(r.x * a.x + r.y * a.y + r.z * a.z), sy = -(r.x * b.x + r.y * b.y + r.z * b.z);
    var ang = Math.atan2(sy, sx);
    var q = Math.floor((((ang + Math.PI / 4) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) / (Math.PI / 2));
    return q & 3;
  }
  /* The tilt of a world's spin axis to its year's orbit, rad (0..pi/2):
   * how far north and south its sun walks, so the subsolar latitude at
   * each season's middle is +tilt, 0, -tilt, 0. */
  function obliquity(body, sys) {
    var Sim = global.Sim;
    sys = sys || (global.Game && global.Game.sys);
    if (!Sim || !Sim.bodyState || !sys || !sys.root || !body) return 0;
    var so = sunOf(body, sys), host = so.host, ss = Sim.bodyState(so.sun, sys, 0);
    var st = Sim.bodyState(host, sys, 0), sp = ss.pos;
    var r = { x: st.pos.x - sp.x, y: st.pos.y - sp.y, z: st.pos.z - sp.z };
    var v = (ss.vel.x || ss.vel.y || ss.vel.z) ? { x: st.vel.x - ss.vel.x, y: st.vel.y - ss.vel.y, z: st.vel.z - ss.vel.z } : st.vel;
    var h = { x: r.y * v.z - r.z * v.y, y: r.z * v.x - r.x * v.z, z: r.x * v.y - r.y * v.x };
    var hl = Math.sqrt(h.x * h.x + h.y * h.y + h.z * h.z);
    if (!(hl > 0)) return 0;
    var k = spinAxis(body), c = Math.abs((k.x * h.x + k.y * h.y + k.z * h.z) / hl);
    return Math.acos(Math.min(1, c));
  }
  var SEASON_SUN = [1, 0, -1, 0];
  function climateOn(body) {
    /* 'global' is an ordinary world; the two twilight zonings are not. */
    if (!body || body.habitableBand === 'terminator' || body.habitableBand === 'equator') return false;
    if (body.type === 'gasGiant' || body.type === 'iceGiant') return false;
    return !!body.atmosphere;
  }
  /* THE WORLD KEEPS ITS CLOUD. The generator's `cloud` column was tuned to
   * give each type its share of sky (gl.js, the coverage table); climate
   * should move the cloud AROUND a world, not add or take it away. So the
   * multiplier is divided by its own mean over the sphere (at equinox), per
   * world, once - measured before this, the bands alone took a fifth of a
   * tundra's cloud away. gl.js is handed the same divisor (uClimate.y). */
  var CLIM_NORM = new WeakMap();
  function climateNorm(body) {
    if (!climateOn(body)) return 1;
    var hit = CLIM_NORM.get(body);
    if (hit) return hit;
    var N = 600, s = 0, ga = Math.PI * (3 - Math.sqrt(5));
    for (var i = 0; i < N; i++) {
      var z = 1 - (2 * i + 1) / N, r = Math.sqrt(1 - z * z), a = ga * i;
      s += climateRaw(body, { x: r * Math.cos(a), y: r * Math.sin(a), z: z }, 0).wet;
    }
    var m = Math.max(0.2, s / N);
    CLIM_NORM.set(body, m);
    return m;
  }
  /* The climate at a body-fixed unit point `p`, given the season. */
  function climateAtFixed(body, p, subsolar) {
    if (!climateOn(body)) return { wet: 1, stormy: 0 };
    var c = climateRaw(body, p, subsolar);
    c.wet = c.wet / climateNorm(body);
    return c;
  }
  function climateRaw(body, p, subsolar) {
    var T = terrainOf(body), k = spinAxis(body);
    var lat = Math.asin(Math.max(-1, Math.min(1, p.x * k.x + p.y * k.y + p.z * k.z)));
    var elev = elevationAt(body, p);
    var sea = T.ocean > 0.001 ? 1 - smoothstep(T.ocean - SEA_EDGE, T.ocean + SEA_EDGE, elev) : 0;
    var ice = 0;
    if (T.ice > 0.001) {
      var edge = T.ice * (0.85 + 0.30 * elev);
      ice = smoothstep(1 - edge - 0.06, 1 - edge + 0.06, Math.abs(Math.sin(lat)));
    }
    /* Upwind: east is k x p, normalised; the wind comes FROM -sign*east. */
    var ex = k.y * p.z - k.z * p.y, ey = k.z * p.x - k.x * p.z, ez = k.x * p.y - k.y * p.x;
    var el = Math.sqrt(ex * ex + ey * ey + ez * ez) || 1;
    var s = -zonalSign(lat) * K.CL_ORO_STEP / el;
    var up = { x: p.x + ex * s, y: p.y + ey * s, z: p.z + ez * s };
    var ul = Math.sqrt(up.x * up.x + up.y * up.y + up.z * up.z) || 1;
    up.x /= ul; up.y /= ul; up.z /= ul;
    var wetSea = !T.lava && body.type !== 'desert';
    var r = climateWet(lat, subsolar, sea, elev, elevationAt(body, up), T.ocean, ice, wetSea);
    r.sea = wetSea ? sea : 0;             // for the low layer: fog lives over water
    return r;
  }
  /* And at a world-frame unit normal at time t, as sample() is asked -
   * with the day on top of it (dayCycle), which the climate record does
   * not carry: a sounder records the climate, not the afternoon. */
  function climateAt(body, sys, nWorld, t) {
    if (!climateOn(body)) return { wet: 1, stormy: 0 };
    var c = climateAtFixed(body, bodyFixed(body, nWorld, t), subsolarLat(body, sys, t));
    return dayCycle(body, sys, nWorld, t, c);
  }

  /* ---- THE DAY (2026-11-22) ---------------------------------------------
   *
   * Two things a pilot planning a landing would notice, and a satellite
   * loop shows at once: over wet land, towers build through the afternoon
   * and storm by mid-afternoon (the ground heats, the air over it rises);
   * over water and coasts, fog settles in before dawn and burns off by
   * mid-morning. Both by the local sun, so they sweep west round the world
   * with the terminator, as they do.
   *
   * `localHour`: radians from local noon, east of the sun's meridian
   * positive (it is afternoon there: the ground has already turned under
   * the sun), flipped on a world that spins backward. The shader works the
   * same angle out of uSunDir and the axis. */
  function localHour(body, sys, nWorld, t) {
    var Sim = global.Sim;
    sys = sys || (global.Game && global.Game.sys);
    if (!Sim || !Sim.bodyPosition || !sys || !sys.root) return 0;
    var sp = Sim.bodyPosition(sunOf(body, sys).sun, sys, t), bp = Sim.bodyPosition(body, sys, t);
    var s = { x: sp.x - bp.x, y: sp.y - bp.y, z: sp.z - bp.z };
    var k = spinAxis(body);
    var sk = s.x * k.x + s.y * k.y + s.z * k.z, nk = nWorld.x * k.x + nWorld.y * k.y + nWorld.z * k.z;
    var sE = { x: s.x - k.x * sk, y: s.y - k.y * sk, z: s.z - k.z * sk };
    var nE = { x: nWorld.x - k.x * nk, y: nWorld.y - k.y * nk, z: nWorld.z - k.z * nk };
    var east = { x: k.y * sE.z - k.z * sE.y, y: k.z * sE.x - k.x * sE.z, z: k.x * sE.y - k.y * sE.x };
    var h = Math.atan2(nE.x * east.x + nE.y * east.y + nE.z * east.z, nE.x * sE.x + nE.y * sE.y + nE.z * sE.z);
    var retro = body.rotation && body.rotation.period < 0;
    return retro ? -h : h;
  }
  function dayCycle(body, sys, nWorld, t, c) {
    return dayAt_(localHour(body, sys, nWorld, t), c);
  }
  /* The day's part alone, given the hour: skyMap works the hour out of one
   * sun direction for the whole map instead of finding the sun per cell. */
  function dayAt_(h, c) {
    var sea = c.sea || 0;
    var dc = (h - K.DAY_CONV_H) / K.DAY_CONV_W, df = (h - K.DAY_FOG_H) / K.DAY_FOG_W;
    var conv = (1 - sea) * Math.exp(-dc * dc) * smoothstep(0.6, 1.2, c.wet);
    return { wet: c.wet * (1 + K.DAY_CONV_WET * conv), stormy: c.stormy + K.DAY_CONV_STORM * conv,
             sea: c.sea, fog: sea * Math.exp(-df * df), hour: h };
  }

  /* ---- THE SKY AS A MAP (2026-11-22, the scanner's WEATHER layer) -------
   *
   * Astra: "weather data should be shown in the planetary scan view" - a
   * live layer and a forecast. The whole sky of a world at time t, at the
   * body-fixed unit directions `dirs` (the scanner's cells, coarsened):
   * what sample() says at each, with the same climate and the same day, so
   * the map agrees with the clouds out of the canopy. Two savings make it
   * a map rather than sixteen thousand calls down the porthole's path: the
   * sun is found once (localHour finds it per call), and the climate's slow
   * part (climateAtFixed, two terrain lookups) is kept for this `dirs`
   * until the sun's latitude moves a tenth of a degree. A FORECAST is the
   * same map at a later t: the weather is a function of the clock, so it
   * is exact - the sounder's grade is what limits how far ahead you may
   * look, not the arithmetic. Float32Arrays cloud, storm and low (stratus
   * and fog), and the cyclones (body-fixed centres, as Weather.cyclones). */
  var SKY_CACHE = new WeakMap();
  function skyMap(body, sys, t, dirs) {
    var GL = global.GLWorld, Sim = global.Sim, air = body && body.atmosphere;
    if (!air || !GL || !GL.spinOf || !dirs || !dirs.length) return null;
    var sp = GL.spinOf(body, t), seed = hashSeed(body.id), cover0 = air.cloud || 0;
    var k = spinAxis(body), ph = spinPhase(body, t), on = climateOn(body);
    var sub = on ? subsolarLat(body, sys, t) : 0;
    var hit = SKY_CACHE.get(dirs), i;
    if (!hit || hit.body !== body || Math.abs(hit.sub - sub) > 0.0017) {
      var cl = new Array(dirs.length);
      for (i = 0; i < dirs.length; i++) cl[i] = on ? climateAtFixed(body, dirs[i], sub) : null;
      hit = { body: body, sub: sub, clim: cl };
      SKY_CACHE.set(dirs, hit);
    }
    /* The sun, once: its direction across the equator, and east of that. */
    var sE = null, east = null;
    if (on && Sim && Sim.bodyPosition && sys && sys.root) {
      var so = Sim.bodyPosition(sunOf(body, sys).sun, sys, t), bo = Sim.bodyPosition(body, sys, t);
      var s = { x: so.x - bo.x, y: so.y - bo.y, z: so.z - bo.z }, sk = s.x * k.x + s.y * k.y + s.z * k.z;
      sE = { x: s.x - k.x * sk, y: s.y - k.y * sk, z: s.z - k.z * sk };
      east = { x: k.y * sE.z - k.z * sE.y, y: k.z * sE.x - k.x * sE.z, z: k.x * sE.y - k.y * sE.x };
    }
    var retro = body.rotation && body.rotation.period < 0;
    var n = dirs.length, cloud = new Float32Array(n), storm = new Float32Array(n), low = new Float32Array(n);
    var cover = new Float32Array(n), cys = sp.cyclones || [];
    for (i = 0; i < n; i++) {
      var nW = rotAbout(dirs[i], k, ph), c = hit.clim[i];
      if (c && sE) {
        var nk = nW.x * k.x + nW.y * k.y + nW.z * k.z;
        var ex = nW.x - k.x * nk, ey = nW.y - k.y * nk, ez = nW.z - k.z * nk;
        var h = Math.atan2(ex * east.x + ey * east.y + ez * east.z, ex * sE.x + ey * sE.y + ez * sE.z);
        c = dayAt_(retro ? -h : h, c);
      }
      var r = sample(nW, sp, seed, cover0, c);
      cloud[i] = r.cloud; storm[i] = r.storm; low[i] = r.low;
      /* dirs are body-fixed, the frame the cyclones' centres are in. */
      var band = cys.length && sp.ax ? cycloneBand(dirs[i], cys, sp.ax) : 0;
      cover[i] = 1 - (1 - r.cloud) * (1 - 0.5 * r.low) * (1 - band);
    }
    return { cloud: cloud, storm: storm, low: low, cover: cover, cyclones: cys, t: t };
  }

  /* ---- CLOUD COVER, AND THE CYCLONES AS CLOUD (2026-12-12) ----------------
   * Astra's playtest of the scanner's WEATHER layer: it read as Doppler
   * radar - rain - and she wants CLOUDS, cyclones as spirals of them, so a
   * pilot can tell at a glance whether a world is calm enough to land on.
   * The deck the noise field cuts (sample's `cloud`) is already there; what
   * a storm adds to it is a wetter field, which on a world that is cloudy
   * anyway fills in white and on a dry one may not cross the cut at all -
   * so the spiral came and went with the world, not with the storm.
   *
   * So `cover` is the fraction of sky a satellite would call cloud: the
   * deck, the low layer under it at half weight (stratus seen from above
   * is grey, not white), and each cyclone's arms laid on top as cloud in
   * their own right - the same log spiral, arm count and pitch cycloneAt
   * winds the wetness with, so the bands sit where the rain under them is.
   * A tropical eye is clear. One extra loop over at most CY_MAX storms per
   * sky cell, inside skyMap, which Survey.skyNow already holds a game
   * minute - nothing new per frame. */
  function cycloneBand(nb, cys, ax) {
    var clear = 1;
    for (var i = 0; i < cys.length; i++) {
      var cy = cys[i], c = cy.c;
      var cd = nb.x * c.x + nb.y * c.y + nb.z * c.z;
      var d2 = 2 * (1 - cd), r2 = cy.r * cy.r;
      if (d2 > 9 * r2) continue;
      var g = Math.exp(-d2 / r2);
      var kc = ax.x * c.x + ax.y * c.y + ax.z * c.z;
      var nx = ax.x - c.x * kc, ny = ax.y - c.y * kc, nz = ax.z - c.z * kc;
      var nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      var wx = c.y * nz - c.z * ny, wy = c.z * nx - c.x * nz, wz = c.x * ny - c.y * nx;
      var phi = Math.atan2(nb.x * wx + nb.y * wy + nb.z * wz, nb.x * nx + nb.y * ny + nb.z * nz);
      var u = Math.max(0.05, Math.sqrt(d2) / cy.r);
      var arm = 0.5 + 0.5 * Math.cos(K.CY_ARMS * (phi + (cy.twist < 0 ? -1 : 1) * K.CY_SPIRAL * Math.log(u)));
      /* How much storm it is: a young or dying low is a wisp. */
      var s = Math.max(0, Math.min(1, cy.wet / K.CY_MID_WET));
      var eyeG = cy.eye > 0 ? cy.eye * Math.exp(-d2 / (r2 * K.CY_EYE * K.CY_EYE)) : 0;
      var b = Math.min(1, 1.3 * g) * (0.2 + 0.8 * arm) * s * (1 - 0.95 * eyeG);
      clear *= 1 - Math.max(0, Math.min(1, b));
    }
    return 1 - clear;
  }

  /* ---- what it is doing over a place ------------------------------------
   *
   * WIND COMES OUT OF THE FIELD, not out of a second random number. Air
   * runs along the pressure contours rather than down them — that is what
   * makes weather rotate instead of simply filling in — so the direction
   * here is the cloud field's gradient turned ninety degrees, and the
   * strength is how steep that gradient is plus whatever the storm is
   * adding. Two extra lookups, and the result is that the wind at a pad
   * agrees with the shape of the cloud you can see over it. */
  var WIND_BASE = 2.2;         // m/s of ordinary air movement
  var WIND_GRAD = 120;         // m/s per unit of field gradient
  var WIND_STORM = 26;         // m/s at the heart of a cell

  function report(port, sys, t) {
    var Sim = global.Sim, GL = global.GLWorld;
    var host = port && port.parentBody;
    if (!host || !Sim || !GL || !GL.spinOf) return null;
    var air = host.atmosphere;
    /* No air, no weather — and saying "clear" about a vacuum is a lie of
     * exactly the kind this file exists to avoid. */
    if (!air) return { airless: true, cloud: 0, storm: 0, wind: 0, gust: 0 };

    var sp = GL.spinOf(host, t);
    var seed = hashSeed(host.id);
    var lat = port.lat || 0, lon = port.lon || 0;

    function normalAt(la, lo) {
      var off = Sim.surfaceOffset(host, { lat: la, lon: lo, elevation: 0 }, t);
      var p = off.pos, len = Math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z);
      return { x: p.x / len, y: p.y / len, z: p.z / len };
    }

    var nHere = normalAt(lat, lon);
    var here = sample(nHere, sp, seed, air.cloud, climateAt(host, sys, nHere, t));
    /* A degree either way, which is a few hundred kilometres — the scale
     * the field actually varies on. A finer step measures rounding. */
    var d = 0.9 * Math.PI / 180;
    var dLon = sample(normalAt(lat, lon + d), sp, seed, air.cloud).raw -
               sample(normalAt(lat, lon - d), sp, seed, air.cloud).raw;
    var dLat = sample(normalAt(Math.max(-1.5, Math.min(1.5, lat + d)), lon), sp, seed, air.cloud).raw -
               sample(normalAt(Math.max(-1.5, Math.min(1.5, lat - d)), lon), sp, seed, air.cloud).raw;
    var grad = Math.sqrt(dLon * dLon + dLat * dLat);
    /* Along the contour, not down it. The sign flips across the equator
     * for the same reason it does on Earth. */
    var sign = lat < 0 ? -1 : 1;
    var dir = Math.atan2(-dLat * sign, dLon * sign);

    var wind = WIND_BASE + grad * WIND_GRAD + here.storm * WIND_STORM;
    return {
      airless: false,
      cloud: here.cloud,
      storm: here.storm,
      wind: wind,
      gust: wind * (1 + here.storm * 1.1),
      /* Bearing the wind comes FROM, in degrees, which is the convention
       * every pilot in the world reads. */
      from: ((-dir * 180 / Math.PI) + 540) % 360,
      vis: Math.max(0, 1 - here.cloud * 0.45 - here.storm * 0.75)
    };
  }

  /* One line a port can say out loud. */
  function describe(r) {
    if (!r) return '';
    if (r.airless) return 'no air';
    var sky = r.storm > 0.45 ? 'storm over the field'
            : r.storm > 0.12 ? 'squalls'
            : r.cloud > 0.75 ? 'overcast'
            : r.cloud > 0.35 ? 'broken cloud'
            : r.cloud > 0.10 ? 'scattered cloud'
            : 'clear';
    var w = 'wind ' + Math.round(r.wind) + ' m/s from ' +
            ('00' + Math.round(r.from / 10) * 10).slice(-3);
    if (r.gust > r.wind * 1.25) w += ', gusting ' + Math.round(r.gust);
    var v = r.vis > 0.7 ? '' : r.vis > 0.4 ? '  ·  visibility fair'
          : r.vis > 0.2 ? '  ·  visibility poor' : '  ·  visibility bad';
    return sky + '  ·  ' + w + v;
  }

  /* ---- and what it is like where the SHIP is -----------------------------
   *
   * The deck is not at the ground and it is not at the top of the air. It
   * sits in a band a few scale heights up, which is what makes flying down
   * through it a thing that happens at a particular moment rather than a
   * fade you are always halfway through. Below the band you are under the
   * weather and it can rain on you; inside it you are in cloud; above it
   * you are looking down at the top of it, which is what you see from
   * orbit.
   *
   * Fractions of `top` rather than of the radius, because `top` is already
   * twelve scale heights — so a thick world's deck is high and a thin
   * one's is low without a second table to keep in step. */
  var DECK_LO = 0.10, DECK_HI = 0.26;

  /* ---- THE CLOUD HAS A BODY (2026-11-22) ---------------------------------
   *
   * Astra: "if you go down through a storm, that should be obvious in the
   * weather changing and the view going from clear to reduced visibility as
   * the density of the cloud increases... layers of transparency and
   * opacity and density from the highest place you'd find clouds down to
   * nearly sea level on worlds which can host them." And it must not cost
   * the RX 540 much: so not a raymarch, but three layers stacked in the
   * column over a place, each a density that rises and falls through its
   * own height, all from the lookups sample() has already made:
   *
   *   THE LOW LAYER, stratus and fog, from just off the ground to 4.5% of
   *     the air's height: sample().low, which is where the air is wet and
   *     over water.
   *   THE DECK, from DECK_LO to DECK_HI as before, thin at its ragged edges
   *     and solid inside (sample().thick), densest in its middle.
   *   THE STORM, which is the deck grown: a storm cell's base sinks toward
   *     the ground (the rain shaft) and its top climbs to TOWER_TOP (the
   *     anvil), and it is denser throughout.
   *
   * Fractions of `top`, like the deck. `column(here, a)` is the density at
   * height fraction `a`, 0..1, and how much cloud lies ABOVE it (an
   * optical depth, so the light under a storm can go dark); `vis` is how
   * far you can see in it, 1 clear to about 0 in the heart of a cell. */
  var LOW_BASE = 0.004, LOW_TOP = 0.045, TOWER_BASE = 0.03, TOWER_TOP = 0.36, LAYER_EDGE = 0.015;
  function slab(a, lo, hi, e) {
    return smoothstep(lo - e, lo + e, a) * (1 - smoothstep(hi - e, hi + e, a));
  }
  function deckSpan(here) {
    var s = here.storm || 0;
    return { lo: DECK_LO + (TOWER_BASE - DECK_LO) * s, hi: DECK_HI + (TOWER_TOP - DECK_HI) * s };
  }
  function column(here, a) {
    var sp = deckSpan(here);
    /* THE SHAPE OF A DESCENT (2026-11-22, measured). The first cut made
     * the deck `deckD * bulge` and clipped at 1, and a storm's deckD is
     * 1.8 - so from the anvil to the base the probe read density 1.00 the
     * whole way, the same grey wall at 38 km and at 7. The point of the
     * request was the gradient. So: a strength that tops out at 1 in a
     * storm's core (0.55 in an ordinary deck), times a profile that is
     * thin at the anvil, densest about 40% of the way up, and half as
     * thick again at the base: clear, haze, wall, thinning, out. */
    var u = Math.max(0, Math.min(1, (a - sp.lo) / Math.max(1e-6, sp.hi - sp.lo)));
    var shape = u < 0.4 ? 0.5 + 0.5 * smoothstep(0, 0.4, u)
                        : 1 - 0.75 * smoothstep(0.4, 1, u);
    var deckD = (here.cloud || 0) * (0.30 + 0.70 * (here.thick || 0)) * (1 + 0.8 * (here.storm || 0));
    var strength = (here.cloud || 0) * (0.30 + 0.70 * (here.thick || 0)) * (0.55 + 0.45 * (here.storm || 0));
    var dMain = strength * shape * slab(a, sp.lo, sp.hi, LAYER_EDGE);
    var dLow = 0.75 * (here.low || 0) * slab(a, LOW_BASE, LOW_TOP, LAYER_EDGE * 0.5);
    var d = Math.max(dMain, dLow);
    /* What lies above: the share of each layer's height that is over you,
     * times its density - a crude optical depth, enough to darken. */
    var aboveMain = deckD * Math.max(0, Math.min(1, (sp.hi - Math.max(a, sp.lo)) / (sp.hi - sp.lo)));
    var aboveLow = 0.75 * (here.low || 0) * Math.max(0, Math.min(1, (LOW_TOP - Math.max(a, LOW_BASE)) / (LOW_TOP - LOW_BASE)));
    var tau = aboveMain * 2.2 + aboveLow * 0.8;
    return { density: d, tau: tau, deckLo: sp.lo, deckHi: sp.hi,
             /* How far you can see, in the cloud: thick cloud is a wall. */
             vis: Math.exp(-3.2 * d) };
  }

  /* ---- rain, snow or ash (2026-11-10) -----------------------------------
   *
   * Astra: "storms which rain, snow and thunder/lightning as viewed from on
   * the surface of a planet."
   *
   * WHAT FALLS IS DECIDED BY THE GROUND IT FALLS ON, because that is the
   * one thing about a world the picture has already committed to: snow
   * lands where the ice cap is PAINTED, so flying from a green coast into
   * the white at the top of the world turns the rain to snow at the line
   * you can see out of the window, and a tidally locked world's night side
   * snows for the same reason its night side is white. Over lava, what
   * falls is ash, which is not weather being clever - a molten world's deck
   * is not made of water and should not arrive as though it were.
   *
   * These are FRACTIONS of what is falling, not extra precipitation:
   * `rain` stays the whole of it, and snow + ash take their share of it.
   * One number for how hard it is coming down, three for what it is. */
  function precipKind(body, sys, nWorld, t) {
    var T = terrainOf(body);
    if (T.lava) return { snow: 0, ash: 1 };
    if (!(T.ice > 0.001) && !body.habitableBand) return { snow: 0, ash: 0 };
    var sunB = null;
    if (body.habitableBand === 'terminator' && global.Sim && global.Sim.bodyPosition && sys && sys.root) {
      var Sim = global.Sim;
      var sp = Sim.bodyPosition(sunOf(body, sys).sun, sys, t), bp = Sim.bodyPosition(body, sys, t);
      var d = { x: sp.x - bp.x, y: sp.y - bp.y, z: sp.z - bp.z };
      var dl = Math.sqrt(d.x * d.x + d.y * d.y + d.z * d.z) || 1;
      sunB = bodyFixed(body, { x: d.x / dl, y: d.y / dl, z: d.z / dl }, t);
    }
    var g = terrainAt(body, bodyFixed(body, nWorld, t), sunB);
    /* The cap's own edge, softened: the shader fades ice in over a band,
     * and the snow line has no business being sharper than the ice is. */
    return { snow: smoothstep(0.22, 0.62, g.ice), ash: 0 };
  }

  /* How much daylight at a place: the sun's height over the local vertical
   * `n` (unit, world) at world position `pos`, eased through twilight - the
   * same ramp the ground sky's `day` uses (gl.js overcastFor). */
  function dayAt(n, pos, sys, t) {
    var Sim = global.Sim;
    if (!Sim || !Sim.bodyPosition || !sys || !sys.root || !pos) return 1;
    var sp = Sim.bodyPosition(sunAtPos(pos, sys, t), sys, t);
    var d = { x: sp.x - pos.x, y: sp.y - pos.y, z: sp.z - pos.z };
    var l = Math.sqrt(d.x * d.x + d.y * d.y + d.z * d.z) || 1;
    return smoothstep(-0.10, 0.26, (n.x * d.x + n.y * d.y + n.z * d.z) / l);
  }
  function aloft(ship, sys, t) {
    var Sim = global.Sim, GL = global.GLWorld;
    if (!ship || !Sim || !Sim.atmosphereContext || !GL || !GL.spinOf) return null;
    var atmo = Sim.atmosphereContext(ship.pos, sys, t);
    if (!atmo) return null;
    var body = atmo.body, air = body.atmosphere;
    if (!air || !(air.cloud > 0)) return null;

    var dx = ship.pos.x - atmo.pos.x, dy = ship.pos.y - atmo.pos.y,
        dz = ship.pos.z - atmo.pos.z;
    var r = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (!(r > 1e-9)) return null;
    var alt = r - body.radius;
    var n = { x: dx / r, y: dy / r, z: dz / r };

    var here = sample(n, GL.spinOf(body, t), hashSeed(body.id), air.cloud, climateAt(body, sys, n, t));
    /* The deck as this place has it: a storm's base sinks and its top
     * climbs (column, above), so the rain starts lower under a storm and
     * the tops are higher over one. */
    var col = column(here, alt / air.top), span = deckSpan(here);
    var lo = air.top * span.lo, hi = air.top * span.hi;

    /* UNDER THE DECK IS UNDER THE DECK, all the way to the ground.
     *
     * The first version faded this out as you descended, on some notion of
     * the weather thinning — which is precisely backwards and was obvious
     * the moment it was flown: five kilometres up under a solid overcast
     * reported rain 0.03 and gloom 0.04, a sunny afternoon beneath a sky
     * that was black. What thins is the cloud ABOVE you, so the only fade
     * is at the top: full below the deck, gone a little way above it. */
    /* Gone by the very top (2026-11-22): with the deck at a few km "a
     * little way above" was 40% more height and harmless; over a storm's
     * 41 km anvil it put rain on the glass at 48 km, in clear air above
     * the cloud. Rain comes out of the top part of a cloud, not above it. */
    var below = 1 - smoothstep(hi * 0.85, hi, alt);
    var kind = precipKind(body, sys, n, t);

    /* And in the murk, which is its own state: the window fills and you
     * fly on instruments. Not in-or-out any more (2026-11-22): the
     * column's density at your height, so a descent through a storm goes
     * clear, thin anvil, the dense heart, thinner toward the base, then
     * out under it into the rain - and a fog bank near the sea is murk
     * of its own. */
    return {
      body: body, alt: alt, deckLo: lo, deckHi: hi,
      cloud: here.cloud, storm: here.storm, low: here.low,
      inCloud: col.density,
      density: col.density,
      vis: col.vis,
      /* Daylight here, 0..1, so the murk is grey by day and black by night
       * (the sun's height over this spot, eased through the twilight). */
      day: dayAt(n, ship.pos, sys, t),
      /* Rain falls out of the bottom of the deck, and only from cloud
       * thick enough to be raining out of. */
      rain: Math.max(0, here.cloud - 0.25) / 0.75 *
            (0.35 + 0.65 * here.storm) * below,
      /* How much of the daylight is kept off you: the cloud ABOVE you, as
       * an optical depth, so the light goes as you descend into a storm
       * and comes back a little under its base, not all at once at the top. */
      gloom: Math.min(0.97, (0.55 + 0.45 * here.storm) * (1 - Math.exp(-1.3 * col.tau))),
      /* What that fall is made of, as fractions of it. */
      snow: kind.snow, ash: kind.ash
    };
  }

  /* How much daylight a deck of this cover and storm keeps off the ground.
   * One formula for the canopy's wash (aloft) and the ground sky
   * (overhead), so a cockpit and a camera on the street cannot disagree
   * about how dark it is. */
  function gloomOf(here) { return here.cloud * (0.55 + 0.45 * here.storm); }

  /* ---- and over a place on the GROUND (2026-11-03) -----------------------
   *
   * The ground sky (gl.js drawGroundSky) had no weather in it: the sea
   * polish took the cloud film off the ground round your feet below 3 km of
   * eye height, which was right, and that left an overcast day looking
   * clear from the street. This is what that sky asks: the cover and the
   * storm overhead, at the local vertical `up` (unit, world) of a point on
   * `body` at time t - the same sample() the planet is painted with and a
   * port's report reads, so the broken cloud over a pad is the broken
   * cloud the forecast names. Null on an airless world or one with no
   * weather at all; nothing is invented for it. `deck` is the height of
   * the deck's base, km, for the ceiling; `phase` is the field's own clock
   * (spinOf's weather), so the underside drifts as the field does. */
  function overhead(body, up, t, sys) {
    var GL = global.GLWorld;
    var air = body && body.atmosphere;
    if (!air || !(air.cloud > 0) || !up || !GL || !GL.spinOf) return null;
    var sp = GL.spinOf(body, t);
    if (!sp || !sp.ax) return null;            // a stand-in GL layer (tests) has no spin to give
    var here = sample(up, sp, hashSeed(body.id), air.cloud, climateAt(body, sys, up, t));
    return { cloud: here.cloud, storm: here.storm, gloom: gloomOf(here),
             deck: air.top * DECK_LO, phase: sp.weather };
  }

  /* Does this port have weather worth mentioning at all? An orbital clamp
   * is not in anybody's air. */
  function hasWeather(port) {
    return !!(port && port.parentBody && port.parentBody.atmosphere &&
              (port.surface || port.underground));
  }

  /* ---- the storm clock ---------------------------------------------------
   *
   * Astra, 2026-10-14: lightning should flash "at a more random-looking
   * pace", on "a long enough pattern that isn't gonna be made out to repeat,
   * but one which eventually does repeat", and it should "look more like a
   * real storm".
   *
   * WHAT WAS WRONG WAS THE METRONOME. Time was cut into fixed 0.9 s slots
   * and every stroke began at the top of its slot, so however many cells
   * fired and however hard, the sky kept a perfect 0.9 s beat. That reads as
   * a strobe with a storm texture on it. Three things fix it, and all three
   * are things real lightning does:
   *
   *   1. STROKES SLIDE OFF THE GRID. A per-cell, per-slot offset moves the
   *      leader anywhere in its slot, so the beat disappears. A stroke that
   *      starts late has to be allowed to finish after its slot ends, which
   *      is why the shader evaluates the PREVIOUS slot as well as the
   *      current one and takes whichever is brighter — without that, every
   *      late stroke is cut off mid-flash at the boundary, which is the
   *      metronome again wearing a different hat.
   *
   *   2. STORMS BURST AND THEN GO QUIET. A cell's firing threshold is
   *      modulated by four slow rhythms, so it has active spells and lulls
   *      instead of a flat rate. Real inter-flash intervals are roughly
   *      exponential — lots of short gaps, occasional long silences — and
   *      clustering a uniform draw is the cheap way to get that shape
   *      without computing a Poisson process per cell per frame.
   *
   *   3. A FLASH IS SEVERAL STROKES. A leader, a return, and sometimes a
   *      third, at hashed gaps rather than a fixed 0.22. The flicker is most
   *      of what the eye reads as lightning rather than as a lamp.
   *
   * AND IT REPEATS, EXACTLY, ON PURPOSE. The four rhythms have periods of
   * 419, 557, 683 and 811 slots — co-prime, so they only realign after
   * their product. That is 1.293e11 slots, and at 0.9 s a slot the whole
   * sky repeats after about 3,700 years of sim time. Astra asked for a
   * pattern that eventually repeats and cannot be caught repeating; this is
   * that, with the number written down instead of hoped for.
   *
   * The periods are minutes, not seconds — 6 to 12 of them — because that
   * is how long a cell actually takes to wax and wane. Picked as primes in
   * that band rather than for their size.
   *
   * Nothing here holds state, like everything else in this file: the sky at
   * time t is a function of t, so flying away and coming back finds the same
   * storm mid-flash rather than a fresh one. */
  var FLASH_RHYTHMS = [419, 557, 683, 811];     // slots; co-prime on purpose
  var FLASH_CYCLE = FLASH_RHYTHMS.reduce(function (a, b) { return a * b; }, 1);

  /* Three small numbers from one slot index.
   *
   * MATH.IMUL, NOT A PRODUCT IN A DOUBLE. The previous version multiplied
   * the slot index by 374761393 and claimed to be exact "for any bucket a
   * career will ever reach". It was not: 0.9 s slots reach 2^53 / 374761393
   * at about eight months of sim time, after which the salt quietly starts
   * losing low bits and the storms go subtly periodic — the exact failure
   * this function exists to prevent, hiding inside the function. imul keeps
   * every step in int32, so it is exact for every slot in the cycle above
   * no matter how long anybody flies. */
  function salt32(n, k) {
    /* n can exceed 2^31, so it is split rather than coerced. Both halves
     * are integers below 65536 and exact. */
    var lo = n % 65536, hi = Math.floor(n / 65536) % 65536;
    var h = Math.imul(lo ^ Math.imul(k, 0x9e3779b1), 0x85ebca6b);
    h ^= Math.imul(hi + k, 0xc2b2ae35);
    h ^= h >>> 15; h = Math.imul(h, 0x2545f491); h ^= h >>> 13;
    return ((h >>> 0) % 1000003) / 1000003;
  }

  function saltOf(n) { return [salt32(n, 1), salt32(n, 2), salt32(n, 3)]; }

  /* Everything the picture needs to draw this instant's lightning. gl.js
   * hands the lot straight to uniforms; the suite checks it without a GPU. */
  function stormClock(t) {
    var exact = t / K.FLASH_BUCKET;
    var slot = Math.floor(exact);
    var n = ((slot % FLASH_CYCLE) + FLASH_CYCLE) % FLASH_CYCLE;
    var back = ((n - 1) % FLASH_CYCLE + FLASH_CYCLE) % FLASH_CYCLE;
    var slow = [];
    for (var i = 0; i < FLASH_RHYTHMS.length; i++) {
      /* Off the REDUCED index, so the rhythms wrap with the cycle and the
       * repeat is exact rather than approximate. */
      slow.push(TAU * (n % FLASH_RHYTHMS[i]) / FLASH_RHYTHMS[i]);
    }
    return {
      slot: slot, n: n,
      salt: saltOf(n),
      saltPrev: saltOf(back),
      phase: exact - slot,          // 0..1, and exact: it shapes the stroke
      slow: slow
    };
  }

  /* ---- THE GROUND UNDER THE WEATHER (2026-10-25) -------------------------
   *
   * Where a world's seas and ice caps are, on the CPU, by the same
   * arithmetic gl.js paints them with. Astra: "water where there's water on
   * the surface" - so a survey's water has to sit under the seas you can
   * see from orbit, which means asking the picture rather than inventing a
   * second coastline. Moved here from gl.js (which reads it back) for the
   * same reason the forecast lives here: one copy, two languages.
   *
   * `ocean` is a sea LEVEL against the elevation field, not a percentage -
   * fbm sits around 0.5, so 0.5 is roughly half drowned and 0.72 is mostly
   * water. A gas or ice giant has no surface to flood and no pole to
   * freeze. A molten world's sea is lava: `lava` says so, and the survey
   * does not count it as water. */
  var TERRAIN = {
    molten:   { ocean: 0.52, sea: '#ff7a2e', ice: 0.00, lava: true },
    rocky:    { ocean: 0.00, sea: '#000000', ice: 0.04 },
    desert:   { ocean: 0.16, sea: '#8f6a3a', ice: 0.07 },   // dry basins
    terran:   { ocean: 0.55, sea: '#2a5c93', ice: 0.16 },
    ocean:    { ocean: 0.78, sea: '#1f5586', ice: 0.13 },
    tundra:   { ocean: 0.38, sea: '#3f6a86', ice: 0.34 },
    iceball:  { ocean: 0.10, sea: '#8fb8cc', ice: 0.62 },
    iceGiant: { ocean: 0.00, sea: '#000000', ice: 0.00 },
    gasGiant: { ocean: 0.00, sea: '#000000', ice: 0.00 }
  };
  var NO_TERRAIN = { ocean: 0, sea: '#000000', ice: 0 };
  function terrainOf(b) { return TERRAIN[b && b.type] || NO_TERRAIN; }

  /* The world's pole, as gl.js spinOf builds it (and Rings.ringFrame, and
   * sim.js's pads): +z tipped about x by the tilt, turned by `az` on a
   * locked world. */
  function spinAxis(body) {
    var rot = body.rotation, tilt = rot ? rot.tilt : 0, az = (rot && rot.az) || 0;
    return { x: Math.sin(tilt) * Math.sin(az), y: -Math.sin(tilt) * Math.cos(az), z: Math.cos(tilt) };
  }
  function spinPhase(body, t) {
    var rot = body.rotation;
    var period = (rot && rot.period) ? rot.period : 86400;
    return (rot ? rot.phase : 0) + (TAU / period) * t;
  }
  /* A world direction at time t into the world's own body-fixed frame -
   * the shader's spinAbout(n, uSpinAxis, -uSpinPhase). */
  function bodyFixed(body, d, t) {
    var k = spinAxis(body), a = -spinPhase(body, t);
    var c = Math.cos(a), s = Math.sin(a), kd = k.x * d.x + k.y * d.y + k.z * d.z;
    return { x: d.x * c + (k.y * d.z - k.z * d.y) * s + k.x * kd * (1 - c),
             y: d.y * c + (k.z * d.x - k.x * d.z) * s + k.y * kd * (1 - c),
             z: d.z * c + (k.x * d.y - k.y * d.x) * s + k.z * kd * (1 - c) };
  }
  /* THE MAGNETIC AXIS (2026-11-10). world = the spin axis leaned `tilt`
   * toward azimuth `az` (in the basis built from world y, or x near the
   * pole) carried round by the phase - the aurora's axis in gl.js
   * (GL.magAxis, which a test holds equal to this). magneticAxis is the
   * same thing in the body-fixed frame, which does not change with time:
   * the frame the survey's cells and the terrain are in. null = no field. */
  function magAxisWorld(mag, ax, phase) {
    var h = Math.abs(ax.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
    var e1 = { x: h.y * ax.z - h.z * ax.y, y: h.z * ax.x - h.x * ax.z, z: h.x * ax.y - h.y * ax.x };
    var l = Math.sqrt(e1.x * e1.x + e1.y * e1.y + e1.z * e1.z) || 1;
    e1 = { x: e1.x / l, y: e1.y / l, z: e1.z / l };
    var e2 = { x: ax.y * e1.z - ax.z * e1.y, y: ax.z * e1.x - ax.x * e1.z, z: ax.x * e1.y - ax.y * e1.x };
    var ct = Math.cos(mag.tilt), st = Math.sin(mag.tilt);
    var ca = Math.cos(mag.az + phase), sa = Math.sin(mag.az + phase);
    return { x: ax.x * ct + (e1.x * ca + e2.x * sa) * st,
             y: ax.y * ct + (e1.y * ca + e2.y * sa) * st,
             z: ax.z * ct + (e1.z * ca + e2.z * sa) * st };
  }
  function magneticAxis(body) {
    var mag = body && body.magnetosphere;
    if (!mag) return null;
    var w0 = magAxisWorld(mag, spinAxis(body), spinPhase(body, 0));
    return bodyFixed(body, w0, 0);
  }
  /* The elevation field at a body-fixed unit direction: the shader's
   * terrain block, line for line (gl.js FRAG, "---- terrain"). */
  function elevationAt(body, p) {
    var sd = hashSeed(body.id);
    var x = p.x * 2.6 + sd, y = p.y * 2.6 + sd, z = p.z * 2.6 + sd;
    var e = fbm(x, y, z);
    var e2 = fbm(x * 0.55 + e * 1.4, y * 0.55 + e * 1.4, z * 0.55 + e * 1.4);
    return e + (e2 - e) * 0.45;
  }
  /* What the picture shows at a body-fixed direction: `sea` and `ice` are
   * 0..1 as the shader blends them, `elev` the field. `sunB` is the star's
   * direction in the same frame, needed only for a tidally locked world,
   * whose ice is its night side rather than its poles. */
  /* The sea's soft edge, in elevation units, either side of the level:
   * the shader's smoothstep(uOcean - 0.035, uOcean + 0.035). Named so the
   * inland-port test (dryAt, below) reads the same edge the picture does. */
  var SEA_EDGE = 0.035;
  function terrainAt(body, p, sunB) {
    var T = terrainOf(body), elev = elevationAt(body, p);
    var sea = T.ocean > 0.001 ? 1 - smoothstep(T.ocean - SEA_EDGE, T.ocean + SEA_EDGE, elev) : 0;
    var ice = 0, k = spinAxis(body);
    var band = body.habitableBand;
    if (band === 'terminator') {
      if (sunB) {
        var ndl = p.x * sunB.x + p.y * sunB.y + p.z * sunB.z;
        ice = 1 - smoothstep(-0.34, -0.10, ndl + (elev - 0.5) * 0.16);
      }
    } else if (band === 'equator') {
      var blat = Math.abs(p.x * k.x + p.y * k.y + p.z * k.z);
      ice = smoothstep(0.34, 0.58, blat + (elev - 0.5) * 0.12);
    } else if (T.ice > 0.001) {
      var lat = Math.abs(p.x * k.x + p.y * k.y + p.z * k.z);
      var edge = T.ice * (0.85 + 0.30 * elev);
      ice = smoothstep(1 - edge - 0.06, 1 - edge + 0.06, lat);
    }
    var bio = biomeAt(body, p, elev, sea, ice, sunB);
    return { elev: elev, sea: sea, ice: ice, lava: !!T.lava, biome: bio.name, bio: bio };
  }

  /* ---- IS THIS GROUND DRY ENOUGH TO DIG IN? (2026-11-02) -----------------
   *
   * Astra: "placement needs to not ignore coastlines. All planetside ports
   * should be set up far enough inland that no underground geometry
   * protrudes into the water." generate.js placeInland asks this, over
   * every sample of a port's footprint.
   *
   * WATER IS WATER: a sea under an ice cap is still a sea, so ice does not
   * enter into it - only the elevation against sea level does. LAVA is no
   * better to dig under than water. A DESERT's "sea" is a dry basin the
   * picture paints as salt flat (biomeName), not water, and is ground.
   *
   * THE MARGIN IS THE SHADER'S, NOT A GUESS. The picture's coast is this
   * field plus gl.js's ground-detail nudge (GD.elev times a brightness
   * normalised into [-0.5, 0.5] by construction: every octave's value noise
   * is 0..1, centred and divided by the sum of the amplitudes), so the
   * nudge can never exceed GD.elev / 2 = 0.010. Land at SEA_EDGE + that
   * above sea level is dry in the picture at every altitude, whatever the
   * crinkle does - the worst case, proven rather than sampled. COAST_SLACK
   * is the rest: the CPU field over the gap between two samples (its
   * steepest measured slope, 5.4e-4 per km over 176 ports in 40 seeds,
   * times a sample spacing under 0.2 km, is 1e-4) rounded up tenfold. */
  var DIG_NUDGE = 0.010, COAST_SLACK = 0.001;
  var DIG_MARGIN = SEA_EDGE + DIG_NUDGE + COAST_SLACK;
  /* Elevation the ground has to clear, or null on a world with nothing
   * wet to keep out of. */
  function digFloor(body) {
    var T = terrainOf(body);
    if (!(T.ocean > 0.001)) return null;
    if (body && body.type === 'desert') return null;
    return T.ocean + DIG_MARGIN;
  }
  function dryAt(body, p) {
    var f = digFloor(body);
    return f === null || elevationAt(body, p) >= f;
  }
  /* A pad's latitude and longitude to the body-fixed direction terrainAt
   * reads - sim.js surfaceOffset at the world's rest phase: the equatorial
   * frame, tipped about x by the tilt, turned about z by `az`. The spin
   * phase drops out, because bodyFixed undoes exactly the turn that
   * surfaceOffset adds. ground.test holds this to Sim. */
  function padDir(body, lat, lon) {
    var rot = body.rotation || {}, tilt = rot.tilt || 0, az = rot.az || 0;
    var cl = Math.cos(lat), x = cl * Math.cos(lon), y = cl * Math.sin(lon), z = Math.sin(lat);
    var ct = Math.cos(tilt), st = Math.sin(tilt);
    var py = y * ct - z * st, pz = y * st + z * ct;
    var ca = Math.cos(az), sa = Math.sin(az);
    return { x: x * ca - py * sa, y: x * sa + py * ca, z: pz };
  }

  /* ---- BIOMES (2026-11-02) ----------------------------------------------
   *
   * Astra: "Can we also have some more earthlike biomes on planets?" A
   * terran world was one land colour with a coastline cut into it. Now its
   * land is split the way Whittaker split Earth's: by TEMPERATURE and by
   * MOISTURE, read off things the world already has.
   *
   *   TEMPERATURE. The world's own warmth is its insolation (generate.js,
   *   Earth = 1). Measured across 40 systems in four galaxies, terran
   *   worlds run 0.33 to 1.74 (median 0.69), oceans 0.35 to 1.65, tundras
   *   0.11 to 2.47; so `warm` is 0.62 + 0.30 log2(insolation), which puts
   *   the median terran's equator in the warm-temperate band and its poles
   *   in tundra, the cold edge of the zone at a temperate equator and the
   *   hot edge at a tropical one. Latitude comes off the real spin axis;
   *   height above the sea cools it (a lapse rate in elevation units, as a
   *   fraction of the world's own relief).
   *
   *   MOISTURE. Close to the sea is wet; the rest is a low-frequency noise
   *   field (a second fbm, offset from the elevation's), so the interior
   *   of a continent has its own wet and dry country.
   *
   * The colour is a 4 x 3 grid in (temperature, moisture), interpolated
   * bilinearly, so no two biomes ever meet at a line; wetland, bare rock
   * and snow lie over it on their own smooth ramps. It is then tinted a
   * little toward the world's own colour, and blended into it by `mix`:
   * a desert keeps most of its sand and gets scrub and oases at the edges
   * of its dry basins; a tundra keeps its cold palette.
   *
   * ONE COPY, TWO LANGUAGES. gl.js builds its GLSL from this table and
   * this arithmetic (GL.planetShaderSource; test/biomes.test.js holds the
   * two together), and nothing here draws from any stream: the moisture
   * field is the elevation field's own lookup, offset. Same seed, same
   * biomes.
   *
   * `biome` is a NAME for what is under you, for the game to say. Nothing
   * reads it for gameplay yet. */
  var BIOME = {
    /* Per world type. `mix`: how far the land goes from the world's colour
     * to the biome colour. `moist`: added to the moisture everywhere.
     * `warm`: added to the warmth — a TUNDRA is a cold world by type, and
     * measured it can sit at a median terran's insolation (Kawartha star
     * 4's tundra is at 0.69); read off insolation alone it came out as
     * green as a terran from orbit, which is the type lying. `marsh`: how
     * much wetland its coasts grow. A desert's dry basins are not shores,
     * and ringed with marsh they read from orbit as dark holes. */
    worlds: {
      terran: { mix: 0.78, moist: 0.00, warm: 0.00, marsh: 1.0 },
      ocean:  { mix: 0.78, moist: 0.15, warm: 0.00, marsh: 1.0 },
      tundra: { mix: 0.40, moist: -0.05, warm: -0.45, marsh: 0.6 },
      desert: { mix: 0.50, moist: -0.42, warm: 0.00, marsh: 0.0 }
    },
    warmBase: 0.62, warmLog: 0.30, warmMin: -0.40, warmMax: 1.10,
    equator: 0.25,       // the equator is this much warmer than the world...
    pole: 0.80,          // ...and the pole this much colder (x lat^2)
    /* MOUNTAINS are absolute height on the elevation field, not height
     * above the sea: measured over 40 worlds the field's 90th percentile is
     * 0.562, its 99th 0.637 and its 99.9th 0.690, the same on every world.
     * Measured from a desert's dry-basin level (0.16) instead, 87% of every
     * desert came out mountain or snow. hM runs 0 at 0.56 to 1 at 0.66. */
    mountLo: 0.56, mountSpan: 0.10,
    lapse: 0.50,         // cooling at hM = 1
    snowT: -0.30,        // below this it is snow, whatever grows above it
    /* A terminator world's temperature is where you are across its ring
     * (the sun's height, ndl), not latitude. Centred temperate and running
     * cool to the night edge and warm to the day edge. A first cut of 0.55 +
     * 1.4(ndl - 0.15) made the ring hot, and Low Deep's band (Kaynxa) went
     * from the old olive to savanna tan: right by the numbers, but the
     * band is the one living place on the world and it stopped looking
     * alive. Its air circulates day to night, so its moisture is floored. */
    ringT: 0.45, ringSlope: 1.0, ringMoist: 0.10,
    /* MOUNTAINS FOLLOW RIDGES. The elevation field is smooth at continental
     * scale, so a threshold on it alone is a round blob: a white hole in
     * the middle of a continent from orbit (Kawartha star 11). Rock and
     * snow are cut from height plus a ridged noise (1 - |2n - 1|, two
     * octaves, ~36 cycles a radius), so they break into ranges and patches.
     * And rock is a darker, greyer version of the ground it stands in, not
     * one grey for every world: on a desert that grey read as stains. */
    ridgeScale: 14.0, ridgeAmp: 0.60, ridgeMid: 0.62, rockGrey: 0.45, rockDark: 0.88,
    coast: 0.10,         // height above the sea within which the coast is wet
    coastWet: 0.55, noiseWet: 0.70,
    moistScale: 1.7, moistOffset: 11.3,
    /* THE MOISTURE IS THE CLIMATE'S (2026-11-22, Astra: "Yes, tie them
     * together"). The noise field alone put rainforest in the dry belts
     * and desert under the rain belt. Now `climMix` of the inland wet/dry
     * comes from the climate's own year-round wetness (climateAtFixed at
     * equinox: the rain belt, the dry belts at 30, the storm tracks, the
     * poles, rain shadows), `climGain` turning its multiplier into the
     * moisture axis; the rest stays the old noise, so a continent still
     * has its own wet and dry country inside a belt. Equinox, not the
     * season: a place's biome is its climate, and its name must not change
     * with the time of year. Worlds without climate (twilight bands) keep
     * the noise alone. */
    climMix: 0.65, climGain: 1.60, climCap: 0.80,
    /* The coast is only as wet as its climate lets it be (coastClim): a
     * dry-belt shore is the Atacama or the Namib, not a mangrove. Measured
     * before this, coast-heavy terran and ocean worlds had 1% dry land in
     * the dry belts even with the climate tied in, because most of their
     * land is coast. */
    coastClim: 0.40,
    /* HEAT DRIES THE GROUND (2026-11-22, Astra: deserts "about 20% of the
     * planet's hottest"). Measured with the climate tied in, only 6.5% of
     * the hot row's land (t >= 5/6) was desert, because nearly all of it
     * sits under the rain belt: median moisture 0.94, two fifths of it at
     * the cap. What makes a hot place dry is not less rain alone but the
     * heat drawing it back out (aridity is rain over evaporative demand),
     * so hot land loses `hotDry` of moisture, ramped from the hot row's
     * edge (hotLo, 5/6: cooler land is untouched) to hotHi. Taken before
     * the clamp, so the true rain belt, far over 1, stays rainforest and
     * the drier fringes of the hot country go to sand.
     * tools/measure-deserts.js is the ruler, over 76 terran and ocean
     * worlds: 0.40 gave 12.6% desert, 0.60 gives 20.2% (savanna 40%,
     * rainforest 40%, down from 72%: about Earth's tropics), 0.80 30%.
     * Of the new desert 29% is within 15 degrees of the equator, the
     * Horn-of-Africa kind; the rest is in the dry belts. */
    hotDry: 0.60, hotLo: 5 / 6, hotHi: 1.0,
    tint: 0.25,          // toward the world's own hue
    /* Rows: polar, cold, temperate, hot. Columns: dry, mid, wet. */
    grid: [
      /* Polar and cold rows are lichen and moss, grey-green-brown, not
       * olive: blended into a tundra world's own grey the first set came
       * out muddy olive from orbit (Kawartha star 4). */
      [[0.55, 0.54, 0.50], [0.50, 0.52, 0.47], [0.45, 0.49, 0.45]],
      [[0.60, 0.57, 0.47], [0.42, 0.47, 0.39], [0.20, 0.31, 0.25]],
      [[0.72, 0.64, 0.47], [0.47, 0.57, 0.28], [0.19, 0.38, 0.16]],
      [[0.84, 0.70, 0.46], [0.65, 0.59, 0.31], [0.10, 0.32, 0.11]]
    ],
    wet: [0.26, 0.35, 0.24], rock: [0.55, 0.51, 0.47], snow: [0.93, 0.95, 0.98]
  };
  var BIOME_NONE = { mix: 0, moist: 0, warm: 0, marsh: 0 };
  function biomeParams(body) {
    var w = BIOME.worlds[body && body.type] || BIOME_NONE;
    var ins = (body && body.insolation > 0) ? body.insolation : 1;
    var warm = BIOME.warmBase + BIOME.warmLog * Math.log(ins) / Math.LN2 + w.warm;
    warm = Math.max(BIOME.warmMin, Math.min(BIOME.warmMax, warm));
    /* A twilight world's living band is its oasis whatever the world is
     * (generate.js: "Desert and tundra worlds qualify too — the ring is
     * the oasis"), so a dry world's band is not made dry again here, nor
     * washed back to sand: blended at a desert's 0.5, Low Deep's ring
     * (Kaynxa) went from the old flat olive to tan, and the oasis was gone.
     * Only the band ever shows this colour (gl.js uses it as the band's
     * verdure), so the world outside it is untouched. */
    var band = body && (body.habitableBand === 'terminator' || body.habitableBand === 'equator');
    return { mix: band ? Math.max(BIOME.worlds.terran.mix, w.mix) : w.mix, moist: band ? Math.max(BIOME.ringMoist, w.moist) : w.moist, warm: warm, marsh: band ? Math.max(0.6, w.marsh) : w.marsh };
  }
  function hexRgb(h) {
    var m = /^#?([0-9a-f]{6})$/i.exec(h || '');
    if (!m) return [0.5, 0.5, 0.5];
    var v = parseInt(m[1], 16);
    return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
  }
  function mix3(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  /* The shader's biomeColour, line for line. `p` body-fixed unit, `elev`
   * the warped elevation, `ndl` the sun's height (a terminator world's
   * temperature is its ring position, not its latitude). Returns the
   * colour, the two axes and the overlay weights, and the name. */
  function biomeAt(body, p, elev, sea, ice, sunB) {
    var T0 = terrainOf(body), bp = biomeParams(body);
    var k = spinAxis(body), band = body && body.habitableBand;
    var lat = Math.abs(p.x * k.x + p.y * k.y + p.z * k.z);
    var h = elev - T0.ocean;
    var hN = Math.max(0, elev - BIOME.mountLo) / BIOME.mountSpan;
    var t;
    if (band === 'terminator') {
      var ndl = sunB ? (p.x * sunB.x + p.y * sunB.y + p.z * sunB.z) : 0.15;
      t = BIOME.ringT + BIOME.ringSlope * (ndl - 0.15);
    } else {
      t = bp.warm + BIOME.equator - BIOME.pole * lat * lat;
    }
    t -= BIOME.lapse * hN;
    var sd = hashSeed(body.id);
    var q = BIOME.moistScale * 2.6, o = sd + BIOME.moistOffset;
    var mn = fbm(p.x * q + o, p.y * q + o, p.z * q + o);
    mn = Math.max(0, Math.min(1, 0.5 + (mn - 0.47) * 3.2));
    var coastW = 1 - smoothstep(0, BIOME.coast, h);
    var cm = climateOn(body) ? BIOME.climMix : 0;
    var cwet = cm > 0 ? climateAtFixed(body, p, 0).wet : 1;
    var mC = Math.max(-BIOME.climCap, Math.min(BIOME.climCap, (cwet - 1) * BIOME.climGain));
    var coastK = cm > 0 ? Math.max(BIOME.coastClim, Math.min(1, cwet)) : 1;
    var m = Math.max(0, Math.min(1, BIOME.coastWet * coastW * coastK + BIOME.noiseWet * ((1 - cm) * (mn - 0.5) + cm * mC) + 0.40 + bp.moist
      - BIOME.hotDry * smoothstep(BIOME.hotLo, BIOME.hotHi, t)));
    var rs = BIOME.ridgeScale * 2.6, ro = sd + 3.7;
    var rn = 0.67 * vnoise(p.x * rs + ro, p.y * rs + ro, p.z * rs + ro)
           + 0.33 * vnoise(p.x * rs * 2.1 + ro, p.y * rs * 2.1 + ro, p.z * rs * 2.1 + ro);
    var ridge = 1 - Math.abs(2 * rn - 1);
    var hR = hN + BIOME.ridgeAmp * (ridge - BIOME.ridgeMid);
    var col = biomeGrid(t, m);
    var wetW = (1 - smoothstep(0.0, 0.02, h)) * smoothstep(0.55, 0.75, m) * smoothstep(0.20, 0.35, t) * bp.marsh;
    col = mix3(col, BIOME.wet, wetW);
    var rockW = smoothstep(0.35, 0.70, hR);
    col = mix3(col, mix3([col[0] * BIOME.rockDark, col[1] * BIOME.rockDark, col[2] * BIOME.rockDark], BIOME.rock, BIOME.rockGrey), rockW);
    var snowW = Math.max(smoothstep(0.95, 1.25, hR) * (1 - smoothstep(0.25, 0.45, t)),
                         1 - smoothstep(BIOME.snowT - 0.12, BIOME.snowT, t));
    col = mix3(col, BIOME.snow, snowW);
    var wc = hexRgb(body && body.color);
    var wl = Math.max((wc[0] + wc[1] + wc[2]) / 3, 0.05);
    var tinted = [col[0] * (1 + (wc[0] / wl - 1) * BIOME.tint), col[1] * (1 + (wc[1] / wl - 1) * BIOME.tint),
                  col[2] * (1 + (wc[2] / wl - 1) * BIOME.tint)];
    var rgb = mix3(wc, tinted, bp.mix);
    return { name: biomeName(body, T0, bp, t, m, sea, ice, wetW, rockW, snowW, sunB, p, elev),
             rgb: rgb, t: t, m: m, wet: wetW, rock: rockW, snow: snowW };
  }
  function biomeGrid(t, m) {
    var g = BIOME.grid;
    var ti = Math.max(0, Math.min(1, t)) * 3, mi = Math.max(0, Math.min(1, m)) * 2;
    var i0 = Math.min(2, Math.floor(ti)), j0 = Math.min(1, Math.floor(mi));
    var ft = ti - i0, fm = mi - j0;
    var a = mix3(g[i0][j0], g[i0][j0 + 1], fm), b = mix3(g[i0 + 1][j0], g[i0 + 1][j0 + 1], fm);
    return mix3(a, b, ft);
  }
  /* What it is called. Not a shader line: the picture blends, the name
   * picks whichever thing dominates. */
  function biomeName(body, T0, bp, t, m, sea, ice, wetW, rockW, snowW, sunB, p, elev) {
    var type = body && body.type;
    if (sea > 0.5) return T0.lava ? 'lava sea' : type === 'desert' ? 'salt flat' : 'sea';
    if (ice > 0.5) return 'ice cap';
    var band = body && body.habitableBand;
    if (band === 'terminator' && sunB) {
      var ndl = p.x * sunB.x + p.y * sunB.y + p.z * sunB.z;
      if (smoothstep(0.40, 0.64, ndl + (elev - 0.5) * 0.16) > 0.5) return 'scorched rock';
    } else if (band === 'equator') {
      var k = spinAxis(body);
      if (smoothstep(0.34, 0.58, Math.abs(p.x * k.x + p.y * k.y + p.z * k.z) + (elev - 0.5) * 0.12) > 0.5) return 'polar waste';
    }
    if (!(bp.mix > 0)) return type === 'molten' ? 'lava plain' : type === 'iceball' ? 'ice' : 'bare rock';
    if (snowW > 0.5) return 'snowfield';
    if (rockW > 0.5) return 'mountain';
    if (wetW > 0.5) return 'wetland';
    /* A desert world's scrub only counts where the biome has actually
     * coloured the ground; elsewhere it is the world's own sand. */
    if (type === 'desert' && m < 0.30) return 'desert';
    if (t < 1 / 6) return 'tundra';
    if (t < 0.5) return m < 0.25 ? 'steppe' : 'taiga';
    if (t < 5 / 6) return m < 0.25 ? 'desert' : m < 0.62 ? 'grassland' : 'temperate forest';
    return m < 0.30 ? 'desert' : m < 0.65 ? 'savanna' : 'rainforest';
  }

  /* ---- VAPOUR OFF A HULL (2026-11-22) -------------------------------------
   *
   * Astra, of the cloud work: "if this works, we might be able to do some
   * contrails on ship leading tips / edges for control surfaces in
   * atmosphere". The thing she is describing is not an engine contrail: it
   * is the vapour a lifting body pulls out of the air. Lift is made by low
   * pressure, low pressure is cold, and cold wet air condenses - in the
   * cores of the vortices that roll off the tips, and in a sheet over the
   * lifting surface when the pull is hard. Two consequences decide when to
   * draw it, and both are what a pilot sees:
   *   - it follows the PULL, not the speed. Level flight lays almost
   *     nothing; a hard turn streams it from both tips.
   *   - it follows the WET. In dry air it takes a brutal pull to show
   *     anything; in air near its dew point a gentle turn will do it.
   *
   * humidity(here): how near the air is to making cloud, 0..1, from the
   * same column the murk reads - the deck and the fog at this place, and
   * how far into one you are. A world with no cloud at all is dry air.
   *
   * vapourOf(load, hum, through, rho): load is the pull ACROSS the airflow
   * in g (1 in level flight), through the airspeed in km/s, rho the air's
   * density in kg/m^3. Returns { tip, sheet }, each 0..1. */
  function humidity(ship, sys, t) {
    var a = aloft(ship, sys, t);
    if (!a) return 0.25;
    return Math.max(0, Math.min(1, 0.30 + 0.70 * Math.max(a.cloud * 0.85, a.low || 0, a.density || 0)));
  }
  function vapourOf(load, hum, through, rho) {
    var speedF = smoothstep(0.05, 0.20, through || 0);
    var rhoF = smoothstep(0.03, 0.40, rho || 0);
    var h = Math.max(0, Math.min(1, hum || 0));
    /* Humidity squared for the tips, measured (probe-vapour): at h^1.5 the
     * same 2.7 g pull gave 0.52 in wet air and 0.10 in dry - dry air still
     * streaming visible tips. And the pull proportional, from zero: these
     * hulls have no wing lift, so one coasting is in free fall and feels
     * nothing, and the first cut's floor streamed tips off her anyway.
     * Measured now: wet 0.49 at 2.7 g, 0.13 at 1 g, nothing coasting;
     * dry 0.05 at 2.7 g, under the cut. */
    var lift = Math.pow(Math.min(1, Math.max(0, (load || 0) / 4)), 1.3);
    var tip = h * h * lift * speedF * rhoF;
    var sheet = Math.pow(h, 1.5) * smoothstep(2.0, 5.0, load || 0) * speedF * rhoF;
    return { tip: Math.min(1, tip), sheet: Math.min(1, sheet) };
  }

  var Weather = {
    humidity: humidity, vapourOf: vapourOf, seasonOf: seasonOf, SEASON_NAMES: SEASON_NAMES, obliquity: obliquity, SEASON_SUN: SEASON_SUN,
    TERRAIN: TERRAIN, terrainOf: terrainOf, terrainAt: terrainAt,
    dryAt: dryAt, digFloor: digFloor, padDir: padDir, DIG_MARGIN: DIG_MARGIN, DIG_NUDGE: DIG_NUDGE,
    BIOME: BIOME, biomeParams: biomeParams, biomeAt: biomeAt, biomeGrid: biomeGrid,
    elevationAt: elevationAt, bodyFixed: bodyFixed, spinAxis: spinAxis,
    magAxisWorld: magAxisWorld, magneticAxis: magneticAxis,
    K: K, fbm: fbm, fbm2: fbm2, hashSeed: hashSeed, sample: sample, skyMap: skyMap, flowLayers: flowLayers, windF: windF, vblend: vblend,
    cyclones: cyclones, cycloneAt: cycloneAt, cycloneBand: cycloneBand, flowFrame: flowFrame,
    climateWet: climateWet, climateAt: climateAt, climateAtFixed: climateAtFixed,
    localHour: localHour, dayCycle: dayCycle,
    column: column, deckSpan: deckSpan, LOW_BASE: LOW_BASE, LOW_TOP: LOW_TOP,
    TOWER_BASE: TOWER_BASE, TOWER_TOP: TOWER_TOP,
    subsolarLat: subsolarLat, sunOf: sunOf, dayAt: dayAt, zonalSign: zonalSign, climateOn: climateOn, climateNorm: climateNorm,
    report: report, describe: describe, hasWeather: hasWeather,
    aloft: aloft, overhead: overhead, precipKind: precipKind, gloomOf: gloomOf, DECK_LO: DECK_LO, DECK_HI: DECK_HI,
    stormClock: stormClock, saltOf: saltOf,
    FLASH_RHYTHMS: FLASH_RHYTHMS, FLASH_CYCLE: FLASH_CYCLE
  };

  global.Weather = Weather;
  if (typeof module !== 'undefined' && module.exports) module.exports = Weather;
})(typeof window !== 'undefined' ? window : globalThis);
