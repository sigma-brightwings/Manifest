/* starviewer.js - THE STAR VIEW, inside the game (2026-12-24).
 *
 * Astra: "this star view should be incorporated into the game when you
 * click on a star in the galaxy map and then choose like view star to get
 * its like metallicity and how reactive it is", and then: "from a distance
 * and based on what you have installed on your ship, you can tell how
 * magnetically active it is, if it's going to irradiate your crew to
 * death, how much it flares, and as well as like the political and social
 * status, technological status as well of that star system. If it's an
 * unexplored star system that nobody has seen in the game yet, then it
 * should be treated as a high value survey target."
 *
 * WHY THIS IS NOT THE TEST PAGE ANY MORE. Until today V on the chart
 * opened src/starview.html in a frame over the game: a second graphics
 * context, a full-screen shader of its own, and the game still holding the
 * first. On Astra's machine that froze everything until Escape and then
 * for about a minute more. Here the star is drawn by the game's own
 * renderer (gl.js, the star-surface program it compiled at start-up and
 * already draws every close star with), into a window on a page of the
 * game's own, and the world behind it is not drawn at all while it is up.
 * One context, one program, nothing new to compile.
 *
 * WHAT YOU CAN READ DEPENDS ON WHAT IS BOLTED TO YOUR SHIP. Light alone
 * (any ship, any distance) gives the star's class, colour, size, age and
 * metals: that is what a spectrum of a point of light is. The scanner
 * reads its activity - in words at grade 1, in numbers at grade 2, its
 * X-rays at grade 3 - and with it what its light would do to a crew. The
 * magnetometer reads its field. The filters you have fitted are what the
 * dose is worked out behind. Each section that your fit cannot read says
 * what would read it.
 *
 * WHO LIVES THERE is the chart's rule (screens.js): a system you have
 * been to shows its government, factions, ports and how developed it is;
 * one you have not shows only whose flag it is under, which is public, and
 * whether any port's beacon can be heard. A system that nobody has charted
 * - no flag, no beacon, not on any sheet you hold - is a HIGH-VALUE SURVEY
 * TARGET, priced the way the Cartographers price it (charts.js).
 *
 * The game is paused while the view is up, as it is in the station
 * designer: it is a page you read, and nothing should hit you while you do.
 *
 * reading() is pure and is what test/starviewer.test.js holds; the rest is
 * drawing and input. Nothing here draws from the seed or writes to G
 * outside its own G.starViewer.
 */
(function (global) {
  'use strict';

  var DEG = Math.PI / 180;
  var AU_KM = 1.495978707e8, R_SUN_KM = 695700, M_SUN_KG = 1.98847e30;

  /* The filters the surface shader knows (starsurface.js uMode), in the
   * order the buttons run, and what each needs fitted. */
  var MODES = [
    { mode: 0, label: 'WHITE', need: null, what: 'white light, what the eye sees' },
    { mode: 1, label: 'IR 1.6\u00b5m', need: { scan: 1 }, what: 'shortwave infrared, 1.6 microns, the deepest look into it' },
    { mode: 3, label: 'H-ALPHA', need: { scan: 1 }, what: 'H-alpha, the loops and prominences' },
    { mode: 7, label: 'H-GAMMA', need: { scan: 1 }, what: 'H-gamma, the same hydrogen lower down' },
    { mode: 2, label: 'Ca II K', need: { scan: 1 }, what: 'calcium K, its active regions' },
    { mode: 8, label: 'UV 160nm', need: { scan: 3 }, what: 'far ultraviolet, the hot gas over its active regions' },
    { mode: 4, label: 'DOPPLER', need: { scan: 2 }, what: 'Doppler, the surface moving toward and away' },
    { mode: 5, label: 'X-RAY', need: { scan: 3 }, what: 'soft X-ray, its hot corona' },
    { mode: 6, label: 'FIELD', need: { mag: 1 }, what: 'magnetogram, the field\'s two signs' }
  ];
  var SPEEDS = [{ k: 1, label: '1\u00d7' }, { k: 60, label: '1 min/s' }, { k: 3600, label: '1 h/s' }];

  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function smooth(a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }

  /* ---- what the ship has fitted ------------------------------------------ */
  function gearOf(ship) {
    var C = global.Combat;
    return {
      scan: (C && C.scanLevel && ship) ? C.scanLevel(ship) : 0,
      mag: (C && C.magLevel && ship) ? C.magLevel(ship) : 0,
      filters: (ship && ship.filters) || {}
    };
  }
  function allowed(m, gear) {
    if (!m.need) return true;
    if (m.need.scan && gear.scan < m.need.scan) return false;
    if (m.need.mag && gear.mag < m.need.mag) return false;
    return true;
  }
  function needText(need) {
    if (!need) return '';
    if (need.mag) return 'needs a magnetometer';
    return 'needs a grade ' + need.scan + ' scanner';
  }

  /* ---- numbers in words ------------------------------------------------- */
  function sig(x, n) {
    if (!(x > 0)) return '0';
    if (x >= 1000) return String(Math.round(x));
    return String(+x.toPrecision(n || 2));
  }
  function sci(x) {
    if (!(x > 0)) return '0';
    var e = Math.floor(Math.log(x) / Math.LN10), m = x / Math.pow(10, e);
    return (Math.round(m * 10) / 10) + '\u00d710^' + e;
  }
  function gauss(B) {
    if (B >= 1e9) return sci(B) + ' G';
    if (B >= 1e6) return sig(B / 1e6, 2) + ' MG';
    if (B >= 1e3) return sig(B / 1e3, 2) + ' kG';
    return sig(B, 2) + ' G';
  }
  /* A dose rate in the unit that keeps it readable. */
  function svh(x) {
    if (!(x > 0)) return '0 Sv/h';
    if (x < 1e-3) return sig(x * 1e6, 2) + ' \u00b5Sv/h';
    if (x < 1) return sig(x * 1e3, 2) + ' mSv/h';
    return sig(x, 2) + ' Sv/h';
  }
  function hoursText(h) {
    if (h < 1) return Math.max(1, Math.round(h * 60)) + ' minutes';
    if (h < 48) return sig(h, 2) + ' hours';
    if (h < 24 * 90) return Math.round(h / 24) + ' days';
    if (h < 24 * 365 * 3) return Math.round(h / 24 / 30) + ' months';
    return Math.round(h / 24 / 365) + ' years';
  }
  function everyText(perDay) {
    if (!(perDay > 0)) return 'none';
    if (perDay >= 1.5) return 'about ' + Math.round(perDay) + ' a day';
    if (perDay >= 0.7) return 'about one a day';
    var days = 1 / perDay;
    if (days < 60) return 'one every ' + Math.round(days) + ' days';
    if (days < 730) return 'one every ' + Math.round(days / 30) + ' months';
    return 'one every ' + Math.round(days / 365) + ' years';
  }
  var FILTER_NAME = { uvbc: 'UV-C/B', blue: 'UV-A/blue', hard: 'X/gamma' };

  /* What a development figure means to someone reading a chart. The
   * economy's `dev` is the game's tech level (generate.js portBlocks). */
  function techWord(dev) {
    return dev >= 0.8 ? 'core world, high technology'
         : dev >= 0.6 ? 'advanced, industrial'
         : dev >= 0.4 ? 'developed'
         : dev >= 0.2 ? 'developing'
         : 'frontier sheds and landing strips';
  }
  function holdWord(ctl) {
    return ctl >= 0.8 ? 'firmly held' : ctl >= 0.55 ? 'held' : ctl >= 0.35 ? 'its contested edge' : 'its frontier';
  }

  function kindText(b) {
    if (!b) return '';
    if (b.variantCls) return 'class ' + b.variantCls + (b.variantLabel ? ' ' + b.variantLabel : '');
    return 'class ' + (b.type || b.cls || '?') + (b.exoticLabel ? ' ' + b.exoticLabel : '');
  }
  function starsOf(sys) {
    var list = (sys && sys.stars) ? sys.stars.filter(function (b) { return b && b.kind === 'star'; }) : [];
    if (!list.length && sys && sys.root && sys.root.kind === 'star') list = [sys.root];
    return list;
  }

  /* ---- THE READING -------------------------------------------------------
   * Everything the page says about one star of one system, as sections of
   * rows, for a ship with this fit. `o`:
   *   G       the game (visited, charted, galaxy, here, t)
   *   star    the galaxy's star (the chart's dot)
   *   sys     its system, as the game built it
   *   body    which of the system's stars is being looked at
   *   ship    whose instruments read it
   * A section has `title`, `rows` ([label, value]) and, when the fit cannot
   * read it, `lock` (what would) instead of rows. `target` is set when the
   * system is worth surveying. */
  function reading(o) {
    var G = o.G || {}, star = o.star, sys = o.sys, b = o.body, ship = o.ship;
    var St = global.Stellar, Sv = global.Survey, SS = global.StarSurface, Ch = global.Charts,
        Gal = global.Galaxy, Cb = global.Combat;
    var gear = gearOf(ship);
    var out = { gear: gear, sections: [], target: null };
    if (!b) return out;
    var gp = SS && SS.gameParams ? SS.gameParams(b) : null;
    var exo = b.exotic || null;

    /* LIGHT ALONE: any ship, any distance. */
    var rows = [];
    rows.push(['type', kindText(b)]);
    var L = b.luminosity || 0;
    rows.push(['light', (b.temp || 0) + ' K \u00b7 ' + (L >= 100 ? Math.round(L) : sig(L, 2)) + ' L\u2609']);
    var mSol = (b.mass || 0) / M_SUN_KG, rSol = (b.radius || 0) / R_SUN_KM;
    rows.push(['size', sig(mSol, 2) + ' M\u2609 \u00b7 ' + (rSol < 0.01 ? sig(b.radius, 2) + ' km' : sig(rSol, 2) + ' R\u2609')]);
    if (gp && !exo && gp.ageFrac > 0 && mSol > 0) {
      var life = 10 * Math.pow(mSol, -2.5), age = gp.ageFrac * life;
      rows.push(['age', 'about ' + sig(age, 2) + ' billion years' + (gp.ageFrac > 1 ? ', past its main sequence' : ', ' + Math.round(gp.ageFrac * 100) + '% of its life')]);
    }
    var feh = typeof b.metallicity === 'number' ? b.metallicity : (star && star.metallicity) || 0;
    var mr = Sv && Sv.metallicityReading ? Sv.metallicityReading(feh, exo) : null;
    if (mr) rows.push(['metals', mr.line]);
    if (G.here && star && G.here !== star && Gal && Gal.distance3) {
      var ly = Gal.distance3(G.here, star);
      rows.push(['distance', sig(ly, 3) + ' ly \u00b7 this light left it ' + (ly < 1.5 ? 'a year' : Math.round(ly) + ' years') + ' ago']);
    } else if (G.here && star && G.here === star) {
      rows.push(['distance', 'you are here']);
    }
    out.sections.push({ title: 'THE STAR', rows: rows });

    var p = St && St.profile ? St.profile(b) : null;
    var d = St && St.describe ? St.describe(b) : null;

    /* ACTIVITY: the scanner. */
    var act = { title: 'ACTIVITY', rows: [] };
    if (!p || !d) act.lock = 'no reading';
    else if (gear.scan < 1) act.lock = 'Fit a scanner to read its flares and spots from here.';
    else {
      act.rows.push(['activity', d.word]);
      act.rows.push(['big flares', d.bigPerDay > 0 ? everyText(d.bigPerDay) : 'none']);
      if (p.giantPerDay > 0) act.rows.push(['giant flares', everyText(p.giantPerDay)]);
      if (gear.scan >= 2) {
        act.rows.push(['spin', d.rotation + ' \u00b7 convection ' + d.convection]);
        if (p.spots > 0) act.rows.push(['spots', sig(p.spots * 100, 2) + '% of the disc']);
        if (d.bigPerDay > 0 && p.cmeEscape > 0) {
          act.rows.push(['storms', (p.cmeEscape >= 0.99 ? 'every big flare throws one' : Math.round(p.cmeEscape * 100) + '% of big flares throw one') + ', ' +
                         Math.round(p.cmeSpeed[0]) + '\u2013' + Math.round(p.cmeSpeed[1]) + ' km/s']);
        }
      } else act.more = 'A grade 2 scanner gives the numbers.';
      if (gear.scan >= 3 && p.rx > 0) act.rows.push(['X-rays', 'L\u2093/L = 10^' + (Math.log(p.rx) / Math.LN10).toFixed(1)]);
    }
    out.sections.push(act);

    /* THE FIELD: the magnetometer. */
    var fld = { title: 'MAGNETIC FIELD', rows: [] };
    if (gear.mag < 1) fld.lock = 'Fit a magnetometer to measure its field (the Zeeman split of its lines).';
    else if (gp) {
      if (gp.nsField) {
        fld.rows.push(['field', gauss(gp.nsField.B) + (gp.nsField.B > 4.4e13 ? ', past the quantum limit: a magnetar' : '')]);
        fld.rows.push(['tilt', Math.round(gp.nsField.tilt / DEG) + '\u00b0 off its spin']);
      } else if (gp.wd) {
        fld.rows.push(['field', gp.wd.B > 0 ? gauss(gp.wd.B) + ', a magnetic white dwarf' : 'too weak to split its lines']);
      } else if (b.variant === 'Ap' || (gp.fossil && gp.fossil.B > 300)) {
        fld.rows.push(['field', gauss(gp.fossil.B) + ' fossil field, frozen in since it formed']);
        fld.rows.push(['tilt', Math.round(gp.fossil.tilt / DEG) + '\u00b0 off its spin']);
      } else if (p && p.activity > 0.03 && p.conv > 0.02) {
        var Bs = Math.round(2500 + 2500 * (1 - smooth(3200, 6000, b.temp || 5772)));
        fld.rows.push(['field', gauss(Bs) + ' in its spots, made by its own convection']);
        fld.rows.push(['strength', p.activity >= 0.6 ? 'strong and tangled' : p.activity >= 0.25 ? 'moderate' : 'weak']);
      } else {
        fld.rows.push(['field', 'weak: a fossil field of about ' + gauss(gp.fossil ? gp.fossil.B : 1)]);
      }
    } else fld.rows.push(['field', 'no reading']);
    out.sections.push(fld);

    /* WHAT IT WOULD DO TO A CREW: the scanner reads the light, your
     * filters are what it is worked out behind. At the orbit where its
     * light is as strong as the Sun's at Earth: where a crew would want to
     * be, and where its worlds would be lived on. */
    var dose = { title: 'CREW RADIATION', rows: [] };
    if (!p || !St || !St.exposureAt) dose.lock = 'no reading';
    else if (gear.scan < 1) dose.lock = 'Fit a scanner to measure its UV and X-ray light.';
    else {
      var rAU = Math.max(0.002, Math.sqrt(Math.max(1e-8, L)));
      var pos = { x: rAU * AU_KM, y: 0, z: 0 };
      var ex = St.exposureAt({ stars: [b] }, pos, G.t || 0, { noEvents: true });
      var probe = { filters: gear.filters };
      var rt = St.ratesFor(probe, ex);
      var crew = rt.crewRate;
      var lethal = St.CREW_LETHAL_SV || 4.5;
      var verdict = crew < 1e-4 ? 'safe to live by'
                  : crew < 0.01 ? 'a long stay adds up: 1 Sv in ' + hoursText(1 / crew)
                  : crew < 0.25 ? 'a crew is sick within ' + hoursText(1 / crew)
                  : 'deadly: a crew gets a lethal dose in ' + hoursText(lethal / crew);
      dose.rows.push(['steady light', verdict]);
      dose.where = 'at its temperate orbit, ' + sig(rAU, 2) + ' AU out, behind your filters';
      /* A big flare's storm there: what a shield is for. */
      if (d && d.bigPerDay > 0 && St.stormPeakAt) {
        var P = St.stormPeakAt(p, { e: p.e0 * 3, halfWidth: 1 }, 1 / (rAU * rAU), 0);
        var bare = P * (St.P_SV_H || 0.1) * (gear.filters.hard ? 0.7 : 1);
        var shielded = bare * (St.SHIELD_LEAK || 0.2);
        var sWord = bare < 0.01 ? 'harmless' : shielded < 0.25 ? 'keep your shield up' : 'a shield is not enough: run';
        dose.rows.push(['flare storms', sWord + (gear.scan >= 2 ? ' (' + svh(bare) + ' bare, ' + svh(shielded) + ' shielded)' : '')]);
      }
      if (gear.scan >= 2) dose.rows.push(['dose rate', svh(crew) + ' to the crew, ' + svh(rt.pilotRate) + ' at the helm']);
      var wants = d ? d.wants : [];
      var missing = wants.filter(function (w) { return !gear.filters[w]; });
      if (wants.length) {
        dose.rows.push(['filters', missing.length ? 'fit ' + missing.map(function (w) { return FILTER_NAME[w]; }).join(', ')
                                                  : 'you have all it calls for']);
      }
    }
    out.sections.push(dose);

    /* WHO LIVES THERE. */
    var soc = { title: 'THE SYSTEM', rows: [] };
    var galaxy = G.galaxy;
    var fac = (galaxy && galaxy.factionById && star) ? galaxy.factionById[star.factionId] : null;
    var ctl = (Gal && Gal.control && galaxy && star) ? Gal.control(galaxy, star) : 0;
    soc.rows.push(['flag', fac ? fac.name + ', ' + holdWord(ctl) : 'nobody\'s']);
    var visited = !!(G.visited && star && G.visited[star.id]);
    var nPorts = sys && sys.ports ? sys.ports.length : 0;
    if (visited && sys) {
      soc.rows.push(['government', sys.government ? sys.government.name : '\u2014']);
      if (sys.factions && sys.factions.length) soc.rows.push(['factions', sys.factions.map(function (f) { return f.name; }).join(', ')]);
      soc.rows.push(['ports', nPorts ? String(nPorts) : 'none']);
      if (typeof sys.development === 'number') soc.rows.push(['technology', techWord(sys.development) + ' (' + Math.round(sys.development * 100) + '%)']);
      if (sys.violence !== undefined && Cb && Cb.violenceLabel) soc.rows.push(['violence', sys.violence + ' / 100, ' + Cb.violenceLabel(sys.violence)]);
      if (sys.corruption !== undefined && Cb && Cb.corruptionLabel) soc.rows.push(['corruption', sys.corruption + ' / 100, ' + Cb.corruptionLabel(sys.corruption)]);
      if (sys.heldBy === 'pirate') soc.rows.push(['territory', 'pirate held: no law, no customs']);
      else if (sys.pirateHeld) soc.rows.push(['territory', 'Syndicate held']);
    } else {
      soc.rows.push(['beacons', nPorts ? 'port beacons heard' : 'none heard']);
      soc.note = 'Who lives there and who runs it is unknown until somebody goes.';
    }
    if (star && star.restricted && (visited || (G.charted && G.charted[star.id]))) {
      soc.rows.push(['access', star.restricted.label + ', transponder required']);
    }
    out.sections.push(soc);

    /* WORTH SURVEYING. The Cartographers' own price for a sheet of an
     * Earth-sized world here (charts.js value, at full coverage). */
    if (!visited && Ch && Ch.knownness && star) {
      var known = Ch.knownness(galaxy, star, sys);
      var charted = !!(G.charted && G.charted[star.id]);
      var novelty = Ch.noveltyOf(galaxy, star, sys), reach = Ch.reachOf(galaxy, star);
      var pay = Math.round((Ch.CHART_BASE || 3600) * novelty * reach / 100) * 100;
      var worlds = sys && sys.bodies ? sys.bodies.filter(function (x) { return x.kind === 'planet'; }).length : 0;
      if (!charted && nPorts === 0 && known <= 0.15) {
        out.target = { level: 'high', title: 'HIGH-VALUE SURVEY TARGET',
                       text: 'Nobody has charted it: no flag, no beacon. The Cartographers pay up to about ' + pay +
                             ' cr for a full sheet of each Earth-sized world' + (worlds ? ', and ' + worlds + ' planets show in transit.' : '.') };
      } else if (novelty >= 0.5) {
        out.target = { level: 'frontier', title: 'LIGHTLY CHARTED',
                       text: 'A sheet of an Earth-sized world here still pays up to about ' + pay + ' cr.' };
      }
    }
    return out;
  }

  /* ---- the open view ----------------------------------------------------- */
  var bound = null;           // what main.js hands over (bind)
  function bind(api) { bound = api; }
  function G0() { return bound && bound.G; }

  function isOpen() { var G = G0(); return !!(G && G.starViewer); }
  function open(star) {
    var G = G0();
    if (!G || !star || !bound.systemFor) return false;
    var sys = bound.systemFor(star);
    var stars = starsOf(sys);
    if (!stars.length) { if (bound.say) bound.say('No star to look at there', 3); return false; }
    G.keys = {};
    G.starViewer = { star: star, sys: sys, stars: stars, i: 0, mode: 0, lat: 18 * DEG, lon: 0,
                     speed: 1, t: G.t || 0, drag: null, scroll: 0, maxScroll: 0 };
    return true;
  }
  function close() { var G = G0(); if (G) G.starViewer = null; }

  function setMode(m) {
    var G = G0(), v = G && G.starViewer;
    if (!v) return;
    var gear = gearOf(G.ship);
    if (allowed(m, gear)) v.mode = m.mode;
  }
  function turn(dLon, dLat) {
    var G = G0(), v = G && G.starViewer;
    if (!v) return;
    v.lon += dLon; v.lat = clamp(v.lat + dLat, -80 * DEG, 80 * DEG);
  }
  function step(n) {
    var G = G0(), v = G && G.starViewer;
    if (!v || v.stars.length < 2) return;
    v.i = (v.i + n + v.stars.length) % v.stars.length;
    v.scroll = 0;
  }

  /* Keys while the view is up. All of them are the view's: the game is
   * paused behind it. */
  function key(e) {
    var G = G0(), v = G && G.starViewer;
    if (!v) return false;
    var k = e.key;
    if (k === 'Escape' || k === 'v' || k === 'V' || k === 'Backspace') { close(); return true; }
    if (k === 'ArrowLeft') { turn(-12 * DEG, 0); return true; }
    if (k === 'ArrowRight') { turn(12 * DEG, 0); return true; }
    if (k === 'ArrowUp') { turn(0, 10 * DEG); return true; }
    if (k === 'ArrowDown') { turn(0, -10 * DEG); return true; }
    if (k === '[' || k === ',') { step(-1); return true; }
    if (k === ']' || k === '.') { step(1); return true; }
    if (k === 't' || k === 'T') {
      var si = 0;
      for (var s = 0; s < SPEEDS.length; s++) if (SPEEDS[s].k === v.speed) si = s;
      v.speed = SPEEDS[(si + 1) % SPEEDS.length].k;
      return true;
    }
    if (/^[1-9]$/.test(k)) { setMode(MODES[+k - 1]); return true; }
    return true;
  }

  /* A drag on the star turns it; a drag or the wheel on the readings
   * scrolls them. x, y in the canvas's CSS pixels. */
  function mouse(type, x, y, dy) {
    var G = G0(), v = G && G.starViewer;
    if (!v) return false;
    var lay = v.layout;
    var inWin = lay && x >= lay.win.x && x <= lay.win.x + lay.win.s && y >= lay.win.y && y <= lay.win.y + lay.win.s;
    if (type === 'down') { v.drag = { x: x, y: y, win: inWin }; return true; }
    if (type === 'up') { v.drag = null; return true; }
    if (type === 'move' && v.drag) {
      var ddx = x - v.drag.x, ddy = y - v.drag.y;
      if (v.drag.win) turn(-ddx * 0.008, ddy * 0.008);
      else v.scroll = clamp(v.scroll - ddy, 0, v.maxScroll);
      v.drag.x = x; v.drag.y = y;
      return true;
    }
    if (type === 'wheel') { v.scroll = clamp(v.scroll + (dy > 0 ? 40 : -40), 0, v.maxScroll); return true; }
    return true;
  }

  /* ---- drawing ------------------------------------------------------------ */
  var FONT = 'ui-monospace, monospace';
  var BG = '#05070c';

  function layoutFor(W, H) {
    var wide = W >= 720 && W > H * 1.15;
    var top = 46;
    if (wide) {
      var s = Math.max(160, Math.min(H - top - 118, W * 0.5));
      return { wide: true, win: { x: 18, y: top, s: s }, ctl: { x: 18, y: top + s + 10, w: s },
               txt: { x: 18 + s + 26, y: top, w: W - (18 + s + 26) - 18, h: H - top - 14 } };
    }
    var s2 = Math.max(140, Math.min(W - 36, H * 0.4));
    var cy = top + s2 + 10;
    return { wide: false, win: { x: (W - s2) / 2, y: top, s: s2 }, ctl: { x: 18, y: cy, w: W - 36 },
             txt: { x: 18, y: cy + 92, w: W - 36, h: H - (cy + 92) - 10 } };
  }

  function button(ctx, x, y, w, h, label, fn, opts) {
    opts = opts || {};
    var G = G0();
    var over = G.cursor && G.cursor.active && G.cursor.x >= x && G.cursor.x <= x + w && G.cursor.y >= y && G.cursor.y <= y + h;
    ctx.save();
    ctx.fillStyle = opts.off ? 'rgba(14,20,28,0.8)' : opts.on ? 'rgba(70,40,14,0.95)' : over ? '#16505f' : 'rgba(12,32,42,0.95)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = opts.off ? 'rgba(74,151,176,0.25)' : opts.on ? '#ffb86b' : over ? '#b4f0ff' : 'rgba(74,151,176,0.6)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    ctx.font = (opts.bold ? 'bold ' : '') + (opts.font || 11) + 'px ' + FONT;
    ctx.fillStyle = opts.off ? '#3d5b68' : opts.on ? '#ffd36b' : over ? '#ffffff' : '#b4f0ff';
    ctx.textAlign = 'center';
    ctx.fillText(label, x + w / 2, y + h / 2 + (opts.font || 11) * 0.36);
    ctx.textAlign = 'left';
    ctx.restore();
    if (!opts.off && bound.hot) bound.hot(x, y, w, h, fn, opts.hint || label);
  }

  function wrap(ctx, text, width) {
    var words = String(text).split(' '), lines = [], line = '';
    for (var i = 0; i < words.length; i++) {
      var tryL = line ? line + ' ' + words[i] : words[i];
      if (ctx.measureText(tryL).width > width && line) { lines.push(line); line = words[i]; }
      else line = tryL;
    }
    if (line) lines.push(line);
    return lines;
  }

  /* The star in its window, by the game's own renderer: a camera of its
   * own a few radii out, looking at the star from (lat, lon) round its
   * pole, which is the system's +z. */
  function drawStar(v, b, W, H) {
    var GLW = global.GLWorld, R = global.Render;
    if (!GLW || !GLW.available || !R || !R.Camera) return false;
    var win = v.layout.win;
    var cam = new R.Camera();
    cam.fov = 40 * DEG;
    var rpx = win.s * 0.33;
    var flen = (0.5 * H) / Math.tan(cam.fov / 2);
    /* A magnetar is drawn by its glow, not its 12 km (stellar.js
     * drawnRadius), so it is framed by that too. */
    var St = global.Stellar;
    var Rk = (St && St.drawnRadius ? St.drawnRadius(b) : b.radius) || R_SUN_KM;
    var dist = Rk / Math.sin(Math.atan(rpx / flen));
    var cl = Math.cos(v.lat), eye = { x: dist * cl * Math.cos(v.lon), y: dist * cl * Math.sin(v.lon), z: dist * Math.sin(v.lat) };
    var f = { x: -eye.x / dist, y: -eye.y / dist, z: -eye.z / dist };
    cam.buildFree(eye, f, { x: 0, y: 0, z: 1 }, W, H);
    cam.cx = win.x + win.s / 2; cam.cy = win.y + win.s / 2;
    var origin = { x: 0, y: 0, z: 0 };
    var sp = cam.project(origin);
    if (!sp) return false;
    GLW.begin([0.004, 0.005, 0.009]);
    if (GLW.setStarMode) GLW.setStarMode(v.mode);
    GLW.queueBody(b, sp, rpx, cam, { x: -f.x, y: -f.y, z: -f.z }, v.t, origin);
    GLW.end();
    return true;
  }
  /* No graphics card layer: a plain disc in the star's colour, so the
   * readings still have something beside them. */
  function drawDisc(ctx, v, b) {
    var win = v.layout.win, cx = win.x + win.s / 2, cy = win.y + win.s / 2, r = win.s * 0.33;
    var g = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r * 2.4);
    g.addColorStop(0, b.color || '#fff3c4');
    g.addColorStop(0.42, b.color || '#fff3c4');
    g.addColorStop(0.45, 'rgba(255,220,160,0.25)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(win.x, win.y, win.s, win.s);
  }

  function frame(ctx, canvas, ps, dt) {
    var G = G0(), v = G && G.starViewer;
    if (!v) return;
    var W = canvas.width / ps, H = canvas.height / ps;
    v.t += (dt || 0) * v.speed;
    v.layout = layoutFor(W, H);
    var lay = v.layout, win = lay.win;
    var b = v.stars[v.i];
    var gear = gearOf(G.ship);
    if (!allowed(MODES.filter(function (m) { return m.mode === v.mode; })[0] || MODES[0], gear)) v.mode = 0;
    G.hotspots = [];

    var gpu = drawStar(v, b, W, H);
    ctx.setTransform(ps, 0, 0, ps, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, W, H);
    if (gpu) ctx.clearRect(win.x, win.y, win.s, win.s);
    else drawDisc(ctx, v, b);
    ctx.strokeStyle = 'rgba(74,151,176,0.5)';
    ctx.strokeRect(win.x - 0.5, win.y - 0.5, win.s + 1, win.s + 1);

    /* Header. */
    ctx.font = 'bold 14px ' + FONT;
    ctx.fillStyle = '#b4f0ff';
    ctx.fillText('STAR VIEW', 18, 28);
    ctx.fillStyle = v.star.color || '#ffffff';
    var title = (v.star.name || '').toUpperCase() + (v.stars.length > 1 ? '  \u00b7  STAR ' + (v.i + 1) + ' OF ' + v.stars.length : '');
    var tx0 = 18 + ctx.measureText('STAR VIEW  ').width, room = W - 130 - tx0;
    if (ctx.measureText(title).width > room) title = (v.star.name || '').toUpperCase();
    while (title.length > 4 && ctx.measureText(title).width > room) title = title.slice(0, -2);
    ctx.fillText(title, tx0, 28);
    button(ctx, W - 118, 10, 100, 24, '\u2715 BACK  Esc', close, { bold: true, font: 10, hint: 'back to the galaxy map' });

    /* Caption in the window: what you are looking at. */
    var cur = MODES.filter(function (m) { return m.mode === v.mode; })[0] || MODES[0];
    ctx.font = '10px ' + FONT;
    ctx.fillStyle = 'rgba(200,220,245,0.75)';
    ctx.fillText(cur.what, win.x + 8, win.y + win.s - 8);

    /* Controls: filters, then turning, time and which star. */
    var cx = lay.ctl.x, cy = lay.ctl.y, cw = lay.ctl.w;
    var bw = Math.max(52, Math.floor((cw - (MODES.length - 1) * 4) / MODES.length)), bh = 22;
    var perRow = Math.max(1, Math.floor((cw + 4) / (bw + 4)));
    for (var i = 0; i < MODES.length; i++) {
      var m = MODES[i], ok = allowed(m, gear);
      var bx = cx + (i % perRow) * (bw + 4), by = cy + Math.floor(i / perRow) * (bh + 4);
      (function (mm) {
        button(ctx, bx, by, bw, bh, mm.label, function () { setMode(mm); },
               { on: v.mode === mm.mode, off: !ok, font: 9, hint: ok ? mm.what : needText(mm.need) });
      })(m);
    }
    var rowsUsed = Math.ceil(MODES.length / perRow);
    var ry = cy + rowsUsed * (bh + 4) + 2;
    /* The arrows turn the star the way they point. */
    var aw = 30, ax = cx;
    button(ctx, ax, ry, aw, bh, '\u25c0', function () { turn(-15 * DEG, 0); }, { font: 11, hint: 'turn the star' });
    button(ctx, ax + aw + 4, ry, aw, bh, '\u25b2', function () { turn(0, 12 * DEG); }, { font: 11, hint: 'look from higher' });
    button(ctx, ax + 2 * (aw + 4), ry, aw, bh, '\u25bc', function () { turn(0, -12 * DEG); }, { font: 11, hint: 'look from lower' });
    button(ctx, ax + 3 * (aw + 4), ry, aw, bh, '\u25b6', function () { turn(15 * DEG, 0); }, { font: 11, hint: 'turn the star' });
    var sx = ax + 4 * (aw + 4) + 8;
    for (var si = 0; si < SPEEDS.length; si++) {
      (function (sp) {
        button(ctx, sx, ry, 60, bh, sp.label, function () { v.speed = sp.k; }, { on: v.speed === sp.k, font: 9, hint: 'how fast its time runs here' });
      })(SPEEDS[si]);
      sx += 64;
    }
    if (v.stars.length > 1) {
      var ny = ry + bh + 4;
      button(ctx, cx, ny, 30, bh, '\u25c0', function () { step(-1); }, { font: 11, hint: 'the other star' });
      ctx.font = '10px ' + FONT; ctx.fillStyle = '#cfe0ff';
      ctx.fillText('star ' + (v.i + 1) + ' of ' + v.stars.length + ': ' + kindText(b), cx + 38, ny + 15);
      button(ctx, cx + cw - 30, ny, 30, bh, '\u25b6', function () { step(1); }, { font: 11, hint: 'the other star' });
      ry = ny;
    }
    /* On a narrow screen the readings start under however many rows the
     * controls took. */
    if (!lay.wide) {
      lay.txt.y = ry + bh + 14;
      lay.txt.h = Math.max(60, H - lay.txt.y - 10);
    }

    /* The readings. */
    var rd = reading({ G: G, star: v.star, sys: v.sys, body: b, ship: G.ship });
    var tx = lay.txt.x, tw = lay.txt.w, ty0 = lay.txt.y, th = lay.txt.h;
    ctx.save();
    ctx.beginPath(); ctx.rect(tx - 2, ty0 - 2, tw + 4, th + 4); ctx.clip();
    var y = ty0 + 12 - v.scroll;
    var labW = Math.min(118, Math.floor(tw * 0.3));
    if (rd.target) {
      var gold = rd.target.level === 'high';
      ctx.font = 'bold 12px ' + FONT;
      ctx.fillStyle = gold ? '#ffd36b' : '#9fd8ff';
      ctx.fillText(rd.target.title, tx, y);
      y += 15;
      ctx.font = '11px ' + FONT;
      ctx.fillStyle = gold ? 'rgba(255,225,160,0.9)' : 'rgba(200,225,245,0.85)';
      wrap(ctx, rd.target.text, tw).forEach(function (ln) { ctx.fillText(ln, tx, y); y += 13; });
      y += 10;
    }
    rd.sections.forEach(function (sec) {
      ctx.font = 'bold 11px ' + FONT;
      ctx.fillStyle = '#7fd6c0';
      ctx.fillText(sec.title, tx, y);
      y += 15;
      if (sec.lock) {
        ctx.font = '11px ' + FONT;
        ctx.fillStyle = '#7a8aa3';
        wrap(ctx, sec.lock, tw).forEach(function (ln) { ctx.fillText(ln, tx, y); y += 13; });
      }
      sec.rows.forEach(function (r) {
        ctx.font = '11px ' + FONT;
        ctx.fillStyle = '#7e93b3';
        ctx.fillText(r[0], tx, y);
        ctx.fillStyle = '#cfe0ff';
        var lines = wrap(ctx, r[1], tw - labW);
        lines.forEach(function (ln, j) { ctx.fillText(ln, tx + labW, y + j * 13); });
        y += 13 * Math.max(1, lines.length) + 2;
      });
      var notes = [sec.where, sec.note, sec.more].filter(Boolean);
      notes.forEach(function (n) {
        ctx.font = '10px ' + FONT;
        ctx.fillStyle = 'rgba(160,185,220,0.7)';
        wrap(ctx, n, tw).forEach(function (ln) { ctx.fillText(ln, tx, y); y += 12; });
      });
      y += 10;
    });
    ctx.restore();
    v.maxScroll = Math.max(0, (y + v.scroll) - (ty0 + th));
    if (v.maxScroll > 0) {
      button(ctx, tx + tw - 26, ty0 + th - 50, 24, 22, '\u25b2', function () { v.scroll = clamp(v.scroll - 80, 0, v.maxScroll); }, { font: 10, hint: 'scroll up' });
      button(ctx, tx + tw - 26, ty0 + th - 24, 24, 22, '\u25bc', function () { v.scroll = clamp(v.scroll + 80, 0, v.maxScroll); }, { font: 10, hint: 'scroll down' });
    }

    /* Keys, for whoever has them. */
    if (lay.wide) {
      ctx.font = '10px ' + FONT;
      ctx.fillStyle = 'rgba(160,185,220,0.6)';
      ctx.fillText('1-9 filters \u00b7 arrow keys or drag turn it \u00b7 T time' + (v.stars.length > 1 ? ' \u00b7 [ ] the other star' : '') + ' \u00b7 Esc or V back', 18, H - 10);
    }
  }

  var StarViewer = {
    MODES: MODES, SPEEDS: SPEEDS,
    bind: bind, open: open, close: close, isOpen: isOpen, key: key, mouse: mouse, frame: frame,
    reading: reading, gearOf: gearOf, allowed: allowed, starsOf: starsOf, layoutFor: layoutFor,
    setMode: setMode, turn: turn, step: step
  };
  global.StarViewer = StarViewer;
  if (typeof module !== 'undefined' && module.exports) module.exports = StarViewer;
})(typeof window !== 'undefined' ? window : this);
