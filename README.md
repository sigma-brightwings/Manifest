# Manifest

Gravity, clockwork, cockpit and cargo.

*A manifest is the cargo list — the thing every route carries, every pirate
wants, and every scan searches for. It is also what becomes evident: this
game's law only knows what somebody actually told it, and whether an act is
witnessed is the difference between a career and a warrant. Cargo and
evidence, one word.*

A space sim built from the ground up — literally in that order. Gravity
first, then orbits, then planets, then everything that lives on them. Every
star system is a pure function of its seed, so the same seed gives the same
universe every time, on any machine, forever.

Currently at **alpha 5** (in progress). Public, unreleased, and unfinished
in that order — the source is here because it is easier to be told what is
broken than to find it alone. See **Beta testing** below.

## What it is

Frontier: Elite II crossed with a flight simulator's respect for physics.
Newtonian flight with real orbital mechanics — you do not point and go, you
plan a burn. Trade, piracy, contracts and a legal system that only knows
what somebody actually told it.

Some things it does that are worth knowing about:

- **Rails versus n-body.** Traffic, canisters and patrols ride closed-form
  Kepler orbits until you get close enough to see the difference, then they
  are integrated properly. This is what makes a whole populated system
  affordable on a laptop.
- **Crime is witnessed, not omniscient.** Opening fire is only a bounty if
  someone reports it — a third party at the scene, or the victim itself,
  which starts transmitting a few seconds after the attack begins. Silence
  the call with nobody in range and the law never hears. That is the
  design, not a loophole.
- **Atmospheres are real enough to kill you.** Drag, re-entry heating and
  two shields that are different shapes: the energy shield is a bucket, the
  heat shield is a pipe. Buying the wrong one for the job is a mistake the
  outfitter will happily let you make.
- **The cockpit is geometry.** Flight-critical symbology is projected on
  the canopy glass; data-heavy readouts live on physical panels set into
  the dashboard and drawn in perspective. Panels can be shot out, and it
  costs money to put them right.

## What works right now

Enough to fly, trade, fight, get arrested and land somewhere you should
not have.

- **Flight and orbits.** Newtonian flight with a trajectory predictor,
  orbital-frame and ship-frame control modes, flight assist that needs a
  nearby lock to have anything to hold you against, and time warp.
- **A whole system, cheaply.** 6–12 planets per star, traffic and patrols
  and drifting canisters on Kepler rails until you close, then integrated
  properly.
- **Outfitting.** Typed slots with power and mass budgets, nine lasers,
  three reactors, shields, heat sinks, sell-back at 45%, and refusals that
  tell you in words why a thing will not fit.
- **Weapons.** Two fire groups on two triggers, per-slot cooldowns, an
  auto-turret, seekers, and weapon heat that will cook you if you hold the
  trigger down.
- **The law.** A crime is only a crime if somebody reports it — a witness
  at the scene, or the victim itself, which starts transmitting a few
  seconds into the attack. Bounties are per-faction; fugitives get hunted.
- **Death and salvage.** Ships break into wreckage hashed off the victim,
  shards fly a cheap ballistic path, and you scoop what is left.
- **Slipspace.** Mass-scaled transit, an interstellar lane timetable,
  wakes you can scan and follow, and an interdiction corridor you can be
  torn into and have to fly out of.
- **Ports and interiors.** Berth at a surface port and you are genuinely
  inside a building — no stars, no orbit lines, just the port.
- **Markets that are alive rather than tabulated.** Prices come from
  scarcity — a mining world's ore is cheap because it has too much of it,
  not because a designer typed a low number. Every port's stock is a
  closed-form function of time, so you can skip a year ahead and get the
  exact figure for the cost of a few multiplies, and the wobble you see in
  a price is a *named freighter arriving*: each scheduled delivery leaves
  its own decaying sawtooth at its destination. Ports near your ship run a
  genuine stepped simulation instead, seeded from the analytic value on
  waking and folding their accumulated divergence back into a decaying
  ledger on going dormant — exactly one number crosses that boundary, and
  it forgets. Your own trades move prices through that same ledger.
- **Saves.** Six manual slots plus a per-seed autosave.

Honest about the gaps: piracy does not yet reach the economy — blow up a
freighter and its delivery is still counted at the far end, because
nothing cancels a scheduled arrival (that is Phase 6, and the decaying
ledger it needs is already built). The grey market has a flag and no goods
behind it, fire-group membership is invisible from the cockpit mid-fight,
and several recently built visual systems have passing tests but have
never actually been looked at. `PLAN.md` keeps a Status section that is checked against
the source rather than against memory.

## Beta testing

**Testers wanted, and the useful kind of report is the specific kind.**

What is most valuable, roughly in order:

1. **Anything that looks wrong.** The test suite is blind to layout — it
   can prove a cockpit panel projects where it should and cannot tell you
   the panel is unreadable. Screenshots are worth more than descriptions.
2. **Seeds that generate something broken.** Every universe is a pure
   function of its seed, so a seed is a complete bug report on its own.
   Send the seed and where in it you were.
3. **Where the flight model fights you** rather than being hard. Those are
   different, and only a second pilot can tell them apart.
4. **Performance.** The development machine is a rugged Latitude 5420, so
   it is already a slow target — but if it stutters on yours, say what you
   were doing and what was on screen.
5. **Refusals that do not explain themselves.** A greyed-out button that
   will not say what is wrong is a bug by this project's rules.

Send reports to **support.manifest@agentmail.to**. Include the alpha from
`CHANGELOG.md`, your seed, and your OS. There are built binaries under
**Releases** — Windows portable, Windows installer, Linux tar.gz — or
clone it and run `npm install && npm start`; see **Running it** below.

### Is it safe to run?

You are right to ask: an unsigned executable from a stranger on the
internet is exactly what malware looks like. You don't have to take anyone's
word for it. From least to most effort:

1. **Download nothing.** The whole game runs in the browser at
   <https://sigma-brightwings.github.io/Manifest/play/>, sandboxed like any
   web page. It is the same code the desktop build wraps. `F11` in the game
   is full screen without the browser's tabs, and it stays that way until you
   press it again (in a Firefox older than 151, `Esc` drops it and the next
   key or click goes back).
2. **Check that GitHub built it, not a person.** From 1.8.3 on, every
   release file is built by GitHub Actions from this public repository
   (`.github/workflows/build.yml`), after the full test suite passes. GitHub
   signs a record of which commit and which workflow made each file (a
   build provenance attestation). With the GitHub CLI:

   ```
   gh attestation verify Manifest-Setup-1.8.3.exe --repo sigma-brightwings/Manifest
   ```

   It passes only if that exact file came out of this repository's own
   build. A file that was changed, or built anywhere else, fails.
3. **Check the file is the one published.** Each release carries
   `SHA256SUMS.txt`. On Windows, `certutil -hashfile <file> SHA256`; on
   Linux, `sha256sum -c SHA256SUMS.txt`.
4. **Build it yourself.** The source is all here, plain JavaScript with no
   bundler, and `npm install && npm run dist:win` (or `dist:linux`) builds
   the same thing.

**What the game can reach.** Its own files, and nothing else:

- It makes no connection to any outside address. There are no accounts, no
  analytics, no ads and no automatic updates. This is enforced, not just
  promised: the page tells the browser to refuse any such request, and the
  desktop app refuses them again itself.
- In the browser it cannot see the files on your computer. Your career is
  kept in the browser's own storage. The one file it can read is a save you
  pick yourself to import, and the files it writes are ones you ask to
  export.
- The desktop app keeps its saves, settings and a crash log in its own
  folder on your computer, and sends none of it anywhere. The game inside
  it runs in the same kind of sandbox as a web page.
- Playing it never reads or writes your computer's clipboard. Copy and
  paste inside the game use a clipboard of its own, which is gone when you
  close it. (The developer's panel can copy a link to itself out. It never
  reads.)
- A save file is read as data and never run as code. Even so, only import
  saves from people you trust.

If something unsafe is ever found, the fix goes out as a new release. The
browser version picks it up the next time you load the page. The desktop
app never updates itself, so check **Releases** for a newer version.

`test/offline.test.js` checks those rules on every release build. The
limits: the website is hosted by GitHub, which can see visits to it as any
web host can, and no outside security expert has reviewed the code. If you
find a hole, please write to the address above.

The binaries are not code-signed, because a signing certificate costs money
every year. So Windows SmartScreen will warn you on first run ("More info",
then "Run anyway"). Steps 2 and 3 are the free way to get the same
assurance.

Fair warning: saves do not always survive an alpha. `CHANGELOG.md` says
so under its own heading each time.

## Running it

```
npm install
npm start          # Electron desktop build
npm run serve      # browser, via a local server on http://localhost:8080
npm run workshop   # the station workshop, in a window of its own (Electron)
npm run launcher   # the developer's launcher: a form instead of the title card (Electron)
npm test           # the full test suite
```

`npm run serve` rather than opening `index.html` directly: the game needs a
real origin, not `file://`.

**The developer's launcher** (`npm run launcher`, or any run from source)
opens a window before the game: seed, start, the designers, the tests. Its
TEST RANGE button (or `/launcher.html` from `npm run serve`) opens a form
instead of the title card: seed, star, where
(docked, in orbit, off a rock, near a body), standing aboard or on the
station deck, any hull with any fit, crew, money, cargo, the clock and the
view. LAUNCH puts you there; nothing a launch does is saved. Scenarios keep
by name, copy as links, and export as files that `electron . --scenario=<file>`
launches directly. In a run, Ctrl+\` is the developer's panel (Relaunch, Keep
as scenario); plain \` stays the station cutaway.

The **station workshop** is for changing port models by hand: pick a
model from `ref/ports`, click a part, drag it or type numbers, and with
collision on it stops at the first part it would go into. **Check** runs
the converter and the game's own lift-pit and parking code on the edited
model and draws what the game made of it (routes, lift rides, berths, and
why a pit was or was not cut); **Use in game** converts it for real. Save
a new design under a name of your own (`my-dock-m`) and no port wears it
until it is assigned. `?` in the page lists the controls. `npm run
workshop` opens it in an Electron window (a development checkout only: the
packaged game carries neither the tools nor the models); `npm run
workshop:serve` is the same thing as a local server for a browser, on
http://127.0.0.1:8733/.

**If you are playtesting, hard-reload.** A cached bundle will happily show
you the previous build and let you conclude the wrong thing.

### On the Crawler

`tools\crawler-play.cmd` is one double-click from "an agent pushed" to the
feature on screen in Electron, with no browser in the way (2026-12-21). In
the test checkout, `X:\Shared_AI\manifest-test`, it:

1. refuses to run anywhere else — above all `X:\Manifest`, which is never
   pulled into — unless given `--here`;
2. `git pull --ff-only` (stopping, with the reason, on a dirty tree or a
   pull that will not fast-forward; it never resets or discards);
3. `npm install`, only if `package-lock.json` changed since the last launch;
4. `npm run unpack`, and `npm run models` once if the reader model is not
   staged (if that fails the game runs on the phrase matcher, and it says so);
5. launches Electron with `--dev`, and about 12 s in prints which GPU the
   page actually got — **loudly if it is the Intel chip rather than the
   RX 540** — the reader model's stage, and any new `crash.log` lines.

| Flag | |
|---|---|
| `--branch <name>` | fetch that branch from origin and switch to it first |
| `--no-pull` | leave git alone |
| `--career` | play on the real career instead of the test profile |
| `--here` | run in a checkout that is not the test one |
| `--dry-run` | print the steps and stop |
| anything else | goes to the game: `--seed=kawartha:s349`, `--showcase` |

**Which card it is on.** The desktop build asks Windows for the fast
graphics card, and Windows can refuse. When it does, and the computer has a
better card than the one in use, the game says so once as it opens, with a
button that sets the right card and starts it again. The developer's launcher
always shows the card, and its **Graphics** box chooses one: let Windows
choose, force the powerful card, or force the power-saving chip. Either way it
is Windows' own setting for that one program, the same as Settings > System >
Display > Graphics, and needs no administrator (`electron/gpu-check.js`,
`electron/gpu-pref.js`). It belongs to the program's file, so a copy run from
the source and a built copy are set separately.
On Linux there is no such setting, so Manifest keeps the choice itself, for
Intel and AMD cards, and starts itself once more with `DRI_PRIME` set when it
has to (`electron/gpu-linux.js`). The launcher's own line says which card it
got. NVIDIA's cards are chosen in NVIDIA's settings.

**The test profile.** By default the game's storage is
`.crawler-profile\` inside the checkout, kept between runs, so test saves
never touch the career in `%APPDATA%\Manifest`. `--career` uses the real
one and says so. `MANIFEST_TEST_DIR` moves the test checkout.

**Pinning it.** Right-click `tools\crawler-play.cmd` → *Show more options* →
*Send to* → *Desktop (create shortcut)*. To put it on the taskbar, edit that
shortcut's *Target* to `cmd.exe /c "X:\Shared_AI\manifest-test\tools\crawler-play.cmd"`
(the taskbar will not pin a bare `.cmd`), then right-click it → *Pin to
taskbar*. Add flags at the end of the target, e.g. `--branch main`.

### An icon that just plays

`tools\make-shortcut.cmd`, double-clicked once in your own checkout, puts a
**Manifest** icon on the Desktop (`--start-menu` adds one there too). The
icon is Electron on that checkout, the same as `npm start`: the real career,
the station models unpacked in memory, and no git — after a pull it simply
runs the new build. It needs `npm install` to have been run there once.
Opening `index.html` by double-clicking it is the one way to get every port
drawn as the old procedural stand-in: a `file://` page cannot read the packed
station geometry until `npm run unpack` has written it out (2026-12-21).

## Building desktop binaries

```
npm run dist:win     # Windows portable + NSIS installer
npm run dist:linux   # Linux tar.gz
```

Cross-building Linux AppImages from Windows does not work; the tar.gz
target is the one that does.

## Layout

```
src/            the game, one module per concern, no bundler
  rng.js        seeded hashing and streams — the root of determinism
  vec3.js       vectors
  kepler.js     orbital elements, closed-form state
  generate.js   systems, worlds, ports, factions, government, traffic
  economy.js    commodities, markets, contraband
  galaxy.js     stars, jump ranges
  sim.js        flight, rails, atmospheres, heat, encounters, canisters
  combat.js     equipment, weapons, damage, and the law
  missions.js   contracts and faction standing
  arcs.js       faction campaigns
  slipspace.js  the jump corridor
  render.js     meshes, hulls, the cockpit interior
  gl.js         the WebGL world layer
  screens.js    the MFD pages
  save.js       six manual slots and a per-seed autosave
  main.js       the loop, input, and everything that ties together
test/           node test scripts, no framework
tools/          dev server, icon builder, glb -> hull converter
  workshop/     the station workshop: edit port models with collision
ref/glb/        source ship models, consumed by tools/glb2hulls.js
ref/station-lab/  standalone sketch for station geometry, not wired in yet
electron/       desktop shell
```

No build step and no bundler. `index.html` loads the modules in order and
each one attaches itself to `window`; the same files run under node for the
tests via `module.exports`. That is deliberate — it means a change is one
file edit and a reload.

## Testing

```
npm test                 # every group, one file at a time
npm run test:ships       # one group: core, render, view, berths, ships,
                         #   transfer, combat, economy, ground, story
node tools/run-tests.js ships combat --stop    # several, stop at the first red
npm run test:fast        # several files at once, as many as cores and memory allow
node tools/run-tests.js --jobs 4 --mem 12       # or say how many, and how many GB
npm run test:list        # what is in each group
```

Close to eighty test files, no framework, each a plain node script that
prints `ok` or `FAIL` and exits, grouped by `tools/run-tests.js`. Each file
runs in its own process, one at a time, and is reported with its time and
peak memory; a failing file does not stop the rest, and the summary names
every red one. Every test file has to be in a group — a new one that is not
fails the run before anything starts. `render`, `berths` and `transfer` are
groups of one because they are the heavy files (one to two gigabytes each).
With `--jobs` a file is started only when its memory fits beside the ones
already running: the runner keeps what each file cost on this machine in
`.test-costs.json` (untracked) and reads it next time, and the first run on
a machine, with nothing recorded, is cautious by itself.

**They are blind to layout.** A test can tell you a panel's quad projects
where it should; it cannot tell you the panel is readable. Anything visual
has to be looked at.

## Documents

- `PLAN.md` — the current work: outfitting, weapons,
  debris, mining, and the police
- `CHANGELOG.md` — what changed in each alpha, and whether your save
  survives it
- `FLIGHT-CARD.md` — the controls

## Licence

Not yet chosen. All rights reserved by default.
