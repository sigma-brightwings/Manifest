/* writermodel.js — loads the model that writes radio letters (2026-12-24).
 *
 * An ES module that index.html does NOT list: radiowriter.js imports it the
 * first time the option "FTL radio replies" asks for the model, and until
 * then not a byte of any of this is read. Like embedder.js it does one
 * thing, hand over a function, and like embedder.js it is OFFLINE BY
 * CONSTRUCTION: the weights come from lang/writer/ and the runtime from
 * vendor/wllama/, both staged once by `npm run models:writer`. Absent, the
 * footer of the radio says so and the game's own lines are what you read.
 *
 * WHICH MODEL. Qwen3-1.7B (Apache 2.0) at Q4_K_M, 1.11 GB. Read side by side
 * with SmolLM2 360M, Granite 4.0 350M, Qwen3 0.6B, Qwen3.5 0.8B and Qwen3.5
 * 2B on the same letters: the small ones answer in circles ("I
 * like to fly alone, but I do not like to fly alone"), and Qwen3.5's design
 * cannot keep the fixed opening of the prompt between letters, which more
 * than doubled the time of each. That was a reading, not a score.
 *
 * WHICH RUNTIME. llama.cpp built to WebAssembly (wllama, MIT), on the CPU, in
 * its own worker: the same files run in the desktop shell and a browser, the
 * page keeps no Node, and the graphics card stays the renderer's. Threads
 * need SharedArrayBuffer, which electron/main.js asks for; without it there
 * is one thread and a letter takes two to three times as long.
 */
export const FILE = 'lang/writer/Qwen3-1.7B-Q4_K_M.gguf';
const NAME = 'Qwen3 1.7B';

export async function start(W) {
  const base = new URL('../', import.meta.url);
  const at = (s) => W.stage(s);
  at('loading the model');
  const res = await fetch(new URL(FILE, base)).catch(() => null);
  if (!res || !res.ok) throw new Error('the model is not installed: npm run models:writer');
  let rt;
  try { rt = await import(new URL('vendor/wllama/index.min.js', base).href); }
  catch (e) { throw new Error('the runtime is not installed: npm run models:writer'); }
  const quiet = { debug() {}, log() {}, warn: console.warn, error: console.error };
  const w = new rt.Wllama({ default: new URL('vendor/wllama/wllama.wasm', base).href }, { suppressNativeLog: true, logger: quiet });
  /* One physical core is left for the game: the trajectory predictor is most
   * of a frame and it lives on the CPU (CLAUDE.md). The 5424 has four, so
   * three threads there. */
  const cores = navigator.hardwareConcurrency || 4;
  const t0 = performance.now();
  await w.loadModel([await res.blob()], { n_ctx: 1280, n_threads: Math.max(2, Math.min(4, Math.floor(cores / 2) - 1)), n_gpu_layers: 0 });
  /* The opening every letter shares is evaluated now, before anybody is
   * waiting on it: it is five sixths of the prompt. */
  at('warming up');
  const run = (prompt, o) => w.createCompletion({
    prompt, max_tokens: o.maxTokens, seed: o.seed, temperature: 0.7, top_p: 0.9,
    stop: ['\n', '<|im_end|>'], cache_prompt: true
  }).then((r) => {
    window.__writer = Object.assign(window.__writer || {}, { last: r.timings });
    return r.choices[0].text;
  });
  await run(W.PREFIX, { maxTokens: 1, seed: 1 });
  window.__writer = { name: NAME, threads: w.getNumThreads(), readyMs: Math.round(performance.now() - t0), last: null };
  console.info('[radio writer] ' + NAME + ' ready in ' + window.__writer.readyMs + ' ms, ' + window.__writer.threads + ' threads');
  W.useEngine(run, NAME, () => { w.exit().catch(() => {}); });
}
