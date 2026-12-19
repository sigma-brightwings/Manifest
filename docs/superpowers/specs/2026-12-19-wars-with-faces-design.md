# Wars with faces — design

Date: 2026-12-19. Status: **draft, waiting for Astra**. No code is written.

## Intent

Astra, 2026-12-18: "I also want more focus on the self-building stories, the
emergence of the game world. Players should be able to get invested in what
happens next because they care about the factions, which need to develop
enough emotional hook, as well as player involved non-fetch-quests to be able
to latch on to people's inbuilt need to organize experience around stories of
themselves and others."

Offered three shapes on 2026-12-19 (wars with faces, houses as the cast, your
own thread), Astra chose: "Wars with faces as well as my own design, some mix
of all three."

So: the wars the galaxy already fights become stories with people in them,
the houses supply those people, and what the player does in a war follows the
player around afterwards.

*Claude's reading, to be corrected:* "my own design" is taken to mean the mix
itself. If Astra has pieces of their own that are not in here, they go in
before this is approved.

## How it works today (measured on 20 seeds, 506 stars each)

**The wars run, and nobody in the game knows.**

- `wars.js` steps a history month by month from the seed: an empire short of
  ore, with enough of its systems bought, attacks a rival's star.
- No war starts before year 1.3 on any seed (1.3 to 1.8). After that about two
  a year start, six months apart at the median. Each lasts 2 to 6 months.
- The attacker's odds run 0.26 to 0.80, median 0.53. About half the wars end
  with the star changing hands: 5 to 13 stars by year ten.
- A galaxy has 2 or 3 empires. An attacking empire fights 7 wars in ten years
  at the median.
- **The same stars are fought over again and again.** 5 to 11 distinct stars
  per galaxy see every war of the first ten years, and 229 of 409 wars were
  over a star already fought over.
- **Only the star chart reads any of it** (`screens.js`, the war cross and the
  LAST WAR line). No price, patrol, port, contract or person changes.
- The header says scarcity "is felt inside a game year". Nothing reads
  `Wars.systemScarcity`. It is not felt.
- The only thing the player can do to the history is bribe (`G.corruptionShift`),
  and a bribe can only push toward war.
- **Only an empire's first war has a build-up.** Once it has fought, its
  pressure never falls back under the war line (0 of 5,069 empire-months).
  Every later war starts exactly 12 months after the last one ends (284 of
  284). The rest year is the only gate.
- **A bug that is live today: a later bribe rewrites the past.** A bribe is
  kept as one record per star, `{v, t}`, and a second bribe overwrites it.
  The history is replayed from month 0, so the first bribe's effect vanishes.
  Shown on seed `kawartha`: a bribe in month 12 brought the first war forward
  four months, turned a win into a loss and changed three wars; a bribe at
  year 5 put the unbribed history back. Today that only moves crosses on the
  chart. Once flags and journal lines hang on a war it cannot stand.

**The houses exist, and do nothing.**

- 15 to 18 family lines per galaxy: three to an empire (one rules), with heads,
  spouses, heirs and children worked out by date.
- They are used for surnames on captains and deck crew, one line of dialogue,
  and a lore page. The file says so itself: "houses do not start wars, offer
  work or remember you."
- Rulers marry into other rulers' houses. **In 294 of 337 wars (87%) the two
  ruling houses were married into each other on the day the war began.** The
  game has been fighting family wars and not saying so.

**Factions want nothing.** A faction is an id, a name, a colour and a capital.

**People already remember the player.** Captains keep honesty and feeling
scores and debts; deeds travel as rumour on ship timetables; lies are checked;
the journal and the "Last time on..." card write the player's own story down.
This is the strongest part, and it never hears about a war either.

**The work is fetching.** The board offers haul, courier, disposal and
passage. The authored arcs add smuggle, infiltrate, recover, contact and
sabotage, but only inside five fixed storylines.

## Goals

- A war has a cause, people who wanted it, people who did not, and a star
  whose port the player may know.
- The player hears a war coming, months ahead, and can tell what is likely to
  happen next.
- A war changes the places it touches, and the change stays.
- The player can take part in ways that are decisions and not deliveries, and
  can move the result.
- What the player did is remembered by the people it happened to.
- Day one has a past, since the first new war is more than a game year away.

## Non-goals

- Fleet battles the player commands, or a strategy layer.
- Successions, feuds and weddings as stories of their own. Houses get only
  what a war needs. That is a later design.
- Wren's drive, the Pax heist and the precursor finds. They are the authored
  main line and stay separate.
- Retuning when wars start. "First wars in years two to three" was decided
  with Astra on 2026-10-18 and stands.

## Anti-goals

- A news ticker. If a war reaches the player as a feed of headlines about
  strangers, this has failed even if every line is true.
- War work that is a haul with a flag on it.
- A world that only moves when the player is watching, or that the player
  alone decides.

## Constraints

- **Seed and clock** (doctrines 1 and 3). Everything about a war and its
  people is worked out from the seed, the date and the player's record. Nothing
  ticks and nothing is stored that could be derived.
- **Own substreams** (doctrine 2). Every new draw is a new named stream, the
  way `houses.js` does it. No existing name, border, captain or war may move.
  A test must show that the wars of today's seeds are unchanged.
- **No save version bump** (doctrine 4). New fields are added and defaulted on
  load.
- **Refusals carry reasons** (doctrine 5).
- **Measure first** (doctrine 6). Every threshold below is either measured
  here or listed as "to measure".
- The trajectory predictor already costs about 25 ms a frame. Nothing here
  runs per frame: it runs on docking, on arrival, on the monthly step and when
  a screen opens.

## Approaches

**A. Wars with faces.** Give the existing war history causes, people, warning,
consequences and work. Uses the biggest unused system. Risk: wars are rare
early.

**B. Houses as the cast.** Give houses wants and named members, and let
stories be successions and feuds. Most personal, slowest, and needs the most
new machinery before anything happens.

**C. Your thread.** Build follow-ups from what the player already did. Most
directly about the player, but on its own it does not make a faction matter.

**Picked (Astra, 2026-12-19): A as the spine, with B and C mixed in.** B
supplies the people in each war. C is how a war comes back to the player
afterwards.

## The design

### 1. A war is a story in five beats

Each beat is a span of dates worked out from the history, so any system can
ask "what beat is this war in, here, now".

1. **Hunger.** Ore is dear at the empire's ports, and one house is saying
   what should be done about it.
2. **The eve.** The history can be stepped forward on the player's present
   record, so the game knows which star is likely and roughly when. People
   start to leave. An envoy travels.
3. **The war.** 2 to 6 months at the contested star: the attacker's ships in
   the system, searches, shortages, people wanting out.
4. **The fall, or the relief.** A dated end, with a named winner.
5. **After.** A new flag or the old one, the people who stayed, and who
   remembers what.

**When the first two beats fall** depends on whether the empire has fought
before, because the engine behaves differently (see the measurements).

- *An empire's first war:* by pressure. Hunger from 70% of the war line, at
  least 5 months before the war (median 9) and no earlier than month 9 of a
  career. The eve from 85%, at least 3 months out (median 5).
- *Every war after:* by date. The twelve months of rest are **the truce**: a
  peace with an end date that everybody knows and counts down. Hunger never
  lifts, so the hawk never stops arguing. The eve is the truce's last three
  months. *Claude's call:* this turns the engine's fixed rest year into the
  thing people in the game talk about most, and gives "what happens next" a
  date.

### 2. The cast

Worked out per war, never stored. `Houses` gains a **temper** for each house:
a want, a fear and a grudge, from a short table, drawn from the house's own
new stream.

- **The hawk**: the attacker's house whose want the war serves.
- **The dove**: another house of the same empire, which loses if it happens.
- **The commander**: kin of the hawk. The same person leads that empire's wars
  until one is lost, then is replaced. What became of them is a line people
  say.
- **The governor**: kin of the defender's house, at the contested star.
- **The envoy**: where the rulers are in-laws (87% of wars), the spouse who
  came from the other side. Their own family is about to attack their home.

Each empire also gets a **creed**: one sentence of what it says it is for.

A recurring battleground gets a count and a memory: "the third war for
Sydorai". People there have lived under both flags.

### 3. The old war

The first new war is over a year away, so each pair of rivals gets a seeded
**last war**, some years before the game starts, which ended with today's
borders. It changes nothing on the map. It gives day one its veterans, its
lost star, its grudges, and the reason the two rulers were married off to each
other.

### 4. How the player hears

Through people, and late.

- **On the dock**, when docking, the way raid news already arrives. One line
  at most, the nearest thing first.
- **From people**: a subject in talk on decks and in bars, and on the band.
  What somebody says depends on their house, their side and what they stand to
  lose.
- **News has an age.** War news rides ships, at the speed rumour already
  travels, but with no limit on how many stars it crosses: it loses detail
  with distance and never stops. A far port is talking about last month. A
  pilot who owns a com-sat chain hears at relay speed (an hour a hop), which
  is one more reason to own one. *Claude's call:* the relay network alone
  would make news near-instant everywhere, and rumour's three-star limit
  would stop it reaching most of the galaxy.
- **By radio** (added 2026-12-19, after Astra asked for more ways for the
  game to reach the player; see `2026-12-19-ftl-radio-design.md`). A call to
  a system's comms sat gives that system's war news as of now, and letters
  from the cast arrive in the inbox. News you have not called for still has
  an age. *Claude's call:* the radio is built before this slice, so the war
  has somewhere to speak from the first day.
- **The journal** gets the dated lines. **The recap card** gets a new section
  that looks forward: what is coming and how soon.
- **The star chart** names the people behind the cross it already draws.
- **The lore pages** add a war only once the player has heard of it.

### 5. How the player feels it

At the contested star during the war, and after it:

- Prices: ore dear in the hungry empire from the hunger beat on; food and
  medicine dear under blockade.
- The attacker's patrols in the system, and their searches.
- People wanting passage out, more than there are berths.
- After a fall: the flag, the law, what counts as contraband and whose patrols
  fly there follow the new owner. **The port, its people, its name and the
  bodies do not move.**
- What the player holds there (licences, stations, plants, claims, standing)
  is **never lost silently**. *Claude's default, open for Astra:* everything
  is honoured for a stated grace period, then must be renewed with the new
  owner, at a price set by which side the player worked for. A refusal says
  why.

### 6. Work that is not fetching

Each job is defined by what the player decides. The first three are the first
build; the rest follow.

1. **Get them out.** Before a fall, more people want to leave than the ship
   holds. A house's kin can pay; dock families cannot. Who the player takes is
   the job. *It does not move the war.* It is remembered, by both groups.
2. **Carry the envoy.** A person, a clock, and the hawk's people looking for
   them. On the way the player learns what terms the envoy carries, and can
   deliver, delay or sell the route. *Delivered in time:* the war starts
   later, by a seeded one to three months, and the dove's house owes the
   player. *Delayed or sold:* it starts on its date, and the hawk's house owes
   the player instead.
3. **Tell what you saw.** The war is over ore, and what the star is really
   worth is the secret. The player surveys it with the scanner they already
   have, and reports to one side, to both, or lies. *A report moves the odds
   toward whoever receives it.* Given to both, it moves nothing and pays
   twice. A lie moves the odds the same as the truth would have, and is found
   out when the winner starts digging: after that the house that was lied to
   knows the player's name.

The effects in italics are Claude's calls. They are the part of this design
most worth Astra's eye, because the consequence is what makes each choice
mean anything.
4. **Run the line.** Food and medicine through the blockade. A haul in form;
   the flying past the patrols is the job.
5. **Hold a name.** Somebody on the losing side has to disappear. Deliver them
   or let them run (the arcs' `contact` step, set loose).
6. **Break something.** The arcs' `sabotage` step, offered by a side.

### 7. Your thread

Every act in a war is kept as a **war deed**: which war, which side, what, and
when. Deeds feed what already exists:

- They travel as rumour, with new lines of their own.
- The people at that port, and that house's captains, hold it for or against
  the player.
- **Follow-ups** come from the record: the family taken out writes from where
  they landed; the family left behind has a cousin with a ship; the commander
  who lost because of a survey report knows whose it was.

### 8. Moving the outcome

**The past is pinned.** Everything the player does to the history goes into
one dated, append-only list (a new saved field; no version bump). The history
is replayed from that list, and an entry is never rewritten, so a deed today
can change only wars that have not ended. Bribes go into the same list from
now on, which fixes the bug above; an old save's one record per star becomes
its first entry on load. Nothing settled is stored. With an empty list the
history must be identical to today's, war for war, and a test says so.

Deeds shift a war's odds, up to a cap. Measured across 337 wars: a push of
0.05 could change 13% of results, 0.10 changes 23%, 0.15 changes 36%, 0.20
changes 45%.

*Claude's call:* cap it near 0.10 to 0.15, so the player matters in about a
quarter to a third of wars and never decides them all. The dock gives the
odds in words ("even money", "nobody is betting on them") and they move when
the player acts.

A second lever is needed, since bribes only push toward war: **relief**. Ore
delivered to a hungry empire puts a war off, and somebody will be grateful
and somebody furious. Before an empire's first war, relief lowers its
pressure for a while. After it, pressure never comes back down, so relief
**lengthens the truce** by months. The envoy's delay works the same way.
Neither changes a history the player has not touched.

When the odds do not turn, the deeds still count: the people taken out are
out.

## Build order

Four slices, after the radio. Each ships on its own and is worth having if the next never
comes.

0. **The radio**, slices 1 to 4 of its own design. It comes first because it
   is where much of the war will be heard.
1. **The war is heard.** First the pinned past (section 8), since every line
   the player reads afterwards depends on a war staying put. (The bribe fix
   that belonged here is done: PR #9.) Then beats, the cast, tempers, creeds, the old war, and every way of
   hearing in section 4. Nothing in the economy or the flight model changes. Smallest and safest; it is also what tells us whether the
   people are interesting.
2. **The war is felt.** Section 5.
3. **The war is yours.** Sections 6 to 8, starting with the first three jobs.
4. **Houses act.** Successions, feuds and patronage. A separate design.

## To measure before choosing (doctrine 6)

- **Measured, 2026-12-19:** the first empire in a galaxy reaches the hunger
  beat at month 9 to 12 (an empire at the median, month 15; the latest, 21).
  So for the first nine months of every career there is no live war story at
  all, and **the old war is the whole of the early game.** Slice 1 has to
  treat it as the main course and not as backstory. Still to measure: whether
  a quieter first sign (lean years, at 40 to 50% of the line) would come early
  enough to be worth a beat of its own.
- How much a war may move a price before trade routes break.
- The cap on the odds shift, and how much one deed is worth, so a cap is
  reachable in one war's length but not in one trip.
- How long relief lasts and how much ore it takes.
- How many refugees a port produces against the berths players have.
- Whether a new owner can be applied to a generated system without changing
  anything but law, patrols and contraband. **This is the main technical
  risk**, and why slice 2 comes after slice 1.

## Left to the builder

- Module layout. A new pure module beside `wars.js` and `houses.js`, testable
  under node, is the obvious shape.
- The tables of wants, fears, grudges and creeds, and the spoken lines. Write
  them the way the game already talks: short, specific, no exposition.
- Which existing screens carry which lines, and the wording of refusals.
- Tests, in the groups `tools/run-tests.js` already has.

## Open for Astra

1. Is the mix above the "own design" meant, or is there more to add?
2. How far into the calendar do real careers get? Only an empire's first war
   has a slow build-up, and none starts before month 16. If most careers never
   reach year two, the old war is nearly all players will see, and slice 1
   should be built around it.
3. Should the player be able to stop a war outright, or only delay it and
   tilt it? This design says delay and tilt.
4. After a star falls, what happens to what the player owns there? The
   default in section 5 is: honoured for a while, then renewed with the new
   owner.

## Reviewed

A fresh reviewer read this on 2026-12-19 as the person who would have to
build it. Their findings that changed the design: later wars have no
build-up, the bribe bug, what each job does to the war, the player's
holdings after a fall, and which clock carries the news. All five were
checked against the engine before they went in.
