/* fieldlines.js - a magnetic field you can see from the cockpit (2026-12-22).
 *
 * Astra: "when flying near anything with a strong magnetic field, you should
 * be able to see the field lines. This should be apparent during a CME flare
 * which interacts with the magnetic field of a planet, similar to ship
 * shields."
 *
 * WHAT IS DRAWN. The world's own dipole, the one generate.js rolled for it
 * (b.magnetosphere: strength, tilt, az) and that gl.js already uses for the
 * aurorae, so the lines leave the ground exactly where the auroral ovals
 * burn. A dipole's field line is r = L R sin^2(theta), theta measured from the
 * magnetic axis; L is how many radii out it crosses the magnetic equator.
 * A few shells of L, on a few meridians round the axis.
 *
 * WHAT THE SOLAR WIND DOES TO IT. The star's wind presses the field in on
 * the side facing it and drags the far side out into a tail. Where the two
 * balance is the magnetopause; its distance on the sunward side is the
 * standoff (Chapman-Ferraro: it goes as the field's strength to the 1/3 and
 * the wind's pressure to -1/6). Lines that would cross it on the day side
 * are open: they are cut there and swept back. The model is a cartoon of
 * that - radial squeeze on the day side, a stretch along the anti-sun line on
 * the night side - but it moves the right way for the right reasons.
 *
 * A CME. When a storm's front is passing the world (Stellar.exposureAt at
 * the world's own position, the same schedule that drains a ship's shield),
 * the wind's pressure jumps, the standoff shrinks, the tail stretches, and
 * the lines light up, the way a shield does when it takes the same storm.
 *
 * MAGNETARS AND PULSARS carry the strongest fields there are; they get the
 * same dipole round their drawn radius (Stellar.drawnRadius), always lit.
 *
 * THE PILOT'S SWITCH (2026-12-24). Astra: "features like opening and closing
 * the wings are things that the player should be able to control. Much like
 * being able to view the like magnetic field lines of the local star or
 * planet, and view those in 3D as well. Like because we have a 3D projection
 * for like orbital tracking of the polar orbits." So there are three
 * settings (FL.MODES): AUTO is the rule above, unchanged; ON draws the
 * instrument's own chart of the field, star and planet alike, bright enough
 * to read and with arrows for the way it runs; OFF draws no lines. The F2
 * orbit map draws them through the camera you turn, which is the 3D view.
 * Every ship has them; a fitted magnetometer sees farther and in more detail
 * (FL.SIGHT).
 *
 * What ON adds that AUTO never had is the ORDINARY star. Its field is the
 * textbook one: closed loops out to the source surface, two and a half radii
 * up, and past that everything open and dragged straight out by the wind
 * (starLines). The wound-up regions standing on it are fieldview.js's, the
 * same ones the scanner's STAR layer lists.
 *
 * Pure geometry here (the suite checks it without a GPU); main.js projects
 * and queues it as glowing strokes (GL.queueBolts), on the world layer, so a
 * planet covers the lines behind it.
 */
(function (global) {
  'use strict';

  var FL = {};

  /* A field strong enough to be worth drawing: a gas or ice giant, a rock
   * with a stirring core. A moon's trace of a field is left out. */
  FL.MIN_STRENGTH = 0.2;

  /* Lines per shell, and the shells, in standoff distances. */
  FL.MERIDIANS = 8;
  FL.SHELLS = [0.32, 0.5, 0.72, 0.95, 1.25];
  FL.SAMPLES = 40;

  /* Colours by world type: the aurora's own main colour (gl.js AURORA_COL),
   * so the lines and the ovals they feed read as one thing. */
  var COL = {
    terran: [0.30, 1.00, 0.60], ocean: [0.30, 1.00, 0.60],
    tundra: [0.24, 0.91, 0.82], desert: [0.68, 0.94, 1.00],
    molten: [1.00, 0.70, 0.28], iceball: [0.24, 0.91, 0.82],
    iceGiant: [0.44, 0.55, 1.00], gasGiant: [0.69, 0.48, 1.00],
    moon: [0.66, 0.82, 1.00], star: [0.78, 0.62, 1.00]
  };
  FL.colourOf = function (b) {
    if (b && b.kind === 'star') return COL.star;
    return COL[b && b.type] || COL.moon;
  };

  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function smooth(a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function norm(v) { var l = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z) || 1; return { x: v.x / l, y: v.y / l, z: v.z / l }; }
  function cross(a, b) { return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x }; }
  function dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }

  /* How hard a storm is pressing, 0..1, from Stellar's storm flux (P) at the
   * world. A small storm already shows; a big one saturates. */
  FL.stormLevel = function (flux) {
    return flux > 0 ? 1 - Math.exp(-flux / 0.25) : 0;
  };

  /* The sunward standoff, km. `strength` 0..1 is generate.js's; `storm` 0..1
   * from stormLevel. A strong giant's field stands off tens of radii (Jupiter
   * ~60), a rock's ten or so (Earth): 5 + 35 s^2.2 here, squeezed by the wind's
   * pressure to the -1/6, which a storm can raise twentyfold. Never inside
   * one and a half radii. */
  FL.standoff = function (R, strength, storm) {
    var s = clamp(strength, 0, 1);
    var quiet = 5 + 35 * Math.pow(s, 2.2);
    var press = 1 + 19 * clamp(storm || 0, 0, 1);
    return R * Math.max(1.5, quiet * Math.pow(press, -1 / 6));
  };

  /* The field lines, as polylines of points relative to the world's centre
   * (km, world axes). `axis` is the magnetic axis (unit, world), `sun` the
   * direction from the world to its star (unit). Each line carries `w`, how
   * bright it is against the others (the inner shells carry more field).
   * A line is broken wherever it would cross the magnetopause on the day
   * side, or dip inside the world. Points run the way the field does, out of
   * the pole `axis` points from and in at the other, so an arrow laid along a
   * line is the field's own.
   *
   * opts.radii: shells in world radii instead of standoffs. opts.still: no
   * wind (a magnetic star's own field: nothing upstream to press on it). */
  FL.lines = function (R, strength, axis, sun, storm, opts) {
    opts = opts || {};
    var st = clamp(storm || 0, 0, 1);
    var rmp = FL.standoff(R, strength, st);
    var nM = opts.meridians || FL.MERIDIANS, nS = opts.samples || FL.SAMPLES;
    var shells = opts.radii || opts.shells || FL.SHELLS;
    var z = norm(axis);
    /* A basis round the axis; the first meridian faces the sun, so the day
     * side is always sampled the same way whatever the season. */
    var sx = { x: sun.x - z.x * dot(sun, z), y: sun.y - z.y * dot(sun, z), z: sun.z - z.z * dot(sun, z) };
    if (Math.sqrt(dot(sx, sx)) < 1e-6) sx = Math.abs(z.x) < 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
    var x = norm(cross(cross(z, sx), z)), y = cross(z, x);
    var squeeze = opts.still ? 0 : 0.35 + 0.25 * st;   // how much the day side gives
    var stretch = opts.still ? 0 : 1.2 + 2.3 * st;     // how far the night side is dragged
    var out = [];
    for (var si = 0; si < shells.length; si++) {
      var L = opts.radii ? shells[si] : Math.max(1.15, shells[si] * rmp / R);
      var th0 = Math.asin(Math.sqrt(1 / L));   // where the line leaves the ground
      var w = 1 - 0.55 * si / Math.max(1, shells.length - 1);
      for (var m = 0; m < nM; m++) {
        var ph = (m + 0.5 * (si % 2)) / nM * 2 * Math.PI;
        var cp = Math.cos(ph), sp = Math.sin(ph);
        var cur = [];
        for (var k = 0; k <= nS; k++) {
          var th = th0 + (Math.PI - 2 * th0) * k / nS;
          var s1 = Math.sin(th), r = L * R * s1 * s1;
          var lx = r * s1 * cp, ly = r * s1 * sp, lz = r * Math.cos(th);
          var p = { x: x.x * lx + y.x * ly + z.x * lz,
                    y: x.y * lx + y.y * ly + z.y * lz,
                    z: x.z * lx + y.z * ly + z.z * lz };
          /* The wind. */
          var rl = Math.sqrt(dot(p, p)) || 1, along = dot(p, sun) / rl;
          /* Nothing at the ground, where the field is strongest and the feet
           * are pinned; growing with height to the standoff and past it. */
          var reach = clamp((rl - R) / Math.max(1, rmp - R), 0, 2);
          if (along > 0) {
            var f = 1 - squeeze * along * reach;
            p = { x: p.x * f, y: p.y * f, z: p.z * f };
          } else {
            var d = -along * stretch * reach * reach * rl * 0.5;
            p = { x: p.x - sun.x * d, y: p.y - sun.y * d, z: p.z - sun.z * d };
          }
          var r2 = Math.sqrt(dot(p, p)), day = dot(p, sun) / (r2 || 1);
          var open = !opts.still && day > 0.2 && r2 > rmp;
          if (open || r2 < R * 0.999) {
            if (cur.length > 1) out.push({ pts: cur, w: w });
            cur = [];
            continue;
          }
          cur.push(p);
        }
        if (cur.length > 1) out.push({ pts: cur, w: w });
      }
    }
    return out;
  };

  /* How strongly to draw a world's lines, 0..~1.6, from how big its
   * magnetosphere stands on screen (px across the standoff) and the storm.
   * Quiet, they are a faint lacework you notice once the world fills some of
   * the view; in a storm they burn. Too small to read and they are left out. */
  FL.intensity = function (standoffPx, storm) {
    var near = smooth(40, 160, standoffPx);
    if (near <= 0) return 0;
    var st = clamp(storm || 0, 0, 1);
    return near * (0.13 + 1.4 * st);
  };

  /* The bodies worth drawing in a system: worlds with a strong enough field,
   * and the magnetic stars. Returns [{ body, R, strength }]. */
  /* With `all` (the switch at ON), ordinary suns that wind a field and the
   * worlds with a weak one are in it too: { star: 'sun', p: its profile }. */
  FL.candidates = function (sys, all) {
    var out = [], Stellar = global.Stellar;
    if (!sys || !sys.bodies) return out;
    for (var i = 0; i < sys.bodies.length; i++) {
      var b = sys.bodies[i];
      if (b.kind === 'star') {
        var kind = Stellar && Stellar.kindOf ? Stellar.kindOf(b) : null;
        if (kind === 'magnetar' || kind === 'pulsar') {
          var Rd = Stellar.drawnRadius ? Stellar.drawnRadius(b) : b.radius;
          out.push({ body: b, R: Rd, strength: kind === 'magnetar' ? 1 : 0.8, star: kind });
        } else if ((b.variant === 'Ap' || b.variant === 'magwd') && b.variantData) {
          /* The odder suns (generate.js VARIANTS): an Ap star's fossil field
           * and a magnetic white dwarf's, tilted as the chart says. */
          var vd = b.variantData;
          out.push({ body: b, R: b.radius, strength: b.variant === 'magwd' ? 0.9 : 0.6, star: b.variant,
                     tilt: (vd.tilt || 30) * Math.PI / 180, az: (vd.az || 0) * Math.PI / 180 });
        } else if (all && Stellar && Stellar.profile) {
          /* The scanner's own test for a star that winds no field. */
          var p = Stellar.profile(b);
          if (p && (p.bigPerDay > 0 || p.giantPerDay > 0)) {
            out.push({ body: b, R: b.radius, strength: clamp(p.activity || 0, 0, 1), star: 'sun', p: p });
          }
        }
        continue;
      }
      var mag = b.magnetosphere;
      if (!mag || !(mag.strength >= (all ? 1e-6 : FL.MIN_STRENGTH))) continue;
      out.push({ body: b, R: b.radius, strength: mag.strength });
    }
    return out;
  };

  /* ---- THE SWITCH (2026-12-24) --------------------------------------------- */
  FL.MODES = ['auto', 'on', 'off'];
  FL.modeOf = function (m) { return FL.MODES.indexOf(m) >= 0 ? m : 'auto'; };
  FL.nextMode = function (m) { return FL.MODES[(FL.MODES.indexOf(FL.modeOf(m)) + 1) % FL.MODES.length]; };

  /* ---- WHAT READS IT (2026-12-24) -------------------------------------------
   * Astra: "a ship would by definition have a magnetometer on it. It would
   * need it in order to like control the plasma that forms the shield." So
   * every hull has a plain one built in and every pilot has the lines; until
   * today they took a grade 1 bought and fitted (Astra's rule of 2026-12-22,
   * which this replaces). What a fitted one adds is range and detail.
   *
   * RANGE. The shield's own sensor reads the field the ship is in: the world
   * it is at and that world's star. `far` reads every field in the system, so
   * the map shows a world's before you have gone there. Not a distance in km:
   * of 794 stations and moons round worlds with a field, half are inside a
   * third of the standoff and none is past 3.4, so any figure a pilot would
   * notice would cut across ordinary orbits, and "where you are" does not.
   *
   * DETAIL. The built-in one gives the shape and says strong, middling or
   * weak. `full` is the rest: more lines, arrows for the way they run, N and S
   * at the poles, a star's wound regions, and the figures.
   *
   * By grade fitted, 0 being nothing but the hull's own. The yards sell one
   * grade; a better one would be another row here. */
  FL.SIGHT = [
    { far: false, full: false, chart: 3, meridians: 6, shells: [0.32, 0.72, 1.25] },
    { far: true,  full: true,  chart: 5, meridians: FL.MERIDIANS, shells: FL.SHELLS }
  ];
  FL.sight = function (grade) {
    return FL.SIGHT[clamp(Math.floor(grade) || 0, 0, FL.SIGHT.length - 1)];
  };
  /* Is this body's field one the ship is in? `at` is the body whose pull holds
   * it; up from there by what orbits what: a station's world, a moon's planet,
   * the star. In a double or a triple the worlds go round the pair's middle,
   * which is no star, so the suns that circle it too are all this world's. */
  FL.around = function (body, at, sys) {
    for (var b = at, n = 0; b && n < 8; n++) {
      if (b === body || (body.kind === 'star' && body.orbit && body.orbit.parent === b.id)) return true;
      b = b.orbit && sys.byId ? sys.byId[b.orbit.parent] : null;
    }
    return false;
  };

  /* The shells of the chart, in radii: even steps in ratio from just over the
   * ground to a little past the magnetopause. AUTO's are fractions of the
   * standoff, which for a strong giant puts the innermost ten radii up - fine
   * from outside, and nothing at all to see from an orbit or on a map framed
   * on the planet. In ratio there is a shell to read at every zoom. */
  FL.CHART_SHELLS = 5;
  FL.chartRadii = function (R, strength, storm, shells) {
    var n = shells || FL.CHART_SHELLS;
    var top = Math.max(2.2, 1.25 * FL.standoff(R, strength, storm) / R), lo = 1.5, out = [];
    for (var i = 0; i < n; i++) out.push(lo * Math.pow(top / lo, i / (n - 1)));
    return out;
  };

  /* An ordinary star's standing field, in the star's own frame (z its spin
   * axis), in units of its radius: a potential field with a source surface.
   * Inside SOURCE it is a dipole; at SOURCE the wind wins and every line that
   * got that far runs straight out. OPEN is where the drawing stops, not the
   * field. Same point order rule as lines(): the way the field runs. */
  FL.SOURCE = 2.5;
  FL.OPEN = 7;
  var STAR_CLOSED = [1.35, 1.75, 2.3], STAR_OPEN = [14, 34, 58];   // radii; degrees off the axis at SOURCE
  FL.starLines = function (opts) {
    opts = opts || {};
    var nM = opts.meridians || FL.MERIDIANS, out = [], i, m, k, ph, s1, r;
    function at(r, th, ph) {
      return { x: r * Math.sin(th) * Math.cos(ph), y: r * Math.sin(th) * Math.sin(ph), z: r * Math.cos(th) };
    }
    for (i = 0; i < STAR_CLOSED.length; i++) {
      var L = STAR_CLOSED[i], th0 = Math.asin(Math.sqrt(1 / L)), n = 24;
      for (m = 0; m < nM; m++) {
        ph = (m + 0.5 * (i % 2)) / nM * 2 * Math.PI;
        var pts = [];
        for (k = 0; k <= n; k++) {
          var th = th0 + (Math.PI - 2 * th0) * k / n;
          s1 = Math.sin(th);
          pts.push(at(L * s1 * s1, th, ph));
        }
        out.push({ pts: pts, w: 1 - 0.18 * i });
      }
    }
    for (i = 0; i < STAR_OPEN.length; i++) {
      var ths = STAR_OPEN[i] * Math.PI / 180, ss = Math.sin(ths) * Math.sin(ths);
      for (m = 0; m < nM; m++) {
        ph = (m + 0.5 * (i % 2)) / nM * 2 * Math.PI;
        for (var hemi = 0; hemi < 2; hemi++) {
          var ln = [];
          for (k = 0; k <= 18; k++) {
            r = k <= 14 ? 1 + 2.5 * k / 14 : 3.5 + (FL.OPEN - 3.5) * (k - 14) / 4;
            /* Inside, r = SOURCE sin^2(th) / sin^2(ths); outside, the angle
             * holds. Eased from the one to the other across the source
             * surface, or every open line has an elbow in it there. */
            var x = r / FL.SOURCE, a = Math.asin(Math.sqrt(ss * x / Math.pow(1 + x * x * x * x, 0.25)));
            ln.push(at(r, hemi ? Math.PI - a : a, ph));
          }
          if (hemi) ln.reverse();                 // out of the north, in at the south
          out.push({ pts: ln, w: 0.6, open: true });
        }
      }
    }
    return out;
  };

  /* A set of lines that has barely changed is not worked out again: axis and
   * sun within a third of a degree, storm within a hundredth. A world turns
   * slowly by the clock on the wall, so in ordinary flight this is one build
   * every few seconds instead of sixty a second; at high warp it is each
   * frame, as it was. `key` names the body and the style. */
  var kept = {}, KEEP_COS = Math.cos(0.3 * Math.PI / 180);
  FL.linesKept = function (key, R, strength, axis, sun, storm, opts) {
    var k = kept[key];
    if (k && k.R === R && k.strength === strength && Math.abs(k.storm - storm) < 0.01 &&
        dot(k.axis, axis) > KEEP_COS && dot(k.sun, sun) > KEEP_COS) return k.lines;
    k = kept[key] = { R: R, strength: strength, axis: axis, sun: sun, storm: storm,
                      lines: FL.lines(R, strength, axis, sun, storm, opts) };
    return k.lines;
  };
  FL.forget = function () { kept = {}; };

  /* The lines on screen: polylines for GL.queueBolts, in two lots, the half
   * on the eye's side of the body and the half beyond it. `at` is the body's
   * centre, `eye` the unit direction from it to the camera; `R` scales points
   * given in radii (1 when they are km), `turn` carries them from the body's
   * frame to the world's (left out, they are in it already).
   *
   * Points closer than STEP_PX to the last one kept are passed over, and
   * segments wholly off the glass are dropped: a field a hundred pixels wide
   * costs what a hundred pixels should.
   *
   * style: { core, halo, I(line index, line) } plus, for the chart,
   *   depth  - fade the far side toward this share of the near side's
   *            brightness, in bands, so that a flat screen reads as a solid
   *            and turning it reads as turning. `depth: 0.3`, `reach` the
   *            distance from the centre that counts as fully far or near.
   *   arrows - a head on every nth line, half way along, pointing the way
   *            the field runs. */
  var STEP_PX = 4, BANDS = 5;
  FL.project = function (lines, cam, at, eye, R, turn, style) {
    var front = [], back = [], w = cam.w, h = cam.h;
    var reach = style.reach || 1;
    for (var j = 0; j < lines.length; j++) {
      var ln = lines[j], lvl = style.I(j, ln), n = ln.pts.length;
      if (!(lvl > 0.004)) continue;
      var seg = null, segFront = false, segBand = 0, lx = 0, ly = 0, head = null;
      var mid = style.arrows && j % style.arrows === 0 ? (n >> 1) : -1;
      for (var k = 0; k < n; k++) {
        var q = ln.pts[k];
        if (turn) q = turn(q);
        var px = q.x * R, py = q.y * R, pz = q.z * R;
        var s = cam.project({ x: at.x + px, y: at.y + py, z: at.z + pz });
        if (!s) { flush(); continue; }
        var z = px * eye.x + py * eye.y + pz * eye.z, isFront = z >= 0, band = 0;
        if (style.depth !== undefined) band = Math.round((clamp(z / reach, -1, 1) * 0.5 + 0.5) * (BANDS - 1));
        if (seg && (isFront !== segFront || band !== segBand)) {
          /* Both pieces keep the joint, so a line that changes shade or goes
           * behind the world has no gap in it. */
          seg.push([s.x, s.y]);
          flush();
        }
        if (k === mid) head = { x: s.x, y: s.y, front: isFront, band: band };
        else if (head && !head.done) {
          var dx = s.x - head.x, dy = s.y - head.y, l = Math.sqrt(dx * dx + dy * dy);
          if (l > 2) { arrow(head, dx / l, dy / l); head.done = true; }
        }
        if (!seg) { seg = [[s.x, s.y]]; segFront = isFront; segBand = band; lx = s.x; ly = s.y; continue; }
        if (k < n - 1 && Math.abs(s.x - lx) < STEP_PX && Math.abs(s.y - ly) < STEP_PX) continue;
        seg.push([s.x, s.y]); lx = s.x; ly = s.y;
      }
      flush();
    }
    function shade(band) { return style.depth === undefined ? 1 : style.depth + (1 - style.depth) * band / (BANDS - 1); }
    function put(pts, isFront, band) {
      (isFront ? front : back).push({ pts: pts, core: style.core, halo: style.halo, I: lvl * shade(band), smooth: true });
    }
    function flush() {
      var s0 = seg;
      seg = null;
      if (!s0 || s0.length < 2) return;
      var run = null;
      for (var i = 1; i < s0.length; i++) {
        var a = s0[i - 1], b = s0[i];
        var off = (a[0] < 0 && b[0] < 0) || (a[0] > w && b[0] > w) || (a[1] < 0 && b[1] < 0) || (a[1] > h && b[1] > h);
        if (off) { if (run) put(run, segFront, segBand); run = null; continue; }
        if (!run) run = [a];
        run.push(b);
      }
      if (run) put(run, segFront, segBand);
    }
    function arrow(at2, ux, uy) {
      if (at2.x < 0 || at2.y < 0 || at2.x > w || at2.y > h) return;
      var L = 8, W = 4.5, bx = at2.x - ux * L, by = at2.y - uy * L;
      put([[bx - uy * W, by + ux * W], [at2.x, at2.y], [bx + uy * W, by - ux * W]], at2.front, at2.band);
    }
    return { front: front, back: back };
  };

  /* How bright the chart draws a field, 0..~1.3: there as soon as the field
   * is big enough on the glass to have a shape, whatever the weather. */
  FL.chartIntensity = function (reachPx, strength, storm) {
    return smooth(14, 60, reachPx) * (0.42 + 0.22 * clamp(strength, 0, 1) + 0.6 * clamp(storm || 0, 0, 1));
  };

  /* What the field is, in a line: for the map's readout and the message when
   * the switch is thrown. `c` a candidate or null; `plain` for the built-in
   * magnetometer, which has the kind of field and not its figures. */
  FL.words = function (c, storm, plain) {
    if (!c) return 'no field to speak of';
    if (plain && c.star === 'Ap') return 'a fossil field';
    if (plain && c.star === 'magwd') return 'a very strong fossil field';
    if (c.star === 'magnetar') return 'a magnetar: the strongest field there is';
    if (c.star === 'pulsar') return 'a pulsar: a very strong field';
    if (c.star === 'Ap') return 'a fossil field, tilted ' + Math.round(c.tilt * 180 / Math.PI) + '°';
    if (c.star === 'magwd') return 'a very strong fossil field, tilted ' + Math.round(c.tilt * 180 / Math.PI) + '°';
    if (c.star === 'sun') {
      return (c.strength > 0.75 ? 'very active' : c.strength > 0.5 ? 'active' : c.strength > 0.3 ? 'steady' : 'quiet') + ' field';
    }
    var m = c.body.magnetosphere, how = c.strength >= 0.7 ? 'strong' : c.strength >= 0.35 ? 'middling' : 'weak';
    if (plain) return how + ' field' + (storm > 0.05 ? ', in a storm' : '');
    return how + ' field, tilted ' +
           Math.round((m.tilt || 0) * 180 / Math.PI) + '°, stands off ' +
           Math.round(FL.standoff(c.R, c.strength, storm) / c.R) + ' radii' + (storm > 0.05 ? ', in a storm' : '');
  };

  /* How hard a storm is pressing on each world right now, 0..1, by body id.
   * main.js writes it a few times a second (whatever is fitted to the ship);
   * gl.js's aurorae read it, so they brighten and spread for everyone.
   * Nothing here is saved: it is a function of the clock and is asked again. */
  var storms = {};
  FL.setStorm = function (b, level) { if (b) storms[b.id] = clamp(level || 0, 0, 1); };
  FL.stormOf = function (b) { return (b && storms[b.id]) || 0; };
  FL.clearStorms = function () { storms = {}; };

  global.FieldLines = FL;
  if (typeof module !== 'undefined' && module.exports) module.exports = FL;
})(typeof window !== 'undefined' ? window : globalThis);
