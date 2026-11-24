/* make-gif.cjs - an animated loop from a run of probe shots.
 *
 *     node tools/make-gif.cjs <dir> <prefix> <count> [crop=760] [size=480] [delayMs=120]
 *
 * Crops the middle of <dir>/<prefix>0.png .. and writes <dir>/<prefix>loop.gif.
 */
const sharp = require('sharp'), path = require('path');
const [dir, prefix, countS, cropS, sizeS, delayS] = process.argv.slice(2);
const count = +countS, crop = +(cropS || 760), size = +(sizeS || 480), delay = +(delayS || 120);
(async () => {
  const frames = [];
  for (let i = 0; i < count; i++) {
    const f = path.join(dir, prefix + i + '.png');
    const m = await sharp(f).metadata();
    const left = Math.round((m.width - crop) / 2), top = Math.max(0, Math.round((m.height - crop) / 2) - 70);
    frames.push(await sharp(f).extract({ left, top, width: crop, height: crop }).resize(size, size).png().toBuffer());
  }
  await sharp(frames, { join: { animated: true } })
    .gif({ delay: new Array(count).fill(delay), loop: 0, effort: 7 })
    .toFile(path.join(dir, prefix + 'loop.gif'));
  console.log('wrote ' + path.join(dir, prefix + 'loop.gif'));
})().catch(e => { console.error(e); process.exit(1); });
