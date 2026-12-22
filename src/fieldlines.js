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
   * side, or dip inside the world. */
  FL.lines = function (R, strength, axis, sun, storm, opts) {
    opts = opts || {};
    var st = clamp(storm || 0, 0, 1);
    var rmp = FL.standoff(R, strength, st);
    var nM = opts.meridians || FL.MERIDIANS, nS = opts.samples || FL.SAMPLES;
    var shells = opts.shells || FL.SHELLS;
    var z = norm(axis);
    /* A basis round the axis; the first meridian faces the sun, so the day
     * side is always sampled the same way whatever the season. */
    var sx = { x: sun.x - z.x * dot(sun, z), y: sun.y - z.y * dot(sun, z), z: sun.z - z.z * dot(sun, z) };
    if (Math.sqrt(dot(sx, sx)) < 1e-6) sx = Math.abs(z.x) < 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
    var x = norm(cross(cross(z, sx), z)), y = cross(z, x);
    var squeeze = 0.35 + 0.25 * st;          // how much the day side gives
    var stretch = 1.2 + 2.3 * st;            // how far the night side is dragged
    var out = [];
    for (var si = 0; si < shells.length; si++) {
      var L = Math.max(1.15, shells[si] * rmp / R);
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
          var open = day > 0.2 && r2 > rmp;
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
  FL.candidates = function (sys) {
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
        }
        continue;
      }
      var mag = b.magnetosphere;
      if (!mag || !(mag.strength >= FL.MIN_STRENGTH)) continue;
      out.push({ body: b, R: b.radius, strength: mag.strength });
    }
    return out;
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
