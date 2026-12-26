/* glassview.js - looking out of the cockpit through a filter.
 *
 * Astra pointed out on 2026-12-23 that the laminated cockpit glass had no
 * false-colour view to switch on, and on 2026-12-24 asked for one key that
 * steps the cockpit through every filter the star view has, with H-gamma
 * added.
 *
 * The glass had only ever cut the crew's dose; there was no picture. The
 * filters did exist, on the star view's page (starviewer.js MODES), drawn
 * by the star-surface shader. So the seat uses THE SAME LIST: one key steps
 * through it, and the star outside is drawn by the same shader in the same
 * filter. What is new here is everything that is not a star.
 *
 * WHAT A FILTER SHOWS OF THE REST. Two kinds of light, kept apart because
 * they are apart:
 *
 *   REFLECTED. A world, a hull and a station are lit by their sun, so
 *   through a 656 nm filter you see them by its red light and through a
 *   434 nm one by its blue. The frame already holds that, in its red, green
 *   and blue; a filter is a weight on the three and one colour out (GRADE,
 *   and gl.js FRAG_GRADE does it to the world before the cockpit is drawn,
 *   so the room you sit in keeps its own light). There is next to no
 *   sunlight in X-rays, so there the worlds go dark.
 *
 *   MADE. A drive is a fusion flame, hydrogen first: bright in both
 *   hydrogen lines, in ultraviolet, in X-rays and as plain heat. A shot, a
 *   blast and a struck shield flash the same way. These are lights added
 *   after the filter (glowOf), hidden by whatever stands in front of them.
 *
 *   Two filters are measurements, not light. DOPPLER colours each ship and
 *   world by whether it is coming (blue) or going (red), which the star
 *   view already does to a star's surface. FIELD draws a
 *   world's magnetogram on its disc, gold where the field comes out and
 *   blue where it goes in, and marks any raised shield, since a shield is
 *   plasma held by a field.
 *
 * WHAT IT NEEDS is what the star view asks: scanner grades 1 to 3, or a
 * magnetometer. The laminate is the other way to the two at the hard end,
 * ultraviolet and X-rays, and needs no scanner: that is what it was sold
 * as. A view you cannot have is stepped over, never shown as a dead stop;
 * with none at all the key says what would open one.
 *
 * Pure: the list, the words, the numbers and the key. main.js finds the
 * ships, gl.js draws. */
(function (global) {
  'use strict';

  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function SV() { return global.StarViewer; }

  /* What the laminate shows by itself. */
  var GLASS = { 8: true, 5: true };

  /* Per filter: `w` how much of the frame's red, green and blue passes,
   * `tint` the colour it comes out, `gain` and `pow` its brightness, `floor`
   * the empty sky's own glow, `sky` the starfield's lean (below), `star` how
   * far the star's glow is tinted. Tints are the surface shader's own
   * (starsurface.js TINT_*), so a star and the world beside it agree. */
  var GRADE = {
    1: { w: [0.75, 0.25, 0.0], tint: [1.0, 0.62, 0.32], gain: 0.95, pow: 1.0, floor: [0.026, 0.013, 0.004], sky: 1.6 },
    3: { w: [1.0, 0.0, 0.0], tint: [1.0, 0.34, 0.14], gain: 0.80, pow: 1.0, floor: [0.031, 0.007, 0.002], sky: 0.6563 },
    7: { w: [0.0, 0.1, 0.9], tint: [0.42, 0.46, 1.0], gain: 0.75, pow: 1.0, floor: [0.007, 0.007, 0.035], sky: 0.4340 },
    2: { w: [0.0, 0.0, 1.0], tint: [0.66, 0.46, 1.0], gain: 0.60, pow: 1.1, floor: [0.013, 0.007, 0.031], sky: 0.3934 },
    8: { w: [0.0, 0.0, 1.0], tint: [0.74, 0.95, 0.42], gain: 0.32, pow: 1.2, floor: [0.013, 0.024, 0.009], sky: 0.16 },
    4: { w: [0.3, 0.6, 0.1], tint: [0.80, 0.82, 0.86], gain: 0.42, pow: 1.0, floor: [0.018, 0.018, 0.022], sky: 0.55 },
    5: { w: [0.3, 0.4, 0.3], tint: [0.30, 0.42, 0.75], gain: 0.10, pow: 1.0, floor: [0.018, 0.035, 0.110], sky: 0.05 },
    6: { w: [0.3, 0.6, 0.1], tint: [0.62, 0.60, 0.74], gain: 0.24, pow: 1.0, floor: [0.022, 0.020, 0.035], sky: 0.55 }
  };

  /* THE STARFIELD THROUGH A FILTER. A point's temperature is known, so how
   * bright it is at this wavelength against how bright it looks to the eye
   * is Planck's law: hot stars carry on into the ultraviolet and red dwarfs
   * go out; in infrared it is the other way about. The shader does
   * bright * exp(k (1/1e4 - 1/T)); this is k. X-rays leave the few hottest. */
  function skyK(m) {
    var lam = (GRADE[m] || {}).sky;
    if (!lam) return 0;
    return clamp(14388 * (1 / lam - 1 / 0.55), -20000, 90000);
  }

  /* What to look for, said as the filter comes up. The star view's own line
   * is about a star; from the seat there is a system in the window. */
  var WHAT = {
    1: 'heat: drives, warm hulls, molten worlds',
    3: 'hydrogen, 656 nm: prominences, and every drive that burns it',
    7: 'hydrogen, 434 nm: the same gas lower down, fainter',
    2: 'calcium, 393 nm: a star\'s active regions',
    8: 'far ultraviolet: hot stars, drives, struck shields',
    4: 'blue is coming toward you, red is going away',
    5: 'hard light: what is dosing you, flares, gunfire',
    6: 'gold is field coming out, blue is field going in; a raised shield is gold'
  };
  function what(id) { return WHAT[id] || ''; }

  /* The grade to hand gl.js, or null for the bare eye. A storm round the
   * ship lifts the X-ray sky: you are inside it. `storm` is in P. */
  function gradeFor(mode, storm) {
    var g = GRADE[mode];
    if (!g) return null;
    var s = mode === 5 ? 0.16 * level(storm || 0, 0.02, 200) : mode === 8 ? 0.05 * level(storm || 0, 0.02, 200) : 0;
    return { mode: mode, w: g.w, tint: g.tint, gain: g.gain, pow: g.pow, skyK: skyK(mode),
             floor: [g.floor[0] + s * g.tint[0], g.floor[1] + s * g.tint[1], g.floor[2] + s * g.tint[2]] };
  }

  /* Where x stands between lo and hi, 0 to 1, by its logarithm: a dose runs
   * over ten powers of ten and an eye over two. */
  function level(x, lo, hi) {
    if (!(x > lo)) return 0;
    return clamp(Math.log(x / lo) / Math.log(hi / lo), 0, 1);
  }

  /* ---- which views, and the next one -------------------------------------- */
  function modes() { return SV() ? SV().MODES : []; }
  function modeOf(id) {
    var l = modes();
    for (var i = 0; i < l.length; i++) if (l[i].mode === id) return l[i];
    return null;
  }
  function can(m, ship) {
    if (!m || m.mode === 0) return true;
    if (!ship) return false;
    if (GLASS[m.mode] && ship.filters && ship.filters.hard) return true;
    return SV().allowed(m, SV().gearOf(ship));
  }
  function canList(ship) { return modes().filter(function (m) { return can(m, ship); }); }
  /* The filter the ship is really looking through: the choice, unless what
   * it needed has since been sold or shot off. */
  function current(G) {
    var id = (G && G.glassView) || 0;
    return id && can(modeOf(id), G.ship) ? id : 0;
  }
  function next(G) {
    var l = canList(G.ship), cur = current(G), i = 0;
    for (var k = 0; k < l.length; k++) if (l[k].mode === cur) i = k;
    return l.length ? l[(i + 1) % l.length].mode : 0;
  }
  /* What would open more, one line, or '' with nothing missing. */
  function missing(ship) {
    var g = SV().gearOf(ship), glass = !!(ship && ship.filters && ship.filters.hard), out = [];
    if (g.scan < 1) out.push('a hull scanner opens infrared, both hydrogen lines and calcium');
    else if (g.scan < 2) out.push('a combat scanner adds Doppler');
    if (!glass && g.scan < 3) out.push('the X-ray/gamma laminate ' + (out.length ? 'ultraviolet and X-rays' : 'adds ultraviolet and X-rays'));
    if (!g.mag) out.push('a magnetometer the field view');
    return out.join(', ');
  }

  /* ---- the lights --------------------------------------------------------- */
  /* How much of a drive's flame each filter passes, and of a shot, a blast
   * or a struck shield. */
  var DRIVE = { 1: 0.9, 3: 1.0, 7: 0.55, 2: 0.25, 8: 0.7, 5: 0.75 };
  var FLASH = { 1: 0.5, 3: 0.35, 7: 0.35, 2: 0.4, 8: 0.9, 5: 1.0 };
  var BLUE = [0.15, 0.4, 1.0], RED = [1.0, 0.22, 0.12];
  var OUT = [1.0, 0.8, 0.3];                // the magnetogram's gold, for a shield's field

  /* Which way and how fast, -1 (going) to 1 (coming). Log again: a berth is
   * metres a second and an orbit is kilometres. `vr` is km/s, + closing. */
  function shift(vr) { return (vr < 0 ? -1 : 1) * level(Math.abs(vr), 0.002, 60); }

  /* thing: { kind, ... } -> { col, I, r, disc, spikes } or null for dark.
   *   ship    thr 0..1, px her size on the glass, hit 0..1 a struck shield,
   *           shield 0..1 its charge, vr closing km/s, quiet running silent
   *   flash   k 0..1, px
   *   star    px its disc, hard Sv/h, soft (its corona) and uv at the ship, flare 0..1
   *   world   px its disc, vr, hot 0..1 molten
   *   field   px its disc, k 0..1, axis its magnetic axis as the eye has it */
  function glowOf(mode, o) {
    var g = GRADE[mode];
    if (!g || !o) return null;
    var col = g.tint, I = 0, r = 0;
    if (o.kind === 'ship') {
      if (mode === 4) {
        var s = shift(o.vr || 0);
        if (Math.abs(s) < 0.02) return null;
        return { col: s > 0 ? BLUE : RED, I: 0.25 + 0.75 * Math.abs(s), r: clamp((o.px || 0) * 0.7, 5, 90) };
      }
      if (mode === 6) {
        if (!(o.shield > 0)) return null;
        return { col: OUT, I: 0.15 + 0.35 * o.shield + 0.5 * (o.hit || 0), r: clamp((o.px || 0) * 0.9, 5, 160) };
      }
      var thr = clamp(o.thr === undefined ? 1 : o.thr, 0, 1) * (o.quiet ? 0.35 : 1);
      I = (DRIVE[mode] || 0) * thr;
      /* A hull is warm with the drive cold. */
      if (mode === 1) I = Math.max(I, 0.18);
      I = Math.max(I, (FLASH[mode] || 0) * (o.hit || 0));
      r = clamp(7 + (o.px || 0) * 0.55, 7, 120);
    } else if (o.kind === 'flash') {
      I = (FLASH[mode] || 0) * clamp(o.k, 0, 1);
      r = clamp(o.px || 0, 8, 160);
    } else if (o.kind === 'star') {
      /* The disc is the surface shader's. This is the glare round it, as the
       * bare eye has it, so a star is found from across a system; at the two
       * hard filters it goes by what the star sends you, and a magnetar or a
       * flaring dwarf stands out from any distance. Close to, the disc fills
       * the glass and needs no help. */
      var spx = Math.max(0, o.px || 0), far = Math.min(1, 40 / Math.max(1, spx));
      if (mode === 5) I = level((o.hard || 0) + (o.soft || 0), 1e-9, 10);
      else if (mode === 8) I = level(o.uv, 1e-7, 10);
      else return { col: col, I: (mode === 4 || mode === 6 ? 0.25 : 0.7) * far, r: clamp(6 * spx, 16, 300) };
      I = clamp(I + 0.5 * (o.flare || 0), 0, 1.4);
      if (I < 0.02) return null;
      return { col: col, I: Math.min(1.2, 0.3 + I) * far, r: Math.max(16 + 130 * I * I, clamp(4 * spx, 0, 300)), spikes: mode === 5 };
    } else if (o.kind === 'world') {
      if (mode === 4) {
        var w = shift(o.vr || 0);
        if (Math.abs(w) < 0.02) return null;
        return { col: w > 0 ? BLUE : RED, I: 0.45 * Math.abs(w), r: o.px, disc: true };
      }
      if (mode === 1 && o.hot > 0) return { col: [1.0, 0.45, 0.16], I: 0.5 * o.hot, r: o.px, disc: true };
      return null;
    } else if (o.kind === 'field') {
      if (mode !== 6) return null;
      return { col: o.axis, I: 0.25 + 0.6 * clamp(o.k, 0, 1), r: o.px, signed: true };
    }
    return I > 0.02 ? { col: col, I: I, r: r } : null;
  }

  /* How much of a star's glow is drawn over its disc, by the disc's radius in
   * pixels: all of it while the star is a point, none once there is a
   * surface to look at. The rest goes behind the disc (main.js). */
  function overDisc(px) { return clamp((24 - (px || 0)) / 16, 0, 1); }

  /* THE ARROW. The strongest thing you are not looking at, as a pointer on
   * the edge of the glass: Astra wants a direction shown, not named. `list`
   * is { name, pos, I }; cam is Render.Camera; box the glass. Returns
   * { x, y, dx, dy, name } or null when the strongest is already in view. */
  function pointer(list, cam, box) {
    var best = null;
    for (var i = 0; i < list.length; i++) if (!best || list[i].I > best.I) best = list[i];
    if (!best || best.I < 0.05) return null;
    var dx = best.pos.x - cam.eye.x, dy = best.pos.y - cam.eye.y, dz = best.pos.z - cam.eye.z;
    var X = dx * cam.r.x + dy * cam.r.y + dz * cam.r.z;
    var Y = -(dx * cam.u.x + dy * cam.u.y + dz * cam.u.z);
    var Z = dx * cam.f.x + dy * cam.f.y + dz * cam.f.z;
    if (Z > 0) {
      var sx = cam.cx + X * cam.flen / Z, sy = cam.cy + Y * cam.flen / Z;
      if (sx >= box.x && sx <= box.x + box.w && sy >= box.y && sy <= box.y + box.h) return null;
    }
    var L = Math.sqrt(X * X + Y * Y);
    /* Dead astern has no side to point to: up is as short as any. */
    var ux = L > 1e-9 * Math.abs(Z) ? X / L : 0, uy = L > 1e-9 * Math.abs(Z) ? Y / L : -1;
    var cx = box.x + box.w / 2, cy = box.y + box.h / 2, m = 26;
    var tx = Math.abs(ux) > 1e-6 ? (box.w / 2 - m) / Math.abs(ux) : Infinity;
    var ty = Math.abs(uy) > 1e-6 ? (box.h / 2 - m) / Math.abs(uy) : Infinity;
    var t = Math.max(0, Math.min(tx, ty));
    return { x: cx + ux * t, y: cy + uy * t, dx: ux, dy: uy, name: best.name };
  }

  /* Does any of these spheres ({pos, R}) stand between a and b? A star
   * behind a world is not lighting the glass and must not have an arrow. */
  function hidden(a, b, spheres) {
    var dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, L2 = dx * dx + dy * dy + dz * dz;
    if (!(L2 > 0)) return false;
    for (var i = 0; i < spheres.length; i++) {
      var s = spheres[i], ox = s.pos.x - a.x, oy = s.pos.y - a.y, oz = s.pos.z - a.z;
      var t = (ox * dx + oy * dy + oz * dz) / L2;
      if (t <= 0 || t >= 1) continue;
      var px = ox - t * dx, py = oy - t * dy, pz = oz - t * dz;
      if (px * px + py * py + pz * pz < s.R * s.R) return true;
    }
    return false;
  }

  /* ---- the key -------------------------------------------------------------
   * SHIFT+` out of the box: ` looks through a station's wall, and with
   * Shift it looks through the glass. It was one of the last keys on the
   * board that nothing answered to. Kept as a place and a Shift, like the
   * missile mounts (mounts.js), and changed on the same Options page.
   *
   * Without Shift, a key must be one no flight control uses (Mounts.takenBy
   * knows them). With Shift, most keys either have a second meaning or do
   * their plain one, so the free ones are listed. */
  var SHIFT_FREE = { Backquote: 1, Digit6: 1, Digit7: 1, Digit8: 1, Digit9: 1, Digit0: 1, Backslash: 1 };
  var CODE_WORDS = { Backquote: '`', Backslash: '\\' };
  function defaultKey() { return { code: 'Backquote', shift: true }; }
  function cleanKey(raw) {
    if (!raw || typeof raw !== 'object' || typeof raw.code !== 'string' || !raw.code || raw.code.length >= 24) return defaultKey();
    if (raw.shift && !SHIFT_FREE[raw.code]) return defaultKey();
    return { code: raw.code, shift: !!raw.shift };
  }
  function keyOf(G) { return G.viewKey || (G.viewKey = defaultKey()); }
  /* Synthetic events carry no code; the two spellings of the default do. */
  function codeOf(e) { return e.code || (e.key === '~' || e.key === '`' ? 'Backquote' : ''); }
  function isKey(G, e) {
    var k = keyOf(G);
    return !!e && codeOf(e) === k.code && !!e.shiftKey === k.shift && !e.ctrlKey && !e.altKey && !e.metaKey;
  }
  function words(G) {
    var k = keyOf(G), M = global.Mounts;
    var w = CODE_WORDS[k.code] || (/^Digit/.test(k.code) ? k.code.slice(5) : M ? M.keyWord(k.code) : k.code);
    return (k.shift ? 'Shift+' : '') + w;
  }
  function bindKey(G, e) {
    var M = global.Mounts, code = codeOf(e);
    if (!code) return { ok: false, why: 'This keyboard does not say which key that was.' };
    if (e.ctrlKey || e.altKey || e.metaKey) return { ok: false, why: 'Not with Ctrl or Alt: the browser and the pointer have those.' };
    var n = M ? M.forKey(G, e) : 0;
    if (n) return { ok: false, why: 'That key fires missile mount ' + n + '. Pick another.' };
    if (e.shiftKey) {
      if (!SHIFT_FREE[code]) return { ok: false, why: 'With Shift, that key already does something in flight. Shift with `, \\ or 6 to 0 is free.' };
    } else {
      var used = M ? M.takenBy(e) : null;
      if (used) return { ok: false, why: 'That key is ' + used + '. Pick another.' };
      if (/^Numpad(Enter|Decimal|Divide|Add|Subtract)$/.test(code)) return { ok: false, why: 'That key is spoken for in flight. Pick another.' };
    }
    G.viewKey = { code: code, shift: !!e.shiftKey };
    return { ok: true, why: 'The cockpit view steps on ' + words(G) };
  }

  var api = {
    GRADE: GRADE, GLASS: GLASS, gradeFor: gradeFor, skyK: skyK, level: level, shift: shift,
    modeOf: modeOf, what: what, can: can, canList: canList, current: current, next: next, missing: missing,
    glowOf: glowOf, overDisc: overDisc, pointer: pointer, hidden: hidden,
    defaultKey: defaultKey, cleanKey: cleanKey, isKey: isKey, words: words, bindKey: bindKey
  };
  global.GlassView = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
