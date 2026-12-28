/* gpu-linux.js - which graphics card, on Linux (2026-12-27).
 *
 * Windows keeps a setting per program (gpu-pref.js). Linux has none: with
 * the open drivers (Mesa: Intel and AMD) a program draws on the other card
 * when it is STARTED with DRI_PRIME=1 in its environment. By the time any of
 * our code runs, Chromium has already forked the process that will draw, so
 * setting the variable here is too late for this run. So the choice is kept
 * with the launcher's others (prefs.js, `gpu`), and when a start does not
 * already have it, main.js starts the game once more with it.
 *
 * ONCE: the second start carries MARK, and a marked start never starts
 * another. A DRI_PRIME the player set themselves is left alone unless a
 * choice was made in the launcher.
 *
 * NVIDIA's own driver takes different variables, which stop a computer
 * without one from drawing at all; it is not done, and the launcher says so.
 */
'use strict';
const MARK = 'MANIFEST_CARD';
const VALUES = { fast: '1', saver: '0' };

/* launcher.json is a file anybody can edit: anything else in it is 'auto'. */
function choiceOf(v) { return Object.prototype.hasOwnProperty.call(VALUES, v) ? v : 'auto'; }

/* The environment this start should have had, or null when it is right. */
function wanted(choice, env) {
  const c = choiceOf(choice);
  if (c === 'auto' || env[MARK] === c || env.DRI_PRIME === VALUES[c]) return null;
  return { DRI_PRIME: VALUES[c], [MARK]: c };
}

/* Before starting again on a new choice: ours is taken back out, so that
 * going back to "let Linux choose" really does. */
function forget(env) {
  if (!env[MARK]) return;
  delete env[MARK]; delete env.DRI_PRIME;
}
module.exports = { MARK, choiceOf, wanted, forget };
