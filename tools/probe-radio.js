/* probe-radio.js — for tools/electron-probe.cjs: the FTL radio's room on
 * every hull (2026-12-19).
 *
 * Astra: "make sure it is a reachable room on all models and that the
 * console opens its own window which you can't really easily get to from
 * the F 1-F12 menus." The suite holds that the room is there, inside the
 * hull and reached on foot (test/shipdeck.test.js), and that E opens its
 * window (test/radioroom.test.js). The suite is blind to what it LOOKS
 * like, and this is the looking: for each of the 23 hulls, four pictures.
 *
 *   radio-<id>-1-door     from the passage (the lift lobby on a lift hull)
 *   radio-<id>-2-in       in the doorway, looking in
 *   radio-<id>-3-console  at the set
 *   radio-<id>-4-window   the same, with the window E opens
 *   radio-<id>-4b-call    a relay called, a line typed and Enter pressed:
 *                         the read-as under it (2026-12-21, when the full
 *                         radio - mail, calls, the reader - came in under
 *                         this probe; the window was empty until then)
 *   radio-<id>-5-back     from the set, looking back at the door
 *
 * and one more on the four hulls where something else gave way for it:
 *
 *   radio-capital-6-glass, radio-carrier-6-glass
 *       the bridge's aft bulkhead: its port pane was left out because the
 *       radio room stands behind it. No glass may look at the room's wall.
 *   radio-sump-6-hold, radio-heavytug-6-hold
 *       the hold, whose deckhead came down from 2.9 m to 2.7 m when the
 *       passage grew to make a wall for the door.
 *
 *     node tools/electron-probe.cjs tools/probe-radio.js "Claude outputs\radio"
 *
 * The hull is swapped in under you, not bought: this probe walks her, it
 * does not fly her. HER NUMBERS ARE SWAPPED WITH HER (dryMass most of all,
 * as probe-cockpits.js does). The first run of this probe changed only
 * hullId, and the interior is sized from dryMass (render.js: the Talon's
 * 42 t is the pivot), so twenty-two hulls were photographed with a
 * Talon-sized cockpit in them: the Sump and the Heavy Tug came out with no
 * hold at all, which no real one of them has. Set window.__radioOnly to
 * one hull id, or a list, to photograph fewer.
 */
const G = window.Game, Combat = window.Combat, SD = window.ShipDeck;
const Radio = window.Radio;
G.title = null; G.tutorial = null; G.menu = null;
G.ship.credits = 1000000;                      // a relay call is paid for when it connects
const notes = [];
async function standUp() {
  G.walk = null;
  G.radio = null;
  G.panel = 0; G.viewMode = 'cockpit';
  G.look.yaw = 0; G.look.pitch = 0;
  await wait(1200);
  await key('o');
  await wait(1000);
  return !!G.walk;
}
async function at(x, z, yaw, pitch, name) {
  G.walk.x = x; G.walk.z = z; G.walk.yaw = yaw; G.walk.pitch = pitch;
  await wait(1400);
  if (name) await shot(name);
  const w = G.walk;
  if (name) notes.push(name + ' near=' + (w.near ? w.near.kind + ' "' + w.near.label + '"' : '-') +
                       ' at ' + w.x.toFixed(2) + ',' + w.z.toFixed(2));
}

const only = window.__radioOnly ? [].concat(window.__radioOnly) : null;
const want = Object.keys(Combat.HULLS).filter(id => !only || only.indexOf(id) >= 0);
const done = [];
for (const id of want) {
  const h = Combat.HULLS[id];
  G.ship.hullId = id; G.ship.bornId = 'probe-radio|' + id;
  ['dryMass', 'thrustKN', 'thrusterCap', 'fuelCap', 'cargoCap', 'hullMax'].forEach(k => { if (h[k] !== undefined) G.ship[k] = h[k]; });
  if (!(await standUp())) { notes.push(id + ': O did not stand you up'); continue; }
  /* The deck you stand up on. On a lift hull that is the bridge deck, and
   * the radio room is on it; on every other hull it is the only deck with
   * people on it. If her radio is not on this deck the note says so, and
   * that is a finding. */
  const p = G.walk.plan;
  const r = p.rooms.find(q => q.kind === 'radio'), con = p.items.find(i => i.kind === 'radio');
  const d = SD.doorById(p, 'radio');
  if (!r || !con || !d) { notes.push(id + ': NO RADIO ROOM on the deck you stand up on'); continue; }
  const s = r.side;                                  // +1 starboard, -1 port
  const tag = 'radio-' + id + '-';
  /* Across the passage from the door and a little forward of it, turned
   * to look at it. */
  await at(-s * 0.3, d.zc + 0.9, s * (Math.PI / 2 + 0.6), -0.05, tag + '1-door');
  /* In the doorway. The room runs aft from its door. */
  await at(s * (Math.abs(d.wall[0] + d.wall[1]) / 2), d.zc, s * (Math.PI / 2 + 0.55), -0.1, tag + '2-in');
  /* At the set. */
  await at(con.x, con.counter[3] + 0.5, Math.PI, -0.25, tag + '3-console');
  await key('e');
  await wait(700);
  notes.push(id + ': window ' + (G.radio ? 'open, tab ' + G.radio.tab : 'DID NOT OPEN'));
  await shot(tag + '4-window');
  /* The call list is never empty now (the relays), so a call is made:
   * Tab, the first relay that is ready, a line, Enter to read it back. */
  if (G.radio) {
    await key('Tab');
    const rows = Radio.view(G).calls.rows, ri = rows.findIndex(q => q.kind === 'relay' && q.ready);
    if (ri < 0) notes.push(id + ': no relay ready: ' + rows.map(q => q.name + ' ' + (q.why || '')).join(' | '));
    else {
      for (let k = 0; k < ri; k++) await key('ArrowDown');
      await key('Enter');
      for (const ch of 'Any news from the core?') await key(ch);
      await key('Enter');
      await wait(400);
      const cv = Radio.view(G).call;
      notes.push(id + ': call ' + (G.radio && G.radio.mode) + ' input "' + (cv && cv.input) + '" read as ' + (cv && cv.readAs));
    }
    await shot(tag + '4b-call');
  }
  /* Esc backs out one step at a time (the read-back, the line, the call,
   * the set): four from a call, one from the list. Never past it into the
   * menu - that is a finding. */
  for (let k = 0; k < 6 && G.radio; k++) { await key('Escape'); await wait(150); }
  await wait(400);
  if (G.radio || G.menu) notes.push(id + ': Esc left radio=' + !!G.radio + ' menu=' + !!G.menu);
  G.radio = null; G.menu = null;
  /* From the set, back at the door: the forward wall and the way out. */
  await at(con.x, con.counter[3] + 0.4, s * -0.35, -0.05, tag + '5-back');

  if (id === 'capital' || id === 'carrier') {
    /* On the bridge, forward of the aft bulkhead, looking aft and to port
     * at where the pane was. */
    const br = p.rooms.find(q => q.kind === 'bridgedeck');
    if (br) await at(0.2, br.z0 + 2.6, Math.PI + 0.45, 0.0, tag + '6-glass');
    else notes.push(id + ': no bridge deck room to look aft from');
    /* The lift lobby from its starboard wall, looking to port at the
     * room's door (2026-12-21): the 1-door shot is close and angled, and
     * this is the one that shows the whole port wall - the door in it, its
     * frame, and nothing of the room or of space round its edges. */
    const lob = p.rooms.find(q => q.kind === 'lobby');
    if (lob) await at(-s * ((lob.x1 - lob.x0) / 2 - 0.25), d.zc, s * Math.PI / 2, -0.05, tag + '7-lobby');
    else notes.push(id + ': no lobby to look to port from');
  }
  if (id === 'sump' || id === 'heavytug') {
    const hold = p.rooms.find(q => q.kind === 'cargo');
    if (hold) {
      await at((hold.x0 + hold.x1) / 2, hold.z1 - 0.7, Math.PI, 0.1, tag + '6-hold');
      notes.push(id + ': hold ' + (hold.y1 - hold.y0).toFixed(2) + ' m high');
    } else notes.push(id + ': NO HOLD among ' + p.rooms.map(q => q.kind).join(','));
  }
  const lost = (p.ship || p).fitted;
  if (lost && (lost.omitted.length || lost.misfit.length)) notes.push(id + ': FITTER LOST ' + lost.omitted.concat(lost.misfit).join('+'));
  notes.push(id + ': room ' + (r.x1 - r.x0).toFixed(2) + ' x ' + (r.z1 - r.z0).toFixed(2) + ' m, ' +
             (s > 0 ? 'starboard' : 'port') + ' off the ' + d.a + ', deck ' + (r.deck || 'main'));
  done.push(id);
}
return 'did ' + done.length + ' of ' + want.length + ': ' + done.join(', ') +
       ' / adapter ' + ((window.GLWorld && window.GLWorld.adapter) || '?') + '\n' + notes.join('\n');
