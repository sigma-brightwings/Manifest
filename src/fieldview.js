/* fieldview.js — a star's field, drawn for a pilot (2026-12-21).
 *
 * Astra: "we need a way in game for a pilot to view the star's twisting
 * magnetic field lines to know that you are gonna have to brace your ship
 * with higher power to shields, and turn into the wind to minimize course
 * disturbance."
 *
 * The slider viewer (src/starview.html, V on the galaxy chart) already drew
 * twisted loops, and beautifully. It could not be this, for two reasons. It
 * is a window onto a star you are not at, opened from a chart; and what it
 * winds up is the surface model's own schedule, which never hurt anybody.
 * The storms that hurt come from stellar.js, and since the same date every
 * one of them has a wind-up (Stellar.regionsAt). This file draws THAT: the
 * regions that are winding on the star you are beside, from where you are,
 * with what each would do to you if it went.
 *
 * WHAT IS ON IT
 *   the disc     the star as you see it, north up, turning as it turns. A
 *                faint dipole stands round it so the turn can be read.
 *   arcades      one per region: a row of loops across its polarity line.
 *                Slack, they are plain arches. As strain comes on they
 *                lean over along the line, wind into a rope and stand
 *                taller - and go from blue through amber to red. Red is
 *                at 70%, the least any region lets go at.
 *   the ring     the patch of the disc a storm from the picked region
 *                would have to leave from to reach you. A region inside it
 *                is pointed at you; the star turns regions in and out.
 *   the list     the same regions in words, worst first, and under it the
 *                two things there are to do about one: power to the
 *                shield, and her nose to the star.
 *
 * WHAT IT WILL NOT SAY, because a forecast that is certain is a timetable
 * (stellar.js has the argument in full): WHEN a region will go - only how
 * wound it is, and that past 70% it can go at any moment; and WHETHER it
 * will throw a storm or only flare - only the odds. What it would do if it
 * went THIS MINUTE it does say, and that is the true answer at the minute
 * it goes.
 *
 * WHO SEES WHAT. Every ship gets the picture: it is the star out of the
 * window, drawn so the field shows, and nobody should have to buy an
 * instrument to be warned. The figures - strain in percent, the flare
 * class, the odds, the flux and the hours - are a magnetometer's, and
 * without one the list says so and says the same things in words.
 *
 * WHERE. The scanner's STAR layer (screens.js; J, or the button), which
 * owns the page as the gravity cut does, and a cockpit panel page (main.js
 * DASH_PAGES 'star'). Astra's rule for the field sweep, 2026-12-20, was
 * that the magnetometer is worked from "a panel on the MFD"; this is the
 * other half of the same instrument, so it lives on the same screen.
 *
 * Pure but for the two draw functions: picture() and words() are plain
 * data from Stellar's forecast, tested under node (test/fieldview.test.js).
 * Nothing here draws from a random stream; the only clock besides the
 * game's is `now`, which makes a wound rope writhe and changes no fact.
 */
(function (global) {
  'use strict';

  var V = global.V || (typeof require === 'function' ? require('./vec3.js') : null);

  var SEG = 28;                         // points along a loop: enough that a wound one is a curve, not a zigzag
  var LIST_MAX = 5;                     // regions listed; the rest are counted
  var TAU = Math.PI * 2;

  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function mix(a, b, u) { return a + (b - a) * u; }
  /* A string to 0..1, for where a region's loops lie: cosmetic, and the
   * same every time for the same region. */
  function h01(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13;
    return ((h >>> 0) % 100003) / 100003;
  }

  /* ---- the picture ---------------------------------------------------------
   * picture(sys, pos, t, opts) -> null with no star, else
   *   { star, p, rAU, light, basis, rows, hidden, pick, stars, index }
   * rows are Stellar.forecastAt's regions that can be seen from here (the
   * near side, and a little round the limb where loops stand above it),
   * each with what the page shows: `danger` (strain over the 70% floor,
   * 1 = can go), `size01`, `threat`. Worst first. `hidden` counts the ones
   * round the back. opts.star picks among several suns; left out, it is
   * the star with the worst thing pointed at you, else the nearest. */
  function picture(sys, pos, t, opts) {
    var S = global.Stellar;
    if (!S || !S.forecastAt || !sys || !pos) return null;
    var fc = S.forecastAt(sys, pos, t, true);
    if (!fc.length) return null;
    opts = opts || {};
    var i, j, best = 0, bestScore = -1;
    for (i = 0; i < fc.length; i++) {
      var sc = 1e-9 / Math.max(1, fc[i].rKm);          // nearest, when nothing threatens
      for (j = 0; j < fc[i].regions.length; j++) sc = Math.max(sc, threatOf(S, fc[i].regions[j]));
      if (sc > bestScore) { bestScore = sc; best = i; }
    }
    var idx = opts.star == null ? best : ((opts.star % fc.length) + fc.length) % fc.length;
    var F = fc[idx], p = F.p;
    /* North up: the spin axis, with whatever of it points at you taken out.
     * Looking straight down a pole there is no "up", and any will do. */
    var n = F.dir, ax = p.axis || { x: 0, y: 0, z: 1 };
    var up = V.sub(ax, V.scale(n, V.dot(ax, n)));
    if (V.len(up) < 1e-4) up = V.sub({ x: 1, y: 0, z: 0 }, V.scale(n, n.x));
    up = V.norm(up);
    var right = V.cross(up, n);
    var rows = [], hidden = 0;
    for (j = 0; j < F.regions.length; j++) {
      var r = F.regions[j];
      if (r.facing < -0.12) { hidden++; continue; }
      var row = {};
      for (var k in r) row[k] = r[k];
      row.danger = clamp(r.strain / S.STRAIN_FLOOR, 0, 1.45);
      row.size01 = clamp(Math.log(Math.max(1, r.rel)) / Math.log(267), 0, 1);
      row.threat = threatOf(S, r);
      rows.push(row);
    }
    rows.sort(function (a, b) { return b.threat - a.threat || b.strain - a.strain || (a.id < b.id ? -1 : 1); });
    for (j = 0; j < rows.length; j++) rows[j].label = 'R' + (j + 1);
    return { star: F.star, p: p, rAU: F.rAU, rKm: F.rKm, light: F.light, t: F.t, dir: n,
             basis: { right: right, up: up, n: n }, rows: rows, hidden: hidden,
             pick: rows.length ? rows[0] : null, stars: fc.length, index: idx,
             quiet: !(p.bigPerDay > 0 || p.giantPerDay > 0) };
  }

  /* How much a region matters to you now: what it would arrive with if it
   * went this minute, times how near to going it is. A storm already
   * thrown at you outranks anything still winding. */
  function threatOf(S, r) {
    if (r.phase !== 'winding') return r.cme && r.inPath ? 1000 + r.peak : 0;
    if (!r.inPathNow) return 0.0001 * r.strain;
    return r.peakNow * (0.15 + Math.pow(clamp(r.strain / S.STRAIN_FLOOR, 0, 1), 2));
  }

  /* ---- the loops of one region ----------------------------------------------
   * arcade(pic, row, now) -> [[ [x, y, z], ... ], ...] in the picture's own
   * axes (x right, y up, z toward you), the star a unit sphere at the
   * origin. The shapes are the surface model's (starsurface.js
   * loopTexture): feet across the polarity line, the row leaning along it
   * as shear comes on, the axis wound into a helix. */
  function arcade(pic, row, now) {
    var B = pic.basis, c = row.dirNow, ax = pic.p.axis || { x: 0, y: 0, z: 1 };
    var east = V.cross(ax, c);
    if (V.len(east) < 1e-4) east = V.cross({ x: 1, y: 0, z: 0 }, c);
    east = V.norm(east);
    var north = V.cross(c, east);
    var st = clamp(row.strain, 0, 1), big = row.size01;
    var hemi = row.lat >= 0 ? 1 : -1;
    /* Slack, the loops run north-south across an east-west line, tilted a
     * little as real regions are. Shear swings them toward lying along it. */
    var az = Math.PI / 2 + (h01(row.id + '|az') - 0.5) * 0.7 + hemi * 1.15 * st;
    var la = { x: east.x * Math.cos(az) + north.x * Math.sin(az), y: east.y * Math.cos(az) + north.y * Math.sin(az), z: east.z * Math.cos(az) + north.z * Math.sin(az) };
    var side = V.cross(c, la);
    var nL = 3 + Math.round(4 * big);
    var gap = 0.045 + 0.03 * big, span = 0.07 + 0.07 * big;
    var post = row.post || 0, flare = row.phase === 'flare';
    var hBase = (0.10 + 0.16 * big) * (1 + 0.5 * st) * (1 - 0.25 * Math.min(1, post));
    /* THE S. Seen from above - and a region pointed at you is seen from
     * above - a loop is just the line between its feet, so height alone
     * shows nothing. What shows is the twist: half a turn to a turn and a
     * bit wound along the loop bends that line into an S (the other way
     * round in the other hemisphere), which is the shape real regions take
     * before they go and the one thing on this picture worth learning. The
     * first cut wound two turns and more into fourteen points and drew a
     * scribble. */
    var kink = 0.10 + 0.95 * st, turns = 0.35 + 0.95 * st;
    var mid = (nL - 1) / 2, out = [];
    for (var k = 0; k < nL; k++) {
      var off = (k - mid) * gap, hk = h01(row.id + '|' + k);
      var ck = V.norm(V.add(c, V.scale(side, off)));
      var sp = span * (0.8 + 0.4 * hk);
      var A = V.norm(V.sub(ck, V.scale(la, sp))), Bf = V.norm(V.add(ck, V.scale(la, sp)));
      var h = hBase * (0.75 + 0.5 * h01(row.id + '|h' + k));
      /* The rope over the arcade leaves with the storm: the middle loop
       * rises out of the picture through the flare, if it erupted. */
      if (flare && row.cme && k === Math.round(mid)) h *= 1 + 9 * row.x * row.x;
      /* A wound rope is never still. The sway is `now`, which is the wall
       * clock: it states nothing, and is quicker the tighter it is. */
      var sway = 0.30 * st * Math.sin((now || 0) * (0.7 + 2.2 * st) + TAU * hk);
      var pts = [];
      for (var j = 0; j <= SEG; j++) {
        var s = j / SEG, sn = Math.sin(Math.PI * s);
        var base = V.norm(V.add(A, V.scale(V.sub(Bf, A), s)));
        var kp = TAU * turns * (s - 0.5) + sway, kA = kink * h * sn;
        var q = V.add(V.scale(base, 1 + h * Math.pow(sn, 0.9) + 0.5 * kA * Math.cos(kp)), V.scale(side, hemi * kA * Math.sin(kp)));
        pts.push([V.dot(q, B.right), V.dot(q, B.up), V.dot(q, B.n)]);
      }
      out.push(pts);
    }
    return out;
  }

  /* A few lines of latitude and longitude on the near side, turning with
   * the star, so that it can be seen to turn. Same axes as arcade(). */
  function graticule(pic) {
    var S = global.Stellar, B = pic.basis, out = [], j, pts, w;
    for (var m = 0; m < 6; m++) {
      pts = [];
      for (j = 0; j <= 24; j++) {
        var la2 = -Math.PI / 2 + Math.PI * j / 24, lo = m * Math.PI / 3;
        w = S.starToWorld(pic.p, { x: Math.cos(la2) * Math.cos(lo), y: Math.cos(la2) * Math.sin(lo), z: Math.sin(la2) }, pic.t);
        pts.push([V.dot(w, B.right), V.dot(w, B.up), V.dot(w, B.n)]);
      }
      out.push(pts);
    }
    for (var q = -1; q <= 1; q++) {
      pts = [];
      for (j = 0; j <= 48; j++) {
        var lo2 = TAU * j / 48, la3 = q * Math.PI / 4;
        w = { x: Math.cos(la3) * Math.cos(lo2), y: Math.cos(la3) * Math.sin(lo2), z: Math.sin(la3) };
        w = S.starToWorld(pic.p, w, pic.t);
        pts.push([V.dot(w, B.right), V.dot(w, B.up), V.dot(w, B.n)]);
      }
      out.push(pts);
    }
    return out;
  }

  /* The star's own standing field, for the eye: a dipole about its spin
   * axis, a few lines in each of six planes that turn with it. The same
   * axes as arcade(). */
  function dipole(pic) {
    var S = global.Stellar, B = pic.basis, out = [];
    var shells = [1.28, 1.47];                 // inside the box drawLayer gives the disc: 1.5 radii
    for (var m = 0; m < 6; m++) {
      var lon = m * Math.PI / 3;
      for (var a = 0; a < shells.length; a++) {
        var L = shells[a], th0 = Math.asin(Math.sqrt(1 / L)), pts = [];
        for (var j = 0; j <= 20; j++) {
          var th = th0 + (Math.PI - 2 * th0) * j / 20, r = L * Math.sin(th) * Math.sin(th);
          var w = S.starToWorld(pic.p, { x: r * Math.sin(th) * Math.cos(lon), y: r * Math.sin(th) * Math.sin(lon), z: r * Math.cos(th) }, pic.t);
          pts.push([V.dot(w, B.right), V.dot(w, B.up), V.dot(w, B.n)]);
        }
        out.push(pts);
      }
    }
    return out;
  }

  /* Is this point of a line in front of the star, or clear of its disc? */
  function shows(pt) { return pt[2] > 0 || pt[0] * pt[0] + pt[1] * pt[1] > 1; }

  /* Strain as a colour: blue slack, amber by half the floor, red at it. */
  function strainColour(danger, a) {
    var d = clamp(danger, 0, 1), r, g, b;
    if (d < 0.55) { var u = d / 0.55; r = mix(96, 255, u); g = mix(196, 208, u); b = mix(255, 110, u); }
    else { var v = (d - 0.55) / 0.45; r = 255; g = mix(208, 92, v); b = mix(110, 74, v); }
    return 'rgba(' + Math.round(r) + ',' + Math.round(g) + ',' + Math.round(b) + ',' + (a == null ? 1 : a) + ')';
  }

  /* ---- the words --------------------------------------------------------------
   * words(pic, ship, lvl) -> { head, sub, regions: [{label, l1, l2, danger}],
   *                            more, advice: [..], note }
   * lvl is the magnetometer's grade; 0 is the picture and plain words. Kept
   * apart from the drawing so a test can read exactly what a pilot is told
   * - and check what they are not. */
  function fmtP(x) { return global.Stellar.fluxText(x); }      // with the instrument's own top (2026-12-24)
  function fmtH(s) {
    if (s < 90) return Math.max(1, Math.round(s)) + ' s';
    if (s < 5400) return Math.round(s / 60) + ' min';
    if (s < 172800) return (s / 3600).toFixed(1) + ' h';
    return (s / 86400).toFixed(1) + ' d';
  }
  function fmtMm(a) { var mm = a * 1e6; return mm.toFixed(mm < 10 ? 2 : 1) + ' mm/s²'; }
  function stateWord(row) {
    if (row.phase === 'flare') return 'FLARING';
    if (row.phase === 'relaxing') return 'spent';
    return row.danger >= 1 ? 'CAN GO AT ANY MOMENT' : row.danger >= 0.55 ? 'wound tight' : row.danger >= 0.25 ? 'winding' : 'slack';
  }
  function words(pic, ship, lvl) {
    var S = global.Stellar, SS = global.ShipSystems;
    if (!pic) return { head: 'NO STAR HERE', sub: '', regions: [], more: '', advice: ['Nothing in this system makes a field to watch.'], note: '' };
    var p = pic.p, name = (pic.star.name || 'the star').toUpperCase();
    var out = { head: name + '  —  MAGNETIC FIELD', regions: [], more: '', advice: [], note: '', short: '' };
    var spin = p.rotDays >= 2 ? p.rotDays.toFixed(1) + ' d' : p.rotDays * 24 >= 2 ? (p.rotDays * 24).toFixed(1) + ' h'
             : p.rotDays * 86400 >= 120 ? (p.rotDays * 1440).toFixed(1) + ' min' : (p.rotDays * 86400).toFixed(2) + ' s';
    out.sub = (pic.rAU >= 0.01 ? pic.rAU.toFixed(2) + ' AU' : Math.round(pic.rKm).toLocaleString('en-US') + ' km') +
              '   ·   seen ' + fmtH(pic.light) + ' late   ·   turns in ' + spin +
              (lvl ? '   ·   activity ' + Math.round(100 * (p.activity || 0)) + '%' : '') +
              (pic.stars > 1 ? '   ·   star ' + (pic.index + 1) + ' of ' + pic.stars + '  [ ]' : '');
    if (!lvl) out.note = 'No magnetometer: the picture, and no figures. One reads the strain, the size and what would reach you.';
    var rows = pic.rows, i;
    for (i = 0; i < rows.length && i < LIST_MAX; i++) {
      var r = rows[i], l1, l2, s2;
      var where = r.facing > 0.55 ? 'facing you' : r.facing > 0.12 ? 'off to one side' : 'at the limb';
      if (r.phase === 'winding') {
        l1 = lvl ? r.label + '   ' + r.cls + '   STRAIN ' + Math.round(100 * r.strain) + '%   ' + stateWord(r)
                 : r.label + '   ' + stateWord(r);
        if (lvl) {
          l2 = (r.odds >= 0.995 ? 'this size always erupts' : 'erupts ' + Math.round(100 * r.odds) + '% of the time') + '   ·   if it went now: ' +
               (r.inPathNow ? fmtP(r.peakNow) + ' here, ' + fmtH(r.flight) + ' later'
                            : 'misses you, ' + Math.round(r.aimNow * 180 / Math.PI) + '° off');
        } else {
          l2 = where + (r.inPathNow ? '   ·   a storm from there would reach you' : '   ·   a storm from there would miss');
        }
        /* s2 is l2 for the cockpit panel, which has fifty characters where
         * the scanner has ninety: the first cut of that page clipped every
         * second line at "if it went now: 0.07 P he…", the half that
         * mattered. Same facts, fewer words. */
        s2 = lvl ? (r.odds >= 0.995 ? 'always erupts' : 'erupts ' + Math.round(100 * r.odds) + '%') + '  ·  now: ' +
                   (r.inPathNow ? fmtP(r.peakNow) + ' in ' + fmtH(r.flight) : 'misses, ' + Math.round(r.aimNow * 180 / Math.PI) + '° off')
                 : (r.inPathNow ? 'its storm would reach you' : 'its storm would miss');
      } else if (r.phase === 'flare' || r.phase === 'relaxing') {
        l1 = r.label + (lvl ? '   ' + r.cls : '') + '   ' + stateWord(r);
        /* It has gone, so what it did is no longer a forecast. */
        var due = r.tSnap + r.flight - pic.t - pic.light;
        l2 = !r.cme ? 'the field held it down: a flare and no storm'
           : !r.inPath ? 'ERUPTED   ·   its storm misses you'
           : due > 0 ? 'ERUPTED   ·   storm here in ' + fmtH(due) + (lvl ? ', ' + fmtP(r.peak) : '')
           : 'ERUPTED   ·   its storm is on you';
        s2 = !r.cme ? 'a flare and no storm' : l2.replace(/   ·   /, '  ·  ');
      }
      out.regions.push({ label: r.label, l1: l1, l2: l2, s2: s2, danger: r.danger, id: r.id, phase: r.phase });
    }
    var rest = rows.length - out.regions.length;
    if (rest > 0 || pic.hidden) {
      out.more = (rest > 0 ? rest + ' more on this side' : '') + (rest > 0 && pic.hidden ? '   ·   ' : '') +
                 (pic.hidden ? pic.hidden + ' round the far side, where nothing reads ' + (pic.hidden === 1 ? 'it' : 'them') : '');
    }
    /* WHAT TO DO. The two things Astra named, with this ship's own numbers. */
    var up = S.shieldUp ? S.shieldUp(ship) : !!(ship && ship.shield && ship.shieldHp > 0);
    var brace = S.braceOf ? S.braceOf(ship) : 1;
    var top = SS && SS.PIP_F ? SS.PIP_F[SS.PIP_F.length - 1] : 1.28;
    var pips = ship && ship.pips ? (ship.pips.shd | 0) : null;
    var leak = Math.round(100 * S.SHIELD_LEAK / brace), leakTop = Math.round(100 * S.SHIELD_LEAK / top);
    var pk = pic.pick;
    if (pic.quiet) {
      out.advice.push('This star winds no field: nothing here will snap.');
    } else if (!rows.length) {
      out.advice.push(pic.hidden ? 'Nothing is winding on this side. Watch the limb it turns in from.' : 'Nothing is winding. A quiet star, for now.');
      out.short = pic.hidden ? 'Nothing winding on this side. Watch the limb.' : '';
    } else if (pk && pk.phase !== 'winding' && pk.cme && pk.inPath) {
      var beamA = S.WIND_KMS2_PER_P * pk.peak / (up ? brace : 1) * (up ? 1 : S.SAIL_BARE);
      out.advice.push('A STORM IS COMING' + (lvl ? ':  ' + fmtP(pk.peak) + ', pushing ' + fmtMm(beamA) + ' beam-on' : '.'));
      out.short = 'STORM COMING' + (lvl ? ': ' + fmtP(pk.peak) + ', ' + fmtMm(beamA) + ' beam-on' : ': brace and turn in');
    } else if (pk && pk.phase === 'winding' && pk.inPathNow && pk.danger >= 0.55) {
      /* `winding` is asked because a region that has flared keeps its
       * strain for the afterglow: alone on the disc it was the pick, and
       * the page said "IF R1 ERUPTS" of one that just had. */
      var a1 = S.WIND_KMS2_PER_P * pk.peakNow / (up ? brace : 1) * (up ? 1 : S.SAIL_BARE);
      out.advice.push('IF ' + pk.label + ' ERUPTS' + (lvl ? ':  ' + fmtP(pk.peakNow) + ' here ' + fmtH(pk.flight) + ' after, pushing ' + fmtMm(a1) + ' beam-on'
                                                          : ' its storm comes here. Be ready for it.'));
      out.short = 'IF ' + pk.label + ' GOES' + (lvl ? ': ' + fmtP(pk.peakNow) + ' in ' + fmtH(pk.flight) + ', ' + fmtMm(a1) + ' beam-on' : ': its storm comes here');
    } else if (pk && pk.phase === 'winding' && pk.inPathNow) {
      out.advice.push(pk.label + ' is pointed at you and still slack. Keep an eye on it.');
      out.short = pk.label + ' points at you, still slack';
    } else {
      out.advice.push('Nothing wound up is pointed at you. The star turns: look again.');
      out.short = 'Nothing wound up points at you';
    }
    if (!pic.quiet) {
      out.advice.push(!ship || !ship.shield ? 'BRACE:  no shield fitted. All of a storm gets in.'
        : !up ? 'BRACE:  the shield is down. All of a storm gets in until it is back.'
        : 'BRACE:  shield power ' + (pips == null ? '' : pips + ' of 4, ') + leak + '% of a storm gets in' +
          (leak > leakTop ? '  (' + leakTop + '% at full power)' : '  —  as braced as she gets'));
      out.advice.push('TURN:  nose to the star takes a quarter of the push; beam-on takes all of it.');
    }
    return out;
  }

  /* ---- drawing ------------------------------------------------------------------ */
  function line(ctx, pts, cx, cy, R, colour, width, dim) {
    ctx.strokeStyle = colour; ctx.lineWidth = width;
    var on = false;
    ctx.beginPath();
    for (var i = 0; i < pts.length; i++) {
      var q = pts[i], vis = shows(q);
      if (!vis) { on = false; continue; }
      var x = cx + q[0] * R, y = cy - q[1] * R;
      if (on) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      on = true;
    }
    if (dim != null) ctx.globalAlpha = dim;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  /* The disc and everything standing on it, in a box R px to the limb.
   * `big` draws the ring's caption and the region labels at full size. */
  function drawDisc(ctx, cx, cy, R, pic, opts) {
    opts = opts || {};
    var S = global.Stellar, now = opts.now || 0, i, j;
    var col = pic.star.color || '#ffd9a0';
    ctx.save();
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    /* The standing field first, behind everything. */
    var dp = dipole(pic);
    for (i = 0; i < dp.length; i++) line(ctx, dp[i], cx, cy, R, 'rgba(110,190,215,0.22)', 1);
    /* The star, dimmed: the field is the subject, and a bright disc would
     * drown the lines drawn across it. */
    var g = ctx.createRadialGradient(cx - R * 0.15, cy - R * 0.15, R * 0.05, cx, cy, R);
    if (g && g.addColorStop) { g.addColorStop(0, 'rgba(70,58,44,1)'); g.addColorStop(0.8, 'rgba(46,36,28,1)'); g.addColorStop(1, 'rgba(24,18,16,1)'); }
    ctx.fillStyle = g || 'rgba(46,36,28,1)';
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fill();
    ctx.globalAlpha = 0.16; ctx.fillStyle = col;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.globalAlpha = 0.8;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke();
    ctx.globalAlpha = 1;
    /* Its own lines of latitude and longitude, near side only. */
    var gr = graticule(pic);
    for (i = 0; i < gr.length; i++) {
      var near = [];
      for (j = 0; j < gr[i].length; j++) near.push(gr[i][j][2] > 0 ? gr[i][j] : [0, 0, -1]);
      line(ctx, near, cx, cy, R, 'rgba(255,225,190,0.09)', 1);
    }
    /* Its pole, so "north up" can be seen to be true. */
    var B = pic.basis, ax = pic.p.axis || { x: 0, y: 0, z: 1 };
    var px = V.dot(ax, B.right), py = V.dot(ax, B.up);
    ctx.strokeStyle = 'rgba(180,240,255,0.35)'; ctx.lineWidth = 1;
    ctx.setLineDash([3, 4]);
    ctx.beginPath(); ctx.moveTo(cx + px * R * 1.02, cy - py * R * 1.02); ctx.lineTo(cx + px * R * 1.28, cy - py * R * 1.28);
    ctx.moveTo(cx - px * R * 1.02, cy + py * R * 1.02); ctx.lineTo(cx - px * R * 1.28, cy + py * R * 1.28); ctx.stroke();
    ctx.setLineDash([]);

    /* The ring: where on this disc the picked region's storm would have to
     * leave from to reach you. You are looking from the ship, so "at you"
     * is the middle of the disc, and the ring is the storm's own half-
     * width round it (with the soft edge exposureAt gives it). */
    var pk = pic.pick;
    if (pk && pk.phase === 'winding') {
      var reach = Math.min(Math.PI / 2, pk.halfWidth * 1.15), rr = Math.sin(reach) * R;
      ctx.strokeStyle = strainColour(pk.danger, 0.55); ctx.lineWidth = 1.2;
      ctx.setLineDash([6, 5]);
      ctx.beginPath(); ctx.arc(cx, cy, rr, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
      if (opts.big) {
        ctx.font = '10px ui-monospace, monospace';
        ctx.fillStyle = strainColour(pk.danger, 0.8);
        ctx.textAlign = 'center';
        ctx.fillText('inside the ring, ' + pk.label + ' is pointed at you', cx, cy + rr + 13 > cy + R - 4 ? cy + R + 30 : cy + rr + 13);
        ctx.textAlign = 'left';
      }
    }

    /* The regions, least threatening first so the worst is drawn on top. */
    for (i = pic.rows.length - 1; i >= 0; i--) {
      var row = pic.rows[i], loops = arcade(pic, row, now);
      var flare = row.phase === 'flare', spent = row.phase === 'relaxing';
      var pulse = row.danger >= 1 && !flare && !spent ? 0.72 + 0.28 * Math.sin(now * 5) : 1;
      var colr = flare ? 'rgba(255,250,235,' + (0.55 + 0.45 * row.F) + ')'
               : spent ? 'rgba(120,150,190,0.7)' : strainColour(row.danger, pulse);
      var wdt = (opts.big ? 1.5 : 1.1) + (row.danger >= 0.55 ? 0.6 : 0) + (flare ? 0.8 * row.F : 0);
      for (j = 0; j < loops.length; j++) line(ctx, loops[j], cx, cy, R, colr, wdt);
      var c = row.dirNow, sx = cx + V.dot(c, B.right) * R, sy = cy - V.dot(c, B.up) * R;
      if (flare && row.F > 0.02) {
        /* The flash, where it is: the same light the cockpit calls. */
        var fr = R * (0.05 + 0.16 * row.size01) * (0.5 + row.F);
        var fg = ctx.createRadialGradient(sx, sy, 0, sx, sy, fr);
        if (fg && fg.addColorStop) { fg.addColorStop(0, 'rgba(255,255,255,' + (0.9 * row.F) + ')'); fg.addColorStop(1, 'rgba(255,240,200,0)'); }
        ctx.fillStyle = fg || 'rgba(255,255,255,0.3)';
        ctx.beginPath(); ctx.arc(sx, sy, fr, 0, TAU); ctx.fill();
      }
      if (i < LIST_MAX) {
        ctx.font = 'bold ' + (opts.big ? 11 : 9) + 'px ui-monospace, monospace';
        ctx.fillStyle = flare ? '#fff6dc' : spent ? 'rgba(150,175,205,0.9)' : strainColour(row.danger, 1);
        var off = R * (0.16 + 0.2 * row.size01) + 6;
        var lx = sx + (sx >= cx ? off : -off - (opts.big ? 16 : 12)), ly = sy - off * 0.55;
        ctx.fillText(row.label, lx, ly);
      }
    }
    /* You: the middle of the disc is the point under the ship. */
    ctx.strokeStyle = 'rgba(200,255,220,0.75)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(cx - 5, cy); ctx.lineTo(cx + 5, cy); ctx.moveTo(cx, cy - 5); ctx.lineTo(cx, cy + 5); ctx.stroke();
    ctx.restore();
  }

  /* A strain bar: filled to the strain, with the 70% floor marked on it. */
  function drawBar(ctx, x, y, w, h, row) {
    var S = global.Stellar;
    ctx.fillStyle = 'rgba(120,170,200,0.16)'; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = strainColour(row.danger, 0.95); ctx.fillRect(x, y, w * clamp(row.strain, 0, 1), h);
    ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.fillRect(x + w * S.STRAIN_FLOOR - 0.5, y - 2, 1, h + 4);
  }

  /* THE SCANNER'S STAR LAYER: the whole page between `top` and `bottom`,
   * above the layer buttons. env: { ship, pos, sys, t, lvl, now, star,
   * wind (G.rad.wind or null), ink: {head, sub, dim} }. Returns the
   * picture it drew, for the caller's keys. */
  function drawLayer(ctx, w, top, bottom, env) {
    var pic = picture(env.sys, env.pos, env.t, { star: env.star });
    var W = words(pic, env.ship, env.lvl);
    var ink = env.ink || {};
    var x0 = 44, pad = 14;
    ctx.save();
    ctx.font = 'bold 15px ui-monospace, monospace';
    ctx.fillStyle = ink.head || '#b4f0ff';
    ctx.fillText(W.head, x0, top + 26);
    ctx.font = 'bold 11px ui-monospace, monospace';
    ctx.fillStyle = ink.sub || '#7fd6c0';
    ctx.fillText(W.sub, x0, top + 44);
    if (!pic) {
      ctx.font = 'bold 13px ui-monospace, monospace'; ctx.fillStyle = '#5d8fa4';
      ctx.fillText(W.advice[0], 16, top + 76);
      ctx.restore();
      return null;
    }
    /* Geometry: the disc on the left with room for what stands off its
     * limb, the list on the right - the gravity page's own split. */
    var panelW = Math.min(470, Math.max(330, Math.round(w * 0.34)));
    var boxY = top + 58;
    var box = Math.max(220, Math.min(w - panelW - pad * 3 - x0, bottom - boxY - 62));
    var R = box / 2 / 1.5, cx = x0 + box / 2, cy = boxY + box / 2;
    drawDisc(ctx, cx, cy, R, pic, { now: env.now, big: true });

    /* The key to the colours, under the disc. */
    var ky = boxY + box + 12, kx = x0;
    ctx.font = '10px ui-monospace, monospace';
    var keyItems = [[0.1, 'slack'], [0.6, 'wound tight'], [1, 'can go at any moment']];
    for (var k = 0; k < keyItems.length; k++) {
      ctx.strokeStyle = strainColour(keyItems[k][0], 1); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(kx, ky - 3); ctx.lineTo(kx + 18, ky - 3); ctx.stroke();
      ctx.fillStyle = ink.dim || '#6aa8ba';
      ctx.fillText(keyItems[k][1], kx + 23, ky);
      kx += 31 + ctx.measureText(keyItems[k][1]).width + 4;
    }
    ctx.fillStyle = ink.dim || '#6aa8ba';
    ctx.fillText('+ you   ·   north up', kx + 4, ky);

    /* The list. */
    var px = x0 + box + pad * 2, pw = Math.max(200, w - px - 14), y = boxY + 4;
    ctx.font = 'bold 11px ui-monospace, monospace';
    ctx.fillStyle = ink.sub || '#7fd6c0';
    ctx.fillText('ACTIVE REGIONS' + (pic.rows.length ? '   ' + pic.rows.length + ' on this side' : ''), px, y);
    y += 8;
    for (var i = 0; i < W.regions.length; i++) {
      var rw = W.regions[i], row = pic.rows[i];
      y += 20;
      ctx.font = 'bold 12px ui-monospace, monospace';
      ctx.fillStyle = rw.phase === 'flare' ? '#fff6dc' : rw.phase === 'relaxing' ? 'rgba(150,175,205,0.9)' : strainColour(rw.danger, 1);
      ctx.fillText(clip(ctx, rw.l1, pw), px, y);
      if (rw.phase === 'winding') { y += 7; drawBar(ctx, px, y, Math.min(pw, 260), 5, row); y += 5; }
      y += 15;
      ctx.font = '11px ui-monospace, monospace';
      ctx.fillStyle = ink.dim || '#6aa8ba';
      ctx.fillText(clip(ctx, rw.l2, pw), px, y);
      y += 4;
    }
    if (W.more) {
      y += 20; ctx.font = 'italic 10px ui-monospace, monospace'; ctx.fillStyle = ink.dim || '#6aa8ba';
      ctx.fillText(clip(ctx, W.more, pw), px, y);
    }
    /* What to do, and what is happening to her now. */
    y += 30;
    ctx.font = 'bold 11px ui-monospace, monospace';
    ctx.fillStyle = ink.sub || '#7fd6c0';
    ctx.fillText('WHAT TO DO', px, y);
    var wd = env.wind;
    if (wd && wd.P >= 0.01) {
      y += 18; ctx.font = 'bold 12px ui-monospace, monospace'; ctx.fillStyle = '#ff7a6a';
      ctx.fillText(clip(ctx, 'IN A STORM NOW:  ' + fmtP(wd.P) + ', pushing ' + fmtMm(wd.a) + '  ·  she is showing ' + Math.round(wd.sail * 100) + '% to it', pw), px, y);
    }
    for (var a = 0; a < W.advice.length; a++) {
      y += 18;
      ctx.font = (a === 0 ? 'bold ' : '') + '12px ui-monospace, monospace';
      ctx.fillStyle = a === 0 ? (pic.pick && pic.pick.danger >= 0.55 && /ERUPTS|STORM/.test(W.advice[0]) ? '#ffd27a' : '#cfe6d8') : '#9fc4d4';
      ctx.fillText(clip(ctx, W.advice[a], pw), px, y);
    }
    if (W.note) {
      y += 26; ctx.font = 'italic 10px ui-monospace, monospace'; ctx.fillStyle = ink.dim || '#6aa8ba';
      ctx.fillText(clip(ctx, W.note, pw), px, y);
    }
    ctx.restore();
    return pic;
  }

  /* Cut a line to a width, with an ellipsis: a long star name must not run
   * off the page or under the buttons. */
  function clip(ctx, s, w) {
    if (!ctx.measureText || ctx.measureText(s).width <= w) return s;
    while (s.length > 4 && ctx.measureText(s + '…').width > w) s = s.slice(0, -1);
    return s + '…';
  }

  /* THE COCKPIT PANEL PAGE: the same picture in a panel's 460 by 178, with
   * room for two regions. The caller owns the panel's frame, its title bar
   * and its soft-key strip (main.js mfdShell), and puts panelFoot() in the
   * strip; this fills the body between env.top and env.bottom. */
  function panelFoot(pic, W, wind) {
    if (wind && wind.P >= 0.01) return 'STORM ' + fmtP(wind.P) + '  ·  ' + fmtMm(wind.a) + '  ·  showing ' + Math.round(wind.sail * 100) + '% to it';
    return W.short || W.advice[0] || '';
  }
  function drawPanel(ctx, w, env) {
    var pic = env.pic, W = env.words, ink = env.ink || {};
    var top = env.top, bottom = env.bottom;
    ctx.save();
    if (!pic) {
      ctx.font = 'bold 11px ui-monospace, monospace'; ctx.fillStyle = ink.dim || '#6aa8ba';
      ctx.fillText(W.advice[0], 12, top + 20);
      ctx.restore(); return;
    }
    var R = Math.min(46, (bottom - top - 6) / 2 / 1.42), cx = 10 + R * 1.42, cy = (top + bottom) / 2;
    drawDisc(ctx, cx, cy, R, pic, { now: env.now, big: false });
    var px = cx + R * 1.42 + 8, pw = w - px - 10, y = top + 12;
    ctx.font = 'bold 11px ui-monospace, monospace';
    ctx.fillStyle = ink.head || '#d8f0c8';
    ctx.fillText(clip(ctx, (pic.star.name || 'STAR').toUpperCase() + '  ·  ' +
                 (pic.quiet ? 'no field winds here' : pic.rows.length ? pic.rows.length + ' region' + (pic.rows.length === 1 ? '' : 's') + ' in view' : 'quiet'), pw), px, y);
    var n = Math.min(2, W.regions.length);
    for (var i = 0; i < n; i++) {
      var rw = W.regions[i], row = pic.rows[i];
      y += 18;
      ctx.font = 'bold 10px ui-monospace, monospace';
      ctx.fillStyle = rw.phase === 'flare' ? '#fff6dc' : rw.phase === 'relaxing' ? 'rgba(150,175,205,0.9)' : strainColour(rw.danger, 1);
      ctx.fillText(clip(ctx, rw.l1, pw), px, y);
      if (rw.phase === 'winding') { y += 5; drawBar(ctx, px, y, Math.min(pw, 170), 4, row); y += 3; }
      y += 12;
      ctx.font = '10px ui-monospace, monospace';
      ctx.fillStyle = ink.dim || '#6aa8ba';
      ctx.fillText(clip(ctx, rw.s2 || rw.l2, pw), px, y);
    }
    if (!n) {
      ctx.font = '10px ui-monospace, monospace'; ctx.fillStyle = ink.dim || '#6aa8ba';
      for (var a = 1; a < W.advice.length && a < 3; a++) { y += 16; ctx.fillText(clip(ctx, W.advice[a], pw), px, y); }
    }
    ctx.restore();
  }

  var FieldView = {
    picture: picture, words: words, arcade: arcade, dipole: dipole, graticule: graticule, shows: shows,
    strainColour: strainColour, threatOf: threatOf,
    drawDisc: drawDisc, drawLayer: drawLayer, drawPanel: drawPanel, panelFoot: panelFoot,
    LIST_MAX: LIST_MAX, SEG: SEG
  };
  global.FieldView = FieldView;
  if (typeof module !== 'undefined' && module.exports) module.exports = FieldView;
})(typeof window !== 'undefined' ? window : globalThis);
