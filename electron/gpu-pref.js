/* gpu-pref.js - which graphics card Windows is told to give the game
 * (2026-12-26).
 *
 * Astra asked for a graphics setting in the launcher that forces the fast
 * card over the one built into the processor. The switches in main.js only
 * ask, and Windows has the last word. This is that last word: one value per
 * program under the player's own registry key, the same one Settings >
 * System > Display > Graphics writes. No administrator is needed.
 *
 * WHAT IT MAY TOUCH: the one value named after the program that is running
 * (its own .exe), and only when somebody presses the button for it. Windows
 * keeps other words in the same value (";"-separated, such as
 * SwapEffectUpgradeEnable), so those are carried across, and "let Windows
 * choose" takes only our word out.
 *
 * reg.exe is run by its full path with its arguments in a list, never as a
 * line for a shell, so nothing in a folder's name can be read as a command.
 * The choice is not kept anywhere else: what the launcher shows is what
 * Windows has. It counts from the next start, because the graphics process
 * is already on a card by the time anyone can press anything.
 */
'use strict';
const path = require('node:path');

const KEY = 'HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences';
const WORD = { auto: null, saver: 'GpuPreference=1', fast: 'GpuPreference=2' };

/* 'fast', 'saver' or 'auto' out of the value Windows holds. */
function choiceIn(value) {
  const m = /(?:^|;)\s*GpuPreference\s*=\s*(\d+)/i.exec(value || '');
  return m && m[1] === '2' ? 'fast' : m && m[1] === '1' ? 'saver' : 'auto';
}
/* The value to write for a choice, keeping whatever else is in it. '' means
 * nothing is left, and the value goes. */
function valueFor(choice, old) {
  const rest = String(old || '').split(';').map(s => s.trim()).filter(s => s && !/^GpuPreference\s*=/i.test(s));
  if (WORD[choice]) rest.push(WORD[choice]);
  return rest.length ? rest.join(';') + ';' : '';
}
/* `reg query` prints the name, REG_SZ, the value. */
function valueOf(printed) {
  const m = /\sREG_SZ[ \t]+([^\r\n]*)/.exec(printed || '');
  return m ? m[1].trim() : '';
}

function regExe() { return path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe'); }
function reg(args) {
  return new Promise((resolve, reject) => {
    require('node:child_process').execFile(regExe(), args, { windowsHide: true, timeout: 5000 }, (err, out) => {
      if (!err) resolve({ code: 0, out: String(out) });
      /* reg.exe answers 1 for "there is no such value", which is an answer.
       * Not starting at all, or being stopped, is not. */
      else if (err.code === 1) resolve({ code: 1, out: '' });
      else reject(err);
    });
  });
}

async function read(exe) {
  const r = await reg(['query', KEY, '/v', exe]);
  return r.code ? '' : valueOf(r.out);
}
async function get(exe) { return choiceIn(await read(exe)); }

/* Writes it, then reads it back: what is returned is what Windows has. */
async function set(exe, choice) {
  if (!Object.prototype.hasOwnProperty.call(WORD, choice)) throw new Error('there is no graphics choice called "' + choice + '"');
  const old = await read(exe), want = valueFor(choice, old);
  if (want === old) return choice;
  if (want) await reg(['add', KEY, '/v', exe, '/t', 'REG_SZ', '/d', want, '/f']);
  else await reg(['delete', KEY, '/v', exe, '/f']);
  const now = await get(exe);
  if (now !== choice) throw new Error('Windows did not keep the setting');
  return now;
}

module.exports = { KEY, choiceIn, valueFor, valueOf, get, set };
