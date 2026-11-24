/* contact-sheet.cjs - crop the middle of a run of probe shots and lay them
 * out in a grid, so a time-lapse can be read in one image.
 *
 *     node tools/contact-sheet.cjs <dir> <prefix> <count> [crop=640] [cell=420] [cols=3]
 *
 * Reads <dir>/<prefix>0.png .. <prefix>(count-1).png, writes <dir>/<prefix>sheet.png.
 */
const sharp = require('sharp'), path = require('path');
const [dir, prefix, countS, cropS, cellS, colsS] = process.argv.slice(2);
const count = +countS, crop = +(cropS || 640), cell = +(cellS || 420), cols = +(colsS || 3);
(async () => {
  const rows = Math.ceil(count / cols), parts = [];
  for (let i = 0; i < count; i++) {
    const f = path.join(dir, prefix + i + '.png');
    const m = await sharp(f).metadata();
    const left = Math.round((m.width - crop) / 2), top = Math.round((m.height - crop) / 2) - 60;
    const buf = await sharp(f).extract({ left, top: Math.max(0, top), width: crop, height: crop }).resize(cell, cell).toBuffer();
    parts.push({ input: buf, left: (i % cols) * cell, top: Math.floor(i / cols) * cell });
  }
  await sharp({ create: { width: cols * cell, height: rows * cell, channels: 3, background: '#000' } })
    .composite(parts).png().toFile(path.join(dir, prefix + 'sheet.png'));
  console.log('wrote ' + path.join(dir, prefix + 'sheet.png'));
})();
