/* devlaunch.js — the developer's launcher: a test, written down (2026-12-19).
 *
 * Astra: "I want that developer harness app as a launcher for the game so
 * that I can give myself any ship, collection of components, orbit, etc."
 * And, of the station work: "where does it show things like the point of
 * view inside the stations?"
 *
 * The developer's panel (devharness.js, 1.6.0) changes the career you are
 * in. This file is the other half: it says where a test STARTS, as a
 * SCENARIO, and puts you there from nothing. A scenario is a small object —
 * seed, star, where (docked, in orbit, off a rock, near a body), how you
 * stand (seat, aboard, on the station deck), the hull and what is fitted,
 * the crew, the money and the clock, and the view. It can be saved by name,
 * copied as a link, and launched again, which is the point: the second run
 * of a test is the same test.
 *
 * THREE RULES, each one a doctrine from CLAUDE.md applied here.
 *
 *  1. THE SAME SCENARIO IS THE SAME START. Everything it places is a pure
 *     function of the seed, the scenario and the clock in it. The one thing
 *     it invents — the names of a crew it hands you — is drawn from its own
 *     substream, fork('devlaunch-crew'), so launching a test never moves a
 *     draw anything else was relying on (doctrine 2).
 *
 *  2. NOTHING HERE IS SAVED. A launch is the showcase's kind of start
 *     (G.showcase, which save.js refuses to store): a scratch run on, say,
 *     kawartha must not overwrite the career Astra is flying on kawartha,
 *     nor be resumed later as if it were one. The scenario is what you keep.
 *
 *  3. EVERY PART GOES THROUGH THE GAME'S OWN FUNCTIONS. The fit is
 *     Start.outfit — the one function every start dresses a ship with — so
 *     a refusal is canFit's refusal, in its words (doctrine 5). The orbit is
 *     Sim.circularOrbit or Sim.polarOrbit, the berth is Sim.dockShip, the
 *     deck is main.js's startWalk. A launcher with its own copy of any of
 *     those would test the copy.
 *
 * Pure where it can be: `normalize`, `encode`, `decode`, `places` and
 * `fitPreview` touch no DOM and no career, so test/devlaunch.test.js runs
 * them under node, and `apply` runs against the real main.js headless.
 * The panel that edits a scenario is devharness.js. */
(function (global) {
  'use strict';

  var VERSION = 1;
  var DAY = 86400;

  /* Where a test can start. `state` is never offered in the form: it is
   * what "keep this as a scenario" writes when you are somewhere the other
   * four cannot describe — the exact position and velocity against a body,
   * which at the same clock is the same place. */
  var KINDS = ['docked', 'orbit', 'rock', 'near', 'state'];
  var KIND_NAME = { docked: 'Docked at a port', orbit: 'In orbit', rock: 'Off a rock in a belt',
                    near: 'Holding near a body', state: 'Exactly where I was' };
  var POSES = ['seat', 'aboard', 'deck'];
  var POSE_NAME = { seat: 'In the seat', aboard: 'Standing aboard her', deck: 'On the station deck' };
  /* The station deck's rooms, by the kind walk.js gives them (measured at
   * Threshold Dock: lport, berth, corridor, cargohall, concourse, bar,
   * crewhall). Empty is where you step off your own ship. */
  var DECK_ROOMS = ['', 'concourse', 'bar', 'crewhall', 'cargohall', 'corridor', 'lport', 'service', 'reactorhall', 'datacenter'];
  var DECK_ROOM_NAME = { '': 'where you step off', concourse: 'concourse', bar: 'bar', crewhall: 'crew hall',
                         cargohall: 'cargo hall', corridor: 'spine corridor', lport: 'launch port',
                         service: 'service way', reactorhall: 'reactor hall', datacenter: 'data center' };
  var VIEWS = ['cockpit', 'orbit'];

  function defaults() {
    return {
      v: VERSION, name: '',
      seed: 'kawartha', star: null,
      where: { kind: 'docked', port: null, portModel: '', pose: 'seat', room: '',
               body: null, radii: 1.7, altKm: null, inclDeg: 0, polar: false, phaseDeg: 0,
               field: null, rock: 0, standKm: 0.45, distKm: 20, rel: null },
      ship: { hull: 'talon', livery: 'civ', block: '' },
      fit: { standard: true, stock: true, items: [], force: false },
      seekers: { id: '', n: 0 }, drones: 0,
      crew: { mode: 'needed', pilot: 0, engineer: 0, gunner: 0, rating: 3 },
      state: { credits: 100000, fuelPct: 100, hullPct: 100, clockDays: 0, cargo: {} },
      view: { mode: 'cockpit', cutaway: false }
    };
  }

  function num(v, dflt, lo, hi) {
    var n = typeof v === 'number' ? v : parseFloat(v);
    if (!isFinite(n)) return dflt;
    if (lo !== undefined && n < lo) n = lo;
    if (hi !== undefined && n > hi) n = hi;
    return n;
  }
  function str(v, dflt) { return v === null || v === undefined ? dflt : String(v); }
  function oneOf(v, list, dflt) { return list.indexOf(v) >= 0 ? v : dflt; }

  /* Any object in, a whole scenario out: missing fields from the defaults,
   * numbers clamped, unknown kinds put back to something that works. So an
   * old saved scenario, a hand-edited one and one from a link all launch.
   * ADDITIVE, like the save: a field added later reads as its default in a
   * scenario written before it, and the version only changes if a field
   * ever has to mean something different. */
  function normalize(s) {
    var d = defaults();
    s = s && typeof s === 'object' ? s : {};
    var w = s.where || {}, sh = s.ship || {}, f = s.fit || {}, sk = s.seekers || {},
        cr = s.crew || {}, st = s.state || {}, vw = s.view || {};
    var out = {
      v: VERSION,
      name: str(s.name, '').slice(0, 80),
      seed: str(s.seed, d.seed) || d.seed,
      star: s.star === undefined || s.star === '' ? null : s.star,
      where: {
        kind: oneOf(w.kind, KINDS, d.where.kind),
        port: w.port || null,
        portModel: str(w.portModel, ''),
        pose: oneOf(w.pose, POSES, 'seat'),
        room: str(w.room, ''),
        body: w.body || null,
        radii: num(w.radii, d.where.radii, 1.0001),
        altKm: w.altKm === null || w.altKm === undefined || w.altKm === '' ? null : num(w.altKm, null, 0),
        inclDeg: num(w.inclDeg, 0, -180, 180),
        polar: !!w.polar,
        phaseDeg: num(w.phaseDeg, 0, -360, 360),
        field: w.field || null,
        rock: Math.floor(num(w.rock, 0, 0)),
        standKm: num(w.standKm, d.where.standKm, 0.01),
        distKm: num(w.distKm, d.where.distKm, 0.01),
        rel: w.rel && w.rel.pos && w.rel.vel ? w.rel : null
      },
      ship: { hull: str(sh.hull, d.ship.hull), livery: oneOf(sh.livery, ['civ', 'navy', 'syn'], 'civ'),
              block: oneOf(sh.block, ['', 'A', 'B'], '') },
      fit: { standard: f.standard === undefined ? true : !!f.standard,
             stock: f.stock === undefined ? true : !!f.stock,
             items: Array.isArray(f.items) ? f.items.map(String).slice(0, 64) : [],
             force: !!f.force },
      seekers: { id: str(sk.id, ''), n: Math.floor(num(sk.n, 0, 0, 999)) },
      drones: Math.floor(num(s.drones, 0, 0, 99)),
      crew: { mode: oneOf(cr.mode, ['none', 'needed', 'custom'], 'needed'),
              pilot: Math.floor(num(cr.pilot, 0, 0, 99)), engineer: Math.floor(num(cr.engineer, 0, 0, 99)),
              gunner: Math.floor(num(cr.gunner, 0, 0, 99)), rating: Math.floor(num(cr.rating, 3, 1, 5)) },
      state: { credits: num(st.credits, d.state.credits), fuelPct: num(st.fuelPct, 100, 0, 1000),
               hullPct: num(st.hullPct, 100, 0, 100), clockDays: num(st.clockDays, 0, 0),
               cargo: {} },
      view: { mode: oneOf(vw.mode, VIEWS, 'cockpit'), cutaway: !!vw.cutaway }
    };
    var cg = st.cargo && typeof st.cargo === 'object' ? st.cargo : {};
    Object.keys(cg).forEach(function (k) { var t = num(cg[k], 0, 0); if (t > 0) out.state.cargo[k] = t; });
    return out;
  }

  /* ---- a scenario as text: a link, a file, a saved slot ------------------
   * Base64url of the JSON, so it rides in a query string untouched and the
   * Electron shell can pass it straight through (--scenario=file.json). */
  function b64enc(s) {
    if (typeof btoa === 'function') return btoa(unescape(encodeURIComponent(s)));
    return Buffer.from(s, 'utf8').toString('base64');
  }
  function b64dec(s) {
    if (typeof atob === 'function') return decodeURIComponent(escape(atob(s)));
    return Buffer.from(s, 'base64').toString('utf8');
  }
  function encode(s) {
    return b64enc(JSON.stringify(normalize(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function decode(text) {
    if (!text) return null;
    try {
      var t = String(text).trim();
      if (t.charAt(0) === '{') return normalize(JSON.parse(t));
      t = t.replace(/-/g, '+').replace(/_/g, '/');
      while (t.length % 4) t += '=';
      return normalize(JSON.parse(b64dec(t)));
    } catch (e) { return null; }
  }

  /* What a page's address asks for. `scn` is a whole scenario; the plain
   * parameters (star, port, portModel, hull, pose, room, view, cutaway)
   * each set one field over it, so another tool can say just the part it
   * cares about — the station workshop opening the game at a port wearing
   * its model is `?dev=1&start=dev&portModel=spine-m`, and nothing else. The
   * seed is the fragment, as it is for the game: #kawartha.
   *
   * Returns null when the address names no scenario at all (then the
   * launcher's form opens instead of a launch). */
  var PLAIN = ['star', 'port', 'portModel', 'hull', 'pose', 'room', 'view', 'cutaway', 'body'];
  function fromLocation(loc) {
    if (!loc) return null;
    var q = {}, search = String(loc.search || '').replace(/^\?/, '');
    search.split('&').forEach(function (kv) {
      if (!kv) return;
      var i = kv.indexOf('=');
      var k = decodeURIComponent(i < 0 ? kv : kv.slice(0, i));
      q[k] = i < 0 ? '' : decodeURIComponent(kv.slice(i + 1).replace(/\+/g, ' '));
    });
    var named = PLAIN.some(function (k) { return q[k] !== undefined; });
    if (!q.scn && !named) return null;
    var s = (q.scn && decode(q.scn)) || defaults();
    var hash = decodeURIComponent(String(loc.hash || '').replace(/^#/, ''));
    if (hash && !q.scn) s.seed = hash;
    if (q.star !== undefined) s.star = q.star || null;
    if (q.port !== undefined) { s.where.kind = 'docked'; s.where.port = q.port || null; }
    if (q.portModel !== undefined) { s.where.portModel = q.portModel; if (s.where.kind !== 'docked') s.where.kind = 'docked'; }
    if (q.body !== undefined) { s.where.kind = 'orbit'; s.where.body = q.body || null; }
    if (q.hull !== undefined) s.ship.hull = q.hull;
    if (q.pose !== undefined) s.where.pose = q.pose;
    if (q.room !== undefined) s.where.room = q.room;
    if (q.view !== undefined) s.view.mode = q.view;
    if (q.cutaway !== undefined) s.view.cutaway = q.cutaway !== '0' && q.cutaway !== 'false';
    return normalize(s);
  }
  function query(s) { return 'dev=1&start=dev&scn=' + encode(s); }

  /* ---- what the form lists: pure functions of the seed -------------------
   * The galaxy and a system are built here exactly as the game builds them
   * (Galaxy.build, Gen.generateSystem with Galaxy.systemOpts), and cached by
   * seed, so browsing a star's worlds before launching costs what visiting
   * it would and changes nothing. The game's own systemFor also adds the
   * stations a career founded and the digs it has opened since; a launch is
   * a new career, which has neither. */
  var galCache = {}, sysCache = {};
  function galaxyFor(seed) {
    var Gx = global.Galaxy;
    if (!galCache[seed]) galCache[seed] = Gx.build(seed);
    return galCache[seed];
  }
  function starIn(gal, id) {
    if (id === null || id === undefined) return gal.home;
    for (var i = 0; i < gal.stars.length; i++) if (String(gal.stars[i].id) === String(id)) return gal.stars[i];
    return null;
  }
  function systemOf(seed, starId) {
    var gal = galaxyFor(seed), star = starIn(gal, starId);
    if (!star) return null;
    var key = seed + '|' + star.id;
    if (!sysCache[key]) {
      var opts = global.Galaxy.systemOpts(gal, star);
      sysCache[key] = global.Gen.generateSystem(star.seed, opts);
      sysCache[key].starId = star.id;
    }
    return sysCache[key];
  }
  /* The stars by name, nearest the home star first, as the panel's star
   * search lists them. */
  function stars(seed, q, max) {
    var gal = galaxyFor(seed), Gx = global.Galaxy, home = gal.home;
    var fname = function (id) { var f = id && gal.factionById ? gal.factionById[id] : null; return f ? f.name : (id || null); };
    q = String(q || '').toLowerCase();
    return gal.stars.filter(function (s) { return !q || String(s.name || '').toLowerCase().indexOf(q) >= 0 || String(s.id) === q; })
      .map(function (s) { return { id: s.id, name: s.name, ly: Gx.distance3(s, home), cls: s.cls,
                                   faction: fname(s.factionId), restricted: !!s.restricted, blackSite: !!s.blackSite }; })
      .sort(function (a, b) { return a.ly - b.ly || (a.id < b.id ? -1 : 1); })
      .slice(0, max || 40);
  }
  function surfaceG(b) {
    return b && b.mu && b.radius ? b.mu / (b.radius * b.radius) * 1000 / 9.81 : 0;
  }
  function roleOf(b) { return (b.market && b.market.role) || (b.economy && b.economy.role) || ''; }
  /* A system's places, in the three lists the form needs: worlds you can
   * orbit, ports you can dock at, and belt fields with rocks to stand off. */
  function places(sys) {
    var worlds = [], ports = [], fields = [];
    if (!sys) return { worlds: worlds, ports: ports, fields: fields };
    sys.bodies.forEach(function (b) {
      if (b.kind === 'star' || b.kind === 'planet' || b.kind === 'moon') {
        worlds.push({ id: b.id, name: b.name, kind: b.kind, type: b.typeName || b.type || '',
                      radiusKm: b.radius, g: surfaceG(b), air: !!b.atmosphere, habitable: !!b.habitable,
                      parent: b.parentBody ? b.parentBody.id : null });
      } else if (b.kind === 'station' && b.market) {
        ports.push({ id: b.id, name: b.name, role: roleOf(b), surface: !!b.surface, underground: !!b.underground,
                     livery: b.livery || 'civ', parent: b.parentBody ? b.parentBody.name : '',
                     where: b.underground ? 'underground' : b.surface ? 'on the ground' : 'in orbit' });
      }
    });
    (sys.belts || []).forEach(function (bl) {
      (bl.fields || []).forEach(function (f) {
        fields.push({ id: f.id, name: f.name || f.id, belt: bl.name || bl.id, rocks: f.count,
                      ice: f.ice, metal: f.metal });
      });
    });
    return { worlds: worlds, ports: ports, fields: fields };
  }
  /* The first port a docked scenario takes when it names none: the first
   * orbital port with a market, in the system's own order — the station a
   * new career would see first, and the one the station work is about. */
  function defaultPort(sys) {
    var list = (sys && sys.ports) || [];
    var orb = list.filter(function (p) { return p.market && !p.surface; })[0];
    return orb || list.filter(function (p) { return p.market; })[0] || null;
  }

  /* ---- the fit, before anything is launched ------------------------------
   * The same sequence outfit() runs, on a probe that is nothing but a hull
   * and a fit map: her frame's slipspace core, the standard kit if it is
   * on, her stock outfit if that is on, then the list. Each through canFit,
   * so what this reports refused is exactly what the launch will refuse,
   * and why, in the yard's words. */
  function fitList(s) {
    var C = global.Combat, h = C.HULLS[s.ship.hull];
    var list = [];
    if (s.fit.standard) list = list.concat(C.HULL_STANDARD || ['cargoscoop', 'cruise1']);
    if (s.fit.stock && h && h.stock) list = list.concat(h.stock);
    return list.concat(s.fit.items);
  }
  function fitInto(ship, list, force) {
    var C = global.Combat, refused = [], forced = [];
    for (var i = 0; i < list.length; i++) {
      var id = list[i], v = C.canFit(ship, id);
      if (v.ok) { ship.fit[v.key] = id; continue; }
      var item = C.EQUIPMENT[id];
      /* FIT ANYWAY is for testing a ship the yard would not sell: over her
       * power, over her fit mass. It still needs a slot of the right kind to
       * put the thing in — a ship with no free hardpoint has nowhere for a
       * gun, and inventing one would test a hull that does not exist. */
      var key = force && item ? C.firstFreeSlot(ship, item.slot) : null;
      if (key) { ship.fit[key] = id; forced.push(id + ': ' + v.why); }
      else refused.push(id + ': ' + v.why);
    }
    return { refused: refused, forced: forced };
  }
  function fitPreview(scn) {
    var s = normalize(scn), C = global.Combat, h = C.HULLS[s.ship.hull];
    if (!h) return { ok: false, why: 'no such hull: ' + s.ship.hull, fitted: [], refused: [], forced: [], summary: null };
    var probe = { hullId: h.id, fit: {}, dryMass: h.dryMass };
    if (C.ensureSlipCore) C.ensureSlipCore(probe);
    var r = fitInto(probe, fitList(s), s.fit.force);
    var fitted = C.fittedList(probe).map(function (f) { return { key: f.key, type: f.type, id: f.item.id, name: f.item.name }; });
    return { ok: true, fitted: fitted, refused: r.refused, forced: r.forced, summary: C.fitSummary(probe),
             crew: global.Crew && global.Crew.crewNeeded ? global.Crew.crewNeeded(probe, true) : null };
  }

  /* ---- the crew ---------------------------------------------------------
   * Named, from the game's own name lists, in the launcher's own substream
   * (rule 1 above). "What she needs" is crewNeeded with you flying her —
   * the hands the turrets and engines want, counted off what is fitted. */
  function crewFor(s, ship) {
    var Cw = global.Crew, RNG = global.RNG;
    if (!Cw || s.crew.mode === 'none') return [];
    var need = s.crew.mode === 'needed' ? Cw.crewNeeded(ship, true)
             : { pilot: s.crew.pilot, engineer: s.crew.engineer, gunner: s.crew.gunner };
    var rng = new RNG(s.seed).fork('devlaunch-crew'), list = [];
    ['pilot', 'engineer', 'gunner'].forEach(function (role) {
      for (var i = 0; i < (need[role] || 0); i++) {
        list.push(Cw.make(Cw.personName(rng), role, s.crew.rating, 'dev-' + role + i));
      }
    });
    return list;
  }

  /* ---- standing somewhere in a room -------------------------------------
   * Its middle, or the nearest spot walk.js will stand you on. Shared with
   * the panel's "go to room", which had its own copy. */
  function spotIn(dp, r) {
    var W = global.Walk, cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    if (!W || !W.standable || W.standable(dp, cx, cz)) return [cx, cz];
    for (var d = 0.25; d < 8; d += 0.25) {
      for (var a = 0; a < 16; a++) {
        var x = cx + Math.cos(a / 16 * Math.PI * 2) * d, z = cz + Math.sin(a / 16 * Math.PI * 2) * d;
        if (x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1 && W.standable(dp, x, z)) return [x, z];
      }
    }
    return [cx, cz];
  }
  /* A room by id, or by the first room whose id, kind or label contains the
   * words asked for: "reactor", "bar", "n2". */
  function findRoom(whole, want) {
    if (!whole || !want) return null;
    var w = String(want).toLowerCase(), rooms = whole.rooms.filter(function (r) { return r.walk !== false; });
    var exact = rooms.filter(function (r) { return String(r.id).toLowerCase() === w; })[0];
    if (exact) return exact;
    var kind = rooms.filter(function (r) { return String(r.kind || '').toLowerCase() === w; })[0];
    if (kind) return kind;
    return rooms.filter(function (r) {
      return [r.id, r.kind, r.label, r.sub, r.comp].some(function (x) { return x && String(x).toLowerCase().indexOf(w) >= 0; });
    })[0] || null;
  }
  /* A station room is somewhere to LOOK at, so the middle is the wrong
   * place to stand: the first try stood in the middle of Threshold Dock's
   * concourse with its departures board a metre from the lens, and the
   * screenshot was one cyan rectangle. So: near one end of its long axis,
   * facing down the length of it. (The walker looks along sin/cos of yaw
   * in x/z, walk.js.) A ship's rooms are small enough that the middle is
   * fine, and that is still spotIn. Returns [x, z, yaw], or null. */
  function lookSpot(dp, r) {
    var W = global.Walk, lx = r.x1 - r.x0, lz = r.z1 - r.z0, alongX = lx >= lz;
    var inset = Math.min(2.5, (alongX ? lx : lz) * 0.15);
    var x0 = alongX ? r.x0 + inset : (r.x0 + r.x1) / 2, z0 = alongX ? (r.z0 + r.z1) / 2 : r.z0 + inset;
    var yaw = alongX ? Math.PI / 2 : 0;
    if (!W || !W.standable) return [x0, z0, yaw];
    for (var d = 0; d < 6; d += 0.25) {
      for (var a = 0; a < (d ? 16 : 1); a++) {
        var x = x0 + Math.cos(a / 16 * Math.PI * 2) * d, z = z0 + Math.sin(a / 16 * Math.PI * 2) * d;
        if (x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1 && W.standable(dp, x, z)) return [x, z, yaw];
      }
    }
    return null;
  }
  /* Put the walker in a room of whatever she is standing in — her decks or
   * the station's. Returns the room, or null. */
  function standIn(G, want) {
    var wk = G.walk;
    if (!wk) return null;
    var whole = wk.plan.ship || wk.plan, r = findRoom(whole, want);
    if (!r) return null;
    var dp = whole.decks ? whole.decks[r.deck] : whole;
    if (!dp) return null;
    var station = whole.portId !== undefined && !wk.plan.ship;
    var at = (station && lookSpot(dp, r)) || spotIn(dp, r);
    wk.plan = dp; if (dp.deck) wk.deck = dp.deck;
    wk.x = at[0]; wk.z = at[1];
    if (at.length > 2) { wk.yaw = at[2]; wk.pitch = 0; }
    wk.ride = null; wk.rideDy = 0; wk.dy = 0; wk.outside = false;
    return r;
  }

  /* ---- placing her -------------------------------------------------------- */
  function deg(d) { return d * Math.PI / 180; }
  function fieldIn(sys, id) {
    var out = null;
    (sys.belts || []).forEach(function (b) { (b.fields || []).forEach(function (f) { if (f.id === id) out = f; }); });
    return out;
  }
  /* Off a rock: Start.miningStand's way of doing it, for any field and any
   * rock — sunward of it so the face she sees is lit, else the first clear
   * side round from there, matched and nose on. */
  function rockStand(sys, t, field, idx, stand) {
    var R = global.Rings, V = global.V;
    if (!field || !R) return null;
    idx = Math.min(idx, field.count - 1);
    var c = R.fieldCenter(field, sys, t), hf = R.hillFrame(c), rocks = [];
    for (var i = 0; i < field.count; i++) rocks.push(R.fieldMember(field, i, sys, t, c, hf));
    var rock = rocks[idx], off = rock.size + stand;
    for (var k = 0; k < 12; k++) {
      var a = k * Math.PI / 6;
      var out = V.add(V.scale(hf.x, -Math.cos(a)), V.scale(hf.y, Math.sin(a)));
      var pos = V.addScaled(rock.pos, out, off);
      var clear = rocks.every(function (r) { return r === rock || V.dist(r.pos, pos) > r.size + 1; });
      if (clear) return { pos: pos, vel: V.clone(rock.vel), fwd: V.scale(out, -1), up: V.clone(hf.z), rock: rock, idx: idx };
    }
    return null;
  }
  function face(ship, fwd, upHint) {
    var V = global.V;
    ship.fwd = V.norm(fwd);
    var right = V.cross(ship.fwd, upHint);
    if (V.len(right) < 1e-9) right = V.cross(ship.fwd, { x: 0, y: 0, z: 1 });
    if (V.len(right) < 1e-9) right = { x: 1, y: 0, z: 0 };
    ship.right = V.norm(right);
    ship.up = V.cross(ship.right, ship.fwd);
  }

  /* Which port-model assignment the last launch made, so the next launch
   * can take it back: Render.assignPort holds for the whole page, and a
   * model asked for one test must not quietly dress the next. */
  var assigned = null;

  /* THE LAUNCH. `G` is the game; `dev` is what main.js lends (GameDev:
   * startShipWalk, chaseDist, say). `opts.fresh` false means newGame has
   * just been run for this seed (boot), so it is not run twice.
   * Returns { ok, notes, refused, forced, line }. */
  function apply(G, scn, dev, opts) {
    var s = normalize(scn), V = global.V, Sim = global.Sim, C = global.Combat, St = global.Start, R = global.Render;
    dev = dev || global.GameDev || {};
    opts = opts || {};
    var notes = [], res = { ok: false, notes: notes, refused: [], forced: [], scenario: s };
    if (!C.HULLS[s.ship.hull]) { notes.push('no such hull ' + s.ship.hull + ', took the Talon'); s.ship.hull = 'talon'; }
    if (opts.fresh !== false || G.seed !== s.seed || !G.galaxy) G.newGame(s.seed);
    /* A launch is a start of its own (newGame skips the lessons for one),
     * and it has its own crew: the two hands newGame offers at the home
     * pad were a career's, and this is not one. */
    G.tutorial = null; G.crewOffer = null; G.startPending = false; G.startPickAsked = null;
    G.start = { difficulty: 'easy', focus: null };
    G.t = s.state.clockDays * DAY;
    var star = starIn(G.galaxy, s.star);
    if (!star) { notes.push('no star ' + s.star + ' in ' + s.seed + ', went home'); star = G.galaxy.home; }
    G.enterSystem(star, {});
    var sys = G.sys, t = G.t, w = s.where, host = null, ship = null, port = null, body = null;

    if (assigned && R && R.assignPort) { R.assignPort(assigned, null); assigned = null; }

    if (w.kind === 'docked') {
      port = (w.port && sys.byId[w.port]) || null;
      if (w.port && !port) notes.push('no port ' + w.port + ' at ' + star.name);
      if (port && !port.market) { notes.push(port.name + ' has nowhere to dock'); port = null; }
      port = port || defaultPort(sys);
      if (!port) { notes.push('no port to dock at in ' + star.name + ', put her in orbit'); w.kind = 'orbit'; }
    }
    if (w.kind === 'docked') {
      host = port.parentBody;
      var ps = Sim.bodyState(port, sys, t);
      ship = Sim.makeShip(ps.pos, ps.vel);
      /* THE MODEL BEFORE THE BERTH. Render.portModelFor decides both the
       * mesh and the bay's dimensions, so a model assigned after docking
       * would draw one station around a ship parked by another's numbers. */
      if (w.portModel && R && R.assignPort && R.portRole) {
        var lib = global.PortLib || {};
        if (!lib[w.portModel]) notes.push('port model ' + w.portModel + ' is not in the library (src/ports.js) - assigned anyway');
        assigned = R.portRole(port);
        R.assignPort(assigned, w.portModel);
      }
    } else if (w.kind === 'orbit') {
      body = (w.body && sys.byId[w.body]) || null;
      if (w.body && !body) notes.push('no world ' + w.body + ' at ' + star.name);
      body = body || (G.spawnHost && sys.byId[G.spawnHost.id]) || sys.root;
      host = body;
      var alt = w.altKm !== null ? w.altKm : body.radius * (w.radii - 1);
      ship = w.polar ? Sim.polarOrbit(body, sys, t, alt, deg(w.phaseDeg))
                     : Sim.circularOrbit(body, sys, t, alt, deg(w.inclDeg), deg(w.phaseDeg));
    } else if (w.kind === 'rock') {
      var fd = (w.field && fieldIn(sys, w.field)) || null;
      if (!fd) { (sys.belts || []).some(function (b) { fd = (b.fields || [])[0] || null; return !!fd; }); if (w.field) notes.push('no field ' + w.field + ', took ' + (fd ? fd.id : 'none')); }
      var at = fd ? rockStand(sys, t, fd, w.rock, w.standKm) : null;
      if (at) {
        ship = Sim.makeShip(at.pos, at.vel);
        face(ship, at.fwd, at.up);
        host = Sim.dominantBody ? Sim.dominantBody(at.pos, sys, t) : sys.root;
        if (at.idx !== w.rock) notes.push('the field has ' + fd.count + ' rocks; took rock ' + at.idx);
      } else {
        notes.push(fd ? 'no clear side of rock ' + w.rock : 'no belt in ' + star.name);
        host = sys.root;
        ship = Sim.circularOrbit(host, sys, t, host.radius * 40, 0, 0);
      }
    } else if (w.kind === 'near') {
      body = (w.body && sys.byId[w.body]) || defaultPort(sys) || sys.root;
      host = body.kind === 'station' ? body.parentBody : body;
      var bs = Sim.bodyState(body, sys, t), sun = Sim.bodyState(sys.root, sys, t);
      /* Sunward of it, so what she holds off is lit; matched, nose on. */
      var dir = V.sub(sun.pos, bs.pos);
      dir = V.len(dir) > 1e-9 ? V.norm(dir) : { x: 1, y: 0, z: 0 };
      if (body === sys.root) dir = { x: 1, y: 0, z: 0 };
      ship = Sim.makeShip(V.addScaled(bs.pos, dir, (body.radius || 0) + w.distKm), V.clone(bs.vel));
      face(ship, V.scale(dir, -1), { x: 0, y: 0, z: 1 });
    } else {
      body = (w.body && sys.byId[w.body]) || sys.root;
      host = body;
      var b0 = Sim.bodyState(body, sys, t), rel = w.rel || { pos: { x: body.radius * 2, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 } };
      ship = Sim.makeShip(V.add(b0.pos, rel.pos), V.add(b0.vel, rel.vel));
      if (rel.fwd && rel.up) face(ship, rel.fwd, rel.up);
    }

    C.initShip(ship);
    ship.reg = Sim.regCode(s.seed + '|player');
    ship.wagesTo = t;
    var std = C.HULL_STANDARD;
    C.HULL_STANDARD = [];                // fitList says whether it is on
    try {
      res.refused = St.outfit(ship, { hull: s.ship.hull, fit: fitList(s),
                                      seekers: s.seekers.id && s.seekers.n > 0 ? { id: s.seekers.id, n: s.seekers.n } : null,
                                      credits: s.state.credits }, G);
    } finally { C.HULL_STANDARD = std; }
    if (s.fit.force && res.refused.length) {
      var again = res.refused.map(function (line) { return line.split(':')[0]; });
      var r2 = fitInto(ship, again, true);
      res.refused = r2.refused; res.forced = r2.forced;
      C.syncLegacy(ship);
    }
    if (C.LIVERY_HULLS && C.LIVERY_HULLS[s.ship.hull]) ship.livery = s.ship.livery === 'civ' ? null : s.ship.livery;
    var SD = global.ShipDeck;
    if (s.ship.block && SD && SD.BLOCK_HULLS && SD.BLOCK_HULLS[s.ship.hull]) ship.blockVariant = s.ship.block;
    if (s.drones) ship.drones = s.drones;
    ship.crew = crewFor(s, ship);
    ship.fuel = (ship.fuelCap || 0) * s.state.fuelPct / 100;
    if (ship.hullMax) ship.hullHp = ship.hullMax * s.state.hullPct / 100;
    ship.cargo = {};
    Object.keys(s.state.cargo).forEach(function (k) { ship.cargo[k] = s.state.cargo[k]; });
    Sim.refreshShip(ship);
    G.ship = ship;

    if (port) {
      if (!port.surface) { var p2 = Sim.bodyState(port, sys, t); ship.pos = V.clone(p2.pos); ship.vel = V.clone(p2.vel); }
      ship.cleared = ship.cleared || {};
      ship.cleared[port.id] = true;
      Sim.dockShip(ship, port, sys, t);
    }
    G.spawnHost = host || sys.root;
    G.lastMassiveBody = host || sys.root;
    G.dockTarget = null; G.dockStatus = null;
    G.navTarget = port ? null : body ? { kind: 'body', id: body.id } : null;
    G.focus = null;
    G.followShip = true;
    G.viewMode = s.view.mode;
    if (G.cam) {
      G.cam.target = V.clone(ship.pos);
      if (dev.chaseDist) G.cam.dist = dev.chaseDist();
    }
    G.trajectoryStale = 0;
    G.walk = null; G.panel = 0; G.title = null; G.menu = null; G.paused = false;
    G.cutawayStyle = s.view.cutaway ? 0 : 2;
    G.showcase = true;                   // rule 2: save.js stores none of it

    if (w.pose !== 'seat') {
      if (!port) notes.push('standing up is for a docked start');
      else if (w.pose === 'aboard' && dev.startShipWalk) {
        dev.startShipWalk('seat');
        if (w.room && !standIn(G, w.room)) notes.push('no room "' + w.room + '" aboard her');
      } else if (w.pose === 'deck' && G.startWalk) {
        G.startWalk();
        if (G.walk && w.room && !standIn(G, w.room)) notes.push('no ' + (DECK_ROOM_NAME[w.room] || w.room) + ' on this deck');
      }
    }
    G.devScenario = s;
    res.ok = true;
    res.line = 'Dev launch: ' + describe(s, G) + (res.refused.length ? '  (' + res.refused.length + ' refused - see the panel)' : '') +
               '.  Nothing here is saved';
    G.startLine = res.line;
    G.startLineIn = 0.6;
    if (res.refused.length) console.warn('dev launch refused', res.refused);
    if (notes.length) console.warn('dev launch notes', notes);
    return res;
  }

  /* One line for the screen: what, where. */
  function describe(s, G) {
    var C = global.Combat, h = C && C.HULLS[s.ship.hull], sys = G && G.sys, w = s.where;
    var nm = function (id) { var b = sys && sys.byId && sys.byId[id]; return b ? b.name : id; };
    var where = w.kind === 'docked' ? 'docked at ' + (G && G.ship && G.ship.docked ? nm(G.ship.docked) : nm(w.port))
              : w.kind === 'orbit' ? (w.polar ? 'polar orbit over ' : 'orbit over ') + nm(G && G.navTarget ? G.navTarget.id : w.body)
              : w.kind === 'rock' ? 'off rock ' + w.rock + ' of ' + (w.field || 'a belt')
              : w.kind === 'near' ? Math.round(w.distKm) + ' km off ' + nm(G && G.navTarget ? G.navTarget.id : w.body)
              : 'where the scenario was kept';
    return (h ? h.name : s.ship.hull) + ' ' + where + (G && G.here ? ', ' + G.here.name : '');
  }

  /* ---- keep where you are as a scenario --------------------------------
   * The panel's "keep as scenario": the career you are in now, written so
   * launching it puts you back here — same seed, star, hull, fit, money and
   * clock; docked where you are docked; otherwise the exact state against
   * the body pulling hardest. The crew comes back as counts by role (with
   * new names: the names came from wherever you hired them). */
  function capture(G) {
    var C = global.Combat, Sim = global.Sim, V = global.V, s = defaults(), ship = G.ship;
    s.seed = G.seed; s.star = G.here ? G.here.id : null;
    s.name = 'kept ' + (G.here ? G.here.name : '') ;
    s.ship.hull = ship.hullId || 'talon';
    s.ship.livery = ship.livery || 'civ';
    s.ship.block = ship.blockVariant || '';
    s.fit.standard = false; s.fit.stock = false;
    s.fit.items = C.fittedList(ship).map(function (f) { return f.item.id; });
    var racks = ship.racks || {}, rk = Object.keys(racks)[0];
    if (rk) { s.seekers.id = racks[rk].id; s.seekers.n = racks[rk].n; }
    s.drones = ship.drones || 0;
    var crew = (ship.crew || []).filter(function (p) { return p && p.role; });
    if (crew.length) {
      s.crew.mode = 'custom';
      ['pilot', 'engineer', 'gunner'].forEach(function (r) { s.crew[r] = crew.filter(function (p) { return p.role === r; }).length; });
      s.crew.rating = Math.round(crew.reduce(function (a, p) { return a + (p.rating || 3); }, 0) / crew.length);
    } else s.crew.mode = 'none';
    s.state.credits = ship.credits || 0;
    s.state.fuelPct = ship.fuelCap ? 100 * ship.fuel / ship.fuelCap : 100;
    s.state.hullPct = ship.hullMax ? 100 * ship.hullHp / ship.hullMax : 100;
    s.state.clockDays = (G.t || 0) / DAY;
    Object.keys(ship.cargo || {}).forEach(function (k) { if (ship.cargo[k] > 0) s.state.cargo[k] = ship.cargo[k]; });
    s.view.mode = G.viewMode === 'orbit' ? 'orbit' : 'cockpit';
    s.view.cutaway = G.cutawayStyle !== 2;
    var last = G.devScenario && G.devScenario.where;
    if (ship.docked) {
      s.where.kind = 'docked'; s.where.port = ship.docked;
      s.where.portModel = last && last.portModel || '';
      s.where.pose = G.walk ? (G.walk.ship || (G.walk.plan && G.walk.plan.ship) ? 'aboard' : 'deck') : 'seat';
      if (G.walk && global.Walk && global.Walk.roomAt) {
        var r = global.Walk.roomAt(G.walk.plan, G.walk.x, G.walk.z);
        if (r) s.where.room = s.where.pose === 'deck' ? (r.kind === 'berth' ? '' : r.kind) : r.id;
      }
    } else {
      var body = (Sim.dominantBody && Sim.dominantBody(ship.pos, G.sys, G.t)) || G.lastMassiveBody || G.sys.root;
      var bs = Sim.bodyState(body, G.sys, G.t);
      s.where.kind = 'state'; s.where.body = body.id;
      s.where.rel = { pos: V.sub(ship.pos, bs.pos), vel: V.sub(ship.vel, bs.vel), fwd: V.clone(ship.fwd), up: V.clone(ship.up) };
    }
    return normalize(s);
  }

  /* ---- ready-made scenarios ---------------------------------------------
   * The starts the game already has, as scenarios — each one a pointer to
   * the real definition (Start.SHOWCASE, Start.PRESETS), never a copy of
   * its fit, so the launcher cannot drift from the start it names — and a
   * few for the station work. */
  function builtIns() {
    var St = global.Start, out = [];
    if (St && St.SHOWCASE) {
      var S = St.SHOWCASE, sc = defaults();
      sc.name = 'Showcase: survey Cutter, polar orbit over Mirorais VI';
      sc.seed = S.seed; sc.star = S.star; sc.where.kind = 'orbit'; sc.where.body = S.body;
      sc.where.radii = S.orbitR; sc.where.polar = true; sc.where.phaseDeg = 0.4 * 180 / Math.PI;
      sc.ship.hull = S.hull; sc.fit.standard = false; sc.fit.stock = false; sc.fit.items = S.fit.slice();
      sc.state.credits = S.credits; sc.view.mode = 'orbit'; sc.crew.mode = 'none';
      out.push(sc);
    }
    if (St && St.MINING_START) {
      var M = St.MINING_START, mn = defaults();
      mn.name = 'Mining: Sump off rock 42, Unameen L5 Trojans';
      mn.seed = M.seed; mn.star = M.star; mn.where.kind = 'rock'; mn.where.field = M.field;
      mn.where.rock = M.rock; mn.where.standKm = M.stand;
      mn.ship.hull = M.hull; mn.fit.standard = false; mn.fit.stock = false; mn.fit.items = M.fit.slice();
      mn.drones = M.drones; mn.state.credits = M.credits; mn.crew.mode = 'none';
      out.push(mn);
    }
    if (St && St.PRESETS) {
      ['easy', 'normal'].forEach(function (d) {
        ['trade', 'mining', 'combat'].forEach(function (f) {
          var p = St.plan(d, f);
          if (!p) return;
          var e = defaults();
          e.name = St.DIFF_NAME[d] + ' ' + St.FOCUS_NAME[f].toLowerCase() + ' start: ' + p.hullName + ', docked at home';
          e.ship.hull = p.hull; e.fit.stock = false; e.fit.items = p.fit.slice();
          if (p.seekers) { e.seekers.id = p.seekers.id; e.seekers.n = p.seekers.n; }
          e.state.credits = p.credits;
          e.crew.mode = 'none';
          out.push(e);
        });
      });
    }
    var deck = defaults();
    deck.name = 'On foot: Threshold Dock concourse, kawartha';
    deck.where.port = 'b26'; deck.where.pose = 'deck'; deck.where.room = 'concourse';
    out.push(deck);
    var cut = defaults();
    cut.name = 'Cutaway: Talon in her bay at Threshold Dock, outside view';
    cut.where.port = 'b26'; cut.view.mode = 'orbit'; cut.view.cutaway = true;
    out.push(cut);
    var navy = defaults();
    navy.name = 'Capital, navy, full crew, standing aboard';
    navy.ship.hull = 'capital'; navy.where.pose = 'aboard';
    out.push(navy);
    return out.map(normalize);
  }

  /* ---- scenarios kept by name -------------------------------------------
   * In this machine's localStorage, beside the game's prefs and never in a
   * save slot: a scenario is a developer's note, not a career. */
  var STORE = 'manifest.dev.scenarios', LAST = 'manifest.dev.last';
  function ls() { try { return global.localStorage || null; } catch (e) { return null; } }
  function saved() {
    var L = ls(), all = {};
    if (!L) return all;
    try { all = JSON.parse(L.getItem(STORE) || '{}') || {}; } catch (e) { all = {}; }
    Object.keys(all).forEach(function (k) { all[k] = normalize(all[k]); });
    return all;
  }
  function keep(s) {
    var L = ls(), all = saved();
    s = normalize(s);
    if (!s.name) return false;
    all[s.name] = s;
    if (L) L.setItem(STORE, JSON.stringify(all));
    return true;
  }
  function forget(name) {
    var L = ls(), all = saved();
    delete all[name];
    if (L) L.setItem(STORE, JSON.stringify(all));
  }
  function remember(s) { var L = ls(); if (L) L.setItem(LAST, JSON.stringify(normalize(s))); }
  function lastOne() {
    var L = ls();
    if (!L) return null;
    try { var v = L.getItem(LAST); return v ? normalize(JSON.parse(v)) : null; } catch (e) { return null; }
  }

  var DevLaunch = {
    VERSION: VERSION, KINDS: KINDS, KIND_NAME: KIND_NAME, POSES: POSES, POSE_NAME: POSE_NAME,
    DECK_ROOMS: DECK_ROOMS, DECK_ROOM_NAME: DECK_ROOM_NAME, VIEWS: VIEWS,
    defaults: defaults, normalize: normalize, encode: encode, decode: decode,
    fromLocation: fromLocation, query: query,
    galaxyFor: galaxyFor, systemOf: systemOf, stars: stars, places: places, defaultPort: defaultPort,
    fitList: fitList, fitPreview: fitPreview, crewFor: crewFor,
    spotIn: spotIn, lookSpot: lookSpot, findRoom: findRoom, standIn: standIn, rockStand: rockStand,
    apply: apply, describe: describe, capture: capture, builtIns: builtIns,
    saved: saved, keep: keep, forget: forget, remember: remember, lastOne: lastOne
  };
  global.DevLaunch = DevLaunch;
  if (typeof module !== 'undefined' && module.exports) module.exports = DevLaunch;
})(typeof window !== 'undefined' ? window : globalThis);
