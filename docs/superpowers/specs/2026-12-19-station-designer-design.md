# The launcher and the station designers

Date: 2026-12-19. Status: draft for Astra's approval (questions answered the same day).

## Why

Astra, 2026-12-19: "My local version needs to be the most recently built
version. I need that to have an electron based launcher and developer
harness." And: "I want a planetary station designer tool, one for in
orbit, and one for floating on water or high density atmospheric cloud
layers."

Who it is for (Astra, same day): "for me at the current time, but we
already have established that players will be able to set up their own
ports in the mid to late game. This is just a stepping stone to that
goal."

So the designers are Astra's authoring tool now. Stations she lays out are
the stations the game builds. The same plan format, pieces and checks are
what the player version will use later, when it adds costs and limits.

## What the stations are made of

Astra: "For station design, group elevator type components, L, M and S
size berths, concourses, and interstitial areas as they are typically
found. After the entryway and ship pathing, then crew elevators and
catwalks can be added."

Piece groups in the designer's palette:

| Group | Pieces |
|---|---|
| Entry | the L docking port (orbit), the pad shaft head (ground), the dome hangar or pad (floating) |
| Berths | L, M and S berths, at the sizes the game uses now (`walk.js` `BERTH_ROOM`: L 12x12x5 m, M 9x9x4, S 7x7x3.4) |
| Elevators | cargo lift, pad lift (ground), crew lift |
| Concourses | concourse hall, bar, market desk, yard counter, crew hall, cargo hall, freight office |
| Interstitial | spine corridor, junction, vestibule, service passage |
| Crew ways | crew elevators, catwalks |

"As they are typically found": each group also has stamps, the usual
arrangement placed as one unit and editable afterwards. Examples: a berth
row (L nearest the entry, then M, then S, off a spine, as stations are
laid out today); a concourse block (hall with bar, market and crew hall
round it); a lift core (cargo lift beside a crew lift).

The order Astra set is enforced: crew elevators and catwalks cannot be
placed until the entry and the ship paths pass their checks.

## Approaches considered

- **A. A designer mode inside the game.** Uses the game's own room pieces;
  you can walk the plan at once; plans are files the game builds from.
  Grows into the player version. Slower to build.
- **B. A separate flat editor window.** Quickest, but 3D only after
  loading into the game, and largely rebuilt for players later.
- **C. Rule settings only.** Edits the generator's rules; no particular
  station can be laid out, and it does not lead to players building.

Astra chose **A, "with a bit of rule settings"**: the designer places
pieces, and it also exposes a small set of generator rules (below).

## The design

### 1. The launcher

- An Electron window that opens before the game, on a developer's run
  (not packaged, or `--dev`). A packaged release still opens the game
  directly, so players never see it. *(my call: the launcher is part of
  the developer harness)*
- It has: seed; start mode (normal, mining, showcase, arrival); the dev
  panel on or off; Play; three designer buttons (Ground, Orbit, Floating);
  Run tests (runs `tools/run-tests.js` and shows its output in the
  launcher); and Open crash log. It remembers the last choices.
- Play and the designer buttons open the existing game window with the
  matching query string (`?dev=1`, `start=...`, `design=...`).
- The existing developer panel (`src/devharness.js`, the backtick key)
  stays as it is, and gains a link back to the launcher.

### 2. The designer mode

- `?design=ground|orbit|floating` (optionally `&plan=<name>`) opens the
  game in designer mode: a top-down grid editor over the deck, the palette
  of groups above, and a side panel for the selected piece and the rules.
- Grid: 1 m, axis-aligned, matching the deck plans in `walk.js` (rooms are
  boxes, doors are the only way between rooms).
- Decks: a plan has one or more decks. Lifts and crew elevators join
  decks; catwalks run inside a tall room above its floor. *(Station deck
  plans are single-deck today; multi-deck walking exists aboard ships, in
  `shipdeck.js`, and is what this builds on.)*
- Doors are placed on shared walls; the designer refuses a door where two
  rooms do not share a wall, and says so.
- **Walk it**: drops you on foot into the plan, through the game's own
  walking code, and back to the editor with Escape.
- **Fly in** *(orbit and floating)*: puts a ship outside the plan and lets
  you fly the path into a chosen berth.

### 3. The checks, each with its reason in words

- Every room can be reached from the entry through doors.
- Every berth has a ship path: a ship of that berth's size can get from
  outside to the berth without passing through anything. The path is drawn
  in the editor.
- No two rooms overlap; every lift joins at least two decks.
- Crew elevators and catwalks are locked until the two checks above pass.
- A plan that fails a check can be saved as a draft, but the game never
  builds from it.

### 4. The rule settings ("a bit")

Amended 2026-12-19 after Astra: "make sure the rules actually work with one
another."

- Every rule the designer shows is read, for the kinds it is shown for:
  berth counts (a range per size) and whether the largest sit nearest the
  entry, read by `walk.js` layout for orbital and ground ports, each from
  its own kind's rules. Sea platforms, cloud stations and rock pads take
  their berths from their pads, so they show no berth rules.
- How often a hand-made plan stands in is one setting, the kind's share. A
  plan no longer carries a share of its own. The share picks plans for
  ports, which is Plan 2's work, and the page says so.
- The market desk (trade), the crew hall (hiring) and the bar (the people
  you talk to) are not switches, because switching one off would break
  those systems. Every station plan (ground, orbit, sea, cloud) must have
  them, and the check says why. A shipyard plan also needs its yard
  counter. Rock pads (no concourse) and ships are exempt.
- The defaults are the old numbers, so no station moves.

### 5. The plan shapes the bay you fly into, not only the inside

Astra, 2026-12-19, choosing this over an inside-only plan: "right now, if
you dock at a station, you'll go from the pad straight down through the
elevator system and then when you get to the bottom, a model of the
'underside of your ship' magically appears. This is jarring and wouldn't
also make sense in real life. we need option B."

- A plan is one building: the walkable deck AND the bay ships fly into.
  Its berths are where ships really berth, at their real sizes, and the
  ship path the designer draws is the path docking flies. Today these are
  two systems that share no geometry (`walk.js` `layout` for the deck,
  `generate.js` `bayGeometry` for the bay, read by `sim.js`, `render.js`
  and the docking code in `main.js`); a plan feeds both.
- Your ship stays your ship the whole way. At a ground port she rides the
  pad lift down the shaft, visible, and is standing in her hangar when you
  get off: no model swapped in at the bottom. The same holds for the sea
  pads and the floating stations.
- Each kind's ship path: orbit, in through the entry to the berth; ground,
  down onto the pad and down the shaft (the descent is the path); floating,
  onto the pad and in.
- Stations with a hand-modelled exterior (`ports.js` anchors) keep their
  own bays. Plans apply to the stations built from code. *(my call: the
  modelled anchors are load-bearing and hand-made)*

### 6. Which stations use a plan

- A plan says which kinds of port it suits: its kind (ground shaft, rock
  pad, orbit, sea, cloud), and which roles and sizes (shipyard, mining,
  naval; S, M, L). A plan missing a room a role needs (a yard counter at a
  shipyard) cannot be marked for that role. *(my call)*
- A suitable port uses a plan for a share of such ports, set in the rules
  (§4), so the first orbital plan does not replace every orbital station.
  The pick is by seed, from a forked stream of its own (`'plans'`), so
  adding plans moves no star, port or market. *(my call)*
- Your own ship: her berth sizes to her hull as the hangar does today
  (`hangarDims`); plan berths are minimum sizes. A station whose plan has
  no berth she fits is built the generated way instead, so docking is never
  refused and no save is affected. Other moored ships take free berths of
  their size; one with none is not moored there. *(my call)*
- Plans are not save data. Save version stays 6.

### 7. Where plans are kept

- Files in the repo: `data/stations/<kind>/<name>.json`.
- The game has no file system and should not get one. On a developer's
  Electron run only, a narrow bridge lets the designer list, load and save
  plan files in that one folder and nothing else. A release has no bridge.
  *(my call; the shell's comment explains why the game has no Node)*
- The launcher has a plans-folder setting, pointing at the repo
  (`X:\Manifest` by default), so plans land in git whether Astra runs from
  the repo or the built app. A "Manifest (dev)" shortcut opens the built
  app with `--dev`, which shows the launcher. *(my call)*
- A tool bakes the finished plans into a generated `src/station-plans.js`
  (as `tools/port-sites.cjs` does for port sites), so the browser build and
  the web demo carry them without a file system.
- In a plain browser, the designer can download and load a plan file.

### 8. Floating stations

- On water: the sea platform family (`walk.js` `seaLayout`, the hub with
  its pads) is what floating-on-water plans replace.
- On cloud layers: the game has no cloud stations, and gas and ice giants
  are kept free of surface ports (`generate.js`). This project adds them,
  and old universes gain them now (Astra, 2026-12-19: "old universes will
  gain these things now"): floating stations at a dense cloud layer of
  some gas giants, from their own forked stream, so every existing star,
  port and market stays where it is and the cloud stations are added.
- A cloud station is a whole port: a role, a market, traffic, and the
  flight down to the cloud deck and back up through the atmosphere. Built
  from floating plans whose medium is cloud. This is the last part built.

## Sections, consoles, and power (added 2026-12-19)

Astra, approving the first plan: "a good place to start would be taking
every current ship type, module type, and ship subsystem, and turning each
of them into its own section. Stellar cartography and geophysics can be
reached from the same room, and the console which accesses that subsystem
is linked to that room type. The same goes for hallways and greeble
placement within the ship; they should match what part of the ship is
served by them. This might be best served by having a power flow-chart,
where power has to go from the reactor room outward to exterior components
for the ship's instruments to be useful or just carried."

- **The catalogue is built from the game, not typed in.** Every hull type
  (`Combat.HULLS`), every kind of module (`Combat.EQUIPMENT`, by its slot
  and kind) and every subsystem (reactor, reactor control, engines, life
  support, quarters, cargo, airlock, cockpit or bridge, hangar, lift, tram)
  is a section. A test fails if a hull or a module kind has no section, so
  a new one cannot be forgotten.
- **A hull type is a section too:** a berth or hangar fitted to that hull,
  for stations and for carriers like the Crawler. *(my reading of "every
  current ship type")*
- **Consoles belong to room types.** A section lists the consoles it
  serves; a room type can host several. Stellar cartography and geophysics
  share one room, the survey room, which carries the consoles of the survey
  scanners, the magnetometer, the gravimeters and the sounders. A console
  works only in a room of its type.
- **Hallways and greebles say what they serve.** A corridor carries the
  sections its doors lead to (the reactor trunk, the survey passage); the
  hull detail outside a section matches that section (a gun's hardpoint,
  a scanner's antenna, a drive's nozzles). In this plan that is data on the
  plan; drawing it is part of the game building from plans (Plan 2).
- **The power flow chart.** Power leaves the reactor section and runs
  outward through conduits (along the hallways) to each section and on to
  its exterior components. The designer shows it as a flow chart over the
  plan. An instrument with no powered path is carried, not usable, and the
  check says which and why.
- **Ships as well as stations.** The designer gets a fourth mode, Ship,
  with the same format, pieces, checks and power chart. The launcher gets a
  Ship button. The game building ships from plans is Plan 2, with stations.

## Goals

- Astra can lay out ground, orbital and floating stations, walk them and
  fly into them, and see the game build them.
- The plan format and checks are the ones the player version will use.

## Non-goals

- Players building ports (later; this is the stepping stone).
- Re-modelling the hand-made orbital exteriors (`ports.js`). Plans shape
  the code-built stations, inside and bay.
- Boats on ocean worlds and railways on terrestrial worlds. They are their
  own designs, next.

## Anti-goals

- Anything that makes a released player see the launcher or the designer.
- A plan that can be saved as finished while a room is unreachable or a
  berth cannot be flown into.
- Moving or changing any existing seed's stars, ports or markets. Cloud
  stations are additions to old universes; nothing that was there moves.

## Constraints (from CLAUDE.md)

Same seed, same universe; new draws on forked streams; saves additive and
version 6; refusals carry reasons in words; plain JS modules on `window`;
every new test file in a group in `tools/run-tests.js`; visual things are
looked at before they are called done; never read `src/hulls.js`,
`src/ports.js` or `src/itemmodels.js`.

## Left to the builder

Editor controls and keys, palette art, the exact plan JSON fields, the
launcher's look, the order of work inside each part.
