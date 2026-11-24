/* probe-universe-pin.js - prove the pin can fail: nudge one planet's orbit and
 * one port's latitude in memory, and confirm compare() names exactly those. */
var F = require('./universe-fingerprint.js');
var Gen = require('../src/generate.js');
var base = F.fingerprint();
var real = Gen.generateSystem;
Gen.generateSystem = function (seed, opts) {
  var sys = real.apply(this, arguments);
  if (sys.bodies[1] && sys.bodies[1].orbit) sys.bodies[1].orbit.a *= 1.0001;
  var pad = (sys.ports || []).filter(function (p) { return typeof p.lat === 'number'; })[0];
  if (pad) pad.lat += 0.01;
  return sys;
};
var res = F.compare(base, F.fingerprint());
Gen.generateSystem = real;
console.log('moved', res.moved.length, 'removed', res.removed.length, 'added', res.added.length);
console.log(res.moved.slice(0, 4).join('\n'));
var clean = F.compare(base, F.fingerprint());
console.log('after restoring: moved', clean.moved.length);
