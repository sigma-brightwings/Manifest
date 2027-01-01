/* crewstation.js - sitting down at a crew station (2026-12-24).
 *
 * Astra: "there are currently crew stations on board the ship which are
 * supposed to have some kind of function, like a gunnery controls turret
 * station, which are both very low quality in their textures, as well as
 * not being interactable. The players should be able to sit at one of those
 * consoles and operate a turret remotely from that station."
 *
 * E at a gunnery station, or at the turret's own seat, sits you down and
 * the console opens. With a turret fitted and her clear of the port, the
 * console's window IS the mount's own sight: the one camera the game draws
 * is carried out onto the hull and pointed down the barrel, so a second
 * view costs the graphics card nothing (the RX 540 draws one world a frame,
 * as it did before you sat down). Anywhere the mount cannot be worked - no
 * turret, on the clamps, on the ground - the same console opens over the
 * room and says so in words, with what the guns are doing.
 *
 * This file is the mount and the picture, with no DOM and no career:
 *   mountOf(ship)      where the two sights are, off her own hull's mesh
 *   begin/look/step    where the barrel is and where you want it
 *   dir/eye            the same in the world, for the camera and the gun
 *   refusal(ship, G)   why there is no sight, or null
 *   contacts(...)      who is out there, and which way
 *   drawSight/drawBoard  the console, over the view or over the room
 * main.js opens and shuts it, feeds it the mouse and hands the aim to
 * combat.js (turretByHand), which is the only thing that fires. */
(function (global) {
  'use strict';
  var V = global.V;

  /* The mount can look anywhere but straight up or down, where turning has
   * no meaning. */
  var PITCH_MAX = 82 * Math.PI / 180;
  /* TWO SIGHTS. The mount is on her spine and her own hull fills the view
   * below it, while the turret has always shot at what is under her as well
   * (updateTurret asks nothing about the hull). So looking down past
   * DOWN_AT the picture comes from a sight on her belly instead, and goes
   * back to the spine above UP_AT; the gap between the two is what keeps it
   * from flickering when you hold the barrel level. */
  var DOWN_AT = -0.21, UP_AT = -0.05;
  var ZOOMS = [1, 3];
  var CONTACT_KM = 60;          // how far out the sight names a ship
  var EYE_M = 1.6;              // the sight's height off the plating
  var MUZ = { side: 1.1, down: 0.8, ahead: 6 };   // m from the sight: where the bolts are seen to start

  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function wrap(a) { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; }

  /* ---- where the sights are ------------------------------------------------
   * On the hull she is drawn with: the plating is found by dropping a line
   * through her mesh a little ahead of amidships on the centreline - the
   * place the turret's bolts have always left from (combat.js updateTurret,
   * 0.18 of her length forward) - and stepping aft or forward if there is
   * nothing there but air between two booms. In fractions of her length;
   * remembered on the mesh, which is shared by every ship of the class. */
  function plating(mesh) {
    if (mesh._sights) return mesh._sights;
    var out = null, tries = [0.18, 0.1, 0.26, 0, 0.34, -0.12, -0.25];
    for (var q = 0; q < tries.length && !out; q++) {
      var z = tries[q], top = -Infinity, bot = Infinity;
      for (var i = 0; i < mesh.f.length; i++) {
        var f = mesh.f[i];
        for (var k = 1; k < f.length - 1; k++) {
          var a = mesh.v[f[0]], b = mesh.v[f[k]], c = mesh.v[f[k + 1]];
          var d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
          if (Math.abs(d) < 1e-12) continue;
          var u = ((b[2] - c[2]) * (0 - c[0]) + (c[0] - b[0]) * (z - c[2])) / d;
          var v = ((c[2] - a[2]) * (0 - c[0]) + (a[0] - c[0]) * (z - c[2])) / d;
          if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
          var y = u * a[1] + v * b[1] + (1 - u - v) * c[1];
          if (y > top) top = y;
          if (y < bot) bot = y;
        }
      }
      if (top > bot) out = { f: z, top: top, bot: bot };
    }
    out = out || { f: 0.18, top: 0.12, bot: -0.12 };
    try { Object.defineProperty(mesh, '_sights', { value: out, configurable: true }); } catch (e) { /* frozen: found again next time */ }
    return out;
  }
  function mountOf(ship) {
    var R = global.Render, L = R && R.hullLength ? R.hullLength(ship) : 0.03;
    var mesh = R && R.hullPreviewMesh ? R.hullPreviewMesh(ship.hullId || 'talon', ship) : null;
    var p = mesh && mesh.f && mesh.v ? plating(mesh) : { f: 0.18, top: 0.12, bot: -0.12 };
    var e = EYE_M / 1000;
    return { spine: { r: 0, u: p.top * L + e, f: p.f * L }, belly: { r: 0, u: p.bot * L - e, f: p.f * L } };
  }

  /* ---- the mount ----------------------------------------------------------- */
  /* `aim`, if given, is where the mount was pointing when you sat down
   * (G.turretAim, a direction in the world): you take it as you find it. */
  function begin(ship, aim) {
    var yaw = 0, pitch = 0;
    if (aim) {
      var r = V.dot(aim, ship.right), u = V.dot(aim, ship.up), f = V.dot(aim, ship.fwd);
      yaw = Math.atan2(r, f); pitch = clamp(Math.asin(clamp(u, -1, 1)), -PITCH_MAX, PITCH_MAX);
    }
    return { yaw: yaw, pitch: pitch, wantYaw: yaw, wantPitch: pitch, zoom: 0, belly: pitch < DOWN_AT, side: 1, mount: mountOf(ship) };
  }
  /* The mouse moves what you WANT; the mount follows as fast as it can. */
  function look(m, dYaw, dPitch) {
    var z = ZOOMS[m.zoom] || 1;
    /* Never more than half a turn ahead of the barrel, or it would come
     * round the short way, which is the other way. */
    var lead = clamp(wrap(m.wantYaw - m.yaw) + dYaw / z, -2.6, 2.6);
    m.wantYaw = wrap(m.yaw + lead);
    m.wantPitch = clamp(m.wantPitch + dPitch / z, -PITCH_MAX, PITCH_MAX);
  }
  /* `rate`: radians a second (combat.js TURRET_SLEW, times fire control). */
  function step(m, dt, rate) {
    var dy = wrap(m.wantYaw - m.yaw), dp = m.wantPitch - m.pitch, d = Math.hypot(dy, dp), can = Math.max(0, rate * dt);
    if (d <= can || d < 1e-9) { m.yaw = m.wantYaw; m.pitch = m.wantPitch; }
    else { m.yaw = wrap(m.yaw + dy / d * can); m.pitch += dp / d * can; }
    if (!m.belly && m.pitch < DOWN_AT) m.belly = true;
    else if (m.belly && m.pitch > UP_AT) m.belly = false;
  }
  /* The barrel in the ship's own axes, and the up that goes with it. */
  function axes(m) {
    var cy = Math.cos(m.yaw), sy = Math.sin(m.yaw), cp = Math.cos(m.pitch), sp = Math.sin(m.pitch);
    return { f: { r: sy * cp, u: sp, f: cy * cp }, u: { r: -sy * sp, u: cp, f: -cy * sp }, r: { r: cy, u: 0, f: -sy } };
  }
  function toWorld(ship, a) {
    return { x: ship.right.x * a.r + ship.up.x * a.u + ship.fwd.x * a.f,
             y: ship.right.y * a.r + ship.up.y * a.u + ship.fwd.y * a.f,
             z: ship.right.z * a.r + ship.up.z * a.u + ship.fwd.z * a.f };
  }
  /* What the camera needs, and what combat.js needs. */
  function view(m, ship) {
    var a = axes(m), at = m.belly ? m.mount.belly : m.mount.spine;
    var muz = {}, s = m.side * MUZ.side / 1000, d = -MUZ.down / 1000, h = MUZ.ahead / 1000;
    ['r', 'u', 'f'].forEach(function (k) { muz[k] = at[k] + a.r[k] * s + a.u[k] * d + a.f[k] * h; });
    return { eye: V.add(ship.pos, toWorld(ship, at)), f: toWorld(ship, a.f), u: toWorld(ship, a.u), aimL: a.f, muz: muz, zoom: ZOOMS[m.zoom] || 1 };
  }

  /* Why the sight is dark, in words, or null when it is live. */
  function refusal(ship, G) {
    if (!ship.turret) return { head: 'NO TURRET FITTED', why: 'This station would work one. A yard sells the mount (B when docked, BUY), and any hull with a turret ring takes it.' };
    if (ship.docked) return { head: 'MOUNT LOCKED', why: 'She is on the clamps, and a port does not let anybody train a gun in its bay. It unlocks when she is clear.' };
    if (ship.landed) return { head: 'MOUNT LOCKED', why: 'She is down. The mount unlocks when she lifts.' };
    if (G && G.hyper) return { head: 'MOUNT LOCKED', why: 'Nothing to shoot at in slipspace.' };
    return null;
  }

  /* ---- who is out there ----------------------------------------------------
   * Everything the mount could be brought onto, nearest first: seekers
   * coming for her, and ships within CONTACT_KM. `hostile` is what the
   * automatic mount would shoot at (hostileToPlayer), so the two agree. */
  function contacts(sys, ship, t) {
    var out = [];
    (sys.missiles || []).forEach(function (q) {
      if (!q.atPlayer || q.dead || q.lost || q.decoy) return;
      out.push({ kind: 'seeker', pos: q.pos, d: V.dist(q.pos, ship.pos), name: 'SEEKER', hostile: true, obj: q });
    });
    var list = global.Sim && global.Sim.shipsAll ? global.Sim.shipsAll(sys, t) : [];
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      if (s.route && s.route.suppressed) continue;
      var d = V.dist(s.pos, ship.pos);
      if (d > CONTACT_KM) continue;
      var spec = s.spec || null;
      out.push({ kind: 'ship', pos: s.pos, d: d, name: s.name || (spec && spec.name) || 'ship', hostile: !!(spec && spec.hostileToPlayer && !spec.dead), obj: s });
    }
    out.sort(function (a, b) { return a.d - b.d; });
    return out;
  }

  /* ---- the console --------------------------------------------------------- */
  var INK = '#d6ecff', DIM = '#8fa9c4', AMBER = '#ffc56b', CYAN = '#8fe6ff', GREEN = '#7dffb0', PALE = '#ffe6a8';
  var MONO = 'ui-monospace, monospace';

  function arrow(ctx, x, y, a, r, col) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(a);
    ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(r, 0); ctx.lineTo(-r * 0.7, r * 0.72); ctx.lineTo(-r * 0.3, 0); ctx.lineTo(-r * 0.7, -r * 0.72);
    ctx.closePath(); ctx.fill(); ctx.restore();
  }
  function bar(ctx, x, y, w, h, k, col, label, val) {
    ctx.fillStyle = 'rgba(130,170,220,0.14)'; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = col; ctx.fillRect(x, y, w * clamp(k, 0, 1), h);
    ctx.fillStyle = DIM; ctx.font = '11px ' + MONO; ctx.textAlign = 'left'; ctx.fillText(label, x, y - 4);
    if (val) { ctx.textAlign = 'right'; ctx.fillStyle = INK; ctx.fillText(val, x + w, y - 4); ctx.textAlign = 'left'; }
  }
  /* The plate round the window: four sides with the corners cut, so what
   * is inside reads as a screen set in a console and not as the game. */
  function bezel(ctx, x0, y0, x1, y1, w, h) {
    var c = 22;
    function inner() {
      ctx.moveTo(x0 + c, y0); ctx.lineTo(x1 - c, y0); ctx.lineTo(x1, y0 + c); ctx.lineTo(x1, y1 - c);
      ctx.lineTo(x1 - c, y1); ctx.lineTo(x0 + c, y1); ctx.lineTo(x0, y1 - c); ctx.lineTo(x0, y0 + c); ctx.closePath();
    }
    ctx.fillStyle = '#10161f';
    ctx.beginPath(); ctx.rect(0, 0, w, h); inner(); ctx.fill('evenodd');
    ctx.strokeStyle = '#2b3a4c'; ctx.lineWidth = 3; ctx.beginPath(); inner(); ctx.stroke();
    ctx.strokeStyle = 'rgba(143,230,255,0.35)'; ctx.lineWidth = 1; ctx.beginPath(); inner(); ctx.stroke();
    /* Screws, one to a corner. */
    [[12, 12], [w - 12, 12], [12, h - 12], [w - 12, h - 12]].forEach(function (p) {
      ctx.fillStyle = '#26323f'; ctx.beginPath(); ctx.arc(p[0], p[1], 4, 0, 6.29); ctx.fill();
      ctx.strokeStyle = '#0a0e14'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(p[0] - 3, p[1] - 1.5); ctx.lineTo(p[0] + 3, p[1] + 1.5); ctx.stroke();
    });
  }

  /* Which way is the barrel pointing: her outline from above, bow up, and
   * a needle; beside it the elevation, the same way. */
  function dials(ctx, x, y, r, m) {
    ctx.strokeStyle = 'rgba(143,230,255,0.4)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 6.29); ctx.stroke();
    for (var i = 0; i < 12; i++) {
      var a = i * Math.PI / 6, k = i % 3 ? 4 : 8;
      ctx.beginPath(); ctx.moveTo(x + Math.sin(a) * r, y - Math.cos(a) * r); ctx.lineTo(x + Math.sin(a) * (r - k), y - Math.cos(a) * (r - k)); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(143,169,196,0.45)';
    ctx.beginPath(); ctx.moveTo(x, y - r * 0.46); ctx.lineTo(x + r * 0.16, y - r * 0.12); ctx.lineTo(x + r * 0.2, y + r * 0.36);
    ctx.lineTo(x - r * 0.2, y + r * 0.36); ctx.lineTo(x - r * 0.16, y - r * 0.12); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = PALE; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.sin(m.yaw) * (r - 9), y - Math.cos(m.yaw) * (r - 9)); ctx.stroke();
    arrow(ctx, x + Math.sin(m.yaw) * (r - 5), y - Math.cos(m.yaw) * (r - 5), m.yaw - Math.PI / 2, 6, PALE);
    var ex = x + r + 22;
    ctx.strokeStyle = 'rgba(143,230,255,0.4)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(ex, y, r, -Math.PI / 2, Math.PI / 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(ex, y); ctx.lineTo(ex + r, y); ctx.stroke();
    ctx.strokeStyle = PALE; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(ex, y); ctx.lineTo(ex + Math.cos(m.pitch) * (r - 9), y - Math.sin(m.pitch) * (r - 9)); ctx.stroke();
    arrow(ctx, ex + Math.cos(m.pitch) * (r - 5), y - Math.sin(m.pitch) * (r - 5), -m.pitch, 6, PALE);
  }

  /* THE SIGHT. `o`: { m, cam, w, h (above the icon bar), ship, name, list
   * (contacts), gun {range, cone, charge 0..1}, heat 0..1, shield, hull
   * 0..1 (shield null if none), last {t, what, hit}, t, helm, crew, fmt,
   * info(contact) -> lines, message }. */
  function drawSight(ctx, o) {
    var m = o.m, cam = o.cam, w = o.w, h = o.h, foot = Math.min(136, Math.round(h * 0.24));
    var x0 = 18, y0 = 34, x1 = w - 18, y1 = h - foot;
    ctx.save();
    var cx = cam.cx, cy = cam.cy;
    /* ---- on the glass ---- */
    ctx.beginPath(); ctx.rect(x0, y0, x1 - x0, y1 - y0); ctx.save(); ctx.clip();
    var cone = Math.max(14, Math.tan(o.gun.cone) * cam.flen), ring = Math.max(cone + 40, Math.min(w, y1 - y0) * 0.34);
    var on = null, off = [], said = [];
    o.list.forEach(function (c) {
      var rel = V.sub(c.pos, cam.eye), z = V.dot(rel, cam.f), x = V.dot(rel, cam.r), y = V.dot(rel, cam.u);
      var p = z > 0 ? { x: cx + x / z * cam.flen, y: cy - y / z * cam.flen } : null;
      c.px = p; c.ang = Math.atan2(-y, x);
      var r = p ? Math.hypot(p.x - cx, p.y - cy) : Infinity;
      if (r <= cone + 6 && !on) on = c;
      var seen = p && p.x > x0 + 8 && p.x < x1 - 8 && p.y > y0 + 8 && p.y < y1 - 8;
      if (!seen) { if (c.hostile) off.push(c); return; }
      var col = c.hostile ? AMBER : 'rgba(190,215,240,0.75)', s = c.kind === 'seeker' ? 9 : 11;
      ctx.strokeStyle = col; ctx.lineWidth = c.hostile ? 2 : 1;
      ctx.beginPath();
      if (c.hostile) { ctx.moveTo(p.x, p.y - s - 3); ctx.lineTo(p.x + s + 3, p.y); ctx.lineTo(p.x, p.y + s + 3); ctx.lineTo(p.x - s - 3, p.y); ctx.closePath(); }
      else {
        [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (q) {
          ctx.moveTo(p.x + q[0] * s, p.y + q[1] * (s - 5)); ctx.lineTo(p.x + q[0] * s, p.y + q[1] * s); ctx.lineTo(p.x + q[0] * (s - 5), p.y + q[1] * s);
        });
      }
      ctx.stroke();
      if (c.hostile || r < ring) {
        ctx.font = '11px ' + MONO; ctx.textAlign = 'left'; ctx.fillStyle = col;
        /* One under another, never over: a seeker leaves along the line
         * to the ship that fired it, so their names land together. */
        var txt = (c.kind === 'seeker' ? 'SEEKER' : c.name) + '  ' + o.fmt(c.d), lx = p.x + s + 9, ly0 = p.y - 4, tw = ctx.measureText(txt).width;
        for (var g = 0; g < 8 && said.some(function (q) { return lx < q[1] && lx + tw > q[0] && Math.abs(ly0 - q[2]) < 13; }); g++) ly0 += 13;
        said.push([lx, lx + tw, ly0]);
        ctx.fillText(txt, lx, ly0);
      }
    });
    /* The reticle: the ring is the gun's own cone, so what is inside it is
     * what a shot will hit. Green when something in it is in range. */
    var live = on && on.d <= o.gun.range, col = live ? GREEN : CYAN;
    ctx.strokeStyle = col; ctx.lineWidth = live ? 2 : 1.3;
    ctx.beginPath(); ctx.arc(cx, cy, cone, 0, 6.29); ctx.stroke();
    ctx.beginPath();
    [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (q) { ctx.moveTo(cx + q[0] * (cone + 5), cy + q[1] * (cone + 5)); ctx.lineTo(cx + q[0] * (cone + 20), cy + q[1] * (cone + 20)); });
    ctx.stroke();
    ctx.fillStyle = col; ctx.fillRect(cx - 1, cy - 1, 2, 2);
    /* Coming round: where you asked for, while the barrel is not there yet. */
    var ly = wrap(m.wantYaw - m.yaw), lp = m.wantPitch - m.pitch;
    if (Math.hypot(ly, lp) > 0.03) arrow(ctx, cx + Math.cos(Math.atan2(-lp, ly)) * (cone + 30), cy + Math.sin(Math.atan2(-lp, ly)) * (cone + 30), Math.atan2(-lp, ly), 8, 'rgba(143,230,255,0.8)');
    /* Which way to turn for whatever is after her and not in the glass. */
    var groups = [];
    off.forEach(function (c) {
      var g = groups.filter(function (q) { return Math.abs(wrap(q.c.ang - c.ang)) < 0.35 && q.c.kind === c.kind; })[0];
      if (g) g.n++; else groups.push({ c: c, n: 1 });
    });
    /* A seeker and the ship behind it are one direction: the seeker says it. */
    groups = groups.filter(function (g) { return g.c.kind === 'seeker' || !groups.some(function (q) { return q.c.kind === 'seeker' && Math.abs(wrap(q.c.ang - g.c.ang)) < 0.35; }); });
    groups.slice(0, 6).forEach(function (g) {
      var c = g.c, ca = Math.cos(c.ang), sa = Math.sin(c.ang);
      var blink = c.kind !== 'seeker' || (o.now % 0.4) < 0.26;
      if (blink) arrow(ctx, cx + ca * ring, cy + sa * ring, c.ang, c.kind === 'seeker' ? 15 : 12, AMBER);
      ctx.font = 'bold 11px ' + MONO; ctx.fillStyle = AMBER; ctx.textAlign = 'center';
      var lab = (c.kind === 'seeker' ? 'SEEKER ' : '') + o.fmt(c.d) + (g.n > 1 ? '  ×' + g.n : ''), half = ctx.measureText(lab).width / 2;
      ctx.fillText(lab, cx + ca * (ring - 26 - half * Math.abs(ca)), cy + sa * (ring - 30) + 4);
    });
    if (o.last && o.t - o.last.t < 1.2 && o.t >= o.last.t) {
      ctx.font = 'bold 13px ' + MONO; ctx.textAlign = 'center'; ctx.fillStyle = o.last.hit ? GREEN : DIM;
      ctx.fillText(o.last.what, cx, cy + cone + 40);
    }
    if (ZOOMS[m.zoom] > 1) { ctx.font = 'bold 12px ' + MONO; ctx.textAlign = 'left'; ctx.fillStyle = CYAN; ctx.fillText('×' + ZOOMS[m.zoom], cx + cone * 0.75 + 8, cy + cone * 0.75 + 12); }
    ctx.restore();

    /* ---- the plate, and what is on it ---- */
    bezel(ctx, x0, y0, x1, y1, w, h);
    ctx.font = 'bold 13px ' + MONO; ctx.textAlign = 'left'; ctx.fillStyle = PALE;
    ctx.fillText('GUNNERY  ·  TURRET', 34, 22);
    ctx.textAlign = 'right'; ctx.font = '12px ' + MONO; ctx.fillStyle = DIM;
    var sight = m.belly ? 'BELLY SIGHT' : 'SPINE SIGHT';
    ctx.fillText(sight, w - 34, 22);
    arrow(ctx, w - 34 - ctx.measureText(sight).width - 14, 18, m.belly ? Math.PI / 2 : -Math.PI / 2, 6, DIM);
    ctx.textAlign = 'center';
    ctx.fillText(o.clip(o.name, 40), w / 2, 22);

    var top = y1 + 14, r = Math.min(40, (foot - 44) / 2);
    dials(ctx, 34 + r, top + r + 6, r, m);

    /* The middle: what is in the ring. */
    var narrow = w < 900, tx = 34 + r * 4 + 44, bw = narrow ? 120 : 170, bx = w - 34 - bw * 2 - 24;
    ctx.textAlign = 'left';
    ctx.font = 'bold 13px ' + MONO;
    var room = Math.max(8, Math.floor((bx - 20 - tx) / 7.8));
    if (on) {
      ctx.fillStyle = on.hostile ? AMBER : INK;
      ctx.fillText(o.clip(on.kind === 'seeker' ? 'SEEKER, COMING FOR YOU' : on.name, room), tx, top + 14);
      ctx.font = '12px ' + MONO; ctx.fillStyle = live ? GREEN : DIM;
      ctx.fillText(o.clip(o.fmt(on.d) + (live ? '  in range' : '  out of range, the mount reaches ' + o.gun.range + ' km'), room), tx, top + 33);
      ctx.fillStyle = DIM;
      (o.info ? o.info(on) : []).slice(0, 2).forEach(function (l, i) { ctx.fillText(o.clip(l, room), tx, top + 51 + i * 17); });
    } else {
      var hs = o.list.filter(function (c) { return c.hostile; });
      ctx.fillStyle = hs.length ? AMBER : INK;
      var sk = hs.filter(function (c) { return c.kind === 'seeker'; }).length, sh2 = hs.length - sk;
      ctx.fillText(o.clip(hs.length ? (sh2 ? sh2 + (sh2 === 1 ? ' HOSTILE' : ' HOSTILES') : '') + (sk && sh2 ? ', ' : '') + (sk ? sk + (sk === 1 ? ' SEEKER' : ' SEEKERS') : '') + '  ·  NEAREST ' + o.fmt(hs[0].d) : 'NOTHING IN THE SIGHTS', room), tx, top + 14);
      ctx.font = '12px ' + MONO; ctx.fillStyle = DIM;
      ctx.fillText(o.clip(o.helm, room), tx, top + 33);
      ctx.fillText(o.clip(o.crew, room), tx, top + 50);
    }
    /* The right: the gun's charge, her heat, and what she has left. */
    var ready = o.gun.charge >= 1;
    bar(ctx, bx, top + 14, bw, 9, o.gun.charge, ready ? GREEN : CYAN, 'CHARGE', ready ? 'READY' : '');
    bar(ctx, bx, top + 48, bw, 9, o.heat, o.heat > 0.7 ? AMBER : CYAN, 'HEAT', Math.round(o.heat * 100) + '%');
    bar(ctx, bx + bw + 24, top + 14, bw, 9, o.shield === null ? 0 : o.shield, CYAN, 'SHIELD', o.shield === null ? 'none' : Math.round(o.shield * 100) + '%');
    bar(ctx, bx + bw + 24, top + 48, bw, 9, o.hull, o.hull < 0.4 ? AMBER : GREEN, 'HULL', Math.round(o.hull * 100) + '%');
    ctx.font = '11px ' + MONO; ctx.fillStyle = DIM; ctx.textAlign = 'center';
    ctx.fillText((narrow ? 'mouse aim  ·  click fire  ·  Z magnify  ·  E stand up'
                         : 'mouse or arrows aim   ·   click or Space fire   ·   right click or Z magnify   ·   E or Esc stand up') +
                 (o.tab ? '   ·   Tab ' + o.tab : ''), w / 2, h - 10);
    if (o.message) {
      ctx.font = 'bold 13px ' + MONO;
      var mw = Math.min(w - 80, ctx.measureText(o.message).width);
      ctx.fillStyle = 'rgba(6,14,22,0.85)'; ctx.fillRect(w / 2 - mw / 2 - 12, y1 - 40, mw + 24, 26);
      ctx.fillStyle = INK; ctx.fillText(o.message, w / 2, y1 - 22);
    }
    ctx.restore();
  }

  /* THE BOARD: the same console with the sight dark, over the room. `o`:
   * { w, h, panel, head, why, guns: [{name, group, k, note}], racks: [..],
   * lines: [..], clip }. */
  function wrapText(ctx, s, width) {
    var out = [], cur = '';
    String(s).split(' ').forEach(function (word) {
      var n = cur ? cur + ' ' + word : word;
      if (cur && ctx.measureText(n).width > width) { out.push(cur); cur = word; } else cur = n;
    });
    if (cur) out.push(cur);
    return out;
  }
  function drawBoard(ctx, o) {
    var pw = Math.min(640, o.w - 32);
    ctx.save();
    ctx.font = '12px ' + MONO;
    var why = wrapText(ctx, o.why, pw - 72), lines = [];
    o.lines.forEach(function (l) { lines = lines.concat(wrapText(ctx, l, pw - 40)); });
    var ph = 74 + 34 + why.length * 17 + 26 + Math.max(1, o.guns.length) * 26 + 18 + lines.length * 17 + 34;
    var px = Math.round((o.w - pw) / 2), py = Math.max(16, Math.round((o.h - ph) / 2)), x = px + 20, y = py + 30;
    o.panel(ctx, px, py, pw, ph, true);
    ctx.textAlign = 'left'; ctx.font = 'bold 15px ' + MONO; ctx.fillStyle = PALE; ctx.fillText('GUNNERY', x, y);
    ctx.textAlign = 'right'; ctx.font = 'bold 12px ' + MONO; ctx.fillStyle = '#9fb6d4'; ctx.fillText(o.clip(o.name, 34), px + pw - 20, y);
    /* The dark screen, and why it is dark. */
    var sh = 34 + why.length * 17 + 12, sy = y + 16;
    ctx.fillStyle = '#02060a'; ctx.fillRect(x, sy, pw - 40, sh);
    ctx.strokeStyle = 'rgba(143,230,255,0.25)'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, sy + 0.5, pw - 41, sh - 1);
    ctx.textAlign = 'left'; ctx.font = 'bold 13px ' + MONO; ctx.fillStyle = AMBER; ctx.fillText(o.head, x + 16, sy + 24);
    ctx.font = '12px ' + MONO; ctx.fillStyle = INK;
    why.forEach(function (l, i) { ctx.fillText(l, x + 16, sy + 44 + i * 17); });
    y = sy + sh + 26;
    ctx.font = 'bold 11px ' + MONO; ctx.fillStyle = '#9fb6d4'; ctx.fillText('FORWARD GUNS', x, y - 6);
    if (!o.guns.length) { ctx.font = '12px ' + MONO; ctx.fillStyle = DIM; ctx.fillText('None fitted', x, y + 14); y += 26; }
    o.guns.forEach(function (g) {
      ctx.font = '12px ' + MONO; ctx.fillStyle = INK; ctx.fillText(o.clip(g.name, 34), x, y + 14);
      ctx.fillStyle = DIM; ctx.fillText('GROUP ' + g.group, x + pw - 40 - 190, y + 14);
      ctx.fillStyle = 'rgba(130,170,220,0.14)'; ctx.fillRect(x + pw - 40 - 110, y + 6, 110, 8);
      ctx.fillStyle = g.k >= 1 ? GREEN : CYAN; ctx.fillRect(x + pw - 40 - 110, y + 6, 110 * clamp(g.k, 0, 1), 8);
      y += 26;
    });
    y += 12; ctx.font = '12px ' + MONO; ctx.fillStyle = INK;
    lines.forEach(function (l) { ctx.fillText(l, x, y); y += 17; });
    ctx.font = '11px ' + MONO; ctx.fillStyle = '#7e93b3'; ctx.fillText('E or Esc stand up' + (o.tab ? '   ·   Tab ' + o.tab : ''), x, py + ph - 14);
    ctx.restore();
  }

  global.CrewStation = {
    PITCH_MAX: PITCH_MAX, DOWN_AT: DOWN_AT, UP_AT: UP_AT, ZOOMS: ZOOMS, CONTACT_KM: CONTACT_KM,
    mountOf: mountOf, begin: begin, look: look, step: step, axes: axes, view: view,
    refusal: refusal, contacts: contacts, drawSight: drawSight, drawBoard: drawBoard
  };
})(typeof window !== 'undefined' ? window : globalThis);
