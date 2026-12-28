/* measure-wingfight.js - the numbers a ship fighting on your wing is
 * decided by (2026-12-28, Follow me stage 2).
 *
 * The thresholds in src/wingfight.js are measured, not chosen. Each mode
 * here prints the table one of them was read from; the table and its date
 * are also written beside the constant. Run a mode again after touching
 * what it measures.
 *
 *     node tools/measure-wingfight.js arms     the comparison: every gun
 *                                              against every attacker
 *
 * It boots the real game (test/headless-boot.js) so the guns are the real
 * equipment table and the attacker's figure is the real target panel's.
 */
'use strict';
var path = require('path');
var T = require(path.join(__dirname, '..', 'test', 'wing-helpers.js'));
var H = T.H, G = T.G;
var which = process.argv[2] || 'arms';

H.start(); G.tutorial = null;
var Combat = global.Combat, WingFight = global.WingFight;

function pad(x, n) { x = String(x); while (x.length < n) x += ' '; return x; }
function lpad(x, n) { x = String(x); while (x.length < n) x = ' ' + x; return x; }

/* ---- arms: can an armed follower be out-gunned, and by whom? -------------
 * Down the side, every gun in the catalogue, one of it fitted. Across the
 * top, each kind of ship that fires on you, twice: once with the figure
 * your target panel prints for it (Combat.npcArmament, which is what the
 * follower's rule reads) and once with the gun Combat.updateNpcFire really
 * fires. The two differ for lawful police: the panel reads NPC_GUN, the
 * fire loop POLICE_GUN. Each cell is theirs over hers and its band.
 *
 * It chooses no number (1.25 and 0.8 are the panel's own lines). It
 * answers whether using the panel's figure, as the design asks, ever
 * gives a different band from the truth. */
function firedGun(sp) {
  /* updateNpcFire's own choice, copied: it is a local of that loop and
   * not exported. If that line in combat.js changes, change this. */
  var elite = sp.kind === 'police' && sp.faction === 'outlaw';
  var cop = (sp.kind === 'police' || sp.hunter) && !sp.defending;
  var showed = sp.raider || sp.firedOnYouAt !== undefined;
  return showed ? Combat.NPC_GUN
       : (sp.kind === 'trader' || sp.defending) ? Combat.TRADER_GUN
       : Combat.carriesDriver(sp) ? Combat.NPC_DRIVER
       : elite ? Combat.SYNDICATE_GUN : cop ? Combat.POLICE_GUN : Combat.NPC_GUN;
}
function arms() {
  var attackers = [
    { label: 'pirate',   spec: { id: 'a1', kind: 'pirate', faction: 'outlaw', cls: 'pirate' } },
    { label: 'police',   spec: { id: 'a2', kind: 'police', faction: 'mirven', cls: 'police' } },
    { label: 'navy',     spec: { id: 'a3', kind: 'navy', faction: 'mirven', cls: 'navy' } },
    { label: 'enforcer', spec: { id: 'a4', kind: 'police', faction: 'outlaw', cls: 'police' } },
    { label: 'trader',   spec: { id: 'a5', kind: 'trader', cls: 'trader' } }
  ];
  attackers.forEach(function (a) {
    var arm = Combat.npcArmament(a.spec, null);
    a.panel = arm.armed ? arm.dps : 0;
    var g = firedGun(a.spec);
    a.real = g.dmg / g.cooldown;
  });
  /* The catalogue lists some guns under older names too (`pulse`,
   * `c1pulse` and `phpulse` are one item), so a gun is counted once, by
   * the id it carries. */
  var guns = [], seenGun = {};
  for (var id in Combat.EQUIPMENT) {
    var it = Combat.EQUIPMENT[id];
    if (it.kind === 'gun' && it.dmg > 0 && it.cooldown > 0 && !seenGun[it.id]) { seenGun[it.id] = true; guns.push(it); }
  }
  guns.sort(function (a, b) { return a.dmg / a.cooldown - b.dmg / b.cooldown; });

  console.log('arms: theirs over hers, one gun fitted. p = the panel\'s figure for the attacker, r = the gun really fired.');
  console.log('bands: OUT > ' + Combat.ARMS_OUTGUN + ', edge < ' + Combat.ARMS_EDGE + ', else even.  * = the two readings give different bands.\n');
  var head = pad('gun', 16) + lpad('dps', 6) + '  ';
  attackers.forEach(function (a) { head += pad(a.label + ' p ' + a.panel.toFixed(1) + ' / r ' + a.real.toFixed(1), 30); });
  console.log(head);
  function cell(theirs, hers) {
    var ratio = hers > 0 ? theirs / hers : theirs > 0 ? Infinity : 0;
    var band = Combat.armsBand(ratio);
    return { ratio: ratio, band: band, text: (ratio === Infinity ? ' inf' : ratio.toFixed(2)) + ' ' + (band === 'out-guns' ? 'OUT ' : band) };
  }
  var cells = 0, differ = 0, differList = [], out = { panel: {}, real: {} }, lowest = null;
  guns.forEach(function (g) {
    var rec = { hullId: 'talon', fit: { hardpoint0: g.id } };
    var hers = Combat.weaponDps(rec);                 // 0 for a mining laser
    var fitted = WingFight.weapons(rec).length;
    if (!g.mining && (lowest === null || g.dmg / g.cooldown < lowest.dmg / lowest.cooldown)) lowest = g;
    var row = pad(g.id, 16) + lpad((g.dmg / g.cooldown).toFixed(1), 6) + (g.mining ? ' m' : '  ');
    attackers.forEach(function (a) {
      var p = cell(a.panel, hers), r = cell(a.real, hers);
      /* The rule's own answer must be the panel column: checked, not assumed. */
      var m = WingFight.matchUp(a.spec, rec);
      if (m.band !== p.band) throw new Error('matchUp disagrees with the panel column: ' + g.id + ' v ' + a.label);
      var star = p.band !== r.band;
      if (!g.mining) {
        cells++;
        if (star) { differ++; differList.push(g.id + ' v ' + a.label + ': ' + p.text.trim() + ' (panel), ' + r.text.trim() + ' (real)'); }
        if (p.band === 'out-guns') out.panel[a.label] = (out.panel[a.label] || 0) + 1;
        if (r.band === 'out-guns') out.real[a.label] = (out.real[a.label] || 0) + 1;
      }
      row += pad(p.text + ' | ' + r.text + (star ? ' *' : ''), 30);
    });
    if (g.mining && fitted !== 0) throw new Error(g.id + ' is a mining laser and was counted as a weapon');
    console.log(row);
  });
  var weapons = guns.filter(function (g) { return !g.mining; });
  console.log('\nguns that are weapons: ' + weapons.length + ' (of ' + guns.length + '; m = mining laser, no weapon, so every armed attacker out-guns it)');
  console.log('weakest weapon: ' + lowest.id + ' ' + (lowest.dmg / lowest.cooldown).toFixed(2) + '/s; strongest: ' +
              weapons[weapons.length - 1].id + ' ' + (weapons[weapons.length - 1].dmg / weapons[weapons.length - 1].cooldown).toFixed(2) + '/s');
  console.log('highest attacker figure: panel ' + Math.max.apply(null, attackers.map(function (a) { return a.panel; })).toFixed(2) +
              '/s, really fired ' + Math.max.apply(null, attackers.map(function (a) { return a.real; })).toFixed(2) + '/s');
  attackers.forEach(function (a) {
    console.log('  ' + pad(a.label, 9) + 'out-guns ' + lpad(out.panel[a.label] || 0, 2) + ' of ' + weapons.length +
                ' weapons by the panel, ' + lpad(out.real[a.label] || 0, 2) + ' by the gun really fired');
  });
  console.log('cells (weapon x attacker): ' + cells + '; bands that differ between the two readings: ' + differ);
  differList.forEach(function (l) { console.log('  ' + l); });
  /* Two of the weakest weapon, the least a ship with two hardpoints fits. */
  var two = 2 * lowest.dmg / lowest.cooldown;
  console.log('two of the weakest weapon (' + two.toFixed(1) + '/s): ' + attackers.map(function (a) {
    return a.label + ' ' + cell(a.panel, two).text.trim() + ' | ' + cell(a.real, two).text.trim();
  }).join(',  '));
}

if (which === 'arms') arms();
else { console.log('unknown mode "' + which + '": arms'); process.exit(1); }
process.exit(0);
