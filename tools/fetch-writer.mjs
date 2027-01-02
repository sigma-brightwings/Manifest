/* fetch-writer.mjs — put the letter-writing model where the game loads it.
 *
 *     npm run models:writer                 download it (1.11 GB, once)
 *     npm run models:writer -- --from X     take it from a file you have
 *
 * For the TEST option "FTL radio replies" (src/radiowriter.js). Apart from
 * `npm run models` on purpose: that one is 24 MB and every build wants it;
 * this one is over a gigabyte and only somebody trying the test does.
 * Nothing here is shipped: package.json's build.files does not list it.
 *
 *   vendor/wllama/   llama.cpp as WebAssembly (MIT), from node_modules
 *   lang/writer/     Qwen3-1.7B, Q4_K_M, Apache 2.0, from the Hugging Face hub
 *
 * A download that stops half way is carried on, not started again.
 */
import fs from 'fs';
import path from 'path';
import { createHash } from 'crypto';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/* Keep in step with src/writermodel.js FILE. */
const NAME = 'Qwen3-1.7B-Q4_K_M.gguf';
const URL_ = 'https://huggingface.co/unsloth/Qwen3-1.7B-GGUF/resolve/main/' + NAME;
const SIZE = 1107409472;
/* The very file the test was tried and timed with. A different one of the
 * right size is most likely a harmless repack, so it is said and not refused. */
const SHA = 'b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897';

const from = process.argv.includes('--from') ? process.argv[process.argv.indexOf('--from') + 1] : null;
const dir = path.join(ROOT, 'lang/writer'), out = path.join(dir, NAME), part = out + '.part';
fs.mkdirSync(dir, { recursive: true });

const src = path.join(ROOT, 'node_modules/@wllama/wllama/esm'), vend = path.join(ROOT, 'vendor/wllama');
if (!fs.existsSync(src)) { console.error('No @wllama/wllama in node_modules. Run npm install first.'); process.exit(1); }
fs.mkdirSync(vend, { recursive: true });
fs.copyFileSync(path.join(src, 'index.min.js'), path.join(vend, 'index.min.js'));
fs.copyFileSync(path.join(src, 'wasm/wllama.wasm'), path.join(vend, 'wllama.wasm'));
console.log('vendored wllama');

const sizeOf = (f) => (fs.existsSync(f) ? fs.statSync(f).size : 0);
if (sizeOf(out) === SIZE) console.log('already there: lang/writer/' + NAME);
else {
  if (from && !/^https?:/.test(from)) fs.copyFileSync(from, part);
  else await download(from || URL_);
  if (sizeOf(part) !== SIZE) {
    console.error('Got ' + sizeOf(part) + ' bytes, wanted ' + SIZE + '. Run it again to carry on; if it says the same twice, delete ' + part);
    process.exit(1);
  }
  fs.renameSync(part, out);
}
const h = createHash('sha256');
for await (const b of fs.createReadStream(out)) h.update(b);
const sha = h.digest('hex');
console.log(sha === SHA ? 'checked: the same file the test was timed with' : 'note: not byte for byte the file the test was timed with (' + sha + ')');
console.log('Ready. In the game: Esc, Options, "FTL radio replies".');

async function download(url) {
  let have = sizeOf(part);
  if (have > SIZE) { fs.rmSync(part); have = 0; }
  if (have === SIZE) return;
  const res = await fetch(url, have ? { headers: { range: 'bytes=' + have + '-' } } : {});
  if (!res.ok) { console.error('The download was refused: ' + res.status + ' ' + url); process.exit(1); }
  if (have && res.status !== 206) have = 0;              // the server started over, so do we
  const f = fs.createWriteStream(part, { flags: have ? 'a' : 'w' });
  let shown = -1;
  for await (const b of res.body) {
    if (!f.write(b)) await new Promise((r) => f.once('drain', r));
    have += b.length;
    const pc = Math.floor(have / SIZE * 20) * 5;
    if (pc !== shown) { shown = pc; console.log(pc + '%  ' + Math.round(have / 1e6) + ' MB'); }
  }
  await new Promise((r) => f.end(r));
}
