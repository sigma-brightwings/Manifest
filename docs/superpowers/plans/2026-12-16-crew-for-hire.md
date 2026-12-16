# Crew for Hire Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The people in a port's hall fit the port, say what they think they are worth, and can come with a working ship; and a mining career can hire two on its first pad.

**Architecture:** Everything about who somebody is lives in `src/crew.js`, drawn from a stream of their own id on top of today's hall, so names, ids and skills do not move. An offer that comes with a ship is one saved object, `G.crewOffer`.

**Tech Stack:** plain JS modules, plain node tests.

**Spec:** `docs/superpowers/specs/2026-12-16-crew-for-hire-design.md`

## Global Constraints

- Save version stays 6; every new field is additive. Crew already signed keep exactly the pay they have (no `wage` field: the old sum).
- No `Math.random`; new draws in their own streams.
- The free crew on `mining-test` (b23c2ce: `miningCrew`, `crewMining`) must not reach master.
- A title has no effect of its own.
- Grab arms (Astra, 2026-12-16): "those models with grab arms are now for building station infrastructure only". The Bollard and the Hawser.

## Review Focus

1. A hand with an agreed wage goes adrift, or founds an outpost, and is fetched back: same wage, title and age.
2. The offer's two, signed one at a time, or with too little money for the second.
3. Saving and reloading with the offer open; swapping ship with it open.
4. A port with no role, or no development figure: a sane person, not NaN.
5. A captain with the worst name at a mining head: still two people, one an engineer.

### Task 1: Who they are and what they ask

**Files:** `src/crew.js`; `test/hands.test.js` (new, in the `economy` group).
**Produces:** `Crew.MIX[role]`, `Crew.mixFor(port)`, `Crew.usualWage(person)`, `Crew.carry(person)`, `Crew.about(person) -> string`; people from `forHire` gain `title, years, age, home, why, wage`.

- [ ] Tests: names, ids and skills unchanged from before for 20 ports; mix within 4 points of the spec's table over three seeds; two people and an engineer at every mining head with the worst reputation; age and years inside the spec's bands; mean ask within 3% of the usual; a person without `wage` is paid the old sum; fee moves with the ask; `carry` keeps every field and drops `out`.
- [ ] Run, see them fail, implement, run again, then `crew`, `npc`, `dialogue`, `fleet`, `favours` tests. Commit.

### Task 2: Agreed pay survives

**Files:** `src/outside.js`, `src/dialogue.js` (poach), `test/hands.test.js`, `test/saveroundtrip.test.js`.

- [ ] Tests: set adrift and picked up, the wage and title are the same; a save and load keeps them. Fail, implement with `Crew.carry`, pass. Commit.

### Task 3: Read them before you sign them

**Files:** `src/screens.js`, `src/dialogue.js`, tests in `test/hands.test.js`.

- [ ] The hall row reads `title, age · skill, years · asks N cr/day (usual M)`; the roster shows the title; on foot, a "Tell me about yourself" line gives years, home and reason; terms name the usual pay when the ask differs by more than 5%. Look at it at 900x600. Commit.

### Task 4: Hands who come with the ship

**Files:** `src/crew.js`, `src/screens.js`, `src/main.js`, `src/npc.js`, `src/save.js`; `test/crewoffer.test.js` (new, `economy` group).
**Produces:** `Crew.WORKBOATS`, `Crew.offerWith(hullId, key, t, opts) -> {people, hullId, portId, until, trial}`, `Crew.offerAt(G, port, t)`, `Crew.signOffer(G, id) -> {ok, why}`; `G.crewOffer`.

- [ ] Tests: buying a hauler or tug makes an offer of an engineer and a pilot, skill 2 or 3; other hulls make none; a mining career opens with one on its pad; the demo link opens with one aboard on trial and the page up; unsigned they cannot found an outpost; signing one or both charges each fee once; refused in words when short; on trial they leave at the first dock and the line names the nearest mining head; two days later the pad offer is gone; it survives a save.
- [ ] Fail, implement, pass; play the demo link through to an outpost. Commit.

### Task 5: Arms are for building

**Files:** `src/combat.js`, `src/start.js`, `test/arms.test.js`, `test/start.test.js`.

- [ ] Tests: a hull with `grabArms` refuses a mining laser, in words; a saved one already fitted stays; no start flies one; the Normal mining start has a laser, scanner, shield and more hold than the Bollard's 20 t. Fail, implement, pass. Commit.

### Task 6: Notes and the whole suite

- [ ] `CHANGELOG.md`, `PLAN.md` status, `FLIGHT-CARD.md`; full suite; one fresh review of the branch.
