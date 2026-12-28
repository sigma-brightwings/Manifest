/* gpu-check.js - did Windows give the game the fast graphics card?
 * (2026-12-24)
 *
 * Astra, 2026-12-22: "for the game launcher, can we force the RX 540 to be
 * used?" Not from in here. main.js passes force_high_performance_gpu and
 * gl.js asks for a high-performance context, and both are requests: Windows
 * has the last word, by its own per-program setting. What the shell can do
 * is look at which chip it got and, when that is the wrong one, say so and
 * open the page where it is put right. Until now only tools/crawler-play.cjs
 * looked, in a terminal behind a full-screen game.
 *
 * WRONG MEANS THERE IS A BETTER ONE. The old Latitude 5420 has an Intel
 * chip and nothing else, and is the floor-spec machine: telling it that it
 * is on the wrong card would be false, and on every launch. So being on an
 * integrated chip is not enough; Chromium's own list of the machine's cards
 * (app.getGPUInfo) must hold a separate one. No list, no accusation.
 *
 * Pure, so test/gpucheck.test.js checks it without Electron. main.js does
 * the asking and the showing.
 */
'use strict';

const INTEL = 0x8086, AMD = 0x1002, NVIDIA = 0x10de;

/* The page's own answer, which is the one that matters. In the game it is
 * the string gl.js recorded from the context it draws with. The launcher
 * has no world to draw, so it makes a context, asks the same way the game
 * does, and gives it back. Runs in the page; gives a string or null. */
const PAGE_PROBE = `(function () {
  try {
    if (window.GLWorld && window.GLWorld.adapter) return window.GLWorld.adapter;
    var c = document.createElement('canvas'), want = { powerPreference: 'high-performance' };
    var gl = c.getContext('webgl2', want) || c.getContext('webgl', want);
    if (!gl) return null;
    var ext = gl.getExtension('WEBGL_debug_renderer_info');
    var name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : null;
    var lose = gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
    return name;
  } catch (e) { return null; }
})()`;

/* "ANGLE (AMD, Radeon RX 540 Series (0x0000699F) Direct3D11 vs_5_0 ps_5_0,
 * D3D11)" is the driver's way of saying "Radeon RX 540 Series". */
function plainName(renderer) {
  const m = /^ANGLE \([^,]+, (.+?) (?:\(0x[0-9a-f]+\) )?(?:Direct3D|OpenGL|Vulkan)/i.exec(renderer);
  /* Linux's drivers add their own name and the chip's: "Mesa Intel(R) UHD
   * Graphics 620 (KBL GT2)", "AMD Radeon RX 540 Series (polaris12, LLVM 17.0.6, DRM 3.57, 6.8.0)". */
  return (m ? m[1].replace(/,$/, '') : renderer).replace(/^Mesa (?:DRI )?/, '').replace(/ \((?:[^()]*(?:LLVM|DRM)[^()]*|[A-Z]{2,4} GT[^()]*)\)$/, '');
}

/* AMD's integrated chips are "Radeon(TM) Graphics", "Vega 8 Graphics" or a
 * three-figure M ("780M"); its separate cards carry a model of their own. */
const INTEGRATED = /intel|radeon(\(tm\))? graphics|vega \d+ graphics|radeon(\(tm\))? \d{3}m\b/i;
const SOFTWARE = /swiftshader|llvmpipe|basic render|software/i;

/* renderer: PAGE_PROBE's answer. devices: gpuDevice from app.getGPUInfo,
 * [{ vendorId, deviceId }], or nothing. */
function judge(renderer, devices) {
  const has = (v) => (devices || []).some(d => d && d.vendorId === v);
  if (!renderer) return { kind: 'unknown', name: null, better: null, wrong: false };
  const name = plainName(renderer);
  if (SOFTWARE.test(renderer)) {
    /* With no real chip in the list (a virtual machine) there is nothing
     * anyone could do about it. */
    return { kind: 'software', name, better: null, wrong: has(INTEL) || has(AMD) || has(NVIDIA) };
  }
  if (!INTEGRATED.test(renderer)) return { kind: 'card', name, better: null, wrong: false };
  /* An AMD entry beside an AMD integrated chip may only be that chip. */
  const better = has(NVIDIA) ? 'NVIDIA card' : has(AMD) && /intel/i.test(renderer) ? 'AMD Radeon card' : null;
  return { kind: 'integrated', name, better, wrong: !!better };
}

/* One line, for the launcher's page. */
function line(j) {
  if (j.kind === 'unknown') return 'The graphics chip could not be read.';
  if (j.kind === 'software') return 'Drawing without a graphics card' + (j.wrong ? '. It should be using the one in this computer.' : '.');
  return 'Drawing on ' + j.name + (j.wrong ? '. It should be on your ' + j.better + '.' : '.');
}

/* The warning box. program is the .exe to look for in Windows' list, which
 * is electron.exe when the game is run from the source. */
function notice(j, program) {
  if (j.kind === 'software') return {
    message: 'Manifest is drawing without a graphics card.',
    detail: 'It will be very slow. This usually means the graphics driver is missing or has crashed. ' +
            'Restarting the computer or reinstalling the driver usually fixes it.'
  };
  return {
    message: 'Manifest is not using your ' + j.better + '.',
    detail: 'It is drawing on ' + j.name + ', so it will run slower than it should. ' +
            'Windows decides which card a program gets. The first button below sets that for Manifest ' +
            'and nothing else, and starts it again.\n\n' +
            'To do it by hand: Settings > System > Display > Graphics, find or add\n    ' + program + '\n' +
            'and choose High performance.'
  };
}

/* How many separate chips there are to choose between. Microsoft's software
 * driver is in Chromium's list and is not one. */
function chips(devices) {
  return (devices || []).filter(d => d && (d.vendorId === INTEL || d.vendorId === AMD || d.vendorId === NVIDIA)).length;
}

/* Settings > System > Display > Graphics. */
const SETTINGS_URL = 'ms-settings:display-advancedgraphics';

module.exports = { PAGE_PROBE, SETTINGS_URL, judge, line, notice, chips };
