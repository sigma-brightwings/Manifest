/* designerui.js - the station and ship designer's screen (2026-12-28).
 *
 * Draws G.designer and nothing more: every button calls an action in
 * designer.js, and what the pointer would do is asked of Designer.ghost, so
 * the green outline and the mouse-up that follows it cannot disagree.
 *
 *   top      New, Open, Save, Undo, Redo, Walk it ... and the plan's name
 *   left     the tools, then the parts by group, each with a picture
 *   middle   the deck: the one below it shows faintly through
 *   right    the decks and the ship from the side, what is selected, what
 *            is wrong - a click on a problem goes to it
 *   bottom   what just happened, or why not
 *
 * COLOUR IS NEVER THE ONLY SIGN: a place that will not do says why in words.
 */
(function (global) {
  'use strict';
  var SP = function () { return global.StationPlans; }, PE = function () { return global.PlanEdit; }, D = function () { return global.Designer; };
  var TOP = 44, LEFT = 224, SIDE = 300, FOOT = 30, WIN = 380, PART = 38;
  var INK = {
    entry: '#ffb347', berths: '#5ec8ff', elevators: '#c58cff', concourses: '#7fe08a',
    interstitial: '#9aa8bd', crewways: '#ff7a9c', subsystems: '#ffd84a', modules: '#4fe0c8'
  };
  var GOOD = '#7fe08a', WARN = '#ffb347', BAD = '#ff7a7a', DIM = '#8fa5c4', TEXT = '#cfe3ff';
  var FONT = '12px monospace', CH = 7.25;       // a 12 px monospace letter, a little wide

  function view(G, W, H) {
    var c = G.designer.cam, gw = Math.max(80, W - SIDE - LEFT), gh = Math.max(80, H - TOP - FOOT), mx = LEFT + gw / 2, my = TOP + gh / 2;
    return {
      gx: LEFT, gy: TOP, gw: gw, gh: gh,
      sx: function (x) { return mx + (x - c.x) * c.scale; },
      sy: function (z) { return my - (z - c.z) * c.scale; },
      wx: function (sx) { return c.x + (sx - mx) / c.scale; },
      wz: function (sy) { return c.z - (sy - my) / c.scale; }
    };
  }

  /* ---- small things ----------------------------------------------------------- */
  function text(ctx, s, x, y, col, font, align) {
    ctx.fillStyle = col || TEXT; ctx.font = font || FONT; ctx.textAlign = align || 'left';
    ctx.fillText(s, x, y);
  }
  function short(s, w) { s = String(s); var n = Math.floor(w / CH); return s.length <= n ? s : n < 3 ? '' : s.slice(0, n - 1) + '.'; }
  /* A place to click, cut to the panel being drawn so that a row scrolled
   * out of sight cannot be clicked. */
  function hot(d, x, y, w, h, fn) {
    var c = d.hotClip;
    if (c) { var x1 = Math.min(x + w, c.x + c.w), y1 = Math.min(y + h, c.y + c.h); x = Math.max(x, c.x); y = Math.max(y, c.y); w = x1 - x; h = y1 - y; }
    if (w > 0 && h > 0) d.hot.push({ x: x, y: y, w: w, h: h, fn: fn });
  }
  function over(d, x, y, w, h) {
    var m = d.mouse, c = d.hotClip;
    if (!m || d.drag || (d.modal && !d.inModal)) return false;
    if (c && (m.x < c.x || m.x > c.x + c.w || m.y < c.y || m.y > c.y + c.h)) return false;
    return m.x >= x && m.x <= x + w && m.y >= y && m.y <= y + h;
  }
  function button(ctx, d, x, y, w, h, label, on, live, fn) {
    ctx.fillStyle = on ? '#1b3150' : live && over(d, x, y, w, h) ? '#152741' : '#0c1626';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = on ? WARN : '#2c4569'; ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    text(ctx, label, x + w / 2, y + h / 2 + 4, live ? (on ? WARN : TEXT) : '#5a6d8a', FONT, 'center');
    hot(d, x, y, w, h, fn);
  }
  function lines(s, w) {
    var per = Math.max(8, Math.floor(w / CH)), out = [], line = '';
    String(s).split(' ').forEach(function (wd) {
      while (wd.length > per) { if (line) { out.push(line); line = ''; } out.push(wd.slice(0, per)); wd = wd.slice(per); }
      if (line && (line + ' ' + wd).length > per) { out.push(line); line = wd; } else line = line ? line + ' ' + wd : wd;
    });
    if (line) out.push(line);
    return out;
  }
  function wrap(ctx, s, x, y, w, col) { lines(s, w).forEach(function (l) { text(ctx, l, x, y, col); y += 15; }); return y; }
  /* A scrolled strip: draws `fn(y)` moved up by the scroll and clipped, and
   * keeps the scroll inside what there is. */
  function strip(ctx, d, name, x, y, w, h, fn) {
    var off = d.scroll[name] || 0;
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    d.hotClip = { x: x, y: y, w: w, h: h };
    var len = fn(y - off) + off - y;
    d.hotClip = null;
    ctx.restore();
    var most = Math.max(0, len - h);
    d.scroll[name] = Math.max(0, Math.min(most, off));
    if (most > 0) {
      ctx.fillStyle = '#142238'; ctx.fillRect(x + w - 5, y, 4, h);
      ctx.fillStyle = '#4a6a96'; ctx.fillRect(x + w - 5, y + h * d.scroll[name] / len, 4, Math.max(12, h * h / len));
    }
  }
  function wheel(G, ev, W, H) {
    var d = G.designer, by = ev.dy > 0 ? 48 : -48, name = 'side';
    if (d.page === 'open') name = d.mode === 'ship' && ev.x > W / 2 ? 'ships' : 'saved';
    else if (d.page === 'bill') name = 'bill';
    else if (d.page === 'order') name = 'order';
    else if (d.page || d.ask) return;
    else if (ev.x < LEFT) name = 'parts';
    else if (ev.x < W - SIDE) return;
    d.scroll[name] = Math.max(0, (d.scroll[name] || 0) + by);
  }
  function metres(v) { return String(Math.round(v * 10) / 10); }

  /* ---- pictures ------------------------------------------------------------------
   * A few strokes each, in a box from -1 to 1, up the screen being up. What a
   * room is for, at a size a word would not fit. */
  var DRAW = {
    lift: [[-0.5, 0.8, -0.5, -0.6], [-0.8, -0.2, -0.5, -0.7], [-0.2, -0.2, -0.5, -0.7], [0.5, -0.8, 0.5, 0.6], [0.2, 0.2, 0.5, 0.7], [0.8, 0.2, 0.5, 0.7]],
    stairs: [[-0.8, 0.8, -0.8, 0.4], [-0.8, 0.4, -0.3, 0.4], [-0.3, 0.4, -0.3, 0], [-0.3, 0, 0.2, 0], [0.2, 0, 0.2, -0.4], [0.2, -0.4, 0.8, -0.4], [0.8, -0.4, 0.8, -0.8]],
    ladder: [[-0.4, 0.9, -0.4, -0.9], [0.4, 0.9, 0.4, -0.9], [-0.4, 0.6, 0.4, 0.6], [-0.4, 0.2, 0.4, 0.2], [-0.4, -0.2, 0.4, -0.2], [-0.4, -0.6, 0.4, -0.6]],
    hall: [[-0.4, 0.9, -0.4, -0.9], [0.4, 0.9, 0.4, -0.9]],
    cross: [[-0.4, 0.9, -0.4, 0.4], [-0.9, 0.4, -0.4, 0.4], [0.4, 0.9, 0.4, 0.4], [0.9, 0.4, 0.4, 0.4], [-0.4, -0.9, -0.4, -0.4], [-0.9, -0.4, -0.4, -0.4], [0.4, -0.9, 0.4, -0.4], [0.9, -0.4, 0.4, -0.4]],
    airlock: [[-0.8, 0.5, 0.8, 0.5], [-0.8, -0.5, 0.8, -0.5], [-0.8, 0.5, -0.8, -0.5], [0.8, 0.5, 0.8, -0.5], [0, 0.5, 0, -0.5]],
    ship: [[0, -0.9, 0.35, 0], [0, -0.9, -0.35, 0], [0.35, 0, 0.9, 0.6], [-0.35, 0, -0.9, 0.6], [-0.9, 0.6, 0.9, 0.6]],
    bolt: [[0.3, -0.9, -0.4, 0.1], [-0.4, 0.1, 0.4, 0.1], [0.4, 0.1, -0.3, 0.9]],
    engine: [[-0.4, -0.8, 0.4, -0.8], [-0.4, -0.8, -0.4, 0], [0.4, -0.8, 0.4, 0], [-0.4, 0, -0.8, 0.8], [0.4, 0, 0.8, 0.8], [0, 0.3, 0, 0.9]],
    fan: [[0, 0, 0, -0.9], [0, 0, 0.8, 0.5], [0, 0, -0.8, 0.5], [0, -0.9, 0.4, -0.6], [0.8, 0.5, 0.4, 0.8], [-0.8, 0.5, -0.8, 0]],
    bed: [[-0.9, -0.5, -0.9, 0.7], [-0.9, 0.3, 0.9, 0.3], [0.9, 0, 0.9, 0.7], [-0.9, 0, 0.9, 0], [-0.4, 0, -0.4, -0.3], [-0.4, -0.3, -0.9, -0.3]],
    crate: [[-0.8, -0.8, 0.8, -0.8], [0.8, -0.8, 0.8, 0.8], [0.8, 0.8, -0.8, 0.8], [-0.8, 0.8, -0.8, -0.8], [-0.8, -0.8, 0.8, 0.8]],
    seat: [[-0.8, -0.7, 0.8, -0.7], [-0.8, -0.7, -0.5, -0.2], [0.8, -0.7, 0.5, -0.2], [-0.4, 0.2, 0.4, 0.2], [-0.4, 0.2, -0.4, 0.8], [0.4, 0.2, 0.4, 0.8], [-0.4, 0.8, 0.4, 0.8]],
    plus: [[0, -0.8, 0, 0.8], [-0.8, 0, 0.8, 0]],
    mast: [[0, 0.9, 0, -0.3], [-0.4, 0.9, 0.4, 0.9], [-0.4, -0.1, -0.4, -0.7], [0.4, -0.1, 0.4, -0.7], [-0.8, 0.1, -0.8, -0.9], [0.8, 0.1, 0.8, -0.9]],
    cup: [[-0.6, -0.6, -0.4, 0.7], [-0.4, 0.7, 0.4, 0.7], [0.4, 0.7, 0.6, -0.6], [-0.6, -0.6, 0.6, -0.6], [-0.5, 0, 0.5, 0]],
    desk: [[-0.9, -0.1, 0.9, -0.1], [-0.7, -0.1, -0.7, 0.8], [0.7, -0.1, 0.7, 0.8], [-0.3, -0.1, -0.3, -0.7], [-0.3, -0.7, 0.4, -0.7], [0.4, -0.7, 0.4, -0.1]],
    gun: [[-0.9, 0.5, 0.3, 0.5], [-0.9, 0.5, -0.6, 0], [0.3, 0.5, 0, 0], [-0.6, 0, 0, 0], [-0.2, 0, 0.9, -0.8]],
    dish: [[-0.8, -0.6, -0.3, 0.2], [-0.3, 0.2, 0.7, 0.4], [-0.8, -0.6, 0.7, 0.4], [-0.1, -0.1, 0.4, -0.7], [0, 0.3, 0, 0.9], [-0.4, 0.9, 0.4, 0.9]],
    shield: [[-0.7, -0.7, 0.7, -0.7], [-0.7, -0.7, -0.6, 0.2], [0.7, -0.7, 0.6, 0.2], [-0.6, 0.2, 0, 0.9], [0.6, 0.2, 0, 0.9]],
    door: [[-0.9, 0, -0.35, 0], [0.35, 0, 0.9, 0], [-0.35, -0.35, -0.35, 0.35], [0.35, -0.35, 0.35, 0.35]],
    point: [[-0.4, -0.9, -0.4, 0.6], [-0.4, 0.6, 0, 0.25], [0, 0.25, 0.3, 0.9], [0, 0.25, 0.5, 0.2], [0.5, 0.2, -0.4, -0.9]],
    box: [[-0.7, -0.7, 0.7, -0.7], [0.7, -0.7, 0.7, 0.7], [0.7, 0.7, -0.7, 0.7], [-0.7, 0.7, -0.7, -0.7]]
  };
  var PICTURE = {
    lport: 'ship', shafthead: 'ship', padhub: 'ship', approach: 'ship', airlock: 'airlock', cargolift: 'lift', padlift: 'lift', inclinelift: 'lift',
    lift: 'lift', crewelevator: 'lift', stairs: 'stairs', ladder: 'ladder', spine: 'hall', service: 'hall', catwalk: 'hall', tram: 'hall',
    junction: 'cross', vestibule: 'airlock', bar: 'cup', market: 'desk', yardcounter: 'desk', freight: 'desk', crewhall: 'desk', cargohall: 'crate',
    reactor: 'bolt', reactorctl: 'desk', engine: 'engine', lifesupport: 'fan', quarters: 'bed', cargo: 'crate', cockpit: 'seat', bridge: 'seat', hangar: 'ship',
    'ship:medbay': 'plus', 'ship:radio': 'mast', 'ship:fleet': 'desk', 'ship:mess': 'cup', 'ship:lounge': 'cup', 'ship:office': 'desk', 'ship:stores': 'crate',
    'ship:workshop': 'box', 'ship:magazine': 'gun', 'ship:compartment': 'box'
  };
  var ROOM_PICTURE = { survey: 'dish', sensors: 'dish', weapons: 'gun', defence: 'shield', comms: 'mast', reactor: 'bolt', engine: 'engine', slip: 'engine', cargo: 'crate', hab: 'bed' };
  function pictureOf(def) { return PICTURE[def.id] || (def.group === 'berths' ? 'ship' : ROOM_PICTURE[def.room] || 'box'); }
  function picture(ctx, name, cx, cy, r, col) {
    ctx.strokeStyle = col; ctx.lineWidth = 1.6;
    ctx.beginPath();
    DRAW[name].forEach(function (l) { ctx.moveTo(cx + l[0] * r, cy + l[1] * r); ctx.lineTo(cx + l[2] * r, cy + l[3] * r); });
    ctx.stroke();
  }

  /* ---- the screen ------------------------------------------------------------------ */
  function draw(ctx, G, W, H) {
    var d = G.designer, sp = SP(), v = view(G, W, H);
    d.hot = []; d.hotClip = null; d.modal = !!(d.page || d.ask); d.inModal = false;
    ctx.fillStyle = '#04060c'; ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.beginPath(); ctx.rect(v.gx, v.gy, v.gw, v.gh); ctx.clip();
    drawGrid(ctx, d, v);
    drawBelow(ctx, d, v);
    drawPieces(ctx, d, v, sp);
    drawNose(ctx, d, v);
    drawDoors(ctx, d, v, sp);
    if (d.power) drawPower(ctx, d, v, sp);
    drawPaths(ctx, d, v);
    if (!d.modal) drawHand(ctx, G, d, v, sp);
    drawMarks(ctx, d, v, sp);
    ctx.restore();
    drawLeft(ctx, G, d, H, sp);
    drawRight(ctx, G, d, W, H, sp);
    drawTop(ctx, G, d, W);
    drawFoot(ctx, d, W, H);
    if (d.naming) drawNaming(ctx, d, v);
    if (d.modal) drawWindow(ctx, G, d, W, H, sp);
  }

  function drawGrid(ctx, d, v) {
    var c = d.cam, step = c.scale > 9 ? 1 : c.scale > 1.2 ? 10 : 50, x0 = Math.floor(v.wx(v.gx) / step) * step, z0 = Math.floor(v.wz(v.gy + v.gh) / step) * step, x1 = v.wx(v.gx + v.gw), z1 = v.wz(v.gy);
    ctx.strokeStyle = '#0d1828'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (var x = x0; x <= x1; x += step) { ctx.moveTo(v.sx(x), v.gy); ctx.lineTo(v.sx(x), v.gy + v.gh); }
    for (var z = z0; z <= z1; z += step) { ctx.moveTo(v.gx, v.sy(z)); ctx.lineTo(v.gx + v.gw, v.sy(z)); }
    ctx.stroke();
    ctx.strokeStyle = '#1d3354';
    ctx.beginPath(); ctx.moveTo(v.sx(0), v.gy); ctx.lineTo(v.sx(0), v.gy + v.gh); ctx.moveTo(v.gx, v.sy(0)); ctx.lineTo(v.gx + v.gw, v.sy(0)); ctx.stroke();
  }
  function rect(v, b) { return { x: v.sx(b.x0), y: v.sy(b.z1), w: v.sx(b.x1) - v.sx(b.x0), h: v.sy(b.z0) - v.sy(b.z1) }; }
  /* The deck under this one (over it, from the lowest), so that what has to
   * line up can be lined up. */
  function drawBelow(ctx, d, v) {
    var ids = PE().sorted(d.plan), i = ids.indexOf(d.deck), under = ids[i + 1] || ids[i - 1];
    if (!under) return;
    ctx.strokeStyle = 'rgba(120,150,195,0.38)'; ctx.fillStyle = 'rgba(70,100,150,0.10)'; ctx.lineWidth = 1; ctx.setLineDash([2, 3]);
    d.plan.pieces.forEach(function (p) {
      if (p.decks.indexOf(under) < 0 || p.decks.indexOf(d.deck) >= 0) return;
      var r = rect(v, p); ctx.fillRect(r.x, r.y, r.w, r.h); ctx.strokeRect(r.x, r.y, r.w, r.h);
    });
    ctx.setLineDash([]);
  }
  function drawPieces(ctx, d, v, sp) {
    var carried = {}, bad = {};
    if (d.power && d.powerChart) d.powerChart.carried.forEach(function (c) { carried[c.uid] = 1; });
    (d.check ? d.check.problems : []).forEach(function (p) { if (p.uid) bad[p.uid] = 1; });
    d.plan.pieces.forEach(function (p) {
      if (p.decks.indexOf(d.deck) < 0) return;
      var def = sp.PIECES[p.id], ink = INK[def.group] || '#9aa8bd', r = rect(v, p), flight = def.layer === 'flight';
      var going = d.drag && d.drag.uid === p.uid && d.drag.far;
      ctx.globalAlpha = going ? 0.35 : 1;
      ctx.fillStyle = flight ? 'rgba(94,200,255,0.07)' : p.uid === d.sel ? '#1b3150' : p.uid === d.hallFrom || p.uid === d.doorFrom ? '#20402f' : '#121f35';
      ctx.fillRect(r.x, r.y, r.w, r.h);
      if (carried[p.uid]) { ctx.fillStyle = 'rgba(90,90,90,0.55)'; ctx.fillRect(r.x, r.y, r.w, r.h); }
      ctx.strokeStyle = bad[p.uid] ? BAD : ink; ctx.lineWidth = p.uid === d.sel ? 3 : 1.4;
      if (flight || bad[p.uid]) ctx.setLineDash([6, 4]);
      ctx.strokeRect(r.x + 0.5, r.y + 0.5, Math.max(1, r.w - 1), Math.max(1, r.h - 1));
      ctx.setLineDash([]);
      /* The name if it fits, a picture above it if that does too. */
      var name = short(sp.label(p), r.w - 6), named = r.h > 15 && name.length >= Math.min(4, sp.label(p).length), pic = Math.min(12, r.w / 4, (r.h - 18) / 3);
      if (named) {
        var withPic = pic >= 6;
        text(ctx, name, r.x + r.w / 2, r.y + r.h / 2 + (withPic ? pic + 8 : 4), ink, FONT, 'center');
        if (withPic) picture(ctx, pictureOf(def), r.x + r.w / 2, r.y + r.h / 2 - 7, pic, ink);
      } else if (Math.min(r.w, r.h) >= 12) picture(ctx, pictureOf(def), r.x + r.w / 2, r.y + r.h / 2, Math.min(9, Math.min(r.w, r.h) / 3), ink);
      ctx.globalAlpha = 1;
    });
    ctx.lineWidth = 1;
  }
  /* Doors by kind: white a door, orange and wall-wide a blast door, cyan
   * doubled an airlock, grey a hatch. Each is drawn only where BOTH its
   * rooms are on the deck; a ladder shows on both of its decks. */
  var DINK = { door: '#ffffff', blast: '#ff9a3c', airlock: '#5ee0ff', hatch: '#9aa8bd' };
  function drawDoor(ctx, v, q, col) {
    var half = q.w / 2;
    ctx.strokeStyle = col; ctx.lineWidth = q.kind === 'blast' ? 5 : 4;
    (q.kind === 'airlock' ? [-3, 3] : [0]).forEach(function (o) {
      ctx.beginPath();
      if (q.axis === 'x') { ctx.moveTo(v.sx(q.at) + o, v.sy(q.along - half)); ctx.lineTo(v.sx(q.at) + o, v.sy(q.along + half)); }
      else { ctx.moveTo(v.sx(q.along - half), v.sy(q.at) + o); ctx.lineTo(v.sx(q.along + half), v.sy(q.at) + o); }
      ctx.stroke();
    });
    ctx.lineWidth = 1;
  }
  function drawDoors(ctx, d, v, sp) {
    d.plan.doors.forEach(function (q) {
      var a = sp.byUid(d.plan, q.a), b = sp.byUid(d.plan, q.b);
      if (!a || !b) return;
      var ha = a.decks.indexOf(d.deck) >= 0, hb = b.decks.indexOf(d.deck) >= 0;
      if (q.axis === 'y') {
        if (!ha && !hb) return;
        var far = ha ? b : a, down = sp.deckY(d.plan, far.decks[0]) < sp.deckY(d.plan, d.deck), x = v.sx(q.at), y = v.sy(q.along), r = Math.max(6, Math.min(12, 0.4 * d.cam.scale));
        ctx.fillStyle = '#04060c'; ctx.fillRect(x - r * 0.7, y - r, r * 1.4, r * 2);
        picture(ctx, 'ladder', x, y, r, INK.crewways);
        if (d.cam.scale > 7) text(ctx, down ? 'down' : 'up', x + r + 2, y + 4, INK.crewways);
        return;
      }
      if (ha && hb) drawDoor(ctx, v, q, DINK[q.kind || 'door'] || '#ffffff');
    });
  }
  /* Where her glass nose goes, which is not a room but does take the space. */
  function drawNose(ctx, d, v) {
    var n = d.plan.kind === 'ship' && global.CustomDeck ? global.CustomDeck.noseBox(d.plan) : null;
    if (!n || n.deck !== d.deck) return;
    var r = rect(v, n);
    ctx.strokeStyle = 'rgba(94,224,255,0.65)'; ctx.setLineDash([5, 4]);
    ctx.beginPath(); ctx.moveTo(r.x, r.y + r.h); ctx.lineTo(r.x + r.w * 0.2, r.y); ctx.lineTo(r.x + r.w * 0.8, r.y); ctx.lineTo(r.x + r.w, r.y + r.h); ctx.stroke();
    ctx.setLineDash([]);
    if (r.h > 16 && r.w > 34) text(ctx, 'glass', r.x + r.w / 2, r.y + r.h / 2 + 4, 'rgba(94,224,255,0.65)', FONT, 'center');
  }
  function centre(p) { return { x: (p.x0 + p.x1) / 2, z: (p.z0 + p.z1) / 2 }; }
  function drawPower(ctx, d, v, sp) {
    if (!d.powerChart) return;
    ctx.strokeStyle = '#ffd84a'; ctx.fillStyle = '#ffd84a'; ctx.lineWidth = 2.5;
    d.powerChart.flow.forEach(function (f) {
      var a = sp.byUid(d.plan, f[0]), b = sp.byUid(d.plan, f[1]);
      if (!a || !b || a.decks.indexOf(d.deck) < 0 || b.decks.indexOf(d.deck) < 0) return;
      var ca = centre(a), cb = centre(b);
      ctx.beginPath(); ctx.moveTo(v.sx(ca.x), v.sy(ca.z)); ctx.lineTo(v.sx(cb.x), v.sy(cb.z)); ctx.stroke();
      ctx.beginPath(); ctx.arc(v.sx(cb.x), v.sy(cb.z), 3, 0, Math.PI * 2); ctx.fill();
    });
    ctx.lineWidth = 1;
  }
  function drawPaths(ctx, d, v) {
    if (!d.check) return;
    ctx.strokeStyle = 'rgba(94,200,255,0.8)'; ctx.lineWidth = 1.5;
    Object.keys(d.check.ships.paths).forEach(function (uid) {
      var path = d.check.ships.paths[uid], on = false;
      ctx.beginPath();
      for (var i = 0; i < path.length; i += 2) {
        if (path[i][0] !== d.deck) { on = false; continue; }
        var X = v.sx(path[i][1]), Y = v.sy(path[i][2]);
        if (!on) { ctx.moveTo(X, Y); on = true; } else ctx.lineTo(X, Y);
      }
      ctx.stroke();
    });
    ctx.lineWidth = 1;
  }

  /* ---- what is in hand ------------------------------------------------------------- */
  function outline(ctx, v, b, col, note) {
    var r = rect(v, b);
    ctx.globalAlpha = 0.2; ctx.fillStyle = col; ctx.fillRect(r.x, r.y, r.w, r.h); ctx.globalAlpha = 1;
    ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.strokeRect(r.x, r.y, r.w, r.h); ctx.lineWidth = 1;
    if (note) tag(ctx, v, note, r.x + r.w / 2, r.y - 8, col);
  }
  /* A word beside the pointer, on a dark ground, kept on the deck. */
  function tag(ctx, v, s, x, y, col) {
    var w = s.length * CH + 10;
    x = Math.max(v.gx + w / 2 + 2, Math.min(v.gx + v.gw - w / 2 - 2, x)); y = Math.max(v.gy + 18, y);
    ctx.fillStyle = 'rgba(4,6,12,0.88)'; ctx.fillRect(x - w / 2, y - 13, w, 18);
    text(ctx, s, x, y, col, FONT, 'center');
  }
  function drawGhost(ctx, d, v, sp, g) {
    var size = metres(g.box.x1 - g.box.x0) + ' x ' + metres(g.box.z1 - g.box.z0) + ' m';
    if (g.hit) { outline(ctx, v, g.box, BAD, size + ' - the ' + sp.label(g.hit) + ' is in the way'); return; }
    var n = g.touches.length;
    if (g.decks && g.decks.length > 1) size = PE().deckLabel(d.plan, g.decks[0]) + ' to ' + PE().deckLabel(d.plan, g.decks[g.decks.length - 1]);
    outline(ctx, v, g.box, g.plain || n || d.plan.pieces.length < 2 ? GOOD : WARN,
            size + (g.plain ? '' : n ? ' - joins the ' + sp.label(g.touches[0]) + (n > 1 ? ' and ' + (n - 1) + ' more' : '') : d.plan.pieces.length ? ' - touches nothing' : ''));
    g.touches.forEach(function (o) {
      var w = sp.sharedWall(g.box, o, sp.doorNeeds(d.plan, 'door'));
      if (w) drawDoor(ctx, v, { axis: w.axis, at: w.at, along: w.along, w: Math.min(w.len, sp.doorWidth(d.plan, 'door')), kind: 'door' }, GOOD);
    });
  }
  function drawHand(ctx, G, d, v, sp) {
    var t = D().tool(d), m = d.at, p;
    if (t === 'select' && d.sel && !(d.drag && d.drag.far)) {
      p = sp.byUid(d.plan, d.sel);
      if (p && p.decks.indexOf(d.deck) >= 0 && sp.resizable(d.plan, p.id)) {
        var r = rect(v, p);
        ctx.fillStyle = '#ffffff';
        [0, 0.5, 1].forEach(function (i) { [0, 0.5, 1].forEach(function (j) { if (i !== 0.5 || j !== 0.5) ctx.fillRect(r.x + r.w * i - 4, r.y + r.h * j - 4, 8, 8); }); });
      }
    }
    if (!m) return;
    if (d.stampId) { drawStamp(ctx, d, v, sp, m); return; }
    var g = D().ghost(G);
    if (g) { drawGhost(ctx, d, v, sp, g); return; }
    if (t === 'door') {
      var q = D().doorAt(d, m.x, m.z), w = q ? null : D().wallAt(d, m.x, m.z);
      if (q && q.axis !== 'y') drawDoor(ctx, v, q, BAD);
      if (q) tag(ctx, v, 'click to take it out', v.sx(m.x), v.sy(m.z) - 16, BAD);
      if (w) {
        var a = sp.byUid(d.plan, w.a), b = sp.byUid(d.plan, w.b), s = sp.sharedWall(a, b, sp.doorNeeds(d.plan, d.doorKind)), dw = d.doorKind === 'blast' ? s.len : Math.min(s.len, sp.doorWidth(d.plan, d.doorKind)), room = (s.len - dw) / 2;
        drawDoor(ctx, v, { axis: s.axis, at: s.at, along: Math.max(s.along - room, Math.min(s.along + room, w.along)), w: dw, kind: d.doorKind }, GOOD);
        tag(ctx, v, sp.label(a) + ' to ' + sp.label(b), v.sx(m.x), v.sy(m.z) - 16, GOOD);
      }
    } else if (t === 'hall') drawHall(ctx, G, d, v, sp, m);
    else if (t === 'ladder') {
      p = D().pieceAt(G, m.x, m.z);
      picture(ctx, 'ladder', v.sx(m.x), v.sy(m.z), 11, p ? GOOD : BAD);
      if (!p) tag(ctx, v, 'a ladder stands in a room', v.sx(m.x), v.sy(m.z) - 20, BAD);
    }
  }
  function drawStamp(ctx, d, v, sp, m) {
    var x = PE().toGrid(d.plan, m.x), z = PE().toGrid(d.plan, m.z), hit = null, boxes = D().stamps()[d.stampId].pieces.map(function (s) {
      var q = s.size || sp.sizeOf(s.id, d.plan.kind), b = { x0: x + s.dx, x1: x + s.dx + q.w, z0: z + s.dz, z1: z + s.dz + q.d };
      hit = hit || PE().blocker(d.plan, b, [d.deck]);
      return b;
    });
    boxes.forEach(function (b, i) { outline(ctx, v, b, hit ? BAD : GOOD, i ? '' : hit ? 'the ' + sp.label(hit) + ' is in the way' : ''); });
  }
  /* The hallway as it would be laid. Found again only when the far room
   * changes: on a big ship the search is worth not doing every frame. */
  function drawHall(ctx, G, d, v, sp, m) {
    var from = d.hallFrom, p = D().pieceAt(G, m.x, m.z), a = from && sp.byUid(d.plan, from);
    if (!a) {
      if (d.drag && d.drag.hall && d.drag.far) {
        var w = d.hallW / 2, along = Math.abs(m.x - d.drag.x0) > Math.abs(m.z - d.drag.z0);
        outline(ctx, v, along ? { x0: Math.min(m.x, d.drag.x0), x1: Math.max(m.x, d.drag.x0), z0: d.drag.z0 - w, z1: d.drag.z0 + w } : { x0: d.drag.x0 - w, x1: d.drag.x0 + w, z0: Math.min(m.z, d.drag.z0), z1: Math.max(m.z, d.drag.z0) }, WARN, 'a loose length of hallway');
      } else if (p) tag(ctx, v, 'from the ' + sp.label(p), v.sx(m.x), v.sy(m.z) - 16, GOOD);
      return;
    }
    if (!p || p === a) {
      var c = centre(a);
      ctx.strokeStyle = WARN; ctx.setLineDash([5, 4]); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(v.sx(c.x), v.sy(c.z)); ctx.lineTo(v.sx(m.x), v.sy(m.z)); ctx.stroke();
      ctx.setLineDash([]); ctx.lineWidth = 1;
      return;
    }
    var key = [from, p.uid, d.hallW, d.deck].join();
    if (!d.route || d.route.key !== key) d.route = { key: key, r: PE().route(d.plan, from, p.uid, d.hallW, d.deck) };
    var r = d.route.r;
    if (!r.ok) { tag(ctx, v, r.why, v.sx(m.x), v.sy(m.z) - 16, BAD); return; }
    r.boxes.forEach(function (b) { outline(ctx, v, b, GOOD, ''); });
    tag(ctx, v, 'to the ' + sp.label(p), v.sx(m.x), v.sy(m.z) - 16, GOOD);
  }
  /* Which way she points, and how long a metre is. */
  function drawMarks(ctx, d, v, sp) {
    var steps = [1, 2, 5, 10, 20, 50, 100, 200, 500], m = steps.filter(function (s) { return s * d.cam.scale >= 60; })[0] || 1000, x = v.gx + 14, y = v.gy + v.gh - 14;
    ctx.strokeStyle = DIM; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x, y - 4); ctx.lineTo(x, y); ctx.lineTo(x + m * d.cam.scale, y); ctx.lineTo(x + m * d.cam.scale, y - 4); ctx.stroke();
    text(ctx, m + ' m', x + 6, y - 6, DIM);
    if (d.plan.kind === 'ship') { text(ctx, '^ bow', v.gx + 14, v.gy + 20, DIM); }
    text(ctx, PE().deckLabel(d.plan, d.deck), v.gx + v.gw - 14, v.gy + 20, DIM, FONT, 'right');
    ctx.lineWidth = 1;
    if (!d.plan.pieces.length && !d.pieceId && !d.stampId) {
      text(ctx, 'Pick a part on the left and click here,', v.gx + v.gw / 2, v.gy + v.gh / 2 - 10, DIM, '14px monospace', 'center');
      text(ctx, d.mode === 'ship' ? 'or press Open and start from one of the game\'s ships.' : 'or press Open to carry on with a saved design.', v.gx + v.gw / 2, v.gy + v.gh / 2 + 12, DIM, '14px monospace', 'center');
    }
  }

  /* ---- top and bottom ----------------------------------------------------------------- */
  function drawTop(ctx, G, d, W) {
    ctx.fillStyle = '#060b14'; ctx.fillRect(0, 0, W, TOP);
    ctx.strokeStyle = '#22344f'; ctx.beginPath(); ctx.moveTo(0, TOP - 0.5); ctx.lineTo(W, TOP - 0.5); ctx.stroke();
    text(ctx, d.mode.toUpperCase() + ' DESIGNER', 12, 27, WARN, 'bold 13px monospace');
    var x = LEFT;
    function b(label, on, live, fn) { var w = label.length * CH + 16; button(ctx, d, x, 9, w, 26, label, on, live, fn); x += w + 4; }
    if (d.yard) b('Leave', false, true, function () { global.YardDesign.leave(G); });
    b('New', false, true, function () { D().fresh(G); });
    b('Open', d.page === 'open', true, function () { D().openList(G); });
    b('Save', false, true, function () { d.page = null; D().save(G); });
    x += 10;
    b('Undo', false, d.undo.length > 0, function () { D().undo(G); });
    b('Redo', false, d.redo.length > 0, function () { D().redo(G); });
    x += 10;
    b('Fit', false, true, function () { D().fit(G); });
    b('Walk it', false, true, function () { D().walk(G); });
    b('Power', d.power, true, function () { D().togglePower(G); });
    if (d.mode !== 'ship') b('Rules', d.page === 'rules', true, function () { D().key(G, 'u'); });
    b('Help', d.page === 'help', true, function () { d.page = 'help'; });
    x += 10;
    if (d.kinds.length > 1) d.kinds.forEach(function (k) { b(k, d.plan.kind === k, true, function () { if (d.plan.kind !== k) D().setKind(G, k); }); });
    /* Its name; a click changes it. */
    var room = W - x - 16, name = short(d.plan.name + (d.dirty ? ' (not saved)' : ''), room), w = name.length * CH;
    if (room > 60) { text(ctx, name, W - 12, 27, over(d, W - 12 - w, 8, w, 28) ? '#ffffff' : d.dirty ? WARN : TEXT, FONT, 'right'); hot(d, W - 12 - w, 8, w, 28, function () { D().startNaming(G, false); }); }
  }
  function drawFoot(ctx, d, W, H) {
    ctx.fillStyle = d.msg && d.msgBad ? '#2a0f14' : '#060b14'; ctx.fillRect(0, H - FOOT, W, FOOT);
    ctx.strokeStyle = '#22344f'; ctx.beginPath(); ctx.moveTo(0, H - FOOT + 0.5); ctx.lineTo(W, H - FOOT + 0.5); ctx.stroke();
    var m = d.msg || 'drag a room to move it   wheel zooms   right-drag moves the view   ? lists the keys';
    text(ctx, short(m, W - 24), 12, H - 11, d.msg ? (d.msgBad ? BAD : WARN) : DIM);
  }
  function drawNaming(ctx, d, v) {
    var w = Math.min(v.gw - 20, 460), x = v.gx + (v.gw - w) / 2, y = v.gy + 40;
    ctx.fillStyle = '#10213a'; ctx.fillRect(x, y, w, 58);
    ctx.strokeStyle = WARN; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, 57);
    text(ctx, 'Name, then Enter. Escape leaves it as it was.', x + 12, y + 20, DIM);
    if (global.GameClip.picked(d.naming, 'text')) {
      ctx.font = '13px monospace'; ctx.fillStyle = '#2f6275';
      ctx.fillRect(x + 10, y + 31, ctx.measureText(d.naming.text).width + 4, 18);
    }
    text(ctx, d.naming.text + '_', x + 12, y + 45, WARN, '13px monospace');
  }

  /* ---- left: the tools and the parts ---------------------------------------------------- */
  function drawLeft(ctx, G, d, H, sp) {
    ctx.fillStyle = '#070d18'; ctx.fillRect(0, TOP, LEFT, H - TOP - FOOT);
    ctx.strokeStyle = '#22344f'; ctx.beginPath(); ctx.moveTo(LEFT - 0.5, TOP); ctx.lineTo(LEFT - 0.5, H - FOOT); ctx.stroke();
    var t = D().tool(d), y = TOP + 8;
    [['select', 'Move', 'point'], ['hall', 'Hallway', 'hall'], ['door', 'Doors', 'door'], ['ladder', 'Ladder', 'ladder']].forEach(function (q, i) {
      var x = 8 + (i % 2) * 105, yy = y + Math.floor(i / 2) * 34;
      button(ctx, d, x, yy, 101, 30, '', t === q[0], true, function () { D().setTool(G, q[0]); });
      picture(ctx, q[2], x + 16, yy + 15, 8, t === q[0] ? WARN : TEXT);
      text(ctx, q[1], x + 34, yy + 19, t === q[0] ? WARN : TEXT);
    });
    y += 72;
    if (t === 'door') {
      sp.DOOR_KINDS.forEach(function (k, i) { button(ctx, d, 8 + (i % 2) * 105, y + Math.floor(i / 2) * 26, 101, 22, D().DOOR_LABEL[k], d.doorKind === k, true, function () { D().setDoorKind(G, k); }); });
      y += 56;
    } else if (t === 'hall') {
      var st = PE().step(d.plan), least = sp.doorNeeds(d.plan, 'door');
      text(ctx, 'width ' + metres(d.hallW) + ' m', 12, y + 15);
      button(ctx, d, 134, y, 38, 22, '-', false, d.hallW - st >= least - 1e-6, function () { if (d.hallW - st >= least - 1e-6) d.hallW = sp.cm(d.hallW - st); });
      button(ctx, d, 176, y, 38, 22, '+', false, true, function () { d.hallW = sp.cm(Math.min(20, d.hallW + st)); });
      y += 30;
    } else if (t === 'place') {
      button(ctx, d, 8, y, 101, 22, 'Turn (R)', d.rot === 90, true, function () { D().rotate(G); });
      button(ctx, d, 113, y, 101, 22, 'Done (Esc)', false, true, function () { D().setTool(G, 'select'); });
      y += 30;
    }
    var st0 = D().stamps();
    strip(ctx, d, 'parts', 0, y, LEFT - 1, H - FOOT - y, function (yy) {
      sp.GROUPS.forEach(function (g) {
        var ids = Object.keys(sp.PIECES).filter(function (id) { return sp.PIECES[id].group === g && sp.PIECES[id].kinds.indexOf(d.plan.kind) >= 0; });
        if (!ids.length) return;
        var open = d.group === g, live = g !== 'crewways' || d.unlocked;
        ctx.fillStyle = over(d, 0, yy, LEFT - 8, 26) ? '#15263f' : '#0c1626'; ctx.fillRect(4, yy, LEFT - 14, 24);
        ctx.fillStyle = INK[g]; ctx.fillRect(4, yy, 3, 24);
        text(ctx, sp.GROUP_LABEL[g], 14, yy + 16, live ? INK[g] : '#5a6d8a', 'bold 12px monospace');
        text(ctx, open ? '-' : '+', LEFT - 24, yy + 16, DIM);
        hot(d, 4, yy, LEFT - 14, 24, function () { d.group = open ? null : g; });
        yy += 28;
        if (!open) return;
        if (!live) yy = wrap(ctx, 'These go in after the entry and the ship paths are done.', 14, yy + 12, LEFT - 32, DIM) + 2;
        /* A stamp is a set of stock port sizes: a ship has its own hulls to
         * start from. */
        Object.keys(st0).forEach(function (k) {
          if (st0[k].group !== g || d.plan.kind === 'ship') return;
          row(k, st0[k].label.split(' (')[0], 'a set, with its doors', 'cross', d.stampId === k, true, function () { D().stamp(G, k); });
        });
        ids.forEach(function (id) {
          var def = sp.PIECES[id], q = sp.sizeOf(id, d.plan.kind);
          row(id, def.label, metres(q.w) + ' x ' + metres(q.d) + ' m' + priceTag(d, id, q), pictureOf(def), d.pieceId === id, live, function () { D().pick(G, id); });
        });
        yy += 4;
        function row(id, label, sub, pic, on, ok, fn) {
          if (yy + PART > TOP && yy < H) {
            ctx.fillStyle = on ? '#1b3150' : over(d, 4, yy, LEFT - 14, PART - 2) ? '#15263f' : '#0a1220';
            ctx.fillRect(4, yy, LEFT - 14, PART - 2);
            if (on) { ctx.strokeStyle = WARN; ctx.strokeRect(4.5, yy + 0.5, LEFT - 15, PART - 3); }
            picture(ctx, pic, 24, yy + PART / 2 - 1, 10, ok ? INK[g] : '#3d4c63');
            text(ctx, short(label, LEFT - 60), 44, yy + 15, ok ? TEXT : '#5a6d8a');
            text(ctx, sub, 44, yy + 29, ok ? DIM : '#4a5a72', '11px monospace');
          }
          hot(d, 4, yy, LEFT - 14, PART - 2, fn);
          yy += PART;
        }
      });
      return yy;
    });
  }

  /* ---- right: decks, the side of her, the selected room, the problems --------------------- */
  function drawRight(ctx, G, d, W, H, sp) {
    var x = W - SIDE, X = x + 12, w = SIDE - 26;
    ctx.fillStyle = '#070d18'; ctx.fillRect(x, TOP, SIDE, H - TOP - FOOT);
    ctx.strokeStyle = '#22344f'; ctx.beginPath(); ctx.moveTo(x + 0.5, TOP); ctx.lineTo(x + 0.5, H - FOOT); ctx.stroke();
    strip(ctx, d, 'side', x + 1, TOP, SIDE - 1, H - TOP - FOOT, function (y) {
      y = drawDecks(ctx, G, d, X, y + 8, w, sp);
      y = drawProfile(ctx, G, d, X, y + 6, w, sp);
      var p = d.sel && sp.byUid(d.plan, d.sel);
      if (p) y = drawSelected(ctx, G, d, p, X, y + 10, w, sp);
      return drawProblems(ctx, G, d, X, y + 14, w, sp);
    });
  }
  function drawDecks(ctx, G, d, X, y, w, sp) {
    text(ctx, 'DECKS', X, y + 12, DIM, 'bold 12px monospace');
    button(ctx, d, X + w - 148, y - 2, 72, 20, '+ above', false, true, function () { D().addDeck(G, -1); });
    button(ctx, d, X + w - 72, y - 2, 72, 20, '+ below', false, true, function () { D().addDeck(G, 1); });
    y += 24;
    PE().sorted(d.plan).forEach(function (id) {
      var on = id === d.deck, n = d.plan.pieces.filter(function (p) { return p.decks.indexOf(id) >= 0; }).length;
      ctx.fillStyle = on ? '#1b3150' : over(d, X, y, w, 20) ? '#15263f' : '#0a1220'; ctx.fillRect(X, y, w, 20);
      if (on) { ctx.fillStyle = WARN; ctx.fillRect(X, y, 3, 20); }
      text(ctx, short(PE().deckLabel(d.plan, id), w - (on ? 124 : 80)), X + 9, y + 14, on ? WARN : TEXT);
      if (!on) text(ctx, n + (n === 1 ? ' room' : ' rooms'), X + w - 6, y + 14, DIM, FONT, 'right');
      hot(d, X, y, w, 20, function () { D().toDeck(G, id); });
      if (on) {
        button(ctx, d, X + w - 108, y + 1, 52, 18, 'name', false, true, function () { D().startNaming(G, false, d.plan.decks.filter(function (k) { return k.id === id; })[0]); });
        button(ctx, d, X + w - 54, y + 1, 52, 18, 'remove', false, d.plan.decks.length > 1, function () { D().dropDeck(G); });
      }
      y += 22;
    });
    return y;
  }
  /* The whole plan from the side, bow to the right, each deck at its
   * height. A click goes to that deck. */
  function drawProfile(ctx, G, d, X, y, w, sp) {
    var ids = PE().sorted(d.plan), ps = d.plan.pieces;
    if (!ps.length) return y;
    var z0 = Infinity, z1 = -Infinity;
    ps.forEach(function (p) { z0 = Math.min(z0, p.z0); z1 = Math.max(z1, p.z1); });
    var rowH = Math.max(9, Math.min(22, 110 / ids.length)), h = rowH * ids.length + 24, k = (w - 12) / Math.max(1, z1 - z0);
    ctx.fillStyle = '#050912'; ctx.fillRect(X, y, w, h);
    text(ctx, 'from the side', X + 6, y + 13, DIM, '11px monospace');
    if (d.plan.kind === 'ship') text(ctx, 'bow >', X + w - 6, y + 13, DIM, '11px monospace', 'right');
    var top = y + 19;
    ids.forEach(function (id, i) {
      var yy = top + i * rowH, on = id === d.deck;
      if (on) { ctx.fillStyle = '#12233c'; ctx.fillRect(X, yy, w, rowH); }
      ps.forEach(function (p) {
        if (p.decks.indexOf(id) < 0) return;
        ctx.globalAlpha = p.uid === d.sel ? 1 : on ? 0.55 : 0.28;
        ctx.fillStyle = p.uid === d.sel ? '#ffffff' : INK[sp.PIECES[p.id].group];
        ctx.fillRect(X + 6 + (p.z0 - z0) * k, yy + 1, Math.max(1, (p.z1 - p.z0) * k - 0.5), rowH - (sp.PIECES[p.id].joinsDecks && p.decks.indexOf(ids[i + 1]) >= 0 ? 0 : 2));
      });
      ctx.globalAlpha = 1;
      hot(d, X, yy, w, rowH, function () { D().toDeck(G, id); });
    });
    ctx.strokeStyle = INK.crewways; ctx.lineWidth = 2;
    d.plan.doors.forEach(function (q) {
      if (q.axis !== 'y') return;
      var a = sp.byUid(d.plan, q.a), b = sp.byUid(d.plan, q.b); if (!a || !b) return;
      var xx = X + 6 + (q.along - z0) * k;
      ctx.beginPath(); ctx.moveTo(xx, top + (ids.indexOf(a.decks[0]) + 0.5) * rowH); ctx.lineTo(xx, top + (ids.indexOf(b.decks[0]) + 0.5) * rowH); ctx.stroke();
    });
    ctx.lineWidth = 1;
    return y + h;
  }
  function drawSelected(ctx, G, d, p, X, y, w, sp) {
    var def = sp.PIECES[p.id], q = (w - 12) / 4;
    text(ctx, 'SELECTED', X, y + 10, DIM, 'bold 12px monospace'); y += 27;
    text(ctx, short(sp.label(p), w), X, y, INK[def.group]); y += 16;
    text(ctx, short(metres(p.x1 - p.x0) + ' x ' + metres(p.z1 - p.z0) + ' m' + (p.name ? '   ' + def.label : ''), w), X, y, TEXT); y += 8;
    [['Copy', function () { D().copySel(G); }], ['Turn', function () { D().setTool(G, 'select'); D().rotate(G); }], ['Name', function () { D().startNaming(G, false, p); }], ['Delete', function () { D().del(G); }]].forEach(function (b, i) {
      button(ctx, d, X + i * (q + 4), y, q, 22, b[0], false, true, b[1]);
    });
    y += 38;
    if (def.joinsDecks) {
      var ids = PE().sorted(d.plan), on = p.decks.map(function (k) { return ids.indexOf(k); }).sort(function (a, b) { return a - b; });
      [['from', on[0]], ['to', on[on.length - 1]]].forEach(function (e, i) {
        text(ctx, short(e[0] + ' ' + PE().deckLabel(d.plan, ids[e[1]]), w - 100), X, y + 4);
        button(ctx, d, X + w - 96, y - 10, 46, 20, 'up', false, i ? e[1] > on[0] : e[1] > 0, function () { D().spanStep(G, i, -1); });
        button(ctx, d, X + w - 46, y - 10, 46, 20, 'down', false, i ? e[1] < ids.length - 1 : e[1] < on[on.length - 1], function () { D().spanStep(G, i, 1); });
        y += 24;
      });
    }
    if (def.room && sp.ROOM_TYPES[def.room]) y = wrap(ctx, 'room: ' + sp.ROOM_TYPES[def.room].label, X, y, w, DIM);
    var to = sp.serves(d.plan, p.uid).map(function (u) { var o = sp.byUid(d.plan, u); return o ? sp.label(o) : ''; });
    if (def.group === 'interstitial') y = wrap(ctx, 'serves: ' + (to.slice(0, 8).join(', ') || 'nothing yet') + (to.length > 8 ? ' and ' + (to.length - 8) + ' more' : ''), X, y, w, DIM);
    return y;
  }
  function drawProblems(ctx, G, d, X, y, w, sp) {
    var c = d.check;
    if (!c) return y;
    function line(ok, label) { text(ctx, (ok ? 'ok  ' : 'NO  ') + label, X, y + 8, ok ? GOOD : BAD); y += 16; }
    line(c.entry.ok, 'one way in');
    if (d.plan.pieces.some(function (p) { return sp.PIECES[p.id].group === 'berths'; })) line(c.ships.ok, 'ships can reach every berth');
    line(c.reach.ok, 'every room can be walked to');
    if (['ground', 'orbit', 'sea', 'cloud'].indexOf(d.plan.kind) >= 0) line(sp.REQUIRED_ROOMS.every(function (rq) { return d.plan.pieces.some(function (p) { return p.id === rq.id; }); }), 'market desk, crew hall, bar');
    /* Power is advice, not a fault: said in full only when there is something
     * to show, and never as a problem that stops a design. */
    if (!c.power || c.power.ok) line(true, 'power to everything');
    else {
      var none = d.plan.kind === 'ship' && !d.plan.pieces.some(function (p) { return sp.PIECES[p.id].reactor; });
      y = wrap(ctx, none ? '--  no reactor room yet, so nothing is wired to one' : '--  power does not reach ' + c.power.carried.length + (c.power.carried.length === 1 ? ' room' : ' rooms') + ': press Power to see', X, y + 8, w, WARN) - 7;
    }
    if (d.plan.kind === 'ship' && global.ShipPlans && d.plan.pieces.length) {
      var z = global.ShipPlans.sizeClass(d.plan);
      y += 6;
      text(ctx, 'SIZE ' + z.size, X, y + 8, WARN, 'bold 12px monospace');
      text(ctx, Math.round(z.area) + ' m2 of floor' + (z.next ? ', ' + z.size + ' to ' + z.next : ''), X + 62, y + 8, DIM); y += 16;
      if (z.lacks.length) y = wrap(ctx, 'every ' + z.size + ' ship in the game also has: ' + z.lacks.map(function (id) { return sp.PIECES[id].label.toLowerCase(); }).join(', '), X, y + 8, w, DIM) - 8;
      if (d.bill) {
        y += 6;
        text(ctx, 'COST ' + money(d.bill.total) + ' cr', X, y + 12, WARN, 'bold 12px monospace');
        button(ctx, d, X + w - 90, y - 2, 90, 20, 'the bill', false, true, function () { d.page = 'bill'; });
        y = wrap(ctx, able(d.plan), X, y + 32, w, DIM) - 6;
        if (d.yard) { y += 6; button(ctx, d, X, y, w, 28, 'Order her from ' + short(d.yard.port, w - 130), false, true, function () { d.page = 'order'; d.scroll.order = 0; }); y += 32; }
      }
    }
    y += 12;
    var probs = c.problems.slice();
    /* What a yard would refuse besides, on a design the checks have passed. */
    if (d.unbuilt) d.unbuilt.forEach(function (q) { if (!probs.some(function (o) { return o.why === q.why; })) probs.push(q); });
    if (d.power && d.powerChart) probs = probs.concat(d.powerChart.carried);
    text(ctx, 'PROBLEMS' + (probs.length ? '  ' + probs.length : ''), X, y + 8, DIM, 'bold 12px monospace'); y += 18;
    if (!probs.length) { text(ctx, 'none', X, y + 8, GOOD); return y + 24; }
    probs.slice(0, 40).forEach(function (q) {
      var ls = lines(q.why, w - 12), h = ls.length * 15 + 8;
      if (q.uid) { ctx.fillStyle = over(d, X, y, w, h) ? '#2b1720' : '#160d14'; ctx.fillRect(X, y, w, h); hot(d, X, y, w, h, function () { D().show(G, q.uid); }); }
      ls.forEach(function (l, i) { text(ctx, l, X + 6, y + 15 + i * 15, '#ffa3a3'); });
      y += h + 3;
    });
    if (probs.length > 40) { text(ctx, 'and ' + (probs.length - 40) + ' more', X, y + 12, DIM); y += 20; }
    return y + 8;
  }

  /* ---- windows over it all --------------------------------------------------------------- */
  function windowBox(ctx, d, W, H, w, h) {
    ctx.fillStyle = 'rgba(2,4,8,0.72)'; ctx.fillRect(0, 0, W, H);
    /* Nothing behind a window can be clicked. */
    d.hot = [{ x: 0, y: 0, w: W, h: H, fn: null }]; d.inModal = true;
    w = Math.min(w, W - 20); h = Math.min(h, H - 20);
    var x = Math.round((W - w) / 2), y = Math.round((H - h) / 2);
    ctx.fillStyle = '#091120'; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#4a6a96'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    return { x: x, y: y, w: w, h: h };
  }
  function drawWindow(ctx, G, d, W, H, sp) {
    if (d.ask) {
      var ls = lines(d.ask.text, 400), a = windowBox(ctx, d, W, H, 440, 86 + ls.length * 16), b0 = d.ask;
      ls.forEach(function (l, i) { text(ctx, l, a.x + 20, a.y + 32 + i * 16); });
      button(ctx, d, a.x + 20, a.y + a.h - 44, 194, 28, b0.yes, false, true, function () { D().answer(G, true); });
      button(ctx, d, a.x + 226, a.y + a.h - 44, 194, 28, b0.no, false, true, function () { D().answer(G, false); });
    } else if (d.page === 'open') drawOpen(ctx, G, d, W, H);
    else if (d.page === 'rules') { var r = windowBox(ctx, d, W, H, WIN, 480); drawRules(ctx, G, d, r.x + 20, r.y + 30, sp); }
    else if (d.page === 'help') drawHelp(ctx, d, W, H);
    else if (d.page === 'bill') drawBill(ctx, d, W, H);
    else if (d.page === 'order') drawOrder(ctx, G, d, W, H);
  }
  function money(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function matsLine(m) { var C = global.CustomHull; return C.MATERIALS.filter(function (id) { return m[id] > 0; }).map(function (id) { return metres(m[id]) + ' t ' + C.matName(id).toLowerCase(); }).join(', '); }
  /* What she costs, line by line. Materials you own can stand in for the
   * credits they are worth here; that is settled at the yard. */
  function drawBill(ctx, d, W, H) {
    var bill = d.bill, b = windowBox(ctx, d, W, H, 800, 600), x = b.x + 20, w = b.w - 40;
    text(ctx, 'WHAT SHE COSTS', x, b.y + 28, WARN, 'bold 13px monospace');
    button(ctx, d, b.x + b.w - 120, b.y + b.h - 40, 100, 28, 'Close', false, true, function () { d.page = null; });
    if (!bill) { text(ctx, 'nothing drawn yet', x, b.y + 60, DIM); return; }
    strip(ctx, d, 'bill', x, b.y + 42, w, b.h - 146, function (y) {
      bill.parts.forEach(function (p) {
        text(ctx, short((p.n > 1 ? p.n + ' x ' : '') + p.label, w - 130), x, y + 14);
        text(ctx, money(p.cr) + ' cr', x + w - 10, y + 14, TEXT, FONT, 'right');
        text(ctx, short(money(p.labour) + ' cr labour' + (matsLine(p.mats) ? ', ' + matsLine(p.mats) : ''), w - 30), x + 14, y + 29, DIM);
        y += 36;
      });
      return y;
    });
    var y = b.y + b.h - 92;
    text(ctx, money(bill.total) + ' cr all told, ' + money(bill.labour) + ' of it labour', x, y, WARN);
    wrap(ctx, 'Materials from your own hold can take the place of the rest, when you order her at a shipyard.', x, y + 18, w - 130, DIM);
  }
  /* What she would be able to do, from the rooms she has. */
  function able(plan) {
    var f = global.CustomHull.figures(plan), n = f.slots && f.slots.hardpoint;
    return ['hold ' + Math.round(f.cargoCap) + ' t', 'hull ' + Math.round(f.hullMax), 'jump fuel ' + Math.round(f.fuelCap) + ' t', 'thrusters ' + Math.round(f.thrusterCap) + ' t'].concat(n ? [n + (n === 1 ? ' gun mount' : ' gun mounts')] : []).join(', ');
  }
  /* THE ORDER SHEET, at a shipyard: each material she needs, what you have
   * of it, and how much of that you hand over. The rest is credits. Every
   * figure is YardDesign.quote's, and it is all asked again when you sign. */
  function drawOrder(ctx, G, d, W, H) {
    var Y = global.YardDesign, C = global.CustomHull, use = d.yard.use, q = Y.quote(G, d.plan, use, d.unbuilt);
    var b = windowBox(ctx, d, W, H, 800, 560), x = b.x + 20, w = b.w - 40, y;
    text(ctx, short('ORDER THE ' + d.plan.name.toUpperCase(), w), x, b.y + 28, WARN, 'bold 13px monospace');
    button(ctx, d, b.x + b.w - 120, b.y + b.h - 40, 100, 28, 'Close', false, true, function () { d.page = null; });
    if (!q.bill) { text(ctx, q.why, x, b.y + 60, BAD); return; }
    text(ctx, 'Size ' + q.bill.size + ', ' + q.days + (q.days === 1 ? ' day' : ' days') + ' on the slip here. Materials from your hold can go in place of credits:', x, b.y + 66, DIM);
    text(ctx, short(able(d.plan), w), x, b.y + 48);
    var need = C.MATERIALS.filter(function (id) { return q.bill.mats[id] > 0; });
    function most(id) { return Math.min(q.bill.mats[id], q.have[id]); }
    strip(ctx, d, 'order', x, b.y + 78, w, b.h - 256, function (yy) {
      need.forEach(function (id) {
        var got = q.pay.taken[id] || 0, can = most(id), bx = x + w - 212;
        text(ctx, C.matName(id), x, yy + 17);
        text(ctx, short('needs ' + metres(q.bill.mats[id]) + ' t, you can give ' + metres(Math.floor(can * 10) / 10) + ' t', bx - x - 180), x + 170, yy + 17, DIM);
        button(ctx, d, bx, yy, 26, 24, '-', false, got > 0, function () { use[id] = Math.max(0, Math.ceil(got - 1 - 1e-9)); });
        text(ctx, metres(got) + ' t', bx + 62, yy + 17, got > 0 ? GOOD : TEXT, FONT, 'center');
        button(ctx, d, bx + 98, yy, 26, 24, '+', false, got < can - 1e-9, function () { use[id] = Math.min(can, Math.floor(got + 1 + 1e-9)); });
        button(ctx, d, bx + 130, yy, 70, 24, got > 0 ? 'none' : 'all', false, can > 0, function () { use[id] = got > 0 ? 0 : can; });
        yy += 30;
      });
      return yy;
    });
    y = b.y + b.h - 166;
    button(ctx, d, x, y, 190, 26, 'Use all I can give', false, need.some(function (id) { return most(id) > 0; }), function () { need.forEach(function (id) { use[id] = most(id); }); });
    button(ctx, d, x + 200, y, 150, 26, 'All in credits', false, true, function () { d.yard.use = {}; });
    y += 48;
    text(ctx, 'She costs ' + money(q.bill.total) + ' cr' + (q.pay.saved > 0 ? ', less ' + money(q.pay.saved) + ' cr of your materials' : ''), x, y);
    text(ctx, 'TO PAY  ' + money(q.pay.credits) + ' cr', x, y + 20, WARN, 'bold 13px monospace');
    text(ctx, 'you have ' + money(Math.floor(G.ship.credits || 0)) + ' cr', x + 220, y + 20, DIM);
    wrap(ctx, q.why ? q.why : 'She comes with no guns or shield fitted. Tonnes under contract, and stolen ones, are not offered.', x, y + 42, w - 330, q.why ? BAD : DIM);
    button(ctx, d, b.x + b.w - 320, b.y + b.h - 40, 190, 28, 'Sign and pay', false, q.ok, function () { signFor(G, d); });
  }
  function signFor(G, d) {
    if (/^untitled/i.test(d.plan.name)) { d.page = null; D().startNaming(G, false); D().say(G, 'give her a name first, then order her'); return; }
    var r = global.YardDesign.place(G, d.plan, d.yard.use);
    if (!r.ok) { D().say(G, r.why, true); return; }
    var name = d.plan.name, port = d.yard.port;
    global.YardDesign.leave(G);
    if (global.YardDesign.signed) global.YardDesign.signed('Signed. The ' + name + ' goes on the slip - ready at ' + port + ' in ' + r.days + (r.days === 1 ? ' day' : ' days') + ', and yours to command from FLEET.');
  }
  function drawOpen(ctx, G, d, W, H) {
    var ship = d.mode === 'ship', b = windowBox(ctx, d, W, H, ship ? 700 : 400, 560), cw = ship ? (b.w - 60) / 2 : b.w - 40, lx = b.x + 20, rx = b.x + 40 + cw, y = b.y + 62, h = b.h - 124;
    text(ctx, 'OPEN A DESIGN', lx, b.y + 26, WARN, 'bold 13px monospace');
    text(ctx, 'Your designs', lx, b.y + 50, DIM);
    var mine = d.openList || [];
    strip(ctx, d, 'saved', lx, y, cw, h, function (yy) {
      if (!mine.length) return wrap(ctx, global.PlansBridge ? 'none saved yet' : 'Saved designs are files here: use "From a file" to open one.', lx, yy + 14, cw - 10, DIM);
      mine.forEach(function (n) { item(lx, yy, n, '', function () { d.page = null; D().openPlan(G, n); }); yy += 28; });
      return yy;
    });
    if (ship) {
      text(ctx, 'The game\'s ships (opens a copy)', rx, b.y + 50, DIM);
      strip(ctx, d, 'ships', rx, y, cw, h, function (yy) {
        (global.ShipPlans ? global.ShipPlans.list() : []).forEach(function (s) { item(rx, yy, s.name, 'size ' + s.size, function () { D().openShip(G, s.id); }); yy += 28; });
        return yy;
      });
    }
    button(ctx, d, lx, b.y + b.h - 44, 150, 28, 'From a file', false, true, function () { D().openFile(G); });
    button(ctx, d, b.x + b.w - 120, b.y + b.h - 44, 100, 28, 'Close', false, true, function () { d.page = null; });
    function item(x, yy, label, sub, fn) {
      ctx.fillStyle = over(d, x, yy, cw - 8, 25) ? '#1b3150' : '#0c1626'; ctx.fillRect(x, yy, cw - 8, 25);
      text(ctx, short(label, cw - 90), x + 10, yy + 17);
      if (sub) text(ctx, sub, x + cw - 18, yy + 17, DIM, FONT, 'right');
      hot(d, x, yy, cw - 8, 25, fn);
    }
  }
  var HELP = [
    ['Click a part, then the deck', 'puts it there; near a wall, it snaps to it'], ['Drag with a part in hand', 'sizes it as you drag'],
    ['Drag a room', 'moves it, doors and all; Shift stops the snapping'], ['Pull a white square', 'stretches the selected room'],
    ['H, then drag room to room', 'lays a hallway round what is between'], ['D', 'doors: click a shared wall; B changes the kind'],
    ['L, then click in a room', 'a ladder down; with Shift, up'], ['V or Escape', 'back to moving things'],
    ['R', 'turns the part, or the selected room'], ['Delete', 'removes the selected room'],
    ['Ctrl+Z, Ctrl+Y', 'undo, redo'], ['Ctrl+D', 'copies the selected room'], ['PgUp, PgDn', 'up and down the decks'], ['N', 'a new deck at the bottom'],
    ['Wheel, or + and -', 'zoom'], ['Right-drag, or arrows', 'move the view'], ['F', 'fits the deck to the screen'],
    ['S, O, T', 'save, open, name the design'], ['W', 'walks it on foot; Escape comes back'], ['P', 'shows where power goes'], ['U', 'the rules for stations']
  ];
  function priceTag(d, id, q) {
    var C = global.CustomHull;
    if (d.plan.kind !== 'ship' || !C || !SP().isWalk({ id: id })) return '';
    return ', ' + money(C.worth(C.pieceCost({ id: id, x0: 0, x1: q.w, z0: 0, z1: q.d, decks: SP().PIECES[id].joinsDecks ? [0, 1] : [0] }))) + ' cr';
  }
  function drawHelp(ctx, d, W, H) {
    var b = windowBox(ctx, d, W, H, 660, HELP.length * 21 + 100), y = b.y + 54;
    text(ctx, 'HOW IT WORKS', b.x + 20, b.y + 28, WARN, 'bold 13px monospace');
    HELP.forEach(function (h) { text(ctx, h[0], b.x + 20, y); text(ctx, h[1], b.x + 260, y, DIM); y += 21; });
    button(ctx, d, b.x + b.w - 120, b.y + b.h - 40, 100, 28, 'Close', false, true, function () { d.page = null; });
  }

  /* Only the rules the game reads for this kind (StationPlans.RULES_READ):
   * berth counts and their order for orbital and ground ports, and the
   * share for every station kind. The market desk, crew hall and bar are
   * not switches here: other systems need them, so every station plan has
   * to have them, and the check says so. */
  function drawRules(ctx, G, d, X, y, sp) {
    var r = D().kindRules(G), x0 = X, read = sp.RULES_READ[d.plan.kind] || [];
    text(ctx, 'RULES  (' + d.plan.kind + ' stations with no plan)', X, y, '#ffb347', 'bold 12px monospace'); y += 20;
    if (read.indexOf('berths') >= 0) {
      ['L', 'M', 'S'].forEach(function (sz) {
        var b = r.berths[sz];
        text(ctx, sz + ' berths  ' + b[0] + ' to ' + b[1], X, y + 13, '#cfe3ff');
        button(ctx, d, X + 150, y, 22, 18, '-', false, true, function () { D().ruleStep(G, sz, 0, -1); });
        button(ctx, d, X + 174, y, 22, 18, '+', false, true, function () { D().ruleStep(G, sz, 0, +1); });
        button(ctx, d, X + 210, y, 22, 18, '-', false, true, function () { D().ruleStep(G, sz, 1, -1); });
        button(ctx, d, X + 234, y, 22, 18, '+', false, true, function () { D().ruleStep(G, sz, 1, +1); });
        y += 22;
      });
    } else if (d.plan.kind !== 'ship') {
      text(ctx, 'berths come from its pads', X, y + 10, '#8fa5c4', '12px monospace'); y += 18;
    }
    if (read.indexOf('largestNearEntry') >= 0) {
      button(ctx, d, X, y, 250, 20, 'largest nearest the entry: ' + (r.largestNearEntry ? 'yes' : 'no'), false, true,
             function () { r.largestNearEntry = !r.largestNearEntry; });
      y += 26;
    }
    if (read.indexOf('share') >= 0) {
      text(ctx, 'plans stand in for ' + Math.round(r.share * 100) + '% of ports', X, y + 13, '#cfe3ff');
      button(ctx, d, X + 290, y, 22, 18, '-', false, true, function () { D().shareStep(G, -0.05); });
      button(ctx, d, X + 314, y, 22, 18, '+', false, true, function () { D().shareStep(G, +0.05); });
      y += 26;
      /* The share picks plans for ports, which is Plan 2's work: honest
       * about it until then. */
      text(ctx, 'applies once the game builds from plans (plan 2)', X, y + 4, '#8fa5c4', '12px monospace'); y += 16;
    }
    if (d.plan.kind !== 'ship' && d.plan.kind !== 'rock') y = wrap(ctx, 'every station plan needs a market desk, a crew hall and a bar', X, y + 10, WIN - 40, '#8fa5c4') + 8;
    text(ctx, 'THIS PLAN SUITS', X, y, '#ffb347', 'bold 12px monospace'); y += 8;
    D().ROLES.forEach(function (role, i) {
      var col = i % 3, row = Math.floor(i / 3);
      button(ctx, d, x0 + col * 100, y + row * 24, 96, 20, role, d.plan.suits.roles.indexOf(role) >= 0, true, function () { D().toggleRole(G, role); });
    });
    y += Math.ceil(D().ROLES.length / 3) * 24 + 4;
    ['S', 'M', 'L'].forEach(function (sz, i) {
      button(ctx, d, x0 + i * 72, y, 68, 20, 'size ' + sz, d.plan.suits.sizes.indexOf(sz) >= 0, true, function () { D().toggleSize(G, sz); });
    });
    y += 28;
    button(ctx, d, X, y, 120, 24, 'Save rules', false, true, function () { D().saveRules(G); });
    button(ctx, d, X + 128, y, 80, 24, 'Close', false, true, function () { d.page = null; });
    return y + 24;
  }

  var DesignerUI = { draw: draw, view: view, wheel: wheel, pictureOf: pictureOf, DRAW: DRAW, TOP: TOP, LEFT: LEFT, SIDE: SIDE, FOOT: FOOT };
  global.DesignerUI = DesignerUI;
  if (typeof module !== 'undefined' && module.exports) module.exports = DesignerUI;
})(typeof window !== 'undefined' ? window : this);
